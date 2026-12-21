// Token icons, one resolver for every logo in the app (ported from real_seidar's lib/tokens.ts):
//   1. bundled PNGs for the main tokens (same-origin, paint on the first render);
//   2. the API's per-contract DEX registry (/tokens/icons) when the contract is known;
//   3. the Soroswap token list by code;
//   4. the exact classic asset's published image (CODE:ISSUER via the API /token/logo);
//   5. the registry by code (only codes that map to a single contract);
//   6. a letter badge.
// IPFS links go through the API /icon?cid= proxy (gateway failover lives server-side).
// The list and the registry are cached in memory + localStorage for 12h.

import { apiBase, apiFetch } from "./api";

export type TokenMeta = { code: string; icon: string | null; name: string | null };

const LIST_URL = "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json";
const LIST_KEY = "seidar.tokenlist.v2";
const DEX_KEY = "seidar.dexicons";
const EXTRA_KEY = "seidar.extraicons";
const TTL_MS = 12 * 60 * 60 * 1000;

/** Pinned local icons (always available, same-origin). */
const PINNED: Record<string, TokenMeta> = {
  XLM: { code: "XLM", icon: "/tokens/xlm.png", name: "Stellar Lumens" },
  AQUA: { code: "AQUA", icon: "/tokens/aqua.png", name: "AQUA" },
  // The list's EURC icon is an IPFS CID that no gateway reliably serves.
  EURC: { code: "EURC", icon: "/tokens/eurc.png", name: "Euro Coin" },
  // FxDAO (EURX/GBPX) and Orbit (oUSD) icons live on gateways that 404 from most clients.
  EURX: { code: "EURX", icon: "/tokens/eurx.png", name: "Decentralized EUR Coin" },
  GBPX: { code: "GBPX", icon: "/tokens/gbpx.png", name: "Decentralized GBP Coin" },
  OUSD: { code: "OUSD", icon: "/tokens/ousd.png", name: "Orbit USD" },
  // Common tokens, shipped as 96px copies (USDC's IPFS icon took ~7s through the gateway proxy).
  USDC: { code: "USDC", icon: "/tokens/usdc.png", name: "USD Coin" },
  USTRY: { code: "USTRY", icon: "/tokens/ustry.png", name: "Etherfuse USTRY" },
  CETES: { code: "CETES", icon: "/tokens/cetes.png", name: "Etherfuse CETES" },
  USDT0: { code: "USDT0", icon: "/tokens/usdt0.png", name: "USDT0" },
  PYUSD: { code: "PYUSD", icon: "/tokens/pyusd.png", name: "PayPal USD" },
  USDGLO: { code: "USDGLO", icon: "/tokens/usdglo.png", name: "Glo Dollar" },
  // BLND's list icon is a dead IPFS pin.
  BLND: { code: "BLND", icon: "/tokens/blnd.png", name: "Blend" },
  // Franklin Templeton publishes no token image: its portrait mark (cropped from the official
  // Franklin Templeton logo), as Stellar wallets show for BENJI.
  BENJI: { code: "BENJI", icon: "/tokens/benji.png", name: "Franklin OnChain U.S. Government Money Fund" },
  SOLVBTC: { code: "SOLVBTC", icon: "/tokens/solvbtc.png", name: "SolvBTC" },
  XSOLVBTC: { code: "XSOLVBTC", icon: "/tokens/xsolvbtc.png", name: "xSolvBTC" },
  USPC: { code: "USPC", icon: "/tokens/uspc.svg", name: "USPC" },
};

export function pinnedTokenMeta(code: string): TokenMeta | null {
  return PINNED[code.toUpperCase()] ?? null;
}

const failedUrls = new Set<string>();
export function markIconFailed(url: string): void {
  if (url) failedUrls.add(url);
}
export function isIconFailed(url: string): boolean {
  return failedUrls.has(url);
}

function readLocal<T>(key: string): { at: number; value: T } | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; value: T };
    return typeof parsed?.at === "number" ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ at: Date.now(), value }));
  } catch {}
}

// ---- Soroswap curated list (by contract, CODE:ISSUER and code) ----

type ListData = {
  byCode: Record<string, TokenMeta>;
  byContract: Record<string, string>;
  byIssuer: Record<string, string>;
};

let list: { at: number; value: ListData } | null = null;
let listInflight: Promise<ListData> | null = null;

async function fetchList(): Promise<ListData> {
  const res = await fetch(LIST_URL, { cache: "no-store" });
  if (!res.ok) throw new Error(`token list http ${res.status}`);
  const body = (await res.json()) as {
    assets?: { code?: string; contract?: string; issuer?: string; icon?: string; name?: string }[];
  } | unknown[];
  const assets = (Array.isArray(body) ? body : (body as { assets?: unknown[] }).assets ?? []) as {
    code?: string;
    contract?: string;
    issuer?: string;
    icon?: string;
    name?: string;
  }[];
  const byCode: Record<string, TokenMeta> = {};
  const byContract: Record<string, string> = {};
  const byIssuer: Record<string, string> = {};
  for (const a of assets) {
    if (!a || typeof a.code !== "string") continue;
    const code = a.code.toUpperCase();
    const icon = a.icon || null;
    if (!byCode[code]) byCode[code] = { code, icon, name: a.name ?? null };
    if (icon) {
      if (a.contract && !byContract[a.contract]) byContract[a.contract] = icon;
      if (a.issuer && !byIssuer[`${code}:${a.issuer}`]) byIssuer[`${code}:${a.issuer}`] = icon;
    }
  }
  return { byCode, byContract, byIssuer };
}

function hydrateList(): boolean {
  if (list || typeof window === "undefined") return false;
  const cached = readLocal<ListData>(LIST_KEY);
  if (cached?.value?.byCode) {
    list = cached;
    return true;
  }
  return false;
}

async function ensureList(): Promise<ListData | null> {
  hydrateList();
  if (list && Date.now() - list.at < TTL_MS) return list.value;
  try {
    listInflight ??= fetchList().finally(() => {
      listInflight = null;
    });
    const fresh = await listInflight;
    const grew = !list || Object.keys(fresh.byContract).length !== Object.keys(list.value.byContract).length;
    list = { at: Date.now(), value: fresh };
    writeLocal(LIST_KEY, fresh);
    if (grew && typeof window !== "undefined") window.dispatchEvent(new Event(ICONS_EVENT));
  } catch {
    /* offline list: fall through to whatever is cached */
  }
  return list?.value ?? null;
}

// ---- DEX registry (API /tokens/icons), by contract ----

type DexIcons = { byContract: Record<string, string>; byCode: Record<string, string> };
let dex: DexIcons | null = null;
let dexAt = 0;
let dexInflight: Promise<DexIcons> | null = null;
export const ICONS_EVENT = "seidar:dex-icons";

function hydrateDex(): boolean {
  if (dex || typeof window === "undefined") return false;
  const cached = readLocal<DexIcons>(DEX_KEY);
  if (cached?.value) {
    dex = cached.value;
    // A stale copy still serves immediately; it refreshes when older than 90s.
    dexAt = cached.at;
    return true;
  }
  return false;
}

export function loadDexIcons(): Promise<DexIcons> {
  hydrateDex();
  if (dex && Date.now() - dexAt < 90_000) return Promise.resolve(dex);
  dexInflight ??= apiFetch("/api/tokens/icons", { cache: "no-store" })
    .then((r) => r.json())
    .then((d: { byContract?: Record<string, string>; byCode?: Record<string, string>; pending?: number }) => {
      const next = { byContract: d?.byContract ?? {}, byCode: d?.byCode ?? {} };
      const grew = !dex || Object.keys(next.byContract).length > Object.keys(dex.byContract).length;
      dex = next;
      // Still filling server-side: look again in a minute.
      dexAt = (d?.pending ?? 0) > 0 ? Date.now() - 60_000 : Date.now();
      writeLocal(DEX_KEY, next);
      if (grew && typeof window !== "undefined") window.dispatchEvent(new Event(ICONS_EVENT));
      return next;
    })
    .catch(() => dex ?? { byContract: {}, byCode: {} })
    .finally(() => {
      dexInflight = null;
    });
  return dexInflight;
}

function dexIcon(code: string, contract?: string | null): string | null {
  if (!dex) return null;
  if (contract) return dex.byContract[contract] ?? null;
  return dex.byCode[code.toUpperCase()] ?? null;
}

// ---- icons published by protocols (market & swap catalogues), by contract / CODE:ISSUER / code ----

const extraIcons: Record<string, string> = {};
let extraHydrated = false;
let extraSaveTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateExtra(): boolean {
  if (extraHydrated || typeof window === "undefined") return false;
  extraHydrated = true;
  const cached = readLocal<Record<string, string>>(EXTRA_KEY);
  if (!cached || Date.now() - cached.at >= TTL_MS || !cached.value) return false;
  let grew = false;
  for (const [k, u] of Object.entries(cached.value)) {
    if (typeof u === "string" && u && !extraIcons[k]) {
      extraIcons[k] = u;
      grew = true;
    }
  }
  return grew;
}

function scheduleSaveExtra() {
  if (typeof window === "undefined") return;
  if (extraSaveTimer) clearTimeout(extraSaveTimer);
  extraSaveTimer = setTimeout(() => {
    extraSaveTimer = null;
    writeLocal(EXTRA_KEY, extraIcons);
  }, 400);
}

/** Register icons a protocol or market catalogue publishes; open logos re-resolve when new ones land. */
export function registerIcons(entries: Record<string, string | null | undefined>): void {
  let grew = false;
  for (const [k, u] of Object.entries(entries)) {
    if (u && !extraIcons[k]) {
      extraIcons[k] = u;
      grew = true;
    }
  }
  if (grew) {
    scheduleSaveExtra();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ICONS_EVENT));
  }
}

/** Hydrate cached icon registries post-hydration and warm network caches in the background. */
export function warmTokenIcons(): void {
  if (typeof window === "undefined") return;
  const h1 = hydrateExtra();
  const h2 = hydrateList();
  const h3 = hydrateDex();
  if (h1 || h2 || h3) window.dispatchEvent(new Event(ICONS_EVENT));
  void ensureList();
  void loadDexIcons();
}

// ---- resolution ----

/** IPFS links resolve through the API's gateway proxy; plain HTTPS links pass through. */
export function iconUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/ipfs\/([^/?#]+)/) ?? url.match(/^ipfs:\/\/([^/?#]+)/);
  return m ? `${apiBase()}/icon?cid=${m[1]}` : url;
}

export type TokenRef = { code: string; issuer?: string | null; contract?: string | null };

const isNative = (t: TokenRef) => t.code.toUpperCase() === "XLM" && !t.issuer;

/** All icon URLs already known in RAM for `t`, ordered from fastest/most-exact to fallback. */
export function instantIcons(t: TokenRef): string[] {
  const code = t.code.toUpperCase();
  const out: string[] = [];
  const push = (u: string | null | undefined) => {
    const v = iconUrl(u);
    if (v && !failedUrls.has(v) && !out.includes(v)) out.push(v);
  };
  if (isNative(t)) {
    push(PINNED.XLM.icon);
    return out;
  }
  push(pinnedTokenMeta(code)?.icon);
  if (t.contract) push(extraIcons[t.contract]);
  if (t.issuer) push(extraIcons[`${code}:${t.issuer}`]);
  push(dexIcon(code, t.contract));
  if (t.contract) push(list?.value.byContract[t.contract]);
  if (t.issuer) push(list?.value.byIssuer[`${code}:${t.issuer}`]);
  if (!t.issuer) push(extraIcons[code]);
  push(list?.value.byCode[code]?.icon);
  if (t.issuer) push(extraIcons[code]);
  return out;
}

/** Best icon URL known without any network round trip, or null. */
export function instantIcon(t: TokenRef): string | null {
  return instantIcons(t)[0] ?? null;
}

/** Ordered candidate URLs for a token; the UI walks them on error, then shows a letter badge. */
export async function resolveIcon(t: TokenRef): Promise<string[]> {
  const code = t.code.toUpperCase();
  const out: string[] = [];
  const push = (u: string | null | undefined) => {
    const v = iconUrl(u);
    if (v && !failedUrls.has(v) && !out.includes(v)) out.push(v);
  };
  for (const u of instantIcons(t)) push(u);
  if (!list || Date.now() - list.at >= TTL_MS) {
    const l = await ensureList();
    if (l) {
      if (t.contract) push(l.byContract[t.contract]);
      if (t.issuer) push(l.byIssuer[`${code}:${t.issuer}`]);
      push(l.byCode[code]?.icon);
    }
  }
  if (t.issuer) push(`${apiBase()}/token/logo?asset=${encodeURIComponent(`${t.code}:${t.issuer}`)}`);
  // Warm DEX icons in the background when candidates already exist; only block if nothing matched yet.
  if (!dex) {
    if (out.length) void loadDexIcons();
    else {
      await loadDexIcons();
      push(dexIcon(code, t.contract));
      if (!t.contract) push(dexIcon(code, null));
    }
  }
  return out;
}

/** Deterministic hue for letter badges. */
export function fallbackHue(code: string): number {
  let h = 0;
  for (const c of code.toUpperCase()) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
