"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useAlerts } from "@/components/common/Alerts";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { EarnDetailPageSkeleton } from "@/components/layout/PageSkeletons";
import { assetHref, useMarketAssets } from "@/components/market/marketData";
import ActivityTable from "@/components/transactions/ActivityTable";
import { useActivity } from "@/components/transactions/useActivity";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import { usePortfolio, useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import { Breadcrumbs } from "./EarnUI";
import { pct } from "./lendData";
import { useVaultList, vaultProtocol, type VaultDetailInfo } from "./vaultData";
import VaultActionPanel, { type VaultActionMode } from "./VaultActionPanel";
import {
  ApyBentoTile,
  BentoTile,
  ContractsTreeBentoTile,
  ExitTermsMiniStack,
  FlowMatrixBentoTile,
  NetFlowBentoTile,
  RevenueModelBentoTile,
  SignalBentoTile,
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

// Outer card: Seidar neutral obsidian surface (#0F0F0F) with 24px roundness.
const PortalsCard = styled(Box)(({ theme }) => ({
  borderRadius: "24px",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `1px solid ${theme.palette.border.main1000}`,
  minWidth: 0,
}));

const SECTION_HEADING_SX = {
  fontSize: "15.5px",
  fontWeight: 500,
  lineHeight: "20px",
  color: "#FFFFFF",
} as const;

const BENTO_LABEL_SX = {
  fontSize: "13.5px",
  fontWeight: 500,
  lineHeight: "18px",
  color: "rgba(255,255,255,0.48)",
} as const;

const BENTO_VALUE_SX = {
  fontSize: "20px",
  fontWeight: 500,
  lineHeight: "24px",
  letterSpacing: "-0.025em",
  color: "#FFFFFF",
  fontVariantNumeric: "tabular-nums",
} as const;

type SectionKey = "potential" | "liquidity" | "position" | "about";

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
  const [activeSection, setActiveSection] = useState<SectionKey>("potential");
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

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
  const activity = useActivity(me ? [me] : [], "positions");
  const vaultActivity = useMemo(() => activity.items.filter((i) => i.counterparty === address), [activity.items, address]);

  // Match underlying token in market list for token link and mark-to-market TVL fallback when snapshots are sparse
  const underlyingMarket = useMemo(() => {
    if (!vault) return null;
    const base = vault.assetCode.split("/")[0]?.toUpperCase() ?? "";
    return marketAssets.find((a) => a.code.toUpperCase() === base) ?? null;
  }, [vault, marketAssets]);

  // Build real multi-metric chart series (100% live data: snapshots + detail history + underlying live spark)
  const seriesByMetric = useMemo<Record<VaultChartMetric, ChartPoint[]>>(() => {
    if (!vault) return { position: [], apy: [], tvl: [], price: [], flow: [] };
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
  }, [vault, detail, snapResp.value, underlyingMarket, mine?.usd]);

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

  const jumpToSection = (key: SectionKey) => {
    setActiveSection(key);
    const el = document.getElementById(`vault-sec-${key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const sectionTabs: { id: SectionKey; label: string; icon: React.ReactNode }[] = [
    { id: "potential", label: "Potential", icon: <PercentRoundedIcon sx={{ fontSize: "15px" }} /> },
    { id: "liquidity", label: "Liquidity", icon: <WaterDropOutlinedIcon sx={{ fontSize: "15px" }} /> },
    { id: "about", label: "About", icon: <InfoOutlinedIcon sx={{ fontSize: "15px" }} /> },
    { id: "position", label: "Position", icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "15px" }} /> },
  ];

  const hasHistory =
    seriesByMetric.apy.length >= 2 || seriesByMetric.tvl.length >= 2 || seriesByMetric.price.length >= 2;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%", pb: "3rem" }}>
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
                {vault.curator && (
                  <Box
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      height: "24px",
                      px: "9px",
                      borderRadius: "9999px",
                      backgroundColor: "transparent",
                      border: "1px solid rgba(255,255,255,0.10)",
                      fontSize: "13px",
                      fontWeight: 500,
                      lineHeight: "18px",
                      color: "rgba(255,255,255,0.6)",
                    }}
                  >
                    Curated by {vault.curator}
                  </Box>
                )}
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
              vault={vault}
              detail={detail}
              detailLoading={detailLoading}
              seriesByMetric={seriesByMetric}
              isConnected={isConnected}
              deposited={deposited}
              depositedUsd={mine?.usd ?? 0}
              posLoading={posLoading}
            />
          </PortalsCard>

          {/* CARD 3: 8-COLUMN BENTO OVERVIEW (APY / TVL / Flow / Revenue / Signal / Depth / Contracts / Position) */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Section nav bar (no bottom horizontal rule) */}
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "4px",
                flexWrap: "wrap",
              }}
            >
              {sectionTabs.map((s) => {
                const on = activeSection === s.id;
                return (
                  <ButtonBase
                    key={s.id}
                    onClick={() => jumpToSection(s.id)}
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      height: "34px",
                      px: "13px",
                      borderRadius: "10px",
                      fontSize: "13.5px",
                      fontWeight: on ? 600 : 500,
                      color: on ? "#FFFFFF" : "rgba(255,255,255,0.52)",
                      backgroundColor: on ? "#171717" : "transparent",
                      border: on ? "1px solid rgba(255,255,255,0.08)" : "1px solid transparent",
                      transition: "all 130ms ease",
                      "&:hover": { color: "#FFFFFF" },
                    }}
                  >
                    {s.icon}
                    {s.label}
                  </ButtonBase>
                );
              })}
            </Box>

            {/* ROW 1 + ROW 2 + ROW 3: 8-COLUMN BENTO MOSAIC */}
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
              {/* ROW 1: APY Gauge (4 cols) + TVL Baseline Mini-Chart (4 cols) */}
              <Box
                id="vault-sec-potential"
                sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column", scrollMarginTop: "5.5rem" }}
              >
                <ApyBentoTile vault={vault} detail={detail} apySeries={seriesByMetric.apy} />
              </Box>

              <Box
                id="vault-sec-liquidity"
                sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column", scrollMarginTop: "5.5rem" }}
              >
                <TvlBentoTile vault={vault} tvlSeries={seriesByMetric.tvl} protocolName={meta.name} />
              </Box>

              {/* ROW 2: Flow Dot-Matrix (2 cols) + Net Daily Flow Hatched Bar (2 cols) + Revenue Model (4 cols) */}
              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                <FlowMatrixBentoTile flowSeries={seriesByMetric.flow} />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                <NetFlowBentoTile vault={vault} netDailyFlowUsd={netDailyFlowUsd} />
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

              {/* ROW 3: Signal 4-Tier Bar (2 cols) + Wrapping Depth Arcs (2 cols) + Contracts Tree (3 cols) + Fee/Exit Stack (1 col) */}
              <Box
                id="vault-sec-about"
                sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column", scrollMarginTop: "5.5rem" }}
              >
                <SignalBentoTile vault={vault} hasHistory={hasHistory} />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                <WrappingDepthBentoTile vault={vault} detail={detail} issuer={issuer} tokenPageHref={tokenPageHref} />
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

            {/* SECTION: POSITION & PROJECTION */}
            <Box id="vault-sec-position" sx={{ display: "flex", flexDirection: "column", gap: "10px", scrollMarginTop: "5.5rem", pt: "4px" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Your Position</Typography>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
                  gap: "8px",
                }}
              >
                <BentoTile sx={{ gap: "6px" }}>
                  <Typography sx={BENTO_LABEL_SX}>Deposited</Typography>
                  <Typography sx={BENTO_VALUE_SX} noWrap>
                    <Shimmer on={posLoading} width="6rem" height="1.4rem">{`${formatAmount(deposited, 4)} ${vault.assetCode}`}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums" }}>
                    <Shimmer on={posLoading} width="4rem" height="0.9rem">{formatUsd(mine?.usd ?? 0)}</Shimmer>
                  </Typography>
                </BentoTile>

                <BentoTile sx={{ gap: "6px" }}>
                  <Typography sx={BENTO_LABEL_SX}>Est. Yearly</Typography>
                  <Typography sx={{ ...BENTO_VALUE_SX, color: yearly && !posLoading ? GREEN : "#FFFFFF" }} noWrap>
                    <Shimmer on={posLoading} width="4.5rem" height="1.4rem">{yearly != null ? formatUsd(yearly) : "—"}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>at current APY</Typography>
                </BentoTile>

                <BentoTile sx={{ gap: "6px" }}>
                  <Typography sx={BENTO_LABEL_SX}>Share of Vault</Typography>
                  <Typography sx={BENTO_VALUE_SX} noWrap>
                    <Shimmer on={posLoading} width="3.5rem" height="1.4rem">{pct(sharePct, sharePct > 0 && sharePct < 0.01 ? 4 : 2)}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>of total TVL</Typography>
                </BentoTile>

                <BentoTile sx={{ gap: "6px" }}>
                  <Typography sx={BENTO_LABEL_SX}>Share Price</Typography>
                  <Typography sx={BENTO_VALUE_SX} noWrap>
                    <Shimmer on={detailLoading && vault.sharePrice == null} width="5rem" height="1.4rem">
                      {detail?.sharePrice != null ? detail.sharePrice.toFixed(6) : vault.sharePrice != null ? vault.sharePrice.toFixed(6) : "—"}
                    </Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)" }}>in {vault.assetCode}</Typography>
                </BentoTile>
              </Box>
            </Box>
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY DEPOSIT / WITHDRAW ZAP COLUMN — natural height so its bottom aligns flush above Activity */}
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            "@media (min-width: calc(75rem + 0.0625rem))": {
              position: "sticky",
              top: "6.5rem",
              maxHeight: "calc(100dvh - 7.5rem)",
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

      {/* FULL-WIDTH BOTTOM ACTIVITY CARD (spans entire width below the 2-col layout with sticky header) */}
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
            top: "5.5rem",
            zIndex: 3,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            px: "16px",
            py: "12px",
            backgroundColor: "rgba(15, 15, 15, 0.92)",
            backdropFilter: "blur(12px)",
            borderTopLeftRadius: "24px",
            borderTopRightRadius: "24px",
          }}
        >
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "7px",
              height: "36px",
              px: "14px",
              borderRadius: "10px",
              backgroundColor: "#171717",
              border: "1px solid rgba(255,255,255,0.08)",
              fontSize: "13.5px",
              fontWeight: 500,
              color: "#FFFFFF",
            }}
          >
            <ActivityGlyph />
            Activity
          </Box>
        </Box>
        <Box sx={{ px: "16px", pb: "16px", width: "100%", overflowX: "auto" }}>
          <ActivityTable items={vaultActivity} loading={activity.loading && vaultActivity.length === 0} multi={false} />
        </Box>
      </PortalsCard>
    </Box>
  );
}
