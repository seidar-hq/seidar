"use client";

// Hover subcard + right-side Wallet Summary Drawer for the token page's Holders / Traders / Trades rows.
// Hovering a trader or holder opens the lightweight Popper subcard (with Follow); clicking a row
// opens the blurred-backdrop Drawer with price chart + B/S trade markers, live on-chain balance,
// PnL / volume stats, Follow button, and that wallet's recent trades on this token.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Drawer from "@mui/material/Drawer";
import Fade from "@mui/material/Fade";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Popper from "@mui/material/Popper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import StarBorderRoundedIcon from "@mui/icons-material/StarBorderRounded";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { compactNum, compactUsd, type MarketAsset } from "@/components/market/marketData";
import Avatar from "@/components/portfolio/Avatar";
import { apiJson } from "@/lib/api";
import { useFollow } from "@/lib/follows";
import { shortAddress } from "@/lib/format";
import { tokenWatchId, useTokenWatchlist } from "@/lib/tokenWatchlist";
import { useShared } from "@/lib/useShared";
import { tradeUsdPrice, type Trade, type TraderSummary } from "./useTrades";

const HORIZON = "https://horizon.stellar.org";
const UP = "#01BA64";
const DOWN = "#FF2D55";
const CHART_ACCENT = "#EC4899";
const LABEL_STORAGE_KEY = "seidar:wallet:labels:v1";

export type HolderLike = {
  rank: number;
  address: string;
  balance: number;
  pct: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
};

type ChartPoint = { t: number; px: number };
type ChartResp = { ok?: boolean; error?: string; points?: ChartPoint[] };
type ChartRange = "1d" | "7d" | "30d" | "1y";

const RANGE_BUTTONS: { id: ChartRange; label: string }[] = [
  { id: "1d", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "1y", label: "1y" },
];

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (v >= 1) return `$${v.toFixed(4).replace(/\.?0+$/, "")}`;
  if (v >= 0.0001) return `$${v.toFixed(5).replace(/(\.\d{4,})0+$/, "$1")}`;
  return `$${v.toPrecision(3)}`;
}

function fmtTradeUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1000) return compactUsd(v);
  if (Math.abs(v) >= 1) return `$${v.toFixed(2)}`;
  if (Math.abs(v) >= 0.01) return `$${v.toFixed(3).replace(/0+$/, "")}`;
  return `$${v.toFixed(4).replace(/0+$/, "")}`;
}

export function fmtAge(t: number): string {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function explorerAccount(address: string) {
  return `https://stellar.expert/explorer/public/account/${address}`;
}

function explorerOp(opId: string) {
  return `https://stellar.expert/explorer/public/op/${opId}`;
}

/** Persistent per-wallet custom nickname stored locally in the browser. */
function useLocalWalletLabel(address: string | null) {
  const [label, setLabel] = useState<string>("");
  useEffect(() => {
    if (!address) {
      setLabel("");
      return;
    }
    try {
      const raw = localStorage.getItem(LABEL_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      setLabel(typeof map[address] === "string" ? map[address] : "");
    } catch {
      setLabel("");
    }
  }, [address]);

  const save = (next: string) => {
    const clean = next.trim().slice(0, 32);
    setLabel(clean);
    if (!address) return;
    try {
      const raw = localStorage.getItem(LABEL_STORAGE_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      if (clean) map[address] = clean;
      else delete map[address];
      localStorage.setItem(LABEL_STORAGE_KEY, JSON.stringify(map));
    } catch {
      /* ignore storage errors */
    }
  };
  return [label, save] as const;
}

/** Fetch an arbitrary Stellar wallet's live balance for this token when the sidebar opens. */
function useAccountTokenBalance(address: string | null, code: string, issuer: string | null, contract: string | null) {
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!address || contract || !/^G[A-Z2-7]{55}$/.test(address)) {
      setBalance(null);
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    fetch(`${HORIZON}/accounts/${address}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { balances?: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] } | null) => {
        if (!live) return;
        const recs = j?.balances ?? [];
        const match = recs.find((b) =>
          !issuer && code === "XLM"
            ? b.asset_type === "native"
            : b.asset_code === code && (b.asset_issuer ?? null) === issuer,
        );
        const n = match ? Number(match.balance) : 0;
        setBalance(Number.isFinite(n) ? n : 0);
      })
      .catch(() => live && setBalance(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [address, code, issuer, contract]);

  return { balance, loading };
}

/** Shared Follow pill button styled with Seidar card colors (text only, no heart icon). */
function FollowButton({ address, compact }: { address: string; compact?: boolean }) {
  const follow = useFollow(address);
  return (
    <ButtonBase
      onClick={(e) => {
        e.stopPropagation();
        void follow.toggle();
      }}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        height: compact ? "1.75rem" : "2.125rem",
        px: compact ? "0.75rem" : "0.9375rem",
        borderRadius: "999rem",
        fontSize: compact ? "0.75rem" : "0.875rem",
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: follow.isFollowing ? UP : "common.black",
        backgroundColor: follow.isFollowing ? "rgba(1, 186, 100, 0.14)" : "surfaceBg.pill",
        border: (t) => `0.0625rem solid ${follow.isFollowing ? "rgba(1, 186, 100, 0.35)" : t.palette.overlay.white15}`,
        "&:hover": { backgroundColor: follow.isFollowing ? "rgba(1, 186, 100, 0.22)" : "overlay.white16" },
      }}
    >
      {follow.busy ? "…" : follow.isFollowing ? "Following" : "Follow"}
    </ButtonBase>
  );
}

/** Hover-triggered floating subcard matching Seidar's Portfolio Assets card animation and palette. */
export function WalletHoverCard({
  open,
  anchorEl,
  address,
  label,
  holder,
  trader,
  priceUsd,
  placement = "right-start",
  onCardEnter,
  onCardLeave,
  onFilterWallet,
  onOpenSummary,
}: {
  open: boolean;
  anchorEl: HTMLElement | null;
  address: string | null;
  label?: string | null;
  holder?: HolderLike | null;
  trader?: TraderSummary | null;
  priceUsd: number | null;
  placement?: "right-start" | "left-start";
  onCardEnter: () => void;
  onCardLeave: () => void;
  onFilterWallet?: (address: string) => void;
  onOpenSummary?: (address: string) => void;
}) {
  const holdUsd = holder && priceUsd != null ? holder.balance * priceUsd : null;
  const pnl = trader?.realisedPnl ?? null;
  const boughtUsd = trader?.boughtUsd ?? 0;

  return (
    <Popper
      open={open && !!(anchorEl && address)}
      anchorEl={anchorEl}
      placement={placement}
      transition
      modifiers={[
        { name: "offset", options: { offset: [-8, 14] } },
        { name: "preventOverflow", options: { padding: 12 } },
      ]}
      sx={{ zIndex: 1400 }}
    >
      {({ TransitionProps }) => (
        <Fade {...TransitionProps} timeout={{ enter: 320, exit: 220 }}>
          <Box
            onMouseEnter={onCardEnter}
            onMouseLeave={onCardLeave}
            onClick={(e) => e.stopPropagation()}
            sx={{
              "@keyframes seidarWalletCardInR": { from: { transform: "translateX(-0.5rem)" }, to: { transform: "translateX(0)" } },
              "@keyframes seidarWalletCardInL": { from: { transform: "translateX(0.5rem)" }, to: { transform: "translateX(0)" } },
              animation: `${placement === "left-start" ? "seidarWalletCardInL" : "seidarWalletCardInR"} 340ms cubic-bezier(0.2, 0.8, 0.2, 1)`,
            }}
          >
            {address && (
              <Box
                sx={(t) => ({
                  width: "16.5rem",
                  p: "0.875rem 1rem",
                  borderRadius: "1rem",
                  backgroundColor: t.palette.surfaceBg.section,
                  border: `0.0625rem solid ${t.palette.overlay.white08}`,
                  boxShadow: "0 1rem 2.5rem rgba(0, 0, 0, 0.45)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                })}
              >
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                    <Avatar address={address} size="1.75rem" />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", lineHeight: 1.25 }} noWrap>
                        {label ?? shortAddress(address, 4, 4)}
                      </Typography>
                      {label && (
                        <Typography sx={{ fontSize: "0.6875rem", color: "grey.200", fontFamily: "ui-monospace, monospace" }} noWrap>
                          {shortAddress(address, 4, 4)}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                  <FollowButton address={address} compact />
                </Box>

                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "0.625rem",
                    p: "0.625rem 0.75rem",
                    borderRadius: "0.75rem",
                    backgroundColor: "overlay.white04",
                    border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                  }}
                >
                  <Box>
                    <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>Holdings</Typography>
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                      {holdUsd != null ? compactUsd(holdUsd) : holder ? compactNum(holder.balance) : "—"}
                    </Typography>
                    {holder?.pct != null && (
                      <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>
                        {holder.pct < 0.01 ? "<0.01%" : `${holder.pct.toFixed(2)}%`}
                      </Typography>
                    )}
                  </Box>
                  <Box>
                    <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>PnL</Typography>
                    <Typography
                      sx={{
                        fontSize: "0.875rem",
                        fontWeight: 700,
                        fontVariantNumeric: "tabular-nums",
                        color: pnl == null ? "grey.200" : pnl >= 0 ? UP : DOWN,
                      }}
                    >
                      {pnl == null ? "—" : `${pnl >= 0 ? "+" : "−"}${compactUsd(Math.abs(pnl))}`}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>Bought</Typography>
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                      {boughtUsd > 0 ? compactUsd(boughtUsd) : "—"}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>Avg entry</Typography>
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                      {fmtPrice(trader?.avgEntry)}
                    </Typography>
                  </Box>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.375rem" }}>
                  {onFilterWallet && (
                    <ButtonBase
                      onClick={() => onFilterWallet(address)}
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        height: "1.625rem",
                        px: "0.625rem",
                        borderRadius: "999rem",
                        fontSize: "0.75rem",
                        fontWeight: 500,
                        color: "grey.200",
                        backgroundColor: "overlay.white05",
                        "&:hover": { color: "common.black", backgroundColor: "overlay.white10" },
                      }}
                    >
                      <FilterAltOutlinedIcon sx={{ fontSize: "0.8125rem" }} />
                      Filter trades
                    </ButtonBase>
                  )}
                  {onOpenSummary && (
                    <ButtonBase
                      onClick={() => onOpenSummary(address)}
                      sx={{
                        ml: "auto",
                        height: "1.625rem",
                        px: "0.6875rem",
                        borderRadius: "999rem",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "common.black",
                        backgroundColor: "surfaceBg.pill",
                        "&:hover": { backgroundColor: "overlay.white16" },
                      }}
                    >
                      Summary →
                    </ButtonBase>
                  )}
                </Box>
              </Box>
            )}
          </Box>
        </Fade>
      )}
    </Popper>
  );
}

/** Interactive price chart inside the summary drawer with Buy (B) / Sell (S) trade markers. */
function SummaryPriceChart({
  chartKey,
  range,
  walletTrades,
  xlmUsd,
}: {
  chartKey: string | null;
  range: ChartRange;
  walletTrades: Trade[];
  xlmUsd: number | null;
}) {
  const theme = useTheme();
  const key = chartKey ? `chart:${range}:${chartKey}` : null;
  const { value, loading } = useShared<ChartResp | null>(
    key,
    async () => {
      const r = await apiJson<ChartResp>(`/api/prices/chart?asset=${encodeURIComponent(chartKey ?? "")}&range=${range}`);
      if (!r || (!r.ok && r.error !== "no-trades")) return null;
      return r;
    },
    60_000,
  );

  const pts = value?.ok ? (value.points ?? []) : [];
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const W = 400;
  const H = 176;
  const PAD_L = 8;
  const PAD_R = 66;
  const PAD_T = 16;
  const PAD_B = 24;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const minT = pts.length ? pts[0].t : 0;
  const maxT = pts.length ? pts[pts.length - 1].t : 1;
  const spanT = Math.max(1, maxT - minT);

  const prices = pts.map((p) => p.px);
  const rawMin = prices.length ? Math.min(...prices) : 0;
  const rawMax = prices.length ? Math.max(...prices) : 1;
  const padPx = rawMax > rawMin ? (rawMax - rawMin) * 0.12 : Math.max(rawMax * 0.05, 1e-6);
  const minP = rawMin - padPx;
  const maxP = rawMax + padPx;
  const spanP = Math.max(1e-12, maxP - minP);

  const xOf = (t: number) => PAD_L + ((t - minT) / spanT) * plotW;
  const yOf = (px: number) => PAD_T + plotH - ((px - minP) / spanP) * plotH;

  const linePath = useMemo(() => {
    if (pts.length < 2) return "";
    return pts.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(p.t).toFixed(1)},${yOf(p.px).toFixed(1)}`).join(" ");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts]);

  const areaPath = useMemo(() => {
    if (!linePath || pts.length < 2) return "";
    const lastX = xOf(pts[pts.length - 1].t).toFixed(1);
    const firstX = xOf(pts[0].t).toFixed(1);
    const baseY = (PAD_T + plotH).toFixed(1);
    return `${linePath} L${lastX},${baseY} L${firstX},${baseY} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linePath]);

  const markers = useMemo(() => {
    if (pts.length < 2) return [];
    return walletTrades
      .filter((tr) => tr.time >= minT && tr.time <= maxT)
      .slice(0, 24)
      .map((tr) => {
        const px = tradeUsdPrice(tr, xlmUsd);
        const clampedPx = px != null ? Math.min(maxP, Math.max(minP, px)) : pts[pts.length - 1].px;
        return {
          id: tr.id,
          side: tr.side,
          x: xOf(tr.time),
          y: yOf(clampedPx),
          time: tr.time,
          px: px ?? clampedPx,
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletTrades, pts, xlmUsd]);

  if (!chartKey) {
    return (
      <Box sx={{ height: "11rem", display: "grid", placeItems: "center", borderRadius: "0.75rem", backgroundColor: "overlay.white02", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>Chart unavailable for Soroban-only token.</Typography>
      </Box>
    );
  }

  if (loading && !pts.length) {
    return <Shimmer on width="100%" height="11rem" />;
  }

  if (pts.length < 2) {
    return (
      <Box sx={{ height: "11rem", display: "grid", placeItems: "center", borderRadius: "0.75rem", backgroundColor: "overlay.white02", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>No historical points in this range.</Typography>
      </Box>
    );
  }

  const lastPt = pts[pts.length - 1];
  const hoverPt = hoverIdx != null && pts[hoverIdx] ? pts[hoverIdx] : null;
  const ticks = [maxP, (maxP + minP) / 2, minP];
  const dateFmt = (t: number) =>
    range === "1d"
      ? new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })
      : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <Box sx={{ position: "relative" }}>
      {hoverPt && (
        <Box sx={{ position: "absolute", top: 4, left: 8, px: "0.5rem", py: "0.2rem", borderRadius: "0.375rem", backgroundColor: "rgba(0,0,0,0.72)", fontSize: "0.75rem", color: "common.black", pointerEvents: "none", zIndex: 2 }}>
          {fmtPrice(hoverPt.px)} · {dateFmt(hoverPt.t)}
        </Box>
      )}
      <Box
        component="svg"
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        sx={{ width: "100%", height: "11.5rem", display: "block", cursor: "crosshair" }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const rx = ((e.clientX - rect.left) / rect.width) * W;
          const frac = Math.min(1, Math.max(0, (rx - PAD_L) / plotW));
          setHoverIdx(Math.min(pts.length - 1, Math.max(0, Math.round(frac * (pts.length - 1)))));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="seidarWalletSummaryGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={CHART_ACCENT} stopOpacity="0.24" />
            <stop offset="100%" stopColor={CHART_ACCENT} stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map((val, i) => {
          const y = yOf(val);
          return (
            <g key={i}>
              <line x1={PAD_L} x2={W - PAD_R} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
              <text x={W - PAD_R + 6} y={y + 3} fill="rgba(255,255,255,0.52)" fontSize="10" fontFamily="Public Sans, sans-serif">
                {fmtPrice(val)}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#seidarWalletSummaryGrad)" />
        <path d={linePath} fill="none" stroke={CHART_ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

        {/* Current price dashed line */}
        <line
          x1={PAD_L}
          x2={W - PAD_R}
          y1={yOf(lastPt.px)}
          y2={yOf(lastPt.px)}
          stroke="rgba(255,255,255,0.22)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Wallet Buy (B) & Sell (S) execution markers */}
        {markers.map((m) => (
          <g key={m.id}>
            <circle cx={m.x} cy={m.y} r="7" fill={m.side === "buy" ? UP : DOWN} stroke={theme.palette.surfaceBg.section} strokeWidth="1.5" />
            <text x={m.x} y={m.y + 3.2} textAnchor="middle" fill="#FFFFFF" fontSize="8.5" fontWeight="700" fontFamily="Public Sans, sans-serif">
              {m.side === "buy" ? "B" : "S"}
            </text>
          </g>
        ))}

        {hoverPt && (
          <line x1={xOf(hoverPt.t)} x2={xOf(hoverPt.t)} y1={PAD_T} y2={PAD_T + plotH} stroke="rgba(255,255,255,0.35)" strokeDasharray="3 3" strokeWidth="1" />
        )}

        <text x={PAD_L} y={H - 5} fill="rgba(255,255,255,0.45)" fontSize="10" fontFamily="Public Sans, sans-serif">
          {dateFmt(minT)}
        </text>
        <text x={W - PAD_R} y={H - 5} textAnchor="end" fill="rgba(255,255,255,0.45)" fontSize="10" fontFamily="Public Sans, sans-serif">
          {dateFmt(maxT)}
        </text>
      </Box>
    </Box>
  );
}

/** Right-side summary drawer opened when clicking any row in Holders, Traders, or Trades. */
export function WalletSummaryDrawer({
  address,
  onClose,
  code,
  issuer,
  contract,
  chartKey,
  asset,
  priceUsd,
  ch24,
  xlmUsd,
  holder,
  trader,
  allTrades,
  directoryLabel,
  supplyDenom,
  onFilterTrades,
}: {
  address: string | null;
  onClose: () => void;
  code: string;
  issuer: string | null;
  contract: string | null;
  chartKey: string | null;
  asset: MarketAsset | null;
  priceUsd: number | null;
  ch24: number | null;
  xlmUsd: number | null;
  holder: HolderLike | null;
  trader: TraderSummary | null;
  allTrades: Trade[];
  directoryLabel: string | null;
  supplyDenom: number | null;
  onFilterTrades: (address: string) => void;
}) {
  const router = useRouter();
  const watch = useTokenWatchlist();
  const watchId = tokenWatchId({ code, issuer, contract });
  const starred = watch.has(watchId);

  const [range, setRange] = useState<ChartRange>("7d");
  const [copied, setCopied] = useState(false);
  const [localLabel, saveLocalLabel] = useLocalWalletLabel(address);
  const [editingLabel, setEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState("");
  const liveBal = useAccountTokenBalance(address, code, issuer, contract);

  useEffect(() => {
    setCopied(false);
    setEditingLabel(false);
  }, [address]);

  const walletTrades = useMemo(() => {
    if (!address) return [];
    return allTrades.filter((t) => t.buyer === address || t.seller === address);
  }, [allTrades, address]);

  const effectiveBal = holder?.balance ?? liveBal.balance;
  const holdUsd = effectiveBal != null && priceUsd != null ? effectiveBal * priceUsd : null;
  const remainingPct =
    effectiveBal != null && trader && trader.boughtAmount > 0
      ? Math.min(100, Math.max(0, (effectiveBal / trader.boughtAmount) * 100))
      : holder?.pct ?? (effectiveBal != null && supplyDenom && supplyDenom > 0 ? (effectiveBal / supplyDenom) * 100 : null);

  const displayName = localLabel || directoryLabel || (address ? shortAddress(address, 4, 4) : "");
  const pnl = trader?.realisedPnl ?? null;
  const pnlPct = trader?.realisedPct ?? null;

  return (
    <Drawer
      anchor="right"
      open={!!address}
      onClose={onClose}
      slotProps={{
        backdrop: {
          sx: {
            backgroundColor: "rgba(0, 0, 0, 0.56)",
            backdropFilter: "blur(6px)",
          },
        },
        paper: {
          sx: {
            width: { xs: "100%", sm: "35rem" },
            maxWidth: "100vw",
            backgroundColor: "surfaceBg.section",
            borderLeft: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
            backgroundImage: "none",
            display: "flex",
            flexDirection: "column",
          },
        },
      }}
    >
      {address && (
        <Box sx={{ display: "flex", flexDirection: "column", height: "100%", overflowY: "auto" }}>
          {/* Drawer title bar */}
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "1.25rem", py: "1rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            <Typography sx={{ fontSize: "1.0625rem", fontWeight: 700, color: "common.black" }} noWrap>
              {displayName}&apos;s summary
            </Typography>
            <IconButton onClick={onClose} size="small" aria-label="Close summary" sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}>
              <CloseRoundedIcon sx={{ fontSize: "1.25rem" }} />
            </IconButton>
          </Box>

          {/* Token identity + current price */}
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", px: "1.25rem", pt: "1rem", pb: "0.625rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
              <IconButton size="small" onClick={() => watch.toggle(watchId)} sx={{ ml: "-0.375rem", color: starred ? "#F5B83D" : "grey.200" }}>
                {starred ? <StarRoundedIcon sx={{ fontSize: "1.25rem" }} /> : <StarBorderRoundedIcon sx={{ fontSize: "1.25rem" }} />}
              </IconButton>
              <TokenLogo code={code} issuer={issuer} contract={contract} src={asset?.icon} size="2.25rem" />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black", lineHeight: 1.2 }}>{code}</Typography>
                <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                  MC {asset?.marketCap != null ? compactUsd(asset.marketCap) : "—"}
                </Typography>
              </Box>
            </Box>
            <Box sx={{ textAlign: "right", flexShrink: 0 }}>
              <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {fmtPrice(priceUsd)}
              </Typography>
              {ch24 != null && (
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: ch24 >= 0 ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                  {ch24 >= 0 ? "▲" : "▼"} {Math.abs(ch24).toFixed(2)}%
                </Typography>
              )}
            </Box>
          </Box>

          {/* Chart + range selector */}
          <Box sx={{ px: "1.25rem", pb: "1rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            <SummaryPriceChart chartKey={chartKey} range={range} walletTrades={walletTrades} xlmUsd={xlmUsd} />
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.625rem" }}>
              {RANGE_BUTTONS.map((r) => (
                <ButtonBase
                  key={r.id}
                  onClick={() => setRange(r.id)}
                  sx={{
                    px: "0.75rem",
                    height: "1.875rem",
                    borderRadius: "0.5rem",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    color: range === r.id ? "common.black" : "grey.200",
                    backgroundColor: range === r.id ? "overlay.white10" : "transparent",
                    border: (t) => `0.0625rem solid ${range === r.id ? t.palette.overlay.white16 : "transparent"}`,
                    "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
                  }}
                >
                  {r.label}
                </ButtonBase>
              ))}
            </Box>
          </Box>

          {/* Wallet badge, label editor, Follow, Share/Explorer */}
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", px: "1.25rem", py: "1rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0, flex: 1 }}>
              <Avatar address={address} size="2.375rem" />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                {editingLabel ? (
                  <InputBase
                    autoFocus
                    value={labelDraft}
                    placeholder="Add label"
                    onChange={(e) => setLabelDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        saveLocalLabel(labelDraft);
                        setEditingLabel(false);
                      }
                      if (e.key === "Escape") setEditingLabel(false);
                    }}
                    onBlur={() => {
                      saveLocalLabel(labelDraft);
                      setEditingLabel(false);
                    }}
                    sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", backgroundColor: "overlay.white08", px: "0.5rem", borderRadius: "0.375rem", width: "100%" }}
                  />
                ) : (
                  <ButtonBase
                    onClick={() => {
                      setLabelDraft(localLabel);
                      setEditingLabel(true);
                    }}
                    sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem", fontSize: "0.9375rem", fontWeight: 600, color: localLabel || directoryLabel ? "common.black" : "grey.200", "&:hover": { color: "common.black" } }}
                  >
                    <span>{localLabel || directoryLabel || "Add label"}</span>
                    <EditOutlinedIcon sx={{ fontSize: "0.9rem" }} />
                  </ButtonBase>
                )}
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", mt: "0.125rem" }}>
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontFamily: "ui-monospace, monospace" }}>
                    {shortAddress(address, 5, 5)}
                  </Typography>
                  <Tooltip title={copied ? "Copied" : "Copy address"} arrow>
                    <IconButton
                      size="small"
                      onClick={() => {
                        void navigator.clipboard?.writeText(address);
                        setCopied(true);
                      }}
                      sx={{ color: copied ? UP : "grey.200", p: "0.15rem" }}
                    >
                      {copied ? <CheckRoundedIcon sx={{ fontSize: "0.9rem" }} /> : <ContentCopyRoundedIcon sx={{ fontSize: "0.85rem" }} />}
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
              <FollowButton address={address} compact />
              <Tooltip title="View full wallet profile" arrow>
                <IconButton
                  size="small"
                  onClick={() => {
                    onClose();
                    router.push(`/discover?wallet=${encodeURIComponent(address)}`);
                  }}
                  sx={{ width: "2rem", height: "2rem", backgroundColor: "overlay.white08", color: "grey.200", "&:hover": { color: "common.black", backgroundColor: "overlay.white16" } }}
                >
                  <OpenInNewIcon sx={{ fontSize: "1rem" }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>

          {/* 2x3 Stats summary grid */}
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "1rem", px: "1.25rem", py: "1.125rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>Holding</Typography>
              {liveBal.loading && effectiveBal == null ? (
                <Shimmer on width="4.5rem" height="1.25rem" />
              ) : (
                <>
                  <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                    {holdUsd != null ? compactUsd(holdUsd) : effectiveBal != null ? compactNum(effectiveBal) : "—"}
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    {effectiveBal != null ? `${compactNum(effectiveBal)} ${code}` : "—"}
                  </Typography>
                </>
              )}
            </Box>

            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>PnL</Typography>
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: pnl == null ? "grey.200" : pnl >= 0 ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                {pnl == null ? "—" : `${pnl >= 0 ? "+" : "−"}${compactUsd(Math.abs(pnl))}`}
              </Typography>
              {pnlPct != null && (
                <Typography sx={{ fontSize: "0.75rem", color: pnl != null && pnl >= 0 ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                  {pnlPct >= 0 ? "▲" : "▼"} {Math.abs(pnlPct).toFixed(2)}%
                </Typography>
              )}
            </Box>

            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>Net flow</Typography>
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: !trader ? "grey.200" : trader.netAmount >= 0 ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                {trader ? `${trader.netAmount >= 0 ? "+" : "−"}${compactNum(Math.abs(trader.netAmount))}` : "—"}
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{code}</Typography>
            </Box>

            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>
                {trader && trader.boughtAmount > 0 ? "Remaining" : "Supply share"}
              </Typography>
              <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {remainingPct != null ? (remainingPct < 0.01 ? "<0.01%" : `${remainingPct.toFixed(2)}%`) : "—"}
              </Typography>
              {trader && trader.boughtAmount > 0 && effectiveBal != null && (
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                  ({compactNum(effectiveBal)} / {compactNum(trader.boughtAmount)})
                </Typography>
              )}
            </Box>

            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>Avg entry / exit</Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                B: {fmtPrice(trader?.avgEntry)}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                S: {fmtPrice(trader?.avgExit)}
              </Typography>
            </Box>

            <Box>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mb: "0.2rem" }}>
                Volume {trader ? `· ${trader.tradesCount} TXs` : ""}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                B: {trader && trader.boughtUsd > 0 ? compactUsd(trader.boughtUsd) : "—"}
              </Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                S: {trader && trader.soldUsd > 0 ? compactUsd(trader.soldUsd) : "—"}
              </Typography>
            </Box>
          </Box>

          {/* Recent trades by this wallet + quick links */}
          <Box sx={{ px: "1.25rem", py: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem", flex: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
                Recent {code} trades ({walletTrades.length})
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <ButtonBase
                  onClick={() => {
                    onFilterTrades(address);
                    onClose();
                  }}
                  sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", "&:hover": { color: "common.black" } }}
                >
                  Filter in Trades
                </ButtonBase>
                <ButtonBase
                  component="a"
                  href={explorerAccount(address)}
                  target="_blank"
                  rel="noreferrer"
                  sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", "&:hover": { color: "common.black" } }}
                >
                  Explorer ↗
                </ButtonBase>
              </Box>
            </Box>

            {!walletTrades.length ? (
              <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
                No recent {code} DEX trades in the latest fetched window for this account.
              </Typography>
            ) : (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.375rem" }}>
                {walletTrades.slice(0, 12).map((tr) => {
                  const isBuy = tr.buyer === address;
                  const pxUsd = tradeUsdPrice(tr, xlmUsd);
                  const volUsd = pxUsd != null ? tr.amount * pxUsd : null;
                  return (
                    <Box
                      key={tr.id}
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        px: "0.75rem",
                        py: "0.5rem",
                        borderRadius: "0.625rem",
                        backgroundColor: "overlay.white04",
                        border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <Box
                          component="span"
                          sx={{
                            px: "0.45rem",
                            py: "0.1rem",
                            borderRadius: "0.375rem",
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            color: isBuy ? UP : DOWN,
                            backgroundColor: isBuy ? "rgba(1, 186, 100, 0.14)" : "rgba(255, 45, 85, 0.14)",
                          }}
                        >
                          {isBuy ? "Buy" : "Sell"}
                        </Box>
                        <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                          {compactNum(tr.amount)} {code}
                        </Typography>
                      </Box>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                        <Box sx={{ textAlign: "right" }}>
                          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: isBuy ? UP : DOWN, fontVariantNumeric: "tabular-nums" }}>
                            {fmtTradeUsd(volUsd)}
                          </Typography>
                          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                            {fmtPrice(pxUsd)} · {fmtAge(tr.time)}
                          </Typography>
                        </Box>
                        <IconButton component="a" href={explorerOp(tr.opId)} target="_blank" rel="noreferrer" size="small" sx={{ color: "grey.200", p: "0.2rem", "&:hover": { color: "common.black" } }}>
                          <OpenInNewIcon sx={{ fontSize: "0.875rem" }} />
                        </IconButton>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        </Box>
      )}
    </Drawer>
  );
}
