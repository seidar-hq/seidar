"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import type { SvgIconComponent } from "@mui/icons-material";
import CloseIcon from "@mui/icons-material/Close";
import { AUTOMATIONS_ENABLED, DISCOVER_ENABLED } from "@/lib/features";
import TravelExploreOutlinedIcon from "@mui/icons-material/TravelExploreOutlined";
import AutoModeOutlinedIcon from "@mui/icons-material/AutoModeOutlined";
import SpaceDashboardOutlinedIcon from "@mui/icons-material/SpaceDashboardOutlined";
import SwapHorizOutlinedIcon from "@mui/icons-material/SwapHorizOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import AltRouteOutlinedIcon from "@mui/icons-material/AltRouteOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SavingsOutlinedIcon from "@mui/icons-material/SavingsOutlined";
import HandshakeOutlinedIcon from "@mui/icons-material/HandshakeOutlined";
import WaterOutlinedIcon from "@mui/icons-material/WaterOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { GlassPaper } from "@/components/common/GlassDialog";
import TokenComponent from "@/components/common/TokenComponent";
import TokenLogo from "@/components/common/TokenLogo";
import { assetHref, priceText, useMarketAssets } from "@/components/market/marketData";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import { SearchIcon } from "@/components/icons/HeaderIcons";
import { shortAddress } from "@/lib/format";
import { publicJson } from "@/lib/session";
import { defaultWalletName } from "@/lib/walletName";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";

const ResultsScroller = styled(Box)({
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  gap: "0.75rem",
  margin: "0 -1rem",
  padding: "0 1rem",
});

const SearchRow = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.75rem",
  flex: 1,
  minWidth: 0,
  padding: "0.5rem 0.75rem",
  height: "2.625rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.surfaceBg.softInset,
  borderTop: `0.0625rem solid ${theme.palette.border.main700}`,
  borderBottom: `0.0625rem solid ${theme.palette.border.main700}`,
  flexShrink: 0,
}));

const SearchInputField = styled(InputBase)(({ theme }) => ({
  flex: 1,
  color: theme.palette.common.black,
  "& input": { padding: 0, "&::placeholder": { color: theme.palette.grey[200], opacity: 1 } },
}));

const CloseButton = styled(IconButton)(({ theme }) => {
  const line = theme.palette.mode === "dark" ? theme.palette.overlay.white08 : theme.palette.border.main1000;
  return {
    width: "2rem",
    height: "2rem",
    color: theme.palette.common.black,
    backgroundColor: theme.palette.grey[800],
    borderTop: `0.0625rem solid ${line}`,
    borderBottom: `0.0625rem solid ${line}`,
    "&:hover": { backgroundColor: theme.palette.grey[300] },
    "& svg": { fontSize: "1.125rem" },
    flexShrink: 0,
  };
});

const EscChip = styled(Box)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "0.125rem 0.25rem",
  borderRadius: "0.25rem",
  border: `0.03125rem solid ${theme.palette.border.main700}`,
  lineHeight: 1,
}));

const SuggestionsRow = styled(Box)({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" });

const SuggestionChip = styled(Box)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  height: "1.875rem",
  padding: "0.5rem 0.75rem",
  borderRadius: "6.25rem",
  color: theme.palette.common.black,
  backgroundColor: theme.palette.surfaceBg.softInset,
  borderTop: `0.0625rem solid ${theme.palette.border.main700}`,
  borderBottom: `0.0625rem solid ${theme.palette.border.main700}`,
  cursor: "pointer",
  transition: "background-color 0.15s ease",
  "&:hover": { backgroundColor: theme.palette.surfaceBg.pill },
}));

const ResultRow = styled(Box, { shouldForwardProp: (p) => p !== "active" })<{ active?: boolean }>(
  ({ theme, active }) => ({
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    padding: "1rem",
    borderRadius: "0.5rem",
    backgroundColor: active ? theme.palette.surfaceBg.pill : theme.palette.surfaceBg.softInset,
    borderTop: `0.0625rem solid ${active ? theme.palette.border.main700 : "transparent"}`,
    borderBottom: `0.0625rem solid ${active ? theme.palette.border.main700 : "transparent"}`,
    cursor: "pointer",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    "&:hover": {
      backgroundColor: theme.palette.surfaceBg.pill,
      borderTopColor: theme.palette.border.main700,
      borderBottomColor: theme.palette.border.main700,
    },
  }),
);

const SUGGESTIONS = [
  { label: "Portfolio", route: "/portfolio" },
  ...(DISCOVER_ENABLED ? [{ label: "Discover", route: "/discover" }] : []),
  ...(AUTOMATIONS_ENABLED ? [{ label: "Automations", route: "/automations" }] : []),
  { label: "Bridge", route: "/trade/bridge" },
  { label: "Swap", route: "/trade/dex" },
  { label: "Perps", route: "/trade/perps" },
  { label: "Predict", route: "/trade/predict" },
  { label: "Pools", route: "/earn/pools" },
  { label: "Vaults", route: "/earn/vaults" },
];

type Page = { id: string; name: string; route: string; Icon: SvgIconComponent };

const PAGES: Page[] = [
  { id: "portfolio", name: "Portfolio", route: "/portfolio", Icon: SpaceDashboardOutlinedIcon },
  ...(DISCOVER_ENABLED ? [{ id: "discover", name: "Discover wallets", route: "/discover", Icon: TravelExploreOutlinedIcon }] : []),
  ...(AUTOMATIONS_ENABLED ? [{ id: "automations", name: "Automations", route: "/automations", Icon: AutoModeOutlinedIcon }] : []),
  { id: "trade-swap", name: "Trade / Swap", route: "/trade", Icon: SwapHorizOutlinedIcon },
  { id: "dex", name: "Swap", route: "/trade/dex", Icon: SwapHorizOutlinedIcon },
  { id: "perps", name: "Perps", route: "/trade/perps", Icon: ShowChartOutlinedIcon },
  { id: "predict", name: "Predict", route: "/trade/predict", Icon: ShowChartOutlinedIcon },
  { id: "bridge", name: "Bridge", route: "/trade/bridge", Icon: AltRouteOutlinedIcon },
  { id: "activity", name: "Activity (history)", route: "/portfolio?tab=activity", Icon: ReceiptLongOutlinedIcon },
  { id: "earn", name: "Earn", route: "/earn", Icon: SavingsOutlinedIcon },
  { id: "lend-borrow", name: "Lend & Borrow", route: "/earn/lending&borrow", Icon: HandshakeOutlinedIcon },
  { id: "pools", name: "Pools", route: "/earn/pools", Icon: WaterOutlinedIcon },
  { id: "vaults", name: "Vaults", route: "/earn/vaults", Icon: SavingsOutlinedIcon },
  { id: "settings", name: "Settings", route: "/settings", Icon: SettingsOutlinedIcon },
];

const matchesQuery = (query: string, ...fields: string[]) => {
  if (!query) return true;
  const q = query.toLowerCase().trim();
  return fields.some((f) => f.toLowerCase().includes(q));
};

/** A person from the API's profile search. */
type Person = { address: string; username: string | null; avatar: string | null };

type SearchToken = {
  id: string;
  code: string;
  name: string | null;
  issuer: string | null;
  contract: string | null;
  icon: string | null;
  price: number | null;
  change24h: number | null;
};

export default function SearchDialog({ open, handleClose }: { open: boolean; handleClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [peopleBusy, setPeopleBusy] = useState(false);
  const { assets } = useMarketAssets();
  const { tokens: swapTokens } = useTokenCatalogue();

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
        issuer: a.issuer,
        contract: a.contract,
        icon: a.icon,
        price: a.price,
        change24h: a.change24h,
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
        issuer: t.issuer,
        contract: t.contract,
        icon: t.icon ?? null,
        price: null,
        change24h: null,
      });
    }
    return out;
  }, [assets, swapTokens]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setPeople([]);
      setPeopleBusy(false);
    }
  }, [open]);

  // People: usernames (contains) and wallet addresses (prefix or the exact wallet), a beat after
  // typing stops. Pages stay instant.
  const term = query.trim();
  useEffect(() => {
    if (!open) return;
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
  }, [open, term]);

  const activeId = useMemo(() => {
    const match = [...PAGES]
      .sort((a, b) => b.route.length - a.route.length)
      .find((p) => pathname === p.route || pathname.startsWith(`${p.route}/`));
    return match?.id;
  }, [pathname]);

  const results = useMemo(() => PAGES.filter((p) => matchesQuery(query, p.name, p.route)), [query]);

  const matchedTokens = useMemo(() => {
    const q = term.toLowerCase();
    if (!q) return [];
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
      .sort((a, b) => a.s - b.s)
      .slice(0, 8)
      .map((x) => x.t);
  }, [allTokens, term]);

  const go = (route: string) => {
    router.push(route);
    handleClose();
  };

  return (
    <GlassPaper
      open={open}
      onClose={(_, reason) => reason !== "backdropClick" && handleClose()}
      maxWidth={false}
      PaperProps={{ sx: { maxWidth: "38.75rem", gap: "1rem", maxHeight: "80vh", overflow: "hidden" } }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%" }}>
        <SearchRow>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1, minWidth: 0 }}>
            <Box sx={{ display: "inline-flex", color: "grey.200", flexShrink: 0 }}>
              <SearchIcon size="1.125rem" />
            </Box>
            <SearchInputField
              placeholder="Search tokens, people, pages, wallets..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              inputProps={{ "aria-label": "Search tokens, people, pages and wallets" }}
            />
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexShrink: 0 }}>
            <Typography variant="subtitle3" color="grey.200">
              Press
            </Typography>
            <EscChip>
              <Typography variant="caption" color="grey.200">
                ESC
              </Typography>
            </EscChip>
          </Box>
        </SearchRow>
        <CloseButton onClick={handleClose}>
          <CloseIcon />
        </CloseButton>
      </Box>
      <SuggestionsRow>
        <Typography variant="caption" color="grey.200">
          Try these
        </Typography>
        {SUGGESTIONS.map((s) => (
          <SuggestionChip key={s.label} onClick={() => go(s.route)}>
            <Typography variant="caption" color="common.black">
              {s.label}
            </Typography>
          </SuggestionChip>
        ))}
      </SuggestionsRow>
      <ResultsScroller>
        {matchedTokens.length > 0 && (
          <>
            <Typography variant="caption" color="common.black" sx={{ textTransform: "uppercase" }}>
              Tokens
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {matchedTokens.map((t) => (
                <ResultRow key={t.id} onClick={() => go(assetHref({ code: t.code, issuer: t.issuer, contract: t.contract }))}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                    <TokenLogo code={t.code} issuer={t.issuer} contract={t.contract} src={t.icon} size="2.25rem" />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }} noWrap>
                        {t.code}
                      </Typography>
                      <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
                        {t.name ?? "Stellar asset"}
                      </Typography>
                    </Box>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", flexShrink: 0 }}>
                    {t.price != null && (
                      <Box sx={{ textAlign: "right" }}>
                        <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
                          {priceText(t.price)}
                        </Typography>
                        {t.change24h != null && (
                          <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: t.change24h >= 0 ? "green.main" : "error.main" }}>
                            {t.change24h >= 0 ? "+" : "−"}
                            {Math.abs(t.change24h).toFixed(2)}%
                          </Typography>
                        )}
                      </Box>
                    )}
                    <ChevronRightRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
                  </Box>
                </ResultRow>
              ))}
            </Box>
          </>
        )}
        {people.length > 0 && (
          <>
            <Typography variant="caption" color="common.black" sx={{ textTransform: "uppercase" }}>
              People
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {people.map((p) => (
                <ResultRow key={p.address} onClick={() => go(`/profile?address=${p.address}`)}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                    <Box sx={{ lineHeight: 0, flexShrink: 0 }}>
                      <ProfileAvatar address={p.address} src={p.avatar} size="2.25rem" />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }} noWrap>
                        {p.username ?? defaultWalletName(p.address)}
                      </Typography>
                      <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }} noWrap>
                        {shortAddress(p.address, 8, 8)}
                      </Typography>
                    </Box>
                  </Box>
                  <ChevronRightRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200", flexShrink: 0 }} />
                </ResultRow>
              ))}
            </Box>
          </>
        )}
        {results.length > 0 && (
          <>
            <Typography variant="caption" color="common.black" sx={{ textTransform: "uppercase" }}>
              Pages
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {results.map((p) => (
                <ResultRow key={p.id} active={p.id === activeId} onClick={() => go(p.route)}>
                  <TokenComponent
                    header={p.name}
                    icon={<p.Icon sx={{ fontSize: "1.25rem", color: "grey.200" }} />}
                    isSubtitle={false}
                    variant="body1"
                  />
                </ResultRow>
              ))}
            </Box>
          </>
        )}
        {matchedTokens.length === 0 && results.length === 0 && people.length === 0 && (
          <Box sx={{ display: "flex", justifyContent: "center", py: "1rem" }}>
            <Typography variant="caption" color="grey.200">
              {peopleBusy ? "Searching people…" : <>No results for &quot;{query}&quot;</>}
            </Typography>
          </Box>
        )}
      </ResultsScroller>
    </GlassPaper>
  );
}
