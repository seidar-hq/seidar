"use client";

import { memo, useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import DataTable, { type Column } from "@/components/common/DataTable";
import { StickyCardCap } from "@/components/common/SectionCard";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import TxDialog from "@/components/tx/TxDialog";
import { formatAmount, formatUsd } from "@/lib/format";
import { runBuilt, type TxStep } from "@/lib/tx";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { AssetStack, RowAction, StatusPill } from "./EarnUI";
import { EarnMobileMetricStrip } from "./EarnMobileChrome";
import LendDirectory, { type LendIndexMode } from "./LendDirectory";
import { buildApyHistogram } from "./apyHistogram";
import { canLeverage, leverageSpokes, maxLeverage } from "./leverage";
import {
  LEND_PROTOCOLS,
  actionBlock,
  blndApr,
  borrowHref,
  compactUsd,
  groupPools,
  marketDisplayName,
  marketHref,
  marketStatus,
  multiplyHref,
  pct,
  poolHref,
  supplyHref,
  useBlndPrice,
  useLendMarkets,
  useLendPositions,
  type LendPool,
  type LendProtocol,
  type Market,
  type UserLeg,
} from "./lendData";

const TYPE_TITLE_XS = {
  fontSize: "24px",
  lineHeight: 1,
  fontWeight: 500,
  letterSpacing: "-0.03em",
  fontVariantNumeric: "tabular-nums",
} as const;

const TYPE_BODY_S = {
  fontSize: "15px",
  lineHeight: "20px",
  fontWeight: 500,
  letterSpacing: "0.011em",
} as const;

const TYPE_BODY_XS = {
  fontSize: "13px",
  lineHeight: "18px",
  fontWeight: 500,
  letterSpacing: 0,
} as const;

const DELTA_DOWN = "#E85B5B";
const DELTA_UP = "#37AE7F";
const PIE_COLORS = ["#5C84FF", "#37AE7F", "#E8925C"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const inlinePillSx = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  height: "28px",
  px: "10px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.03)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  verticalAlign: "middle",
  whiteSpace: "nowrap",
} as const;

const healthColor = (h: number | null | undefined) => (h == null ? "grey.200" : h < 1.1 ? "error.main" : h < 1.5 ? "orange.main" : "green.main");

function fmtDay(t: number): string {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? "" : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function ProtocolSharePie({ shares }: { shares: number[] }) {
  const total = shares.reduce((s, v) => s + v, 0);
  if (total <= 0) {
    return (
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="7" fill="rgba(255,255,255,0.22)" />
      </svg>
    );
  }
  let acc = -Math.PI / 2;
  const cx = 8;
  const cy = 8;
  const r = 7;
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden style={{ flexShrink: 0 }}>
      {shares.map((val, idx) => {
        const frac = val / total;
        if (frac <= 0) return null;
        if (frac >= 0.999) {
          return <circle key={idx} cx={cx} cy={cy} r={r} fill={PIE_COLORS[idx % PIE_COLORS.length]} />;
        }
        const start = acc;
        const end = acc + frac * Math.PI * 2;
        acc = end;
        const x1 = cx + r * Math.cos(start);
        const y1 = cy + r * Math.sin(start);
        const x2 = cx + r * Math.cos(end);
        const y2 = cy + r * Math.sin(end);
        const large = frac > 0.5 ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
        return <path key={idx} d={d} fill={PIE_COLORS[idx % PIE_COLORS.length]} stroke="#121212" strokeWidth="0.7" />;
      })}
    </svg>
  );
}

/** Portals-style inline summary sentence matching Vaults & Pools index pages. */
const LendSummaryLine = memo(function LendSummaryLine({ markets, totalTvl, loading }: { markets: Market[]; totalTvl: number; loading: boolean }) {
  const { activeCount, shares, leader } = useMemo(() => {
    const byProto = new Map<LendProtocol, number>();
    for (const m of markets) {
      if (m.suppliedUsd > 0) byProto.set(m.protocol, (byProto.get(m.protocol) ?? 0) + m.suppliedUsd);
    }
    const ranked = [...byProto.entries()].sort((a, b) => b[1] - a[1]);
    const leadId = ranked[0]?.[0] ?? "blend";
    return {
      activeCount: ranked.length || 3,
      shares: ranked.length ? ranked.map(([, v]) => v) : [1],
      leader: LEND_PROTOCOLS[leadId],
    };
  }, [markets]);

  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: "5px",
        rowGap: "5px",
        ...TYPE_BODY_S,
        fontSize: { xs: "13.5px", sm: "14.5px" },
        lineHeight: { xs: "20px", sm: "21px" },
        color: "grey.200",
      }}
    >
      <Box component="span" sx={{ ...inlinePillSx, height: { xs: "24px", sm: "26px" }, px: { xs: "8px", sm: "10px" } }}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ opacity: 0.72 }}>
          <path d="M2.5 6.4L8 3L13.5 6.4M4.2 6.4V11.8M8 6.4V11.8M11.8 6.4V11.8M2.5 12.5H13.5" />
        </svg>
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
          Lend &amp; Borrow
        </Box>
      </Box>

      <Box component="span">Holds</Box>

      <Box component="span" sx={{ color: "common.black", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
        <Shimmer on={loading} width="4.5rem" height="1.1rem">
          {compactUsd(totalTvl)}
        </Shimmer>
      </Box>

      <Box component="span">across</Box>

      <Box component="span" sx={{ ...inlinePillSx, height: { xs: "24px", sm: "26px" }, px: { xs: "8px", sm: "10px" }, backgroundColor: "#141414" }}>
        <ProtocolSharePie shares={shares} />
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
          {activeCount} {activeCount === 1 ? "protocol" : "protocols"}
        </Box>
      </Box>

      <Box component="span">, led by</Box>

      <Box component="span" sx={{ ...inlinePillSx, height: { xs: "24px", sm: "26px" }, px: { xs: "8px", sm: "10px" }, backgroundColor: "#141414" }}>
        <Box component="img" src={leader.logo} alt="" sx={{ width: "14px", height: "14px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 600, color: "common.black" }}>
          {leader.name}
        </Box>
      </Box>

      <Box component="span" sx={{ ml: "-4px" }}>
        .
      </Box>
    </Box>
  );
});

function computeLendTvlSeries(markets: Market[], totalTvl: number, assets: MarketAsset[]) {
  const assetByCode = new Map<string, MarketAsset>();
  for (const a of assets) {
    const k = a.code.toUpperCase();
    if (!assetByCode.has(k)) assetByCode.set(k, a);
  }
  const active = markets.filter((m) => m.suppliedUsd > 0);
  if (!active.length || totalTvl <= 0) {
    return { points: [] as { t: number; label: string; value: number }[], changePct: null as number | null };
  }
  let maxSparkLen = 0;
  for (const m of active) {
    const a = assetByCode.get(m.code.toUpperCase());
    if (a && a.spark.length > maxSparkLen) maxSparkLen = Math.min(8, a.spark.length);
  }
  let weightedDelta = 0;
  let covered = 0;
  for (const m of active) {
    const c = m.code.toUpperCase();
    const a = assetByCode.get(c);
    const ch = a?.change24h ?? (c === "USDC" || c === "PYUSD" || c === "EURC" ? 0 : null);
    if (ch != null && Number.isFinite(ch)) {
      weightedDelta += m.suppliedUsd * ch;
      covered += m.suppliedUsd;
    }
  }
  const pct24h = covered > 0 ? weightedDelta / covered : 0;

  if (maxSparkLen >= 2) {
    const now = Date.now();
    const out: { t: number; label: string; value: number }[] = [];
    for (let i = 0; i < maxSparkLen; i++) {
      let sum = 0;
      for (const m of active) {
        const a = assetByCode.get(m.code.toUpperCase());
        if (a && a.spark.length >= 2) {
          const sp = a.spark.slice(-maxSparkLen);
          const idx = Math.min(sp.length - 1, Math.round((i / (maxSparkLen - 1)) * (sp.length - 1)));
          const last = sp[sp.length - 1];
          const ratio = last > 0 ? sp[idx] / last : 1;
          sum += m.suppliedUsd * ratio;
        } else {
          sum += m.suppliedUsd;
        }
      }
      const dayTs = now - (maxSparkLen - 1 - i) * 86_400_000;
      out.push({ t: dayTs, label: i === maxSparkLen - 1 ? "Today" : fmtDay(dayTs), value: sum });
    }
    return { points: out, changePct: pct24h };
  }

  const now = Date.now();
  return {
    points: [
      { t: now - 86_400_000, label: "Earlier", value: totalTvl },
      { t: now, label: "Today", value: totalTvl },
    ],
    changePct: pct24h,
  };
}

/** Portals-style Tracked TVL baseline chart tile (matching Vaults & Pools). */
const TrackedLendTvlTile = memo(function TrackedLendTvlTile({
  markets,
  totalTvl,
  assets,
  loading,
  compact = false,
}: {
  markets: Market[];
  totalTvl: number;
  assets: MarketAsset[];
  loading: boolean;
  compact?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { points, changePct } = useMemo(
    () => computeLendTvlSeries(markets, totalTvl, assets),
    [markets, totalTvl, assets],
  );

  const W = 520;
  const H = 136;
  const values = points.map((p) => p.value);
  const startValue = values.length ? values[0] : totalTvl;
  const minVal = values.length ? Math.min(...values, startValue) : 0;
  const maxVal = values.length ? Math.max(...values, startValue) : 1;
  const rawSpan = maxVal - minVal;
  const padSpan = rawSpan > 0 ? rawSpan : Math.max(maxVal * 0.02, 1);
  const yLow = minVal - padSpan * 0.2;
  const yHigh = maxVal + padSpan * 0.22;
  const denom = Math.max(1e-6, yHigh - yLow);

  const bottomY = H - 16;
  const topY = 14;
  const plotH = bottomY - topY;
  const yOf = (val: number) => bottomY - Math.max(0, Math.min(1, (val - yLow) / denom)) * plotH;
  const baselineY = yOf(startValue);

  const coords = points.map((p, i) => ({
    x: points.length <= 1 ? W : (i / (points.length - 1)) * W,
    y: yOf(p.value),
    ...p,
  }));

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const baselineAreaPath = coords.length ? `${linePath} L${W},${baselineY.toFixed(1)} L0,${baselineY.toFixed(1)} Z` : "";
  const activePt = hoverIdx != null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const lastPt = coords.length ? coords[coords.length - 1] : null;

  const displayDeltaPct = activePt ? (startValue > 0 ? ((activePt.value - startValue) / startValue) * 100 : 0) : changePct;
  const displayLabel = activePt ? activePt.label : "today";
  const isDown = displayDeltaPct != null && displayDeltaPct < -0.004;
  const isUp = displayDeltaPct != null && displayDeltaPct > 0.004;
  const deltaColor = isDown ? DELTA_DOWN : isUp ? DELTA_UP : "rgba(255,255,255,0.55)";
  const deltaText = displayDeltaPct == null || !Number.isFinite(displayDeltaPct) ? null : `${Math.abs(displayDeltaPct).toFixed(2)}%`;
  const lastBelow = lastPt != null && lastPt.value < startValue - 1e-6;
  const activeBelow = activePt != null && activePt.value < startValue - 1e-6;

  return (
    <Box
      className={compact ? undefined : "seidar-card"}
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: compact ? "11.5rem" : "15rem",
        borderRadius: compact ? "18px" : "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? (compact ? "#0D0D0D" : t.palette.surfaceBg.section) : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ p: compact ? "14px 16px 2px" : "16px 18px 4px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem" }}>
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Typography sx={{ ...TYPE_BODY_S, fontSize: compact ? "13.5px" : "15px", color: "grey.200" }}>Tracked Supply TVL</Typography>
            {!compact && (
              <Tooltip title="Total supplied liquidity across Blend, XOXNO, and Precept markets on Stellar." arrow placement="top">
                <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.4)", cursor: "help" }} />
              </Tooltip>
            )}
          </Box>
          <Typography sx={{ ...TYPE_TITLE_XS, fontSize: compact ? "22px" : "26px", fontWeight: 600, color: "common.black" }}>
            <Shimmer on={loading} width="6.5rem" height="1.65rem">
              {activePt ? compactUsd(activePt.value) : compactUsd(totalTvl)}
            </Shimmer>
          </Typography>
        </Box>

        {!loading && deltaText != null && (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", pt: "2px", flexShrink: 0 }}>
            <Box
              component="span"
              aria-hidden
              sx={{
                width: "16px",
                height: "16px",
                borderRadius: "50%",
                backgroundColor: deltaColor,
                color: "#141414",
                display: "grid",
                placeItems: "center",
                fontSize: "12px",
                fontWeight: 800,
                lineHeight: 1,
              }}
            >
              {isDown ? "−" : isUp ? "+" : "•"}
            </Box>
            <Typography component="span" sx={{ fontSize: "15px", fontWeight: 600, color: deltaColor, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
              {deltaText}
            </Typography>
            <Typography component="span" sx={{ fontSize: "14px", fontWeight: 500, color: "grey.200", lineHeight: 1.2, whiteSpace: "nowrap" }}>
              {displayLabel}
            </Typography>
          </Box>
        )}
      </Box>

      <Box sx={{ width: "100%", height: compact ? "6.25rem" : "9rem", position: "relative", mt: "auto" }} onMouseLeave={() => setHoverIdx(null)}>
        {coords.length > 1 && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            style={{ display: "block" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const hoverX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * W;
              let bestIdx = 0;
              let bestDist = Infinity;
              for (let i = 0; i < coords.length; i++) {
                const dist = Math.abs(coords[i].x - hoverX);
                if (dist < bestDist) {
                  bestDist = dist;
                  bestIdx = i;
                }
              }
              setHoverIdx(bestIdx);
            }}
          >
            <defs>
              <linearGradient id="seidarLendTvlGradUp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_UP} stopOpacity="0.30" />
                <stop offset="100%" stopColor={DELTA_UP} stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="seidarLendTvlGradDown" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_DOWN} stopOpacity="0.02" />
                <stop offset="100%" stopColor={DELTA_DOWN} stopOpacity="0.30" />
              </linearGradient>
              <clipPath id="seidarLendTvlClipAbove">
                <rect x="0" y="0" width={W} height={Math.max(0, baselineY)} />
              </clipPath>
              <clipPath id="seidarLendTvlClipBelow">
                <rect x="0" y={baselineY} width={W} height={Math.max(0, H - baselineY)} />
              </clipPath>
            </defs>

            <line x1={0} x2={W} y1={baselineY} y2={baselineY} stroke="rgba(255,255,255,0.24)" strokeWidth="1" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />

            <g clipPath="url(#seidarLendTvlClipAbove)">
              <path d={baselineAreaPath} fill="url(#seidarLendTvlGradUp)" />
              <path d={linePath} fill="none" stroke={DELTA_UP} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            </g>

            <g clipPath="url(#seidarLendTvlClipBelow)">
              <path d={baselineAreaPath} fill="url(#seidarLendTvlGradDown)" />
              <path d={linePath} fill="none" stroke={DELTA_DOWN} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            </g>

            {lastPt && !activePt && <circle cx={lastPt.x - 2} cy={lastPt.y} r="3" fill={lastBelow ? DELTA_DOWN : DELTA_UP} />}
            {activePt && (
              <>
                <line x1={activePt.x} x2={activePt.x} y1={0} y2={H} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
                <circle cx={activePt.x} cy={activePt.y} r="4" fill={activeBelow ? DELTA_DOWN : DELTA_UP} stroke="#141414" strokeWidth="2" />
              </>
            )}
          </svg>
        )}
      </Box>
    </Box>
  );
});

/** Portals-style Weighted APY histogram tile (adapts to Supply / Borrow mode). */
const WeightedLendApyTile = memo(function WeightedLendApyTile({
  markets,
  blndPx,
  mode,
  loading,
  compact = false,
}: {
  markets: Market[];
  blndPx: number | null;
  mode: LendIndexMode;
  loading: boolean;
  compact?: boolean;
}) {
  const [activeBar, setActiveBar] = useState<number | null>(null);
  const isBorrow = mode === "borrow";

  const { weightedApy, buckets, minApy, maxApy, markerPct } = useMemo(() => {
    let wSum = 0;
    let wDenom = 0;
    const vals: number[] = [];
    for (const m of markets) {
      if (isBorrow) {
        if (!m.canBorrow || m.borrowApy == null || m.borrowedUsd < 100) continue;
        const r = Math.max(0, m.borrowApy - (blndApr(m, "borrow", blndPx) ?? 0));
        if (!Number.isFinite(r) || r > 250) continue;
        wSum += m.borrowedUsd * r;
        wDenom += m.borrowedUsd;
        vals.push(r);
      } else {
        if (m.supplyApy == null || m.suppliedUsd < 1_000) continue;
        const r = m.supplyApy + (blndApr(m, "supply", blndPx) ?? 0);
        if (!Number.isFinite(r) || r < 0 || r > 250) continue;
        wSum += m.suppliedUsd * r;
        wDenom += m.suppliedUsd;
        vals.push(r);
      }
    }
    const avg = wDenom > 0 ? wSum / wDenom : null;
    return { weightedApy: avg, ...buildApyHistogram(vals, avg, 12) };
  }, [markets, blndPx, isBorrow]);

  const hovered = activeBar != null && buckets[activeBar] ? buckets[activeBar] : null;
  const barHue = isBorrow ? "#5C84FF" : "#37AE7F";

  return (
    <Box
      className={compact ? undefined : "seidar-card"}
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: compact ? "11.5rem" : "15rem",
        p: compact ? "14px 16px 12px" : "16px 18px 14px",
        borderRadius: compact ? "18px" : "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? (compact ? "#0D0D0D" : t.palette.surfaceBg.section) : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Typography sx={{ ...TYPE_BODY_S, fontSize: compact ? "13.5px" : "15px", color: "grey.200" }}>
            {hovered ? `${hovered.count} ${hovered.count === 1 ? "market" : "markets"}` : isBorrow ? "Weighted Borrow" : "Weighted Supply"}
          </Typography>
          {!hovered && !compact && (
            <Tooltip
              title={
                isBorrow
                  ? "Debt-weighted average borrow APY across active lending markets (net of BLND offsets)."
                  : "TVL-weighted average supply APY across active lending markets ($1K+ supplied, incl. BLND)."
              }
              arrow
              placement="top"
            >
              <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.4)", cursor: "help" }} />
            </Tooltip>
          )}
        </Box>
        <Typography sx={{ ...TYPE_TITLE_XS, fontSize: compact ? "22px" : "26px", fontWeight: 600, color: "common.black", whiteSpace: "nowrap" }}>
          <Shimmer on={loading} width="5rem" height="1.65rem">
            {hovered ? hovered.label : weightedApy != null ? `${weightedApy.toFixed(2)}%` : "—"}
          </Shimmer>
        </Typography>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", mt: "auto" }}>
        <Box sx={{ position: "relative", pt: "12px" }}>
          {markerPct != null && (
            <Box
              aria-hidden
              sx={{
                position: "absolute",
                left: `${markerPct.toFixed(1)}%`,
                top: 0,
                bottom: "-26px",
                transform: "translateX(-50%)",
                pointerEvents: "none",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                zIndex: 2,
              }}
            >
              <Box sx={{ width: 0, height: 0, borderLeft: "4px solid transparent", borderRight: "4px solid transparent", borderTop: "6px solid rgba(255,255,255,0.55)", mb: "2px" }} />
              <Box sx={{ flex: 1, width: "1px", borderLeft: "1px dashed rgba(255,255,255,0.34)" }} />
            </Box>
          )}

          <Box
            onMouseLeave={() => setActiveBar(null)}
            sx={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0, 1fr)", columnGap: "5px", alignItems: "end", height: compact ? "4.75rem" : "6.5rem" }}
          >
            {buckets.map((b, i) => {
              const isHovering = hovered !== null;
              const isActive = activeBar === i;
              const hasData = b.count > 0;
              return (
                <Box key={i} onMouseEnter={() => setActiveBar(i)} sx={{ height: "100%", display: "flex", alignItems: "flex-end", cursor: "pointer" }}>
                  <Box
                    sx={{
                      width: "100%",
                      height: `${b.heightPct}%`,
                      minHeight: "7px",
                      borderRadius: "9999px",
                      backgroundImage: hasData
                        ? `linear-gradient(to bottom, ${barHue} 0%, color-mix(in srgb, ${barHue} 58%, transparent) 65%, color-mix(in srgb, ${barHue} 18%, transparent) 100%)`
                        : `linear-gradient(to bottom, color-mix(in srgb, ${barHue} 32%, transparent) 0%, color-mix(in srgb, ${barHue} 14%, transparent) 100%)`,
                      opacity: isHovering && !isActive ? 0.35 : 1,
                      filter: isHovering && !isActive ? "grayscale(0.65)" : "none",
                      transition: "opacity 150ms ease-out, filter 150ms ease-out, height 220ms ease",
                    }}
                  />
                </Box>
              );
            })}
          </Box>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", position: "relative", zIndex: 1 }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {minApy != null ? `${minApy.toFixed(1)}%` : "—"}
          </Typography>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {maxApy != null ? `${maxApy.toFixed(1)}%` : "—"}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
});

type PoolPos = {
  key: string;
  kind: "supply" | "borrow" | "collateral";
  wallet: string;
  pool: LendPool | null;
  protocol: LendProtocol;
  poolId: string;
  accountId?: string;
  supplyContract?: string;
  supplyCode?: string;
  legs: UserLeg[];
  supUsd: number;
  debtUsd: number;
  health: number | null;
  netApy: number | null;
  blnd: number;
};

export default function LendBorrow() {
  const router = useRouter();
  const { activeWallet, portfolioAddresses, portfolioWallets, openConnectModal } = useWallet();
  const { markets, loading } = useLendMarkets();
  const { assets } = useMarketAssets();
  const positions = useLendPositions(portfolioAddresses);
  const blndPx = useBlndPrice();
  const posBusy = positions.refreshing;
  const posFirstLoad = positions.loading && positions.legs.length === 0 && portfolioAddresses.length > 0;

  const [lendMode, setLendMode] = useState<LendIndexMode>("supply");
  const [showPositions, setShowPositions] = useState(false);
  const [claim, setClaim] = useState<{ steps: TxStep[]; error: string | null; open: boolean }>({ steps: [], error: null, open: false });

  const pools = useMemo(() => groupPools(markets).filter((p) => p.suppliedUsd >= 1 || (p.status ?? 0) < 6), [markets]);
  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const walletName = (a: string) => {
    const w = portfolioWallets.find((x) => x.address === a);
    return w ? walletLabel(w) : a.slice(0, 6);
  };

  const positionByMarket = useMemo(() => {
    const map = new Map<string, { suppliedUsd: number; borrowedUsd: number }>();
    for (const l of positions.legs) {
      if (l.suppliedUsd <= 0.01 && l.borrowedUsd <= 0.01 && l.supplied <= 0 && l.borrowed <= 0 && l.lent <= 0) continue;
      const key = `${l.protocol}:${l.pool}:${l.contract}`;
      const prev = map.get(key) ?? { suppliedUsd: 0, borrowedUsd: 0 };
      prev.suppliedUsd += l.suppliedUsd;
      prev.borrowedUsd += l.borrowedUsd;
      map.set(key, prev);
    }
    return map;
  }, [positions.legs]);

  // User positions:
  // - Blend / Precept: split Earn-only supplies (l.lent, isolated from debt) into per-asset Supply rows,
  //   and group shared collateral + debt in the same pool into 1 Borrow/Collateral account row.
  // - XOXNO: 1 row per isolated accountId.
  const mine = useMemo<PoolPos[]>(() => {
    const out: PoolPos[] = [];
    const byPoolAccount = new Map<string, PoolPos>();

    for (const l of positions.legs) {
      if (l.suppliedUsd <= 0.01 && l.borrowedUsd <= 0.01 && l.supplied <= 0 && l.borrowed <= 0 && l.lent <= 0) continue;
      const p = pools.find((x) => x.protocol === l.protocol && x.pool === l.pool) ?? null;

      if (l.protocol === "blend" || l.protocol === "precept") {
        const totalTok = l.supplied + l.lent;
        const lentFrac = totalTok > 0 ? l.lent / totalTok : 0;
        const lentUsd = l.suppliedUsd * lentFrac;
        const collUsd = l.suppliedUsd - lentUsd;

        if (l.lent > 0 && lentUsd > 0.01) {
          const m = p?.markets.find((x) => x.contract === l.contract);
          const supApy = m?.supplyApy != null ? m.supplyApy + (blndApr(m, "supply", blndPx) ?? 0) : null;
          out.push({
            key: `earn|${l.wallet}|${l.protocol}|${l.pool}|${l.contract}`,
            kind: "supply",
            wallet: l.wallet,
            pool: p,
            protocol: l.protocol,
            poolId: l.pool,
            supplyContract: l.contract,
            supplyCode: l.code,
            legs: [{ ...l, supplied: 0, borrowed: 0, borrowedUsd: 0, suppliedUsd: lentUsd }],
            supUsd: lentUsd,
            debtUsd: 0,
            health: null,
            netApy: supApy,
            blnd: 0,
          });
        }

        if (l.supplied > 0 || collUsd > 0.01 || l.borrowed > 0 || l.borrowedUsd > 0.01) {
          const key = `acct|${l.wallet}|${l.protocol}|${l.pool}`;
          let r = byPoolAccount.get(key);
          if (!r) {
            r = {
              key,
              kind: "collateral",
              wallet: l.wallet,
              pool: p,
              protocol: l.protocol,
              poolId: l.pool,
              legs: [],
              supUsd: 0,
              debtUsd: 0,
              health: positions.pools[l.wallet]?.[l.pool]?.healthFactor ?? null,
              netApy: null,
              blnd: l.protocol === "blend" ? (positions.pools[l.wallet]?.[l.pool]?.claimableBlnd ?? 0) : 0,
            };
            byPoolAccount.set(key, r);
          }
          r.legs.push({ ...l, lent: 0, suppliedUsd: collUsd });
          r.supUsd += collUsd;
          r.debtUsd += l.borrowedUsd;
        }
        continue;
      }

      // XOXNO: 1 isolated row per accountId
      const key = `xoxno|${l.wallet}|${l.pool}|${l.xoxno?.accountId ?? ""}`;
      let r = byPoolAccount.get(key);
      if (!r) {
        r = {
          key,
          kind: "supply",
          wallet: l.wallet,
          pool: p,
          protocol: l.protocol,
          poolId: l.pool,
          accountId: l.xoxno?.accountId,
          legs: [],
          supUsd: 0,
          debtUsd: 0,
          health: positions.xoxnoHealth[l.wallet] ?? null,
          netApy: null,
          blnd: 0,
        };
        byPoolAccount.set(key, r);
      }
      r.legs.push(l);
      r.supUsd += l.suppliedUsd;
      r.debtUsd += l.borrowedUsd;
    }

    for (const r of byPoolAccount.values()) {
      r.kind = r.debtUsd > 0.01 ? "borrow" : r.protocol === "xoxno" ? "supply" : "collateral";
      const mk = (c: string) => r.pool?.markets.find((m) => m.contract === c);
      const earn = r.legs.reduce((a, l) => {
        const m = mk(l.contract);
        const sRate = m?.supplyApy != null ? m.supplyApy + (blndApr(m, "supply", blndPx) ?? 0) : 0;
        const bRate = m?.borrowApy != null ? Math.max(0, m.borrowApy - (blndApr(m, "borrow", blndPx) ?? 0)) : 0;
        return a + l.suppliedUsd * sRate - l.borrowedUsd * bRate;
      }, 0);
      const net = r.supUsd - r.debtUsd;
      r.netApy = net > 0.01 ? earn / net : null;
      out.push(r);
    }

    return out.sort((a, b) => b.supUsd - a.supUsd);
  }, [positions.legs, positions.pools, positions.xoxnoHealth, pools, blndPx]);

  const rewards = useMemo(() => {
    const out: { wallet: string; pool: string; name: string; blnd: number }[] = [];
    for (const [wallet, byPool] of Object.entries(positions.pools))
      for (const [pool, info] of Object.entries(byPool))
        if (info.claimableBlnd > 0.0001) out.push({ wallet, pool, name: pools.find((p) => p.pool === pool)?.name ?? `${pool.slice(0, 6)}…`, blnd: info.claimableBlnd });
    return out.sort((a, b) => b.blnd - a.blnd);
  }, [positions.pools, pools]);

  const runClaim = async (pool: string) => {
    if (!activeWallet) return;
    setClaim({ steps: [{ key: "s0", label: "Claim BLND rewards", status: "building" }], error: null, open: true });
    try {
      await runBuilt("/api/lending/claim", { from: activeWallet.address, pool }, activeWallet, (steps) => setClaim((c) => ({ ...c, steps })));
    } catch (e) {
      setClaim((c) => ({ ...c, error: e instanceof Error ? e.message : String(e) }));
    }
  };

  const totalSupplied = useMemo(() => markets.reduce((s, m) => s + m.suppliedUsd, 0), [markets]);

  // Right side card: Top 5 markets adapting to active Supply / Borrow / Multiply mode
  const topMarkets = useMemo(() => {
    if (lendMode === "borrow") {
      return [...markets]
        .filter((m) => m.availableUsd >= 5_000 && m.borrowApy != null && !actionBlock(m, "borrow"))
        .map((m) => ({
          m,
          metric: Math.max(0, (m.borrowApy ?? 0) - (blndApr(m, "borrow", blndPx) ?? 0)),
          text: pct(Math.max(0, (m.borrowApy ?? 0) - (blndApr(m, "borrow", blndPx) ?? 0))),
          sub: `${m.code} · ${compactUsd(m.availableUsd)} avail`,
        }))
        .sort((a, b) => a.metric - b.metric)
        .slice(0, 5);
    }
    if (lendMode === "multiply") {
      return [...markets]
        .filter((m) => canLeverage(m, markets) && !actionBlock(m, "leverage"))
        .map((m) => {
          const longSpokes = leverageSpokes(m, markets, "long");
          let best = 0;
          for (const s of longSpokes) {
            const cLtv = m.protocol === "blend" ? (m.ltvPct ?? 0) / 100 : (m.xoxno?.spokes.find((x) => x.spokeId === s.spokeId)?.ltvBps ?? 0) / 10_000;
            for (const d of s.options) {
              const lev = maxLeverage(cLtv * (d.protocol === "blend" ? (d.lFactor ?? 0) : 1));
              if (lev > best) best = lev;
            }
          }
          return {
            m,
            metric: best,
            text: best > 1.1 ? `${best.toFixed(1)}x` : "—",
            sub: `${m.code} · ${compactUsd(m.suppliedUsd)}`,
          };
        })
        .filter((x) => x.metric > 1.1)
        .sort((a, b) => b.metric - a.metric || b.m.suppliedUsd - a.m.suppliedUsd)
        .slice(0, 5);
    }
    return [...markets]
      .filter((m) => m.suppliedUsd >= 25_000 && m.supplyApy != null && !actionBlock(m, "supply"))
      .map((m) => {
        const eff = (m.supplyApy ?? 0) + (blndApr(m, "supply", blndPx) ?? 0);
        return {
          m,
          metric: eff,
          text: pct(eff),
          sub: `${m.code} · ${compactUsd(m.suppliedUsd)}`,
        };
      })
      .sort((a, b) => b.metric - a.metric)
      .slice(0, 5);
  }, [markets, blndPx, lendMode]);

  const openMarket = useCallback(
    (m: Market, mode: LendIndexMode, pair?: { collateral?: Market; debt?: Market }) => {
      if (mode === "borrow") {
        if (pair?.collateral) {
          router.push(borrowHref(pair.collateral, pair.debt));
        } else {
          router.push(marketHref(m, "borrow"));
        }
        return;
      }
      if (mode === "multiply") {
        router.push(multiplyHref(pair?.collateral ?? m, pair?.debt, { side: "long" }));
        return;
      }
      router.push(supplyHref(m));
    },
    [router],
  );

  const openPos = useCallback(
    (r: PoolPos) => {
      const poolMkts = r.pool?.markets ?? [];
      if (r.kind === "supply" && r.supplyContract) {
        const supMkt = poolMkts.find((m) => m.contract === r.supplyContract);
        if (supMkt) {
          router.push(supplyHref(supMkt, { account: r.accountId }));
          return;
        }
      }
      const supLeg = [...r.legs].filter((l) => l.suppliedUsd > 0 || l.supplied > 0 || l.lent > 0).sort((a, b) => b.suppliedUsd - a.suppliedUsd)[0];
      const debtLeg = [...r.legs].filter((l) => l.borrowedUsd > 0 || l.borrowed > 0).sort((a, b) => b.borrowedUsd - a.borrowedUsd)[0];
      const supMkt = supLeg ? poolMkts.find((m) => m.contract === supLeg.contract) : undefined;
      const debtMkt = debtLeg ? poolMkts.find((m) => m.contract === debtLeg.contract) : undefined;
      if (debtMkt && supMkt) {
        router.push(borrowHref(supMkt, debtMkt, { action: "repay", account: r.accountId }));
        return;
      }
      if (supMkt) {
        router.push(supplyHref(supMkt, { account: r.accountId }));
        return;
      }
      router.push(poolHref({ protocol: r.protocol, pool: r.poolId }, { account: r.accountId }));
    },
    [router],
  );

  const posCols: Column<PoolPos>[] = [
    {
      id: "pool",
      header: "Position",
      cell: (r) => {
        const poolMkts = r.pool?.markets ?? [];
        const activeLegMarkets = r.legs
          .map((l) => poolMkts.find((m) => m.contract === l.contract))
          .filter((m): m is Market => Boolean(m));
        const collCodes = [...new Set(r.legs.filter((l) => l.suppliedUsd > 0.01 || l.supplied > 0).map((l) => l.code))];
        const debtCodes = [...new Set(r.legs.filter((l) => l.borrowedUsd > 0.01 || l.borrowed > 0).map((l) => l.code))];
        const pairSummary =
          r.kind === "supply" && r.supplyCode
            ? r.supplyCode
            : debtCodes.length > 0 && collCodes.length > 0
              ? `${collCodes.join(", ")} → ${debtCodes.join(", ")}`
              : collCodes.length > 0
                ? collCodes.join(", ")
                : null;
        const kindBadge =
          r.kind === "borrow"
            ? { label: "Borrow", color: "#8BAEFF", bg: "rgba(92, 132, 255, 0.16)", border: "rgba(92, 132, 255, 0.34)" }
            : r.kind === "collateral"
              ? { label: "Collateral", color: DELTA_UP, bg: "rgba(55, 174, 127, 0.14)", border: "rgba(55, 174, 127, 0.34)" }
              : { label: "Supply", color: DELTA_UP, bg: "rgba(55, 174, 127, 0.14)", border: "rgba(55, 174, 127, 0.34)" };

        return r.pool ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
            {r.kind === "supply" && r.supplyContract ? (
              <TokenLogo
                code={r.supplyCode ?? "?"}
                issuer={activeLegMarkets[0]?.issuer}
                contract={r.supplyContract}
                src={activeLegMarkets[0]?.xoxno?.logoUrl}
                size="2rem"
              />
            ) : (
              <AssetStack markets={activeLegMarkets.length ? activeLegMarkets : r.pool.markets} max={3} size="1.85rem" />
            )}
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "common.black", minWidth: 0 }} noWrap>
                  {r.kind === "supply" && r.supplyCode ? `${r.supplyCode} · ${r.pool.name}` : r.pool.name}
                </Typography>
                <Box
                  component="span"
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    height: "19px",
                    px: "7px",
                    borderRadius: "9999px",
                    fontSize: "10.5px",
                    fontWeight: 600,
                    color: kindBadge.color,
                    backgroundColor: kindBadge.bg,
                    border: `1px solid ${kindBadge.border}`,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {kindBadge.label}
                </Box>
                <StatusPill info={marketStatus(r.pool.status)} small />
              </Box>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                {[
                  LEND_PROTOCOLS[r.protocol].name,
                  r.kind !== "supply" ? pairSummary : null,
                  r.accountId ? `Position #${r.accountId}` : null,
                  multi ? walletName(r.wallet) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
            </Box>
          </Box>
        ) : (
          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{r.poolId.slice(0, 8)}…</Typography>
        );
      },
    },
    {
      id: "supplied",
      header: "Supplied",
      cell: (r) => (
        <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
          <Shimmer on={posBusy} width="4rem">
            {r.supUsd > 0.01 ? formatUsd(r.supUsd) : "$0.00"}
          </Shimmer>
        </Typography>
      ),
      sortValue: (r) => r.supUsd,
    },
    {
      id: "borrowed",
      header: "Borrowed",
      cell: (r) => (
        <Typography sx={{ ...TYPE_BODY_S, color: r.debtUsd > 0.01 ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }}>
          <Shimmer on={posBusy} width="4rem">
            {r.debtUsd > 0.01 ? formatUsd(r.debtUsd) : "No debt"}
          </Shimmer>
        </Typography>
      ),
      sortValue: (r) => r.debtUsd,
    },
    {
      id: "net",
      header: "Net APY",
      cell: (r) => (
        <Typography sx={{ ...TYPE_BODY_S, color: r.netApy != null && r.netApy < 0 ? DELTA_DOWN : DELTA_UP, fontVariantNumeric: "tabular-nums" }}>
          {pct(r.netApy)}
        </Typography>
      ),
      sortValue: (r) => r.netApy,
    },
    {
      id: "health",
      header: "Safety",
      cell: (r) => (
        <Box
          component="span"
          sx={{
            display: "inline-flex",
            px: "9px",
            py: "3px",
            borderRadius: "9999px",
            fontSize: "12.5px",
            fontWeight: 600,
            color: r.debtUsd > 0.01 ? healthColor(r.health) : "grey.200",
            backgroundColor: "overlay.white08",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {r.kind === "supply"
            ? "Isolated"
            : r.debtUsd > 0.01
              ? r.health != null
                ? `HF ${r.health.toFixed(2)}`
                : "N/A"
              : "No debt"}
        </Box>
      ),
      sortValue: (r) => r.health,
    },
    {
      id: "action",
      header: "",
      align: "right",
      cell: (r) => <RowAction label="Manage" onClick={() => openPos(r)} />,
    },
  ];

  const mobileLendMetrics = useMemo(() => {
    const isBorrow = lendMode === "borrow";
    let wSum = 0;
    let wDenom = 0;
    const vals: number[] = [];
    for (const m of markets) {
      if (isBorrow) {
        if (!m.canBorrow || m.borrowApy == null || m.borrowedUsd < 100) continue;
        const r = Math.max(0, m.borrowApy - (blndApr(m, "borrow", blndPx) ?? 0));
        if (!Number.isFinite(r) || r > 250) continue;
        wSum += m.borrowedUsd * r;
        wDenom += m.borrowedUsd;
        vals.push(r);
      } else {
        if (m.supplyApy == null || m.suppliedUsd < 1_000) continue;
        const r = m.supplyApy + (blndApr(m, "supply", blndPx) ?? 0);
        if (!Number.isFinite(r) || r < 0 || r > 250) continue;
        wSum += m.suppliedUsd * r;
        wDenom += m.suppliedUsd;
        vals.push(r);
      }
    }
    const weightedApy = wDenom > 0 ? wSum / wDenom : null;
    const hist = buildApyHistogram(vals, weightedApy, 8);
    const barHeights = hist.buckets.map((b) => b.heightPct);
    const tvlRes = computeLendTvlSeries(markets, totalSupplied, assets);
    const tvlVals = tvlRes.points.map((p) => p.value).filter((v) => Number.isFinite(v) && v > 0);
    const spark = tvlVals.length >= 2 ? tvlVals.slice(-16) : [totalSupplied, totalSupplied];
    return {
      isBorrow,
      weightedApy,
      barHeights,
      markerPct: hist.markerPct,
      spark,
      positive: tvlRes.changePct != null ? tvlRes.changePct >= -0.004 : spark[spark.length - 1] >= spark[0],
    };
  }, [markets, blndPx, lendMode, assets, totalSupplied]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", pb: { xs: "5.5rem", sm: "2rem" } }}>
      {/* Top Row (matching Vaults & Pools index structure): Left Summary Card + Right Top Markets Card */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
          gap: "12px",
          alignItems: "stretch",
        }}
      >
        {/* Left Main Column: Detail-style Hero Header + Tracked TVL & Weighted APY tiles directly on bare background */}
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            minWidth: 0,
          }}
        >
          {/* Index Hero Header (stacks icon above title on mobile, side-by-side on desktop) */}
          <Box
            sx={{
              px: "4px",
              pt: "2px",
              display: "grid",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "auto minmax(0, 1fr)" },
              gridTemplateAreas: {
                xs: `"icon" "title" "subrow"`,
                sm: `"icon title" "icon subrow"`,
              },
              columnGap: { xs: "12px", sm: "16px" },
              rowGap: { xs: "10px", sm: "6px" },
              alignItems: "center",
            }}
          >
            <Box
              sx={(t) => ({
                gridArea: "icon",
                width: "72px",
                height: "72px",
                borderRadius: "50%",
                flexShrink: 0,
                display: "grid",
                placeItems: "center",
                backgroundColor: t.palette.mode === "dark" ? "#333333" : "#E6E6EA",
                border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.08)"}`,
                color: t.palette.mode === "dark" ? "#FFFFFF" : "#141414",
              })}
            >
              <HandshakeOutlinedIcon sx={{ fontSize: "40px" }} />
            </Box>

            <Typography
              component="h1"
              sx={{
                gridArea: "title",
                minWidth: 0,
                fontSize: { xs: "28px", sm: "32px" },
                fontWeight: 500,
                letterSpacing: "-0.03em",
                lineHeight: { xs: "32px", sm: "36px" },
                color: "common.black",
              }}
            >
              Lend &amp; Borrow
            </Typography>

            <Box sx={{ gridArea: "subrow", minWidth: 0 }}>
              <LendSummaryLine markets={markets} totalTvl={totalSupplied} loading={loading} />
            </Box>
          </Box>

          {/* Mobile compact clickable TVL / Weighted APY mini-cards + blurred bottom sheet */}
          <EarnMobileMetricStrip
            tvlText={compactUsd(totalSupplied)}
            tvlSpark={mobileLendMetrics.spark}
            tvlPositive={mobileLendMetrics.positive}
            tvlDescription="Total assets supplied across all Stellar lending pools tracked by Seidar on Blend, XOXNO, and Templar Precept."
            apyLabel={mobileLendMetrics.isBorrow ? "Weighted Borrow" : "Weighted Supply"}
            apyText={mobileLendMetrics.weightedApy != null ? `${mobileLendMetrics.weightedApy.toFixed(2)}%` : "—"}
            apyBarHeights={mobileLendMetrics.barHeights}
            apyMarkerPct={mobileLendMetrics.markerPct}
            apyBarColor={mobileLendMetrics.isBorrow ? "#5C84FF" : "#37AE7F"}
            apyDescription={
              mobileLendMetrics.isBorrow
                ? "Debt-weighted average borrow APY across active lending markets (net of BLND offsets)."
                : "TVL-weighted average supply APY across active lending markets (including BLND rewards)."
            }
            loading={loading}
            tvlChartNode={<TrackedLendTvlTile markets={markets} totalTvl={totalSupplied} assets={assets} loading={loading} compact />}
            apyChartNode={<WeightedLendApyTile markets={markets} blndPx={blndPx} mode={lendMode} loading={loading} compact />}
          />

          {/* Desktop Tracked TVL + Weighted APY tiles */}
          <Box
            sx={{
              flex: 1,
              display: { xs: "none", sm: "grid" },
              gridTemplateColumns: "minmax(0, 2.35fr) minmax(14rem, 1fr)",
              gap: "8px",
              alignItems: "stretch",
            }}
          >
            <TrackedLendTvlTile markets={markets} totalTvl={totalSupplied} assets={assets} loading={loading} />
            <WeightedLendApyTile markets={markets} blndPx={blndPx} mode={lendMode} loading={loading} />
          </Box>
        </Box>

        {/* Right Side Card: Top Markets (desktop only) */}
        <Box
          className="seidar-card"
          sx={(t) => ({
            display: { xs: "none", lg: "flex" },
            flexDirection: "column",
            gap: "10px",
            p: "16px",
            borderRadius: "24px",
            backgroundColor: t.palette.surfaceBg.section,
            border: `1px solid ${t.palette.border.main1000}`,
          })}
        >
          <StickyCardCap />

          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>
              {lendMode === "supply" ? "Top Supply" : lendMode === "borrow" ? "Lowest Borrow" : "Top Multiply"}
            </Typography>
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>
              {lendMode === "multiply" ? "Max" : "APY"}
            </Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", flex: 1 }}>
            {loading && !topMarkets.length ? (
              Array.from({ length: 5 }).map((_, i) => (
                <Box
                  key={i}
                  sx={(t) => ({
                    height: "3.375rem",
                    borderBottom: i < 4 ? `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}` : "none",
                    display: "flex",
                    alignItems: "center",
                    px: "6px",
                  })}
                >
                  <Shimmer on width="100%" height="1.75rem" />
                </Box>
              ))
            ) : !topMarkets.length ? (
              <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", py: "2rem" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>No market qualifies right now.</Typography>
              </Box>
            ) : (
              topMarkets.map(({ m, text, sub }, idx) => {
                const proto = LEND_PROTOCOLS[m.protocol];
                return (
                  <ButtonBase
                    key={m.key}
                    onClick={() => openMarket(m, lendMode)}
                    sx={(t) => ({
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      width: "100%",
                      px: "8px",
                      py: "10px",
                      borderRadius: "12px",
                      textAlign: "left",
                      backgroundColor: "transparent",
                      borderBottom:
                        idx < topMarkets.length - 1
                          ? `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`
                          : "none",
                      transition: "background-color 140ms ease",
                      "&:hover": {
                        backgroundColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.04)" : "rgba(0, 0, 0, 0.03)",
                      },
                    })}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <Box
                        sx={{
                          width: "32px",
                          height: "32px",
                          borderRadius: "50%",
                          backgroundColor: m.protocol === "blend" ? "#00C86F" : m.protocol === "precept" ? "#0C1E40" : "#0B0B0D",
                          overflow: "hidden",
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        <Box component="img" src={proto.logo} alt="" sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {marketDisplayName(m)}
                        </Typography>
                        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                          {sub}
                        </Typography>
                      </Box>
                    </Box>
                    <Typography
                      sx={{
                        ...TYPE_BODY_S,
                        color: lendMode === "borrow" ? "common.black" : DELTA_UP,
                        flexShrink: 0,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {text}
                    </Typography>
                  </ButtonBase>
                );
              })
            )}
          </Box>
        </Box>
      </Box>

      {/* Bottom Full-Width Lending Directory Card */}
      <Box
        className="seidar-card"
        sx={(t) => ({
          display: "flex",
          flexDirection: "column",
          borderRadius: "24px",
          backgroundColor: t.palette.surfaceBg.section,
          border: `1px solid ${t.palette.border.main1000}`,
          "& th": {
            fontSize: "13px !important",
            lineHeight: "18px !important",
            fontWeight: "500 !important",
            color: `${t.palette.grey[200]} !important`,
          },
        })}
      >
        <StickyCardCap />

        {/* Claimable BLND rewards bar when user has rewards */}
        {rewards.length > 0 && (
          <Box
            sx={{
              p: "14px 16px",
              borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <TokenLogo code="BLND" size="28px" />
              <Box>
                <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>Claimable BLND Rewards</Typography>
                <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>
                  {rewards.length} {rewards.length === 1 ? "pool" : "pools"} ready to claim
                </Typography>
              </Box>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {rewards.map((r) => (
                <Box
                  key={`${r.wallet}:${r.pool}`}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "10px",
                    pl: "12px",
                    pr: "6px",
                    py: "5px",
                    borderRadius: "9999px",
                    backgroundColor: "#141414",
                    border: "1px solid rgba(255, 255, 255, 0.10)",
                  }}
                >
                  <Typography sx={{ ...TYPE_BODY_XS, color: DELTA_UP, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                    {formatAmount(r.blnd, 2)} BLND
                  </Typography>
                  <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>
                    {r.name}
                    {blndPx ? ` (${formatUsd(r.blnd * blndPx)})` : ""}
                  </Typography>
                  <RowAction small label="Claim" tip={null} onClick={() => void runClaim(r.pool)} />
                </Box>
              ))}
            </Box>
          </Box>
        )}

        {/* All Tracked Markets — Portals flat market rows with Supply / Borrow / Multiply / Positions tabs */}
        <LendDirectory
          markets={markets}
          blndPx={blndPx}
          loading={loading}
          mode={lendMode}
          onModeChange={setLendMode}
          onOpenMarket={openMarket}
          positionByMarket={positionByMarket}
          showPositions={showPositions}
          onShowPositionsChange={setShowPositions}
          positionsCount={mine.length}
          positionsContent={
            portfolioAddresses.length === 0 ? (
              <Box sx={{ minHeight: "24rem", py: "3rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  Connect your wallet to view your lending &amp; borrowing positions.
                </Typography>
                <ButtonBase
                  onClick={openConnectModal}
                  sx={{
                    height: "34px",
                    px: "16px",
                    borderRadius: "9999px",
                    backgroundColor: "#346CFF",
                    color: "#FFFFFF",
                    fontSize: "13px",
                    fontWeight: 600,
                    "&:hover": { opacity: 0.9 },
                  }}
                >
                  Connect Wallet
                </ButtonBase>
              </Box>
            ) : !posFirstLoad && mine.length === 0 ? (
              <Box sx={{ minHeight: "24rem", py: "3rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  No active lending or borrowing positions yet.
                </Typography>
                <ButtonBase
                  onClick={() => setShowPositions(false)}
                  sx={{
                    height: "32px",
                    px: "14px",
                    borderRadius: "9999px",
                    border: "1px solid rgba(255, 255, 255, 0.14)",
                    color: "common.black",
                    ...TYPE_BODY_XS,
                    "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
                  }}
                >
                  Browse markets
                </ButtonBase>
              </Box>
            ) : (
              <Box sx={{ px: "8px", pb: "12px", minHeight: "24rem" }}>
                <DataTable
                  variant="plain"
                  columns={posCols}
                  rows={mine}
                  isLoading={posFirstLoad}
                  getRowId={(r) => r.key}
                  onRowClick={openPos}
                  defaultSort={{ id: "supplied", dir: "desc" }}
                  emptyMinHeight="20rem"
                />
              </Box>
            )
          }
        />
      </Box>

      <TxDialog
        open={claim.open}
        title="Claim rewards"
        steps={claim.steps}
        error={claim.error}
        onClose={() => setClaim((c) => ({ ...c, open: false }))}
      />
    </Box>
  );
}
