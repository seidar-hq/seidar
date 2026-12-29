"use client";

// Profile sections (the Jupiter-style row under the profile): Overview, Positions, PnL, Activity,
// Watchlist and More, with a sliding underline. Overview, Positions and Watchlist are live;
// the others show what each will hold until they're built.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";

export type ProfileTab = "overview" | "positions" | "activity" | "watchlist";

/** Every section but Overview is this tall: the height of the Positions card when it's empty. */
export const PANEL_HEIGHT = "35.5rem";

const MAIN: { id: ProfileTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "positions", label: "Positions" },
  { id: "activity", label: "Activity" },
  { id: "watchlist", label: "Watchlist" },
];

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function ProfileTabs({ tab, onTab, publicView }: { tab: ProfileTab; onTab: (t: ProfileTab) => void; /** Someone else's profile: no watchlist (private) or owner-only sections. */ publicView?: boolean }) {
  const row = useRef<HTMLDivElement | null>(null);
  const refs = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  const tabs = publicView ? MAIN.filter((t) => t.id !== "watchlist") : MAIN;
  const key = tab;

  useIso(() => {
    const place = () => {
      const el = refs.current[key];
      if (!el) return setBar(null);
      // The underline spans the label's text, centred under it.
      setBar({ left: el.offsetLeft + 4, width: el.offsetWidth - 8 });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro && row.current) ro.observe(row.current);
    return () => ro?.disconnect();
  }, [key]);
  useEffect(() => {
    if (!bar || animate) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [bar, animate]);

  const tabSx = (on: boolean) =>
    ({
      position: "relative",
      px: "0.25rem",
      height: { xs: "44px", sm: "3rem" },
      fontSize: { xs: "15px", sm: "1.0625rem" },
      fontWeight: 600,
      whiteSpace: "nowrap",
      color: on ? "common.black" : "grey.200",
      transition: "color 200ms ease",
      "&:hover": { color: "common.black" },
    }) as const;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
      <Box ref={row} sx={{ position: "relative", display: "flex", alignItems: "center", gap: { xs: "20px", sm: "1.75rem" }, flex: 1, minWidth: 0, overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
        {tabs.map((t) => (
          <ButtonBase
            key={t.id}
            ref={(el: HTMLButtonElement | null) => {
              refs.current[t.id] = el;
            }}
            onClick={() => onTab(t.id)}
            aria-selected={tab === t.id}
            role="tab"
            sx={tabSx(tab === t.id)}
          >
            {t.label}
          </ButtonBase>
        ))}
        {bar && (
          <Box
            aria-hidden
            sx={{
              position: "absolute",
              bottom: 0,
              left: 0,
              height: "0.1875rem",
              width: bar.width,
              transform: `translateX(${bar.left}px)`,
              borderRadius: "999rem",
              backgroundColor: "primary.main",
              transition: animate ? "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
              willChange: "transform, width",
            }}
          />
        )}
      </Box>
    </Box>
  );
}
