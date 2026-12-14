import test from "node:test";
import assert from "node:assert/strict";
import { computePreceptRates, PINNED_PRECEPT_POOLS } from "../src/precept.js";
import { buildLending } from "../src/lending.js";

test("computePreceptRates matches live earnUSDC/USDC reserve math", () => {
  // Exact on-chain snapshot of Precept earnUSDC/USDC USDC reserve (2026-12-14).
  const cfg = {
    index: 0,
    decimals: 7,
    c_factor: 0,
    l_factor: 10_000_000,
    util: 8_500_000,
    max_util: 9_000_000,
    r_base: 400_000,
    r_one: 400_000,
    r_two: 400_000,
    r_three: 10_000_000,
    reactivity: 100,
    supply_cap: 200_000_000_000_000n,
    min_position: 10_000_000n,
    enabled: true,
  };
  const data = {
    b_rate: 1_001_907_681_615n,
    d_rate: 1_002_246_979_060n,
    ir_mod: 9_917_506n,
    b_supply: 10_000_035_070_644n,
    d_supply: 8_490_000_000_000n,
    backstop_credit: 0n,
    last_time: 1_797_215_165n,
  };
  const r = computePreceptRates(cfg, data, 0);
  assert.ok(r.utilization > 0.848 && r.utilization < 0.851, `unexpected util ${r.utilization}`);
  assert.ok(r.borrowApy * 100 > 8.15 && r.borrowApy * 100 < 8.35, `unexpected borrowApy ${r.borrowApy * 100}`);
  assert.ok(r.supplyApy * 100 > 6.85 && r.supplyApy * 100 < 7.05, `unexpected supplyApy ${r.supplyApy * 100}`);
});

test("computePreceptRates handles zero debt and above-kink utilization", () => {
  const baseCfg = {
    index: 1,
    decimals: 7,
    c_factor: 9_000_000,
    l_factor: 0,
    util: 8_000_000,
    max_util: 9_500_000,
    r_base: 100_000,
    r_one: 400_000,
    r_two: 1_000_000,
    r_three: 10_000_000,
    reactivity: 0,
    supply_cap: 100_000_000_000n,
    min_position: 10_000_000n,
    enabled: true,
  };
  const zero = computePreceptRates(
    baseCfg,
    { b_rate: 1_000_000_000_000n, d_rate: 1_000_000_000_000n, ir_mod: 10_000_000n, b_supply: 1_000_000_000n, d_supply: 0n, backstop_credit: 0n, last_time: 0n },
    0,
  );
  assert.equal(zero.utilization, 0);
  assert.equal(zero.supplyApy, 0);
  assert.ok(zero.borrowApr > 0.009 && zero.borrowApr < 0.011);

  // Above 95% util -> third slope kicks in.
  const high = computePreceptRates(
    baseCfg,
    { b_rate: 1_000_000_000_000n, d_rate: 1_000_000_000_000n, ir_mod: 10_000_000n, b_supply: 1_000_000_000n, d_supply: 975_000_000n, backstop_credit: 0n, last_time: 0n },
    0,
  );
  assert.ok(high.utilization > 0.97);
  // 0.01 + 0.04 + 0.10 + 0.5 * 1.00 = 0.65 APR
  assert.ok(high.borrowApr > 0.64 && high.borrowApr < 0.66, `unexpected high borrowApr ${high.borrowApr}`);
});

test("PINNED_PRECEPT_POOLS contains valid C... Soroban contract addresses", () => {
  assert.ok(PINNED_PRECEPT_POOLS.length >= 4);
  for (const p of PINNED_PRECEPT_POOLS) {
    assert.match(p.id, /^C[A-Z2-7]{55}$/);
    assert.ok(p.name.length > 0);
  }
});

test("buildLending validates precept protocol arguments", async () => {
  const missingPool = await buildLending({
    protocol: "precept",
    from: "GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ",
    pool: "bad",
    actions: [{ action: "supply", asset: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA", amount: "10000000" }],
  });
  assert.equal(missingPool.body.ok, false);
  assert.match((missingPool.body as { error: string }).error, /pool contract required/i);

  const badMax = await buildLending({
    protocol: "precept",
    from: "GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ",
    pool: "CDOU4OEOBWACSNAH7T72IAR4JXJDNS4ZFVHT7TWILVKVBOR3DZT3VSK2",
    actions: [{ action: "supply", asset: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA", amount: "max" }],
  });
  assert.equal(badMax.body.ok, false);
  assert.match((badMax.body as { error: string }).error, /max/i);
});
