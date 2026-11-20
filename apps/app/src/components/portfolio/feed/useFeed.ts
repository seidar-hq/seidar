"use client";

// Portfolio Feed data layer: combines live backend /api/feed signals (Blend auctions/liquidations,
// lending supplies/borrows/config, rate & utilization shifts, depegs, vault flows & share-price moves,
// at-risk pool aggregates, Zenex perps trades, short-term price spikes, and followed-wallet activity)
// with Aquarius busy-pool surge alerts, 24h market movers, and Lumen Loop news (no noisy swap spam).

import { useEffect, useMemo, useRef, useState } from "react";
import { apiJson } from "@/lib/api";
import { useLendMarkets } from "@/components/earn/lendData";
import { useMarketAssets, type MarketAsset } from "@/components/market/marketData";

export type FeedKind = "following" | "perps" | "lending" | "rates" | "vaults" | "busy" | "move" | "news";

export const FEED_KINDS: { id: FeedKind; label: string; hint: string }[] = [
  { id: "following", label: "Following", hint: "Positions, transfers & claims from wallets you follow" },
  { id: "perps", label: "Zenex Perps", hint: "Long & short opens, closes, and liquidations" },
  { id: "lending", label: "Lending & Auctions", hint: "Blend supplies, borrows, liquidations & config changes" },
  { id: "rates", label: "Rates & Risk", hint: "APR/utilization shifts, depegs & at-risk pools" },
  { id: "vaults", label: "Vaults", hint: "Vault deposits, withdrawals & share-price shifts" },
  { id: "busy", label: "Busy Pools", hint: "Aquarius pools seeing sudden trader surges" },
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
    }
  | {
      kind: "followed_move";
      id: string;
      time: number;
      wallet: string;
      walletLabel?: string | null;
      action: string;
      summary: string;
      protocol: string | null;
      tokenCode?: string | null;
      amountUsd?: number | null;
      txHash?: string | null;
      href?: string | null;
    };

export type FeedItem =
  | (ServerFeedEvent & { score: number; followed?: boolean })
  | { kind: "busy"; id: string; time: number; score: number; followed?: boolean; pair: string; pool: string; traders: number; swaps: number; usd: number; accounts: string[] }
  | { kind: "move"; id: string; time: number; score: number; followed?: boolean; asset: MarketAsset; change: number }
  | { kind: "news"; id: string; time: number; score: number; followed?: boolean; title: string; link: string };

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

/** Live multi-protocol backend DeFi signals (/api/feed), polled every 20s with followed wallet addresses. */
function useServerFeed(following: string[]) {
  const [events, setEvents] = useState<ServerFeedEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const hasDataRef = useRef(false);
  const followingKey = useMemo(() => [...new Set(following)].sort().join(","), [following]);

  useEffect(() => {
    let live = true;
    const url = followingKey ? `/api/feed?following=${encodeURIComponent(followingKey)}` : "/api/feed";
    const load = async () => {
      const r = await apiJson<{ ok?: boolean; events?: ServerFeedEvent[] }>(url, undefined, 25_000).catch(() => null);
      if (!live) return;
      if (r?.ok && Array.isArray(r.events)) {
        hasDataRef.current = r.events.length > 0;
        setEvents(r.events);
        setFailed(false);
      } else if (!hasDataRef.current) {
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
  }, [followingKey]);

  return { events, loading, failed };
}

type ClientActivityRow = {
  id: string;
  at: string;
  hash: string;
  ok: boolean;
  kind: "swap" | "transfer" | "position" | "other";
  action: string;
  protocol: string | null;
  counterparty: string | null;
  legs: { code: string; issuer: string | null; amount: number; dir: "in" | "out" }[];
};

/** Fallback activity poller for up to 4 followed wallets if /api/feed did not return followed_move items yet. */
function useFollowedFallbackActivity(addresses: string[], enabled: boolean, prices: Map<string, number>) {
  const [events, setEvents] = useState<Extract<ServerFeedEvent, { kind: "followed_move" }>[]>([]);
  const wantKey = useMemo(() => addresses.slice(0, 4).sort().join(","), [addresses]);
  const pricesRef = useRef(prices);
  pricesRef.current = prices;

  useEffect(() => {
    if (!enabled || !wantKey) {
      setEvents([]);
      return;
    }
    let live = true;
    const targets = wantKey.split(",").filter(Boolean);
    const load = async () => {
      const pxMap = pricesRef.current;
      const results = await Promise.all(
        targets.map(async (wallet) => {
          const r = await apiJson<{ ok?: boolean; items?: ClientActivityRow[] }>(
            `/api/activity?address=${encodeURIComponent(wallet)}&kind=all`,
            undefined,
            45_000,
          ).catch(() => null);
          const out: Extract<ServerFeedEvent, { kind: "followed_move" }>[] = [];
          for (const row of r?.ok ? (r.items ?? []) : []) {
            if (!row?.ok || row.kind === "swap") continue;
            const time = Date.parse(row.at);
            if (!Number.isFinite(time)) continue;
            if ((row.action || "").toLowerCase().includes("trust") && row.legs.length === 0) continue;
            if (row.kind === "other" && !row.protocol && row.legs.length === 0) continue;
            const valued = row.legs.map((l) => {
              const code = l.code.toUpperCase();
              const px = pxMap.get(code) ?? (["USDC", "PYUSD", "USDX", "USDGLO", "YUSDC"].includes(code) ? 1 : null);
              return { l, code, usd: px != null ? l.amount * px : null };
            });
            const knownUsd = valued.filter((v) => v.usd != null).map((v) => v.usd as number);
            const maxUsd = knownUsd.length ? Math.max(...knownUsd) : null;
            if (maxUsd != null && maxUsd < 1) continue;
            if (maxUsd == null && valued.length > 0 && valued.every((v) => v.l.amount < 0.001)) continue;
            const primary = [...valued].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.l.amount - a.l.amount)[0] ?? null;
            const legTxt = primary ? `${primary.l.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${primary.code}` : row.action;
            out.push({
              kind: "followed_move",
              id: `followed:${wallet}:${row.id}`,
              time,
              wallet,
              action: row.action || "Activity",
              summary: row.protocol ? `${row.action} ${legTxt} · ${row.protocol}` : `${row.action} ${legTxt}`,
              protocol: row.protocol,
              tokenCode: primary?.code ?? null,
              amountUsd: maxUsd != null ? Math.round(maxUsd * 100) / 100 : null,
              txHash: row.hash || null,
              href: `/portfolio/${wallet}`,
            });
          }
          return out.slice(0, 10);
        }),
      );
      if (live) setEvents(results.flat());
    };
    void load();
    const t = setInterval(load, 45_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [enabled, wantKey]);

  return events;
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

function scoreServerEvent(ev: ServerFeedEvent, now: number, watched: boolean, followed: boolean): number {
  const age = now - ev.time;
  const boost = (watched ? 0.9 : 0) + (followed ? 1.8 : 0);
  switch (ev.kind) {
    case "followed_move":
      return (3.6 + boost + Math.log10(1 + (ev.amountUsd ?? 50) / 500) * 0.35) * decay(age, 6 * HOUR);
    case "liquidation":
      return (3.4 + boost + Math.log10(1 + (ev.lotUsd ?? 100) / 1000) * 0.4) * decay(age, 4 * HOUR);
    case "depeg":
      return (3.2 + Math.min(2, Math.abs(ev.devPct) / 2) + boost) * decay(age, 4 * HOUR);
    case "rate_shift":
      return (2.5 + boost) * decay(age, 2 * HOUR);
    case "lend":
      return ((ev.large ? 2.3 : 1.05) + boost + Math.log10(1 + (ev.usd ?? 100) / 1000) * 0.4) * decay(age, ev.large ? 3 * HOUR : 45 * MIN);
    case "vault":
      return ((ev.large || ev.action === "share_price" || ev.action === "tvl_shift" ? 2.1 : 1.0) + boost) * decay(age, 2 * HOUR);
    case "at_risk":
      return (2.0 + boost) * decay(age, 3 * HOUR);
    case "config":
      return (1.9 + boost) * decay(age, 4 * HOUR);
    case "perps":
      return (1.25 + (ev.action === "liquidated" ? 1.8 : 0) + (ev.notional >= 5_000 ? 0.9 : 0) + Math.log10(1 + ev.notional / 1000) * 0.5 + boost) * decay(age, 45 * MIN);
    case "spike":
      return (1.6 + Math.abs(ev.changePct) / 3 + boost) * decay(age, HOUR);
  }
}

function serverTouches(ev: ServerFeedEvent, watchTokens: Set<string>, watchWallets: Set<string>): boolean {
  switch (ev.kind) {
    case "followed_move":
      return watchWallets.has(ev.wallet) || (!!ev.tokenCode && watchTokens.has(ev.tokenCode.toUpperCase()));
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

function serverHasFollowed(ev: ServerFeedEvent, followed: Set<string>): boolean {
  switch (ev.kind) {
    case "followed_move":
      return followed.has(ev.wallet);
    case "liquidation":
      return followed.has(ev.borrower) || (!!ev.filler && followed.has(ev.filler));
    case "lend":
      return followed.has(ev.account);
    case "vault":
    case "perps":
      return !!ev.account && followed.has(ev.account);
    default:
      return false;
  }
}

export function useFeed(opts: {
  kinds: Set<FeedKind>;
  scope: Scope;
  watchTokens: Set<string>;
  watchWallets: Set<string>;
  followingAddresses?: string[];
}) {
  const { swaps: raw, loading: swapsLoading, failed: swapsFailed } = useSwaps();
  const { markets } = useLendMarkets();
  const followingAddresses = useMemo(() => opts.followingAddresses ?? [], [opts.followingAddresses]);
  const followingSet = useMemo(() => new Set(followingAddresses), [followingAddresses]);
  const allWatchWallets = useMemo(() => new Set([...opts.watchWallets, ...followingAddresses]), [opts.watchWallets, followingAddresses]);
  const { events: serverEvents, loading: serverLoading, failed: serverFailed } = useServerFeed(followingAddresses);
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

  const hasServerFollowed = useMemo(() => serverEvents.some((e) => e.kind === "followed_move"), [serverEvents]);
  const fallbackFollowed = useFollowedFallbackActivity(
    followingAddresses,
    followingAddresses.length > 0 && (serverFailed || (!serverLoading && !hasServerFollowed)),
    price,
  );

  // Swaps are fetched solely to compute Busy Pool surges; individual DEX swaps are never added to the feed.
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

  const mergedServerEvents = useMemo(() => {
    const out: ServerFeedEvent[] = [...serverEvents];
    const haveIds = new Set(out.map((e) => e.id));
    for (const ev of fallbackFollowed) {
      if (!haveIds.has(ev.id)) {
        haveIds.add(ev.id);
        out.push(ev);
      }
    }
    // Client resilience: if backend /api/feed omitted rate/lending signals, synthesize high-utilization market alerts from live markets.
    if (!out.some((e) => e.kind === "rate_shift" || e.kind === "lend") && markets.length > 0) {
      const notable = markets
        .filter((m) => (m.status == null || m.status < 4) && m.suppliedUsd >= 25_000 && ((m.utilPct ?? 0) >= 60 || (m.borrowApy ?? 0) >= 6))
        .sort((a, b) => (b.utilPct ?? 0) - (a.utilPct ?? 0) || b.suppliedUsd - a.suppliedUsd)
        .slice(0, 4);
      const dayKey = new Date(now).toISOString().slice(0, 13);
      for (const m of notable) {
        const id = `client-rate:${m.protocol}:${m.pool}:${m.code}:${dayKey}`;
        if (!firstSeen.has(id)) firstSeen.set(id, now);
        out.push({
          kind: "rate_shift",
          id,
          time: firstSeen.get(id)!,
          protocol: m.protocol,
          pool: m.pool,
          poolName: m.poolName,
          code: m.code,
          metric: (m.utilPct ?? 0) >= 75 ? "utilization" : "borrow_apr",
          prevRate: null,
          nextRate: (m.utilPct ?? 0) >= 75 ? (m.utilPct ?? 0) : (m.borrowApy ?? 0),
          supplyApy: m.supplyApy,
          borrowApy: m.borrowApy,
          utilPct: m.utilPct,
          suppliedUsd: m.suppliedUsd,
        });
      }
    }
    return out;
  }, [serverEvents, fallbackFollowed, markets, now]);

  const all = useMemo(() => {
    const items: FeedItem[] = [];

    for (const ev of mergedServerEvents) {
      const watched = serverTouches(ev, opts.watchTokens, allWatchWallets);
      const followed = serverHasFollowed(ev, followingSet);
      items.push({ ...ev, followed, score: scoreServerEvent(ev, now, watched, followed) });
    }

    // Keep Busy Pool trader-surge alerts on Aquarius while omitting noisy individual swap/whale trades.
    const byPool = new Map<string, Swap[]>();
    for (const s of swaps) byPool.set(s.pool, [...(byPool.get(s.pool) ?? []), s]);

    for (const [, list] of byPool) {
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
          const followed = accounts.some((a) => followingSet.has(a));
          items.push({
            kind: "busy",
            id: `busy:${sorted[i].pool}:${sorted[i].time}`,
            time: end,
            followed,
            score: (0.9 + Math.log10(accounts.length) + Math.log10(1 + usd / 5_000) * 0.5 + (followed ? 1.5 : 0)) * decay(now - end, 60 * MIN),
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
    const spikedCodes = new Set(mergedServerEvents.filter((e) => e.kind === "spike").map((e) => e.code.toUpperCase()));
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
  }, [mergedServerEvents, swaps, assets, news, now, opts.watchTokens, allWatchWallets, followingSet]);

  const items = useMemo(() => {
    const touches = (it: FeedItem) => {
      if (it.kind === "busy") {
        return it.pair.split("/").some((c) => opts.watchTokens.has(c.toUpperCase())) || it.accounts.some((a) => allWatchWallets.has(a));
      }
      if (it.kind === "move") return opts.watchTokens.has(it.asset.code.toUpperCase());
      if (it.kind === "news") return false;
      return serverTouches(it, opts.watchTokens, allWatchWallets);
    };

    const kindOn = (it: FeedItem) => {
      switch (it.kind) {
        case "followed_move":
          return opts.kinds.has("following");
        case "perps":
          return opts.kinds.has("perps") || (!!it.followed && opts.kinds.has("following"));
        case "liquidation":
        case "config":
        case "lend":
          return opts.kinds.has("lending") || (!!it.followed && opts.kinds.has("following"));
        case "rate_shift":
        case "depeg":
        case "at_risk":
          return opts.kinds.has("rates");
        case "vault":
          return opts.kinds.has("vaults") || (!!it.followed && opts.kinds.has("following"));
        case "busy":
          return opts.kinds.has("busy") || (!!it.followed && opts.kinds.has("following"));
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
      : list.sort((a, b) => b.time + (b.followed ? 2 * HOUR : 0) - (a.time + (a.followed ? 2 * HOUR : 0))).slice(0, 120);
  }, [all, opts.kinds, opts.scope, opts.watchTokens, allWatchWallets]);

  const recap = useMemo(() => {
    const lines: string[] = [];
    const xlm = assets.find((a) => a.code === "XLM");
    if (xlm?.price != null && xlm.change24h != null) {
      lines.push(`$XLM is ${xlm.change24h >= 0 ? "up" : "down"} ${Math.abs(xlm.change24h).toFixed(2)}% in 24h at $${xlm.price.toFixed(4)}.`);
    }
    const followedCount = mergedServerEvents.filter((e) => e.kind === "followed_move").length;
    if (followedCount > 0) {
      lines.push(`Followed wallets: ${followedCount} recent position/transfer move${followedCount === 1 ? "" : "s"}.`);
    }
    const perpsCount = mergedServerEvents.filter((e) => e.kind === "perps").length;
    const perpsVol = mergedServerEvents.filter((e): e is Extract<ServerFeedEvent, { kind: "perps" }> => e.kind === "perps").reduce((s, e) => s + e.notional, 0);
    if (perpsCount > 0) {
      lines.push(`Zenex Perps: ${perpsCount} recent fill${perpsCount === 1 ? "" : "s"} totaling $${Math.round(perpsVol).toLocaleString()}.`);
    }
    const liqCount = mergedServerEvents.filter((e) => e.kind === "liquidation").length;
    if (liqCount > 0) {
      lines.push(`Blend auctions: ${liqCount} active/filled auction${liqCount === 1 ? "" : "s"} in the last 24h.`);
    }
    const busyCount = all.filter((e) => e.kind === "busy").length;
    if (busyCount > 0) {
      lines.push(`Aquarius busy pools: ${busyCount} pool${busyCount === 1 ? "" : "s"} seeing trader surges.`);
    }
    if (news[0]) lines.push(`In the news: ${news[0].title}`);
    return lines.length ? { date: new Date(now), lines } : null;
  }, [assets, mergedServerEvents, all, news, now]);

  return {
    items,
    recap,
    loading: swapsLoading && serverLoading,
    failed: swapsFailed && serverFailed && !items.length,
    now,
  };
}
