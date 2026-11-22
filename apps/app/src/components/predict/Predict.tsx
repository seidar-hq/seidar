"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import PublicOffRoundedIcon from "@mui/icons-material/PublicOffRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import Shimmer from "@/components/common/Shimmer";
import { formatUsd } from "@/lib/format";
import { useWallet } from "@/wallet/WalletContext";
import { FastCryptoStrip } from "./FastCryptoStrip";
import { MarketCard } from "./MarketCard";
import { MarketDetailView } from "./MarketDetailView";
import { PredictPositionsPanel } from "./PredictPositionsPanel";
import { SpotlightHero } from "./SpotlightHero";
import {
  useFastCryptoMarkets,
  usePredictEvent,
  usePredictGeoblock,
  usePredictMarkets,
  usePredictPortfolio,
  type FastRound,
  type PredictEvent,
} from "./usePredict";

const CATEGORIES = [
  { id: "all", label: "Trending" },
  { id: "crypto", label: "Crypto" },
  { id: "politics", label: "Politics" },
  { id: "sports", label: "Sports" },
  { id: "finance", label: "Macro & Finance" },
  { id: "tech", label: "Tech & AI" },
  { id: "pop-culture", label: "Culture" },
] as const;

const SORTS: Array<{ id: "volume24hr" | "volume" | "liquidity" | "endDate"; label: string }> = [
  { id: "volume24hr", label: "24h Volume" },
  { id: "volume", label: "Total Volume" },
  { id: "liquidity", label: "Liquidity" },
  { id: "endDate", label: "Ending Soon" },
];

function PredictInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventSlug = searchParams.get("event");
  const { activeWallet, isConnected } = useWallet();
  const address = activeWallet?.address ?? null;

  const [view, setView] = useState<"markets" | "positions">("markets");
  const [category, setCategory] = useState<string>("all");
  const [sort, setSort] = useState<"volume24hr" | "volume" | "liquidity" | "endDate">("volume24hr");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [initialOutcome, setInitialOutcome] = useState<0 | 1>(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchInput.trim()), 280);
    return () => clearTimeout(t);
  }, [searchInput]);

  const geo = usePredictGeoblock();
  const { events, loading: mktsLoading } = usePredictMarkets({ category, q: debouncedQ, sort });
  const { rounds, loading: fastLoading } = useFastCryptoMarkets();
  const { portfolio, loading: posLoading, refresh: refreshPortfolio } = usePredictPortfolio(address);
  const { event: detailEvent, book, history, loading: detailLoading, error: detailError } = usePredictEvent(
    eventSlug,
    null,
  );

  const openEvent = (slug: string, marketId?: string, outcomeIdx: 0 | 1 = 0) => {
    setSelectedMarketId(marketId ?? null);
    setInitialOutcome(outcomeIdx);
    router.push(`/trade-swap/predict?event=${encodeURIComponent(slug)}`);
  };

  const closeEvent = () => {
    setSelectedMarketId(null);
    setInitialOutcome(0);
    router.push("/trade-swap/predict");
  };

  const handleQuickOutcome = (ev: PredictEvent, outcomeIdx: 0 | 1) => {
    openEvent(ev.slug, ev.primaryMarket?.id, outcomeIdx);
  };

  const handleSelectRound = (round: FastRound, outcomeIdx: 0 | 1 = 0) => {
    openEvent(round.slug, round.marketId, outcomeIdx);
  };

  const claimableCount = portfolio.claimable.length;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1.375rem", pb: "3rem" }}>
      {/* Top Workspace Bar */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
          flexWrap: "wrap",
          p: "0.875rem 1.25rem",
          borderRadius: "1.125rem",
          background: "linear-gradient(90deg, rgba(26,28,34,0.98) 0%, rgba(22,26,38,0.95) 100%)",
          border: "0.0625rem solid rgba(255,255,255,0.08)",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", flexWrap: "wrap" }}>
          <Typography sx={{ fontSize: "1.25rem", fontWeight: 800, color: "#F8FAFC", letterSpacing: "-0.02em" }}>
            Predict
          </Typography>
          <Typography
            sx={{
              fontSize: "0.75rem",
              fontWeight: 700,
              px: "0.55rem",
              py: "0.1875rem",
              borderRadius: "999rem",
              backgroundColor: "rgba(52,108,255,0.16)",
              color: "#93C5FD",
            }}
          >
            Polymarket on Stellar
          </Typography>
          <Box
            sx={{
              display: "inline-flex",
              p: "0.2rem",
              borderRadius: "999rem",
              backgroundColor: "rgba(0,0,0,0.3)",
              border: "0.0625rem solid rgba(255,255,255,0.06)",
            }}
          >
            <ButtonBase
              onClick={() => {
                setView("markets");
                if (eventSlug) closeEvent();
              }}
              sx={{
                px: "0.875rem",
                height: "2rem",
                borderRadius: "999rem",
                fontSize: "0.8125rem",
                fontWeight: 700,
                color: view === "markets" ? "#FFFFFF" : "#9CA3AF",
                backgroundColor: view === "markets" ? "#346CFF" : "transparent",
                transition: "all 180ms ease",
              }}
            >
              Markets
            </ButtonBase>
            <ButtonBase
              onClick={() => {
                setView("positions");
                if (eventSlug) closeEvent();
              }}
              sx={{
                px: "0.875rem",
                height: "2rem",
                borderRadius: "999rem",
                fontSize: "0.8125rem",
                fontWeight: 700,
                gap: "0.375rem",
                color: view === "positions" ? "#FFFFFF" : "#9CA3AF",
                backgroundColor: view === "positions" ? "#346CFF" : "transparent",
                transition: "all 180ms ease",
              }}
            >
              My Positions
              {portfolio.open.length + claimableCount > 0 && (
                <Box
                  component="span"
                  sx={{
                    px: "0.4rem",
                    py: "0.0625rem",
                    borderRadius: "999rem",
                    fontSize: "0.6875rem",
                    backgroundColor: claimableCount > 0 ? "#10B981" : "rgba(255,255,255,0.16)",
                    color: "#FFFFFF",
                  }}
                >
                  {portfolio.open.length + claimableCount}
                </Box>
              )}
            </ButtonBase>
          </Box>
        </Box>

        {isConnected && (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", flexWrap: "wrap" }}>
            <Box
              onClick={() => {
                if (eventSlug) closeEvent();
                setView("positions");
              }}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "0.45rem",
                px: "0.75rem",
                height: "2.125rem",
                borderRadius: "999rem",
                backgroundColor: "rgba(16,185,129,0.12)",
                border: "0.0625rem solid rgba(16,185,129,0.32)",
                cursor: "pointer",
              }}
            >
              <BoltRoundedIcon sx={{ fontSize: "1rem", color: "#34D399" }} />
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#A7F3D0" }}>
                Credit {formatUsd(portfolio.cash.totalCashUsd)}
              </Typography>
            </Box>
            {portfolio.totals.claimableUsd > 0 && (
              <ButtonBase
                onClick={() => {
                  if (eventSlug) closeEvent();
                  setView("positions");
                }}
                sx={{
                  px: "0.875rem",
                  height: "2.125rem",
                  borderRadius: "999rem",
                  backgroundColor: "#10B981",
                  color: "#FFFFFF",
                  fontSize: "0.8125rem",
                  fontWeight: 800,
                }}
              >
                Claim {formatUsd(portfolio.totals.claimableUsd)}
              </ButtonBase>
            )}
          </Box>
        )}
      </Box>

      {geo.blocked && (
        <Alert
          severity="warning"
          icon={<PublicOffRoundedIcon />}
          sx={{ borderRadius: "1rem", backgroundColor: "rgba(245,158,11,0.1)", color: "#FDE68A" }}
        >
          Polymarket order placement is unavailable in your detected region{geo.country ? ` (${geo.country})` : ""}. You can browse live odds and claim or withdraw existing positions normally.
        </Alert>
      )}

      {/* Detailed Event View (?event=<slug>) */}
      {eventSlug ? (
        detailLoading ? (
          <Box sx={{ py: "5rem", display: "flex", justifyContent: "center" }}>
            <CircularProgress />
          </Box>
        ) : detailError || !detailEvent ? (
          <Alert
            severity="error"
            action={
              <ButtonBase onClick={closeEvent} sx={{ px: "0.75rem", fontWeight: 700 }}>
                Back
              </ButtonBase>
            }
          >
            {detailError || "Market could not be loaded."}
          </Alert>
        ) : (
          <MarketDetailView
            event={detailEvent}
            book={book}
            initialHistory={history}
            selectedMarketId={selectedMarketId}
            initialOutcomeIdx={initialOutcome}
            portfolio={portfolio}
            geoblocked={geo.blocked}
            onBack={closeEvent}
            onSelectMarket={(m, out = 0) => {
              setSelectedMarketId(m.id);
              setInitialOutcome(out);
            }}
            onRefreshPortfolio={refreshPortfolio}
          />
        )
      ) : view === "positions" ? (
        <PredictPositionsPanel
          portfolio={portfolio}
          loading={posLoading}
          onSelectEvent={(slug) => openEvent(slug)}
          onRefresh={refreshPortfolio}
        />
      ) : (
        <>
          {/* Spotlight Hero Banner */}
          {events.length > 0 && !debouncedQ && (
            <SpotlightHero
              events={events}
              onSelectEvent={(slug) => openEvent(slug)}
              onQuickOutcome={handleQuickOutcome}
            />
          )}

          {/* Fast 5m / 15m Crypto Rounds */}
          {!debouncedQ && (
            <FastCryptoStrip rounds={rounds} loading={fastLoading} onSelectRound={handleSelectRound} />
          )}

          {/* Category + Search + Sort Filter Toolbar */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
              flexWrap: "wrap",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexWrap: "wrap" }}>
              {CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <ButtonBase
                    key={c.id}
                    onClick={() => setCategory(c.id)}
                    sx={{
                      px: "0.875rem",
                      height: "2.125rem",
                      borderRadius: "999rem",
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                      color: active ? "#FFFFFF" : "#9CA3AF",
                      backgroundColor: active ? "#346CFF" : "#1A1C22",
                      border: `0.0625rem solid ${active ? "#346CFF" : "rgba(255,255,255,0.08)"}`,
                      transition: "all 180ms ease",
                      "&:hover": { color: "#FFFFFF", borderColor: "rgba(52,108,255,0.45)" },
                    }}
                  >
                    {c.label}
                  </ButtonBase>
                );
              })}
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  px: "0.875rem",
                  height: "2.25rem",
                  borderRadius: "999rem",
                  backgroundColor: "#1A1C22",
                  border: "0.0625rem solid rgba(255,255,255,0.09)",
                  width: { xs: "100%", sm: "15.5rem" },
                }}
              >
                <SearchRoundedIcon sx={{ fontSize: "1.1rem", color: "#9CA3AF" }} />
                <InputBase
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search markets…"
                  sx={{ flex: 1, fontSize: "0.8125rem", color: "#F8FAFC" }}
                />
              </Box>

              <Box sx={{ display: "inline-flex", gap: "0.25rem", p: "0.2rem", borderRadius: "999rem", backgroundColor: "#1A1C22", border: "0.0625rem solid rgba(255,255,255,0.08)" }}>
                {SORTS.map((s) => (
                  <ButtonBase
                    key={s.id}
                    onClick={() => setSort(s.id)}
                    sx={{
                      px: "0.625rem",
                      height: "1.875rem",
                      borderRadius: "999rem",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                      color: sort === s.id ? "#FFFFFF" : "#9CA3AF",
                      backgroundColor: sort === s.id ? "rgba(255,255,255,0.12)" : "transparent",
                    }}
                  >
                    {s.label}
                  </ButtonBase>
                ))}
              </Box>
            </Box>
          </Box>

          {/* Markets Grid */}
          {mktsLoading && events.length === 0 ? (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <Box key={i} sx={{ borderRadius: "1.125rem", overflow: "hidden" }}>
                  <Shimmer on width="100%" height="13.5rem" />
                </Box>
              ))}
            </Box>
          ) : events.length === 0 ? (
            <Box
              sx={{
                p: "3rem 1.5rem",
                borderRadius: "1.25rem",
                backgroundColor: "#1A1C22",
                border: "0.0625rem solid rgba(255,255,255,0.08)",
                textAlign: "center",
              }}
            >
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "#E5E7EB" }}>
                No matching markets right now
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", color: "#9CA3AF", mt: "0.35rem" }}>
                Try switching categories or clearing your search query.
              </Typography>
            </Box>
          ) : (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
              {events.map((ev) => (
                <MarketCard
                  key={ev.id}
                  event={ev}
                  onSelect={(slug, marketId) => openEvent(slug, marketId, 0)}
                  onQuickOutcome={handleQuickOutcome}
                />
              ))}
            </Box>
          )}
        </>
      )}
    </Box>
  );
}

export default function Predict() {
  return (
    <Suspense
      fallback={
        <Box sx={{ py: "4rem", display: "flex", justifyContent: "center" }}>
          <CircularProgress />
        </Box>
      }
    >
      <PredictInner />
    </Suspense>
  );
}
