"use client";

// Token panel on the token page: a quick way to hop between tokens (your Watchlist, Popular ones, or
// what you hold). It slides over the page from the left edge instead of taking a column, so the page
// keeps its full two-column layout; on very wide screens it docks beside the page, which moves over
// to make room. Opened and closed with the handle on the left edge (or Esc / a click outside when it
// floats). Remembers whether it was open. Clicking a token switches the page and keeps it open.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import KeyboardDoubleArrowLeftRoundedIcon from "@mui/icons-material/KeyboardDoubleArrowLeftRounded";
import KeyboardDoubleArrowRightRoundedIcon from "@mui/icons-material/KeyboardDoubleArrowRightRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { assetHref, compactUsd, pctColor, pctText, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { STARRED, tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";

const OPEN_KEY = "seidar:tokenpanel:open";
/** Wide enough to dock the panel beside the page instead of floating over it. */
const DOCK = "(min-width: 100rem)";
export const PANEL_WIDTH = "21rem";

type List = "watchlist" | "popular" | "holdings";
type Sort = "mc" | "change" | "volume";
const SORT_LABEL: Record<Sort, string> = { mc: "Market cap", change: "24h change", volume: "Volume" };
const LISTS: { id: List; label: string }[] = [
  { id: "watchlist", label: "Watchlist" },
  { id: "popular", label: "Popular" },
  { id: "holdings", label: "Holdings" },
];

function usePanelOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(OPEN_KEY) === "1");
    } catch {
      /* closed */
    }
  }, []);
  const set = (v: boolean) => {
    setOpen(v);
    try {
      localStorage.setItem(OPEN_KEY, v ? "1" : "0");
    } catch {
      /* this visit only */
    }
  };
  return [open, set] as const;
}

function Row({ a, active, starred, onOpen }: { a: MarketAsset; active: boolean; starred: boolean; onOpen: () => void }) {
  return (
    <ButtonBase
      onClick={onOpen}
      sx={{
        display: "flex",
        width: "100%",
        gap: "0.75rem",
        alignItems: "center",
        px: "0.75rem",
        py: "0.625rem",
        borderRadius: "0.875rem",
        textAlign: "left",
        backgroundColor: active ? "overlay.white08" : "transparent",
        "&:hover": { backgroundColor: "overlay.white08" },
      }}
    >
      <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="2.25rem" />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black", whiteSpace: "nowrap", flexShrink: 0 }}>{a.code}</Typography>
          {starred && <StarRoundedIcon sx={{ fontSize: "0.9375rem", color: "#F5B83D" }} />}
        </Box>
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
          {a.marketCap != null ? `${compactUsd(a.marketCap)} MC` : (a.domain ?? a.name)}
        </Typography>
      </Box>
      <Box sx={{ textAlign: "right", flexShrink: 0 }}>
        <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{priceText(a.price)}</Typography>
        <Typography sx={{ fontSize: "0.75rem", color: pctColor(a.change24h) }}>{pctText(a.change24h)}</Typography>
      </Box>
    </ButtonBase>
  );
}

function PanelBody({ current, onClose }: { current: string; onClose: () => void }) {
  const router = useRouter();
  const { assets, loading } = useMarketAssets();
  const watch = useTokenWatchlist();
  const { portfolioAddresses } = useWallet();
  const balances = useBalances(portfolioAddresses);
  const [list, setList] = useState<List>("watchlist");
  const [group, setGroup] = useState<string>(STARRED);
  const [sort, setSort] = useState<Sort>("mc");
  const [q, setQ] = useState("");

  // Start on Popular when there's nothing on the Watchlist yet.
  useEffect(() => {
    if (!watch.ids.length && !watch.groups.some((g) => g.tokens.length)) setList("popular");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const priced = useMemo(() => assets.filter((a) => a.price != null), [assets]);
  const held = useMemo(() => new Set(balances.tokens.filter((t) => t.amount > 0).map((t) => (t.issuer ? `${t.code}:${t.issuer}` : t.code === "XLM" ? "XLM" : t.code))), [balances.tokens]);
  const listIds = list === "watchlist" ? new Set(watch.listOf(group)) : null;

  const rows = useMemo(() => {
    let r = priced;
    if (list === "watchlist") r = r.filter((a) => listIds!.has(tokenWatchId(a)));
    else if (list === "holdings") r = r.filter((a) => held.has(a.id));
    const s = q.trim().toLowerCase();
    if (s) r = r.filter((a) => a.code.toLowerCase().includes(s) || a.name.toLowerCase().includes(s));
    const key = (a: MarketAsset) => (sort === "mc" ? (a.marketCap ?? 0) : sort === "change" ? (a.change24h ?? -Infinity) : (a.volume7d ?? 0));
    return [...r].sort((x, y) => key(y) - key(x)).slice(0, list === "popular" && !s ? 60 : 200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priced, list, group, watch.ids, watch.groups, held, q, sort]);

  const nextSort: Record<Sort, Sort> = { mc: "change", change: "volume", volume: "mc" };
  const groups = [{ id: STARRED, name: "Starred" }, ...watch.groups.map((g) => ({ id: g.id, name: g.name }))];
  const empty =
    list === "watchlist" ? "Star tokens to keep them here." : list === "holdings" ? (portfolioAddresses.length ? "No priced tokens in this portfolio." : "Connect a wallet to see your holdings.") : q ? "No token matches." : "";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", px: "1rem", pt: "0.875rem", pb: "0.5rem" }}>
        <Typography sx={{ flex: 1, fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>Tokens</Typography>
        <Tooltip title="Close" arrow>
          <IconButton onClick={onClose} size="small" sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}>
            <KeyboardDoubleArrowLeftRoundedIcon sx={{ fontSize: "1.25rem" }} />
          </IconButton>
        </Tooltip>
      </Box>

      <Box sx={{ display: "flex", gap: "0.25rem", px: "0.75rem" }}>
        {LISTS.map((l) => (
          <ButtonBase
            key={l.id}
            onClick={() => setList(l.id)}
            sx={{
              px: "0.875rem",
              height: "2.125rem",
              borderRadius: "999rem",
              fontSize: "0.875rem",
              fontWeight: 600,
              color: list === l.id ? "common.black" : "grey.200",
              backgroundColor: list === l.id ? "overlay.white08" : "transparent",
              "&:hover": { color: "common.black" },
            }}
          >
            {l.label}
          </ButtonBase>
        ))}
      </Box>

      <Box sx={{ display: "flex", gap: "0.5rem", alignItems: "center", px: "0.75rem", pt: "0.75rem", pb: "0.5rem" }}>
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", gap: "0.375rem", px: "0.75rem", height: "2.375rem", borderRadius: "999rem", backgroundColor: "overlay.white04", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
          <SearchRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
          <InputBase value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" sx={{ flex: 1, fontSize: "0.875rem", color: "common.black" }} inputProps={{ "aria-label": "Search tokens" }} />
        </Box>
        <Tooltip title={`Sorted by ${SORT_LABEL[sort].toLowerCase()}`} arrow>
          <IconButton onClick={() => setSort(nextSort[sort])} size="small" sx={{ width: "2.375rem", height: "2.375rem", color: "grey.200", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, "&:hover": { color: "common.black" } }}>
            <SwapVertRoundedIcon sx={{ fontSize: "1.125rem" }} />
          </IconButton>
        </Tooltip>
      </Box>

      {list === "watchlist" && groups.length > 1 && (
        <Box sx={{ display: "flex", gap: "0.375rem", px: "0.75rem", pb: "0.5rem", overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
          {groups.map((g) => (
            <ButtonBase
              key={g.id}
              onClick={() => setGroup(g.id)}
              sx={{ flexShrink: 0, px: "0.625rem", height: "1.75rem", borderRadius: "999rem", fontSize: "0.75rem", fontWeight: 600, color: group === g.id ? "common.black" : "grey.200", border: (t) => `0.0625rem solid ${group === g.id ? t.palette.overlay.white16 : "transparent"}` }}
            >
              {g.name}
            </ButtonBase>
          ))}
        </Box>
      )}

      <Typography sx={{ px: "1rem", pb: "0.25rem", fontSize: "0.6875rem", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "grey.200" }}>
        {SORT_LABEL[sort]}
      </Typography>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: "0.375rem", pb: "0.75rem", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }} data-lenis-prevent>
        {loading && !priced.length ? (
          <Typography sx={{ p: "1.5rem", textAlign: "center", fontSize: "0.8125rem", color: "grey.200" }}>Loading tokens…</Typography>
        ) : rows.length ? (
          rows.map((a) => <Row key={a.id} a={a} active={a.id === current} starred={watch.has(tokenWatchId(a))} onOpen={() => router.push(assetHref(a))} />)
        ) : (
          <Typography sx={{ p: "1.5rem", textAlign: "center", fontSize: "0.8125rem", color: "grey.200" }}>{empty}</Typography>
        )}
      </Box>
    </Box>
  );
}

/** The panel plus its edge handle. `current` is the token page's asset id (highlighted in the list). */
export default function TokenPanel({ current }: { current: string }) {
  const [open, setOpen] = usePanelOpen();
  const docked = useMediaQuery(DOCK, { noSsr: true });

  // Esc closes the floating panel.
  useEffect(() => {
    if (!open || docked) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, docked, setOpen]);

  // Docked: the page shifts right to make room (it has the space at this width). Floating: nothing moves.
  useEffect(() => {
    const main = document.querySelector("main");
    if (!main) return;
    main.style.transition = "padding-left 360ms cubic-bezier(0.22, 1, 0.36, 1)";
    main.style.paddingLeft = open && docked ? `calc(${PANEL_WIDTH} + 1rem)` : "";
    return () => {
      main.style.paddingLeft = "";
    };
  }, [open, docked]);

  return (
    <>
      {/* Edge handle, on the left edge below the header; hidden while the panel is open (it has its own close). */}
      <Tooltip title="Browse tokens" arrow placement="right">
        <ButtonBase
          onClick={() => setOpen(!open)}
          aria-label="Show token panel"
          sx={{
            position: "fixed",
            zIndex: 1201,
            left: 0,
            top: "7.5rem",
            width: "1.25rem",
            height: "4.5rem",
            borderRadius: "0 0.875rem 0.875rem 0",
            flexDirection: "column",
            gap: "0.25rem",
            color: "grey.200",
            backgroundColor: "surfaceBg.section",
            border: (t) => `0.0625rem solid ${t.palette.overlay.white16}`,
            borderLeft: "none",
            boxShadow: "0 0.5rem 1.5rem rgba(0,0,0,0.35)",
            opacity: open ? 0 : 1,
            pointerEvents: open ? "none" : "auto",
            transform: open ? "translateX(-100%)" : "none",
            transition: "opacity 200ms ease, transform 300ms cubic-bezier(0.22, 1, 0.36, 1), color 160ms ease",
            "&:hover": { color: "common.black", width: "1.5rem" },
            display: { xs: "none", md: "flex" },
          }}
        >
          <KeyboardDoubleArrowRightRoundedIcon sx={{ fontSize: "1rem" }} />
        </ButtonBase>
      </Tooltip>

      {/* Click-away layer (floating only), clear so the page stays visible. */}
      {open && !docked && <Box data-lenis-prevent onClick={() => setOpen(false)} sx={{ position: "fixed", inset: 0, zIndex: 1199, backgroundColor: "rgba(0,0,0,0.25)", "@keyframes tpFade": { from: { opacity: 0 }, to: { opacity: 1 } }, animation: "tpFade 240ms ease" }} />}

      <Box
        role="dialog"
        aria-label="Tokens"
        aria-hidden={!open}
        data-lenis-prevent
        sx={(t) => ({
          position: "fixed",
          zIndex: 1200,
          top: "6.5rem",
          bottom: "1rem",
          left: "1rem",
          width: PANEL_WIDTH,
          borderRadius: "1.5rem",
          overflow: "hidden",
          backgroundColor: "rgba(28, 28, 32, 0.86)",
          backdropFilter: "blur(1.25rem) saturate(140%)",
          border: `0.0625rem solid ${t.palette.overlay.white08}`,
          boxShadow: docked ? "none" : "0 1.5rem 4rem rgba(0,0,0,0.5)",
          transform: open ? "translateX(0)" : `translateX(calc(-100% - 1.5rem))`,
          opacity: open ? 1 : 0,
          visibility: open ? "visible" : "hidden",
          transition: `transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease, visibility 0s linear ${open ? "0s" : "360ms"}`,
          display: { xs: "none", md: "block" },
        })}
      >
        {open && <PanelBody current={current} onClose={() => setOpen(false)} />}
      </Box>
    </>
  );
}
