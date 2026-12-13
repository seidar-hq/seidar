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
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import IosShareRoundedIcon from "@mui/icons-material/IosShareRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import WaterDropOutlinedIcon from "@mui/icons-material/WaterDropOutlined";
import { useAlerts } from "@/components/common/Alerts";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import { PoolDetailPageSkeleton } from "@/components/layout/PageSkeletons";
import { assetHref, useMarketAssets } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import { usePortfolio } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import EarnActivityTable, { BaseQuoteToggle, type EarnActivityRow } from "./EarnActivityTable";
import { Breadcrumbs } from "./EarnUI";
import { pct } from "./lendData";
import PoolActionPanel, { type ClPosition, type PoolActionMode } from "./PoolActionPanel";
import {
  Fees24hBentoTile,
  LiquidityDistBentoTile,
  PoolBentoTile,
  PoolContractsTreeTile,
  PoolRevenueModelTile,
  PoolTokenInfoBentoTile,
  PoolTvlBentoTile,
  TvlSplitBentoTile,
  VolumeBarsBentoTile,
} from "./PoolBentoWidgets";
import PoolChartCard from "./PoolChartCard";
import type { ClInfo } from "./PoolRange";
import { feeText, isConcentrated, poolTypeLabel, usePools, venueMeta, type PoolLeg } from "./poolData";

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

function fmtPx(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v >= 1000) return formatAmount(v, 2);
  if (v >= 1) return v.toFixed(4);
  return v.toPrecision(4);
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

type Trade = {
  type: string;
  time: number | null;
  account: string | null;
  tx: string | null;
  legs: { code: string; contract?: string; amount: number; priceUsd?: number | null }[];
  signed?: boolean;
  usd?: number | null;
};

const ref = (l: PoolLeg) => (!l.issuer && l.code.toUpperCase() === "XLM" ? "native" : l.issuer ? `${l.code}:${l.issuer}` : null);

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

export default function PoolPage() {
  const params = useSearchParams();
  const router = useRouter();
  const alerts = useAlerts();
  const protocol = params.get("protocol") ?? "";
  const address = params.get("pool") ?? "";
  const { activeWallet, isConnected } = useWallet();
  const me = activeWallet?.address ?? null;
  const { pools, loading, pending } = usePools();
  const pool = pools.find((p) => p.protocol === protocol && p.address === address);
  const cl = pool ? isConcentrated(pool) : protocol === "sushi";
  const meta = venueMeta(protocol);

  const [tab, setTab] = useState<PoolActionMode>(params.get("tab") === "withdraw" ? "withdraw" : "supply");
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [invertPair, setInvertPair] = useState(false);

  const legs = useMemo(() => pool?.legs ?? [], [pool?.legs]);
  const { assets: marketAssets } = useMarketAssets();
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

  // Multi-timeframe live % moves (30d & 90d) for the pool's constituent tokens
  const legRefs = useMemo(() => legs.map((l) => ref(l)).filter((x): x is string => !!x), [legs]);
  const legRefsParam = legRefs.join(",");
  const chg30Resp = useShared<{ ok?: boolean; changes?: Record<string, number | null> } | null>(
    legRefsParam ? `pchanges:30d:${legRefsParam}` : null,
    () => apiJson(`/api/prices/changes?assets=${encodeURIComponent(legRefsParam)}&range=30d`),
    300_000,
  ).value;
  const chg90Resp = useShared<{ ok?: boolean; changes?: Record<string, number | null> } | null>(
    legRefsParam ? `pchanges:90d:${legRefsParam}` : null,
    () => apiJson(`/api/prices/changes?assets=${encodeURIComponent(legRefsParam)}&range=90d`),
    300_000,
  ).value;

  const marketForLeg = (leg: PoolLeg) =>
    marketAssets.find(
      (m) =>
        (leg.contract && m.contract === leg.contract) ||
        (leg.issuer && m.issuer === leg.issuer && m.code.toUpperCase() === leg.code.toUpperCase()) ||
        m.code.toUpperCase() === leg.code.toUpperCase(),
    ) ?? null;

  const historyResp = useShared<{ points?: { t: number; tvlUsd: number; volumeUsd: number }[] } | null>(
    pool ? `poolhist:${protocol}:${address}` : null,
    () => apiJson(`/api/dex/pool/history?protocol=${protocol}&pool=${address}`, undefined, 60_000),
    600_000,
  );
  const history = historyResp.value?.points ?? [];
  const historyLoading = !!pool && historyResp.loading && historyResp.value == null;

  const a = legs[0] ? ref(legs[0]) : null;
  const b = legs[1] ? ref(legs[1]) : null;
  const priceHistResp = useShared<{ ok?: boolean; points?: { t: number; px: number }[] } | null>(
    a && b ? `pair:${a}:${b}:30d` : null,
    () => apiJson(`/api/prices/chart?asset=${encodeURIComponent(a!)}&counter=${encodeURIComponent(b!)}&range=30d`),
    300_000,
  );
  const priceHist = priceHistResp.value;

  const trades = useShared<{ trades?: Trade[] } | null>(
    pool ? `pooltrades:${protocol}:${address}` : null,
    () => apiJson(`/api/dex/pool/trades?protocol=${protocol}&pool=${address}&tokens=${legs.map((l) => l.contract).join(",")}&limit=40`, undefined, 90_000),
    60_000,
  );
  const priceLoading =
    (!!(a && b) && priceHistResp.loading && priceHistResp.value == null) ||
    (!!pool && trades.loading && trades.value == null && !(priceHist?.ok && (priceHist.points?.length ?? 0) >= 2));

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

  // When Horizon SDEX has no pair price history (e.g. Soroban-only tokens like DEJAAA, SUSDE, USDE),
  // derive the real on-chain execution price curve directly from the pool's swap trades + live spot.
  const effectivePrices = useMemo(() => {
    const raw = priceHist?.ok ? (priceHist.points ?? []) : [];
    if (raw.length >= 2) return raw;
    const tradeList = trades.value?.trades ?? [];
    const c0 = legs[0]?.code?.toUpperCase();
    const c1 = legs[1]?.code?.toUpperCase();
    if (!c0 || !c1) return raw;
    const byTime = new Map<number, number>();
    for (const tr of tradeList) {
      if (tr.type !== "swap" || tr.time == null || !Number.isFinite(tr.time)) continue;
      const l0 = tr.legs.find((l) => l.code.toUpperCase() === c0);
      const l1 = tr.legs.find((l) => l.code.toUpperCase() === c1);
      const a0 = l0 ? Math.abs(l0.amount) : 0;
      const a1 = l1 ? Math.abs(l1.amount) : 0;
      if (a0 > 0 && a1 > 0 && Number.isFinite(a1 / a0)) {
        byTime.set(tr.time, a1 / a0);
      }
    }
    const pts = [...byTime.entries()]
      .sort((x, y) => x[0] - y[0])
      .map(([t, px]) => ({ t, px }));
    if (spot != null && Number.isFinite(spot) && spot > 0) {
      const now = Date.now();
      if (!pts.length || now - pts[pts.length - 1].t > 60_000) {
        pts.push({ t: now, px: spot });
      }
    }
    return pts.length >= 2 ? pts : raw;
  }, [priceHist, trades.value?.trades, legs, spot]);

  if (!pool) {
    if (loading || pending.has(protocol)) return <PoolDetailPageSkeleton />;
    return (
      <PortalsCard sx={{ mt: "0.4rem", p: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <Breadcrumbs trail={[{ label: "Pools", href: "/earn/pools" }, { label: "Pool" }]} />
        <Typography sx={{ color: "grey.200", fontSize: "15px" }}>
          Pool not found. Pick one from Pools.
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

  const vol24 = pool.volume24hUsd ?? (pool.volume7dUsd != null ? pool.volume7dUsd / 7 : null);
  const fees24 = vol24 != null && pool.feeBps != null ? (vol24 * pool.feeBps) / 10_000 : null;

  const STABLE_SET = new Set(["USDC", "USDT", "USDT0", "PYUSD", "YUSDC", "USDY", "USDE", "SUSDE", "USDS", "XUSD", "SUSD", "USDG"]);
  const baseUsdDirect = usd(0) ?? (legs[0] ? marketForLeg(legs[0])?.price : null) ?? (legs[0] && STABLE_SET.has(legs[0].code.toUpperCase()) ? 1 : null);
  const quoteUsdDirect = usd(1) ?? (legs[1] ? marketForLeg(legs[1])?.price : null) ?? (legs[1] && STABLE_SET.has(legs[1].code.toUpperCase()) ? 1 : null);
  const legPriceFallback = (idx: number, code: string): number | null => {
    if (idx === 0) return baseUsdDirect ?? (quoteUsdDirect != null && spot != null && spot > 0 ? spot * quoteUsdDirect : null);
    if (idx === 1) return quoteUsdDirect ?? (baseUsdDirect != null && spot != null && spot > 0 ? baseUsdDirect / spot : null);
    return priceResp.value?.prices?.[code.toUpperCase()] ?? (STABLE_SET.has(code.toUpperCase()) ? 1 : null);
  };

  // Live per-token deposited amounts (CLMM ranges summed or standard AMM LP legs)
  const depositLegs = legs.map((leg, k) => {
    let amount = 0;
    if (cl) {
      for (const p of clPositions) {
        amount += Number(p.amounts[k] ?? 0) / 10 ** (leg.decimals ?? 7);
      }
    } else if (myLp?.legs?.length) {
      const hit = myLp.legs.find(
        (l) =>
          (leg.issuer && l.issuer === leg.issuer && l.code.toUpperCase() === leg.code.toUpperCase()) ||
          l.code.toUpperCase() === leg.code.toUpperCase(),
      );
      amount = hit?.amount ?? 0;
    }
    const px = legPriceFallback(k, leg.code);
    return {
      code: leg.code,
      contract: leg.contract,
      issuer: leg.issuer ?? null,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      usd: px != null && amount > 0 ? amount * px : 0,
    };
  });

  const uncollectedFeesUsd = cl
    ? clPositions.reduce((sum, p) => {
        let posSum = 0;
        for (let k = 0; k < legs.length; k++) {
          const feeAmt = Number(p.fees[k] ?? 0) / 10 ** (legs[k]?.decimals ?? 7);
          const px = legPriceFallback(k, legs[k]?.code ?? "");
          if (feeAmt > 0 && px != null) posSum += feeAmt * px;
        }
        return sum + posSum;
      }, 0)
    : 0;

  const effectiveDepositedUsd =
    myLp?.usd && myLp.usd > 0
      ? myLp.usd
      : depositLegs.reduce((sum, l) => sum + (l.usd ?? 0), 0);
  const sharePct =
    pool.tvlUsd && pool.tvlUsd > 0 && effectiveDepositedUsd > 0
      ? (effectiveDepositedUsd / pool.tvlUsd) * 100
      : 0;
  const yearlyUsd =
    pool.apyPct != null && Number.isFinite(pool.apyPct)
      ? (effectiveDepositedUsd * pool.apyPct) / 100
      : null;
  const rangeSummary =
    cl && clPositions.length > 0
      ? { inRange: clPositions.filter((p) => p.inRange).length, total: clPositions.length }
      : null;

  const activityRows: EarnActivityRow[] = (trades.value?.trades ?? []).map((t, i) => ({
    id: `${t.tx ?? "ev"}:${t.time ?? 0}:${i}`,
    type: t.type,
    time: t.time,
    account: t.account,
    tx: t.tx,
    signed: t.signed,
    usd: t.usd ?? null,
    legs: t.legs.map((l) => {
      const idx = legs.findIndex(
        (pl) => (l.contract && pl.contract === l.contract) || pl.code.toUpperCase() === l.code.toUpperCase(),
      );
      const matched = idx >= 0 ? legs[idx] : null;
      const mkt = matched ? marketForLeg(matched) : null;
      const priceUsd =
        l.priceUsd ??
        legPriceFallback(idx, l.code) ??
        priceResp.value?.prices?.[l.code.toUpperCase()] ??
        mkt?.price ??
        null;
      return {
        code: matched?.code ?? l.code,
        contract: l.contract ?? matched?.contract ?? null,
        issuer: matched?.issuer ?? null,
        amount: l.amount,
        priceUsd,
      };
    }),
  }));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", width: "100%", pb: "3rem" }}>
      <Breadcrumbs
        trail={[
          { label: "Pools", href: "/earn/pools" },
          { label: pool.pair },
        ]}
      />

      <Layout>
        {/* LEFT MAIN COLUMN — matches VaultDetail open hero + 24px Portals cards */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
          {/* OPEN POOL HERO HEADER — stacked on mobile, title/meta beside pair icons on desktop */}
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
            <Box
              sx={{
                gridArea: "icon",
                position: "relative",
                display: "inline-flex",
                alignItems: "center",
                alignSelf: { xs: "start", sm: "center" },
              }}
            >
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
                    backgroundColor: meta.logo.endsWith(".svg") || meta.logo.includes("curve") ? "#141414" : "transparent",
                    p: meta.logo.endsWith(".svg") || meta.logo.includes("curve") ? "2.5px" : 0,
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
                      objectFit: meta.logo.endsWith(".svg") || meta.logo.includes("curve") ? "contain" : "cover",
                      display: "block",
                    }}
                  />
                </Box>
              )}
            </Box>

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
              {legs.map((l) => l.code).join(" / ")}
            </Typography>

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
                    border: "1px solid rgba(255,255,255,0.10)",
                    backgroundColor: "transparent",
                    fontSize: "13px",
                    fontWeight: 500,
                    color: "rgba(255,255,255,0.6)",
                  }}
                >
                  <WaterDropOutlinedIcon sx={{ fontSize: "12px" }} />
                  {poolTypeLabel(pool.poolType)}
                </Box>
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

          {/* CARD 1: CHART & METRIC TABS CARD (matches VaultChartCard) */}
          <PortalsCard sx={{ overflow: "hidden" }}>
            <PoolChartCard
              key={`${protocol}:${address}`}
              pool={pool}
              history={history}
              prices={effectivePrices}
              spot={spot}
              isConnected={isConnected}
              depositedUsd={effectiveDepositedUsd}
              depositLegs={depositLegs}
              yearly={yearlyUsd}
              sharePct={sharePct}
              uncollectedFeesUsd={uncollectedFeesUsd}
              rangeSummary={rangeSummary}
              posLoading={portfolio.lpLoading || lpBusy}
              historyLoading={historyLoading}
              priceLoading={priceLoading}
            />
          </PortalsCard>

          {/* CARD 2: 8-COLUMN POOL BENTO OVERVIEW (TVL / Liquidity Dist / Volume / TVL Split / 24h Fees / Token Info / About & Contracts / Position) */}
          <PortalsCard sx={{ p: "16px", display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* 8-COLUMN POOL BENTO MOSAIC */}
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
              {/* ROW 1: TVL Line Chart (4 cols) + Liquidity Distribution Histogram (4 cols) */}
              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                <PoolTvlBentoTile
                  pool={pool}
                  tvlPoints={history
                    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.tvlUsd) && p.tvlUsd >= 0)
                    .map((p) => ({ t: p.t, v: p.tvlUsd }))}
                />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                <LiquidityDistBentoTile pool={pool} cl={cl} clInfo={clInfo} spot={spot} />
              </Box>

              {/* ROW 2: Volume Bar Chart (4 cols) + TVL Split (2 cols) + 24h Fees (2 cols) */}
              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}>
                <VolumeBarsBentoTile pool={pool} history={history} vol24={vol24} />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                <TvlSplitBentoTile pool={pool} usd={usd} />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 2", md: "span 2" }, display: "flex", flexDirection: "column" }}>
                <Fees24hBentoTile pool={pool} fees24={fees24} />
              </Box>

              {/* ROW 3: Constituent Token Info Cards (Market Cap, FDV, Supply, 24h / 7d / 30d / 90d %) */}
              {legs.slice(0, 2).map((leg, i) => {
                const m = marketForLeg(leg);
                const rKey = ref(leg);
                return (
                  <Box
                    key={leg.contract}
                    sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 4" }, display: "flex", flexDirection: "column" }}
                  >
                    <PoolTokenInfoBentoTile
                      leg={leg}
                      market={m}
                      livePrice={usd(i)}
                      changes={{
                        d1: m?.change24h ?? null,
                        d7: m?.change7d ?? null,
                        d30: rKey ? (chg30Resp?.changes?.[rKey] ?? null) : null,
                        d90: rKey ? (chg90Resp?.changes?.[rKey] ?? null) : null,
                      }}
                    />
                  </Box>
                );
              })}

              {/* ROW 4: Pool Revenue Model (5 cols) + Contracts Tree (3 cols) */}
              <Box
                sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 5" }, display: "flex", flexDirection: "column" }}
              >
                <PoolRevenueModelTile pool={pool} cl={cl} />
              </Box>

              <Box sx={{ gridColumn: { xs: "span 1", sm: "span 4", md: "span 3" }, display: "flex", flexDirection: "column" }}>
                <PoolContractsTreeTile pool={pool} onCopyAddress={(addr) => copyText(addr, "addr")} />
              </Box>
            </Box>

            {/* SECTION: YOUR POSITION */}
            <Box sx={{ display: "flex", flexDirection: "column", gap: "10px", pt: "4px" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.6)" }} />
                <Typography sx={SECTION_HEADING_SX}>Your Position</Typography>
              </Box>

              {!isConnected ? (
                <PoolBentoTile>
                  <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.56)" }}>
                    Connect your wallet in the action panel to view your active liquidity in this pool.
                  </Typography>
                </PoolBentoTile>
              ) : cl ? (
                clPos == null ? (
                  <PoolBentoTile>
                    <Shimmer on width="8rem" height="1rem" />
                    <Shimmer on width="14rem" height="1.5rem" />
                  </PoolBentoTile>
                ) : clPositions.length === 0 ? (
                  <PoolBentoTile>
                    <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.56)" }}>
                      No active concentrated ranges in this pool yet.
                    </Typography>
                  </PoolBentoTile>
                ) : (
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: "8px" }}>
                    {clPositions.map((p, i) => (
                      <PoolBentoTile key={p.tokenId ?? `${p.tickLower}:${p.tickUpper}`} sx={{ gap: "8px" }}>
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
                      </PoolBentoTile>
                    ))}
                  </Box>
                )
              ) : (
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: "8px" }}>
                  <PoolBentoTile sx={{ gap: "6px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Liquidity Value</Typography>
                    <Typography sx={BENTO_VALUE_SX}>
                      <Shimmer on={portfolio.lpLoading || lpBusy} width="5rem" height="1.4rem">
                        {formatUsd(myLp?.usd ?? 0)}
                      </Shimmer>
                    </Typography>
                    <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.44)" }}>
                      {myLp?.shares ? "Active LP position" : "No liquidity supplied"}
                    </Typography>
                  </PoolBentoTile>

                  <PoolBentoTile sx={{ gap: "6px" }}>
                    <Typography sx={BENTO_LABEL_SX}>Pool Share</Typography>
                    <Typography sx={BENTO_VALUE_SX}>
                      <Shimmer on={portfolio.lpLoading || lpBusy} width="4rem" height="1.4rem">
                        {pct(sharePct, sharePct > 0 && sharePct < 0.01 ? 4 : 2)}
                      </Shimmer>
                    </Typography>
                    <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.44)" }}>of total TVL</Typography>
                  </PoolBentoTile>

                  <PoolBentoTile sx={{ gap: "6px" }}>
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
                      <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.44)" }}>—</Typography>
                    )}
                  </PoolBentoTile>
                </Box>
              )}
            </Box>
          </PortalsCard>
        </Box>

        {/* RIGHT STICKY DEPOSIT / WITHDRAW SIDEBAR — natural height so its bottom aligns flush above Activity */}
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
          {legs.length >= 2 && (
            <BaseQuoteToggle
              baseCode={legs[0].code}
              quoteCode={legs[1].code}
              inverted={invertPair}
              onToggle={() => setInvertPair((v) => !v)}
            />
          )}
        </Box>
        <Box sx={{ px: "16px", pb: "16px", width: "100%", overflowX: "auto" }}>
          <EarnActivityTable
            mode="pool"
            rows={activityRows}
            loading={trades.loading}
            emptyText="No recent activity in this pool"
            tvlUsd={pool.tvlUsd}
            volume24hUsd={vol24}
            baseCode={legs[0]?.code}
            quoteCode={legs[1]?.code}
            inverted={invertPair}
            pageSize={10}
          />
        </Box>
      </PortalsCard>
    </Box>
  );
}
