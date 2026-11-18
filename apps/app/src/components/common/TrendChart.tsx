"use client";

// A small return chart: the price path over a period, green when it ends above where it started and
// red when below, with a dashed line at the starting price and a soft tint between the path and that
// line. Dense data (hourly points) reads as a real chart rather than a smooth sparkline.

import { useId, useMemo } from "react";
import { useTheme } from "@mui/material/styles";

const MAX_POINTS = 120;

/** Evenly thinned to at most `max` points, always keeping the first and last. */
function thin(values: number[], max: number) {
  if (values.length <= max) return values;
  const step = (values.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => values[Math.round(i * step)]);
}

export default function TrendChart({ values, width = 128, height = 40 }: { values: number[]; width?: number; height?: number }) {
  const theme = useTheme();
  const id = useId().replace(/:/g, "");
  const shape = useMemo(() => {
    const v = thin(values.filter((x) => Number.isFinite(x)), MAX_POINTS);
    if (v.length < 2) return null;
    const base = v[0];
    const lo = Math.min(...v, base);
    const hi = Math.max(...v, base);
    const span = hi - lo || Math.abs(base) || 1;
    const pad = 2;
    const x = (i: number) => (i / (v.length - 1)) * width;
    const y = (p: number) => pad + (1 - (p - lo) / span) * (height - pad * 2);
    const pts = v.map((p, i) => `${x(i).toFixed(2)},${y(p).toFixed(2)}`);
    const baseY = y(base);
    return {
      up: v[v.length - 1] >= base,
      line: `M${pts.join("L")}`,
      area: `M0,${baseY.toFixed(2)}L${pts.join("L")}L${width},${baseY.toFixed(2)}Z`,
      baseY,
    };
  }, [values, width, height]);

  if (!shape) return <svg width={width} height={height} aria-hidden />;
  const color = shape.up ? theme.palette.green.main : theme.palette.error.main;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden style={{ display: "block", overflow: "visible" }}>
      <defs>
        {/* Strongest at the path, fading toward the starting-price line. */}
        <linearGradient id={`tc-${id}`} x1="0" y1={shape.up ? "0" : "1"} x2="0" y2={shape.up ? "1" : "0"}>
          <stop offset="0%" stopColor={color} stopOpacity={0.28} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <path d={shape.area} fill={`url(#tc-${id})`} stroke="none" />
      <line x1={0} x2={width} y1={shape.baseY} y2={shape.baseY} stroke={theme.palette.grey[200]} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="2 3" />
      <path d={shape.line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
