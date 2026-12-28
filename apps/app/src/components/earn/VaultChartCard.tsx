"use client";

import { useId, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import Shimmer from "@/components/common/Shimmer";
import { formatAmount, formatUsd } from "@/lib/format";
import ChartLoadingWave from "./ChartLoadingWave";
import { ScrollFadeStrip, useChartContainerWidth } from "./EarnMobileChrome";
import { compactUsd, pct } from "./lendData";
import { splitBaselineSegments } from "./chartSegments";
import { apyText, type VaultDetailInfo, type VaultListRow } from "./vaultData";

export type VaultChartMetric = "position" | "apy" | "tvl" | "price" | "flow";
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

function fmtSignedUsd(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) < 0.005) return "$0.00";
  const sign = v > 0 ? "+" : "-";
  const abs = Math.abs(v);
  if (abs >= 100_000) return `${sign}${compactUsd(abs)}`;
  return `${sign}${formatUsd(abs)}`;
}

function fmtMetricVal(metric: VaultChartMetric, v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (metric === "position") return fmtSignedUsd(v);
  if (metric === "apy") return `${v.toFixed(2)}%`;
  if (metric === "tvl") return compactUsd(v);
  if (metric === "price") return v >= 10 ? v.toFixed(4) : v.toFixed(5);
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  return `${sign}${compactUsd(Math.abs(v))}`;
}

function fmtPctMove(pctVal: number): string {
  if (!Number.isFinite(pctVal)) return "";
  if (Math.abs(pctVal) < 0.005) return "0.00%";
  const sign = pctVal > 0 ? "+" : "-";
  return `${sign}${Math.abs(pctVal).toFixed(2)}%`;
}

function fmtAxisTick(metric: VaultChartMetric, v: number): string {
  if (!Number.isFinite(v)) return "";
  if (metric === "position") {
    if (Math.abs(v) < 0.005) return "$0";
    const sign = v > 0 ? "+" : "-";
    const abs = Math.abs(v);
    return abs >= 100 ? `${sign}${compactUsd(abs)}` : `${sign}$${abs.toFixed(abs >= 1 ? 2 : 3)}`;
  }
  if (metric === "apy") return `${v.toFixed(2)}%`;
  if (metric === "tvl") return compactUsd(v);
  if (metric === "price") return v >= 10 ? v.toFixed(3) : v.toFixed(4);
  if (Math.abs(v) < 1) return "$0";
  return `${v < 0 ? "-" : ""}${compactUsd(Math.abs(v))}`;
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
      <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.42)", lineHeight: 1.3 }}>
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
        <Typography
          component="span"
          noWrap
          sx={{ fontSize: "13px", fontWeight: 700, color: "rgba(255,255,255,0.4)", lineHeight: "18px" }}
        >
          {note}
        </Typography>
      )}
    </Box>
  );
}

export default function VaultChartCard({
  vault,
  detail,
  detailLoading,
  historyLoading = false,
  seriesByMetric,
  isConnected,
  deposited,
  depositedUsd,
  yearly,
  sharePct,
  posLoading,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  detailLoading: boolean;
  historyLoading?: boolean;
  seriesByMetric: Record<VaultChartMetric, ChartPoint[]>;
  isConnected: boolean;
  deposited: number;
  depositedUsd: number;
  yearly: number | null;
  sharePct: number;
  posLoading: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const [active, setActive] = useState<VaultChartMetric>("apy");
  const [pinned, setPinned] = useState<VaultChartMetric | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("1M");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Profit & Loss series for the "My Deposit" tab (USD P&L vs start of timeframe; flat $0.00 line when no deposit).
  const pnlSeries = useMemo(() => {
    const rawPos = seriesByMetric.position ?? [];
    const filtered = filterByTimeframe(rawPos, timeframe);
    if (deposited > 0 && depositedUsd > 0 && filtered.length >= 2) {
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
    // Flat $0.00 baseline across the chosen timeframe when no active deposit or insufficient snapshots.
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
      baseUsd: deposited > 0 ? depositedUsd : 0,
      hasPositionData: false,
    };
  }, [seriesByMetric.position, timeframe, deposited, depositedUsd]);

  const primaryPts = useMemo(() => {
    if (active === "position") return pnlSeries.points;
    const raw = seriesByMetric[active] ?? [];
    return sampleSeries(filterByTimeframe(raw, timeframe), 96);
  }, [seriesByMetric, active, timeframe, pnlSeries.points]);

  const pinnedPts = useMemo(() => {
    const raw = pinned ? seriesByMetric[pinned] ?? [] : [];
    if (!pinned || raw.length < 2) return [];
    const filtered = filterByTimeframe(raw, timeframe);
    const base = pinned === "position" && filtered.length ? filtered[0].v : 0;
    const normalized = pinned === "position" ? filtered.map((p) => ({ t: p.t, v: p.v - base })) : filtered;
    if (primaryPts.length < 2) return sampleSeries(normalized, 96);
    // Align pinned series to primary timestamps so hover & dual-axis match cleanly
    return primaryPts
      .map((p) => {
        const v = valueAtTime(normalized, p.t);
        return v == null ? null : { t: p.t, v };
      })
      .filter((x): x is ChartPoint => x != null);
  }, [pinned, seriesByMetric, timeframe, primaryPts]);

  // Share price delta computed from real history
  const sharePriceDeltaPct = useMemo(() => {
    const pts = seriesByMetric.price;
    if (pts.length < 2 || pts[0].v <= 0) return null;
    return ((pts[pts.length - 1].v - pts[0].v) / pts[0].v) * 100;
  }, [seriesByMetric.price]);

  // 24h APY & TVL deltas (prefer server snapshot delta, fall back to live historical series)
  const apyDelta1d = useMemo(() => {
    if (vault.apyChange1dPp != null && Number.isFinite(vault.apyChange1dPp)) return vault.apyChange1dPp;
    const pts = seriesByMetric.apy;
    if (pts.length < 2) return null;
    const last = pts[pts.length - 1];
    const targetT = last.t - 20 * 3_600_000;
    let prev = pts[pts.length - 2];
    for (let i = pts.length - 2; i >= 0; i--) {
      if (pts[i].t <= targetT) {
        prev = pts[i];
        break;
      }
    }
    const diff = last.v - prev.v;
    return Number.isFinite(diff) ? diff : null;
  }, [vault.apyChange1dPp, seriesByMetric.apy]);

  const tvlDelta1d = useMemo(() => {
    const server = vault.tvlChange1dPct ?? vault.tvlChange7dPct;
    if (server != null && Number.isFinite(server)) return server;
    const pts = seriesByMetric.tvl;
    if (pts.length < 2) return null;
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    if (!(prev.v > 0)) return null;
    const pctDiff = ((last.v - prev.v) / prev.v) * 100;
    return Number.isFinite(pctDiff) ? pctDiff : null;
  }, [vault.tvlChange1dPct, vault.tvlChange7dPct, seriesByMetric.tvl]);

  // My Deposit percentage & USD move over the selected timeframe
  const depositMove = useMemo(() => {
    const pts = filterByTimeframe(seriesByMetric.position, timeframe);
    if (pts.length >= 2 && pts[0].v > 0) {
      const first = pts[0].v;
      const last = pts[pts.length - 1].v;
      return {
        pct: ((last - first) / first) * 100,
        usd: last - first,
      };
    }
    if (deposited > 0 && depositedUsd > 0 && sharePriceDeltaPct != null && Number.isFinite(sharePriceDeltaPct)) {
      return {
        pct: sharePriceDeltaPct,
        usd: depositedUsd - depositedUsd / (1 + sharePriceDeltaPct / 100),
      };
    }
    return { pct: null as number | null, usd: null as number | null };
  }, [seriesByMetric.position, timeframe, deposited, depositedUsd, sharePriceDeltaPct]);

  // Chart SVG coordinate system — live container-width measured via ResizeObserver so charts
  // render at 1:1 pixel ratio on phones instead of shrinking to tiny aspect-ratio slivers.
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useChartContainerWidth(chartBoxRef);
  const isDepositTab = active === "position";
  const isChartLoading = isDepositTab
    ? posLoading || (deposited > 0 && historyLoading)
    : historyLoading;
  const W = measuredW > 0 ? Math.max(280, Math.round(measuredW)) : (isDepositTab ? 684 : 820);
  const isNarrow = W < 520;
  const H = isNarrow ? 252 : (isDepositTab ? 284 : 316);
  const hasPinnedAxis = pinned != null && pinnedPts.length >= 2;
  const padLeft = 0;
  const padRight = hasPinnedAxis ? (isNarrow ? 96 : 112) : (isNarrow ? 48 : 54);
  const padTop = 14;
  const padBottom = 42;
  const plotW = Math.max(120, W - padLeft - padRight);
  const plotH = H - padTop - padBottom;

  const primaryScale = useMemo(() => {
    if (!primaryPts.length) return { lo: 0, hi: 1, ticks: [] as number[] };
    const vals = primaryPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (active === "flow" || active === "position") {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    if (active === "position" && span <= flatEps && Math.abs(hi) <= flatEps) {
      // Centered $0.00 baseline when no deposit or flat zero P&L
      return { lo: -1, hi: 1, ticks: [1, 0.5, 0, -0.5, -1] };
    }
    const pad = span > flatEps ? span * 0.16 : Math.max(Math.abs(hi) * 0.05, 0.01);
    lo -= pad;
    hi += pad;
    if (active === "apy" || active === "tvl" || active === "price") {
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
    if (pinned === "position" || pinned === "flow") {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const span = hi - lo;
    const flatEps = Math.max(Math.abs(hi) * 1e-6, 1e-6);
    const pad = span > flatEps ? span * 0.14 : Math.max(Math.abs(hi) * 0.05, 0.01);
    lo -= pad;
    hi += pad;
    if (pinned === "apy" || pinned === "tvl" || pinned === "price") {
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

  const baselineVal = active === "flow" || active === "position" ? 0 : primaryPts.length ? primaryPts[0].v : 0;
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

  type MetricTabSpec = {
    key: VaultChartMetric;
    label: string;
    value: React.ReactNode;
    delta: React.ReactNode;
    chartable: boolean;
    hasSeries: boolean;
  };

  const sharePrice = detail?.sharePrice ?? vault.sharePrice ?? null;

  const tabs: MetricTabSpec[] = [
    {
      key: "position",
      label: "My Deposit",
      value: hoveredPrimary && active === "position"
        ? formatUsd(Math.max(0, pnlSeries.baseUsd + hoveredPrimary.v))
        : hoveredPinned && pinned === "position"
          ? fmtMetricVal("position", hoveredPinned.v)
          : !isConnected
            ? "$0.00"
            : (
              <Shimmer on={posLoading} width="4.75rem" height="1.35rem">
                {`${formatAmount(deposited, deposited >= 100 ? 2 : 4)} ${vault.assetCode}`}
              </Shimmer>
            ),
      delta: !isConnected ? (
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.42)", lineHeight: "18px" }}>
          Not connected
        </Typography>
      ) : deposited > 0 && depositMove.pct != null && Math.abs(depositMove.pct) >= 0.001 ? (
        <DeltaRow
          value={depositMove.pct}
          suffix="%"
          decimals={2}
          note={depositMove.usd != null ? `${depositMove.usd >= 0 ? "+" : "-"}${compactUsd(Math.abs(depositMove.usd))}` : undefined}
        />
      ) : (
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)", lineHeight: "18px", fontVariantNumeric: "tabular-nums" }}>
          <Shimmer on={posLoading} width="3.5rem" height="1rem">
            {formatUsd(depositedUsd)}
          </Shimmer>
        </Typography>
      ),
      chartable: true,
      hasSeries: seriesByMetric.position.length >= 2,
    },
    {
      key: "apy",
      label: "APY",
      value: hoveredPrimary && active === "apy"
        ? fmtMetricVal("apy", hoveredPrimary.v)
        : hoveredPinned && pinned === "apy"
          ? fmtMetricVal("apy", hoveredPinned.v)
          : apyText({ apyPct: vault.apyPct ?? detail?.apyPct ?? detail?.ownApy7d ?? detail?.ownApy30d ?? null }),
      delta: (
        <DeltaRow
          value={apyDelta1d}
          suffix="pp"
          decimals={2}
          note={apyDelta1d == null ? (vault.apySource === "advertised" ? "Advertised" : "On-chain") : undefined}
        />
      ),
      chartable: true,
      hasSeries: seriesByMetric.apy.length >= 2,
    },
    {
      key: "tvl",
      label: "TVL",
      value: hoveredPrimary && active === "tvl"
        ? fmtMetricVal("tvl", hoveredPrimary.v)
        : hoveredPinned && pinned === "tvl"
          ? fmtMetricVal("tvl", hoveredPinned.v)
          : compactUsd(vault.tvlUsd),
      delta: <DeltaRow value={tvlDelta1d} suffix="%" decimals={1} />,
      chartable: true,
      hasSeries: seriesByMetric.tvl.length >= 2,
    },
    {
      key: "flow",
      label: "1D Flow",
      value: hoveredPrimary && active === "flow"
        ? fmtMetricVal("flow", hoveredPrimary.v)
        : hoveredPinned && pinned === "flow"
          ? fmtMetricVal("flow", hoveredPinned.v)
          : vault.flow1dUsd != null && Number.isFinite(vault.flow1dUsd)
            ? fmtMetricVal("flow", vault.flow1dUsd)
            : "—",
      delta: (
        <DeltaRow
          value={vault.tvlChange7dPct}
          suffix="%"
          decimals={1}
          note={vault.tvlChange7dPct != null ? "7D TVL" : "24h net"}
        />
      ),
      chartable: true,
      hasSeries: seriesByMetric.flow.length >= 2,
    },
    {
      key: "price",
      label: "Share Price",
      value: hoveredPrimary && active === "price"
        ? fmtMetricVal("price", hoveredPrimary.v)
        : hoveredPinned && pinned === "price"
          ? fmtMetricVal("price", hoveredPinned.v)
          : (
            <Shimmer on={detailLoading && sharePrice == null} width="4.75rem" height="1.35rem">
              {sharePrice != null ? sharePrice.toFixed(6) : "—"}
            </Shimmer>
          ),
      delta: (
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.42)", lineHeight: "18px" }}>
          in {vault.assetCode}
        </Typography>
      ),
      chartable: true,
      hasSeries: seriesByMetric.price.length >= 2,
    },
  ];

  const activeIdx = tabs.findIndex((t) => t.key === active);

  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {/* Metric tabs row with vertical hairline dividers, edge fade on scroll & hover/active pin buttons */}
      <ScrollFadeStrip
        role="tablist"
        ariaLabel="Vault metrics"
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
          const isActive = t.key === active;
          const isPinned = t.chartable && pinned === t.key;
          const showRightDivider =
            idx < tabs.length - 1 && !isActive && idx + 1 !== activeIdx;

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
                disabled={!t.chartable}
                onClick={() => {
                  if (!t.chartable) return;
                  const next = t.key as VaultChartMetric;
                  setActive(next);
                  if (pinned === next) setPinned(null);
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
                  cursor: t.chartable ? "pointer" : "default",
                  transition: "background-color 140ms ease, border-color 140ms ease, opacity 140ms ease",
                  "&:hover": t.chartable && !isActive ? { backgroundColor: "rgba(255, 255, 255, 0.025)" } : {},
                }}
              >
                <Typography
                  noWrap
                  sx={{
                    fontSize: "13px",
                    fontWeight: 500,
                    color: "rgba(255,255,255,0.6)",
                    lineHeight: "18px",
                  }}
                >
                  {t.label}
                </Typography>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "20px",
                    fontWeight: 600,
                    letterSpacing: "normal",
                    lineHeight: "24px",
                    fontVariantNumeric: "tabular-nums",
                    color: isActive ? "#FFFFFF" : TVL_TEXT_COLOR,
                    maxWidth: "100%",
                  }}
                >
                  {t.value}
                </Typography>
                <Box sx={{ mt: "1px", maxWidth: "100%", overflow: "hidden" }}>{t.delta}</Box>
              </ButtonBase>

              {/* Pin-to-chart button on inactive chartable metrics (hidden until card hover, or solid blue when pinned) */}
              {t.chartable && !isActive && t.hasSeries && (
                <Tooltip
                  title={isPinned ? `Unpin ${t.label} from chart` : `Pin ${t.label} overlay onto chart`}
                  placement="top"
                  arrow
                >
                  <ButtonBase
                    type="button"
                    className="metric-pin-btn"
                    aria-pressed={isPinned}
                    aria-label={isPinned ? `Unpin ${t.label} from the chart` : `Pin ${t.label} to the chart`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const mKey = t.key as VaultChartMetric;
                      setPinned((prev) => (prev === mKey ? null : mKey));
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

      {/* Chart canvas — on "My Deposit", split side-by-side: snug vertical stats rail LEFT + P&L chart RIGHT */}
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
        {/* Left-hand vertical metrics rail for "My Deposit" tab */}
        {isDepositTab && (() => {
          const liveYearly = yearly != null && Number.isFinite(yearly) && yearly > 0 ? yearly : 0;
          const liveShare = Number.isFinite(sharePct) && sharePct > 0 ? sharePct : 0;

          return (
            <Box
              sx={{
                display: "flex",
                flexDirection: { xs: "row", md: "column" },
                justifyContent: { xs: "flex-start", md: "center" },
                flexWrap: { xs: "wrap", md: "nowrap" },
                gap: { xs: "20px", md: "20px" },
                pr: { md: "14px" },
                pt: { xs: "2px", md: "4px" },
                pb: { xs: "12px", md: "8px" },
                mb: { xs: "10px", md: 0 },
                borderBottom: { xs: "1px solid rgba(255, 255, 255, 0.07)", md: "none" },
                minWidth: 0,
              }}
            >
              {/* 1. Est. Yearly Earnings */}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  pb: { md: "20px" },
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

              {/* 2. Share of Vault */}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.48)", lineHeight: "16px" }}>
                  Share of Vault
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
            pl: isDepositTab ? { md: "14px" } : 0,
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

              {/* Pinned secondary electric-blue overlay series */}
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

              {/* Secondary blue Y-axis ticks when a metric is pinned */}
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

              {/* Hover crosshair & active dots */}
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
                  <circle
                    cx={hoveredPrimary.x}
                    cy={hoveredPrimary.y}
                    r="4.5"
                    fill={hoveredColor}
                    stroke="#0F0F0F"
                    strokeWidth="2.5"
                  />
                  {hoveredPinned && (
                    <circle
                      cx={hoveredPinned.x}
                      cy={hoveredPinned.y}
                      r="4"
                      fill={PIN_BLUE}
                      stroke="#0F0F0F"
                      strokeWidth="2"
                    />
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

              {/* Bottom date ticks */}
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
                      color: active === "position" && Math.abs(hoveredPrimary.v) < 0.004 ? "#FFFFFF" : hoveredColor,
                    }}
                  >
                    {active === "position" ? "P&L" : (tabs.find((x) => x.key === active)?.label ?? active).toUpperCase()}:{" "}
                    {fmtMetricVal(active, hoveredPrimary.v)}
                  </Typography>
                  {active === "position" && (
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
                {active === "position" && deposited > 0 && pnlSeries.baseUsd > 0 && (
                  <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.62)", lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    Value: {formatUsd(Math.max(0, pnlSeries.baseUsd + hoveredPrimary.v))}
                  </Typography>
                )}
                {hoveredPinned && pinned && (
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: PIN_BLUE, lineHeight: 1.2, whiteSpace: "nowrap" }}>
                    {pinned === "position" ? "P&L" : (tabs.find((x) => x.key === pinned)?.label ?? pinned).toUpperCase()}:{" "}
                    {fmtMetricVal(pinned, hoveredPinned.v)}
                  </Typography>
                )}
              </Box>
            )}
          </Box>
        ) : (
          <Box sx={{ textAlign: "center", py: "3.5rem", px: "1.5rem", display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
            <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
              {detailLoading
                ? "Loading on-chain vault history…"
                : detail?.rewardsPaidSeparately && active === "price"
                  ? "Rewards are paid separately on this vault, so its share price stays fixed at 1.00."
                  : "Not enough historical snapshots yet for this metric."}
            </Typography>
          </Box>
        )}
        </Box>
      </Box>

      {/* Bottom Chart Controls Bar: date range pill + 1D / 7D / 1M / 3M / ALL pills (single row on mobile) */}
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
