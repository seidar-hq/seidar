"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import GavelRoundedIcon from "@mui/icons-material/GavelRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import { apiJson } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { CoinIcon } from "./CryptoMarketsHub";
import { CryptoSpotPriceChart } from "./CryptoSpotPriceChart";
import { FastCryptoLiveChart } from "./FastCryptoLiveChart";
import { PredictProbabilityChart, type ProbRange, type ProbSeries } from "./PredictProbabilityChart";
import { PredictTradeTicket } from "./PredictTradeTicket";
import { RollingText, StrikeArrowIcon, parseStrikeLabel } from "./RollingNumber";
import { EventCountdown, TeamLogoBadge } from "./TeamLogoBadge";
import {
  classifySportsMarket,
  detectCryptoPriceEvent,
  detectEventCoin,
  detectFastCryptoEvent,
  extractMatchup,
  getMarketResolution,
  isFinalPeriod,
  isYesNoMarket,
  parseScore,
  resolveTeamVisual,
  type SportsMarketGroup,
} from "./predictTeams";
import {
  fmtCents,
  fmtCompactUsd,
  fmtPct,
  type PredictEvent,
  type PredictHistoryPoint,
  type PredictMarket,
  type PredictOrderBook,
  type PredictPortfolio,
} from "./usePredict";

const RACE_COLORS = ["#38BDF8", "#EF4444", "#22C55E", "#F59E0B"];

const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
`;

const DEFAULT_UMA_RESOLVER = "0x65070BE91477460D8A7AeEb94ef92fe056C2f2A7";

function fmtOpenedDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function fmtShortAddr(addr: string): string {
  const s = addr.trim();
  if (s.length <= 14) return s;
  return `${s.slice(0, 11)}...`;
}

function UmaReviewCountdown({ targetIso }: { targetIso: string | null | undefined }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const targetMs = targetIso ? Date.parse(targetIso) : NaN;
  const active = Number.isFinite(targetMs) && targetMs > nowMs;

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const text = d > 0 ? `${d}d ${h}h ${m}m ${s}s` : `${h}h ${m}m ${s}s`;
  return (
    <Typography
      component="span"
      sx={{
        fontSize: "0.84375rem",
        fontWeight: 700,
        color: "#3B82F6",
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {text}
    </Typography>
  );
}

function fmtKickoff(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function fmtExactProb(p: number): string {
  const v = Math.max(0, Math.min(100, p * 100));
  return `${v >= 10 && Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)}%`;
}

export function MarketDetailView({
  event,
  book,
  initialHistory,
  initialHistories,
  selectedMarketId,
  initialOutcomeIdx,
  portfolio,
  geoblocked,
  onBack,
  onSelectMarket,
  onRefreshPortfolio,
  onOpenEvent,
}: {
  event: PredictEvent;
  book: PredictOrderBook | null;
  initialHistory: PredictHistoryPoint[];
  initialHistories?: Record<string, PredictHistoryPoint[]>;
  selectedMarketId: string | null;
  initialOutcomeIdx: 0 | 1;
  portfolio: PredictPortfolio;
  geoblocked: boolean;
  onBack: () => void;
  onSelectMarket: (market: PredictMarket, outcomeIdx?: 0 | 1) => void;
  onRefreshPortfolio: () => void;
  onOpenEvent?: (slug: string) => void;
}) {
  const matchup = useMemo(() => extractMatchup(event), [event]);
  const primaryMarket = matchup?.primaryMarket ?? event.primaryMarket ?? event.markets[0];
  const activeMarket =
    event.markets.find((m) => m.id === selectedMarketId) ?? primaryMarket;

  const [outcomeIdx, setOutcomeIdx] = useState<0 | 1>(initialOutcomeIdx);
  const [range, setRange] = useState<ProbRange>("max");
  const [sportsGroup, setSportsGroup] = useState<"all" | SportsMarketGroup>("all");
  const [liveBook, setLiveBook] = useState<PredictOrderBook | null>(book);
  const [booksByToken, setBooksByToken] = useState<Record<string, PredictOrderBook>>(() => {
    const initTok = (event.primaryMarket ?? event.markets[0])?.clobTokenIds?.[0];
    return initTok && book ? { [initTok]: book } : {};
  });
  const [historiesMap, setHistoriesMap] = useState<Record<string, PredictHistoryPoint[]>>(() => {
    const seeded: Record<string, PredictHistoryPoint[]> = { ...(initialHistories ?? {}) };
    const primTok = primaryMarket?.clobTokenIds?.[0];
    if (primTok && !seeded[primTok] && initialHistory.length > 0) {
      seeded[primTok] = initialHistory;
    }
    return seeded;
  });
  const [histLoading, setHistLoading] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesTextExpanded, setRulesTextExpanded] = useState(false);
  const [bookOpen, setBookOpen] = useState(true);
  const [showResolved, setShowResolved] = useState(false);

  useEffect(() => {
    setOutcomeIdx(initialOutcomeIdx);
  }, [initialOutcomeIdx, activeMarket?.id]);

  useEffect(() => {
    setLiveBook(book);
  }, [book]);

  useEffect(() => {
    setSportsGroup("all");
    setShowResolved(false);
  }, [event.slug]);

  const fastMeta = useMemo(() => detectFastCryptoEvent(event), [event]);
  const cryptoPriceMeta = useMemo(() => detectCryptoPriceEvent(event), [event]);
  const eventCoin = useMemo(() => detectEventCoin(event), [event]);
  const [nowSec, setNowSec] = useState(0);
  useEffect(() => {
    if (!fastMeta) return;
    const sync = () => setNowSec(Math.floor(Date.now() / 1000));
    sync();
    const id = setInterval(sync, 1000);
    return () => clearInterval(id);
  }, [fastMeta]);
  const fastRoundEnded = Boolean(fastMeta && nowSec > 0 && nowSec >= fastMeta.endTime);

  const isMulti = useMemo(
    () => !matchup && event.markets.length > 1 && isYesNoMarket(primaryMarket),
    [matchup, event.markets.length, primaryMarket],
  );

  const resolution = useMemo(
    () =>
      activeMarket
        ? getMarketResolution(event, activeMarket, matchup, fastRoundEnded)
        : null,
    [event, activeMarket, matchup, fastRoundEnded],
  );
  const resolutionClosed = Boolean(resolution?.isClosed);
  const matchupResolution = useMemo(
    () =>
      matchup
        ? getMarketResolution(event, matchup.primaryMarket, matchup, fastRoundEnded)
        : null,
    [event, matchup, fastRoundEnded],
  );
  const isEventFinal = Boolean(
    event.closed ||
      event.ended ||
      isFinalPeriod(event.period) ||
      matchupResolution?.isClosed,
  );

  const viewingPrimaryMatchupLeg = Boolean(
    matchup &&
      activeMarket &&
      (activeMarket.id === matchup.leftMarket.id ||
        activeMarket.id === matchup.rightMarket.id ||
        activeMarket.id === matchup.drawMarket?.id),
  );
  const viewingSecondaryInMatchup = Boolean(matchup && !viewingPrimaryMatchupLeg);

  const activeTokenId = activeMarket?.clobTokenIds?.[outcomeIdx] ?? activeMarket?.clobTokenIds?.[0] ?? "";
  const tok0Id = activeMarket?.clobTokenIds?.[0] ?? "";
  const tok1Id = activeMarket?.clobTokenIds?.[1] ?? "";

  // Real-time Polymarket CLOB orderbook WebSocket + fast REST polling fallback so bids/asks and spread update continuously
  useEffect(() => {
    if (!activeTokenId || resolutionClosed) return;
    let live = true;
    let ws: WebSocket | null = null;
    let wsHeartbeat: ReturnType<typeof setInterval> | null = null;
    const pollMs = fastMeta ? 1_500 : 2_000;
    const tokensToPoll = Array.from(new Set([tok0Id, tok1Id, activeTokenId].filter(Boolean)));

    const applyBookUpdate = (tid: string, nextBook: PredictOrderBook) => {
      if (!live) return;
      setBooksByToken((prev) => ({ ...prev, [tid]: nextBook }));
      if (tid === activeTokenId) {
        setLiveBook(nextBook);
      }
    };

    const normalizeBook = (
      rawBids: Array<{ price: string | number; size: string | number }>,
      rawAsks: Array<{ price: string | number; size: string | number }>,
      prev?: PredictOrderBook | null,
    ): PredictOrderBook => {
      const bids = rawBids
        .map((b) => ({ price: Number(b.price), size: Number(b.size) }))
        .filter((b) => Number.isFinite(b.price) && Number.isFinite(b.size) && b.size > 0)
        .sort((a, b) => b.price - a.price)
        .slice(0, 12);
      const asks = rawAsks
        .map((a) => ({ price: Number(a.price), size: Number(a.size) }))
        .filter((a) => Number.isFinite(a.price) && Number.isFinite(a.size) && a.size > 0)
        .sort((a, b) => a.price - b.price)
        .slice(0, 12);
      const bestBid = bids[0]?.price ?? prev?.bestBid ?? null;
      const bestAsk = asks[0]?.price ?? prev?.bestAsk ?? null;
      const midpoint =
        bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : (bestBid ?? bestAsk ?? prev?.midpoint ?? null);
      const spread = bestBid != null && bestAsk != null ? Math.max(0, bestAsk - bestBid) : (prev?.spread ?? null);
      return {
        bids,
        asks,
        bestBid,
        bestAsk,
        midpoint,
        spread,
        tickSize: prev?.tickSize ?? 0.01,
        minOrderSize: prev?.minOrderSize ?? 5,
        negRisk: prev?.negRisk ?? Boolean(activeMarket?.negRisk),
        lastTradePrice: prev?.lastTradePrice ?? midpoint ?? null,
      };
    };

    const pullBooks = () => {
      Promise.all(
        tokensToPoll.map((tid) =>
          apiJson<{ ok?: boolean; book?: PredictOrderBook }>(
            `/api/predict/book?tokenId=${encodeURIComponent(tid)}&_t=${Date.now()}`,
          )
            .then((r) => (r?.ok && r.book ? ([tid, r.book] as const) : null))
            .catch(() => null),
        ),
      ).then((entries) => {
        if (!live) return;
        const next: Record<string, PredictOrderBook> = {};
        for (const entry of entries) {
          if (entry) next[entry[0]] = entry[1];
        }
        if (Object.keys(next).length > 0) {
          setBooksByToken((prev) => ({ ...prev, ...next }));
          if (next[activeTokenId]) {
            setLiveBook(next[activeTokenId]);
          }
        }
      });
    };

    // Subscribe directly to Polymarket CLOB Market WebSocket for instant sub-second book & price updates
    try {
      ws = new WebSocket("wss://ws-subscriptions-clob.polymarket.com/ws/market");
      ws.onopen = () => {
        if (!live || !ws) return;
        ws.send(JSON.stringify({ assets_ids: tokensToPoll, type: "market" }));
        wsHeartbeat = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            try {
              ws.send("PING");
            } catch {
              /* ignore */
            }
          }
        }, 15_000);
      };
      ws.onmessage = (ev) => {
        if (!live || typeof ev.data !== "string" || ev.data === "PONG") return;
        try {
          const parsed = JSON.parse(ev.data) as unknown;
          const msgs = Array.isArray(parsed) ? parsed : [parsed];
          for (const raw of msgs) {
            if (!raw || typeof raw !== "object") continue;
            const m = raw as {
              event_type?: string;
              asset_id?: string;
              bids?: Array<{ price: string; size: string }>;
              asks?: Array<{ price: string; size: string }>;
              price_changes?: Array<{
                asset_id?: string;
                price?: string;
                size?: string;
                side?: string;
                best_bid?: string;
                best_ask?: string;
              }>;
            };
            if (m.event_type === "book" && m.asset_id && (Array.isArray(m.bids) || Array.isArray(m.asks))) {
              applyBookUpdate(m.asset_id, normalizeBook(m.bids ?? [], m.asks ?? []));
            } else if (m.event_type === "price_change" && Array.isArray(m.price_changes)) {
              for (const ch of m.price_changes) {
                const tid = ch.asset_id;
                const px = Number(ch.price);
                const sz = Number(ch.size);
                const side = (ch.side ?? "").toUpperCase();
                if (!tid || !Number.isFinite(px) || !Number.isFinite(sz)) continue;
                setBooksByToken((prev) => {
                  const cur = prev[tid];
                  if (!cur) return prev;
                  const isBuy = side === "BUY" || side === "BID";
                  const list = (isBuy ? cur.bids : cur.asks).filter((lvl) => Math.abs(lvl.price - px) > 1e-6);
                  if (sz > 0) list.push({ price: px, size: sz });
                  const updated = normalizeBook(
                    isBuy ? list : cur.bids,
                    isBuy ? cur.asks : list,
                    cur,
                  );
                  if (tid === activeTokenId) setLiveBook(updated);
                  return { ...prev, [tid]: updated };
                });
              }
            }
          }
        } catch {
          /* ignore malformed WS frames */
        }
      };
    } catch {
      /* REST polling fallback keeps orderbook live */
    }

    pullBooks();
    const id = setInterval(pullBooks, pollMs);
    return () => {
      live = false;
      clearInterval(id);
      if (wsHeartbeat) clearInterval(wsHeartbeat);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [activeTokenId, tok0Id, tok1Id, fastMeta, resolutionClosed, activeMarket?.negRisk]);

  // Determine which tokens belong on the probability chart (prefer active markets over already-resolved legs)
  const topRaceMarkets = useMemo(() => {
    const open = event.markets.filter(
      (m) => !m.closed && m.acceptingOrders && (m.umaResolutionStatus ?? "").toLowerCase() !== "resolved",
    );
    return (open.length > 0 ? open : event.markets).slice(0, 4);
  }, [event.markets]);
  const chartTokenIds = useMemo(() => {
    if (fastMeta || cryptoPriceMeta) return [];
    if (matchup && viewingPrimaryMatchupLeg) {
      if (matchup.kind === "three-way") {
        return [matchup.leftTokenId, matchup.drawTokenId ?? "", matchup.rightTokenId].filter(Boolean);
      }
      return [matchup.leftTokenId, matchup.rightTokenId].filter(Boolean);
    }
    if (isMulti) {
      return topRaceMarkets.map((m) => m.clobTokenIds[0]).filter(Boolean);
    }
    if (!activeMarket) return [];
    return activeMarket.clobTokenIds.filter(Boolean).slice(0, 2);
  }, [fastMeta, cryptoPriceMeta, matchup, viewingPrimaryMatchupLeg, isMulti, topRaceMarkets, activeMarket]);

  // Fetch multi-series probability history whenever chart tokens or timeframe range change
  useEffect(() => {
    if (fastMeta || cryptoPriceMeta || chartTokenIds.length === 0) return;
    let live = true;
    setHistLoading(true);
    apiJson<{ ok?: boolean; histories?: Record<string, PredictHistoryPoint[]> }>(
      `/api/predict/histories?tokenIds=${encodeURIComponent(chartTokenIds.join(","))}&interval=${range}`,
    )
      .then((r) => {
        if (live && r?.ok && r.histories) {
          setHistoriesMap((prev) => ({ ...prev, ...r.histories }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setHistLoading(false);
      });
    return () => {
      live = false;
    };
  }, [fastMeta, cryptoPriceMeta, chartTokenIds, range]);

  const sportsGrouped = useMemo(() => {
    const groups: Record<SportsMarketGroup, PredictMarket[]> = {
      moneyline: [],
      spreads: [],
      totals: [],
      props: [],
    };
    if (!primaryMarket) return groups;
    for (const m of event.markets) {
      groups[classifySportsMarket(m, primaryMarket.id)].push(m);
    }
    return groups;
  }, [event.markets, primaryMarket]);

  if (!activeMarket || !resolution) return null;

  const scorePair = parseScore(event.score);
  const nScore0 = scorePair ? Number(scorePair[0]) : NaN;
  const nScore1 = scorePair ? Number(scorePair[1]) : NaN;
  const bothScoresNum = Number.isFinite(nScore0) && Number.isFinite(nScore1);
  const startCandidateIso = event.gameStartTime ?? primaryMarket?.gameStartTime ?? event.startDate;
  const startCandidateMs = startCandidateIso ? Date.parse(startCandidateIso) : NaN;
  const kickoffStr = fmtKickoff(event.gameStartTime ?? primaryMarket?.gameStartTime ?? event.endDate);

  let chartSeries: ProbSeries[] = [];
  if (matchup && viewingPrimaryMatchupLeg) {
    if (matchup.kind === "three-way") {
      chartSeries = [
        {
          id: matchup.leftTokenId || "left",
          label: matchup.leftName,
          shortLabel: matchup.leftVisual.abbr,
          color: matchup.color0,
          currentProb: matchup.leftProb,
          points: historiesMap[matchup.leftTokenId] ?? [],
        },
        {
          id: matchup.drawTokenId || "draw",
          label: "Draw",
          shortLabel: "Draw",
          color: "#94A3B8",
          currentProb: matchup.drawProb ?? 0.25,
          points: matchup.drawTokenId ? (historiesMap[matchup.drawTokenId] ?? []) : [],
        },
        {
          id: matchup.rightTokenId || "right",
          label: matchup.rightName,
          shortLabel: matchup.rightVisual.abbr,
          color: matchup.color1,
          currentProb: matchup.rightProb,
          points: historiesMap[matchup.rightTokenId] ?? [],
        },
      ];
    } else {
      const pts0Raw = historiesMap[matchup.leftTokenId] ?? [];
      const pts1Raw = historiesMap[matchup.rightTokenId] ?? [];
      const pts0 =
        pts0Raw.length > 0
          ? pts0Raw
          : pts1Raw.map((pt) => ({ t: pt.t, p: Math.max(0, Math.min(1, 1 - pt.p)) }));
      const pts1 =
        pts1Raw.length > 0
          ? pts1Raw
          : pts0Raw.map((pt) => ({ t: pt.t, p: Math.max(0, Math.min(1, 1 - pt.p)) }));
      chartSeries = [
        {
          id: matchup.leftTokenId || "left",
          label: matchup.leftName,
          shortLabel: matchup.leftName,
          color: matchup.color0,
          currentProb: matchup.leftProb,
          points: pts0,
        },
        {
          id: matchup.rightTokenId || "right",
          label: matchup.rightName,
          shortLabel: matchup.rightName,
          color: matchup.color1,
          currentProb: matchup.rightProb,
          points: pts1,
        },
      ];
    }
  } else if (isMulti) {
    chartSeries = topRaceMarkets.map((m, idx) => {
      const tok = m.clobTokenIds[0] ?? m.id;
      const lbl = m.groupItemTitle || m.question;
      return {
        id: tok,
        label: lbl,
        shortLabel: lbl.length > 18 ? `${lbl.slice(0, 16)}…` : lbl,
        color: RACE_COLORS[idx % RACE_COLORS.length],
        currentProb: m.outcomePrices[0] ?? 0.5,
        points: historiesMap[tok] ?? [],
      };
    });
  } else {
    // Binary single market: always plot the primary (Yes) probability curve (matching Polymarket/Jupiter)
    // so toggling Buy Yes / Buy No on the trade ticket never flips or distorts the chart.
    const tok0 = activeMarket.clobTokenIds[0] ?? `${activeMarket.id}-0`;
    const tok1 = activeMarket.clobTokenIds[1] ?? `${activeMarket.id}-1`;
    const pts0Raw = historiesMap[tok0] ?? [];
    const pts1Raw = historiesMap[tok1] ?? [];
    const pts0 =
      pts0Raw.length > 0
        ? pts0Raw
        : pts1Raw.map((pt) => ({ t: pt.t, p: Math.max(0, Math.min(1, 1 - pt.p)) }));
    const outLabel = activeMarket.outcomes[0] ?? "Yes";
    chartSeries = [
      {
        id: tok0,
        label: outLabel,
        shortLabel: outLabel,
        color: "#22C55E",
        currentProb: activeMarket.outcomePrices[0] ?? 0.5,
        points: pts0,
      },
    ];
  }

  const effectiveBook = booksByToken[activeTokenId] ?? liveBook ?? book;
  const book0 = tok0Id ? booksByToken[tok0Id] : null;
  const book1 = tok1Id ? booksByToken[tok1Id] : null;
  const liveP0 =
    book0?.bestAsk ??
    book0?.midpoint ??
    book0?.lastTradePrice ??
    (book1?.bestBid != null ? Math.max(0.001, Math.min(0.999, 1 - book1.bestBid)) : null) ??
    activeMarket.outcomePrices[0] ??
    0.5;
  const liveP1 =
    book1?.bestAsk ??
    book1?.midpoint ??
    book1?.lastTradePrice ??
    (book0?.bestBid != null ? Math.max(0.001, Math.min(0.999, 1 - book0.bestBid)) : null) ??
    activeMarket.outcomePrices[1] ??
    Math.max(0.001, Math.min(0.999, 1 - liveP0));
  const liveActiveMarket = {
    ...activeMarket,
    outcomePrices: [liveP0, liveP1],
  };
  const bids = effectiveBook?.bids.slice(0, 6) ?? [];
  const asks = effectiveBook?.asks.slice(0, 6) ?? [];
  const maxDepth = Math.max(1, ...bids.map((b) => b.size), ...asks.map((a) => a.size));
  const delta = activeMarket.oneDayPriceChange;
  const visibleSportsMarkets = sportsGroup === "all" ? event.markets : sportsGrouped[sportsGroup];

  const resolveLineTeamLogo = (rawLabel: string, fallbackIdx: 0 | 1) => {
    if (!matchup) return null;
    const cleaned = rawLabel.replace(/\s+[+-]\d+\.?\d*$/, "").trim();
    const low = cleaned.toLowerCase();
    if (/^(yes|no|over|under|draw|tie)$/i.test(low)) return null;
    if (low.includes(matchup.leftName.toLowerCase()) || low === matchup.leftVisual.abbr.toLowerCase()) {
      return matchup.leftVisual;
    }
    if (low.includes(matchup.rightName.toLowerCase()) || low === matchup.rightVisual.abbr.toLowerCase()) {
      return matchup.rightVisual;
    }
    return resolveTeamVisual(cleaned, fallbackIdx, event.teams);
  };

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        animation: `${fadeIn} 260ms ease`,
        "@media (prefers-reduced-motion: reduce)": { animation: "none" },
      }}
    >
      {/* Back breadcrumb */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
        <ButtonBase
          onClick={onBack}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
            px: "0.875rem",
            height: "2.25rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.section",
            color: "common.black",
            fontSize: "0.8125rem",
            fontWeight: 600,
            "&:hover": { backgroundColor: "surfaceBg.pill" },
          }}
        >
          <ArrowBackRoundedIcon sx={{ fontSize: "1rem" }} />
          All Markets
        </ButtonBase>
      </Box>

      {/* Main 2-column split trading workspace */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 25.5rem" },
          gap: "1rem",
          alignItems: "start",
        }}
      >
        {/* Left Analytics & Book Column */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
          {fastMeta ? (
            <FastCryptoLiveChart
              asset={fastMeta.asset}
              intervalSec={fastMeta.intervalSec}
              intervalLabel={fastMeta.intervalLabel}
              startTime={fastMeta.startTime}
              endTime={fastMeta.endTime}
              eventPriceToBeat={event.priceToBeat}
              volume={event.volume}
              image={event.image}
              onOpenNextRound={onOpenEvent}
            />
          ) : cryptoPriceMeta ? (
            <CryptoSpotPriceChart
              asset={cryptoPriceMeta.asset}
              chartColor={cryptoPriceMeta.chartColor}
              defaultRange={cryptoPriceMeta.defaultRange}
              title={event.title}
              category={event.category}
              liquidity={event.liquidity}
              volume={event.volume}
              endDate={event.endDate}
              image={event.image}
              countdownTargetMs={!isEventFinal && Number.isFinite(startCandidateMs) ? startCandidateMs : null}
            />
          ) : matchup ? (
            <Box
              sx={{
                borderRadius: "0.875rem",
                p: { xs: "1rem", sm: "1.375rem" },
                backgroundColor: "surfaceBg.section",
                display: "flex",
                flexDirection: "column",
                gap: "1.125rem",
              }}
            >
                  {/* Sports / H2H Top Header */}
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                      {event.image && (
                        <Box
                          component="img"
                          src={event.image}
                          alt={event.title}
                          sx={{
                            width: "2.875rem",
                            height: "2.875rem",
                            borderRadius: "0.75rem",
                            objectFit: "cover",
                            flexShrink: 0,
                            backgroundColor: "surfaceBg.softInset",
                          }}
                        />
                      )}
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200" }}>
                          {event.category}
                          {event.sportSlug ? ` · ${event.sportSlug.toUpperCase()}` : ""}
                        </Typography>
                        <Typography noWrap sx={{ fontSize: { xs: "1.1875rem", sm: "1.4375rem" }, fontWeight: 800, color: "common.black", lineHeight: 1.2 }}>
                          {event.title}
                        </Typography>
                      </Box>
                    </Box>

                    {isEventFinal ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          px: "0.75rem",
                          py: "0.35rem",
                          borderRadius: "0.625rem",
                          backgroundColor: "surfaceBg.softInset",
                        }}
                      >
                        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "grey.200" }}>
                          Final
                        </Typography>
                      </Box>
                    ) : (event.live || scorePair) ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.4rem",
                          px: "0.75rem",
                          py: "0.35rem",
                          borderRadius: "0.625rem",
                          backgroundColor: "rgba(239,68,68,0.14)",
                        }}
                      >
                        <Box sx={{ width: "0.45rem", height: "0.45rem", borderRadius: "50%", backgroundColor: "#EF4444" }} />
                        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#F87171" }}>Live</Typography>
                      </Box>
                    ) : Number.isFinite(startCandidateMs) ? (
                      <EventCountdown targetMs={startCandidateMs} />
                    ) : kickoffStr ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.35rem",
                          px: "0.75rem",
                          py: "0.35rem",
                          borderRadius: "0.625rem",
                          backgroundColor: "surfaceBg.softInset",
                          color: "grey.200",
                        }}
                      >
                        <ScheduleRoundedIcon sx={{ fontSize: "0.9rem" }} />
                        <Typography sx={{ fontSize: "0.75rem", fontWeight: 600 }}>{kickoffStr}</Typography>
                      </Box>
                    ) : null}
                  </Box>

                  {/* Centered Matchup / VS Scoreboard Header with Real Team Logos */}
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "1fr auto 1fr",
                      alignItems: "center",
                      gap: { xs: "0.75rem", sm: "1.5rem" },
                      py: "0.5rem",
                    }}
                  >
                    {/* Left Team */}
                    <ButtonBase
                      disableRipple
                      onClick={() => onSelectMarket(matchup.leftMarket, 0)}
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifySelf: "center",
                        gap: "0.45rem",
                        p: "0.5rem",
                        borderRadius: "0.75rem",
                        backgroundColor: "transparent",
                        transition: "opacity 150ms ease",
                        "&:hover": { opacity: 0.85 },
                      }}
                    >
                      <TeamLogoBadge
                        logo={matchup.leftVisual.logo}
                        fallbackLogo={matchup.leftVisual.fallbackLogo}
                        abbr={matchup.leftVisual.abbr}
                        bg={matchup.leftVisual.bg}
                        size="4rem"
                      />
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black", textAlign: "center" }}>
                        {matchup.leftName}
                      </Typography>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <Typography sx={{ fontSize: "0.875rem", fontWeight: 800, color: matchup.color0, fontVariantNumeric: "tabular-nums" }}>
                          {fmtExactProb(matchup.leftProb)}
                        </Typography>
                        {matchup.leftVisual.record && (
                          <Typography sx={{ fontSize: "0.72rem", color: "grey.200", fontWeight: 600 }}>
                            ({matchup.leftVisual.record})
                          </Typography>
                        )}
                      </Box>
                    </ButtonBase>

                    {/* Center Score / VS + Countdown / Optional 3-Way Draw Pill */}
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.35rem" }}>
                      {scorePair ? (
                        <>
                          <Typography
                            sx={{
                              fontSize: { xs: "1.75rem", sm: "2.25rem" },
                              fontWeight: 800,
                              color: "common.black",
                              lineHeight: 1,
                              letterSpacing: "0.02em",
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            <Box
                              component="span"
                              sx={{
                                color:
                                  isEventFinal && bothScoresNum && nScore0 < nScore1
                                    ? "grey.200"
                                    : "common.black",
                              }}
                            >
                              {scorePair[0]}
                            </Box>{" "}
                            <Box component="span" sx={{ color: "grey.200", fontWeight: 600 }}>
                              -
                            </Box>{" "}
                            <Box
                              component="span"
                              sx={{
                                color:
                                  isEventFinal && bothScoresNum && nScore1 < nScore0
                                    ? "grey.200"
                                    : "common.black",
                              }}
                            >
                              {scorePair[1]}
                            </Box>
                          </Typography>
                          {isEventFinal ? (
                            <Typography
                              sx={{
                                fontSize: "0.75rem",
                                fontWeight: 700,
                                color: "grey.200",
                                letterSpacing: "0.08em",
                                textTransform: "uppercase",
                              }}
                            >
                              FINAL
                            </Typography>
                          ) : (event.period || event.elapsed) ? (
                            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                              <Box sx={{ width: "0.4rem", height: "0.4rem", borderRadius: "50%", backgroundColor: "#EF4444" }} />
                              <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#F87171" }}>
                                {[event.period, event.elapsed].filter(Boolean).join(" · ")}
                              </Typography>
                            </Box>
                          ) : null}
                        </>
                      ) : (
                        <>
                          <Typography sx={{ fontSize: { xs: "1.375rem", sm: "1.75rem" }, fontWeight: 800, color: "grey.200", letterSpacing: "0.08em" }}>
                            VS
                          </Typography>
                          {isEventFinal ? (
                            <Typography
                              sx={{
                                fontSize: "0.75rem",
                                fontWeight: 700,
                                color: "grey.200",
                                letterSpacing: "0.08em",
                                textTransform: "uppercase",
                              }}
                            >
                              FINAL
                            </Typography>
                          ) : (
                            <>
                              {Number.isFinite(startCandidateMs) && (
                                <EventCountdown targetMs={startCandidateMs} prefix="" compact />
                              )}
                              {kickoffStr && (
                                <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200", textAlign: "center" }}>
                                  {kickoffStr}
                                </Typography>
                              )}
                            </>
                          )}
                        </>
                      )}

                      {matchup.drawMarket && matchup.drawProb != null && (
                        <ButtonBase
                          onClick={() => onSelectMarket(matchup.drawMarket!, 0)}
                          sx={{
                            mt: "0.15rem",
                            px: "0.75rem",
                            py: "0.25rem",
                            borderRadius: "999rem",
                            backgroundColor:
                              activeMarket.id === matchup.drawMarket.id ? "#404040" : "surfaceBg.softInset",
                            color: "#D4D4D4",
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            fontVariantNumeric: "tabular-nums",
                            "&:hover": { backgroundColor: "surfaceBg.pill" },
                          }}
                        >
                          Draw · {fmtExactProb(matchup.drawProb)}
                        </ButtonBase>
                      )}
                    </Box>

                    {/* Right Team */}
                    <ButtonBase
                      disableRipple
                      onClick={() => onSelectMarket(matchup.rightMarket, matchup.kind === "two-way" ? 1 : 0)}
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifySelf: "center",
                        gap: "0.45rem",
                        p: "0.5rem",
                        borderRadius: "0.75rem",
                        backgroundColor: "transparent",
                        transition: "opacity 150ms ease",
                        "&:hover": { opacity: 0.85 },
                      }}
                    >
                      <TeamLogoBadge
                        logo={matchup.rightVisual.logo}
                        fallbackLogo={matchup.rightVisual.fallbackLogo}
                        abbr={matchup.rightVisual.abbr}
                        bg={matchup.rightVisual.bg}
                        size="4rem"
                      />
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black", textAlign: "center" }}>
                        {matchup.rightName}
                      </Typography>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <Typography sx={{ fontSize: "0.875rem", fontWeight: 800, color: matchup.color1, fontVariantNumeric: "tabular-nums" }}>
                          {fmtExactProb(matchup.rightProb)}
                        </Typography>
                        {matchup.rightVisual.record && (
                          <Typography sx={{ fontSize: "0.72rem", color: "grey.200", fontWeight: 600 }}>
                            ({matchup.rightVisual.record})
                          </Typography>
                        )}
                      </Box>
                    </ButtonBase>
                  </Box>

                  {viewingSecondaryInMatchup && (
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        px: "0.75rem",
                        py: "0.4rem",
                        borderRadius: "0.625rem",
                        backgroundColor: "surfaceBg.softInset",
                      }}
                    >
                      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>
                        Line: {activeMarket.groupItemTitle || activeMarket.question}
                      </Typography>
                      <ButtonBase
                        onClick={() => onSelectMarket(matchup.leftMarket, 0)}
                        sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#38BDF8" }}
                      >
                        Back to Matchup
                      </ButtonBase>
                    </Box>
                  )}

                  <PredictProbabilityChart
                    series={chartSeries}
                    range={range}
                    onRangeChange={setRange}
                    volume={event.volume}
                    loading={histLoading}
                    resolved={resolution.isClosed}
                  />
            </Box>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%" }}>
              {/* Unboxed Header: 56x56 (3.5rem) icon + metadata + title outside the card */}
              <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.875rem", flexWrap: "wrap" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", flex: 1, minWidth: 0 }}>
                  {eventCoin ? (
                    <CoinIcon id={eventCoin.id} src={event.image} size="3.5rem" square />
                  ) : event.image ? (
                    <Box
                      component="img"
                      src={event.image}
                      alt={event.title}
                      sx={{
                        width: "3.5rem",
                        height: "3.5rem",
                        borderRadius: "0.75rem",
                        objectFit: "cover",
                        flexShrink: 0,
                        backgroundColor: "surfaceBg.section",
                      }}
                    />
                  ) : null}
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", mb: "0.25rem" }}>
                      <Typography
                        sx={{
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          color: "common.black",
                          px: "0.5rem",
                          py: "0.125rem",
                          borderRadius: "0.375rem",
                          backgroundColor: "surfaceBg.section",
                        }}
                      >
                        {event.category}
                      </Typography>
                      <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontWeight: 600 }}>
                        {fmtCompactUsd(event.liquidity)} Liq
                      </Typography>
                      {event.endDate && (
                        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200" }}>
                          <ScheduleRoundedIcon sx={{ fontSize: "0.85rem" }} />
                          <Typography sx={{ fontSize: "0.75rem" }}>
                            Ends {new Date(event.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                          </Typography>
                        </Box>
                      )}
                    </Box>
                    <Typography sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" }, fontWeight: 800, color: "common.black", lineHeight: 1.24 }}>
                      {event.title}
                    </Typography>
                  </Box>
                </Box>

                {!isEventFinal && Number.isFinite(startCandidateMs) && (
                  <EventCountdown targetMs={startCandidateMs} />
                )}
              </Box>

              {/* Probability Chart Card underneath */}
              <Box
                sx={{
                  borderRadius: "0.875rem",
                  p: { xs: "1rem", sm: "1.375rem" },
                  backgroundColor: "surfaceBg.section",
                  display: "flex",
                  flexDirection: "column",
                  gap: "1.125rem",
                }}
              >
                {!isMulti ? (
                  resolution.isClosed && resolution.isResolved && resolution.winnerLabel ? (
                    <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.75rem", flexWrap: "wrap" }}>
                      <Typography sx={{ fontSize: "2rem", fontWeight: 800, color: resolution.winnerColor ?? "#3B82F6", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                        100%
                      </Typography>
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "#60A5FA" }}>
                        Resolved: {resolution.winnerLabel}
                      </Typography>
                    </Box>
                  ) : (
                    <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.75rem", flexWrap: "wrap" }}>
                      <Typography component="div" sx={{ fontSize: "2rem", fontWeight: 800, color: "#22C55E", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                        <RollingText
                          value={
                            liveP0 > 0.99 && liveP0 < 1
                              ? ">99%"
                              : liveP0 > 0 && liveP0 < 0.01
                                ? "<1%"
                                : fmtPct(liveP0)
                          }
                        />
                      </Typography>
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "grey.200" }}>
                        chance
                      </Typography>
                      {delta != null && Number.isFinite(delta) && (
                        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: delta >= 0 ? "#4ADE80" : "#F87171" }}>
                          {delta >= 0 ? "▲ " : "▼ "}
                          {Math.abs(delta * 100).toFixed(0)}%
                        </Typography>
                      )}
                    </Box>
                  )
                ) : (
                  <Box sx={{ display: "flex", alignItems: "flex-start", gap: { xs: "1.25rem", sm: "1.75rem" }, flexWrap: "wrap" }}>
                    {topRaceMarkets.map((m, idx) => {
                      const col = RACE_COLORS[idx % RACE_COLORS.length];
                      const active = m.id === activeMarket.id;
                      const strike = parseStrikeLabel(m.groupItemTitle || m.question, m.question, event.title);
                      const mProb = m.id === activeMarket.id ? liveP0 : (m.outcomePrices[0] ?? 0.5);
                      const pctLabel =
                        mProb > 0.99 && mProb < 1
                          ? `${(mProb * 100).toFixed(2)}%`
                          : mProb > 0 && mProb < 0.01
                            ? `${(mProb * 100).toFixed(2)}%`
                            : fmtPct(mProb);
                      return (
                        <ButtonBase
                          key={m.id}
                          disableRipple
                          onClick={() => onSelectMarket(m, 0)}
                          sx={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            gap: "0.2rem",
                            p: 0,
                            textAlign: "left",
                            opacity: active ? 1 : 0.86,
                            transition: "opacity 140ms ease",
                            "&:hover": { opacity: 1 },
                          }}
                        >
                          <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                            <Box
                              sx={{
                                width: "0.625rem",
                                height: "0.625rem",
                                borderRadius: "50%",
                                backgroundColor: col,
                                flexShrink: 0,
                              }}
                            />
                            {strike.dir && <StrikeArrowIcon dir={strike.dir} color="grey.200" />}
                            <Typography
                              sx={{
                                fontSize: "0.9375rem",
                                fontWeight: active ? 600 : 500,
                                color: active ? "common.black" : "grey.200",
                                lineHeight: 1.2,
                              }}
                            >
                              {strike.text}
                            </Typography>
                          </Box>
                          <Typography
                            component="div"
                            sx={{
                              pl: "1.075rem",
                              fontSize: "0.9375rem",
                              fontWeight: 800,
                              color: "common.black",
                              lineHeight: 1.15,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            <RollingText value={pctLabel} />
                          </Typography>
                        </ButtonBase>
                      );
                    })}
                  </Box>
                )}

                <PredictProbabilityChart
                  series={chartSeries}
                  range={range}
                  onRangeChange={setRange}
                  volume={event.volume}
                  loading={histLoading}
                  resolved={resolution.isClosed}
                />
              </Box>
            </Box>
          )}

          {/* Categorized Game Lines (Matchups) OR Outcomes List */}
          {event.markets.length > 1 && (
            <Box
              sx={{
                borderRadius: "0.875rem",
                backgroundColor: "surfaceBg.section",
                overflow: "hidden",
              }}
            >
              <Box
                sx={{
                  px: { xs: "1rem", sm: "1.375rem" },
                  py: "1rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                  borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                }}
              >
                <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black" }}>
                  {matchup ? `Game Lines (${event.markets.length})` : `Outcomes (${event.markets.length})`}
                </Typography>

                {matchup ? (
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.3rem", flexWrap: "wrap" }}>
                    {(
                      [
                        { id: "all", label: "All", count: event.markets.length },
                        { id: "moneyline", label: "Moneyline", count: sportsGrouped.moneyline.length },
                        { id: "spreads", label: "Spreads", count: sportsGrouped.spreads.length },
                        { id: "totals", label: "Totals", count: sportsGrouped.totals.length },
                        { id: "props", label: "Props", count: sportsGrouped.props.length },
                      ] as const
                    )
                      .filter((t) => t.id === "all" || t.count > 0)
                      .map((tab) => (
                        <ButtonBase
                          key={tab.id}
                          onClick={() => setSportsGroup(tab.id)}
                          sx={{
                            px: "0.625rem",
                            height: "1.75rem",
                            borderRadius: "0.5rem",
                            fontSize: "0.75rem",
                            fontWeight: 700,
                            backgroundColor: sportsGroup === tab.id ? "#FAFAFA" : "surfaceBg.softInset",
                            color: sportsGroup === tab.id ? "#141414" : "grey.200",
                          }}
                        >
                          {tab.label}
                        </ButtonBase>
                      ))}
                  </Box>
                ) : (
                  <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, letterSpacing: "0.05em", color: "grey.200" }}>
                    % CHANCE
                  </Typography>
                )}
              </Box>

              <Box sx={{ display: "flex", flexDirection: "column" }}>
                {(() => {
                  const allRows = matchup ? visibleSportsMarkets : event.markets;
                  const isRowResolved = (m: PredictMarket) =>
                    Boolean(
                      m.closed ||
                        !m.acceptingOrders ||
                        (m.umaResolutionStatus ?? "").toLowerCase() === "resolved" ||
                        isEventFinal,
                    );
                  const activeRows = allRows.filter((m) => !isRowResolved(m));
                  const resolvedRows = allRows.filter((m) => isRowResolved(m));

                  const renderRow = (m: PredictMarket, idx: number, forceBorderTop = false) => {
                    const isSel = m.id === activeMarket.id;
                    const p0 = isSel ? liveP0 : (m.outcomePrices[0] ?? 0.5);
                    const p1 = isSel ? liveP1 : (m.outcomePrices[1] ?? 1 - p0);
                    const out0 = m.outcomes[0] ?? "Yes";
                    const out1 = m.outcomes[1] ?? "No";
                    const strike = parseStrikeLabel(m.groupItemTitle || m.question, m.question, event.title);
                    const rowAvatar = m.image && m.image !== event.image ? m.image : null;
                    const visBtn0 = matchup ? resolveLineTeamLogo(out0, 0) : null;
                    const visBtn1 = matchup ? resolveLineTeamLogo(out1, 1) : null;
                    const rowTeamVis =
                      matchup && isYesNoMarket(m) ? resolveLineTeamLogo(m.groupItemTitle || "", 0) : null;
                    const rowRes = getMarketResolution(event, m, matchup);
                    const rowClosed = isRowResolved(m);
                    const umaStatus = (m.umaResolutionStatus ?? "").trim().toLowerCase();
                    const isInReview = !rowClosed && (umaStatus === "proposed" || umaStatus === "disputed");
                    const selYes = isSel && outcomeIdx === 0;
                    const selNo = isSel && outcomeIdx === 1;
                    const resolvedOutcomeText =
                      rowRes.isResolved && rowRes.winnerLabel
                        ? rowRes.winnerLabel
                        : p0 >= 0.99
                          ? out0
                          : p1 >= 0.99 || p0 <= 0.01
                            ? out1
                            : "Closed";

                    return (
                      <Box
                        key={m.id}
                        onClick={() => onSelectMarket(m, 0)}
                        sx={{
                          px: { xs: "1rem", sm: "1.375rem" },
                          py: "1rem",
                          borderTop:
                            idx > 0 || forceBorderTop
                              ? (t) => `0.0625rem solid ${t.palette.overlay.white08}`
                              : "none",
                          backgroundColor: isSel ? "overlay.white04" : "transparent",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "1rem",
                          flexWrap: "wrap",
                          cursor: "pointer",
                          transition: "background-color 150ms ease",
                          "&:hover": { backgroundColor: "overlay.white05" },
                        }}
                      >
                        <Box sx={{ flex: 1, minWidth: "11rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                          {rowTeamVis ? (
                            <TeamLogoBadge
                              logo={rowTeamVis.logo}
                              fallbackLogo={rowTeamVis.fallbackLogo}
                              abbr={rowTeamVis.abbr}
                              bg={rowTeamVis.bg}
                              size="2.25rem"
                            />
                          ) : rowAvatar ? (
                            <Box
                              component="img"
                              src={rowAvatar}
                              alt={m.groupItemTitle}
                              sx={{ width: "2.25rem", height: "2.25rem", borderRadius: "0.5rem", objectFit: "cover", flexShrink: 0 }}
                            />
                          ) : null}
                          <Box sx={{ minWidth: 0 }}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                              {strike.dir && <StrikeArrowIcon dir={strike.dir} color="common.black" />}
                              <Typography sx={{ fontSize: { xs: "1.0625rem", sm: "1.125rem" }, fontWeight: 700, color: "common.black", lineHeight: 1.25 }}>
                                {strike.text}
                              </Typography>
                            </Box>
                            <Typography sx={{ fontSize: "0.84375rem", fontWeight: 500, color: "grey.200", mt: "0.15rem" }}>
                              {fmtCompactUsd(m.volumeNum)} Vol.
                            </Typography>
                          </Box>
                        </Box>

                        <Box sx={{ display: "flex", alignItems: "center", gap: { xs: "0.5rem", sm: "0.75rem" } }}>
                          {rowClosed ? (
                            <Typography
                              sx={{
                                fontSize: "1rem",
                                fontWeight: 700,
                                color:
                                  resolvedOutcomeText.toLowerCase() === "yes"
                                    ? "#4ADE80"
                                    : resolvedOutcomeText.toLowerCase() === "no"
                                      ? "common.black"
                                      : "grey.200",
                              }}
                            >
                              {resolvedOutcomeText}
                            </Typography>
                          ) : (
                            <>
                              <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.5rem", mr: { xs: "0.25rem", sm: "0.5rem" } }}>
                                <Typography
                                  component="div"
                                  sx={{
                                    fontSize: { xs: "1.25rem", sm: "1.4375rem" },
                                    fontWeight: 800,
                                    color: "common.black",
                                    minWidth: "3.5rem",
                                    textAlign: "right",
                                    fontVariantNumeric: "tabular-nums",
                                  }}
                                >
                                  <RollingText value={fmtPct(p0)} />
                                </Typography>
                                {isInReview && (
                                  <Typography
                                    sx={{
                                      fontSize: "0.75rem",
                                      fontWeight: 700,
                                      color: "#3B82F6",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    In Review
                                  </Typography>
                                )}
                              </Box>
                              <ButtonBase
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectMarket(m, 0);
                                }}
                                sx={{
                                  px: "0.875rem",
                                  minWidth: "6.25rem",
                                  height: "2.5rem",
                                  borderRadius: "0.5625rem",
                                  gap: "0.35rem",
                                  justifyContent: "center",
                                  backgroundColor:
                                    matchup && !isYesNoMarket(m)
                                      ? "rgba(56,189,248,0.16)"
                                      : selYes
                                        ? "#15803D"
                                        : "rgba(34,197,94,0.16)",
                                  color:
                                    matchup && !isYesNoMarket(m)
                                      ? "#38BDF8"
                                      : selYes
                                        ? "#FFFFFF"
                                        : "#4ADE80",
                                  fontSize: "0.875rem",
                                  fontWeight: 700,
                                  transition: "background-color 140ms ease",
                                  "&:hover": {
                                    backgroundColor:
                                      matchup && !isYesNoMarket(m)
                                        ? "rgba(56,189,248,0.26)"
                                        : selYes
                                          ? "#166534"
                                          : "rgba(34,197,94,0.26)",
                                  },
                                }}
                              >
                                {visBtn0 && (
                                  <TeamLogoBadge
                                    logo={visBtn0.logo}
                                    fallbackLogo={visBtn0.fallbackLogo}
                                    abbr={visBtn0.abbr}
                                    bg={visBtn0.bg}
                                    size="1.25rem"
                                  />
                                )}
                                <span>{out0}</span>
                                <RollingText value={fmtCents(p0)} />
                              </ButtonBase>
                              <ButtonBase
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectMarket(m, 1);
                                }}
                                sx={{
                                  px: "0.875rem",
                                  minWidth: "6.25rem",
                                  height: "2.5rem",
                                  borderRadius: "0.5625rem",
                                  gap: "0.35rem",
                                  justifyContent: "center",
                                  backgroundColor: selNo ? "#DC2626" : "rgba(239,68,68,0.15)",
                                  color: selNo ? "#FFFFFF" : "#F87171",
                                  fontSize: "0.875rem",
                                  fontWeight: 700,
                                  transition: "background-color 140ms ease",
                                  "&:hover": {
                                    backgroundColor: selNo ? "#B91C1C" : "rgba(239,68,68,0.25)",
                                  },
                                }}
                              >
                                {visBtn1 && (
                                  <TeamLogoBadge
                                    logo={visBtn1.logo}
                                    fallbackLogo={visBtn1.fallbackLogo}
                                    abbr={visBtn1.abbr}
                                    bg={visBtn1.bg}
                                    size="1.25rem"
                                  />
                                )}
                                <span>{out1}</span>
                                <RollingText value={fmtCents(p1)} />
                              </ButtonBase>
                            </>
                          )}
                        </Box>
                      </Box>
                    );
                  };

                  return (
                    <>
                      {activeRows.map((m, idx) => renderRow(m, idx))}
                      {resolvedRows.length > 0 && activeRows.length > 0 && (
                        <ButtonBase
                          onClick={() => setShowResolved((v) => !v)}
                          sx={{
                            width: "100%",
                            px: { xs: "1rem", sm: "1.375rem" },
                            py: "0.875rem",
                            justifyContent: "flex-start",
                            gap: "0.35rem",
                            borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                            color: "grey.200",
                            "&:hover": { color: "common.black", backgroundColor: "overlay.white04" },
                          }}
                        >
                          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "inherit" }}>
                            {showResolved ? "Hide resolved" : `View resolved (${resolvedRows.length})`}
                          </Typography>
                          <ExpandMoreRoundedIcon
                            sx={{
                              fontSize: "1.15rem",
                              color: "inherit",
                              transform: showResolved ? "rotate(180deg)" : "none",
                              transition: "transform 180ms ease",
                            }}
                          />
                        </ButtonBase>
                      )}
                      {resolvedRows.length > 0 && (activeRows.length === 0 || showResolved) &&
                        resolvedRows.map((m, idx) => renderRow(m, idx, activeRows.length > 0 && idx === 0))}
                    </>
                  );
                })()}
              </Box>
            </Box>
          )}

          {/* Live CLOB Order Book (hidden when market is closed/resolved) */}
          {!resolution.isClosed && (
          <Box
            sx={{
              borderRadius: "0.875rem",
              p: "1rem 1.25rem",
              backgroundColor: "surfaceBg.section",
            }}
          >
            <ButtonBase
              onClick={() => setBookOpen((v) => !v)}
              sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                <Box
                  sx={{
                    width: "0.45rem",
                    height: "0.45rem",
                    borderRadius: "50%",
                    backgroundColor: "#22C55E",
                    boxShadow: "0 0 8px rgba(34,197,94,0.7)",
                    flexShrink: 0,
                  }}
                />
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                  Live Order Book ({activeMarket.outcomes[outcomeIdx] ?? "Yes"})
                </Typography>
                {effectiveBook?.spread != null && (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    Spread {(effectiveBook.spread * 100).toFixed(1)}¢
                  </Typography>
                )}
              </Box>
              <ExpandMoreRoundedIcon
                sx={{
                  color: "grey.200",
                  transform: bookOpen ? "rotate(180deg)" : "none",
                  transition: "transform 200ms ease",
                }}
              />
            </ButtonBase>

            {bookOpen && (
              <Box sx={{ mt: "0.875rem", display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.875rem" }}>
                <Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: "0.375rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#4ADE80" }}>BIDS</Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>SHARES</Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                    {bids.length === 0 ? (
                      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", py: "0.5rem" }}>No active bids</Typography>
                    ) : (
                      bids.map((b, i) => (
                        <Box
                          key={i}
                          sx={{
                            position: "relative",
                            px: "0.5rem",
                            py: "0.3rem",
                            borderRadius: "0.375rem",
                            display: "flex",
                            justifyContent: "space-between",
                            overflow: "hidden",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <Box
                            sx={{
                              position: "absolute",
                              right: 0,
                              top: 0,
                              bottom: 0,
                              width: `${(b.size / maxDepth) * 100}%`,
                              backgroundColor: "rgba(34,197,94,0.14)",
                              transition: "width 180ms ease",
                              pointerEvents: "none",
                            }}
                          />
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", fontWeight: 700, color: "#4ADE80" }}>
                            {(b.price * 100).toFixed(1)}¢
                          </Typography>
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", color: "common.black" }}>
                            {formatAmount(b.size, 1)}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </Box>
                </Box>

                <Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: "0.375rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#F87171" }}>ASKS</Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>SHARES</Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                    {asks.length === 0 ? (
                      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", py: "0.5rem" }}>No active asks</Typography>
                    ) : (
                      asks.map((a, i) => (
                        <Box
                          key={i}
                          sx={{
                            position: "relative",
                            px: "0.5rem",
                            py: "0.3rem",
                            borderRadius: "0.375rem",
                            display: "flex",
                            justifyContent: "space-between",
                            overflow: "hidden",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          <Box
                            sx={{
                              position: "absolute",
                              right: 0,
                              top: 0,
                              bottom: 0,
                              width: `${(a.size / maxDepth) * 100}%`,
                              backgroundColor: "rgba(239,68,68,0.13)",
                              transition: "width 180ms ease",
                              pointerEvents: "none",
                            }}
                          />
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", fontWeight: 700, color: "#F87171" }}>
                            {(a.price * 100).toFixed(1)}¢
                          </Typography>
                          <Typography sx={{ position: "relative", fontSize: "0.8125rem", color: "common.black" }}>
                            {formatAmount(a.size, 1)}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </Box>
                </Box>
              </Box>
            )}
          </Box>
          )}

          {/* Resolution Rules, UMA Resolver & Resolution Timeline */}
          {(() => {
            const fullRules =
              activeMarket.description ||
              event.description ||
              "Settled via Polymarket UMA Optimistic Oracle on Polygon PoS using official primary-source outcomes.";
            const needsTruncate = fullRules.length > 220;
            const visibleRules = !rulesTextExpanded && needsTruncate ? `${fullRules.slice(0, 220).trimEnd()}...` : fullRules;
            const openedLabel = fmtOpenedDate(activeMarket.createdAt ?? event.startDate);
            const resolverAddr = activeMarket.resolvedBy || DEFAULT_UMA_RESOLVER;

            const rawStatuses = (activeMarket.umaResolutionStatuses ?? [])
              .map((s) => String(s).trim().toLowerCase())
              .filter(Boolean);
            const curUma = (activeMarket.umaResolutionStatus ?? "").trim().toLowerCase();
            const statusSeq =
              rawStatuses.length > 0
                ? rawStatuses
                : curUma === "proposed" || curUma === "disputed" || curUma === "resolved"
                  ? [curUma]
                  : [];

            const proposedOutcomeLabel =
              resolution.isResolved && resolution.winnerLabel
                ? resolution.winnerLabel
                : liveP0 >= 0.5
                  ? (activeMarket.outcomes[0] ?? "Yes")
                  : (activeMarket.outcomes[1] ?? "No");

            const isStillInReview =
              !resolution.isResolved &&
              (curUma === "proposed" ||
                curUma === "disputed" ||
                (statusSeq.length > 0 && statusSeq[statusSeq.length - 1] !== "resolved"));

            type TimelineStep = {
              kind: "proposed" | "disputed" | "resolved" | "review";
              label: string;
            };
            const timelineSteps: TimelineStep[] = statusSeq.map((st) => {
              if (st === "disputed") return { kind: "disputed", label: "Disputed" };
              if (st === "resolved") return { kind: "resolved", label: `Resolved: ${proposedOutcomeLabel}` };
              return { kind: "proposed", label: `Outcome proposed: ${proposedOutcomeLabel}` };
            });
            if (isStillInReview) {
              timelineSteps.push({ kind: "review", label: "Final review" });
            }

            return (
              <Box
                sx={{
                  borderRadius: "0.875rem",
                  p: "1rem 1.25rem",
                  backgroundColor: "surfaceBg.section",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <ButtonBase
                  onClick={() => setRulesOpen((v) => !v)}
                  sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <InfoOutlinedIcon sx={{ fontSize: "1.05rem", color: "grey.200" }} />
                    <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                      Resolution Rules
                    </Typography>
                    {isStillInReview && (
                      <Typography
                        sx={{
                          fontSize: "0.72rem",
                          fontWeight: 700,
                          color: "#3B82F6",
                          px: "0.45rem",
                          py: "0.1rem",
                          borderRadius: "999rem",
                          backgroundColor: "rgba(59,130,246,0.12)",
                        }}
                      >
                        In Review
                      </Typography>
                    )}
                  </Box>
                  <ExpandMoreRoundedIcon
                    sx={{
                      color: "grey.200",
                      transform: rulesOpen ? "rotate(180deg)" : "none",
                      transition: "transform 200ms ease",
                    }}
                  />
                </ButtonBase>

                {rulesOpen && (
                  <Box sx={{ mt: "0.875rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
                    <Typography sx={{ fontSize: "0.875rem", lineHeight: 1.6, color: "grey.200", whiteSpace: "pre-line" }}>
                      {visibleRules}
                      {needsTruncate && (
                        <Box
                          component="button"
                          type="button"
                          onClick={() => setRulesTextExpanded((v) => !v)}
                          sx={{
                            ml: "0.4rem",
                            p: 0,
                            border: "none",
                            background: "none",
                            cursor: "pointer",
                            font: "inherit",
                            fontWeight: 600,
                            color: "common.black",
                            opacity: 0.78,
                            "&:hover": { opacity: 1 },
                          }}
                        >
                          {rulesTextExpanded ? "Show less" : "Show more"}
                        </Box>
                      )}
                    </Typography>

                    {openedLabel && (
                      <Typography sx={{ fontSize: "0.84375rem", color: "grey.200" }}>
                        <Box component="span" sx={{ fontWeight: 700, color: "common.black" }}>
                          Market Opened:{" "}
                        </Box>
                        {openedLabel}
                      </Typography>
                    )}

                    {/* UMA Resolver Card */}
                    <Box
                      component="a"
                      href={`https://polygonscan.com/address/${resolverAddr}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.875rem",
                        px: "1rem",
                        py: "0.875rem",
                        borderRadius: "0.75rem",
                        backgroundColor: "overlay.white04",
                        border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                        textDecoration: "none",
                        transition: "background-color 140ms ease",
                        "&:hover": { backgroundColor: "overlay.white06" },
                      }}
                    >
                      <Box
                        sx={{
                          px: "0.4rem",
                          py: "0.2rem",
                          borderRadius: "0.35rem",
                          backgroundColor: "rgba(255,74,74,0.12)",
                          color: "#FF4A4A",
                          fontSize: "0.75rem",
                          fontWeight: 900,
                          letterSpacing: "0.06em",
                          lineHeight: 1,
                          flexShrink: 0,
                        }}
                      >
                        UMA
                      </Box>
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.1rem", minWidth: 0 }}>
                        <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "grey.200", lineHeight: 1.2 }}>
                          Resolver
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: "0.84375rem",
                            fontWeight: 700,
                            color: "#3B82F6",
                            lineHeight: 1.25,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {fmtShortAddr(resolverAddr)}
                        </Typography>
                      </Box>
                    </Box>

                    {/* UMA Resolution Status Timeline */}
                    {timelineSteps.length > 0 && (
                      <Box sx={{ display: "flex", flexDirection: "column", pl: "0.15rem", pt: "0.15rem" }}>
                        {timelineSteps.map((step, idx) => {
                          const isLast = idx === timelineSteps.length - 1;
                          return (
                            <Box key={`${step.kind}-${idx}`} sx={{ display: "flex", alignItems: "stretch", gap: "0.75rem" }}>
                              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", width: "1.5rem", flexShrink: 0 }}>
                                {step.kind === "proposed" ? (
                                  <Box
                                    sx={{
                                      width: "1.5rem",
                                      height: "1.5rem",
                                      borderRadius: "50%",
                                      backgroundColor: "#2563EB",
                                      color: "#FFFFFF",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <CheckRoundedIcon sx={{ fontSize: "0.95rem" }} />
                                  </Box>
                                ) : step.kind === "resolved" ? (
                                  <Box
                                    sx={{
                                      width: "1.5rem",
                                      height: "1.5rem",
                                      borderRadius: "50%",
                                      backgroundColor: "#22C55E",
                                      color: "#0B0B0B",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <CheckRoundedIcon sx={{ fontSize: "0.95rem" }} />
                                  </Box>
                                ) : step.kind === "disputed" ? (
                                  <Box
                                    sx={{
                                      width: "1.5rem",
                                      height: "1.5rem",
                                      borderRadius: "50%",
                                      backgroundColor: "overlay.white10",
                                      color: "grey.200",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <GavelRoundedIcon sx={{ fontSize: "0.85rem" }} />
                                  </Box>
                                ) : (
                                  <Box
                                    sx={{
                                      width: "1.5rem",
                                      height: "1.5rem",
                                      borderRadius: "50%",
                                      border: "0.125rem solid #2563EB",
                                      backgroundColor: "transparent",
                                      flexShrink: 0,
                                    }}
                                  />
                                )}
                                {!isLast && (
                                  <Box
                                    sx={{
                                      width: "0.125rem",
                                      flex: 1,
                                      minHeight: "1.125rem",
                                      backgroundColor: "#2563EB",
                                      opacity: 0.75,
                                    }}
                                  />
                                )}
                              </Box>

                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "0.5rem",
                                  flexWrap: "wrap",
                                  pb: isLast ? 0 : "1.125rem",
                                  pt: "0.1rem",
                                }}
                              >
                                <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
                                  {step.label}
                                </Typography>
                                {step.kind === "review" && <UmaReviewCountdown targetIso={activeMarket.umaEndDate} />}
                              </Box>
                            </Box>
                          );
                        })}
                      </Box>
                    )}
                  </Box>
                )}
              </Box>
            );
          })()}
        </Box>

        {/* Right Sticky Execution Ticket */}
        <Box sx={{ position: { lg: "sticky" }, top: { lg: "5.5rem" } }}>
          <PredictTradeTicket
            event={event}
            market={liveActiveMarket}
            book={effectiveBook}
            matchup={matchup}
            outcomeIdx={outcomeIdx}
            onOutcomeChange={setOutcomeIdx}
            onSelectMarket={onSelectMarket}
            portfolio={portfolio}
            geoblocked={geoblocked}
            onCompleted={onRefreshPortfolio}
            resolution={resolution}
            onOpenNextRound={onOpenEvent}
          />
        </Box>
      </Box>
    </Box>
  );
}
