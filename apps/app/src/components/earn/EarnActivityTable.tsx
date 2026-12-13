"use client";

import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import { explorerTx } from "@/lib/tx";

const GREEN = "#37AE7F";
const RED = "#EB5757";
const BLUE = "#5B9CF6";
const AMBER = "#D48655";

export type ActivityLeg = {
  code: string;
  contract?: string | null;
  issuer?: string | null;
  /** Signed amount for pool swaps (trader view: sold < 0 < bought), or positive amount for deposits/withdrawals. */
  amount: number;
  priceUsd?: number | null;
};

export type EarnActivityRow = {
  id: string;
  type: string;
  time: number | null;
  account: string | null;
  tx: string | null;
  legs: ActivityLeg[];
  /** Whether leg signs reflect trader direction (sold < 0 < bought). */
  signed?: boolean;
  /** Precomputed USD value if known (otherwise derived from legs * priceUsd). */
  usd?: number | null;
};

type Props = {
  mode: "vault" | "pool";
  rows: EarnActivityRow[];
  loading: boolean;
  emptyText?: string;
  tvlUsd: number | null;
  volume24hUsd: number | null;
  avgUsd?: number | null;
  /** Pool base/quote codes for Swap Buy/Sell + Price direction. */
  baseCode?: string;
  quoteCode?: string;
  /** When true, flips Base and Quote for pool swaps (controlled by parent header toggle). */
  inverted?: boolean;
  pageSize?: number;
};

// ---------- Mini icons ----------

function BoltIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function ArrowUpIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function ArrowDownIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M19 12l-7 7-7-7" />
    </svg>
  );
}

/** Mini filled pie gauge matching the Size column indicator. */
function MiniPie({ pct }: { pct: number | null }) {
  const r = 6;
  const cx = 7;
  const cy = 7;
  if (pct == null || !Number.isFinite(pct) || pct <= 0) {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx={cx} cy={cy} r={r} fill="rgba(255,255,255,0.12)" />
      </svg>
    );
  }
  const clamped = Math.min(100, Math.max(pct > 0 ? 3 : 0, pct));
  if (clamped >= 99.5) {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx={cx} cy={cy} r={r} fill="#E5E5E5" />
      </svg>
    );
  }
  const angle = (clamped / 100) * 2 * Math.PI - Math.PI / 2;
  const x = cx + r * Math.cos(angle);
  const y = cy + r * Math.sin(angle);
  const largeArc = clamped > 50 ? 1 : 0;
  const d = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cy} r={r} fill="rgba(255,255,255,0.12)" />
      <path d={d} fill="#E5E5E5" />
    </svg>
  );
}

/** Subtle radial dot indicator matching the Impact `Nx avg` secondary line. */
function AvgDot({ mult }: { mult: number | null }) {
  const fillRatio = mult != null && Number.isFinite(mult) && mult > 0 ? Math.min(1, mult / 5) : 0;
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="6" cy="6" r="5" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.14)" strokeWidth="0.75" />
      {fillRatio > 0.02 && <circle cx="6" cy="6" r={Math.max(1.2, fillRatio * 3.6)} fill="rgba(255,255,255,0.58)" />}
    </svg>
  );
}

// ---------- Formatting helpers ----------

/** Formats numbers cleanly, using subscript notation (e.g. `0.0₄5586`) for tiny positive values. */
function SubscriptAmount({ value, prefix = "" }: { value: number; prefix?: string }) {
  if (!Number.isFinite(value)) return <>—</>;
  const abs = Math.abs(value);
  if (abs === 0) return <>{prefix}0</>;
  if (abs >= 1_000_000) {
    return (
      <>
        {prefix}
        {(abs / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })}M
      </>
    );
  }
  if (abs >= 1000) {
    return (
      <>
        {prefix}
        {abs.toLocaleString("en-US", { maximumFractionDigits: 2 })}
      </>
    );
  }
  if (abs >= 1) {
    return (
      <>
        {prefix}
        {abs.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 2 : 3 })}
      </>
    );
  }
  if (abs >= 0.001) {
    return (
      <>
        {prefix}
        {Number(abs.toPrecision(3)).toString()}
      </>
    );
  }
  // Subscript-zero formatting for tiny decimals (e.g. 0.00005586 -> 0.0₄5586).
  const exp = abs.toExponential(3); // e.g. "5.586e-5"
  const m = exp.match(/^(\d)\.(\d+)e-(\d+)$/);
  if (m) {
    const zeros = Number(m[3]) - 1;
    const sig = (m[1] + m[2]).replace(/0+$/, "").slice(0, 4);
    if (zeros >= 3) {
      return (
        <>
          {prefix}0.0
          <Box component="sub" sx={{ fontSize: "0.72em", verticalAlign: "-0.22em", opacity: 0.9, mx: "0.5px" }}>
            {zeros}
          </Box>
          {sig}
        </>
      );
    }
  }
  return (
    <>
      {prefix}
      {abs.toPrecision(4)}
    </>
  );
}

function fmtUsdSigned(usd: number | null, sign: "+" | "-" | ""): string {
  if (usd == null || !Number.isFinite(usd)) return "—";
  const abs = Math.abs(usd);
  if (abs === 0) return "$0.00";
  if (abs < 0.005) return `${sign}<$0.01`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtTokenPrice(px: number | null | undefined): ReactNode {
  if (px == null || !Number.isFinite(px) || px <= 0) return "—";
  if (px >= 1000) return `$${px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (px >= 1) return `$${px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  if (px >= 0.01) return `$${px.toFixed(4)}`;
  return <SubscriptAmount value={px} prefix="$" />;
}

function fmtExecPrice(px: number): ReactNode {
  if (!Number.isFinite(px) || px <= 0) return "—";
  if (px >= 1000) return px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (px >= 1) return px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (px >= 0.001) return px.toFixed(4);
  return <SubscriptAmount value={px} />;
}

function fmtSizePct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct) || pct < 0) return "—";
  if (pct > 0 && pct < 0.1) return "< 0.1%";
  return `${pct.toFixed(2)}%`;
}

function fmtVolPct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct) || pct < 0) return "—";
  if (pct >= 100) return `${pct.toFixed(0)}% of vol`;
  return `${pct.toFixed(2)}% of vol`;
}

function fmtAvgMult(mult: number | null): string {
  if (mult == null || !Number.isFinite(mult) || mult < 0) return "—";
  if (mult === 0) return "0x avg";
  if (mult < 0.01) return "<0.01x avg";
  if (mult < 10) return `${mult.toFixed(mult < 1 ? 2 : 1)}x avg`;
  return `${Math.round(mult)}x avg`;
}

function describeTime(ts: number | null, now: number) {
  if (ts == null || !Number.isFinite(ts)) {
    return { badge: null as "recent" | "today" | "yesterday" | "older" | null, badgeLabel: "", relative: "—", exact: "" };
  }
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  let relative: string;
  if (diffSec < 60) relative = `${diffSec} second${diffSec === 1 ? "" : "s"} ago`;
  else if (diffSec < 3600) {
    const m = Math.floor(diffSec / 60);
    relative = `${m} minute${m === 1 ? "" : "s"} ago`;
  } else if (diffSec < 86_400) {
    const h = Math.floor(diffSec / 3600);
    relative = `${h} hour${h === 1 ? "" : "s"} ago`;
  } else {
    const d = Math.floor(diffSec / 86_400);
    relative = `${d} day${d === 1 ? "" : "s"} ago`;
  }

  const d = new Date(ts);
  const nowD = new Date(now);
  const startOfToday = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;

  let badge: "recent" | "today" | "yesterday" | "older";
  let badgeLabel: string;
  if (diffSec < 3600) {
    badge = "recent";
    badgeLabel = "Recent";
  } else if (ts >= startOfToday) {
    badge = "today";
    badgeLabel = "Today";
  } else if (ts >= startOfYesterday) {
    badge = "yesterday";
    badgeLabel = "Yesterday";
  } else {
    badge = "older";
    badgeLabel = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }

  const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const timePart = d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
    .replace(" ", "");
  return { badge, badgeLabel, relative, exact: `${datePart} (${timePart})` };
}

type NormalizedAction = "deposit" | "withdraw" | "swap" | "other";

function normalizeAction(rawType: string): NormalizedAction {
  const t = rawType.toLowerCase();
  if (t === "swap" || t === "exchange") return "swap";
  if (t === "deposit" || t === "mint" || t === "provide_liquidity" || t === "add_liquidity") return "deposit";
  if (t === "withdraw" || t === "burn" || t === "withdraw_liquidity" || t === "remove_liquidity" || t === "collect") return "withdraw";
  return "other";
}

function HeaderTip({ label, tip, align = "right" }: { label: string; tip: string; align?: "left" | "right" }) {
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: align === "right" ? "flex-end" : "flex-start",
        gap: "4px",
      }}
    >
      <span>{label}</span>
      <Tooltip title={tip} arrow placement="top">
        <InfoOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.34)", cursor: "help" }} />
      </Tooltip>
    </Box>
  );
}

/** Optional header toggle button for Pool Activity cards (`Base / Quote ⇄`). */
export function BaseQuoteToggle({
  baseCode,
  quoteCode,
  inverted,
  onToggle,
}: {
  baseCode: string;
  quoteCode: string;
  inverted: boolean;
  onToggle: () => void;
}) {
  const left = inverted ? quoteCode : baseCode;
  const right = inverted ? baseCode : quoteCode;
  return (
    <Tooltip title={`Showing ${left} priced in ${right}. Click to flip Base / Quote.`} arrow placement="top">
      <ButtonBase
        type="button"
        onClick={onToggle}
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          height: "32px",
          px: "12px",
          borderRadius: "10px",
          backgroundColor: "rgba(255,255,255,0.03)",
          border: "1px solid rgba(255,255,255,0.09)",
          color: "rgba(255,255,255,0.78)",
          fontSize: "12.5px",
          fontWeight: 500,
          transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
          "&:hover": {
            backgroundColor: "rgba(255,255,255,0.07)",
            borderColor: "rgba(255,255,255,0.16)",
            color: "#FFFFFF",
          },
        }}
      >
        <span>
          {left} / {right}
        </span>
        <SwapHorizRoundedIcon sx={{ fontSize: "15px", opacity: 0.72 }} />
      </ButtonBase>
    </Tooltip>
  );
}

const TH_SX = {
  py: "10px",
  px: "12px",
  fontSize: "12px",
  fontWeight: 500,
  color: "rgba(255,255,255,0.44)",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  whiteSpace: "nowrap",
  userSelect: "none",
} as const;

const TD_SX = {
  py: "14px",
  px: "12px",
  verticalAlign: "middle",
  borderBottom: "1px solid rgba(255,255,255,0.055)",
} as const;

export default function EarnActivityTable({
  mode,
  rows,
  loading,
  emptyText = "No recent activity",
  tvlUsd,
  volume24hUsd,
  avgUsd: avgUsdProp,
  baseCode,
  quoteCode,
  inverted = false,
  pageSize = 10,
}: Props) {
  const [page, setPage] = useState(0);
  const now = Date.now();

  const effBase = (inverted ? quoteCode : baseCode)?.toUpperCase() ?? "";
  const effQuote = (inverted ? baseCode : quoteCode)?.toUpperCase() ?? "";

  // Compute USD value per row (for swaps: average of priced legs or single priced leg; for deposit/withdraw: sum of legs).
  const enriched = useMemo(() => {
    const items = rows.map((row) => {
      const action = normalizeAction(row.type);
      let usd = row.usd != null && Number.isFinite(row.usd) ? Math.abs(row.usd) : null;
      if (usd == null && row.legs.length > 0) {
        const legUsds = row.legs
          .map((l) => (l.priceUsd != null && Number.isFinite(l.priceUsd) ? Math.abs(l.amount) * l.priceUsd : null))
          .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
        if (legUsds.length > 0) {
          if (action === "swap") {
            usd = legUsds.reduce((s, v) => s + v, 0) / legUsds.length;
          } else if (legUsds.length === row.legs.length) {
            usd = legUsds.reduce((s, v) => s + v, 0);
          } else {
            usd = legUsds.reduce((s, v) => s + v, 0);
          }
        }
      }

      // Determine swap side (Buy vs Sell of effective Base) and ordered sold -> bought legs.
      let swapSide: "buy" | "sell" | null = null;
      let soldLeg: ActivityLeg | null = null;
      let boughtLeg: ActivityLeg | null = null;
      if (action === "swap" && row.legs.length >= 2) {
        if (row.signed) {
          soldLeg = row.legs.find((l) => l.amount < 0) ?? row.legs[0];
          boughtLeg = row.legs.find((l) => l.amount > 0) ?? row.legs[1];
        } else {
          soldLeg = row.legs[0];
          boughtLeg = row.legs[1];
        }
        if (row.signed && soldLeg && boughtLeg && effBase) {
          if (boughtLeg.code.toUpperCase() === effBase) swapSide = "buy";
          else if (soldLeg.code.toUpperCase() === effBase) swapSide = "sell";
        }
      }

      // Execution price for swaps: Quote per 1 Base.
      let execPrice: number | null = null;
      let execPairLabel = "";
      if (action === "swap" && soldLeg && boughtLeg) {
        const baseLeg =
          row.legs.find((l) => l.code.toUpperCase() === effBase) ?? soldLeg;
        const quoteLeg =
          row.legs.find((l) => l !== baseLeg) ?? boughtLeg;
        const bAmt = Math.abs(baseLeg.amount);
        const qAmt = Math.abs(quoteLeg.amount);
        if (bAmt > 0 && qAmt > 0) {
          execPrice = qAmt / bAmt;
          execPairLabel = `${quoteLeg.code} / ${baseLeg.code}`;
        }
      }

      return { row, action, usd, swapSide, soldLeg, boughtLeg, execPrice, execPairLabel };
    });

    // Compute live average transaction USD size & fallback 24h volume across visible activity if not supplied.
    let sumUsd = 0;
    let cntUsd = 0;
    let derivedVol24 = 0;
    const cut24 = now - 86_400_000;
    for (const it of items) {
      if (it.usd != null && it.usd > 0) {
        sumUsd += it.usd;
        cntUsd++;
        if (it.row.time != null && it.row.time >= cut24) derivedVol24 += it.usd;
      }
    }
    const avgUsd = avgUsdProp != null && avgUsdProp > 0 ? avgUsdProp : cntUsd > 0 ? sumUsd / cntUsd : null;
    const vol24 = volume24hUsd != null && volume24hUsd > 0 ? volume24hUsd : derivedVol24 > 0 ? derivedVol24 : null;
    return { items, avgUsd, vol24 };
  }, [rows, effBase, avgUsdProp, volume24hUsd, now]);

  const totalPages = Math.max(1, Math.ceil(enriched.items.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = enriched.items.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <Box sx={{ width: "100%" }}>
      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "780px" }}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "18%" }}>
              Time
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "15%" }}>
              Type
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "11%" }}>
              Value
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "22%", pl: "20px" }}>
              Tokens
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "13%" }}>
              <HeaderTip
                label="Price"
                tip={
                  mode === "pool"
                    ? "Execution price for swaps (in Quote / Base) or live USD token prices for liquidity actions."
                    : "Current USD price of each underlying vault asset."
                }
              />
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "10%" }}>
              <HeaderTip
                label="Size"
                tip={`Transaction value as a percentage of total ${mode === "pool" ? "pool" : "vault"} TVL.`}
              />
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "11%" }}>
              <HeaderTip
                label="Impact"
                tip="Share of 24h volume and multiple of average activity size."
              />
            </Box>
          </Box>
        </Box>

        <Box component="tbody">
          {loading && rows.length === 0 ? (
            Array.from({ length: 5 }).map((_, i) => (
              <Box component="tr" key={`sk-${i}`}>
                <Box component="td" sx={TD_SX}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <Shimmer on width="4.5rem" height="0.75rem" />
                    <Shimmer on width="7.5rem" height="0.95rem" />
                    <Shimmer on width="8.5rem" height="0.75rem" />
                  </Box>
                </Box>
                <Box component="td" sx={TD_SX}>
                  <Shimmer on width="5.5rem" height="1.6rem" />
                </Box>
                <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                  <Box sx={{ display: "inline-block" }}>
                    <Shimmer on width="4rem" height="1rem" />
                  </Box>
                </Box>
                <Box component="td" sx={{ ...TD_SX, pl: "20px" }}>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <Shimmer on width="7.5rem" height="1rem" />
                    <Shimmer on width="6.5rem" height="1rem" />
                  </Box>
                </Box>
                <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                  <Box sx={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "6px" }}>
                    <Shimmer on width="4.5rem" height="1rem" />
                    <Shimmer on width="3.5rem" height="0.8rem" />
                  </Box>
                </Box>
                <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                  <Box sx={{ display: "inline-block" }}>
                    <Shimmer on width="3.5rem" height="1rem" />
                  </Box>
                </Box>
                <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                  <Box sx={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: "6px" }}>
                    <Shimmer on width="5rem" height="1rem" />
                    <Shimmer on width="3.8rem" height="0.8rem" />
                  </Box>
                </Box>
              </Box>
            ))
          ) : pageRows.length === 0 ? (
            <Box component="tr">
              <Box component="td" colSpan={7} sx={{ py: "3rem", textAlign: "center" }}>
                <Typography sx={{ fontSize: "13.5px", color: "rgba(255,255,255,0.44)" }}>{emptyText}</Typography>
              </Box>
            </Box>
          ) : (
            pageRows.map(({ row, action, usd, swapSide, soldLeg, boughtLeg, execPrice, execPairLabel }) => {
              const tm = describeTime(row.time, now);
              const sizePct = usd != null && tvlUsd != null && tvlUsd > 0 ? (usd / tvlUsd) * 100 : null;
              const volPct = usd != null && enriched.vol24 != null && enriched.vol24 > 0 ? (usd / enriched.vol24) * 100 : null;
              const avgMult = usd != null && enriched.avgUsd != null && enriched.avgUsd > 0 ? usd / enriched.avgUsd : null;

              const valueSign: "+" | "-" | "" =
                action === "deposit" || swapSide === "buy"
                  ? "+"
                  : action === "withdraw" || swapSide === "sell"
                    ? "-"
                    : "";
              const valueColor =
                valueSign === "+" ? GREEN : valueSign === "-" ? RED : "#FFFFFF";

              const nonZeroLegs = row.legs.filter((l) => Math.abs(l.amount) > 0);
              const displayLegs = nonZeroLegs.length > 0 ? nonZeroLegs : row.legs;

              return (
                <Box
                  component="tr"
                  key={row.id}
                  sx={{
                    transition: "background-color 120ms ease",
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.02)" },
                    "&:last-of-type td": { borderBottom: "none" },
                  }}
                >
                  {/* 1. Time */}
                  <Box component="td" sx={TD_SX}>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                      {tm.badge && (
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            fontSize: "11.5px",
                            fontWeight: 500,
                            lineHeight: "15px",
                            color:
                              tm.badge === "recent"
                                ? GREEN
                                : tm.badge === "yesterday"
                                  ? AMBER
                                  : "rgba(255,255,255,0.48)",
                          }}
                        >
                          {tm.badge === "recent" ? <BoltIcon /> : <CalendarIcon />}
                          <span>{tm.badgeLabel}</span>
                        </Box>
                      )}
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <Typography
                          sx={{
                            fontSize: "13px",
                            fontWeight: 600,
                            lineHeight: "18px",
                            color: "#FFFFFF",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {tm.relative}
                        </Typography>
                        {row.tx && (
                          <Tooltip title="View transaction on Stellar Expert" arrow placement="top">
                            <Box
                              component="a"
                              href={explorerTx(row.tx)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="View transaction"
                              sx={{
                                display: "inline-flex",
                                alignItems: "center",
                                color: BLUE,
                                opacity: 0.78,
                                transition: "opacity 120ms ease",
                                "&:hover": { opacity: 1 },
                              }}
                            >
                              <OpenInNewRoundedIcon sx={{ fontSize: "13px" }} />
                            </Box>
                          </Tooltip>
                        )}
                      </Box>
                      {tm.exact && (
                        <Typography
                          sx={{
                            fontSize: "11.5px",
                            lineHeight: "15px",
                            color: "rgba(255,255,255,0.40)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {tm.exact}
                        </Typography>
                      )}
                    </Box>
                  </Box>

                  {/* 2. Type */}
                  <Box component="td" sx={TD_SX}>
                    {action === "deposit" ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          px: "10px",
                          py: "4px",
                          borderRadius: "999px",
                          backgroundColor: "rgba(55, 174, 127, 0.14)",
                          color: GREEN,
                          fontSize: "12.5px",
                          fontWeight: 500,
                          lineHeight: "16px",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <ArrowDownIcon />
                        <span>Deposit</span>
                      </Box>
                    ) : action === "withdraw" ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "5px",
                          px: "10px",
                          py: "4px",
                          borderRadius: "999px",
                          backgroundColor: "rgba(235, 87, 87, 0.14)",
                          color: RED,
                          fontSize: "12.5px",
                          fontWeight: 500,
                          lineHeight: "16px",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <ArrowUpIcon />
                        <span>Withdraw</span>
                      </Box>
                    ) : action === "swap" ? (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          pl: "10px",
                          pr: swapSide ? "3px" : "10px",
                          py: "3px",
                          borderRadius: "999px",
                          backgroundColor: "rgba(91, 156, 246, 0.10)",
                          border: "1px solid rgba(91, 156, 246, 0.16)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        <Typography sx={{ fontSize: "12.5px", fontWeight: 500, lineHeight: "16px", color: BLUE }}>
                          Swap
                        </Typography>
                        {swapSide && (
                          <Box
                            sx={{
                              display: "inline-flex",
                              alignItems: "center",
                              px: "7px",
                              py: "2px",
                              borderRadius: "999px",
                              fontSize: "11.5px",
                              fontWeight: 500,
                              lineHeight: "14px",
                              backgroundColor: swapSide === "buy" ? "rgba(55, 174, 127, 0.16)" : "rgba(235, 87, 87, 0.16)",
                              color: swapSide === "buy" ? GREEN : RED,
                            }}
                          >
                            {swapSide === "buy" ? "+ Buy" : "− Sell"}
                          </Box>
                        )}
                      </Box>
                    ) : (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          px: "10px",
                          py: "4px",
                          borderRadius: "999px",
                          backgroundColor: "rgba(255,255,255,0.06)",
                          color: "rgba(255,255,255,0.75)",
                          fontSize: "12.5px",
                          fontWeight: 500,
                          textTransform: "capitalize",
                        }}
                      >
                        {row.type.replace(/_/g, " ")}
                      </Box>
                    )}
                  </Box>

                  {/* 3. Value */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    <Typography
                      sx={{
                        fontSize: "13.5px",
                        fontWeight: 600,
                        fontVariantNumeric: "tabular-nums",
                        color: valueColor,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {fmtUsdSigned(usd, valueSign)}
                    </Typography>
                  </Box>

                  {/* 4. Tokens */}
                  <Box component="td" sx={{ ...TD_SX, pl: "20px" }}>
                    {action === "swap" && soldLeg && boughtLeg ? (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "1px" }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "7px" }}>
                          <TokenLogo code={soldLeg.code} issuer={soldLeg.issuer} contract={soldLeg.contract} size="18px" />
                          <Typography
                            component="span"
                            sx={{
                              fontSize: "13.5px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                              fontVariantNumeric: "tabular-nums",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <SubscriptAmount value={soldLeg.amount} />
                          </Typography>
                          <Typography
                            component="span"
                            sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.44)", whiteSpace: "nowrap" }}
                          >
                            <TokenName code={soldLeg.code} />
                          </Typography>
                        </Box>
                        <Box
                          sx={{
                            pl: "4px",
                            fontSize: "10px",
                            lineHeight: "10px",
                            color: "rgba(255,255,255,0.40)",
                            userSelect: "none",
                          }}
                        >
                          ↓
                        </Box>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "7px" }}>
                          <TokenLogo code={boughtLeg.code} issuer={boughtLeg.issuer} contract={boughtLeg.contract} size="18px" />
                          <Typography
                            component="span"
                            sx={{
                              fontSize: "13.5px",
                              fontWeight: 600,
                              color: "#FFFFFF",
                              fontVariantNumeric: "tabular-nums",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <SubscriptAmount value={boughtLeg.amount} />
                          </Typography>
                          <Typography
                            component="span"
                            sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.44)", whiteSpace: "nowrap" }}
                          >
                            <TokenName code={boughtLeg.code} />
                          </Typography>
                        </Box>
                      </Box>
                    ) : displayLegs.length > 0 ? (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                        {displayLegs.map((leg, idx) => (
                          <Box key={`${leg.code}:${idx}`} sx={{ display: "flex", alignItems: "center", gap: "7px" }}>
                            <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="18px" />
                            <Typography
                              component="span"
                              sx={{
                                fontSize: "13.5px",
                                fontWeight: 600,
                                color: "#FFFFFF",
                                fontVariantNumeric: "tabular-nums",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <SubscriptAmount value={leg.amount} />
                            </Typography>
                            <Typography
                              component="span"
                              sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.44)", whiteSpace: "nowrap" }}
                            >
                              <TokenName code={leg.code} />
                            </Typography>
                          </Box>
                        ))}
                      </Box>
                    ) : (
                      <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.40)" }}>—</Typography>
                    )}
                  </Box>

                  {/* 5. Price */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    {action === "swap" && execPrice != null ? (
                      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                        <Typography
                          sx={{
                            fontSize: "13.5px",
                            fontWeight: 600,
                            color: "#FFFFFF",
                            fontVariantNumeric: "tabular-nums",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {fmtExecPrice(execPrice)}
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: "11.5px",
                            color: "rgba(255,255,255,0.42)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {execPairLabel || (effQuote && effBase ? `${effQuote} / ${effBase}` : "")}
                        </Typography>
                      </Box>
                    ) : (
                      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "6px" }}>
                        {displayLegs.map((leg, idx) => (
                          <Typography
                            key={`px:${leg.code}:${idx}`}
                            sx={{
                              fontSize: "13.5px",
                              fontWeight: 600,
                              color: leg.priceUsd != null ? "#FFFFFF" : "rgba(255,255,255,0.40)",
                              fontVariantNumeric: "tabular-nums",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {fmtTokenPrice(leg.priceUsd)}
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </Box>

                  {/* 6. Size (% of TVL) */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "flex-end", gap: "6px" }}>
                      <MiniPie pct={sizePct} />
                      <Typography
                        sx={{
                          fontSize: "13px",
                          fontWeight: 500,
                          color: "rgba(255,255,255,0.78)",
                          fontVariantNumeric: "tabular-nums",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {fmtSizePct(sizePct)}
                      </Typography>
                    </Box>
                  </Box>

                  {/* 7. Impact (% of vol + Nx avg) */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "3px" }}>
                      <Typography
                        sx={{
                          fontSize: "13px",
                          fontWeight: 600,
                          color: "#FFFFFF",
                          fontVariantNumeric: "tabular-nums",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {fmtVolPct(volPct)}
                      </Typography>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <AvgDot mult={avgMult} />
                        <Typography
                          sx={{
                            fontSize: "11.5px",
                            color: "rgba(255,255,255,0.44)",
                            fontVariantNumeric: "tabular-nums",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {fmtAvgMult(avgMult)}
                        </Typography>
                      </Box>
                    </Box>
                  </Box>
                </Box>
              );
            })
          )}
        </Box>
      </Box>

      {totalPages > 1 && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            pt: "12px",
            px: "4px",
            borderTop: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.44)" }}>
            Page {safePage + 1} of {totalPages} · {enriched.items.length} events
          </Typography>
          <Box sx={{ display: "flex", gap: "6px" }}>
            <ButtonBase
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              sx={{
                px: "10px",
                py: "5px",
                borderRadius: "8px",
                fontSize: "12px",
                fontWeight: 500,
                color: safePage === 0 ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.78)",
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
                px: "10px",
                py: "5px",
                borderRadius: "8px",
                fontSize: "12px",
                fontWeight: 500,
                color: safePage >= totalPages - 1 ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.78)",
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
