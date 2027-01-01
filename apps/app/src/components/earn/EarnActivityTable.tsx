"use client";

import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Popover from "@mui/material/Popover";
import Skeleton from "@mui/material/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import TokenLogo from "@/components/common/TokenLogo";
import TokenName from "@/components/common/TokenName";
import { explorerTx } from "@/lib/tx";

// Exact Portals dark-theme semantic tokens (matched to portals-asset/assets/style-*.css)
const POSITIVE = "#37AE7F";
const POSITIVE_BG = "rgba(55, 174, 127, 0.12)";
const NEGATIVE = "#CE3A3A";
const NEGATIVE_BG = "rgba(206, 58, 58, 0.11)";
const INFORMATIVE = "#75A5FF";
const IMPORTANT = "#D48655";
const TEXT_PRIMARY = "#FFFFFF";
const TEXT_SECONDARY = "rgba(255, 255, 255, 0.60)";
const TEXT_TERTIARY = "rgba(255, 255, 255, 0.44)";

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
  mode: "vault" | "pool" | "lending";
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

// ---------- Lucide icons (matching Portals markup) ----------

function ZapIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

function ExternalLinkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}

function ArrowUpFromLineIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="m18 9-6-6-6 6" />
      <path d="M12 3v14" />
      <path d="M5 21h14" />
    </svg>
  );
}

function ArrowDownToLineIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M12 17V3" />
      <path d="m6 11 6 6 6-6" />
      <path d="M19 21H5" />
    </svg>
  );
}

function LandmarkIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <line x1="3" x2="21" y1="22" y2="22" />
      <line x1="6" x2="6" y1="18" y2="11" />
      <line x1="10" x2="10" y1="18" y2="11" />
      <line x1="14" x2="14" y1="18" y2="11" />
      <line x1="18" x2="18" y1="18" y2="11" />
      <polygon points="12 2 20 7 4 7" />
    </svg>
  );
}

function WalletRepayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect width="18" height="13" x="3" y="7" rx="2" />
      <path d="M5 7V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2" />
      <path d="M16 13.5h.01" />
    </svg>
  );
}

function SwapDownCaret() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** Exact Portals 16px circular pie gauge (`stroke-dasharray` over r=4, circumference 25.1327). */
function SizePie({ pct }: { pct: number | null }) {
  const circ = 2 * Math.PI * 4; // 25.1327412...
  const clamped = pct != null && Number.isFinite(pct) && pct > 0 ? Math.min(100, Math.max(2.5, pct)) : 0;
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
        color: "#FFFFFF",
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

/** Signal tier badge matching Portals Impact secondary indicator (`Minimal` / `Low` / `Medium` / `High`). */
function ImpactSignalBadge({ mult }: { mult: number | null }) {
  const tier =
    mult == null || !Number.isFinite(mult) || mult < 0.5
      ? { label: "Minimal", color: TEXT_SECONDARY, bars: 0 }
      : mult < 2
        ? { label: "Low", color: TEXT_SECONDARY, bars: 1 }
        : mult < 5
          ? { label: "Medium", color: IMPORTANT, bars: 2 }
          : { label: "High", color: POSITIVE, bars: 3 };

  return (
    <Tooltip title={`${tier.label} relative impact`} arrow placement="top">
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "20px",
          height: "20px",
          borderRadius: "9999px",
          backgroundColor: "rgba(255, 255, 255, 0.05)",
          border: "1px solid rgba(255, 255, 255, 0.07)",
          color: tier.color,
          flexShrink: 0,
        }}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 20h.01" />
          {tier.bars >= 1 && <path d="M9 20v-4" />}
          {tier.bars >= 2 && <path d="M14 20v-9" />}
          {tier.bars >= 3 && <path d="M19 20V6" />}
        </svg>
      </Box>
    </Tooltip>
  );
}

// ---------- Formatting helpers ----------

/** Formats numbers cleanly as full decimal strings (no subscript or scientific notation). */
function FormattedAmount({ value, prefix = "" }: { value: number; prefix?: string }) {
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
  const exp = abs.toExponential(3);
  const m = exp.match(/^(\d)\.(\d+)e-(\d+)$/);
  if (m) {
    const zeros = Math.min(12, Math.max(0, Number(m[3]) - 1));
    const sig = (m[1] + m[2]).replace(/0+$/, "").slice(0, 4);
    return (
      <>
        {prefix}0.{"0".repeat(zeros)}
        {sig}
      </>
    );
  }
  return (
    <>
      {prefix}
      {abs.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")}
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
  return <FormattedAmount value={px} prefix="$" />;
}

function fmtExecPrice(px: number): ReactNode {
  if (!Number.isFinite(px) || px <= 0) return "—";
  if (px >= 1000) return px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (px >= 1) return px.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (px >= 0.001) return px.toFixed(4);
  return <FormattedAmount value={px} />;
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
  if (mult < 10) return `${mult.toFixed(2)}x avg`;
  return `${mult.toFixed(1)}x avg`;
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

type NormalizedAction = "deposit" | "withdraw" | "swap" | "supply" | "borrow" | "repay" | "multiply" | "liquidate" | "other";

function normalizeAction(rawType: string): NormalizedAction {
  const t = rawType.toLowerCase();
  if (t === "swap" || t === "exchange") return "swap";
  if (t === "supply" || t === "supply_collateral") return "supply";
  if (t === "borrow") return "borrow";
  if (t === "repay") return "repay";
  if (t === "multiply" || t === "leverage" || t === "flash_loan") return "multiply";
  if (t === "liquidate" || t === "liquidation" || t === "fill_auction" || t === "new_auction") return "liquidate";
  if (t === "deposit" || t === "mint" || t === "provide_liquidity" || t === "add_liquidity") return "deposit";
  if (t === "withdraw" || t === "withdraw_collateral" || t === "burn" || t === "withdraw_liquidity" || t === "remove_liquidity" || t === "collect") return "withdraw";
  return "other";
}

function HeaderTip({
  label,
  tip,
  align = "right",
}: {
  label: string;
  tip: string;
  align?: "left" | "center" | "right";
}) {
  return (
    <Tooltip title={tip} arrow placement="top">
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
          gap: "4px",
          cursor: "help",
        }}
      >
        <span>{label}</span>
        <InfoOutlinedIcon sx={{ fontSize: "14px", color: "rgba(255,255,255,0.34)" }} />
      </Box>
    </Tooltip>
  );
}

/** Header toggle button for Pool Activity cards (`Base / Quote ⇄`), matching Portals screenshot. */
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
          height: "36px",
          px: "14px",
          borderRadius: "10px",
          backgroundColor: "rgba(255,255,255,0.03)",
          border: "1px solid rgba(255,255,255,0.09)",
          color: "rgba(255,255,255,0.78)",
          fontSize: "13.5px",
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
        <SwapHorizRoundedIcon sx={{ fontSize: "16px", opacity: 0.72 }} />
      </ButtonBase>
    </Tooltip>
  );
}

/** All / My activity pill + dropdown, matching the vault index filter pills. */
export type ActivityScope = "all" | "mine";

function ChevronDownSm({ rotated }: { rotated?: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{
        transition: "transform 140ms ease",
        transform: rotated ? "rotate(180deg)" : "none",
        flexShrink: 0,
      }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ActivityScopeToggle({
  scope,
  onChange,
  disabled = false,
  disabledHint = "Connect wallet to see your activity",
}: {
  scope: ActivityScope;
  onChange: (scope: ActivityScope) => void;
  disabled?: boolean;
  disabledHint?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const active = scope === "mine";
  const options: { key: ActivityScope; label: string }[] = [
    { key: "all", label: "All activity" },
    { key: "mine", label: "My activity" },
  ];

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          height: "28px",
          px: "10px",
          borderRadius: "9999px",
          border: "1px solid",
          borderColor: active || anchor ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.12)",
          backgroundColor: active || anchor ? "rgba(255, 255, 255, 0.07)" : "transparent",
          color: active || anchor ? "#FFFFFF" : "rgba(255, 255, 255, 0.6)",
          fontSize: "13px",
          fontWeight: 500,
          lineHeight: "18px",
          whiteSpace: "nowrap",
          transition: "background-color 120ms ease, border-color 120ms ease, color 120ms ease",
          "&:hover": {
            color: "#FFFFFF",
            borderColor: "rgba(255, 255, 255, 0.24)",
            backgroundColor: "rgba(255, 255, 255, 0.05)",
          },
        }}
      >
        {active ? "My activity" : "All activity"}
        <ChevronDownSm rotated={Boolean(anchor)} />
      </ButtonBase>

      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: {
              mt: "6px",
              borderRadius: "14px",
              backgroundColor: "#141414",
              backgroundImage: "none",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
              p: "10px",
              minWidth: "180px",
            },
          },
        }}
      >
        <Box role="menu" sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {options.map((o) => {
            const selected = scope === o.key;
            const optionDisabled = disabled && o.key === "mine";
            const row = (
              <ButtonBase
                key={o.key}
                role="menuitemradio"
                aria-checked={selected}
                disabled={optionDisabled}
                onClick={() => {
                  onChange(o.key);
                  setAnchor(null);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  width: "100%",
                  px: "10px",
                  py: "7px",
                  borderRadius: "8px",
                  color: optionDisabled ? "rgba(255,255,255,0.3)" : selected ? "#FFFFFF" : "rgba(255,255,255,0.6)",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  fontSize: "13px",
                  fontWeight: 500,
                  lineHeight: "18px",
                  "&:hover:not(:disabled)": {
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    color: "#FFFFFF",
                  },
                }}
              >
                {o.label}
                {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: "#37AE7F" }} />}
              </ButtonBase>
            );
            return optionDisabled ? (
              <Tooltip key={o.key} title={disabledHint} arrow placement="left">
                <span>{row}</span>
              </Tooltip>
            ) : (
              row
            );
          })}
        </Box>
      </Popover>
    </>
  );
}

/** Generic filter dropdown pill matching ActivityScopeToggle (28px rounded-full pill + Popover menu). */
export function ActivityFilterPill<T extends string>({
  value,
  options,
  onChange,
  defaultValue,
}: {
  value: T;
  options: readonly { key: T; label: string }[];
  onChange: (next: T) => void;
  defaultValue?: T;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const current = options.find((o) => o.key === value) ?? options[0];
  const active = defaultValue != null ? value !== defaultValue : value !== options[0]?.key;

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          height: "28px",
          px: "10px",
          borderRadius: "9999px",
          border: "1px solid",
          borderColor: active || anchor ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.12)",
          backgroundColor: active || anchor ? "rgba(255, 255, 255, 0.07)" : "transparent",
          color: active || anchor ? "#FFFFFF" : "rgba(255, 255, 255, 0.6)",
          fontSize: "13px",
          fontWeight: 500,
          lineHeight: "18px",
          whiteSpace: "nowrap",
          transition: "background-color 120ms ease, border-color 120ms ease, color 120ms ease",
          "&:hover": {
            color: "#FFFFFF",
            borderColor: "rgba(255, 255, 255, 0.24)",
            backgroundColor: "rgba(255, 255, 255, 0.05)",
          },
        }}
      >
        {current?.label ?? value}
        <ChevronDownSm rotated={Boolean(anchor)} />
      </ButtonBase>

      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: {
              mt: "6px",
              borderRadius: "14px",
              backgroundColor: "#141414",
              backgroundImage: "none",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
              p: "10px",
              minWidth: "170px",
            },
          },
        }}
      >
        <Box role="menu" sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {options.map((o) => {
            const selected = value === o.key;
            return (
              <ButtonBase
                key={o.key}
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  onChange(o.key);
                  setAnchor(null);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  width: "100%",
                  px: "10px",
                  py: "7px",
                  borderRadius: "8px",
                  color: selected ? "#FFFFFF" : "rgba(255,255,255,0.6)",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  fontSize: "13px",
                  fontWeight: 500,
                  lineHeight: "18px",
                  "&:hover": {
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    color: "#FFFFFF",
                  },
                }}
              >
                {o.label}
                {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: "#37AE7F" }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>
    </>
  );
}

// Portals bodyS typography (15px / 20px / 500) & bodyXs (13px / 18px / 500)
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
  py: "16px",
  px: "14px",
  verticalAlign: "middle",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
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

  const enriched = useMemo(() => {
    const items = rows.map((row) => {
      const action = normalizeAction(row.type);
      let usd = row.usd != null && Number.isFinite(row.usd) && Math.abs(row.usd) > 0 ? Math.abs(row.usd) : null;
      if (usd == null && row.legs.length > 0) {
        const legUsds = row.legs
          .map((l) => (l.priceUsd != null && Number.isFinite(l.priceUsd) && l.priceUsd > 0 ? Math.abs(l.amount) * l.priceUsd : null))
          .filter((v): v is number => v != null && Number.isFinite(v) && v > 0);
        if (legUsds.length > 0) {
          usd = action === "swap"
            ? legUsds.reduce((s, v) => s + v, 0) / legUsds.length
            : legUsds.reduce((s, v) => s + v, 0);
        }
      }

      // Swap direction (Buy vs Sell relative to effective Base) and ordered sold -> bought legs.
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
        const baseLeg = row.legs.find((l) => l.code.toUpperCase() === effBase) ?? soldLeg;
        const quoteLeg = row.legs.find((l) => l !== baseLeg) ?? boughtLeg;
        const bAmt = Math.abs(baseLeg.amount);
        const qAmt = Math.abs(quoteLeg.amount);
        if (bAmt > 0 && qAmt > 0) {
          execPrice = qAmt / bAmt;
          execPairLabel = `${quoteLeg.code} / ${baseLeg.code}`;
        }
      }

      return { row, action, usd, swapSide, soldLeg, boughtLeg, execPrice, execPairLabel };
    });

    // Live average transaction USD size & 24h volume (with fallback to 24h sum of visible activity).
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
    const vol24 =
      volume24hUsd != null && volume24hUsd > 0
        ? volume24hUsd
        : derivedVol24 > 0
          ? derivedVol24
          : null;
    return { items, avgUsd, vol24 };
  }, [rows, effBase, avgUsdProp, volume24hUsd, now]);

  const totalPages = Math.max(1, Math.ceil(enriched.items.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = enriched.items.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const renderTypePill = (action: NormalizedAction, rawType: string, swapSide: "buy" | "sell" | null) => {
    if (action === "deposit" || action === "supply") {
      return (
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            px: "10px",
            py: "3px",
            borderRadius: "9999px",
            backgroundColor: POSITIVE_BG,
            color: POSITIVE,
            ...BODY_S,
            fontSize: { xs: "13.5px", md: "15px" },
            whiteSpace: "nowrap",
          }}
        >
          <ArrowDownToLineIcon />
          <span>{mode === "lending" || action === "supply" ? "Supply" : "Deposit"}</span>
        </Box>
      );
    }
    if (action === "withdraw") {
      return (
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            px: "10px",
            py: "3px",
            borderRadius: "9999px",
            backgroundColor: NEGATIVE_BG,
            color: NEGATIVE,
            ...BODY_S,
            fontSize: { xs: "13.5px", md: "15px" },
            whiteSpace: "nowrap",
          }}
        >
          <ArrowUpFromLineIcon />
          <span>Withdraw</span>
        </Box>
      );
    }
    if (action === "borrow" || action === "repay" || action === "multiply" || action === "liquidate") {
      return (
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            pl: "10px",
            pr: "3px",
            py: "2px",
            borderRadius: "9999px",
            backgroundColor: "rgba(212, 134, 85, 0.10)",
            whiteSpace: "nowrap",
          }}
        >
          <Typography component="span" sx={{ ...BODY_S, fontSize: { xs: "13.5px", md: "15px" }, color: IMPORTANT }}>
            Loan
          </Typography>
          <Box
            component="span"
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              px: "8px",
              py: "2px",
              borderRadius: "9999px",
              ...BODY_S,
              fontSize: { xs: "13px", md: "14px" },
              backgroundColor: action === "borrow" || action === "multiply" ? POSITIVE_BG : NEGATIVE_BG,
              color: action === "borrow" || action === "multiply" ? POSITIVE : NEGATIVE,
            }}
          >
            {action === "borrow" ? (
              <LandmarkIcon />
            ) : action === "repay" ? (
              <WalletRepayIcon />
            ) : action === "multiply" ? (
              <ZapIcon />
            ) : (
              <ArrowUpFromLineIcon />
            )}
            <span>
              {action === "borrow"
                ? "Borrow"
                : action === "repay"
                  ? "Repay"
                  : action === "multiply"
                    ? "Multiply"
                    : "Liquidate"}
            </span>
          </Box>
        </Box>
      );
    }
    if (action === "swap") {
      return (
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            pl: "10px",
            pr: swapSide ? "3px" : "10px",
            py: "2px",
            borderRadius: "9999px",
            backgroundColor: "rgba(255, 255, 255, 0.05)",
            whiteSpace: "nowrap",
          }}
        >
          <Typography component="span" sx={{ ...BODY_S, fontSize: { xs: "13.5px", md: "15px" }, color: INFORMATIVE }}>
            Swap
          </Typography>
          {swapSide && (
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                px: "8px",
                py: "2px",
                borderRadius: "9999px",
                ...BODY_S,
                fontSize: { xs: "13px", md: "14px" },
                backgroundColor: swapSide === "buy" ? POSITIVE_BG : NEGATIVE_BG,
                color: swapSide === "buy" ? POSITIVE : NEGATIVE,
              }}
            >
              {swapSide === "buy" ? "+ Buy" : "− Sell"}
            </Box>
          )}
        </Box>
      );
    }
    return (
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          px: "10px",
          py: "3px",
          borderRadius: "9999px",
          backgroundColor: "rgba(255,255,255,0.06)",
          color: TEXT_SECONDARY,
          ...BODY_S,
          fontSize: { xs: "13.5px", md: "15px" },
          textTransform: "capitalize",
        }}
      >
        {rawType.replace(/_/g, " ")}
      </Box>
    );
  };

  return (
    <Box sx={{ width: "100%" }}>
      {/* Mobile stacked activity cards — zero horizontal scrolling */}
      <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%", minWidth: 0 }}>
        {loading && rows.length === 0 ? (
          Array.from({ length: 5 }).map((_, i, arr) => (
            <Box
              key={`msk-${i}`}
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
                <Skeleton variant="rounded" width={92} height={26} sx={{ borderRadius: "9999px", bgcolor: "rgba(255,255,255,0.06)" }} />
                <Skeleton variant="rounded" width={76} height={20} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
              </Box>
              <Skeleton variant="rounded" width="60%" height={14} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
              <Skeleton variant="rounded" width="100%" height={36} sx={{ borderRadius: "10px", bgcolor: "rgba(255,255,255,0.05)" }} />
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                {[0, 1, 2].map((c) => (
                  <Box key={c} sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <Skeleton variant="rounded" width="48%" height={11} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                    <Skeleton variant="rounded" width="80%" height={15} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                  </Box>
                ))}
              </Box>
            </Box>
          ))
        ) : pageRows.length === 0 ? (
          <Box sx={{ py: "2.75rem", textAlign: "center" }}>
            <Typography sx={{ ...BODY_S, color: TEXT_TERTIARY }}>{emptyText}</Typography>
          </Box>
        ) : (
          pageRows.map(({ row, action, usd, swapSide, soldLeg, boughtLeg, execPrice, execPairLabel }, idx) => {
            const tm = describeTime(row.time, now);
            const sizePct = usd != null && tvlUsd != null && tvlUsd > 0 ? (usd / tvlUsd) * 100 : null;
            const volPct =
              usd != null
                ? enriched.vol24 != null && enriched.vol24 > 0
                  ? (usd / enriched.vol24) * 100
                  : 0
                : null;
            const avgMult = usd != null && enriched.avgUsd != null && enriched.avgUsd > 0 ? usd / enriched.avgUsd : null;

            const valueSign: "+" | "-" | "" =
              action === "deposit" || action === "supply" || action === "borrow" || action === "multiply" || swapSide === "buy"
                ? "+"
                : action === "withdraw" || action === "repay" || action === "liquidate" || swapSide === "sell"
                  ? "-"
                  : "";
            const valueColor =
              valueSign === "+" ? POSITIVE : valueSign === "-" ? NEGATIVE : TEXT_PRIMARY;

            const nonZeroLegs = row.legs.filter((l) => Math.abs(l.amount) > 0);
            const displayLegs = nonZeroLegs.length > 0 ? nonZeroLegs : row.legs;
            const isLast = idx === pageRows.length - 1;

            return (
              <Box
                key={`m-${row.id}`}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  px: "4px",
                  py: "14px",
                  minWidth: 0,
                  borderBottom: isLast ? "none" : "1px solid rgba(255,255,255,0.07)",
                }}
              >
                {/* Row 1: Type badge + signed USD value */}
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
                  <Box sx={{ minWidth: 0 }}>{renderTypePill(action, row.type, swapSide)}</Box>
                  <Typography sx={{ fontSize: "15px", lineHeight: "20px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: valueColor, flexShrink: 0 }} noWrap>
                    {fmtUsdSigned(usd, valueSign)}
                  </Typography>
                </Box>

                {/* Row 2: Time badge + relative / exact time + explorer link */}
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
                  <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px", minWidth: 0 }}>
                    {tm.badge && (
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          fontSize: "12px",
                          lineHeight: "15px",
                          fontWeight: 600,
                          color:
                            tm.badge === "recent"
                              ? POSITIVE
                              : tm.badge === "yesterday"
                                ? IMPORTANT
                                : TEXT_SECONDARY,
                        }}
                      >
                        {tm.badge === "recent" ? <ZapIcon /> : <CalendarIcon />}
                        <span>{tm.badgeLabel}</span>
                      </Box>
                    )}
                    <Typography sx={{ fontSize: "12.5px", lineHeight: "16px", fontWeight: 500, color: TEXT_PRIMARY }} noWrap>
                      {tm.relative}
                    </Typography>
                    {tm.exact && (
                      <Typography sx={{ fontSize: "11.5px", lineHeight: "15px", color: TEXT_TERTIARY }} noWrap>
                        · {tm.exact}
                      </Typography>
                    )}
                  </Box>
                  {row.tx && (
                    <Box
                      component="a"
                      href={explorerTx(row.tx)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="View transaction on explorer"
                      sx={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "26px",
                        height: "26px",
                        borderRadius: "8px",
                        border: "1px solid rgba(255,255,255,0.08)",
                        backgroundColor: "rgba(255,255,255,0.03)",
                        color: INFORMATIVE,
                        flexShrink: 0,
                      }}
                    >
                      <ExternalLinkIcon />
                    </Box>
                  )}
                </Box>

                {/* Row 3: Tokens moved */}
                <Box
                  sx={{
                    px: "10px",
                    py: "8px",
                    borderRadius: "12px",
                    backgroundColor: "rgba(255,255,255,0.025)",
                    border: "1px solid rgba(255,255,255,0.06)",
                  }}
                >
                  {action === "swap" && soldLeg && boughtLeg ? (
                    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <TokenLogo code={soldLeg.code} issuer={soldLeg.issuer} contract={soldLeg.contract} size="18px" />
                        <Typography component="span" sx={{ fontSize: "13.5px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }}>
                          <FormattedAmount value={soldLeg.amount} />
                        </Typography>
                        <Typography component="span" sx={{ fontSize: "12.5px", color: TEXT_SECONDARY }}>
                          <TokenName code={soldLeg.code} />
                        </Typography>
                      </Box>
                      <Typography component="span" sx={{ fontSize: "12px", color: TEXT_TERTIARY, px: "2px" }}>
                        →
                      </Typography>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        <TokenLogo code={boughtLeg.code} issuer={boughtLeg.issuer} contract={boughtLeg.contract} size="18px" />
                        <Typography component="span" sx={{ fontSize: "13.5px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }}>
                          <FormattedAmount value={boughtLeg.amount} />
                        </Typography>
                        <Typography component="span" sx={{ fontSize: "12.5px", color: TEXT_SECONDARY }}>
                          <TokenName code={boughtLeg.code} />
                        </Typography>
                      </Box>
                    </Box>
                  ) : displayLegs.length > 0 ? (
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
                      {displayLegs.map((leg, i) => (
                        <Box key={`ml:${leg.code}:${i}`} sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="18px" />
                          <Typography component="span" sx={{ fontSize: "13.5px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }}>
                            <FormattedAmount value={leg.amount} />
                          </Typography>
                          <Typography component="span" sx={{ fontSize: "12.5px", color: TEXT_SECONDARY }}>
                            <TokenName code={leg.code} />
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  ) : (
                    <Typography sx={{ fontSize: "13px", color: TEXT_TERTIARY }}>—</Typography>
                  )}
                </Box>

                {/* Row 4: 3-column metric strip (Price / Size / Impact) */}
                <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1.05fr) minmax(0, 0.85fr) minmax(0, 1.1fr)", gap: "8px", minWidth: 0 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                      Price
                    </Typography>
                    {action === "swap" && execPrice != null ? (
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "13px", lineHeight: "17px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                          {fmtExecPrice(execPrice)}
                        </Typography>
                        <Typography sx={{ fontSize: "11px", lineHeight: "14px", color: TEXT_SECONDARY }} noWrap>
                          {execPairLabel || (effQuote && effBase ? `${effQuote} / ${effBase}` : "")}
                        </Typography>
                      </Box>
                    ) : (
                      <Typography sx={{ fontSize: "13px", lineHeight: "17px", fontWeight: 600, color: displayLegs[0]?.priceUsd != null ? TEXT_PRIMARY : TEXT_TERTIARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                        {fmtTokenPrice(displayLegs[0]?.priceUsd)}
                      </Typography>
                    )}
                  </Box>

                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                      Size
                    </Typography>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", maxWidth: "100%" }}>
                      <SizePie pct={sizePct} />
                      <Typography sx={{ fontSize: "13px", lineHeight: "17px", fontWeight: 600, color: TEXT_SECONDARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                        {fmtSizePct(sizePct)}
                      </Typography>
                    </Box>
                  </Box>

                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: TEXT_TERTIARY, mb: "3px" }} noWrap>
                      Impact
                    </Typography>
                    <Typography sx={{ fontSize: "12.5px", lineHeight: "16px", fontWeight: 600, color: TEXT_PRIMARY, fontVariantNumeric: "tabular-nums" }} noWrap>
                      {fmtVolPct(volPct)}
                    </Typography>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", mt: "2px", maxWidth: "100%" }}>
                      <ImpactSignalBadge mult={avgMult} />
                      <Typography sx={{ fontSize: "11.5px", lineHeight: "15px", color: TEXT_SECONDARY, fontVariantNumeric: "tabular-nums" }} noWrap>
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

      {/* Desktop multi-column table */}
      <Box sx={{ display: { xs: "none", md: "block" }, width: "100%", overflowX: "auto" }}>
      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: "880px" }}>
        <Box component="thead">
          <Box component="tr">
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "18%" }}>
              Time
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "16%" }}>
              Type
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "11%" }}>
              Value
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "left", width: "22%", pl: "22px" }}>
              Tokens
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "right", width: "12%" }}>
              <HeaderTip
                label="Price"
                tip={
                  mode === "pool"
                    ? "Execution price for swaps (in Quote / Base) or live USD token prices for liquidity actions."
                    : mode === "lending"
                      ? "Current oracle / market USD price of each asset in the event."
                      : "Current USD price of each underlying vault asset."
                }
              />
            </Box>
            <Box component="th" sx={{ ...TH_SX, textAlign: "center", width: "10%" }}>
              <HeaderTip
                label="Size"
                align="center"
                tip={`Transaction value as a share of total ${mode === "pool" ? "pool" : mode === "lending" ? "market" : "vault"} TVL.`}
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
            <Box component="tr">
              <Box component="td" colSpan={7} sx={{ p: "12px 16px" }}>
                <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Skeleton
                      key={`sk-${i}`}
                      variant="rounded"
                      height={58}
                      sx={{ borderRadius: "12px", bgcolor: "rgba(255, 255, 255, 0.06)" }}
                    />
                  ))}
                </Box>
              </Box>
            </Box>
          ) : pageRows.length === 0 ? (
            <Box component="tr">
              <Box component="td" colSpan={7} sx={{ py: "3.25rem", textAlign: "center" }}>
                <Typography sx={{ ...BODY_S, color: TEXT_TERTIARY }}>{emptyText}</Typography>
              </Box>
            </Box>
          ) : (
            pageRows.map(({ row, action, usd, swapSide, soldLeg, boughtLeg, execPrice, execPairLabel }) => {
              const tm = describeTime(row.time, now);
              const sizePct = usd != null && tvlUsd != null && tvlUsd > 0 ? (usd / tvlUsd) * 100 : null;
              const volPct =
                usd != null
                  ? enriched.vol24 != null && enriched.vol24 > 0
                    ? (usd / enriched.vol24) * 100
                    : 0
                  : null;
              const avgMult = usd != null && enriched.avgUsd != null && enriched.avgUsd > 0 ? usd / enriched.avgUsd : null;

              const valueSign: "+" | "-" | "" =
                action === "deposit" || action === "supply" || action === "borrow" || action === "multiply" || swapSide === "buy"
                  ? "+"
                  : action === "withdraw" || action === "repay" || action === "liquidate" || swapSide === "sell"
                    ? "-"
                    : "";
              const valueColor =
                valueSign === "+" ? POSITIVE : valueSign === "-" ? NEGATIVE : TEXT_PRIMARY;

              const nonZeroLegs = row.legs.filter((l) => Math.abs(l.amount) > 0);
              const displayLegs = nonZeroLegs.length > 0 ? nonZeroLegs : row.legs;

              return (
                <Box
                  component="tr"
                  key={row.id}
                  sx={{
                    transition: "background-color 140ms ease",
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.035)" },
                    "&:last-of-type td": { borderBottom: "none" },
                  }}
                >
                  {/* 1. Time */}
                  <Box component="td" sx={TD_SX}>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      {tm.badge && (
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            fontSize: "13px",
                            lineHeight: "16px",
                            fontWeight: 600,
                            color:
                              tm.badge === "recent"
                                ? POSITIVE
                                : tm.badge === "yesterday"
                                  ? IMPORTANT
                                  : TEXT_SECONDARY,
                          }}
                        >
                          {tm.badge === "recent" ? <ZapIcon /> : <CalendarIcon />}
                          <span>{tm.badgeLabel}</span>
                        </Box>
                      )}
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", alignItems: "flex-start" }}>
                        {row.tx ? (
                          <Box
                            component="a"
                            href={explorerTx(row.tx)}
                            target="_blank"
                            rel="noopener noreferrer"
                            sx={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              textDecoration: "none",
                              color: TEXT_PRIMARY,
                              "&:hover .act-rel-time": { textDecoration: "underline" },
                              "&:hover .act-ext-icon": { opacity: 1 },
                            }}
                          >
                            <Typography className="act-rel-time" component="span" sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                              {tm.relative}
                            </Typography>
                            <Box
                              component="span"
                              className="act-ext-icon"
                              sx={{ display: "inline-flex", alignItems: "center", color: INFORMATIVE, opacity: 0.85, transition: "opacity 120ms ease" }}
                            >
                              <ExternalLinkIcon />
                            </Box>
                          </Box>
                        ) : (
                          <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                            {tm.relative}
                          </Typography>
                        )}
                        {tm.exact && (
                          <Typography sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
                            {tm.exact}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  </Box>

                  {/* 2. Type — Portals `tag__root` glow & stacked pills */}
                  <Box component="td" sx={TD_SX}>
                    {renderTypePill(action, row.type, swapSide)}
                  </Box>

                  {/* 3. Value */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    <Typography sx={{ ...BODY_S, color: valueColor, whiteSpace: "nowrap" }}>
                      {fmtUsdSigned(usd, valueSign)}
                    </Typography>
                  </Box>

                  {/* 4. Tokens — 3-column aligned grid with centered arrow in the 20px icon column */}
                  <Box component="td" sx={{ ...TD_SX, pl: "22px" }}>
                    {action === "swap" && soldLeg && boughtLeg ? (
                      <Box
                        sx={{
                          display: "grid",
                          gridTemplateColumns: "20px minmax(64px, auto) auto",
                          columnGap: "8px",
                          rowGap: "2px",
                          alignItems: "center",
                          justifyContent: "start",
                          width: "fit-content",
                        }}
                      >
                        <TokenLogo code={soldLeg.code} issuer={soldLeg.issuer} contract={soldLeg.contract} size="20px" />
                        <Typography component="span" sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                          <FormattedAmount value={soldLeg.amount} />
                        </Typography>
                        <Typography component="span" sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
                          <TokenName code={soldLeg.code} />
                        </Typography>

                        {/* Down caret centered cleanly directly beneath the 20px top token logo */}
                        <Box
                          sx={{
                            gridColumn: "1 / 2",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: "20px",
                            height: "12px",
                            color: TEXT_SECONDARY,
                          }}
                        >
                          <SwapDownCaret />
                        </Box>
                        <Box sx={{ gridColumn: "2 / 4" }} />

                        <TokenLogo code={boughtLeg.code} issuer={boughtLeg.issuer} contract={boughtLeg.contract} size="20px" />
                        <Typography component="span" sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                          <FormattedAmount value={boughtLeg.amount} />
                        </Typography>
                        <Typography component="span" sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
                          <TokenName code={boughtLeg.code} />
                        </Typography>
                      </Box>
                    ) : displayLegs.length > 0 ? (
                      <Box
                        sx={{
                          display: "grid",
                          gridTemplateColumns: "20px minmax(64px, auto) auto",
                          columnGap: "8px",
                          rowGap: "8px",
                          alignItems: "center",
                          justifyContent: "start",
                          width: "fit-content",
                        }}
                      >
                        {displayLegs.map((leg, idx) => (
                          <Box key={`${leg.code}:${idx}`} sx={{ display: "contents" }}>
                            <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="20px" />
                            <Typography component="span" sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                              <FormattedAmount value={leg.amount} />
                            </Typography>
                            <Typography component="span" sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
                              <TokenName code={leg.code} />
                            </Typography>
                          </Box>
                        ))}
                      </Box>
                    ) : (
                      <Typography sx={{ ...BODY_S, color: TEXT_TERTIARY }}>—</Typography>
                    )}
                  </Box>

                  {/* 5. Price */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    {action === "swap" && execPrice != null ? (
                      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "2px" }}>
                        <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                          {fmtExecPrice(execPrice)}
                        </Typography>
                        <Typography sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
                          {execPairLabel || (effQuote && effBase ? `${effQuote} / ${effBase}` : "")}
                        </Typography>
                      </Box>
                    ) : (
                      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px" }}>
                        {displayLegs.map((leg, idx) => (
                          <Typography
                            key={`px:${leg.code}:${idx}`}
                            sx={{
                              ...BODY_S,
                              color: leg.priceUsd != null ? TEXT_PRIMARY : TEXT_TERTIARY,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {fmtTokenPrice(leg.priceUsd)}
                          </Typography>
                        ))}
                      </Box>
                    )}
                  </Box>

                  {/* 6. Size (% of TVL) — centered, matching Portals */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "center" }}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
                      <SizePie pct={sizePct} />
                      <Typography sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap", lineHeight: 1 }}>
                        {fmtSizePct(sizePct)}
                      </Typography>
                    </Box>
                  </Box>

                  {/* 7. Impact (% of vol + signal badge + Nx avg) */}
                  <Box component="td" sx={{ ...TD_SX, textAlign: "right" }}>
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
                      <Typography sx={{ ...BODY_S, color: TEXT_PRIMARY, whiteSpace: "nowrap" }}>
                        {fmtVolPct(volPct)}
                      </Typography>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <ImpactSignalBadge mult={avgMult} />
                        <Typography sx={{ ...BODY_XS, color: TEXT_SECONDARY, whiteSpace: "nowrap" }}>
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
      </Box>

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
            Page {safePage + 1} of {totalPages} · {enriched.items.length} events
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
