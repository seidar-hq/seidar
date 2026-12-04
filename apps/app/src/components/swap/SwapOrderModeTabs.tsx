"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import Popover from "@mui/material/Popover";
import Typography from "@mui/material/Typography";
import { styled, useTheme } from "@mui/material/styles";
import CallSplitRoundedIcon from "@mui/icons-material/CallSplitRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthWestRoundedIcon from "@mui/icons-material/SouthWestRounded";
import VerticalAlignBottomRoundedIcon from "@mui/icons-material/VerticalAlignBottomRounded";
import VerticalAlignTopRoundedIcon from "@mui/icons-material/VerticalAlignTopRounded";
import { MODAL } from "@/components/common/GlassDialog";
import { TabsTrack, UNDERLINE_VARIANT } from "@/components/common/Tabs";
import type { LimitStrategy } from "@/components/automations/plans";

export type SwapOrderMode = "market" | "limit" | "dca";

type LimitStrategyMeta = {
  id: LimitStrategy;
  group: "SELL" | "BUY" | "COMBOS";
  label: string;
  shortLabel: string;
  accent: "green" | "red";
};

export const LIMIT_STRATEGY_META: Record<LimitStrategy, LimitStrategyMeta> = {
  take_profit: { id: "take_profit", group: "SELL", label: "Take Profit", shortLabel: "Take Profit", accent: "green" },
  stop_loss: { id: "stop_loss", group: "SELL", label: "Stop Loss", shortLabel: "Stop Loss", accent: "red" },
  buy_dip: { id: "buy_dip", group: "BUY", label: "Buy the Dip", shortLabel: "Buy Dip", accent: "green" },
  buy_pump: { id: "buy_pump", group: "BUY", label: "Buy the Pump", shortLabel: "Buy Pump", accent: "green" },
  oco: { id: "oco", group: "COMBOS", label: "One Cancels Other", shortLabel: "OCO", accent: "green" },
  limit_buy_oco: { id: "limit_buy_oco", group: "COMBOS", label: "Limit Buy → OCO", shortLabel: "Buy → OCO", accent: "green" },
};

const GROUPS: { title: "SELL" | "BUY" | "COMBOS"; items: LimitStrategy[] }[] = [
  { title: "SELL", items: ["take_profit", "stop_loss"] },
  { title: "BUY", items: ["buy_dip", "buy_pump"] },
  { title: "COMBOS", items: ["oco", "limit_buy_oco"] },
];

const SLIDE = "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1)";
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const TabBtn = styled(Box)({
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  padding: "0 0.5rem",
  height: "2.187rem",
  position: "relative",
  zIndex: 1,
  cursor: "pointer",
  whiteSpace: "nowrap",
  minWidth: 0,
  userSelect: "none",
});

function strategyIcon(id: LimitStrategy, color: string) {
  const sx = { fontSize: "1.0625rem", color, flexShrink: 0 };
  switch (id) {
    case "take_profit":
      return <NorthEastRoundedIcon sx={sx} />;
    case "stop_loss":
      return <SouthWestRoundedIcon sx={sx} />;
    case "buy_dip":
      return <VerticalAlignBottomRoundedIcon sx={sx} />;
    case "buy_pump":
      return <VerticalAlignTopRoundedIcon sx={sx} />;
    case "oco":
    case "limit_buy_oco":
      return <CallSplitRoundedIcon sx={{ ...sx, transform: "rotate(180deg)" }} />;
  }
}

function SwapOrderModeTabs({
  orderMode,
  onOrderModeChange,
  limitStrategy,
  onLimitStrategyChange,
}: {
  orderMode: SwapOrderMode;
  onOrderModeChange: (mode: SwapOrderMode) => void;
  limitStrategy: LimitStrategy;
  onLimitStrategyChange: (strategy: LimitStrategy) => void;
}) {
  const dark = useTheme().palette.mode === "dark";
  const track = useRef<HTMLDivElement | null>(null);
  const btns = useRef<Record<string, HTMLDivElement | null>>({});
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);

  const meta = LIMIT_STRATEGY_META[limitStrategy];
  const open = Boolean(anchor);

  useIsoLayoutEffect(() => {
    const place = () => {
      const el = btns.current[orderMode];
      if (!el) return setPill(null);
      setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro && track.current) {
      ro.observe(track.current);
      Object.values(btns.current).forEach((b) => b && ro.observe(b));
    }
    return () => ro?.disconnect();
  }, [orderMode, limitStrategy]);

  useEffect(() => {
    if (!pill || animate) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [pill, animate]);

  const handleLimitClick = (e: React.MouseEvent<HTMLElement>) => {
    if (orderMode !== "limit") {
      onOrderModeChange("limit");
      return;
    }
    setAnchor((cur) => (cur ? null : e.currentTarget));
  };

  return (
    <Box sx={{ mb: 0 }}>
      <TabsTrack fullWidth tabVariant={UNDERLINE_VARIANT} ref={track}>
        {pill && (
          <Box
            aria-hidden
            sx={(th) => ({
              position: "absolute",
              left: 0,
              bottom: "-0.0625rem",
              transform: `translateX(${pill.left}px)`,
              willChange: "transform, width",
              width: pill.width,
              height: "0.125rem",
              borderRadius: "999rem",
              backgroundColor: th.palette.sidebar.primary,
              transition: animate ? SLIDE : "none",
              pointerEvents: "none",
              zIndex: 0,
              "@media (prefers-reduced-motion: reduce)": { transition: "none" },
            })}
          />
        )}

        <TabBtn
          ref={(el: HTMLDivElement | null) => {
            btns.current.market = el;
          }}
          sx={{ flex: "0.9 1 auto" }}
          onClick={() => {
            setAnchor(null);
            onOrderModeChange("market");
          }}
        >
          <Typography
            variant="body1"
            sx={{
              transition: "color 240ms ease",
              color: orderMode === "market" ? "common.black" : dark ? "grey.200" : "sidebar.black100",
            }}
          >
            Market
          </Typography>
        </TabBtn>

        <TabBtn
          ref={(el: HTMLDivElement | null) => {
            btns.current.limit = el;
          }}
          role="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={handleLimitClick}
          sx={{ flex: "1.4 1 auto", gap: "0.25rem", px: "0.375rem" }}
        >
          <Typography
            variant="body1"
            noWrap
            sx={{
              transition: "color 240ms ease",
              color: orderMode === "limit" ? "common.black" : dark ? "grey.200" : "sidebar.black100",
            }}
          >
            {orderMode === "limit" ? `Limit - ${meta.shortLabel}` : "Limit"}
          </Typography>
          <KeyboardArrowDownRoundedIcon
            sx={{
              fontSize: "1.0625rem",
              flexShrink: 0,
              color: orderMode === "limit" ? "common.black" : dark ? "grey.200" : "sidebar.black100",
              transform: open ? "rotate(180deg)" : "rotate(0deg)",
              transition: "transform 200ms ease, color 240ms ease",
            }}
          />
        </TabBtn>

        <TabBtn
          ref={(el: HTMLDivElement | null) => {
            btns.current.dca = el;
          }}
          sx={{ flex: "0.85 1 auto" }}
          onClick={() => {
            setAnchor(null);
            onOrderModeChange("dca");
          }}
        >
          <Typography
            variant="body1"
            sx={{
              transition: "color 240ms ease",
              color: orderMode === "dca" ? "common.black" : dark ? "grey.200" : "sidebar.black100",
            }}
          >
            DCA
          </Typography>
        </TabBtn>
      </TabsTrack>

      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        transformOrigin={{ vertical: "top", horizontal: "center" }}
        slotProps={{
          paper: {
            sx: (t) => ({
              mt: "0.5rem",
              minWidth: "15.5rem",
              p: "0.5rem",
              borderRadius: "1rem",
              backgroundColor: dark ? MODAL.bg : t.palette.background.paper,
              backgroundImage: "none",
              border: `0.0625rem solid ${dark ? MODAL.border : t.palette.border.main600}`,
              boxShadow: `0 0.75rem 2.25rem ${t.palette.shadow.heavy}`,
            }),
          },
        }}
      >
        {GROUPS.map((group, gi) => (
          <Box key={group.title}>
            {gi > 0 && <Divider sx={{ my: "0.375rem", borderColor: dark ? MODAL.border : "border.main600" }} />}
            <Typography
              sx={{
                px: "0.625rem",
                pt: gi === 0 ? "0.25rem" : "0.125rem",
                pb: "0.25rem",
                fontSize: "0.6875rem",
                fontWeight: 600,
                letterSpacing: "0.06em",
                color: "grey.200",
              }}
            >
              {group.title}
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.125rem" }}>
              {group.items.map((id) => {
                const item = LIMIT_STRATEGY_META[id];
                const selected = id === limitStrategy;
                const activeColor = item.accent === "red" ? "#F87171" : "#8CE63C";
                const textColor = selected ? activeColor : dark ? "#EDEDED" : "#111827";
                const iconColor = selected ? activeColor : "#8A8A8A";
                return (
                  <ButtonBase
                    key={id}
                    onClick={() => {
                      onLimitStrategyChange(id);
                      onOrderModeChange("limit");
                      setAnchor(null);
                    }}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.625rem",
                      width: "100%",
                      px: "0.625rem",
                      py: "0.5625rem",
                      borderRadius: "0.625rem",
                      textAlign: "left",
                      backgroundColor: selected ? (dark ? MODAL.inset : "rgba(0, 0, 0, 0.05)") : "transparent",
                      "&:hover": {
                        backgroundColor: selected
                          ? dark
                            ? MODAL.insetHover
                            : "rgba(0, 0, 0, 0.08)"
                          : dark
                            ? "rgba(255, 255, 255, 0.04)"
                            : "rgba(0, 0, 0, 0.04)",
                      },
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
                      {strategyIcon(id, iconColor)}
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: selected ? 600 : 500, color: textColor }}>
                        {item.label}
                      </Typography>
                    </Box>
                    {selected && <CheckRoundedIcon sx={{ fontSize: "1rem", color: "#8A8A8A", flexShrink: 0 }} />}
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>
        ))}
      </Popover>
    </Box>
  );
}

export default memo(SwapOrderModeTabs);
