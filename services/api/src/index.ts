// @seidar/api — standalone backend (Hono). Local dev: `npm run dev`
// (tsx --watch, port 3002, no compose restart). Infra only (db+redis) runs
// in compose (`docker compose up -d db redis`); API never runs in compose.
// Cloudflare serves this app via services/api/wrangler.toml (Containers).
//
// All routes are NATIVE (no Next.js hop): /prices, /pools?protocol=,
// /positions, /balances, /balance, /vaults*, /swap/*, /tx/send,
// /blend/build, /lending/*, /dex/*, /portfolio/history, /history, /icon,
// /feedback, /balances/stream. The app reads through src/lib/api.ts.

import { Hono } from "hono";
import { cors } from "hono/cors";
import { cacheGet, rateLimit, runInBackground } from "@seidar/cache";
import { livePrices } from "./prices.js";
import { getPoolData, getPoolsAll } from "./pools.js";
import { getDexPools, type DexProtocol } from "./dex.js";
import { getPositions } from "./positions.js";
import { getBalance, getBalances } from "./balances.js";
import { getVaults } from "./vaults-list.js";
import { vaultActivity } from "./vault-activity.js";
import {
  buildVaultTx,
  deleteWatch,
  getSnapshots,
  getVaultDetail,
  getVaultPositions,
  listWatches,
  touchWatch,
  upsertWatch,
} from "./vaults.js";
import { buildSwap, getIcon, getSwapTokens, quoteSwap, sendSwap, sendTx } from "./swap.js";
import { analyticsAdjustments, analyticsSummary, isAnalyticsAdmin, pingWallet, writeAdjustments } from "./analytics.js";
import { buildBlendClaim, buildBlendTx } from "./blend.js";
import { buildBlendToXoxno, buildLending, xoxnoAccounts, xoxnoMarkets } from "./lending.js";
import { feeInfo } from "./fees.js";
import { horizonUrl, isTestnet, netKey, parseNet, withNetwork } from "./net.js";
import { setKeyScope } from "@seidar/cache";
// Testnet cache entries live under "testnet:" (mainnet keys unchanged).
setKeyScope(() => netKey(""));
import { aquaPoolInfo, buildLiquidity, lpPosition } from "./dex-liquidity.js";
import { getHistory } from "./history.js";
import { submitFeedback } from "./feedback.js";
import { createNote, listNotes, markNotes } from "./notifications.js";
import { getPortfolioHistory, sampleWallet } from "./portfolio.js";
import { agentChat } from "./agent.js";

const ORIGINS = (process.env.CORS_ORIGINS ?? "*")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = new Hono();

// CORS: open for local dev (*); lock to Pages domains in prod via CORS_ORIGINS.
app.use(
  "*",
  cors({
    origin: ORIGINS.includes("*")
      ? "*"
      : (origin) => {
          if (!origin) return "";
          if (ORIGINS.includes(origin)) return origin;
          for (const pat of ORIGINS) {
            if (pat.startsWith("https://*.") && origin.startsWith("https://") && origin.endsWith(pat.slice("https://*".length))) {
              return origin;
            }
          }
          return "";
        },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "X-API-Key", "Authorization"],
  }),
);

// Per-client rate limiting: 120 req/min/IP/route default (tune via env).
// Quotes get a higher ceiling because the swap UI legitimately re-quotes as
// the amount changes; the client also debounces and caches identical quotes.
// Shared-Redis limits land later; per-instance gate already stops stampedes.
const RL_LIMIT = Number(process.env.API_RL_LIMIT) || 120;
const RL_QUOTE_LIMIT = Number(process.env.API_RL_QUOTE_LIMIT) || 600;
const RL_WINDOW = Number(process.env.API_RL_WINDOW_MS) || 60_000;
app.use("*", async (c, next) => {
  const ip =
    c.req.header("cf-connecting-ip")?.trim() ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const key = `${ip}:${c.req.path}`;
  const limit = c.req.path === "/swap/quote" ? RL_QUOTE_LIMIT : RL_LIMIT;
  const r = rateLimit(key, limit, RL_WINDOW);
  c.header("X-RateLimit-Limit", String(limit));
  c.header("X-RateLimit-Remaining", String(r.remaining));
  if (!r.ok) {
    c.header("Retry-After", String(Math.ceil(RL_WINDOW / 1000)));
    return c.json({ ok: false, error: "rate-limited, retry shortly" }, 429);
  }
  await next();
});

// Network per request: the app's Testnet mode adds ?network=testnet to every
// call; everything below runs inside that network's context (net.ts).
app.use("*", (c, next) => withNetwork(parseNet(c.req.query("network")), () => next()));

// Testnet mode covers Blend, Soroswap swaps, smart accounts and automation.
// Mainnet-only features answer plainly instead of failing somewhere deeper.
const MAINNET_ONLY = new RegExp("^/(vaults|dex|lending/xoxno|lending/migrate|portfolio/history)(/|$)");
app.use("*", async (c, next) => {
  if (!isTestnet() || !MAINNET_ONLY.test(c.req.path)) return next();
  const note = "Mainnet only — turn Testnet mode off to use vaults, DEX pools and XOXNO.";
  if (c.req.method === "GET")
    return c.json({ ok: true, mainnetOnly: true, note, rows: [], vaults: [], pools: [], positions: [], points: [] });
  return c.json({ ok: false, error: note });
});

app.get("/health", async (c) => {
  const redis = await cacheGet<string>("__ping").then(
    () => true,
    () => false,
  );
  return c.json({
    ok: true,
    uptime: process.uptime(),
    redis,
    now: Date.now(),
  });
});



// Native price stack — no upstream needed.
app.get("/prices", async (c) => {
  const raw = c.req.query("codes") ?? "";
  const codes = raw.split(",").map((s) => s.trim()).filter(Boolean);
  if (codes.length === 0)
    return c.json({ ok: false, error: "codes required" }, 400);
  try {
    const out = await livePrices(codes);
    return c.json({ ok: true, ...out });
  } catch (e) {
    return c.json(
      { ok: false, error: String((e as Error)?.message ?? e).slice(0, 160) },
      200,
    );
  }
});

// Horizon-backed charts: ?asset=native|CODE:ISSUER&range=1d|7d|...&counter= (default USD).
app.get("/prices/chart", async (c) => {
  const { parseAsset, priceChart, isChartRange } = await import("./price-chart.js");
  const base = parseAsset(c.req.query("asset") ?? "");
  const range = c.req.query("range") ?? "7d";
  const counterRaw = c.req.query("counter");
  const counter = counterRaw ? parseAsset(counterRaw) : undefined;
  if (!base || !isChartRange(range) || counter === null)
    return c.json({ ok: false, error: "asset and range required" }, 400);
  return c.json(await priceChart(base, range, counter), 200);
});

// % change (and 24h volume when range=1d) over a range for many assets: ?assets=native,CODE:ISSUER,...&range=7d
app.get("/prices/changes", async (c) => {
  const { parseAsset, priceChangesAndVolumes, isChartRange } = await import("./price-chart.js");
  const range = c.req.query("range") ?? "1d";
  const assets = (c.req.query("assets") ?? "")
    .split(",")
    .map(parseAsset)
    .filter((a): a is NonNullable<typeof a> => !!a)
    .slice(0, 40);
  if (!isChartRange(range) || assets.length === 0)
    return c.json({ ok: false, error: "assets and range required" }, 400);
  return c.json({ ok: true, range, ...(await priceChangesAndVolumes(assets, range)) }, 200);
});

// Home: Stellar assets by category, DeFi TVL, protocols, network activity (public data, cached).
app.get("/market/assets", async (c) => {
  const { getMarketAssets } = await import("./market.js");
  const r = await getMarketAssets();
  return c.json(r.body, r.status as 200);
});
app.get("/market/overview", async (c) => {
  const { getMarketOverview } = await import("./market.js");
  const r = await getMarketOverview();
  return c.json(r.body, r.status as 200);
});

// Discover: active wallets to browse, account facts, federation names (discover.ts).
app.get("/discover/featured", async (c) => {
  const { featuredWallets } = await import("./discover.js");
  return c.json(await featuredWallets());
});
app.get("/discover/account", async (c) => {
  const { accountInfo } = await import("./discover.js");
  const r = await accountInfo(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/discover/resolve", async (c) => {
  const { resolveAddress } = await import("./discover.js");
  const r = await resolveAddress(c.req.query("q") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/discover/directory", async (c) => {
  const { lookupDirectory } = await import("./asset-activity.js");
  return c.json({ ok: true, directory: await lookupDirectory(c.req.query("addresses") ?? "") }, 200);
});
app.get("/asset/holders", async (c) => {
  const { assetHolders } = await import("./asset-activity.js");
  const r = await assetHolders(c.req.query("asset") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/asset/wallet-summary", async (c) => {
  const { assetWalletSummary } = await import("./asset-activity.js");
  const r = await assetWalletSummary(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});

app.get("/prices/history", async (c) => {
  const code = c.req.query("code") ?? "";
  const points = Number(c.req.query("points") ?? 48);
  if (!code.trim()) return c.json({ ok: false, error: "code required" }, 400);
  const { priceHistory } = await import("./prices.js");
  return c.json(await priceHistory(code, points), 200);
});

const POOL_PROTOCOLS = new Set(["blend", "xoxno", "precept"]);
const VAULT_PROTOCOLS = new Set(["defindex", "upshift", "untangled", "sentora"]);
const DEX_PROTOCOLS = new Set(["aqua", "phoenix", "soroswap", "sushi", "comet", "curve"]);

// Native pools catalogue (Blend SDK + XOXNO REST).
// ?protocol=blend|xoxno loads ONLY that leg — a Blend-only view
// never waits on (or pays for) XOXNO. No ?protocol= merges the
// per-protocol shared-cache entries for Discover/canvas.
app.get("/pools", async (c) => {
  const protocol = (c.req.query("protocol") ?? "").toLowerCase();
  const debug = c.req.query("debug") === "excluded";
  if (protocol && !POOL_PROTOCOLS.has(protocol))
    return c.json({ ok: false, error: "unknown protocol" }, 400);
  try {
    if (protocol) {
      const data = await getPoolData(protocol as "blend" | "xoxno" | "precept");
      return c.json({ ok: true, protocol, ...data });
    }
    const data = await getPoolsAll(debug);
    return c.json({ ok: true, ...data });
  } catch (e) {
    return c.json(
      { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) },
      200,
    );
  }
});

// DEX pool boards (Soroban AMMs). ?protocol= loads ONLY that leg — an
// Aqua-only view never waits on (or pays for) Phoenix factory RPC.
// Soroswap/Sushi have no pool catalogue source: they answer ok:true with
// zero rows and a sources reason (never mocked rows).
app.get("/dex/pools", async (c) => {
  const protocol = (c.req.query("protocol") ?? "").toLowerCase();
  if (!protocol || !DEX_PROTOCOLS.has(protocol))
    return c.json({ ok: false, error: "unknown protocol" }, 400);
  try {
    const data = await getDexPools(protocol as DexProtocol);
    return c.json({ ok: true, protocol, ...data });
  } catch (e) {
    return c.json(
      { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) },
      200,
    );
  }
});

// Native positions (address-scoped, never cached per-user). ?protocol=
// skips the other legs' fetchers entirely — an XOXNO-only view does zero
// Blend PoolV2.load calls.
app.get("/positions", async (c) => {
  const address = c.req.query("address") ?? "";
  const protocol = (c.req.query("protocol") ?? "").toLowerCase();
  // C... = a Seidar smart account (positions are read the same way).
  if (!/^[GC][A-Z2-7]{55}$/.test(address))
    return c.json({ ok: false, error: "invalid address" }, 400);
  if (protocol && !POOL_PROTOCOLS.has(protocol))
    return c.json({ ok: false, error: "unknown protocol" }, 400);
  try {
    const scan = await boundedScan(`lend:${address}:${protocol}`, async () => ({
      status: 200,
      body: await getPositions(address, (protocol || undefined) as "blend" | "xoxno" | "precept" | undefined),
    }));
    if ((scan.body as { warming?: boolean }).warming) return c.json(scan.body as object);
    const data = scan.body;
    // Piggyback equity snapshot: fire-and-forget, never delays the response.
    if (data && typeof data === "object" && "ok" in data && data.ok) {
      const d = data as { totalSupplied?: unknown; totalBorrowed?: unknown };
      runInBackground(sampleWallet(address, Number(d.totalSupplied ?? 0), Number(d.totalBorrowed ?? 0)));
    }
    return c.json(data);
  } catch (e) {
    return c.json(
      { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) },
      200,
    );
  }
});

app.get("/portfolio/history", async (c) => {
  const wallet = c.req.query("wallet") ?? "";
  const points = Number(c.req.query("points") ?? 120);
  if (!/^G[A-Z2-7]{55}$/.test(wallet))
    return c.json({ ok: false, error: "invalid wallet" }, 400);
  const r = await getPortfolioHistory(wallet, points);
  return c.json(r, 200);
});

// Native balances (Horizon; USD via Reflector cascade, never CoinGecko).
app.get("/balances", async (c) => {
  const address = c.req.query("address") ?? "";
  if (!/^[GC][A-Z2-7]{55}$/.test(address))
    return c.json({ ok: false, error: "invalid address" }, 400);
  try {
    if (address.startsWith("C")) {
      const { getContractBalances } = await import("./balances.js");
      const extra = (c.req.query("tokens") ?? "").split(",").filter((t) => /^C[A-Z2-7]{55}$/.test(t));
      return c.json(await getContractBalances(address, extra));
    }
    return c.json(await getBalances(address));
  } catch (e) {
    return c.json(
      { ok: false, error: String((e as Error)?.message ?? e).slice(0, 160) },
      200,
    );
  }
});

app.get("/balance", async (c) => {
  const address = c.req.query("address") ?? "";
  if (!/^G[A-Z2-7]{55}$/.test(address))
    return c.json({ error: "invalid address" }, 400);
  const contract = c.req.query("contract") ?? "";
  if (contract) {
    if (!/^C[A-Z2-7]{55}$/.test(contract)) return c.json({ ok: false, error: "invalid contract" }, 400);
    try {
      const sdk = await import("@stellar/stellar-sdk");
      const { sorobanView } = await import("./rpc.js");
      const { tokenMetas } = await import("./token-meta.js");
      const [raw, metas] = await Promise.all([
        sorobanView(contract, "balance", [sdk.Address.fromString(address).toScVal()]).then((v) => BigInt(String(v ?? "0"))),
        tokenMetas([contract]).catch(() => ({}) as Record<string, { code: string; decimals: number }>),
      ]);
      const decimals = metas[contract]?.decimals ?? 7;
      return c.json({ ok: true, contract, decimals, raw: raw.toString(), balance: Number(raw) / 10 ** decimals });
    } catch (e) {
      return c.json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 160) }, 200);
    }
  }
  return c.json(await getBalance(address));
});

app.get("/vaults", async (c) => {
  const protocol = (c.req.query("protocol") ?? "").toLowerCase();
  const fresh = c.req.query("refresh") === "1";
  if (protocol && !VAULT_PROTOCOLS.has(protocol))
    return c.json({ ok: false, error: "unknown protocol" }, 400);
  const data = await getVaults(
    fresh,
    (protocol || undefined) as "defindex" | "upshift" | "untangled" | "sentora" | undefined,
  );
  return c.json({ ok: true, ...data });
});

app.get("/vaults/activity", async (c) => {
  const r = await vaultActivity(c.req.query("address") ?? "", Number(c.req.query("limit") ?? 50));
  return c.json(r.body, r.status as 200);
});

app.get("/vaults/holders", async (c) => {
  const { vaultHolders } = await import("./vault-holders.js");
  const r = await vaultHolders(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});

app.get("/vaults/detail", async (c) => {
  const r = await getVaultDetail(c.req.query("protocol") ?? "", c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});

/* Position scans can take minutes on a cold cache (every pool/vault is read on chain). Answer
   within a deadline with an empty "warming" result instead of holding the browser connection;
   the scan keeps running, so its caches are warm for the next poll. One scan per address.
   A finished scan is only kept for a caller that was told "warming" (its next poll collects it);
   otherwise it is dropped at once, so the refreshes after a transaction read the new state.
   On Workers the scan runs on the starting request's waitUntil, which ends 30 s after that
   response; a cancelled scan never settles, so one older than SCAN_MAX_MS is replaced. */
type Scan = { job: Promise<{ status: number; body: unknown }>; done: boolean; owed: boolean; at: number };
const scans = new Map<string, Scan>();
const SCAN_MAX_MS = 180_000;
async function boundedScan(key: string, run: () => Promise<{ status: number; body: unknown }>, ms = 12_000) {
  let scan = scans.get(key);
  if (scan?.done || (scan && Date.now() - scan.at > SCAN_MAX_MS)) {
    scans.delete(key); // a warming caller collecting its result (or a dead scan); the next read rescans
    if (!scan.done) scan = undefined;
  }
  if (!scan) {
    const s: Scan = { job: run(), done: false, owed: false, at: Date.now() };
    runInBackground(s.job);
    s.job.finally(() => {
      s.done = true;
      if (!s.owed) scans.get(key) === s && scans.delete(key);
      else setTimeout(() => scans.get(key) === s && scans.delete(key), 60_000);
    }).catch(() => {});
    scans.set(key, s);
    scan = s;
  }
  const late = Symbol("late");
  const r = await Promise.race([scan.job, new Promise<typeof late>((res) => setTimeout(() => res(late), ms))]);
  if (r === late) {
    scan.owed = true;
    return { status: 200, body: { ok: true, positions: [], warming: true, notes: ["Still scanning: try again shortly."] } };
  }
  return r;
}

app.get("/vaults/positions", async (c) => {
  const address = c.req.query("address") ?? "";
  const r = await boundedScan(`vaults:${address}`, () => getVaultPositions(address));
  return c.json(r.body as object, r.status as 200);
});

app.post("/vaults/build", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Parameters<typeof buildVaultTx>[0];
  const r = await buildVaultTx(body);
  return c.json(r.body, r.status as 200);
});

app.get("/vaults/snapshots", async (c) => {
  const r = await getSnapshots(
    c.req.query("protocol") ?? "",
    c.req.query("address") ?? "",
    c.req.query("days"),
  );
  return c.json(r.body, r.status as 200);
});

app.get("/vaults/watches", async (c) => {
  const r = await listWatches(c.req.query("wallet") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/vaults/watches", async (c) => {
  const r = await upsertWatch(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.patch("/vaults/watches", async (c) => {
  const r = await touchWatch(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.delete("/vaults/watches", async (c) => {
  const r = await deleteWatch(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

// ---------- swap / submit / icons / chain ----------

/** Seidar service fee rates actually charged on this network (fees.ts). */
app.get("/fees", async (c) => {
  const r = await feeInfo();
  return c.json(r.body, r.status as 200);
});
app.post("/swap/quote", async (c) => {
  const r = await quoteSwap(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.post("/swap/build", async (c) => {
  const r = await buildSwap(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.post("/swap/send", async (c) => {
  const r = await sendSwap(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.get("/swap/tokens", async (c) => {
  const r = await getSwapTokens();
  return c.json(r.body, r.status as 200);
});

app.post("/tx/send", async (c) => {
  const r = await sendTx(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

// Public analytics (analytics.seidar.xyz): aggregate, hashed, measured only.
// Wallet sign-in (SEP-53 signed challenge -> 7-day bearer session), then profiles and the token
// watchlist (profiles.ts). Profile reads are public; writes and the watchlist need the session.
app.get("/auth/challenge", async (c) => {
  const { getChallenge } = await import("./auth.js");
  const r = await getChallenge(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/auth/verify", async (c) => {
  const { verifySignIn } = await import("./auth.js");
  const r = await verifySignIn(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.get("/profiles/search", async (c) => {
  const { searchProfiles } = await import("./profiles.js");
  const r = await searchProfiles(c.req.query("q") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/profiles", async (c) => {
  const { getProfiles } = await import("./profiles.js");
  const r = await getProfiles((c.req.query("addresses") ?? "").split(",").filter(Boolean));
  return c.json(r.body, r.status as 200);
});
app.get("/profile/available", async (c) => {
  const { usernameAvailable } = await import("./profiles.js");
  const r = await usernameAvailable(c.req.query("username") ?? "", c.req.query("address") ?? undefined);
  return c.json(r.body, r.status as 200);
});
app.put("/profile", async (c) => {
  const { saveProfile } = await import("./profiles.js");
  const r = await saveProfile(c.req.query("address") ?? "", c.req.header("authorization"), await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
// Follows: counts are public, following needs the follower's wallet session.
app.get("/follows", async (c) => {
  const { getFollows } = await import("./profiles.js");
  const r = await getFollows(c.req.query("address") ?? "", c.req.query("viewer") ?? undefined);
  return c.json(r.body, r.status as 200);
});
// The wallets `address` follows (own profile's Following modal), with profile names/pictures.
app.get("/following", async (c) => {
  const { getFollowing } = await import("./profiles.js");
  const r = await getFollowing(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});
app.put("/follow", async (c) => {
  const { setFollow } = await import("./profiles.js");
  const body = (await c.req.json().catch(() => ({}))) as { target?: unknown };
  const r = await setFollow(c.req.query("address") ?? "", c.req.header("authorization"), String(body.target ?? ""), true);
  return c.json(r.body, r.status as 200);
});
app.delete("/follow", async (c) => {
  const { setFollow } = await import("./profiles.js");
  const r = await setFollow(c.req.query("address") ?? "", c.req.header("authorization"), c.req.query("target") ?? "", false);
  return c.json(r.body, r.status as 200);
});
app.put("/follow/notify", async (c) => {
  const { setFollowNotify } = await import("./profiles.js");
  const body = (await c.req.json().catch(() => ({}))) as { target?: unknown; notify?: unknown };
  const r = await setFollowNotify(
    c.req.query("address") ?? "",
    c.req.header("authorization"),
    String(body.target ?? ""),
    Boolean(body.notify),
  );
  return c.json(r.body, r.status as 200);
});
app.get("/watchlist", async (c) => {
  const { getWatchlist } = await import("./profiles.js");
  const r = await getWatchlist(c.req.query("address") ?? "", c.req.header("authorization"));
  return c.json(r.body, r.status as 200);
});
app.get("/workspace", async (c) => {
  const { getWorkspace } = await import("./profiles.js");
  const r = await getWorkspace(c.req.query("address") ?? "", c.req.header("authorization"));
  return c.json(r.body, r.status as 200);
});
app.put("/workspace", async (c) => {
  const { saveWorkspace } = await import("./profiles.js");
  const r = await saveWorkspace(c.req.query("address") ?? "", c.req.header("authorization"), await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
// News about one token (Watchlist News panel): publishers, Google News, Stellar feeds; optional AI summary.
app.get("/news/token", async (c) => {
  const { tokenNews } = await import("./token-news.js");
  const r = await tokenNews({ code: c.req.query("code"), issuer: c.req.query("issuer"), contract: c.req.query("contract"), name: c.req.query("name") });
  return c.json(r.body, r.status as 200);
});
// Live DeFi feed (Portfolio Feed tab): Blend auctions/lending/rates, vaults, Zenex perps, depegs & spikes.
app.get("/feed", async (c) => {
  const { getLiveFeed } = await import("./feed.js");
  const following = (c.req.query("following") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const r = await getLiveFeed(following);
  return c.json(r.body, r.status as 200);
});
app.put("/watchlist", async (c) => {
  const { saveWatchlist } = await import("./profiles.js");
  const r = await saveWatchlist(c.req.query("address") ?? "", c.req.header("authorization"), await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

app.get("/analytics/summary", async (c) => {
  const r = await analyticsSummary();
  return c.json(r.body, r.status as 200);
});
app.post("/analytics/ping", async (c) => {
  const r = await pingWallet(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
// Owner-only adjustments: authenticated with ANALYTICS_ADMIN_TOKEN (Bearer).
app.get("/analytics/admin/adjustments", async (c) => {
  if (!isAnalyticsAdmin(c.req.header("authorization"))) return c.json({ ok: false, error: "unauthorized" }, 401);
  const r = await analyticsAdjustments();
  return c.json(r.body, r.status as 200);
});
app.put("/analytics/admin/adjustments", async (c) => {
  if (!isAnalyticsAdmin(c.req.header("authorization"))) return c.json({ ok: false, error: "unauthorized" }, 401);
  const r = await writeAdjustments(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

app.post("/blend/build", async (c) => {
  const r = await buildBlendTx(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

// Unified lending actions (Blend / XOXNO) -> unsigned XDR.
app.post("/lending/build", async (c) => {
  const r = await buildLending(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});

// Leverage loops: how much can be borrowed in the next Blend submit while
// health stays >= minHealth (oracle prices, reserve factors).
// Blend: claim pending BLND emissions in one pool.
app.post("/lending/claim", async (c) => {
  const r = await buildBlendClaim(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.get("/lending/borrow-capacity", async (c) => {
  const pool = c.req.query("pool") ?? "";
  const account = c.req.query("account") ?? "";
  const asset = c.req.query("asset") ?? "";
  const addAsset = c.req.query("addAsset") ?? "";
  const addAmount = c.req.query("addAmount") ?? "0";
  const minHealth = Number(c.req.query("minHealth") ?? 1.1);
  const C = /^C[A-Z2-7]{55}$/;
  if (!C.test(pool) || !/^[GC][A-Z2-7]{55}$/.test(account) || !C.test(asset))
    return c.json({ ok: false, error: "pool, account and asset required" }, 400);
  if (!(minHealth >= 1.01 && minHealth <= 5) || !/^\d+$/.test(addAmount) || (addAmount !== "0" && !C.test(addAsset)))
    return c.json({ ok: false, error: "bad minHealth / addAsset / addAmount" }, 400);
  try {
    const { borrowCapacity } = await import("./blend-position.js");
    const cap = await borrowCapacity(pool, account, asset, minHealth, addAmount !== "0" ? { asset: addAsset, amount: BigInt(addAmount) } : undefined);
    return c.json({ ok: true, amount: cap.toString() });
  } catch (e) {
    return c.json({ ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) }, 200);
  }
});

// Blend leverage: one transaction through Seidar's leverage contract when it is configured
// (BLEND_LEVERAGE_CONTRACT), otherwise a loop of supply + borrow / swap steps.
app.get("/lending/blend/leverage", async (c) => {
  const { blendLeverageContract } = await import("./lending.js");
  return c.json({ ok: true, oneStep: blendLeverageContract() != null, contract: blendLeverageContract() });
});
app.post("/lending/blend/leverage/close", async (c) => {
  const { buildBlendLeverageClose } = await import("./lending.js");
  const r = await buildBlendLeverageClose(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/lending/blend/leverage", async (c) => {
  const { buildBlendLeverage } = await import("./lending.js");
  const r = await buildBlendLeverage(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
// XOXNO leverage in one transaction (flash-borrow, swap, supply as collateral).
app.post("/lending/xoxno/multiply", async (c) => {
  const { buildXoxnoMultiply } = await import("./lending.js");
  const r = await buildXoxnoMultiply(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/lending/xoxno/multiply/close", async (c) => {
  const { buildXoxnoMultiplyClose } = await import("./lending.js");
  const r = await buildXoxnoMultiplyClose(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});

// Lending market historical snapshots (hourly APY / TVL / utilization) and live public activity.
app.get("/lending/snapshots", async (c) => {
  const { getLendSnapshots } = await import("./lending-snapshots.js");
  const r = await getLendSnapshots(
    c.req.query("protocol") ?? "",
    c.req.query("pool") ?? "",
    c.req.query("asset") ?? "",
    c.req.query("days"),
  );
  return c.json(r.body, r.status as 200);
});

app.get("/lending/activity", async (c) => {
  const { lendingActivity } = await import("./lending-activity.js");
  const r = await lendingActivity(
    c.req.query("protocol") ?? "",
    c.req.query("pool") ?? "",
    c.req.query("assets") ?? c.req.query("asset") ?? "",
    Number(c.req.query("limit") ?? 50),
  );
  return c.json(r.body, r.status as 200);
});

app.post("/lending/migrate/blend-xoxno", async (c) => {
  const r = await buildBlendToXoxno(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});

// Automations (OZ smart account + guard + keeper; services/api/src/automation.ts). Inert in
// production until the audited contracts are deployed (automationConfig().enabled); the app gates
// the UI on NEXT_PUBLIC_ENABLE_AUTOMATIONS and on /automation/config.enabled.
const auto = () => import("./automation.js");
app.get("/automation/config", async (c) => c.json((await (await auto()).getAutomationConfig()).body, 200));
app.get("/automation/accounts", async (c) => {
  const r = await (await auto()).listSmartAccounts(c.req.query("owner") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/automation/account/deploy", async (c) => {
  const r = await (await auto()).deployAccount(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/automation/account/register", async (c) => {
  const r = await (await auto()).registerAccount(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.get("/automation/state", async (c) => {
  const r = await (await auto()).listAutomation(c.req.query("owner") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/automation/account/transfer", async (c) => {
  const r = await (await auto()).buildAccountTransfer(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.get("/automation/account/balances", async (c) => {
  const r = await (await auto()).accountBalances(c.req.query("account") ?? "", (c.req.query("tokens") ?? "").split(",").filter(Boolean));
  return c.json(r.body, r.status as 200);
});
app.get("/automation/aqua", async (c) => {
  const r = await (await auto()).automationAqua(c.req.query("pool") ?? "", c.req.query("account") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/automation/rules", async (c) => {
  const r = await (await auto()).listRules(c.req.query("account") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/automation/rule/build", async (c) => {
  const r = await (await auto()).buildRuleStep(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/automation/rule/remove", async (c) => {
  const r = await (await auto()).buildRemoveRule(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/automation/register", async (c) => {
  const r = await (await auto()).registerAutomation(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.post("/automation/status", async (c) => {
  const r = await (await auto()).setAutomationStatus(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});
app.get("/automation/position", async (c) => {
  const r = await (await auto()).automationPosition(c.req.query("account") ?? "", c.req.query("pool") ?? "", c.req.query("accountId") ?? undefined);
  return c.json(r.body, r.status as 200);
});
app.get("/automation/price", async (c) => {
  const r = await (await auto()).automationPrice(c.req.query("pool") ?? "", c.req.query("base") ?? "", c.req.query("quote") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/automation/reserves", async (c) => {
  const r = await (await auto()).automationReserves(c.req.query("pool") ?? "", c.req.query("spoke") ?? undefined, c.req.query("hub") ?? undefined);
  return c.json(r.body, r.status as 200);
});

// Account history with one lending protocol (decoded Horizon operations).
// Bridge into Stellar (Allbridge Core over NEAR Intents).
// Into Stellar from other networks: NEAR Intents 1Click, refunds kept for the recipient (intents-in.ts).
app.get("/bridge/in/networks", async (c) => {
  const { inNetworks } = await import("./intents-in.js");
  return c.json(await inNetworks(), 200);
});
app.post("/bridge/in/quote", async (c) => {
  const { inQuote } = await import("./intents-in.js");
  return c.json(await inQuote(await c.req.json().catch(() => ({}))), 200);
});
app.get("/bridge/in/status", async (c) => {
  const { inStatus } = await import("./intents-in.js");
  return c.json(await inStatus(c.req.query("depositAddress") ?? "", c.req.query("memo") ?? undefined), 200);
});
app.post("/bridge/in/submit", async (c) => {
  const { inSubmit } = await import("./intents-in.js");
  return c.json(await inSubmit(await c.req.json().catch(() => ({}))), 200);
});
// Out of Stellar: USDC over Circle CCTP V2 with forwarding (cctp.ts).
app.get("/bridge/out/routes", async (c) => {
  const { cctpRoutes } = await import("./cctp.js");
  return c.json(await cctpRoutes(), 200);
});
app.post("/bridge/out/build", async (c) => {
  const { cctpBuild } = await import("./cctp.js");
  return c.json(await cctpBuild(await c.req.json().catch(() => ({}))), 200);
});
app.get("/bridge/out/status", async (c) => {
  const { cctpStatus } = await import("./cctp.js");
  return c.json(await cctpStatus(c.req.query("hash") ?? ""), 200);
});
app.get("/bridge/routes", async (c) => {
  const { bridgeRoutes } = await import("./bridge.js");
  return c.json(await bridgeRoutes().catch((e) => ({ ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 160) })));
});
app.post("/bridge/quote", async (c) => {
  const { bridgeQuote } = await import("./bridge.js");
  return c.json(await bridgeQuote(await c.req.json().catch(() => ({}))));
});
app.post("/bridge/deposit", async (c) => {
  const { bridgeDeposit } = await import("./bridge.js");
  return c.json(await bridgeDeposit(await c.req.json().catch(() => ({}))));
});
app.post("/bridge/out/agg-build", async (c) => {
  const { bridgeOutBuild } = await import("./bridge.js");
  return c.json(await bridgeOutBuild(await c.req.json().catch(() => ({}))));
});
app.post("/bridge/submit", async (c) => {
  const { bridgeSubmit } = await import("./bridge.js");
  return c.json(await bridgeSubmit(await c.req.json().catch(() => ({}))).catch(() => ({ ok: true })));
});

// Everything an account did, classified: ?address=G...&kind=all|swaps|transfers|positions&cursor=
app.get("/activity", async (c) => {
  const { getActivity } = await import("./activity.js");
  const r = await getActivity(c.req.query("address") ?? "", c.req.query("kind") ?? "all", c.req.query("cursor") ?? "");
  return c.json(r.body, r.status as 200);
});

app.get("/history", async (c) => {
  const r = await getHistory(
    c.req.query("address") ?? "",
    (c.req.query("protocol") ?? "").toLowerCase(),
    c.req.query("owner") ?? "",
    c.req.query("contract") ?? "",
  );
  return c.json(r.body, r.status as 200);
});

// DEX liquidity (Soroswap / Aqua / Phoenix): LP position + deposit/withdraw.
// Lendable assets (plain supply, never collateral): Blend pools, XOXNO hubs.
app.get("/lend/markets", async (c) => {
  const { getLendMarkets } = await import("./lend-markets.js");
  const r = await getLendMarkets();
  return c.json(r.body, r.status as 200);
});
// Every LP position an address holds (Soroswap / Aqua / Phoenix).
app.get("/dex/positions", async (c) => {
  const { getLpPositions } = await import("./lp-positions.js");
  const address = c.req.query("address") ?? "";
  const r = await boundedScan(`lp:${address}`, () => getLpPositions(address));
  return c.json(r.body as object, r.status as 200);
});
app.get("/dex/position", async (c) => {
  const r = await lpPosition({ protocol: c.req.query("protocol"), pool: c.req.query("pool"), address: c.req.query("address") });
  return c.json(r.body, r.status as 200);
});
// Pool page: daily TVL / volume history and the latest trades.
app.get("/dex/pool/history", async (c) => {
  const { poolHistory } = await import("./pool-activity.js");
  const r = await poolHistory(c.req.query("protocol") ?? "", c.req.query("pool") ?? "");
  return c.json(r.body, r.status as 200);
});
app.get("/dex/pool/trades", async (c) => {
  const { poolTrades } = await import("./pool-activity.js");
  const tokens = (c.req.query("tokens") ?? "").split(",").filter(Boolean);
  const r = await poolTrades(c.req.query("protocol") ?? "", c.req.query("pool") ?? "", tokens, Number(c.req.query("limit") ?? 30));
  return c.json(r.body, r.status as 200);
});
// Aqua concentrated pools: range positions.
// Concentrated liquidity (price ranges): Aqua CL pools and Sushi V3 (?protocol=sushi).
app.get("/dex/cl/pool", async (c) => {
  const pool = c.req.query("pool") ?? "";
  const r = c.req.query("protocol") === "sushi" ? await (await import("./sushi-cl.js")).sushiPool(pool) : await (await import("./aqua-cl.js")).clPool(pool);
  return c.json(r.body, r.status as 200);
});
app.get("/dex/cl/positions", async (c) => {
  const pool = c.req.query("pool") ?? "";
  const address = c.req.query("address") ?? "";
  const r =
    c.req.query("protocol") === "sushi"
      ? await (await import("./sushi-cl.js")).sushiPositions(pool, address)
      : await (await import("./aqua-cl.js")).clPositions(pool, address);
  return c.json(r.body, r.status as 200);
});
app.post("/dex/cl/build", async (c) => {
  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const r = body.protocol === "sushi" ? await (await import("./sushi-cl.js")).buildSushi(body) : await (await import("./aqua-cl.js")).buildCl(body);
  return c.json(r.body, r.status as 200);
});
app.get("/dex/aqua/pool", async (c) => {
  const r = await aquaPoolInfo(c.req.query("pool") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/dex/liquidity/build", async (c) => {
  const r = await buildLiquidity(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});

// Token icons for every DEX token (per contract; per code where unambiguous).
app.get("/tokens/icons", async (c) => {
  const { dexTokenIcons } = await import("./token-icons.js");
  const r = await dexTokenIcons();
  return c.json(r.body, r.status as 200);
});

app.get("/lending/xoxno/accounts", async (c) => {
  const r = await xoxnoAccounts(c.req.query("owner") ?? "");
  return c.json(r.body, r.status as 200);
});

app.get("/lending/xoxno/limits", async (c) => {
  const { xoxnoLimits } = await import("./lending.js");
  const r = await xoxnoLimits();
  return c.json(r.body, r.status as 200);
});

app.get("/lending/xoxno/markets", async (c) => {
  const r = await xoxnoMarkets();
  return c.json(r.body, r.status as 200);
});

// In-app feedback (text + up to 4 images), emailed to the team. A few per IP per 10 minutes.
app.post("/feedback", async (c) => {
  const ip = c.req.header("cf-connecting-ip")?.trim() || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`feedback:${ip}`, 5, 10 * 60_000).ok) return c.json({ ok: false, error: "You've sent a lot of feedback just now. Try again in a few minutes." }, 429);
  const r = await submitFeedback(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

// Zenex perps: market, candles, trades, account state, and order / vault builders.
app.get("/zenex/markets", async (c) => {
  const { zenexMarkets } = await import("./zenex.js");
  const r = await zenexMarkets();
  return c.json(r.body, r.status as 200);
});
app.get("/zenex/market", async (c) => {
  const { zenexMarket } = await import("./zenex.js");
  const r = await zenexMarket(c.req.query("market"));
  return c.json(r.body, r.status as 200);
});
app.get("/zenex/candles", async (c) => {
  const { zenexCandles } = await import("./zenex.js");
  const r = await zenexCandles({ symbol: c.req.query("symbol"), resolution: c.req.query("resolution"), from: c.req.query("from"), to: c.req.query("to"), countback: c.req.query("countback") });
  return c.json(r.body, r.status as 200);
});
app.get("/zenex/trades", async (c) => {
  const { zenexTrades } = await import("./zenex.js");
  const r = await zenexTrades(c.req.query("market"), Number(c.req.query("limit") ?? 30));
  return c.json(r.body, r.status as 200);
});
app.get("/zenex/account", async (c) => {
  const { zenexAccount } = await import("./zenex.js");
  const r = await zenexAccount(c.req.query("address") ?? "", c.req.query("market"));
  return c.json(r.body, r.status as 200);
});
app.post("/zenex/build", async (c) => {
  const { zenexBuild } = await import("./zenex.js");
  const r = await zenexBuild(await c.req.json().catch(() => null));
  return c.json(r.body, r.status as 200);
});

// Predict (Polymarket on Stellar via Privy + Gnosis Safe + Circle CCTP V2).
app.get("/predict/geoblock", async (c) => {
  const { checkGeoblock } = await import("./predict/polymarket.js");
  return c.json(await checkGeoblock());
});
app.get("/predict/markets", async (c) => {
  const { listPredictMarkets } = await import("./predict/polymarket.js");
  try {
    const r = await listPredictMarkets({
      category: c.req.query("category"),
      tag: c.req.query("tag"),
      q: c.req.query("q"),
      sort: c.req.query("sort") as "volume24hr" | "volume" | "liquidity" | "endDate" | undefined,
      limit: Number(c.req.query("limit")) || 36,
      offset: Number(c.req.query("offset")) || 0,
    });
    return c.json(r);
  } catch (e) {
    return c.json({ ok: false, events: [], hasMore: false, nextOffset: 0, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/fast", async (c) => {
  const { listFastCryptoMarkets } = await import("./predict/polymarket.js");
  try {
    return c.json(await listFastCryptoMarkets());
  } catch (e) {
    return c.json({ ok: false, rounds: [], error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/event", async (c) => {
  const slug = c.req.query("slug")?.trim() ?? "";
  if (!slug) return c.json({ ok: false, error: "slug required" }, 400);
  const { getPredictEvent } = await import("./predict/polymarket.js");
  try {
    const r = await getPredictEvent(slug, c.req.query("tokenId"));
    return c.json(r, r.ok ? 200 : 404);
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/book", async (c) => {
  const tokenId = c.req.query("tokenId")?.trim() ?? "";
  if (!tokenId) return c.json({ ok: false, error: "tokenId required" }, 400);
  const { getPredictBook } = await import("./predict/polymarket.js");
  try {
    const book = await getPredictBook(tokenId);
    return c.json({ ok: true, book });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/history", async (c) => {
  const tokenId = c.req.query("tokenId")?.trim() ?? "";
  if (!tokenId) return c.json({ ok: false, error: "tokenId required" }, 400);
  const interval = (c.req.query("interval") ?? "1d") as "1h" | "6h" | "1d" | "1w" | "1m" | "max";
  const { getPredictHistory } = await import("./predict/polymarket.js");
  try {
    return c.json(await getPredictHistory(tokenId, interval));
  } catch (e) {
    return c.json({ ok: false, history: [], error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/histories", async (c) => {
  const raw = c.req.query("tokenIds") ?? "";
  const tokenIds = raw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
  if (tokenIds.length === 0) return c.json({ ok: false, error: "tokenIds required" }, 400);
  const interval = (c.req.query("interval") ?? "1d") as "1h" | "6h" | "1d" | "1w" | "1m" | "max";
  const { getPredictHistories } = await import("./predict/polymarket.js");
  try {
    return c.json(await getPredictHistories(tokenIds, interval));
  } catch (e) {
    return c.json({ ok: false, histories: {}, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/crypto-live", async (c) => {
  const asset = (c.req.query("asset") ?? "").trim().toUpperCase();
  const startTime = Number(c.req.query("startTime"));
  const intervalSec = Number(c.req.query("intervalSec")) || 300;
  if (!asset || !Number.isFinite(startTime) || startTime <= 0) {
    return c.json({ ok: false, error: "asset and startTime required" }, 400);
  }
  const { getFastCryptoLive } = await import("./predict/polymarket.js");
  try {
    return c.json(await getFastCryptoLive({ asset, startTime, intervalSec }));
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/crypto-chart", async (c) => {
  const asset = (c.req.query("asset") ?? "").trim().toUpperCase();
  const range = (c.req.query("range") ?? "1m") as "1h" | "6h" | "1d" | "1w" | "1m" | "max";
  if (!asset) {
    return c.json({ ok: false, error: "asset required" }, 400);
  }
  const { getCryptoSpotChart } = await import("./predict/polymarket.js");
  try {
    return c.json(await getCryptoSpotChart({ asset, range }));
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});
app.get("/predict/portfolio", async (c) => {
  const { getPredictPortfolio } = await import("./predict/positions.js");
  const r = await getPredictPortfolio(c.req.query("address") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/predict/activate", async (c) => {
  const { activatePredictAccount } = await import("./predict/bridge.js");
  const body = (await c.req.json().catch(() => ({}))) as { address?: string };
  const r = await activatePredictAccount(body.address ?? "", c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/settings", async (c) => {
  const { updatePredictSettings } = await import("./predict/bridge.js");
  const r = await updatePredictSettings(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/buy/build", async (c) => {
  const { startBuyIntent } = await import("./predict/bridge.js");
  const r = await startBuyIntent(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/intent/advance", async (c) => {
  const { advanceIntent } = await import("./predict/bridge.js");
  const r = await advanceIntent(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/sell", async (c) => {
  const { sellPosition } = await import("./predict/bridge.js");
  const r = await sellPosition(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/claim", async (c) => {
  const { claimPosition } = await import("./predict/bridge.js");
  const r = await claimPosition(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/withdraw", async (c) => {
  const { withdrawToStellar } = await import("./predict/bridge.js");
  const r = await withdrawToStellar(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});
app.post("/predict/withdraw/claim-xdr", async (c) => {
  const { buildStellarClaimXdr } = await import("./predict/bridge.js");
  const r = await buildStellarClaimXdr(await c.req.json().catch(() => null), c.req.header("Authorization"));
  return c.json(r.body, r.status as 200);
});

// Header bell: per-wallet notifications (Postgres).
app.get("/notifications", async (c) => {
  const r = await listNotes(c.req.query("wallet") ?? "");
  return c.json(r.body, r.status as 200);
});
app.post("/notifications", async (c) => {
  const r = await createNote(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});
app.patch("/notifications", async (c) => {
  const r = await markNotes(await c.req.json().catch(() => ({})));
  return c.json(r.body, r.status as 200);
});

// Classic asset logo: ?asset=CODE:ISSUER -> 302 to the image, 404 when none is published.
app.get("/token/logo", async (c) => {
  const [code, issuer] = (c.req.query("asset") ?? "").split(":");
  if (!/^[A-Za-z0-9]{1,12}$/.test(code ?? "") || !/^G[A-Z2-7]{55}$/.test(issuer ?? ""))
    return c.json({ ok: false, error: "asset required" }, 400);
  const { tokenLogo } = await import("./token-logo.js");
  const url = await tokenLogo(code, issuer);
  if (!url) return c.json({ ok: false, error: "no-logo" }, 404);
  c.header("Cache-Control", "public, max-age=86400");
  const ipfs = url.match(/\/ipfs\/([^/?#]+)/) ?? url.match(/^ipfs:\/\/([^/?#]+)/);
  return c.redirect(ipfs ? `/icon?cid=${ipfs[1]}` : url, 302);
});

app.get("/icon", async (c) => {
  const r = await getIcon(c.req.query("cid") ?? "");
  if ("bytes" in r) {
    return new Response(r.bytes, {
      headers: { "Content-Type": r.type, "Cache-Control": "public, max-age=604800, immutable" },
    });
  }
  return c.json(r.body, r.status as 200);
});

// (Removed: /activity + /automation read the retired testnet guardian;
// automation state now lives under /automation/*.)

// Price warmer: 30s refresh of majors so all clients share 2 req/min upstream
// instead of N × polling. Pool/vault warmers move natively in the next step.
// Started explicitly by the Node entrypoint (server.ts) or a platform Cron
// trigger — importing this module (tests, Workers) has zero side effects.
const WARM_CODES = ["XLM", "USDC", "EURC", "BTC", "ETH", "AQUA"];
let lastSnapshotAt = 0;
async function warmPrices() {
  try {
    const out = await livePrices(WARM_CODES);
    // Own history: snapshot spot every 15 min (30-day retention, served
    // hourly for charts; 24h change reads off the same table).
    if (Date.now() - lastSnapshotAt > 15 * 60_000) {
      lastSnapshotAt = Date.now();
      const { snapshotPrices } = await import("./prices.js");
      await snapshotPrices(out.prices);
    }
  } catch {
    // warmer failures must never crash the process
  }
}

/** One warmer pass for a Worker cron tick (every minute); cadences follow the clock. */
export async function runWarmersOnce(at: Date): Promise<void> {
  const m = at.getUTCMinutes();
  const jobs: Promise<unknown>[] = [
    (async () => {
      const out = await livePrices(WARM_CODES).catch(() => null);
      if (out && m % 15 === 0) {
        const { snapshotPrices } = await import("./prices.js");
        await snapshotPrices(out.prices);
      }
    })(),
  ];
  if (m % 10 === 0) jobs.push(import("./price-chart.js").then((x) => x.warmCharts()));
  if (m % 2 === 1) jobs.push(withNetwork("mainnet", () => import("./follow-alerts.js").then((x) => x.checkFollowTradeAlerts())));
  // Home's market data: warmed only where Home is live (MARKET_WARM=1); until then /market/* builds on demand.
  if (m % 5 === 4 && process.env.MARKET_WARM === "1") jobs.push(import("./market.js").then((x) => x.warmMarket()));
  if (m % 5 === 0)
    jobs.push(
      withNetwork("mainnet", async () => {
        for (const v of ["soroswap", "phoenix", "sushi", "aqua", "comet", "curve"] as const) await getDexPools(v).catch(() => null);
      }),
    );
  // Heavy lists: a Worker request on a cold key waits for the whole build (the vault catalogue
  // reads ~120 contracts), so the cron keeps them cached. Stale entries refresh in the background
  // (drained by the caller); a missing one is built here instead of in a user's request.
  if (m % 5 === 2)
    jobs.push(
      withNetwork("mainnet", async () => {
        const [{ getLendMarkets }, { snapshotLendMarkets }] = await Promise.all([
          import("./lend-markets.js"),
          import("./lending-snapshots.js"),
        ]);
        await Promise.allSettled([getVaults(), getPoolData("blend"), getPoolData("xoxno"), getPoolData("precept"), getLendMarkets()]);
        await snapshotLendMarkets();
      }),
    );
  await Promise.allSettled(jobs);
}

/** Start background refresh loops (Node/Containers only, not Workers). */
export function startWarmers(): void {
  setInterval(warmPrices, 30_000);
  warmPrices();
  // Price charts: keep every recently viewed chart (and the common ones) warm gently.
  const warmChartsNow = () => import("./price-chart.js").then((m) => m.warmCharts()).catch(() => null);
  setTimeout(warmChartsNow, 30_000);
  setInterval(warmChartsNow, 10 * 60_000);
  // Swap activity (volume, trades, fee APY) for Aqua / Soroswap / Phoenix /
  // Sushi: scan at boot and keep warm, so pool & market pages never wait on it.
  const warmActivity = () =>
    withNetwork("mainnet", async () => {
      await getDexPools("aqua").catch(() => null);
      for (const v of ["soroswap", "phoenix", "sushi", "comet", "curve"] as const) await getDexPools(v).catch(() => null);
    });
  setInterval(warmActivity, 5 * 60_000);
  setTimeout(warmActivity, 5_000);
  // Home's market overview (Stellar Expert, DefiLlama).
  const warmMarketNow = () => import("./market.js").then((m) => m.warmMarket()).catch(() => null);
  setTimeout(warmMarketNow, 10_000);
  setInterval(warmMarketNow, 5 * 60_000);
  // Follow trade alerts (mainnet Horizon scan for wallets watched with notify = 1).
  const checkFollowsNow = () =>
    withNetwork("mainnet", () => import("./follow-alerts.js").then((m) => m.checkFollowTradeAlerts())).catch(() => null);
  setInterval(checkFollowsNow, 60_000);
  // Hourly lending market snapshots (DB-deduped at 55 min).
  const snapLendNow = () =>
    withNetwork("mainnet", () => import("./lending-snapshots.js").then((m) => m.snapshotLendMarkets())).catch(() => null);
  setTimeout(snapLendNow, 25_000);
  setInterval(snapLendNow, 30 * 60_000);
}

// Balances stream helper route: clients prefer Horizon SSE
// (EventSource horizon.../accounts/{addr}/effects?cursor=now); this documents it.
app.get("/balances/stream", (c) => {
  const address = c.req.query("address") ?? "";
  if (!/^G[A-Z2-7]{55}$/.test(address))
    return c.json({ ok: false, error: "invalid address" }, 400);
  return c.json({
    ok: true,
    sse: `${horizonUrl()}/accounts/${address}/effects?cursor=now`,
    fallback: `/api/balances?address=${address}`,
    note: "SSE pushes XLM+trustline changes; pool/vault legs stay warmer-fed.",
  });
});

// Seidar Agent (Claude): read-only chat over this API's own data. Each call costs model tokens,
// so it has its own, tighter per-IP limit on top of the global one.
const RL_AGENT_LIMIT = Number(process.env.API_RL_AGENT_LIMIT) || 12;
app.post("/agent/chat", async (c) => {
  const ip = c.req.header("cf-connecting-ip")?.trim() || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`agent:${ip}`, RL_AGENT_LIMIT, RL_WINDOW).ok) return c.json({ ok: false, error: "Too many agent messages. Wait a minute and try again." }, 429);
  const body = await c.req.json().catch(() => ({}));
  const r = await agentChat(body, async (path, init) => {
    const res = await app.request(path, { ...init, headers: { ...(init?.headers as Record<string, string>), "cf-connecting-ip": "agent" } });
    return res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  });
  return c.json(r.body, r.status as 200);
});

export default app;
