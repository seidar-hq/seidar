"use client";

// The token page's price chart: one clean line over a dot grid, a soft fill under it, a pulsing
// dot on the latest price, a hover readout, and a left-to-right draw-in. Green when the period is
// up, red when down. Plain SVG (no chart library): it scales to its box and stays crisp.

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { priceText } from "@/components/market/marketData";

export type Pt = { t: number; px: number };

const UP = "#01BA64";
const DOWN = "#F04438";
const PAD_TOP = 18;
const PAD_BOTTOM = 14;

/** Group a price series into candles (open, high, low, close) of equal time spans. */
function toCandles(points: Pt[], n: number) {
  if (points.length < 2) return [];
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const span = Math.max(1, (t1 - t0) / n);
  const out: { t: number; o: number; h: number; l: number; c: number }[] = [];
  let prevClose = points[0].px;
  for (let i = 0; i < n; i++) {
    const from = t0 + i * span;
    const to = from + span;
    const inside = points.filter((p) => p.t >= from && (i === n - 1 ? p.t <= to : p.t < to));
    if (!inside.length) {
      out.push({ t: from + span / 2, o: prevClose, h: prevClose, l: prevClose, c: prevClose });
      continue;
    }
    const pxs = inside.map((p) => p.px);
    const c = { t: from + span / 2, o: prevClose, h: Math.max(prevClose, ...pxs), l: Math.min(prevClose, ...pxs), c: pxs[pxs.length - 1] };
    out.push(c);
    prevClose = c.c;
  }
  return out;
}

export default function PriceChart({ points, height = 300, intraday = false, mode = "line" }: { points: Pt[]; height?: number; intraday?: boolean; mode?: "line" | "candles" }) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(200, el.clientWidth)));
    ro.observe(el);
    setW(Math.max(200, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const xs = points.map((p) => p.t);
    const ys = points.map((p) => p.px);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    let y0 = Math.min(...ys);
    let y1 = Math.max(...ys);
    if (y1 - y0 < y1 * 1e-6) {
      y0 *= 0.995;
      y1 *= 1.005;
    }
    const h = height - PAD_TOP - PAD_BOTTOM;
    const X = (t: number) => ((t - x0) / Math.max(1, x1 - x0)) * (w - 24);
    const Y = (v: number) => PAD_TOP + (1 - (v - y0) / (y1 - y0)) * h;
    const pts = points.map((p) => [X(p.t), Y(p.px)] as const);
    const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
    const area = `${line}L${pts[pts.length - 1][0].toFixed(1)},${height}L0,${height}Z`;
    const up = points[points.length - 1].px >= points[0].px;
    // Candles: ~1 per 14px, at most 60.
    const n = Math.max(12, Math.min(60, Math.floor((w - 24) / 14)));
    const cw = ((w - 24) / n) * 0.62;
    const candles = toCandles(points, n).map((k) => ({ x: X(k.t), o: Y(k.o), h: Y(k.h), l: Y(k.l), c: Y(k.c), up: k.c >= k.o }));
    return { pts, line, area, up, last: pts[pts.length - 1], candles, cw };
  }, [points, w, height]);

  // Draw-in on new data (new range or asset).
  const svg = useRef<SVGSVGElement | null>(null);
  const sig = points.length ? `${points[0].t}:${points.length}` : "";
  useEffect(() => {
    const el = svg.current;
    if (!el || !sig || typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const a = el.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: 900, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    return () => a.cancel();
  }, [sig]);

  const color = geo?.up === false ? DOWN : UP;
  const hp = hover != null && geo ? geo.pts[hover] : null;
  const hv = hover != null ? points[hover] : null;

  return (
    <Box
      ref={wrap}
      sx={{ position: "relative", height, width: "100%", userSelect: "none" }}
      onMouseMove={(e) => {
        if (!geo) return;
        const x = e.clientX - (wrap.current?.getBoundingClientRect().left ?? 0);
        let best = 0;
        for (let i = 1; i < geo.pts.length; i++) if (Math.abs(geo.pts[i][0] - x) < Math.abs(geo.pts[best][0] - x)) best = i;
        setHover(best);
      }}
      onMouseLeave={() => setHover(null)}
    >
      {/* Dot grid */}
      <Box
        aria-hidden
        sx={(t) => ({
          position: "absolute",
          inset: 0,
          backgroundImage: `radial-gradient(${t.palette.mode === "dark" ? "rgba(255,255,255,0.13)" : "rgba(0,0,0,0.12)"} 1px, transparent 1.2px)`,
          backgroundSize: "18px 18px",
          backgroundPosition: "0 0",
          maskImage: "linear-gradient(to bottom, black 70%, transparent)",
        })}
      />
      {geo ? (
        <svg ref={svg} width={w} height={height} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          <defs>
            <linearGradient id="pcFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {mode === "line" ? (
            <>
              <path d={geo.area} fill="url(#pcFill)" />
              <path d={geo.line} fill="none" stroke={color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
            </>
          ) : (
            geo.candles.map((k, i) => {
              const c = k.up ? UP : DOWN;
              const top = Math.min(k.o, k.c);
              return (
                <g key={i}>
                  <line x1={k.x} x2={k.x} y1={k.h} y2={k.l} stroke={c} strokeWidth={1.25} />
                  <rect x={k.x - geo.cw / 2} y={top} width={geo.cw} height={Math.max(1.5, Math.abs(k.c - k.o))} rx={1.5} fill={c} />
                </g>
              );
            })
          )}
          {hp && (
            <g>
              <line x1={hp[0]} x2={hp[0]} y1={0} y2={height} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 4" />
              <circle cx={hp[0]} cy={hp[1]} r={5} fill={color} stroke="#fff" strokeWidth={2} />
            </g>
          )}
        </svg>
      ) : null}
      {geo && !hp && mode === "line" && (
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: geo.last[0] - 7,
            top: geo.last[1] - 7,
            width: 14,
            height: 14,
            borderRadius: "50%",
            backgroundColor: color,
            boxShadow: `0 0 0 0 ${color}`,
            "@keyframes pcPulse": { "0%": { boxShadow: `0 0 0 0 ${color}99` }, "70%": { boxShadow: `0 0 0 12px ${color}00` }, "100%": { boxShadow: `0 0 0 0 ${color}00` } },
            animation: "pcPulse 1.8s ease-out infinite",
          }}
        />
      )}
      {hp && hv && (
        <Box
          sx={{
            position: "absolute",
            top: 0,
            left: Math.min(Math.max(hp[0] - 70, 0), w - 150),
            px: "0.625rem",
            py: "0.375rem",
            borderRadius: "0.625rem",
            pointerEvents: "none",
            backgroundColor: "rgba(20,20,20,0.85)",
            border: "0.0625rem solid rgba(255,255,255,0.1)",
          }}
        >
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "#fff" }}>{priceText(hv.px)}</Typography>
          <Typography sx={{ fontSize: "0.6875rem", color: "rgba(255,255,255,0.6)" }}>
            {new Date(hv.t).toLocaleString([], intraday ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" })}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
