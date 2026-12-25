"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import KeyboardArrowRightRoundedIcon from "@mui/icons-material/KeyboardArrowRightRounded";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { FIAT } from "./AssetPanels";
import {
  Sparkline,
  assetHref,
  compactUsd,
  priceText,
  useMarketAssets,
  useMarketOverview,
  type MarketAsset,
  type Protocol,
} from "@/components/market/marketData";
import { fmtCompactUsd, fmtPct, usePredictMarkets, type PredictEvent } from "@/components/predict/usePredict";
import { LEND_PROTOCOLS, marketHref, useLendMarkets } from "@/components/earn/lendData";
import { poolHref, usePools, venueMeta } from "@/components/earn/poolData";
import { apyText, useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { fmtPx, usePerpsMarket } from "@/components/trade/perps/usePerps";
import { PREDICT_ENABLED } from "@/lib/features";

const UP = "#01BA64";
const DOWN = "#FF383C";
const BLUE = "#346CFF";

const PROTOCOL_LOGOS: Record<string, string> = {
  blend: "/protocols/blend.png",
  aquarius: "/protocols/aqua.png",
  upshift: "/protocols/upshift.png",
  "stellar defi hub": "/protocols/sentora.png",
  defindex: "/protocols/defindex.svg",
  sushi: "/protocols/sushi.png",
  soroswap: "/protocols/soroswap.png",
  phoenix: "/protocols/phoenix.png",
  xoxno: "/protocols/xoxno.png",
  zenex: "/protocols/zenex.png",
};

function protocolLogo(p: Protocol): string | null {
  const n = p.name.toLowerCase();
  const hit = Object.keys(PROTOCOL_LOGOS).find((k) => n.startsWith(k));
  return hit ? PROTOCOL_LOGOS[hit] : p.logo;
}

/** Shared section heading row with optional right-aligned destination link. */
function SectionHeader({
  title,
  href,
  linkLabel,
}: {
  title: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", mb: "0.875rem" }}>
      <Typography
        component="h2"
        sx={{
          fontSize: { xs: "1.1875rem", sm: "1.3125rem" },
          fontWeight: 600,
          letterSpacing: "-0.02em",
          color: "common.black",
          lineHeight: 1.2,
        }}
      >
        {title}
      </Typography>
      {href && linkLabel && (
        <Box
          component={Link}
          href={href}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.125rem",
            fontSize: "0.8125rem",
            fontWeight: 500,
            color: "grey.200",
            textDecoration: "none",
            transition: "color 150ms ease",
            "&:hover": { color: "common.black" },
          }}
        >
          {linkLabel}
          <KeyboardArrowRightRoundedIcon sx={{ fontSize: "1rem" }} />
        </Box>
      )}
    </Box>
  );
}

/** Horizontal pill bar matching the reference filter pills (brand-blue active, obsidian inset idle). */
function PillBar<T extends string>({
  items,
  value,
  onChange,
}: {
  items: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <Box
      role="tablist"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        overflowX: "auto",
        pb: "0.25rem",
        mb: "0.5rem",
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" },
      }}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <ButtonBase
            key={item.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            sx={{
              flexShrink: 0,
              px: "0.95rem",
              py: "0.425rem",
              borderRadius: "9999px",
              fontSize: "0.84375rem",
              fontWeight: active ? 600 : 500,
              lineHeight: 1.25,
              color: active ? "#FFFFFF" : "rgba(255,255,255,0.78)",
              bgcolor: active ? BLUE : "surfaceBg.softInset",
              border: "0.0625rem solid",
              borderColor: active ? BLUE : "border.main1000",
              transition: "background-color 150ms ease, color 150ms ease, border-color 150ms ease",
              "&:hover": {
                bgcolor: active ? "#295CE6" : "surfaceBg.softInsetStrong",
                color: "#FFFFFF",
              },
            }}
          >
            {item.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/** Compact directional percentage badge (`↗ 4.82%` / `↘ 2.15%`). */
function DeltaInline({ value, suffix = "%", decimals = 2 }: { value: number | null | undefined; suffix?: string; decimals?: number }) {
  if (value == null || !Number.isFinite(value) || Math.abs(value) < 0.005) return null;
  const up = value > 0;
  const Icon = up ? NorthEastRoundedIcon : SouthEastRoundedIcon;
  const mag = Math.abs(value);
  const formatted = mag >= 100 ? mag.toFixed(0) : mag.toFixed(decimals).replace(/\.00$/, "");
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.125rem",
        fontSize: "0.875rem",
        fontWeight: 600,
        color: up ? UP : DOWN,
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
      }}
    >
      <Icon sx={{ fontSize: "0.95rem" }} />
      {formatted}
      {suffix}
    </Box>
  );
}

/** Small subtle category/type chip next to a row title. */
function MiniTag({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        px: "0.45rem",
        py: "0.125rem",
        borderRadius: "0.375rem",
        bgcolor: "surfaceBg.softInset",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        color: "grey.200",
        fontSize: "0.6875rem",
        fontWeight: 600,
        lineHeight: 1.3,
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      {children}
    </Box>
  );
}

/** Shared numbered editorial row styled like the reference list. */
function HighlightRow({
  rank,
  href,
  external,
  media,
  title,
  tag,
  metric,
  metricColor = "common.black",
  delta,
  meta,
  trailing,
  last,
}: {
  rank: number;
  href: string;
  external?: boolean;
  media: React.ReactNode;
  title: React.ReactNode;
  tag?: string;
  metric: React.ReactNode;
  metricColor?: string;
  delta?: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  last?: boolean;
}) {
  return (
    <Box
      component={external ? "a" : Link}
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      sx={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: { xs: "0.75rem", sm: "1rem" },
        py: "1rem",
        px: "0.75rem",
        mx: "-0.75rem",
        borderRadius: "0.875rem",
        textDecoration: "none",
        color: "inherit",
        transition: "background-color 150ms ease",
        "&:hover": {
          bgcolor: "rgba(255,255,255,0.035)",
        },
        "&:hover .row-chevron": {
          color: "common.black",
          transform: "translateX(2px)",
        },
        "&::after": last
          ? undefined
          : {
              content: '""',
              position: "absolute",
              left: "0.75rem",
              right: "0.75rem",
              bottom: 0,
              height: "0.0625rem",
              bgcolor: "border.main1000",
              pointerEvents: "none",
            },
      }}
    >
      <Typography
        component="span"
        sx={{
          width: "1.25rem",
          flexShrink: 0,
          fontSize: "0.875rem",
          fontWeight: 500,
          color: "grey.200",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {rank}
      </Typography>
      <Box sx={{ flexShrink: 0 }}>{media}</Box>
      <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
          <Typography
            component="div"
            sx={{
              fontSize: { xs: "0.9375rem", sm: "1rem" },
              fontWeight: 600,
              color: "common.black",
              lineHeight: 1.3,
              overflow: "hidden",
              textOverflow: "ellipsis",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
            }}
          >
            {title}
          </Typography>
          {tag && <MiniTag>{tag}</MiniTag>}
        </Box>
        <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: "0.55rem", rowGap: "0.15rem" }}>
          <Typography
            component="span"
            sx={{
              fontSize: { xs: "1.0625rem", sm: "1.1875rem" },
              fontWeight: 700,
              color: metricColor,
              lineHeight: 1.2,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {metric}
          </Typography>
          {delta}
          {meta && (
            <Typography
              component="span"
              sx={{
                fontSize: "0.8125rem",
                color: "grey.200",
                whiteSpace: "nowrap",
              }}
            >
              {meta}
            </Typography>
          )}
        </Box>
      </Box>
      {trailing && <Box sx={{ display: { xs: "none", sm: "flex" }, alignItems: "center", flexShrink: 0 }}>{trailing}</Box>}
      <KeyboardArrowRightRoundedIcon
        className="row-chevron"
        sx={{
          fontSize: "1.25rem",
          color: "grey.200",
          flexShrink: 0,
          transition: "transform 150ms ease, color 150ms ease",
        }}
      />
    </Box>
  );
}

function RowsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {Array.from({ length: count }).map((_, i) => (
        <Box
          key={i}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "1rem",
            py: "1rem",
            borderBottom: i < count - 1 ? "0.0625rem solid" : "none",
            borderColor: "border.main1000",
          }}
        >
          <Skeleton variant="text" width="1.1rem" height="1.25rem" />
          <Skeleton variant="rounded" width="2.75rem" height="2.75rem" sx={{ borderRadius: "0.625rem", flexShrink: 0 }} />
          <Box sx={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            <Skeleton variant="rounded" width={`${52 + (i % 3) * 14}%`} height="1.125rem" />
            <Skeleton variant="rounded" width="38%" height="1.25rem" />
          </Box>
        </Box>
      ))}
    </Box>
  );
}

/* -------------------------------------------------------------------------- */
/*  1. TOKENS HIGHLIGHT                                                       */
/* -------------------------------------------------------------------------- */

type TokenTab = "all" | "movers" | "stable" | "rwa" | "yield" | "defi" | "major" | "currencies";

const TOKEN_TABS: ReadonlyArray<{ id: TokenTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "movers", label: "Movers" },
  { id: "stable", label: "Stablecoins" },
  { id: "rwa", label: "RWA" },
  { id: "yield", label: "Yield" },
  { id: "defi", label: "DeFi" },
  { id: "major", label: "XLM & Wrapped" },
  { id: "currencies", label: "Currencies" },
];

export function TokensHighlight() {
  const { assets, loading } = useMarketAssets();
  const [tab, setTab] = useState<TokenTab>("all");

  const list = useMemo(() => {
    const priced = assets.filter((a) => a.price != null);
    let filtered: MarketAsset[];
    if (tab === "all") {
      filtered = priced;
    } else if (tab === "movers") {
      filtered = priced
        .filter((a) => a.change24h != null && ((a.marketCap ?? 0) >= 50_000 || (a.volume7d ?? 0) >= 1_000))
        .sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0));
    } else if (tab === "currencies") {
      filtered = priced.filter((a) => Boolean(FIAT[a.code]));
    } else {
      filtered = priced.filter((a) => a.cats.includes(tab));
    }
    if (tab !== "movers") {
      filtered = [...filtered].sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0));
    }
    return filtered.slice(0, 6);
  }, [assets, tab]);

  return (
    <Box component="section" aria-label="Tokens">
      <SectionHeader title="Tokens" href="/trade/dex" linkLabel="Trade tokens" />
      <PillBar items={TOKEN_TABS} value={tab} onChange={setTab} />
      {loading ? (
        <RowsSkeleton count={6} />
      ) : list.length === 0 ? (
        <Typography sx={{ py: "2rem", color: "grey.200", fontSize: "0.875rem" }}>
          No live tokens found in this category right now.
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column" }}>
          {list.map((a, idx) => (
            <HighlightRow
              key={a.id}
              rank={idx + 1}
              href={assetHref(a)}
              last={idx === list.length - 1}
              media={
                <Box
                  sx={{
                    width: "2.75rem",
                    height: "2.75rem",
                    borderRadius: "0.625rem",
                    bgcolor: "surfaceBg.softInset",
                    border: "0.0625rem solid",
                    borderColor: "border.main1000",
                    display: "grid",
                    placeItems: "center",
                    overflow: "hidden",
                  }}
                >
                  <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="2rem" />
                </Box>
              }
              title={
                <Box component="span" sx={{ display: "inline-flex", alignItems: "baseline", gap: "0.45rem", flexWrap: "wrap" }}>
                  <Box component="span" sx={{ fontWeight: 700 }}>
                    {a.code}
                  </Box>
                  {a.name && a.name.toLowerCase() !== a.code.toLowerCase() && (
                    <Box component="span" sx={{ fontWeight: 400, color: "grey.200", fontSize: "0.875rem" }}>
                      {FIAT[a.code] && tab === "currencies" ? FIAT[a.code] : a.name}
                    </Box>
                  )}
                </Box>
              }
              metric={priceText(a.price)}
              delta={<DeltaInline value={a.change24h} />}
              meta={
                a.marketCap
                  ? `${compactUsd(a.marketCap)} MC`
                  : a.volume7d
                    ? `${compactUsd(a.volume7d)} 7d vol`
                    : undefined
              }
              trailing={a.spark.length >= 2 ? <Sparkline values={a.spark} width={76} height={28} /> : undefined}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. PREDICTIONS HIGHLIGHT                                                  */
/* -------------------------------------------------------------------------- */

type PredictTab = "trending" | "crypto" | "politics" | "sports" | "finance" | "tech" | "economy";

const PREDICT_TABS: ReadonlyArray<{ id: PredictTab; label: string }> = [
  { id: "trending", label: "Trending" },
  { id: "crypto", label: "Crypto" },
  { id: "politics", label: "Politics" },
  { id: "sports", label: "Sports" },
  { id: "finance", label: "Finance" },
  { id: "tech", label: "Tech" },
  { id: "economy", label: "Economy" },
];

function PredictThumb({ event }: { event: PredictEvent }) {
  const [failed, setFailed] = useState(false);
  const src = event.image ?? event.icon;
  return (
    <Box
      sx={{
        width: "2.75rem",
        height: "2.75rem",
        borderRadius: "0.625rem",
        overflow: "hidden",
        bgcolor: "surfaceBg.softInset",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "grid",
        placeItems: "center",
      }}
    >
      {src && !failed ? (
        <Box
          component="img"
          src={src}
          alt=""
          onError={() => setFailed(true)}
          sx={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <ShowChartRoundedIcon sx={{ fontSize: "1.25rem", color: "grey.200" }} />
      )}
    </Box>
  );
}

export function PredictionsHighlight() {
  if (!PREDICT_ENABLED) return null;
  return <PredictionsHighlightInner />;
}

function PredictionsHighlightInner() {
  const [tab, setTab] = useState<PredictTab>("trending");
  const { events, loading, failed, retry } = usePredictMarkets({ category: tab, q: "", sort: "volume24hr" });

  const top = useMemo(
    () => events.filter((e) => e.primaryMarket && !e.closed).slice(0, 5),
    [events],
  );

  return (
    <Box component="section" aria-label="Predictions">
      <SectionHeader title="Predictions" href={`/trade/predict/${tab}`} linkLabel="All markets" />
      <PillBar items={PREDICT_TABS} value={tab} onChange={setTab} />
      {loading ? (
        <RowsSkeleton count={5} />
      ) : failed || top.length === 0 ? (
        <Box sx={{ py: "1.75rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem" }}>
          <Typography sx={{ color: "grey.200", fontSize: "0.875rem" }}>
            {failed ? "Couldn't load prediction markets right now." : "No active markets in this category right now."}
          </Typography>
          {failed && (
            <ButtonBase
              onClick={retry}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
                px: "0.85rem",
                py: "0.4rem",
                borderRadius: "9999px",
                bgcolor: "surfaceBg.softInset",
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                color: "common.black",
                fontSize: "0.8125rem",
                fontWeight: 600,
              }}
            >
              <RefreshRoundedIcon sx={{ fontSize: "1rem" }} />
              Retry
            </ButtonBase>
          )}
        </Box>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column" }}>
          {top.map((ev, idx) => {
            const pm = ev.primaryMarket!;
            const yesProb = pm.outcomePrices[0] ?? 0.5;
            const yesLabel = pm.outcomes[0] ?? "Yes";
            const deltaPts = pm.oneDayPriceChange != null ? pm.oneDayPriceChange * 100 : null;
            const vol = ev.volume24hr > 0 ? `${fmtCompactUsd(ev.volume24hr)} 24h vol` : `${fmtCompactUsd(ev.volume)} vol`;
            return (
              <HighlightRow
                key={ev.id}
                rank={idx + 1}
                href={`/trade/predict/${tab}?event=${encodeURIComponent(ev.slug)}`}
                last={idx === top.length - 1}
                media={<PredictThumb event={ev} />}
                title={ev.title}
                metric={fmtPct(yesProb)}
                delta={
                  deltaPts != null && Math.abs(deltaPts) >= 0.5 ? (
                    <DeltaInline value={deltaPts} decimals={0} />
                  ) : (
                    <Typography component="span" sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "grey.200" }}>
                      {yesLabel}
                    </Typography>
                  )
                }
                meta={vol}
              />
            );
          })}
        </Box>
      )}
    </Box>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. EARN HIGHLIGHT (Vaults, Lending, Pools)                                */
/* -------------------------------------------------------------------------- */

type EarnTab = "all" | "vaults" | "lending" | "pools";

const EARN_TABS: ReadonlyArray<{ id: EarnTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "vaults", label: "Vaults" },
  { id: "lending", label: "Lending" },
  { id: "pools", label: "Pools" },
];

type EarnItem = {
  id: string;
  kind: "Vault" | "Lend" | "Pool";
  title: string;
  href: string;
  apyText: string;
  apyNum: number;
  tvlUsd: number;
  protocolName: string;
  protocolLogo: string | null;
  tokenCode: string;
  tokenContract: string | null;
  tokenIssuer: string | null;
  secondCode?: string;
  secondContract?: string | null;
  secondIssuer?: string | null;
};

function EarnMedia({ item }: { item: EarnItem }) {
  return (
    <Box
      sx={{
        position: "relative",
        width: "2.75rem",
        height: "2.75rem",
        borderRadius: "0.625rem",
        bgcolor: "surfaceBg.softInset",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {item.secondCode ? (
        <Box sx={{ display: "flex", alignItems: "center" }}>
          <TokenLogo code={item.tokenCode} contract={item.tokenContract} issuer={item.tokenIssuer} size="1.5rem" />
          <Box sx={{ ml: "-0.45rem", display: "flex", borderRadius: "50%", boxShadow: "0 0 0 2px #171717" }}>
            <TokenLogo code={item.secondCode} contract={item.secondContract} issuer={item.secondIssuer} size="1.5rem" />
          </Box>
        </Box>
      ) : (
        <TokenLogo code={item.tokenCode} contract={item.tokenContract} issuer={item.tokenIssuer} size="2rem" />
      )}
      {item.protocolLogo && (
        <Box
          component="img"
          src={item.protocolLogo}
          alt=""
          sx={{
            position: "absolute",
            right: "-0.25rem",
            bottom: "-0.25rem",
            width: "1.125rem",
            height: "1.125rem",
            borderRadius: "50%",
            bgcolor: "#0F0F0F",
            border: "0.0625rem solid rgba(255,255,255,0.16)",
            objectFit: "cover",
          }}
        />
      )}
    </Box>
  );
}

export function EarnHighlight() {
  const [tab, setTab] = useState<EarnTab>("all");
  const { rows: vaults, loading: vaultsLoading } = useVaultList();
  const { markets: lendMarkets, loading: lendLoading } = useLendMarkets();
  const { pools, loading: poolsLoading } = usePools();

  const { vaultItems, lendItems, poolItems } = useMemo(() => {
    const vItems: EarnItem[] = vaults
      .filter((v) => !v.paused && v.apyPct != null && v.tvlUsd >= 1_000)
      .sort((a, b) => b.tvlUsd - a.tvlUsd)
      .map((v) => {
        const p = vaultProtocol(v.protocol);
        return {
          id: `vault:${v.address}`,
          kind: "Vault",
          title: v.name,
          href: vaultHref(v.address),
          apyText: `${apyText(v)} APY`,
          apyNum: v.apyPct ?? 0,
          tvlUsd: v.tvlUsd,
          protocolName: p.name,
          protocolLogo: p.logo || null,
          tokenCode: v.assetCode,
          tokenContract: v.asset || null,
          tokenIssuer: null,
        };
      });

    const lItems: EarnItem[] = lendMarkets
      .filter((m) => (m.status == null || m.status <= 1) && m.supplyApy != null && m.supplyApy > 0 && m.suppliedUsd >= 1_000)
      .sort((a, b) => b.suppliedUsd - a.suppliedUsd)
      .map((m) => {
        const p = LEND_PROTOCOLS[m.protocol];
        return {
          id: `lend:${m.key}`,
          kind: "Lend",
          title: `${m.code} · ${m.poolName}`,
          href: marketHref(m, "supply"),
          apyText: `${m.supplyApy!.toFixed(2)}% APY`,
          apyNum: m.supplyApy!,
          tvlUsd: m.suppliedUsd,
          protocolName: p.name,
          protocolLogo: p.logo,
          tokenCode: m.code,
          tokenContract: m.contract,
          tokenIssuer: m.issuer,
        };
      });

    const pItems: EarnItem[] = pools
      .filter((p) => {
        const apy = p.apyPct ?? p.feeApyPct ?? null;
        return apy != null && apy > 0 && (p.tvlUsd ?? 0) >= 5_000;
      })
      .sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0))
      .map((p) => {
        const apy = (p.apyPct ?? p.feeApyPct ?? 0) as number;
        const meta = venueMeta(p.protocol);
        const leg0 = p.legs[0];
        const leg1 = p.legs[1];
        return {
          id: `pool:${p.key}`,
          kind: "Pool",
          title: p.pair,
          href: poolHref(p),
          apyText: `${apy >= 100 ? apy.toFixed(0) : apy.toFixed(2)}% APY`,
          apyNum: apy,
          tvlUsd: p.tvlUsd ?? 0,
          protocolName: meta.name,
          protocolLogo: meta.logo || null,
          tokenCode: leg0?.code ?? p.pair.split("/")[0] ?? "XLM",
          tokenContract: leg0?.contract ?? null,
          tokenIssuer: leg0?.issuer ?? null,
          secondCode: leg1?.code,
          secondContract: leg1?.contract ?? null,
          secondIssuer: leg1?.issuer ?? null,
        };
      });

    return { vaultItems: vItems, lendItems: lItems, poolItems: pItems };
  }, [vaults, lendMarkets, pools]);

  const shown = useMemo(() => {
    if (tab === "vaults") return vaultItems.slice(0, 5);
    if (tab === "lending") return lendItems.slice(0, 5);
    if (tab === "pools") return poolItems.slice(0, 5);
    // All: curated mix across Vaults, Lending and Pools so all three Earn pillars appear.
    const mixed: EarnItem[] = [];
    const seen = new Set<string>();
    const push = (arr: EarnItem[], take: number) => {
      for (const item of arr.slice(0, take)) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          mixed.push(item);
        }
      }
    };
    push(vaultItems, 2);
    push(lendItems, 2);
    push(poolItems, 2);
    return mixed.sort((a, b) => b.tvlUsd - a.tvlUsd).slice(0, 5);
  }, [tab, vaultItems, lendItems, poolItems]);

  const loading =
    (tab === "vaults" && vaultsLoading) ||
    (tab === "lending" && lendLoading) ||
    (tab === "pools" && poolsLoading) ||
    (tab === "all" && vaultsLoading && lendLoading && poolsLoading);

  const sectionHref =
    tab === "vaults"
      ? "/earn/vaults"
      : tab === "pools"
        ? "/earn/pools"
        : "/earn/lending&borrow";

  return (
    <Box component="section" aria-label="Earn">
      <SectionHeader title="Earn" href={sectionHref} linkLabel="Explore Earn" />
      <PillBar items={EARN_TABS} value={tab} onChange={setTab} />
      {loading ? (
        <RowsSkeleton count={5} />
      ) : shown.length === 0 ? (
        <Typography sx={{ py: "2rem", color: "grey.200", fontSize: "0.875rem" }}>
          No active earn opportunities available in this category right now.
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column" }}>
          {shown.map((item, idx) => (
            <HighlightRow
              key={item.id}
              rank={idx + 1}
              href={item.href}
              last={idx === shown.length - 1}
              media={<EarnMedia item={item} />}
              title={item.title}
              tag={item.kind}
              metric={item.apyText}
              metricColor={UP}
              meta={`${item.protocolName} · ${compactUsd(item.tvlUsd)} TVL`}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

/* -------------------------------------------------------------------------- */
/*  4. PROTOCOLS & PERPS HIGHLIGHT                                            */
/* -------------------------------------------------------------------------- */

type EcoTab = "all" | "perps" | "lending" | "dex" | "yield";

const ECO_TABS: ReadonlyArray<{ id: EcoTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "perps", label: "Perps" },
  { id: "lending", label: "Lending" },
  { id: "dex", label: "DEX" },
  { id: "yield", label: "Yield" },
];

function matchesEcoCategory(p: Protocol, tab: EcoTab): boolean {
  const c = p.category.toLowerCase();
  if (tab === "lending") return c.includes("lend") || c.includes("cdp");
  if (tab === "dex") return c.includes("dex") || c.includes("swap") || c.includes("liquid");
  if (tab === "yield") return c.includes("yield") || c.includes("vault") || c.includes("rwa") || c.includes("curator");
  return true;
}

export function EcosystemHighlight() {
  const [tab, setTab] = useState<EcoTab>("all");
  const { overview, loading: ovLoading } = useMarketOverview();
  const { market: perps, loading: perpsLoading } = usePerpsMarket();

  const protocols = useMemo(() => {
    const list = overview?.protocols ?? [];
    if (tab === "perps") return [];
    if (tab === "all") return list.slice(0, 4);
    return list.filter((p) => matchesEcoCategory(p, tab)).slice(0, 5);
  }, [overview?.protocols, tab]);

  const showPerp = (tab === "all" || tab === "perps") && perps != null;
  const loading = tab === "perps" ? perpsLoading : ovLoading && !overview;

  const perpPrice = perps?.price?.mid ?? null;
  const perpChange = perps?.stats24h?.changePct ?? null;
  const perpOi =
    perps?.openInterest?.total ??
    ((perps?.openInterest?.longNotional ?? perps?.openInterest?.long ?? 0) +
      (perps?.openInterest?.shortNotional ?? perps?.openInterest?.short ?? 0));
  const perpMaxLev = perps?.limits?.maxLeverage ?? 50;

  const totalRows = (showPerp ? 1 : 0) + protocols.length;

  return (
    <Box component="section" aria-label="Protocols and Perps">
      <SectionHeader
        title="Protocols & Perps"
        href={tab === "perps" ? "/trade/perps" : "/earn/lending&borrow"}
        linkLabel={tab === "perps" ? "Open Perps" : "View protocols"}
      />
      <PillBar items={ECO_TABS} value={tab} onChange={setTab} />
      {loading ? (
        <RowsSkeleton count={tab === "perps" ? 1 : 5} />
      ) : totalRows === 0 ? (
        <Typography sx={{ py: "2rem", color: "grey.200", fontSize: "0.875rem" }}>
          No live markets found in this category right now.
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column" }}>
          {showPerp && (
            <HighlightRow
              rank={1}
              href="/trade/perps"
              last={protocols.length === 0}
              media={
                <Box
                  sx={{
                    width: "2.75rem",
                    height: "2.75rem",
                    borderRadius: "0.625rem",
                    bgcolor: "surfaceBg.softInset",
                    border: "0.0625rem solid",
                    borderColor: "border.main1000",
                    display: "grid",
                    placeItems: "center",
                    overflow: "hidden",
                  }}
                >
                  <Box component="img" src="/protocols/zenex.png" alt="Zenex" sx={{ width: "1.9rem", height: "1.9rem", borderRadius: "50%", objectFit: "cover" }} />
                </Box>
              }
              title={`${perps.market.symbol} Perpetual · Zenex`}
              tag={`Up to ${Math.round(perpMaxLev)}×`}
              metric={perpPrice != null ? `$${fmtPx(perpPrice)}` : "Live Perps"}
              delta={<DeltaInline value={perpChange} />}
              meta={perpOi > 0 ? `${compactUsd(perpOi)} OI · USDC settled` : "Settled in USDC"}
            />
          )}
          {protocols.map((p, idx) => {
            const logo = protocolLogo(p);
            const href = p.seidar ?? p.url ?? "#";
            const external = !p.seidar;
            const rank = (showPerp ? 2 : 1) + idx;
            return (
              <HighlightRow
                key={p.name}
                rank={rank}
                href={href}
                external={external}
                last={idx === protocols.length - 1}
                media={
                  <Box
                    sx={{
                      width: "2.75rem",
                      height: "2.75rem",
                      borderRadius: "0.625rem",
                      bgcolor: "surfaceBg.softInset",
                      border: "0.0625rem solid",
                      borderColor: "border.main1000",
                      display: "grid",
                      placeItems: "center",
                      overflow: "hidden",
                    }}
                  >
                    {logo ? (
                      <Box component="img" src={logo} alt="" sx={{ width: "1.9rem", height: "1.9rem", borderRadius: "50%", objectFit: "cover" }} />
                    ) : (
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
                        {p.name.slice(0, 2).toUpperCase()}
                      </Typography>
                    )}
                  </Box>
                }
                title={p.name}
                tag={p.category}
                metric={compactUsd(p.tvl)}
                delta={<DeltaInline value={p.change7d} />}
                meta={p.change7d != null ? "7d TVL" : "Total value locked"}
              />
            );
          })}
        </Box>
      )}
    </Box>
  );
}
