"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { ensureSession, sessionToken } from "@/lib/session";
import { invalidateShared, loadShared, useShared, useSharedMany } from "@/lib/useShared";
import { useWallet } from "@/wallet/WalletContext";

export type PredictMarket = {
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

export type PredictEvent = {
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
  markets: PredictMarket[];
  marketCount?: number;
  primaryMarket: PredictMarket | null;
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

export type PredictOrderBook = {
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

export type PredictHistoryPoint = { t: number; p: number };

export type PredictPosition = {
  tokenId: string;
  conditionId: string;
  slug: string;
  eventSlug: string;
  title: string;
  outcome: string;
  image: string | null;
  shares: number;
  avgPrice: number;
  curPrice: number;
  valueUsd: number;
  initialUsd: number;
  pnlUsd: number;
  pnlPct: number;
  redeemable: boolean;
  negRisk: boolean;
  outcomeIndex: number;
  endDate: string | null;
  status: "open" | "resolving" | "claimable" | "lost";
};

export type PredictIntent = {
  id: string;
  kind: string;
  status: string;
  event_slug: string;
  question: string;
  outcome: string;
  side: string;
  amount_usd: number;
  filled_shares: number;
  avg_price: number;
  stellar_tx_hash: string;
  polygon_tx_hash: string;
  error: string;
  created_at: string;
};

export type PredictPortfolio = {
  ok: true;
  provisioned: boolean;
  account: {
    stellarAddress: string;
    safeAddress: string | null;
    eoaAddress: string | null;
    safeDeployed: boolean;
    approved: boolean;
    keepCredit: boolean;
  };
  cash: {
    nativeUsdc: number;
    usdcE: number;
    pUsd: number;
    totalCashUsd: number;
  };
  open: PredictPosition[];
  resolving: PredictPosition[];
  claimable: PredictPosition[];
  lost: PredictPosition[];
  totals: {
    positionsValueUsd: number;
    claimableUsd: number;
    unrealizedPnlUsd: number;
    totalEquityUsd: number;
  };
  intents: PredictIntent[];
};

const EMPTY_PORTFOLIO: PredictPortfolio = {
  ok: true,
  provisioned: false,
  account: {
    stellarAddress: "",
    safeAddress: null,
    eoaAddress: null,
    safeDeployed: false,
    approved: false,
    keepCredit: false,
  },
  cash: { nativeUsdc: 0, usdcE: 0, pUsd: 0, totalCashUsd: 0 },
  open: [],
  resolving: [],
  claimable: [],
  lost: [],
  totals: { positionsValueUsd: 0, claimableUsd: 0, unrealizedPnlUsd: 0, totalEquityUsd: 0 },
  intents: [],
};

export const PREDICT_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const PREDICT_FEE_PCT = 0.1;

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export function fmtCents(prob: number): string {
  const c = Math.max(0.1, Math.min(99.9, prob * 100));
  if (c > 99 || c < 1) return `${c.toFixed(1)}¢`;
  return `${c >= 10 || Number.isInteger(c) ? Math.round(c) : c.toFixed(1)}¢`;
}

export function fmtPct(prob: number): string {
  const pct = Math.max(0, Math.min(100, prob * 100));
  if (pct > 99 && pct < 99.95) return `${pct.toFixed(1)}%`;
  return `${pct >= 10 || pct === 0 ? Math.round(pct) : pct.toFixed(1)}%`;
}

export function usePredictMarkets(params: {
  category: string;
  tag?: string;
  q: string;
  sort: "volume24hr" | "volume" | "liquidity" | "endDate";
}) {
  const qNorm = params.q.trim().toLowerCase();
  const tagNorm = (params.tag ?? "").trim().toLowerCase();
  const limit = params.category === "crypto" && !tagNorm ? 96 : 36;
  const key = `predict:mkts:v5:${params.category}:${tagNorm}:${params.sort}:${qNorm}:${limit}`;
  const buildPath = useCallback(
    (offset: number) => {
      const sp = new URLSearchParams({
        category: params.category,
        sort: params.sort,
        q: params.q.trim(),
        limit: String(limit),
        offset: String(offset),
      });
      if (tagNorm) sp.set("tag", tagNorm);
      return `/api/predict/markets?${sp.toString()}`;
    },
    [params.category, params.sort, params.q, limit, tagNorm],
  );

  type MktResp = { ok?: boolean; events?: PredictEvent[]; hasMore?: boolean; nextOffset?: number };
  const [retrying, setRetrying] = useState(false);
  const [extraEvents, setExtraEvents] = useState<PredictEvent[]>([]);
  const [pageCursor, setPageCursor] = useState<{ nextOffset: number; hasMore: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const activeKeyRef = useRef(key);
  activeKeyRef.current = key;

  useEffect(() => {
    setExtraEvents([]);
    setPageCursor(null);
    setLoadingMore(false);
    loadingMoreRef.current = false;
  }, [key]);

  const fetchFirstPage = useCallback(async (): Promise<MktResp | null> => {
    try {
      const res = await apiJson<MktResp>(buildPath(0));
      if (!res?.ok) return null;
      if (!qNorm && !tagNorm && (!Array.isArray(res.events) || res.events.length === 0)) {
        return null;
      }
      return res;
    } catch {
      return null;
    }
  }, [buildPath, qNorm, tagNorm]);

  const { value, loading, error } = useShared<MktResp | null>(
    key,
    fetchFirstPage,
    45_000,
  );

  const retry = useCallback(() => {
    setRetrying(true);
    setExtraEvents([]);
    setPageCursor(null);
    void loadShared(key, fetchFirstPage, 45_000, true)
      .catch(() => null)
      .finally(() => setRetrying(false));
  }, [key, fetchFirstPage]);

  const baseEvents = value?.events ?? [];
  const events = (() => {
    if (extraEvents.length === 0) return baseEvents;
    const seen = new Set<string>(baseEvents.map((e) => e.id));
    const merged = [...baseEvents];
    for (const ev of extraEvents) {
      if (!seen.has(ev.id)) {
        seen.add(ev.id);
        merged.push(ev);
      }
    }
    return merged;
  })();

  const effectiveHasMore =
    pageCursor != null ? pageCursor.hasMore : Boolean(value?.hasMore);
  const effectiveNextOffset =
    pageCursor != null ? pageCursor.nextOffset : (value?.nextOffset ?? baseEvents.length);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !effectiveHasMore || !value?.ok) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const reqKey = activeKeyRef.current;
    try {
      let curOffset = effectiveNextOffset;
      let more: boolean = effectiveHasMore;
      const collected: PredictEvent[] = [];
      // If an intermediate Gamma page had only settled/filtered markets, step up to 2 pages so scroll never stalls empty.
      for (let step = 0; step < 2 && more; step += 1) {
        const res = await apiJson<MktResp>(buildPath(curOffset));
        if (activeKeyRef.current !== reqKey) return;
        if (!res?.ok) {
          more = false;
          break;
        }
        const batch = Array.isArray(res.events) ? res.events : [];
        collected.push(...batch);
        curOffset = typeof res.nextOffset === "number" && res.nextOffset > curOffset ? res.nextOffset : curOffset + limit;
        more = Boolean(res.hasMore);
        if (collected.length > 0) break;
      }
      if (activeKeyRef.current !== reqKey) return;
      if (collected.length > 0) {
        setExtraEvents((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          const next = [...prev];
          for (const ev of collected) {
            if (!seen.has(ev.id)) {
              seen.add(ev.id);
              next.push(ev);
            }
          }
          return next;
        });
      }
      setPageCursor({ nextOffset: curOffset, hasMore: more });
    } catch {
      // Keep current items intact; user can scroll again to retry
    } finally {
      if (activeKeyRef.current === reqKey) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [buildPath, effectiveHasMore, effectiveNextOffset, limit, value?.ok]);

  const ready = Boolean(value?.ok);
  return {
    events,
    ready,
    loading: retrying || loading || (!value && !error),
    loadingMore,
    hasMore: effectiveHasMore,
    loadMore,
    failed: Boolean(error && !loading && !retrying && events.length === 0),
    error,
    retry,
    refresh: () => invalidateShared(key),
  };
}

export function useFastCryptoMarkets() {
  type FastResp = { ok?: boolean; rounds?: FastRound[] };
  const lastRoundsRef = useRef<FastRound[]>([]);
  const { value, loading } = useShared<FastResp | null>(
    "predict:fast",
    async () => {
      try {
        const res = await apiJson<FastResp>("/api/predict/fast");
        return res?.ok && Array.isArray(res.rounds) && res.rounds.length > 0 ? res : null;
      } catch {
        return null;
      }
    },
    10_000,
  );
  const liveRounds = value?.rounds;
  if (liveRounds && liveRounds.length > 0) {
    lastRoundsRef.current = liveRounds;
  }
  const rounds = liveRounds && liveRounds.length > 0 ? liveRounds : lastRoundsRef.current;
  return {
    rounds,
    loading: loading && rounds.length === 0,
    refresh: () => invalidateShared("predict:fast"),
  };
}

export function usePredictEvent(slug: string | null, tokenId?: string | null) {
  const key = slug ? `predict:ev:v3:${slug}:${tokenId ?? "primary"}` : null;
  type EventResp = {
    ok?: boolean;
    event?: PredictEvent;
    book?: PredictOrderBook | null;
    history?: PredictHistoryPoint[];
    histories?: Record<string, PredictHistoryPoint[]>;
    feeBps?: number;
    error?: string;
  };
  const { value, loading, error } = useShared<EventResp | null>(
    key,
    () =>
      apiJson<EventResp>(
        `/api/predict/event?slug=${encodeURIComponent(slug ?? "")}${tokenId ? `&tokenId=${encodeURIComponent(tokenId)}` : ""}`,
      ).catch(() => null),
    10_000,
  );
  return {
    event: value?.event ?? null,
    book: value?.book ?? null,
    history: value?.history ?? [],
    histories: value?.histories ?? {},
    feeBps: value?.feeBps ?? 10,
    loading: Boolean(slug && loading && !value),
    error: error ? "Network error loading market." : value && value.ok === false ? value.error ?? "Market unavailable" : null,
    refresh: () => {
      if (key) invalidateShared(key);
    },
  };
}

export function usePredictPortfolio(address: string | null) {
  const key = address ? `predict:acct:${address}` : null;
  const { value, loading, error } = useShared<PredictPortfolio | null>(
    key,
    () =>
      apiJson<PredictPortfolio>(`/api/predict/portfolio?address=${encodeURIComponent(address ?? "")}`)
        .then((r) => (r?.ok && r.totals ? r : null))
        .catch(() => null),
    15_000,
  );
  return {
    portfolio: value?.ok && value.totals ? value : EMPTY_PORTFOLIO,
    loading: Boolean(address && loading && !value),
    error,
    refresh: () => {
      if (key) invalidateShared(key);
    },
  };
}

export function usePredictPortfolios(addresses: string[]) {
  const keys = addresses.filter(Boolean).map((a) => `predict:acct:${a}`);
  const { values, loading } = useSharedMany<PredictPortfolio | null>(
    keys,
    (k) => () =>
      apiJson<PredictPortfolio>(`/api/predict/portfolio?address=${encodeURIComponent(k.slice("predict:acct:".length))}`)
        .then((r) => (r?.ok && r.totals ? r : null))
        .catch(() => null),
    20_000,
  );
  return {
    byAddress: values,
    loading,
  };
}

/** Checks client region first via browser IP (and falls back to Seidar API geoblock). */
export function usePredictGeoblock() {
  const [geo, setGeo] = useState<{ blocked: boolean; country?: string }>({ blocked: false });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("https://polymarket.com/api/geoblock", { signal: AbortSignal.timeout(5_000) });
        if (res.ok) {
          const j = (await res.json()) as { blocked?: boolean; country?: string };
          if (live) setGeo({ blocked: Boolean(j.blocked), country: j.country });
          return;
        }
      } catch {
        // Fallback to backend check
      }
      try {
        const fb = await apiJson<{ blocked?: boolean; country?: string }>("/api/predict/geoblock");
        if (live && fb) setGeo({ blocked: Boolean(fb.blocked), country: fb.country });
      } catch {
        /* non-blocking */
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return geo;
}

/** Ensures a valid SEP-53 wallet session and posts authenticated JSON to `/api/predict/*`. */
export function usePredictActions() {
  const { activeWallet } = useWallet();
  const authedPost = useCallback(
    async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
      if (!activeWallet) throw new Error("Connect a Stellar wallet first.");
      let token = sessionToken(activeWallet.address);
      if (!token) {
        token = await ensureSession(activeWallet.address, activeWallet.walletId);
      }
      const res = await apiJson<T>(path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!res) throw new Error("Request failed — please retry.");
      return res;
    },
    [activeWallet],
  );
  return { authedPost };
}
