import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cacheSet } from "@seidar/cache";
import app from "../src/index.js";
import {
  decodeBlendNativeEvent,
  detectAtRiskExposure,
  detectDepegs,
  detectRateAndConfigShifts,
  detectVaultShifts,
  normalizeFollowedActivity,
  normalizeZenexTrades,
  parseVaultEvents,
  type BlendPoolMeta,
  type LendBaseline,
  type LendSnapshotItem,
  type VaultBaseline,
} from "../src/feed.js";
import type { ActivityItem } from "../src/activity.js";
import type { MarketAsset } from "../src/market.js";
import type { PoolAsset, PoolRow } from "../src/pools.js";

const G1 = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const G2 = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const POOL = "CAJJZSGMMM3PD7N33TAPHGBUGTB43OC73HVIK2L2G6BNGGGYOSSYBXBD";
const XLM_C = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
const USDC_C = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

const META: BlendPoolMeta = {
  pool: POOL,
  poolName: "Fixed Pool",
  tvlUsd: 1_000_000,
  reserves: new Map([
    [XLM_C, { code: "XLM", decimals: 7, priceUsd: 0.25, supplyApy: 2.4, borrowApy: 5.2, utilPct: 48 }],
    [USDC_C, { code: "USDC", decimals: 7, priceUsd: 1.0, supplyApy: 6.1, borrowApy: 9.8, utilPct: 74 }],
  ]),
};

describe("live feed", () => {
  it("decodes Blend V2 supply/borrow events and filters dust", () => {
    const now = Date.parse("2026-11-19T22:00:00Z");

    // 250,000 USDC supply -> large whale move (25% of pool TVL)
    const supply = decodeBlendNativeEvent(
      {
        id: "ev-1",
        pool: POOL,
        ledger: 1000,
        time: now,
        tx: "tx1",
        topics: ["supply_collateral", USDC_C, G1],
        value: [250_000n * 10_000_000n, 240_000n * 10_000_000n],
      },
      META,
    );
    assert.ok(supply && supply.kind === "lend");
    assert.equal(supply.action, "supply");
    assert.equal(supply.code, "USDC");
    assert.equal(supply.amount, 250_000);
    assert.equal(supply.usd, 250_000);
    assert.equal(supply.poolSharePct, 25);
    assert.equal(supply.large, true);
    assert.equal(supply.rateApy, 6.1);

    // 10 USDC borrow (< $50 dust) -> ignored
    const dust = decodeBlendNativeEvent(
      {
        id: "ev-dust",
        pool: POOL,
        ledger: 1001,
        time: now,
        tx: "tx-dust",
        topics: ["borrow", USDC_C, G1],
        value: [10n * 10_000_000n, 10n * 10_000_000n],
      },
      META,
    );
    assert.equal(dust, null);
  });

  it("decodes Blend V2 new_auction & fill_auction events with discount vs oracle", () => {
    const now = Date.parse("2026-11-19T22:05:00Z");
    const lotRaw = 10_000n * 10_000_000n; // 10,000 XLM (~$2,500 oracle)
    const bidRaw = 2_250n * 10_000_000n; // $2,250 USDC bid (~$0.225/XLM => 10% discount)

    const started = decodeBlendNativeEvent(
      {
        id: "ev-auc-1",
        pool: POOL,
        ledger: 1010,
        time: now,
        tx: "tx-auc-1",
        topics: ["new_auction", 0, G1],
        value: [50, { bid: { [USDC_C]: bidRaw }, block: 1010, lot: { [XLM_C]: lotRaw } }],
      },
      META,
    );
    assert.ok(started && started.kind === "liquidation");
    assert.equal(started.status, "started");
    assert.equal(started.auctionType, "liquidation");
    assert.equal(started.borrower, G1);
    assert.equal(started.lotCode, "XLM");
    assert.equal(started.lotAmount, 10_000);
    assert.equal(started.bidCode, "USDC");
    assert.equal(started.bidAmount, 2_250);
    assert.equal(started.impliedPrice, 0.225);
    assert.ok(Math.abs((started.discountPct ?? 0) - 10) < 1e-6);

    const filled = decodeBlendNativeEvent(
      {
        id: "ev-auc-2",
        pool: POOL,
        ledger: 1020,
        time: now + 60_000,
        tx: "tx-auc-2",
        topics: ["fill_auction", 0, G1],
        value: [G2, 100n, { bid: { [USDC_C]: bidRaw }, block: 1010, lot: { [XLM_C]: lotRaw } }],
      },
      META,
    );
    assert.ok(filled && filled.kind === "liquidation");
    assert.equal(filled.status, "filled");
    assert.equal(filled.filler, G2);
    assert.equal(filled.fillPct, 100);
  });

  it("decodes Blend V2 config events (set_status, queue_set_reserve)", () => {
    const now = Date.now();
    const st = decodeBlendNativeEvent(
      {
        id: "ev-cfg-1",
        pool: POOL,
        ledger: 1030,
        time: now,
        tx: "tx-cfg-1",
        topics: ["set_status", G1],
        value: 2,
      },
      META,
    );
    assert.ok(st && st.kind === "config");
    assert.equal(st.change, "status");
    assert.match(st.summary, /On ice/i);

    const res = decodeBlendNativeEvent(
      {
        id: "ev-cfg-2",
        pool: POOL,
        ledger: 1031,
        time: now,
        tx: "tx-cfg-2",
        topics: ["queue_set_reserve", G1],
        value: [XLM_C, { c_factor: 7_500_000 }],
      },
      META,
    );
    assert.ok(res && res.kind === "config");
    assert.equal(res.change, "collateral_factor");
    assert.equal(res.code, "XLM");
    assert.match(res.detail, /75% LTV/);
  });

  it("detects rate & utilization shifts and pool config diffs vs baseline", () => {
    const now = Date.now();
    const prevItem: LendSnapshotItem = {
      protocol: "blend",
      pool: POOL,
      poolName: "Fixed Pool",
      code: "USDC",
      supplyApy: 2.1,
      borrowApy: 4.0,
      utilPct: 55,
      suppliedUsd: 500_000,
      borrowedUsd: 275_000,
      ltvPct: 80,
      poolStatus: 0,
    };
    const prev: LendBaseline = {
      at: now - 20 * 60_000,
      items: { [`blend:${POOL}:USDC`]: prevItem },
    };
    const current: LendSnapshotItem[] = [
      { ...prevItem, supplyApy: 8.8, borrowApy: 11.2, utilPct: 93, ltvPct: 75, poolStatus: 2 },
    ];

    const { rateShifts, configDiffs } = detectRateAndConfigShifts(current, prev, now);
    assert.ok(rateShifts.some((r) => r.metric === "borrow_apr" && r.prevRate === 4.0 && r.nextRate === 11.2 && r.utilPct === 93));
    assert.ok(configDiffs.some((c) => c.change === "status"));
    assert.ok(configDiffs.some((c) => c.change === "collateral_factor" && c.code === "USDC"));
  });

  it("detects stablecoin depegs and Blend oracle vs market spot gaps", () => {
    const now = Date.now();
    const marketAssets: MarketAsset[] = [
      {
        id: "USDC",
        code: "USDC",
        issuer: G2,
        contract: USDC_C,
        name: "USDC",
        domain: "centre.io",
        icon: null,
        cats: ["stable"],
        price: 0.991,
        priceSource: "market",
        change24h: -0.9,
        change7d: null,
        spark: [],
        supply: 50_000_000,
        marketCap: 50_000_000,
        volume7d: null,
        holders: null,
      },
      {
        id: "XLM",
        code: "XLM",
        issuer: null,
        contract: XLM_C,
        name: "Stellar Lumens",
        domain: null,
        icon: null,
        cats: ["major"],
        price: 0.25,
        priceSource: "market",
        change24h: 1,
        change7d: null,
        spark: [],
        supply: 1_000_000_000,
        marketCap: 250_000_000,
        volume7d: null,
        holders: null,
      },
    ];
    const blendAssets: PoolAsset[] = [
      {
        pool: POOL,
        poolName: "Fixed Pool",
        protocol: "blend",
        code: "XLM",
        supplyApy: 1,
        borrowApy: 2,
        ltvPct: 75,
        supFillPct: 50,
        borFillPct: 40,
        canCollateral: true,
        canBorrow: true,
        suppliedUsd: 200_000,
        priceUsd: 0.238, // 4.8% below spot
      },
    ];

    const depegs = detectDepegs(marketAssets, blendAssets, now);
    assert.equal(depegs.length, 2);
    assert.equal(depegs[0].mode, "stable_peg");
    assert.equal(depegs[1].mode, "oracle_gap");
    assert.equal(depegs[1].code, "XLM");
  });

  it("parses vault deposits/withdrawals and detects share price jumps", () => {
    const now = Date.now();
    const parsed = parseVaultEvents(
      [
        {
          id: "v1",
          topic_0: "deposit",
          topics: [G1, G1],
          data: "{assets: 100000000000, shares: 95000000000}", // 10,000 USDC
          tx_hash: "txv1",
          ledger_closed_at: "2026-11-19T22:10:00Z",
        },
        {
          id: "v2",
          topic_0: "WITHDRAW",
          topics: ["total"],
          data: `{amount: 2000000000, owner: ${G2}}`, // 200 USDC
          tx_hash: "txv2",
          ledger_closed_at: "2026-11-19T22:12:00Z",
        },
      ],
      {
        protocol: "defindex",
        address: "CDEF",
        name: "USDC Vault",
        assetCode: "USDC",
        assetDecimals: 7,
        tvlUsd: 200_000,
        sharePrice: 1.05,
      },
      1.0,
    );
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].action, "deposit");
    assert.equal(parsed[0].usd, 10_000);
    assert.equal(parsed[0].large, true);
    assert.equal(parsed[1].action, "withdraw");
    assert.equal(parsed[1].account, G2);
    assert.equal(parsed[1].usd, 200);
    assert.equal(parsed[1].large, false);

    const prevV: VaultBaseline = {
      at: now - 35 * 60_000,
      items: { CDEF: { protocol: "defindex", address: "CDEF", name: "USDC Vault", assetCode: "USDC", sharePrice: 1.0, tvlUsd: 100_000 } },
    };
    const shifts = detectVaultShifts(
      [{ protocol: "defindex", address: "CDEF", name: "USDC Vault", assetCode: "USDC", sharePrice: 1.02, tvlUsd: 140_000 }],
      prevV,
      now,
    );
    assert.ok(shifts.some((s) => s.action === "share_price" && Math.abs((s.deltaPct ?? 0) - 2) < 1e-6));
    assert.ok(shifts.some((s) => s.action === "tvl_shift" && s.usd === 40_000));
  });

  it("normalizes Zenex perps trades and detects Blend/Zenex at-risk exposure", () => {
    const txMap = new Map([["txz1", G1]]);
    const perps = normalizeZenexTrades(
      [
        { id: "z1", market: "XLM/USD", side: "long", kind: "increase", price: 0.25, notional: 26_200, at: "2026-11-19T22:15:00Z", tx: "txz1" },
        { id: "z2", market: "XLM/USD", side: "short", kind: "liquidation", price: 0.252, notional: 8_000, account: G2, at: "2026-11-19T22:14:00Z", tx: "txz2" },
      ],
      txMap,
    );
    assert.equal(perps.length, 2);
    assert.equal(perps[0].action, "open");
    assert.equal(perps[0].account, G1);
    assert.equal(perps[1].action, "liquidated");
    assert.equal(perps[1].account, G2);

    const rows: PoolRow[] = [
      {
        collateral: "XLM",
        debt: "USDC",
        supplyApy: 2,
        borrowApy: 8,
        maxLev: "3.0x",
        ltv: 0.75,
        marketSizeUsd: 2_000_000,
        withdrawableUsd: 500_000,
        protocol: "blend",
        protocolLabel: "Blend",
        pool: POOL,
        poolName: "Fixed Pool",
        poolSupplied: 2_000_000,
        poolBorrowed: 1_200_000,
        cats: ["leverage"],
        source: "blend-sdk",
        available: true,
      },
    ];
    const assets: PoolAsset[] = [
      {
        pool: POOL,
        poolName: "Fixed Pool",
        protocol: "blend",
        code: "XLM",
        supplyApy: 2,
        borrowApy: 8,
        ltvPct: 75,
        supFillPct: 50,
        borFillPct: 60,
        canCollateral: true,
        canBorrow: true,
        suppliedUsd: 2_000_000,
      },
    ];
    const risks = detectAtRiskExposure(
      rows,
      assets,
      { market: { id: "xlm-usd", symbol: "XLM/USD" }, openInterest: { long: 80_000, short: 20_000 }, netRate1h: { long: { net: -0.004 }, short: { net: 0.004 } } },
      Date.now(),
    );
    assert.equal(risks.length, 2);
    assert.equal(risks[0].venue, "blend");
    assert.equal(risks[1].venue, "zenex");
  });

  it("GET /feed returns cached live payload cleanly", async () => {
    await cacheSet(
      "feed:live:v2",
      {
        updatedAt: 1_700_000_000_000,
        events: [
          {
            kind: "spike",
            id: "spike:xlm:test",
            time: 1_700_000_000_000,
            code: "XLM",
            issuer: null,
            contract: null,
            icon: null,
            price: 0.25,
            changePct: 6.5,
            windowMin: 15,
            marketCap: 7_000_000_000,
          },
        ],
        prices: { XLM: 0.25, USDC: 1 },
      },
      25_000,
    );
    const res = await app.request("/feed");
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; events: unknown[] };
    assert.equal(body.ok, true);
    assert.ok(Array.isArray(body.events));
    assert.equal(body.events.length, 1);
  });

  it("normalizes followed-wallet activity while dropping noisy swaps and micro-dust", () => {
    const rows: ActivityItem[] = [
      {
        id: "op-swap",
        at: "2026-11-19T22:20:00Z",
        hash: "tx-swap",
        ok: true,
        kind: "swap",
        action: "Swap",
        protocol: "Soroswap",
        counterparty: null,
        legs: [
          { code: "XLM", issuer: null, amount: 1000, dir: "out" },
          { code: "USDC", issuer: "GUSDC", amount: 250, dir: "in" },
        ],
        feeXlm: 0.01,
      },
      {
        id: "op-dust",
        at: "2026-11-19T22:19:00Z",
        hash: "tx-dust",
        ok: true,
        kind: "transfer",
        action: "Receive",
        protocol: null,
        counterparty: G2,
        legs: [{ code: "USDC", issuer: "GUSDC", amount: 0.25, dir: "in" }],
        feeXlm: null,
      },
      {
        id: "op-fail",
        at: "2026-11-19T22:18:00Z",
        hash: "tx-fail",
        ok: false,
        kind: "position",
        action: "Supply",
        protocol: "Blend Pool",
        counterparty: POOL,
        legs: [{ code: "XLM", issuer: null, amount: 5000, dir: "out" }],
        feeXlm: 0.02,
      },
      {
        id: "op-trust",
        at: "2026-11-19T22:17:00Z",
        hash: "tx-trust",
        ok: true,
        kind: "other",
        action: "Trustline",
        protocol: null,
        counterparty: null,
        legs: [],
        feeXlm: 0.01,
      },
      {
        id: "op-lend",
        at: "2026-11-19T22:16:00Z",
        hash: "tx-lend",
        ok: true,
        kind: "position",
        action: "Supply",
        protocol: "Blend Fixed Pool",
        counterparty: POOL,
        legs: [{ code: "XLM", issuer: null, amount: 20_000, dir: "out" }],
        feeXlm: 0.02,
      },
      {
        id: "op-send",
        at: "2026-11-19T22:15:00Z",
        hash: "tx-send",
        ok: true,
        kind: "transfer",
        action: "Send",
        protocol: null,
        counterparty: G2,
        legs: [{ code: "USDC", issuer: "GUSDC", amount: 150, dir: "out" }],
        feeXlm: 0.01,
      },
    ];

    const out = normalizeFollowedActivity(G1, rows, { XLM: 0.25, USDC: 1 });
    assert.equal(out.length, 2);
    assert.equal(out[0].kind, "followed_move");
    assert.equal(out[0].action, "Supply");
    assert.equal(out[0].tokenCode, "XLM");
    assert.equal(out[0].amountUsd, 5000);
    assert.equal(out[0].href, "/earn/lending&borrow");
    assert.equal(out[1].action, "Send");
    assert.equal(out[1].amountUsd, 150);
  });
});
