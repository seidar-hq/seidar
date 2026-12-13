"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount } from "@/lib/format";
import { splitBaselineSegments } from "./chartSegments";
import { compactUsd, pct } from "./lendData";
import type { ChartPoint } from "./VaultChartCard";
import { apyText, vaultProtocol, withdrawalText, type VaultDetailInfo, type VaultListRow } from "./vaultData";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";
const RED = "#E85B5B";
const BLUE = "#75A5FF";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const BentoTile = styled(Box)({
  borderRadius: "20px",
  backgroundColor: "#141414",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  padding: "14px",
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minWidth: 0,
  position: "relative",
});

const LABEL_SX = {
  fontSize: "13.5px",
  fontWeight: 500,
  lineHeight: "18px",
  color: "rgba(255, 255, 255, 0.48)",
} as const;

const VALUE_SX = {
  fontSize: "24px",
  fontWeight: 500,
  lineHeight: "28px",
  letterSpacing: "-0.03em",
  color: "#FFFFFF",
  fontVariantNumeric: "tabular-nums",
} as const;

function shortAddr(addr: string): string {
  if (!addr || addr.length <= 10) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

function fmtShortDate(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Circular +/- icon + colored delta value + muted period note (top-right of hero tiles). */
function DeltaBadge({
  value,
  suffix = "%",
  note,
  negativeColor = ORANGE,
}: {
  value: number | null | undefined;
  suffix?: string;
  note: string;
  negativeColor?: string;
}) {
  if (value == null || !Number.isFinite(value)) return null;
  const positive = value >= 0;
  const color = positive ? GREEN : negativeColor;
  const abs = Math.abs(value);
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        fontSize: "13px",
        fontWeight: 500,
        lineHeight: "18px",
        fontVariantNumeric: "tabular-nums",
        flexShrink: 0,
      }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="8" cy="8" r="8" fill={color} />
        <path d="M4.75 8H11.25" stroke="#0F0F0F" strokeWidth="1.9" strokeLinecap="round" />
        {positive && <path d="M8 4.75V11.25" stroke="#0F0F0F" strokeWidth="1.9" strokeLinecap="round" />}
      </svg>
      <Box component="span" sx={{ color }}>
        {abs.toFixed(2)}
        {suffix}
      </Box>
      <Box component="span" sx={{ color: "rgba(255, 255, 255, 0.44)" }}>
        {note}
      </Box>
    </Box>
  );
}

/** Tile 1 (4 cols): APY hero value + weekly/historical range ruler gauge with glowing thumb. */
export function ApyBentoTile({
  vault,
  detail,
  apySeries,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  apySeries: ChartPoint[];
}) {
  const effectiveApy = vault.apyPct ?? detail?.apyPct ?? detail?.ownApy7d ?? detail?.ownApy30d ?? null;

  const range = useMemo(() => {
    const vals = [
      effectiveApy,
      detail?.ownApy7d,
      detail?.ownApy30d,
      ...apySeries.map((p) => p.v),
    ].filter((v): v is number => v != null && Number.isFinite(v) && v >= 0);

    if (!vals.length) return { lo: 0, hi: 0, ratio: 0.5, hasSpan: false };
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const cur = effectiveApy ?? vals[0];
    const ratio = hi > lo + 1e-4 ? (cur - lo) / (hi - lo) : 0.72;
    return { lo, hi, ratio: Math.max(0, Math.min(1, ratio)), hasSpan: hi > lo + 1e-4 };
  }, [effectiveApy, detail?.ownApy7d, detail?.ownApy30d, apySeries]);

  // Compute 7d APY delta from series when available, otherwise use 1d pp change
  const deltaSpec = useMemo(() => {
    if (apySeries.length >= 2) {
      const cutoff = apySeries[apySeries.length - 1].t - 7 * 86_400_000;
      const startPt = apySeries.find((p) => p.t >= cutoff) ?? apySeries[0];
      const endPt = apySeries[apySeries.length - 1];
      if (startPt && endPt && Number.isFinite(startPt.v) && Number.isFinite(endPt.v)) {
        const diff = endPt.v - startPt.v;
        if (Math.abs(diff) >= 0.005) {
          return { value: diff, suffix: "pp", note: "this week" };
        }
      }
    }
    if (vault.apyChange1dPp != null && Number.isFinite(vault.apyChange1dPp)) {
      return { value: vault.apyChange1dPp, suffix: "pp", note: "today" };
    }
    return null;
  }, [apySeries, vault.apyChange1dPp]);

  // Keep thumb clear of the min/max pill badges inside the track
  const thumbLeftPct = 18 + range.ratio * 64;

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "12px" }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={LABEL_SX}>APY</Typography>
          <Typography sx={VALUE_SX}>{apyText({ apyPct: effectiveApy })}</Typography>
        </Box>
        {deltaSpec ? (
          <DeltaBadge
            value={deltaSpec.value}
            suffix={deltaSpec.suffix}
            note={deltaSpec.note}
            negativeColor={RED}
          />
        ) : (
          <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.42)", pt: "2px" }}>
            {vault.apySource === "advertised" ? "Curator rate" : "Live on-chain"}
          </Typography>
        )}
      </Box>

      {/* Weekly APY range ruler gauge */}
      <Box
        role="img"
        aria-label={`APY ${apyText({ apyPct: effectiveApy })}, range ${range.lo.toFixed(2)}% to ${range.hi.toFixed(2)}%`}
        sx={{
          position: "relative",
          height: "32px",
          borderRadius: "9999px",
          backgroundColor: "rgba(255, 255, 255, 0.035)",
          border: "1px solid rgba(255, 255, 255, 0.06)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: "4px",
          mt: "auto",
          overflow: "visible",
        }}
      >
        {/* Soft green inner band */}
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            inset: "2px",
            borderRadius: "9999px",
            background:
              "linear-gradient(90deg, rgba(55, 174, 127, 0.14) 0%, rgba(55, 174, 127, 0.28) 50%, rgba(55, 174, 127, 0.18) 100%)",
            pointerEvents: "none",
          }}
        />

        {/* Ruler ticks (alternating 8px / 14px) */}
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            inset: "0 16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            pointerEvents: "none",
          }}
        >
          {Array.from({ length: 19 }, (_, i) => (
            <Box
              key={i}
              sx={{
                width: "1px",
                height: i % 4 === 1 ? "14px" : "8px",
                backgroundColor: "rgba(255, 255, 255, 0.14)",
              }}
            />
          ))}
        </Box>

        {/* Radial green glow behind thumb */}
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: `${thumbLeftPct.toFixed(1)}%`,
            top: "50%",
            width: "74px",
            height: "30px",
            transform: "translate(-50%, -50%)",
            background: "radial-gradient(circle, rgba(55, 174, 127, 0.45) 0%, rgba(55, 174, 127, 0) 70%)",
            pointerEvents: "none",
            zIndex: 2,
          }}
        />

        {/* Active glowing emerald vertical thumb */}
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: `${thumbLeftPct.toFixed(1)}%`,
            top: "50%",
            width: "11px",
            height: "34px",
            borderRadius: "6px",
            background: "linear-gradient(180deg, #56D8A0 0%, #37AE7F 100%)",
            border: "1px solid rgba(255, 255, 255, 0.22)",
            boxShadow: "0 0 14px rgba(55, 174, 127, 0.58), 0 2px 6px rgba(0, 0, 0, 0.45)",
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
            zIndex: 4,
          }}
        />

        {/* Min / Max pill labels */}
        <Box
          sx={{
            position: "relative",
            zIndex: 3,
            px: "8px",
            py: "2px",
            borderRadius: "9999px",
            backgroundColor: "rgba(18, 18, 18, 0.90)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
            fontSize: "11px",
            fontWeight: 500,
            lineHeight: "16px",
            color: "rgba(255, 255, 255, 0.82)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {range.lo.toFixed(2)}%
        </Box>
        <Box
          sx={{
            position: "relative",
            zIndex: 3,
            px: "8px",
            py: "2px",
            borderRadius: "9999px",
            backgroundColor: "rgba(18, 18, 18, 0.90)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
            fontSize: "11px",
            fontWeight: 500,
            lineHeight: "16px",
            color: "rgba(255, 255, 255, 0.82)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {range.hi.toFixed(2)}%
        </Box>
      </Box>
    </BentoTile>
  );
}

/** Tile 2 (4 cols): TVL hero value + interactive full-bleed mini split-baseline area chart. */
export function TvlBentoTile({
  vault,
  tvlSeries,
  protocolName,
}: {
  vault: VaultListRow;
  tvlSeries: ChartPoint[];
  protocolName: string;
}) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Use last 7d slice if enough points, otherwise all available live points
  const chartPts = useMemo(() => {
    if (tvlSeries.length < 2) return [];
    const endT = tvlSeries[tvlSeries.length - 1].t;
    const week = tvlSeries.filter((p) => p.t >= endT - 7 * 86_400_000);
    return week.length >= 2 ? week : tvlSeries.slice(-30);
  }, [tvlSeries]);

  const W = 440;
  const H = 68;
  const padY = 8;

  const { coords, baselineY, segments } = useMemo(() => {
    if (chartPts.length < 2) return { coords: [] as { x: number; y: number; t: number; v: number }[], baselineY: H / 2, segments: [] };
    const vals = chartPts.map((p) => p.v);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi - lo < 1e-6) {
      lo -= Math.max(1, lo * 0.05);
      hi += Math.max(1, hi * 0.05);
    }
    const span = hi - lo;
    const plotH = H - padY * 2;
    const yOf = (v: number) => padY + (1 - (v - lo) / span) * plotH;
    const out = chartPts.map((p, i) => ({
      x: (i / (chartPts.length - 1)) * W,
      y: yOf(p.v),
      t: p.t,
      v: p.v,
    }));
    const bY = yOf(chartPts[0].v);
    return { coords: out, baselineY: bY, segments: splitBaselineSegments(out, bY) };
  }, [chartPts]);

  const hovered = hoverIdx != null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const startVal = chartPts[0]?.v ?? vault.tvlUsd;

  const liveDeltaPct = hovered
    ? startVal > 0
      ? ((hovered.v - startVal) / startVal) * 100
      : null
    : vault.tvlChange7dPct ?? vault.tvlChange1dPct ?? (chartPts.length >= 2 && startVal > 0 ? ((chartPts[chartPts.length - 1].v - startVal) / startVal) * 100 : null);

  const deltaNote = hovered
    ? fmtShortDate(hovered.t)
    : vault.tvlChange7dPct != null
      ? "this week"
      : vault.tvlChange1dPct != null
        ? "today"
        : "window";

  return (
    <BentoTile
      sx={{ minHeight: "172px", justifyContent: "space-between", gap: "8px", overflow: "hidden" }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={LABEL_SX}>TVL</Typography>
          <Typography sx={VALUE_SX}>{compactUsd(hovered ? hovered.v : vault.tvlUsd)}</Typography>
        </Box>
        <DeltaBadge value={liveDeltaPct} suffix="%" note={deltaNote} negativeColor={ORANGE} />
      </Box>

      {coords.length >= 2 ? (
        <Box sx={{ mx: "-14px", mb: "-6px", mt: "auto", position: "relative" }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ width: "100%", height: "68px", display: "block", cursor: "crosshair" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHoverIdx(Math.round(ratio * (coords.length - 1)));
            }}
          >
            <defs>
              <linearGradient id={`${uid}-tvl-pos`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={GREEN} stopOpacity="0.22" />
                <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
              </linearGradient>
              <linearGradient id={`${uid}-tvl-neg`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ORANGE} stopOpacity="0" />
                <stop offset="100%" stopColor={ORANGE} stopOpacity="0.24" />
              </linearGradient>
            </defs>

            {/* Dashed starting baseline */}
            <line
              x1={0}
              x2={W}
              y1={baselineY}
              y2={baselineY}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="1"
              strokeDasharray="3 4"
            />

            {segments.map((seg, i) => (
              <g key={i}>
                <path
                  d={seg.areaPath}
                  fill={`url(#${uid}-${seg.side === "above" ? "tvl-pos" : "tvl-neg"})`}
                />
                <path
                  d={seg.linePath}
                  fill="none"
                  stroke={seg.side === "above" ? GREEN : ORANGE}
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}

            {hovered && (
              <>
                <line
                  x1={hovered.x}
                  x2={hovered.x}
                  y1={0}
                  y2={H}
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={hovered.x}
                  cy={hovered.y}
                  r="4"
                  fill={hovered.v < startVal - 1e-9 ? ORANGE : GREEN}
                  stroke="#141414"
                  strokeWidth="2"
                />
              </>
            )}
          </svg>
        </Box>
      ) : (
        <Box sx={{ mt: "auto", pt: "8px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>
            Locked in {protocolName} on Stellar
          </Typography>
        </Box>
      )}
    </BentoTile>
  );
}

/** Tile 3 (2 cols): 7D Gross Flow split dot-matrix (live inflows vs outflows from TVL snapshots). */
export function FlowMatrixBentoTile({ flowSeries }: { flowSeries: ChartPoint[] }) {
  const { inflow, outflow, total, hasData, splitCols } = useMemo(() => {
    if (flowSeries.length < 2) {
      return { inflow: 0, outflow: 0, total: 0, hasData: false, splitCols: 6 };
    }
    const endT = flowSeries[flowSeries.length - 1].t;
    const recent = flowSeries.filter((p) => p.t >= endT - 7 * 86_400_000);
    const pts = recent.length >= 2 ? recent : flowSeries.slice(-14);
    let pos = 0;
    let neg = 0;
    for (const p of pts) {
      if (p.v > 0) pos += p.v;
      else if (p.v < 0) neg += Math.abs(p.v);
    }
    const sum = pos + neg;
    if (sum <= 0.01) return { inflow: 0, outflow: 0, total: 0, hasData: false, splitCols: 6 };
    const ratio = pos / sum;
    const cols = Math.max(1, Math.min(11, Math.round(ratio * 12)));
    return { inflow: pos, outflow: neg, total: sum, hasData: true, splitCols: cols };
  }, [flowSeries]);

  const COLS = 12;
  const ROWS = 5;
  const ROW_OPACITY = [0.95, 0.72, 0.5, 0.3, 0.14];

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "8px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <Tooltip
          title="Total inflows (green) and outflows (amber) observed across recent on-chain TVL snapshots."
          arrow
          placement="top"
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", width: "fit-content", cursor: "help" }}>
            <Typography sx={LABEL_SX}>Flow volume</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.36)" }} />
          </Box>
        </Tooltip>
        <Box sx={{ display: "flex", alignItems: "baseline", gap: "5px" }}>
          <Typography sx={{ ...VALUE_SX, fontSize: "22px", color: hasData ? "#FFFFFF" : "rgba(255,255,255,0.4)" }}>
            {hasData ? compactUsd(total) : "$—"}
          </Typography>
          {hasData && (
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.4)" }}>
              / 7d
            </Typography>
          )}
        </Box>
      </Box>

      {/* Split inflow / outflow sub-header + 12x5 dot matrix */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", fontVariantNumeric: "tabular-nums" }}>
          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: hasData ? GREEN : "rgba(255,255,255,0.28)" }}>
            {hasData ? compactUsd(inflow) : "Inflows"}
          </Typography>
          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: hasData ? ORANGE : "rgba(255,255,255,0.28)" }}>
            {hasData ? compactUsd(outflow) : "Outflows"}
          </Typography>
        </Box>

        <Box
          role="img"
          aria-label={hasData ? `Inflows ${compactUsd(inflow)}, outflows ${compactUsd(outflow)}` : "Collecting flow snapshots"}
          sx={{
            display: "grid",
            gridTemplateColumns: `repeat(${COLS}, 1fr)`,
            rowGap: "5px",
            columnGap: "3px",
            alignItems: "center",
            justifyItems: "center",
            opacity: hasData ? 1 : 0.35,
          }}
        >
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: COLS }, (_, c) => {
              // Top-left green arrow badge
              if (r === 0 && c === 0) {
                return (
                  <Box
                    key={`${r}-${c}`}
                    sx={{
                      width: "14px",
                      height: "14px",
                      borderRadius: "50%",
                      backgroundColor: hasData ? GREEN : "rgba(255,255,255,0.24)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path d="M6 2.5V9.5M6 9.5L3.2 6.7M6 9.5L8.8 6.7" stroke="#0F0F0F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </Box>
                );
              }
              // Top-right amber arrow badge
              if (r === 0 && c === COLS - 1) {
                return (
                  <Box
                    key={`${r}-${c}`}
                    sx={{
                      width: "14px",
                      height: "14px",
                      borderRadius: "50%",
                      backgroundColor: hasData ? ORANGE : "rgba(255,255,255,0.24)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path d="M6 9.5V2.5M6 2.5L3.2 5.3M6 2.5L8.8 5.3" stroke="#0F0F0F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </Box>
                );
              }
              const isIn = c < splitCols;
              const dotColor = hasData ? (isIn ? GREEN : ORANGE) : "rgba(255,255,255,0.5)";
              return (
                <Box
                  key={`${r}-${c}`}
                  sx={{
                    width: "4.5px",
                    height: "4.5px",
                    borderRadius: "50%",
                    backgroundColor: dotColor,
                    opacity: ROW_OPACITY[r],
                  }}
                />
              );
            }),
          )}
        </Box>
      </Box>
    </BentoTile>
  );
}

/** Tile 4 (2 cols): Net daily flow with diagonal hatched stripe bar & % of TVL pill. */
export function NetFlowBentoTile({
  vault,
  netDailyFlowUsd,
}: {
  vault: VaultListRow;
  netDailyFlowUsd?: number | null;
}) {
  const flow = netDailyFlowUsd !== undefined ? netDailyFlowUsd : vault.flow1dUsd;
  const hasFlow = flow != null && Number.isFinite(flow);
  const isPositive = !hasFlow || flow >= 0;
  const accent = isPositive ? GREEN : ORANGE;
  const sharePct =
    hasFlow && vault.tvlUsd > 0 ? Math.min(100, (Math.abs(flow) / vault.tvlUsd) * 100) : null;

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "10px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <Tooltip
          title="Net deposits minus withdrawals over the last 24 hours, shown relative to vault TVL."
          arrow
          placement="top"
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", width: "fit-content", cursor: "help" }}>
            <Typography sx={LABEL_SX}>Net daily flow</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.36)" }} />
          </Box>
        </Tooltip>
        <Typography
          sx={{
            ...VALUE_SX,
            fontSize: "22px",
            color: !hasFlow ? "rgba(255,255,255,0.4)" : flow === 0 ? "#FFFFFF" : accent,
          }}
        >
          {hasFlow
            ? flow === 0
              ? "$0"
              : `${flow > 0 ? "+" : "-"}${compactUsd(Math.abs(flow))}`
            : "$—"}
        </Typography>
      </Box>

      {/* Diagonal hatched bar + dashed baseline + centered % pill */}
      <Box
        sx={{
          position: "relative",
          flex: 1,
          minHeight: "56px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {hasFlow ? (
          <Box sx={{ position: "relative", width: "100%", py: "8px" }}>
            <Box
              sx={{
                position: "relative",
                height: "24px",
                width: "100%",
                borderTop: isPositive ? `2px solid ${accent}` : "1px dashed rgba(255,255,255,0.22)",
                borderBottom: isPositive ? "1px dashed rgba(255,255,255,0.22)" : `2px solid ${accent}`,
                backgroundImage:
                  flow === 0
                    ? "none"
                    : isPositive
                      ? "repeating-linear-gradient(-45deg, rgba(55, 174, 127, 0.50) 0px, rgba(55, 174, 127, 0.50) 1.5px, transparent 1.5px, transparent 7px)"
                      : "repeating-linear-gradient(-45deg, rgba(212, 134, 85, 0.50) 0px, rgba(212, 134, 85, 0.50) 1.5px, transparent 1.5px, transparent 7px)",
              }}
            />
            {sharePct != null && (
              <Box
                sx={{
                  position: "absolute",
                  left: "50%",
                  bottom: isPositive ? "-3px" : undefined,
                  top: isPositive ? undefined : "-3px",
                  transform: "translateX(-50%)",
                  px: "8px",
                  py: "1px",
                  borderRadius: "9999px",
                  backgroundColor: "#141414",
                  border: "1px solid rgba(255,255,255,0.10)",
                  fontSize: "11px",
                  fontWeight: 500,
                  color: "rgba(255,255,255,0.82)",
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                }}
              >
                {sharePct < 0.1 && sharePct > 0 ? "<0.1%" : `${sharePct.toFixed(1)}%`}
              </Box>
            )}
          </Box>
        ) : (
          <Box sx={{ width: "100%", opacity: 0.45 }}>
            <svg width="100%" height="2" style={{ display: "block" }} aria-hidden="true">
              <line
                x1="0"
                y1="1"
                x2="100%"
                y2="1"
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray="4 4"
              />
            </svg>
          </Box>
        )}
      </Box>
    </BentoTile>
  );
}

/** Tile 5 (4 cols): Editorial Revenue Model card with inline protocol/asset chip & dotted glossary terms. */
export function RevenueModelBentoTile({
  vault,
  detail,
  issuer,
  tokenPageHref,
  strategiesCount,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  issuer: string | null;
  tokenPageHref: string;
  strategiesCount: number;
}) {
  const meta = vaultProtocol(vault.protocol);
  const flatShares = detail?.rewardsPaidSeparately === true;
  const isOnChain = vault.apySource !== "advertised";

  const dottedTermSx = {
    textDecorationLine: "underline",
    textDecorationStyle: "dotted",
    textDecorationColor: "rgba(117, 165, 255, 0.65)",
    textUnderlineOffset: "3px",
    textDecorationThickness: "1.25px",
    cursor: "help",
    transition: "text-decoration-color 140ms ease",
    "&:hover": { textDecorationColor: BLUE },
  } as const;

  const chipSx = {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    px: "7px",
    py: "1px",
    mx: "2px",
    borderRadius: "7px",
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    border: "1px solid rgba(255, 255, 255, 0.10)",
    color: "#FFFFFF",
    fontWeight: 600,
    fontSize: "0.92em",
    verticalAlign: "baseline",
    textDecoration: "none",
    transition: "background-color 140ms ease, border-color 140ms ease",
    "&:hover": {
      backgroundColor: "rgba(255, 255, 255, 0.14)",
      borderColor: "rgba(255, 255, 255, 0.20)",
    },
  } as const;

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "12px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Typography sx={LABEL_SX}>Revenue model</Typography>
          <Box
            sx={{
              px: "7px",
              py: "1px",
              borderRadius: "6px",
              backgroundColor: "rgba(212, 134, 85, 0.14)",
              color: ORANGE,
              fontSize: "11px",
              fontWeight: 600,
              lineHeight: "16px",
            }}
          >
            {vault.curator ? vault.curator : meta.name}
          </Box>
        </Box>

        <Typography
          component="div"
          sx={{
            fontSize: "16px",
            fontWeight: 500,
            lineHeight: 1.4,
            letterSpacing: "-0.01em",
            color: "#FFFFFF",
          }}
        >
          <Box component={Link} href={tokenPageHref} sx={chipSx}>
            <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="14px" />
            {vault.assetCode}
          </Box>{" "}
          {vault.protocol === "defindex" ? (
            <>
              deposits route automatically into{" "}
              <Tooltip
                title="DeFindex vaults allocate funds across Blend lending markets and Soroban yield adapters on Stellar."
                arrow
                placement="top"
              >
                <Box component="span" sx={dottedTermSx}>
                  yield strategies
                </Box>
              </Tooltip>{" "}
              managed by{" "}
              <Box component="span" sx={{ ...chipSx, cursor: "default" }}>
                {meta.logo && (
                  <Box component="img" src={meta.logo} alt="" sx={{ width: "13px", height: "13px", borderRadius: "3px", objectFit: "contain" }} />
                )}
                {meta.name}
              </Box>
              . Seidar tracks it from on-chain{" "}
              <Tooltip title="How much of the underlying asset one vault share redeems for." arrow placement="top">
                <Box component="span" sx={dottedTermSx}>
                  share price
                </Box>
              </Tooltip>
              .
            </>
          ) : (
            <>
              borrowers and liquidity venues pay this yield via{" "}
              <Box component="span" sx={{ ...chipSx, cursor: "default" }}>
                {meta.logo && (
                  <Box component="img" src={meta.logo} alt="" sx={{ width: "13px", height: "13px", borderRadius: "3px", objectFit: "contain" }} />
                )}
                {meta.name}
              </Box>
              {vault.curator ? ` curated by ${vault.curator}` : ""}. Seidar tracks it from{" "}
              <Tooltip
                title={
                  flatShares
                    ? "Rewards accrue separately while vault shares stay 1:1 with the deposited asset."
                    : "Realized return computed from the vault's on-chain share price and protocol feed."
                }
                arrow
                placement="top"
              >
                <Box component="span" sx={dottedTermSx}>
                  {flatShares ? "separate reward emissions" : "7-day share price"}
                </Box>
              </Tooltip>
              .
            </>
          )}
        </Typography>
      </Box>

      {/* Status pill bar */}
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            px: "9px",
            py: "3px",
            borderRadius: "9999px",
            backgroundColor: "rgba(255, 255, 255, 0.04)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            fontSize: "11.5px",
            fontWeight: 500,
            color: "rgba(255, 255, 255, 0.78)",
          }}
        >
          <Box sx={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: GREEN }} />
          {isOnChain ? "Measured on-chain" : "Curator reported"}
        </Box>

        {detail?.ownApy7d != null && !flatShares && (
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              px: "9px",
              py: "3px",
              borderRadius: "9999px",
              backgroundColor: "rgba(55, 174, 127, 0.10)",
              border: "1px solid rgba(55, 174, 127, 0.22)",
              fontSize: "11.5px",
              fontWeight: 500,
              color: GREEN,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            7D realized {pct(detail.ownApy7d)}
          </Box>
        )}

        {strategiesCount > 0 && (
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              px: "9px",
              py: "3px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255, 255, 255, 0.04)",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              fontSize: "11.5px",
              fontWeight: 500,
              color: "rgba(255, 255, 255, 0.65)",
            }}
          >
            {strategiesCount} {strategiesCount === 1 ? "strategy" : "strategies"}
          </Box>
        )}
      </Box>
    </BentoTile>
  );
}

/** Tile 6 (2 cols): Vault Risk assessment (Low → High) with 4-tier bar & white top-down pointer pin. */
export function RiskBentoTile({
  vault,
  hasHistory,
}: {
  vault: VaultListRow;
  hasHistory: boolean;
}) {
  const { score, tierIdx, intraRatio } = useMemo(() => {
    // Live transparent on-chain risk score (0 = lowest risk, 100 = highest risk):
    // TVL liquidity risk (0-35) + Withdrawal lockup risk (0-25) + History depth risk (0-20) + Status/APY source risk (0-20)
    const tvlRisk =
      vault.tvlUsd > 0
        ? Math.min(35, Math.max(4, Math.round(35 - (Math.log10(Math.max(100, vault.tvlUsd)) - 2) * 6.5)))
        : 35;
    const exitRisk = !vault.withdrawalDays ? 4 : vault.withdrawalDays <= 7 ? 14 : 24;
    const historyRisk = hasHistory ? 5 : 16;
    const statusRisk = vault.paused ? 20 : vault.apySource === "advertised" ? 9 : 3;
    const total = Math.max(0, Math.min(100, tvlRisk + exitRisk + historyRisk + statusRisk));
    const tier = total >= 75 ? 3 : total >= 50 ? 2 : total >= 25 ? 1 : 0;
    const tierStart = tier * 25;
    const ratio = Math.max(0.1, Math.min(0.9, (total - tierStart) / 25));
    return { score: total, tierIdx: tier, intraRatio: ratio };
  }, [vault.tvlUsd, vault.apySource, vault.withdrawalDays, vault.paused, hasHistory]);

  const TIERS = [
    { color: "#3CB96A", label: "Low" },
    { color: "#A3BE44", label: "Moderate" },
    { color: "#D48655", label: "Elevated" },
    { color: "#E85B5B", label: "High" },
  ];
  const activeTier = TIERS[tierIdx];

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "10px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <Tooltip
          title="Live on-chain risk level (Low to High) based on vault TVL liquidity, withdrawal exit terms, pause status, and tracked history."
          arrow
          placement="top"
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", width: "fit-content", cursor: "help" }}>
            <Typography sx={LABEL_SX}>Risk</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.36)" }} />
          </Box>
        </Tooltip>
        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
          <Typography sx={{ ...VALUE_SX, fontSize: "22px" }}>{activeTier.label}</Typography>
          <Typography
            sx={{
              fontSize: "12px",
              fontWeight: 500,
              color: "rgba(255,255,255,0.42)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {score}/100
          </Typography>
        </Box>
      </Box>

      {/* 4-tier bar (Low → High) with active expanded segment & white top-down pointer pin */}
      <Box
        role="img"
        aria-label={`Vault risk ${activeTier.label} (${score} out of 100)`}
        sx={{ display: "flex", alignItems: "center", gap: "5px", height: "34px", mt: "auto" }}
      >
        {TIERS.map((tier, idx) => {
          const isActive = idx === tierIdx;
          return (
            <Box
              key={tier.label}
              sx={{
                position: "relative",
                flex: isActive ? 1 : "0 0 18px",
                height: "30px",
                borderRadius: "7px",
                backgroundColor: tier.color,
                opacity: isActive ? 0.85 : 0.42,
                transition: "flex 200ms ease, opacity 200ms ease",
              }}
            >
              {isActive && (
                <Box
                  aria-hidden
                  sx={{
                    position: "absolute",
                    left: `${(intraRatio * 100).toFixed(1)}%`,
                    top: "-5px",
                    bottom: "0px",
                    transform: "translateX(-50%)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    pointerEvents: "none",
                  }}
                >
                  <svg width="10" height="8" viewBox="0 0 10 8" fill="none" style={{ flexShrink: 0 }}>
                    <path d="M1.2 0.8H8.8C9.3 0.8 9.6 1.4 9.2 1.8L5.5 6.8C5.2 7.2 4.8 7.2 4.5 6.8L0.8 1.8C0.4 1.4 0.7 0.8 1.2 0.8Z" fill="#FFFFFF" />
                  </svg>
                  <Box sx={{ width: "1.5px", flex: 1, backgroundColor: "#FFFFFF", mt: "-1px" }} />
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </BentoTile>
  );
}

/** Tile 7 (2 cols): Wrapping depth concentric curved dark arcs (Vault Share over Underlying Asset). */
export function WrappingDepthBentoTile({
  vault,
  detail,
  issuer,
  tokenPageHref,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  issuer: string | null;
  tokenPageHref: string;
}) {
  const meta = vaultProtocol(vault.protocol);
  const shareLabel = detail?.symbol || vault.name;

  return (
    <BentoTile sx={{ minHeight: "172px", p: 0, overflow: "hidden", justifyContent: "space-between" }}>
      <Box sx={{ px: "14px", pt: "14px", position: "relative", zIndex: 2 }}>
        <Tooltip
          title="Shows how many smart-contract wrapping layers sit between the vault share token you hold and the base underlying asset."
          arrow
          placement="top"
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", width: "fit-content", cursor: "help" }}>
            <Typography sx={LABEL_SX}>Wrapping depth</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.36)" }} />
          </Box>
        </Tooltip>
      </Box>

      {/* Concentric dark curved layers */}
      <Box sx={{ position: "relative", width: "100%", height: "112px", mt: "auto" }}>
        <svg
          viewBox="0 0 240 112"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
        >
          {/* Outer arc (vault wrapper layer) */}
          <path
            d="M -20 46 Q 120 12 260 46 L 260 116 L -20 116 Z"
            fill="#1B1B1B"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="1"
          />
          {/* Inner arc (underlying asset layer) */}
          <path
            d="M -10 82 Q 120 52 250 82 L 250 116 L -10 116 Z"
            fill="#242424"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />
        </svg>

        {/* Outer lane label: vault share token */}
        <Box
          sx={{
            position: "absolute",
            left: "50%",
            top: "38px",
            transform: "translateX(-50%)",
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            maxWidth: "88%",
            px: "8px",
            py: "3px",
            borderRadius: "9999px",
            zIndex: 2,
          }}
        >
          {meta.logo ? (
            <Box
              component="img"
              src={meta.logo}
              alt={meta.name}
              sx={{ width: "15px", height: "15px", borderRadius: "50%", objectFit: "contain", flexShrink: 0 }}
            />
          ) : (
            <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="15px" />
          )}
          <Typography
            noWrap
            sx={{
              fontSize: "11.5px",
              fontWeight: 600,
              color: "rgba(255,255,255,0.85)",
              letterSpacing: "0.01em",
            }}
          >
            {shareLabel}
          </Typography>
        </Box>

        {/* Inner lane label: underlying asset (clickable link to token page) */}
        <Box
          component={Link}
          href={tokenPageHref}
          sx={{
            position: "absolute",
            left: "50%",
            bottom: "12px",
            transform: "translateX(-50%)",
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            px: "9px",
            py: "3px",
            borderRadius: "9999px",
            textDecoration: "none",
            zIndex: 2,
            transition: "background-color 140ms ease",
            "&:hover": { backgroundColor: "rgba(255,255,255,0.08)" },
          }}
        >
          <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="16px" />
          <Typography
            noWrap
            sx={{
              fontSize: "12px",
              fontWeight: 600,
              color: "#FFFFFF",
            }}
          >
            {vault.assetCode}
          </Typography>
        </Box>
      </Box>
    </BentoTile>
  );
}

/** Tile 8 (3 cols): Tree-connector Contracts & Depositors card matching Discovered/Contracts tile. */
export function ContractsTreeBentoTile({
  vault,
  detail,
  detailLoading,
  onCopyAddress,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  detailLoading: boolean;
  onCopyAddress: (addr: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (key: string, addr: string) => {
    onCopyAddress(addr);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  };

  const children: { key: string; label: string; addr: string }[] = [
    { key: "asset", label: vault.assetCode, addr: vault.asset },
    ...(detail?.manager ? [{ key: "manager", label: "Manager", addr: detail.manager }] : []),
  ];

  const renderAddrLink = (key: string, addr: string) => (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        "&:hover .tree-copy-btn": { opacity: 1 },
      }}
    >
      <ButtonBase
        type="button"
        className="tree-copy-btn"
        aria-label={`Copy ${key} address`}
        onClick={() => handleCopy(key, addr)}
        sx={{
          width: "20px",
          height: "20px",
          borderRadius: "6px",
          color: copiedKey === key ? GREEN : "rgba(255,255,255,0.52)",
          opacity: copiedKey === key ? 1 : 0,
          transition: "opacity 130ms ease, color 130ms ease, background-color 130ms ease",
          "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,0.08)" },
        }}
      >
        {copiedKey === key ? (
          <CheckRoundedIcon sx={{ fontSize: "12px" }} />
        ) : (
          <ContentCopyOutlinedIcon sx={{ fontSize: "11.5px" }} />
        )}
      </ButtonBase>
      <Box
        component="a"
        href={`https://stellar.expert/explorer/public/contract/${addr}`}
        target="_blank"
        rel="noopener noreferrer"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "3px",
          fontSize: "12.5px",
          fontWeight: 500,
          color: BLUE,
          textDecoration: "none",
          fontVariantNumeric: "tabular-nums",
          "&:hover": { textDecoration: "underline" },
        }}
      >
        {shortAddr(addr)}
        <OpenInNewRoundedIcon sx={{ fontSize: "11px" }} />
      </Box>
    </Box>
  );

  return (
    <BentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "10px" }}>
      {/* Top summary row: Depositors */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "rgba(255,255,255,0.48)" }}>
          <GroupOutlinedIcon sx={{ fontSize: "13px" }} />
          <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.48)" }}>
            Depositors
          </Typography>
        </Box>
        <Typography
          sx={{
            fontSize: "12.5px",
            fontWeight: 600,
            color: "#FFFFFF",
            fontVariantNumeric: "tabular-nums",
            borderBottom: "1px dotted rgba(255,255,255,0.28)",
            pb: "1px",
          }}
        >
          <Shimmer on={detailLoading && detail?.depositors == null} width="2.5rem" height="0.95rem">
            {typeof detail?.depositors === "number" ? formatAmount(detail.depositors, 0) : "Live"}
          </Shimmer>
        </Typography>
      </Box>

      {/* Contract tree connector list */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
        {/* Root: Vault Contract */}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "rgba(255,255,255,0.52)", minWidth: 0 }}>
            <DescriptionOutlinedIcon sx={{ fontSize: "13px", flexShrink: 0 }} />
            <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>
              Contract
            </Typography>
          </Box>
          {renderAddrLink("vault", vault.address)}
        </Box>

        {/* Child rows with L-connector lines */}
        {children.map((child, idx) => {
          const isLast = idx === children.length - 1;
          return (
            <Box
              key={child.key}
              sx={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                pl: "15px",
              }}
            >
              {/* Tree branch connector */}
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  left: "5px",
                  top: idx === 0 ? "-5px" : "-6px",
                  bottom: isLast ? "50%" : "-4px",
                  width: "8px",
                  borderLeft: "1.5px solid rgba(255,255,255,0.20)",
                  borderBottom: isLast ? "1.5px solid rgba(255,255,255,0.20)" : "none",
                  borderBottomLeftRadius: isLast ? "6px" : 0,
                  pointerEvents: "none",
                  "&::after": !isLast
                    ? {
                        content: '""',
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: "50%",
                        borderTop: "1.5px solid rgba(255,255,255,0.20)",
                      }
                    : undefined,
                }}
              />
              <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "#FFFFFF" }}>
                {child.label}
              </Typography>
              {renderAddrLink(child.key, child.addr)}
            </Box>
          );
        })}
      </Box>
    </BentoTile>
  );
}

/** Tile 9 (1 col stacked): 2 half-height mini tiles (Perf. Fee + Water-Drop Withdrawal Liquidity). */
export function ExitTermsMiniStack({
  vault,
  perfFeeBps,
  detailLoading,
}: {
  vault: VaultListRow;
  perfFeeBps?: number;
  detailLoading: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const isInstant = !vault.withdrawalDays;
  const liqColor = isInstant ? GREEN : ORANGE;
  const filledBands = isInstant ? 4 : vault.withdrawalDays! <= 7 ? 2 : 1;

  const miniSx = {
    borderRadius: "16px",
    backgroundColor: "#141414",
    border: "1px solid rgba(255, 255, 255, 0.08)",
    p: "8px 6px",
    minHeight: "82px",
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "4px",
    textAlign: "center",
  } as const;

  const bands = [
    { y: 18.2, h: 3.8 },
    { y: 14.2, h: 2.8 },
    { y: 10.4, h: 2.6 },
    { y: 2.0, h: 7.2 },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0, flex: 1 }}>
      {/* Top half: Performance Fee */}
      <Tooltip title="Vault performance / management fee charged on generated yield." arrow placement="top">
        <Box sx={{ ...miniSx, cursor: "help" }}>
          <PercentRoundedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.44)" }} />
          <Typography sx={{ fontSize: "11px", fontWeight: 500, color: "rgba(255,255,255,0.44)", lineHeight: 1.2 }}>
            Fee
          </Typography>
          <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            <Shimmer on={detailLoading && perfFeeBps == null} width="2.2rem" height="0.9rem">
              {perfFeeBps != null ? `${(perfFeeBps / 100).toFixed(1)}%` : "0.0%"}
            </Shimmer>
          </Typography>
        </Box>
      </Tooltip>

      {/* Bottom half: Withdrawal Liquidity Drop */}
      <Tooltip
        title={isInstant ? "Shares can be redeemed immediately on-chain." : `Withdrawals settle after a ${vault.withdrawalDays}-day queue.`}
        arrow
        placement="top"
      >
        <Box sx={{ ...miniSx, cursor: "help" }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <defs>
              <clipPath id={`${uid}-drop`}>
                <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />
              </clipPath>
            </defs>
            <g clipPath={`url(#${uid}-drop)`}>
              {bands.map((b, i) => (
                <rect
                  key={i}
                  x="4"
                  y={b.y}
                  width="16"
                  height={b.h}
                  fill={liqColor}
                  opacity={i < filledBands ? 1 : 0.16}
                />
              ))}
            </g>
            <path
              d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"
              stroke={liqColor}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <Typography sx={{ fontSize: "11px", fontWeight: 500, color: "rgba(255,255,255,0.44)", lineHeight: 1.2 }}>
            Exit
          </Typography>
          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: liqColor, lineHeight: 1.2 }} noWrap>
            {withdrawalText(vault)}
          </Typography>
        </Box>
      </Tooltip>
    </Box>
  );
}
