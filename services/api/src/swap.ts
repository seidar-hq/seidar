// Swap aggregators (Soroswap + XOXNO) + token registry + XDR submit + icon proxy.
// Ported verbatim from apps/app/src/lib/soroswap.ts and
// app/api/{swap/quote,swap/build,swap/send,swap/tokens,tx/send,icon}/route.ts.
// SOROSWAP_API_KEY stays server-side (services/api env, never the browser).

import { recordSubmitted, type TxMeta } from "./analytics.js";
import { cacheGetEntry, cacheSet, singleFlight } from "@seidar/cache";
import { horizonUrl, isTestnet, networkPassphrase, TESTNET } from "./net.js";
import { sorobanView } from "./rpc.js";
import { tokenMetas } from "./token-meta.js";
import { submitAndWait } from "./rpc.js";
import { invokeFor } from "./invoke.js";
import { aggregator, encodeRoutes, SMART_SWAP_PROTOCOLS, type RawTrade } from "./swap-route.js";
import { MAX_FEE_BPS, netOf, routerAddress, swapFeeBps } from "./fees.js";
import { routeUsesCurve } from "./xoxno-route.js";

export const SORO_BASE = "https://api.soroswap.finance";
export const soroNetwork = () => (isTestnet() ? "testnet" : "mainnet");
export const SORO_PROTOCOLS = ["soroswap", "phoenix", "aqua", "sdex", "sushi"];

export const XOXNO_BASE = (process.env.XOXNO_QUOTE_URL?.trim() || "https://stellar-swap.xoxno.com").replace(/\/+$/, "");
export const XOXNO_ROUTER =
  process.env.XOXNO_ROUTER?.trim() || "CCVENFSVCBYDHVOACFZXMNNYVOZ3LKXPZYU5LUI4N7KTXOKRVYD7F3TR";

export const DEFAULT_XOXNO_REFERRAL_ID = 2;

export function xoxnoReferralId(): number {
  const raw = process.env.XOXNO_REFERRAL_ID?.trim();
  if (!raw) return DEFAULT_XOXNO_REFERRAL_ID;
  if (!/^\d+$/.test(raw)) throw new Error("XOXNO_REFERRAL_ID must be an unsigned integer");
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 0 || id > 0xffffffff)
    throw new Error("XOXNO_REFERRAL_ID must be between 0 and 4294967295");
  return id;
}

type XoxnoHop = {
  dex?: string;
  address?: string;
  from?: string;
  to?: string;
  amountIn?: string;
  amountOut?: string;
};

type XoxnoPath = { splitPpm?: number; swaps?: XoxnoHop[] };

type XoxnoRaw = {
  platform?: string;
  amountIn?: string;
  amountOut?: string;
  amountOutMin?: string;
  priceImpact?: number;
  routeXdr?: string;
  paths?: XoxnoPath[];
  hops?: XoxnoHop[];
  feeBps?: number;
  feeAmount?: string;
  feeOnInput?: boolean;
  snapshot?: unknown;
};

type RoutePlanEntry = { swapInfo: { protocol: string; path: string[] }; percent?: string };

const XOXNO_DEX: Record<string, string> = {
  Soroswap: "soroswap",
  Aquarius: "aqua",
  Phoenix: "phoenix",
  Sushi: "sushi",
  CometDex: "comet",
  Curve: "curve",
};

const xoxnoDex = (dex: unknown) => XOXNO_DEX[String(dex)] ?? String(dex ?? "").toLowerCase();

async function xoxnoGet(params: Record<string, unknown>, ms = 12_000): Promise<unknown> {
  const u = new URL(`${XOXNO_BASE}/api/v1/quote`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(u, {
      signal: ctrl.signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg =
        (data as { error?: string; message?: string } | null)?.error ??
        (data as { error?: string; message?: string } | null)?.message ??
        `http ${r.status}`;
      const err = new Error(String(msg).slice(0, 200)) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(t);
  }
}

export async function xoxnoQuote(input: {
  assetIn: string;
  assetOut: string;
  amount: string;
  slippageBps?: string;
  referralId: number;
}): Promise<Record<string, unknown>> {
  const slip = /^\d+$/.test(String(input.slippageBps ?? "")) ? Number(input.slippageBps) : 50;
  const raw = (await xoxnoGet({
    from: input.assetIn,
    to: input.assetOut,
    amountIn: input.amount,
    slippage: Math.min(Math.max(slip, 1), 9_999) / 10_000,
    includePaths: true,
    platform: "aggregator",
    referralId: input.referralId,
    fresh: true,
  })) as XoxnoRaw;

  const amountOut = typeof raw.amountOut === "string" && /^\d+$/.test(raw.amountOut) ? BigInt(raw.amountOut) : 0n;
  const minOut = typeof raw.amountOutMin === "string" && /^\d+$/.test(raw.amountOutMin) ? BigInt(raw.amountOutMin) : 0n;
  const routeXdr = typeof raw.routeXdr === "string" ? raw.routeXdr : "";
  if (raw.platform !== "aggregator" || !routeXdr) throw new Error("XOXNO returned an incomplete quote");
  if (raw.amountIn !== input.amount) throw new Error("XOXNO changed the input amount");
  if (amountOut <= 0n || minOut <= 0n) throw new Error("XOXNO returned an incomplete quote");
  if (await routeUsesCurve(routeXdr)) throw new Error("XOXNO route uses Curve, which its router cannot execute yet.");

  const { verifyStellarRouteBytes } = await import("@xoxno/sdk-js/stellar-lending");
  const route = verifyStellarRouteBytes(routeXdr, {
    tokenIn: input.assetIn,
    tokenOut: input.assetOut,
    minOut: minOut.toString(),
    amountIn: input.amount,
  });
  if (route.referralId !== input.referralId) throw new Error("XOXNO returned an unexpected referral id");

  const routePlan: RoutePlanEntry[] = [];
  for (const p of Array.isArray(raw.paths) ? raw.paths : []) {
    const percent = typeof p.splitPpm === "number" ? (p.splitPpm / 10_000).toFixed(2) : undefined;
    for (const s of Array.isArray(p.swaps) ? p.swaps : []) {
      routePlan.push({
        swapInfo: { protocol: xoxnoDex(s.dex), path: [String(s.from ?? ""), String(s.to ?? "")] },
        ...(percent ? { percent } : {}),
      });
    }
  }
  if (!routePlan.length && Array.isArray(raw.hops)) {
    for (const s of raw.hops) {
      routePlan.push({
        swapInfo: { protocol: xoxnoDex(s.dex), path: [String(s.from ?? ""), String(s.to ?? "")] },
      });
    }
  }

  const feeBps = Number.isInteger(raw.feeBps) ? Number(raw.feeBps) : 0;
  return {
    provider: "xoxno",
    platform: "aggregator",
    tradeType: "EXACT_IN",
    assetIn: input.assetIn,
    assetOut: input.assetOut,
    amountIn: input.amount,
    amountOut: amountOut.toString(),
    otherAmountThreshold: minOut.toString(),
    // XOXNO reports impact as a fraction (0.0178 = 1.78%), measured live on 2026-11-10: USDC->XLM
    // gave 0.0004 at $10, 0.0178 at $100k and 0.2886 at $2M. Seidar's field is a percent.
    priceImpactPct:
      typeof raw.priceImpact === "number" && Number.isFinite(raw.priceImpact)
        ? Math.max(0, raw.priceImpact * 100).toFixed(2)
        : null,
    routePlan,
    feeBps,
    xoxno: {
      routeXdr,
      referralId: input.referralId,
      router: XOXNO_ROUTER,
      feeBps,
      feeAmount: typeof raw.feeAmount === "string" && /^\d+$/.test(raw.feeAmount) ? raw.feeAmount : null,
      feeOnInput: typeof raw.feeOnInput === "boolean" ? raw.feeOnInput : null,
      snapshot: raw.snapshot ?? null,
    },
  };
}

const STROOPS = 10_000_000n;

type ClassicAssetMeta =
  | { type: "native" }
  | { type: "credit_alphanum4" | "credit_alphanum12"; code: string; issuer: string };

type HorizonPathAsset = { asset_type: string; asset_code?: string; asset_issuer?: string };

function formatStroops(n: bigint): string {
  const whole = n / STROOPS;
  const frac = (n % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function parseStroops(v: unknown): bigint | null {
  const s = String(v ?? "").trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = (m[2] ?? "").padEnd(7, "0").slice(0, 7);
  return BigInt(m[1]) * STROOPS + BigInt(frac);
}

/** Resolve a contract ID to a classic Stellar asset descriptor, or null for Soroban-only / non-7-decimal tokens. */
async function classicAssetMeta(contract: string): Promise<ClassicAssetMeta | null> {
  const toMeta = (t: SwapToken): ClassicAssetMeta | null => {
    if (t.decimals !== 7) return null;
    if (t.code === "XLM" && !t.issuer) return { type: "native" };
    if (!t.issuer || !isAccount(t.issuer)) return null;
    return {
      type: t.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12",
      code: t.code,
      issuer: t.issuer,
    };
  };
  const pinned = !isTestnet() ? PINNED.find((t) => t.contract === contract) : undefined;
  if (pinned) return toMeta(pinned);
  const reg = await getSwapTokens().catch(() => null);
  const tokens = (reg?.body.ok ? reg.body.tokens : []) as SwapToken[];
  const found = tokens.find((t) => t.contract === contract);
  return found ? toMeta(found) : null;
}

/** Turn raw aggregator errors (often exposing 56-char contract IDs or base units) into clear copy. */
export function friendlySwapQuoteError(raw: string, status?: number): string {
  const s = String(raw ?? "").trim();
  if (
    status === 400 ||
    status === 404 ||
    status === 409 ||
    /^no-api-key$/i.test(s) ||
    /no forward path|no_route|no route|path not found|no path/i.test(s)
  ) {
    return "No swap route found for this pair and amount.";
  }
  if (/insufficient liquidity|no liquidity|not enough liquidity/i.test(s)) {
    return "Not enough liquidity for this amount. Try a smaller amount.";
  }
  if (/amount.*too (small|low)|below minimum|dust/i.test(s)) {
    return "Amount is too small to swap.";
  }
  if (/abort|timeout|timed out|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(s)) {
    return "Quote service timed out. Try again in a moment.";
  }
  if (/curve/i.test(s)) {
    return "No supported route found for this pair right now.";
  }
  const stripped = s
    .replace(/'?[CG][A-Z2-7]{55}'?/g, "")
    .replace(/\bfor amount \d+\b/gi, "")
    .replace(/\b(?:from|to)\s+(?:to\s+)?(?=\s|$)/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!stripped || /^http \d{3}$/i.test(stripped)) {
    return "No swap route found for this pair and amount.";
  }
  return stripped.slice(0, 120);
}

/**
 * Quote classic Stellar SDEX + native liquidity pools via Horizon `/paths/strict-send`.
 * Returns null for Soroban-only tokens or when Horizon has no path.
 */
export async function sdexQuote(input: {
  assetIn: string;
  assetOut: string;
  amount: string;
  slippageBps?: string;
}): Promise<Record<string, unknown> | null> {
  const amountBig = /^\d+$/.test(input.amount) ? BigInt(input.amount) : 0n;
  if (amountBig <= 0n || input.assetIn === input.assetOut) return null;
  const [srcMeta, dstMeta] = await Promise.all([
    classicAssetMeta(input.assetIn),
    classicAssetMeta(input.assetOut),
  ]);
  if (!srcMeta || !dstMeta) return null;

  const sendAmount = formatStroops(amountBig);
  const u = new URL(`${horizonUrl()}/paths/strict-send`);
  u.searchParams.set("source_asset_type", srcMeta.type);
  if (srcMeta.type !== "native") {
    u.searchParams.set("source_asset_code", srcMeta.code);
    u.searchParams.set("source_asset_issuer", srcMeta.issuer);
  }
  u.searchParams.set("source_amount", sendAmount);
  u.searchParams.set(
    "destination_assets",
    dstMeta.type === "native" ? "native" : `${dstMeta.code}:${dstMeta.issuer}`,
  );

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 18_000);
  try {
    const r = await fetch(u, { signal: ctrl.signal, cache: "no-store" });
    if (!r.ok) return null;
    const body = (await r.json().catch(() => null)) as {
      _embedded?: {
        records?: { destination_amount?: string; path?: HorizonPathAsset[] }[];
      };
    } | null;
    const records = body?._embedded?.records;
    if (!Array.isArray(records) || records.length === 0) return null;

    let bestRec: { amountOut: bigint; path: HorizonPathAsset[] } | null = null;
    for (const rec of records) {
      const out = parseStroops(rec?.destination_amount);
      if (out == null || out <= 0n) continue;
      if (!bestRec || out > bestRec.amountOut) {
        bestRec = { amountOut: out, path: Array.isArray(rec.path) ? rec.path : [] };
      }
    }
    if (!bestRec) return null;

    const slip = /^\d+$/.test(String(input.slippageBps ?? ""))
      ? Math.min(Math.max(Number(input.slippageBps), 1), 9_999)
      : 50;
    const minOut = bestRec.amountOut - (bestRec.amountOut * BigInt(slip)) / 10_000n;
    const safeMinOut = minOut > 0n ? minOut : 1n;
    const sourceAsset: HorizonPathAsset =
      srcMeta.type === "native"
        ? { asset_type: "native" }
        : { asset_type: srcMeta.type, asset_code: srcMeta.code, asset_issuer: srcMeta.issuer };
    const destAsset: HorizonPathAsset =
      dstMeta.type === "native"
        ? { asset_type: "native" }
        : { asset_type: dstMeta.type, asset_code: dstMeta.code, asset_issuer: dstMeta.issuer };
    const cleanPath: HorizonPathAsset[] = bestRec.path.slice(0, 5).map((h) =>
      h.asset_type === "native"
        ? { asset_type: "native" }
        : {
            asset_type: h.asset_type,
            ...(h.asset_code ? { asset_code: h.asset_code } : {}),
            ...(h.asset_issuer ? { asset_issuer: h.asset_issuer } : {}),
          },
    );

    return {
      provider: "sdex",
      platform: "sdex",
      tradeType: "EXACT_IN",
      assetIn: input.assetIn,
      assetOut: input.assetOut,
      amountIn: input.amount,
      amountOut: bestRec.amountOut.toString(),
      otherAmountThreshold: safeMinOut.toString(),
      priceImpactPct: null,
      routePlan: [{ swapInfo: { protocol: "sdex", path: [input.assetIn, input.assetOut] }, percent: "100.00" }],
      sdex: {
        sourceAsset,
        destAsset,
        sendAmount,
        destMin: formatStroops(safeMinOut),
        path: cleanPath,
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const RPC_URL = process.env.RPC_URL?.trim() || "https://mainnet.sorobanrpc.com";

/** Identical quotes are shared for a few seconds: tabs and retries must not
 *  spend the aggregator's shared API-key budget. */
const QUOTE_TTL_MS = 5_000;
/** When Soroswap itself answers 429, stop calling it for a few seconds. */
const SORO_COOLDOWN_MS = 5_000;
let soroCooldownUntil = 0;


export function soroKey(): string | null {
  const k = process.env.SOROSWAP_API_KEY?.trim();
  return k ? k : null;
}

export async function soroPost(
  path: string,
  body: unknown,
  ms = 30000,
): Promise<unknown> {
  const key = soroKey();
  if (!key) throw new Error("no-api-key");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(
      `${SORO_BASE}${path}?network=${soroNetwork()}`,
      {
        method: "POST",
        signal: ctrl.signal,
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg =
        (data as { message?: string } | null)?.message ?? `http ${r.status}`;
      const err = new Error(String(msg).slice(0, 200)) as Error & {
        status?: number;
      };
      err.status = r.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(t);
  }
}

export const isContract = (v: string) => /^C[A-Z2-7]{55}$/.test(v);
export const isAccount = (v: string) => /^G[A-Z2-7]{55}$/.test(v);

const big = (v: unknown): bigint | null => (/^\d+$/.test(String(v ?? "")) ? BigInt(String(v)) : null);

/**
 * What a quote really trades: input swapped and output received, with the
 * integrators' fees put back. Soroswap's partner fee (`platformFee`) is always
 * taken from the input (EXACT_IN and EXACT_OUT, checked live 2026-11-11);
 * XOXNO's referral fee says which side it came off. Price impact is about the
 * market, so it is measured on these amounts, never on the fees.
 */
export function tradedLeg(q: Record<string, unknown> | null): { inp: bigint; out: bigint } | null {
  let inp = big(q?.amountIn);
  let out = big(q?.amountOut);
  if (!inp || !out) return null;
  const pf = big((q?.platformFee as { feeAmount?: unknown } | undefined)?.feeAmount);
  if (pf) inp -= pf;
  const x = q?.xoxno as { feeAmount?: unknown; feeOnInput?: unknown } | undefined;
  const xf = big(x?.feeAmount);
  if (xf) {
    if (x?.feeOnInput === false) out += xf;
    else inp -= xf;
  }
  return inp > 0n && out > 0n ? { inp, out } : null;
}

const rateOf = (l: { inp: bigint; out: bigint }) => Number(l.out) / Number(l.inp);

/** Size of the reference trade that stands for "the market price now". */
const REF_USD = 20;
const REF_TTL_MS = 30_000;

/**
 * Input amount worth about $REF_USD (a tenth of the trade when the token has no
 * USD price). Not shrunk for small trades: quotes under a few dollars are noisy
 * (1 XLM -> USDC came back 1.6% better than 10 XLM on 2026-11-11), and a trade
 * near or under $REF_USD has no real impact; it floors at 0.
 */
async function refAmount(assetIn: string, size: bigint): Promise<bigint | null> {
  let ref = size / 10n;
  try {
    const mi = (await tokenMetas([assetIn]))[assetIn];
    if (mi) {
      const { livePrices } = await import("./prices.js");
      const px = (await livePrices([mi.code])).prices[mi.code.toUpperCase()];
      if (px != null && px > 0) {
        const units = (REF_USD / px) * 10 ** mi.decimals;
        // Two significant figures, so the reference stays cacheable as prices tick.
        const mag = 10 ** Math.max(0, Math.floor(Math.log10(units)) - 1);
        ref = BigInt(Math.max(1, Math.round(units / mag) * mag));
      }
    }
  } catch {
    /* a tenth of the trade */
  }
  return ref > 0n ? ref : null;
}

/**
 * Best rate (output per unit input, fees put back) for a small trade on the
 * same venues: the price the market gives before this trade moves it.
 */
async function marketRate(o: {
  assetIn: string;
  assetOut: string;
  size: bigint;
  protocols: string[];
  soro: boolean;
  xoxno: boolean;
  referralId: number;
}): Promise<number | null> {
  const ref = await refAmount(o.assetIn, o.size);
  if (!ref) return null;
  const k = `swap:ref:v1:${JSON.stringify([soroNetwork(), o.assetIn, o.assetOut, ref.toString(), [...o.protocols].sort(), o.soro, o.xoxno])}`;
  const hit = await cacheGetEntry<number>(k).catch(() => null);
  if (hit && Date.now() - hit.at < REF_TTL_MS && hit.value > 0) return hit.value;
  const amount = ref.toString();
  const [s, x] = await Promise.allSettled([
    o.soro && soroCooldownUntil <= Date.now()
      ? soroPost("/quote", { assetIn: o.assetIn, assetOut: o.assetOut, amount, tradeType: "EXACT_IN", protocols: o.protocols }, 12_000)
      : Promise.reject(new Error("skip")),
    o.xoxno
      ? xoxnoQuote({ assetIn: o.assetIn, assetOut: o.assetOut, amount, referralId: o.referralId })
      : Promise.reject(new Error("skip")),
  ]);
  let best = 0;
  for (const r of [s, x]) {
    if (r.status !== "fulfilled") continue;
    const leg = tradedLeg(r.value as Record<string, unknown>);
    if (leg) best = Math.max(best, rateOf(leg));
  }
  if (!(best > 0)) return null;
  await cacheSet(k, best, REF_TTL_MS).catch(() => {});
  return best;
}

/**
 * Price impact (%) of a quote: how much worse its rate is than the market's
 * small-trade rate on the same venues, both with Seidar's integrator fees put
 * back, so the number is the trade moving the price and nothing else (pool
 * fees cancel out: the small trade pays them too). Providers' own figures are
 * not used: XOXNO's counts its referral fee, and Soroswap's SDEX figure counts
 * its partner fee and is sometimes nonsense ("300.94").
 *
 * Without a reference (quote services busy, unknown token), it falls back to
 * the value lost against USD prices; null when that is unknown too.
 */
async function setImpact(quote: Record<string, unknown>, ref: Promise<number | null> | number | null) {
  quote.priceImpactPct = null;
  const leg = tradedLeg(quote);
  if (!leg) return;
  const market = await Promise.resolve(ref).catch(() => null);
  if (market != null && market > 0) {
    quote.priceImpactPct = Math.max(0, (1 - rateOf(leg) / market) * 100).toFixed(2);
    return;
  }
  try {
    if (isTestnet()) return;
    const assetIn = String(quote.assetIn ?? "");
    const assetOut = String(quote.assetOut ?? "");
    const metas = await tokenMetas([assetIn, assetOut]);
    const mi = metas[assetIn];
    const mo = metas[assetOut];
    if (!mi || !mo) return;
    const { livePrices } = await import("./prices.js");
    const { prices } = await livePrices([mi.code, mo.code]);
    const pi = prices[mi.code.toUpperCase()];
    const po = prices[mo.code.toUpperCase()];
    if (!(pi != null && pi > 0 && po != null && po > 0)) return;
    const inUsd = (Number(leg.inp) / 10 ** mi.decimals) * pi;
    const outUsd = (Number(leg.out) / 10 ** mo.decimals) * po;
    if (!(inUsd > 0)) return;
    quote.priceImpactPct = Math.max(0, (1 - outUsd / inUsd) * 100).toFixed(2);
  } catch {
    /* leave null */
  }
}

const quoteOut = (q: Record<string, unknown> | null): bigint | null => {
  const v = q?.amountOut;
  const s = typeof v === "string" ? v : typeof v === "number" && Number.isSafeInteger(v) ? String(v) : "";
  return /^\d+$/.test(s) ? BigInt(s) : null;
};

export async function quoteSwap(body: {
  assetIn?: string;
  assetOut?: string;
  amount?: string;
  tradeType?: string;
  slippageBps?: string;
  feeBps?: number | string;
  protocols?: unknown;
  /** Quote for a smart account: only routes Seidar can encode itself. */
  smart?: boolean;
}) {
  const key = soroKey();
  const assetIn = body?.assetIn ?? "";
  const assetOut = body?.assetOut ?? "";
  const amount = body?.amount ?? "";
  if (!isContract(assetIn) || !isContract(assetOut)) {
    return { status: 200, body: { ok: false, error: "assetIn/assetOut must be contract ids" } };
  }
  if (!/^\d+$/.test(amount) || BigInt(amount) <= BigInt(0)) {
    return { status: 200, body: { ok: false, error: "amount must be a positive base-unit integer" } };
  }
  const rawProto = Array.isArray(body?.protocols) ? body.protocols : null;
  const wantProto = (rawProto ?? []).filter(
    (p): p is string => typeof p === "string" && (SORO_PROTOCOLS as string[]).includes(p),
  );
  if (rawProto != null && rawProto.length > 0 && wantProto.length === 0) {
    return {
      status: 200,
      body: { ok: false, error: `protocols must be a non-empty subset of ${SORO_PROTOCOLS.join(", ")}` },
    };
  }
  const feeNum =
    typeof body?.feeBps === "number"
      ? body.feeBps
      : typeof body?.feeBps === "string" && /^\d+$/.test(body.feeBps)
        ? Number(body.feeBps)
        : NaN;
  const feeBps =
    Number.isFinite(feeNum) && feeNum > 0 && feeNum <= 1000 ? Math.floor(feeNum) : undefined;
  const tradeType = body?.tradeType === "EXACT_OUT" ? "EXACT_OUT" : "EXACT_IN";
  const protocols = body?.smart
    ? (wantProto.length > 0 ? wantProto : SORO_PROTOCOLS).filter((p) =>
        (SMART_SWAP_PROTOCOLS as readonly string[]).includes(p),
      )
    : wantProto.length > 0
      ? wantProto
      : SORO_PROTOCOLS;
  const referralId = xoxnoReferralId();
  const xoxnoEligible =
    !isTestnet() &&
    !body?.smart &&
    tradeType === "EXACT_IN" &&
    (rawProto == null || rawProto.length === 0);
  const sdexEligible =
    !body?.smart &&
    tradeType === "EXACT_IN" &&
    protocols.includes("sdex");
  if (!key && !xoxnoEligible && !sdexEligible) return { status: 409, body: { ok: false, reason: "no-api-key" } };
  const quoteKey = `swap:quote:v3:${JSON.stringify([
    soroNetwork(),
    assetIn,
    assetOut,
    amount,
    tradeType,
    body?.slippageBps ?? "",
    [...protocols].sort(),
    feeBps ?? null,
    !!body?.smart,
    xoxnoEligible ? referralId : null,
    sdexEligible,
  ])}`;
  const cached = await cacheGetEntry<unknown>(quoteKey).catch(() => null);
  if (cached && Date.now() - cached.at < QUOTE_TTL_MS) {
    return { status: 200, body: { ok: true, quote: cached.value } };
  }
  const cooldown = soroCooldownUntil - Date.now();
  if (cooldown > 0 && !xoxnoEligible && !sdexEligible) {
    return {
      status: 200,
      body: {
        ok: false,
        error: "Quote service is busy. Retrying shortly.",
        retryAfter: Math.ceil(cooldown / 1000),
      },
    };
  }

  try {
    const load = async () => {
      // The market's small-trade rate, fetched alongside the quotes (EXACT_IN:
      // the trade size is known up front; EXACT_OUT waits for the quote's input).
      const refFor = (size: bigint) =>
        marketRate({
          assetIn,
          assetOut,
          size,
          protocols,
          soro: !!key,
          xoxno: xoxnoEligible,
          referralId,
        }).catch(() => null);
      const earlyRef = tradeType === "EXACT_IN" ? refFor(BigInt(amount)) : null;
      const soroLoad = (async () => {
        if (!key) throw Object.assign(new Error("no-api-key"), { status: 409 });
        if (soroCooldownUntil > Date.now())
          throw Object.assign(new Error("Quote service is busy. Retrying shortly."), {
            status: 429,
            cooldown: true,
          });
        const quote = (await soroPost("/quote", {
          assetIn,
          assetOut,
          amount,
          tradeType,
          protocols,
          ...(body?.slippageBps ? { slippageBps: body.slippageBps } : {}),
          // The API's feeBps only lowers its quote (the built swap carries no
          // partner fee), so smart-account quotes leave it out: Seidar's fee is
          // taken by the Seidar router and reported below.
          ...(feeBps && !body?.smart ? { feeBps } : {}),
        })) as Record<string, unknown>;
        quote.provider = "soroswap";
        if (body?.smart) {
          const q = quote as { amountOut?: string; rawTrade?: RawTrade };
          const bps = swapFeeBps(feeBps);
          const net = (v: unknown) => (/^\d+$/.test(String(v)) ? netOf(BigInt(String(v)), bps).toString() : null);
          quote.seidar = {
            feeBps: bps,
            router: routerAddress(),
            amountOutNet: net(q.amountOut),
            amountOutMinNet: net(q.rawTrade?.amountOutMin),
          };
        }
        return quote;
      })();
      const xoxnoLoad = xoxnoEligible
        ? xoxnoQuote({
            assetIn,
            assetOut,
            amount,
            slippageBps: body?.slippageBps,
            referralId,
          })
        : Promise.reject(Object.assign(new Error("XOXNO not available for this quote"), { status: 409 }));
      const sdexLoad = sdexEligible
        ? sdexQuote({
            assetIn,
            assetOut,
            amount,
            slippageBps: body?.slippageBps,
          }).catch(() => null)
        : Promise.resolve(null);
      const [soroRes, xoxnoRes] = await Promise.allSettled([soroLoad, xoxnoLoad]);
      const soroQuote = soroRes.status === "fulfilled" ? soroRes.value : null;
      const xoxno = xoxnoRes.status === "fulfilled" ? xoxnoRes.value : null;
      const soroErr = soroRes.status === "rejected" ? soroRes.reason : null;
      const xoxnoErr = xoxnoRes.status === "rejected" ? xoxnoRes.reason : null;
      const soroStatus = (soroErr as { status?: number; cooldown?: boolean } | null)?.status;
      if (soroStatus === 429 && !(soroErr as { cooldown?: boolean } | null)?.cooldown)
        soroCooldownUntil = Date.now() + SORO_COOLDOWN_MS;
      const ammBest =
        xoxno && (!soroQuote || (quoteOut(xoxno) ?? 0n) > (quoteOut(soroQuote) ?? 0n)) ? xoxno : soroQuote;
      // When a fast Soroban AMM quote exists, give SDEX up to 2.5s so Horizon latency doesn't stall liquid pairs;
      // when AMM quotes have no route, await SDEX in full so classic SDEX-only tokens resolve reliably.
      const sdex = ammBest
        ? await Promise.race([sdexLoad, new Promise<null>((r) => setTimeout(() => r(null), 2_500))])
        : await sdexLoad;
      let chosen = ammBest;
      if (sdex && (!chosen || (quoteOut(sdex) ?? 0n) > (quoteOut(chosen) ?? 0n))) chosen = sdex;
      if (!chosen) {
        if (soroStatus === 400 || soroStatus === 429) throw soroErr;
        if (xoxnoEligible && xoxnoErr) throw xoxnoErr;
        const realSoroErr = soroStatus === 409 ? null : soroErr;
        throw realSoroErr ?? new Error("No swap route found for this pair and amount.");
      }
      const size = big(chosen.amountIn);
      await setImpact(chosen, earlyRef ?? (size ? refFor(size) : null));
      await cacheSet(quoteKey, chosen, QUOTE_TTL_MS).catch(() => {});
      return chosen;
    };
    const quote = await singleFlight(`flight:${quoteKey}`, load);
    return { status: 200, body: { ok: true, quote } };
  } catch (e) {
    const status = (e as { status?: number })?.status;
    // No API path (always on testnet): a smart account can still swap on
    // the aggregator through the direct Soroswap pair, priced live.
    if (body?.smart && status === 400 && body?.tradeType !== "EXACT_OUT") {
      const q = await directQuote(assetIn, assetOut, amount, body?.slippageBps, feeBps).catch(() => null);
      if (q) return { status: 200, body: { ok: true, quote: q } };
    }
    if (status === 429) {
      if (!(e as { cooldown?: boolean }).cooldown) soroCooldownUntil = Date.now() + SORO_COOLDOWN_MS;
      const retryAfter = Math.max(1, Math.ceil((soroCooldownUntil - Date.now()) / 1000));
      return {
        status: 200,
        body: {
          ok: false,
          error: "Quote service is busy. Retrying shortly.",
          retryAfter,
        },
      };
    }
    const clean = e instanceof Error ? e.message : String(e).slice(0, 200);
    return {
      status: 200,
      body: {
        ok: false,
        error: friendlySwapQuoteError(clean, status),
      },
    };
  }
}

/** Quote in the Soroswap API's shape for a direct-pair aggregator trade. */
async function directQuote(assetIn: string, assetOut: string, amount: string, slippage: unknown, feeBps?: number) {
  const { directPairTrade } = await import("./aggregator-quote.js");
  const { out, raw } = await directPairTrade(assetIn, assetOut, BigInt(amount));
  if (out <= 0n) return null;
  const slip = /^\d+$/.test(String(slippage ?? "")) ? BigInt(String(slippage)) : 50n;
  const min = out - (out * slip) / 10_000n;
  const bps = swapFeeBps(feeBps);
  return {
    provider: "soroswap",
    assetIn,
    assetOut,
    tradeType: "EXACT_IN",
    amountIn: amount,
    amountOut: out.toString(),
    otherAmountThreshold: min.toString(),
    priceImpactPct: null,
    platform: "aggregator",
    routePlan: [{ swapInfo: { protocol: "soroswap", path: [assetIn, assetOut] }, percent: "100.00" }],
    rawTrade: { ...raw, amountOutMin: min.toString() },
    seidar: { feeBps: bps, router: routerAddress(), amountOutNet: netOf(out, bps).toString(), amountOutMinNet: netOf(min, bps).toString() },
  };
}

/**
 * Smart-account swap, owner signs. With a Seidar router on this network:
 * router.swap (aggregator underneath, Seidar's fee off the output, the rest
 * >= the net minimum to the account). Otherwise the aggregator's
 * swap_exact_in directly. Routes are encoded from the quote (swap-route.ts).
 */
async function buildSmartSwap(quote: unknown, account: string, signer: string) {
  const q = quote as {
    tradeType?: string;
    assetIn?: string;
    assetOut?: string;
    amountIn?: string;
    rawTrade?: RawTrade;
    seidar?: { feeBps?: number };
  };
  if (q?.tradeType !== "EXACT_IN") throw new Error("Smart-account swaps sell an exact amount — switch to exact input.");
  if (!isContract(String(q.assetIn)) || !isContract(String(q.assetOut)) || !/^\d+$/.test(String(q.amountIn)))
    throw new Error("malformed quote");
  const minOut = String(q.rawTrade?.amountOutMin ?? "");
  if (!/^\d+$/.test(minOut)) throw new Error("quote has no minimum output");
  const sdk = await import("@stellar/stellar-sdk");
  const a = (x: string) => sdk.Address.fromString(x).toScVal();
  const i128 = (x: string) => sdk.nativeToScVal(BigInt(x), { type: "i128" });
  const routes = await encodeRoutes(q.rawTrade ?? {});
  const router = routerAddress();
  const op = router
    ? (() => {
        const want = Number(q.seidar?.feeBps);
        const bps = Number.isInteger(want) && want >= 0 && want <= MAX_FEE_BPS ? want : swapFeeBps();
        return new sdk.Contract(router).call(
          "swap",
          a(account),
          a(String(q.assetIn)),
          i128(String(q.amountIn)),
          a(String(q.assetOut)),
          i128(netOf(BigInt(minOut), bps).toString()),
          routes,
          sdk.nativeToScVal(bps, { type: "u32" }),
        );
      })()
    : new sdk.Contract(aggregator()).call(
        "swap_exact_in",
        a(account),
        a(String(q.assetIn)),
        i128(String(q.amountIn)),
        a(String(q.assetOut)),
        i128(minOut),
        routes,
        sdk.xdr.ScVal.scvVoid(),
      );
  return (await invokeFor({ from: account, signer, op })).xdr;
}

async function buildXoxnoSwap(quote: unknown, from: string, signer?: string) {
  const q = quote as {
    tradeType?: string;
    assetIn?: string;
    assetOut?: string;
    amountIn?: string;
    otherAmountThreshold?: string;
    xoxno?: { routeXdr?: string };
  };
  if (q?.tradeType !== "EXACT_IN") throw new Error("XOXNO swaps sell an exact amount - switch to exact input.");
  const assetIn = String(q.assetIn ?? "");
  const assetOut = String(q.assetOut ?? "");
  const amountIn = String(q.amountIn ?? "");
  const minOut = String(q.otherAmountThreshold ?? "");
  const routeXdr = String(q.xoxno?.routeXdr ?? "");
  if (!isContract(assetIn) || !isContract(assetOut)) throw new Error("malformed XOXNO quote");
  if (!/^\d+$/.test(amountIn) || BigInt(amountIn) <= 0n) throw new Error("malformed XOXNO quote");
  if (!/^\d+$/.test(minOut) || BigInt(minOut) <= 0n) throw new Error("malformed XOXNO quote");
  if (!routeXdr) throw new Error("XOXNO quote has no route");
  if (await routeUsesCurve(routeXdr)) throw new Error("XOXNO route uses Curve, which its router cannot execute yet.");
  const { verifyStellarRouteBytes } = await import("@xoxno/sdk-js/stellar-lending");
  const route = verifyStellarRouteBytes(routeXdr, { tokenIn: assetIn, tokenOut: assetOut, minOut, amountIn });
  if (route.referralId !== xoxnoReferralId())
    throw new Error("XOXNO quote is out of date - refresh and try again.");
  const sdk = await import("@stellar/stellar-sdk");
  const op = new sdk.Contract(XOXNO_ROUTER).call(
    "execute_strategy",
    sdk.Address.fromString(from).toScVal(),
    sdk.nativeToScVal(BigInt(amountIn), { type: "i128" }),
    sdk.xdr.ScVal.scvBytes(Buffer.from(routeXdr, "base64")),
  );
  return (await invokeFor({ from, signer, op, authMode: "record_allow_nonroot" })).xdr;
}

type SdexData = {
  sourceAsset?: HorizonPathAsset;
  destAsset?: HorizonPathAsset;
  sendAmount?: string;
  destMin?: string;
  path?: HorizonPathAsset[];
};

function toSdkAsset(sdk: typeof import("@stellar/stellar-sdk"), a: HorizonPathAsset | undefined) {
  if (!a || typeof a.asset_type !== "string") throw new Error("malformed SDEX asset");
  if (a.asset_type === "native") return sdk.Asset.native();
  if ((a.asset_type === "credit_alphanum4" || a.asset_type === "credit_alphanum12") && a.asset_code && a.asset_issuer && isAccount(a.asset_issuer)) {
    return new sdk.Asset(a.asset_code, a.asset_issuer);
  }
  throw new Error("unsupported SDEX asset");
}

async function buildSdexSwap(quote: unknown, from: string, to: string) {
  const q = quote as { tradeType?: string; sdex?: SdexData };
  if (q?.tradeType !== "EXACT_IN") throw new Error("Classic SDEX swaps sell an exact amount — switch to exact input.");
  const s = q?.sdex;
  const sendAmount = String(s?.sendAmount ?? "");
  const destMin = String(s?.destMin ?? "");
  const parsedSend = parseStroops(sendAmount);
  const parsedMin = parseStroops(destMin);
  if (!/^\d+(\.\d{1,7})?$/.test(sendAmount) || !parsedSend || parsedSend <= 0n) throw new Error("malformed SDEX amount");
  if (!/^\d+(\.\d{1,7})?$/.test(destMin) || !parsedMin || parsedMin <= 0n) throw new Error("malformed SDEX min output");
  const sdk = await import("@stellar/stellar-sdk");
  const sendAsset = toSdkAsset(sdk, s?.sourceAsset);
  const destAsset = toSdkAsset(sdk, s?.destAsset);
  const hops = Array.isArray(s?.path) ? s.path.slice(0, 5).map((h) => toSdkAsset(sdk, h)) : [];
  const server = new sdk.Horizon.Server(horizonUrl());
  const source = await server.loadAccount(from);
  const baseFee = await server.fetchBaseFee().catch(() => 100);
  return new sdk.TransactionBuilder(source, { fee: String(Math.max(baseFee, 100)), networkPassphrase: networkPassphrase() })
    .addOperation(
      sdk.Operation.pathPaymentStrictSend({
        sendAsset,
        sendAmount,
        destination: to,
        destAsset,
        destMin,
        path: hops,
      }),
    )
    .setTimeout(180)
    .build()
    .toXDR();
}

export async function buildSwap(body: { quote?: unknown; from?: string; to?: string; signer?: string }) {
  const quote = body?.quote as { provider?: string; xoxno?: { routeXdr?: string }; sdex?: SdexData } | null;
  const from = body?.from ?? "";
  if (quote?.provider === "sdex" || quote?.sdex) {
    const to = body?.to && isAccount(body.to) ? body.to : from;
    if (!isAccount(from) || !isAccount(to)) {
      return { status: 200, body: { ok: false, error: "Classic SDEX swaps require a standard Stellar wallet." } };
    }
    try {
      return { status: 200, body: { ok: true, xdr: await buildSdexSwap(quote, from, to) } };
    } catch (e) {
      return {
        status: 200,
        body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) },
      };
    }
  }
  if (quote?.provider === "xoxno" || quote?.xoxno?.routeXdr) {
    // A smart account (C...) swaps as itself; its owner wallet (signer) is the source and signs.
    const signer = body?.signer ? String(body.signer) : undefined;
    if (!isAccount(from) && !(isContract(from) && signer && isAccount(signer)))
      return { status: 200, body: { ok: false, error: "XOXNO swaps need a wallet, or a smart account + its owner wallet (signer)" } };
    if (body?.to && body.to !== from)
      return { status: 200, body: { ok: false, error: "XOXNO swaps send output to the signing wallet" } };
    try {
      return { status: 200, body: { ok: true, xdr: await buildXoxnoSwap(quote, from, signer) } };
    } catch (e) {
      return {
        status: 200,
        body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) },
      };
    }
  }
  if (isContract(from)) {
    const signer = String(body?.signer ?? "");
    if (body?.quote == null || !isAccount(signer))
      return { status: 200, body: { ok: false, error: "quote + owner wallet (signer) required" } };
    try {
      return { status: 200, body: { ok: true, xdr: await buildSmartSwap(body.quote, from, signer) } };
    } catch (e) {
      return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) } };
    }
  }
  if (!soroKey()) return { status: 409, body: { ok: false, reason: "no-api-key" } };
  const to = body?.to && isAccount(body.to) ? body.to : from;
  if (body?.quote == null || !isAccount(from) || !isAccount(to)) {
    return { status: 200, body: { ok: false, error: "quote + valid from/to Stellar addresses required" } };
  }
  try {
    const built = (await soroPost("/quote/build", { quote: body.quote, from, to })) as { xdr?: string };
    if (typeof built?.xdr !== "string" || !built.xdr) {
      return { status: 200, body: { ok: false, error: "aggregator returned no XDR" } };
    }
    return { status: 200, body: { ok: true, xdr: built.xdr } };
  } catch (e) {
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) },
    };
  }
}

export async function sendSwap(body: { xdr?: string }) {
  if (!soroKey()) return { status: 409, body: { ok: false, reason: "no-api-key" } };
  if (typeof body?.xdr !== "string" || body.xdr.length < 16) {
    return { status: 200, body: { ok: false, error: "signed xdr required" } };
  }
  try {
    const res = await soroPost("/send", { xdr: body.xdr }, 100000);
    return { status: 200, body: { ok: true, result: res } };
  } catch (e) {
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) },
    };
  }
}

export type SwapToken = {
  code: string;
  contract: string;
  decimals: number;
  name: string | null;
  issuer: string | null;
};

const LIST_URL = "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json";
const PINNED: SwapToken[] = [
  {
    code: "XLM",
    contract: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    decimals: 7,
    name: "Stellar Lumens",
    issuer: null,
  },
  {
    code: "USDC",
    contract: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    decimals: 7,
    name: "USD Coin",
    issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  },
  {
    code: "yXLM",
    contract: "CBZVSNVB55ANF24QVJL2K5QCLOAB6XITGTGXYEAF6NPTXYKEJUYQOHFC",
    decimals: 7,
    name: "Ultra Stellar yXLM",
    issuer: "GARDNV3Q7YGT4AKSDF25LT32YSCCW4EV22Y2TV3I2PU2MMXJTEDL5T55",
  },
  {
    code: "PHO",
    contract: "CBZ7M5B3Y4WWBZ5XK5UZCAFOEZ23KSSZXYECYX3IXM6E2JOLQC52DK32",
    decimals: 7,
    name: "Phoenix",
    issuer: "GAX5TXB5RYJNLBUR477PEXM4X75APK2PGMTN6KEFQSESGWFXEAKFSXJO",
  },
  {
    code: "TESOURO",
    contract: "CD6M4R2322BYCY2LNWM74PEBQAQ63SA3DUJLI3L4225U4ZVCLMSCBCIS",
    decimals: 7,
    name: "Etherfuse TESOURO",
    issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
  },
  {
    code: "BENJI",
    contract: "CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A",
    decimals: 7,
    name: "Franklin OnChain U.S. Government Money Fund",
    issuer: "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5",
  },
  {
    code: "USDZ",
    contract: "CD2QJMIYIUTFU45LOTPXBRQMPVKTW6NZ3GZEAAO3EHIDFKCMYVN7BZMW",
    decimals: 7,
    name: "Zeam USDZ",
    issuer: "GAKTLPC4ZV37SSCITQ5IS5AQ4WPF4CF4VZJQPPAROSGXMYOATF5U6XPR",
  },
  {
    code: "ARST",
    contract: "CCRPYMVKZLWGZHEDZ23FOE22E3T3HOCNP5Y2EFZFVRUVIXU5NJ7UNGV2",
    decimals: 7,
    name: "Latamex ARST",
    issuer: "GCSAZVWXZKWS4XS223M5F54H2B6XPIIXZZGP7KEAIU6YSL5HDRGCI3DG",
  },
  {
    code: "ZARZ",
    contract: "CDXKEC5ADOVKR7U3BO3FV5DUODEFH5VFYCHZ5IXXQ6FI2VO6A36COPFG",
    decimals: 7,
    name: "Zeam ZARZ",
    issuer: "GAROH4EV3WVVTRQKEY43GZK3XSRBEYETRVZ7SVG5LHWOAANSMCTJBB3U",
  },
  {
    code: "GYEN",
    contract: "CA67EQNWGPGXHVT6E4HQ65WEV54KFDB6HJDHVCJM33VKZ7XKR5MN3KPJ",
    decimals: 7,
    name: "GMO JPY",
    issuer: "GDF6VOEGRWLOZ64PQQGKD2IYWA22RLT37GJKS2EJXZHT2VLAGWLC5TOB",
  },
];
const TOKENS_TTL = 60 * 60 * 1000;
const TOKENS_CACHE_KEY = "tokens:registry:v2";

/** Testnet tokens: the Blend testnet pool's reserves, read from their contracts. */
async function testnetTokens(): Promise<SwapToken[]> {
  const list = (await sorobanView(TESTNET.blendPool, "get_reserve_list")) as string[];
  const metas = await tokenMetas(list);
  return list
    .filter((c) => metas[c])
    .map((c) => ({ code: metas[c].code, contract: c, decimals: metas[c].decimals, name: metas[c].name, issuer: null }));
}

export async function getSwapTokens() {
  if (isTestnet()) {
    try {
      return { status: 200, body: { ok: true, cached: false, updatedAt: Date.now(), tokens: await testnetTokens() } };
    } catch (e) {
      return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e) } };
    }
  }
  const hit = await cacheGetEntry<{ at: number; tokens: SwapToken[] }>(TOKENS_CACHE_KEY).catch(() => null);
  if (hit && Date.now() - hit.value.at < TOKENS_TTL) {
    return { status: 200, body: { ok: true, cached: true, updatedAt: hit.value.at, tokens: hit.value.tokens } };
  }
  try {
    const r = await fetch(LIST_URL, { cache: "no-store" });
    if (!r.ok) throw new Error(`list http ${r.status}`);
    const data = await r.json();
    const assets: { code?: string; contract?: string; decimals?: number; name?: string; issuer?: string }[] =
      Array.isArray(data) ? data : (data.assets ?? []);
    const seen = new Set<string>(PINNED.map((t) => t.code.toUpperCase()));
    const tokens: SwapToken[] = [...PINNED];
    for (const a of assets) {
      if (typeof a?.code !== "string" || typeof a?.contract !== "string") continue;
      if (!/^C[A-Z2-7]{55}$/.test(a.contract)) continue;
      const code = a.code.trim();
      const key = code.toUpperCase();
      if (!code || seen.has(key)) continue;
      seen.add(key);
      tokens.push({
        code,
        contract: a.contract,
        decimals: typeof a.decimals === "number" && a.decimals >= 0 && a.decimals <= 18 ? Math.floor(a.decimals) : 7,
        name: typeof a.name === "string" ? a.name : null,
        issuer: typeof a.issuer === "string" && a.issuer.startsWith("G") ? a.issuer : null,
      });
    }
    await cacheSet(TOKENS_CACHE_KEY, { at: Date.now(), tokens }, TOKENS_TTL).catch(() => {});
    return { status: 200, body: { ok: true, cached: false, updatedAt: Date.now(), tokens } };
  } catch (e) {
    if (hit) {
      return {
        status: 200,
        body: { ok: true, cached: true, stale: true, updatedAt: hit.value.at, tokens: hit.value.tokens },
      };
    }
    return { status: 200, body: { ok: false, error: String(e).slice(0, 160) } };
  }
}

/** Submit a user-signed XDR (every in-app action). Refuses unsigned. Successes feed the public analytics. */
export async function sendTx(body: { xdr?: string; meta?: TxMeta }) {
  if (typeof body?.xdr !== "string" || body.xdr.length < 16) {
    return { status: 200, body: { ok: false, error: "signed xdr required" } };
  }
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const parsed = sdk.TransactionBuilder.fromXDR(body.xdr, networkPassphrase());
    if (!(parsed instanceof sdk.Transaction)) {
      return { status: 200, body: { ok: false, error: "fee-bump envelopes unsupported" } };
    }
    // Waits for the ledger verdict: ok only on SUCCESS, never on PENDING.
    const r = await submitAndWait(body.xdr);
    if (r.ok) {
      if (r.hash) recordSubmitted(r.hash, parsed.source, body.meta);
      return { status: 200, body: { ok: true, hash: r.hash, status: "SUCCESS", returnValue: r.returnValue ?? null } };
    }
    return { status: 200, body: { ok: false, hash: r.hash, error: r.error } };
  } catch (e) {
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) },
    };
  }
}

const GATEWAYS = [
  "https://gateway.pinata.cloud/ipfs/",
  "https://ipfs.io/ipfs/",
  "https://dweb.link/ipfs/",
  "https://w3s.link/ipfs/",
];
const ICON_TTL = 24 * 60 * 60 * 1000;
const ICON_MISS_TTL = 10 * 60 * 1000;

async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal, cache: "no-store" });
  } finally {
    clearTimeout(t);
  }
}

/** Consistent icon fetch: CID in, image bytes out (gateway failover). */
export async function getIcon(cid: string): Promise<
  | { status: 400 | 502; body: { error: string } }
  | { status: 200; bytes: ArrayBuffer; type: string }
> {
  if (!/^[A-Za-z0-9]{10,100}$/.test(cid)) {
    return { status: 400, body: { error: "invalid cid" } };
  }
  const key = `icon:${cid}`;
  const hit = await cacheGetEntry<{ bytes: number[]; type: string }>(key).catch(() => null);
  if (hit && Date.now() - hit.at < ICON_TTL) {
    return { status: 200, bytes: new Uint8Array(hit.value.bytes).buffer as ArrayBuffer, type: hit.value.type };
  }
  // A recent miss answers at once instead of waiting on every gateway again.
  const missKey = `icon-miss:${cid}`;
  if (await cacheGetEntry<boolean>(missKey).catch(() => null)) return { status: 502, body: { error: "unavailable" } };
  // All gateways at once; the first valid image wins (one slow gateway
  // used to hold each icon for up to 12s before the next was tried).
  const one = async (g: string) => {
    const r = await fetchWithTimeout(`${g}${cid}`, 8000);
    if (!r.ok) throw new Error(`http ${r.status}`);
    const type = r.headers.get("content-type") ?? "image/png";
    if (!type.startsWith("image/")) throw new Error("not an image");
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength < 200) throw new Error("too small");
    return { bytes, type };
  };
  try {
    const { bytes, type } = await Promise.any(GATEWAYS.map(one));
    await cacheSet(key, { bytes: [...new Uint8Array(bytes)], type }, ICON_TTL).catch(() => {});
    return { status: 200, bytes, type };
  } catch {
    await cacheSet(missKey, true, ICON_MISS_TTL).catch(() => {});
    return { status: 502, body: { error: "unavailable" } };
  }
}
