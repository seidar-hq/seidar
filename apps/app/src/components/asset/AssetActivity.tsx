"use client";

// Token page activity tabs under the chart: Holders, Traders, Trades, and My Orders.
// Uses live Stellar Index top holders + Stellar Expert directory labels, Horizon DEX trades,
// Horizon account offers, and Seidar wallet follow state.
// Hovering a wallet name or avatar opens WalletHoverCard; clicking a row opens WalletSummaryDrawer.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PeopleOutlineRoundedIcon from "@mui/icons-material/PeopleOutlineRounded";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import Shimmer from "@/components/common/Shimmer";
import { compactNum, compactUsd, isNativeXlmRef, type MarketAsset } from "@/components/market/marketData";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import { apiJson } from "@/lib/api";
import { useFollowing } from "@/lib/follows";
import { shortAddress } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import { useWallet } from "@/wallet/WalletContext";
import { tradeActor, tradeUsdPrice, type Trade, type TraderSummary } from "./useTrades";
import { fmtAge, fmtPrice, WalletHoverCard, type HolderLike } from "./WalletSummaryDrawer";

const HORIZON = "https://horizon.stellar.org";
const UP = "#01BA64";
const DOWN = "#FF2D55";

export type TokenHolder = HolderLike;

type HoldersResp = {
  ok?: boolean;
  holderCount?: number | null;
  totalSupply?: number | null;
  holders?: TokenHolder[];
};

type DirEntry = { label: string | null; domain: string | null; tags: string[] };
type DirResp = { ok?: boolean; directory?: Record<string, DirEntry> };

function fmtDateTime(t: number): string {
  const d = new Date(t);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

function explorerAccount(address: string) {
  return `https://stellar.expert/explorer/public/account/${address}`;
}

function explorerOp(opId: string) {
  return `https://stellar.expert/explorer/public/op/${opId}`;
}

function fmtTableUsd(v: number): string {
  if (!Number.isFinite(v) || Math.abs(v) < 0.005) return "$0.00";
  if (Math.abs(v) < 1) return `$${Math.abs(v).toFixed(2)}`;
  return compactUsd(Math.abs(v));
}

function computePnlMetrics(
  holdAmt: number | null,
  trader: TraderSummary | undefined,
  priceUsd: number | null,
): { totalPnlUsd: number; totalPnlPct: number; unrealizedUsd: number; unrealizedPct: number } {
  const canUnrl = holdAmt != null && holdAmt > 0 && !!trader?.avgEntry && priceUsd != null && priceUsd > 0;
  const unrealizedUsd = canUnrl ? holdAmt! * (priceUsd! - trader!.avgEntry!) : 0;
  const unrealizedPct = canUnrl ? ((priceUsd! - trader!.avgEntry!) / trader!.avgEntry!) * 100 : 0;
  const totalPnlUsd = (trader?.realisedPnl ?? 0) + unrealizedUsd;
  const costBasis =
    trader && trader.boughtUsd > 0 ? trader.boughtUsd : holdAmt && trader?.avgEntry ? holdAmt * trader.avgEntry : 0;
  const totalPnlPct = costBasis > 0 ? (totalPnlUsd / costBasis) * 100 : (trader?.realisedPct ?? 0);
  return { totalPnlUsd, totalPnlPct, unrealizedUsd, unrealizedPct };
}

function PnlCell({ usd, pct }: { usd: number; pct: number }) {
  if (!Number.isFinite(usd) || Math.abs(usd) < 0.005) {
    return (
      <div className="seidar-pnl-cell">
        <div className="seidar-pnl-val" data-tone="zero">
          $0.00
        </div>
        <div className="seidar-pnl-pct" data-tone="zero">
          0.00%
        </div>
      </div>
    );
  }
  const pos = usd > 0;
  const tone = pos ? "up" : "down";
  const cleanPct = Number.isFinite(pct) ? Math.abs(pct) : 0;
  return (
    <div className="seidar-pnl-cell">
      <div className="seidar-pnl-val" data-tone={tone}>
        {pos ? "" : "-"}
        {fmtTableUsd(usd)}
      </div>
      <div className="seidar-pnl-pct" data-tone={tone}>
        {pos ? "▲" : "▼"} {cleanPct.toFixed(2)}%
      </div>
    </div>
  );
}

const TABLE_WRAP_SX = {
  overflowX: "auto",
  maxHeight: "35.5rem",
  overflowY: "auto",
  overscrollBehaviorY: "contain",
  overflowAnchor: "none",
  "& table": {
    width: "100%",
    borderCollapse: "collapse",
  },
  "& thead": {
    position: "sticky",
    top: 0,
    zIndex: 1,
    backgroundColor: "surfaceBg.section",
  },
  "& th": {
    fontSize: "0.8125rem",
    fontWeight: 500,
    color: "grey.200",
    py: "0.75rem",
    px: "0.875rem",
    whiteSpace: "nowrap",
    borderBottom: (t: Theme) => `0.0625rem solid ${t.palette.overlay.white08}`,
  },
  "& td": {
    py: "0.75rem",
    px: "0.875rem",
    fontSize: "0.9375rem",
    color: "common.black",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
    borderBottom: (t: Theme) => `0.0625rem solid ${t.palette.overlay.white08}`,
  },
  "& tbody tr": {
    transition: "background-color 120ms ease",
  },
  "& tbody tr[data-clickable='1']": {
    cursor: "pointer",
  },
  "& tbody tr:hover": {
    backgroundColor: "overlay.white05",
  },
  "& .seidar-wallet-trigger": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.625rem",
    verticalAlign: "middle",
    cursor: "pointer",
  },
  "& .seidar-wallet-name": {
    fontSize: "0.9375rem",
    fontWeight: 600,
    color: "grey.100",
    borderBottom: "1px dotted rgba(255, 255, 255, 0.3)",
    transition: "color 140ms ease, border-bottom-color 140ms ease",
  },
  "& .seidar-wallet-name[data-labeled='1']": {
    color: "common.black",
  },
  "& .seidar-wallet-trigger:hover .seidar-wallet-name": {
    color: "#FFFFFF",
    borderBottomColor: "#FFFFFF",
  },
  "& .seidar-rank-badge": {
    position: "absolute",
    bottom: -2,
    right: -4,
    px: "0.28rem",
    borderRadius: "999rem",
    backgroundColor: "#1C1C1C",
    border: "1px solid rgba(255,255,255,0.16)",
    fontSize: "0.625rem",
    fontWeight: 700,
    lineHeight: 1.3,
    color: "#FFFFFF",
  },
  "& .seidar-pct-pill": {
    px: "0.4375rem",
    py: "0.0625rem",
    borderRadius: "999rem",
    backgroundColor: "overlay.white08",
    fontSize: "0.75rem",
    color: "grey.200",
  },
  "& .seidar-icon-btn": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    background: "transparent",
    border: "none",
    p: "0.25rem",
    borderRadius: "999rem",
    cursor: "pointer",
    color: "grey.200",
    transition: "color 120ms ease, background-color 120ms ease",
    "&:hover": {
      color: "common.black",
      backgroundColor: "overlay.white08",
    },
    "&[data-active='1']": {
      color: "common.black",
    },
  },
  "& .seidar-pnl-cell": {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "flex-end",
    lineHeight: 1.3,
  },
  "& .seidar-pnl-val": {
    fontSize: "0.9375rem",
    fontWeight: 600,
    "&[data-tone='up']": { color: UP },
    "&[data-tone='down']": { color: DOWN },
    "&[data-tone='zero']": { color: "grey.200", fontWeight: 500 },
  },
  "& .seidar-pnl-pct": {
    fontSize: "0.75rem",
    fontWeight: 500,
    "&[data-tone='up']": { color: UP },
    "&[data-tone='down']": { color: DOWN },
    "&[data-tone='zero']": { color: "grey.200" },
  },
  "& .seidar-side-badge": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    px: "0.5625rem",
    py: "0.1875rem",
    borderRadius: "0.375rem",
    fontSize: "0.8125rem",
    fontWeight: 600,
    "&[data-side='buy']": { color: UP, backgroundColor: "rgba(1, 186, 100, 0.14)" },
    "&[data-side='sell']": { color: DOWN, backgroundColor: "rgba(255, 45, 85, 0.14)" },
  },
} as const;

/** Shared top holders fetch (cached 5m on client, 10m SWR on API). */
export function useAssetHolders(code: string, issuer: string | null, contract: string | null) {
  const assetParam = useMemo(() => {
    if (isNativeXlmRef({ code, issuer, contract })) return "native";
    if (issuer) return `${code}-${issuer}`;
    if (contract) return contract;
    return null;
  }, [code, issuer, contract]);

  const { value, loading } = useShared<HoldersResp | null>(
    assetParam ? `asset:holders:${assetParam}` : null,
    () => apiJson<HoldersResp>(`/api/asset/holders?asset=${encodeURIComponent(assetParam!)}`),
    5 * 60_000,
  );

  return useMemo(
    () => ({
      holders: value?.holders ?? [],
      holderCount: value?.holderCount ?? null,
      totalSupply: value?.totalSupply ?? null,
      loading: loading && !value,
    }),
    [value, loading],
  );
}

/** Batch directory labels for wallets seen in Trades / Traders. */
export function useDirectoryMap(addresses: string[]) {
  const keyList = useMemo(
    () => [...new Set(addresses.filter((a) => /^G[A-Z2-7]{55}$/.test(a)))].slice(0, 60).sort(),
    [addresses],
  );
  const key = keyList.length ? `dir:${keyList.slice(0, 8).join(",")}:${keyList.length}` : null;
  const { value } = useShared<DirResp | null>(
    key,
    () => apiJson<DirResp>(`/api/discover/directory?addresses=${encodeURIComponent(keyList.join(","))}`),
    10 * 60_000,
  );
  return value?.directory ?? {};
}

/** Shared hover debounce state: triggers only on the wallet avatar + name element. */
function useHoverCard<T>() {
  const [hover, setHover] = useState<{ el: HTMLElement; data: T } | null>(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  openRef.current = open;

  const clearTimers = useCallback(() => {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const enterTrigger = useCallback(
    (el: HTMLElement, data: T) => {
      clearTimers();
      if (openRef.current) {
        setHover({ el, data });
        return;
      }
      openTimer.current = setTimeout(() => {
        openTimer.current = null;
        openRef.current = true;
        setHover({ el, data });
        setOpen(true);
      }, 200);
    },
    [clearTimers],
  );

  const leave = useCallback(() => {
    clearTimers();
    if (!openRef.current) return;
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      openRef.current = false;
      setOpen(false);
    }, 180);
  }, [clearTimers]);

  const enterCard = useCallback(() => {
    clearTimers();
  }, [clearTimers]);

  const closeNow = useCallback(() => {
    const hadTimers = !!(openTimer.current || closeTimer.current);
    clearTimers();
    if (!openRef.current && !hadTimers) return;
    openRef.current = false;
    setOpen(false);
  }, [clearTimers]);

  return { open, hover, enterTrigger, enterCard, leave, closeNow };
}

const PillBtn = ({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <ButtonBase
    onClick={onClick}
    sx={{
      display: "inline-flex",
      alignItems: "center",
      gap: { xs: "6px", md: "0.4375rem" },
      px: { xs: "12px", md: "0.9375rem" },
      height: { xs: "32px", md: "2.375rem" },
      borderRadius: "999rem",
      fontSize: { xs: "13px", md: "0.875rem" },
      fontWeight: 500,
      whiteSpace: "nowrap",
      color: active ? "common.black" : "grey.200",
      backgroundColor: active ? "overlay.white10" : "overlay.white04",
      border: (t) => `0.0625rem solid ${active ? t.palette.overlay.white20 : t.palette.overlay.white08}`,
      transition: "background-color 140ms ease, color 140ms ease, border-color 140ms ease",
      "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
    }}
  >
    {children}
  </ButtonBase>
);

function MobileRankBadge({ rank }: { rank: number }) {
  const accent =
    rank === 1
      ? { bg: "rgba(55, 174, 127, 0.16)", border: "rgba(55, 174, 127, 0.34)", color: "#37AE7F" }
      : rank === 2
        ? { bg: "rgba(117, 165, 255, 0.14)", border: "rgba(117, 165, 255, 0.28)", color: "#75A5FF" }
        : rank === 3
          ? { bg: "rgba(212, 134, 85, 0.14)", border: "rgba(212, 134, 85, 0.28)", color: "#D48655" }
          : null;
  if (!accent) {
    return (
      <Typography sx={{ fontSize: "12.5px", fontWeight: 500, color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums", minWidth: "24px", flexShrink: 0 }}>
        #{rank}
      </Typography>
    );
  }
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minWidth: "28px",
        height: "22px",
        px: "6px",
        borderRadius: "7px",
        backgroundColor: accent.bg,
        border: `1px solid ${accent.border}`,
        color: accent.color,
        fontSize: "12px",
        fontWeight: 600,
        fontVariantNumeric: "tabular-nums",
        flexShrink: 0,
      }}
    >
      #{rank}
    </Box>
  );
}

function MobilePnl({ usd, pct }: { usd: number; pct: number }) {
  if (!Number.isFinite(usd) || Math.abs(usd) < 0.005) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
        <Typography sx={{ fontSize: "13.5px", fontWeight: 500, color: "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
          $0.00
        </Typography>
        <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
          0.00%
        </Typography>
      </Box>
    );
  }
  const pos = usd > 0;
  const tone = pos ? UP : DOWN;
  const cleanPct = Number.isFinite(pct) ? Math.abs(pct) : 0;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: tone, fontVariantNumeric: "tabular-nums" }} noWrap>
        {pos ? "" : "-"}
        {fmtTableUsd(usd)}
      </Typography>
      <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: tone, fontVariantNumeric: "tabular-nums" }} noWrap>
        {pos ? "▲" : "▼"} {cleanPct.toFixed(2)}%
      </Typography>
    </Box>
  );
}

const MOBILE_CARD_LABEL_SX = {
  fontSize: "11.5px",
  lineHeight: "14px",
  fontWeight: 500,
  color: "rgba(255, 255, 255, 0.44)",
  mb: "3px",
} as const;

const MOBILE_ICON_BTN_SX = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "28px",
  height: "28px",
  borderRadius: "8px",
  border: "1px solid rgba(255,255,255,0.08)",
  backgroundColor: "rgba(255,255,255,0.03)",
  color: "grey.200",
  flexShrink: 0,
  textDecoration: "none",
} as const;

function TableSkeleton({ rows = 6 }: { rows?: number }) {
  const mobileCount = Math.min(rows, 5);
  return (
    <>
      <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%" }}>
        {Array.from({ length: mobileCount }, (_, i) => (
          <Box
            key={i}
            sx={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              px: "14px",
              py: "14px",
              borderBottom: i < mobileCount - 1 ? "1px solid rgba(255,255,255,0.07)" : "none",
            }}
          >
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
              <Shimmer on width="52%" height="1.75rem" />
              <Shimmer on width="28%" height="1.75rem" />
            </Box>
            <Shimmer on width="100%" height="2rem" />
          </Box>
        ))}
      </Box>
      <Box sx={{ display: { xs: "none", md: "grid" }, p: "1.125rem", gap: "0.75rem" }}>
        {Array.from({ length: rows }, (_, i) => (
          <Shimmer key={i} on width="100%" height="2.625rem" />
        ))}
      </Box>
    </>
  );
}

// ---------------------------------------------------------------- Holders

export const HoldersTab = memo(function HoldersTab({
  code,
  holders,
  holderCount,
  totalSupply,
  marketSupply,
  loading,
  priceUsd,
  tradersByAddress,
  marketAssets,
  active = true,
  onFilterTrades,
  onSelectWallet,
}: {
  code: string;
  holders: TokenHolder[];
  holderCount: number | null;
  totalSupply: number | null;
  marketSupply: number | null;
  loading: boolean;
  priceUsd: number | null;
  tradersByAddress: Map<string, TraderSummary>;
  marketAssets?: MarketAsset[];
  active?: boolean;
  onFilterTrades: (address: string) => void;
  onSelectWallet: (address: string) => void;
}) {
  const { address: viewer } = useWallet();
  const following = useFollowing(viewer);
  const [knownOnly, setKnownOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const { open, hover, enterTrigger, enterCard, leave, closeNow } = useHoverCard<TokenHolder>();

  useEffect(() => {
    if (!active) closeNow();
  }, [active, closeNow]);

  useEffect(() => {
    if (followingOnly && viewer && following.people == null && !following.loading) void following.load();
  }, [followingOnly, viewer, following]);

  const followedSet = useMemo(() => new Set((following.people ?? []).map((p) => p.address)), [following.people]);

  const supplyDenom = totalSupply ?? marketSupply;
  const rows = useMemo(() => {
    let out = holders;
    if (knownOnly) out = out.filter((h) => !!(h.label || h.domain));
    if (followingOnly) out = out.filter((h) => followedSet.has(h.address));
    return out;
  }, [holders, knownOnly, followingOnly, followedSet]);

  const top100Pct = useMemo(() => {
    if (!holders.length) return null;
    if (supplyDenom && supplyDenom > 0) {
      const sum = holders.reduce((s, h) => s + h.balance, 0);
      return Math.min(100, (sum / supplyDenom) * 100);
    }
    const pctSum = holders.reduce((s, h) => s + (h.pct ?? 0), 0);
    return pctSum > 0 ? Math.min(100, pctSum) : null;
  }, [holders, supplyDenom]);

  const maxBal = holders[0]?.balance ?? 1;

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: { xs: "10px", md: "0.625rem" }, px: { xs: "14px", md: "1.125rem" }, py: { xs: "12px", md: "0.9375rem" } }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: { xs: "8px", md: "0.5rem" } }}>
          <PillBtn
            active={!knownOnly && !followingOnly}
            onClick={() => {
              setKnownOnly(false);
              setFollowingOnly(false);
            }}
          >
            <TuneRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
            All
          </PillBtn>
          <PillBtn active={knownOnly} onClick={() => setKnownOnly((v) => !v)}>
            <PeopleOutlineRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
            Known
          </PillBtn>
          <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
            Following
          </PillBtn>
        </Box>
        {holderCount != null && (
          <Typography sx={{ fontSize: { xs: "12.5px", md: "0.875rem" }, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {holderCount.toLocaleString()} funded holders
          </Typography>
        )}
      </Box>

      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: { xs: "12px", md: "1rem" },
          px: { xs: "14px", md: "1.125rem" },
          py: { xs: "10px", md: "0.625rem" },
          borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
          backgroundColor: "overlay.white02",
        }}
      >
        <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, fontWeight: 600, color: "common.black" }}>Top 100</Typography>
        <Typography sx={{ fontSize: { xs: "13px", md: "0.875rem" }, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
          Holding{" "}
          <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
            {top100Pct != null ? `${top100Pct.toFixed(2)}%` : "—"}
          </Box>
        </Typography>
      </Box>

      {loading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <Box sx={{ p: { xs: "36px 16px", md: "3rem 1.25rem" }, textAlign: "center" }}>
          <Typography sx={{ fontSize: { xs: "14.5px", md: "0.9375rem" }, color: "grey.200" }}>
            {followingOnly
              ? viewer
                ? "None of your followed wallets appear in the top 100 holders."
                : "Connect a wallet to filter by wallets you follow."
              : knownOnly
                ? "No directory-labeled accounts in the top 100 holders."
                : `Holder list unavailable for ${code}.`}
          </Typography>
        </Box>
      ) : (
        <>
          {/* Mobile stacked holder cards — Activity / VaultHolders style, zero horizontal scrolling */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", maxHeight: "min(68dvh, 42rem)", overflowY: "auto", overscrollBehaviorY: "contain", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
            {rows.map((h, idx) => {
              const usd = priceUsd != null ? h.balance * priceUsd : null;
              const pct = h.pct ?? (supplyDenom && supplyDenom > 0 ? (h.balance / supplyDenom) * 100 : null);
              const barPct = maxBal > 0 ? Math.max(4, Math.min(100, (h.balance / maxBal) * 100)) : 0;
              const tInfo = tradersByAddress.get(h.address);
              const pnl = computePnlMetrics(h.balance, tInfo, priceUsd);
              const hasBought = !!(tInfo && tInfo.boughtUsd > 0);
              const hasEntry = !!tInfo?.avgEntry;
              const isLast = idx === rows.length - 1;
              return (
                <Box
                  key={`mh-${h.address}`}
                  onClick={() => {
                    closeNow();
                    onSelectWallet(h.address);
                  }}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    px: "14px",
                    py: "14px",
                    cursor: "pointer",
                    borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                    "&:active": { backgroundColor: "rgba(255,255,255,0.035)" },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, flex: 1 }}>
                      <MobileRankBadge rank={h.rank} />
                      <ProfileAvatar address={h.address} size="26px" animated={false} />
                      <Typography sx={{ fontSize: "14px", fontWeight: 600, color: h.label ? "common.black" : "grey.100", minWidth: 0, flex: 1 }} noWrap>
                        {h.label ?? shortAddress(h.address, 4, 4)}
                      </Typography>
                      <ButtonBase
                        type="button"
                        aria-label="Filter trades by holder"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeNow();
                          onFilterTrades(h.address);
                        }}
                        sx={{ ...MOBILE_ICON_BTN_SX, width: "24px", height: "24px" }}
                      >
                        <FilterAltOutlinedIcon sx={{ fontSize: "13px" }} />
                      </ButtonBase>
                    </Box>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "3px", flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "14.5px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {usd != null ? fmtTableUsd(usd) : `${compactNum(h.balance)} ${code}`}
                      </Typography>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        {pct != null && (
                          <Typography component="span" sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "rgba(255,255,255,0.56)", fontVariantNumeric: "tabular-nums" }}>
                            {pct < 0.01 ? "<0.01%" : `${pct.toFixed(2)}%`}
                          </Typography>
                        )}
                        <Box sx={{ width: "44px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                          <Box sx={{ width: `${barPct}%`, height: "100%", borderRadius: "9999px", backgroundColor: "#37AE7F" }} />
                        </Box>
                      </Box>
                    </Box>
                  </Box>

                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      columnGap: "12px",
                      rowGap: "10px",
                      px: "10px",
                      py: "9px",
                      borderRadius: "12px",
                      backgroundColor: "rgba(255,255,255,0.025)",
                      border: "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>PnL</Typography>
                      <MobilePnl usd={pnl.totalPnlUsd} pct={pnl.totalPnlPct} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Unrealized</Typography>
                      <MobilePnl usd={pnl.unrealizedUsd} pct={pnl.unrealizedPct} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Bought</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: hasBought ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {hasBought ? fmtTableUsd(tInfo!.boughtUsd) : "$0.00"}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Avg entry</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: hasEntry ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {hasEntry ? fmtPrice(tInfo!.avgEntry) : "$0.00"}
                      </Typography>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>

          {/* Desktop table */}
          <Box onScroll={closeNow} sx={{ ...TABLE_WRAP_SX, display: { xs: "none", md: "block" } }}>
            <table style={{ minWidth: "46rem" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Holder</th>
                <th style={{ textAlign: "left" }}>Holding</th>
                <th style={{ textAlign: "right" }}>PnL</th>
                <th style={{ textAlign: "right" }}>Unrealized</th>
                <th style={{ textAlign: "right" }}>Bought</th>
                <th style={{ textAlign: "right" }}>Avg entry</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                const usd = priceUsd != null ? h.balance * priceUsd : null;
                const pct = h.pct ?? (supplyDenom && supplyDenom > 0 ? (h.balance / supplyDenom) * 100 : null);
                const barPct = maxBal > 0 ? Math.max(4, Math.min(100, (h.balance / maxBal) * 100)) : 0;
                const tInfo = tradersByAddress.get(h.address);
                const pnl = computePnlMetrics(h.balance, tInfo, priceUsd);
                const hasBought = !!(tInfo && tInfo.boughtUsd > 0);
                const hasEntry = !!tInfo?.avgEntry;
                return (
                  <tr
                    key={h.address}
                    data-clickable="1"
                    onClick={() => {
                      closeNow();
                      onSelectWallet(h.address);
                    }}
                  >
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                        <button
                          type="button"
                          className="seidar-icon-btn"
                          title="Filter trades by holder"
                          aria-label="Filter trades by holder"
                          onClick={(e) => {
                            e.stopPropagation();
                            closeNow();
                            onFilterTrades(h.address);
                          }}
                        >
                          <FilterAltOutlinedIcon sx={{ fontSize: "1rem" }} />
                        </button>
                        <span
                          data-wallet-anchor
                          className="seidar-wallet-trigger"
                          onMouseEnter={(e) => enterTrigger(e.currentTarget, h)}
                          onMouseLeave={leave}
                        >
                          <span style={{ position: "relative", display: "inline-flex" }}>
                            <ProfileAvatar address={h.address} size="2rem" animated={false} />
                            <span className="seidar-rank-badge">{h.rank}</span>
                          </span>
                          <span className="seidar-wallet-name" data-labeled={h.label ? "1" : undefined}>
                            {h.label ?? shortAddress(h.address, 4, 4)}
                          </span>
                        </span>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", minWidth: "9.5rem" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4375rem" }}>
                          <span style={{ fontWeight: 600 }}>
                            {usd != null ? fmtTableUsd(usd) : `${compactNum(h.balance)} ${code}`}
                          </span>
                          {pct != null && (
                            <span className="seidar-pct-pill">
                              {pct < 0.01 ? "<0.01%" : `${pct.toFixed(2)}%`}
                            </span>
                          )}
                        </div>
                        <div style={{ width: "7.5rem", height: "0.2rem", borderRadius: "999rem", backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                          <div style={{ width: `${barPct}%`, height: "100%", borderRadius: "999rem", backgroundColor: "rgba(255, 255, 255, 0.58)" }} />
                        </div>
                      </div>
                    </td>

                    <td style={{ textAlign: "right" }}>
                      <PnlCell usd={pnl.totalPnlUsd} pct={pnl.totalPnlPct} />
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <PnlCell usd={pnl.unrealizedUsd} pct={pnl.unrealizedPct} />
                    </td>
                    <td style={{ textAlign: "right", color: hasBought ? undefined : "#9E9E9E" }}>
                      {hasBought ? fmtTableUsd(tInfo!.boughtUsd) : "$0.00"}
                    </td>
                    <td style={{ textAlign: "right", color: hasEntry ? undefined : "#9E9E9E" }}>
                      {hasEntry ? fmtPrice(tInfo!.avgEntry) : "$0.00"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
        </>
      )}

      <WalletHoverCard
        open={open}
        anchorEl={hover?.el ?? null}
        address={hover?.data.address ?? null}
        label={hover?.data.label}
        holder={hover?.data ?? null}
        trader={hover ? tradersByAddress.get(hover.data.address) ?? null : null}
        priceUsd={priceUsd}
        marketAssets={marketAssets}
        placement="right-start"
        onCardEnter={enterCard}
        onCardLeave={leave}
      />
    </Box>
  );
});

// ---------------------------------------------------------------- Traders

export const TradersTab = memo(function TradersTab({
  code,
  traders,
  holdersByAddress,
  directory,
  loading,
  priceUsd,
  marketAssets,
  active = true,
  onFilterTrades,
  onSelectWallet,
}: {
  code: string;
  traders: TraderSummary[];
  holdersByAddress: Map<string, TokenHolder>;
  directory: Record<string, DirEntry>;
  loading: boolean;
  priceUsd: number | null;
  marketAssets?: MarketAsset[];
  active?: boolean;
  onFilterTrades: (address: string) => void;
  onSelectWallet: (address: string) => void;
}) {
  const { address: viewer } = useWallet();
  const following = useFollowing(viewer);
  const [sortBy, setSortBy] = useState<"volume" | "pnl" | "bought">("volume");
  const [knownOnly, setKnownOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [stillHolding, setStillHolding] = useState(false);
  const { open, hover, enterTrigger, enterCard, leave, closeNow } = useHoverCard<TraderSummary>();

  useEffect(() => {
    if (!active) closeNow();
  }, [active, closeNow]);

  useEffect(() => {
    if (followingOnly && viewer && following.people == null && !following.loading) void following.load();
  }, [followingOnly, viewer, following]);

  const followedSet = useMemo(() => new Set((following.people ?? []).map((p) => p.address)), [following.people]);

  const rows = useMemo(() => {
    let out = [...traders];
    if (knownOnly) out = out.filter((t) => !!(directory[t.address]?.label || directory[t.address]?.domain));
    if (followingOnly) out = out.filter((t) => followedSet.has(t.address));
    if (stillHolding) out = out.filter((t) => t.netAmount > 0 || holdersByAddress.has(t.address));
    out.sort((a, b) =>
      sortBy === "pnl"
        ? (b.realisedPnl ?? -Infinity) - (a.realisedPnl ?? -Infinity)
        : sortBy === "bought"
          ? b.boughtUsd - a.boughtUsd
          : b.volumeUsd - a.volumeUsd || b.tradesCount - a.tradesCount,
    );
    return out.slice(0, 100);
  }, [traders, knownOnly, followingOnly, stillHolding, sortBy, directory, followedSet, holdersByAddress]);

  const nextSort: Record<typeof sortBy, typeof sortBy> = { volume: "pnl", pnl: "bought", bought: "volume" };
  const sortLabel = sortBy === "volume" ? "Volume" : sortBy === "pnl" ? "PnL" : "Bought";

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: { xs: "8px", md: "0.5rem" },
          px: { xs: "14px", md: "1.125rem" },
          py: { xs: "12px", md: "0.9375rem" },
          borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
        }}
      >
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: { xs: "8px", md: "0.5rem" } }}>
          <PillBtn onClick={() => setSortBy(nextSort[sortBy])}>
            <TuneRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
            Sort: {sortLabel}
          </PillBtn>
          <PillBtn active={knownOnly} onClick={() => setKnownOnly((v) => !v)}>
            <PeopleOutlineRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
            Known
          </PillBtn>
          <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
            Following
          </PillBtn>
          <PillBtn active={stillHolding} onClick={() => setStillHolding((v) => !v)}>
            Still holding
          </PillBtn>
        </Box>
        <Typography sx={{ fontSize: { xs: "12.5px", md: "0.875rem" }, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
          {rows.length} recent wallets
        </Typography>
      </Box>

      {loading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <Box sx={{ p: { xs: "36px 16px", md: "3rem 1.25rem" }, textAlign: "center" }}>
          <Typography sx={{ fontSize: { xs: "14.5px", md: "0.9375rem" }, color: "grey.200" }}>
            {followingOnly
              ? viewer
                ? `None of your followed wallets traded ${code} recently.`
                : "Connect a wallet to filter by wallets you follow."
              : `No recent wallet trades matched these filters for ${code}.`}
          </Typography>
        </Box>
      ) : (
        <>
          {/* Mobile stacked trader cards — Activity / VaultHolders style, zero horizontal scrolling */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", maxHeight: "min(68dvh, 42rem)", overflowY: "auto", overscrollBehaviorY: "contain", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
            {rows.map((t, i) => {
              const holder = holdersByAddress.get(t.address);
              const holdAmt = holder ? holder.balance : null;
              const holdUsd = holder && priceUsd != null ? holder.balance * priceUsd : null;
              const dLabel = directory[t.address]?.label ?? holder?.label ?? null;
              const pnl = computePnlMetrics(holdAmt, t, priceUsd);
              const hasBought = t.boughtUsd > 0;
              const hasSold = t.soldUsd > 0;
              const hasEntry = !!t.avgEntry;
              const isLast = i === rows.length - 1;
              return (
                <Box
                  key={`mt-${t.address}`}
                  onClick={() => {
                    closeNow();
                    onSelectWallet(t.address);
                  }}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    px: "14px",
                    py: "14px",
                    cursor: "pointer",
                    borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                    "&:active": { backgroundColor: "rgba(255,255,255,0.035)" },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0, flex: 1 }}>
                      <MobileRankBadge rank={i + 1} />
                      <ProfileAvatar address={t.address} size="26px" animated={false} />
                      <Typography sx={{ fontSize: "14px", fontWeight: 600, color: dLabel ? "common.black" : "grey.100", minWidth: 0, flex: 1 }} noWrap>
                        {dLabel ?? shortAddress(t.address, 4, 4)}
                      </Typography>
                      <ButtonBase
                        type="button"
                        aria-label="Filter trades by trader"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeNow();
                          onFilterTrades(t.address);
                        }}
                        sx={{ ...MOBILE_ICON_BTN_SX, width: "24px", height: "24px" }}
                      >
                        <FilterAltOutlinedIcon sx={{ fontSize: "13px" }} />
                      </ButtonBase>
                    </Box>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px", flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "14.5px", lineHeight: "18px", fontWeight: 600, color: holdUsd != null && holdUsd > 0 ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {holdUsd != null && holdUsd > 0 ? fmtTableUsd(holdUsd) : "$0.00"}
                      </Typography>
                      {holdUsd != null && holdUsd > 0 && holder?.pct != null && (
                        <Typography component="span" sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "rgba(255,255,255,0.56)", fontVariantNumeric: "tabular-nums" }}>
                          {holder.pct < 0.01 ? "<0.01%" : `${holder.pct.toFixed(2)}%`}
                        </Typography>
                      )}
                    </Box>
                  </Box>

                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                      columnGap: "8px",
                      rowGap: "10px",
                      px: "10px",
                      py: "9px",
                      borderRadius: "12px",
                      backgroundColor: "rgba(255,255,255,0.025)",
                      border: "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>PnL</Typography>
                      <MobilePnl usd={pnl.totalPnlUsd} pct={pnl.totalPnlPct} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Unrealized</Typography>
                      <MobilePnl usd={pnl.unrealizedUsd} pct={pnl.unrealizedPct} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Avg entry</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: hasEntry ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {hasEntry ? fmtPrice(t.avgEntry) : "$0.00"}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Bought</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: hasBought ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {hasBought ? fmtTableUsd(t.boughtUsd) : "$0.00"}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Sold</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: hasSold ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {hasSold ? fmtTableUsd(t.soldUsd) : "$0.00"}
                      </Typography>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>

          {/* Desktop table */}
          <Box onScroll={closeNow} sx={{ ...TABLE_WRAP_SX, display: { xs: "none", md: "block" } }}>
            <table style={{ minWidth: "48rem" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Trader</th>
                <th style={{ textAlign: "left" }}>Holding</th>
                <th style={{ textAlign: "right" }}>PnL</th>
                <th style={{ textAlign: "right" }}>Unrealized</th>
                <th style={{ textAlign: "right" }}>Bought</th>
                <th style={{ textAlign: "right" }}>Sold</th>
                <th style={{ textAlign: "right" }}>Avg entry</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t, i) => {
                const holder = holdersByAddress.get(t.address);
                const holdAmt = holder ? holder.balance : null;
                const holdUsd = holder && priceUsd != null ? holder.balance * priceUsd : null;
                const dLabel = directory[t.address]?.label ?? holder?.label ?? null;
                const pnl = computePnlMetrics(holdAmt, t, priceUsd);
                const hasBought = t.boughtUsd > 0;
                const hasSold = t.soldUsd > 0;
                const hasEntry = !!t.avgEntry;
                return (
                  <tr
                    key={t.address}
                    data-clickable="1"
                    onClick={() => {
                      closeNow();
                      onSelectWallet(t.address);
                    }}
                  >
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                        <button
                          type="button"
                          className="seidar-icon-btn"
                          title="Filter trades by trader"
                          aria-label="Filter trades by trader"
                          onClick={(e) => {
                            e.stopPropagation();
                            closeNow();
                            onFilterTrades(t.address);
                          }}
                        >
                          <FilterAltOutlinedIcon sx={{ fontSize: "1rem" }} />
                        </button>
                        <span
                          data-wallet-anchor
                          className="seidar-wallet-trigger"
                          onMouseEnter={(e) => enterTrigger(e.currentTarget, t)}
                          onMouseLeave={leave}
                        >
                          <span style={{ position: "relative", display: "inline-flex" }}>
                            <ProfileAvatar address={t.address} size="2rem" animated={false} />
                            <span className="seidar-rank-badge">{i + 1}</span>
                          </span>
                          <span className="seidar-wallet-name" data-labeled={dLabel ? "1" : undefined}>
                            {dLabel ?? shortAddress(t.address, 4, 4)}
                          </span>
                        </span>
                      </div>
                    </td>

                    <td>
                      {holdUsd != null && holdUsd > 0 ? (
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4375rem" }}>
                          <span style={{ fontWeight: 600 }}>{fmtTableUsd(holdUsd)}</span>
                          {holder?.pct != null && (
                            <span className="seidar-pct-pill">
                              {holder.pct < 0.01 ? "<0.01%" : `${holder.pct.toFixed(2)}%`}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "#9E9E9E" }}>$0.00</span>
                      )}
                    </td>

                    <td style={{ textAlign: "right" }}>
                      <PnlCell usd={pnl.totalPnlUsd} pct={pnl.totalPnlPct} />
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <PnlCell usd={pnl.unrealizedUsd} pct={pnl.unrealizedPct} />
                    </td>
                    <td style={{ textAlign: "right", color: hasBought ? undefined : "#9E9E9E" }}>
                      {hasBought ? fmtTableUsd(t.boughtUsd) : "$0.00"}
                    </td>
                    <td style={{ textAlign: "right", color: hasSold ? undefined : "#9E9E9E" }}>
                      {hasSold ? fmtTableUsd(t.soldUsd) : "$0.00"}
                    </td>
                    <td style={{ textAlign: "right", color: hasEntry ? undefined : "#9E9E9E" }}>
                      {hasEntry ? fmtPrice(t.avgEntry) : "$0.00"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
        </>
      )}

      <WalletHoverCard
        open={open}
        anchorEl={hover?.el ?? null}
        address={hover?.data.address ?? null}
        label={hover ? directory[hover.data.address]?.label ?? holdersByAddress.get(hover.data.address)?.label ?? null : null}
        holder={hover ? holdersByAddress.get(hover.data.address) ?? null : null}
        trader={hover?.data ?? null}
        priceUsd={priceUsd}
        marketAssets={marketAssets}
        placement="right-start"
        onCardEnter={enterCard}
        onCardLeave={leave}
      />
    </Box>
  );
});

// ---------------------------------------------------------------- Trades

export const TradesTab = memo(function TradesTab({
  code,
  trades,
  tradersByAddress,
  holdersByAddress,
  directory,
  loading,
  supported,
  xlmUsd,
  marketAssets,
  active = true,
  walletFilter,
  onWalletFilter,
  onSelectWallet,
}: {
  code: string;
  trades: Trade[];
  tradersByAddress: Map<string, TraderSummary>;
  holdersByAddress: Map<string, TokenHolder>;
  directory: Record<string, DirEntry>;
  loading: boolean;
  supported: boolean;
  xlmUsd: number | null;
  marketAssets?: MarketAsset[];
  active?: boolean;
  walletFilter: string | null;
  onWalletFilter: (addr: string | null) => void;
  onSelectWallet: (address: string) => void;
}) {
  const { address: viewer } = useWallet();
  const following = useFollowing(viewer);
  const [showFilters, setShowFilters] = useState(false);
  const [sideFilter, setSideFilter] = useState<"all" | "buy" | "sell">("all");
  const [myWalletOnly, setMyWalletOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [minUsd, setMinUsd] = useState<0 | 100 | 1000>(0);
  const [sortAsc, setSortAsc] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const { open, hover, enterTrigger, enterCard, leave, closeNow } = useHoverCard<string>();
  const [scrolledDown, setScrolledDown] = useState(false);
  const scrolledDownRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const latestHeadRef = useRef<string | null>(null);
  const [pendingNew, setPendingNew] = useState(0);

  useEffect(() => {
    if (!active) closeNow();
  }, [active, closeNow]);

  useEffect(() => {
    if (followingOnly && viewer && following.people == null && !following.loading) void following.load();
  }, [followingOnly, viewer, following]);

  useEffect(() => {
    if (!trades.length) return;
    const headId = trades[0].id;
    if (latestHeadRef.current && latestHeadRef.current !== headId && scrolledDown) {
      const prevIdx = trades.findIndex((t) => t.id === latestHeadRef.current);
      if (prevIdx > 0) setPendingNew(prevIdx);
    } else if (!scrolledDown) {
      setPendingNew(0);
    }
    latestHeadRef.current = headId;
  }, [trades, scrolledDown]);

  const followedSet = useMemo(() => new Set((following.people ?? []).map((p) => p.address)), [following.people]);

  const rows = useMemo(() => {
    let list = trades.filter((t) => {
      if (sideFilter !== "all" && t.side !== sideFilter) return false;
      if (walletFilter && t.buyer !== walletFilter && t.seller !== walletFilter) return false;
      if (myWalletOnly && viewer && t.buyer !== viewer && t.seller !== viewer) return false;
      if (followingOnly) {
        const b = t.buyer && followedSet.has(t.buyer);
        const s = t.seller && followedSet.has(t.seller);
        if (!b && !s) return false;
      }
      if (minUsd > 0) {
        const px = tradeUsdPrice(t, xlmUsd);
        const vol = px != null ? t.amount * px : 0;
        if (vol < minUsd) return false;
      }
      return true;
    });
    if (sortAsc) list = [...list].reverse();
    return list.slice(0, 200);
  }, [trades, sideFilter, walletFilter, myWalletOnly, viewer, followingOnly, followedSet, minUsd, xlmUsd, sortAsc]);

  const maxVolUsd = useMemo(() => {
    let m = 0;
    for (const t of rows) {
      const px = tradeUsdPrice(t, xlmUsd);
      if (px != null) m = Math.max(m, t.amount * px);
    }
    return m || 1;
  }, [rows, xlmUsd]);

  const activeFiltersCount =
    (sideFilter !== "all" ? 1 : 0) + (walletFilter ? 1 : 0) + (myWalletOnly ? 1 : 0) + (followingOnly ? 1 : 0) + (minUsd > 0 ? 1 : 0);

  if (!supported) {
    return (
      <Box sx={{ p: { xs: "36px 16px", md: "3rem 1.25rem" }, textAlign: "center" }}>
        <Typography sx={{ fontSize: { xs: "14.5px", md: "0.9375rem" }, color: "grey.200" }}>
          Live DEX trade feed is available for native XLM and issued Stellar assets.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ position: "relative" }}>
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: { xs: "8px", md: "0.5rem" },
          px: { xs: "14px", md: "1.125rem" },
          py: { xs: "12px", md: "0.9375rem" },
          borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
        }}
      >
        <PillBtn active={showFilters || sideFilter !== "all"} onClick={() => setShowFilters((v) => !v)}>
          <TuneRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
          Filters
          {activeFiltersCount > 0 && (
            <Box sx={{ px: "0.4rem", borderRadius: "999rem", backgroundColor: "common.black", color: "common.white", fontSize: { xs: "11.5px", md: "0.75rem" }, fontWeight: 700, lineHeight: 1.4 }}>
              {activeFiltersCount}
            </Box>
          )}
        </PillBtn>

        {viewer && (
          <PillBtn active={myWalletOnly} onClick={() => setMyWalletOnly((v) => !v)}>
            <AccountBalanceWalletOutlinedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
            Wallet
          </PillBtn>
        )}

        <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
          <PeopleOutlineRoundedIcon sx={{ fontSize: { xs: "15px", md: "1rem" } }} />
          Following
        </PillBtn>

        <PillBtn active={minUsd > 0} onClick={() => setMinUsd((v) => (v === 0 ? 100 : v === 100 ? 1000 : 0))}>
          {minUsd === 0 ? "All sizes" : minUsd === 100 ? "≥ $100" : "≥ $1.00k"}
        </PillBtn>

        {walletFilter && (
          <PillBtn active onClick={() => onWalletFilter(null)}>
            {directory[walletFilter]?.label ?? shortAddress(walletFilter, 3, 3)} ×
          </PillBtn>
        )}

        {showFilters && (
          <Box sx={{ display: "flex", alignItems: "center", gap: { xs: "6px", md: "0.375rem" }, ml: { xs: 0, sm: "auto" } }}>
            {(["all", "buy", "sell"] as const).map((s) => (
              <PillBtn key={s} active={sideFilter === s} onClick={() => setSideFilter(s)}>
                {s === "all" ? "All sides" : s === "buy" ? "Buys" : "Sells"}
              </PillBtn>
            ))}
          </Box>
        )}
      </Box>

      {pendingNew > 0 && (
        <Box sx={{ position: "sticky", top: "2.75rem", zIndex: 2, display: "flex", justifyContent: "center", height: 0 }}>
          <ButtonBase
            onClick={() => {
              scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              setPendingNew(0);
            }}
            sx={{
              mt: "0.5rem",
              px: "1rem",
              height: "2.125rem",
              borderRadius: "999rem",
              backgroundColor: "#1C1C1C",
              border: (t) => `0.0625rem solid ${t.palette.overlay.white16}`,
              color: "common.black",
              fontSize: { xs: "13px", md: "0.8125rem" },
              fontWeight: 600,
              boxShadow: "0 0.5rem 1.25rem rgba(0, 0, 0, 0.45)",
            }}
          >
            {pendingNew} new {pendingNew === 1 ? "transaction" : "transactions"}
          </ButtonBase>
        </Box>
      )}

      {loading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <Box sx={{ p: { xs: "36px 16px", md: "3rem 1.25rem" }, textAlign: "center" }}>
          <Typography sx={{ fontSize: { xs: "14.5px", md: "0.9375rem" }, color: "grey.200" }}>
            {followingOnly && !viewer
              ? "Connect a wallet to filter trades by wallets you follow."
              : `No recent ${code} trades match these filters.`}
          </Typography>
        </Box>
      ) : (
        <>
          {/* Mobile stacked trade cards — EarnActivityTable style, zero horizontal scrolling */}
          <Box
            onScroll={(e) => {
              closeNow();
              const top = e.currentTarget.scrollTop;
              const down = top > 60;
              if (down !== scrolledDownRef.current) {
                scrolledDownRef.current = down;
                setScrolledDown(down);
              }
              if (top <= 16 && pendingNew > 0) setPendingNew(0);
            }}
            sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", maxHeight: "min(68dvh, 42rem)", overflowY: "auto", overscrollBehaviorY: "contain", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}
          >
            {rows.map((t, idx) => {
              const isBuy = t.side === "buy";
              const pxUsd = tradeUsdPrice(t, xlmUsd);
              const volUsd = pxUsd != null ? t.amount * pxUsd : null;
              const actor = tradeActor(t);
              const isPool = !!actor && actor.startsWith("pool:");
              const walletActor = actor && !isPool && /^G[A-Z2-7]{55}$/.test(actor) ? actor : null;
              const dLabel = walletActor ? directory[walletActor]?.label ?? holdersByAddress.get(walletActor)?.label ?? null : null;
              const actorLabel = walletActor ? dLabel ?? shortAddress(walletActor, 3, 3) : "AMM Pool";
              const isLast = idx === rows.length - 1;
              return (
                <Box
                  key={`mtr-${t.id}`}
                  onClick={() => {
                    if (!walletActor) return;
                    closeNow();
                    onSelectWallet(walletActor);
                  }}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    px: "14px",
                    py: "14px",
                    cursor: walletActor ? "pointer" : "default",
                    borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                    ...(walletActor && { "&:active": { backgroundColor: "rgba(255,255,255,0.035)" } }),
                  }}
                >
                  {/* Row 1: Rounded Buy/Sell pill + time left, bold signed volume right */}
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                      <Box
                        component="span"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          px: "10px",
                          py: "3px",
                          borderRadius: "9999px",
                          fontSize: "13px",
                          fontWeight: 600,
                          color: isBuy ? "#37AE7F" : "#CE3A3A",
                          backgroundColor: isBuy ? "rgba(55, 174, 127, 0.12)" : "rgba(206, 58, 58, 0.11)",
                        }}
                      >
                        {isBuy ? "+ Buy" : "− Sell"}
                      </Box>
                      <ButtonBase
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowDate((v) => !v);
                        }}
                        sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.60)", fontVariantNumeric: "tabular-nums" }}
                      >
                        {showDate ? fmtDateTime(t.time) : fmtAge(t.time)}
                      </ButtonBase>
                    </Box>
                    <Typography sx={{ fontSize: "15px", lineHeight: "20px", fontWeight: 600, color: isBuy ? "#37AE7F" : "#CE3A3A", fontVariantNumeric: "tabular-nums", flexShrink: 0 }} noWrap>
                      {volUsd != null
                        ? `${isBuy ? "+" : "-"}${volUsd >= 1000 ? `$${volUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `$${volUsd.toFixed(volUsd >= 1 ? 2 : 4)}`}`
                        : `${compactNum(t.amount * t.price)} ${t.counter}`}
                    </Typography>
                  </Box>

                  {/* Row 2: Recessed trade amount strip (matching EarnActivityTable Row 3) */}
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      px: "10px",
                      py: "8px",
                      borderRadius: "12px",
                      backgroundColor: "rgba(255,255,255,0.025)",
                      border: "1px solid rgba(255,255,255,0.06)",
                    }}
                  >
                    <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }} noWrap>
                      {compactNum(t.amount)}{" "}
                      <Box component="span" sx={{ color: "rgba(255,255,255,0.60)", fontWeight: 500 }}>
                        {code}
                      </Box>
                    </Typography>
                    <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.64)", fontVariantNumeric: "tabular-nums" }} noWrap>
                      @ {pxUsd != null ? fmtPrice(pxUsd) : `${t.price.toPrecision(4)} ${t.counter}`}
                    </Typography>
                  </Box>

                  {/* Row 3: 2-column metric strip + explorer & filter buttons */}
                  <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 0.9fr) minmax(0, 1.35fr)", gap: "8px", alignItems: "center" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Price</Typography>
                      <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                        {pxUsd != null ? fmtPrice(pxUsd) : `${t.price.toPrecision(4)} ${t.counter}`}
                      </Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Trader</Typography>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        <Typography sx={{ fontSize: "13px", fontWeight: 600, color: walletActor ? (dLabel ? "common.black" : "grey.100") : "grey.200", minWidth: 0, flex: 1 }} noWrap>
                          {actorLabel}
                        </Typography>
                        {walletActor && (
                          <ButtonBase
                            type="button"
                            aria-label="Filter by trader"
                            onClick={(e) => {
                              e.stopPropagation();
                              onWalletFilter(walletFilter === walletActor ? null : walletActor);
                            }}
                            sx={{
                              ...MOBILE_ICON_BTN_SX,
                              width: "26px",
                              height: "26px",
                              color: walletFilter === walletActor ? "common.black" : "grey.200",
                            }}
                          >
                            <FilterAltOutlinedIcon sx={{ fontSize: "13px" }} />
                          </ButtonBase>
                        )}
                        <Box
                          component="a"
                          href={explorerOp(t.opId)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="View operation on Stellar Expert"
                          onClick={(e) => e.stopPropagation()}
                          sx={{ ...MOBILE_ICON_BTN_SX, width: "26px", height: "26px", color: "#75A5FF" }}
                        >
                          <OpenInNewIcon sx={{ fontSize: "13px" }} />
                        </Box>
                      </Box>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>

          {/* Desktop table */}
          <Box
            ref={scrollRef}
            onScroll={(e) => {
              closeNow();
              const top = e.currentTarget.scrollTop;
              const down = top > 60;
              if (down !== scrolledDownRef.current) {
                scrolledDownRef.current = down;
                setScrolledDown(down);
              }
              if (top <= 16 && pendingNew > 0) setPendingNew(0);
            }}
            sx={{ ...TABLE_WRAP_SX, display: { xs: "none", md: "block" } }}
          >
            <table style={{ minWidth: "42rem" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <button
                      type="button"
                      onClick={() => setShowDate((v) => !v)}
                      style={{ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", padding: 0 }}
                    >
                      {showDate ? "Date" : "Age"}
                    </button>
                    <button
                      type="button"
                      className="seidar-icon-btn"
                      title="Toggle sort order"
                      aria-label="Toggle sort order"
                      onClick={() => setSortAsc((v) => !v)}
                    >
                      <SwapVertRoundedIcon sx={{ fontSize: "0.95rem" }} />
                    </button>
                  </div>
                </th>
                <th style={{ textAlign: "left" }}>Type</th>
                <th style={{ textAlign: "right" }}>Price</th>
                <th style={{ textAlign: "right" }}>{code}</th>
                <th style={{ textAlign: "right" }}>Volume</th>
                <th style={{ textAlign: "right" }}>Trader</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const isBuy = t.side === "buy";
                const pxUsd = tradeUsdPrice(t, xlmUsd);
                const volUsd = pxUsd != null ? t.amount * pxUsd : null;
                const fillPct = volUsd != null ? Math.min(100, (volUsd / maxVolUsd) * 100) : 0;
                const actor = tradeActor(t);
                const isPool = !!actor && actor.startsWith("pool:");
                const walletActor = actor && !isPool && /^G[A-Z2-7]{55}$/.test(actor) ? actor : null;
                const dLabel = walletActor ? directory[walletActor]?.label ?? holdersByAddress.get(walletActor)?.label ?? null : null;
                const actorLabel = walletActor ? dLabel ?? shortAddress(walletActor, 3, 3) : "AMM Pool";

                return (
                  <tr
                    key={t.id}
                    data-clickable={walletActor ? "1" : undefined}
                    onClick={() => {
                      if (!walletActor) return;
                      closeNow();
                      onSelectWallet(walletActor);
                    }}
                  >
                    <td style={{ color: "#9E9E9E" }}>
                      {showDate ? fmtDateTime(t.time) : fmtAge(t.time)}
                    </td>

                    <td>
                      <span className="seidar-side-badge" data-side={isBuy ? "buy" : "sell"}>
                        {isBuy ? "Buy" : "Sell"}
                      </span>
                    </td>

                    <td style={{ textAlign: "right" }}>
                      {pxUsd != null ? fmtPrice(pxUsd) : `${t.price.toPrecision(4)} ${t.counter}`}
                    </td>

                    <td style={{ textAlign: "right", color: "#F5F5F5" }}>
                      {compactNum(t.amount)}
                    </td>

                    <td style={{ textAlign: "right", fontWeight: 600, color: isBuy ? UP : DOWN, position: "relative" }}>
                      {volUsd != null && fillPct > 2 && (
                        <span
                          style={{
                            position: "absolute",
                            top: "0.25rem",
                            bottom: "0.25rem",
                            right: 0,
                            width: `${fillPct}%`,
                            backgroundColor: isBuy ? "rgba(1, 186, 100, 0.12)" : "rgba(255, 45, 85, 0.12)",
                            pointerEvents: "none",
                          }}
                        />
                      )}
                      <span style={{ position: "relative" }}>
                        {volUsd != null
                          ? volUsd >= 1000
                            ? `$${volUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                            : `$${volUsd.toFixed(volUsd >= 1 ? 2 : 4)}`
                          : `${compactNum(t.amount * t.price)} ${t.counter}`}
                      </span>
                    </td>

                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4375rem", justifyContent: "flex-end" }}>
                        {walletActor ? (
                          <span
                            data-wallet-anchor
                            className="seidar-wallet-trigger"
                            onMouseEnter={(e) => enterTrigger(e.currentTarget, walletActor)}
                            onMouseLeave={leave}
                          >
                            <span className="seidar-wallet-name" data-labeled={dLabel ? "1" : undefined}>
                              {actorLabel}
                            </span>
                          </span>
                        ) : (
                          <span style={{ color: "#9E9E9E" }}>{actorLabel}</span>
                        )}
                        {walletActor && (
                          <button
                            type="button"
                            className="seidar-icon-btn"
                            title="Filter by trader"
                            aria-label="Filter by trader"
                            data-active={walletFilter === walletActor ? "1" : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              onWalletFilter(walletFilter === walletActor ? null : walletActor);
                            }}
                          >
                            <FilterAltOutlinedIcon sx={{ fontSize: "0.95rem" }} />
                          </button>
                        )}
                        <a
                          className="seidar-icon-btn"
                          href={explorerOp(t.opId)}
                          target="_blank"
                          rel="noreferrer"
                          title="View operation on Stellar Expert"
                          aria-label="View operation on Stellar Expert"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <OpenInNewIcon sx={{ fontSize: "0.95rem" }} />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Box>
        </>
      )}

      <WalletHoverCard
        open={open}
        anchorEl={hover?.el ?? null}
        address={hover?.data ?? null}
        label={hover ? directory[hover.data]?.label ?? holdersByAddress.get(hover.data)?.label ?? null : null}
        holder={hover ? holdersByAddress.get(hover.data) ?? null : null}
        trader={hover ? tradersByAddress.get(hover.data) ?? null : null}
        priceUsd={xlmUsd != null && trades[0] ? tradeUsdPrice(trades[0], xlmUsd) : null}
        marketAssets={marketAssets}
        placement="left-start"
        onCardEnter={enterCard}
        onCardLeave={leave}
      />
    </Box>
  );
});

// ---------------------------------------------------------------- My Orders

type HorizonOffer = {
  id: string;
  selling: { asset_type: string; asset_code?: string; asset_issuer?: string };
  buying: { asset_type: string; asset_code?: string; asset_issuer?: string };
  amount: string;
  price: string;
  last_modified_time?: string;
};

function matchesOfferAsset(
  side: { asset_type: string; asset_code?: string; asset_issuer?: string },
  code: string,
  issuer: string | null,
) {
  if (!issuer && code === "XLM") return side.asset_type === "native";
  return side.asset_code === code && (side.asset_issuer ?? null) === issuer;
}

export const MyOrdersTab = memo(function MyOrdersTab({
  code,
  issuer,
  contract,
}: {
  code: string;
  issuer: string | null;
  contract: string | null;
}) {
  const { address, isConnected } = useWallet();
  const router = useRouter();
  const [offers, setOffers] = useState<HorizonOffer[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isConnected || !address || contract) {
      setOffers([]);
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    fetch(`${HORIZON}/accounts/${address}/offers?limit=100`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { _embedded?: { records?: HorizonOffer[] } } | null) => {
        if (!live) return;
        const recs = j?._embedded?.records ?? [];
        setOffers(recs.filter((o) => matchesOfferAsset(o.selling, code, issuer) || matchesOfferAsset(o.buying, code, issuer)));
      })
      .catch(() => live && setOffers([]))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [isConnected, address, code, issuer, contract]);

  if (!isConnected) {
    return (
      <Box sx={{ p: { xs: "32px 16px", md: "2.5rem 1.25rem" }, display: "flex", flexDirection: "column", alignItems: "center", gap: "1rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: { xs: "16px", md: "1.0625rem" }, fontWeight: 700, color: "common.black" }}>My Orders</Typography>
        <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>
          Connect a wallet to see your open Stellar DEX limit offers for {code}.
        </Typography>
        <ConnectWalletButton />
      </Box>
    );
  }

  if (loading) return <TableSkeleton rows={4} />;

  if (!offers.length) {
    return (
      <Box sx={{ p: { xs: "36px 16px", md: "3rem 1.25rem" }, display: "flex", flexDirection: "column", alignItems: "center", gap: "0.875rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: { xs: "16px", md: "1.0625rem" }, fontWeight: 700, color: "common.black" }}>No open orders for {code}</Typography>
        <Typography sx={{ fontSize: { xs: "14px", md: "0.9375rem" }, color: "grey.200" }}>
          You don&apos;t have active Stellar DEX offers involving {code} right now.
        </Typography>
        <PillBtn onClick={() => router.push("/trade")}>Open Swap</PillBtn>
      </Box>
    );
  }

  return (
    <>
      {/* Mobile stacked order cards — Activity card style, zero horizontal scrolling */}
      <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", maxHeight: "min(68dvh, 42rem)", overflowY: "auto", overscrollBehaviorY: "contain", scrollbarWidth: "none", "&::-webkit-scrollbar": { display: "none" } }}>
        {offers.map((o, idx) => {
          const isBuy = matchesOfferAsset(o.buying, code, issuer);
          const sellCode = o.selling.asset_type === "native" ? "XLM" : (o.selling.asset_code ?? "Asset");
          const buyCode = o.buying.asset_type === "native" ? "XLM" : (o.buying.asset_code ?? "Asset");
          const amt = Number(o.amount);
          const px = Number(o.price);
          const tokenAmt = isBuy && px > 0 ? amt * px : amt;
          const isLast = idx === offers.length - 1;
          return (
            <Box
              key={`mo-${o.id}`}
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                px: "14px",
                py: "14px",
                borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <Box
                    component="span"
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      px: "10px",
                      py: "3px",
                      borderRadius: "9999px",
                      fontSize: "13px",
                      fontWeight: 600,
                      color: isBuy ? "#37AE7F" : "#CE3A3A",
                      backgroundColor: isBuy ? "rgba(55, 174, 127, 0.12)" : "rgba(206, 58, 58, 0.11)",
                    }}
                  >
                    {isBuy ? "+ Buy" : "− Sell"}
                  </Box>
                  <Typography sx={{ fontSize: "14.5px", fontWeight: 600, color: "common.black" }}>
                    {code} / {isBuy ? sellCode : buyCode}
                  </Typography>
                </Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <Typography sx={{ fontSize: "12.5px", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    {o.last_modified_time ? fmtAge(Date.parse(o.last_modified_time)) : "—"}
                  </Typography>
                  <Box
                    component="a"
                    href={explorerAccount(address!)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View account offers on Stellar Expert"
                    sx={{ ...MOBILE_ICON_BTN_SX, color: "#75A5FF" }}
                  >
                    <OpenInNewIcon sx={{ fontSize: "13px" }} />
                  </Box>
                </Box>
              </Box>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: "10px",
                  px: "10px",
                  py: "9px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(255,255,255,0.025)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Amount</Typography>
                  <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                    {Number.isFinite(tokenAmt) ? `${compactNum(tokenAmt)} ${code}` : "—"}
                  </Typography>
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={MOBILE_CARD_LABEL_SX} noWrap>Offer Price</Typography>
                  <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                    {Number.isFinite(px) && px > 0 ? `${(isBuy ? 1 / px : px).toPrecision(4)} ${isBuy ? sellCode : buyCode}` : "—"}
                  </Typography>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>

      {/* Desktop table */}
      <Box sx={{ ...TABLE_WRAP_SX, display: { xs: "none", md: "block" } }}>
        <table style={{ minWidth: "38rem" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Side</th>
            <th style={{ textAlign: "left" }}>Pair</th>
            <th style={{ textAlign: "right" }}>Amount</th>
            <th style={{ textAlign: "right" }}>Offer Price</th>
            <th style={{ textAlign: "right" }}>Updated</th>
            <th style={{ textAlign: "right" }}>Offer</th>
          </tr>
        </thead>
        <tbody>
          {offers.map((o) => {
            const isBuy = matchesOfferAsset(o.buying, code, issuer);
            const sellCode = o.selling.asset_type === "native" ? "XLM" : (o.selling.asset_code ?? "Asset");
            const buyCode = o.buying.asset_type === "native" ? "XLM" : (o.buying.asset_code ?? "Asset");
            const amt = Number(o.amount);
            const px = Number(o.price);
            const tokenAmt = isBuy && px > 0 ? amt * px : amt;
            return (
              <tr key={o.id}>
                <td>
                  <span className="seidar-side-badge" data-side={isBuy ? "buy" : "sell"}>
                    {isBuy ? "Buy" : "Sell"}
                  </span>
                </td>
                <td>
                  {code} / {isBuy ? sellCode : buyCode}
                </td>
                <td style={{ textAlign: "right" }}>
                  {Number.isFinite(tokenAmt) ? `${compactNum(tokenAmt)} ${code}` : "—"}
                </td>
                <td style={{ textAlign: "right" }}>
                  {Number.isFinite(px) && px > 0 ? `${(isBuy ? 1 / px : px).toPrecision(4)} ${isBuy ? sellCode : buyCode}` : "—"}
                </td>
                <td style={{ textAlign: "right", color: "#9E9E9E" }}>
                  {o.last_modified_time ? fmtAge(Date.parse(o.last_modified_time)) : "—"}
                </td>
                <td style={{ textAlign: "right" }}>
                  <a
                    className="seidar-icon-btn"
                    href={explorerAccount(address!)}
                    target="_blank"
                    rel="noreferrer"
                    title="View account offers on Stellar Expert"
                    aria-label="View account offers on Stellar Expert"
                  >
                    <OpenInNewIcon sx={{ fontSize: "0.95rem" }} />
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Box>
    </>
  );
});
