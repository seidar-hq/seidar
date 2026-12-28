"use client";

import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Dialog from "@mui/material/Dialog";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import Shimmer from "@/components/common/Shimmer";
import { SwapModalFlow } from "@/components/swap/SwapWidget";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import { useWallet } from "@/wallet/WalletContext";

const UP = "#37AE7F";
const DOWN = "#E85B5B";

/** Mini SVG sparkline for the compact mobile Tracked TVL card. */
function MiniTvlSpark({ values, positive }: { values: number[]; positive: boolean }) {
  const color = positive ? UP : DOWN;
  const pts = values.length >= 2 ? values : [1, 1];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(max - min, Math.abs(max) * 0.02, 1e-6);
  const W = 58;
  const H = 28;
  const padY = 4;
  const coords = pts.map((v, i) => ({
    x: (i / (pts.length - 1)) * (W - 6) + 1,
    y: padY + (1 - (v - min) / span) * (H - padY * 2),
  }));
  const d = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  const area = `${d} L${last.x.toFixed(1)},${H} L${coords[0].x.toFixed(1)},${H} Z`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0, overflow: "visible" }}>
      <defs>
        <linearGradient id={`mini-tvl-${positive ? "up" : "dn"}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#mini-tvl-${positive ? "up" : "dn"})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.6" fill={color} />
    </svg>
  );
}

/** Mini SVG histogram bars for the compact mobile Weighted APY card. */
function MiniApyBars({ heights, barColor = UP }: { heights: number[]; barColor?: string }) {
  const bars = heights.length >= 4 ? heights.slice(0, 10) : [18, 42, 74, 52, 32, 20, 14, 10];
  const W = 54;
  const H = 28;
  const gap = 2.5;
  const bw = (W - gap * (bars.length - 1)) / bars.length;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ flexShrink: 0 }}>
      <line x1="0" y1={H - 1} x2={W} y2={H - 1} stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
      {bars.map((pctH, i) => {
        const h = Math.max(3, (Math.min(100, Math.max(0, pctH)) / 100) * (H - 4));
        const active = pctH > 12;
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={H - 1 - h}
            width={bw}
            height={h}
            rx={bw / 2}
            fill={active ? barColor : "rgba(255,255,255,0.16)"}
            opacity={active ? 0.88 : 0.45}
          />
        );
      })}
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
          <MiniApyBars heights={apyBarHeights} barColor={apyBarColor} />
        </ButtonBase>
      </Box>

      {/* Blurred-backdrop interactive bottom sheet matching Portals mobile */}
      <Dialog
        open={sheetTab !== null}
        onClose={() => setSheetTab(null)}
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.56)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
            },
          },
          paper: {
            elevation: 0,
            sx: (t) => ({
              position: "fixed",
              bottom: "12px",
              left: "12px",
              right: "12px",
              m: 0,
              width: "calc(100% - 24px)",
              maxWidth: "calc(100% - 24px)",
              borderRadius: "24px",
              backgroundColor: t.palette.mode === "dark" ? "#111111" : t.palette.surfaceBg.section,
              backgroundImage: "none",
              border: `1px solid ${t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.12)" : t.palette.border.main1000}`,
              boxShadow: "0 20px 56px rgba(0, 0, 0, 0.72)",
              p: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }),
          },
        }}
      >
        {/* Top 2-tab switcher inside sheet */}
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
          <ButtonBase
            onClick={() => setSheetTab("tvl")}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              p: "10px 12px",
              borderRadius: "14px",
              textAlign: "left",
              backgroundColor: sheetTab === "tvl" ? "#1B1B1B" : "transparent",
              border: `1px solid ${sheetTab === "tvl" ? "rgba(255, 255, 255, 0.14)" : "transparent"}`,
              transition: "background-color 140ms ease, border-color 140ms ease",
            }}
          >
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: sheetTab === "tvl" ? "grey.200" : "rgba(255,255,255,0.45)" }}>
              {tvlLabel}
            </Typography>
            <Typography
              sx={{
                fontSize: "18px",
                fontWeight: 600,
                color: sheetTab === "tvl" ? "#FFFFFF" : "rgba(255,255,255,0.58)",
                fontVariantNumeric: "tabular-nums",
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
              p: "10px 12px",
              borderRadius: "14px",
              textAlign: "left",
              backgroundColor: sheetTab === "apy" ? "#1B1B1B" : "transparent",
              border: `1px solid ${sheetTab === "apy" ? "rgba(255, 255, 255, 0.14)" : "transparent"}`,
              transition: "background-color 140ms ease, border-color 140ms ease",
            }}
          >
            <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: sheetTab === "apy" ? "grey.200" : "rgba(255,255,255,0.45)" }}>
              {apyLabel}
            </Typography>
            <Typography
              sx={{
                fontSize: "18px",
                fontWeight: 600,
                color: sheetTab === "apy" ? "#FFFFFF" : "rgba(255,255,255,0.58)",
                fontVariantNumeric: "tabular-nums",
                mt: "2px",
              }}
            >
              {apyText}
            </Typography>
          </ButtonBase>
        </Box>

        {/* Full interactive chart for the selected tab */}
        <Box sx={{ width: "100%", minWidth: 0 }}>
          {sheetTab === "tvl" ? tvlChartNode : apyChartNode}
        </Box>

        {/* Concise explanatory caption */}
        <Typography sx={{ fontSize: "12.5px", lineHeight: 1.5, color: "rgba(255, 255, 255, 0.54)", px: "4px" }}>
          {sheetTab === "tvl" ? tvlDescription : apyDescription}
        </Typography>
      </Dialog>
    </>
  );
}

/**
 * Floating bottom mobile search bar + circular Swap action button for Earn index pages
 * (Vaults, Pools, Lend & Borrow), matching the Portals mobile bottom bar.
 */
export function EarnMobileBottomBar({
  value,
  onChange,
  placeholder = "Search",
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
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
        {/* Frosted glass search pill */}
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            height: "48px",
            px: "16px",
            borderRadius: "9999px",
            display: "flex",
            alignItems: "center",
            gap: "10px",
            backgroundColor: "rgba(20, 20, 20, 0.92)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.62)",
            pointerEvents: "auto",
            transition: "border-color 140ms ease",
            "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.30)" },
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: "20px", color: "rgba(255,255,255,0.68)", flexShrink: 0 }} />
          <InputBase
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            fullWidth
            inputProps={{ "aria-label": placeholder }}
            sx={{
              fontSize: "15px",
              fontWeight: 500,
              color: "#FFFFFF",
              "& input": {
                p: 0,
                "&::placeholder": { color: "rgba(255,255,255,0.48)", opacity: 1 },
              },
            }}
          />
          {value && (
            <ButtonBase
              onClick={() => onChange("")}
              aria-label="Clear search"
              sx={{
                width: "24px",
                height: "24px",
                borderRadius: "50%",
                color: "rgba(255,255,255,0.65)",
                "&:hover": { color: "#FFFFFF" },
              }}
            >
              <CloseRoundedIcon sx={{ fontSize: "16px" }} />
            </ButtonBase>
          )}
        </Box>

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
        fullWidth
        maxWidth="xs"
        slotProps={{
          backdrop: {
            sx: {
              backgroundColor: "rgba(0, 0, 0, 0.66)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
            },
          },
          paper: {
            elevation: 0,
            sx: (t) => ({
              m: "12px",
              width: "calc(100% - 24px)",
              maxWidth: "26rem",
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
