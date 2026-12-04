"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import PeriodButtons from "@/components/common/PeriodButtons";
import { fmtCompactUsd } from "./usePredict";

export type ProbRange = "1h" | "6h" | "1d" | "1w" | "1m" | "max";

export type ProbSeries = {
  id: string;
  label: string;
  shortLabel?: string;
  color: string;
  currentProb: number;
  points: Array<{ t: number; p: number }>;
};

const RANGES: Array<{ value: ProbRange; label: string }> = [
  { value: "1h", label: "1h" },
  { value: "6h", label: "6h" },
  { value: "1d", label: "1d" },
  { value: "1w", label: "1w" },
  { value: "1m", label: "1m" },
  { value: "max", label: "All" },
];

const beaconPulse = keyframes`
  0%, 100% { transform: scale(1); opacity: 0.65; }
  50% { transform: scale(1.85); opacity: 0.1; }
`;

function toMs(t: number): number {
  return t < 1e12 ? t * 1000 : t;
}

function fmtAxisTime(ms: number, intraday: boolean): string {
  const d = new Date(ms);
  if (intraday) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtHoverTime(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

function fmtCalloutPct(p: number, resolved?: boolean): string {
  const clamped = Math.max(0, Math.min(100, p * 100));
  if (resolved) {
    if (clamped >= 99.95) return "100.0%";
    if (clamped <= 0.05) return "0.0%";
  }
  if (clamped > 0 && clamped < 10) return `${clamped.toFixed(1)}%`;
  return `${Math.round(clamped)}%`;
}

function sampleAtTime(pts: Array<{ t: number; p: number }>, targetMs: number, fallback: number): number {
  if (pts.length === 0) return fallback;
  if (targetMs <= pts[0].t) return pts[0].p;
  if (targetMs >= pts[pts.length - 1].t) return pts[pts.length - 1].p;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= targetMs) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = b.t - a.t;
  if (span <= 0) return b.p;
  const ratio = (targetMs - a.t) / span;
  return a.p + (b.p - a.p) * ratio;
}

function resolveLabelY(
  items: Array<{ id: string; rawY: number }>,
  minY: number,
  maxY: number,
  minGap = 44,
): Record<string, number> {
  if (items.length === 0) return {};
  const sorted = [...items].sort((a, b) => a.rawY - b.rawY);
  const ys = sorted.map((it) => Math.max(minY, Math.min(maxY, it.rawY)));
  for (let pass = 0; pass < 6; pass += 1) {
    for (let i = 1; i < ys.length; i += 1) {
      if (ys[i] - ys[i - 1] < minGap) {
        const push = minGap - (ys[i] - ys[i - 1]);
        ys[i - 1] -= push * 0.45;
        ys[i] += push * 0.55;
      }
    }
    if (ys[0] < minY) {
      const shift = minY - ys[0];
      ys[0] = minY;
      for (let i = 1; i < ys.length; i += 1) {
        if (ys[i] < ys[i - 1] + minGap) ys[i] = ys[i - 1] + minGap;
        else ys[i] += shift * 0.25;
      }
    }
    const last = ys.length - 1;
    if (ys[last] > maxY) {
      ys[last] = maxY;
      for (let i = last - 1; i >= 0; i -= 1) {
        if (ys[i] > ys[i + 1] - minGap) ys[i] = ys[i + 1] - minGap;
      }
    }
    if (ys[0] < minY) ys[0] = minY;
  }
  const out: Record<string, number> = {};
  sorted.forEach((it, idx) => {
    out[it.id] = ys[idx];
  });
  return out;
}

/**
 * Multi-line probability chart (0-100% dashed gridlines, pulsing live endpoint beacons,
 * right-aligned outcome + percentage callouts, hover crosshair, and bottom Vol + range controls).
 */
export function PredictProbabilityChart({
  series,
  range,
  onRangeChange,
  volume,
  loading = false,
  resolved = false,
  height = 300,
}: {
  series: ProbSeries[];
  range: ProbRange;
  onRangeChange: (r: ProbRange) => void;
  volume: number;
  loading?: boolean;
  resolved?: boolean;
  height?: number;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(660);
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const [fallbackNow, setFallbackNow] = useState(0);

  useEffect(() => {
    setFallbackNow(Date.now());
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const normalizedSeries = useMemo(() => {
    return series.map((s) => {
      const raw = s.points
        .map((pt) => ({ t: toMs(pt.t), p: Math.max(0, Math.min(1, pt.p)) }))
        .filter((pt) => Number.isFinite(pt.t) && Number.isFinite(pt.p))
        .sort((a, b) => a.t - b.t);
      return {
        ...s,
        pts: raw,
      };
    });
  }, [series]);

  const singleLine = normalizedSeries.length === 1;
  const PAD_L = singleLine ? 4 : 42;
  const PAD_T = 14;
  const PAD_B = 22;
  const RIGHT_LANE = singleLine ? 46 : width < 440 ? 84 : 114;
  const TIP_GAP = singleLine ? 14 : 0;
  const plotW = Math.max(120, width - PAD_L - RIGHT_LANE);
  const curveW = Math.max(80, plotW - TIP_GAP);
  const plotH = Math.max(120, height - PAD_T - PAD_B);

  const { tMin, tMax, yMin, yMax, yTicks } = useMemo(() => {
    let minT = Infinity;
    let maxT = -Infinity;
    let maxP = 0;
    for (const s of normalizedSeries) {
      if (s.currentProb > maxP) maxP = s.currentProb;
      for (const pt of s.pts) {
        if (pt.t < minT) minT = pt.t;
        if (pt.t > maxT) maxT = pt.t;
        if (pt.p > maxP) maxP = pt.p;
      }
    }
    if (!Number.isFinite(minT) || !Number.isFinite(maxT) || maxT <= minT) {
      maxT = fallbackNow;
      minT = fallbackNow - 24 * 3600_000;
    }
    const useCompactScale = normalizedSeries.length >= 3 && maxP > 0 && maxP <= 0.55;
    const upper = useCompactScale ? Math.min(1, Math.max(0.25, Math.ceil((maxP + 0.08) * 10) / 10)) : 1;
    const ticks = useCompactScale
      ? [0, upper * 0.25, upper * 0.5, upper * 0.75, upper]
      : [0, 0.25, 0.5, 0.75, 1];
    return { tMin: minT, tMax: maxT, yMin: 0, yMax: upper, yTicks: ticks };
  }, [normalizedSeries, fallbackNow]);

  const xOf = (ms: number) => PAD_L + ((ms - tMin) / Math.max(1, tMax - tMin)) * curveW;
  const yOf = (p: number) => PAD_T + (1 - (p - yMin) / Math.max(0.01, yMax - yMin)) * plotH;

  const intraday = range === "1h" || range === "6h" || range === "1d";
  const xTickTimes = [0.06, 0.34, 0.64, 0.94].map((f) => tMin + (tMax - tMin) * f);

  const calloutEntries = useMemo(() => {
    const toX = (ms: number) => PAD_L + ((ms - tMin) / Math.max(1, tMax - tMin)) * curveW;
    const toY = (p: number) => PAD_T + (1 - (p - yMin) / Math.max(0.01, yMax - yMin)) * plotH;
    return normalizedSeries.map((s) => {
      const displayP =
        hoverMs != null
          ? sampleAtTime(s.pts, hoverMs, s.currentProb)
          : resolved
            ? s.currentProb
            : (s.pts[s.pts.length - 1]?.p ?? s.currentProb);
      const lastPt = s.pts[s.pts.length - 1];
      const dotX = hoverMs != null ? toX(hoverMs) : resolved ? PAD_L + curveW : lastPt ? toX(lastPt.t) : PAD_L + curveW;
      const dotY = toY(displayP);
      return {
        id: s.id,
        label: s.shortLabel || s.label,
        color: s.color,
        prob: displayP,
        dotX,
        dotY,
      };
    });
  }, [normalizedSeries, hoverMs, resolved, tMin, tMax, PAD_L, curveW, plotH, yMin, yMax]);

  const resolvedYMap = useMemo(
    () =>
      resolveLabelY(
        calloutEntries.map((c) => ({ id: c.id, rawY: c.dotY })),
        PAD_T + 14,
        PAD_T + plotH - 14,
        40,
      ),
    [calloutEntries, plotH],
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    if (relX < PAD_L || relX > PAD_L + plotW) {
      setHoverMs(null);
      return;
    }
    const frac = Math.max(0, Math.min(1, (relX - PAD_L) / curveW));
    setHoverMs(tMin + frac * (tMax - tMin));
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem", width: "100%" }}>
      <Box
        ref={wrapRef}
        sx={{
          position: "relative",
          width: "100%",
          height: `${height}px`,
          userSelect: "none",
          "& .predict-beacon-halo": {
            transformBox: "fill-box",
            transformOrigin: "center",
            animation: `${beaconPulse} 2.2s ease-in-out infinite`,
            "@media (prefers-reduced-motion: reduce)": { animation: "none" },
          },
        }}
      >
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ display: "block", overflow: "visible", cursor: "crosshair" }}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverMs(null)}
        >
          {/* Optional soft fill gradient for single-line binary charts */}
          {singleLine && normalizedSeries[0] && (
            <defs>
              <linearGradient id={`prob-area-${normalizedSeries[0].id.replace(/[^a-zA-Z0-9_-]/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={normalizedSeries[0].color} stopOpacity={0.14} />
                <stop offset="100%" stopColor={normalizedSeries[0].color} stopOpacity={0} />
              </linearGradient>
            </defs>
          )}

          {/* Horizontal solid gridlines & Y-axis percentage labels */}
          {yTicks.map((tick) => {
            const y = yOf(tick);
            const hideLabelForHover =
              singleLine && hoverMs != null && calloutEntries[0] != null && Math.abs(y - calloutEntries[0].dotY) < 13;
            return (
              <g key={tick}>
                <line
                  x1={PAD_L}
                  x2={PAD_L + plotW}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.07)"
                  strokeWidth={1}
                />
                {!hideLabelForHover && (
                  <text
                    x={singleLine ? width - 2 : PAD_L - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#7A7A7A"
                    fontSize="11"
                    fontWeight={500}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {Math.round(tick * 100)}%
                  </text>
                )}
              </g>
            );
          })}

          {/* X-axis timestamps */}
          {tMax > 0 &&
            xTickTimes.map((ms, idx) => (
              <text
                key={idx}
                x={xOf(ms)}
                y={height - 6}
                textAnchor="middle"
                fill="#7A7A7A"
                fontSize="11"
                fontWeight={500}
              >
                {fmtAxisTime(ms, intraday)}
              </text>
            ))}

          {/* Series paths */}
          {normalizedSeries.map((s) => {
            const basePts =
              s.pts.length >= 2
                ? s.pts
                : [
                    { t: tMin, p: s.pts[0]?.p ?? s.currentProb },
                    { t: tMax, p: s.pts[0]?.p ?? s.currentProb },
                  ];
            const pts =
              resolved && basePts.length >= 1
                ? basePts[basePts.length - 1].t < tMax ||
                  Math.abs(basePts[basePts.length - 1].p - s.currentProb) > 0.005
                  ? [...basePts, { t: tMax, p: s.currentProb }]
                  : basePts
                : basePts;
            const d = pts
              .map((pt, i) => `${i === 0 ? "M" : "L"}${xOf(pt.t).toFixed(1)},${yOf(pt.p).toFixed(1)}`)
              .join(" ");
            const areaD =
              singleLine && pts.length >= 2
                ? `${d} L${xOf(pts[pts.length - 1].t).toFixed(1)},${(PAD_T + plotH).toFixed(1)} L${xOf(pts[0].t).toFixed(1)},${(PAD_T + plotH).toFixed(1)} Z`
                : null;
            return (
              <g key={s.id}>
                {areaD && (
                  <path
                    d={areaD}
                    fill={`url(#prob-area-${s.id.replace(/[^a-zA-Z0-9_-]/g, "")})`}
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            );
          })}

          {/* Hover crosshair */}
          {hoverMs != null && (
            <g>
              <line
                x1={xOf(hoverMs)}
                x2={xOf(hoverMs)}
                y1={PAD_T}
                y2={PAD_T + plotH}
                stroke="rgba(255,255,255,0.22)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {singleLine && calloutEntries[0] && (
                <>
                  <line
                    x1={PAD_L}
                    x2={PAD_L + plotW}
                    y1={calloutEntries[0].dotY}
                    y2={calloutEntries[0].dotY}
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                  <rect
                    x={PAD_L + plotW + 4}
                    y={Math.max(PAD_T + 2, Math.min(PAD_T + plotH - 18, calloutEntries[0].dotY - 9))}
                    width={RIGHT_LANE - 6}
                    height={18}
                    rx={4}
                    fill="#E5E5E5"
                  />
                  <text
                    x={PAD_L + plotW + 4 + (RIGHT_LANE - 6) / 2}
                    y={Math.max(PAD_T + 2, Math.min(PAD_T + plotH - 18, calloutEntries[0].dotY - 9)) + 12.5}
                    textAnchor="middle"
                    fill="#121212"
                    fontSize="10"
                    fontWeight={800}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {fmtCalloutPct(calloutEntries[0].prob, false)}
                  </text>
                </>
              )}
              <rect
                x={Math.max(PAD_L, Math.min(PAD_L + plotW - 110, xOf(hoverMs) - 55))}
                y={PAD_T + plotH + 4}
                width={110}
                height={18}
                rx={5}
                fill="#262626"
              />
              <text
                x={Math.max(PAD_L + 55, Math.min(PAD_L + plotW - 55, xOf(hoverMs)))}
                y={PAD_T + plotH + 16}
                textAnchor="middle"
                fill="#FAFAFA"
                fontSize="10.5"
                fontWeight={600}
              >
                {fmtHoverTime(hoverMs)}
              </text>
            </g>
          )}

          {/* Pulsing live endpoint beacons / settled or hover markers */}
          {calloutEntries.map((c) => (
            <g key={c.id}>
              {hoverMs == null && !resolved && (
                <circle className="predict-beacon-halo" cx={c.dotX} cy={c.dotY} r={7} fill={c.color} />
              )}
              <circle cx={c.dotX} cy={c.dotY} r={4} fill={c.color} stroke="#141414" strokeWidth={1.5} />
            </g>
          ))}
        </svg>

        {/* Right-aligned team/outcome name + large percentage callouts (multi-series only) */}
        {!singleLine && (
          <Box
            sx={{
              position: "absolute",
              top: 0,
              right: 0,
              bottom: 0,
              width: `${RIGHT_LANE - 8}px`,
              pointerEvents: "none",
            }}
          >
            {calloutEntries.map((c) => {
              const y = resolvedYMap[c.id] ?? c.dotY;
              return (
                <Box
                  key={c.id}
                  sx={{
                    position: "absolute",
                    top: `${y}px`,
                    right: 0,
                    left: 0,
                    transform: "translateY(-50%)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-end",
                    transition: hoverMs != null ? "none" : "top 220ms ease",
                  }}
                >
                  <Typography
                    noWrap
                    sx={{
                      maxWidth: "100%",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      color: c.color,
                      lineHeight: 1.15,
                    }}
                  >
                    {c.label}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: width < 440 ? "1.125rem" : "1.45rem",
                      fontWeight: 800,
                      color: c.color,
                      lineHeight: 1.05,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {fmtCalloutPct(c.prob, Boolean(resolved && hoverMs == null))}
                  </Typography>
                </Box>
              );
            })}
          </Box>
        )}
      </Box>

      {/* Bottom Bar: Volume on left, Overview-matched period pills on right */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.75rem",
          pt: "0.75rem",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#D4D4D4", fontVariantNumeric: "tabular-nums" }}>
            {fmtCompactUsd(volume)} Vol.
          </Typography>
          {loading && (
            <Box
              sx={{
                width: "0.4rem",
                height: "0.4rem",
                borderRadius: "50%",
                backgroundColor: "#38BDF8",
                opacity: 0.8,
              }}
            />
          )}
        </Box>

        <PeriodButtons periods={RANGES} value={range} onChange={onRangeChange} noTopMargin variant="neutral" />
      </Box>
    </Box>
  );
}
