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
const { ruleIdsFor, priceTriggered } = await import("../src/keeper.js");
const { keeperSecret } = await import("../src/keeper-main.js");
const { useD1 } = await import("../src/db.js");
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

describe("register and the owner-only off switch (D1 SQL on sqlite)", () => {
  const plan = protection();
  let tag = "";
  before(async () => {
    useD1(sqliteD1() as never);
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
