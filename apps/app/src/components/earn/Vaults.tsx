"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import DataTable, { type Column } from "@/components/common/DataTable";
import { StickyCardCap } from "@/components/common/SectionCard";
import TokenLogo from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { formatAmount, formatUsd } from "@/lib/format";
import { usePortfolio, useTokenCatalogue, type VaultRow } from "@/portfolio/usePortfolio";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { RowAction } from "./EarnUI";
import { EarnMobileMetricStrip } from "./EarnMobileChrome";
import { buildApyHistogram } from "./apyHistogram";
import { compactUsd } from "./lendData";
import {
  VAULT_PROTOCOLS,
  apyText,
  useVaultList,
  vaultHref,
  vaultProtocol,
  type VaultListRow,
  type VaultTvlPoint,
} from "./vaultData";
import VaultsDirectory from "./VaultsDirectory";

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

const Num = ({ children, color = "black.main100" }: { children: React.ReactNode; color?: string }) => (
  <Typography variant="body1" sx={{ ...TYPE_BODY_S, color, fontVariantNumeric: "tabular-nums" }}>
    {children}
  </Typography>
);

function VaultCell({
  code,
  issuer,
  contract,
  title,
  sub,
}: {
  code: string;
  issuer?: string | null;
  contract?: string | null;
  title: string;
  sub: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
      <TokenLogo code={code} issuer={issuer} contract={contract} size="2.25rem" />
      <Box sx={{ minWidth: 0 }}>
        <Typography
          sx={{
            ...TYPE_BODY_S,
            color: "common.black",
            maxWidth: "16rem",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {title}
        </Typography>
        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
          {sub}
        </Typography>
      </Box>
    </Box>
  );
}

function ProtocolCell({ id }: { id: string }) {
  const meta = vaultProtocol(id);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
      {meta.logo && (
        <Box component="img" src={meta.logo} alt="" sx={{ width: "1.25rem", height: "1.25rem", borderRadius: "5px", objectFit: "contain" }} />
      )}
      <Typography sx={{ ...TYPE_BODY_S, color: "common.black", whiteSpace: "nowrap" }}>{meta.name}</Typography>
    </Box>
  );
}

const PROTOCOL_COUNT = Object.keys(VAULT_PROTOCOLS).length;
const MIN_TVL = 1_000;
const DELTA_DOWN = "#E85B5B";
const DELTA_UP = "#37AE7F";
const PIE_COLORS = ["#5C84FF", "#37AE7F", "#E8925C", "#9B7BFF"];

const inlinePillSx = {
  display: "inline-flex",
  alignItems: "center",
  gap: "5px",
  height: { xs: "24px", sm: "26px" },
  px: { xs: "8px", sm: "10px" },
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.03)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  verticalAlign: "middle",
  whiteSpace: "nowrap",
} as const;

/** Tiny SVG pie icon whose slices match each active protocol's share of total vault TVL. */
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

/**
 * Portals-style inline summary sentence:
 * `[icon Vaults] Holds $XX.Xm across [pie N protocols], led by [logo Leader].`
 */
function VaultsSummaryLine({
  rows,
  totalTvl,
  loading,
}: {
  rows: VaultListRow[];
  totalTvl: number;
  loading: boolean;
}) {
  const { activeCount, shares, leader } = useMemo(() => {
    const byProto = new Map<string, number>();
    for (const r of rows) {
      if (r.tvlUsd > 0) byProto.set(r.protocol, (byProto.get(r.protocol) ?? 0) + r.tvlUsd);
    }
    const ranked = [...byProto.entries()].sort((a, b) => b[1] - a[1]);
    const leadId = ranked[0]?.[0] ?? "defindex";
    return {
      activeCount: ranked.length || PROTOCOL_COUNT,
      shares: ranked.length ? ranked.map(([, v]) => v) : [1],
      leader: vaultProtocol(leadId),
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
      <Box component="span" sx={inlinePillSx}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ opacity: 0.72 }}>
          <path d="M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15" />
          <circle cx="18" cy="19" r="2.5" />
          <circle cx="6" cy="5" r="2.5" />
        </svg>
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
          Vaults
        </Box>
      </Box>

      <Box component="span">Holds</Box>

      <Box component="span" sx={{ color: "common.black", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
        <Shimmer on={loading} width="4.5rem" height="1.1rem">
          {compactUsd(totalTvl)}
        </Shimmer>
      </Box>

      <Box component="span">across</Box>

      <Box component="span" sx={{ ...inlinePillSx, backgroundColor: "#141414" }}>
        <ProtocolSharePie shares={shares} />
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
          {activeCount} {activeCount === 1 ? "protocol" : "protocols"}
        </Box>
      </Box>

      <Box component="span">, led by</Box>

      <Box component="span" sx={{ ...inlinePillSx, backgroundColor: "#141414" }}>
        {leader.logo && (
          <Box
            component="img"
            src={leader.logo}
            alt=""
            sx={{ width: "14px", height: "14px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
          />
        )}
        <Box component="span" sx={{ fontSize: { xs: "12.5px", sm: "13px" }, fontWeight: 600, color: "common.black" }}>
          {leader.name}
        </Box>
      </Box>

      <Box component="span" sx={{ ml: "-4px" }}>
        .
      </Box>
    </Box>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtPointTime(t: number, withTime = false): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  if (!withTime) return day;
  return `${day}, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function computeVaultTvlSeries(
  rows: VaultListRow[],
  totalTvl: number,
  tvlHistory: VaultTvlPoint[],
  tvlChange1dPct: number | null,
  assets: MarketAsset[],
) {
  const assetByCode = new Map<string, MarketAsset>();
  for (const a of assets) {
    const k = a.code.toUpperCase();
    if (!assetByCode.has(k)) assetByCode.set(k, a);
  }

  // 1. Prefer true on-chain aggregate vault_snapshots from /api/vaults when >= 2 points exist.
  if (tvlHistory.length >= 2) {
    const sorted = [...tvlHistory].sort((a, b) => a.t - b.t);
    const pts = sorted.map((p, i) => ({
      t: p.t,
      label: i === sorted.length - 1 ? "Now" : fmtPointTime(p.t, true),
      value: p.v,
    }));
    if (tvlChange1dPct != null && Number.isFinite(tvlChange1dPct)) {
      return { points: pts, changePct: tvlChange1dPct, changeLabel: "today" };
    }
    const periodPct = pts[0].value > 0 ? ((pts[pts.length - 1].value - pts[0].value) / pts[0].value) * 100 : null;
    return { points: pts, changePct: periodPct, changeLabel: "7d" };
  }

  // 2. Fallback: live 7-day mark-to-market TVL trajectory from each vault's live asset sparkline + 24h change.
  const active = rows.filter((r) => r.tvlUsd > 0);
  if (!active.length || totalTvl <= 0) {
    return {
      points: [] as { t: number; label: string; value: number }[],
      changePct: null as number | null,
      changeLabel: "today",
    };
  }

  let maxSparkLen = 0;
  for (const r of active) {
    const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
    const m = assetByCode.get(baseCode);
    if (m && m.spark.length > maxSparkLen) maxSparkLen = Math.min(8, m.spark.length);
  }

  let weightedDeltaNum = 0;
  let coveredTvl = 0;
  for (const r of active) {
    const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
    const m = assetByCode.get(baseCode);
    const ch = m?.change24h ?? (baseCode === "USDC" || baseCode === "PYUSD" || baseCode === "EURC" ? 0 : null);
    if (ch != null && Number.isFinite(ch)) {
      weightedDeltaNum += r.tvlUsd * ch;
      coveredTvl += r.tvlUsd;
    }
  }
  const fallbackPct = tvlChange1dPct ?? (coveredTvl > 0 ? weightedDeltaNum / coveredTvl : 0);

  if (maxSparkLen >= 2) {
    const now = Date.now();
    const out: { t: number; label: string; value: number }[] = [];
    for (let i = 0; i < maxSparkLen; i++) {
      let sum = 0;
      for (const r of active) {
        const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
        const m = assetByCode.get(baseCode);
        if (m && m.spark.length >= 2) {
          const sp = m.spark.slice(-maxSparkLen);
          const idx = Math.min(sp.length - 1, Math.round((i / (maxSparkLen - 1)) * (sp.length - 1)));
          const last = sp[sp.length - 1];
          const ratio = last > 0 ? sp[idx] / last : 1;
          sum += r.tvlUsd * ratio;
        } else {
          sum += r.tvlUsd;
        }
      }
      const dayTs = now - (maxSparkLen - 1 - i) * 86400_000;
      out.push({ t: dayTs, label: i === maxSparkLen - 1 ? "Today" : fmtPointTime(dayTs), value: sum });
    }
    return { points: out, changePct: fallbackPct, changeLabel: "today" };
  }

  const now = Date.now();
  return {
    points: [
      { t: now - 86400_000, label: "Earlier", value: totalTvl },
      { t: now, label: "Today", value: totalTvl },
    ],
    changePct: fallbackPct,
    changeLabel: "today",
  };
}

/** Portals-style Tracked TVL tile: headline TVL + live 24h percentage badge + tall smooth area chart. */
function TrackedTvlTile({
  rows,
  totalTvl,
  tvlHistory,
  tvlChange1dPct,
  assets,
  loading,
  compact = false,
}: {
  rows: VaultListRow[];
  totalTvl: number;
  tvlHistory: VaultTvlPoint[];
  tvlChange1dPct: number | null;
  assets: MarketAsset[];
  loading: boolean;
  compact?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { points, changePct, changeLabel } = useMemo(
    () => computeVaultTvlSeries(rows, totalTvl, tvlHistory, tvlChange1dPct, assets),
    [rows, totalTvl, tvlHistory, tvlChange1dPct, assets],
  );

  const W = 520;
  const H = 136;
  const values = points.map((p) => p.value);
  const startValue = values.length ? values[0] : totalTvl;
  const minVal = values.length ? Math.min(...values, startValue) : 0;
  const maxVal = values.length ? Math.max(...values, startValue) : 1;
  // Add gentle vertical headroom so flat or subtle moves sit cleanly around the starting-value baseline.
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

  // When hovering a point on the chart, show its % move from the starting baseline right in front of the date;
  // otherwise show the daily % move in front of "today".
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
              <Tooltip title="Total value deposited across Stellar vaults tracked on Seidar. Dotted line marks the starting TVL." arrow placement="top">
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
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              pt: "2px",
              flexShrink: 0,
            }}
          >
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
              <linearGradient id="seidarVaultTvlGradUp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_UP} stopOpacity="0.30" />
                <stop offset="100%" stopColor={DELTA_UP} stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="seidarVaultTvlGradDown" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={DELTA_DOWN} stopOpacity="0.02" />
                <stop offset="100%" stopColor={DELTA_DOWN} stopOpacity="0.30" />
              </linearGradient>
              <clipPath id="seidarVaultTvlClipAbove">
                <rect x="0" y="0" width={W} height={Math.max(0, baselineY)} />
              </clipPath>
              <clipPath id="seidarVaultTvlClipBelow">
                <rect x="0" y={baselineY} width={W} height={Math.max(0, H - baselineY)} />
              </clipPath>
            </defs>

            {/* Starting-value dotted reference baseline */}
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

            {/* Above-baseline green region */}
            <g clipPath="url(#seidarVaultTvlClipAbove)">
              <path d={baselineAreaPath} fill="url(#seidarVaultTvlGradUp)" />
              <path d={linePath} fill="none" stroke={DELTA_UP} strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            </g>

            {/* Below-baseline red region */}
            <g clipPath="url(#seidarVaultTvlClipBelow)">
              <path d={baselineAreaPath} fill="url(#seidarVaultTvlGradDown)" />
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

/** Portals-style Weighted APY tile: non-empty log-spaced APY buckets, weighted avg dashed marker, and min/max footer. */
function WeightedApyTile({
  rows,
  weightedApy,
  loading,
  compact = false,
}: {
  rows: VaultListRow[];
  weightedApy: number | null;
  loading: boolean;
  compact?: boolean;
}) {
  const [activeBar, setActiveBar] = useState<number | null>(null);

  const { buckets, minApy, maxApy, markerPct } = useMemo(() => {
    const valid = rows
      .filter((r) => r.tvlUsd >= MIN_TVL && r.apyPct != null && Number.isFinite(r.apyPct) && r.apyPct >= 0 && r.apyPct <= 250)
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
            {hovered ? `${hovered.count} ${hovered.count === 1 ? "vault" : "vaults"}` : "Weighted APY"}
          </Typography>
          {!hovered && !compact && (
            <Tooltip
              title="TVL-weighted average APY across tracked vaults ($1K+ TVL). Dashed line marks where the weighted average sits across the APY range."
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

      {/* Non-empty APY histogram bars + weighted average dashed marker + min/max range footer */}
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
              <Box
                sx={{
                  flex: 1,
                  width: "1px",
                  borderLeft: "1px dashed rgba(255,255,255,0.34)",
                }}
              />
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
              const barColor = hasData ? "#37AE7F" : "rgba(55, 174, 127, 0.32)";
              return (
                <Box
                  key={i}
                  onMouseEnter={() => setActiveBar(i)}
                  sx={{
                    height: "100%",
                    display: "flex",
                    alignItems: "flex-end",
                    cursor: "pointer",
                  }}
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

export default function Vaults() {
  const router = useRouter();
  const { rows, tvlHistory, tvlChange1dPct, loading } = useVaultList();
  const { assets } = useMarketAssets();
  const { portfolioWallets, portfolioAddresses, openConnectModal } = useWallet();
  const portfolio = usePortfolio();
  const { byContract } = useTokenCatalogue();
  const [showPositions, setShowPositions] = useState(false);
  const posBusy = portfolio.vaultsRefreshing;
  const posFirstLoad = portfolio.vaultsLoading && portfolio.vaults.length === 0 && portfolioAddresses.length > 0;
  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const issuer = (contract: string) => byContract.get(contract)?.issuer ?? null;
  const open = (address: string, mode: "deposit" | "withdraw" = "deposit") => router.push(vaultHref(address, mode));
  const listed = (v: VaultRow) => rows.find((r) => r.address === v.vault);

  const posColumns: Column<VaultRow>[] = [
    {
      id: "vault",
      header: "Vault",
      cell: (v) => {
        const u = v.underlying[0];
        return (
          <VaultCell
            code={u?.code ?? "?"}
            issuer={u?.issuer}
            title={v.name}
            sub={multi ? walletLabel(portfolioWallets.find((w) => w.address === v.wallet)!) : (u?.code ?? "")}
          />
        );
      },
    },
    { id: "protocol", header: "Protocol", cell: (v) => <ProtocolCell id={v.protocol} />, sortValue: (v) => vaultProtocol(v.protocol).name },
    {
      id: "amount",
      header: "Deposited",
      cell: (v) => (
        <Box>
          <Num color="common.black">
            <Shimmer on={posBusy} width="6rem">
              {v.underlying.map((u) => `${formatAmount(u.amount, 4)} ${u.code}`).join(" + ")}
            </Shimmer>
          </Num>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            <Shimmer on={posBusy} width="3.5rem" height="0.75rem">
              {formatUsd(v.usd)}
            </Shimmer>
          </Typography>
        </Box>
      ),
      sortValue: (v) => v.usd,
    },
    { id: "apy", header: "APY", cell: (v) => <Num color="#37AE7F">{listed(v) ? apyText(listed(v)!) : "—"}</Num> },
    { id: "action", header: "Action", align: "center", cell: (v) => <RowAction label="Withdraw" onClick={() => open(v.vault, "withdraw")} /> },
  ];

  const list = useMemo(() => rows.filter((r) => r.tvlUsd >= MIN_TVL), [rows]);
  const mine = portfolio.vaults;

  const top = useMemo(
    () =>
      [...rows]
        .filter((r) => r.tvlUsd >= 25_000 && r.apyPct != null && !r.paused)
        .sort((a, b) => (b.apyPct ?? 0) - (a.apyPct ?? 0))
        .slice(0, 5),
    [rows],
  );
  const totalTvl = useMemo(() => rows.reduce((sum, r) => sum + r.tvlUsd, 0), [rows]);
  const weightedApy = useMemo(() => {
    let tvlWithApy = 0;
    let weightedSum = 0;
    for (const r of rows) {
      if (r.tvlUsd > 0 && r.apyPct != null && Number.isFinite(r.apyPct)) {
        tvlWithApy += r.tvlUsd;
        weightedSum += r.tvlUsd * r.apyPct;
      }
    }
    return tvlWithApy > 0 ? weightedSum / tvlWithApy : null;
  }, [rows]);
  const positionByVault = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of portfolio.vaults) {
      if (v.usd <= 0.01 && Number(v.shares) <= 0) continue;
      map.set(v.vault, (map.get(v.vault) ?? 0) + v.usd);
    }
    return map;
  }, [portfolio.vaults]);

  const mobileTvl = useMemo(() => {
    const res = computeVaultTvlSeries(rows, totalTvl, tvlHistory, tvlChange1dPct, assets);
    const vals = res.points.map((p) => p.value).filter((v) => Number.isFinite(v) && v > 0);
    const spark = vals.length >= 2 ? vals.slice(-16) : [totalTvl, totalTvl];
    const positive = res.changePct != null ? res.changePct >= -0.004 : spark[spark.length - 1] >= spark[0];
    return { spark, positive };
  }, [rows, totalTvl, tvlHistory, tvlChange1dPct, assets]);

  const mobileApyHist = useMemo(() => {
    const vals = rows.map((r) => r.apyPct).filter((v): v is number => v != null && Number.isFinite(v) && v >= 0 && v <= 250);
    const hist = buildApyHistogram(vals, weightedApy, 8);
    return { heights: hist.buckets.map((b) => b.heightPct), markerPct: hist.markerPct };
  }, [rows, weightedApy]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", pb: { xs: "5.5rem", sm: "2rem" } }}>
      {/* Top Row (Portals type/vaults.html structure): Left Summary Card + Right Card side-by-side */}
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
              <SavingsOutlinedIcon sx={{ fontSize: "40px" }} />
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
              Vaults
            </Typography>

            <Box sx={{ gridArea: "subrow", minWidth: 0 }}>
              <VaultsSummaryLine rows={rows} totalTvl={totalTvl} loading={loading} />
            </Box>
          </Box>

          {/* Mobile compact clickable TVL / Weighted APY mini-cards + blurred bottom sheet */}
          <EarnMobileMetricStrip
            tvlText={compactUsd(totalTvl)}
            tvlSpark={mobileTvl.spark}
            tvlPositive={mobileTvl.positive}
            tvlDescription="Total value locked across all Stellar vaults Seidar tracks on-chain, updated continuously from live contract share balances."
            apyText={weightedApy != null ? `${weightedApy.toFixed(2)}%` : "—"}
            apyBarHeights={mobileApyHist.heights}
            apyMarkerPct={mobileApyHist.markerPct}
            apyDescription="TVL-weighted average APY across active Stellar vaults, showing how vault yields distribute from lowest to highest."
            loading={loading}
            tvlChartNode={
              <TrackedTvlTile
                rows={rows}
                totalTvl={totalTvl}
                tvlHistory={tvlHistory}
                tvlChange1dPct={tvlChange1dPct}
                assets={assets}
                loading={loading}
                compact
              />
            }
            apyChartNode={<WeightedApyTile rows={rows} weightedApy={weightedApy} loading={loading} compact />}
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
            <TrackedTvlTile
              rows={rows}
              totalTvl={totalTvl}
              tvlHistory={tvlHistory}
              tvlChange1dPct={tvlChange1dPct}
              assets={assets}
              loading={loading}
            />
            <WeightedApyTile rows={rows} weightedApy={weightedApy} loading={loading} />
          </Box>
        </Box>

        {/* Right Side Card: Top Vaults (desktop only) */}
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
            <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>Top Vaults</Typography>
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>APY</Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", flex: 1 }}>
            {loading && !top.length ? (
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
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>No vault qualifies right now.</Typography>
              </Box>
            ) : (
              top.map((r, idx) => {
                const meta = vaultProtocol(r.protocol);
                return (
                  <ButtonBase
                    key={r.address}
                    onClick={() => open(r.address)}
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
                      <TokenLogo code={r.assetCode} issuer={issuer(r.asset)} contract={r.asset} size="2rem" />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {r.name}
                        </Typography>
                        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                          {meta.name} · {compactUsd(r.tvlUsd)}
                        </Typography>
                      </Box>
                    </Box>
                    <Typography
                      sx={{
                        ...TYPE_BODY_S,
                        color: "#37AE7F",
                        flexShrink: 0,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {apyText(r)}
                    </Typography>
                  </ButtonBase>
                );
              })
            )}
          </Box>
        </Box>
      </Box>

      {/* Bottom Full-Width Vaults Directory Card — Portals filters, Grid/List switcher, animated sort headers & 3-col hairline grid */}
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

        {/* All Tracked Vaults (Portals List Table + 3-Col Hairline Card Grid + Positions tab) */}
        <VaultsDirectory
          rows={list}
          assets={assets}
          loading={loading}
          issuerOf={issuer}
          onOpenVault={(address) => open(address)}
          positionByVault={positionByVault}
          showPositions={showPositions}
          onShowPositionsChange={setShowPositions}
          positionsCount={mine.length}
          positionsContent={
            portfolioAddresses.length === 0 ? (
              <Box sx={{ minHeight: "24rem", py: "3rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  Connect your wallet to view your vault positions.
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
                  No active vault deposits yet.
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
                  Browse vaults
                </ButtonBase>
              </Box>
            ) : (
              <Box sx={{ px: "8px", pb: "12px", minHeight: "24rem" }}>
                <DataTable
                  variant="plain"
                  columns={posColumns}
                  rows={mine}
                  isLoading={posFirstLoad}
                  getRowId={(v) => `${v.wallet}:${v.vault}`}
                  onRowClick={(v) => open(v.vault, "withdraw")}
                  defaultSort={{ id: "amount", dir: "desc" }}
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
