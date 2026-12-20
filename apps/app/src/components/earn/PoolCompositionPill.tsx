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

/** Compute SVG wedge path (clockwise from startFrac to endFrac, 0 = 12 o'clock) on a 32x32 viewBox (r=14). */
function wedgePath(startFrac: number, endFrac: number): string | null {
  const span = Math.max(0, Math.min(1, endFrac - startFrac));
  if (span <= 0.0005) return null;
  if (span >= 0.9995) {
    // Full circle as two 180-deg arcs so stroke joins cleanly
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
  // Inter 14.5px / 600 / -0.025em: ~9.2px per uppercase char, min 28px
  return Math.max(28, Math.min(82, Math.round(code.length * 9.4 + 4)));
}

/**
 * Exact morphing pool composition pill matching the reference spec:
 * - Idle: single pill with combined pie chart, Token A | divider | Token B
 * - Hover/Focus: expands smoothly upward & leftward, splits pie into 2 individual pies,
 *   glides tokens into stacked hoverable rows with flush gold/neutral percentage pills.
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
    // Stage 1: clear percentage badges & row highlight first
    setBadgesVisible(false);
    // Stage 2: smoothly contract container, glide tokens, and recombine pie chart
    collapseTimer.current = setTimeout(() => {
      setOpen(false);
    }, 75);
  };

  const twoLeg = legs.length === 2 ? legs : null;

  const metrics = useMemo(() => {
    if (!twoLeg) return null;
    const [a, b] = twoLeg;
    const w0 = 20 + 5 + estimateSymWidth(a.leg.code);
    const w1 = 20 + 5 + estimateSymWidth(b.leg.code);

    // Idle geometry (matches 188x34 for 4-char + 3-char symbols)
    // Inner layout: [9 pad] [24 pie] [7 gap] [w0] [7 gap] [1 div] [7 gap] [w1] [9 pad]
    const innerIdle = 9 + 24 + 7 + w0 + 7 + 1 + 7 + w1 + 9;
    const idleWidth = Math.max(180, innerIdle + 2);
    const pieIdleRight = innerIdle - 9 - 24;
    const row0IdleRight = 9 + w1 + 7 + 1 + 7;
    const dividerRight = 9 + w1 + 7;

    // Open geometry (matches 206x86 for 4-char + 3-char symbols)
    // Inner layout: [12 pad] [27 scaled pie] [7 gap] [row: 5 pad + max(w0,w1) + 8 gap + 68 badge] [7 pad]
    const openRowWidth = Math.max(156, 5 + Math.max(w0, w1) + 10 + 68);
    const innerOpen = Math.max(innerIdle + 18, 41 + openRowWidth + 7);
    const openWidth = innerOpen + 2;
    const pieOpenRight = innerOpen - 12 - 24;
    const pieDx = -(pieOpenRight - pieIdleRight + 1.5);

    const frac0 = Math.max(0, Math.min(1, a.sharePct / 100));
    const path0 = wedgePath(0, frac0);
    const path1 = wedgePath(frac0, 1);

    return {
      a,
      b,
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

  // Fallback for 1-leg or 3+-leg pools (Comet/Curve tri-pools): clean pill chips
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
              height: "34px",
              pl: "7px",
              pr: "11px",
              borderRadius: "9999px",
              backgroundColor: "#110f0d",
              border: "1px solid #1f1d1b",
              textDecoration: "none",
              color: "#a3a19e",
              fontSize: "14px",
              fontWeight: 600,
              letterSpacing: "-0.02em",
              transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
              "&:hover": { backgroundColor: "#292725", borderColor: "#262422", color: "#ffffff" },
            }}
          >
            <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="20px" />
            <span>{leg.code}</span>
            <Box
              component="span"
              sx={{
                fontSize: "12px",
                color: "rgba(255,255,255,0.48)",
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

  const { a, b, w0, w1, idleWidth, openWidth, openRowWidth, pieIdleRight, pieDx, row0IdleRight, dividerRight, path0, path1 } =
    metrics;
  const hrefA = assetHref({ code: a.leg.code, issuer: a.leg.issuer, contract: a.leg.issuer ? null : a.leg.contract });
  const hrefB = assetHref({ code: b.leg.code, issuer: b.leg.issuer, contract: b.leg.issuer ? null : b.leg.contract });

  return (
    <Box
      sx={{
        position: "relative",
        width: `${idleWidth}px`,
        height: "34px",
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
          height: open ? "86px" : "34px",
          borderRadius: open ? "21px" : "17px",
          backgroundColor: "#110f0d",
          border: `1px solid ${open ? "#262422" : "#1f1d1b"}`,
          boxShadow: open ? "0 10px 28px rgba(0, 0, 0, 0.48)" : "none",
          overflow: "hidden",
          cursor: "pointer",
          zIndex: 10,
          transition: `width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, border-radius ${DUR_MORPH} ${EASE_MORPH}, border-color 180ms ease, box-shadow 200ms ease`,
          willChange: "width, height, border-radius",
        }}
      >
        {/* Subtle hairline vertical divider between Token A and Token B in idle state */}
        <Box
          component="span"
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${dividerRight}px`,
            bottom: "9px",
            width: "1px",
            height: "14px",
            backgroundColor: "#252321",
            pointerEvents: "none",
            opacity: open ? 0 : 1,
            transition: open ? "opacity 70ms ease" : "opacity 110ms ease",
          }}
        />

        {/* Split Pie Chart Layer 1: Token A (Gold slice) */}
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${pieIdleRight}px`,
            bottom: "4px",
            width: "24px",
            height: "24px",
            pointerEvents: "none",
            transformOrigin: "center center",
            transform: open
              ? `translate3d(${pieDx.toFixed(1)}px, -45.5px, 0) scale(1.125)`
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
              fill="#1f1d1b"
              style={{
                opacity: open ? 1 : 0,
                transition: open ? "opacity 140ms ease 35ms" : "opacity 140ms ease",
              }}
            />
            {path0 && (
              <path d={path0} fill="#c19718" stroke="#110f0d" strokeWidth="1.5" strokeLinejoin="round" />
            )}
          </svg>
        </Box>

        {/* Split Pie Chart Layer 2: Token B (Warm white slice) */}
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            right: `${pieIdleRight}px`,
            bottom: "4px",
            width: "24px",
            height: "24px",
            pointerEvents: "none",
            transformOrigin: "center center",
            transform: open
              ? `translate3d(${pieDx.toFixed(1)}px, -6.5px, 0) scale(1.125)`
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
              fill="#1f1d1b"
              style={{
                opacity: open ? 1 : 0,
                transition: open ? "opacity 140ms ease 35ms" : "opacity 140ms ease",
              }}
            />
            {path1 && (
              <path d={path1} fill="#fffefc" stroke="#110f0d" strokeWidth="1.5" strokeLinejoin="round" />
            )}
          </svg>
        </Box>

        {/* Row 1: Token A */}
        <Box
          component={Link}
          href={hrefA}
          sx={{
            position: "absolute",
            right: open ? "7px" : `${row0IdleRight}px`,
            bottom: "4px",
            width: open ? `${openRowWidth}px` : `${w0}px`,
            height: open ? "31px" : "24px",
            padding: open ? "0 0 0 5px" : 0,
            transform: open ? "translate3d(0, -42px, 0)" : "translate3d(0, 0, 0)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            borderRadius: "999px",
            backgroundColor: "transparent",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}, right ${DUR_MORPH} ${EASE_MORPH}, width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, padding ${DUR_MORPH} ${EASE_MORPH}, background-color 140ms ease`,
            willChange: "transform, width, height, right",
            ...(badgesVisible && {
              "&:hover": {
                backgroundColor: "#292725",
                "& .pill-tok-sym": { color: "#bab8b5" },
                "& .pill-pct-a": { backgroundColor: "#352913", color: "#e2b830" },
              },
            }),
          }}
        >
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
            <TokenLogo code={a.leg.code} issuer={a.leg.issuer} contract={a.leg.contract} size="20px" />
            <Box
              component="span"
              className="pill-tok-sym"
              sx={{
                fontSize: "14.5px",
                fontWeight: 600,
                letterSpacing: "-0.025em",
                color: "#a3a19e",
                lineHeight: 1,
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
              height: "31px",
              px: "10px",
              borderRadius: "999px",
              fontSize: "14.5px",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              letterSpacing: "-0.025em",
              whiteSpace: "nowrap",
              backgroundColor: "#231b0e",
              color: "#bf981c",
              opacity: badgesVisible ? 1 : 0,
              transform: badgesVisible ? "translate3d(0, 0, 0) scale(1)" : "translate3d(4px, 0, 0) scale(0.94)",
              pointerEvents: "none",
              transition: badgesVisible
                ? `opacity 140ms ease 70ms, transform 180ms ${EASE_MORPH} 70ms, background-color 140ms ease, color 140ms ease`
                : `opacity 80ms ease, transform 120ms ${EASE_MORPH}, background-color 140ms ease, color 140ms ease`,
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
            right: open ? "7px" : "9px",
            bottom: "4px",
            width: open ? `${openRowWidth}px` : `${w1}px`,
            height: open ? "31px" : "24px",
            padding: open ? "0 0 0 5px" : 0,
            transform: open ? "translate3d(0, -3px, 0)" : "translate3d(0, 0, 0)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            textDecoration: "none",
            borderRadius: "999px",
            backgroundColor: "transparent",
            transition: `transform ${DUR_MORPH} ${EASE_MORPH}, right ${DUR_MORPH} ${EASE_MORPH}, width ${DUR_MORPH} ${EASE_MORPH}, height ${DUR_MORPH} ${EASE_MORPH}, padding ${DUR_MORPH} ${EASE_MORPH}, background-color 140ms ease`,
            willChange: "transform, width, height, right",
            ...(badgesVisible && {
              "&:hover": {
                backgroundColor: "#292725",
                "& .pill-tok-sym": { color: "#bab8b5" },
                "& .pill-pct-b": { backgroundColor: "#444240", color: "#ffffff" },
              },
            }),
          }}
        >
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0 }}>
            <TokenLogo code={b.leg.code} issuer={b.leg.issuer} contract={b.leg.contract} size="20px" />
            <Box
              component="span"
              className="pill-tok-sym"
              sx={{
                fontSize: "14.5px",
                fontWeight: 600,
                letterSpacing: "-0.025em",
                color: "#a3a19e",
                lineHeight: 1,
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
              height: "31px",
              px: "10px",
              borderRadius: "999px",
              fontSize: "14.5px",
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              letterSpacing: "-0.025em",
              whiteSpace: "nowrap",
              backgroundColor: "#242220",
              color: "#dcdad7",
              opacity: badgesVisible ? 1 : 0,
              transform: badgesVisible ? "translate3d(0, 0, 0) scale(1)" : "translate3d(4px, 0, 0) scale(0.94)",
              pointerEvents: "none",
              transition: badgesVisible
                ? `opacity 140ms ease 70ms, transform 180ms ${EASE_MORPH} 70ms, background-color 140ms ease, color 140ms ease`
                : `opacity 80ms ease, transform 120ms ${EASE_MORPH}, background-color 140ms ease, color 140ms ease`,
            }}
          >
            {b.sharePct.toFixed(2)}%
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
