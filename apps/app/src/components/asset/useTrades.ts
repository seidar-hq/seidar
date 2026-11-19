"use client";

// Recent trades of a Stellar asset from Horizon (SDEX order book + classic AMM pools): the raw
// material for the token page's buys / sells, buyers / sellers, volume, window changes, the live
// swaps list and the buy-pressure meter. Soroban-only tokens (contract, no issuer) have no Horizon
// trades; the page hides these figures for them.

import { useEffect, useMemo, useState } from "react";

const HORIZON = "https://horizon.stellar.org";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const PAGES = 5; // up to 1,000 trades: a day on most assets, a few hours on XLM/USDC
const POLL_MS = 30_000;

export type Trade = {
  id: string;
  opId: string;
  time: number;
  side: "buy" | "sell";
  /** Amount of this asset traded. */
  amount: number;
  /** Price in the counter asset (XLM or USDC). */
  price: number;
  counter: "XLM" | "USDC";
  buyer: string | null;
  seller: string | null;
  kind: "orderbook" | "liquidity_pool";
};

export type TraderSummary = {
  address: string;
  boughtAmount: number;
  boughtUsd: number;
  buyCount: number;
  soldAmount: number;
  soldUsd: number;
  sellCount: number;
  netAmount: number;
  volumeUsd: number;
  avgEntry: number | null;
  avgExit: number | null;
  realisedPnl: number | null;
  realisedPct: number | null;
  tradesCount: number;
  lastTradeTime: number;
};

type Rec = {
  id: string;
  ledger_close_time: string;
  trade_type: "orderbook" | "liquidity_pool";
  base_amount: string;
  counter_amount: string;
  base_is_seller: boolean;
  base_account?: string;
  counter_account?: string;
  base_liquidity_pool_id?: string;
  counter_liquidity_pool_id?: string;
  price: { n: string; d: string };
};

function assetQuery(prefix: "base" | "counter", code: string, issuer: string | null) {
  if (!issuer) return `${prefix}_asset_type=native`;
  const type = code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
  return `${prefix}_asset_type=${type}&${prefix}_asset_code=${encodeURIComponent(code)}&${prefix}_asset_issuer=${issuer}`;
}

export function tradeUsdPrice(t: Trade, xlmUsd: number | null): number | null {
  if (t.counter === "USDC") return t.price;
  return xlmUsd != null && xlmUsd > 0 ? t.price * xlmUsd : null;
}

export function tradeActor(t: Trade): string | null {
  const primary = t.side === "buy" ? t.buyer : t.seller;
  if (primary && !primary.startsWith("pool:")) return primary;
  const fallback = t.side === "buy" ? t.seller : t.buyer;
  return fallback ?? primary ?? null;
}

export function useTrades(code: string, issuer: string | null, contract: string | null) {
  const supported = !contract && (code === "XLM" || !!issuer);
  const isXlm = code === "XLM" && !issuer;
  const isUsdc = code === "USDC" && issuer === USDC_ISSUER;
  const counter: "XLM" | "USDC" = isXlm ? "USDC" : "XLM";
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(supported);
  const [capped, setCapped] = useState(false);

  useEffect(() => {
    if (!supported) {
      setTrades([]);
      setLoading(false);
      return;
    }
    let live = true;
    const base = assetQuery("base", code, isXlm ? null : issuer);
    const counters: { label: "XLM" | "USDC"; q: string; pages: number }[] = isXlm
      ? [{ label: "USDC", q: assetQuery("counter", "USDC", USDC_ISSUER), pages: PAGES }]
      : isUsdc
        ? [{ label: "XLM", q: assetQuery("counter", "XLM", null), pages: PAGES }]
        : [
            { label: "XLM", q: assetQuery("counter", "XLM", null), pages: 4 },
            { label: "USDC", q: assetQuery("counter", "USDC", USDC_ISSUER), pages: 2 },
          ];

    const fetchCounter = async (cfg: { label: "XLM" | "USDC"; q: string; pages: number }) => {
      const out: Trade[] = [];
      let url: string | null = `${HORIZON}/trades?${base}&${cfg.q}&order=desc&limit=200`;
      let pages = 0;
      const since = Date.now() - 24 * 3600_000;
      try {
        while (url && pages < cfg.pages) {
          const r = await fetch(url, { cache: "no-store" });
          if (!r.ok) break;
          const j = (await r.json()) as { _embedded?: { records?: Rec[] }; _links?: { next?: { href?: string } } };
          const recs = j._embedded?.records ?? [];
          for (const x of recs) {
            const t = Date.parse(x.ledger_close_time);
            const amount = Number(x.base_amount);
            const ctrAmt = Number(x.counter_amount);
            if (!Number.isFinite(t) || !(amount > 0) || !(ctrAmt > 0)) continue;
            // base_is_seller: the base party sold this asset (a sell); otherwise it bought.
            const baseParty = x.base_account ?? (x.base_liquidity_pool_id ? `pool:${x.base_liquidity_pool_id}` : null);
            const ctrParty = x.counter_account ?? (x.counter_liquidity_pool_id ? `pool:${x.counter_liquidity_pool_id}` : null);
            out.push({
              id: x.id,
              opId: x.id.split("-")[0] ?? x.id,
              time: t,
              side: x.base_is_seller ? "sell" : "buy",
              amount,
              price: ctrAmt / amount,
              counter: cfg.label,
              seller: x.base_is_seller ? baseParty : ctrParty,
              buyer: x.base_is_seller ? ctrParty : baseParty,
              kind: x.trade_type,
            });
          }
          pages++;
          const oldest = recs.length ? Date.parse(recs[recs.length - 1].ledger_close_time) : 0;
          url = recs.length === 200 && oldest > since ? (j._links?.next?.href ?? null) : null;
        }
      } catch {
        /* keep what loaded */
      }
      return { out, hitCap: pages >= cfg.pages && !!url };
    };

    const load = async () => {
      const results = await Promise.all(counters.map(fetchCounter));
      if (!live) return;
      const seen = new Set<string>();
      const merged: Trade[] = [];
      for (const res of results) {
        for (const t of res.out) {
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          merged.push(t);
        }
      }
      merged.sort((a, b) => b.time - a.time);
      setCapped(results.some((r) => r.hitCap));
      setTrades(merged);
      setLoading(false);
    };
    setLoading(true);
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [code, issuer, contract, supported, isXlm, isUsdc]);

  return useMemo(() => ({ trades, loading, supported, capped, counter }), [trades, loading, supported, capped, counter]);
}

/** Per-wallet trading summary derived from fetched DEX trades (excluding liquidity pools). */
export function aggregateTraders(trades: Trade[], xlmUsd: number | null): TraderSummary[] {
  const by = new Map<string, Omit<TraderSummary, "netAmount" | "volumeUsd" | "avgEntry" | "avgExit" | "realisedPnl" | "realisedPct" | "tradesCount">>();
  const touch = (addr: string) => {
    let cur = by.get(addr);
    if (!cur) {
      cur = { address: addr, boughtAmount: 0, boughtUsd: 0, buyCount: 0, soldAmount: 0, soldUsd: 0, sellCount: 0, lastTradeTime: 0 };
      by.set(addr, cur);
    }
    return cur;
  };
  for (const t of trades) {
    const pxUsd = tradeUsdPrice(t, xlmUsd);
    const usd = pxUsd != null ? t.amount * pxUsd : 0;
    if (t.buyer && !t.buyer.startsWith("pool:")) {
      const a = touch(t.buyer);
      a.boughtAmount += t.amount;
      a.boughtUsd += usd;
      a.buyCount += 1;
      a.lastTradeTime = Math.max(a.lastTradeTime, t.time);
    }
    if (t.seller && !t.seller.startsWith("pool:")) {
      const a = touch(t.seller);
      a.soldAmount += t.amount;
      a.soldUsd += usd;
      a.sellCount += 1;
      a.lastTradeTime = Math.max(a.lastTradeTime, t.time);
    }
  }
  return [...by.values()]
    .map((a) => {
      const avgEntry = a.boughtAmount > 0 && a.boughtUsd > 0 ? a.boughtUsd / a.boughtAmount : null;
      const avgExit = a.soldAmount > 0 && a.soldUsd > 0 ? a.soldUsd / a.soldAmount : null;
      const matchedSoldCost = avgEntry != null && a.soldAmount > 0 ? a.soldAmount * avgEntry : null;
      const realisedPnl = matchedSoldCost != null && a.soldUsd > 0 && a.buyCount > 0 && a.sellCount > 0 ? a.soldUsd - matchedSoldCost : null;
      const realisedPct = realisedPnl != null && matchedSoldCost != null && matchedSoldCost > 0 ? (realisedPnl / matchedSoldCost) * 100 : null;
      return {
        ...a,
        netAmount: a.boughtAmount - a.soldAmount,
        volumeUsd: a.boughtUsd + a.soldUsd,
        avgEntry,
        avgExit,
        realisedPnl,
        realisedPct,
        tradesCount: a.buyCount + a.sellCount,
      };
    })
    .sort((x, y) => y.volumeUsd - x.volumeUsd || y.tradesCount - x.tradesCount);
}

export type WindowStats = { buys: number; sells: number; buyVol: number; sellVol: number; buyers: number; sellers: number; change: number | null; trades: number };

/** Buys / sells, volume (in units of the asset) and distinct traders over the last `ms`. */
export function windowStats(trades: Trade[], ms: number, now = Date.now()): WindowStats {
  const w = trades.filter((t) => now - t.time <= ms);
  const buys = w.filter((t) => t.side === "buy");
  const sells = w.filter((t) => t.side === "sell");
  const people = (list: Trade[], who: "buyer" | "seller") => new Set(list.map((t) => t[who]).filter((x): x is string => !!x && !x.startsWith("pool:"))).size;
  // Change over the window: last trade price vs the first trade inside the window.
  const sorted = [...w].sort((a, b) => a.time - b.time);
  const change = sorted.length >= 2 && sorted[0].price > 0 ? ((sorted[sorted.length - 1].price - sorted[0].price) / sorted[0].price) * 100 : null;
  return {
    buys: buys.length,
    sells: sells.length,
    buyVol: buys.reduce((s, t) => s + t.amount, 0),
    sellVol: sells.reduce((s, t) => s + t.amount, 0),
    buyers: people(buys, "buyer"),
    sellers: people(sells, "seller"),
    change,
    trades: w.length,
  };
}

export function useWindows(trades: Trade[]) {
  return useMemo(() => {
    const now = Date.now();
    return {
      "5M": windowStats(trades, 5 * 60_000, now),
      "1H": windowStats(trades, 3600_000, now),
      "4H": windowStats(trades, 4 * 3600_000, now),
      "1D": windowStats(trades, 24 * 3600_000, now),
    } as const;
  }, [trades]);
}
