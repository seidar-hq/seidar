"use client";

// Token page activity tabs under the chart: Holders, Traders, Trades, and My Orders.
// Uses live Stellar Index top holders + Stellar Expert directory labels, Horizon DEX trades,
// Horizon account offers, and Seidar wallet follow state.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Popover from "@mui/material/Popover";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import FavoriteBorderRoundedIcon from "@mui/icons-material/FavoriteBorderRounded";
import FavoriteRoundedIcon from "@mui/icons-material/FavoriteRounded";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import PeopleOutlineRoundedIcon from "@mui/icons-material/PeopleOutlineRounded";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import ConnectWalletButton from "@/components/common/ConnectWalletButton";
import Shimmer from "@/components/common/Shimmer";
import { compactNum, compactUsd } from "@/components/market/marketData";
import Avatar from "@/components/portfolio/Avatar";
import { apiJson } from "@/lib/api";
import { useFollow, useFollowing } from "@/lib/follows";
import { shortAddress } from "@/lib/format";
import { useShared } from "@/lib/useShared";
import { useWallet } from "@/wallet/WalletContext";
import { aggregateTraders, tradeActor, tradeUsdPrice, type Trade, type TraderSummary } from "./useTrades";

const HORIZON = "https://horizon.stellar.org";
const UP = "#01BA64";
const DOWN = "#FF2D55";

export type TokenHolder = {
  rank: number;
  address: string;
  balance: number;
  pct: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
};

type HoldersResp = {
  ok?: boolean;
  holderCount?: number | null;
  totalSupply?: number | null;
  holders?: TokenHolder[];
};

type DirEntry = { label: string | null; domain: string | null; tags: string[] };
type DirResp = { ok?: boolean; directory?: Record<string, DirEntry> };

export function fmtPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (v >= 1) return `$${v.toFixed(4).replace(/\.?0+$/, "")}`;
  if (v >= 0.0001) return `$${v.toFixed(5).replace(/(\.\d{4,})0+$/, "$1")}`;
  return `$${v.toPrecision(3)}`;
}

function fmtAge(t: number): string {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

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

/** Shared top holders fetch (cached 5m on client, 10m SWR on API). */
export function useAssetHolders(code: string, issuer: string | null, contract: string | null) {
  const assetParam = useMemo(() => {
    if (code === "XLM" && !issuer && !contract) return "native";
    if (contract) return contract;
    if (issuer) return `${code}-${issuer}`;
    return null;
  }, [code, issuer, contract]);

  const { value, loading } = useShared<HoldersResp | null>(
    assetParam ? `asset:holders:${assetParam}` : null,
    () => apiJson<HoldersResp>(`/api/asset/holders?asset=${encodeURIComponent(assetParam!)}`),
    5 * 60_000,
  );

  return {
    holders: value?.holders ?? [],
    holderCount: value?.holderCount ?? null,
    totalSupply: value?.totalSupply ?? null,
    loading: loading && !value,
  };
}

/** Batch directory labels for wallets seen in Trades / Traders. */
function useDirectoryMap(addresses: string[]) {
  const keyList = useMemo(() => [...new Set(addresses.filter((a) => /^G[A-Z2-7]{55}$/.test(a)))].slice(0, 60).sort(), [addresses]);
  const key = keyList.length ? `dir:${keyList.slice(0, 8).join(",")}:${keyList.length}` : null;
  const { value } = useShared<DirResp | null>(
    key,
    () => apiJson<DirResp>(`/api/discover/directory?addresses=${encodeURIComponent(keyList.join(","))}`),
    10 * 60_000,
  );
  return value?.directory ?? {};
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
      gap: "0.375rem",
      px: "0.75rem",
      height: "2rem",
      borderRadius: "999rem",
      fontSize: "0.8125rem",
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

function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Box sx={{ p: "1rem", display: "grid", gap: "0.625rem" }}>
      {Array.from({ length: rows }, (_, i) => (
        <Shimmer key={i} on width="100%" height="2.25rem" />
      ))}
    </Box>
  );
}

/** Hover/click popover card for a holder or trader wallet, with live Follow wiring. */
function WalletPopover({
  anchorEl,
  address,
  label,
  holder,
  trader,
  priceUsd,
  onClose,
  onFilterWallet,
}: {
  anchorEl: HTMLElement | null;
  address: string | null;
  label?: string | null;
  holder?: TokenHolder | null;
  trader?: TraderSummary | null;
  priceUsd: number | null;
  onClose: () => void;
  onFilterWallet?: (address: string) => void;
}) {
  const router = useRouter();
  const follow = useFollow(address);
  const holdUsd = holder && priceUsd != null ? holder.balance * priceUsd : null;

  return (
    <Popover
      open={!!(anchorEl && address)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
      transformOrigin={{ vertical: "top", horizontal: "left" }}
      slotProps={{
        paper: {
          sx: {
            mt: "0.375rem",
            width: "19.5rem",
            p: "1rem",
            borderRadius: "0.875rem",
            backgroundColor: "#1F1F1F",
            border: (t) => `0.0625rem solid ${t.palette.overlay.white15}`,
            boxShadow: "0 1rem 2.5rem rgba(0, 0, 0, 0.55)",
          },
        },
      }}
    >
      {address && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.625rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", minWidth: 0 }}>
              <Avatar address={address} size="2.125rem" />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }} noWrap>
                  {label ?? shortAddress(address, 4, 4)}
                </Typography>
                {label && (
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontFamily: "ui-monospace, monospace" }} noWrap>
                    {shortAddress(address, 4, 4)}
                  </Typography>
                )}
              </Box>
            </Box>
            <PillBtn active={follow.isFollowing} onClick={() => void follow.toggle()}>
              {follow.isFollowing ? (
                <FavoriteRoundedIcon sx={{ fontSize: "0.95rem", color: UP }} />
              ) : (
                <FavoriteBorderRoundedIcon sx={{ fontSize: "0.95rem" }} />
              )}
              {follow.busy ? "…" : follow.isFollowing ? "Following" : "Follow"}
            </PillBtn>
          </Box>

          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", p: "0.75rem", borderRadius: "0.75rem", backgroundColor: "overlay.white04", border: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
            <Box>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Holdings</Typography>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {holdUsd != null ? compactUsd(holdUsd) : holder ? compactNum(holder.balance) : "—"}
              </Typography>
              {holder?.pct != null && (
                <Typography sx={{ fontSize: "0.7rem", color: "grey.200" }}>{holder.pct < 0.01 ? "<0.01%" : `${holder.pct.toFixed(2)}%`} of supply</Typography>
              )}
            </Box>
            <Box>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Realised PnL</Typography>
              <Typography
                sx={{
                  fontSize: "0.9375rem",
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  color: trader?.realisedPnl == null ? "grey.200" : trader.realisedPnl >= 0 ? UP : DOWN,
                }}
              >
                {trader?.realisedPnl == null ? "—" : `${trader.realisedPnl >= 0 ? "+" : "−"}${compactUsd(Math.abs(trader.realisedPnl))}`}
              </Typography>
            </Box>
            <Box>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Recent Bought</Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {trader && trader.boughtUsd > 0 ? compactUsd(trader.boughtUsd) : "—"}
              </Typography>
            </Box>
            <Box>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Avg Entry</Typography>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {fmtPrice(trader?.avgEntry)}
              </Typography>
            </Box>
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", justifyContent: "space-between" }}>
            {onFilterWallet && (
              <PillBtn
                onClick={() => {
                  onFilterWallet(address);
                  onClose();
                }}
              >
                <FilterAltOutlinedIcon sx={{ fontSize: "0.95rem" }} />
                Filter trades
              </PillBtn>
            )}
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", ml: "auto" }}>
              <PillBtn
                onClick={() => {
                  onClose();
                  router.push(`/discover?wallet=${encodeURIComponent(address)}`);
                }}
              >
                Profile
              </PillBtn>
              <Tooltip title="View on Stellar Expert" arrow>
                <IconButton
                  component="a"
                  href={explorerAccount(address)}
                  target="_blank"
                  rel="noreferrer"
                  size="small"
                  sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}
                >
                  <OpenInNewIcon sx={{ fontSize: "1rem" }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </Box>
      )}
    </Popover>
  );
}

const headCellSx = {
  fontSize: "0.75rem",
  fontWeight: 500,
  color: "grey.200",
  py: "0.625rem",
  px: "0.75rem",
  whiteSpace: "nowrap",
  borderBottom: (t: { palette: { overlay: { white08: string } } }) => `0.0625rem solid ${t.palette.overlay.white08}`,
};

const bodyCellSx = {
  py: "0.625rem",
  px: "0.75rem",
  fontSize: "0.8125rem",
  color: "common.black",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
  borderBottom: (t: { palette: { overlay: { white08: string } } }) => `0.0625rem solid ${t.palette.overlay.white08}`,
};

// ---------------------------------------------------------------- Holders

export function HoldersTab({
  code,
  holders,
  holderCount,
  totalSupply,
  marketSupply,
  loading,
  priceUsd,
  tradersByAddress,
  onFilterTrades,
}: {
  code: string;
  holders: TokenHolder[];
  holderCount: number | null;
  totalSupply: number | null;
  marketSupply: number | null;
  loading: boolean;
  priceUsd: number | null;
  tradersByAddress: Map<string, TraderSummary>;
  onFilterTrades: (address: string) => void;
}) {
  const { address: viewer } = useWallet();
  const following = useFollowing(viewer);
  const [knownOnly, setKnownOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [pop, setPop] = useState<{ el: HTMLElement; h: TokenHolder } | null>(null);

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
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.625rem", px: "1rem", py: "0.875rem" }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
          <PillBtn active={!knownOnly && !followingOnly} onClick={() => { setKnownOnly(false); setFollowingOnly(false); }}>
            <TuneRoundedIcon sx={{ fontSize: "0.95rem" }} />
            All
          </PillBtn>
          <PillBtn active={knownOnly} onClick={() => setKnownOnly((v) => !v)}>
            <PeopleOutlineRoundedIcon sx={{ fontSize: "0.95rem" }} />
            Known
          </PillBtn>
          <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
            Following
          </PillBtn>
        </Box>
        {holderCount != null && (
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {holderCount.toLocaleString()} funded holders
          </Typography>
        )}
      </Box>

      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1rem", px: "1rem", py: "0.5rem", borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}`, backgroundColor: "overlay.white02" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "common.black" }}>Top 100</Typography>
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
          Holding{" "}
          <Box component="span" sx={{ color: "common.black", fontWeight: 600 }}>
            {top100Pct != null ? `${top100Pct.toFixed(2)}%` : "—"}
          </Box>
        </Typography>
      </Box>

      {loading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <Box sx={{ p: "2.5rem 1rem", textAlign: "center" }}>
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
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
        <Box sx={{ overflowX: "auto", maxHeight: "26rem", overflowY: "auto" }}>
          <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "40rem" }}>
            <Box component="thead" sx={{ position: "sticky", top: 0, zIndex: 1, backgroundColor: "surfaceBg.section" }}>
              <Box component="tr">
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Holder</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Holding</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>PnL</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Bought</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Avg entry</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {rows.map((h) => {
                const usd = priceUsd != null ? h.balance * priceUsd : null;
                const pct = h.pct ?? (supplyDenom && supplyDenom > 0 ? (h.balance / supplyDenom) * 100 : null);
                const barPct = maxBal > 0 ? Math.max(4, Math.min(100, (h.balance / maxBal) * 100)) : 0;
                const tInfo = tradersByAddress.get(h.address);
                return (
                  <Box
                    component="tr"
                    key={h.address}
                    sx={{ "&:hover": { backgroundColor: "overlay.white04" }, transition: "background-color 120ms ease" }}
                  >
                    <Box component="td" sx={bodyCellSx}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <Tooltip title="Filter trades by holder" arrow>
                          <IconButton size="small" onClick={() => onFilterTrades(h.address)} sx={{ color: "grey.200", p: "0.2rem", "&:hover": { color: "common.black" } }}>
                            <FilterAltOutlinedIcon sx={{ fontSize: "0.9rem" }} />
                          </IconButton>
                        </Tooltip>
                        <Box sx={{ position: "relative", display: "inline-flex" }}>
                          <Avatar address={h.address} size="1.75rem" />
                          <Box
                            sx={{
                              position: "absolute",
                              bottom: -2,
                              right: -4,
                              px: "0.25rem",
                              borderRadius: "999rem",
                              backgroundColor: "#262626",
                              border: "1px solid rgba(255,255,255,0.14)",
                              fontSize: "0.5625rem",
                              fontWeight: 700,
                              lineHeight: 1.3,
                              color: "common.black",
                            }}
                          >
                            {h.rank}
                          </Box>
                        </Box>
                        <ButtonBase
                          onClick={(e) => setPop({ el: e.currentTarget, h })}
                          sx={{
                            fontSize: "0.8125rem",
                            fontWeight: 600,
                            color: h.label ? "common.black" : "grey.100",
                            borderBottom: "1px dotted rgba(255,255,255,0.22)",
                            "&:hover": { color: "common.black" },
                          }}
                        >
                          {h.label ?? shortAddress(h.address, 4, 4)}
                        </ButtonBase>
                      </Box>
                    </Box>

                    <Box component="td" sx={bodyCellSx}>
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: "8.5rem" }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                            {usd != null ? compactUsd(usd) : `${compactNum(h.balance)} ${code}`}
                          </Typography>
                          {pct != null && (
                            <Box sx={{ px: "0.375rem", py: "0.0625rem", borderRadius: "999rem", backgroundColor: "overlay.white08", fontSize: "0.6875rem", color: "grey.200" }}>
                              {pct < 0.01 ? "<0.01%" : `${pct.toFixed(2)}%`}
                            </Box>
                          )}
                        </Box>
                        <Box sx={{ width: "6.5rem", height: "0.1875rem", borderRadius: "999rem", backgroundColor: "overlay.white08", overflow: "hidden" }}>
                          <Box sx={{ width: `${barPct}%`, height: "100%", borderRadius: "999rem", backgroundColor: "rgba(255, 255, 255, 0.55)" }} />
                        </Box>
                      </Box>
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: tInfo?.realisedPnl == null ? "grey.200" : tInfo.realisedPnl >= 0 ? UP : DOWN }}>
                      {tInfo?.realisedPnl == null ? "—" : `${tInfo.realisedPnl >= 0 ? "+" : "−"}${compactUsd(Math.abs(tInfo.realisedPnl))}`}
                    </Box>
                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: tInfo && tInfo.boughtUsd > 0 ? "common.black" : "grey.200" }}>
                      {tInfo && tInfo.boughtUsd > 0 ? compactUsd(tInfo.boughtUsd) : "—"}
                    </Box>
                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: tInfo?.avgEntry ? "common.black" : "grey.200" }}>
                      {fmtPrice(tInfo?.avgEntry)}
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      <WalletPopover
        anchorEl={pop?.el ?? null}
        address={pop?.h.address ?? null}
        label={pop?.h.label}
        holder={pop?.h ?? null}
        trader={pop ? tradersByAddress.get(pop.h.address) ?? null : null}
        priceUsd={priceUsd}
        onClose={() => setPop(null)}
        onFilterWallet={onFilterTrades}
      />
    </Box>
  );
}

// ---------------------------------------------------------------- Traders

export function TradersTab({
  code,
  traders,
  holdersByAddress,
  loading,
  priceUsd,
  onFilterTrades,
}: {
  code: string;
  traders: TraderSummary[];
  holdersByAddress: Map<string, TokenHolder>;
  loading: boolean;
  priceUsd: number | null;
  onFilterTrades: (address: string) => void;
}) {
  const { address: viewer } = useWallet();
  const following = useFollowing(viewer);
  const [sortBy, setSortBy] = useState<"volume" | "pnl" | "bought">("volume");
  const [knownOnly, setKnownOnly] = useState(false);
  const [followingOnly, setFollowingOnly] = useState(false);
  const [stillHolding, setStillHolding] = useState(false);
  const [pop, setPop] = useState<{ el: HTMLElement; t: TraderSummary } | null>(null);

  useEffect(() => {
    if (followingOnly && viewer && following.people == null && !following.loading) void following.load();
  }, [followingOnly, viewer, following]);

  const followedSet = useMemo(() => new Set((following.people ?? []).map((p) => p.address)), [following.people]);
  const dir = useDirectoryMap(traders.map((t) => t.address));

  const rows = useMemo(() => {
    let out = [...traders];
    if (knownOnly) out = out.filter((t) => !!(dir[t.address]?.label || dir[t.address]?.domain));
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
  }, [traders, knownOnly, followingOnly, stillHolding, sortBy, dir, followedSet, holdersByAddress]);

  const nextSort: Record<typeof sortBy, typeof sortBy> = { volume: "pnl", pnl: "bought", bought: "volume" };
  const sortLabel = sortBy === "volume" ? "Volume" : sortBy === "pnl" ? "PnL" : "Bought";

  return (
    <Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", px: "1rem", py: "0.875rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
          <PillBtn onClick={() => setSortBy(nextSort[sortBy])}>
            <TuneRoundedIcon sx={{ fontSize: "0.95rem" }} />
            Sort: {sortLabel}
          </PillBtn>
          <PillBtn active={knownOnly} onClick={() => setKnownOnly((v) => !v)}>
            <PeopleOutlineRoundedIcon sx={{ fontSize: "0.95rem" }} />
            Known
          </PillBtn>
          <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
            Following
          </PillBtn>
          <PillBtn active={stillHolding} onClick={() => setStillHolding((v) => !v)}>
            Still holding
          </PillBtn>
        </Box>
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
          {rows.length} recent wallets
        </Typography>
      </Box>

      {loading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <Box sx={{ p: "2.5rem 1rem", textAlign: "center" }}>
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
            {followingOnly
              ? viewer
                ? `None of your followed wallets traded ${code} recently.`
                : "Connect a wallet to filter by wallets you follow."
              : `No recent wallet trades matched these filters for ${code}.`}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ overflowX: "auto", maxHeight: "26rem", overflowY: "auto" }}>
          <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "42rem" }}>
            <Box component="thead" sx={{ position: "sticky", top: 0, zIndex: 1, backgroundColor: "surfaceBg.section" }}>
              <Box component="tr">
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Trader</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Holding</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Realised PnL</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Bought</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Sold</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Avg entry</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {rows.map((t, i) => {
                const holder = holdersByAddress.get(t.address);
                const holdUsd = holder && priceUsd != null ? holder.balance * priceUsd : null;
                const dLabel = dir[t.address]?.label ?? holder?.label ?? null;
                return (
                  <Box
                    component="tr"
                    key={t.address}
                    sx={{ "&:hover": { backgroundColor: "overlay.white04" }, transition: "background-color 120ms ease" }}
                  >
                    <Box component="td" sx={bodyCellSx}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <Tooltip title="Filter trades by trader" arrow>
                          <IconButton size="small" onClick={() => onFilterTrades(t.address)} sx={{ color: "grey.200", p: "0.2rem", "&:hover": { color: "common.black" } }}>
                            <FilterAltOutlinedIcon sx={{ fontSize: "0.9rem" }} />
                          </IconButton>
                        </Tooltip>
                        <Box sx={{ position: "relative", display: "inline-flex" }}>
                          <Avatar address={t.address} size="1.75rem" />
                          <Box
                            sx={{
                              position: "absolute",
                              bottom: -2,
                              right: -4,
                              px: "0.25rem",
                              borderRadius: "999rem",
                              backgroundColor: "#262626",
                              border: "1px solid rgba(255,255,255,0.14)",
                              fontSize: "0.5625rem",
                              fontWeight: 700,
                              lineHeight: 1.3,
                              color: "common.black",
                            }}
                          >
                            {i + 1}
                          </Box>
                        </Box>
                        <ButtonBase
                          onClick={(e) => setPop({ el: e.currentTarget, t })}
                          sx={{
                            fontSize: "0.8125rem",
                            fontWeight: 600,
                            color: dLabel ? "common.black" : "grey.100",
                            borderBottom: "1px dotted rgba(255,255,255,0.22)",
                            "&:hover": { color: "common.black" },
                          }}
                        >
                          {dLabel ?? shortAddress(t.address, 4, 4)}
                        </ButtonBase>
                      </Box>
                    </Box>

                    <Box component="td" sx={bodyCellSx}>
                      {holdUsd != null ? (
                        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>{compactUsd(holdUsd)}</Typography>
                          {holder?.pct != null && (
                            <Box sx={{ px: "0.35rem", py: "0.05rem", borderRadius: "999rem", backgroundColor: "overlay.white08", fontSize: "0.6875rem", color: "grey.200" }}>
                              {holder.pct < 0.01 ? "<0.01%" : `${holder.pct.toFixed(2)}%`}
                            </Box>
                          )}
                        </Box>
                      ) : (
                        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>—</Typography>
                      )}
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                      {t.realisedPnl != null ? (
                        <Box>
                          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: t.realisedPnl >= 0 ? UP : DOWN }}>
                            {t.realisedPnl >= 0 ? "+" : "−"}
                            {compactUsd(Math.abs(t.realisedPnl))}
                          </Typography>
                          {t.realisedPct != null && (
                            <Typography sx={{ fontSize: "0.6875rem", color: t.realisedPnl >= 0 ? UP : DOWN }}>
                              {t.realisedPct >= 0 ? "▲" : "▼"} {Math.abs(t.realisedPct).toFixed(2)}%
                            </Typography>
                          )}
                        </Box>
                      ) : (
                        <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>—</Typography>
                      )}
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                      {t.boughtUsd > 0 ? compactUsd(t.boughtUsd) : "—"}
                    </Box>
                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                      {t.soldUsd > 0 ? compactUsd(t.soldUsd) : "—"}
                    </Box>
                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: t.avgEntry ? "common.black" : "grey.200" }}>
                      {fmtPrice(t.avgEntry)}
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      <WalletPopover
        anchorEl={pop?.el ?? null}
        address={pop?.t.address ?? null}
        label={pop ? dir[pop.t.address]?.label ?? holdersByAddress.get(pop.t.address)?.label ?? null : null}
        holder={pop ? holdersByAddress.get(pop.t.address) ?? null : null}
        trader={pop?.t ?? null}
        priceUsd={priceUsd}
        onClose={() => setPop(null)}
        onFilterWallet={onFilterTrades}
      />
    </Box>
  );
}

// ---------------------------------------------------------------- Trades

export function TradesTab({
  code,
  trades,
  loading,
  supported,
  xlmUsd,
  holdersByAddress,
  walletFilter,
  onWalletFilter,
}: {
  code: string;
  trades: Trade[];
  loading: boolean;
  supported: boolean;
  xlmUsd: number | null;
  holdersByAddress: Map<string, TokenHolder>;
  walletFilter: string | null;
  onWalletFilter: (addr: string | null) => void;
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
  const [pop, setPop] = useState<{ el: HTMLElement; addr: string } | null>(null);
  const [scrolledDown, setScrolledDown] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const latestHeadRef = useRef<string | null>(null);
  const [pendingNew, setPendingNew] = useState(0);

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
  const actorAddrs = useMemo(() => trades.slice(0, 120).map(tradeActor).filter((a): a is string => !!a && /^G[A-Z2-7]{55}$/.test(a)), [trades]);
  const dir = useDirectoryMap(actorAddrs);
  const tradersMap = useMemo(() => new Map(aggregateTraders(trades, xlmUsd).map((t) => [t.address, t])), [trades, xlmUsd]);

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

  const activeFiltersCount = (sideFilter !== "all" ? 1 : 0) + (walletFilter ? 1 : 0) + (myWalletOnly ? 1 : 0) + (followingOnly ? 1 : 0) + (minUsd > 0 ? 1 : 0);

  if (!supported) {
    return (
      <Box sx={{ p: "2.5rem 1rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
          Live DEX trade feed is available for native XLM and issued Stellar assets.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ position: "relative" }}>
      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem", px: "1rem", py: "0.875rem", borderBottom: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
        <PillBtn active={showFilters || sideFilter !== "all"} onClick={() => setShowFilters((v) => !v)}>
          <TuneRoundedIcon sx={{ fontSize: "0.95rem" }} />
          Filters
          {activeFiltersCount > 0 && (
            <Box sx={{ px: "0.35rem", borderRadius: "999rem", backgroundColor: "common.black", color: "common.white", fontSize: "0.6875rem", fontWeight: 700, lineHeight: 1.4 }}>
              {activeFiltersCount}
            </Box>
          )}
        </PillBtn>

        {viewer && (
          <PillBtn active={myWalletOnly} onClick={() => setMyWalletOnly((v) => !v)}>
            <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "0.95rem" }} />
            Wallet
          </PillBtn>
        )}

        <PillBtn active={followingOnly} onClick={() => setFollowingOnly((v) => !v)}>
          <PeopleOutlineRoundedIcon sx={{ fontSize: "0.95rem" }} />
          Following
        </PillBtn>

        <PillBtn
          active={minUsd > 0}
          onClick={() => setMinUsd((v) => (v === 0 ? 100 : v === 100 ? 1000 : 0))}
        >
          {minUsd === 0 ? "All sizes" : minUsd === 100 ? "≥ $100" : "≥ $1.00k"}
        </PillBtn>

        {walletFilter && (
          <PillBtn active onClick={() => onWalletFilter(null)}>
            {dir[walletFilter]?.label ?? shortAddress(walletFilter, 3, 3)} ×
          </PillBtn>
        )}

        {showFilters && (
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", ml: "auto" }}>
            {(["all", "buy", "sell"] as const).map((s) => (
              <PillBtn key={s} active={sideFilter === s} onClick={() => setSideFilter(s)}>
                {s === "all" ? "All sides" : s === "buy" ? "Buys" : "Sells"}
              </PillBtn>
            ))}
          </Box>
        )}
      </Box>

      {pendingNew > 0 && (
        <Box sx={{ position: "sticky", top: "2.5rem", zIndex: 2, display: "flex", justifyContent: "center", height: 0 }}>
          <ButtonBase
            onClick={() => {
              scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              setPendingNew(0);
            }}
            sx={{
              mt: "0.5rem",
              px: "0.875rem",
              height: "2rem",
              borderRadius: "999rem",
              backgroundColor: "#262626",
              border: (t) => `0.0625rem solid ${t.palette.overlay.white16}`,
              color: "common.black",
              fontSize: "0.75rem",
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
        <Box sx={{ p: "2.5rem 1rem", textAlign: "center" }}>
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
            {followingOnly && !viewer
              ? "Connect a wallet to filter trades by wallets you follow."
              : `No recent ${code} trades match these filters.`}
          </Typography>
        </Box>
      ) : (
        <Box
          ref={scrollRef}
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            setScrolledDown(top > 60);
            if (top <= 16 && pendingNew > 0) setPendingNew(0);
          }}
          sx={{ overflowX: "auto", maxHeight: "26rem", overflowY: "auto" }}
        >
          <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "40rem" }}>
            <Box component="thead" sx={{ position: "sticky", top: 0, zIndex: 1, backgroundColor: "surfaceBg.section" }}>
              <Box component="tr">
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <ButtonBase onClick={() => setShowDate((v) => !v)} sx={{ fontSize: "0.75rem", color: "grey.200", "&:hover": { color: "common.black" } }}>
                      {showDate ? "Date" : "Age"}
                    </ButtonBase>
                    <IconButton size="small" onClick={() => setSortAsc((v) => !v)} sx={{ color: "grey.200", p: "0.1rem", "&:hover": { color: "common.black" } }}>
                      <SwapVertRoundedIcon sx={{ fontSize: "0.9rem" }} />
                    </IconButton>
                  </Box>
                </Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Type</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Price</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>{code}</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Volume</Box>
                <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Trader</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {rows.map((t) => {
                const isBuy = t.side === "buy";
                const pxUsd = tradeUsdPrice(t, xlmUsd);
                const volUsd = pxUsd != null ? t.amount * pxUsd : null;
                const fillPct = volUsd != null ? Math.min(100, (volUsd / maxVolUsd) * 100) : 0;
                const actor = tradeActor(t);
                const isPool = !!actor && actor.startsWith("pool:");
                const actorLabel = actor && !isPool ? dir[actor]?.label ?? holdersByAddress.get(actor)?.label ?? shortAddress(actor, 3, 3) : "AMM Pool";

                return (
                  <Box
                    component="tr"
                    key={t.id}
                    sx={{ "&:hover": { backgroundColor: "overlay.white04" }, transition: "background-color 120ms ease" }}
                  >
                    <Box component="td" sx={{ ...bodyCellSx, color: "grey.200" }}>
                      {showDate ? fmtDateTime(t.time) : fmtAge(t.time)}
                    </Box>

                    <Box component="td" sx={bodyCellSx}>
                      <Box
                        component="span"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          px: "0.5rem",
                          py: "0.125rem",
                          borderRadius: "0.375rem",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          color: isBuy ? UP : DOWN,
                          backgroundColor: isBuy ? "rgba(1, 186, 100, 0.14)" : "rgba(255, 45, 85, 0.14)",
                        }}
                      >
                        {isBuy ? "Buy" : "Sell"}
                      </Box>
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                      {pxUsd != null ? fmtPrice(pxUsd) : `${t.price.toPrecision(4)} ${t.counter}`}
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: "grey.100" }}>
                      {compactNum(t.amount)}
                    </Box>

                    <Box
                      component="td"
                      sx={{
                        ...bodyCellSx,
                        textAlign: "right",
                        fontWeight: 600,
                        color: isBuy ? UP : DOWN,
                        position: "relative",
                      }}
                    >
                      {volUsd != null && fillPct > 2 && (
                        <Box
                          sx={{
                            position: "absolute",
                            top: "0.2rem",
                            bottom: "0.2rem",
                            right: 0,
                            width: `${fillPct}%`,
                            backgroundColor: isBuy ? "rgba(1, 186, 100, 0.12)" : "rgba(255, 45, 85, 0.12)",
                            pointerEvents: "none",
                          }}
                        />
                      )}
                      <Box component="span" sx={{ position: "relative" }}>
                        {volUsd != null ? (volUsd >= 1000 ? `$${volUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `$${volUsd.toFixed(volUsd >= 1 ? 2 : 4)}`) : `${compactNum(t.amount * t.price)} ${t.counter}`}
                      </Box>
                    </Box>

                    <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.375rem", justifyContent: "flex-end" }}>
                        {actor && !isPool ? (
                          <ButtonBase
                            onClick={(e) => setPop({ el: e.currentTarget, addr: actor })}
                            sx={{
                              fontSize: "0.8125rem",
                              fontWeight: 500,
                              color: "grey.100",
                              borderBottom: "1px dotted rgba(255,255,255,0.22)",
                              "&:hover": { color: "common.black" },
                            }}
                          >
                            {actorLabel}
                          </ButtonBase>
                        ) : (
                          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>{actorLabel}</Typography>
                        )}
                        {actor && !isPool && (
                          <Tooltip title="Filter by trader" arrow>
                            <IconButton size="small" onClick={() => onWalletFilter(walletFilter === actor ? null : actor)} sx={{ color: walletFilter === actor ? "common.black" : "grey.200", p: "0.18rem", "&:hover": { color: "common.black" } }}>
                              <FilterAltOutlinedIcon sx={{ fontSize: "0.85rem" }} />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title="View operation on Stellar Expert" arrow>
                          <IconButton component="a" href={explorerOp(t.opId)} target="_blank" rel="noreferrer" size="small" sx={{ color: "grey.200", p: "0.18rem", "&:hover": { color: "common.black" } }}>
                            <OpenInNewIcon sx={{ fontSize: "0.85rem" }} />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      <WalletPopover
        anchorEl={pop?.el ?? null}
        address={pop?.addr ?? null}
        label={pop ? dir[pop.addr]?.label ?? holdersByAddress.get(pop.addr)?.label ?? null : null}
        holder={pop ? holdersByAddress.get(pop.addr) ?? null : null}
        trader={pop ? tradersMap.get(pop.addr) ?? null : null}
        priceUsd={xlmUsd != null && trades[0] ? tradeUsdPrice(trades[0], xlmUsd) : null}
        onClose={() => setPop(null)}
        onFilterWallet={(a) => onWalletFilter(a)}
      />
    </Box>
  );
}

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

export function MyOrdersTab({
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
      <Box sx={{ p: "2.25rem 1.25rem", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.875rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>My Orders</Typography>
        <Typography variant="subtitle3" color="grey.200">
          Connect a wallet to see your open Stellar DEX limit offers for {code}.
        </Typography>
        <ConnectWalletButton />
      </Box>
    );
  }

  if (loading) return <TableSkeleton rows={4} />;

  if (!offers.length) {
    return (
      <Box sx={{ p: "2.5rem 1.25rem", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.75rem", textAlign: "center" }}>
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>No open orders for {code}</Typography>
        <Typography variant="subtitle3" color="grey.200">
          You don&apos;t have active Stellar DEX offers involving {code} right now.
        </Typography>
        <PillBtn onClick={() => router.push("/trade-swap")}>Open Swap</PillBtn>
      </Box>
    );
  }

  return (
    <Box sx={{ overflowX: "auto", maxHeight: "26rem", overflowY: "auto" }}>
      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "36rem" }}>
        <Box component="thead" sx={{ position: "sticky", top: 0, zIndex: 1, backgroundColor: "surfaceBg.section" }}>
          <Box component="tr">
            <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Side</Box>
            <Box component="th" sx={{ ...headCellSx, textAlign: "left" }}>Pair</Box>
            <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Amount</Box>
            <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Offer Price</Box>
            <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Updated</Box>
            <Box component="th" sx={{ ...headCellSx, textAlign: "right" }}>Offer</Box>
          </Box>
        </Box>
        <Box component="tbody">
          {offers.map((o) => {
            const isBuy = matchesOfferAsset(o.buying, code, issuer);
            const sellCode = o.selling.asset_type === "native" ? "XLM" : (o.selling.asset_code ?? "Asset");
            const buyCode = o.buying.asset_type === "native" ? "XLM" : (o.buying.asset_code ?? "Asset");
            const amt = Number(o.amount);
            const px = Number(o.price);
            const tokenAmt = isBuy && px > 0 ? amt * px : amt;
            return (
              <Box component="tr" key={o.id} sx={{ "&:hover": { backgroundColor: "overlay.white04" } }}>
                <Box component="td" sx={bodyCellSx}>
                  <Box
                    component="span"
                    sx={{
                      px: "0.5rem",
                      py: "0.125rem",
                      borderRadius: "0.375rem",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      color: isBuy ? UP : DOWN,
                      backgroundColor: isBuy ? "rgba(1, 186, 100, 0.14)" : "rgba(255, 45, 85, 0.14)",
                    }}
                  >
                    {isBuy ? "Buy" : "Sell"}
                  </Box>
                </Box>
                <Box component="td" sx={bodyCellSx}>
                  {code} / {isBuy ? sellCode : buyCode}
                </Box>
                <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                  {Number.isFinite(tokenAmt) ? `${compactNum(tokenAmt)} ${code}` : "—"}
                </Box>
                <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                  {Number.isFinite(px) && px > 0 ? `${(isBuy ? 1 / px : px).toPrecision(4)} ${isBuy ? sellCode : buyCode}` : "—"}
                </Box>
                <Box component="td" sx={{ ...bodyCellSx, textAlign: "right", color: "grey.200" }}>
                  {o.last_modified_time ? fmtAge(Date.parse(o.last_modified_time)) : "—"}
                </Box>
                <Box component="td" sx={{ ...bodyCellSx, textAlign: "right" }}>
                  <Tooltip title="View account offers on Stellar Expert" arrow>
                    <IconButton component="a" href={explorerAccount(address!)} target="_blank" rel="noreferrer" size="small" sx={{ color: "grey.200", p: "0.2rem", "&:hover": { color: "common.black" } }}>
                      <OpenInNewIcon sx={{ fontSize: "0.85rem" }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}
