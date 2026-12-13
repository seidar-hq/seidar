"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import InputBase from "@mui/material/InputBase";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { styled, useTheme } from "@mui/material/styles";
import type { SvgIconComponent } from "@mui/icons-material";
import AccessTimeRoundedIcon from "@mui/icons-material/AccessTimeRounded";
import AltRouteOutlinedIcon from "@mui/icons-material/AltRouteOutlined";
import AutoModeOutlinedIcon from "@mui/icons-material/AutoModeOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CloseIcon from "@mui/icons-material/Close";
import ContentPasteOutlinedIcon from "@mui/icons-material/ContentPasteOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import LocalFireDepartmentOutlinedIcon from "@mui/icons-material/LocalFireDepartmentOutlined";
import OnlinePredictionRoundedIcon from "@mui/icons-material/OnlinePredictionRounded";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import SpaceDashboardOutlinedIcon from "@mui/icons-material/SpaceDashboardOutlined";
import SwapHorizOutlinedIcon from "@mui/icons-material/SwapHorizOutlined";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { MODAL } from "@/components/common/GlassDialog";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import TokenLogo from "@/components/common/TokenLogo";
import { marketHref, useLendMarkets } from "@/components/earn/lendData";
import { apyText, useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { SearchIcon } from "@/components/icons/HeaderIcons";
import { assetHref, compactUsd, priceText, useMarketAssets } from "@/components/market/marketData";
import { fmtCents, fmtCompactUsd, usePredictMarkets, type PredictEvent } from "@/components/predict/usePredict";
import { fmtPx, usePerpsMarket } from "@/components/trade/perps/usePerps";
import { apiJson } from "@/lib/api";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED } from "@/lib/features";
import { shortAddress } from "@/lib/format";
import { publicJson } from "@/lib/session";
import { defaultWalletName } from "@/lib/walletName";
import { isStellarAddress } from "@/lib/wallets";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";
import { SEARCH_TOPICS, useTypewriter } from "./useTypewriter";

const UP = "#01BA64";
const DOWN = "#FF2D55";
const RECENT_KEY = "seidar:search:recent:v1";

type SearchTab = "all" | "tokens" | "perps" | "predict" | "lend" | "traders";

const TABS: { id: SearchTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "tokens", label: "Tokens" },
  { id: "perps", label: "Perps" },
  { id: "predict", label: "Predict" },
  { id: "lend", label: "Lend" },
  { id: "traders", label: "Traders" },
];

type RecentEntry = {
  id: string;
  label: string;
  sub?: string;
  route: string;
  kind: "token" | "perps" | "predict" | "lend" | "trader" | "page";
  code?: string;
  issuer?: string | null;
  contract?: string | null;
  icon?: string | null;
  avatarAddress?: string;
  avatarSrc?: string | null;
};

type Person = { address: string; username: string | null; avatar: string | null };

type SearchToken = {
  id: string;
  code: string;
  name: string | null;
  domain: string | null;
  issuer: string | null;
  contract: string | null;
  icon: string | null;
  price: number | null;
  change24h: number | null;
  volume24h: number;
  marketCap: number;
};

type Page = { id: string; name: string; route: string; Icon: SvgIconComponent };

const PAGES: Page[] = [
  { id: "portfolio", name: "Portfolio", route: "/portfolio", Icon: SpaceDashboardOutlinedIcon },
  ...(DISCOVER_ENABLED ? [{ id: "discover", name: "Discover wallets", route: "/discover", Icon: TravelExploreOutlinedIcon }] : []),
  ...(AUTOMATIONS_ENABLED ? [{ id: "automations", name: "Automations", route: "/automations", Icon: AutoModeOutlinedIcon }] : []),
  { id: "dex", name: "Swap", route: "/trade/dex", Icon: SwapHorizOutlinedIcon },
  { id: "perps", name: "Perps", route: "/trade/perps", Icon: ShowChartOutlinedIcon },
  { id: "predict", name: "Predict", route: "/trade/predict", Icon: OnlinePredictionRoundedIcon },
  { id: "bridge", name: "Bridge", route: "/trade/bridge", Icon: AltRouteOutlinedIcon },
  { id: "activity", name: "Activity (history)", route: "/portfolio?tab=activity", Icon: ReceiptLongOutlinedIcon },
  { id: "earn", name: "Earn", route: "/earn", Icon: SavingsOutlinedIcon },
  { id: "lend-borrow", name: "Lend & Borrow", route: "/earn/lending&borrow", Icon: HandshakeOutlinedIcon },
  { id: "pools", name: "Pools", route: "/earn/pools", Icon: WaterOutlinedIcon },
  { id: "vaults", name: "Vaults", route: "/earn/vaults", Icon: SavingsOutlinedIcon },
  { id: "settings", name: "Settings", route: "/settings", Icon: SettingsOutlinedIcon },
];

const ResultsScroller = styled(Box)({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: "1.375rem",
  padding: "0.875rem 1.375rem 1.375rem",
  scrollbarWidth: "thin",
});

const CloseButton = styled(IconButton)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    width: "2.375rem",
    height: "2.375rem",
    color: dark ? "#D0D5DD" : theme.palette.common.black,
    backgroundColor: dark ? "rgba(255,255,255,0.06)" : theme.palette.grey[800],
    border: `0.0625rem solid ${dark ? "rgba(255,255,255,0.08)" : theme.palette.border.main1000}`,
    "&:hover": { backgroundColor: dark ? "rgba(255,255,255,0.12)" : theme.palette.grey[300] },
    "& svg": { fontSize: "1.25rem" },
    flexShrink: 0,
  };
});

function readRecent(): RecentEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && typeof r.id === "string" && typeof r.label === "string" && typeof r.route === "string").slice(0, 6);
  } catch {
    return [];
  }
}

function writeRecent(entries: RecentEntry[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(entries.slice(0, 6)));
  } catch {
    /* ignore storage limits */
  }
}

function TagChip({ children }: { children: React.ReactNode }) {
  const dark = useTheme().palette.mode === "dark";
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        height: "1.375rem",
        px: "0.5rem",
        borderRadius: "0.375rem",
        fontSize: "0.75rem",
        fontWeight: 500,
        lineHeight: 1,
        backgroundColor: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
        color: dark ? "#A4ACB9" : "grey.600",
        flexShrink: 0,
      }}
    >
      {children}
    </Box>
  );
}

function SearchListRow({
  onClick,
  active,
  leftIcon,
  title,
  badges,
  subtitle,
  rightTop,
  rightBottom,
}: {
  onClick: () => void;
  active?: boolean;
  leftIcon: React.ReactNode;
  title: string;
  badges?: React.ReactNode;
  subtitle?: string | null;
  rightTop?: React.ReactNode;
  rightBottom?: React.ReactNode;
}) {
  const dark = useTheme().palette.mode === "dark";
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.9375rem",
        width: "100%",
        px: "0.75rem",
        py: "0.75rem",
        borderRadius: "0.75rem",
        textAlign: "left",
        backgroundColor: active ? (dark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)") : "transparent",
        transition: "background-color 0.14s ease",
        "&:hover": { backgroundColor: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)" },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.875rem", minWidth: 0, flex: 1 }}>
        <Box sx={{ flexShrink: 0, display: "flex", alignItems: "center" }}>{leftIcon}</Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
            <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }} noWrap>
              {title}
            </Typography>
            {badges}
          </Box>
          {subtitle && (
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200", mt: "0.125rem" }} noWrap>
              {subtitle}
            </Typography>
          )}
        </Box>
      </Box>
      {(rightTop || rightBottom) && (
        <Box sx={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
          {rightTop}
          {rightBottom}
        </Box>
      )}
    </ButtonBase>
  );
}

function PctChange({ v }: { v: number | null }) {
  if (v == null || !Number.isFinite(v)) return null;
  const up = v >= 0;
  return (
    <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: up ? UP : DOWN, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", mt: "0.0625rem" }}>
      {up ? "▲" : "▼"} {Math.abs(v).toFixed(2)}%
    </Typography>
  );
}

function TypedSearchWord() {
  const typed = useTypewriter(SEARCH_TOPICS, true);
  return (
    <Typography noWrap sx={{ fontSize: "1.1875rem", fontWeight: 500, color: "common.black" }}>
      {typed}
    </Typography>
  );
}

function SearchDialogBody({
  handleClose,
  onOpenSettings,
}: {
  handleClose: () => void;
  onOpenSettings?: () => void;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [tab, setTab] = useState<SearchTab>("all");
  const [recent, setRecent] = useState<RecentEntry[]>(() => readRecent());
  const [people, setPeople] = useState<Person[]>([]);
  const [peopleBusy, setPeopleBusy] = useState(false);
  const [searchedPredict, setSearchedPredict] = useState<PredictEvent[]>([]);
  const [predictBusy, setPredictBusy] = useState(false);

  const { assets } = useMarketAssets();
  const { tokens: swapTokens } = useTokenCatalogue();
  const { market: perpsMarket } = usePerpsMarket();
  const { events: predictEvents } = usePredictMarkets({ category: "trending", q: "", sort: "volume24hr" });
  const { markets: lendMarkets } = useLendMarkets();
  const { rows: vaultRows } = useVaultList();

  // Start typing immediately if user presses a printable character before clicking the input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (focused) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1) {
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focused]);

  const term = query.trim();

  // Traders / people search (debounced against API when >= 2 chars).
  useEffect(() => {
    if (term.length < 2) {
      setPeople([]);
      setPeopleBusy(false);
      return;
    }
    let live = true;
    setPeopleBusy(true);
    const t = setTimeout(() => {
      void publicJson<{ ok?: boolean; results?: Person[] }>(`/api/profiles/search?q=${encodeURIComponent(term)}`).then((r) => {
        if (!live) return;
        setPeople(r?.ok ? (r.results ?? []) : []);
        setPeopleBusy(false);
      });
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);

  // Live prediction markets search across the full Polymarket catalog when typing >= 2 chars.
  useEffect(() => {
    if (term.length < 2) {
      setSearchedPredict([]);
      setPredictBusy(false);
      return;
    }
    let live = true;
    setPredictBusy(true);
    const t = setTimeout(() => {
      void apiJson<{ ok?: boolean; events?: PredictEvent[] }>(
        `/api/predict/markets?category=all&sort=volume24hr&q=${encodeURIComponent(term)}&limit=16`,
      )
        .then((r) => {
          if (!live) return;
          setSearchedPredict(r?.ok && Array.isArray(r.events) ? r.events : []);
          setPredictBusy(false);
        })
        .catch(() => {
          if (!live) return;
          setSearchedPredict([]);
          setPredictBusy(false);
        });
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);

  const allTokens = useMemo<SearchToken[]>(() => {
    const out: SearchToken[] = [];
    const seen = new Set<string>();
    const keyOf = (code: string, issuer: string | null, contract: string | null) =>
      `${code.toUpperCase()}:${issuer ?? contract ?? "native"}`;
    for (const a of assets) {
      const k = keyOf(a.code, a.issuer, a.contract);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({
        id: a.id,
        code: a.code,
        name: a.name && a.name !== a.code ? a.name : null,
        domain: a.domain ?? null,
        issuer: a.issuer,
        contract: a.contract,
        icon: a.icon,
        price: a.price,
        change24h: a.change24h,
        volume24h: a.volume24h ?? a.volume7d ?? 0,
        marketCap: a.marketCap ?? 0,
      });
    }
    for (const t of swapTokens) {
      const k = keyOf(t.code, t.issuer, t.contract);
      if (seen.has(k)) continue;
      seen.add(k);
      const id = t.code.toUpperCase() === "XLM" && !t.issuer ? "XLM" : `${t.code}:${t.issuer ?? t.contract}`;
      out.push({
        id,
        code: t.code,
        name: t.name && t.name !== t.code ? t.name : null,
        domain: null,
        issuer: t.issuer,
        contract: t.contract,
        icon: t.icon ?? null,
        price: null,
        change24h: null,
        volume24h: 0,
        marketCap: 0,
      });
    }
    return out;
  }, [assets, swapTokens]);

  const spotlightTokens = useMemo(() => {
    const ranked = allTokens
      .filter((t) => t.price != null && t.change24h != null && t.code !== "USDC")
      .sort((a, b) => Math.abs(b.change24h ?? 0) * Math.log10(10 + b.volume24h) - Math.abs(a.change24h ?? 0) * Math.log10(10 + a.volume24h));
    if (ranked.length >= 4) return ranked.slice(0, 4);
    return allTokens.filter((t) => t.price != null).slice(0, 4);
  }, [allTokens]);

  const trendingTokens = useMemo(() => {
    return allTokens
      .filter((t) => t.price != null)
      .sort((a, b) => b.volume24h + b.marketCap * 0.05 - (a.volume24h + a.marketCap * 0.05))
      .slice(0, 6);
  }, [allTokens]);

  const matchedTokens = useMemo(() => {
    const q = term.toLowerCase();
    if (!q) return trendingTokens;
    const score = (t: SearchToken) => {
      const c = t.code.toLowerCase();
      const n = (t.name ?? "").toLowerCase();
      if (c === q) return 0;
      if (c.startsWith(q)) return 1;
      if (n.startsWith(q)) return 2;
      if (c.includes(q) || n.includes(q) || (t.issuer ?? "").toLowerCase() === q || (t.contract ?? "").toLowerCase() === q) return 3;
      return 99;
    };
    return allTokens
      .map((t) => ({ t, s: score(t) }))
      .filter((x) => x.s < 99)
      .sort((a, b) => a.s - b.s || b.t.volume24h - a.t.volume24h)
      .slice(0, 8)
      .map((x) => x.t);
  }, [allTokens, trendingTokens, term]);

  const matchedPredict = useMemo(() => {
    const q = term.toLowerCase();
    if (!q) return predictEvents.slice(0, tab === "predict" ? 12 : 4);
    const words = q.split(/\s+/).filter(Boolean);
    const matchesEv = (e: PredictEvent) => {
      const hay = [
        e.title,
        e.subtitle ?? "",
        e.category,
        e.slug,
        e.homeTeamName ?? "",
        e.awayTeamName ?? "",
        ...(e.tags ?? []),
        ...(e.markets ?? []).flatMap((m) => [m.question, m.groupItemTitle, ...(m.outcomes ?? [])]),
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    const localHits = predictEvents.filter(matchesEv);
    const merged: PredictEvent[] = [];
    const seen = new Set<string>();
    for (const ev of [...searchedPredict, ...localHits]) {
      if (!ev.id || seen.has(ev.id)) continue;
      seen.add(ev.id);
      merged.push(ev);
    }
    return merged.slice(0, tab === "predict" ? 14 : 5);
  }, [predictEvents, searchedPredict, term, tab]);

  const matchedLend = useMemo(() => {
    const q = term.toLowerCase();
    const mktMatches = (q
      ? lendMarkets.filter((m) => m.code.toLowerCase().includes(q) || m.poolName.toLowerCase().includes(q) || m.protocol.toLowerCase().includes(q))
      : [...lendMarkets].sort((a, b) => b.suppliedUsd - a.suppliedUsd)
    ).slice(0, tab === "lend" ? 6 : 2);
    const vMatches = (q
      ? vaultRows.filter((v) => v.name.toLowerCase().includes(q) || v.assetCode.toLowerCase().includes(q) || v.protocol.toLowerCase().includes(q))
      : [...vaultRows].sort((a, b) => b.tvlUsd - a.tvlUsd)
    ).slice(0, tab === "lend" ? 4 : 2);
    return { markets: mktMatches, vaults: vMatches };
  }, [lendMarkets, vaultRows, term, tab]);

  const perpsMatches = useMemo(() => {
    const q = term.toLowerCase();
    if (!q || "xlm-perp perps perpetual zenex".includes(q) || "xlm/usd".includes(q) || "leverage".includes(q)) {
      return true;
    }
    return false;
  }, [term]);

  const matchedPages = useMemo(() => {
    if (!term) return [];
    const q = term.toLowerCase();
    return PAGES.filter((p) => p.name.toLowerCase().includes(q) || p.route.toLowerCase().includes(q));
  }, [term]);

  const directAddressMatch = isStellarAddress(term.toUpperCase()) ? term.toUpperCase() : null;

  const activeId = useMemo(() => {
    const match = [...PAGES]
      .sort((a, b) => b.route.length - a.route.length)
      .find((p) => pathname === p.route || pathname.startsWith(`${p.route}/`));
    return match?.id;
  }, [pathname]);

  const saveAndGo = (route: string, entry?: RecentEntry) => {
    if (entry) {
      const next = [entry, ...recent.filter((r) => r.id !== entry.id)].slice(0, 6);
      setRecent(next);
      writeRecent(next);
    }
    if (route === "/settings" && onOpenSettings) {
      handleClose();
      onOpenSettings();
      return;
    }
    router.push(route);
    handleClose();
  };

  const handlePaste = async () => {
    try {
      const clip = (await navigator.clipboard?.readText())?.trim() ?? "";
      if (clip) {
        setQuery(clip);
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const chipBg = dark ? "rgba(255,255,255,0.06)" : theme.palette.surfaceBg.softInset;
  const chipHover = dark ? "rgba(255,255,255,0.10)" : theme.palette.grey[300];
  const hairline = dark ? "rgba(255,255,255,0.07)" : theme.palette.border.main1000;

  const showTokens = tab === "all" || tab === "tokens";
  const showPerps = tab === "all" || tab === "perps";
  const showPredict = tab === "all" || tab === "predict";
  const showLend = tab === "all" || tab === "lend";
  const showTraders = tab === "all" || tab === "traders";
  const isSearching = (predictBusy && showPredict) || (peopleBusy && showTraders);

  const hasAnyResults =
    (showTokens && matchedTokens.length > 0) ||
    (showPerps && perpsMatches) ||
    (showPredict && matchedPredict.length > 0) ||
    (showLend && (matchedLend.markets.length > 0 || matchedLend.vaults.length > 0)) ||
    (showTraders && (people.length > 0 || !!directAddressMatch)) ||
    matchedPages.length > 0;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%", height: "100%" }}>
      {/* Top search bar: Search <typewriter> until clicked + Paste + our X close button */}
      <Box
        onClick={() => inputRef.current?.focus()}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "0.875rem",
          px: "1.375rem",
          py: "1.0625rem",
          borderBottom: `0.0625rem solid ${hairline}`,
          cursor: "text",
        }}
      >
        <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "1.375rem", height: "1.375rem", color: "grey.200", flexShrink: 0 }}>
          {isSearching ? (
            <CircularProgress size={18} thickness={4.5} sx={{ color: "inherit" }} />
          ) : (
            <SearchIcon size="1.375rem" />
          )}
        </Box>

        <Box sx={{ position: "relative", flex: 1, minWidth: 0, display: "flex", alignItems: "center" }}>
          {!query && !focused && (
            <Box
              aria-hidden
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                gap: "0.375rem",
                pointerEvents: "none",
                overflow: "hidden",
              }}
            >
              <Typography sx={{ fontSize: "1.1875rem", fontWeight: 500, color: "grey.200", flexShrink: 0 }}>
                Search
              </Typography>
              <Box sx={{ display: "inline-flex", alignItems: "center", minWidth: 0 }}>
                <TypedSearchWord />
                <Box
                  component="span"
                  sx={{
                    width: "0.1rem",
                    height: "1.25rem",
                    ml: "0.15rem",
                    backgroundColor: "common.black",
                    flexShrink: 0,
                    "@keyframes seidarSearchModalCaret": {
                      "0%, 49%": { opacity: 1 },
                      "50%, 100%": { opacity: 0 },
                    },
                    animation: "seidarSearchModalCaret 1s steps(1) infinite",
                  }}
                />
              </Box>
            </Box>
          )}
          <InputBase
            inputRef={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={focused ? "Search tokens, perps, predictions, lend, traders..." : ""}
            fullWidth
            inputProps={{ "aria-label": "Search tokens, perps, predictions, lending markets and traders" }}
            sx={{
              fontSize: "1.1875rem",
              fontWeight: 500,
              color: "common.black",
              "& input": { p: 0, "&::placeholder": { color: theme.palette.grey[200], opacity: 1 } },
            }}
          />
        </Box>

        <Box
          onClick={(e) => e.stopPropagation()}
          sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexShrink: 0 }}
        >
          <ButtonBase
            onClick={() => void handlePaste()}
            aria-label="Paste from clipboard"
            sx={{
              height: "2.375rem",
              px: "0.875rem",
              gap: "0.4375rem",
              borderRadius: "0.625rem",
              backgroundColor: chipBg,
              border: `0.0625rem solid ${hairline}`,
              color: dark ? "#D0D5DD" : "common.black",
              fontSize: "0.875rem",
              fontWeight: 500,
              "&:hover": { backgroundColor: chipHover },
            }}
          >
            <ContentPasteOutlinedIcon sx={{ fontSize: "1rem" }} />
            <span>Paste</span>
          </ButtonBase>

          <CloseButton onClick={handleClose} aria-label="Close search">
            <CloseIcon />
          </CloseButton>
        </Box>
      </Box>

      {/* Category tabs row */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: "0.375rem",
          px: "1.25rem",
          pt: "0.75rem",
          pb: "0.5rem",
          overflowX: "auto",
          flexShrink: 0,
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
        }}
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <ButtonBase
              key={t.id}
              onClick={() => setTab(t.id)}
              sx={{
                height: "2.375rem",
                px: "1rem",
                borderRadius: "0.625rem",
                fontSize: "0.9375rem",
                fontWeight: active ? 600 : 500,
                whiteSpace: "nowrap",
                backgroundColor: active ? (dark ? "rgba(255,255,255,0.10)" : theme.palette.grey[800]) : "transparent",
                color: active ? "common.black" : "grey.200",
                transition: "background-color 0.14s ease, color 0.14s ease",
                "&:hover": { color: "common.black", backgroundColor: dark ? "rgba(255,255,255,0.06)" : theme.palette.grey[100] },
              }}
            >
              {t.label}
            </ButtonBase>
          );
        })}
      </Box>

      <ResultsScroller>
        {/* Recent chips */}
        {!term && tab === "all" && recent.length > 0 && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem", color: "grey.200" }}>
                <AccessTimeRoundedIcon sx={{ fontSize: "1.125rem" }} />
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>Recent</Typography>
              </Box>
              <ButtonBase
                onClick={() => {
                  setRecent([]);
                  writeRecent([]);
                }}
                sx={{ fontSize: "0.875rem", color: "grey.200", borderRadius: "0.25rem", px: "0.25rem", "&:hover": { color: "common.black" } }}
              >
                Clear All
              </ButtonBase>
            </Box>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: "0.5625rem" }}>
              {recent.map((r) => (
                <ButtonBase
                  key={r.id}
                  onClick={() => saveAndGo(r.route, r)}
                  sx={{
                    height: "2.5rem",
                    pl: "0.5rem",
                    pr: "0.9375rem",
                    gap: "0.5rem",
                    borderRadius: "999rem",
                    backgroundColor: chipBg,
                    border: `0.0625rem solid ${hairline}`,
                    transition: "background-color 0.14s ease",
                    "&:hover": { backgroundColor: chipHover },
                  }}
                >
                  {r.code ? (
                    <TokenLogo code={r.code} issuer={r.issuer ?? null} contract={r.contract ?? null} src={r.icon ?? null} size="1.5rem" />
                  ) : r.avatarAddress ? (
                    <ProfileAvatar address={r.avatarAddress} src={r.avatarSrc ?? null} size="1.5rem" />
                  ) : (
                    <Box sx={{ width: "1.5rem", height: "1.5rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: dark ? "rgba(255,255,255,0.08)" : theme.palette.grey[300] }}>
                      <AccessTimeRoundedIcon sx={{ fontSize: "0.875rem", color: "grey.200" }} />
                    </Box>
                  )}
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", maxWidth: "11rem" }} noWrap>
                    {r.label}
                  </Typography>
                  {r.sub && (
                    <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }} noWrap>
                      {r.sub}
                    </Typography>
                  )}
                </ButtonBase>
              ))}
            </Box>
          </Box>
        )}

        {/* Spotlight Tokens */}
        {!term && (tab === "all" || tab === "tokens") && spotlightTokens.length > 0 && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
            <ButtonBase
              onClick={() => saveAndGo("/trade/dex")}
              sx={{ alignSelf: "flex-start", gap: "0.375rem", color: "grey.200", "&:hover": { color: "common.black" } }}
            >
              <WorkspacePremiumOutlinedIcon sx={{ fontSize: "1.125rem" }} />
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "inherit" }}>Spotlight Tokens</Typography>
              <ChevronRightRoundedIcon sx={{ fontSize: "1.125rem" }} />
            </ButtonBase>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: "0.5625rem" }}>
              {spotlightTokens.map((t) => {
                const route = assetHref({ code: t.code, issuer: t.issuer, contract: t.contract });
                const up = (t.change24h ?? 0) >= 0;
                return (
                  <ButtonBase
                    key={`spot:${t.id}`}
                    onClick={() =>
                      saveAndGo(route, {
                        id: `token:${t.id}`,
                        label: t.code,
                        sub: "Token",
                        route,
                        kind: "token",
                        code: t.code,
                        issuer: t.issuer,
                        contract: t.contract,
                        icon: t.icon,
                      })
                    }
                    sx={{
                      height: "2.5rem",
                      pl: "0.5rem",
                      pr: "0.9375rem",
                      gap: "0.5rem",
                      borderRadius: "999rem",
                      backgroundColor: chipBg,
                      border: `0.0625rem solid ${hairline}`,
                      transition: "background-color 0.14s ease",
                      "&:hover": { backgroundColor: chipHover },
                    }}
                  >
                    <TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="1.5rem" />
                    <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
                      {t.code}
                    </Typography>
                    {t.change24h != null && (
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: up ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                        {up ? "▲" : "▼"} {Math.abs(t.change24h).toFixed(2)}%
                      </Typography>
                    )}
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>
        )}

        {/* Default "Trending across Seidar" mixed feed when tab === "all" && !term */}
        {!term && tab === "all" && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem", mb: "0.3125rem", color: "grey.200" }}>
              <LocalFireDepartmentOutlinedIcon sx={{ fontSize: "1.125rem" }} />
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
                Trending across Seidar
              </Typography>
            </Box>

            {trendingTokens.slice(0, 3).map((t) => {
              const route = assetHref({ code: t.code, issuer: t.issuer, contract: t.contract });
              const addrHint = t.contract ? shortAddress(t.contract, 4, 4) : t.issuer ? shortAddress(t.issuer, 4, 4) : t.domain ?? "Native";
              return (
                <SearchListRow
                  key={`tr-tok:${t.id}`}
                  onClick={() =>
                    saveAndGo(route, {
                      id: `token:${t.id}`,
                      label: t.code,
                      sub: "Token",
                      route,
                      kind: "token",
                      code: t.code,
                      issuer: t.issuer,
                      contract: t.contract,
                      icon: t.icon,
                    })
                  }
                  leftIcon={<TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="2.625rem" />}
                  title={t.code}
                  badges={<TagChip>Token</TagChip>}
                  subtitle={`${t.name ?? t.code} · ${addrHint}`}
                  rightTop={
                    <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>
                      {priceText(t.price)}
                    </Typography>
                  }
                  rightBottom={<PctChange v={t.change24h} />}
                />
              );
            })}

            <SearchListRow
              onClick={() =>
                saveAndGo("/trade/perps", {
                  id: "perps:xlm",
                  label: "XLM/USD",
                  sub: "Perps",
                  route: "/trade/perps",
                  kind: "perps",
                  code: "XLM",
                })
              }
              leftIcon={<TokenLogo code="XLM" size="2.625rem" />}
              title="XLM/USD"
              badges={
                <>
                  <TagChip>Perps</TagChip>
                  {perpsMarket?.limits?.maxLeverage && <TagChip>{perpsMarket.limits.maxLeverage}x</TagChip>}
                </>
              }
              subtitle="Zenex · Perpetual futures on Stellar"
              rightTop={
                <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>
                  {perpsMarket?.price?.mid != null ? `$${fmtPx(perpsMarket.price.mid)}` : "—"}
                </Typography>
              }
              rightBottom={<PctChange v={perpsMarket?.stats24h?.changePct ?? null} />}
            />

            {matchedPredict.slice(0, 3).map((ev) => {
              const m = ev.primaryMarket;
              const p0 = m?.outcomePrices?.[0] ?? null;
              const route = `/trade/predict?event=${encodeURIComponent(ev.slug)}`;
              return (
                <SearchListRow
                  key={`tr-pred:${ev.id}`}
                  onClick={() =>
                    saveAndGo(route, {
                      id: `pred:${ev.slug}`,
                      label: ev.title,
                      sub: "Predict",
                      route,
                      kind: "predict",
                      icon: ev.icon ?? ev.image,
                    })
                  }
                  leftIcon={
                    ev.icon || ev.image ? (
                      <Box
                        component="img"
                        src={ev.icon ?? ev.image ?? ""}
                        alt=""
                        sx={{ width: "2.625rem", height: "2.625rem", borderRadius: "0.5rem", objectFit: "cover" }}
                      />
                    ) : (
                      <Box sx={{ width: "2.625rem", height: "2.625rem", borderRadius: "0.5rem", display: "grid", placeItems: "center", backgroundColor: chipBg }}>
                        <OnlinePredictionRoundedIcon sx={{ fontSize: "1.25rem", color: "grey.200" }} />
                      </Box>
                    )
                  }
                  title={ev.title}
                  badges={<TagChip>Predict</TagChip>}
                  subtitle={`${ev.category} · ${fmtCompactUsd(ev.volume24hr || ev.volume)} Vol`}
                  rightTop={
                    p0 != null ? (
                      <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: UP }}>
                        {fmtCents(p0)}
                      </Typography>
                    ) : undefined
                  }
                  rightBottom={
                    m?.outcomes?.[0] ? (
                      <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }} noWrap>
                        {m.outcomes[0]}
                      </Typography>
                    ) : undefined
                  }
                />
              );
            })}
          </Box>
        )}

        {/* Filtered / Typed Results */}
        {(term || tab !== "all") && (
          <>
            {showTraders && directAddressMatch && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Wallet Address
                </Typography>
                <SearchListRow
                  onClick={() =>
                    saveAndGo(`/profile?address=${encodeURIComponent(directAddressMatch)}`, {
                      id: `trader:${directAddressMatch}`,
                      label: shortAddress(directAddressMatch, 4, 4),
                      sub: "Portfolio",
                      route: `/profile?address=${encodeURIComponent(directAddressMatch)}`,
                      kind: "trader",
                      avatarAddress: directAddressMatch,
                    })
                  }
                  leftIcon={<ProfileAvatar address={directAddressMatch} size="2.625rem" />}
                  title={defaultWalletName(directAddressMatch)}
                  badges={<TagChip>Portfolio</TagChip>}
                  subtitle={shortAddress(directAddressMatch, 8, 8)}
                />
              </Box>
            )}

            {showTraders && people.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Traders
                </Typography>
                {people.map((p) => {
                  const route = `/profile?address=${encodeURIComponent(p.address)}`;
                  const label = p.username ?? defaultWalletName(p.address);
                  return (
                    <SearchListRow
                      key={p.address}
                      onClick={() =>
                        saveAndGo(route, {
                          id: `trader:${p.address}`,
                          label,
                          sub: "Portfolio",
                          route,
                          kind: "trader",
                          avatarAddress: p.address,
                          avatarSrc: p.avatar,
                        })
                      }
                      leftIcon={<ProfileAvatar address={p.address} src={p.avatar} size="2.625rem" />}
                      title={label}
                      badges={<TagChip>Trader</TagChip>}
                      subtitle={shortAddress(p.address, 8, 8)}
                    />
                  );
                })}
              </Box>
            )}

            {showTokens && matchedTokens.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Tokens
                </Typography>
                {matchedTokens.map((t) => {
                  const route = assetHref({ code: t.code, issuer: t.issuer, contract: t.contract });
                  const addrHint = t.contract ? shortAddress(t.contract, 4, 4) : t.issuer ? shortAddress(t.issuer, 4, 4) : t.domain ?? "Native";
                  return (
                    <SearchListRow
                      key={t.id}
                      onClick={() =>
                        saveAndGo(route, {
                          id: `token:${t.id}`,
                          label: t.code,
                          sub: "Token",
                          route,
                          kind: "token",
                          code: t.code,
                          issuer: t.issuer,
                          contract: t.contract,
                          icon: t.icon,
                        })
                      }
                      leftIcon={<TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="2.625rem" />}
                      title={t.code}
                      badges={<TagChip>Token</TagChip>}
                      subtitle={`${t.name ?? t.code} · ${addrHint}`}
                      rightTop={
                        t.price != null ? (
                          <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>
                            {priceText(t.price)}
                          </Typography>
                        ) : undefined
                      }
                      rightBottom={<PctChange v={t.change24h} />}
                    />
                  );
                })}
              </Box>
            )}

            {showPerps && perpsMatches && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Perps
                </Typography>
                <SearchListRow
                  onClick={() =>
                    saveAndGo("/trade/perps", {
                      id: "perps:xlm",
                      label: "XLM/USD",
                      sub: "Perps",
                      route: "/trade/perps",
                      kind: "perps",
                      code: "XLM",
                    })
                  }
                  leftIcon={<TokenLogo code="XLM" size="2.625rem" />}
                  title="XLM/USD"
                  badges={
                    <>
                      <TagChip>Perps</TagChip>
                      {perpsMarket?.limits?.maxLeverage && <TagChip>{perpsMarket.limits.maxLeverage}x</TagChip>}
                    </>
                  }
                  subtitle="Zenex · Perpetual futures on Stellar"
                  rightTop={
                    <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>
                      {perpsMarket?.price?.mid != null ? `$${fmtPx(perpsMarket.price.mid)}` : "—"}
                    </Typography>
                  }
                  rightBottom={<PctChange v={perpsMarket?.stats24h?.changePct ?? null} />}
                />
              </Box>
            )}

            {showPredict && matchedPredict.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Predictions
                </Typography>
                {matchedPredict.map((ev) => {
                  const m = ev.primaryMarket;
                  const p0 = m?.outcomePrices?.[0] ?? null;
                  const route = `/trade/predict?event=${encodeURIComponent(ev.slug)}`;
                  return (
                    <SearchListRow
                      key={ev.id}
                      onClick={() =>
                        saveAndGo(route, {
                          id: `pred:${ev.slug}`,
                          label: ev.title,
                          sub: "Predict",
                          route,
                          kind: "predict",
                        })
                      }
                      leftIcon={
                        ev.icon || ev.image ? (
                          <Box
                            component="img"
                            src={ev.icon ?? ev.image ?? ""}
                            alt=""
                            sx={{ width: "2.625rem", height: "2.625rem", borderRadius: "0.5rem", objectFit: "cover" }}
                          />
                        ) : (
                          <Box sx={{ width: "2.625rem", height: "2.625rem", borderRadius: "0.5rem", display: "grid", placeItems: "center", backgroundColor: chipBg }}>
                            <OnlinePredictionRoundedIcon sx={{ fontSize: "1.25rem", color: "grey.200" }} />
                          </Box>
                        )
                      }
                      title={ev.title}
                      badges={<TagChip>Predict</TagChip>}
                      subtitle={`${ev.category} · ${fmtCompactUsd(ev.volume24hr || ev.volume)} Vol`}
                      rightTop={
                        p0 != null ? (
                          <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: UP }}>
                            {fmtCents(p0)}
                          </Typography>
                        ) : undefined
                      }
                      rightBottom={
                        m?.outcomes?.[0] ? (
                          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }} noWrap>
                            {m.outcomes[0]}
                          </Typography>
                        ) : undefined
                      }
                    />
                  );
                })}
              </Box>
            )}

            {showLend && (matchedLend.markets.length > 0 || matchedLend.vaults.length > 0) && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Lend &amp; Vaults
                </Typography>
                {matchedLend.markets.map((m) => {
                  const route = marketHref(m);
                  return (
                    <SearchListRow
                      key={m.key}
                      onClick={() =>
                        saveAndGo(route, {
                          id: `lend:${m.key}`,
                          label: `${m.code} · ${m.poolName}`,
                          sub: "Lend",
                          route,
                          kind: "lend",
                          code: m.code,
                          issuer: m.issuer,
                          contract: m.contract,
                        })
                      }
                      leftIcon={<TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} size="2.625rem" />}
                      title={m.code}
                      badges={<TagChip>{m.protocol === "blend" ? "Blend" : "XOXNO"}</TagChip>}
                      subtitle={`${m.poolName} · ${compactUsd(m.suppliedUsd)} supplied`}
                      rightTop={
                        <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: UP }}>
                          {m.supplyApy != null ? `${m.supplyApy.toFixed(2)}% APY` : "—"}
                        </Typography>
                      }
                    />
                  );
                })}
                {matchedLend.vaults.map((v) => {
                  const route = vaultHref(v.address);
                  const proto = vaultProtocol(v.protocol);
                  return (
                    <SearchListRow
                      key={v.address}
                      onClick={() =>
                        saveAndGo(route, {
                          id: `vault:${v.address}`,
                          label: v.name,
                          sub: "Vault",
                          route,
                          kind: "lend",
                          code: v.assetCode,
                        })
                      }
                      leftIcon={<TokenLogo code={v.assetCode} size="2.625rem" />}
                      title={v.name}
                      badges={<TagChip>{proto.name}</TagChip>}
                      subtitle={`${v.assetCode} Vault · ${compactUsd(v.tvlUsd)} TVL`}
                      rightTop={
                        <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: UP }}>
                          {apyText(v)} APY
                        </Typography>
                      }
                    />
                  );
                })}
              </Box>
            )}

            {matchedPages.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200", px: "0.25rem" }}>
                  Pages
                </Typography>
                {matchedPages.map((p) => (
                  <SearchListRow
                    key={p.id}
                    active={p.id === activeId}
                    onClick={() =>
                      saveAndGo(p.route, {
                        id: `page:${p.id}`,
                        label: p.name,
                        sub: "Page",
                        route: p.route,
                        kind: "page",
                      })
                    }
                    leftIcon={
                      <Box sx={{ width: "2.625rem", height: "2.625rem", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: chipBg }}>
                        <p.Icon sx={{ fontSize: "1.25rem", color: "grey.200" }} />
                      </Box>
                    }
                    title={p.name}
                    subtitle={p.route}
                  />
                ))}
              </Box>
            )}

            {!hasAnyResults && (
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.625rem", py: "2.5rem" }}>
                {isSearching ? (
                  <>
                    <CircularProgress size={18} thickness={4.5} sx={{ color: "grey.200", flexShrink: 0 }} />
                    <Typography sx={{ fontSize: "1rem", color: "grey.200" }}>
                      {term ? `Searching "${term}"…` : "Searching…"}
                    </Typography>
                  </>
                ) : (
                  <Typography sx={{ fontSize: "1rem", color: "grey.200" }}>
                    {tab === "traders" && !term
                      ? "Type a username or Stellar address to find traders."
                      : term
                        ? `No results for "${term}"`
                        : "Nothing in this category yet."}
                  </Typography>
                )}
              </Box>
            )}
          </>
        )}
      </ResultsScroller>
    </Box>
  );
}

export default function SearchDialog({
  open,
  handleClose,
  onOpenSettings,
}: {
  open: boolean;
  handleClose: () => void;
  onOpenSettings?: () => void;
}) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth={false}
      sx={{ "& .MuiBackdrop-root": { backgroundColor: "rgba(0, 0, 0, 0.6)" } }}
      PaperProps={{
        sx: {
          width: "min(48rem, 94vw)",
          maxWidth: "48rem",
          height: "min(37rem, 82vh)",
          maxHeight: "82vh",
          p: 0,
          m: "1rem",
          borderRadius: "24px",
          overflow: "hidden",
          backgroundColor: dark ? MODAL.bg : theme.palette.surfaceBg.section,
          backgroundImage: "none",
          border: `0.0625rem solid ${dark ? MODAL.border : theme.palette.border.main1000}`,
          boxShadow: `0 0.75rem 2.5rem ${theme.palette.shadow.heavy}`,
          color: theme.palette.common.black,
        },
      }}
    >
      {open ? <SearchDialogBody handleClose={handleClose} onOpenSettings={onOpenSettings} /> : null}
    </Dialog>
  );
}
