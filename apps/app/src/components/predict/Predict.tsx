"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import PublicOffRoundedIcon from "@mui/icons-material/PublicOffRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import { PredictPageSkeleton } from "@/components/layout/PageSkeletons";
import { useWallet } from "@/wallet/WalletContext";
import { CategoryMarketsHub, PredictScrollFooter, isHubCategory } from "./CategoryMarketsHub";
import { CryptoMarketsHub } from "./CryptoMarketsHub";
import { MarketCard } from "./MarketCard";
import { MarketDetailView } from "./MarketDetailView";
import { PREDICT_CATEGORIES, categoryFromPathname } from "./predictCategories";
import { PredictPositionsCard } from "./PredictPositionsCard";
import { PredictPositionsPanel } from "./PredictPositionsPanel";
import { MarketCardSkeleton, MarketDetailSkeleton, SpotlightHeroSkeleton } from "./PredictSkeletons";
import { SportsMarketsHub } from "./SportsMarketsHub";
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

function PredictInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const eventSlug = searchParams.get("event");
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;

  const [view, setView] = useState<"markets" | "positions">("markets");
  const category = categoryFromPathname(pathname);
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [initialOutcome, setInitialOutcome] = useState<0 | 1>(0);

  const activeCategoryLabel = PREDICT_CATEGORIES.find((c) => c.id === category)?.label ?? "Prediction";
  const geo = usePredictGeoblock();
  const {
    events,
    ready,
    loading: mktsLoading,
    loadingMore,
    hasMore,
    loadMore,
    failed: mktsFailed,
    retry: retryMarkets,
  } = usePredictMarkets({ category, q: "", sort: "volume24hr" });
  const { rounds, loading: fastLoading, refresh: refreshFast } = useFastCryptoMarkets();
  const { portfolio, loading: posLoading, refresh: refreshPortfolio } = usePredictPortfolio(address);
  const {
    event: detailEvent,
    book,
    history,
    histories,
    loading: detailLoading,
    error: detailError,
    refresh: refreshDetail,
  } = usePredictEvent(eventSlug, null);

  const openEvent = (slug: string, marketId?: string, outcomeIdx: 0 | 1 = 0) => {
    setSelectedMarketId(marketId ?? null);
    setInitialOutcome(outcomeIdx);
    router.push(`/trade/predict/${category}?event=${encodeURIComponent(slug)}`);
  };

  const closeEvent = () => {
    setSelectedMarketId(null);
    setInitialOutcome(0);
    router.push(`/trade/predict/${category}`);
  };

  const handleQuickOutcome = (ev: PredictEvent, outcomeIdx: 0 | 1) => {
    openEvent(ev.slug, ev.primaryMarket?.id, outcomeIdx);
  };

  const handleSelectRound = (round: FastRound, outcomeIdx: 0 | 1 = 0) => {
    openEvent(round.slug, round.marketId, outcomeIdx);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1.25rem", pb: "3rem" }}>
      {/* Sticky horizontal category bar pinned directly below the main navbar */}
      {!eventSlug && (
        <Box
          sx={{
            position: "sticky",
            top: { xs: "5rem", sm: "5.5rem" },
            zIndex: 40,
            mt: { xs: "-0.5rem", sm: "-1rem" },
            pt: { xs: "0.25rem", sm: "0.5rem" },
            mx: { xs: "-0.75rem", sm: "-1rem" },
            px: { xs: "0.75rem", sm: "1rem" },
            backgroundColor: "surfaceBg.main",
            display: "flex",
            alignItems: "center",
            gap: { xs: "1.125rem", sm: "1.5rem" },
            overflowX: "auto",
            borderBottom: "0.0625rem solid rgba(255,255,255,0.07)",
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          {PREDICT_CATEGORIES.map((c) => {
            const active = view === "markets" && category === c.id;
            return (
              <Box key={c.id} sx={{ display: "inline-flex", alignItems: "center", gap: { xs: "1.125rem", sm: "1.5rem" }, flexShrink: 0 }}>
                <ButtonBase
                  onClick={() => {
                    setView("markets");
                    const target = `/trade/predict/${c.id}`;
                    if (pathname !== target) router.push(target);
                  }}
                  sx={{
                    position: "relative",
                    height: "3rem",
                    px: "0.25rem",
                    gap: "0.4rem",
                    fontSize: { xs: "1rem", sm: "1.0625rem" },
                    fontWeight: active ? 700 : 600,
                    color: active ? "common.black" : "grey.200",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    transition: "color 160ms ease",
                    "&:hover": { color: "common.black" },
                    "&::after": active
                      ? {
                          content: '""',
                          position: "absolute",
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: "0.15rem",
                          backgroundColor: "#FAFAFA",
                          borderRadius: "999rem",
                        }
                      : undefined,
                  }}
                >
                  {c.label}
                </ButtonBase>
                {c.dividerAfter && (
                  <Box
                    sx={{
                      width: "0.0625rem",
                      height: "1.125rem",
                      backgroundColor: "rgba(255,255,255,0.16)",
                      flexShrink: 0,
                    }}
                  />
                )}
              </Box>
            );
          })}
        </Box>
      )}

      {geo.blocked && (
        <Alert
          severity="warning"
          icon={<PublicOffRoundedIcon />}
          sx={{ borderRadius: "0.875rem", backgroundColor: "rgba(245,158,11,0.1)", color: "#FDE68A" }}
        >
          Polymarket order placement is unavailable in your detected region{geo.country ? ` (${geo.country})` : ""}. You can browse live odds and claim or withdraw existing positions normally.
        </Alert>
      )}

      {/* Detailed Event View (?event=<slug>) */}
      {eventSlug ? (
        detailLoading ? (
          <MarketDetailSkeleton />
        ) : detailError || !detailEvent ? (
          <Alert
            severity="error"
            action={
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                <ButtonBase onClick={refreshDetail} sx={{ px: "0.625rem", py: "0.25rem", fontWeight: 700, borderRadius: "0.5rem" }}>
                  Retry
                </ButtonBase>
                <ButtonBase onClick={closeEvent} sx={{ px: "0.625rem", py: "0.25rem", fontWeight: 700, borderRadius: "0.5rem" }}>
                  Back
                </ButtonBase>
              </Box>
            }
          >
            {detailError || "Market could not be loaded."}
          </Alert>
        ) : (
          <MarketDetailView
            key={detailEvent.slug}
            event={detailEvent}
            book={book}
            initialHistory={history}
            initialHistories={histories}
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
            onOpenEvent={(slug) => openEvent(slug)}
          />
        )
      ) : view === "positions" ? (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>
              Your Prediction Positions
            </Typography>
            <ButtonBase
              onClick={() => setView("markets")}
              sx={{
                px: "0.875rem",
                height: "2rem",
                borderRadius: "999rem",
                backgroundColor: "surfaceBg.section",
                fontSize: "0.8125rem",
                fontWeight: 600,
                color: "common.black",
                "&:hover": { backgroundColor: "surfaceBg.pill" },
              }}
            >
              Back to Markets
            </ButtonBase>
          </Box>
          <PredictPositionsPanel
            portfolio={portfolio}
            loading={posLoading}
            onSelectEvent={(slug) => openEvent(slug)}
            onRefresh={refreshPortfolio}
          />
        </Box>
      ) : category === "crypto" ? (
        <CryptoMarketsHub
          events={events}
          rounds={rounds}
          loading={mktsLoading && fastLoading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          onLoadMore={loadMore}
          failed={mktsFailed && rounds.length === 0}
          onRetry={retryMarkets}
          onSelectEvent={(slug, marketId, outcomeIdx = 0) => openEvent(slug, marketId, outcomeIdx)}
          onQuickOutcome={handleQuickOutcome}
          onSelectRound={handleSelectRound}
          onRoundExpired={refreshFast}
        />
      ) : category === "sports" ? (
        <SportsMarketsHub
          events={events}
          loading={mktsLoading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          failed={mktsFailed}
          onLoadMore={loadMore}
          onRetry={retryMarkets}
          onSelectEvent={(slug, marketId, outcomeIdx = 0) => openEvent(slug, marketId, outcomeIdx)}
          onQuickOutcome={handleQuickOutcome}
        />
      ) : isHubCategory(category) ? (
        <CategoryMarketsHub
          category={category}
          events={events}
          loading={mktsLoading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          failed={mktsFailed}
          onLoadMore={loadMore}
          onRetry={retryMarkets}
          onSelectEvent={(slug, marketId, outcomeIdx = 0) => openEvent(slug, marketId, outcomeIdx)}
          onQuickOutcome={handleQuickOutcome}
        />
      ) : (
        <>
          {/* 2-Column Hero Row: Always render structured skeleton or live hero + side positions card */}
          {(events.length > 0 || mktsLoading) && (
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 23.5rem" },
                gap: "1rem",
                alignItems: "start",
              }}
            >
              {events.length > 0 ? (
                <SpotlightHero
                  events={events}
                  onSelectEvent={(slug) => openEvent(slug)}
                  onQuickOutcome={handleQuickOutcome}
                />
              ) : (
                <SpotlightHeroSkeleton />
              )}
              <PredictPositionsCard
                portfolio={portfolio}
                loading={posLoading}
                onSelectEvent={(slug) => openEvent(slug)}
                onOpenAllPositions={() => setView("positions")}
              />
            </Box>
          )}

          {/* Markets Grid */}
          {mktsLoading ? (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <MarketCardSkeleton key={i} />
              ))}
            </Box>
          ) : mktsFailed || (ready && events.length === 0) ? (
            <Box
              sx={{
                p: "3rem 1.5rem",
                borderRadius: "0.875rem",
                backgroundColor: "surfaceBg.section",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.625rem",
                textAlign: "center",
              }}
            >
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
                {mktsFailed ? `Couldn't load ${activeCategoryLabel} markets` : "No matching markets right now"}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "28rem" }}>
                {mktsFailed
                  ? "The market feed timed out or your connection was interrupted. Retry to load live markets."
                  : "Try switching categories or retry to refresh active prediction markets."}
              </Typography>
              <ButtonBase
                onClick={retryMarkets}
                sx={{
                  mt: "0.375rem",
                  px: "1.125rem",
                  height: "2.375rem",
                  borderRadius: "999rem",
                  backgroundColor: "#FAFAFA",
                  color: "#141414",
                  fontSize: "0.8125rem",
                  fontWeight: 700,
                  gap: "0.4rem",
                  transition: "opacity 150ms ease, transform 150ms ease",
                  "&:hover": { opacity: 0.9, transform: "translateY(-1px)" },
                }}
              >
                <RefreshRoundedIcon sx={{ fontSize: "1rem" }} />
                Retry
              </ButtonBase>
            </Box>
          ) : (
            <>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
                {events.map((ev) => (
                  <MarketCard
                    key={ev.id}
                    event={ev}
                    onSelect={(slug, marketId, outcomeIdx = 0) => openEvent(slug, marketId, outcomeIdx)}
                    onQuickOutcome={handleQuickOutcome}
                  />
                ))}
              </Box>
              <PredictScrollFooter
                count={events.length}
                hasMore={hasMore}
                loadingMore={loadingMore}
                onLoadMore={loadMore}
              />
            </>
          )}
        </>
      )}
    </Box>
  );
}

export default function Predict() {
  return (
    <Suspense fallback={<PredictPageSkeleton />}>
      <PredictInner />
    </Suspense>
  );
}
