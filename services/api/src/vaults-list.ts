// Earn vault aggregator (Stellar only).
//  - DeFindex: complete on-chain catalogue (./defindex-catalog.ts) — every
//    factory deployment, multi-asset TVL, real decimals, contract-level
//    pricing. Listed only when priced at >= MIN_VAULT_TVL_USD. No name
//    heuristics: they hid real vaults (BeansUsdcVault, CashAbroadUSDC).
//  - Upshift: curated registry read on-chain + Merkl advertised APY.
// Persistence: Redis SWR via @seidar/cache. No resurrection of vaults that
// stopped reading — a stale number is worse than a missing row.

import { baseToTokens, type VaultRow } from "@seidar/vaults";
import { cacheGet, cacheSet, withCache, KEYS } from "@seidar/cache";
import { UPSHIFT_VAULTS } from "./vaults.js";
import { ensureSchema, getPool, isoAgo, type Db } from "./db.js";
import { livePrices } from "./prices.js";
import { sorobanView } from "./rpc.js";
import { defindexCatalog, type DfVault } from "./defindex-catalog.js";

const TTL_MS = 10 * 60 * 1000;

/** Retry Soroban RPC calls once (public RPC 429s under burst load). */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e);
    if (!/429|rate|timeout|abort|ECONNRESET/i.test(msg)) throw e;
    await new Promise((r) => setTimeout(r, 1200));
    return fn();
  }
}

function toNum(v: unknown): number | null {
  if (typeof v === "bigint") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

interface MerklOpp {
  identifier?: unknown;
  name?: unknown;
  apr?: unknown;
  totalApr?: unknown;
  tvl?: unknown;
}

const MERKL_CACHE_KEY = "vaults:merkl:stellar:v1";
const MERKL_TTL_MS = 10 * 60_000;

export function merklAprOf(opp: MerklOpp | undefined | null): number | null {
  if (!opp) return null;
  const total = Number(opp.totalApr);
  if (Number.isFinite(total) && total > 0) return total;
  const base = Number(opp.apr);
  if (Number.isFinite(base) && base > 0) return base;
  return null;
}

/**
 * Merkl Stellar opportunities (cached with SWR + retries). Throws on empty/error inside the
 * loader so @seidar/cache preserves the last known good map instead of caching `{}` and
 * wiping Gami/Sentora APYs to null during a transient network hiccup.
 */
export async function merklStellar(): Promise<Record<string, MerklOpp>> {
  const out = await withCache(
    MERKL_CACHE_KEY,
    MERKL_TTL_MS,
    async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 15_000);
        try {
          const r = await fetch("https://api.merkl.xyz/v4/opportunities/?chainId=4&status=LIVE", {
            signal: ctrl.signal,
            cache: "no-store",
            headers: { accept: "application/json" },
          });
          if (!r.ok) throw new Error(`merkl http ${r.status}`);
          const list = (await r.json()) as MerklOpp[];
          const map: Record<string, MerklOpp> = {};
          for (const o of Array.isArray(list) ? list : []) {
            if (typeof o?.identifier === "string") map[o.identifier] = o;
          }
          if (Object.keys(map).length === 0) throw new Error("merkl empty list");
          return map;
        } catch (e) {
          lastErr = e;
          if (attempt < 2) await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
        } finally {
          clearTimeout(t);
        }
      }
      throw lastErr;
    },
    { swr: true },
  ).catch(() => null);
  return (out?.value as Record<string, MerklOpp> | null) ?? {};
}

/** A vault is listed only when its TVL is known and at least this much. */
export const MIN_VAULT_TVL_USD = 100;
export const listable = (tvlUsd: number | null | undefined): tvlUsd is number =>
  typeof tvlUsd === "number" && Number.isFinite(tvlUsd) && tvlUsd >= MIN_VAULT_TVL_USD;

export function defindexRow(v: DfVault): VaultRow | null {
  const funded = v.legs.filter((l) => {
    try {
      return BigInt(l.totalBase) > BigInt(0);
    } catch {
      return false;
    }
  });
  if (funded.length === 0 || !listable(v.tvlUsd)) return null;
  const primary = [...funded].sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))[0];
  // Tiny vaults annualize a few cents into absurd APYs; do not trust them.
  const apyPct = v.apyPct != null && v.apyPct > 100 && v.tvlUsd < 10_000 ? null : v.apyPct;
  return {
    protocol: "defindex",
    address: v.address,
    name: v.name,
    symbol: v.symbol,
    asset: primary.asset,
    assetCode: funded.length > 1 ? funded.map((l) => l.code).join("/") : primary.code,
    assetDecimals: primary.decimals,
    tvlUsd: v.tvlUsd,
    apyPct,
    apySource: apyPct != null ? "advertised" : null,
    liquidityUsd: v.idleUsd,
    updatedAt: v.updatedAt,
    legs: funded.map((l) => ({
      asset: l.asset,
      code: l.code,
      decimals: l.decimals,
      totalBase: l.totalBase,
      tvlUsd: l.tvlUsd,
      priceUsd: l.priceUsd,
    })),
    feeSplitBps: v.feesBps,
    sharePrice: v.sharePrice,
  };
}

const SNAPSHOT_INTERVAL_MS = 60 * 60_000;
const SNAPSHOT_DEDUPE_MS = 55 * 60_000;
const SNAPSHOT_RETENTION_DAYS = 95;
const TVL_STEP_MS = 6 * 3600_000; // Fixed 6-hour UTC boundaries (00:00, 06:00, 12:00, 18:00 UTC)
const TVL_WINDOW_DAYS = 7;
const TVL_LOOKBACK_MS = 24 * 3600_000;
const TVL_SLOT_LIMIT = 500;
const TVL_SLOT_CONCURRENCY = 5;

async function snapshotRows(rows: VaultRow[]): Promise<void> {
  if (!rows.length) return;
  try {
    await ensureSchema();
    const p = getPool();
    // Shared DB-backed hourly guard so multiple Workers isolates or restarts don't flood vault_snapshots.
    const recent = await p.query<{ cnt: number | string }>(
      `SELECT COUNT(DISTINCT vault_address) AS cnt
       FROM vault_snapshots
       WHERE created_at > $1`,
      [isoAgo(SNAPSHOT_DEDUPE_MS)],
    );
    const recentCount = Number(recent.rows[0]?.cnt ?? 0);
    if (recentCount >= Math.max(1, Math.floor(rows.length * 0.5))) return;

    // Stamp the whole batch with one identical timestamp so queries never slice mid-batch.
    const at = new Date().toISOString();
    const CHUNK = 15; // 15 * 6 = 90 bind params (under D1's 100-param statement limit)
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const values: string[] = [];
      const params: unknown[] = [];
      for (let j = 0; j < slice.length; j++) {
        const r = slice[j];
        const base = j * 6;
        values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`);
        params.push(r.protocol, r.address, r.sharePrice ?? null, r.tvlUsd, r.apyPct, at);
      }
      await p.query(
        `INSERT INTO vault_snapshots (protocol, vault_address, share_price, tvl_usd, apy_pct, created_at)
         VALUES ${values.join(", ")}`,
        params,
      );
    }
    await p.query("DELETE FROM vault_snapshots WHERE created_at < $1", [
      isoAgo(SNAPSHOT_RETENTION_DAYS * 86400_000),
    ]);
  } catch {
    /* snapshots are advisory; rows still served */
  }
}

type SnapshotRow = {
  protocol: string;
  vault_address: string;
  tvl_usd: number;
  apy_pct: number | null;
  created_at: string | Date;
};

type SlotPoint = {
  slot: number;
  t: number;
  total: number;
  byVault: Map<string, { tvl: number; apy: number | null }>;
};

export async function aggregateVaultTvlHistory(
  currentRows: VaultRow[],
  now: number,
  protocol?: VaultProtocolFilter,
  dbOverride?: Db,
): Promise<{ tvlHistory: { t: number; v: number }[]; tvlChange1dPct: number | null }> {
  const currentTotal = currentRows.reduce((sum, r) => sum + (Number.isFinite(r.tvlUsd) ? r.tvlUsd : 0), 0);
  if (currentTotal <= 0) return { tvlHistory: [], tvlChange1dPct: null };
  try {
    if (!dbOverride) await ensureSchema();
    const db = dbOverride ?? getPool();
    const whereProto = protocol ? "AND protocol = $3" : "";

    // Sample fixed 6-hour UTC boundaries across the last 7 days.
    // Once a boundary has passed, the set of rows <= boundary never changes, so historical TVL points stay immutable.
    const latestSlot = Math.floor(now / TVL_STEP_MS) * TVL_STEP_MS;
    const slotCount = TVL_WINDOW_DAYS * Math.round(86400_000 / TVL_STEP_MS);
    const slots = Array.from({ length: slotCount + 1 }, (_, i) => latestSlot - (slotCount - i) * TVL_STEP_MS);

    // Require enough vaults in a slot to ignore lone single-vault detail snapshots or partial cold-start batches.
    const minVaults = Math.min(currentRows.length, Math.max(1, Math.ceil(currentRows.length * 0.4)));
    const slotResults: (SlotPoint | null)[] = new Array(slots.length).fill(null);

    for (let i = 0; i < slots.length; i += TVL_SLOT_CONCURRENCY) {
      const batch = slots.slice(i, i + TVL_SLOT_CONCURRENCY);
      const settled = await Promise.all(
        batch.map(async (slot): Promise<SlotPoint | null> => {
          const upper = new Date(slot).toISOString();
          const lower = new Date(slot - TVL_LOOKBACK_MS).toISOString();
          const params: unknown[] = protocol ? [upper, lower, protocol] : [upper, lower];
          const { rows } = await db.query<SnapshotRow>(
            `SELECT protocol, vault_address, tvl_usd, apy_pct, created_at
             FROM vault_snapshots
             WHERE created_at <= $1 AND created_at > $2 ${whereProto}
             ORDER BY created_at DESC, id DESC
             LIMIT ${TVL_SLOT_LIMIT}`,
            params,
          );
          if (!rows.length) return null;

          const byVault = new Map<string, { tvl: number; apy: number | null }>();
          let newestT = 0;
          for (const r of rows) {
            const t = new Date(r.created_at).getTime();
            if (!Number.isFinite(t) || typeof r.tvl_usd !== "number" || !Number.isFinite(r.tvl_usd) || r.tvl_usd < 0) {
              continue;
            }
            if (t > newestT) newestT = t;
            const key = `${r.protocol}:${r.vault_address}`;
            if (!byVault.has(key)) {
              byVault.set(key, {
                tvl: r.tvl_usd,
                apy: typeof r.apy_pct === "number" && Number.isFinite(r.apy_pct) ? r.apy_pct : null,
              });
            }
          }
          if (byVault.size < minVaults || newestT <= 0) return null;

          let total = 0;
          for (const v of byVault.values()) total += v.tvl;
          if (!(total > 0)) return null;
          return { slot, t: newestT, total, byVault };
        }),
      );
      for (let j = 0; j < settled.length; j++) slotResults[i + j] = settled[j];
    }

    // Deduplicate slots that resolved to the exact same underlying snapshot timestamp (e.g. during server downtime).
    const points: SlotPoint[] = [];
    let lastT = 0;
    for (const pt of slotResults) {
      if (!pt) continue;
      if (pt.t <= lastT) continue;
      lastT = pt.t;
      points.push(pt);
    }
    if (!points.length) return { tvlHistory: [], tvlChange1dPct: null };

    // Pick reference snapshots closest to 24h ago (12h..36h) and 7d ago (4d..8.5d).
    const target24h = now - 86400_000;
    const target7d = now - 7 * 86400_000;
    let ref1d: SlotPoint | null = null;
    let best1d = Infinity;
    let ref7d: SlotPoint | null = null;
    let best7d = Infinity;
    for (const pt of points) {
      const age = now - pt.t;
      if (age >= 12 * 3600_000 && age <= 36 * 3600_000) {
        const diff = Math.abs(pt.t - target24h);
        if (diff < best1d) {
          best1d = diff;
          ref1d = pt;
        }
      }
      if (age >= 4 * 86400_000 && age <= 8.5 * 86400_000) {
        const diff = Math.abs(pt.t - target7d);
        if (diff < best7d) {
          best7d = diff;
          ref7d = pt;
        }
      }
    }

    // Attach real per-vault 1D/7D TVL deltas, 1D USD flow, and 1D APY delta onto each live row.
    for (const row of currentRows) {
      const key = `${row.protocol}:${row.address}`;
      const r1 = ref1d?.byVault.get(key);
      if (r1 && r1.tvl > 0) {
        row.tvlChange1dPct = ((row.tvlUsd - r1.tvl) / r1.tvl) * 100;
        row.flow1dUsd = row.tvlUsd - r1.tvl;
        if (row.apyPct != null && r1.apy != null) {
          row.apyChange1dPp = row.apyPct - r1.apy;
        }
      }
      const r7 = ref7d?.byVault.get(key);
      if (r7 && r7.tvl > 0) {
        row.tvlChange7dPct = ((row.tvlUsd - r7.tvl) / r7.tvl) * 100;
      }
    }

    const series = points.map((p) => ({ t: p.t, v: p.total }));
    // Append current live total so the trailing point always matches the headline TVL.
    if (now - series[series.length - 1].t > 15 * 60_000) {
      series.push({ t: now, v: currentTotal });
    } else {
      series[series.length - 1] = { t: now, v: currentTotal };
    }

    const tvlChange1dPct =
      ref1d && ref1d.total > 0 ? ((currentTotal - ref1d.total) / ref1d.total) * 100 : null;

    return { tvlHistory: series, tvlChange1dPct };
  } catch {
    return { tvlHistory: [], tvlChange1dPct: null };
  }
}

let lastSnapshotAt = 0;

export type VaultProtocolFilter = "defindex" | "upshift" | "untangled" | "sentora";

async function fetchVaults(): Promise<{
  rows: VaultRow[];
  sources: Record<string, string>;
  updatedAt: number;
  tvlHistory: { t: number; v: number }[];
  tvlChange1dPct: number | null;
}> {
  const rows: VaultRow[] = [];
  const sources: Record<string, string> = {};
  const now = Date.now();
  // Merkl incentives cover Upshift and the Sentora share vault; fetched once per build.
  const merkl = merklStellar();

  try {
    const cat = await defindexCatalog();
    for (const v of cat.vaults) {
      const r = defindexRow(v);
      if (r) rows.push(r);
    }
    sources.defindex = `chain: ${cat.vaults.length}/${cat.total} vaults read${cat.failed ? `, ${cat.failed} unreadable` : ""}`;
  } catch (e) {
    console.error(`[vaults] defindex catalogue failed: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`);
    sources.defindex = "error";
  }

  try {
    const opps = await merkl;
    const upshiftCodes = [...new Set(UPSHIFT_VAULTS.map((v) => v.assetCode))];
    const { prices: upx } = await livePrices(upshiftCodes);
    for (const v of UPSHIFT_VAULTS) {
      try {
        const [supplyRaw, assetsRaw] = await Promise.all([
          withRetry(() => sorobanView(v.address, "total_supply")),
          withRetry(() => sorobanView(v.address, "total_assets")),
        ]);
        const supply = toNum(supplyRaw);
        const assets = toNum(assetsRaw);
        const px = upx[v.assetCode] ?? (v.assetCode === "USDC" ? 1 : null);
        const tvl = assets != null && px != null ? baseToTokens(String(Math.floor(assets)), v.assetDecimals) * px : null;
        const opp = opps[v.address];
        let apy = merklAprOf(opp);
        let apySource: "advertised" | "snapshot" | null = apy != null ? "advertised" : null;
        if (apy == null) {
          const { vaultHistory } = await import("./august.js");
          const hist = await vaultHistory(v.address).catch(() => null);
          const realized = hist?.ownApy7d ?? hist?.ownApy30d ?? null;
          if (realized != null && Number.isFinite(realized) && realized > 0) {
            apy = realized;
            apySource = "snapshot";
          }
        }
        let liq: number | null = null;
        try {
          const sdk = await import("@stellar/stellar-sdk");
          const local = await withRetry(() =>
            sorobanView(v.asset, "balance", [sdk.Address.fromString(v.address).toScVal()]),
          );
          const lb = toNum(local);
          if (lb != null && px != null) liq = baseToTokens(String(Math.floor(lb)), v.assetDecimals) * px;
        } catch {
          /* stays null */
        }
        if (!listable(tvl)) continue;
        rows.push({
          protocol: "upshift",
          address: v.address,
          name: v.name,
          symbol: v.symbol,
          asset: v.asset,
          assetCode: v.assetCode,
          assetDecimals: v.assetDecimals,
          tvlUsd: tvl,
          apyPct: apy,
          apySource,
          liquidityUsd: liq,
          curator: v.curator,
          withdrawalDays: v.withdrawalDays,
          updatedAt: now,
        });
      } catch (e) {
        console.error(`[vaults] upshift skip ${v.address}: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`);
      }
    }
    sources.upshift = "live";
  } catch {
    sources.upshift = "error";
  }

  sources.untangled = "pending-registry (address unpublished)";

  // Sentora: incentivized deposit vaults (principal on chain, curator-quoted APY) + the sentUSDC share vault.
  try {
    const { sentoraRows } = await import("./sentora.js");
    const { prices } = await livePrices(["XLM", "USDC", "PYUSD"]);
    const opps = await merkl;
    const apr: Record<string, number | null> = {};
    for (const [k, o] of Object.entries(opps)) apr[k] = merklAprOf(o);
    rows.push(...((await sentoraRows(prices, apr)) as VaultRow[]));
    sources.sentora = "live";
  } catch {
    sources.sentora = "error";
  }

  // A source that failed this round keeps its last good rows instead of vanishing from the list,
  // and any vault whose APY transiently dropped to null keeps its last cached APY.
  const failed = (["defindex", "upshift", "sentora"] as const).filter(
    (p) => sources[p] === "error" || !rows.some((r) => r.protocol === p),
  );
  const missingApy = rows.some((r) => r.apyPct == null);
  if (failed.length || missingApy) {
    const prev = await cacheGet<{ rows: VaultRow[] }>(KEYS.vaultsRows).catch(() => null);
    if (prev?.rows?.length) {
      for (const p of failed) rows.push(...prev.rows.filter((r) => r.protocol === p));
      if (missingApy) {
        const prevByKey = new Map(prev.rows.map((r) => [`${r.protocol}:${r.address}`, r]));
        for (const r of rows) {
          if (r.apyPct != null) continue;
          const old = prevByKey.get(`${r.protocol}:${r.address}`);
          if (old?.apyPct != null && Number.isFinite(old.apyPct)) {
            r.apyPct = old.apyPct;
            r.apySource = old.apySource ?? null;
          }
        }
      }
    }
  }

  const hasAllProtocols = (["defindex", "upshift", "sentora"] as const).every((p) =>
    rows.some((r) => r.protocol === p),
  );
  if (Date.now() - lastSnapshotAt > SNAPSHOT_INTERVAL_MS && rows.length > 0 && hasAllProtocols) {
    lastSnapshotAt = Date.now();
    await snapshotRows(rows);
  }
  const { tvlHistory, tvlChange1dPct } = await aggregateVaultTvlHistory(rows, now);
  return { rows, sources, updatedAt: now, tvlHistory, tvlChange1dPct };
}

export async function getVaults(fresh = false, protocol?: VaultProtocolFilter) {
  if (fresh) {
    // Explicit refresh rebuilds now (withCache would serve a fresh entry).
    const v = await fetchVaults();
    await cacheSet(KEYS.vaultsRows, v, TTL_MS).catch(() => {});
    const rows = protocol ? v.rows.filter((r) => r.protocol === protocol) : v.rows;
    const hist = protocol ? await aggregateVaultTvlHistory(rows, v.updatedAt, protocol) : { tvlHistory: v.tvlHistory, tvlChange1dPct: v.tvlChange1dPct };
    return { rows, sources: v.sources, updatedAt: v.updatedAt, ...hist, cached: false, stale: undefined };
  }
  const out = await withCache(KEYS.vaultsRows, TTL_MS, () => fetchVaults(), { swr: true });
  const v = out.value as {
    rows: VaultRow[];
    sources: Record<string, string>;
    updatedAt: number;
    tvlHistory?: { t: number; v: number }[];
    tvlChange1dPct?: number | null;
  } | null;
  if (!v) return { rows: [], sources: {}, updatedAt: Date.now(), tvlHistory: [], tvlChange1dPct: null, cached: out.cached, stale: true };
  const rows = protocol ? v.rows.filter((r) => r.protocol === protocol) : v.rows;
  const hist = protocol
    ? await aggregateVaultTvlHistory(rows, v.updatedAt, protocol)
    : { tvlHistory: v.tvlHistory ?? [], tvlChange1dPct: v.tvlChange1dPct ?? null };
  return { rows, sources: v.sources, updatedAt: v.updatedAt, ...hist, cached: out.cached, stale: out.stale || undefined };
}
