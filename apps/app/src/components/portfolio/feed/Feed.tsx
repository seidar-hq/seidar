"use client";

// The Portfolio feed (right-hand panel): what's happening on Stellar DeFi, as it happens.
// Latest (time), Top (ranked by significance x freshness, see useFeed) or Watching (only what
// touches your starred tokens or watched wallets), filtered by kind, with a pinned daily recap.

import { memo, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Menu from "@mui/material/Menu";
import Typography from "@mui/material/Typography";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import PushPinRoundedIcon from "@mui/icons-material/PushPinRounded";
import VerifiedRoundedIcon from "@mui/icons-material/VerifiedRounded";
import WhatshotRoundedIcon from "@mui/icons-material/WhatshotRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import { WalletAvatar } from "@/components/discover/parts";
import { useSavedWallets } from "@/components/discover/discoverData";
import { assetHref, compactUsd, priceText } from "@/components/market/marketData";
import { shortAddress } from "@/lib/format";
import { useTokenWatchlist } from "@/lib/tokenWatchlist";
import { FEED_KINDS, useFeed, type FeedItem, type FeedKind, type Scope, type Swap } from "./useFeed";

const UP = "#01BA64";
const DOWN = "#F04438";
const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: "latest", label: "Latest", hint: "Everything, newest first" },
  { id: "top", label: "Top", hint: "Ranked by how much it matters, and how fresh" },
  { id: "watching", label: "Watching", hint: "Only your starred tokens and watched wallets" },
];
const FILTER_KEY = "seidar:feed:kinds";
const SCOPE_KEY = "seidar:feed:scope";

function ago(t: number, now: number) {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
function useClock(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
/** "3m": ticks on its own, so rows never redraw for the clock. */
function Ago({ t }: { t: number }) {
  const now = useClock();
  return <>{ago(t, now)}</>;
}

const amt = (v: number) => {
  const a = Math.abs(v);
  return a >= 1000 ? a.toLocaleString(undefined, { maximumFractionDigits: 0 }) : a >= 1 ? a.toLocaleString(undefined, { maximumFractionDigits: 2 }) : a.toLocaleString(undefined, { maximumSignificantDigits: 3 });
};

const Badge = ({ children, color, bg }: { children: React.ReactNode; color: string; bg: string }) => (
  <Box component="span" sx={{ display: "inline-flex", alignItems: "center", height: "1.25rem", px: "0.4rem", borderRadius: "0.375rem", fontSize: "0.6875rem", fontWeight: 700, color, backgroundColor: bg, whiteSpace: "nowrap" }}>
    {children}
  </Box>
);

const rowSx = (fresh: boolean) =>
  ({
    display: "flex",
    gap: "0.75rem",
    mx: "0.375rem",
    px: "0.625rem",
    py: "0.75rem",
    borderRadius: "0.875rem",
    textDecoration: "none",
    color: "inherit",
    transition: "background-color 140ms ease",
    animation: fresh ? "seidarFeedIn 1.4s ease-out" : "none",
    "@keyframes seidarFeedIn": { "0%": { backgroundColor: "rgba(1, 186, 100, 0.16)" }, "100%": { backgroundColor: "transparent" } },
    "&:hover": { backgroundColor: "overlay.white08" },
  }) as const;

const Head = ({ who, badge, time }: { who: React.ReactNode; badge: React.ReactNode; time: number }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
    <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 600, minWidth: 0 }} noWrap>
      {who}
    </Typography>
    {badge}
    <Typography sx={{ ml: "auto", pl: "0.5rem", fontSize: "0.8125rem", color: "grey.200", flexShrink: 0 }}>
      <Ago t={time} />
    </Typography>
  </Box>
);

const SwapLine = ({ s }: { s: Swap }) => {
  const [a, b] = s.legs;
  if (!a || !b) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.375rem", flexWrap: "wrap" }}>
      <TokenLogo code={a.code} size="1.125rem" />
      <Typography sx={{ fontSize: "0.875rem", color: "common.black", fontWeight: 600 }}>
        {amt(a.amount)} <TokenName code={a.code} />
      </Typography>
      <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>⇄</Typography>
      <TokenLogo code={b.code} size="1.125rem" />
      <Typography sx={{ fontSize: "0.875rem", color: "common.black", fontWeight: 600 }}>
        {amt(b.amount)} <TokenName code={b.code} />
      </Typography>
    </Box>
  );
};

const Row = memo(function Row({ it, fresh, names }: { it: FeedItem; fresh: boolean; names: Map<string, string> }) {
  if (it.kind === "swap" || it.kind === "whale") {
    const s = it.swap;
    const whale = it.kind === "whale";
    return (
      <Box component="a" href={`https://stellar.expert/explorer/public/tx/${s.tx}`} target="_blank" rel="noreferrer" sx={rowSx(fresh)}>
        {s.account ? <WalletAvatar address={s.account} size="2.5rem" /> : <Box sx={{ width: "2.5rem", flexShrink: 0 }} />}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Head
            who={s.account ? (names.get(s.account) ?? shortAddress(s.account, 4, 4)) : "Someone"}
            badge={whale ? <Badge color="#F5A524" bg="rgba(245, 165, 36, 0.16)">🐋 Whale</Badge> : <Badge color="#8EA2FF" bg="rgba(100, 130, 255, 0.16)">Swap</Badge>}
            time={s.time}
          />
          <SwapLine s={s} />
          <Typography sx={{ mt: "0.25rem", fontSize: "0.75rem", color: "grey.200" }}>
            {s.usd != null ? <Box component="span" sx={{ color: whale ? "#F5A524" : "common.black", fontWeight: 600 }}>{compactUsd(s.usd)}</Box> : null}
            {s.usd != null ? " · " : ""}
            {s.pair} on Aquarius
          </Typography>
        </Box>
      </Box>
    );
  }
  if (it.kind === "busy") {
    return (
      <Box sx={rowSx(fresh)}>
        <Box sx={{ width: "2.5rem", height: "2.5rem", borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", backgroundColor: "rgba(245, 101, 36, 0.14)" }}>
          <WhatshotRoundedIcon sx={{ color: "#F56524", fontSize: "1.375rem" }} />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Head who={it.pair} badge={<Badge color="#F56524" bg="rgba(245, 101, 36, 0.14)">Busy pool</Badge>} time={it.time} />
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", mt: "0.375rem" }}>
            <Box sx={{ display: "flex" }}>
              {it.accounts.slice(0, 4).map((a, i) => (
                <Box key={a} sx={{ ml: i ? "-0.5rem" : 0, borderRadius: "50%", border: (t) => `0.125rem solid ${t.palette.surfaceBg.section}`, lineHeight: 0 }}>
                  <WalletAvatar address={a} size="1.25rem" />
                </Box>
              ))}
            </Box>
            <Typography sx={{ fontSize: "0.875rem", color: "common.black" }}>
              <b>{it.traders}</b> traders · {it.swaps} swaps · <b>{compactUsd(it.usd)}</b>
            </Typography>
          </Box>
          <Typography sx={{ mt: "0.25rem", fontSize: "0.75rem", color: "grey.200" }}>within 10 minutes on Aquarius</Typography>
        </Box>
      </Box>
    );
  }
  if (it.kind === "move") {
    const a = it.asset;
    const up = it.change >= 0;
    return (
      <Box component="a" href={assetHref(a)} sx={rowSx(fresh)}>
        <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="2.5rem" />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Head who={<TokenName code={a.code} issuer={a.issuer} contract={a.contract} />} badge={<Badge color={up ? UP : DOWN} bg={up ? "rgba(1, 186, 100, 0.14)" : "rgba(240, 68, 56, 0.14)"}>{up ? "Pumping" : "Dropping"}</Badge>} time={it.time} />
          <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.5rem", mt: "0.375rem" }}>
            <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 600 }}>{priceText(a.price)}</Typography>
            <Typography sx={{ fontSize: "0.875rem", color: up ? UP : DOWN, fontWeight: 600 }}>
              {up ? "▲" : "▼"} {Math.abs(it.change).toFixed(2)}%
            </Typography>
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>24h</Typography>
          </Box>
          {a.marketCap != null && <Typography sx={{ mt: "0.25rem", fontSize: "0.75rem", color: "grey.200" }}>{compactUsd(a.marketCap)} market cap</Typography>}
        </Box>
      </Box>
    );
  }
  if (it.kind !== "news") return null;
  return (
    <Box component="a" href={it.link} target="_blank" rel="noreferrer" sx={rowSx(fresh)}>
      <Box sx={{ width: "2.5rem", height: "2.5rem", borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", backgroundColor: "overlay.white08" }}>
        <ArticleOutlinedIcon sx={{ color: "grey.200", fontSize: "1.25rem" }} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Head who="Lumen Loop" badge={<Badge color="#B3B3B3" bg="rgba(255,255,255,0.08)">News</Badge>} time={it.time} />
        <Typography sx={{ mt: "0.375rem", fontSize: "0.875rem", color: "common.black", lineHeight: 1.4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{it.title}</Typography>
      </Box>
    </Box>
  );
});

function Recap({ recap }: { recap: { date: Date; lines: string[] } }) {
  const [open, setOpen] = useState(true);
  const [more, setMore] = useState(false);
  const shown = more ? recap.lines : recap.lines.slice(0, 3);
  return (
    <Box sx={{ mx: "0.375rem", px: "0.625rem", py: "0.75rem", borderBottom: (t) => `0.0625rem solid ${t.palette.border.table}` }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Box component="img" src="/assets/favicon.svg" alt="" sx={{ width: "2.5rem", height: "2.5rem", borderRadius: "50%", backgroundColor: "#1d1d1d", p: "0.4rem", boxSizing: "border-box" }} />
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>Seidar</Typography>
        <VerifiedRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
        <ButtonBase onClick={() => setOpen((o) => !o)} sx={{ ml: "auto", gap: "0.25rem", px: "0.5rem", height: "1.75rem", borderRadius: "0.5rem", fontSize: "0.8125rem", color: "grey.200", "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}>
          <PushPinRoundedIcon sx={{ fontSize: "0.9375rem", transform: "rotate(30deg)" }} />
          Pinned
          {open ? <KeyboardArrowUpRoundedIcon sx={{ fontSize: "1.125rem" }} /> : <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem" }} />}
        </ButtonBase>
      </Box>
      <Collapse in={open} timeout={260}>
        <Box sx={{ mt: "0.625rem", ml: "3rem", borderRadius: "0.875rem", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, overflow: "hidden" }}>
          <Typography sx={{ px: "0.875rem", py: "0.5rem", fontSize: "0.8125rem", fontWeight: 700, color: "common.black", backgroundColor: "overlay.white08" }}>
            Recap: {recap.date.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}
          </Typography>
          <Box component="ul" sx={{ m: 0, px: "0.875rem", py: "0.625rem", pl: "1.75rem", display: "grid", gap: "0.375rem" }}>
            {shown.map((l, i) => (
              <Typography component="li" key={i} sx={{ fontSize: "0.8125rem", color: "common.black", lineHeight: 1.45 }}>
                {l}
              </Typography>
            ))}
          </Box>
          {recap.lines.length > 3 && (
            <ButtonBase onClick={() => setMore((m) => !m)} sx={{ px: "0.875rem", pb: "0.625rem", fontSize: "0.8125rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
              {more ? "Show less" : "Show more"}
            </ButtonBase>
          )}
        </Box>
      </Collapse>
    </Box>
  );
}

function readSet(): Set<FeedKind> {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (Array.isArray(v)) return new Set(v.filter((x) => FEED_KINDS.some((k) => k.id === x)));
  } catch {
    /* default */
  }
  return new Set(FEED_KINDS.map((k) => k.id));
}

export default function Feed() {
  const [kinds, setKinds] = useState<Set<FeedKind>>(() => new Set(FEED_KINDS.map((k) => k.id)));
  const [scope, setScope] = useState<Scope>("latest");
  useEffect(() => {
    setKinds(readSet());
    try {
      const s = localStorage.getItem(SCOPE_KEY) as Scope | null;
      if (s && SCOPES.some((x) => x.id === s)) setScope(s);
    } catch {
      /* default */
    }
  }, []);
  const saveKinds = (next: Set<FeedKind>) => {
    setKinds(next);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify([...next]));
    } catch {
      /* this visit only */
    }
  };
  const pickScope = (s: Scope) => {
    setScope(s);
    try {
      localStorage.setItem(SCOPE_KEY, s);
    } catch {
      /* this visit only */
    }
  };

  const watch = useTokenWatchlist();
  const saved = useSavedWallets();
  // Starred and every group: "Watching" covers all the tokens on the user's lists.
  const watchTokens = useMemo(
    () => new Set([...watch.ids, ...watch.groups.flatMap((g) => g.tokens)].map((id) => (id.includes(":") ? id.split(":")[0] : id).toUpperCase())),
    [watch.ids, watch.groups],
  );
  const watchWallets = useMemo(() => new Set(saved.watch.map((w) => w.address)), [saved.watch]);
  const names = useMemo(() => new Map(saved.watch.filter((w) => w.name).map((w) => [w.address, w.name!])), [saved.watch]);
  const { items, recap, loading, failed } = useFeed({ kinds, scope, watchTokens, watchWallets });

  // Fresh items flash; when scrolled down, a pill offers to jump to them instead of shifting the list.
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [unread, setUnread] = useState(0);
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!items.length) return;
    if (!seen.current) {
      seen.current = new Set(items.map((i) => i.id));
      return;
    }
    const added = items.filter((i) => !seen.current!.has(i.id)).map((i) => i.id);
    if (!added.length) return;
    added.forEach((id) => seen.current!.add(id));
    setFresh(new Set(added));
    if ((list.current?.scrollTop ?? 0) > 40 && scope === "latest") setUnread((n) => n + added.length);
  }, [items, scope]);

  const [scopeEl, setScopeEl] = useState<HTMLElement | null>(null);
  const [filterEl, setFilterEl] = useState<HTMLElement | null>(null);
  const allOn = kinds.size === FEED_KINDS.length;
  const menuPaper = {
    elevation: 0,
    sx: (t: import("@mui/material/styles").Theme) => ({
      mt: "0.5rem",
      p: "0.375rem",
      minWidth: "15rem",
      borderRadius: "1rem",
      backgroundColor: t.palette.surfaceBg.section,
      backgroundImage: "none",
      border: `0.0625rem solid ${t.palette.overlay.white16}`,
      boxShadow: "0 1rem 2.5rem rgba(0,0,0,0.45)",
    }),
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", position: "relative" }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "0.75rem", py: "0.625rem", flexShrink: 0 }}>
        <ButtonBase
          onClick={(e) => setScopeEl(e.currentTarget)}
          sx={{ gap: "0.25rem", pl: "0.75rem", pr: "0.5rem", height: "2rem", borderRadius: "0.625rem", fontSize: "0.875rem", fontWeight: 600, color: "common.black", backgroundColor: "overlay.white08", "&:hover": { backgroundColor: "overlay.white16" } }}
        >
          {SCOPES.find((s) => s.id === scope)?.label}
          <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200", transition: "transform 160ms ease", transform: scopeEl ? "rotate(180deg)" : "none" }} />
        </ButtonBase>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
          <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: failed ? DOWN : UP, animation: failed ? "none" : "seidarLive 1.6s ease-in-out infinite", "@keyframes seidarLive": { "0%,100%": { opacity: 1 }, "50%": { opacity: 0.3 } } }} />
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", mr: "0.375rem" }}>{failed ? "Offline" : "Live"}</Typography>
          <ButtonBase
            onClick={(e) => setFilterEl(e.currentTarget)}
            sx={{ gap: "0.25rem", px: "0.5rem", height: "2rem", borderRadius: "0.625rem", fontSize: "0.875rem", color: allOn ? "grey.200" : "primary.main", "&:hover": { color: "common.black", backgroundColor: "overlay.white08" } }}
          >
            <FilterAltOutlinedIcon sx={{ fontSize: "1.125rem" }} />
            Filter{allOn ? "" : ` (${kinds.size})`}
          </ButtonBase>
        </Box>
      </Box>

      <Menu anchorEl={scopeEl} open={!!scopeEl} onClose={() => setScopeEl(null)} slotProps={{ paper: menuPaper }} transitionDuration={180}>
        {SCOPES.map((s) => (
          <ButtonBase
            key={s.id}
            onClick={() => {
              pickScope(s.id);
              setScopeEl(null);
              list.current?.scrollTo({ top: 0 });
            }}
            sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left", px: "0.75rem", py: "0.625rem", borderRadius: "0.625rem", "&:hover": { backgroundColor: "overlay.white08" } }}
          >
            <Box sx={{ flex: 1 }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>{s.label}</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{s.hint}</Typography>
            </Box>
            {scope === s.id && <CheckRoundedIcon sx={{ fontSize: "1.125rem", color: "primary.main" }} />}
          </ButtonBase>
        ))}
      </Menu>

      <Menu anchorEl={filterEl} open={!!filterEl} onClose={() => setFilterEl(null)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }} slotProps={{ paper: menuPaper }} transitionDuration={180}>
        <ButtonBase
          onClick={() => saveKinds(allOn ? new Set() : new Set(FEED_KINDS.map((k) => k.id)))}
          sx={{ width: "100%", justifyContent: "flex-start", px: "0.75rem", py: "0.5rem", borderRadius: "0.625rem", fontSize: "0.9375rem", fontWeight: 600, color: "primary.main", "&:hover": { backgroundColor: "overlay.white08" } }}
        >
          {allOn ? "Deselect all" : "Select all"}
        </ButtonBase>
        <Box sx={{ height: "0.0625rem", my: "0.25rem", mx: "0.5rem", backgroundColor: "overlay.white08" }} />
        {FEED_KINDS.map((k) => {
          const on = kinds.has(k.id);
          return (
            <ButtonBase
              key={k.id}
              onClick={() => {
                const n = new Set(kinds);
                if (on) n.delete(k.id);
                else n.add(k.id);
                saveKinds(n);
              }}
              sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left", px: "0.75rem", py: "0.5rem", borderRadius: "0.625rem", "&:hover": { backgroundColor: "overlay.white08" } }}
            >
              <Box sx={{ flex: 1 }}>
                <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }}>{k.label}</Typography>
                <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>{k.hint}</Typography>
              </Box>
              <Box
                sx={{
                  width: "1.25rem",
                  height: "1.25rem",
                  borderRadius: "0.375rem",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  transition: "background-color 140ms ease, border-color 140ms ease",
                  backgroundColor: on ? "primary.main" : "transparent",
                  border: (t) => `0.125rem solid ${on ? t.palette.primary.main : t.palette.overlay.white40}`,
                }}
              >
                {on && <CheckRoundedIcon sx={{ fontSize: "0.9375rem", color: "#fff" }} />}
              </Box>
            </ButtonBase>
          );
        })}
      </Menu>

      {unread > 0 && (
        <ButtonBase
          onClick={() => {
            list.current?.scrollTo({ top: 0, behavior: "smooth" });
            setUnread(0);
          }}
          sx={{
            position: "absolute",
            top: "3.5rem",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 3,
            px: "0.875rem",
            height: "1.875rem",
            borderRadius: "999rem",
            fontSize: "0.8125rem",
            fontWeight: 600,
            color: "#fff",
            backgroundColor: "primary.main",
            boxShadow: "0 0.5rem 1.25rem rgba(0,0,0,0.35)",
            "@keyframes seidarPillIn": { from: { opacity: 0, transform: "translate(-50%, -0.5rem)" }, to: { opacity: 1, transform: "translate(-50%, 0)" } },
            animation: "seidarPillIn 240ms ease-out",
          }}
        >
          ↑ {unread} new
        </ButtonBase>
      )}

      <Box
        ref={list}
        onScroll={(e) => {
          if ((e.currentTarget.scrollTop ?? 0) < 20 && unread) setUnread(0);
        }}
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", contain: "content", pb: "0.5rem", scrollbarWidth: "thin" }}
      >
        {recap && scope !== "watching" && <Recap recap={recap} />}
        {loading && !items.length ? (
          <Box sx={{ p: "0.75rem", display: "grid", gap: "0.75rem" }}>
            {Array.from({ length: 7 }, (_, i) => (
              <Shimmer key={i} on width="100%" height="3.75rem" />
            ))}
          </Box>
        ) : !items.length ? (
          <Box sx={{ p: "2.5rem 1.25rem", textAlign: "center" }}>
            <Typography sx={{ fontSize: "0.9375rem", color: "common.black", fontWeight: 600 }}>
              {failed ? "The feed didn't load" : scope === "watching" ? "Nothing about your watchlist yet" : kinds.size ? "Quiet right now" : "Everything is filtered out"}
            </Typography>
            <Typography sx={{ mt: "0.375rem", fontSize: "0.8125rem", color: "grey.200" }}>
              {failed
                ? "Retrying every 20 seconds."
                : scope === "watching"
                  ? "Star tokens or watch wallets, and their activity shows here."
                  : kinds.size
                    ? "New activity appears here as it happens."
                    : "Turn some kinds back on in Filter."}
            </Typography>
          </Box>
        ) : (
          items.map((it) => <Row key={it.id} it={it} fresh={fresh.has(it.id)} names={names} />)
        )}
      </Box>
    </Box>
  );
}
