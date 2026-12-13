// Per-pool history + trade feed for the pool page.
//   history: Aqua publishes hourly TVL / volume (amm-api statistics, USD x1e7,
//            30 days) -> daily points. Other venues have no history source.
//   trades:  Aqua's indexed event feed (swaps, deposits, withdrawals, claims);
//            Soroswap / Phoenix / Sushi from the pool contract's own events
//            via Soroban RPC getEvents (the RPC keeps a recent window only).

import { withCache } from "@seidar/cache";
import { pricesByContract } from "./contract-price.js";
import { livePrices } from "./prices.js";
import { withRpc } from "./rpc.js";
import { tokenMetas } from "./token-meta.js";

const STABLES = new Set(["USDC", "USDT", "USDT0", "PYUSD", "YUSDC", "USDY", "USDE", "SUSDE", "USDS", "XUSD", "SUSD", "USDG"]);

const isContract = (v: string) => /^C[A-Z2-7]{55}$/.test(v);
const err = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export type HistoryPoint = { t: number; tvlUsd: number | null; volumeUsd: number | null };

export async function poolHistory(protocol: string, pool: string) {
  if (!isContract(pool)) return { status: 400, body: { ok: false, error: "pool required" } };
  if (protocol !== "aqua") {
    try {
      const { getDexPools, isDexProtocol } = await import("./dex.js");
      if (!isDexProtocol(protocol) || protocol === "aqua") return { status: 200, body: { ok: true, points: [], source: null } };
      const venue = protocol;
      const dexAct = await import("./dex-activity.js");
      const build = async (): Promise<{ points: HistoryPoint[] }> => {
        const [{ rows }, dailyVols, marketResp] = await Promise.all([
          getDexPools(venue).catch(() => ({ rows: [] })),
          dexAct.poolDailyVolume(venue, pool).catch(() => [] as { t: number; volumeUsd: number }[]),
          import("./market.js")
            .then((m) => m.getMarketAssets())
            .catch(() => null),
        ]);
        const row = rows.find((r) => r.address === pool);
        if (!row) return { points: [] as HistoryPoint[] };

        const volByDay = new Map<number, number>(dailyVols.map((d) => [d.t, d.volumeUsd]));
        const today = new Date();
        const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
        const days = 7;

        // Match pool tokens to live market 7-day sparklines for real mark-to-market daily TVL valuation
        const marketList =
          marketResp && "assets" in marketResp.body ? marketResp.body.assets : [];
        const assetByCode = new Map(marketList.map((a) => [a.code.toUpperCase(), a]));
        const baseTvl = row.tvlUsd != null && Number.isFinite(row.tvlUsd) ? row.tvlUsd : null;

        const points: HistoryPoint[] = [];
        for (let i = days - 1; i >= 0; i--) {
          const dayTs = todayUtc - i * 86_400_000;
          const vol = volByDay.get(dayTs) ?? (i === 0 && row.volume24hUsd != null ? row.volume24hUsd : 0);

          let dayTvl = baseTvl;
          if (i > 0 && baseTvl != null && baseTvl > 0 && row.reserves && row.reserves.length >= 2) {
            let curVal = 0;
            let histVal = 0;
            let matched = 0;
            for (const leg of row.reserves) {
              const m = assetByCode.get(leg.code.toUpperCase());
              const sp = m?.spark ?? [];
              if (sp.length >= 2 && sp[sp.length - 1] > 0) {
                const idx = Math.max(0, Math.min(sp.length - 1, sp.length - 1 - i));
                const units = leg.amount / 10 ** (leg.decimals ?? 7);
                curVal += units * sp[sp.length - 1];
                histVal += units * sp[idx];
                matched++;
              }
            }
            if (matched > 0 && curVal > 0 && histVal > 0) {
              dayTvl = baseTvl * (histVal / curVal);
            }
          }

          points.push({ t: dayTs, tvlUsd: dayTvl, volumeUsd: vol });
        }
        return { points };
      };
      // Don't cache all-zero volume history while the venue's startup swap scan is still in flight.
      const actStatus = await dexAct.venueActivity(venue).catch(() => ({ ready: false, byPool: new Map() }));
      if (!actStatus.ready) {
        const res = await build();
        return { status: 200, body: { ok: true, points: res.points, source: "onchain" } };
      }
      const out = await withCache(`dexhist:${venue}:${pool}`, 5 * 60_000, build);
      return {
        status: 200,
        body: { ok: true, points: (out.value as { points: HistoryPoint[] })?.points ?? [], source: "onchain" },
      };
    } catch (e) {
      return { status: 200, body: { ok: false, error: err(e) } };
    }
  }
  try {
    const out = await withCache(`dexhist:aqua:${pool}`, 15 * 60_000, async () => {
      const r = await fetch(`https://amm-api.aqua.network/statistics/pool/${pool}/?size=1000`, { cache: "no-store" });
      if (!r.ok) throw new Error(`aqua stats http ${r.status}`);
      const j = (await r.json()) as { items?: { datetime_str: string; liquidity_usd: string; volume_usd: string }[] };
      const days = new Map<string, { t: number; tvl: number | null; vol: number; tvlAt: number }>();
      for (const it of j.items ?? []) {
        const at = Date.parse(it.datetime_str.replace(" ", "T") + "Z");
        if (!Number.isFinite(at)) continue;
        const key = it.datetime_str.slice(0, 10);
        const d = days.get(key) ?? { t: Date.parse(key + "T00:00:00Z"), tvl: null, vol: 0, tvlAt: 0 };
        const tvl = Number(it.liquidity_usd) / 1e7;
        const vol = Number(it.volume_usd) / 1e7;
        if (Number.isFinite(vol)) d.vol += vol;
        // Day TVL = the latest hourly reading of that day.
        if (Number.isFinite(tvl) && at >= d.tvlAt) {
          d.tvl = tvl;
          d.tvlAt = at;
        }
        days.set(key, d);
      }
      const points: HistoryPoint[] = [...days.values()]
        .sort((a, b) => a.t - b.t)
        .map((d) => ({ t: d.t, tvlUsd: d.tvl, volumeUsd: d.vol }));
      return { points };
    });
    return { status: 200, body: { ok: true, points: (out.value as { points: HistoryPoint[] }).points, source: "aqua" } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: err(e) } };
  }
}

export type Trade = {
  type: string;
  time: number | null;
  account: string | null;
  tx: string | null;
  /** Signed human amounts per token (pool -> user positive). */
  legs: { code: string; contract?: string; amount: number; priceUsd?: number | null }[];
  /** Leg signs are the trader's view (sold < 0 < bought); false = sizes only. */
  signed: boolean;
  /** Live USD value of this event when at least one leg is priced. */
  usd?: number | null;
};

async function aquaTrades(pool: string, limit: number): Promise<Trade[]> {
  const r = await fetch(`https://amm-api.aqua.network/events/pool/${pool}/?size=${limit}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`aqua events http ${r.status}`);
  const j = (await r.json()) as {
    items?: { event_type: string; ledger_close_at_str: string; tokens: string[]; amounts: string[]; transaction_hash: string; account_address: string }[];
  };
  const items = j.items ?? [];
  const metas = await tokenMetas([...new Set(items.flatMap((i) => i.tokens ?? []))]);
  return items.map((i) => {
    const rawNums = (i.tokens ?? []).map((_, k) => Number(i.amounts?.[k] ?? 0));
    const hasMixedSigns = i.event_type === "swap" && rawNums.some((n) => n > 0) && rawNums.some((n) => n < 0);
    return {
      type: i.event_type,
      time: Date.parse(i.ledger_close_at_str.replace(" ", "T") + "Z") || null,
      account: i.account_address || null,
      tx: i.transaction_hash || null,
      legs: (i.tokens ?? []).map((t, k) => {
        const m = metas[t];
        const dec = 10 ** (m?.decimals ?? 7);
        const raw = rawNums[k];
        // Aqua swap amounts are pool-view (positive = into pool / trader sold, negative = out of pool / trader bought).
        // Negate them to match our trader-view convention (sold < 0 < bought).
        const amount = hasMixedSigns ? -raw / dec : Math.abs(raw) / dec;
        return { code: m?.code ?? `${t.slice(0, 4)}…`, contract: t, amount };
      }),
      signed: hasMixedSigns,
    };
  });
}

/** Pool contract events from Soroban RPC (recent window), decoded generically. */
async function rpcTrades(pool: string, tokens: string[], limit: number): Promise<Trade[]> {
  const sdk = await import("@stellar/stellar-sdk");
  const metas = await tokenMetas(tokens);
  type Ev = Awaited<ReturnType<import("@stellar/stellar-sdk").rpc.Server["getEvents"]>>["events"][number];
  // getEvents pages forward from startLedger, so read a recent window to
  // its end and widen it (1h -> 24h -> the RPC's ~7-day retention) until it
  // holds enough events. The RPC scans a bounded ledger range per call and
  // hands back a cursor, so each window pages until the cursor reaches the
  // tip. A window past retention fails; the widening stops there.
  const events = await withRpc(async (server) => {
    const latest = (await server.getLatestLedger()).sequence;
    let got: Ev[] = [];
    for (const back of [720, 17_280, 115_000]) {
      const all: Ev[] = [];
      try {
        let cursor: string | undefined;
        for (let page = 0; page < 80; page++) {
          const r = cursor
            ? await server.getEvents({ cursor, filters: [{ type: "contract", contractIds: [pool] }], limit: 500 })
            : await server.getEvents({ startLedger: Math.max(1, latest - back), filters: [{ type: "contract", contractIds: [pool] }], limit: 500 });
          all.push(...r.events);
          if (!r.cursor || r.cursor === cursor) break;
          cursor = r.cursor;
          if (Number(BigInt(cursor.split("-")[0]) >> 32n) >= r.latestLedger) break;
        }
      } catch {
        break;
      }
      got = all;
      if (all.length >= limit * 3) break;
    }
    return got;
  });
  const native = (v: import("@stellar/stellar-sdk").xdr.ScVal): unknown => {
    try {
      return sdk.scValToNative(v);
    } catch {
      return null;
    }
  };
  const meta = (c: string) => metas[c];
  const human = (contract: string, v: unknown) => Number(v) / 10 ** (meta(contract)?.decimals ?? 7);
  const code = (contract: string) => meta(contract)?.code ?? `${contract.slice(0, 4)}…`;
  const out: Trade[] = [];
  // Phoenix writes one event per field of an action (topic [action, field]);
  // a "sender" field opens a new record.
  let phx: { tx: string; time: number | null; type: string; f: Record<string, unknown> } | null = null;
  const flushPhx = () => {
    if (!phx) return;
    const f = phx.f;
    const legs: { code: string; contract?: string; amount: number }[] = [];
    if (phx.type === "swap" && typeof f.sell_token === "string" && typeof f.buy_token === "string") {
      legs.push({ code: code(f.sell_token), contract: f.sell_token, amount: -human(f.sell_token, f.offer_amount) });
      legs.push({ code: code(f.buy_token), contract: f.buy_token, amount: human(f.buy_token, f.return_amount) });
    }
    out.push({ type: phx.type, time: phx.time, account: typeof f.sender === "string" ? f.sender : null, tx: phx.tx, legs, signed: true });
    phx = null;
  };
  for (const ev of events) {
    const topics = ev.topic.map(native);
    const data = native(ev.value);
    const time = ev.ledgerClosedAt ? Date.parse(ev.ledgerClosedAt) : null;
    const t0 = typeof topics[0] === "string" ? topics[0] : "";
    const t1 = typeof topics[1] === "string" ? topics[1] : "";
    if (t0 === "SoroswapPair") {
      if (!["swap", "deposit", "withdraw"].includes(t1) || !data || typeof data !== "object") continue;
      const d = data as Record<string, unknown>;
      const n = (k: string) => Number(d[k] ?? 0);
      const legs =
        t1 === "swap"
          ? [0, 1].map((k) => ({ code: code(tokens[k]), contract: tokens[k], amount: human(tokens[k], n(`amount_${k}_out`) - n(`amount_${k}_in`)) }))
          : [0, 1].map((k) => ({ code: code(tokens[k]), contract: tokens[k], amount: (t1 === "deposit" ? -1 : 1) * human(tokens[k], n(`amount_${k}`)) }));
      out.push({ type: t1, time, account: typeof d.to === "string" ? d.to : null, tx: ev.txHash ?? null, legs, signed: true });
      continue;
    }
    if (["swap", "provide_liquidity", "withdraw_liquidity"].includes(t0) && t1) {
      if (!phx || phx.tx !== ev.txHash || phx.type !== t0 || t1 === "sender") {
        flushPhx();
        phx = { tx: ev.txHash ?? "", time, type: t0, f: {} };
      }
      phx.f[t1] = data;
      continue;
    }
    flushPhx();
    // Comet: topics [Symbol "POOL", Symbol "swap"], data { caller, token_in, token_out, token_amount_in, token_amount_out }.
    if (t0 === "POOL" && t1 === "swap" && data && typeof data === "object" && !Array.isArray(data)) {
      const d = data as Record<string, unknown>;
      const legs: { code: string; contract?: string; amount: number }[] = [];
      if (typeof d.token_in === "string" && d.token_amount_in != null) {
        legs.push({ code: code(d.token_in), contract: d.token_in, amount: -human(d.token_in, d.token_amount_in) });
      }
      if (typeof d.token_out === "string" && d.token_amount_out != null) {
        legs.push({ code: code(d.token_out), contract: d.token_out, amount: human(d.token_out, d.token_amount_out) });
      }
      out.push({
        type: "swap",
        time,
        account: typeof d.caller === "string" ? d.caller : null,
        tx: ev.txHash ?? null,
        legs,
        signed: true,
      });
      continue;
    }
    // Curve StableSwap-NG: topics [Symbol "exchange", Address sender, U32 sold_id, U32 bought_id],
    // data { tokens_sold, tokens_bought, receiver, ... }.
    if (t0 === "exchange" && data && typeof data === "object" && !Array.isArray(data)) {
      const d = data as Record<string, unknown>;
      const soldIdx = Number(topics[2]);
      const boughtIdx = Number(topics[3]);
      const legs: { code: string; contract?: string; amount: number }[] = [];
      if (Number.isInteger(soldIdx) && tokens[soldIdx] && d.tokens_sold != null) {
        legs.push({ code: code(tokens[soldIdx]), contract: tokens[soldIdx], amount: -human(tokens[soldIdx], d.tokens_sold) });
      }
      if (Number.isInteger(boughtIdx) && tokens[boughtIdx] && d.tokens_bought != null) {
        legs.push({ code: code(tokens[boughtIdx]), contract: tokens[boughtIdx], amount: human(tokens[boughtIdx], d.tokens_bought) });
      }
      out.push({
        type: "swap",
        time,
        account: typeof topics[1] === "string" ? topics[1] : typeof d.receiver === "string" ? d.receiver : null,
        tx: ev.txHash ?? null,
        legs,
        signed: true,
      });
      continue;
    }
    // Anything else (Sushi V3 …): a named action with amount0 / amount1.
    const names = topics.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase());
    const type = names.find((x) => ["swap", "mint", "burn", "collect", "deposit", "withdraw"].includes(x));
    if (!type) continue;
    const legs: { code: string; contract?: string; amount: number }[] = [];
    let account: string | null = null;
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const d = data as Record<string, unknown>;
      for (const k of [0, 1]) {
        const v = d[`amount${k}`] ?? d[`amount_${k}`];
        if (v != null && tokens[k]) legs.push({ code: code(tokens[k]), contract: tokens[k], amount: -human(tokens[k], v) });
      }
      // Sushi V3: the trader is the swap's sender (recipient may be a router).
      const who = d.sender ?? d.owner ?? d.recipient;
      account = typeof who === "string" ? who : null;
    }
    out.push({ type, time, account, tx: ev.txHash ?? null, legs, signed: type === "swap" });
  }
  flushPhx();
  return out.reverse().slice(0, limit);
}

async function priceTrades(trades: Trade[]): Promise<Trade[]> {
  if (!trades.length) return trades;
  const contracts = [...new Set(trades.flatMap((t) => t.legs.map((l) => l.contract).filter((c): c is string => !!c && isContract(c))))];
  const codes = [...new Set(trades.flatMap((t) => t.legs.map((l) => l.code.toUpperCase()).filter(Boolean)))];
  const [byC, byCode] = await Promise.all([
    contracts.length ? pricesByContract(contracts).catch(() => ({ prices: {} as Record<string, number | null> })) : Promise.resolve({ prices: {} as Record<string, number | null> }),
    codes.length ? livePrices(codes).catch(() => ({ prices: {} as Record<string, number | null> })) : Promise.resolve({ prices: {} as Record<string, number | null> }),
  ]);

  const basePrice = (l: { code: string; contract?: string }): number | null => {
    const p =
      (l.contract ? byC.prices[l.contract] : null) ??
      byCode.prices[l.code.toUpperCase()] ??
      (STABLES.has(l.code.toUpperCase()) ? 1 : null);
    return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : null;
  };

  // Derive any unpriced leg from a swap in the same pool against a priced leg (e.g. exotic token / USDC).
  const derivedByKey = new Map<string, number>();
  for (const t of trades) {
    if (t.type !== "swap" || t.legs.length !== 2) continue;
    const [a, b] = t.legs;
    const pa = basePrice(a);
    const pb = basePrice(b);
    const aa = Math.abs(a.amount);
    const ab = Math.abs(b.amount);
    if (pa != null && pb == null && aa > 0 && ab > 0) {
      const k = b.contract ?? b.code.toUpperCase();
      if (!derivedByKey.has(k)) derivedByKey.set(k, (aa * pa) / ab);
    } else if (pb != null && pa == null && aa > 0 && ab > 0) {
      const k = a.contract ?? a.code.toUpperCase();
      if (!derivedByKey.has(k)) derivedByKey.set(k, (ab * pb) / aa);
    }
  }

  return trades.map((t) => {
    const legs = t.legs.map((l) => {
      const px = basePrice(l) ?? derivedByKey.get(l.contract ?? l.code.toUpperCase()) ?? null;
      return { ...l, priceUsd: px };
    });
    const legUsds = legs
      .map((l) => (l.priceUsd != null && Math.abs(l.amount) > 0 ? Math.abs(l.amount) * l.priceUsd : null))
      .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
    let usd: number | null = null;
    if (legUsds.length > 0) {
      usd = t.type === "swap"
        ? legUsds.reduce((s, v) => s + v, 0) / legUsds.length
        : legUsds.reduce((s, v) => s + v, 0);
    }
    return { ...t, legs, usd };
  });
}

export async function poolTrades(protocol: string, pool: string, tokens: string[], limit = 30) {
  if (!isContract(pool)) return { status: 400, body: { ok: false, error: "pool required" } };
  const n = Math.min(100, Math.max(5, limit));
  try {
    // Leg codes need the pool's tokens: take them from the venue board when the caller didn't.
    if (!tokens.filter(isContract).length && protocol !== "aqua") {
      const { getDexPools, isDexProtocol } = await import("./dex.js");
      if (isDexProtocol(protocol)) {
        const row = (await getDexPools(protocol).catch(() => null))?.rows.find((r) => r.address === pool);
        tokens = row?.assets.map((a) => a.contract) ?? [];
      }
    }
    const out = await withCache(`dextrades:v2:${protocol}:${pool}:${n}`, 30_000, async () => {
      const raw = protocol === "aqua" ? await aquaTrades(pool, n) : await rpcTrades(pool, tokens.filter(isContract), n);
      return { trades: await priceTrades(raw) };
    });
    return {
      status: 200,
      body: { ok: !!out.value, trades: (out.value as { trades: Trade[] } | null)?.trades ?? [], source: protocol === "aqua" ? "aqua" : "rpc-events" },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: err(e) } };
  }
}
