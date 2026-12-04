"use client";

import { useCallback, useSyncExternalStore } from "react";

export type DisplayCurrency = "USD" | "EUR" | "GBP" | "NGN" | "CAD" | "JPY";
export type AppLanguage = "en-US" | "en-GB";
export type NumberFormatMode = "auto" | "compact" | "standard";

export type AppPreferences = {
  currency: DisplayCurrency;
  language: AppLanguage;
  numberFormat: NumberFormatMode;
};

const KEY = "seidar:prefs";
const EVENT = "seidar:prefs";

const DEFAULTS: AppPreferences = {
  currency: "USD",
  language: "en-US",
  numberFormat: "auto",
};

const CURRENCIES = new Set<DisplayCurrency>(["USD", "EUR", "GBP", "NGN", "CAD", "JPY"]);
const LANGUAGES = new Set<AppLanguage>(["en-US", "en-GB"]);
const NUM_FORMATS = new Set<NumberFormatMode>(["auto", "compact", "standard"]);

let cached: AppPreferences | null = null;

function read(): AppPreferences {
  if (cached) return cached;
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    cached = {
      currency: CURRENCIES.has(raw?.currency) ? raw.currency : DEFAULTS.currency,
      language: LANGUAGES.has(raw?.language) ? raw.language : DEFAULTS.language,
      numberFormat: NUM_FORMATS.has(raw?.numberFormat) ? raw.numberFormat : DEFAULTS.numberFormat,
    };
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

function write(next: AppPreferences) {
  cached = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cached = null;
      cb();
    }
  };
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAppPreferences() {
  const prefs = useSyncExternalStore(subscribe, read, () => DEFAULTS);

  const setPref = useCallback(<K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => {
    const cur = read();
    if (cur[key] === value) return;
    write({ ...cur, [key]: value });
  }, []);

  return { prefs, setPref };
}
