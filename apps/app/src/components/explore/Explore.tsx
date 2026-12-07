"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CurrencyExchangeRoundedIcon from "@mui/icons-material/CurrencyExchangeRounded";
import LayersOutlinedIcon from "@mui/icons-material/LayersOutlined";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import PaidOutlinedIcon from "@mui/icons-material/PaidOutlined";
import PercentRoundedIcon from "@mui/icons-material/PercentRounded";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import TokenOutlinedIcon from "@mui/icons-material/TokenOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import TokenLogo from "@/components/common/TokenLogo";
import { LEND_PROTOCOLS, marketHref, useLendMarkets } from "@/components/earn/lendData";
import { poolHref, usePools, venueMeta } from "@/components/earn/poolData";
import { useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import {
  Sparkline,
  assetHref,
  compactNum,
  compactUsd,
  priceText,
  useMarketAssets,
  useMarketOverview,
} from "@/components/market/marketData";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";

const GREEN = "#37AE7F";
const RED = "#E85B5B";
const BLUE = "#75A5FF";

type ExposureFilter = "all" | "stable" | "xlm" | "btc" | "rwa" | "alts";
type StripMode = "trending" | "all";

type Opportunity = {
  id: string;
  name: string;
  symbol: string;
  code: string;
  issuer: string | null;
  contract: string | null;
  protocolName: string;
  protocolLogo: string;
  kind: "Vault" | "Lending" | "Pool";
  exposure: Exclude<ExposureFilter, "all">;
  href: string;
  apyPct: number | null;
  apyDelta1dPp: number | null;
  tvlUsd: number;
  tvlDelta7dPct: number | null;
  flowOrVolUsd: number | null;
  flowLabel: string;
};

const STABLE_CODES = new Set(["USDC", "PYUSD", "EURC", "USDT", "USDS", "USDY", "BENJI", "USTRY", "CETES", "ARST", "NGNC"]);
const RWA_CODES = new Set(["BENJI", "USDY", "CETES", "USTRY", "TESOURO", "DEJTRSY", "DEJAAA", "SLV", "GLD"]);
const BTC_CODES = new Set(["BTC", "WBTC", "CBTC", "TBTC", "SBTC"]);

function classifyExposure(code: string): Exclude<ExposureFilter, "all"> {
  const base = code.split("/")[0]?.toUpperCase() ?? "";
  if (RWA_CODES.has(base)) return "rwa";
  if (STABLE_CODES.has(base)) return "stable";
  if (base === "XLM" || base === "YXLM" || base === "EARNXLM") return "xlm";
  if (BTC_CODES.has(base) || base.includes("BTC")) return "btc";
  return "alts";
}

const FEATURED_PROTOCOLS = [
  { name: "Blend", logo: "/protocols/blend.png", href: "/earn/lending&borrow" },
  { name: "DeFindex", logo: "/protocols/defindex.svg", href: "/earn/vaults" },
  { name: "Upshift", logo: "/protocols/upshift.png", href: "/earn/vaults" },
  { name: "Sentora", logo: "/protocols/sentora.png", href: "/earn/vaults" },
  { name: "Aquarius", logo: "/protocols/aqua.png", href: "/earn/pools" },
  { name: "Soroswap", logo: "/protocols/soroswap.png", href: "/earn/pools" },
  { name: "Phoenix", logo: "/protocols/phoenix.png", href: "/earn/pools" },
  { name: "SushiSwap", logo: "/protocols/sushi.png", href: "/earn/pools" },
  { name: "XOXNO", logo: "/protocols/xoxno.png", href: "/earn/lending&borrow" },
  { name: "Zenex", logo: "/protocols/zenex.png", href: "/trade/perps" },
] as const;

function DeltaChip({ value, suffix = "%", prefix }: { value: number | null | undefined; suffix?: string; prefix?: string }) {
  if (value == null || !Number.isFinite(value) || Math.abs(value) < 0.005) return null;
  const up = value > 0;
  const Icon = up ? NorthEastRoundedIcon : SouthEastRoundedIcon;
  const color = up ? GREEN : RED;
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "3px",
        px: "7px",
        py: "2px",
        borderRadius: "9999px",
        backgroundColor: up ? "rgba(55, 174, 127, 0.12)" : "rgba(232, 91, 91, 0.12)",
        fontSize: "11.5px",
        fontWeight: 600,
        color,
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
      }}
    >
      {prefix && <span style={{ color: "rgba(255,255,255,0.5)", fontWeight: 500, marginRight: "2px" }}>{prefix}</span>}
      <Icon sx={{ fontSize: "12px" }} />
      {Math.abs(value) >= 100 ? Math.abs(value).toFixed(0) : Math.abs(value).toFixed(2)}
      {suffix}
    </Box>
  );
}

/** Portals Market-style horizontal green rate range card (Stablecoin Rates / XLM Rates / Pool & Vault Rates). */
function BenchmarkRateCard({
  title,
  items,
  loading,
}: {
  title: string;
  items: Opportunity[];
  loading: boolean;
}) {
  const stats = useMemo(() => {
    const valid = items
      .filter((x) => x.apyPct != null && Number.isFinite(x.apyPct) && x.apyPct > 0 && x.apyPct <= 200)
      .sort((a, b) => (b.apyPct ?? 0) - (a.apyPct ?? 0));
    if (!valid.length) return { avg: null as number | null, lo: 0, hi: 0, ratio: 0.5, top: [] as Opportunity[] };
    const totalTvl = valid.reduce((s, x) => s + Math.max(1, x.tvlUsd), 0);
    const weighted = valid.reduce((s, x) => s + (x.apyPct ?? 0) * Math.max(1, x.tvlUsd), 0) / totalTvl;
    const lo = Math.min(...valid.map((x) => x.apyPct ?? 0));
    const hi = Math.max(...valid.map((x) => x.apyPct ?? 0));
    const ratio = hi > lo ? (weighted - lo) / (hi - lo) : 0.6;
    return { avg: weighted, lo, hi, ratio, top: valid.slice(0, 3) };
  }, [items]);

  const thumbPct = Math.max(10, Math.min(90, stats.ratio * 100));

  return (
    <Box
      sx={{
        borderRadius: "20px",
        backgroundColor: "#0F0F0F",
        border: "1px solid rgba(255,255,255,0.08)",
        p: "16px 18px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        minWidth: 0,
      }}
    >
      {/* Header: title + big weighted APY */}
      <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "10px" }}>
        <Typography sx={{ fontSize: "14px", fontWeight: 500, color: "rgba(255,255,255,0.68)" }} noWrap>
          {title}
        </Typography>
        {loading ? (
          <Skeleton variant="rounded" width="4rem" height="1.6rem" />
        ) : (
          <Typography
            sx={{
              fontSize: "22px",
              fontWeight: 600,
              letterSpacing: "-0.03em",
              color: "#FFFFFF",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {stats.avg != null ? `${stats.avg.toFixed(2)}%` : "—"}
          </Typography>
        )}
      </Box>

      {/* Top 3 live rate chips */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "8px", overflow: "hidden", minHeight: "22px" }}>
        {loading ? (
          <Skeleton variant="rounded" width="100%" height="1.15rem" />
        ) : stats.top.length > 0 ? (
          stats.top.map((item) => (
            <Box
              key={item.id}
              component={Link}
              href={item.href}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                textDecoration: "none",
                minWidth: 0,
                "&:hover span": { color: "#FFFFFF" },
              }}
            >
              {item.protocolLogo ? (
                <Box
                  component="img"
                  src={item.protocolLogo}
                  alt=""
                  sx={{ width: "15px", height: "15px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
                />
              ) : (
                <TokenLogo code={item.code} issuer={item.issuer} contract={item.contract} size="15px" />
              )}
              <Box
                component="span"
                sx={{
                  fontSize: "12px",
                  fontWeight: 600,
                  color: GREEN,
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                  transition: "color 130ms ease",
                }}
              >
                {(item.apyPct ?? 0).toFixed(2)}%
              </Box>
            </Box>
          ))
        ) : (
          <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.42)" }}>No active rates yet</Typography>
        )}
      </Box>

      {/* Portals green range bar with tick marks & min/max pills */}
      <Box
        sx={{
          position: "relative",
          height: "30px",
          borderRadius: "9999px",
          background: "linear-gradient(90deg, rgba(55, 174, 127, 0.12) 0%, rgba(55, 174, 127, 0.32) 100%)",
          border: "1px solid rgba(55, 174, 127, 0.22)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: "5px",
          overflow: "hidden",
        }}
      >
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            inset: "0 44px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            pointerEvents: "none",
            opacity: 0.25,
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <Box key={i} sx={{ width: "1px", height: "8px", backgroundColor: "#FFFFFF" }} />
          ))}
        </Box>

        <Box
          aria-hidden
          sx={{
            position: "absolute",
            left: `${thumbPct.toFixed(1)}%`,
            top: "3px",
            bottom: "3px",
            width: "7px",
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
            px: "7px",
            py: "1.5px",
            borderRadius: "9999px",
            backgroundColor: "rgba(15, 15, 15, 0.88)",
            border: "1px solid rgba(255,255,255,0.10)",
            fontSize: "11px",
            fontWeight: 600,
            color: "rgba(255,255,255,0.85)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {stats.avg != null ? `${stats.lo.toFixed(2)}%` : "—"}
        </Box>
        <Box
          sx={{
            position: "relative",
            zIndex: 3,
            px: "7px",
            py: "1.5px",
            borderRadius: "9999px",
            backgroundColor: "rgba(15, 15, 15, 0.88)",
            border: "1px solid rgba(255,255,255,0.10)",
            fontSize: "11px",
            fontWeight: 600,
            color: "rgba(255,255,255,0.85)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {stats.avg != null ? `${stats.hi.toFixed(2)}%` : "—"}
        </Box>
      </Box>
    </Box>
  );
}

/** Portals-style Trending opportunity card. */
function OpportunityCard({ opp }: { opp: Opportunity }) {
  return (
    <Box
      component={Link}
      href={opp.href}
      sx={{
        flex: "0 0 272px",
        borderRadius: "20px",
        backgroundColor: "#0F0F0F",
        border: "1px solid rgba(255,255,255,0.08)",
        p: "16px",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        textDecoration: "none",
        color: "inherit",
        transition: "border-color 140ms ease, background-color 140ms ease, transform 140ms ease",
        "&:hover": {
          borderColor: "rgba(255,255,255,0.18)",
          backgroundColor: "#141414",
          transform: "translateY(-1px)",
        },
      }}
    >
      {/* Top row: Icon + Name + Yield badge */}
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          <Box sx={{ position: "relative", width: "36px", height: "36px", flexShrink: 0 }}>
            <TokenLogo code={opp.code} issuer={opp.issuer} contract={opp.contract} size="36px" />
            {opp.protocolLogo && (
              <Box
                component="img"
                src={opp.protocolLogo}
                alt={opp.protocolName}
                sx={{
                  position: "absolute",
                  right: "-3px",
                  bottom: "-3px",
                  width: "16px",
                  height: "16px",
                  borderRadius: "50%",
                  objectFit: "cover",
                  backgroundColor: "#0F0F0F",
                  border: "1.5px solid #0F0F0F",
                }}
              />
            )}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              noWrap
              sx={{ fontSize: "14.5px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.25 }}
            >
              {opp.name}
            </Typography>
            <Typography noWrap sx={{ fontSize: "12px", color: "rgba(255,255,255,0.48)", lineHeight: 1.3 }}>
              {opp.protocolName} · {opp.symbol}
            </Typography>
          </Box>
        </Box>

        <Box
          sx={{
            flexShrink: 0,
            px: "7px",
            py: "2px",
            borderRadius: "6px",
            backgroundColor: "rgba(55, 174, 127, 0.14)",
            border: "1px solid rgba(55, 174, 127, 0.28)",
            fontSize: "11px",
            fontWeight: 700,
            color: GREEN,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {opp.kind}
        </Box>
      </Box>

      {/* 3 clean metric rows matching Portals Trending cards */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "9px", pt: "4px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
          <Box>
            <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.45)", lineHeight: 1.2 }}>APY</Typography>
            <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
              {opp.apyPct != null ? `${opp.apyPct.toFixed(2)}%` : "—"}
            </Typography>
          </Box>
          <DeltaChip value={opp.apyDelta1dPp} suffix="pp" prefix="1D" />
        </Box>

        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
          <Box>
            <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.45)", lineHeight: 1.2 }}>TVL</Typography>
            <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
              {compactUsd(opp.tvlUsd)}
            </Typography>
          </Box>
          <DeltaChip value={opp.tvlDelta7dPct} suffix="%" prefix="7D" />
        </Box>

        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
          <Box>
            <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.45)", lineHeight: 1.2 }}>{opp.flowLabel}</Typography>
            <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "rgba(255,255,255,0.86)", fontVariantNumeric: "tabular-nums" }}>
              {opp.flowOrVolUsd != null && Number.isFinite(opp.flowOrVolUsd)
                ? `${opp.flowLabel === "1D Flow" && opp.flowOrVolUsd > 0 ? "+" : opp.flowOrVolUsd < 0 ? "-" : ""}${compactUsd(Math.abs(opp.flowOrVolUsd))}`
                : "—"}
            </Typography>
          </Box>
          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: "rgba(255,255,255,0.45)" }}>
            Stellar
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

/** Portals-style ranked leaderboard card (Yield Momentum / Most Deposited). */
function OpportunityLeaderboard({
  title,
  subtitle,
  href,
  items,
  loading,
  primaryCol,
}: {
  title: string;
  subtitle: string;
  href: string;
  items: Opportunity[];
  loading: boolean;
  primaryCol: "apy" | "tvl";
}) {
  return (
    <Box
      sx={{
        borderRadius: "24px",
        backgroundColor: "#0F0F0F",
        border: "1px solid rgba(255,255,255,0.08)",
        p: { xs: "16px", sm: "22px" },
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        minWidth: 0,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
        <Box>
          <Typography sx={{ fontSize: "20px", fontWeight: 600, letterSpacing: "-0.025em", color: "#FFFFFF", lineHeight: 1.2 }}>
            {title}
          </Typography>
          <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.48)", mt: "2px" }}>
            {subtitle}
          </Typography>
        </Box>
        <Box
          component={Link}
          href={href}
          aria-label={`View all ${title}`}
          sx={{
            width: "32px",
            height: "32px",
            borderRadius: "9999px",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "rgba(255,255,255,0.68)",
            backgroundColor: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            textDecoration: "none",
            transition: "all 140ms ease",
            "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,0.10)" },
          }}
        >
          <ArrowForwardRoundedIcon sx={{ fontSize: "16px" }} />
        </Box>
      </Box>

      {/* Column headers */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "24px minmax(0, 1fr) 84px 92px 86px",
          gap: "10px",
          px: "8px",
          pt: "4px",
          fontSize: "11.5px",
          fontWeight: 500,
          color: "rgba(255,255,255,0.42)",
          "@media (max-width: 40rem)": {
            gridTemplateColumns: "20px minmax(0, 1fr) 76px 78px",
          },
        }}
      >
        <span />
        <span>Opportunity</span>
        <span style={{ textAlign: "right" }}>{primaryCol === "apy" ? "APY" : "TVL"}</span>
        <span style={{ textAlign: "right" }}>{primaryCol === "apy" ? "TVL" : "APY"}</span>
        <Box component="span" sx={{ textAlign: "right", display: { xs: "none", sm: "block" } }}>
          {primaryCol === "apy" ? "1D Δ" : "7D Δ"}
        </Box>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column" }}>
        {loading
          ? Array.from({ length: 6 }, (_, i) => (
              <Box key={i} sx={{ py: "10px", px: "8px", borderTop: i > 0 ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                <Skeleton variant="rounded" height="2rem" />
              </Box>
            ))
          : items.map((item, idx) => (
              <Box
                key={item.id}
                component={Link}
                href={item.href}
                sx={{
                  display: "grid",
                  gridTemplateColumns: "24px minmax(0, 1fr) 84px 92px 86px",
                  gap: "10px",
                  alignItems: "center",
                  px: "8px",
                  py: "11px",
                  borderTop: idx > 0 ? "1px solid rgba(255,255,255,0.05)" : "none",
                  borderRadius: "10px",
                  textDecoration: "none",
                  color: "inherit",
                  transition: "background-color 130ms ease",
                  "&:hover": { backgroundColor: "rgba(255,255,255,0.035)" },
                  "@media (max-width: 40rem)": {
                    gridTemplateColumns: "20px minmax(0, 1fr) 76px 78px",
                  },
                }}
              >
                <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.38)", fontVariantNumeric: "tabular-nums" }}>
                  {idx + 1}
                </Typography>

                <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <Box sx={{ position: "relative", width: "30px", height: "30px", flexShrink: 0 }}>
                    <TokenLogo code={item.code} issuer={item.issuer} contract={item.contract} size="30px" />
                    {item.protocolLogo && (
                      <Box
                        component="img"
                        src={item.protocolLogo}
                        alt=""
                        sx={{
                          position: "absolute",
                          right: "-2px",
                          bottom: "-2px",
                          width: "14px",
                          height: "14px",
                          borderRadius: "50%",
                          objectFit: "cover",
                          backgroundColor: "#0F0F0F",
                          border: "1.5px solid #0F0F0F",
                        }}
                      />
                    )}
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography noWrap sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.25 }}>
                      {item.name}
                    </Typography>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", mt: "2px" }}>
                      <Box
                        component="span"
                        sx={{
                          px: "6px",
                          py: "1px",
                          borderRadius: "5px",
                          backgroundColor: "rgba(255,255,255,0.05)",
                          border: "1px solid rgba(255,255,255,0.07)",
                          fontSize: "10.5px",
                          fontWeight: 500,
                          color: "rgba(255,255,255,0.62)",
                        }}
                      >
                        {item.kind} · {item.protocolName}
                      </Box>
                    </Box>
                  </Box>
                </Box>

                <Typography
                  sx={{
                    textAlign: "right",
                    fontSize: "14px",
                    fontWeight: 600,
                    color: primaryCol === "apy" ? GREEN : "#FFFFFF",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {primaryCol === "apy"
                    ? item.apyPct != null
                      ? `${item.apyPct.toFixed(2)}%`
                      : "—"
                    : compactUsd(item.tvlUsd)}
                </Typography>

                <Typography
                  sx={{
                    textAlign: "right",
                    fontSize: "14px",
                    fontWeight: 500,
                    color: primaryCol === "apy" ? "rgba(255,255,255,0.84)" : GREEN,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {primaryCol === "apy"
                    ? compactUsd(item.tvlUsd)
                    : item.apyPct != null
                      ? `${item.apyPct.toFixed(2)}%`
                      : "—"}
                </Typography>

                <Box sx={{ display: { xs: "none", sm: "flex" }, justifyContent: "flex-end" }}>
                  {primaryCol === "apy" ? (
                    item.apyDelta1dPp != null ? (
                      <DeltaChip value={item.apyDelta1dPp} suffix="pp" />
                    ) : (
                      <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.42)" }}>Live</Typography>
                    )
                  ) : item.tvlDelta7dPct != null ? (
                    <DeltaChip value={item.tvlDelta7dPct} suffix="%" />
                  ) : (
                    <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.42)" }}>Live</Typography>
                  )}
                </Box>
              </Box>
            ))}
      </Box>
    </Box>
  );
}

/**
 * Explore — Portals Market layout rebuilt for Stellar mainnet on Seidar,
 * powered 100% by live Vaults, Lending, Pools, and Stellar Market data.
 */
export default function Explore() {
  const { isConnected, openConnectModal } = useWallet();
  const { overview, loading: ovLoading } = useMarketOverview();
  const { assets, loading: assetsLoading } = useMarketAssets();
  const { rows: vaults, loading: vaultsLoading } = useVaultList();
  const { markets: lendMarkets, loading: lendLoading } = useLendMarkets();
  const { pools, loading: poolsLoading } = usePools();
  const { byContract } = useTokenCatalogue();

  const [exposure, setExposure] = useState<ExposureFilter>("all");
  const [stripMode, setStripMode] = useState<StripMode>("trending");
  const stripRef = useRef<HTMLDivElement | null>(null);

  // Merge all live Stellar yield opportunities (Vaults + Lending + Pools) into one normalized directory
  const opportunities = useMemo<Opportunity[]>(() => {
    const list: Opportunity[] = [];

    for (const v of vaults) {
      if (v.paused || v.tvlUsd < 100) continue;
      const meta = vaultProtocol(v.protocol);
      list.push({
        id: `vault:${v.address}`,
        name: v.name,
        symbol: v.assetCode,
        code: v.assetCode,
        issuer: byContract.get(v.asset)?.issuer ?? null,
        contract: v.asset,
        protocolName: meta.name,
        protocolLogo: meta.logo,
        kind: "Vault",
        exposure: classifyExposure(v.assetCode),
        href: vaultHref(v.address),
        apyPct: v.apyPct,
        apyDelta1dPp: v.apyChange1dPp ?? null,
        tvlUsd: v.tvlUsd,
        tvlDelta7dPct: v.tvlChange7dPct ?? v.tvlChange1dPct ?? null,
        flowOrVolUsd: v.flow1dUsd ?? null,
        flowLabel: "1D Flow",
      });
    }

    for (const m of lendMarkets) {
      if ((m.status != null && m.status > 1) || m.suppliedUsd < 1_000) continue;
      const meta = LEND_PROTOCOLS[m.protocol];
      list.push({
        id: `lend:${m.key}`,
        name: `${m.poolName} ${m.code}`,
        symbol: m.code,
        code: m.code,
        issuer: m.issuer,
        contract: m.contract,
        protocolName: meta.name,
        protocolLogo: meta.logo,
        kind: "Lending",
        exposure: classifyExposure(m.code),
        href: marketHref(m),
        apyPct: m.supplyApy,
        apyDelta1dPp: null,
        tvlUsd: m.suppliedUsd,
        tvlDelta7dPct: null,
        flowOrVolUsd: m.borrowedUsd,
        flowLabel: "Borrowed",
      });
    }

    for (const p of pools) {
      const tvl = p.tvlUsd ?? 0;
      if (tvl < 5_000) continue;
      const meta = venueMeta(p.protocol);
      const firstLeg = p.legs[0];
      list.push({
        id: `pool:${p.key}`,
        name: p.pair,
        symbol: p.pair,
        code: firstLeg?.code ?? p.pair.split("/")[0] ?? "XLM",
        issuer: firstLeg?.issuer ?? null,
        contract: firstLeg?.contract ?? null,
        protocolName: meta.name,
        protocolLogo: meta.logo,
        kind: "Pool",
        exposure: classifyExposure(firstLeg?.code ?? p.pair),
        href: poolHref(p),
        apyPct: p.apyPct ?? p.feeApyPct ?? null,
        apyDelta1dPp: null,
        tvlUsd: tvl,
        tvlDelta7dPct: null,
        flowOrVolUsd: p.volume24hUsd ?? null,
        flowLabel: "24h Vol",
      });
    }

    return list;
  }, [vaults, lendMarkets, pools, byContract]);

  const oppLoading = vaultsLoading && lendLoading && poolsLoading && opportunities.length === 0;

  const filteredOpps = useMemo(() => {
    if (exposure === "all") return opportunities;
    return opportunities.filter((o) => o.exposure === exposure);
  }, [opportunities, exposure]);

  const trendingOpps = useMemo(() => {
    const base = [...filteredOpps];
    if (stripMode === "trending") {
      // Score blends meaningful TVL + live APY + vault priority
      base.sort((a, b) => {
        const sa = Math.log10(Math.max(10, a.tvlUsd)) * (1 + Math.min(40, a.apyPct ?? 0) / 10) + (a.kind === "Vault" ? 3 : 0);
        const sb = Math.log10(Math.max(10, b.tvlUsd)) * (1 + Math.min(40, b.apyPct ?? 0) / 10) + (b.kind === "Vault" ? 3 : 0);
        return sb - sa;
      });
    } else {
      base.sort((a, b) => b.tvlUsd - a.tvlUsd);
    }
    return base.slice(0, 12);
  }, [filteredOpps, stripMode]);

  const yieldMomentum = useMemo(
    () =>
      [...filteredOpps]
        .filter((o) => o.apyPct != null && o.apyPct > 0 && o.apyPct <= 250 && o.tvlUsd >= 5_000)
        .sort((a, b) => (b.apyPct ?? 0) - (a.apyPct ?? 0))
        .slice(0, 8),
    [filteredOpps],
  );

  const mostDeposited = useMemo(
    () =>
      [...filteredOpps]
        .sort((a, b) => b.tvlUsd - a.tvlUsd)
        .slice(0, 8),
    [filteredOpps],
  );

  const stableOpps = useMemo(() => opportunities.filter((o) => o.exposure === "stable"), [opportunities]);
  const xlmOpps = useMemo(() => opportunities.filter((o) => o.exposure === "xlm"), [opportunities]);
  const poolVaultOpps = useMemo(() => opportunities.filter((o) => o.kind === "Vault" || o.kind === "Pool"), [opportunities]);

  const topYieldPct = useMemo(() => {
    let best = 0;
    for (const o of opportunities) {
      if (o.apyPct != null && o.tvlUsd >= 10_000 && o.apyPct <= 250 && o.apyPct > best) best = o.apyPct;
    }
    return best > 0 ? best : null;
  }, [opportunities]);

  const topAssets = useMemo(() => {
    const base = exposure === "all"
      ? assets
      : assets.filter((a) => {
          if (exposure === "stable") return a.cats.includes("stable");
          if (exposure === "rwa") return a.cats.includes("rwa");
          if (exposure === "xlm") return a.code.toUpperCase() === "XLM" || a.cats.includes("major");
          if (exposure === "btc") return a.code.toUpperCase().includes("BTC");
          return a.cats.includes("defi") || a.cats.includes("other");
        });
    return [...base].sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0)).slice(0, 8);
  }, [assets, exposure]);

  const scrollStrip = (dir: -1 | 1) => {
    stripRef.current?.scrollBy({ left: dir * 560, behavior: "smooth" });
  };

  return (
    <Box sx={{ width: "100%", display: "flex", flexDirection: "column", gap: "20px", pb: "3.5rem" }}>
      {/* 1. PORTALS MARKET EDITORIAL HERO */}
      <Box
        sx={{
          position: "relative",
          overflow: "hidden",
          borderRadius: "28px",
          backgroundColor: "#0F0F0F",
          border: "1px solid rgba(255,255,255,0.08)",
          p: { xs: "24px 20px", md: "38px 36px 28px" },
          backgroundImage:
            "radial-gradient(60% 90% at 92% 0%, rgba(117, 165, 255, 0.14) 0%, rgba(55, 174, 127, 0.05) 45%, rgba(15, 15, 15, 0) 78%)",
          display: "flex",
          flexDirection: "column",
          gap: "28px",
        }}
      >
        {/* Top headline + CTA */}
        <Box
          sx={{
            display: "flex",
            alignItems: { xs: "flex-start", md: "flex-end" },
            justifyContent: "space-between",
            flexDirection: { xs: "column", md: "row" },
            gap: "20px",
          }}
        >
          <Typography
            component="h1"
            sx={{
              fontSize: { xs: "30px", sm: "40px", md: "48px" },
              fontWeight: 600,
              letterSpacing: "-0.038em",
              lineHeight: 1.06,
              color: "#FFFFFF",
              maxWidth: "600px",
            }}
          >
            Every opportunity to earn on Stellar, in one place
          </Typography>

          {isConnected ? (
            <Box
              component={Link}
              href="/"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                height: "44px",
                px: "22px",
                borderRadius: "9999px",
                backgroundColor: "#FFFFFF",
                color: "#0A0A0A",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
                whiteSpace: "nowrap",
                flexShrink: 0,
                transition: "opacity 140ms ease",
                "&:hover": { opacity: 0.9 },
              }}
            >
              View portfolio
              <ArrowForwardRoundedIcon sx={{ fontSize: "16px" }} />
            </Box>
          ) : (
            <ButtonBase
              onClick={() => void openConnectModal()}
              sx={{
                height: "44px",
                px: "22px",
                borderRadius: "9999px",
                backgroundColor: "#FFFFFF",
                color: "#0A0A0A",
                fontSize: "14px",
                fontWeight: 600,
                whiteSpace: "nowrap",
                flexShrink: 0,
                transition: "opacity 140ms ease",
                "&:hover": { opacity: 0.9 },
              }}
            >
              Connect wallet
            </ButtonBase>
          )}
        </Box>

        {/* 3-Column DISCOVER / UNDERSTAND / ACT strip */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
            gap: "16px",
          }}
        >
          {[
            {
              tag: "DISCOVER",
              href: "/earn/vaults",
              icon: <SearchRoundedIcon sx={{ fontSize: "16px" }} />,
              lead: "Discover yield opportunities",
              sub: "across Stellar vaults, lending & pools.",
            },
            {
              tag: "UNDERSTAND",
              href: "/earn/lending&borrow",
              icon: <ShowChartRoundedIcon sx={{ fontSize: "16px" }} />,
              lead: "Understand any position",
              sub: "realized APY, TVL & on-chain flows.",
            },
            {
              tag: "ACT",
              href: "/trade/dex",
              icon: <BoltRoundedIcon sx={{ fontSize: "16px" }} />,
              lead: "Act in one transaction",
              sub: "swap or deposit from any Stellar token.",
            },
          ].map((f) => (
            <Box
              key={f.tag}
              component={Link}
              href={f.href}
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                p: "14px 16px",
                borderRadius: "16px",
                backgroundColor: "rgba(255,255,255,0.025)",
                border: "1px solid rgba(255,255,255,0.06)",
                textDecoration: "none",
                color: "inherit",
                transition: "background-color 140ms ease, border-color 140ms ease",
                "&:hover": { backgroundColor: "rgba(255,255,255,0.05)", borderColor: "rgba(255,255,255,0.12)" },
              }}
            >
              <Box
                sx={{
                  alignSelf: "flex-start",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  px: "7px",
                  py: "2px",
                  borderRadius: "5px",
                  backgroundColor: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  fontSize: "10.5px",
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  color: "rgba(255,255,255,0.72)",
                }}
              >
                {f.tag}
                <NorthEastRoundedIcon sx={{ fontSize: "11px", opacity: 0.7 }} />
              </Box>
              <Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "#FFFFFF" }}>
                  {f.icon}
                  <Typography sx={{ fontSize: "14.5px", fontWeight: 600, color: "#FFFFFF" }}>{f.lead}</Typography>
                </Box>
                <Typography sx={{ fontSize: "14px", color: "rgba(255,255,255,0.52)", mt: "2px" }}>{f.sub}</Typography>
              </Box>
            </Box>
          ))}
        </Box>

        {/* Bottom live proof row: Live Stellar protocols + Network pulse metrics */}
        <Box
          sx={{
            pt: "20px",
            borderTop: "1px solid rgba(255,255,255,0.07)",
            display: "grid",
            gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr" },
            gap: "20px",
            alignItems: "center",
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: "12px", minWidth: 0 }}>
            <Box sx={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
              <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                {FEATURED_PROTOCOLS.length} integrated Stellar protocols
              </Typography>
              <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.48)" }}>
                · {opportunities.length > 0 ? `${opportunities.length} live yield opportunities` : "Loading live markets…"}
              </Typography>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              {FEATURED_PROTOCOLS.map((p) => (
                <Box
                  key={p.name}
                  component={Link}
                  href={p.href}
                  title={p.name}
                  sx={{
                    width: "30px",
                    height: "30px",
                    borderRadius: "50%",
                    overflow: "hidden",
                    border: "1px solid rgba(255,255,255,0.12)",
                    backgroundColor: "#141414",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "transform 130ms ease, border-color 130ms ease",
                    "&:hover": { transform: "scale(1.1)", borderColor: "rgba(255,255,255,0.32)" },
                  }}
                >
                  <Box component="img" src={p.logo} alt={p.name} sx={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </Box>
              ))}
            </Box>
          </Box>

          {/* Right live Stellar metrics strip */}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(4, minmax(0, 1fr))" },
              gap: "10px",
            }}
          >
            {[
              { label: "Stellar TVL", value: overview?.tvl ? compactUsd(overview.tvl.current) : "—", color: "#FFFFFF" },
              { label: "Stablecoins", value: overview?.stablecoinsUsd ? compactUsd(overview.stablecoinsUsd) : "—", color: "#FFFFFF" },
              { label: "Top Yield", value: topYieldPct != null ? `${topYieldPct.toFixed(2)}%` : "—", color: GREEN },
              { label: "24h Txns", value: overview?.day ? compactNum(overview.day.transactions) : "—", color: "#FFFFFF" },
            ].map((stat) => (
              <Box
                key={stat.label}
                sx={{
                  p: "10px 12px",
                  borderRadius: "14px",
                  backgroundColor: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.48)" }}>{stat.label}</Typography>
                {ovLoading && stat.value === "—" ? (
                  <Skeleton variant="rounded" width="4rem" height="1.25rem" sx={{ mt: "4px" }} />
                ) : (
                  <Typography sx={{ fontSize: "16px", fontWeight: 600, color: stat.color, fontVariantNumeric: "tabular-nums", mt: "2px" }}>
                    {stat.value}
                  </Typography>
                )}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      {/* 2. PORTALS BROWSE DIRECTORY BAR (Asset types | Exposure | Directories) */}
      <Box
        sx={{
          borderRadius: "24px",
          backgroundColor: "#0F0F0F",
          border: "1px solid rgba(255,255,255,0.08)",
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "1.65fr 1.1fr 0.8fr" },
          overflow: "hidden",
        }}
      >
        {/* Asset types */}
        <Box sx={{ p: "16px 18px", borderRight: { lg: "1px solid rgba(255,255,255,0.07)" }, borderBottom: { xs: "1px solid rgba(255,255,255,0.07)", lg: "none" } }}>
          <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.48)", mb: "10px" }}>
            Asset types
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" }, gap: "8px" }}>
            {[
              { label: "Vaults", href: "/earn/vaults", icon: <SavingsOutlinedIcon sx={{ fontSize: "15px" }} /> },
              { label: "Lending", href: "/earn/lending&borrow", icon: <AccountBalanceOutlinedIcon sx={{ fontSize: "15px" }} /> },
              { label: "Pools", href: "/earn/pools", icon: <WaterOutlinedIcon sx={{ fontSize: "15px" }} /> },
              { label: "Perps", href: "/trade/perps", icon: <ShowChartRoundedIcon sx={{ fontSize: "15px" }} /> },
              { label: "Swap", href: "/trade/dex", icon: <SwapHorizRoundedIcon sx={{ fontSize: "15px" }} /> },
              { label: "Bridge", href: "/bridge", icon: <CurrencyExchangeRoundedIcon sx={{ fontSize: "15px" }} /> },
            ].map((item) => (
              <Box
                key={item.label}
                component={Link}
                href={item.href}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  px: "12px",
                  py: "9px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(255,255,255,0.025)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  textDecoration: "none",
                  color: "#FFFFFF",
                  fontSize: "13.5px",
                  fontWeight: 500,
                  transition: "all 130ms ease",
                  "&:hover": { backgroundColor: "rgba(255,255,255,0.06)", borderColor: "rgba(255,255,255,0.14)" },
                }}
              >
                <span>{item.label}</span>
                <Box sx={{ color: "rgba(255,255,255,0.52)", display: "inline-flex" }}>{item.icon}</Box>
              </Box>
            ))}
          </Box>
        </Box>

        {/* Exposure filters (interactive live filter for cards & leaderboards) */}
        <Box sx={{ p: "16px 18px", borderRight: { lg: "1px solid rgba(255,255,255,0.07)" }, borderBottom: { xs: "1px solid rgba(255,255,255,0.07)", lg: "none" } }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: "10px" }}>
            <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.48)" }}>
              Exposure
            </Typography>
            {exposure !== "all" && (
              <ButtonBase
                onClick={() => setExposure("all")}
                sx={{ fontSize: "11.5px", fontWeight: 600, color: BLUE, "&:hover": { textDecoration: "underline" } }}
              >
                Reset
              </ButtonBase>
            )}
          </Box>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
            {([
              { id: "stable", label: "Stablecoins", icon: <PaidOutlinedIcon sx={{ fontSize: "15px", color: BLUE }} /> },
              { id: "xlm", label: "XLM", icon: <TokenOutlinedIcon sx={{ fontSize: "15px", color: GREEN }} /> },
              { id: "rwa", label: "RWA", icon: <LayersOutlinedIcon sx={{ fontSize: "15px", color: "#E8925C" }} /> },
              { id: "alts", label: "DeFi & Alts", icon: <PercentRoundedIcon sx={{ fontSize: "15px", color: "rgba(255,255,255,0.68)" }} /> },
            ] as const).map((ex) => {
              const active = exposure === ex.id;
              return (
                <ButtonBase
                  key={ex.id}
                  onClick={() => setExposure((prev) => (prev === ex.id ? "all" : ex.id))}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    px: "12px",
                    py: "9px",
                    borderRadius: "12px",
                    backgroundColor: active ? "#191815" : "rgba(255,255,255,0.025)",
                    border: active ? `1px solid ${BLUE}` : "1px solid rgba(255,255,255,0.06)",
                    color: "#FFFFFF",
                    fontSize: "13.5px",
                    fontWeight: active ? 600 : 500,
                    transition: "all 130ms ease",
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.06)" },
                  }}
                >
                  <span>{ex.label}</span>
                  <Box sx={{ display: "inline-flex" }}>{ex.icon}</Box>
                </ButtonBase>
              );
            })}
          </Box>
        </Box>

        {/* Directories */}
        <Box sx={{ p: "16px 18px" }}>
          <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.48)", mb: "10px" }}>
            Directories
          </Typography>
          <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[
              { label: "All Vaults", href: "/earn/vaults" },
              { label: "All Lending", href: "/earn/lending&borrow" },
            ].map((d) => (
              <Box
                key={d.label}
                component={Link}
                href={d.href}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  px: "12px",
                  py: "9px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(255,255,255,0.025)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  textDecoration: "none",
                  color: "#FFFFFF",
                  fontSize: "13.5px",
                  fontWeight: 500,
                  transition: "all 130ms ease",
                  "&:hover": { backgroundColor: "rgba(255,255,255,0.06)", borderColor: "rgba(255,255,255,0.14)" },
                }}
              >
                <span>{d.label}</span>
                <ArrowForwardRoundedIcon sx={{ fontSize: "15px", color: "rgba(255,255,255,0.52)" }} />
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      {/* 3. THREE BENCHMARK RATE CARDS (Portals ETH Staking / Stablecoin / BTC Rates style) */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
          gap: "12px",
        }}
      >
        <BenchmarkRateCard title="Stablecoin Rates" items={stableOpps} loading={oppLoading} />
        <BenchmarkRateCard title="XLM Yield Rates" items={xlmOpps} loading={oppLoading} />
        <BenchmarkRateCard title="Vault & Pool Rates" items={poolVaultOpps} loading={oppLoading} />
      </Box>

      {/* 4. TRENDING / ALL OPPORTUNITIES HORIZONTAL STRIP */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "14px", mt: "4px" }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <Box sx={{ display: "inline-flex", alignItems: "baseline", gap: "18px" }}>
            <ButtonBase
              onClick={() => setStripMode("trending")}
              sx={{
                fontSize: { xs: "22px", sm: "26px" },
                fontWeight: 600,
                letterSpacing: "-0.03em",
                color: stripMode === "trending" ? "#FFFFFF" : "rgba(255,255,255,0.34)",
                transition: "color 140ms ease",
                "&:hover": { color: "#FFFFFF" },
              }}
            >
              Trending
            </ButtonBase>
            <ButtonBase
              onClick={() => setStripMode("all")}
              sx={{
                fontSize: { xs: "22px", sm: "26px" },
                fontWeight: 600,
                letterSpacing: "-0.03em",
                color: stripMode === "all" ? "#FFFFFF" : "rgba(255,255,255,0.34)",
                transition: "color 140ms ease",
                "&:hover": { color: "#FFFFFF" },
              }}
            >
              All opportunities
            </ButtonBase>
          </Box>

          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <ButtonBase
              onClick={() => scrollStrip(-1)}
              aria-label="Scroll opportunities left"
              sx={{
                width: "32px",
                height: "32px",
                borderRadius: "9999px",
                backgroundColor: "#0F0F0F",
                border: "1px solid rgba(255,255,255,0.10)",
                color: "rgba(255,255,255,0.72)",
                "&:hover": { color: "#FFFFFF", borderColor: "rgba(255,255,255,0.22)" },
              }}
            >
              <ChevronLeftRoundedIcon sx={{ fontSize: "18px" }} />
            </ButtonBase>
            <ButtonBase
              onClick={() => scrollStrip(1)}
              aria-label="Scroll opportunities right"
              sx={{
                width: "32px",
                height: "32px",
                borderRadius: "9999px",
                backgroundColor: "#0F0F0F",
                border: "1px solid rgba(255,255,255,0.10)",
                color: "rgba(255,255,255,0.72)",
                "&:hover": { color: "#FFFFFF", borderColor: "rgba(255,255,255,0.22)" },
              }}
            >
              <ChevronRightRoundedIcon sx={{ fontSize: "18px" }} />
            </ButtonBase>
            <Box
              component={Link}
              href="/earn/vaults"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                height: "32px",
                px: "14px",
                borderRadius: "9999px",
                backgroundColor: "#0F0F0F",
                border: "1px solid rgba(255,255,255,0.10)",
                textDecoration: "none",
                color: "#FFFFFF",
                fontSize: "12.5px",
                fontWeight: 500,
                transition: "border-color 140ms ease",
                "&:hover": { borderColor: "rgba(255,255,255,0.24)" },
              }}
            >
              All vaults
              <ArrowForwardRoundedIcon sx={{ fontSize: "14px" }} />
            </Box>
          </Box>
        </Box>

        <Box
          ref={stripRef}
          sx={{
            display: "flex",
            gap: "12px",
            overflowX: "auto",
            pb: "4px",
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          {oppLoading ? (
            Array.from({ length: 4 }, (_, i) => (
              <Box
                key={i}
                sx={{
                  flex: "0 0 272px",
                  height: "204px",
                  borderRadius: "20px",
                  backgroundColor: "#0F0F0F",
                  border: "1px solid rgba(255,255,255,0.08)",
                  p: "16px",
                }}
              >
                <Skeleton variant="rounded" height="100%" />
              </Box>
            ))
          ) : trendingOpps.length > 0 ? (
            trendingOpps.map((opp) => <OpportunityCard key={opp.id} opp={opp} />)
          ) : (
            <Box
              sx={{
                width: "100%",
                p: "24px",
                borderRadius: "20px",
                backgroundColor: "#0F0F0F",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "rgba(255,255,255,0.58)",
                fontSize: "14px",
              }}
            >
              No live opportunities match this exposure filter yet.{" "}
              <ButtonBase onClick={() => setExposure("all")} sx={{ color: BLUE, fontWeight: 600 }}>
                Show all
              </ButtonBase>
            </Box>
          )}
        </Box>
      </Box>

      {/* 5. RANKED LEADERBOARDS (Yield Momentum + Most Deposited) */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", xl: "repeat(2, minmax(0, 1fr))" },
          gap: "16px",
        }}
      >
        <OpportunityLeaderboard
          title="Yield Momentum"
          subtitle="Top Stellar opportunities by live APY"
          href="/earn/vaults"
          items={yieldMomentum}
          loading={oppLoading}
          primaryCol="apy"
        />
        <OpportunityLeaderboard
          title="Most Deposited"
          subtitle="Largest Stellar vaults, lending markets & pools by TVL"
          href="/earn/lending&borrow"
          items={mostDeposited}
          loading={oppLoading}
          primaryCol="tvl"
        />
      </Box>

      {/* 6. LIVE STELLAR TOKENS TABLE */}
      <Box
        sx={{
          borderRadius: "24px",
          backgroundColor: "#0F0F0F",
          border: "1px solid rgba(255,255,255,0.08)",
          p: { xs: "16px", sm: "22px" },
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
          <Box>
            <Typography sx={{ fontSize: "20px", fontWeight: 600, letterSpacing: "-0.025em", color: "#FFFFFF", lineHeight: 1.2 }}>
              Stellar Markets
            </Typography>
            <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.48)", mt: "2px" }}>
              Live token prices, 7D trends & market caps across Stellar
            </Typography>
          </Box>
          <Box
            component={Link}
            href="/trade/dex"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "32px",
              px: "14px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.09)",
              textDecoration: "none",
              color: "#FFFFFF",
              fontSize: "12.5px",
              fontWeight: 500,
              "&:hover": { backgroundColor: "rgba(255,255,255,0.08)" },
            }}
          >
            Swap tokens
            <ArrowForwardRoundedIcon sx={{ fontSize: "14px" }} />
          </Box>
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "24px minmax(0, 1.3fr) 96px 96px 86px 104px",
            gap: "12px",
            px: "8px",
            pt: "4px",
            fontSize: "11.5px",
            fontWeight: 500,
            color: "rgba(255,255,255,0.42)",
            "@media (max-width: 48rem)": {
              gridTemplateColumns: "20px minmax(0, 1fr) 86px 76px",
            },
          }}
        >
          <span />
          <span>Asset</span>
          <Box component="span" sx={{ display: { xs: "none", md: "block" } }}>7D Trend</Box>
          <span style={{ textAlign: "right" }}>Price</span>
          <span style={{ textAlign: "right" }}>24h</span>
          <Box component="span" sx={{ textAlign: "right", display: { xs: "none", md: "block" } }}>Market Cap</Box>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column" }}>
          {assetsLoading
            ? Array.from({ length: 6 }, (_, i) => (
                <Box key={i} sx={{ py: "10px", px: "8px", borderTop: i > 0 ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
                  <Skeleton variant="rounded" height="2rem" />
                </Box>
              ))
            : topAssets.map((a, idx) => (
                <Box
                  key={a.id}
                  component={Link}
                  href={assetHref(a)}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "24px minmax(0, 1.3fr) 96px 96px 86px 104px",
                    gap: "12px",
                    alignItems: "center",
                    px: "8px",
                    py: "11px",
                    borderTop: idx > 0 ? "1px solid rgba(255,255,255,0.05)" : "none",
                    borderRadius: "10px",
                    textDecoration: "none",
                    color: "inherit",
                    transition: "background-color 130ms ease",
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.035)" },
                    "@media (max-width: 48rem)": {
                      gridTemplateColumns: "20px minmax(0, 1fr) 86px 76px",
                    },
                  }}
                >
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.38)", fontVariantNumeric: "tabular-nums" }}>
                    {idx + 1}
                  </Typography>

                  <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                    <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} size="28px" />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2 }}>
                        {a.name}
                      </Typography>
                      <Typography noWrap sx={{ fontSize: "12px", color: "rgba(255,255,255,0.48)", lineHeight: 1.3 }}>
                        {a.code}
                      </Typography>
                    </Box>
                  </Box>

                  <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center" }}>
                    <Sparkline values={a.spark} />
                  </Box>

                  <Typography sx={{ textAlign: "right", fontSize: "14px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                    {priceText(a.price)}
                  </Typography>

                  <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                    {a.change24h != null ? (
                      <DeltaChip value={a.change24h} suffix="%" />
                    ) : (
                      <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.42)" }}>—</Typography>
                    )}
                  </Box>

                  <Typography
                    sx={{
                      textAlign: "right",
                      fontSize: "13.5px",
                      fontWeight: 500,
                      color: "rgba(255,255,255,0.78)",
                      fontVariantNumeric: "tabular-nums",
                      display: { xs: "none", md: "block" },
                    }}
                  >
                    {compactUsd(a.marketCap)}
                  </Typography>
                </Box>
              ))}
        </Box>
      </Box>
    </Box>
  );
}
