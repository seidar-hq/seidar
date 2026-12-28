"use client";

// Profile per wallet: a unique username and a picture, saved in Seidar's database (profiles.ts on
// the API). Anyone can read a profile; saving needs the wallet's sign-in (lib/session.ts). A copy
// is kept in this browser so names and pictures show instantly, refreshed from the API.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { authJson, publicJson } from "@/lib/session";
import { cleanProfileUsername } from "@/lib/walletName";
import type { WalletKind } from "@/lib/wallets";

const KEY = "seidar:profiles";
const EVENT = "seidar:profiles";

export type Profile = { name?: string; avatar?: string };
type Store = Record<string, Profile>;

let cache: Store | null = null;
function read(): Store {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    cache = v && typeof v === "object" ? (v as Store) : {};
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
    /* full or blocked: kept for this visit only */
  }
  window.dispatchEvent(new Event(EVENT));
}
function put(address: string, p: Profile) {
  const next: Profile = {};
  if (p.name) next.name = p.name;
  if (p.avatar) next.avatar = p.avatar;
  write({ ...read(), [address]: next });
}
function subscribe(cb: () => void) {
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
const EMPTY: Store = {};

// Usernames: the API's rules (profiles.ts), checked here first for instant feedback.
export const NAME_MIN = 3;
export const NAME_MAX = 20;
export function nameProblem(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.length < NAME_MIN || s.length > NAME_MAX) return `Use ${NAME_MIN}–${NAME_MAX} characters`;
  if (!/^[A-Za-z0-9_.]+$/.test(s)) return "Letters, numbers, underscores and dots only";
  if (/^[._]|[._]$/.test(s) || /[._]{2}/.test(s)) return "Dots and underscores can't start, end or repeat";
  return null;
}

/** Refresh from the API at most once a minute per address. */
const fetchedAt = new Map<string, number>();
async function refresh(address: string) {
  const last = fetchedAt.get(address) ?? 0;
  if (Date.now() - last < 60_000) return;
  fetchedAt.set(address, Date.now());
  const r = await publicJson<{ ok?: boolean; profiles?: Record<string, { username: string | null; avatar: string | null }> }>(`/api/profiles?addresses=${address}`);
  if (!r?.ok || !r.profiles) return fetchedAt.delete(address);
  const p = r.profiles[address];
  put(address, { name: cleanProfileUsername(address, p?.username) ?? undefined, avatar: p?.avatar ?? undefined });
}

/** Is `name` free for `address`? (its own current name counts as free) */
export async function checkUsername(name: string, address: string): Promise<{ available: boolean; reason?: string } | null> {
  const r = await publicJson<{ ok?: boolean; available?: boolean; reason?: string }>(
    `/api/profile/available?username=${encodeURIComponent(name.trim())}&address=${address}`,
  );
  return r?.ok ? { available: !!r.available, reason: r.reason } : null;
}

export function useProfile(address: string | null) {
  const store = useSyncExternalStore(subscribe, read, () => EMPTY);
  const stored = (address && store[address]) || {};
  const cleanName = address ? cleanProfileUsername(address, stored.name) ?? undefined : undefined;
  const profile: Profile = address ? { name: cleanName, avatar: stored.avatar } : {};
  useEffect(() => {
    if (address) void refresh(address);
  }, [address]);
  /** Saves to Seidar (signing in with the wallet first when needed). Throws with a readable reason. */
  const save = useCallback(
    async (p: Profile, walletId: WalletKind) => {
      if (!address) return;
      const r = await authJson<{ ok?: boolean; profile?: { username: string | null; avatar: string | null } }>(address, walletId, `/api/profile?address=${address}`, {
        method: "PUT",
        body: JSON.stringify({ username: p.name?.trim() ?? "", avatar: p.avatar ?? "" }),
      });
      if (!r.ok || !r.profile) throw new Error(r.error === "db-unavailable" ? "Saving is unavailable right now. Try again shortly." : (r.error ?? "Couldn't save your profile."));
      put(address, { name: r.profile.username ?? undefined, avatar: r.profile.avatar ?? undefined });
    },
    [address],
  );
  return { profile, save };
}

/** Reads an image file and returns it as a small square JPEG data URL (centre-cropped). */
export function imageToAvatar(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Choose an image file"));
    if (file.size > 10 * 1024 * 1024) return reject(new Error("Image must be under 10 MB"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Couldn't read the image"));
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read the image"));
    };
    img.src = url;
  });
}
