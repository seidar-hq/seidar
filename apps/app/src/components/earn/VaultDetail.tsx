"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import CalculateOutlinedIcon from "@mui/icons-material/CalculateOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import GroupOutlinedIcon from "@mui/icons-material/GroupOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useAlerts } from "@/components/common/Alerts";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { assetHref, useMarketAssets } from "@/components/market/marketData";
import ActivityTable from "@/components/transactions/ActivityTable";
import { useActivity } from "@/components/transactions/useActivity";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd, floorAmount } from "@/lib/format";
import { runBuilt, toBase, type TxStep } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { usePortfolio, useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { AmountBox, DetailRows, type DetailRow } from "./ActionCard";
import { Breadcrumbs, ContractRow, pinnedColumn, usePinnedColumn } from "./EarnUI";
import { compactUsd, pct } from "./lendData";
import { apyText, useVaultList, vaultProtocol, withdrawalText, type VaultDetailInfo } from "./vaultData";
import VaultChartCard, { type ChartPoint, type VaultChartMetric } from "./VaultChartCard";
import VaultProjection from "./VaultProjection";

const GREEN = "#37AE7F";
const RED = "#E85B5B";
const ORANGE = "#D48655";

const Layout = styled(Box)({
  display: "grid",
  gap: "8px",
  gridTemplateColumns: "minmax(0, 1fr) 23.5rem",
  alignItems: "start",
  marginTop: "0.25rem",
  paddingBottom: "3rem",
  "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
});

// Outer card: Seidar neutral obsidian surface (#0F0F0F) with Portals 24px roundness.
const PortalsCard = styled(Box)(({ theme }) => ({
  borderRadius: "24px",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `1px solid ${theme.palette.border.main1000}`,
  minWidth: 0,
}));

// Inner bento tile: Seidar neutral #141414 inset with Portals 30px roundness.
const BentoTile = styled(Box)(({ theme }) => ({
  borderRadius: "30px",
  backgroundColor: theme.palette.mode === "dark" ? "#141414" : theme.palette.surfaceBg.softInset,
  border: `1px solid ${theme.palette.mode === "dark" ? "rgba(255, 255, 255, 0.08)" : theme.palette.border.main1000}`,
  padding: "16px 20px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  minWidth: 0,
}));

// Exact Portals detail typography tokens (measured from portals-asset/index.html).
const SECTION_HEADING_SX = {
  fontSize: "17px",
  fontWeight: 500,
  lineHeight: "20px",
  color: "#FFFFFF",
} as const;

const BENTO_LABEL_SX = {
  fontSize: "15px",
  fontWeight: 500,
  lineHeight: "20px",
  letterSpacing: "0.011em",
  color: "rgba(255,255,255,0.4)",
} as const;

const BENTO_VALUE_SX = {
  fontSize: "24px",
  fontWeight: 500,
  lineHeight: "24px",
  letterSpacing: "-0.03em",
  color: "#FFFFFF",
  fontVariantNumeric: "tabular-nums",
} as const;

type Mode = "deposit" | "withdraw";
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

/** Portals-style horizontal green range track with tick marks and active thumb indicator. */
function RangeBar({
  minLabel,
  maxLabel,
  ratio,
}: {
  minLabel: string;
  maxLabel: string;
  ratio: number;
}) {
  const clamped = Math.max(8, Math.min(92, ratio * 100));
  return (
    <Box
      sx={{
        position: "relative",
        height: "32px",
        borderRadius: "9999px",
        background: "linear-gradient(90deg, rgba(55, 174, 127, 0.12) 0%, rgba(55, 174, 127, 0.34) 100%)",
        border: "1px solid rgba(55, 174, 127, 0.22)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        px: "6px",
        mt: "auto",
        overflow: "hidden",
      }}
    >
      {/* Subtle vertical tick marks */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: "0 46px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          pointerEvents: "none",
          opacity: 0.28,
        }}
      >
        {Array.from({ length: 12 }, (_, i) => (
          <Box key={i} sx={{ width: "1px", height: "8px", backgroundColor: "#FFFFFF" }} />
        ))}
      </Box>

      {/* Active position marker */}
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          left: `${clamped.toFixed(1)}%`,
          top: "3px",
          bottom: "3px",
          width: "8px",
          borderRadius: "9999px",
          backgroundColor: GREEN,
          transform: "translateX(-50%)",
          boxShadow: "0 0 10px rgba(55, 174, 127, 0.65)",
          zIndex: 2,
        }}
      />

      <Box
        sx={{
          position: "relative",
          zIndex: 3,
          px: "8px",
          py: "2px",
          borderRadius: "9999px",
          backgroundColor: "rgba(15, 15, 15, 0.85)",
          border: "1px solid rgba(255,255,255,0.10)",
          fontSize: "11.5px",
          fontWeight: 600,
          color: "rgba(255,255,255,0.88)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {minLabel}
      </Box>
      <Box
        sx={{
          position: "relative",
          zIndex: 3,
          px: "8px",
          py: "2px",
          borderRadius: "9999px",
          backgroundColor: "rgba(15, 15, 15, 0.85)",
          border: "1px solid rgba(255,255,255,0.10)",
          fontSize: "11.5px",
          fontWeight: 600,
          color: "rgba(255,255,255,0.88)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {maxLabel}
      </Box>
    </Box>
  );
}

export default function VaultDetail() {
  const pinnedColumnProps = usePinnedColumn();
  const params = useSearchParams();
  const router = useRouter();
  const alerts = useAlerts();
  const address = params.get("address") ?? "";
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;
  const { rows, loading } = useVaultList();
  const { assets: marketAssets } = useMarketAssets();
  const { byContract } = useTokenCatalogue();
  const vault = rows.find((r) => r.address === address);
  const [tab, setTab] = useState<Mode>(params.get("mode") === "withdraw" ? "withdraw" : "deposit");
  const [amount, setAmount] = useState("");
  const [activeSection, setActiveSection] = useState<SectionKey>("potential");
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; steps: TxStep[]; error: string | null }>({ open: false, steps: [], error: null });

  useEffect(() => setAmount(""), [tab]);

  const detailResp = useShared<{ ok?: boolean; detail?: VaultDetailInfo } | null>(
    vault ? `vaultdetail:${vault.protocol}:${address}` : null,
    () => apiJson(`/api/vaults/detail?protocol=${vault!.protocol}&address=${address}`, undefined, 90_000),
    600_000,
  );
  const detail = detailResp.value?.detail;
  const detailLoading = detailResp.loading && !detail;

  // Fetch real historical snapshots (APY, TVL, PPS) for protocols backed by vault_snapshots
  const snapProtocol = vault && (vault.protocol === "defindex" || vault.protocol === "upshift") ? vault.protocol : null;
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
    let tvlSeries: ChartPoint[] = (snap?.tvl ?? []).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0);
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

    // 4. Net flow series derived from real TVL snapshots deltas
    const flowSeries: ChartPoint[] = [];
    if (tvlSeries.length >= 3) {
      for (let i = 1; i < tvlSeries.length; i++) {
        flowSeries.push({ t: tvlSeries[i].t, v: tvlSeries[i].v - tvlSeries[i - 1].v });
      }
    }

    // 5. User position USD trajectory derived from live current position × historical share-price ratio
    const posUsd = mine?.usd ?? 0;
    const positionSeries: ChartPoint[] = [];
    if (posUsd > 0 && priceSeries.length >= 2) {
      const lastPps = priceSeries[priceSeries.length - 1].v;
      if (lastPps > 0) {
        for (const p of priceSeries) {
          positionSeries.push({ t: p.t, v: posUsd * (p.v / lastPps) });
        }
      }
    }

    return { position: positionSeries, apy: apySeries, tvl: tvlSeries, price: priceSeries, flow: flowSeries };
  }, [vault, detail, snapResp.value, underlyingMarket, mine?.usd]);

  if (!vault) {
    return (
      <PortalsCard sx={{ mt: "0.4rem", p: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <Breadcrumbs backTo="/earn/vaults" trail={[{ label: "Earn", href: "/earn" }, { label: "Vaults", href: "/earn/vaults" }, { label: "Vault" }]} />
        <Typography sx={{ color: "grey.200", fontSize: "15px" }}>
          {loading ? "Loading vault…" : "Vault not found. Pick one from Vaults."}
        </Typography>
      </PortalsCard>
    );
  }

  const meta = vaultProtocol(vault.protocol);
  const deposited = mine?.underlying[0]?.amount ?? 0;
  const walletBal = held?.amount ?? 0;
  const n = Number(amount || 0);
  const available = tab === "deposit" ? walletBal : deposited;
  const atMax = n > 0 && Math.abs(n - available) < 1e-9;
  const yearly = vault.apyPct != null ? ((mine?.usd ?? 0) * vault.apyPct) / 100 : null;
  const sharePct = vault.tvlUsd > 0 ? ((mine?.usd ?? 0) / vault.tvlUsd) * 100 : 0;
  const flatShares = detail?.rewardsPaidSeparately === true;
  const perfFeeBps = detail?.feesBps?.performanceFee ?? detail?.feesBps?.vaultFee;
  const strategies = detail?.assets?.flatMap((a) => a.strategies ?? []) ?? [];
  const tokenPageHref = underlyingMarket
    ? assetHref(underlyingMarket)
    : assetHref({ code: vault.assetCode, issuer, contract: issuer ? null : vault.asset });

  // Compute live APY range for Potential card bar
  const apyRange = (() => {
    const vals = [
      vault.apyPct,
      detail?.ownApy7d,
      detail?.ownApy30d,
      ...seriesByMetric.apy.map((p) => p.v),
    ].filter((v): v is number => v != null && Number.isFinite(v) && v >= 0);
    if (!vals.length) return { lo: 0, hi: 0, ratio: 0.5 };
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const cur = vault.apyPct ?? vals[0];
    const ratio = hi > lo ? (cur - lo) / (hi - lo) : 0.72;
    return { lo, hi, ratio };
  })();

  const blocker = (() => {
    if (!isConnected) return null;
    if (tab === "deposit" && vault.paused) return "Vault paused";
    if (tab === "withdraw" && posLoading) return "Loading your position…";
    if (tab === "deposit" && balLoading) return "Loading your balance…";
    if (tab === "withdraw" && deposited <= 0) return "Nothing deposited";
    if (!(n > 0)) return "Enter an amount";
    if (tab === "deposit" && n > walletBal + 1e-9) return `Insufficient ${vault.assetCode} balance`;
    if (tab === "withdraw" && n > deposited + 1e-9) return "More than deposited";
    return null;
  })();

  const submit = async () => {
    if (!activeWallet) return;
    const base = { protocol: vault.protocol, vault: vault.address, caller: activeWallet.address, slippageBps: 50 };
    const body =
      tab === "withdraw" && atMax
        ? vault.protocol === "sentora"
          ? { ...base, action: "withdraw", shares: "max" }
          : { ...base, action: "withdraw-shares", shares: mine?.shares ?? "0" }
        : { ...base, action: tab, amounts: [toBase(amount, vault.assetDecimals) ?? "0"] };
    const label = `${tab === "deposit" ? "Deposit" : "Withdraw"} ${atMax && tab === "withdraw" ? "all" : amount} ${vault.assetCode} · ${vault.name}`;
    setTx({ open: true, steps: [{ key: "s0", label, status: "building" }], error: null });
    try {
      const r = await runBuilt("/api/vaults/build", body, activeWallet, (steps) => setTx((t) => ({ ...t, steps })));
      if (!r.unsigned) setAmount("");
    } catch (e) {
      setTx((t) => ({ ...t, error: e instanceof Error ? e.message : String(e) }));
    }
  };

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

  const details: DetailRow[] = [
    { label: "APY", value: apyText(vault), color: GREEN },
    { label: "Withdrawals", value: withdrawalText(vault) },
  ];
  if (tab === "deposit" && n > 0 && vault.apyPct != null && price != null) {
    details.push({ label: "Est. yearly earnings", value: formatUsd((n * price * vault.apyPct) / 100) });
  }
  if (perfFeeBps != null) {
    details.push({ label: "Performance fee", value: `${(perfFeeBps / 100).toFixed(1)}%` });
  }
  if (mine || posLoading) {
    details.push({
      label: "Your deposit",
      value: <Shimmer on={posLoading} width="4.5rem">{`${formatAmount(deposited, 4)} ${vault.assetCode}`}</Shimmer>,
    });
  }

  const sectionTabs: { id: SectionKey; label: string; icon: React.ReactNode }[] = [
    { id: "potential", label: "Potential", icon: <PercentRoundedIcon sx={{ fontSize: "15px" }} /> },
    { id: "liquidity", label: "Liquidity", icon: <WaterDropOutlinedIcon sx={{ fontSize: "15px" }} /> },
    { id: "position", label: "Position", icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "15px" }} /> },
    { id: "about", label: "About", icon: <InfoOutlinedIcon sx={{ fontSize: "15px" }} /> },
  ];

  const tvlDelta = vault.tvlChange7dPct ?? vault.tvlChange1dPct;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%" }}>
      <Breadcrumbs
        backTo="/earn/vaults"
        trail={[
          { label: "Earn", href: "/earn" },
          { label: "Vaults", href: "/earn/vaults" },
          { label: meta.name, href: "/earn/vaults" },
          { label: vault.name },
        ]}
      />

      <Layout>
        {/* LEFT MAIN COLUMN — open hero header directly above 24px Portals cards */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
          {/* OPEN TOKEN HERO HEADER (no card background/border behind logo and name) */}
          <Box
            sx={{
              px: "6px",
              pt: "4px",
              pb: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
              {/* 64px Token Icon (exact Portals size) + rounded-square protocol badge cleanly containing Upshift/DeFindex/Sentora */}
              <Box sx={{ position: "relative", width: "64px", height: "64px", flexShrink: 0 }}>
                <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="64px" />
                {meta.logo && (
                  <Box
                    sx={{
                      position: "absolute",
                      right: "-3px",
                      bottom: "-3px",
                      width: "24px",
                      height: "24px",
                      borderRadius: "7px",
                      backgroundColor: "#0A0A0A",
                      border: "2px solid #0A0A0A",
                      display: "grid",
                      placeItems: "center",
                      overflow: "hidden",
                      boxShadow: "0 2px 6px rgba(0,0,0,0.45)",
                    }}
                  >
                    <Box
                      component="img"
                      src={meta.logo}
                      alt={meta.name}
                      sx={{
                        width: "100%",
                        height: "100%",
                        objectFit: "contain",
                        display: "block",
                        borderRadius: "5px",
                      }}
                    />
                  </Box>
                )}
              </Box>

              {/* Utility icons (all live actions) */}
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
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
            </Box>

            {/* Title (exact 32px / 500 weight / -0.03em) + Ticker & Pills */}
            <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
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
                {vault.name}
              </Typography>

              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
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

          {/* CARD 3: SECTIONED BENTO OVERVIEW (Potential / Liquidity / Position / About) */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "22px" }}>
            {/* Portals section nav bar */}
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "4px",
                flexWrap: "wrap",
                pb: "12px",
                borderBottom: "1px solid rgba(255,255,255,0.06)",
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

            {/* SECTION: POTENTIAL */}
            <Box id="vault-sec-potential" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <PercentRoundedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Potential</Typography>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", md: "1.45fr 1fr 1fr" },
                  gap: "12px",
                }}
              >
                <BentoTile sx={{ minHeight: "168px" }}>
                  <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <Typography sx={BENTO_LABEL_SX}>APY</Typography>
                      <Typography sx={BENTO_VALUE_SX}>
                        {apyText(vault)}
                      </Typography>
                    </Box>
                    {vault.apyChange1dPp != null && Number.isFinite(vault.apyChange1dPp) && (
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "13px", fontWeight: 500, color: vault.apyChange1dPp >= 0 ? GREEN : RED }}>
                        <span>{vault.apyChange1dPp >= 0 ? "+" : ""}{vault.apyChange1dPp.toFixed(2)}pp</span>
                        <span style={{ color: "rgba(255,255,255,0.45)", fontWeight: 500 }}>today</span>
                      </Box>
                    )}
                  </Box>
                  <RangeBar
                    minLabel={`${apyRange.lo.toFixed(2)}%`}
                    maxLabel={`${apyRange.hi.toFixed(2)}%`}
                    ratio={apyRange.ratio}
                  />
                </BentoTile>

                <BentoTile sx={{ minHeight: "168px", justifyContent: "space-between" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Realized APY (7D)</Typography>
                    <Typography sx={{ ...BENTO_VALUE_SX, color: detail?.ownApy7d != null ? GREEN : "#FFFFFF" }}>
                      <Shimmer on={detailLoading} width="4.5rem" height="1.75rem">
                        {flatShares ? "N/A" : pct(detail?.ownApy7d)}
                      </Shimmer>
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pt: "8px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>30D realized</Typography>
                    <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                      <Shimmer on={detailLoading} width="3.5rem" height="1rem">
                        {flatShares ? "Paid sep." : pct(detail?.ownApy30d)}
                      </Shimmer>
                    </Typography>
                  </Box>
                </BentoTile>

                <BentoTile sx={{ minHeight: "168px", justifyContent: "space-between" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Performance Fee</Typography>
                    <Typography sx={BENTO_VALUE_SX}>
                      <Shimmer on={detailLoading} width="3.5rem" height="1.75rem">
                        {perfFeeBps != null ? `${(perfFeeBps / 100).toFixed(1)}%` : "0.0%"}
                      </Shimmer>
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pt: "8px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>Rate source</Typography>
                    <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.84)" }}>
                      {vault.apySource === "advertised" ? "Curator" : "On-chain"}
                    </Typography>
                  </Box>
                </BentoTile>
              </Box>
            </Box>

            {/* SECTION: LIQUIDITY */}
            <Box id="vault-sec-liquidity" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <WaterDropOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Liquidity</Typography>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", md: "1.45fr 1fr 1fr" },
                  gap: "12px",
                }}
              >
                <BentoTile sx={{ minHeight: "132px", justifyContent: "space-between" }}>
                  <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <Typography sx={BENTO_LABEL_SX}>TVL</Typography>
                      <Typography sx={BENTO_VALUE_SX}>
                        {compactUsd(vault.tvlUsd)}
                      </Typography>
                    </Box>
                    {tvlDelta != null && Number.isFinite(tvlDelta) && (
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "13px", fontWeight: 500, color: tvlDelta >= 0 ? GREEN : ORANGE }}>
                        <span>{tvlDelta >= 0 ? "+" : ""}{tvlDelta.toFixed(2)}%</span>
                        <span style={{ color: "rgba(255,255,255,0.45)", fontWeight: 500 }}>
                          {vault.tvlChange7dPct != null ? "this week" : "today"}
                        </span>
                      </Box>
                    )}
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "6px", color: "rgba(255,255,255,0.45)", fontSize: "13px", fontWeight: 500 }}>
                    <LockOutlinedIcon sx={{ fontSize: "14px" }} />
                    <span>Locked in {meta.name} on Stellar</span>
                  </Box>
                </BentoTile>

                <BentoTile sx={{ minHeight: "132px", justifyContent: "space-between" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Net 1D Flow</Typography>
                    <Typography
                      sx={{
                        ...BENTO_VALUE_SX,
                        color:
                          vault.flow1dUsd == null
                            ? "rgba(255,255,255,0.62)"
                            : vault.flow1dUsd > 0
                              ? GREEN
                              : vault.flow1dUsd < 0
                                ? RED
                                : "#FFFFFF",
                      }}
                    >
                      {vault.flow1dUsd != null && Number.isFinite(vault.flow1dUsd)
                        ? `${vault.flow1dUsd >= 0 ? "+" : "-"}${compactUsd(Math.abs(vault.flow1dUsd))}`
                        : "—"}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>
                    24h net vault inflow / outflow
                  </Typography>
                </BentoTile>

                <BentoTile sx={{ minHeight: "132px", justifyContent: "space-between" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Withdrawals</Typography>
                    <Typography sx={BENTO_VALUE_SX}>
                      {withdrawalText(vault)}
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      <GroupOutlinedIcon sx={{ fontSize: "14px" }} />
                      <span>Depositors</span>
                    </Box>
                    <Typography component="span" sx={{ fontSize: "13px", fontWeight: 500, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                      <Shimmer on={detailLoading} width="2.5rem" height="1rem">
                        {typeof detail?.depositors === "number" ? formatAmount(detail.depositors, 0) : "—"}
                      </Shimmer>
                    </Typography>
                  </Box>
                </BentoTile>
              </Box>
            </Box>

            {/* SECTION: POSITION & PROJECTION */}
            <Box id="vault-sec-position" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Your Position</Typography>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
                  gap: "12px",
                }}
              >
                <BentoTile>
                  <Typography sx={BENTO_LABEL_SX}>Deposited</Typography>
                  <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px" }} noWrap>
                    <Shimmer on={posLoading} width="6rem" height="1.4rem">{`${formatAmount(deposited, 4)} ${vault.assetCode}`}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)", fontVariantNumeric: "tabular-nums" }}>
                    <Shimmer on={posLoading} width="4rem" height="0.9rem">{formatUsd(mine?.usd ?? 0)}</Shimmer>
                  </Typography>
                </BentoTile>

                <BentoTile>
                  <Typography sx={BENTO_LABEL_SX}>Est. Yearly</Typography>
                  <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px", color: yearly && !posLoading ? GREEN : "#FFFFFF" }} noWrap>
                    <Shimmer on={posLoading} width="4.5rem" height="1.4rem">{yearly != null ? formatUsd(yearly) : "—"}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>at current APY</Typography>
                </BentoTile>

                <BentoTile>
                  <Typography sx={BENTO_LABEL_SX}>Share of Vault</Typography>
                  <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px" }} noWrap>
                    <Shimmer on={posLoading} width="3.5rem" height="1.4rem">{pct(sharePct, sharePct > 0 && sharePct < 0.01 ? 4 : 2)}</Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>of total TVL</Typography>
                </BentoTile>

                <BentoTile>
                  <Typography sx={BENTO_LABEL_SX}>Share Price</Typography>
                  <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px" }} noWrap>
                    <Shimmer on={detailLoading && vault.sharePrice == null} width="5rem" height="1.4rem">
                      {detail?.sharePrice != null ? detail.sharePrice.toFixed(6) : vault.sharePrice != null ? vault.sharePrice.toFixed(6) : "—"}
                    </Shimmer>
                  </Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>in {vault.assetCode}</Typography>
                </BentoTile>
              </Box>

              {vault.apyPct != null && vault.apyPct > 0 && (
                <BentoTile sx={{ gap: "14px", mt: "2px" }}>
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                    <CalculateOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.58)" }} />
                    <Typography sx={SECTION_HEADING_SX}>Yield Projection</Typography>
                  </Box>
                  <VaultProjection apyPct={vault.apyPct} startUsd={mine?.usd} />
                </BentoTile>
              )}
            </Box>

            {/* SECTION: ABOUT, STRATEGIES & CONTRACTS */}
            <Box id="vault-sec-about" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <InfoOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>About</Typography>
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1.35fr 1fr" }, gap: "12px" }}>
                <BentoTile sx={{ justifyContent: "space-between", gap: "14px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      {meta.logo && (
                        <Box component="img" src={meta.logo} alt={meta.name} sx={{ width: "20px", height: "20px", borderRadius: "5px", objectFit: "contain" }} />
                      )}
                      <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.88)" }}>
                        {meta.name} Revenue Model
                      </Typography>
                    </Box>
                    <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.72)", lineHeight: 1.55 }}>
                      {meta.about}
                    </Typography>
                  </Box>

                  {strategies.length > 0 && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", pt: "10px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <AccountTreeOutlinedIcon sx={{ fontSize: "14px", color: "rgba(255,255,255,0.52)" }} />
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "rgba(255,255,255,0.82)" }}>
                          Active Strategies
                        </Typography>
                      </Box>
                      {strategies.map((s) => (
                        <Box key={s.address} sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
                          <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.82)" }}>
                            {s.name.replace(/_/g, " ")}
                          </Typography>
                          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: s.paused ? ORANGE : GREEN }}>
                            {s.paused ? "Paused" : "Active"}
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  )}

                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        px: "9px",
                        py: "3px",
                        borderRadius: "9999px",
                        backgroundColor: "rgba(255,255,255,0.04)",
                        border: "1px solid rgba(255,255,255,0.07)",
                        fontSize: "11.5px",
                        fontWeight: 500,
                        color: "rgba(255,255,255,0.72)",
                      }}
                    >
                      <Box sx={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: GREEN }} />
                      Stellar Mainnet · Live On-Chain
                    </Box>
                  </Box>
                </BentoTile>

                <BentoTile sx={{ gap: "12px" }}>
                  <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.88)" }}>
                    Contracts
                  </Typography>
                  <ContractRow
                    icon={meta.logo ? <Box component="img" src={meta.logo} alt="" sx={{ width: "1.375rem", height: "1.375rem", borderRadius: "5px", objectFit: "contain" }} /> : undefined}
                    label="Vault"
                    address={vault.address}
                  />
                  <ContractRow
                    icon={<TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="1.375rem" />}
                    label={vault.assetCode}
                    address={vault.asset}
                  />
                  {detail?.manager && <ContractRow label="Manager" address={detail.manager} />}
                </BentoTile>
              </Box>
            </Box>
          </PortalsCard>

          {/* CARD 4: BOTTOM ACTIVITY TABLE */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  height: "34px",
                  px: "13px",
                  borderRadius: "10px",
                  backgroundColor: "#171717",
                  border: "1px solid rgba(255,255,255,0.08)",
                  fontSize: "13.5px",
                  fontWeight: 500,
                  color: "#FFFFFF",
                }}
              >
                <ReceiptLongOutlinedIcon sx={{ fontSize: "15px" }} />
                Activity
              </Box>
            </Box>
            <ActivityTable items={vaultActivity} loading={activity.loading && vaultActivity.length === 0} multi={false} />
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY DEPOSIT / WITHDRAW COLUMN */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", ...pinnedColumn }} {...pinnedColumnProps}>
          <ActionCard
            portalsStyle
            tabs={[
              { id: "deposit", label: "Deposit", blocked: vault.paused ? "Vault paused" : null },
              { id: "withdraw", label: "Withdraw" },
            ]}
            active={tab}
            onTab={(id) => {
              setTab(id as Mode);
              router.replace(`/earn/vaults/view?address=${address}&mode=${id}`, { scroll: false });
            }}
            cta={isConnected ? (tab === "deposit" ? "Deposit" : "Withdraw") : "Connect Wallet"}
            blocker={isConnected ? blocker : null}
            onSubmit={() => (isConnected ? void submit() : void openConnectModal())}
          >
            <AmountBox
              label={`${tab === "deposit" ? "Deposit" : "Withdraw"} ${vault.assetCode}`}
              token={{ code: vault.assetCode, issuer, contract: vault.asset }}
              amount={amount}
              onAmount={setAmount}
              balance={isConnected ? available : null}
              balanceLabel={tab === "deposit" ? "Wallet" : "Deposited"}
              balanceLoading={isConnected && (tab === "deposit" ? balLoading : posLoading)}
              price={price}
              onMax={available ? () => setAmount(floorAmount(available, vault.assetDecimals)) : undefined}
            />
            <DetailRows rows={details} />
          </ActionCard>
        </Box>
      </Layout>

      <TxDialog open={tx.open} title={`${meta.name} · ${vault.name}`} steps={tx.steps} error={tx.error} onClose={() => setTx((t) => ({ ...t, open: false }))} />
    </Box>
  );
}
