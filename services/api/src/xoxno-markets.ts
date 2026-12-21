// Direct on-chain XOXNO lending market loader via Soroban RPC.
//
// `api.xoxno.com` sits behind a Cloudflare managed challenge that blocks
// server-side fetches (HTTP 403). All market state lives on-chain across
// XOXNO's Controller, Pool, and PriceAggregator contracts, so we batch-read
// it directly via `getLedgerEntries` + `sorobanView` in ~5 RPC calls.

import { withCache } from "@seidar/cache";
import { isTestnet } from "./net.js";
import { withRpc } from "./rpc.js";
import { tokenMetas } from "./token-meta.js";
import { XOXNO_CONTROLLER, hubKey, xoxnoDisplayPrices } from "./xoxno-position.js";

const RAY = 1e27;
const SCALED_DIV = 10n ** 47n; // supplied/borrowed stored at 1e20 * index(1e27)
const CHUNK_SIZE = 100;

const HUB_NAMES: Record<number, string> = {
  1: "Core",
  2: "Yield & RWA",
  3: "LP Collateral",
  4: "Growth",
};

const KNOWN_SYMBOLS: Record<string, string> = {
  CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA: "XLM",
  CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75: "USDC",
  CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV: "EURC",
  CC64WBDGS6QQP22QTTIACYIXT3WF7BBQEYOQPLTP7GTKYY7PZ74QYGSL: "deJAAA",
  CCIMELDVXPSNVYLMZB3YA7X52IIETA63PLHBVQJGQW3WSGEKHUC3EAPC: "USPC",
  CCL3WITWFFXIHV2I52ECV5DPIEOFSTU3PBPR53ILPLF2IP5KHECXRUTY: "earnUSDC",
};

export type XoxnoSpokeInfo = {
  spokeId: number;
  spokeName: string;
  ltvBps: number;
  liquidationThresholdBps: number;
  canSupply: boolean;
  canBorrow: boolean;
  canBeCollateral: boolean;
  supplyCapacity?: { amount: string; usd: number };
  borrowCapacity?: { amount: string; usd: number };
};

export type XoxnoAssetMarket = {
  sac: string;
  symbol: string;
  name: string;
  decimals: number;
  hubId: number;
  hubName: string;
  supplyApy: number;
  borrowApy: number;
  priceUsd: number | null;
  totalDepositsUsd: number | null;
  totalBorrowsUsd: number | null;
  availableLiquidityUsd: number | null;
  utilizationRate: number | null;
  spokes: XoxnoSpokeInfo[];
};

export type XoxnoFlatReserve = {
  spokeId: number;
  hubId: number;
  asset: string;
  symbol: string;
  decimals: number;
  supplyApy: number;
  borrowApy: number;
  collateralFactorBps: number;
  liquidationThresholdBps: number;
  useAsCollateral: boolean;
  canSupply: boolean;
  canBorrow: boolean;
  totalDepositsUsd: number | null;
  totalBorrowsUsd: number | null;
  availableLiquidityUsd: number | null;
  capacityFilledPct: number | null;
  utilizationRate: number | null;
  priceUsd: number | null;
};

export type XoxnoMarketSnapshot = {
  assets: XoxnoAssetMarket[];
  reserves: XoxnoFlatReserve[];
};

const big = (v: unknown): bigint => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number" && Number.isFinite(v)) return BigInt(Math.trunc(v));
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  return 0n;
};

async function getEntriesBatched(
  keys: import("@stellar/stellar-sdk").xdr.LedgerKey[],
) {
  const out: NonNullable<Awaited<ReturnType<import("@stellar/stellar-sdk").rpc.Server["getLedgerEntries"]>>["entries"]> = [];
  for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
    const slice = keys.slice(i, i + CHUNK_SIZE);
    const res = await withRpc((rpc) => rpc.getLedgerEntries(...slice));
    if (res.entries?.length) out.push(...res.entries);
  }
  return out;
}

type PoolStateRaw = {
  supplied?: unknown;
  borrowed?: unknown;
  cash?: unknown;
  supply_index?: unknown;
  borrow_index?: unknown;
};

type PoolParamsRaw = {
  asset_decimals?: unknown;
  base_borrow_rate?: unknown;
  max_borrow_rate?: unknown;
  mid_utilization?: unknown;
  optimal_utilization?: unknown;
  max_utilization?: unknown;
  reserve_factor?: unknown;
  slope1?: unknown;
  slope2?: unknown;
  slope3?: unknown;
};

type SpokeAssetRaw = {
  loan_to_value?: unknown;
  liquidation_threshold?: unknown;
  is_borrowable?: unknown;
  is_collateralizable?: unknown;
  supply_cap?: unknown;
  borrow_cap?: unknown;
  paused?: unknown;
  frozen?: unknown;
};

function computeRates(state: PoolStateRaw, params: PoolParamsRaw) {
  const supIdx = big(state.supply_index) || 10n ** 27n;
  const borIdx = big(state.borrow_index) || 10n ** 27n;
  const suppliedRaw = (big(state.supplied) * supIdx) / SCALED_DIV;
  const borrowedRaw = (big(state.borrowed) * borIdx) / SCALED_DIV;
  const cashRaw = big(state.cash);

  const util = suppliedRaw > 0n ? Math.min(1, Number(borrowedRaw) / Number(suppliedRaw)) : 0;
  const base = Number(big(params.base_borrow_rate)) / RAY;
  const slope1 = Number(big(params.slope1)) / RAY;
  const slope2 = Number(big(params.slope2)) / RAY;
  const slope3 = Number(big(params.slope3)) / RAY;
  const mid = Number(big(params.mid_utilization)) / RAY;
  const opt = Number(big(params.optimal_utilization)) / RAY;
  const maxU = Number(big(params.max_utilization)) / RAY;
  const maxRate = Number(big(params.max_borrow_rate)) / RAY;
  const reserveFactor = Number(params.reserve_factor ?? 0) / 10_000;

  let borrowRate = base;
  if (util <= 0) {
    borrowRate = base;
  } else if (mid > 0 && util <= mid) {
    borrowRate = base + slope1 * (util / mid);
  } else if (opt > mid && util <= opt) {
    borrowRate = base + slope1 + slope2 * ((util - mid) / (opt - mid));
  } else {
    const excess = maxU > opt ? Math.min(1, (util - opt) / (maxU - opt)) : 1;
    borrowRate = base + slope1 + slope2 + slope3 * excess;
  }
  if (maxRate > 0 && borrowRate > maxRate) borrowRate = maxRate;
  const depositRate = borrowRate * util * Math.max(0, 1 - reserveFactor);

  return {
    suppliedRaw,
    borrowedRaw,
    cashRaw,
    util,
    supplyApy: Number.isFinite(depositRate) ? depositRate : 0,
    borrowApy: Number.isFinite(borrowRate) ? borrowRate : 0,
  };
}

async function fetchXoxnoOnChain(): Promise<XoxnoMarketSnapshot> {
  if (isTestnet()) return { assets: [], reserves: [] };
  const sdk = await import("@stellar/stellar-sdk");

  // 1. Read Controller instance storage -> LastHubId, LastSpokeId, Pool, PriceAggregator
  const ctrlInstKey = sdk.xdr.LedgerKey.contractData(
    new sdk.xdr.LedgerKeyContractData({
      contract: sdk.Address.fromString(XOXNO_CONTROLLER).toScAddress(),
      key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: sdk.xdr.ContractDataDurability.persistent(),
    }),
  );
  const [ctrlEntry] = await getEntriesBatched([ctrlInstKey]);
  if (!ctrlEntry) throw new Error("xoxno controller instance not found");

  const ctrlMap = new Map<string, unknown>();
  for (const e of ctrlEntry.val.contractData().val().instance().storage() ?? []) {
    try {
      const k = sdk.scValToNative(e.key());
      const name = Array.isArray(k) ? String(k[0]) : String(k);
      ctrlMap.set(name, sdk.scValToNative(e.val()));
    } catch {
      /* ignore */
    }
  }
  const lastHubId = Math.max(1, Math.min(16, Number(ctrlMap.get("LastHubId") ?? 4)));
  const lastSpokeId = Math.max(1, Math.min(32, Number(ctrlMap.get("LastSpokeId") ?? 10)));
  const poolId = String(ctrlMap.get("Pool") ?? "");
  const aggId = String(ctrlMap.get("PriceAggregator") ?? "");
  if (!poolId.startsWith("C") || !aggId.startsWith("C")) {
    throw new Error("xoxno controller missing pool or price aggregator");
  }

  // 2. Read PriceAggregator instance storage -> OracleKeys -> all listed token addresses
  const aggInstKey = sdk.xdr.LedgerKey.contractData(
    new sdk.xdr.LedgerKeyContractData({
      contract: sdk.Address.fromString(aggId).toScAddress(),
      key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: sdk.xdr.ContractDataDurability.persistent(),
    }),
  );
  const [aggEntry] = await getEntriesBatched([aggInstKey]);
  let tokens: string[] = [];
  for (const e of aggEntry?.val.contractData().val().instance().storage() ?? []) {
    try {
      const k = sdk.scValToNative(e.key());
      if (Array.isArray(k) && k[0] === "OracleKeys") {
        const list = sdk.scValToNative(e.val()) as unknown[];
        tokens = list
          .filter((x): x is [string, string] => Array.isArray(x) && x[0] === "Token" && typeof x[1] === "string" && x[1].startsWith("C"))
          .map((x) => x[1]);
      }
    } catch {
      /* ignore */
    }
  }
  if (tokens.length === 0) throw new Error("xoxno price aggregator returned no tokens");

  // 3. Batch-read Pool State + Params for all (hubId, token) combinations
  const poolScAddr = sdk.Address.fromString(poolId).toScAddress();
  const stateParamKeys: import("@stellar/stellar-sdk").xdr.LedgerKey[] = [];
  for (let h = 1; h <= lastHubId; h++) {
    for (const asset of tokens) {
      const hk = hubKey(sdk, asset, h);
      stateParamKeys.push(
        sdk.xdr.LedgerKey.contractData(
          new sdk.xdr.LedgerKeyContractData({
            contract: poolScAddr,
            key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("State"), hk]),
            durability: sdk.xdr.ContractDataDurability.persistent(),
          }),
        ),
        sdk.xdr.LedgerKey.contractData(
          new sdk.xdr.LedgerKeyContractData({
            contract: poolScAddr,
            key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("Params"), hk]),
            durability: sdk.xdr.ContractDataDurability.persistent(),
          }),
        ),
      );
    }
  }
  const poolEntries = await getEntriesBatched(stateParamKeys);

  const states = new Map<string, PoolStateRaw>();
  const paramsMap = new Map<string, PoolParamsRaw>();
  for (const entry of poolEntries) {
    try {
      const cd = entry.val.contractData();
      const k = sdk.scValToNative(cd.key()) as [string, { asset: string; hub_id: number }];
      const val = sdk.scValToNative(cd.val());
      const id = `${k[1].hub_id}:${k[1].asset}`;
      if (k[0] === "State") states.set(id, val as PoolStateRaw);
      else if (k[0] === "Params") paramsMap.set(id, val as PoolParamsRaw);
    } catch {
      /* ignore */
    }
  }

  const activePairs: { hubId: number; asset: string; state: PoolStateRaw; params: PoolParamsRaw }[] = [];
  for (const [id, state] of states) {
    const params = paramsMap.get(id);
    if (!params) continue;
    const [hStr, asset] = id.split(":");
    activePairs.push({ hubId: Number(hStr), asset, state, params });
  }
  if (activePairs.length === 0) throw new Error("xoxno pool has no active markets");

  // 4. In parallel: batch-read SpokeAsset configs across all spokes, fetch live oracle prices, and resolve token metadata
  const ctrlScAddr = sdk.Address.fromString(XOXNO_CONTROLLER).toScAddress();
  const spokeKeys: import("@stellar/stellar-sdk").xdr.LedgerKey[] = [];
  for (let s = 1; s <= lastSpokeId; s++) {
    for (const p of activePairs) {
      spokeKeys.push(
        sdk.xdr.LedgerKey.contractData(
          new sdk.xdr.LedgerKeyContractData({
            contract: ctrlScAddr,
            key: sdk.xdr.ScVal.scvVec([
              sdk.xdr.ScVal.scvSymbol("SpokeAsset"),
              sdk.nativeToScVal(s, { type: "u32" }),
              hubKey(sdk, p.asset, p.hubId),
            ]),
            durability: sdk.xdr.ContractDataDurability.persistent(),
          }),
        ),
      );
    }
  }

  const uniqueAssets = [...new Set(activePairs.map((p) => p.asset))];
  const priceChunks: string[][] = [];
  for (let i = 0; i < uniqueAssets.length; i += 6) priceChunks.push(uniqueAssets.slice(i, i + 6));

  const [spokeEntries, priceMaps, metas] = await Promise.all([
    getEntriesBatched(spokeKeys),
    Promise.all(priceChunks.map((chunk) => xoxnoDisplayPrices(chunk).catch(() => new Map<string, number>()))),
    tokenMetas(uniqueAssets.filter((a) => !KNOWN_SYMBOLS[a])).catch(
      () => ({}) as Record<string, { code: string; decimals: number }>,
    ),
  ]);

  const priceByAsset = new Map<string, number>();
  for (const m of priceMaps) for (const [a, px] of m) priceByAsset.set(a, px);

  const spokesByPair = new Map<string, { spokeId: number; cfg: SpokeAssetRaw }[]>();
  for (const entry of spokeEntries) {
    try {
      const cd = entry.val.contractData();
      const k = sdk.scValToNative(cd.key()) as [string, number, { asset: string; hub_id: number }];
      const val = sdk.scValToNative(cd.val()) as SpokeAssetRaw;
      const id = `${k[2].hub_id}:${k[2].asset}`;
      const list = spokesByPair.get(id) ?? [];
      list.push({ spokeId: Number(k[1]), cfg: val });
      spokesByPair.set(id, list);
    } catch {
      /* ignore */
    }
  }

  const assets: XoxnoAssetMarket[] = [];
  const reserves: XoxnoFlatReserve[] = [];

  for (const p of activePairs) {
    const id = `${p.hubId}:${p.asset}`;
    const decimals = Number(p.params.asset_decimals ?? metas[p.asset]?.decimals ?? 7);
    const unit = 10 ** decimals;
    const symbol = KNOWN_SYMBOLS[p.asset] ?? metas[p.asset]?.code ?? p.asset.slice(0, 6);
    const hubName = HUB_NAMES[p.hubId] ?? `Hub ${p.hubId}`;
    const r = computeRates(p.state, p.params);
    const priceUsd = priceByAsset.get(p.asset) ?? null;

    const supplied = Number(r.suppliedRaw) / unit;
    const borrowed = Number(r.borrowedRaw) / unit;
    const available = Math.max(0, supplied - borrowed);

    const totalDepositsUsd = priceUsd != null ? supplied * priceUsd : null;
    const totalBorrowsUsd = priceUsd != null ? borrowed * priceUsd : null;
    const availableLiquidityUsd = priceUsd != null ? available * priceUsd : null;

    const spokeList = (spokesByPair.get(id) ?? []).sort((a, b) => a.spokeId - b.spokeId);
    const spokes: XoxnoSpokeInfo[] = [];

    for (const { spokeId, cfg } of spokeList) {
      const paused = Boolean(cfg.paused);
      const frozen = Boolean(cfg.frozen);
      const ltvBps = Number(cfg.loan_to_value ?? 0);
      const liqBps = Number(cfg.liquidation_threshold ?? 0);
      const canBeCollateral = Boolean(cfg.is_collateralizable) && ltvBps > 0 && !paused;
      const canBorrow = Boolean(cfg.is_borrowable) && !paused && !frozen;
      const canSupply = !paused && !frozen;

      const supCapRaw = big(cfg.supply_cap);
      const borCapRaw = big(cfg.borrow_cap);
      const supCapTokens = supCapRaw > 0n ? Number(supCapRaw) / unit : 0;
      const borCapTokens = borCapRaw > 0n ? Number(borCapRaw) / unit : 0;

      spokes.push({
        spokeId,
        spokeName: `Spoke ${spokeId}`,
        ltvBps,
        liquidationThresholdBps: liqBps,
        canSupply,
        canBorrow,
        canBeCollateral,
        supplyCapacity:
          supCapTokens > 0 && priceUsd != null
            ? { amount: supCapTokens.toString(), usd: supCapTokens * priceUsd }
            : undefined,
        borrowCapacity:
          borCapTokens > 0 && priceUsd != null
            ? { amount: borCapTokens.toString(), usd: borCapTokens * priceUsd }
            : undefined,
      });

      const capacityFilledPct = supCapTokens > 0 ? Math.min(100, (supplied / supCapTokens) * 100) : null;
      reserves.push({
        spokeId,
        hubId: p.hubId,
        asset: p.asset,
        symbol,
        decimals,
        supplyApy: r.supplyApy,
        borrowApy: r.borrowApy,
        collateralFactorBps: ltvBps,
        liquidationThresholdBps: liqBps,
        useAsCollateral: canBeCollateral,
        canSupply,
        canBorrow,
        totalDepositsUsd,
        totalBorrowsUsd,
        availableLiquidityUsd,
        capacityFilledPct,
        utilizationRate: r.util,
        priceUsd,
      });
    }

    if (spokes.length === 0) continue;

    assets.push({
      sac: p.asset,
      symbol,
      name: symbol,
      decimals,
      hubId: p.hubId,
      hubName,
      supplyApy: r.supplyApy,
      borrowApy: r.borrowApy,
      priceUsd,
      totalDepositsUsd,
      totalBorrowsUsd,
      availableLiquidityUsd,
      utilizationRate: r.util,
      spokes,
    });
  }

  assets.sort((a, b) => (b.totalDepositsUsd ?? 0) - (a.totalDepositsUsd ?? 0));
  return { assets, reserves };
}

const SNAPSHOT_KEY = "xoxno:onchain-markets:v1";

/** Cached live on-chain XOXNO markets & flat spoke reserves (5 min SWR). */
export async function getXoxnoOnChainMarkets(): Promise<XoxnoMarketSnapshot> {
  if (isTestnet()) return { assets: [], reserves: [] };
  const out = await withCache(SNAPSHOT_KEY, 5 * 60_000, fetchXoxnoOnChain, { swr: true });
  return out.value ?? { assets: [], reserves: [] };
}
