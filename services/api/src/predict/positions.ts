/**
 * Read-only Predict Portfolio aggregator for Seidar:
 * - Safe cash balances (Native USDC, USDC.e, pUSD = Predict Credit)
 * - Live open / resolving / claimable / lost Polymarket positions from Data API
 * - Recent Predict execution & withdrawal intents from DB
 */

import { withCache } from "@seidar/cache";
import type { Address } from "viem";
import { ensureSchema, getPool, type DbPredictIntent } from "../db.js";
import { getPredictAccount } from "./bridge.js";
import { DATA_API } from "./constants.js";
import { readSafeBalances } from "./relayer.js";

export type PredictPosition = {
  tokenId: string;
  conditionId: string;
  slug: string;
  eventSlug: string;
  title: string;
  outcome: string;
  image: string | null;
  shares: number;
  avgPrice: number;
  curPrice: number;
  valueUsd: number;
  initialUsd: number;
  pnlUsd: number;
  pnlPct: number;
  redeemable: boolean;
  negRisk: boolean;
  outcomeIndex: number;
  endDate: string | null;
  status: "open" | "resolving" | "claimable" | "lost";
};

export type PredictPortfolioResponse = {
  ok: true;
  provisioned: boolean;
  account: {
    stellarAddress: string;
    safeAddress: string | null;
    eoaAddress: string | null;
    safeDeployed: boolean;
    approved: boolean;
    keepCredit: boolean;
  };
  cash: {
    nativeUsdc: number;
    usdcE: number;
    pUsd: number;
    totalCashUsd: number;
  };
  open: PredictPosition[];
  resolving: PredictPosition[];
  claimable: PredictPosition[];
  lost: PredictPosition[];
  totals: {
    positionsValueUsd: number;
    claimableUsd: number;
    unrealizedPnlUsd: number;
    totalEquityUsd: number;
  };
  intents: DbPredictIntent[];
};

const EMPTY_CASH = { nativeUsdc: 0, usdcE: 0, pUsd: 0, totalCashUsd: 0 };

function classifyPosition(raw: Record<string, unknown>): PredictPosition {
  const shares = Number(raw.size ?? raw.shares ?? 0) || 0;
  const avgPrice = Number(raw.avgPrice ?? 0) || 0;
  const curPrice = Number(raw.curPrice ?? 0) || 0;
  const currentValue = Number(raw.currentValue ?? shares * curPrice) || 0;
  const initialValue = Number(raw.initialValue ?? shares * avgPrice) || 0;
  const pnlUsd = Number(raw.cashPnl ?? currentValue - initialValue) || 0;
  const pnlPct =
    raw.percentPnl != null
      ? Number(raw.percentPnl) || 0
      : initialValue > 0
        ? (pnlUsd / initialValue) * 100
        : 0;
  const redeemable = Boolean(raw.redeemable);
  const resolved = curPrice >= 0.999 || curPrice <= 0.001 || redeemable;
  const endDate = raw.endDate ? String(raw.endDate) : null;
  const pastEnd = endDate ? Date.parse(endDate) < Date.now() : false;

  let status: PredictPosition["status"] = "open";
  if (redeemable && currentValue > 0.01) status = "claimable";
  else if (resolved && currentValue <= 0.01) status = "lost";
  else if (pastEnd && !redeemable) status = "resolving";

  return {
    tokenId: String(raw.asset ?? ""),
    conditionId: String(raw.conditionId ?? ""),
    slug: String(raw.slug ?? ""),
    eventSlug: String(raw.eventSlug ?? raw.slug ?? ""),
    title: String(raw.title ?? "Prediction position"),
    outcome: String(raw.outcome ?? "Yes"),
    image: raw.icon ? String(raw.icon) : null,
    shares,
    avgPrice,
    curPrice,
    valueUsd: currentValue,
    initialUsd: initialValue,
    pnlUsd,
    pnlPct,
    redeemable,
    negRisk: Boolean(raw.negativeRisk ?? raw.negRisk),
    outcomeIndex: Number(raw.outcomeIndex ?? 0) || 0,
    endDate,
    status,
  };
}

export async function getPredictPortfolio(stellarAddress: string): Promise<{ status: number; body: PredictPortfolioResponse | { ok: false; error: string } }> {
  const addr = stellarAddress.trim();
  if (!/^G[A-Z2-7]{55}$/.test(addr)) {
    return { status: 400, body: { ok: false, error: "Valid Stellar G... address is required." } };
  }

  try {
    await ensureSchema();
    const acct = await getPredictAccount(addr);
    const intentsRes = await getPool().query<DbPredictIntent>(
      "SELECT * FROM predict_intents WHERE stellar_address = $1 ORDER BY created_at DESC LIMIT 20",
      [addr],
    );

    if (!acct) {
      return {
        status: 200,
        body: {
          ok: true,
          provisioned: false,
          account: {
            stellarAddress: addr,
            safeAddress: null,
            eoaAddress: null,
            safeDeployed: false,
            approved: false,
            keepCredit: false,
          },
          cash: EMPTY_CASH,
          open: [],
          resolving: [],
          claimable: [],
          lost: [],
          totals: {
            positionsValueUsd: 0,
            claimableUsd: 0,
            unrealizedPnlUsd: 0,
            totalEquityUsd: 0,
          },
          intents: intentsRes.rows,
        },
      };
    }

    const safe = acct.safe_address as Address;
    const [cashBal, rawPositions] = await Promise.all([
      readSafeBalances(safe).catch(() => null),
      withCache(`predict:pos:${safe}`, 12_000, async () => {
        const res = await fetch(
          `${DATA_API}/positions?user=${encodeURIComponent(safe)}&sizeThreshold=0.01&limit=100`,
          { signal: AbortSignal.timeout(10_000) },
        );
        if (!res.ok) return [] as Record<string, unknown>[];
        return (await res.json()) as Record<string, unknown>[];
      }).then((x) => x.value),
    ]);

    const cash = cashBal
      ? {
          nativeUsdc: cashBal.nativeUsdc,
          usdcE: cashBal.usdcE,
          pUsd: cashBal.pUsd,
          totalCashUsd: cashBal.totalCashUsd,
        }
      : EMPTY_CASH;

    const all = (rawPositions ?? []).map(classifyPosition);
    const open = all.filter((p) => p.status === "open");
    const resolving = all.filter((p) => p.status === "resolving");
    const claimable = all.filter((p) => p.status === "claimable");
    const lost = all.filter((p) => p.status === "lost");

    const positionsValueUsd = [...open, ...resolving].reduce((s, p) => s + p.valueUsd, 0);
    const claimableUsd = claimable.reduce((s, p) => s + p.valueUsd, 0);
    const unrealizedPnlUsd = [...open, ...resolving, ...claimable].reduce((s, p) => s + p.pnlUsd, 0);
    const totalEquityUsd = cash.totalCashUsd + positionsValueUsd + claimableUsd;

    return {
      status: 200,
      body: {
        ok: true,
        provisioned: true,
        account: {
          stellarAddress: acct.stellar_address,
          safeAddress: acct.safe_address,
          eoaAddress: acct.eoa_address,
          safeDeployed: Boolean(acct.safe_deployed),
          approved: Boolean(acct.approved),
          keepCredit: Boolean(acct.keep_credit),
        },
        cash,
        open,
        resolving,
        claimable,
        lost,
        totals: {
          positionsValueUsd,
          claimableUsd,
          unrealizedPnlUsd,
          totalEquityUsd,
        },
        intents: intentsRes.rows,
      },
    };
  } catch (e) {
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 180) : String(e) },
    };
  }
}
