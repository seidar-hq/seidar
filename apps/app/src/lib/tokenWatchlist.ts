"use client";

// Token watchlist: starred tokens, saved to Seidar for the connected wallet (the API's
// token_watchlist; signing in once with a message) and kept in this browser so stars show at once
// and work for watch-only wallets. Shared live between every component that shows a star.
// Tokens only for now (wallets, pools and vaults may follow).

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { authJson, sessionToken, publicJson } from "@/lib/session";
import { useWallet } from "@/wallet/WalletContext";

const KEY = "seidar:watchlist:tokens";
const EVENT = "seidar:watchlist";

/** A token's watchlist id: its contract for Soroban-only tokens, else CODE:ISSUER (XLM for native). */
export const tokenWatchId = (t: { code: string; issuer?: string | null; contract?: string | null }) =>
  t.contract && !t.issuer ? t.contract : t.issuer ? `${t.code}:${t.issuer}` : t.code === "XLM" ? "XLM" : t.code;

let cache: string[] | null = null;
function read(): string[] {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    cache = Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    cache = [];
  }
  return cache;
}
function write(ids: string[]) {
  cache = ids;
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* kept for this visit only */
  }
  window.dispatchEvent(new Event(EVENT));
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
const EMPTY: string[] = [];

/** Pull the saved list once per wallet per visit (needs a live session; never prompts). */
const pulled = new Set<string>();
async function pull(address: string) {
  const token = sessionToken(address);
  if (!token || pulled.has(address)) return;
  pulled.add(address);
  const r = await publicJson<{ ok?: boolean; tokens?: string[] }>(`/api/watchlist?address=${address}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r?.ok || !Array.isArray(r.tokens)) return pulled.delete(address);
  const local = read();
  // Union: stars made on this device before signing in aren't lost.
  write([...r.tokens, ...local.filter((x) => !r.tokens!.includes(x))].slice(0, 200));
}

export function useTokenWatchlist() {
  const ids = useSyncExternalStore(subscribe, read, () => EMPTY);
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;
  const walletId = activeWallet?.walletId ?? null;
  useEffect(() => {
    if (address) void pull(address);
  }, [address]);
  const has = useCallback((id: string) => ids.includes(id), [ids]);
  const toggle = useCallback(
    (id: string) => {
      const cur = read();
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 200);
      write(next);
      // Save for the wallet (first save asks it to sign in); watch-only wallets keep it locally.
      if (address && walletId && walletId !== "watch") {
        void authJson(address, walletId, `/api/watchlist?address=${address}`, { method: "PUT", body: JSON.stringify({ tokens: next }) })
          .then(() => pulled.add(address))
          .catch(() => {
            /* kept in this browser; the next star retries */
          });
      }
    },
    [address, walletId],
  );
  return { ids, has, toggle };
}
