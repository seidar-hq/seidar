"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import BoltOutlinedIcon from "@mui/icons-material/BoltOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import PublicOffRoundedIcon from "@mui/icons-material/PublicOffRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { useWallet } from "@/wallet/WalletContext";
import { FastCryptoStrip } from "./FastCryptoStrip";
import { MarketCard } from "./MarketCard";
import { MarketDetailView } from "./MarketDetailView";
import { PredictPositionsCard } from "./PredictPositionsCard";
import { PredictPositionsPanel } from "./PredictPositionsPanel";
import { MarketCardSkeleton, SpotlightHeroSkeleton } from "./PredictSkeletons";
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

type FeedItem = { id: string; label: string; dividerAfter?: boolean; icon?: "fast" };

const CATEGORIES: FeedItem[] = [
  { id: "trending", label: "Trending" },
  { id: "fast", label: "Fast", icon: "fast" },
  { id: "breaking", label: "Breaking" },
  { id: "new", label: "New", dividerAfter: true },
  { id: "politics", label: "Politics" },
  { id: "sports", label: "Sports" },
  { id: "crypto", label: "Crypto" },
  { id: "esports", label: "Esports" },
  { id: "iran", label: "Iran" },
  { id: "finance", label: "Finance" },
  { id: "geopolitics", label: "Geopolitics" },
  { id: "tech", label: "Tech" },
  { id: "elections", label: "Elections" },
  { id: "culture", label: "Culture" },
  { id: "economy", label: "Economy" },
  { id: "weather", label: "Weather" },
];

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
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;

  const [view, setView] = useState<"markets" | "positions">("markets");
  const [category, setCategory] = useState<string>("trending");
  const [sort, setSort] = useState<"volume24hr" | "volume" | "liquidity" | "endDate">("volume24hr");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [initialOutcome, setInitialOutcome] = useState<0 | 1>(0);
  const catScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchInput.trim()), 280);
    return () => clearTimeout(t);
  }, [searchInput]);

  const queryCategory = category === "fast" ? "crypto" : category;
  const geo = usePredictGeoblock();
  const { events, ready, loading: mktsLoading } = usePredictMarkets({ category: queryCategory, q: debouncedQ, sort });
  const { rounds, loading: fastLoading } = useFastCryptoMarkets();
  const { portfolio, loading: posLoading, refresh: refreshPortfolio } = usePredictPortfolio(address);
  const { event: detailEvent, book, history, loading: detailLoading, error: detailError } = usePredictEvent(
    eventSlug,
    null,
  );

  const openEvent = (slug: string, marketId?: string, outcomeIdx: 0 | 1 = 0) => {
    setSelectedMarketId(marketId ?? null);
    setInitialOutcome(outcomeIdx);
    router.push(`/trade/predict?event=${encodeURIComponent(slug)}`);
  };

  const closeEvent = () => {
    setSelectedMarketId(null);
    setInitialOutcome(0);
    router.push("/trade/predict");
  };

  const handleQuickOutcome = (ev: PredictEvent, outcomeIdx: 0 | 1) => {
    openEvent(ev.slug, ev.primaryMarket?.id, outcomeIdx);
  };

  const handleSelectRound = (round: FastRound, outcomeIdx: 0 | 1 = 0) => {
    openEvent(round.slug, round.marketId, outcomeIdx);
  };

  const scrollCategoriesRight = () => {
    catScrollRef.current?.scrollBy({ left: 240, behavior: "smooth" });
  };

  const showFastStrip = !debouncedQ && (category === "trending" || category === "fast" || category === "crypto");

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1.25rem", pb: "3rem" }}>
      {/* Clean Polymarket-style horizontal category bar (replaces bulky header bar) */}
      {!eventSlug && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
            borderBottom: "0.0625rem solid",
            borderColor: "border.main1000",
            pb: 0,
            pt: "0.25rem",
          }}
        >
          <Box
            ref={catScrollRef}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "1.125rem",
              overflowX: "auto",
              flex: 1,
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
            }}
          >
            {CATEGORIES.map((c) => {
              const active = view === "markets" && category === c.id;
              return (
                <Box key={c.id} sx={{ display: "flex", alignItems: "center", gap: "1.125rem", flexShrink: 0 }}>
                  <ButtonBase
                    onClick={() => {
                      setView("markets");
                      setCategory(c.id);
                    }}
                    sx={{
                      position: "relative",
                      py: "0.625rem",
                      gap: "0.35rem",
                      fontSize: "0.9375rem",
                      fontWeight: active ? 700 : 500,
                      color: active ? "common.black" : "grey.200",
                      whiteSpace: "nowrap",
                      transition: "color 160ms ease",
                      "&:hover": { color: "common.black" },
                      "&::after": active
                        ? {
                            content: '""',
                            position: "absolute",
                            left: 0,
                            right: 0,
                            bottom: 0,
                            height: "0.125rem",
                            backgroundColor: "#FAFAFA",
                            borderRadius: "999rem",
                          }
                        : undefined,
                    }}
                  >
                    {c.icon === "fast" && <BoltOutlinedIcon sx={{ fontSize: "1rem" }} />}
                    {c.label}
                  </ButtonBase>
                  {c.dividerAfter && (
                    <Box sx={{ width: "0.0625rem", height: "1rem", backgroundColor: "border.main1000", flexShrink: 0 }} />
                  )}
                </Box>
              );
            })}
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexShrink: 0 }}>
            <ButtonBase
              aria-label="Scroll categories right"
              onClick={scrollCategoriesRight}
              sx={{
                width: "1.875rem",
                height: "2.125rem",
                borderRadius: "0.5rem",
                color: "grey.200",
                "&:hover": { color: "common.black", backgroundColor: "surfaceBg.pill" },
              }}
            >
              <ChevronRightRoundedIcon sx={{ fontSize: "1.125rem" }} />
            </ButtonBase>

            <ButtonBase
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Search markets"
              sx={{
                width: "2rem",
                height: "2.125rem",
                borderRadius: "0.5rem",
                color: searchOpen || debouncedQ ? "common.black" : "grey.200",
                "&:hover": { color: "common.black", backgroundColor: "surfaceBg.pill" },
              }}
            >
              <SearchRoundedIcon sx={{ fontSize: "1.05rem" }} />
            </ButtonBase>

            <ButtonBase
              onClick={(e) => setMoreAnchor(e.currentTarget)}
              sx={{
                px: "0.55rem",
                height: "2.125rem",
                borderRadius: "0.5rem",
                gap: "0.25rem",
                fontSize: "0.875rem",
                fontWeight: 600,
                color: moreAnchor || view === "positions" ? "common.black" : "grey.200",
                "&:hover": { color: "common.black", backgroundColor: "surfaceBg.pill" },
              }}
            >
              More <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.05rem" }} />
            </ButtonBase>
          </Box>

          <Menu
            anchorEl={moreAnchor}
            open={Boolean(moreAnchor)}
            onClose={() => setMoreAnchor(null)}
            slotProps={{
              paper: {
                elevation: 0,
                sx: {
                  mt: "0.35rem",
                  minWidth: "12.5rem",
                  borderRadius: "0.875rem",
                  backgroundColor: "surfaceBg.section",
                  border: "0.0625rem solid",
                  borderColor: "border.main1000",
                },
              },
            }}
          >
            <MenuItem
              onClick={() => {
                setView(view === "positions" ? "markets" : "positions");
                setMoreAnchor(null);
              }}
              sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}
            >
              {view === "positions" ? "Back to Markets" : "My Positions & Settlement"}
            </MenuItem>
            <Divider sx={{ my: "0.25rem", borderColor: "border.main1000" }} />
            <Typography sx={{ px: "1rem", py: "0.25rem", fontSize: "0.6875rem", color: "grey.200", fontWeight: 700 }}>
              SORT MARKETS BY
            </Typography>
            {SORTS.map((s) => (
              <MenuItem
                key={s.id}
                selected={sort === s.id}
                onClick={() => {
                  setSort(s.id);
                  setView("markets");
                  setMoreAnchor(null);
                }}
                sx={{ fontSize: "0.8125rem", color: sort === s.id ? "common.black" : "grey.200", fontWeight: sort === s.id ? 700 : 500 }}
              >
                {s.label}
              </MenuItem>
            ))}
          </Menu>
        </Box>
      )}

      {/* Optional compact search strip toggled via search icon */}
      {!eventSlug && searchOpen && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            px: "1rem",
            height: "2.625rem",
            borderRadius: "0.875rem",
            backgroundColor: "surfaceBg.section",
            border: "0.0625rem solid",
            borderColor: "border.main1000",
            maxWidth: "28rem",
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
          <InputBase
            autoFocus
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search markets by topic, candidate, asset…"
            sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }}
          />
          {searchInput && (
            <ButtonBase
              onClick={() => setSearchInput("")}
              sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200", "&:hover": { color: "common.black" } }}
            >
              Clear
            </ButtonBase>
          )}
        </Box>
      )}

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
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                fontSize: "0.8125rem",
                fontWeight: 600,
                color: "common.black",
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
      ) : (
        <>
          {/* 2-Column Hero Row: Always render structured skeleton or live hero + side positions card */}
          {!debouncedQ && (events.length > 0 || mktsLoading || !ready) && (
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

          {/* Fast 5m / 15m Crypto Rounds */}
          {showFastStrip && (
            <FastCryptoStrip rounds={rounds} loading={fastLoading} onSelectRound={handleSelectRound} />
          )}

          {/* Markets Grid */}
          {(mktsLoading || (!ready && events.length === 0)) ? (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <MarketCardSkeleton key={i} />
              ))}
            </Box>
          ) : ready && events.length === 0 ? (
            <Box
              sx={{
                p: "3rem 1.5rem",
                borderRadius: "1.25rem",
                backgroundColor: "surfaceBg.section",
                border: "0.0625rem solid",
                borderColor: "border.main1000",
                textAlign: "center",
              }}
            >
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
                No matching markets right now
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", color: "grey.200", mt: "0.35rem" }}>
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
