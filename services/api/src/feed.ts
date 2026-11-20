// Live Stellar DeFi signal feed (Portfolio right-hand panel -> Feed tab):
// Combines real mainnet on-chain & market signals from:
//   - Blend V2 Soroban RPC events (liquidations/auctions, large & ongoing supplies/borrows, config)
//   - Blend V2 + XOXNO rate & utilization shifts and pool at-risk collateral exposure
//   - Stablecoin peg & Blend oracle vs market spot deviations
//   - DeFindex / Upshift / Sentora vault deposits, withdrawals & share-price shifts (Stellar Index)
//   - Zenex perpetual futures trades & open interest skew
//   - Short-term price spikes across established Stellar market assets
//   - Seidar profile username enrichment for active addresses
//
// Workers-safe: every cache and rolling baseline lives in @seidar/cache (never unexpiring globals).

import { cacheGetEntry, cacheSet, withCache } from "@seidar/cache";
import { getActivity, type ActivityItem } from "./activity.js";
import { ensureSchema, getPool, inList } from "./db.js";
import { getLendMarkets, type LendGroup } from "./lend-markets.js";
import { getMarketAssets, type MarketAsset } from "./market.js";
import { getPoolData, type PoolAsset, type PoolRow } from "./pools.js";
import { withRpc } from "./rpc.js";
import { stellarIndex } from "./stellar-index.js";
import { getVaults } from "./vaults-list.js";
import { zenexConfig, zenexMarket, zenexTrades } from "./zenex.js";

const G_ADDR = /^G[A-Z2-7]{55}$/;
const ANY_ADDR = /^[GC][A-Z2-7]{55}$/;
const BASELINE_RETAIN_MS = 24 * 3600_000;
const BASELINE_TTL_MS = 15 * 60_000;
const VAULT_BASELINE_TTL_MS = 30 * 60_000;
const FEED_CACHE_MS = 25_000;

export type LiquidationFeedEvent = {
  kind: "liquidation";
  id: string;
  time: number;
  status: "started" | "filled";
  auctionType: "liquidation" | "bad_debt" | "interest";
  pool: string;
  poolName: string;
  borrower: string;
  borrowerLabel?: string | null;
  filler: string | null;
  fillerLabel?: string | null;
  lotCode: string;
  lotAmount: number;
  lotUsd: number | null;
  bidCode: string;
  bidAmount: number;
  bidUsd: number | null;
  fillPct: number | null;
  impliedPrice: number | null;
  oraclePrice: number | null;
  discountPct: number | null;
  startLedger: number | null;
  tx: string;
};

export type LendFeedEvent = {
  kind: "lend";
  id: string;
  time: number;
  action: "supply" | "borrow" | "withdraw" | "repay";
  account: string;
  accountLabel?: string | null;
  protocol: "blend";
  pool: string;
  poolName: string;
  code: string;
  amount: number;
  usd: number | null;
  poolTvlUsd: number | null;
  poolSharePct: number | null;
  rateApy: number | null;
  utilPct: number | null;
  large: boolean;
  tx: string;
};

export type RateShiftFeedEvent = {
  kind: "rate_shift";
  id: string;
  time: number;
  protocol: "blend" | "xoxno";
  pool: string;
  poolName: string;
  code: string;
  metric: "borrow_apr" | "supply_apy" | "utilization";
  prevRate: number | null;
  nextRate: number;
  supplyApy: number | null;
  borrowApy: number | null;
  utilPct: number | null;
  suppliedUsd: number | null;
};

export type DepegFeedEvent = {
  kind: "depeg";
  id: string;
  time: number;
  mode: "stable_peg" | "oracle_gap";
  code: string;
  price: number;
  refPrice: number;
  devPct: number;
  venue: string;
  pool?: string;
};

export type VaultFeedEvent = {
  kind: "vault";
  id: string;
  time: number;
  action: "deposit" | "withdraw" | "share_price" | "tvl_shift";
  protocol: string;
  vault: string;
  vaultName: string;
  code: string;
  account: string | null;
  accountLabel?: string | null;
  amount: number | null;
  usd: number | null;
  vaultTvlUsd: number | null;
  tvlSharePct: number | null;
  sharePrice: number | null;
  prevSharePrice?: number | null;
  deltaPct?: number | null;
  large: boolean;
  tx: string | null;
};

export type ConfigFeedEvent = {
  kind: "config";
  id: string;
  time: number;
  protocol: "blend";
  pool: string;
  poolName: string;
  change: "status" | "collateral_factor" | "pool_params" | "reserve";
  summary: string;
  detail: string;
  code?: string | null;
  tx?: string | null;
};

export type AtRiskFeedEvent = {
  kind: "at_risk";
  id: string;
  time: number;
  venue: "blend" | "zenex";
  pool: string;
  poolName: string;
  collateralCode: string;
  borrowedUsd: number;
  collateralUsd: number;
  utilPct: number | null;
  ltvPct: number | null;
  cushionPct: number | null;
  summary: string;
  detail: string;
};

export type PerpsFeedEvent = {
  kind: "perps";
  id: string;
  time: number;
  market: string;
  code: string;
  side: "long" | "short";
  action: "open" | "close" | "liquidated";
  notional: number;
  price: number;
  margin: number | null;
  pnl: number | null;
  account: string | null;
  accountLabel?: string | null;
  tx: string;
};

export type SpikeFeedEvent = {
  kind: "spike";
  id: string;
  time: number;
  code: string;
  issuer: string | null;
  contract: string | null;
  icon: string | null;
  price: number;
  changePct: number;
  windowMin: number;
  marketCap: number | null;
};

export type FollowedMoveFeedEvent = {
  kind: "followed_move";
  id: string;
  time: number;
  wallet: string;
  walletLabel?: string | null;
  action: string;
  summary: string;
  protocol: string | null;
  tokenCode?: string | null;
  amountUsd?: number | null;
  txHash?: string | null;
  href?: string | null;
};

export type ServerFeedEvent =
  | LiquidationFeedEvent
  | LendFeedEvent
  | RateShiftFeedEvent
  | DepegFeedEvent
  | VaultFeedEvent
  | ConfigFeedEvent
  | AtRiskFeedEvent
  | PerpsFeedEvent
  | SpikeFeedEvent
  | FollowedMoveFeedEvent;

export type BlendReserveMeta = {
  code: string;
  decimals: number;
  priceUsd: number | null;
  supplyApy: number | null;
  borrowApy: number | null;
  utilPct: number | null;
};

export type BlendPoolMeta = {
  pool: string;
  poolName: string;
  tvlUsd: number | null;
  reserves: Map<string, BlendReserveMeta>;
};

const USD_STABLE_CODES = new Set(["USDC", "PYUSD", "USDX", "USDGLO", "YUSDC"]);
const VOLATILE_CODES = new Set(["XLM", "BTC", "WBTC", "SOLVBTC", "YBTC", "ETH", "WETH", "YETH", "AQUA", "BLND", "XRP", "SOL", "PHO"]);

function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "string" && v !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function mapEntries(raw: unknown): [string, number][] {
  if (!raw) return [];
  if (raw instanceof Map) {
    return [...raw.entries()]
      .filter(([k]) => typeof k === "string")
      .map(([k, v]) => [String(k), toNum(v)]);
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, toNum(v)]);
  }
  return [];
}

function summarizeAuctionSide(
  entries: [string, number][],
  reserves: Map<string, BlendReserveMeta>,
): { code: string; amount: number; usd: number | null; oraclePrice: number | null } {
  let primaryCode = "ASSET";
  let primaryAmount = 0;
  let primaryUsd = -1;
  let oraclePrice: number | null = null;
  let totalUsd = 0;
  let hasPrice = false;

  for (const [asset, rawAmt] of entries) {
    if (!(rawAmt > 0)) continue;
    const meta = reserves.get(asset);
    const dec = meta?.decimals ?? 7;
    const amt = rawAmt / 10 ** dec;
    const px = meta?.priceUsd ?? null;
    const usd = px != null && px > 0 ? amt * px : null;
    if (usd != null) {
      totalUsd += usd;
      hasPrice = true;
    }
    const rank = usd ?? amt;
    if (rank > primaryUsd) {
      primaryUsd = rank;
      primaryCode = meta?.code ?? `${asset.slice(0, 4)}…`;
      primaryAmount = amt;
      oraclePrice = px;
    }
  }
  return { code: primaryCode, amount: primaryAmount, usd: hasPrice ? totalUsd : null, oraclePrice };
}

function auctionTypeName(n: number): "liquidation" | "bad_debt" | "interest" {
  return n === 1 ? "bad_debt" : n === 2 ? "interest" : "liquidation";
}

function poolStatusText(status: number): string {
  if (status <= 1) return "Active";
  if (status <= 3) return "On ice (borrows paused)";
  if (status <= 5) return "Frozen (deposits & borrows paused)";
  return "Setup";
}

export type DecodedBlendInput = {
  id: string;
  pool: string;
  ledger: number;
  time: number;
  tx: string;
  topics: unknown[];
  value: unknown;
};

/** Decode one normalized Soroban event from a Blend V2 pool contract into a feed event. */
export function decodeBlendNativeEvent(ev: DecodedBlendInput, meta: BlendPoolMeta): ServerFeedEvent | null {
  const t0 = typeof ev.topics[0] === "string" ? ev.topics[0] : "";
  if (!t0) return null;

  if (t0 === "new_auction" || t0 === "new_liquidation_auction" || t0 === "fill_auction") {
    const isLegacy = t0 === "new_liquidation_auction";
    const isFill = t0 === "fill_auction";
    const auctionType = isLegacy ? "liquidation" : auctionTypeName(toNum(ev.topics[1]));
    const borrower = String(isLegacy ? ev.topics[1] ?? "" : ev.topics[2] ?? "");
    if (!ANY_ADDR.test(borrower)) return null;

    let filler: string | null = null;
    let fillPct: number | null = null;
    let dataObj: Record<string, unknown> | null = null;

    if (isFill && Array.isArray(ev.value) && ev.value.length >= 3) {
      const f = String(ev.value[0] ?? "");
      filler = ANY_ADDR.test(f) ? f : null;
      const pctRaw = toNum(ev.value[1]);
      fillPct = pctRaw > 0 && pctRaw <= 100 ? pctRaw : null;
      dataObj = (ev.value[2] as Record<string, unknown> | null) ?? null;
    } else if (t0 === "new_auction" && Array.isArray(ev.value) && ev.value.length >= 2) {
      const pctRaw = toNum(ev.value[0]);
      fillPct = pctRaw > 0 && pctRaw <= 100 ? pctRaw : null;
      dataObj = (ev.value[1] as Record<string, unknown> | null) ?? null;
    } else if (ev.value && typeof ev.value === "object" && !Array.isArray(ev.value)) {
      dataObj = ev.value as Record<string, unknown>;
    }
    if (!dataObj) return null;

    const lot = summarizeAuctionSide(mapEntries(dataObj.lot), meta.reserves);
    const bid = summarizeAuctionSide(mapEntries(dataObj.bid), meta.reserves);
    const blockNum = toNum(dataObj.block);
    const impliedPrice = lot.amount > 0 && bid.usd != null && bid.usd > 0 ? bid.usd / lot.amount : null;
    const discountPct =
      impliedPrice != null && lot.oraclePrice != null && lot.oraclePrice > 0
        ? ((lot.oraclePrice - impliedPrice) / lot.oraclePrice) * 100
        : null;

    return {
      kind: "liquidation",
      id: `liq:${ev.id}`,
      time: ev.time,
      status: isFill ? "filled" : "started",
      auctionType,
      pool: meta.pool,
      poolName: meta.poolName,
      borrower,
      filler,
      lotCode: lot.code,
      lotAmount: lot.amount,
      lotUsd: lot.usd,
      bidCode: bid.code,
      bidAmount: bid.amount,
      bidUsd: bid.usd,
      fillPct,
      impliedPrice,
      oraclePrice: lot.oraclePrice,
      discountPct,
      startLedger: blockNum > 0 ? blockNum : null,
      tx: ev.tx,
    };
  }

  const lendMap: Record<string, LendFeedEvent["action"]> = {
    supply: "supply",
    supply_collateral: "supply",
    borrow: "borrow",
    repay: "repay",
    withdraw: "withdraw",
    withdraw_collateral: "withdraw",
  };
  const action = lendMap[t0];
  if (action) {
    const asset = String(ev.topics[1] ?? "");
    const account = String(ev.topics[2] ?? "");
    if (!ANY_ADDR.test(account) || !Array.isArray(ev.value) || ev.value.length < 1) return null;
    const rawAmt = toNum(ev.value[0]);
    if (!(rawAmt > 0)) return null;

    const res = meta.reserves.get(asset);
    const dec = res?.decimals ?? 7;
    const amount = rawAmt / 10 ** dec;
    const usd = res?.priceUsd != null && res.priceUsd > 0 ? amount * res.priceUsd : null;
    if (usd != null && usd < 50) return null;

    const poolSharePct = meta.tvlUsd && meta.tvlUsd > 0 && usd != null ? (usd / meta.tvlUsd) * 100 : null;
    const large = (usd ?? 0) >= 10_000 || (poolSharePct ?? 0) >= 1.5;

    return {
      kind: "lend",
      id: `lend:${ev.id}`,
      time: ev.time,
      action,
      account,
      protocol: "blend",
      pool: meta.pool,
      poolName: meta.poolName,
      code: res?.code ?? `${asset.slice(0, 4)}…`,
      amount,
      usd,
      poolTvlUsd: meta.tvlUsd,
      poolSharePct,
      rateApy: action === "borrow" || action === "repay" ? (res?.borrowApy ?? null) : (res?.supplyApy ?? null),
      utilPct: res?.utilPct ?? null,
      large,
      tx: ev.tx,
    };
  }

  if (t0 === "set_status") {
    const status = toNum(ev.value);
    const label = poolStatusText(status);
    return {
      kind: "config",
      id: `cfg:status:${ev.id}`,
      time: ev.time,
      protocol: "blend",
      pool: meta.pool,
      poolName: meta.poolName,
      change: "status",
      summary: `${meta.poolName} status set to ${label}`,
      detail: `Pool status code ${status}`,
      tx: ev.tx,
    };
  }

  if (t0 === "queue_set_reserve" || t0 === "set_reserve") {
    const vals = Array.isArray(ev.value) ? ev.value : [];
    const asset = typeof vals[0] === "string" ? vals[0] : "";
    const res = meta.reserves.get(asset);
    const code = res?.code ?? (asset.startsWith("C") ? `${asset.slice(0, 4)}…` : "reserve");
    const cfg = vals[1] && typeof vals[1] === "object" ? (vals[1] as Record<string, unknown>) : null;
    const cFactor = cfg?.c_factor != null ? `${Math.round((toNum(cfg.c_factor) / 10_000_000) * 100)}% LTV` : null;
    return {
      kind: "config",
      id: `cfg:res:${ev.id}`,
      time: ev.time,
      protocol: "blend",
      pool: meta.pool,
      poolName: meta.poolName,
      change: t0 === "queue_set_reserve" && cFactor ? "collateral_factor" : "reserve",
      summary:
        t0 === "queue_set_reserve"
          ? `${meta.poolName} queued ${code} reserve update`
          : `${meta.poolName} updated ${code} reserve`,
      detail: cFactor ?? "Reserve parameters updated on-chain",
      code: res?.code ?? null,
      tx: ev.tx,
    };
  }

  if (t0 === "update_pool") {
    const vals = Array.isArray(ev.value) ? ev.value : [];
    const takeRate = vals[0] != null ? `${(toNum(vals[0]) / 10_000_000 * 100).toFixed(1)}% backstop take` : "Pool parameters updated";
    return {
      kind: "config",
      id: `cfg:pool:${ev.id}`,
      time: ev.time,
      protocol: "blend",
      pool: meta.pool,
      poolName: meta.poolName,
      change: "pool_params",
      summary: `${meta.poolName} pool configuration updated`,
      detail: takeRate,
      tx: ev.tx,
    };
  }

  return null;
}

export type LendSnapshotItem = {
  protocol: "blend" | "xoxno";
  pool: string;
  poolName: string;
  code: string;
  supplyApy: number | null;
  borrowApy: number | null;
  utilPct: number | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  ltvPct: number | null;
  poolStatus: number | null;
};

export type LendBaseline = { at: number; items: Record<string, LendSnapshotItem> };

export function lendSnapshotKey(r: Pick<LendSnapshotItem, "protocol" | "pool" | "code">): string {
  return `${r.protocol}:${r.pool}:${r.code.toUpperCase()}`;
}

/** Detect rate & utilization jumps vs previous baseline, plus active high-utilization reserves and config diffs. */
export function detectRateAndConfigShifts(
  current: LendSnapshotItem[],
  prev: LendBaseline | null,
  now: number,
): { rateShifts: RateShiftFeedEvent[]; configDiffs: ConfigFeedEvent[] } {
  const rateShifts: RateShiftFeedEvent[] = [];
  const configDiffs: ConfigFeedEvent[] = [];
  const seenPools = new Set<string>();

  for (const r of current) {
    if ((r.suppliedUsd ?? 0) < 10_000) continue;
    const k = lendSnapshotKey(r);
    const old = prev?.items[k];

    if (old) {
      const bDelta = r.borrowApy != null && old.borrowApy != null ? r.borrowApy - old.borrowApy : 0;
      const sDelta = r.supplyApy != null && old.supplyApy != null ? r.supplyApy - old.supplyApy : 0;
      const uDelta = r.utilPct != null && old.utilPct != null ? r.utilPct - old.utilPct : 0;

      if (Math.abs(bDelta) >= 1.5 && r.borrowApy != null) {
        rateShifts.push({
          kind: "rate_shift",
          id: `rate:bor:${k}`,
          time: now,
          protocol: r.protocol,
          pool: r.pool,
          poolName: r.poolName,
          code: r.code,
          metric: "borrow_apr",
          prevRate: old.borrowApy,
          nextRate: r.borrowApy,
          supplyApy: r.supplyApy,
          borrowApy: r.borrowApy,
          utilPct: r.utilPct,
          suppliedUsd: r.suppliedUsd,
        });
      } else if (Math.abs(sDelta) >= 1.2 && r.supplyApy != null) {
        rateShifts.push({
          kind: "rate_shift",
          id: `rate:sup:${k}`,
          time: now,
          protocol: r.protocol,
          pool: r.pool,
          poolName: r.poolName,
          code: r.code,
          metric: "supply_apy",
          prevRate: old.supplyApy,
          nextRate: r.supplyApy,
          supplyApy: r.supplyApy,
          borrowApy: r.borrowApy,
          utilPct: r.utilPct,
          suppliedUsd: r.suppliedUsd,
        });
      } else if (Math.abs(uDelta) >= 5 && r.utilPct != null) {
        rateShifts.push({
          kind: "rate_shift",
          id: `rate:util:${k}`,
          time: now,
          protocol: r.protocol,
          pool: r.pool,
          poolName: r.poolName,
          code: r.code,
          metric: "utilization",
          prevRate: old.utilPct,
          nextRate: r.utilPct,
          supplyApy: r.supplyApy,
          borrowApy: r.borrowApy,
          utilPct: r.utilPct,
          suppliedUsd: r.suppliedUsd,
        });
      }

      if (r.protocol === "blend" && old.poolStatus != null && r.poolStatus != null && old.poolStatus !== r.poolStatus && !seenPools.has(r.pool)) {
        seenPools.add(r.pool);
        configDiffs.push({
          kind: "config",
          id: `cfg:stat:${r.pool}`,
          time: now,
          protocol: "blend",
          pool: r.pool,
          poolName: r.poolName,
          change: "status",
          summary: `${r.poolName} moved from ${poolStatusText(old.poolStatus)} to ${poolStatusText(r.poolStatus)}`,
          detail: "Detected from live pool metadata",
        });
      }

      if (r.protocol === "blend" && old.ltvPct != null && r.ltvPct != null && Math.abs(r.ltvPct - old.ltvPct) >= 1) {
        configDiffs.push({
          kind: "config",
          id: `cfg:ltv:${k}`,
          time: now,
          protocol: "blend",
          pool: r.pool,
          poolName: r.poolName,
          change: "collateral_factor",
          code: r.code,
          summary: `${r.code} collateral factor ${old.ltvPct.toFixed(0)}% → ${r.ltvPct.toFixed(0)}% in ${r.poolName}`,
          detail: "Pool collateral parameter changed",
        });
      }
    }

    // Surface sustained high utilization / elevated borrow APR even on cold start without an older baseline.
    const alreadyEmitted = rateShifts.some((e) => e.pool === r.pool && e.code === r.code);
    if (!alreadyEmitted && r.utilPct != null && r.utilPct >= 85 && (r.suppliedUsd ?? 0) >= 25_000) {
      rateShifts.push({
        kind: "rate_shift",
        id: `rate:high:${k}`,
        time: now - 5 * 60_000,
        protocol: r.protocol,
        pool: r.pool,
        poolName: r.poolName,
        code: r.code,
        metric: "utilization",
        prevRate: null,
        nextRate: r.utilPct,
        supplyApy: r.supplyApy,
        borrowApy: r.borrowApy,
        utilPct: r.utilPct,
        suppliedUsd: r.suppliedUsd,
      });
    }

    if (r.protocol === "blend" && r.poolStatus != null && r.poolStatus >= 2 && r.poolStatus <= 5 && !seenPools.has(r.pool) && (r.suppliedUsd ?? 0) >= 25_000) {
      seenPools.add(r.pool);
      configDiffs.push({
        kind: "config",
        id: `cfg:state:${r.pool}`,
        time: now - 15 * 60_000,
        protocol: "blend",
        pool: r.pool,
        poolName: r.poolName,
        change: "status",
        summary: `${r.poolName} is ${poolStatusText(r.poolStatus).toLowerCase()}`,
        detail: r.poolStatus <= 3 ? "New borrows paused; withdrawals & repayments remain open" : "Pool frozen by admin",
      });
    }
  }

  return {
    rateShifts: rateShifts.slice(0, 10),
    configDiffs: configDiffs.slice(0, 6),
  };
}

/** Detect USD stablecoin peg drifts (>=0.5%) and Blend oracle vs market spot deviations (>=2.5%). */
export function detectDepegs(
  assets: MarketAsset[],
  blendAssets: PoolAsset[],
  now: number,
): DepegFeedEvent[] {
  const out: DepegFeedEvent[] = [];
  const spotByCode = new Map<string, number>();

  for (const a of assets) {
    if (a.price == null || a.price <= 0) continue;
    const code = a.code.toUpperCase();
    if (!spotByCode.has(code)) spotByCode.set(code, a.price);
    if (!USD_STABLE_CODES.has(code)) continue;
    if ((a.marketCap ?? 0) < 50_000) continue;
    const devPct = (a.price - 1) * 100;
    if (Math.abs(devPct) >= 0.5) {
      out.push({
        kind: "depeg",
        id: `depeg:peg:${a.id}`,
        time: now,
        mode: "stable_peg",
        code,
        price: a.price,
        refPrice: 1,
        devPct,
        venue: "Stellar DEX",
      });
    }
  }

  const seenOracle = new Set<string>();
  for (const r of blendAssets) {
    if ((r.suppliedUsd ?? 0) < 25_000 || r.priceUsd == null || r.priceUsd <= 0) continue;
    const code = r.code.toUpperCase();
    const spot = spotByCode.get(code);
    if (!spot || !(spot > 0)) continue;
    const devPct = ((r.priceUsd - spot) / spot) * 100;
    if (Math.abs(devPct) >= 2.5 && !seenOracle.has(`${r.pool}:${code}`)) {
      seenOracle.add(`${r.pool}:${code}`);
      out.push({
        kind: "depeg",
        id: `depeg:oracle:${r.pool}:${code}`,
        time: now,
        mode: "oracle_gap",
        code,
        price: r.priceUsd,
        refPrice: spot,
        devPct,
        venue: r.poolName,
        pool: r.pool,
      });
    }
  }

  return out.slice(0, 8);
}

export type RawStellarIndexEvent = {
  id?: string | number;
  topic_0?: unknown;
  topics?: unknown;
  data?: unknown;
  tx_hash?: string;
  transaction_hash?: string;
  ledger_closed_at?: string;
  created_at?: string;
};

/** Parse Stellar Index events for a yield vault into deposit / withdraw feed events. */
export function parseVaultEvents(
  events: RawStellarIndexEvent[],
  vault: {
    protocol: string;
    address: string;
    name: string;
    assetCode: string;
    assetDecimals: number;
    tvlUsd: number;
    sharePrice?: number | null;
  },
  priceUsd: number | null,
): VaultFeedEvent[] {
  const out: VaultFeedEvent[] = [];
  for (const ev of events) {
    const t0 = String(ev.topic_0 ?? "");
    const action: "deposit" | "withdraw" | null =
      t0 === "deposit" || t0 === "DEPOSIT"
        ? "deposit"
        : t0 === "withdraw" || t0 === "WITHDRAW"
          ? "withdraw"
          : null;
    if (!action) continue;

    const topics = Array.isArray(ev.topics) ? ev.topics : [];
    const dataStr = String(ev.data ?? "");
    const ownerFromData = dataStr.match(/\bowner:\s*([GC][A-Z2-7]{55})\b/)?.[1];
    const ownerFromTopics = [...topics].reverse().find((x): x is string => typeof x === "string" && G_ADDR.test(x));
    const account = ownerFromData ?? ownerFromTopics ?? null;
    if (!account) continue;

    const assetsMatch = dataStr.match(/\bassets:\s*(\d+)/) ?? dataStr.match(/\bamount:\s*(\d+)/) ?? dataStr.match(/\bamounts:\s*\[(\d+)/);
    const sharesMatch = dataStr.match(/\bshares:\s*(\d+)/);
    let amount: number | null = null;
    if (assetsMatch) {
      amount = Number(assetsMatch[1]) / 10 ** vault.assetDecimals;
    } else if (sharesMatch) {
      const shares = Number(sharesMatch[1]) / 10 ** vault.assetDecimals;
      amount = shares * (vault.sharePrice && vault.sharePrice > 0 ? vault.sharePrice : 1);
    }
    if (amount == null || !Number.isFinite(amount) || amount <= 0) continue;

    const px = priceUsd ?? (USD_STABLE_CODES.has(vault.assetCode.toUpperCase()) ? 1 : null);
    const usd = px != null ? amount * px : null;
    if (usd != null && usd < 50) continue;

    const timeStr = ev.ledger_closed_at ?? ev.created_at ?? "";
    const parsedTime = timeStr ? Date.parse(timeStr) : NaN;
    if (!Number.isFinite(parsedTime)) continue;

    const tvlSharePct = vault.tvlUsd > 0 && usd != null ? (usd / vault.tvlUsd) * 100 : null;
    const large = (usd ?? 0) >= 5_000 || (tvlSharePct ?? 0) >= 2;
    const tx = ev.tx_hash ?? ev.transaction_hash ?? null;

    out.push({
      kind: "vault",
      id: `vault:${vault.address}:${String(ev.id ?? tx ?? parsedTime)}`,
      time: parsedTime,
      action,
      protocol: vault.protocol,
      vault: vault.address,
      vaultName: vault.name,
      code: vault.assetCode,
      account,
      amount,
      usd,
      vaultTvlUsd: vault.tvlUsd,
      tvlSharePct,
      sharePrice: vault.sharePrice ?? null,
      large,
      tx,
    });
  }
  return out;
}

export type VaultSnapshotItem = { protocol: string; address: string; name: string; assetCode: string; sharePrice: number | null; tvlUsd: number };
export type VaultBaseline = { at: number; items: Record<string, VaultSnapshotItem> };

/** Detect vault share price & TVL jumps against cached baseline. */
export function detectVaultShifts(
  rows: VaultSnapshotItem[],
  prev: VaultBaseline | null,
  now: number,
): VaultFeedEvent[] {
  if (!prev) return [];
  const out: VaultFeedEvent[] = [];
  for (const r of rows) {
    const old = prev.items[r.address];
    if (!old) continue;

    if (r.sharePrice != null && old.sharePrice != null && old.sharePrice > 0) {
      const spDeltaPct = ((r.sharePrice - old.sharePrice) / old.sharePrice) * 100;
      if (Math.abs(spDeltaPct) >= 0.5) {
        out.push({
          kind: "vault",
          id: `vault:sp:${r.address}`,
          time: now,
          action: "share_price",
          protocol: r.protocol,
          vault: r.address,
          vaultName: r.name,
          code: r.assetCode,
          account: null,
          amount: null,
          usd: null,
          vaultTvlUsd: r.tvlUsd,
          tvlSharePct: null,
          sharePrice: r.sharePrice,
          prevSharePrice: old.sharePrice,
          deltaPct: spDeltaPct,
          large: true,
          tx: null,
        });
      }
    }

    if (old.tvlUsd > 0 && Math.abs(r.tvlUsd - old.tvlUsd) >= 10_000) {
      const tvlDeltaPct = ((r.tvlUsd - old.tvlUsd) / old.tvlUsd) * 100;
      if (Math.abs(tvlDeltaPct) >= 10) {
        out.push({
          kind: "vault",
          id: `vault:tvl:${r.address}`,
          time: now,
          action: "tvl_shift",
          protocol: r.protocol,
          vault: r.address,
          vaultName: r.name,
          code: r.assetCode,
          account: null,
          amount: null,
          usd: r.tvlUsd - old.tvlUsd,
          vaultTvlUsd: r.tvlUsd,
          tvlSharePct: Math.abs(tvlDeltaPct),
          sharePrice: r.sharePrice ?? null,
          deltaPct: tvlDeltaPct,
          large: true,
          tx: null,
        });
      }
    }
  }
  return out;
}

/** Honest pool/market at-risk exposure signals from live Blend reserves & Zenex OI skew. */
export function detectAtRiskExposure(
  blendRows: PoolRow[],
  blendAssets: PoolAsset[],
  zenex: {
    market?: { id: string; symbol: string };
    openInterest?: { long: number; short: number; total?: number };
    netRate1h?: { long: { net: number }; short: { net: number } };
  } | null,
  now: number,
): AtRiskFeedEvent[] {
  const out: AtRiskFeedEvent[] = [];
  const byPool = new Map<string, PoolAsset[]>();
  for (const a of blendAssets) {
    if (a.protocol !== "blend") continue;
    byPool.set(a.pool, [...(byPool.get(a.pool) ?? []), a]);
  }

  for (const [poolId, reserves] of byPool) {
    const row = blendRows.find((r) => r.pool === poolId);
    const poolName = reserves[0]?.poolName ?? row?.poolName ?? `Pool ${poolId.slice(0, 6)}`;
    const totalSup = row?.poolSupplied ?? reserves.reduce((s, r) => s + (r.suppliedUsd ?? 0), 0);
    const totalBor = row?.poolBorrowed ?? reserves.reduce((s, r) => s + (r.borrowedUsd ?? 0), 0);
    if (!(totalBor >= 50_000) || !(totalSup > 0)) continue;

    const utilPct = (totalBor / totalSup) * 100;
    const volatileColl = reserves.filter(
      (r) => r.canCollateral && !USD_STABLE_CODES.has(r.code.toUpperCase()) && VOLATILE_CODES.has(r.code.toUpperCase()) && (r.suppliedUsd ?? 0) >= 25_000,
    );
    const volUsd = volatileColl.reduce((s, r) => s + (r.suppliedUsd ?? 0), 0);
    if (!(volUsd >= 50_000) || utilPct < 55) continue;

    const topVol = [...volatileColl].sort((a, b) => (b.suppliedUsd ?? 0) - (a.suppliedUsd ?? 0))[0];
    const weightedLtv =
      volatileColl.reduce((s, r) => s + (r.suppliedUsd ?? 0) * ((r.ltvPct ?? 0) / 100), 0) / volUsd;
    const maxBorrowCapacity = volUsd * weightedLtv;
    const cushionPct = maxBorrowCapacity > totalBor && maxBorrowCapacity > 0 ? (1 - totalBor / maxBorrowCapacity) * 100 : null;

    out.push({
      kind: "at_risk",
      id: `risk:blend:${poolId}`,
      time: now - 10 * 60_000,
      venue: "blend",
      pool: poolId,
      poolName,
      collateralCode: topVol.code,
      borrowedUsd: totalBor,
      collateralUsd: volUsd,
      utilPct,
      ltvPct: weightedLtv * 100,
      cushionPct,
      summary: `$${(totalBor / 1000).toFixed(0)}K borrowed vs $${(volUsd / 1000).toFixed(0)}K ${topVol.code}/volatile collateral in ${poolName}`,
      detail: `${utilPct.toFixed(0)}% pool util · max LTV ${(weightedLtv * 100).toFixed(0)}%${cushionPct != null ? ` · ~${cushionPct.toFixed(0)}% aggregate buffer` : ""}`,
    });
  }

  if (zenex?.openInterest) {
    const longOi = zenex.openInterest.long ?? 0;
    const shortOi = zenex.openInterest.short ?? 0;
    const total = longOi + shortOi;
    if (total >= 10_000) {
      const longShare = (longOi / total) * 100;
      const domPct = Math.max(longShare, 100 - longShare);
      if (domPct >= 65) {
        const heavyLong = longShare >= 50;
        const rate1h = heavyLong ? zenex.netRate1h?.long.net : zenex.netRate1h?.short.net;
        out.push({
          kind: "at_risk",
          id: `risk:zenex:${zenex.market?.id ?? "xlm-usd"}`,
          time: now - 8 * 60_000,
          venue: "zenex",
          pool: zenex.market?.id ?? "xlm-usd",
          poolName: zenex.market?.symbol ?? "XLM/USD",
          collateralCode: (zenex.market?.symbol ?? "XLM/USD").split("/")[0],
          borrowedUsd: Math.max(longOi, shortOi),
          collateralUsd: total,
          utilPct: domPct,
          ltvPct: null,
          cushionPct: null,
          summary: `${domPct.toFixed(0)}% OI skewed ${heavyLong ? "Long" : "Short"} on Zenex ${zenex.market?.symbol ?? "XLM/USD"}`,
          detail: `Long $${Math.round(longOi).toLocaleString()} vs Short $${Math.round(shortOi).toLocaleString()}${rate1h != null ? ` · ${rate1h >= 0 ? "+" : ""}${rate1h.toFixed(4)}%/h` : ""}`,
        });
      }
    }
  }

  return out.slice(0, 5);
}

/** Normalize raw Zenex trades API rows into typed feed events (mapping open/close/liquidation). */
export function normalizeZenexTrades(
  trades: {
    id: string;
    market?: string;
    side: string;
    kind: string;
    price: number;
    notional: number;
    margin?: number | null;
    pnl?: number | null;
    account?: string | null;
    at: string;
    tx: string;
  }[],
  txAccounts: Map<string, string>,
): PerpsFeedEvent[] {
  const out: PerpsFeedEvent[] = [];
  for (const t of trades) {
    const time = Date.parse(t.at);
    if (!Number.isFinite(time) || !(t.notional > 0) || !(t.price > 0)) continue;
    const k = t.kind.toLowerCase();
    const action: PerpsFeedEvent["action"] = k.includes("liq")
      ? "liquidated"
      : k.includes("dec") || k.includes("close") || k.includes("tp") || k.includes("sl")
        ? "close"
        : "open";
    const market = t.market ?? "XLM/USD";
    const account = t.account && G_ADDR.test(t.account) ? t.account : txAccounts.get(t.tx) ?? null;
    out.push({
      kind: "perps",
      id: `perps:${t.id}`,
      time,
      market,
      code: market.split("/")[0] || "XLM",
      side: t.side === "short" ? "short" : "long",
      action,
      notional: t.notional,
      price: t.price,
      margin: t.margin ?? null,
      pnl: t.pnl ?? null,
      account,
      tx: t.tx,
    });
  }
  return out;
}

async function fetchBlendRpcFeedEvents(
  poolIds: string[],
  metaByPool: Map<string, BlendPoolMeta>,
): Promise<ServerFeedEvent[]> {
  if (!poolIds.length) return [];
  const sdk = await import("@stellar/stellar-sdk");
  const native = (v: import("@stellar/stellar-sdk").xdr.ScVal): unknown => {
    try {
      return sdk.scValToNative(v);
    } catch {
      return null;
    }
  };
  const sym = (s: string) => sdk.xdr.ScVal.scvSymbol(s).toXDR("base64");
  // Append Soroban RPC "**" tail wildcard: Blend events always emit 2+ topics (event name + args/user),
  // whereas a 1-element topic tuple matches only 1-topic events.
  const rareTopics = [
    [sym("new_auction"), "**"],
    [sym("fill_auction"), "**"],
    [sym("new_liquidation_auction"), "**"],
    [sym("set_status"), "**"],
    [sym("update_pool"), "**"],
    [sym("queue_set_reserve"), "**"],
    [sym("set_reserve"), "**"],
  ];

  type RpcEv = Awaited<ReturnType<import("@stellar/stellar-sdk").rpc.Server["getEvents"]>>["events"][number];
  const rawEvents: RpcEv[] = await withRpc(async (server) => {
    const latest = (await server.getLatestLedger()).sequence;
    const rarePromise = (async () => {
      try {
        const res = await server.getEvents({
          startLedger: Math.max(1, latest - 17_280),
          filters: [{ type: "contract", contractIds: poolIds, topics: rareTopics }],
          limit: 100,
        });
        return res.events;
      } catch {
        return [] as RpcEv[];
      }
    })();

    const recentPromise = (async () => {
      for (const lookback of [720, 3_600]) {
        try {
          const all: RpcEv[] = [];
          let cursor: string | undefined;
          for (let page = 0; page < 4; page++) {
            const res = cursor
              ? await server.getEvents({ cursor, filters: [{ type: "contract", contractIds: poolIds }], limit: 200 })
              : await server.getEvents({
                  startLedger: Math.max(1, latest - lookback),
                  filters: [{ type: "contract", contractIds: poolIds }],
                  limit: 200,
                });
            all.push(...res.events);
            if (!res.cursor || res.cursor === cursor || res.events.length < 200) break;
            cursor = res.cursor;
          }
          if (all.length >= 6 || lookback === 3_600) return all.slice(-160);
        } catch {
          /* widen or return empty */
        }
      }
      return [] as RpcEv[];
    })();

    const [rare, recent] = await Promise.all([rarePromise, recentPromise]);
    const dedup = new Map<string, RpcEv>();
    for (const ev of [...rare, ...recent]) dedup.set(ev.id, ev);
    return [...dedup.values()];
  });

  const contractIdOf = (c: unknown): string => {
    if (typeof c === "string") return c;
    if (c && typeof (c as { contractId?: () => string }).contractId === "function") {
      return (c as { contractId: () => string }).contractId();
    }
    return String(c ?? "");
  };

  const out: ServerFeedEvent[] = [];
  for (const ev of rawEvents) {
    const pool = contractIdOf(ev.contractId);
    const meta = metaByPool.get(pool);
    if (!meta) continue;
    const time = ev.ledgerClosedAt ? Date.parse(ev.ledgerClosedAt) : NaN;
    if (!Number.isFinite(time)) continue;
    const decoded = decodeBlendNativeEvent(
      {
        id: ev.id,
        pool,
        ledger: ev.ledger,
        time,
        tx: ev.txHash ?? "",
        topics: ev.topic.map(native),
        value: native(ev.value),
      },
      meta,
    );
    if (decoded) out.push(decoded);
  }
  return out;
}

async function fetchZenexTxAccounts(tradingContract: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!tradingContract) return out;
  try {
    const d = await stellarIndex(`/contracts/${tradingContract}?limit=40`);
    const events = Array.isArray(d.events) ? d.events : [];
    for (const raw of events) {
      const e = raw as { tx_hash?: string; transaction_hash?: string; topics?: unknown; data?: unknown };
      const tx = e.tx_hash ?? e.transaction_hash;
      if (!tx || out.has(tx)) continue;
      const topics = Array.isArray(e.topics) ? e.topics : [];
      const fromTopic = topics.find((x): x is string => typeof x === "string" && G_ADDR.test(x));
      const fromData = String(e.data ?? "").match(/\b(G[A-Z2-7]{55})\b/)?.[1];
      const acct = fromTopic ?? fromData;
      if (acct) out.set(tx, acct);
    }
  } catch {
    /* optional enrichment */
  }
  return out;
}

async function loadProfileLabels(addresses: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(addresses.filter((a) => G_ADDR.test(a)))].slice(0, 60);
  if (!unique.length) return out;
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ address: string; username: string | null }>(
      `SELECT address, username FROM profiles WHERE address IN (${inList(unique.length, 1)})`,
      unique,
    );
    for (const r of rows) {
      if (r.username) out.set(r.address, r.username);
    }
  } catch {
    /* DB optional locally or in isolated tests */
  }
  return out;
}

async function detectPriceSpikes(assets: MarketAsset[], now: number): Promise<SpikeFeedEvent[]> {
  const prevEntry = await cacheGetEntry<{ at: number; prices: Record<string, number> }>("feed:px-baseline:v1").catch(() => null);
  const prev = prevEntry?.value ?? null;
  const currentPrices: Record<string, number> = {};
  const spikes: SpikeFeedEvent[] = [];

  for (const a of assets) {
    if (a.price == null || a.price <= 0 || (a.marketCap ?? 0) < 250_000) continue;
    currentPrices[a.id] = a.price;
    const oldPx = prev?.prices[a.id];
    if (oldPx && oldPx > 0 && prev) {
      const changePct = ((a.price - oldPx) / oldPx) * 100;
      const windowMin = Math.max(1, Math.round((now - prev.at) / 60_000));
      if (Math.abs(changePct) >= 3 && windowMin <= 90) {
        spikes.push({
          kind: "spike",
          id: `spike:${a.id}:${Math.floor(now / (15 * 60_000))}`,
          time: now,
          code: a.code,
          issuer: a.issuer,
          contract: a.contract,
          icon: a.icon,
          price: a.price,
          changePct,
          windowMin,
          marketCap: a.marketCap,
        });
      }
    }
  }

  if (!prev || now - prev.at >= BASELINE_TTL_MS) {
    await cacheSet("feed:px-baseline:v1", { at: now, prices: currentPrices }, BASELINE_TTL_MS, BASELINE_RETAIN_MS).catch(() => {});
  }
  return spikes.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 6);
}

async function buildLiveFeed(): Promise<{ updatedAt: number; events: ServerFeedEvent[]; prices: Record<string, number> }> {
  const now = Date.now();
  const [blendRes, lendRes, marketRes, vaultsRes, zenexTradesRes, zenexCfgRes, zenexMktRes] = await Promise.allSettled([
    getPoolData("blend"),
    getLendMarkets(),
    getMarketAssets(),
    getVaults(),
    zenexTrades(undefined, 30),
    zenexConfig(),
    zenexMarket(),
  ]);

  const blendData = blendRes.status === "fulfilled" ? blendRes.value : null;
  const lendGroups: LendGroup[] =
    lendRes.status === "fulfilled" && lendRes.value.status === 200 && lendRes.value.body.ok && "groups" in lendRes.value.body
      ? ((lendRes.value.body.groups as LendGroup[]) ?? [])
      : [];
  const marketAssets: MarketAsset[] =
    marketRes.status === "fulfilled" && marketRes.value.status === 200 && marketRes.value.body.ok && "assets" in marketRes.value.body
      ? marketRes.value.body.assets
      : [];
  const vaultRows = vaultsRes.status === "fulfilled" ? vaultsRes.value.rows : [];
  const zTrades =
    zenexTradesRes.status === "fulfilled" && zenexTradesRes.value.body.ok && "trades" in zenexTradesRes.value.body && zenexTradesRes.value.body.trades
      ? zenexTradesRes.value.body.trades
      : [];
  const zCfg = zenexCfgRes.status === "fulfilled" ? zenexCfgRes.value : null;
  const zMkt =
    zenexMktRes.status === "fulfilled" && zenexMktRes.value.body.ok && "openInterest" in zenexMktRes.value.body
      ? zenexMktRes.value.body
      : null;

  const metaByPool = new Map<string, BlendPoolMeta>();
  if (blendData) {
    const tvlByPool = new Map<string, number | null>();
    const nameByPool = new Map<string, string>();
    for (const r of blendData.rows) {
      if (r.poolSupplied != null) tvlByPool.set(r.pool, Math.max(tvlByPool.get(r.pool) ?? 0, r.poolSupplied));
      if (!nameByPool.has(r.pool)) nameByPool.set(r.pool, r.poolName);
    }
    for (const a of blendData.assets) {
      if (a.protocol !== "blend" || !a.asset) continue;
      let m = metaByPool.get(a.pool);
      if (!m) {
        m = { pool: a.pool, poolName: a.poolName || nameByPool.get(a.pool) || `Pool ${a.pool.slice(0, 6)}`, tvlUsd: tvlByPool.get(a.pool) ?? null, reserves: new Map() };
        metaByPool.set(a.pool, m);
      }
      m.reserves.set(a.asset, {
        code: a.code,
        decimals: a.decimals ?? 7,
        priceUsd: a.priceUsd ?? null,
        supplyApy: a.supplyApy ?? null,
        borrowApy: a.borrowApy ?? null,
        utilPct: a.borFillPct ?? null,
      });
    }
  }

  // Top 5 Blend V2 pools by TVL (respects Soroban RPC's 5-contractId filter cap).
  const top5BlendPools = [...metaByPool.values()]
    .sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))
    .slice(0, 5)
    .map((m) => m.pool);

  // Price map for vault events.
  const priceByCode = new Map<string, number>([["USDC", 1]]);
  for (const a of marketAssets) {
    if (a.price != null && a.price > 0 && !priceByCode.has(a.code.toUpperCase())) priceByCode.set(a.code.toUpperCase(), a.price);
  }

  // Parallel RPC + Stellar Index enrichments with tight failures contained.
  const topVaults = [...vaultRows].filter((v) => v.tvlUsd >= 1_000).sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, 4);
  const needZenexAddrs = zTrades.some((t) => !t.account) && !!zCfg?.markets[0]?.trading;

  const [rpcEventsRes, vaultEvListsRes, zenexAcctRes, spikesRes] = await Promise.allSettled([
    fetchBlendRpcFeedEvents(top5BlendPools, metaByPool),
    Promise.all(
      topVaults.map(async (v) => {
        const d = await stellarIndex(`/contracts/${v.address}?limit=20`).catch(() => null);
        const evs = Array.isArray(d?.events) ? (d.events as RawStellarIndexEvent[]) : [];
        const px = priceByCode.get(v.assetCode.toUpperCase()) ?? v.legs?.[0]?.priceUsd ?? null;
        return parseVaultEvents(evs, v, px);
      }),
    ),
    needZenexAddrs ? fetchZenexTxAccounts(zCfg!.markets[0].trading) : Promise.resolve(new Map<string, string>()),
    detectPriceSpikes(marketAssets, now),
  ]);

  const events: ServerFeedEvent[] = [];
  if (rpcEventsRes.status === "fulfilled") events.push(...rpcEventsRes.value);
  if (vaultEvListsRes.status === "fulfilled") {
    for (const list of vaultEvListsRes.value) events.push(...list);
  }

  const zenexTxAccts = zenexAcctRes.status === "fulfilled" ? zenexAcctRes.value : new Map<string, string>();
  events.push(...normalizeZenexTrades(zTrades, zenexTxAccts));
  if (spikesRes.status === "fulfilled") events.push(...spikesRes.value);

  // Compare live Blend & XOXNO lending reserves against cached baseline for rate & utilization shifts.
  const lendSnapshot: LendSnapshotItem[] = [];
  if (blendData) {
    for (const a of blendData.assets) {
      if (a.protocol !== "blend") continue;
      lendSnapshot.push({
        protocol: "blend",
        pool: a.pool,
        poolName: a.poolName,
        code: a.code,
        supplyApy: a.supplyApy ?? null,
        borrowApy: a.borrowApy ?? null,
        utilPct: a.borFillPct ?? null,
        suppliedUsd: a.suppliedUsd ?? null,
        borrowedUsd: a.borrowedUsd ?? null,
        ltvPct: a.ltvPct ?? null,
        poolStatus: a.poolStatus ?? null,
      });
    }
  }
  for (const g of lendGroups) {
    if (g.protocol !== "xoxno") continue;
    for (const a of g.assets) {
      lendSnapshot.push({
        protocol: "xoxno",
        pool: g.id,
        poolName: g.name,
        code: a.code,
        supplyApy: a.supplyApy ?? null,
        borrowApy: null,
        utilPct: a.utilPct ?? null,
        suppliedUsd: a.suppliedUsd ?? null,
        borrowedUsd: a.borrowedUsd ?? null,
        ltvPct: null,
        poolStatus: null,
      });
    }
  }
  const prevLendEntry = await cacheGetEntry<LendBaseline>("feed:lend-baseline:v1").catch(() => null);
  const { rateShifts, configDiffs } = detectRateAndConfigShifts(lendSnapshot, prevLendEntry?.value ?? null, now);
  events.push(...rateShifts, ...configDiffs);
  if (lendSnapshot.length > 0 && (!prevLendEntry?.value || now - prevLendEntry.value.at >= BASELINE_TTL_MS)) {
    const nextMap = Object.fromEntries(lendSnapshot.map((s) => [lendSnapshotKey(s), s]));
    await cacheSet("feed:lend-baseline:v1", { at: now, items: nextMap }, BASELINE_TTL_MS, BASELINE_RETAIN_MS).catch(() => {});
  }

  // Vault share-price & TVL shifts against cached baseline.
  const vaultSnapItems: VaultSnapshotItem[] = vaultRows.map((v) => ({
    protocol: v.protocol,
    address: v.address,
    name: v.name,
    assetCode: v.assetCode,
    sharePrice: v.sharePrice ?? null,
    tvlUsd: v.tvlUsd,
  }));
  const prevVaultEntry = await cacheGetEntry<VaultBaseline>("feed:vault-baseline:v1").catch(() => null);
  events.push(...detectVaultShifts(vaultSnapItems, prevVaultEntry?.value ?? null, now));
  if (vaultSnapItems.length > 0 && (!prevVaultEntry?.value || now - prevVaultEntry.value.at >= VAULT_BASELINE_TTL_MS)) {
    const nextMap = Object.fromEntries(vaultSnapItems.map((s) => [s.address, s]));
    await cacheSet("feed:vault-baseline:v1", { at: now, items: nextMap }, VAULT_BASELINE_TTL_MS, BASELINE_RETAIN_MS).catch(() => {});
  }

  // Depeg / oracle deviations + honest Blend/Zenex at-risk exposure.
  events.push(...detectDepegs(marketAssets, blendData?.assets ?? [], now));
  events.push(...detectAtRiskExposure(blendData?.rows ?? [], blendData?.assets ?? [], zMkt, now));

  // Deduplicate by ID & keep newest first.
  const dedup = new Map<string, ServerFeedEvent>();
  for (const ev of events) {
    if (!dedup.has(ev.id)) dedup.set(ev.id, ev);
  }
  const finalEvents = [...dedup.values()].sort((a, b) => b.time - a.time).slice(0, 140);

  // Batch enrich wallet handles from Seidar profiles table.
  const addrs: string[] = [];
  for (const ev of finalEvents) {
    if ("account" in ev && ev.account) addrs.push(ev.account);
    if (ev.kind === "liquidation") {
      addrs.push(ev.borrower);
      if (ev.filler) addrs.push(ev.filler);
    }
  }
  const labels = await loadProfileLabels(addrs);
  for (const ev of finalEvents) {
    if ("account" in ev && ev.account && labels.has(ev.account)) {
      (ev as { accountLabel?: string | null }).accountLabel = labels.get(ev.account) ?? null;
    }
    if (ev.kind === "liquidation") {
      if (labels.has(ev.borrower)) ev.borrowerLabel = labels.get(ev.borrower) ?? null;
      if (ev.filler && labels.has(ev.filler)) ev.fillerLabel = labels.get(ev.filler) ?? null;
    }
  }

  const prices: Record<string, number> = {};
  for (const a of marketAssets) {
    const code = a.code.toUpperCase();
    if (a.price != null && Number.isFinite(a.price) && a.price > 0 && !(code in prices)) {
      prices[code] = a.price;
    }
  }

  return { updatedAt: now, events: finalEvents, prices };
}

function fmtFollowedAmt(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n.toPrecision(3);
}

function followedHref(wallet: string, protocol: string | null): string {
  if (protocol) {
    if (/blend|xoxno/i.test(protocol)) return "/earn/lending&borrow";
    if (/vault|defindex|upshift|sentora/i.test(protocol)) return "/earn/vaults";
    if (/aquarius|soroswap|phoenix/i.test(protocol)) return "/earn/liquidity";
    if (/zenex/i.test(protocol)) return "/trade-swap/perps";
  }
  return `/portfolio/${wallet}`;
}

/**
 * Convert raw Horizon/Soroban account activity for a followed wallet into clean, high-signal
 * `followed_move` feed events, stripping ordinary DEX swap noise and micro-dust transactions.
 */
export function normalizeFollowedActivity(
  wallet: string,
  rows: ActivityItem[],
  prices: Record<string, number> = {},
): FollowedMoveFeedEvent[] {
  const out: FollowedMoveFeedEvent[] = [];
  for (const row of rows) {
    if (!row || !row.ok) continue;
    // Skip ordinary DEX swap spam completely; keep positions, transfers, and protocol claims/moves.
    if (row.kind === "swap") continue;
    const time = Date.parse(row.at);
    if (!Number.isFinite(time)) continue;

    const actLower = (row.action || "").toLowerCase();
    if (actLower.includes("trust") && row.legs.length === 0) continue;
    if (row.kind === "other" && !row.protocol && row.legs.length === 0) continue;

    const valued = row.legs.map((leg) => {
      const code = leg.code.toUpperCase();
      const px = prices[code] ?? (USD_STABLE_CODES.has(code) ? 1 : null);
      const usd = px != null && Number.isFinite(px) ? leg.amount * px : null;
      return { leg, code, usd };
    });

    const knownUsd = valued.filter((v) => v.usd != null).map((v) => v.usd as number);
    const maxUsd = knownUsd.length ? Math.max(...knownUsd) : null;

    // Suppress sub-$1 dust spam and empty fallback ops.
    if (maxUsd != null && maxUsd < 1) continue;
    if (maxUsd == null && valued.length > 0 && valued.every((v) => v.leg.amount < 0.001)) continue;

    const sorted = [...valued].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.leg.amount - a.leg.amount);
    const primary = sorted[0] ?? null;
    const legLabel = primary
      ? `${fmtFollowedAmt(primary.leg.amount)} ${primary.code}${primary.usd != null && primary.usd >= 1 ? ` ($${fmtFollowedAmt(primary.usd)})` : ""}`
      : row.action;

    const summary =
      row.kind === "transfer" && primary
        ? `${row.action} ${legLabel}${row.counterparty ? ` · ${row.counterparty.slice(0, 4)}…${row.counterparty.slice(-4)}` : ""}`
        : `${row.action} ${legLabel}${row.protocol ? ` · ${row.protocol}` : ""}`;

    out.push({
      kind: "followed_move",
      id: `followed:${wallet}:${row.id}`,
      time,
      wallet,
      action: row.action || "Activity",
      summary,
      protocol: row.protocol,
      tokenCode: primary ? primary.code : null,
      amountUsd: maxUsd != null ? Math.round(maxUsd * 100) / 100 : null,
      txHash: row.hash || null,
      href: followedHref(wallet, row.protocol),
    });
  }

  return out.sort((a, b) => b.time - a.time).slice(0, 20);
}

/** Public endpoint: GET /feed -> live DeFi events aggregated across Blend, XOXNO, Vaults, Zenex, Markets & followed wallets. */
export async function getLiveFeed(following?: string[]) {
  try {
    type LiveSnap = { updatedAt: number; events: ServerFeedEvent[]; prices: Record<string, number> };
    const cached = await cacheGetEntry<LiveSnap>("feed:live:v2").catch(() => null);
    let baseData: LiveSnap;
    if (cached?.value && Date.now() - cached.at < FEED_CACHE_MS && cached.value.events.length > 0) {
      baseData = cached.value;
    } else {
      const fresh = await buildLiveFeed();
      if (fresh.events.length > 0) {
        await cacheSet("feed:live:v2", fresh, FEED_CACHE_MS, FEED_CACHE_MS * 4).catch(() => {});
        baseData = fresh;
      } else if (cached?.value && cached.value.events.length > 0) {
        baseData = cached.value;
      } else {
        baseData = fresh;
      }
    }

    const want = [
      ...new Set(
        (following ?? [])
          .map((s) => s.trim())
          .filter((s) => G_ADDR.test(s)),
      ),
    ].slice(0, 8);

    let followedEvents: FollowedMoveFeedEvent[] = [];
    if (want.length > 0) {
      const perWallet = await Promise.all(
        want.map(async (addr) => {
          try {
            const act = await withCache(`feed:followed:v1:${addr}`, 45_000, async () => {
              const r = await getActivity(addr, "all");
              return r.body.ok ? (r.body.items ?? []) : [];
            });
            return normalizeFollowedActivity(addr, act.value ?? [], baseData.prices);
          } catch {
            return [] as FollowedMoveFeedEvent[];
          }
        }),
      );
      followedEvents = perWallet.flat();
      if (followedEvents.length > 0) {
        const walletLabels = await loadProfileLabels(want).catch(() => new Map<string, string | null>());
        for (const ev of followedEvents) {
          if (walletLabels.has(ev.wallet)) ev.walletLabel = walletLabels.get(ev.wallet) ?? null;
        }
      }
    }

    const topFollowed = followedEvents.sort((a, b) => b.time - a.time).slice(0, 40);
    const baseCap = Math.max(80, 160 - topFollowed.length);
    const dedup = new Map<string, ServerFeedEvent>();
    for (const ev of [...topFollowed, ...baseData.events.slice(0, baseCap)]) {
      if (!dedup.has(ev.id)) dedup.set(ev.id, ev);
    }
    const events = [...dedup.values()].sort((a, b) => b.time - a.time);

    return { status: 200, body: { ok: true, updatedAt: baseData.updatedAt, events } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200), events: [] } };
  }
}
