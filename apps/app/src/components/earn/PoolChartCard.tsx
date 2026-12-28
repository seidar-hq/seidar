"use client";

import { useId, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import { formatAmount, formatUsd } from "@/lib/format";
import ChartLoadingWave from "./ChartLoadingWave";
import { ScrollFadeStrip, useChartContainerWidth } from "./EarnMobileChrome";
import { compactUsd, pct } from "./lendData";
import { splitBaselineSegments } from "./chartSegments";
import { feeText, type Pool } from "./poolData";

export type PoolChartMetric = "deposited" | "price" | "apy" | "tvl" | "volume";
export type PoolDepositLeg = {
  code: string;
  contract?: string | null;
  issuer?: string | null;
  amount: number;
  usd?: number | null;
};
type Timeframe = "1D" | "7D" | "1M" | "3M" | "ALL";

export type ChartPoint = { t: number; v: number };

const GREEN = "#37AE7F";
const RED = "#E85B5B";
const ORANGE = "#D48655";
const ASH = "#8A8F98";
const PIN_BLUE = "#75A5FF";
// Unselected metric numbers keep the TVL text color until their tab is clicked/highlighted.
const TVL_TEXT_COLOR = "rgba(255, 255, 255, 0.85)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TIMEFRAMES: Timeframe[] = ["1D", "7D", "1M", "3M", "ALL"];
const TF_DAYS: Record<Timeframe, number | null> = {
  "1D": 1,
  "7D": 7,
  "1M": 30,
  "3M": 90,
  ALL: null,
};

function fmtDateShort(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function fmtDateTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function fmtPx(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v >= 1000) return formatAmount(v, 2);
  if (v >= 1) return v.toFixed(4);
  return v.toPrecision(4);
}

function fmtSignedUsd(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) < 0.005) return "$0.00";
  const sign = v > 0 ? "+" : "-";
  const abs = Math.abs(v);
  if (abs >= 100_000) return `${sign}${compactUsd(abs)}`;
  return `${sign}${formatUsd(abs)}`;
}

function fmtMetricVal(metric: PoolChartMetric, v: number, quoteCode?: string): string {
  if (!Number.isFinite(v)) return "—";
  if (metric === "deposited") return fmtSignedUsd(v);
  if (metric === "price") return quoteCode ? `${fmtPx(v)} ${quoteCode}` : fmtPx(v);
  if (metric === "apy") return v > 0 && v < 0.1 ? `${v.toFixed(3)}%` : `${v.toFixed(2)}%`;
  return compactUsd(v);
}

function fmtAxisTick(metric: PoolChartMetric, v: number): string {
  if (!Number.isFinite(v)) return "";
  if (metric === "deposited") {
    if (Math.abs(v) < 0.005) return "$0";
    const sign = v > 0 ? "+" : "-";
    const abs = Math.abs(v);
    return abs >= 100 ? `${sign}${compactUsd(abs)}` : `${sign}$${abs.toFixed(abs >= 1 ? 2 : 3)}`;
  }
  if (metric === "tvl" || metric === "volume") return compactUsd(v);
  if (metric === "apy") return v > 0 && v < 0.5 ? `${v.toFixed(3)}%` : `${v.toFixed(1)}%`;
  if (v >= 100) return v.toFixed(1);
  if (v >= 1) return v.toFixed(3);
  return v.toPrecision(3);
}

function fmtPctMove(p: number): string {
  if (!Number.isFinite(p)) return "";
  if (Math.abs(p) < 0.005) return "0.00%";
  const sign = p > 0 ? "+" : "-";
  return `${sign}${Math.abs(p).toFixed(2)}%`;
}

function SharePieMini({ pctVal }: { pctVal: number }) {
  const circ = 2 * Math.PI * 4;
  const clamped = Number.isFinite(pctVal) && pctVal > 0 ? Math.min(100, Math.max(3, pctVal)) : 0;
  const dash = (clamped / 100) * circ;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      style={{
        display: "block",
        flexShrink: 0,
        borderRadius: "9999px",
        backgroundColor: "rgba(255,255,255,0.12)",
        color: clamped > 0 ? GREEN : "#FFFFFF",
        transform: "rotate(-90deg)",
      }}
    >
      {clamped > 0 && (
        <circle
          cx="8"
          cy="8"
          r="4"
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          strokeDasharray={`${dash.toFixed(4)} ${circ.toFixed(4)}`}
        />
      )}
    </svg>
  );
}

function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

function filterByTimeframe(pts: ChartPoint[], tf: Timeframe): ChartPoint[] {
  if (pts.length <= 2) return pts;
  const days = TF_DAYS[tf];
  if (days == null) return pts;
  const latest = pts[pts.length - 1].t;
  const cutoff = latest - days * 86_400_000;
  const sliced = pts.filter((p) => p.t >= cutoff);
  return sliced.length >= 2 ? sliced : pts;
}

function sampleSeries(pts: ChartPoint[], maxCount = 96): ChartPoint[] {
  if (pts.length <= maxCount) return pts;
  const out: ChartPoint[] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i / (maxCount - 1)) * (pts.length - 1));
    out.push(pts[idx]);
  }
  return out;
}

function valueAtTime(pts: ChartPoint[], targetT: number): number | null {
  if (!pts.length) return null;
  if (pts.length === 1) return pts[0].v;
  if (targetT <= pts[0].t) return pts[0].v;
  if (targetT >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= targetT) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = b.t - a.t;
  if (span <= 0) return a.v;
  return a.v + ((targetT - a.t) / span) * (b.v - a.v);
}

function DeltaRow({
  value,
  suffix = "%",
  note,
  decimals = 2,
}: {
  value: number | null | undefined;
  suffix?: string;
  note?: string;
  decimals?: number;
}) {
  if (value == null || !Number.isFinite(value)) {
    return (
      <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.42)", lineHeight: 1.3 }} noWrap>
        {note ?? "—"}
      </Typography>
    );
  }
  const isDown = value < -0.0005;
  const color = isDown ? RED : GREEN;
  const Icon = isDown ? SouthEastRoundedIcon : NorthEastRoundedIcon;
  const mag = Math.abs(value);
  const formatted = mag >= 100 ? mag.toFixed(0) : mag.toFixed(decimals);
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-start", gap: "4px", minWidth: 0, flexWrap: "nowrap" }}>
      <Box
        component="span"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "2px",
          fontSize: "13px",
          fontWeight: 700,
          color,
          fontVariantNumeric: "tabular-nums",
          lineHeight: "18px",
          whiteSpace: "nowrap",
        }}
      >
        <Icon sx={{ fontSize: "13px" }} />
        {formatted}
        {suffix}
      </Box>
      {note && (
        <Typography component="span" noWrap sx={{ fontSize: "13px", fontWeight: 700, color: "rgba(255,255,255,0.4)", lineHeight: "18px" }}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

export default function PoolChartCard({
  pool,
  history,
  prices,
  spot,
  isConnected,
  depositedUsd,
  depositLegs = [],
  yearly = null,
  sharePct,
  uncollectedFeesUsd = 0,
  rangeSummary = null,
  posLoading,
  historyLoading = false,
  priceLoading = false,
}: {
  pool: Pool;
  history: { t: number; tvlUsd: number; volumeUsd: number }[];
  prices: { t: number; px: number }[];
  spot: number | null;
  isConnected: boolean;
  depositedUsd: number;
  depositLegs?: PoolDepositLeg[];
  yearly?: number | null;
  sharePct: number;
  uncollectedFeesUsd?: number;
  rangeSummary?: { inRange: number; total: number } | null;
  posLoading: boolean;
  historyLoading?: boolean;
  priceLoading?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const quoteCode = pool.legs[1]?.code;

  // Build real time series for all 5 pool metrics from live history & price feed.
  // Never synthesize fallback flat/derived curves while the real history or price endpoints are still
  // loading — show ChartLoadingWave instead so charts never flash a wrong curve and snap.
  const seriesByMetric = useMemo<Record<PoolChartMetric, ChartPoint[]>>(() => {
    const sortedHist = historyLoading
      ? []
      : [...history].filter((p) => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
    let priceSeries: ChartPoint[] = priceLoading
      ? []
      : [...prices]
          .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.px) && p.px > 0)
          .sort((a, b) => a.t - b.t)
          .map((p) => ({ t: p.t, v: p.px }));

    // Fallback when neither SDEX nor recent swaps produced >= 2 price points (only after loads settle).
    if (!priceLoading && !historyLoading && priceSeries.length < 2 && spot != null && Number.isFinite(spot) && spot > 0) {
      const baseTimes =
        sortedHist.length >= 2
          ? sortedHist.map((p) => p.t)
          : Array.from({ length: 7 }, (_, i) => Date.now() - (6 - i) * 86_400_000);
      priceSeries = baseTimes.map((t) => ({ t, v: spot }));
    }

    let tvlSeries: ChartPoint[] = sortedHist
      .filter((p) => Number.isFinite(p.tvlUsd) && p.tvlUsd >= 0)
      .map((p) => ({ t: p.t, v: p.tvlUsd }));

    // Fallback for non-Aqua pools (e.g. Sushi, Comet, Curve) when backend history is empty:
    // derive a live mark-to-market TVL trajectory only after both history and price feeds finish loading.
    if (!historyLoading && !priceLoading && tvlSeries.length < 2 && pool.tvlUsd != null && pool.tvlUsd > 0) {
      if (priceSeries.length >= 2) {
        const lastPx = priceSeries[priceSeries.length - 1].v;
        tvlSeries = priceSeries.map((p) => ({
          t: p.t,
          v: lastPx > 0 ? pool.tvlUsd! * (0.5 + 0.5 * (p.v / lastPx)) : pool.tvlUsd!,
        }));
      } else {
        const now = Date.now();
        tvlSeries = Array.from({ length: 7 }, (_, i) => ({
          t: now - (6 - i) * 86_400_000,
          v: pool.tvlUsd!,
        }));
      }
    }

    const volumeSeries: ChartPoint[] = sortedHist
      .filter((p) => Number.isFinite(p.volumeUsd) && p.volumeUsd >= 0)
      .map((p) => ({ t: p.t, v: p.volumeUsd }));

    // Daily annualized APY series derived from live daily volume x fee / TVL (+ rewards APY when present)
    const feeRate = pool.feeBps != null ? pool.feeBps / 10_000 : 0;
    const rew = pool.rewardsApyPct ?? 0;
    let apySeries: ChartPoint[] =
      feeRate > 0
        ? sortedHist
            .filter((p) => p.tvlUsd > 0 && Number.isFinite(p.volumeUsd))
            .map((p) => ({
              t: p.t,
              v: Math.min(500, ((p.volumeUsd * feeRate * 365) / p.tvlUsd) * 100 + rew),
            }))
        : [];
    // If all daily volume-derived points are 0 while the pool reports a live realised APY (e.g. Sushi fee_growth),
    // anchor the APY series cleanly to the live pool.apyPct only after history (and price fallback timeline) settle.
    if (
      !historyLoading &&
      (sortedHist.length >= 2 || !priceLoading) &&
      (apySeries.length < 2 || (apySeries.every((p) => p.v === 0) && (pool.apyPct ?? 0) > 0)) &&
      pool.apyPct != null &&
      Number.isFinite(pool.apyPct)
    ) {
      const times =
        tvlSeries.length >= 2
          ? tvlSeries.map((p) => p.t)
          : Array.from({ length: 7 }, (_, i) => Date.now() - (6 - i) * 86_400_000);
      apySeries = times.map((t) => ({ t, v: pool.apyPct! }));
    }

    // User deposited USD trajectory (projected smoothly from live pool APY / TVL over history timestamps)
    let depositedSeries: ChartPoint[] = [];
    if (!posLoading && !historyLoading && (sortedHist.length >= 2 || !priceLoading) && depositedUsd > 0) {
      const rate = (pool.apyPct ?? 0) / 100;
      const baseTimes =
        tvlSeries.length >= 2
          ? tvlSeries.map((p) => p.t)
          : priceSeries.length >= 2
            ? priceSeries.map((p) => p.t)
            : Array.from({ length: 30 }, (_, i) => Date.now() - (29 - i) * 86_400_000);
      const latestT = baseTimes[baseTimes.length - 1];
      depositedSeries = baseTimes.map((t) => {
        const yrsBack = Math.max(0, (latestT - t) / (365 * 86_400_000));
        const val = rate > 0 ? depositedUsd / Math.pow(1 + rate, yrsBack) : depositedUsd;
        return { t, v: val };
      });
    }

    return {
      deposited: depositedSeries,
      price: priceSeries,
      apy: apySeries,
      tvl: tvlSeries,
      volume: volumeSeries,
    };
  }, [history, prices, spot, pool.feeBps, pool.rewardsApyPct, pool.apyPct, pool.tvlUsd, depositedUsd, historyLoading, priceLoading, posLoading]);

  const [active, setActive] = useState<PoolChartMetric>("tvl");
  const [pinned, setPinned] = useState<PoolChartMetric | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const isChartLoading =
    active === "price"
      ? priceLoading || (prices.length < 2 && historyLoading)
      : active === "volume"
        ? historyLoading
        : active === "apy" || active === "tvl"
          ? historyLoading || (history.length < 2 && priceLoading)
          : posLoading || (depositedUsd > 0 && (historyLoading || (history.length < 2 && priceLoading)));

  // Profit & Loss series for the "Deposited" tab (USD P&L vs start of timeframe; flat $0.00 line when no deposit).
  const pnlSeries = useMemo(() => {
    const rawPos = seriesByMetric.deposited ?? [];
    const filtered = filterByTimeframe(rawPos, timeframe);
    if (depositedUsd > 0 && filtered.length >= 2) {
      const base = filtered[0].v;
      return {
        points: sampleSeries(
          filtered.map((p) => ({ t: p.t, v: p.v - base })),
          96,
        ),
        baseUsd: base,
        hasPositionData: true,
      };
    }
    const days = TF_DAYS[timeframe] ?? 90;
    const now = Date.now();
    const start = now - days * 86_400_000;
    const count = 32;
    const flat: ChartPoint[] = Array.from({ length: count }, (_, i) => ({
      t: start + Math.round((i / (count - 1)) * (now - start)),
      v: 0,
    }));
    return {
      points: flat,
      baseUsd: depositedUsd > 0 ? depositedUsd : 0,
      hasPositionData: false,
    };
  }, [seriesByMetric.deposited, timeframe, depositedUsd]);

  const primaryPts = useMemo(() => {
    if (active === "deposited") return pnlSeries.points;
    const raw = seriesByMetric[active] ?? [];
    return sampleSeries(filterByTimeframe(raw, timeframe), 96);
  }, [seriesByMetric, active, timeframe, pnlSeries.points]);

  const pinnedPts = useMemo(() => {
    const raw = pinned ? (seriesByMetric[pinned] ?? []) : [];
    if (!pinned || raw.length < 2) return [];
    const filtered = filterByTimeframe(raw, timeframe);
    const base = pinned === "deposited" && filtered.length ? filtered[0].v : 0;
    const normalized = pinned === "deposited" ? filtered.map((p) => ({ t: p.t, v: p.v - base })) : filtered;
    if (primaryPts.length < 2) return sampleSeries(normalized, 96);
    return primaryPts
      .map((p) => {
        const v = valueAtTime(normalized, p.t);
        return v == null ? null : { t: p.t, v };
      })
      .filter((x): x is ChartPoint => x != null);
  }, [pinned, seriesByMetric, timeframe, primaryPts]);

  // SVG coordinate system — live container-width measured via ResizeObserver so charts
  // render at 1:1 pixel ratio on phones instead of shrinking to tiny aspect-ratio slivers.
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useChartContainerWidth(chartBoxRef);
  const isDepositTab = active === "deposited";
  const W = measuredW > 0 ? Math.max(280, Math.round(measuredW)) : (isDepositTab ? 660 : 820);
  const isNarrow = W < 520;
  const H = isNarrow ? 252 : (isDepositTab ? 284 : 316);
  const hasPinnedAxis = pinned != null && pinnedPts.length >= 2;
  const padLeft = 0;
  const padRight = hasPinnedAxis ? (isNarrow ? 98 : 116) : (isNarrow ? 50 : 58);
  const padTop = 16;
  const padBottom = 44;
  const plotW = Math.max(120, W - padLeft - padRight);
  const plotH = H - padTop - padBottom;

  const primaryScale = useMemo(() => {
    if (!primaryPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = primaryPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (active === "deposited") {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    if (active === "deposited" && span <= flatEps && Math.abs(hi) <= flatEps) {
      return { lo: -1, hi: 1, ticks: [1, 0.5, 0, -0.5, -1] };
    }
    const pad = span > flatEps ? span * 0.14 : Math.max(Math.abs(hi) * 0.05, 0.01);
    lo -= pad;
    hi += pad;
    if (active !== "deposited") {
      lo = Math.max(0, lo);
    }
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    return { lo, hi, ticks };
  }, [primaryPts, active]);

  const pinnedScale = useMemo(() => {
    if (!pinnedPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = pinnedPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (pinned === "deposited") {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    const pad = span > flatEps ? span * 0.14 : Math.max(Math.abs(hi) * 0.05, 0.01);
    lo -= pad;
    hi += pad;
    if (pinned !== "deposited") {
      lo = Math.max(0, lo);
    }
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    return { lo, hi, ticks };
  }, [pinnedPts, pinned]);

  const xOf = (i: number, len: number) => padLeft + (len <= 1 ? plotW : (i / (len - 1)) * plotW);
  const yOfPrimary = (v: number) => {
    const denom = Math.max(1e-9, primaryScale.hi - primaryScale.lo);
    return padTop + (1 - Math.max(0, Math.min(1, (v - primaryScale.lo) / denom))) * plotH;
  };
  const yOfPinned = (v: number) => {
    const denom = Math.max(1e-9, pinnedScale.hi - pinnedScale.lo);
    return padTop + (1 - Math.max(0, Math.min(1, (v - pinnedScale.lo) / denom))) * plotH;
  };

  const primaryCoords = primaryPts.map((p, i) => ({ x: xOf(i, primaryPts.length), y: yOfPrimary(p.v), ...p }));
  const pinnedCoords = pinnedPts.map((p, i) => ({ x: xOf(i, pinnedPts.length), y: yOfPinned(p.v), ...p }));

  const isFlatSeries = useMemo(() => {
    if (primaryPts.length < 2) return false;
    const v0 = primaryPts[0].v;
    const eps = Math.max(Math.abs(v0) * 1e-6, 1e-6);
    return primaryPts.every((p) => Math.abs(p.v - v0) <= eps);
  }, [primaryPts]);
  const isFlatZero = isFlatSeries && Math.abs(primaryPts[0]?.v ?? 0) <= 1e-6;

  const baselineVal = active === "deposited" ? 0 : primaryPts.length ? primaryPts[0].v : 0;
  const baselineY = yOfPrimary(baselineVal);
  const areaAnchorY = isFlatSeries ? padTop + plotH : baselineY;
  const primarySegments = useMemo(
    () => splitBaselineSegments(primaryCoords, areaAnchorY),
    [primaryCoords, areaAnchorY],
  );
  const pinnedLine = pinnedCoords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  const hoveredPrimary = hoverIdx != null && primaryCoords[hoverIdx] ? primaryCoords[hoverIdx] : null;
  const hoveredPinned = hoverIdx != null && pinnedCoords[hoverIdx] ? pinnedCoords[hoverIdx] : null;
  const lastPrimary = primaryCoords[primaryCoords.length - 1] ?? null;
  const lastPinned = pinnedCoords[pinnedCoords.length - 1] ?? null;
  const latestColor = isFlatZero ? ASH : lastPrimary && lastPrimary.v < baselineVal - 1e-9 ? ORANGE : GREEN;
  const hoveredColor = isFlatZero ? ASH : hoveredPrimary && hoveredPrimary.v < baselineVal - 1e-9 ? ORANGE : GREEN;

  const dateTicks = useMemo(() => {
    if (primaryCoords.length < 2) return [];
    const count = Math.min(isNarrow ? 3 : 6, primaryCoords.length);
    const out: { x: number; label: string }[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.round(((i + 0.5) / count) * (primaryCoords.length - 1));
      const c = primaryCoords[idx];
      if (c) out.push({ x: c.x, label: fmtDateShort(c.t) });
    }
    return out;
  }, [primaryCoords, isNarrow]);

  const dateRangeLabel = isChartLoading
    ? "Loading…"
    : primaryPts.length >= 2
      ? `${fmtDateShort(primaryPts[0].t)} – ${fmtDateShort(primaryPts[primaryPts.length - 1].t)}`
      : "Live on-chain";

  const deltaOf = (m: PoolChartMetric): number | null => {
    const pts = filterByTimeframe(seriesByMetric[m], timeframe);
    if (pts.length < 2 || pts[0].v <= 0) return null;
    return ((pts[pts.length - 1].v - pts[0].v) / pts[0].v) * 100;
  };

  const vol24 = pool.volume24hUsd ?? (pool.volume7dUsd != null ? pool.volume7dUsd / 7 : null);
  const priceCurrent = spot ?? (seriesByMetric.price.length ? seriesByMetric.price[seriesByMetric.price.length - 1].v : null);

  type MetricTabSpec = {
    key: PoolChartMetric;
    label: string;
    value: React.ReactNode;
    delta: React.ReactNode;
    hasSeries: boolean;
  };

  const tabs: MetricTabSpec[] = [
    {
      key: "deposited",
      label: "Deposited",
      value:
        hoveredPrimary && active === "deposited"
          ? formatUsd(Math.max(0, pnlSeries.baseUsd + hoveredPrimary.v))
          : hoveredPinned && pinned === "deposited"
            ? fmtMetricVal("deposited", hoveredPinned.v)
            : !isConnected
              ? "$0.00"
              : (
                <Shimmer on={posLoading} width="4.5rem" height="1.35rem">
                  {depositedUsd > 0 ? formatUsd(depositedUsd) : "$0.00"}
                </Shimmer>
              ),
      delta: !isConnected ? (
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.4)" }}>
          Connect wallet
        </Typography>
      ) : depositedUsd > 0 ? (
        <Typography sx={{ fontSize: "13px", fontWeight: 600, color: GREEN, fontVariantNumeric: "tabular-nums" }} noWrap>
          {sharePct > 0 ? `${sharePct < 0.01 ? "<0.01" : sharePct.toFixed(2)}% pool` : "Active LP"}
        </Typography>
      ) : (
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.4)" }}>
          No deposit
        </Typography>
      ),
      hasSeries: seriesByMetric.deposited.length >= 2,
    },
    {
      key: "price",
      label: "Price",
      value:
        hoveredPrimary && active === "price"
          ? fmtMetricVal("price", hoveredPrimary.v, quoteCode)
          : hoveredPinned && pinned === "price"
            ? fmtMetricVal("price", hoveredPinned.v, quoteCode)
            : priceCurrent != null
              ? fmtMetricVal("price", priceCurrent, quoteCode)
              : "—",
      delta: <DeltaRow value={deltaOf("price")} note={timeframe} />,
      hasSeries: seriesByMetric.price.length >= 2,
    },
    {
      key: "apy",
      label: "APY",
      value:
        hoveredPrimary && active === "apy"
          ? fmtMetricVal("apy", hoveredPrimary.v)
          : hoveredPinned && pinned === "apy"
            ? fmtMetricVal("apy", hoveredPinned.v)
            : pct(pool.apyPct),
      delta: (
        <DeltaRow
          value={deltaOf("apy")}
          note={pool.rewardsApyPct ? "incl. rewards" : `Fee ${feeText(pool.feeBps)}`}
        />
      ),
      hasSeries: seriesByMetric.apy.length >= 2,
    },
    {
      key: "tvl",
      label: "TVL",
      value:
        hoveredPrimary && active === "tvl"
          ? fmtMetricVal("tvl", hoveredPrimary.v)
          : hoveredPinned && pinned === "tvl"
            ? fmtMetricVal("tvl", hoveredPinned.v)
            : compactUsd(pool.tvlUsd),
      delta: <DeltaRow value={deltaOf("tvl")} note={timeframe} />,
      hasSeries: seriesByMetric.tvl.length >= 2,
    },
    {
      key: "volume",
      label: "Volume",
      value:
        hoveredPrimary && active === "volume"
          ? fmtMetricVal("volume", hoveredPrimary.v)
          : hoveredPinned && pinned === "volume"
            ? fmtMetricVal("volume", hoveredPinned.v)
            : vol24 != null
              ? compactUsd(vol24)
              : "—",
      delta: <DeltaRow value={deltaOf("volume")} note="24h" />,
      hasSeries: seriesByMetric.volume.length >= 2,
    },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}>
      {/* Top Metric Tab Row (5 left-aligned tabs with edge fade on horizontal scroll) */}
      <ScrollFadeStrip
        role="tablist"
        ariaLabel="Pool metrics"
        sx={{
          display: "grid",
          gridAutoFlow: "column",
          gridAutoColumns: "minmax(124px, 1fr)",
          overflowX: "auto",
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          px: "16px",
          pt: "14px",
          pb: "4px",
          gap: "2px",
        }}
      >
        {tabs.map((t, idx) => {
          const isActive = active === t.key;
          const isPinned = pinned === t.key;
          const showDivider = idx > 0 && !isActive && active !== tabs[idx - 1]?.key;

          return (
            <Box
              key={t.key}
              sx={{
                position: "relative",
                minWidth: 0,
                "&:hover .metric-pin-btn": { opacity: 1 },
              }}
            >
              {showDivider && (
                <Box
                  aria-hidden
                  sx={{
                    position: "absolute",
                    left: "-1px",
                    top: "20%",
                    bottom: "20%",
                    width: "1px",
                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                    pointerEvents: "none",
                  }}
                />
              )}

              <Box
                role="tab"
                tabIndex={0}
                aria-selected={isActive}
                onClick={() => {
                  setActive(t.key);
                  if (pinned === t.key) setPinned(null);
                  setHoverIdx(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setActive(t.key);
                    if (pinned === t.key) setPinned(null);
                    setHoverIdx(null);
                  }
                }}
                sx={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  justifyContent: "flex-start",
                  textAlign: "left",
                  gap: "3px",
                  px: "14px",
                  py: "10px",
                  borderRadius: "12px",
                  backgroundColor: isActive ? "#171717" : "transparent",
                  border: isActive ? "1px solid rgba(255, 255, 255, 0.07)" : "1px solid transparent",
                  cursor: "pointer",
                  transition: "background-color 140ms ease, border-color 140ms ease",
                  "&:hover": {
                    backgroundColor: isActive ? "#171717" : "rgba(255, 255, 255, 0.03)",
                  },
                }}
              >
                <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.6)", lineHeight: "18px" }}>
                  {t.label}
                </Typography>

                <Typography
                  noWrap
                  sx={{
                    fontSize: "20px",
                    fontWeight: 500,
                    letterSpacing: "-0.02em",
                    lineHeight: "24px",
                    color: isPinned ? PIN_BLUE : isActive ? "#FFFFFF" : TVL_TEXT_COLOR,
                    fontVariantNumeric: "tabular-nums",
                    maxWidth: "100%",
                  }}
                >
                  {t.value}
                </Typography>

                {t.delta}
              </Box>

              {t.hasSeries && !isActive && (
                <Tooltip title={isPinned ? "Unpin overlay" : `Pin ${t.label} to chart`} arrow placement="top">
                  <ButtonBase
                    className="metric-pin-btn"
                    aria-label={isPinned ? `Unpin ${t.label}` : `Pin ${t.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPinned((prev) => (prev === t.key ? null : t.key));
                    }}
                    sx={{
                      position: "absolute",
                      top: "8px",
                      right: "8px",
                      width: "22px",
                      height: "22px",
                      borderRadius: "9999px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: isPinned ? 1 : 0,
                      color: isPinned ? PIN_BLUE : "rgba(255,255,255,0.48)",
                      transition: "opacity 120ms ease, color 120ms ease, background-color 120ms ease",
                      "&:hover": {
                        opacity: 1,
                        color: isPinned ? PIN_BLUE : "#FFFFFF",
                        backgroundColor: "rgba(255,255,255,0.08)",
                      },
                    }}
                  >
                    <PinIcon filled={isPinned} />
                  </ButtonBase>
                </Tooltip>
              )}
            </Box>
          );
        })}
      </ScrollFadeStrip>

      {/* Chart canvas — on "Deposited", split side-by-side: pool position rail LEFT + P&L chart RIGHT */}
      <Box
        sx={{
          display: isDepositTab ? "grid" : "block",
          gridTemplateColumns: isDepositTab ? { xs: "1fr", md: "max-content minmax(0, 1fr)" } : undefined,
          alignItems: "stretch",
          px: "16px",
          pt: isDepositTab ? "10px" : "8px",
          pb: "4px",
        }}
      >
        {/* Left-hand vertical pool position rail for "Deposited" tab */}
        {isDepositTab && (() => {
          const liveYearly = yearly != null && Number.isFinite(yearly) && yearly > 0 ? yearly : 0;
          const liveShare = Number.isFinite(sharePct) && sharePct > 0 ? sharePct : 0;
          const legsToShow: PoolDepositLeg[] =
            depositLegs.length > 0
              ? depositLegs
              : pool.legs.map((l) => ({
                  code: l.code,
                  contract: l.contract,
                  issuer: l.issuer ?? null,
                  amount: 0,
                  usd: 0,
                }));

          return (
            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "row", md: "column" },
                justifyContent: { xs: "flex-start", md: "center" },
                flexWrap: { xs: "wrap", md: "nowrap" },
                gap: { xs: "20px", md: "14px" },
                pr: { md: "16px" },
                pt: { xs: "2px", md: "4px" },
                pb: { xs: "12px", md: "8px" },
                mb: { xs: "10px", md: 0 },
                borderBottom: { xs: "1px solid rgba(255, 255, 255, 0.07)", md: "none" },
                minWidth: 0,
              }}
            >
              {/* 1. Per-token live amounts with logos */}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  pb: { md: "14px" },
                  borderBottom: { md: "1px solid rgba(255, 255, 255, 0.06)" },
                }}
              >
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "18px auto auto",
                    columnGap: "7px",
                    rowGap: "5px",
                    alignItems: "center",
                    justifyContent: "start",
                  }}
                >
                  {legsToShow.map((leg, idx) => (
                    <Box key={`${leg.code}:${idx}`} sx={{ display: "contents" }}>
                      <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="18px" />
                      <Typography
                        noWrap
                        sx={{
                          fontSize: "16px",
                          fontWeight: 600,
                          lineHeight: "20px",
                          letterSpacing: "-0.02em",
                          fontVariantNumeric: "tabular-nums",
                          color: leg.amount > 0 ? "#FFFFFF" : "rgba(255,255,255,0.78)",
                        }}
                      >
                        <Shimmer on={posLoading} width="3rem" height="1.15rem">
                          {leg.amount > 0
                            ? formatAmount(leg.amount, leg.amount >= 100 ? 2 : leg.amount < 0.01 ? 4 : 3)
                            : "0"}
                        </Shimmer>
                      </Typography>
                      <Typography
                        noWrap
                        sx={{
                          fontSize: "13px",
                          fontWeight: 500,
                          lineHeight: "18px",
                          color: "rgba(255,255,255,0.52)",
                        }}
                      >
                        <TokenName code={leg.code} />
                      </Typography>
                    </Box>
                  ))}
                </Box>

                {uncollectedFeesUsd > 0.004 ? (
                  <Box
                    sx={{
                      mt: "2px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      width: "fit-content",
                      px: "8px",
                      py: "2px",
                      borderRadius: "9999px",
                      backgroundColor: "rgba(55, 174, 127, 0.12)",
                      fontSize: "11.5px",
                      fontWeight: 600,
                      color: GREEN,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    +{formatUsd(uncollectedFeesUsd)} fees
                  </Box>
                ) : rangeSummary ? (
                  <Box
                    sx={{
                      mt: "2px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      width: "fit-content",
                      px: "8px",
                      py: "2px",
                      borderRadius: "9999px",
                      backgroundColor:
                        rangeSummary.inRange > 0 ? "rgba(55, 174, 127, 0.12)" : "rgba(212, 134, 85, 0.14)",
                      fontSize: "11.5px",
                      fontWeight: 600,
                      color: rangeSummary.inRange > 0 ? GREEN : ORANGE,
                    }}
                  >
                    <Box
                      sx={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "50%",
                        backgroundColor: rangeSummary.inRange > 0 ? GREEN : ORANGE,
                      }}
                    />
                    {rangeSummary.inRange > 0
                      ? rangeSummary.total > 1
                        ? `${rangeSummary.inRange}/${rangeSummary.total} in range`
                        : "In range"
                      : "Out of range"}
                  </Box>
                ) : null}
              </Box>

              {/* 2. Est. Yearly Earnings */}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  pb: { md: "14px" },
                  borderBottom: { md: "1px solid rgba(255, 255, 255, 0.06)" },
                }}
              >
                <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.48)", lineHeight: "16px" }}>
                  Est. Yearly Earnings
                </Typography>
                <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "5px" }}>
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "20px",
                      fontWeight: 600,
                      lineHeight: "24px",
                      letterSpacing: "-0.02em",
                      fontVariantNumeric: "tabular-nums",
                      color: liveYearly > 0 ? GREEN : "#FFFFFF",
                    }}
                  >
                    <Shimmer on={posLoading} width="4.5rem" height="1.35rem">
                      {liveYearly > 0 ? `+${formatUsd(liveYearly)}` : "$0.00"}
                    </Shimmer>
                  </Typography>
                  <Typography component="span" sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.42)", flexShrink: 0 }}>
                    / yr
                  </Typography>
                </Box>
              </Box>

              {/* 3. Share of Pool */}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.48)", lineHeight: "16px" }}>
                  Share of Pool
                </Typography>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <SharePieMini pctVal={liveShare} />
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "20px",
                      fontWeight: 600,
                      lineHeight: "24px",
                      letterSpacing: "-0.02em",
                      fontVariantNumeric: "tabular-nums",
                      color: "#FFFFFF",
                    }}
                  >
                    <Shimmer on={posLoading} width="4rem" height="1.35rem">
                      {pct(liveShare, liveShare > 0 && liveShare < 0.01 ? 4 : 2)}
                    </Shimmer>
                  </Typography>
                </Box>
              </Box>
            </Box>
          );
        })()}

        <Box
          ref={chartBoxRef}
          sx={{
            position: "relative",
            width: "100%",
            minWidth: 0,
            maxWidth: "100%",
            overflow: "hidden",
            pl: isDepositTab ? { md: "10px" } : 0,
            minHeight: isNarrow ? `${H}px` : "17.5rem",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
        {isChartLoading ? (
          <ChartLoadingWave
            width={W}
            height={H}
            label={`Loading ${tabs.find((x) => x.key === active)?.label ?? "live"} history…`}
          />
        ) : primaryCoords.length >= 2 ? (
          <Box sx={{ width: "100%", maxWidth: "100%", overflow: "hidden", position: "relative" }}>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              width="100%"
              height={H}
              style={{ width: "100%", maxWidth: "100%", height: `${H}px`, display: "block", overflow: "hidden", touchAction: "pan-y" }}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const svgX = ((e.clientX - rect.left) / rect.width) * W;
                const ratio = Math.max(0, Math.min(1, (svgX - padLeft) / plotW));
                setHoverIdx(Math.round(ratio * (primaryCoords.length - 1)));
              }}
              onTouchStart={(e) => {
                const touch = e.touches[0];
                if (!touch) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const svgX = ((touch.clientX - rect.left) / rect.width) * W;
                const ratio = Math.max(0, Math.min(1, (svgX - padLeft) / plotW));
                setHoverIdx(Math.round(ratio * (primaryCoords.length - 1)));
              }}
              onTouchMove={(e) => {
                const touch = e.touches[0];
                if (!touch) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const svgX = ((touch.clientX - rect.left) / rect.width) * W;
                const ratio = Math.max(0, Math.min(1, (svgX - padLeft) / plotW));
                setHoverIdx(Math.round(ratio * (primaryCoords.length - 1)));
              }}
              onTouchEnd={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id={`${uid}-grad-pos`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={GREEN} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
                </linearGradient>
                <linearGradient id={`${uid}-grad-neg`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ORANGE} stopOpacity="0" />
                  <stop offset="100%" stopColor={ORANGE} stopOpacity="0.22" />
                </linearGradient>
                <linearGradient id={`${uid}-grad-ash`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ASH} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={ASH} stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Subtle dashed baseline (omitted on flat lines so the solid flat stroke & area fade stay crisp) */}
              {!isFlatSeries && (
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={baselineY}
                  y2={baselineY}
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth="1"
                  strokeDasharray="3 5"
                />
              )}

              {/* Primary split-baseline series (#37AE7F above baseline, #D48655 below, neutral ash when flat at 0) */}
              {primarySegments.map((seg, i) => (
                <g key={i}>
                  <path
                    d={seg.areaPath}
                    fill={`url(#${uid}-${isFlatZero ? "grad-ash" : seg.side === "above" ? "grad-pos" : "grad-neg"})`}
                  />
                  <path
                    d={seg.linePath}
                    fill="none"
                    stroke={isFlatZero ? ASH : seg.side === "above" ? GREEN : ORANGE}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              ))}

              {hasPinnedAxis && pinnedLine && (
                <path d={pinnedLine} fill="none" stroke={PIN_BLUE} strokeWidth="1.75" strokeLinejoin="round" />
              )}

              {/* Primary right Y-axis ticks (skip any tick too close to the highlighted latest value) */}
              {primaryScale.ticks.map((tick, i) => {
                const y = yOfPrimary(tick);
                const lastY = lastPrimary
                  ? Math.max(padTop + 10, Math.min(padTop + plotH - 2, lastPrimary.y + 4))
                  : null;
                if (lastY != null && Math.abs(y + 4 - lastY) < 14) return null;
                return (
                  <text
                    key={i}
                    x={hasPinnedAxis ? padLeft + plotW + 8 : W}
                    y={y + 4}
                    textAnchor={hasPinnedAxis ? "start" : "end"}
                    fill="rgba(255,255,255,0.38)"
                    fontSize="11"
                    fontFamily="inherit"
                  >
                    {fmtAxisTick(active, tick)}
                  </text>
                );
              })}

              {/* Highlighted current value on right Y-axis */}
              {lastPrimary && (
                <text
                  x={hasPinnedAxis ? padLeft + plotW + 8 : W}
                  y={Math.max(padTop + 10, Math.min(padTop + plotH - 2, lastPrimary.y + 4))}
                  textAnchor={hasPinnedAxis ? "start" : "end"}
                  fill={latestColor}
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="inherit"
                >
                  {fmtAxisTick(active, lastPrimary.v)}
                </text>
              )}

              {hasPinnedAxis &&
                pinnedScale.ticks.map((tick, i) => {
                  const y = yOfPinned(tick);
                  return (
                    <text
                      key={i}
                      x={W}
                      y={y + 4}
                      textAnchor="end"
                      fill={PIN_BLUE}
                      fontSize="11"
                      fontWeight="500"
                      fontFamily="inherit"
                    >
                      {fmtAxisTick(pinned!, tick)}
                    </text>
                  );
                })}

              {/* Pulsating live endpoint dot */}
              {lastPrimary && !hoveredPrimary && (
                <>
                  <circle
                    cx={lastPrimary.x}
                    cy={lastPrimary.y}
                    r="4"
                    fill={latestColor}
                    stroke="#0F0F0F"
                    strokeWidth="3"
                    pointerEvents="none"
                  />
                  <circle
                    cx={lastPrimary.x}
                    cy={lastPrimary.y}
                    r="3"
                    fill={latestColor}
                    className="seidar-chart-dot-pulse"
                    pointerEvents="none"
                  />
                  {hasPinnedAxis && lastPinned && (
                    <circle cx={lastPinned.x} cy={lastPinned.y} r="3.5" fill={PIN_BLUE} stroke="#0F0F0F" strokeWidth="2" />
                  )}
                </>
              )}

              {hoveredPrimary && (
                <>
                  <line
                    x1={hoveredPrimary.x}
                    x2={hoveredPrimary.x}
                    y1={padTop}
                    y2={padTop + plotH + 8}
                    stroke="rgba(255,255,255,0.20)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle cx={hoveredPrimary.x} cy={hoveredPrimary.y} r="4.5" fill={hoveredColor} stroke="#0F0F0F" strokeWidth="2.5" />
                  {hoveredPinned && (
                    <circle cx={hoveredPinned.x} cy={hoveredPinned.y} r="4" fill={PIN_BLUE} stroke="#0F0F0F" strokeWidth="2" />
                  )}
                </>
              )}

              {/* Portals-style bottom time-axis hover tick ruler (shown only while hovering) */}
              {hoveredPrimary && (() => {
                const TICK_COUNT = 68;
                const centerY = padTop + plotH + 16;
                const hoverX = hoveredPrimary.x;
                const radius = 48;
                return Array.from({ length: TICK_COUNT }, (_, i) => {
                  const tx = padLeft + (i / (TICK_COUNT - 1)) * plotW;
                  let boost = 0;
                  const dist = Math.abs(tx - hoverX);
                  if (dist < radius) {
                    const c = Math.cos((dist / radius) * (Math.PI / 2));
                    boost = c * c;
                  }
                  const h = 5.5 + boost * 11.5;
                  const w = 1.6 + boost * 1.1;
                  const alpha = 0.16 + boost * 0.80;
                  return (
                    <rect
                      key={i}
                      x={tx - w / 2}
                      y={centerY - h / 2}
                      width={w}
                      height={h}
                      rx={w / 2}
                      fill={`rgba(255, 255, 255, ${alpha.toFixed(3)})`}
                    />
                  );
                });
              })()}

              {dateTicks.map((dt, i) => (
                <text
                  key={i}
                  x={dt.x}
                  y={H - 6}
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.42)"
                  fontSize="11"
                  fontFamily="inherit"
                >
                  {dt.label}
                </text>
              ))}
            </svg>

            {/* Portals-style floating hover tooltip card */}
            {hoveredPrimary && (
              <Box
                sx={{
                  position: "absolute",
                  top: `${Math.max(8, Math.min(58, (hoveredPrimary.y / H) * 100 - 12))}%`,
                  left:
                    hoveredPrimary.x > plotW * 0.62
                      ? undefined
                      : `${Math.min(72, Math.max(2, (hoveredPrimary.x / W) * 100 + 2))}%`,
                  right:
                    hoveredPrimary.x > plotW * 0.62
                      ? `${Math.max(10, 100 - (hoveredPrimary.x / W) * 100 + 2)}%`
                      : undefined,
                  px: "14px",
                  py: "10px",
                  borderRadius: "14px",
                  backgroundColor: "rgba(18, 18, 18, 0.94)",
                  border: "1px solid rgba(255,255,255,0.10)",
                  boxShadow: "0 10px 28px rgba(0, 0, 0, 0.55)",
                  backdropFilter: "blur(8px)",
                  pointerEvents: "none",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  fontVariantNumeric: "tabular-nums",
                  zIndex: 3,
                }}
              >
                <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2, whiteSpace: "nowrap" }}>
                  {fmtDateTime(hoveredPrimary.t)}
                </Typography>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", whiteSpace: "nowrap" }}>
                  <Typography
                    component="span"
                    sx={{
                      fontSize: "13px",
                      fontWeight: 600,
                      color: active === "deposited" && Math.abs(hoveredPrimary.v) < 0.004 ? "#FFFFFF" : hoveredColor,
                    }}
                  >
                    {active === "deposited" ? "P&L" : (tabs.find((x) => x.key === active)?.label ?? active).toUpperCase()}:{" "}
                    {fmtMetricVal(active, hoveredPrimary.v, quoteCode)}
                  </Typography>
                  {active === "deposited" && (
                    <Typography
                      component="span"
                      sx={{
                        fontSize: "12px",
                        fontWeight: 600,
                        color:
                          hoveredPrimary.v > 0.004
                            ? GREEN
                            : hoveredPrimary.v < -0.004
                              ? RED
                              : "rgba(255,255,255,0.56)",
                      }}
                    >
                      ({fmtPctMove(pnlSeries.baseUsd > 0 ? (hoveredPrimary.v / pnlSeries.baseUsd) * 100 : 0)})
                    </Typography>
                  )}
                </Box>
                {active === "deposited" && depositedUsd > 0 && pnlSeries.baseUsd > 0 && (
                  <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.62)", lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    Value: {formatUsd(Math.max(0, pnlSeries.baseUsd + hoveredPrimary.v))}
                  </Typography>
                )}
                {hoveredPinned && pinned && (
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: PIN_BLUE, lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    {pinned === "deposited" ? "P&L" : (tabs.find((x) => x.key === pinned)?.label ?? pinned).toUpperCase()}:{" "}
                    {fmtMetricVal(pinned, hoveredPinned.v, quoteCode)}
                  </Typography>
                )}
              </Box>
            )}
          </Box>
        ) : (
          <Box sx={{ textAlign: "center", py: "3.5rem", px: "1.5rem", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
            <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
              {`Not enough historical ${active} data for this pool yet.`}
            </Typography>
          </Box>
        )}
        </Box>
      </Box>

      {/* Bottom Chart Controls Bar (single row on mobile) */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "nowrap",
          gap: { xs: "6px", sm: "10px" },
          px: { xs: "12px", sm: "16px" },
          pt: "8px",
          pb: "16px",
          minWidth: 0,
        }}
      >
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: { xs: "5px", sm: "8px" },
            height: { xs: "28px", sm: "32px" },
            px: { xs: "9px", sm: "12px" },
            borderRadius: "9999px",
            backgroundColor: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.07)",
            fontSize: { xs: "11px", sm: "12.5px" },
            fontWeight: 500,
            color: "rgba(255,255,255,0.78)",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {dateRangeLabel}
          {pinned && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                pl: "6px",
                borderLeft: "1px solid rgba(255,255,255,0.12)",
                color: PIN_BLUE,
                fontWeight: 600,
              }}
            >
              + {tabs.find((x) => x.key === pinned)?.label}
            </Box>
          )}
        </Box>

        <Box
          role="radiogroup"
          aria-label="Chart timeframe"
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: { xs: "1px", sm: "2px" },
            p: { xs: "2px", sm: "3px" },
            borderRadius: "9999px",
            backgroundColor: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.07)",
            flexShrink: 0,
          }}
        >
          {TIMEFRAMES.map((tf) => {
            const on = tf === timeframe;
            return (
              <ButtonBase
                key={tf}
                onClick={() => {
                  setTimeframe(tf);
                  setHoverIdx(null);
                }}
                sx={{
                  height: { xs: "24px", sm: "26px" },
                  px: { xs: "7px", sm: "11px" },
                  borderRadius: "9999px",
                  fontSize: { xs: "11px", sm: "12px" },
                  fontWeight: on ? 600 : 500,
                  color: on ? "#FFFFFF" : "rgba(255,255,255,0.52)",
                  backgroundColor: on ? "sidebar.primary" : "transparent",
                  border: "1px solid transparent",
                  transition: "background-color 130ms ease, color 130ms ease",
                  "&:hover": {
                    color: "#FFFFFF",
                    backgroundColor: on ? "sidebar.primary" : "rgba(255,255,255,0.06)",
                  },
                }}
              >
                {tf}
              </ButtonBase>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}
