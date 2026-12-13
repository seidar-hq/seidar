// Seidar keeper — runs every active automation (services/api/src/automation.ts lists the kinds).
// A separate process (keeper-main.ts) so KEEPER_SECRET never lives in the web API. The keeper can
// only do what the on-chain guard allows (contracts/automation/SECURITY.md); a wrong decision here
// costs a failed transaction, never funds.
//
// Per automation, every tick: read the position as the guard prices it (the Blend pool oracle, or
// for XOXNO the controller + XOXNO's aggregator), evaluate the trigger locally, and when it is hit
// size the action, fetch a fresh aggregator route, check the guard's value bound with margin, then
// build the strategy call with keeper-delegated auth on the owner-installed rules, sign, submit.
//
// The v2 strategy takes only (account, rule_id, ...): the guard, the receiver, the swap venue and
// the fee are pinned in the strategy and the rule, so the keeper passes none of them.

import { asJson, ruleFeeBps, ruleMaxAmount, rulesStillOn, type Kind } from "./automation.js";
import { blendPosition, crossPrice, oraclePrice, reserveFactors, type Leg, type Position } from "./blend-position.js";
import { aggregatorFeeBps, aggregatorQuote, type AggQuote } from "./aggregator-quote.js";
import { FEES, netOf } from "./fees.js";
import { ensureSchema, getPool } from "./db.js";
import { network } from "./net.js";
import { networkPassphrase, sorobanView, submitAndWait, withRpc } from "./rpc.js";
import { automationConfig, buildSmartAccountTx } from "./smart-account-tx.js";
import { sizeCompound, sizeLpExit, type LpExitDeps } from "./keeper-lp.js";
import { notifyKeeperOwner } from "./notifications.js";
import { hubKey, xoxnoCross, xoxnoPosition, xoxnoQuote, xoxnoPrices, type XoxnoPosition } from "./xoxno-position.js";

type Sdk = typeof import("@stellar/stellar-sdk");
type ScVal = import("@stellar/stellar-sdk").xdr.ScVal;

/** Assumed swap cost when sizing (fee + impact); the guard enforces the real bound. */
const SIZING_LOSS = 0.012;
/** Flash-cancel margin the strategy withdraws on top of a flash leg (flash_dust + a 1-stroop nudge). */
const dust = (l: Leg) => l.dRate / 1_000_000_000_000n + 3n;
const RATE_SCALE = 10n ** 18n;

export type KeeperDeps = {
  priceHit?: (a: Automation, base: string, quoteAsset: string) => Promise<{ hit: boolean; price: number }>;
  quote?: (amount: bigint, path: string[]) => Promise<AggQuote>;
  quoteIn?: (amountOut: bigint, path: string[]) => Promise<bigint>;
  oraclePrice?: (oracle: string, asset: string) => Promise<bigint>;
  reserveFactors?: (pool: string, asset: string) => Promise<{ cf: number; lf: number; decimals: number }>;
  latestLedger?: () => Promise<number>;
  xoxnoQuote?: typeof xoxnoQuote;
  xoxnoPriceDecimals?: (asset: string) => Promise<{ price: bigint; decimals: number }>;
  ruleMaxAmount?: (account: string, id: number) => Promise<bigint | null>;
  ruleFeeBps?: (account: string, id: number) => Promise<number | null>;
  strategyFeeBps?: () => Promise<number>;
  usage?: (account: string, ruleId: number) => Promise<[bigint, boolean]>;
  crossPrice?: (pool: string, base: string, quoteAsset: string) => Promise<number>;
  tokenBalance?: (token: string, account: string) => Promise<bigint>;
  lpExit?: LpExitDeps;
};

/** Effective collateral amount to switch, clamped to both held balance (minus dust) and on-chain `max_amount`. */
export function effectiveSwitchAmount(collateral: bigint, dustAmt: bigint, configAmount: unknown, maxAmount: bigint | null): bigint {
  const heldMax = collateral > dustAmt ? collateral - dustAmt : 0n;
  const cap = maxAmount != null && maxAmount >= 0n && maxAmount < heldMax ? maxAmount : heldMax;
  const want = configAmount === "all" ? cap : BigInt(String(configAmount ?? "0"));
  if (want <= 0n) return 0n;
  return want > cap ? cap : want;
}

/** Clamp `x_switch`'s `quoted_out` (strategy fee base) to XOXNO oracle output using `usd_at` integer math
 *  so `guard::settle_x` (`fee_val <= moved * fee_bps / 10_000`) holds even when DEX out beats the oracle. */
export function xSwitchQuotedOut(
  amount: bigint,
  fromPrice: bigint,
  fromScalar: bigint,
  toPrice: bigint,
  toScalar: bigint,
  qAmountOut: bigint,
): bigint {
  if (amount <= 0n || fromPrice <= 0n || fromScalar <= 0n || toPrice <= 0n || toScalar <= 0n || qAmountOut <= 0n) return 0n;
  const movedWad = (fromPrice * amount) / fromScalar;
  const oracleOut = (movedWad * toScalar) / toPrice;
  return qAmountOut < oracleOut ? qAmountOut : oracleOut;
}
/** Repeating kinds wait out the guard's 720-ledger cooldown (~1h). */
const COOLDOWN_MS = 65 * 60_000;
/** After a failed attempt, don't burn fees retrying every tick. */
const RETRY_MS = 10 * 60_000;

type RuleRef = { id: number; role: string; target: string };
export type Automation = {
  id: number;
  account: string;
  owner_wallet?: string;
  kind: Kind;
  pool: string;
  collateral: string;
  debt: string;
  config: Record<string, unknown>;
  rules: RuleRef[];
  state?: Record<string, unknown>;
};

const log = (...a: unknown[]) => console.log(`[keeper ${new Date().toISOString()}]`, ...a);
const num = (v: unknown) => Number(v);
const ONE_SHOT: Kind[] = ["repay_price", "boost_price", "stop_loss", "take_profit", "switch", "debt_switch", "lp_exit"];
const SWAP_KINDS: Kind[] = ["limit", "limit_oco", "limit_buy_oco", "limit_trailing_sl", "dca"];
const LIMIT_KINDS: Kind[] = ["limit", "limit_oco", "limit_buy_oco", "limit_trailing_sl"];
const LIMIT_WAIT_MS = 65_000;
const isX = (a: Automation) => a.config.protocol === "xoxno";
const LP_KINDS: Kind[] = ["lp_compound", "lp_exit"];
const compoundWaitMs = (a: Automation) => Number(a.config.cooldownLedgers ?? 17_280) * 5_000 + 5 * 60_000;
/** DCA: the keeper runs a slice every `intervalSec`. */
const dcaWaitMs = (a: Automation) => Math.max(60, Number(a.config.intervalSec ?? 86_400)) * 1_000;

export class Skip extends Error {}

/** The one rule id of a role on this automation. */
function rule(a: Automation, role: string): number {
  const r = a.rules.find((x) => x.role === role);
  if (!r) throw new Skip(`missing ${role} rule`);
  return r.id;
}
/**
 * The keeper rule each auth context uses. The pool's own context (flash_loan / submit) takes the
 * rule of the action being run (`poolRole`): a leverage automation has a repay AND a boost rule
 * on the same pool, and the guard only accepts the rule it armed. Every other context (a token's
 * approve) takes the one rule on the contract it calls.
 */
export const ruleIdsFor = (a: Pick<Automation, "pool" | "rules">, poolRole?: string) => (_i: number, _t: number, contract: string) => {
  if (poolRole && contract === a.pool) return rule(a as Automation, poolRole);
  const r = a.rules.find((x) => x.target === contract && (contract !== a.pool || !poolRole));
  if (!r) throw new Skip(`no keeper rule for ${contract.slice(0, 6)}…`);
  return r.id;
};

const FEE_CACHE_MS = 5 * 60_000;
let strategyFee: { strategy: string; bps: number; at: number } | null = null;
let strategyDcaFee: { strategy: string; bps: number; at: number } | null = null;
/** The deployed strategy's automation fee (bps), refreshed every 5 min. */
async function feeBps(): Promise<number> {
  const s = automationConfig().strategy!;
  const now = Date.now();
  if (!strategyFee || strategyFee.strategy !== s || now - strategyFee.at > FEE_CACHE_MS) {
    const bps = await sorobanView(s, "fee", [])
      .then((r) => Number((r as [string, number])[1]))
      .catch(() => FEES.automationBps);
    strategyFee = { strategy: s, bps, at: now };
  }
  return strategyFee.bps;
}
/** The deployed strategy's DCA fee (bps), refreshed every 5 min. */
async function dcaFeeBps(): Promise<number> {
  const s = automationConfig().strategy!;
  const now = Date.now();
  if (!strategyDcaFee || strategyDcaFee.strategy !== s || now - strategyDcaFee.at > FEE_CACHE_MS) {
    const bps = await sorobanView(s, "dca_fee", [])
      .then((r) => Number(r))
      .catch(() => FEES.dcaBps);
    strategyDcaFee = { strategy: s, bps, at: now };
  }
  return strategyDcaFee.bps;
}

/** Fresh aggregator route for selling `amount` of path[0]; `out` is net of Seidar's fee. */
async function quote(amount: bigint, path: string[], bpsOverride?: number): Promise<AggQuote> {
  const [q, bps] = await Promise.all([aggregatorQuote(path[0], path[1], amount), bpsOverride != null ? Promise.resolve(bpsOverride) : feeBps()]);
  return { ...q, out: netOf(q.out, bps) };
}

/** Input estimate for `amountOut` (direct Soroswap pair + fees); the following quote is what counts. */
async function quoteIn(amountOut: bigint, path: string[]): Promise<bigint> {
  const sdk = await import("@stellar/stellar-sdk");
  const router =
    network() === "testnet" ? (await import("./net.js")).TESTNET.soroswapRouter : "CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH";
  const amounts = (await sorobanView(router, "router_get_amounts_in", [
    sdk.nativeToScVal(amountOut, { type: "i128" }),
    sdk.xdr.ScVal.scvVec(path.map((x) => sdk.Address.fromString(x).toScVal())),
  ])) as bigint[];
  const bps = (await aggregatorFeeBps()) + BigInt(await feeBps());
  return (BigInt(amounts[0]) * 10_000n + 9_999n - bps) / (10_000n - bps);
}

/** Oracle value of a token amount (oracle units, as a float). */
const val = (l: Leg, amount: bigint) => (Number(amount) / Number(l.scalar)) * Number(l.price);

function legs(a: Automation, p: Position): { c: Leg; d: Leg } {
  const c = p.legs.find((l) => l.asset === a.collateral);
  const d = p.legs.find((l) => l.asset === a.debt);
  if (!c || !d) throw new Skip("position no longer holds this collateral/debt pair");
  return { c, d };
}

/** The keeper's margin inside the owner's bound (bps): the guard allows slippage + the accepted
 *  fee, and quotes here are already net of the fee. */
const floorOf = (a: Automation) => 1 - (num(a.config.maxSlippageBps ?? 150) + FEES.automationBps - 30) / 10_000;

export type Built = {
  op: unknown;
  ruleIds: (i: number, total: number, contract: string) => number;
  withdrawn: bigint;
  repaid: bigint;
  label: string;
  doneNote?: string;
};

const short = (x: string) => `${x.slice(0, 4)}…${x.slice(-4)}`;
const fmt = (amt: bigint, l: Leg) => `${(Number(amt) / 10 ** l.decimals).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${short(l.asset)}`;

/** strategy.<fn>(account, rule_id, ...args, deadline, approve_expiry). */
async function strategyCall(fn: string, a: Automation, args: [string, unknown][], withExpiry = true, latestLedger?: () => Promise<number>) {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const enc = ([t, v]: [string, unknown]) =>
    t === "a" ? ad(String(v)) : t === "i" ? sdk.nativeToScVal(v as bigint, { type: "i128" }) : (v as ScVal); // "r": encoded routes
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const tail = withExpiry
    ? [
        sdk.nativeToScVal(deadline, { type: "u64" }),
        sdk.nativeToScVal((latestLedger ? await latestLedger() : (await withRpc((srv) => srv.getLatestLedger())).sequence) + 12, { type: "u32" }),
      ]
    : [sdk.nativeToScVal(deadline, { type: "u64" })];
  const op = new sdk.Contract(cfg.strategy!).call(fn, ad(a.account), sdk.nativeToScVal(rule(a, ruleRole(fn)), { type: "u32" }), ...args.map(enc), ...tail);
  return { op };
}
/** Which keeper role a flash strategy entry point runs on. */
const ruleRole = (fn: string) => ({ protect: "repay", boost: "boost", close: "close", switch: "switch", debt_switch: "debt_switch" })[fn] ?? fn;

/** A one-shot rule must reach its target on chain (the guard refuses a partial action), so the
 *  keeper never shrinks one to fit thin liquidity: it waits instead. */
const isOneShot = (a: Automation) => ONE_SHOT.includes(a.kind);

/** Sell collateral to repay debt so health lands on `target` (or full debt). */
async function sizeRepay(a: Automation, p: Position, target: number | "full"): Promise<Built> {
  const { c, d } = legs(a, p);
  const path = [a.collateral, a.debt];
  let withdraw: bigint;
  if (target === "full") {
    withdraw = await quoteIn((d.debt * 1015n) / 1000n, path);
  } else {
    const denom = (target * (1 - SIZING_LOSS)) / d.lf - c.cf;
    const V = denom > 0 ? Math.max(0, (target * Number(p.debtEff) - Number(p.collEff)) / denom) : 0;
    withdraw = BigInt(Math.floor((V / Number(c.price)) * Number(c.scalar)));
  }
  if (withdraw > (c.collateral * 95n) / 100n) {
    if (target === "full") throw new Skip("collateral can't cover the whole debt");
    withdraw = (c.collateral * 95n) / 100n;
  }
  if (withdraw <= 0n) throw new Skip("nothing to repay");
  let q: AggQuote | null = null;
  let out = 0n;
  let ok = false;
  for (let i = 0; i < 8 && withdraw > 0n; i++) {
    q = await quote(withdraw, path);
    out = q.out;
    if (out > 0n && val(d, (out * 99n) / 100n) >= val(c, withdraw) * floorOf(a)) {
      ok = true;
      break;
    }
    if (target === "full" || isOneShot(a)) throw new Skip("swap liquidity is too thin to repay to your target within your slippage — waiting");
    withdraw /= 2n;
  }
  if (!ok) throw new Skip("the swap price is too far from the oracle for a safe repay right now");
  const repay = (out * 990n) / 1000n;
  return {
    ...(await strategyCall("protect", a, [
      ["a", a.collateral],
      ["i", withdraw],
      ["a", a.debt],
      ["i", repay],
      ["r", q!.routes],
      ["i", (out * 995n) / 1000n],
    ])),
    ruleIds: ruleIdsFor(a, "repay"),
    withdrawn: withdraw,
    repaid: repay,
    label: `Repaid ${fmt(repay, d)} with ${fmt(withdraw, c)} collateral (via ${q!.via})`,
  };
}

/** Health Blend must still see right after an Unwind round's withdraw. */
const UNWIND_FLOOR = 1.02;
const UNWIND_ROUND_MS = 90_000;
const isUnwind = (a: Automation) => a.rules.some((r) => r.role === "unwind");

/** One Unwind round (no flash loan). */
async function sizeUnwind(a: Automation, p: Position, target: number | "full", deps?: KeeperDeps): Promise<Built> {
  const { c, d } = legs(a, p);
  const path = [a.collateral, a.debt];
  const vRoom = Math.max(0, (Number(p.collEff) - UNWIND_FLOOR * Number(p.debtEff)) / c.cf);
  const maxRoom = BigInt(Math.floor((vRoom / Number(c.price)) * Number(c.scalar)));
  let withdraw: bigint;
  if (target === "full") {
    const need = await (deps?.quoteIn ?? quoteIn)((d.debt * 1015n) / 1000n, path);
    withdraw = need < maxRoom ? need : maxRoom;
  } else {
    const denom = (target * (1 - SIZING_LOSS)) / d.lf - c.cf;
    const vTarget = denom > 0 ? Math.max(0, (target * Number(p.debtEff) - Number(p.collEff)) / denom) : 0;
    const V = Math.min(vTarget, vRoom);
    withdraw = BigInt(Math.floor((V / Number(c.price)) * Number(c.scalar)));
  }
  if (withdraw > (c.collateral * 95n) / 100n) withdraw = (c.collateral * 95n) / 100n;
  if (withdraw <= 0n)
    throw new Skip(
      vRoom <= 0
        ? "health is too close to 1.0 for Blend to release any collateral — repay from your wallet to recover"
        : "nothing to unwind",
    );
  let q: AggQuote | null = null;
  let out = 0n;
  let ok = false;
  for (let i = 0; i < 8 && withdraw > 0n; i++) {
    q = await (deps?.quote ?? quote)(withdraw, path);
    out = q.out;
    if (out > 0n && val(d, (out * 99n) / 100n) >= val(c, withdraw) * floorOf(a)) {
      ok = true;
      break;
    }
    withdraw /= 2n;
  }
  if (!ok) throw new Skip("the swap price is too far from the oracle for a safe round right now");
  const repay = (out * 990n) / 1000n;
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const i128 = (v: bigint) => sdk.nativeToScVal(v, { type: "i128" });
  const ruleId = rule(a, "unwind");
  const op = new sdk.Contract(cfg.strategy!).call(
    "unwind",
    ad(a.account),
    sdk.nativeToScVal(ruleId, { type: "u32" }),
    ad(a.collateral),
    i128(withdraw),
    ad(a.debt),
    i128(repay),
    q!.routes,
    i128((out * 995n) / 1000n),
    sdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 600), { type: "u64" }),
  );
  return {
    op,
    ruleIds: () => ruleId,
    withdrawn: withdraw,
    repaid: repay,
    label: `Unwind round: repaid ${fmt(repay, d)} with ${fmt(withdraw, c)} collateral (via ${q!.via})`,
  };
}

/** Borrow debt, buy collateral, supply it, so health lands on `target`. */
async function sizeBoost(a: Automation, p: Position, target: number): Promise<Built> {
  const { c, d } = legs(a, p);
  const path = [a.debt, a.collateral];
  const denom = target / d.lf - (1 - SIZING_LOSS) * c.cf;
  const Vd = denom > 0 ? (Number(p.collEff) - target * Number(p.debtEff)) / denom : 0;
  let borrow = BigInt(Math.floor((Math.max(0, Vd) / Number(d.price)) * Number(d.scalar)));
  if (borrow <= 0n) throw new Skip("already at or below the boost target");
  let q: AggQuote | null = null;
  let out = 0n;
  let ok = false;
  for (let i = 0; i < 8 && borrow > 0n; i++) {
    q = await quote(borrow, path);
    out = q.out;
    if (out > 0n && val(c, (out * 99n) / 100n) >= val(d, borrow) * floorOf(a)) {
      ok = true;
      break;
    }
    if (isOneShot(a)) throw new Skip("swap liquidity is too thin to boost to your target within your slippage — waiting");
    borrow /= 2n;
  }
  if (!ok) throw new Skip("the swap price is too far from the oracle for a safe boost right now");
  const supply = (out * 990n) / 1000n;
  return {
    ...(await strategyCall("boost", a, [
      ["a", a.debt],
      ["i", borrow],
      ["a", a.collateral],
      ["i", supply],
      ["r", q!.routes],
      ["i", (out * 995n) / 1000n],
    ])),
    ruleIds: ruleIdsFor(a, "boost"),
    withdrawn: borrow,
    repaid: supply,
    label: `Borrowed ${fmt(borrow, d)} and added ${fmt(supply, c)} collateral (via ${q!.via})`,
  };
}

/** Close the whole position: to the collateral asset or to the debt asset. */
async function sizeClose(a: Automation, p: Position): Promise<Built> {
  const { c, d } = legs(a, p);
  if (p.legs.filter((l) => l.collateral > 0n).length > 1 || p.legs.filter((l) => l.debt > 0n).length > 1)
    throw new Skip("close works on one collateral and one debt asset");
  const path = [a.collateral, a.debt];
  const toDebt = a.config.closeTo === "debt";
  let withdraw: bigint;
  let rest: bigint;
  if (toDebt) {
    withdraw = c.collateral - dust(c);
    rest = 0n;
  } else {
    withdraw = await quoteIn((d.debt * 1015n) / 1000n, path);
    rest = c.collateral - withdraw - dust(c);
    if (rest < 0n) throw new Skip("collateral can't cover the debt");
  }
  const q = await quote(withdraw, path);
  const out = q.out;
  const repay = (out * 999n) / 1000n;
  if (repay <= d.debt) throw new Skip("the swap would not cover the whole debt");
  if (val(d, repay) < val(c, withdraw) * floorOf(a)) throw new Skip("swap liquidity is too thin to close within your slippage");
  return {
    ...(await strategyCall("close", a, [
      ["a", a.collateral],
      ["i", withdraw],
      ["i", rest],
      ["a", a.debt],
      ["i", repay],
      ["r", q.routes],
      ["i", repay],
    ])),
    ruleIds: ruleIdsFor(a, "close"),
    withdrawn: withdraw + rest,
    repaid: repay,
    label: toDebt
      ? `Closed: sold ${fmt(withdraw, c)} — debt repaid, rest kept in ${short(a.debt)}`
      : `Closed: repaid ${fmt(d.debt, d)}, ${fmt(rest, c)} collateral back to your account`,
  };
}

/** Move collateral `from` -> `to` (config.amount base units, or all). */
export async function sizeSwitch(a: Automation, p: Position, deps?: KeeperDeps): Promise<Built> {
  const from = String(a.config.from ?? a.collateral);
  const to = String(a.config.to ?? "");
  const f = p.legs.find((l) => l.asset === from);
  if (!f || f.collateral <= 0n) throw new Skip("no collateral left to switch");
  const ruleMax = a.config.amount === "all" ? await (deps?.ruleMaxAmount ?? ruleMaxAmount)(a.account, rule(a, "switch")) : null;
  const amount = effectiveSwitchAmount(f.collateral, dust(f), a.config.amount, ruleMax);
  if (amount <= 0n) throw new Skip("amount to switch is 0");
  const path = [from, to];
  const q = await (deps?.quote ?? quote)(amount, path);
  const out = q.out;
  const supply = (out * 990n) / 1000n;
  const [toPx, toRes] = await Promise.all([(deps?.oraclePrice ?? oraclePrice)(p.oracle, to), (deps?.reserveFactors ?? reserveFactors)(a.pool, to)]);
  const supplyVal = (Number(supply) / 10 ** toRes.decimals) * Number(toPx);
  if (supplyVal < val(f, amount) * floorOf(a)) throw new Skip("swap liquidity is too thin to switch within your slippage");
  return {
    ...(await strategyCall(
      "switch",
      a,
      [
        ["a", from],
        ["i", amount],
        ["a", to],
        ["i", supply],
        ["r", q.routes],
        ["i", (out * 995n) / 1000n],
      ],
      true,
      deps?.latestLedger,
    )),
    ruleIds: ruleIdsFor(a, "switch"),
    withdrawn: amount,
    repaid: supply,
    label: `Switched ${fmt(amount, f)} collateral into ${short(to)}`,
  };
}

/** Switch Blend debt `from` (old debt repaid) -> `to` (new debt borrowed). */
export async function sizeDebtSwitch(a: Automation, p: Position, deps?: KeeperDeps): Promise<Built> {
  const from = String(a.config.from ?? a.debt);
  const to = String(a.config.to ?? "");
  const f = p.legs.find((l) => l.asset === from);
  if (!f || f.debt <= 0n) throw new Skip("no debt left to switch");
  const ruleMax = a.config.amount === "all" ? await (deps?.ruleMaxAmount ?? ruleMaxAmount)(a.account, rule(a, "debt_switch")) : null;
  const targetRepay = effectiveSwitchAmount(f.debt, 0n, a.config.amount, ruleMax);
  if (targetRepay <= 0n) throw new Skip("amount to switch is 0");
  // On a full switch (`targetRepay === f.debt`), add flash_dust margin so Blend clears the last d-token.
  const repay = targetRepay >= f.debt ? f.debt + dust(f) : targetRepay;
  const path = [to, from];
  let borrow = await (deps?.quoteIn ?? quoteIn)((repay * 1015n) / 1000n, path);
  if (borrow <= 0n) throw new Skip("cannot quote new debt borrow amount");
  let q = await (deps?.quote ?? quote)(borrow, path);
  if (q.out < repay && q.out > 0n) {
    borrow = (borrow * repay * 1010n) / (q.out * 1000n);
    q = await (deps?.quote ?? quote)(borrow, path);
  }
  if (q.out < repay) throw new Skip("swap liquidity is too thin to cover the debt repay");
  const [toPx, toRes] = await Promise.all([
    (deps?.oraclePrice ?? oraclePrice)(p.oracle, to),
    (deps?.reserveFactors ?? reserveFactors)(a.pool, to),
  ]);
  const borrowVal = (Number(borrow) / 10 ** toRes.decimals) * Number(toPx);
  if (val(f, targetRepay) < borrowVal * floorOf(a)) throw new Skip("swap liquidity is too thin to switch debt within your slippage");
  return {
    ...(await strategyCall(
      "debt_switch",
      a,
      [
        ["a", to],
        ["i", borrow],
        ["a", from],
        ["i", repay],
        ["r", q.routes],
        ["i", repay],
      ],
      true,
      deps?.latestLedger,
    )),
    ruleIds: ruleIdsFor(a, "debt_switch"),
    withdrawn: borrow,
    repaid: repay,
    label: `Switched ${fmt(targetRepay, f)} debt into ${short(to)}`,
  };
}

async function readUsage(account: string, ruleId: number, deps?: KeeperDeps): Promise<[bigint, boolean]> {
  if (deps?.usage) return deps.usage(account, ruleId);
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const [usedRaw, spent] = (await sorobanView(cfg.guard!, "usage", [
    sdk.Address.fromString(account).toScVal(),
    sdk.nativeToScVal(ruleId, { type: "u32" }),
  ])) as [bigint, boolean];
  return [BigInt(usedRaw ?? 0), Boolean(spent)];
}

async function readCrossPrice(pool: string, base: string, quoteAsset: string, deps?: KeeperDeps): Promise<number> {
  return deps?.crossPrice ? deps.crossPrice(pool, base, quoteAsset) : crossPrice(pool, base, quoteAsset);
}

async function readTokenBalance(token: string, account: string, deps?: KeeperDeps): Promise<bigint> {
  if (deps?.tokenBalance) return deps.tokenBalance(token, account);
  const sdk = await import("@stellar/stellar-sdk");
  const bal = await sorobanView(token, "balance", [sdk.Address.fromString(account).toScVal()]);
  return BigInt(bal as bigint | number | string);
}

async function trySizeSwapLeg(
  a: Automation,
  id: number,
  sell: string,
  buy: string,
  left: bigint,
  rate: bigint,
  makeLabel: (amount: bigint, minOut: bigint, q: AggQuote) => string,
  makeDoneNote?: (amount: bigint, minOut: bigint, q: AggQuote) => string,
  deps?: KeeperDeps,
): Promise<Built | null> {
  for (const part of [1n, 2n, 4n, 8n]) {
    const amount = left / part;
    if (amount <= 0n) break;
    const minOut = (amount * rate + RATE_SCALE - 1n) / RATE_SCALE;
    const q = await (deps?.quote ?? quote)(amount, [sell, buy]);
    if (q.out < (minOut * 1002n) / 1000n) continue;
    const built = await swapOp(a, id, sell, buy, amount, q, makeLabel(amount, minOut, q));
    return amount >= left && makeDoneNote ? { ...built, doneNote: makeDoneNote(amount, minOut, q) } : built;
  }
  return null;
}

/** Hands-off limit order: sell what's left of the budget once the pool pays the limit. */
async function sizeLimit(a: Automation, deps?: KeeperDeps): Promise<Built | null> {
  const sell = String(a.config.sell ?? "");
  const buy = String(a.config.buy ?? "");
  const id = rule(a, "swap");
  const [usedRaw, spent] = await readUsage(a.account, id, deps);
  const expires = Number(a.config.expiresAt ?? 0);
  if (expires > 0 && Date.now() > expires) {
    await done(a, usedRaw > 0n ? "Expired after a partial fill." : "Expired without filling.");
    return null;
  }
  const budget = BigInt(String(a.config.maxAmount ?? "0"));
  const left = budget - usedRaw;
  if (spent || left <= 0n) {
    await done(a, "Filled.");
    return null;
  }
  const dir = a.config.direction === "over" || a.config.direction === "under" ? a.config.direction : null;
  const level = num(a.config.price ?? 0);
  if (dir && level > 0) {
    const base = String(a.config.priceBase ?? sell);
    const quoteAsset = String(a.config.priceQuote ?? buy);
    const oraclePx = await readCrossPrice(a.pool, base, quoteAsset, deps);
    if (!priceTriggered(dir, level, oraclePx)) {
      await note(a, `Watching — price ${oraclePx.toPrecision(6)}`);
      return null;
    }
  }
  const rate = BigInt(String(a.config.minRate ?? "0"));
  const built = await trySizeSwapLeg(
    a,
    id,
    sell,
    buy,
    left,
    rate,
    (amount, minOut, q) => limitLabel(a, amount, minOut, q.via),
    (amount, minOut, q) => `Filled — ${limitLabel(a, amount, minOut, q.via)}`,
    deps,
  );
  if (built) return built;
  if (dir && level > 0) await note(a, "Triggered, waiting for swap rate to clear your limit.");
  return null; // price not there yet
}

/** OCO sell limit: take_profit (above) + stop_loss (below) sharing one sell budget; filling one cancels the other. */
export async function sizeLimitOco(a: Automation, deps?: KeeperDeps): Promise<Built | null> {
  const sell = String(a.config.sell ?? "");
  const buy = String(a.config.buy ?? "");
  const tpId = rule(a, "take_profit");
  const slId = rule(a, "stop_loss");
  const [[tpUsed, tpSpent], [slUsed, slSpent]] = await Promise.all([
    readUsage(a.account, tpId, deps),
    readUsage(a.account, slId, deps),
  ]);
  const totalUsed = tpUsed + slUsed;
  const expires = Number(a.config.expiresAt ?? 0);
  if (expires > 0 && Date.now() > expires) {
    await done(a, totalUsed > 0n ? "OCO expired after a partial fill." : "OCO expired without filling.");
    return null;
  }
  const budget = BigInt(String(a.config.maxAmount ?? "0"));
  const totalLeft = budget > totalUsed ? budget - totalUsed : 0n;
  if (tpSpent || (tpUsed > 0n && totalLeft <= 0n)) {
    await done(a, "OCO filled via Take Profit — Stop Loss cancelled.");
    return null;
  }
  if (slSpent || (slUsed > 0n && totalLeft <= 0n)) {
    await done(a, "OCO filled via Stop Loss — Take Profit cancelled.");
    return null;
  }
  if (totalLeft <= 0n) {
    await done(a, "OCO filled.");
    return null;
  }
  // Mutual exclusion: once a leg begins filling, lock to that leg so the sibling can never fire.
  const locked = tpUsed > 0n ? "take_profit" : slUsed > 0n ? "stop_loss" : null;
  const base = String(a.config.priceBase ?? sell);
  const quoteAsset = String(a.config.priceQuote ?? buy);
  const tpPrice = num(a.config.tpPrice ?? 0);
  const slPrice = num(a.config.slPrice ?? 0);
  const oraclePx = await readCrossPrice(a.pool, base, quoteAsset, deps);
  const tpHit = (locked === "take_profit" || locked === null) && priceTriggered("over", tpPrice, oraclePx);
  const slHit = (locked === "stop_loss" || locked === null) && priceTriggered("under", slPrice, oraclePx);

  if (tpHit) {
    const tpRate = BigInt(String(a.config.tpMinRate ?? "0"));
    const built = await trySizeSwapLeg(
      a,
      tpId,
      sell,
      buy,
      totalLeft,
      tpRate,
      (amt, minOut, q) =>
        `OCO Take Profit: sold ${human(amt, a.config.sellDecimals)} ${a.config.sellCode ?? ""} for ≥ ${human(minOut, a.config.buyDecimals)} ${a.config.buyCode ?? ""} (via ${q.via})`,
      (amt, _minOut, q) =>
        `OCO filled via Take Profit (${human(amt, a.config.sellDecimals)} ${a.config.sellCode ?? ""} via ${q.via}) — Stop Loss cancelled.`,
      deps,
    );
    if (built) return built;
    await note(a, "Take Profit triggered, waiting for swap rate to clear your limit.");
    return null;
  }
  if (slHit) {
    const slRate = BigInt(String(a.config.slMinRate ?? "0"));
    const built = await trySizeSwapLeg(
      a,
      slId,
      sell,
      buy,
      totalLeft,
      slRate,
      (amt, minOut, q) =>
        `OCO Stop Loss: sold ${human(amt, a.config.sellDecimals)} ${a.config.sellCode ?? ""} for ≥ ${human(minOut, a.config.buyDecimals)} ${a.config.buyCode ?? ""} (via ${q.via})`,
      (amt, _minOut, q) =>
        `OCO filled via Stop Loss (${human(amt, a.config.sellDecimals)} ${a.config.sellCode ?? ""} via ${q.via}) — Take Profit cancelled.`,
      deps,
    );
    if (built) return built;
    await note(a, "Stop Loss triggered, waiting for swap route.");
    return null;
  }
  await note(
    a,
    locked === "take_profit"
      ? `OCO finishing Take Profit — watching ${oraclePx.toPrecision(6)} (TP > ${tpPrice})`
      : locked === "stop_loss"
        ? `OCO finishing Stop Loss — watching ${oraclePx.toPrecision(6)} (SL < ${slPrice})`
        : `OCO watching — price ${oraclePx.toPrecision(6)} (SL ${slPrice} · TP ${tpPrice})`,
  );
  return null;
}

/** Limit Buy -> OCO bracket: Phase 1 buys `base` with `quote` below `entryPrice`, Phase 2 runs OCO exits. */
export async function sizeLimitBuyOco(a: Automation, deps?: KeeperDeps): Promise<Built | null> {
  const entryId = rule(a, "entry");
  const tpId = rule(a, "take_profit");
  const slId = rule(a, "stop_loss");
  const [[entryUsed, entrySpent], [tpUsed, tpSpent], [slUsed, slSpent]] = await Promise.all([
    readUsage(a.account, entryId, deps),
    readUsage(a.account, tpId, deps),
    readUsage(a.account, slId, deps),
  ]);
  const exitUsed = tpUsed + slUsed;
  const exitStarted = tpUsed > 0n || tpSpent || slUsed > 0n || slSpent;
  const expires = Number(a.config.expiresAt ?? 0);
  if (expires > 0 && Date.now() > expires) {
    await done(
      a,
      exitStarted || entryUsed > 0n
        ? "Bracket expired after partial execution."
        : "Bracket expired without entering.",
    );
    return null;
  }
  const quoteAsset = String(a.config.quote ?? "");
  const baseAsset = String(a.config.base ?? "");
  const quoteCode = String(a.config.quoteCode ?? "");
  const baseCode = String(a.config.baseCode ?? "");
  const quoteDec = a.config.quoteDecimals;
  const baseDec = a.config.baseDecimals;
  const entryBudget = BigInt(String(a.config.entryAmount ?? "0"));
  const exitCap = BigInt(String(a.config.exitMaxAmount ?? "0"));
  const entryPrice = num(a.config.entryPrice ?? 0);
  const tpPrice = num(a.config.tpPrice ?? 0);
  const slPrice = num(a.config.slPrice ?? 0);
  const entryRate = BigInt(String(a.config.entryMinRate ?? "0"));
  const tpRate = BigInt(String(a.config.tpMinRate ?? "0"));
  const slRate = BigInt(String(a.config.slMinRate ?? "0"));

  const entryLeft = entrySpent ? 0n : entryBudget > entryUsed ? entryBudget - entryUsed : 0n;
  const oraclePx = await readCrossPrice(a.pool, baseAsset, quoteAsset, deps);

  const acquiredBase = async (): Promise<bigint> => {
    const { rows } = await getPool().query<{ repaid: string | null }>(
      "SELECT repaid FROM automation_runs WHERE automation_id = $1 AND status = 'executed' AND note LIKE 'Bracket entry:%'",
      [a.id],
    );
    let bought = 0n;
    for (const r of rows) {
      if (r.repaid && /^\d+$/.test(String(r.repaid))) bought += BigInt(String(r.repaid));
    }
    if (bought <= 0n && entryUsed > 0n) bought = (entryUsed * entryRate) / RATE_SCALE;
    return exitCap > 0n && bought > exitCap ? exitCap : bought;
  };

  const runExit = async (leg: "take_profit" | "stop_loss", left: bigint): Promise<Built | null> => {
    const held = await readTokenBalance(baseAsset, a.account, deps);
    const sellAmt = left < held ? left : held;
    if (sellAmt <= 0n) {
      await done(a, "Bracket exit skipped — no acquired balance left.");
      return null;
    }
    const id = leg === "take_profit" ? tpId : slId;
    const rate = leg === "take_profit" ? tpRate : slRate;
    const legTitle = leg === "take_profit" ? "Take Profit" : "Stop Loss";
    const otherTitle = leg === "take_profit" ? "Stop Loss" : "Take Profit";
    const built = await trySizeSwapLeg(
      a,
      id,
      baseAsset,
      quoteAsset,
      sellAmt,
      rate,
      (amt, minOut, q) =>
        `Bracket ${legTitle}: sold ${human(amt, baseDec)} ${baseCode} for ≥ ${human(minOut, quoteDec)} ${quoteCode} (via ${q.via})`,
      (amt, _minOut, q) =>
        `Bracket closed via ${legTitle} (${human(amt, baseDec)} ${baseCode} via ${q.via}) — ${otherTitle} cancelled.`,
      deps,
    );
    if (!built) {
      await note(a, `${legTitle} triggered, waiting for swap route.`);
      return null;
    }
    return built;
  };

  // Phase 2: entry completed (or exit already began) -> manage linked OCO exit legs.
  if (exitStarted || entryLeft === 0n) {
    const totalAcquired = await acquiredBase();
    const exitLeft = totalAcquired > exitUsed ? totalAcquired - exitUsed : 0n;
    if (tpSpent || (tpUsed > 0n && exitLeft <= 0n)) {
      await done(a, "Bracket closed via Take Profit — Stop Loss cancelled.");
      return null;
    }
    if (slSpent || (slUsed > 0n && exitLeft <= 0n)) {
      await done(a, "Bracket closed via Stop Loss — Take Profit cancelled.");
      return null;
    }
    if (exitLeft <= 0n) {
      await done(a, "Bracket closed.");
      return null;
    }
    const locked = tpUsed > 0n ? "take_profit" : slUsed > 0n ? "stop_loss" : null;
    const tpHit = (locked === "take_profit" || locked === null) && priceTriggered("over", tpPrice, oraclePx);
    const slHit = (locked === "stop_loss" || locked === null) && priceTriggered("under", slPrice, oraclePx);
    if (tpHit) return runExit("take_profit", exitLeft);
    if (slHit) return runExit("stop_loss", exitLeft);
    await note(
      a,
      locked === "take_profit"
        ? `Finishing bracket Take Profit — watching ${oraclePx.toPrecision(6)} (TP > ${tpPrice})`
        : locked === "stop_loss"
          ? `Finishing bracket Stop Loss — watching ${oraclePx.toPrecision(6)} (SL < ${slPrice})`
          : `Entry filled — OCO watching ${oraclePx.toPrecision(6)} (SL ${slPrice} · TP ${tpPrice})`,
    );
    return null;
  }

  // Phase 1: entry still open. If a partial fill happened and TP/SL already hit, exit that partial position.
  if (entryUsed > 0n && (priceTriggered("over", tpPrice, oraclePx) || priceTriggered("under", slPrice, oraclePx))) {
    const totalAcquired = await acquiredBase();
    const exitLeft = totalAcquired > exitUsed ? totalAcquired - exitUsed : 0n;
    if (exitLeft > 0n) return runExit(priceTriggered("over", tpPrice, oraclePx) ? "take_profit" : "stop_loss", exitLeft);
  }

  // Safety guard: never initiate entry at or below the Stop Loss level.
  if (entryUsed === 0n && oraclePx <= slPrice) {
    await note(a, `Watching entry — price ${oraclePx.toPrecision(6)} is already at or below Stop Loss (${slPrice}), skipping buy`);
    return null;
  }

  if (!priceTriggered("under", entryPrice, oraclePx)) {
    await note(a, `Watching entry — price ${oraclePx.toPrecision(6)} (buy below ${entryPrice})`);
    return null;
  }

  const built = await trySizeSwapLeg(
    a,
    entryId,
    quoteAsset,
    baseAsset,
    entryLeft,
    entryRate,
    (amt, minOut, q) =>
      `Bracket entry: bought ≥ ${human(minOut, baseDec)} ${baseCode} with ${human(amt, quoteDec)} ${quoteCode} (via ${q.via})`,
    undefined,
    deps,
  );
  if (built) return built;
  await note(a, "Entry triggered, waiting for swap rate to clear your limit.");
  return null;
}

/** Trailing Stop Loss: tracks live Blend oracle high-watermark in `automations.state` and triggers when price drops by `trailingBps` from peak. */
export async function sizeTrailingStop(a: Automation, deps?: KeeperDeps): Promise<Built | null> {
  const sell = String(a.config.sell ?? "");
  const buy = String(a.config.buy ?? "");
  const id = rule(a, "swap");
  const [usedRaw, spent] = await readUsage(a.account, id, deps);
  const expires = Number(a.config.expiresAt ?? 0);
  if (expires > 0 && Date.now() > expires) {
    await done(a, usedRaw > 0n ? "Trailing stop expired after a partial fill." : "Trailing stop expired without triggering.");
    return null;
  }
  const budget = BigInt(String(a.config.maxAmount ?? "0"));
  const left = budget > usedRaw ? budget - usedRaw : 0n;
  if (spent || left <= 0n) {
    await done(a, "Trailing stop filled.");
    return null;
  }
  const oraclePx = await readCrossPrice(a.pool, sell, buy, deps);
  if (!(oraclePx > 0) || !Number.isFinite(oraclePx)) return null;

  const trailingBps = Math.round(num(a.config.trailingBps ?? 500));
  const trailPctText = `${(trailingBps / 100).toFixed(trailingBps % 100 === 0 ? 0 : trailingBps % 10 === 0 ? 1 : 2)}%`;
  const activationPrice = num(a.config.activationPrice ?? 0);
  const st = asJson<Record<string, unknown>>(a.state, {});
  const activated = Boolean(st.activated);
  const highWatermark = Number(st.highWatermark) > 0 ? Number(st.highWatermark) : null;
  const storedTrigger = Number(st.triggerPrice) > 0 ? Number(st.triggerPrice) : null;
  const calcTrigger = (peak: number) => Math.round(peak * (1 - trailingBps / 10_000) * 1e7) / 1e7;
  const fmtP = (v: number) => (v >= 100 ? v.toFixed(2) : v.toPrecision(6));

  if (usedRaw === 0n) {
    if (!activated && activationPrice > 0) {
      if (Math.round(oraclePx * 1e7) < Math.round(activationPrice * 1e7)) {
        await saveState(
          a,
          { ...st, activated: false, lastPrice: oraclePx, updatedAt: Date.now() },
          `Waiting to activate — price ${fmtP(oraclePx)} (activates ≥ ${fmtP(activationPrice)}, ${trailPctText} trail)`,
        );
        return null;
      }
      const peak = oraclePx;
      const trig = calcTrigger(peak);
      await saveState(
        a,
        {
          activated: true,
          activatedAt: Date.now(),
          highWatermark: peak,
          triggerPrice: trig,
          lastPrice: oraclePx,
          triggered: false,
          updatedAt: Date.now(),
        },
        `Trailing SL activated — peak ${fmtP(peak)} · trigger ${fmtP(trig)} (-${trailPctText})`,
      );
      return null;
    }

    if (highWatermark == null) {
      const peak = oraclePx;
      const trig = calcTrigger(peak);
      await saveState(
        a,
        {
          activated: true,
          activatedAt: Date.now(),
          highWatermark: peak,
          triggerPrice: trig,
          lastPrice: oraclePx,
          triggered: false,
          updatedAt: Date.now(),
        },
        `Trailing SL watching — peak ${fmtP(peak)} · trigger ${fmtP(trig)} (-${trailPctText})`,
      );
      return null;
    }

    if (oraclePx > highWatermark) {
      const peak = oraclePx;
      const trig = calcTrigger(peak);
      await saveState(
        a,
        {
          ...st,
          activated: true,
          highWatermark: peak,
          triggerPrice: trig,
          lastPrice: oraclePx,
          triggered: false,
          updatedAt: Date.now(),
        },
        `Trailing SL ratcheted ↑ — peak ${fmtP(peak)} · trigger ${fmtP(trig)} (-${trailPctText})`,
      );
      return null;
    }

    const trig = storedTrigger ?? calcTrigger(highWatermark);
    const hit = Math.round(oraclePx * 1e7) <= Math.round(trig * 1e7);
    if (!hit) {
      await saveState(
        a,
        { ...st, activated: true, highWatermark, triggerPrice: trig, lastPrice: oraclePx, triggered: false, updatedAt: Date.now() },
        `Trailing SL watching — price ${fmtP(oraclePx)} · peak ${fmtP(highWatermark)} · trigger ${fmtP(trig)} (-${trailPctText})`,
      );
      return null;
    }

    await saveState(a, {
      ...st,
      activated: true,
      highWatermark,
      triggerPrice: trig,
      lastPrice: oraclePx,
      triggered: true,
      triggeredAt: st.triggeredAt ?? Date.now(),
      updatedAt: Date.now(),
    });
  }

  const peak = highWatermark ?? oraclePx;
  const trig = storedTrigger ?? calcTrigger(peak);
  const held = await readTokenBalance(sell, a.account, deps);
  const sellAmt = left < held ? left : held;
  if (sellAmt <= 0n) {
    await note(a, `Trailing SL triggered at ${fmtP(oraclePx)}, but smart account holds 0 ${a.config.sellCode ?? ""}.`);
    return null;
  }

  const slipBps = num(a.config.maxSlippageBps ?? 300);
  const keepBps = Math.max(1, 10_000 - slipBps - FEES.automationBps + 20);
  const floorPx = oraclePx * (keepBps / 10_000);
  const sellDec = num(a.config.sellDecimals ?? 7);
  const buyDec = num(a.config.buyDecimals ?? 7);
  const oracleFloorRate =
    (BigInt(Math.round(floorPx * 1e9)) * RATE_SCALE * 10n ** BigInt(buyDec)) / 10n ** BigInt(9 + sellDec);
  const configMinRate = BigInt(String(a.config.minRate ?? "1"));
  const effectiveRate = oracleFloorRate > configMinRate ? oracleFloorRate : configMinRate > 1n ? configMinRate : 1n;

  const built = await trySizeSwapLeg(
    a,
    id,
    sell,
    buy,
    sellAmt,
    effectiveRate,
    (amt, minOut, q) =>
      `Trailing SL (${trailPctText} off ${fmtP(peak)} peak): sold ${human(amt, sellDec)} ${a.config.sellCode ?? ""} for ≥ ${human(minOut, buyDec)} ${a.config.buyCode ?? ""} (via ${q.via})`,
    sellAmt >= left
      ? (_amt, _minOut, q) => `Trailing SL filled at ${fmtP(oraclePx)} (${trailPctText} off ${fmtP(peak)} peak, via ${q.via}).`
      : undefined,
    deps,
  );
  if (built) return built;
  await note(
    a,
    `Trailing SL triggered at ${fmtP(oraclePx)} (trigger ${fmtP(trig)}), waiting for swap liquidity within ${(slipBps / 100).toFixed(1)}% of oracle.`,
  );
  return null;
}

/** DCA: sell one slice now (per-run `fill`, capped at the remaining budget); the guard's oracle
 *  floor protects it, so no price trigger is needed. */
async function sizeDca(a: Automation): Promise<Built | null> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const sell = String(a.config.sell ?? "");
  const buy = String(a.config.buy ?? "");
  const id = rule(a, "swap");
  const [usedRaw, spent] = (await sorobanView(cfg.guard!, "usage", [
    sdk.Address.fromString(a.account).toScVal(),
    sdk.nativeToScVal(id, { type: "u32" }),
  ])) as [bigint, boolean];
  const expires = Number(a.config.expiresAt ?? 0);
  if (expires > 0 && Date.now() > expires) {
    await done(a, "DCA finished (schedule ended).");
    return null;
  }
  const budget = BigInt(String(a.config.maxAmount ?? "0"));
  const left = budget - BigInt(usedRaw);
  if (spent || left <= 0n) {
    await done(a, "DCA finished (budget spent).");
    return null;
  }
  const fill = BigInt(String(a.config.fill ?? a.config.maxFill ?? "0"));
  const amount = left < fill || fill <= 0n ? left : fill;
  if (amount <= 0n) return null;
  const minPrice = num(a.config.minPrice ?? 0);
  const maxPrice = num(a.config.maxPrice ?? 0);
  if (minPrice > 0 || maxPrice > 0) {
    const pxBase = String(a.config.priceBase ?? buy);
    const pxQuote = String(a.config.priceQuote ?? sell);
    const oraclePx = await readCrossPrice(a.pool, pxBase, pxQuote);
    if ((minPrice > 0 && oraclePx < minPrice) || (maxPrice > 0 && oraclePx > maxPrice)) {
      await note(a, `DCA paused — price ${oraclePx.toPrecision(6)} outside your range`);
      return null;
    }
  }
  const q = await quote(amount, [sell, buy], await dcaFeeBps());
  if (q.out <= 0n) throw new Skip("the route returned nothing for this slice");
  return swapOp(a, id, sell, buy, amount, q, dcaLabel(a, amount, q));
}

async function swapOp(a: Automation, id: number, sell: string, buy: string, amount: bigint, q: AggQuote, label: string): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const op = new sdk.Contract(cfg.strategy!).call(
    "swap",
    sdk.Address.fromString(a.account).toScVal(),
    sdk.nativeToScVal(id, { type: "u32" }),
    sdk.Address.fromString(sell).toScVal(),
    sdk.Address.fromString(buy).toScVal(),
    sdk.nativeToScVal(amount, { type: "i128" }),
    q.routes,
    sdk.nativeToScVal(deadline, { type: "u64" }),
  );
  return { op, ruleIds: () => id, withdrawn: amount, repaid: q.out, label };
}
const human = (v: bigint, d: unknown) => (Number(v) / 10 ** num(d ?? 7)).toLocaleString("en-US", { maximumFractionDigits: 6 });
const limitLabel = (a: Automation, amount: bigint, minOut: bigint, via: string) =>
  `Limit order: sold ${human(amount, a.config.sellDecimals)} ${a.config.sellCode ?? ""} for ≥ ${human(minOut, a.config.buyDecimals)} ${a.config.buyCode ?? ""} (via ${via})`;
const dcaLabel = (a: Automation, amount: bigint, q: AggQuote) =>
  `DCA run: swapped ${human(amount, a.config.sellDecimals)} ${a.config.sellCode ?? ""} into ~${human(q.out, a.config.buyDecimals)} ${a.config.buyCode ?? ""} (via ${q.via})`;

// ---------- XOXNO ----------

const xFee = (amount: bigint) => (amount * BigInt(FEES.automationBps)) / 10_000n;
const usd = (l: Leg, amount: bigint) => (Number(amount) / Number(l.scalar)) * (Number(l.price) / 1e18);
const xSlip = (a: Automation) => num(a.config.maxSlippageBps ?? 150);

/** strategy.<fn>(account, rule_id, ...args). */
async function xCall(fn: string, a: Automation, ruleId: number, args: ScVal[]) {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  return new sdk.Contract(cfg.strategy!).call(fn, ad(a.account), sdk.nativeToScVal(ruleId, { type: "u32" }), ...args);
}

function xLegs(a: Automation, p: XoxnoPosition) {
  const c = p.legs.find((l) => l.asset === a.collateral);
  const d = p.legs.find((l) => l.asset === a.debt);
  if (!c || !d) throw new Skip("position no longer holds this collateral/debt pair");
  return { c, d };
}

async function sizeXRepay(a: Automation, p: XoxnoPosition, target: number | "full", close = false): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const { c, d } = xLegs(a, p);
  const slip = xSlip(a);
  const role = close ? "close" : "repay";
  let amount: bigint;
  if (close && a.config.closeTo === "debt") {
    amount = (c.collateral * 10_000n) / (10_000n + BigInt(FEES.automationBps) + 1n);
  } else if (target === "full" || close) {
    const want = (d.debt * BigInt(10_000 + slip + 50)) / 10_000n;
    amount = (await xoxnoQuote(a.collateral, a.debt, { amountOut: want }, slip)).amountIn;
  } else {
    const collEff = Number(p.collEff) / 1e18;
    const debt = Number(p.debtEff) / 1e18;
    const denom = c.cf - target * (1 - SIZING_LOSS);
    const V = denom < 0 ? Math.max(0, (collEff - target * debt) / denom) : 0;
    amount = BigInt(Math.floor((V / (Number(c.price) / 1e18)) * Number(c.scalar)));
  }
  const cap = (c.collateral * 10_000n) / (10_000n + BigInt(FEES.automationBps) + 1n);
  if (amount > cap) {
    if (target === "full" || close) throw new Skip("collateral can't cover the whole debt");
    amount = (c.collateral * 95n) / 100n;
  }
  if (amount <= 0n) throw new Skip("nothing to repay");
  for (let i = 0; i < 8 && amount > 0n; i++) {
    const q = await xoxnoQuote(a.collateral, a.debt, { amountIn: amount }, slip);
    if (q.amountOut > 0n && usd(d, (q.amountOut * 99n) / 100n) >= usd(c, amount) * floorOf(a)) {
      if ((target === "full" || close) && a.config.closeTo !== "debt" && q.amountOutMin < d.debt)
        throw new Skip("the swap would not cover the whole debt");
      const op = await xCall("x_repay", a, rule(a, role), [
        hubKey(sdk, a.collateral, c.hubId),
        sdk.nativeToScVal(amount, { type: "i128" }),
        hubKey(sdk, a.debt, d.hubId),
        sdk.xdr.ScVal.scvBytes(Buffer.from(q.routeXdr, "base64")),
        sdk.xdr.ScVal.scvBool(close),
      ]);
      return {
        op,
        ruleIds: () => rule(a, role),
        withdrawn: amount + xFee(amount),
        repaid: q.amountOut,
        label: close
          ? `Closed on XOXNO: sold ${fmt(amount, c)} — debt repaid, the rest back to your account`
          : `Repaid ~${fmt(q.amountOut, d)} on XOXNO with ${fmt(amount, c)} collateral`,
      };
    }
    if (target === "full" || close || isOneShot(a)) throw new Skip("swap liquidity is too thin to repay to your target within your slippage — waiting");
    amount /= 2n;
  }
  throw new Skip("the swap price is too far from XOXNO's oracle for a safe repay right now");
}

async function sizeXBoost(a: Automation, p: XoxnoPosition, target: number): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const { c, d } = xLegs(a, p);
  const collEff = Number(p.collEff) / 1e18;
  const debt = Number(p.debtEff) / 1e18;
  const denom = target - (1 - SIZING_LOSS) * c.cf;
  const Vd = denom > 0 ? (collEff - target * debt) / denom : 0;
  let borrow = BigInt(Math.floor((Math.max(0, Vd) / (Number(d.price) / 1e18)) * Number(d.scalar)));
  if (borrow <= 0n) throw new Skip("already at or below the boost target");
  for (let i = 0; i < 8 && borrow > 0n; i++) {
    const q = await quote(borrow, [a.debt, a.collateral]);
    if (q.out > 0n && usd(c, (q.out * 99n) / 100n) >= usd(d, borrow) * floorOf(a)) {
      const op = await xCall("x_boost", a, rule(a, "boost"), [
        hubKey(sdk, a.debt, d.hubId),
        sdk.nativeToScVal(borrow, { type: "i128" }),
        hubKey(sdk, a.collateral, c.hubId),
        q.routes,
        sdk.nativeToScVal((q.out * 995n) / 1000n, { type: "i128" }),
      ]);
      return {
        op,
        ruleIds: () => rule(a, "boost"),
        withdrawn: borrow,
        repaid: q.out,
        label: `Borrowed ${fmt(borrow, d)} on XOXNO and added ~${fmt(q.out, c)} collateral (via ${q.via})`,
      };
    }
    if (isOneShot(a)) throw new Skip("swap liquidity is too thin to boost to your target within your slippage — waiting");
    borrow /= 2n;
  }
  throw new Skip("the swap price is too far from XOXNO's oracle for a safe boost right now");
}

export async function sizeXSwitch(a: Automation, p: XoxnoPosition, deps?: KeeperDeps): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const from = String(a.config.from ?? a.collateral);
  const to = String(a.config.to ?? "");
  const f = p.legs.find((l) => l.asset === from);
  if (!f || f.collateral <= 0n) throw new Skip("no collateral left to switch");
  const ruleId = rule(a, "switch");
  const ruleMax = a.config.amount === "all" ? await (deps?.ruleMaxAmount ?? ruleMaxAmount)(a.account, ruleId) : null;
  const amount = effectiveSwitchAmount(f.collateral, 0n, a.config.amount, ruleMax);
  if (amount <= 0n) throw new Skip("amount to switch is 0");
  const q = await (deps?.xoxnoQuote ?? xoxnoQuote)(from, to, { amountIn: amount }, xSlip(a));
  const { price: toPx, decimals } = deps?.xoxnoPriceDecimals
    ? await deps.xoxnoPriceDecimals(to)
    : await Promise.all([xoxnoPrices([to]).then((m) => m.get(to)), sorobanView(to, "decimals", []).then(Number)]).then(([price, dec]) => {
        if (!price || price <= 0n) throw new Skip("missing XOXNO price for target collateral");
        return { price, decimals: dec };
      });
  const outUsd = (Number((q.amountOut * 99n) / 100n) / 10 ** decimals) * (Number(toPx) / 1e18);
  if (outUsd < usd(f, amount) * floorOf(a)) throw new Skip("swap liquidity is too thin to switch within your slippage");
  const quotedOut = xSwitchQuotedOut(amount, f.price, f.scalar, toPx, 10n ** BigInt(decimals), q.amountOut);
  const hub = Number(a.config.hubId ?? (f as { hubId?: number }).hubId ?? 1);
  const op = await xCall("x_switch", a, ruleId, [
    hubKey(sdk, from, hub),
    sdk.nativeToScVal(amount, { type: "i128" }),
    hubKey(sdk, to, hub),
    sdk.xdr.ScVal.scvBytes(Buffer.from(q.routeXdr, "base64")),
    sdk.nativeToScVal(quotedOut, { type: "i128" }),
  ]);
  return { op, ruleIds: () => ruleId, withdrawn: amount, repaid: q.amountOut, label: `Switched ${fmt(amount, f)} XOXNO collateral into ${short(to)}` };
}

/** Switch XOXNO debt `from` (existing_debt repaid) -> `to` (new_debt borrowed via controller `swap_debt`). */
export async function sizeXDebtSwitch(a: Automation, p: XoxnoPosition, deps?: KeeperDeps): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const from = String(a.config.from ?? a.debt);
  const to = String(a.config.to ?? "");
  const f = p.legs.find((l) => l.asset === from);
  if (!f || f.debt <= 0n) throw new Skip("no XOXNO debt left to switch");
  const ruleId = rule(a, "debt_switch");
  const ruleMax = a.config.amount === "all" ? await (deps?.ruleMaxAmount ?? ruleMaxAmount)(a.account, ruleId) : null;
  const targetRepay = effectiveSwitchAmount(f.debt, 0n, a.config.amount, ruleMax);
  if (targetRepay <= 0n) throw new Skip("amount to switch is 0");
  // XOXNO `swap_debt` takes `amount` in `new_debt` (`to`) units (borrowed & swapped `to -> from`).
  const q = await (deps?.xoxnoQuote ?? xoxnoQuote)(to, from, { amountOut: targetRepay }, xSlip(a));
  if (q.amountIn <= 0n) throw new Skip("XOXNO debt switch quote returned 0");
  const { price: toPx, decimals } = deps?.xoxnoPriceDecimals
    ? await deps.xoxnoPriceDecimals(to)
    : await Promise.all([xoxnoPrices([to]).then((m) => m.get(to)), sorobanView(to, "decimals", []).then(Number)]).then(([price, dec]) => {
        if (!price || price <= 0n) throw new Skip("missing XOXNO price for target debt asset");
        return { price, decimals: dec };
      });
  const toScalar = 10n ** BigInt(decimals);
  const borrowUsd = (Number(q.amountIn) / Number(toScalar)) * (Number(toPx) / 1e18);
  if (usd(f, targetRepay) < borrowUsd * floorOf(a)) throw new Skip("swap liquidity is too thin to switch XOXNO debt within your slippage");
  // Pick the largest collateral leg to pay Seidar's optional grandfathered service fee
  // (with 5% integer-rounding headroom so `settle_x`'s `fee_usd <= moved_usd * fee_bps / 10_000` always holds).
  const liveFee = await (deps?.strategyFeeBps ?? feeBps)();
  const signedCap = await (deps?.ruleFeeBps ?? ruleFeeBps)(a.account, ruleId);
  const effFeeBps = signedCap != null ? Math.min(liveFee, signedCap) : liveFee;
  const bestColl = [...p.legs].filter((l) => l.collateral > 0n && l.price > 0n).sort((x, y) => (usd(y, y.collateral) > usd(x, x.collateral) ? 1 : -1))[0];
  let feeCollVal: ScVal = sdk.xdr.ScVal.scvVoid();
  let feeAmount = 0n;
  if (effFeeBps > 0 && bestColl) {
    const movedWad = (toPx * q.amountIn) / toScalar;
    const maxFeeWad = (movedWad * BigInt(effFeeBps)) / 10_000n;
    const rawFee = ((maxFeeWad * bestColl.scalar) / bestColl.price) * 95n / 100n;
    if (rawFee > 0n && rawFee < bestColl.collateral) {
      feeAmount = rawFee;
      const collHub = Number((bestColl as { hubId?: number }).hubId ?? a.config.hubId ?? 1);
      feeCollVal = hubKey(sdk, bestColl.asset, collHub);
    }
  }
  const fromHub = Number((f as { hubId?: number }).hubId ?? a.config.hubId ?? 1);
  const toHub = Number(a.config.toHubId ?? a.config.hubId ?? fromHub);
  const op = await xCall("x_debt_switch", a, ruleId, [
    hubKey(sdk, from, fromHub),
    sdk.nativeToScVal(q.amountIn, { type: "i128" }),
    hubKey(sdk, to, toHub),
    sdk.xdr.ScVal.scvBytes(Buffer.from(q.routeXdr, "base64")),
    feeCollVal,
    sdk.nativeToScVal(feeAmount, { type: "i128" }),
  ]);
  return {
    op,
    ruleIds: () => ruleId,
    withdrawn: q.amountIn,
    repaid: targetRepay,
    label: `Switched ${fmt(targetRepay, f)} XOXNO debt into ${short(to)}`,
  };
}

/** Whether an oracle price crosses `targetPrice` in `direction` ("over" | "under") at 7-decimal precision. */
export function priceTriggered(direction: unknown, targetPrice: unknown, currentPrice: number): boolean {
  const level = Math.round(Number(targetPrice) * 1e7) / 1e7;
  if (!(level > 0) || !Number.isFinite(currentPrice)) return false;
  return direction === "over" ? currentPrice > level : direction === "under" ? currentPrice < level : false;
}

async function priceHit(a: Automation, base: string, quoteAsset: string): Promise<{ hit: boolean; price: number }> {
  const price = isX(a) ? await xoxnoCross(base, quoteAsset) : await crossPrice(a.pool, base, quoteAsset);
  return { hit: priceTriggered(a.config.direction, a.config.price, price), price };
}

async function note(a: Automation, text: string) {
  await getPool().query("UPDATE automations SET last_note = $2 WHERE id = $1", [a.id, text.slice(0, 300)]);
}
async function saveState(a: Automation, next: Record<string, unknown>, text?: string) {
  a.state = next;
  if (text != null) {
    await getPool().query("UPDATE automations SET state = $2, last_note = $3 WHERE id = $1", [
      a.id,
      JSON.stringify(next),
      text.slice(0, 300),
    ]);
  } else {
    await getPool().query("UPDATE automations SET state = $2 WHERE id = $1", [a.id, JSON.stringify(next)]);
  }
}
async function done(a: Automation, text: string) {
  await getPool().query("UPDATE automations SET status = 'done', last_note = $2 WHERE id = $1", [a.id, text.slice(0, 300)]);
}

/** Decide whether this automation should act now; returns the action or null (exported for dry runs). */
export async function decide(a: Automation, p: Position | null, deps?: KeeperDeps): Promise<Built | null> {
  const hf = p?.health ?? null;
  switch (a.kind) {
    case "protection":
    case "leverage": {
      if (!p) return null;
      if (isUnwind(a)) {
        const trigger = num(a.config.triggerHf);
        const target = num(a.config.targetHf);
        if (hf != null && hf < trigger) return sizeUnwind(a, p, target, deps);
        const last = await lastRun(a);
        const continuing = last?.status === "executed" && Date.now() - last.at < 60 * 60_000;
        if (continuing && (hf == null || hf >= trigger)) {
          await done(a, hf == null ? "Already debt-free." : `Safety ratio recovered to ${(hf * 100).toFixed(0)}%.`);
        }
        return null;
      }
      const x = isX(a) ? (p as XoxnoPosition) : null;
      if (hf != null && hf < num(a.config.triggerHf))
        return x ? sizeXRepay(a, x, num(a.config.targetHf)) : sizeRepay(a, p, num(a.config.targetHf));
      if (a.kind === "leverage" && a.config.boostEnabled && hf != null && hf > num(a.config.boostOver))
        return x ? sizeXBoost(a, x, num(a.config.boostTo)) : sizeBoost(a, p, num(a.config.boostTo));
      return null;
    }
    case "repay_price":
    case "boost_price":
    case "stop_loss":
    case "take_profit": {
      if (!p) return null;
      const { hit, price } = await (deps?.priceHit ?? priceHit)(a, a.collateral, a.debt);
      if (!hit) {
        await note(a, `Watching — price ${price.toPrecision(6)}`);
        return null;
      }
      if (isX(a)) {
        const x = p as XoxnoPosition;
        if (a.kind === "repay_price") return sizeXRepay(a, x, a.config.full ? "full" : num(a.config.targetHf));
        if (a.kind === "boost_price") return sizeXBoost(a, x, num(a.config.targetHf));
        return sizeXRepay(a, x, "full", true);
      }
      if (a.kind === "repay_price") {
        const target = a.config.full ? "full" : num(a.config.targetHf);
        if (isUnwind(a)) {
          if (p.debtEff <= 0n || (target !== "full" && hf != null && hf >= target)) {
            await done(a, target === "full" ? "Already debt-free." : `Safety ratio is already at ${(hf! * 100).toFixed(0)}%.`);
            return null;
          }
          return sizeUnwind(a, p, target, deps);
        }
        return sizeRepay(a, p, target);
      }
      if (a.kind === "boost_price") return sizeBoost(a, p, num(a.config.targetHf));
      return sizeClose(a, p);
    }
    case "switch": {
      if (!p) return null;
      const { hit, price } = await (deps?.priceHit ?? priceHit)(a, String(a.config.from), String(a.config.to));
      if (!hit) {
        await note(a, `Watching — price ${price.toPrecision(6)}`);
        return null;
      }
      return isX(a) ? sizeXSwitch(a, p as XoxnoPosition, deps) : sizeSwitch(a, p, deps);
    }
    case "debt_switch": {
      if (!p) return null;
      const { hit, price } = await (deps?.priceHit ?? priceHit)(a, String(a.config.from ?? a.debt), String(a.config.to));
      if (!hit) {
        await note(a, `Watching — price ${price.toPrecision(6)}`);
        return null;
      }
      return isX(a) ? sizeXDebtSwitch(a, p as XoxnoPosition, deps) : sizeDebtSwitch(a, p, deps);
    }
    case "limit":
      return sizeLimit(a, deps);
    case "limit_oco":
      return sizeLimitOco(a, deps);
    case "limit_buy_oco":
      return sizeLimitBuyOco(a, deps);
    case "limit_trailing_sl":
      return sizeTrailingStop(a, deps);
    case "dca":
      return sizeDca(a);
    case "lp_compound":
      return sizeCompound(a, quote, (t) => note(a, t));
    case "lp_exit":
      return sizeLpExit(a, (t) => note(a, t), deps?.lpExit);
  }
}

const KIND_LABEL: Record<string, string> = {
  protection: "Liquidation protection",
  leverage: "Leverage management",
  repay_price: "Repay on price",
  boost_price: "Boost on price",
  stop_loss: "Stop loss",
  take_profit: "Take profit",
  switch: "Collateral switch",
  debt_switch: "Debt switch",
  limit: "Limit order",
  limit_oco: "OCO Limit",
  limit_buy_oco: "Limit Buy → OCO",
  limit_trailing_sl: "Trailing stop loss",
  dca: "DCA",
  lp_compound: "Auto-compound",
  lp_exit: "LP exit",
};
async function tell(a: Automation, text: string) {
  if (!a.owner_wallet) return;
  try {
    await notifyKeeperOwner(a.owner_wallet, `${KIND_LABEL[a.kind] ?? a.kind}: ${text}`);
  } catch {
    /* notifications never block the keeper */
  }
}

async function lastRun(a: Automation): Promise<{ status: string; at: number } | null> {
  const { rows } = await getPool().query<{ status: string; created_at: Date | string }>(
    "SELECT status, created_at FROM automation_runs WHERE automation_id = $1 ORDER BY id DESC LIMIT 1",
    [a.id],
  );
  if (!rows[0]) return null;
  const raw = rows[0].created_at;
  const at = raw instanceof Date ? raw.getTime() : Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(raw)) ? `${String(raw).replace(" ", "T")}Z` : String(raw));
  return { status: rows[0].status, at };
}

const waitFor = (a: Automation) =>
  a.kind === "lp_compound"
    ? compoundWaitMs(a)
    : a.kind === "dca"
      ? dcaWaitMs(a)
      : LIMIT_KINDS.includes(a.kind)
        ? LIMIT_WAIT_MS
        : isUnwind(a)
          ? UNWIND_ROUND_MS
          : COOLDOWN_MS;

/** The rule a one-shot automation spends. */
const MAIN_ROLE: Partial<Record<Kind, string>> = {
  repay_price: "repay",
  boost_price: "boost",
  stop_loss: "close",
  take_profit: "close",
  switch: "switch",
  debt_switch: "debt_switch",
  lp_exit: "pool",
};
const RULE_CHECK_MS = 10 * 60_000;
const ruleChecked = new Map<number, number>();

/** Stop an automation whose rules the owner removed (the API's /automation/status only accepts
 *  "off" once they are gone, so this is what turns most of them off). Checked every 10 min. */
async function rulesGone(a: Automation): Promise<boolean> {
  if (Date.now() - (ruleChecked.get(a.id) ?? 0) < RULE_CHECK_MS) return false;
  ruleChecked.set(a.id, Date.now());
  const ids = a.rules.map((r) => r.id);
  const left = await rulesStillOn(a.account, ids);
  if (left.length === ids.length) return false;
  await getPool().query("UPDATE automations SET status = 'off', last_note = $2 WHERE id = $1", [
    a.id,
    left.length ? "Stopped: some of its keeper rules were removed from the account." : "Stopped: its keeper rules were removed from the account.",
  ]);
  return true;
}

/** A one-shot automation whose rule the guard already marks spent (e.g. the transaction landed
 *  but its result never reached us): record it as done instead of retrying forever. */
async function alreadySpent(a: Automation): Promise<boolean> {
  const role = MAIN_ROLE[a.kind];
  const r = role ? a.rules.find((x) => x.role === role) : null;
  if (!r) return false;
  const sdk = await import("@stellar/stellar-sdk");
  const [, spent] = (await sorobanView(automationConfig().guard!, "usage", [
    sdk.Address.fromString(a.account).toScVal(),
    sdk.nativeToScVal(r.id, { type: "u32" }),
  ])) as [bigint, boolean];
  if (spent) await done(a, "Finished (the rule was already used).");
  return !!spent;
}

async function runOne(a: Automation, keeperSecret: string) {
  const sdk = await import("@stellar/stellar-sdk");
  const pool = getPool();
  a = { ...a, config: asJson(a.config, {}), rules: asJson(a.rules, []), state: asJson(a.state, {}) };
  const last = await lastRun(a);
  if (last) {
    const wait = last.status !== "executed" ? RETRY_MS : waitFor(a);
    if (Date.now() - last.at < wait) return;
  }
  if (await rulesGone(a)) return;
  if (await alreadySpent(a)) return;
  // Blend flash-loan automations: a pool that stopped borrowing (on ice / frozen) would only
  // produce failed transactions, so wait it out.
  if (!SWAP_KINDS.includes(a.kind) && !LP_KINDS.includes(a.kind) && !isX(a) && !isUnwind(a) && network() === "mainnet") {
    const { blendPoolsInfo, poolStatusNote } = await import("./pools.js");
    const info = (await blendPoolsInfo().catch(() => [])).find((x) => x.address === a.pool);
    const blocked = info ? poolStatusNote(info.status) : null;
    if (blocked) {
      await note(a, `Paused: ${blocked}`);
      return;
    }
  }
  const p =
    SWAP_KINDS.includes(a.kind) || LP_KINDS.includes(a.kind)
      ? null
      : isX(a)
        ? await xoxnoPosition(Number(a.config.accountId), a.account)
        : await blendPosition(a.pool, a.account);
  await pool.query("UPDATE automations SET last_check_at = NOW(), last_health = $2 WHERE id = $1", [a.id, p?.health ?? null]);
  let built: Built | null;
  try {
    built = await decide(a, p);
  } catch (e) {
    if (e instanceof Skip) {
      await note(a, `Triggered, but ${e.message}.`);
      return;
    }
    throw e;
  }
  if (!built) return;
  log(`#${a.id} ${a.kind} ${a.account.slice(0, 6)} — acting`);
  const keeper = sdk.Keypair.fromSecret(keeperSecret);
  let hash: string | null = null;
  try {
    const { xdr } = await buildSmartAccountTx({ signer: keeper.publicKey(), account: a.account, op: built.op, ruleIds: built.ruleIds, resourceMargin: 0.15 });
    const tx = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase()) as InstanceType<typeof sdk.Transaction>;
    tx.sign(keeper);
    const r = await submitAndWait(tx.toXDR());
    hash = r.hash;
    if (!r.ok) throw new Error(r.error);
    const after =
      SWAP_KINDS.includes(a.kind) || LP_KINDS.includes(a.kind)
        ? null
        : isX(a)
          ? (await xoxnoPosition(Number(a.config.accountId), a.account)).health
          : (await blendPosition(a.pool, a.account)).health;
    await pool.query(
      `INSERT INTO automation_runs (automation_id, kind, health_before, health_after, withdrawn, repaid, tx_hash, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'executed', $8)`,
      [a.id, a.kind, p?.health ?? null, after, built.withdrawn.toString(), built.repaid.toString(), hash, built.label],
    );
    const finished =
      Boolean(built.doneNote) ||
      (ONE_SHOT.includes(a.kind) &&
        (!isUnwind(a) || after == null || (!a.config.full && after >= num(a.config.targetHf))));
    if (finished) await done(a, built.doneNote ?? built.label);
    else await note(a, built.label);
    await tell(a, `${built.label}${after != null && p?.health != null ? ` (safety ratio ${(p.health * 100).toFixed(0)}% -> ${(after * 100).toFixed(0)}%)` : ""}.`);
    log(`#${a.id} executed ${hash}`);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    await pool.query(
      `INSERT INTO automation_runs (automation_id, kind, health_before, withdrawn, repaid, tx_hash, status, note)
       VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)`,
      [a.id, a.kind, p?.health ?? null, built.withdrawn.toString(), built.repaid.toString(), hash, msg],
    );
    await note(a, `Attempt failed: ${msg}`);
    if (last?.status !== "failed") await tell(a, `attempt failed, retrying: ${msg}`);
    log(`#${a.id} failed: ${msg}`);
  }
}

export async function keeperTick(keeperSecret: string): Promise<number> {
  await ensureSchema();
  const { rows } = await getPool()
    .query<Automation>("SELECT * FROM automations WHERE status = 'active' AND network = $1 ORDER BY id", [network()])
    .catch(() => ({ rows: [] as Automation[] }));
  for (const a of rows) {
    try {
      await runOne(a, keeperSecret);
    } catch (e) {
      log(`#${a.id} check failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
    }
  }
  return rows.length;
}
