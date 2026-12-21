"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import TokenLogo from "@/components/common/TokenLogo";
import { assetHref } from "@/components/market/marketData";
import type { PoolLeg } from "./poolData";

const EASE_MORPH = "cubic-bezier(0.22, 1, 0.36, 1)";
const DUR_MORPH = "240ms";

export type CompositionLeg = {
  leg: PoolLeg;
  sharePct: number;
};

/**
 * Dominant non-black brand color for known Stellar / crypto tokens.
 * Tokens whose logo is dominantly black (e.g. XLM, XRP) use their next dominant color or clean white.
 */
const TOKEN_BRAND_COLORS: Record<string, string> = {
  // Stablecoins
  USDC: "#2775CA",
  YUSDC: "#3B82F6",
  EARNUSDC: "#38BDF8",
  SENTUSDC: "#60A5FA",
  USPC: "#38BDF8",
  USDT: "#26A17B",
  USDT0: "#26A17B",
  EURC: "#3B82F6",
  EURT: "#22C55E",
  PYUSD: "#0079C1",
  USDGLO: "#34D399",
  USDE: "#A78BFA",
  SUSDE: "#C084FC",
  SAVUSD: "#34D399",
  USDY: "#38BDF8",
  BENJI: "#60A5FA",
  // Native & Stellar ecosystem
  XLM: "#F4F4F5",
  NATIVE: "#F4F4F5",
  YXLM: "#E2E8F0",
  EARNXLM: "#CBD5E1",
  AQUA: "#6C5CE7",
  BLND: "#37AE7F",
  PHO: "#F97316",
  SUSHI: "#FA52A0",
  CRV: "#EF4444",
  SORO: "#A855F7",
  COMET: "#F59E0B",
  KALE: "#4ADE80",
  SHX: "#38BDF8",
  SSLX: "#60A5FA",
  // Majors & RWAs
  BTC: "#F7931A",
  WBTC: "#F7931A",
  YBTC: "#F7931A",
  SOLVBTC: "#F59E0B",
  ETH: "#627EEA",
  WETH: "#627EEA",
  YETH: "#627EEA",
  SOL: "#9945FF",
  WSOL: "#9945FF",
  XRP: "#E2E8F0",
  CETES: "#22C55E",
  USTRY: "#38BDF8",
  DEJAAA: "#A78BFA",
  GOLD: "#EAB308",
  PAXG: "#EAB308",
  XAUT: "#EAB308",
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const col = ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * col)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function tokenSliceColor(code: string): string {
  const key = code.trim().toUpperCase();
  if (TOKEN_BRAND_COLORS[key]) return TOKEN_BRAND_COLORS[key];
  // Check common prefix/substring hints
  if (key.includes("USDT")) return "#26A17B";
  if (key.includes("USDC")) return "#2775CA";
  if (key.includes("BTC")) return "#F7931A";
  if (key.includes("ETH")) return "#627EEA";
  if (key.includes("XLM")) return "#F4F4F5";
  if (key.includes("EUR")) return "#3B82F6";
  if (key.includes("USD")) return "#34D399";
  // Deterministic bright non-black fallback
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  return hslToHex(hue, 70, 62);
}

function resolvePairColors(codeA: string, codeB: string): [string, string] {
  const c0 = tokenSliceColor(codeA);
  let c1 = tokenSliceColor(codeB);
  // Avoid near-identical slices (e.g. USDC/earnUSDC or XLM/yXLM)
  if (colorDistance(c0, c1) < 55) {
    const isLight = colorDistance(c0, "#FFFFFF") < 60;
    c1 = isLight ? "#38BDF8" : "#F4F4F5";
  }
  return [c0, c1];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Compute SVG wedge path (clockwise from startFrac to endFrac, 0 = 12 o'clock) on a 32x32 viewBox (r=14). */
function wedgePath(startFrac: number, endFrac: number): string | null {
  const span = Math.max(0, Math.min(1, endFrac - startFrac));
  if (span <= 0.0005) return null;
  if (span >= 0.9995) {
    return "M 16 2 A 14 14 0 1 1 16 30 A 14 14 0 1 1 16 2 Z";
  }
  const cx = 16;
  const cy = 16;
  const r = 14;
  const a0 = startFrac * Math.PI * 2 - Math.PI / 2;
  const a1 = endFrac * Math.PI * 2 - Math.PI / 2;
  const x0 = cx + r * Math.cos(a0);
  const y0 = cy + r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  const largeArc = span > 0.5 ? 1 : 0;
  return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

function estimateSymWidth(code: string): number {
  // 13px / 500 weight: ~8.1px per uppercase char, min 24px
  return Math.max(24, Math.min(76, Math.round(code.length * 8.2 + 3)));
}

/**
 * Compact morphing pool composition pill matching VaultDetail's underlying asset pill:
 * - Idle: 28px height, Vault-matched surface & border, dynamic token-colored pie chart, 16px icons
 * - Hover/Focus: expands smoothly upward & leftward, splits pie into 2 individual pies,
 *   glides tokens into stacked hoverable rows with token-tinted percentage pills.
 */
export default function PoolCompositionPill({ legs }: { legs: CompositionLeg[] }) {
  const [open, setOpen] = useState(false);
  const [badgesVisible, setBadgesVisible] = useState(false);
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (collapseTimer.current) clearTimeout(collapseTimer.current);
    };
  }, []);

  const openPill = () => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    setOpen(true);
    setBadgesVisible(true);
  };

  const closePill = () => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    setBadgesVisible(false);
    collapseTimer.current = setTimeout(() => {
      setOpen(false);
    }, 75);
  };

  const twoLeg = legs.length === 2 ? legs : null;

  const metrics = useMemo(() => {
    if (!twoLeg) return null;
    const [a, b] = twoLeg;
    const [colorA, colorB] = resolvePairColors(a.leg.code, b.leg.code);
    const w0 = 16 + 5 + estimateSymWidth(a.leg.code);
    const w1 = 16 + 5 + estimateSymWidth(b.leg.code);

    // Idle geometry (28px height, matching VaultDetail underlying chip)
    // Inner layout: [6 pad] [18 pie] [6 gap] [w0] [6 gap] [1 div] [6 gap] [w1] [10 pad]
    const innerIdle = 6 + 18 + 6 + w0 + 6 + 1 + 6 + w1 + 10;
    const idleWidth = Math.max(152, innerIdle + 2);
    const pieIdleRight = innerIdle - 6 - 18;
    const row0IdleRight = 10 + w1 + 6 + 1 + 6;
    const dividerRight = 10 + w1 + 6;

    // Open geometry (70px height, 2 stacked 26px rows)
    // Inner layout: [10 pad] [20 scaled pie] [6 gap] [row: 5 pad + max(w0,w1) + 8 gap + 58 badge] [6 pad]
    const openRowWidth = Math.max(138, 5 + Math.max(w0, w1) + 8 + 58);
    const innerOpen = Math.max(innerIdle + 16, 36 + openRowWidth + 6);
    const openWidth = innerOpen + 2;
    const pieOpenRight = innerOpen - 10 - 18;
    const pieDx = -(pieOpenRight - pieIdleRight + 1);

    const frac0 = Math.max(0, Math.min(1, a.sharePct / 100));
    const path0 = wedgePath(0, frac0);
    const path1 = wedgePath(frac0, 1);

    return {
      a,
      b,
      colorA,
      colorB,
      w0,
      w1,
      idleWidth,
      openWidth,
      openRowWidth,
      pieIdleRight,
      pieDx,
      row0IdleRight,
      dividerRight,
      path0,
      path1,
    };
  }, [twoLeg]);

  // Fallback for 1-leg or 3+-leg pools (Comet/Curve tri-pools): exact Vault underlying pill style
  if (!metrics) {
    return (
      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
        {legs.map(({ leg, sharePct }) => (
          <Box
            key={leg.contract}
            component={Link}
            href={assetHref({ code: leg.code, issuer: leg.issuer, contract: leg.issuer ? null : leg.contract })}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "28px",
              pl: "6px",
              pr: "11px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.10)",
              textDecoration: "none",
              color: "#FFFFFF",
              fontSize: "13px",
              fontWeight: 500,
              lineHeight: "18px",
              transition: "background-color 140ms ease, border-color 140ms ease",
              "&:hover": { backgroundColor: "rgba(255,255,255,0.08)", borderColor: "rgba(255,255,255,0.18)" },
            }}
          >
            <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="16px" />
            <span>{leg.code}</span>
            <Box
              component="span"
              sx={{
                fontSize: "12px",
                color: "rgba(255,255,255,0.52)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {sharePct.toFixed(0)}%
            </Box>
          </Box>
        ))}
      </Box>
    );
  }

  const {
    a,
    b,
    colorA,
    colorB,
    w0,
    w1,
    idleWidth,
    openWidth,
    openRowWidth,
    pieIdleRight,
    pieDx,
    row0IdleRight,
    dividerRight,
    path0,
    path1,
  } = metrics;
  const hrefA = assetHref({ code: a.leg.code, issuer: a.leg.issuer, contract: a.leg.issuer ? null : a.leg.contract });
  const hrefB = assetHref({ code: b.leg.code, issuer: b.leg.issuer, contract: b.leg.issuer ? null : b.leg.contract });

  return (
    <Box
      sx={{
        position: "relative",
        width: `${idleWidth}px`,
        height: "28px",
        flexShrink: 0,
        userSelect: "none",
      }}
    >
      <Box
        ref={pillRef}
        role="group"
        aria-label={`Pool composition: ${a.leg.code} ${a.sharePct.toFixed(2)}%, ${b.leg.code} ${b.sharePct.toFixed(2)}%`}
        onPointerEnter={openPill}
        onPointerLeave={closePill}
        onFocus={openPill}
        onBlur={(e) => {
          if (!pillRef.current?.contains(e.relatedTarget as Node | null)) closePill();
        }}
        sx={{
          position: "absolute",
          right: 0,
          bottom: 0,
          width: open ? `${openWidth}px` : `${idleWidth}px`,
          height: open ? "70px" : "28px",
          borderRadius: open ? "16px" : "9999px",
          backgroundColor: open ? "#161616" : "rgba(255,255,255,0.04)",
          border: `1px solid ${open ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.10)"}`,
          boxShadow: open ? "0 10px 28px rgba(0, 0, 0, 0.50)" : "none",
          overflow: "hidden",
          cursor: "pointer",
          zIndex: 10,
          transition: `width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, border-radius ${DUR_MORPH} ${EASE_MORPH}, background-color 160ms ease, border-color 160ms ease, box-shadow 200ms ease`,
          willChange: "width, height, border-radius",
          "&:hover": {
            borderColor: "rgba(255,255,255,0.18)",
          },
        }}
      >
        {/* Subtle hairline vertical divider between Token A and Token B in idle state */}
        <Box
          component="span"
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${dividerRight}px`,
            bottom: "7px",
            width: "1px",
            height: "12px",
            backgroundColor: "rgba(255,255,255,0.12)",
            pointerEvents: "none",
            opacity: open ? 0 : 1,
            transition: open ? "opacity 70ms ease" : "opacity 110ms ease",
          }}
        />

        {/* Split Pie Chart Layer 1: Token A */}
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${pieIdleRight}px`,
            bottom: "4px",
            width: "18px",
            height: "18px",
            pointerEvents: "none",
            transformOrigin: "center center",
            transform: open
              ? `translate3d(${pieDx.toFixed(1)}px, -37px, 0) scale(1.12)`
              : "translate3d(0, 0, 0) scale(1)",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}`,
            willChange: "transform",
          }}
        >
          <svg viewBox="0 0 32 32" style={{ width: "100%", height: "100%", display: "block", overflow: "visible" }}>
            <circle
              cx="16"
              cy="16"
              r="14"
              fill="rgba(255,255,255,0.12)"
              style={{
                opacity: open ? 1 : 0,
                transition: open ? "opacity 140ms ease 35ms" : "opacity 140ms ease",
              }}
            />
            {path0 && (
              <path d={path0} fill={colorA} stroke="#141414" strokeWidth="1.6" strokeLinejoin="round" />
            )}
          </svg>
        </Box>

        {/* Split Pie Chart Layer 2: Token B */}
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${pieIdleRight}px`,
            bottom: "4px",
            width: "18px",
            height: "18px",
            pointerEvents: "none",
            transformOrigin: "center center",
            transform: open
              ? `translate3d(${pieDx.toFixed(1)}px, -5px, 0) scale(1.12)`
              : "translate3d(0, 0, 0) scale(1)",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}`,
            willChange: "transform",
          }}
        >
          <svg viewBox="0 0 32 32" style={{ width: "100%", height: "100%", display: "block", overflow: "visible" }}>
            <circle
              cx="16"
              cy="16"
              r="14"
              fill="rgba(255,255,255,0.12)"
              style={{
                opacity: open ? 1 : 0,
                transition: open ? "opacity 140ms ease 35ms" : "opacity 140ms ease",
              }}
            />
            {path1 && (
              <path d={path1} fill={colorB} stroke="#141414" strokeWidth="1.6" strokeLinejoin="round" />
            )}
          </svg>
        </Box>

        {/* Row 1: Token A */}
        <Box
          component={Link}
          href={hrefA}
          sx={{
            position: "absolute",
            right: open ? "6px" : `${row0IdleRight}px`,
            bottom: "4px",
            width: open ? `${openRowWidth}px` : `${w0}px`,
            height: open ? "26px" : "18px",
            padding: open ? "0 0 0 5px" : 0,
            transform: open ? "translate3d(0, -33px, 0)" : "translate3d(0, 0, 0)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            borderRadius: "9999px",
            backgroundColor: "transparent",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}, right ${DUR_MORPH} ${EASE_MORPH}, width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, padding ${DUR_MORPH} ${EASE_MORPH}, background-color 140ms ease`,
            willChange: "transform, width, height, right",
            ...(badgesVisible && {
              "&:hover": {
                backgroundColor: "rgba(255,255,255,0.07)",
                "& .pill-pct-a": { backgroundColor: rgba(colorA, 0.24) },
              },
            }),
          }}
        >
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
            <TokenLogo code={a.leg.code} issuer={a.leg.issuer} contract={a.leg.contract} size="16px" />
            <Box
              component="span"
              className="pill-tok-sym"
              sx={{
                fontSize: "13px",
                fontWeight: 500,
                lineHeight: "18px",
                color: "#FFFFFF",
                transition: "color 140ms ease",
              }}
            >
              {a.leg.code}
            </Box>
          </Box>
          <Box
            component="span"
            className="pill-pct-a"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              height: "26px",
              px: "8px",
              borderRadius: "9999px",
              fontSize: "12.5px",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
              backgroundColor: rgba(colorA, 0.16),
              color: colorA,
              opacity: badgesVisible ? 1 : 0,
              transform: badgesVisible ? "translate3d(0, 0, 0) scale(1)" : "translate3d(4px, 0, 0) scale(0.94)",
              pointerEvents: "none",
              transition: badgesVisible
                ? `opacity 140ms ease 70ms, transform 180ms ${EASE_MORPH} 70ms, background-color 140ms ease`
                : `opacity 80ms ease, transform 120ms ${EASE_MORPH}, background-color 140ms ease`,
            }}
          >
            {a.sharePct.toFixed(2)}%
          </Box>
        </Box>

        {/* Row 2: Token B */}
        <Box
          component={Link}
          href={hrefB}
          sx={{
            position: "absolute",
            right: open ? "6px" : "10px",
            bottom: "4px",
            width: open ? `${openRowWidth}px` : `${w1}px`,
            height: open ? "26px" : "18px",
            padding: open ? "0 0 0 5px" : 0,
            transform: open ? "translate3d(0, -1px, 0)" : "translate3d(0, 0, 0)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            borderRadius: "9999px",
            backgroundColor: "transparent",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}, right ${DUR_MORPH} ${EASE_MORPH}, width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, padding ${DUR_MORPH} ${EASE_MORPH}, background-color 140ms ease`,
            willChange: "transform, width, height, right",
            ...(badgesVisible && {
              "&:hover": {
                backgroundColor: "rgba(255,255,255,0.07)",
                "& .pill-pct-b": { backgroundColor: rgba(colorB, 0.24) },
              },
            }),
          }}
        >
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
            <TokenLogo code={b.leg.code} issuer={b.leg.issuer} contract={b.leg.contract} size="16px" />
            <Box
              component="span"
              className="pill-tok-sym"
              sx={{
                fontSize: "13px",
                fontWeight: 500,
                lineHeight: "18px",
                color: "#FFFFFF",
                transition: "color 140ms ease",
              }}
            >
              {b.leg.code}
            </Box>
          </Box>
          <Box
            component="span"
            className="pill-pct-b"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              height: "26px",
              px: "8px",
              borderRadius: "9999px",
              fontSize: "12.5px",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
              backgroundColor: rgba(colorB, 0.16),
              color: colorB,
              opacity: badgesVisible ? 1 : 0,
              transform: badgesVisible ? "translate3d(0, 0, 0) scale(1)" : "translate3d(4px, 0, 0) scale(0.94)",
              pointerEvents: "none",
              transition: badgesVisible
                ? `opacity 140ms ease 70ms, transform 180ms ${EASE_MORPH} 70ms, background-color 140ms ease`
                : `opacity 80ms ease, transform 120ms ${EASE_MORPH}, background-color 140ms ease`,
            }}
          >
            {b.sharePct.toFixed(2)}%
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
