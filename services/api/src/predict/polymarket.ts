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
    image: raw.image ? String(raw.image) : null,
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

function normalizeEvent(raw: Record<string, unknown>): NormalizedEvent {
  const marketsRaw = Array.isArray(raw.markets) ? (raw.markets as Record<string, unknown>[]) : [];
  const markets = marketsRaw
    .map(normalizeMarket)
    .filter((m) => m.clobTokenIds.length >= 2 && !m.closed)
    .sort((a, b) => b.volume24hr - a.volume24hr || b.volumeNum - a.volumeNum);
  const allMarkets = markets.length > 0 ? markets : marketsRaw.map(normalizeMarket);
  const { category, tags } = extractTags(raw);
  return {
    id: String(raw.id ?? ""),
    slug: String(raw.slug ?? ""),
    title: String(raw.title ?? ""),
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
  iran: "iran",
};

export async function listPredictMarkets(params: {
  category?: string;
  q?: string;
  sort?: "volume24hr" | "volume" | "liquidity" | "endDate";
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(48, Math.max(1, Number(params.limit) || 24));
  const offset = Math.max(0, Number(params.offset) || 0);
  const sort = params.sort ?? "volume24hr";
  const category = (params.category ?? "all").trim().toLowerCase();
  const q = (params.q ?? "").trim().toLowerCase();
  const isFeedSpecial = category === "all" || category === "trending" || category === "breaking" || category === "new";
  const tagSlug = !isFeedSpecial ? CATEGORY_ALIAS[category] ?? category : "";
  const effectiveOrder = category === "new" && !params.sort ? "id" : sort;

  const cacheKey = `predict:events:${effectiveOrder}:${category}:${q}:${limit}:${offset}`;
  const res = await withCache(cacheKey, 60_000, async () => {
    const u = new URL(`${GAMMA_API}/events`);
    u.searchParams.set("active", "true");
    u.searchParams.set("closed", "false");
    u.searchParams.set("limit", String(q || (!isFeedSpecial || category === "breaking") ? 80 : limit));
    u.searchParams.set("offset", String(offset));
    u.searchParams.set("order", effectiveOrder);
    u.searchParams.set("ascending", effectiveOrder === "endDate" ? "true" : "false");
    if (tagSlug && !q) {
      u.searchParams.set("tag_slug", tagSlug);
    }

    const r = await fetch(u.toString(), { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) throw new Error(`Gamma /events answered ${r.status}`);
    let rows = ((await r.json()) as Record<string, unknown>[]).map(normalizeEvent);
    rows = rows.filter((ev) => ev.markets.length > 0 && ev.markets.some((m) => m.clobTokenIds.length >= 2));

    if (category === "breaking" && !q) {
      rows.sort((a, b) => {
        const da = Math.abs(a.primaryMarket?.oneDayPriceChange ?? 0);
        const db = Math.abs(b.primaryMarket?.oneDayPriceChange ?? 0);
        return db - da || b.volume24hr - a.volume24hr;
      });
    }

    if (!isFeedSpecial && q) {
      const needle = category === "pop-culture" ? "culture" : category;
      rows = rows.filter(
        (ev) =>
          ev.category.toLowerCase().includes(needle) ||
          ev.tags.some((t) => t.toLowerCase().includes(needle)) ||
          ev.title.toLowerCase().includes(needle),
      );
    }
    if (q) {
      rows = rows.filter(
        (ev) =>
          ev.title.toLowerCase().includes(q) ||
          ev.description.toLowerCase().includes(q) ||
          ev.tags.some((t) => t.toLowerCase().includes(q)) ||
          ev.markets.some((m) => m.question.toLowerCase().includes(q)),
      );
    }
    // Backfill if tag filter yielded empty (Gamma tag_slug sometimes differs from display category)
    if (rows.length === 0 && !isFeedSpecial && !q) {
      const fb = await fetch(
        `${GAMMA_API}/events?active=true&closed=false&limit=100&order=${encodeURIComponent(effectiveOrder)}&ascending=false`,
        { signal: AbortSignal.timeout(12_000) },
      );
      if (fb.ok) {
        const needle = category === "pop-culture" ? "culture" : category;
        rows = ((await fb.json()) as Record<string, unknown>[])
          .map(normalizeEvent)
          .filter((ev) => ev.markets.length > 0)
          .filter(
            (ev) =>
              ev.category.toLowerCase().includes(needle) ||
              ev.tags.some((t) => t.toLowerCase().includes(needle)) ||
              ev.title.toLowerCase().includes(needle) ||
              ev.description.toLowerCase().includes(needle),
          );
      }
    }
    return rows.slice(0, limit).map((ev) => ({
      ...ev,
      description: ev.description.length > 260 ? `${ev.description.slice(0, 260)}…` : ev.description,
      marketCount: ev.markets.length,
      markets: ev.markets.slice(0, 4),
    }));
  });

  return { ok: true as const, events: res.value ?? [] };
}

/** Pre-warms trending & fast crypto markets into memory cache so cold page loads hit warm cache. */
export async function warmPredict() {
  await Promise.allSettled([
    listPredictMarkets({ category: "trending", sort: "volume24hr", limit: 24 }),
    listFastCryptoMarkets(),
  ]);
}

/** Discovers live Polymarket 5m and 15m Up/Down crypto rounds across BTC, ETH, SOL, XRP. */
export async function listFastCryptoMarkets() {
  const res = await withCache("predict:fast:rounds", 8_000, async () => {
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

    const rounds = await Promise.all(
      configs.map(async (cfg): Promise<FastRound | null> => {
        const curStart = Math.floor(nowSec / cfg.intervalSec) * cfg.intervalSec;
        const candidates = [curStart, curStart + cfg.intervalSec, curStart - cfg.intervalSec];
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

    return rounds.filter((x): x is FastRound => x !== null);
  });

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
  const res = await withCache(`predict:book:${tokenId}`, 4_000, async () => {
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
  interval: "1h" | "6h" | "1d" | "1w" | "1m" | "max" = "1d",
) {
  const fidelityMap: Record<string, number> = {
    "1h": 1,
    "6h": 5,
    "1d": 15,
    "1w": 60,
    "1m": 360,
    max: 720,
  };
  const fidelity = fidelityMap[interval] ?? 15;
  const res = await withCache(`predict:hist:${tokenId}:${interval}`, 20_000, async () => {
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

export async function getPredictEvent(slug: string, tokenId?: string) {
  const ev = await withCache(`predict:event:${slug}`, 12_000, async () => {
    const r = await fetch(`${GAMMA_API}/events?slug=${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) throw new Error(`Gamma event answered ${r.status}`);
    const arr = (await r.json()) as Record<string, unknown>[];
    if (!arr?.[0]) return null;
    return normalizeEvent(arr[0]);
  });
  if (!ev.value) return { ok: false as const, error: "Market not found." };
  const activeToken = tokenId || ev.value.primaryMarket?.clobTokenIds?.[0] || "";
  const [book, history] = activeToken
    ? await Promise.all([
        getPredictBook(activeToken).catch(() => null),
        getPredictHistory(activeToken, "1d").catch(() => ({ ok: true, history: [] })),
      ])
    : [null, { ok: true, history: [] }];
  return {
    ok: true as const,
    event: ev.value,
    book,
    history: history.history,
    feeBps: predictFeeBps(),
  };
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
