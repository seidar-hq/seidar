"use client";

// Token watchlist: Starred tokens plus named groups of related tokens ("Stablecoins", "RWA"…),
// saved to Seidar for the connected wallet (the API's token_watchlist + watchlist_groups; signing in
// once with a message) and kept in this browser so they show at once and work for watch-only
// wallets. Shared live between every component that shows a star or a group.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { authJson, sessionToken, publicJson } from "@/lib/session";
import { useWallet } from "@/wallet/WalletContext";

// The unscoped keys are retained for a guest session only. Once a wallet is active, its local
// cache is address-scoped so a new wallet can never inherit the previous wallet's list.
const KEY = "seidar:watchlist:tokens";
const GROUPS_KEY = "seidar:watchlist:groups";
const EVENT = "seidar:watchlist";

/** Limits match the API (profiles.ts): Starred + 9 groups, 15-character names, 200 tokens a list. */
export const GROUP_MAX = 9;
export const GROUP_NAME_MAX = 15;
const LIST_MAX = 200;

/** The always-present first list. */
export const STARRED = "starred";

/** Three default watchlisted tokens seeded for every newly connected wallet. */
export const DEFAULT_WATCHLIST_TOKENS = [
  "XLM",
  "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
] as const;

export type WatchGroup = { id: string; name: string; tokens: string[] };

const XLM_SAC = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

/** Normalize legacy/SAC native XLM watchlist IDs to canonical "XLM". */
const normalizeWatchId = (id: string) =>
  id === XLM_SAC || id.toUpperCase() === `XLM:${XLM_SAC}` || id.toUpperCase() === "XLM" ? "XLM" : id;

const normalizeIdList = (ids: string[]) => [...new Set(ids.map(normalizeWatchId))];

/** A token's watchlist id: XLM for native (even when carrying XLM's SAC), CODE:ISSUER for classic, contract for Soroban-only. */
export const tokenWatchId = (t: { code: string; issuer?: string | null; contract?: string | null }) => {
  if (t.contract === XLM_SAC || (!t.issuer && t.code.toUpperCase() === "XLM")) return "XLM";
  if (t.issuer) return `${t.code}:${t.issuer}`;
  if (t.contract) return t.contract;
  return t.code;
};

type Store = { stars: string[]; groups: WatchGroup[] };

const storageKeys = (scope: string) =>
  scope === "guest" ? [KEY, GROUPS_KEY] : [`${KEY}:${scope}`, `${GROUPS_KEY}:${scope}`];
const markerKeys = (scope: string) => [`${KEY}:seeded:${scope}`, `${KEY}:edited:${scope}`];

const cache = new Map<string, Store>();
function readJson<T>(key: string, ok: (v: unknown) => v is T, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return ok(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isGroups = (v: unknown): v is WatchGroup[] =>
  Array.isArray(v) && v.every((g) => g && typeof g === "object" && typeof g.id === "string" && typeof g.name === "string" && isStrings(g.tokens));

function read(scope: string): Store {
  const hit = cache.get(scope);
  if (hit) return hit;
  if (typeof window === "undefined") return EMPTY;
  const [starsKey, groupsKey] = storageKeys(scope);
  let stars = normalizeIdList(readJson(starsKey, isStrings, []));
  const groups = readJson(groupsKey, isGroups, []).map((g) => ({ ...g, tokens: normalizeIdList(g.tokens) }));
  if (scope !== "guest") {
    const [seededKey] = markerKeys(scope);
    try {
      const seeded = localStorage.getItem(seededKey) === "1";
      if (!seeded && stars.length === 0) {
        stars = [...DEFAULT_WATCHLIST_TOKENS];
        localStorage.setItem(starsKey, JSON.stringify(stars));
        localStorage.setItem(seededKey, "1");
      } else if (!seeded && stars.length > 0) {
        localStorage.setItem(seededKey, "1");
      }
    } catch {
      if (stars.length === 0) stars = [...DEFAULT_WATCHLIST_TOKENS];
    }
  }
  const value = { stars, groups };
  cache.set(scope, value);
  return value;
}
function write(scope: string, next: Store, markEdited = false) {
  cache.set(scope, next);
  const [starsKey, groupsKey] = storageKeys(scope);
  try {
    localStorage.setItem(starsKey, JSON.stringify(next.stars));
    localStorage.setItem(groupsKey, JSON.stringify(next.groups));
    if (markEdited && scope !== "guest") {
      const [seededKey, editedKey] = markerKeys(scope);
      localStorage.setItem(seededKey, "1");
      localStorage.setItem(editedKey, "1");
    }
  } catch {
    /* kept for this visit only */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: scope }));
}
function subscribe(scope: string, cb: () => void) {
  const [starsKey, groupsKey] = storageKeys(scope);
  const onChange = (e: Event) => {
    if ((e as CustomEvent<string>).detail === scope) cb();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === starsKey || e.key === groupsKey) {
      cache.delete(scope);
      cb();
    }
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}
const EMPTY: Store = { stars: [], groups: [] };

/** A list's tokens from the live store, not a render's copy: several quick edits in a row must all land. */
function current(scope: string, list: string) {
  const s = read(scope);
  return list === STARRED ? s.stars : (s.groups.find((g) => g.id === list)?.tokens ?? []);
}

const newId = () => Math.random().toString(36).slice(2, 10);

/** Pull the saved lists once per wallet per visit (needs a live session; never prompts). */
const pulled = new Set<string>();
async function pull(address: string) {
  const token = sessionToken(address);
  if (!token || pulled.has(address)) return;
  pulled.add(address);
  const r = await publicJson<{ ok?: boolean; tokens?: string[]; groups?: WatchGroup[]; initialized?: boolean }>(`/api/watchlist?address=${address}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r?.ok || !Array.isArray(r.tokens)) return pulled.delete(address);
  const local = read(address);
  const remote = isGroups(r.groups) ? r.groups : [];
  const serverInit = r.initialized ?? (r.tokens.length > 0 || remote.length > 0);
  const [seededKey, editedKey] = markerKeys(address);
  let locallyEdited = false;
  try {
    locallyEdited = localStorage.getItem(editedKey) === "1";
  } catch {
    locallyEdited = false;
  }
  if (serverInit && !locallyEdited) {
    try {
      localStorage.setItem(seededKey, "1");
    } catch {
      /* ignore storage failure */
    }
    write(address, { stars: r.tokens.slice(0, LIST_MAX), groups: remote.slice(0, GROUP_MAX) });
    return;
  }
  if (!serverInit && !locallyEdited) {
    write(address, local);
    return;
  }
  // Merge only this wallet's local edits with its server copy. Guest or other-wallet lists stay
  // in their own storage namespace and are never copied into the connected wallet.
  const stars = [...r.tokens, ...local.stars.filter((x) => !r.tokens!.includes(x))].slice(0, LIST_MAX);
  const groups = [
    ...remote.map((g) => {
      const mine = local.groups.find((x) => x.id === g.id);
      return mine ? { ...g, tokens: [...g.tokens, ...mine.tokens.filter((t) => !g.tokens.includes(t))].slice(0, LIST_MAX) } : g;
    }),
    ...local.groups.filter((g) => !remote.some((x) => x.id === g.id)),
  ].slice(0, GROUP_MAX);
  write(address, { stars, groups });
}

/** Save after a change, coalescing quick successive edits into one request. */
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function scheduleSave(address: string | null, walletId: string | null, value: Store) {
  // Watch-only wallets can't sign in: they keep their lists in this browser.
  if (!address || !walletId || walletId === "watch") return;
  const old = saveTimers.get(address);
  if (old) clearTimeout(old);
  saveTimers.set(address, setTimeout(() => {
    saveTimers.delete(address);
    void authJson(address, walletId as Parameters<typeof authJson>[1], `/api/watchlist?address=${address}`, {
      method: "PUT",
      body: JSON.stringify({ tokens: value.stars, groups: value.groups }),
    })
      .then(() => pulled.add(address))
      .catch(() => {
        /* kept in this browser; the next change retries */
      });
  }, 600));
}

export function useTokenWatchlist() {
  const { activeWallet, signedIn } = useWallet();
  const address = activeWallet?.address ?? null;
  const walletId = activeWallet?.walletId ?? null;
  const scope = address ?? "guest";
  const store = useSyncExternalStore((cb) => subscribe(scope, cb), () => read(scope), () => EMPTY);
  useEffect(() => {
    if (address && signedIn) void pull(address);
  }, [address, signedIn]);

  const commit = useCallback(
    (next: Store) => {
      write(scope, next, true);
      scheduleSave(address, walletId, next);
    },
    [address, walletId, scope],
  );

  const has = useCallback((id: string) => store.stars.includes(id), [store]);
  const toggle = useCallback(
    (id: string) => {
      const cur = read(scope);
      commit({ ...cur, stars: cur.stars.includes(id) ? cur.stars.filter((x) => x !== id) : [id, ...cur.stars].slice(0, LIST_MAX) });
    },
    [commit, scope],
  );

  /** Tokens of a list (Starred or a group), in order. */
  const listOf = useCallback((list: string) => (list === STARRED ? store.stars : (store.groups.find((g) => g.id === list)?.tokens ?? [])), [store]);

  const setList = useCallback(
    (list: string, tokens: string[]) => {
      const cur = read(scope);
      const clean = [...new Set(tokens)].slice(0, LIST_MAX);
      commit(list === STARRED ? { ...cur, stars: clean } : { ...cur, groups: cur.groups.map((g) => (g.id === list ? { ...g, tokens: clean } : g)) });
    },
    [commit, scope],
  );
  const add = useCallback((list: string, id: string) => setList(list, [id, ...current(scope, list).filter((x) => x !== id)]), [scope, setList]);
  const remove = useCallback((list: string, id: string) => setList(list, current(scope, list).filter((x) => x !== id)), [scope, setList]);
  const clear = useCallback((list: string) => setList(list, []), [setList]);

  /** A new group's id, or null at the limit / with an empty name. */
  const createGroup = useCallback(
    (name: string, tokens?: string[]): string | null => {
      const cur = read(scope);
      const n = name.trim().slice(0, GROUP_NAME_MAX);
      if (!n || cur.groups.length >= GROUP_MAX) return null;
      const id = newId();
      const clean = tokens?.length ? [...new Set(tokens)].slice(0, LIST_MAX) : [];
      commit({ ...cur, groups: [...cur.groups, { id, name: n, tokens: clean }] });
      return id;
    },
    [commit, scope],
  );
  const renameGroup = useCallback(
    (id: string, name: string) => {
      const cur = read(scope);
      const n = name.trim().slice(0, GROUP_NAME_MAX);
      if (!n) return;
      commit({ ...cur, groups: cur.groups.map((g) => (g.id === id ? { ...g, name: n } : g)) });
    },
    [commit, scope],
  );
  const deleteGroup = useCallback(
    (id: string) => {
      const cur = read(scope);
      commit({ ...cur, groups: cur.groups.filter((g) => g.id !== id) });
    },
    [commit, scope],
  );
  /** Move a group one place left or right. */
  const moveGroup = useCallback(
    (id: string, dir: -1 | 1) => {
      const cur = read(scope);
      const i = cur.groups.findIndex((g) => g.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= cur.groups.length) return;
      const groups = [...cur.groups];
      [groups[i], groups[j]] = [groups[j], groups[i]];
      commit({ ...cur, groups });
    },
    [commit, scope],
  );

  return { ids: store.stars, has, toggle, groups: store.groups, listOf, add, remove, clear, createGroup, renameGroup, deleteGroup, moveGroup };
}
