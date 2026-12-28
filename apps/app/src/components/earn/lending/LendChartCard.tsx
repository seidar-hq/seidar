"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import ChartLoadingWave from "../ChartLoadingWave";
import { ScrollFadeStrip, useChartContainerWidth } from "../EarnMobileChrome";
import { splitBaselineSegments } from "../chartSegments";
import type { LeveragePoint, RateCurvePoint } from "./lendRateMath";

export type ChartPoint = { t: number; v: number };
type Timeframe = "1D" | "7D" | "1M" | "3M" | "ALL";

export type LendRailStat = {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "green" | "red" | "amber" | "default";
};

export type LendChartTabSpec = {
  key: string;
  label: string;
  kind: "time" | "position" | "rate_curve" | "leverage_curve";
  value: ReactNode;
  delta: ReactNode;
  formatVal: (v: number) => string;
  formatAxis: (v: number, step?: number) => string;
  points?: ChartPoint[];
  zeroBaseline?: boolean;
  /** Split-rail metrics shown on the left of Tab 0 ("My Supply" / "My Loan" / "My Position"). */
  railStats?: LendRailStat[];
  /** Optional custom structured view rendered in place of the SVG chart (e.g. Borrow "My Loan" breakdown). */
  customContent?: ReactNode;
  /** Optional horizontal liquidation price overlay on C/D Price charts. */
  liqLine?: {
    current: number | null;
    preview: number | null;
    label: string;
  };
  /** Live 3-slope interest rate curve data. */
  rateCurve?: {
    points: RateCurvePoint[];
    currentUtilPct: number;
    previewUtilPct: number | null;
    kinkPct: number;
    modelLabel: string;
  };
  /** Live leverage payoff curve data. */
  leverageCurve?: {
    points: LeveragePoint[];
    currentL: number;
    maxL: number;
    modelLabel: string;
    onSelectLeverage?: (L: number) => void;
  };
};

const GREEN = "#37AE7F";
const RED = "#E85B5B";
const ORANGE = "#D48655";
const ASH = "#8A8F98";
const PIN_BLUE = "#75A5FF";
const LABEL_COLOR = "rgba(255, 255, 255, 0.6)";
const INACTIVE_NUM = LABEL_COLOR;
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

function filterByTimeframe(pts: ChartPoint[], tf: Timeframe): ChartPoint[] {
  if (pts.length <= 2) return pts;
  const days = TF_DAYS[tf];
  if (days == null) return pts;
  const latest = pts[pts.length - 1].t;
  const cutoff = latest - days * 86_400_000;
  const sliced = pts.filter((p) => p.t >= cutoff);
  return sliced.length >= 2 ? sliced : pts;
}

function sampleSeries<T>(pts: T[], maxCount = 96): T[] {
  if (pts.length <= maxCount) return pts;
  const out: T[] = [];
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

export function LendDeltaRow({
  value,
  suffix = "%",
  note,
  decimals = 2,
}: {
  value?: number | null;
  suffix?: string;
  note?: string;
  decimals?: number;
}) {
  if (value == null || !Number.isFinite(value)) {
    return (
      <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)", lineHeight: "18px" }}>
        {note ?? "—"}
      </Typography>
    );
  }
  const isUp = value > 0.0005;
  const isDown = value < -0.0005;
  const color = isDown ? RED : isUp ? GREEN : GREEN;
  const Icon = isDown ? SouthEastRoundedIcon : NorthEastRoundedIcon;
  const mag = Math.abs(value);
  const formatted = mag >= 100 ? mag.toFixed(0) : mag.toFixed(decimals);
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", minWidth: 0, flexWrap: "nowrap" }}>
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
        <Typography component="span" noWrap sx={{ fontSize: "12.5px", fontWeight: 600, color: "rgba(255,255,255,0.42)", lineHeight: "18px" }}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

export default function LendChartCard({
  tabs,
  defaultTabKey,
  loading = false,
  resetKey,
}: {
  tabs: LendChartTabSpec[];
  defaultTabKey: string;
  loading?: boolean;
  /** Resets active tab to defaultTabKey when the market/mode identity changes. */
  resetKey: string;
}) {
  const uid = useId().replace(/:/g, "");
  const [activeKey, setActiveKey] = useState(defaultTabKey);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [userPickedTab, setUserPickedTab] = useState(false);

  useEffect(() => {
    setActiveKey(defaultTabKey);
    setPinnedKey(null);
    setHoverIdx(null);
    setUserPickedTab(false);
  }, [resetKey, defaultTabKey]);

  // If data loads after initial mount and user hasn't manually clicked a tab, follow defaultTabKey.
  useEffect(() => {
    if (!userPickedTab) setActiveKey(defaultTabKey);
  }, [defaultTabKey, userPickedTab]);

  const activeTab = tabs.find((t) => t.key === activeKey) ?? tabs[0];
  const pinnedTab = pinnedKey ? tabs.find((t) => t.key === pinnedKey) ?? null : null;
  const activeIdx = tabs.findIndex((t) => t.key === activeTab?.key);

  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useChartContainerWidth(chartBoxRef);
  const isAnalytical = activeTab?.kind === "rate_curve" || activeTab?.kind === "leverage_curve";
  const isPositionTab = activeTab?.kind === "position";
  const W = measuredW > 0 ? Math.max(280, Math.round(measuredW)) : (isPositionTab ? 684 : 820);
  const isNarrow = W < 520;
  const H = isNarrow ? 252 : (isPositionTab ? 284 : 316);

  // ---- Time-series series ----
  const primaryPts = useMemo(() => {
    if (!activeTab || isAnalytical) return [];
    const raw = activeTab.points ?? [];
    if (isPositionTab && raw.length < 2) {
      const days = TF_DAYS[timeframe] ?? 90;
      const now = Date.now();
      const start = now - days * 86_400_000;
      return Array.from({ length: 28 }, (_, i) => ({
        t: start + Math.round((i / 27) * (now - start)),
        v: 0,
      }));
    }
    return sampleSeries(filterByTimeframe(raw, timeframe), 96);
  }, [activeTab, isAnalytical, isPositionTab, timeframe]);

  const pinnedPts = useMemo(() => {
    if (!pinnedTab || isAnalytical || pinnedTab.kind === "rate_curve" || pinnedTab.kind === "leverage_curve") return [];
    const raw = pinnedTab.points ?? [];
    if (raw.length < 2 || primaryPts.length < 2) return [];
    const filtered = filterByTimeframe(raw, timeframe);
    return primaryPts
      .map((p) => {
        const v = valueAtTime(filtered, p.t);
        return v == null ? null : { t: p.t, v };
      })
      .filter((x): x is ChartPoint => x != null);
  }, [pinnedTab, isAnalytical, timeframe, primaryPts]);

  const hasPinnedAxis = !isAnalytical && pinnedTab != null && pinnedPts.length >= 2;
  const padLeft = isAnalytical ? 10 : 0;
  const padRight = hasPinnedAxis ? (isNarrow ? 96 : 112) : (isNarrow ? 50 : 58);
  const padTop = 16;
  const padBottom = 42;
  const plotW = Math.max(120, W - padLeft - padRight);
  const plotH = H - padTop - padBottom;

  // ---- Scales & Coordinates for Time-Series ----
  const liqLine = activeTab?.liqLine;
  const timeScale = useMemo(() => {
    if (!primaryPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = primaryPts.map((p) => p.v);
    if (liqLine?.current != null && Number.isFinite(liqLine.current) && liqLine.current > 0) vals.push(liqLine.current);
    if (liqLine?.preview != null && Number.isFinite(liqLine.preview) && liqLine.preview > 0) vals.push(liqLine.preview);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (activeTab?.zeroBaseline) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    if (span <= flatEps && Math.abs(hi) <= flatEps) {
      if (isPositionTab || activeTab?.zeroBaseline) {
        return { lo: -1, hi: 1, ticks: [1, 0.5, 0, -0.5, -1] };
      }
      return { lo: 0, hi: 1, ticks: [1, 0.75, 0.5, 0.25, 0] };
    }
    const pad = span > flatEps ? span * 0.16 : Math.abs(hi) * 0.15;
    lo -= pad;
    hi += pad;
    if (!activeTab?.zeroBaseline) lo = Math.max(0, lo);
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    return { lo, hi, ticks };
  }, [primaryPts, activeTab?.zeroBaseline, isPositionTab, liqLine]);

  const pinnedScale = useMemo(() => {
    if (!pinnedPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = pinnedPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    if (span <= flatEps && Math.abs(hi) <= flatEps) {
      if (pinnedTab?.zeroBaseline) {
        return { lo: -1, hi: 1, ticks: [1, 0.5, 0, -0.5, -1] };
      }
      return { lo: 0, hi: 1, ticks: [1, 0.75, 0.5, 0.25, 0] };
    }
    const pad = span > flatEps ? span * 0.14 : Math.abs(hi) * 0.15;
    lo -= pad;
    hi += pad;
    if (!pinnedTab?.zeroBaseline) lo = Math.max(0, lo);
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    return { lo, hi, ticks };
  }, [pinnedPts, pinnedTab?.zeroBaseline]);

  const xOfIdx = (i: number, len: number) => padLeft + (len <= 1 ? plotW : (i / (len - 1)) * plotW);
  const yOfTime = (v: number) => {
    const denom = Math.max(1e-9, timeScale.hi - timeScale.lo);
    return padTop + (1 - Math.max(0, Math.min(1, (v - timeScale.lo) / denom))) * plotH;
  };
  const yOfPinned = (v: number) => {
    const denom = Math.max(1e-9, pinnedScale.hi - pinnedScale.lo);
    return padTop + (1 - Math.max(0, Math.min(1, (v - pinnedScale.lo) / denom))) * plotH;
  };

  const primaryCoords = primaryPts.map((p, i) => ({ x: xOfIdx(i, primaryPts.length), y: yOfTime(p.v), ...p }));
  const pinnedCoords = pinnedPts.map((p, i) => ({ x: xOfIdx(i, pinnedPts.length), y: yOfPinned(p.v), ...p }));

  const isFlatSeries = useMemo(() => {
    if (primaryPts.length < 2) return false;
    const v0 = primaryPts[0].v;
    const eps = Math.max(Math.abs(v0) * 1e-6, 1e-6);
    return primaryPts.every((p) => Math.abs(p.v - v0) <= eps);
  }, [primaryPts]);
  const isFlatZero = isFlatSeries && Math.abs(primaryPts[0]?.v ?? 0) <= 1e-6;

  const baselineVal = activeTab?.zeroBaseline ? 0 : primaryPts.length ? primaryPts[0].v : 0;
  const baselineY = yOfTime(baselineVal);
  const areaAnchorY = isFlatSeries ? padTop + plotH : baselineY;
  const primarySegments = useMemo(() => splitBaselineSegments(primaryCoords, areaAnchorY), [primaryCoords, areaAnchorY]);
  const pinnedLine = pinnedCoords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  // ---- Analytical Rate Curve ----
  const rc = activeTab?.kind === "rate_curve" ? activeTab.rateCurve : undefined;
  const rcGeom = useMemo(() => {
    if (!rc || rc.points.length < 2) return null;
    const maxY = Math.max(
      1,
      ...rc.points.map((p) => Math.max(p.supplyApy, p.borrowApy)),
    );
    const hi = maxY * 1.12;
    const lo = 0;
    const xOfU = (uPct: number) => padLeft + (Math.max(0, Math.min(100, uPct)) / 100) * plotW;
    const yOfApy = (apy: number) => padTop + (1 - Math.max(0, Math.min(1, (apy - lo) / (hi - lo)))) * plotH;
    const supPts = rc.points.map((p) => ({ x: xOfU(p.uPct), y: yOfApy(p.supplyApy), ...p }));
    const borPts = rc.points.map((p) => ({ x: xOfU(p.uPct), y: yOfApy(p.borrowApy), ...p }));
    const supLine = supPts.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const supArea = `${supLine} L${supPts[supPts.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${supPts[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;
    const borLine = borPts.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    const closest = (uPct: number) =>
      supPts.reduce((best, p) => (Math.abs(p.uPct - uPct) < Math.abs(best.uPct - uPct) ? p : best), supPts[0]);
    return {
      supPts,
      borPts,
      supLine,
      supArea,
      borLine,
      ticks,
      xOfU,
      yOfApy,
      curPt: closest(rc.currentUtilPct),
      prevPt: rc.previewUtilPct != null ? closest(rc.previewUtilPct) : null,
      kinkX: xOfU(rc.kinkPct),
    };
  }, [rc, padLeft, plotW, padTop, plotH]);

  // ---- Analytical Leverage Curve ----
  const lc = activeTab?.kind === "leverage_curve" ? activeTab.leverageCurve : undefined;
  const lcGeom = useMemo(() => {
    if (!lc || lc.points.length < 2) return null;
    const vals = lc.points.map((p) => p.netApy);
    let lo = Math.min(0, ...vals);
    let hi = Math.max(0, ...vals);
    const span = Math.max(1, hi - lo);
    lo -= span * 0.14;
    hi += span * 0.14;
    const minL = lc.points[0].L;
    const maxL = Math.max(minL + 0.1, lc.points[lc.points.length - 1].L);
    const xOfL = (L: number) => padLeft + ((L - minL) / (maxL - minL)) * plotW;
    const yOfApy = (v: number) => padTop + (1 - Math.max(0, Math.min(1, (v - lo) / (hi - lo)))) * plotH;
    const coords = lc.points.map((p) => ({ x: xOfL(p.L), y: yOfApy(p.netApy), ...p }));
    const zeroY = yOfApy(0);
    const segments = splitBaselineSegments(coords, zeroY);
    const ticks = Array.from({ length: 5 }, (_, i) => hi - (i / 4) * (hi - lo));
    const curPt = coords.reduce((best, p) => (Math.abs(p.L - lc.currentL) < Math.abs(best.L - lc.currentL) ? p : best), coords[0]);
    return { coords, zeroY, segments, ticks, curPt, minL, maxL };
  }, [lc, padLeft, plotW, padTop, plotH]);

  // ---- Active hover readout ----
  const hoveredTime = !isAnalytical && hoverIdx != null && primaryCoords[hoverIdx] ? primaryCoords[hoverIdx] : null;
  const hoveredPinned = !isAnalytical && hoverIdx != null && pinnedCoords[hoverIdx] ? pinnedCoords[hoverIdx] : null;
  const hoveredRc = rcGeom && hoverIdx != null && rcGeom.supPts[hoverIdx] ? rcGeom.supPts[hoverIdx] : null;
  const hoveredLc = lcGeom && hoverIdx != null && lcGeom.coords[hoverIdx] ? lcGeom.coords[hoverIdx] : null;

  const hoverLen = rcGeom ? rcGeom.supPts.length : lcGeom ? lcGeom.coords.length : primaryCoords.length;
  const hoverX = hoveredRc?.x ?? hoveredLc?.x ?? hoveredTime?.x ?? null;

  const lastTime = primaryCoords[primaryCoords.length - 1] ?? null;
  const lastPinned = pinnedCoords[pinnedCoords.length - 1] ?? null;
  const isBelowBase = (v: number) => v < baselineVal - 1e-9;
  const latestColor = isFlatZero ? ASH : lastTime && isBelowBase(lastTime.v) ? ORANGE : GREEN;
  const hoveredColor = isFlatZero ? ASH : hoveredTime && isBelowBase(hoveredTime.v) ? ORANGE : GREEN;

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

  const showEmptyTimeSeries = !loading && !isAnalytical && !isPositionTab && primaryPts.length < 2;

  const updateHoverFromClientX = (svgEl: SVGSVGElement, clientX: number) => {
    if (hoverLen < 2) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const sx = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (sx - padLeft) / plotW));
    setHoverIdx(Math.round(frac * (hoverLen - 1)));
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updateHoverFromClientX(e.currentTarget, e.clientX);
  };

  const handleTouch = (e: React.TouchEvent<SVGSVGElement>) => {
    const touch = e.touches[0];
    if (touch) updateHoverFromClientX(e.currentTarget, touch.clientX);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {/* Top 5-metric tabs bar (Portals grammar) */}
      <ScrollFadeStrip
        role="tablist"
        ariaLabel="Lending market metrics"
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
        }}
      >
        {tabs.map((t, idx) => {
          const isActive = t.key === activeTab?.key;
          const isPinned = pinnedKey === t.key;
          const canPin =
            !isActive &&
            !isAnalytical &&
            (t.kind === "time" || t.kind === "position") &&
            (t.points?.length ?? 0) >= 2;
          const showRightDivider = idx < tabs.length - 1 && !isActive && idx + 1 !== activeIdx;

          let displayValue = t.value;
          if (isActive && hoveredTime) displayValue = t.formatVal(hoveredTime.v);
          else if (isActive && hoveredRc) displayValue = `${hoveredRc.uPct.toFixed(1)}%`;
          else if (isActive && hoveredLc) displayValue = `${hoveredLc.netApy >= 0 ? "+" : ""}${hoveredLc.netApy.toFixed(2)}%`;
          else if (isPinned && hoveredPinned) displayValue = t.formatVal(hoveredPinned.v);

          return (
            <Box
              key={t.key}
              sx={{
                position: "relative",
                minWidth: 0,
                "&:hover .metric-pin-btn": { opacity: 1 },
                "&::after": showRightDivider
                  ? {
                      content: '""',
                      position: "absolute",
                      right: 0,
                      top: "50%",
                      transform: "translateY(-50%)",
                      width: "1px",
                      height: "36px",
                      backgroundColor: "rgba(255, 255, 255, 0.08)",
                      pointerEvents: "none",
                    }
                  : undefined,
              }}
            >
              <ButtonBase
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveKey(t.key);
                  setUserPickedTab(true);
                  if (pinnedKey === t.key) setPinnedKey(null);
                  setHoverIdx(null);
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
                  boxShadow: isActive ? "0 2px 8px rgba(0, 0, 0, 0.16)" : "none",
                  transition: "background-color 140ms ease, border-color 140ms ease",
                  "&:hover": !isActive ? { backgroundColor: "rgba(255, 255, 255, 0.025)" } : {},
                }}
              >
                <Typography noWrap sx={{ fontSize: "13px", fontWeight: 500, color: LABEL_COLOR, lineHeight: "18px" }}>
                  {t.label}
                </Typography>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "20px",
                    fontWeight: 600,
                    lineHeight: "24px",
                    fontVariantNumeric: "tabular-nums",
                    color: isPinned ? PIN_BLUE : isActive ? "#FFFFFF" : INACTIVE_NUM,
                    maxWidth: "100%",
                  }}
                >
                  {displayValue}
                </Typography>
                <Box sx={{ mt: "1px", maxWidth: "100%", overflow: "hidden" }}>{t.delta}</Box>
              </ButtonBase>

              {canPin && (
                <Tooltip title={isPinned ? `Unpin ${t.label}` : `Pin ${t.label} overlay`} placement="top" arrow>
                  <ButtonBase
                    type="button"
                    className="metric-pin-btn"
                    aria-pressed={isPinned}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPinnedKey((prev) => (prev === t.key ? null : t.key));
                    }}
                    sx={{
                      position: "absolute",
                      top: "8px",
                      right: "8px",
                      width: "22px",
                      height: "22px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: isPinned ? PIN_BLUE : "rgba(255,255,255,0.48)",
                      backgroundColor: "transparent",
                      opacity: isPinned ? 1 : 0,
                      transition: "opacity 120ms ease, color 120ms ease",
                      "&:hover": { opacity: 1, color: isPinned ? PIN_BLUE : "#FFFFFF", backgroundColor: "transparent" },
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

      {/* Main Plot Area (+ Split Left Rail on Tab 0) — or Custom Structured Panel */}
      {activeTab?.customContent ? (
        <Box sx={{ px: "16px", pt: "10px", pb: "16px", width: "100%", minWidth: 0 }}>
          {activeTab.customContent}
        </Box>
      ) : (
      <>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: isPositionTab && activeTab.railStats?.length ? { xs: "1fr", md: "minmax(156px, max-content) minmax(0, 1fr)" } : "1fr",
          gap: "12px",
          px: "16px",
          pt: "8px",
          alignItems: "stretch",
        }}
      >
        {isPositionTab && activeTab.railStats && activeTab.railStats.length > 0 && (
          <Box
            sx={{
              display: "flex",
              flexDirection: { xs: "row", md: "column" },
              flexWrap: { xs: "wrap", md: "nowrap" },
              justifyContent: "center",
              gap: "12px",
              pr: { md: "14px" },
              py: "8px",
              borderRight: { md: "1px solid rgba(255, 255, 255, 0.07)" },
            }}
          >
            {activeTab.railStats.map((s) => (
              <Box key={s.label} sx={{ minWidth: { xs: "120px", md: 0 } }}>
                <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.52)", lineHeight: 1.3 }}>
                  {s.label}
                </Typography>
                <Typography
                  sx={{
                    fontSize: "16px",
                    fontWeight: 600,
                    lineHeight: 1.3,
                    mt: "2px",
                    fontVariantNumeric: "tabular-nums",
                    color:
                      s.tone === "green"
                        ? GREEN
                        : s.tone === "red"
                          ? RED
                          : s.tone === "amber"
                            ? ORANGE
                            : "#FFFFFF",
                  }}
                >
                  {s.value}
                </Typography>
                {s.sub && (
                  <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.44)", lineHeight: 1.25, mt: "1px" }}>
                    {s.sub}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        )}

        {/* SVG Plot Canvas */}
        <Box ref={chartBoxRef} sx={{ position: "relative", width: "100%", minWidth: 0, minHeight: `${isNarrow ? H : isPositionTab ? 236 : 260}px` }}>
          {loading && !isAnalytical ? (
            <ChartLoadingWave width={W} height={isNarrow ? H : isPositionTab ? 236 : 260} />
          ) : showEmptyTimeSeries ? (
            <Box
              sx={{
                height: "260px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                borderRadius: "16px",
                border: "1px dashed rgba(255,255,255,0.09)",
                backgroundColor: "rgba(255,255,255,0.015)",
                px: "20px",
                textAlign: "center",
              }}
            >
              <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>
                Tracking live snapshots
              </Typography>
              <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.52)", maxWidth: "360px" }}>
                Hourly on-chain snapshots are recording for this market and will plot here automatically once 2+ hours accumulate.
              </Typography>
            </Box>
          ) : (
            <Box sx={{ position: "relative", width: "100%" }}>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                width="100%"
                height={H}
                style={{ width: "100%", height: `${H}px`, display: "block", overflow: "visible", touchAction: "pan-y", cursor: hoverLen >= 2 ? "crosshair" : "default" }}
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHoverIdx(null)}
                onTouchStart={handleTouch}
                onTouchMove={handleTouch}
                onTouchEnd={() => setHoverIdx(null)}
                onClick={() => {
                  if (hoveredLc && lc?.onSelectLeverage) {
                    lc.onSelectLeverage(Math.max(1.1, Math.min(lc.maxL, Math.round(hoveredLc.L * 10) / 10)));
                  }
                }}
              >
                <defs>
                  <linearGradient id={`lend-up-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={GREEN} stopOpacity="0.28" />
                    <stop offset="100%" stopColor={GREEN} stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id={`lend-down-${uid}`} x1="0" y1="1" x2="0" y2="0">
                    <stop offset="0%" stopColor={ORANGE} stopOpacity="0.26" />
                    <stop offset="100%" stopColor={ORANGE} stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id={`lend-ash-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={ASH} stopOpacity="0.16" />
                    <stop offset="100%" stopColor={ASH} stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* ---- RENDERER 1: RATE CURVE ---- */}
                {rcGeom && rc && (
                  <>
                    {(() => {
                      const curY = Math.max(padTop + 10, Math.min(padTop + plotH - 2, rcGeom.curPt.y + 4));
                      const fmtRc = (v: number) => (v >= 100 ? `${v.toFixed(0)}%` : `${v.toFixed(1)}%`);
                      return (
                        <>
                          {rcGeom.ticks.map((v, i) => {
                            const y = rcGeom.yOfApy(v);
                            if (Math.abs(y + 4 - curY) < 14) return null;
                            return (
                              <text key={i} x={W} y={y + 4} textAnchor="end" fill="rgba(255,255,255,0.38)" fontSize="11" fontFamily="inherit">
                                {fmtRc(v)}
                              </text>
                            );
                          })}
                          <text x={W} y={curY} textAnchor="end" fill={GREEN} fontSize="11" fontWeight="600" fontFamily="inherit">
                            {fmtRc(rcGeom.curPt.supplyApy)}
                          </text>
                        </>
                      );
                    })()}
                    {/* Kink vertical reference */}
                    <line
                      x1={rcGeom.kinkX}
                      y1={padTop}
                      x2={rcGeom.kinkX}
                      y2={padTop + plotH}
                      stroke="rgba(255,255,255,0.16)"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                    <text x={Math.min(padLeft + plotW - 44, rcGeom.kinkX + 5)} y={padTop + 11} fill="rgba(255,255,255,0.48)" fontSize="10.5" fontWeight="600">
                      Kink {rc.kinkPct.toFixed(0)}%
                    </text>

                    {/* Supply area + emerald line, Borrow dashed blue line */}
                    <path d={rcGeom.supArea} fill={`url(#lend-up-${uid})`} />
                    <path d={rcGeom.borLine} fill="none" stroke={PIN_BLUE} strokeWidth="1.75" strokeDasharray="4 3" opacity="0.88" />
                    <path d={rcGeom.supLine} fill="none" stroke={GREEN} strokeWidth="2.2" />

                    {/* Current utilization live marker (exact VaultChartCard dot + pulse sizing) */}
                    {!hoveredRc && (
                      <>
                        <circle
                          cx={rcGeom.curPt.x}
                          cy={rcGeom.curPt.y}
                          r="4"
                          fill={GREEN}
                          stroke="#0F0F0F"
                          strokeWidth="3"
                          pointerEvents="none"
                        />
                        <circle
                          cx={rcGeom.curPt.x}
                          cy={rcGeom.curPt.y}
                          r="3"
                          fill={GREEN}
                          className="seidar-chart-dot-pulse"
                          pointerEvents="none"
                        />
                        <text
                          x={Math.min(padLeft + plotW - 64, Math.max(padLeft + 8, rcGeom.curPt.x + 8))}
                          y={Math.max(padTop + 14, rcGeom.curPt.y - 8)}
                          fill={GREEN}
                          fontSize="10.5"
                          fontWeight="600"
                          pointerEvents="none"
                        >
                          Now {rc.currentUtilPct.toFixed(1)}%
                        </text>
                      </>
                    )}

                    {/* Preview utilization marker when user types an amount */}
                    {rcGeom.prevPt && Math.abs(rcGeom.prevPt.uPct - rcGeom.curPt.uPct) >= 0.3 && (
                      <>
                        <line
                          x1={rcGeom.prevPt.x}
                          y1={padTop}
                          x2={rcGeom.prevPt.x}
                          y2={padTop + plotH}
                          stroke={ORANGE}
                          strokeDasharray="2 3"
                          strokeWidth="1.2"
                        />
                        <circle cx={rcGeom.prevPt.x} cy={rcGeom.prevPt.y} r="4.5" fill={ORANGE} stroke="#0F0F0F" strokeWidth="1.8" />
                      </>
                    )}

                    {/* X-axis utilization ticks */}
                    {[0, 25, 50, 75, 100].map((u) => (
                      <text
                        key={u}
                        x={rcGeom.xOfU(u)}
                        y={H - 6}
                        textAnchor={u === 0 ? "start" : u === 100 ? "end" : "middle"}
                        fill="rgba(255,255,255,0.42)"
                        fontSize="11"
                        fontWeight="500"
                      >
                        {u}%
                      </text>
                    ))}
                  </>
                )}

                {/* ---- RENDERER 2: LEVERAGE CURVE ---- */}
                {lcGeom && lc && (
                  <>
                    {(() => {
                      const curY = Math.max(padTop + 10, Math.min(padTop + plotH - 2, lcGeom.curPt.y + 4));
                      const curCol = lcGeom.curPt.netApy >= 0 ? GREEN : ORANGE;
                      const fmtLc = (v: number) => (v >= 0 ? `+${v.toFixed(1)}%` : `${v.toFixed(1)}%`);
                      return (
                        <>
                          {lcGeom.ticks.map((v, i) => {
                            const y = padTop + (i / 4) * plotH;
                            if (Math.abs(y + 4 - curY) < 14) return null;
                            return (
                              <text key={i} x={W} y={y + 4} textAnchor="end" fill="rgba(255,255,255,0.38)" fontSize="11" fontFamily="inherit">
                                {fmtLc(v)}
                              </text>
                            );
                          })}
                          <text x={W} y={curY} textAnchor="end" fill={curCol} fontSize="11" fontWeight="600" fontFamily="inherit">
                            {fmtLc(lcGeom.curPt.netApy)}
                          </text>
                        </>
                      );
                    })()}
                    <line
                      x1={padLeft}
                      y1={lcGeom.zeroY}
                      x2={padLeft + plotW}
                      y2={lcGeom.zeroY}
                      stroke="rgba(255,255,255,0.18)"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                    {lcGeom.segments.map((seg, i) => {
                      const above = seg.side === "above";
                      return (
                        <g key={i}>
                          <path d={seg.areaPath} fill={`url(#lend-${above ? "up" : "down"}-${uid})`} />
                          <path d={seg.linePath} fill="none" stroke={above ? GREEN : ORANGE} strokeWidth="2.2" />
                        </g>
                      );
                    })}
                    {!hoveredLc && (
                      <>
                        <circle
                          cx={lcGeom.curPt.x}
                          cy={lcGeom.curPt.y}
                          r="4"
                          fill={lcGeom.curPt.netApy >= 0 ? GREEN : ORANGE}
                          stroke="#0F0F0F"
                          strokeWidth="3"
                          pointerEvents="none"
                        />
                        <circle
                          cx={lcGeom.curPt.x}
                          cy={lcGeom.curPt.y}
                          r="3"
                          fill={lcGeom.curPt.netApy >= 0 ? GREEN : ORANGE}
                          className="seidar-chart-dot-pulse"
                          pointerEvents="none"
                        />
                      </>
                    )}
                    {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
                      const L = lcGeom.minL + f * (lcGeom.maxL - lcGeom.minL);
                      return (
                        <text
                          key={i}
                          x={padLeft + f * plotW}
                          y={H - 6}
                          textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
                          fill="rgba(255,255,255,0.42)"
                          fontSize="11"
                          fontWeight="500"
                        >
                          {L.toFixed(1)}x
                        </text>
                      );
                    })}
                  </>
                )}

                {/* ---- RENDERER 3: TIME-SERIES (+ PINNED OVERLAY + LIQUIDATION LINE) ---- */}
                {!isAnalytical && primaryCoords.length >= 2 && (
                  <>
                    {/* Primary right Y-axis ticks (skip any tick too close to or duplicating the highlighted latest value) */}
                    {(() => {
                      const step = (timeScale.hi - timeScale.lo) / 4;
                      const lastY = lastTime
                        ? Math.max(padTop + 10, Math.min(padTop + plotH - 2, lastTime.y + 4))
                        : null;
                      const lastLabel = lastTime ? activeTab.formatAxis(lastTime.v, step) : null;
                      const seen = new Set<string>(lastLabel ? [lastLabel] : []);
                      return (
                        <>
                          {timeScale.ticks.map((v, i) => {
                            const y = yOfTime(v);
                            if (lastY != null && Math.abs(y + 4 - lastY) < 14) return null;
                            const label = activeTab.formatAxis(v, step);
                            if (!label || seen.has(label)) return null;
                            seen.add(label);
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
                                {label}
                              </text>
                            );
                          })}

                          {/* Highlighted current value on right Y-axis (matches VaultChartCard) */}
                          {lastTime && lastLabel && (
                            <text
                              x={hasPinnedAxis ? padLeft + plotW + 8 : W}
                              y={lastY!}
                              textAnchor={hasPinnedAxis ? "start" : "end"}
                              fill={latestColor}
                              fontSize="11"
                              fontWeight="600"
                              fontFamily="inherit"
                            >
                              {lastLabel}
                            </text>
                          )}
                        </>
                      );
                    })()}

                    {hasPinnedAxis &&
                      pinnedTab &&
                      (() => {
                        const pStep = (pinnedScale.hi - pinnedScale.lo) / 4;
                        const pSeen = new Set<string>();
                        return pinnedScale.ticks.map((v, i) => {
                          const label = pinnedTab.formatAxis(v, pStep);
                          if (!label || pSeen.has(label)) return null;
                          pSeen.add(label);
                          const y = yOfPinned(v);
                          return (
                            <text key={i} x={W} y={y + 4} textAnchor="end" fill={PIN_BLUE} fontSize="11" fontWeight="500" fontFamily="inherit">
                              {label}
                            </text>
                          );
                        });
                      })()}

                    {/* Subtle dashed baseline (matches VaultChartCard) */}
                    {!isFlatSeries && (
                      <line
                        x1={padLeft}
                        y1={baselineY}
                        x2={padLeft + plotW}
                        y2={baselineY}
                        stroke="rgba(255,255,255,0.16)"
                        strokeDasharray="3 5"
                        strokeWidth="1"
                      />
                    )}

                    {/* Split-baseline primary curve */}
                    {primarySegments.map((seg, i) => {
                      const above = seg.side === "above";
                      const fillId = isFlatZero ? `lend-ash-${uid}` : above ? `lend-up-${uid}` : `lend-down-${uid}`;
                      const strokeCol = isFlatZero ? ASH : above ? GREEN : ORANGE;
                      return (
                        <g key={i}>
                          <path d={seg.areaPath} fill={`url(#${fillId})`} />
                          <path d={seg.linePath} fill="none" stroke={strokeCol} strokeWidth="2.1" />
                        </g>
                      );
                    })}

                    {/* Pinned dual-axis overlay */}
                    {hasPinnedAxis && pinnedLine && (
                      <path d={pinnedLine} fill="none" stroke={PIN_BLUE} strokeWidth="1.75" opacity="0.92" />
                    )}

                    {/* Liquidation price horizontal dashed lines (current & live preview) */}
                    {liqLine?.current != null && liqLine.current > 0 && (
                      <g>
                        <line
                          x1={padLeft}
                          y1={yOfTime(liqLine.current)}
                          x2={padLeft + plotW}
                          y2={yOfTime(liqLine.current)}
                          stroke={RED}
                          strokeDasharray="5 4"
                          strokeWidth="1.4"
                          opacity="0.85"
                        />
                        <text x={padLeft + 6} y={Math.max(padTop + 12, yOfTime(liqLine.current) - 5)} fill={RED} fontSize="10.5" fontWeight="600">
                          Current Liq {activeTab.formatVal(liqLine.current)}
                        </text>
                      </g>
                    )}
                    {liqLine?.preview != null &&
                      liqLine.preview > 0 &&
                      (liqLine.current == null || Math.abs(liqLine.preview - liqLine.current) / Math.max(1e-9, liqLine.preview) > 0.002) && (
                        <g>
                          <line
                            x1={padLeft}
                            y1={yOfTime(liqLine.preview)}
                            x2={padLeft + plotW}
                            y2={yOfTime(liqLine.preview)}
                            stroke={ORANGE}
                            strokeDasharray="3 3"
                            strokeWidth="1.5"
                          />
                          <text x={padLeft + 6} y={Math.max(padTop + 12, yOfTime(liqLine.preview) - 5)} fill={ORANGE} fontSize="10.5" fontWeight="600">
                            {liqLine.label} {activeTab.formatVal(liqLine.preview)}
                          </text>
                        </g>
                      )}

                    {/* Pulsating live latest dot (exact VaultChartCard geometry) */}
                    {lastTime && !hoveredTime && (
                      <>
                        <circle cx={lastTime.x} cy={lastTime.y} r="4" fill={latestColor} stroke="#0F0F0F" strokeWidth="3" pointerEvents="none" />
                        <circle cx={lastTime.x} cy={lastTime.y} r="3" fill={latestColor} className="seidar-chart-dot-pulse" pointerEvents="none" />
                      </>
                    )}
                    {lastPinned && hasPinnedAxis && (
                      <circle cx={lastPinned.x} cy={lastPinned.y} r="3.4" fill={PIN_BLUE} stroke="#0F0F0F" strokeWidth="1.5" />
                    )}

                    {/* X-axis dates */}
                    {dateTicks.map((d, i) => (
                      <text key={i} x={d.x} y={H - 6} textAnchor="middle" fill="rgba(255,255,255,0.42)" fontSize="11" fontWeight="500">
                        {d.label}
                      </text>
                    ))}
                  </>
                )}

                {/* 68-tick magnifying bottom hover ruler (shown only while hovering) */}
                {hoverLen >= 2 &&
                  hoverX != null &&
                  Array.from({ length: 68 }, (_, i) => {
                    const tx = padLeft + (i / 67) * plotW;
                    const dist = Math.abs(tx - hoverX);
                    const boost = dist < 36 ? Math.cos((dist / 36) * (Math.PI / 2)) : 0;
                    const th = 4 + boost * 8;
                    return (
                      <line
                        key={i}
                        x1={tx}
                        y1={padTop + plotH + 14 - th}
                        x2={tx}
                        y2={padTop + plotH + 14}
                        stroke={boost > 0.35 ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.14)"}
                        strokeWidth={boost > 0.35 ? "1.3" : "1"}
                      />
                    );
                  })}

                {/* Hover Crosshair & Dots */}
                {hoverX != null && (
                  <>
                    <line
                      x1={hoverX}
                      y1={padTop}
                      x2={hoverX}
                      y2={padTop + plotH}
                      stroke="rgba(255,255,255,0.22)"
                      strokeDasharray="2 3"
                      strokeWidth="1"
                    />
                    {hoveredTime && (
                      <circle cx={hoveredTime.x} cy={hoveredTime.y} r="4.5" fill={hoveredColor} stroke="#0F0F0F" strokeWidth="2" />
                    )}
                    {hoveredPinned && hasPinnedAxis && (
                      <circle cx={hoveredPinned.x} cy={hoveredPinned.y} r="4" fill={PIN_BLUE} stroke="#0F0F0F" strokeWidth="1.8" />
                    )}
                    {hoveredRc && rcGeom && (
                      <>
                        <circle cx={hoveredRc.x} cy={hoveredRc.y} r="4.5" fill={GREEN} stroke="#0F0F0F" strokeWidth="2" />
                        <circle
                          cx={hoveredRc.x}
                          cy={rcGeom.yOfApy(hoveredRc.borrowApy)}
                          r="4"
                          fill={PIN_BLUE}
                          stroke="#0F0F0F"
                          strokeWidth="1.8"
                        />
                      </>
                    )}
                    {hoveredLc && (
                      <circle
                        cx={hoveredLc.x}
                        cy={hoveredLc.y}
                        r="4.5"
                        fill={hoveredLc.netApy >= 0 ? GREEN : ORANGE}
                        stroke="#0F0F0F"
                        strokeWidth="2"
                      />
                    )}
                  </>
                )}
              </svg>

              {/* Floating Glass Hover Tooltip */}
              {hoverX != null && (hoveredTime || hoveredRc || hoveredLc) && (
                <Box
                  sx={{
                    position: "absolute",
                    top: "12px",
                    left: hoverX > W * 0.6 ? undefined : `${Math.min(72, Math.max(2, (hoverX / W) * 100 + 2))}%`,
                    right: hoverX > W * 0.6 ? `${Math.min(72, Math.max(10, ((W - hoverX) / W) * 100 + 2))}%` : undefined,
                    pointerEvents: "none",
                    px: "11px",
                    py: "8px",
                    borderRadius: "12px",
                    backgroundColor: "rgba(18, 18, 18, 0.94)",
                    backdropFilter: "blur(8px)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                    boxShadow: "0 10px 28px rgba(0, 0, 0, 0.5)",
                    minWidth: "148px",
                    zIndex: 4,
                  }}
                >
                  {hoveredTime && (
                    <>
                      <Typography sx={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", mb: "3px" }}>
                        {fmtDateTime(hoveredTime.t)}
                      </Typography>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
                        <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.72)" }}>{activeTab.label}</Typography>
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 700, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                          {activeTab.formatVal(hoveredTime.v)}
                        </Typography>
                      </Box>
                      {hoveredPinned && pinnedTab && (
                        <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px", mt: "2px" }}>
                          <Typography sx={{ fontSize: "12px", color: PIN_BLUE }}>{pinnedTab.label}</Typography>
                          <Typography sx={{ fontSize: "12.5px", fontWeight: 700, color: PIN_BLUE, fontVariantNumeric: "tabular-nums" }}>
                            {pinnedTab.formatVal(hoveredPinned.v)}
                          </Typography>
                        </Box>
                      )}
                    </>
                  )}
                  {hoveredRc && (
                    <>
                      <Typography sx={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", mb: "3px" }}>
                        Utilization {hoveredRc.uPct.toFixed(1)}%
                      </Typography>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
                        <Typography sx={{ fontSize: "12px", color: GREEN }}>Supply APY</Typography>
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 700, color: GREEN, fontVariantNumeric: "tabular-nums" }}>
                          {hoveredRc.supplyApy.toFixed(2)}%
                        </Typography>
                      </Box>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px", mt: "2px" }}>
                        <Typography sx={{ fontSize: "12px", color: PIN_BLUE }}>Borrow APY</Typography>
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 700, color: PIN_BLUE, fontVariantNumeric: "tabular-nums" }}>
                          {hoveredRc.borrowApy.toFixed(2)}%
                        </Typography>
                      </Box>
                    </>
                  )}
                  {hoveredLc && (
                    <>
                      <Typography sx={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", mb: "3px" }}>
                        Leverage {hoveredLc.L.toFixed(2)}x
                      </Typography>
                      <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px" }}>
                        <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.72)" }}>Net APY</Typography>
                        <Typography
                          sx={{
                            fontSize: "12.5px",
                            fontWeight: 700,
                            color: hoveredLc.netApy >= 0 ? GREEN : ORANGE,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {hoveredLc.netApy >= 0 ? "+" : ""}
                          {hoveredLc.netApy.toFixed(2)}%
                        </Typography>
                      </Box>
                      {hoveredLc.health != null && (
                        <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px", mt: "2px" }}>
                          <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.62)" }}>Health</Typography>
                          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                            {hoveredLc.health.toFixed(2)}
                          </Typography>
                        </Box>
                      )}
                      {hoveredLc.liqMovePct != null && (
                        <Box sx={{ display: "flex", justifyContent: "space-between", gap: "12px", mt: "2px" }}>
                          <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.62)" }}>Liq. buffer</Typography>
                          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: ORANGE, fontVariantNumeric: "tabular-nums" }}>
                            {hoveredLc.liqMovePct >= 0 ? "+" : ""}
                            {hoveredLc.liqMovePct.toFixed(1)}%
                          </Typography>
                        </Box>
                      )}
                    </>
                  )}
                </Box>
              )}
            </Box>
          )}
        </Box>
      </Box>

      {/* Bottom Controls Bar (single row on mobile) */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "nowrap",
          gap: { xs: "6px", sm: "8px" },
          px: { xs: "12px", sm: "16px" },
          pt: "8px",
          pb: "14px",
          minWidth: 0,
        }}
      >
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: { xs: "5px", sm: "8px" },
            height: { xs: "28px", sm: "30px" },
            px: { xs: "9px", sm: "11px" },
            borderRadius: "9999px",
            backgroundColor: "rgba(255, 255, 255, 0.04)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <Typography
            noWrap
            sx={{
              fontSize: { xs: "11px", sm: "12px" },
              fontWeight: 500,
              color: "rgba(255,255,255,0.65)",
              whiteSpace: "nowrap",
            }}
          >
            {rc
              ? rc.modelLabel
              : lc
                ? lc.modelLabel
                : primaryPts.length >= 2
                  ? `${fmtDateShort(primaryPts[0].t)} – ${fmtDateShort(primaryPts[primaryPts.length - 1].t)}`
                  : "Live on-chain"}
          </Typography>
          {pinnedTab && !isAnalytical && (
            <Typography sx={{ fontSize: { xs: "10.5px", sm: "11.5px" }, fontWeight: 600, color: PIN_BLUE, whiteSpace: "nowrap" }}>
              · {pinnedTab.label}
            </Typography>
          )}
        </Box>

        {isAnalytical ? (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: { xs: "8px", sm: "12px" }, height: { xs: "28px", sm: "30px" }, flexShrink: 0 }}>
            {rc && (
              <>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <Box sx={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: GREEN }} />
                  <Typography sx={{ fontSize: { xs: "11px", sm: "12px" }, color: "rgba(255,255,255,0.68)", whiteSpace: "nowrap" }}>Supply</Typography>
                </Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                  <Box sx={{ width: "9px", height: "2px", backgroundColor: PIN_BLUE }} />
                  <Typography sx={{ fontSize: { xs: "11px", sm: "12px" }, color: "rgba(255,255,255,0.68)", whiteSpace: "nowrap" }}>Borrow</Typography>
                </Box>
              </>
            )}
            {lc && (
              <Typography sx={{ fontSize: { xs: "11px", sm: "12px" }, color: "rgba(255,255,255,0.52)", whiteSpace: "nowrap" }}>
                Tap curve to set leverage
              </Typography>
            )}
          </Box>
        ) : (
          <Box
            role="group"
            aria-label="Chart timeframe"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: { xs: "1px", sm: "2px" },
              p: "2px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              flexShrink: 0,
            }}
          >
            {TIMEFRAMES.map((tf) => {
              const sel = timeframe === tf;
              return (
                <ButtonBase
                  key={tf}
                  onClick={() => {
                    setTimeframe(tf);
                    setHoverIdx(null);
                  }}
                  sx={{
                    height: { xs: "24px", sm: "26px" },
                    px: { xs: "7px", sm: "10px" },
                    borderRadius: "9999px",
                    fontSize: { xs: "11px", sm: "12px" },
                    fontWeight: sel ? 600 : 500,
                    color: sel ? "#FFFFFF" : "rgba(255,255,255,0.52)",
                    backgroundColor: sel ? "#222222" : "transparent",
                    transition: "background-color 120ms ease, color 120ms ease",
                    "&:hover": { color: "#FFFFFF" },
                  }}
                >
                  {tf}
                </ButtonBase>
              );
            })}
          </Box>
        )}
      </Box>
      </>
      )}
    </Box>
  );
}
