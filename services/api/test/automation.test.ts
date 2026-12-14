// Automation API: rule validation (the guard's install bounds mirrored off chain), the plan tag
// that binds an automation to the owner's signatures, on-chain plan verification, the
// owner-only off switch, the keeper's rule choice and key check, and the transaction builder's
// refusal to sign anything but the smart account's own authorization (AUDIT.md second pass).
import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { DatabaseSync } from "node:sqlite";

// Contracts "deployed" for this process only (node --test runs each file in its own process).
const keeperKp = sdk.Keypair.random();
const C = (n: number) => sdk.StrKey.encodeContract(Buffer.alloc(32, n));
const GUARD = C(1);
const STRATEGY = C(2);
const RECEIVER = C(3);
const ROUTER = C(4);
const POOL = C(10);
const XLM = C(11);
const USDC = C(12);
const ACCOUNT = C(20);
const OWNER = sdk.Keypair.random().publicKey();
Object.assign(process.env, {
  SEIDAR_GUARD: GUARD,
  SEIDAR_STRATEGY: STRATEGY,
  SEIDAR_RECEIVER: RECEIVER,
  SEIDAR_ROUTER: ROUTER,
  SEIDAR_KEEPER: keeperKp.publicKey(),
  SEIDAR_ACCOUNT_WASM_HASH: "ab".repeat(32),
});
delete process.env.DATABASE_URL;

const rules = await import("../src/automation-rules.js");
const auto = await import("../src/automation.js");
const { foreignAuth } = await import("../src/smart-account-tx.js");
const { ruleIdsFor, priceTriggered, decide, sizeSwitch, sizeDebtSwitch, sizeXSwitch, sizeXDebtSwitch, sizeLimitOco, sizeLimitBuyOco, sizeTrailingStop, effectiveSwitchAmount, xSwitchQuotedOut } = await import("../src/keeper.js");
const { sizeLpExit, resolveLpDex } = await import("../src/keeper-lp.js");
const { keeperSecret } = await import("../src/keeper-main.js");
const { useD1, ensureSchema, getPool } = await import("../src/db.js");
const { withNetwork } = await import("../src/net.js");

type RuleSpec = import("../src/automation-rules.js").RuleSpec;
type Plan = import("../src/automation-rules.js").Plan;

const repay = (o: Partial<RuleSpec> = {}): RuleSpec => ({
  role: "repay",
  target: POOL,
  pool: POOL,
  action: "Repay",
  trigger: { kind: "health_below", value: 1.3 },
  minHf: 1.6,
  sell: XLM,
  buy: USDC,
  ...o,
});
const approve = (role: string, token: string): RuleSpec => ({ role, target: token, pool: POOL, action: "Approve", trigger: { kind: "always" } });
const boost = (o: Partial<RuleSpec> = {}): RuleSpec => ({
  role: "boost",
  target: POOL,
  pool: POOL,
  action: "Boost",
  trigger: { kind: "health_above", value: 2.2 },
  minHf: 1.6,
  maxHf: 1.9,
  sell: USDC,
  buy: XLM,
  ...o,
});
const protection = (config: Record<string, unknown> = { triggerHf: 1.3, targetHf: 1.6 }): Plan => ({
  kind: "protection",
  pool: POOL,
  collateral: XLM,
  debt: USDC,
  config,
  rules: [repay(), approve("debt_approve", USDC)],
});
const ctx = { account: ACCOUNT, strategy: STRATEGY, guard: GUARD };

describe("rule bounds (mirror of SeidarGuard::install)", () => {
  it("accepts a protection rule and its approve", () => {
    assert.equal(rules.ruleProblem(repay(), ctx), null);
    assert.equal(rules.ruleProblem(approve("a", USDC), ctx), null);
  });
  it("never installs on the account, the strategy or the guard", () => {
    for (const t of [ACCOUNT, STRATEGY, GUARD])
      assert.match(rules.ruleProblem({ ...approve("a", t) }, ctx) ?? "", /account, the strategy or the guard/);
  });
  it("one-shot repay needs a target; repay-everything is one", () => {
    const px = { kind: "price_below" as const, base: XLM, quote: USDC, value: 0.2 };
    assert.match(rules.ruleProblem(repay({ trigger: px, oneShot: true, minHf: 0 }), ctx) ?? "", /target/);
    assert.equal(rules.ruleProblem(repay({ trigger: px, oneShot: true, minHf: 0, repayAll: true }), ctx), null);
    assert.match(rules.ruleProblem(repay({ trigger: px, oneShot: true, repayAll: true, maxHf: 3 }), ctx) ?? "", /no ceiling/);
  });
  it("one-shot boost needs a ceiling above its floor", () => {
    const px = { kind: "price_above" as const, base: XLM, quote: USDC, value: 0.2 };
    assert.match(rules.ruleProblem(boost({ trigger: px, oneShot: true, maxHf: 0 }), ctx) ?? "", /ceiling/);
    assert.match(rules.ruleProblem(boost({ trigger: px, oneShot: true, maxHf: 1.5 }), ctx) ?? "", /above 1.00 and above/);
    assert.equal(rules.ruleProblem(boost({ trigger: px, oneShot: true }), ctx), null);
  });
  it("a ceiling sits above a repay trigger and only on repay/boost/unwind", () => {
    assert.match(rules.ruleProblem(repay({ minHf: 0, maxHf: 1.2 }), ctx) ?? "", /above the trigger/);
    const close: RuleSpec = { role: "close", target: POOL, pool: POOL, action: "Close", trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.1 }, oneShot: true, maxHf: 2 };
    assert.match(rules.ruleProblem(close, ctx) ?? "", /only repay, boost and unwind/);
  });
  it("a switch pins its source, never equal to the target, and buys nothing else", () => {
    const sw: RuleSpec = {
      role: "switch",
      target: POOL,
      pool: POOL,
      action: "Switch",
      trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 },
      oneShot: true,
      asset: USDC,
      maxAmount: "1000",
      minHf: 1.1,
    };
    assert.match(rules.ruleProblem(sw, ctx) ?? "", /collateral to switch out/);
    assert.match(rules.ruleProblem({ ...sw, sell: USDC }, ctx) ?? "", /different collateral/);
    assert.match(rules.ruleProblem({ ...sw, sell: XLM, buy: USDC }, ctx) ?? "", /nothing else/);
    assert.equal(rules.ruleProblem({ ...sw, sell: XLM }, ctx), null);
  });
  it("pins only on lending rules; unwind never one-shot", () => {
    assert.match(rules.ruleProblem({ ...approve("a", USDC), sell: XLM }, ctx) ?? "", /only lending rules/);
    assert.match(rules.ruleProblem(repay({ sell: XLM, buy: XLM }), ctx) ?? "", /differ/);
    const unwind: RuleSpec = { role: "unwind", target: POOL, pool: POOL, action: "Unwind", trigger: { kind: "health_below", value: 1.3 }, oneShot: true };
    assert.match(rules.ruleProblem(unwind, ctx) ?? "", /can't be one-time/);
  });
});

describe("plans", () => {
  it("a leverage plan whose boost could end where the repay fires is refused", () => {
    const lev: Plan = {
      kind: "leverage",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: {},
      rules: [repay({ trigger: { kind: "health_below", value: 1.5 }, minHf: 1.7 }), approve("debt_approve", USDC), boost({ minHf: 1.4, maxHf: 1.9 }), approve("coll_approve", XLM)],
    };
    assert.match(rules.planProblem(lev, ctx) ?? "", /boost floor at or above the repay trigger/);
    lev.rules[2] = boost({ minHf: 1.5, maxHf: 1.9 });
    assert.equal(rules.planProblem(lev, ctx), null);
  });
  it("roles must fit the kind", () => {
    assert.match(rules.planProblem({ ...protection(), rules: [approve("debt_approve", USDC)] }, ctx) ?? "", /repay or unwind/);
    assert.match(rules.planProblem({ ...protection(), rules: [repay(), boost()] }, ctx) ?? "", /no boost rule/);
    assert.match(rules.planProblem({ ...protection(), kind: "nope" }, ctx) ?? "", /unknown/);
  });
  it("bands mirror the guard", () => {
    const b = (s: RuleSpec) => rules.bandOf(s)!;
    assert.equal(rules.bandsOverlap(b(repay()), b(boost({ minHf: 1.29 }))), true);
    assert.equal(rules.bandsOverlap(b(repay()), b(boost({ minHf: 1.3 }))), false);
    const priceRepay = repay({ trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 } });
    assert.equal(rules.bandsOverlap(b(priceRepay), b(boost({ minHf: 3 }))), true);
    assert.equal(rules.bandOf({ ...priceRepay, oneShot: true }), null, "one-shot rules can't loop");
  });
  it("accepts price_below / price_above across repay_price (flash & unwind), boost_price, close, switch and limit", () => {
    const pxBelow = { kind: "price_below" as const, base: XLM, quote: USDC, value: 0.12 };
    const pxAbove = { kind: "price_above" as const, base: XLM, quote: USDC, value: 0.25 };
    const plans: Plan[] = [
      { kind: "repay_price", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "under", price: 0.12 }, rules: [repay({ trigger: pxBelow, oneShot: true }), approve("debt_approve", USDC)] },
      { kind: "repay_price", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "over", price: 0.25 }, rules: [{ role: "unwind", target: POOL, pool: POOL, action: "Unwind", trigger: pxAbove, maxHf: 2.5, sell: XLM, buy: USDC, cooldownLedgers: 12 }] },
      { kind: "repay_price", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "under", price: 0.12, full: true }, rules: [{ role: "unwind", target: POOL, pool: POOL, action: "Unwind", trigger: pxBelow, sell: XLM, buy: USDC, cooldownLedgers: 12 }] },
      { kind: "boost_price", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "over", price: 0.25 }, rules: [boost({ trigger: pxAbove, oneShot: true }), approve("coll_approve", XLM)] },
      { kind: "boost_price", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "under", price: 0.12 }, rules: [boost({ trigger: pxBelow, oneShot: true }), approve("coll_approve", XLM)] },
      { kind: "stop_loss", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "under", price: 0.12 }, rules: [{ role: "close", target: POOL, pool: POOL, action: "Close", trigger: pxBelow, oneShot: true, sell: XLM, buy: USDC }, approve("debt_approve", USDC)] },
      { kind: "take_profit", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "over", price: 0.25 }, rules: [{ role: "close", target: POOL, pool: POOL, action: "Close", trigger: pxAbove, oneShot: true, sell: XLM, buy: USDC }, approve("debt_approve", USDC)] },
      { kind: "switch", pool: POOL, collateral: XLM, debt: USDC, config: { direction: "under", price: 0.12 }, rules: [{ role: "switch", target: POOL, pool: POOL, action: "Switch", trigger: pxBelow, oneShot: true, asset: USDC, sell: XLM, maxAmount: "1000", minHf: 1.1 }, approve("approve", USDC)] },
      { kind: "limit", pool: POOL, collateral: "", debt: "", config: { direction: "under", price: 0.12 }, rules: [{ role: "swap", target: USDC, pool: POOL, action: "Swap", trigger: pxBelow, asset: XLM, maxAmount: "1000", minRate: "83333333333333333333", maxSlippageBps: 0, cooldownLedgers: 12 }] },
      { kind: "limit", pool: POOL, collateral: "", debt: "", config: { direction: "over", price: 0.25 }, rules: [{ role: "swap", target: XLM, pool: POOL, action: "Swap", trigger: pxAbove, asset: USDC, maxAmount: "1000", minRate: "2500000000000000000", maxSlippageBps: 0, cooldownLedgers: 12 }] },
    ];
    for (const p of plans) {
      const parsed = rules.parsePlan(JSON.parse(JSON.stringify(p)));
      assert.ok(parsed, `parsePlan failed for ${p.kind}`);
      assert.equal(rules.planProblem(parsed, ctx), null, `planProblem failed for ${p.kind}`);
      const gp = sdk.scValToNative(rules.guardParams(sdk, parsed.rules[0]) as sdk.xdr.ScVal) as { trigger: [string, { base: string; quote: string; price: bigint }] };
      const wantTag = parsed.rules[0].trigger.kind === "price_below" ? "PriceBelow" : "PriceAbove";
      assert.equal(gp.trigger[0], wantTag);
      assert.equal(gp.trigger[1].base, XLM);
      assert.equal(gp.trigger[1].quote, USDC);
      assert.ok(gp.trigger[1].price > 0n);
    }
    assert.match(rules.ruleProblem(repay({ trigger: { kind: "price_below", base: XLM, quote: USDC, value: 1e-8 }, oneShot: true }), ctx) ?? "", /price above 0/);
    assert.match(rules.planProblem({ kind: "repay_price", pool: POOL, collateral: XLM, debt: USDC, config: {}, rules: [approve("debt_approve", USDC)] }, ctx) ?? "", /repay or unwind/);
    assert.match(rules.planProblem({ kind: "repay_price", pool: POOL, collateral: XLM, debt: USDC, config: {}, rules: [repay({ trigger: pxBelow, oneShot: true }), { role: "unwind", target: POOL, pool: POOL, action: "Unwind", trigger: pxBelow }] }, ctx) ?? "", /not both/);
  });
});

describe("plan tag", () => {
  it("is 20 chars, stable under key order, and commits to account and config", async () => {
    const t = await rules.planTag(ACCOUNT, protection());
    assert.match(t, /^sdr-[a-z2-7]{16}$/);
    const reordered = rules.parsePlan(JSON.parse(JSON.stringify({ ...protection(), config: { targetHf: 1.6, triggerHf: 1.3 } })))!;
    assert.equal(await rules.planTag(ACCOUNT, reordered), await rules.planTag(ACCOUNT, rules.parsePlan(protection())!));
    assert.notEqual(await rules.planTag(ACCOUNT, protection({ triggerHf: 1.3, targetHf: 2.9 })), t);
    assert.notEqual(await rules.planTag(C(21), protection()), t);
  });
});

describe("guard params", () => {
  it("encode the second-pass fields exactly as the guard's contracttype", () => {
    const v = rules.guardParams(sdk, repay({ maxHf: 2 })) as sdk.xdr.ScVal;
    const keys = (v.map() ?? []).map((e) => e.key().sym().toString());
    assert.deepEqual(keys, [...keys].sort(), "sorted map keys");
    for (const k of ["sell", "buy", "max_hf"]) assert.ok(keys.includes(k), k);
    const n = sdk.scValToNative(v) as Record<string, unknown>;
    assert.equal(n.sell, XLM);
    assert.equal(n.buy, USDC);
    assert.equal(n.max_hf, 20_000_000n);
    assert.equal(n.strategy, STRATEGY);
    const all = sdk.scValToNative(rules.guardParams(sdk, repay({ trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 }, oneShot: true, repayAll: true, sell: undefined }))) as Record<string, unknown>;
    assert.equal(all.min_hf, rules.HF_NONE, "repay everything = debt-free target");
    assert.equal(all.sell, null);
  });
});

/** A fake chain holding `onChain` rules for ACCOUNT, owned by OWNER. */
function fakeChain(onChain: { id: number; name: string; target: string; signers?: string[]; policies?: string[]; params: string | null }[]): import("../src/automation.js").Chain {
  return {
    owner: async (a) => (a === ACCOUNT ? OWNER : null),
    rules: async () => [
      { id: 0, name: "owner", kind: "Default", target: null, signers: [`Delegated:${OWNER}`], policies: [] },
      ...onChain.map((r) => ({
        id: r.id,
        name: r.name,
        kind: "CallContract",
        target: r.target,
        signers: r.signers ?? [`Delegated:${keeperKp.publicKey()}`],
        policies: r.policies ?? [GUARD],
      })),
    ],
    params: async (_a, id) => onChain.find((r) => r.id === id)?.params ?? null,
    bands: async () => [],
  };
}
const xdrOf = (s: RuleSpec) => (rules.guardParams(sdk, s) as sdk.xdr.ScVal).toXDR("base64");

describe("plan verification on chain", () => {
  it("finds every rule by tag, target, signer, policy and exact params", async () => {
    const plan = protection();
    const tag = await rules.planTag(ACCOUNT, plan);
    type R = { id: number; name: string; target: string; signers?: string[]; policies?: string[]; params: string | null };
    const good: R[] = [
      { id: 3, name: tag, target: POOL, params: xdrOf(plan.rules[0]) },
      { id: 4, name: tag, target: USDC, params: xdrOf(plan.rules[1]) },
    ];
    assert.deepEqual(await auto.planRulesOnChain(ACCOUNT, plan, fakeChain(good)), { ids: { repay: 3, debt_approve: 4 } });
    const bad = (patch: Partial<R>) => fakeChain([{ ...good[0], ...patch }, good[1]]);
    for (const [why, c] of [
      ["another plan's tag", bad({ name: "sdr-aaaaaaaaaaaaaaaa" })],
      ["another target", bad({ target: XLM })],
      ["a second signer", bad({ signers: [`Delegated:${keeperKp.publicKey()}`, `Delegated:${OWNER}`] })],
      ["no guard", bad({ policies: [] })],
      ["an extra policy", bad({ policies: [GUARD, C(99)] })],
      ["other params", bad({ params: xdrOf(repay({ minHf: 2.9 })) })],
    ] as const) {
      const r = await auto.planRulesOnChain(ACCOUNT, plan, c);
      assert.ok("error" in r, `${why} must not verify`);
    }
  });
  it("a config change is a different plan (another tag): an attacker can't re-register the owner's rules with their own config", async () => {
    const plan = protection();
    const tag = await rules.planTag(ACCOUNT, plan);
    const c = fakeChain([
      { id: 3, name: tag, target: POOL, params: xdrOf(plan.rules[0]) },
      { id: 4, name: tag, target: USDC, params: xdrOf(plan.rules[1]) },
    ]);
    const evil = protection({ triggerHf: 1.3, targetHf: 2.9 });
    assert.ok("error" in (await auto.planRulesOnChain(ACCOUNT, evil, c)));
  });
  it("refuses a rule that overlaps a band already on the position", async () => {
    const c = { ...fakeChain([]), bands: async () => [{ kind: "repay_health" as const, level: 1.8 }] };
    assert.match((await auto.bandProblem(ACCOUNT, boost({ minHf: 1.6 }), c)) ?? "", /overlap/);
    assert.equal(await auto.bandProblem(ACCOUNT, boost({ minHf: 1.8 }), c), null);
  });
});

/** node:sqlite behind the D1 binding the Worker uses (the same SQL production runs). */
function sqliteD1() {
  const db = new DatabaseSync(":memory:");
  // D1 numbers its parameters (?1, ?2); node:sqlite binds anonymous values only to plain ?, so
  // rewrite them in order of appearance.
  const stmt = (raw: string, given: unknown[] = []) => ({
    async all<T>() {
      const vals: unknown[] = [];
      const sql = raw.replace(/\?(\d+)/g, (_m, n) => {
        vals.push(given[Number(n) - 1]);
        return "?";
      });
      const st = db.prepare(sql);
      if (/^\s*(select|with)\b|\breturning\b/i.test(sql)) return { results: st.all(...(vals as never[])) as T[], meta: { changes: 0 } };
      const r = st.run(...(vals as never[]));
      return { results: [] as T[], meta: { changes: Number(r.changes) } };
    },
  });
  return {
    prepare: (sql: string) => ({ ...stmt(sql), bind: (...v: unknown[]) => stmt(sql, v) }),
    async batch(stmts: unknown[]) {
      for (const s of stmts) await (s as { all(): Promise<unknown> }).all();
    },
  };
}

let sharedD1: ReturnType<typeof sqliteD1> | null = null;
function initTestD1() {
  if (!sharedD1) {
    sharedD1 = sqliteD1();
    useD1(sharedD1 as never);
  }
  return ensureSchema();
}

describe("register and the owner-only off switch (D1 SQL on sqlite)", () => {
  const plan = protection();
  let tag = "";
  before(async () => {
    await initTestD1();
    tag = await rules.planTag(ACCOUNT, plan);
  });
  const onChain = () => [
    { id: 3, name: tag, target: POOL, params: xdrOf(plan.rules[0]) },
    { id: 4, name: tag, target: USDC, params: xdrOf(plan.rules[1]) },
  ];
  let id = 0;

  it("registers a plan whose rules are on chain", async () => {
    auto.useChain(fakeChain(onChain()));
    const r = await auto.registerAutomation({ owner: OWNER, account: ACCOUNT, plan });
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    id = Number((r.body as { id: number }).id);
    assert.ok(id > 0);
  });
  it("refuses another wallet, replays the same signed plan idempotently, and refuses a second automation reusing its rules", async () => {
    const other = sdk.Keypair.random().publicKey();
    assert.equal((await auto.registerAutomation({ owner: other, account: ACCOUNT, plan })).body.ok, false);
    const replay = await auto.registerAutomation({ owner: OWNER, account: ACCOUNT, plan });
    assert.equal(replay.body.ok, true, JSON.stringify(replay.body));
    assert.equal(Number((replay.body as { id: number }).id), id);
    const s = (await auto.listAutomation(OWNER)).body as unknown as { automations: { id: number }[] };
    assert.equal(s.automations.length, 1);
    auto.useChain(fakeChain([onChain()[0], { id: 5, name: tag, target: USDC, params: xdrOf(plan.rules[1]) }]));
    const second = await auto.registerAutomation({ owner: OWNER, account: ACCOUNT, plan });
    assert.match((second.body as { error: string }).error, /already run an automation/);
    auto.useChain(fakeChain(onChain()));
  });
  it("nobody can switch it off while its rules are on chain — not even with the owner's address", async () => {
    const r = await auto.setAutomationStatus({ owner: OWNER, id, status: "off" });
    assert.match((r.body as { error: string }).error, /remove its keeper rules first/);
    assert.match(((await auto.setAutomationStatus({ owner: OWNER, id, status: "active" })).body as { error: string }).error, /must be off/);
  });
  it("turns off once the owner removed the rules on chain", async () => {
    auto.useChain(fakeChain([]));
    assert.equal((await auto.setAutomationStatus({ owner: OWNER, id, status: "off" })).body.ok, true);
    const s = (await auto.listAutomation(OWNER)).body as unknown as { automations: { id: number; status: string; tag: string }[] };
    const row = s.automations.find((a) => Number(a.id) === id)!;
    assert.deepEqual([row.status, row.tag], ["off", tag]);
  });
  it("an unconfirmed plan (rules missing) doesn't register", async () => {
    auto.useChain(fakeChain(onChain().slice(0, 1)));
    const r = await auto.registerAutomation({ owner: OWNER, account: ACCOUNT, plan: protection({ triggerHf: 1.3, targetHf: 1.61 }) });
    assert.equal(r.body.ok, false);
  });
});

describe("transaction builder", () => {
  const entry = (cred: sdk.xdr.SorobanCredentials) =>
    new sdk.xdr.SorobanAuthorizationEntry({
      credentials: cred,
      rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
        function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new sdk.xdr.InvokeContractArgs({ contractAddress: sdk.Address.fromString(XLM).toScAddress(), functionName: "transfer", args: [] }),
        ),
        subInvocations: [],
      }),
    });
  const addr = (a: string) =>
    sdk.xdr.SorobanCredentials.sorobanCredentialsAddress(
      new sdk.xdr.SorobanAddressCredentials({ address: sdk.Address.fromString(a).toScAddress(), nonce: new sdk.xdr.Int64(1), signatureExpirationLedger: 1, signature: sdk.xdr.ScVal.scvVoid() }),
    );
  it("only ever signs the smart account's own authorization", () => {
    assert.equal(foreignAuth(sdk, ACCOUNT, [entry(addr(ACCOUNT))]), null);
    // A route "pool" asking for the keeper's own funds (source-account credentials)...
    assert.equal(foreignAuth(sdk, ACCOUNT, [entry(addr(ACCOUNT)), entry(sdk.xdr.SorobanCredentials.sorobanCredentialsSourceAccount())]), "the transaction source");
    // ...or for anyone else's.
    assert.equal(foreignAuth(sdk, ACCOUNT, [entry(addr(OWNER))]), OWNER);
  });
});

describe("keeper", () => {
  const lev = {
    pool: POOL,
    rules: [
      { id: 5, role: "repay", target: POOL },
      { id: 6, role: "debt_approve", target: USDC },
      { id: 7, role: "boost", target: POOL },
      { id: 8, role: "coll_approve", target: XLM },
    ],
  };
  it("authorizes a leverage boost on the boost rule, not the first pool rule", () => {
    assert.equal(ruleIdsFor(lev, "boost")(0, 2, POOL), 7);
    assert.equal(ruleIdsFor(lev, "boost")(1, 2, XLM), 8);
    assert.equal(ruleIdsFor(lev, "repay")(0, 2, POOL), 5);
    assert.equal(ruleIdsFor(lev, "repay")(1, 2, USDC), 6);
    assert.throws(() => ruleIdsFor(lev, "repay")(1, 2, C(77)), /no keeper rule/);
  });
  it("runs only with the configured keeper key, and never with the mainnet key on testnet", async () => {
    process.env.KEEPER_SECRET = sdk.Keypair.random().secret();
    await assert.rejects(keeperSecret(), /not the key of SEIDAR_KEEPER/);
    process.env.KEEPER_SECRET = keeperKp.secret();
    assert.equal(await keeperSecret(), keeperKp.secret());
    await withNetwork("testnet", async () => {
      await assert.rejects(keeperSecret(), /required/);
    });
    delete process.env.KEEPER_SECRET;
  });
  it("evaluates price_below and price_above triggers accurately at 7-decimal precision", () => {
    assert.equal(priceTriggered("under", 0.2, 0.1999999), true);
    assert.equal(priceTriggered("under", 0.2, 0.2), false);
    assert.equal(priceTriggered("under", 0.2, 0.2000001), false);
    assert.equal(priceTriggered("over", 0.2, 0.2000001), true);
    assert.equal(priceTriggered("over", 0.2, 0.2), false);
    assert.equal(priceTriggered("over", 0.2, 0.1999999), false);
    assert.equal(priceTriggered(undefined, 0.2, 0.1), false);
  });
});

describe("keeper cross-layer safeguards (Bugs 1-3)", () => {
  type Automation = import("../src/keeper.js").Automation;
  type Position = import("../src/blend-position.js").Position;
  type XoxnoPosition = import("../src/xoxno-position.js").XoxnoPosition;

  const invokeArgs = (op: unknown) => (op as sdk.xdr.Operation).body().invokeHostFunctionOp().hostFunction().invokeContract().args();
  const mkPos = (health: number | null, coll = 1_000_000_000n): Position => ({
    pool: POOL,
    account: ACCOUNT,
    oracle: C(30),
    oracleDecimals: 7,
    legs: [
      { asset: XLM, index: 0, decimals: 7, scalar: 10_000_000n, price: 2_500_000n, cf: 0.75, lf: 1, dRate: 1_000_000_000_000n, collateral: coll, debt: 0n },
      { asset: USDC, index: 1, decimals: 7, scalar: 10_000_000n, price: 10_000_000n, cf: 0.85, lf: 1, dRate: 1_000_000_000_000n, collateral: 0n, debt: health == null ? 0n : 150_000_000n },
    ],
    collEff: 187_500_000n,
    debtEff: health == null ? 0n : health === 1.25 ? 150_000_000n : 133_928_571n,
    collRaw: 250_000_000n,
    debtRaw: health == null ? 0n : health === 1.25 ? 150_000_000n : 133_928_571n,
    health,
  });
  const quote4to1 = async (amt: bigint) => ({ out: amt / 4n, routes: sdk.xdr.ScVal.scvVoid(), via: "test" });

  before(async () => {
    await initTestD1();
  });

  it("Bug 1: protection Unwind stops & marks done on continuation when hf >= triggerHf, and builds Round 1 below trigger", async () => {
    const db = getPool();
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, status, network, tag)
       VALUES ($1, $2, 'protection', $3, $4, $5, $6, $7, 'active', 'mainnet', 'test-unwind-prot')
       RETURNING id`,
      [ACCOUNT, OWNER, POOL, XLM, USDC, JSON.stringify({ triggerHf: 1.3, targetHf: 1.6 }), JSON.stringify([{ id: 91, role: "unwind", target: POOL }])],
    );
    const id = Number(rows[0].id);
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "protection",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: { triggerHf: 1.3, targetHf: 1.6 },
      rules: [{ id: 91, role: "unwind", target: POOL }],
    };

    // Above trigger before any run: stays active and returns null.
    assert.equal(await decide(a, mkPos(1.35), { quote: quote4to1 }), null);
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "active");

    // Below trigger: submits Round 1 unwind.
    const r1 = await decide(a, mkPos(1.25), { quote: quote4to1 });
    assert.ok(r1 != null && r1.withdrawn > 0n);

    // Record Round 1 execution (`continuing = true`), health now recovered above triggerHf (1.35 >= 1.3) though < targetHf (1.6).
    await db.query(
      `INSERT INTO automation_runs (automation_id, kind, status, note, created_at) VALUES ($1, 'protection', 'executed', 'round 1', $2)`,
      [id, new Date().toISOString()],
    );
    assert.equal(await decide(a, mkPos(1.35), { quote: quote4to1 }), null);
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "done");
  });

  it("Bug 1: repay_price Unwind re-checks priceHit on continuation rounds and stops when target is met", async () => {
    const db = getPool();
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, status, network, tag)
       VALUES ($1, $2, 'repay_price', $3, $4, $5, $6, $7, 'active', 'mainnet', 'test-unwind-px')
       RETURNING id`,
      [ACCOUNT, OWNER, POOL, XLM, USDC, JSON.stringify({ direction: "under", price: 0.2, targetHf: 1.6 }), JSON.stringify([{ id: 92, role: "unwind", target: POOL }])],
    );
    const id = Number(rows[0].id);
    await db.query(
      `INSERT INTO automation_runs (automation_id, kind, status, note, created_at) VALUES ($1, 'repay_price', 'executed', 'round 1', $2)`,
      [id, new Date().toISOString()],
    );
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "repay_price",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: { direction: "under", price: 0.2, targetHf: 1.6 },
      rules: [{ id: 92, role: "unwind", target: POOL }],
    };

    // Price moved out of trigger between Round 1 and Round 2: must NOT submit Round 2.
    assert.equal(await decide(a, mkPos(1.4), { priceHit: async () => ({ hit: false, price: 0.21 }), quote: quote4to1 }), null);
    const rowWait = (await db.query<{ status: string; last_note: string }>("SELECT status, last_note FROM automations WHERE id = $1", [id])).rows[0];
    assert.equal(rowWait.status, "active");
    assert.match(rowWait.last_note, /Watching/);

    // Trigger still hit & health < targetHf: proceeds with Round 2.
    const r2 = await decide(a, mkPos(1.4), { priceHit: async () => ({ hit: true, price: 0.19 }), quote: quote4to1 });
    assert.ok(r2 != null && r2.withdrawn > 0n);

    // Trigger hit & health >= targetHf: marks done cleanly.
    assert.equal(await decide(a, mkPos(1.65), { priceHit: async () => ({ hit: true, price: 0.19 }), quote: quote4to1 }), null);
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "done");
  });

  it("Bug 2: sizeSwitch 'all' clamps withdrawn collateral to on-chain rule max_amount", async () => {
    assert.equal(effectiveSwitchAmount(1_100_000_000n, 4n, "all", 1_020_000_000n), 1_020_000_000n);
    assert.equal(effectiveSwitchAmount(1_000_000_000n, 4n, "all", 1_020_000_000n), 999_999_996n);
    assert.equal(effectiveSwitchAmount(1_000_000_000n, 4n, "all", null), 999_999_996n);

    const swRule: RuleSpec = {
      role: "switch",
      target: POOL,
      pool: POOL,
      action: "Switch",
      trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 },
      asset: USDC,
      maxAmount: "1020000000",
      maxSlippageBps: 150,
      oneShot: true,
    };
    const swAuto: Automation = {
      id: 93,
      account: ACCOUNT,
      kind: "switch",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: { from: XLM, to: USDC, amount: "all", maxSlippageBps: 150 },
      rules: [{ id: 20, role: "switch", target: POOL }],
    };
    try {
      auto.useChain(fakeChain([{ id: 20, name: "sw", target: POOL, params: xdrOf(swRule) }]));
      const built = await sizeSwitch(swAuto, mkPos(1.4, 1_100_000_000n), {
        quote: quote4to1,
        oraclePrice: async () => 10_000_000n,
        reserveFactors: async () => ({ cf: 0.85, lf: 1, decimals: 7 }),
        latestLedger: async () => 123_456,
      });
      assert.equal(built.withdrawn, 1_020_000_000n);
      assert.equal(sdk.scValToNative(invokeArgs(built.op)[3]), 1_020_000_000n);
    } finally {
      auto.useChain(null);
    }
  });

  it("Bug 3: sizeXSwitch clamps quoted_out to XOXNO oracle output across mixed decimals so fee never exceeds settle_x bound", async () => {
    const WAD = 10n ** 18n;
    // 100 XLM (7 dec) @ $0.25 -> 6-dec USDC @ $1.00 => oracleOut = 25_000_000n.
    assert.equal(xSwitchQuotedOut(100_0000000n, (25n * WAD) / 100n, 10_000_000n, WAD, 1_000_000n, 25_500_000n), 25_000_000n);
    assert.equal(xSwitchQuotedOut(100_0000000n, (25n * WAD) / 100n, 10_000_000n, WAD, 1_000_000n, 24_800_000n), 24_800_000n);

    // Non-divisible prices (6-dec -> 7-dec) match xoxno::usd_at + settle_x integer rounding.
    const amt = 123_456_789n;
    const fPx = 333_333_333_333_333_333n;
    const fScalar = 1_000_000n;
    const tPx = 777_777_777_777_777_777n;
    const tScalar = 10_000_000n;
    const qOut = xSwitchQuotedOut(amt, fPx, fScalar, tPx, tScalar, 10_000_000_000n);
    const movedWad = (fPx * amt) / fScalar;
    for (const feeBps of [30n, 100n]) {
      const feeRaw = (qOut * feeBps) / 10_000n;
      const feeVal = (tPx * feeRaw) / tScalar;
      assert.ok(feeVal <= (movedWad * feeBps) / 10_000n);
    }

    const xPos: XoxnoPosition = {
      pool: POOL,
      account: ACCOUNT,
      oracle: C(31),
      oracleDecimals: 18,
      accountId: 7,
      spokeId: 1,
      legs: [{ asset: XLM, index: 0, decimals: 7, scalar: 10_000_000n, price: (25n * WAD) / 100n, cf: 0.75, lf: 1, dRate: 0n, collateral: 100_0000000n, debt: 0n, hubId: 1 }],
      collEff: 18_750_000_000_000_000_000n,
      debtEff: 0n,
      collRaw: 25_000_000_000_000_000_000n,
      debtRaw: 0n,
      health: null,
    };
    const xRule: RuleSpec = {
      role: "switch",
      target: POOL,
      pool: POOL,
      action: "Switch",
      trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 },
      asset: USDC,
      maxAmount: "900000000",
      maxSlippageBps: 150,
      oneShot: true,
    };
    const xAuto: Automation = {
      id: 94,
      account: ACCOUNT,
      kind: "switch",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: { protocol: "xoxno", from: XLM, to: USDC, amount: "all", hubId: 1, maxSlippageBps: 150 },
      rules: [{ id: 21, role: "switch", target: POOL }],
    };
    try {
      // No rule params on chain -> uses full 100 XLM ($25 oracleOut), clamped from DEX 25.5 USDC to 25.0 USDC.
      auto.useChain(fakeChain([]));
      const builtFull = await sizeXSwitch(xAuto, xPos, {
        xoxnoQuote: async () => ({ routeXdr: Buffer.from([1, 2, 3]).toString("base64"), amountIn: 100_0000000n, amountOut: 25_500_000n, amountOutMin: 25_100_000n }),
        xoxnoPriceDecimals: async () => ({ price: WAD, decimals: 6 }),
      });
      assert.equal(builtFull.withdrawn, 100_0000000n);
      assert.equal(sdk.scValToNative(invokeArgs(builtFull.op)[6]), 25_000_000n);

      // With rule max_amount = 90 XLM -> clamps withdrawn to 90 XLM and quoted_out to $22.50 oracleOut.
      auto.useChain(fakeChain([{ id: 21, name: "xsw", target: POOL, params: xdrOf(xRule) }]));
      const builtClamped = await sizeXSwitch(xAuto, xPos, {
        xoxnoQuote: async () => ({ routeXdr: Buffer.from([1, 2, 3]).toString("base64"), amountIn: 90_0000000n, amountOut: 23_000_000n, amountOutMin: 22_700_000n }),
        xoxnoPriceDecimals: async () => ({ price: WAD, decimals: 6 }),
      });
      assert.equal(builtClamped.withdrawn, 90_0000000n);
      assert.equal(sdk.scValToNative(invokeArgs(builtClamped.op)[6]), 22_500_000n);
    } finally {
      auto.useChain(null);
    }
  });
});

describe("OCO and Limit Buy -> OCO combos", () => {
  type Automation = import("../src/keeper.js").Automation;

  const mkOcoPlan = (tpVal = 0.3, slVal = 0.15): Plan => ({
    kind: "limit_oco",
    pool: POOL,
    collateral: "",
    debt: "",
    config: {
      strategy: "oco",
      sell: XLM,
      buy: USDC,
      sellCode: "XLM",
      buyCode: "USDC",
      sellDecimals: 7,
      buyDecimals: 7,
      maxAmount: "1000000000",
      tpPrice: tpVal,
      slPrice: slVal,
      tpMinRate: "300000000000000000",
      slMinRate: "147750000000000000",
      priceBase: XLM,
      priceQuote: USDC,
    },
    rules: [
      {
        role: "take_profit",
        target: XLM,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "price_above", base: XLM, quote: USDC, value: tpVal },
        asset: USDC,
        maxAmount: "1000000000",
        minRate: "300000000000000000",
        maxSlippageBps: 0,
        cooldownLedgers: 12,
      },
      {
        role: "stop_loss",
        target: XLM,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "price_below", base: XLM, quote: USDC, value: slVal },
        asset: USDC,
        maxAmount: "1000000000",
        minRate: "147750000000000000",
        maxSlippageBps: 150,
        cooldownLedgers: 12,
      },
    ],
  });

  const mkBracketPlan = (entryVal = 0.2, tpVal = 0.3, slVal = 0.15): Plan => ({
    kind: "limit_buy_oco",
    pool: POOL,
    collateral: "",
    debt: "",
    config: {
      strategy: "limit_buy_oco",
      quote: USDC,
      base: XLM,
      quoteCode: "USDC",
      baseCode: "XLM",
      quoteDecimals: 7,
      baseDecimals: 7,
      entryAmount: "1000000000",
      exitMaxAmount: "5250000000",
      entryPrice: entryVal,
      tpPrice: tpVal,
      slPrice: slVal,
      entryMinRate: "5000000000000000000",
      tpMinRate: "300000000000000000",
      slMinRate: "147750000000000000",
    },
    rules: [
      {
        role: "entry",
        target: USDC,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "price_below", base: XLM, quote: USDC, value: entryVal },
        asset: XLM,
        maxAmount: "1000000000",
        minRate: "5000000000000000000",
        maxSlippageBps: 0,
        cooldownLedgers: 12,
      },
      {
        role: "take_profit",
        target: XLM,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "price_above", base: XLM, quote: USDC, value: tpVal },
        asset: USDC,
        maxAmount: "5250000000",
        minRate: "300000000000000000",
        maxSlippageBps: 0,
        cooldownLedgers: 12,
      },
      {
        role: "stop_loss",
        target: XLM,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "price_below", base: XLM, quote: USDC, value: slVal },
        asset: USDC,
        maxAmount: "5250000000",
        minRate: "147750000000000000",
        maxSlippageBps: 150,
        cooldownLedgers: 12,
      },
    ],
  });

  before(async () => {
    await initTestD1();
  });

  it("validates limit_oco invariants and verifies both Swap rules on chain", async () => {
    const plan = mkOcoPlan();
    assert.equal(rules.planProblem(plan, ctx), null);
    const badTpSl = mkOcoPlan(0.15, 0.3);
    assert.match(rules.planProblem(badTpSl, ctx) ?? "", /above stop loss/);
    const badPair = mkOcoPlan();
    badPair.rules[1].asset = C(88);
    assert.match(rules.planProblem(badPair, ctx) ?? "", /same pair/);
    const badBudget = mkOcoPlan();
    badBudget.rules[1].maxAmount = "500";
    assert.match(rules.planProblem(badBudget, ctx) ?? "", /same sell budget/);
    const badTrigger = mkOcoPlan();
    badTrigger.rules[1].trigger = { kind: "price_above", base: XLM, quote: USDC, value: 0.1 };
    assert.match(rules.planProblem(badTrigger, ctx) ?? "", /price-above take profit and price-below stop loss/);

    const tag = await rules.planTag(ACCOUNT, plan);
    const chain = fakeChain([
      { id: 101, name: tag, target: XLM, params: xdrOf(plan.rules[0]) },
      { id: 102, name: tag, target: XLM, params: xdrOf(plan.rules[1]) },
    ]);
    assert.deepEqual(await auto.planRulesOnChain(ACCOUNT, plan, chain), { ids: { take_profit: 101, stop_loss: 102 } });
  });

  it("validates limit_buy_oco invariants and verifies all 3 Swap rules on chain", async () => {
    const plan = mkBracketPlan();
    assert.equal(rules.planProblem(plan, ctx), null);
    assert.match(rules.planProblem(mkBracketPlan(0.14, 0.3, 0.15), ctx) ?? "", /stop loss < entry < take profit/);
    assert.match(rules.planProblem(mkBracketPlan(0.35, 0.3, 0.15), ctx) ?? "", /stop loss < entry < take profit/);
    const badExitTarget = mkBracketPlan();
    badExitTarget.rules[1].target = C(88);
    assert.match(rules.planProblem(badExitTarget, ctx) ?? "", /sell the token bought/);
    const badExitAsset = mkBracketPlan();
    badExitAsset.rules[1].asset = C(88);
    assert.match(rules.planProblem(badExitAsset, ctx) ?? "", /into the entry quote token/);
    const badEntryDir = mkBracketPlan();
    badEntryDir.rules[0].trigger = { kind: "price_above", base: XLM, quote: USDC, value: 0.2 };
    assert.match(rules.planProblem(badEntryDir, ctx) ?? "", /price-below entry/);

    const tag = await rules.planTag(ACCOUNT, plan);
    const chain = fakeChain([
      { id: 201, name: tag, target: USDC, params: xdrOf(plan.rules[0]) },
      { id: 202, name: tag, target: XLM, params: xdrOf(plan.rules[1]) },
      { id: 203, name: tag, target: XLM, params: xdrOf(plan.rules[2]) },
    ]);
    assert.deepEqual(await auto.planRulesOnChain(ACCOUNT, plan, chain), { ids: { entry: 201, take_profit: 202, stop_loss: 203 } });
  });

  it("keeper sizeLimitOco watches, executes TP or SL, and enforces OCO mutual exclusion", async () => {
    const db = getPool();
    const plan = mkOcoPlan();
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, status, network, tag)
       VALUES ($1, $2, 'limit_oco', $3, '', '', $4, $5, 'active', 'mainnet', 'test-oco')
       RETURNING id`,
      [
        ACCOUNT,
        OWNER,
        POOL,
        JSON.stringify(plan.config),
        JSON.stringify([
          { id: 101, role: "take_profit", target: XLM },
          { id: 102, role: "stop_loss", target: XLM },
        ]),
      ],
    );
    const id = Number(rows[0].id);
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "limit_oco",
      pool: POOL,
      collateral: "",
      debt: "",
      config: plan.config,
      rules: [
        { id: 101, role: "take_profit", target: XLM },
        { id: 102, role: "stop_loss", target: XLM },
      ],
    };

    const goodQuote = async (amt: bigint, path: string[]) => ({
      out: path[0] === XLM ? amt : amt * 4n,
      routes: sdk.xdr.ScVal.scvVoid(),
      via: "test",
    });

    // Between SL (0.15) and TP (0.30): watches cleanly.
    const watch = await decide(a, null, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.22,
      quote: goodQuote,
    });
    assert.equal(watch, null);

    // Above TP (0.32): builds Take Profit on rule 101 with doneNote cancelling SL.
    const tpBuilt = await sizeLimitOco(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.32,
      quote: goodQuote,
    });
    assert.ok(tpBuilt);
    assert.equal(tpBuilt.ruleIds(0, 1, XLM), 101);
    assert.match(tpBuilt.doneNote ?? "", /Stop Loss cancelled/);

    // Below SL (0.14): builds Stop Loss on rule 102 with doneNote cancelling TP.
    const slBuilt = await sizeLimitOco(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.14,
      quote: goodQuote,
    });
    assert.ok(slBuilt);
    assert.equal(slBuilt.ruleIds(0, 1, XLM), 102);
    assert.match(slBuilt.doneNote ?? "", /Take Profit cancelled/);

    // Once TP had a partial fill (400n), SL must NEVER execute even if price crashes below SL.
    const slBlocked = await sizeLimitOco(a, {
      usage: async (_acc, rId) => [rId === 101 ? 400n : 0n, false],
      crossPrice: async () => 0.1,
      quote: goodQuote,
    });
    assert.equal(slBlocked, null);

    // Once TP is spent, OCO marks automation done cleanly.
    const finished = await sizeLimitOco(a, {
      usage: async (_acc, rId) => [rId === 101 ? 1000000000n : 0n, rId === 101],
      crossPrice: async () => 0.32,
      quote: goodQuote,
    });
    assert.equal(finished, null);
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "done");
  });

  it("keeper sizeLimitBuyOco runs Phase 1 entry strictly before Phase 2 OCO exit", async () => {
    const db = getPool();
    const plan = mkBracketPlan();
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, status, network, tag)
       VALUES ($1, $2, 'limit_buy_oco', $3, '', '', $4, $5, 'active', 'mainnet', 'test-bracket')
       RETURNING id`,
      [
        ACCOUNT,
        OWNER,
        POOL,
        JSON.stringify(plan.config),
        JSON.stringify([
          { id: 201, role: "entry", target: USDC },
          { id: 202, role: "take_profit", target: XLM },
          { id: 203, role: "stop_loss", target: XLM },
        ]),
      ],
    );
    const id = Number(rows[0].id);
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "limit_buy_oco",
      pool: POOL,
      collateral: "",
      debt: "",
      config: plan.config,
      rules: [
        { id: 201, role: "entry", target: USDC },
        { id: 202, role: "take_profit", target: XLM },
        { id: 203, role: "stop_loss", target: XLM },
      ],
    };

    const q = async (amt: bigint, path: string[]) => ({
      out: path[0] === USDC ? amt * 6n : amt,
      routes: sdk.xdr.ScVal.scvVoid(),
      via: "test",
    });

    // Phase 1: price above TP (0.35) must NOT trigger TP exit before entry fills!
    const noPrematureTp = await sizeLimitBuyOco(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.35,
      quote: q,
    });
    assert.equal(noPrematureTp, null);

    // Phase 1 safety: price at or below SL (0.14) must NOT enter!
    const skipBelowSl = await sizeLimitBuyOco(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.14,
      quote: q,
    });
    assert.equal(skipBelowSl, null);

    // Phase 1 trigger: SL (0.15) < 0.18 < entry (0.20) -> builds entry rule 201, NO doneNote.
    const entryBuilt = await decide(a, null, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.18,
      quote: q,
    });
    assert.ok(entryBuilt);
    assert.equal(entryBuilt.ruleIds(0, 1, USDC), 201);
    assert.equal(entryBuilt.doneNote, undefined);
    assert.match(entryBuilt.label, /^Bracket entry:/);

    // Record entry fill (5,100 XLM acquired) in automation_runs and mark entry rule spent.
    await db.query(
      `INSERT INTO automation_runs (automation_id, kind, withdrawn, repaid, status, note, created_at)
       VALUES ($1, 'limit_buy_oco', '1000000000', '5100000000', 'executed', $2, $3)`,
      [id, entryBuilt.label, new Date().toISOString()],
    );
    const phase2Usage = async (_acc: string, rId: number): Promise<[bigint, boolean]> =>
      rId === 201 ? [1000000000n, true] : [0n, false];

    // Phase 2: watching between SL (0.15) and TP (0.30).
    const watchExit = await sizeLimitBuyOco(a, {
      usage: phase2Usage,
      crossPrice: async () => 0.24,
      tokenBalance: async () => 5100000000n,
      quote: q,
    });
    assert.equal(watchExit, null);

    // Phase 2: above TP (0.32) -> builds TP rule 202 for acquired 5,100 XLM and cancels SL.
    const tpExit = await sizeLimitBuyOco(a, {
      usage: phase2Usage,
      crossPrice: async () => 0.32,
      tokenBalance: async () => 9999999999n,
      quote: q,
    });
    assert.ok(tpExit);
    assert.equal(tpExit.ruleIds(0, 1, XLM), 202);
    assert.equal(tpExit.withdrawn, 5100000000n);
    assert.match(tpExit.doneNote ?? "", /Stop Loss cancelled/);

    // Phase 2: below SL (0.14) -> builds SL rule 203 and cancels TP.
    const slExit = await sizeLimitBuyOco(a, {
      usage: phase2Usage,
      crossPrice: async () => 0.14,
      tokenBalance: async () => 5100000000n,
      quote: q,
    });
    assert.ok(slExit);
    assert.equal(slExit.ruleIds(0, 1, XLM), 203);
    assert.match(slExit.doneNote ?? "", /Take Profit cancelled/);

    // Once TP finishes, automation closes cleanly as done.
    await sizeLimitBuyOco(a, {
      usage: async (_acc, rId) => (rId === 201 ? [1000000000n, true] : rId === 202 ? [5100000000n, true] : [0n, false]),
      crossPrice: async () => 0.32,
      tokenBalance: async () => 0n,
      quote: q,
    });
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "done");
  });
});

describe("Trailing Stop Loss (limit_trailing_sl)", () => {
  type Automation = import("../src/keeper.js").Automation;

  const mkTrailingPlan = (trailingBps = 1000, activationPrice?: number): Plan => ({
    kind: "limit_trailing_sl",
    pool: POOL,
    collateral: "",
    debt: "",
    config: {
      strategy: "trailing_stop_loss",
      sell: XLM,
      buy: USDC,
      sellCode: "XLM",
      buyCode: "USDC",
      sellDecimals: 7,
      buyDecimals: 7,
      maxAmount: "1000000000",
      minRate: "1",
      trailingBps,
      ...(activationPrice != null ? { activationPrice } : {}),
      priceBase: XLM,
      priceQuote: USDC,
      maxSlippageBps: 300,
    },
    rules: [
      {
        role: "swap",
        target: XLM,
        pool: POOL,
        action: "Swap",
        trigger: { kind: "always" },
        asset: USDC,
        maxAmount: "1000000000",
        maxFill: "1000000000",
        minRate: "1",
        maxSlippageBps: 300,
        cooldownLedgers: 12,
      },
    ],
  });

  before(async () => {
    await initTestD1();
  });

  it("validates limit_trailing_sl invariants and verifies Swap rule on chain", async () => {
    const plan = mkTrailingPlan(1000, 0.3);
    assert.equal(rules.planProblem(plan, ctx), null);

    assert.match(rules.planProblem(mkTrailingPlan(40), ctx) ?? "", /0\.5% and 90%/);
    assert.match(rules.planProblem(mkTrailingPlan(9500), ctx) ?? "", /0\.5% and 90%/);
    assert.match(rules.planProblem(mkTrailingPlan(100.5), ctx) ?? "", /0\.5% and 90%/);

    const badTrig = mkTrailingPlan();
    badTrig.rules[0].trigger = { kind: "price_below", base: XLM, quote: USDC, value: 0.2 };
    assert.match(rules.planProblem(badTrig, ctx) ?? "", /always trigger/);

    const badFill = mkTrailingPlan();
    badFill.rules[0].maxFill = "0";
    assert.match(rules.planProblem(badFill, ctx) ?? "", /oracle floor/);

    const badPair = mkTrailingPlan();
    badPair.config.sell = C(88);
    assert.match(rules.planProblem(badPair, ctx) ?? "", /match the swap rule pair/);

    assert.match(rules.planProblem(mkTrailingPlan(1000, 0), ctx) ?? "", /activation price must be above 0/);
    assert.match(rules.planProblem(mkTrailingPlan(1000, -1), ctx) ?? "", /activation price must be above 0/);

    const tag = await rules.planTag(ACCOUNT, plan);
    const chain = fakeChain([{ id: 301, name: tag, target: XLM, params: xdrOf(plan.rules[0]) }]);
    assert.deepEqual(await auto.planRulesOnChain(ACCOUNT, plan, chain), { ids: { swap: 301 } });
  });

  it("tracks peak watermark, ratchets up, holds on pullbacks, executes on cross, and handles partial fills & expiry", async () => {
    const db = getPool();
    const plan = mkTrailingPlan(1000);
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, state, status, network, tag)
       VALUES ($1, $2, 'limit_trailing_sl', $3, '', '', $4, $5, '{}', 'active', 'mainnet', 'test-trail-imm')
       RETURNING id`,
      [ACCOUNT, OWNER, POOL, JSON.stringify(plan.config), JSON.stringify([{ id: 301, role: "swap", target: XLM }])],
    );
    const id = Number(rows[0].id);
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "limit_trailing_sl",
      pool: POOL,
      collateral: "",
      debt: "",
      config: plan.config,
      rules: [{ id: 301, role: "swap", target: XLM }],
      state: {},
    };
    const q31 = async (amt: bigint) => ({ out: (amt * 31n) / 100n, routes: sdk.xdr.ScVal.scvVoid(), via: "test" });
    const thinQ = async (amt: bigint) => ({ out: (amt * 29n) / 100n, routes: sdk.xdr.ScVal.scvVoid(), via: "test" });
    const q34 = async (amt: bigint) => ({ out: (amt * 34n) / 100n, routes: sdk.xdr.ScVal.scvVoid(), via: "test" });

    // Tick 1: initializes highWatermark = 0.25, triggerPrice = 0.225
    assert.equal(
      await decide(a, null, { usage: async () => [0n, false], crossPrice: async () => 0.25, quote: q31 }),
      null,
    );
    let stRow = (await db.query<{ state: string; last_note: string }>("SELECT state, last_note FROM automations WHERE id = $1", [id])).rows[0];
    let st = JSON.parse(stRow.state) as Record<string, unknown>;
    assert.equal(st.activated, true);
    assert.equal(st.highWatermark, 0.25);
    assert.equal(st.triggerPrice, 0.225);

    // Tick 2: rallies to 0.35 -> ratchets peak to 0.35, trigger to 0.315
    assert.equal(
      await sizeTrailingStop(a, { usage: async () => [0n, false], crossPrice: async () => 0.35, quote: q31 }),
      null,
    );
    assert.equal(a.state?.highWatermark, 0.35);
    assert.equal(a.state?.triggerPrice, 0.315);

    // Tick 3: pulls back to 0.33 (> 0.315) -> watermark and trigger stay frozen
    assert.equal(
      await sizeTrailingStop(a, { usage: async () => [0n, false], crossPrice: async () => 0.33, quote: q31 }),
      null,
    );
    assert.equal(a.state?.highWatermark, 0.35);
    assert.equal(a.state?.triggerPrice, 0.315);

    // Tick 4: crosses trigger (0.315) but DEX quote is too thin (>3% off oracle) -> waits cleanly
    assert.equal(
      await sizeTrailingStop(a, {
        usage: async () => [0n, false],
        crossPrice: async () => 0.315,
        tokenBalance: async () => 1_000_000_000n,
        quote: thinQ,
      }),
      null,
    );
    stRow = (await db.query<{ state: string; last_note: string }>("SELECT state, last_note FROM automations WHERE id = $1", [id])).rows[0];
    assert.match(stRow.last_note, /waiting for swap liquidity/);
    st = JSON.parse(stRow.state) as Record<string, unknown>;
    assert.equal(st.triggered, true);

    // Tick 5: healthy quote at 0.31 -> triggers full sell with peak + trail% doneNote
    const built = await sizeTrailingStop(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.31,
      tokenBalance: async () => 1_000_000_000n,
      quote: q31,
    });
    assert.ok(built);
    assert.equal(built.ruleIds(0, 1, XLM), 301);
    assert.equal(built.withdrawn, 1_000_000_000n);
    assert.match(built.label, /Trailing SL \(10% off 0\.350* peak\)/);
    assert.match(built.doneNote ?? "", /Trailing SL filled.*10% off 0\.350* peak/);

    // Partial fill: 400M already sold even if price bounces to 0.34 -> sells remaining 600M
    const partial = await sizeTrailingStop(a, {
      usage: async () => [400_000_000n, false],
      crossPrice: async () => 0.34,
      tokenBalance: async () => 600_000_000n,
      quote: q34,
    });
    assert.ok(partial);
    assert.equal(partial.withdrawn, 600_000_000n);
    assert.match(partial.doneNote ?? "", /Trailing SL filled/);

    // Expired: marks done
    const exp = await sizeTrailingStop(
      { ...a, config: { ...a.config, expiresAt: Date.now() - 1000 } },
      { usage: async () => [0n, false], crossPrice: async () => 0.34, quote: q34 },
    );
    assert.equal(exp, null);
    assert.equal((await db.query<{ status: string }>("SELECT status FROM automations WHERE id = $1", [id])).rows[0].status, "done");
  });

  it("gates activation until oracle crosses activationPrice before trailing", async () => {
    const db = getPool();
    const plan = mkTrailingPlan(1000, 0.3);
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, state, status, network, tag)
       VALUES ($1, $2, 'limit_trailing_sl', $3, '', '', $4, $5, '{}', 'active', 'mainnet', 'test-trail-act')
       RETURNING id`,
      [ACCOUNT, OWNER, POOL, JSON.stringify(plan.config), JSON.stringify([{ id: 302, role: "swap", target: XLM }])],
    );
    const id = Number(rows[0].id);
    const a: Automation = {
      id,
      account: ACCOUNT,
      kind: "limit_trailing_sl",
      pool: POOL,
      collateral: "",
      debt: "",
      config: plan.config,
      rules: [{ id: 302, role: "swap", target: XLM }],
      state: {},
    };
    const q = async (amt: bigint) => ({ out: (amt * 29n) / 100n, routes: sdk.xdr.ScVal.scvVoid(), via: "test" });

    // Below 0.30 (0.25, then drop to 0.15): remains inactive with no watermark, never triggers
    assert.equal(await sizeTrailingStop(a, { usage: async () => [0n, false], crossPrice: async () => 0.25, quote: q }), null);
    assert.equal(a.state?.activated, false);
    assert.equal(a.state?.highWatermark, undefined);

    assert.equal(await sizeTrailingStop(a, { usage: async () => [0n, false], crossPrice: async () => 0.15, quote: q }), null);
    assert.equal(a.state?.activated, false);
    assert.equal(a.state?.highWatermark, undefined);

    // Crosses 0.30 (0.32): activates with peak 0.32, trigger 0.288
    assert.equal(await sizeTrailingStop(a, { usage: async () => [0n, false], crossPrice: async () => 0.32, quote: q }), null);
    assert.equal(a.state?.activated, true);
    assert.equal(a.state?.highWatermark, 0.32);
    assert.equal(a.state?.triggerPrice, 0.288);

    // Pulls back to 0.285 (<= 0.288): executes cleanly on rule 302
    const built = await sizeTrailingStop(a, {
      usage: async () => [0n, false],
      crossPrice: async () => 0.285,
      tokenBalance: async () => 1_000_000_000n,
      quote: q,
    });
    assert.ok(built);
    assert.equal(built.ruleIds(0, 1, XLM), 302);
    assert.equal(built.withdrawn, 1_000_000_000n);
  });
});

describe("keeper debt_switch and 5-DEX lp_exit", () => {
  type Automation = import("../src/keeper.js").Automation;
  type Position = import("../src/blend-position.js").Position;
  type XoxnoPosition = import("../src/xoxno-position.js").XoxnoPosition;

  const invokeFn = (op: unknown) => (op as sdk.xdr.Operation).body().invokeHostFunctionOp().hostFunction().invokeContract();

  it("validates DebtSwitch and multi-DEX lpDex in automation-rules", () => {
    const baseDs: RuleSpec = {
      role: "debt_switch",
      target: POOL,
      action: "DebtSwitch",
      trigger: { kind: "price_below", base: XLM, quote: USDC, value: 0.2 },
      pool: POOL,
      asset: XLM,
      sell: USDC,
      maxAmount: "1000000000",
      minHf: 1.1,
      oneShot: true,
    };
    assert.equal(rules.ruleProblem(baseDs), null);
    assert.ok(rules.ruleProblem({ ...baseDs, sell: undefined }));
    assert.ok(rules.ruleProblem({ ...baseDs, sell: XLM }));
    assert.ok(rules.ruleProblem({ ...baseDs, oneShot: false }));
    assert.ok(rules.ruleProblem({ ...baseDs, minHf: 1.0 }));

    const baseLp: RuleSpec = {
      role: "pool",
      target: POOL,
      action: "LpExit",
      trigger: { kind: "price_above", base: XLM, quote: USDC, value: 0.25 },
      pool: POOL,
      asset: C(30),
      oneShot: true,
    };
    for (const lpDex of [0, 1, 2, 3, 4]) {
      assert.equal(rules.ruleProblem({ ...baseLp, lpDex }), null, `lpDex=${lpDex} should be valid`);
      const map = rules.guardParams(sdk, { ...baseLp, lpDex }).map()!;
      const entry = map.find((e) => e.key().sym().toString() === "lp_dex");
      assert.equal(entry?.val().u32(), lpDex);
    }
    // Aqua CLMM (lpDex=5) requires tickLower < tickUpper and target == pool
    assert.equal(rules.ruleProblem({ ...baseLp, lpDex: 5, lpTickLower: -600, lpTickUpper: 600 }), null);
    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 5 }), "Aqua CLMM without ticks must be refused");
    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 5, lpTickLower: 600, lpTickUpper: -600 }), "inverted ticks must be refused");
    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 5, lpTickLower: -600, lpTickUpper: 600, lpTokenId: 1 }), "tokenId forbidden on Aqua CLMM");
    const clMap = rules.guardParams(sdk, { ...baseLp, lpDex: 5, lpTickLower: -600, lpTickUpper: 600 }).map()!;
    assert.equal(clMap.find((e) => e.key().sym().toString() === "lp_tick_lower")?.val().i32(), -600);
    assert.equal(clMap.find((e) => e.key().sym().toString() === "lp_tick_upper")?.val().i32(), 600);

    // Sushi V3 (lpDex=6) uses tokenId and forbids tick bounds
    assert.equal(rules.ruleProblem({ ...baseLp, lpDex: 6, lpTokenId: 42 }), null);
    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 6, lpTokenId: 42, lpTickLower: -600 }), "ticks forbidden on Sushi V3");
    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 6, lpTokenId: 42, target: XLM }), "Sushi V3 must target pool/PM");
    const suMap = rules.guardParams(sdk, { ...baseLp, lpDex: 6, lpTokenId: 42 }).map()!;
    assert.equal(suMap.find((e) => e.key().sym().toString() === "lp_token_id")?.val().u32(), 42);

    assert.ok(rules.ruleProblem({ ...baseLp, lpDex: 7 }), "lpDex=7 must be refused");
    assert.ok(rules.ruleProblem({ ...baseDs, lpDex: 1 }), "non-LP action with lpDex != 0 must be refused");
  });

  it("sizes Blend debt_switch cleanly via decide() and builds strategy.debt_switch", async () => {
    const pos: Position = {
      pool: POOL,
      account: ACCOUNT,
      oracle: C(30),
      oracleDecimals: 7,
      legs: [
        { asset: XLM, index: 0, decimals: 7, scalar: 10_000_000n, price: 2_500_000n, cf: 0.75, lf: 1, dRate: 1_000_000_000_000n, collateral: 20_000_000_000n, debt: 0n },
        { asset: USDC, index: 1, decimals: 7, scalar: 10_000_000n, price: 10_000_000n, cf: 0.85, lf: 1, dRate: 1_000_000_000_000n, collateral: 0n, debt: 200_000_000n },
      ],
      collEff: 3_750_000_000n,
      debtEff: 200_000_000n,
      collRaw: 5_000_000_000n,
      debtRaw: 200_000_000n,
      health: 18.75,
    };
    const a: Automation = {
      id: 401,
      account: ACCOUNT,
      kind: "debt_switch",
      pool: POOL,
      collateral: XLM,
      debt: USDC,
      config: { from: USDC, to: XLM, amount: "100000000", direction: "under", price: 0.3, maxSlippageBps: 200 },
      rules: [
        { id: 41, role: "debt_switch", target: POOL },
        { id: 42, role: "debt_approve", target: USDC },
      ],
    };
    const built = await decide(a, pos, {
      priceHit: async () => ({ hit: true, price: 0.25 }),
      quoteIn: async (outAmt) => outAmt * 4n,
      quote: async (inAmt) => ({ out: inAmt / 4n, routes: sdk.xdr.ScVal.scvVoid(), via: "soroswap" }),
      oraclePrice: async () => 2_500_000n,
      reserveFactors: async () => ({ cf: 0.75, lf: 1, decimals: 7 }),
      latestLedger: async () => 1000,
    });
    assert.ok(built);
    const fn = invokeFn(built.op);
    assert.equal(fn.functionName().toString(), "debt_switch");
    assert.equal(sdk.scValToNative(fn.args()[1]), 41); // rule_id
    assert.equal(sdk.Address.fromScVal(fn.args()[2]).toString(), XLM); // new_debt
    assert.equal(sdk.Address.fromScVal(fn.args()[4]).toString(), USDC); // old_debt
    assert.equal(sdk.scValToNative(fn.args()[5]), 100_000_000n); // repay
    assert.equal(built.ruleIds(0, 2, POOL), 41);
    assert.equal(built.ruleIds(1, 2, USDC), 42);
  });

  it("sizes XOXNO x_debt_switch with grandfathered fee cap min(strategyFee, ruleCap)", async () => {
    const xPos: XoxnoPosition = {
      pool: rules.XOXNO_CONTROLLER,
      account: ACCOUNT,
      oracle: C(31),
      oracleDecimals: 18,
      accountId: 9,
      spokeId: 1,
      legs: [
        { asset: XLM, hubId: 1, index: 0, decimals: 7, scalar: 10_000_000n, price: 250_000_000_000_000_000n, cf: 0.75, lf: 1, dRate: 0n, collateral: 20_000_000_000n, debt: 0n },
        { asset: USDC, hubId: 1, index: 1, decimals: 7, scalar: 10_000_000n, price: 1_000_000_000_000_000_000n, cf: 0.85, lf: 1, dRate: 0n, collateral: 0n, debt: 500_000_000n },
      ],
      collEff: 3_750n * 10n ** 18n,
      debtEff: 50n * 10n ** 18n,
      collRaw: 5_000n * 10n ** 18n,
      debtRaw: 50n * 10n ** 18n,
      health: 75,
    };
    const a: Automation = {
      id: 402,
      account: ACCOUNT,
      kind: "debt_switch",
      pool: rules.XOXNO_CONTROLLER,
      collateral: XLM,
      debt: USDC,
      config: { protocol: "xoxno", from: USDC, to: XLM, amount: "200000000", direction: "under", price: 0.3, maxSlippageBps: 200 },
      rules: [{ id: 51, role: "debt_switch", target: rules.XOXNO_CONTROLLER }],
    };
    // Strategy raised fee to 80 bps, but user signed rule cap 30 bps -> keeper must size fee using grandfathered 30 bps!
    const built = await sizeXDebtSwitch(a, xPos, {
      xoxnoQuote: async () => ({ routeXdr: Buffer.from([1, 2, 3]).toString("base64"), amountIn: 800_000_000n, amountOut: 200_000_000n, amountOutMin: 198_000_000n }),
      xoxnoPriceDecimals: async () => ({ price: 250_000_000_000_000_000n, decimals: 7 }),
      strategyFeeBps: async () => 80,
      ruleFeeBps: async () => 30,
    });
    const fn = invokeFn(built.op);
    assert.equal(fn.functionName().toString(), "x_debt_switch");
    assert.equal(sdk.scValToNative(fn.args()[1]), 51);
    assert.equal(sdk.scValToNative(fn.args()[3]), 800_000_000n); // amount in new_debt (XLM) units
    const feeAmt = sdk.scValToNative(fn.args()[7]) as bigint;
    // 30 bps of 800_000_000 XLM = 2_400_000, with 95% headroom = 2_280_000 (far below 80 bps = 6_400_000!)
    assert.equal(feeAmt, 2_280_000n);
  });

  it("sizes lp_exit across all 5 fungible DEXes (Aqua, Soroswap, Phoenix, Comet, Curve) for SL and TP", async () => {
    const shareTok = C(60);
    const cases: { proto: string; dex: number; direction: "under" | "over"; px: number; view: (c: string, m: string) => Promise<unknown> }[] = [
      {
        proto: "aqua",
        dex: 0,
        direction: "under",
        px: 0.15,
        view: async (_c, m) => (m === "share_id" ? shareTok : m === "balance" ? 500n : m === "get_reserves" ? [10000n, 2000n] : 1000n),
      },
      {
        proto: "soroswap",
        dex: 1,
        direction: "over",
        px: 0.35,
        view: async (_c, m) => (m === "balance" ? 500n : m === "get_reserves" ? [10000n, 2000n] : 1000n),
      },
      {
        proto: "phoenix",
        dex: 2,
        direction: "over",
        px: 0.35,
        view: async (_c, m) =>
          m === "query_pool_info"
            ? { asset_a: { address: XLM, amount: 10000n }, asset_b: { address: USDC, amount: 2000n }, asset_lp_share: { address: shareTok, amount: 1000n } }
            : 500n,
      },
      {
        proto: "comet",
        dex: 3,
        direction: "under",
        px: 0.15,
        view: async (_c, m) => (m === "balance" ? 500n : m === "get_tokens" ? [XLM, USDC] : m === "get_balance" ? 10000n : 1000n),
      },
      {
        proto: "curve",
        dex: 4,
        direction: "over",
        px: 0.35,
        view: async (_c, m) => (m === "balance" ? 500n : m === "get_balances" ? [10000n, 2000n] : 1000n),
      },
    ];
    for (const tc of cases) {
      assert.equal(resolveLpDex({ protocol: tc.proto }), tc.dex);
      const built = await sizeLpExit(
        {
          id: 500 + tc.dex,
          account: ACCOUNT,
          pool: POOL,
          config: { protocol: tc.proto, base: XLM, quote: USDC, direction: tc.direction, price: 0.25, maxSlippageBps: 200 },
          rules: [{ id: 60 + tc.dex, role: "pool", target: POOL }],
        },
        async () => {},
        { crossPrice: async () => tc.px, view: tc.view },
      );
      assert.ok(built, `${tc.proto} lp_exit should build`);
      const fn = invokeFn(built.op);
      assert.equal(fn.functionName().toString(), "lp_exit");
      const mins = sdk.scValToNative(fn.args()[2]) as bigint[];
      // pro-rata 500/1000 of 10000 = 5000, minus half of 200 bps (1%) = 4950
      assert.equal(mins[0], 4950n, `${tc.proto} min0`);
      assert.match(built.label, tc.direction === "over" ? /take profit/ : /stop loss/);
    }
  });

  it("sizes lp_exit for Aqua CLMM (dex 5, including out-of-range) and Sushi V3 NFT (dex 6)", async () => {
    assert.equal(resolveLpDex({ protocol: "aqua_clmm" }), 5);
    assert.equal(resolveLpDex({ protocol: "aqua", poolType: "concentrated", tickLower: -600, tickUpper: 600 }), 5);
    assert.equal(resolveLpDex({ protocol: "sushi" }), 6);
    assert.equal(resolveLpDex({ protocol: "sushi_v3" }), 6);

    // Aqua CLMM out-of-range (token0 = 5000, token1 = 0)
    const aquaClBuilt = await sizeLpExit(
      {
        id: 505,
        account: ACCOUNT,
        pool: POOL,
        config: { protocol: "aqua_clmm", tickLower: -600, tickUpper: 600, base: XLM, quote: USDC, direction: "under", price: 0.25, maxSlippageBps: 200 },
        rules: [{ id: 65, role: "pool", target: POOL }],
      },
      async () => {},
      {
        crossPrice: async () => 0.15,
        view: async (_c, m) => (m === "get_position" ? { liquidity: 9000n } : m === "estimate_withdraw_position" ? [5000n, 0n] : null),
      },
    );
    assert.ok(aquaClBuilt, "Aqua CLMM lp_exit should build");
    const clFn = invokeFn(aquaClBuilt.op);
    assert.equal(clFn.functionName().toString(), "lp_exit");
    assert.deepEqual(sdk.scValToNative(clFn.args()[2]), [4950n, 0n]);

    // Sushi V3 NFT #42
    const factory = C(70);
    const v3Pool = C(71);
    const sushiBuilt = await sizeLpExit(
      {
        id: 506,
        account: ACCOUNT,
        pool: POOL,
        config: { protocol: "sushi", tokenId: 42, base: XLM, quote: USDC, direction: "over", price: 0.25, maxSlippageBps: 200 },
        rules: [{ id: 66, role: "pool", target: POOL }],
      },
      async () => {},
      {
        crossPrice: async () => 0.35,
        view: async (_c, m) => {
          if (m === "owner_of") return ACCOUNT;
          if (m === "get_position_with_fees") return { token0: XLM, token1: USDC, fee: 3000, liquidity: 8000n };
          if (m === "get_factory") return factory;
          if (m === "get_pool") return v3Pool;
          if (m === "slot0") return { sqrt_price_x96: 1n << 96n, tick: 0 };
          if (m === "position_principal") return [5000n, 1000n];
          return null;
        },
      },
    );
    assert.ok(sushiBuilt, "Sushi V3 lp_exit should build");
    const suFn = invokeFn(sushiBuilt.op);
    assert.equal(suFn.functionName().toString(), "lp_exit");
    assert.deepEqual(sdk.scValToNative(suFn.args()[2]), [4950n, 990n]);

    // Sushi V3 NFT owned by someone else returns null cleanly
    const strangerBuilt = await sizeLpExit(
      {
        id: 507,
        account: ACCOUNT,
        pool: POOL,
        config: { protocol: "sushi", tokenId: 99, base: XLM, quote: USDC, direction: "over", price: 0.25, maxSlippageBps: 200 },
        rules: [{ id: 67, role: "pool", target: POOL }],
      },
      async () => {},
      { crossPrice: async () => 0.35, view: async (_c, m) => (m === "owner_of" ? C(99) : null) },
    );
    assert.equal(strangerBuilt, null);
  });
});
