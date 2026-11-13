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
  time: number;
  side: "buy" | "sell";
  /** Amount of this asset traded. */
  amount: number;
  /** Price in the counter asset (XLM, or USDC for XLM itself). */
  price: number;
  counter: "XLM" | "USDC";
  buyer: string | null;
  seller: string | null;
  kind: "orderbook" | "liquidity_pool";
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

export function useTrades(code: string, issuer: string | null, contract: string | null) {
  const supported = !contract && (code === "XLM" || !!issuer);
  const isXlm = code === "XLM" && !issuer;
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
    const ctr = isXlm ? assetQuery("counter", "USDC", USDC_ISSUER) : assetQuery("counter", "XLM", null);
    const load = async () => {
      const out: Trade[] = [];
      let url: string | null = `${HORIZON}/trades?${base}&${ctr}&order=desc&limit=200`;
      let pages = 0;
      const since = Date.now() - 24 * 3600_000;
      try {
        while (url && pages < PAGES) {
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
              time: t,
              side: x.base_is_seller ? "sell" : "buy",
              amount,
              price: ctrAmt / amount,
              counter,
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
      if (!live) return;
      setCapped(pages >= PAGES && !!url);
      setTrades(out);
      setLoading(false);
    };
    setLoading(true);
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [code, issuer, contract, supported, isXlm, counter]);

  return { trades, loading, supported, capped, counter };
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
