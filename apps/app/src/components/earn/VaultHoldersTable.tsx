"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Skeleton from "@mui/material/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import ProfileAvatar from "@/components/common/ProfileAvatar";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount } from "@/lib/format";
import { compactUsd } from "./lendData";

const POSITIVE = "#37AE7F";
const POSITIVE_BG = "rgba(55, 174, 127, 0.14)";
const BLUE = "#75A5FF";
const AMBER = "#D48655";
const TEXT_PRIMARY = "#FFFFFF";
const TEXT_SECONDARY = "rgba(255, 255, 255, 0.60)";
const TEXT_TERTIARY = "rgba(255, 255, 255, 0.44)";

export type VaultHolderRow = {
  rank: number;
  address: string;
  isContract: boolean;
  pct: number;
  valueUsd: number | null;
  assetAmount: number | null;
  txCount: number;
  lastActiveAt: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
  username: string | null;
};

export type VaultHoldersData = {
  ok?: boolean;
  address: string;
  holderCount: number;
  walletCount: number;
  contractCount: number;
  top1Pct: number;
  top5Pct: number;
  top10Pct: number;
  avgUsd: number | null;
  medianUsd: number | null;
  complete: boolean;
  holders: VaultHolderRow[];
};

const BODY_S = {
  fontSize: "15px",
  lineHeight: "20px",
  fontWeight: 500,
  letterSpacing: "0.011em",
  fontVariantNumeric: "tabular-nums",
} as const;

const BODY_XS = {
  fontSize: "13px",
  lineHeight: "18px",
  fontWeight: 500,
  fontVariantNumeric: "tabular-nums",
} as const;

const TH_SX = {
  py: "12px",
  px: "14px",
  fontSize: "14px",
  lineHeight: "20px",
  fontWeight: 500,
  color: TEXT_SECONDARY,
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  whiteSpace: "nowrap",
  userSelect: "none",
} as const;

const TD_SX = {
  py: "14px",
  px: "14px",
  verticalAlign: "middle",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
} as const;

const SUMMARY_TILE_SX = {
  borderRadius: "16px",
  backgroundColor: "#141414",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  p: "14px 16px",
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-between",
  gap: "8px",
  minWidth: 0,
} as const;

function shortAddr(addr: string): string {
  if (!addr || addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v > 0 && v < 0.01) return "<0.01%";
  if (v < 0.1 && v > 0) return `${v.toFixed(2)}%`;
  if (v >= 99.95) return "100%";
  return `${v.toFixed(v >= 10 ? 1 : 2)}%`;
}

function fmtUsdCell(usd: number | null): string {
  if (usd == null || !Number.isFinite(usd)) return "—";
  if (usd > 0 && usd < 0.01) return "<$0.01";
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  if (usd >= 100_000) return `$${(usd / 1_000).toFixed(1)}K`;
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtAssetQty(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs === 0) return "0";
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`;
  if (abs >= 1_000) return abs.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (abs >= 1) return abs.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 2 : 3 });
  if (abs >= 0.001) return Number(abs.toPrecision(3)).toString();
  return "<0.001";
}

function relativeAgo(ts: number | null, now: number): string {
  if (ts == null || !Number.isFinite(ts)) return "—";
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 60) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86_400) return `${Math.floor(sec / 3600)}h ago`;
  const days = Math.floor(sec / 86_400);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Exact Portals 16px circular pie gauge (matching EarnActivityTable). */
function SharePie({ pct }: { pct: number }) {
  const circ = 2 * Math.PI * 4;
  const clamped = Number.isFinite(pct) && pct > 0 ? Math.min(100, Math.max(2.5, pct)) : 0;
  const dash = (clamped / 100) * circ;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      style={{
        display: "block",
        flexShrink: 0,
        borderRadius: "9999px",
        backgroundColor: "rgba(255, 255, 255, 0.12)",
        color: POSITIVE,
        transform: "rotate(-90deg)",
      }}
    >
      {clamped > 0 && (
        <circle
          cx="8"
          cy="8"
          r="4"
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          strokeDasharray={`${dash.toFixed(4)} ${circ.toFixed(4)}`}
        />
      )}
    </svg>
  );
}

function ContractGlyph() {
  return (
    <Box
      sx={{
        width: "28px",
        height: "28px",
        borderRadius: "50%",
        backgroundColor: "rgba(117, 165, 255, 0.12)",
        border: "1px solid rgba(117, 165, 255, 0.24)",
        color: BLUE,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m18 16 4-4-4-4" />
        <path d="m6 8-4 4 4 4" />
        <path d="m14.5 4-5 16" />
      </svg>
    </Box>
  );
}

function RankBadge({ rank }: { rank: number }) {
  const accent =
    rank === 1
      ? { bg: "rgba(55, 174, 127, 0.16)", border: "rgba(55, 174, 127, 0.34)", color: POSITIVE }
      : rank === 2
        ? { bg: "rgba(117, 165, 255, 0.14)", border: "rgba(117, 165, 255, 0.28)", color: BLUE }
        : rank === 3
          ? { bg: "rgba(212, 134, 85, 0.14)", border: "rgba(212, 134, 85, 0.28)", color: AMBER }
          : null;
  if (!accent) {
    return (
      <Typography sx={{ ...BODY_XS, color: TEXT_TERTIARY, pl: "4px" }}>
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
      }}
    >
      #{rank}
    </Box>
  );
}

export default function VaultHoldersTable({
  data,
  loading,
  assetCode,
  assetContract,
  assetIssuer,
  me,
  pageSize = 10,
}: {
  data: VaultHoldersData | null;
  loading: boolean;
  assetCode: string;
  assetContract: string;
  assetIssuer: string | null;
  me: string | null;
  pageSize?: number;
}) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const now = Date.now();

  const holders = useMemo(() => data?.holders ?? [], [data?.holders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return holders;
    return holders.filter(
      (h) =>
        h.address.toLowerCase().includes(q) ||
        (h.username && h.username.toLowerCase().includes(q)) ||
        (h.label && h.label.toLowerCase().includes(q)) ||
        (h.domain && h.domain.toLowerCase().includes(q)),
    );
  }, [holders, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const top1 = data?.top1Pct ?? 0;
  const top2to5 = Math.max(0, (data?.top5Pct ?? 0) - top1);
  const top6to10 = Math.max(0, (data?.top10Pct ?? 0) - (data?.top5Pct ?? 0));
  const others = Math.max(0, 100 - (data?.top10Pct ?? 0));

  const copyAddress = (addr: string) => {
    navigator.clipboard?.writeText(addr).then(() => {
      setCopiedAddr(addr);
      setTimeout(() => setCopiedAddr((cur) => (cur === addr ? null : cur)), 1400);
    }).catch(() => {});
  };

  return (
    <Box sx={{ width: "100%", display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Top distribution summary strip */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 2.15fr) minmax(0, 1.05fr)" },
          gap: "8px",
        }}
      >
        {/* Tile 1: Active Depositors */}
        <Box sx={SUMMARY_TILE_SX}>
          <Typography sx={{ ...BODY_XS, color: TEXT_TERTIARY }}>Active Depositors</Typography>
          {loading && !data ? (
            <Skeleton variant="rounded" width={88} height={28} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
          ) : (
            <Box>
              <Typography sx={{ fontSize: "24px", fontWeight: 600, lineHeight: "28px", letterSpacing: "-0.02em", color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }}>
                {data ? formatAmount(data.holderCount, 0) : "—"}
              </Typography>
              <Typography sx={{ fontSize: "12px", color: TEXT_SECONDARY, mt: "4px" }}>
                {data
                  ? data.contractCount > 0
                    ? `${formatAmount(data.walletCount, 0)} wallets · ${formatAmount(data.contractCount, 0)} ${data.contractCount === 1 ? "contract" : "contracts"}`
                    : `${formatAmount(data.walletCount, 0)} active ${data.walletCount === 1 ? "wallet" : "wallets"}`
                  : "Replayed on-chain"}
              </Typography>
            </Box>
          )}
        </Box>

        {/* Tile 2: Ownership Concentration segmented bar */}
        <Box sx={SUMMARY_TILE_SX}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Tooltip title="Share of total vault deposits held by the largest depositors." arrow placement="top">
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", cursor: "help" }}>
                <Typography sx={{ ...BODY_XS, color: TEXT_TERTIARY }}>Top 10 Concentration</Typography>
                <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.34)" }} />
              </Box>
            </Tooltip>
            {!loading && data && data.holderCount > 0 && (
              <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, fontWeight: 600 }}>
                {fmtPct(data.top10Pct)}
              </Typography>
            )}
          </Box>

          {loading && !data ? (
            <Skeleton variant="rounded" height={34} sx={{ borderRadius: "10px", bgcolor: "rgba(255,255,255,0.06)" }} />
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {/* 4-segment distribution bar */}
              <Box
                sx={{
                  width: "100%",
                  height: "8px",
                  borderRadius: "9999px",
                  backgroundColor: "rgba(255,255,255,0.06)",
                  overflow: "hidden",
                  display: "flex",
                  gap: "2px",
                }}
              >
                {top1 > 0 && <Box sx={{ width: `${top1}%`, backgroundColor: POSITIVE, borderRadius: "9999px" }} />}
                {top2to5 > 0 && <Box sx={{ width: `${top2to5}%`, backgroundColor: BLUE, borderRadius: "9999px" }} />}
                {top6to10 > 0 && <Box sx={{ width: `${top6to10}%`, backgroundColor: AMBER, borderRadius: "9999px" }} />}
                {others > 0 && <Box sx={{ width: `${others}%`, backgroundColor: "rgba(255,255,255,0.20)", borderRadius: "9999px" }} />}
              </Box>
              {/* Legend */}
              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
                {[
                  { label: "#1", val: top1, color: POSITIVE },
                  { label: "#2–5", val: top2to5, color: BLUE },
                  { label: "#6–10", val: top6to10, color: AMBER },
                  { label: "Others", val: others, color: "rgba(255,255,255,0.28)" },
                ].map((seg) => (
                  <Box key={seg.label} sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                    <Box sx={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: seg.color, flexShrink: 0 }} />
                    <Typography sx={{ fontSize: "12px", color: TEXT_SECONDARY, fontVariantNumeric: "tabular-nums" }}>
                      {seg.label} <Box component="span" sx={{ color: TEXT_PRIMARY }}>{fmtPct(seg.val)}</Box>
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          )}
        </Box>

        {/* Tile 3: Average / Median Position */}
        <Box sx={SUMMARY_TILE_SX}>
          <Typography sx={{ ...BODY_XS, color: TEXT_TERTIARY }}>Average Position</Typography>
          {loading && !data ? (
            <Skeleton variant="rounded" width={96} height={28} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
          ) : (
            <Box>
              <Typography sx={{ fontSize: "24px", fontWeight: 600, lineHeight: "28px", letterSpacing: "-0.02em", color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }}>
                {data?.avgUsd != null ? compactUsd(data.avgUsd) : "—"}
              </Typography>
              <Typography sx={{ fontSize: "12px", color: TEXT_SECONDARY, mt: "4px", fontVariantNumeric: "tabular-nums" }}>
                {data?.medianUsd != null ? `Median ${compactUsd(data.medianUsd)}` : "Based on live TVL"}
              </Typography>
            </Box>
          )}
        </Box>
      </Box>

      {/* Optional compact search row when there are multiple holders */}
      {holders.length > 5 && (
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
          <Typography sx={{ fontSize: "12.5px", color: TEXT_TERTIARY }}>
            Showing top {Math.min(100, holders.length)} {data && !data.complete ? "(recent event window)" : "depositors by share"}
          </Typography>
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "30px",
              px: "10px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255, 255, 255, 0.03)",
              border: "1px solid rgba(255, 255, 255, 0.10)",
              width: { xs: "100%", sm: "14rem" },
              "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.24)", backgroundColor: "rgba(255, 255, 255, 0.05)" },
            }}
          >
            <SearchRoundedIcon sx={{ fontSize: "14px", color: TEXT_TERTIARY, flexShrink: 0 }} />
            <InputBase
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Filter address or handle"
              fullWidth
              inputProps={{ "aria-label": "Filter vault holders" }}
              sx={{
                fontSize: "12.5px",
                color: TEXT_PRIMARY,
                "& input": { p: 0, "&::placeholder": { color: TEXT_TERTIARY, opacity: 1 } },
              }}
            />
            {query && (
              <ButtonBase onClick={() => setQuery("")} aria-label="Clear holder filter" sx={{ color: TEXT_TERTIARY, "&:hover": { color: TEXT_PRIMARY } }}>
                <CloseRoundedIcon sx={{ fontSize: "13px" }} />
              </ButtonBase>
            )}
          </Box>
        </Box>
      )}

      {/* Mobile stacked holder cards — zero horizontal scrolling */}
      <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", minWidth: 0 }}>
        {loading && !data ? (
          Array.from({ length: 5 }).map((_, i, arr) => (
            <Box
              key={`mhsk-${i}`}
              sx={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                px: "4px",
                py: "14px",
                borderBottom: i < arr.length - 1 ? "1px solid rgba(255,255,255,0.07)" : "none",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                <Skeleton variant="rounded" width="58%" height={26} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                <Skeleton variant="rounded" width={72} height={20} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                {[0, 1, 2].map((c) => (
                  <Box key={c} sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Skeleton variant="rounded" width="50%" height={11} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                    <Skeleton variant="rounded" width="80%" height={15} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                  </Box>
                ))}
              </Box>
            </Box>
          ))
        ) : pageRows.length === 0 ? (
          <Box sx={{ py: "2.75rem", textAlign: "center" }}>
            <Typography sx={{ ...BODY_S, color: TEXT_TERTIARY }}>
              {query ? "No holders match that search" : "No active holder data available for this vault yet"}
            </Typography>
          </Box>
        ) : (
          pageRows.map((h, idx) => {
            const isMe = me != null && h.address === me;
            const displayName = h.username ? `@${h.username}` : h.label ?? shortAddr(h.address);
            const showSubAddr = Boolean(h.username || h.label);
            const explorerHref = h.isContract
              ? `https://stellar.expert/explorer/public/contract/${h.address}`
              : `https://stellar.expert/explorer/public/account/${h.address}`;
            const isLast = idx === pageRows.length - 1;

            return (
              <Box
                key={`mh-${h.address}`}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                  px: "6px",
                  py: "14px",
                  minWidth: 0,
                  borderRadius: isMe ? "12px" : 0,
                  backgroundColor: isMe ? "rgba(55, 174, 127, 0.05)" : "transparent",
                  borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                }}
              >
                {/* Row 1: Rank + Avatar + Name + Value */}
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                    <RankBadge rank={h.rank} />
                    {h.isContract ? <ContractGlyph /> : <ProfileAvatar address={h.address} size="28px" />}
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                        {h.isContract ? (
                          <Box
                            component="a"
                            href={explorerHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            sx={{ fontSize: "14px", fontWeight: 600, color: TEXT_PRIMARY, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                          >
                            {displayName}
                          </Box>
                        ) : (
                          <Box
                            component={Link}
                            href={`/profile?address=${h.address}`}
                            sx={{ fontSize: "14px", fontWeight: 600, color: TEXT_PRIMARY, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                          >
                            {displayName}
                          </Box>
                        )}
                        {isMe && (
                          <Box component="span" sx={{ px: "5px", py: "1px", borderRadius: "6px", backgroundColor: POSITIVE_BG, color: POSITIVE, fontSize: "10.5px", fontWeight: 600, flexShrink: 0 }}>
                            You
                          </Box>
                        )}
                        {h.isContract && (
                          <Box component="span" sx={{ px: "5px", py: "1px", borderRadius: "6px", backgroundColor: "rgba(117, 165, 255, 0.12)", color: BLUE, fontSize: "10.5px", fontWeight: 600, flexShrink: 0 }}>
                            Contract
                          </Box>
                        )}
                        <ButtonBase
                          type="button"
                          onClick={() => copyAddress(h.address)}
                          aria-label="Copy holder address"
                          sx={{ width: "22px", height: "22px", borderRadius: "6px", color: TEXT_TERTIARY, flexShrink: 0 }}
                        >
                          {copiedAddr === h.address ? <CheckRoundedIcon sx={{ fontSize: "13px", color: POSITIVE }} /> : <ContentCopyOutlinedIcon sx={{ fontSize: "12px" }} />}
                        </ButtonBase>
                      </Box>
                      {showSubAddr && (
                        <Typography sx={{ fontSize: "11.5px", color: TEXT_TERTIARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                          {shortAddr(h.address)}
                          {h.domain ? ` · ${h.domain}` : ""}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                  <Typography sx={{ fontSize: "14.5px", lineHeight: "19px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums", flexShrink: 0 }} noWrap>
                    {fmtUsdCell(h.valueUsd)}
                  </Typography>
                </Box>

                {/* Row 2: 3-column metric strip (Position / Share / Activity) */}
                <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 0.95fr) minmax(0, 0.95fr)", gap: "8px", minWidth: 0, alignItems: "center" }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                      Position
                    </Typography>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", maxWidth: "100%" }}>
                      <TokenLogo code={assetCode} issuer={assetIssuer} contract={assetContract} size="16px" />
                      <Typography sx={{ fontSize: "13px", lineHeight: "17px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                        {fmtAssetQty(h.assetAmount)} {assetCode}
                      </Typography>
                    </Box>
                  </Box>

                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                      Share
                    </Typography>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <SharePie pct={h.pct} />
                        <Typography sx={{ fontSize: "13px", lineHeight: "17px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                          {fmtPct(h.pct)}
                        </Typography>
                      </Box>
                      <Box sx={{ width: "100%", maxWidth: "74px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                        <Box sx={{ width: `${Math.min(100, Math.max(2, h.pct))}%`, height: "100%", borderRadius: "9999px", backgroundColor: POSITIVE }} />
                      </Box>
                    </Box>
                  </Box>

                  <Box sx={{ minWidth: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                        Activity
                      </Typography>
                      <Typography sx={{ fontSize: "12.5px", lineHeight: "16px", fontWeight: 600, color: TEXT_PRIMARY }} noWrap>
                        {h.txCount} {h.txCount === 1 ? "tx" : "txs"}
                      </Typography>
                      <Typography sx={{ fontSize: "11px", lineHeight: "14px", color: TEXT_TERTIARY }} noWrap>
                        {relativeAgo(h.lastActiveAt, now)}
                      </Typography>
                    </Box>
                    <Box
                      component="a"
                      href={explorerHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="View holder on Stellar Expert"
                      sx={{
                        width: "26px",
                        height: "26px",
                        borderRadius: "8px",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: TEXT_TERTIARY,
                        border: "1px solid rgba(255,255,255,0.08)",
                        backgroundColor: "rgba(255,255,255,0.03)",
                        flexShrink: 0,
                      }}
                    >
                      <OpenInNewRoundedIcon sx={{ fontSize: "13px" }} />
                    </Box>
                  </Box>
                </Box>
              </Box>
            );
          })
        )}
      </Box>

      {/* Desktop Holders Table */}
      <Box sx={{ display: { xs: "none", md: "block" }, width: "100%", overflowX: "auto" }}>
        <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "780px" }}>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "8%" }}>
                Rank
              </Box>
              <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "33%" }}>
                Holder
              </Box>
              <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "18%" }}>
                Position
              </Box>
              <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "13%" }}>
                Value
              </Box>
              <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "16%" }}>
                Share
              </Box>
              <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "12%" }}>
                Activity
              </Box>
            </Box>
          </Box>

          <Box component="tbody">
            {loading && !data ? (
              <Box component="tr">
                <Box component="td" colSpan={6} sx={{ p: "12px 0" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {Array.from({ length: 6 }).map((_, i) => (
                      <Skeleton
                        key={`hsk-${i}`}
                        variant="rounded"
                        height={56}
                        sx={{ borderRadius: "12px", bgcolor: "rgba(255, 255, 255, 0.06)" }}
                      />
                    ))}
                  </Box>
                </Box>
              </Box>
            ) : pageRows.length === 0 ? (
              <Box component="tr">
                <Box component="td" colSpan={6} sx={{ py: "3.25rem", textAlign: "center" }}>
                  <Typography sx={{ ...BODY_S, color: TEXT_TERTIARY }}>
                    {query ? "No holders match that search" : "No active holder data available for this vault yet"}
                  </Typography>
                </Box>
              </Box>
            ) : (
              pageRows.map((h) => {
                const isMe = me != null && h.address === me;
                const displayName = h.username ? `@${h.username}` : h.label ?? shortAddr(h.address);
                const showSubAddr = Boolean(h.username || h.label);
                const explorerHref = h.isContract
                  ? `https://stellar.expert/explorer/public/contract/${h.address}`
                  : `https://stellar.expert/explorer/public/account/${h.address}`;

                return (
                  <Box
                    component="tr"
                    key={h.address}
                    sx={{
                      transition: "background-color 120ms ease",
                      backgroundColor: isMe ? "rgba(55, 174, 127, 0.05)" : "transparent",
                      "&:hover": { backgroundColor: isMe ? "rgba(55, 174, 127, 0.08)" : "rgba(255, 255, 255, 0.025)" },
                    }}
                  >
                    {/* 1. Rank */}
                    <Box component="td" sx={TD_SX}>
                      <RankBadge rank={h.rank} />
                    </Box>

                    {/* 2. Holder identity */}
                    <Box component="td" sx={TD_SX}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                        {h.isContract ? (
                          <ContractGlyph />
                        ) : (
                          <ProfileAvatar address={h.address} size="28px" />
                        )}
                        <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "1px" }}>
                          <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                            {h.isContract ? (
                              <Box
                                component="a"
                                href={explorerHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                sx={{
                                  ...BODY_S,
                                  color: TEXT_PRIMARY,
                                  textDecoration: "none",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  "&:hover": { textDecoration: "underline" },
                                }}
                              >
                                {displayName}
                              </Box>
                            ) : (
                              <Box
                                component={Link}
                                href={`/profile?address=${h.address}`}
                                sx={{
                                  ...BODY_S,
                                  color: TEXT_PRIMARY,
                                  textDecoration: "none",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  "&:hover": { textDecoration: "underline" },
                                }}
                              >
                                {displayName}
                              </Box>
                            )}
                            {isMe && (
                              <Box
                                component="span"
                                sx={{
                                  px: "6px",
                                  py: "1px",
                                  borderRadius: "6px",
                                  backgroundColor: POSITIVE_BG,
                                  color: POSITIVE,
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  lineHeight: "16px",
                                  flexShrink: 0,
                                }}
                              >
                                You
                              </Box>
                            )}
                            {h.isContract && (
                              <Box
                                component="span"
                                sx={{
                                  px: "6px",
                                  py: "1px",
                                  borderRadius: "6px",
                                  backgroundColor: "rgba(117, 165, 255, 0.12)",
                                  color: BLUE,
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  lineHeight: "16px",
                                  flexShrink: 0,
                                }}
                              >
                                Contract
                              </Box>
                            )}
                            <Tooltip title={copiedAddr === h.address ? "Copied" : "Copy address"} arrow placement="top">
                              <ButtonBase
                                type="button"
                                onClick={() => copyAddress(h.address)}
                                aria-label="Copy holder address"
                                sx={{
                                  width: "22px",
                                  height: "22px",
                                  borderRadius: "6px",
                                  color: TEXT_TERTIARY,
                                  flexShrink: 0,
                                  "&:hover": { color: TEXT_PRIMARY, backgroundColor: "rgba(255,255,255,0.06)" },
                                }}
                              >
                                {copiedAddr === h.address ? (
                                  <CheckRoundedIcon sx={{ fontSize: "13px", color: POSITIVE }} />
                                ) : (
                                  <ContentCopyOutlinedIcon sx={{ fontSize: "12px" }} />
                                )}
                              </ButtonBase>
                            </Tooltip>
                          </Box>
                          {showSubAddr && (
                            <Typography sx={{ fontSize: "12px", color: TEXT_TERTIARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                              {shortAddr(h.address)}
                              {h.domain ? ` · ${h.domain}` : ""}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    </Box>

                    {/* 3. Position (underlying asset estimate) */}
                    <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: "7px" }}>
                        <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                          {fmtAssetQty(h.assetAmount)}
                        </Typography>
                        <TokenLogo code={assetCode} issuer={assetIssuer} contract={assetContract} size="18px" />
                        <Typography sx={{ ...BODY_XS, color: TEXT_SECONDARY }}>{assetCode}</Typography>
                      </Box>
                    </Box>

                    {/* 4. Value USD */}
                    <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                      <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                        {fmtUsdCell(h.valueUsd)}
                      </Typography>
                    </Box>

                    {/* 5. Share of vault (SizePie + % + thin bar) */}
                    <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "5px" }}>
                        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                          <SharePie pct={h.pct} />
                          <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                            {fmtPct(h.pct)}
                          </Typography>
                        </Box>
                        <Box
                          sx={{
                            width: "84px",
                            height: "4px",
                            borderRadius: "9999px",
                            backgroundColor: "rgba(255,255,255,0.08)",
                            overflow: "hidden",
                          }}
                        >
                          <Box
                            sx={{
                              width: `${Math.min(100, Math.max(2, h.pct))}%`,
                              height: "100%",
                              borderRadius: "9999px",
                              backgroundColor: POSITIVE,
                            }}
                          />
                        </Box>
                      </Box>
                    </Box>

                    {/* 6. Activity + Explorer link */}
                    <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: "8px" }}>
                        <Box sx={{ textAlign: "right" }}>
                          <Typography sx={{ ...BODY_XS, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                            {h.txCount} {h.txCount === 1 ? "tx" : "txs"}
                          </Typography>
                          <Typography sx={{ fontSize: "11.5px", color: TEXT_TERTIARY, whiteSpace: "nowrap" }}>
                            {relativeAgo(h.lastActiveAt, now)}
                          </Typography>
                        </Box>
                        <Tooltip title="View on Stellar Expert" arrow placement="top">
                          <Box
                            component="a"
                            href={explorerHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="View holder on Stellar Expert"
                            sx={{
                              width: "26px",
                              height: "26px",
                              borderRadius: "8px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              color: TEXT_TERTIARY,
                              border: "1px solid rgba(255,255,255,0.08)",
                              backgroundColor: "rgba(255,255,255,0.03)",
                              "&:hover": { color: TEXT_PRIMARY, borderColor: "rgba(255,255,255,0.16)", backgroundColor: "rgba(255,255,255,0.07)" },
                            }}
                          >
                            <OpenInNewRoundedIcon sx={{ fontSize: "13px" }} />
                          </Box>
                        </Tooltip>
                      </Box>
                    </Box>
                  </Box>
                );
              })
            )}
          </Box>
        </Box>
      </Box>

      {/* Pagination bar matching EarnActivityTable */}
      {totalPages > 1 && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px",
            pt: "14px",
            px: "4px",
            borderTop: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <Typography sx={{ ...BODY_XS, color: TEXT_TERTIARY }}>
            Page {safePage + 1} of {totalPages} · {filtered.length} {filtered.length === 1 ? "holder" : "holders"}
          </Typography>
          <Box sx={{ display: "flex", gap: "6px" }}>
            <ButtonBase
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              sx={{
                px: "12px",
                py: "6px",
                borderRadius: "8px",
                fontSize: "13px",
                fontWeight: 500,
                color: safePage === 0 ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.82)",
                backgroundColor: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
                "&:hover:not(:disabled)": { backgroundColor: "rgba(255,255,255,0.08)" },
              }}
            >
              Prev
            </ButtonBase>
            <ButtonBase
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              sx={{
                px: "12px",
                py: "6px",
                borderRadius: "8px",
                fontSize: "13px",
                fontWeight: 500,
                color: safePage >= totalPages - 1 ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.82)",
                backgroundColor: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
                "&:hover:not(:disabled)": { backgroundColor: "rgba(255,255,255,0.08)" },
              }}
            >
              Next
            </ButtonBase>
          </Box>
        </Box>
      )}
    </Box>
  );
}
