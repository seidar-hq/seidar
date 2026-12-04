"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import AutorenewRoundedIcon from "@mui/icons-material/AutorenewRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import OnlinePredictionRoundedIcon from "@mui/icons-material/OnlinePredictionRounded";
import RedeemOutlinedIcon from "@mui/icons-material/RedeemOutlined";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { isStable } from "@/components/discover/discoverData";
import { riskColor } from "@/components/discover/risk";
import { blndApr, marketHref, useBlndPrice, useLendMarkets } from "@/components/earn/lendData";
import { poolHref, usePools, venueMeta } from "@/components/earn/poolData";
import { useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { assetHref, compactUsd, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { fmtPx, usePerpsAccounts } from "@/components/trade/perps/usePerps";
import { AUTOMATIONS_ENABLED } from "@/lib/features";
import { formatAmount, formatUsd } from "@/lib/format";
import { tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import { usePortfolio } from "@/portfolio/usePortfolio";
import { usePriceChanges } from "@/portfolio/useSeries";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";

const UP = "#01BA64";
const DOWN = "#FF2D55";
const AMBER = "#F5B83D";

type AccentTone = "green" | "red" | "amber" | "primary";

type InsightItem = {
  id: string;
  lead: string;
  accent: string;
  accentTone?: AccentTone;
  tail: string;
  note: string;
  alwaysShowNote?: boolean;
  href: string;
  icon: React.ReactNode;
};

function accentColor(tone: AccentTone = "green"): string {
  if (tone === "red") return DOWN;
  if (tone === "amber") return AMBER;
  if (tone === "primary") return "primary.main";
  return UP;
}

function fmtPctClean(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 10) return `${Math.round(abs)}`;
  if (abs >= 1) return abs.toFixed(1).replace(/\.0$/, "");
  return abs.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function InsightSection({
  title,
  badge,
  items,
  router,
  collapsible,
}: {
  title: string;
  badge?: React.ReactNode;
  items: InsightItem[];
  router: ReturnType<typeof useRouter>;
  collapsible?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;

  const limit = collapsible ? 3 : items.length;
  const shown = expanded ? items : items.slice(0, limit);
  const hasMore = collapsible && items.length > limit;

  return (
    <Box sx={{ mb: "1.125rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "0.375rem", mb: "0.3125rem" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: "grey.200", letterSpacing: "0.01em" }}>
          {title}
        </Typography>
        {badge}
      </Box>
      <Box sx={{ display: "grid", gap: "0.125rem" }}>
        {shown.map((item) => (
          <ButtonBase
            key={item.id}
            onClick={() => router.push(item.href)}
            sx={{
              display: "grid",
              gridTemplateColumns: "1.875rem minmax(0,1fr) 1.125rem",
              width: "100%",
              justifyContent: "stretch",
              alignItems: "center",
              gap: "0.75rem",
              px: "0.625rem",
              py: "0.625rem",
              borderRadius: "0.875rem",
              textAlign: "left",
              transition: "background-color 180ms ease",
              "&:hover, &:focus-visible": {
                backgroundColor: (t) => (t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.05)" : t.palette.surfaceBg.softInset),
              },
              "&:hover .insight-row-note, &:focus-visible .insight-row-note": {
                gridTemplateRows: "1fr",
                opacity: 1,
                transform: "translateY(0)",
                mt: "0.125rem",
              },
              "&:hover .insight-row-arrow, &:focus-visible .insight-row-arrow": {
                opacity: 1,
                transform: "translateX(0)",
              },
              "@media (hover: none)": {
                "& .insight-row-note": { gridTemplateRows: "1fr", opacity: 1, transform: "none", mt: "0.125rem" },
                "& .insight-row-arrow": { opacity: 0.7, transform: "none" },
              },
              "@media (prefers-reduced-motion: reduce)": {
                transition: "none",
                "& .insight-row-note, & .insight-row-arrow": { transition: "none", transform: "none" },
              },
            }}
          >
            <Box
              sx={{
                display: "grid",
                placeItems: "center",
                width: "1.875rem",
                height: "1.875rem",
                flexShrink: 0,
                color: "grey.200",
                "& > svg": { fontSize: "1.25rem" },
              }}
            >
              {item.icon}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 500, lineHeight: 1.38, color: "common.black" }}>
                {item.lead}
                <Box component="span" sx={{ color: accentColor(item.accentTone), fontWeight: 600 }}>
                  {item.accent}
                </Box>
                {item.tail}
              </Typography>
              {item.note &&
                (item.alwaysShowNote ? (
                  <Typography sx={{ fontSize: "0.75rem", lineHeight: 1.35, color: "grey.200", mt: "0.125rem" }} noWrap>
                    {item.note}
                  </Typography>
                ) : (
                  <Box
                    className="insight-row-note"
                    sx={{
                      display: "grid",
                      gridTemplateRows: "0fr",
                      opacity: 0,
                      transform: "translateY(-0.2rem)",
                      mt: 0,
                      transition:
                        "grid-template-rows 240ms cubic-bezier(.22,.9,.3,1), opacity 180ms ease, transform 220ms cubic-bezier(.22,.9,.3,1), margin-top 180ms ease",
                    }}
                  >
                    <Box sx={{ minHeight: 0, overflow: "hidden" }}>
                      <Typography sx={{ fontSize: "0.75rem", lineHeight: 1.35, color: "grey.200" }} noWrap>
                        {item.note}
                      </Typography>
                    </Box>
                  </Box>
                ))}
            </Box>
            <ChevronRightRoundedIcon
              className="insight-row-arrow"
              sx={{
                justifySelf: "end",
                fontSize: "1.125rem",
                color: "grey.200",
                opacity: 0.25,
                transform: "translateX(-0.2rem)",
                transition: "opacity 180ms ease, transform 220ms cubic-bezier(.22,.9,.3,1)",
              }}
            />
          </ButtonBase>
        ))}
      </Box>
      {hasMore && (
        <Box sx={{ display: "flex", justifyContent: "center", mt: "0.25rem" }}>
          <ButtonBase
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? `Show fewer ${title}` : `Show more ${title}`}
            sx={{
              px: "0.875rem",
              py: "0.25rem",
              borderRadius: "999rem",
              color: "grey.200",
              "&:hover": { color: "common.black", backgroundColor: "overlay.white05" },
            }}
          >
            {expanded ? <KeyboardArrowUpRoundedIcon sx={{ fontSize: "1.125rem" }} /> : <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem" }} />}
          </ButtonBase>
        </Box>
      )}
    </Box>
  );
}

type YieldOpp = {
  kind: "single" | "lp";
  code: string;
  issuer: string | null;
  tokens: string[];
  apy: number;
  tvlUsd: number;
  protocol: string;
  href: string;
  score: number;
};

export default function InsightsTab() {
  const router = useRouter();
  const { activeWallet, openConnectModal } = useWallet();
  const address = activeWallet?.address ?? null;

  // Scan every tracked/connected portfolio wallet for idle balances, claimable rewards, positions and risk.
  const portfolio = usePortfolio();
  const hasAccount = portfolio.addresses.length > 0 || !!activeWallet;
  const perpsAddress = address ?? portfolio.addresses[0] ?? null;
  const balances = useBalances(portfolio.addresses);
  const { changes } = usePriceChanges(portfolio.exposures, "1d");
  const { assets: marketAssets } = useMarketAssets();
  const { ids: watchlistIds } = useTokenWatchlist();
  const { markets, loading: lendLoading } = useLendMarkets();
  const blndPrice = useBlndPrice();
  const { rows: vaultRows, loading: vaultsLoading } = useVaultList();
  const { pools, loading: poolsLoading } = usePools();
  const { byAddress: perpsByAddress } = usePerpsAccounts(perpsAddress ? [perpsAddress] : []);
  const perpsAcct = perpsAddress ? (perpsByAddress[`zenex:acct:${perpsAddress}`] ?? null) : null;

  // Stable session seeds so random fallback selection among top live opportunities does not flicker across polls.
  const [fallbackSeeds] = useState(() => [Math.random(), Math.random()]);

  const marketByCode = useMemo(() => {
    const m = new Map<string, MarketAsset>();
    for (const a of marketAssets) {
      const k = a.code.toUpperCase();
      if (!m.has(k) || (a.marketCap ?? 0) > (m.get(k)?.marketCap ?? 0)) m.set(k, a);
    }
    return m;
  }, [marketAssets]);

  const anyBalanceLoading = portfolio.addresses.some((a) => balances.byAddress[a]?.loading);
  const balanceError =
    portfolio.addresses.length > 0 &&
    portfolio.addresses.every((a) => {
      const b = balances.byAddress[a];
      return !!b?.error && !b.loading;
    });
  const busy = hasAccount && (portfolio.assetsLoading || portfolio.positionsLoading || anyBalanceLoading || balances.refreshing);

  // 1. Claimable rewards (Blend BLND + Aquarius LP rewards + Zenex claimable USDC + future native rewards slot).
  const claimItems = useMemo<InsightItem[]>(() => {
    if (!hasAccount) return [];
    const perpsCredit = perpsAcct?.ok ? Math.max(0, perpsAcct.claimableCredit ?? 0) : 0;
    const protocolRewardsUsd = Math.max(0, portfolio.totals.rewardsUsd);
    const nativeRewardsUsd = 0; // Reserved hook for future native Seidar rewards when enabled.
    const totalClaimUsd = protocolRewardsUsd + perpsCredit + nativeRewardsUsd;
    const blndAmt = portfolio.totals.claimableBlnd;

    if (totalClaimUsd < 0.01 && blndAmt < 0.01) return [];

    const sources: string[] = [];
    if (blndAmt > 0 || (protocolRewardsUsd > 0 && !portfolio.supplied.some((s) => s.kind === "lp"))) sources.push("Blend");
    if (portfolio.supplied.some((s) => s.kind === "lp") && protocolRewardsUsd > 0) sources.push("Aquarius");
    if (perpsCredit >= 0.01) sources.push("Zenex");
    if (nativeRewardsUsd >= 0.01) sources.push("Seidar");

    const accent =
      totalClaimUsd >= 0.01 ? formatUsd(totalClaimUsd) : `${formatAmount(blndAmt, 2)} BLND`;
    const onlyZenex = perpsCredit >= 0.01 && protocolRewardsUsd < 0.01 && blndAmt < 0.01 && nativeRewardsUsd < 0.01;

    return [
      {
        id: "claim-rewards",
        lead: "Claim ",
        accent,
        accentTone: "green",
        tail: " in rewards",
        note: sources.length ? `Rewards · ${sources.join(", ")}` : "Rewards",
        alwaysShowNote: true,
        href: onlyZenex ? "/trade/perps" : "/earn",
        icon: <RedeemOutlinedIcon />,
      },
    ];
  }, [hasAccount, perpsAcct, portfolio.totals.rewardsUsd, portfolio.totals.claimableBlnd, portfolio.supplied]);

  // 2. Earn opportunities (live Lend markets including BLND emissions + Vaults + DEX pools) & per-idle-token matching.
  const yieldOpps = useMemo<YieldOpp[]>(() => {
    const canonCode = (c: string) => {
      const up = c.trim().toUpperCase();
      return up === "NATIVE" ? "XLM" : up;
    };
    const out: YieldOpp[] = [];
    for (const m of markets) {
      if (m.status != null && m.status >= 4) continue;
      if (m.suppliedUsd < 1_000) continue;
      const baseApy = Math.max(0, m.supplyApy ?? 0);
      const emissionApy = m.protocol === "blend" ? (blndApr(m, "supply", blndPrice) ?? 0) : 0;
      const totalApy = baseApy + emissionApy;
      if (totalApy <= 0 || totalApy > 250) continue;
      const code = canonCode(m.code);
      out.push({
        kind: "single",
        code,
        issuer: m.issuer ?? marketByCode.get(code)?.issuer ?? null,
        tokens: [code],
        apy: totalApy,
        tvlUsd: m.suppliedUsd,
        protocol: m.protocol === "blend" ? `Blend · ${m.poolName}` : `XOXNO · ${m.poolName}`,
        href: marketHref(m),
        score: Math.log10(Math.max(m.suppliedUsd, 1_000)) * 2 + Math.min(totalApy, 30) / 5,
      });
    }
    for (const v of vaultRows) {
      if (v.paused || v.apyPct == null || v.apyPct <= 0 || v.apyPct > 250 || v.tvlUsd < 1_000) continue;
      const code = canonCode(v.assetCode);
      out.push({
        kind: "single",
        code,
        issuer: marketByCode.get(code)?.issuer ?? null,
        tokens: [code],
        apy: v.apyPct,
        tvlUsd: v.tvlUsd,
        protocol: `${vaultProtocol(v.protocol).name} · ${v.name}`,
        href: vaultHref(v.address),
        score: Math.log10(Math.max(v.tvlUsd, 1_000)) * 2 + Math.min(v.apyPct, 30) / 5,
      });
    }
    for (const p of pools) {
      if (p.apyPct == null || p.apyPct <= 0 || p.apyPct > 250 || (p.tvlUsd ?? 0) < 10_000) continue;
      const tvl = p.tvlUsd ?? 0;
      out.push({
        kind: "lp",
        code: p.pair,
        issuer: null,
        tokens: p.legs.map((l) => canonCode(l.code)),
        apy: p.apyPct,
        tvlUsd: tvl,
        protocol: `${venueMeta(p.protocol).name} · ${p.pair} LP`,
        href: poolHref(p),
        score: Math.log10(Math.max(tvl, 10_000)) * 1.5 + Math.min(p.apyPct, 35) / 6,
      });
    }
    return out;
  }, [markets, vaultRows, pools, marketByCode, blndPrice]);

  const earnItems = useMemo<InsightItem[]>(() => {
    const canonCode = (c: string) => {
      const up = c.trim().toUpperCase();
      return up === "NATIVE" ? "XLM" : up;
    };

    // portfolio.assets already reflects wallet-only (idle) balances, NOT deployed lending/LP collateral.
    // Subtracting exposure.positions here previously wiped out idle XLM whenever a wallet also had open positions.
    const idleAssets = portfolio.assets
      .filter((token) => {
        const codeUp = canonCode(token.code);
        return token.listed || codeUp === "XLM" || marketByCode.has(codeUp);
      })
      .map((token) => {
        const codeUp = canonCode(token.code);
        const spendable = token.spendable ?? (codeUp === "XLM" && !token.issuer ? Math.max(0, token.amount - 1) : token.amount);
        const px = token.price ?? marketByCode.get(codeUp)?.price ?? null;
        const idleUsd = px != null ? spendable * px : 0;
        return { token, codeUp, idleAmount: spendable, px, idleUsd };
      })
      .filter((row) => row.idleAmount > 0 && (row.px == null || row.idleUsd >= 0.05))
      .sort((a, b) => b.idleUsd - a.idleUsd || b.idleAmount - a.idleAmount);

    const matched: InsightItem[] = [];
    for (const { token, codeUp, idleAmount, px, idleUsd } of idleAssets) {
      const single = yieldOpps
        .filter((o) => o.kind === "single" && o.code === codeUp)
        .sort((a, b) => b.apy - a.apy || b.tvlUsd - a.tvlUsd)[0];
      const lpFallback = !single
        ? yieldOpps
            .filter((o) => o.kind === "lp" && o.tokens.includes(codeUp))
            .sort((a, b) => b.tvlUsd - a.tvlUsd || b.apy - a.apy)[0]
        : null;
      const best = single ?? lpFallback;
      if (!best) continue;
      const amountLabel = px != null && idleUsd >= 1 ? `${compactUsd(idleUsd)} ` : `${formatAmount(idleAmount, 2)} `;
      matched.push({
        id: `earn-idle:${codeUp}:${token.issuer ?? ""}:${best.href}`,
        lead: "",
        accent: `${best.apy.toFixed(2)}% APY`,
        accentTone: "green",
        tail: ` on ${amountLabel}idle ${codeUp}`,
        note: `${best.protocol} · ${compactUsd(best.tvlUsd)} TVL`,
        href: best.href,
        icon: <TokenLogo code={codeUp} issuer={token.issuer} size="1.75rem" />,
      });
    }

    if (matched.length > 0) return matched;

    // Wait until wallet assets and primary market loaders finish before falling back to generic picks,
    // so held tokens like XLM don't temporarily flicker into random USDT/USDC recommendations.
    if ((hasAccount && busy) || lendLoading || vaultsLoading || (poolsLoading && !yieldOpps.length)) return [];

    // Holding no eligible idle tokens (or disconnected): recommend 2 top live places across Stellar earn markets.
    const credibleSingle = yieldOpps.filter((o) => o.kind === "single" && o.tvlUsd >= 25_000).sort((a, b) => b.score - a.score);
    const anySingle = yieldOpps.filter((o) => o.kind === "single").sort((a, b) => b.score - a.score);
    const anyLp = yieldOpps.filter((o) => o.kind === "lp").sort((a, b) => b.score - a.score);
    const ordered = [...credibleSingle, ...anySingle, ...anyLp];

    const distinctByCode: YieldOpp[] = [];
    const seenCodes = new Set<string>();
    for (const o of ordered) {
      if (seenCodes.has(o.code)) continue;
      seenCodes.add(o.code);
      distinctByCode.push(o);
      if (distinctByCode.length >= 6) break;
    }

    if (!distinctByCode.length) return [];
    const picks: YieldOpp[] = [];
    const poolCopy = [...distinctByCode];
    for (let i = 0; i < 2 && poolCopy.length > 0; i++) {
      const idx = Math.floor(fallbackSeeds[i] * poolCopy.length) % poolCopy.length;
      picks.push(poolCopy.splice(idx, 1)[0]);
    }

    return picks.map((o) => ({
      id: `earn-pick:${o.code}:${o.href}`,
      lead: "",
      accent: `${o.apy.toFixed(2)}% APY`,
      accentTone: "green",
      tail: ` on ${o.code}`,
      note: `${o.protocol} · ${compactUsd(o.tvlUsd)} TVL`,
      href: o.href,
      icon: <TokenLogo code={o.code} issuer={o.issuer} size="1.75rem" />,
    }));
  }, [hasAccount, busy, lendLoading, vaultsLoading, poolsLoading, portfolio.assets, marketByCode, yieldOpps, fallbackSeeds]);

  // 3. Your Positions (shows if user has DeFi/perps positions or priced holdings).
  const positionItems = useMemo<InsightItem[]>(() => {
    if (!hasAccount) return [];
    const out: InsightItem[] = [];

    // Open Zenex perps positions first.
    for (const p of perpsAcct?.ok ? perpsAcct.positions : []) {
      const up = p.netPnl >= 0;
      const pct = fmtPctClean(p.netPnlPct);
      out.push({
        id: `pos-perp:${p.side}`,
        lead: `XLM ${p.side === "long" ? "Long" : "Short"} (${p.leverage.toFixed(1)}x) is `,
        accent: `${up ? "up" : "down"} ${pct}%`,
        accentTone: up ? "green" : "red",
        tail: "",
        note: `${formatUsd(p.netPnl)} net PnL · Mark $${fmtPx(p.markPrice)}`,
        href: "/trade/perps",
        icon: <TokenLogo code="XLM" size="1.75rem" />,
      });
    }

    // Daily token performance movers across wallet + deployed positions.
    const movers = portfolio.exposures
      .map((e) => {
        const usd = Math.max(0, (e.assets + e.positions) * e.price);
        const mkt = marketByCode.get(e.code.toUpperCase());
        const change = changes[e.key] ?? mkt?.change24h ?? null;
        return { e, usd, change, mkt };
      })
      .filter((x): x is typeof x & { change: number } => x.change != null && x.usd >= 1 && Math.abs(x.change) >= 0.4);

    const bestPositive = [...movers].filter((m) => m.change > 0).sort((a, b) => b.change - a.change)[0] ?? null;
    const orderedMovers = [
      ...(bestPositive ? [bestPositive] : []),
      ...[...movers]
        .filter((m) => !bestPositive || m.e.key !== bestPositive.e.key)
        .sort((a, b) => Math.abs(b.change) * Math.log10(10 + b.usd) - Math.abs(a.change) * Math.log10(10 + a.usd)),
    ];

    for (const m of orderedMovers) {
      const up = m.change >= 0;
      const pct = fmtPctClean(m.change);
      const isBest = bestPositive?.e.key === m.e.key && orderedMovers.length > 1;
      const href = m.mkt ? assetHref(m.mkt) : assetHref({ code: m.e.code, issuer: m.e.issuer });
      out.push({
        id: `pos-move:${m.e.key}`,
        lead: isBest ? `${m.e.code} is your best today, ` : `${m.e.code} is `,
        accent: `${up ? "up" : "down"} ${pct}%`,
        accentTone: up ? "green" : "red",
        tail: isBest ? "" : " today",
        note: `${compactUsd(m.usd)} value · 24h change`,
        href,
        icon: <TokenLogo code={m.e.code} issuer={m.e.issuer} size="1.75rem" />,
      });
    }

    // Active deployed positions (when user has lending/vault/LP positions without large 24h price swings).
    const deployed = [
      ...portfolio.supplied.map((s) => ({
        key: `${s.protocol}:${s.pool}:${s.code}`,
        code: s.code.split("/")[0] || s.code,
        issuer: s.issuer,
        label: s.label,
        usd: s.usd,
        sub: s.kind === "lp" ? s.code : s.pool ? `${s.code} · Blend/XOXNO` : s.label,
        href: s.kind === "lp" ? "/earn/pools" : "/earn/lending&borrow",
      })),
      ...portfolio.vaults.map((v) => ({
        key: `${v.protocol}:${v.vault}`,
        code: v.underlying[0]?.code ?? "USDC",
        issuer: v.underlying[0]?.issuer ?? null,
        label: v.name,
        usd: v.usd,
        sub: vaultProtocol(v.protocol).name,
        href: vaultHref(v.vault),
      })),
    ]
      .filter((d) => d.usd >= 1)
      .sort((a, b) => b.usd - a.usd);

    for (const d of deployed) {
      if (out.length >= 6) break;
      out.push({
        id: `pos-defi:${d.key}`,
        lead: `${d.code} deployed in `,
        accent: d.label,
        accentTone: "green",
        tail: ` · ${compactUsd(d.usd)}`,
        note: d.sub,
        href: d.href,
        icon: <TokenLogo code={d.code} issuer={d.issuer} size="1.75rem" />,
      });
    }

    return out;
  }, [hasAccount, perpsAcct, portfolio.exposures, portfolio.supplied, portfolio.vaults, changes, marketByCode]);

  // 4. Portfolio Risk summary (live leverage, liquidation proximity, concentration, stablecoin share).
  const risk = useMemo(() => {
    if (!hasAccount) return null;
    const perps = perpsAcct?.ok ? perpsAcct.positions : [];
    const totalUsd = portfolio.totals.totalUsd;
    if (totalUsd < 1 && portfolio.totals.borrowedUsd < 1 && perps.length === 0) return null;

    const gross = portfolio.exposures
      .map((e) => ({ e, usd: Math.max(0, (e.assets + e.positions) * e.price) }))
      .filter((x) => x.usd > 0)
      .sort((a, b) => b.usd - a.usd);
    const grossTotal = gross.reduce((s, x) => s + x.usd, 0);
    const top = gross[0] ?? null;
    const topPct = top && grossTotal > 0 ? Math.round((top.usd / grossTotal) * 100) : 0;
    const stableUsd = gross.filter((x) => isStable(x.e.code, x.e.price)).reduce((s, x) => s + x.usd, 0);
    const stablePct = grossTotal > 0 ? Math.round((stableUsd / grossTotal) * 100) : 0;
    const hhi = grossTotal > 0 ? gross.reduce((s, x) => s + (x.usd / grossTotal) ** 2, 0) : 0;
    const unpricedCount = portfolio.assets.filter((a) => a.listed && a.amount > 0 && a.price == null).length;

    const hf = portfolio.healthFactor;
    const borrowShare = portfolio.totals.utilisedUsd > 0 ? portfolio.totals.borrowedUsd / portfolio.totals.utilisedUsd : 0;
    const levScore =
      portfolio.totals.borrowedUsd > 1 || perps.length > 0
        ? Math.max(
            hf == null ? 35 : hf >= 3 ? 15 : hf >= 2 ? 30 : hf >= 1.5 ? 55 : hf >= 1.25 ? 78 : 95,
            borrowShare * 100,
            perps.length > 0 ? Math.min(90, Math.max(...perps.map((p) => p.leverage * 8))) : 0,
          )
        : 0;
    const concScore = grossTotal > 0 ? Math.max(0, Math.min(100, ((hhi - 0.15) / 0.85) * 100)) : 0;
    const stabScore = Math.max(0, Math.min(100, 100 - stablePct));
    const qualScore = Math.min(100, unpricedCount * 12);
    const score = Math.round(levScore * 0.35 + concScore * 0.3 + stabScore * 0.25 + qualScore * 0.1);
    const level: "low" | "medium" | "high" | "very high" =
      score < 30 ? "low" : score < 55 ? "medium" : score < 75 ? "high" : "very high";
    const levelLabel = level === "low" ? "Low" : level === "medium" ? "Moderate" : level === "high" ? "High" : "Very high";

    const rows: InsightItem[] = [];
    if (portfolio.totals.borrowedUsd > 1 || hf != null) {
      const hfLow = hf != null && hf < 1.3;
      const hfMid = hf != null && hf >= 1.3 && hf < 1.8;
      rows.push({
        id: "risk-hf",
        lead: "Blend health factor ",
        accent: hf != null ? hf.toFixed(2) : "active debt",
        accentTone: hfLow ? "red" : hfMid ? "amber" : "green",
        tail: hfLow ? " · near liquidation" : hfMid ? " · monitor closely" : " · healthy cushion",
        note: `${formatUsd(portfolio.totals.borrowedUsd)} borrowed (${Math.round(borrowShare * 100)}% of collateral)`,
        alwaysShowNote: true,
        href: "/earn/lending&borrow",
        icon: hfLow || hfMid ? <WarningAmberRoundedIcon sx={{ color: hfLow ? DOWN : AMBER }} /> : <ShieldOutlinedIcon sx={{ color: UP }} />,
      });
    }

    for (const p of perps.slice(0, 1)) {
      const dist = p.markPrice > 0 ? (Math.abs(p.markPrice - p.liquidationPrice) / p.markPrice) * 100 : 100;
      const tight = dist < 12;
      const mid = dist >= 12 && dist < 25;
      rows.push({
        id: `risk-perp:${p.side}`,
        lead: `${p.leverage.toFixed(1)}x XLM ${p.side} is `,
        accent: `${dist.toFixed(1)}% from liq`,
        accentTone: tight ? "red" : mid ? "amber" : "green",
        tail: "",
        note: `Mark $${fmtPx(p.markPrice)} · Liq $${fmtPx(p.liquidationPrice)}`,
        alwaysShowNote: true,
        href: "/trade/perps",
        icon: tight || mid ? <WarningAmberRoundedIcon sx={{ color: tight ? DOWN : AMBER }} /> : <ShieldOutlinedIcon sx={{ color: UP }} />,
      });
    }

    if (rows.length < 2 && top && grossTotal > 0) {
      const concentrated = topPct >= 70 && !isStable(top.e.code, top.e.price);
      rows.push({
        id: "risk-conc",
        lead: concentrated ? `High concentration: ` : `Top allocation: `,
        accent: `${topPct}% in ${top.e.code}`,
        accentTone: concentrated ? "amber" : "primary",
        tail: "",
        note: `${stablePct}% in stablecoins across ${gross.length} priced asset${gross.length === 1 ? "" : "s"}`,
        alwaysShowNote: true,
        href: "/trade/dex",
        icon: concentrated ? <WarningAmberRoundedIcon sx={{ color: AMBER }} /> : <ShieldOutlinedIcon sx={{ color: "grey.200" }} />,
      });
    }

    return { score, level, levelLabel, rows };
  }, [hasAccount, perpsAcct, portfolio.totals, portfolio.exposures, portfolio.assets, portfolio.healthFactor]);

  // 5. You May Be Interested In (real Seidar features only).
  const interestedItems = useMemo<InsightItem[]>(
    () => [
      ...(AUTOMATIONS_ENABLED
        ? [
            {
              id: "int-dca",
              lead: "",
              accent: "DCA",
              accentTone: "green" as AccentTone,
              tail: " into XLM every week",
              note: "Recurring · Automations",
              href: "/automations",
              icon: <AutorenewRoundedIcon />,
            },
          ]
        : []),
      {
        id: "int-perps",
        lead: "Trade the move with ",
        accent: "Perps",
        accentTone: "green",
        tail: "",
        note: "Zenex · Leverage perpetuals on Stellar",
        href: "/trade/perps",
        icon: <ShowChartRoundedIcon />,
      },
      {
        id: "int-predict",
        lead: "Trade live ",
        accent: "Prediction Markets",
        accentTone: "green",
        tail: "",
        note: "Polymarket · Sports, Crypto & Politics",
        href: "/trade/predict",
        icon: <OnlinePredictionRoundedIcon />,
      },
      {
        id: "int-earn",
        lead: "",
        accent: "Earn yield",
        accentTone: "green",
        tail: " across lending & vaults",
        note: "Blend · XOXNO · DeFindex · Sentora",
        href: "/earn",
        icon: <AccountBalanceOutlinedIcon />,
      },
      {
        id: "int-swap",
        lead: "",
        accent: "Swap",
        accentTone: "green",
        tail: " across Stellar DEXs",
        note: "Soroswap · Aquarius · Phoenix · SDEX",
        href: "/trade/dex",
        icon: <SwapHorizRoundedIcon />,
      },
    ],
    [],
  );

  // 6. Watchlist movers below "You May Be Interested In".
  const watchlistItems = useMemo<InsightItem[]>(() => {
    const out: InsightItem[] = [];
    for (const id of watchlistIds.slice(0, 12)) {
      const mkt =
        marketAssets.find(
          (a) => tokenWatchId(a) === id || a.id === id || (id === "XLM" && a.code === "XLM" && !a.issuer),
        ) ?? null;
      const [rawCode, rawSecond] = id.split(":");
      const isContract = rawSecond && /^C[A-Z2-7]{55}$/.test(rawSecond);
      const isSorobanOnly = /^C[A-Z2-7]{55}$/.test(id) && !rawSecond;
      const code = mkt?.code ?? (isSorobanOnly ? "TOKEN" : rawCode || id);
      const issuer = mkt?.issuer ?? (!isContract && !isSorobanOnly ? rawSecond || null : null);
      const contract = mkt?.contract ?? (isContract ? rawSecond : isSorobanOnly ? id : null);
      const fallbackByCode = mkt ?? marketByCode.get(code.toUpperCase()) ?? null;
      const changeKey = id === "XLM" ? "native" : id;
      const change = fallbackByCode?.change24h ?? changes[changeKey] ?? null;
      const px = fallbackByCode?.price ?? null;
      const href = fallbackByCode ? assetHref(fallbackByCode) : assetHref({ code, issuer, contract });
      const icon = <TokenLogo code={code} issuer={issuer} contract={contract} src={fallbackByCode?.icon} size="1.75rem" />;

      if (change != null && Math.abs(change) >= 0.05) {
        const up = change >= 0;
        out.push({
          id: `watch:${id}`,
          lead: `${code} is `,
          accent: `${up ? "up" : "down"} ${fmtPctClean(change)}%`,
          accentTone: up ? "green" : "red",
          tail: " today",
          note: px != null ? `${priceText(px)} · 24h change` : "24h change",
          href,
          icon,
        });
      } else if (change != null) {
        out.push({
          id: `watch:${id}`,
          lead: `${code} is `,
          accent: "steady",
          accentTone: "primary",
          tail: " today",
          note: px != null ? `${priceText(px)} · 24h change` : "24h change",
          href,
          icon,
        });
      } else {
        out.push({
          id: `watch:${id}`,
          lead: code,
          accent: px != null ? ` · ${priceText(px)}` : "",
          accentTone: "primary",
          tail: "",
          note: fallbackByCode?.name ?? "Watchlist",
          href,
          icon,
        });
      }
    }
    return out;
  }, [watchlistIds, marketAssets, marketByCode, changes]);

  return (
    <Box sx={{ height: "34.25rem", display: "flex", flexDirection: "column", position: "relative", isolation: "isolate", overflow: "hidden" }}>
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          overflow: "hidden",
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        {/* Localized green bloom = blurred, saturated copy of the coin (Deposit $50 position) */}
        <Box
          component="img"
          src="/assets/insights-coin.svg"
          alt=""
          sx={{
            position: "absolute",
            top: "5.5rem",
            right: "-3.25rem",
            width: "13.5rem",
            height: "13.5rem",
            opacity: (t) => (t.palette.mode === "dark" ? 0.34 : 0.2),
            filter: "blur(4rem) saturate(1.5)",
            transform: "translateZ(0)",
            pointerEvents: "none",
            userSelect: "none",
          }}
        />
        {/* Right-side glossy coin anchored at the Deposit $50 vertical position */}
        <Box
          sx={{
            position: "absolute",
            top: "9.25rem",
            right: "0.75rem",
            width: "4.75rem",
            height: "4.75rem",
            opacity: (t) => (t.palette.mode === "dark" ? 0.92 : 0.85),
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          <Box
            component="img"
            src="/assets/insights-coin.svg"
            alt=""
            sx={{
              display: "block",
              width: "100%",
              height: "100%",
              filter: "drop-shadow(0 0.25rem 0.625rem rgba(0, 0, 0, 0.38))",
              "@keyframes insightsCoinPop": {
                "0%": { opacity: 0, transform: "scale(0.9) rotate(-6deg)" },
                "100%": { opacity: 1, transform: "scale(1) rotate(0deg)" },
              },
              animation: "insightsCoinPop 480ms cubic-bezier(.22,.9,.3,1) both",
              "@media (prefers-reduced-motion: reduce)": { animation: "none" },
            }}
          />
        </Box>
      </Box>

      <Box sx={{ position: "relative", zIndex: 1, display: "flex", alignItems: "center", gap: "0.5rem", px: "1.125rem", pt: "1rem", pb: "0.625rem", flexShrink: 0 }}>
        <AutoAwesomeRoundedIcon sx={{ color: "common.black", fontSize: "1.125rem" }} />
        <Typography sx={{ fontSize: "1.0625rem", lineHeight: 1.4, fontWeight: 700, color: "common.black", flex: 1 }}>
          Insights
        </Typography>
        {activeWallet && (
          <Typography sx={{ maxWidth: "9rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "0.75rem", color: "grey.200" }}>
            {activeWallet.name}
          </Typography>
        )}
      </Box>

      <Box sx={{ position: "relative", zIndex: 1, flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain", px: "0.625rem", pb: "1rem", scrollbarWidth: "thin" }}>
        {!activeWallet && (
          <Box sx={{ px: "0.375rem", mb: "1rem" }}>
            <Button variant="solid" fullWidth onClick={() => void openConnectModal()} sx={{ borderRadius: "999rem", height: "2.625rem" }}>
              Connect wallet for personalized insights
            </Button>
          </Box>
        )}

        {busy && (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", px: "0.625rem", py: "0.5rem", mb: "0.5rem" }}>
            <CircularProgress size={14} sx={{ color: "green.main" }} />
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Reading wallet balances &amp; positions…</Typography>
          </Box>
        )}

        {balanceError && (
          <Typography sx={{ px: "0.625rem", pb: "0.625rem", fontSize: "0.75rem", color: "grey.200" }}>
            Wallet balance service unreachable right now — showing live market recommendations.
          </Typography>
        )}

        {!busy && <InsightSection title="Claim" items={claimItems} router={router} />}

        <InsightSection title="Earn" items={earnItems} router={router} collapsible />

        {!busy && <InsightSection title="Your Positions" items={positionItems} router={router} collapsible />}

        {!busy && risk && (
          <InsightSection
            title="Portfolio Risk"
            badge={
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3125rem",
                  px: "0.4375rem",
                  py: "0.1rem",
                  borderRadius: "999rem",
                  backgroundColor: alpha(riskColor(risk.level), 0.12),
                  color: riskColor(risk.level),
                  fontSize: "0.6875rem",
                  fontWeight: 600,
                }}
              >
                <Box component="span" sx={{ width: "0.375rem", height: "0.375rem", borderRadius: "50%", backgroundColor: riskColor(risk.level) }} />
                {risk.levelLabel} · {risk.score}/100
              </Box>
            }
            items={risk.rows}
            router={router}
          />
        )}

        {(lendLoading || vaultsLoading || (poolsLoading && !yieldOpps.length)) && !earnItems.length && (
          <Typography sx={{ px: "0.625rem", pb: "0.5rem", fontSize: "0.75rem", color: "grey.200" }}>
            Checking live Stellar yield markets…
          </Typography>
        )}

        <InsightSection title="You May Be Interested In" items={interestedItems} router={router} />

        <InsightSection title="Watchlist" items={watchlistItems} router={router} collapsible />
      </Box>
    </Box>
  );
}
