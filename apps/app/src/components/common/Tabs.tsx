"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { styled, useTheme } from "@mui/material/styles";

export const SEGMENT_VARIANT = "segment";
export const UNDERLINE_VARIANT = "underline";
export const GHOST_VARIANT = "ghost";

export type TabItem = {
  id: string;
  label: string;
  path?: string;
  icon?: string;
  disabled?: boolean;
  padding?: string;
};

export const TabsTrack = styled(Box, {
  shouldForwardProp: (p) => !["color", "fullWidth", "tabVariant"].includes(String(p)),
})<{ color?: string; fullWidth?: boolean; tabVariant?: string }>(({ theme, color, fullWidth, tabVariant }) => {
  const dark = theme.palette.mode === "dark";
  const underline = tabVariant === UNDERLINE_VARIANT;
  const ghost = tabVariant === GHOST_VARIANT;
  return {
    display: "flex",
    alignItems: "center",
    gap: ghost ? 0 : "0.375rem",
    padding: ghost ? 0 : underline ? "0 0.375rem" : "0.375rem",
    backgroundColor: ghost || underline ? "transparent" : color || (dark ? theme.palette.surfaceBg.softInset : theme.palette.border.main600),
    borderTop: "none",
    borderBottom: underline ? `0.0625rem solid ${dark ? theme.palette.overlay.white08 : theme.palette.border.main600}` : "none",
    borderRadius: ghost || underline ? 0 : "12.5rem",
    width: fullWidth ? "100%" : "fit-content",
    boxShadow: "none",
    position: "relative",
  };
});

// The active pill slides between tabs (measured from the active tab's box) instead of jumping.
// Moved with transform (GPU), so it keeps gliding even while the new tab's content is rendering.
const SLIDE = "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1)";
const GHOST_SLIDE = "transform 200ms ease-out, width 200ms ease-out";
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type TabProps = {
  isActiveTab?: boolean;
  padding?: string;
  color?: string;
  minWidth?: string;
  height?: string;
  fullWidth?: boolean;
  tabVariant?: string;
};

export const TabButton = styled(Box, {
  shouldForwardProp: (p) =>
    !["isActiveTab", "padding", "color", "minWidth", "height", "isDarkMode", "fullWidth", "tabVariant", "slid"].includes(String(p)),
})<TabProps & { slid?: boolean }>(({ isActiveTab = false, padding, theme, color, minWidth, height, fullWidth = false, tabVariant, slid = false }) => {
  const dark = theme.palette.mode === "dark";
  const segment = tabVariant === SEGMENT_VARIANT;
  const underline = tabVariant === UNDERLINE_VARIANT;
  const ghost = tabVariant === GHOST_VARIANT;
  // Once the sliding pill is measured it paints the active background; the tab itself stays clear.
  const paint = isActiveTab && !slid;
  if (ghost) {
    return {
      display: "inline-flex",
      justifyContent: "center",
      alignItems: "center",
      padding: padding || "8px 12px",
      height: height || "36px",
      minWidth: minWidth || "auto",
      position: "relative",
      zIndex: 1,
      backgroundColor: paint ? theme.palette.surfaceBg.softInset : "transparent",
      borderRadius: "9999px",
      border: `1px solid ${paint ? (dark ? "rgba(255, 255, 255, 0.10)" : "rgba(0, 0, 0, 0.10)") : "transparent"}`,
      cursor: "pointer",
      whiteSpace: "nowrap",
      userSelect: "none",
      transition: "color 150ms ease",
      color: isActiveTab
        ? theme.palette.common.black
        : dark
          ? "rgba(255, 255, 255, 0.45)"
          : "rgba(0, 0, 0, 0.45)",
      "&:hover": isActiveTab
        ? {}
        : {
            color: dark ? "rgba(255, 255, 255, 0.70)" : "rgba(0, 0, 0, 0.70)",
          },
      ...(fullWidth ? { flex: 1 } : {}),
    };
  }
  return {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: padding || "0rem 0.5rem",
    height: height || "2.187rem",
    minWidth: minWidth || "auto",
    position: "relative",
    zIndex: 1,
    backgroundColor: segment || underline ? "transparent" : paint ? color || theme.palette.sidebar.primary : "transparent",
    borderRadius: underline ? 0 : isActiveTab ? "12.5rem" : "0.5rem",
    border: segment || underline ? "none" : `0.0625rem solid ${paint ? theme.palette.overlay.white40 : "transparent"}`,
    borderBottom: underline && paint ? `0.125rem solid ${color || theme.palette.sidebar.primary}` : undefined,
    cursor: "pointer",
    whiteSpace: "nowrap",
    ...(fullWidth ? { flex: 1 } : {}),
  };
});

const SegmentDot = styled(Box)(({ theme }) => ({
  width: "0.375rem",
  height: "0.375rem",
  borderRadius: "50%",
  flexShrink: 0,
  backgroundColor: theme.palette.primary.main,
}));

type Props = {
  tabs: TabItem[];
  activeTab: string;
  setActiveTab: (id: string) => void;
  isPathProvided?: boolean;
  color?: string;
  minWidth?: string;
  height?: string;
  fullWidth?: boolean;
  variant?: string;
};

function Tabs({
  tabs,
  activeTab,
  setActiveTab,
  isPathProvided = true,
  color,
  minWidth = "auto",
  height = "2.187rem",
  fullWidth = false,
  variant,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const dark = useTheme().palette.mode === "dark";

  // Path-driven tabs follow the URL; the longest matching path wins.
  useEffect(() => {
    if (!isPathProvided) return;
    const match = [...tabs]
      .filter((t) => t.path)
      .sort((a, b) => (b.path?.length || 0) - (a.path?.length || 0))
      .find((t) => t.path && pathname.startsWith(t.path));
    if (match) {
      setActiveTab(match.id);
      return;
    }
    const nested = tabs.some((t) => {
      if (!t.path) return false;
      const rest = pathname.replace(t.path, "");
      return rest.startsWith("/") && rest.length > 1;
    });
    if (!nested && tabs[0]?.path) {
      setActiveTab(tabs[0].id);
      router.replace(tabs[0].path);
    }
  }, [pathname, router, tabs, setActiveTab, isPathProvided]);

  const select = (id: string) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab || tab.disabled) return;
    setActiveTab(id);
    if (tab.path) router.push(tab.path);
  };

  const segment = variant === SEGMENT_VARIANT;
  const underline = variant === UNDERLINE_VARIANT;
  const ghost = variant === GHOST_VARIANT;

  // Sliding pill: measure the active tab; animate only after the first placement (no slide-in on load).
  const track = useRef<HTMLDivElement | null>(null);
  const btns = useRef<Record<string, HTMLDivElement | null>>({});
  const [pill, setPill] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  useIsoLayoutEffect(() => {
    if (segment) return;
    const place = () => {
      const el = btns.current[activeTab];
      if (!el) return setPill(null);
      setPill({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro && track.current) {
      ro.observe(track.current);
      Object.values(btns.current).forEach((b) => b && ro.observe(b));
    }
    return () => ro?.disconnect();
  }, [activeTab, segment, tabs.length]);
  useEffect(() => {
    if (!pill || animate) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [pill, animate]);
  const slid = !segment && !!pill;

  return (
    <Box sx={{ mb: 0 }}>
      <TabsTrack color={color} fullWidth={fullWidth} tabVariant={variant} ref={track}>
        {slid && (
          <Box
            aria-hidden
            sx={(th) =>
              underline
                ? {
                    position: "absolute",
                    left: 0,
                    bottom: "-0.0625rem",
                    transform: `translateX(${pill.left}px)`,
                    willChange: "transform, width",
                    width: pill.width,
                    height: "0.125rem",
                    borderRadius: "999rem",
                    backgroundColor: color || th.palette.sidebar.primary,
                    transition: animate ? SLIDE : "none",
                    pointerEvents: "none",
                    zIndex: 0,
                    "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                  }
                : ghost
                  ? {
                      position: "absolute",
                      left: 0,
                      top: pill.top,
                      transform: `translateX(${pill.left}px)`,
                      willChange: "transform, width",
                      width: pill.width,
                      height: pill.height,
                      borderRadius: "9999px",
                      backgroundColor: th.palette.surfaceBg.softInset,
                      border: `1px solid ${dark ? "rgba(255, 255, 255, 0.10)" : "rgba(0, 0, 0, 0.10)"}`,
                      backdropFilter: "blur(4px)",
                      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.02)",
                      boxSizing: "border-box",
                      transition: animate ? GHOST_SLIDE : "none",
                      pointerEvents: "none",
                      zIndex: 0,
                      "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                    }
                  : {
                      position: "absolute",
                      left: 0,
                      top: pill.top,
                      transform: `translateX(${pill.left}px)`,
                      willChange: "transform, width",
                      width: pill.width,
                      height: pill.height,
                      borderRadius: "12.5rem",
                      backgroundColor: color || th.palette.sidebar.primary,
                      border: `0.0625rem solid ${th.palette.overlay.white40}`,
                      boxSizing: "border-box",
                      transition: animate ? SLIDE : "none",
                      pointerEvents: "none",
                      zIndex: 0,
                      "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                    }
            }
          />
        )}
        {tabs.map((t) => (
          <TabButton
            key={t.id}
            ref={(el: HTMLDivElement | null) => {
              btns.current[t.id] = el;
            }}
            slid={slid}
            color={color}
            isActiveTab={activeTab === t.id}
            padding={t.padding || (ghost ? "8px 12px" : "0rem 0.500rem")}
            minWidth={minWidth}
            height={ghost && height === "2.187rem" ? "36px" : height}
            fullWidth={fullWidth}
            tabVariant={variant}
            onClick={() => select(t.id)}
            sx={{
              cursor: t.disabled ? "default" : "pointer",
              pointerEvents: t.disabled ? "none" : "auto",
              opacity: t.disabled ? 0.5 : 1,
              gap: segment ? "0.625rem" : t.icon ? "0.5rem" : 0,
            }}
          >
            {t.icon && (
              <Box
                component="img"
                src={t.icon}
                alt=""
                aria-hidden
                sx={{
                  width: "1.25rem",
                  height: "1.25rem",
                  filter:
                    activeTab === t.id
                      ? "brightness(0) invert(1)"
                      : dark
                        ? "brightness(0) saturate(100%) invert(70%)"
                        : "brightness(0) saturate(100%) invert(35%)",
                }}
              />
            )}
            {segment && activeTab === t.id && <SegmentDot />}
            <Typography
              variant="body1"
              sx={
                ghost
                  ? {
                      fontSize: "15px",
                      lineHeight: "20px",
                      fontWeight: 500,
                      letterSpacing: "0.011em",
                      color: "inherit",
                      transition: "color 150ms ease",
                    }
                  : {
                      transition: "color 240ms ease",
                      color:
                        activeTab === t.id
                          ? segment
                            ? "primary.main"
                            : "sidebar.white"
                          : dark
                            ? "grey.200"
                            : "sidebar.black100",
                    }
              }
            >
              {t.label}
            </Typography>
          </TabButton>
        ))}
      </TabsTrack>
    </Box>
  );
}

export default memo(Tabs);
