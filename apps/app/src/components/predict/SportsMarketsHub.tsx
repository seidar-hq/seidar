"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Typography from "@mui/material/Typography";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import PublicRoundedIcon from "@mui/icons-material/PublicRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import SportsBaseballRoundedIcon from "@mui/icons-material/SportsBaseballRounded";
import SportsBasketballRoundedIcon from "@mui/icons-material/SportsBasketballRounded";
import SportsCricketRoundedIcon from "@mui/icons-material/SportsCricketRounded";
import SportsFootballRoundedIcon from "@mui/icons-material/SportsFootballRounded";
import SportsGolfRoundedIcon from "@mui/icons-material/SportsGolfRounded";
import SportsHockeyRoundedIcon from "@mui/icons-material/SportsHockeyRounded";
import SportsMmaRoundedIcon from "@mui/icons-material/SportsMmaRounded";
import SportsMotorsportsRoundedIcon from "@mui/icons-material/SportsMotorsportsRounded";
import SportsSoccerRoundedIcon from "@mui/icons-material/SportsSoccerRounded";
import SportsTennisRoundedIcon from "@mui/icons-material/SportsTennisRounded";
import type { SvgIconComponent } from "@mui/icons-material";
import { PredictScrollFooter } from "./CategoryMarketsHub";
import { MarketCard } from "./MarketCard";
import { MarketCardSkeleton } from "./PredictSkeletons";
import { TeamLogoBadge } from "./TeamLogoBadge";
import { extractMatchup, type ResolvedMatchup } from "./predictTeams";
import { usePredictMarkets, type PredictEvent } from "./usePredict";

type SportLeague = {
  id: string;
  label: string;
  tagSlug?: string;
  pattern: RegExp;
};

type SportGroup = {
  id: string;
  label: string;
  icon: SvgIconComponent;
  color: string;
  tagSlug?: string;
  pattern: RegExp;
  leagues: SportLeague[];
};

const SPORT_GROUPS: SportGroup[] = [
  {
    id: "basketball",
    label: "Basketball",
    icon: SportsBasketballRoundedIcon,
    color: "#F97316",
    tagSlug: "nba",
    pattern: /\b(nba|wnba|ncaa basketball|ncaab|cbb|euroleague|basketball|lakers|celtics|knicks|warriors|heat|nuggets|bucks|76ers|sixers|spurs|suns|mavericks|pacers|cavaliers|thunder|rockets|clippers|pistons|hawks|hornets|nets|raptors|jazz|pelicans|kings|blazers|wizards|magic|grizzlies|timberwolves)\b/i,
    leagues: [
      { id: "nba", label: "NBA", tagSlug: "nba", pattern: /\b(nba|lakers|celtics|knicks|warriors|heat|nuggets|bucks|76ers|sixers|spurs|suns|mavericks|pacers|cavaliers|thunder|rockets|clippers|pistons|hawks|hornets|nets|raptors|jazz|pelicans|kings|blazers|wizards|magic|grizzlies|timberwolves)\b/i },
      { id: "ncaab", label: "NCAA Basketball", tagSlug: "ncaab", pattern: /\b(ncaa basketball|ncaab|cbb|march madness)\b/i },
      { id: "euroleague", label: "EuroLeague", tagSlug: "euroleague", pattern: /\b(euroleague)\b/i },
    ],
  },
  {
    id: "football",
    label: "Football",
    icon: SportsFootballRoundedIcon,
    color: "#D97706",
    tagSlug: "nfl",
    pattern: /\b(nfl|cfb|college football|ncaa football|super bowl|touchdown|chiefs|eagles|bills|ravens|49ers|cowboys|packers|lions|steelers|buccaneers|bengals|texans|chargers|broncos|commanders|seahawks|rams|dolphins|patriots|jets|giants|raiders|falcons|panthers|cardinals|browns|colts|jaguars|titans|bears|saints|vikings)\b/i,
    leagues: [
      { id: "nfl", label: "NFL", tagSlug: "nfl", pattern: /\b(nfl|super bowl|chiefs|eagles|bills|ravens|49ers|cowboys|packers|lions|steelers|buccaneers|bengals|texans|chargers|broncos|commanders|seahawks|rams|dolphins|patriots|jets|giants|raiders|falcons|panthers|cardinals|browns|colts|jaguars|titans|bears|saints|vikings)\b/i },
      { id: "cfb", label: "College Football", tagSlug: "cfb", pattern: /\b(cfb|college football|ncaa football|heisman)\b/i },
    ],
  },
  {
    id: "soccer",
    label: "Soccer",
    icon: SportsSoccerRoundedIcon,
    color: "#22C55E",
    tagSlug: "soccer",
    pattern: /\b(soccer|football club|premier league|epl|champions league|ucl|la liga|serie a|bundesliga|ligue 1|mls|uefa|fifa|world cup|arsenal|chelsea|liverpool|man city|manchester city|man united|manchester united|tottenham|real madrid|barcelona|psg|paris saint|bayern|inter milan|ac milan|juventus|atletico)\b/i,
    leagues: [
      { id: "epl", label: "Premier League", tagSlug: "premier-league", pattern: /\b(premier league|epl|arsenal|chelsea|liverpool|man city|manchester city|man united|manchester united|tottenham|newcastle|aston villa)\b/i },
      { id: "ucl", label: "Champions League", tagSlug: "champions-league", pattern: /\b(champions league|ucl|uefa)\b/i },
      { id: "laliga", label: "La Liga", tagSlug: "la-liga", pattern: /\b(la liga|real madrid|barcelona|atletico)\b/i },
      { id: "mls", label: "MLS", tagSlug: "mls", pattern: /\b(mls|inter miami)\b/i },
    ],
  },
  {
    id: "hockey",
    label: "Hockey",
    icon: SportsHockeyRoundedIcon,
    color: "#38BDF8",
    tagSlug: "nhl",
    pattern: /\b(nhl|hockey|stanley cup|rangers|blackhawks|avalanche|oilers|maple leafs|bruins|penguins|capitals|canadiens|panthers|lightning|hurricanes|devils|islanders|flyers|stars|jets|wild|kraken|knights|sharks|ducks|flames|canucks|senators|sabres|red wings|blues|predators|coyotes)\b/i,
    leagues: [
      { id: "nhl", label: "NHL", tagSlug: "nhl", pattern: /\b(nhl|hockey|stanley cup|rangers|blackhawks|avalanche|oilers|maple leafs|bruins)\b/i },
    ],
  },
  {
    id: "tennis",
    label: "Tennis",
    icon: SportsTennisRoundedIcon,
    color: "#A3E635",
    tagSlug: "tennis",
    pattern: /\b(tennis|atp|wta|wimbledon|us open|french open|australian open|roland garros|alcaraz|sinner|djokovic|swiatek|sabalenka|gauff)\b/i,
    leagues: [
      { id: "atp", label: "ATP", tagSlug: "atp", pattern: /\b(atp|alcaraz|sinner|djokovic|zverev|medvedev)\b/i },
      { id: "wta", label: "WTA", tagSlug: "wta", pattern: /\b(wta|swiatek|sabalenka|gauff|rybakina)\b/i },
    ],
  },
  {
    id: "baseball",
    label: "Baseball",
    icon: SportsBaseballRoundedIcon,
    color: "#E2E8F0",
    tagSlug: "mlb",
    pattern: /\b(mlb|baseball|world series|dodgers|yankees|mets|phillies|braves|astros|red sox|cubs|padres|orioles|rangers|mariners|guardians|twins|tigers)\b/i,
    leagues: [
      { id: "mlb", label: "MLB", tagSlug: "mlb", pattern: /\b(mlb|baseball|world series|dodgers|yankees|mets|phillies|braves|astros|red sox|cubs|padres)\b/i },
    ],
  },
  {
    id: "combat",
    label: "Combat",
    icon: SportsMmaRoundedIcon,
    color: "#EF4444",
    tagSlug: "ufc",
    pattern: /\b(ufc|mma|boxing|fight night|heavyweight|lightweight|welterweight|featherweight|middleweight|knockout|bout)\b/i,
    leagues: [
      { id: "ufc", label: "UFC", tagSlug: "ufc", pattern: /\b(ufc|mma|fight night)\b/i },
      { id: "boxing", label: "Boxing", tagSlug: "boxing", pattern: /\b(boxing|heavyweight|bout)\b/i },
    ],
  },
  {
    id: "motorsports",
    label: "Motorsports",
    icon: SportsMotorsportsRoundedIcon,
    color: "#F43F5E",
    tagSlug: "formula-1",
    pattern: /\b(formula 1|f1|grand prix|nascar|motogp|indycar|verstappen|hamilton|leclerc|norris|piastri|ferrari|mclaren|red bull racing)\b/i,
    leagues: [
      { id: "f1", label: "Formula 1", tagSlug: "formula-1", pattern: /\b(formula 1|f1|grand prix|verstappen|hamilton|leclerc|norris)\b/i },
      { id: "nascar", label: "NASCAR", tagSlug: "nascar", pattern: /\b(nascar|daytona)\b/i },
    ],
  },
  {
    id: "golf",
    label: "Golf",
    icon: SportsGolfRoundedIcon,
    color: "#10B981",
    tagSlug: "golf",
    pattern: /\b(golf|pga|masters|ryder cup|liv golf|scheffler|mcilroy|rahm|dechambeau)\b/i,
    leagues: [
      { id: "pga", label: "PGA Tour", tagSlug: "pga", pattern: /\b(pga|masters|golf|ryder cup)\b/i },
    ],
  },
  {
    id: "cricket",
    label: "Cricket",
    icon: SportsCricketRoundedIcon,
    color: "#EAB308",
    tagSlug: "cricket",
    pattern: /\b(cricket|ipl|t20|test match|ashes|icc|odi)\b/i,
    leagues: [
      { id: "cricket-all", label: "Cricket", tagSlug: "cricket", pattern: /\b(cricket|ipl|t20|test match|ashes|icc|odi)\b/i },
    ],
  },
];

function sportHaystack(ev: PredictEvent): string {
  return [
    ev.title,
    ev.subtitle ?? "",
    ev.slug,
    ev.sportSlug ?? "",
    ev.seriesSlug ?? "",
    ...ev.tags,
    ...(ev.teams ?? []).map((t) => `${t.name} ${t.abbr} ${t.league ?? ""}`),
  ].join(" ");
}

function detectLeagueBadge(ev: PredictEvent): string {
  const fromTeam = ev.teams?.find((t) => t.league)?.league;
  if (fromTeam) return fromTeam.toUpperCase().slice(0, 18);
  const hay = sportHaystack(ev);
  const checks: [RegExp, string][] = [
    [/\bnba\b/i, "NBA"],
    [/\bwnba\b/i, "WNBA"],
    [/\bnfl\b/i, "NFL"],
    [/\b(cfb|college football|ncaa football)\b/i, "COLLEGE FOOTBALL"],
    [/\b(ncaab|ncaa basketball|cbb)\b/i, "NCAAB"],
    [/\bnhl\b/i, "NHL"],
    [/\bmlb\b/i, "MLB"],
    [/\b(premier league|epl)\b/i, "EPL"],
    [/\b(champions league|ucl)\b/i, "UCL"],
    [/\bla liga\b/i, "LA LIGA"],
    [/\bserie a\b/i, "SERIE A"],
    [/\bbundesliga\b/i, "BUNDESLIGA"],
    [/\bmls\b/i, "MLS"],
    [/\bufc\b/i, "UFC"],
    [/\bboxing\b/i, "BOXING"],
    [/\b(formula 1|f1)\b/i, "F1"],
    [/\batp\b/i, "ATP"],
    [/\bwta\b/i, "WTA"],
    [/\bpga\b/i, "PGA"],
    [/\bcricket|ipl\b/i, "CRICKET"],
  ];
  for (const [re, label] of checks) {
    if (re.test(hay)) return label;
  }
  return (ev.sportSlug || "SPORTS").toUpperCase().slice(0, 14);
}

function formatVol(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0 Vol.";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M Vol.`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}K Vol.`;
  return `$${n.toFixed(0)} Vol.`;
}

function formatGameTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const weekday = d.toLocaleString("en-US", { weekday: "short" });
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  const time = d.toLocaleString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${weekday}, ${month} ${day} · ${time}`;
}

function formatCents(prob: number): string {
  const c = Math.round(Math.min(0.99, Math.max(0.01, prob)) * 100);
  return `${c}¢`;
}

function parseScores(score: string | null | undefined): [string, string] | null {
  if (!score) return null;
  const parts = score.split(/[-–:]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts[1]];
  return null;
}

function SportsMatchupCard({
  event,
  matchup,
  onSelect,
}: {
  event: PredictEvent;
  matchup: ResolvedMatchup;
  onSelect: (slug: string, marketId?: string, outcomeIdx?: 0 | 1) => void;
}) {
  const league = detectLeagueBadge(event);
  const scores = parseScores(event.score);
  const timeLabel = formatGameTime(event.gameStartTime ?? event.primaryMarket?.gameStartTime ?? event.startDate);
  const isLive = Boolean(event.live && !event.ended);

  const rows: {
    name: string;
    visual: ResolvedMatchup["leftVisual"];
    prob: number;
    score: string | null;
    marketId: string;
    outcomeIdx: 0 | 1;
  }[] = [
    {
      name: matchup.leftName,
      visual: matchup.leftVisual,
      prob: matchup.leftProb,
      score: scores?.[0] ?? null,
      marketId: matchup.leftMarket.id,
      outcomeIdx: 0,
    },
    {
      name: matchup.rightName,
      visual: matchup.rightVisual,
      prob: matchup.rightProb,
      score: scores?.[1] ?? null,
      marketId: matchup.rightMarket.id,
      outcomeIdx: matchup.kind === "two-way" ? 1 : 0,
    },
  ];

  return (
    <Box
      onClick={() => onSelect(event.slug, matchup.primaryMarket.id, 0)}
      sx={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        p: "1rem",
        borderRadius: "0.875rem",
        backgroundColor: "surfaceBg.section",
        cursor: "pointer",
        minHeight: "13.5rem",
        transition: "background-color 160ms ease",
        "&:hover": {
          backgroundColor: "surfaceBg.tableHeader",
        },
      }}
    >
      {/* Top Bar: League Pill + Live / Start Time */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
        <Box
          sx={{
            px: "0.5625rem",
            py: "0.2rem",
            borderRadius: "0.4375rem",
            backgroundColor: "rgba(255,255,255,0.08)",
            border: "0.0625rem solid rgba(255,255,255,0.08)",
            maxWidth: "56%",
          }}
        >
          <Typography
            noWrap
            sx={{
              fontSize: "0.75rem",
              fontWeight: 700,
              letterSpacing: "0.04em",
              color: "common.black",
              lineHeight: 1.2,
            }}
          >
            {league}
          </Typography>
        </Box>

        {isLive ? (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem", flexShrink: 0 }}>
            <Box
              sx={{
                width: "0.4375rem",
                height: "0.4375rem",
                borderRadius: "50%",
                backgroundColor: "#EF4444",
                boxShadow: "0 0 8px rgba(239,68,68,0.8)",
              }}
            />
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "#F87171", whiteSpace: "nowrap" }}>
              {event.period || event.elapsed ? `${event.period ?? ""}${event.period && event.elapsed ? " · " : ""}${event.elapsed ?? ""}` : "Live"}
            </Typography>
          </Box>
        ) : timeLabel ? (
          <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "grey.200" }}>
            {timeLabel}
          </Typography>
        ) : null}
      </Box>

      {/* Two Team Rows */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {rows.map((row) => (
          <Box
            key={row.name}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.625rem",
              p: "0.375rem 0.4375rem",
              borderRadius: "0.625rem",
              background: `linear-gradient(90deg, ${row.visual.bg}22 0%, rgba(255,255,255,0.02) 65%)`,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0, flex: 1 }}>
              <TeamLogoBadge
                logo={row.visual.logo}
                fallbackLogo={row.visual.fallbackLogo}
                abbr={row.visual.abbr}
                bg={row.visual.bg}
                size="2.25rem"
              />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                  noWrap
                  sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black", lineHeight: 1.25 }}
                >
                  {row.name}
                </Typography>
                {row.visual.record && (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.2 }}>
                    {row.visual.record}
                  </Typography>
                )}
              </Box>
              {row.score != null && (
                <Typography
                  sx={{
                    fontSize: "1.0625rem",
                    fontWeight: 800,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                    pr: "0.125rem",
                  }}
                >
                  {row.score}
                </Typography>
              )}
            </Box>

            <ButtonBase
              onClick={(e) => {
                e.stopPropagation();
                onSelect(event.slug, row.marketId, row.outcomeIdx);
              }}
              sx={{
                minWidth: "4.5rem",
                height: "2.375rem",
                px: "0.8125rem",
                borderRadius: "0.625rem",
                backgroundColor: `${row.visual.bg}33`,
                border: `0.0625rem solid ${row.visual.bg}66`,
                color: row.visual.chartColor,
                fontSize: "0.9375rem",
                fontWeight: 800,
                fontVariantNumeric: "tabular-nums",
                flexShrink: 0,
                transition: "background-color 140ms ease, transform 140ms ease",
                "&:hover": {
                  backgroundColor: `${row.visual.bg}55`,
                  transform: "scale(1.02)",
                },
              }}
            >
              {formatCents(row.prob)}
            </ButtonBase>
          </Box>
        ))}

        {matchup.kind === "three-way" && matchup.drawProb != null && matchup.drawMarket && (
          <ButtonBase
            onClick={(e) => {
              e.stopPropagation();
              onSelect(event.slug, matchup.drawMarket!.id, 0);
            }}
            sx={{
              height: "2.125rem",
              px: "0.75rem",
              borderRadius: "0.5625rem",
              backgroundColor: "rgba(255,255,255,0.05)",
              border: "0.0625rem solid rgba(255,255,255,0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              color: "grey.200",
              fontSize: "0.84375rem",
              fontWeight: 700,
              "&:hover": { backgroundColor: "rgba(255,255,255,0.1)", color: "common.black" },
            }}
          >
            <span>Draw</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{formatCents(matchup.drawProb)}</span>
          </ButtonBase>
        )}
      </Box>

      {/* Footer: View Event + Volume */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          pt: "0.5rem",
          borderTop: "0.0625rem solid rgba(255,255,255,0.05)",
        }}
      >
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.125rem", color: "grey.200" }}>
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "inherit" }}>View Event</Typography>
          <ChevronRightRoundedIcon sx={{ fontSize: "1rem" }} />
        </Box>
        <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
          {formatVol(event.volume)}
        </Typography>
      </Box>
    </Box>
  );
}

export function SportsMarketsHub({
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
  const [navId, setNavId] = useState<string>("all"); // "all" | "live" | "futures" | sport.id | league.id
  const [expandedSports, setExpandedSports] = useState<Record<string, boolean>>({});
  const [viewFilter, setViewFilter] = useState<"all" | "games" | "props">("all");

  const activeLeague = useMemo(() => {
    for (const g of SPORT_GROUPS) {
      if (g.id === navId) return { label: g.label, tagSlug: g.tagSlug, pattern: g.pattern };
      const l = g.leagues.find((x) => x.id === navId);
      if (l) return { label: l.label, tagSlug: l.tagSlug, pattern: l.pattern };
    }
    return null;
  }, [navId]);

  const useServerTag = Boolean(activeLeague?.tagSlug);
  const subFeed = usePredictMarkets({
    category: "sports",
    tag: activeLeague?.tagSlug ?? "",
    q: "",
    sort: "volume24hr",
  });

  // Pre-compute matchups for base events
  const baseMatchups = useMemo(() => {
    const map = new Map<string, ResolvedMatchup | null>();
    for (const ev of baseEvents) map.set(ev.id, extractMatchup(ev));
    return map;
  }, [baseEvents]);

  const counts = useMemo(() => {
    let live = 0;
    let futures = 0;
    const bySport: Record<string, number> = {};
    for (const ev of baseEvents) {
      if (ev.live && !ev.ended) live++;
      if (!baseMatchups.get(ev.id)) futures++;
      const hay = sportHaystack(ev);
      for (const g of SPORT_GROUPS) {
        if (g.pattern.test(hay)) bySport[g.id] = (bySport[g.id] ?? 0) + 1;
        for (const l of g.leagues) {
          if (l.pattern.test(hay)) bySport[l.id] = (bySport[l.id] ?? 0) + 1;
        }
      }
    }
    return { all: baseEvents.length, live, futures, bySport };
  }, [baseEvents, baseMatchups]);

  const displayedEvents = useMemo(() => {
    let pool: PredictEvent[];
    if (useServerTag && activeLeague) {
      const seen = new Set<string>();
      pool = [];
      for (const ev of subFeed.events) {
        if (!seen.has(ev.id)) {
          seen.add(ev.id);
          pool.push(ev);
        }
      }
      for (const ev of baseEvents) {
        if (!seen.has(ev.id) && activeLeague.pattern.test(sportHaystack(ev))) {
          seen.add(ev.id);
          pool.push(ev);
        }
      }
    } else if (navId === "live") {
      pool = baseEvents.filter((ev) => ev.live && !ev.ended);
    } else if (navId === "futures") {
      pool = baseEvents.filter((ev) => !extractMatchup(ev));
    } else {
      pool = baseEvents;
    }

    if (viewFilter === "games") {
      pool = pool.filter((ev) => Boolean(extractMatchup(ev)));
    } else if (viewFilter === "props") {
      pool = pool.filter((ev) => !extractMatchup(ev) || ev.markets.length > 2);
    }
    return pool;
  }, [useServerTag, activeLeague, subFeed.events, baseEvents, navId, viewFilter]);

  const isLoading = useServerTag ? subFeed.loading && displayedEvents.length === 0 : baseLoading && displayedEvents.length === 0;
  const isLoadingMore = useServerTag ? subFeed.loadingMore : baseLoadingMore;
  const effectiveHasMore = useServerTag ? subFeed.hasMore : baseHasMore;
  const handleLoadMore = useServerTag ? subFeed.loadMore : onBaseLoadMore;
  const isFailed = useServerTag ? subFeed.failed && displayedEvents.length === 0 : baseFailed && displayedEvents.length === 0;
  const handleRetry = useServerTag ? subFeed.retry : onBaseRetry;

  const heading =
    navId === "all"
      ? "Sports"
      : navId === "live"
        ? "Sports Live"
        : navId === "futures"
          ? "Sports Futures"
          : (activeLeague?.label ?? "Sports");

  const toggleExpand = (id: string) => {
    setExpandedSports((prev) => ({ ...prev, [id]: !prev[id] }));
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
      {/* Left Sticky Sports Sidebar */}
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
        {[
          { id: "all", label: "All", count: counts.all, kind: "all" as const },
          { id: "live", label: "Live", count: counts.live, kind: "live" as const },
          { id: "futures", label: "Futures", count: counts.futures, kind: "futures" as const },
        ].map((item) => {
          const active = navId === item.id;
          return (
            <ButtonBase
              key={item.id}
              onClick={() => setNavId(item.id)}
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
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                {item.kind === "live" ? (
                  <Box
                    sx={{
                      width: "0.625rem",
                      height: "0.625rem",
                      borderRadius: "50%",
                      backgroundColor: "#EF4444",
                      boxShadow: "0 0 8px rgba(239,68,68,0.7)",
                      mx: "0.375rem",
                    }}
                  />
                ) : item.kind === "futures" ? (
                  <BarChartRoundedIcon sx={{ fontSize: "1.375rem", color: active ? "common.black" : "grey.200" }} />
                ) : (
                  <PublicRoundedIcon sx={{ fontSize: "1.375rem", color: "#22C55E" }} />
                )}
                <Typography sx={{ fontSize: "1rem", fontWeight: active ? 700 : 600, color: "inherit", whiteSpace: "nowrap" }}>
                  {item.label}
                </Typography>
              </Box>
              {item.count > 0 && (
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                  {item.count}
                </Typography>
              )}
            </ButtonBase>
          );
        })}

        <Box
          sx={{
            display: { xs: "none", md: "block" },
            height: "0.0625rem",
            backgroundColor: "rgba(255,255,255,0.06)",
            my: "0.75rem",
          }}
        />
        <Typography
          sx={{
            display: { xs: "none", md: "block" },
            px: "0.875rem",
            pb: "0.375rem",
            fontSize: "0.8125rem",
            fontWeight: 800,
            letterSpacing: "0.08em",
            color: "grey.200",
          }}
        >
          ALL SPORTS
        </Typography>

        {SPORT_GROUPS.map((sport) => {
          const Icon = sport.icon;
          const active = navId === sport.id;
          const expanded = Boolean(expandedSports[sport.id]) || sport.leagues.some((l) => l.id === navId);
          const count = counts.bySport[sport.id] ?? 0;
          return (
            <Box key={sport.id} sx={{ display: "flex", flexDirection: "column" }}>
              <ButtonBase
                onClick={() => {
                  setNavId(sport.id);
                  if (sport.leagues.length > 1) toggleExpand(sport.id);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: { xs: "auto", md: "100%" },
                  height: "2.875rem",
                  px: "0.875rem",
                  borderRadius: "0.75rem",
                  gap: "0.75rem",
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
                  <Icon sx={{ fontSize: "1.375rem", color: sport.color, flexShrink: 0 }} />
                  <Typography noWrap sx={{ fontSize: "1rem", fontWeight: active ? 700 : 600, color: "inherit" }}>
                    {sport.label}
                  </Typography>
                </Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", flexShrink: 0 }}>
                  {count > 0 && (
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                      {count}
                    </Typography>
                  )}
                  {sport.leagues.length > 1 && (
                    <KeyboardArrowDownRoundedIcon
                      sx={{
                        display: { xs: "none", md: "block" },
                        fontSize: "1.25rem",
                        color: "grey.200",
                        transform: expanded ? "rotate(180deg)" : "rotate(0deg)",
                        transition: "transform 160ms ease",
                      }}
                    />
                  )}
                </Box>
              </ButtonBase>

              {sport.leagues.length > 1 && (
                <Collapse in={expanded} sx={{ display: { xs: "none", md: "block" } }}>
                  <Box sx={{ display: "flex", flexDirection: "column", pl: "2.125rem", pr: "0.25rem", py: "0.125rem", gap: "0.125rem" }}>
                    {sport.leagues.map((league) => {
                      const lActive = navId === league.id;
                      const lCount = counts.bySport[league.id] ?? 0;
                      return (
                        <ButtonBase
                          key={league.id}
                          onClick={() => setNavId(league.id)}
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            height: "2.5rem",
                            px: "0.75rem",
                            borderRadius: "0.625rem",
                            backgroundColor: lActive ? "rgba(255,255,255,0.09)" : "transparent",
                            color: lActive ? "common.black" : "grey.200",
                            "&:hover": { backgroundColor: "rgba(255,255,255,0.05)", color: "common.black" },
                          }}
                        >
                          <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: lActive ? 700 : 600, color: "inherit" }}>
                            {league.label}
                          </Typography>
                          {lCount > 0 && (
                            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                              {lCount}
                            </Typography>
                          )}
                        </ButtonBase>
                      );
                    })}
                  </Box>
                </Collapse>
              )}
            </Box>
          );
        })}
      </Box>

      {/* Right Main Sports Feed */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "1.125rem", minWidth: 0 }}>
        {/* Header Bar: Title + Games / Props Filter Pills */}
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
            {heading}
          </Typography>
          {(
            [
              { id: "all", label: "All" },
              { id: "games", label: "Games" },
              { id: "props", label: "Props & Futures" },
            ] as const
          ).map((pill) => {
            const active = viewFilter === pill.id;
            return (
              <ButtonBase
                key={pill.id}
                onClick={() => setViewFilter(pill.id)}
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

        {/* Matchup & Futures Grid */}
        {isLoading ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(18.5rem, 1fr))", gap: "0.875rem" }}>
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
              {isFailed ? `Couldn't load ${heading} markets` : `No active ${heading.toLowerCase()} markets right now`}
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "26rem" }}>
              {isFailed
                ? "The market feed timed out. Retry to load live sports markets."
                : "Try selecting another sport or switching back to All."}
            </Typography>
            <ButtonBase
              onClick={() => {
                if (isFailed) {
                  handleRetry();
                } else {
                  setNavId("all");
                  setViewFilter("all");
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
              {displayedEvents.map((ev) => {
                const matchup = extractMatchup(ev);
                return matchup ? (
                  <SportsMatchupCard
                    key={ev.id}
                    event={ev}
                    matchup={matchup}
                    onSelect={onSelectEvent}
                  />
                ) : (
                  <MarketCard
                    key={ev.id}
                    event={ev}
                    onSelect={onSelectEvent}
                    onQuickOutcome={onQuickOutcome}
                  />
                );
              })}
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
