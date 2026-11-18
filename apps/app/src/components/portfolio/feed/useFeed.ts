"use client";

// The Portfolio feed's data: what happened on Stellar DeFi, and how much it matters.
//
// Sources (all live): swaps on the busiest Aquarius pools, 24h price moves on listed tokens, and
// Lumen Loop news. From the swaps it also derives "whale" trades (big for *that* pool) and busy
// pools (several different traders in one pool within minutes).
//
// Ranking ("Top"): an item's score = significance x freshness.
//   significance: how big it is against its own market (a swap vs the pool's median trade, a price
//     move vs a normal day, weighted by market cap), plus a bump when it touches what you watch;
//   freshness: exponential decay (trades fade in about an hour, news and price moves over hours).
// "Latest" is plain time order; "Watching" keeps only items about your starred tokens or watched
// wallets. Noise is dropped before ranking: dust swaps and self-sized churn never surface as whales.

import { useEffect, useMemo, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";

export type FeedKind = "swap" | "whale" | "busy" | "move" | "news";
export const FEED_KINDS: { id: FeedKind; label: string; hint: string }[] = [
  { id: "swap", label: "Swaps", hint: "Every swap on the busiest pools" },
  { id: "whale", label: "Whale trades", hint: "Swaps far larger than the pool's usual size" },
  { id: "busy", label: "Busy pools", hint: "Several traders in one pool within minutes" },
  { id: "move", label: "Price moves", hint: "Big 24h moves on established tokens" },
  { id: "news", label: "News", hint: "Stellar ecosystem news (Lumen Loop)" },
];

export type Leg = { code: string; amount: number };
export type Swap = { id: string; time: number; account: string | null; tx: string; pool: string; pair: string; legs: Leg[]; usd: number | null };
export type FeedItem =
  | { kind: "swap" | "whale"; id: string; time: number; score: number; swap: Swap; times?: number }
  | { kind: "busy"; id: string; time: number; score: number; pair: string; pool: string; traders: number; swaps: number; usd: number; accounts: string[] }
  | { kind: "move"; id: string; time: number; score: number; asset: MarketAsset; change: number }
  | { kind: "news"; id: string; time: number; score: number; title: string; link: string };

type RawTrade = { type: string; time: number | null; account: string | null; tx: string | null; legs: Leg[] };
type Pool = { address: string; pair: string };

// The busiest Aquarius pools by 24h volume (refreshed from the API; these stand in until it answers).
const FALLBACK_POOLS: Pool[] = [
  { address: "CBBMQBNHB2FYVZYV7VNHOJHUMTFJLR4PUMRVQYNW6RHIKZO2NQMIBUCV", pair: "XLM/USDC" },
  { address: "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE", pair: "XLM/USDC" },
  { address: "CC642QYWXXR2HUZDNJ6KYN5LV5JFPFPT4Q6YNKLZLYEFWZZZ5SJYLA5G", pair: "XLM/SHX" },
  { address: "CD2O2B6PWKXDVFXMHXHQMF25C4TWOSQAENA7DNFR5G27F5CHJ7AJP5F6", pair: "XLM/SOLVBTC" },
  { address: "CA4HTZNY2RBZWEQE5GBMNREZMFRPAZSVJ6OGPC7T3VM7NHRJYFAVID2S", pair: "XLM/AQUA" },
];
const POOLS = 5;
const POLL_MS = 20_000;
const PER_POOL = 60;
/** Swaps smaller than this are noise (arbitrage pennies, test trades). */
const MIN_SWAP_USD = 5;

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Rank helpers (exported for tests and the leaderboard). */
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const decay = (ageMs: number, halfLifeMs: number) => Math.pow(0.5, Math.max(0, ageMs) / halfLifeMs);

/** A swap is a whale when it's both big in dollars and far above its pool's median trade. */
export const isWhale = (usd: number, poolMedian: number) => usd >= 2_500 && usd >= 8 * Math.max(poolMedian, 25);

async function topPools(): Promise<Pool[]> {
  const r = await apiJson<{ rows?: { address: string; pair: string; volume24hUsd?: number | null }[] }>("/api/dex/pools?protocol=aqua", undefined, 30_000);
  const rows = (r?.rows ?? []).filter((x) => (x.volume24hUsd ?? 0) > 0).sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
  return rows.length ? rows.slice(0, POOLS).map((x) => ({ address: x.address, pair: x.pair })) : FALLBACK_POOLS;
}

/** Live swaps across the top pools, polled; the same swap keeps the same object (memoised rows). */
export function useSwaps() {
  const [swaps, setSwaps] = useState<Omit<Swap, "usd">[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const known = useRef<Map<string, Omit<Swap, "usd">>>(new Map());
  useEffect(() => {
    let live = true;
    let pools: Pool[] = FALLBACK_POOLS;
    void topPools().then((p) => (pools = p)).catch(() => {});
    const load = async () => {
      const lists = await Promise.all(
        pools.map(async (p) => {
          const r = await apiJson<{ ok?: boolean; trades?: RawTrade[] }>(`/api/dex/pool/trades?protocol=aqua&pool=${p.address}&limit=${PER_POOL}`).catch(() => null);
          return { p, r };
        }),
      );
      if (!live) return;
      setFailed(lists.every((x) => !x.r?.ok));
      const next: Omit<Swap, "usd">[] = [];
      const seen = new Map<string, Omit<Swap, "usd">>();
      for (const { p, r } of lists)
        for (const t of r?.trades ?? []) {
          if (t.type !== "swap" || !t.tx || !t.time) continue;
          const id = `${t.tx}:${p.address}:${t.legs.map((l) => `${l.code}${l.amount}`).join("|")}`;
          if (seen.has(id)) continue; // the API can repeat an event
          const s = known.current.get(id) ?? { id, time: t.time, account: t.account, tx: t.tx, pool: p.address, pair: p.pair, legs: t.legs };
          seen.set(id, s);
          next.push(s);
        }
      known.current = seen;
      next.sort((a, b) => b.time - a.time);
      setSwaps(next);
      setLoading(false);
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return { swaps, loading, failed };
}

type News = { title: string; link: string; pubDate: string };
function useNews() {
  const [news, setNews] = useState<News[]>([]);
  useEffect(() => {
    let live = true;
    // The News card's source (a Pages Function on the live site; dev borrows it).
    fetch("/api/news", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { items?: News[] } | null) => live && setNews((j?.items ?? []).slice(0, 15)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return news;
}

// Price moves are stamped when first seen this visit, so they don't keep jumping back to the top.
const firstSeen = new Map<string, number>();

export type Scope = "latest" | "top" | "watching";

export function useFeed(opts: { kinds: Set<FeedKind>; scope: Scope; watchTokens: Set<string>; watchWallets: Set<string> }) {
  const { swaps: raw, loading, failed } = useSwaps();
  const { assets } = useMarketAssets();
  const news = useNews();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const price = useMemo(() => {
    const m = new Map<string, number>([["USDC", 1]]);
    for (const a of assets) if (a.price != null && !m.has(a.code.toUpperCase())) m.set(a.code.toUpperCase(), a.price);
    return m;
  }, [assets]);

  // USD size of each swap: its largest priced leg.
  const swaps: Swap[] = useMemo(
    () =>
      raw.map((s) => {
        let usd: number | null = null;
        for (const l of s.legs) {
          const p = price.get(l.code.toUpperCase());
          if (p != null) usd = Math.max(usd ?? 0, Math.abs(l.amount) * p);
        }
        return { ...s, usd };
      }),
    [raw, price],
  );

  const all = useMemo(() => {
    const items: FeedItem[] = [];
    const byPool = new Map<string, Swap[]>();
    for (const s of swaps) byPool.set(s.pool, [...(byPool.get(s.pool) ?? []), s]);

    for (const [, list] of byPool) {
      const med = median(list.map((s) => s.usd ?? 0).filter((v) => v > 0));
      for (const s of list) {
        // Noise: dust swaps (arbitrage pennies, tests) never reach the feed.
        if (s.usd != null && s.usd < MIN_SWAP_USD) continue;
        const usd = s.usd ?? 0;
        const whale = isWhale(usd, med);
        const rel = usd / Math.max(med, 1);
        const watched = (s.account && opts.watchWallets.has(s.account)) || s.legs.some((l) => opts.watchTokens.has(l.code.toUpperCase()));
        const sig = Math.log10(1 + rel) + (whale ? 1.2 : 0) + (watched ? 0.8 : 0) + Math.log10(1 + usd / 1000) * 0.4;
        items.push({ kind: whale ? "whale" : "swap", id: s.id, time: s.time, score: sig * decay(now - s.time, 45 * MIN), swap: s });
      }
      // Busy pool: far more traders than *this* pool usually has in 10 minutes (a bot-heavy pool's
      // normal churn isn't news), at least 4, and at most one alert per pool per half hour.
      const sorted = [...list].sort((a, b) => a.time - b.time);
      const buckets = new Map<number, Set<string>>();
      for (const x of sorted) if (x.account) buckets.set(Math.floor(x.time / (10 * MIN)), (buckets.get(Math.floor(x.time / (10 * MIN))) ?? new Set()).add(x.account));
      const usual = median([...buckets.values()].map((b) => b.size));
      const need = Math.max(4, Math.ceil(usual * 2));
      let lastBusy = -Infinity;
      for (let i = 0; i < sorted.length; i++) {
        const win = sorted.filter((x) => x.time >= sorted[i].time && x.time < sorted[i].time + 10 * MIN);
        const accounts = [...new Set(win.map((x) => x.account).filter((a): a is string => !!a))];
        if (accounts.length >= need && sorted[i].time - lastBusy >= 30 * MIN) {
          lastBusy = sorted[i].time;
          const end = win[win.length - 1].time;
          const usd = win.reduce((t, x) => t + (x.usd ?? 0), 0);
          items.push({
            kind: "busy",
            id: `busy:${sorted[i].pool}:${sorted[i].time}`,
            time: end,
            score: (0.9 + Math.log10(accounts.length) + Math.log10(1 + usd / 5_000) * 0.5) * decay(now - end, 60 * MIN),
            pair: sorted[i].pair,
            pool: sorted[i].pool,
            traders: accounts.length,
            swaps: win.length,
            usd,
            accounts,
          });
          i += win.length - 1;
        }
      }
    }

    // Price moves: established tokens (market cap >= $250k) that moved 6%+ in 24h.
    for (const a of assets) {
      const c = a.change24h;
      if (c == null || Math.abs(c) < 6 || (a.marketCap ?? 0) < 250_000 || a.price == null) continue;
      const id = `move:${a.id}:${new Date(now).toISOString().slice(0, 10)}`;
      if (!firstSeen.has(id)) firstSeen.set(id, now);
      const t = firstSeen.get(id)!;
      const watched = opts.watchTokens.has(a.code.toUpperCase());
      const sig = (Math.abs(c) / 8) * (0.6 + Math.log10(a.marketCap ?? 1) / 10) + (watched ? 0.8 : 0);
      items.push({ kind: "move", id, time: t, score: sig * decay(now - t, 6 * HOUR), asset: a, change: c });
    }

    for (const n of news) {
      const t = Date.parse(n.pubDate);
      if (!Number.isFinite(t)) continue;
      items.push({ kind: "news", id: `news:${n.link}`, time: t, score: 0.9 * decay(now - t, 12 * HOUR), title: n.title, link: n.link });
    }
    const unique = new Map<string, FeedItem>();
    for (const it of items) if (!unique.has(it.id)) unique.set(it.id, it);
    return [...unique.values()];
  }, [swaps, assets, news, now, opts.watchTokens, opts.watchWallets]);

  const items = useMemo(() => {
    const touches = (it: FeedItem) =>
      it.kind === "swap" || it.kind === "whale"
        ? (it.swap.account && opts.watchWallets.has(it.swap.account)) || it.swap.legs.some((l) => opts.watchTokens.has(l.code.toUpperCase()))
        : it.kind === "busy"
          ? it.pair.split("/").some((c) => opts.watchTokens.has(c.toUpperCase())) || it.accounts.some((a) => opts.watchWallets.has(a))
          : it.kind === "move"
            ? opts.watchTokens.has(it.asset.code.toUpperCase())
            : false;
    // A whale is also a swap: it shows when either "Whale trades" or "Swaps" is on.
    const kindOn = (it: FeedItem) => opts.kinds.has(it.kind) || (it.kind === "whale" && opts.kinds.has("swap"));
    const list = all.filter((it) => kindOn(it) && (opts.scope !== "watching" || touches(it)));
    return opts.scope === "top" ? list.sort((a, b) => b.score - a.score).slice(0, 80) : list.sort((a, b) => b.time - a.time).slice(0, 120);
  }, [all, opts.kinds, opts.scope, opts.watchTokens, opts.watchWallets]);

  // Daily recap (pinned): the day in a few lines, from the same data.
  const recap = useMemo(() => {
    const lines: string[] = [];
    const big = assets.filter((a) => (a.marketCap ?? 0) >= 1_000_000 && a.change24h != null);
    const up = [...big].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0))[0];
    const down = [...big].sort((a, b) => (a.change24h ?? 0) - (b.change24h ?? 0))[0];
    const xlm = assets.find((a) => a.code === "XLM");
    if (xlm?.price != null && xlm.change24h != null)
      lines.push(`$XLM is ${xlm.change24h >= 0 ? "up" : "down"} ${Math.abs(xlm.change24h).toFixed(2)}% in 24h at $${xlm.price.toFixed(4)}.`);
    if (up && (up.change24h ?? 0) > 0) lines.push(`Top mover: $${up.code} ${(up.change24h ?? 0).toFixed(2)}% in 24h.`);
    if (down && (down.change24h ?? 0) < 0) lines.push(`Biggest drop: $${down.code} ${(down.change24h ?? 0).toFixed(2)}% in 24h.`);
    const hour = swaps.filter((s) => now - s.time <= HOUR);
    if (hour.length) {
      const vol = hour.reduce((t, s) => t + (s.usd ?? 0), 0);
      const traders = new Set(hour.map((s) => s.account).filter(Boolean)).size;
      lines.push(`Last hour on the busiest Aquarius pools: ${hour.length} swaps by ${traders} traders, about $${Math.round(vol).toLocaleString()}.`);
    }
    const biggest = [...swaps].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0];
    if (biggest?.usd) lines.push(`Largest recent swap: $${Math.round(biggest.usd).toLocaleString()} on ${biggest.pair}.`);
    if (news[0]) lines.push(`In the news: ${news[0].title}`);
    return lines.length ? { date: new Date(now), lines } : null;
  }, [assets, swaps, news, now]);

  return { items, recap, swaps, loading, failed, now };
}
