"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import DataTable, { type Column } from "@/components/common/DataTable";
import { StickyCardCap } from "@/components/common/SectionCard";
import { PairLogos } from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { formatAmount, formatUsd } from "@/lib/format";
import { usePortfolio, type SupplyRow } from "@/portfolio/usePortfolio";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { RowAction } from "./EarnUI";
import { EarnMobileMetricStrip } from "./EarnMobileChrome";
import { buildApyHistogram } from "./apyHistogram";
import { compactUsd, pct } from "./lendData";
import {
  POOL_VENUES,
  feeText,
  poolHref,
  poolTypeLabel,
  usePools,
  venueMeta,
  type Pool,
} from "./poolData";
import PoolsDirectory from "./PoolsDirectory";

// Portals type/vaults.html typography tokens (exact sizes & medium 500 weight).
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

const PROTOCOL_COUNT = POOL_VENUES.length;
const DELTA_DOWN = "#E85B5B";
const DELTA_UP = "#37AE7F";
const STABLE_CODES = new Set(["USDC", "PYUSD", "EURC", "USDT", "USDT0", "USDGLO"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtPointTime(t: number): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
const PIE_COLORS = ["#5C84FF", "#37AE7F", "#E8925C", "#9B7BFF", "#38BDF8", "#F472B6"];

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

const Num = ({ children, color = "black.main100" }: { children: React.ReactNode; color?: string }) => (
  <Typography variant="body1" sx={{ ...TYPE_BODY_S, color, fontVariantNumeric: "tabular-nums" }}>
    {children}
  </Typography>
);

function PairCell({ legs, title, sub }: { legs: { code: string; issuer?: string | null; contract?: string | null }[]; title: string; sub: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
      <PairLogos legs={legs} size="2.25rem" />
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>{title}</Typography>
        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>{sub}</Typography>
      </Box>
    </Box>
  );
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

function PoolsSummaryLine({
  rows,
  totalTvl,
  loading,
}: {
  rows: Pool[];
  totalTvl: number;
  loading: boolean;
}) {
  const { activeCount, shares, leader } = useMemo(() => {
    const byProto = new Map<string, number>();
    for (const r of rows) {
      if ((r.tvlUsd ?? 0) > 0) byProto.set(r.protocol, (byProto.get(r.protocol) ?? 0) + (r.tvlUsd ?? 0));
    }
    const ranked = [...byProto.entries()].sort((a, b) => b[1] - a[1]);
    const leadId = ranked[0]?.[0] ?? "aqua";
    return {
      activeCount: ranked.length || PROTOCOL_COUNT,
      shares: ranked.length ? ranked.map(([, v]) => v) : [1],
      leader: venueMeta(leadId),
    };
  }, [rows]);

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
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ opacity: 0.72 }}>
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
        </svg>
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
          Pools
        </Box>
      </Box>

      <Box component="span">Holds</Box>

      <Box component="span" sx={{ color: "common.black", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
        <Shimmer on={loading} width="4.5rem" height="1.1rem">
          {compactUsd(totalTvl)}
        </Shimmer>
      </Box>

      <Box component="span">across</Box>

      <Box component="span" sx={{ ...inlinePillSx, height: { xs: "24px", sm: "26px" }, px: { xs: "8px", sm: "10px" } }}>
        <ProtocolSharePie shares={shares} />
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
          {activeCount} protocols
        </Box>
      </Box>

      <Box component="span">, led by</Box>

      <Box component="span" sx={{ ...inlinePillSx, height: { xs: "24px", sm: "26px" }, px: { xs: "8px", sm: "10px" } }}>
        {leader.logo && (
          <Box
            component="img"
            src={leader.logo}
            alt=""
            sx={{ width: "14px", height: "14px", borderRadius: "4px", objectFit: "contain" }}
          />
        )}
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 500, color: "common.black" }}>
          {leader.name}
        </Box>
      </Box>
      <Box component="span">.</Box>
    </Box>
  );
}

function computePoolTvlSeries(rows: Pool[], totalTvl: number, assets: MarketAsset[]) {
  const assetByCode = new Map<string, MarketAsset>();
  for (const a of assets) {
    const k = a.code.toUpperCase();
    if (!assetByCode.has(k)) assetByCode.set(k, a);
  }
  const active = rows.filter((r) => (r.tvlUsd ?? 0) > 0);
  if (!active.length || totalTvl <= 0) {
    return {
      points: [] as { t: number; label: string; value: number }[],
      changePct: null as number | null,
      changeLabel: "today",
    };
  }

  let maxSparkLen = 0;
  for (const r of active) {
    for (const leg of r.legs) {
      const m = assetByCode.get(leg.code.toUpperCase());
      if (m && m.spark.length > maxSparkLen) maxSparkLen = Math.min(8, m.spark.length);
    }
  }

  let weightedDeltaNum = 0;
  let coveredTvl = 0;
  for (const r of active) {
    const tvl = r.tvlUsd ?? 0;
    const legs = r.legs.length ? r.legs : [{ code: r.pair.split("/")[0] ?? "" }];
    const legTvl = tvl / legs.length;
    for (const leg of legs) {
      const code = leg.code.toUpperCase();
      const m = assetByCode.get(code);
      const ch = m?.change24h ?? (STABLE_CODES.has(code) ? 0 : null);
      if (ch != null && Number.isFinite(ch)) {
        weightedDeltaNum += legTvl * ch;
        coveredTvl += legTvl;
      }
    }
  }
  const dayPct = coveredTvl > 0 ? weightedDeltaNum / coveredTvl : 0;

  if (maxSparkLen >= 2) {
    const now = Date.now();
    const out: { t: number; label: string; value: number }[] = [];
    for (let i = 0; i < maxSparkLen; i++) {
      let sum = 0;
      for (const r of active) {
        const tvl = r.tvlUsd ?? 0;
        const legs = r.legs.length ? r.legs : [{ code: r.pair.split("/")[0] ?? "" }];
        const legTvl = tvl / legs.length;
        for (const leg of legs) {
          const code = leg.code.toUpperCase();
          const m = assetByCode.get(code);
          if (m && m.spark.length >= 2) {
            const sp = m.spark.slice(-maxSparkLen);
            const idx = Math.min(sp.length - 1, Math.round((i / (maxSparkLen - 1)) * (sp.length - 1)));
            const last = sp[sp.length - 1];
            const ratio = last > 0 ? sp[idx] / last : 1;
            sum += legTvl * ratio;
          } else {
            sum += legTvl;
          }
        }
      }
      const dayTs = now - (maxSparkLen - 1 - i) * 86400_000;
      out.push({ t: dayTs, label: i === maxSparkLen - 1 ? "Today" : fmtPointTime(dayTs), value: sum });
    }
    return { points: out, changePct: dayPct, changeLabel: "today" };
  }

  const now = Date.now();
  return {
    points: [
      { t: now - 86400_000, label: "Earlier", value: totalTvl },
      { t: now, label: "Today", value: totalTvl },
    ],
    changePct: dayPct,
    changeLabel: "today",
  };
}

/** Portals-style Tracked TVL tile for liquidity pools: 7-day baseline green/red TVL trajectory matching Vaults. */
function TrackedPoolTvlTile({
  rows,
  totalTvl,
  assets,
  loading,
  compact = false,
}: {
  rows: Pool[];
  totalTvl: number;
  assets: MarketAsset[];
  loading: boolean;
  compact?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { points, changePct, changeLabel } = useMemo(
    () => computePoolTvlSeries(rows, totalTvl, assets),
    [rows, totalTvl, assets],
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

  const minT = points.length ? points[0].t : 0;
  const maxT = points.length ? points[points.length - 1].t : 0;
  const spanT = maxT - minT;
  const coords = points.map((p, i) => {
    const x =
      points.length <= 1
        ? W
        : spanT > 0
          ? ((p.t - minT) / spanT) * W
          : (i / (points.length - 1)) * W;
    return { x, y: yOf(p.value), ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const baselineAreaPath = coords.length ? `${linePath} L${W},${baselineY.toFixed(1)} L0,${baselineY.toFixed(1)} Z` : "";
  const activePt = hoverIdx != null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const lastPt = coords.length ? coords[coords.length - 1] : null;

  const displayDeltaPct = activePt
    ? startValue > 0
      ? ((activePt.value - startValue) / startValue) * 100
      : 0
    : changePct;
  const displayLabel = activePt ? activePt.label : changeLabel;

  const isDown = displayDeltaPct != null && displayDeltaPct < -0.004;
  const isUp = displayDeltaPct != null && displayDeltaPct > 0.004;
  const deltaColor = isDown ? DELTA_DOWN : isUp ? DELTA_UP : "rgba(255,255,255,0.55)";
  const deltaText =
    displayDeltaPct == null || !Number.isFinite(displayDeltaPct)
      ? null
      : `${Math.abs(displayDeltaPct).toFixed(2)}%`;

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
            <Typography sx={{ ...TYPE_BODY_S, fontSize: compact ? "13.5px" : "15px", color: "grey.200" }}>Tracked TVL</Typography>
            {!compact && (
              <Tooltip title="Total liquidity across Stellar DEX pools tracked on Seidar. Dotted line marks the starting TVL." arrow placement="top">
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
            <Typography
              component="span"
              sx={{
                fontSize: "15px",
                fontWeight: 600,
                color: deltaColor,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.2,
              }}
            >
              {deltaText}
            </Typography>
            <Typography component="span" sx={{ fontSize: "14px", fontWeight: 500, color: "grey.200", lineHeight: 1.2, whiteSpace: "nowrap" }}>
              {displayLabel}
            </Typography>
          </Box>
        )}
      </Box>

      <Box
        sx={{ width: "100%", height: compact ? "6.25rem" : "9rem", position: "relative", mt: "auto" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {coords.length > 1 && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            style={{ display: "block" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const hoverX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1))) * W;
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
              <linearGradient id="seidarPoolTvlGradUp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_UP} stopOpacity="0.30" />
                <stop offset="100%" stopColor={DELTA_UP} stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="seidarPoolTvlGradDown" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_DOWN} stopOpacity="0.02" />
                <stop offset="100%" stopColor={DELTA_DOWN} stopOpacity="0.30" />
              </linearGradient>
              <clipPath id="seidarPoolTvlClipAbove">
                <rect x="0" y="0" width={W} height={Math.max(0, baselineY)} />
              </clipPath>
              <clipPath id="seidarPoolTvlClipBelow">
                <rect x="0" y={baselineY} width={W} height={Math.max(0, H - baselineY)} />
              </clipPath>
            </defs>

            <line
              x1={0}
              x2={W}
              y1={baselineY}
              y2={baselineY}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
              strokeDasharray="3 5"
              vectorEffect="non-scaling-stroke"
            />

            <g clipPath="url(#seidarPoolTvlClipAbove)">
              <path d={baselineAreaPath} fill="url(#seidarPoolTvlGradUp)" />
              <path d={linePath} fill="none" stroke={DELTA_UP} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            </g>

            <g clipPath="url(#seidarPoolTvlClipBelow)">
              <path d={baselineAreaPath} fill="url(#seidarPoolTvlGradDown)" />
              <path d={linePath} fill="none" stroke={DELTA_DOWN} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            </g>

            {lastPt && !activePt && (
              <circle cx={lastPt.x - 2} cy={lastPt.y} r="3" fill={lastBelow ? DELTA_DOWN : DELTA_UP} />
            )}
            {activePt && (
              <>
                <line
                  x1={activePt.x}
                  x2={activePt.x}
                  y1={0}
                  y2={H}
                  stroke="rgba(255,255,255,0.22)"
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={activePt.x}
                  cy={activePt.y}
                  r="4"
                  fill={activeBelow ? DELTA_DOWN : DELTA_UP}
                  stroke="#141414"
                  strokeWidth="2"
                />
              </>
            )}
          </svg>
        )}
      </Box>
    </Box>
  );
}

/** Portals-style Weighted APY tile for liquidity pools: non-empty log-spaced buckets, weighted avg dashed marker, and min/max footer. */
function WeightedPoolApyTile({
  rows,
  weightedApy,
  loading,
  compact = false,
}: {
  rows: Pool[];
  weightedApy: number | null;
  loading: boolean;
  compact?: boolean;
}) {
  const [activeBar, setActiveBar] = useState<number | null>(null);

  const { buckets, minApy, maxApy, markerPct } = useMemo(() => {
    const valid = rows
      .filter((r) => (r.tvlUsd ?? 0) >= 1_000 && r.apyPct != null && Number.isFinite(r.apyPct) && r.apyPct >= 0 && r.apyPct <= 300)
      .map((r) => r.apyPct as number);
    return buildApyHistogram(valid, weightedApy, 12);
  }, [rows, weightedApy]);

  const hovered = activeBar != null && buckets[activeBar] ? buckets[activeBar] : null;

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
            {hovered ? `${hovered.count} ${hovered.count === 1 ? "pool" : "pools"}` : "Weighted APY"}
          </Typography>
          {!hovered && !compact && (
            <Tooltip
              title="TVL-weighted average APY across tracked liquidity pools ($1K+ TVL). Dashed line marks where the weighted average sits across the APY range."
              arrow
              placement="top"
            >
              <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.4)", cursor: "help" }} />
            </Tooltip>
          )}
        </Box>
        <Typography sx={{ ...TYPE_TITLE_XS, fontSize: compact ? "22px" : "26px", fontWeight: 600, color: "common.black", whiteSpace: "nowrap" }}>
          <Shimmer on={loading} width="5rem" height="1.65rem">
            {hovered
              ? hovered.label
              : weightedApy != null
                ? `${weightedApy.toFixed(2)}%`
                : "—"}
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
              <Box
                sx={{
                  width: 0,
                  height: 0,
                  borderLeft: "4px solid transparent",
                  borderRight: "4px solid transparent",
                  borderTop: "6px solid rgba(255,255,255,0.55)",
                  mb: "2px",
                }}
              />
              <Box sx={{ flex: 1, width: "1px", borderLeft: "1px dashed rgba(255,255,255,0.34)" }} />
            </Box>
          )}

          <Box
            onMouseLeave={() => setActiveBar(null)}
            sx={{
              display: "grid",
              gridAutoFlow: "column",
              gridAutoColumns: "minmax(0, 1fr)",
              columnGap: "5px",
              alignItems: "end",
              height: compact ? "4.75rem" : "6.5rem",
            }}
          >
            {buckets.map((b, i) => {
              const isHovering = hovered !== null;
              const isActive = activeBar === i;
              const hasData = b.count > 0;
              const barColor = hasData ? DELTA_UP : "rgba(55, 174, 127, 0.32)";
              return (
                <Box
                  key={i}
                  onMouseEnter={() => setActiveBar(i)}
                  sx={{ height: "100%", display: "flex", alignItems: "flex-end", cursor: "pointer" }}
                >
                  <Box
                    sx={{
                      width: "100%",
                      height: `${b.heightPct}%`,
                      minHeight: "7px",
                      borderRadius: "9999px",
                      backgroundImage: hasData
                        ? `linear-gradient(to bottom, ${barColor} 0%, color-mix(in srgb, ${barColor} 58%, transparent) 65%, color-mix(in srgb, ${barColor} 18%, transparent) 100%)`
                        : `linear-gradient(to bottom, ${barColor} 0%, rgba(55, 174, 127, 0.14) 100%)`,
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
}

export default function Pools() {
  const router = useRouter();
  const { assets } = useMarketAssets();
  const { portfolioWallets, portfolioAddresses, openConnectModal } = useWallet();
  const portfolio = usePortfolio();
  const { pools, loading, pending } = usePools();
  const [showPositions, setShowPositions] = useState(false);

  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const lp = useMemo(() => portfolio.supplied.filter((r) => r.kind === "lp"), [portfolio.supplied]);
  const positionByPool = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of lp) {
      if (r.usd <= 0.01 && (r.amount ?? 0) <= 0) continue;
      const key = `${r.protocol}:${r.pool}`;
      map.set(key, (map.get(key) ?? 0) + r.usd);
    }
    return map;
  }, [lp]);
  const posBusy = portfolio.lpRefreshing;
  const posFirstLoad = portfolio.lpLoading && lp.length === 0 && portfolioAddresses.length > 0;
  const poolOf = (r: SupplyRow) => pools.find((p) => p.protocol === r.protocol && p.address === r.pool);
  const open = (p: Pick<Pool, "protocol" | "address">, tab = "supply") => router.push(poolHref(p, tab));

  const posColumns: Column<SupplyRow>[] = [
    {
      id: "pool",
      header: "Pool",
      cell: (r) => (
        <PairCell
          legs={(r.legs ?? []).map((l) => ({ code: l.code, issuer: l.issuer }))}
          title={r.code}
          sub={`${poolOf(r) ? poolTypeLabel(poolOf(r)!.poolType) : r.label}${multi ? ` · ${walletLabel(portfolioWallets.find((w) => w.address === r.wallet)!)}` : ""}`}
        />
      ),
    },
    {
      id: "amounts",
      header: "Your Liquidity",
      cell: (r) => (
        <Box>
          {(r.legs ?? []).map((l) => (
            <Typography key={l.code} sx={{ ...TYPE_BODY_XS, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              <Shimmer on={posBusy} width="5rem">{`${formatAmount(l.amount, 4)} ${l.code}`}</Shimmer>
            </Typography>
          ))}
        </Box>
      ),
    },
    {
      id: "value",
      header: "Value",
      cell: (r) => (
        <Num color="common.black">
          <Shimmer on={posBusy} width="4rem">{formatUsd(r.usd)}</Shimmer>
        </Num>
      ),
      sortValue: (r) => r.usd,
    },
    { id: "apy", header: "APY", cell: (r) => <Num color={DELTA_UP}>{pct(poolOf(r)?.apyPct)}</Num> },
    {
      id: "action",
      header: "Action",
      align: "center",
      cell: (r) => <RowAction label="Manage" onClick={() => open({ protocol: r.protocol as Pool["protocol"], address: r.pool }, "withdraw")} />,
    },
  ];

  // Keep pools with meaningful TVL (plus all Curve/Comet pools >= $1 so newly added venues stay visible)
  const list = useMemo(
    () =>
      pools.filter(
        (p) =>
          (p.tvlUsd ?? 0) >= 1_000 ||
          ((p.protocol === "curve" || p.protocol === "comet") && ((p.tvlUsd ?? 0) >= 1 || (p.reserves ?? []).some((r) => r.amount > 0))),
      ),
    [pools],
  );

  const top = useMemo(
    () =>
      [...pools]
        .filter((p) => (p.tvlUsd ?? 0) >= 25_000 && p.apyPct != null && Number.isFinite(p.apyPct))
        .sort((a, b) => (b.apyPct ?? 0) - (a.apyPct ?? 0))
        .slice(0, 5),
    [pools],
  );

  const totalTvl = useMemo(() => pools.reduce((sum, p) => sum + Math.max(0, p.tvlUsd ?? 0), 0), [pools]);
  const weightedApy = useMemo(() => {
    let tvlWithApy = 0;
    let weightedSum = 0;
    for (const p of pools) {
      const tvl = p.tvlUsd ?? 0;
      if (tvl > 0 && p.apyPct != null && Number.isFinite(p.apyPct) && p.apyPct <= 300) {
        tvlWithApy += tvl;
        weightedSum += tvl * p.apyPct;
      }
    }
    return tvlWithApy > 0 ? weightedSum / tvlWithApy : null;
  }, [pools]);
  const mobileTvlSpark = useMemo(() => {
    const res = computePoolTvlSeries(pools, totalTvl, assets);
    const vals = res.points.map((p) => p.value).filter((v) => Number.isFinite(v) && v > 0);
    const values = vals.length >= 2 ? vals.slice(-16) : [totalTvl, totalTvl];
    const positive = res.changePct != null ? res.changePct >= -0.004 : values[values.length - 1] >= values[0];
    return { values, positive };
  }, [pools, assets, totalTvl]);

  const mobileApyHist = useMemo(() => {
    const vals = pools.map((p) => p.apyPct).filter((v): v is number => v != null && Number.isFinite(v) && v >= 0 && v <= 300);
    const hist = buildApyHistogram(vals, weightedApy, 8);
    return { heights: hist.buckets.map((b) => b.heightPct), markerPct: hist.markerPct };
  }, [pools, weightedApy]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", pb: { xs: "5.5rem", sm: "2rem" } }}>
      {/* Top Row (matches Vaults index layout): Left Summary Card + Right Top Pools Card */}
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
              <WaterOutlinedIcon sx={{ fontSize: "40px" }} />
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
              Pools
            </Typography>

            <Box sx={{ gridArea: "subrow", minWidth: 0 }}>
              <PoolsSummaryLine rows={pools} totalTvl={totalTvl} loading={loading} />
            </Box>
          </Box>

          {/* Mobile compact clickable TVL / Weighted APY mini-cards + blurred bottom sheet */}
          <EarnMobileMetricStrip
            tvlText={compactUsd(totalTvl)}
            tvlSpark={mobileTvlSpark.values}
            tvlPositive={mobileTvlSpark.positive}
            tvlDescription="Total liquidity locked across all Stellar DEX pools Seidar tracks on-chain across Aquarius, Soroswap, Phoenix, Sushi, Comet, and Curve."
            apyText={weightedApy != null ? `${weightedApy.toFixed(2)}%` : "—"}
            apyBarHeights={mobileApyHist.heights}
            apyMarkerPct={mobileApyHist.markerPct}
            apyDescription="TVL-weighted average APY from swap fees and protocol incentives across active Stellar liquidity pools."
            loading={loading}
            tvlChartNode={<TrackedPoolTvlTile rows={pools} totalTvl={totalTvl} assets={assets} loading={loading} compact />}
            apyChartNode={<WeightedPoolApyTile rows={pools} weightedApy={weightedApy} loading={loading} compact />}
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
            <TrackedPoolTvlTile rows={pools} totalTvl={totalTvl} assets={assets} loading={loading} />
            <WeightedPoolApyTile rows={pools} weightedApy={weightedApy} loading={loading} />
          </Box>
        </Box>

        {/* Right Side Card: Top Pools — desktop only */}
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
            <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>Top Pools</Typography>
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>APY</Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", flex: 1 }}>
            {(loading || pending.size > 0) && !top.length ? (
              Array.from({ length: 5 }).map((_, i) => (
                <Box
                  key={i}
                  sx={(t) => ({
                    height: "3.375rem",
                    borderBottom:
                      i < 4
                        ? `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`
                        : "none",
                    display: "flex",
                    alignItems: "center",
                    px: "6px",
                  })}
                >
                  <Shimmer on width="100%" height="1.75rem" />
                </Box>
              ))
            ) : !top.length ? (
              <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", py: "2rem" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>No pool qualifies right now.</Typography>
              </Box>
            ) : (
              top.map((p, idx) => {
                const meta = venueMeta(p.protocol);
                return (
                  <ButtonBase
                    key={p.key}
                    onClick={() => open(p)}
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
                        idx < top.length - 1
                          ? `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`
                          : "none",
                      transition: "background-color 140ms ease",
                      "&:hover": {
                        backgroundColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.04)" : "rgba(0, 0, 0, 0.03)",
                      },
                    })}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <PairLogos legs={p.legs} size="2rem" />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {p.pair}
                        </Typography>
                        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                          {meta.name} · {feeText(p.feeBps)} · {compactUsd(p.tvlUsd)}
                        </Typography>
                      </Box>
                    </Box>
                    <Typography
                      sx={{
                        ...TYPE_BODY_S,
                        color: DELTA_UP,
                        flexShrink: 0,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {pct(p.apyPct)}
                    </Typography>
                  </ButtonBase>
                );
              })
            )}
          </Box>
        </Box>
      </Box>

      {/* Bottom Full-Width Pools Directory Card */}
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

        <PoolsDirectory
          rows={list}
          loading={loading}
          onOpenPool={(p) => open(p)}
          positionByPool={positionByPool}
          showPositions={showPositions}
          onShowPositionsChange={setShowPositions}
          positionsCount={lp.length}
          positionsContent={
            portfolioAddresses.length === 0 ? (
              <Box sx={{ minHeight: "24rem", py: "3rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  Connect your wallet to view your liquidity pool positions.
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
            ) : !posFirstLoad && lp.length === 0 ? (
              <Box sx={{ minHeight: "24rem", py: "3rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  No active liquidity pool positions yet.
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
                  Browse pools
                </ButtonBase>
              </Box>
            ) : (
              <Box sx={{ px: "8px", pb: "12px", minHeight: "24rem" }}>
                <DataTable
                  variant="plain"
                  columns={posColumns}
                  rows={lp}
                  isLoading={posFirstLoad}
                  getRowId={(r) => `${r.wallet}:${r.protocol}:${r.pool}:${r.code}`}
                  onRowClick={(r) => open({ protocol: r.protocol as Pool["protocol"], address: r.pool }, "withdraw")}
                  defaultSort={{ id: "value", dir: "desc" }}
                  emptyMinHeight="20rem"
                />
              </Box>
            )
          }
        />
      </Box>
    </Box>
  );
}
