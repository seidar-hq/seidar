// Plan builders: what each strategy panel asks the keeper to do, as the API's plan (kind, the
// position it watches, the keeper's settings, the rules to install). Ratios are health factors
// (1.30 = 130%). The guard re-checks every bound on chain; these keep the owner from signing a
// rule set that can't work (or that a compromised keeper could loop: a boost must end at or above
// every repay trigger on the same position).

import type { Plan, RuleSpec, TriggerSpec } from "@/lib/automation";

export const SLIP_BPS = 150;
/** Pool status 0-1 lets Blend flash-borrow; above that only unwind rounds can protect. */
export const flashOk = (status: number | null | undefined) => status == null || status <= 1;

const approve = (role: string, token: string, pool: string): RuleSpec => ({ role, target: token, pool, action: "Approve", trigger: { kind: "always" } });

/** Liquidation protection: repay with collateral below `trigger`, up to about `target`. On a
 *  pool that stopped borrowing (on ice / frozen) the same protection runs as unwind rounds. */
export function protectionPlan(o: { pool: string; coll: string; debt: string; trigger: number; target: number; flash: boolean }): Plan {
  const ceiling = Math.max(o.target + 0.3, o.target * 1.25);
  const rules: RuleSpec[] = o.flash
    ? [
        {
          role: "repay",
          target: o.pool,
          pool: o.pool,
          action: "Repay",
          trigger: { kind: "health_below", value: o.trigger },
          minHf: o.target,
          maxHf: ceiling,
          sell: o.coll,
          buy: o.debt,
          maxSlippageBps: SLIP_BPS,
        },
        approve("debt_approve", o.debt, o.pool),
      ]
    : [
        {
          role: "unwind",
          target: o.pool,
          pool: o.pool,
          action: "Unwind",
          trigger: { kind: "health_below", value: o.trigger },
          maxHf: ceiling,
          sell: o.coll,
          buy: o.debt,
          maxSlippageBps: SLIP_BPS,
          // Rounds every ~90 s until the target (Blend's own check bounds each one).
          cooldownLedgers: 12,
        },
      ];
  return { kind: "protection", pool: o.pool, collateral: o.coll, debt: o.debt, config: { triggerHf: o.trigger, targetHf: o.target, maxSlippageBps: SLIP_BPS }, rules };
}

export function protectionIssues(trigger: number, target: number): string | null {
  if (!(trigger >= 1.05 && trigger <= 2.95)) return "Repay below must be between 105% and 295%.";
  if (!(target >= trigger + 0.05)) return "Repay to must be at least 5 points above the trigger.";
  if (target > 3) return "Repay to can be at most 300%.";
  return null;
}

/** Automated leverage management: protection plus a boost back to `boostTo` above `boostOver`.
 *  The boost's on-chain floor never goes under the repay trigger, so the two can't loop. */
export function leveragePlan(o: { pool: string; coll: string; debt: string; trigger: number; target: number; boost: { over: number; to: number } | null }): Plan {
  const p = protectionPlan({ ...o, flash: true });
  // The repay may not overshoot into the boost band.
  const repayCeiling = o.boost ? Math.min(p.rules[0].maxHf!, o.boost.over) : p.rules[0].maxHf!;
  const rules: RuleSpec[] = [{ ...p.rules[0], maxHf: repayCeiling }, p.rules[1]];
  if (o.boost) {
    const floor = Math.max(1.1, o.trigger, o.boost.to - 0.15);
    rules.push(
      {
        role: "boost",
        target: o.pool,
        pool: o.pool,
        action: "Boost",
        trigger: { kind: "health_above", value: o.boost.over },
        minHf: floor,
        maxHf: Math.min(o.boost.over, o.boost.to + 0.15),
        sell: o.debt,
        buy: o.coll,
        maxSlippageBps: SLIP_BPS,
      },
      approve("coll_approve", o.coll, o.pool),
    );
  }
  return {
    ...p,
    kind: "leverage",
    rules,
    config: {
      triggerHf: o.trigger,
      targetHf: o.target,
      boostEnabled: !!o.boost,
      boostOver: o.boost?.over ?? null,
      boostTo: o.boost?.to ?? null,
      maxSlippageBps: SLIP_BPS,
    },
  };
}

export function leverageIssues(trigger: number, target: number, boost: { over: number; to: number } | null): string | null {
  const base = protectionIssues(trigger, target);
  if (base || !boost) return base;
  if (!(boost.to >= 1.25)) return "Boost to must be at least 125%.";
  if (!(boost.to >= trigger + 0.1)) return "Boost to must sit at least 10 points above the repay trigger, or a boost would trigger a repay.";
  if (!(boost.over >= boost.to + 0.1)) return "Boost when over must be at least 10 points above boost to.";
  if (!(target <= boost.over - 0.05)) return "Repay to must stay at least 5 points below the boost trigger.";
  return null;
}

const priceTrigger = (base: string, quote: string, value: number, over: boolean): TriggerSpec => ({
  kind: over ? "price_above" : "price_below",
  base,
  quote,
  value,
});

const dirOver = (triggerDir: "below" | "above" | undefined, over: boolean | undefined, fallback: boolean) =>
  triggerDir ? triggerDir === "above" : (over ?? fallback);

/** Repay on price: when the collateral's price crosses `price`, repay to `target` (or all).
 *  On pools that stopped borrowing (`!flash`), runs as unwind rounds instead of a one-shot flash repay. */
export function repayPricePlan(o: {
  pool: string;
  coll: string;
  debt: string;
  price: number;
  triggerDir?: "below" | "above";
  over?: boolean;
  target: number | "all";
  flash?: boolean;
}): Plan {
  const over = dirOver(o.triggerDir, o.over, false);
  const flash = o.flash ?? true;
  const trigger = priceTrigger(o.coll, o.debt, o.price, over);
  const ceiling = o.target === "all" ? undefined : Math.max(o.target + 0.3, o.target * 1.25);
  return {
    kind: "repay_price",
    pool: o.pool,
    collateral: o.coll,
    debt: o.debt,
    config: {
      direction: over ? "over" : "under",
      price: o.price,
      targetHf: o.target === "all" ? null : o.target,
      full: o.target === "all",
      maxSlippageBps: SLIP_BPS,
    },
    rules: flash
      ? [
          {
            role: "repay",
            target: o.pool,
            pool: o.pool,
            action: "Repay",
            trigger,
            oneShot: true,
            ...(o.target === "all" ? { repayAll: true } : { minHf: o.target }),
            sell: o.coll,
            buy: o.debt,
            maxSlippageBps: SLIP_BPS,
          },
          approve("debt_approve", o.debt, o.pool),
        ]
      : [
          {
            role: "unwind",
            target: o.pool,
            pool: o.pool,
            action: "Unwind",
            trigger,
            ...(ceiling != null ? { maxHf: ceiling } : {}),
            sell: o.coll,
            buy: o.debt,
            maxSlippageBps: SLIP_BPS,
            cooldownLedgers: 12,
          },
        ],
  };
}

/** Boost on price (once): borrow more and buy collateral until the ratio is about `target`. */
export function boostPricePlan(o: {
  pool: string;
  coll: string;
  debt: string;
  price: number;
  triggerDir?: "above" | "below";
  over?: boolean;
  target: number;
}): Plan {
  const over = dirOver(o.triggerDir, o.over, true);
  return {
    kind: "boost_price",
    pool: o.pool,
    collateral: o.coll,
    debt: o.debt,
    config: { direction: over ? "over" : "under", price: o.price, targetHf: o.target, maxSlippageBps: SLIP_BPS },
    rules: [
      {
        role: "boost",
        target: o.pool,
        pool: o.pool,
        action: "Boost",
        trigger: priceTrigger(o.coll, o.debt, o.price, over),
        oneShot: true,
        minHf: Math.max(1.1, o.target - 0.1),
        maxHf: o.target + 0.15,
        sell: o.debt,
        buy: o.coll,
        maxSlippageBps: SLIP_BPS,
      },
      approve("coll_approve", o.coll, o.pool),
    ],
  };
}

/** Stop loss / take profit: close the whole position once, to the collateral or the debt asset. */
export function closePlan(o: { pool: string; coll: string; debt: string; price: number; stop: boolean; closeTo: "collateral" | "debt" }): Plan {
  return {
    kind: o.stop ? "stop_loss" : "take_profit",
    pool: o.pool,
    collateral: o.coll,
    debt: o.debt,
    config: { direction: o.stop ? "under" : "over", price: o.price, closeTo: o.closeTo, maxSlippageBps: SLIP_BPS },
    rules: [
      {
        role: "close",
        target: o.pool,
        pool: o.pool,
        action: "Close",
        trigger: priceTrigger(o.coll, o.debt, o.price, !o.stop),
        oneShot: true,
        sell: o.coll,
        buy: o.debt,
        maxSlippageBps: SLIP_BPS,
      },
      approve("debt_approve", o.debt, o.pool),
    ],
  };
}

/** Collateral switch (once): move `amount` (base units, or "all") of `from` into `to`. */
export function switchPlan(o: {
  pool: string;
  from: string;
  to: string;
  price: number;
  triggerDir?: "below" | "above";
  over?: boolean;
  amount: string | "all";
  held: string;
  inDebt: boolean;
}): Plan {
  const over = dirOver(o.triggerDir, o.over, false);
  // "all": the rule allows a little interest headroom over what is held now.
  const max = o.amount === "all" ? ((BigInt(o.held) * BigInt(102)) / BigInt(100)).toString() : o.amount;
  return {
    kind: "switch",
    pool: o.pool,
    collateral: o.from,
    debt: o.to,
    config: { from: o.from, to: o.to, direction: over ? "over" : "under", price: o.price, amount: o.amount, maxSlippageBps: SLIP_BPS },
    rules: [
      {
        role: "switch",
        target: o.pool,
        pool: o.pool,
        action: "Switch",
        trigger: priceTrigger(o.from, o.to, o.price, over),
        oneShot: true,
        asset: o.to,
        sell: o.from,
        maxAmount: max,
        minHf: o.inDebt ? 1.1 : 1.05,
        maxSlippageBps: SLIP_BPS,
      },
      approve("approve", o.to, o.pool),
    ],
  };
}

/** min_rate: raw `buy` units per raw `sell` unit x 1e18, from a human price (buy per sell). */
export function minRate(price: number, sellDecimals: number, buyDecimals: number): string {
  const RATE = BigInt(10) ** BigInt(18);
  return ((BigInt(Math.round(price * 1e9)) * RATE * BigInt(10) ** BigInt(buyDecimals)) / BigInt(10) ** BigInt(9 + sellDecimals)).toString();
}

const STABLE_CODES = new Set(["USDC", "EURC", "PYUSD", "USDT0", "USDGLO"]);

export type LimitStrategy = "take_profit" | "stop_loss" | "buy_dip" | "buy_pump" | "oco" | "limit_buy_oco";
export type LimitSingleStrategy = "take_profit" | "stop_loss" | "buy_dip" | "buy_pump";

/** Default price quoting & trigger direction for a limit pair: stable -> volatile buys dips ("below"
 *  on the volatile token); otherwise quotes sell in buy and defaults to taking profit ("above"). */
export function limitDefaults(sellCode: string, buyCode: string): { priceBase: "sell" | "buy"; triggerDir: "below" | "above" } {
  return STABLE_CODES.has(sellCode) && !STABLE_CODES.has(buyCode)
    ? { priceBase: "buy", triggerDir: "below" }
    : { priceBase: "sell", triggerDir: "above" };
}

function computeLimitRate(
  sellDecimals: number,
  buyDecimals: number,
  price: number,
  priceBase: "sell" | "buy",
  triggerDir: "below" | "above",
  slippageOverrideBps?: number,
): { rate: string; slippageBps: number } {
  const over = triggerDir === "above";
  const buyPerSell = priceBase === "buy" ? 1 / price : price;
  // Buying dips (buy-in-sell below) and taking profit (sell-in-buy above) use a tight 0.5% auto floor;
  // breakout buys / stop-limit sells allow SLIP_BPS (1.5%) below trigger so execution can fill reliably.
  const favorable = (priceBase === "buy" && !over) || (priceBase === "sell" && over);
  const bps =
    typeof slippageOverrideBps === "number" && Number.isFinite(slippageOverrideBps)
      ? Math.max(10, Math.min(5000, Math.round(slippageOverrideBps)))
      : favorable
        ? 50
        : SLIP_BPS;
  const effective = bps > 0 ? buyPerSell * (1 - bps / 10_000) : buyPerSell;
  const rawRate = minRate(effective, sellDecimals, buyDecimals);
  return {
    rate: BigInt(rawRate) > BigInt(0) ? rawRate : "1",
    slippageBps: bps,
  };
}

/** Hands-off limit order: sell up to `amount` of `sell` for `buy` once the oracle price crosses `price`. */
export function limitPlan(o: {
  pool: string;
  sell: { contract: string; code: string; decimals: number };
  buy: { contract: string; code: string; decimals: number };
  amount: string;
  price: number;
  triggerDir?: "below" | "above";
  priceBase?: "sell" | "buy";
  strategy?: LimitSingleStrategy;
  slippageBps?: number;
  validUntil: number | null;
  expiresAt: number | null;
}): Plan {
  const defs = limitDefaults(o.sell.code, o.buy.code);
  const priceBase = o.priceBase ?? defs.priceBase;
  const triggerDir = o.triggerDir ?? defs.triggerDir;
  const over = triggerDir === "above";
  const base = priceBase === "buy" ? o.buy : o.sell;
  const quote = priceBase === "buy" ? o.sell : o.buy;
  const { rate, slippageBps } = computeLimitRate(
    o.sell.decimals,
    o.buy.decimals,
    o.price,
    priceBase,
    triggerDir,
    o.slippageBps,
  );
  return {
    kind: "limit",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: {
      ...(o.strategy ? { strategy: o.strategy } : {}),
      sell: o.sell.contract,
      buy: o.buy.contract,
      sellCode: o.sell.code,
      buyCode: o.buy.code,
      sellDecimals: o.sell.decimals,
      buyDecimals: o.buy.decimals,
      maxAmount: o.amount,
      minRate: rate,
      price: o.price,
      direction: over ? "over" : "under",
      priceBase: base.contract,
      priceQuote: quote.contract,
      priceBaseCode: base.code,
      priceQuoteCode: quote.code,
      maxSlippageBps: slippageBps,
      expiresAt: o.expiresAt,
    },
    rules: [
      {
        role: "swap",
        target: o.sell.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(base.contract, quote.contract, o.price, over),
        asset: o.buy.contract,
        maxAmount: o.amount,
        minRate: rate,
        maxSlippageBps: slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
    ],
  };
}

/** OCO sell order: pairs a Take Profit (above) and Stop Loss (below) on the same sell budget. */
export function limitOcoPlan(o: {
  pool: string;
  sell: { contract: string; code: string; decimals: number };
  buy: { contract: string; code: string; decimals: number };
  amount: string;
  tpPrice: number;
  slPrice: number;
  slippageBps?: number;
  validUntil: number | null;
  expiresAt: number | null;
}): Plan {
  const tp = computeLimitRate(o.sell.decimals, o.buy.decimals, o.tpPrice, "sell", "above", o.slippageBps);
  const sl = computeLimitRate(o.sell.decimals, o.buy.decimals, o.slPrice, "sell", "below", o.slippageBps);
  return {
    kind: "limit_oco",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: {
      strategy: "oco",
      sell: o.sell.contract,
      buy: o.buy.contract,
      sellCode: o.sell.code,
      buyCode: o.buy.code,
      sellDecimals: o.sell.decimals,
      buyDecimals: o.buy.decimals,
      maxAmount: o.amount,
      tpPrice: o.tpPrice,
      slPrice: o.slPrice,
      tpMinRate: tp.rate,
      slMinRate: sl.rate,
      priceBase: o.sell.contract,
      priceQuote: o.buy.contract,
      priceBaseCode: o.sell.code,
      priceQuoteCode: o.buy.code,
      expiresAt: o.expiresAt,
    },
    rules: [
      {
        role: "take_profit",
        target: o.sell.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(o.sell.contract, o.buy.contract, o.tpPrice, true),
        asset: o.buy.contract,
        maxAmount: o.amount,
        minRate: tp.rate,
        maxSlippageBps: tp.slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
      {
        role: "stop_loss",
        target: o.sell.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(o.sell.contract, o.buy.contract, o.slPrice, false),
        asset: o.buy.contract,
        maxAmount: o.amount,
        minRate: sl.rate,
        maxSlippageBps: sl.slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
    ],
  };
}

/** Bracket order: Limit Buy (`quote` -> `base` below `entryPrice`), then OCO exit (`take_profit` / `stop_loss`). */
export function limitBuyOcoPlan(o: {
  pool: string;
  quote: { contract: string; code: string; decimals: number };
  base: { contract: string; code: string; decimals: number };
  amount: string;
  entryPrice: number;
  tpPrice: number;
  slPrice: number;
  slippageBps?: number;
  validUntil: number | null;
  expiresAt: number | null;
}): Plan {
  const entry = computeLimitRate(o.quote.decimals, o.base.decimals, o.entryPrice, "buy", "below", o.slippageBps);
  const tp = computeLimitRate(o.base.decimals, o.quote.decimals, o.tpPrice, "sell", "above", o.slippageBps);
  const sl = computeLimitRate(o.base.decimals, o.quote.decimals, o.slPrice, "sell", "below", o.slippageBps);
  const RATE = BigInt(10) ** BigInt(18);
  const estBase = (BigInt(o.amount) * BigInt(entry.rate)) / RATE;
  // Allow 5% headroom so favorable entry execution still exits the entire acquired balance.
  const headroom = (estBase * BigInt(105)) / BigInt(100);
  const exitMaxAmount = (headroom > BigInt(0) ? headroom : BigInt(1)).toString();
  return {
    kind: "limit_buy_oco",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: {
      strategy: "limit_buy_oco",
      quote: o.quote.contract,
      base: o.base.contract,
      quoteCode: o.quote.code,
      baseCode: o.base.code,
      quoteDecimals: o.quote.decimals,
      baseDecimals: o.base.decimals,
      entryAmount: o.amount,
      exitMaxAmount,
      entryPrice: o.entryPrice,
      tpPrice: o.tpPrice,
      slPrice: o.slPrice,
      entryMinRate: entry.rate,
      tpMinRate: tp.rate,
      slMinRate: sl.rate,
      expiresAt: o.expiresAt,
    },
    rules: [
      {
        role: "entry",
        target: o.quote.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(o.base.contract, o.quote.contract, o.entryPrice, false),
        asset: o.base.contract,
        maxAmount: o.amount,
        minRate: entry.rate,
        maxSlippageBps: entry.slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
      {
        role: "take_profit",
        target: o.base.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(o.base.contract, o.quote.contract, o.tpPrice, true),
        asset: o.quote.contract,
        maxAmount: exitMaxAmount,
        minRate: tp.rate,
        maxSlippageBps: tp.slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
      {
        role: "stop_loss",
        target: o.base.contract,
        pool: o.pool,
        action: "Swap",
        trigger: priceTrigger(o.base.contract, o.quote.contract, o.slPrice, false),
        asset: o.quote.contract,
        maxAmount: exitMaxAmount,
        minRate: sl.rate,
        maxSlippageBps: sl.slippageBps,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
    ],
  };
}

export const TRAILING_SLIP_BPS = 300;

/** Keeper-tracked Trailing Stop Loss: tracks live Blend oracle high-watermark in `automations.state`,
 *  selling `sell` for `buy` once price drops `trailingBps` below peak. On-chain `Always` + `maxFill`
 *  enforces a live Blend oracle value floor (`<= 3%` slippage). */
export function trailingStopPlan(o: {
  pool: string;
  sell: { contract: string; code: string; decimals: number };
  buy: { contract: string; code: string; decimals: number };
  amount: string;
  trailingBps: number;
  activationPrice?: number | null;
  validUntil: number | null;
  expiresAt: number | null;
}): Plan {
  return {
    kind: "limit_trailing_sl",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: {
      strategy: "trailing_stop_loss",
      sell: o.sell.contract,
      buy: o.buy.contract,
      sellCode: o.sell.code,
      buyCode: o.buy.code,
      sellDecimals: o.sell.decimals,
      buyDecimals: o.buy.decimals,
      maxAmount: o.amount,
      minRate: "1",
      trailingBps: o.trailingBps,
      ...(o.activationPrice != null && o.activationPrice > 0 ? { activationPrice: o.activationPrice } : {}),
      priceBase: o.sell.contract,
      priceQuote: o.buy.contract,
      priceBaseCode: o.sell.code,
      priceQuoteCode: o.buy.code,
      maxSlippageBps: TRAILING_SLIP_BPS,
      expiresAt: o.expiresAt,
    },
    rules: [
      {
        role: "swap",
        target: o.sell.contract,
        pool: o.pool,
        action: "Swap",
        trigger: { kind: "always" },
        asset: o.buy.contract,
        maxAmount: o.amount,
        maxFill: o.amount,
        minRate: "1",
        maxSlippageBps: TRAILING_SLIP_BPS,
        cooldownLedgers: 12,
        validUntil: o.validUntil,
      },
    ],
  };
}

/** DCA: sell `fill` of `sell` for `buy` every `intervalSec` until `amount` is spent. Each run is
 *  floored on the pool oracle (max `SLIP_BPS` worse); the rule's cooldown enforces the interval. */
export function dcaPlan(o: {
  pool: string;
  sell: { contract: string; code: string; decimals: number };
  buy: { contract: string; code: string; decimals: number };
  amount: string;
  fill: string;
  intervalSec: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  priceBase?: string;
  priceQuote?: string;
}): Plan {
  const sellStable = STABLE_CODES.has(o.sell.code.toUpperCase());
  const buyStable = STABLE_CODES.has(o.buy.code.toUpperCase());
  const defaultBase = !sellStable && buyStable ? o.sell.contract : o.buy.contract;
  const defaultQuote = !sellStable && buyStable ? o.buy.contract : o.sell.contract;
  return {
    kind: "dca",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: {
      sell: o.sell.contract,
      buy: o.buy.contract,
      sellCode: o.sell.code,
      buyCode: o.buy.code,
      sellDecimals: o.sell.decimals,
      buyDecimals: o.buy.decimals,
      maxAmount: o.amount,
      fill: o.fill,
      intervalSec: o.intervalSec,
      ...(o.minPrice != null && o.minPrice > 0 ? { minPrice: o.minPrice } : {}),
      ...(o.maxPrice != null && o.maxPrice > 0 ? { maxPrice: o.maxPrice } : {}),
      priceBase: o.priceBase ?? defaultBase,
      priceQuote: o.priceQuote ?? defaultQuote,
      maxSlippageBps: SLIP_BPS,
    },
    rules: [
      {
        role: "swap",
        target: o.sell.contract,
        pool: o.pool,
        action: "Swap",
        trigger: { kind: "always" },
        asset: o.buy.contract,
        maxAmount: o.amount,
        maxFill: o.fill,
        minRate: "1",
        maxSlippageBps: SLIP_BPS,
        // A run at most every ~90% of the interval (5 s ledgers).
        cooldownLedgers: Math.max(1, Math.floor((o.intervalSec / 5) * 0.9)),
      },
    ],
  };
}

/** Aqua auto-compound: one Compound rule on the pool, AQUA and each pool token. */
export function compoundPlan(o: { pool: string; oracle: string; aqua: string; tokens: string[]; minRewardUsd: number }): Plan {
  const base = { pool: o.pool, action: "Compound" as const, trigger: { kind: "always" as const }, asset: o.oracle, maxSlippageBps: SLIP_BPS, cooldownLedgers: 720 };
  const targets = [o.pool, o.aqua, ...o.tokens.filter((t) => t !== o.aqua)];
  const roles = ["pool", "reward", ...o.tokens.filter((t) => t !== o.aqua).map((_, i) => `token${i}`)];
  return {
    kind: "lp_compound",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: { minRewardUsd: o.minRewardUsd, cooldownLedgers: 720 },
    rules: targets.map((target, i) => ({ ...base, role: roles[i], target })),
  };
}

/** Aqua LP stop loss (once): withdraw every share once base/quote crosses `price`. */
export function lpExitPlan(o: { pool: string; oracle: string; share: string; base: string; quote: string; price: number; over: boolean }): Plan {
  const base = { pool: o.pool, action: "LpExit" as const, trigger: priceTrigger(o.base, o.quote, o.price, o.over), asset: o.oracle, oneShot: true, maxSlippageBps: SLIP_BPS };
  return {
    kind: "lp_exit",
    pool: o.pool,
    collateral: "",
    debt: "",
    config: { base: o.base, quote: o.quote, price: o.price, direction: o.over ? "over" : "under", maxSlippageBps: SLIP_BPS },
    rules: [
      { ...base, role: "pool", target: o.pool },
      { ...base, role: "share", target: o.share },
    ],
  };
}
