"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import AvTimerRoundedIcon from "@mui/icons-material/AvTimerRounded";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import HistoryToggleOffRoundedIcon from "@mui/icons-material/HistoryToggleOffRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import SubjectRoundedIcon from "@mui/icons-material/SubjectRounded";
import TodayRoundedIcon from "@mui/icons-material/TodayRounded";
import { usePinnedColumn } from "@/components/earn/EarnUI";
import { PredictScrollFooter } from "./CategoryMarketsHub";
import { MarketCard } from "./MarketCard";
import { MarketCardSkeleton } from "./PredictSkeletons";
import { fmtCents, fmtCompactUsd, fmtPct, type FastRound, type PredictEvent } from "./usePredict";

const TW = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains";

const pulseDot = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.32; }
`;

type TimeframeFilter =
  | "all"
  | "5m"
  | "15m"
  | "1h"
  | "4h"
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "pre-market";

type StructureFilter = "all" | "up-down" | "above-below" | "price-range" | "hit-price";

export type CoinId = "BNB" | "BTC" | "DOGE" | "ETH" | "HYPE" | "SOL" | "XRP";

const TIMEFRAME_ITEMS: ReadonlyArray<{
  id: TimeframeFilter;
  label: string;
  Icon: typeof GridViewRoundedIcon;
}> = [
  { id: "all", label: "All", Icon: GridViewRoundedIcon },
  { id: "5m", label: "5 Min", Icon: SubjectRoundedIcon },
  { id: "15m", label: "15 Min", Icon: AvTimerRoundedIcon },
  { id: "1h", label: "1 Hour", Icon: AccessTimeRoundedIcon },
  { id: "4h", label: "4 Hours", Icon: HistoryToggleOffRoundedIcon },
  { id: "daily", label: "Daily", Icon: TodayRoundedIcon },
  { id: "weekly", label: "Weekly", Icon: BarChartRoundedIcon },
  { id: "monthly", label: "Monthly", Icon: ShowChartRoundedIcon },
  { id: "yearly", label: "Yearly", Icon: CalendarMonthRoundedIcon },
  { id: "pre-market", label: "Pre-Market", Icon: BoltRoundedIcon },
];

const STRUCTURE_PILLS: ReadonlyArray<{ id: StructureFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "up-down", label: "Up / Down" },
  { id: "above-below", label: "Above / Below" },
  { id: "price-range", label: "Price Range" },
  { id: "hit-price", label: "Hit Price" },
];

const COINS: ReadonlyArray<{
  id: CoinId;
  name: string;
  color: string;
  logo: string;
  keywords: readonly string[];
}> = [
  {
    id: "BNB",
    name: "BNB",
    color: "#F3BA2F",
    logo: `${TW}/smartchain/info/logo.png`,
    keywords: ["bnb", "binance coin", "binance"],
  },
  {
    id: "BTC",
    name: "Bitcoin",
    color: "#F7931A",
    logo: `${TW}/bitcoin/info/logo.png`,
    keywords: ["btc", "bitcoin"],
  },
  {
    id: "DOGE",
    name: "Dogecoin",
    color: "#C2A633",
    logo: `${TW}/doge/info/logo.png`,
    keywords: ["doge", "dogecoin"],
  },
  {
    id: "ETH",
    name: "Ethereum",
    color: "#627EEA",
    logo: `${TW}/ethereum/info/logo.png`,
    keywords: ["eth", "ethereum", "ether"],
  },
  {
    id: "HYPE",
    name: "HYPE",
    color: "#0F2925",
    logo: "/assets/hyperliquidIcon.png",
    keywords: ["hype", "hyperliquid"],
  },
  {
    id: "SOL",
    name: "Solana",
    color: "#141414",
    logo: `${TW}/solana/info/logo.png`,
    keywords: ["sol", "solana"],
  },
  {
    id: "XRP",
    name: "XRP",
    color: "#23292F",
    logo: `${TW}/ripple/info/logo.png`,
    keywords: ["xrp", "ripple"],
  },
];

/** Official vector fallback mark if an external logo CDN image fails to load. */
function OfficialVectorCoinSvg({ id }: { id: CoinId }) {
  switch (id) {
    case "BTC":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#F7931A" />
          <path
            fill="#FFF"
            d="M23.189 14.02c.314-2.096-1.283-3.223-3.465-3.975l.708-2.84-1.728-.43-.69 2.765c-.454-.114-.919-.22-1.385-.326l.695-2.783L15.596 6l-.708 2.839c-.376-.086-.746-.17-1.104-.26l.002-.009-2.384-.595-.46 1.846s1.283.294 1.256.312c.7.175.826.638.805 1.006l-.806 3.235c.048.012.11.03.18.057l-.183-.045-1.13 4.532c-.086.212-.303.531-.793.41.018.025-1.256-.313-1.256-.313l-.858 1.978 2.25.561c.418.105.828.215 1.231.318l-.715 2.872 1.727.43.708-2.842c.472.127.93.245 1.378.357l-.706 2.828 1.728.43.715-2.866c2.948.558 5.164.333 6.097-2.333.752-2.146-.037-3.385-1.588-4.192 1.13-.26 1.98-.999 2.207-2.523zm-3.955 5.538c-.537 2.157-4.17.991-5.348.698l.954-3.825c1.178.294 4.956.877 4.394 3.127zm.535-5.568c-.49 1.964-3.518.966-4.499.722l.864-3.464c.981.244 4.147.699 3.635 2.742z"
          />
        </svg>
      );
    case "ETH":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#627EEA" />
          <path fill="#FFF" fillOpacity="0.6" d="M16.498 6v7.39l6.248 2.79z" />
          <path fill="#FFF" d="M16.498 6L10.25 16.18l6.248-2.79z" />
          <path fill="#FFF" fillOpacity="0.6" d="M16.498 20.974v5.022L22.75 17.34z" />
          <path fill="#FFF" d="M16.498 25.996v-5.023L10.25 17.34z" />
          <path fill="#FFF" fillOpacity="0.2" d="M16.498 19.813l6.248-3.633-6.248-2.788z" />
          <path fill="#FFF" fillOpacity="0.6" d="M10.25 16.18l6.248 3.633v-6.421z" />
        </svg>
      );
    case "SOL":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#141414" />
          <defs>
            <linearGradient id="solGrad" x1="6" y1="24" x2="26" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9945FF" />
              <stop offset="50%" stopColor="#14F195" />
              <stop offset="100%" stopColor="#00C2FF" />
            </linearGradient>
          </defs>
          <path
            fill="url(#solGrad)"
            d="M9.9 20.5c.18-.18.43-.28.69-.28h13.73c.62 0 .93.75.49 1.19l-2.34 2.34c-.18.18-.43.28-.69.28H8.05c-.62 0-.93-.75-.49-1.19l2.34-2.34zm0-11.22c.18-.18.43-.28.69-.28h13.73c.62 0 .93.75.49 1.19l-2.34 2.34c-.18.18-.43.28-.69.28H8.05c-.62 0-.93-.75-.49-1.19l2.34-2.34zm12.2 5.47c-.18-.18-.43-.28-.69-.28H7.68c-.62 0-.93.75-.49 1.19l2.34 2.34c.18.18.43.28.69.28h13.73c.62 0 .93-.75.49-1.19l-2.34-2.34z"
          />
        </svg>
      );
    case "BNB":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#F3BA2F" />
          <path
            fill="#FFF"
            d="M12.116 14.404L16 10.52l3.886 3.886 2.26-2.26L16 6l-6.144 6.144 2.26 2.26zM6 16l2.26-2.26L10.52 16l-2.26 2.26L6 16zm6.116 1.596L16 21.48l3.886-3.886 2.26 2.259L16 26l-6.144-6.144 2.26-2.26zm9.364-1.596l2.26-2.26L26 16l-2.26 2.26-2.26-2.26zm-3.188-.002h.002V16L16 18.294l-2.294-2.292v-.004L16 13.706l2.292 2.292z"
          />
        </svg>
      );
    case "XRP":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#23292F" />
          <path
            fill="#FFF"
            d="M22.7 8h2.66l-5.54 5.48c-2.11 2.09-5.53 2.09-7.64 0L6.64 8H9.3l4.2 4.16c1.38 1.36 3.62 1.36 5 0L22.7 8zM9.27 24H6.61l5.57-5.51c2.11-2.09 5.53-2.09 7.64 0L25.39 24h-2.66l-4.23-4.19c-1.38-1.36-3.62-1.36-5 0L9.27 24z"
          />
        </svg>
      );
    case "DOGE":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#C2A633" />
          <path
            fill="#FFF"
            d="M13.2 14.6h3.6v2.2h-3.6v4.4h2.9c3.1 0 5.1-1.9 5.1-5.2s-2-5.2-5.1-5.2h-2.9v3.8zm-2.8-6.2h5.8c4.9 0 7.9 2.9 7.9 7.6s-3 7.6-7.9 7.6h-5.8v-6.8H8.5v-2.2h1.9V8.4z"
          />
        </svg>
      );
    case "HYPE":
      return (
        <svg viewBox="0 0 32 32" width="100%" height="100%">
          <circle cx="16" cy="16" r="16" fill="#0F2925" />
          <path
            fill="#97FCE4"
            d="M7.6 16c0-2.9 1.6-4.8 3.5-4.8 1.9 0 2.7 2.5 4.8 2.5 2.2 0 3.1-4.7 6.1-4.7 2.7 0 4.5 3.1 4.5 7s-1.8 7-4.5 7c-3 0-3.9-4.7-6.1-4.7-2.1 0-2.9 2.5-4.8 2.5-1.9 0-3.5-1.9-3.5-4.8z"
          />
        </svg>
      );
  }
}

export function CoinIcon({
  id,
  src,
  size = "1.625rem",
  square = false,
}: {
  id: CoinId;
  src?: string | null;
  size?: string;
  square?: boolean;
}) {
  const coin = COINS.find((c) => c.id === id) ?? COINS[1];
  const primarySrc = src || coin.logo;
  const [imgSrc, setImgSrc] = useState<string | null>(primarySrc);

  useEffect(() => {
    setImgSrc(src || coin.logo);
  }, [src, coin.logo]);

  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: square ? "0.75rem" : "50%",
        overflow: "hidden",
        backgroundColor: coin.color,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        boxShadow: square ? `0 6px 16px ${coin.color}33` : "none",
      }}
    >
      {imgSrc ? (
        <Box
          component="img"
          src={imgSrc}
          alt={coin.name}
          onError={() => {
            if (imgSrc !== coin.logo) {
              setImgSrc(coin.logo);
            } else {
              setImgSrc(null);
            }
          }}
          sx={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />
      ) : (
        <OfficialVectorCoinSvg id={id} />
      )}
    </Box>
  );
}

function UpGauge({ prob }: { prob: number }) {
  const clamped = Math.max(0.01, Math.min(0.99, prob));
  const radius = 26;
  const arcLen = Math.PI * radius;
  const dashOffset = arcLen * (1 - clamped);
  const color = clamped >= 0.5 ? "#22C55E" : "#EF4444";

  return (
    <Box
      sx={{
        position: "relative",
        width: "4.5rem",
        height: "2.875rem",
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-end",
      }}
    >
      <svg width="70" height="40" viewBox="0 0 68 40" fill="none" style={{ overflow: "visible" }}>
        <path
          d="M 8 34 A 26 26 0 0 1 60 34"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M 8 34 A 26 26 0 0 1 60 34"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={arcLen}
          strokeDashoffset={dashOffset}
          style={{ transition: "stroke-dashoffset 500ms ease, stroke 250ms ease" }}
        />
      </svg>
      <Box sx={{ position: "absolute", bottom: "-0.125rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: "0.96875rem", fontWeight: 800, color: "common.black", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
          {fmtPct(clamped)}
        </Typography>
        <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, color: "grey.200", lineHeight: 1.15 }}>
          Up
        </Typography>
      </Box>
    </Box>
  );
}

function formatCountdown(leftSec: number): string {
  const clamped = Math.max(0, Math.floor(leftSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Leaf countdown timer so 1s ticks never re-render the parent grid or MarketCards. */
function RoundCountdown({
  endTime,
  onExpired,
}: {
  endTime: number;
  onExpired?: () => void;
}) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
  }, [endTime]);

  useEffect(() => {
    const t = setInterval(() => {
      const cur = Math.floor(Date.now() / 1000);
      setNowSec(cur);
      if (cur >= endTime && !firedRef.current) {
        firedRef.current = true;
        onExpired?.();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [endTime, onExpired]);

  const leftSec = Math.max(0, endTime - nowSec);
  return (
    <Typography
      sx={{
        fontSize: "0.8125rem",
        fontWeight: 700,
        color: leftSec <= 45 ? "#F87171" : "grey.200",
        fontVariantNumeric: "tabular-nums",
        px: "0.5rem",
        py: "0.125rem",
        borderRadius: "0.375rem",
        backgroundColor: "surfaceBg.softInset",
      }}
    >
      {formatCountdown(leftSec)}
    </Typography>
  );
}

const FastRoundMarketCard = memo(function FastRoundMarketCard({
  round,
  onSelect,
  onExpired,
}: {
  round: FastRound;
  onSelect: (round: FastRound, outcomeIdx: 0 | 1) => void;
  onExpired?: () => void;
}) {
  const coinMeta = COINS.find((c) => c.id === round.asset) ?? COINS[1];

  return (
    <Box
      onClick={() => onSelect(round, 0)}
      sx={{
        position: "relative",
        borderRadius: "0.875rem",
        p: "1rem",
        backgroundColor: "surfaceBg.section",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        minHeight: "13.5rem",
        cursor: "pointer",
        overflow: "hidden",
        transition: "background-color 160ms ease",
        "&:hover": {
          backgroundColor: "surfaceBg.tableHeader",
        },
      }}
    >
      {/* Top row: Coin square badge + title + Up probability gauge */}
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.875rem" }}>
        <CoinIcon id={round.asset} src={round.image} size="3.25rem" square />
        <Box sx={{ flex: 1, minWidth: 0, pt: "0.1875rem" }}>
          <Typography
            sx={{
              fontSize: "1.0625rem",
              fontWeight: 700,
              color: "common.black",
              lineHeight: 1.3,
            }}
          >
            {round.asset} Up or Down {round.intervalLabel}
          </Typography>
        </Box>
        <UpGauge prob={round.upPrice} />
      </Box>

      {/* Middle row: Up / Down quick buttons matching Polymarket Crypto cards */}
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
        <ButtonBase
          onClick={(e) => {
            e.stopPropagation();
            onSelect(round, 0);
          }}
          sx={{
            height: "2.75rem",
            px: "0.8125rem",
            borderRadius: "0.6875rem",
            backgroundColor: "rgba(34,197,94,0.16)",
            color: "#4ADE80",
            fontSize: "0.96875rem",
            fontWeight: 700,
            gap: "0.4375rem",
            transition: "background-color 160ms ease",
            "&:hover": { backgroundColor: "rgba(34,197,94,0.28)" },
          }}
        >
          <span>Up</span>
          <Typography component="span" sx={{ fontSize: "0.9375rem", fontWeight: 800, opacity: 0.92, fontVariantNumeric: "tabular-nums" }}>
            {fmtCents(round.upPrice)}
          </Typography>
        </ButtonBase>

        <ButtonBase
          onClick={(e) => {
            e.stopPropagation();
            onSelect(round, 1);
          }}
          sx={{
            height: "2.75rem",
            px: "0.8125rem",
            borderRadius: "0.6875rem",
            backgroundColor: "rgba(239,68,68,0.16)",
            color: "#F87171",
            fontSize: "0.96875rem",
            fontWeight: 700,
            gap: "0.4375rem",
            transition: "background-color 160ms ease",
            "&:hover": { backgroundColor: "rgba(239,68,68,0.28)" },
          }}
        >
          <span>Down</span>
          <Typography component="span" sx={{ fontSize: "0.9375rem", fontWeight: 800, opacity: 0.92, fontVariantNumeric: "tabular-nums" }}>
            {fmtCents(round.downPrice)}
          </Typography>
        </ButtonBase>
      </Box>

      {/* Bottom footer: LIVE dot + volume + coin name + live countdown */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          pt: "0.5rem",
          borderTop: "0.0625rem solid rgba(255,255,255,0.05)",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem", minWidth: 0 }}>
          <Box
            sx={{
              width: "0.4375rem",
              height: "0.4375rem",
              borderRadius: "50%",
              backgroundColor: "#EF4444",
              flexShrink: 0,
              animation: `${pulseDot} 1.4s ease-in-out infinite`,
            }}
          />
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 800, color: "#EF4444", letterSpacing: "0.02em" }}>
            LIVE
          </Typography>
          <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
            {round.volume > 0 ? `${fmtCompactUsd(round.volume)} Vol.` : `${round.intervalLabel}`} · {coinMeta.name}
          </Typography>
        </Box>

        <RoundCountdown endTime={round.endTime} onExpired={onExpired} />
      </Box>
    </Box>
  );
});

function eventText(ev: PredictEvent): string {
  return `${ev.title} ${ev.subtitle ?? ""} ${ev.slug} ${(ev.tags ?? []).join(" ")}`.toLowerCase();
}

function matchesCoin(ev: PredictEvent, coin: CoinId): boolean {
  const meta = COINS.find((c) => c.id === coin);
  if (!meta) return true;
  const hay = eventText(ev);
  return meta.keywords.some((kw) => {
    const re = new RegExp(`\\b${kw}\\b`, "i");
    return re.test(hay);
  });
}

function classifyTimeframe(ev: PredictEvent): Set<TimeframeFilter> {
  const out = new Set<TimeframeFilter>(["all"]);
  const text = eventText(ev);
  const endMs = ev.endDate ? Date.parse(ev.endDate) - Date.now() : NaN;
  const endHours = Number.isFinite(endMs) && endMs > 0 ? endMs / 3_600_000 : null;
  const endDays = endHours != null ? endHours / 24 : null;

  if (/fdv|pre-market|premarket|airdrop|tge|launch|tokenlaunch/i.test(text)) {
    out.add("pre-market");
  }
  if (/1\s*hour|1h\b|hourly/i.test(text) || (endHours != null && endHours <= 3)) {
    out.add("1h");
  }
  if (/4\s*hour|4h\b/i.test(text) || (endHours != null && endHours <= 8)) {
    out.add("4h");
  }
  // Specific single calendar day e.g. "on November 24?" or ending within 48 hours
  if (
    /\bon\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\??/i.test(
      ev.title,
    ) ||
    /today|daily/i.test(text) ||
    (endDays != null && endDays <= 2.2)
  ) {
    out.add("daily");
  }
  // Date range e.g. "November 23-29" or ending within 9 days
  if (
    /\d{1,2}\s*[-–]\s*\d{1,2}/i.test(ev.title) ||
    /this week|weekly/i.test(text) ||
    (endDays != null && endDays > 1.5 && endDays <= 9)
  ) {
    out.add("weekly");
  }
  // Full month e.g. "in November?" or ending within 45 days
  if (
    /\bin\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(ev.title) ||
    /this month|monthly/i.test(text) ||
    (endDays != null && endDays > 7 && endDays <= 45)
  ) {
    out.add("monthly");
  }
  // Full year e.g. "in 2025?", "in 2026?", "before 2027"
  if (/\b202[5-9]\b|yearly|this year|all time high|ath\b/i.test(text) || (endDays != null && endDays > 45)) {
    out.add("yearly");
  }
  return out;
}

function matchesStructure(ev: PredictEvent, structure: StructureFilter): boolean {
  if (structure === "all") return true;
  const t = ev.title.toLowerCase();
  if (structure === "up-down") {
    return /up or down|higher or lower|green or red/i.test(t);
  }
  if (structure === "above-below") {
    return /\babove\b|\bbelow\b|\bover\b|\bunder\b/i.test(t);
  }
  if (structure === "price-range") {
    return /\bbetween\b|\brange\b|\bprice on\b/i.test(t);
  }
  if (structure === "hit-price") {
    return /\bhit\b|\breach\b|what price will/i.test(t);
  }
  return true;
}

export function CryptoMarketsHub({
  events,
  rounds,
  loading,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  failed,
  onRetry,
  onSelectEvent,
  onQuickOutcome,
  onSelectRound,
  onRoundExpired,
}: {
  events: PredictEvent[];
  rounds: FastRound[];
  loading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  failed: boolean;
  onRetry: () => void;
  onSelectEvent: (slug: string, marketId?: string, outcomeIdx?: 0 | 1) => void;
  onQuickOutcome: (ev: PredictEvent, outcomeIdx: 0 | 1) => void;
  onSelectRound: (round: FastRound, outcomeIdx: 0 | 1) => void;
  onRoundExpired?: () => void;
}) {
  const [timeframe, setTimeframe] = useState<TimeframeFilter>("all");
  const [structure, setStructure] = useState<StructureFilter>("all");
  const [selectedCoin, setSelectedCoin] = useState<CoinId | null>(null);
  const pinnedProps = usePinnedColumn();

  const filteredRounds = useMemo(() => {
    if (structure !== "all" && structure !== "up-down") return [];
    if (
      timeframe !== "all" &&
      timeframe !== "5m" &&
      timeframe !== "15m"
    ) {
      return [];
    }
    return rounds.filter((r) => {
      if (timeframe === "5m" && r.intervalLabel !== "5m") return false;
      if (timeframe === "15m" && r.intervalLabel !== "15m") return false;
      if (selectedCoin && r.asset !== selectedCoin) return false;
      return true;
    });
  }, [rounds, timeframe, structure, selectedCoin]);

  const filteredEvents = useMemo(() => {
    if (timeframe === "5m" || timeframe === "15m") return [];
    return events.filter((ev) => {
      if (selectedCoin && !matchesCoin(ev, selectedCoin)) return false;
      if (!matchesStructure(ev, structure)) return false;
      if (timeframe !== "all") {
        const tfSet = classifyTimeframe(ev);
        if (!tfSet.has(timeframe)) return false;
      }
      return true;
    });
  }, [events, timeframe, structure, selectedCoin]);

  const totalCount = events.length + rounds.length;

  type GridItem =
    | { kind: "round"; key: string; round: FastRound }
    | { kind: "event"; key: string; event: PredictEvent };

  const gridItems = useMemo<GridItem[]>(() => {
    // When specifically filtering for 5m, 15m, or Up/Down, group the matching fast rounds at the top.
    if (timeframe === "5m" || timeframe === "15m" || structure === "up-down") {
      return [
        ...filteredRounds.map((r) => ({ kind: "round" as const, key: `r:${r.slug}`, round: r })),
        ...filteredEvents.map((ev) => ({ kind: "event" as const, key: `e:${ev.id}`, event: ev })),
      ];
    }
    // In "All" view, match Polymarket's mixed layout: lead with the primary 5m Up/Down round (e.g. BTC Up or Down 5m),
    // immediately followed by Hit Price & Above/Below market cards, weaving remaining fast rounds every 5 cards.
    if (filteredRounds.length === 0) {
      return filteredEvents.map((ev) => ({ kind: "event" as const, key: `e:${ev.id}`, event: ev }));
    }
    if (filteredEvents.length === 0) {
      return filteredRounds.map((r) => ({ kind: "round" as const, key: `r:${r.slug}`, round: r }));
    }

    const leadRoundIdx = filteredRounds.findIndex(
      (r) => r.intervalLabel === "5m" && (selectedCoin ? r.asset === selectedCoin : r.asset === "BTC"),
    );
    const firstRound = filteredRounds[leadRoundIdx >= 0 ? leadRoundIdx : 0];
    const restRounds = filteredRounds.filter((r) => r.slug !== firstRound.slug);

    const out: GridItem[] = [{ kind: "round", key: `r:${firstRound.slug}`, round: firstRound }];
    let rCursor = 0;
    filteredEvents.forEach((ev, idx) => {
      out.push({ kind: "event", key: `e:${ev.id}`, event: ev });
      // Weave one remaining fast round after every 5 event cards so the top rows stay a balanced mix
      if ((idx + 1) % 5 === 0 && rCursor < restRounds.length) {
        const nr = restRounds[rCursor++];
        out.push({ kind: "round", key: `r:${nr.slug}`, round: nr });
      }
    });
    while (rCursor < restRounds.length) {
      const nr = restRounds[rCursor++];
      out.push({ kind: "round", key: `r:${nr.slug}`, round: nr });
    }
    return out;
  }, [filteredRounds, filteredEvents, timeframe, structure, selectedCoin]);

  const hasItems = gridItems.length > 0;

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "15rem minmax(0, 1fr)" },
        gap: { xs: "1rem", md: "1.625rem" },
        alignItems: "start",
      }}
    >
      {/* Left Sidebar: Sticky with seamless page scroll handoff */}
      <Box
        {...pinnedProps}
        sx={{
          display: "flex",
          flexDirection: { xs: "row", md: "column" },
          gap: "0.25rem",
          overflowX: { xs: "auto", md: "hidden" },
          overflowY: { xs: "visible", md: "auto" },
          pb: { xs: "0.25rem", md: "1.5rem" },
          pr: { md: "0.25rem" },
          position: { md: "sticky" },
          top: { md: "9.5rem" },
          maxHeight: { md: "calc(100dvh - 10rem)" },
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          "& > *": { flexShrink: 0 },
        }}
      >
        {TIMEFRAME_ITEMS.map(({ id, label, Icon }) => {
          const active = timeframe === id;
          const count =
            id === "all"
              ? totalCount
              : id === "5m"
                ? rounds.filter((r) => r.intervalLabel === "5m").length
                : id === "15m"
                  ? rounds.filter((r) => r.intervalLabel === "15m").length
                  : null;
          return (
            <ButtonBase
              key={id}
              onClick={() => setTimeframe(id)}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: { xs: "auto", md: "100%" },
                height: "2.875rem",
                px: "0.875rem",
                borderRadius: "0.75rem",
                gap: "0.75rem",
                flexShrink: 0,
                backgroundColor: active ? "rgba(255,255,255,0.09)" : "transparent",
                color: active ? "common.black" : "grey.200",
                transition: "background-color 150ms ease, color 150ms ease",
                "&:hover": {
                  backgroundColor: active ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)",
                  color: "common.black",
                },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <Icon sx={{ fontSize: "1.375rem", color: active ? "common.black" : "grey.200" }} />
                <Typography sx={{ fontSize: "1rem", fontWeight: active ? 700 : 600, whiteSpace: "nowrap" }}>
                  {label}
                </Typography>
              </Box>
              {count != null && count > 0 && (
                <Typography
                  sx={{
                    fontSize: "0.875rem",
                    fontWeight: 600,
                    color: "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {count}
                </Typography>
              )}
            </ButtonBase>
          );
        })}

        {/* Divider + CRYPTO asset list */}
        <Box
          sx={{
            display: { xs: "none", md: "block" },
            height: "0.0625rem",
            backgroundColor: "rgba(255,255,255,0.06)",
            my: "0.75rem",
          }}
        />
        <Typography
          sx={{
            display: { xs: "none", md: "block" },
            fontSize: "0.8125rem",
            fontWeight: 800,
            letterSpacing: "0.08em",
            color: "grey.200",
            px: "0.875rem",
            pb: "0.375rem",
          }}
        >
          CRYPTO
        </Typography>

        {COINS.map((coin) => {
          const active = selectedCoin === coin.id;
          return (
            <ButtonBase
              key={coin.id}
              onClick={() => setSelectedCoin((prev) => (prev === coin.id ? null : coin.id))}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-start",
                width: { xs: "auto", md: "100%" },
                height: "2.875rem",
                px: "0.875rem",
                borderRadius: "0.75rem",
                gap: "0.75rem",
                flexShrink: 0,
                backgroundColor: active ? "rgba(255,255,255,0.09)" : "transparent",
                color: active ? "common.black" : "grey.200",
                transition: "background-color 150ms ease, color 150ms ease",
                "&:hover": {
                  backgroundColor: active ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)",
                  color: "common.black",
                },
              }}
            >
              <CoinIcon id={coin.id} size="1.625rem" />
              <Typography sx={{ fontSize: "1rem", fontWeight: active ? 700 : 600, whiteSpace: "nowrap" }}>
                {coin.name}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      {/* Right Main Column: Header Bar + Unified Cards Grid */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "1.125rem", minWidth: 0 }}>
        {/* Header Bar: "Crypto" title + larger structure filter pills (All, Up / Down, Above / Below, Price Range, Hit Price) */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.625rem",
          }}
        >
          <Typography sx={{ fontSize: "1.625rem", fontWeight: 800, color: "common.black", mr: "0.5rem" }}>
            Crypto
          </Typography>
          {STRUCTURE_PILLS.map((pill) => {
            const active = structure === pill.id;
            return (
              <ButtonBase
                key={pill.id}
                onClick={() => setStructure(pill.id)}
                sx={{
                  height: "2.625rem",
                  px: "1.125rem",
                  borderRadius: "999rem",
                  fontSize: "0.96875rem",
                  fontWeight: active ? 700 : 600,
                  backgroundColor: active ? "rgba(255,255,255,0.12)" : "transparent",
                  color: active ? "common.black" : "grey.200",
                  transition: "background-color 150ms ease, color 150ms ease",
                  "&:hover": {
                    backgroundColor: active ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.05)",
                    color: "common.black",
                  },
                }}
              >
                {pill.label}
              </ButtonBase>
            );
          })}
        </Box>

        {/* Cards Grid */}
        {loading && events.length === 0 && rounds.length === 0 ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
            {Array.from({ length: 9 }).map((_, i) => (
              <MarketCardSkeleton key={i} />
            ))}
          </Box>
        ) : !hasItems ? (
          <Box
            sx={{
              p: "3rem 1.5rem",
              borderRadius: "0.875rem",
              backgroundColor: "surfaceBg.section",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.625rem",
              textAlign: "center",
            }}
          >
            <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
              {failed ? "Couldn't load Crypto markets" : "No matching crypto markets for this filter"}
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "26rem" }}>
              {failed
                ? "The market feed timed out. Retry to load live crypto prediction markets."
                : "Try switching the timeframe, market type, or coin filter on the left."}
            </Typography>
            <ButtonBase
              onClick={() => {
                if (failed) {
                  onRetry();
                } else {
                  setTimeframe("all");
                  setStructure("all");
                  setSelectedCoin(null);
                }
              }}
              sx={{
                mt: "0.375rem",
                px: "1.125rem",
                height: "2.375rem",
                borderRadius: "999rem",
                backgroundColor: "#FAFAFA",
                color: "#141414",
                fontSize: "0.875rem",
                fontWeight: 700,
                gap: "0.375rem",
                "&:hover": { opacity: 0.9 },
              }}
            >
              <RefreshRoundedIcon sx={{ fontSize: "1rem" }} />
              {failed ? "Retry" : "Reset Filters"}
            </ButtonBase>
          </Box>
        ) : (
          <>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
              {gridItems.map((item) =>
                item.kind === "round" ? (
                  <FastRoundMarketCard
                    key={item.key}
                    round={item.round}
                    onSelect={onSelectRound}
                    onExpired={onRoundExpired}
                  />
                ) : (
                  <MarketCard
                    key={item.key}
                    event={item.event}
                    onSelect={(slug, marketId, outcomeIdx = 0) => onSelectEvent(slug, marketId, outcomeIdx)}
                    onQuickOutcome={onQuickOutcome}
                  />
                ),
              )}
            </Box>
            {onLoadMore && timeframe !== "5m" && timeframe !== "15m" && (
              <PredictScrollFooter
                count={gridItems.length}
                hasMore={hasMore}
                loadingMore={loadingMore}
                onLoadMore={onLoadMore}
              />
            )}
          </>
        )}
      </Box>
    </Box>
  );
}
