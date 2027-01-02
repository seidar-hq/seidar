"use client";

import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import InputBase from "@mui/material/InputBase";
import Slide from "@mui/material/Slide";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import type { TransitionProps } from "@mui/material/transitions";
import type { SvgIconComponent } from "@mui/icons-material";
import AltRouteOutlinedIcon from "@mui/icons-material/AltRouteOutlined";
import AutoModeOutlinedIcon from "@mui/icons-material/AutoModeOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import OnlinePredictionRoundedIcon from "@mui/icons-material/OnlinePredictionRounded";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import SpaceDashboardOutlinedIcon from "@mui/icons-material/SpaceDashboardOutlined";
import SwapHorizOutlinedIcon from "@mui/icons-material/SwapHorizOutlined";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import TokenLogo from "@/components/common/TokenLogo";
import { marketHref, useLendMarkets } from "@/components/earn/lendData";
import { apyText, useVaultList, vaultHref, vaultProtocol } from "@/components/earn/vaultData";
import { assetHref, isNativeXlmRef, priceText, useMarketAssets } from "@/components/market/marketData";
import { fmtCents, fmtCompactUsd, usePredictMarkets, type PredictEvent } from "@/components/predict/usePredict";
import { fmtPx, usePerpsMarket } from "@/components/trade/perps/usePerps";
import { apiJson } from "@/lib/api";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED, PREDICT_ENABLED } from "@/lib/features";
import { useFollowLabels } from "@/lib/followLabels";
import { shortAddress } from "@/lib/format";
import { publicJson } from "@/lib/session";
import { useShared } from "@/lib/useShared";
import { cleanProfileUsername } from "@/lib/walletName";
import { isStellarAddress } from "@/lib/wallets";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";
import { HIGHLIGHT_SEARCH_TOPICS, SEARCH_TOPICS, useTypewriterState } from "./useTypewriter";

const GREEN = "#29ba64";
const RED = "#d95d57";

type SearchTab = "all" | "tokens" | "perps" | "predict" | "lend" | "traders";
type TagKind = "token" | "lend" | "perp" | "predict" | "trader" | "page";

type StatPill = {
  lbl: string;
  val: string;
  tone?: "up" | "down";
};

type SearchRowItem = {
  id: string;
  route: string;
  name: string;
  ticker: string;
  icon: React.ReactNode;
  tags: { label: string; kind: TagKind }[];
  topSub?: string;
  topMain?: string;
  topTone?: "up";
  pills: StatPill[];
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
  ...(PREDICT_ENABLED ? [{ id: "predict", name: "Predict", route: "/trade/predict", Icon: OnlinePredictionRoundedIcon }] : []),
  { id: "bridge", name: "Bridge", route: "/trade/bridge", Icon: AltRouteOutlinedIcon },
  { id: "activity", name: "Activity (history)", route: "/portfolio?tab=activity", Icon: ReceiptLongOutlinedIcon },
  { id: "earn", name: "Earn", route: "/earn", Icon: SavingsOutlinedIcon },
  { id: "lend-borrow", name: "Lend & Borrow", route: "/earn/lending&borrow", Icon: HandshakeOutlinedIcon },
  { id: "pools", name: "Pools", route: "/earn/pools", Icon: WaterOutlinedIcon },
  { id: "vaults", name: "Vaults", route: "/earn/vaults", Icon: SavingsOutlinedIcon },
  { id: "settings", name: "Settings", route: "/settings", Icon: SettingsOutlinedIcon },
];

const TABS: { id: SearchTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "tokens", label: "Tokens" },
  { id: "perps", label: "Perps" },
  ...(PREDICT_ENABLED ? [{ id: "predict" as const, label: "Predict" }] : []),
  { id: "lend", label: "Lend" },
  { id: "traders", label: "Traders" },
];

function fmtCompactStat(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}b`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 100e6 ? 1 : 2)}m`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(n >= 100e3 ? 0 : 1)}k`;
  return `$${n.toFixed(0)}`;
}

function FilterIcon({ id }: { id: SearchTab }) {
  switch (id) {
    case "all":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="4.4" r="1.7" />
          <circle cx="4.7" cy="10.4" r="1.7" />
          <circle cx="11.3" cy="10.4" r="1.7" />
        </svg>
      );
    case "tokens":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M8 2.2L11.8 8L8 13.8L4.2 8L8 2.2Z" />
        </svg>
      );
    case "perps":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 11.2L6.2 7.5L9 10L13.5 4.8" />
          <path d="M10.4 4.8H13.5V7.8" />
        </svg>
      );
    case "predict":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="8" cy="8" r="5.3" />
          <circle cx="8" cy="8" r="1.9" />
        </svg>
      );
    case "lend":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 6.4L8 3L13.5 6.4M4.2 6.4V11.8M8 6.4V11.8M11.8 6.4V11.8M2.5 12.5H13.5" />
        </svg>
      );
    case "traders":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <circle cx="8" cy="5.5" r="2.3" />
          <path d="M3.2 12.8C3.8 10.6 5.7 9.5 8 9.5C10.3 9.5 12.2 10.6 12.8 12.8" />
        </svg>
      );
  }
}

function TagIcon({ kind }: { kind: TagKind }) {
  switch (kind) {
    case "token":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M8 2.6L11.4 8L8 13.4L4.6 8L8 2.6Z" />
        </svg>
      );
    case "lend":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2.5 6.4L8 3L13.5 6.4M4.2 6.4V11.8M8 6.4V11.8M11.8 6.4V11.8M2.5 12.5H13.5" />
        </svg>
      );
    case "perp":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2.5 11.2L6.5 7.5L9.5 10L13.5 5" />
        </svg>
      );
    case "predict":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="8" cy="8" r="5.3" />
          <circle cx="8" cy="8" r="1.8" />
        </svg>
      );
    case "trader":
      return (
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <circle cx="8" cy="5.5" r="2.2" />
          <path d="M3.5 12.8C4.1 10.6 5.9 9.5 8 9.5C10.1 9.5 11.9 10.6 12.5 12.8" />
        </svg>
      );
    case "page":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="4.4" r="1.7" />
          <circle cx="4.7" cy="10.4" r="1.7" />
          <circle cx="11.3" cy="10.4" r="1.7" />
        </svg>
      );
  }
}

function DeltaChevron({ tone }: { tone: "up" | "down" }) {
  return (
    <svg
      width="9"
      height="9"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0 }}
      aria-hidden="true"
    >
      {tone === "up" ? <path d="M2.5 7.5L6 4L9.5 7.5" /> : <path d="M2.5 4.5L6 8L9.5 4.5" />}
    </svg>
  );
}

function TypedSearchWord() {
  const { text: typed, word } = useTypewriterState(SEARCH_TOPICS, true);
  const highlight = HIGHLIGHT_SEARCH_TOPICS.has(word);
  return (
    <Typography
      component="span"
      noWrap
      sx={{
        fontSize: { xs: "17px", sm: "19px" },
        fontWeight: 500,
        letterSpacing: "-0.024em",
        lineHeight: 1.25,
        color: highlight ? "primary.main" : "#f2f2f2",
      }}
    >
      {typed}
    </Typography>
  );
}

/** Mounted only when PREDICT_ENABLED so zero prediction network calls fire while Predict is on hold. */
function PredictSearchBridge({
  term,
  onUpdate,
}: {
  term: string;
  onUpdate: (data: { events: PredictEvent[]; searched: PredictEvent[]; busy: boolean }) => void;
}) {
  const { events } = usePredictMarkets({ category: "trending", q: "", sort: "volume24hr" });
  const [searched, setSearched] = useState<PredictEvent[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (term.length < 2) {
      setSearched([]);
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      void apiJson<{ ok?: boolean; events?: PredictEvent[] }>(
        `/api/predict/markets?category=all&sort=volume24hr&q=${encodeURIComponent(term)}&limit=16`,
      )
        .then((r) => {
          if (!live) return;
          setSearched(r?.ok && Array.isArray(r.events) ? r.events : []);
          setBusy(false);
        })
        .catch(() => {
          if (!live) return;
          setSearched([]);
          setBusy(false);
        });
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);

  useEffect(() => {
    onUpdate({ events, searched, busy });
  }, [events, searched, busy, onUpdate]);

  return null;
}

function SearchDialogBody({
  handleClose,
  onOpenSettings,
}: {
  handleClose: () => void;
  onOpenSettings?: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [tab, setTab] = useState<SearchTab>("all");
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [people, setPeople] = useState<Person[]>([]);
  const [peopleBusy, setPeopleBusy] = useState(false);
  const [predictFeed, setPredictFeed] = useState<{ events: PredictEvent[]; searched: PredictEvent[]; busy: boolean }>({
    events: [],
    searched: [],
    busy: false,
  });

  const { assets } = useMarketAssets();
  const { tokens: swapTokens } = useTokenCatalogue();
  const { market: perpsMarket } = usePerpsMarket();
  const { markets: lendMarkets } = useLendMarkets();
  const { rows: vaultRows } = useVaultList();
  const followLabels = useFollowLabels();

  const term = query.trim();

  // Start typing immediately if user presses a printable key before focusing the input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (focused) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1) inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focused]);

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

  const allTokens = useMemo<SearchToken[]>(() => {
    const out: SearchToken[] = [];
    const seen = new Set<string>();
    const keyOf = (code: string, issuer: string | null, contract: string | null) =>
      isNativeXlmRef({ code, issuer, contract })
        ? "XLM:native"
        : issuer
          ? `${code.toUpperCase()}:${issuer}`
          : `${code.toUpperCase()}:${contract ?? "native"}`;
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
      const isNative = isNativeXlmRef(t);
      const id = isNative ? "XLM" : `${t.code}:${t.issuer ?? t.contract}`;
      out.push({
        id,
        code: isNative ? "XLM" : t.code,
        name: t.name && t.name !== t.code ? t.name : null,
        domain: null,
        issuer: isNative ? null : t.issuer,
        contract: isNative ? null : t.contract,
        icon: t.icon ?? null,
        price: null,
        change24h: null,
        volume24h: 0,
        marketCap: 0,
      });
    }
    return out;
  }, [assets, swapTokens]);

  const trendingTokens = useMemo(() => {
    return allTokens
      .filter((t) => t.price != null)
      .sort((a, b) => b.volume24h + b.marketCap * 0.05 - (a.volume24h + a.marketCap * 0.05))
      .slice(0, 12);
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
      .sort((a, b) => a.s - b.s || b.t.marketCap - a.t.marketCap || b.t.volume24h - a.t.volume24h)
      .slice(0, tab === "tokens" ? 16 : 8)
      .map((x) => x.t);
  }, [allTokens, trendingTokens, term, tab]);

  // Hydrate live spot prices & 24h changes for swap-only tokens missing from /market/assets.
  const unpricedCodes = useMemo(
    () =>
      [...new Set(matchedTokens.filter((t) => t.price == null).map((t) => t.code.toUpperCase()))]
        .sort()
        .slice(0, 16),
    [matchedTokens],
  );
  const unpricedKey = unpricedCodes.join(",");
  const { value: extraPrices } = useShared<{
    ok?: boolean;
    prices?: Record<string, number | null>;
    changes?: Record<string, number | null>;
  } | null>(
    unpricedKey ? `prices:search:${unpricedKey}` : null,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(unpricedKey)}`),
    60_000,
  );

  const matchedPredict = useMemo(() => {
    if (!PREDICT_ENABLED) return [];
    const q = term.toLowerCase();
    if (!q) return predictFeed.events.slice(0, tab === "predict" ? 12 : 3);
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
    const localHits = predictFeed.events.filter(matchesEv);
    const merged: PredictEvent[] = [];
    const seen = new Set<string>();
    for (const ev of [...predictFeed.searched, ...localHits]) {
      if (!ev.id || seen.has(ev.id)) continue;
      seen.add(ev.id);
      merged.push(ev);
    }
    return merged.slice(0, tab === "predict" ? 14 : 4);
  }, [predictFeed, term, tab]);

  const matchedLend = useMemo(() => {
    const q = term.toLowerCase();
    const mktMatches = (q
      ? lendMarkets.filter((m) => m.code.toLowerCase().includes(q) || m.poolName.toLowerCase().includes(q) || m.protocol.toLowerCase().includes(q))
      : [...lendMarkets].sort((a, b) => b.suppliedUsd - a.suppliedUsd)
    ).slice(0, tab === "lend" ? 12 : 2);
    const vMatches = (q
      ? vaultRows.filter((v) => v.name.toLowerCase().includes(q) || v.assetCode.toLowerCase().includes(q) || v.protocol.toLowerCase().includes(q))
      : [...vaultRows].sort((a, b) => b.tvlUsd - a.tvlUsd)
    ).slice(0, tab === "lend" ? 8 : 1);
    return { markets: mktMatches, vaults: vMatches };
  }, [lendMarkets, vaultRows, term, tab]);

  const perpsMatches = useMemo(() => {
    const q = term.toLowerCase();
    return !q || "xlm-perp perps perpetual zenex xlm/usd leverage".includes(q);
  }, [term]);

  const matchedPages = useMemo(() => {
    if (!term) return [];
    const q = term.toLowerCase();
    return PAGES.filter((p) => p.name.toLowerCase().includes(q) || p.route.toLowerCase().includes(q));
  }, [term]);

  const directAddressMatch = isStellarAddress(term.toUpperCase()) ? term.toUpperCase() : null;

  const go = useCallback(
    (route: string) => {
      if (route === "/settings" && onOpenSettings) {
        handleClose();
        onOpenSettings();
        return;
      }
      router.push(route);
      handleClose();
    },
    [router, handleClose, onOpenSettings],
  );

  // Build unified flat rows matching seidar-search-modal (2).html
  const items = useMemo<SearchRowItem[]>(() => {
    const rows: SearchRowItem[] = [];
    const showTokens = tab === "all" || tab === "tokens";
    const showPerps = tab === "all" || tab === "perps";
    const showPredict = PREDICT_ENABLED && (tab === "all" || tab === "predict");
    const showLend = tab === "all" || tab === "lend";
    const showTraders = tab === "all" || tab === "traders";

    if (showTraders && directAddressMatch) {
      rows.push({
        id: `addr:${directAddressMatch}`,
        route: `/profile?address=${encodeURIComponent(directAddressMatch)}`,
        name: followLabels[directAddressMatch] || shortAddress(directAddressMatch, 4, 4),
        ticker: shortAddress(directAddressMatch, 4, 4),
        icon: <ProfileAvatar address={directAddressMatch} size="28px" />,
        tags: [{ label: "Traders", kind: "trader" }],
        topSub: "Stellar",
        topMain: "Portfolio",
        pills: [{ lbl: "Address", val: shortAddress(directAddressMatch, 4, 4) }],
      });
    }

    if (showTraders) {
      for (const p of people) {
        const cleanUser = cleanProfileUsername(p.address, p.username);
        rows.push({
          id: `trader:${p.address}`,
          route: `/profile?address=${encodeURIComponent(p.address)}`,
          name: followLabels[p.address] || cleanUser || shortAddress(p.address, 4, 4),
          ticker: shortAddress(p.address, 4, 4),
          icon: <ProfileAvatar address={p.address} src={p.avatar} size="28px" />,
          tags: [{ label: "Traders", kind: "trader" }],
          topSub: "Profile",
          topMain: "View",
          pills: [{ lbl: "Wallet", val: shortAddress(p.address, 4, 4) }],
        });
      }
    }

    if (showTokens) {
      const limit = tab === "all" && !term ? 8 : matchedTokens.length;
      for (const t of matchedTokens.slice(0, limit)) {
        const route = assetHref({ code: t.code, issuer: t.issuer, contract: t.contract });
        const isNative = isNativeXlmRef(t);
        const codeUpper = t.code.toUpperCase();
        const livePrice = t.price ?? extraPrices?.prices?.[codeUpper] ?? null;
        const liveChange = t.change24h ?? extraPrices?.changes?.[codeUpper] ?? null;
        const pills: StatPill[] = [];
        if (t.volume24h > 0) pills.push({ lbl: "24h Vol", val: fmtCompactStat(t.volume24h) });
        if (t.marketCap > 0) pills.push({ lbl: "M/Cap", val: fmtCompactStat(t.marketCap) });
        if (liveChange != null && Number.isFinite(liveChange)) {
          pills.push({
            lbl: "24h",
            val: `${Math.abs(liveChange).toFixed(2)}%`,
            tone: liveChange >= 0 ? "up" : "down",
          });
        }
        rows.push({
          id: `token:${t.id}`,
          route,
          name: t.name ?? (isNative ? "Stellar Lumens" : t.code),
          ticker: codeUpper,
          icon: <TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="28px" />,
          tags: [{ label: "Token", kind: "token" }],
          topSub: isNative ? "Native" : "Spot",
          topMain: livePrice != null ? priceText(livePrice) : "—",
          pills,
        });
      }
    }

    if (showLend) {
      for (const m of matchedLend.markets) {
        const protoLabel = m.protocol === "blend" ? "Blend" : m.protocol === "xoxno" ? "XOXNO" : "Precept";
        const pills: StatPill[] = [];
        if (m.suppliedUsd > 0) pills.push({ lbl: "TVL", val: fmtCompactStat(m.suppliedUsd) });
        if (m.utilPct != null) pills.push({ lbl: "Util", val: `${m.utilPct.toFixed(0)}%` });
        if (m.ltvPct != null && m.ltvPct > 0) pills.push({ lbl: "LTV", val: `${m.ltvPct.toFixed(0)}%` });
        rows.push({
          id: `lend:${m.key}`,
          route: marketHref(m),
          name: `${protoLabel} ${m.poolName}`,
          ticker: m.code.toUpperCase(),
          icon: <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} size="28px" />,
          tags: [{ label: "Lend", kind: "lend" }],
          topSub: protoLabel,
          topMain: m.supplyApy != null ? `${m.supplyApy.toFixed(2)}% APY` : "—",
          topTone: m.supplyApy != null && m.supplyApy > 0 ? "up" : undefined,
          pills,
        });
      }
      for (const v of matchedLend.vaults) {
        const proto = vaultProtocol(v.protocol);
        const pills: StatPill[] = [];
        if (v.tvlUsd > 0) pills.push({ lbl: "TVL", val: fmtCompactStat(v.tvlUsd) });
        rows.push({
          id: `vault:${v.address}`,
          route: vaultHref(v.address),
          name: v.name,
          ticker: v.assetCode.toUpperCase(),
          icon: <TokenLogo code={v.assetCode} size="28px" />,
          tags: [{ label: "Lend", kind: "lend" }],
          topSub: proto.name,
          topMain: `${apyText(v)} APY`,
          topTone: "up",
          pills,
        });
      }
    }

    if (showPerps && perpsMatches) {
      const chg = perpsMarket?.stats24h?.changePct ?? null;
      const pills: StatPill[] = [];
      if (perpsMarket?.limits?.maxLeverage) pills.push({ lbl: "Max", val: `${perpsMarket.limits.maxLeverage}x` });
      if (chg != null && Number.isFinite(chg)) {
        pills.push({ lbl: "24h", val: `${Math.abs(chg).toFixed(2)}%`, tone: chg >= 0 ? "up" : "down" });
      }
      rows.push({
        id: "perps:xlm",
        route: "/trade/perps",
        name: "XLM-USD Perpetual",
        ticker: "XLM-PERP",
        icon: <TokenLogo code="XLM" size="28px" />,
        tags: [{ label: "Perps", kind: "perp" }],
        topSub: "Zenex",
        topMain: perpsMarket?.price?.mid != null ? `$${fmtPx(perpsMarket.price.mid)}` : "—",
        pills,
      });
    }

    if (showPredict) {
      for (const ev of matchedPredict) {
        const m = ev.primaryMarket;
        const p0 = m?.outcomePrices?.[0] ?? null;
        rows.push({
          id: `pred:${ev.id}`,
          route: `/trade/predict?event=${encodeURIComponent(ev.slug)}`,
          name: ev.title,
          ticker: "PREDICT",
          icon:
            ev.icon || ev.image ? (
              <Box component="img" src={ev.icon ?? ev.image ?? ""} alt="" sx={{ width: "28px", height: "28px", borderRadius: "50%", objectFit: "cover" }} />
            ) : (
              <Box sx={{ width: "28px", height: "28px", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "#221e2b" }}>
                <OnlinePredictionRoundedIcon sx={{ fontSize: "15px", color: "#a78bfa" }} />
              </Box>
            ),
          tags: [{ label: "Predict", kind: "predict" }],
          topSub: m?.outcomes?.[0] ?? "Yes",
          topMain: p0 != null ? fmtCents(p0) : "—",
          topTone: p0 != null ? "up" : undefined,
          pills: [{ lbl: "Volume", val: fmtCompactUsd(ev.volume24hr || ev.volume) }],
        });
      }
    }

    if (tab === "all" && matchedPages.length > 0) {
      for (const p of matchedPages) {
        rows.push({
          id: `page:${p.id}`,
          route: p.route,
          name: p.name,
          ticker: p.route,
          icon: (
            <Box sx={{ width: "28px", height: "28px", borderRadius: "50%", display: "grid", placeItems: "center", backgroundColor: "#242424", border: "1px solid #343434" }}>
              <p.Icon sx={{ fontSize: "15px", color: "#d4d4d4" }} />
            </Box>
          ),
          tags: [{ label: "Page", kind: "page" }],
          topMain: "Open",
          pills: [],
        });
      }
    }

    return rows;
  }, [tab, term, directAddressMatch, people, followLabels, matchedTokens, extraPrices, matchedLend, perpsMatches, perpsMarket, matchedPredict, matchedPages]);

  // Keep selectedIndex within bounds
  useEffect(() => {
    setSelectedIndex((prev) => {
      if (!items.length) return -1;
      if (prev >= items.length) return 0;
      return prev;
    });
  }, [items.length]);

  // ArrowUp / ArrowDown / Enter keyboard navigation matching the spec
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" && items.length) {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = prev < 0 ? 0 : (prev + 1) % items.length;
          rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
          return next;
        });
      } else if (e.key === "ArrowUp" && items.length) {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = prev <= 0 ? items.length - 1 : prev - 1;
          rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
          return next;
        });
      } else if (e.key === "Enter" && items.length) {
        const target = items[selectedIndex >= 0 ? selectedIndex : 0];
        if (target) {
          e.preventDefault();
          go(target.route);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, selectedIndex, go]);

  const isSearching = (PREDICT_ENABLED && predictFeed.busy && (tab === "all" || tab === "predict")) || (peopleBusy && (tab === "all" || tab === "traders"));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", overflow: "hidden" }}>
      {PREDICT_ENABLED && <PredictSearchBridge term={term} onUpdate={setPredictFeed} />}

      {/* 1. Top Search Header (Dark Outer Shell — preserves typewriter animation) */}
      <Box
        onClick={() => inputRef.current?.focus()}
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "14px",
          padding: "15px 15px 11px 18px",
          flexShrink: 0,
          cursor: "text",
        }}
      >
        <Box sx={{ position: "relative", flex: 1, minWidth: 0, display: "flex", alignItems: "center" }}>
          {!query && !focused && (
            <Box
              aria-hidden
              sx={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                gap: "5px",
                pointerEvents: "none",
                overflow: "hidden",
              }}
            >
              <Typography
                component="span"
                sx={{
                  fontSize: { xs: "17px", sm: "19px" },
                  fontWeight: 500,
                  letterSpacing: "-0.024em",
                  lineHeight: 1.25,
                  color: "#7a7a7a",
                  flexShrink: 0,
                }}
              >
                Search
              </Typography>
              <Box sx={{ display: "inline-flex", alignItems: "center", minWidth: 0 }}>
                <TypedSearchWord />
                <Box
                  component="span"
                  sx={{
                    width: "1.5px",
                    height: "19px",
                    ml: "2px",
                    backgroundColor: "#ffffff",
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
            onChange={(e) => {
              const v = e.target.value;
              setQuery(v);
              setSelectedIndex(v.trim() ? 0 : -1);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={focused ? "Search anything" : ""}
            fullWidth
            inputProps={{
              "aria-label": "Search anything",
              autoComplete: "off",
              spellCheck: false,
            }}
            sx={{
              fontSize: { xs: "17px", sm: "19px" },
              fontWeight: 500,
              letterSpacing: "-0.024em",
              lineHeight: 1.25,
              color: "#f2f2f2",
              caretColor: "#ffffff",
              "& input": {
                p: 0,
                lineHeight: 1.25,
                "&::placeholder": { color: "#7a7a7a", fontWeight: 500, opacity: 1 },
              },
            }}
          />
        </Box>

        {/* Circular X Close Button */}
        <Box
          component="button"
          type="button"
          onClick={(e: React.MouseEvent) => {
            e.stopPropagation();
            handleClose();
          }}
          aria-label="Close search"
          sx={{
            width: "30px",
            height: "30px",
            borderRadius: "50%",
            backgroundColor: "#1b1b1b",
            border: "1px solid #2e2e2e",
            color: "#d2d2d2",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            flexShrink: 0,
            padding: 0,
            transition: "background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.12s ease",
            "&:hover": { backgroundColor: "#272727", borderColor: "#404040", color: "#ffffff" },
            "&:active": { transform: "scale(0.92)" },
          }}
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M2.5 2.5L11.5 11.5M11.5 2.5L2.5 11.5" />
          </svg>
        </Box>
      </Box>

      {/* 2. Horizontal Bordered Icon-Pill Filter Bar */}
      <Box sx={{ position: "relative", padding: "0 9px 12px", flexShrink: 0 }}>
        <Box
          role="tablist"
          aria-label="Filter categories"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: "7px",
            overflowX: "auto",
            scrollbarWidth: "none",
            padding: "0 4px",
            WebkitMaskImage: "linear-gradient(90deg, #000 0%, #000 92%, transparent 100%)",
            maskImage: "linear-gradient(90deg, #000 0%, #000 92%, transparent 100%)",
            "&::-webkit-scrollbar": { display: "none" },
          }}
        >
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <Box
                key={t.id}
                component="button"
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(t.id);
                  setSelectedIndex(-1);
                }}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  height: "27px",
                  padding: active ? "0 12px" : "0 11px",
                  borderRadius: "999px",
                  border: active ? "1px solid #ffffff" : "1px solid #252525",
                  backgroundColor: active ? "#ffffff" : "#141414",
                  color: active ? "#111111" : "#c4c4c4",
                  fontFamily: "inherit",
                  fontSize: "12.5px",
                  fontWeight: active ? 600 : 500,
                  letterSpacing: "-0.01em",
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  flexShrink: 0,
                  transition: "background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease",
                  "& svg": {
                    width: "11.5px",
                    height: "11.5px",
                    flexShrink: 0,
                    opacity: active ? 1 : 0.72,
                    transition: "opacity 0.15s ease",
                  },
                  ...(!active && {
                    "&:hover": {
                      backgroundColor: "#1d1d1d",
                      borderColor: "#353535",
                      color: "#f0f0f0",
                      "& svg": { opacity: 0.95 },
                    },
                  }),
                }}
              >
                <FilterIcon id={t.id} />
                <span>{t.label}</span>
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* 3. Elevated Concentric Inner Results Card (5px inset from outer shell) */}
      <Box
        sx={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          borderRadius: { xs: "14px", sm: "16px" },
          backgroundColor: "#171717",
          border: "1px solid #242424",
          overflow: "hidden",
        }}
      >
        <Box
          role="listbox"
          aria-label="Search results"
          onMouseLeave={() => setSelectedIndex(-1)}
          sx={{
            height: "100%",
            overflowY: "auto",
            padding: "9px 10px 30px 10px",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            scrollbarWidth: "thin",
            scrollbarColor: "#343434 transparent",
            "&::-webkit-scrollbar": { width: "5px" },
            "&::-webkit-scrollbar-track": { background: "transparent", my: "8px" },
            "&::-webkit-scrollbar-thumb": { backgroundColor: "#343434", borderRadius: "999px" },
            "&::-webkit-scrollbar-thumb:hover": { backgroundColor: "#4a4a4a" },
          }}
        >
          {items.length > 0 ? (
            items.map((item, idx) => {
              const selected = idx === selectedIndex;
              return (
                <Box
                  key={item.id}
                  ref={(el: HTMLDivElement | null) => {
                    rowRefs.current[idx] = el;
                  }}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => go(item.route)}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: { xs: "10px", sm: "13px" },
                    minHeight: { xs: "58px", sm: "62px" },
                    padding: { xs: "8px 10px", sm: "9px 15px 9px 14px" },
                    borderRadius: "12px",
                    backgroundColor: selected ? "#222222" : "transparent",
                    cursor: "pointer",
                    transition: "background-color 0.13s ease",
                    flexShrink: 0,
                  }}
                >
                  {/* Clean 28px circular icon — no network sub-badge */}
                  <Box
                    aria-hidden="true"
                    sx={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      flexShrink: 0,
                      overflow: "hidden",
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    {item.icon}
                  </Box>

                  {/* Two-line compact stack */}
                  <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "6px" }}>
                    {/* Line 1 */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", minWidth: 0 }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        <Box
                          component="span"
                          sx={{
                            fontSize: "14px",
                            fontWeight: 500,
                            letterSpacing: "-0.015em",
                            color: "#f2f2f2",
                            lineHeight: 1.2,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {item.name}
                        </Box>
                      </Box>

                      {(item.topSub || item.topMain) && (
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "baseline",
                            gap: "7px",
                            flexShrink: 0,
                            fontVariantNumeric: "tabular-nums",
                            lineHeight: 1.2,
                          }}
                        >
                          {item.topSub && (
                            <Box component="span" sx={{ fontSize: "12.5px", fontWeight: 500, color: "#8e8e8e" }}>
                              {item.topSub}
                            </Box>
                          )}
                          {item.topMain && (
                            <Box
                              component="span"
                              sx={{
                                fontSize: "14px",
                                fontWeight: 600,
                                letterSpacing: "-0.015em",
                                color: item.topTone === "up" ? GREEN : "#f2f2f2",
                              }}
                            >
                              {item.topMain}
                            </Box>
                          )}
                        </Box>
                      )}
                    </Box>

                    {/* Line 2 */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", minWidth: 0 }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "7px", minWidth: 0, overflow: "hidden" }}>
                        <Box
                          component="span"
                          sx={{
                            fontSize: "12.5px",
                            fontWeight: 500,
                            letterSpacing: "0.01em",
                            color: "#8e8e8e",
                            lineHeight: 1,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {item.ticker}
                        </Box>

                        {item.tags.map((tg) => (
                          <Box
                            key={`${item.id}-${tg.label}`}
                            component="span"
                            sx={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4.5px",
                              height: "20px",
                              padding: "0 8px",
                              borderRadius: "999px",
                              backgroundColor: selected ? "#2c2c2c" : "#212121",
                              color: selected ? "#cccccc" : "#a8a8a8",
                              fontSize: "11.5px",
                              fontWeight: 500,
                              letterSpacing: "-0.01em",
                              whiteSpace: "nowrap",
                              transition: "background-color 0.13s ease, color 0.13s ease",
                              "& svg": { width: "10px", height: "10px", opacity: 0.72, flexShrink: 0 },
                            }}
                          >
                            <TagIcon kind={tg.kind} />
                            <span>{tg.label}</span>
                          </Box>
                        ))}
                      </Box>

                      {item.pills.length > 0 && (
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            flexShrink: 0,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {item.pills.map((p, pIdx) => (
                            <Box
                              key={`${item.id}-${p.lbl}-${pIdx}`}
                              component="span"
                              sx={{
                                display:
                                  p.lbl === "M/Cap" || (pIdx === 0 && item.pills.length > 2)
                                    ? { xs: "none", sm: "inline-flex" }
                                    : "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                height: "21px",
                                padding: "0 8.5px",
                                borderRadius: "999px",
                                backgroundColor: selected ? "#2c2c2c" : "#212121",
                                fontSize: "11.5px",
                                fontWeight: 500,
                                whiteSpace: "nowrap",
                                transition: "background-color 0.13s ease",
                              }}
                            >
                              <Box component="span" sx={{ color: "#8e8e8e" }}>
                                {p.lbl}
                              </Box>
                              <Box
                                component="span"
                                sx={{
                                  color: p.tone === "up" ? GREEN : p.tone === "down" ? RED : "#ececec",
                                  fontWeight: p.tone ? 500 : 600,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "2.5px",
                                }}
                              >
                                {p.tone && <DeltaChevron tone={p.tone} />}
                                {p.val}
                              </Box>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>
                  </Box>
                </Box>
              );
            })
          ) : (
            <Box
              sx={{
                padding: "60px 20px",
                textAlign: "center",
                color: "#767676",
                fontSize: "13.5px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
              }}
            >
              {isSearching ? (
                <>
                  <CircularProgress size={16} thickness={4.5} sx={{ color: "#8e8e8e", flexShrink: 0 }} />
                  <span>{term ? `Searching "${term}"…` : "Searching…"}</span>
                </>
              ) : (
                <span>
                  {tab === "traders" && !term
                    ? "Type a username or Stellar address to find traders."
                    : term
                      ? `No results matching "${term}"`
                      : "Nothing in this category yet."}
                </span>
              )}
            </Box>
          )}
        </Box>

        {/* Soft bottom fade dissolving the peeking 6th row cleanly */}
        <Box
          aria-hidden="true"
          sx={{
            position: "absolute",
            left: 0,
            right: "10px",
            bottom: 0,
            height: "44px",
            background: "linear-gradient(180deg, rgba(23, 23, 23, 0) 0%, rgba(23, 23, 23, 0.72) 55%, rgba(23, 23, 23, 0.96) 88%, #171717 100%)",
            pointerEvents: "none",
            zIndex: 4,
          }}
        />
      </Box>
    </Box>
  );
}

const SlideUpTransition = forwardRef(function SlideUpTransition(
  props: TransitionProps & { children: ReactElement<unknown, string | React.JSXElementConstructor<unknown>> },
  ref: React.Ref<unknown>,
) {
  return <Slide direction="up" ref={ref} {...props} />;
});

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
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      TransitionComponent={isMobile ? SlideUpTransition : undefined}
      maxWidth={false}
      sx={{
        "& .MuiBackdrop-root": {
          backgroundColor: isMobile ? "rgba(0, 0, 0, 0.48)" : "rgba(0, 0, 0, 0.52)",
          backdropFilter: isMobile ? "blur(14px)" : "blur(12px)",
          WebkitBackdropFilter: isMobile ? "blur(14px)" : "blur(12px)",
        },
      }}
      PaperProps={{
        ...({ "data-lenis-prevent": true } as object),
        sx: isMobile
          ? {
              position: "fixed",
              bottom: "calc(8px + env(safe-area-inset-bottom, 0px))",
              left: "8px",
              right: "8px",
              m: 0,
              width: "calc(100% - 16px)",
              maxWidth: "calc(100% - 16px)",
              height: "min(78dvh, 640px)",
              maxHeight: "84dvh",
              padding: "0 5px 5px",
              borderRadius: "24px",
              overflow: "hidden",
              backgroundColor: "#0f0f0f",
              backgroundImage: "none",
              border: "1px solid #262626",
              boxShadow: "0 38px 110px rgba(0, 0, 0, 0.84), 0 8px 30px rgba(0, 0, 0, 0.6)",
              color: "#f2f2f2",
            }
          : {
              width: "clamp(700px, 62.6vw, 836px)",
              maxWidth: "94vw",
              height: "min(466px, 86vh)",
              maxHeight: "88vh",
              m: "20px",
              padding: "0 5px 5px",
              borderRadius: "21px",
              overflow: "hidden",
              backgroundColor: "#0f0f0f",
              backgroundImage: "none",
              border: "1px solid #262626",
              boxShadow: "0 38px 110px rgba(0, 0, 0, 0.84), 0 8px 30px rgba(0, 0, 0, 0.6)",
              color: "#f2f2f2",
            },
      }}
    >
      {open ? <SearchDialogBody handleClose={handleClose} onOpenSettings={onOpenSettings} /> : null}
    </Dialog>
  );
}
