"use client";

import { forwardRef, useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import Slide from "@mui/material/Slide";
import Typography from "@mui/material/Typography";
import type { TransitionProps } from "@mui/material/transitions";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import Shimmer from "@/components/common/Shimmer";
import { HIGHLIGHT_SEARCH_TOPICS, SEARCH_TOPICS, useTypewriterState } from "@/components/layout/useTypewriter";
import { SwapModalFlow } from "@/components/swap/SwapWidget";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import { useWallet } from "@/wallet/WalletContext";

const UP = "#37AE7F";
const DOWN = "#E85B5B";

/**
 * Tracks a container element's live CSS pixel width via ResizeObserver so SVG charts
 * render at a true 1:1 coordinate ratio on phones instead of shrinking to tiny aspect-ratio slivers.
 */
export function useChartContainerWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

const SlideUpTransition = forwardRef(function SlideUpTransition(
  props: TransitionProps & { children: ReactElement<unknown, string | React.JSXElementConstructor<unknown>> },
  ref: React.Ref<unknown>,
) {
  return <Slide direction="up" ref={ref} {...props} />;
});

function MobileTypedSearchTopic() {
  const { text, word } = useTypewriterState(SEARCH_TOPICS, true);
  const isBlue = HIGHLIGHT_SEARCH_TOPICS.has(word);
  return (
    <Typography
      noWrap
      sx={{
        fontSize: "15px",
        fontWeight: 500,
        lineHeight: "22px",
        color: isBlue ? "primary.main" : "#FFFFFF",
        textAlign: "left",
      }}
    >
      {text}
    </Typography>
  );
}

/** Mini SVG sparkline for the compact mobile Tracked TVL card, matching the live trajectory curve. */
function MiniTvlSpark({ values, positive }: { values: number[]; positive: boolean }) {
  const uid = useId().replace(/:/g, "");
  const color = positive ? UP : DOWN;
  const pts = values.length >= 2 ? values : [1, 1];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const rawSpan = max - min;
  const span = rawSpan > 1e-9 ? rawSpan : Math.max(Math.abs(max) * 0.02, 1e-6);
  const yLow = rawSpan > 1e-9 ? min - span * 0.14 : min - span * 0.5;
  const yHigh = rawSpan > 1e-9 ? max + span * 0.14 : max + span * 0.5;
  const denom = Math.max(1e-9, yHigh - yLow);

  const W = 62;
  const H = 30;
  const padY = 4;
  const coords = pts.map((v, i) => ({
    x: 1.5 + (i / (pts.length - 1)) * (W - 7),
    y: padY + (1 - Math.max(0, Math.min(1, (v - yLow) / denom))) * (H - padY * 2),
  }));
  const d = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const area = `${d} L${last.x.toFixed(1)},${H} L${coords[0].x.toFixed(1)},${H} Z`;
  const gradId = `mini-tvl-${uid}`;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0, overflow: "visible" }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="70%" stopColor={color} stopOpacity="0.10" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.75" fill={color} />
    </svg>
  );
}

/**
 * Mini SVG histogram bars for the compact mobile Weighted APY card,
 * using soft vertical-fade pills + subtle glow blur + dashed average marker matching the desktop card.
 */
function MiniApyBars({
  heights,
  barColor = UP,
  markerPct = null,
}: {
  heights: number[];
  barColor?: string;
  markerPct?: number | null;
}) {
  const uid = useId().replace(/:/g, "");
  const bars = heights.length >= 4 ? heights.slice(0, 10) : [18, 42, 74, 52, 32, 20, 14, 10];
  const W = 58;
  const H = 30;
  const gap = 2.4;
  const bw = (W - gap * (bars.length - 1)) / bars.length;
  const gradActive = `mini-apy-on-${uid}`;
  const gradMuted = `mini-apy-off-${uid}`;
  const blurId = `mini-apy-glow-${uid}`;
  const markerX = markerPct != null ? (Math.max(4, Math.min(96, markerPct)) / 100) * W : null;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0, overflow: "visible" }}>
      <defs>
        <linearGradient id={gradActive} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={barColor} stopOpacity="0.95" />
          <stop offset="58%" stopColor={barColor} stopOpacity="0.48" />
          <stop offset="100%" stopColor={barColor} stopOpacity="0.10" />
        </linearGradient>
        <linearGradient id={gradMuted} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={barColor} stopOpacity="0.34" />
          <stop offset="100%" stopColor={barColor} stopOpacity="0.06" />
        </linearGradient>
        <filter id={blurId} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
      </defs>

      {/* Soft blurred ambient glow layer behind bars (mirrors desktop gradient softness) */}
      <g filter={`url(#${blurId})`} opacity="0.55">
        {bars.map((pctH, i) => {
          const h = Math.max(4, (Math.min(100, Math.max(0, pctH)) / 100) * (H - 5));
          return (
            <rect
              key={`g-${i}`}
              x={i * (bw + gap)}
              y={H - 1 - h}
              width={bw}
              height={h}
              rx={bw / 2}
              fill={pctH > 12 ? barColor : "rgba(255,255,255,0.14)"}
              opacity={pctH > 12 ? 0.65 : 0.25}
            />
          );
        })}
      </g>

      {/* Crisp foreground soft-gradient pill bars */}
      {bars.map((pctH, i) => {
        const h = Math.max(3.5, (Math.min(100, Math.max(0, pctH)) / 100) * (H - 5));
        const active = pctH > 12;
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={H - 1 - h}
            width={bw}
            height={h}
            rx={bw / 2}
            fill={active ? `url(#${gradActive})` : `url(#${gradMuted})`}
          />
        );
      })}

      {/* Weighted-average dashed vertical guide */}
      {markerX != null && (
        <line
          x1={markerX}
          y1={1}
          x2={markerX}
          y2={H - 1}
          stroke="rgba(255,255,255,0.36)"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      )}
    </svg>
  );
}

/**
 * Compact 2-column mobile metric cards (Tracked TVL + Weighted APY) matching Portals mobile.
 * Tapping either card opens a blurred-backdrop bottom sheet where the user can inspect the full
 * interactive chart and switch between Tracked TVL and Weighted APY.
 */
export function EarnMobileMetricStrip({
  tvlLabel = "Tracked TVL",
  tvlText,
  tvlSpark,
  tvlPositive = true,
  tvlDescription,
  apyLabel = "Weighted APY",
  apyText,
  apyBarHeights,
  apyMarkerPct = null,
  apyBarColor = UP,
  apyDescription,
  loading,
  tvlChartNode,
  apyChartNode,
}: {
  tvlLabel?: string;
  tvlText: string;
  tvlSpark: number[];
  tvlPositive?: boolean;
  tvlDescription: string;
  apyLabel?: string;
  apyText: string;
  apyBarHeights: number[];
  apyMarkerPct?: number | null;
  apyBarColor?: string;
  apyDescription: string;
  loading: boolean;
  tvlChartNode: ReactNode;
  apyChartNode: ReactNode;
}) {
  const [sheetTab, setSheetTab] = useState<"tvl" | "apy" | null>(null);

  const cardSx = (t: import("@mui/material/styles").Theme) => ({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    width: "100%",
    minWidth: 0,
    p: "12px 13px",
    borderRadius: "18px",
    textAlign: "left" as const,
    backgroundColor: t.palette.mode === "dark" ? "#141414" : t.palette.surfaceBg.softInset,
    border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
    transition: "background-color 140ms ease, border-color 140ms ease",
    "&:active": {
      backgroundColor: t.palette.mode === "dark" ? "#1B1B1B" : t.palette.surfaceBg.pill,
      borderColor: "rgba(255, 255, 255, 0.22)",
    },
  });

  return (
    <>
      <Box
        sx={{
          display: { xs: "grid", sm: "none" },
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: "8px",
          width: "100%",
        }}
      >
        <ButtonBase onClick={() => setSheetTab("tvl")} sx={cardSx} aria-label={`Inspect ${tvlLabel}`}>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200", lineHeight: 1.3 }}>
              {tvlLabel}
            </Typography>
            <Typography
              noWrap
              sx={{
                fontSize: "17px",
                fontWeight: 600,
                color: "common.black",
                lineHeight: 1.25,
                mt: "2px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Shimmer on={loading} width="3.75rem" height="1.2rem">
                {tvlText}
              </Shimmer>
            </Typography>
          </Box>
          <MiniTvlSpark values={tvlSpark} positive={tvlPositive} />
        </ButtonBase>

        <ButtonBase onClick={() => setSheetTab("apy")} sx={cardSx} aria-label={`Inspect ${apyLabel}`}>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200", lineHeight: 1.3 }}>
              {apyLabel}
            </Typography>
            <Typography
              noWrap
              sx={{
                fontSize: "17px",
                fontWeight: 600,
                color: "common.black",
                lineHeight: 1.25,
                mt: "2px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Shimmer on={loading} width="3.5rem" height="1.2rem">
                {apyText}
              </Shimmer>
            </Typography>
          </Box>
          <MiniApyBars heights={apyBarHeights} barColor={apyBarColor} markerPct={apyMarkerPct} />
        </ButtonBase>
      </Box>

      {/* Blurred-backdrop interactive bottom sheet matching Portals mobile */}
      <Dialog
        open={sheetTab !== null}
        onClose={() => setSheetTab(null)}
        TransitionComponent={SlideUpTransition}
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.44)",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
            },
          },
          paper: {
            elevation: 0,
            sx: (t) => ({
              position: "fixed",
              bottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
              left: "10px",
              right: "10px",
              m: 0,
              width: "calc(100% - 20px)",
              maxWidth: "calc(100% - 20px)",
              borderRadius: "24px",
              backgroundColor: t.palette.mode === "dark" ? "#141414" : t.palette.surfaceBg.section,
              backgroundImage: "none",
              border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.11)" : t.palette.border.main1000}`,
              boxShadow: "0 20px 56px rgba(0, 0, 0, 0.72)",
              p: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }),
          },
        }}
      >
        {/* Top compact left-aligned 2-tab switcher (exact Portals mobile sheet layout) */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <ButtonBase
            onClick={() => setSheetTab("tvl")}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              p: "9px 14px",
              borderRadius: "16px",
              textAlign: "left",
              backgroundColor: sheetTab === "tvl" ? "#1B1B1B" : "transparent",
              border: `1px solid ${sheetTab === "tvl" ? "rgba(255, 255, 255, 0.15)" : "transparent"}`,
              transition: "background-color 140ms ease, border-color 140ms ease",
            }}
          >
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: sheetTab === "tvl" ? "grey.200" : "rgba(255,255,255,0.48)", lineHeight: 1.25 }}>
              {tvlLabel}
            </Typography>
            <Typography
              sx={{
                fontSize: "18px",
                fontWeight: 600,
                color: sheetTab === "tvl" ? "#FFFFFF" : "rgba(255,255,255,0.72)",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                mt: "2px",
              }}
            >
              {tvlText}
            </Typography>
          </ButtonBase>

          <ButtonBase
            onClick={() => setSheetTab("apy")}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              p: "9px 14px",
              borderRadius: "16px",
              textAlign: "left",
              backgroundColor: sheetTab === "apy" ? "#1B1B1B" : "transparent",
              border: `1px solid ${sheetTab === "apy" ? "rgba(255, 255, 255, 0.15)" : "transparent"}`,
              transition: "background-color 140ms ease, border-color 140ms ease",
            }}
          >
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: sheetTab === "apy" ? "grey.200" : "rgba(255,255,255,0.48)", lineHeight: 1.25 }}>
              {apyLabel}
            </Typography>
            <Typography
              sx={{
                fontSize: "18px",
                fontWeight: 600,
                color: sheetTab === "apy" ? "#FFFFFF" : "rgba(255,255,255,0.72)",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                mt: "2px",
              }}
            >
              {apyText}
            </Typography>
          </ButtonBase>
        </Box>

        {/* Inner chart card for the selected tab */}
        <Box sx={{ width: "100%", minWidth: 0 }}>
          {sheetTab === "tvl" ? tvlChartNode : apyChartNode}
        </Box>

        {/* Concise explanatory caption */}
        <Typography sx={{ fontSize: "13px", lineHeight: 1.48, color: "rgba(255, 255, 255, 0.62)", px: "2px" }}>
          {sheetTab === "tvl" ? tvlDescription : apyDescription}
        </Typography>
      </Dialog>
    </>
  );
}

/**
 * Horizontal scroll wrapper with subtle edge blur/fade overlays that appear
 * automatically when scrollable tabs extend past the left or right edge.
 */
export function ScrollFadeStrip({
  children,
  fadeBg = "#0F0F0F",
  ariaLabel,
  role,
  sx,
}: {
  children: ReactNode;
  fadeBg?: string;
  ariaLabel?: string;
  role?: string;
  sx?: import("@mui/material/styles").SxProps<import("@mui/material/styles").Theme>;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setEdges({
      left: el.scrollLeft > 4,
      right: maxScroll > 4 && el.scrollLeft < maxScroll - 4,
    });
  }, []);

  useEffect(() => {
    updateEdges();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    window.addEventListener("resize", updateEdges);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateEdges);
    };
  }, [updateEdges]);

  return (
    <Box sx={{ position: "relative", width: "100%", minWidth: 0 }}>
      <Box
        ref={scrollerRef}
        role={role}
        aria-label={ariaLabel}
        onScroll={updateEdges}
        sx={sx}
      >
        {children}
      </Box>

      {/* Left fade/blur edge when scrolled right */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: 0,
          width: "34px",
          pointerEvents: "none",
          opacity: edges.left ? 1 : 0,
          transition: "opacity 160ms ease",
          background: `linear-gradient(to right, ${fadeBg} 12%, rgba(15, 15, 15, 0.72) 52%, transparent 100%)`,
          backdropFilter: "blur(1.5px)",
          WebkitBackdropFilter: "blur(1.5px)",
          maskImage: "linear-gradient(to right, black 35%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to right, black 35%, transparent 100%)",
          zIndex: 2,
        }}
      />

      {/* Right fade/blur edge when more cards lie offscreen */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: 0,
          width: "40px",
          pointerEvents: "none",
          opacity: edges.right ? 1 : 0,
          transition: "opacity 160ms ease",
          background: `linear-gradient(to left, ${fadeBg} 14%, rgba(15, 15, 15, 0.72) 54%, transparent 100%)`,
          backdropFilter: "blur(1.5px)",
          WebkitBackdropFilter: "blur(1.5px)",
          maskImage: "linear-gradient(to left, black 35%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to left, black 35%, transparent 100%)",
          zIndex: 2,
        }}
      />
    </Box>
  );
}

/**
 * Floating bottom mobile search pill (with desktop typewriter effect) + circular Swap button
 * for Earn index pages (Vaults, Pools, Lend & Borrow). Tapping the search pill slides up the
 * global SearchDialog modal.
 */
export function EarnMobileBottomBar({
  // Kept optional so directory call sites stay backwards-compatible.
  value: _value,
  onChange: _onChange,
  placeholder: _placeholder,
}: {
  value?: string;
  onChange?: (next: string) => void;
  placeholder?: string;
} = {}) {
  void _value;
  void _onChange;
  void _placeholder;
  const { activeWallet } = useWallet();
  const [swapOpen, setSwapOpen] = useState(false);
  const swapTokens = useSwapTokens(swapOpen ? (activeWallet?.address ?? null) : null);

  return (
    <>
      <Box
        sx={{
          display: { xs: "flex", sm: "none" },
          position: "fixed",
          left: "12px",
          right: "12px",
          bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
          zIndex: 1100,
          alignItems: "center",
          gap: "10px",
          pointerEvents: "none",
        }}
      >
        {/* Frosted glass clickable Search trigger pill with desktop typewriter effect */}
        <ButtonBase
          onClick={() => window.dispatchEvent(new Event("seidar:open-search"))}
          aria-label="Open search"
          sx={{
            flex: 1,
            minWidth: 0,
            height: "48px",
            px: "16px",
            borderRadius: "9999px",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start",
            gap: "10px",
            backgroundColor: "rgba(20, 20, 20, 0.92)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.62)",
            pointerEvents: "auto",
            transition: "background-color 140ms ease, border-color 140ms ease",
            "&:active": {
              backgroundColor: "rgba(34, 34, 34, 0.96)",
              borderColor: "rgba(255, 255, 255, 0.28)",
            },
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: "20px", color: "rgba(255,255,255,0.68)", flexShrink: 0 }} />
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0, flex: 1, overflow: "hidden" }}>
            <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.52)", flexShrink: 0, lineHeight: "22px" }}>
              Search
            </Typography>
            <Box aria-hidden sx={{ display: "inline-flex", alignItems: "center", minWidth: 0, overflow: "hidden" }}>
              <MobileTypedSearchTopic />
              <Box
                component="span"
                sx={{
                  width: "1.5px",
                  height: "15px",
                  ml: "2px",
                  backgroundColor: "#FFFFFF",
                  flexShrink: 0,
                  "@keyframes seidarMobCaret": {
                    "0%, 49%": { opacity: 1 },
                    "50%, 100%": { opacity: 0 },
                  },
                  animation: "seidarMobCaret 1s steps(1) infinite",
                  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                }}
              />
            </Box>
          </Box>
        </ButtonBase>

        {/* Circular Swap quick-action button */}
        <ButtonBase
          onClick={() => setSwapOpen(true)}
          aria-label="Open Swap"
          sx={{
            width: "48px",
            height: "48px",
            borderRadius: "50%",
            flexShrink: 0,
            display: "grid",
            placeItems: "center",
            backgroundColor: "rgba(20, 20, 20, 0.92)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.62)",
            color: "#FFFFFF",
            pointerEvents: "auto",
            transition: "background-color 140ms ease, border-color 140ms ease",
            "&:active": {
              backgroundColor: "rgba(38, 38, 38, 0.95)",
              borderColor: "rgba(255, 255, 255, 0.28)",
            },
          }}
        >
          <SwapHorizRoundedIcon sx={{ fontSize: "22px" }} />
        </ButtonBase>
      </Box>

      {/* Live Swap Modal */}
      <Dialog
        open={swapOpen}
        onClose={() => setSwapOpen(false)}
        TransitionComponent={SlideUpTransition}
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.66)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
            },
          },
          paper: {
            elevation: 0,
            sx: (t) => ({
              position: "fixed",
              bottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
              left: "10px",
              right: "10px",
              m: 0,
              width: "calc(100% - 20px)",
              maxWidth: "calc(100% - 20px)",
              maxHeight: "88dvh",
              borderRadius: "24px",
              backgroundColor: t.palette.surfaceBg.section,
              backgroundImage: "none",
              border: `1px solid ${t.palette.border.main1000}`,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }),
          },
        }}
      >
        <SwapModalFlow tokens={swapTokens} onClose={() => setSwapOpen(false)} />
      </Dialog>
    </>
  );
}

/**
 * Floating bottom mobile bar for Earn detail pages (Vault, Pool, Lending):
 * circular Search button on the left + two equal-width frosted-glass action pills
 * (e.g. "+ Deposit" and "− Withdraw") that open the live action panel in a blurred modal sheet.
 */
export function EarnDetailMobileBar({
  primaryLabel = "Deposit",
  secondaryLabel = "Withdraw",
  onPrimary,
  onSecondary,
  sheetOpen,
  onCloseSheet,
  children,
}: {
  primaryLabel?: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary: () => void;
  sheetOpen: boolean;
  onCloseSheet: () => void;
  children: ReactNode;
}) {
  const pillSx = {
    flex: 1,
    minWidth: 0,
    height: "48px",
    px: "14px",
    borderRadius: "9999px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    backgroundColor: "rgba(20, 20, 20, 0.92)",
    backdropFilter: "blur(16px)",
    WebkitBackdropFilter: "blur(16px)",
    border: "1px solid rgba(255, 255, 255, 0.14)",
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.62)",
    color: "#FFFFFF",
    fontSize: "15px",
    fontWeight: 600,
    pointerEvents: "auto" as const,
    transition: "background-color 140ms ease, border-color 140ms ease",
    "&:active": {
      backgroundColor: "rgba(38, 38, 38, 0.96)",
      borderColor: "rgba(255, 255, 255, 0.28)",
    },
  };

  return (
    <>
      <Box
        sx={{
          display: { xs: "flex", md: "none" },
          position: "fixed",
          left: "12px",
          right: "12px",
          bottom: "calc(12px + env(safe-area-inset-bottom, 0px))",
          zIndex: 1100,
          alignItems: "center",
          gap: "8px",
          pointerEvents: "none",
        }}
      >
        {/* Circular global Search button */}
        <ButtonBase
          onClick={() => window.dispatchEvent(new Event("seidar:open-search"))}
          aria-label="Open global search"
          sx={{
            width: "48px",
            height: "48px",
            borderRadius: "50%",
            flexShrink: 0,
            display: "grid",
            placeItems: "center",
            backgroundColor: "rgba(20, 20, 20, 0.92)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.62)",
            color: "#FFFFFF",
            pointerEvents: "auto",
            transition: "background-color 140ms ease, border-color 140ms ease",
            "&:active": {
              backgroundColor: "rgba(38, 38, 38, 0.96)",
              borderColor: "rgba(255, 255, 255, 0.28)",
            },
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: "21px" }} />
        </ButtonBase>

        <ButtonBase onClick={onPrimary} sx={pillSx}>
          <AddRoundedIcon sx={{ fontSize: "19px" }} />
          <span>{primaryLabel}</span>
        </ButtonBase>

        <ButtonBase onClick={onSecondary} sx={pillSx}>
          <RemoveRoundedIcon sx={{ fontSize: "19px" }} />
          <span>{secondaryLabel}</span>
        </ButtonBase>
      </Box>

      {/* Blurred-backdrop slide-up mobile Action Sheet */}
      <Dialog
        open={sheetOpen}
        onClose={onCloseSheet}
        TransitionComponent={SlideUpTransition}
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.52)",
              backdropFilter: "blur(14px)",
              WebkitBackdropFilter: "blur(14px)",
            },
          },
          paper: {
            elevation: 0,
            ...({ "data-lenis-prevent": true } as object),
            sx: {
              position: "fixed",
              bottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
              left: "10px",
              right: "10px",
              m: 0,
              width: "calc(100% - 20px)",
              maxWidth: "calc(100% - 20px)",
              maxHeight: "88dvh",
              borderRadius: "24px",
              backgroundColor: "transparent",
              backgroundImage: "none",
              boxShadow: "none",
              overflow: "visible",
            },
          },
        }}
      >
        <Box data-lenis-prevent sx={{ position: "relative", maxHeight: "88dvh", overflowY: "auto", borderRadius: "24px" }}>
          <ButtonBase
            onClick={onCloseSheet}
            aria-label="Close panel"
            sx={{
              position: "absolute",
              top: "14px",
              right: "14px",
              zIndex: 5,
              width: "30px",
              height: "30px",
              borderRadius: "50%",
              display: "grid",
              placeItems: "center",
              backgroundColor: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#FFFFFF",
              "&:active": { backgroundColor: "rgba(255,255,255,0.16)" },
            }}
          >
            <CloseRoundedIcon sx={{ fontSize: "16px" }} />
          </ButtonBase>
          {children}
        </Box>
      </Dialog>
    </>
  );
}
