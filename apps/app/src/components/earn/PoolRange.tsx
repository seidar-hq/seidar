"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";

// Compact interactive price-range picker for concentrated-liquidity (CLMM) pools
// inside the 25rem right sidebar. Renders ONLY for CLMM pools (Aquarius concentrated
// pools and Sushi V3). Uses live tick/spacing/price data and real liquidity bins when
// published by the venue (never fabricates mock liquidity bars).

const GREEN = "#37AE7F";
const ORANGE = "#D48655";

export type ClInfo = {
  ok?: boolean;
  codes: string[];
  decimals: number[];
  tick: number;
  tickSpacing: number;
  price: number;
  bins?: { lo: number; hi: number; liquidity: number }[];
};

export type RangeValue = { full: boolean; lower: number | null; upper: number | null };

type PresetId = "thin" | "balanced" | "wide" | "full";

const SIMPLE_PRESETS: { id: PresetId; label: string; sub: string; loMul?: number; hiMul?: number }[] = [
  { id: "thin", label: "Thin", sub: "-4 / +4%", loMul: 0.96, hiMul: 1.04 },
  { id: "balanced", label: "Balanced", sub: "-10 / +11%", loMul: 0.9, hiMul: 1.11 },
  { id: "wide", label: "Wide", sub: "-20 / +25%", loMul: 0.8, hiMul: 1.25 },
  { id: "full", label: "Full", sub: "0 → ∞" },
];

const QUICK_OFFSETS: { label: string; pct: number }[] = [
  { label: "±1%", pct: 1 },
  { label: "±2%", pct: 2 },
  { label: "±5%", pct: 5 },
  { label: "±10%", pct: 10 },
  { label: "±25%", pct: 25 },
];

const fmtPx = (v: number): string => {
  if (!Number.isFinite(v) || v <= 0) return "0";
  if (v >= 1000) return v.toFixed(2);
  if (v >= 1) return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toPrecision(4);
};

const fmtAxis = (v: number): string => {
  if (!Number.isFinite(v) || v <= 0) return "0";
  if (v >= 1000) return v.toFixed(1);
  if (v >= 10) return v.toFixed(2);
  if (v >= 1) return v.toFixed(3);
  if (v >= 0.01) return v.toFixed(4);
  return v.toPrecision(3);
};

const fmtDeltaPct = (target: number | null, spot: number): string => {
  if (target == null || !Number.isFinite(target) || spot <= 0) return "—";
  const pct = ((target - spot) / spot) * 100;
  if (!Number.isFinite(pct)) return "—";
  const rounded = Math.abs(pct) >= 10 ? Math.round(pct) : Number(pct.toFixed(1));
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
};

function tickCountForRange(lo: number | null, hi: number | null, spacing: number): number | null {
  if (lo == null || hi == null || !(lo > 0) || !(hi > lo)) return null;
  const ticks = Math.log(hi / lo) / Math.log(1.0001);
  const step = Math.max(1, spacing || 1);
  return Math.max(1, Math.round(ticks / step));
}

function snapPriceToSpacing(price: number, spot: number, spacing: number, dir: "floor" | "ceil" | "round"): number {
  if (!(price > 0) || !(spot > 0)) return price;
  const step = Math.max(1, spacing || 1);
  const relTicks = Math.log(price / spot) / Math.log(1.0001);
  const snappedSteps =
    dir === "floor" ? Math.floor(relTicks / step) : dir === "ceil" ? Math.ceil(relTicks / step) : Math.round(relTicks / step);
  return spot * Math.pow(1.0001, snappedSteps * step);
}

export default function PoolRange({
  info,
  value,
  onChange,
  advanced,
}: {
  info: ClInfo;
  value: RangeValue;
  onChange: (v: RangeValue) => void;
  advanced: boolean;
}) {
  const spot = info.price;
  const spacing = Math.max(1, info.tickSpacing || 1);
  const [loText, setLoText] = useState("");
  const [hiText, setHiText] = useState("");
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<"lo" | "hi" | null>(null);

  // Sync text inputs when external range value updates (presets, slider drag, initial default).
  useEffect(() => {
    if (value.full) {
      setLoText("0");
      setHiText("∞");
    } else {
      if (value.lower != null && Number.isFinite(value.lower)) setLoText(fmtPx(value.lower));
      if (value.upper != null && Number.isFinite(value.upper)) setHiText(fmtPx(value.upper));
    }
  }, [value.full, value.lower, value.upper]);

  // Chart X-axis domain in price space (log-symmetric around spot or covering live bins + current handles).
  const { domainLo, domainHi } = useMemo(() => {
    const liveBins = (info.bins ?? []).filter((b) => b.lo > 0 && b.hi > b.lo);
    let minP = spot * 0.68;
    let maxP = spot * 1.45;
    if (liveBins.length >= 4) {
      // Focus around the active liquidity band while keeping spot centered comfortably
      const activeBins = liveBins.filter((b) => b.liquidity > 0);
      const refBins = activeBins.length >= 2 ? activeBins : liveBins;
      const bMin = refBins[0].lo;
      const bMax = refBins[refBins.length - 1].hi;
      minP = Math.max(spot * 0.5, Math.min(spot * 0.78, bMin * 0.96));
      maxP = Math.min(spot * 2.0, Math.max(spot * 1.28, bMax * 1.04));
    }
    if (!value.full && value.lower != null && value.lower > 0) {
      minP = Math.min(minP, value.lower * 0.92);
    }
    if (!value.full && value.upper != null && value.upper > 0) {
      maxP = Math.max(maxP, value.upper * 1.08);
    }
    if (!(maxP > minP)) {
      minP = spot * 0.7;
      maxP = spot * 1.4;
    }
    return { domainLo: minP, domainHi: maxP };
  }, [info.bins, spot, value.full, value.lower, value.upper]);

  // Map price <-> [0..1] fraction in log-price space so ticks & symmetric % ranges look balanced.
  const logLo = Math.log(domainLo);
  const logHi = Math.log(domainHi);
  const pxToFrac = (px: number) => {
    if (!(px > 0) || !(logHi > logLo)) return 0.5;
    return Math.max(0, Math.min(1, (Math.log(px) - logLo) / (logHi - logLo)));
  };
  const fracToPx = (f: number) => Math.exp(logLo + Math.max(0, Math.min(1, f)) * (logHi - logLo));

  const spotFrac = pxToFrac(spot);
  const loFrac = value.full ? 0 : value.lower != null ? pxToFrac(value.lower) : 0.25;
  const hiFrac = value.full ? 1 : value.upper != null ? pxToFrac(value.upper) : 0.75;

  // Live liquidity bins projected onto [domainLo, domainHi] — ONLY real bins from the API.
  const visibleBins = useMemo(() => {
    const raw = (info.bins ?? []).filter((b) => b.hi >= domainLo && b.lo <= domainHi && b.hi > b.lo);
    if (!raw.length) return [];
    // Downsample/resample to ~36 clean bars across the visible domain for crisp bar spacing
    const count = 36;
    const out: { lo: number; hi: number; mid: number; liquidity: number; isSpot: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const f0 = i / count;
      const f1 = (i + 1) / count;
      const p0 = Math.exp(logLo + f0 * (logHi - logLo));
      const p1 = Math.exp(logLo + f1 * (logHi - logLo));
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
      out.push({
        lo: p0,
        hi: p1,
        mid: Math.sqrt(p0 * p1),
        liquidity: liq,
        isSpot: spot >= p0 && spot <= p1,
      });
    }
    return out;
  }, [info.bins, domainLo, domainHi, logLo, logHi, spot]);

  const maxLiq = useMemo(() => Math.max(0, ...visibleBins.map((b) => b.liquidity)), [visibleBins]);

  // Axis labels (5 evenly spaced price ticks)
  const axisTicks = useMemo(() => [0, 0.25, 0.5, 0.75, 1].map((f) => fmtAxis(fracToPx(f))), [logLo, logHi]); // eslint-disable-line react-hooks/exhaustive-deps

  // Determine which simple preset matches current range
  const activePreset: PresetId | null = useMemo(() => {
    if (value.full) return "full";
    if (value.lower == null || value.upper == null || !(spot > 0)) return null;
    for (const p of SIMPLE_PRESETS) {
      if (p.loMul && p.hiMul) {
        const dLo = Math.abs(value.lower / spot - p.loMul);
        const dHi = Math.abs(value.upper / spot - p.hiMul);
        if (dLo < 0.015 && dHi < 0.015) return p.id;
      }
    }
    return null;
  }, [value, spot]);

  const applyPreset = (p: (typeof SIMPLE_PRESETS)[number]) => {
    if (p.id === "full") {
      onChange({ full: true, lower: null, upper: null });
      return;
    }
    const lo = snapPriceToSpacing(spot * p.loMul!, spot, spacing, "floor");
    const hi = snapPriceToSpacing(spot * p.hiMul!, spot, spacing, "ceil");
    onChange({ full: false, lower: lo, upper: Math.max(hi, lo * Math.pow(1.0001, spacing)) });
  };

  const applySymmetricPct = (pct: number) => {
    const lo = snapPriceToSpacing(spot * (1 - pct / 100), spot, spacing, "floor");
    const hi = snapPriceToSpacing(spot * (1 + pct / 100), spot, spacing, "ceil");
    onChange({ full: false, lower: lo, upper: Math.max(hi, lo * Math.pow(1.0001, spacing)) });
  };

  const handleManualInput = (which: "lo" | "hi", raw: string) => {
    if (!/^\d*\.?\d*$/.test(raw)) return;
    if (which === "lo") setLoText(raw);
    else setHiText(raw);
    const n = Number(raw);
    const curLo = value.full ? spot * 0.9 : value.lower;
    const curHi = value.full ? spot * 1.1 : value.upper;
    onChange({
      full: false,
      lower: which === "lo" ? (n > 0 ? n : null) : curLo,
      upper: which === "hi" ? (n > 0 ? n : null) : curHi,
    });
  };

  // Dragging handles directly on the slider track
  const updateFromClientX = (clientX: number, which: "lo" | "hi") => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const minGap = 0.025;
    const curLo = value.full ? domainLo : (value.lower ?? spot * 0.9);
    const curHi = value.full ? domainHi : (value.upper ?? spot * 1.1);
    if (which === "lo") {
      const clampedFrac = Math.min(frac, pxToFrac(curHi) - minGap);
      const nextLo = snapPriceToSpacing(fracToPx(Math.max(0, clampedFrac)), spot, spacing, "floor");
      if (nextLo > 0 && nextLo < curHi) onChange({ full: false, lower: nextLo, upper: curHi });
    } else {
      const clampedFrac = Math.max(frac, pxToFrac(curLo) + minGap);
      const nextHi = snapPriceToSpacing(fracToPx(Math.min(1, clampedFrac)), spot, spacing, "ceil");
      if (nextHi > curLo) onChange({ full: false, lower: curLo, upper: nextHi });
    }
  };

  const binsCount = value.full ? null : tickCountForRange(value.lower, value.upper, spacing);
  const inRange =
    value.full ||
    (value.lower != null && value.upper != null && value.upper > value.lower && spot >= value.lower && spot < value.upper);
  const invalid = !value.full && value.lower != null && value.upper != null && !(value.upper > value.lower);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      {/* Simple mode: Thin / Balanced / Wide / Full preset selector */}
      {!advanced && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: "0.25rem",
            p: "0.25rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.softInset",
            border: (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
          }}
        >
          {SIMPLE_PRESETS.map((p) => {
            const on = activePreset === p.id;
            return (
              <ButtonBase
                key={p.id}
                onClick={() => applyPreset(p)}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "2px",
                  py: "0.45rem",
                  px: "0.25rem",
                  borderRadius: "999rem",
                  backgroundColor: on ? "surfaceBg.section" : "transparent",
                  border: (t) => (on ? `1px solid ${t.palette.border.main1000}` : "1px solid transparent"),
                  transition: "background-color 150ms ease, border-color 150ms ease",
                  "&:hover": { backgroundColor: on ? "surfaceBg.section" : "rgba(255, 255, 255, 0.04)" },
                }}
              >
                <Typography sx={{ fontSize: "0.75rem", fontWeight: on ? 700 : 600, color: on ? "common.black" : "grey.200", lineHeight: 1.2 }}>
                  {p.label}
                </Typography>
                <Typography sx={{ fontSize: "0.625rem", color: on ? "rgba(255,255,255,0.68)" : "rgba(255,255,255,0.42)", lineHeight: 1.15, whiteSpace: "nowrap" }}>
                  {p.sub}
                </Typography>
              </ButtonBase>
            );
          })}
        </Box>
      )}

      {/* Advanced mode: live pool price + token legend + tick count */}
      {advanced && (
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
              {fmtPx(spot)}
            </Box>{" "}
            Pool price ({info.codes[1]}/{info.codes[0]})
          </Typography>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.625rem" }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.6875rem", color: "grey.200" }}>
              <Box sx={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "rgba(255,255,255,0.45)" }} />
              {info.codes[0]}
            </Box>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.6875rem", color: "grey.200" }}>
              <Box sx={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: GREEN }} />
              {info.codes[1]}
            </Box>
          </Box>
        </Box>
      )}

      {/* Interactive liquidity distribution histogram + dual-thumb slider */}
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: "0.375rem",
          pt: advanced ? "1.75rem" : "0.25rem",
          position: "relative",
        }}
      >
        {/* Advanced mode floating Pool Price badge aligned to spotFrac */}
        {advanced && (
          <Box
            sx={{
              position: "absolute",
              top: 0,
              left: `${Math.max(18, Math.min(82, spotFrac * 100)).toFixed(1)}%`,
              transform: "translateX(-50%)",
              px: "0.5rem",
              py: "0.2rem",
              borderRadius: "8px",
              backgroundColor: "rgba(255,255,255,0.92)",
              color: "#0A0A0A",
              fontSize: "0.65rem",
              fontWeight: 600,
              lineHeight: 1.2,
              whiteSpace: "nowrap",
              pointerEvents: "none",
              zIndex: 4,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Spot {fmtPx(spot)}
          </Box>
        )}

        {/* Histogram bars (real on-chain liquidity when available; clean range band when venue omits tick map) */}
        <Box
          sx={{
            position: "relative",
            height: visibleBins.length > 0 && maxLiq > 0 ? "5.25rem" : "2.75rem",
            display: "flex",
            alignItems: "flex-end",
            gap: "2px",
            px: "4px",
          }}
        >
          {/* Active range tint behind bars */}
          <Box
            aria-hidden
            sx={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: `${(loFrac * 100).toFixed(2)}%`,
              width: `${Math.max(0, (hiFrac - loFrac) * 100).toFixed(2)}%`,
              backgroundColor: inRange ? "rgba(55, 174, 127, 0.08)" : "rgba(212, 134, 85, 0.08)",
              borderRadius: "6px 6px 0 0",
              pointerEvents: "none",
            }}
          />

          {/* Vertical dashed spot line */}
          <Box
            aria-hidden
            sx={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: `${(spotFrac * 100).toFixed(2)}%`,
              width: "1px",
              borderLeft: `1px dashed ${GREEN}`,
              opacity: 0.7,
              pointerEvents: "none",
              zIndex: 2,
            }}
          />

          {visibleBins.length > 0 && maxLiq > 0 ? (
            visibleBins.map((b, i) => {
              const heightPct = b.liquidity > 0 ? Math.max(8, (b.liquidity / maxLiq) * 100) : 4;
              const inside = value.full || (value.lower != null && value.upper != null && b.hi >= value.lower && b.lo <= value.upper);
              const color = b.isSpot
                ? GREEN
                : inside
                  ? "rgba(255, 255, 255, 0.56)"
                  : "rgba(255, 255, 255, 0.16)";
              return (
                <Box
                  key={i}
                  sx={{
                    flex: 1,
                    height: `${heightPct.toFixed(1)}%`,
                    borderRadius: "3px 3px 0 0",
                    backgroundColor: color,
                    transition: dragging ? "none" : "background-color 120ms ease",
                    position: "relative",
                    zIndex: 1,
                  }}
                />
              );
            })
          ) : (
            <Box
              sx={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                position: "relative",
                zIndex: 1,
              }}
            >
              <Typography sx={{ fontSize: "0.6875rem", color: "rgba(255,255,255,0.42)" }}>
                {value.full ? "Full-range liquidity (0 → ∞)" : "Drag handles to adjust price range"}
              </Typography>
            </Box>
          )}
        </Box>

        {/* Interactive dual-thumb slider rail */}
        <Box
          ref={trackRef}
          onPointerMove={(e) => dragging && updateFromClientX(e.clientX, dragging)}
          onPointerUp={() => setDragging(null)}
          onPointerCancel={() => setDragging(null)}
          sx={{
            position: "relative",
            height: "20px",
            display: "flex",
            alignItems: "center",
            touchAction: "none",
            userSelect: "none",
          }}
        >
          {/* Base rail */}
          <Box sx={{ width: "100%", height: "4px", borderRadius: "999px", backgroundColor: "rgba(255,255,255,0.12)" }} />
          {/* Selected range fill */}
          <Box
            sx={{
              position: "absolute",
              left: `${(loFrac * 100).toFixed(2)}%`,
              width: `${Math.max(0, (hiFrac - loFrac) * 100).toFixed(2)}%`,
              height: "4px",
              borderRadius: "999px",
              backgroundColor: inRange ? "rgba(255,255,255,0.72)" : ORANGE,
            }}
          />
          {/* Lower thumb */}
          <Box
            role="slider"
            aria-label="Minimum price"
            aria-valuemin={domainLo}
            aria-valuemax={domainHi}
            aria-valuenow={value.lower ?? domainLo}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging("lo");
              updateFromClientX(e.clientX, "lo");
            }}
            sx={{
              position: "absolute",
              left: `${(loFrac * 100).toFixed(2)}%`,
              transform: "translateX(-50%)",
              width: "16px",
              height: "16px",
              borderRadius: "50%",
              backgroundColor: "#26332C",
              border: "2.5px solid #E5E7EB",
              cursor: "ew-resize",
              boxShadow: "0 1px 6px rgba(0,0,0,0.6)",
              zIndex: 3,
              "&:hover": { borderColor: "#FFFFFF", transform: "translateX(-50%) scale(1.08)" },
            }}
          />
          {/* Upper thumb */}
          <Box
            role="slider"
            aria-label="Maximum price"
            aria-valuemin={domainLo}
            aria-valuemax={domainHi}
            aria-valuenow={value.upper ?? domainHi}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging("hi");
              updateFromClientX(e.clientX, "hi");
            }}
            sx={{
              position: "absolute",
              left: `${(hiFrac * 100).toFixed(2)}%`,
              transform: "translateX(-50%)",
              width: "16px",
              height: "16px",
              borderRadius: "50%",
              backgroundColor: "#26332C",
              border: "2.5px solid #E5E7EB",
              cursor: "ew-resize",
              boxShadow: "0 1px 6px rgba(0,0,0,0.6)",
              zIndex: 3,
              "&:hover": { borderColor: "#FFFFFF", transform: "translateX(-50%) scale(1.08)" },
            }}
          />
        </Box>

        {/* Price axis ticks */}
        <Box sx={{ display: "flex", justifyContent: "space-between", px: "2px" }}>
          {axisTicks.map((t, i) => (
            <Typography key={i} sx={{ fontSize: "0.6875rem", color: "rgba(255,255,255,0.45)", fontVariantNumeric: "tabular-nums" }}>
              {t}
            </Typography>
          ))}
        </Box>
      </Box>

      {/* Min / Max price controls */}
      {!advanced ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", mt: "0.25rem" }}>
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              px: "0.65rem",
              py: "0.35rem",
              borderRadius: "12px",
              backgroundColor: "surfaceBg.softInset",
              border: (t) => `1px solid ${invalid ? t.palette.error.main : t.palette.surfaceBg.softInsetStrong}`,
            }}
          >
            <InputBase
              value={loText}
              onChange={(e) => handleManualInput("lo", e.target.value)}
              inputProps={{ inputMode: "decimal", "aria-label": "Min price" }}
              sx={{ width: "100%", fontSize: "0.8125rem", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums", "& input": { p: 0 } }}
            />
          </Box>
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", flexShrink: 0 }}>to</Typography>
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              px: "0.65rem",
              py: "0.35rem",
              borderRadius: "12px",
              backgroundColor: "surfaceBg.softInset",
              border: (t) => `1px solid ${invalid ? t.palette.error.main : t.palette.surfaceBg.softInsetStrong}`,
            }}
          >
            <InputBase
              value={hiText}
              onChange={(e) => handleManualInput("hi", e.target.value)}
              inputProps={{ inputMode: "decimal", "aria-label": "Max price" }}
              sx={{ width: "100%", fontSize: "0.8125rem", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums", "& input": { p: 0 } }}
            />
          </Box>
          <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "common.black", flexShrink: 0, fontVariantNumeric: "tabular-nums", pl: "0.15rem" }}>
            {value.full ? "Full" : binsCount != null ? `${binsCount} ticks` : "—"}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem", mt: "0.5rem" }}>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            {/* Min price + % delta */}
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 }}>
              <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>Min price</Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    px: "0.6rem",
                    py: "0.375rem",
                    borderRadius: "12px",
                    backgroundColor: "surfaceBg.softInset",
                    border: (t) => `1px solid ${invalid ? t.palette.error.main : t.palette.surfaceBg.softInsetStrong}`,
                  }}
                >
                  <InputBase
                    value={loText}
                    onChange={(e) => handleManualInput("lo", e.target.value)}
                    inputProps={{ inputMode: "decimal", "aria-label": "Min price" }}
                    sx={{ width: "100%", fontSize: "0.8125rem", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums", "& input": { p: 0 } }}
                  />
                </Box>
                <Box
                  sx={{
                    px: "0.625rem",
                    py: "0.45rem",
                    borderRadius: "10px",
                    backgroundColor: "surfaceBg.softInset",
                    border: (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
                    fontSize: "0.8125rem",
                    fontWeight: 500,
                    color: "grey.200",
                    fontVariantNumeric: "tabular-nums",
                    flexShrink: 0,
                  }}
                >
                  {value.full ? "0" : fmtDeltaPct(value.lower, spot)}
                </Box>
              </Box>
            </Box>

            {/* Max price + % delta */}
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>Max price</Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "rgba(255,255,255,0.65)", fontVariantNumeric: "tabular-nums" }}>
                  {value.full ? "Full" : binsCount != null ? `${binsCount} ticks` : "—"}
                </Typography>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    px: "0.6rem",
                    py: "0.375rem",
                    borderRadius: "12px",
                    backgroundColor: "surfaceBg.softInset",
                    border: (t) => `1px solid ${invalid ? t.palette.error.main : t.palette.surfaceBg.softInsetStrong}`,
                  }}
                >
                  <InputBase
                    value={hiText}
                    onChange={(e) => handleManualInput("hi", e.target.value)}
                    inputProps={{ inputMode: "decimal", "aria-label": "Max price" }}
                    sx={{ width: "100%", fontSize: "0.8125rem", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums", "& input": { p: 0 } }}
                  />
                </Box>
                <Box
                  sx={{
                    px: "0.625rem",
                    py: "0.45rem",
                    borderRadius: "10px",
                    backgroundColor: "surfaceBg.softInset",
                    border: (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
                    fontSize: "0.8125rem",
                    fontWeight: 500,
                    color: "grey.200",
                    fontVariantNumeric: "tabular-nums",
                    flexShrink: 0,
                  }}
                >
                  {value.full ? "∞" : fmtDeltaPct(value.upper, spot)}
                </Box>
              </Box>
            </Box>
          </Box>

          {/* Quick symmetric percentage chips + Full */}
          <Box sx={{ display: "flex", flexWrap: "nowrap", gap: "0.35rem", mt: "0.5rem" }}>
            {QUICK_OFFSETS.map((q) => (
              <ButtonBase
                key={q.pct}
                onClick={() => applySymmetricPct(q.pct)}
                sx={{
                  flex: 1,
                  minWidth: 0,
                  height: "2.125rem",
                  px: "0.25rem",
                  borderRadius: "999px",
                  backgroundColor: "surfaceBg.softInset",
                  border: (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
                  fontSize: "0.8125rem",
                  fontWeight: 500,
                  color: "grey.200",
                  "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
                }}
              >
                {q.label}
              </ButtonBase>
            ))}
            <ButtonBase
              onClick={() => onChange({ full: true, lower: null, upper: null })}
              sx={{
                flex: 1,
                minWidth: 0,
                height: "2.125rem",
                px: "0.25rem",
                borderRadius: "999px",
                backgroundColor: value.full ? "overlay.white08" : "surfaceBg.softInset",
                border: value.full ? "1px solid rgba(255,255,255,0.18)" : (t) => `1px solid ${t.palette.surfaceBg.softInsetStrong}`,
                fontSize: "0.8125rem",
                fontWeight: 500,
                color: value.full ? "common.black" : "grey.200",
                "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
              }}
            >
              Full
            </ButtonBase>
          </Box>
        </Box>
      )}

      {/* Live validation / single-sided out-of-range notice */}
      {invalid && (
        <Typography sx={{ fontSize: "0.75rem", color: "error.main" }}>
          Maximum price must be above minimum price.
        </Typography>
      )}
      {!invalid && !inRange && value.lower != null && value.upper != null && (
        <Typography sx={{ fontSize: "0.75rem", color: ORANGE, lineHeight: 1.4 }}>
          Out of range ({spot < value.lower ? `above spot — ${info.codes[0]} only` : `below spot — ${info.codes[1]} only`}). Earns fees once price enters this band.
        </Typography>
      )}
    </Box>
  );
}
