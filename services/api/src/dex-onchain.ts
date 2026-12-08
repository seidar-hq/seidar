// On-chain DEX catalogues for AMMs without a listing API.
//
// Soroswap (Uniswap-V2 style): factory CA4HEQ…7AW2 enumerates every pair
// (all_pairs_length / all_pairs(i)); each pair reports token_0/token_1 and
// get_reserves. Pair -> tokens is immutable and cached for a week.
//
// Sushi V3 (concentrated liquidity; addresses from sushi-labs/sushiswap
// apps/web stellar contracts): the factory has no enumeration, so — exactly
// like Sushi's own router — we probe token pairs x fee tiers through the
// pool lens (get_pools_by_pairs), then read reserves with
// get_pools_data_with_bal. Candidate tokens: the Soroswap token list.
//
// TVL = reserves (true decimals) x contract-level USD price; a pool with an
// unpriced funded leg reports tvlUsd null rather than a partial number.

import { cacheGet, cacheSet } from "@seidar/cache";
import { mapLimit, sorobanView } from "./rpc.js";
import { tokenMetas } from "./token-meta.js";
import { pricesByContract } from "./contract-price.js";
import { poolTvl, type DexPoolRow } from "./dex.js";

export const SOROSWAP_FACTORY = "CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2";
export const SOROSWAP_ROUTER = "CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH";
export const CURVE_FACTORY = "CC2DWZ5RDSC5BZKEDQ5BABNUATX5EFJ4GCOENDXULEDVBHH2OKXFKYS5";
const PINNED_COMET_POOLS = [
  "CAS3FL6TLZKDGGSISDBWGGPXT3NRR4DYTZD7YOD3HMYO6LTJUVGRVEAM",
  "CA5HX3D47PQZWC2E7VWXCKH4534P2NOJEOIXAWU47MI4QV2FQUYY3FLC",
  "CASYAKK3SHDN6S2E6IUOBVRXT3KKPVQCVQO4GNBDTVE6XZQQMW4UMIHE",
  "CBFKHCZDHYOWGO6QQJ4MCDYGSNSVC7IZ5SSMLV5LWV5CJUJMT5AGLKI6",
  "CBGQHIZUV7SSZQ3MCMN7NETTDU3Z5MCQOGHJJTRD7UTQ7ZVXUGP7AKJJ",
  "CCNDNFA7LEVUJRYWTSWVAA2ESZAKFO6MYOPI6E5AZT3V2UBP2MNV7QFZ",
  "CDQMIKIHKA5UY3FQJ2UDTLNX3GOPD3GPNZWSPTOBVOHEUMQJQXOPC7Y3",
];
export const SUSHI = {
  factory: "CD3KRKGDRVWPXVB3VXLUMQKMX6XZ6Q2H334IVZD4XXNAMKSRVQL5GLYF",
  router: "CDMIM23WOUL5CZBKX3GOA3V5R5AMVIMTCP52KCDQORWELAPLJ27WZCHL",
  lens: "CASKWJSINHFW7BF7RUOA4E2FP6B2TYRKFX2UOPWLCPOOPUR6UU3G2RWC",
  positionManager: "CARTUL5AWDZYBSN7HUUJZSKCAKCIAKM7M54Z76G6KRYCK4XPR3OHUQZ4",
} as const;
const SUSHI_FEES = [500, 3000, 10000];

const WEEK = 7 * 24 * 3600_000;

const big = (v: unknown): bigint => {
  try {
    return BigInt(String(v ?? "0"));
  } catch {
    return BigInt(0);
  }
};

async function rowsFrom(
  protocol: "soroswap" | "sushi" | "comet" | "curve",
  pools: {
    address: string;
    tokens: string[];
    reserves: bigint[];
    feeBps: number | null;
    poolType: string;
    weights?: number[];
  }[],
): Promise<DexPoolRow[]> {
  const live = pools.filter((p) => p.reserves.some((r) => r > BigInt(0)));
  const contracts = [...new Set(live.flatMap((p) => p.tokens))];
  const metas = await tokenMetas(contracts);
  const { prices } = await pricesByContract(contracts.filter((c) => metas[c]));
  const now = Date.now();
  return live.map((p) => {
    const reserves = p.tokens.map((c, i) => ({
      code: metas[c]?.code ?? c.slice(0, 4),
      amount: Number(p.reserves[i] ?? 0n),
      decimals: metas[c]?.decimals ?? 7,
    }));
    let tvl = poolTvl(
      p.tokens.map((c, i) => ({ amount: reserves[i].amount, decimals: reserves[i].decimals, priceUsd: prices[c] ?? null })),
      p.poolType,
    );
    // Weighted Comet pools: if one side is priced and we know its weight (e.g. 20% USDC), derive full TVL = pricedVal / weight.
    if (tvl == null && p.weights && p.weights.length === p.tokens.length) {
      let knownVal = 0;
      let knownW = 0;
      for (let i = 0; i < p.tokens.length; i++) {
        const px = prices[p.tokens[i]];
        const w = p.weights[i];
        if (px != null && w > 0 && reserves[i].amount > 0) {
          knownVal += (reserves[i].amount / 10 ** reserves[i].decimals) * px;
          knownW += w;
        }
      }
      if (knownW > 0.05 && knownVal > 0) tvl = knownVal / knownW;
    }
    const assets = p.tokens.map((c) => ({ contract: c, code: metas[c]?.code ?? c.slice(0, 4) }));
    return {
      protocol,
      address: p.address,
      pair: assets.map((a) => a.code).join("/"),
      assets,
      poolType: p.poolType,
      feeBps: p.feeBps,
      trades: null,
      volumeRaw: null,
      tvlUsd: tvl,
      reserves,
      updatedAt: now,
    };
  });
}

// ---------- Soroswap ----------

type PairInfo = { pair: string; t0: string; t1: string };

export async function fetchSoroswap(): Promise<{ rows: DexPoolRow[]; totals: null }> {
  const sdk = await import("@stellar/stellar-sdk");
  const n = Number(await sorobanView(SOROSWAP_FACTORY, "all_pairs_length"));
  if (!Number.isInteger(n) || n < 0) throw new Error("soroswap all_pairs_length unreadable");
  const key = "dex:soroswap:pairs:v1";
  const known = (await cacheGet<PairInfo[]>(key).catch(() => null)) ?? [];
  const pairs: (PairInfo | null)[] = Array.from({ length: n }, (_, i) => known[i] ?? null);
  const missing = pairs.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0);
  await mapLimit(missing, 4, async (i) => {
    try {
      const pair = String(await sorobanView(SOROSWAP_FACTORY, "all_pairs", [sdk.nativeToScVal(i, { type: "u32" })]));
      const [t0, t1] = await Promise.all([sorobanView(pair, "token_0"), sorobanView(pair, "token_1")]);
      pairs[i] = { pair, t0: String(t0), t1: String(t1) };
    } catch {
      /* retried next refresh */
    }
  });
  if (missing.length > 0) await cacheSet(key, pairs.map((p) => p ?? null), WEEK).catch(() => {});
  const have = pairs.filter((p): p is PairInfo => p != null);
  const reserves = await mapLimit(have, 6, async (p) => {
    try {
      const r = (await sorobanView(p.pair, "get_reserves")) as unknown[];
      return [big(r?.[0]), big(r?.[1])] as [bigint, bigint];
    } catch {
      return null;
    }
  });
  const pools = have
    .map((p, i) => ({ p, r: reserves[i] }))
    .filter((x): x is { p: PairInfo; r: [bigint, bigint] } => x.r != null)
    .map(({ p, r }) => ({
      address: p.pair,
      tokens: [p.t0, p.t1] as [string, string],
      reserves: r,
      feeBps: 30,
      poolType: "xyk",
    }));
  return { rows: await rowsFrom("soroswap", pools), totals: null };
}

// ---------- Sushi V3 ----------

async function candidateTokens(): Promise<string[]> {
  try {
    const list = (await fetch("https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json").then((r) =>
      r.json(),
    )) as { assets?: { contract?: string }[] };
    return [
      ...new Set((list.assets ?? []).map((a) => a.contract ?? "").filter((c) => /^C[A-Z2-7]{55}$/.test(c))),
    ];
  } catch {
    return [];
  }
}

async function discoverSushiPools(): Promise<string[]> {
  const key = "dex:sushi:pools:v1";
  const hit = await cacheGet<string[]>(key).catch(() => null);
  if (hit && hit.length > 0) return hit;
  const sdk = await import("@stellar/stellar-sdk");
  const toks = await candidateTokens();
  const pairs: { a: string; b: string; fee: number }[] = [];
  for (let i = 0; i < toks.length; i++)
    for (let j = i + 1; j < toks.length; j++) for (const fee of SUSHI_FEES) pairs.push({ a: toks[i], b: toks[j], fee });
  const sc = (p: (typeof pairs)[0]) =>
    sdk.xdr.ScVal.scvMap([
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("fee"), val: sdk.nativeToScVal(p.fee, { type: "u32" }) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("token_a"), val: sdk.Address.fromString(p.a).toScVal() }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("token_b"), val: sdk.Address.fromString(p.b).toScVal() }),
    ]);
  const batches: (typeof pairs)[] = [];
  for (let i = 0; i < pairs.length; i += 25) batches.push(pairs.slice(i, i + 25));
  const found = new Set<string>();
  await mapLimit(batches, 4, async (b) => {
    try {
      const res = (await sorobanView(SUSHI.lens, "get_pools_by_pairs", [sdk.xdr.ScVal.scvVec(b.map(sc))])) as {
        pool?: unknown;
        result?: unknown[];
      }[];
      for (const r of Array.isArray(res) ? res : [])
        if (Array.isArray(r?.result) && r.result[0] === "Found" && typeof r.pool === "string") found.add(r.pool);
    } catch {
      /* one batch lost; next discovery run retries */
    }
  });
  const out = [...found];
  // Pool set changes rarely: rediscover every 6h.
  if (out.length > 0) await cacheSet(key, out, 6 * 3600_000).catch(() => {});
  return out;
}

export async function fetchSushi(): Promise<{ rows: DexPoolRow[]; totals: null }> {
  const sdk = await import("@stellar/stellar-sdk");
  const pools = await discoverSushiPools();
  const chunks: string[][] = [];
  for (let i = 0; i < pools.length; i += 15) chunks.push(pools.slice(i, i + 15));
  const data = (
    await mapLimit(chunks, 3, async (c) => {
      try {
        return (await sorobanView(SUSHI.lens, "get_pools_data_with_bal", [
          sdk.xdr.ScVal.scvVec(c.map((p) => sdk.Address.fromString(p).toScVal())),
        ])) as { pool?: unknown; result?: unknown[] }[];
      } catch {
        return [];
      }
    })
  ).flat();
  const parsed = data
    .map((d) => {
      const r = Array.isArray(d?.result) && d.result[0] === "Found" ? (d.result[1] as Record<string, unknown>) : null;
      const st = (r?.state ?? null) as Record<string, unknown> | null;
      if (!r || !st || typeof d.pool !== "string") return null;
      return {
        address: d.pool,
        tokens: [String(st.token0), String(st.token1)] as [string, string],
        reserves: [big(r.reserve0), big(r.reserve1)] as [bigint, bigint],
        feeBps: Number(st.fee) / 100,
        poolType: "concentrated",
      };
    })
    .filter((x): x is NonNullable<typeof x> => x != null);
  return { rows: await rowsFrom("sushi", parsed), totals: null };
}

// ---------- Curve Stellar (StableSwap factory) ----------

type CurvePriceRow = {
  address?: string;
  tvl_usd?: number | null;
  trading_volume_24h?: number | null;
  base_daily_apr?: number | null;
  base_weekly_apr?: number | null;
};

async function fetchCurvePricesApi(): Promise<Map<string, CurvePriceRow>> {
  const map = new Map<string, CurvePriceRow>();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch("https://prices.curve.finance/v1/chains/stellar", {
        signal: ctrl.signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!r.ok) return map;
      const d = (await r.json()) as { data?: CurvePriceRow[] };
      for (const item of d.data ?? []) {
        if (typeof item.address === "string") map.set(item.address, item);
      }
    } finally {
      clearTimeout(t);
    }
  } catch {
    /* on-chain RPC + swap scan stand on their own */
  }
  return map;
}

export async function fetchCurve(): Promise<{ rows: DexPoolRow[]; totals: null }> {
  const sdk = await import("@stellar/stellar-sdk");
  const [countRaw, curveApi] = await Promise.all([
    sorobanView(CURVE_FACTORY, "pool_count"),
    fetchCurvePricesApi(),
  ]);
  const count = Number(countRaw);
  if (!Number.isInteger(count) || count < 0) throw new Error("curve pool_count unreadable");
  const idxs = Array.from({ length: count }, (_, i) => i);
  const parsed = (
    await mapLimit(idxs, 4, async (i) => {
      try {
        const reg = (await sorobanView(CURVE_FACTORY, "pool_registration", [
          sdk.nativeToScVal(i, { type: "u32" }),
        ])) as { pool?: string; coins?: string[] } | null;
        if (!reg?.pool || !Array.isArray(reg.coins) || reg.coins.length < 2) return null;
        const [balsRaw, feeRaw] = await Promise.all([
          sorobanView(reg.pool, "get_balances") as Promise<unknown[]>,
          sorobanView(reg.pool, "fee").catch(() => null),
        ]);
        const reserves = (Array.isArray(balsRaw) ? balsRaw : []).map(big);
        if (reserves.length !== reg.coins.length) return null;
        const feeNum = feeRaw != null ? Number(big(feeRaw)) / 1e6 : null;
        return {
          address: String(reg.pool),
          tokens: reg.coins.map(String),
          reserves,
          feeBps: feeNum != null && Number.isFinite(feeNum) ? feeNum : null,
          poolType: "stable",
        };
      } catch {
        return null;
      }
    })
  ).filter((x): x is NonNullable<typeof x> => x != null);
  const rows = await rowsFrom("curve", parsed);
  for (const row of rows) {
    const api = curveApi.get(row.address);
    if (!api) continue;
    if (row.tvlUsd == null && typeof api.tvl_usd === "number" && Number.isFinite(api.tvl_usd) && api.tvl_usd >= 0) {
      row.tvlUsd = api.tvl_usd;
    }
    if (typeof api.trading_volume_24h === "number" && Number.isFinite(api.trading_volume_24h) && api.trading_volume_24h >= 0) {
      row.volume24hUsd = api.trading_volume_24h;
    }
    const apiApr =
      typeof api.base_weekly_apr === "number" && Number.isFinite(api.base_weekly_apr)
        ? api.base_weekly_apr
        : typeof api.base_daily_apr === "number" && Number.isFinite(api.base_daily_apr)
          ? api.base_daily_apr
          : null;
    if (apiApr != null && apiApr >= 0) {
      row.apyPct = apiApr;
      row.feeApyPct = apiApr;
    }
  }
  return { rows, totals: null };
}

// ---------- Comet DEX (Weighted pools) ----------

async function discoverCometPools(): Promise<string[]> {
  const out = new Set<string>(PINNED_COMET_POOLS);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch("https://stellar-swap.xoxno.com/api/v1/pools", {
        signal: ctrl.signal,
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (r.ok) {
        const d = (await r.json()) as { pools?: { id?: string; dex?: string }[] };
        for (const p of d.pools ?? []) {
          if (typeof p.dex === "string" && /comet/i.test(p.dex) && typeof p.id === "string" && /^C[A-Z2-7]{55}$/.test(p.id)) {
            out.add(p.id);
          }
        }
      }
    } finally {
      clearTimeout(t);
    }
  } catch {
    /* pinned floor stands */
  }
  return [...out];
}

export async function fetchComet(): Promise<{ rows: DexPoolRow[]; totals: null }> {
  const sdk = await import("@stellar/stellar-sdk");
  const addresses = await discoverCometPools();
  const parsed = (
    await mapLimit(addresses, 4, async (address) => {
      try {
        const [tokensRaw, feeRaw] = await Promise.all([
          sorobanView(address, "get_tokens") as Promise<string[]>,
          sorobanView(address, "get_swap_fee").catch(() => null),
        ]);
        const tokens = (Array.isArray(tokensRaw) ? tokensRaw : []).map(String);
        if (tokens.length < 2) return null;
        const legs = await Promise.all(
          tokens.map(async (t) => {
            const sc = sdk.Address.fromString(t).toScVal();
            const [bal, w] = await Promise.all([
              sorobanView(address, "get_balance", [sc]).then(big),
              sorobanView(address, "get_normalized_weight", [sc]).then((v) => Number(big(v)) / 1e7).catch(() => 0),
            ]);
            return { bal, w };
          }),
        );
        const feeNum = feeRaw != null ? Number(big(feeRaw)) / 1000 : null;
        return {
          address,
          tokens,
          reserves: legs.map((l) => l.bal),
          weights: legs.map((l) => l.w),
          feeBps: feeNum != null && Number.isFinite(feeNum) ? feeNum : null,
          poolType: "weighted",
        };
      } catch {
        return null;
      }
    })
  ).filter((x): x is NonNullable<typeof x> => x != null);
  return { rows: await rowsFrom("comet", parsed), totals: null };
}
