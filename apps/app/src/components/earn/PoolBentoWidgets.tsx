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
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import { assetHref, compactNum, type MarketAsset } from "@/components/market/marketData";
import { formatAmount } from "@/lib/format";
import { splitBaselineSegments } from "./chartSegments";
import { compactUsd, pct } from "./lendData";
import type { ClInfo } from "./PoolRange";
import { feeText, poolTypeLabel, venueMeta, type Pool, type PoolLeg } from "./poolData";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";
const BLUE = "#75A5FF";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const PoolBentoTile = styled(Box)({
  borderRadius: "20px",
  backgroundColor: "#0E0E0E",
  border: "1px solid rgba(255, 255, 255, 0.065)",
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

function fmtShortDate(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function fmtPxCompact(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000) return formatAmount(v, 2);
  if (v >= 1) return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toPrecision(3);
}

function fmtUsdPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000) return `$${formatAmount(v, 2)}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v >= 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toPrecision(3)}`;
}

function shortAddr(addr: string): string {
  if (!addr || addr.length <= 10) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

function DeltaBadge({
  value,
  suffix = "%",
  note,
}: {
  value: number | null | undefined;
  suffix?: string;
  note: string;
}) {
  if (value == null || !Number.isFinite(value)) return null;
  const positive = value >= 0;
  const color = positive ? GREEN : ORANGE;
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

/** Tile 1 (4 cols): Interactive TVL split-baseline line chart. */
export function PoolTvlBentoTile({
  pool,
  tvlPoints,
}: {
  pool: Pool;
  tvlPoints: { t: number; v: number }[];
}) {
  const uid = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const meta = venueMeta(pool.protocol);

  const chartPts = useMemo(() => {
    if (tvlPoints.length >= 2) return tvlPoints.slice(-30);
    if (pool.tvlUsd != null && pool.tvlUsd > 0) {
      const now = Date.now();
      return Array.from({ length: 7 }, (_, i) => ({
        t: now - (6 - i) * 86_400_000,
        v: pool.tvlUsd!,
      }));
    }
    return [];
  }, [tvlPoints, pool.tvlUsd]);

  const W = 440;
  const H = 74;
  const padY = 8;

  const { coords, baselineY, segments } = useMemo(() => {
    if (chartPts.length < 2) {
      return { coords: [] as { x: number; y: number; t: number; v: number }[], baselineY: H / 2, segments: [] };
    }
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
  const startVal = chartPts[0]?.v ?? pool.tvlUsd ?? 0;
  const currentVal = hovered ? hovered.v : (pool.tvlUsd ?? chartPts[chartPts.length - 1]?.v ?? null);
  const deltaPct =
    startVal > 0 && currentVal != null ? ((currentVal - startVal) / startVal) * 100 : null;
  const deltaNote = hovered ? fmtShortDate(hovered.t) : `${chartPts.length}d`;

  return (
    <PoolBentoTile
      sx={{ minHeight: "176px", justifyContent: "space-between", gap: "8px", overflow: "hidden" }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={LABEL_SX}>TVL</Typography>
          <Typography sx={VALUE_SX}>{compactUsd(currentVal)}</Typography>
        </Box>
        <DeltaBadge value={deltaPct} suffix="%" note={deltaNote} />
      </Box>

      {coords.length >= 2 ? (
        <Box sx={{ mx: "-14px", mb: "-6px", mt: "auto", position: "relative" }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ width: "100%", height: "74px", display: "block", cursor: "crosshair" }}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              setHoverIdx(Math.round(ratio * (coords.length - 1)));
            }}
          >
            <defs>
              <linearGradient id={`${uid}-ptvl-pos`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={GREEN} stopOpacity="0.22" />
                <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
              </linearGradient>
              <linearGradient id={`${uid}-ptvl-neg`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ORANGE} stopOpacity="0" />
                <stop offset="100%" stopColor={ORANGE} stopOpacity="0.24" />
              </linearGradient>
            </defs>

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
                  fill={`url(#${uid}-${seg.side === "above" ? "ptvl-pos" : "ptvl-neg"})`}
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
        <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.44)", mt: "auto" }}>
          Locked in {meta.name} on Stellar
        </Typography>
      )}
    </PoolBentoTile>
  );
}

/** Tile 2 (4 cols): Liquidity distribution histogram (live CL tick bins or pool invariant range). */
export function LiquidityDistBentoTile({
  pool,
  cl,
  clInfo,
  spot,
}: {
  pool: Pool;
  cl: boolean;
  clInfo: ClInfo | null;
  spot: number | null;
}) {
  const [hoverBin, setHoverBin] = useState<number | null>(null);
  const quoteCode = pool.legs[1]?.code ?? "";
  const baseCode = pool.legs[0]?.code ?? "";

  const bins = useMemo(() => {
    const raw = (clInfo?.bins ?? []).filter((b) => b.lo > 0 && b.hi > b.lo);
    if (!raw.length) return [];
    // Resample to 32 crisp bars
    const count = 32;
    const minP = raw[0].lo;
    const maxP = raw[raw.length - 1].hi;
    if (!(maxP > minP)) return [];
    const logLo = Math.log(minP);
    const logHi = Math.log(maxP);
    const out: { lo: number; hi: number; liquidity: number; isSpot: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const p0 = Math.exp(logLo + (i / count) * (logHi - logLo));
      const p1 = Math.exp(logLo + ((i + 1) / count) * (logHi - logLo));
      let acc = 0;
      let weight = 0;
      for (const b of raw) {
        const overlap = Math.min(p1, b.hi) - Math.max(p0, b.lo);
        if (overlap > 0) {
          acc += b.liquidity * overlap;
          weight += overlap;
        }
      }
      const liq = weight > 0 ? acc / weight : 0;
      const s = clInfo?.price ?? spot ?? 0;
      out.push({ lo: p0, hi: p1, liquidity: liq, isSpot: s >= p0 && s <= p1 });
    }
    return out;
  }, [clInfo, spot]);

  const maxLiq = useMemo(() => Math.max(0, ...bins.map((b) => b.liquidity)), [bins]);
  const activeBin = hoverBin != null ? bins[hoverBin] : null;
  const spotIdx = bins.findIndex((b) => b.isSpot);

  return (
    <PoolBentoTile
      sx={{ minHeight: "176px", justifyContent: "space-between", gap: "10px" }}
      onMouseLeave={() => setHoverBin(null)}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={LABEL_SX}>Liquidity distribution</Typography>
          <Typography sx={{ ...VALUE_SX, fontSize: "20px", lineHeight: "24px" }} noWrap>
            {activeBin
              ? `${fmtPxCompact(activeBin.lo)} – ${fmtPxCompact(activeBin.hi)}`
              : spot != null
                ? `${fmtPxCompact(spot)} ${quoteCode}`
                : poolTypeLabel(pool.poolType)}
          </Typography>
        </Box>
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: activeBin ? GREEN : "rgba(255,255,255,0.44)", whiteSpace: "nowrap", pt: "2px", fontVariantNumeric: "tabular-nums" }}>
          {activeBin && maxLiq > 0
            ? `${Math.round((activeBin.liquidity / maxLiq) * 100)}% peak depth`
            : cl
              ? clInfo?.tickSpacing
                ? `Spacing ${clInfo.tickSpacing}`
                : "Concentrated"
              : poolTypeLabel(pool.poolType)}
        </Typography>
      </Box>

      {bins.length > 0 && maxLiq > 0 ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
          <Box
            sx={{
              position: "relative",
              height: "74px",
              display: "flex",
              alignItems: "flex-end",
              gap: "3px",
              pt: "6px",
            }}
          >
            {bins.map((b, i) => {
              const hPct = b.liquidity > 0 ? Math.max(8, (b.liquidity / maxLiq) * 100) : 3;
              const isHov = hoverBin === i;
              const isNearSpot = spotIdx >= 0 && Math.abs(i - spotIdx) <= 2;
              return (
                <Box
                  key={i}
                  onMouseEnter={() => setHoverBin(i)}
                  sx={{
                    flex: 1,
                    height: "100%",
                    display: "flex",
                    alignItems: "flex-end",
                    cursor: "crosshair",
                    position: "relative",
                  }}
                >
                  <Box
                    sx={{
                      width: "100%",
                      height: `${hPct.toFixed(1)}%`,
                      borderRadius: "3px 3px 1px 1px",
                      backgroundColor: b.isSpot
                        ? "#56D8A0"
                        : isHov
                          ? GREEN
                          : b.liquidity > 0
                            ? isNearSpot
                              ? "rgba(55, 174, 127, 0.72)"
                              : "rgba(55, 174, 127, 0.36)"
                            : "rgba(255, 255, 255, 0.06)",
                      transition: "background-color 110ms ease",
                    }}
                  />
                </Box>
              );
            })}
          </Box>
          <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "rgba(255,255,255,0.40)", fontVariantNumeric: "tabular-nums" }}>
            <span>{fmtPxCompact(bins[0].lo)}</span>
            <span style={{ color: GREEN }}>Spot {fmtPxCompact(clInfo?.price ?? spot ?? 0)}</span>
            <span>{fmtPxCompact(bins[bins.length - 1].hi)}</span>
          </Box>
        </Box>
      ) : (
        /* Full-range / non-CL pools: clean uniform liquidity band across 0 -> ∞ */
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", mt: "auto" }}>
          <Box
            sx={{
              height: "54px",
              borderRadius: "10px",
              background:
                pool.poolType === "stable"
                  ? "linear-gradient(90deg, rgba(55,174,127,0.06) 0%, rgba(55,174,127,0.34) 50%, rgba(55,174,127,0.06) 100%)"
                  : "linear-gradient(180deg, rgba(55,174,127,0.22) 0%, rgba(55,174,127,0.06) 100%)",
              border: "1px solid rgba(55, 174, 127, 0.18)",
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Box
              aria-hidden
              sx={{
                position: "absolute",
                left: "50%",
                top: 0,
                bottom: 0,
                width: "1px",
                borderLeft: "1px dashed rgba(55, 174, 127, 0.65)",
              }}
            />
            <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.68)", px: "10px", py: "2px", borderRadius: "9999px", backgroundColor: "rgba(20,20,20,0.85)" }}>
              {cl
                ? "Loading on-chain tick distribution…"
                : pool.poolType === "stable"
                  ? "Amplified peg curve around 1:1"
                  : `Full-range liquidity (0 → ∞ ${quoteCode}/${baseCode})`}
            </Typography>
          </Box>
        </Box>
      )}
    </PoolBentoTile>
  );
}

/** Tile 3 (4 cols): Daily Volume bar chart with interactive hover readout. */
export function VolumeBarsBentoTile({
  pool,
  history,
  vol24,
}: {
  pool: Pool;
  history: { t: number; tvlUsd: number; volumeUsd: number }[];
  vol24: number | null;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const bars = useMemo(() => {
    const sorted = [...history]
      .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.volumeUsd) && p.volumeUsd >= 0)
      .sort((a, b) => a.t - b.t)
      .slice(-14);
    if (sorted.length >= 2) return sorted;
    if (vol24 != null) {
      const now = Date.now();
      return Array.from({ length: 7 }, (_, i) => ({
        t: now - (6 - i) * 86_400_000,
        tvlUsd: pool.tvlUsd ?? 0,
        volumeUsd: i === 6 ? vol24 : (pool.volume7dUsd != null ? pool.volume7dUsd / 7 : 0),
      }));
    }
    return [];
  }, [history, vol24, pool.tvlUsd, pool.volume7dUsd]);

  const maxVol = useMemo(() => Math.max(0, ...bars.map((b) => b.volumeUsd)), [bars]);
  const totalWindow = useMemo(() => bars.reduce((s, b) => s + b.volumeUsd, 0), [bars]);
  const hovered = hoverIdx != null ? bars[hoverIdx] : null;

  return (
    <PoolBentoTile
      sx={{ minHeight: "176px", justifyContent: "space-between", gap: "10px" }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={LABEL_SX}>Volume</Typography>
          <Box sx={{ display: "flex", alignItems: "baseline", gap: "6px" }}>
            <Typography sx={VALUE_SX}>{compactUsd(hovered ? hovered.volumeUsd : vol24)}</Typography>
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.42)" }}>
              {hovered ? fmtShortDate(hovered.t) : "/ 24h"}
            </Typography>
          </Box>
        </Box>
        {totalWindow > 0 && (
          <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.48)", pt: "2px", fontVariantNumeric: "tabular-nums" }}>
            {compactUsd(totalWindow)} ({bars.length}d)
          </Typography>
        )}
      </Box>

      {bars.length > 0 ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
          <Box sx={{ height: "72px", display: "flex", alignItems: "flex-end", gap: "4px" }}>
            {bars.map((b, i) => {
              const hPct = maxVol > 0 ? (b.volumeUsd > 0 ? Math.max(10, (b.volumeUsd / maxVol) * 100) : 4) : 6;
              const isHov = hoverIdx === i;
              const isLast = i === bars.length - 1;
              return (
                <Box
                  key={b.t}
                  onMouseEnter={() => setHoverIdx(i)}
                  sx={{
                    flex: 1,
                    height: "100%",
                    display: "flex",
                    alignItems: "flex-end",
                    cursor: "crosshair",
                  }}
                >
                  <Box
                    sx={{
                      width: "100%",
                      height: `${hPct.toFixed(1)}%`,
                      borderRadius: "4px 4px 1px 1px",
                      backgroundColor: isHov
                        ? "#56D8A0"
                        : b.volumeUsd > 0
                          ? isLast
                            ? GREEN
                            : "rgba(55, 174, 127, 0.45)"
                          : "rgba(255, 255, 255, 0.08)",
                      transition: "background-color 110ms ease",
                    }}
                  />
                </Box>
              );
            })}
          </Box>
          <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "rgba(255,255,255,0.38)", fontVariantNumeric: "tabular-nums" }}>
            <span>{fmtShortDate(bars[0].t)}</span>
            <span>{fmtShortDate(bars[bars.length - 1].t)}</span>
          </Box>
        </Box>
      ) : (
        <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.42)", mt: "auto" }}>
          Collecting daily swap volume
        </Typography>
      )}
    </PoolBentoTile>
  );
}

/** Tile 4 (2 cols): TVL Split across pool reserves with segmented weight bar. */
export function TvlSplitBentoTile({
  pool,
  usd,
}: {
  pool: Pool;
  usd: (i: number) => number | null;
}) {
  const SEG_COLORS = [GREEN, BLUE, ORANGE];
  const legs = useMemo(() => {
    const res = pool.reserves ?? [];
    const items = pool.legs.map((leg, i) => {
      const r = res[i];
      const amount = r ? r.amount / 10 ** (r.decimals ?? leg.decimals ?? 7) : 0;
      const px = usd(i);
      const valUsd = px != null && px > 0 ? amount * px : null;
      return { leg, amount, valUsd };
    });
    const knownSum = items.reduce((s, x) => s + (x.valUsd ?? 0), 0);
    return items.map((x, idx) => ({
      ...x,
      sharePct:
        knownSum > 0 && x.valUsd != null
          ? (x.valUsd / knownSum) * 100
          : items.length > 0
            ? 100 / items.length
            : 50,
      color: SEG_COLORS[idx % SEG_COLORS.length],
    }));
  }, [pool.legs, pool.reserves, usd]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PoolBentoTile sx={{ minHeight: "176px", justifyContent: "space-between", gap: "10px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <Typography sx={LABEL_SX}>TVL split</Typography>
        <Typography sx={{ ...VALUE_SX, fontSize: "20px", lineHeight: "24px" }} noWrap>
          {legs.map((l) => `${Math.round(l.sharePct)}%`).join(" / ")}
        </Typography>
      </Box>

      {/* Segmented weight bar (same bar design as the Vault Signal tile) */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "5px", height: "34px", width: "100%" }}>
        {legs.map((l) => (
          <Box
            key={l.leg.contract}
            sx={{
              flex: Math.max(4, l.sharePct),
              height: "30px",
              borderRadius: "7px",
              backgroundColor: l.color,
              opacity: 0.85,
              transition: "flex 200ms ease",
            }}
          />
        ))}
      </Box>

      {/* Per-token live reserve amounts */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
        {legs.map((l) => (
          <Box key={l.leg.contract} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", minWidth: 0 }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
              <Box sx={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: l.color, flexShrink: 0 }} />
              <TokenLogo code={l.leg.code} issuer={l.leg.issuer} contract={l.leg.contract} size="14px" />
              <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.82)" }}>
                {l.leg.code}
              </Typography>
            </Box>
            <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.62)", fontVariantNumeric: "tabular-nums" }}>
              {l.amount > 0 ? compactNum(l.amount) : "—"}
            </Typography>
          </Box>
        ))}
      </Box>
    </PoolBentoTile>
  );
}

/** Tile 5 (2 cols): 24h Fees with diagonal hatched emerald bar & fee-tier pill. */
export function Fees24hBentoTile({
  pool,
  fees24,
}: {
  pool: Pool;
  fees24: number | null;
}) {
  const hasFees = fees24 != null && Number.isFinite(fees24);
  return (
    <PoolBentoTile sx={{ minHeight: "176px", justifyContent: "space-between", gap: "10px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        <Tooltip title="Estimated swap fees earned by liquidity providers over the last 24 hours." arrow placement="top">
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", width: "fit-content", cursor: "help" }}>
            <Typography sx={LABEL_SX}>24h fees</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.36)" }} />
          </Box>
        </Tooltip>
        <Typography sx={{ ...VALUE_SX, fontSize: "22px", color: hasFees && fees24 > 0 ? GREEN : "#FFFFFF" }}>
          {hasFees ? compactUsd(fees24) : "$—"}
        </Typography>
      </Box>

      {/* Diagonal hatched bar + dashed baseline + centered fee tier pill */}
      <Box sx={{ position: "relative", flex: 1, minHeight: "54px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <Box sx={{ position: "relative", width: "100%", py: "8px" }}>
          <Box
            sx={{
              position: "relative",
              height: "24px",
              width: "100%",
              borderTop: hasFees && fees24 > 0 ? `2px solid ${GREEN}` : "1px dashed rgba(255,255,255,0.22)",
              borderBottom: "1px dashed rgba(255,255,255,0.22)",
              backgroundImage:
                hasFees && fees24 > 0
                  ? "repeating-linear-gradient(-45deg, rgba(55, 174, 127, 0.50) 0px, rgba(55, 174, 127, 0.50) 1.5px, transparent 1.5px, transparent 7px)"
                  : "none",
            }}
          />
          <Box
            sx={{
              position: "absolute",
              left: "50%",
              bottom: "-3px",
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
            {feeText(pool.feeBps)} fee
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums" }}>
        <span>Fee APY</span>
        <span style={{ color: pool.feeApyPct != null ? GREEN : "rgba(255,255,255,0.6)", fontWeight: 600 }}>
          {pct(pool.feeApyPct ?? pool.apyPct)}
        </span>
      </Box>
    </PoolBentoTile>
  );
}

/** Tile 6 & 7 (4 cols each): Token Info card (Market Cap, FDV, Supply, and % moves across 24h / 7d / 30d / 90d). */
export function PoolTokenInfoBentoTile({
  leg,
  market,
  livePrice,
  changes,
}: {
  leg: PoolLeg;
  market: MarketAsset | null;
  livePrice: number | null;
  changes: { d1?: number | null; d7?: number | null; d30?: number | null; d90?: number | null };
}) {
  const px = livePrice ?? market?.price ?? null;
  const supply = market?.supply && market.supply > 0 ? market.supply : null;
  const mcap = market?.marketCap != null && market.marketCap > 0 ? market.marketCap : null;
  const fdv = supply != null && px != null ? supply * px : mcap;
  const href = market
    ? assetHref(market)
    : assetHref({ code: leg.code, issuer: leg.issuer, contract: leg.issuer ? null : leg.contract });

  const c24 = changes.d1 ?? market?.change24h ?? null;
  const c7 = changes.d7 ?? market?.change7d ?? null;
  const c30 = changes.d30 ?? null;
  const c90 = changes.d90 ?? null;

  const pctCells = [
    { label: "24h", val: c24 },
    { label: "7d", val: c7 },
    { label: "30d", val: c30 },
    { label: "90d", val: c90 },
  ];

  return (
    <PoolBentoTile sx={{ minHeight: "176px", justifyContent: "space-between", gap: "12px" }}>
      {/* Header: Token Logo + Code/Name + Live Price */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
        <Box
          component={Link}
          href={href}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            minWidth: 0,
            textDecoration: "none",
            color: "#FFFFFF",
            "&:hover .tok-title": { textDecoration: "underline" },
          }}
        >
          <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="26px" />
          <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <Typography className="tok-title" noWrap sx={{ fontSize: "15px", fontWeight: 600, color: "#FFFFFF", lineHeight: "18px" }}>
              {leg.code}
            </Typography>
            <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.44)", lineHeight: "16px" }}>
              {market?.name || "Stellar asset"}
            </Typography>
          </Box>
        </Box>
        <Typography sx={{ fontSize: "18px", fontWeight: 500, color: "#FFFFFF", letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>
          {fmtUsdPrice(px)}
        </Typography>
      </Box>

      {/* Market Cap / FDV / Supply row */}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>Market cap</Typography>
          <Typography noWrap sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
            {compactUsd(mcap)}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>FDV</Typography>
          <Typography noWrap sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
            {compactUsd(fdv)}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>Supply</Typography>
          <Typography noWrap sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
            {supply != null ? compactNum(supply) : "—"}
          </Typography>
        </Box>
      </Box>

      {/* Multi-timeframe % change tiles (label on top, value below; red when negative) */}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px", mt: "auto" }}>
        {pctCells.map((c) => {
          const valid = c.val != null && Number.isFinite(c.val);
          const pos = valid && c.val! >= 0;
          const color = !valid ? "rgba(255,255,255,0.42)" : pos ? GREEN : "error.main";
          return (
            <Box
              key={c.label}
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: "4px",
                py: "10px",
                px: "12px",
                borderRadius: "12px",
                backgroundColor: "surfaceBg.softInset",
                border: (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.48)", lineHeight: "16px" }}>
                {c.label}
              </Typography>
              <Typography noWrap sx={{ fontSize: "16px", fontWeight: 600, color, lineHeight: "20px", letterSpacing: "-0.01em" }}>
                {valid ? `${pos ? "+" : ""}${c.val!.toFixed(Math.abs(c.val!) >= 10 ? 1 : 2)}%` : "—"}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </PoolBentoTile>
  );
}

/** Tile 8 (5 cols): Editorial Pool Revenue Model card matching Vault's RevenueModelBentoTile. */
export function PoolRevenueModelTile({
  pool,
  cl,
}: {
  pool: Pool;
  cl: boolean;
}) {
  const meta = venueMeta(pool.protocol);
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
  } as const;

  return (
    <PoolBentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "12px" }}>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Typography sx={LABEL_SX}>Revenue model</Typography>
          <Box
            sx={{
              px: "7px",
              py: "1px",
              borderRadius: "6px",
              backgroundColor: "rgba(255, 255, 255, 0.06)",
              color: "rgba(255, 255, 255, 0.72)",
              fontSize: "11px",
              fontWeight: 600,
              lineHeight: "16px",
            }}
          >
            {poolTypeLabel(pool.poolType)}
          </Box>
        </Box>

        <Typography component="div" sx={{ fontSize: "16px", fontWeight: 500, lineHeight: 1.42, letterSpacing: "-0.01em", color: "#FFFFFF" }}>
          Traders swapping in this{" "}
          <Box component="span" sx={chipSx}>
            {meta.logo && (
              <Box component="img" src={meta.logo} alt="" sx={{ width: "13px", height: "13px", borderRadius: "3px", objectFit: "contain" }} />
            )}
            {meta.name}
          </Box>{" "}
          pool pay{" "}
          <Box
            component="span"
            sx={{
              textDecorationLine: "underline",
              textDecorationStyle: "dotted",
              textDecorationColor: "rgba(117, 165, 255, 0.65)",
              textUnderlineOffset: "3px",
            }}
          >
            {feeText(pool.feeBps)} swap fees
          </Box>{" "}
          {cl
            ? "to LPs whose tick ranges cover the active spot price. Seidar reads live fees and reserves directly on Stellar."
            : "pro-rata to liquidity providers, so yield moves directly with on-chain trading volume."}
        </Typography>
      </Box>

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
          Measured on-chain
        </Box>
        {pool.feeApyPct != null && (
          <Box
            sx={{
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
            Fee APY {pct(pool.feeApyPct)}
          </Box>
        )}
        {(pool.rewardsApyPct ?? 0) > 0 && (
          <Box
            sx={{
              px: "9px",
              py: "3px",
              borderRadius: "9999px",
              backgroundColor: "rgba(117, 165, 255, 0.10)",
              border: "1px solid rgba(117, 165, 255, 0.22)",
              fontSize: "11.5px",
              fontWeight: 500,
              color: BLUE,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Rewards {pct(pool.rewardsApyPct)}
          </Box>
        )}
      </Box>
    </PoolBentoTile>
  );
}

/** Tile 9 (3 cols): Tree-connector Contracts tile matching Vault's ContractsTreeBentoTile. */
export function PoolContractsTreeTile({
  pool,
  onCopyAddress,
}: {
  pool: Pool;
  onCopyAddress: (addr: string) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const meta = venueMeta(pool.protocol);

  const handleCopy = (key: string, addr: string) => {
    onCopyAddress(addr);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  };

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
    <PoolBentoTile sx={{ minHeight: "172px", justifyContent: "space-between", gap: "10px" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <PairLogos legs={pool.legs} size="16px" />
          <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.52)" }}>
            {meta.name}
          </Typography>
        </Box>
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.72)", fontVariantNumeric: "tabular-nums" }}>
          {pool.trades7d != null ? `${pool.trades7d.toLocaleString()} swaps / 7d` : "Stellar Mainnet"}
        </Typography>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", mt: "auto" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "rgba(255,255,255,0.52)", minWidth: 0 }}>
            <DescriptionOutlinedIcon sx={{ fontSize: "13px", flexShrink: 0 }} />
            <Typography noWrap sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>
              Contract
            </Typography>
          </Box>
          {renderAddrLink("pool", pool.address)}
        </Box>

        {pool.legs.map((leg, idx) => {
          const isLast = idx === pool.legs.length - 1;
          return (
            <Box
              key={leg.contract}
              sx={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                pl: "15px",
              }}
            >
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
                {leg.code}
              </Typography>
              {renderAddrLink(leg.code, leg.contract)}
            </Box>
          );
        })}
      </Box>
    </PoolBentoTile>
  );
}
