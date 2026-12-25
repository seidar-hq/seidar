// Hourly snapshots of lending markets across Blend, XOXNO, and Precept.
// Stores live APY, BLND emission APRs, supplied/borrowed/available USD, utilization,
// and oracle price in `lending_snapshots` (Postgres + D1 parity) for detail-page charts
// and aggregate lending TVL history. Live data only; never fabricates series.

import { withCache } from "@seidar/cache";
import { ensureSchema, getPool, isoAgo, type Db } from "./db.js";
import { isTestnet } from "./net.js";
import { getPoolData } from "./pools.js";
import { livePrices } from "./prices.js";
import { getXoxnoOnChainMarkets } from "./xoxno-markets.js";

const SNAPSHOT_DEDUPE_MS = 55 * 60_000;
const SNAPSHOT_RETENTION_DAYS = 95;
const D1_CHUNK_ROWS = 6; // 6 * 13 = 78 bind params (< D1's 100-param statement limit)

export type LendSnapshotRowInput = {
  protocol: "blend" | "xoxno" | "precept";
  pool: string;
  asset: string;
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

const isProtocol = (v: string): v is "blend" | "xoxno" | "precept" =>
  v === "blend" || v === "xoxno" || v === "precept";

const numOrNull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const numOrZero = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** Persist one timestamped batch of lending market snapshots (hourly DB-deduped, D1-safe chunks). */
export async function recordLendSnapshotBatch(
  rows: LendSnapshotRowInput[],
  dbOverride?: Db,
): Promise<{ written: number; skipped: boolean }> {
  if (!rows.length) return { written: 0, skipped: true };
  if (!dbOverride) await ensureSchema();
  const db = dbOverride ?? getPool();

  const recent = await db.query<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM lending_snapshots WHERE created_at > $1`,
    [isoAgo(SNAPSHOT_DEDUPE_MS)],
  );
  const recentCount = Number(recent.rows[0]?.cnt ?? 0);
  if (recentCount >= Math.max(1, Math.floor(rows.length * 0.5))) {
    return { written: 0, skipped: true };
  }

  const at = new Date().toISOString();
  let written = 0;
  for (let i = 0; i < rows.length; i += D1_CHUNK_ROWS) {
    const slice = rows.slice(i, i + D1_CHUNK_ROWS);
    const values: string[] = [];
    const params: unknown[] = [];
    for (let j = 0; j < slice.length; j++) {
      const r = slice[j];
      const base = j * 13;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13})`,
      );
      params.push(
        r.protocol,
        r.pool,
        r.asset,
        numOrNull(r.supplyApy),
        numOrNull(r.borrowApy),
        numOrNull(r.blndSupplyApr),
        numOrNull(r.blndBorrowApr),
        numOrZero(r.suppliedUsd),
        numOrZero(r.borrowedUsd),
        numOrZero(r.availableUsd),
        numOrNull(r.utilPct),
        numOrNull(r.priceUsd),
        at,
      );
    }
    await db.query(
      `INSERT INTO lending_snapshots
         (protocol, pool, asset, supply_apy, borrow_apy, blnd_supply_apr, blnd_borrow_apr, supplied_usd, borrowed_usd, available_usd, util_pct, price_usd, created_at)
       VALUES ${values.join(", ")}`,
      params,
    );
    written += slice.length;
  }

  await db.query("DELETE FROM lending_snapshots WHERE created_at < $1", [
    isoAgo(SNAPSHOT_RETENTION_DAYS * 86400_000),
  ]);

  return { written, skipped: false };
}

/** Collect live Blend, Precept, and XOXNO lending markets and write an hourly snapshot batch. */
export async function snapshotLendMarkets(): Promise<void> {
  if (isTestnet()) return;
  try {
    const [blendRes, preceptRes, xoxnoRes, blndPriceRes] = await Promise.allSettled([
      getPoolData("blend"),
      getPoolData("precept"),
      getXoxnoOnChainMarkets(),
      livePrices(["BLND"]),
    ]);
    const blndPx =
      blndPriceRes.status === "fulfilled" && typeof blndPriceRes.value.prices?.BLND === "number" && blndPriceRes.value.prices.BLND > 0
        ? blndPriceRes.value.prices.BLND
        : null;

    const rows: LendSnapshotRowInput[] = [];
    const seen = new Set<string>();

    const pushBlendLike = (protocol: "blend" | "precept", assets: Awaited<ReturnType<typeof getPoolData>>["assets"]) => {
      for (const a of assets) {
        if (!a.asset || !a.pool) continue;
        const k = `${protocol}:${a.pool}:${a.asset}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const suppliedUsd = numOrZero(a.suppliedUsd);
        const borrowedUsd = numOrZero(a.borrowedUsd);
        const availableUsd = Math.max(0, suppliedUsd - borrowedUsd);
        const utilPct = suppliedUsd > 0 ? (borrowedUsd / suppliedUsd) * 100 : numOrNull(a.borFillPct);
        const px = numOrNull(a.priceUsd);
        const blndSupplyApr =
          protocol === "blend" && a.supplyBlnd && blndPx && px && px > 0
            ? ((a.supplyBlnd * blndPx) / px) * 100
            : null;
        const blndBorrowApr =
          protocol === "blend" && a.borrowBlnd && blndPx && px && px > 0
            ? ((a.borrowBlnd * blndPx) / px) * 100
            : null;
        rows.push({
          protocol,
          pool: a.pool,
          asset: a.asset,
          supplyApy: numOrNull(a.supplyApy),
          borrowApy: numOrNull(a.borrowApy),
          blndSupplyApr: blndSupplyApr != null && Number.isFinite(blndSupplyApr) ? blndSupplyApr : null,
          blndBorrowApr: blndBorrowApr != null && Number.isFinite(blndBorrowApr) ? blndBorrowApr : null,
          suppliedUsd,
          borrowedUsd,
          availableUsd,
          utilPct,
          priceUsd: px,
        });
      }
    };

    if (blendRes.status === "fulfilled") pushBlendLike("blend", blendRes.value.assets);
    if (preceptRes.status === "fulfilled") pushBlendLike("precept", preceptRes.value.assets);
    if (xoxnoRes.status === "fulfilled") {
      for (const x of xoxnoRes.value.assets) {
        const pool = `xoxno-hub-${x.hubId}`;
        const k = `xoxno:${pool}:${x.sac}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const suppliedUsd = numOrZero(x.totalDepositsUsd);
        const borrowedUsd = numOrZero(x.totalBorrowsUsd);
        const availableUsd = x.availableLiquidityUsd != null ? numOrZero(x.availableLiquidityUsd) : Math.max(0, suppliedUsd - borrowedUsd);
        const utilPct = x.utilizationRate != null ? x.utilizationRate * 100 : suppliedUsd > 0 ? (borrowedUsd / suppliedUsd) * 100 : null;
        rows.push({
          protocol: "xoxno",
          pool,
          asset: x.sac,
          supplyApy: numOrNull(x.supplyApy != null ? x.supplyApy * 100 : null),
          borrowApy: numOrNull(x.borrowApy != null ? x.borrowApy * 100 : null),
          blndSupplyApr: null,
          blndBorrowApr: null,
          suppliedUsd,
          borrowedUsd,
          availableUsd,
          utilPct,
          priceUsd: numOrNull(x.priceUsd),
        });
      }
    }

    await recordLendSnapshotBatch(rows);
  } catch {
    /* advisory warmer; never crash caller */
  }
}

type LlamaPool = {
  pool: string;
  project: string;
  chain: string;
  symbol: string;
  poolMeta?: string | null;
  underlyingTokens?: string[] | null;
};

type LlamaChartPt = {
  timestamp?: string;
  totalSupplyUsd?: number | null;
  totalBorrowUsd?: number | null;
  apyBase?: number | null;
  apyReward?: number | null;
  apyBaseBorrow?: number | null;
  apyRewardBorrow?: number | null;
};

const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(blend|xoxno|pool|hub)\b/g, "")
    .replace(/[^a-z0-9.]/g, "");

async function getLlamaStellarLendPools(): Promise<LlamaPool[]> {
  const out = await withCache(
    "defillama:stellar-lend-pools:v1",
    30 * 60_000,
    async () => {
      const r = await fetch("https://yields.llama.fi/pools", { signal: AbortSignal.timeout(12_000) });
      if (!r.ok) return [] as LlamaPool[];
      const d = (await r.json()) as { data?: LlamaPool[] };
      return (d.data ?? []).filter(
        (p) => p.chain === "Stellar" && (p.project === "blend-pools-v2" || p.project === "xoxno-lending"),
      );
    },
    { swr: true },
  );
  return out.value ?? [];
}

async function fetchLlamaHistory(
  protocol: "blend" | "xoxno" | "precept",
  pool: string,
  asset: string,
  days: number,
): Promise<LendSnapshotPoint[]> {
  if (protocol === "precept" || isTestnet()) return [];
  try {
    const llamaPools = await getLlamaStellarLendPools();
    if (!llamaPools.length) return [];

    const wantProject = protocol === "blend" ? "blend-pools-v2" : "xoxno-lending";
    let targetPoolName = "";
    if (protocol === "blend") {
      const pd = await getPoolData("blend").catch(() => null);
      targetPoolName = pd?.assets.find((a) => a.pool === pool)?.poolName ?? "";
    } else {
      const xm = await getXoxnoOnChainMarkets().catch(() => null);
      const hubNum = Number(pool.replace("xoxno-hub-", ""));
      targetPoolName = xm?.assets.find((a) => a.hubId === hubNum)?.hubName ?? "";
    }

    const candidates = llamaPools.filter(
      (lp) =>
        lp.project === wantProject &&
        Array.isArray(lp.underlyingTokens) &&
        lp.underlyingTokens.includes(asset),
    );
    if (!candidates.length) return [];

    const wantNorm = normName(targetPoolName);
    const matched =
      (wantNorm
        ? candidates.find((lp) => normName(lp.poolMeta ?? "") === wantNorm) ??
          candidates.find((lp) => normName(lp.poolMeta ?? "").includes(wantNorm) || wantNorm.includes(normName(lp.poolMeta ?? "")))
        : null) ?? (candidates.length === 1 ? candidates[0] : null);
    if (!matched) return [];

    const chart = await withCache(
      `defillama:lendchart:v1:${matched.pool}`,
      30 * 60_000,
      async () => {
        const r = await fetch(`https://yields.llama.fi/chartLendBorrow/${encodeURIComponent(matched.pool)}`, {
          signal: AbortSignal.timeout(12_000),
        });
        if (!r.ok) return [] as LlamaChartPt[];
        const d = (await r.json()) as { data?: LlamaChartPt[] };
        return Array.isArray(d.data) ? d.data : [];
      },
      { swr: true },
    );

    const cutoff = Date.now() - days * 86_400_000;
    const out: LendSnapshotPoint[] = [];
    for (const pt of chart.value ?? []) {
      const t = pt.timestamp ? Date.parse(pt.timestamp) : NaN;
      if (!Number.isFinite(t) || t < cutoff) continue;
      const suppliedUsd = numOrZero(pt.totalSupplyUsd);
      const borrowedUsd = numOrZero(pt.totalBorrowUsd);
      const availableUsd = Math.max(0, suppliedUsd - borrowedUsd);
      const utilPct = suppliedUsd > 0 ? Math.min(100, (borrowedUsd / suppliedUsd) * 100) : 0;
      out.push({
        t,
        supplyApy: numOrNull(pt.apyBase),
        borrowApy: numOrNull(pt.apyBaseBorrow),
        blndSupplyApr: numOrNull(pt.apyReward),
        blndBorrowApr: numOrNull(pt.apyRewardBorrow),
        suppliedUsd,
        borrowedUsd,
        availableUsd,
        utilPct,
        priceUsd: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Read historical hourly snapshots for a single lending market (protocol + pool + asset),
 *  automatically prepending verified live DeFiLlama history when our DB covers less than the window. */
export async function getLendSnapshots(
  protocol: string,
  pool: string,
  asset: string,
  daysRaw: unknown,
  dbOverride?: Db,
) {
  const proto = protocol.trim().toLowerCase();
  const poolId = pool.trim();
  const assetId = asset.trim();
  const days = Math.min(365, Math.max(1, Number(daysRaw) || 90));
  if (!isProtocol(proto) || !poolId || !assetId) {
    return { status: 400, body: { ok: false, error: "protocol, pool, and asset required" } };
  }
  try {
    if (!dbOverride) await ensureSchema();
    const db = dbOverride ?? getPool();
    const { rows } = await db.query<{
      supply_apy: number | null;
      borrow_apy: number | null;
      blnd_supply_apr: number | null;
      blnd_borrow_apr: number | null;
      supplied_usd: number;
      borrowed_usd: number;
      available_usd: number;
      util_pct: number | null;
      price_usd: number | null;
      created_at: string | Date;
    }>(
      `SELECT supply_apy, borrow_apy, blnd_supply_apr, blnd_borrow_apr, supplied_usd, borrowed_usd, available_usd, util_pct, price_usd, created_at
       FROM lending_snapshots
       WHERE protocol = $1 AND pool = $2 AND asset = $3 AND created_at > $4
       ORDER BY id DESC LIMIT 3000`,
      [proto, poolId, assetId, isoAgo(days * 86400_000)],
    );
    rows.reverse();
    const dbPoints: LendSnapshotPoint[] = rows
      .map((r) => ({
        t: new Date(r.created_at).getTime(),
        supplyApy: numOrNull(r.supply_apy),
        borrowApy: numOrNull(r.borrow_apy),
        blndSupplyApr: numOrNull(r.blnd_supply_apr),
        blndBorrowApr: numOrNull(r.blnd_borrow_apr),
        suppliedUsd: numOrZero(r.supplied_usd),
        borrowedUsd: numOrZero(r.borrowed_usd),
        availableUsd: numOrZero(r.available_usd),
        utilPct: numOrNull(r.util_pct),
        priceUsd: numOrNull(r.price_usd),
      }))
      .filter((p) => Number.isFinite(p.t));

    // When running live (not unit-test dbOverride), prepend verified DeFiLlama history older than our first DB snapshot.
    let points = dbPoints;
    let source: "snapshots" | "defillama+snapshots" = "snapshots";
    const needBackfill =
      !dbOverride &&
      (dbPoints.length < 12 || dbPoints[0].t > Date.now() - Math.max(2, days - 1) * 86_400_000);
    if (needBackfill) {
      const llamaPts = await fetchLlamaHistory(proto, poolId, assetId, days);
      if (llamaPts.length > 0) {
        const firstDbT = dbPoints.length > 0 ? dbPoints[0].t : Infinity;
        const older = llamaPts.filter((p) => p.t < firstDbT - 15 * 60_000);
        points = [...older, ...dbPoints].sort((a, b) => a.t - b.t);
        source = "defillama+snapshots";
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        points,
        source,
      },
    };
  } catch {
    return { status: 200, body: { ok: true, points: [] as LendSnapshotPoint[], source: "snapshots" as const } };
  }
}
