// Price charts from Horizon trade aggregations (classic order book + AMM trades, free, no key).
// Any classic asset can be charted against any other; USD charts use Circle USDC, routing through
// XLM when an asset has no direct USDC market. Buckets without trades are forward-filled.

import { cacheGetEntry, withCache } from "@seidar/cache";
import { horizonUrl } from "./net.js";
import { priceHistory } from "./prices.js";

export type ChartRange = "1h" | "1d" | "7d" | "14d" | "30d" | "90d" | "1y";
export type ChartPoint = { t: number; px: number };
export type AssetRef = { code: string; issuer: string | null };

const USDC: AssetRef = { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" };
const XLM: AssetRef = { code: "XLM", issuer: null };
const XLM_SAC = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

// Horizon only accepts these resolutions; long ranges page through 200-bucket pages.
const RANGES: Record<ChartRange, { res: number; buckets: number; ttl: number }> = {
  "1h": { res: 60_000, buckets: 60, ttl: 2 * 60_000 },
  "1d": { res: 900_000, buckets: 96, ttl: 5 * 60_000 },
  "7d": { res: 3_600_000, buckets: 168, ttl: 15 * 60_000 },
  "14d": { res: 3_600_000, buckets: 336, ttl: 30 * 60_000 },
  "30d": { res: 3_600_000, buckets: 360, ttl: 45 * 60_000 },
  "90d": { res: 86_400_000, buckets: 90, ttl: 2 * 3_600_000 },
  "1y": { res: 86_400_000, buckets: 365, ttl: 4 * 3_600_000 },
};

export const isChartRange = (r: string): r is ChartRange => r in RANGES;

const isNative = (a: AssetRef) => !a.issuer && a.code.toUpperCase() === "XLM";
const sameAsset = (a: AssetRef, b: AssetRef) =>
  a.code.toUpperCase() === b.code.toUpperCase() && (a.issuer ?? null) === (b.issuer ?? null);

/** "native", "XLM", or "CODE:ISSUER". */
export function parseAsset(s: string): AssetRef | null {
  const v = s.trim();
  if (!v) return null;
  if (/^(native|xlm)$/i.test(v) || v === XLM_SAC || v.toUpperCase() === `XLM:${XLM_SAC}` || v.toUpperCase() === `XLM-${XLM_SAC}`) return XLM;
  const [code, issuer] = v.split(":");
  if (!/^[A-Za-z0-9]{1,12}$/.test(code ?? "") || !/^G[A-Z2-7]{55}$/.test(issuer ?? "")) return null;
  return { code, issuer };
}

function assetParams(prefix: "base" | "counter", a: AssetRef): string {
  if (isNative(a)) return `${prefix}_asset_type=native`;
  const type = a.code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  return `${prefix}_asset_type=${type}&${prefix}_asset_code=${a.code}&${prefix}_asset_issuer=${a.issuer}`;
}

class HorizonRateLimitError extends Error {}
let horizonBlockedUntil = 0;

async function getJson(url: string, tries = 2): Promise<unknown> {
  if (Date.now() < horizonBlockedUntil) throw new HorizonRateLimitError("horizon 429 cooldown");
  for (let i = 0; ; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8_000);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
      if (r.ok) return await r.json();
      if (r.status === 429) {
        const ra = Number(r.headers.get("retry-after") ?? "60");
        const waitMs = Math.max(30_000, Math.min(180_000, (Number.isFinite(ra) && ra > 0 ? ra : 60) * 1000));
        horizonBlockedUntil = Date.now() + waitMs;
        throw new HorizonRateLimitError("horizon 429");
      }
      if (r.status < 500 || i >= tries - 1) throw new Error(`horizon ${r.status}`);
    } catch (e) {
      if (e instanceof HorizonRateLimitError || i >= tries - 1) throw e;
    } finally {
      clearTimeout(t);
    }
    await new Promise((res) => setTimeout(res, 500));
  }
}

type Agg = { timestamp: string | number; close: string; avg?: string; base_volume: string; counter_volume?: string };

/** Raw close prices and traded volumes of `base` in units of `counter`, oldest first, only buckets that traded. */
async function rawPair(base: AssetRef, counter: AssetRef, range: ChartRange): Promise<{ points: ChartPoint[]; counterVolume: number }> {
  const { res, buckets } = RANGES[range];
  const end = Math.ceil(Date.now() / res) * res;
  const start = end - res * buckets;
  const points: ChartPoint[] = [];
  let counterVolume = 0;
  let url: string | null =
    `${horizonUrl()}/trade_aggregations?${assetParams("base", base)}&${assetParams("counter", counter)}` +
    `&resolution=${res}&start_time=${start}&end_time=${end}&limit=200&order=asc`;
  for (let page = 0; url && page < 5; page++) {
    const j = (await getJson(url)) as { _embedded?: { records?: Agg[] }; _links?: { next?: { href?: string } } };
    const recs = j._embedded?.records ?? [];
    for (const r of recs) {
      // Volume-weighted average per bucket: thin markets bounce between bid and ask on "close".
      const px = Number(r.avg ?? r.close);
      if (px > 0) points.push({ t: Number(r.timestamp), px });
      const cv = Number(r.counter_volume ?? 0);
      if (Number.isFinite(cv) && cv > 0) counterVolume += cv;
    }
    url = recs.length === 200 ? (j._links?.next?.href ?? null) : null;
  }
  return { points, counterVolume };
}

/** Fill every bucket of the range, carrying the last traded price forward (and the first one back). */
function fill(points: ChartPoint[], range: ChartRange): ChartPoint[] {
  if (points.length === 0) return [];
  const { res, buckets } = RANGES[range];
  const end = Math.floor(Date.now() / res) * res;
  const start = end - res * (buckets - 1);
  const out: ChartPoint[] = [];
  let i = 0;
  let last = points[0].px;
  for (let t = start; t <= end; t += res) {
    while (i < points.length && points[i].t <= t) last = points[i++].px;
    out.push({ t, px: last });
  }
  return out;
}

const BINANCE_PAIR: Record<string, string> = {
  XLM: "XLMUSDT",
  BTC: "BTCUSDT",
  WBTC: "BTCUSDT",
  CBBTC: "BTCUSDT",
  ETH: "ETHUSDT",
  WETH: "ETHUSDT",
  WSTETH: "ETHUSDT",
  WEETH: "ETHUSDT",
  XRP: "XRPUSDT",
  EURC: "EURUSDT",
};

const BINANCE_CFG: Record<ChartRange, { interval: string; limit: number }> = {
  "1h": { interval: "1m", limit: 60 },
  "1d": { interval: "15m", limit: 96 },
  "7d": { interval: "1h", limit: 168 },
  "14d": { interval: "1h", limit: 336 },
  "30d": { interval: "1h", limit: 720 },
  "90d": { interval: "1d", limit: 90 },
  "1y": { interval: "1d", limit: 365 },
};

const CG_ID: Record<string, string> = {
  XLM: "stellar",
  EURC: "euro-coin",
  AQUA: "aquarius",
  BLND: "blend",
  BTC: "bitcoin",
  WBTC: "bitcoin",
  CBBTC: "bitcoin",
  ETH: "ethereum",
  WETH: "ethereum",
  WSTETH: "ethereum",
  WEETH: "ethereum",
  XRP: "ripple",
  USDC: "usd-coin",
  USDT0: "tether",
  PYUSD: "paypal-usd",
};

const CG_DAYS: Record<ChartRange, number> = {
  "1h": 1,
  "1d": 1,
  "7d": 7,
  "14d": 14,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};

async function fetchExtJson(url: string, timeoutMs = 4_500): Promise<unknown> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`http ${r.status}`);
  return r.json();
}

async function binancePoints(code: string, range: ChartRange): Promise<ChartPoint[]> {
  const symbol = BINANCE_PAIR[code.toUpperCase()];
  if (!symbol) return [];
  const { interval, limit } = BINANCE_CFG[range];
  const { value } = await withCache(
    `chart:bn:${symbol}:${range}`,
    RANGES[range].ttl,
    async () => {
      const rows = (await fetchExtJson(
        `https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
      )) as unknown[][];
      const pts = (Array.isArray(rows) ? rows : [])
        .map((k) => ({ t: Number(k[0]), px: Number(k[4]) }))
        .filter((p) => Number.isFinite(p.t) && p.px > 0)
        .sort((a, b) => a.t - b.t);
      if (pts.length < 2) throw new Error("empty");
      return pts;
    },
    { swr: true },
  );
  return value ?? [];
}

async function coingeckoPoints(code: string, range: ChartRange): Promise<ChartPoint[]> {
  const id = CG_ID[code.toUpperCase()];
  if (!id) return [];
  const days = CG_DAYS[range];
  const { value } = await withCache(
    `chart:cg:${id}:${days}`,
    Math.max(10 * 60_000, RANGES[range].ttl),
    async () => {
      const body = (await fetchExtJson(
        `https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=${days}`,
      )) as { prices?: [number, number][] };
      const pts = (body.prices ?? [])
        .map(([t, px]) => ({ t: Number(t), px: Number(px) }))
        .filter((p) => Number.isFinite(p.t) && p.px > 0)
        .sort((a, b) => a.t - b.t);
      if (pts.length < 2) throw new Error("empty");
      return pts;
    },
    { swr: true },
  );
  if (!value?.length) return [];
  const { res, buckets } = RANGES[range];
  const cutoff = Date.now() - res * buckets;
  const sliced = value.filter((p) => p.t >= cutoff - res);
  return sliced.length >= 2 ? sliced : value;
}

async function stellarExpertPoints(base: AssetRef, range: ChartRange): Promise<ChartPoint[]> {
  if (range === "1h") return [];
  const seId = isNative(base) ? "XLM" : `${encodeURIComponent(base.code)}-${base.issuer}`;
  const { value } = await withCache(
    `chart:se:${seId}`,
    15 * 60_000,
    async () => {
      const body = (await fetchExtJson(
        `https://api.stellar.expert/explorer/public/asset/${seId}`,
      )) as { price7d?: [number, number][] };
      const pts = (body.price7d ?? [])
        .map(([sec, px]) => ({ t: Number(sec) * 1000, px: Number(px) }))
        .filter((p) => Number.isFinite(p.t) && p.px > 0)
        .sort((a, b) => a.t - b.t);
      if (pts.length < 2) throw new Error("empty");
      return pts;
    },
    { swr: true },
  );
  if (!value || value.length < 2) return [];
  const { res, buckets } = RANGES[range];
  const cutoff = Date.now() - res * buckets;
  const recent = value.filter((p) => p.t >= cutoff - 86_400_000);
  return recent.length >= 2 ? recent : value.slice(-Math.min(value.length, 7));
}

async function snapshotPoints(code: string, range: ChartRange): Promise<ChartPoint[]> {
  const { res, buckets } = RANGES[range];
  const h = await priceHistory(code, Math.min(800, buckets)).catch(() => null);
  if (!h || !h.ok || h.points.length < 2) return [];
  const cutoff = Date.now() - res * buckets;
  const filtered = h.points.filter((p) => p.t >= cutoff - res);
  return filtered.length >= 2 ? filtered : [];
}

async function fallbackUsdPoints(base: AssetRef, range: ChartRange): Promise<ChartPoint[]> {
  const bn = await binancePoints(base.code, range).catch(() => []);
  if (bn.length >= 2) return bn;
  const cg = await coingeckoPoints(base.code, range).catch(() => []);
  if (cg.length >= 2) return cg;
  const se = await stellarExpertPoints(base, range).catch(() => []);
  if (se.length >= 2) return se;
  return snapshotPoints(base.code, range).catch(() => []);
}

async function pair(
  base: AssetRef,
  counter: AssetRef,
  range: ChartRange,
): Promise<{ points: ChartPoint[]; volumeUsd: number | null; upstreamError?: boolean }> {
  if (sameAsset(base, counter)) {
    const { res, buckets } = RANGES[range];
    const end = Math.floor(Date.now() / res) * res;
    return {
      points: Array.from({ length: buckets }, (_, k) => ({ t: end - res * (buckets - 1 - k), px: 1 })),
      volumeUsd: null,
    };
  }
  let direct: { points: ChartPoint[]; counterVolume: number } = { points: [], counterVolume: 0 };
  let horizonError = false;
  try {
    direct = await rawPair(base, counter, range);
  } catch {
    horizonError = true;
  }
  // A thin direct market (few traded buckets) routes through XLM instead, when Horizon succeeded cleanly.
  const thin = !horizonError && direct.points.length < RANGES[range].buckets * 0.15;
  if (thin && !isNative(base) && !isNative(counter)) {
    const [a, b] = await Promise.all([
      rawPair(base, XLM, range).catch(() => ({ points: [] as ChartPoint[], counterVolume: 0 })),
      rawPair(XLM, counter, range).catch(() => ({ points: [] as ChartPoint[], counterVolume: 0 })),
    ]);
    if (a.points.length > direct.points.length && b.points.length > 0) {
      const fa = fill(a.points, range);
      const fb = fill(b.points, range);
      const xlmUsd = fb[fb.length - 1]?.px ?? 0;
      const vol = sameAsset(counter, USDC) && xlmUsd > 0 ? a.counterVolume * xlmUsd : null;
      return {
        points: fa.map((p, k) => ({ t: p.t, px: p.px * (fb[k]?.px ?? 0) })).filter((p) => p.px > 0),
        volumeUsd: vol,
      };
    }
  }
  const directFilled = fill(direct.points, range);
  if (directFilled.length >= 2) {
    return {
      points: directFilled,
      volumeUsd: sameAsset(counter, USDC) ? direct.counterVolume : null,
    };
  }
  if (sameAsset(counter, USDC)) {
    const fb = await fallbackUsdPoints(base, range);
    if (fb.length >= 2) {
      return {
        points: fill(fb, range),
        volumeUsd: null,
      };
    }
  }
  return { points: [], volumeUsd: null, upstreamError: horizonError };
}

// Charts people actually look at are kept warm: every request is remembered for a day and the
// warmer refreshes it before it expires, so only a chart's very first view ever waits on Horizon.
const recent = new Map<string, { base: AssetRef; counter: AssetRef; range: ChartRange; at: number }>();

/** Refresh remembered charts (and common 1d/7d ones), pausing immediately if Horizon rate-limits. */
export async function warmCharts(): Promise<void> {
  if (Date.now() < horizonBlockedUntil) return;
  const now = Date.now();
  const common: AssetRef[] = [
    XLM,
    { code: "AQUA", issuer: "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA" },
    { code: "BLND", issuer: "GDJEHTBE6ZHUXSWFI642DCGLUOECLHPF3KSXHPXTSTJ7E3JF6MQ5EZYY" },
    { code: "EURC", issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2" },
  ];
  for (const a of common)
    for (const r of ["1d", "7d"] as ChartRange[]) {
      const k = `${a.code}:${a.issuer ?? "native"}:USDC:${USDC.issuer}:${r}`;
      if (!recent.has(k)) recent.set(k, { base: a, counter: USDC, range: r, at: now });
    }
  for (const [k, v] of recent) {
    if (now - v.at > 24 * 3600_000) {
      recent.delete(k);
      continue;
    }
    if (Date.now() < horizonBlockedUntil) break;
    await priceChart(v.base, v.range, v.counter, false).catch(() => null);
    await new Promise((res) => setTimeout(res, 250));
  }
}

async function loadChart(
  base: AssetRef,
  range: ChartRange,
  counter: AssetRef = USDC,
  remember = true,
): Promise<{ ok: true; points: ChartPoint[]; change: number | null; volumeUsd: number | null } | { ok: false; error: string }> {
  const id = `${base.code}:${base.issuer ?? "native"}:${counter.code}:${counter.issuer ?? "native"}:${range}`;
  const key = `chart3:${id}`;
  if (remember) recent.set(id, { base, counter, range, at: Date.now() });
  let lastError = "no-trades";
  const { value } = await withCache(
    key,
    RANGES[range].ttl,
    async () => {
      const res = await pair(base, counter, range);
      if (res.points.length < 2) {
        if (res.upstreamError) lastError = "upstream-unavailable";
        throw new Error(lastError);
      }
      return { points: res.points, volumeUsd: res.volumeUsd };
    },
    { swr: true },
  );
  let points = value?.points ?? [];
  let volumeUsd = value?.volumeUsd ?? null;
  if (points.length < 2) {
    const legacy = await cacheGetEntry<{ points?: ChartPoint[]; volumeUsd?: number | null } | ChartPoint[]>(`chart2:${id}`).catch(() => null);
    if (legacy?.value) {
      if (Array.isArray(legacy.value)) points = legacy.value;
      else if (Array.isArray(legacy.value.points)) {
        points = legacy.value.points;
        volumeUsd = legacy.value.volumeUsd ?? null;
      }
    }
  }
  if (points.length < 2) return { ok: false, error: lastError };
  // Extend trailing buckets forward to the current bucket without mutating cached points.

  const { res } = RANGES[range];
  const nowBucket = Math.floor(Date.now() / res) * res;
  const outPoints = points.slice();
  const tail = outPoints[outPoints.length - 1];
  if (tail && tail.t < nowBucket) {
    for (let t = tail.t + res; t <= nowBucket && outPoints.length < 1500; t += res) {
      outPoints.push({ t, px: tail.px });
    }
  }
  const firstOut = outPoints[0].px;
  const lastOut = outPoints[outPoints.length - 1].px;
  return { ok: true, points: outPoints, change: firstOut > 0 ? ((lastOut - firstOut) / firstOut) * 100 : null, volumeUsd };
}

/** Chart of `base` priced in `counter` (default USD via Circle USDC). Cached per range. */
export async function priceChart(
  base: AssetRef,
  range: ChartRange,
  counter: AssetRef = USDC,
  remember = true,
): Promise<{ ok: true; points: ChartPoint[]; change: number | null; volumeUsd: number | null } | { ok: false; error: string }> {
  const r = await loadChart(base, range, counter, remember);
  return r.ok ? { ok: true, points: r.points, change: r.change, volumeUsd: r.volumeUsd } : r;
}

/** % change over `range` for several assets at once (limited concurrency, Horizon friendly). */
export async function priceChanges(assets: AssetRef[], range: ChartRange): Promise<Record<string, number | null>> {
  const { changes } = await priceChangesAndVolumes(assets, range);
  return changes;
}

/** % change plus (for 1d) 24h DEX volume in USD across Horizon SDEX + Soroban AMMs. */
export async function priceChangesAndVolumes(
  assets: AssetRef[],
  range: ChartRange,
): Promise<{ changes: Record<string, number | null>; volumes?: Record<string, number | null> }> {
  const changes: Record<string, number | null> = {};
  const volumes: Record<string, number | null> | undefined = range === "1d" ? {} : undefined;
  const amm =
    range === "1d"
      ? await Promise.race([
          import("./dex-volume.js").then((m) => m.ammVolumes24h().catch(() => ({} as Record<string, number>))),
          new Promise<Record<string, number>>((res) => setTimeout(() => res({}), 5_000)),
        ])
      : {};
  const queue = [...assets];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let a = queue.shift(); a; a = queue.shift()) {
        const k = isNative(a) ? "native" : `${a.code}:${a.issuer}`;
        const r = await loadChart(a, range).catch(() => null);
        changes[k] = r && r.ok ? r.change : null;
        if (volumes) {
          let sdex = r && r.ok ? r.volumeUsd : null;
          if (sameAsset(a, USDC)) {
            const xlm = await loadChart(XLM, "1d", USDC, false).catch(() => null);
            sdex = xlm && xlm.ok ? xlm.volumeUsd : null;
          }
          const sac = await import("./dex-volume.js").then((m) => m.assetSacContract(a.code, a.issuer ?? null));
          const ammVol = sac ? (amm[sac] ?? null) : null;
          volumes[k] = sdex == null && ammVol == null ? null : (sdex ?? 0) + (ammVol ?? 0);
        }
      }
    }),
  );
  return volumes ? { changes, volumes } : { changes };
}
