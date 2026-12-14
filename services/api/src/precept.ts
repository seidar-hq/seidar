// Templar Precept lending pools on Stellar Soroban (Blend v2 fork).
//
// Precept keeps Blend v2's pool ABI (`get_config`, `get_reserve_list`, `get_reserve`,
// `get_positions`, `submit`), but adds `min_position` to ReserveConfig (which causes
// `@blend-capital/blend-sdk`'s strict decoder to reject it) and disables flash loans,
// backstop fees and BLND emissions. We therefore read pools and positions directly
// via `sorobanView` + `getLedgerEntries`, using the exact Blend v2 interest-rate math.

import { withCache } from "@seidar/cache";
import { oraclePrice } from "./blend-position.js";
import { isTestnet } from "./net.js";
import { retryable, sorobanView, withRpc } from "./rpc.js";
import { tokenMetas } from "./token-meta.js";

const SCALAR_7 = 10_000_000n;
const SCALAR_12 = 1_000_000_000_000n;
const FIXED_95 = 9_500_000n;
const FIXED_5 = 500_000n;

const REGISTRY_URL = "https://raw.githubusercontent.com/Templar-Protocol/precept/main/registry/mainnet.jsonl";

export type PreceptPoolMeta = {
  id: string;
  name: string;
  deployment?: string;
};

/** Verified active mainnet Precept pools (Templar-Protocol/precept registry/mainnet.jsonl). */
export const PINNED_PRECEPT_POOLS: PreceptPoolMeta[] = [
  { id: "CB3EELUOCAXATRGECNKX4YBOMJ7G3GMDC6C2DFVJ6VLPFO35FHGBBULJ", name: "Gami earnUSDC / USDC", deployment: "earnusdc-usdc-mainnet-3d98e21f3d7e" },
  { id: "CAQUAPB65UWMBBXGLANN7PCJ5XI6W2RKNMP6EAD3BIWD2RYEU6G755NZ", name: "USPC / USDC", deployment: "uspc-usdc-mainnet-0ece938584e3" },
  { id: "CBH2ITLUBJ7H5A4ZZOWCUJ6LSXSDVN3LAMKVJ3JWIQ6TT5YCYVNA2LDH", name: "deJAAA / USDC", deployment: "dejaaa-usdc-mainnet-v2" },
  { id: "CDOU4OEOBWACSNAH7T72IAR4JXJDNS4ZFVHT7TWILVKVBOR3DZT3VSK2", name: "XLM / USDC", deployment: "xlm-usdc-mainnet-v2" },
];

const DISPLAY_CODES: Record<string, string> = {
  CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75: "USDC",
  CCL3WITWFFXIHV2I52ECV5DPIEOFSTU3PBPR53ILPLF2IP5KHECXRUTY: "earnUSDC",
  CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL: "deJAAA",
  CCIMELDVXPSNVYLMZB3YA7X52IIETA63PLHBVQJGQW3WSGEKHUC3EAPC: "USPC",
  CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA: "XLM",
};

const big = (v: unknown): bigint => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number" && Number.isFinite(v)) return BigInt(Math.trunc(v));
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  return 0n;
};

const mulFloor = (a: bigint, b: bigint, scale: bigint) => (a * b) / scale;
const mulCeil = (a: bigint, b: bigint, scale: bigint) => (a * b + scale - 1n) / scale;
const divCeil = (a: bigint, b: bigint, scale: bigint) => (b <= 0n ? 0n : (a * scale + b - 1n) / b);

export type PreceptReserveConfig = {
  index: number;
  decimals: number;
  c_factor: number;
  l_factor: number;
  util: number;
  max_util: number;
  r_base: number;
  r_one: number;
  r_two: number;
  r_three: number;
  reactivity: number;
  supply_cap: bigint;
  min_position: bigint;
  enabled: boolean;
};

export type PreceptReserveData = {
  b_rate: bigint;
  d_rate: bigint;
  ir_mod: bigint;
  b_supply: bigint;
  d_supply: bigint;
  backstop_credit: bigint;
  last_time: bigint;
};

export type PreceptReserveRaw = {
  asset: string;
  config: PreceptReserveConfig;
  data: PreceptReserveData;
  scalar: bigint;
};

export type PreceptPoolConfig = {
  oracle: string;
  min_collateral: bigint;
  bstop_rate: number;
  status: number;
  max_positions: number;
};

export type PreceptRates = {
  utilization: number;
  borrowApr: number;
  supplyApr: number;
  borrowApy: number;
  supplyApy: number;
  totalSupply: bigint;
  totalLiabilities: bigint;
};

/** Exact Blend v2 / Precept 3-slope interest rate & compounded APY calculation. */
export function computePreceptRates(
  cfg: PreceptReserveConfig,
  data: PreceptReserveData,
  bstopRate: number,
): PreceptRates {
  const bRate = big(data.b_rate);
  const dRate = big(data.d_rate);
  const bSupply = big(data.b_supply);
  const dSupply = big(data.d_supply);
  const irMod = big(data.ir_mod) || SCALAR_7;

  const totalSupply = mulFloor(bSupply, bRate, SCALAR_12);
  const totalLiabilities = dSupply > 0n ? mulCeil(dSupply, dRate, SCALAR_12) : 0n;

  let curUtil = 0n;
  if (totalLiabilities > 0n) {
    curUtil = totalLiabilities >= totalSupply ? SCALAR_7 : divCeil(totalLiabilities, totalSupply, SCALAR_7);
  }

  const targetUtil = big(cfg.util);
  const rBase = big(cfg.r_base);
  const rOne = big(cfg.r_one);
  const rTwo = big(cfg.r_two);
  const rThree = big(cfg.r_three);

  let curIr: bigint;
  if (curUtil <= targetUtil) {
    const utilScalar = targetUtil === 0n ? 0n : divCeil(curUtil, targetUtil, SCALAR_7);
    const baseRate = mulCeil(utilScalar, rOne, SCALAR_7) + rBase;
    curIr = mulCeil(baseRate, irMod, SCALAR_7);
  } else if (curUtil <= FIXED_95) {
    const utilScalar = divCeil(curUtil - targetUtil, FIXED_95 - targetUtil, SCALAR_7);
    const baseRate = mulCeil(utilScalar, rTwo, SCALAR_7) + rOne + rBase;
    curIr = mulCeil(baseRate, irMod, SCALAR_7);
  } else {
    const utilScalar = divCeil(curUtil - FIXED_95, FIXED_5, SCALAR_7);
    const extraRate = mulCeil(utilScalar, rThree, SCALAR_7);
    const intersection = mulCeil(irMod, rTwo + rOne + rBase, SCALAR_7);
    curIr = extraRate + intersection;
  }

  const borrowApr = Number(curIr) / 1e7;
  const backstopTake = big(bstopRate);
  const supplyCapture = mulFloor(SCALAR_7 - backstopTake, curUtil, SCALAR_7);
  const supplyApr = Number(mulFloor(curIr, supplyCapture, SCALAR_7)) / 1e7;

  // Daily compounding for borrow APY, weekly compounding for supply APY (matches Blend SDK & Precept UI).
  const borrowApy = Math.pow(1 + borrowApr / 365, 365) - 1;
  const supplyApy = Math.pow(1 + supplyApr / 52, 52) - 1;

  return {
    utilization: Number(curUtil) / 1e7,
    borrowApr,
    supplyApr,
    borrowApy,
    supplyApy,
    totalSupply,
    totalLiabilities,
  };
}

function nicePoolName(deployment: string, codes: string[]): string {
  const known = PINNED_PRECEPT_POOLS.find((p) => p.deployment === deployment);
  if (known) return known.name;
  if (codes.length >= 2) {
    // Show collateral / debt (non-USDC first when paired with USDC).
    const sorted = [...codes].sort((a, b) => (a === "USDC" ? 1 : b === "USDC" ? -1 : 0));
    return sorted.join(" / ");
  }
  return deployment.replace(/-mainnet.*$/, "").replace(/-/g, " / ").toUpperCase();
}

/** Active Precept mainnet pools: pinned floor UNION active pools in Templar's mainnet.jsonl registry. */
export async function listPreceptPools(): Promise<PreceptPoolMeta[]> {
  if (isTestnet()) return [];
  const r = await withCache(
    "precept:registry:v1",
    30 * 60_000,
    async () => {
      const byId = new Map<string, PreceptPoolMeta>(PINNED_PRECEPT_POOLS.map((p) => [p.id, p]));
      try {
        const res = await fetch(REGISTRY_URL, { signal: AbortSignal.timeout(10_000) });
        if (res.ok) {
          const text = await res.text();
          for (const line of text.split(/\r?\n/)) {
            const s = line.trim();
            if (!s.startsWith("{")) continue;
            try {
              const row = JSON.parse(s) as { role?: string; status?: string; id?: string; deployment?: string };
              if (row.role === "pool" && row.status === "active" && row.id && /^C[A-Z2-7]{55}$/.test(row.id)) {
                if (!byId.has(row.id)) {
                  byId.set(row.id, {
                    id: row.id,
                    name: nicePoolName(row.deployment ?? row.id.slice(0, 8), []),
                    deployment: row.deployment,
                  });
                }
              }
            } catch {
              /* ignore malformed line */
            }
          }
        }
      } catch {
        /* pinned floor stands */
      }
      return [...byId.values()];
    },
    { swr: true },
  );
  return r.value ?? PINNED_PRECEPT_POOLS;
}

export type LoadedPreceptReserve = {
  asset: string;
  code: string;
  decimals: number;
  index: number;
  config: PreceptReserveConfig;
  data: PreceptReserveData;
  rates: PreceptRates;
  priceUsd: number | null;
  supplied: number;
  borrowed: number;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  cFactor: number;
  lFactor: number;
  minPosition: number | null;
  supplyCap: number | null;
  canCollateral: boolean;
  canBorrow: boolean;
  borrowShut: boolean;
};

export type LoadedPreceptPool = {
  id: string;
  name: string;
  config: PreceptPoolConfig;
  oracleDecimals: number;
  minCollateralUsd: number | null;
  reserves: LoadedPreceptReserve[];
  totalSuppliedUsd: number | null;
  totalBorrowedUsd: number | null;
};

const POOL_CACHE_MS = 60_000;
const loadedCache = new Map<string, { at: number; data: LoadedPreceptPool }>();

/** Load one Precept pool (config, reserves, oracle prices, live rates) via direct Soroban RPC views. */
export async function loadPreceptPool(meta: PreceptPoolMeta): Promise<LoadedPreceptPool> {
  const hit = loadedCache.get(meta.id);
  if (hit && Date.now() - hit.at < POOL_CACHE_MS) return hit.data;

  const sdk = await import("@stellar/stellar-sdk");
  const [cfgRaw, listRaw] = await Promise.all([
    sorobanView(meta.id, "get_config") as Promise<PreceptPoolConfig>,
    sorobanView(meta.id, "get_reserve_list") as Promise<string[]>,
  ]);
  const list = Array.isArray(listRaw) ? listRaw : [];
  if (list.length === 0) throw new Error("empty precept reserves");

  const config: PreceptPoolConfig = {
    oracle: String(cfgRaw.oracle),
    min_collateral: big(cfgRaw.min_collateral),
    bstop_rate: Number(cfgRaw.bstop_rate ?? 0),
    status: Number(cfgRaw.status ?? 0),
    max_positions: Number(cfgRaw.max_positions ?? 0),
  };

  const oracleDecimals = Number(await sorobanView(config.oracle, "decimals").catch(() => 7));
  const oracleUnit = 10 ** oracleDecimals;
  const minCollateralUsd = config.min_collateral > 0n ? Number(config.min_collateral) / oracleUnit : 0;

  const unknownAssets = list.filter((a) => !DISPLAY_CODES[a]);
  const fetchedMetas = unknownAssets.length
    ? await tokenMetas(unknownAssets).catch(() => ({}) as Record<string, { code: string; decimals: number }>)
    : ({} as Record<string, { code: string; decimals: number }>);

  const reserves: LoadedPreceptReserve[] = [];
  for (const asset of list) {
    const [raw, pxRaw] = await Promise.all([
      sorobanView(meta.id, "get_reserve", [sdk.Address.fromString(asset).toScVal()]) as Promise<PreceptReserveRaw>,
      oraclePrice(config.oracle, asset).catch(() => null),
    ]);
    const rc = raw.config;
    if (rc.enabled === false) continue;
    const decimals = Number(rc.decimals ?? 7);
    const unit = 10 ** decimals;
    const rates = computePreceptRates(rc, raw.data, config.bstop_rate);
    const supplied = Number(rates.totalSupply) / unit;
    const borrowed = Number(rates.totalLiabilities) / unit;
    const priceUsd = pxRaw != null && pxRaw > 0n ? Number(pxRaw) / oracleUnit : null;
    const cFactor = Number(rc.c_factor ?? 0) / 1e7;
    const lFactor = Number(rc.l_factor ?? 0) / 1e7;
    const utilTarget = Number(rc.util ?? 0) / 1e7;
    const maxUtil = Number(rc.max_util ?? 10_000_000) / 1e7;
    const borrowShut = rates.utilization >= maxUtil || utilTarget >= maxUtil;
    const capRaw = big(rc.supply_cap);
    const capFloat = capRaw > 0n ? Number(capRaw) / unit : 0;
    const supplyCap = capFloat > 0 && Number.isFinite(capFloat) && capFloat < 1e12 ? capFloat : null;
    const minPosRaw = big(rc.min_position);
    const minPosition = minPosRaw > 0n ? Number(minPosRaw) / unit : null;
    const code = DISPLAY_CODES[asset] ?? fetchedMetas[asset]?.code ?? asset.slice(0, 6);

    reserves.push({
      asset,
      code,
      decimals,
      index: Number(rc.index ?? reserves.length),
      config: rc,
      data: raw.data,
      rates,
      priceUsd,
      supplied,
      borrowed,
      suppliedUsd: priceUsd != null ? supplied * priceUsd : null,
      borrowedUsd: priceUsd != null ? borrowed * priceUsd : null,
      cFactor,
      lFactor,
      minPosition,
      supplyCap,
      canCollateral: cFactor > 0,
      // On Precept, collateral-only reserves have l_factor == 0 and cannot be borrowed.
      canBorrow: lFactor > 0,
      borrowShut,
    });
  }

  const name =
    PINNED_PRECEPT_POOLS.find((p) => p.id === meta.id)?.name ??
    nicePoolName(meta.deployment ?? meta.id.slice(0, 8), reserves.map((r) => r.code));

  let totalSup = 0;
  let totalBor = 0;
  let hasPrice = false;
  for (const r of reserves) {
    if (r.suppliedUsd != null) {
      totalSup += r.suppliedUsd;
      hasPrice = true;
    }
    if (r.borrowedUsd != null) {
      totalBor += r.borrowedUsd;
    }
  }

  const loaded: LoadedPreceptPool = {
    id: meta.id,
    name,
    config,
    oracleDecimals,
    minCollateralUsd,
    reserves,
    totalSuppliedUsd: hasPrice ? totalSup : null,
    totalBorrowedUsd: hasPrice ? totalBor : null,
  };
  loadedCache.set(meta.id, { at: Date.now(), data: loaded });
  return loaded;
}

const mapEntries = (m: unknown): [number, bigint][] =>
  m instanceof Map
    ? [...m.entries()].map(([k, v]) => [Number(k), big(v)])
    : Object.entries((m as Record<string, unknown>) ?? {}).map(([k, v]) => [Number(k), big(v)]);

export type PreceptUserLeg = {
  protocol: "precept";
  asset: string;
  code: string;
  pool: string;
  suppliedUsd: number;
  borrowedUsd: number;
  supplyAmount: number;
  borrowAmount: number;
  lentAmount: number;
  lentUsd: number;
};

export type PreceptPoolSummary = {
  claimableBlnd: number;
  healthFactor: number | null;
  borrowCapacityUsd: number;
  suppliedUsd: number;
  borrowedUsd: number;
  netApy: number | null;
  effCollateralUsd: number;
  effDebtUsd: number;
};

export type PreceptPositionsResult = {
  legs: PreceptUserLeg[];
  byPool: Record<string, PreceptPoolSummary>;
  suppliedUsd: number;
  borrowedUsd: number;
  effCollUsd: number;
  effDebtUsd: number;
  weightedNetApy: number;
  weightUsd: number;
  errors: string[];
};

/** Read all Precept positions for `address` (fast single getLedgerEntries prefilter across all active pools). */
export async function readPreceptPositions(address: string): Promise<PreceptPositionsResult> {
  const out: PreceptPositionsResult = {
    legs: [],
    byPool: {},
    suppliedUsd: 0,
    borrowedUsd: 0,
    effCollUsd: 0,
    effDebtUsd: 0,
    weightedNetApy: 0,
    weightUsd: 0,
    errors: [],
  };
  if (isTestnet()) return out;

  const pools = await listPreceptPools();
  if (pools.length === 0) return out;

  let activePools = pools;
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const holderVal = sdk.Address.fromString(address).toScVal();
    const keys = pools.map((p) =>
      sdk.xdr.LedgerKey.contractData(
        new sdk.xdr.LedgerKeyContractData({
          contract: sdk.Address.fromString(p.id).toScAddress(),
          key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("Positions"), holderVal]),
          durability: sdk.xdr.ContractDataDurability.persistent(),
        }),
      ),
    );
    const res = await withRpc((server) => server.getLedgerEntries(...keys));
    const hits = new Set<string>();
    for (const e of res.entries ?? []) {
      hits.add(sdk.Address.fromScAddress(e.val.contractData().contract()).toString());
    }
    activePools = pools.filter((p) => hits.has(p.id));
  } catch {
    /* prefilter failed: scan all pools */
  }
  if (activePools.length === 0) return out;

  const sdk = await import("@stellar/stellar-sdk");
  const holderVal = sdk.Address.fromString(address).toScVal();

  await Promise.all(
    activePools.map(async (meta) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const [pool, posRaw] = await Promise.all([
            loadPreceptPool(meta),
            sorobanView(meta.id, "get_positions", [holderVal]) as Promise<{
              supply?: unknown;
              collateral?: unknown;
              liabilities?: unknown;
            }>,
          ]);
          const supMap = new Map(mapEntries(posRaw?.supply));
          const collMap = new Map(mapEntries(posRaw?.collateral));
          const debtMap = new Map(mapEntries(posRaw?.liabilities));

          let poolSupUsd = 0;
          let poolBorUsd = 0;
          let poolEffColl = 0;
          let poolEffDebt = 0;
          let poolEarnUsd = 0;

          for (const r of pool.reserves) {
            const bRate = big(r.data.b_rate);
            const dRate = big(r.data.d_rate);
            const unit = 10 ** r.decimals;

            const lentRaw = mulFloor(supMap.get(r.index) ?? 0n, bRate, SCALAR_12);
            const collRaw = mulFloor(collMap.get(r.index) ?? 0n, bRate, SCALAR_12);
            const dTok = debtMap.get(r.index) ?? 0n;
            const debtRaw = dTok > 0n ? mulCeil(dTok, dRate, SCALAR_12) : 0n;

            const lent = Number(lentRaw) / unit;
            const coll = Number(collRaw) / unit;
            const sup = lent + coll;
            const bor = Number(debtRaw) / unit;
            if (sup <= 0 && bor <= 0) continue;

            const px = r.priceUsd ?? 0;
            const supUsd = sup * px;
            const borUsd = bor * px;
            const lentUsd = lent * px;
            const collUsd = coll * px;

            poolSupUsd += supUsd;
            poolBorUsd += borUsd;
            poolEffColl += collUsd * r.cFactor;
            if (r.lFactor > 0) poolEffDebt += borUsd / r.lFactor;
            poolEarnUsd += supUsd * (r.rates.supplyApy * 100) - borUsd * (r.rates.borrowApy * 100);

            out.legs.push({
              protocol: "precept",
              asset: r.asset,
              code: r.code,
              pool: meta.id,
              suppliedUsd: supUsd,
              borrowedUsd: borUsd,
              supplyAmount: sup,
              borrowAmount: bor,
              lentAmount: lent,
              lentUsd,
            });
          }

          if (poolSupUsd > 0.01 || poolBorUsd > 0.01) {
            const netUsd = poolSupUsd - poolBorUsd;
            const netApy = netUsd > 0.01 ? poolEarnUsd / netUsd / 100 : null;
            out.byPool[meta.id] = {
              claimableBlnd: 0,
              healthFactor: poolEffDebt > 0 ? poolEffColl / poolEffDebt : null,
              borrowCapacityUsd: Math.max(0, poolEffColl - poolEffDebt),
              suppliedUsd: poolSupUsd,
              borrowedUsd: poolBorUsd,
              netApy: netApy != null && Number.isFinite(netApy) ? netApy : null,
              effCollateralUsd: poolEffColl,
              effDebtUsd: poolEffDebt,
            };
            out.suppliedUsd += poolSupUsd;
            out.borrowedUsd += poolBorUsd;
            out.effCollUsd += poolEffColl;
            out.effDebtUsd += poolEffDebt;
            const w = poolSupUsd + poolBorUsd;
            if (w > 0 && netApy != null && Number.isFinite(netApy)) {
              out.weightedNetApy += netApy * w;
              out.weightUsd += w;
            }
          }
          break;
        } catch (e) {
          if (attempt < 2 && retryable(e)) {
            await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
            continue;
          }
          out.errors.push(`precept ${meta.id.slice(0, 6)}: ${String(e).slice(0, 80)}`);
          break;
        }
      }
    }),
  );

  return out;
}
