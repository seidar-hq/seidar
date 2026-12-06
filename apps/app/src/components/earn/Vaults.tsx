"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import DataTable, { type Column } from "@/components/common/DataTable";
import { StickyCardCap } from "@/components/common/SectionCard";
import TokenLogo from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { formatAmount, formatUsd } from "@/lib/format";
import { usePortfolio, useTokenCatalogue, type VaultRow } from "@/portfolio/usePortfolio";
import { useWallet, walletLabel } from "@/wallet/WalletContext";
import { RowAction } from "./EarnUI";
import { compactUsd } from "./lendData";
import {
  VAULT_PROTOCOLS,
  apyText,
  useVaultList,
  vaultHref,
  vaultProtocol,
  withdrawalText,
  type VaultListRow,
  type VaultTvlPoint,
} from "./vaultData";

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
        <Box component="img" src={meta.logo} alt="" sx={{ width: "1.25rem", height: "1.25rem", borderRadius: "50%", objectFit: "cover" }} />
      )}
      <Typography sx={{ ...TYPE_BODY_S, color: "common.black", whiteSpace: "nowrap" }}>{meta.name}</Typography>
    </Box>
  );
}

const PROTOCOL_COUNT = Object.keys(VAULT_PROTOCOLS).length;
const MIN_TVL = 1_000;
const DELTA_DOWN = "#E8925C";
const DELTA_UP = "#37AE7F";
const PIE_COLORS = ["#5C84FF", "#37AE7F", "#E8925C", "#9B7BFF"];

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
        columnGap: "6px",
        rowGap: "6px",
        ...TYPE_BODY_S,
        color: "grey.200",
      }}
    >
      <Box component="span" sx={inlinePillSx}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ opacity: 0.72 }}>
          <path d="M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15" />
          <circle cx="18" cy="19" r="2.5" />
          <circle cx="6" cy="5" r="2.5" />
        </svg>
        <Box component="span" sx={{ fontSize: "13.5px", fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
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
        <Box component="span" sx={{ fontSize: "13.5px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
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
            sx={{ width: "15px", height: "15px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
          />
        )}
        <Box component="span" sx={{ fontSize: "13.5px", fontWeight: 600, color: "common.black" }}>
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
function fmtPointTime(t: number): string {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Portals-style Tracked TVL tile: headline TVL + live 24h percentage badge + tall smooth area chart. */
function TrackedTvlTile({
  rows,
  totalTvl,
  tvlHistory,
  tvlChange1dPct,
  assets,
  loading,
}: {
  rows: VaultListRow[];
  totalTvl: number;
  tvlHistory: VaultTvlPoint[];
  tvlChange1dPct: number | null;
  assets: MarketAsset[];
  loading: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Build lookup of live underlying asset prices/sparklines for mark-to-market fallback when DB snapshots are sparse.
  const assetByCode = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    for (const a of assets) {
      const k = a.code.toUpperCase();
      if (!map.has(k)) map.set(k, a);
    }
    return map;
  }, [assets]);

  const { points, changePct, changeLabel } = useMemo(() => {
    // 1. Prefer true on-chain aggregate vault_snapshots from /api/vaults when >= 2 points exist.
    if (tvlHistory.length >= 2) {
      const pts = tvlHistory.map((p) => ({ label: fmtPointTime(p.t), value: p.v }));
      let pct = tvlChange1dPct;
      if (pct == null && pts[0].value > 0) {
        pct = ((pts[pts.length - 1].value - pts[0].value) / pts[0].value) * 100;
      }
      return { points: pts, changePct: pct, changeLabel: "today" };
    }

    // 2. Fallback: live 7-day mark-to-market TVL trajectory from each vault's live asset sparkline + 24h change.
    const active = rows.filter((r) => r.tvlUsd > 0);
    if (!active.length || totalTvl <= 0) {
      return { points: [] as { label: string; value: number }[], changePct: null as number | null, changeLabel: "today" };
    }

    let maxSparkLen = 0;
    for (const r of active) {
      const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
      const m = assetByCode.get(baseCode);
      if (m && m.spark.length > maxSparkLen) maxSparkLen = m.spark.length;
    }

    // Live TVL-weighted 24h change from underlying asset prices.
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
      const out: { label: string; value: number }[] = [];
      for (let i = 0; i < maxSparkLen; i++) {
        let sum = 0;
        for (const r of active) {
          const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
          const m = assetByCode.get(baseCode);
          if (m && m.spark.length >= 2) {
            const idx = Math.min(m.spark.length - 1, Math.round((i / (maxSparkLen - 1)) * (m.spark.length - 1)));
            const last = m.spark[m.spark.length - 1];
            const ratio = last > 0 ? m.spark[idx] / last : 1;
            sum += r.tvlUsd * ratio;
          } else {
            sum += r.tvlUsd;
          }
        }
        const dayTs = now - (maxSparkLen - 1 - i) * 86400_000;
        out.push({ label: i === maxSparkLen - 1 ? "Today" : fmtPointTime(dayTs), value: sum });
      }
      return { points: out, changePct: fallbackPct, changeLabel: "today" };
    }

    // 3. Final fallback while market assets load: flat current live TVL.
    return {
      points: [
        { label: "Earlier", value: totalTvl },
        { label: "Today", value: totalTvl },
      ],
      changePct: fallbackPct,
      changeLabel: "today",
    };
  }, [tvlHistory, tvlChange1dPct, rows, totalTvl, assetByCode]);

  const W = 520;
  const H = 136;
  const values = points.map((p) => p.value);
  const minVal = values.length ? Math.min(...values) : 0;
  const maxVal = values.length ? Math.max(...values) : 1;
  // Add gentle vertical headroom so flat or subtle daily moves sit cleanly above the dotted baseline.
  const rawSpan = maxVal - minVal;
  const padSpan = rawSpan > 0 ? rawSpan : Math.max(maxVal * 0.02, 1);
  const yLow = minVal - padSpan * 0.18;
  const yHigh = maxVal + padSpan * 0.25;
  const denom = Math.max(1e-6, yHigh - yLow);

  const baselineY = H - 22;
  const topY = 14;
  const plotH = baselineY - topY;

  const coords = points.map((p, i) => {
    const x = points.length <= 1 ? W : (i / (points.length - 1)) * W;
    const norm = (p.value - yLow) / denom;
    const y = baselineY - Math.max(0, Math.min(1, norm)) * plotH;
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = coords.length ? `${linePath} L${W},${H} L0,${H} Z` : "";
  const activePt = hoverIdx != null && coords[hoverIdx] ? coords[hoverIdx] : null;
  const lastPt = coords.length ? coords[coords.length - 1] : null;

  const isDown = changePct != null && changePct < -0.004;
  const isUp = changePct != null && changePct > 0.004;
  const deltaColor = isDown ? DELTA_DOWN : isUp ? DELTA_UP : "rgba(255,255,255,0.55)";
  const deltaText =
    changePct == null || !Number.isFinite(changePct)
      ? null
      : `${Math.abs(changePct).toFixed(2)}%`;

  return (
    <Box
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: "15rem",
        borderRadius: "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? "#141414" : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ p: "16px 18px 4px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem" }}>
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>Tracked TVL</Typography>
            <Tooltip title="Total value deposited across Stellar vaults tracked on Seidar." arrow placement="top">
              <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.4)", cursor: "help" }} />
            </Tooltip>
          </Box>
          <Typography sx={{ ...TYPE_TITLE_XS, fontSize: "26px", fontWeight: 600, color: "common.black" }}>
            <Shimmer on={loading} width="6.5rem" height="1.65rem">
              {activePt ? compactUsd(activePt.value) : compactUsd(totalTvl)}
            </Shimmer>
          </Typography>
        </Box>

        {activePt ? (
          <Typography
            sx={{
              ...TYPE_BODY_XS,
              color: "grey.200",
              textAlign: "right",
              pt: "3px",
              whiteSpace: "nowrap",
            }}
          >
            {activePt.label}
          </Typography>
        ) : (
          !loading &&
          deltaText != null && (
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
              <Typography component="span" sx={{ fontSize: "14px", fontWeight: 500, color: "grey.200", lineHeight: 1.2 }}>
                {changeLabel}
              </Typography>
            </Box>
          )
        )}
      </Box>

      <Box
        sx={{ width: "100%", height: "9rem", position: "relative", mt: "auto" }}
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
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHoverIdx(Math.round(ratio * (coords.length - 1)));
            }}
          >
            <defs>
              <linearGradient id="seidarVaultTvlGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#37AE7F" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#37AE7F" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            <line
              x1={0}
              x2={W}
              y1={baselineY}
              y2={baselineY}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
              strokeDasharray="3 5"
              vectorEffect="non-scaling-stroke"
            />
            <path d={areaPath} fill="url(#seidarVaultTvlGrad)" />
            <path d={linePath} fill="none" stroke="#37AE7F" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
            {lastPt && !activePt && (
              <circle cx={lastPt.x - 2} cy={lastPt.y} r="3" fill={isDown ? DELTA_DOWN : DELTA_UP} />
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
                <circle cx={activePt.x} cy={activePt.y} r="4" fill="#37AE7F" stroke="#141414" strokeWidth="2" />
              </>
            )}
          </svg>
        )}
      </Box>
    </Box>
  );
}

/** Portals-style Weighted APY tile: taller card with white headline, pill-rounded bars, weighted avg dashed marker & min/max footer. */
function WeightedApyTile({
  rows,
  weightedApy,
  loading,
}: {
  rows: VaultListRow[];
  weightedApy: number | null;
  loading: boolean;
}) {
  const [activeBar, setActiveBar] = useState<number | null>(null);

  const { buckets, minApy, maxApy, markerPct } = useMemo(() => {
    const valid = rows
      .filter((r) => r.apyPct != null && Number.isFinite(r.apyPct) && r.apyPct >= 0 && r.apyPct <= 250)
      .map((r) => r.apyPct as number);
    const BAR_COUNT = 12;
    if (!valid.length) {
      return {
        buckets: Array.from({ length: BAR_COUNT }, (_, i) => ({
          min: i * 2,
          max: (i + 1) * 2,
          count: 0,
          heightPct: 14,
        })),
        minApy: null as number | null,
        maxApy: null as number | null,
        markerPct: null as number | null,
      };
    }
    const lo = Math.min(...valid);
    const hi = Math.max(...valid);
    const span = Math.max(hi - lo, 2);
    const step = span / BAR_COUNT;
    const counts = Array.from({ length: BAR_COUNT }, () => 0);
    for (const v of valid) {
      const idx = Math.min(BAR_COUNT - 1, Math.max(0, Math.floor((v - lo) / step)));
      counts[idx] += 1;
    }
    const maxCount = Math.max(1, ...counts);
    const list = counts.map((count, i) => ({
      min: lo + i * step,
      max: lo + (i + 1) * step,
      count,
      heightPct: count > 0 ? Math.max(22, Math.round((count / maxCount) * 100)) : 10,
    }));
    const avgRatio =
      weightedApy != null && Number.isFinite(weightedApy)
        ? Math.max(4, Math.min(96, ((weightedApy - lo) / span) * 100))
        : null;
    return { buckets: list, minApy: lo, maxApy: hi, markerPct: avgRatio };
  }, [rows, weightedApy]);

  const hovered = activeBar != null ? buckets[activeBar] : null;

  return (
    <Box
      sx={(t) => ({
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minWidth: 0,
        minHeight: "15rem",
        p: "16px 18px 14px",
        borderRadius: "24px",
        overflow: "hidden",
        backgroundColor: t.palette.mode === "dark" ? "#141414" : t.palette.surfaceBg.softInset,
        border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
      })}
    >
      <Box sx={{ display: "flex", flexDirection: "column", gap: "5px" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
            {hovered ? `${hovered.min.toFixed(1)}–${hovered.max.toFixed(1)}% APY` : "Weighted APY"}
          </Typography>
          {!hovered && (
            <Tooltip title="TVL-weighted average APY across tracked vaults with a live rate." arrow placement="top">
              <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.4)", cursor: "help" }} />
            </Tooltip>
          )}
        </Box>
        <Typography sx={{ ...TYPE_TITLE_XS, fontSize: "26px", fontWeight: 600, color: "common.black" }}>
          <Shimmer on={loading} width="5rem" height="1.65rem">
            {hovered
              ? `${hovered.count} vault${hovered.count === 1 ? "" : "s"}`
              : weightedApy != null
                ? `${weightedApy.toFixed(2)}%`
                : "—"}
          </Shimmer>
        </Typography>
      </Box>

      {/* Vertical APY density bars + weighted average dashed marker + min/max range footer */}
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
              height: "6.5rem",
            }}
          >
            {buckets.map((b, i) => {
              const isHovering = activeBar !== null;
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
  const { portfolioWallets, portfolioAddresses } = useWallet();
  const portfolio = usePortfolio();
  const { byContract } = useTokenCatalogue();
  const posBusy = portfolio.vaultsRefreshing;
  const multi = portfolioWallets.length > 1 && portfolioAddresses.length > 1;
  const issuer = (contract: string) => byContract.get(contract)?.issuer ?? null;
  const open = (address: string, mode: "deposit" | "withdraw" = "deposit") => router.push(vaultHref(address, mode));
  const listed = (v: VaultRow) => rows.find((r) => r.address === v.vault);

  const columns: Column<VaultListRow>[] = [
    {
      id: "vault",
      header: "Vault",
      cell: (r) => (
        <VaultCell
          code={r.assetCode}
          issuer={issuer(r.asset)}
          contract={r.asset}
          title={r.name}
          sub={r.curator && r.curator !== vaultProtocol(r.protocol).name ? r.curator : r.assetCode}
        />
      ),
      sortValue: (r) => r.name,
    },
    { id: "protocol", header: "Protocol", cell: (r) => <ProtocolCell id={r.protocol} />, sortValue: (r) => vaultProtocol(r.protocol).name },
    { id: "tvl", header: "TVL", cell: (r) => <Num>{compactUsd(r.tvlUsd)}</Num>, sortValue: (r) => r.tvlUsd },
    {
      id: "apy",
      header: "APY",
      cell: (r) => (
        <Typography
          variant="body1"
          sx={{ ...TYPE_BODY_S, color: "#37AE7F", fontVariantNumeric: "tabular-nums" }}
          title={r.apySource === "advertised" ? "Advertised by the vault curator" : "Measured from on-chain share price"}
        >
          {apyText(r)}
        </Typography>
      ),
      sortValue: (r) => r.apyPct ?? -1,
    },
    { id: "asset", header: "Asset", cell: (r) => <Num>{r.assetCode}</Num> },
    { id: "withdrawals", header: "Withdrawals", cell: (r) => <Num>{r.paused ? "Paused" : withdrawalText(r)}</Num> },
    {
      id: "action",
      header: "Action",
      align: "center",
      cell: (r) => <RowAction label="Deposit" disabled={!!r.paused} tip={r.paused ? "This vault is paused" : null} onClick={() => open(r.address)} />,
    },
  ];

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
  const myDepositsUsd = portfolio.vaults.reduce((sum, v) => sum + v.usd, 0);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%", pb: "2rem" }}>
      {/* Top Row (Portals type/vaults.html structure): Left Summary Card + Right Card side-by-side */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
          gap: "12px",
          alignItems: "stretch",
        }}
      >
        {/* Left Main Card: Description + Tracked TVL & Weighted APY tiles + Key Metrics */}
        <Box
          className="seidar-card"
          sx={(t) => ({
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            p: "16px",
            borderRadius: "24px",
            backgroundColor: t.palette.surfaceBg.section,
            border: `1px solid ${t.palette.border.main1000}`,
          })}
        >
          <StickyCardCap />

          <VaultsSummaryLine rows={rows} totalTvl={totalTvl} loading={loading} />

          {/* Tracked TVL + Weighted APY tiles */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "minmax(0, 2.35fr) minmax(14rem, 1fr)" },
              gap: "8px",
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

          {/* Key Metrics strip */}
          <Box
            sx={(t) => ({
              mt: "auto",
              pt: "12px",
              borderTop: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
              display: "grid",
              gridTemplateColumns: {
                xs: "repeat(2, minmax(0, 1fr))",
                sm: portfolio.addresses.length > 0 ? "repeat(4, minmax(0, 1fr))" : "repeat(3, minmax(0, 1fr))",
              },
              gap: "12px",
            })}
          >
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Tracked Vaults</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                <Shimmer on={loading} width="3rem" height="1.25rem">{formatAmount(rows.length, 0)}</Shimmer>
              </Typography>
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Best APY</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "#37AE7F", fontVariantNumeric: "tabular-nums" }}>
                <Shimmer on={loading} width="4rem" height="1.25rem">{top[0] ? apyText(top[0]) : "—"}</Shimmer>
              </Typography>
            </Box>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Protocols</Typography>
              <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {PROTOCOL_COUNT}
              </Typography>
            </Box>
            {portfolio.addresses.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>Your Deposits</Typography>
                <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                  <Shimmer on={portfolio.vaultsLoading || posBusy} width="4.5rem" height="1.25rem">
                    {formatUsd(myDepositsUsd)}
                  </Shimmer>
                </Typography>
              </Box>
            )}
          </Box>
        </Box>

        {/* Right Side Card: Top Vaults */}
        <Box
          className="seidar-card"
          sx={(t) => ({
            display: "flex",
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

          <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
            {loading && !top.length ? (
              Array.from({ length: 5 }).map((_, i) => (
                <Box
                  key={i}
                  sx={(t) => ({
                    height: "3.125rem",
                    borderRadius: "14px",
                    backgroundColor: t.palette.mode === "dark" ? "#171717" : t.palette.surfaceBg.softInset,
                  })}
                />
              ))
            ) : !top.length ? (
              <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", py: "2rem" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>No vault qualifies right now.</Typography>
              </Box>
            ) : (
              top.map((r) => {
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
                      px: "12px",
                      py: "9px",
                      borderRadius: "14px",
                      textAlign: "left",
                      backgroundColor: t.palette.mode === "dark" ? "#171717" : t.palette.surfaceBg.softInset,
                      border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.06)" : t.palette.border.main1000}`,
                      transition: "background-color 140ms ease, border-color 140ms ease",
                      "&:hover": {
                        backgroundColor: t.palette.mode === "dark" ? "#202020" : t.palette.grey[800],
                        borderColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.14)" : t.palette.border.main600,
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

      {/* Bottom Full-Width Vaults Table Card — flat directly on the main card (no nested inset box) */}
      <Box
        className="seidar-card"
        sx={(t) => ({
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          p: "16px",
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

        {/* Your Deposits table (when connected with vault balances) */}
        {(mine.length > 0 || (portfolio.vaultsLoading && portfolio.addresses.length > 0)) && (
          <DataTable
            from="portfolio"
            title="Your Deposits"
            columns={posColumns}
            rows={mine}
            isLoading={portfolio.vaultsLoading && mine.length === 0}
            getRowId={(v) => `${v.wallet}:${v.vault}`}
            onRowClick={(v) => open(v.vault, "withdraw")}
            defaultSort={{ id: "amount", dir: "desc" }}
          />
        )}

        {/* All Tracked Vaults Table */}
        <DataTable
          from="portfolio"
          columns={columns}
          rows={list}
          isLoading={loading}
          emptyDataText="No vaults available right now"
          emptyMinHeight="12rem"
          getRowId={(r) => r.address}
          onRowClick={(r) => open(r.address)}
          pageSize={15}
          defaultSort={{ id: "tvl", dir: "desc" }}
        />
      </Box>
    </Box>
  );
}
