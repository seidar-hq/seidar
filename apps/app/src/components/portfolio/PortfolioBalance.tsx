"use client";

import { useId, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { Measured } from "@/components/common/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha, styled, useTheme } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import PeriodButtons, { type Period } from "@/components/common/PeriodButtons";
import { SectionHeaderLeft, SectionHeaderRow, VerticalRule } from "@/components/common/SectionCard";
import Tabs, { type TabItem } from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import ChartLoadingWave from "@/components/earn/ChartLoadingWave";
import { useChartContainerWidth } from "@/components/earn/EarnMobileChrome";
import { splitBaselineSegments } from "@/components/earn/chartSegments";
import { formatUsd } from "@/lib/format";
import type { Portfolio } from "@/portfolio/usePortfolio";
import { usePerformance, usePortfolioSeries, usePriceChanges, type Range, type SeriesPoint } from "@/portfolio/useSeries";
import Shimmer from "@/components/common/Shimmer";

type View = "all" | "assets" | "positions";

const VIEW_LABEL: Record<View, string> = { all: "All Assets + Positions", assets: "Assets", positions: "Positions" };

const TABS: TabItem[] = [
  { id: "timeline", label: "Timeline" },
  { id: "allocation", label: "Allocation" },
  { id: "performer", label: "Performer" },
];

const TIMELINE_PERIODS: Period<Range>[] = [
  { value: "1d", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
  { value: "1y", label: "1y" },
];

const PERFORMER_PERIODS: Period<Range>[] = [
  { value: "1h", label: "1h" },
  { value: "1d", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "14d", label: "14d" },
  { value: "30d", label: "30d" },
  { value: "1y", label: "1y" },
];

const RANGE_LABEL: Record<Range, string> = {
  "1h": "1h",
  "1d": "24h",
  "7d": "7d",
  "14d": "14d",
  "30d": "30d",
  "90d": "90d",
  "1y": "1y",
};

// Sits straight on the outer portfolio card (no inner card of its own).
const Panel = styled(Box)({ position: "relative", zIndex: 1, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1rem" });

const Empty = ({ text, minHeight = "24.5rem" }: { text: string; minHeight?: string }) => (
  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight, mt: "1rem" }}>
    <Typography variant="subtitle2" color="grey.200" sx={{ fontSize: { xs: "14px", sm: undefined } }}>
      {text}
    </Typography>
  </Box>
);

const compactUsd = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (a >= 0.01) return `$${v.toFixed(a >= 100 ? 0 : 2)}`;
  if (a === 0) return "$0.00";
  return `$${v.toPrecision(2)}`;
};

const valueOf = (p: { assets: number; positions: number }, view: View) =>
  view === "assets" ? p.assets : view === "positions" ? p.positions : p.assets + p.positions;

const CHART_GREEN = "#37AE7F";
const CHART_ORANGE = "#D48655";
const CHART_ASH = "#8A8F98";
const CHART_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const RANGE_SPAN_MS: Record<Range, number> = {
  "1h": 3_600_000,
  "1d": 86_400_000,
  "7d": 7 * 86_400_000,
  "14d": 14 * 86_400_000,
  "30d": 30 * 86_400_000,
  "90d": 90 * 86_400_000,
  "1y": 365 * 86_400_000,
};

function fmtChartDate(ts: number, intraday: boolean): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  if (intraday) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${CHART_MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function fmtChartDateShort(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${CHART_MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function fmtChartDateTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${CHART_MONTHS[d.getMonth()]} ${d.getDate()}, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function sampleChartPoints(pts: { t: number; v: number }[], maxCount = 96): { t: number; v: number }[] {
  if (pts.length <= maxCount) return pts;
  const out: { t: number; v: number }[] = [];
  for (let i = 0; i < maxCount; i++) {
    const idx = Math.round((i / (maxCount - 1)) * (pts.length - 1));
    out.push(pts[idx]);
  }
  return out;
}

function Timeline({
  view,
  range,
  onRangeChange,
  series,
  loading,
  dataLoading,
  headlineUsd,
}: {
  view: View;
  range: Range;
  onRangeChange: (r: Range) => void;
  series: SeriesPoint[];
  loading: boolean;
  dataLoading: boolean;
  headlineUsd: number;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Wait for both the active view's balances/positions and chart history so the chart never goes live before the headline total.
  const busy = dataLoading || (series.length === 0 && loading);
  const label = VIEW_LABEL[view];
  const intraday = range === "1d";

  const primaryPts = useMemo(() => {
    const raw = series.map((p) => ({ t: p.time, v: valueOf(p, view) })).filter((p) => Number.isFinite(p.v));
    if (raw.length >= 2) return sampleChartPoints(raw, 96);
    if (raw.length === 1) {
      const span = RANGE_SPAN_MS[range] ?? 86_400_000;
      return [
        { t: raw[0].t - span, v: raw[0].v },
        { t: raw[0].t, v: raw[0].v },
      ];
    }
    if (!busy && headlineUsd <= 0.0001) {
      const now = Date.now();
      const span = RANGE_SPAN_MS[range] ?? 86_400_000;
      return Array.from({ length: 16 }, (_, i) => ({
        t: now - span + (i / 15) * span,
        v: 0,
      }));
    }
    return [];
  }, [series, view, range, busy, headlineUsd]);

  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useChartContainerWidth(chartBoxRef);
  const W = measuredW > 0 ? Math.max(280, Math.round(measuredW)) : 820;
  const isNarrow = W < 520;
  const H = isNarrow ? 252 : 316;
  const padLeft = 0;
  const padRight = isNarrow ? 48 : 58;
  const padTop = 14;
  const padBottom = 42;
  const plotW = Math.max(120, W - padLeft - padRight);
  const plotH = H - padTop - padBottom;

  const isFlatSeries = useMemo(() => {
    if (primaryPts.length < 2) return false;
    const v0 = primaryPts[0].v;
    const eps = Math.max(Math.abs(v0) * 1e-6, 1e-6);
    return primaryPts.every((p) => Math.abs(p.v - v0) <= eps);
  }, [primaryPts]);
  const isFlatZero = isFlatSeries && Math.abs(primaryPts[0]?.v ?? 0) <= 1e-6;

  const primaryScale = useMemo(() => {
    if (!primaryPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = primaryPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    if (span <= flatEps && Math.abs(hi) <= flatEps) {
      // Centered $0.00 baseline when empty/flat zero
      return { lo: -1, hi: 1, ticks: [] as number[] };
    }
    const pad = span > flatEps ? span * 0.16 : Math.max(Math.abs(hi) * 0.05, 0.01);
    lo = Math.max(0, lo - pad);
    hi += pad;
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    return { lo, hi, ticks };
  }, [primaryPts]);

  const primaryCoords = useMemo(() => {
    const denom = Math.max(1e-9, primaryScale.hi - primaryScale.lo);
    const len = primaryPts.length;
    return primaryPts.map((p, i) => ({
      x: padLeft + (len <= 1 ? plotW : (i / (len - 1)) * plotW),
      y: padTop + (1 - Math.max(0, Math.min(1, (p.v - primaryScale.lo) / denom))) * plotH,
      ...p,
    }));
  }, [primaryPts, primaryScale, padLeft, plotW, padTop, plotH]);

  const baselineVal = primaryPts.length ? primaryPts[0].v : 0;
  const baselineY = (() => {
    const denom = Math.max(1e-9, primaryScale.hi - primaryScale.lo);
    return padTop + (1 - Math.max(0, Math.min(1, (baselineVal - primaryScale.lo) / denom))) * plotH;
  })();
  const areaAnchorY = isFlatSeries ? padTop + plotH : baselineY;
  const primarySegments = useMemo(
    () => splitBaselineSegments(primaryCoords, areaAnchorY),
    [primaryCoords, areaAnchorY],
  );

  const safeHoverIdx = hoverIdx != null && hoverIdx < primaryCoords.length ? hoverIdx : null;
  const hoveredPrimary = safeHoverIdx != null ? primaryCoords[safeHoverIdx] : null;
  const lastPrimary = primaryCoords[primaryCoords.length - 1] ?? null;
  const latestColor = isFlatZero ? CHART_ASH : lastPrimary && lastPrimary.v < baselineVal - 1e-9 ? CHART_ORANGE : CHART_GREEN;
  const hoveredColor = isFlatZero ? CHART_ASH : hoveredPrimary && hoveredPrimary.v < baselineVal - 1e-9 ? CHART_ORANGE : CHART_GREEN;

  const dateTicks = useMemo(() => {
    if (primaryCoords.length < 2) return [];
    const count = Math.min(isNarrow ? 3 : 6, primaryCoords.length);
    const out: { x: number; label: string }[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.round(((i + 0.5) / count) * (primaryCoords.length - 1));
      const c = primaryCoords[idx];
      if (c) out.push({ x: c.x, label: fmtChartDate(c.t, intraday) });
    }
    return out;
  }, [primaryCoords, intraday, isNarrow]);

  const dateRangeLabel = busy
    ? "Loading…"
    : primaryPts.length >= 2
      ? intraday
        ? `${fmtChartDate(primaryPts[0].t, true)} – ${fmtChartDate(primaryPts[primaryPts.length - 1].t, true)}`
        : `${fmtChartDateShort(primaryPts[0].t)} – ${fmtChartDateShort(primaryPts[primaryPts.length - 1].t)}`
      : "Live on-chain";

  const axisTickColor = dark ? "rgba(255,255,255,0.38)" : "rgba(15,23,42,0.45)";
  const dateTickColor = dark ? "rgba(255,255,255,0.42)" : "rgba(15,23,42,0.48)";
  const baselineStroke = dark ? "rgba(255,255,255,0.16)" : "rgba(15,23,42,0.16)";
  const crosshairStroke = dark ? "rgba(255,255,255,0.20)" : "rgba(15,23,42,0.22)";
  const dotStroke = dark ? "#090909" : theme.palette.surfaceBg.section;

  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      <Box
        ref={chartBoxRef}
        sx={{
          position: "relative",
          width: "100%",
          minWidth: 0,
          maxWidth: "100%",
          overflow: "hidden",
          minHeight: isNarrow ? `${H}px` : "17.5rem",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {busy ? (
          <ChartLoadingWave width={W} height={H} label="Loading portfolio history…" />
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
                  <stop offset="0%" stopColor={CHART_GREEN} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={CHART_GREEN} stopOpacity="0" />
                </linearGradient>
                <linearGradient id={`${uid}-grad-neg`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_ORANGE} stopOpacity="0" />
                  <stop offset="100%" stopColor={CHART_ORANGE} stopOpacity="0.22" />
                </linearGradient>
                <linearGradient id={`${uid}-grad-ash`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_ASH} stopOpacity="0.24" />
                  <stop offset="100%" stopColor={CHART_ASH} stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Dashed starting baseline (omitted on flat lines) */}
              {!isFlatSeries && (
                <line
                  x1={padLeft}
                  x2={padLeft + plotW}
                  y1={baselineY}
                  y2={baselineY}
                  stroke={baselineStroke}
                  strokeWidth="1"
                  strokeDasharray="3 5"
                />
              )}

              {/* Split-baseline curve & area fill */}
              {primarySegments.map((seg, i) => (
                <g key={i}>
                  <path
                    d={seg.areaPath}
                    fill={`url(#${uid}-${isFlatZero ? "grad-ash" : seg.side === "above" ? "grad-pos" : "grad-neg"})`}
                  />
                  <path
                    d={seg.linePath}
                    fill="none"
                    stroke={isFlatZero ? CHART_ASH : seg.side === "above" ? CHART_GREEN : CHART_ORANGE}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              ))}

              {/* Right Y-axis ticks */}
              {primaryScale.ticks.map((tick, i) => {
                const denom = Math.max(1e-9, primaryScale.hi - primaryScale.lo);
                const y = padTop + (1 - Math.max(0, Math.min(1, (tick - primaryScale.lo) / denom))) * plotH;
                const lastY = lastPrimary
                  ? Math.max(padTop + 10, Math.min(padTop + plotH - 2, lastPrimary.y + 4))
                  : null;
                if (lastY != null && Math.abs(y + 4 - lastY) < 14) return null;
                return (
                  <text
                    key={i}
                    x={W}
                    y={y + 4}
                    textAnchor="end"
                    fill={axisTickColor}
                    fontSize="11"
                    fontFamily="inherit"
                  >
                    {compactUsd(tick)}
                  </text>
                );
              })}

              {/* Highlighted latest value on right Y-axis */}
              {lastPrimary && (
                <text
                  x={W}
                  y={Math.max(padTop + 10, Math.min(padTop + plotH - 2, lastPrimary.y + 4))}
                  textAnchor="end"
                  fill={latestColor}
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="inherit"
                >
                  {compactUsd(lastPrimary.v)}
                </text>
              )}

              {/* Pulsating live endpoint dot */}
              {lastPrimary && !hoveredPrimary && (
                <>
                  <circle
                    cx={lastPrimary.x}
                    cy={lastPrimary.y}
                    r="4"
                    fill={latestColor}
                    stroke={dotStroke}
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
                </>
              )}

              {/* Hover crosshair & active dot */}
              {hoveredPrimary && (
                <>
                  <line
                    x1={hoveredPrimary.x}
                    x2={hoveredPrimary.x}
                    y1={padTop}
                    y2={padTop + plotH + 8}
                    stroke={crosshairStroke}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={hoveredPrimary.x}
                    cy={hoveredPrimary.y}
                    r="4.5"
                    fill={hoveredColor}
                    stroke={dotStroke}
                    strokeWidth="2.5"
                  />
                </>
              )}

              {/* Bottom 68-tick magnifying hover ruler (only shown while hovering) */}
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
                  const op = 0.16 + boost * 0.8;
                  return (
                    <rect
                      key={i}
                      x={tx - w / 2}
                      y={centerY - h / 2}
                      width={w}
                      height={h}
                      rx={w / 2}
                      fill={dark ? `rgba(255, 255, 255, ${op.toFixed(3)})` : `rgba(15, 23, 42, ${op.toFixed(3)})`}
                    />
                  );
                });
              })()}

              {/* Bottom date ticks */}
              {dateTicks.map((dt, i) => (
                <text
                  key={i}
                  x={dt.x}
                  y={H - 6}
                  textAnchor="middle"
                  fill={dateTickColor}
                  fontSize="11"
                  fontFamily="inherit"
                >
                  {dt.label}
                </text>
              ))}
            </svg>

            {/* Floating glass hover tooltip matching VaultChartCard */}
            {hoveredPrimary && (() => {
              const delta = hoveredPrimary.v - baselineVal;
              const deltaPct = baselineVal > 0 ? (delta / baselineVal) * 100 : 0;
              return (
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
                    backgroundColor: dark ? "rgba(18, 18, 18, 0.94)" : "rgba(255, 255, 255, 0.96)",
                    border: dark ? "1px solid rgba(255,255,255,0.10)" : "1px solid rgba(15,23,42,0.10)",
                    boxShadow: "0 10px 28px rgba(0, 0, 0, 0.45)",
                    backdropFilter: "blur(8px)",
                    pointerEvents: "none",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontVariantNumeric: "tabular-nums",
                    zIndex: 3,
                  }}
                >
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "common.black", lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    {fmtChartDateTime(hoveredPrimary.t)}
                  </Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: isFlatZero ? "common.black" : hoveredColor, lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    {label}: {formatUsd(hoveredPrimary.v)}
                  </Typography>
                  {baselineVal > 0 && Math.abs(delta) >= 0.005 && (
                    <Typography sx={{ fontSize: "12px", fontWeight: 500, color: delta >= 0 ? CHART_GREEN : CHART_ORANGE, lineHeight: 1.2, whiteSpace: "nowrap" }}>
                      {delta >= 0 ? "+" : "−"}
                      {formatUsd(Math.abs(delta))} ({delta >= 0 ? "+" : "−"}
                      {Math.abs(deltaPct).toFixed(2)}%)
                    </Typography>
                  )}
                </Box>
              );
            })()}
          </Box>
        ) : (
          <Empty text="No price history available for these assets yet." minHeight="17.5rem" />
        )}

        {!dataLoading && loading && series.length > 0 && (
          <Box sx={{ position: "absolute", top: "0.5rem", right: "0.5rem" }}>
            <CircularProgress size={16} />
          </Box>
        )}
      </Box>

      {/* Bottom Controls Bar matching VaultChartCard: date range pill + timeframe pill switcher (single row on mobile) */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "nowrap",
          gap: { xs: "6px", sm: "10px" },
          pt: "8px",
          minWidth: 0,
        }}
      >
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            height: { xs: "28px", sm: "32px" },
            px: { xs: "9px", sm: "12px" },
            borderRadius: "9999px",
            backgroundColor: dark ? "rgba(255,255,255,0.03)" : "rgba(15,23,42,0.04)",
            border: dark ? "1px solid rgba(255,255,255,0.07)" : "1px solid rgba(15,23,42,0.08)",
            fontSize: { xs: "11px", sm: "12.5px" },
            fontWeight: 500,
            color: dark ? "rgba(255,255,255,0.78)" : "rgba(15,23,42,0.72)",
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {dateRangeLabel}
          </Box>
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
            backgroundColor: dark ? "rgba(255,255,255,0.03)" : "rgba(15,23,42,0.04)",
            border: dark ? "1px solid rgba(255,255,255,0.07)" : "1px solid rgba(15,23,42,0.08)",
            flexShrink: 0,
          }}
        >
          {TIMELINE_PERIODS.map((p) => {
            const on = p.value === range;
            return (
              <ButtonBase
                key={p.value}
                onClick={() => {
                  onRangeChange(p.value);
                  setHoverIdx(null);
                }}
                sx={{
                  height: { xs: "24px", sm: "26px" },
                  px: { xs: "7px", sm: "11px" },
                  borderRadius: "9999px",
                  fontSize: { xs: "11px", sm: "12px" },
                  fontWeight: on ? 600 : 500,
                  whiteSpace: "nowrap",
                  color: on ? "#FFFFFF" : dark ? "rgba(255,255,255,0.52)" : "rgba(15,23,42,0.56)",
                  backgroundColor: on ? "sidebar.primary" : "transparent",
                  transition: "background-color 140ms ease, color 140ms ease",
                  "&:hover": {
                    color: on ? "#FFFFFF" : "common.black",
                  },
                }}
              >
                {p.label}
              </ButtonBase>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}

type Slice = { key: string; name: string; code: string; issuer: string | null; usd: number; pct: number; others?: Slice[] };

/** Stand-in slices drawn while the allocation first loads, so its skeleton has the real layout. */
const SAMPLE_SLICES: Slice[] = [40, 25, 15, 12, 8].map((pct, i) => ({ key: `sample-${i}`, name: "Sample", code: "SAMPLE", issuer: null, usd: pct * 100, pct }));

function Allocation({ portfolio, view, dataLoading }: { portfolio: Portfolio; view: View; dataLoading: boolean }) {
  const theme = useTheme();
  const colors = view === "positions" ? theme.palette.chart.yieldPie : theme.palette.chart.pie;

  const slices = useMemo<Slice[]>(() => {
    const rows: Omit<Slice, "pct">[] = [];
    if (view !== "positions")
      for (const t of portfolio.assets)
        if (t.usd > 0) rows.push({ key: `a:${t.code}:${t.issuer}`, name: t.code, code: t.code, issuer: t.issuer, usd: t.usd });
    if (view !== "assets") {
      for (const r of portfolio.supplied)
        rows.push({
          key: `s:${r.wallet}:${r.pool}:${r.code}`,
          name: r.kind === "lp" ? `${r.code} LP` : `${r.code} · ${r.label}`,
          code: r.kind === "lp" ? (r.legs?.[0]?.code ?? r.code) : r.code,
          issuer: r.kind === "lp" ? (r.legs?.[0]?.issuer ?? null) : r.issuer,
          usd: r.usd,
        });
      for (const v of portfolio.vaults)
        rows.push({
          key: `v:${v.wallet}:${v.vault}`,
          name: v.name,
          code: v.underlying[0]?.code ?? "V",
          issuer: v.underlying[0]?.issuer ?? null,
          usd: v.usd,
        });
    }
    const total = rows.reduce((s, r) => s + r.usd, 0);
    if (total <= 0) return [];
    const all = rows.map((r) => ({ ...r, pct: (r.usd / total) * 100 })).sort((a, b) => b.usd - a.usd);
    const big = all.filter((r) => r.pct >= 1);
    const small = all.filter((r) => r.pct < 1);
    if (small.length)
      big.push({
        key: "other",
        name: "Other",
        code: "…",
        issuer: null,
        usd: small.reduce((s, r) => s + r.usd, 0),
        pct: small.reduce((s, r) => s + r.pct, 0),
        others: small,
      });
    return big;
  }, [portfolio.assets, portfolio.supplied, portfolio.vaults, view]);

  // Keep the placeholder active until the view's assets/positions have finished loading.
  const first = dataLoading;
  if (!first && slices.length === 0)
    return <Empty text={view === "positions" ? "No open positions in this portfolio." : "No assets available in your wallet."} minHeight="19.85rem" />;
  const shown = first ? SAMPLE_SLICES : slices;

  return (
    <Measured loading={first} id={`portfolio-allocation-${view}`}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "2rem",
          mt: "1rem",
          minHeight: "19.85rem",
          [theme.breakpoints.down("md")]: { flexDirection: "column" },
        }}
      >
        <Box skullet-block="" sx={{ width: "15rem", minWidth: "15rem", height: "15rem", borderRadius: "50%" }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={shown}
                dataKey="usd"
                nameKey="name"
                innerRadius="48%"
                outerRadius="96%"
                paddingAngle={0.5}
                cornerRadius={4}
                stroke="none"
                isAnimationActive={false}
              >
                {shown.map((s, i) => (
                  <Cell key={s.key} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <ChartTooltip
                content={({ active, payload }) => {
                  const s = active ? (payload?.[0]?.payload as Slice | undefined) : undefined;
                  if (!s) return null;
                  return (
                    <Box sx={{ p: "0.75rem", borderRadius: "0.75rem", backgroundColor: "surfaceBg.main", minWidth: "12rem" }}>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
                        <Typography variant="subtitle1" color="common.black">
                          {s.name}
                        </Typography>
                        <Typography variant="subtitle1" color="primary.main">
                          {s.pct.toFixed(2)}%
                        </Typography>
                      </Box>
                      {s.others?.map((o) => (
                        <Box key={o.key} sx={{ display: "flex", justifyContent: "space-between", gap: "1rem", mt: "0.25rem" }}>
                          <Typography variant="caption" color="grey.200">
                            {o.name}
                          </Typography>
                          <Typography variant="caption" color="primary.main">
                            {o.pct.toFixed(2)}%
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        </Box>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            maxHeight: "19rem",
            overflowY: "auto",
            display: "grid",
            gridTemplateColumns: { xs: "1fr", lg: "1fr 1fr" },
            columnGap: "2.5rem",
            width: "100%",
          }}
        >
          {shown.map((s, i) => (
            <Box key={s.key}>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
                  <Box sx={{ width: "0.5rem", height: "0.5rem", borderRadius: "50%", flexShrink: 0, backgroundColor: colors[i % colors.length] }} />
                  {s.key !== "other" && <TokenLogo code={s.code} issuer={s.issuer} size="2.25rem" />}
                  <Typography variant="body3" color="common.black" noWrap sx={{ fontSize: { xs: "14.5px", sm: undefined }, lineHeight: { xs: "20px", sm: undefined } }}>
                    {s.name}
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                  <Typography variant="body1" sx={{ fontWeight: 500, color: "primary.main", fontSize: { xs: "14px", sm: undefined }, lineHeight: { xs: "19px", sm: undefined } }}>
                    {s.pct.toFixed(2)}%
                  </Typography>
                  <Typography variant="caption" color="grey.200" sx={{ fontSize: { xs: "12.5px", sm: undefined }, lineHeight: { xs: "17px", sm: undefined } }}>
                    {formatUsd(s.usd)}
                  </Typography>
                </Box>
              </Box>
              <Divider sx={{ opacity: 0.5, my: "0.75rem" }} />
            </Box>
          ))}
        </Box>
      </Box>
    </Measured>
  );
}

const Rule = ({ flip }: { flip?: boolean }) => {
  const theme = useTheme();
  return (
    <Box
      sx={{
        flex: 1,
        height: "0.0625rem",
        background: `linear-gradient(${flip ? "90deg" : "270deg"}, ${theme.palette.overlay.white20}, transparent)`,
      }}
    />
  );
};

type Mover = { key: string; code: string; issuer: string | null; usd: number; change: number; usdChange: number; label: string };

/** Stand-in movers drawn while performance first loads. */
const SAMPLE_MOVERS: Mover[] = [5, 4, 3, 2, 1].map((v, i) => ({ key: `sample-${i}`, code: "SAMPLE", issuer: null, usd: v * 100, change: v, usdChange: v * 10, label: "+$00.00" }));

function MoverChart({ rows, good }: { rows: Mover[]; good: boolean }) {
  const theme = useTheme();
  const color = good ? theme.palette.green.main : theme.palette.error.main;
  const max = Math.max(...rows.map((r) => Math.abs(r.usdChange)), 0) * 1.05;
  const data = rows.map((r) => ({ ...r, bar: Math.abs(r.usdChange) }));
  return (
    <ResponsiveContainer width="100%" height={rows.length * 40 + 20}>
      <BarChart data={data} layout="vertical" margin={{ top: 10, right: 80, bottom: 10, left: 0 }}>
        <XAxis type="number" domain={[0, max || 1]} hide />
        <YAxis
          type="category"
          dataKey="key"
          width={110}
          axisLine={{ stroke: theme.palette.border.main600 }}
          tickLine={false}
          tick={({ x, y, payload }: { x: number; y: number; payload: { value: string } }) => {
            const r = rows.find((m) => m.key === payload.value);
            if (!r) return <g />;
            return (
              <g transform={`translate(${x},${y})`}>
                <foreignObject x={-106} y={-16} width={102} height={32}>
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.5rem", height: "100%", pr: "0.25rem" }}>
                    <Typography variant="body3" color="common.black" noWrap>
                      {r.code}
                    </Typography>
                    <TokenLogo code={r.code} issuer={r.issuer} size="2rem" />
                  </Box>
                </foreignObject>
              </g>
            );
          }}
        />
        <ChartTooltip
          cursor={{ fill: alpha(theme.palette.common.white, 0.05) }}
          content={({ active, payload }) => {
            const r = active ? (payload?.[0]?.payload as Mover | undefined) : undefined;
            if (!r) return null;
            return (
              <Box sx={{ p: "0.5rem", borderRadius: "0.5rem", backgroundColor: "surfaceBg.main", minWidth: "8.75rem" }}>
                <Typography variant="subtitle2">{r.code}</Typography>
                <Typography variant="subtitle4" color={r.change >= 0 ? "success.main" : "error.main"}>
                  {r.change >= 0 ? "+" : ""}
                  {r.change.toFixed(2)}%
                </Typography>
              </Box>
            );
          }}
        />
        <Bar dataKey="bar" barSize={16} minPointSize={1} isAnimationActive={false}>
          {data.map((r, i) => (
            <Cell key={r.key} fill={alpha(color, Math.max(0.1, 1 - i * 0.25))} />
          ))}
          <LabelList dataKey="label" position="right" style={{ fill: theme.palette.grey[200], fontSize: "0.875rem", fontWeight: 500 }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function Performer({ portfolio, range, onRangeChange, dataLoading }: { portfolio: Portfolio; range: Range; onRangeChange: (r: Range) => void; dataLoading: boolean }) {
  const { changes, loading } = usePriceChanges(portfolio.exposures, range);

  const { best, worst } = useMemo(() => {
    const movers: Mover[] = [];
    for (const e of portfolio.exposures) {
      const usd = (e.assets + e.positions) * e.price;
      const c = changes[e.key];
      if (c == null || c === 0 || usd <= 0) continue;
      const usdChange = (usd * c) / 100;
      movers.push({
        key: e.key,
        code: e.code,
        issuer: e.issuer,
        usd,
        change: c,
        usdChange,
        label: `${usdChange >= 0 ? "+" : "-"}${formatUsd(Math.abs(usdChange))}`,
      });
    }
    return {
      best: movers.filter((m) => m.change > 0).sort((a, b) => b.usdChange - a.usdChange).slice(0, 5),
      worst: movers.filter((m) => m.change < 0).sort((a, b) => a.usdChange - b.usdChange).slice(0, 5),
    };
  }, [portfolio.exposures, changes]);

  // First load: both columns drawn from stand-in movers for skullet to measure.
  const first = dataLoading || (loading && !best.length && !worst.length);

  const column = (title: string, rows: Mover[], good: boolean) => (
    <Box sx={{ pb: "1.25rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", mb: "1rem" }}>
        <Rule />
        <Typography variant="subtitle5" sx={{ color: "common.black", textTransform: "uppercase", whiteSpace: "nowrap", fontSize: { xs: "12px", sm: undefined } }}>
          {title}
        </Typography>
        <Rule flip />
      </Box>
      {rows.length === 0 ? (
        <Empty text={`No ${good ? "best" : "worst"} performers available`} minHeight="13.75rem" />
      ) : (
        <MoverChart rows={rows} good={good} />
      )}
    </Box>
  );

  return (
    <Box sx={{ pt: "1rem" }}>
      <Measured loading={first} id="portfolio-performers">
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: "1.5rem", minHeight: "16.75rem" }}>
          {column("Best Performer", first ? SAMPLE_MOVERS : best, true)}
          {column("Worst Performer", first ? SAMPLE_MOVERS : worst, false)}
        </Box>
      </Measured>
      <Box sx={{ mt: "0.5rem", overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
        <PeriodButtons periods={PERFORMER_PERIODS} value={range} onChange={onRangeChange} noTopMargin />
      </Box>
    </Box>
  );
}

/** Portfolio Balance card: timeline, allocation and best/worst performers for the selected portfolio. */
export default function PortfolioBalance({ portfolio }: { portfolio: Portfolio }) {
  const theme = useTheme();
  const [tab, setTab] = useState("timeline");
  const [view, setView] = useState<View>("all");
  const [timelineRange, setTimelineRange] = useState<Range>("1d");
  const [performerRange, setPerformerRange] = useState<Range>("1d");
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const activeRange = tab === "performer" ? performerRange : timelineRange;
  const { series: timelineSeries, loading: seriesLoading } = usePortfolioSeries(
    portfolio.exposures,
    timelineRange,
    portfolio.totals,
  );
  const fallbackPerf = usePerformance(portfolio.exposures, activeRange, tab === "performer" ? "all" : view);
  const perf = useMemo(() => {
    if (tab !== "performer" && timelineSeries.length >= 2) {
      const base = valueOf(timelineSeries[0], view);
      const end = valueOf(timelineSeries[timelineSeries.length - 1], view);
      const delta = end - base;
      const pct = base > 0 ? (delta / base) * 100 : 0;
      return { base, delta, pct, loading: false };
    }
    return fallbackPerf;
  }, [tab, timelineSeries, view, fallbackPerf]);
  const activeView: View = tab === "performer" ? "all" : view;
  const dataLoading = activeView === "positions" ? portfolio.positionsLoading : portfolio.assetsLoading;
  const headlineUsd =
    activeView === "assets"
      ? portfolio.totals.assetsUsd
      : activeView === "positions"
        ? portfolio.totals.positionsUsd
        : portfolio.totals.totalUsd;

  return (
    <Panel>
      <SectionHeaderRow sx={{ alignItems: "flex-start" }}>
        <SectionHeaderLeft sx={{ alignItems: "flex-start" }}>
          {/* Net worth and its move over the active period, in place of a title. */}
          <Box>
            <Typography
              component="div"
              sx={{
                fontSize: { xs: "24px", sm: "1.75rem" },
                fontWeight: 700,
                color: "common.black",
                lineHeight: { xs: "28px", sm: 1.15 },
                letterSpacing: "-0.02em",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Shimmer on={dataLoading} width="10rem" height="2rem">
                {formatUsd(headlineUsd)}
              </Shimmer>
            </Typography>
            {!dataLoading && !perf.loading && perf.base > 0 && (
              <Typography sx={{ mt: { xs: "4px", sm: "0.125rem" }, fontSize: { xs: "13.5px", sm: "0.875rem" }, lineHeight: { xs: "18px", sm: 1.4 }, whiteSpace: "nowrap" }}>
                <Box component="span" sx={{ color: perf.delta >= 0 ? "green.main" : "error.main", fontWeight: { xs: 500, sm: 400 } }}>
                  {perf.delta >= 0 ? "+" : "−"}
                  {formatUsd(Math.abs(perf.delta))} ({perf.pct >= 0 ? "+" : "−"}
                  {Math.abs(perf.pct).toFixed(2)}%)
                </Box>
                <Box component="span" sx={{ color: "grey.200", ml: "0.5rem" }}>
                  {RANGE_LABEL[activeRange]}
                </Box>
              </Typography>
            )}
          </Box>
          {tab !== "performer" && (
            <>
              <VerticalRule sx={{ mt: "0.25rem" }} />
              <Tooltip
                arrow
                placement="top"
                title="Assets are tokens in your wallets. Positions are funds deployed in protocols: lending supply, pool liquidity and vaults, minus borrowing."
              >
                <Button
                  onClick={(e) => setAnchor(e.currentTarget)}
                  sx={{ gap: { xs: "4px", sm: "0.5rem" }, p: 0, minWidth: 0, height: { xs: "28px", sm: "2rem" }, textTransform: "none", "&:hover": { backgroundColor: "transparent" } }}
                >
                  <Typography variant="body1" sx={{ color: "primary.main", whiteSpace: "nowrap", fontSize: { xs: "14px", sm: "0.875rem" }, fontWeight: 500 }}>
                    {VIEW_LABEL[view]}
                  </Typography>
                  <KeyboardArrowDown sx={{ fontSize: { xs: "18px", sm: "1.25rem" }, color: "primary.main" }} />
                </Button>
              </Tooltip>
              <Menu
                anchorEl={anchor}
                open={!!anchor}
                onClose={() => setAnchor(null)}
                slotProps={{
                  paper: {
                    elevation: 0,
                    sx: {
                      mt: "0.5rem",
                      width: "16rem",
                      p: "0.5rem",
                      backgroundColor: theme.palette.overlay.white08,
                      backgroundImage: "none",
                      border: `0.0625rem solid ${theme.palette.overlay.white08}`,
                      borderRadius: "1.25rem",
                      backdropFilter: "blur(2.6875rem)",
                      boxShadow: `0 0 1.25rem ${theme.palette.shadow.heavy}`,
                    },
                  },
                  list: { sx: { p: 0, display: "flex", flexDirection: "column", gap: "0.5rem" } },
                }}
              >
                {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
                  <MenuItem
                    key={v}
                    selected={view === v}
                    onClick={() => {
                      setView(v);
                      setAnchor(null);
                    }}
                    sx={{
                      display: "flex",
                      justifyContent: "space-between",
                      height: "3rem",
                      borderRadius: "0.5rem",
                      px: "0.75rem",
                      "&.Mui-selected, &.Mui-selected:hover": { backgroundColor: "grey.800" },
                    }}
                  >
                    <Typography variant="subtitle1" sx={{ color: "sidebar.heading" }}>
                      {VIEW_LABEL[v]}
                    </Typography>
                    {view === v ? (
                      <CheckCircleRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
                    ) : (
                      <Box sx={{ width: "1rem", height: "1rem", borderRadius: "50%", border: `0.0625rem solid ${theme.palette.overlay.white20}` }} />
                    )}
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}
        </SectionHeaderLeft>
        <Box
          sx={(t) => ({
            [t.breakpoints.down("sm")]: {
              "& .MuiTypography-body1": {
                fontSize: "13.5px",
                lineHeight: "18px",
                fontWeight: 500,
              },
            },
          })}
        >
          <Tabs tabs={TABS} activeTab={tab} setActiveTab={setTab} isPathProvided={false} />
        </Box>
      </SectionHeaderRow>
      {tab === "timeline" && (
        <Timeline
          view={view}
          range={timelineRange}
          onRangeChange={setTimelineRange}
          series={timelineSeries}
          loading={seriesLoading || (view === "all" && portfolio.positionsLoading)}
          dataLoading={dataLoading}
          headlineUsd={headlineUsd}
        />
      )}
      {tab === "allocation" && <Allocation portfolio={portfolio} view={view} dataLoading={dataLoading} />}
      {tab === "performer" && <Performer portfolio={portfolio} range={performerRange} onRangeChange={setPerformerRange} dataLoading={dataLoading} />}
    </Panel>
  );
}
