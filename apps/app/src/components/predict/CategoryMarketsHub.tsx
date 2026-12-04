"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import AirRoundedIcon from "@mui/icons-material/AirRounded";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import CalendarTodayRoundedIcon from "@mui/icons-material/CalendarTodayRounded";
import CoronavirusRoundedIcon from "@mui/icons-material/CoronavirusRounded";
import CycloneRoundedIcon from "@mui/icons-material/CycloneRounded";
import DeviceThermostatRoundedIcon from "@mui/icons-material/DeviceThermostatRounded";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import HistoryToggleOffRoundedIcon from "@mui/icons-material/HistoryToggleOffRounded";
import PublicRoundedIcon from "@mui/icons-material/PublicRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import TerrainRoundedIcon from "@mui/icons-material/TerrainRounded";
import WaterDropRoundedIcon from "@mui/icons-material/WaterDropRounded";
import WbSunnyRoundedIcon from "@mui/icons-material/WbSunnyRounded";
import WhatshotRoundedIcon from "@mui/icons-material/WhatshotRounded";
import type { SvgIconComponent } from "@mui/icons-material";
import { MarketCard } from "./MarketCard";
import { MarketCardSkeleton } from "./PredictSkeletons";
import { usePredictMarkets, type PredictEvent } from "./usePredict";

export type HubCategoryId = "economy" | "finance" | "politics" | "tech" | "culture" | "weather";

export function isHubCategory(cat: string): cat is HubCategoryId {
  return cat === "economy" || cat === "finance" || cat === "politics" || cat === "tech" || cat === "culture" || cat === "weather";
}

type SidebarItem = {
  id: string;
  label: string;
  tagSlug?: string;
  pattern?: RegExp;
  icon?: SvgIconComponent;
  group?: "timeframe" | "topic";
  accentDot?: string;
};

type HeaderPill = {
  id: string;
  label: string;
  pattern?: RegExp;
};

type HubConfig = {
  title: string;
  sidebar: SidebarItem[];
  headerPills?: HeaderPill[];
};

const HUB_CONFIGS: Record<HubCategoryId, HubConfig> = {
  economy: {
    title: "Economy",
    sidebar: [
      { id: "all", label: "All" },
      { id: "trade-war", label: "Trade War", tagSlug: "trade-war", pattern: /\b(tariff|trade war|customs|embargo|import duty|export ban)\b/i },
      { id: "fed-rates", label: "Fed Rates", tagSlug: "fed-rates", pattern: /\b(fed|fomc|powell|rate cut|rate hike|bps|federal reserve|interest rate)\b/i },
      { id: "inflation", label: "Inflation", tagSlug: "inflation", pattern: /\b(inflation|cpi|pce|ppi|consumer price)\b/i },
      { id: "macro-indicators", label: "Macro Indicators", tagSlug: "macro-indicators", pattern: /\b(jobs|payroll|unemployment|recession|ism|pmi|retail sales|macro|layoff)\b/i },
      { id: "shipping", label: "Shipping", tagSlug: "shipping", pattern: /\b(shipping|freight|panama|suez|container|port|strait of hormuz)\b/i },
      { id: "gdp", label: "GDP", tagSlug: "gdp", pattern: /\b(gdp|gross domestic|economic growth)\b/i },
      { id: "global-rates", label: "Global Rates", tagSlug: "global-rates", pattern: /\b(ecb|boe|boj|central bank|rba|boc|pboc|bank of england|bank of japan)\b/i },
      { id: "taxes", label: "Taxes", tagSlug: "taxes", pattern: /\b(tax|taxes|irs|capital gains|corporate tax)\b/i },
      { id: "treasuries", label: "Treasuries", tagSlug: "treasuries", pattern: /\b(treasury|treasuries|10-year|yield|bond|debt ceiling|t-bill)\b/i },
      { id: "housing", label: "Housing", tagSlug: "housing", pattern: /\b(housing|mortgage|home price|real estate|rent)\b/i },
    ],
  },
  finance: {
    title: "Finance",
    sidebar: [
      { id: "all", label: "All", icon: GridViewRoundedIcon, group: "timeframe" },
      { id: "15m", label: "15 Min", pattern: /\b(15\s*min|15m|\d{1,2}:\d{2}\s*(am|pm)\s*-\s*\d{1,2}:\d{2})\b/i, icon: AccessTimeRoundedIcon, group: "timeframe" },
      { id: "1h", label: "1 Hour", pattern: /\b(1\s*hour|1h|hourly)\b/i, icon: HistoryToggleOffRoundedIcon, group: "timeframe" },
      { id: "daily", label: "Daily", pattern: /\b(daily|today|close on|by [a-z]+ \d{1,2})\b/i, icon: CalendarTodayRoundedIcon, group: "timeframe" },
      { id: "weekly", label: "Weekly", pattern: /\b(weekly|this week|end of week)\b/i, icon: BarChartRoundedIcon, group: "timeframe" },
      { id: "monthly", label: "Monthly", pattern: /\b(monthly|in (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|end of (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))\b/i, icon: ShowChartRoundedIcon, group: "timeframe" },
      { id: "stocks", label: "Stocks", tagSlug: "stocks", pattern: /\b(stock|nvda|nvidia|aapl|apple|tsla|tesla|msft|microsoft|amzn|amazon|meta|googl|alphabet|pltr|palantir|mstr|coinbase|shares)\b/i, group: "topic", accentDot: "#22C55E" },
      { id: "earnings", label: "Earnings", tagSlug: "earnings", pattern: /\b(earnings|eps|revenue|quarterly|beat|guidance)\b/i, group: "topic", accentDot: "#38BDF8" },
      { id: "indices", label: "Indices", tagSlug: "indices", pattern: /\b(s&p|sp500|spx|nasdaq|qqq|dow|djia|russell|us100|usa500|index|indices)\b/i, group: "topic", accentDot: "#EF4444" },
      { id: "commodities", label: "Commodities", tagSlug: "commodities", pattern: /\b(gold|silver|oil|wti|brent|crude|natural gas|copper|commodity|commodities)\b/i, group: "topic", accentDot: "#F59E0B" },
      { id: "forex", label: "Forex", tagSlug: "forex", pattern: /\b(eur\/usd|usd\/jpy|gbp|yen|euro|dollar|dxy|forex|fx)\b/i, group: "topic", accentDot: "#A855F7" },
      { id: "ipos", label: "IPOs", tagSlug: "ipos", pattern: /\b(ipo|public|valuation|spac|listing)\b/i, group: "topic", accentDot: "#94A3B8" },
    ],
    headerPills: [
      { id: "all", label: "All" },
      { id: "up-down", label: "Up / Down", pattern: /\b(up or down|up\/down|higher or lower)\b/i },
      { id: "daily-close", label: "Daily Close", pattern: /\b(close|closing|above|below)\b/i },
      { id: "sp500", label: "S&P 500", pattern: /\b(s&p|sp500|spx|usa500)\b/i },
      { id: "stocks", label: "Stocks", pattern: /\b(stock|nvda|nvidia|aapl|apple|tsla|tesla|msft|amzn|meta|googl|pltr)\b/i },
      { id: "indices", label: "Indices", pattern: /\b(s&p|nasdaq|dow|russell|us100|index|indices)\b/i },
      { id: "gold", label: "Gold", pattern: /\b(gold|xau)\b/i },
      { id: "silver", label: "Silver", pattern: /\b(silver|xag)\b/i },
      { id: "oil", label: "Oil", pattern: /\b(oil|crude|wti|brent)\b/i },
      { id: "natural-gas", label: "Natural Gas", pattern: /\b(natural gas|natgas)\b/i },
    ],
  },
  politics: {
    title: "Politics",
    sidebar: [
      { id: "all", label: "All" },
      { id: "elections", label: "Elections", tagSlug: "elections", pattern: /\b(election|elections|vote|ballot|primary|runoff|presidential|referendum|parliamentary|nominee)\b/i },
      { id: "trump", label: "Trump", tagSlug: "trump", pattern: /\b(trump|donald trump|mar-a-lago|maga)\b/i },
      { id: "midterms", label: "Midterms", tagSlug: "midterms", pattern: /\b(midterm|midterms|2026 election)\b/i },
      { id: "2028-election", label: "2028 Election", tagSlug: "2028-presidential-election", pattern: /\b(2028|presidential election|president in 2028|nominee)\b/i },
      { id: "post-election", label: "Post Election", tagSlug: "post-election", pattern: /\b(inaugur|cabinet|pardon|executive order|confirmation|appoint)\b/i },
      { id: "congress", label: "Congress", tagSlug: "congress", pattern: /\b(congress|bill|speaker|legislation|filibuster|act pass)\b/i },
      { id: "gov-shutdown", label: "Gov Shutdown", tagSlug: "gov-shutdown", pattern: /\b(shutdown|continuing resolution|funding bill|debt ceiling)\b/i },
      { id: "senate", label: "Senate Elections", tagSlug: "senate", pattern: /\b(senate|senator)\b/i },
      { id: "house", label: "House Elections", tagSlug: "house", pattern: /\b(house of representatives|house race|house seat|congressional district)\b/i },
      { id: "governor", label: "Governor Elections", tagSlug: "governor", pattern: /\b(governor|gubernatorial|mayor)\b/i },
      { id: "geopolitics", label: "Geopolitics", tagSlug: "geopolitics", pattern: /\b(iran|israel|ukraine|russia|china|taiwan|nato|ceasefire|strike|nuclear|prime minister|french presidential)\b/i },
    ],
  },
  tech: {
    title: "Technology",
    sidebar: [
      { id: "all", label: "All" },
      { id: "ai", label: "AI", tagSlug: "ai", pattern: /\b(\bai\b|artificial intelligence|llm|gpt|claude|gemini|anthropic|openai|deepmind|grok|agi|model|h100|b200)\b/i },
      { id: "jensen-huang", label: "Jensen Huang", tagSlug: "jensen-huang", pattern: /\b(jensen huang|nvidia)\b/i },
      { id: "elon-musk", label: "Elon Musk", tagSlug: "elon-musk", pattern: /\b(elon|musk|tesla|xai|starlink|twitter)\b/i },
      { id: "app-store", label: "App Store", tagSlug: "app-store", pattern: /\b(app store|play store|#1 app|top free app)\b/i },
      { id: "spacex", label: "SpaceX", tagSlug: "spacex", pattern: /\b(spacex|starship|falcon|mars|rocket|launch)\b/i },
      { id: "apple", label: "Apple", tagSlug: "apple", pattern: /\b(apple|iphone|ios|tim cook|macbook|vision pro)\b/i },
      { id: "science", label: "Science", tagSlug: "science", pattern: /\b(science|nasa|fda|fusion|quantum|space|vaccine|clinical|nobel)\b/i },
      { id: "openai", label: "OpenAI", tagSlug: "openai", pattern: /\b(openai|sam altman|chatgpt|gpt-5|gpt-6|sora)\b/i },
      { id: "microstrategy", label: "MicroStrategy", tagSlug: "microstrategy", pattern: /\b(microstrategy|strategy|saylor|mstr)\b/i },
      { id: "big-tech", label: "Big Tech", tagSlug: "big-tech", pattern: /\b(google|meta|microsoft|amazon|nvidia|apple|tiktok|antitrust|semiconductor|tsmc)\b/i },
    ],
  },
  culture: {
    title: "Pop Culture",
    sidebar: [
      { id: "all", label: "All" },
      { id: "art", label: "Art", tagSlug: "art", pattern: /\b(\bart\b|auction|sotheby|christie|museum|painting|banksy|sculpture|nft art)\b/i },
      { id: "music", label: "Music", tagSlug: "music", pattern: /\b(music|album|billboard|spotify|grammy|song|concert|tour|drake|kendrick|beyonce|kanye)\b/i },
      { id: "celebrities", label: "Celebrities", tagSlug: "celebrities", pattern: /\b(celebrity|celebrities|affair|divorce|wedding|engaged|pregnant|kardashian|jensen huang|dancing with the stars)\b/i },
      { id: "awards", label: "Awards", tagSlug: "awards", pattern: /\b(oscar|academy award|emmy|grammy|golden globe|bafta|tony|award|winner)\b/i },
      { id: "mrbeast", label: "MrBeast", tagSlug: "mrbeast", pattern: /\b(mrbeast|mr beast|beast games)\b/i },
      { id: "movies", label: "Movies", tagSlug: "movies", pattern: /\b(movie|film|rotten tomatoes|netflix|disney|marvel|pixar|sequel|cinema)\b/i },
      { id: "box-office", label: "Box Office", tagSlug: "box-office", pattern: /\b(box office|opening weekend|grossing|theatrical)\b/i },
      { id: "taylor-swift", label: "Taylor Swift", tagSlug: "taylor-swift", pattern: /\b(taylor swift|swiftie|eras tour|travis kelce)\b/i },
      { id: "gta-vi", label: "GTA VI", tagSlug: "gta-vi", pattern: /\b(gta|grand theft auto|rockstar)\b/i },
      { id: "tweet-markets", label: "Tweet Markets", tagSlug: "tweet-markets", pattern: /\b(tweet|tweets|posts on x|elon musk # tweets)\b/i },
    ],
  },
  weather: {
    title: "Weather",
    sidebar: [
      { id: "all", label: "All", icon: GridViewRoundedIcon },
      { id: "temperature", label: "Temperature", tagSlug: "temperature", pattern: /\b(temperature|highest temp|lowest temp|°c|°f|degrees|heat wave|warmest|coldest)\b/i, icon: DeviceThermostatRoundedIcon },
      { id: "precipitation", label: "Precipitation", tagSlug: "precipitation", pattern: /\b(rain|precipitation|snow|snowfall|inches of|rainfall|blizzard)\b/i, icon: WaterDropRoundedIcon },
      { id: "drought", label: "Drought", tagSlug: "drought", pattern: /\b(drought|wildfire|dry spell|fire)\b/i, icon: WbSunnyRoundedIcon },
      { id: "global", label: "Global", tagSlug: "global-temp", pattern: /\b(global|hottest year|climate|el nino|la nina|arctic|sea ice)\b/i, icon: PublicRoundedIcon },
      { id: "tornadoes", label: "Tornadoes", tagSlug: "tornadoes", pattern: /\b(tornado|tornadoes|twister)\b/i, icon: AirRoundedIcon },
      { id: "hurricanes", label: "Hurricanes", tagSlug: "hurricanes", pattern: /\b(hurricane|typhoon|cyclone|tropical storm|landfall|category [1-5])\b/i, icon: CycloneRoundedIcon },
      { id: "earthquakes", label: "Earthquakes", tagSlug: "earthquakes", pattern: /\b(earthquake|magnitude|quake|richter|seismic)\b/i, icon: TerrainRoundedIcon },
      { id: "volcanoes", label: "Volcanoes", tagSlug: "volcanoes", pattern: /\b(volcano|volcanic|eruption|erupt)\b/i, icon: WhatshotRoundedIcon },
      { id: "pandemics", label: "Pandemics", tagSlug: "pandemics", pattern: /\b(pandemic|bird flu|h5n1|mpox|outbreak|virus|measles|covid)\b/i, icon: CoronavirusRoundedIcon },
    ],
  },
};

function eventHaystack(ev: PredictEvent): string {
  return [
    ev.title,
    ev.subtitle ?? "",
    ev.slug,
    ev.category,
    ...ev.tags,
    ...ev.markets.slice(0, 4).map((m) => `${m.groupItemTitle} ${m.question}`),
  ].join(" ");
}

function matchesSidebarItem(ev: PredictEvent, item: SidebarItem): boolean {
  if (item.id === "all") return true;
  if (item.tagSlug && ev.tags.some((t) => t.toLowerCase().replace(/\s+/g, "-") === item.tagSlug)) {
    return true;
  }
  if (item.pattern) return item.pattern.test(eventHaystack(ev));
  return true;
}

/**
 * Shared infinite-scroll sentinel & status footer used across all Predict index sections.
 * Automatically triggers `onLoadMore` when scrolled near the viewport bottom and always
 * renders visible loading spinner + text (or an end-of-feed message) — never blank.
 */
export function PredictScrollFooter({
  count,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  count: number;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef(onLoadMore);
  loadMoreRef.current = onLoadMore;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loadingMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreRef.current();
        }
      },
      { rootMargin: "360px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadingMore, count]);

  if (count === 0 && !loadingMore) return null;

  return (
    <Box
      ref={sentinelRef}
      sx={{
        py: "1.5rem",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.625rem",
      }}
    >
      {loadingMore ? (
        <>
          <CircularProgress size={18} thickness={4.5} sx={{ color: "grey.200" }} />
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200" }}>
            Loading more markets…
          </Typography>
        </>
      ) : hasMore ? (
        <ButtonBase
          onClick={onLoadMore}
          sx={{
            px: "1rem",
            py: "0.45rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.section",
            color: "grey.200",
            fontSize: "0.8125rem",
            fontWeight: 600,
            gap: "0.5rem",
            transition: "color 150ms ease, background-color 150ms ease",
            "&:hover": { color: "common.black", backgroundColor: "surfaceBg.pill" },
          }}
        >
          <CircularProgress size={13} thickness={4.5} sx={{ color: "inherit", opacity: 0.7 }} />
          Load more markets
        </ButtonBase>
      ) : (
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "grey.200", opacity: 0.72 }}>
          All {count} markets loaded
        </Typography>
      )}
    </Box>
  );
}

/**
 * Polymarket-inspired category hub layout for Economy, Finance, Politics, Technology, and Pop Culture:
 * sticky left topic sidebar with live counts, top header + optional sub-pills + search/sort controls,
 * 3-column market grid, and automatic infinite scroll.
 */
export function CategoryMarketsHub({
  category,
  events: baseEvents,
  loading: baseLoading,
  loadingMore: baseLoadingMore,
  hasMore: baseHasMore,
  failed: baseFailed,
  onLoadMore: onBaseLoadMore,
  onRetry: onBaseRetry,
  onSelectEvent,
  onQuickOutcome,
}: {
  category: HubCategoryId;
  events: PredictEvent[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  failed: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
  onSelectEvent: (slug: string, marketId?: string, outcomeIdx?: 0 | 1) => void;
  onQuickOutcome: (ev: PredictEvent, outcomeIdx: 0 | 1) => void;
}) {
  const cfg = HUB_CONFIGS[category];
  const [selectedId, setSelectedId] = useState<string>("all");
  const [headerPillId, setHeaderPillId] = useState<string>("all");

  // Reset local filters whenever switching top-level category
  useEffect(() => {
    setSelectedId("all");
    setHeaderPillId("all");
  }, [category]);

  const selectedItem = cfg.sidebar.find((s) => s.id === selectedId) ?? cfg.sidebar[0];
  const useServerTag = Boolean(selectedItem?.tagSlug);

  // Dedicated server query when user selects a tag sub-topic
  const subFeed = usePredictMarkets({
    category,
    tag: selectedItem?.tagSlug ?? "",
    q: "",
    sort: "volume24hr",
  });

  // Compute live sidebar counts from loaded parent category events
  const sidebarCounts = useMemo(() => {
    const counts: Record<string, number> = { all: baseEvents.length };
    for (const item of cfg.sidebar) {
      if (item.id === "all") continue;
      counts[item.id] = baseEvents.filter((ev) => matchesSidebarItem(ev, item)).length;
    }
    return counts;
  }, [baseEvents, cfg.sidebar]);

  const weatherDatePills = useMemo(() => {
    if (category !== "weather") return null;
    const makeDay = (offset: number): HeaderPill & { iso?: string } => {
      const d = new Date(Date.now() + offset * 86_400_000);
      const shortMonth = d.toLocaleString("en-US", { month: "short" });
      const longMonth = d.toLocaleString("en-US", { month: "long" });
      const day = d.getDate();
      const iso = d.toISOString().slice(0, 10);
      return {
        id: iso,
        label: `${shortMonth} ${day}`,
        iso,
        pattern: new RegExp(`\\b(?:${shortMonth}|${longMonth})\\s+${day}\\b`, "i"),
      };
    };
    return [{ id: "all", label: "All" }, makeDay(0), makeDay(1)];
  }, [category]);

  const effectiveHeaderPills = weatherDatePills ?? cfg.headerPills;
  const activePill = effectiveHeaderPills?.find((p) => p.id === headerPillId) ?? null;

  // Combine server tag results with matching parent events so sub-topics are always rich & immediate
  const displayedEvents = useMemo(() => {
    let pool: PredictEvent[];
    if (useServerTag) {
      const seen = new Set<string>();
      pool = [];
      for (const ev of subFeed.events) {
        if (!seen.has(ev.id)) {
          seen.add(ev.id);
          pool.push(ev);
        }
      }
      if (selectedItem && selectedItem.id !== "all") {
        for (const ev of baseEvents) {
          if (!seen.has(ev.id) && matchesSidebarItem(ev, selectedItem)) {
            seen.add(ev.id);
            pool.push(ev);
          }
        }
      }
    } else {
      pool =
        selectedItem && selectedItem.id !== "all"
          ? baseEvents.filter((ev) => matchesSidebarItem(ev, selectedItem))
          : baseEvents;
    }

    if (activePill && activePill.id !== "all") {
      const iso = (activePill as { iso?: string }).iso;
      pool = pool.filter(
        (ev) =>
          (activePill.pattern ? activePill.pattern.test(eventHaystack(ev)) : false) ||
          Boolean(iso && ev.endDate && ev.endDate.slice(0, 10) === iso),
      );
    }

    return pool;
  }, [useServerTag, subFeed.events, baseEvents, selectedItem, activePill]);

  const isLoading = useServerTag ? subFeed.loading && displayedEvents.length === 0 : baseLoading && displayedEvents.length === 0;
  const isLoadingMore = useServerTag ? subFeed.loadingMore : baseLoadingMore;
  const effectiveHasMore = useServerTag ? subFeed.hasMore : baseHasMore;
  const handleLoadMore = useServerTag ? subFeed.loadMore : onBaseLoadMore;
  const isFailed = useServerTag ? subFeed.failed && displayedEvents.length === 0 : baseFailed && displayedEvents.length === 0;
  const handleRetry = useServerTag ? subFeed.retry : onBaseRetry;

  const hasGroupedSidebar = cfg.sidebar.some((s) => s.group === "timeframe");
  const timeframeItems = hasGroupedSidebar ? cfg.sidebar.filter((s) => s.group === "timeframe") : [];
  const topicItems = hasGroupedSidebar ? cfg.sidebar.filter((s) => s.group !== "timeframe") : cfg.sidebar;

  const renderSidebarRow = (item: SidebarItem) => {
    const active = selectedId === item.id;
    const count = sidebarCounts[item.id] ?? 0;
    const Icon = item.icon;
    return (
      <ButtonBase
        key={item.id}
        onClick={() => setSelectedId(item.id)}
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: { xs: "auto", md: "100%" },
          height: "2.875rem",
          px: "0.875rem",
          borderRadius: "0.75rem",
          gap: "0.75rem",
          flexShrink: 0,
          backgroundColor: active ? "rgba(255,255,255,0.09)" : "transparent",
          color: active ? "common.black" : "grey.200",
          transition: "background-color 150ms ease, color 150ms ease",
          "&:hover": {
            backgroundColor: active ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)",
            color: "common.black",
          },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
          {Icon ? (
            <Icon sx={{ fontSize: "1.375rem", color: active ? "common.black" : "grey.200", flexShrink: 0 }} />
          ) : item.accentDot ? (
            <Box
              sx={{
                width: "0.625rem",
                height: "0.625rem",
                borderRadius: "50%",
                backgroundColor: item.accentDot,
                flexShrink: 0,
              }}
            />
          ) : null}
          <Typography
            noWrap
            sx={{
              fontSize: "1rem",
              fontWeight: active ? 700 : 600,
              color: "inherit",
            }}
          >
            {item.label}
          </Typography>
        </Box>
        {!hasGroupedSidebar && count > 0 && (
          <Typography
            sx={{
              fontSize: "0.875rem",
              fontWeight: 600,
              color: "grey.200",
              fontVariantNumeric: "tabular-nums",
              flexShrink: 0,
            }}
          >
            {count}
          </Typography>
        )}
        {hasGroupedSidebar && item.id === "all" && count > 0 && (
          <Typography
            sx={{
              fontSize: "0.875rem",
              fontWeight: 600,
              color: "grey.200",
              fontVariantNumeric: "tabular-nums",
              flexShrink: 0,
            }}
          >
            {count}
          </Typography>
        )}
      </ButtonBase>
    );
  };

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "15rem minmax(0, 1fr)" },
        gap: { xs: "1rem", md: "1.625rem" },
        alignItems: "start",
      }}
    >
      {/* Left Sticky Sidebar */}
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "row", md: "column" },
          gap: "0.25rem",
          overflowX: { xs: "auto", md: "hidden" },
          overflowY: { xs: "visible", md: "auto" },
          pb: { xs: "0.25rem", md: "1.5rem" },
          pr: { md: "0.25rem" },
          position: { md: "sticky" },
          top: { md: "9.5rem" },
          maxHeight: { md: "calc(100dvh - 10rem)" },
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          "& > *": { flexShrink: 0 },
        }}
      >
        {hasGroupedSidebar ? (
          <>
            {timeframeItems.map(renderSidebarRow)}
            <Box
              sx={{
                display: { xs: "none", md: "block" },
                height: "0.0625rem",
                backgroundColor: "rgba(255,255,255,0.06)",
                my: "0.75rem",
              }}
            />
            {topicItems.map(renderSidebarRow)}
          </>
        ) : (
          topicItems.map(renderSidebarRow)
        )}
      </Box>

      {/* Right Main Column */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "1.125rem", minWidth: 0 }}>
        {/* Header Bar: Title + filter pills on the exact same horizontal row (matching CryptoMarketsHub) */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            overflowX: "auto",
            scrollbarWidth: "none",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          <Typography sx={{ fontSize: "1.625rem", fontWeight: 800, color: "common.black", mr: "0.5rem", flexShrink: 0, whiteSpace: "nowrap" }}>
            {cfg.title}
          </Typography>
          {effectiveHeaderPills?.map((pill) => {
            const active = headerPillId === pill.id;
            return (
              <ButtonBase
                key={pill.id}
                onClick={() => setHeaderPillId(pill.id)}
                sx={{
                  height: "2.625rem",
                  px: "1.125rem",
                  borderRadius: "999rem",
                  fontSize: "0.96875rem",
                  fontWeight: active ? 700 : 600,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                  backgroundColor: active ? "rgba(255,255,255,0.12)" : "transparent",
                  color: active ? "common.black" : "grey.200",
                  transition: "background-color 150ms ease, color 150ms ease",
                  "&:hover": {
                    backgroundColor: active ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.05)",
                    color: "common.black",
                  },
                }}
              >
                {pill.label}
              </ButtonBase>
            );
          })}
        </Box>

        {/* Markets Grid (matches CryptoMarketsHub auto-fill 3+ column desktop grid) */}
        {isLoading ? (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))",
              gap: "0.875rem",
            }}
          >
            {Array.from({ length: 9 }).map((_, i) => (
              <MarketCardSkeleton key={i} />
            ))}
          </Box>
        ) : displayedEvents.length === 0 ? (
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
              {isFailed ? `Couldn't load ${cfg.title} markets` : `No matching ${cfg.title.toLowerCase()} markets`}
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "26rem" }}>
              {isFailed
                ? "The market feed timed out. Retry to load live markets."
                : "Try selecting another topic or filter on the left."}
            </Typography>
            <ButtonBase
              onClick={() => {
                if (isFailed) {
                  handleRetry();
                } else {
                  setSelectedId("all");
                  setHeaderPillId("all");
                }
              }}
              sx={{
                mt: "0.375rem",
                px: "1.125rem",
                height: "2.375rem",
                borderRadius: "999rem",
                backgroundColor: "#FAFAFA",
                color: "#141414",
                fontSize: "0.875rem",
                fontWeight: 700,
                gap: "0.375rem",
                "&:hover": { opacity: 0.9 },
              }}
            >
              <RefreshRoundedIcon sx={{ fontSize: "1rem" }} />
              {isFailed ? "Retry" : "Reset Filters"}
            </ButtonBase>
          </Box>
        ) : (
          <>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))",
                gap: "0.875rem",
              }}
            >
              {displayedEvents.map((ev) => (
                <MarketCard
                  key={ev.id}
                  event={ev}
                  onSelect={(slug, marketId, outcomeIdx = 0) => onSelectEvent(slug, marketId, outcomeIdx)}
                  onQuickOutcome={onQuickOutcome}
                />
              ))}
            </Box>

            <PredictScrollFooter
              count={displayedEvents.length}
              hasMore={effectiveHasMore}
              loadingMore={isLoadingMore}
              onLoadMore={handleLoadMore}
            />
          </>
        )}
      </Box>
    </Box>
  );
}
