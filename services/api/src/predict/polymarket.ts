/**
 * Polymarket Gamma + CLOB market discovery, orderbooks, price history,
 * L1 ClobAuth API-key derivation, and V2 EIP-712 Order signing & submission.
 */

import { createHmac } from "node:crypto";
import { withCache } from "@seidar/cache";
import { type Address, type Hex, zeroAddress } from "viem";
import {
  CLOB_API,
  CTF_EXCHANGE_V1,
  CTF_EXCHANGE_V2,
  GAMMA_API,
  NEG_RISK_CTF_EXCHANGE_V1,
  NEG_RISK_CTF_EXCHANGE_V2,
  POLYGON_CHAIN_ID,
  predictFeeBps,
} from "./constants.js";
import { privySignTypedData } from "./privy.js";
import { builderHeaders } from "./relayer.js";
import { livePrices } from "../prices.js";

export type NormalizedMarket = {
  id: string;
  question: string;
  groupItemTitle: string;
  slug: string;
  conditionId: string;
  outcomes: string[];
  outcomePrices: number[];
  clobTokenIds: string[];
  negRisk: boolean;
  acceptingOrders: boolean;
  closed: boolean;
  volumeNum: number;
  volume24hr: number;
  liquidityNum: number;
  bestBid: number | null;
  bestAsk: number | null;
  lastTradePrice: number | null;
  oneDayPriceChange: number | null;
  tickSize: number;
  minOrderSize: number;
  endDate: string | null;
  image: string | null;
  sportsMarketType?: string | null;
  line?: number | null;
  gameStartTime?: string | null;
  umaResolutionStatus?: string | null;
  umaResolutionStatuses?: string[];
  resolvedBy?: string | null;
  createdAt?: string | null;
  umaEndDate?: string | null;
  description?: string | null;
  automaticallyResolved?: boolean;
};

export type PredictTeamInfo = {
  name: string;
  abbr: string;
  logo: string | null;
  fallbackLogo?: string | null;
  color: string | null;
  record: string | null;
  league: string | null;
};

export type NormalizedEvent = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  image: string | null;
  icon: string | null;
  category: string;
  tags: string[];
  volume: number;
  volume24hr: number;
  liquidity: number;
  startDate: string | null;
  endDate: string | null;
  active: boolean;
  closed: boolean;
  negRisk: boolean;
  markets: NormalizedMarket[];
  marketCount?: number;
  primaryMarket: NormalizedMarket | null;
  featured?: boolean;
  gameStartTime?: string | null;
  score?: string | null;
  period?: string | null;
  elapsed?: string | null;
  live?: boolean;
  ended?: boolean;
  priceToBeat?: number | null;
  finalPrice?: number | null;
  seriesSlug?: string | null;
  sportSlug?: string | null;
  homeTeamName?: string | null;
  awayTeamName?: string | null;
  teams?: PredictTeamInfo[];
};

export type FastRound = {
  asset: "BTC" | "ETH" | "SOL" | "XRP";
  intervalSec: 300 | 900;
  intervalLabel: "5m" | "15m";
  slug: string;
  title: string;
  question: string;
  startTime: number;
  endTime: number;
  upPrice: number;
  downPrice: number;
  upTokenId: string;
  downTokenId: string;
  conditionId: string;
  marketId: string;
  negRisk: boolean;
  tickSize: number;
  minOrderSize: number;
  volume: number;
  image: string | null;
};

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x));
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function numOrNull(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function trimOrNull(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s.length > 0 ? s : null;
}

function normalizeMarket(raw: Record<string, unknown>): NormalizedMarket {
  const outcomes = parseJsonArray(raw.outcomes);
  const priceStrings = parseJsonArray(raw.outcomePrices);
  const clobTokenIds = parseJsonArray(raw.clobTokenIds);
  const outcomePrices = priceStrings.map((s) => {
    const n = Number(s);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
  });
  return {
    id: String(raw.id ?? ""),
    question: String(raw.question ?? raw.title ?? ""),
    groupItemTitle: String(raw.groupItemTitle ?? raw.question ?? ""),
    slug: String(raw.slug ?? ""),
    conditionId: String(raw.conditionId ?? ""),
    outcomes: outcomes.length ? outcomes : ["Yes", "No"],
    outcomePrices: outcomePrices.length ? outcomePrices : [0.5, 0.5],
    clobTokenIds,
    negRisk: Boolean(raw.negRisk),
    acceptingOrders: raw.acceptingOrders !== false,
    closed: Boolean(raw.closed),
    volumeNum: Number(raw.volumeNum ?? raw.volume ?? 0) || 0,
    volume24hr: Number(raw.volume24hr ?? 0) || 0,
    liquidityNum: Number(raw.liquidityNum ?? raw.liquidity ?? 0) || 0,
    bestBid: numOrNull(raw.bestBid),
    bestAsk: numOrNull(raw.bestAsk),
    lastTradePrice: numOrNull(raw.lastTradePrice),
    oneDayPriceChange: numOrNull(raw.oneDayPriceChange),
    tickSize: Number(raw.orderPriceMinTickSize ?? 0.01) || 0.01,
    minOrderSize: Number(raw.orderMinSize ?? 5) || 5,
    endDate: raw.endDate ? String(raw.endDate) : null,
    image: trimOrNull(raw.image) ?? trimOrNull(raw.icon),
    sportsMarketType: trimOrNull(raw.sportsMarketType),
    line: numOrNull(raw.line ?? raw.sportsLine),
    gameStartTime: trimOrNull(raw.gameStartTime) ?? trimOrNull(raw.eventStartTime),
    umaResolutionStatus: trimOrNull(raw.umaResolutionStatus),
    umaResolutionStatuses: parseJsonArray(raw.umaResolutionStatuses),
    resolvedBy: trimOrNull(raw.resolvedBy),
    createdAt: trimOrNull(raw.createdAt) ?? trimOrNull(raw.startDate),
    umaEndDate: trimOrNull(raw.umaEndDate),
    description: trimOrNull(raw.description),
    automaticallyResolved: Boolean(raw.automaticallyResolved),
  };
}

function extractTags(raw: Record<string, unknown>): { category: string; tags: string[] } {
  const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
  const tags = rawTags
    .map((t) => (typeof t === "string" ? t : String((t as { label?: string; slug?: string }).label ?? (t as { slug?: string }).slug ?? "")))
    .filter(Boolean);
  const cat = String(raw.category ?? tags[0] ?? "Trending");
  return { category: cat, tags };
}

const KNOWN_SPORT_SLUGS = new Set([
  "nfl",
  "nba",
  "mlb",
  "nhl",
  "cfb",
  "ncaa",
  "ncaab",
  "ncaaf",
  "cbb",
  "cwbb",
  "ufl",
  "cfl",
  "epl",
  "ucl",
  "uel",
  "elc",
  "efl",
  "lal",
  "bun",
  "ser",
  "fl1",
  "mls",
  "mex",
  "ligamx",
  "ned",
  "eredivisie",
  "fifa",
  "uefa",
  "copa",
  "laliga",
  "bundesliga",
  "seriea",
  "ligue1",
  "soccer",
  "ufc",
  "mma",
  "tennis",
  "f1",
  "cricket",
  "esports",
  "cs2",
  "csgo",
  "lol",
  "dota2",
  "val",
  "valorant",
  "cod",
  "rl",
  "golf",
  "boxing",
  "rugby",
  "basketball",
  "football",
  "wnba",
  "atp",
  "wta",
]);

function detectSportSlug(slug: string, seriesSlug: string | null, tags: string[]): string | null {
  const slugHead = slug.trim().toLowerCase().split("-")[0];
  if (slugHead && KNOWN_SPORT_SLUGS.has(slugHead)) {
    return slugHead;
  }
  if (seriesSlug) {
    const low = seriesSlug.toLowerCase();
    for (const s of KNOWN_SPORT_SLUGS) {
      if (low === s || low.startsWith(`${s}-`) || low.includes(`-${s}-`) || low.endsWith(`-${s}`)) {
        return s;
      }
    }
  }
  for (const tag of tags) {
    const parts = tag.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    for (const p of parts) {
      if (KNOWN_SPORT_SLUGS.has(p)) return p;
    }
  }
  return null;
}

function marketPriorityTier(m: NormalizedMarket, eventTitle: string): number {
  const smt = (m.sportsMarketType ?? "").toLowerCase();
  if (smt === "moneyline") return 0;
  if (smt) return 2;

  const o0 = (m.outcomes[0] ?? "").trim().toLowerCase();
  const o1 = (m.outcomes[1] ?? "").trim().toLowerCase();
  if ((o0 === "over" && o1 === "under") || (o0 === "under" && o1 === "over")) return 2;

  const text = `${m.groupItemTitle} ${m.question}`.toLowerCase();
  if (
    /\bspread\b|\bhandicap\b|\bo\/u\b|\btotals?\b|\bover\/under\b|\byards\b|\btouchdowns?\b|\bassists\b|\brebounds\b|[+-]\d+\.5/.test(
      text,
    )
  ) {
    return 2;
  }

  const isYesNo = o0 === "yes" && o1 === "no";
  const isUpDown = o0 === "up" && o1 === "down";
  if (!isYesNo && !isUpDown) return 1;

  if (/\s+(?:vs\.?|v\.?|[–—])\s+/i.test(eventTitle) && !/up\s+or\s+down/i.test(eventTitle)) {
    if (/\bdraw\b|\btie\b/.test(text)) return 1;
    const sides = eventTitle.split(/\s+(?:vs\.?|v\.?|[–—])\s+/i).map((s) => s.trim().toLowerCase());
    if (
      sides.some((side) =>
        side
          .split(/\s+/)
          .filter((w) => w.length >= 3)
          .some((tok) => text.includes(tok)),
      )
    ) {
      return 1;
    }
  }
  return 2;
}

function isFinalPeriod(period: string | null | undefined): boolean {
  if (!period) return false;
  return /^(final|ft|aet|pen|finished|ended|complete|full\s*time|f\/ot|f\/so|final\/ot|ot\s*final)/i.test(
    period.trim(),
  );
}

function normalizeEvent(raw: Record<string, unknown>): NormalizedEvent {
  const title = String(raw.title ?? "");
  const marketsRaw = Array.isArray(raw.markets) ? (raw.markets as Record<string, unknown>[]) : [];
  const periodStr = trimOrNull(raw.period);
  const eventEnded = Boolean(raw.closed) || Boolean(raw.ended) || isFinalPeriod(periodStr);
  const normalizedAll = marketsRaw.map(normalizeMarket);

  const openScore = (m: NormalizedMarket) => {
    if (m.closed) return 3;
    if (!m.acceptingOrders) return 2;
    const p0 = m.outcomePrices[0] ?? 0.5;
    const p1 = m.outcomePrices[1] ?? 1 - p0;
    const settled = (p0 >= 0.995 && p1 <= 0.005) || (p1 >= 0.995 && p0 <= 0.005);
    return settled ? 1 : 0;
  };

  const validMarkets = normalizedAll
    .filter((m) => m.clobTokenIds.length >= 2)
    .sort((a, b) => {
      const tierDiff = marketPriorityTier(a, title) - marketPriorityTier(b, title);
      if (tierDiff !== 0) return tierDiff;
      if (!eventEnded) {
        const os = openScore(a) - openScore(b);
        if (os !== 0) return os;
      }
      return b.volume24hr - a.volume24hr || b.volumeNum - a.volumeNum;
    });

  const topTierClosed =
    validMarkets.length > 0 &&
    marketPriorityTier(validMarkets[0], title) <= 1 &&
    validMarkets[0].closed;

  const openOnly = validMarkets.filter((m) => !m.closed);
  const allMarkets =
    eventEnded || topTierClosed
      ? validMarkets
      : openOnly.length > 0
        ? openOnly
        : validMarkets.length > 0
          ? validMarkets
          : normalizedAll;
  const { category, tags } = extractTags(raw);
  const meta =
    raw.eventMetadata && typeof raw.eventMetadata === "object"
      ? (raw.eventMetadata as Record<string, unknown>)
      : undefined;
  const slugStr = String(raw.slug ?? "");
  const seriesSlug = trimOrNull(raw.seriesSlug);
  const sportSlug = detectSportSlug(slugStr, seriesSlug, tags);
  const inlineTeams: PredictTeamInfo[] = Array.isArray(raw.teams)
    ? (raw.teams as Record<string, unknown>[])
        .filter((t) => t && typeof t === "object" && Boolean(trimOrNull(t.name)))
        .map((t) => ({
          name: String(t.name).trim(),
          abbr: trimOrNull(t.abbreviation ?? t.abbr) ?? "",
          logo: trimOrNull(t.logo ?? t.image),
          color: trimOrNull(t.color),
          record: trimOrNull(t.record),
          league: trimOrNull(t.league) ?? (sportSlug ? sportSlug.toUpperCase() : null),
        }))
    : [];
  const gameStartTime =
    trimOrNull(raw.gameStartTime) ??
    trimOrNull(raw.eventStartTime) ??
    trimOrNull(raw.startTime) ??
    trimOrNull(raw.eventDate) ??
    allMarkets.find((m) => m.gameStartTime)?.gameStartTime ??
    null;

  return {
    id: String(raw.id ?? ""),
    slug: slugStr,
    title,
    subtitle: raw.subtitle ? String(raw.subtitle) : null,
    description: String(raw.description ?? ""),
    image: raw.image ? String(raw.image) : null,
    icon: raw.icon ? String(raw.icon) : raw.image ? String(raw.image) : null,
    category,
    tags,
    volume: Number(raw.volume ?? 0) || 0,
    volume24hr: Number(raw.volume24hr ?? 0) || 0,
    liquidity: Number(raw.liquidity ?? 0) || 0,
    startDate: raw.startDate ? String(raw.startDate) : null,
    endDate: raw.endDate ? String(raw.endDate) : null,
    active: raw.active !== false,
    closed: Boolean(raw.closed),
    negRisk: Boolean(raw.negRisk),
    markets: allMarkets,
    primaryMarket: allMarkets[0] ?? null,
    featured: Boolean(raw.featured),
    gameStartTime,
    score: trimOrNull(raw.score),
    period: periodStr,
    elapsed: trimOrNull(raw.elapsed),
    live: Boolean(raw.live),
    ended: Boolean(raw.ended),
    priceToBeat: numOrNull(meta?.priceToBeat),
    finalPrice: numOrNull(meta?.finalPrice),
    seriesSlug,
    sportSlug,
    homeTeamName: trimOrNull(raw.homeTeamName ?? raw.homeTeam),
    awayTeamName: trimOrNull(raw.awayTeamName ?? raw.awayTeam),
    ...(inlineTeams.length > 0 ? { teams: inlineTeams } : {}),
  };
}

export async function checkGeoblock(): Promise<{ blocked: boolean; country?: string; region?: string; ip?: string }> {
  try {
    const res = await fetch("https://polymarket.com/api/geoblock", { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return { blocked: false };
    return (await res.json()) as { blocked: boolean; country?: string; region?: string; ip?: string };
  } catch {
    return { blocked: false };
  }
}

const CATEGORY_ALIAS: Record<string, string> = {
  culture: "pop-culture",
  "pop-culture": "pop-culture",
  tech: "tech",
  finance: "finance",
  politics: "politics",
  sports: "sports",
  crypto: "crypto",
  esports: "esports",
  geopolitics: "geopolitics",
  elections: "elections",
  economy: "economy",
  weather: "weather",
  mentions: "mentions",
  art: "art",
  iran: "iran",
};

function isSingleGameSports(ev: NormalizedEvent): boolean {
  const pm = ev.primaryMarket;
  if (!pm || pm.outcomes.length < 2) return false;
  const o0 = (pm.outcomes[0] ?? "").trim().toLowerCase();
  const o1 = (pm.outcomes[1] ?? "").trim().toLowerCase();
  const isYesNo = o0 === "yes" && o1 === "no";
  if (isYesNo) return false;
  const cat = ev.category.toLowerCase();
  return (
    cat.includes("sport") ||
    cat.includes("esport") ||
    Boolean(ev.sportSlug) ||
    ev.tags.some((t) => t.toLowerCase().includes("sport"))
  );
}

const lastGoodCategoryEvents = new Map<string, { events: NormalizedEvent[]; hasMore: boolean; nextOffset: number }>();

async function fetchGammaWithRetry(url: string, timeoutMs = 18_000): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok || r.status < 500 || attempt === 1) return r;
    } catch (e) {
      lastErr = e;
      if (attempt === 1) throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  throw lastErr instanceof Error ? lastErr : new Error("Gamma fetch failed");
}

function isMarketSettled(m: NormalizedMarket): boolean {
  const p0 = m.outcomePrices[0] ?? 0.5;
  const p1 = m.outcomePrices[1] ?? 1 - p0;
  return (p0 >= 0.995 && p1 <= 0.005) || (p1 >= 0.995 && p0 <= 0.005);
}

function isEventFinished(ev: NormalizedEvent): boolean {
  if (ev.closed || ev.ended || isFinalPeriod(ev.period)) return true;
  const pm = ev.primaryMarket;
  if (!pm) return true;
  if (pm.closed || (pm.umaResolutionStatus ?? "").trim().toLowerCase() === "resolved") return true;
  if (ev.markets.every((m) => m.closed || !m.acceptingOrders)) return true;

  const settled = isMarketSettled(pm);
  if (Boolean(ev.sportSlug) || isSingleGameSports(ev)) {
    if (!pm.acceptingOrders && (settled || pm.liquidityNum <= 0 || ev.liquidity <= 0)) return true;
    if (settled && pm.liquidityNum <= 0 && ev.liquidity <= 0) return true;
  } else {
    const p0 = pm.outcomePrices[0] ?? 0.5;
    const p1 = pm.outcomePrices[1] ?? 1 - p0;
    const hardSettled = (p0 >= 0.999 && p1 <= 0.001) || (p1 >= 0.999 && p0 <= 0.001);
    if (hardSettled && ev.liquidity <= 0 && pm.liquidityNum <= 0) return true;
  }
  return false;
}

export async function listPredictMarkets(params: {
  category?: string;
  tag?: string;
  q?: string;
  sort?: "volume24hr" | "volume" | "liquidity" | "endDate";
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(120, Math.max(1, Number(params.limit) || 36));
  const offset = Math.max(0, Number(params.offset) || 0);
  const sort = params.sort ?? "volume24hr";
  const category = (params.category ?? "all").trim().toLowerCase();
  const tag = (params.tag ?? "").trim().toLowerCase();
  const q = (params.q ?? "").trim().toLowerCase();
  const isFeedSpecial = !tag && (category === "all" || category === "trending" || category === "breaking" || category === "new");
  const tagSlug = tag || (!isFeedSpecial ? CATEGORY_ALIAS[category] ?? category : "");
  const effectiveOrder = category === "new" && !params.sort ? "id" : sort;

  if (offset >= 1200) {
    return { ok: true as const, events: [] as NormalizedEvent[], hasMore: false, nextOffset: offset };
  }

  const cacheKey = `predict:events:v7:${effectiveOrder}:${category}:${tag}:${q}:${limit}:${offset}`;
  type PageResult = { events: NormalizedEvent[]; hasMore: boolean; nextOffset: number };
  const res = await withCache<PageResult>(
    cacheKey,
    60_000,
    async () => {
      let rows: NormalizedEvent[] = [];
      let hasMore = false;
      let nextOffset = offset + limit;

      const buildTagEventsUrl = (slug: string, ord: string, lim: number, asc = false, off = offset) => {
        const u = new URL(`${GAMMA_API}/events`);
        u.searchParams.set("active", "true");
        u.searchParams.set("closed", "false");
        u.searchParams.set("archived", "false");
        u.searchParams.set("limit", String(lim));
        u.searchParams.set("offset", String(off));
        u.searchParams.set("order", ord);
        u.searchParams.set("ascending", asc ? "true" : "false");
        if (slug) u.searchParams.set("tag_slug", slug);
        return u.toString();
      };

      if (!tag && category === "trending" && !q) {
        const pageLim = 48;
        const genUrl = buildTagEventsUrl("", effectiveOrder, pageLim, false, offset);
        const featUrl = new URL(`${GAMMA_API}/events`);
        featUrl.searchParams.set("active", "true");
        featUrl.searchParams.set("closed", "false");
        featUrl.searchParams.set("archived", "false");
        featUrl.searchParams.set("featured", "true");
        featUrl.searchParams.set("order", effectiveOrder);
        featUrl.searchParams.set("ascending", "false");
        featUrl.searchParams.set("limit", "40");
        featUrl.searchParams.set("offset", "0");

        const [rFeat, rGen] = await Promise.all([
          offset === 0 ? fetchGammaWithRetry(featUrl.toString(), 18_000).catch(() => null) : Promise.resolve(null),
          fetchGammaWithRetry(genUrl, 18_000).catch(() => null),
        ]);
        if ((!rFeat || !rFeat.ok) && (!rGen || !rGen.ok)) {
          throw new Error(`Gamma /events answered ${rGen?.status ?? rFeat?.status ?? 502}`);
        }

        const cleanPool = (rawList: Record<string, unknown>[], forceFeatured?: boolean) =>
          rawList
            .map(normalizeEvent)
            .map((ev) => (forceFeatured ? { ...ev, featured: true } : ev))
            .filter(
              (ev) =>
                ev.markets.length > 0 &&
                ev.markets.some((m) => m.clobTokenIds.length >= 2) &&
                !/-updown-(5m|15m|1h|4h)-/i.test(ev.slug) &&
                !isEventFinished(ev),
            )
            .sort((a, b) => b.volume24hr - a.volume24hr || b.liquidity - a.liquidity);

        const featRaw = rFeat && rFeat.ok ? ((await rFeat.json()) as Record<string, unknown>[]) : [];
        const genRaw = rGen && rGen.ok ? ((await rGen.json()) as Record<string, unknown>[]) : [];
        const featEvents = cleanPool(featRaw, true);
        const genEvents = cleanPool(genRaw);

        const seen = new Set<string>();
        const curated: NormalizedEvent[] = [];
        let sportsGamesCount = 0;

        for (const ev of [...featEvents, ...genEvents]) {
          if (seen.has(ev.id)) continue;
          seen.add(ev.id);
          if (offset === 0 && isSingleGameSports(ev)) {
            if (sportsGamesCount >= 3) continue;
            sportsGamesCount += 1;
          }
          curated.push(ev);
        }
        rows = curated;
        hasMore = genRaw.length >= pageLim;
        nextOffset = offset + pageLim;
      } else if (!tag && category === "crypto" && !q) {
        if (offset === 0) {
          // Multi-query Crypto discovery on initial load
          const urls = [
            buildTagEventsUrl("crypto", "volume24hr", 100, false, 0),
            buildTagEventsUrl("crypto", "volume", 80, false, 0),
            buildTagEventsUrl("crypto", "startDate", 80, false, 0),
            buildTagEventsUrl("crypto-prices", "volume24hr", 80, false, 0),
            buildTagEventsUrl("pre-market", "volume24hr", 40, false, 0),
          ];
          const responses = await Promise.all(
            urls.map((url) => fetchGammaWithRetry(url, 18_000).catch(() => null)),
          );
          const batches = await Promise.all(
            responses.map(async (r) =>
              r && r.ok ? ((await r.json().catch(() => [])) as Record<string, unknown>[]) : [],
            ),
          );
          const seen = new Set<string>();
          const combined: NormalizedEvent[] = [];
          for (const batch of batches) {
            for (const raw of batch) {
              const ev = normalizeEvent(raw);
              if (!ev.id || seen.has(ev.id)) continue;
              if (
                ev.markets.length === 0 ||
                !ev.markets.some((m) => m.clobTokenIds.length >= 2) ||
                /-updown-(5m|15m)-/i.test(ev.slug) ||
                isEventFinished(ev)
              ) {
                continue;
              }
              seen.add(ev.id);
              combined.push(ev);
            }
          }
          combined.sort((a, b) => b.volume24hr - a.volume24hr || b.volume - a.volume || b.liquidity - a.liquidity);
          rows = combined;
          hasMore = (batches[0]?.length ?? 0) >= 100;
          nextOffset = 100;
        } else {
          const pageLim = 48;
          const r = await fetchGammaWithRetry(
            buildTagEventsUrl("crypto", "volume24hr", pageLim, false, offset),
            18_000,
          ).catch(() => null);
          const rawArr = r && r.ok ? ((await r.json().catch(() => [])) as Record<string, unknown>[]) : [];
          rows = rawArr
            .map(normalizeEvent)
            .filter(
              (ev) =>
                ev.markets.length > 0 &&
                ev.markets.some((m) => m.clobTokenIds.length >= 2) &&
                !/-updown-(5m|15m)-/i.test(ev.slug) &&
                !isEventFinished(ev),
            );
          hasMore = rawArr.length >= pageLim;
          nextOffset = offset + pageLim;
        }
      } else if (!tag && category === "politics" && !q) {
        // Politics includes Politics, Geopolitics, and Iran under one unified section.
        const pageLim = 40;
        const urls = [
          buildTagEventsUrl("politics", effectiveOrder, pageLim, effectiveOrder === "endDate", offset),
          buildTagEventsUrl("geopolitics", effectiveOrder, pageLim, effectiveOrder === "endDate", offset),
          ...(offset === 0 ? [buildTagEventsUrl("iran", effectiveOrder, 24, effectiveOrder === "endDate", 0)] : []),
        ];
        const responses = await Promise.all(
          urls.map((url) => fetchGammaWithRetry(url, 18_000).catch(() => null)),
        );
        const batches = await Promise.all(
          responses.map(async (r) =>
            r && r.ok ? ((await r.json().catch(() => [])) as Record<string, unknown>[]) : [],
          ),
        );
        const seen = new Set<string>();
        const combined: NormalizedEvent[] = [];
        for (const batch of batches) {
          for (const raw of batch) {
            const ev = normalizeEvent(raw);
            if (!ev.id || seen.has(ev.id)) continue;
            if (
              ev.markets.length === 0 ||
              !ev.markets.some((m) => m.clobTokenIds.length >= 2) ||
              isEventFinished(ev)
            ) {
              continue;
            }
            seen.add(ev.id);
            combined.push(ev);
          }
        }
        combined.sort((a, b) => b.volume24hr - a.volume24hr || b.volume - a.volume || b.liquidity - a.liquidity);
        rows = combined;
        hasMore = Math.max(batches[0]?.length ?? 0, batches[1]?.length ?? 0) >= pageLim;
        nextOffset = offset + pageLim;
      } else if (!tag && category === "culture" && !q) {
        // Culture includes Pop Culture and Art under one unified section.
        const pageLim = 48;
        const urls = [
          buildTagEventsUrl("pop-culture", effectiveOrder, pageLim, effectiveOrder === "endDate", offset),
          ...(offset === 0 ? [buildTagEventsUrl("art", effectiveOrder, 24, effectiveOrder === "endDate", 0)] : []),
        ];
        const responses = await Promise.all(
          urls.map((url) => fetchGammaWithRetry(url, 18_000).catch(() => null)),
        );
        const batches = await Promise.all(
          responses.map(async (r) =>
            r && r.ok ? ((await r.json().catch(() => [])) as Record<string, unknown>[]) : [],
          ),
        );
        const seen = new Set<string>();
        const combined: NormalizedEvent[] = [];
        for (const batch of batches) {
          for (const raw of batch) {
            const ev = normalizeEvent(raw);
            if (!ev.id || seen.has(ev.id)) continue;
            if (
              ev.markets.length === 0 ||
              !ev.markets.some((m) => m.clobTokenIds.length >= 2) ||
              isEventFinished(ev)
            ) {
              continue;
            }
            seen.add(ev.id);
            combined.push(ev);
          }
        }
        combined.sort((a, b) => b.volume24hr - a.volume24hr || b.volume - a.volume || b.liquidity - a.liquidity);
        rows = combined;
        hasMore = (batches[0]?.length ?? 0) >= pageLim;
        nextOffset = offset + pageLim;
      } else if (q) {
        const searchUrl = new URL(`${GAMMA_API}/public-search`);
        searchUrl.searchParams.set("q", q);
        searchUrl.searchParams.set("events_status", "active");
        searchUrl.searchParams.set("limit_per_type", "30");

        const u = new URL(`${GAMMA_API}/events`);
        u.searchParams.set("active", "true");
        u.searchParams.set("closed", "false");
        u.searchParams.set("archived", "false");
        u.searchParams.set("limit", "100");
        u.searchParams.set("offset", String(offset));
        u.searchParams.set("order", effectiveOrder);
        u.searchParams.set("ascending", effectiveOrder === "endDate" ? "true" : "false");

        const [rSearch, rEvents] = await Promise.all([
          offset === 0 ? fetchGammaWithRetry(searchUrl.toString(), 12_000).catch(() => null) : Promise.resolve(null),
          fetchGammaWithRetry(u.toString(), 15_000).catch(() => null),
        ]);

        const rawSearchEvents: Record<string, unknown>[] = [];
        if (rSearch && rSearch.ok) {
          try {
            const sj = (await rSearch.json()) as { events?: unknown } | unknown[];
            const evList = Array.isArray(sj) ? sj : Array.isArray((sj as { events?: unknown })?.events) ? ((sj as { events: unknown[] }).events) : [];
            for (const item of evList) {
              if (item && typeof item === "object") rawSearchEvents.push(item as Record<string, unknown>);
            }
          } catch {
            // ignore malformed search payload
          }
        }
        const rawPoolEvents: Record<string, unknown>[] =
          rEvents && rEvents.ok ? ((await rEvents.json().catch(() => [])) as Record<string, unknown>[]) : [];

        const seenIds = new Set<string>();
        const combined: NormalizedEvent[] = [];
        for (const raw of [...rawSearchEvents, ...rawPoolEvents]) {
          const ev = normalizeEvent(raw);
          if (!ev.id || seenIds.has(ev.id)) continue;
          if (ev.markets.length === 0 || !ev.markets.some((m) => m.clobTokenIds.length >= 2) || isEventFinished(ev)) {
            continue;
          }
          seenIds.add(ev.id);
          combined.push(ev);
        }

        const words = q.split(/\s+/).filter(Boolean);
        const matchesEvent = (ev: NormalizedEvent) => {
          const hay = [
            ev.title,
            ev.subtitle ?? "",
            ev.description,
            ev.category,
            ev.slug,
            ev.homeTeamName ?? "",
            ev.awayTeamName ?? "",
            ...ev.tags,
            ...ev.markets.flatMap((m) => [m.question, m.groupItemTitle, ...m.outcomes]),
          ]
            .join(" ")
            .toLowerCase();
          return words.every((w) => hay.includes(w));
        };

        const searchIdSet = new Set(rawSearchEvents.map((r) => String(r.id ?? "")));
        rows = combined.filter((ev) => searchIdSet.has(ev.id) || matchesEvent(ev));

        if (!isFeedSpecial) {
          const needle = category === "pop-culture" ? "culture" : category;
          rows = rows.filter(
            (ev) =>
              ev.category.toLowerCase().includes(needle) ||
              ev.tags.some((t) => t.toLowerCase().includes(needle)) ||
              ev.title.toLowerCase().includes(needle) ||
              (category === "sports" && Boolean(ev.sportSlug)),
          );
        }
        hasMore = false;
        nextOffset = offset + 100;
      } else {
        const fetchLim = Math.min(80, Math.max(limit + 12, 48));
        const r = await fetchGammaWithRetry(
          buildTagEventsUrl(tagSlug, effectiveOrder, fetchLim, effectiveOrder === "endDate", offset),
          18_000,
        ).catch(() => null);
        const rawArr = r && r.ok ? ((await r.json().catch(() => [])) as Record<string, unknown>[]) : [];
        rows = rawArr
          .map(normalizeEvent)
          .filter(
            (ev) =>
              ev.markets.length > 0 &&
              ev.markets.some((m) => m.clobTokenIds.length >= 2) &&
              !/-updown-(5m|15m)-/i.test(ev.slug) &&
              !isEventFinished(ev),
          );

        if (category === "breaking" && !tag) {
          rows.sort((a, b) => {
            const da = Math.abs(a.primaryMarket?.oneDayPriceChange ?? 0);
            const db = Math.abs(b.primaryMarket?.oneDayPriceChange ?? 0);
            return db - da || b.volume24hr - a.volume24hr;
          });
        }

        hasMore = rawArr.length >= fetchLim;
        nextOffset = offset + fetchLim;

        // Backfill via public-search and general pool ONLY on page 0 if a tag returned few or no events
        if (offset === 0 && rows.length < 8 && !isFeedSpecial) {
          const needle = tag || (category === "pop-culture" || category === "culture" ? "culture" : category);
          const searchUrl = new URL(`${GAMMA_API}/public-search`);
          searchUrl.searchParams.set("q", needle.replace(/-/g, " "));
          searchUrl.searchParams.set("events_status", "active");
          searchUrl.searchParams.set("limit_per_type", "36");

          const [rSearch, fb] = await Promise.all([
            fetchGammaWithRetry(searchUrl.toString(), 12_000).catch(() => null),
            fetchGammaWithRetry(
              `${GAMMA_API}/events?active=true&closed=false&archived=false&limit=80&order=${encodeURIComponent(effectiveOrder)}&ascending=false`,
              15_000,
            ).catch(() => null),
          ]);

          const seen = new Set<string>(rows.map((e) => e.id));
          if (rSearch && rSearch.ok) {
            try {
              const sj = (await rSearch.json()) as { events?: unknown } | unknown[];
              const evList = Array.isArray(sj)
                ? sj
                : Array.isArray((sj as { events?: unknown })?.events)
                  ? (sj as { events: unknown[] }).events
                  : [];
              for (const item of evList) {
                if (!item || typeof item !== "object") continue;
                const ev = normalizeEvent(item as Record<string, unknown>);
                if (
                  ev.id &&
                  !seen.has(ev.id) &&
                  ev.markets.length > 0 &&
                  ev.markets.some((m) => m.clobTokenIds.length >= 2) &&
                  !isEventFinished(ev)
                ) {
                  seen.add(ev.id);
                  rows.push(ev);
                }
              }
            } catch {
              // ignore
            }
          }

          if (fb && fb.ok) {
            const pool = ((await fb.json()) as Record<string, unknown>[])
              .map(normalizeEvent)
              .filter(
                (ev) =>
                  ev.id &&
                  !seen.has(ev.id) &&
                  ev.markets.length > 0 &&
                  ev.markets.some((m) => m.clobTokenIds.length >= 2) &&
                  !isEventFinished(ev),
              )
              .filter(
                (ev) =>
                  ev.category.toLowerCase().includes(needle) ||
                  ev.tags.some((t) => t.toLowerCase().includes(needle)) ||
                  ev.title.toLowerCase().includes(needle) ||
                  ev.description.toLowerCase().includes(needle) ||
                  (category === "sports" && Boolean(ev.sportSlug)),
              );
            for (const ev of pool) {
              seen.add(ev.id);
              rows.push(ev);
            }
          }
        }
      }

      if (!q && !tag && offset === 0 && rows.length === 0) {
        throw new Error(`No ${category} markets returned`);
      }

      const maxReturn = offset === 0 && category === "crypto" ? Math.max(limit, 100) : Math.max(limit, 48);
      const slimmed = rows.slice(0, maxReturn).map((ev) => ({
        ...ev,
        description: ev.description.length > 260 ? `${ev.description.slice(0, 260)}…` : ev.description,
        marketCount: ev.markets.length,
        markets: ev.markets.slice(0, 6),
      }));
      const page: PageResult = { events: slimmed, hasMore, nextOffset };
      if (slimmed.length > 0) {
        lastGoodCategoryEvents.set(cacheKey, page);
      }
      return page;
    },
    { swr: true },
  );

  if (res.value && (res.value.events.length > 0 || offset > 0 || Boolean(q) || Boolean(tag))) {
    return {
      ok: true as const,
      events: res.value.events,
      hasMore: res.value.hasMore,
      nextOffset: res.value.nextOffset,
    };
  }
  if (!q && !tag && offset === 0) {
    const stale = lastGoodCategoryEvents.get(cacheKey);
    if (stale && stale.events.length > 0) {
      return { ok: true as const, ...stale };
    }
    return {
      ok: false as const,
      events: [] as NormalizedEvent[],
      hasMore: false,
      nextOffset: 0,
      error: "Could not load markets from Polymarket right now.",
    };
  }
  return { ok: true as const, events: [] as NormalizedEvent[], hasMore: false, nextOffset: offset };
}

/** Pre-warms trending, sports & fast crypto markets into memory cache so cold page loads hit warm cache. */
export async function warmPredict() {
  await Promise.allSettled([
    listPredictMarkets({ category: "trending", sort: "volume24hr", limit: 24 }),
    listPredictMarkets({ category: "sports", sort: "volume24hr", limit: 24 }),
    listFastCryptoMarkets(),
  ]);
}

const lastGoodFastRounds = new Map<string, FastRound>();

/** Discovers live Polymarket 5m and 15m Up/Down crypto rounds across BTC, ETH, SOL, XRP. */
export async function listFastCryptoMarkets() {
  const res = await withCache(
    "predict:fast:rounds",
    3_500,
    async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const configs: Array<{ asset: "BTC" | "ETH" | "SOL" | "XRP"; slugPrefix: string; intervalSec: 300 | 900; label: "5m" | "15m" }> = [
        { asset: "BTC", slugPrefix: "btc-updown-5m", intervalSec: 300, label: "5m" },
        { asset: "ETH", slugPrefix: "eth-updown-5m", intervalSec: 300, label: "5m" },
        { asset: "SOL", slugPrefix: "sol-updown-5m", intervalSec: 300, label: "5m" },
        { asset: "XRP", slugPrefix: "xrp-updown-5m", intervalSec: 300, label: "5m" },
        { asset: "BTC", slugPrefix: "btc-updown-15m", intervalSec: 900, label: "15m" },
        { asset: "ETH", slugPrefix: "eth-updown-15m", intervalSec: 900, label: "15m" },
        { asset: "SOL", slugPrefix: "sol-updown-15m", intervalSec: 900, label: "15m" },
        { asset: "XRP", slugPrefix: "xrp-updown-15m", intervalSec: 900, label: "15m" },
      ];

      const fetched = await Promise.all(
        configs.map(async (cfg): Promise<FastRound | null> => {
          const curStart = Math.floor(nowSec / cfg.intervalSec) * cfg.intervalSec;
          const candidates =
            curStart + cfg.intervalSec <= nowSec + 5
              ? [curStart + cfg.intervalSec, curStart]
              : [curStart, curStart + cfg.intervalSec];
          for (const startTime of candidates) {
            const endTime = startTime + cfg.intervalSec;
            if (endTime <= nowSec) continue;
            const slug = `${cfg.slugPrefix}-${startTime}`;
            try {
              const r = await fetch(`${GAMMA_API}/events?slug=${encodeURIComponent(slug)}`, {
                signal: AbortSignal.timeout(8_000),
              });
              if (!r.ok) continue;
              const arr = (await r.json()) as Record<string, unknown>[];
              const evRaw = arr?.[0];
              if (!evRaw) continue;
              const ev = normalizeEvent(evRaw);
              const m = ev.primaryMarket;
              if (!m || m.clobTokenIds.length < 2 || m.closed) continue;
              return {
                asset: cfg.asset,
                intervalSec: cfg.intervalSec,
                intervalLabel: cfg.label,
                slug: ev.slug || slug,
                title: ev.title,
                question: m.question || ev.title,
                startTime,
                endTime,
                upPrice: m.outcomePrices[0] ?? 0.5,
                downPrice: m.outcomePrices[1] ?? 0.5,
                upTokenId: m.clobTokenIds[0],
                downTokenId: m.clobTokenIds[1],
                conditionId: m.conditionId,
                marketId: m.id,
                negRisk: m.negRisk,
                tickSize: m.tickSize,
                minOrderSize: m.minOrderSize,
                volume: m.volumeNum || ev.volume,
                image: ev.image,
              };
            } catch {
              continue;
            }
          }
          return null;
        }),
      );

      const merged: FastRound[] = [];
      configs.forEach((cfg, idx) => {
        const key = `${cfg.asset}:${cfg.label}`;
        const live = fetched[idx];
        if (live) {
          lastGoodFastRounds.set(key, live);
          merged.push(live);
        } else {
          const prev = lastGoodFastRounds.get(key);
          if (prev && prev.endTime > nowSec) {
            merged.push(prev);
          }
        }
      });

      if (merged.length === 0) {
        throw new Error("Fast crypto rounds temporarily unavailable");
      }
      return merged;
    },
    { swr: true },
  );

  return { ok: true as const, rounds: res.value ?? [] };
}

export type OrderBook = {
  bids: Array<{ price: number; size: number }>;
  asks: Array<{ price: number; size: number }>;
  bestBid: number | null;
  bestAsk: number | null;
  midpoint: number | null;
  spread: number | null;
  tickSize: number;
  minOrderSize: number;
  negRisk: boolean;
  lastTradePrice: number | null;
};

export async function getPredictBook(tokenId: string): Promise<OrderBook> {
  const res = await withCache(`predict:book:${tokenId}`, 1_500, async () => {
    const r = await fetch(`${CLOB_API}/book?token_id=${encodeURIComponent(tokenId)}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error(`CLOB /book answered ${r.status}`);
    const j = (await r.json()) as {
      bids?: Array<{ price: string; size: string }>;
      asks?: Array<{ price: string; size: string }>;
      tick_size?: string;
      min_order_size?: string;
      neg_risk?: boolean;
      last_trade_price?: string;
    };
    const bids = (j.bids ?? [])
      .map((b) => ({ price: Number(b.price), size: Number(b.size) }))
      .filter((b) => Number.isFinite(b.price) && Number.isFinite(b.size))
      .sort((a, b) => b.price - a.price);
    const asks = (j.asks ?? [])
      .map((a) => ({ price: Number(a.price), size: Number(a.size) }))
      .filter((a) => Number.isFinite(a.price) && Number.isFinite(a.size))
      .sort((a, b) => a.price - b.price);
    const bestBid = bids[0]?.price ?? null;
    const bestAsk = asks[0]?.price ?? null;
    const midpoint =
      bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : bestBid ?? bestAsk ?? null;
    const spread = bestBid != null && bestAsk != null ? Math.max(0, bestAsk - bestBid) : null;
    return {
      bids: bids.slice(0, 12),
      asks: asks.slice(0, 12),
      bestBid,
      bestAsk,
      midpoint,
      spread,
      tickSize: Number(j.tick_size ?? 0.01) || 0.01,
      minOrderSize: Number(j.min_order_size ?? 5) || 5,
      negRisk: Boolean(j.neg_risk),
      lastTradePrice: j.last_trade_price ? Number(j.last_trade_price) : null,
    };
  });
  return (
    res.value ?? {
      bids: [],
      asks: [],
      bestBid: null,
      bestAsk: null,
      midpoint: null,
      spread: null,
      tickSize: 0.01,
      minOrderSize: 5,
      negRisk: false,
      lastTradePrice: null,
    }
  );
}

export async function getPredictHistory(
  tokenId: string,
  interval: "1h" | "6h" | "1d" | "1w" | "1m" | "max" = "max",
) {
  const fidelityMap: Record<string, number> = {
    "1h": 1,
    "6h": 1,
    "1d": 5,
    "1w": 15,
    "1m": 60,
    max: 60,
  };
  const fidelity = fidelityMap[interval] ?? 60;
  const res = await withCache(`predict:hist:v2:${tokenId}:${interval}`, 20_000, async () => {
    const r = await fetch(
      `${CLOB_API}/prices-history?market=${encodeURIComponent(tokenId)}&interval=${interval}&fidelity=${fidelity}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!r.ok) return [];
    const j = (await r.json()) as { history?: Array<{ t: number; p: number }> };
    return (j.history ?? [])
      .filter((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.p))
      .map((pt) => ({ t: pt.t, p: pt.p }));
  });
  return { ok: true as const, history: res.value ?? [] };
}

type DirectoryTeam = {
  name: string;
  shortName: string;
  abbr: string;
  logo: string | null;
  color: string | null;
  record: string | null;
  league: string | null;
};

const ABBR_BADGE_LEAGUES = new Set(["nfl", "nba", "mlb", "nhl", "wnba", "ufl", "cfl"]);

function isAbbrBadgeLeague(leagueOrSlug: string | null | undefined): boolean {
  if (!leagueOrSlug) return false;
  return ABBR_BADGE_LEAGUES.has(leagueOrSlug.trim().toLowerCase());
}

const SPORT_TO_GAMMA_LEAGUES: Record<string, string[]> = {
  nfl: ["nfl"],
  nba: ["nba"],
  mlb: ["mlb"],
  nhl: ["nhl"],
  wnba: ["wnba"],
  ufl: ["ufl"],
  cfl: ["cfl"],
  cfb: ["cfb"],
  ncaaf: ["cfb"],
  cbb: ["cbb"],
  ncaab: ["cbb"],
  cwbb: ["cwbb"],
  epl: ["epl"],
  ucl: ["ucl"],
  uel: ["uel"],
  elc: ["elc"],
  efl: ["efl", "elc"],
  lal: ["lal"],
  laliga: ["lal"],
  bun: ["bun"],
  bundesliga: ["bun"],
  ser: ["ser"],
  seriea: ["ser"],
  fl1: ["fl1"],
  ligue1: ["fl1"],
  mls: ["mls"],
  mex: ["mex"],
  ligamx: ["mex"],
  ned: ["ned"],
  eredivisie: ["ned"],
  fifa: ["fifa"],
  uefa: ["ucl", "uel"],
  copa: ["copa"],
  cs2: ["cs2"],
  csgo: ["cs2"],
  lol: ["lol"],
  dota2: ["dota2"],
  val: ["val"],
  valorant: ["val"],
  cod: ["cod"],
  rl: ["rl"],
  esports: ["cs2", "lol", "dota2", "val"],
  rugby: ["rugby"],
  soccer: ["epl", "ucl", "uel", "lal", "bun", "ser", "fl1", "mls"],
  football: ["nfl", "cfb"],
  basketball: ["nba", "cbb", "wnba"],
  ncaa: ["cfb", "cbb"],
};

const SPORT_TO_ESPN_PATHS: Record<string, string[]> = {
  nfl: ["football/nfl"],
  nba: ["basketball/nba"],
  mlb: ["baseball/mlb"],
  nhl: ["hockey/nhl"],
  wnba: ["basketball/wnba"],
  cfb: ["football/college-football"],
  ncaaf: ["football/college-football"],
  cbb: ["basketball/mens-college-basketball"],
  ncaab: ["basketball/mens-college-basketball"],
  cwbb: ["basketball/womens-college-basketball"],
  epl: ["soccer/eng.1"],
  ucl: ["soccer/uefa.champions"],
  uel: ["soccer/uefa.europa"],
  efl: ["soccer/eng.2"],
  elc: ["soccer/eng.2"],
  lal: ["soccer/esp.1"],
  laliga: ["soccer/esp.1"],
  bun: ["soccer/ger.1"],
  bundesliga: ["soccer/ger.1"],
  ser: ["soccer/ita.1"],
  seriea: ["soccer/ita.1"],
  fl1: ["soccer/fra.1"],
  ligue1: ["soccer/fra.1"],
  mls: ["soccer/usa.1"],
  mex: ["soccer/mex.1"],
  ligamx: ["soccer/mex.1"],
  ned: ["soccer/ned.1"],
  eredivisie: ["soccer/ned.1"],
  fifa: ["soccer/fifa.world"],
  soccer: ["soccer/eng.1", "soccer/esp.1", "soccer/ger.1", "soccer/ita.1", "soccer/fra.1", "soccer/uefa.champions", "soccer/usa.1"],
  football: ["football/nfl", "football/college-football"],
  basketball: ["basketball/nba", "basketball/mens-college-basketball"],
};

const TEAM_ALIASES: Record<string, string> = {
  "man city": "manchester city",
  "man united": "manchester united",
  "man utd": "manchester united",
  psg: "paris saint germain",
  spurs: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  inter: "inter milan",
  sixers: "philadelphia 76ers",
  blazers: "portland trail blazers",
  atletico: "atletico madrid",
  bayern: "bayern munich",
  dortmund: "borussia dortmund",
};

function normTeamStr(s: string): string {
  const clean = s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return TEAM_ALIASES[clean] ?? clean;
}

async function fetchGammaTeamsByLeague(league: string): Promise<DirectoryTeam[]> {
  const res = await withCache(
    `predict:dir:gamma:${league}`,
    6 * 3600_000,
    async () => {
      const r = await fetch(
        `${GAMMA_API}/teams?league=${encodeURIComponent(league)}&limit=500`,
        { signal: AbortSignal.timeout(5_000) },
      );
      if (!r.ok) return [];
      const arr = (await r.json()) as Array<{
        name?: string;
        alias?: string | null;
        abbreviation?: string;
        logo?: string;
        color?: string | null;
        record?: string | null;
        league?: string;
      }>;
      return (Array.isArray(arr) ? arr : [])
        .filter((t) => Boolean(t.name))
        .map((t) => ({
          name: String(t.name),
          shortName: trimOrNull(t.alias) ?? String(t.name),
          abbr: trimOrNull(t.abbreviation) ?? "",
          logo: trimOrNull(t.logo),
          color: trimOrNull(t.color),
          record: trimOrNull(t.record),
          league: trimOrNull(t.league) ?? league.toUpperCase(),
        }));
    },
    { swr: true },
  );
  return res.value ?? [];
}

async function fetchGammaTeamByName(name: string): Promise<DirectoryTeam[]> {
  const norm = normTeamStr(name);
  if (!norm) return [];
  const res = await withCache(
    `predict:dir:gamma-name:${norm}`,
    6 * 3600_000,
    async () => {
      const r = await fetch(
        `${GAMMA_API}/teams?name=${encodeURIComponent(name.trim())}&limit=10`,
        { signal: AbortSignal.timeout(4_500) },
      );
      if (!r.ok) return [];
      const arr = (await r.json()) as Array<{
        name?: string;
        alias?: string | null;
        abbreviation?: string;
        logo?: string;
        color?: string | null;
        record?: string | null;
        league?: string;
      }>;
      return (Array.isArray(arr) ? arr : [])
        .filter((t) => Boolean(t.name))
        .map((t) => ({
          name: String(t.name),
          shortName: trimOrNull(t.alias) ?? String(t.name),
          abbr: trimOrNull(t.abbreviation) ?? "",
          logo: trimOrNull(t.logo),
          color: trimOrNull(t.color),
          record: trimOrNull(t.record),
          league: trimOrNull(t.league),
        }));
    },
    { swr: true },
  );
  return res.value ?? [];
}

async function fetchEspnTeams(espnPath: string): Promise<DirectoryTeam[]> {
  const res = await withCache(
    `predict:dir:espn:${espnPath}`,
    12 * 3600_000,
    async () => {
      const r = await fetch(
        `https://site.api.espn.com/apis/site/v2/sports/${espnPath}/teams?limit=500`,
        { signal: AbortSignal.timeout(5_000) },
      );
      if (!r.ok) return [];
      const j = (await r.json()) as {
        sports?: Array<{
          leagues?: Array<{
            abbreviation?: string;
            teams?: Array<{
              team?: {
                displayName?: string;
                shortDisplayName?: string;
                name?: string;
                abbreviation?: string;
                color?: string;
                logos?: Array<{ href?: string }>;
              };
            }>;
          }>;
        }>;
      };
      const leagueObj = j?.sports?.[0]?.leagues?.[0];
      const leagueAbbr = trimOrNull(leagueObj?.abbreviation);
      const rawTeams = leagueObj?.teams ?? [];
      return rawTeams
        .map((item) => item.team)
        .filter((t): t is NonNullable<typeof t> => Boolean(t?.displayName))
        .map((t) => {
          const hex = trimOrNull(t.color);
          return {
            name: String(t.displayName),
            shortName: trimOrNull(t.shortDisplayName ?? t.name) ?? String(t.displayName),
            abbr: trimOrNull(t.abbreviation) ?? "",
            logo: trimOrNull(t.logos?.[0]?.href),
            color: hex ? (hex.startsWith("#") ? hex : `#${hex}`) : null,
            record: null,
            league: leagueAbbr,
          };
        });
    },
    { swr: true },
  );
  return res.value ?? [];
}

function matchTeamRecord(candidate: string, pool: DirectoryTeam[]): DirectoryTeam | null {
  const target = normTeamStr(candidate);
  if (!target) return null;
  let best: DirectoryTeam | null = null;
  let bestScore = 0;

  for (const row of pool) {
    const nName = normTeamStr(row.name);
    const nShort = normTeamStr(row.shortName);
    const nAbbr = row.abbr.trim().toLowerCase();
    let score = 0;

    if (nName === target || nShort === target) score = 100;
    else if (nAbbr && nAbbr === target) score = 90;
    else {
      const nameWords = nName.split(" ");
      const targetWords = target.split(" ");
      if (nameWords[nameWords.length - 1] === target || targetWords[targetWords.length - 1] === nShort) {
        score = 82;
      } else if (
        target.length >= 4 &&
        (nName.includes(target) || (nShort.length >= 4 && target.includes(nShort)))
      ) {
        score = 70;
      }
    }

    if (score > bestScore || (score === bestScore && !best?.logo && row.logo)) {
      best = row;
      bestScore = score;
    }
  }
  return bestScore >= 70 ? best : null;
}

function extractTeamCandidates(ev: NormalizedEvent): string[] {
  const out: string[] = [];
  const add = (raw: string | null | undefined) => {
    const clean = (raw ?? "")
      .replace(/^will\s+/i, "")
      .replace(/\s+win(?:\s+the\s+match|\s+the\s+game|\s+in\s+regulation)?\??$/i, "")
      .trim();
    if (!clean || /^(yes|no|up|down|over|under|draw|tie)$/i.test(clean)) return;
    if (!out.some((x) => x.toLowerCase() === clean.toLowerCase())) out.push(clean);
  };

  for (const m of ev.markets) {
    const o0 = (m.outcomes[0] ?? "").trim();
    const o1 = (m.outcomes[1] ?? "").trim();
    const isYesNo = o0.toLowerCase() === "yes" && o1.toLowerCase() === "no";
    const isUpDown = o0.toLowerCase() === "up" && o1.toLowerCase() === "down";
    const isOU =
      (o0.toLowerCase() === "over" && o1.toLowerCase() === "under") ||
      (o0.toLowerCase() === "under" && o1.toLowerCase() === "over");
    if (!isYesNo && !isUpDown && !isOU && marketPriorityTier(m, ev.title) <= 1) {
      add(o0);
      add(o1);
      break;
    }
  }

  if (out.length < 2) {
    for (const m of ev.markets) {
      if ((m.sportsMarketType ?? "").toLowerCase() === "moneyline" || marketPriorityTier(m, ev.title) <= 1) {
        add(m.groupItemTitle || m.question);
      }
      if (out.length >= 2) break;
    }
  }

  if (out.length < 2) {
    add(ev.awayTeamName);
    add(ev.homeTeamName);
  }

  if (out.length < 2 && !/up\s+or\s+down/i.test(ev.title)) {
    const hasSportSignal =
      Boolean(ev.sportSlug) ||
      /sport|nfl|nba|mlb|nhl|soccer|ufc|tennis|mma|ncaa|epl|ucl|boxing|esport/i.test(
        `${ev.category} ${ev.tags.join(" ")}`,
      );
    if (hasSportSignal) {
      const parts = ev.title.split(/\s+(?:vs\.?|v\.?|[–—])\s+/i);
      if (parts.length === 2) {
        add(parts[0]);
        add(parts[1]);
      }
    }
  }

  return out.slice(0, 2);
}

async function resolveEventTeams(ev: NormalizedEvent): Promise<PredictTeamInfo[]> {
  const candidates = extractTeamCandidates(ev);
  if (candidates.length === 0) return ev.teams ?? [];

  const sportKey = (ev.sportSlug ?? "").toLowerCase();
  const gammaLeagues = SPORT_TO_GAMMA_LEAGUES[sportKey] ?? [];
  const espnPaths = SPORT_TO_ESPN_PATHS[sportKey] ?? [];

  const [gammaDirs, espnDirs, namedHits] = await Promise.all([
    Promise.all(gammaLeagues.slice(0, 3).map(fetchGammaTeamsByLeague)),
    Promise.all(espnPaths.slice(0, 3).map(fetchEspnTeams)),
    Promise.all(candidates.map(fetchGammaTeamByName)),
  ]);

  const inlineGamma: DirectoryTeam[] = (ev.teams ?? []).map((t) => ({
    name: t.name,
    shortName: t.name,
    abbr: t.abbr,
    logo: t.logo,
    color: t.color,
    record: t.record,
    league: t.league,
  }));

  const gammaPool: DirectoryTeam[] = [
    ...inlineGamma,
    ...gammaDirs.flat(),
    ...namedHits.flat(),
  ];
  let espnPool: DirectoryTeam[] = [...espnDirs.flat()];

  const resolved: PredictTeamInfo[] = [];
  let fallbackLoaded = false;

  for (const cand of candidates) {
    const gammaHit = matchTeamRecord(cand, gammaPool);
    let espnHit = matchTeamRecord(cand, espnPool);
    const prelimLeague = gammaHit?.league ?? espnHit?.league ?? (ev.sportSlug ? ev.sportSlug.toUpperCase() : null);
    const prelimBadgeOnly = isAbbrBadgeLeague(prelimLeague) || isAbbrBadgeLeague(ev.sportSlug);

    const missingCrestForNonBadge =
      (!sportKey || !prelimBadgeOnly) && !gammaHit?.logo && !espnHit?.logo;
    if ((!gammaHit && !espnHit) || missingCrestForNonBadge) {
      if (!fallbackLoaded) {
        fallbackLoaded = true;
        const extra = await Promise.all([
          fetchEspnTeams("football/nfl"),
          fetchEspnTeams("basketball/nba"),
          fetchEspnTeams("soccer/eng.1"),
          fetchEspnTeams("soccer/uefa.champions"),
        ]);
        espnPool = [...espnPool, ...extra.flat()];
        espnHit = matchTeamRecord(cand, espnPool);
      }
    }

    const subMkt = ev.markets.find((m) =>
      `${m.groupItemTitle} ${m.question}`.toLowerCase().includes(cand.toLowerCase()),
    );
    const subLogo = subMkt?.image && subMkt.image !== ev.image ? subMkt.image : null;
    const league = gammaHit?.league ?? espnHit?.league ?? (ev.sportSlug ? ev.sportSlug.toUpperCase() : null);
    const badgeOnly = isAbbrBadgeLeague(league) || isAbbrBadgeLeague(ev.sportSlug);

    let logo: string | null;
    let fallbackLogo: string | null = null;
    if (badgeOnly) {
      // US pro leagues (NFL/NBA/MLB/NHL/WNBA/UFL/CFL): use Polymarket's official badge asset, never ESPN mascot logos
      logo = gammaHit?.logo ?? subLogo ?? null;
    } else {
      logo = gammaHit?.logo ?? subLogo ?? espnHit?.logo ?? null;
      fallbackLogo =
        espnHit?.logo && espnHit.logo !== logo
          ? espnHit.logo
          : subLogo && subLogo !== logo
            ? subLogo
            : null;
    }

    if (gammaHit || espnHit || subLogo) {
      resolved.push({
        name: cand,
        abbr: gammaHit?.abbr || espnHit?.abbr || cand.slice(0, 3).toUpperCase(),
        logo,
        fallbackLogo,
        color: gammaHit?.color || espnHit?.color || null,
        record: gammaHit?.record ?? null,
        league,
      });
    }
  }

  return resolved;
}

export async function getPredictHistories(
  tokenIds: string[],
  interval: "1h" | "6h" | "1d" | "1w" | "1m" | "max" = "1d",
) {
  const uniqueIds = Array.from(new Set(tokenIds.map((s) => s.trim()).filter(Boolean))).slice(0, 6);
  const entries = await Promise.all(
    uniqueIds.map(async (id) => {
      const r = await getPredictHistory(id, interval).catch(() => ({ ok: true as const, history: [] as Array<{ t: number; p: number }> }));
      return [id, r.history] as const;
    }),
  );
  return { ok: true as const, histories: Object.fromEntries(entries) as Record<string, Array<{ t: number; p: number }>> };
}

export async function getPredictEvent(slug: string, tokenId?: string) {
  const ev = await withCache(`predict:event:v5:${slug}`, 12_000, async () => {
    const r = await fetch(`${GAMMA_API}/events?slug=${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) throw new Error(`Gamma event answered ${r.status}`);
    const arr = (await r.json()) as Record<string, unknown>[];
    if (!arr?.[0]) return null;
    return normalizeEvent(arr[0]);
  });
  if (!ev.value) return { ok: false as const, error: "Market not found." };
  const pm = ev.value.primaryMarket;
  const activeMarket =
    (tokenId ? ev.value.markets.find((m) => m.clobTokenIds.includes(tokenId)) : undefined) ?? pm;
  const activeToken = tokenId || activeMarket?.clobTokenIds?.[0] || "";
  const isYesNoPrimary =
    (pm?.outcomes?.[0] ?? "Yes").trim().toLowerCase() === "yes" &&
    (pm?.outcomes?.[1] ?? "No").trim().toLowerCase() === "no";
  const chartTokenSet = new Set<string>();
  if (isYesNoPrimary && ev.value.markets.length > 1) {
    for (const m of ev.value.markets.slice(0, 4)) {
      if (m.clobTokenIds[0]) chartTokenSet.add(m.clobTokenIds[0]);
    }
  } else {
    for (const id of activeMarket?.clobTokenIds ?? []) {
      if (id) chartTokenSet.add(id);
    }
  }
  if (activeToken) chartTokenSet.add(activeToken);

  const chartTokens = Array.from(chartTokenSet).slice(0, 6);
  const [book, histBatch, teams] = await Promise.all([
    activeToken ? getPredictBook(activeToken).catch(() => null) : Promise.resolve(null),
    chartTokens.length > 0
      ? getPredictHistories(chartTokens, "max").catch(() => ({ ok: true as const, histories: {} as Record<string, Array<{ t: number; p: number }>> }))
      : Promise.resolve({ ok: true as const, histories: {} as Record<string, Array<{ t: number; p: number }>> }),
    resolveEventTeams(ev.value).catch(() => [] as PredictTeamInfo[]),
  ]);

  const enrichedEvent: NormalizedEvent = teams.length > 0 ? { ...ev.value, teams } : ev.value;

  return {
    ok: true as const,
    event: enrichedEvent,
    book,
    history: activeToken ? (histBatch.histories[activeToken] ?? []) : [],
    histories: histBatch.histories,
    feeBps: predictFeeBps(),
  };
}

const FAST_CRYPTO_ASSETS = new Set(["BTC", "ETH", "SOL", "XRP"]);
const KRAKEN_PAIR: Record<string, string> = {
  BTC: "XBTUSD",
  ETH: "ETHUSD",
  SOL: "SOLUSD",
  XRP: "XRPUSD",
};

export async function getFastCryptoLive(params: { asset: string; startTime: number; intervalSec: number }) {
  const asset = params.asset.trim().toUpperCase();
  if (!FAST_CRYPTO_ASSETS.has(asset)) {
    return { ok: false as const, error: "Unsupported fast crypto asset." };
  }
  const intervalSec = params.intervalSec === 900 ? 900 : 300;
  const startTime = Math.floor(params.startTime);
  if (!Number.isFinite(startTime) || startTime <= 0) {
    return { ok: false as const, error: "Invalid round startTime." };
  }
  const endTime = startTime + intervalSec;

  const res = await withCache(`predict:crypto-live:${asset}:${startTime}:${intervalSec}`, 2_000, async () => {
    const startMs = startTime * 1000;
    const endMs = endTime * 1000;
    const nowMs = Date.now();
    const isStarted = nowMs >= startMs;
    const fetchFromMs = isStarted ? startMs : nowMs - 60_000;
    const fetchToMs = isStarted ? Math.min(nowMs, endMs) : nowMs;

    const polyVariant = intervalSec === 300 ? "fiveminute" : "fifteen";
    const polyUrl =
      `https://polymarket.com/api/crypto/crypto-price?symbol=${encodeURIComponent(asset)}` +
      `&eventStartTime=${encodeURIComponent(new Date(startMs).toISOString())}` +
      `&variant=${polyVariant}&endDate=${encodeURIComponent(new Date(endMs).toISOString())}`;

    const fetchBinance = async (host: string) => {
      const r = await fetch(
        `${host}/api/v3/klines?symbol=${asset}USDT&interval=1s&startTime=${fetchFromMs}&endTime=${fetchToMs}&limit=1000`,
        { signal: AbortSignal.timeout(4_500) },
      );
      if (!r.ok) return null;
      const rows = (await r.json()) as Array<[number, string, string, string, string]>;
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const pts: Array<{ t: number; p: number }> = [];
      let firstOpenAtStart: number | null = null;
      for (const row of rows) {
        const t = Number(row[0]);
        const open = Number(row[1]);
        const close = Number(row[4]);
        if (!Number.isFinite(t) || !Number.isFinite(close) || close <= 0) continue;
        if (firstOpenAtStart == null && isStarted && t >= startMs && Number.isFinite(open) && open > 0) {
          firstOpenAtStart = open;
        }
        pts.push({ t, p: close });
      }
      return pts.length > 0 ? { points: pts, firstOpenAtStart } : null;
    };

    const [polyRes, binanceGlobal] = await Promise.all([
      fetch(polyUrl, { signal: AbortSignal.timeout(3_500) })
        .then(async (r) => (r.ok ? ((await r.json()) as { openPrice?: unknown; closePrice?: unknown }) : null))
        .catch(() => null),
      fetchBinance("https://api.binance.com").catch(() => null),
    ]);

    const polyOpen = numOrNull(polyRes?.openPrice);
    const polyOpenValid = polyOpen != null && polyOpen > 0 ? polyOpen : null;

    let points: Array<{ t: number; p: number }> = binanceGlobal?.points ?? [];
    let firstOpenAtStart: number | null = binanceGlobal?.firstOpenAtStart ?? null;
    let source = points.length > 0 ? "binance" : "";

    if (points.length === 0) {
      const us = await fetchBinance("https://api.binance.us").catch(() => null);
      if (us) {
        points = us.points;
        firstOpenAtStart = us.firstOpenAtStart;
        source = "binance-us";
      }
    }

    if (points.length === 0) {
      const [candles, ticker] = await Promise.all([
        fetch(`https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=60`, {
          signal: AbortSignal.timeout(4_000),
        })
          .then(async (r) => (r.ok ? ((await r.json()) as Array<[number, number, number, number, number]>) : []))
          .catch(() => []),
        fetch(`https://api.exchange.coinbase.com/products/${asset}-USD/ticker`, {
          signal: AbortSignal.timeout(4_000),
        })
          .then(async (r) => (r.ok ? ((await r.json()) as { price?: string }) : null))
          .catch(() => null),
      ]);
      const pts = (Array.isArray(candles) ? candles : [])
        .map((c) => ({ t: Number(c[0]) * 1000, open: Number(c[3]), p: Number(c[4]) }))
        .filter((c) => Number.isFinite(c.t) && Number.isFinite(c.p) && c.p > 0 && c.t >= fetchFromMs - 60_000)
        .sort((a, b) => a.t - b.t);
      const tickPx = numOrNull(ticker?.price);
      if (pts.length > 0) {
        const atStart = isStarted ? pts.find((c) => c.t >= startMs) ?? pts[0] : null;
        firstOpenAtStart = atStart?.open ?? null;
        points = pts.map(({ t, p }) => ({ t, p }));
      }
      if (tickPx != null && tickPx > 0) {
        points.push({ t: nowMs, p: tickPx });
      }
      if (points.length > 0) source = "coinbase";
    }

    if (points.length === 0) {
      const pair = KRAKEN_PAIR[asset];
      const [ohlcRes, tickRes] = await Promise.all([
        fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=1&since=${Math.floor(fetchFromMs / 1000) - 60}`, {
          signal: AbortSignal.timeout(4_000),
        })
          .then(async (r) => (r.ok ? ((await r.json()) as { result?: Record<string, unknown> }) : null))
          .catch(() => null),
        fetch(`https://api.kraken.com/0/public/Ticker?pair=${pair}`, {
          signal: AbortSignal.timeout(4_000),
        })
          .then(async (r) => (r.ok ? ((await r.json()) as { result?: Record<string, { c?: [string, string] }> }) : null))
          .catch(() => null),
      ]);
      const ohlcKey = Object.keys(ohlcRes?.result ?? {}).find((k) => k !== "last");
      const rawRows = ohlcKey ? (ohlcRes?.result?.[ohlcKey] as Array<[number, string, string, string, string]>) : [];
      const pts = (Array.isArray(rawRows) ? rawRows : [])
        .map((c) => ({ t: Number(c[0]) * 1000, open: Number(c[1]), p: Number(c[4]) }))
        .filter((c) => Number.isFinite(c.t) && Number.isFinite(c.p) && c.p > 0 && c.t >= fetchFromMs - 60_000)
        .sort((a, b) => a.t - b.t);
      const tickKey = Object.keys(tickRes?.result ?? {})[0];
      const tickPx = tickKey ? numOrNull(tickRes?.result?.[tickKey]?.c?.[0]) : null;
      if (pts.length > 0) {
        firstOpenAtStart = isStarted ? (pts.find((c) => c.t >= startMs) ?? pts[0])?.open ?? null : null;
        points = pts.map(({ t, p }) => ({ t, p }));
      }
      if (tickPx != null && tickPx > 0) {
        points.push({ t: nowMs, p: tickPx });
      }
      if (points.length > 0) source = "kraken";
    }

    if (points.length === 0) {
      const lp = await livePrices([asset]).catch(() => null);
      const spot = lp?.prices?.[asset] ?? null;
      if (spot != null && spot > 0) {
        points = [{ t: nowMs, p: spot }];
        source = "seidar";
      }
    }

    const priceToBeat = polyOpenValid ?? firstOpenAtStart ?? (isStarted ? (points[0]?.p ?? null) : null);
    const currentPrice = points.length > 0 ? points[points.length - 1].p : priceToBeat;

    return {
      asset,
      startTime,
      endTime,
      priceToBeat,
      currentPrice,
      points,
      source: source || "unavailable",
    };
  });

  const payload = res.value ?? {
    asset,
    startTime,
    endTime,
    priceToBeat: null,
    currentPrice: null,
    points: [],
    source: "unavailable",
  };
  return { ok: true as const, ...payload };
}

const SPOT_CHART_ASSETS = new Set(["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "HYPE"]);

export type SpotCandle = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
};

const SPOT_RANGE_CFG: Record<
  "1h" | "6h" | "1d" | "1w" | "1m" | "max",
  { spanMs: number; binanceInterval: string; hlInterval: string; cbGranularity: number; limit: number; ttlMs: number }
> = {
  "1h": { spanMs: 3_600_000, binanceInterval: "1m", hlInterval: "1m", cbGranularity: 60, limit: 60, ttlMs: 12_000 },
  "6h": { spanMs: 6 * 3_600_000, binanceInterval: "5m", hlInterval: "5m", cbGranularity: 300, limit: 72, ttlMs: 20_000 },
  "1d": { spanMs: 24 * 3_600_000, binanceInterval: "15m", hlInterval: "15m", cbGranularity: 900, limit: 96, ttlMs: 25_000 },
  "1w": { spanMs: 7 * 86_400_000, binanceInterval: "1h", hlInterval: "1h", cbGranularity: 3600, limit: 168, ttlMs: 45_000 },
  "1m": { spanMs: 30 * 86_400_000, binanceInterval: "4h", hlInterval: "4h", cbGranularity: 21600, limit: 180, ttlMs: 60_000 },
  max: { spanMs: 365 * 86_400_000, binanceInterval: "1d", hlInterval: "1d", cbGranularity: 86400, limit: 365, ttlMs: 120_000 },
};

export async function getCryptoSpotChart(params: {
  asset: string;
  range?: "1h" | "6h" | "1d" | "1w" | "1m" | "max";
}) {
  const asset = params.asset.trim().toUpperCase();
  if (!SPOT_CHART_ASSETS.has(asset)) {
    return { ok: false as const, error: "Unsupported crypto spot asset." };
  }
  const rangeKey: "1h" | "6h" | "1d" | "1w" | "1m" | "max" =
    params.range && params.range in SPOT_RANGE_CFG ? params.range : "1m";
  const cfg = SPOT_RANGE_CFG[rangeKey];

  const res = await withCache(
    `predict:crypto-spot:${asset}:${rangeKey}`,
    cfg.ttlMs,
    async () => {
      const nowMs = Date.now();
      const fromMs = nowMs - cfg.spanMs;

      const fetchBinanceCandles = async (host: string): Promise<SpotCandle[] | null> => {
        if (asset === "HYPE") return null;
        const r = await fetch(
          `${host}/api/v3/klines?symbol=${asset}USDT&interval=${cfg.binanceInterval}&startTime=${fromMs}&limit=${cfg.limit}`,
          { signal: AbortSignal.timeout(5_000) },
        );
        if (!r.ok) return null;
        const rows = (await r.json()) as Array<[number, string, string, string, string]>;
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const out: SpotCandle[] = [];
        for (const row of rows) {
          const t = Number(row[0]);
          const o = Number(row[1]);
          const h = Number(row[2]);
          const l = Number(row[3]);
          const c = Number(row[4]);
          if (Number.isFinite(t) && Number.isFinite(c) && c > 0) {
            out.push({
              t,
              o: Number.isFinite(o) && o > 0 ? o : c,
              h: Number.isFinite(h) && h > 0 ? h : c,
              l: Number.isFinite(l) && l > 0 ? l : c,
              c,
            });
          }
        }
        return out.length >= 2 ? out : null;
      };

      const fetchHyperliquidCandles = async (): Promise<SpotCandle[] | null> => {
        const r = await fetch("https://api.hyperliquid.xyz/info", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "candleSnapshot",
            req: {
              coin: asset,
              interval: cfg.hlInterval,
              startTime: fromMs,
              endTime: nowMs,
            },
          }),
          signal: AbortSignal.timeout(5_500),
        });
        if (!r.ok) return null;
        const rows = (await r.json()) as Array<{ t?: number; o?: string; h?: string; l?: string; c?: string }>;
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const out: SpotCandle[] = [];
        for (const row of rows) {
          const t = Number(row.t);
          const o = Number(row.o);
          const h = Number(row.h);
          const l = Number(row.l);
          const c = Number(row.c);
          if (Number.isFinite(t) && Number.isFinite(c) && c > 0) {
            out.push({
              t,
              o: Number.isFinite(o) && o > 0 ? o : c,
              h: Number.isFinite(h) && h > 0 ? h : c,
              l: Number.isFinite(l) && l > 0 ? l : c,
              c,
            });
          }
        }
        out.sort((a, b) => a.t - b.t);
        return out.length >= 2 ? out : null;
      };

      const fetchCoinbaseCandles = async (): Promise<SpotCandle[] | null> => {
        if (asset === "HYPE" || asset === "BNB") return null;
        const r = await fetch(
          `https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=${cfg.cbGranularity}`,
          { signal: AbortSignal.timeout(5_000) },
        );
        if (!r.ok) return null;
        const rows = (await r.json()) as Array<[number, number, number, number, number]>;
        if (!Array.isArray(rows) || rows.length === 0) return null;
        const out = rows
          .map((row) => ({
            t: Number(row[0]) * 1000,
            l: Number(row[1]),
            h: Number(row[2]),
            o: Number(row[3]),
            c: Number(row[4]),
          }))
          .filter((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.c) && pt.c > 0 && pt.t >= fromMs - cfg.cbGranularity * 1000)
          .sort((a, b) => a.t - b.t);
        return out.length >= 2 ? out : null;
      };

      let candles: SpotCandle[] | null = null;
      let source = "";

      if (asset === "HYPE") {
        candles = await fetchHyperliquidCandles().catch(() => null);
        if (candles) source = "hyperliquid";
      } else {
        candles = await fetchBinanceCandles("https://api.binance.com").catch(() => null);
        if (candles) {
          source = "binance";
        } else {
          candles = await fetchHyperliquidCandles().catch(() => null);
          if (candles) {
            source = "hyperliquid";
          } else {
            candles = await fetchBinanceCandles("https://api.binance.us").catch(() => null);
            if (candles) {
              source = "binance-us";
            } else {
              candles = await fetchCoinbaseCandles().catch(() => null);
              if (candles) source = "coinbase";
            }
          }
        }
      }

      if (!candles || candles.length === 0) {
        const lp = await livePrices([asset]).catch(() => null);
        const spot = lp?.prices?.[asset] ?? null;
        if (spot != null && spot > 0) {
          candles = [
            { t: fromMs, o: spot, h: spot, l: spot, c: spot },
            { t: nowMs, o: spot, h: spot, l: spot, c: spot },
          ];
          source = "seidar";
        }
      }

      const list = candles ?? [];
      const openPrice = list[0]?.o ?? list[0]?.c ?? null;
      const currentPrice = list[list.length - 1]?.c ?? openPrice;
      const changeUsd = currentPrice != null && openPrice != null ? currentPrice - openPrice : null;
      const changePct =
        changeUsd != null && openPrice != null && openPrice > 0 ? (changeUsd / openPrice) * 100 : null;

      return {
        asset,
        range: rangeKey,
        openPrice,
        currentPrice,
        changeUsd,
        changePct,
        candles: list,
        source: source || "unavailable",
      };
    },
    { swr: true },
  );

  const payload = res.value ?? {
    asset,
    range: rangeKey,
    openPrice: null,
    currentPrice: null,
    changeUsd: null,
    changePct: null,
    candles: [] as SpotCandle[],
    source: "unavailable",
  };
  return { ok: true as const, ...payload };
}

export type ClobCredentials = {
  apiKey: string;
  secret: string;
  passphrase: string;
};

/** Derives or creates user L2 CLOB credentials by signing EIP-712 ClobAuth via Privy. */
export async function ensureClobCredentials(
  walletId: string,
  eoaAddress: Address,
  existing?: Partial<ClobCredentials>,
): Promise<ClobCredentials> {
  if (existing?.apiKey && existing.secret && existing.passphrase) {
    return { apiKey: existing.apiKey, secret: existing.secret, passphrase: existing.passphrase };
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = "0";
  const typedData = {
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
      ],
      ClobAuth: [
        { name: "address", type: "address" },
        { name: "timestamp", type: "string" },
        { name: "nonce", type: "uint256" },
        { name: "message", type: "string" },
      ],
    },
    primaryType: "ClobAuth",
    domain: {
      name: "ClobAuthDomain",
      version: "1",
      chainId: POLYGON_CHAIN_ID,
    },
    message: {
      address: eoaAddress,
      timestamp,
      nonce,
      message: "This message attests that I control the given wallet",
    },
  };
  const signature = await privySignTypedData(walletId, typedData);
  const l1Headers = {
    POLY_ADDRESS: eoaAddress,
    POLY_SIGNATURE: signature,
    POLY_TIMESTAMP: timestamp,
    POLY_NONCE: nonce,
  };
  let res = await fetch(`${CLOB_API}/auth/derive-api-key`, {
    method: "GET",
    headers: l1Headers,
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) {
    res = await fetch(`${CLOB_API}/auth/api-key`, {
      method: "POST",
      headers: l1Headers,
      signal: AbortSignal.timeout(12_000),
    });
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`CLOB L1 auth failed (${res.status}): ${text.slice(0, 180)}`);
  const json = JSON.parse(text) as { apiKey?: string; secret?: string; passphrase?: string };
  if (!json.apiKey || !json.secret || !json.passphrase) {
    throw new Error("CLOB did not return complete API credentials.");
  }
  return { apiKey: json.apiKey, secret: json.secret, passphrase: json.passphrase };
}

function l2Headers(
  eoaAddress: Address,
  creds: ClobCredentials,
  method: string,
  path: string,
  body = "",
): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = `${timestamp}${method.toUpperCase()}${path}${body}`;
  const rawSecret = Buffer.from(creds.secret.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const sig = createHmac("sha256", rawSecret)
    .update(payload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return {
    POLY_ADDRESS: eoaAddress,
    POLY_SIGNATURE: sig,
    POLY_TIMESTAMP: timestamp,
    POLY_API_KEY: creds.apiKey,
    POLY_PASSPHRASE: creds.passphrase,
  };
}

function roundToTick(price: number, tickSize: number, up: boolean): number {
  const inv = Math.round(1 / tickSize);
  const scaled = price * inv;
  const rounded = (up ? Math.ceil(scaled) : Math.floor(scaled)) / inv;
  return Math.max(tickSize, Math.min(1 - tickSize, Number(rounded.toFixed(4))));
}

/**
 * Signs a Polymarket CTFExchangeV2 / NegRiskCtfExchangeV2 EIP-712 Order (11-field V2 struct).
 * Returns the complete signed POST /order payload + headers so either the server or client browser can submit.
 */
export async function signV2ClobOrder(params: {
  walletId: string;
  eoaAddress: Address;
  safeAddress: Address;
  creds: ClobCredentials;
  tokenId: string;
  side: "BUY" | "SELL";
  negRisk: boolean;
  tickSize: number;
  limitPrice: number;
  amountUsd?: number;
  shares?: number;
  orderType?: "GTC" | "FOK" | "FAK";
  useV1Fallback?: boolean;
}) {
  const {
    walletId,
    eoaAddress,
    safeAddress,
    creds,
    tokenId,
    side,
    negRisk,
    tickSize,
    limitPrice,
    amountUsd = 0,
    shares = 0,
    orderType = "GTC",
    useV1Fallback = false,
  } = params;
  const price = roundToTick(limitPrice, tickSize, side === "BUY");
  const scale = 1_000_000;

  let makerAmountRaw: number;
  let takerAmountRaw: number;
  let estShares: number;
  if (side === "BUY") {
    const usdFixed = Math.floor(amountUsd * 100) / 100;
    const computedShares = Number((usdFixed / price).toFixed(2));
    estShares = computedShares;
    makerAmountRaw = Math.round(computedShares * price * scale);
    takerAmountRaw = Math.round(computedShares * scale);
  } else {
    const shFixed = Math.floor(shares * 100) / 100;
    estShares = shFixed;
    makerAmountRaw = Math.round(shFixed * scale);
    takerAmountRaw = Math.round(shFixed * price * scale);
  }
  if (makerAmountRaw <= 0 || takerAmountRaw <= 0) {
    throw new Error("Order size is too small after tick rounding.");
  }

  const salt = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const verifyingContract = useV1Fallback
    ? negRisk
      ? NEG_RISK_CTF_EXCHANGE_V1
      : CTF_EXCHANGE_V1
    : negRisk
      ? NEG_RISK_CTF_EXCHANGE_V2
      : CTF_EXCHANGE_V2;
  const builderAddr = ((process.env.POLY_RELAYER_API_KEY_ADDRESS ?? "").trim() || zeroAddress) as Address;
  const zeroMetadata = ("0x" + "00".repeat(32)) as Hex;

  const typedData = useV1Fallback
    ? {
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
          Order: [
            { name: "salt", type: "uint256" },
            { name: "maker", type: "address" },
            { name: "signer", type: "address" },
            { name: "taker", type: "address" },
            { name: "tokenId", type: "uint256" },
            { name: "makerAmount", type: "uint256" },
            { name: "takerAmount", type: "uint256" },
            { name: "expiration", type: "uint256" },
            { name: "nonce", type: "uint256" },
            { name: "feeRateBps", type: "uint256" },
            { name: "side", type: "uint8" },
            { name: "signatureType", type: "uint8" },
          ],
        },
        primaryType: "Order",
        domain: {
          name: "Polymarket CTF Exchange",
          version: "1",
          chainId: POLYGON_CHAIN_ID,
          verifyingContract,
        },
        message: {
          salt: salt.toString(),
          maker: safeAddress,
          signer: eoaAddress,
          taker: zeroAddress,
          tokenId,
          makerAmount: String(makerAmountRaw),
          takerAmount: String(takerAmountRaw),
          expiration: "0",
          nonce: "0",
          feeRateBps: "0",
          side: side === "BUY" ? 0 : 1,
          signatureType: 2,
        },
      }
    : {
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
          Order: [
            { name: "salt", type: "uint256" },
            { name: "maker", type: "address" },
            { name: "signer", type: "address" },
            { name: "tokenId", type: "uint256" },
            { name: "makerAmount", type: "uint256" },
            { name: "takerAmount", type: "uint256" },
            { name: "side", type: "uint8" },
            { name: "signatureType", type: "uint8" },
            { name: "timestamp", type: "uint256" },
            { name: "metadata", type: "bytes32" },
            { name: "builder", type: "address" },
          ],
        },
        primaryType: "Order",
        domain: {
          name: "Polymarket CTF Exchange",
          version: "2",
          chainId: POLYGON_CHAIN_ID,
          verifyingContract,
        },
        message: {
          salt: salt.toString(),
          maker: safeAddress,
          signer: eoaAddress,
          tokenId,
          makerAmount: String(makerAmountRaw),
          takerAmount: String(takerAmountRaw),
          side: side === "BUY" ? 0 : 1,
          signatureType: 2,
          timestamp,
          metadata: zeroMetadata,
          builder: builderAddr,
        },
      };

  const signature = await privySignTypedData(walletId, typedData);
  const orderBody = useV1Fallback
    ? {
        order: {
          salt: Number(salt),
          maker: safeAddress,
          signer: eoaAddress,
          taker: zeroAddress,
          tokenId,
          makerAmount: String(makerAmountRaw),
          takerAmount: String(takerAmountRaw),
          expiration: "0",
          nonce: "0",
          feeRateBps: "0",
          side,
          signatureType: 2,
          signature,
        },
        owner: creds.apiKey,
        orderType,
      }
    : {
        order: {
          salt: Number(salt),
          maker: safeAddress,
          signer: eoaAddress,
          tokenId,
          makerAmount: String(makerAmountRaw),
          takerAmount: String(takerAmountRaw),
          side,
          signatureType: 2,
          timestamp,
          metadata: zeroMetadata,
          builder: builderAddr,
          signature,
        },
        owner: creds.apiKey,
        orderType,
      };
  const bodyStr = JSON.stringify(orderBody);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...l2Headers(eoaAddress, creds, "POST", "/order", bodyStr),
    ...builderHeaders("POST", "/order", bodyStr),
  };

  return {
    orderBody,
    bodyStr,
    headers,
    endpoint: `${CLOB_API}/order`,
    estShares,
    execPrice: price,
  };
}

/** Signs and posts a CLOB order with automatic V1 compatibility fallback if V2 exchange rejects signature schema. */
export async function submitClobOrder(params: Omit<Parameters<typeof signV2ClobOrder>[0], "useV1Fallback">) {
  const v2 = await signV2ClobOrder({ ...params, useV1Fallback: false });
  let res = await fetch(v2.endpoint, {
    method: "POST",
    headers: v2.headers,
    body: v2.bodyStr,
    signal: AbortSignal.timeout(15_000),
  });
  let text = await res.text();
  if (!res.ok && /signature|domain|version|field/i.test(text)) {
    const v1 = await signV2ClobOrder({ ...params, useV1Fallback: true });
    res = await fetch(v1.endpoint, {
      method: "POST",
      headers: v1.headers,
      body: v1.bodyStr,
      signal: AbortSignal.timeout(15_000),
    });
    text = await res.text();
  }
  const parsed = (() => {
    try {
      return JSON.parse(text) as { orderID?: string; success?: boolean; errorMsg?: string; status?: string };
    } catch {
      return { errorMsg: text.slice(0, 180) };
    }
  })();
  if (!res.ok || parsed.success === false) {
    throw new Error(parsed.errorMsg || `CLOB /order answered ${res.status}`);
  }
  return {
    orderId: parsed.orderID ?? "",
    status: parsed.status ?? "matched",
    estShares: v2.estShares,
    execPrice: v2.execPrice,
  };
}
