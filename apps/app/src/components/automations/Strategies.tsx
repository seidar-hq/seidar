"use client";

// The strategy panels: what the keeper may do on the selected position, each one a plan of keeper
// rules (plans.ts) the owner signs. Ratios are health factors shown as the safety ratio (1.30 =
// 130%), the same number the on-chain guard checks.

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import PriceChangeOutlinedIcon from "@mui/icons-material/PriceChangeOutlined";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import SellOutlinedIcon from "@mui/icons-material/SellOutlined";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import { apiFetch } from "@/lib/api";
import {
  codeOf,
  enableAutomation,
  forXoxno,
  pct,
  toBase,
  useOraclePrice,
  type Plan,
  type PositionView,
  type Tok,
} from "@/lib/automation";
import type { Signer, TxStep } from "@/lib/tx";
import { EnableBar, Field, Inset, Panel, PanelTitle, Pick, RatioBar, Row, Segment, TextInput } from "./parts";
import {
  boostPricePlan,
  closePlan,
  compoundPlan,
  dcaPlan,
  flashOk,
  leverageIssues,
  leveragePlan,
  limitBuyOcoPlan,
  limitOcoPlan,
  limitPlan,
  type LimitStrategy,
  lpExitPlan,
  protectionIssues,
  protectionPlan,
  repayPricePlan,
  switchPlan,
  trailingStopPlan,
} from "./plans";

export type StrategyCtx = {
  account: string;
  pool: string;
  poolStatus: number | null;
  /** XOXNO account the rules are bound to (pool = the controller). */
  xoxno: { accountId: string; hubId: number } | null;
  pos: PositionView | null;
  posLoaded: boolean;
  tokens: Tok[];
  /** Pool reserves (switch targets, lending assets). */
  reserves: string[];
  signer: Signer | null;
  /** Why nothing can be enabled right now (not live / watch-only), or null. */
  disabled: string | null;
  run: (title: string, fn: (onSteps: (s: TxStep[]) => void) => Promise<unknown>) => void;
  ledger: number | null;
  network: string;
};

const FEE_NOTE = "Seidar's automation fee: 0.3% of what each keeper swap returns, inside the guard's bound.";
const num = (v: string) => Number(v);
const fmtPx = (v: number | null) => (v == null ? "—" : v >= 100 ? v.toFixed(2) : v.toPrecision(5));
const priceIssue = (p: number, emptyMsg = "Enter the trigger price.") =>
  !(p > 0) ? emptyMsg : !(Math.round(p * 1e7) > 0) ? "Enter a trigger price of at least 0.0000001." : null;

function enable(ctx: StrategyCtx, title: string, plan: Plan) {
  const { signer } = ctx;
  if (!signer) return;
  const p = ctx.xoxno ? forXoxno(plan, ctx.xoxno.accountId, ctx.xoxno.hubId) : plan;
  ctx.run(title, (on) => enableAutomation(signer, ctx.account, p, ctx.tokens, on));
}

/** The single collateral / debt pair most strategies act on (picked when there are several). */
function usePair(pos: PositionView | null) {
  const colls = useMemo(() => (pos?.legs ?? []).filter((l) => l.collateral > 0), [pos]);
  const debts = useMemo(() => (pos?.legs ?? []).filter((l) => l.debt > 0), [pos]);
  const [c, setC] = useState("");
  const [d, setD] = useState("");
  const coll = colls.find((l) => l.asset === c) ?? colls[0] ?? null;
  const debt = debts.find((l) => l.asset === d) ?? debts[0] ?? null;
  return { colls, debts, coll, debt, setC, setD };
}

function PairPick({ ctx, pair, needDebt = true }: { ctx: StrategyCtx; pair: ReturnType<typeof usePair>; needDebt?: boolean }) {
  if (pair.colls.length <= 1 && (!needDebt || pair.debts.length <= 1)) return null;
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
      <Pick label="Collateral" value={pair.coll?.asset ?? ""} onChange={pair.setC} options={pair.colls.map((l) => ({ value: l.asset, label: codeOf(ctx.tokens, l.asset) }))} />
      {needDebt && <Pick label="Debt" value={pair.debt?.asset ?? ""} onChange={pair.setD} options={pair.debts.map((l) => ({ value: l.asset, label: codeOf(ctx.tokens, l.asset) }))} />}
    </Box>
  );
}

function needPosition(ctx: StrategyCtx, pair: ReturnType<typeof usePair>, debt = true): string | null {
  if (!ctx.posLoaded) return "Reading the position…";
  if (!pair.coll) return "This smart account has no collateral in the selected market yet.";
  if (debt && !pair.debt) return "This smart account has no borrow in the selected market yet.";
  return null;
}

// ---------- Liquidation protection / leverage management ----------

export function ProtectionPanel({ ctx }: { ctx: StrategyCtx }) {
  const pair = usePair(ctx.pos);
  const [trigger, setTrigger] = useState("130");
  const [target, setTarget] = useState("160");
  const t = num(trigger) / 100;
  const g = num(target) / 100;
  const flash = flashOk(ctx.poolStatus) || !!ctx.xoxno;
  const problem = needPosition(ctx, pair) ?? protectionIssues(t, g);
  return (
    <Panel>
      <PanelTitle
        icon={<ShieldOutlinedIcon />}
        title="Liquidation protection"
        subtitle="Sells collateral to repay debt when your safety ratio falls, before the market can liquidate you."
      />
      <PairPick ctx={ctx} pair={pair} />
      <RatioBar
        current={ctx.pos?.health ?? null}
        marks={[
          { at: t || 1.3, label: `repay ${pct(t)}`, tone: "amber" },
          { at: g || 1.6, label: `to ${pct(g)}`, tone: "green" },
        ]}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Field label="Repay when the ratio falls below" value={trigger} onChange={setTrigger} suffix="%" />
        <Field label="Repay until the ratio is" value={target} onChange={setTarget} suffix="%" />
      </Box>
      {!flash && (
        <Inset>
          <Typography sx={{ fontSize: "0.8125rem", color: "warning.main" }}>
            This pool has stopped new borrowing (on ice / frozen), so protection runs as unwind rounds: each round withdraws collateral, swaps it and repays, until the target.
          </Typography>
        </Inset>
      )}
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() =>
          pair.coll &&
          pair.debt &&
          enable(ctx, "Enable liquidation protection", protectionPlan({ pool: ctx.pool, coll: pair.coll.asset, debt: pair.debt.asset, trigger: t, target: g, flash }))
        }
        notes={[
          `The guard lets the keeper sell only ${codeOf(ctx.tokens, pair.coll?.asset)} to repay only ${codeOf(ctx.tokens, pair.debt?.asset)}, only below ${pct(t)}, only if the ratio rises (and never above ${pct(Math.max(g + 0.3, g * 1.25))}), losing at most 1.5% to the swap.`,
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}

export function LeveragePanel({ ctx }: { ctx: StrategyCtx }) {
  const pair = usePair(ctx.pos);
  const [trigger, setTrigger] = useState("140");
  const [target, setTarget] = useState("170");
  const [boostOn, setBoostOn] = useState<"on" | "off">("on");
  const [over, setOver] = useState("220");
  const [to, setTo] = useState("180");
  const t = num(trigger) / 100;
  const g = num(target) / 100;
  const boost = boostOn === "on" ? { over: num(over) / 100, to: num(to) / 100 } : null;
  const flash = flashOk(ctx.poolStatus) || !!ctx.xoxno;
  const problem = needPosition(ctx, pair) ?? (!flash ? "Leverage management needs a pool that still lends (flash loans)." : leverageIssues(t, g, boost));
  return (
    <Panel>
      <PanelTitle
        icon={<TrendingUpRoundedIcon />}
        title="Leverage management"
        subtitle="Keeps your position inside a band: repay when the ratio falls, borrow more and add collateral when it rises."
      />
      <PairPick ctx={ctx} pair={pair} />
      <RatioBar
        current={ctx.pos?.health ?? null}
        marks={[
          { at: t || 1.4, label: `repay ${pct(t)}`, tone: "amber" },
          { at: g || 1.7, label: `to ${pct(g)}`, tone: "green" },
          ...(boost ? [{ at: boost.to || 1.8, label: `boost to ${pct(boost.to)}`, tone: "blue" as const }, { at: boost.over || 2.2, label: `boost ${pct(boost.over)}`, tone: "blue" as const }] : []),
        ]}
      />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Field label="Repay below" value={trigger} onChange={setTrigger} suffix="%" />
        <Field label="Repay to" value={target} onChange={setTarget} suffix="%" />
      </Box>
      <Segment value={boostOn} onChange={setBoostOn} options={[{ value: "on", label: "With boost" }, { value: "off", label: "Repay only" }]} />
      {boost && (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
          <Field label="Boost when over" value={over} onChange={setOver} suffix="%" />
          <Field label="Boost to" value={to} onChange={setTo} suffix="%" />
        </Box>
      )}
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() => pair.coll && pair.debt && enable(ctx, "Enable leverage management", leveragePlan({ pool: ctx.pool, coll: pair.coll.asset, debt: pair.debt.asset, trigger: t, target: g, boost }))}
        notes={[
          "A boost can never end below the repay trigger (the guard refuses the rules otherwise), so the keeper can't run the two in a loop.",
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}

// ---------- On price: repay / boost, stop loss / take profit ----------

export function PricePanel({ ctx }: { ctx: StrategyCtx }) {
  const pair = usePair(ctx.pos);
  const [mode, setMode] = useState<"repay" | "boost">("repay");
  const [dir, setDir] = useState<"under" | "over">("under");
  const [price, setPrice] = useState("");
  const [target, setTarget] = useState("200");
  const [all, setAll] = useState<"target" | "all">("target");
  const boostDebt = pair.debt ?? ctx.pos?.legs.find((l) => l.asset !== pair.coll?.asset) ?? null;
  const activeDebt = mode === "repay" ? pair.debt : boostDebt;
  const { price: now } = useOraclePrice(ctx.xoxno ? null : ctx.pool, pair.coll?.asset ?? null, activeDebt?.asset ?? null);
  const p = num(price);
  const g = num(target) / 100;
  const flash = flashOk(ctx.poolStatus) || !!ctx.xoxno;
  const problem =
    needPosition(ctx, pair, mode === "repay") ??
    (mode === "boost" && !boostDebt
      ? "Open a borrow first (or supply a second asset) so Boost knows which debt asset to borrow."
      : mode === "boost" && !flash
        ? "Boost on price needs a pool that still lends (flash loans)."
        : priceIssue(p) ??
          (mode === "repay" && all === "target" && !(g > 1.05 && g <= 3)
            ? "Repay to a ratio between 105% and 300%."
            : mode === "boost" && !(g >= 1.2 && g <= 3)
              ? "Boost to a ratio between 120% and 300%."
              : null));
  const cc = codeOf(ctx.tokens, pair.coll?.asset);
  const dc = codeOf(ctx.tokens, activeDebt?.asset);
  const onMode = (m: "repay" | "boost") => {
    setMode(m);
    setDir(m === "boost" ? "over" : "under");
  };
  return (
    <Panel>
      <PanelTitle icon={<PriceChangeOutlinedIcon />} title="Repay or boost on price" subtitle="When the collateral's oracle price crosses your level: deleverage to a target, or lever up to one." />
      <PairPick ctx={ctx} pair={pair} />
      <Segment value={mode} onChange={onMode} options={[{ value: "repay", label: "Repay" }, { value: "boost", label: "Boost" }]} />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr 1fr" }, gap: "0.75rem" }}>
        <Pick label={`When ${cc} goes`} value={dir} onChange={setDir} options={[{ value: "under", label: "Under" }, { value: "over", label: "Over" }]} />
        <Field label={`Price (${dc} per ${cc})`} value={price} onChange={setPrice} help={`Oracle now: ${fmtPx(now)}`} />
        {mode === "repay" && all === "all" ? (
          <Box />
        ) : (
          <Field label={mode === "repay" ? "Repay to ratio" : "Boost to ratio"} value={target} onChange={setTarget} suffix="%" />
        )}
      </Box>
      {mode === "repay" && <Segment value={all} onChange={setAll} options={[{ value: "target", label: "To a ratio" }, { value: "all", label: "Repay all debt" }]} />}
      {mode === "repay" && !flash && (
        <Inset>
          <Typography sx={{ fontSize: "0.8125rem", color: "warning.main" }}>
            This pool has stopped new borrowing (on ice / frozen), so repay runs as unwind rounds: each round withdraws collateral, swaps it and repays, until the target.
          </Typography>
        </Inset>
      )}
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() =>
          pair.coll &&
          activeDebt &&
          enable(
            ctx,
            mode === "repay" ? "Enable repay on price" : "Enable boost on price",
            mode === "repay"
              ? repayPricePlan({ pool: ctx.pool, coll: pair.coll.asset, debt: activeDebt.asset, price: p, triggerDir: dir === "over" ? "above" : "below", target: all === "all" ? "all" : g, flash })
              : boostPricePlan({ pool: ctx.pool, coll: pair.coll.asset, debt: activeDebt.asset, price: p, triggerDir: dir === "over" ? "above" : "below", target: g }),
          )
        }
        notes={[
          mode === "repay"
            ? flash
              ? `Runs once. The guard requires the action to reach ${all === "all" ? "no debt left" : pct(g)} in one go, so a small partial repay can't use up the rule.`
              : `Runs in unwind rounds every ~90 s once ${cc} goes ${dir} ${price || "your price"}, up to ${all === "all" ? "no debt left" : pct(g)}.`
            : `Runs once. The guard keeps the result between ${pct(Math.max(1.1, g - 0.1))} and ${pct(g + 0.15)}.`,
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}

export function ClosePanel({ ctx }: { ctx: StrategyCtx }) {
  const pair = usePair(ctx.pos);
  const [mode, setMode] = useState<"stop" | "take">("stop");
  const [price, setPrice] = useState("");
  const [closeTo, setCloseTo] = useState<"collateral" | "debt">("collateral");
  const { price: now } = useOraclePrice(ctx.xoxno ? null : ctx.pool, pair.coll?.asset ?? null, pair.debt?.asset ?? null);
  const p = num(price);
  const cc = codeOf(ctx.tokens, pair.coll?.asset);
  const dc = codeOf(ctx.tokens, pair.debt?.asset);
  const flash = flashOk(ctx.poolStatus) || !!ctx.xoxno;
  const problem =
    needPosition(ctx, pair) ??
    (!flash
      ? "This pool has stopped lending; a one-transaction close needs a flash loan."
      : (pair.colls.length > 1 || pair.debts.length > 1) && !ctx.xoxno
        ? "Closing works on one collateral and one debt asset."
        : priceIssue(p, "Enter the price.") ??
          (now != null && mode === "stop" && p >= now
            ? `A stop loss needs a price below the current ${fmtPx(now)}.`
            : now != null && mode === "take" && p <= now
              ? `A take profit needs a price above the current ${fmtPx(now)}.`
              : null));
  return (
    <Panel>
      <PanelTitle icon={<FlagOutlinedIcon />} title="Stop loss / take profit" subtitle="Once, close the whole position when the collateral's price crosses your level." />
      <Segment value={mode} onChange={setMode} options={[{ value: "stop", label: "Stop loss" }, { value: "take", label: "Take profit" }]} />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Field label={`Close when ${cc} is ${mode === "stop" ? "under" : "over"} (${dc})`} value={price} onChange={setPrice} help={`Oracle now: ${fmtPx(now)}`} />
        <Pick label="Close to" value={closeTo} onChange={setCloseTo} options={[{ value: "collateral", label: `${cc} (keep the rest)` }, { value: "debt", label: `${dc} (sell it all)` }]} />
      </Box>
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() => pair.coll && pair.debt && enable(ctx, mode === "stop" ? "Enable stop loss" : "Enable take profit", closePlan({ pool: ctx.pool, coll: pair.coll.asset, debt: pair.debt.asset, price: p, stop: mode === "stop", closeTo }))}
        notes={["Runs once. The guard requires the account to end with no debt; everything else stays in the smart account.", FEE_NOTE]}
      />
    </Panel>
  );
}

// ---------- Collateral switch ----------

export function SwitchPanel({ ctx }: { ctx: StrategyCtx }) {
  const pair = usePair(ctx.pos);
  const [to, setTo] = useState("");
  const [dir, setDir] = useState<"under" | "over">("under");
  const [price, setPrice] = useState("");
  const [amountMode, setAmountMode] = useState<"all" | "part">("all");
  const [amount, setAmount] = useState("");
  const from = pair.coll;
  const targets = [...new Set(ctx.reserves)].filter((r) => r !== from?.asset);
  const toAsset = targets.includes(to) ? to : (targets[0] ?? "");
  const { price: now } = useOraclePrice(ctx.xoxno ? null : ctx.pool, from?.asset ?? null, toAsset || null);
  const p = num(price);
  const dec = from?.decimals ?? 7;
  const base = amountMode === "all" ? "all" : toBase(amount, dec);
  const flash = flashOk(ctx.poolStatus) || !!ctx.xoxno;
  const problem =
    needPosition(ctx, pair, false) ??
    (!flash ? "This pool has stopped lending; a switch needs a flash loan." : !toAsset ? "This market has no other collateral to switch into." : priceIssue(p) ?? (!base || (base !== "all" && BigInt(base) <= BigInt(0)) ? "Enter the amount to switch." : null));
  return (
    <Panel>
      <PanelTitle icon={<SwapHorizRoundedIcon />} title="Collateral switch" subtitle="Once, when a price crosses your level, swap one collateral into another in place." />
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Pick label="Switch out of" value={from?.asset ?? ""} onChange={pair.setC} options={pair.colls.map((l) => ({ value: l.asset, label: codeOf(ctx.tokens, l.asset) }))} />
        <Pick label="Into" value={toAsset} onChange={setTo} options={targets.map((c) => ({ value: c, label: codeOf(ctx.tokens, c) }))} />
        <Pick label={`When ${codeOf(ctx.tokens, from?.asset)} goes`} value={dir} onChange={setDir} options={[{ value: "under", label: "Under" }, { value: "over", label: "Over" }]} />
        <Field label={`Price (${codeOf(ctx.tokens, toAsset)} per ${codeOf(ctx.tokens, from?.asset)})`} value={price} onChange={setPrice} help={`Oracle now: ${fmtPx(now)}`} />
      </Box>
      <Segment value={amountMode} onChange={setAmountMode} options={[{ value: "all", label: "All of it" }, { value: "part", label: "An amount" }]} />
      {amountMode === "part" && <Field label="Amount" value={amount} onChange={setAmount} suffix={codeOf(ctx.tokens, from?.asset)} />}
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() =>
          from &&
          base &&
          enable(ctx, "Enable collateral switch", switchPlan({ pool: ctx.pool, from: from.asset, to: toAsset, price: p, triggerDir: dir === "over" ? "above" : "below", amount: base, held: from.collateralBase, inDebt: (ctx.pos?.legs ?? []).some((l) => l.debt > 0) }))
        }
        notes={[
          `Runs once. The guard pins the source (${codeOf(ctx.tokens, from?.asset)}), caps the amount, requires at least 99% of it to move (no dust switch), and keeps the ratio above ${pct((ctx.pos?.legs ?? []).some((l) => l.debt > 0) ? 1.1 : 1.05)}.`,
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}

// ---------- Limit order / DCA ----------

function useSwapPair(ctx: StrategyCtx) {
  const codes = useMemo(() => [...new Set(ctx.tokens.map((t) => t.code))].sort(), [ctx.tokens]);
  const [sell, setSell] = useState("USDC");
  const [buy, setBuy] = useState("XLM");
  const sellTok = ctx.tokens.find((t) => t.code === sell) ?? null;
  const buyTok = ctx.tokens.find((t) => t.code === buy) ?? null;
  return { codes, sell, setSell, buy, setBuy, sellTok, buyTok };
}

const LIMIT_STRATEGY_OPTIONS: { value: LimitStrategy; label: string }[] = [
  { value: "take_profit", label: "Sell · Take Profit" },
  { value: "stop_loss", label: "Sell · Stop Loss" },
  { value: "buy_dip", label: "Buy · Buy the Dip" },
  { value: "buy_pump", label: "Buy · Buy the Pump" },
  { value: "oco", label: "Combo · One Cancels Other (OCO)" },
  { value: "limit_buy_oco", label: "Combo · Limit Buy → OCO" },
];

const LIMIT_STABLES = new Set(["USDC", "EURC", "PYUSD", "USDT0", "USDGLO"]);

export function LimitPanel({ ctx, hideTitle = false }: { ctx: StrategyCtx; hideTitle?: boolean }) {
  const s = useSwapPair(ctx);
  const [strategy, setStrategy] = useState<LimitStrategy>("buy_dip");
  const isBuy = strategy === "buy_dip" || strategy === "buy_pump" || strategy === "limit_buy_oco";
  const isOco = strategy === "oco";
  const isBracket = strategy === "limit_buy_oco";

  const switchStrategy = (next: LimitStrategy) => {
    const nextIsBuy = next === "buy_dip" || next === "buy_pump" || next === "limit_buy_oco";
    const sellStable = LIMIT_STABLES.has(s.sell);
    const buyStable = LIMIT_STABLES.has(s.buy);
    if (nextIsBuy && !sellStable && buyStable) {
      const prevSell = s.sell;
      s.setSell(s.buy);
      s.setBuy(prevSell);
      setActivationPrice("");
    } else if (!nextIsBuy && sellStable && !buyStable) {
      const prevSell = s.sell;
      s.setSell(s.buy);
      s.setBuy(prevSell);
      setActivationPrice("");
    }
    setStrategy(next);
  };

  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [tpPrice, setTpPrice] = useState("");
  const [slPrice, setSlPrice] = useState("");
  const [slMode, setSlMode] = useState<"fixed" | "trailing">("fixed");
  const [trailPct, setTrailPct] = useState("5");
  const [activationPrice, setActivationPrice] = useState("");
  const [days, setDays] = useState("30");

  const priceBase: "sell" | "buy" = isBuy ? "buy" : "sell";
  const baseTok = priceBase === "buy" ? s.buyTok : s.sellTok;
  const quoteTok = priceBase === "buy" ? s.sellTok : s.buyTok;
  const baseCode = priceBase === "buy" ? s.buy : s.sell;
  const quoteCode = priceBase === "buy" ? s.sell : s.buy;
  const { price: now, loaded } = useOraclePrice(ctx.pool, baseTok?.contract ?? null, quoteTok?.contract ?? null);
  const amountBase = s.sellTok ? toBase(amount, s.sellTok.decimals) : null;
  const p = num(price);
  const tp = num(tpPrice);
  const sl = num(slPrice);
  const trailNum = num(trailPct);
  const actNum = num(activationPrice);
  const isTrailing = strategy === "stop_loss" && slMode === "trailing";
  const d = num(days);

  const dir: "below" | "above" = strategy === "take_profit" || strategy === "buy_pump" ? "above" : "below";

  let priceProblem: string | null = null;
  if (isOco) {
    priceProblem =
      priceIssue(tp, "Enter the take profit price.") ??
      priceIssue(sl, "Enter the stop loss price.") ??
      (!(tp > sl)
        ? "Take profit price must be above stop loss price."
        : now != null && tp <= now
          ? `Take profit must be above ${fmtPx(now)}.`
          : now != null && sl >= now
            ? `Stop loss must be below ${fmtPx(now)}.`
            : null);
  } else if (isBracket) {
    priceProblem =
      priceIssue(p, "Enter the entry limit buy price.") ??
      priceIssue(tp, "Enter the take profit exit price.") ??
      priceIssue(sl, "Enter the stop loss exit price.") ??
      (!(sl < p && p < tp)
        ? "Prices must satisfy Stop Loss < Entry < Take Profit."
        : now != null && p >= now
          ? `Entry buy price must be below ${fmtPx(now)}.`
          : null);
  } else if (isTrailing) {
    priceProblem =
      !(trailNum >= 0.5 && trailNum <= 90)
        ? "Trail distance must be between 0.5% and 90%."
        : activationPrice.trim()
          ? priceIssue(actNum, "Enter a valid activation price.") ??
            (now != null && actNum <= now ? `Activation price must be above ${fmtPx(now)}.` : null)
          : null;
  } else {
    priceProblem =
      priceIssue(p, "Enter the limit price.") ??
      (now != null && dir === "above" && p <= now
        ? `Trigger price must be above ${fmtPx(now)}.`
        : now != null && dir === "below" && p >= now
          ? `Trigger price must be below ${fmtPx(now)}.`
          : null);
  }

  const problem =
    ctx.xoxno
      ? "Pick a Blend market above to price the order (limit orders don't use XOXNO)."
      : !s.sellTok || !s.buyTok || s.sell === s.buy
        ? "Pick two different tokens."
        : loaded && now == null
          ? "The market's oracle doesn't price this pair."
          : !amountBase || BigInt(amountBase) <= BigInt(0)
            ? "Enter how much to sell."
            : priceProblem ??
              (!(d > 0 && d <= 180)
                ? "Expiry between 1 and 180 days."
                : ctx.ledger == null
                  ? "Loading current ledger…"
                  : null);

  const validUntil = ctx.ledger != null ? ctx.ledger + Math.round((d * 86_400) / 5) : null;
  const expiresAt = Date.now() + d * 86_400_000;
  const buildPlan = () => {
    if (ctx.ledger == null || validUntil == null || !s.sellTok || !s.buyTok || !amountBase) return null;
    if (strategy === "oco") {
      return limitOcoPlan({ pool: ctx.pool, sell: s.sellTok, buy: s.buyTok, amount: amountBase, tpPrice: tp, slPrice: sl, validUntil, expiresAt });
    }
    if (strategy === "limit_buy_oco") {
      return limitBuyOcoPlan({ pool: ctx.pool, quote: s.sellTok, base: s.buyTok, amount: amountBase, entryPrice: p, tpPrice: tp, slPrice: sl, validUntil, expiresAt });
    }
    if (isTrailing) {
      return trailingStopPlan({
        pool: ctx.pool,
        sell: s.sellTok,
        buy: s.buyTok,
        amount: amountBase,
        trailingBps: Math.round(trailNum * 100),
        activationPrice: activationPrice.trim() && actNum > 0 ? actNum : null,
        validUntil,
        expiresAt,
      });
    }
    return limitPlan({
      pool: ctx.pool,
      sell: s.sellTok,
      buy: s.buyTok,
      amount: amountBase,
      price: p,
      triggerDir: dir,
      priceBase,
      strategy,
      validUntil,
      expiresAt,
    });
  };
  const favorable = (priceBase === "buy" && dir === "below") || (priceBase === "sell" && dir === "above");
  const ruleNote =
    strategy === "oco"
      ? `Installs 2 Swap rules on ${s.sell} (${s.buy} target): Take Profit above ${tpPrice || "TP"} and Stop Loss below ${slPrice || "SL"}. Filling one cancels the other. Expires after ${d || "—"} days.`
      : strategy === "limit_buy_oco"
        ? `Installs 3 Swap rules: Limit Buy ${s.buy} below ${price || "entry"}, then automatic Take Profit (${tpPrice || "TP"}) & Stop Loss (${slPrice || "SL"}) exits once filled. Expires after ${d || "—"} days.`
        : isTrailing
          ? `Installs 1 Swap rule with keeper-tracked ${trailPct || "5"}% peak watermark ratcheting${activationPrice.trim() ? ` (activates ≥ ${activationPrice} ${quoteCode})` : ""}. Enforces a ≤ 3% live Blend oracle floor on-chain and expires after ${d || "—"} days.`
          : `The guard lets the keeper sell only ${s.sell} for ${s.buy} when ${baseCode} is ${dir === "below" ? "under" : "over"} ${price || "your price"} ${quoteCode}, at most your total, and at least ${favorable ? "your price" : "1.5% below the trigger price"} after fees. The rule expires on chain after ${d || "—"} days.`;

  return (
    <Panel>
      {!hideTitle && (
        <PanelTitle icon={<SellOutlinedIcon />} title="Limit order" subtitle="Sell, buy dips/breakouts, or place OCO & bracket orders from the smart account." />
      )}
      {strategy === "stop_loss" && (
        <Segment
          value={slMode}
          onChange={setSlMode}
          options={[
            { value: "fixed", label: "Fixed price" },
            { value: "trailing", label: "Trailing %" },
          ]}
        />
      )}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Pick label="Strategy" value={strategy} onChange={(v) => switchStrategy(v as LimitStrategy)} options={LIMIT_STRATEGY_OPTIONS} />
        <Pick
          label="Sell"
          value={s.sell}
          onChange={(v) => {
            s.setSell(v);
            setActivationPrice("");
          }}
          options={s.codes.map((c) => ({ value: c, label: c }))}
        />
        <Pick
          label="Buy"
          value={s.buy}
          onChange={(v) => {
            s.setBuy(v);
            setActivationPrice("");
          }}
          options={s.codes.map((c) => ({ value: c, label: c }))}
        />
        <Field label="Total to sell" value={amount} onChange={setAmount} suffix={s.sell} />
        {!isOco && !isTrailing && (
          <Field
            label={isBracket ? `Entry buy price (${quoteCode} per ${baseCode})` : `Trigger price (${quoteCode} per ${baseCode})`}
            value={price}
            onChange={setPrice}
            help={`Oracle now: ${fmtPx(now)} · triggers ${dir}`}
          />
        )}
        {isTrailing && (
          <>
            <Field label="Trail distance (%)" value={trailPct} onChange={setTrailPct} suffix="%" help={`Oracle now: ${fmtPx(now)} · 0.5%–90%`} />
            <Field
              label={`Activation price (${quoteCode} per ${baseCode}, optional)`}
              value={activationPrice}
              onChange={setActivationPrice}
              placeholder="Immediate"
              help="Leave blank to start trailing immediately"
            />
          </>
        )}
        {(isOco || isBracket) && (
          <>
            <Field label={`Take profit (${quoteCode} per ${baseCode})`} value={tpPrice} onChange={setTpPrice} help={`Triggers above · now ${fmtPx(now)}`} />
            <Field label={`Stop loss (${quoteCode} per ${baseCode})`} value={slPrice} onChange={setSlPrice} help="Triggers below · 1.5% buffer" />
          </>
        )}
        <Field label="Expires after" value={days} onChange={setDays} suffix="days" />
      </Box>
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() => {
          const plan = buildPlan();
          if (plan)
            enable(
              ctx,
              isTrailing ? "Enable trailing stop loss" : `Enable ${LIMIT_STRATEGY_OPTIONS.find((x) => x.value === strategy)?.label ?? "limit order"}`,
              plan,
            );
        }}
        notes={[ruleNote, FEE_NOTE]}
      />
    </Panel>
  );
}

export function DcaPanel({ ctx, hideTitle = false }: { ctx: StrategyCtx; hideTitle?: boolean }) {
  const s = useSwapPair(ctx);
  const [amount, setAmount] = useState("");
  const [fill, setFill] = useState("");
  const [days, setDays] = useState("1");
  const { price: now, loaded } = useOraclePrice(ctx.pool, s.sellTok?.contract ?? null, s.buyTok?.contract ?? null);
  const amountBase = s.sellTok ? toBase(amount, s.sellTok.decimals) : null;
  const fillBase = s.sellTok ? toBase(fill || amount, s.sellTok.decimals) : null;
  const interval = Math.round(num(days) * 86_400);
  const problem =
    ctx.xoxno
      ? "Pick a Blend market above to price the runs (DCA doesn't use XOXNO)."
      : !s.sellTok || !s.buyTok || s.sell === s.buy
        ? "Pick two different tokens."
        : loaded && now == null
          ? "The market's oracle doesn't price this pair, so there is no floor to protect each run."
          : !amountBase || BigInt(amountBase) <= BigInt(0)
            ? "Enter the total budget."
            : !fillBase || BigInt(fillBase) <= BigInt(0) || BigInt(fillBase) > BigInt(amountBase)
              ? "Enter how much each run sells (at most the budget)."
              : !(interval >= 3600)
                ? "Run at most once an hour."
                : ctx.ledger == null
                  ? "Loading current ledger…"
                  : null;
  const buildPlan = () =>
    ctx.ledger != null && s.sellTok && s.buyTok && amountBase && fillBase
      ? dcaPlan({ pool: ctx.pool, sell: s.sellTok, buy: s.buyTok, amount: amountBase, fill: fillBase, intervalSec: interval })
      : null;
  return (
    <Panel>
      {!hideTitle && (
        <PanelTitle icon={<ScheduleRoundedIcon />} title="DCA" subtitle="Buy on a schedule from the smart account: a fixed amount every interval, until the budget is spent." />
      )}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: "0.75rem" }}>
        <Pick label="Sell" value={s.sell} onChange={s.setSell} options={s.codes.map((c) => ({ value: c, label: c }))} />
        <Pick label="Buy" value={s.buy} onChange={s.setBuy} options={s.codes.map((c) => ({ value: c, label: c }))} />
        <Field label="Total budget" value={amount} onChange={setAmount} suffix={s.sell} />
        <Field label="Each run sells" value={fill} onChange={setFill} suffix={s.sell} placeholder={amount || "0"} />
        <Field label="Run every" value={days} onChange={setDays} suffix="days" />
      </Box>
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() => {
          const plan = buildPlan();
          if (plan) enable(ctx, "Enable DCA", plan);
        }}
        notes={[
          "Each run is capped at your per-run amount, spaced by an on-chain cooldown, and must return at least the oracle value of what it sells minus 1.5% (no sandwiching).",
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}

// ---------- Aqua LP ----------

type AquaInfo = { tokens: string[]; share: string; shares: string; pendingAqua: string; oracle: string; aqua: string };

export function LpPanel({ ctx }: { ctx: StrategyCtx }) {
  const [mode, setMode] = useState<"compound" | "exit">("compound");
  const [pool, setPool] = useState("");
  const [info, setInfo] = useState<AquaInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [minUsd, setMinUsd] = useState("5");
  const [base, setBase] = useState("");
  const [dir, setDir] = useState<"under" | "over">("under");
  const [price, setPrice] = useState("");
  const valid = /^C[A-Z2-7]{55}$/.test(pool);
  useEffect(() => {
    setInfo(null);
    setErr(null);
    if (!valid) return;
    let dead = false;
    apiFetch(`/api/automation/aqua?pool=${pool}&account=${ctx.account}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (dead) return;
        if (d?.ok) setInfo(d as AquaInfo);
        else setErr(String(d?.error ?? "Not an Aqua pool."));
      })
      .catch(() => !dead && setErr("Could not read the pool."));
    return () => {
      dead = true;
    };
  }, [pool, valid, ctx.account]);
  const baseTok = base && info?.tokens.includes(base) ? base : (info?.tokens[0] ?? "");
  const quoteTok = info?.tokens.find((t) => t !== baseTok) ?? "";
  const problem =
    ctx.network === "testnet"
      ? "Aqua is mainnet only."
      : !valid
        ? "Paste the Aqua pool's contract address."
        : err ?? (!info ? "Reading the pool…" : BigInt(info.shares || "0") <= BigInt(0) ? "This smart account has no liquidity in this pool." : mode === "compound" ? (!(num(minUsd) >= 1) ? "Compound once at least $1 of AQUA is pending." : null) : !(num(price) > 0) ? "Enter the stop price." : null);
  return (
    <Panel>
      <PanelTitle icon={<WaterOutlinedIcon />} title="Aqua liquidity" subtitle="Auto-compound AQUA rewards back into the pool, or exit the pool once a price crosses your stop." />
      <Segment value={mode} onChange={setMode} options={[{ value: "compound", label: "Auto-compound" }, { value: "exit", label: "LP stop loss" }]} />
      <TextInput label="Aqua pool (contract address)" value={pool} onChange={setPool} placeholder="C…" />
      {info && (
        <Inset>
          <Row label="Pool tokens" value={info.tokens.map((t) => codeOf(ctx.tokens, t)).join(" / ")} />
          <Row label="Your shares" value={(Number(info.shares) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 4 })} />
          <Row label="Pending AQUA" value={(Number(info.pendingAqua) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 2 })} />
        </Inset>
      )}
      {mode === "compound" ? (
        <Field label="Compound once pending rewards are worth" value={minUsd} onChange={setMinUsd} suffix="USD" />
      ) : (
        info && (
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr 1fr" }, gap: "0.75rem" }}>
            <Pick label="Price of" value={baseTok} onChange={setBase} options={info.tokens.map((t) => ({ value: t, label: codeOf(ctx.tokens, t) }))} />
            <Pick label="Goes" value={dir} onChange={setDir} options={[{ value: "under", label: "Under" }, { value: "over", label: "Over" }]} />
            <Field label={`Price (${codeOf(ctx.tokens, quoteTok)})`} value={price} onChange={setPrice} />
          </Box>
        )
      )}
      <EnableBar
        problem={problem}
        disabled={ctx.disabled}
        onClick={() =>
          info &&
          enable(
            ctx,
            mode === "compound" ? "Enable auto-compound" : "Enable LP stop loss",
            mode === "compound"
              ? compoundPlan({ pool, oracle: info.oracle, aqua: info.aqua, tokens: info.tokens, minRewardUsd: num(minUsd) })
              : lpExitPlan({ pool, oracle: info.oracle, share: info.share, base: baseTok, quote: quoteTok, price: num(price), over: dir === "over" }),
          )
        }
        notes={[
          mode === "compound"
            ? "At most once an hour. The guard lets the keeper claim, sell only what was just claimed, and deposit only what the account gained — your shares must grow."
            : "Runs once. The guard requires every share out at no less than the pool's pro-rata amounts minus 1.5%.",
          FEE_NOTE,
        ]}
      />
    </Panel>
  );
}
