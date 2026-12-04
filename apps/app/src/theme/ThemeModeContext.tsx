"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { PaletteMode } from "@mui/material/styles";

export type ThemePreference = "light" | "dark" | "auto";

const THEME_PREF_KEY = "seidar:theme:pref";

type ThemeModeValue = {
  mode: PaletteMode;
  preference: ThemePreference;
  setPreference: (pref: ThemePreference) => void;
  isDarkMode: boolean;
  isLightMode: boolean;
};

const DEFAULT_VALUE: ThemeModeValue = {
  mode: "dark",
  preference: "dark",
  setPreference: () => {},
  isDarkMode: true,
  isLightMode: false,
};

const ThemeModeContext = createContext<ThemeModeValue>(DEFAULT_VALUE);

export function ThemeModeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPrefState] = useState<ThemePreference>("dark");
  const [systemDark, setSystemDark] = useState(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_PREF_KEY);
      if (saved === "light" || saved === "dark" || saved === "auto") {
        setPrefState(saved);
      }
    } catch {
      /* ignore storage restrictions */
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const setPreference = useCallback((pref: ThemePreference) => {
    setPrefState(pref);
    try {
      localStorage.setItem(THEME_PREF_KEY, pref);
    } catch {
      /* ignore storage restrictions */
    }
  }, []);

  const mode: PaletteMode = preference === "auto" ? (systemDark ? "dark" : "light") : preference;

  const value = useMemo<ThemeModeValue>(
    () => ({
      mode,
      preference,
      setPreference,
      isDarkMode: mode === "dark",
      isLightMode: mode === "light",
    }),
    [mode, preference, setPreference],
  );

  return <ThemeModeContext.Provider value={value}>{children}</ThemeModeContext.Provider>;
}

export const useThemeMode = () => useContext(ThemeModeContext);
