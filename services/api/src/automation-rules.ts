// Keeper rules (OZ context rules guarded by contracts/automation/guard): spec -> the exact
// GuardParams ScVal the guard installs, validated against the same bounds the contract
// enforces (so the owner gets a plain reason before signing, not a contract error after).
//
// An automation is a *plan*: its kind, the position it watches, the keeper's off-chain settings
// (config) and the rules it installs. Every rule of a plan is named with the plan's tag — a hash
// of (account, plan) — so the owner's signatures on the rules also commit to the plan. The API
// only registers a plan whose tag, targets and on-chain guard params match exactly what the owner
// signed; nobody else can attach a different config (or a different kind) to the owner's rules.

import { isTestnet } from "./net.js";
import { automationConfig, delegatedSigner, scMap } from "./smart-account-tx.js";
import { aggregator } from "./swap-route.js";
import { FEES } from "./fees.js";
import { XOXNO_CONTROLLER } from "./lending.js";

type Sdk = typeof import("@stellar/stellar-sdk");
type ScVal = import("@stellar/stellar-sdk").xdr.ScVal;

export type Action = "Repay" | "Boost" | "Close" | "Switch" | "Approve" | "Swap" | "Compound" | "LpExit" | "Unwind" | "DebtSwitch";
const ACTIONS: Action[] = ["Repay", "Boost", "Close", "Switch", "Approve", "Swap", "Compound", "LpExit", "Unwind", "DebtSwitch"];
/** SEP-40 oracle Aqua LP rules value tokens with (Reflector's Stellar feed, base USDC). Mainnet. */
export const LP_ORACLE = "CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M";
/** AQUA, the token Aqua pools pay rewards in. */
export const AQUA_TOKEN = "CAUIKL3IYGMERDRUN6YSCLWVAKIFG5Q4YJHUKM4S4NJZQIA3BAS6OJPK";

export type TriggerSpec =
  | { kind: "always" }
  | { kind: "health_below" | "health_above"; value: number }
  | { kind: "price_below" | "price_above"; base: string; quote: string; value: number };

export type RuleSpec = {
  /** The keeper's name for the rule in its automation (repay, boost, debt_approve, swap, ...). */
  role: string;
  /** CallContract target: the pool, the XOXNO controller, or a token (Approve / Swap / LP legs). */
  target: string;
  action: Action;
  trigger: TriggerSpec;
  pool: string;
  /** Switch: new collateral. Swap: token bought. Aqua LP: the oracle. Default: target. */
  asset?: string;
  /** Boost / Switch floor; Repay target (0 = only "higher than before"). */
  minHf?: number;
  /** Repay: the target is "no debt left" (min_hf = debt-free). */
  repayAll?: boolean;
  /** Repay / Boost / Unwind: health the action may not end above (0 = none). */
  maxHf?: number;
  /** Asset pins: Repay/Close/Unwind sell = collateral, buy = debt; Boost sell = debt, buy =
   *  collateral; Switch sell = the collateral switched out (required). */
  sell?: string;
  buy?: string;
  /** Base units (Switch per action / Swap total budget / Unwind per round). */
  maxAmount?: string;
  /** Swap: most sold in one fill (a DCA slice), base units. */
  maxFill?: string;
  /** Swap: min output per input, raw units x 1e18 (decimal string). */
  minRate?: string;
  maxSlippageBps?: number;
  oneShot?: boolean;
  cooldownLedgers?: number;
  /** OZ rule expiry ledger (limit orders, DCA). */
  validUntil?: number | null;
  /** XOXNO rules: the XOXNO account id (decimal) the rule may touch. */
  xoxnoAccount?: string;
  /** LP Exit venue: 0 = Aqua, 1 = Soroswap, 2 = Phoenix, 3 = Comet, 4 = Curve, 5 = Aqua CLMM, 6 = Sushi V3. */
  lpDex?: number;
  /** Aqua CLMM (lpDex = 5): lower tick of the pinned range. */
  lpTickLower?: number;
  /** Aqua CLMM (lpDex = 5): upper tick of the pinned range. */
  lpTickUpper?: number;
  /** Sushi V3 (lpDex = 6): pinned position NFT token_id. */
  lpTokenId?: number;
};

export type Plan = {
  kind: string;
  pool: string;
  collateral: string;
  debt: string;
  config: Record<string, unknown>;
  rules: RuleSpec[];
};

export { XOXNO_CONTROLLER };

/** Blend pools the flash-loan automations can run on now: every pool whose status still allows
 *  borrowing (pools.ts flashAllowed). Testnet: the testnet pool. */
export async function automationPools(): Promise<string[]> {
  if (isTestnet()) {
    const { TESTNET } = await import("./net.js");
    return [TESTNET.blendPool];
  }
  const { blendPoolsInfo, flashAllowed } = await import("./pools.js");
  return (await blendPoolsInfo()).filter((p) => flashAllowed(p.status)).map((p) => p.address);
}

export const RATE_SCALE = 10n ** 18n;
const S7 = 1e7;
/** i128::MAX: the guard's "debt-free" health (a repay-everything target). */
export const HF_NONE = (1n << 127n) - 1n;
const isC = (v: unknown): v is string => typeof v === "string" && /^C[A-Z2-7]{55}$/.test(v);
const isUint = (v: string | undefined) => v != null && /^\d+$/.test(v);
const FLASH: Action[] = ["Repay", "Boost", "Close", "Switch", "DebtSwitch"];
const SELLS: Action[] = ["Repay", "Boost", "Close", "Unwind"];

/** Addresses a keeper rule may never be installed on (the guard refuses them too). */
export type RuleContext = { account?: string; strategy?: string | null; guard?: string | null };

/** Mirrors SeidarGuard::install. Returns the reason a spec is refused (null = it installs). */
export function ruleProblem(s: RuleSpec, ctx: RuleContext = {}): string | null {
  if (!isC(s.target) || !isC(s.pool)) return "rule target and pool must be contract addresses";
  if ([ctx.account, ctx.strategy, ctx.guard].includes(s.target)) return "a keeper rule can't be installed on the account, the strategy or the guard";
  if (s.xoxnoAccount != null) {
    if (isTestnet()) return "XOXNO automation is mainnet only";
    if (!/^[1-9]\d{0,18}$/.test(s.xoxnoAccount)) return "pick the XOXNO account to automate";
    if (s.target !== XOXNO_CONTROLLER || s.pool !== XOXNO_CONTROLLER) return "XOXNO rules target the XOXNO controller";
    if (!FLASH.includes(s.action)) return "XOXNO rules repay, boost, close or switch";
  }
  const swap = s.action === "Swap";
  const slip = s.maxSlippageBps ?? 150;
  if (!(Number.isInteger(slip) && slip >= (swap ? 0 : 10) && slip <= 300)) return "max slippage must be 0.1%–3%";
  for (const [k, v] of [["maxAmount", s.maxAmount], ["maxFill", s.maxFill], ["minRate", s.minRate]] as const)
    if (v != null && !isUint(v)) return `${k} must be a whole number of base units`;
  if (s.maxFill != null && BigInt(s.maxFill) > 0n && !swap) return "only swap rules have a per-fill cap";
  const cd = s.cooldownLedgers ?? 720;
  if (!(Number.isInteger(cd) && cd >= 0 && cd <= 4_294_967_295)) return "cooldown must be a whole number of ledgers";
  const t = s.trigger;
  const priceT = t.kind === "price_below" || t.kind === "price_above";
  if (priceT && (!isC(t.base) || !isC(t.quote) || t.base === t.quote || !Number.isFinite(t.value) || !(Math.round(t.value * S7) > 0)))
    return "price trigger needs two different assets and a price above 0";
  // Asset pins.
  for (const [k, v] of [["sell", s.sell], ["buy", s.buy]] as const) if (v != null && !isC(v)) return `${k} must be a contract address`;
  if (s.action === "Switch" || s.action === "DebtSwitch") {
    if (!s.sell) return s.action === "DebtSwitch" ? "pick the debt to switch out" : "pick the collateral to switch out";
    if (s.sell === s.asset) return s.action === "DebtSwitch" ? "switch into a different debt asset" : "switch into a different collateral";
    if (s.buy) return "a switch buys its target asset, nothing else";
  } else if (SELLS.includes(s.action)) {
    if (s.sell && s.sell === s.buy) return "sell and buy must differ";
  } else if (s.sell || s.buy) return "only lending rules pin what they sell and buy";
  const lpDex = s.lpDex ?? 0;
  if (!Number.isInteger(lpDex) || lpDex < 0 || (s.action === "LpExit" ? lpDex > 6 : lpDex !== 0))
    return "unsupported LP DEX venue";
  const lpLo = s.lpTickLower ?? 0;
  const lpHi = s.lpTickUpper ?? 0;
  const lpTok = s.lpTokenId ?? 0;
  if (!Number.isInteger(lpLo) || !Number.isInteger(lpHi) || !Number.isInteger(lpTok) || lpTok < 0 || lpTok > 4_294_967_295)
    return "invalid CLMM position parameters";
  if (s.action === "LpExit" && lpDex === 5) {
    if (lpLo >= lpHi || lpLo < -887_272 || lpHi > 887_272) return "Aqua CLMM requires valid tickLower < tickUpper within [-887272, 887272]";
    if (lpTok !== 0) return "Aqua CLMM does not use an NFT tokenId";
    if (s.target !== s.pool) return "Aqua CLMM LP exit rules target the pool itself";
  } else if (s.action === "LpExit" && lpDex === 6) {
    if (lpLo !== 0 || lpHi !== 0) return "Sushi V3 LP exit uses tokenId, not tick bounds";
    if (s.target !== s.pool) return "Sushi V3 LP exit rules target the position manager";
  } else if (lpLo !== 0 || lpHi !== 0 || lpTok !== 0) {
    return "CLMM position fields are only valid for Aqua CLMM and Sushi V3 LP exit rules";
  }
  // The rule's CallContract target the guard accepts for the action.
  if ([...FLASH, "Unwind"].includes(s.action) && s.target !== s.pool) return "this rule must be installed on the pool itself";
  if (s.action === "Approve" && s.target === s.pool) return "approve rules are installed on a token, not the pool";
  if (swap && (s.target === (s.asset ?? s.target) || s.target === s.pool)) return "a swap rule sells one token for another";
  const minHf = s.repayAll ? Infinity : (s.minHf ?? 0);
  const maxHf = s.maxHf ?? 0;
  if (!s.repayAll && !Number.isFinite(minHf)) return "minHf must be a finite number";
  if (!Number.isFinite(maxHf) || maxHf < 0) return "maxHf must be a non-negative finite number";
  if (s.repayAll && s.action !== "Repay") return "only a repay can target no debt";
  if (s.repayAll && maxHf > 0) return "a repay-everything rule has no ceiling";
  // Health ceiling: Repay / Boost / Unwind only, above 1.0, the floor/target and a health trigger.
  if (maxHf !== 0) {
    if (!["Repay", "Boost", "Unwind"].includes(s.action)) return "only repay, boost and unwind rules have a ceiling";
    if (!(maxHf > 1) || !(maxHf > minHf)) return "the ceiling must be above 1.00 and above the target / floor";
    if (t.kind === "health_below" && !(maxHf > t.value)) return "the ceiling must be above the trigger";
  }
  const healthBelow = (v: number) => Number.isFinite(v) && v > 1 && v <= 3;
  switch (s.action) {
    case "Repay":
      if (!(minHf === 0 || minHf > 1)) return "repay target must be above 1.00";
      if (s.oneShot && !(minHf > 1)) return "a one-time repay needs a target ratio (or repay everything)";
      if (t.kind === "health_below") {
        if (!healthBelow(t.value)) return "repay trigger must be between 1.00 and 3.00";
        return minHf === 0 || minHf > t.value ? null : "repay target must be above the trigger";
      }
      return priceT ? null : "repay needs a health or price trigger";
    case "Boost":
      if (!(minHf >= 1.1)) return "boost floor must be at least 1.10";
      if (s.oneShot && !(maxHf > 0)) return "a one-time boost needs a ceiling";
      if (t.kind === "health_above") return Number.isFinite(t.value) && t.value > minHf ? null : "boost trigger must be above the floor";
      return priceT ? null : "boost needs a health or price trigger";
    case "Close":
      return priceT && s.oneShot ? null : "close needs a price trigger and runs once";
    case "Switch":
      if (!priceT || !s.oneShot) return "collateral switch needs a price trigger and runs once";
      if (!isC(s.asset) || s.asset === s.pool) return "pick the new collateral";
      if (!(BigInt(s.maxAmount ?? "0") > 0n)) return "amount to switch must be above 0";
      return minHf >= 1.05 ? null : "switch floor must be at least 1.05";
    case "DebtSwitch":
      if (!priceT || !s.oneShot) return "debt switch needs a price trigger and runs once";
      if (!isC(s.asset) || s.asset === s.pool) return "pick the new debt asset";
      if (!(BigInt(s.maxAmount ?? "0") > 0n)) return "amount to switch must be above 0";
      return minHf >= 1.05 ? null : "debt switch floor must be at least 1.05";
    case "Approve":
      return t.kind === "always" ? null : "approve rules have no trigger";
    case "Swap":
      if (!isC(s.asset)) return "pick the token to buy";
      if (!(BigInt(s.maxAmount ?? "0") > 0n)) return "amount must be above 0";
      if (!(BigInt(s.minRate ?? "0") > 0n)) return "limit price must be above 0";
      return t.kind === "always" || priceT ? null : "limit orders trigger on price or always";
    case "Compound":
      if (t.kind !== "always") return "auto-compound has no trigger";
      return cd >= 720 ? null : "auto-compound runs at most once an hour";
    case "LpExit":
      return priceT && s.oneShot ? null : "the LP stop loss needs a price trigger and runs once";
    case "Unwind":
      if (s.xoxnoAccount != null) return "unwind rounds are for Blend pools";
      if (s.oneShot) return "unwind repeats its rounds; it can't be one-time";
      if (t.kind === "health_below") return healthBelow(t.value) ? null : "protection target must be between 1.00 and 3.00";
      return priceT ? null : "unwind needs a health or price trigger";
  }
}

/** A repeating health-moving rule's band on its position (mirrors the guard's band_of). */
export type Band = { kind: "repay_health" | "repay_price" | "boost"; level: number };
export function bandOf(s: RuleSpec): Band | null {
  if (s.oneShot) return null;
  if (s.action === "Repay" || s.action === "Unwind")
    return s.trigger.kind === "health_below" ? { kind: "repay_health", level: s.trigger.value } : { kind: "repay_price", level: 0 };
  if (s.action === "Boost") return { kind: "boost", level: s.minHf ?? 0 };
  return null;
}
/** Two bands a keeper could loop (mirrors the guard's `overlaps`). */
export function bandsOverlap(a: Band, b: Band): boolean {
  const repay = a.kind === "boost" ? b : a;
  const boost = a.kind === "boost" ? a : b;
  if (repay.kind === "boost" || boost.kind !== "boost") return false;
  return repay.kind === "repay_price" || boost.level < repay.level;
}
/** The guard's on-chain Band (bands() view) in this module's shape. */
export function bandFromChain(b: { kind?: unknown; level?: unknown }): Band | null {
  const kind = Number(b.kind);
  const level = Number(BigInt(String(b.level ?? 0))) / S7;
  return kind === 0 ? { kind: "repay_health", level } : kind === 1 ? { kind: "repay_price", level: 0 } : kind === 2 ? { kind: "boost", level } : null;
}

const KIND_RULES: Record<string, { need: string[]; allow: string[] }> = {
  protection: { need: [], allow: ["repay", "debt_approve", "unwind"] },
  leverage: { need: ["repay", "debt_approve"], allow: ["boost", "coll_approve"] },
  repay_price: { need: [], allow: ["repay", "debt_approve", "unwind"] },
  boost_price: { need: ["boost"], allow: ["coll_approve"] },
  stop_loss: { need: ["close"], allow: ["debt_approve"] },
  take_profit: { need: ["close"], allow: ["debt_approve"] },
  switch: { need: ["switch"], allow: ["approve"] },
  debt_switch: { need: ["debt_switch"], allow: ["debt_approve"] },
  limit: { need: ["swap"], allow: [] },
  limit_oco: { need: ["take_profit", "stop_loss"], allow: [] },
  limit_buy_oco: { need: ["entry", "take_profit", "stop_loss"], allow: [] },
  limit_trailing_sl: { need: ["swap"], allow: [] },
  dca: { need: ["swap"], allow: [] },
  lp_compound: { need: ["pool"], allow: ["reward", "token0", "token1", "token2", "token3"] },
  lp_exit: { need: ["pool"], allow: ["share"] },
};
export const PLAN_KINDS = Object.keys(KIND_RULES);

/** Every rule of a plan installs, the roles fit its kind, and its own rules can't loop. */
export function planProblem(p: Plan, ctx: RuleContext = {}): string | null {
  const shape = KIND_RULES[p.kind];
  if (!shape) return "unknown automation kind";
  if (!isC(p.pool)) return "pick the pool";
  if (!Array.isArray(p.rules) || p.rules.length === 0 || p.rules.length > 6) return "an automation has 1 to 6 keeper rules";
  const roles = p.rules.map((r) => r.role);
  if (new Set(roles).size !== roles.length) return "each rule has its own role";
  for (const r of shape.need) if (!roles.includes(r)) return `missing the ${r.replace("_", " ")} rule`;
  for (const r of roles) if (!shape.need.includes(r) && !shape.allow.includes(r)) return `a ${p.kind} automation has no ${r} rule`;
  if ((p.kind === "protection" || p.kind === "repay_price") && !roles.includes("repay") && !roles.includes("unwind"))
    return `${p.kind === "protection" ? "protection" : "repay price"} needs a repay or unwind rule`;
  if (roles.includes("repay") && roles.includes("unwind")) return "use either repay or unwind, not both";
  for (const r of p.rules) {
    if (r.pool !== p.pool) return "every rule of an automation watches the same pool";
    const why = ruleProblem(r, ctx);
    if (why) return `${r.role}: ${why}`;
  }
  if (p.kind === "limit_oco") {
    const tp = p.rules.find((r) => r.role === "take_profit")!;
    const sl = p.rules.find((r) => r.role === "stop_loss")!;
    if (tp.action !== "Swap" || sl.action !== "Swap") return "OCO legs must be swap rules";
    if (tp.target !== sl.target || tp.asset !== sl.asset) return "OCO legs must sell and buy the same pair";
    if (tp.trigger.kind !== "price_above" || sl.trigger.kind !== "price_below")
      return "OCO needs a price-above take profit and price-below stop loss";
    if (tp.trigger.base !== sl.trigger.base || tp.trigger.quote !== sl.trigger.quote)
      return "OCO legs must watch the same price pair";
    if (!(tp.trigger.value > sl.trigger.value)) return "take profit price must be above stop loss price";
    if (tp.maxAmount !== sl.maxAmount) return "OCO legs must share the same sell budget";
  }
  if (p.kind === "limit_buy_oco") {
    const entry = p.rules.find((r) => r.role === "entry")!;
    const tp = p.rules.find((r) => r.role === "take_profit")!;
    const sl = p.rules.find((r) => r.role === "stop_loss")!;
    if (entry.action !== "Swap" || tp.action !== "Swap" || sl.action !== "Swap") return "bracket legs must be swap rules";
    if (!entry.asset || tp.target !== entry.asset || sl.target !== entry.asset)
      return "OCO exits must sell the token bought by the entry order";
    if (tp.asset !== entry.target || sl.asset !== entry.target) return "OCO exits must sell back into the entry quote token";
    if (entry.trigger.kind !== "price_below" || tp.trigger.kind !== "price_above" || sl.trigger.kind !== "price_below")
      return "bracket needs price-below entry, price-above take profit, and price-below stop loss";
    if (
      entry.trigger.base !== entry.asset ||
      entry.trigger.quote !== entry.target ||
      tp.trigger.base !== entry.asset ||
      tp.trigger.quote !== entry.target ||
      sl.trigger.base !== entry.asset ||
      sl.trigger.quote !== entry.target
    )
      return "all bracket legs must price the bought token in the quote token";
    if (!(sl.trigger.value < entry.trigger.value && entry.trigger.value < tp.trigger.value))
      return "prices must satisfy stop loss < entry < take profit";
    if (tp.maxAmount !== sl.maxAmount) return "OCO exit legs must share the same exit budget";
  }
  if (p.kind === "limit_trailing_sl") {
    const swap = p.rules.find((r) => r.role === "swap")!;
    if (swap.action !== "Swap") return "trailing stop loss must be a swap rule";
    if (swap.trigger.kind !== "always") return "trailing stop loss uses a keeper-tracked always trigger";
    if (!(BigInt(swap.maxFill ?? "0") > 0n)) return "trailing stop loss needs an on-chain oracle floor (maxFill)";
    if (p.config.sell !== swap.target || p.config.buy !== swap.asset)
      return "trailing stop config must match the swap rule pair";
    const bps = Number(p.config.trailingBps);
    if (!Number.isInteger(bps) || bps < 50 || bps > 9000) return "trail distance must be between 0.5% and 90%";
    if (p.config.activationPrice != null) {
      const act = Number(p.config.activationPrice);
      if (!Number.isFinite(act) || !(Math.round(act * S7) > 0)) return "activation price must be above 0";
    }
  }
  const bands = p.rules.map(bandOf).filter((b): b is Band => b != null);
  for (let i = 0; i < bands.length; i++)
    for (let j = i + 1; j < bands.length; j++)
      if (bandsOverlap(bands[i], bands[j]))
        return "the boost could end where the repay fires — set the boost floor at or above the repay trigger";
  return null;
}

/** Canonical JSON (sorted keys, no undefined) — what the plan tag hashes. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
/** The plan's tag: "sdr-" + 16 base32 chars (80 bits) of sha256(account, plan). It is every rule's
 *  OZ name (<= 20 bytes), so the owner's signatures commit to the whole plan. */
export async function planTag(account: string, plan: Plan): Promise<string> {
  const sdk = await import("@stellar/stellar-sdk");
  // Hash the parsed form, so a plan hashes the same however its JSON was written.
  const p = parsePlan(plan);
  if (!p) throw new Error("invalid automation plan");
  const h = sdk.hash(Buffer.from(canonical({ account, kind: p.kind, pool: p.pool, collateral: p.collateral, debt: p.debt, config: p.config, rules: p.rules })));
  let bits = 0n;
  for (const b of h.subarray(0, 10)) bits = (bits << 8n) | BigInt(b);
  let out = "";
  for (let i = 15; i >= 0; i--) out += B32[Number((bits >> BigInt(i * 5)) & 31n)];
  return `sdr-${out}`;
}

function triggerVal(sdk: Sdk, t: TriggerSpec): ScVal {
  const sym = (x: string) => sdk.xdr.ScVal.scvSymbol(x);
  const i128 = (n: number) => sdk.nativeToScVal(BigInt(Math.round(n * S7)), { type: "i128" });
  switch (t.kind) {
    case "always":
      return sdk.xdr.ScVal.scvVec([sym("Always")]);
    case "health_below":
      return sdk.xdr.ScVal.scvVec([sym("HealthBelow"), i128(t.value)]);
    case "health_above":
      return sdk.xdr.ScVal.scvVec([sym("HealthAbove"), i128(t.value)]);
    case "price_below":
    case "price_above":
      return sdk.xdr.ScVal.scvVec([
        sym(t.kind === "price_below" ? "PriceBelow" : "PriceAbove"),
        scMap(sdk, {
          base: sdk.Address.fromString(t.base).toScVal(),
          price: i128(t.value),
          quote: sdk.Address.fromString(t.quote).toScVal(),
        }),
      ]);
  }
}

/** GuardParams ScVal (field order = Soroban's sorted map keys). */
export function guardParams(sdk: Sdk, s: RuleSpec): ScVal {
  const cfg = automationConfig();
  const a = (x: string) => sdk.Address.fromString(x).toScVal();
  const opt = (x: string | undefined) => (x ? a(x) : sdk.xdr.ScVal.scvVoid());
  const hf = (n: number | undefined) => sdk.nativeToScVal(BigInt(Math.round((n ?? 0) * S7)), { type: "i128" });
  return scMap(sdk, {
    account_id: sdk.nativeToScVal(BigInt(s.xoxnoAccount ?? "0"), { type: "u64" }),
    action: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol(s.action)]),
    asset: a(s.asset ?? s.target),
    buy: opt(s.buy),
    cooldown_ledgers: sdk.nativeToScVal(s.cooldownLedgers ?? 720, { type: "u32" }),
    // The automation fee the owner accepts (fees.ts; DCA uses dcaBps).
    fee_bps: sdk.nativeToScVal(
      s.action === "Swap" && BigInt(s.maxFill ?? "0") > 0n ? FEES.dcaBps : FEES.automationBps,
      { type: "u32" },
    ),
    lp_dex: sdk.nativeToScVal(s.lpDex ?? 0, { type: "u32" }),
    lp_tick_lower: sdk.nativeToScVal(s.lpTickLower ?? 0, { type: "i32" }),
    lp_tick_upper: sdk.nativeToScVal(s.lpTickUpper ?? 0, { type: "i32" }),
    lp_token_id: sdk.nativeToScVal(s.lpTokenId ?? 0, { type: "u32" }),
    max_amount: sdk.nativeToScVal(BigInt(s.maxAmount ?? "0"), { type: "i128" }),
    max_fill: sdk.nativeToScVal(BigInt(s.maxFill ?? "0"), { type: "i128" }),
    max_hf: hf(s.maxHf),
    max_oracle_age: sdk.nativeToScVal(900, { type: "u64" }),
    max_slippage_bps: sdk.nativeToScVal(s.maxSlippageBps ?? 150, { type: "u32" }),
    min_hf: s.repayAll ? sdk.nativeToScVal(HF_NONE, { type: "i128" }) : hf(s.minHf),
    min_rate: sdk.nativeToScVal(BigInt(s.minRate ?? "0"), { type: "i128" }),
    one_shot: sdk.xdr.ScVal.scvBool(!!s.oneShot),
    pool: a(s.pool),
    // Every swap of the rule goes through this venue (XOXNO repay/close/switch swap inside the controller).
    router: a(aggregator()),
    sell: opt(s.sell),
    // The only contract that can arm the rule.
    strategy: a(cfg.strategy!),
    trigger: triggerVal(sdk, s.trigger),
  });
}

/** account.add_context_rule(CallContract(target), tag, valid_until, [keeper], {guard: params}). */
export async function addRuleOp(account: string, s: RuleSpec, tag: string) {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  return new sdk.Contract(account).call(
    "add_context_rule",
    sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("CallContract"), sdk.Address.fromString(s.target).toScVal()]),
    sdk.nativeToScVal(tag.slice(0, 20), { type: "string" }),
    s.validUntil ? sdk.nativeToScVal(s.validUntil, { type: "u32" }) : sdk.xdr.ScVal.scvVoid(),
    sdk.xdr.ScVal.scvVec([delegatedSigner(sdk, cfg.keeper!)]),
    sdk.xdr.ScVal.scvMap([new sdk.xdr.ScMapEntry({ key: sdk.Address.fromString(cfg.guard!).toScVal(), val: guardParams(sdk, s) })]),
  );
}

/** Parse an untrusted JSON rule spec from the UI (null = malformed). */
export function parseRuleSpec(raw: unknown): RuleSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!ACTIONS.includes(r.action as Action)) return null;
  const t = r.trigger as Record<string, unknown> | undefined;
  let trigger: TriggerSpec;
  if (!t || t.kind === "always") trigger = { kind: "always" };
  else if (t.kind === "health_below" || t.kind === "health_above") trigger = { kind: t.kind, value: Number(t.value) };
  else if (t.kind === "price_below" || t.kind === "price_above")
    trigger = { kind: t.kind, base: String(t.base ?? ""), quote: String(t.quote ?? ""), value: Number(t.value) };
  else return null;
  const intStr = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? v : v == null ? undefined : "x");
  const num = (v: unknown) => (v == null ? undefined : Number(v));
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    role: String(r.role ?? "").slice(0, 24),
    target: String(r.target ?? ""),
    action: r.action as Action,
    trigger,
    pool: String(r.pool ?? ""),
    asset: str(r.asset),
    minHf: num(r.minHf),
    repayAll: r.repayAll === true ? true : undefined,
    maxHf: num(r.maxHf),
    sell: str(r.sell),
    buy: str(r.buy),
    maxAmount: intStr(r.maxAmount),
    maxFill: intStr(r.maxFill),
    minRate: intStr(r.minRate),
    maxSlippageBps: num(r.maxSlippageBps),
    oneShot: r.oneShot === true,
    cooldownLedgers: num(r.cooldownLedgers),
    validUntil: r.validUntil != null ? Number(r.validUntil) : null,
    xoxnoAccount: r.xoxnoAccount != null ? String(r.xoxnoAccount) : undefined,
    lpDex: num(r.lpDex),
    lpTickLower: num(r.lpTickLower),
    lpTickUpper: num(r.lpTickUpper),
    lpTokenId: num(r.lpTokenId),
  };
}

/** Parse an untrusted plan (null = malformed). Config is kept as plain JSON (<= 4 KB). */
export function parsePlan(raw: unknown): Plan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const rules = Array.isArray(p.rules) ? p.rules.map(parseRuleSpec) : null;
  if (!rules || rules.some((r) => r == null)) return null;
  const config = p.config && typeof p.config === "object" && !Array.isArray(p.config) ? (p.config as Record<string, unknown>) : {};
  if (canonical(config).length > 4096) return null;
  return {
    kind: String(p.kind ?? ""),
    pool: String(p.pool ?? ""),
    collateral: String(p.collateral ?? ""),
    debt: String(p.debt ?? ""),
    config: JSON.parse(canonical(config)) as Record<string, unknown>,
    rules: rules as RuleSpec[],
  };
}
