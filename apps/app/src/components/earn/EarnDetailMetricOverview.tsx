"use client";

import { forwardRef, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import Slide from "@mui/material/Slide";
import Typography from "@mui/material/Typography";
import type { TransitionProps } from "@mui/material/transitions";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import { ScrollFadeStrip } from "./EarnMobileChrome";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";
const BLUE = "#5C84FF";

export type EarnMetricSection = {
  key: string;
  label: string;
  icon: ReactNode;
};

export type EarnEntityHeader = {
  icon: ReactNode;
  protocolLogo?: string | null;
  protocolName?: string;
  protocolBg?: string;
  title: string;
  subtitle: string;
  verified?: boolean;
};

export type EarnMetricItem = {
  id: string;
  /** Matches one of `sections[].key` when grouped; omit or use `"default"` when ungrouped. */
  section: string;
  /** Exact existing Seidar tile label shown on the compact tile and Image-2 switcher strip. */
  label: string;
  /** Compact headline figure shown on the tile and Image-2 switcher strip. */
  value: string;
  valueColor?: string;
  subValue?: string;
  delta?: { text: string; period: string; positive: boolean } | null;
  layout: "hero" | "half" | "row";
  visual?: ReactNode;
  preview?: ReactNode;
  detailContent: ReactNode;
  caption?: string;
};

const SlideUpTransition = forwardRef(function SlideUpTransition(
  props: TransitionProps & { children: ReactElement<unknown, string | React.JSXElementConstructor<unknown>> },
  ref: React.Ref<unknown>,
) {
  return <Slide direction="up" ref={ref} {...props} />;
});

// ============================================================================
// Compact Mini Visuals for the Mobile Detail Metric Card (Image 1 layout)
// ============================================================================

/** Compact horizontal APY / rate range ruler with tick notches, green thumb, and min/max labels. */
export function MiniRangeRuler({
  loText,
  hiText,
  ratio,
  color = GREEN,
}: {
  loText: string;
  hiText: string;
  ratio: number;
  color?: string;
}) {
  const clamped = Math.max(0.06, Math.min(0.96, Number.isFinite(ratio) ? ratio : 0.72));
  return (
    <Box sx={{ width: "126px", flexShrink: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
      <Box
        aria-hidden
        sx={{
          position: "relative",
          height: "12px",
          borderRadius: "6px",
          backgroundColor: "rgba(55, 174, 127, 0.16)",
          border: "1px solid rgba(55, 174, 127, 0.14)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: "7px",
          overflow: "visible",
        }}
      >
        {Array.from({ length: 10 }, (_, i) => (
          <Box
            key={i}
            sx={{
              width: "1px",
              height: "5px",
              backgroundColor: "rgba(255, 255, 255, 0.18)",
            }}
          />
        ))}
        <Box
          sx={{
            position: "absolute",
            left: `${(clamped * 100).toFixed(1)}%`,
            top: "50%",
            width: "6px",
            height: "18px",
            borderRadius: "3px",
            backgroundColor: color,
            boxShadow: `0 0 10px ${color}80`,
            transform: "translate(-50%, -50%)",
          }}
        />
      </Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: "12px",
          fontWeight: 500,
          lineHeight: "14px",
          color: "rgba(255, 255, 255, 0.48)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <span>{loText}</span>
        <span>{hiText}</span>
      </Box>
    </Box>
  );
}

/** Compact 9x5 inflow/outflow dot matrix visual. */
export function MiniDotMatrix({
  splitCols,
  hasData = true,
  leftColor = GREEN,
  rightColor = ORANGE,
}: {
  splitCols: number;
  hasData?: boolean;
  leftColor?: string;
  rightColor?: string;
}) {
  const COLS = 9;
  const ROWS = 5;
  const safeSplit = Math.max(1, Math.min(COLS - 1, Math.round((splitCols / 12) * COLS)));
  const rowOp = [0.95, 0.85, 0.72, 0.62, 0.52];

  return (
    <Box
      aria-hidden
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(${COLS}, 4px)`,
        columnGap: "2.5px",
        rowGap: "2.5px",
        flexShrink: 0,
        opacity: hasData ? 1 : 0.32,
      }}
    >
      {Array.from({ length: ROWS }, (_, r) =>
        Array.from({ length: COLS }, (_, c) => {
          const isLeft = c < safeSplit;
          return (
            <Box
              key={`${r}-${c}`}
              sx={{
                width: "4px",
                height: "4px",
                borderRadius: "50%",
                backgroundColor: hasData ? (isLeft ? leftColor : rightColor) : "rgba(255,255,255,0.45)",
                opacity: rowOp[r],
              }}
            />
          );
        }),
      )}
    </Box>
  );
}

/** Compact 4-block vertical rounded pill meter. */
export function MiniSegmentedBlocks({
  activeIndex,
  colors = ["rgba(255,255,255,0.22)", "#A3BE44", "#5CC287", GREEN],
}: {
  activeIndex: number;
  colors?: [string, string, string, string];
}) {
  return (
    <Box aria-hidden sx={{ display: "inline-flex", alignItems: "center", gap: "3px", flexShrink: 0 }}>
      {colors.map((c, idx) => {
        const active = idx === activeIndex;
        const filled = idx <= activeIndex;
        return (
          <Box
            key={idx}
            sx={{
              width: "11px",
              height: "22px",
              borderRadius: "4px",
              backgroundColor: filled ? c : "rgba(255, 255, 255, 0.10)",
              opacity: active ? 1 : filled ? 0.62 : 0.38,
              border: active ? "1px solid rgba(255,255,255,0.24)" : "none",
            }}
          />
        );
      })}
    </Box>
  );
}

/** Compact mini area sparkline with live end dot. */
export function MiniSparklineVisual({
  values,
  positive = true,
}: {
  values: number[];
  positive?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const color = positive ? GREEN : ORANGE;
  const pts = values.length >= 2 ? values : [1, 1.01, 1.005, 1.02];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const rawSpan = max - min;
  const span = rawSpan > 1e-9 ? rawSpan : Math.max(Math.abs(max) * 0.02, 1e-6);
  const yLow = rawSpan > 1e-9 ? min - span * 0.16 : min - span * 0.5;
  const yHigh = rawSpan > 1e-9 ? max + span * 0.16 : max + span * 0.5;
  const denom = Math.max(1e-9, yHigh - yLow);

  const W = 56;
  const H = 30;
  const padY = 4;
  const coords = pts.map((v, i) => ({
    x: 2 + (i / (pts.length - 1)) * (W - 7),
    y: padY + (1 - Math.max(0, Math.min(1, (v - yLow) / denom))) * (H - padY * 2),
  }));
  const d = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const area = `${d} L${last.x.toFixed(1)},${H} L${coords[0].x.toFixed(1)},${H} Z`;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0, overflow: "visible" }}>
      <defs>
        <linearGradient id={`${uid}-sp`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid}-sp)`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.75" fill={color} />
    </svg>
  );
}

/** Compact mini bidirectional bar chart with dashed baseline. */
export function MiniFlowBarsVisual({
  values,
  signed = true,
  positiveColor = GREEN,
  negativeColor = ORANGE,
}: {
  values: number[];
  signed?: boolean;
  positiveColor?: string;
  negativeColor?: string;
}) {
  const bars = values.length >= 2 ? values.slice(-6) : [0.4, 0.7, 0.35, -0.25, 0.55, 0.8];
  const maxAbs = Math.max(1e-6, ...bars.map((v) => Math.abs(v)));
  const W = 50;
  const H = 30;
  const baseY = signed ? H * 0.68 : H - 3;
  const gap = 3;
  const bw = (W - gap * (bars.length - 1)) / bars.length;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0 }}>
      <line x1="0" y1={baseY} x2={W} y2={baseY} stroke="rgba(255,255,255,0.22)" strokeWidth="1" strokeDasharray="2 2" />
      {bars.map((v, i) => {
        const frac = Math.min(1, Math.abs(v) / maxAbs);
        const pos = !signed || v >= 0;
        const maxH = pos ? baseY - 2 : H - baseY - 2;
        const h = Math.max(3, frac * maxH);
        const y = pos ? baseY - h : baseY + 1;
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={y}
            width={bw}
            height={h}
            rx={1.5}
            fill={pos ? positiveColor : negativeColor}
            opacity={i === bars.length - 1 ? 0.95 : 0.55}
          />
        );
      })}
    </svg>
  );
}

/** Compact horizontal pill track with subtle accent fill/notch. */
export function MiniGaugeBarVisual({
  pct,
  color = GREEN,
}: {
  pct: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return (
    <Box
      aria-hidden
      sx={{
        width: "52px",
        height: "10px",
        borderRadius: "9999px",
        backgroundColor: "rgba(255, 255, 255, 0.09)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        overflow: "hidden",
        flexShrink: 0,
        position: "relative",
      }}
    >
      <Box
        sx={{
          height: "100%",
          width: `${Math.max(clamped > 0 ? 12 : 6, clamped).toFixed(1)}%`,
          borderRadius: "9999px",
          backgroundColor: clamped > 0 ? color : "rgba(255, 255, 255, 0.34)",
          opacity: clamped > 0 ? 0.85 : 0.7,
        }}
      />
    </Box>
  );
}

/** Compact segmented horizontal split pill. */
export function MiniSplitBarVisual({
  ratios,
  colors = [GREEN, BLUE, ORANGE],
}: {
  ratios: number[];
  colors?: string[];
}) {
  const safe = ratios.length ? ratios : [50, 50];
  return (
    <Box aria-hidden sx={{ display: "inline-flex", alignItems: "center", gap: "2px", width: "52px", height: "14px", flexShrink: 0 }}>
      {safe.map((r, i) => (
        <Box
          key={i}
          sx={{
            flex: Math.max(10, r),
            height: "100%",
            borderRadius: "4px",
            backgroundColor: colors[i % colors.length],
            opacity: 0.85,
          }}
        />
      ))}
    </Box>
  );
}

/** Compact tiered emerald water droplet. */
export function MiniDropletVisual({
  filledBands = 4,
  color = GREEN,
}: {
  filledBands?: number;
  color?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const bands = [
    { y: 18.2, h: 3.8 },
    { y: 14.2, h: 2.8 },
    { y: 10.4, h: 2.6 },
    { y: 2.0, h: 7.2 },
  ];
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden style={{ flexShrink: 0 }}>
      <defs>
        <clipPath id={`${uid}-mdrop`}>
          <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}-mdrop)`}>
        {bands.map((b, i) => (
          <rect
            key={i}
            x="4"
            y={b.y}
            width="16"
            height={b.h}
            fill={color}
            opacity={i < filledBands ? 1 : 0.18}
          />
        ))}
      </g>
      <path
        d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ============================================================================
// Main Mobile Grouped Metric Card + Blurred Bottom Sheet (Images 1 & 2)
// ============================================================================

export default function EarnDetailMobileOverview({
  entity,
  sections,
  metrics,
  idPrefix,
}: {
  entity: EarnEntityHeader;
  /** Exact existing Seidar sections for this page. Omit or pass empty array for ungrouped layout. */
  sections?: EarnMetricSection[];
  metrics: EarnMetricItem[];
  idPrefix: string;
}) {
  const presentSections = useMemo(
    () => (sections ?? []).filter((sec) => metrics.some((m) => m.section === sec.key)),
    [sections, metrics],
  );
  const [activeSection, setActiveSection] = useState<string>(presentSections[0]?.key ?? "");
  const [sheetMetricId, setSheetMetricId] = useState<string | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const activeMetric = useMemo(
    () => (sheetMetricId ? metrics.find((m) => m.id === sheetMetricId) ?? null : null),
    [metrics, sheetMetricId],
  );

  // Scroll the selected metric tab into view inside the Image-2 switcher strip
  useEffect(() => {
    if (!sheetMetricId) return;
    const raf = requestAnimationFrame(() => {
      tabRefs.current[sheetMetricId]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, [sheetMetricId]);

  const jumpTo = (key: string) => {
    setActiveSection(key);
    document.getElementById(`${idPrefix}-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const tileBaseSx = {
    width: "100%",
    minWidth: 0,
    borderRadius: "16px",
    backgroundColor: "#111111",
    border: "1px solid rgba(255, 255, 255, 0.08)",
    textAlign: "left" as const,
    transition: "background-color 140ms ease, border-color 140ms ease",
    "&:active": {
      backgroundColor: "#181818",
      borderColor: "rgba(255, 255, 255, 0.20)",
    },
  };

  const renderTileGrid = (items: EarnMetricItem[]) => (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: "8px",
        minWidth: 0,
      }}
    >
      {items.map((item) => {
        if (item.layout === "hero") {
          return (
            <ButtonBase
              key={item.id}
              onClick={() => setSheetMetricId(item.id)}
              aria-label={`Inspect ${item.label}`}
              sx={{
                ...tileBaseSx,
                gridColumn: "span 2",
                p: "13px 14px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
              }}
            >
              <Box sx={{ display: "flex", flexDirection: "column", gap: "3px", minWidth: 0 }}>
                <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.52)", lineHeight: 1.25 }}>
                  {item.label}
                </Typography>
                <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "6px", flexWrap: "wrap" }}>
                  <Typography
                    sx={{
                      fontSize: "19px",
                      fontWeight: 600,
                      lineHeight: 1.2,
                      letterSpacing: "-0.02em",
                      color: item.valueColor ?? "#FFFFFF",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {item.value}
                  </Typography>
                  {item.delta ? (
                    <Typography
                      component="span"
                      sx={{
                        fontSize: "12.5px",
                        fontWeight: 600,
                        color: item.delta.positive ? GREEN : ORANGE,
                        fontVariantNumeric: "tabular-nums",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.delta.positive ? "▴" : "▾"}
                      {item.delta.text}{" "}
                      <Box component="span" sx={{ color: "rgba(255,255,255,0.45)", fontWeight: 500 }}>
                        {item.delta.period}
                      </Box>
                    </Typography>
                  ) : item.subValue ? (
                    <Typography
                      component="span"
                      sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.46)", whiteSpace: "nowrap" }}
                    >
                      {item.subValue}
                    </Typography>
                  ) : null}
                </Box>
              </Box>
              {item.visual}
            </ButtonBase>
          );
        }

        if (item.layout === "row") {
          return (
            <ButtonBase
              key={item.id}
              onClick={() => setSheetMetricId(item.id)}
              aria-label={`Inspect ${item.label}`}
              sx={{
                ...tileBaseSx,
                gridColumn: "span 2",
                p: "13px 14px",
                display: "flex",
                flexDirection: "column",
                alignItems: "stretch",
                gap: "5px",
              }}
            >
              <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.48)", lineHeight: 1.25 }}>
                {item.label}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  {item.preview ?? (
                    <Typography
                      sx={{
                        fontSize: "14px",
                        fontWeight: 500,
                        lineHeight: 1.4,
                        color: "#FFFFFF",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {item.value}
                    </Typography>
                  )}
                </Box>
                <ChevronRightRoundedIcon sx={{ fontSize: "18px", color: "rgba(255,255,255,0.42)", flexShrink: 0 }} />
              </Box>
            </ButtonBase>
          );
        }

        // Compact 2-up metric tile (Image 1 2-column grid)
        return (
          <ButtonBase
            key={item.id}
            onClick={() => setSheetMetricId(item.id)}
            aria-label={`Inspect ${item.label}`}
            sx={{
              ...tileBaseSx,
              gridColumn: "span 1",
              p: "12px 12px",
              minHeight: "68px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "6px",
            }}
          >
            <Box sx={{ display: "flex", flexDirection: "column", gap: "3px", minWidth: 0, flex: 1 }}>
              <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.50)", lineHeight: 1.25 }}>
                {item.label}
              </Typography>
              <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "3px", minWidth: 0 }}>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "16.5px",
                    fontWeight: 600,
                    lineHeight: 1.2,
                    letterSpacing: "-0.02em",
                    color: item.valueColor ?? "#FFFFFF",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {item.value}
                </Typography>
                {item.subValue && (
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "12px",
                      fontWeight: 500,
                      color: "rgba(255,255,255,0.44)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {item.subValue}
                  </Typography>
                )}
              </Box>
            </Box>
            {item.visual}
          </ButtonBase>
        );
      })}
    </Box>
  );

  return (
    <>
      <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", gap: "18px", minWidth: 0 }}>
        {presentSections.length > 0 ? (
          <>
            {/* Top horizontal section jump pill strip using the page's exact section labels */}
            <ScrollFadeStrip
              fadeBg="#090909"
              role="tablist"
              ariaLabel="Overview sections"
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                overflowX: "auto",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              }}
            >
              {presentSections.map((sec) => {
                const on = activeSection === sec.key;
                return (
                  <ButtonBase
                    key={sec.key}
                    role="tab"
                    aria-selected={on}
                    onClick={() => jumpTo(sec.key)}
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      height: "36px",
                      px: "13px",
                      borderRadius: "9999px",
                      flexShrink: 0,
                      fontSize: "13.5px",
                      fontWeight: 500,
                      color: on ? "#FFFFFF" : "rgba(255, 255, 255, 0.54)",
                      backgroundColor: on ? "#171717" : "transparent",
                      border: `1px solid ${on ? "rgba(255, 255, 255, 0.14)" : "transparent"}`,
                      transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
                      "& svg": { fontSize: "15px", opacity: on ? 0.95 : 0.72 },
                    }}
                  >
                    {sec.icon}
                    <span>{sec.label}</span>
                  </ButtonBase>
                );
              })}
            </ScrollFadeStrip>

            {/* Grouped sections matching Image 1 layout with exact Seidar labels */}
            {presentSections.map((sec) => (
              <Box
                key={sec.key}
                component="section"
                id={`${idPrefix}-${sec.key}`}
                aria-label={sec.label}
                sx={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: 0, scrollMarginTop: "5.5rem" }}
              >
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "7px", px: "2px" }}>
                  <Box sx={{ display: "inline-flex", color: "rgba(255,255,255,0.72)", "& svg": { fontSize: "16px" } }}>
                    {sec.icon}
                  </Box>
                  <Typography component="h3" sx={{ fontSize: "15.5px", fontWeight: 600, color: "#FFFFFF", letterSpacing: "-0.015em" }}>
                    {sec.label}
                  </Typography>
                </Box>
                {renderTileGrid(metrics.filter((m) => m.section === sec.key))}
              </Box>
            ))}
          </>
        ) : (
          renderTileGrid(metrics)
        )}
      </Box>

      {/* Blurred-backdrop interactive bottom sheet (Image 2 — matches Tracked TVL / Weighted Supply sheet) */}
      <Dialog
        open={activeMetric !== null}
        onClose={() => setSheetMetricId(null)}
        TransitionComponent={SlideUpTransition}
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.48)",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            },
          },
          paper: {
            elevation: 0,
            className: "seidar-card",
            ...({ "data-lenis-prevent": true } as object),
            sx: {
              position: "fixed",
              bottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
              left: "10px",
              right: "10px",
              m: 0,
              width: "calc(100% - 20px)",
              maxWidth: "calc(100% - 20px)",
              maxHeight: "82dvh",
              borderRadius: "24px",
              backgroundColor: "#090909",
              backgroundImage: "none",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.84)",
              p: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              overflow: "hidden",
            },
          },
        }}
      >
        {activeMetric && (
          <>
            {/* Entity Header (Image 2 top bar: logo + protocol badge + name + verified icon + ticker) */}
            <Box sx={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, flexShrink: 0 }}>
              <Box sx={{ position: "relative", flexShrink: 0, display: "inline-flex" }}>
                {entity.icon}
                {entity.protocolLogo && (
                  <Box
                    sx={{
                      position: "absolute",
                      right: "-4px",
                      bottom: "-3px",
                      width: "18px",
                      height: "18px",
                      borderRadius: "5px",
                      border: "1px solid rgba(255,255,255,0.14)",
                      backgroundColor: entity.protocolBg ?? (entity.protocolLogo.endsWith(".svg") ? "#141414" : "#0D0D0D"),
                      p: entity.protocolLogo.endsWith(".svg") ? "2px" : 0,
                      overflow: "hidden",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Box
                      component="img"
                      src={entity.protocolLogo}
                      alt={entity.protocolName ?? ""}
                      sx={{
                        width: "100%",
                        height: "100%",
                        objectFit: entity.protocolLogo.endsWith(".svg") ? "contain" : "cover",
                        display: "block",
                      }}
                    />
                  </Box>
                )}
              </Box>

              <Box sx={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: "2px" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "17px",
                      fontWeight: 600,
                      lineHeight: 1.2,
                      letterSpacing: "-0.02em",
                      color: "#FFFFFF",
                    }}
                  >
                    {entity.title}
                  </Typography>
                  {entity.verified !== false && (
                    <VerifiedRoundedIcon sx={{ fontSize: "17px", color: BLUE, flexShrink: 0 }} />
                  )}
                </Box>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "12.5px",
                    fontWeight: 500,
                    lineHeight: 1.2,
                    letterSpacing: "0.02em",
                    color: "rgba(255, 255, 255, 0.50)",
                    textTransform: "uppercase",
                  }}
                >
                  {entity.subtitle}
                </Typography>
              </Box>
            </Box>

            {/* Horizontal Metric Switcher Strip (Image 2 middle row with bordered active pill) */}
            <ScrollFadeStrip
              fadeBg="#090909"
              role="tablist"
              ariaLabel="Switch metric detail"
              sx={{
                display: "flex",
                alignItems: "stretch",
                gap: "4px",
                overflowX: "auto",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
                flexShrink: 0,
              }}
            >
              {metrics.map((m) => {
                const selected = m.id === activeMetric.id;
                return (
                  <ButtonBase
                    key={m.id}
                    ref={(el: HTMLButtonElement | null) => {
                      tabRefs.current[m.id] = el;
                    }}
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setSheetMetricId(m.id)}
                    sx={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      justifyContent: "center",
                      flexShrink: 0,
                      px: "12px",
                      py: "8px",
                      borderRadius: "14px",
                      textAlign: "left",
                      backgroundColor: selected ? "#1A1A1A" : "transparent",
                      border: `1px solid ${selected ? "rgba(255, 255, 255, 0.16)" : "transparent"}`,
                      transition: "background-color 140ms ease, border-color 140ms ease",
                    }}
                  >
                    <Typography
                      noWrap
                      sx={{
                        fontSize: "12px",
                        fontWeight: 500,
                        lineHeight: 1.25,
                        color: selected ? "rgba(255, 255, 255, 0.70)" : "rgba(255, 255, 255, 0.44)",
                      }}
                    >
                      {m.label}
                    </Typography>
                    <Typography
                      noWrap
                      sx={{
                        fontSize: "16px",
                        fontWeight: 600,
                        lineHeight: 1.25,
                        mt: "2px",
                        fontVariantNumeric: "tabular-nums",
                        color: m.valueColor
                          ? m.valueColor
                          : selected
                            ? "#FFFFFF"
                            : "rgba(255, 255, 255, 0.72)",
                      }}
                    >
                      {m.value}
                    </Typography>
                  </ButtonBase>
                );
              })}
            </ScrollFadeStrip>

            {/* Full Interactive Detail Card (Image 2 bottom panel) */}
            <Box
              data-lenis-prevent
              sx={{
                width: "100%",
                minWidth: 0,
                flex: "1 1 auto",
                minHeight: 0,
                overflowY: "auto",
                overscrollBehaviorY: "contain",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              {activeMetric.detailContent}
              {activeMetric.caption && (
                <Typography sx={{ fontSize: "12.5px", lineHeight: 1.48, color: "rgba(255, 255, 255, 0.56)", px: "2px" }}>
                  {activeMetric.caption}
                </Typography>
              )}
            </Box>
          </>
        )}
      </Dialog>
    </>
  );
}
