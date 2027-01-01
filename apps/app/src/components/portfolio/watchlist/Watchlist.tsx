"use client";

// The profile's Watchlist section: Starred plus the user's groups of related tokens (up to 9, named
// up to 15 characters), each a table of live market figures. "Add asset" searches the market list;
// the list menu renames, moves, clears or deletes a group. News opens a panel beside the table for
// one token of the list (WatchNews). Lists live in lib/tokenWatchlist (browser + the wallet's account).

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import { DialogCloseButton, GlassPaper, MODAL } from "@/components/common/GlassDialog";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import TrendChart from "@/components/common/TrendChart";
import { assetHref, compactNum, compactUsd, pctColor, pctText, priceText, useMarketAssets, type MarketAsset } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { useShared, useSharedMany } from "@/lib/useShared";
import { GROUP_MAX, GROUP_NAME_MAX, STARRED, tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import AddAssetDialog from "./AddAssetDialog";
import NewGroupDialog from "./NewGroupDialog";
import WatchNews from "./WatchNews";

type Period = "24h" | "7d";

/** /prices/chart key: native, CODE:ISSUER; none for Soroban-only tokens. */
const priceKey = (a: MarketAsset) => (a.code === "XLM" && !a.issuer ? "native" : a.issuer ? `${a.code}:${a.issuer}` : null);

/**
 * Rolling 24h / 7d change from Seidar's own price history. The market list's "24h" is today vs the
 * previous daily close (Stellar Expert's daily series), which can be far from the last 24 hours.
 */
type Chart = { ok?: boolean; points?: { t: number; px: number }[] };

/**
 * Hourly price path of each listed token over the period (Seidar's price history, same cache keys
 * as the token page). Falls back to the market list's daily points where there's no history.
 */
function usePaths(tokens: MarketAsset[], period: Period) {
  const range = period === "24h" ? "1d" : "7d";
  const keys = [...new Set(tokens.map(priceKey).filter((k): k is string => !!k))].map((k) => `chart:${range}:${k}`);
  const { values } = useSharedMany<Chart | null>(
    keys,
    (key) => () => apiJson<Chart>(`/api/prices/chart?asset=${encodeURIComponent(key.split(":").slice(2).join(":"))}&range=${range}`),
    300_000,
  );
  return (a: MarketAsset): number[] => {
    const k = priceKey(a);
    const pts = k ? values[`chart:${range}:${k}`]?.points : undefined;
    if (pts && pts.length > 1) return pts.map((p) => p.px);
    return period === "7d" ? a.spark : [];
  };
}

function useRollingStats(tokens: MarketAsset[], period: Period) {
  const keys = [...new Set(tokens.map(priceKey).filter((k): k is string => !!k))].sort().slice(0, 40);
  const range = period === "24h" ? "1d" : "7d";
  const sig = keys.join(",");
  const { value } = useShared<{ ok?: boolean; changes?: Record<string, number | null>; volumes?: Record<string, number | null> } | null>(
    keys.length ? `wlstats:${range}:${sig}` : null,
    () => apiJson(`/api/prices/changes?assets=${encodeURIComponent(sig)}&range=${range}`),
    120_000,
  );
  return {
    change: (a: MarketAsset): number | null => {
      const k = priceKey(a);
      const v = k ? value?.changes?.[k] : undefined;
      return typeof v === "number" && Number.isFinite(v) ? v : period === "24h" ? a.change24h : a.change7d;
    },
    volume: (a: MarketAsset): number | null => {
      if (period === "7d") return a.volume7d;
      const k = priceKey(a);
      const v = k ? value?.volumes?.[k] : undefined;
      if (typeof v === "number" && Number.isFinite(v)) return v;
      return a.volume24h ?? null;
    },
  };
}
const LIST_KEY = "seidar:watchlist:list";
const NEWS_KEY = "seidar:watchlist:news";

const pill = (on: boolean) =>
  ({
    flexShrink: 0,
    gap: "0.375rem",
    px: "1rem",
    height: "2.5rem",
    borderRadius: "999rem",
    fontSize: "0.9375rem",
    fontWeight: 600,
    whiteSpace: "nowrap",
    color: on ? "common.black" : "grey.200",
    backgroundColor: on ? "overlay.white08" : "transparent",
    transition: "color 160ms ease, background-color 160ms ease",
    "&:hover": { color: "common.black" },
  }) as const;

const roundBtn = {
  width: "2.5rem",
  height: "2.5rem",
  border: (t: import("@mui/material/styles").Theme) => `0.0625rem solid ${t.palette.overlay.white16}`,
  color: "common.black",
} as const;

const menuPaper = {
  elevation: 0,
  sx: (t: import("@mui/material/styles").Theme) => ({
    mt: "0.375rem",
    p: "0.375rem",
    minWidth: "12rem",
    borderRadius: "1rem",
    backgroundColor: t.palette.surfaceBg.section,
    backgroundImage: "none",
    border: `0.0625rem solid ${t.palette.overlay.white16}`,
    boxShadow: "0 1rem 2.5rem rgba(0,0,0,0.45)",
    "& .MuiMenuItem-root": { borderRadius: "0.625rem", fontSize: "0.875rem", py: "0.5rem" },
  }),
};

/** Columns: token · price / change · market cap · volume 7d · holders · 7-day trend · remove. */
const COLS = "minmax(9.5rem, 1.4fr) minmax(6rem, 1fr) minmax(5rem, 0.8fr) minmax(5rem, 0.8fr) minmax(4.5rem, 0.7fr) minmax(8.5rem, 1fr)";

const Head = ({ children, right }: { children: React.ReactNode; right?: boolean }) => (
  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontWeight: 500, textAlign: right ? "right" : "left", whiteSpace: "nowrap" }}>{children}</Typography>
);

/** A group name being typed (new group or rename): Enter saves, Escape or leaving cancels. */
function NameInput({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <InputBase
      autoFocus
      value={v}
      placeholder="Group name"
      onChange={(e) => setV(e.target.value.slice(0, GROUP_NAME_MAX))}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(v.trim() || null);
        if (e.key === "Escape") finish(null);
      }}
      onBlur={() => finish(v.trim() || null)}
      inputProps={{ maxLength: GROUP_NAME_MAX, "aria-label": "Group name" }}
      sx={{ flexShrink: 0, width: "10rem", px: "1rem", height: "2.5rem", borderRadius: "999rem", fontSize: "0.9375rem", fontWeight: 600, backgroundColor: "overlay.white08", border: (t) => `0.0625rem solid ${t.palette.primary.main}` }}
    />
  );
}

function Confirm({ open, title, text, action, onClose, onConfirm }: { open: boolean; title: string; text: string; action: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <GlassPaper open={open} onClose={onClose} sx={{ "& .MuiDialog-paper": { maxWidth: "24rem", gap: "1rem" } }}>
      <Box sx={{ display: "flex", alignItems: "center" }}>
        <Typography sx={{ flex: 1, fontSize: "1.125rem", fontWeight: 700 }}>{title}</Typography>
        <DialogCloseButton onClick={onClose} aria-label="Close">
          <CloseRoundedIcon />
        </DialogCloseButton>
      </Box>
      <Typography sx={{ fontSize: "0.9375rem", color: MODAL.muted }}>{text}</Typography>
      <Box sx={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
        <Button onClick={onClose} sx={{ borderRadius: "999rem", px: "1.25rem", color: "common.black", textTransform: "none" }}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            onConfirm();
            onClose();
          }}
          sx={{ borderRadius: "999rem", px: "1.25rem", textTransform: "none", color: MODAL.danger, backgroundColor: MODAL.dangerBg, "&:hover": { backgroundColor: MODAL.dangerBg } }}
        >
          {action}
        </Button>
      </Box>
    </GlassPaper>
  );
}

export default function Watchlist({ height }: { /** Fixed section height; the table and news scroll inside. */ height?: string }) {
  const router = useRouter();
  const watch = useTokenWatchlist();
  const { assets, loading } = useMarketAssets();
  const [list, setListState] = useState<string>(STARRED);
  const [period, setPeriod] = useState<Period>("24h");
  const [newsOn, setNewsOn] = useState(false);
  const [newsId, setNewsId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [periodEl, setPeriodEl] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState<"clear" | "delete" | null>(null);

  // Remember the open list and the news panel for this visit.
  useEffect(() => {
    try {
      const l = sessionStorage.getItem(LIST_KEY);
      if (l) setListState(l);
      setNewsOn(sessionStorage.getItem(NEWS_KEY) === "1");
    } catch {
      /* defaults */
    }
  }, []);
  const setList = (l: string) => {
    setListState(l);
    try {
      sessionStorage.setItem(LIST_KEY, l);
    } catch {
      /* this visit only */
    }
  };
  const toggleNews = () => {
    setNewsOn((v) => {
      try {
        sessionStorage.setItem(NEWS_KEY, v ? "0" : "1");
      } catch {
        /* this visit only */
      }
      return !v;
    });
  };

  // A deleted (or unknown) group falls back to Starred.
  const group = list === STARRED ? null : watch.groups.find((g) => g.id === list);
  useEffect(() => {
    if (list !== STARRED && !group) setListState(STARRED);
  }, [list, group]);
  const listName = group?.name ?? "Starred";

  const ids = watch.listOf(group ? group.id : STARRED);
  const byId = useMemo(() => new Map(assets.map((a) => [tokenWatchId(a), a])), [assets]);
  const rows = useMemo(() => ids.map((id) => ({ id, a: byId.get(id) ?? null })), [ids, byId]);
  const known = useMemo(() => rows.map((r) => r.a).filter((a): a is MarketAsset => !!a), [rows]);
  const newsToken = known.find((a) => tokenWatchId(a) === newsId) ?? known[0] ?? null;

  const { change, volume: volumeOf } = useRollingStats(known, period);
  const pathOf = usePaths(known, period);
  const listKey = group ? group.id : STARRED;

  const addAssetBtn = (
    <ButtonBase
      onClick={() => setAdding(true)}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "0.375rem",
        height: "2.25rem",
        px: "1rem",
        borderRadius: "0.625rem",
        fontSize: "0.875rem",
        fontWeight: 600,
        color: "common.black",
        backgroundColor: "overlay.white04",
        border: (t) => `0.0625rem solid ${t.palette.overlay.white16}`,
        transition: "background-color 160ms ease, border-color 160ms ease",
        "&:hover": { backgroundColor: "overlay.white08", borderColor: "overlay.white20" },
      }}
    >
      <AddRoundedIcon sx={{ fontSize: "1.125rem" }} />
      Add asset
    </ButtonBase>
  );

  const table = (
    <>
      {/* Mobile stacked cards — zero horizontal scrolling */}
      <Box
        data-lenis-prevent={height ? true : undefined}
        sx={{
          display: { xs: "flex", md: "none" },
          flexDirection: "column",
          width: "100%",
          minWidth: 0,
          ...(height
            ? {
                flex: "1 1 0%",
                minHeight: 0,
                height: "100%",
                overflowY: "auto",
                overscrollBehaviorY: "contain",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              }
            : {}),
        }}
      >
        {loading && !assets.length && ids.length ? (
          <Box sx={{ display: "flex", flexDirection: "column", width: "100%" }}>
            {ids.slice(0, 5).map((id, idx, arr) => (
              <Box
                key={`mwsk-${id}`}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                  px: "12px",
                  py: "14px",
                  borderBottom: idx < arr.length - 1 ? "1px solid rgba(255, 255, 255, 0.07)" : "none",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                  <Shimmer on width="52%" height="2.25rem" />
                  <Shimmer on width="28%" height="2.25rem" />
                </Box>
                <Shimmer on width="100%" height="2rem" />
              </Box>
            ))}
          </Box>
        ) : !rows.length ? (
          <Box sx={{ minHeight: "16rem", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", py: "2.25rem", px: "1rem", textAlign: "center" }}>
            <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: "common.black" }}>{group ? `${group.name} is empty` : "No starred tokens yet"}</Typography>
            <Typography sx={{ mt: "0.25rem", mb: "1rem", fontSize: "0.875rem", color: "grey.200" }}>
              {group ? "Add the tokens you want to follow together." : "Star tokens anywhere in Seidar, or add them here."}
            </Typography>
            {addAssetBtn}
          </Box>
        ) : (
          <>
            {rows.map(({ id, a }, i) => {
              const active = newsOn && a && newsToken && tokenWatchId(newsToken) === id;
              const last = i === rows.length - 1;
              const chg = a ? change(a) : null;
              const vol = a ? volumeOf(a) : null;
              return (
                <Box
                  key={`m-${id}`}
                  role="link"
                  tabIndex={0}
                  onClick={() => {
                    if (!a) return;
                    if (newsOn) setNewsId(id);
                    else router.push(assetHref(a));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && a) router.push(assetHref(a));
                  }}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    px: "10px",
                    py: "14px",
                    minWidth: 0,
                    cursor: a ? "pointer" : "default",
                    borderBottom: last ? "none" : "1px solid rgba(255, 255, 255, 0.07)",
                    backgroundColor: active ? "overlay.white08" : "transparent",
                    "&:active": a ? { backgroundColor: "rgba(255, 255, 255, 0.035)" } : undefined,
                  }}
                >
                  {/* Top row: star + logo + code/name left, price + change right */}
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                      <IconButton
                        size="small"
                        aria-label={`Remove from ${listName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          watch.remove(listKey, id);
                        }}
                        sx={{ ml: "-4px", p: "4px", color: "#F5B83D", "&:hover": { color: "grey.200" } }}
                      >
                        <StarRoundedIcon sx={{ fontSize: "18px" }} />
                      </IconButton>
                      <TokenLogo code={a?.code ?? id.split(":")[0]} issuer={a?.issuer ?? null} contract={a?.contract ?? null} src={a?.icon} size="34px" />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography sx={{ fontSize: "15px", lineHeight: "20px", fontWeight: 700, color: "common.black" }} noWrap onClick={(e) => e.stopPropagation()}>
                          {a ? <TokenName code={a.code} issuer={a.issuer} contract={a.contract} /> : id.split(":")[0]}
                        </Typography>
                        <Typography sx={{ fontSize: "12px", lineHeight: "16px", color: "grey.200" }} noWrap>
                          {a ? (a.name !== a.code ? a.name : (a.domain ?? "")) : "Not in Seidar's market list"}
                        </Typography>
                      </Box>
                    </Box>
                    <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {a ? priceText(a.price) : "—"}
                      </Typography>
                      <Typography sx={{ fontSize: "12.5px", lineHeight: "16px", fontWeight: 500, color: pctColor(chg), fontVariantNumeric: "tabular-nums" }} noWrap>
                        {a ? pctText(chg) : ""}
                      </Typography>
                    </Box>
                  </Box>

                  {/* 4-column metric + trend strip */}
                  <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1.05fr) minmax(0, 0.9fr) minmax(0, 0.95fr) auto", gap: "6px", alignItems: "center" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "11px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "3px" }} noWrap>
                        Mkt Cap
                      </Typography>
                      <Typography sx={{ fontSize: "12.5px", lineHeight: "17px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {a?.marketCap != null ? compactUsd(a.marketCap) : "—"}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "11px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "3px" }} noWrap>
                        Vol {period}
                      </Typography>
                      <Typography sx={{ fontSize: "12.5px", lineHeight: "17px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {vol != null ? compactUsd(vol) : "—"}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "11px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "3px" }} noWrap>
                        Holders
                      </Typography>
                      <Typography sx={{ fontSize: "12.5px", lineHeight: "17px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {a?.holders != null ? compactNum(a.holders) : "—"}
                      </Typography>
                    </Box>
                    <Box sx={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
                      {a ? <TrendChart values={pathOf(a)} width={56} height={24} /> : null}
                    </Box>
                  </Box>
                </Box>
              );
            })}
            <Box sx={{ display: "flex", justifyContent: "center", py: "0.75rem" }}>{addAssetBtn}</Box>
          </>
        )}
      </Box>

      {/* Desktop multi-column table */}
      <Box
        data-lenis-prevent={height ? true : undefined}
        sx={{
          display: { xs: "none", md: "block" },
          minWidth: 0,
          overflow: "auto",
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          ...(height ? { flex: "1 1 0%", minHeight: 0, height: "100%", overscrollBehaviorY: "contain" } : {}),
        }}
      >
        <Box sx={{ minWidth: "44rem", ...(height ? { minHeight: "100%", display: "flex", flexDirection: "column" } : {}) }}>
        {/* Column titles stay in view while the rows scroll. */}
        <Box sx={{ position: "sticky", top: 0, zIndex: 1, backgroundColor: "surfaceBg.section", display: "grid", gridTemplateColumns: COLS, gap: "0.75rem", alignItems: "center", px: "1rem", py: "0.75rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
          <Head>Token</Head>
          <Head right>Price / {period}</Head>
          <Head right>Market cap</Head>
          <Head right>Volume {period}</Head>
          <Head right>Holders</Head>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontWeight: 500, textAlign: "center" }}>{period === "24h" ? "Last 24h" : "Last 7 days"}</Typography>
        </Box>
        {loading && !assets.length && ids.length ? (
          <Box sx={{ p: "0.75rem 1rem", display: "grid", gap: "0.75rem" }}>
            {ids.slice(0, 5).map((id) => (
              <Shimmer key={id} on width="100%" height="2.75rem" />
            ))}
          </Box>
        ) : !rows.length ? (
          <Box sx={{ flex: 1, minHeight: "22rem", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", py: "2.5rem", px: "1rem", textAlign: "center" }}>
            <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: "common.black" }}>{group ? `${group.name} is empty` : "No starred tokens yet"}</Typography>
            <Typography sx={{ mt: "0.25rem", mb: "1rem", fontSize: "0.875rem", color: "grey.200" }}>
              {group ? "Add the tokens you want to follow together." : "Star tokens anywhere in Seidar, or add them here."}
            </Typography>
            {addAssetBtn}
          </Box>
        ) : (
          <>
            {rows.map(({ id, a }, i) => {
              const active = newsOn && a && newsToken && tokenWatchId(newsToken) === id;
              return (
                <Box
                  key={id}
                  role="link"
                  tabIndex={0}
                  onClick={() => {
                    if (!a) return;
                    // With the news open, a row picks the token for the panel; otherwise it opens the token page.
                    if (newsOn) setNewsId(id);
                    else router.push(assetHref(a));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && a) router.push(assetHref(a));
                  }}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: COLS,
                    gap: "0.75rem",
                    alignItems: "center",
                    px: "1rem",
                    py: "0.75rem",
                    ...(i === 0 && { mt: "0.75rem" }),
                    cursor: a ? "pointer" : "default",
                    borderRadius: "1rem",
                    backgroundColor: active ? "overlay.white08" : "transparent",
                    "&:hover": { backgroundColor: "overlay.white04" },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
                    {/* The star means "in this list": un-starring takes the token out of the list being viewed. */}
                    <Tooltip title={`Remove from ${listName}`} arrow>
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          watch.remove(listKey, id);
                        }}
                        sx={{ ml: "-0.375rem", color: "#F5B83D", "&:hover": { color: "grey.200" } }}
                      >
                        <StarRoundedIcon sx={{ fontSize: "1.125rem" }} />
                      </IconButton>
                    </Tooltip>
                    <TokenLogo code={a?.code ?? id.split(":")[0]} issuer={a?.issuer ?? null} contract={a?.contract ?? null} src={a?.icon} size="2.25rem" />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }} noWrap onClick={(e) => e.stopPropagation()}>
                        {a ? <TokenName code={a.code} issuer={a.issuer} contract={a.contract} /> : id.split(":")[0]}
                      </Typography>
                      <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }} noWrap>
                        {a ? (a.name !== a.code ? a.name : (a.domain ?? "")) : "Not in Seidar's market list"}
                      </Typography>
                    </Box>
                  </Box>
                  <Box sx={{ textAlign: "right" }}>
                    <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>{a ? priceText(a.price) : "—"}</Typography>
                    <Typography sx={{ fontSize: "0.8125rem", color: pctColor(a ? change(a) : null) }}>{a ? pctText(change(a)) : ""}</Typography>
                  </Box>
                  <Typography sx={{ textAlign: "right", fontSize: "0.9375rem", color: "common.black" }}>{a?.marketCap != null ? compactUsd(a.marketCap) : "—"}</Typography>
                  <Typography sx={{ textAlign: "right", fontSize: "0.9375rem", color: "common.black" }}>
                    {(() => {
                      const vol = a ? volumeOf(a) : null;
                      return vol != null ? compactUsd(vol) : "—";
                    })()}
                  </Typography>
                  <Typography sx={{ textAlign: "right", fontSize: "0.9375rem", color: "common.black" }}>{a?.holders != null ? compactNum(a.holders) : "—"}</Typography>
                  <Box sx={{ display: "flex", justifyContent: "center" }}>{a ? <TrendChart values={pathOf(a)} width={128} height={40} /> : null}</Box>
                </Box>
              );
            })}
            <Box sx={{ display: "flex", justifyContent: "center", py: "0.75rem" }}>{addAssetBtn}</Box>
          </>
        )}
      </Box>
      </Box>
    </>
  );

  const canAddGroup = watch.groups.length < GROUP_MAX;

  return (
    <Box
      sx={{
        mt: "1.25rem",
        containerType: "inline-size",
        ...(height
          ? {
              height: { xs: "min(70dvh, 42rem)", md: height },
              maxHeight: { xs: "min(70dvh, 42rem)", md: height },
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }
          : {}),
      }}
    >
      {/* Lists on the left; news, period, add and the list menu on the right. */}
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", mb: "1rem", flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flex: { xs: "1 0 100%", sm: "1 1 0%" }, minWidth: 0, overflowX: "auto", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
          <ButtonBase onClick={() => setList(STARRED)} aria-pressed={!group} sx={pill(!group)}>
            <StarRoundedIcon sx={{ fontSize: "1.0625rem", color: !group ? "#F5B83D" : "inherit" }} />
            Starred
          </ButtonBase>
          {watch.groups.map((g) =>
            naming === g.id ? (
              <NameInput
                key={g.id}
                initial={g.name}
                onDone={(name) => {
                  if (name) watch.renameGroup(g.id, name);
                  setNaming(null);
                }}
              />
            ) : (
              <ButtonBase key={g.id} onClick={() => setList(g.id)} onDoubleClick={() => setNaming(g.id)} aria-pressed={group?.id === g.id} sx={pill(group?.id === g.id)}>
                {g.name}
              </ButtonBase>
            ),
          )}
          <Tooltip arrow title={canAddGroup ? "A group of related tokens to watch together" : `Up to ${GROUP_MAX} groups`}>
            <span>
              <ButtonBase disabled={!canAddGroup} onClick={() => setCreatingGroup(true)} sx={{ ...pill(false), opacity: canAddGroup ? 1 : 0.5 }}>
                <AddRoundedIcon sx={{ fontSize: "1.125rem" }} />
                Group
              </ButtonBase>
            </span>
          </Tooltip>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", maxWidth: "100%" }}>
          <ButtonBase
            onClick={toggleNews}
            aria-pressed={newsOn}
            sx={{
              gap: "0.375rem",
              px: "1rem",
              height: "2.5rem",
              borderRadius: "999rem",
              fontSize: "0.9375rem",
              fontWeight: 600,
              color: newsOn ? "primary.main" : "common.black",
              backgroundColor: newsOn ? "rgba(100, 130, 255, 0.14)" : "overlay.white08",
              transition: "background-color 160ms ease, color 160ms ease",
              "&:hover": { backgroundColor: newsOn ? "rgba(100, 130, 255, 0.2)" : "overlay.white16" },
            }}
          >
            <AutoAwesomeRoundedIcon sx={{ fontSize: "1.0625rem" }} />
            News
          </ButtonBase>
          <ButtonBase onClick={(e) => setPeriodEl(e.currentTarget)} sx={{ ...pill(true), px: "0.875rem" }}>
            {period}
            <Box component="span" sx={{ fontSize: "0.75rem", color: "grey.200" }}>
              ▾
            </Box>
          </ButtonBase>
          <Menu anchorEl={periodEl} open={!!periodEl} onClose={() => setPeriodEl(null)} slotProps={{ paper: menuPaper }}>
            {(["24h", "7d"] as Period[]).map((p) => (
              <MenuItem
                key={p}
                selected={p === period}
                onClick={() => {
                  setPeriod(p);
                  setPeriodEl(null);
                }}
              >
                {p === "24h" ? "24 hours" : "7 days"}
              </MenuItem>
            ))}
          </Menu>
          <Box sx={{ width: "0.0625rem", height: "1.5rem", backgroundColor: "overlay.white16", mx: "0.25rem" }} />
          <Tooltip title={`Add asset to ${listName}`} arrow>
            <IconButton onClick={() => setAdding(true)} sx={roundBtn}>
              <AddRoundedIcon sx={{ fontSize: "1.25rem" }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="List actions" arrow>
            <IconButton onClick={(e) => setMenu(e.currentTarget)} sx={roundBtn}>
              <MoreHorizRoundedIcon sx={{ fontSize: "1.25rem" }} />
            </IconButton>
          </Tooltip>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }} slotProps={{ paper: menuPaper }}>
            {group && [
              <MenuItem
                key="rename"
                onClick={() => {
                  setNaming(group.id);
                  setMenu(null);
                }}
              >
                Rename group
              </MenuItem>,
              <MenuItem
                key="left"
                disabled={watch.groups[0]?.id === group.id}
                onClick={() => {
                  watch.moveGroup(group.id, -1);
                  setMenu(null);
                }}
              >
                Move left
              </MenuItem>,
              <MenuItem
                key="right"
                disabled={watch.groups[watch.groups.length - 1]?.id === group.id}
                onClick={() => {
                  watch.moveGroup(group.id, 1);
                  setMenu(null);
                }}
              >
                Move right
              </MenuItem>,
            ]}
            <MenuItem
              disabled={!ids.length}
              onClick={() => {
                setConfirm("clear");
                setMenu(null);
              }}
            >
              Clear {listName}
            </MenuItem>
            {group && (
              <MenuItem
                sx={{ color: MODAL.danger }}
                onClick={() => {
                  setConfirm("delete");
                  setMenu(null);
                }}
              >
                Delete group
              </MenuItem>
            )}
          </Menu>
        </Box>
      </Box>

      {/* Table and news: side by side when there's room; otherwise the news takes the table's place. */}
      <Box
        sx={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "1fr",
          "@container (min-width: 56rem)": newsOn ? { gridTemplateColumns: "minmax(0, 1fr) 21rem" } : {},
          ...(height ? { flex: "1 1 0%", minHeight: 0, overflow: "hidden", gridTemplateRows: "minmax(0, 1fr)" } : {}),
        }}
      >
        <Box
          sx={{
            display: newsOn ? "none" : "flex",
            flexDirection: "column",
            "@container (min-width: 56rem)": { display: "flex" },
            borderRadius: "24px",
            p: "0.5rem",
            backgroundColor: "surfaceBg.section",
            border: (t) => `1px solid ${t.palette.border.main1000}`,
            minWidth: 0,
            ...(height ? { height: "100%", minHeight: 0, overflow: "hidden" } : {}),
          }}
        >
          {table}
        </Box>
        {newsOn && (
          <Box
            sx={{
              height: height ? "100%" : "36rem",
              borderRadius: "24px",
              overflow: "hidden",
              backgroundColor: "surfaceBg.section",
              border: (t) => `1px solid ${t.palette.border.main1000}`,
              "@keyframes wlNewsIn": { from: { opacity: 0, transform: "translateX(0.75rem)" }, to: { opacity: 1, transform: "none" } },
              animation: "wlNewsIn 260ms ease-out",
            }}
          >
            <WatchNews tokens={known} selected={newsToken} onSelect={(a) => setNewsId(tokenWatchId(a))} onClose={toggleNews} />
          </Box>
        )}
      </Box>

      <AddAssetDialog open={adding} onClose={() => setAdding(false)} listName={listName} inList={(id) => ids.includes(id)} onToggle={(id) => (ids.includes(id) ? watch.remove(listKey, id) : watch.add(listKey, id))} />
      <NewGroupDialog
        open={creatingGroup}
        onClose={() => setCreatingGroup(false)}
        assets={assets}
        existingNames={watch.groups.map((g) => g.name)}
        onCreate={(name, tokenIds) => {
          const id = watch.createGroup(name, tokenIds);
          if (id) setList(id);
        }}
      />
      <Confirm
        open={confirm === "clear"}
        title={`Clear ${listName}?`}
        text={`Every token in ${listName} is removed. Your other lists stay as they are.`}
        action="Clear"
        onClose={() => setConfirm(null)}
        onConfirm={() => watch.clear(listKey)}
      />
      <Confirm
        open={confirm === "delete"}
        title={`Delete ${listName}?`}
        text="The group and its list of tokens are deleted. Tokens you starred stay in Starred."
        action="Delete"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (group) watch.deleteGroup(group.id);
          setList(STARRED);
        }}
      />
    </Box>
  );
}
