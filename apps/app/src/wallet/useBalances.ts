"use client";

import { useEffect, useMemo, useState } from "react";
import { apiJson } from "@/lib/api";
import { DEMO, demo } from "@/portfolio/demo";

export type TokenBalance = {
  code: string;
  issuer: string | null;
  amount: number;
  price: number | null;
  usd: number;
  listed: boolean;
  /** XLM only: what can be spent after Stellar's minimum reserve (absent from older API builds). */
  spendable?: number;
  /** The wallets holding it (set on the merged list only). */
  holders?: string[];
};

export type WalletBalances = { tokens: TokenBalance[]; usd: number; loading: boolean; error: boolean };

type RawBalance = { code: string; issuer: string | null; balance: number | string; listed?: boolean; spendable?: number };

// One shared cache so the header, dashboard and settings never fetch the same wallet twice.
const TTL = 60_000;
/** pending: the balances as they were when a transaction landed; shown as updating until they change. */
const cache = new Map<string, { at: number; data: WalletBalances; pending?: string }>();
const tokenSig = (d: WalletBalances) => JSON.stringify(d.tokens.map((t) => [t.code, t.issuer, t.amount]));
const inflight = new Map<string, Promise<WalletBalances>>();
const listeners = new Set<() => void>();

const EMPTY: WalletBalances = { tokens: [], usd: 0, loading: true, error: false };

/* A load that fails with nothing good to show is retried soon (2 s, 4 s, 8 s… up to 30 s) rather
   than at the next 60 s refresh, and for the first few tries the figures keep their loading
   shimmer: a failed read must never show as an empty wallet worth 0.00. */
const RETRY_MS = [2_000, 4_000, 8_000, 15_000, 30_000];
const SILENT_FAILS = 4;
const fails = new Map<string, number>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleRetry(address: string, n: number) {
  if (retryTimers.has(address)) return;
  const wait = RETRY_MS[Math.min(n, RETRY_MS.length) - 1];
  retryTimers.set(
    address,
    setTimeout(() => {
      retryTimers.delete(address);
      if (listeners.size) void load(address, true);
    }, wait),
  );
}

async function fetchWallet(address: string): Promise<WalletBalances> {
  const b = await apiJson<{ ok?: boolean; balances?: RawBalance[] }>(`/api/balances?address=${address}`);
  if (!b?.ok || !Array.isArray(b.balances)) return { tokens: [], usd: 0, loading: false, error: true };
  const rows = b.balances.map((r) => ({ ...r, amount: Number(r.balance) || 0 }));
  const codes = [...new Set(rows.filter((r) => r.listed !== false).map((r) => r.code))];
  const p = codes.length
    ? await apiJson<{ ok?: boolean; prices?: Record<string, number | null> }>(`/api/prices?codes=${encodeURIComponent(codes.join(","))}`)
    : null;
  // Holdings without their prices would add up to a wrong total: retried like a failed read.
  const unpriced = codes.length > 0 && !p?.prices;
  // The price feed misses some listed assets (e.g. BLND): use the last Horizon market price instead.
  const fallback: Record<string, number> = {};
  if (p?.prices) {
    await Promise.all(
      rows
        .filter((r) => r.listed !== false && r.issuer && p.prices?.[r.code] == null)
        .slice(0, 10)
        .map(async (r) => {
          const c = await apiJson<{ ok?: boolean; points?: { px: number }[] }>(
            `/api/prices/chart?asset=${encodeURIComponent(`${r.code}:${r.issuer}`)}&range=1d`,
          );
          const last = c?.ok ? c.points?.[c.points.length - 1]?.px : undefined;
          if (last) fallback[`${r.code}:${r.issuer}`] = last;
        }),
    );
  }
  const tokens: TokenBalance[] = rows
    .map((r) => {
      const listed = r.listed !== false;
      const price = listed ? (p?.prices?.[r.code] ?? fallback[`${r.code}:${r.issuer}`] ?? null) : null;
      return { code: r.code, issuer: r.issuer, amount: r.amount, price, usd: price ? price * r.amount : 0, listed, ...(r.spendable != null ? { spendable: Number(r.spendable) } : {}) };
    })
    .sort((a, b) => b.usd - a.usd || b.amount - a.amount);
  return { tokens, usd: tokens.reduce((s, t) => s + t.usd, 0), loading: false, error: unpriced };
}

function load(address: string, force = false): Promise<WalletBalances> {
  const hit = cache.get(address);
  if (!force && hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.data);
  const pending = inflight.get(address);
  if (pending) return pending;
  const job = fetchWallet(address)
    .then((data) => {
      // A failed refresh (indexers lag right after a transaction) keeps the last good balances.
      const prev = cache.get(address);
      if (data.error && hit && !hit.data.error) {
        cache.set(address, { ...hit, at: Date.now(), pending: prev?.pending });
        return hit.data;
      }
      if (data.error) {
        // Nothing good to fall back on: keep loading for a few quick retries, then show what we have.
        const n = (fails.get(address) ?? 0) + 1;
        fails.set(address, n);
        scheduleRetry(address, n);
        const shown = { ...data, loading: n < SILENT_FAILS };
        cache.set(address, { at: Date.now(), data: shown, pending: prev?.pending });
        return shown;
      }
      fails.delete(address);
      const pending = prev?.pending != null && tokenSig(data) === prev.pending ? prev.pending : undefined;
      cache.set(address, { at: Date.now(), data, pending });
      return data;
    })
    .finally(() => {
      inflight.delete(address);
      listeners.forEach((l) => l());
    });
  inflight.set(address, job);
  return job;
}

/** Drop cached balances (after a transaction) and refetch for anyone listening. */
export function refreshBalances(addresses?: string[], opts: { pending?: boolean } = {}) {
  for (const a of addresses ?? [...cache.keys()]) {
    const hit = cache.get(a);
    if (opts.pending && hit && hit.pending == null) cache.set(a, { ...hit, pending: tokenSig(hit.data) });
    void load(a, true);
  }
  if (opts.pending) listeners.forEach((l) => l());
}

/** Stop showing "updating" for these wallets' balances. */
export function settleBalances(addresses: string[]) {
  for (const a of addresses) {
    const hit = cache.get(a);
    if (hit?.pending != null) cache.set(a, { ...hit, pending: undefined });
  }
  listeners.forEach((l) => l());
}

/** Balances for each address, keyed by address, plus the combined USD total. */
export function useBalances(addresses: string[]) {
  const [, bump] = useState(0);
  const key = addresses.join(",");

  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    for (const a of addresses) void load(a);
    const t = setInterval(() => addresses.forEach((a) => void load(a)), TTL);
    return () => {
      listeners.delete(l);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const byAddress: Record<string, WalletBalances> = {};
  for (const a of addresses) byAddress[a] = cache.get(a)?.data ?? EMPTY;
  const list = Object.values(byAddress);
  const totalUsd = list.reduce((s, w) => s + w.usd, 0);
  const loading = list.some((w) => w.loading);
  const refreshing = addresses.some((a) => cache.get(a)?.pending != null);

  // Same token held in several wallets is merged into one row.
  const merged = useMemo(() => {
    const m = new Map<string, TokenBalance>();
    for (const [address, w] of Object.entries(byAddress))
      for (const t of w.tokens) {
        const k = `${t.code}:${t.issuer ?? "native"}`;
        const prev = m.get(k);
        m.set(
          k,
          prev
            ? { ...prev, amount: prev.amount + t.amount, usd: prev.usd + t.usd, holders: [...(prev.holders ?? []), address] }
            : { ...t, holders: [address] },
        );
      }
    return [...m.values()].sort((a, b) => b.usd - a.usd || b.amount - a.amount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, totalUsd, loading]);

  if (DEMO && addresses.length) {
    // Dev-only demo portfolio (portfolio/demo.ts): every holding sits in the first wallet.
    const fake: Record<string, WalletBalances> = {};
    for (const a of addresses) fake[a] = { tokens: a === addresses[0] ? demo.DEMO_TOKENS : [], usd: 0, loading: false, error: false };
    const usd = demo.DEMO_TOKENS.reduce((s, t) => s + t.usd, 0);
    fake[addresses[0]].usd = usd;
    return { byAddress: fake, totalUsd: usd, loading: false, refreshing: false, tokens: demo.DEMO_TOKENS.map((t) => ({ ...t, holders: [addresses[0]] })) };
  }
  return { byAddress, totalUsd, loading, refreshing, tokens: merged };
}
