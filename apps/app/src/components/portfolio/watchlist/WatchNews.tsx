"use client";

// News panel beside the watchlist: one token at a time (picked from the list), from the API's
// /news/token (CoinDesk, Cointelegraph, Decrypt, The Block, Google News, stellar.org, Lumen Loop),
// topped by an AI "Recent happenings" note when the API has one, listing the sources it used.
// Each story shows how the token's price has moved since it was published (Seidar's price history).

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pctColor, type MarketAsset } from "@/components/market/marketData";
import { apiJson } from "@/lib/api";
import { useShared } from "@/lib/useShared";

type Item = { title: string; link: string; source: string; at: string; excerpt: string };
type Summary = { text: string; sources: { title: string; link: string; source: string }[]; at: string };
type NewsResponse = { ok?: boolean; items?: Item[]; summary?: Summary | null; sources?: string[] };
type Chart = { ok?: boolean; points?: { t: number; px: number }[] };

export const ago = (iso: string) => {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};

/** /prices/chart key: native, CODE:ISSUER; none for Soroban-only tokens. */
const chartKeyOf = (a: MarketAsset) => (a.code === "XLM" && !a.issuer ? "native" : a.issuer ? `${a.code}:${a.issuer}` : null);

function useNews(a: MarketAsset | null) {
  const qs = a
    ? new URLSearchParams({ code: a.code, ...(a.issuer ? { issuer: a.issuer } : {}), ...(a.contract ? { contract: a.contract } : {}), ...(a.name && a.name !== a.code ? { name: a.name } : {}) }).toString()
    : "";
  const { value, loading, error } = useShared<NewsResponse | null>(a ? `news:token:${qs}` : null, () => apiJson<NewsResponse>(`/api/news/token?${qs}`, undefined, 30_000), 10 * 60_000);
  return { data: value?.ok ? value : null, loading: loading && !value, failed: !loading && (error || (value != null && !value.ok)) };
}

/** Price move from each story's time to now, from the 30-day hourly history. */
function useMoveSince(a: MarketAsset | null) {
  const key = a ? chartKeyOf(a) : null;
  const { value } = useShared<Chart | null>(key ? `chart:30d:${key}` : null, () => apiJson<Chart>(`/api/prices/chart?asset=${encodeURIComponent(key ?? "")}&range=30d`), 300_000);
  const pts = value?.ok ? (value.points ?? []) : [];
  return (iso: string): number | null => {
    const t = Date.parse(iso);
    if (!pts.length || !Number.isFinite(t) || t < pts[0].t) return null;
    let at = pts[0];
    for (const p of pts) {
      if (p.t > t) break;
      at = p;
    }
    const now = pts[pts.length - 1].px;
    return at.px > 0 ? ((now - at.px) / at.px) * 100 : null;
  };
}

function SummaryCard({ s }: { s: Summary }) {
  const [open, setOpen] = useState(false);
  return (
    <Box sx={{ p: "1rem", borderRadius: "1rem", backgroundColor: "overlay.white04", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
        <AutoAwesomeRoundedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
        <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "primary.main" }}>Recent happenings</Typography>
        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>· {ago(s.at)}</Typography>
      </Box>
      <Typography sx={{ mt: "0.5rem", fontSize: "0.9375rem", lineHeight: 1.55, color: "common.black" }}>{s.text}</Typography>
      {s.sources.length > 0 && (
        <>
          <ButtonBase onClick={() => setOpen((v) => !v)} sx={{ mt: "0.625rem", gap: "0.25rem", fontSize: "0.8125rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
            {s.sources.length} source{s.sources.length === 1 ? "" : "s"} used
            <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", transition: "transform 160ms ease", transform: open ? "rotate(180deg)" : "none" }} />
          </ButtonBase>
          <Collapse in={open}>
            <Box component="ol" sx={{ m: 0, mt: "0.375rem", pl: "1.25rem", display: "grid", gap: "0.25rem" }}>
              {s.sources.map((x) => (
                <Typography component="li" key={x.link} sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                  <Box component="a" href={x.link} target="_blank" rel="noreferrer" sx={{ color: "common.black", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
                    {x.title}
                  </Box>{" "}
                  · {x.source}
                </Typography>
              ))}
            </Box>
          </Collapse>
        </>
      )}
      <Typography sx={{ mt: "0.5rem", fontSize: "0.6875rem", color: "grey.200" }}>AI summary of the stories below. Check the sources before acting on it.</Typography>
    </Box>
  );
}

export default function WatchNews({ tokens, selected, onSelect, onClose }: { tokens: MarketAsset[]; selected: MarketAsset | null; onSelect: (a: MarketAsset) => void; onClose: () => void }) {
  const { data, loading, failed } = useNews(selected);
  const since = useMoveSince(selected);
  const [pick, setPick] = useState<HTMLElement | null>(null);
  const items = useMemo(() => data?.items ?? [], [data]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", px: "1rem", py: "0.75rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <Typography sx={{ flex: 1, fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>News</Typography>
        {selected && (
          <ButtonBase
            onClick={(e) => setPick(e.currentTarget)}
            disabled={tokens.length < 2}
            sx={{ gap: "0.375rem", pl: "0.375rem", pr: "0.625rem", height: "2.25rem", borderRadius: "999rem", backgroundColor: "overlay.white08", "&:hover": { backgroundColor: "overlay.white16" } }}
          >
            <TokenLogo code={selected.code} issuer={selected.issuer} contract={selected.contract} src={selected.icon} size="1.5rem" />
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>{selected.code}</Typography>
            {tokens.length > 1 && <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />}
          </ButtonBase>
        )}
        <Tooltip title="Close news" arrow>
          <IconButton onClick={onClose} size="small" sx={{ color: "grey.200" }}>
            <CloseRoundedIcon sx={{ fontSize: "1.25rem" }} />
          </IconButton>
        </Tooltip>
      </Box>
      <Menu
        anchorEl={pick}
        open={!!pick}
        onClose={() => setPick(null)}
        slotProps={{ paper: { sx: (t) => ({ mt: "0.375rem", maxHeight: "20rem", borderRadius: "1rem", backgroundColor: t.palette.surfaceBg.section, backgroundImage: "none", border: `0.0625rem solid ${t.palette.overlay.white16}` }) } }}
      >
        {tokens.map((a) => (
          <ButtonBase
            key={a.id}
            onClick={() => {
              onSelect(a);
              setPick(null);
            }}
            sx={{ display: "flex", gap: "0.5rem", width: "100%", minWidth: "11rem", justifyContent: "flex-start", px: "0.75rem", py: "0.5rem", "&:hover": { backgroundColor: "overlay.white08" } }}
          >
            <TokenLogo code={a.code} issuer={a.issuer} contract={a.contract} src={a.icon} size="1.5rem" />
            <Typography sx={{ fontSize: "0.875rem", fontWeight: a.id === selected?.id ? 700 : 500, color: "common.black" }}>{a.code}</Typography>
          </ButtonBase>
        ))}
      </Menu>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", p: "0.75rem", display: "grid", alignContent: "start", gap: "0.625rem", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
        {!selected ? (
          <Typography sx={{ p: "2rem 1rem", textAlign: "center", fontSize: "0.875rem", color: "grey.200" }}>Add tokens to view their news.</Typography>
        ) : loading ? (
          Array.from({ length: 4 }, (_, i) => <Shimmer key={i} on width="100%" height="5.5rem" />)
        ) : failed ? (
          <Typography sx={{ p: "2rem 1rem", textAlign: "center", fontSize: "0.875rem", color: "grey.200" }}>The news didn&apos;t load. It retries in a moment.</Typography>
        ) : (
          <>
            {data?.summary && <SummaryCard s={data.summary} />}
            {!items.length ? (
              <Typography sx={{ p: "2rem 1rem", textAlign: "center", fontSize: "0.875rem", color: "grey.200" }}>No news about {selected.code} in the last 30 days.</Typography>
            ) : (
              items.map((n) => {
                const move = n.at ? since(n.at) : null;
                return (
                  <Box
                    key={n.link}
                    component="a"
                    href={n.link}
                    target="_blank"
                    rel="noreferrer"
                    sx={{ display: "block", p: "0.875rem 1rem", borderRadius: "1rem", textDecoration: "none", backgroundColor: "overlay.white04", transition: "background-color 140ms ease", "&:hover": { backgroundColor: "overlay.white08" } }}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexWrap: "wrap" }}>
                      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>{n.source}</Typography>
                      {n.at && <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>· {ago(n.at)}</Typography>}
                      {move != null && (
                        <Tooltip arrow title={`${selected.code}'s price change since this was published`}>
                          <Typography sx={{ ml: "auto", fontSize: "0.75rem", fontWeight: 600, whiteSpace: "nowrap", color: pctColor(move) }}>
                            {selected.code} {move >= 0 ? "+" : ""}
                            {move.toFixed(Math.abs(move) < 10 ? 2 : 1)}% since
                          </Typography>
                        </Tooltip>
                      )}
                    </Box>
                    <Typography sx={{ mt: "0.25rem", fontSize: "0.9375rem", fontWeight: 600, lineHeight: 1.4, color: "common.black", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                      {n.title}
                    </Typography>
                    {n.excerpt && n.excerpt !== n.title && (
                      <Typography sx={{ mt: "0.25rem", fontSize: "0.8125rem", lineHeight: 1.45, color: "grey.200", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                        {n.excerpt}
                      </Typography>
                    )}
                  </Box>
                );
              })
            )}
            {data?.sources && (
              <Typography sx={{ px: "0.25rem", pt: "0.25rem", fontSize: "0.6875rem", color: "grey.200" }}>Sources: {data.sources.join(", ")}.</Typography>
            )}
          </>
        )}
      </Box>
    </Box>
  );
}
