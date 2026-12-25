"use client";

import { useEffect, useMemo } from "react";
import { registerIcons } from "@/lib/tokens";
import { apiJson, apiJsonWarm } from "@/lib/api";
import { useShared, useSharedMany } from "@/lib/useShared";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";

// Lending markets across Blend (isolated pools, each with an admin status), XOXNO (hubs with
// spokes), and Precept (Templar isolated institutional pools), normalised to one row per (venue, pool/hub, asset).

export type RateModel =
  | {
      kind: "blend";
      targetUtil: number;
      maxUtil: number;
      rBase: number;
      rOne: number;
      rTwo: number;
      rThree: number;
      irMod: number;
      backstopRate: number;
    }
  | {
      kind: "xoxno";
      midUtil: number;
      optimalUtil: number;
      maxUtil: number;
      baseRate: number;
      maxRate: number;
      slope1: number;
      slope2: number;
      slope3: number;
      reserveFactor: number;
    };

type BlendAsset = {
  pool: string;
  poolName: string;
  code: string;
  asset?: string;
  decimals?: number;
  suppliedUsd?: number;
  borrowedUsd?: number;
  supplyApy: number | null;
  borrowApy: number | null;
  ltvPct?: number | null;
  canBorrow?: boolean;
  canCollateral?: boolean;
  poolStatus?: number | null;
  poolMinCollateralUsd?: number | null;
  lFactor?: number;
  priceUsd?: number | null;
  supplyBlnd?: number | null;
  borrowBlnd?: number | null;
  minPosition?: number | null;
  supplyCap?: number | null;
  oracle?: string | null;
  backstopRate?: number | null;
  rateModel?: RateModel | null;
};

export type XoxnoSpoke = {
  spokeId: number;
  spokeName: string;
  ltvBps: number;
  liquidationThresholdBps?: number;
  canSupply: boolean;
  canBorrow: boolean;
  canBeCollateral?: boolean;
  supplyCapacity?: { amount: string; usd: number };
  borrowCapacity?: { amount: string; usd: number };
};

export type XoxnoMarket = {
  sac: string;
  symbol: string;
  name?: string;
  decimals: number;
  hubId: number;
  hubName?: string;
  supplyApy?: number;
  borrowApy?: number;
  priceUsd?: number | null;
  totalDepositsUsd?: number | null;
  totalBorrowsUsd?: number | null;
  availableLiquidityUsd?: number | null;
  utilizationRate?: number | null;
  logoUrl?: string;
  oracle?: string | null;
  rateModel?: RateModel | null;
  spokes: XoxnoSpoke[];
};

type GroupAsset = { asset: string; code: string; suppliedUsd: number; borrowedUsd: number; availableUsd?: number; utilPct?: number };
type LendGroups = { groups?: { protocol: string; id: string; name: string; assets: GroupAsset[] }[] };

export type LendProtocol = "blend" | "xoxno" | "precept";

export type Market = {
  key: string;
  protocol: LendProtocol;
  /** Blend / Precept pool contract, or "xoxno-hub-N". */
  pool: string;
  poolName: string;
  /** Blend / Precept pool status (0-1 active, 2-3 on ice, 4-5 frozen, 6 setup); null for XOXNO. */
  status: number | null;
  /** Collateral (USD) a position needs before it may borrow; Blend / Precept per pool (after collateral factors). XOXNO: see /lending/xoxno/limits. */
  minCollateralUsd: number | null;
  code: string;
  contract: string | null;
  issuer: string | null;
  decimals: number;
  supplyApy: number | null;
  borrowApy: number | null;
  suppliedUsd: number;
  borrowedUsd: number;
  availableUsd: number;
  utilPct: number | null;
  ltvPct: number | null;
  canBorrow: boolean;
  canCollateral: boolean;
  priceUsd: number | null;
  /** Blend / Precept liability factor (0..1): debt counts as amount / lFactor in health. */
  lFactor?: number | null;
  /** Blend BLND emissions per year per token supplied / borrowed. */
  supplyBlnd?: number | null;
  borrowBlnd?: number | null;
  /** Precept minimum nonzero collateral/supply position size (token units). */
  minPosition?: number | null;
  /** On-chain supply cap in whole tokens (null when uncapped). */
  supplyCap?: number | null;
  /** Pool oracle contract address (when available). */
  oracle?: string | null;
  /** Blend / Precept backstop take rate (0..1). */
  backstopRate?: number | null;
  /** On-chain 3-slope interest rate parameters for live Rate Curve visualization. */
  rateModel?: RateModel | null;
  xoxno?: XoxnoMarket;
};

export const LEND_PROTOCOLS: Record<LendProtocol, { name: string; logo: string; site: string }> = {
  blend: { name: "Blend", logo: "/protocols/blend.png", site: "https://mainnet.blend.capital" },
  xoxno: { name: "XOXNO", logo: "/protocols/xoxno.png", site: "https://xoxno.com/lending" },
  precept: { name: "Precept", logo: "/protocols/precept.svg", site: "https://precept.templarfi.org" },
};

export type StatusInfo = { label: string; tone: "ice" | "frozen" | "setup"; tip: string };

/** Blend / Precept pool admin status as a pill (null when the market is fully active). */
export function marketStatus(status: number | null | undefined): StatusInfo | null {
  if (status == null || status <= 1) return null;
  if (status <= 3)
    return {
      label: "On ice",
      tone: "ice",
      tip: "New borrowing is paused in this pool. You can still supply, withdraw and repay.",
    };
  if (status <= 5)
    return {
      label: "Frozen",
      tone: "frozen",
      tip: "This pool is frozen: no new supply or borrowing. You can still withdraw and repay what you hold.",
    };
  return { label: "In setup", tone: "setup", tip: "This pool's admin hasn't opened it yet: no supply or borrowing until it goes active." };
}

/** leverage: XOXNO in one transaction, Blend as a loop of transactions (see leverage.tsx). */
export type LendAction = "supply" | "borrow" | "withdraw" | "repay" | "leverage";

/** Why an action is unavailable on this market (null when allowed). */
export function actionBlock(m: Market, a: LendAction): string | null {
  if (!m.contract) return "Market unavailable";
  const s = m.status;
  if (a === "leverage") {
    if (!m.canCollateral) return "This asset can't be collateral";
    if (s != null && s >= 6) return "Pool is in setup";
    if (s != null && s >= 4) return "Pool is frozen: leverage is paused";
    if (s != null && s >= 2) return "Pool is on ice: leverage is paused";
    return null;
  }
  if (s != null && s >= 6) return "Pool is in setup";
  if (a === "supply" && s != null && s >= 4) return "Pool is frozen: supplying is paused";
  if (a === "borrow") {
    if (s != null && s >= 4) return "Pool is frozen: borrowing is paused";
    if (s != null && s >= 2) return "Pool is on ice: borrowing is paused";
    if (!m.canBorrow) return "This asset can't be borrowed";
  }
  return null;
}

/** Every lending market (Blend pools + XOXNO hubs + Precept pools). Setup-only pools with no deposits are hidden. */
export function useLendMarkets() {
  const { byContract, tokens } = useTokenCatalogue();
  const blend = useShared<{ assets?: BlendAsset[] } | null>("pools:blend", () => apiJson("/api/pools?protocol=blend", undefined, 120_000), 300_000);
  const xoxno = useShared<{ assets?: XoxnoMarket[] } | null>("xoxno:markets", () => apiJson("/api/lending/xoxno/markets", undefined, 120_000), 300_000);
  const precept = useShared<{ assets?: BlendAsset[] } | null>("pools:precept", () => apiJson("/api/pools?protocol=precept", undefined, 120_000), 300_000);
  const groups = useShared<LendGroups | null>("lend:markets", () => apiJson("/api/lend/markets", undefined, 120_000), 300_000);

  const markets = useMemo<Market[]>(() => {
    const tvl = new Map<string, GroupAsset>();
    for (const g of groups.value?.groups ?? []) for (const a of g.assets) tvl.set(`${g.id}:${a.asset}`, a);
    const out: Market[] = [];
    const seen = new Set<string>();
    const addPoolAssets = (proto: "blend" | "precept", list: BlendAsset[]) => {
      for (const a of list) {
        const key = `${proto}:${a.pool}:${a.asset ?? a.code}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const t = a.asset ? tvl.get(`${a.pool}:${a.asset}`) : undefined;
        const supplied = t?.suppliedUsd ?? a.suppliedUsd ?? 0;
        if ((a.poolStatus ?? 0) >= 6 && supplied < 1) continue;
        const meta = a.asset ? byContract.get(a.asset) : undefined;
        const borrowed = t?.borrowedUsd ?? a.borrowedUsd ?? 0;
        out.push({
          key,
          protocol: proto,
          pool: a.pool,
          poolName: a.poolName,
          status: a.poolStatus ?? null,
          minCollateralUsd: a.poolMinCollateralUsd ?? null,
          code: a.code,
          contract: a.asset ?? null,
          issuer: meta?.issuer ?? null,
          decimals: a.decimals ?? meta?.decimals ?? 7,
          supplyApy: a.supplyApy,
          borrowApy: a.borrowApy,
          suppliedUsd: supplied,
          borrowedUsd: borrowed,
          availableUsd: t?.availableUsd ?? Math.max(0, supplied - borrowed),
          utilPct: t?.utilPct ?? (supplied > 0 ? (borrowed / supplied) * 100 : null),
          ltvPct: a.ltvPct ?? null,
          canBorrow: a.canBorrow !== false,
          canCollateral: a.canCollateral !== false,
          priceUsd: a.priceUsd ?? null,
          lFactor: a.lFactor ?? null,
          supplyBlnd: a.supplyBlnd ?? null,
          borrowBlnd: a.borrowBlnd ?? null,
          minPosition: a.minPosition ?? null,
          supplyCap: a.supplyCap ?? null,
          oracle: a.oracle ?? null,
          backstopRate: a.backstopRate ?? null,
          rateModel: a.rateModel ?? null,
        });
      }
    };
    addPoolAssets("blend", blend.value?.assets ?? []);
    addPoolAssets("precept", precept.value?.assets ?? []);
    for (const x of xoxno.value?.assets ?? []) {
      const pool = `xoxno-hub-${x.hubId}`;
      const key = `xoxno:${pool}:${x.sac}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const t = tvl.get(`${pool}:${x.sac}`);
      const meta = byContract.get(x.sac) ?? tokens.find((k) => k.contract === x.sac);
      const supplied = t?.suppliedUsd ?? x.totalDepositsUsd ?? 0;
      const borrowed = t?.borrowedUsd ?? x.totalBorrowsUsd ?? 0;
      const ltv = Math.max(0, ...x.spokes.filter((s) => s.canBeCollateral !== false).map((s) => s.ltvBps / 100));
      out.push({
        key,
        protocol: "xoxno",
        pool,
        poolName: `${x.hubName ?? "Hub"} hub`,
        status: null,
        minCollateralUsd: null,
        code: x.symbol,
        contract: x.sac,
        issuer: meta?.issuer ?? null,
        decimals: x.decimals ?? 7,
        supplyApy: x.supplyApy != null ? x.supplyApy * 100 : null,
        borrowApy: x.borrowApy != null ? x.borrowApy * 100 : null,
        suppliedUsd: supplied,
        borrowedUsd: borrowed,
        availableUsd: t?.availableUsd ?? x.availableLiquidityUsd ?? Math.max(0, supplied - borrowed),
        utilPct: t?.utilPct ?? (x.utilizationRate != null ? x.utilizationRate * 100 : supplied > 0 ? (borrowed / supplied) * 100 : null),
        ltvPct: ltv > 0 ? ltv : null,
        canBorrow: x.spokes.some((s) => s.canBorrow),
        canCollateral: x.spokes.some((s) => s.canBeCollateral !== false && s.ltvBps > 0),
        priceUsd: x.priceUsd ?? null,
        oracle: x.oracle ?? null,
        rateModel: x.rateModel ?? null,
        xoxno: x,
      });
    }
    return out;
  }, [blend.value, precept.value, xoxno.value, groups.value, byContract, tokens]);

  // XOXNO publishes a logo for every token it lists (its LP tokens have none elsewhere).
  useEffect(() => {
    const xs = xoxno.value?.assets;
    if (xs?.length) registerIcons(Object.fromEntries(xs.map((x) => [x.sac, x.logoUrl])));
  }, [xoxno.value]);

  // Per protocol too: a Blend list arriving first must not make an XOXNO or Precept page decide it doesn't exist.
  const state = (r: { value: unknown; loading: boolean; error: boolean }) => (r.value ? "ready" : r.loading || !r.error ? "loading" : "failed");
  return {
    markets,
    loading: (blend.loading || xoxno.loading || precept.loading) && markets.length === 0,
    status: { blend: state(blend), xoxno: state(xoxno), precept: state(precept) } as Record<LendProtocol, "ready" | "loading" | "failed">,
  };
}

export type BlendPoolInfo = {
  claimableBlnd: number;
  healthFactor: number | null;
  borrowCapacityUsd: number;
  suppliedUsd: number;
  borrowedUsd: number;
  netApy: number | null;
  /** Health inputs: collateral x c_factor and debt / l_factor, in USD (absent from older API builds). */
  effCollateralUsd?: number;
  effDebtUsd?: number;
};

type PositionsResp = {
  ok?: boolean;
  claimable?: { blnd?: number; usd?: number | null };
  blendPools?: Record<string, BlendPoolInfo>;
  preceptPools?: Record<string, BlendPoolInfo>;
  perProtocol?: { xoxno?: { healthFactor?: number | null }; precept?: { healthFactor?: number | null } };
  legs?: {
    protocol: string;
    asset: string;
    code: string;
    pool?: string;
    suppliedUsd: number;
    borrowedUsd: number;
    supplyAmount?: number;
    borrowAmount?: number;
    lentAmount?: number;
    xoxno?: { accountId: string; spokeId: number; hubId: number };
  }[];
};

export type UserLeg = {
  wallet: string;
  protocol: LendProtocol;
  pool: string;
  contract: string;
  code: string;
  suppliedUsd: number;
  borrowedUsd: number;
  supplied: number;
  borrowed: number;
  /** Blend: part of the supply that is not collateral. */
  lent: number;
  xoxno?: { accountId: string; spokeId: number; hubId: number };
};

/**
 * Lending legs, per-pool Blend info and XOXNO health for `addresses` (shares the dashboard's
 * `lend:` cache entries, so nothing is fetched twice).
 */
export function useLendPositions(addresses: string[]) {
  const r = useSharedMany<PositionsResp | null>(
    addresses.map((a) => `lend:${a}`),
    (k) => () => apiJsonWarm<PositionsResp>(`/api/positions?address=${k.slice(5)}`),
    120_000,
  );
  return useMemo(() => {
    const legs: UserLeg[] = [];
    const pools: Record<string, Record<string, BlendPoolInfo>> = {};
    const xoxnoHealth: Record<string, number | null> = {};
    let claimableBlnd = 0;
    for (const a of addresses) {
      const p = r.values[`lend:${a}`];
      if (!p?.ok) continue;
      claimableBlnd += Number(p.claimable?.blnd ?? 0);
      pools[a] = { ...(p.blendPools ?? {}), ...(p.preceptPools ?? {}) };
      xoxnoHealth[a] = p.perProtocol?.xoxno?.healthFactor ?? null;
      for (const g of p.legs ?? []) {
        legs.push({
          wallet: a,
          protocol: g.protocol as LendProtocol,
          pool: g.protocol === "xoxno" ? `xoxno-hub-${g.xoxno?.hubId ?? 1}` : (g.pool ?? ""),
          contract: g.asset,
          code: g.code,
          suppliedUsd: g.suppliedUsd,
          borrowedUsd: g.borrowedUsd,
          supplied: g.supplyAmount ?? 0,
          borrowed: g.borrowAmount ?? 0,
          lent: g.lentAmount ?? 0,
          xoxno: g.xoxno,
        });
      }
    }
    return { legs, pools, xoxnoHealth, claimableBlnd, loading: r.loading, refreshing: r.refreshing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addresses.join(","), r.values, r.loading, r.refreshing]);
}

export const pct = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? "—" : `${v >= 1000 ? v.toFixed(0) : v.toFixed(digits)}%`;

export const compactUsd = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(2)}K`;
  return `$${v.toFixed(2)}`;
};

/** A Blend pool or an XOXNO hub with every asset it lists. */
export type LendPool = {
  key: string;
  protocol: LendProtocol;
  pool: string;
  name: string;
  status: number | null;
  markets: Market[];
  suppliedUsd: number;
  borrowedUsd: number;
  availableUsd: number;
  collaterals: Market[];
  borrowables: Market[];
  bestSupplyApy: number | null;
};

/** Markets grouped by pool (Blend) / hub (XOXNO), largest first. */
export function groupPools(markets: Market[]): LendPool[] {
  const by = new Map<string, LendPool>();
  for (const m of markets) {
    const key = `${m.protocol}:${m.pool}`;
    let p = by.get(key);
    if (!p) {
      p = { key, protocol: m.protocol, pool: m.pool, name: m.poolName, status: m.status, markets: [], suppliedUsd: 0, borrowedUsd: 0, availableUsd: 0, collaterals: [], borrowables: [], bestSupplyApy: null };
      by.set(key, p);
    }
    p.markets.push(m);
    p.suppliedUsd += m.suppliedUsd;
    p.borrowedUsd += m.borrowedUsd;
    p.availableUsd += m.availableUsd;
    if (m.canCollateral) p.collaterals.push(m);
    if (m.canBorrow && m.borrowApy != null) p.borrowables.push(m);
    if (m.supplyApy != null && m.suppliedUsd >= 1_000) p.bestSupplyApy = Math.max(p.bestSupplyApy ?? 0, m.supplyApy);
    if (m.status != null) p.status = p.status == null ? m.status : Math.min(p.status, m.status);
  }
  for (const p of by.values()) {
    p.markets.sort((a, b) => b.suppliedUsd - a.suppliedUsd);
    p.collaterals.sort((a, b) => b.suppliedUsd - a.suppliedUsd);
    p.borrowables.sort((a, b) => b.suppliedUsd - a.suppliedUsd);
  }
  return [...by.values()].sort((a, b) => b.suppliedUsd - a.suppliedUsd);
}

/** BLND price (for emission APRs and reward values). */
export function useBlndPrice(): number | null {
  return (
    useShared<{ prices?: Record<string, number | null> } | null>("prices:BLND", () => apiJson("/api/prices?codes=BLND"), 300_000).value?.prices?.BLND ?? null
  );
}

/** BLND emissions as an APR (%) on top of the market's own rate, at the BLND and asset prices. */
export function blndApr(m: Pick<Market, "supplyBlnd" | "borrowBlnd" | "priceUsd">, side: "supply" | "borrow", blndPx: number | null): number | null {
  const per = side === "supply" ? m.supplyBlnd : m.borrowBlnd;
  if (!per || !blndPx || !m.priceUsd) return null;
  const v = ((per * blndPx) / m.priceUsd) * 100;
  return Number.isFinite(v) && v >= 0.005 ? v : null;
}

/** Link to a pool's page; `asset` and `mode` preselect the action card. */
export const poolHref = (p: { protocol: LendProtocol; pool: string }, opts: { asset?: string | null; mode?: LendAction; account?: string } = {}) =>
  `/earn/lending&borrow/view?protocol=${p.protocol}&pool=${encodeURIComponent(p.pool)}${opts.asset ? `&asset=${encodeURIComponent(opts.asset)}` : ""}${
    opts.mode ? `&mode=${opts.mode}` : ""
  }${opts.account ? `&account=${encodeURIComponent(opts.account)}` : ""}`;

/** Link to a market: its pool's page with that asset picked. */
export const marketHref = (m: Pick<Market, "protocol" | "pool" | "contract" | "code">, mode: LendAction = "supply", accountId?: string) =>
  poolHref(m, { asset: m.contract ?? m.code, mode, account: accountId });

/** Canonical Supply detail link. */
export const supplyHref = (
  m: Pick<Market, "protocol" | "pool" | "contract" | "code">,
  opts: { action?: "supply" | "withdraw"; account?: string } = {},
) =>
  `/earn/lending&borrow/view?mode=supply&protocol=${m.protocol}&pool=${encodeURIComponent(m.pool)}&asset=${encodeURIComponent(m.contract ?? m.code)}${
    opts.action && opts.action !== "supply" ? `&action=${opts.action}` : ""
  }${opts.account ? `&account=${encodeURIComponent(opts.account)}` : ""}`;

/** Canonical pair-scoped Borrow detail link (preserves both collateral and debt asset). */
export const borrowHref = (
  coll: Pick<Market, "protocol" | "pool" | "contract" | "code">,
  debt?: Pick<Market, "contract" | "code"> | null,
  opts: { action?: "borrow" | "repay"; spoke?: number; account?: string } = {},
) =>
  `/earn/lending&borrow/view?mode=borrow&protocol=${coll.protocol}&pool=${encodeURIComponent(coll.pool)}&collateral=${encodeURIComponent(coll.contract ?? coll.code)}${
    debt ? `&debt=${encodeURIComponent(debt.contract ?? debt.code)}` : ""
  }${opts.action && opts.action !== "borrow" ? `&action=${opts.action}` : ""}${
    opts.spoke ? `&spoke=${opts.spoke}` : ""
  }${opts.account ? `&account=${encodeURIComponent(opts.account)}` : ""}`;

/** Canonical pair-scoped Multiply detail link. */
export const multiplyHref = (
  coll: Pick<Market, "protocol" | "pool" | "contract" | "code">,
  debt?: Pick<Market, "contract" | "code"> | null,
  opts: { side?: "long" | "short"; action?: "multiply" | "close"; spoke?: number; account?: string } = {},
) =>
  `/earn/lending&borrow/view?mode=multiply&protocol=${coll.protocol}&pool=${encodeURIComponent(coll.pool)}&collateral=${encodeURIComponent(coll.contract ?? coll.code)}${
    debt ? `&debt=${encodeURIComponent(debt.contract ?? debt.code)}` : ""
  }&side=${opts.side ?? "long"}${opts.action && opts.action !== "multiply" ? `&action=${opts.action}` : ""}${
    opts.spoke ? `&spoke=${opts.spoke}` : ""
  }${opts.account ? `&account=${encodeURIComponent(opts.account)}` : ""}`;

export type LendSnapshotPoint = {
  t: number;
  supplyApy: number | null;
  borrowApy: number | null;
  blndSupplyApr: number | null;
  blndBorrowApr: number | null;
  suppliedUsd: number;
  borrowedUsd: number;
  availableUsd: number;
  utilPct: number | null;
  priceUsd: number | null;
};

/** Live hourly snapshots for a single lending market (protocol + pool + asset). */
export function useLendSnapshots(
  protocol: LendProtocol | null,
  pool: string | null,
  asset: string | null,
  days = 90,
) {
  const key = protocol && pool && asset ? `lend:snap:${protocol}:${pool}:${asset}:${days}` : null;
  const r = useShared<{ ok?: boolean; points?: LendSnapshotPoint[] } | null>(
    key,
    () =>
      apiJson(
        `/api/lending/snapshots?protocol=${encodeURIComponent(protocol!)}&pool=${encodeURIComponent(pool!)}&asset=${encodeURIComponent(asset!)}&days=${days}`,
        undefined,
        25_000,
      ),
    120_000,
  );
  return {
    points: r.value?.points ?? [],
    loading: r.loading && !r.value,
  };
}

export type LendActivityLeg = {
  code: string;
  contract: string;
  amount: number;
  priceUsd: number | null;
};

export type LendActivityEvent = {
  type: "supply" | "withdraw" | "borrow" | "repay" | "multiply" | "liquidate";
  time: number | null;
  account: string | null;
  tx: string | null;
  legs: LendActivityLeg[];
  usd: number | null;
};

/** Live public on-chain activity for a lending market or collateral/debt pair. */
export function useLendActivity(
  protocol: LendProtocol | null,
  pool: string | null,
  assets: (string | null | undefined)[],
  limit = 50,
) {
  const assetList = assets.filter((a): a is string => Boolean(a && a.startsWith("C"))).sort().join(",");
  const key = protocol && pool ? `lend:act:${protocol}:${pool}:${assetList}:${limit}` : null;
  const r = useShared<{ ok?: boolean; events?: LendActivityEvent[]; volume24hUsd?: number; avgUsd?: number | null } | null>(
    key,
    () =>
      apiJson(
        `/api/lending/activity?protocol=${encodeURIComponent(protocol!)}&pool=${encodeURIComponent(pool!)}${
          assetList ? `&assets=${encodeURIComponent(assetList)}` : ""
        }&limit=${limit}`,
        undefined,
        25_000,
      ),
    60_000,
  );
  return {
    events: r.value?.events ?? [],
    volume24hUsd: r.value?.volume24hUsd ?? null,
    avgUsd: r.value?.avgUsd ?? null,
    loading: r.loading && !r.value,
  };
}

/** Portals-style flat market title, e.g. "Blend Fixed USDC", "XOXNO Main USDC", "Precept Gami USDC". */
export function marketDisplayName(m: Pick<Market, "protocol" | "poolName" | "code">): string {
  const proto = LEND_PROTOCOLS[m.protocol].name;
  const cleanedPool = m.poolName
    .replace(new RegExp(`^${proto}\\s+`, "i"), "")
    .replace(/\s+(pool|hub)$/i, "")
    .trim();
  const base = cleanedPool ? `${proto} ${cleanedPool}` : proto;
  if (base.toUpperCase().endsWith(` ${m.code.toUpperCase()}`)) return base;
  return `${base} ${m.code}`;
}

/** Compact uppercase subtitle shown beneath the market title, e.g. "FIXED · BLEND" or "MAIN HUB · XOXNO". */
export function marketSubtitle(m: Pick<Market, "protocol" | "poolName">): string {
  const proto = LEND_PROTOCOLS[m.protocol].name;
  const pool = m.poolName.replace(new RegExp(`^${proto}\\s+`, "i"), "").trim();
  return pool ? `${pool} · ${proto}` : proto;
}
