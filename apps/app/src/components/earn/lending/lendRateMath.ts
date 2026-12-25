// Pure financial math for Seidar's Supply, Borrow, and Multiply detail views:
// - 3-slope live interest rate curves (Blend/Precept & XOXNO)
// - Leverage payoff, health factor, and liquidation price curves
// - Before -> after position health & liquidation simulation (including multi-asset Blend pool margin)
// - Canonical + backwards-compatible URL route resolution

import { blndApr, type BlendPoolInfo, type Market, type RateModel, type UserLeg } from "../lendData";
import { MIN_HEALTH, leverageSpokes, maxLeverage, type LevSide } from "../leverage";

export type DetailMode = "supply" | "borrow" | "multiply";

export type RateCurvePoint = {
  /** Utilization 0..100 (%). */
  uPct: number;
  /** Annualized Supply APY (%). */
  supplyApy: number;
  /** Annualized Borrow APY (%). */
  borrowApy: number;
};

/** Evaluate on-chain 3-slope interest rate model at utilization u in [0, 1]. Returns APY percentages. */
export function evalRateCurve(model: RateModel, uRaw: number): { supplyApy: number; borrowApy: number } {
  const u = Math.max(0, Math.min(1, uRaw));
  if (model.kind === "xoxno") {
    const { midUtil, optimalUtil, maxUtil, baseRate, maxRate, slope1, slope2, slope3, reserveFactor } = model;
    let bor = baseRate;
    if (u <= 0) {
      bor = baseRate;
    } else if (midUtil > 0 && u <= midUtil) {
      bor = baseRate + slope1 * (u / midUtil);
    } else if (optimalUtil > midUtil && u <= optimalUtil) {
      bor = baseRate + slope1 + slope2 * ((u - midUtil) / (optimalUtil - midUtil));
    } else {
      const excess = maxUtil > optimalUtil ? Math.min(1, (u - optimalUtil) / (maxUtil - optimalUtil)) : 1;
      bor = baseRate + slope1 + slope2 + slope3 * excess;
    }
    if (maxRate > 0 && bor > maxRate) bor = maxRate;
    const sup = bor * u * Math.max(0, 1 - reserveFactor);
    return {
      supplyApy: Number.isFinite(sup) ? sup * 100 : 0,
      borrowApy: Number.isFinite(bor) ? bor * 100 : 0,
    };
  }

  // Blend v2 & Templar Precept 3-slope model (matches computePreceptRates & Blend SDK).
  const { targetUtil, rBase, rOne, rTwo, rThree, irMod, backstopRate } = model;
  let borApr: number;
  if (u <= targetUtil) {
    const frac = targetUtil > 0 ? u / targetUtil : 0;
    borApr = (rBase + rOne * frac) * irMod;
  } else if (u <= 0.95) {
    const span = Math.max(0.01, 0.95 - targetUtil);
    borApr = (rBase + rOne + rTwo * ((u - targetUtil) / span)) * irMod;
  } else {
    const excess = (u - 0.95) / 0.05;
    borApr = (rBase + rOne + rTwo) * irMod + rThree * excess;
  }
  const supApr = borApr * u * Math.max(0, 1 - backstopRate);
  return {
    supplyApy: Number.isFinite(supApr) ? supApr * 100 : 0,
    borrowApy: Number.isFinite(borApr) ? borApr * 100 : 0,
  };
}

/** Generate smooth utilization curve from 0% to 100%, always including the kink point. */
export function buildRateCurveSeries(model: RateModel, steps = 50): RateCurvePoint[] {
  const kink = model.kind === "xoxno" ? model.optimalUtil : model.targetUtil;
  const us = new Set<number>();
  for (let i = 0; i <= steps; i++) us.add(Number((i / steps).toFixed(4)));
  if (kink > 0 && kink < 1) us.add(Number(kink.toFixed(4)));
  if (model.kind === "blend") us.add(0.95);
  if (model.kind === "xoxno" && model.midUtil > 0 && model.midUtil < 1) us.add(Number(model.midUtil.toFixed(4)));
  return [...us]
    .sort((a, b) => a - b)
    .map((u) => {
      const { supplyApy, borrowApy } = evalRateCurve(model, u);
      return { uPct: u * 100, supplyApy, borrowApy };
    });
}

export function rateModelKinkPct(model: RateModel): number {
  return (model.kind === "xoxno" ? model.optimalUtil : model.targetUtil) * 100;
}

export type LeveragePoint = {
  L: number;
  netApy: number;
  health: number | null;
  liqPrice: number | null;
  liqMovePct: number | null;
};

/** Pair LTV (0..1) and Liquidation Threshold (0..1) for a (collateral, debt) pair. */
export function pairRiskFactors(
  coll: Market,
  debt: Market,
  spokeId?: number | null,
): { ltv: number; liqThreshold: number; spokeId: number | null } {
  if (coll.protocol === "blend" || coll.protocol === "precept") {
    const cf = (coll.ltvPct ?? 0) / 100;
    const lf = debt.lFactor != null && debt.lFactor > 0 ? debt.lFactor : 1;
    const eff = cf * lf;
    return { ltv: eff, liqThreshold: eff, spokeId: null };
  }
  const cSpokes = coll.xoxno?.spokes ?? [];
  const dSpokes = debt.xoxno?.spokes ?? [];
  const eligible = cSpokes.filter(
    (cs) =>
      cs.canBeCollateral !== false &&
      cs.ltvBps > 0 &&
      dSpokes.some((ds) => ds.spokeId === cs.spokeId && ds.canBorrow),
  );
  const picked =
    (spokeId != null ? eligible.find((s) => s.spokeId === spokeId) : null) ??
    [...eligible].sort((a, b) => b.ltvBps - a.ltvBps)[0] ??
    null;
  if (!picked) return { ltv: 0, liqThreshold: 0, spokeId: null };
  const ltv = picked.ltvBps / 10_000;
  const liq = picked.liquidationThresholdBps && picked.liquidationThresholdBps > 0 ? picked.liquidationThresholdBps / 10_000 : ltv;
  return { ltv, liqThreshold: liq, spokeId: picked.spokeId };
}

/** Effective supply & borrow APYs including Blend BLND rewards (in %). */
export function effectiveRates(m: Market, blndPx: number | null) {
  const supBlnd = blndApr(m, "supply", blndPx);
  const borBlnd = blndApr(m, "borrow", blndPx);
  const effSupplyApy = m.supplyApy != null ? m.supplyApy + (supBlnd ?? 0) : null;
  const effBorrowApy = m.borrowApy != null ? Math.max(0, m.borrowApy - (borBlnd ?? 0)) : null;
  return { effSupplyApy, effBorrowApy, supBlnd, borBlnd };
}

/** Evaluate Net APY, health factor, and liquidation price (C/D ratio) for a given leverage multiple L >= 1. */
export function evalLeveragePoint(
  coll: Market,
  debt: Market,
  pairLtv: number,
  liqThreshold: number,
  blndPx: number | null,
  L: number,
  side: LevSide = "long",
): LeveragePoint {
  const cRates = effectiveRates(coll, blndPx);
  const dRates = effectiveRates(debt, blndPx);
  const sup = cRates.effSupplyApy ?? 0;
  const bor = dRates.effBorrowApy ?? 0;
  const netApy = sup * L - bor * (L - 1);
  const health = L > 1.0001 && pairLtv > 0 ? (pairLtv * L) / (L - 1) : null;

  // Liquidation happens when (collValue * liqThreshold) / debtValue = 1.
  // For Long (collateral is base, debt is quote): ratio C/D falls to (L-1)/(L * liqThreshold) of entry price.
  // For Short (debt is base, collateral is quote): ratio D/C rises to (L * liqThreshold)/(L-1) of entry price.
  let liqPrice: number | null = null;
  let liqMovePct: number | null = null;
  const pc = coll.priceUsd ?? null;
  const pd = debt.priceUsd ?? null;
  if (L > 1.0001 && liqThreshold > 0 && pc && pd && pc > 0 && pd > 0) {
    if (side === "long") {
      const curRatio = pc / pd;
      const mult = (L - 1) / (L * liqThreshold);
      liqPrice = curRatio * mult;
      liqMovePct = (mult - 1) * 100; // negative (drop %)
    } else {
      const curRatio = pd / pc; // price of shorted asset in collateral terms
      const mult = (L * liqThreshold) / (L - 1);
      liqPrice = curRatio * mult;
      liqMovePct = (mult - 1) * 100; // positive (rise %)
    }
  }
  return { L, netApy, health, liqPrice, liqMovePct };
}

export function buildLeverageCurveSeries(
  coll: Market,
  debt: Market,
  pairLtv: number,
  liqThreshold: number,
  blndPx: number | null,
  side: LevSide = "long",
  steps = 40,
): LeveragePoint[] {
  const maxL = Math.max(1.1, maxLeverage(pairLtv));
  const out: LeveragePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const L = 1 + (i / steps) * (maxL - 1);
    out.push(evalLeveragePoint(coll, debt, pairLtv, liqThreshold, blndPx, L, side));
  }
  return out;
}

export type BorrowHealthSim = {
  collPostedTokens: number;
  collPostedUsd: number;
  debtOwedTokens: number;
  debtOwedUsd: number;
  otherCollUsd: number;
  otherDebtUsd: number;
  healthBefore: number | null;
  healthAfter: number | null;
  ltvBeforePct: number;
  ltvAfterPct: number;
  /** C/D price ratio at which position liquidates (when collateral price drops). */
  liqPriceBefore: number | null;
  liqPriceAfter: number | null;
  liqMoveAfterPct: number | null;
  /** Safe additional debt borrowable in tokens at SAFE_HEALTH = 1.10 given added collateral. */
  maxBorrowTokens: number;
  maxBorrowUsd: number;
};

export const SAFE_BORROW_HEALTH = 1.1;

/**
 * Exact before -> after simulation for Borrow / Repay / Supply / Withdraw across Blend, Precept, and XOXNO.
 * Accounts for multi-asset pool margin on Blend and multi-leg accounts on XOXNO.
 */
export function computeBorrowHealthSim(params: {
  coll: Market;
  debt: Market;
  poolMarkets: Market[];
  legs: UserLeg[];
  poolInfo?: BlendPoolInfo | null;
  spokeId?: number | null;
  deltaCollTokens?: number; // +deposit, -withdraw
  deltaDebtTokens?: number; // +borrow, -repay
}): BorrowHealthSim {
  const { coll, debt, poolMarkets, legs, poolInfo, spokeId } = params;
  const dColl = params.deltaCollTokens ?? 0;
  const dDebt = params.deltaDebtTokens ?? 0;
  const { ltv, liqThreshold } = pairRiskFactors(coll, debt, spokeId);
  const pc = coll.priceUsd ?? 0;
  const pd = debt.priceUsd ?? 0;

  const collLeg = legs.find((l) => l.contract === coll.contract);
  const debtLeg = legs.find((l) => l.contract === debt.contract);
  const collPostedTokens = collLeg?.supplied ?? 0;
  const collPostedUsd = collLeg?.suppliedUsd ?? collPostedTokens * pc;
  const debtOwedTokens = debtLeg?.borrowed ?? 0;
  const debtOwedUsd = debtLeg?.borrowedUsd ?? debtOwedTokens * pd;

  let otherCollUsd = 0;
  let otherDebtUsd = 0;
  let effCollBefore = 0;
  let effDebtBefore = 0;

  if (coll.protocol === "blend" || coll.protocol === "precept") {
    if (poolInfo?.effCollateralUsd != null && poolInfo?.effDebtUsd != null) {
      effCollBefore = poolInfo.effCollateralUsd;
      effDebtBefore = poolInfo.effDebtUsd;
    } else {
      for (const l of legs) {
        const mk = poolMarkets.find((x) => x.contract === l.contract);
        const cf = (mk?.ltvPct ?? 0) / 100;
        const lf = mk?.lFactor && mk.lFactor > 0 ? mk.lFactor : 1;
        effCollBefore += l.suppliedUsd * cf;
        effDebtBefore += l.borrowedUsd / lf;
      }
    }
    for (const l of legs) {
      if (l.contract !== coll.contract) otherCollUsd += l.suppliedUsd;
      if (l.contract !== debt.contract) otherDebtUsd += l.borrowedUsd;
    }
  } else {
    for (const l of legs) {
      const mk = poolMarkets.find((x) => x.contract === l.contract);
      const sp = mk?.xoxno?.spokes.find((s) => (spokeId ? s.spokeId === spokeId : s.canBeCollateral !== false && s.ltvBps > 0));
      const liq = sp?.liquidationThresholdBps ? sp.liquidationThresholdBps / 10_000 : sp ? sp.ltvBps / 10_000 : liqThreshold;
      effCollBefore += l.suppliedUsd * liq;
      effDebtBefore += l.borrowedUsd;
      if (l.contract !== coll.contract) otherCollUsd += l.suppliedUsd;
      if (l.contract !== debt.contract) otherDebtUsd += l.borrowedUsd;
    }
  }

  const cFactorForDelta = coll.protocol === "xoxno" ? liqThreshold : (coll.ltvPct ?? 0) / 100;
  const dFactorForDelta = coll.protocol === "xoxno" ? 1 : debt.lFactor && debt.lFactor > 0 ? debt.lFactor : 1;

  const deltaCollUsd = dColl * pc;
  const deltaDebtUsd = dDebt * pd;
  const effCollAfter = Math.max(0, effCollBefore + deltaCollUsd * cFactorForDelta);
  const effDebtAfter = Math.max(0, effDebtBefore + deltaDebtUsd / dFactorForDelta);

  const healthBefore = effDebtBefore > 1e-6 ? effCollBefore / effDebtBefore : null;
  const healthAfter = effDebtAfter > 1e-6 ? effCollAfter / effDebtAfter : null;

  const totalCollBefore = collPostedUsd + otherCollUsd;
  const totalDebtBefore = debtOwedUsd + otherDebtUsd;
  const totalCollAfter = Math.max(0, totalCollBefore + deltaCollUsd);
  const totalDebtAfter = Math.max(0, totalDebtBefore + deltaDebtUsd);

  const ltvBeforePct = totalCollBefore > 0 ? (totalDebtBefore / totalCollBefore) * 100 : 0;
  const ltvAfterPct = totalCollAfter > 0 ? (totalDebtAfter / totalCollAfter) * 100 : 0;

  // Liquidation price of collateral in debt terms (C/D ratio):
  // Liquidates when effColl(C_price) = effDebt -> (collTokens * C_px * cFactor + otherEffColl) = effDebt
  const calcLiqPrice = (collTok: number, effDebt: number, otherEffColl: number) => {
    if (!(collTok > 0) || !(effDebt > 0) || !(cFactorForDelta > 0) || !(pd > 0)) return null;
    const neededCollUsd = (effDebt - otherEffColl) / cFactorForDelta;
    if (neededCollUsd <= 0) return 0;
    const neededCollPxUsd = neededCollUsd / collTok;
    return neededCollPxUsd / pd;
  };
  const otherEffColl = Math.max(0, effCollBefore - collPostedUsd * cFactorForDelta);
  const liqPriceBefore = calcLiqPrice(collPostedTokens, effDebtBefore, otherEffColl);
  const collAfterTokens = Math.max(0, collPostedTokens + dColl);
  const liqPriceAfter = calcLiqPrice(collAfterTokens, effDebtAfter, otherEffColl);
  const curRatio = pc > 0 && pd > 0 ? pc / pd : null;
  const liqMoveAfterPct =
    liqPriceAfter != null && curRatio != null && curRatio > 0 ? ((liqPriceAfter - curRatio) / curRatio) * 100 : null;

  // Safe max additional borrow at SAFE_BORROW_HEALTH = 1.10 (and using LTV for borrow power on XOXNO)
  const borrowPowerFactor = coll.protocol === "xoxno" ? ltv : cFactorForDelta;
  const borrowPowerCollAfter = Math.max(0, otherEffColl + collAfterTokens * pc * borrowPowerFactor);
  const maxEffDebtRoom = Math.max(0, borrowPowerCollAfter / SAFE_BORROW_HEALTH - effDebtBefore);
  const maxBorrowUsdRaw = maxEffDebtRoom * dFactorForDelta;
  const maxBorrowUsd = Math.max(0, Math.min(maxBorrowUsdRaw, debt.availableUsd));
  const maxBorrowTokens = pd > 0 ? maxBorrowUsd / pd : 0;

  return {
    collPostedTokens,
    collPostedUsd,
    debtOwedTokens,
    debtOwedUsd,
    otherCollUsd,
    otherDebtUsd,
    healthBefore,
    healthAfter,
    ltvBeforePct,
    ltvAfterPct,
    liqPriceBefore,
    liqPriceAfter,
    liqMoveAfterPct,
    maxBorrowTokens,
    maxBorrowUsd,
  };
}

export type ResolvedLendingRoute = {
  mode: DetailMode;
  initialAction: string;
  primary: Market | null;
  collateral: Market | null;
  debt: Market | null;
  side: LevSide;
  spokeId: number | null;
  accountId: string | null;
};

/** Resolve canonical & legacy URL search params into a clean mode + active asset/pair. */
export function resolveLendingRoute(
  params: {
    mode?: string | null;
    action?: string | null;
    protocol?: string | null;
    pool?: string | null;
    asset?: string | null;
    collateral?: string | null;
    debt?: string | null;
    side?: string | null;
    spoke?: string | null;
    account?: string | null;
  },
  allMarkets: Market[],
  poolMarkets: Market[],
): ResolvedLendingRoute {
  const rawMode = (params.mode ?? "").toLowerCase();
  const rawAction = (params.action ?? "").toLowerCase();

  let mode: DetailMode = "supply";
  let initialAction = "supply";
  if (rawMode === "borrow" || rawMode === "repay") {
    mode = "borrow";
    initialAction = rawMode === "repay" || rawAction === "repay" ? "repay" : "borrow";
  } else if (rawMode === "multiply" || rawMode === "leverage" || rawMode === "close") {
    mode = "multiply";
    initialAction = rawMode === "close" || rawAction === "close" ? "close" : "multiply";
  } else {
    mode = "supply";
    initialAction = rawMode === "withdraw" || rawAction === "withdraw" ? "withdraw" : "supply";
  }

  const side: LevSide = params.side === "short" ? "short" : "long";
  const spokeId = params.spoke && /^\d+$/.test(params.spoke) ? Number(params.spoke) : null;
  const accountId = params.account && /^\d+$/.test(params.account) ? params.account : null;

  const findIn = (list: Market[], id: string | null | undefined): Market | null => {
    if (!id) return null;
    const up = id.toUpperCase();
    return list.find((m) => m.contract === id) ?? list.find((m) => m.code.toUpperCase() === up) ?? null;
  };

  const protoMarkets = params.protocol ? allMarkets.filter((m) => m.protocol === params.protocol) : poolMarkets;
  const lookup = (id: string | null | undefined) => findIn(poolMarkets, id) ?? findIn(protoMarkets, id);

  const byAsset = lookup(params.asset);
  const byColl = lookup(params.collateral);
  const byDebt = lookup(params.debt);

  if (mode === "supply") {
    const primary = byAsset ?? byColl ?? poolMarkets[0] ?? null;
    return { mode, initialAction, primary, collateral: null, debt: null, side, spokeId, accountId };
  }

  // Pair resolution for Borrow & Multiply:
  if (mode === "borrow") {
    let collateral = byColl;
    let debt = byDebt;
    if (!collateral && !debt && byAsset) {
      // Legacy ?asset=X&mode=borrow: if X is borrowable and not solely collateral, treat as debt and pick best collateral.
      if (byAsset.canBorrow && !byAsset.canCollateral) {
        debt = byAsset;
      } else if (byAsset.canCollateral && !byAsset.canBorrow) {
        collateral = byAsset;
      } else {
        debt = byAsset;
      }
    }
    if (collateral && !debt) {
      const peers = eligibleBorrowDebts(collateral, allMarkets);
      debt = peers.find((x) => x.code === "USDC") ?? peers[0] ?? null;
    } else if (debt && !collateral) {
      const peers = eligibleBorrowCollaterals(debt, allMarkets);
      collateral = peers[0] ?? null;
    } else if (!collateral && !debt) {
      collateral = poolMarkets.find((m) => m.canCollateral && eligibleBorrowDebts(m, allMarkets).length > 0) ?? poolMarkets[0] ?? null;
      if (collateral) {
        const peers = eligibleBorrowDebts(collateral, allMarkets);
        debt = peers.find((x) => x.code === "USDC") ?? peers[0] ?? null;
      }
    }
    const resolvedSpoke = collateral && debt ? pairRiskFactors(collateral, debt, spokeId).spokeId : spokeId;
    return { mode, initialAction, primary: collateral ?? debt, collateral, debt, side, spokeId: resolvedSpoke, accountId };
  }

  // Multiply pair resolution:
  let collateral = byColl;
  let debt = byDebt;
  if (!collateral && !debt && byAsset) {
    const spokes = leverageSpokes(byAsset, allMarkets, side);
    const other = spokes[0]?.options.find((x) => x.code === "USDC") ?? spokes[0]?.options[0] ?? null;
    if (side === "long") {
      collateral = byAsset;
      debt = other;
    } else {
      collateral = other;
      debt = byAsset;
    }
  } else if (collateral && !debt) {
    const spokes = leverageSpokes(collateral, allMarkets, "long");
    debt = spokes[0]?.options.find((x) => x.code === "USDC") ?? spokes[0]?.options[0] ?? null;
  } else if (debt && !collateral) {
    const spokes = leverageSpokes(debt, allMarkets, "short");
    collateral = spokes[0]?.options.find((x) => x.code === "USDC") ?? spokes[0]?.options[0] ?? null;
  } else if (!collateral && !debt) {
    collateral = poolMarkets.find((m) => leverageSpokes(m, allMarkets, "long").length > 0) ?? poolMarkets[0] ?? null;
    if (collateral) {
      const spokes = leverageSpokes(collateral, allMarkets, "long");
      debt = spokes[0]?.options.find((x) => x.code === "USDC") ?? spokes[0]?.options[0] ?? null;
    }
  }
  const resolvedSpoke = collateral && debt ? pairRiskFactors(collateral, debt, spokeId).spokeId : spokeId;
  return { mode, initialAction, primary: side === "long" ? (collateral ?? debt) : (debt ?? collateral), collateral, debt, side, spokeId: resolvedSpoke, accountId };
}

/** Borrowable debt markets eligible for a given collateral market. */
export function eligibleBorrowDebts(coll: Market, allMarkets: Market[]): Market[] {
  if (!coll.canCollateral) return [];
  if (coll.protocol === "blend" || coll.protocol === "precept") {
    return allMarkets
      .filter((x) => x.protocol === coll.protocol && x.pool === coll.pool && x.contract !== coll.contract && x.canBorrow)
      .sort((a, b) => b.availableUsd - a.availableUsd);
  }
  const cSpokes = new Set((coll.xoxno?.spokes ?? []).filter((s) => s.canBeCollateral !== false && s.ltvBps > 0).map((s) => s.spokeId));
  return allMarkets
    .filter(
      (x) =>
        x.protocol === "xoxno" &&
        x.contract !== coll.contract &&
        x.canBorrow &&
        (x.xoxno?.spokes ?? []).some((s) => s.canBorrow && cSpokes.has(s.spokeId)),
    )
    .sort((a, b) => b.availableUsd - a.availableUsd);
}

/** Collateral markets eligible to borrow a given debt market. */
export function eligibleBorrowCollaterals(debt: Market, allMarkets: Market[]): Market[] {
  if (!debt.canBorrow) return [];
  if (debt.protocol === "blend" || debt.protocol === "precept") {
    return allMarkets
      .filter((x) => x.protocol === debt.protocol && x.pool === debt.pool && x.contract !== debt.contract && x.canCollateral)
      .sort((a, b) => b.suppliedUsd - a.suppliedUsd);
  }
  const dSpokes = new Set((debt.xoxno?.spokes ?? []).filter((s) => s.canBorrow).map((s) => s.spokeId));
  return allMarkets
    .filter(
      (x) =>
        x.protocol === "xoxno" &&
        x.contract !== debt.contract &&
        x.canCollateral &&
        (x.xoxno?.spokes ?? []).some((s) => s.canBeCollateral !== false && s.ltvBps > 0 && dSpokes.has(s.spokeId)),
    )
    .sort((a, b) => b.suppliedUsd - a.suppliedUsd);
}

export { MIN_HEALTH };
