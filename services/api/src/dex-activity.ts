// Swap activity for the venues that publish no stats (Soroswap, Phoenix,
// Sushi, Comet, Curve): one venue-wide getEvents scan per venue over
// everything the RPC still keeps (~7 days), then incremental scans every few
// minutes. Per pool: swap count and USD volume (priced leg x live price) over
// the last 7 days, from which the pool board derives a fee APY:
//   fee APY = (7d volume / 7) x fee x 365 / TVL.
// Aqua publishes its own stats (dex.ts) and isn't scanned here.
//
// Event shapes (verified on mainnet):
//   Soroswap pair: topics [String "SoroswapPair", Symbol "swap"],
//                  data { amount_0_in, amount_1_in, amount_0_out, amount_1_out, to }
//   Phoenix pool:  one event per field, topics [String "swap", String field]
//                  (sender, sell_token, offer_amount, buy_token, return_amount…)
//   Sushi V3 pool: topics [Symbol "swap"], data { amount0, amount1 } signed
//                  from the pool's view (positive = paid in)
//   Comet pool:    topics [Symbol "POOL", Symbol "swap"],
//                  data { caller, token_in, token_out, token_amount_in, token_amount_out }
//   Curve pool:    topics [Symbol "exchange", Address sender, U32 sold_id, U32 bought_id],
//                  data { tokens_sold, tokens_bought, fee, admin_fee_cut, receiver, ... }

import { withRpc } from "./rpc.js";
import { pricesByContract } from "./contract-price.js";

export type Venue = "soroswap" | "phoenix" | "sushi" | "comet" | "curve";
const WINDOW_MS = 7 * 24 * 3600_000;
const RESCAN_MS = 5 * 60_000;

type Swap = {
  at: number;
  pool: string;
  token: string;
  amount: bigint;
  tokenOut?: string;
  amountOut?: bigint;
};
const swaps: Record<Venue, Swap[]> = { soroswap: [], phoenix: [], sushi: [], comet: [], curve: [] };
const cursorLedger: Record<Venue, number> = { soroswap: 0, phoenix: 0, sushi: 0, comet: 0, curve: 0 };
const lastScan: Record<Venue, number> = { soroswap: 0, phoenix: 0, sushi: 0, comet: 0, curve: 0 };
const scanning: Partial<Record<Venue, { promise: Promise<void>; at: number }>> = {};
const SCAN_MAX_MS = 45_000;
/** Pool -> its tokens in pool order (from the board), for Soroswap / Sushi / Comet / Curve. */
const poolTokens = new Map<string, string[]>();

export function registerPools(rows: { address: string; assets: { contract: string }[] }[]) {
  for (const r of rows) if (!poolTokens.has(r.address)) poolTokens.set(r.address, r.assets.map((a) => a.contract));
}

async function scan(venue: Venue): Promise<void> {
  const sdk = await import("@stellar/stellar-sdk");
  const str = (s: string) => sdk.xdr.ScVal.scvString(s).toXDR("base64");
  const sym = (s: string) => sdk.xdr.ScVal.scvSymbol(s).toXDR("base64");
  const topics =
    venue === "soroswap"
      ? [[str("SoroswapPair"), sym("swap")]]
      : venue === "phoenix"
        ? [[str("swap"), "*"]]
        : venue === "comet"
          ? [[sym("POOL"), sym("swap")]]
          : venue === "curve"
            ? [[sym("exchange"), "*", "*", "*"]]
            : [[sym("swap")]];
  const native = (v: import("@stellar/stellar-sdk").xdr.ScVal): unknown => {
    try {
      return sdk.scValToNative(v);
    } catch {
      return null;
    }
  };
  const fresh: Swap[] = [];
  // Phoenix: fields of one swap arrive as separate events of one tx.
  const phx = new Map<string, { at: number; pool: string; f: Record<string, unknown> }>();
  await withRpc(async (server) => {
    const latest = (await server.getLatestLedger()).sequence;
    // Oldest the RPC keeps: an out-of-range start fails, so step forward.
    let start = cursorLedger[venue] || latest - 120_000;
    let cursor: string | undefined;
    for (let page = 0; page < 400; page++) {
      let r: Awaited<ReturnType<typeof server.getEvents>>;
      try {
        r = cursor
          ? await server.getEvents({ cursor, filters: [{ type: "contract", topics }], limit: 1000 })
          : await server.getEvents({ startLedger: start, filters: [{ type: "contract", topics }], limit: 1000 });
      } catch (e) {
        if (!cursor && page < 6) {
          start += 20_000; // before retention: move the window up
          continue;
        }
        throw e;
      }
      for (const ev of r.events) {
        const pool = String(ev.contractId ?? "");
        const at = ev.ledgerClosedAt ? Date.parse(ev.ledgerClosedAt) : Date.now();
        const data = native(ev.value);
        if (venue === "soroswap") {
          const toks = poolTokens.get(pool);
          const d = data as Record<string, unknown> | null;
          if (!toks || !d) continue;
          for (const k of [0, 1]) {
            const amt = BigInt(String(d[`amount_${k}_in`] ?? 0));
            const outAmt = BigInt(String(d[`amount_${1 - k}_out`] ?? 0));
            if (amt > 0n) {
              fresh.push({
                at,
                pool,
                token: toks[k],
                amount: amt,
                ...(outAmt > 0n && toks[1 - k] ? { tokenOut: toks[1 - k], amountOut: outAmt } : {}),
              });
            }
          }
        } else if (venue === "sushi") {
          const toks = poolTokens.get(pool);
          const d = data as Record<string, unknown> | null;
          if (!toks || !d || d.amount0 == null) continue; // other contracts' "swap" events
          const a0 = BigInt(String(d.amount0 ?? 0));
          const a1 = BigInt(String(d.amount1 ?? 0));
          if (a0 > 0n) {
            fresh.push({
              at,
              pool,
              token: toks[0],
              amount: a0,
              ...(a1 < 0n && toks[1] ? { tokenOut: toks[1], amountOut: -a1 } : {}),
            });
          } else if (a1 > 0n) {
            fresh.push({
              at,
              pool,
              token: toks[1],
              amount: a1,
              ...(a0 < 0n && toks[0] ? { tokenOut: toks[0], amountOut: -a0 } : {}),
            });
          }
        } else if (venue === "comet") {
          if (!poolTokens.has(pool)) continue;
          const d = data as Record<string, unknown> | null;
          if (!d || typeof d.token_in !== "string" || d.token_amount_in == null) continue;
          const amtIn = BigInt(String(d.token_amount_in ?? 0));
          const amtOut = d.token_amount_out != null ? BigInt(String(d.token_amount_out)) : 0n;
          if (amtIn > 0n) {
            fresh.push({
              at,
              pool,
              token: d.token_in,
              amount: amtIn,
              ...(typeof d.token_out === "string" && amtOut > 0n ? { tokenOut: d.token_out, amountOut: amtOut } : {}),
            });
          }
        } else if (venue === "curve") {
          const toks = poolTokens.get(pool);
          const d = data as Record<string, unknown> | null;
          if (!toks || !d || d.tokens_sold == null) continue;
          const soldIdx = Number(native(ev.topic[2]));
          const boughtIdx = Number(native(ev.topic[3]));
          const tokIn = Number.isInteger(soldIdx) ? toks[soldIdx] : undefined;
          const tokOut = Number.isInteger(boughtIdx) ? toks[boughtIdx] : undefined;
          const amtIn = BigInt(String(d.tokens_sold ?? 0));
          const amtOut = d.tokens_bought != null ? BigInt(String(d.tokens_bought)) : 0n;
          if (tokIn && amtIn > 0n) {
            fresh.push({
              at,
              pool,
              token: tokIn,
              amount: amtIn,
              ...(tokOut && amtOut > 0n ? { tokenOut: tokOut, amountOut: amtOut } : {}),
            });
          }
        } else {
          const field = native(ev.topic[1]);
          if (typeof field !== "string") continue;
          const key = `${ev.txHash}:${pool}`;
          const cur = phx.get(key) ?? { at, pool, f: {} };
          cur.f[field] = data;
          phx.set(key, cur);
        }
      }
      if (!r.cursor || r.cursor === cursor) break;
      cursor = r.cursor;
      // Cursor = TOID: its ledger is the high 32 bits.
      const curLedger = Number(BigInt(cursor.split("-")[0]) >> 32n);
      if (curLedger >= r.latestLedger) break;
    }
    cursorLedger[venue] = latest;
  });
  for (const { at, pool, f } of phx.values()) {
    if (typeof f.sell_token === "string" && f.offer_amount != null) {
      const amtOut = f.return_amount != null ? BigInt(String(f.return_amount)) : 0n;
      fresh.push({
        at,
        pool,
        token: f.sell_token,
        amount: BigInt(String(f.offer_amount)),
        ...(typeof f.buy_token === "string" && amtOut > 0n ? { tokenOut: f.buy_token, amountOut: amtOut } : {}),
      });
    }
  }
  const cutoff = Date.now() - WINDOW_MS;
  swaps[venue] = [...swaps[venue], ...fresh].filter((s) => s.at >= cutoff);
  lastScan[venue] = Date.now();
}

/** Kick a (re)scan when due; never blocks a caller. */
export function refreshActivity(venue: Venue) {
  const now = Date.now();
  const cur = scanning[venue];
  if ((cur && now - cur.at < SCAN_MAX_MS) || now - lastScan[venue] < RESCAN_MS) return;
  const promise = scan(venue)
    .catch((e) => console.error(`[dex-activity] ${venue}:`, e instanceof Error ? e.message : e))
    .finally(() => {
      if (scanning[venue]?.promise === promise) delete scanning[venue];
    });
  scanning[venue] = { promise, at: now };
}

export type PoolActivity = { trades7d: number; volume24hUsd: number | null; volume7dUsd: number | null };

// Pricing the swap list is the slow part: keep the result until the next scan (or 5 min).
const activityMemo: Partial<Record<Venue, { scanAt: number; at: number; value: Map<string, PoolActivity> }>> = {};
const activityInflight: Partial<Record<Venue, { promise: Promise<Map<string, PoolActivity>>; at: number }>> = {};

/** 7-day trades + 24h / 7d USD volume per pool (null volume = an unpriced input). */
export async function venueActivity(venue: Venue): Promise<{ ready: boolean; byPool: Map<string, PoolActivity> }> {
  if (!lastScan[venue]) return { ready: false, byPool: new Map() };
  const now = Date.now();
  const memo = activityMemo[venue];
  if (memo && memo.scanAt === lastScan[venue] && now - memo.at < 5 * 60_000) return { ready: true, byPool: memo.value };
  // A stale memo still answers instantly while the new one is computed.
  const existing = activityInflight[venue];
  let job: Promise<Map<string, PoolActivity>>;
  if (existing && now - existing.at < SCAN_MAX_MS) {
    job = existing.promise;
  } else {
    job = computeActivity(venue)
      .then((value) => {
        activityMemo[venue] = { scanAt: lastScan[venue], at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (activityInflight[venue]?.promise === job) delete activityInflight[venue];
      });
    activityInflight[venue] = { promise: job, at: now };
  }
  if (memo) return { ready: true, byPool: memo.value };
  return { ready: true, byPool: await job };
}

async function computeActivity(venue: Venue): Promise<Map<string, PoolActivity>> {
  const dayCutoff = Date.now() - 24 * 3600_000;
  const list = swaps[venue];
  const byPool = new Map<string, PoolActivity>();
  const allTokens = [...new Set(list.flatMap((s) => (s.tokenOut ? [s.token, s.tokenOut] : [s.token])))];
  const { prices } = await pricesByContract(allTokens).catch(() => ({ prices: {} as Record<string, number | null> }));
  const { tokenMetas } = await import("./token-meta.js");
  const metas = await tokenMetas(allTokens);
  const legUsd = (tok: string | undefined, amt: bigint | undefined): number | null => {
    if (!tok || amt == null || amt <= 0n) return null;
    const px = prices[tok];
    if (px == null || !(px > 0)) return null;
    const dec = metas[tok]?.decimals ?? 7;
    return (Number(amt) / 10 ** dec) * px;
  };
  for (const s of list) {
    const a = byPool.get(s.pool) ?? { trades7d: 0, volume24hUsd: 0, volume7dUsd: 0 };
    a.trades7d += 1;
    const usd = legUsd(s.token, s.amount) ?? legUsd(s.tokenOut, s.amountOut);
    if (a.volume7dUsd != null) a.volume7dUsd = usd != null ? a.volume7dUsd + usd : null;
    if (s.at >= dayCutoff && a.volume24hUsd != null) a.volume24hUsd = usd != null ? a.volume24hUsd + usd : null;
    byPool.set(s.pool, a);
  }
  return byPool;
}

/** Daily UTC USD swap volume per day for a single pool from the venue's 7-day scanned swap log. */
export async function poolDailyVolume(venue: Venue, pool: string): Promise<{ t: number; volumeUsd: number }[]> {
  const list = swaps[venue].filter((s) => s.pool === pool);
  if (!list.length) return [];
  const allTokens = [...new Set(list.flatMap((s) => (s.tokenOut ? [s.token, s.tokenOut] : [s.token])))];
  const { prices } = await pricesByContract(allTokens).catch(() => ({ prices: {} as Record<string, number | null> }));
  const { tokenMetas } = await import("./token-meta.js");
  const metas = await tokenMetas(allTokens);
  const legUsd = (tok: string | undefined, amt: bigint | undefined): number | null => {
    if (!tok || amt == null || amt <= 0n) return null;
    const px = prices[tok];
    if (px == null || !(px > 0)) return null;
    const dec = metas[tok]?.decimals ?? 7;
    return (Number(amt) / 10 ** dec) * px;
  };
  const byDay = new Map<number, number>();
  for (const s of list) {
    const usd = legUsd(s.token, s.amount) ?? legUsd(s.tokenOut, s.amountOut);
    if (usd == null || !Number.isFinite(usd)) continue;
    const d = new Date(s.at);
    const dayTs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    byDay.set(dayTs, (byDay.get(dayTs) ?? 0) + usd);
  }
  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, volumeUsd]) => ({ t, volumeUsd }));
}
