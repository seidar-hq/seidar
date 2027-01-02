// Token activity endpoints: top asset holders from Stellar Index enriched with Stellar Expert
// directory labels (exchanges, anchors, custodians, issuers), plus per-wallet hover summaries.

import { withCache } from "@seidar/cache";
import { getActivity } from "./activity.js";
import { getBalances } from "./balances.js";
import { directory } from "./discover.js";
import { getMarketAssets, type MarketAsset } from "./market.js";
import { horizonUrl } from "./net.js";
import { livePrices } from "./prices.js";
import { stellarIndex } from "./stellar-index.js";

const ASSET_ID_RE = /^(?:native|[A-Za-z0-9]{1,12}-G[A-Z2-7]{55}|C[A-Z2-7]{55})$/;
const G_ADDR_RE = /^G[A-Z2-7]{55}$/;
const TEN_MINUTES_MS = 10 * 60_000;

export type TokenHolder = {
  rank: number;
  address: string;
  balance: number;
  pct: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
};

export type AssetHoldersResponse = {
  ok: true;
  asset: string;
  holderCount: number | null;
  totalSupply: number | null;
  holders: TokenHolder[];
};

type RawHolder = { account_id?: string; balance?: string | number };

const XLM_SAC = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

function normalizeAssetParam(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if (up === "XLM" || up === "NATIVE" || up === XLM_SAC || up === `XLM:${XLM_SAC}` || up === `XLM-${XLM_SAC}`) {
    return "native";
  }
  const normalized = s.includes(":") ? s.replace(":", "-") : s;
  return ASSET_ID_RE.test(normalized) ? normalized : null;
}

function parseStroops(raw: string | number | undefined): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw / 1e7 : 0;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return 0;
  // Convert 7-decimal stroop strings cleanly without overflowing MAX_SAFE_INTEGER.
  const padded = raw.padStart(8, "0");
  const whole = padded.slice(0, -7);
  const frac = padded.slice(-7);
  const n = Number(`${whole}.${frac}`);
  return Number.isFinite(n) ? n : 0;
}

/** Top 100 holders + funded holder count for any Stellar asset, cached for 10 min. */
export async function assetHolders(rawAsset: string): Promise<{ status: number; body: AssetHoldersResponse | { ok: false; error: string } }> {
  const asset = normalizeAssetParam(rawAsset);
  if (!asset) return { status: 400, body: { ok: false, error: "invalid asset" } };

  const cached = await withCache<AssetHoldersResponse>(
    `asset:holders:v1:${asset}`,
    TEN_MINUTES_MS,
    async () => {
      const [holdersData, supplyData] = await Promise.all([
        stellarIndex(`/assets/${encodeURIComponent(asset)}/holders?limit=100`),
        stellarIndex(`/assets/${encodeURIComponent(asset)}/supply`).catch(() => ({})),
      ]);

      const rawHolders = Array.isArray(holdersData.holders) ? (holdersData.holders as RawHolder[]) : [];
      const holderCount = Number.isFinite(Number(holdersData.holder_count)) ? Number(holdersData.holder_count) : null;
      const rawSupply =
        (supplyData as { total_supply?: string | number }).total_supply ??
        (supplyData as { circulating_supply?: string | number }).circulating_supply;
      const totalSupply = rawSupply != null ? parseStroops(rawSupply) : null;

      const addrs = rawHolders
        .map((h) => h.account_id ?? "")
        .filter((a) => G_ADDR_RE.test(a));
      const labels = addrs.length ? await directory(addrs).catch(() => new Map()) : new Map();

      const holders: TokenHolder[] = rawHolders
        .filter((h): h is { account_id: string; balance?: string | number } => typeof h.account_id === "string" && h.account_id.length > 0)
        .map((h, i) => {
          const bal = parseStroops(h.balance);
          const dir = labels.get(h.account_id);
          return {
            rank: i + 1,
            address: h.account_id,
            balance: bal,
            pct: totalSupply && totalSupply > 0 ? (bal / totalSupply) * 100 : null,
            label: dir?.name ?? null,
            domain: dir?.domain ?? null,
            tags: Array.isArray(dir?.tags) ? dir.tags : [],
          };
        });

      return { ok: true, asset, holderCount, totalSupply: totalSupply && totalSupply > 0 ? totalSupply : null, holders };
    },
    { swr: true },
  ).catch(() => null);

  if (!cached?.value) {
    return { status: 200, body: { ok: true, asset, holderCount: null, totalSupply: null, holders: [] } };
  }
  return { status: 200, body: cached.value };
}

/** Batch directory labels for wallet addresses (used by asset Traders & Trades tabs). */
export async function lookupDirectory(rawAddresses: string): Promise<Record<string, { label: string | null; domain: string | null; tags: string[] }>> {
  const unique = [...new Set(rawAddresses.split(",").map((s) => s.trim()).filter((a) => G_ADDR_RE.test(a)))].slice(0, 80);
  if (!unique.length) return {};
  const map = await directory(unique).catch(() => new Map());
  const out: Record<string, { label: string | null; domain: string | null; tags: string[] }> = {};
  for (const [addr, info] of map.entries()) {
    out[addr] = {
      label: info.name ?? null,
      domain: info.domain ?? null,
      tags: Array.isArray(info.tags) ? info.tags : [],
    };
  }
  return out;
}

const CIRCLE_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USD_STABLES = new Set(["USDC", "PYUSD", "USDX", "USDGLO", "YUSDC"]);
const FIVE_MINUTES_MS = 5 * 60_000;

export type WalletBiggestWin = { code: string; issuer: string | null; pnlUsd: number };
export type WalletHoverSummary = {
  ok: true;
  address: string;
  holdingsUsd: number | null;
  pnlUsd: number | null;
  winRate: number | null;
  avgHoldTimeMs: number | null;
  biggestWins: WalletBiggestWin[];
};

type HorizonAccountTrade = {
  id?: string;
  ledger_close_time?: string;
  base_account?: string;
  counter_account?: string;
  base_amount?: string;
  counter_amount?: string;
  base_asset_type?: string;
  base_asset_code?: string;
  base_asset_issuer?: string;
  counter_asset_type?: string;
  counter_asset_code?: string;
  counter_asset_issuer?: string;
  base_is_seller?: boolean;
};

type SwapLeg = { code: string; issuer: string | null; amount: number };
type NormSwap = { time: number; sold: SwapLeg[]; bought: SwapLeg[] };

type TokenLot = {
  code: string;
  issuer: string | null;
  qty: number;
  costUsd: number;
  weightedEntryMs: number;
  realizedPnl: number;
  closedWins: number;
  closedLosses: number;
  holdTimes: number[];
};

function parseHorizonAsset(type?: string, code?: string, issuer?: string): { code: string; issuer: string | null } {
  if (type === "native") return { code: "XLM", issuer: null };
  return { code: (code ?? "?").toUpperCase(), issuer: issuer ?? null };
}

/** Per-wallet summary for the token-page hover card: holdings, PnL, win rate, avg hold time, biggest wins. */
export async function assetWalletSummary(
  rawAddress: string,
): Promise<{ status: number; body: WalletHoverSummary | { ok: false; error: string } }> {
  const address = rawAddress.trim();
  if (!G_ADDR_RE.test(address)) return { status: 400, body: { ok: false, error: "invalid address" } };

  const cached = await withCache<WalletHoverSummary>(
    `asset:wallet-summary:v1:${address}`,
    FIVE_MINUTES_MS,
    async () => {
      const [balRes, marketRes, spotRes, horizonTradesRes, activityRes] = await Promise.all([
        getBalances(address).catch(() => null),
        getMarketAssets().catch(() => null),
        livePrices(["XLM", "USDC", "EURC", "AQUA", "BLND", "BTC", "ETH", "SOL", "PYUSD", "USDX"]).catch(() => ({
          prices: {} as Record<string, number | null>,
        })),
        fetch(`${horizonUrl()}/accounts/${address}/trades?order=desc&limit=200`, {
          signal: AbortSignal.timeout(12_000),
        })
          .then(async (r) => (r.ok ? ((await r.json()) as { _embedded?: { records?: HorizonAccountTrade[] } }) : null))
          .catch(() => null),
        getActivity(address, "swaps").catch(() => null),
      ]);

      const marketAssets: MarketAsset[] =
        marketRes?.status === 200 && marketRes.body.ok && "assets" in marketRes.body ? marketRes.body.assets : [];
      const spotPrices = spotRes?.prices ?? {};

      const marketById = new Map<string, MarketAsset>();
      for (const m of marketAssets) {
        const key = m.code === "XLM" && !m.issuer ? "XLM:" : `${m.code.toUpperCase()}:${m.issuer ?? ""}`;
        marketById.set(key, m);
      }

      const priceOf = (code: string, issuer: string | null, listed = false): number | null => {
        const c = code.toUpperCase();
        const key = c === "XLM" && !issuer ? "XLM:" : `${c}:${issuer ?? ""}`;
        const m = marketById.get(key);
        if (m?.price != null && Number.isFinite(m.price) && m.price > 0) return m.price;
        if (c === "XLM" && !issuer) {
          const xlm = spotPrices.XLM;
          return xlm != null && xlm > 0 ? xlm : null;
        }
        if (c === "USDC" && issuer === CIRCLE_USDC_ISSUER) {
          return spotPrices.USDC ?? 1;
        }
        if (m || listed) {
          if (USD_STABLES.has(c)) return 1;
          const sp = spotPrices[c];
          if (sp != null && sp > 0) return sp;
        }
        return null;
      };

      let holdingsUsd: number | null = null;
      if (balRes?.ok) {
        let total = 0;
        for (const b of balRes.balances) {
          const px = priceOf(b.code, b.issuer, (b as { listed?: boolean }).listed);
          if (px != null && b.balance > 0) total += b.balance * px;
        }
        holdingsUsd = total;
      }

      const swaps: NormSwap[] = [];
      const hRecs = horizonTradesRes?._embedded?.records ?? [];
      for (const r of hRecs) {
        if (r.base_account === address && r.counter_account === address) continue;
        const time = r.ledger_close_time ? Date.parse(r.ledger_close_time) : NaN;
        const baseAmt = Number(r.base_amount);
        const ctrAmt = Number(r.counter_amount);
        if (!Number.isFinite(time) || !(baseAmt > 0) || !(ctrAmt > 0)) continue;

        const base = parseHorizonAsset(r.base_asset_type, r.base_asset_code, r.base_asset_issuer);
        const ctr = parseHorizonAsset(r.counter_asset_type, r.counter_asset_code, r.counter_asset_issuer);

        let addressSoldBase: boolean;
        if (r.base_account === address) addressSoldBase = !!r.base_is_seller;
        else if (r.counter_account === address) addressSoldBase = !r.base_is_seller;
        else continue;

        swaps.push({
          time,
          sold: [addressSoldBase ? { ...base, amount: baseAmt } : { ...ctr, amount: ctrAmt }],
          bought: [addressSoldBase ? { ...ctr, amount: ctrAmt } : { ...base, amount: baseAmt }],
        });
      }

      const actItems =
        activityRes?.status === 200 && activityRes.body.ok && "items" in activityRes.body && Array.isArray(activityRes.body.items)
          ? activityRes.body.items
          : [];
      for (const it of actItems) {
        if (!it.ok || it.kind !== "swap") continue;
        if (it.protocol === "Stellar DEX" && hRecs.length > 0) continue;
        const time = Date.parse(it.at);
        if (!Number.isFinite(time)) continue;
        const sold = it.legs.filter((l) => l.dir === "out" && l.amount > 0).map((l) => ({ code: l.code.toUpperCase(), issuer: l.issuer, amount: l.amount }));
        const bought = it.legs.filter((l) => l.dir === "in" && l.amount > 0).map((l) => ({ code: l.code.toUpperCase(), issuer: l.issuer, amount: l.amount }));
        if (sold.length && bought.length) swaps.push({ time, sold, bought });
      }

      swaps.sort((a, b) => a.time - b.time);

      const lots = new Map<string, TokenLot>();
      const getLot = (code: string, issuer: string | null) => {
        const key = code === "XLM" && !issuer ? "XLM:" : `${code}:${issuer ?? ""}`;
        let lot = lots.get(key);
        if (!lot) {
          lot = { code, issuer, qty: 0, costUsd: 0, weightedEntryMs: 0, realizedPnl: 0, closedWins: 0, closedLosses: 0, holdTimes: [] };
          lots.set(key, lot);
        }
        return lot;
      };

      const isUsdStable = (code: string, issuer: string | null) =>
        USD_STABLES.has(code) && (issuer === CIRCLE_USDC_ISSUER || marketById.has(`${code}:${issuer ?? ""}`));

      const legsUsd = (legs: SwapLeg[]): number | null => {
        let sum = 0;
        for (const l of legs) {
          const px = priceOf(l.code, l.issuer);
          if (px == null) return null;
          sum += l.amount * px;
        }
        return sum;
      };

      let evaluatedEdges = 0;
      let positiveEdges = 0;
      let edgeSumUsd = 0;
      const edgeWinsByToken = new Map<string, WalletBiggestWin>();

      for (const s of swaps) {
        const soldUsd = legsUsd(s.sold);
        const boughtUsd = legsUsd(s.bought);
        if (soldUsd != null && boughtUsd != null) {
          const edge = boughtUsd - soldUsd;
          evaluatedEdges++;
          edgeSumUsd += edge;
          if (edge > 0) {
            positiveEdges++;
            const primary = s.bought.find((l) => !isUsdStable(l.code, l.issuer)) ?? s.bought[0];
            if (primary) {
              const k = primary.code === "XLM" && !primary.issuer ? "XLM:" : `${primary.code}:${primary.issuer ?? ""}`;
              const prev = edgeWinsByToken.get(k);
              edgeWinsByToken.set(k, {
                code: primary.code,
                issuer: primary.issuer,
                pnlUsd: (prev?.pnlUsd ?? 0) + edge,
              });
            }
          }
        }

        const spentUsd = soldUsd ?? boughtUsd;
        const proceedsUsd = boughtUsd ?? soldUsd;

        if (proceedsUsd != null && proceedsUsd > 0) {
          const nonStableSold = s.sold.filter((l) => !isUsdStable(l.code, l.issuer));
          const soldTotalForWeight = soldUsd && soldUsd > 0 ? soldUsd : null;
          for (const leg of nonStableSold) {
            const lot = getLot(leg.code, leg.issuer);
            if (!(lot.qty > 1e-9)) continue;
            const px = priceOf(leg.code, leg.issuer);
            const share =
              nonStableSold.length === 1
                ? 1
                : soldTotalForWeight && px != null
                  ? Math.min(1, (leg.amount * px) / soldTotalForWeight)
                  : 1 / nonStableSold.length;
            const legProceeds = proceedsUsd * share;
            const matched = Math.min(leg.amount, lot.qty);
            const basis = (matched / lot.qty) * lot.costUsd;
            const matchedProceeds = (matched / leg.amount) * legProceeds;
            const tradePnl = matchedProceeds - basis;
            lot.realizedPnl += tradePnl;
            lot.holdTimes.push(Math.max(0, s.time - lot.weightedEntryMs));
            if (tradePnl > 0) lot.closedWins++;
            else lot.closedLosses++;
            lot.qty -= matched;
            lot.costUsd -= basis;
          }
        }

        if (spentUsd != null && spentUsd > 0) {
          const nonStableBought = s.bought.filter((l) => !isUsdStable(l.code, l.issuer));
          const boughtTotalForWeight = boughtUsd && boughtUsd > 0 ? boughtUsd : null;
          for (const leg of nonStableBought) {
            const lot = getLot(leg.code, leg.issuer);
            const px = priceOf(leg.code, leg.issuer);
            const share =
              nonStableBought.length === 1
                ? 1
                : boughtTotalForWeight && px != null
                  ? Math.min(1, (leg.amount * px) / boughtTotalForWeight)
                  : 1 / nonStableBought.length;
            const legCost = spentUsd * share;
            const nextQty = lot.qty + leg.amount;
            lot.weightedEntryMs = nextQty > 0 ? (lot.qty * lot.weightedEntryMs + leg.amount * s.time) / nextQty : s.time;
            lot.qty = nextQty;
            lot.costUsd += legCost;
          }
        }
      }

      let lotPnlTotal = 0;
      let hasLotSignal = false;
      let closedWins = 0;
      let closedLosses = 0;
      const allHoldTimes: number[] = [];
      const winsList: WalletBiggestWin[] = [];

      for (const lot of lots.values()) {
        closedWins += lot.closedWins;
        closedLosses += lot.closedLosses;
        allHoldTimes.push(...lot.holdTimes);
        const px = priceOf(lot.code, lot.issuer);
        const unrealized = lot.qty > 1e-9 && lot.costUsd > 0 && px != null ? lot.qty * px - lot.costUsd : 0;
        const tokenPnl = lot.realizedPnl + unrealized;
        if (lot.closedWins + lot.closedLosses > 0 || (lot.qty > 1e-9 && lot.costUsd > 0 && px != null)) {
          hasLotSignal = true;
          lotPnlTotal += tokenPnl;
        }
        if (tokenPnl > 0.01) {
          winsList.push({ code: lot.code, issuer: lot.issuer, pnlUsd: tokenPnl });
        }
      }

      const closedTotal = closedWins + closedLosses;
      const pnlUsd = hasLotSignal ? lotPnlTotal : evaluatedEdges > 0 ? edgeSumUsd : null;
      const winRate =
        closedTotal > 0 ? (closedWins / closedTotal) * 100 : evaluatedEdges > 0 ? (positiveEdges / evaluatedEdges) * 100 : null;
      const avgHoldTimeMs =
        allHoldTimes.length > 0 ? allHoldTimes.reduce((s, x) => s + x, 0) / allHoldTimes.length : null;

      winsList.sort((a, b) => b.pnlUsd - a.pnlUsd);
      const fallbackWins = [...edgeWinsByToken.values()].filter((w) => w.pnlUsd > 0.01).sort((a, b) => b.pnlUsd - a.pnlUsd);
      const biggestWins = (winsList.length ? winsList : fallbackWins).slice(0, 4);

      return {
        ok: true,
        address,
        holdingsUsd,
        pnlUsd,
        winRate,
        avgHoldTimeMs,
        biggestWins,
      };
    },
    { swr: true },
  ).catch(() => null);

  if (!cached?.value) {
    return {
      status: 200,
      body: { ok: true, address, holdingsUsd: null, pnlUsd: null, winRate: null, avgHoldTimeMs: null, biggestWins: [] },
    };
  }
  return { status: 200, body: cached.value };
}
