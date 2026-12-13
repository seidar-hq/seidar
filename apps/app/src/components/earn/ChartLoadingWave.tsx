"use client";

import { useId } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/material/styles";

const GREEN = "#37AE7F";

const shimmerSlide = keyframes`
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
`;

const pulseDot = keyframes`
  0%, 100% { opacity: 0.35; transform: scale(0.92); }
  50% { opacity: 1; transform: scale(1.12); }
`;

const waveBreathe = keyframes`
  0%, 100% { opacity: 0.42; }
  50% { opacity: 0.85; }
`;

/**
 * Smooth animated SVG loading canvas for Vault & Pool charts.
 * Shown while live historical series are fetching so charts never flash a
 * wrong fallback curve and then abruptly snap to real data.
 */
export default function ChartLoadingWave({
  width = 820,
  height = 316,
  label = "Loading live chart…",
}: {
  width?: number;
  height?: number;
  label?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const padRight = 58;
  const padTop = 20;
  const padBottom = 46;
  const plotW = width - padRight;
  const plotH = height - padTop - padBottom;

  // Smooth organic spline points normalized to plotW / plotH
  const pts: [number, number][] = [
    [0.0, 0.66],
    [0.1, 0.58],
    [0.2, 0.63],
    [0.3, 0.48],
    [0.4, 0.52],
    [0.5, 0.38],
    [0.6, 0.44],
    [0.7, 0.31],
    [0.8, 0.36],
    [0.9, 0.25],
    [1.0, 0.29],
  ].map(([rx, ry]) => [rx * plotW, padTop + ry * plotH]);

  const smoothPath = pts.reduce((acc, [x, y], i) => {
    if (i === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
    const [px, py] = pts[i - 1];
    const cx = ((px + x) / 2).toFixed(1);
    return `${acc} C${cx},${py.toFixed(1)} ${cx},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
  }, "");

  const areaPath = `${smoothPath} L${plotW.toFixed(1)},${(padTop + plotH).toFixed(1)} L0,${(padTop + plotH).toFixed(1)} Z`;

  return (
    <Box
      sx={{
        position: "relative",
        width: "100%",
        maxWidth: "100%",
        overflow: "hidden",
      }}
      aria-busy="true"
      aria-label={label}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", maxWidth: "100%", height: "auto", display: "block" }}
      >
        <defs>
          <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GREEN} stopOpacity="0.16" />
            <stop offset="100%" stopColor={GREEN} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${uid}-stroke`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(255,255,255,0.10)" />
            <stop offset="45%" stopColor={GREEN} stopOpacity="0.65" />
            <stop offset="55%" stopColor="#6EE7B7" stopOpacity="0.95" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.10)" />
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              from="-1 0"
              to="1 0"
              dur="1.75s"
              repeatCount="indefinite"
            />
          </linearGradient>
          <linearGradient id={`${uid}-sweep`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(255,255,255,0)" />
            <stop offset="50%" stopColor="rgba(255,255,255,0.055)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>
          <clipPath id={`${uid}-clip`}>
            <rect x="0" y={padTop} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        {/* Subtle horizontal reference gridlines */}
        {[0.18, 0.42, 0.66, 0.9].map((r, i) => {
          const y = padTop + r * plotH;
          return (
            <line
              key={i}
              x1="0"
              x2={plotW}
              y1={y}
              y2={y}
              stroke="rgba(255,255,255,0.05)"
              strokeWidth="1"
              strokeDasharray="3 6"
            />
          );
        })}

        {/* Breathing soft area fill + sweeping luminous curve */}
        <g clipPath={`url(#${uid}-clip)`}>
          <path d={areaPath} fill={`url(#${uid}-area)`}>
            <animate attributeName="opacity" values="0.35;0.85;0.35" dur="2.1s" repeatCount="indefinite" />
          </path>
          <path
            d={smoothPath}
            fill="none"
            stroke={`url(#${uid}-stroke)`}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Traveling soft scanlight veil */}
          <rect x="0" y={padTop} width={plotW * 0.45} height={plotH} fill={`url(#${uid}-sweep)`}>
            <animate attributeName="x" from={-plotW * 0.45} to={plotW} dur="1.75s" repeatCount="indefinite" />
          </rect>
        </g>

        {/* Right Y-axis shimmer pills */}
        {[0.12, 0.36, 0.6, 0.84].map((r, i) => (
          <rect
            key={i}
            x={width - 42}
            y={padTop + r * plotH - 4}
            width={38}
            height={8}
            rx={4}
            fill="rgba(255,255,255,0.07)"
          >
            <animate attributeName="opacity" values="0.35;0.75;0.35" dur="1.6s" begin={`${i * 0.15}s`} repeatCount="indefinite" />
          </rect>
        ))}

        {/* Bottom tick ruler shimmer */}
        {Array.from({ length: 48 }, (_, i) => {
          const tx = (i / 47) * plotW;
          return (
            <rect
              key={i}
              x={tx - 0.8}
              y={padTop + plotH + 13}
              width="1.6"
              height="5.5"
              rx="0.8"
              fill="rgba(255,255,255,0.12)"
            />
          );
        })}

        {/* Bottom date shimmer pills */}
        {[0.12, 0.34, 0.56, 0.78, 0.94].map((r, i) => (
          <rect
            key={i}
            x={r * plotW - 18}
            y={height - 14}
            width={36}
            height={7}
            rx={3.5}
            fill="rgba(255,255,255,0.06)"
          >
            <animate attributeName="opacity" values="0.3;0.7;0.3" dur="1.6s" begin={`${i * 0.12}s`} repeatCount="indefinite" />
          </rect>
        ))}
      </svg>

      {/* Subtle glass status chip floating cleanly near top-left */}
      <Box
        sx={{
          position: "absolute",
          top: "12px",
          left: "8px",
          display: "inline-flex",
          alignItems: "center",
          gap: "7px",
          px: "11px",
          py: "5px",
          borderRadius: "9999px",
          backgroundColor: "rgba(18, 18, 18, 0.82)",
          border: "1px solid rgba(255,255,255,0.08)",
          backdropFilter: "blur(6px)",
          overflow: "hidden",
          pointerEvents: "none",
          "&::after": {
            content: '""',
            position: "absolute",
            inset: 0,
            background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.07), transparent)",
            animation: `${shimmerSlide} 1.8s ease-in-out infinite`,
          },
        }}
      >
        <Box
          sx={{
            width: "7px",
            height: "7px",
            borderRadius: "9999px",
            backgroundColor: GREEN,
            animation: `${pulseDot} 1.4s ease-in-out infinite`,
            flexShrink: 0,
          }}
        />
        <Typography
          sx={{
            fontSize: "12px",
            fontWeight: 500,
            color: "rgba(255,255,255,0.68)",
            lineHeight: "16px",
            animation: `${waveBreathe} 2s ease-in-out infinite`,
          }}
        >
          {label}
        </Typography>
      </Box>
    </Box>
  );
}
