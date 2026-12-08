import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateVaultTvlHistory, defindexRow, MIN_VAULT_TVL_USD } from "../src/vaults-list.js";
import type { DfVault } from "../src/defindex-catalog.js";
import type { VaultRow } from "@seidar/vaults";
import type { Db } from "../src/db.js";

const ADDR = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";

function vault(name: string, tvlUsd: number | null, totalBase = "1000000000"): DfVault {
  return {
    index: 0,
    address: ADDR,
    name,
    symbol: "X",
    legs: [
      {
        asset: ADDR,
        code: "USDC",
        decimals: 7,
        totalBase,
        idleBase: "0",
        investedBase: totalBase,
        priceUsd: tvlUsd == null ? null : 1,
        tvlUsd,
        strategies: [],
      },
    ],
    totalSupply: totalBase,
    tvlUsd,
    idleUsd: 0,
    feesBps: null,
    apyPct: 5,
    sharePrice: 1,
    updatedAt: 0,
  };
}

describe("vault listing", () => {
  it("lists funded vaults whatever their name looks like", () => {
    // Regression: a name heuristic once hid these real mainnet vaults.
    for (const name of ["BeansUsdcVault", "CashAbroadUSDC", "Demo vault", "TurboTestVault"]) {
      assert.ok(defindexRow(vault(name, 355_000)), name);
    }
  });

  it("drops dust, empty and unpriced vaults", () => {
    assert.equal(defindexRow(vault("Neko", MIN_VAULT_TVL_USD - 0.01)), null);
    assert.equal(defindexRow(vault("Neko", 0, "0")), null);
    assert.equal(defindexRow(vault("Neko", null)), null);
    assert.ok(defindexRow(vault("Neko", MIN_VAULT_TVL_USD)));
  });
});

type MockSnap = {
  id: number;
  protocol: string;
  vault_address: string;
  tvl_usd: number;
  apy_pct: number | null;
  created_at: string;
};

function makeMockDb(snaps: MockSnap[]): Db {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const upper = String(params[0] ?? "");
      const lower = String(params[1] ?? "");
      const proto = params[2] ? String(params[2]) : null;
      const limMatch = /LIMIT\s+(\d+)/i.exec(sql);
      const limit = limMatch ? Number(limMatch[1]) : 500;
      const filtered = snaps
        .filter((s) => s.created_at <= upper && s.created_at > lower && (!proto || s.protocol === proto))
        .sort((a, b) => (b.created_at === a.created_at ? b.id - a.id : b.created_at.localeCompare(a.created_at)))
        .slice(0, limit);
      return { rows: filtered as unknown as T[], rowCount: filtered.length };
    },
  };
}

function liveRows(count: number, tvlEach: number, apyEach = 8): VaultRow[] {
  return Array.from({ length: count }, (_, i) => ({
    protocol: i === 0 ? "sentora" : i === 1 ? "upshift" : "defindex",
    address: `VAULT_${i}`,
    name: `Vault ${i}`,
    symbol: `V${i}`,
    asset: ADDR,
    assetCode: "USDC",
    assetDecimals: 7,
    tvlUsd: tvlEach,
    apyPct: apyEach,
    apySource: "advertised",
    liquidityUsd: null,
    updatedAt: 0,
  }));
}

describe("aggregateVaultTvlHistory", () => {
  it("spans the full 7-day window even with >10,000 historical rows", async () => {
    const now = Date.parse("2026-12-08T21:30:00.000Z");
    const snaps: MockSnap[] = [];
    let id = 1;
    // 20 vaults × 72 batches/day × 8 days = 11,520 rows (would have been truncated on day 1 by LIMIT 6000)
    const start = now - 8 * 86400_000;
    for (let t = start; t <= now - 30 * 60_000; t += 20 * 60_000) {
      const daysElapsed = (t - start) / 86400_000;
      const perVault = 1000 + Math.floor(daysElapsed) * 100; // ramps 1000 -> 1700 over 7 days
      const at = new Date(t).toISOString();
      for (let v = 0; v < 20; v++) {
        snaps.push({
          id: id++,
          protocol: v === 0 ? "sentora" : v === 1 ? "upshift" : "defindex",
          vault_address: `VAULT_${v}`,
          tvl_usd: perVault,
          apy_pct: 6 + Math.floor(daysElapsed) * 0.25,
          created_at: at,
        });
      }
    }

    const current = liveRows(20, 1800, 9);
    const { tvlHistory, tvlChange1dPct } = await aggregateVaultTvlHistory(current, now, undefined, makeMockDb(snaps));

    assert.ok(tvlHistory.length >= 28, `expected >=28 points over 7d, got ${tvlHistory.length}`);
    const spanDays = (tvlHistory[tvlHistory.length - 1].t - tvlHistory[0].t) / 86400_000;
    assert.ok(spanDays >= 6.8 && spanDays <= 7.5, `expected ~7d span, got ${spanDays.toFixed(2)}d`);
    assert.equal(tvlHistory[tvlHistory.length - 1].v, 20 * 1800);
    assert.ok(tvlChange1dPct != null && tvlChange1dPct > 0, "expected positive 1d TVL change");
    assert.ok(current[0].tvlChange1dPct != null && current[0].flow1dUsd != null, "expected per-vault 1d deltas");
    assert.ok(current[0].tvlChange7dPct != null && current[0].tvlChange7dPct > 50, "expected per-vault 7d delta");
  });

  it("keeps past TVL points immutable as time advances and live TVL changes", async () => {
    const t1 = Date.parse("2026-12-08T19:00:00.000Z");
    const t2 = Date.parse("2026-12-08T21:45:00.000Z"); // same 18:00 UTC boundary
    const snaps: MockSnap[] = [];
    let id = 1;
    for (let t = Date.parse("2026-12-01T00:00:00.000Z"); t <= t1; t += 3600_000) {
      const at = new Date(t).toISOString();
      const val = 5000 + ((t / 3600_000) % 10) * 50;
      for (let v = 0; v < 5; v++) {
        snaps.push({
          id: id++,
          protocol: v === 0 ? "sentora" : v === 1 ? "upshift" : "defindex",
          vault_address: `VAULT_${v}`,
          tvl_usd: val,
          apy_pct: 5,
          created_at: at,
        });
      }
    }

    const r1 = await aggregateVaultTvlHistory(liveRows(5, 6000), t1, undefined, makeMockDb(snaps));

    // Add newer snapshots after 18:00 UTC and change live TVL dramatically
    for (const extra of [Date.parse("2026-12-08T20:00:00.000Z"), Date.parse("2026-12-08T21:00:00.000Z")]) {
      const at = new Date(extra).toISOString();
      for (let v = 0; v < 5; v++) {
        snaps.push({
          id: id++,
          protocol: v === 0 ? "sentora" : v === 1 ? "upshift" : "defindex",
          vault_address: `VAULT_${v}`,
          tvl_usd: 9999,
          apy_pct: 5,
          created_at: at,
        });
      }
    }

    const r2 = await aggregateVaultTvlHistory(liveRows(5, 12000), t2, undefined, makeMockDb(snaps));

    assert.equal(r1.tvlHistory.length, r2.tvlHistory.length);
    // Every historical point before the trailing live point must be byte-for-byte identical
    assert.deepEqual(r1.tvlHistory.slice(0, -1), r2.tvlHistory.slice(0, -1));
    assert.equal(r2.tvlHistory[r2.tvlHistory.length - 1].v, 5 * 12000);
  });

  it("ignores lone single-vault detail snapshots so they never cause fake TVL cliffs", async () => {
    const now = Date.parse("2026-12-08T20:00:00.000Z");
    const snaps: MockSnap[] = [
      // Lone single-vault snapshot 2 days ago (should be ignored because <40% of 10 vaults)
      { id: 1, protocol: "defindex", vault_address: "VAULT_0", tvl_usd: 1000, apy_pct: 5, created_at: "2026-12-06T11:00:00.000Z" },
      // Full 10-vault batch 1 day ago
      ...Array.from({ length: 10 }, (_, v) => ({
        id: 2 + v,
        protocol: v === 0 ? "sentora" : v === 1 ? "upshift" : "defindex",
        vault_address: `VAULT_${v}`,
        tvl_usd: 10_000,
        apy_pct: 7,
        created_at: "2026-12-07T17:00:00.000Z",
      })),
    ];

    const { tvlHistory } = await aggregateVaultTvlHistory(liveRows(10, 10_500), now, undefined, makeMockDb(snaps));
    assert.equal(tvlHistory.length, 2);
    assert.equal(tvlHistory[0].v, 100_000);
    assert.equal(tvlHistory[1].v, 105_000);
  });
});
