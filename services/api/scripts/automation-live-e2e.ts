// Live end-to-end automation on TESTNET, through the exact code the product uses: the smart-account
// deploy, lending as the account (owner-signed), the plan-based rule builder + register, the keeper
// tick that signs as the keeper, and the owner-only off switch. Testnet funds only (friendbot).
//
//   cd services/api
//   npx tsx --env-file=.env.local --env-file=.env.automation-testnet.local scripts/automation-live-e2e.ts
//
// .env.automation-testnet.local (git-ignored): STELLAR_NETWORK=testnet, TESTNET_SEIDAR_* addresses
// from contracts/scripts/deploy-automation.mjs testnet, TESTNET_KEEPER_SECRET; .env.local gives
// DATABASE_URL (local Postgres) and SOROSWAP_API_KEY.
//
//  1. An LP seeds / re-pegs the testnet Soroswap XLM/USDC pair at the Blend oracle price.
//  2. A fresh owner deploys a Seidar account, funds it, opens XLM collateral / USDC debt at ~1.20
//     as the account.
//  3. Liquidation protection (below 1.30, to 1.60): the keeper repays; the off switch is refused
//     while the rules are on chain, then works once the owner removed them.
//  4. Leverage management (repay 1.20 -> 1.35, boost over 1.50 -> 1.35): the keeper boosts (on
//     the boost rule — the repay rule sits on the same pool).
//  5. Boost on price (once, floor 1.15, ceiling 1.40).
//  6. Limit order, 7. DCA run, 8. stop loss (close to collateral, debt-free).
// Every keeper action leaves the 0.3% automation fee in the fee vault.

import * as sdk from "@stellar/stellar-sdk";
import { buildInvoke, networkPassphrase, sorobanView, submitAndWait } from "../src/rpc.js";
import { buildDeployAccount, automationConfig } from "../src/smart-account-tx.js";
import { buildLending } from "../src/lending.js";
import { buildRemoveRule, buildRuleStep, listAutomation, registerAccount, registerAutomation, setAutomationStatus } from "../src/automation.js";
import { blendPosition, crossPrice } from "../src/blend-position.js";
import { keeperTick } from "../src/keeper.js";
import { routerAddress } from "../src/fees.js";
import { getPool } from "../src/db.js";
import { isTestnet, TESTNET } from "../src/net.js";
import { keeperSecret } from "../src/keeper-main.js";
import type { Plan, RuleSpec } from "../src/automation-rules.js";

const POOL = TESTNET.blendPool;
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const ROUTER = TESTNET.soroswapRouter;
const owner = sdk.Keypair.random();
const a = (x: string) => sdk.Address.fromString(x).toScVal();
const i128 = (x: bigint) => sdk.nativeToScVal(x, { type: "i128" });
const log = (...x: unknown[]) => console.log(...x);

async function friendbot(pub: string) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${pub}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}

async function send(xdr: string, kp: sdk.Keypair, label: string) {
  const tx = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase()) as sdk.Transaction;
  tx.sign(kp);
  const r = await submitAndWait(tx.toXDR());
  if (!r.ok) throw new Error(`${label}: ${r.error} ${r.hash ?? ""}`);
  log(`✓ ${label}  ${r.hash}`);
  return r;
}

async function lending(from: string, signer: string | undefined, actions: { action: string; asset: string; amount: string }[], label: string, kp: sdk.Keypair) {
  const r = await buildLending({ protocol: "blend", from, signer, pool: POOL, actions: actions as never });
  if (!r.body.ok) throw new Error(`${label}: ${(r.body as { error: string }).error}`);
  await send((r.body as { xdr: string }).xdr, kp, label);
}

const health = async (account: string) => (await blendPosition(POOL, account)).health;
const balance = async (token: string, who: string) => BigInt(String(await sorobanView(token, "balance", [a(who)])));

/** Owner signs one add_context_rule per plan rule, then registers the plan. */
async function enable(account: string, plan: Plan): Promise<number> {
  for (const r of plan.rules) {
    const b = await buildRuleStep({ owner: owner.publicKey(), account, plan, role: r.role });
    if (!b.body.ok) throw new Error(`${plan.kind} ${r.role}: ${(b.body as { error: string }).error}`);
    await send((b.body as { xdr: string }).xdr, owner, `${plan.kind}: ${r.role} rule (${(b.body as { tag: string }).tag})`);
  }
  const reg = await registerAutomation({ owner: owner.publicKey(), account, plan });
  if (!reg.body.ok) throw new Error(`register ${plan.kind}: ${(reg.body as { error: string }).error}`);
  const id = Number((reg.body as { id: number }).id);
  log(`· ${plan.kind} registered as #${id}, rules ${JSON.stringify((reg.body as { rules: unknown }).rules)}`);
  return id;
}

async function tick(id: number, label: string, secret: string) {
  await keeperTick(secret);
  const { rows } = await getPool().query("SELECT * FROM automation_runs WHERE automation_id = $1 ORDER BY id DESC LIMIT 1", [id]);
  const { rows: au } = await getPool().query("SELECT status, last_note FROM automations WHERE id = $1", [id]);
  log(`· ${label}: run ${rows[0]?.status ?? "none"} ${rows[0]?.tx_hash ?? ""} — ${rows[0]?.note || au[0]?.last_note || ""}`);
  if (rows[0]?.status !== "executed") throw new Error(`${label}: keeper did not execute`);
  return au[0]?.status as string;
}

/** Disable like the app: removing the rules first; the off switch refuses before that. */
async function disable(account: string, id: number, checkRefusal = false) {
  const { rows } = await getPool().query<{ rules: unknown }>("SELECT rules FROM automations WHERE id = $1", [id]);
  const rules = (typeof rows[0].rules === "string" ? JSON.parse(rows[0].rules) : rows[0].rules) as { id: number }[];
  if (checkRefusal) {
    const early = await setAutomationStatus({ owner: owner.publicKey(), id, status: "off" });
    if (early.body.ok) throw new Error("the off switch worked while the rules were still on chain");
    log(`· off switch refused while the rules are on chain: "${(early.body as { error: string }).error}"`);
  }
  for (const r of rules) {
    const b = await buildRemoveRule({ owner: owner.publicKey(), account, ruleId: r.id });
    if (!b.body.ok) throw new Error(`remove #${r.id}: ${(b.body as { error: string }).error}`);
    await send((b.body as { xdr: string }).xdr, owner, `remove rule #${r.id}`);
  }
  const off = await setAutomationStatus({ owner: owner.publicKey(), id, status: "off" });
  if (!off.body.ok) throw new Error(`off: ${(off.body as { error: string }).error}`);
  log(`· automation #${id} off`);
}

/** Move the shared testnet Soroswap pair back to the oracle price (anyone can trade it). */
async function repeg(oraclePx: number) {
  const pair = String(await sorobanView(ROUTER, "router_pair_for", [a(XLM), a(USDC)]));
  const [r0, r1] = (await sorobanView(pair, "get_reserves")) as bigint[];
  const t0 = String(await sorobanView(pair, "token_0"));
  const [rx, ru] = t0 === XLM ? [r0, r1] : [r1, r0];
  const px = Number(ru) / Number(rx);
  log(`· pair price ${px.toFixed(4)} vs oracle ${oraclePx}`);
  if (Math.abs(px / oraclePx - 1) < 0.01) return;
  const k = Number(rx) * Number(ru);
  const ruTarget = BigInt(Math.floor(Math.sqrt(k * oraclePx)));
  const rxTarget = BigInt(Math.floor(Math.sqrt(k / oraclePx)));
  const kp = sdk.Keypair.random();
  await friendbot(kp.publicKey());
  await trustUsdc(kp);
  const deadline = sdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 600), { type: "u64" });
  if (px < oraclePx) {
    const usdcIn = ((ruTarget - ru) * 1004n) / 1000n;
    const coll = BigInt(Math.ceil((Number(usdcIn) / oraclePx) * 1.6));
    await lending(kp.publicKey(), undefined, [
      { action: "supply", asset: XLM, amount: coll.toString() },
      { action: "borrow", asset: USDC, amount: usdcIn.toString() },
    ], `re-peg: supply ${Number(coll) / 1e7} XLM, borrow ${Number(usdcIn) / 1e7} USDC`, kp);
    const sw = await buildInvoke({ from: kp.publicKey(), op: new sdk.Contract(ROUTER).call("swap_exact_tokens_for_tokens", i128(usdcIn), i128(0n), sdk.xdr.ScVal.scvVec([a(USDC), a(XLM)]), a(kp.publicKey()), deadline) });
    await send(sw.xdr, kp, "re-peg: buy XLM");
  } else {
    const xlmIn = ((rxTarget - rx) * 1004n) / 1000n;
    const sw = await buildInvoke({ from: kp.publicKey(), op: new sdk.Contract(ROUTER).call("swap_exact_tokens_for_tokens", i128(xlmIn), i128(0n), sdk.xdr.ScVal.scvVec([a(XLM), a(USDC)]), a(kp.publicKey()), deadline) });
    await send(sw.xdr, kp, "re-peg: sell XLM");
  }
}

async function trustUsdc(kp: sdk.Keypair) {
  const name = String(await sorobanView(USDC, "name")); // "USDC:G..."
  const [code, issuer] = name.split(":");
  const horizon = new sdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const t = new sdk.TransactionBuilder(await horizon.loadAccount(kp.publicKey()), { fee: "10000", networkPassphrase: networkPassphrase() })
    .addOperation(sdk.Operation.changeTrust({ asset: new sdk.Asset(code, issuer) }))
    .setTimeout(60)
    .build();
  t.sign(kp);
  await horizon.submitTransaction(t);
}

const approve = (role: string, token: string): RuleSpec => ({ role, target: token, pool: POOL, action: "Approve", trigger: { kind: "always" } });

async function main() {
  if (!isTestnet()) throw new Error("run with STELLAR_NETWORK=testnet (.env.automation-testnet.local)");
  const cfg = automationConfig();
  if (!cfg.enabled) throw new Error("TESTNET_SEIDAR_* addresses missing");
  const secret = await keeperSecret();
  await friendbot(owner.publicKey());
  log(`· owner ${owner.publicKey()} (keeper ${cfg.keeper})`);
  const xlmPx = await crossPrice(POOL, XLM, USDC);
  log(`· oracle XLM = ${xlmPx} USDC`);

  // 1. Liquidity on the testnet Soroswap pair.
  const pair = await sorobanView(ROUTER, "router_pair_for", [a(XLM), a(USDC)]).catch(() => null);
  let reserves: bigint[] = [];
  try {
    reserves = ((await sorobanView(String(pair), "get_reserves")) as bigint[]) ?? [];
  } catch {
    reserves = [];
  }
  if (!reserves.length || reserves[0] < 1_000_0000000n) {
    const lp = sdk.Keypair.random();
    await friendbot(lp.publicKey());
    await trustUsdc(lp);
    await lending(lp.publicKey(), undefined, [
      { action: "supply", asset: XLM, amount: (6_000_0000000n).toString() },
      { action: "borrow", asset: USDC, amount: (300_0000000n).toString() },
    ], "LP: supply 6000 XLM + borrow 300 USDC", lp);
    const xlmIn = BigInt(Math.floor((300 / xlmPx) * 1e7));
    const add = await buildInvoke({
      from: lp.publicKey(),
      op: new sdk.Contract(ROUTER).call("add_liquidity", a(XLM), a(USDC), i128(xlmIn), i128(300_0000000n), i128(0n), i128(0n), a(lp.publicKey()), sdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 600), { type: "u64" })),
    });
    await send(add.xdr, lp, `LP: add liquidity ${Number(xlmIn) / 1e7} XLM / 300 USDC`);
  } else log(`· Soroswap pair already seeded (${pair})`);
  await repeg(xlmPx);

  // 2. The owner's smart account + a position at ~1.20, plus loose XLM to sell.
  const dep = await buildDeployAccount(owner.publicKey());
  const d = await send(dep.xdr, owner, `deploy account ${dep.account}`);
  const account = dep.account;
  const ra = await registerAccount({ owner: owner.publicKey(), account, hash: d.hash });
  if (!ra.body.ok) throw new Error(`register account: ${(ra.body as { error: string }).error}`);
  const coll = 400_0000000n;
  const fund = await buildInvoke({ from: owner.publicKey(), op: new sdk.Contract(XLM).call("transfer", a(owner.publicKey()), a(account), i128(coll + 60_0000000n)) });
  await send(fund.xdr, owner, "fund the account with 460 XLM");
  const cf = 0.9;
  const debtUsd = (400 * xlmPx * cf * 0.95) / 1.2;
  await lending(account, owner.publicKey(), [
    { action: "supply", asset: XLM, amount: coll.toString() },
    { action: "borrow", asset: USDC, amount: BigInt(Math.floor(debtUsd * 1e7)).toString() },
  ], `as the account: supply 400 XLM + borrow ${debtUsd.toFixed(2)} USDC`, owner);
  const h0 = (await health(account))!;
  log(`· health ${h0.toFixed(3)}`);
  const VAULT = routerAddress()!;
  const fees = (t: string) => balance(t, VAULT);
  const slip = 300;

  // 3. Liquidation protection.
  const prot = await enable(account, {
    kind: "protection",
    pool: POOL,
    collateral: XLM,
    debt: USDC,
    config: { triggerHf: 1.3, targetHf: 1.6, maxSlippageBps: slip },
    rules: [
      { role: "repay", target: POOL, pool: POOL, action: "Repay", trigger: { kind: "health_below", value: 1.3 }, minHf: 1.6, maxHf: 2.0, sell: XLM, buy: USDC, maxSlippageBps: slip },
      approve("debt_approve", USDC),
    ],
  });
  const f0 = await fees(USDC);
  await tick(prot, "protection", secret);
  const h1 = (await health(account))!;
  log(`· health ${h0.toFixed(3)} -> ${h1.toFixed(3)}; automation fee ${Number((await fees(USDC)) - f0) / 1e7} USDC in the vault`);
  if (!(h1 >= 1.6 && h1 <= 2.0)) throw new Error("protection: health not in [1.6, 2.0]");
  await disable(account, prot, true);

  // 4. Leverage management: the boost runs on the boost rule (both rules sit on the pool).
  const lev = await enable(account, {
    kind: "leverage",
    pool: POOL,
    collateral: XLM,
    debt: USDC,
    config: { triggerHf: 1.2, targetHf: 1.35, boostEnabled: true, boostOver: 1.5, boostTo: 1.35, maxSlippageBps: slip },
    rules: [
      { role: "repay", target: POOL, pool: POOL, action: "Repay", trigger: { kind: "health_below", value: 1.2 }, minHf: 1.35, maxHf: 1.5, sell: XLM, buy: USDC, maxSlippageBps: slip },
      approve("debt_approve", USDC),
      { role: "boost", target: POOL, pool: POOL, action: "Boost", trigger: { kind: "health_above", value: 1.5 }, minHf: 1.2, maxHf: 1.5, sell: USDC, buy: XLM, maxSlippageBps: slip },
      approve("coll_approve", XLM),
    ],
  });
  await tick(lev, "leverage (boost)", secret);
  const h2 = (await health(account))!;
  log(`· health ${h1.toFixed(3)} -> ${h2.toFixed(3)}`);
  if (!(h2 < h1 && h2 >= 1.2 && h2 <= 1.5)) throw new Error("leverage: boost not inside [1.2, 1.5]");
  await disable(account, lev);

  // 5. Boost on price, once.
  const bp = await enable(account, {
    kind: "boost_price",
    pool: POOL,
    collateral: XLM,
    debt: USDC,
    config: { direction: "over", price: xlmPx * 0.9, targetHf: 1.25, maxSlippageBps: slip },
    rules: [
      { role: "boost", target: POOL, pool: POOL, action: "Boost", trigger: { kind: "price_above", base: XLM, quote: USDC, value: xlmPx * 0.9 }, oneShot: true, minHf: 1.15, maxHf: 1.4, sell: USDC, buy: XLM, maxSlippageBps: slip },
      approve("coll_approve", XLM),
    ],
  });
  const st = await tick(bp, "boost on price", secret);
  const h3 = (await health(account))!;
  log(`· health ${h2.toFixed(3)} -> ${h3.toFixed(3)} (automation ${st})`);
  if (st !== "done") throw new Error("boost on price: a one-shot automation should be done");

  // 6. Limit order: sell 20 XLM for USDC at >= 90% of the pool rate.
  const sell = 20_0000000n;
  const amounts = (await sorobanView(ROUTER, "router_get_amounts_out", [i128(sell), sdk.xdr.ScVal.scvVec([a(XLM), a(USDC)])])) as bigint[];
  const out = BigInt(amounts[amounts.length - 1]);
  const minRate = (((out * 10n ** 18n) / sell) * 90n) / 100n;
  const u0 = await balance(USDC, account);
  const limit = await enable(account, {
    kind: "limit",
    pool: POOL,
    collateral: "",
    debt: "",
    config: { sell: XLM, buy: USDC, sellCode: "XLM", buyCode: "USDC", sellDecimals: 7, buyDecimals: 7, maxAmount: sell.toString(), minRate: minRate.toString() },
    rules: [{ role: "swap", target: XLM, pool: POOL, action: "Swap", trigger: { kind: "always" }, asset: USDC, maxAmount: sell.toString(), minRate: minRate.toString(), maxSlippageBps: 0, cooldownLedgers: 12 }],
  });
  await tick(limit, "limit order", secret);
  const got = (await balance(USDC, account)) - u0;
  log(`· limit order: +${Number(got) / 1e7} USDC (limit ${Number((sell * minRate) / 10n ** 18n) / 1e7})`);
  if (got < (sell * minRate) / 10n ** 18n) throw new Error("limit: output below the limit");

  // 7. DCA: one run of 10 XLM (budget 20, every hour; the guard's oracle floor bounds it).
  const u1 = await balance(USDC, account);
  const dca = await enable(account, {
    kind: "dca",
    pool: POOL,
    collateral: "",
    debt: "",
    config: { sell: XLM, buy: USDC, sellCode: "XLM", buyCode: "USDC", sellDecimals: 7, buyDecimals: 7, maxAmount: "200000000", fill: "100000000", intervalSec: 3600, maxSlippageBps: slip },
    rules: [{ role: "swap", target: XLM, pool: POOL, action: "Swap", trigger: { kind: "always" }, asset: USDC, maxAmount: "200000000", maxFill: "100000000", minRate: "1", maxSlippageBps: slip, cooldownLedgers: 648 }],
  });
  await tick(dca, "DCA run", secret);
  log(`· DCA: +${Number((await balance(USDC, account)) - u1) / 1e7} USDC for 10 XLM`);

  // 8. Stop loss to collateral. The testnet pair is shallow: the owner first repays most debt
  //    from the account so one swap can buy back the rest within the slippage bound.
  await repeg(xlmPx);
  const debtNow = (await blendPosition(POOL, account)).legs.find((l) => l.asset === USDC)!.debt;
  const usdcHeld = await balance(USDC, account);
  const pay = debtNow - 8_0000000n < usdcHeld ? debtNow - 8_0000000n : usdcHeld;
  if (pay > 0n) await lending(account, owner.publicKey(), [{ action: "repay", asset: USDC, amount: pay.toString() }], `as the account: repay ${Number(pay) / 1e7} USDC`, owner);
  const sl = await enable(account, {
    kind: "stop_loss",
    pool: POOL,
    collateral: XLM,
    debt: USDC,
    config: { direction: "under", price: xlmPx * 1.1, closeTo: "collateral", maxSlippageBps: slip },
    rules: [
      { role: "close", target: POOL, pool: POOL, action: "Close", trigger: { kind: "price_below", base: XLM, quote: USDC, value: xlmPx * 1.1 }, oneShot: true, sell: XLM, buy: USDC, maxSlippageBps: slip },
      approve("debt_approve", USDC),
    ],
  });
  await tick(sl, "stop loss", secret);
  const pos = await blendPosition(POOL, account);
  log(`· after stop loss: health ${pos.health ?? "debt-free"}; account holds ${Number(await balance(XLM, account)) / 1e7} XLM`);
  if (pos.health != null) throw new Error("stop loss: still in debt");

  const state = await listAutomation(owner.publicKey());
  const rows = (state.body as { automations: { id: number; kind: string; status: string }[] }).automations;
  log(`· automations: ${rows.map((r) => `#${r.id} ${r.kind} ${r.status}`).join(", ")}`);
  log(`\nLIVE TESTNET AUTOMATION VERIFIED — owner ${owner.publicKey()}, account ${account}`);
  process.exit(0);
}

main().catch((e) => {
  console.error("✗", e instanceof Error ? e.message : e);
  process.exit(1);
});
