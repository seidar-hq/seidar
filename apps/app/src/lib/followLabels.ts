"use client";

// Custom local nicknames for followed wallets, stored per-browser in localStorage so users can
// label any followed Stellar address without requiring an extra wallet signature.

import { useSyncExternalStore } from "react";

const KEY = "seidar:followLabels:v1";
const EVENT = "seidar:follow-labels";
const MAX_LEN = 32;

type Store = Record<string, string>;
const EMPTY: Store = {};

let cache: Store | null = null;

function read(): Store {
  if (cache) return cache;
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    cache = raw && typeof raw === "object" ? (raw as Store) : {};
  } catch {
    cache = {};
  }
  return cache;
}

function write(next: Store) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* quota or private mode */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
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

export function setFollowLabel(address: string, rawLabel: string) {
  const clean = rawLabel.trim().slice(0, MAX_LEN);
  const next = { ...read() };
  if (clean) next[address] = clean;
  else delete next[address];
  write(next);
}

export function useFollowLabels(): Store {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function useFollowLabel(address: string | null | undefined): string | null {
  const all = useFollowLabels();
  if (!address) return null;
  return all[address] ?? null;
}
