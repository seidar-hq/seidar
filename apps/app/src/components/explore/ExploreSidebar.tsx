"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import NorthEastRoundedIcon from "@mui/icons-material/NorthEastRounded";
import SouthEastRoundedIcon from "@mui/icons-material/SouthEastRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import { compactNum, compactUsd, useMarketOverview } from "@/components/market/marketData";
import { useVaultList } from "@/components/earn/vaultData";
import { useLendMarkets } from "@/components/earn/lendData";
import { NEWS_FEED_URL, X_URL } from "@/lib/links";
import { PREDICT_ENABLED } from "@/lib/features";

const UP = "#01BA64";
const DOWN = "#FF383C";
const BLUE = "#346CFF";

type NewsItem = { title: string; link: string; pubDate?: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(raw?: string): string | null {
  if (!raw) return null;
  let d = new Date(raw);
  if (Number.isNaN(d.getTime())) d = new Date(raw.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function useExploreNews() {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setFailed(false);
      for (const wait of [0, 1500]) {
        if (cancelled) return;
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try {
          const res = await fetch(NEWS_FEED_URL, { cache: "no-store" });
          if (!res.ok) throw new Error(`news ${res.status}`);
          const json = await res.json();
          const list: NewsItem[] = (json?.items ?? []).map((n: NewsItem) => ({
            title: n.title,
            link: n.link,
            pubDate: n.pubDate,
          }));
          if (!cancelled) {
            setItems(list);
            setLoading(false);
            setFailed(false);
          }
          return;
        } catch {
          // retry once
        }
      }
      if (!cancelled) {
        setFailed(true);
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { items, loading, failed, retry: () => setAttempt((n) => n + 1) };
}

function MetricTile({
  label,
  value,
  delta,
  valueColor = "common.black",
  loading,
}: {
  label: string;
  value: string;
  delta?: number | null;
  valueColor?: string;
  loading?: boolean;
}) {
  const hasDelta = delta != null && Number.isFinite(delta) && Math.abs(delta) >= 0.01;
  const up = (delta ?? 0) > 0;
  const Icon = up ? NorthEastRoundedIcon : SouthEastRoundedIcon;
  return (
    <Box
      sx={{
        p: "0.75rem",
        borderRadius: "0.75rem",
        bgcolor: "surfaceBg.softInset",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "flex",
        flexDirection: "column",
        gap: "0.25rem",
        minWidth: 0,
      }}
    >
      <Typography sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.2 }}>{label}</Typography>
      {loading ? (
        <Skeleton variant="rounded" width="65%" height="1.25rem" sx={{ mt: "0.1rem" }} />
      ) : (
        <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.35rem", flexWrap: "wrap" }}>
          <Typography
            sx={{
              fontSize: "1rem",
              fontWeight: 700,
              color: valueColor,
              lineHeight: 1.2,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {value}
          </Typography>
          {hasDelta && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                fontSize: "0.75rem",
                fontWeight: 600,
                color: up ? UP : DOWN,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <Icon sx={{ fontSize: "0.8rem" }} />
              {Math.abs(delta!).toFixed(1)}%
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}

/**
 * Right-column top card (paired beside HeroCarousel): live Stellar DeFi pulse + quick jump CTAs.
 */
function StellarPulseCard() {
  const { overview, loading: ovLoading } = useMarketOverview();
  const { rows: vaults, loading: vLoading } = useVaultList();
  const { markets: lendMarkets, loading: lLoading } = useLendMarkets();

  const topYield = useMemo(() => {
    let best = 0;
    for (const v of vaults) {
      if (!v.paused && v.apyPct != null && v.tvlUsd >= 10_000 && v.apyPct > best) best = v.apyPct;
    }
    for (const m of lendMarkets) {
      if ((m.status == null || m.status <= 1) && m.supplyApy != null && m.suppliedUsd >= 10_000 && m.supplyApy > best) {
        best = m.supplyApy;
      }
    }
    return best > 0 ? best : null;
  }, [vaults, lendMarkets]);

  const yieldLoading = vLoading && lLoading && topYield == null;

  return (
    <Box
      sx={{
        borderRadius: "1.25rem",
        bgcolor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        p: "1.25rem",
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Box
          sx={{
            width: "2.125rem",
            height: "2.125rem",
            borderRadius: "0.625rem",
            bgcolor: "rgba(52, 108, 255, 0.14)",
            color: BLUE,
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
            mt: "0.05rem",
          }}
        >
          <BoltRoundedIcon sx={{ fontSize: "1.2rem" }} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.96875rem", fontWeight: 700, color: "common.black", lineHeight: 1.25 }}>
            Stellar Pulse
          </Typography>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", lineHeight: 1.4, mt: "0.2rem" }}>
            Live liquidity, top yields and on-chain activity across Stellar.
          </Typography>
        </Box>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
        <MetricTile
          label="Stellar TVL"
          value={compactUsd(overview?.tvl?.current)}
          delta={overview?.tvl?.change1d}
          loading={ovLoading}
        />
        <MetricTile
          label="Stablecoins"
          value={compactUsd(overview?.stablecoinsUsd)}
          loading={ovLoading}
        />
        <MetricTile
          label="Top Earn APY"
          value={topYield != null ? `${topYield.toFixed(1)}%` : "—"}
          valueColor={topYield != null ? UP : "common.black"}
          loading={yieldLoading}
        />
        <MetricTile
          label="24h Network Txs"
          value={compactNum(overview?.day?.transactions)}
          loading={ovLoading}
        />
      </Box>

      <Box
        component={Link}
        href="/trade/dex"
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          py: "0.725rem",
          px: "1rem",
          borderRadius: "0.75rem",
          bgcolor: BLUE,
          color: "#FFFFFF",
          fontSize: "0.90625rem",
          fontWeight: 600,
          textDecoration: "none",
          transition: "background-color 150ms ease",
          "&:hover": { bgcolor: "#295CE6" },
        }}
      >
        Swap on Stellar
      </Box>

      {(() => {
        const quickLinks = [
          ...(PREDICT_ENABLED ? [{ label: "Predict", href: "/trade/predict" }] : []),
          { label: "Earn", href: "/earn/lending&borrow" },
          { label: "Perps", href: "/trade/perps" },
        ];
        return (
          <Box sx={{ display: "grid", gridTemplateColumns: `repeat(${quickLinks.length}, 1fr)`, gap: "0.45rem" }}>
            {quickLinks.map((item) => (
              <Box
                key={item.label}
                component={Link}
                href={item.href}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  py: "0.475rem",
                  borderRadius: "0.625rem",
                  bgcolor: "surfaceBg.softInset",
                  border: "0.0625rem solid",
                  borderColor: "border.main1000",
                  color: "rgba(255,255,255,0.85)",
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  textDecoration: "none",
                  transition: "background-color 150ms ease, color 150ms ease",
                  "&:hover": { bgcolor: "surfaceBg.softInsetStrong", color: "#FFFFFF" },
                }}
              >
                {item.label}
              </Box>
            ))}
          </Box>
        );
      })()}
    </Box>
  );
}

/**
 * Right-column bottom section: Live Stellar headlines + Follow on X + expandable "See all" button.
 */
function LiveNewsSection() {
  const { items, loading, failed, retry } = useExploreNews();
  const [expanded, setExpanded] = useState(false);

  const visible = useMemo(() => {
    const all = items ?? [];
    return expanded ? all.slice(0, 10) : all.slice(0, 4);
  }, [items, expanded]);

  const canExpand = (items?.length ?? 0) > 4;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Box
            sx={{
              width: "0.5rem",
              height: "0.5rem",
              borderRadius: "50%",
              bgcolor: UP,
              boxShadow: "0 0 0 3px rgba(1, 186, 100, 0.2)",
              flexShrink: 0,
            }}
          />
          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
            Live Stellar News
          </Typography>
        </Box>
        <Box
          component="a"
          href={X_URL}
          target="_blank"
          rel="noopener noreferrer"
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.3rem",
            px: "0.875rem",
            py: "0.375rem",
            borderRadius: "9999px",
            bgcolor: "#FFFFFF",
            color: "#0A0A0A",
            fontSize: "0.8125rem",
            fontWeight: 700,
            textDecoration: "none",
            whiteSpace: "nowrap",
            transition: "opacity 150ms ease",
            "&:hover": { opacity: 0.9 },
          }}
        >
          Follow on 𝕏
        </Box>
      </Box>

      {loading ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {[0, 1, 2, 3].map((i) => (
            <Box
              key={i}
              sx={{
                p: "0.75rem 0.875rem",
                borderRadius: "0.875rem",
                bgcolor: "surfaceBg.section",
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                display: "flex",
                flexDirection: "column",
                gap: "0.4rem",
              }}
            >
              <Skeleton variant="text" width="3.5rem" height="0.875rem" />
              <Skeleton variant="rounded" width="92%" height="1rem" />
              <Skeleton variant="rounded" width="68%" height="1rem" />
            </Box>
          ))}
        </Box>
      ) : failed ? (
        <Box
          sx={{
            p: "1.125rem",
            borderRadius: "0.875rem",
            bgcolor: "surfaceBg.section",
            border: "0.0625rem solid",
            borderColor: "border.main1000",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            Couldn&apos;t load Stellar headlines.
          </Typography>
          <ButtonBase
            onClick={retry}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.25rem",
              px: "0.75rem",
              py: "0.35rem",
              borderRadius: "9999px",
              bgcolor: "surfaceBg.softInset",
              border: "0.0625rem solid",
              borderColor: "border.main1000",
              color: "common.black",
              fontSize: "0.75rem",
              fontWeight: 600,
            }}
          >
            <RefreshRoundedIcon sx={{ fontSize: "0.9rem" }} />
            Retry
          </ButtonBase>
        </Box>
      ) : visible.length === 0 ? (
        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", py: "0.5rem" }}>
          No recent headlines right now.
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {visible.map((item, idx) => (
            <Box
              key={`${item.link}-${idx}`}
              component="a"
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              sx={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "0.625rem",
                p: "0.75rem 0.875rem",
                borderRadius: "0.875rem",
                bgcolor: "surfaceBg.section",
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                textDecoration: "none",
                transition: "background-color 150ms ease, border-color 150ms ease",
                "&:hover": {
                  bgcolor: "surfaceBg.softInset",
                  borderColor: "border.main900",
                },
              }}
            >
              <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                {item.pubDate && (
                  <Typography sx={{ fontSize: "0.71875rem", fontWeight: 500, color: "grey.200" }}>
                    {shortDate(item.pubDate)}
                  </Typography>
                )}
                <Typography
                  sx={{
                    fontSize: "0.84375rem",
                    fontWeight: 500,
                    color: "common.black",
                    lineHeight: 1.38,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                  }}
                >
                  {item.title}
                </Typography>
              </Box>
              <OpenInNewRoundedIcon sx={{ fontSize: "0.9rem", color: "grey.200", flexShrink: 0, mt: "0.15rem" }} />
            </Box>
          ))}
        </Box>
      )}

      {canExpand && (
        <ButtonBase
          onClick={() => setExpanded((v) => !v)}
          sx={{
            width: "100%",
            py: "0.625rem",
            borderRadius: "0.75rem",
            border: "0.0625rem solid",
            borderColor: "border.main900",
            bgcolor: "transparent",
            color: "common.black",
            fontSize: "0.84375rem",
            fontWeight: 600,
            transition: "background-color 150ms ease",
            "&:hover": { bgcolor: "rgba(255,255,255,0.04)" },
          }}
        >
          {expanded ? "Show less" : "See all"}
        </ButtonBase>
      )}
    </Box>
  );
}

export default function ExploreSidebar() {
  return (
    <Box
      component="aside"
      aria-label="Stellar Pulse and News"
      sx={{
        "@media (min-width: 54.3125rem)": {
          position: "sticky",
          top: "5.25rem",
        },
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        minWidth: 0,
      }}
    >
      <StellarPulseCard />
      <LiveNewsSection />
    </Box>
  );
}
