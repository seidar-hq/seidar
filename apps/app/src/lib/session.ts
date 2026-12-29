"use client";

// Wallet session for the dashboard and for saving things to Seidar (profile, watchlist): the wallet
// signs a one-time challenge (SEP-53 message, no transaction, no fee) and the API returns a 7-day
// token, kept here per address. Reads that are public need no session.

import { apiFetch } from "@/lib/api";
import { kitSignMessage, type WalletKind } from "@/lib/wallets";

const KEY = (address: string) => `seidar:session:${address}`;

/** JSON from the API whatever the status (409 "taken", 401 "sign-in required" carry a message). */
async function call<T>(path: string, init?: RequestInit): Promise<(T & { error?: string }) | null> {
  try {
    const r = await apiFetch(path, { cache: "no-store", ...init });
    return (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  } catch {
    return null;
  }
}

const SKEW_MS = 5 * 60_000;

type Stored = { token: string; expiresAt: number };

export function sessionToken(address: string | null | undefined): string | null {
  if (!address) return null;
  try {
    const s = JSON.parse(localStorage.getItem(KEY(address)) ?? "null") as Stored | null;
    return s && s.token && s.expiresAt - SKEW_MS > Date.now() ? s.token : null;
  } catch {
    return null;
  }
}

export function clearSession(address: string) {
  try {
    localStorage.removeItem(KEY(address));
  } catch {
    /* nothing kept */
  }
}

const inflight = new Map<string, Promise<string>>();

/** A live token for `address`, asking the wallet to sign in when there isn't one. */
export function ensureSession(address: string, walletId: WalletKind, opts?: { force?: boolean }): Promise<string> {
  const have = sessionToken(address);
  if (have) return Promise.resolve(have);
  if (!opts?.force) {
    const running = inflight.get(address);
    if (running) return running;
  }
  const p = (async () => {
    const ch = await call<{ ok?: boolean; message?: string }>(`/api/auth/challenge?address=${address}`);
    if (!ch?.ok || !ch.message) throw new Error(ch?.error === "db-unavailable" ? "Saving is unavailable right now. Try again shortly." : "Couldn't start sign-in.");
    const signature = await kitSignMessage(walletId, ch.message, address);
    const v = await call<{ ok?: boolean; token?: string; expiresAt?: number }>(`/api/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address, message: ch.message, signature }),
    });
    if (!v?.ok || !v.token) throw new Error(v?.error === "bad signature" ? "The wallet's signature didn't check out." : (v?.error ?? "Sign-in failed."));
    try {
      localStorage.setItem(KEY(address), JSON.stringify({ token: v.token, expiresAt: v.expiresAt ?? Date.now() + 7 * 86_400_000 }));
    } catch {
      /* this visit only */
    }
    return v.token;
  })().finally(() => {
    if (inflight.get(address) === p) inflight.delete(address);
  });
  inflight.set(address, p);
  return p;
}

/** Public JSON read (no session). */
export const publicJson = call;

/** Authorised JSON request; a 401 drops the stored token so the next save signs in again. */
export async function authJson<T>(address: string, walletId: WalletKind, path: string, init: RequestInit): Promise<T & { error?: string }> {
  const token = await ensureSession(address, walletId);
  const res = await call<T>(path, { ...init, headers: { ...(init.headers ?? {}), "content-type": "application/json", authorization: `Bearer ${token}` } });
  if (!res) throw new Error("Couldn't reach Seidar. Try again.");
  if (res.error === "sign-in required") {
    clearSession(address);
    throw new Error("Your session ended. Save again to sign in.");
  }
  return res;
}
