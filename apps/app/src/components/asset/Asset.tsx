"use client";

// The token page: three columns, after the market terminals traders know.
//   left:   the token (watchlist star), about + links, buys / sells / volume / traders by window,
//           details, today's range;
//   centre: price and change, the chart (1H to 1Y), buy pressure, then Swaps / Earn / Your holding /
//           Thesis;
//   right:  Buy / Sell (its own design, unchanged) and news about the token.
// Market figures come from Seidar's market list, price history from the Seidar price feed, and
// trades from Horizon (Stellar DEX + classic pools).

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import HelpOutlineRoundedIcon from "@mui/icons-material/HelpOutlineRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import LanguageRoundedIcon from "@mui/icons-material/LanguageRounded";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PublicRoundedIcon from "@mui/icons-material/PublicRounded";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import type { TokenRef } from "@/lib/tokens";
import { LEND_PROTOCOLS, marketHref, useLendMarkets } from "@/components/earn/lendData";
import { poolHref, usePools, venueMeta } from "@/components/earn/poolData";
import { useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { categoryLabel, compactNum, compactUsd, isNativeXlmRef, priceText, useMarketAssets, XLM_SAC, type MarketAsset } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import { useShared } from "@/lib/useShared";
import { usePortfolio, useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";
import { pinnedColumnAt, usePinnedColumn } from "@/components/earn/EarnUI";
import { EarnDetailMobileBar } from "@/components/earn/EarnMobileChrome";
import AssetTrade, { type TradeSide } from "./AssetTrade";
import PriceChart from "./PriceChart";
import type { TvOrderLine } from "@/components/trade/perps/PerpsChart";
import { HoldersTab, MyOrdersTab, TradersTab, TradesTab, useAssetHolders, useDirectoryMap } from "./AssetActivity";
import { WalletSummaryDrawer } from "./WalletSummaryDrawer";
import { aggregateTraders, tradeActor, useTrades } from "./useTrades";

type Chart = { ok?: boolean; error?: string; points?: { t: number; px: number }[]; change?: number | null; volumeUsd?: number | null };

/** ?token=CODE:ISSUER (or ?asset=), CODE:CONTRACT (Soroban-only token), bare CONTRACT, or XLM. */
function useAssetParam() {
  const sp = useSearchParams();
  const codeQ = sp.get("code");
  const issuerQ = sp.get("issuer") ?? sp.get("contract");
  const raw = (sp.get("token") ?? sp.get("asset") ?? (codeQ ? (issuerQ ? `${codeQ}:${issuerQ}` : codeQ) : "XLM")).trim();
  if (/^C[A-Z2-7]{55}$/.test(raw)) {
    if (raw === XLM_SAC) return { code: "XLM", issuer: null, contract: null, id: "XLM", chartKey: "native" as string | null };
    return { code: raw, issuer: null, contract: raw, id: raw, chartKey: null as string | null };
  }
  const [rawCode, second] = raw.split(":");
  const code = rawCode || "XLM";
  const isXlm =
    second === XLM_SAC ||
    (!second && (code.toUpperCase() === "XLM" || code.toLowerCase() === "native"));
  const contract = !isXlm && second && /^C[A-Z2-7]{55}$/.test(second) ? second : null;
  const issuer = isXlm || contract ? null : second && /^G[A-Z2-7]{55}$/.test(second) ? second : null;
  return {
    code: isXlm ? "XLM" : code,
    issuer,
    contract,
    id: isXlm ? "XLM" : issuer ? `${code}:${issuer}` : contract ? `${code}:${contract}` : code,
    /** /prices/chart key (none for Soroban-only tokens). */
    chartKey: isXlm ? "native" : issuer ? `${code}:${issuer}` : null,
  };
}

/** USD price history from the API (1h, 1d, 7d, 30d, 1y; same cache keys as the portfolio charts). */
function useChart(chartKey: string | null, range: string) {
  const key = chartKey ? `chart:${range}:${chartKey}` : null;
  const { value, loading } = useShared<Chart | null>(
    key,
    async () => {
      const r = await apiJson<Chart>(`/api/prices/chart?asset=${encodeURIComponent(chartKey ?? "")}&range=${range}`);
      if (!r || (!r.ok && r.error !== "no-trades")) return null;
      return r;
    },
    range === "1h" ? 60_000 : 300_000,
  );
  return {
    points: value?.ok ? (value.points ?? []) : [],
    change: value?.ok ? (value.change ?? null) : null,
    volumeUsd: value?.ok ? (value.volumeUsd ?? null) : null,
    loading: loading && !value,
  };
}

/** A titled section inside the page's tab card. */
const SideCard = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Box sx={{ display: "flex", flexDirection: "column", gap: { xs: "12px", md: "0.875rem" }, p: { xs: "16px", md: "1rem" } }}>
    <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black" }}>{title}</Typography>
    {children}
  </Box>
);

const Line = ({ label, value, sub, busy }: { label: string; value: string; sub?: string; busy?: boolean }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: { xs: "8px", md: "0.4375rem" }, gap: "1rem" }}>
    <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>
      {label}
    </Typography>
    <Box sx={{ textAlign: "right", flexShrink: 0, whiteSpace: "nowrap" }}>
      <Typography sx={{ fontSize: { xs: "15px", md: "1rem" }, color: "common.black", fontWeight: 600, lineHeight: 1.4 }} component="div">
        <Shimmer on={!!busy} width="5rem">
          {value}
        </Shimmer>
      </Typography>
      {sub && (
        <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200" }}>
          <Shimmer on={!!busy} width="3rem">
            {sub}
          </Shimmer>
        </Typography>
      )}
    </Box>
  </Box>
);

/** The connected portfolio's exposure to this asset: wallet, supplied, borrowed. */
const YourHolding = memo(function YourHolding({ code, issuer, contract }: { code: string; issuer: string | null; contract: string | null }) {
  const { isConnected } = useWallet();
  const p = usePortfolio();
  if (!isConnected)
    return (
      <SideCard title="Your holding">
        <Typography variant="subtitle3" color="grey.200">
          Connect a wallet to see how much {code} you hold, supply and borrow.
        </Typography>
        <ConnectWalletButton />
      </SideCard>
    );
  const same = (c: string, i: string | null) => (contract ? c.toUpperCase() === code.toUpperCase() && !i : c === code && (i ?? null) === issuer);
  const held = p.assets.filter((t) => same(t.code, t.issuer));
  const amount = held.reduce((s, t) => s + t.amount, 0);
  const usd = held.reduce((s, t) => s + t.usd, 0);
  const supplied = p.supplied.filter((r) => r.kind === "lend" && same(r.code, r.issuer));
  const borrowed = p.borrowed.filter((r) => same(r.code, r.issuer));
  const sum = (rows: { amount: number | null; usd: number }[]) => ({ amount: rows.reduce((s, r) => s + (r.amount ?? 0), 0), usd: rows.reduce((s, r) => s + r.usd, 0) });
  const sup = sum(supplied);
  const bor = sum(borrowed);
  const assetsBusy = (p.assetsLoading && !held.length) || p.assetsRefreshing;
  const posBusy = (p.lendingLoading && !supplied.length && !borrowed.length) || p.lendingRefreshing;
  return (
    <SideCard title="Your holding">
      <Line label="In wallets" value={`${formatAmount(amount, 4)} ${code}`} sub={formatUsd(usd)} busy={assetsBusy} />
      <Line label="Supplied" value={`${formatAmount(sup.amount, 4)} ${code}`} sub={formatUsd(sup.usd)} busy={posBusy} />
      <Line label="Borrowed" value={`${formatAmount(bor.amount, 4)} ${code}`} sub={formatUsd(bor.usd)} busy={posBusy} />
      <Box sx={{ borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, mt: "0.25rem" }} />
      <Line label="Net value" value={formatUsd(usd + sup.usd - bor.usd)} busy={assetsBusy || posBusy} />
    </SideCard>
  );
});

type Opportunity = {
  key: string;
  kind: "Lend" | "Pool" | "Vault";
  title: string;
  sub: string;
  apy: number | null;
  /** The asset(s) deposited: one for lending and vaults, both legs for pools. */
  legs: TokenRef[];
  protocol: { name: string; logo?: string };
  href: string;
};

/** Lend markets, pools and vaults on Seidar that take this asset, best APY first. */
const EarnWith = memo(function EarnWith({ code, issuer, contract }: { code: string; issuer: string | null; contract: string | null }) {
  const router = useRouter();
  const { markets } = useLendMarkets();
  const { pools } = usePools();
  const { rows: vaults } = useVaultList();
  const { byContract } = useTokenCatalogue();
  const same = (c: string, i: string | null | undefined, k?: string | null) =>
    contract ? k === contract || (c.toUpperCase() === code.toUpperCase() && !i) : c === code && (i ?? null) === issuer;

  const list = useMemo<Opportunity[]>(() => {
    const out: Opportunity[] = [];
    for (const m of markets)
      if (same(m.code, m.issuer, m.contract) && m.supplyApy != null && (m.status ?? 0) < 2)
        out.push({
          key: `lend:${m.key}`,
          kind: "Lend",
          title: m.poolName,
          sub: m.code,
          apy: m.supplyApy,
          legs: [{ code: m.code, issuer: m.issuer, contract: m.contract }],
          protocol: LEND_PROTOCOLS[m.protocol],
          href: marketHref(m),
        });
    for (const p of pools)
      if (p.legs.some((l) => same(l.code, l.issuer, l.contract)) && (p.tvlUsd ?? 0) >= 10_000)
        out.push({
          key: `pool:${p.key}`,
          kind: "Pool",
          title: p.legs.map((l) => l.code).join(" / "),
          sub: `TVL ${compactUsd(p.tvlUsd)}`,
          apy: p.apyPct ?? null,
          legs: p.legs,
          protocol: venueMeta(p.protocol),
          href: poolHref(p),
        });
    for (const v of vaults) {
      const t = byContract.get(v.asset);
      if (!v.paused && (contract ? v.asset === contract : t ? same(t.code, t.issuer) : v.assetCode === code && !issuer))
        out.push({
          key: `vault:${v.address}`,
          kind: "Vault",
          title: v.name,
          sub: `TVL ${compactUsd(v.tvlUsd)}`,
          apy: v.apyPct,
          legs: [{ code: t?.code ?? v.assetCode, issuer: t?.issuer ?? null, contract: v.asset }],
          protocol: vaultProtocol(v.protocol),
          href: vaultHref(v.address),
        });
    }
    return out.sort((a, b) => (b.apy ?? -1) - (a.apy ?? -1)).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets, pools, vaults, byContract, code, issuer, contract]);

  return (
    <SideCard title={`Earn with ${code}`}>
      {list.length === 0 ? (
        <Typography variant="subtitle3" color="grey.200">
          No lending market, pool or vault on Seidar takes {code} yet.
        </Typography>
      ) : (
        list.map((o) => (
          <ButtonBase
            key={o.key}
            onClick={() => router.push(o.href)}
            sx={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: { xs: "10px", md: "0.75rem" },
              p: { xs: "12px", md: "0.625rem 0.75rem" },
              borderRadius: { xs: "14px", md: "0.75rem" },
              backgroundColor: "overlay.white04",
              border: { xs: "1px solid rgba(255,255,255,0.06)", md: "none" },
              textAlign: "left",
              "&:hover": { backgroundColor: "overlay.white08" },
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: { xs: "10px", md: "0.75rem" }, minWidth: 0 }}>
              {o.legs.length > 1 ? <PairLogos legs={o.legs} size="32px" /> : <TokenLogo code={o.legs[0].code} issuer={o.legs[0].issuer} contract={o.legs[0].contract} size={{ xs: "34px", md: "2rem" }} />}
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: { xs: "14.5px", md: "1rem" }, color: "common.black", fontWeight: 600 }} noWrap>
                  {o.title}
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.1875rem" }}>
                  {o.protocol.logo && (
                    <Box component="img" src={o.protocol.logo} alt="" sx={{ width: { xs: "15px", md: "1rem" }, height: { xs: "15px", md: "1rem" }, borderRadius: "50%", objectFit: "cover" }} />
                  )}
                  <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200" }} noWrap>
                    {o.protocol.name} · {o.kind} · {o.sub}
                  </Typography>
                </Box>
              </Box>
            </Box>
            <Typography sx={{ fontSize: { xs: "14.5px", md: "1rem" }, fontWeight: 600, color: "green.main", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{o.apy == null ? "—" : `${o.apy.toFixed(2)}% APY`}</Typography>
          </ButtonBase>
        ))
      )}
    </SideCard>
  );
});

// ---------------------------------------------------------------- layout pieces

const Card = ({ children, sx }: { children: React.ReactNode; sx?: object }) => (
  <Box sx={{ borderRadius: "1.5rem", backgroundColor: "surfaceBg.section", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, p: "1.125rem", ...sx }}>{children}</Box>
);

const UP = "#01BA64";
const DOWN = "#F04438";
const signColor = (v: number | null | undefined) => (v == null || Math.abs(v) < 0.005 ? "grey.200" : v > 0 ? UP : DOWN);

function assetMatches(
  target: { code: string; issuer: string | null; contract: string | null },
  c: string,
  i: string | null | undefined,
  k?: string | null,
) {
  return target.contract
    ? k === target.contract || (c.toUpperCase() === target.code.toUpperCase() && !i)
    : c === target.code && (i ?? null) === target.issuer;
}

function headPriceText(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  if (v >= 1) return `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (v >= 0.001) return `$${v.toFixed(5).replace(/(\.\d{4,})0+$/, "$1")}`;
  return `$${v.toPrecision(3)}`;
}

function compactStatUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const fmt = (n: number, suffix: string) =>
    `$${(Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(2).replace(/\.?0+$/, ""))}${suffix}`;
  if (a >= 1e9) return fmt(v / 1e9, "b");
  if (a >= 1e6) return fmt(v / 1e6, "m");
  if (a >= 1e3) return fmt(v / 1e3, "k");
  return `$${v.toFixed(a >= 1 ? 2 : 0)}`;
}

// ---------------------------------------------------------------- left column

/** The token's name row: large logo, full name, watchlist star, live price and market stats. */
const TokenHead = memo(function TokenHead({
  code,
  issuer,
  contract,
  a,
  busy,
  price,
  ch24,
  marketCap,
  liquidityUsd,
  vol24h,
}: {
  code: string;
  issuer: string | null;
  contract: string | null;
  a: MarketAsset | null;
  busy: boolean;
  price: number | null;
  ch24: number | null;
  marketCap: number | null;
  liquidityUsd: number | null;
  vol24h: number | null;
}) {
  const watch = useTokenWatchlist();
  const id = tokenWatchId({ code, issuer, contract });
  const on = watch.has(id);
  const title = a?.name && a.name !== code ? a.name : code === "XLM" ? "Stellar Lumens" : code;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: { xs: "14px 16px", sm: "1rem 1.5rem" }, px: "0.125rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: { xs: "12px", sm: "0.875rem" }, minWidth: 0 }}>
        <TokenLogo code={code} issuer={issuer} contract={contract} src={a?.icon} size={{ xs: "64px", sm: "3.25rem" }} />
        <Box sx={{ minWidth: 0, display: "flex", alignItems: "center", gap: "0.25rem" }}>
          <Typography
            sx={{
              fontSize: { xs: "24px", sm: "1.5rem" },
              fontWeight: 500,
              letterSpacing: { xs: "-0.03em", sm: "normal" },
              color: "common.black",
              lineHeight: { xs: "28px", sm: 1.2 },
            }}
            noWrap
          >
            {title}
          </Typography>
          <Tooltip title={on ? "Remove from watchlist" : "Add to watchlist"} arrow>
            <IconButton onClick={() => watch.toggle(id)} sx={{ color: on ? "#F5B83D" : "grey.200", p: "0.375rem" }}>
              {on ? <StarRoundedIcon sx={{ fontSize: { xs: "22px", sm: "1.5rem" } }} /> : <StarBorderRoundedIcon sx={{ fontSize: { xs: "22px", sm: "1.5rem" } }} />}
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          width: { xs: "100%", sm: "auto" },
          gap: { xs: "12px 16px", sm: "1rem 1.5rem" },
          ml: { xs: 0, sm: "auto" },
        }}
      >
        <Typography
          component="div"
          sx={{
            fontSize: { xs: "24px", sm: "1.75rem" },
            fontWeight: 600,
            lineHeight: 1.15,
            letterSpacing: "-0.02em",
            color: "common.black",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <Shimmer on={busy && price == null} width="6.5rem" height="2rem">
            {headPriceText(price)}
          </Shimmer>
        </Typography>

        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: { xs: "10px 16px", sm: "0.875rem 1.375rem" } }}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <Typography sx={{ fontSize: { xs: "12px", sm: "0.75rem" }, fontWeight: 500, color: "grey.200", lineHeight: 1.2 }}>MC</Typography>
              <Tooltip title="Circulating supply multiplied by current USD price." arrow>
                <InfoOutlinedIcon sx={{ fontSize: { xs: "13px", sm: "0.75rem" }, color: "grey.200", opacity: 0.75, cursor: "help" }} />
              </Tooltip>
            </Box>
            <Typography
              sx={{
                fontSize: { xs: "14px", sm: "0.9375rem" },
                fontWeight: 600,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                borderBottom: "1px dotted rgba(158, 158, 158, 0.55)",
                pb: "0.0625rem",
                width: "fit-content",
              }}
            >
              {compactStatUsd(marketCap)}
            </Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <Typography sx={{ fontSize: { xs: "12px", sm: "0.75rem" }, fontWeight: 500, color: "grey.200", lineHeight: 1.2, whiteSpace: "nowrap" }}>
              24h Change
            </Typography>
            <Typography
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.25rem",
                fontSize: { xs: "14px", sm: "0.9375rem" },
                fontWeight: 600,
                color: ch24 == null ? "grey.200" : ch24 > 0 ? "#01BA64" : "#FF2D55",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
                whiteSpace: "nowrap",
              }}
            >
              {ch24 == null ? (
                "—"
              ) : (
                <>
                  <Box component="span" sx={{ fontSize: { xs: "11px", sm: "0.6875rem" }, lineHeight: 1 }}>
                    {ch24 > 0 ? "▲" : "▼"}
                  </Box>
                  {`${Math.abs(ch24) < 0.005 ? "0" : Math.abs(ch24).toFixed(2).replace(/\.?0+$/, "")}%`}
                </>
              )}
            </Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <Typography sx={{ fontSize: { xs: "12px", sm: "0.75rem" }, fontWeight: 500, color: "grey.200", lineHeight: 1.2 }}>
              Liquidity
            </Typography>
            <Typography
              sx={{
                fontSize: { xs: "14px", sm: "0.9375rem" },
                fontWeight: 600,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
              }}
            >
              {compactStatUsd(liquidityUsd)}
            </Typography>
          </Box>

          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <Typography sx={{ fontSize: { xs: "12px", sm: "0.75rem" }, fontWeight: 500, color: "grey.200", lineHeight: 1.2, whiteSpace: "nowrap" }}>
              24h Vol
            </Typography>
            <Typography
              sx={{
                fontSize: { xs: "14px", sm: "0.9375rem" },
                fontWeight: 600,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.25,
              }}
            >
              {compactStatUsd(vol24h)}
            </Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  );
});

function about(code: string, a: MarketAsset | null, issuer: string | null, contract: string | null) {
  if (code === "XLM" && !issuer) return "Lumens (XLM) are the native asset of the Stellar network: they pay network fees and account reserves, and are the most traded asset on Stellar's DEX.";
  const cats = a?.cats?.length ? a.cats.map(categoryLabel).join(", ").toLowerCase() : null;
  const by = a?.domain ? ` issued by ${a.domain}` : issuer ? " issued on Stellar" : "";
  const kind = contract ? "a Soroban token" : "a Stellar asset";
  return `${a?.name && a.name !== code ? `${a.name} (${code})` : code} is ${kind}${by}${cats ? `, listed under ${cats}` : ""}.${a?.holders != null ? ` ${compactNum(a.holders)} accounts hold it.` : ""}`;
}

const InfoRow = ({ label, tip, value, mono }: { label: string; tip?: string; value: React.ReactNode; mono?: boolean }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", py: { xs: "9px", md: "0.5rem" } }}>
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", minWidth: 0 }}>
      <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }} noWrap>
        {label}
      </Typography>
      {tip && (
        <Tooltip title={tip} arrow>
          <HelpOutlineRoundedIcon sx={{ fontSize: { xs: "15px", md: "0.9375rem" }, color: "grey.200", opacity: 0.7, cursor: "help" }} />
        </Tooltip>
      )}
    </Box>
    <Typography
      component="div"
      sx={{
        fontSize: { xs: "14px", md: "0.9375rem" },
        fontWeight: 600,
        color: "common.black",
        textAlign: "right",
        flexShrink: 0,
        fontVariantNumeric: "tabular-nums",
        ...(mono && { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontWeight: 500 }),
      }}
    >
      {value}
    </Typography>
  </Box>
);

const OverviewTab = memo(function OverviewTab({
  code,
  issuer,
  contract,
  a,
  today,
  headPrice,
  ch24,
  marketCap,
  vol24h,
}: {
  code: string;
  issuer: string | null;
  contract: string | null;
  a: MarketAsset | null;
  today: { low: number; high: number } | null;
  headPrice: number | null;
  ch24: number | null;
  marketCap: number | null;
  vol24h: number | null;
}) {
  const expert = contract
    ? `https://stellar.expert/explorer/public/contract/${contract}`
    : `https://stellar.expert/explorer/public/asset/${issuer ? `${code}-${issuer}` : "XLM"}`;
  const text = about(code, a, issuer, contract);
  const price = headPrice ?? a?.price ?? null;
  const spark = a?.spark ?? [];
  const high7d = spark.length ? Math.max(...spark) : null;
  const low7d = spark.length ? Math.min(...spark) : null;

  const pos = today && price != null && today.high > today.low ? (price - today.low) / (today.high - today.low) : null;
  const posLabel = pos == null ? "Live Stellar price" : pos >= 0.7 ? "Near day high" : pos <= 0.3 ? "Near day low" : "Near midpoint";
  const highPct = today && price != null && price > 0 ? ((today.high - price) / price) * 100 : null;
  const lowPct = today && price != null && price > 0 ? ((price - today.low) / price) * 100 : null;
  const moveLabel = ch24 == null ? "No 24h change" : ch24 >= 2 ? "Strong positive move" : ch24 > 0 ? "Positive move" : ch24 <= -2 ? "Sharp pullback" : ch24 < 0 ? "Negative move" : "Flat";

  const cellSx = {
    p: { xs: "16px", md: "1.375rem" },
    display: "flex",
    flexDirection: "column",
    gap: { xs: "12px", md: "0.875rem" },
  };
  const colDivider = (t: { palette: { overlay: { white08: string } } }) => `0.0625rem solid ${t.palette.overlay.white08}`;

  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {/* Top 3-column section inside one unified card: Market data, Supply, Price extremes */}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
        <Box sx={{ ...cellSx, borderBottom: { xs: colDivider, md: "none" }, borderRight: { xs: "none", md: colDivider } }}>
          <Box>
            <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black" }}>Market data</Typography>
            <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200", mt: "0.1875rem" }}>Live market data</Typography>
          </Box>
          <Box>
            <InfoRow label="Market cap" tip="Circulating supply multiplied by current USD price." value={compactUsd(marketCap)} />
            <InfoRow label="24h volume" tip="24-hour trading volume across Stellar markets." value={compactUsd(vol24h ?? a?.volume24h)} />
            <InfoRow label="7d DEX volume" tip="7-day Stellar DEX and pool trading volume." value={compactUsd(a?.volume7d)} />
            <InfoRow label="Holders" tip="Funded accounts holding this asset." value={a?.holders == null ? "—" : compactNum(a.holders)} />
          </Box>
        </Box>

        <Box sx={{ ...cellSx, borderBottom: { xs: colDivider, md: "none" }, borderRight: { xs: "none", md: colDivider } }}>
          <Box>
            <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black" }}>Supply</Typography>
            <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200", mt: "0.1875rem" }}>Token supply</Typography>
          </Box>
          <Box>
            <InfoRow label="Total supply" tip="Total issued supply on Stellar." value={a ? `${compactNum(a.supply)} ${code}` : "—"} />
            <InfoRow label={contract ? "Contract" : "Issuer"} tip="On-chain identifier on Stellar." value={contract ? shortAddress(contract, 5, 5) : issuer ? shortAddress(issuer, 5, 5) : "Native"} mono={!!(contract || issuer)} />
          </Box>
        </Box>

        <Box sx={cellSx}>
          <Box>
            <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black" }}>Price extremes</Typography>
            <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200", mt: "0.1875rem" }}>7-day and 24-hour extremes</Typography>
          </Box>
          <Box>
            <InfoRow label="7d high" tip="Highest daily price over the last 7 days." value={high7d != null ? priceText(high7d) : "—"} />
            <InfoRow label="7d low" tip="Lowest daily price over the last 7 days." value={low7d != null ? priceText(low7d) : "—"} />
            <InfoRow label="24h high" tip="Highest price in the last 24 hours." value={today ? priceText(today.high) : "—"} />
            <InfoRow label="24h range" tip="24-hour low to high range." value={today ? `${priceText(today.low)} – ${priceText(today.high)}` : "—"} />
          </Box>
        </Box>
      </Box>

      {/* Bottom 2-column section inside the same card: Asset snapshot, Market signals */}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, borderTop: colDivider }}>
        <Box sx={{ p: { xs: "16px", md: "1.375rem" }, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: { xs: "14px", md: "1.125rem" }, borderBottom: { xs: colDivider, md: "none" }, borderRight: { xs: "none", md: colDivider } }}>
          <Box>
            <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black", mb: "0.5rem" }}>Asset snapshot</Typography>
            <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200", lineHeight: 1.6 }}>{text}</Typography>
          </Box>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.375rem" }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: { xs: "8px", md: "0.4375rem" } }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "grey.200" }}>
                <PublicRoundedIcon sx={{ fontSize: { xs: "16px", md: "1.0625rem" } }} />
                <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>Category</Typography>
              </Box>
              <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, fontWeight: 600, color: "common.black" }}>
                {a?.cats?.length ? a.cats.map(categoryLabel).join(", ") : "Stellar asset"}
              </Typography>
            </Box>
            {a?.domain && (
              <Box component="a" href={`https://${a.domain}`} target="_blank" rel="noreferrer" sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: { xs: "8px", md: "0.4375rem" }, textDecoration: "none", "&:hover .link-val": { textDecoration: "underline" } }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "grey.200" }}>
                  <LanguageRoundedIcon sx={{ fontSize: { xs: "16px", md: "1.0625rem" } }} />
                  <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>Website</Typography>
                </Box>
                <Typography className="link-val" sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, fontWeight: 600, color: "common.black" }}>
                  {a.domain}
                </Typography>
              </Box>
            )}
            <Box component="a" href={expert} target="_blank" rel="noreferrer" sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: { xs: "8px", md: "0.4375rem" }, textDecoration: "none", "&:hover .link-val": { textDecoration: "underline" } }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "grey.200" }}>
                <OpenInNewIcon sx={{ fontSize: { xs: "16px", md: "1.0625rem" } }} />
                <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>Explorer</Typography>
              </Box>
              <Typography className="link-val" sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, fontWeight: 600, color: "common.black" }}>
                Stellar Expert
              </Typography>
            </Box>
          </Box>
        </Box>

        <Box sx={{ p: { xs: "16px", md: "1.375rem" }, display: "flex", flexDirection: "column", gap: { xs: "12px", md: "1rem" } }}>
          <Typography sx={{ fontSize: { xs: "16px", md: "1.125rem" }, fontWeight: 700, color: "common.black" }}>Market signals</Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: { xs: "10px", md: "0.875rem" }, flex: 1 }}>
            <Box sx={{ p: { xs: "14px", md: "1rem" }, borderRadius: { xs: "16px", md: "0.75rem" }, backgroundColor: { xs: "#141414", md: "overlay.white04" }, border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
              <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200", mb: "0.25rem" }}>24h</Typography>
              <Typography sx={{ fontSize: { xs: "19px", md: "1.375rem" }, fontWeight: 700, color: signColor(ch24), fontVariantNumeric: "tabular-nums" }}>
                {ch24 == null ? "—" : `${ch24 >= 0 ? "+" : "−"}${Math.abs(ch24).toFixed(2)}%`}
              </Typography>
              <Typography sx={{ fontSize: { xs: "12px", md: "0.8125rem" }, color: "grey.200", mt: "0.25rem" }}>{moveLabel}</Typography>
            </Box>
            <Box sx={{ p: { xs: "14px", md: "1rem" }, borderRadius: { xs: "16px", md: "0.75rem" }, backgroundColor: { xs: "#141414", md: "overlay.white04" }, border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
              <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200", mb: "0.25rem" }}>Current</Typography>
              <Typography sx={{ fontSize: { xs: "19px", md: "1.375rem" }, fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {price != null ? priceText(price) : "—"}
              </Typography>
              <Typography sx={{ fontSize: { xs: "12px", md: "0.8125rem" }, color: "grey.200", mt: "0.25rem" }}>{posLabel}</Typography>
            </Box>
            <Box sx={{ p: { xs: "14px", md: "1rem" }, borderRadius: { xs: "16px", md: "0.75rem" }, backgroundColor: { xs: "#141414", md: "overlay.white04" }, border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
              <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200", mb: "0.25rem" }}>Day high</Typography>
              <Typography sx={{ fontSize: { xs: "19px", md: "1.375rem" }, fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {today ? priceText(today.high) : "—"}
              </Typography>
              <Typography sx={{ fontSize: { xs: "12px", md: "0.8125rem" }, color: "grey.200", mt: "0.25rem" }}>
                {highPct != null ? `${Math.max(0, highPct).toFixed(1)}% above now` : "24h peak"}
              </Typography>
            </Box>
            <Box sx={{ p: { xs: "14px", md: "1rem" }, borderRadius: { xs: "16px", md: "0.75rem" }, backgroundColor: { xs: "#141414", md: "overlay.white04" }, border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
              <Typography sx={{ fontSize: { xs: "12.5px", md: "0.8125rem" }, color: "grey.200", mb: "0.25rem" }}>Day low</Typography>
              <Typography sx={{ fontSize: { xs: "19px", md: "1.375rem" }, fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {today ? priceText(today.low) : "—"}
              </Typography>
              <Typography sx={{ fontSize: { xs: "12px", md: "0.8125rem" }, color: "grey.200", mt: "0.25rem" }}>
                {lowPct != null ? `${Math.max(0, lowPct).toFixed(1)}% below now` : "24h trough"}
              </Typography>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
});

// ---------------------------------------------------------------- centre column

const ChartCard = memo(function ChartCard({ code, chartKey, price, spark, trades, orderLines }: { code: string; chartKey: string | null; price: number | null; spark?: number[]; trades: ReturnType<typeof useTrades>; orderLines?: TvOrderLine[] }) {
  // Today's buyers (most recent first, distinct wallets) for the line under the chart card.
  const buyers = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const t of trades.trades)
      if (t.side === "buy" && t.buyer && !t.buyer.startsWith("pool:") && Date.now() - t.time < 24 * 3600_000 && !seen.has(t.buyer)) {
        seen.add(t.buyer);
        out.push(t.buyer);
      }
    return out;
  }, [trades.trades]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <Card sx={{ p: 0, overflow: "hidden", width: "100%" }}>
        <PriceChart code={code} chartKey={chartKey} livePrice={price} spark={spark} orderLines={orderLines} />
      </Card>

      {trades.supported && (
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", px: "0.25rem", minHeight: "1.75rem" }}>
          {buyers.length ? (
            <>
              <Box sx={{ display: "flex" }}>
                {buyers.slice(0, 3).map((b, i) => (
                  <Box key={b} sx={{ ml: i ? "-0.5rem" : 0, borderRadius: "50%", border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}`, lineHeight: 0 }}>
                    <ProfileAvatar address={b} size="26px" />
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200" }}>
                <Box component="span" sx={{ color: "common.black", fontWeight: 700 }}>
                  {buyers.length}
                  {trades.capped ? "+" : ""}
                </Box>{" "}
                {buyers.length === 1 ? "wallet" : "wallets"} bought {code} today
              </Typography>
            </>
          ) : (
            <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200" }}>{trades.loading ? "" : `No one bought ${code} on the DEX today yet`}</Typography>
          )}
        </Box>
      )}
    </Box>
  );
});

function ago(t: number) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const PRIMARY_TABS = [
  { id: "overview", label: "Overview" },
  { id: "holders", label: "Holders" },
  { id: "traders", label: "Traders" },
  { id: "trades", label: "Trades" },
  { id: "earn", label: "Earn" },
] as const;

const PERSONAL_TABS = [
  { id: "holding", label: "My Holdings" },
  { id: "orders", label: "My Orders" },
] as const;

type PageTab = (typeof PRIMARY_TABS)[number]["id"] | (typeof PERSONAL_TABS)[number]["id"];

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

const TAB_IN = {
  "@keyframes assetTabIn": { from: { opacity: 0 }, to: { opacity: 1 } },
  animation: "assetTabIn 200ms ease-out",
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
};

/** Portfolio-style section tabs above the lower detail/activity card, with a sliding primary underline. */
function AssetTabs({
  tab,
  onTab,
  holdersCount,
}: {
  tab: PageTab;
  onTab: (t: PageTab) => void;
  holdersCount: number | null;
}) {
  const row = useRef<HTMLDivElement | null>(null);
  const refs = useRef<Partial<Record<string, HTMLElement | null>>>({});
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);

  useIso(() => {
    const place = () => {
      const el = refs.current[tab];
      if (!el) return setBar(null);
      setBar({ left: el.offsetLeft + 4, width: Math.max(16, el.offsetWidth - 8) });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro && row.current) ro.observe(row.current);
    return () => ro?.disconnect();
  }, [tab, holdersCount]);

  useEffect(() => {
    if (!bar || animate) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [bar, animate]);

  const renderTab = (t: { id: PageTab; label: string }) => {
    const active = tab === t.id;
    return (
      <ButtonBase
        key={t.id}
        ref={(el: HTMLButtonElement | null) => {
          refs.current[t.id] = el;
        }}
        onClick={() => onTab(t.id)}
        role="tab"
        aria-selected={active}
        sx={{
          position: "relative",
          px: "0.25rem",
          height: "3rem",
          fontSize: { xs: "0.9375rem", sm: "1.0625rem" },
          fontWeight: 600,
          whiteSpace: "nowrap",
          display: "inline-flex",
          alignItems: "center",
          gap: "0.4375rem",
          color: active ? "common.black" : "grey.200",
          transition: "color 200ms ease",
          "&:hover": { color: "common.black" },
        }}
      >
        <span>{t.label}</span>
        {t.id === "holders" && holdersCount != null && (
          <Box component="span" sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {compactNum(holdersCount)}
          </Box>
        )}
      </ButtonBase>
    );
  };

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
      <Box
        ref={row}
        sx={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: { xs: "1rem", sm: "1.75rem" },
          flex: 1,
          minWidth: 0,
          overflowX: "auto",
          overflowY: "hidden",
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
        }}
      >
        {PRIMARY_TABS.map(renderTab)}
        <Box sx={{ width: "0.0625rem", height: "1.125rem", backgroundColor: "overlay.white15", flexShrink: 0 }} />
        {PERSONAL_TABS.map(renderTab)}
        {bar && (
          <Box
            aria-hidden
            sx={{
              position: "absolute",
              bottom: 0,
              left: 0,
              height: "0.1875rem",
              width: bar.width,
              transform: `translateX(${bar.left}px)`,
              borderRadius: "999rem",
              backgroundColor: "primary.main",
              transition: animate ? "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
              willChange: "transform, width",
            }}
          />
        )}
      </Box>
    </Box>
  );
}

/** Isolated lower tab section: switching tabs re-renders only this section and keeps visited tabs mounted. */
const AssetLowerSection = memo(function AssetLowerSection({
  id,
  code,
  issuer,
  contract,
  a,
  today,
  ch24,
  marketCap,
  vol24h,
  headPrice,
  xlmUsd,
  assets,
  holders,
  holdersCount,
  totalSupply,
  holdersLoading,
  traders,
  tradersByAddress,
  holdersByAddress,
  directory,
  trades,
  tradesLoading,
  tradesSupported,
  walletFilter,
  onWalletFilter,
  onSelectWallet,
  onFilterTrades,
  tradeJumpSeq,
}: {
  id: string;
  code: string;
  issuer: string | null;
  contract: string | null;
  a: MarketAsset | null;
  today: { low: number; high: number } | null;
  ch24: number | null;
  marketCap: number | null;
  vol24h: number | null;
  headPrice: number | null;
  xlmUsd: number | null;
  assets: MarketAsset[];
  holders: ReturnType<typeof useAssetHolders>["holders"];
  holdersCount: number | null;
  totalSupply: number | null;
  holdersLoading: boolean;
  traders: ReturnType<typeof aggregateTraders>;
  tradersByAddress: Map<string, ReturnType<typeof aggregateTraders>[number]>;
  holdersByAddress: Map<string, ReturnType<typeof useAssetHolders>["holders"][number]>;
  directory: ReturnType<typeof useDirectoryMap>;
  trades: ReturnType<typeof useTrades>["trades"];
  tradesLoading: boolean;
  tradesSupported: boolean;
  walletFilter: string | null;
  onWalletFilter: (addr: string | null) => void;
  onSelectWallet: (addr: string) => void;
  onFilterTrades: (addr: string) => void;
  tradeJumpSeq: number;
}) {
  const [tab, setTab] = useState<PageTab>("overview");
  const [visited, setVisited] = useState<Set<PageTab>>(() => new Set(["overview"]));
  const lastJumpRef = useRef(tradeJumpSeq);

  useEffect(() => {
    setTab("overview");
    setVisited(new Set(["overview"]));
  }, [id]);

  useEffect(() => {
    if (tradeJumpSeq > lastJumpRef.current) {
      lastJumpRef.current = tradeJumpSeq;
      setTab("trades");
      setVisited((prev) => (prev.has("trades") ? prev : new Set([...prev, "trades"])));
    }
  }, [tradeJumpSeq]);

  const pickTab = useCallback((t: PageTab) => {
    setTab(t);
    setVisited((prev) => (prev.has(t) ? prev : new Set([...prev, t])));
  }, []);

  return (
    <Box sx={{ mt: { xs: "0.25rem", md: "0.75rem" } }}>
      <Box sx={{ display: { xs: "none", md: "block" } }}>
        <AssetTabs tab={tab} onTab={pickTab} holdersCount={holdersCount} />
      </Box>
      <Box
        className="seidar-card"
        sx={{
          mt: { xs: 0, md: "1.25rem" },
          borderRadius: { xs: "24px", md: "1.5rem" },
          backgroundColor: "surfaceBg.section",
          border: (t) => `0.0625rem solid ${t.palette.border.main1000}`,
          minHeight: { xs: "20rem", md: "28rem" },
          overflow: { xs: "visible", md: "hidden" },
          overflowAnchor: "none",
        }}
      >
        {/* Mobile Activity-card sticky pill tab header (matches Vault / Pool / Lending Activity card) */}
        <Box
          sx={{
            display: { xs: "flex", md: "none" },
            position: "sticky",
            top: "4.25rem",
            zIndex: 3,
            alignItems: "center",
            px: "14px",
            py: "12px",
            backgroundColor: "rgba(9, 9, 9, 0.92)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderTopLeftRadius: "24px",
            borderTopRightRadius: "24px",
            borderBottom: "1px solid rgba(255,255,255,0.07)",
          }}
        >
          <Box
            role="tablist"
            aria-label="Token overview and activity"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              width: "100%",
              minWidth: 0,
              overflowX: "auto",
              overflowY: "hidden",
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
            }}
          >
            {PRIMARY_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => pickTab(t.id)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    height: "36px",
                    px: "14px",
                    borderRadius: "10px",
                    flexShrink: 0,
                    backgroundColor: active ? "#171717" : "transparent",
                    border: "1px solid",
                    borderColor: active ? "rgba(255,255,255,0.10)" : "transparent",
                    fontSize: "13.5px",
                    fontWeight: 500,
                    whiteSpace: "nowrap",
                    color: active ? "#FFFFFF" : "rgba(255,255,255,0.56)",
                    transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
                  }}
                >
                  <span>{t.label}</span>
                  {t.id === "holders" && holdersCount != null && (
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
                        color: active ? "#FFFFFF" : "rgba(255,255,255,0.64)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {compactNum(holdersCount)}
                    </Box>
                  )}
                </ButtonBase>
              );
            })}
            <Box sx={{ width: "1px", height: "18px", backgroundColor: "rgba(255,255,255,0.12)", flexShrink: 0, mx: "2px" }} />
            {PERSONAL_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => pickTab(t.id)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    height: "36px",
                    px: "14px",
                    borderRadius: "10px",
                    flexShrink: 0,
                    backgroundColor: active ? "#171717" : "transparent",
                    border: "1px solid",
                    borderColor: active ? "rgba(255,255,255,0.10)" : "transparent",
                    fontSize: "13.5px",
                    fontWeight: 500,
                    whiteSpace: "nowrap",
                    color: active ? "#FFFFFF" : "rgba(255,255,255,0.56)",
                    transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
                  }}
                >
                  <span>{t.label}</span>
                </ButtonBase>
              );
            })}
          </Box>
        </Box>
        {visited.has("overview") && (
          <Box sx={{ display: tab === "overview" ? "block" : "none", ...(tab === "overview" ? TAB_IN : {}) }}>
            <OverviewTab code={code} issuer={issuer} contract={contract} a={a} today={today} headPrice={headPrice} ch24={ch24} marketCap={marketCap} vol24h={vol24h} />
          </Box>
        )}
        {visited.has("holders") && (
          <Box sx={{ display: tab === "holders" ? "block" : "none", ...(tab === "holders" ? TAB_IN : {}) }}>
            <HoldersTab
              code={code}
              holders={holders}
              holderCount={holdersCount}
              totalSupply={totalSupply}
              marketSupply={a?.supply ?? null}
              loading={holdersLoading}
              priceUsd={headPrice}
              tradersByAddress={tradersByAddress}
              marketAssets={assets}
              active={tab === "holders"}
              onFilterTrades={onFilterTrades}
              onSelectWallet={onSelectWallet}
            />
          </Box>
        )}
        {visited.has("traders") && (
          <Box sx={{ display: tab === "traders" ? "block" : "none", ...(tab === "traders" ? TAB_IN : {}) }}>
            <TradersTab
              code={code}
              traders={traders}
              holdersByAddress={holdersByAddress}
              directory={directory}
              loading={tradesLoading}
              priceUsd={headPrice}
              marketAssets={assets}
              active={tab === "traders"}
              onFilterTrades={onFilterTrades}
              onSelectWallet={onSelectWallet}
            />
          </Box>
        )}
        {visited.has("trades") && (
          <Box sx={{ display: tab === "trades" ? "block" : "none", ...(tab === "trades" ? TAB_IN : {}) }}>
            <TradesTab
              code={code}
              trades={trades}
              tradersByAddress={tradersByAddress}
              holdersByAddress={holdersByAddress}
              directory={directory}
              loading={tradesLoading}
              supported={tradesSupported}
              xlmUsd={xlmUsd}
              marketAssets={assets}
              active={tab === "trades"}
              walletFilter={walletFilter}
              onWalletFilter={onWalletFilter}
              onSelectWallet={onSelectWallet}
            />
          </Box>
        )}
        {visited.has("earn") && (
          <Box sx={{ display: tab === "earn" ? "block" : "none", ...(tab === "earn" ? TAB_IN : {}), p: "0.5rem" }}>
            <EarnWith code={code} issuer={issuer} contract={contract} />
          </Box>
        )}
        {visited.has("holding") && (
          <Box sx={{ display: tab === "holding" ? "block" : "none", ...(tab === "holding" ? TAB_IN : {}), p: "0.5rem" }}>
            <YourHolding code={code} issuer={issuer} contract={contract} />
          </Box>
        )}
        {visited.has("orders") && (
          <Box sx={{ display: tab === "orders" ? "block" : "none", ...(tab === "orders" ? TAB_IN : {}) }}>
            <MyOrdersTab code={code} issuer={issuer} contract={contract} />
          </Box>
        )}
      </Box>
    </Box>
  );
});

// ---------------------------------------------------------------- right column

type NewsItem = { title: string; link: string; pubDate: string };
const NewsCard = memo(function NewsCard({ code, name }: { code: string; name: string | null }) {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/news", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { items?: NewsItem[] } | null) => live && setItems(j?.items ?? []))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, []);
  const { aboutCount, list } = useMemo(() => {
    const terms = [code, name].filter((x): x is string => !!x && x.length >= 3).map((x) => x.toLowerCase());
    const about = (items ?? []).filter((n) => terms.some((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(n.title)));
    return { aboutCount: about.length, list: (about.length ? about : (items ?? [])).slice(0, 6) };
  }, [items, code, name]);
  return (
    <Card sx={{ p: 0, overflow: "hidden" }}>
      <Typography sx={{ px: { xs: "16px", md: "1.125rem" }, pt: { xs: "16px", md: "1rem" }, pb: { xs: "8px", md: "0.5rem" }, fontSize: { xs: "16px", md: "1.0625rem" }, fontWeight: 700, color: "common.black" }}>
        {aboutCount > 0 ? "News" : "Recent news"}
      </Typography>
      {items == null ? (
        <Box sx={{ p: "1rem", display: "grid", gap: "0.75rem" }}>
          {Array.from({ length: 4 }, (_, i) => (
            <Shimmer key={i} on width="100%" height="3rem" />
          ))}
        </Box>
      ) : !list.length ? (
        <Typography sx={{ px: { xs: "16px", md: "1.125rem" }, pb: { xs: "16px", md: "1rem" }, fontSize: { xs: "13.5px", md: "0.875rem" }, color: "grey.200" }}>No news yet.</Typography>
      ) : (
        list.map((n, i) => (
          <Box
            key={n.link}
            component="a"
            href={n.link}
            target="_blank"
            rel="noreferrer"
            sx={{ display: "block", px: { xs: "16px", md: "1.125rem" }, py: { xs: "12px", md: "0.75rem" }, textDecoration: "none", borderTop: i ? (t) => `0.0625rem solid ${t.palette.overlay.white08}` : "none", transition: "background-color 140ms ease", "&:hover": { backgroundColor: "overlay.white04" } }}
          >
            <Typography sx={{ fontSize: { xs: "12px", md: "0.75rem" }, color: "grey.200", mb: "0.25rem" }}>
              <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
                Lumen Loop
              </Box>{" "}
              {Number.isFinite(Date.parse(n.pubDate)) ? `${ago(Date.parse(n.pubDate))} ago` : ""}
            </Typography>
            <Typography sx={{ fontSize: { xs: "14px", md: "0.875rem" }, color: "common.black", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{n.title}</Typography>
          </Box>
        ))
      )}
    </Card>
  );
});

// ---------------------------------------------------------------- page

/** From here up the page is two columns, each scrolling on its own (matches MUI `md` = 900px). */
const TWO_COL = "(min-width: 56.25rem)";

/** One Stellar asset, two columns: the token, its chart, activity and details · trade and news. */
export default function Asset() {
  const rawParam = useAssetParam();
  const { assets, loading } = useMarketAssets();
  const { byContract } = useTokenCatalogue();
  const { pools } = usePools();
  const { markets } = useLendMarkets();
  const { rows: vaults } = useVaultList();

  // Resolve SAC contract URLs (e.g. USDC:CCW67... or bare contract) and unambiguous bare symbols
  // back to their canonical Stellar asset so market stats, charts, trades, and holders all work.
  const resolved = useMemo(() => {
    let { code, issuer, contract, id, chartKey } = rawParam;
    if (contract) {
      const cat = byContract.get(contract);
      if (cat) {
        if (isNativeXlmRef({ code: cat.code, issuer: cat.issuer, contract })) {
          return { code: "XLM", issuer: null, contract: null, id: "XLM", chartKey: "native" as string | null };
        }
        if (cat.issuer) {
          code = cat.code;
          issuer = cat.issuer;
          contract = null;
          id = `${code}:${issuer}`;
          chartKey = `${code}:${issuer}`;
        } else if (code === contract && cat.code) {
          code = cat.code;
          id = `${code}:${contract}`;
        }
      }
    } else if (!issuer && code.toUpperCase() !== "XLM") {
      const matches = assets.filter((x) => x.code.toUpperCase() === code.toUpperCase());
      const m =
        matches.length === 1
          ? matches[0]
          : matches.find(
              (x) => x.marketCap != null && matches.every((b) => b === x || (b.marketCap ?? 0) * 100 < (x.marketCap ?? 0)),
            );
      if (m) {
        code = m.code;
        issuer = m.issuer;
        contract = m.contract;
        id = m.id;
        chartKey = m.id === "XLM" ? "native" : m.issuer ? `${m.code}:${m.issuer}` : null;
      }
    }
    return { code, issuer, contract, id, chartKey };
  }, [rawParam, byContract, assets]);

  const { code, issuer, contract, id, chartKey } = resolved;
  const isXlm = id === "XLM";
  const a = useMemo(
    () =>
      assets.find((x) => x.id === id) ??
      (isXlm ? assets.find((x) => x.id === "XLM" || (x.code.toUpperCase() === "XLM" && !x.issuer)) : undefined) ??
      (issuer ? assets.find((x) => x.issuer === issuer && x.code.toUpperCase() === code.toUpperCase()) : undefined) ??
      (contract ? assets.find((x) => x.contract === contract) : undefined) ??
      null,
    [assets, id, isXlm, issuer, code, contract],
  );

  // Live spot + 24h fallback from /api/prices for tokens outside /market/assets or when a field is missing.
  const priceCode = code && !/^C[A-Z2-7]{55}$/.test(code) ? code.toUpperCase() : null;
  const needLivePrice = !!priceCode && (!a || a.price == null || a.change24h == null);
  const priceResp = useShared<{ ok?: boolean; prices?: Record<string, number | null>; changes?: Record<string, number | null> } | null>(
    needLivePrice ? `prices:token:${priceCode}` : null,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(priceCode!)}`),
    60_000,
  );
  const liveSpot = priceCode ? (priceResp.value?.prices?.[priceCode] ?? null) : null;
  const liveChange = priceCode ? (priceResp.value?.changes?.[priceCode] ?? null) : null;

  const xlmUsd = assets.find((x) => x.id === "XLM")?.price ?? null;
  const trades = useTrades(code, issuer, contract);
  const holdersState = useAssetHolders(code, issuer, contract);
  const traders = useMemo(() => aggregateTraders(trades.trades, xlmUsd), [trades.trades, xlmUsd]);
  const holdersByAddress = useMemo(() => new Map(holdersState.holders.map((h) => [h.address, h])), [holdersState.holders]);
  const tradersByAddress = useMemo(() => new Map(traders.map((t) => [t.address, t])), [traders]);
  const holdersCount = holdersState.holderCount ?? a?.holders ?? null;
  const dirAddresses = useMemo(() => {
    const out = traders.slice(0, 50).map((t) => t.address);
    for (const tr of trades.trades.slice(0, 60)) {
      const actor = tradeActor(tr);
      if (actor && !actor.startsWith("pool:")) out.push(actor);
    }
    return out;
  }, [traders, trades.trades]);
  const directory = useDirectoryMap(dirAddresses);
  const [walletFilter, setWalletFilter] = useState<string | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<string | null>(null);
  const [tradeJumpSeq, setTradeJumpSeq] = useState(0);
  const [orderLines, setOrderLines] = useState<TvOrderLine[]>([]);
  const [tradeSide, setTradeSide] = useState<TradeSide>("buy");
  const [mobileTradeOpen, setMobileTradeOpen] = useState(false);
  const day = useChart(chartKey, "1d");
  const today = useMemo(
    () => (day.points.length >= 2 ? { low: Math.min(...day.points.map((p) => p.px)), high: Math.max(...day.points.map((p) => p.px)) } : null),
    [day.points],
  );
  const dayLast = day.points.length ? day.points[day.points.length - 1].px : null;
  const headPrice = a?.price ?? liveSpot ?? dayLast;
  const ch24 = day.change ?? a?.change24h ?? liveChange;
  const headMarketCap =
    a?.marketCap ?? (a?.supply && headPrice != null && !isXlm ? a.supply * headPrice : null);
  const busy = (loading && !a) || (needLivePrice && priceResp.loading && headPrice == null);
  const target = useMemo(() => ({ code, issuer, contract }), [code, issuer, contract]);
  const tradesVol24h = useMemo(() => {
    if (!trades.trades.length || !headPrice) return 0;
    const cutoff = Date.now() - 24 * 3600_000;
    const baseSum = trades.trades.reduce((s, t) => (t.time >= cutoff ? s + t.amount : s), 0);
    return baseSum * headPrice;
  }, [trades.trades, headPrice]);
  const { liquidityUsd, vol24h } = useMemo(() => {
    const dexTvl = pools.reduce(
      (s, p) => (p.legs.some((l) => assetMatches(target, l.code, l.issuer, l.contract)) ? s + (p.tvlUsd ?? 0) : s),
      0,
    );
    const lendVaultTvl =
      markets.reduce((s, m) => (assetMatches(target, m.code, m.issuer, m.contract) ? s + (m.suppliedUsd ?? 0) : s), 0) +
      vaults.reduce((s, v) => {
        if (v.paused) return s;
        const vt = byContract.get(v.asset);
        const hit = contract
          ? v.asset === contract
          : vt
            ? assetMatches(target, vt.code, vt.issuer, v.asset)
            : v.assetCode === code && !issuer;
        return hit ? s + (v.tvlUsd ?? 0) : s;
      }, 0);
    const poolVol = pools.reduce(
      (s, p) => (p.legs.some((l) => assetMatches(target, l.code, l.issuer, l.contract)) ? s + (p.volume24hUsd ?? 0) : s),
      0,
    );
    const sdexVol = Math.max(day.volumeUsd ?? 0, tradesVol24h);
    const dexVol = (a?.volume24h ?? 0) > 0 ? (a?.volume24h ?? 0) : poolVol;
    const totalVol = Math.max(dexVol, sdexVol);
    return {
      liquidityUsd: dexTvl > 0 ? dexTvl : lendVaultTvl > 0 ? lendVaultTvl : null,
      vol24h: totalVol > 0 ? totalVol : a?.volume7d != null && a.volume7d > 0 ? a.volume7d / 7 : null,
    };
  }, [pools, markets, vaults, byContract, target, contract, code, issuer, a?.volume24h, a?.volume7d, day.volumeUsd, tradesVol24h]);

  useEffect(() => {
    setWalletFilter(null);
    setSelectedWallet(null);
    setMobileTradeOpen(false);
  }, [id]);

  const onSelectWallet = useCallback((address: string) => setSelectedWallet(address), []);
  const onCloseDrawer = useCallback(() => setSelectedWallet(null), []);
  const filterToTrades = useCallback((address: string) => {
    setWalletFilter(address);
    setTradeJumpSeq((n) => n + 1);
  }, []);

  // Like Portfolio / Lend / Vaults: the page scrolls the left column and footer naturally,
  // while the right column (Buy/Sell + News) stays pinned at screen height.
  const rightCol = usePinnedColumn();

  return (
    <>
      <Box
        sx={{
          minHeight: "100vh",
          mt: "0.4rem",
          pb: { xs: "6rem", md: "2rem" },
          display: "grid",
          gap: "1rem",
          alignItems: "start",
          gridTemplateColumns: "1fr",
          [`@media ${TWO_COL}`]: { gridTemplateColumns: "minmax(0, 1fr) minmax(23rem, 26rem)" },
        }}
      >
        {/* Main column: scrolls naturally with the page (matching PortfolioColumns). */}
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem" }}>
          <TokenHead code={code} issuer={issuer} contract={contract} a={a} busy={busy} price={headPrice} ch24={ch24} marketCap={headMarketCap} liquidityUsd={liquidityUsd} vol24h={vol24h} />
          <ChartCard code={code} chartKey={chartKey} price={headPrice} spark={a?.spark} trades={trades} orderLines={orderLines} />
          <AssetLowerSection
            id={id}
            code={code}
            issuer={issuer}
            contract={contract}
            a={a}
            today={today}
            ch24={ch24}
            marketCap={headMarketCap}
            vol24h={vol24h}
            headPrice={headPrice}
            xlmUsd={xlmUsd}
            assets={assets}
            holders={holdersState.holders}
            holdersCount={holdersCount}
            totalSupply={holdersState.totalSupply}
            holdersLoading={holdersState.loading}
            traders={traders}
            tradersByAddress={tradersByAddress}
            holdersByAddress={holdersByAddress}
            directory={directory}
            trades={trades.trades}
            tradesLoading={trades.loading}
            tradesSupported={trades.supported}
            walletFilter={walletFilter}
            onWalletFilter={setWalletFilter}
            onSelectWallet={onSelectWallet}
            onFilterTrades={filterToTrades}
            tradeJumpSeq={tradeJumpSeq}
          />
          {!busy && !a && (
            <Typography variant="subtitle3" color="grey.200">
              {code} isn&apos;t in Seidar&apos;s market list, so market figures aren&apos;t shown; the chart, trades and your holding still are.
            </Typography>
          )}
        </Box>
        {/* Right column: buy / sell (desktop; mobile uses floating bottom bar + sheet) and news. */}
        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem", ...pinnedColumnAt(TWO_COL) }} {...rightCol}>
          <Box sx={{ display: { xs: "none", md: "block" } }}>
            <AssetTrade
              code={code}
              issuer={issuer}
              contract={contract}
              icon={a?.icon ?? null}
              side={tradeSide}
              onSideChange={setTradeSide}
              onOrderLinesChange={setOrderLines}
            />
          </Box>
          <NewsCard code={code} name={a?.name ?? null} />
        </Box>
      </Box>

      {/* Mobile floating bottom Search + Buy / Sell bar (matching Vault / Pool / Lending detail pages) */}
      <EarnDetailMobileBar
        primaryLabel="Buy"
        secondaryLabel="Sell"
        onPrimary={() => {
          setTradeSide("buy");
          setMobileTradeOpen(true);
        }}
        onSecondary={() => {
          setTradeSide("sell");
          setMobileTradeOpen(true);
        }}
        sheetOpen={mobileTradeOpen}
        onCloseSheet={() => setMobileTradeOpen(false)}
      >
        {mobileTradeOpen && (
          <AssetTrade
            code={code}
            issuer={issuer}
            contract={contract}
            icon={a?.icon ?? null}
            side={tradeSide}
            onSideChange={setTradeSide}
          />
        )}
      </EarnDetailMobileBar>

      <WalletSummaryDrawer
        address={selectedWallet}
        onClose={onCloseDrawer}
        code={code}
        issuer={issuer}
        contract={contract}
        chartKey={chartKey}
        asset={a}
        priceUsd={headPrice}
        ch24={ch24}
        xlmUsd={xlmUsd}
        holder={selectedWallet ? holdersByAddress.get(selectedWallet) ?? null : null}
        trader={selectedWallet ? tradersByAddress.get(selectedWallet) ?? null : null}
        allTrades={trades.trades}
        directoryLabel={selectedWallet ? directory[selectedWallet]?.label ?? holdersByAddress.get(selectedWallet)?.label ?? null : null}
        supplyDenom={holdersState.totalSupply ?? a?.supply ?? null}
        onFilterTrades={filterToTrades}
      />
    </>
  );
}
