import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Db } from "../src/db.js";
import { decodeLendingSiEvents } from "../src/lending-activity.js";
import { getLendSnapshots, recordLendSnapshotBatch, type LendSnapshotRowInput } from "../src/lending-snapshots.js";
import { buildXoxnoMultiplyClose } from "../src/lending.js";

describe("lending snapshots (D1 + Postgres parity)", () => {
  it("chunks inserts under D1's 100-bind-param limit and dedupes within 55 minutes", async () => {
    const queries: { sql: string; params: unknown[] }[] = [];
    let recentCount = 0;
    const db: Db = {
      async query<T>(sql: string, params: unknown[] = []) {
        queries.push({ sql, params });
        if (sql.includes("SELECT COUNT(*)")) {
          return { rows: [{ cnt: recentCount }] as unknown as T[], rowCount: 1 };
        }
        return { rows: [] as T[], rowCount: 0 };
      },
    };

    const rows: LendSnapshotRowInput[] = Array.from({ length: 14 }, (_, i) => ({
      protocol: "blend",
      pool: `C${"A".repeat(54)}${String(i).slice(0, 1).replace(/\d/, "B")}`,
      asset: `C${"C".repeat(55)}`,
      supplyApy: 4.5,
      borrowApy: 6.2,
      blndSupplyApr: 1.1,
      blndBorrowApr: 0.4,
      suppliedUsd: 100_000,
      borrowedUsd: 40_000,
      availableUsd: 60_000,
      utilPct: 40,
      priceUsd: 1,
    }));

    const res = await recordLendSnapshotBatch(rows, db);
    assert.equal(res.skipped, false);
    assert.equal(res.written, 14);

    const inserts = queries.filter((q) => q.sql.includes("INSERT INTO lending_snapshots"));
    assert.equal(inserts.length, 3); // 6 + 6 + 2 rows
    for (const ins of inserts) {
      assert.ok(ins.params.length <= 78, `expected <=78 params for D1 safety, got ${ins.params.length}`);
    }

    // Second run within dedupe window should skip
    recentCount = 10;
    const res2 = await recordLendSnapshotBatch(rows, db);
    assert.equal(res2.skipped, true);
    assert.equal(res2.written, 0);
  });

  it("returns ascending snapshot points and rejects invalid protocols", async () => {
    const bad = await getLendSnapshots("invalid", "C" + "A".repeat(55), "C" + "B".repeat(55), 30);
    assert.equal(bad.status, 400);

    const db: Db = {
      async query<T>() {
        return {
          rows: [
            {
              supply_apy: 5.5,
              borrow_apy: 7.2,
              blnd_supply_apr: 0.9,
              blnd_borrow_apr: 0.2,
              supplied_usd: 250_000,
              borrowed_usd: 120_000,
              available_usd: 130_000,
              util_pct: 48,
              price_usd: 1,
              created_at: "2026-12-25T16:00:00.000Z",
            },
            {
              supply_apy: 5.1,
              borrow_apy: 6.8,
              blnd_supply_apr: 0.8,
              blnd_borrow_apr: 0.2,
              supplied_usd: 240_000,
              borrowed_usd: 110_000,
              available_usd: 130_000,
              util_pct: 45.8,
              price_usd: 1,
              created_at: "2026-12-25T15:00:00.000Z",
            },
          ] as unknown as T[],
          rowCount: 2,
        };
      },
    };
    const ok = await getLendSnapshots("blend", "C" + "A".repeat(55), "C" + "B".repeat(55), 30, db);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
    const pts = (ok.body as { points: { t: number; supplyApy: number }[] }).points;
    assert.equal(pts.length, 2);
    assert.ok(pts[0].t < pts[1].t, "points should be returned in ascending chronological order");
    assert.equal(pts[0].supplyApy, 5.1);
    assert.equal(pts[1].supplyApy, 5.5);
  });
});

describe("lending activity decoding", () => {
  const USDC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
  const XLM = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
  const USER = "GDL75P3L66X2Q2Z73E36T6T7V6T7V6T7V6T7V6T7V6T7V6T7V6T7AAAA";

  it("decodes Blend supply_collateral, borrow, repay, and filters by asset", () => {
    const meta = new Map([
      [USDC, { contract: USDC, code: "USDC", decimals: 7, priceUsd: 1 }],
      [XLM, { contract: XLM, code: "XLM", decimals: 7, priceUsd: 0.12 }],
    ]);
    const events = decodeLendingSiEvents(
      [
        {
          topic_0: "supply_collateral",
          topics: ["supply_collateral", XLM, USER],
          data: "[10000000000, 9500000000]",
          tx_hash: "tx1",
          close_time: "2026-12-25T12:00:00Z",
        },
        {
          topic_0: "borrow",
          topics: ["borrow", USDC, USER],
          data: "[500000000, 480000000]",
          tx_hash: "tx2",
          close_time: "2026-12-25T12:01:00Z",
        },
      ],
      "blend",
      meta,
      new Set([USDC]),
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "borrow");
    assert.equal(events[0].account, USER);
    assert.equal(events[0].legs[0].code, "USDC");
    assert.equal(events[0].legs[0].amount, 50);
    assert.equal(events[0].usd, 50);
  });
});

describe("buildXoxnoMultiplyClose validation", () => {
  it("rejects missing wallet, invalid accountId, or identical collateral/debt", async () => {
    const r1 = await buildXoxnoMultiplyClose({ from: "bad" });
    assert.equal(r1.body.ok, false);

    const r2 = await buildXoxnoMultiplyClose({
      from: "GDL75P3L66X2Q2Z73E36T6T7V6T7V6T7V6T7V6T7V6T7V6T7V6T7AAAA",
      accountId: "0",
      collateral: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
      debt: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    });
    assert.equal(r2.body.ok, false);

    const r3 = await buildXoxnoMultiplyClose({
      from: "GDL75P3L66X2Q2Z73E36T6T7V6T7V6T7V6T7V6T7V6T7V6T7V6T7AAAA",
      accountId: "42",
      collateral: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
      debt: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    });
    assert.equal(r3.body.ok, false);
  });
});
