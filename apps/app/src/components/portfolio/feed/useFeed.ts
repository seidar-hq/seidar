"use client";

// Portfolio Feed data layer: combines live backend /api/feed signals (Blend auctions/liquidations,
// lending supplies/borrows/config, rate & utilization shifts, depegs, vault flows & share-price moves,
// at-risk pool aggregates, Zenex perps trades, short-term price spikes) with live Aquarius swaps,
// 24h market movers, and Lumen Loop news.

import { useEffect, useMemo, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";

export type FeedKind = "perps" | "lending" | "rates" | "vaults" | "swap" | "whale" | "move" | "news";

export const FEED_KINDS: { id: FeedKind; label: string; hint: string }[] = [
  { id: "perps", label: "Zenex Perps", hint: "Long & short opens, closes, and liquidations" },
  { id: "lending", label: "Lending & Auctions", hint: "Blend supplies, borrows, liquidations & config changes" },
  { id: "rates", label: "Rates & Risk", hint: "APR/utilization shifts, depegs & at-risk pools" },
  { id: "vaults", label: "Vaults", hint: "Vault deposits, withdrawals & share-price shifts" },
  { id: "swap", label: "DEX Swaps", hint: "Live swaps on the busiest Aquarius pools" },
  { id: "whale", label: "Whale moves", hint: "Large swaps, lending moves, vaults & perps trades" },
  { id: "move", label: "Price moves", hint: "Short-term spikes & big 24h moves" },
  { id: "news", label: "News", hint: "Stellar ecosystem news (Lumen Loop)" },
];

export type Leg = { code: string; amount: number };
export type Swap = { id: string; time: number; account: string | null; tx: string; pool: string; pair: string; legs: Leg[]; usd: number | null };

export type ServerFeedEvent =
  | {
      kind: "liquidation";
      id: string;
      time: number;
      status: "started" | "filled";
      auctionType: "liquidation" | "bad_debt" | "interest";
      pool: string;
      poolName: string;
      borrower: string;
      borrowerLabel?: string | null;
      filler: string | null;
      fillerLabel?: string | null;
      lotCode: string;
      lotAmount: number;
      lotUsd: number | null;
      bidCode: string;
      bidAmount: number;
      bidUsd: number | null;
      fillPct: number | null;
      impliedPrice: number | null;
      oraclePrice: number | null;
      discountPct: number | null;
      startLedger: number | null;
      tx: string;
    }
  | {
      kind: "lend";
      id: string;
      time: number;
      action: "supply" | "borrow" | "withdraw" | "repay";
      account: string;
      accountLabel?: string | null;
      protocol: "blend";
      pool: string;
      poolName: string;
      code: string;
      amount: number;
      usd: number | null;
      poolTvlUsd: number | null;
      poolSharePct: number | null;
      rateApy: number | null;
      utilPct: number | null;
      large: boolean;
      tx: string;
    }
  | {
      kind: "rate_shift";
      id: string;
      time: number;
      protocol: "blend" | "xoxno";
      pool: string;
      poolName: string;
      code: string;
      metric: "borrow_apr" | "supply_apy" | "utilization";
      prevRate: number | null;
      nextRate: number;
      supplyApy: number | null;
      borrowApy: number | null;
      utilPct: number | null;
      suppliedUsd: number | null;
    }
  | {
      kind: "depeg";
      id: string;
      time: number;
      mode: "stable_peg" | "oracle_gap";
      code: string;
      price: number;
      refPrice: number;
      devPct: number;
      venue: string;
      pool?: string;
    }
  | {
      kind: "vault";
      id: string;
      time: number;
      action: "deposit" | "withdraw" | "share_price" | "tvl_shift";
      protocol: string;
      vault: string;
      vaultName: string;
      code: string;
      account: string | null;
      accountLabel?: string | null;
      amount: number | null;
      usd: number | null;
      vaultTvlUsd: number | null;
      tvlSharePct: number | null;
      sharePrice: number | null;
      prevSharePrice?: number | null;
      deltaPct?: number | null;
      large: boolean;
      tx: string | null;
    }
  | {
      kind: "config";
      id: string;
      time: number;
      protocol: "blend";
      pool: string;
      poolName: string;
      change: "status" | "collateral_factor" | "pool_params" | "reserve";
      summary: string;
      detail: string;
      code?: string | null;
      tx?: string | null;
    }
  | {
      kind: "at_risk";
      id: string;
      time: number;
      venue: "blend" | "zenex";
      pool: string;
      poolName: string;
      collateralCode: string;
      borrowedUsd: number;
      collateralUsd: number;
      utilPct: number | null;
      ltvPct: number | null;
      cushionPct: number | null;
      summary: string;
      detail: string;
    }
  | {
      kind: "perps";
      id: string;
      time: number;
      market: string;
      code: string;
      side: "long" | "short";
      action: "open" | "close" | "liquidated";
      notional: number;
      price: number;
      margin: number | null;
      pnl: number | null;
      account: string | null;
      accountLabel?: string | null;
      tx: string;
    }
  | {
      kind: "spike";
      id: string;
      time: number;
      code: string;
      issuer: string | null;
      contract: string | null;
      icon: string | null;
      price: number;
      changePct: number;
      windowMin: number;
      marketCap: number | null;
    };

export type FeedItem =
  | (ServerFeedEvent & { score: number })
  | { kind: "swap"; id: string; time: number; score: number; swap: Swap }
  | { kind: "whale"; id: string; time: number; score: number; swap: Swap }
  | { kind: "busy"; id: string; time: number; score: number; pair: string; pool: string; traders: number; swaps: number; usd: number; accounts: string[] }
  | { kind: "move"; id: string; time: number; score: number; asset: MarketAsset; change: number }
  | { kind: "news"; id: string; time: number; score: number; title: string; link: string };

type RawTrade = { type: string; time: number | null; account: string | null; tx: string | null; legs: Leg[] };
type Pool = { address: string; pair: string };

const FALLBACK_POOLS: Pool[] = [
  { address: "CBBMQBNHB2FYVZYV7VNHOJHUMTFJLR4PUMRVQYNW6RHIKZO2NQMIBUCV", pair: "XLM/USDC" },
  { address: "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE", pair: "XLM/USDC" },
  { address: "CC642QYWXXR2HUZDNJ6KYN5LV5JFPFPT4Q6YNKLZLYEFWZZZ5SJYLA5G", pair: "XLM/SHX" },
  { address: "CD2O2B6PWKXDVFXMHXHQMF25C4TWOSQAENA7DNFR5G27F5CHJ7AJP5F6", pair: "XLM/SOLVBTC" },
  { address: "CA4HTZNY2RBZWEQE5GBMNREZMFRPAZSVJ6OGPC7T3VM7NHRJYFAVID2S", pair: "XLM/AQUA" },
];
const POOLS = 5;
const POLL_MS = 20_000;
const PER_POOL = 50;
const MIN_SWAP_USD = 15;

const MIN = 60_000;
const HOUR = 60 * MIN;

export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const decay = (ageMs: number, halfLifeMs: number) => Math.pow(0.5, Math.max(0, ageMs) / halfLifeMs);

export const isWhale = (usd: number, poolMedian: number) => usd >= 2_500 && usd >= 8 * Math.max(poolMedian, 25);

async function topPools(): Promise<Pool[]> {
  const r = await apiJson<{ rows?: { address: string; pair: string; volume24hUsd?: number | null }[] }>("/api/dex/pools?protocol=aqua", undefined, 30_000);
  const rows = (r?.rows ?? []).filter((x) => (x.volume24hUsd ?? 0) > 0).sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
  return rows.length ? rows.slice(0, POOLS).map((x) => ({ address: x.address, pair: x.pair })) : FALLBACK_POOLS;
}

/** Live Aquarius swaps across the top pools, polled every 20s. */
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
      for (const { p, r } of lists) {
        for (const t of r?.trades ?? []) {
          if (t.type !== "swap" || !t.tx || !t.time) continue;
          const id = `${t.tx}:${p.address}:${t.legs.map((l) => `${l.code}${l.amount}`).join("|")}`;
          if (seen.has(id)) continue;
          const s = known.current.get(id) ?? { id, time: t.time, account: t.account, tx: t.tx, pool: p.address, pair: p.pair, legs: t.legs };
          seen.set(id, s);
          next.push(s);
        }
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

/** Live multi-protocol backend DeFi signals (/api/feed), polled every 20s. */
function useServerFeed() {
  const [events, setEvents] = useState<ServerFeedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const r = await apiJson<{ ok?: boolean; events?: ServerFeedEvent[] }>("/api/feed", undefined, 25_000).catch(() => null);
      if (!live) return;
      if (r?.ok && Array.isArray(r.events)) {
        setEvents(r.events);
        setFailed(false);
      } else if (!events.length) {
        setFailed(true);
      }
      setLoading(false);
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { events, loading, failed };
}

type News = { title: string; link: string; pubDate: string };
function useNews() {
  const [news, setNews] = useState<News[]>([]);
  useEffect(() => {
    let live = true;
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

const firstSeen = new Map<string, number>();

export type Scope = "latest" | "top" | "watching";

function scoreServerEvent(ev: ServerFeedEvent, now: number, watched: boolean): number {
  const age = now - ev.time;
  const watchBoost = watched ? 0.9 : 0;
  switch (ev.kind) {
    case "liquidation":
      return (3.4 + watchBoost + Math.log10(1 + (ev.lotUsd ?? 100) / 1000) * 0.4) * decay(age, 4 * HOUR);
    case "depeg":
      return (3.2 + Math.min(2, Math.abs(ev.devPct) / 2) + watchBoost) * decay(age, 4 * HOUR);
    case "rate_shift":
      return (2.5 + watchBoost) * decay(age, 2 * HOUR);
    case "lend":
      return ((ev.large ? 2.3 : 1.05) + watchBoost + Math.log10(1 + (ev.usd ?? 100) / 1000) * 0.4) * decay(age, ev.large ? 3 * HOUR : 45 * MIN);
    case "vault":
      return ((ev.large || ev.action === "share_price" || ev.action === "tvl_shift" ? 2.1 : 1.0) + watchBoost) * decay(age, 2 * HOUR);
    case "at_risk":
      return (2.0 + watchBoost) * decay(age, 3 * HOUR);
    case "config":
      return (1.9 + watchBoost) * decay(age, 4 * HOUR);
    case "perps":
      return (1.25 + (ev.action === "liquidated" ? 1.8 : 0) + (ev.notional >= 5_000 ? 0.9 : 0) + Math.log10(1 + ev.notional / 1000) * 0.5 + watchBoost) * decay(age, 45 * MIN);
    case "spike":
      return (1.6 + Math.abs(ev.changePct) / 3 + watchBoost) * decay(age, HOUR);
  }
}

function serverTouches(ev: ServerFeedEvent, watchTokens: Set<string>, watchWallets: Set<string>): boolean {
  switch (ev.kind) {
    case "liquidation":
      return watchWallets.has(ev.borrower) || (!!ev.filler && watchWallets.has(ev.filler)) || watchTokens.has(ev.lotCode.toUpperCase()) || watchTokens.has(ev.bidCode.toUpperCase());
    case "lend":
      return watchWallets.has(ev.account) || watchTokens.has(ev.code.toUpperCase());
    case "rate_shift":
    case "depeg":
      return watchTokens.has(ev.code.toUpperCase());
    case "vault":
      return (!!ev.account && watchWallets.has(ev.account)) || watchTokens.has(ev.code.toUpperCase());
    case "config":
      return !!ev.code && watchTokens.has(ev.code.toUpperCase());
    case "at_risk":
      return watchTokens.has(ev.collateralCode.toUpperCase());
    case "perps":
      return (!!ev.account && watchWallets.has(ev.account)) || watchTokens.has(ev.code.toUpperCase());
    case "spike":
      return watchTokens.has(ev.code.toUpperCase());
  }
}

export function useFeed(opts: { kinds: Set<FeedKind>; scope: Scope; watchTokens: Set<string>; watchWallets: Set<string> }) {
  const { swaps: raw, loading: swapsLoading, failed: swapsFailed } = useSwaps();
  const { events: serverEvents, loading: serverLoading, failed: serverFailed } = useServerFeed();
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

    for (const ev of serverEvents) {
      const watched = serverTouches(ev, opts.watchTokens, opts.watchWallets);
      items.push({ ...ev, score: scoreServerEvent(ev, now, watched) });
    }

    const byPool = new Map<string, Swap[]>();
    for (const s of swaps) byPool.set(s.pool, [...(byPool.get(s.pool) ?? []), s]);

    for (const [, list] of byPool) {
      const med = median(list.map((s) => s.usd ?? 0).filter((v) => v > 0));
      for (const s of list) {
        if (s.usd != null && s.usd < MIN_SWAP_USD) continue;
        const usd = s.usd ?? 0;
        const whale = isWhale(usd, med);
        const rel = usd / Math.max(med, 1);
        const watched = (s.account && opts.watchWallets.has(s.account)) || s.legs.some((l) => opts.watchTokens.has(l.code.toUpperCase()));
        const sig = Math.log10(1 + rel) + (whale ? 1.2 : 0) + (watched ? 0.8 : 0) + Math.log10(1 + usd / 1000) * 0.4;
        items.push({ kind: whale ? "whale" : "swap", id: s.id, time: s.time, score: sig * decay(now - s.time, 45 * MIN), swap: s });
      }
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

    // 24h market moves: avoid duplicating if a fresh spike for the same code is already present.
    const spikedCodes = new Set(serverEvents.filter((e) => e.kind === "spike").map((e) => e.code.toUpperCase()));
    for (const a of assets) {
      const c = a.change24h;
      if (c == null || Math.abs(c) < 6 || (a.marketCap ?? 0) < 250_000 || a.price == null) continue;
      if (spikedCodes.has(a.code.toUpperCase())) continue;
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
  }, [serverEvents, swaps, assets, news, now, opts.watchTokens, opts.watchWallets]);

  const items = useMemo(() => {
    const touches = (it: FeedItem) => {
      if (it.kind === "swap" || it.kind === "whale") {
        return (!!it.swap.account && opts.watchWallets.has(it.swap.account)) || it.swap.legs.some((l) => opts.watchTokens.has(l.code.toUpperCase()));
      }
      if (it.kind === "busy") {
        return it.pair.split("/").some((c) => opts.watchTokens.has(c.toUpperCase())) || it.accounts.some((a) => opts.watchWallets.has(a));
      }
      if (it.kind === "move") return opts.watchTokens.has(it.asset.code.toUpperCase());
      if (it.kind === "news") return false;
      return serverTouches(it, opts.watchTokens, opts.watchWallets);
    };

    const kindOn = (it: FeedItem) => {
      switch (it.kind) {
        case "perps":
          return opts.kinds.has("perps") || (it.notional >= 5_000 && opts.kinds.has("whale"));
        case "liquidation":
        case "config":
          return opts.kinds.has("lending");
        case "lend":
          return opts.kinds.has("lending") || (it.large && opts.kinds.has("whale"));
        case "rate_shift":
        case "depeg":
        case "at_risk":
          return opts.kinds.has("rates");
        case "vault":
          return opts.kinds.has("vaults") || (it.large && opts.kinds.has("whale"));
        case "swap":
        case "busy":
          return opts.kinds.has("swap");
        case "whale":
          return opts.kinds.has("whale") || opts.kinds.has("swap");
        case "spike":
        case "move":
          return opts.kinds.has("move");
        case "news":
          return opts.kinds.has("news");
      }
    };

    const list = all.filter((it) => kindOn(it) && (opts.scope !== "watching" || touches(it)));
    return opts.scope === "top"
      ? list.sort((a, b) => b.score - a.score).slice(0, 80)
      : list.sort((a, b) => b.time - a.time).slice(0, 120);
  }, [all, opts.kinds, opts.scope, opts.watchTokens, opts.watchWallets]);

  const recap = useMemo(() => {
    const lines: string[] = [];
    const xlm = assets.find((a) => a.code === "XLM");
    if (xlm?.price != null && xlm.change24h != null) {
      lines.push(`$XLM is ${xlm.change24h >= 0 ? "up" : "down"} ${Math.abs(xlm.change24h).toFixed(2)}% in 24h at $${xlm.price.toFixed(4)}.`);
    }
    const perpsCount = serverEvents.filter((e) => e.kind === "perps").length;
    const perpsVol = serverEvents.filter((e): e is Extract<ServerFeedEvent, { kind: "perps" }> => e.kind === "perps").reduce((s, e) => s + e.notional, 0);
    if (perpsCount > 0) {
      lines.push(`Zenex Perps: ${perpsCount} recent fill${perpsCount === 1 ? "" : "s"} totaling $${Math.round(perpsVol).toLocaleString()}.`);
    }
    const liqCount = serverEvents.filter((e) => e.kind === "liquidation").length;
    if (liqCount > 0) {
      lines.push(`Blend auctions: ${liqCount} active/filled auction${liqCount === 1 ? "" : "s"} in the last 24h.`);
    }
    const hour = swaps.filter((s) => now - s.time <= HOUR);
    if (hour.length) {
      const vol = hour.reduce((t, s) => t + (s.usd ?? 0), 0);
      lines.push(`Aquarius top pools: ${hour.length} swaps (~$${Math.round(vol).toLocaleString()}) in the last hour.`);
    }
    if (news[0]) lines.push(`In the news: ${news[0].title}`);
    return lines.length ? { date: new Date(now), lines } : null;
  }, [assets, serverEvents, swaps, news, now]);

  return {
    items,
    recap,
    swaps,
    loading: swapsLoading && serverLoading,
    failed: swapsFailed && serverFailed && !items.length,
    now,
  };
}
