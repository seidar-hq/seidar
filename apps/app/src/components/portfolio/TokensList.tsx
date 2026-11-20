"use client";

// Assets tab of the Portfolio's action card: live prices, filtered by asset category (plus
// Currencies). Hovering a row opens a detail card beside the list; its star adds the token to the
// Watchlist (the profile's Watchlist section shows Starred and the user's groups).

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Fade from "@mui/material/Fade";
import IconButton from "@mui/material/IconButton";
import Popper from "@mui/material/Popper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import { FIAT } from "@/components/explore/AssetPanels";
import { CATEGORIES, assetHref, compactNum, compactUsd, pctColor, pctText, priceText, useMarketAssets, type Category, type MarketAsset } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { shortAddress } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import { STELLAR_LOGO } from "@/lib/wallets";
import { tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";

// The asset categories, with Currencies (local-currency stablecoins) after Stablecoins.
type Filter = Category | "all" | "currencies";
const FILTERS: { id: Filter; label: string; hint: string }[] = [
  ...CATEGORIES.flatMap((c) =>
    c.id === "stable" ? [c, { id: "currencies" as const, label: "Currencies", hint: "Stablecoins for currencies other than the dollar: euro, naira, peso, rand…" }] : [c],
  ),
];

/** No visible scrollbars: the lists still scroll by wheel, touch and drag. */
const noBar = { scrollbarWidth: "none", msOverflowStyle: "none", "&::-webkit-scrollbar": { display: "none" } } as const;

const Change = ({ v, size = "0.8125rem" }: { v: number | null; size?: string }) => (
  <Typography component="span" sx={{ display: "block", fontSize: size, color: pctColor(v), whiteSpace: "nowrap" }}>
    {v != null ? (v >= 0 ? "▲ " : "▼ ") : ""}
    {pctText(v).replace(/^[+-]/, "")}
  </Typography>
);

const Star = ({ on, onClick, size = "1.25rem" }: { on: boolean; onClick: () => void; size?: string }) => (
  <Tooltip title={on ? "Remove from watchlist" : "Add to watchlist"} arrow>
    <IconButton
      size="small"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      sx={{ color: on ? "#F5B83D" : "grey.200", "&:hover": { color: on ? "#F5B83D" : "common.black" } }}
    >
      {on ? <StarRoundedIcon sx={{ fontSize: size }} /> : <StarBorderRoundedIcon sx={{ fontSize: size }} />}
    </IconButton>
  </Tooltip>
);

/** A label, a dotted leader and a value: one line of the hover card. */
const CardRow = ({ k, size, children }: { k: string; size: string; children: React.ReactNode }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
    <Typography sx={{ fontSize: size, color: "grey.200", whiteSpace: "nowrap" }}>{k}</Typography>
    <Box sx={{ flex: 1, borderBottom: (t) => `0.0625rem dotted ${t.palette.overlay.white16}` }} />
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", fontSize: size, color: "common.black", fontWeight: 600, whiteSpace: "nowrap" }}>{children}</Box>
  </Box>
);

/**
 * Every card is the size of XLM's (which has two detail rows). Cards with a third row (Issuer /
 * Contract) set their text and spacing a little smaller so they fit the same height.
 */
const CARD_HEIGHT = "13.41rem";
const SIZES = {
  roomy: { logo: "2.75rem", head: "0.75rem", title: "1.0625rem", sub: "0.9375rem", rowsTop: "0.875rem", gap: "0.625rem", row: "0.9375rem" },
  compact: { logo: "2.25rem", head: "0.5rem", title: "1rem", sub: "0.875rem", rowsTop: "0.5rem", gap: "0.375rem", row: "0.875rem" },
} as const;

/** The card beside a hovered row: logo and star; code and price; market cap and 24h; volume, holders, issuer. */
function DetailCard({ a, watched, onStar }: { a: MarketAsset; watched: boolean; onStar: () => void }) {
  const [copied, setCopied] = useState(false);
  // Rolling 24h from Seidar's price history (the list's figure is today vs the previous daily close).
  const key = a.code === "XLM" && !a.issuer ? "native" : a.issuer ? `${a.code}:${a.issuer}` : null;
  const { value: rolling } = useShared<{ ok?: boolean; changes?: Record<string, number | null> } | null>(
    key ? `changes:1d:${key}` : null,
    () => apiJson(`/api/prices/changes?assets=${encodeURIComponent(key ?? "")}&range=1d`),
    120_000,
  );
  const r = key ? rolling?.changes?.[key] : undefined;
  const change24h = typeof r === "number" && Number.isFinite(r) ? r : a.change24h;
  const id = a.contract ?? a.issuer;
  const z = id ? SIZES.compact : SIZES.roomy;
  return (
    <Box
      sx={(t) => ({
        width: "19.5rem",
        height: CARD_HEIGHT,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        p: "1.125rem 1.25rem",
        borderRadius: "1.25rem",
        backgroundColor: t.palette.surfaceBg.section,
        border: `0.0625rem solid ${t.palette.overlay.white08}`,
        boxShadow: "0 1rem 2.5rem rgba(0,0,0,0.4)",
      })}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
        <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size={z.logo} />
        <Box sx={{ mt: "-0.25rem", mr: "-0.375rem" }}>
          <Star on={watched} onClick={onStar} size="1.5rem" />
        </Box>
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: z.head, gap: "1rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: z.title, fontWeight: 700, color: "common.black", whiteSpace: "nowrap" }}>
            <TokenName code={a.code} issuer={a.issuer} contract={a.contract} />
          </Typography>
          {/* The network it's on, as the chain mark beside the symbol. */}
          <Tooltip title="Stellar" arrow>
            <Box sx={{ width: "1.25rem", height: "1.25rem", borderRadius: "0.3125rem", display: "grid", placeItems: "center", backgroundColor: "overlay.white16", flexShrink: 0 }}>
              <Box component="img" src={STELLAR_LOGO} alt="" sx={{ width: "0.875rem", height: "0.875rem", borderRadius: "50%" }} />
            </Box>
          </Tooltip>
        </Box>
        <Typography sx={{ fontSize: z.title, fontWeight: 700, color: "common.black", whiteSpace: "nowrap" }}>{priceText(a.price)}</Typography>
      </Box>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: "0.25rem", gap: "1rem" }}>
        <Typography sx={{ fontSize: z.sub, color: "grey.200", whiteSpace: "nowrap" }}>{a.marketCap != null ? `${compactUsd(a.marketCap)} MC` : "—"}</Typography>
        <Change v={change24h} size={z.sub} />
      </Box>
      <Box sx={{ mt: z.rowsTop, display: "grid", gap: z.gap }}>
        <CardRow k="Volume 7d" size={z.row}>{a.volume7d != null ? compactUsd(a.volume7d) : "—"}</CardRow>
        <CardRow k="Holders" size={z.row}>{a.holders != null ? compactNum(a.holders) : "—"}</CardRow>
        {id && (
          <CardRow k={a.contract ? "Contract" : "Issuer"} size={z.row}>
            {shortAddress(id, 6, 6)}
            <Tooltip title={copied ? "Copied" : "Copy"} arrow>
              <IconButton
                size="small"
                onClick={() => {
                  void navigator.clipboard?.writeText(id);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                sx={{ color: "grey.200", p: "0.125rem", "&:hover": { color: "common.black" } }}
              >
                <ContentCopyOutlinedIcon sx={{ fontSize: "1rem" }} />
              </IconButton>
            </Tooltip>
          </CardRow>
        )}
      </Box>
    </Box>
  );
}

// The card waits for a deliberate pause on a row (not a pass-over), then eases in.
const OPEN_MS = 450;
const CLOSE_MS = 200;

export default function TokensList({ height = "34.25rem" }: { height?: string }) {
  const { assets, loading } = useMarketAssets();
  const watch = useTokenWatchlist();
  const [cat, setCat] = useState<Filter>("all");
  const list = useMemo(
    () =>
      assets
        .filter((a) => a.price != null)
        .filter((a) => (cat === "all" ? true : cat === "currencies" ? !!FIAT[a.code] : a.cats.includes(cat)))
        .sort((a, b) => (b.volume7d ?? 0) - (a.volume7d ?? 0) || (b.marketCap ?? 0) - (a.marketCap ?? 0))
        .slice(0, 80),
    [assets, cat],
  );

  // Hover card: opens after a short pause on a row, stays while the pointer is on the row or the
  // card, and fades / slides away when it leaves both.
  const [hover, setHover] = useState<{ a: MarketAsset; el: HTMLElement } | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const enterRow = (a: MarketAsset, el: HTMLElement) => {
    clear();
    if (open) {
      setHover({ a, el });
      return;
    }
    timer.current = setTimeout(() => {
      setHover({ a, el });
      setOpen(true);
    }, OPEN_MS);
  };
  const leave = () => {
    clear();
    timer.current = setTimeout(() => setOpen(false), CLOSE_MS);
  };
  useEffect(() => () => clear(), []);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height }}>
      <Box sx={{ display: "flex", gap: "0.5rem", overflowX: "auto", px: "1rem", pt: "1rem", pb: "0.75rem", flexShrink: 0, ...noBar }}>
        {FILTERS.map((c) => (
          <Tooltip key={c.id} title={c.hint} placement="top" arrow>
            <ButtonBase
              onClick={() => setCat(c.id)}
              aria-pressed={cat === c.id}
              sx={{
                flexShrink: 0,
                gap: "0.25rem",
                px: "0.875rem",
                height: "2rem",
                borderRadius: "0.625rem",
                fontSize: "0.8125rem",
                fontWeight: 500,
                whiteSpace: "nowrap",
                color: cat === c.id ? "common.black" : "grey.200",
                backgroundColor: cat === c.id ? "overlay.white16" : "overlay.white08",
                "&:hover": { color: "common.black" },
              }}
            >
              {c.label}
            </ButtonBase>
          </Tooltip>
        ))}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: "0.5rem", ...noBar }} onScroll={() => setOpen(false)}>
        {loading && !list.length ? (
          <Box sx={{ p: "0.25rem 0.5rem", display: "grid", gap: "0.75rem" }}>
            {Array.from({ length: 8 }, (_, i) => (
              <Shimmer key={i} on width="100%" height="2.75rem" />
            ))}
          </Box>
        ) : !list.length ? (
          <Typography sx={{ p: "2rem 1rem", textAlign: "center", color: "grey.200", fontSize: "0.875rem" }}>
            No tokens in this category
          </Typography>
        ) : (
          list.map((a) => (
            <ButtonBase
              key={a.id}
              component={Link}
              href={assetHref(a)}
              onMouseEnter={(e: React.MouseEvent<HTMLElement>) => enterRow(a, e.currentTarget)}
              onMouseLeave={leave}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "0.75rem",
                width: "100%",
                justifyContent: "flex-start",
                textAlign: "left",
                px: "0.5rem",
                py: "0.625rem",
                borderRadius: "0.875rem",
                // Instant, not faded: a fade-out on the row just left overlapped the next row's highlight.
                backgroundColor: open && hover?.a.id === a.id ? "overlay.white08" : "transparent",
                "&:hover": { backgroundColor: "overlay.white08" },
              }}
            >
              <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="2.5rem" />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: "1rem", color: "common.black", fontWeight: 600 }} noWrap>
                  {a.code}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }} noWrap>
                  {priceText(a.price)}
                </Typography>
              </Box>
              <Box sx={{ textAlign: "right" }}>
                <Typography sx={{ fontSize: "1rem", color: "common.black", fontWeight: 600, whiteSpace: "nowrap" }}>{a.marketCap != null ? compactUsd(a.marketCap) : "—"}</Typography>
                <Change v={a.change24h} />
              </Box>
            </ButtonBase>
          ))
        )}
      </Box>

      <Popper
        open={open && !!hover}
        anchorEl={hover?.el}
        placement="right-start"
        transition
        sx={{ zIndex: 1300 }}
        modifiers={[
          { name: "offset", options: { offset: [-8, 16] } },
          { name: "preventOverflow", options: { padding: 12 } },
        ]}
      >
        {({ TransitionProps }) => (
          <Fade {...TransitionProps} timeout={{ enter: 320, exit: 220 }}>
            <Box
              onMouseEnter={clear}
              onMouseLeave={leave}
              sx={{
                "@keyframes seidarCardIn": { from: { transform: "translateX(-0.5rem)" }, to: { transform: "translateX(0)" } },
                animation: "seidarCardIn 340ms cubic-bezier(0.2, 0.8, 0.2, 1)",
              }}
            >
              {hover && <DetailCard a={hover.a} watched={watch.has(tokenWatchId(hover.a))} onStar={() => watch.toggle(tokenWatchId(hover.a))} />}
            </Box>
          </Fade>
        )}
      </Popper>
    </Box>
  );
}
