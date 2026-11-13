"use client";

// The token page: three columns, after the market terminals traders know.
//   left:   the token (watchlist star), about + links, buys / sells / volume / traders by window,
//           details, today's range;
//   centre: price and change, the chart (1H to 1Y), buy pressure, then Swaps / Earn / Your holding /
//           Thesis;
//   right:  Buy / Sell (its own design, unchanged) and news about the token.
// Market figures come from Seidar's market list, price history from the Seidar price feed, and
// trades from Horizon (Stellar DEX + classic pools).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import LanguageRoundedIcon from "@mui/icons-material/LanguageRounded";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import { WalletAvatar } from "@/components/discover/parts";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo, { PairLogos } from "@/components/common/TokenLogo";
import type { TokenRef } from "@/lib/tokens";
import { LEND_PROTOCOLS, marketHref, useLendMarkets } from "@/components/earn/lendData";
import { poolHref, usePools, venueMeta } from "@/components/earn/poolData";
import { useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { categoryLabel, compactNum, compactUsd, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import { useShared } from "@/lib/useShared";
import { usePortfolio, useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";
import { pinnedColumnAt, usePinnedColumn } from "@/components/earn/EarnUI";
import AssetTrade from "./AssetTrade";
import PriceChart from "./PriceChart";
import { useTrades, useWindows, windowStats } from "./useTrades";

type Chart = { ok?: boolean; points?: { t: number; px: number }[]; change?: number | null };

/** ?asset=CODE:ISSUER (classic), CODE:CONTRACT (Soroban-only token) or XLM. */
function useAssetParam() {
  const raw = useSearchParams().get("asset") ?? "XLM";
  const [code, second] = raw.split(":");
  const isXlm = !second && code.toUpperCase() === "XLM";
  const contract = second && /^C[A-Z2-7]{55}$/.test(second) ? second : null;
  const issuer = contract ? null : second || null;
  return {
    code: isXlm ? "XLM" : code,
    issuer,
    contract,
    id: isXlm ? "XLM" : `${code}:${second ?? ""}`,
    /** /prices/chart key (none for Soroban-only tokens). */
    chartKey: isXlm ? "native" : contract ? null : raw,
  };
}

/** USD price history from the API (1h, 1d, 7d, 30d, 1y; same cache keys as the portfolio charts). */
function useChart(chartKey: string | null, range: string) {
  const key = chartKey ? `chart:${range}:${chartKey}` : null;
  const { value, loading } = useShared<Chart | null>(
    key,
    () => apiJson<Chart>(`/api/prices/chart?asset=${encodeURIComponent(chartKey ?? "")}&range=${range}`),
    range === "1h" ? 60_000 : 300_000,
  );
  return { points: value?.ok ? (value.points ?? []) : [], change: value?.ok ? (value.change ?? null) : null, loading: loading && !value };
}

/** A titled section inside the page's tab card. */
const SideCard = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem", p: "0.75rem" }}>
    <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black" }}>{title}</Typography>
    {children}
  </Box>
);

const Line = ({ label, value, sub, busy }: { label: string; value: string; sub?: string; busy?: boolean }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", py: "0.375rem", gap: "1rem" }}>
    <Typography variant="subtitle3" color="grey.200">
      {label}
    </Typography>
    <Box sx={{ textAlign: "right", flexShrink: 0, whiteSpace: "nowrap" }}>
      <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 500, lineHeight: 1.4 }} component="div">
        <Shimmer on={!!busy} width="5rem">
          {value}
        </Shimmer>
      </Typography>
      {sub && (
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
          <Shimmer on={!!busy} width="3rem">
            {sub}
          </Shimmer>
        </Typography>
      )}
    </Box>
  </Box>
);

/** The connected portfolio's exposure to this asset: wallet, supplied, borrowed. */
function YourHolding({ code, issuer, contract }: { code: string; issuer: string | null; contract: string | null }) {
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
}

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
function EarnWith({ code, issuer, contract }: { code: string; issuer: string | null; contract: string | null }) {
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
              gap: "0.75rem",
              p: "0.625rem 0.75rem",
              borderRadius: "0.75rem",
              backgroundColor: "overlay.white04",
              textAlign: "left",
              "&:hover": { backgroundColor: "overlay.white08" },
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
              {o.legs.length > 1 ? <PairLogos legs={o.legs} size="2rem" /> : <TokenLogo code={o.legs[0].code} issuer={o.legs[0].issuer} contract={o.legs[0].contract} size="2rem" />}
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 500 }} noWrap>
                  {o.title}
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.125rem" }}>
                  {o.protocol.logo && (
                    <Box component="img" src={o.protocol.logo} alt="" sx={{ width: "0.9375rem", height: "0.9375rem", borderRadius: "50%", objectFit: "cover" }} />
                  )}
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
                    {o.protocol.name} · {o.kind} · {o.sub}
                  </Typography>
                </Box>
              </Box>
            </Box>
            <Typography sx={{ fontSize: "0.9375rem", color: "green.main", flexShrink: 0 }}>{o.apy == null ? "—" : `${o.apy.toFixed(2)}% APY`}</Typography>
          </ButtonBase>
        ))
      )}
    </SideCard>
  );
}

// ---------------------------------------------------------------- layout pieces

const Card = ({ children, sx }: { children: React.ReactNode; sx?: object }) => (
  <Box sx={{ borderRadius: "1.25rem", backgroundColor: "surfaceBg.section", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, p: "1.125rem", ...sx }}>{children}</Box>
);

const UP = "#01BA64";
const DOWN = "#F04438";
const signColor = (v: number | null | undefined) => (v == null || Math.abs(v) < 0.005 ? "grey.200" : v > 0 ? UP : DOWN);
const arrowPct = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(2)}%`);

/** "$354.10" with the cents in a lighter tone, as on a ticker. */
function BigPrice({ value, busy }: { value: number | null | undefined; busy: boolean }) {
  const s = priceText(value ?? null);
  const i = s.indexOf(".");
  return (
    <Typography component="div" sx={{ fontSize: { xs: "2rem", sm: "2.375rem" }, fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.02em", color: "common.black" }}>
      <Shimmer on={busy} width="9rem" height="2.5rem">
        {i > 0 ? (
          <>
            {s.slice(0, i)}
            <Box component="span" sx={{ color: "grey.200" }}>
              {s.slice(i)}
            </Box>
          </>
        ) : (
          s
        )}
      </Shimmer>
    </Typography>
  );
}

/** Two-sided bar: left share green, right share red, like a tug of war. */
function SplitBar({ left, right, leftLabel, rightLabel, leftText, rightText }: { left: number; right: number; leftLabel: string; rightLabel: string; leftText: string; rightText: string }) {
  const total = left + right;
  const pct = total > 0 ? (left / total) * 100 : 50;
  return (
    <Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", mb: "0.375rem" }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
          {leftText}{" "}
          <Box component="span" sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200" }}>
            {leftLabel}
          </Box>
        </Typography>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
          {rightText}{" "}
          <Box component="span" sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200" }}>
            {rightLabel}
          </Box>
        </Typography>
      </Box>
      <Box sx={{ display: "flex", gap: "0.25rem", height: "0.3125rem" }}>
        <Box sx={{ width: `${pct}%`, borderRadius: "999rem", backgroundColor: total ? UP : "overlay.white08", transition: "width 400ms ease" }} />
        <Box sx={{ flex: 1, borderRadius: "999rem", backgroundColor: total ? DOWN : "overlay.white08" }} />
      </Box>
    </Box>
  );
}

const WINDOWS = ["5M", "1H", "4H", "1D"] as const;
type Win = (typeof WINDOWS)[number];

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", py: "0.3125rem" }}>
      <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>{label}</Typography>
      <Typography component="div" sx={{ fontSize: "0.875rem", color: "common.black", fontWeight: 600, textAlign: "right", ...(mono && { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontWeight: 500 }) }}>
        {value}
      </Typography>
    </Box>
  );
}

// ---------------------------------------------------------------- left column

/** Back to wherever the token was opened from; straight to the portfolio when it was opened directly. */
function BackButton() {
  const router = useRouter();
  const back = () => {
    const sameSite = typeof document !== "undefined" && document.referrer.startsWith(window.location.origin);
    if (sameSite && window.history.length > 1) router.back();
    else router.push("/portfolio");
  };
  return (
    <Tooltip title="Back">
      <IconButton
        onClick={back}
        aria-label="Back"
        // Same button as the Breadcrumbs back arrow on the Earn pages (EarnUI).
        sx={{
          flexShrink: 0,
          width: "2.25rem",
          height: "2.25rem",
          backgroundColor: "overlay.white05",
          borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          "&:hover": { backgroundColor: "overlay.white08" },
        }}
      >
        <ArrowBackRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
      </IconButton>
    </Tooltip>
  );
}

function HeaderCard({ code, issuer, contract, a }: { code: string; issuer: string | null; contract: string | null; a: MarketAsset | null }) {
  const watch = useTokenWatchlist();
  const id = tokenWatchId({ code, issuer, contract });
  const on = watch.has(id);
  return (
    <Card sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
      <BackButton />
      <TokenLogo code={code} issuer={issuer} contract={contract} src={a?.icon} size="3rem" />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, color: "common.black", lineHeight: 1.15 }} noWrap>
          {code}
        </Typography>
        <Typography sx={{ fontSize: "0.9375rem", color: "grey.200" }} noWrap>
          {a?.name && a.name !== code ? a.name : code === "XLM" ? "Stellar Lumens" : (a?.domain ?? "Stellar asset")}
        </Typography>
      </Box>
      <Tooltip title={on ? "Remove from watchlist" : "Add to watchlist"}>
        <IconButton onClick={() => watch.toggle(id)} sx={{ color: on ? "#F5B83D" : "grey.200" }}>
          {on ? <StarRoundedIcon /> : <StarBorderRoundedIcon />}
        </IconButton>
      </Tooltip>
    </Card>
  );
}

function about(code: string, a: MarketAsset | null, issuer: string | null, contract: string | null) {
  if (code === "XLM" && !issuer) return "Lumens (XLM) are the native asset of the Stellar network: they pay network fees and account reserves, and are the most traded asset on Stellar's DEX.";
  const cats = a?.cats?.length ? a.cats.map(categoryLabel).join(", ").toLowerCase() : null;
  const by = a?.domain ? ` issued by ${a.domain}` : issuer ? " issued on Stellar" : "";
  const kind = contract ? "a Soroban token" : "a Stellar asset";
  return `${a?.name && a.name !== code ? `${a.name} (${code})` : code} is ${kind}${by}${cats ? `, listed under ${cats}` : ""}.${a?.holders != null ? ` ${compactNum(a.holders)} accounts hold it.` : ""}`;
}

function AboutCard({
  code,
  issuer,
  contract,
  a,
  trades,
  usd,
  today,
}: {
  code: string;
  issuer: string | null;
  contract: string | null;
  a: MarketAsset | null;
  trades: ReturnType<typeof useTrades>;
  usd: (amount: number) => number | null;
  today: { low: number; high: number } | null;
}) {
  const [win, setWin] = useState<Win>("1H");
  const [more, setMore] = useState(false);
  const [readMore, setReadMore] = useState(false);
  const windows = useWindows(trades.trades);
  const w = windows[win];
  const expert = contract
    ? `https://stellar.expert/explorer/public/contract/${contract}`
    : `https://stellar.expert/explorer/public/asset/${issuer ? `${code}-${issuer}` : "XLM"}`;
  const text = about(code, a, issuer, contract);
  const linkSx = {
    flex: 1,
    gap: "0.5rem",
    height: "2.5rem",
    borderRadius: "0.75rem",
    fontSize: "0.875rem",
    fontWeight: 500,
    color: "common.black",
    border: (t: Theme) => `0.0625rem solid ${t.palette.overlay.white16}`,
    transition: "background-color 140ms ease",
    "&:hover": { backgroundColor: "overlay.white08" },
  } as const;
  const vol = (n: number) => {
    const v = usd(n);
    return v == null ? `${compactNum(n)} ${code}` : compactUsd(v);
  };
  const price = a?.price ?? null;
  const pos = today && price != null && today.high > today.low ? Math.min(100, Math.max(0, ((price - today.low) / (today.high - today.low)) * 100)) : null;

  return (
    <Card sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box>
        <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black", mb: "0.375rem" }}>About {a?.name && a.name !== code ? a.name : code}</Typography>
        <Typography sx={{ fontSize: "0.875rem", color: "grey.200", lineHeight: 1.5, ...(readMore ? {} : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }) }}>{text}</Typography>
        {text.length > 90 && (
          <ButtonBase onClick={() => setReadMore((r) => !r)} sx={{ mt: "0.375rem", fontSize: "0.8125rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
            {readMore ? "Read less" : "Read more"}
          </ButtonBase>
        )}
      </Box>
      <Box sx={{ display: "grid", gap: "0.5rem" }}>
        <Box sx={{ display: "flex", gap: "0.5rem" }}>
          {a?.domain && (
            <ButtonBase component="a" href={`https://${a.domain}`} target="_blank" rel="noreferrer" sx={linkSx}>
              <LanguageRoundedIcon sx={{ fontSize: "1.0625rem" }} />
              Website
            </ButtonBase>
          )}
          <ButtonBase component="a" href={expert} target="_blank" rel="noreferrer" sx={linkSx}>
            <OpenInNewIcon sx={{ fontSize: "1rem" }} />
            Explorer
          </ButtonBase>
        </Box>
        <ButtonBase component="a" href={`https://x.com/search?q=${encodeURIComponent(`$${code}`)}`} target="_blank" rel="noreferrer" sx={linkSx}>
          <SearchRoundedIcon sx={{ fontSize: "1.0625rem" }} />
          Search on 𝕏
        </ButtonBase>
      </Box>

      {trades.supported ? (
        <>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0.375rem" }}>
            {WINDOWS.map((k) => {
              const c = windows[k].change;
              const on = win === k;
              return (
                <ButtonBase
                  key={k}
                  onClick={() => setWin(k)}
                  aria-pressed={on}
                  sx={{
                    flexDirection: "column",
                    py: "0.4375rem",
                    borderRadius: "0.75rem",
                    border: (t) => `0.0625rem solid ${on ? t.palette.overlay.white40 : t.palette.overlay.white08}`,
                    backgroundColor: on ? "overlay.white08" : "transparent",
                    transition: "background-color 140ms ease, border-color 140ms ease",
                    "&:hover": { backgroundColor: "overlay.white08" },
                  }}
                >
                  <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>{k}</Typography>
                  <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, color: signColor(c) }}>{trades.loading && !trades.trades.length ? "…" : arrowPct(c)}</Typography>
                </ButtonBase>
              );
            })}
          </Box>
          <Box sx={{ display: "grid", gap: "0.875rem" }}>
            <SplitBar left={w.buys} right={w.sells} leftText={String(w.buys)} rightText={String(w.sells)} leftLabel="Buys" rightLabel="Sells" />
            <SplitBar left={w.buyVol} right={w.sellVol} leftText={vol(w.buyVol)} rightText={vol(w.sellVol)} leftLabel="Vol." rightLabel="Vol." />
            <SplitBar left={w.buyers} right={w.sellers} leftText={String(w.buyers)} rightText={String(w.sellers)} leftLabel="Buyers" rightLabel="Sellers" />
          </Box>
          <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", mt: "-0.375rem" }}>
            Stellar DEX and classic pools, vs {trades.counter}
            {trades.capped && win === "1D" ? " · latest 1,000 trades" : ""}
          </Typography>
        </>
      ) : (
        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Buy and sell activity isn&apos;t published for Soroban-only tokens yet.</Typography>
      )}

      <Box>
        <Row label="Chain" value="Stellar" />
        <Row label={contract ? "Contract" : "Issuer"} value={contract ? shortAddress(contract, 5, 5) : issuer ? shortAddress(issuer, 5, 5) : "Native"} mono={!!(contract || issuer)} />
        <Collapse in={more} timeout={240}>
          <Row label="Market cap" value={compactUsd(a?.marketCap)} />
          <Row label="Supply" value={a ? `${compactNum(a.supply)} ${code}` : "—"} />
          <Row label="Holders" value={a?.holders == null ? "Not published" : compactNum(a.holders)} />
          <Row label="7d DEX volume" value={compactUsd(a?.volume7d)} />
          <Row label="Category" value={a?.cats?.length ? a.cats.map(categoryLabel).join(", ") : "—"} />
          {a?.domain && <Row label="Home domain" value={a.domain} />}
        </Collapse>
        <ButtonBase onClick={() => setMore((m) => !m)} sx={{ mt: "0.25rem", fontSize: "0.8125rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
          {more ? "View less" : "View more"}
        </ButtonBase>
      </Box>

      <Box sx={{ borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, pt: "1rem" }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black", mb: "0.75rem" }}>Today</Typography>
        <Box sx={{ position: "relative", height: "0.3125rem", borderRadius: "999rem", background: `linear-gradient(90deg, ${DOWN}, ${UP})`, opacity: today ? 1 : 0.3 }}>
          {pos != null && (
            <Box sx={{ position: "absolute", top: "50%", left: `${pos}%`, width: "0.875rem", height: "0.875rem", borderRadius: "50%", transform: "translate(-50%, -50%)", backgroundColor: "common.black", border: (t) => `0.1875rem solid ${t.palette.surfaceBg.section}` }} />
          )}
        </Box>
        <Box sx={{ display: "flex", justifyContent: "space-between", mt: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: DOWN, fontWeight: 600 }}>{today ? priceText(today.low) : "—"}</Typography>
          <Typography sx={{ fontSize: "0.8125rem", color: UP, fontWeight: 600 }}>{today ? priceText(today.high) : "—"}</Typography>
        </Box>
        <Box sx={{ display: "flex", gap: "2rem", mt: "0.875rem" }}>
          <Box>
            <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, letterSpacing: "0.04em", color: "grey.200" }}>VOLUME 24H</Typography>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{trades.supported ? vol(windows["1D"].buyVol + windows["1D"].sellVol) : "—"}</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: "0.6875rem", fontWeight: 600, letterSpacing: "0.04em", color: "grey.200" }}>DECIMALS</Typography>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>7</Typography>
          </Box>
        </Box>
      </Box>
    </Card>
  );
}

// ---------------------------------------------------------------- centre column

// Ranges: the chart API serves 1h / 1d / 7d / 1y; 6H is the last six hours of the 1d series.
const RANGES: { id: string; label: string; api: string; sliceMs?: number; intraday: boolean }[] = [
  { id: "1h", label: "1H", api: "1h", intraday: true },
  { id: "6h", label: "6H", api: "1d", sliceMs: 6 * 3600_000, intraday: true },
  { id: "1d", label: "1D", api: "1d", intraday: true },
  { id: "7d", label: "7D", api: "7d", intraday: true },
  { id: "all", label: "All", api: "1y", intraday: false },
];

/** Candles and line icons for the chart-type toggle. */
const CandlesIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    <path d="M4 2v12M8 4v9M12 3v10" />
    <rect x="2.6" y="5" width="2.8" height="5" rx="0.6" fill="currentColor" stroke="none" />
    <rect x="6.6" y="6" width="2.8" height="4" rx="0.6" />
    <rect x="10.6" y="4.5" width="2.8" height="6" rx="0.6" fill="currentColor" stroke="none" />
  </svg>
);
const LineIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 14h12" opacity="0.5" />
    <path d="M2.5 11 6 7l2.5 2.5L13.5 3.5" />
  </svg>
);

const segSx = {
  display: "flex",
  gap: "0.125rem",
  p: "0.25rem",
  borderRadius: "0.875rem",
  backgroundColor: "overlay.white04",
  border: (t: Theme) => `0.0625rem solid ${t.palette.overlay.white08}`,
} as const;
const segBtn = (on: boolean) =>
  ({
    minWidth: "2.5rem",
    px: "0.625rem",
    height: "2rem",
    borderRadius: "0.625rem",
    fontSize: "0.875rem",
    fontWeight: 600,
    color: on ? "common.black" : "grey.200",
    backgroundColor: on ? "overlay.white16" : "transparent",
    boxShadow: on ? "0 1px 2px rgba(0,0,0,0.25)" : "none",
    transition: "background-color 160ms ease, color 160ms ease",
    "&:hover": { color: "common.black" },
  }) as const;

const MODES: { id: "line" | "candles"; label: string; icon: React.ReactNode }[] = [
  { id: "candles", label: "Candles", icon: <CandlesIcon /> },
  { id: "line", label: "Line", icon: <LineIcon /> },
];

function ChartCard({ code, chartKey, a, busy, trades }: { code: string; chartKey: string | null; a: MarketAsset | null; busy: boolean; trades: ReturnType<typeof useTrades> }) {
  const [range, setRange] = useState("7d");
  const [mode, setMode] = useState<"line" | "candles">("line");
  const r = RANGES.find((x) => x.id === range) ?? RANGES[3];
  const chart = useChart(chartKey, r.api);
  const pts = useMemo(() => {
    const all = chart.points.map((p) => ({ t: p.t, px: p.px }));
    if (!r.sliceMs || !all.length) return all;
    const end = all[all.length - 1].t;
    return all.filter((p) => p.t >= end - r.sliceMs!);
  }, [chart.points, r.sliceMs]);
  const first = pts[0]?.px;
  const last = a?.price ?? pts[pts.length - 1]?.px ?? null;
  const delta = first != null && last != null ? last - first : null;
  const pct = first ? ((last! - first) / first) * 100 : null;
  // Buy pressure (last 24h): the share of volume that was buying, as a Bearish to Bullish meter.
  const d = windowStats(trades.trades, 24 * 3600_000);
  const total = d.buyVol + d.sellVol;
  const pressure = total > 0 ? d.buyVol / total : null;
  const mood = pressure == null ? null : pressure >= 0.58 ? "Bullish" : pressure <= 0.42 ? "Bearish" : "Neutral";
  // Today's buyers (most recent first, distinct wallets) for the line under the chart.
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
    <Card sx={{ p: { xs: "1rem", sm: "1.25rem" } }}>
      <BigPrice value={last} busy={busy && last == null} />
      <Typography sx={{ mt: "0.25rem", fontSize: "1rem", fontWeight: 600, color: signColor(pct) }}>
        {delta != null && pct != null ? `${delta >= 0 ? "+" : "−"}${priceText(Math.abs(delta))} (${Math.abs(pct).toFixed(2)}%)` : "—"}{" "}
        <Box component="span" sx={{ color: "grey.200", fontWeight: 500 }}>
          {r.label}
        </Box>
      </Typography>
      <Box sx={{ mt: "1rem" }}>
        {!chartKey ? (
          <Box sx={{ height: 300, display: "grid", placeItems: "center" }}>
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>No price history for Soroban-only tokens yet.</Typography>
          </Box>
        ) : chart.loading && !pts.length ? (
          <Shimmer on width="100%" height="300px" />
        ) : pts.length < 2 ? (
          <Box sx={{ height: 300, display: "grid", placeItems: "center" }}>
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>Not enough trades in this period to draw a chart.</Typography>
          </Box>
        ) : (
          <PriceChart points={pts} height={300} intraday={r.intraday} mode={mode} />
        )}
      </Box>

      {/* Controls: buy pressure, range, chart type */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", mt: "1.25rem", flexWrap: "wrap" }}>
        <Tooltip title={pressure == null ? "No trades in the last 24h" : `${Math.round(pressure * 100)}% of the last 24h volume was buying`} arrow>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", mr: "auto" }}>
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: mood === "Bullish" ? UP : mood === "Bearish" ? DOWN : "grey.200", minWidth: "3.5rem" }}>{mood ?? "—"}</Typography>
            <Box sx={{ position: "relative", width: "6rem", height: "0.25rem", borderRadius: "999rem", background: `linear-gradient(90deg, ${DOWN}66, ${UP})`, opacity: pressure == null ? 0.3 : 1 }}>
              {pressure != null && (
                <Box sx={{ position: "absolute", top: "50%", left: `${pressure * 100}%`, width: "0.75rem", height: "0.75rem", borderRadius: "50%", transform: "translate(-50%, -50%)", backgroundColor: pressure >= 0.5 ? UP : DOWN, border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}`, transition: "left 500ms ease" }} />
              )}
            </Box>
          </Box>
        </Tooltip>
        <Box sx={segSx}>
          {RANGES.map((x) => (
            <ButtonBase key={x.id} onClick={() => setRange(x.id)} aria-pressed={range === x.id} sx={segBtn(range === x.id)}>
              {x.label}
            </ButtonBase>
          ))}
        </Box>
        <Box sx={segSx}>
          {MODES.map((m) => (
            <Tooltip key={m.id} title={m.label}>
              <ButtonBase onClick={() => setMode(m.id)} aria-pressed={mode === m.id} aria-label={m.label} sx={{ ...segBtn(mode === m.id), minWidth: "2.25rem", px: 0, ...(mode === m.id && { color: "primary.main" }) }}>
                {m.icon}
              </ButtonBase>
            </Tooltip>
          ))}
        </Box>
      </Box>

      {/* Handle, then who's buying */}
      <Box sx={{ width: "2.5rem", height: "0.25rem", borderRadius: "999rem", backgroundColor: "overlay.white16", mx: "auto", mt: "0.875rem" }} />
      {trades.supported && (
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", mt: "0.75rem", minHeight: "1.75rem" }}>
          {buyers.length ? (
            <>
              <Box sx={{ display: "flex" }}>
                {buyers.slice(0, 3).map((b, i) => (
                  <Box key={b} sx={{ ml: i ? "-0.5rem" : 0, borderRadius: "50%", border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}`, lineHeight: 0 }}>
                    <WalletAvatar address={b} size="1.625rem" />
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
                <Box component="span" sx={{ color: "common.black", fontWeight: 700 }}>
                  {buyers.length}
                  {trades.capped ? "+" : ""}
                </Box>{" "}
                {buyers.length === 1 ? "wallet" : "wallets"} bought {code} today
              </Typography>
            </>
          ) : (
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>{trades.loading ? "" : `No one bought ${code} on the DEX today yet`}</Typography>
          )}
        </Box>
      )}
    </Card>
  );
}

function ago(t: number) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function SwapsTab({ code, trades, usd }: { code: string; trades: ReturnType<typeof useTrades>; usd: (n: number) => number | null }) {
  if (!trades.supported) return <Typography sx={{ p: "1.5rem", color: "grey.200", fontSize: "0.875rem" }}>Trades aren&apos;t published for Soroban-only tokens yet.</Typography>;
  if (trades.loading && !trades.trades.length)
    return (
      <Box sx={{ display: "grid", gap: "0.625rem", p: "0.5rem" }}>
        {Array.from({ length: 6 }, (_, i) => (
          <Shimmer key={i} on width="100%" height="2.75rem" />
        ))}
      </Box>
    );
  if (!trades.trades.length) return <Typography sx={{ p: "1.5rem", color: "grey.200", fontSize: "0.875rem" }}>No trades in the last day.</Typography>;
  return (
    <Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "4.5rem 1fr 1fr 1fr 3.5rem", gap: "0.75rem", px: "0.75rem", py: "0.5rem" }}>
        {["Side", "Amount", "Value", "Trader", "Age"].map((h, i) => (
          <Typography key={h} sx={{ fontSize: "0.75rem", color: "grey.200", textAlign: i >= 2 ? "right" : "left" }}>
            {h}
          </Typography>
        ))}
      </Box>
      {trades.trades.slice(0, 40).map((t) => {
        const who = t.side === "buy" ? t.buyer : t.seller;
        const v = usd(t.amount);
        return (
          <Box key={t.id} sx={{ display: "grid", gridTemplateColumns: "4.5rem 1fr 1fr 1fr 3.5rem", gap: "0.75rem", alignItems: "center", px: "0.75rem", py: "0.625rem", borderRadius: "0.75rem", "&:hover": { backgroundColor: "overlay.white04" } }}>
            <Box component="span" sx={{ justifySelf: "start", px: "0.5rem", height: "1.5rem", display: "inline-flex", alignItems: "center", borderRadius: "0.5rem", fontSize: "0.75rem", fontWeight: 700, color: t.side === "buy" ? UP : DOWN, backgroundColor: t.side === "buy" ? "rgba(1,186,100,0.14)" : "rgba(240,68,56,0.14)" }}>
              {t.side === "buy" ? "Buy" : "Sell"}
            </Box>
            <Typography sx={{ fontSize: "0.875rem", color: "common.black" }} noWrap>
              {formatAmount(t.amount, 4)} {code}
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "common.black", textAlign: "right" }}>{v == null ? "—" : formatUsd(v)}</Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", textAlign: "right" }} noWrap>
              {!who ? "—" : who.startsWith("pool:") ? "AMM pool" : shortAddress(who, 4, 4)}
            </Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", textAlign: "right" }}>{ago(t.time)}</Typography>
          </Box>
        );
      })}
    </Box>
  );
}

const PAGE_TABS = [
  { id: "thesis", label: "Thesis" },
  { id: "swaps", label: "Swaps" },
  { id: "earn", label: "Earn" },
  { id: "holding", label: "Your holding" },
] as const;
type PageTab = (typeof PAGE_TABS)[number]["id"];

/** Evenly spaced tabs, a dark underline under the active label that slides between them. */
function Tabs({ tab, onTab }: { tab: PageTab; onTab: (t: PageTab) => void }) {
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  useLayoutEffect(() => {
    const place = () => {
      const el = refs.current[tab];
      if (el) setBar({ left: (el.parentElement?.offsetLeft ?? 0) + el.offsetLeft + 8, width: el.offsetWidth - 16 });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [tab]);
  useEffect(() => {
    if (!bar || animate) return;
    const r = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(r);
  }, [bar, animate]);
  return (
    <Box sx={{ position: "relative", display: "grid", gridTemplateColumns: `repeat(${PAGE_TABS.length}, 1fr)`, borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
      {PAGE_TABS.map((t) => (
        <Box key={t.id} sx={{ display: "flex", justifyContent: "center" }}>
          <ButtonBase
            ref={(el: HTMLButtonElement | null) => {
              refs.current[t.id] = el;
            }}
            onClick={() => onTab(t.id)}
            role="tab"
            aria-selected={tab === t.id}
            sx={{ px: "1rem", height: "3rem", fontSize: "1rem", fontWeight: 600, color: tab === t.id ? "common.black" : "grey.200", transition: "color 180ms ease", "&:hover": { color: "common.black" } }}
          >
            {t.label}
          </ButtonBase>
        </Box>
      ))}
      {bar && (
        <Box
          sx={{
            position: "absolute",
            bottom: -1,
            left: 0,
            height: "0.1875rem",
            borderRadius: "999rem",
            backgroundColor: "common.black",
            width: bar.width,
            transform: `translateX(${bar.left}px)`,
            transition: animate ? "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), width 320ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
          }}
        />
      )}
    </Box>
  );
}

function ThesisTab({ code }: { code: string }) {
  return (
    <Box sx={{ p: "0.75rem" }}>
      <Box sx={{ px: "1rem", height: "2.75rem", display: "flex", alignItems: "center", borderRadius: "0.875rem", backgroundColor: "overlay.white04", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <Typography sx={{ fontSize: "0.9375rem", color: "grey.200" }}>Post about ${code}…</Typography>
      </Box>
      <Box sx={{ textAlign: "center", py: "2rem" }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>Theses are coming soon</Typography>
        <Typography sx={{ mt: "0.375rem", fontSize: "0.875rem", color: "grey.200", maxWidth: "26rem", mx: "auto" }}>
          Share why you hold {code}, with your position and its profit shown live beside the post.
        </Typography>
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------- right column

type NewsItem = { title: string; link: string; pubDate: string };
function NewsCard({ code, name }: { code: string; name: string | null }) {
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
  const terms = [code, name].filter((x): x is string => !!x && x.length >= 3).map((x) => x.toLowerCase());
  const about = (items ?? []).filter((n) => terms.some((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(n.title)));
  const list = (about.length ? about : (items ?? [])).slice(0, 6);
  return (
    <Card sx={{ p: 0, overflow: "hidden" }}>
      <Typography sx={{ px: "1.125rem", pt: "1rem", pb: "0.5rem", fontSize: "1.0625rem", fontWeight: 700, color: "common.black" }}>
        News{about.length ? "" : " on Stellar"}
      </Typography>
      {items == null ? (
        <Box sx={{ p: "1rem", display: "grid", gap: "0.75rem" }}>
          {Array.from({ length: 4 }, (_, i) => (
            <Shimmer key={i} on width="100%" height="3rem" />
          ))}
        </Box>
      ) : !list.length ? (
        <Typography sx={{ px: "1.125rem", pb: "1rem", fontSize: "0.875rem", color: "grey.200" }}>No news yet.</Typography>
      ) : (
        list.map((n, i) => (
          <Box
            key={n.link}
            component="a"
            href={n.link}
            target="_blank"
            rel="noreferrer"
            sx={{ display: "block", px: "1.125rem", py: "0.75rem", textDecoration: "none", borderTop: i ? (t) => `0.0625rem solid ${t.palette.overlay.white08}` : "none", transition: "background-color 140ms ease", "&:hover": { backgroundColor: "overlay.white04" } }}
          >
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200", mb: "0.25rem" }}>
              <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
                Lumen Loop
              </Box>{" "}
              {Number.isFinite(Date.parse(n.pubDate)) ? `${ago(Date.parse(n.pubDate))} ago` : ""}
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "common.black", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{n.title}</Typography>
          </Box>
        ))
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- page

/** From here up the page is three columns, each scrolling on its own. */
const THREE_COL = "(min-width: 64rem)";

/** One Stellar asset, three columns: about and activity · price and history · trade and news. */
export default function Asset() {
  const { code, issuer, contract, id, chartKey } = useAssetParam();
  const { assets, loading } = useMarketAssets();
  const a = assets.find((x) => x.id === id) ?? null;
  const busy = loading && !a;
  const trades = useTrades(code, issuer, contract);
  const day = useChart(chartKey, "1d");
  const today = day.points.length >= 2 ? { low: Math.min(...day.points.map((p) => p.px)), high: Math.max(...day.points.map((p) => p.px)) } : null;
  const usd = (amount: number) => (a?.price != null ? amount * a.price : null);
  const [tab, setTab] = useState<PageTab>("swaps");
  // Three columns: each scrolls on its own (pinned, screen-tall), as on the vault and lending pages.
  const leftCol = usePinnedColumn(THREE_COL);
  const centerCol = usePinnedColumn(THREE_COL);
  const rightCol = usePinnedColumn(THREE_COL);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        mt: "0.4rem",
        display: "grid",
        gap: "1rem",
        alignItems: "start",
        gridTemplateColumns: "1fr",
        gridTemplateAreas: `"head" "center" "right" "left"`,
        "@media (min-width: 48rem)": { gridTemplateColumns: "minmax(0, 1fr) 22rem", gridTemplateAreas: `"head right" "center right" "left right"` },
        [`@media ${THREE_COL}`]: { gridTemplateColumns: "minmax(18.5rem, 22rem) minmax(0, 1fr) minmax(19rem, 22rem)", gridTemplateAreas: `"left center right"` },
      }}
    >
      {/* Left column: on narrower screens its two cards join the page's grid on their own
          (display: contents); with three columns it is one pinned scroll area. */}
      <Box sx={{ display: "contents", [`@media ${THREE_COL}`]: { display: "flex", flexDirection: "column", gap: "1rem", gridArea: "left", minWidth: 0, ...pinnedColumnAt(THREE_COL)[`@media ${THREE_COL}`] } }} {...leftCol}>
        <Box sx={{ gridArea: "head", minWidth: 0 }}>
          <HeaderCard code={code} issuer={issuer} contract={contract} a={a} />
        </Box>
        <Box sx={{ gridArea: "left", minWidth: 0 }}>
          <AboutCard code={code} issuer={issuer} contract={contract} a={a} trades={trades} usd={usd} today={today} />
        </Box>
      </Box>
      <Box sx={{ gridArea: "center", minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem", ...pinnedColumnAt(THREE_COL) }} {...centerCol}>
        <ChartCard code={code} chartKey={chartKey} a={a} busy={busy} trades={trades} />
        <Box>
          <Tabs tab={tab} onTab={setTab} />
          <Card sx={{ mt: "1rem", p: "0.5rem", "@keyframes assetTabIn": { from: { opacity: 0 }, to: { opacity: 1 } }, animation: "assetTabIn 220ms ease-out" }} key={tab}>
            {tab === "swaps" && <SwapsTab code={code} trades={trades} usd={usd} />}
            {tab === "earn" && <EarnWith code={code} issuer={issuer} contract={contract} />}
            {tab === "holding" && <YourHolding code={code} issuer={issuer} contract={contract} />}
            {tab === "thesis" && <ThesisTab code={code} />}
          </Card>
        </Box>
        {!busy && !a && (
          <Typography variant="subtitle3" color="grey.200">
            {code} isn&apos;t in Seidar&apos;s market list, so market figures aren&apos;t shown; the chart, trades and your holding still are.
          </Typography>
        )}
      </Box>
      <Box
        sx={{ gridArea: "right", minWidth: 0, display: "flex", flexDirection: "column", gap: "1rem", "@media (min-width: 48rem)": { position: "sticky", top: "6.5rem" }, ...pinnedColumnAt(THREE_COL) }}
        {...rightCol}
      >
        <AssetTrade code={code} issuer={issuer} contract={contract} />
        <NewsCard code={code} name={a?.name ?? null} />
      </Box>
    </Box>
  );
}
