"use client";

import { useCallback, useEffect, useState } from "react";
import { apiJson } from "@/lib/api";
import { ensureSession, sessionToken } from "@/lib/session";
import { invalidateShared, useShared, useSharedMany } from "@/lib/useShared";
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
  return `${c >= 10 || Number.isInteger(c) ? Math.round(c) : c.toFixed(1)}¢`;
}

export function fmtPct(prob: number): string {
  const pct = Math.max(0, Math.min(100, prob * 100));
  return `${pct >= 10 || pct === 0 ? Math.round(pct) : pct.toFixed(1)}%`;
}

export function usePredictMarkets(params: {
  category: string;
  q: string;
  sort: "volume24hr" | "volume" | "liquidity" | "endDate";
}) {
  const key = `predict:mkts:${params.category}:${params.sort}:${params.q.trim().toLowerCase()}`;
  const path = `/api/predict/markets?category=${encodeURIComponent(params.category)}&sort=${encodeURIComponent(params.sort)}&q=${encodeURIComponent(params.q.trim())}&limit=24`;
  type MktResp = { ok?: boolean; events?: PredictEvent[] };
  const { value, loading, error } = useShared<MktResp | null>(
    key,
    async () => {
      try {
        const res = await apiJson<MktResp>(path);
        return res?.ok ? res : null;
      } catch {
        return null;
      }
    },
    45_000,
  );
  const ready = Boolean(value?.ok);
  return {
    events: value?.events ?? [],
    ready,
    loading: loading || (!value && !error),
    error,
    refresh: () => invalidateShared(key),
  };
}

export function useFastCryptoMarkets() {
  type FastResp = { ok?: boolean; rounds?: FastRound[] };
  const { value, loading } = useShared<FastResp | null>(
    "predict:fast",
    async () => {
      try {
        const res = await apiJson<FastResp>("/api/predict/fast");
        return res?.ok ? res : null;
      } catch {
        return null;
      }
    },
    10_000,
  );
  return {
    rounds: value?.rounds ?? [],
    loading: loading && !value,
    refresh: () => invalidateShared("predict:fast"),
  };
}

export function usePredictEvent(slug: string | null, tokenId?: string | null) {
  const key = slug ? `predict:ev:${slug}:${tokenId ?? "primary"}` : null;
  type EventResp = {
    ok?: boolean;
    event?: PredictEvent;
    book?: PredictOrderBook | null;
    history?: PredictHistoryPoint[];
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
    () => apiJson<PredictPortfolio>(`/api/predict/portfolio?address=${encodeURIComponent(address ?? "")}`).catch(() => null),
    15_000,
  );
  return {
    portfolio: value?.ok ? value : EMPTY_PORTFOLIO,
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
    (k) => () => apiJson<PredictPortfolio>(`/api/predict/portfolio?address=${encodeURIComponent(k.slice("predict:acct:".length))}`).catch(() => null),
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
