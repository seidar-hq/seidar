"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import MuiLink from "@mui/material/Link";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, useTheme } from "@mui/material/styles";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useAlerts } from "@/components/common/Alerts";
import DataTable, { type Column } from "@/components/common/DataTable";
import Shimmer from "@/components/common/Shimmer";
import Tabs from "@/components/common/Tabs";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import ZoomChart from "@/components/common/ZoomChart";
import { assetHref } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { explorerTx } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { usePortfolio } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import { Breadcrumbs, ContractRow, pinnedColumn, usePinnedColumn } from "./EarnUI";
import { compactUsd, pct } from "./lendData";
import PoolActionPanel, { type ClPosition, type PoolActionMode } from "./PoolActionPanel";
import type { ClInfo } from "./PoolRange";
import { feeText, isConcentrated, poolTypeLabel, usePools, venueMeta, type Pool, type PoolLeg } from "./poolData";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";

const Layout = styled(Box)({
  display: "grid",
  gap: "1rem",
  gridTemplateColumns: "minmax(0, 1fr) 25rem",
  alignItems: "start",
  marginTop: "0.25rem",
  paddingBottom: "3rem",
  "@media (max-width: 75rem)": { gridTemplateColumns: "minmax(0, 1fr)" },
});

const PortalsCard = styled(Box)(({ theme }) => ({
  borderRadius: "24px",
  backgroundColor: theme.palette.surfaceBg.section,
  border: `1px solid ${theme.palette.border.main1000}`,
  minWidth: 0,
}));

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

type SectionKey = "overview" | "position" | "about";
type Trade = { type: string; time: number | null; account: string | null; tx: string | null; legs: { code: string; amount: number }[] };

const ref = (l: PoolLeg) => (!l.issuer && l.code.toUpperCase() === "XLM" ? "native" : l.issuer ? `${l.code}:${l.issuer}` : null);
const fmtPx = (v: number) => (v >= 1000 ? formatAmount(v, 2) : v >= 1 ? v.toFixed(4) : v.toPrecision(4));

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

function PoolChartCard({
  pool,
  history,
  prices,
}: {
  pool: Pool;
  history: { t: number; tvlUsd: number; volumeUsd: number }[];
  prices: { t: number; px: number }[];
}) {
  const theme = useTheme();
  const hasVolume = history.length > 0;
  const [mode, setMode] = useState<string>(hasVolume ? "volume" : "price");
  const [days, setDays] = useState(30);
  useEffect(() => setMode(hasVolume ? "volume" : "price"), [hasVolume]);
  const cut = Date.now() - days * 86400_000;
  const vol = history.filter((p) => p.t >= cut);
  const last = mode === "volume" ? vol.reduce((s, p) => s + p.volumeUsd, 0) : prices[prices.length - 1]?.px;

  return (
    <PortalsCard sx={{ p: "20px", display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
          <Typography sx={{ fontSize: "26px", fontWeight: 500, letterSpacing: "-0.03em", color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
            {mode === "volume" ? compactUsd(last as number) : last != null ? `${fmtPx(last as number)} ${pool.legs[1]?.code}` : "—"}
          </Typography>
          <Typography sx={{ fontSize: "13.5px", color: "rgba(255,255,255,0.48)" }}>
            {mode === "volume" ? `Volume · past ${days} days` : `${pool.legs[0]?.code} price in ${pool.legs[1]?.code}`}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          {mode === "volume" && (
            <Box sx={{ display: "inline-flex", gap: "0.25rem", p: "3px", borderRadius: "999rem", backgroundColor: "#141414", border: "1px solid rgba(255,255,255,0.07)" }}>
              {[7, 30].map((d) => (
                <ButtonBase
                  key={d}
                  onClick={() => setDays(d)}
                  sx={{
                    height: "1.75rem",
                    px: "0.625rem",
                    borderRadius: "999rem",
                    fontSize: "0.75rem",
                    fontWeight: 500,
                    color: days === d ? "#FFFFFF" : "rgba(255,255,255,0.48)",
                    backgroundColor: days === d ? "rgba(255,255,255,0.1)" : "transparent",
                  }}
                >
                  {d}d
                </ButtonBase>
              ))}
            </Box>
          )}
          <Tabs
            tabs={[
              { id: "volume", label: "Volume", padding: "0 0.75rem", disabled: !hasVolume },
              { id: "price", label: "Price", padding: "0 0.75rem" },
            ]}
            activeTab={mode}
            setActiveTab={(id) => (id !== "volume" || hasVolume) && setMode(id)}
            isPathProvided={false}
          />
        </Box>
      </Box>

      <Box sx={{ height: "18rem" }}>
        {mode === "volume" ? (
          <ZoomChart
            height="100%"
            format={compactUsd}
            fitKey={`vol:${days}`}
            series={[{ id: "vol", label: "Volume", color: theme.palette.green.main, points: vol.map((p) => ({ t: p.t, v: p.volumeUsd })), kind: "histogram" }]}
          />
        ) : prices.length > 1 ? (
          <ZoomChart
            height="100%"
            format={(v) => fmtPx(v)}
            fitKey="price"
            series={[{ id: "px", label: "Price", color: theme.palette.green.main, points: prices.map((p) => ({ t: p.t, v: p.px })) }]}
          />
        ) : (
          <Box sx={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Typography sx={{ color: "grey.200", fontSize: "0.875rem" }}>No price history for this pair on Stellar&apos;s trade feed.</Typography>
          </Box>
        )}
      </Box>
    </PortalsCard>
  );
}

export default function PoolPage() {
  const pinnedColumnProps = usePinnedColumn();
  const params = useSearchParams();
  const router = useRouter();
  const alerts = useAlerts();
  const protocol = params.get("protocol") ?? "";
  const address = params.get("pool") ?? "";
  const { activeWallet, isConnected } = useWallet();
  const me = activeWallet?.address ?? null;
  const { pools, loading } = usePools();
  const pool = pools.find((p) => p.protocol === protocol && p.address === address);
  const cl = pool ? isConcentrated(pool) : protocol === "sushi";
  const meta = venueMeta(protocol);

  const [tab, setTab] = useState<PoolActionMode>(params.get("tab") === "withdraw" ? "withdraw" : "supply");
  const [activeSection, setActiveSection] = useState<SectionKey>("overview");
  const [flip, setFlip] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const legs = pool?.legs ?? [];
  const { byAddress, refreshing: balRefreshing } = useBalances(me ? [me] : []);
  const balLoading = !!me && ((byAddress[me]?.loading ?? true) || balRefreshing);
  const bal = (l: PoolLeg | undefined): number | null => {
    if (!l || !me) return null;
    const hit = byAddress[me]?.tokens.find((t) => t.code === l.code && (t.issuer ?? null) === (l.issuer ?? null));
    if (hit) return hit.amount;
    return ref(l) ? 0 : null;
  };

  const codes = legs.map((l) => l.code.toUpperCase());
  const priceResp = useShared<{ prices?: Record<string, number | null> } | null>(
    codes.length ? `prices:${[...codes].sort().join(",")}` : null,
    () => apiJson(`/api/prices?codes=${codes.join(",")}`),
    120_000,
  );
  const usd = (i: number) => priceResp.value?.prices?.[codes[i]] ?? null;

  const history =
    useShared<{ points?: { t: number; tvlUsd: number; volumeUsd: number }[] } | null>(
      pool ? `poolhist:${protocol}:${address}` : null,
      () => apiJson(`/api/dex/pool/history?protocol=${protocol}&pool=${address}`, undefined, 60_000),
      600_000,
    ).value?.points ?? [];

  const a = legs[0] ? ref(legs[0]) : null;
  const b = legs[1] ? ref(legs[1]) : null;
  const priceHist = useShared<{ ok?: boolean; points?: { t: number; px: number }[] } | null>(
    a && b ? `pair:${a}:${b}:30d` : null,
    () => apiJson(`/api/prices/chart?asset=${encodeURIComponent(a!)}&counter=${encodeURIComponent(b!)}&range=30d`),
    300_000,
  ).value;
  const prices = priceHist?.ok ? (priceHist.points ?? []) : [];

  const trades = useShared<{ trades?: Trade[] } | null>(
    pool ? `pooltrades:${protocol}:${address}` : null,
    () => apiJson(`/api/dex/pool/trades?protocol=${protocol}&pool=${address}&tokens=${legs.map((l) => l.contract).join(",")}&limit=40`, undefined, 90_000),
    60_000,
  );

  // CLMM-only live data (tick, spacing, price, liquidity bins, user range positions)
  const clInfo = useShared<ClInfo | null>(
    pool && cl ? `clpool:${protocol}:${address}` : null,
    () => apiJson(`/api/dex/cl/pool?protocol=${protocol}&pool=${address}`, undefined, 60_000),
    60_000,
  ).value;
  const clPosResp = useShared<{ ok?: boolean; positions?: ClPosition[]; rewards?: string | null } | null>(
    pool && cl && me ? `clpos:${protocol}:${address}:${me}` : null,
    () => apiJson(`/api/dex/cl/positions?protocol=${protocol}&pool=${address}&address=${me}`, undefined, 60_000),
    60_000,
  );
  const clPos = clPosResp.value;
  const clPositions = useMemo(() => (clPos?.ok ? (clPos.positions ?? []) : []), [clPos]);

  const portfolio = usePortfolio(me ? [me] : []);
  const myLp = portfolio.supplied.find((r) => r.kind === "lp" && r.protocol === protocol && r.pool === address);
  const lpBusy = portfolio.lpRefreshing || (cl && clPosResp.refreshing);

  const res = pool?.reserves ?? [];
  const reservePx =
    res.length === 2 && res[0].amount > 0
      ? res[1].amount / 10 ** res[1].decimals / (res[0].amount / 10 ** res[0].decimals)
      : null;
  const spot = clInfo?.ok ? clInfo.price : reservePx;

  if (!pool) {
    return (
      <PortalsCard sx={{ mt: "0.4rem", p: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <Breadcrumbs trail={[{ label: "Pools", href: "/earn/pools" }, { label: "Pool" }]} />
        <Typography sx={{ color: "grey.200", fontSize: "15px" }}>
          {loading ? "Loading pool…" : "Pool not found. Pick one from Pools."}
        </Typography>
      </PortalsCard>
    );
  }

  const copyText = (text: string, which: "addr" | "url") => {
    navigator.clipboard?.writeText(text).then(
      () => {
        if (which === "addr") {
          setCopiedAddr(true);
          setTimeout(() => setCopiedAddr(false), 1600);
          alerts.successAlert({ message: "Pool contract copied" });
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
    const el = document.getElementById(`pool-sec-${key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const priceLabel = spot
    ? flip
      ? `1 ${legs[1]?.code} = ${fmtPx(1 / spot)} ${legs[0]?.code}${usd(1) != null ? ` (${formatUsd(usd(1)!)})` : ""}`
      : `1 ${legs[0]?.code} = ${fmtPx(spot)} ${legs[1]?.code}${usd(0) != null ? ` (${formatUsd(usd(0)!)})` : ""}`
    : null;

  const vol24 = pool.volume24hUsd ?? (pool.volume7dUsd != null ? pool.volume7dUsd / 7 : null);
  const fees24 = vol24 != null && pool.feeBps != null ? (vol24 * pool.feeBps) / 10_000 : null;
  const sharePct = pool.tvlUsd && pool.tvlUsd > 0 && myLp?.usd ? (myLp.usd / pool.tvlUsd) * 100 : 0;

  const tradeCols: Column<Trade>[] = [
    { id: "time", header: "Time", cell: (t) => <Typography sx={{ fontSize: "0.875rem", color: "common.black" }}>{t.time ? new Date(t.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—"}</Typography> },
    { id: "type", header: "Type", cell: (t) => <Typography sx={{ fontSize: "0.875rem", color: "common.black", textTransform: "capitalize" }}>{t.type.replace(/_/g, " ")}</Typography> },
    {
      id: "legs",
      header: "Amounts",
      cell: (t) =>
        t.legs.length ? (
          <Box>
            {t.legs.map((l, i) => (
              <Typography key={i} sx={{ fontSize: "0.8125rem", color: l.amount < 0 ? "error.main" : "green.main" }}>
                {l.amount > 0 ? "+" : ""}
                {formatAmount(l.amount, 4)} <TokenName code={l.code} />
              </Typography>
            ))}
          </Box>
        ) : (
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>—</Typography>
        ),
    },
    { id: "account", header: "Account", cell: (t) => <Typography sx={{ fontSize: "0.875rem", color: "primary.main" }}>{t.account ? shortAddress(t.account) : "—"}</Typography> },
    {
      id: "tx",
      header: "Transaction",
      cell: (t) =>
        t.tx ? (
          <MuiLink href={explorerTx(t.tx)} target="_blank" rel="noreferrer" sx={{ fontSize: "0.875rem" }}>
            {t.tx.slice(0, 6)}…{t.tx.slice(-4)}
          </MuiLink>
        ) : null,
    },
  ];

  const sectionTabs: { id: SectionKey; label: string; icon: React.ReactNode }[] = [
    { id: "overview", label: "Overview", icon: <PercentRoundedIcon sx={{ fontSize: "15px" }} /> },
    { id: "position", label: "Position", icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "15px" }} /> },
    { id: "about", label: "About", icon: <InfoOutlinedIcon sx={{ fontSize: "15px" }} /> },
  ];

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%" }}>
      <Breadcrumbs
        trail={[
          { label: "Pools", href: "/earn/pools" },
          { label: pool.pair },
        ]}
      />

      <Layout>
        {/* LEFT MAIN COLUMN — matches VaultDetail open hero + 24px Portals cards */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
          {/* OPEN POOL HERO HEADER */}
          <Box sx={{ px: "6px", pt: "4px", pb: "12px", display: "flex", flexDirection: "column", gap: "12px" }}>
            <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
              <Box sx={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
                <PairLogos legs={legs} size="64px" />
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

              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <ActionIconBtn label={copiedAddr ? "Copied contract" : "Copy pool contract"} onClick={() => copyText(pool.address, "addr")}>
                  {copiedAddr ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <ContentCopyOutlinedIcon sx={{ fontSize: "14px" }} />}
                </ActionIconBtn>
                <ActionIconBtn
                  label={copiedUrl ? "Copied URL" : "Copy page URL"}
                  onClick={() => copyText(typeof window !== "undefined" ? window.location.href : "", "url")}
                >
                  {copiedUrl ? <CheckRoundedIcon sx={{ fontSize: "15px", color: GREEN }} /> : <IosShareRoundedIcon sx={{ fontSize: "14px" }} />}
                </ActionIconBtn>
                <ActionIconBtn label="View contract on Stellar Expert" href={`https://stellar.expert/explorer/public/contract/${pool.address}`}>
                  <OpenInNewRoundedIcon sx={{ fontSize: "14px" }} />
                </ActionIconBtn>
              </Box>
            </Box>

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
                {legs.map((l) => l.code).join(" / ")}
              </Typography>

              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <Typography
                    sx={{
                      fontSize: "15px",
                      fontWeight: 500,
                      lineHeight: "20px",
                      letterSpacing: "0.011em",
                      textTransform: "uppercase",
                      color: "rgba(255,255,255,0.6)",
                    }}
                  >
                    {meta.name}
                  </Typography>
                  {pool.feeBps != null && (
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "4px",
                        height: "24px",
                        px: "9px",
                        borderRadius: "9999px",
                        backgroundColor: "transparent",
                        border: "1px solid rgba(255,255,255,0.10)",
                        fontSize: "13px",
                        fontWeight: 500,
                        lineHeight: "18px",
                        color: "rgba(255,255,255,0.72)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {feeText(pool.feeBps)}
                    </Box>
                  )}
                  <Box
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      height: "24px",
                      px: "9px",
                      borderRadius: "9999px",
                      border: cl ? "1px solid rgba(55, 174, 127, 0.3)" : "1px solid rgba(255,255,255,0.10)",
                      backgroundColor: cl ? "rgba(55, 174, 127, 0.1)" : "transparent",
                      fontSize: "13px",
                      fontWeight: 500,
                      color: cl ? GREEN : "rgba(255,255,255,0.6)",
                    }}
                  >
                    <WaterDropOutlinedIcon sx={{ fontSize: "12px" }} />
                    {poolTypeLabel(pool.poolType)}
                  </Box>

                  {priceLabel && (
                    <Box
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        height: "26px",
                        pl: "10px",
                        pr: "4px",
                        borderRadius: "9999px",
                        backgroundColor: "rgba(255,255,255,0.04)",
                        border: "1px solid rgba(255,255,255,0.10)",
                      }}
                    >
                      <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.88)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        {priceLabel}
                      </Typography>
                      <ButtonBase
                        onClick={() => setFlip((f) => !f)}
                        aria-label="Flip pair price"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: "20px",
                          height: "20px",
                          borderRadius: "9999px",
                          backgroundColor: "rgba(255,255,255,0.08)",
                          color: "#FFFFFF",
                          "&:hover": { backgroundColor: "rgba(255,255,255,0.16)" },
                        }}
                      >
                        <SwapHorizRoundedIcon sx={{ fontSize: "13px" }} />
                      </ButtonBase>
                    </Box>
                  )}
                </Box>

                {/* Underlying token chips linking to Seidar token pages */}
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  {legs.map((l) => (
                    <Box
                      key={l.contract}
                      component={Link}
                      href={assetHref({ code: l.code, issuer: l.issuer, contract: l.issuer ? null : l.contract })}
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
                        transition: "background-color 140ms ease, border-color 140ms ease",
                        "&:hover": { backgroundColor: "rgba(255,255,255,0.08)", borderColor: "rgba(255,255,255,0.18)" },
                      }}
                    >
                      <TokenLogo code={l.code} issuer={l.issuer} contract={l.contract} size="16px" />
                      {l.code}
                    </Box>
                  ))}
                </Box>
              </Box>
            </Box>
          </Box>

          {/* CARD 1: CHART CARD */}
          <PoolChartCard pool={pool} history={history} prices={prices} />

          {/* CARD 2: SECTIONED BENTO OVERVIEW */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "22px" }}>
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

            {/* SECTION: OVERVIEW */}
            <Box id="pool-sec-overview" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <PercentRoundedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Overview</Typography>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
                  gap: "12px",
                }}
              >
                <BentoTile sx={{ justifyContent: "space-between", minHeight: "124px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Total APY</Typography>
                    <Typography sx={{ ...BENTO_VALUE_SX, color: pool.apyPct != null ? GREEN : "#FFFFFF" }}>
                      {pct(pool.apyPct)}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)" }}>
                    {pool.rewardsApyPct ? `Fees ${pct(pool.feeApyPct)} · Rewards ${pct(pool.rewardsApyPct)}` : `Fee tier ${feeText(pool.feeBps)}`}
                  </Typography>
                </BentoTile>

                <BentoTile sx={{ justifyContent: "space-between", minHeight: "124px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>TVL</Typography>
                    <Typography sx={BENTO_VALUE_SX}>{compactUsd(pool.tvlUsd)}</Typography>
                  </Box>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)" }}>
                    Locked in {meta.name}
                  </Typography>
                </BentoTile>

                <BentoTile sx={{ justifyContent: "space-between", minHeight: "124px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>
                      {pool.volume24hUsd != null ? "24H Volume" : "Daily Volume"}
                    </Typography>
                    <Typography sx={BENTO_VALUE_SX}>{compactUsd(vol24)}</Typography>
                  </Box>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)" }}>
                    {pool.volume24hUsd != null ? "Past 24 hours" : "7d daily average"}
                  </Typography>
                </BentoTile>

                <BentoTile sx={{ justifyContent: "space-between", minHeight: "124px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Typography sx={BENTO_LABEL_SX}>24H Fees</Typography>
                    <Typography sx={BENTO_VALUE_SX}>{compactUsd(fees24)}</Typography>
                  </Box>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.45)" }}>
                    Earned by LPs
                  </Typography>
                </BentoTile>
              </Box>
            </Box>

            {/* SECTION: YOUR POSITION */}
            <Box id="pool-sec-position" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Your Position</Typography>
              </Box>

              {!isConnected ? (
                <BentoTile>
                  <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.56)" }}>
                    Connect your wallet in the action panel to view your active liquidity in this pool.
                  </Typography>
                </BentoTile>
              ) : cl ? (
                clPos == null ? (
                  <BentoTile>
                    <Shimmer on width="8rem" height="1rem" />
                    <Shimmer on width="14rem" height="1.5rem" />
                  </BentoTile>
                ) : clPositions.length === 0 ? (
                  <BentoTile>
                    <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.56)" }}>
                      No active concentrated ranges in this pool yet.
                    </Typography>
                  </BentoTile>
                ) : (
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: "12px" }}>
                    {clPositions.map((p, i) => (
                      <BentoTile key={p.tokenId ?? `${p.tickLower}:${p.tickUpper}`} sx={{ gap: "8px" }}>
                        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                          <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "#FFFFFF" }}>
                            {p.tokenId != null ? `Position #${p.tokenId}` : `Range ${i + 1}`}
                          </Typography>
                          <Typography sx={{ fontSize: "12px", fontWeight: 600, color: p.inRange ? GREEN : ORANGE }}>
                            {p.inRange ? "In range" : "Out of range"}
                          </Typography>
                        </Box>
                        <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.52)", fontVariantNumeric: "tabular-nums" }}>
                          {fmtPx(p.priceLower)} → {p.priceUpper > 1e30 ? "∞" : fmtPx(p.priceUpper)} {legs[1]?.code} per {legs[0]?.code}
                        </Typography>
                        <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                          <Shimmer on={lpBusy} width="9rem">
                            {p.amounts.map((x, k) => `${formatAmount(Number(x) / 10 ** (legs[k]?.decimals ?? 7), 4)} ${legs[k]?.code}`).join(" + ")}
                          </Shimmer>
                        </Typography>
                        {p.fees.some((f) => Number(f) > 0) && (
                          <Typography sx={{ fontSize: "13px", color: GREEN, fontVariantNumeric: "tabular-nums" }}>
                            Uncollected fees: {p.fees.map((x, k) => `${formatAmount(Number(x) / 10 ** (legs[k]?.decimals ?? 7), 6)} ${legs[k]?.code}`).join(" + ")}
                          </Typography>
                        )}
                      </BentoTile>
                    ))}
                  </Box>
                )
              ) : (
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: "12px" }}>
                  <BentoTile>
                    <Typography sx={BENTO_LABEL_SX}>Liquidity Value</Typography>
                    <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px" }}>
                      <Shimmer on={portfolio.lpLoading || lpBusy} width="5rem" height="1.4rem">
                        {formatUsd(myLp?.usd ?? 0)}
                      </Shimmer>
                    </Typography>
                    <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.45)" }}>
                      {myLp?.shares ? "Active LP position" : "No liquidity supplied"}
                    </Typography>
                  </BentoTile>

                  <BentoTile>
                    <Typography sx={BENTO_LABEL_SX}>Pool Share</Typography>
                    <Typography sx={{ ...BENTO_VALUE_SX, fontSize: "20px" }}>
                      <Shimmer on={portfolio.lpLoading || lpBusy} width="4rem" height="1.4rem">
                        {pct(sharePct, sharePct > 0 && sharePct < 0.01 ? 4 : 2)}
                      </Shimmer>
                    </Typography>
                    <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.45)" }}>of total TVL</Typography>
                  </BentoTile>

                  <BentoTile>
                    <Typography sx={BENTO_LABEL_SX}>Underlying Assets</Typography>
                    {myLp?.legs?.length ? (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        {myLp.legs.map((l) => (
                          <Typography key={l.code} sx={{ fontSize: "14px", fontWeight: 500, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                            {formatAmount(l.amount, 4)} {l.code}
                          </Typography>
                        ))}
                      </Box>
                    ) : (
                      <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.45)" }}>—</Typography>
                    )}
                  </BentoTile>
                </Box>
              )}
            </Box>

            {/* SECTION: ABOUT & CONTRACTS */}
            <Box id="pool-sec-about" sx={{ display: "flex", flexDirection: "column", gap: "12px", scrollMarginTop: "5.5rem" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <InfoOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>About &amp; Contracts</Typography>
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1.25fr 1fr" }, gap: "12px" }}>
                <BentoTile sx={{ justifyContent: "space-between", gap: "14px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      {meta.logo && (
                        <Box component="img" src={meta.logo} alt={meta.name} sx={{ width: "20px", height: "20px", borderRadius: "5px", objectFit: "contain" }} />
                      )}
                      <Typography sx={{ fontSize: "15px", fontWeight: 500, color: "rgba(255,255,255,0.88)" }}>
                        {meta.name} · {poolTypeLabel(pool.poolType)} Pool
                      </Typography>
                    </Box>
                    <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.68)", lineHeight: 1.55 }}>
                      {cl
                        ? "Concentrated liquidity pool where LPs provide liquidity within custom price ticks to earn trading fees while the spot price trades inside their chosen range."
                        : pool.poolType === "stable"
                          ? "StableSwap liquidity pool optimised for correlated assets with low slippage. You can deposit any combination of the pool's tokens to mint LP shares and earn swap fees."
                          : pool.poolType === "weighted"
                            ? "Weighted liquidity pool (Balancer-style invariant) where reserves maintain fixed target weights and LPs earn a pro-rata share of trading fees."
                            : "Automated market maker liquidity pool where deposits follow the live reserve ratio and earn a pro-rata share of trading fees."}
                    </Typography>

                    {res.length > 0 && (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", pt: "8px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "rgba(255,255,255,0.78)" }}>
                          Pool Reserves
                        </Typography>
                        {res.map((r, i) => (
                          <Box key={`${r.code}:${i}`} sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
                            <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.65)" }}>{r.code}</Typography>
                            <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                              {formatAmount(r.amount / 10 ** r.decimals, 2)} {r.code}
                            </Typography>
                          </Box>
                        ))}
                      </Box>
                    )}
                  </Box>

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
                  <ContractRow icon={<PairLogos legs={legs} size="1.375rem" />} label={`${pool.pair} pool`} address={pool.address} />
                  {legs.map((l) => (
                    <ContractRow
                      key={l.contract}
                      icon={<TokenLogo code={l.code} issuer={l.issuer} contract={l.contract} size="1.375rem" />}
                      label={l.code}
                      address={l.contract}
                    />
                  ))}
                </BentoTile>
              </Box>
            </Box>
          </PortalsCard>

          {/* CARD 3: BOTTOM RECENT TRADES TABLE */}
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
                Recent Trades
              </Box>
            </Box>
            <DataTable
              skeletonId="pool-trades"
              columns={tradeCols}
              rows={trades.value?.trades ?? []}
              isLoading={trades.loading}
              emptyDataText="No recent trades in this pool"
              getRowId={(t, i) => `${t.tx}:${i}`}
              pageSize={10}
            />
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY DEPOSIT / WITHDRAW SIDEBAR (25rem, exact match to VaultDetail) */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", ...pinnedColumn }} {...pinnedColumnProps}>
          <PoolActionPanel
            pool={pool}
            cl={cl}
            clInfo={clInfo}
            clPositions={clPositions}
            clPosLoaded={clPos != null}
            myLp={myLp}
            lpLoading={portfolio.lpLoading}
            lpBusy={lpBusy}
            spot={spot}
            reservePx={reservePx}
            bal={bal}
            balLoading={balLoading}
            usd={usd}
            tab={tab}
            onTab={(mode) => {
              setTab(mode);
              router.replace(`/earn/pools/view?protocol=${protocol}&pool=${address}&tab=${mode}`, { scroll: false });
            }}
          />
        </Box>
      </Layout>
    </Box>
  );
}
