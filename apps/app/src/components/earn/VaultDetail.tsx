"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useAlerts } from "@/components/common/Alerts";
import TokenLogo from "@/components/common/TokenLogo";
import { EarnDetailPageSkeleton } from "@/components/layout/PageSkeletons";
import { assetHref, useMarketAssets } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { useShared } from "@/lib/useShared";
import { usePortfolio, useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import EarnActivityTable, { ActivityScopeToggle, type ActivityScope, type EarnActivityRow } from "./EarnActivityTable";
import VaultHoldersTable, { type VaultHoldersData } from "./VaultHoldersTable";
import { BentoSection, BentoSectionPills, Breadcrumbs, type BentoSectionSpec } from "./EarnUI";
import { EarnDetailMobileBar } from "./EarnMobileChrome";
import EarnDetailMobileOverview, {
  MiniDotMatrix,
  MiniDropletVisual,
  MiniFlowBarsVisual,
  MiniGaugeBarVisual,
  MiniRangeRuler,
  MiniSegmentedBlocks,
  MiniSparklineVisual,
  type EarnMetricItem,
} from "./EarnDetailMetricOverview";
import { compactUsd } from "./lendData";
import { apyText, useVaultList, vaultProtocol, withdrawalText, type VaultDetailInfo } from "./vaultData";
import VaultActionPanel, { type VaultActionMode } from "./VaultActionPanel";
import {
  ApyBentoTile,
  BentoTile,
  ContractsTreeBentoTile,
  ExitTermsMiniStack,
  FlowMatrixBentoTile,
  NetFlowBentoTile,
  RevenueModelBentoTile,
  RiskBentoTile,
  TvlBentoTile,
  WrappingDepthBentoTile,
} from "./VaultBentoWidgets";
import VaultChartCard, { type ChartPoint, type VaultChartMetric } from "./VaultChartCard";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";

function ActivityGlyph() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 7v10" />
      <path d="M6 5v14" />
      <rect width="12" height="18" x="10" y="3" rx="2" />
    </svg>
  );
}

const Layout = styled(Box)({
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "minmax(0, 1fr) 25rem",
  alignItems: "start",
  marginTop: "0.25rem",
  paddingBottom: "0.25rem",
  "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
});

// Outer card: Mercuryo obsidian card surface (#080808 -> #090909) with 24px roundness & top-lit #2A2A2A rim.
const PortalsCardRoot = styled(Box)(({ theme }) => ({
  borderRadius: "24px",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `1px solid ${theme.palette.border.main1000}`,
  minWidth: 0,
}));

function PortalsCard({ className, ...props }: React.ComponentProps<typeof PortalsCardRoot>) {
  const cls = className ? (className.includes("seidar-card") ? className : `seidar-card ${className}`) : "seidar-card";
  return <PortalsCardRoot className={cls} {...props} />;
}

type VaultActivityResp = {
  ok?: boolean;
  events?: {
    type: "deposit" | "withdraw";
    time: number | null;
    account: string | null;
    tx: string | null;
    legs: { code: string; contract: string; amount: number; priceUsd: number | null }[];
    usd: number | null;
  }[];
  volume24hUsd?: number;
  avgUsd?: number | null;
};

type SnapshotsResp = {
  ok?: boolean;
  points?: { t: number; pps: number }[];
  apy?: { t: number; v: number }[];
  tvl?: { t: number; v: number }[];
  ownApy7d?: number | null;
  ownApy30d?: number | null;
};

function ActionIconBtn({
  label,
  onClick,
  href,
  children,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  children: React.ReactNode;
}) {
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
        <ButtonBase type="button" onClick={onClick} aria-label={label} sx={sx}>
          {children}
        </ButtonBase>
      )}
    </Tooltip>
  );
}

export default function VaultDetail() {
  const params = useSearchParams();
  const router = useRouter();
  const alerts = useAlerts();
  const address = params.get("address") ?? "";
  const { activeWallet, isConnected } = useWallet();
  const me = activeWallet?.address ?? null;
  const { rows, loading } = useVaultList();
  const { assets: marketAssets } = useMarketAssets();
  const { byContract } = useTokenCatalogue();
  const vault = rows.find((r) => r.address === address);
  const [tab, setTab] = useState<VaultActionMode>(params.get("mode") === "withdraw" ? "withdraw" : "deposit");
  const [mobileActionOpen, setMobileActionOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [bottomTab, setBottomTab] = useState<"activity" | "holders">("activity");
  const [activityScope, setActivityScope] = useState<ActivityScope>("all");
  const [bentoSection, setBentoSection] = useState("performance");

  const jumpToBento = (key: string) => {
    setBentoSection(key);
    document.getElementById(`vault-bento-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const bentoSections: BentoSectionSpec[] = [
    { key: "performance", label: "Performance", icon: <ShowChartRoundedIcon /> },
    { key: "liquidity", label: "Liquidity", icon: <WaterDropOutlinedIcon /> },
    { key: "safety", label: "Safety", icon: <VerifiedUserOutlinedIcon /> },
  ];

  const detailResp = useShared<{ ok?: boolean; detail?: VaultDetailInfo } | null>(
    vault ? `vaultdetail:${vault.protocol}:${address}` : null,
    () => apiJson(`/api/vaults/detail?protocol=${vault!.protocol}&address=${address}`, undefined, 90_000),
    600_000,
  );
  const detail = detailResp.value?.detail;
  const detailLoading = detailResp.loading && !detail;

  // Fetch real historical snapshots (APY, TVL, PPS) for protocols backed by vault_snapshots
  const snapProtocol =
    vault && (vault.protocol === "defindex" || vault.protocol === "upshift" || vault.protocol === "sentora")
      ? vault.protocol
      : null;
  const snapResp = useShared<SnapshotsResp | null>(
    snapProtocol ? `vaultsnaps:${snapProtocol}:${address}:90` : null,
    () => apiJson(`/api/vaults/snapshots?protocol=${snapProtocol}&address=${address}&days=90`, undefined, 30_000),
    600_000,
  );
  const snapLoading = !!snapProtocol && snapResp.loading && !snapResp.value;
  const chartHistoryLoading = snapLoading || detailLoading;

  const portfolio = usePortfolio(me ? [me] : []);
  const mine = portfolio.vaults.find((v) => v.vault === address);
  const { byAddress, refreshing: balRefreshing } = useBalances(me ? [me] : []);
  const posLoading = !!me && ((portfolio.vaultsLoading && !mine) || portfolio.vaultsRefreshing);
  const balLoading = !!me && ((byAddress[me]?.loading ?? true) || balRefreshing);
  const issuer = vault ? (byContract.get(vault.asset)?.issuer ?? null) : null;
  const held = me && vault ? byAddress[me]?.tokens.find((t) => t.code === vault.assetCode && (t.issuer ?? null) === issuer) : undefined;
  const priceResp = useShared<{ prices?: Record<string, number | null> } | null>(
    vault ? `prices:${vault.assetCode.toUpperCase()}` : null,
    () => apiJson(`/api/prices?codes=${vault!.assetCode}`),
    300_000,
  );
  const price = held?.price ?? (vault ? priceResp.value?.prices?.[vault.assetCode.toUpperCase()] : null) ?? null;
  // Live public activity across everyone using this vault (deposits & withdrawals on-chain).
  const vaultActResp = useShared<VaultActivityResp | null>(
    vault ? `vaultact:${address}` : null,
    () => apiJson(`/api/vaults/activity?address=${address}&limit=50`, undefined, 60_000),
    60_000,
  );
  // Live replayed depositor / holder breakdown (loaded lazily when the Holders tab is opened).
  const vaultHoldersResp = useShared<VaultHoldersData | null>(
    vault && bottomTab === "holders" ? `vaultholders:${address}` : null,
    () => apiJson(`/api/vaults/holders?address=${address}`, undefined, 90_000),
    300_000,
  );
  const myHolderRow = useMemo(
    () => (me && vaultHoldersResp.value?.holders ? vaultHoldersResp.value.holders.find((h) => h.address === me) ?? null : null),
    [me, vaultHoldersResp.value?.holders],
  );
  const holdersCountBadge = vaultHoldersResp.value?.holderCount ?? detail?.depositors ?? null;
  const vaultActivityRows = useMemo<EarnActivityRow[]>(() => {
    const evs = vaultActResp.value?.events ?? [];
    return evs.map((e, i) => ({
      id: `${e.tx ?? "v"}:${e.time ?? 0}:${i}`,
      type: e.type,
      time: e.time,
      account: e.account,
      tx: e.tx,
      usd: e.usd,
      legs: e.legs.map((l) => ({
        code: l.code,
        contract: l.contract,
        issuer: byContract.get(l.contract)?.issuer ?? (l.contract === vault?.asset ? issuer : null),
        amount: l.amount,
        priceUsd: l.priceUsd ?? (l.code.toUpperCase() === vault?.assetCode.toUpperCase() ? price : null),
      })),
    }));
  }, [vaultActResp.value, byContract, vault?.asset, vault?.assetCode, issuer, price]);

  const visibleVaultActivityRows =
    activityScope === "mine" && me
      ? vaultActivityRows.filter((r) => r.account != null && r.account === me)
      : vaultActivityRows;

  // Match underlying token in market list for token link and mark-to-market TVL fallback when snapshots are sparse
  const underlyingMarket = useMemo(() => {
    if (!vault) return null;
    const base = vault.assetCode.split("/")[0]?.toUpperCase() ?? "";
    return marketAssets.find((a) => a.code.toUpperCase() === base) ?? null;
  }, [vault, marketAssets]);

  // Build real multi-metric chart series (100% live data: snapshots + detail history + underlying live spark).
  // Never emit fallback approximations while snapshots/detail are still loading — VaultChartCard shows
  // the animated loading wave until real data resolves so charts never flash a wrong curve and snap.
  const seriesByMetric = useMemo<Record<VaultChartMetric, ChartPoint[]>>(() => {
    if (!vault || chartHistoryLoading) return { position: [], apy: [], tvl: [], price: [], flow: [] };
    const snap = snapResp.value?.ok ? snapResp.value : null;

    // 1. Share price series
    const rawPps = detail?.history?.length
      ? detail.history.map((p) => ({ t: p.t, v: p.pps }))
      : (snap?.points ?? []).map((p) => ({ t: p.t, v: p.pps }));
    const priceSeries = rawPps.filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0);

    // 2. APY series (true snapshot APY; if sparse, derive trailing realized APY curve from share-price history)
    let apySeries: ChartPoint[] = (snap?.apy ?? []).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v));
    if (apySeries.length < 2 && priceSeries.length >= 4 && !detail?.rewardsPaidSeparately) {
      const derived: ChartPoint[] = [];
      for (let i = 1; i < priceSeries.length; i++) {
        const winStart = Math.max(0, i - 3);
        const dtDays = (priceSeries[i].t - priceSeries[winStart].t) / 86_400_000;
        if (dtDays > 0.25 && priceSeries[winStart].v > 0) {
          const r = priceSeries[i].v / priceSeries[winStart].v - 1;
          const annualized = (Math.pow(Math.max(0.01, 1 + r), 365 / dtDays) - 1) * 100;
          if (Number.isFinite(annualized) && annualized >= -50 && annualized <= 500) {
            derived.push({ t: priceSeries[i].t, v: annualized });
          }
        }
      }
      if (derived.length >= 2) apySeries = derived;
    }

    // 3. TVL series (true snapshot TVL; fallback to live mark-to-market trajectory from underlying asset sparkline)
    const realTvlSnaps: ChartPoint[] = (snap?.tvl ?? []).filter(
      (p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0,
    );
    let tvlSeries: ChartPoint[] = realTvlSnaps;
    if (tvlSeries.length < 2 && vault.tvlUsd > 0 && underlyingMarket && underlyingMarket.spark.length >= 2) {
      const sp = underlyingMarket.spark;
      const last = sp[sp.length - 1];
      const now = Date.now();
      if (last > 0) {
        tvlSeries = sp.map((px, i) => ({
          t: now - (sp.length - 1 - i) * 86_400_000,
          v: vault.tvlUsd * (px / last),
        }));
      }
    }

    // 4. Net flow series — strictly from REAL on-chain vault TVL snapshots (never from price-sparkline fallback),
    // bucketed by UTC day (latest snapshot per day) so hourly price jitter never fabricates fake inflow/outflow churn.
    const flowSeries: ChartPoint[] = [];
    if (realTvlSnaps.length >= 2) {
      const byDay = new Map<number, ChartPoint>();
      for (const p of realTvlSnaps) {
        const d = new Date(p.t);
        const dayTs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        const prev = byDay.get(dayTs);
        if (!prev || p.t >= prev.t) byDay.set(dayTs, p);
      }
      const daily = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([, pt]) => pt);
      // Require >= 3 daily buckets so daily deltas yield >= 2 points for the chart;
      // otherwise use the real sub-daily snapshots directly so 24h-48h vaults still chart real flows.
      const src = daily.length >= 3 ? daily : realTvlSnaps;
      for (let i = 1; i < src.length; i++) {
        flowSeries.push({ t: src[i].t, v: src[i].v - src[i - 1].v });
      }
    }

    // 5. User deposit USD trajectory: real share-price ratio when available, or live APY accrual curve for flat-share deposit vaults
    const posUsd = mine?.usd ?? 0;
    const positionSeries: ChartPoint[] = [];
    if (posUsd > 0 && priceSeries.length >= 2) {
      const lastPps = priceSeries[priceSeries.length - 1].v;
      if (lastPps > 0) {
        for (const p of priceSeries) {
          positionSeries.push({ t: p.t, v: posUsd * (p.v / lastPps) });
        }
      }
    } else if (posUsd > 0 && vault.apyPct != null && vault.apyPct > 0) {
      const now = Date.now();
      const rate = vault.apyPct / 100;
      for (let d = 30; d >= 0; d--) {
        const t = now - d * 86_400_000;
        const v = posUsd / Math.pow(1 + rate, d / 365);
        positionSeries.push({ t, v });
      }
    }

    return { position: positionSeries, apy: apySeries, tvl: tvlSeries, price: priceSeries, flow: flowSeries };
  }, [vault, chartHistoryLoading, detail, snapResp.value, underlyingMarket, mine?.usd]);

  // Accurate 24h net flow: prefer vault.flow1dUsd from vaults-list (exact live TVL - 24h snapshot),
  // otherwise compute exact ~24h delta from real vault_snapshots when at least 18h of snapshots exist.
  const netDailyFlowUsd = useMemo<number | null>(() => {
    if (!vault) return null;
    if (vault.flow1dUsd != null && Number.isFinite(vault.flow1dUsd)) return vault.flow1dUsd;
    const realSnaps = (snapResp.value?.ok ? snapResp.value.tvl ?? [] : []).filter(
      (p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0,
    );
    if (realSnaps.length < 2) return null;
    const latest = realSnaps[realSnaps.length - 1];
    const target = latest.t - 24 * 3600_000;
    let refPt: ChartPoint | null = null;
    let bestDist = Infinity;
    for (const p of realSnaps) {
      if (latest.t - p.t < 18 * 3600_000) continue;
      const dist = Math.abs(p.t - target);
      if (dist < bestDist) {
        bestDist = dist;
        refPt = p;
      }
    }
    if (!refPt) return null;
    const currentTvl = vault.tvlUsd > 0 ? vault.tvlUsd : latest.v;
    return currentTvl - refPt.v;
  }, [vault, snapResp.value]);

  if (!vault) {
    if (loading) return <EarnDetailPageSkeleton />;
    return (
      <PortalsCard sx={{ mt: "0.4rem", p: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <Breadcrumbs trail={[{ label: "Vaults", href: "/earn/vaults" }, { label: "Vault" }]} />
        <Typography sx={{ color: "grey.200", fontSize: "15px" }}>
          Vault not found. Pick one from Vaults.
        </Typography>
      </PortalsCard>
    );
  }

  const meta = vaultProtocol(vault.protocol);
  const deposited = mine?.underlying[0]?.amount ?? 0;
  const walletBal = held?.amount ?? 0;
  const yearly = vault.apyPct != null ? ((mine?.usd ?? 0) * vault.apyPct) / 100 : null;
  const sharePct = vault.tvlUsd > 0 ? ((mine?.usd ?? 0) / vault.tvlUsd) * 100 : 0;
  const perfFeeBps = detail?.feesBps?.performanceFee ?? detail?.feesBps?.vaultFee;
  const strategies = detail?.assets?.flatMap((a) => a.strategies ?? []) ?? [];
  const tokenPageHref = underlyingMarket
    ? assetHref(underlyingMarket)
    : assetHref({ code: vault.assetCode, issuer, contract: issuer ? null : vault.asset });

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

  const hasHistory =
    seriesByMetric.apy.length >= 2 || seriesByMetric.tvl.length >= 2 || seriesByMetric.price.length >= 2;

  // Compact live summaries for the mobile Image-1 metric overview + Image-2 bottom sheet
  const effectiveApy = vault.apyPct ?? detail?.apyPct ?? detail?.ownApy7d ?? detail?.ownApy30d ?? null;
  const apyVals = [effectiveApy, detail?.ownApy7d, detail?.ownApy30d, ...seriesByMetric.apy.map((p) => p.v)].filter(
    (v): v is number => v != null && Number.isFinite(v) && v >= 0,
  );
  const apyLo = apyVals.length ? Math.min(...apyVals) : 0;
  const apyHi = apyVals.length ? Math.max(...apyVals) : 0;
  const apyCur = effectiveApy ?? apyVals[0] ?? 0;
  const apyRatio = apyHi > apyLo + 1e-4 ? (apyCur - apyLo) / (apyHi - apyLo) : 0.78;
  const apyDelta = (() => {
    if (seriesByMetric.apy.length >= 2) {
      const cutoff = seriesByMetric.apy[seriesByMetric.apy.length - 1].t - 7 * 86_400_000;
      const startPt = seriesByMetric.apy.find((p) => p.t >= cutoff) ?? seriesByMetric.apy[0];
      const endPt = seriesByMetric.apy[seriesByMetric.apy.length - 1];
      if (startPt && endPt && Number.isFinite(startPt.v) && Number.isFinite(endPt.v)) {
        const diff = endPt.v - startPt.v;
        if (Math.abs(diff) >= 0.005) return { text: `${Math.abs(diff).toFixed(2)}%`, period: "1W", positive: diff >= 0 };
      }
    }
    if (vault.apyChange1dPp != null && Number.isFinite(vault.apyChange1dPp) && Math.abs(vault.apyChange1dPp) >= 0.005) {
      return { text: `${Math.abs(vault.apyChange1dPp).toFixed(2)}%`, period: "1D", positive: vault.apyChange1dPp >= 0 };
    }
    return null;
  })();

  const flowStats = (() => {
    if (seriesByMetric.flow.length < 2) return { total: 0, hasData: false, splitCols: 6 };
    const endT = seriesByMetric.flow[seriesByMetric.flow.length - 1].t;
    const recent = seriesByMetric.flow.filter((p) => p.t >= endT - 7 * 86_400_000);
    const pts = recent.length >= 2 ? recent : seriesByMetric.flow.slice(-14);
    let pos = 0;
    let neg = 0;
    for (const p of pts) {
      if (p.v > 0) pos += p.v;
      else if (p.v < 0) neg += Math.abs(p.v);
    }
    const sum = pos + neg;
    if (sum <= 0.01) return { total: 0, hasData: false, splitCols: 6 };
    return { total: sum, hasData: true, splitCols: Math.max(1, Math.min(11, Math.round((pos / sum) * 12))) };
  })();

  const riskStats = (() => {
    const tvlRisk =
      vault.tvlUsd > 0
        ? Math.min(35, Math.max(4, Math.round(35 - (Math.log10(Math.max(100, vault.tvlUsd)) - 2) * 6.5)))
        : 35;
    const exitRisk = !vault.withdrawalDays ? 4 : vault.withdrawalDays <= 7 ? 14 : 24;
    const historyRisk = hasHistory ? 5 : 16;
    const statusRisk = vault.paused ? 20 : vault.apySource === "advertised" ? 9 : 3;
    const score = Math.max(0, Math.min(100, tvlRisk + exitRisk + historyRisk + statusRisk));
    const tierIdx = score >= 75 ? 3 : score >= 50 ? 2 : score >= 25 ? 1 : 0;
    const labels = ["Low", "Moderate", "Elevated", "High"];
    return { score, tierIdx, label: labels[tierIdx] };
  })();

  const isInstantExit = !vault.withdrawalDays;
  const exitFilledBands = isInstantExit ? 4 : vault.withdrawalDays! <= 7 ? 2 : 1;
  const shortContract = vault.address.length > 10 ? `${vault.address.slice(0, 4)}…${vault.address.slice(-4)}` : vault.address;
  const revenueSummaryText =
    vault.protocol === "defindex"
      ? `${vault.assetCode} deposits route automatically into yield strategies managed by ${meta.name} on Stellar.`
      : `${vault.assetCode} borrowers and liquidity venues pay this yield via ${meta.name}, tracked on-chain by Seidar.`;

  const mobileVaultMetrics: EarnMetricItem[] = [
    {
      id: "apy",
      section: "performance",
      label: "APY",
      value: apyText({ apyPct: effectiveApy }),
      delta: apyDelta,
      subValue: !apyDelta ? (vault.apySource === "advertised" ? "Curator rate" : "Live on-chain") : undefined,
      layout: "hero",
      visual: <MiniRangeRuler loText={`${apyLo.toFixed(2)}%`} hiText={`${apyHi.toFixed(2)}%`} ratio={apyRatio} />,
      detailContent: <ApyBentoTile vault={vault} detail={detail} apySeries={seriesByMetric.apy} />,
    },
    {
      id: "flow_volume",
      section: "performance",
      label: "Flow volume",
      value: flowStats.hasData ? compactUsd(flowStats.total) : "$—",
      layout: "half",
      visual: <MiniDotMatrix splitCols={flowStats.splitCols} hasData={flowStats.hasData} />,
      detailContent: <FlowMatrixBentoTile flowSeries={seriesByMetric.flow} />,
    },
    {
      id: "net_flow",
      section: "performance",
      label: "Net daily flow",
      value:
        netDailyFlowUsd != null
          ? netDailyFlowUsd === 0
            ? "$0"
            : `${netDailyFlowUsd > 0 ? "+" : "-"}${compactUsd(Math.abs(netDailyFlowUsd))}`
          : "$—",
      valueColor: netDailyFlowUsd != null && netDailyFlowUsd !== 0 ? (netDailyFlowUsd > 0 ? GREEN : ORANGE) : undefined,
      layout: "half",
      visual: <MiniFlowBarsVisual values={seriesByMetric.flow.slice(-6).map((p) => p.v)} signed />,
      detailContent: <NetFlowBentoTile vault={vault} netDailyFlowUsd={netDailyFlowUsd} />,
    },
    {
      id: "tvl",
      section: "liquidity",
      label: "TVL",
      value: compactUsd(vault.tvlUsd),
      layout: "half",
      visual: (
        <MiniSparklineVisual
          values={seriesByMetric.tvl.slice(-14).map((p) => p.v)}
          positive={(vault.tvlChange7dPct ?? vault.tvlChange1dPct ?? 0) >= 0}
        />
      ),
      detailContent: <TvlBentoTile vault={vault} tvlSeries={seriesByMetric.tvl} protocolName={meta.name} />,
    },
    {
      id: "depositors",
      section: "liquidity",
      label: "Depositors",
      value: typeof detail?.depositors === "number" ? detail.depositors.toLocaleString() : "Live",
      layout: "half",
      visual: <MiniGaugeBarVisual pct={typeof detail?.depositors === "number" ? Math.min(100, Math.max(18, Math.log10(detail.depositors + 1) * 32)) : 50} />,
      detailContent: (
        <ContractsTreeBentoTile
          vault={vault}
          detail={detail}
          detailLoading={detailLoading}
          onCopyAddress={(addr) => copyText(addr, "addr")}
        />
      ),
    },
    {
      id: "fee",
      section: "liquidity",
      label: "Fee",
      value: perfFeeBps != null ? `${(perfFeeBps / 100).toFixed(1)}%` : "0.0%",
      layout: "half",
      visual: <MiniGaugeBarVisual pct={perfFeeBps != null ? Math.min(100, (perfFeeBps / 100) * 3) : 0} />,
      detailContent: <ExitTermsMiniStack vault={vault} perfFeeBps={perfFeeBps} detailLoading={detailLoading} />,
    },
    {
      id: "exit",
      section: "liquidity",
      label: "Exit",
      value: withdrawalText(vault),
      valueColor: isInstantExit ? GREEN : ORANGE,
      layout: "half",
      visual: <MiniDropletVisual filledBands={exitFilledBands} color={isInstantExit ? GREEN : ORANGE} />,
      detailContent: <ExitTermsMiniStack vault={vault} perfFeeBps={perfFeeBps} detailLoading={detailLoading} />,
    },
    {
      id: "risk",
      section: "safety",
      label: "Risk",
      value: riskStats.label,
      subValue: `${riskStats.score}/100`,
      layout: "half",
      visual: <MiniSegmentedBlocks activeIndex={riskStats.tierIdx} colors={["#3CB96A", "#A3BE44", "#D48655", "#E85B5B"]} />,
      detailContent: <RiskBentoTile vault={vault} hasHistory={hasHistory} />,
    },
    {
      id: "wrapping_depth",
      section: "safety",
      label: "Wrapping depth",
      value: detail?.symbol || vault.assetCode,
      layout: "half",
      visual: <MiniGaugeBarVisual pct={65} />,
      detailContent: <WrappingDepthBentoTile vault={vault} detail={detail} issuer={issuer} tokenPageHref={tokenPageHref} />,
    },
    {
      id: "revenue_model",
      section: "safety",
      label: "Revenue model",
      value: detail?.ownApy7d != null ? `${detail.ownApy7d.toFixed(1)}% 7D` : meta.name,
      layout: "row",
      preview: (
        <Typography
          sx={{
            fontSize: "14px",
            fontWeight: 500,
            lineHeight: 1.4,
            color: "#FFFFFF",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {revenueSummaryText}
        </Typography>
      ),
      detailContent: (
        <RevenueModelBentoTile
          vault={vault}
          detail={detail}
          issuer={issuer}
          tokenPageHref={tokenPageHref}
          strategiesCount={strategies.length}
        />
      ),
    },
    ...(strategies.length > 0
      ? [
          {
            id: "active_strategies",
            section: "safety",
            label: "Active Strategies",
            value: `${strategies.length}`,
            layout: "row" as const,
            preview: (
              <Typography sx={{ fontSize: "14px", fontWeight: 500, color: "#FFFFFF" }} noWrap>
                {strategies.map((s) => s.name.replace(/_/g, " ")).join(" · ")}
              </Typography>
            ),
            detailContent: (
              <BentoTile sx={{ gap: "10px" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <AccountTreeOutlinedIcon sx={{ fontSize: "15px", color: "rgba(255,255,255,0.52)" }} />
                  <Typography sx={{ fontSize: "13.5px", fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
                    Active Strategies
                  </Typography>
                </Box>
                <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {strategies.map((s) => (
                    <Box
                      key={s.address}
                      sx={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "12px",
                        px: "12px",
                        py: "8px",
                        borderRadius: "12px",
                        backgroundColor: "rgba(255,255,255,0.03)",
                        border: "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <Box
                        component="a"
                        href={`https://stellar.expert/explorer/public/contract/${s.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.88)", textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {s.name.replace(/_/g, " ")}
                      </Box>
                      <Typography sx={{ fontSize: "12px", fontWeight: 600, color: s.paused ? ORANGE : GREEN, flexShrink: 0 }}>
                        {s.paused ? "Paused" : "Active"}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </BentoTile>
            ),
          },
        ]
      : []),
    {
      id: "contract",
      section: "safety",
      label: "Contract",
      value: shortContract,
      layout: "row",
      preview: (
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>
            {detail?.symbol || vault.assetCode}
          </Typography>
          <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
            {shortContract}
          </Typography>
        </Box>
      ),
      detailContent: (
        <ContractsTreeBentoTile
          vault={vault}
          detail={detail}
          detailLoading={detailLoading}
          onCopyAddress={(addr) => copyText(addr, "addr")}
        />
      ),
    },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%", pb: { xs: "6rem", md: "3rem" } }}>
      <Breadcrumbs
        trail={[
          { label: "Vaults", href: "/earn/vaults" },
          { label: vault.name },
        ]}
      />

      <Layout>
        {/* LEFT MAIN COLUMN — open hero header directly above 24px Portals cards */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
          {/* OPEN TOKEN HERO HEADER — stacked on mobile, title/meta beside 64px icon on desktop */}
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
            {/* 64px Token Icon + flush 22px rounded-square protocol badge */}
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
              <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="64px" />
              {meta.logo && (
                <Box
                  sx={{
                    position: "absolute",
                    right: "-5px",
                    bottom: "-3px",
                    width: "22px",
                    height: "22px",
                    borderRadius: "16.6667%",
                    border: "1px solid rgba(255, 255, 255, 0.10)",
                    backgroundColor: meta.logo.endsWith(".svg") ? "#141414" : "transparent",
                    p: meta.logo.endsWith(".svg") ? "2.5px" : 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                  }}
                >
                  <Box
                    component="img"
                    src={meta.logo}
                    alt={meta.name}
                    sx={{
                      width: "100%",
                      height: "100%",
                      objectFit: meta.logo.endsWith(".svg") ? "contain" : "cover",
                      display: "block",
                    }}
                  />
                </Box>
              )}
            </Box>

            {/* Title (exact 32px / 500 weight / -0.03em) */}
            <Typography
              component="h1"
              sx={{
                gridArea: "title",
                minWidth: 0,
                mt: { xs: "4px", sm: 0 },
                fontSize: { xs: "24px", sm: "32px" },
                fontWeight: 500,
                letterSpacing: "-0.03em",
                lineHeight: { xs: "28px", sm: "36px" },
                color: "#FFFFFF",
              }}
            >
              {vault.name}
            </Typography>

            {/* Utility icons (all live actions) */}
            <Box
              sx={{
                gridArea: "actions",
                justifySelf: "end",
                alignSelf: { xs: "start", sm: "center" },
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <ActionIconBtn
                label={copiedAddr ? "Copied contract" : "Copy vault contract"}
                onClick={() => copyText(vault.address, "addr")}
              >
                {copiedAddr ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <ContentCopyOutlinedIcon sx={{ fontSize: "14px" }} />}
              </ActionIconBtn>
              <ActionIconBtn
                label={copiedUrl ? "Copied URL" : "Copy page URL"}
                onClick={() => copyText(typeof window !== "undefined" ? window.location.href : "", "url")}
              >
                {copiedUrl ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <IosShareRoundedIcon sx={{ fontSize: "14px" }} />}
              </ActionIconBtn>
              <ActionIconBtn
                label="View contract on Stellar Expert"
                href={`https://stellar.expert/explorer/public/contract/${vault.address}`}
              >
                <OpenInNewRoundedIcon sx={{ fontSize: "14px" }} />
              </ActionIconBtn>
            </Box>

            {/* Ticker & Pills (left) + Underlying Token Pill (right end) */}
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
                  {detail?.symbol || vault.assetCode}
                </Typography>
                <Box
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    height: "24px",
                    px: "8px",
                    borderRadius: "9999px",
                    backgroundColor: "transparent",
                    border: "1px solid rgba(255,255,255,0.10)",
                    fontSize: "13px",
                    fontWeight: 500,
                    lineHeight: "18px",
                    color: "rgba(255,255,255,0.6)",
                  }}
                >
                  <PercentRoundedIcon sx={{ fontSize: "12px", color: "rgba(255,255,255,0.6)" }} />
                  Yield
                </Box>
                {vault.paused && (
                  <Box
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      height: "24px",
                      px: "9px",
                      borderRadius: "9999px",
                      backgroundColor: "rgba(212, 134, 85, 0.14)",
                      border: "1px solid rgba(212, 134, 85, 0.32)",
                      fontSize: "13px",
                      fontWeight: 500,
                      color: ORANGE,
                    }}
                  >
                    Paused
                  </Box>
                )}
              </Box>

              {/* Underlying asset chip linking to Seidar token page */}
              <Box
                component={Link}
                href={tokenPageHref}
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
                <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="16px" />
                {vault.assetCode}
              </Box>
            </Box>
          </Box>

          {/* CARD 1: CHART & METRIC TABS CARD */}
          <PortalsCard sx={{ overflow: "hidden" }}>
            <VaultChartCard
              key={vault.address}
              vault={vault}
              detail={detail}
              detailLoading={detailLoading}
              historyLoading={chartHistoryLoading}
              seriesByMetric={seriesByMetric}
              isConnected={isConnected}
              deposited={deposited}
              depositedUsd={mine?.usd ?? 0}
              yearly={yearly}
              sharePct={sharePct}
              posLoading={posLoading}
            />
          </PortalsCard>

          {/* CARD 3: GROUPED VAULT OVERVIEW — Compact clickable mobile card + sheet (< md), 8-col bento mosaic (md+) */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "22px" }}>
            <EarnDetailMobileOverview
              idPrefix="vault-mob"
              sections={bentoSections}
              entity={{
                icon: <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="40px" />,
                protocolLogo: meta.logo,
                protocolName: meta.name,
                title: vault.name,
                subtitle: detail?.symbol || vault.assetCode,
              }}
              metrics={mobileVaultMetrics}
            />

            <Box sx={{ display: { xs: "none", md: "flex" }, flexDirection: "column", gap: "22px" }}>
            <BentoSectionPills
              sections={bentoSections}
              active={bentoSection}
              onSelect={jumpToBento}
              label="Vault overview sections"
            />

            <BentoSection id="vault-bento-performance" label="Performance" icon={<ShowChartRoundedIcon />}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "repeat(4, minmax(0, 1fr))",
                    md: "repeat(8, minmax(0, 1fr))",
                  },
                  gap: "8px",
                  alignItems: "stretch",
                }}
              >
                {/* APY Gauge (4 cols) + Flow Dot-Matrix (2 cols) + Net Daily Flow Hatched Bar (2 cols) */}
                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                  <ApyBentoTile vault={vault} detail={detail} apySeries={seriesByMetric.apy} />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                  <FlowMatrixBentoTile flowSeries={seriesByMetric.flow} />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                  <NetFlowBentoTile vault={vault} netDailyFlowUsd={netDailyFlowUsd} />
                </Box>
              </Box>
            </BentoSection>

            <BentoSection id="vault-bento-liquidity" label="Liquidity" icon={<WaterDropOutlinedIcon />}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "repeat(4, minmax(0, 1fr))",
                    md: "repeat(8, minmax(0, 1fr))",
                  },
                  gap: "8px",
                  alignItems: "stretch",
                }}
              >
                {/* TVL Baseline Mini-Chart (4 cols) + Contracts & Depositors Tree (3 cols) + Fee/Exit Stack (1 col) */}
                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                  <TvlBentoTile vault={vault} tvlSeries={seriesByMetric.tvl} protocolName={meta.name} />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 3", md: "span 3" }, display: "flex", flexDirection: "column" }}>
                  <ContractsTreeBentoTile
                    vault={vault}
                    detail={detail}
                    detailLoading={detailLoading}
                    onCopyAddress={(addr) => copyText(addr, "addr")}
                  />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 1", md: "span 1" }, display: "flex", flexDirection: "column" }}>
                  <ExitTermsMiniStack vault={vault} perfFeeBps={perfFeeBps} detailLoading={detailLoading} />
                </Box>
              </Box>
            </BentoSection>

            <BentoSection id="vault-bento-safety" label="Safety" icon={<VerifiedUserOutlinedIcon />}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1fr",
                    sm: "repeat(4, minmax(0, 1fr))",
                    md: "repeat(8, minmax(0, 1fr))",
                  },
                  gap: "8px",
                  alignItems: "stretch",
                }}
              >
                {/* Risk 4-Tier Bar (2 cols) + Wrapping Depth Arcs (2 cols) + Revenue Model (4 cols) */}
                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                  <RiskBentoTile vault={vault} hasHistory={hasHistory} />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                  <WrappingDepthBentoTile vault={vault} detail={detail} issuer={issuer} tokenPageHref={tokenPageHref} />
                </Box>

                <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                  <RevenueModelBentoTile
                    vault={vault}
                    detail={detail}
                    issuer={issuer}
                    tokenPageHref={tokenPageHref}
                    strategiesCount={strategies.length}
                  />
                </Box>

                {/* Optional live Active Strategies strip when vault exposes underlying Soroban strategies */}
                {strategies.length > 0 && (
                  <BentoTile sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 8" }, gap: "10px" }}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <AccountTreeOutlinedIcon sx={{ fontSize: "15px", color: "rgba(255,255,255,0.52)" }} />
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 500, color: "rgba(255,255,255,0.78)" }}>
                        Active Strategies
                      </Typography>
                    </Box>
                    <Box
                      sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
                        gap: "8px",
                      }}
                    >
                      {strategies.map((s) => (
                        <Box
                          key={s.address}
                          sx={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "12px",
                            px: "12px",
                            py: "8px",
                            borderRadius: "12px",
                            backgroundColor: "rgba(255,255,255,0.03)",
                            border: "1px solid rgba(255,255,255,0.06)",
                          }}
                        >
                          <Box
                            component="a"
                            href={`https://stellar.expert/explorer/public/contract/${s.address}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            sx={{
                              fontSize: "13px",
                              fontWeight: 500,
                              color: "rgba(255,255,255,0.88)",
                              textDecoration: "none",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              "&:hover": { color: "#FFFFFF", textDecoration: "underline" },
                            }}
                          >
                            {s.name.replace(/_/g, " ")}
                          </Box>
                          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: s.paused ? ORANGE : GREEN, flexShrink: 0 }}>
                            {s.paused ? "Paused" : "Active"}
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  </BentoTile>
                )}
              </Box>
            </BentoSection>
            </Box>
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY DEPOSIT / WITHDRAW ZAP COLUMN — hidden on mobile (opened from floating bottom bar) */}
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
          <VaultActionPanel
            vault={vault}
            detail={detail}
            issuer={issuer}
            tab={tab}
            onTab={(mode) => {
              setTab(mode);
              router.replace(`/earn/vaults/view?address=${address}&mode=${mode}`, { scroll: false });
            }}
            deposited={deposited}
            mineShares={mine?.shares ?? null}
            walletBal={walletBal}
            vaultPrice={price}
            posLoading={posLoading}
            balLoading={balLoading}
          />
        </Box>
      </Layout>

      {/* FULL-WIDTH BOTTOM ACTIVITY / HOLDERS CARD (spans entire width below the 2-col layout with sticky header) */}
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
            backgroundColor: "rgba(9, 9, 9, 0.92)",
            backdropFilter: "blur(12px)",
            borderTopLeftRadius: "24px",
            borderTopRightRadius: "24px",
          }}
        >
          <Box role="tablist" aria-label="Vault activity and holders" sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <ButtonBase
              type="button"
              role="tab"
              aria-selected={bottomTab === "activity"}
              onClick={() => setBottomTab("activity")}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                height: "36px",
                px: "14px",
                borderRadius: "10px",
                backgroundColor: bottomTab === "activity" ? "#171717" : "transparent",
                border: "1px solid",
                borderColor: bottomTab === "activity" ? "rgba(255,255,255,0.10)" : "transparent",
                fontSize: "13.5px",
                fontWeight: 500,
                color: bottomTab === "activity" ? "#FFFFFF" : "rgba(255,255,255,0.56)",
                transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
                "&:hover": {
                  color: "#FFFFFF",
                  backgroundColor: bottomTab === "activity" ? "#171717" : "rgba(255,255,255,0.04)",
                },
              }}
            >
              <ActivityGlyph />
              Activity
            </ButtonBase>

            <ButtonBase
              type="button"
              role="tab"
              aria-selected={bottomTab === "holders"}
              onClick={() => setBottomTab("holders")}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "7px",
                height: "36px",
                px: "14px",
                borderRadius: "10px",
                backgroundColor: bottomTab === "holders" ? "#171717" : "transparent",
                border: "1px solid",
                borderColor: bottomTab === "holders" ? "rgba(255,255,255,0.10)" : "transparent",
                fontSize: "13.5px",
                fontWeight: 500,
                color: bottomTab === "holders" ? "#FFFFFF" : "rgba(255,255,255,0.56)",
                transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
                "&:hover": {
                  color: "#FFFFFF",
                  backgroundColor: bottomTab === "holders" ? "#171717" : "rgba(255,255,255,0.04)",
                },
              }}
            >
              <GroupOutlinedIcon sx={{ fontSize: "16px" }} />
              Holders
              {typeof holdersCountBadge === "number" && holdersCountBadge > 0 && (
                <Box
                  component="span"
                  sx={{
                    px: "6px",
                    py: "1px",
                    borderRadius: "9999px",
                    backgroundColor: "rgba(255,255,255,0.08)",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    lineHeight: "16px",
                    color: bottomTab === "holders" ? "#FFFFFF" : "rgba(255,255,255,0.64)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {holdersCountBadge}
                </Box>
              )}
            </ButtonBase>
          </Box>

          {bottomTab === "activity" ? (
            <ActivityScopeToggle scope={me ? activityScope : "all"} onChange={setActivityScope} disabled={!me} />
          ) : myHolderRow ? (
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                height: "28px",
                px: "10px",
                borderRadius: "9999px",
                backgroundColor: "rgba(55, 174, 127, 0.12)",
                border: "1px solid rgba(55, 174, 127, 0.28)",
                fontSize: "12.5px",
                fontWeight: 600,
                color: GREEN,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              Your rank #{myHolderRow.rank} · {myHolderRow.pct < 0.01 ? "<0.01%" : `${myHolderRow.pct.toFixed(2)}%`}
            </Box>
          ) : null}
        </Box>
        <Box sx={{ px: { xs: "12px", sm: "16px" }, pb: "16px", width: "100%", overflowX: { xs: "visible", md: "auto" } }}>
          {bottomTab === "activity" ? (
            <EarnActivityTable
              key={activityScope}
              mode="vault"
              rows={visibleVaultActivityRows}
              loading={vaultActResp.loading}
              emptyText={activityScope === "mine" ? "No activity from your wallet in this vault" : "No recent activity in this vault"}
              tvlUsd={vault.tvlUsd}
              volume24hUsd={vaultActResp.value?.volume24hUsd ?? null}
              avgUsd={vaultActResp.value?.avgUsd ?? null}
              pageSize={10}
            />
          ) : (
            <VaultHoldersTable
              data={vaultHoldersResp.value}
              loading={vaultHoldersResp.loading}
              assetCode={vault.assetCode}
              assetContract={vault.asset}
              assetIssuer={issuer}
              me={me}
              pageSize={10}
            />
          )}
        </Box>
      </PortalsCard>

      {/* Mobile floating bottom Search + Deposit / Withdraw bar */}
      <EarnDetailMobileBar
        primaryLabel="Deposit"
        secondaryLabel="Withdraw"
        onPrimary={() => {
          setTab("deposit");
          setMobileActionOpen(true);
        }}
        onSecondary={() => {
          setTab("withdraw");
          setMobileActionOpen(true);
        }}
        sheetOpen={mobileActionOpen}
        onCloseSheet={() => setMobileActionOpen(false)}
      >
        {mobileActionOpen && (
          <VaultActionPanel
            vault={vault}
            detail={detail}
            issuer={issuer}
            tab={tab}
            onTab={(mode) => {
              setTab(mode);
              router.replace(`/earn/vaults/view?address=${address}&mode=${mode}`, { scroll: false });
            }}
            deposited={deposited}
            mineShares={mine?.shares ?? null}
            walletBal={walletBal}
            vaultPrice={price}
            posLoading={posLoading}
            balLoading={balLoading}
          />
        )}
      </EarnDetailMobileBar>
    </Box>
  );
}
