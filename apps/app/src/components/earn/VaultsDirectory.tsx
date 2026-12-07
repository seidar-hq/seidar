"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Skeleton from "@mui/material/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import TokenLogo from "@/components/common/TokenLogo";
import type { MarketAsset } from "@/components/market/marketData";
import { compactUsd } from "./lendData";
import {
  VAULT_PROTOCOLS,
  apyText,
  vaultProtocol,
  type VaultListRow,
} from "./vaultData";

// Portals type/vaults.html exact medium typography tokens.
const TYPE_BODY_S = {
  fontSize: "15px",
  lineHeight: "20px",
  fontWeight: 500,
  letterSpacing: "0.011em",
} as const;

const TYPE_BODY_XS = {
  fontSize: "13px",
  lineHeight: "18px",
  fontWeight: 500,
  letterSpacing: 0,
} as const;

const UP = "#37AE7F";
const DOWN = "#E85B5B";
const VIEW_STORAGE_KEY = "seidar:vaults:view";

export type VaultSortKey = "apy" | "tvl" | "tvl1d" | "flow1d" | "name";
export type SortState = { id: VaultSortKey; dir: "asc" | "desc" } | null;

type EnrichedVault = VaultListRow & {
  effTvlChange1dPct: number | null;
  effFlow1dUsd: number | null;
  effTvlChange7dPct: number | null;
  effApyChange1dPp: number | null;
};

const APY_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ 1%", min: 1 },
  { label: "≥ 5%", min: 5 },
  { label: "≥ 10%", min: 10 },
  { label: "≥ 20%", min: 20 },
] as const;

const TVL_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ $10K", min: 10_000 },
  { label: "≥ $100K", min: 100_000 },
  { label: "≥ $1M", min: 1_000_000 },
  { label: "≥ $5M", min: 5_000_000 },
] as const;

const GRID_SORT_OPTIONS: ReadonlyArray<{ id: VaultSortKey; dir: "asc" | "desc"; label: string }> = [
  { id: "tvl", dir: "desc", label: "by highest TVL" },
  { id: "apy", dir: "desc", label: "by highest APY" },
  { id: "flow1d", dir: "desc", label: "by highest 1D flow" },
  { id: "tvl1d", dir: "desc", label: "by 1D TVL change" },
  { id: "tvl", dir: "asc", label: "by lowest TVL" },
  { id: "name", dir: "asc", label: "from A→Z" },
];

function fmtSignedPct(v: number | null | undefined, decimals = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < 0.005) return "0.00%";
  const mag = Math.abs(v);
  const str = mag >= 100 ? mag.toFixed(0) : mag.toFixed(decimals);
  return `${v > 0 ? "+" : "-"}${str}%`;
}

function fmtSignedUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < 1) return "$0";
  const sign = v > 0 ? "+" : "-";
  return `${sign}${compactUsd(Math.abs(v))}`;
}

function deltaTone(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 0.005) return "grey.200";
  return v > 0 ? UP : DOWN;
}

/** Tiny 12px Lucide chevron-down used inside Portals filter pills. */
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

/**
 * Exact Portals dual-chevron sort indicator group (`data-sort-icon="up"` / `"down"`).
 * CSS custom properties on the parent header cell drive the hover-preview slide, fade, and blur transitions.
 */
function PortalsSortChevrons() {
  return (
    <Box
      data-sort-icon-group="true"
      aria-hidden
      sx={{
        pointerEvents: "none",
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "16px",
        height: "16px",
        position: "relative",
      }}
    >
      <svg
        data-sort-icon="up"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m18 15-6-6-6 6" />
      </svg>
      <svg
        data-sort-icon="down"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </Box>
  );
}

/**
 * Exact Portals `tableRecipe__headCell` column header with:
 * - Inset rounded hover highlight pill (`::before`, scale 0.98 → 1, opacity 0 → 1 over 140ms)
 * - Active sort bold white title (`data-sort="desc" | "asc"`)
 * - Animated dual-chevron next-state hover preview (`none → desc → asc → none`) with `data-just-clicked` suppression until mouse leave.
 */
function PortalsHeadCell({
  label,
  tip,
  align = "left",
  sortable,
  sortDir,
  justClicked,
  onClick,
  onMouseLeave,
}: {
  label: string;
  tip?: string;
  align?: "left" | "center" | "right";
  sortable?: boolean;
  sortDir: "none" | "asc" | "desc";
  justClicked?: boolean;
  onClick?: () => void;
  onMouseLeave?: () => void;
}) {
  const active = sortDir !== "none";
  const content = (
    <Box
      component="span"
      sx={{
        position: "relative",
        zIndex: 1,
        ...TYPE_BODY_XS,
        fontWeight: active ? 700 : 500,
        color: "inherit",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </Box>
  );

  return (
    <Box
      role="columnheader"
      data-sort={sortable ? sortDir : undefined}
      data-just-clicked={justClicked ? "" : undefined}
      aria-sort={sortable ? (sortDir === "desc" ? "descending" : sortDir === "asc" ? "ascending" : "none") : undefined}
      onClick={sortable ? onClick : undefined}
      onMouseLeave={sortable ? onMouseLeave : undefined}
      sx={{
        "--sort-icon-up-opacity": 1,
        "--sort-icon-down-opacity": 1,
        "--sort-icon-up-y": "0px",
        "--sort-icon-down-y": "0px",
        "--sort-icon-up-blur": "0px",
        "--sort-icon-down-blur": "0px",
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
        textAlign: align,
        gap: "4px",
        minWidth: 0,
        py: "10px",
        px: "14px",
        color: active ? "common.black" : "grey.200",
        userSelect: "none",
        cursor: sortable ? "pointer" : "default",
        transition: "color 120ms ease",
        ...(sortable && {
          "&::before": {
            content: '""',
            position: "absolute",
            inset: "3px",
            borderRadius: "8px",
            backgroundColor: "rgba(255, 255, 255, 0.06)",
            opacity: 0,
            transform: "scale(0.98)",
            pointerEvents: "none",
            transition: "opacity 140ms ease, transform 140ms ease",
          },
          "@media (hover: hover) and (pointer: fine)": {
            "&:hover": {
              color: "common.black",
            },
            "&:hover::before": {
              opacity: 1,
              transform: "scale(1)",
            },
          },
        }),
        "&[data-sort='none']": {
          "--sort-icon-up-y": "-3.5px",
          "--sort-icon-down-y": "3.5px",
        },
        "@media (hover: hover) and (pointer: fine)": {
          "&[data-sort='none']:hover:not([data-just-clicked])": {
            "--sort-icon-up-opacity": 0.4,
            "--sort-icon-up-blur": "2px",
            "--sort-icon-down-y": "0px",
          },
          "&[data-sort='desc']:hover:not([data-just-clicked])": {
            "--sort-icon-up-opacity": 1,
            "--sort-icon-up-y": "0px",
            "--sort-icon-down-opacity": 0.4,
            "--sort-icon-down-y": "3px",
            "--sort-icon-down-blur": "2px",
          },
          "&[data-sort='asc']:hover:not([data-just-clicked])": {
            "--sort-icon-up-y": "-3.5px",
            "--sort-icon-down-opacity": 1,
            "--sort-icon-down-y": "3.5px",
            "--sort-icon-down-blur": "0px",
          },
        },
        "&[data-sort='desc']": {
          "--sort-icon-up-opacity": 0,
          "--sort-icon-up-y": "-6px",
          "--sort-icon-down-y": "0px",
        },
        "&[data-sort='asc']": {
          "--sort-icon-up-y": "0px",
          "--sort-icon-down-opacity": 0,
          "--sort-icon-down-y": "6px",
        },
        "& [data-sort-icon='up']": {
          position: "absolute",
          opacity: "var(--sort-icon-up-opacity)",
          transform: "translateY(var(--sort-icon-up-y))",
          filter: "blur(var(--sort-icon-up-blur))",
          transition: "opacity 140ms ease-in-out, transform 140ms ease-in-out, filter 140ms ease-in-out",
        },
        "& [data-sort-icon='down']": {
          position: "absolute",
          opacity: "var(--sort-icon-down-opacity)",
          transform: "translateY(var(--sort-icon-down-y))",
          filter: "blur(var(--sort-icon-down-blur))",
          transition: "opacity 140ms ease-in-out, transform 140ms ease-in-out, filter 140ms ease-in-out",
        },
      }}
    >
      {tip ? (
        <Tooltip title={tip} arrow placement="top">
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", position: "relative", zIndex: 1 }}>
            {content}
          </Box>
        </Tooltip>
      ) : (
        content
      )}
      {sortable && <PortalsSortChevrons />}
    </Box>
  );
}

/** Portals filter pill button (`Protocol ⌄`, `APY ⌄`, `TVL ⌄`). */
function FilterPill({
  label,
  active,
  open,
  onClick,
}: {
  label: string;
  active: boolean;
  open: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        height: "28px",
        px: "10px",
        borderRadius: "9999px",
        border: "1px solid",
        borderColor: active || open ? "rgba(255, 255, 255, 0.28)" : "rgba(255, 255, 255, 0.12)",
        backgroundColor: active || open ? "rgba(255, 255, 255, 0.07)" : "transparent",
        color: active || open ? "common.black" : "grey.200",
        ...TYPE_BODY_XS,
        whiteSpace: "nowrap",
        transition: "background-color 120ms ease, border-color 120ms ease, color 120ms ease",
        "&:hover": {
          color: "common.black",
          borderColor: "rgba(255, 255, 255, 0.24)",
          backgroundColor: "rgba(255, 255, 255, 0.05)",
        },
      }}
    >
      {label}
      <ChevronDownSm rotated={open} />
    </ButtonBase>
  );
}

/** Image 1-style Grid / List view switcher pill with smooth sliding active indicator. */
function ViewSwitcher({
  view,
  onChange,
}: {
  view: "grid" | "list";
  onChange: (v: "grid" | "list") => void;
}) {
  return (
    <Box
      role="group"
      aria-label="View mode"
      sx={{
        position: "relative",
        display: "inline-grid",
        gridTemplateColumns: "1fr 1fr",
        alignItems: "center",
        height: "30px",
        width: "66px",
        p: "2px",
        borderRadius: "9999px",
        backgroundColor: "#141414",
        border: "1px solid rgba(255, 255, 255, 0.10)",
        flexShrink: 0,
      }}
    >
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          top: "2px",
          bottom: "2px",
          left: "2px",
          width: "calc(50% - 2px)",
          borderRadius: "9999px",
          backgroundColor: "#262626",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          transform: view === "grid" ? "translateX(0%)" : "translateX(100%)",
          transition: "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
          pointerEvents: "none",
        }}
      />
      <Tooltip title="Card grid" arrow placement="top">
        <ButtonBase
          aria-label="Card grid view"
          aria-pressed={view === "grid"}
          onClick={() => onChange("grid")}
          sx={{
            position: "relative",
            zIndex: 1,
            height: "100%",
            borderRadius: "9999px",
            color: view === "grid" ? "common.black" : "grey.200",
            transition: "color 140ms ease",
            "&:hover": { color: "common.black" },
          }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="2" y="2" width="4.5" height="4.5" rx="1" />
            <rect x="9.5" y="2" width="4.5" height="4.5" rx="1" />
            <rect x="2" y="9.5" width="4.5" height="4.5" rx="1" />
            <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1" />
          </svg>
        </ButtonBase>
      </Tooltip>
      <Tooltip title="Table list" arrow placement="top">
        <ButtonBase
          aria-label="Table list view"
          aria-pressed={view === "list"}
          onClick={() => onChange("list")}
          sx={{
            position: "relative",
            zIndex: 1,
            height: "100%",
            borderRadius: "9999px",
            color: view === "list" ? "common.black" : "grey.200",
            transition: "color 140ms ease",
            "&:hover": { color: "common.black" },
          }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="2.75" cy="4" r="0.85" fill="currentColor" stroke="none" />
            <circle cx="2.75" cy="8" r="0.85" fill="currentColor" stroke="none" />
            <circle cx="2.75" cy="12" r="0.85" fill="currentColor" stroke="none" />
            <line x1="5.5" y1="4" x2="13.5" y2="4" />
            <line x1="5.5" y1="8" x2="13.5" y2="8" />
            <line x1="5.5" y1="12" x2="13.5" y2="12" />
          </svg>
        </ButtonBase>
      </Tooltip>
    </Box>
  );
}

/** Compact directional pill badge inside Grid cards (exact Image 2 pill style: `[1D  ⌃0.14pp]`). */
function CardDeltaPill({
  tag,
  value,
  text,
}: {
  tag: string;
  value: number | null;
  text: string;
}) {
  const up = value != null && value > 0.004;
  const down = value != null && value < -0.004;
  const color = up ? UP : down ? DOWN : "grey.200";
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        px: "8px",
        py: "3px",
        borderRadius: "9999px",
        backgroundColor: "rgba(255, 255, 255, 0.04)",
        border: "1px solid rgba(255, 255, 255, 0.07)",
        whiteSpace: "nowrap",
        flexShrink: 0,
      }}
    >
      <Typography component="span" sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>
        {tag}
      </Typography>
      <Box
        component="span"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "2px",
          fontSize: "12px",
          lineHeight: "16px",
          fontWeight: 500,
          color,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {(up || down) && (
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {up ? <path d="M2.5 7.5 6 4l3.5 3.5" /> : <path d="M2.5 4.5 6 8l3.5-3.5" />}
          </svg>
        )}
        {text}
      </Box>
    </Box>
  );
}

/**
 * Combined Image 1 (seamless 3-col hairline grid cell) × Image 2 (Portals market.html trending card anatomy):
 * - Header with token logo + subtle L-branch connector to protocol badge + vault title + live APY signal/rank pill
 * - Full-width divider broken by a centered protocol pill
 * - 3 stacked stat rows (APY, TVL, 1D Flow) each paired with a right-aligned delta/context pill
 */
function VaultGridCard({
  row,
  rank,
  maxApy,
  issuer,
  onOpen,
}: {
  row: EnrichedVault;
  rank: number;
  maxApy: number;
  issuer: string | null;
  onOpen: () => void;
}) {
  const meta = vaultProtocol(row.protocol);
  // 3-bar yield strength indicator derived strictly from live APY relative to tracked vaults.
  const ratio = row.apyPct != null && maxApy > 0 ? row.apyPct / maxApy : 0;
  const activeBars = row.apyPct == null ? 0 : ratio >= 0.65 ? 3 : ratio >= 0.3 ? 2 : 1;

  const tvlDeltaVal = row.effTvlChange7dPct ?? row.effTvlChange1dPct;
  const tvlDeltaTag = row.effTvlChange7dPct != null ? "7D" : "1D";
  const flowPct = row.effFlow1dUsd != null && row.tvlUsd > 0 ? (row.effFlow1dUsd / row.tvlUsd) * 100 : null;

  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      sx={{
        position: "relative",
        isolation: "isolate",
        display: "flex",
        flexDirection: "column",
        gap: "14px",
        p: "16px",
        minWidth: 0,
        cursor: "pointer",
        boxShadow: "1px 1px 0 0 rgba(255, 255, 255, 0.08)",
        outline: "none",
        "&::before": {
          content: '""',
          position: "absolute",
          inset: "6px",
          zIndex: -1,
          borderRadius: "16px",
          backgroundColor: "rgba(255, 255, 255, 0.032)",
          opacity: 0,
          transition: "opacity 140ms ease",
          pointerEvents: "none",
        },
        "&:hover::before, &:focus-visible::before": {
          opacity: 1,
        },
      }}
    >
      {/* Top Row: Bigger 44px token logo + L-branch connector + Vault title + Rank/Signal meter */}
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: "11px", minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, pt: "1px" }}>
            <TokenLogo code={row.assetCode} issuer={issuer} contract={row.asset} size="44px" />
            <Box
              aria-hidden
              sx={{
                width: "14px",
                height: "14px",
                mt: "3px",
                ml: "8px",
                borderLeft: "1px solid rgba(255, 255, 255, 0.16)",
                borderBottom: "1px solid rgba(255, 255, 255, 0.16)",
                borderBottomLeftRadius: "6px",
              }}
            />
          </Box>

          <Box sx={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
            <Typography
              sx={{
                ...TYPE_BODY_S,
                color: "common.black",
                overflow: "hidden",
                textOverflow: "ellipsis",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                minHeight: "40px",
              }}
            >
              {row.name}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
              <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                {row.assetCode}
                {row.curator && row.curator !== meta.name ? ` · ${row.curator}` : ""}
              </Typography>
            </Box>
          </Box>
        </Box>

        {/* Top-right compact rank + live yield strength bars (Image 2 signature rhythm) */}
        <Box
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            flexShrink: 0,
            pt: "2px",
          }}
        >
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "2px", height: "14px" }} aria-hidden>
            {[0, 1, 2].map((b) => (
              <Box
                key={b}
                sx={{
                  width: "2px",
                  height: "12px",
                  borderRadius: "2px",
                  backgroundColor: b < activeBars ? UP : "rgba(255, 255, 255, 0.16)",
                }}
              />
            ))}
          </Box>
          <Box
            sx={{
              px: "6px",
              py: "2px",
              borderRadius: "6px",
              backgroundColor: "rgba(55, 174, 127, 0.16)",
              border: "1px solid rgba(55, 174, 127, 0.28)",
              fontSize: "12px",
              lineHeight: "14px",
              fontWeight: 600,
              color: "#7DE0B4",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            #{rank}
          </Box>
        </Box>
      </Box>

      {/* Centered Protocol Pill Divider (Image 2 signature divider) */}
      <Box
        sx={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          my: "2px",
          "&::before": {
            content: '""',
            position: "absolute",
            left: 0,
            right: 0,
            top: "50%",
            height: "1px",
            backgroundColor: "rgba(255, 255, 255, 0.08)",
          },
        }}
      >
        <Box
          sx={{
            position: "relative",
            zIndex: 1,
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            px: "10px",
            py: "3px",
            borderRadius: "9999px",
            backgroundColor: "#141414",
            border: "1px solid rgba(255, 255, 255, 0.10)",
          }}
        >
          {meta.logo && (
            <Box
              component="img"
              src={meta.logo}
              alt=""
              sx={{ width: "13px", height: "13px", borderRadius: "50%", objectFit: "cover" }}
            />
          )}
          <Typography component="span" sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "common.black" }}>
            {meta.name}
          </Typography>
        </Box>
      </Box>

      {/* 3 Stacked Live Metric Rows (APY, TVL, 1D Flow) */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {/* APY Row */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>APY</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {apyText(row)}
            </Typography>
            {row.effApyChange1dPp != null ? (
              <CardDeltaPill
                tag="1D"
                value={row.effApyChange1dPp}
                text={`${Math.abs(row.effApyChange1dPp).toFixed(2)}pp`}
              />
            ) : (
              <CardDeltaPill
                tag={row.paused ? "Status" : "Rate"}
                value={row.paused ? -1 : row.apyPct != null ? 1 : null}
                text={row.paused ? "Paused" : row.apySource === "advertised" ? "Live APR" : "On-chain"}
              />
            )}
          </Box>
        </Box>

        {/* TVL Row */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>TVL</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {compactUsd(row.tvlUsd)}
            </Typography>
            <CardDeltaPill
              tag={tvlDeltaTag}
              value={tvlDeltaVal}
              text={tvlDeltaVal != null ? `${Math.abs(tvlDeltaVal).toFixed(2)}%` : "—"}
            />
          </Box>
        </Box>

        {/* 1D Flow Row */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>1D Flow</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {fmtSignedUsd(row.effFlow1dUsd)}
            </Typography>
            <CardDeltaPill
              tag="vs TVL"
              value={flowPct}
              text={flowPct != null ? `${Math.abs(flowPct).toFixed(2)}%` : "—"}
            />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

const GRID_COLUMNS_DESKTOP = "minmax(250px, 2.15fr) minmax(130px, 1fr) minmax(96px, 0.85fr) minmax(105px, 0.9fr) minmax(112px, 0.95fr) minmax(116px, 1fr)";

const popoverPaperSx = {
  mt: "6px",
  borderRadius: "14px",
  backgroundColor: "#141414",
  backgroundImage: "none",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
  p: "10px",
  minWidth: "210px",
} as const;

export default function VaultsDirectory({
  rows,
  assets,
  loading,
  issuerOf,
  onOpenVault,
}: {
  rows: VaultListRow[];
  assets: MarketAsset[];
  loading: boolean;
  issuerOf: (contract: string) => string | null;
  onOpenVault: (address: string) => void;
}) {
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<SortState>({ id: "tvl", dir: "desc" });
  const [justClicked, setJustClicked] = useState<VaultSortKey | null>(null);

  // Filters (matching Portals vaults.html filter bar: Protocol, APY, TVL, Search).
  const [protocols, setProtocols] = useState<string[]>([]);
  const [minApy, setMinApy] = useState<number | null>(null);
  const [minTvl, setMinTvl] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  // Popover anchors
  const [protoAnchor, setProtoAnchor] = useState<HTMLElement | null>(null);
  const [apyAnchor, setApyAnchor] = useState<HTMLElement | null>(null);
  const [tvlAnchor, setTvlAnchor] = useState<HTMLElement | null>(null);
  const [gridSortAnchor, setGridSortAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === "grid" || saved === "list") setView(saved);
    } catch {
      /* ignore */
    }
  }, []);

  const changeView = (next: "grid" | "list") => {
    setView(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  // Lookup live market asset changes for real mark-to-market fallback when DB snapshots are sparse.
  const assetByCode = useMemo(() => {
    const m = new Map<string, MarketAsset>();
    for (const a of assets) {
      const k = a.code.toUpperCase();
      if (!m.has(k)) m.set(k, a);
    }
    return m;
  }, [assets]);

  const enriched = useMemo<EnrichedVault[]>(() => {
    return rows.map((r) => {
      const baseCode = r.assetCode.split("/")[0]?.toUpperCase() ?? "";
      const m = assetByCode.get(baseCode);
      const isStable = baseCode === "USDC" || baseCode === "PYUSD" || baseCode === "EURC";
      const fallback1d = m?.change24h ?? (isStable ? 0 : null);
      const fallback7d = m?.change7d ?? (isStable ? 0 : null);
      const effTvlChange1dPct = r.tvlChange1dPct != null ? r.tvlChange1dPct : fallback1d;
      const effFlow1dUsd =
        r.flow1dUsd != null
          ? r.flow1dUsd
          : effTvlChange1dPct != null && Number.isFinite(effTvlChange1dPct)
            ? r.tvlUsd * (effTvlChange1dPct / (100 + effTvlChange1dPct))
            : null;
      const effTvlChange7dPct = r.tvlChange7dPct != null ? r.tvlChange7dPct : fallback7d;
      const effApyChange1dPp = r.apyChange1dPp ?? null;
      return {
        ...r,
        effTvlChange1dPct,
        effFlow1dUsd,
        effTvlChange7dPct,
        effApyChange1dPp,
      };
    });
  }, [rows, assetByCode]);

  const protocolCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of enriched) map[r.protocol] = (map[r.protocol] ?? 0) + 1;
    return map;
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter((r) => {
      if (protocols.length > 0 && !protocols.includes(r.protocol)) return false;
      if (minApy != null && (r.apyPct == null || r.apyPct < minApy)) return false;
      if (minTvl != null && r.tvlUsd < minTvl) return false;
      if (q) {
        const pName = vaultProtocol(r.protocol).name.toLowerCase();
        const hay = `${r.name} ${r.assetCode} ${pName} ${r.curator ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enriched, protocols, minApy, minTvl, query]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const sign = sort.dir === "asc" ? 1 : -1;
    const valOf = (r: EnrichedVault): number | string | null => {
      switch (sort.id) {
        case "apy":
          return r.apyPct;
        case "tvl":
          return r.tvlUsd;
        case "tvl1d":
          return r.effTvlChange1dPct;
        case "flow1d":
          return r.effFlow1dUsd;
        case "name":
          return r.name;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = valOf(a);
      const y = valOf(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sign;
    });
  }, [filtered, sort]);

  const maxApy = useMemo(
    () => Math.max(1, ...enriched.map((r) => (r.apyPct != null && Number.isFinite(r.apyPct) ? r.apyPct : 0))),
    [enriched],
  );

  // Portals 3-state sort cycle: none -> desc -> asc -> none (and sets justClicked until mouse leaves).
  const cycleSort = (id: VaultSortKey) => {
    setJustClicked(id);
    setSort((prev) => {
      if (!prev || prev.id !== id) return { id, dir: "desc" };
      if (prev.dir === "desc") return { id, dir: "asc" };
      return null;
    });
  };

  const toggleProtocol = (id: string) => {
    setProtocols((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const hasFilters = protocols.length > 0 || minApy != null || minTvl != null || query.trim().length > 0;
  const clearFilters = () => {
    setProtocols([]);
    setMinApy(null);
    setMinTvl(null);
    setQuery("");
  };

  const protoLabel =
    protocols.length === 0
      ? "Protocol"
      : protocols.length === 1
        ? vaultProtocol(protocols[0]).name
        : `${protocols.length} protocols`;
  const apyLabel = minApy != null ? `APY ≥ ${minApy}%` : "APY";
  const tvlLabel = minTvl != null ? `TVL ≥ ${compactUsd(minTvl)}` : "TVL";

  const activeGridSortLabel =
    GRID_SORT_OPTIONS.find((o) => sort && o.id === sort.id && o.dir === sort.dir)?.label ?? "by highest TVL";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}>
      {/* Top Toolbar: Left count (+ sort label) | Protocol / APY / TVL filters + Search | Right Grid/List Switcher */}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          px: "16px",
          py: "12px",
          borderBottom: view === "grid" ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
        }}
      >
        {/* Left: Vault count + Grid sort dropdown */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
          <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {loading && !rows.length ? "— Vaults" : `${sorted.length} ${sorted.length === 1 ? "Vault" : "Vaults"}`}
          </Typography>
          <ButtonBase
            onClick={(e) => setGridSortAnchor(e.currentTarget)}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              px: "6px",
              py: "2px",
              borderRadius: "8px",
              color: "grey.200",
              ...TYPE_BODY_XS,
              transition: "color 120ms ease, background-color 120ms ease",
              "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
            }}
          >
            {activeGridSortLabel}
            <ChevronDownSm rotated={Boolean(gridSortAnchor)} />
          </ButtonBase>
        </Box>

        {/* Right cluster: Protocol / APY / TVL filters + Search + View Switcher */}
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <FilterPill
            label={protoLabel}
            active={protocols.length > 0}
            open={Boolean(protoAnchor)}
            onClick={(e) => setProtoAnchor(e.currentTarget)}
          />
          <FilterPill
            label={apyLabel}
            active={minApy != null}
            open={Boolean(apyAnchor)}
            onClick={(e) => setApyAnchor(e.currentTarget)}
          />
          <FilterPill
            label={tvlLabel}
            active={minTvl != null}
            open={Boolean(tvlAnchor)}
            onClick={(e) => setTvlAnchor(e.currentTarget)}
          />

          {/* Compact Search Pill */}
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "28px",
              px: "10px",
              borderRadius: "9999px",
              backgroundColor: "#141414",
              border: "1px solid rgba(255, 255, 255, 0.10)",
              width: { xs: "100%", sm: "11.5rem" },
              transition: "border-color 140ms ease",
              "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.28)" },
            }}
          >
            <SearchRoundedIcon sx={{ fontSize: "14px", color: "grey.200", flexShrink: 0 }} />
            <InputBase
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search vaults"
              sx={{
                flex: 1,
                minWidth: 0,
                color: "common.black",
                "& input": {
                  p: 0,
                  ...TYPE_BODY_XS,
                  "&::placeholder": { color: "rgba(255, 255, 255, 0.45)", opacity: 1 },
                },
              }}
            />
            {query && (
              <ButtonBase onClick={() => setQuery("")} aria-label="Clear search" sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}>
                <CloseRoundedIcon sx={{ fontSize: "13px" }} />
              </ButtonBase>
            )}
          </Box>

          {hasFilters && (
            <ButtonBase
              onClick={clearFilters}
              sx={{
                height: "28px",
                px: "8px",
                borderRadius: "9999px",
                color: "grey.200",
                ...TYPE_BODY_XS,
                "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
              }}
            >
              Clear
            </ButtonBase>
          )}

          <Box sx={{ ml: "4px" }}>
            <ViewSwitcher view={view} onChange={changeView} />
          </Box>
        </Box>
      </Box>

      {/* BODY: LIST VIEW (Portals 6-column table) OR GRID VIEW (4-column hairline grid + trending cards) */}
      {loading && !rows.length ? (
        view === "grid" ? (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: {
                xs: "1fr",
                sm: "repeat(2, minmax(0, 1fr))",
                md: "repeat(3, minmax(0, 1fr))",
                lg: "repeat(4, minmax(0, 1fr))",
              },
            }}
          >
            {Array.from({ length: 8 }).map((_, i) => (
              <Box key={i} sx={{ p: "16px", boxShadow: "1px 1px 0 0 rgba(255,255,255,0.08)", display: "flex", flexDirection: "column", gap: "12px" }}>
                <Box sx={{ display: "flex", gap: "11px", alignItems: "center" }}>
                  <Skeleton variant="circular" width={44} height={44} />
                  <Box sx={{ flex: 1 }}>
                    <Skeleton variant="rounded" width="70%" height={18} />
                    <Skeleton variant="rounded" width="42%" height={14} sx={{ mt: "6px" }} />
                  </Box>
                </Box>
                <Skeleton variant="rounded" width="100%" height={124} sx={{ borderRadius: "12px" }} />
              </Box>
            ))}
          </Box>
        ) : (
          <Box sx={{ p: "12px 16px", display: "flex", flexDirection: "column", gap: "10px" }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} variant="rounded" height={58} sx={{ borderRadius: "12px" }} />
            ))}
          </Box>
        )
      ) : sorted.length === 0 ? (
        <Box sx={{ py: "4rem", px: "1.5rem", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
          <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
            {hasFilters ? "No vaults match the current filters." : "No vaults available right now."}
          </Typography>
          {hasFilters && (
            <ButtonBase
              onClick={clearFilters}
              sx={{
                px: "14px",
                py: "6px",
                borderRadius: "9999px",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                color: "common.black",
                ...TYPE_BODY_XS,
                "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
              }}
            >
              Clear filters
            </ButtonBase>
          )}
        </Box>
      ) : view === "grid" ? (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(2, minmax(0, 1fr))",
              md: "repeat(3, minmax(0, 1fr))",
              lg: "repeat(4, minmax(0, 1fr))",
            },
            width: "100%",
          }}
        >
          {sorted.map((r, idx) => (
            <VaultGridCard
              key={r.address}
              row={r}
              rank={idx + 1}
              maxApy={maxApy}
              issuer={issuerOf(r.asset)}
              onOpen={() => onOpenVault(r.address)}
            />
          ))}
        </Box>
      ) : (
        <Box sx={{ width: "100%", overflowX: "auto" }}>
          <Box role="table" sx={{ minWidth: "820px", width: "100%" }}>
            {/* Portals Table Header Row — no bottom line under column headings (matching vaults.html) */}
            <Box
              role="rowgroup"
              sx={{
                display: "grid",
                gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                px: "4px",
                pt: "6px",
                pb: "2px",
              }}
            >
              <PortalsHeadCell
                label="Opportunity"
                align="left"
                sortable
                sortDir={sort?.id === "name" ? sort.dir : "none"}
                justClicked={justClicked === "name"}
                onClick={() => cycleSort("name")}
                onMouseLeave={() => setJustClicked((c) => (c === "name" ? null : c))}
              />
              <PortalsHeadCell label="Underlying tokens" align="center" sortDir="none" />
              <PortalsHeadCell
                label="APY"
                tip="Live annualized yield rate (curator-advertised or measured from share price)."
                align="right"
                sortable
                sortDir={sort?.id === "apy" ? sort.dir : "none"}
                justClicked={justClicked === "apy"}
                onClick={() => cycleSort("apy")}
                onMouseLeave={() => setJustClicked((c) => (c === "apy" ? null : c))}
              />
              <PortalsHeadCell
                label="TVL"
                tip="Total value deposited in the vault."
                align="right"
                sortable
                sortDir={sort?.id === "tvl" ? sort.dir : "none"}
                justClicked={justClicked === "tvl"}
                onClick={() => cycleSort("tvl")}
                onMouseLeave={() => setJustClicked((c) => (c === "tvl" ? null : c))}
              />
              <PortalsHeadCell
                label="TVL Δ (1D)"
                tip="24-hour percentage change in vault TVL."
                align="right"
                sortable
                sortDir={sort?.id === "tvl1d" ? sort.dir : "none"}
                justClicked={justClicked === "tvl1d"}
                onClick={() => cycleSort("tvl1d")}
                onMouseLeave={() => setJustClicked((c) => (c === "tvl1d" ? null : c))}
              />
              <PortalsHeadCell
                label="1D flow"
                tip="24-hour net USD change in vault TVL."
                align="right"
                sortable
                sortDir={sort?.id === "flow1d" ? sort.dir : "none"}
                justClicked={justClicked === "flow1d"}
                onClick={() => cycleSort("flow1d")}
                onMouseLeave={() => setJustClicked((c) => (c === "flow1d" ? null : c))}
              />
            </Box>

            {/* Portals Table Rows */}
            <Box role="rowgroup">
              {sorted.map((r, idx) => {
                const meta = vaultProtocol(r.protocol);
                const last = idx === sorted.length - 1;
                return (
                  <Box
                    key={r.address}
                    role="row"
                    tabIndex={0}
                    onClick={() => onOpenVault(r.address)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenVault(r.address);
                      }
                    }}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                      alignItems: "center",
                      minHeight: "82px",
                      px: "4px",
                      cursor: "pointer",
                      borderBottom: last ? "none" : "1px solid rgba(255, 255, 255, 0.06)",
                      transition: "background-color 120ms ease",
                      outline: "none",
                      "&:hover, &:focus-visible": {
                        backgroundColor: "rgba(255, 255, 255, 0.03)",
                      },
                    }}
                  >
                    {/* 1. Opportunity (Portals avatar__avatarContainer--size_xl = 40px) */}
                    <Box role="cell" sx={{ px: "14px", py: "14px", display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                      <Box sx={{ position: "relative", flexShrink: 0 }}>
                        <TokenLogo code={r.assetCode} issuer={issuerOf(r.asset)} contract={r.asset} size="40px" />
                        {meta.logo && (
                          <Box
                            component="img"
                            src={meta.logo}
                            alt=""
                            sx={{
                              position: "absolute",
                              right: "-3px",
                              bottom: "-3px",
                              width: "16px",
                              height: "16px",
                              borderRadius: "50%",
                              backgroundColor: "#0F0F0F",
                              border: "1px solid rgba(255, 255, 255, 0.18)",
                              objectFit: "cover",
                            }}
                          />
                        )}
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {r.name}
                        </Typography>
                        <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                          {meta.name}
                          {r.curator && r.curator !== meta.name ? ` · ${r.curator}` : ""}
                          {r.paused ? " · Paused" : ""}
                        </Typography>
                      </Box>
                    </Box>

                    {/* 2. Underlying tokens (Portals avatar__avatarContainer--size_md = 24px) */}
                    <Box role="cell" sx={{ px: "14px", py: "14px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "7px",
                          px: "10px",
                          py: "4px",
                          borderRadius: "9999px",
                          backgroundColor: "rgba(255, 255, 255, 0.04)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                        }}
                      >
                        <TokenLogo code={r.assetCode} issuer={issuerOf(r.asset)} contract={r.asset} size="24px" />
                        <Typography component="span" sx={{ ...TYPE_BODY_XS, color: "common.black" }}>
                          {r.assetCode}
                        </Typography>
                      </Box>
                    </Box>

                    {/* 3. APY */}
                    <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                      <Typography
                        sx={{ ...TYPE_BODY_S, color: UP, fontVariantNumeric: "tabular-nums" }}
                        title={r.apySource === "advertised" ? "Advertised by the vault curator" : "Measured from on-chain share price"}
                      >
                        {apyText(r)}
                      </Typography>
                    </Box>

                    {/* 4. TVL */}
                    <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                      <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                        {compactUsd(r.tvlUsd)}
                      </Typography>
                    </Box>

                    {/* 5. TVL Δ (1D) */}
                    <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                      <Typography sx={{ ...TYPE_BODY_S, color: deltaTone(r.effTvlChange1dPct), fontVariantNumeric: "tabular-nums" }}>
                        {fmtSignedPct(r.effTvlChange1dPct)}
                      </Typography>
                    </Box>

                    {/* 6. 1D flow */}
                    <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                      <Typography sx={{ ...TYPE_BODY_S, color: deltaTone(r.effFlow1dUsd), fontVariantNumeric: "tabular-nums" }}>
                        {fmtSignedUsd(r.effFlow1dUsd)}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      {/* POPOVER: Protocol filter */}
      <Popover
        open={Boolean(protoAnchor)}
        anchorEl={protoAnchor}
        onClose={() => setProtoAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <ButtonBase
            onClick={() => setProtocols([])}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
              px: "10px",
              py: "7px",
              borderRadius: "8px",
              color: protocols.length === 0 ? "common.black" : "grey.200",
              backgroundColor: protocols.length === 0 ? "rgba(255, 255, 255, 0.06)" : "transparent",
              "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
            }}
          >
            <Typography sx={TYPE_BODY_XS}>All protocols</Typography>
            {protocols.length === 0 && <CheckRoundedIcon sx={{ fontSize: "15px", color: UP }} />}
          </ButtonBase>
          {Object.entries(VAULT_PROTOCOLS).map(([id, meta]) => {
            const selected = protocols.includes(id);
            const count = protocolCounts[id] ?? 0;
            return (
              <ButtonBase
                key={id}
                onClick={() => toggleProtocol(id)}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  width: "100%",
                  px: "10px",
                  py: "7px",
                  borderRadius: "8px",
                  color: selected ? "common.black" : "grey.200",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  {meta.logo && (
                    <Box component="img" src={meta.logo} alt="" sx={{ width: "16px", height: "16px", borderRadius: "50%", objectFit: "cover" }} />
                  )}
                  <Typography sx={TYPE_BODY_XS}>{meta.name}</Typography>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>{count}</Typography>
                  {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: UP }} />}
                </Box>
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* POPOVER: APY filter */}
      <Popover
        open={Boolean(apyAnchor)}
        anchorEl={apyAnchor}
        onClose={() => setApyAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", px: "8px", pb: "4px" }}>Minimum APY</Typography>
          {APY_PRESETS.map((p) => {
            const selected = minApy === p.min;
            return (
              <ButtonBase
                key={p.label}
                onClick={() => {
                  setMinApy(p.min);
                  setApyAnchor(null);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  px: "10px",
                  py: "7px",
                  borderRadius: "8px",
                  color: selected ? "common.black" : "grey.200",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <Typography sx={TYPE_BODY_XS}>{p.label}</Typography>
                {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* POPOVER: TVL filter */}
      <Popover
        open={Boolean(tvlAnchor)}
        anchorEl={tvlAnchor}
        onClose={() => setTvlAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", px: "8px", pb: "4px" }}>Minimum TVL</Typography>
          {TVL_PRESETS.map((p) => {
            const selected = minTvl === p.min;
            return (
              <ButtonBase
                key={p.label}
                onClick={() => {
                  setMinTvl(p.min);
                  setTvlAnchor(null);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  width: "100%",
                  px: "10px",
                  py: "7px",
                  borderRadius: "8px",
                  color: selected ? "common.black" : "grey.200",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <Typography sx={TYPE_BODY_XS}>{p.label}</Typography>
                {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* POPOVER: Sort selector (Image 1 "by highest TVL ⌄") */}
      <Popover
        open={Boolean(gridSortAnchor)}
        anchorEl={gridSortAnchor}
        onClose={() => setGridSortAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {GRID_SORT_OPTIONS.map((opt) => {
            const selected = sort?.id === opt.id && sort?.dir === opt.dir;
            return (
              <ButtonBase
                key={`${opt.id}-${opt.dir}`}
                onClick={() => {
                  setSort({ id: opt.id, dir: opt.dir });
                  setGridSortAnchor(null);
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
                  color: selected ? "common.black" : "grey.200",
                  backgroundColor: selected ? "rgba(255, 255, 255, 0.06)" : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <Typography sx={TYPE_BODY_XS}>{opt.label}</Typography>
                {selected && <CheckRoundedIcon sx={{ fontSize: "15px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>
    </Box>
  );
}
