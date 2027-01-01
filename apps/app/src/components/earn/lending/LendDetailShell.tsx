"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Popover from "@mui/material/Popover";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import { useAlerts } from "@/components/common/Alerts";
import TokenLogo from "@/components/common/TokenLogo";
import { EarnDetailPageSkeleton } from "@/components/layout/PageSkeletons";
import { assetHref } from "@/components/market/marketData";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { readableError, refreshAfterTx, runBuilt, type TxStep } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import EarnActivityTable, { ActivityFilterPill, ActivityScopeToggle, type ActivityScope, type EarnActivityRow } from "../EarnActivityTable";
import { Breadcrumbs, StatusPill } from "../EarnUI";
import { EarnDetailMobileBar } from "../EarnMobileChrome";
import {
  LEND_PROTOCOLS,
  borrowHref,
  compactUsd,
  marketDisplayName,
  marketStatus,
  multiplyHref,
  pct,
  supplyHref,
  useBlndPrice,
  useLendActivity,
  useLendMarkets,
  useLendPositions,
  useLendSnapshots,
  type LendProtocol,
  type Market,
} from "../lendData";
import { leverageSpokes, maxLeverage } from "../leverage";
import { LendBorrowBento, LendMultiplyBento, LendSupplyBento } from "./LendBentoWidgets";
import LendBorrowAction, { type BorrowActionTab } from "./LendBorrowAction";
import LendChartCard, { LendDeltaRow, type ChartPoint, type LendChartTabSpec } from "./LendChartCard";
import LendMultiplyAction, { type MultiplyActionTab } from "./LendMultiplyAction";
import LendMyLoanPanel from "./LendMyLoanPanel";
import LendSupplyAction, { type SupplyActionTab } from "./LendSupplyAction";
import {
  buildLeverageCurveSeries,
  buildRateCurveSeries,
  computeBorrowHealthSim,
  effectiveRates,
  eligibleBorrowCollaterals,
  eligibleBorrowDebts,
  evalLeveragePoint,
  pairRiskFactors,
  rateModelKinkPct,
  resolveLendingRoute,
} from "./lendRateMath";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";

const Layout = styled(Box)({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 25rem",
  gap: "0.875rem",
  alignItems: "start",
  width: "100%",
  "@media (max-width: 75rem)": {
    gridTemplateColumns: "minmax(0, 1fr)",
  },
});

const PortalsCard = styled(Box)(({ theme }) => ({
  borderRadius: "24px",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `1px solid ${theme.palette.border.main1000}`,
}));

function ActionIconBtn({ label, onClick, href, children }: { label: string; onClick?: () => void; href?: string; children: React.ReactNode }) {
  const sx = {
    width: "30px",
    height: "30px",
    borderRadius: "9999px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: "rgba(255,255,255,0.56)",
    backgroundColor: "rgba(255,255,255,0.03)",
    border: "1px solid rgba(255,255,255,0.07)",
    transition: "color 140ms ease, background-color 140ms ease, border-color 140ms ease",
    "&:hover": {
      color: "#FFFFFF",
      backgroundColor: "rgba(255,255,255,0.08)",
      borderColor: "rgba(255,255,255,0.14)",
    },
  } as const;
  return (
    <Tooltip title={label} arrow placement="top">
      {href ? (
        <Box component="a" href={href} target="_blank" rel="noopener noreferrer" aria-label={label} sx={sx}>
          {children}
        </Box>
      ) : (
        <ButtonBase type="button" aria-label={label} onClick={onClick} sx={sx}>
          {children}
        </ButtonBase>
      )}
    </Tooltip>
  );
}

function ActivityGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />
    </svg>
  );
}

function fmtRatioVal(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v >= 100) return v.toFixed(2);
  if (v >= 1) return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toPrecision(4);
}

function fmtRatioAxis(v: number): string {
  if (!Number.isFinite(v)) return "";
  if (v >= 100) return v.toFixed(1);
  if (v >= 1) return v.toFixed(3);
  return v.toFixed(4);
}

function fmtPctAxis(v: number, step?: number, signed = false): string {
  if (!Number.isFinite(v)) return "";
  const abs = Math.abs(v);
  const sign = signed && v > 1e-6 ? "+" : v < -1e-6 ? "-" : "";
  if (abs >= 100 && (step == null || step >= 1)) return `${sign}${abs.toFixed(0)}%`;
  if (step != null && step < 0.01) return `${sign}${abs.toFixed(3)}%`;
  if (abs < 10 || (step != null && step < 0.1)) return `${sign}${abs.toFixed(2)}%`;
  return `${sign}${abs.toFixed(1)}%`;
}

function snapDelta(pts: ChartPoint[], windowMs: number, mode: "pp" | "pct"): number | null {
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1];
  const cutoff = last.t - windowMs;
  const base = pts.find((p) => p.t >= cutoff) ?? pts[0];
  if (!base || base === last) return null;
  if (mode === "pp") return last.v - base.v;
  if (Math.abs(base.v) < 1e-9) return null;
  return ((last.v - base.v) / Math.abs(base.v)) * 100;
}

export default function LendDetailShell() {
  const router = useRouter();
  const sp = useSearchParams();
  const alerts = useAlerts();
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;

  const { markets, loading: marketsLoading, status: protoStatus } = useLendMarkets();
  const positions = useLendPositions(me ? [me] : []);
  const { tokens: walletTokens, loading: balLoading } = useBalances(me ? [me] : []);
  const blndPx = useBlndPrice();

  const urlProtocol = (sp.get("protocol") ?? "").toLowerCase() as LendProtocol | "";
  const urlPool = sp.get("pool") ?? "";

  const poolMarkets = useMemo(() => {
    if (!urlProtocol && !urlPool) return [];
    return markets.filter(
      (m) => (!urlProtocol || m.protocol === urlProtocol) && (!urlPool || m.pool === urlPool),
    );
  }, [markets, urlProtocol, urlPool]);

  const resolved = useMemo(
    () =>
      resolveLendingRoute(
        {
          mode: sp.get("mode"),
          action: sp.get("action"),
          protocol: urlProtocol || null,
          pool: urlPool || null,
          asset: sp.get("asset"),
          collateral: sp.get("collateral"),
          debt: sp.get("debt"),
          side: sp.get("side"),
          spoke: sp.get("spoke"),
          account: sp.get("account"),
        },
        markets,
        poolMarkets,
      ),
    [sp, urlProtocol, urlPool, markets, poolMarkets],
  );

  const { mode, primary, collateral, debt, side, spokeId } = resolved;

  const [supplyTab, setSupplyTab] = useState<SupplyActionTab>(resolved.initialAction === "withdraw" ? "withdraw" : "supply");
  const [borrowTab, setBorrowTab] = useState<BorrowActionTab>(resolved.initialAction === "repay" ? "repay" : "borrow");
  const [multiplyTab, setMultiplyTab] = useState<MultiplyActionTab>(resolved.initialAction === "close" ? "close" : "multiply");
  const [mobileActionOpen, setMobileActionOpen] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(resolved.accountId);
  const [leverage, setLeverage] = useState<number>(2);
  const [supplyPreviewDeltaUsd, setSupplyPreviewDeltaUsd] = useState(0);
  const [borrowPreview, setBorrowPreview] = useState({ deltaCollTokens: 0, deltaDebtTokens: 0 });
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [actFilter, setActFilter] = useState<"all" | "supply" | "withdraw" | "borrow" | "repay" | "liquidate">("all");
  const [actScope, setActScope] = useState<ActivityScope>("all");
  const [pickerAnchor, setPickerAnchor] = useState<{ kind: "collateral" | "debt"; el: HTMLElement } | null>(null);
  const [claimTx, setClaimTx] = useState<{ open: boolean; steps: TxStep[]; error: string | null }>({
    open: false,
    steps: [],
    error: null,
  });

  useEffect(() => {
    if (mode === "supply") setSupplyTab(resolved.initialAction === "withdraw" ? "withdraw" : "supply");
    if (mode === "borrow") setBorrowTab(resolved.initialAction === "repay" ? "repay" : "borrow");
    if (mode === "multiply") setMultiplyTab(resolved.initialAction === "close" ? "close" : "multiply");
  }, [mode, resolved.initialAction, primary?.key, collateral?.key, debt?.key]);

  // Active wallet balance lookup
  const walletBalOf = useCallback(
    (m: Market | null): number => {
      if (!m) return 0;
      const up = m.code.toUpperCase();
      const hit =
        (m.issuer ? walletTokens.find((t) => t.code.toUpperCase() === up && t.issuer === m.issuer) : undefined) ??
        walletTokens.find((t) => t.code.toUpperCase() === up);
      return hit?.amount ?? 0;
    },
    [walletTokens],
  );

  // Active wallet legs scoped to this pool / XOXNO hub
  const activePoolId = (mode === "supply" ? primary?.pool : collateral?.pool ?? debt?.pool) ?? urlPool;
  const activeProto = (mode === "supply" ? primary?.protocol : collateral?.protocol ?? debt?.protocol) ?? (urlProtocol || null);
  const myPoolLegs = useMemo(() => {
    if (!me || !activeProto) return [];
    return positions.legs.filter((l) => {
      if (l.wallet !== me || l.protocol !== activeProto) return false;
      if (activeProto !== "xoxno") return l.pool === activePoolId;
      if (selectedAccountId && l.xoxno?.accountId) return l.xoxno.accountId === selectedAccountId;
      return true;
    });
  }, [me, activeProto, activePoolId, positions.legs, selectedAccountId]);

  const myPoolInfo = useMemo(() => {
    if (!me || !activePoolId || activeProto === "xoxno") return null;
    return positions.pools[me]?.[activePoolId] ?? null;
  }, [me, activePoolId, activeProto, positions.pools]);

  // Live snapshots for primary (Supply) or collateral + debt (Borrow / Multiply)
  const primarySnap = useLendSnapshots(
    mode === "supply" ? primary?.protocol ?? null : collateral?.protocol ?? null,
    mode === "supply" ? primary?.pool ?? null : collateral?.pool ?? null,
    mode === "supply" ? primary?.contract ?? null : collateral?.contract ?? null,
    90,
  );
  const debtSnap = useLendSnapshots(
    mode !== "supply" ? debt?.protocol ?? null : null,
    mode !== "supply" ? debt?.pool ?? null : null,
    mode !== "supply" ? debt?.contract ?? null : null,
    90,
  );

  // Live C/D price chart for Borrow & Multiply (100% live Day-1 via /api/prices/chart!)
  const priceBase = mode === "multiply" && side === "short" ? debt : collateral;
  const priceCounter = mode === "multiply" && side === "short" ? collateral : debt;
  const priceChartKey =
    mode !== "supply" && priceBase && priceCounter
      ? `lend:px:${priceBase.code}:${priceBase.issuer ?? ""}:${priceCounter.code}:${priceCounter.issuer ?? ""}`
      : null;
  const priceChartRes = useShared<{ ok?: boolean; points?: { t: number; p: number }[] } | null>(
    priceChartKey,
    () => {
      const bAsset = priceBase!.issuer ? `${priceBase!.code}:${priceBase!.issuer}` : priceBase!.code;
      const cAsset = priceCounter!.issuer ? `${priceCounter!.code}:${priceCounter!.issuer}` : priceCounter!.code;
      return apiJson(
        `/api/prices/chart?asset=${encodeURIComponent(bAsset)}&counter=${encodeURIComponent(cAsset)}&range=3M`,
        undefined,
        20_000,
      );
    },
    120_000,
  );

  const pairPricePoints = useMemo<ChartPoint[]>(() => {
    const raw = priceChartRes.value?.points ?? [];
    if (raw.length >= 2) {
      return raw.map((p) => ({ t: p.t, v: p.p })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0);
    }
    // Fallback to lending_snapshots ratio if /api/prices/chart has no classic SDEX feed (e.g. RWA tokens)
    if (primarySnap.points.length >= 2 && debtSnap.points.length >= 2) {
      const out: ChartPoint[] = [];
      for (const cp of primarySnap.points) {
        const dp = debtSnap.points.find((d) => Math.abs(d.t - cp.t) <= 3_600_000);
        if (cp.priceUsd && dp?.priceUsd && dp.priceUsd > 0) {
          out.push({ t: cp.t, v: side === "short" && mode === "multiply" ? dp.priceUsd / cp.priceUsd : cp.priceUsd / dp.priceUsd });
        }
      }
      return out;
    }
    return [];
  }, [priceChartRes.value, primarySnap.points, debtSnap.points, side, mode]);

  // Live public on-chain market activity
  const activityAssets = useMemo(() => {
    if (mode === "supply") return [primary?.contract];
    return [collateral?.contract, debt?.contract];
  }, [mode, primary?.contract, collateral?.contract, debt?.contract]);
  const activity = useLendActivity(activeProto, activePoolId || null, activityAssets, 50);

  // Borrow simulation (used by Borrow chart Liq Line, Bento Health Simulator, and Action Card)
  const borrowSim = useMemo(() => {
    if (mode !== "borrow" || !collateral || !debt) return null;
    return computeBorrowHealthSim({
      coll: collateral,
      debt,
      poolMarkets: activeProto === "xoxno" ? markets.filter((m) => m.protocol === "xoxno") : poolMarkets,
      legs: myPoolLegs,
      poolInfo: myPoolInfo,
      spokeId,
      deltaCollTokens: borrowPreview.deltaCollTokens,
      deltaDebtTokens: borrowPreview.deltaDebtTokens,
    });
  }, [mode, collateral, debt, activeProto, markets, poolMarkets, myPoolLegs, myPoolInfo, spokeId, borrowPreview]);

  // Eligible pair options for Borrow/Multiply switchers
  const debtPeers = useMemo(() => (collateral ? eligibleBorrowDebts(collateral, markets) : []), [collateral, markets]);
  const collPeers = useMemo(() => (debt ? eligibleBorrowCollaterals(debt, markets) : []), [debt, markets]);
  const canShortPair = useMemo(
    () => (mode === "multiply" && collateral && debt ? leverageSpokes(side === "long" ? collateral : debt, markets, "short").length > 0 : false),
    [mode, collateral, debt, side, markets],
  );

  // Claim BLND handler (Blend Supply)
  const runClaimBlnd = async () => {
    if (!activeWallet || !me || !activePoolId) return;
    setClaimTx({ open: true, steps: [{ key: "s0", label: "Claim BLND rewards", status: "building" }], error: null });
    try {
      await runBuilt("/api/lending/claim", { from: me, pool: activePoolId }, activeWallet, (steps) =>
        setClaimTx((prev) => ({ ...prev, steps })),
      );
      refreshAfterTx(me);
    } catch (e) {
      setClaimTx((prev) => ({ ...prev, error: readableError(e) }));
    }
  };

  // ---- Build Mode-Specific 5-Tab Chart Specs ----
  const chartSpec = useMemo<{ tabs: LendChartTabSpec[]; defaultTabKey: string }>(() => {
    if (mode === "supply" && primary) {
      const { effSupplyApy, supBlnd } = effectiveRates(primary, blndPx);
      const myLeg = myPoolLegs.find((l) => l.contract === primary.contract);
      const mySupTokens = myLeg ? myLeg.supplied + myLeg.lent : 0;
      const mySupUsd = myLeg?.suppliedUsd ?? 0;
      const sharePct = primary.suppliedUsd > 0 ? (mySupUsd / primary.suppliedUsd) * 100 : 0;
      const estYearUsd = effSupplyApy != null ? (mySupUsd * effSupplyApy) / 100 : null;

      const apyPts: ChartPoint[] = primarySnap.points
        .filter((p) => p.supplyApy != null)
        .map((p) => ({ t: p.t, v: (p.supplyApy ?? 0) + (p.blndSupplyApr ?? 0) }));
      const supPts: ChartPoint[] = primarySnap.points.map((p) => ({ t: p.t, v: p.suppliedUsd }));
      const availPts: ChartPoint[] = primarySnap.points.map((p) => ({ t: p.t, v: p.availableUsd }));

      const curU = primary.utilPct ?? 0;
      const nextSup = Math.max(0, primary.suppliedUsd + supplyPreviewDeltaUsd);
      const previewU =
        supplyPreviewDeltaUsd !== 0 && nextSup > 0 ? Math.min(100, (primary.borrowedUsd / nextSup) * 100) : null;
      const rcPts = primary.rateModel ? buildRateCurveSeries(primary.rateModel) : [];
      const kinkPct = primary.rateModel ? rateModelKinkPct(primary.rateModel) : 80;

      const tabs: LendChartTabSpec[] = [
        {
          key: "my_supply",
          label: "My Supply",
          kind: "position",
          value: isConnected ? `${formatAmount(mySupTokens, mySupTokens >= 100 ? 2 : 4)} ${primary.code}` : "$0.00",
          delta: (
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)", fontVariantNumeric: "tabular-nums" }}>
              {isConnected ? formatUsd(mySupUsd) : "Not connected"}
            </Typography>
          ),
          formatVal: (v) => formatUsd(v),
          formatAxis: (v) => compactUsd(v),
          zeroBaseline: true,
          railStats: [
            { label: "Est. Yearly Earnings", value: estYearUsd != null && estYearUsd > 0 ? `+${formatUsd(estYearUsd)}` : "$0.00", tone: estYearUsd && estYearUsd > 0 ? "green" : "default" },
            { label: "Market Share", value: sharePct > 0 ? (sharePct < 0.01 ? "< 0.01%" : `${sharePct.toFixed(2)}%`) : "0%" },
            ...(primary.protocol === "blend" && (myPoolInfo?.claimableBlnd ?? 0) > 0.0001
              ? [{ label: "Claimable BLND", value: `${formatAmount(myPoolInfo!.claimableBlnd, 2)} BLND`, tone: "green" as const }]
              : [{ label: "Current APY", value: pct(effSupplyApy), sub: supBlnd != null ? `+${pct(supBlnd)} BLND` : "Live on-chain", tone: "green" as const }]),
          ],
        },
        {
          key: "supply_apy",
          label: "Supply APY",
          kind: "time",
          value: pct(effSupplyApy),
          delta: <LendDeltaRow value={snapDelta(apyPts, 86_400_000, "pp")} suffix="pp" note={supBlnd != null ? `+${pct(supBlnd)} BLND` : "On-chain"} />,
          formatVal: (v) => `${v.toFixed(2)}%`,
          formatAxis: (v, step) => fmtPctAxis(v, step),
          points: apyPts,
        },
        {
          key: "supplied",
          label: "Supplied",
          kind: "time",
          value: compactUsd(primary.suppliedUsd),
          delta: <LendDeltaRow value={snapDelta(supPts, 86_400_000, "pct")} suffix="%" decimals={1} note="TVL" />,
          formatVal: (v) => compactUsd(v),
          formatAxis: (v) => compactUsd(v),
          points: supPts,
        },
        {
          key: "available",
          label: "Available",
          kind: "time",
          value: compactUsd(primary.availableUsd),
          delta: <LendDeltaRow value={snapDelta(availPts, 86_400_000, "pct")} suffix="%" decimals={1} note={`${curU.toFixed(0)}% util`} />,
          formatVal: (v) => compactUsd(v),
          formatAxis: (v) => compactUsd(v),
          points: availPts,
        },
        {
          key: "rate_curve",
          label: "Rate Curve",
          kind: "rate_curve",
          value: `${curU.toFixed(1)}%`,
          delta: (
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.46)" }}>
              Kink {kinkPct.toFixed(0)}%
            </Typography>
          ),
          formatVal: (v) => `${v.toFixed(2)}%`,
          formatAxis: (v) => `${v.toFixed(1)}%`,
          rateCurve:
            rcPts.length >= 2
              ? {
                  points: rcPts,
                  currentUtilPct: curU,
                  previewUtilPct: previewU,
                  kinkPct,
                  modelLabel: `3-Slope Model · Kink ${kinkPct.toFixed(0)}% · Current ${curU.toFixed(1)}%`,
                }
              : undefined,
        },
      ];
      return {
        tabs,
        defaultTabKey: apyPts.length >= 2 ? "supply_apy" : rcPts.length >= 2 ? "rate_curve" : "supply_apy",
      };
    }

    if (mode === "borrow" && collateral && debt) {
      const cRates = effectiveRates(collateral, blndPx);
      const dRates = effectiveRates(debt, blndPx);
      const borPts: ChartPoint[] = debtSnap.points
        .filter((p) => p.borrowApy != null)
        .map((p) => ({ t: p.t, v: Math.max(0, (p.borrowApy ?? 0) - (p.blndBorrowApr ?? 0)) }));
      const collApyPts: ChartPoint[] = primarySnap.points
        .filter((p) => p.supplyApy != null)
        .map((p) => ({ t: p.t, v: (p.supplyApy ?? 0) + (p.blndSupplyApr ?? 0) }));
      const availPts: ChartPoint[] = debtSnap.points.map((p) => ({ t: p.t, v: p.availableUsd }));
      const curRatio = collateral.priceUsd && debt.priceUsd && debt.priceUsd > 0 ? collateral.priceUsd / debt.priceUsd : null;

      const totalPoolDebtUsd = myPoolLegs.reduce((s, l) => s + l.borrowedUsd, 0);
      const poolHf = myPoolInfo?.healthFactor ?? borrowSim?.healthBefore ?? null;
      const scopedPoolMarkets = activeProto === "xoxno" ? markets.filter((m) => m.protocol === "xoxno") : poolMarkets;

      const tabs: LendChartTabSpec[] = [
        {
          key: "my_loan",
          label: "My Loan",
          kind: "position",
          value: isConnected ? formatUsd(totalPoolDebtUsd) : "$0.00",
          delta: (
            <Typography sx={{ fontSize: "12.5px", color: poolHf != null && poolHf < 1.5 ? ORANGE : "rgba(255,255,255,0.46)" }}>
              {isConnected ? (totalPoolDebtUsd > 0.01 && poolHf != null ? `HF ${poolHf.toFixed(2)}` : "No active debt") : "Not connected"}
            </Typography>
          ),
          formatVal: (v) => formatUsd(v),
          formatAxis: (v) => compactUsd(v),
          customContent: (
            <LendMyLoanPanel
              isConnected={isConnected}
              onConnect={() => void openConnectModal()}
              collateral={collateral}
              debt={debt}
              poolMarkets={scopedPoolMarkets}
              legs={myPoolLegs}
              poolInfo={myPoolInfo}
              blndPx={blndPx}
              sim={borrowSim}
              onSelectCollateral={(m) => {
                if (m.key === collateral.key) return;
                const nextDebt = m.contract === debt.contract ? (debtPeers.find((p) => p.contract !== m.contract) ?? debt) : debt;
                router.replace(borrowHref(m, nextDebt, { action: borrowTab, account: selectedAccountId ?? undefined }), { scroll: false });
              }}
              onSelectDebt={(m) => {
                if (m.key === debt.key) return;
                const nextColl = m.contract === collateral.contract ? (collPeers.find((p) => p.contract !== m.contract) ?? collateral) : collateral;
                router.replace(borrowHref(nextColl, m, { action: borrowTab, account: selectedAccountId ?? undefined }), { scroll: false });
              }}
              onOpenSupply={(m) => router.push(supplyHref(m, { account: selectedAccountId ?? undefined }))}
            />
          ),
        },
        {
          key: "borrow_apy",
          label: "Borrow APY",
          kind: "time",
          value: pct(dRates.effBorrowApy),
          delta: <LendDeltaRow value={snapDelta(borPts, 86_400_000, "pp")} suffix="pp" note={dRates.borBlnd != null ? `−${pct(dRates.borBlnd)} BLND` : debt.code} />,
          formatVal: (v) => `${v.toFixed(2)}%`,
          formatAxis: (v, step) => fmtPctAxis(v, step),
          points: borPts,
        },
        {
          key: "coll_apy",
          label: "Collateral APY",
          kind: "time",
          value: pct(cRates.effSupplyApy),
          delta: <LendDeltaRow value={snapDelta(collApyPts, 86_400_000, "pp")} suffix="pp" note={collateral.code} />,
          formatVal: (v) => `${v.toFixed(2)}%`,
          formatAxis: (v, step) => fmtPctAxis(v, step),
          points: collApyPts,
        },
        {
          key: "available",
          label: "Available",
          kind: "time",
          value: compactUsd(debt.availableUsd),
          delta: <LendDeltaRow value={snapDelta(availPts, 86_400_000, "pct")} suffix="%" decimals={1} note={`${(debt.utilPct ?? 0).toFixed(0)}% util`} />,
          formatVal: (v) => compactUsd(v),
          formatAxis: (v) => compactUsd(v),
          points: availPts,
        },
        {
          key: "price",
          label: `${collateral.code} / ${debt.code}`,
          kind: "time",
          value: curRatio != null ? fmtRatioVal(curRatio) : "—",
          delta: <LendDeltaRow value={snapDelta(pairPricePoints, 86_400_000, "pct")} suffix="%" decimals={2} note="Spot" />,
          formatVal: fmtRatioVal,
          formatAxis: fmtRatioAxis,
          points: pairPricePoints,
          liqLine: {
            current: borrowSim?.liqPriceBefore ?? null,
            preview: borrowSim?.liqPriceAfter ?? null,
            label: "New Liq",
          },
        },
      ];
      return {
        tabs,
        defaultTabKey:
          resolved.initialAction === "repay"
            ? "my_loan"
            : borPts.length >= 2
              ? "borrow_apy"
              : pairPricePoints.length >= 2
                ? "price"
                : "borrow_apy",
      };
    }

    if (mode === "multiply" && collateral && debt) {
      const { ltv, liqThreshold } = pairRiskFactors(collateral, debt, spokeId);
      const maxL = Math.max(1.1, maxLeverage(ltv));
      const L = Math.min(Math.max(leverage, 1.1), maxL);
      const pt = evalLeveragePoint(collateral, debt, ltv, liqThreshold, blndPx, L, side);
      const lcPts = buildLeverageCurveSeries(collateral, debt, ltv, liqThreshold, blndPx, side);
      const cRates = effectiveRates(collateral, blndPx);
      const dRates = effectiveRates(debt, blndPx);
      const spreadVal = (cRates.effSupplyApy ?? 0) - (dRates.effBorrowApy ?? 0);

      const collLeg = myPoolLegs.find((l) => l.contract === collateral.contract);
      const debtLeg = myPoolLegs.find((l) => l.contract === debt.contract);
      const equityUsd = Math.max(0, (collLeg?.suppliedUsd ?? 0) - (debtLeg?.borrowedUsd ?? 0));
      const openL = equityUsd > 0.01 && (collLeg?.suppliedUsd ?? 0) > 0 ? (collLeg!.suppliedUsd / equityUsd) : null;

      // Historical backtested Net APY & Spread from live snapshots
      const netApyPts: ChartPoint[] = [];
      const spreadPts: ChartPoint[] = [];
      for (const cp of primarySnap.points) {
        const dp = debtSnap.points.find((d) => Math.abs(d.t - cp.t) <= 3_600_000);
        if (cp.supplyApy != null && dp?.borrowApy != null) {
          const s = cp.supplyApy + (cp.blndSupplyApr ?? 0);
          const b = Math.max(0, dp.borrowApy - (dp.blndBorrowApr ?? 0));
          netApyPts.push({ t: cp.t, v: s * L - b * (L - 1) });
          spreadPts.push({ t: cp.t, v: s - b });
        }
      }

      const curRatio =
        collateral.priceUsd && debt.priceUsd && collateral.priceUsd > 0 && debt.priceUsd > 0
          ? side === "short"
            ? debt.priceUsd / collateral.priceUsd
            : collateral.priceUsd / debt.priceUsd
          : null;

      const tabs: LendChartTabSpec[] = [
        {
          key: "my_pos",
          label: "My Position",
          kind: "position",
          value: isConnected ? formatUsd(equityUsd) : "$0.00",
          delta: (
            <Typography sx={{ fontSize: "12.5px", color: openL ? GREEN : "rgba(255,255,255,0.45)" }}>
              {isConnected ? (openL ? `${openL.toFixed(1)}x active` : "No position") : "Not connected"}
            </Typography>
          ),
          formatVal: (v) => formatUsd(v),
          formatAxis: (v) => compactUsd(v),
          zeroBaseline: true,
          railStats: [
            { label: "Active Leverage", value: openL ? `${openL.toFixed(2)}x` : "—", tone: openL ? "green" : "default" },
            { label: "Total Exposure", value: formatUsd(collLeg?.suppliedUsd ?? 0) },
            { label: "Total Debt", value: formatUsd(debtLeg?.borrowedUsd ?? 0) },
          ],
        },
        {
          key: "price",
          label: side === "short" ? `${debt.code} / ${collateral.code}` : `${collateral.code} / ${debt.code}`,
          kind: "time",
          value: curRatio != null ? fmtRatioVal(curRatio) : "—",
          delta: <LendDeltaRow value={snapDelta(pairPricePoints, 86_400_000, "pct")} suffix="%" decimals={2} note="Spot" />,
          formatVal: fmtRatioVal,
          formatAxis: fmtRatioAxis,
          points: pairPricePoints,
          liqLine: {
            current: null,
            preview: pt.liqPrice,
            label: `Liq @ ${L.toFixed(1)}x`,
          },
        },
        {
          key: "lev_curve",
          label: "Leverage Curve",
          kind: "leverage_curve",
          value: `${pt.netApy >= 0 ? "+" : ""}${pt.netApy.toFixed(2)}%`,
          delta: (
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.46)" }}>
              @ {L.toFixed(1)}x · Max {maxL.toFixed(1)}x
            </Typography>
          ),
          formatVal: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`,
          formatAxis: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
          leverageCurve: {
            points: lcPts,
            currentL: L,
            maxL,
            modelLabel: `Net APY vs Leverage · 1.0x – ${maxL.toFixed(1)}x (HF ≥ 1.30)`,
            onSelectLeverage: (nextL) => setLeverage(nextL),
          },
        },
        {
          key: "net_apy",
          label: "Net APY",
          kind: "time",
          value: `${pt.netApy >= 0 ? "+" : ""}${pt.netApy.toFixed(2)}%`,
          delta: <LendDeltaRow value={snapDelta(netApyPts, 86_400_000, "pp")} suffix="pp" note={`at ${L.toFixed(1)}x`} />,
          formatVal: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`,
          formatAxis: (v, step) => fmtPctAxis(v, step, true),
          zeroBaseline: true,
          points: netApyPts,
        },
        {
          key: "spread",
          label: "Spread",
          kind: "time",
          value: `${spreadVal >= 0 ? "+" : ""}${spreadVal.toFixed(2)}%`,
          delta: <LendDeltaRow value={snapDelta(spreadPts, 86_400_000, "pp")} suffix="pp" note="Carry" />,
          formatVal: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`,
          formatAxis: (v, step) => fmtPctAxis(v, step, true),
          zeroBaseline: true,
          points: spreadPts,
        },
      ];
      return {
        tabs,
        defaultTabKey: pairPricePoints.length >= 2 ? "price" : "lev_curve",
      };
    }

    return { tabs: [], defaultTabKey: "" };
  }, [
    mode,
    primary,
    collateral,
    debt,
    blndPx,
    myPoolLegs,
    myPoolInfo,
    primarySnap.points,
    debtSnap.points,
    supplyPreviewDeltaUsd,
    isConnected,
    borrowSim,
    pairPricePoints,
    spokeId,
    leverage,
    side,
    activeProto,
    markets,
    poolMarkets,
    borrowTab,
    selectedAccountId,
    debtPeers,
    collPeers,
    router,
    openConnectModal,
    resolved.initialAction,
  ]);

  // Activity rows mapped into EarnActivityRow (with full issuer metadata for crisp token logos)
  const issuerByContract = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const m of markets) {
      if (m.contract && !map.has(m.contract)) map.set(m.contract, m.issuer ?? null);
    }
    return map;
  }, [markets]);

  const activityRows = useMemo<EarnActivityRow[]>(() => {
    return activity.events
      .filter((ev) => {
        if (actScope === "mine" && (!me || ev.account !== me)) return false;
        if (actFilter === "supply") return ev.type === "supply";
        if (actFilter === "withdraw") return ev.type === "withdraw";
        if (actFilter === "borrow") return ev.type === "borrow" || ev.type === "multiply";
        if (actFilter === "repay") return ev.type === "repay";
        if (actFilter === "liquidate") return ev.type === "liquidate";
        return true;
      })
      .map((ev, i) => ({
        id: `${ev.tx ?? "ev"}:${ev.type}:${i}`,
        type: ev.type,
        time: ev.time,
        account: ev.account,
        tx: ev.tx,
        legs: ev.legs.map((l) => ({
          code: l.code,
          contract: l.contract,
          issuer: issuerByContract.get(l.contract) ?? null,
          amount: l.amount,
          priceUsd: l.priceUsd,
        })),
        usd: ev.usd,
      }));
  }, [activity.events, actFilter, actScope, me, issuerByContract]);

  // Loading & not-found guards
  const stillLoading =
    marketsLoading || (urlProtocol && protoStatus[urlProtocol as LendProtocol] === "loading" && markets.length === 0);
  if (stillLoading) return <EarnDetailPageSkeleton />;

  const activeMarket = mode === "supply" ? primary : collateral ?? debt;
  if (!activeMarket || (mode !== "supply" && (!collateral || !debt))) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%" }}>
        <Breadcrumbs trail={[{ label: "Lend & Borrow", href: "/earn/lending&borrow" }, { label: "Not found" }]} />
        <PortalsCard sx={{ p: "32px", textAlign: "center" }}>
          <Typography sx={{ fontSize: "15px", color: "grey.200" }}>
            Lending market not found. Pick a market from Lend & Borrow.
          </Typography>
        </PortalsCard>
      </Box>
    );
  }

  const proto = LEND_PROTOCOLS[activeMarket.protocol];
  const st = marketStatus(activeMarket.status);
  const copyContract = activeMarket.protocol === "xoxno" ? "CAUCMIN5KSXEVZ7NMXR3LZATGD5EFIEUI5XWTFLYRO2R5OTXI22WE5JX" : activeMarket.pool;
  const copyText = (text: string, which: "addr" | "url") => {
    navigator.clipboard?.writeText(text).then(
      () => {
        if (which === "addr") {
          setCopiedAddr(true);
          setTimeout(() => setCopiedAddr(false), 1600);
          alerts.successAlert({ message: "Contract address copied" });
        } else {
          setCopiedUrl(true);
          setTimeout(() => setCopiedUrl(false), 1600);
          alerts.successAlert({ message: "Page link copied" });
        }
      },
      () => alerts.errorAlert({ message: "Could not copy to clipboard" }),
    );
  };

  const heroTitle = marketDisplayName(activeMarket);

  const crumbModeLabel = mode === "supply" ? "Supply" : mode === "borrow" ? "Borrow" : "Multiply";
  const crumbLeaf =
    mode === "supply"
      ? marketDisplayName(activeMarket)
      : collateral && debt
        ? `${collateral.code} → ${debt.code}`
        : activeMarket.code;

  const pairRisk = collateral && debt ? pairRiskFactors(collateral, debt, spokeId) : null;
  const maxLBadge = pairRisk ? maxLeverage(pairRisk.ltv) : 1;

  const heroSubLabel = (() => {
    const clean = activeMarket.poolName.replace(new RegExp(`^${proto.name}\\s+`, "i"), "").trim();
    return clean ? `${clean} · ${proto.name}` : proto.name;
  })();

  const heroPillSx = {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    height: "24px",
    px: "8px",
    borderRadius: "9999px",
    backgroundColor: "transparent",
    border: "1px solid rgba(255,255,255,0.10)",
    fontSize: "13px",
    fontWeight: 500,
    lineHeight: "18px",
    color: "rgba(255,255,255,0.6)",
  } as const;

  const modePillIcon =
    mode === "supply" ? (
      <DownloadRoundedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }} />
    ) : mode === "borrow" ? (
      <AccountBalanceOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }} />
    ) : (
      <TrendingUpRoundedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }} />
    );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%", pb: { xs: "6rem", md: "3rem" } }}>
      {/* Full-width Breadcrumbs above the 2-column layout (matches VaultDetail & PoolPage) */}
      <Breadcrumbs
        trail={[
          { label: "Lend & Borrow", href: "/earn/lending&borrow" },
          { label: crumbModeLabel, href: "/earn/lending&borrow" },
          { label: crumbLeaf },
        ]}
      />

      <Layout>
        {/* LEFT MAIN COLUMN */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
          {/* OPEN HERO HEADER */}
          <Box
            sx={{
              px: "6px",
              pt: "4px",
              pb: "12px",
              display: "grid",
              gridTemplateColumns: { xs: "auto minmax(0, 1fr)", sm: "auto minmax(0, 1fr) auto" },
              gridTemplateAreas: {
                xs: `"icon actions" "title title" "subrow subrow"`,
                sm: `"icon title actions" "icon subrow subrow"`,
              },
              columnGap: { xs: "12px", sm: "16px" },
              rowGap: { xs: "8px", sm: "6px" },
              alignItems: "center",
            }}
          >
            {/* 64px Token Icon + flush 22px rounded-square protocol badge (exact VaultDetail geometry) */}
            <Box
              sx={{
                gridArea: "icon",
                position: "relative",
                width: "64px",
                height: "64px",
                flexShrink: 0,
                alignSelf: { xs: "start", sm: "center" },
              }}
            >
              <TokenLogo
                code={activeMarket.code}
                issuer={activeMarket.issuer}
                contract={activeMarket.contract}
                src={activeMarket.xoxno?.logoUrl}
                size="64px"
              />
              <Box
                sx={{
                  position: "absolute",
                  right: "-5px",
                  bottom: "-3px",
                  width: "22px",
                  height: "22px",
                  borderRadius: "16.6667%",
                  border: "1px solid rgba(255,255,255,0.10)",
                  backgroundColor:
                    activeMarket.protocol === "blend"
                      ? "#00C86F"
                      : activeMarket.protocol === "precept"
                        ? "#0C1E40"
                        : "#0B0B0D",
                  p: proto.logo.endsWith(".svg") ? "2.5px" : 0,
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Box
                  component="img"
                  src={proto.logo}
                  alt={proto.name}
                  sx={{
                    width: "100%",
                    height: "100%",
                    objectFit: proto.logo.endsWith(".svg") ? "contain" : "cover",
                    display: "block",
                  }}
                />
              </Box>
            </Box>

            {/* Title (exact 32px / 500 weight / -0.03em matching VaultDetail) */}
            <Box sx={{ gridArea: "title", minWidth: 0, mt: { xs: "4px", sm: 0 }, display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <Typography
                component="h1"
                sx={{
                  fontSize: { xs: "24px", sm: "32px" },
                  fontWeight: 500,
                  letterSpacing: "-0.03em",
                  lineHeight: { xs: "28px", sm: "36px" },
                  color: "#FFFFFF",
                }}
              >
                {heroTitle}
              </Typography>
              {mode === "multiply" && maxLBadge > 1.1 && (
                <Box
                  sx={{
                    height: "24px",
                    px: "9px",
                    borderRadius: "9999px",
                    display: "inline-flex",
                    alignItems: "center",
                    backgroundColor: "rgba(55,174,127,0.14)",
                    border: "1px solid rgba(55,174,127,0.32)",
                    fontSize: "13px",
                    fontWeight: 500,
                    color: GREEN,
                  }}
                >
                  Up to {maxLBadge.toFixed(1)}x
                </Box>
              )}
              {st && <StatusPill info={st} />}
            </Box>

            {/* Utility icons */}
            <Box sx={{ gridArea: "actions", justifySelf: "end", alignSelf: { xs: "start", sm: "center" }, display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <ActionIconBtn label={copiedAddr ? "Copied contract" : "Copy contract"} onClick={() => copyText(copyContract, "addr")}>
                {copiedAddr ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <ContentCopyOutlinedIcon sx={{ fontSize: "14px" }} />}
              </ActionIconBtn>
              <ActionIconBtn
                label={copiedUrl ? "Copied link" : "Copy page link"}
                onClick={() => copyText(typeof window !== "undefined" ? window.location.href : "", "url")}
              >
                {copiedUrl ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <IosShareRoundedIcon sx={{ fontSize: "14px" }} />}
              </ActionIconBtn>
              <ActionIconBtn label="View on Stellar Expert" href={`https://stellar.expert/explorer/public/contract/${copyContract}`}>
                <OpenInNewRoundedIcon sx={{ fontSize: "14px" }} />
              </ActionIconBtn>
            </Box>

            {/* Subrow: Pool · Protocol + [Lending] + [Supply|Borrow|Multiply] (left) + Token chip(s) (right) — exact VaultDetail geometry */}
            <Box
              sx={{
                gridArea: "subrow",
                minWidth: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "10px",
              }}
            >
              <Box sx={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <Typography
                  sx={{
                    fontSize: "15px",
                    fontWeight: 500,
                    lineHeight: "20px",
                    letterSpacing: "0.011em",
                    color: "rgba(255,255,255,0.6)",
                  }}
                >
                  {heroSubLabel}
                </Typography>

                <Box sx={heroPillSx}>
                  <HandshakeOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }} />
                  Lending
                </Box>
                <Box sx={heroPillSx}>
                  {modePillIcon}
                  {crumbModeLabel}
                </Box>
              </Box>

              {/* Clickable token chips */}
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {(mode === "supply" ? [activeMarket] : [collateral!, debt!]).map((tok) => (
                  <Box
                    key={tok.key}
                    component={Link}
                    href={assetHref({ code: tok.code, issuer: tok.issuer, contract: tok.issuer ? null : tok.contract })}
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      height: "28px",
                      pl: "6px",
                      pr: "11px",
                      borderRadius: "9999px",
                      backgroundColor: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.10)",
                      textDecoration: "none",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      fontWeight: 500,
                      lineHeight: "18px",
                      transition: "background-color 140ms ease, border-color 140ms ease",
                      "&:hover": { backgroundColor: "rgba(255,255,255,0.08)", borderColor: "rgba(255,255,255,0.18)" },
                    }}
                  >
                    <TokenLogo code={tok.code} issuer={tok.issuer} contract={tok.contract} src={tok.xoxno?.logoUrl} size="16px" />
                    {tok.code}
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>

          {/* CARD 1: UNIFIED 5-TAB PORTALS CHART CARD */}
          <PortalsCard sx={{ overflow: "hidden" }}>
            <LendChartCard
              tabs={chartSpec.tabs}
              defaultTabKey={chartSpec.defaultTabKey}
              loading={primarySnap.loading || (mode !== "supply" && debtSnap.loading)}
              resetKey={`${mode}:${activeMarket.key}:${debt?.key ?? ""}:${side}`}
            />
          </PortalsCard>

          {/* CARD 2: MODE-DEDICATED 8-COLUMN GROUPED BENTO OVERVIEW */}
          <PortalsCard sx={{ p: "16px" }}>
            {mode === "supply" && primary && (
              <LendSupplyBento
                market={primary}
                poolMarkets={poolMarkets}
                blndPx={blndPx}
                poolInfo={myPoolInfo}
                onClaimBlnd={() => void runClaimBlnd()}
                supplySpark={primarySnap.points.map((p) => p.suppliedUsd)}
              />
            )}
            {mode === "borrow" && collateral && debt && borrowSim && (
              <LendBorrowBento collateral={collateral} debt={debt} blndPx={blndPx} sim={borrowSim} spokeId={spokeId} />
            )}
            {mode === "multiply" && collateral && debt && (
              <LendMultiplyBento collateral={collateral} debt={debt} side={side} leverage={leverage} blndPx={blndPx} spokeId={spokeId} />
            )}
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY 2-TAB ACTION COLUMN — hidden on mobile (opened from floating bottom bar) */}
        <Box
          sx={{
            display: { xs: "none", md: "flex" },
            flexDirection: "column",
            gap: "8px",
            "@media (min-width: calc(75rem + 0.0625rem))": {
              position: "sticky",
              top: "5.25rem",
              maxHeight: "calc(100dvh - 6.25rem)",
              overflowY: "auto",
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
              "& > *": { flexShrink: 0 },
            },
          }}
        >
          {mode === "supply" && primary && (
            <LendSupplyAction
              market={primary}
              poolMarkets={poolMarkets}
              tab={supplyTab}
              onTab={setSupplyTab}
              blndPx={blndPx}
              walletBal={walletBalOf(primary)}
              balLoading={balLoading}
              posLoading={positions.loading}
              legs={myPoolLegs}
              poolInfo={myPoolInfo}
              selectedAccountId={selectedAccountId}
              onSelectAccountId={setSelectedAccountId}
              onPreviewDeltaUsd={setSupplyPreviewDeltaUsd}
            />
          )}

          {mode === "borrow" && collateral && debt && (
            <LendBorrowAction
              collateral={collateral}
              debt={debt}
              poolMarkets={activeProto === "xoxno" ? markets.filter((m) => m.protocol === "xoxno") : poolMarkets}
              tab={borrowTab}
              onTab={setBorrowTab}
              blndPx={blndPx}
              collWalletBal={walletBalOf(collateral)}
              debtWalletBal={walletBalOf(debt)}
              balLoading={balLoading}
              posLoading={positions.loading}
              legs={myPoolLegs}
              poolInfo={myPoolInfo}
              spokeId={spokeId}
              accountId={selectedAccountId}
              onPickCollateral={
                collPeers.length > 1
                  ? () => setPickerAnchor({ kind: "collateral", el: document.activeElement as HTMLElement })
                  : undefined
              }
              onPickDebt={
                debtPeers.length > 1
                  ? () => setPickerAnchor({ kind: "debt", el: document.activeElement as HTMLElement })
                  : undefined
              }
              onPreviewDelta={setBorrowPreview}
            />
          )}

          {mode === "multiply" && collateral && debt && (
            <LendMultiplyAction
              collateral={collateral}
              debt={debt}
              side={side}
              onSideChange={(nextSide) => {
                // Flip collateral & debt when toggling Long <-> Short
                router.replace(multiplyHref(debt, collateral, { side: nextSide, spoke: spokeId ?? undefined }), { scroll: false });
              }}
              canShort={canShortPair}
              tab={multiplyTab}
              onTab={setMultiplyTab}
              leverage={leverage}
              onLeverageChange={setLeverage}
              blndPx={blndPx}
              collWalletBal={walletBalOf(collateral)}
              balLoading={balLoading}
              legs={myPoolLegs}
              spokeId={spokeId}
              accountId={selectedAccountId}
              onPickPair={
                debtPeers.length > 1
                  ? () => setPickerAnchor({ kind: "debt", el: document.activeElement as HTMLElement })
                  : undefined
              }
            />
          )}
        </Box>
      </Layout>

      {/* FULL-WIDTH BOTTOM ACTIVITY CARD (exact VaultDetail chrome & padding) */}
      <PortalsCard
        className="seidar-card"
        sx={{
          width: "100%",
          minHeight: "20rem",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Box
          sx={{
            position: "sticky",
            top: "4.25rem",
            zIndex: 3,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
            px: "16px",
            py: "12px",
            backgroundColor: "rgba(15, 15, 15, 0.92)",
            backdropFilter: "blur(12px)",
            borderTopLeftRadius: "24px",
            borderTopRightRadius: "24px",
          }}
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                height: "36px",
                px: "14px",
                borderRadius: "10px",
                backgroundColor: "#171717",
                border: "1px solid rgba(255,255,255,0.10)",
                fontSize: "13.5px",
                fontWeight: 500,
                color: "#FFFFFF",
              }}
            >
              <ActivityGlyph />
              Activity
            </Box>
          </Box>

          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <ActivityFilterPill
              value={actFilter}
              defaultValue="all"
              onChange={setActFilter}
              options={
                [
                  { key: "all", label: "All" },
                  { key: "supply", label: "Supplies" },
                  { key: "withdraw", label: "Withdraws" },
                  { key: "borrow", label: "Borrows" },
                  { key: "repay", label: "Repays" },
                  { key: "liquidate", label: "Liquidations" },
                ] as const
              }
            />
            <ActivityScopeToggle scope={me ? actScope : "all"} onChange={setActScope} disabled={!me} />
          </Box>
        </Box>

        <Box sx={{ px: { xs: "12px", sm: "16px" }, pb: "16px", width: "100%", overflowX: { xs: "visible", md: "auto" } }}>
          <EarnActivityTable
            key={`${actScope}:${actFilter}`}
            mode="lending"
            rows={activityRows}
            loading={activity.loading}
            emptyText={actScope === "mine" ? "No activity from your wallet in this market" : "No recent activity in this market"}
            tvlUsd={activeMarket.suppliedUsd}
            volume24hUsd={activity.volume24hUsd}
            avgUsd={activity.avgUsd}
            pageSize={10}
          />
        </Box>
      </PortalsCard>

      {/* Pair Switcher Popover (Borrow / Multiply) */}
      <Popover
        open={Boolean(pickerAnchor)}
        anchorEl={pickerAnchor?.el ?? null}
        onClose={() => setPickerAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{
          paper: {
            sx: {
              mt: "6px",
              minWidth: "220px",
              p: "6px",
              borderRadius: "16px",
              backgroundColor: "#141414",
              backgroundImage: "none",
              border: "1px solid rgba(255,255,255,0.12)",
              boxShadow: "0 14px 36px rgba(0,0,0,0.55)",
            },
          },
        }}
      >
        <Typography sx={{ fontSize: "11.5px", fontWeight: 600, color: "rgba(255,255,255,0.48)", px: "10px", py: "6px" }}>
          {pickerAnchor?.kind === "collateral" ? "Select Collateral" : "Select Borrow Asset"}
        </Typography>
        {(pickerAnchor?.kind === "collateral" ? collPeers : debtPeers).map((opt) => {
          const selected =
            pickerAnchor?.kind === "collateral" ? opt.key === collateral?.key : opt.key === debt?.key;
          return (
            <ButtonBase
              key={opt.key}
              onClick={() => {
                setPickerAnchor(null);
                if (mode === "borrow") {
                  const nextColl = pickerAnchor?.kind === "collateral" ? opt : collateral!;
                  const nextDebt = pickerAnchor?.kind === "debt" ? opt : debt!;
                  router.replace(borrowHref(nextColl, nextDebt), { scroll: false });
                } else if (mode === "multiply") {
                  const nextColl = pickerAnchor?.kind === "collateral" ? opt : collateral!;
                  const nextDebt = pickerAnchor?.kind === "debt" ? opt : debt!;
                  router.replace(multiplyHref(nextColl, nextDebt, { side }), { scroll: false });
                }
              }}
              sx={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                px: "10px",
                py: "8px",
                borderRadius: "10px",
                backgroundColor: selected ? "rgba(255,255,255,0.08)" : "transparent",
                "&:hover": { backgroundColor: "rgba(255,255,255,0.06)" },
              }}
            >
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <TokenLogo code={opt.code} issuer={opt.issuer} contract={opt.contract} src={opt.xoxno?.logoUrl} size="22px" />
                <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF" }}>{opt.code}</Typography>
              </Box>
              <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.58)", fontVariantNumeric: "tabular-nums" }}>
                {pickerAnchor?.kind === "collateral" ? compactUsd(opt.suppliedUsd) : pct(opt.borrowApy)}
              </Typography>
            </ButtonBase>
          );
        })}
      </Popover>

      <TxDialog
        open={claimTx.open}
        title="Claim BLND rewards"
        steps={claimTx.steps}
        error={claimTx.error}
        onClose={() => setClaimTx((prev) => ({ ...prev, open: false }))}
      />

      {/* Mobile floating bottom Search + Action buttons */}
      <EarnDetailMobileBar
        primaryLabel={mode === "supply" ? "Supply" : mode === "borrow" ? "Borrow" : "Multiply"}
        secondaryLabel={mode === "supply" ? "Withdraw" : mode === "borrow" ? "Repay" : "Close"}
        onPrimary={() => {
          if (mode === "supply") setSupplyTab("supply");
          else if (mode === "borrow") setBorrowTab("borrow");
          else setMultiplyTab("multiply");
          setMobileActionOpen(true);
        }}
        onSecondary={() => {
          if (mode === "supply") setSupplyTab("withdraw");
          else if (mode === "borrow") setBorrowTab("repay");
          else setMultiplyTab("close");
          setMobileActionOpen(true);
        }}
        sheetOpen={mobileActionOpen}
        onCloseSheet={() => setMobileActionOpen(false)}
      >
        {mobileActionOpen && mode === "supply" && primary && (
          <LendSupplyAction
            market={primary}
            poolMarkets={poolMarkets}
            tab={supplyTab}
            onTab={setSupplyTab}
            blndPx={blndPx}
            walletBal={walletBalOf(primary)}
            balLoading={balLoading}
            posLoading={positions.loading}
            legs={myPoolLegs}
            poolInfo={myPoolInfo}
            selectedAccountId={selectedAccountId}
            onSelectAccountId={setSelectedAccountId}
            onPreviewDeltaUsd={setSupplyPreviewDeltaUsd}
          />
        )}
        {mobileActionOpen && mode === "borrow" && collateral && debt && (
          <LendBorrowAction
            collateral={collateral}
            debt={debt}
            poolMarkets={activeProto === "xoxno" ? markets.filter((m) => m.protocol === "xoxno") : poolMarkets}
            tab={borrowTab}
            onTab={setBorrowTab}
            blndPx={blndPx}
            collWalletBal={walletBalOf(collateral)}
            debtWalletBal={walletBalOf(debt)}
            balLoading={balLoading}
            posLoading={positions.loading}
            legs={myPoolLegs}
            poolInfo={myPoolInfo}
            spokeId={spokeId}
            accountId={selectedAccountId}
            onPickCollateral={
              collPeers.length > 1
                ? () => setPickerAnchor({ kind: "collateral", el: document.activeElement as HTMLElement })
                : undefined
            }
            onPickDebt={
              debtPeers.length > 1
                ? () => setPickerAnchor({ kind: "debt", el: document.activeElement as HTMLElement })
                : undefined
            }
            onPreviewDelta={setBorrowPreview}
          />
        )}
        {mobileActionOpen && mode === "multiply" && collateral && debt && (
          <LendMultiplyAction
            collateral={collateral}
            debt={debt}
            side={side}
            onSideChange={(nextSide) => {
              router.replace(multiplyHref(debt, collateral, { side: nextSide, spoke: spokeId ?? undefined }), { scroll: false });
            }}
            canShort={canShortPair}
            tab={multiplyTab}
            onTab={setMultiplyTab}
            leverage={leverage}
            onLeverageChange={setLeverage}
            blndPx={blndPx}
            collWalletBal={walletBalOf(collateral)}
            balLoading={balLoading}
            legs={myPoolLegs}
            spokeId={spokeId}
            accountId={selectedAccountId}
            onPickPair={
              debtPeers.length > 1
                ? () => setPickerAnchor({ kind: "debt", el: document.activeElement as HTMLElement })
                : undefined
            }
          />
        )}
      </EarnDetailMobileBar>
    </Box>
  );
}
