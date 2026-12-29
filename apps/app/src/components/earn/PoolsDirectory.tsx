"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { PairLogos } from "@/components/common/TokenLogo";
import { PositionBadge } from "./EarnUI";
import { EarnMobileBottomBar } from "./EarnMobileChrome";
import { compactUsd, pct } from "./lendData";
import {
  POOL_VENUES,
  feeText,
  isConcentrated,
  poolTypeLabel,
  venueMeta,
  type Pool,
} from "./poolData";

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
const VIEW_STORAGE_KEY = "seidar:pools:view";

export type PoolSortKey = "apy" | "tvl" | "vol24h" | "fee" | "name";
export type SortState = { id: PoolSortKey; dir: "asc" | "desc" } | null;

const APY_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ 1%", min: 1 },
  { label: "≥ 5%", min: 5 },
  { label: "≥ 15%", min: 15 },
  { label: "≥ 30%", min: 30 },
] as const;

const TVL_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ $1K", min: 1_000 },
  { label: "≥ $10K", min: 10_000 },
  { label: "≥ $100K", min: 100_000 },
  { label: "≥ $1M", min: 1_000_000 },
] as const;

const GRID_SORT_OPTIONS: ReadonlyArray<{ id: PoolSortKey; dir: "asc" | "desc"; label: string }> = [
  { id: "tvl", dir: "desc", label: "by highest TVL" },
  { id: "apy", dir: "desc", label: "by highest APY" },
  { id: "vol24h", dir: "desc", label: "by highest 24h volume" },
  { id: "fee", dir: "asc", label: "by lowest fee tier" },
  { id: "tvl", dir: "asc", label: "by lowest TVL" },
  { id: "name", dir: "asc", label: "from A→Z" },
];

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
      <svg data-sort-icon="up" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m18 15-6-6-6 6" />
      </svg>
      <svg data-sort-icon="down" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </Box>
  );
}

function PortalsHeadCell({
  label,
  tip,
  sortId,
  sort,
  justClicked,
  align = "right",
  onClick,
  onLeave,
}: {
  label: string;
  tip?: string;
  sortId?: PoolSortKey;
  sort: SortState;
  justClicked: PoolSortKey | null;
  align?: "left" | "right";
  onClick?: () => void;
  onLeave?: () => void;
}) {
  const dir = sortId && sort?.id === sortId ? sort.dir : "none";
  const nextDir = dir === "none" ? "desc" : dir === "desc" ? "asc" : "none";
  const sortable = Boolean(sortId);

  const inner = (
    <Box
      role={sortable ? "button" : undefined}
      tabIndex={sortable ? 0 : undefined}
      data-sortable={sortable ? "true" : undefined}
      data-sort={sortable ? dir : undefined}
      data-next-sort={sortable ? nextDir : undefined}
      data-just-clicked={sortable && justClicked === sortId ? "true" : undefined}
      onClick={sortable ? onClick : undefined}
      onMouseLeave={sortable ? onLeave : undefined}
      onKeyDown={
        sortable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      sx={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: align === "left" ? "flex-start" : "flex-end",
        gap: "4px",
        height: "36px",
        px: "10px",
        borderRadius: "10px",
        userSelect: "none",
        cursor: sortable ? "pointer" : "default",
        color: dir !== "none" ? "common.black" : "grey.200",
        "--head-up-color": dir === "asc" ? "#FFFFFF" : "rgba(255, 255, 255, 0.35)",
        "--head-down-color": dir === "desc" ? "#FFFFFF" : "rgba(255, 255, 255, 0.35)",
        "--head-up-opacity": dir === "asc" ? 1 : dir === "desc" ? 0 : 0.65,
        "--head-down-opacity": dir === "desc" ? 1 : dir === "asc" ? 0 : 0.65,
        "--head-up-y": dir === "asc" ? "0px" : "-2.5px",
        "--head-down-y": dir === "desc" ? "0px" : "2.5px",
        "--head-up-blur": "0px",
        "--head-down-blur": "0px",
        "&::before": {
          content: '""',
          position: "absolute",
          inset: "2px 0",
          borderRadius: "9px",
          backgroundColor: "rgba(255, 255, 255, 0.05)",
          opacity: 0,
          transform: "scale(0.98)",
          transition: "opacity 140ms ease, transform 140ms ease",
          pointerEvents: "none",
        },
        "&:hover::before": sortable ? { opacity: 1, transform: "scale(1)" } : undefined,
        "&:hover:not([data-just-clicked='true'])[data-next-sort='desc']": {
          color: "#FFFFFF",
          "--head-up-opacity": 0,
          "--head-up-y": "-5px",
          "--head-up-blur": "2px",
          "--head-down-color": "#FFFFFF",
          "--head-down-opacity": 1,
          "--head-down-y": "0px",
        },
        "&:hover:not([data-just-clicked='true'])[data-next-sort='asc']": {
          color: "#FFFFFF",
          "--head-up-color": "#FFFFFF",
          "--head-up-opacity": 1,
          "--head-up-y": "0px",
          "--head-down-opacity": 0,
          "--head-down-y": "5px",
          "--head-down-blur": "2px",
        },
        "&:hover:not([data-just-clicked='true'])[data-next-sort='none']": {
          "--head-up-color": "rgba(255, 255, 255, 0.45)",
          "--head-down-color": "rgba(255, 255, 255, 0.45)",
          "--head-up-opacity": 0.65,
          "--head-down-opacity": 0.65,
          "--head-up-y": "-2.5px",
          "--head-down-y": "2.5px",
        },
        "& [data-sort-icon='up']": {
          position: "absolute",
          color: "var(--head-up-color)",
          opacity: "var(--head-up-opacity)",
          transform: "translateY(var(--head-up-y))",
          filter: "blur(var(--head-up-blur))",
          transition: "transform 160ms ease, opacity 160ms ease, color 160ms ease, filter 160ms ease",
        },
        "& [data-sort-icon='down']": {
          position: "absolute",
          color: "var(--head-down-color)",
          opacity: "var(--head-down-opacity)",
          transform: "translateY(var(--head-down-y))",
          filter: "blur(var(--head-down-blur))",
          transition: "transform 160ms ease, opacity 160ms ease, color 160ms ease, filter 160ms ease",
        },
      }}
    >
      <Typography
        component="span"
        sx={{
          position: "relative",
          zIndex: 1,
          ...TYPE_BODY_XS,
          fontWeight: dir !== "none" ? 600 : 500,
          color: "inherit",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </Typography>
      {sortable && <PortalsSortChevrons />}
    </Box>
  );

  return tip ? (
    <Tooltip title={tip} arrow placement="top">
      {inner}
    </Tooltip>
  ) : (
    inner
  );
}

/** Portals filter pill button (`Protocol ⌄`, `APY ⌄`, `TVL ⌄`) matching VaultsDirectory. */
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

/** Portals hairline 4-column grid card matching VaultGridCard: pair logos, title, inline TVL • APY, and protocol metadata footer. */
function PoolGridCard({
  pool,
  positionUsd,
  onClick,
}: {
  pool: Pool;
  positionUsd?: number;
  onClick: () => void;
}) {
  const meta = venueMeta(pool.protocol);

  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      sx={{
        position: "relative",
        isolation: "isolate",
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        p: "20px",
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
          backgroundColor: "rgba(255, 255, 255, 0.035)",
          opacity: 0,
          transition: "opacity 140ms ease",
          pointerEvents: "none",
        },
        "&:hover::before, &:focus-visible::before": {
          opacity: 1,
        },
      }}
    >
      {/* 1. Token pair logos */}
      <PairLogos legs={pool.legs} size="40px" />

      {/* 2. Pool title */}
      <Box sx={{ mt: "14px", display: "flex", alignItems: "center", gap: "6px", maxWidth: "100%", minWidth: 0 }}>
        <Typography
          className="seidar-display"
          noWrap
          sx={{
            minWidth: 0,
            fontSize: "20px",
            lineHeight: "24px",
            fontWeight: 500,
            letterSpacing: "-0.03em",
            color: "common.black",
          }}
        >
          {pool.pair}
        </Typography>
        {positionUsd != null && (
          <PositionBadge tip={positionUsd >= 0.01 ? `Your liquidity: ${compactUsd(positionUsd)}` : "Active LP position"} />
        )}
      </Box>

      {/* 3. Inline TVL • APY stats line */}
      <Box
        sx={{
          mt: "5px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: "5px",
          rowGap: "2px",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <Typography component="span" sx={{ fontSize: "14px", lineHeight: "20px", fontWeight: 600, color: "common.black" }}>
          {compactUsd(pool.tvlUsd)}
        </Typography>
        <Typography component="span" sx={{ fontSize: "13.5px", lineHeight: "20px", fontWeight: 500, color: "grey.200" }}>
          TVL
        </Typography>
        <Typography component="span" sx={{ fontSize: "13px", lineHeight: "20px", color: "rgba(255, 255, 255, 0.34)", px: "2px" }}>
          •
        </Typography>
        <Typography component="span" sx={{ fontSize: "14px", lineHeight: "20px", fontWeight: 600, color: "common.black" }}>
          {pct(pool.apyPct)}
        </Typography>
        <Typography component="span" sx={{ fontSize: "13.5px", lineHeight: "20px", fontWeight: 500, color: "grey.200" }}>
          APY
        </Typography>
      </Box>

      {/* 4. Protocol + fee tier footer */}
      <Box
        sx={{
          mt: "8px",
          display: "flex",
          alignItems: "center",
          gap: "6px",
          minWidth: 0,
          maxWidth: "100%",
        }}
      >
        <Typography component="span" noWrap sx={{ fontSize: "13px", lineHeight: "18px", fontWeight: 500, color: "grey.200" }}>
          {meta.name}
        </Typography>
        <Typography component="span" sx={{ fontSize: "12px", lineHeight: "18px", color: "rgba(255, 255, 255, 0.34)" }}>
          •
        </Typography>
        {meta.logo && (
          <Box
            component="img"
            src={meta.logo}
            alt=""
            sx={{ width: "16px", height: "16px", borderRadius: "4px", objectFit: "contain", flexShrink: 0 }}
          />
        )}
        <Typography component="span" noWrap sx={{ fontSize: "13px", lineHeight: "18px", fontWeight: 500, color: "grey.200" }}>
          {feeText(pool.feeBps)}
        </Typography>
      </Box>
    </Box>
  );
}

const GRID_COLUMNS_DESKTOP = "minmax(250px, 2.2fr) minmax(130px, 1.05fr) minmax(96px, 0.85fr) minmax(112px, 0.95fr) minmax(116px, 1fr) minmax(92px, 0.8fr)";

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

export default function PoolsDirectory({
  rows,
  loading,
  onOpenPool,
  positionByPool,
  showPositions = false,
  onShowPositionsChange,
  positionsCount = 0,
  positionsContent,
}: {
  rows: Pool[];
  loading: boolean;
  onOpenPool: (p: Pool) => void;
  positionByPool?: Map<string, number>;
  showPositions?: boolean;
  onShowPositionsChange?: (open: boolean) => void;
  positionsCount?: number;
  positionsContent?: ReactNode;
}) {
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState<SortState>({ id: "tvl", dir: "desc" });
  const [justClicked, setJustClicked] = useState<PoolSortKey | null>(null);

  const [protocols, setProtocols] = useState<string[]>([]);
  const [minApy, setMinApy] = useState<number | null>(null);
  const [minTvl, setMinTvl] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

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

  const protocolCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of rows) map[r.protocol] = (map[r.protocol] ?? 0) + 1;
    return map;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((p) => {
      if (protocols.length > 0 && !protocols.includes(p.protocol)) return false;
      if (minApy != null && (p.apyPct == null || p.apyPct < minApy)) return false;
      if (minTvl != null && (p.tvlUsd ?? 0) < minTvl) return false;
      if (q) {
        const vName = venueMeta(p.protocol).name.toLowerCase();
        const hay = `${p.pair} ${vName} ${poolTypeLabel(p.poolType)} ${p.legs.map((l) => l.code).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, protocols, minApy, minTvl, query]);

  useEffect(() => {
    setPage(0);
  }, [protocols, minApy, minTvl, query, view]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const sign = sort.dir === "asc" ? 1 : -1;
    const valOf = (p: Pool): number | string | null => {
      switch (sort.id) {
        case "apy":
          return p.apyPct ?? null;
        case "tvl":
          return p.tvlUsd ?? null;
        case "vol24h":
          return p.volume24hUsd ?? (p.volume7dUsd != null ? p.volume7dUsd / 7 : null);
        case "fee":
          return p.feeBps ?? null;
        case "name":
          return p.pair.toLowerCase();
      }
    };
    return [...filtered].sort((a, b) => {
      const av = valOf(a);
      const bv = valOf(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string" && typeof bv === "string") return av.localeCompare(bv) * sign;
      return ((av as number) - (bv as number)) * sign;
    });
  }, [filtered, sort]);

  const pageSize = view === "grid" ? 24 : 25;
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const cycleSort = (id: PoolSortKey) => {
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
  const resetAll = () => {
    setProtocols([]);
    setMinApy(null);
    setMinTvl(null);
    setQuery("");
  };

  const protoLabel =
    protocols.length === 0
      ? "Protocol"
      : protocols.length === 1
        ? venueMeta(protocols[0]).name
        : `Protocol (${protocols.length})`;
  const apyLabel = minApy == null ? "APY" : `APY ≥ ${minApy}%`;
  const tvlLabel = minTvl == null ? "TVL" : `TVL ≥ ${compactUsd(minTvl)}`;

  const activeGridSortLabel =
    GRID_SORT_OPTIONS.find((o) => sort && o.id === sort.id && o.dir === sort.dir)?.label ?? "by highest TVL";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}>
      {/* Top Toolbar (matches VaultsDirectory): Left All Pools / Positions tabs + count + sort label | Right Protocol / APY / TVL filters + Search + View Switcher */}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          px: "16px",
          py: "12px",
          borderBottom: !showPositions && view === "grid" ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
        }}
      >
        {/* Left: Segmented All Pools / Positions tabs + Pool count + Sort dropdown */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", minWidth: 0 }}>
          {onShowPositionsChange && (
            <Box
              role="tablist"
              aria-label="Pools view"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                p: "3px",
                borderRadius: "9999px",
                backgroundColor: "#141414",
                border: "1px solid rgba(255, 255, 255, 0.10)",
              }}
            >
              <ButtonBase
                role="tab"
                aria-selected={!showPositions}
                onClick={() => onShowPositionsChange(false)}
                sx={{
                  height: "28px",
                  px: "13px",
                  borderRadius: "9999px",
                  fontSize: "13px",
                  fontWeight: !showPositions ? 600 : 500,
                  color: !showPositions ? "#FFFFFF" : "grey.200",
                  backgroundColor: !showPositions ? "#346CFF" : "transparent",
                  transition: "background-color 140ms ease, color 140ms ease",
                  "&:hover": {
                    color: "#FFFFFF",
                    backgroundColor: !showPositions ? "#346CFF" : "rgba(255, 255, 255, 0.06)",
                  },
                }}
              >
                All Pools
              </ButtonBase>
              <ButtonBase
                role="tab"
                aria-selected={showPositions}
                onClick={() => onShowPositionsChange(true)}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  height: "28px",
                  px: "13px",
                  borderRadius: "9999px",
                  fontSize: "13px",
                  fontWeight: showPositions ? 600 : 500,
                  color: showPositions ? "#FFFFFF" : "grey.200",
                  backgroundColor: showPositions ? "#346CFF" : "transparent",
                  transition: "background-color 140ms ease, color 140ms ease",
                  "&:hover": {
                    color: "#FFFFFF",
                    backgroundColor: showPositions ? "#346CFF" : "rgba(255, 255, 255, 0.06)",
                  },
                }}
              >
                <span>Positions</span>
                {positionsCount > 0 && (
                  <Box
                    component="span"
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      minWidth: "18px",
                      height: "18px",
                      px: "5px",
                      borderRadius: "9999px",
                      fontSize: "11px",
                      fontWeight: 600,
                      fontVariantNumeric: "tabular-nums",
                      backgroundColor: showPositions ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.10)",
                      color: "#FFFFFF",
                    }}
                  >
                    {positionsCount}
                  </Box>
                )}
              </ButtonBase>
            </Box>
          )}

          {showPositions && (
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {`${positionsCount} ${positionsCount === 1 ? "position" : "positions"}`}
            </Typography>
          )}
        </Box>

        {/* Single horizontally scrollable row: Count + Sort + Protocol / APY / TVL filters (+ desktop Search & View Switcher) */}
        {!showPositions && (
          <Box
            sx={{
              display: "flex",
              flexWrap: "nowrap",
              alignItems: "center",
              gap: "6px",
              flex: { xs: "1 1 100%", md: "1 1 auto" },
              minWidth: 0,
              maxWidth: "100%",
              overflowX: "auto",
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
              "& > *": { flexShrink: 0 },
            }}
          >
            <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", mr: "2px" }}>
              {loading && !rows.length ? "— Pools" : `${sorted.length} ${sorted.length === 1 ? "Pool" : "Pools"}`}
            </Typography>
            <ButtonBase
              onClick={(e) => setGridSortAnchor(e.currentTarget)}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                height: "28px",
                px: "9px",
                borderRadius: "9999px",
                backgroundColor: "#141414",
                border: "1px solid rgba(255, 255, 255, 0.10)",
                color: "grey.200",
                whiteSpace: "nowrap",
                ...TYPE_BODY_XS,
                transition: "color 120ms ease, background-color 120ms ease, border-color 120ms ease",
                "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
              }}
            >
              {activeGridSortLabel}
              <ChevronDownSm rotated={Boolean(gridSortAnchor)} />
            </ButtonBase>

            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", ml: { md: "auto" } }}>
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

              {/* Compact Search Pill (desktop/tablet — mobile uses floating bottom bar) */}
              <Box
                sx={{
                  display: { xs: "none", sm: "inline-flex" },
                  alignItems: "center",
                  gap: "6px",
                  height: "28px",
                  px: "10px",
                  borderRadius: "9999px",
                  backgroundColor: "#141414",
                  border: "1px solid rgba(255, 255, 255, 0.10)",
                  width: "11.5rem",
                  transition: "border-color 140ms ease",
                  "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.28)" },
                }}
              >
                <SearchRoundedIcon sx={{ fontSize: "14px", color: "grey.200", flexShrink: 0 }} />
                <InputBase
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search pools"
                  inputProps={{ "aria-label": "Search pools" }}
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
                  <ButtonBase
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}
                  >
                    <CloseRoundedIcon sx={{ fontSize: "13px" }} />
                  </ButtonBase>
                )}
              </Box>

              {hasFilters && (
                <ButtonBase
                  onClick={resetAll}
                  sx={{
                    height: "28px",
                    px: "8px",
                    borderRadius: "9999px",
                    color: "grey.200",
                    whiteSpace: "nowrap",
                    ...TYPE_BODY_XS,
                    "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
                  }}
                >
                  Clear
                </ButtonBase>
              )}

              <Box sx={{ ml: "4px", display: { xs: "none", md: "block" } }}>
            <Box
              role="group"
              aria-label="Pool directory view mode"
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
                  onClick={() => changeView("grid")}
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
                  onClick={() => changeView("list")}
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
          </Box>
            </Box>
          </Box>
        )}
      </Box>

      {/* Protocol Multi-Select Popover */}
      <Popover
        open={Boolean(protoAnchor)}
        anchorEl={protoAnchor}
        onClose={() => setProtoAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{ sx: popoverPaperSx }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", px: "8px", pb: "4px" }}>
            Protocols
          </Typography>
          {POOL_VENUES.map((v) => {
            const checked = protocols.includes(v.id);
            const count = protocolCounts[v.id] ?? 0;
            return (
              <ButtonBase
                key={v.id}
                onClick={() => toggleProtocol(v.id)}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                  width: "100%",
                  px: "8px",
                  py: "7px",
                  borderRadius: "10px",
                  backgroundColor: checked ? "rgba(255, 255, 255, 0.08)" : "transparent",
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)" },
                }}
              >
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  {v.logo && (
                    <Box
                      component="img"
                      src={v.logo}
                      alt=""
                      sx={{ width: "18px", height: "18px", borderRadius: "5px", objectFit: "contain" }}
                    />
                  )}
                  <Typography sx={{ ...TYPE_BODY_XS, color: "common.black" }}>{v.name}</Typography>
                </Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Typography sx={{ fontSize: "12px", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    {count}
                  </Typography>
                  <Box
                    sx={{
                      width: "16px",
                      height: "16px",
                      borderRadius: "5px",
                      display: "grid",
                      placeItems: "center",
                      backgroundColor: checked ? UP : "transparent",
                      border: `1px solid ${checked ? UP : "rgba(255,255,255,0.22)"}`,
                      color: "#0A0A0A",
                    }}
                  >
                    {checked && <CheckRoundedIcon sx={{ fontSize: "12px" }} />}
                  </Box>
                </Box>
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* APY Preset Popover */}
      <Popover
        open={Boolean(apyAnchor)}
        anchorEl={apyAnchor}
        onClose={() => setApyAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{ sx: popoverPaperSx }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", px: "8px", pb: "4px" }}>
            Minimum APY
          </Typography>
          {APY_PRESETS.map((p) => {
            const active = minApy === p.min;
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
                  px: "8px",
                  py: "7px",
                  borderRadius: "10px",
                  backgroundColor: active ? "rgba(255, 255, 255, 0.08)" : "transparent",
                  color: active ? "common.black" : "grey.200",
                  ...TYPE_BODY_XS,
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <span>{p.label}</span>
                {active && <CheckRoundedIcon sx={{ fontSize: "14px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* TVL Preset Popover */}
      <Popover
        open={Boolean(tvlAnchor)}
        anchorEl={tvlAnchor}
        onClose={() => setTvlAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{ sx: popoverPaperSx }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", px: "8px", pb: "4px" }}>
            Minimum TVL
          </Typography>
          {TVL_PRESETS.map((p) => {
            const active = minTvl === p.min;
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
                  px: "8px",
                  py: "7px",
                  borderRadius: "10px",
                  backgroundColor: active ? "rgba(255, 255, 255, 0.08)" : "transparent",
                  color: active ? "common.black" : "grey.200",
                  ...TYPE_BODY_XS,
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <span>{p.label}</span>
                {active && <CheckRoundedIcon sx={{ fontSize: "14px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* Grid Sort Popover */}
      <Popover
        open={Boolean(gridSortAnchor)}
        anchorEl={gridSortAnchor}
        onClose={() => setGridSortAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        PaperProps={{ sx: popoverPaperSx }}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          {GRID_SORT_OPTIONS.map((o) => {
            const active = sort?.id === o.id && sort?.dir === o.dir;
            return (
              <ButtonBase
                key={o.label}
                onClick={() => {
                  setSort({ id: o.id, dir: o.dir });
                  setGridSortAnchor(null);
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  width: "100%",
                  px: "8px",
                  py: "7px",
                  borderRadius: "10px",
                  backgroundColor: active ? "rgba(255, 255, 255, 0.08)" : "transparent",
                  color: active ? "common.black" : "grey.200",
                  ...TYPE_BODY_XS,
                  "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
                }}
              >
                <span>{o.label}</span>
                {active && <CheckRoundedIcon sx={{ fontSize: "14px", color: UP }} />}
              </ButtonBase>
            );
          })}
        </Box>
      </Popover>

      {/* POSITIONS OR DIRECTORY BODY */}
      {showPositions ? (
        <Box sx={{ width: "100%" }}>{positionsContent}</Box>
      ) : (
        <>
          {/* Mobile stacked pool cards — zero horizontal scroll */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%" }}>
            {loading && rows.length === 0 ? (
              <Box sx={{ display: "flex", flexDirection: "column", width: "100%" }}>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Box
                    key={i}
                    sx={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      px: "14px",
                      py: "16px",
                      borderBottom: i < 4 ? "1px solid rgba(255, 255, 255, 0.07)" : "none",
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "12px", mb: "18px" }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
                        <Skeleton variant="circular" width={40} height={40} />
                        <Skeleton variant="circular" width={40} height={40} sx={{ ml: "-12px" }} />
                      </Box>
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
                        <Skeleton variant="rounded" width="52%" height={18} />
                        <Skeleton variant="rounded" width="5.5rem" height={18} sx={{ borderRadius: "9999px" }} />
                      </Box>
                    </Box>
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" }}>
                      {[0, 1, 2, 3].map((c) => (
                        <Box key={c} sx={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                          <Skeleton variant="rounded" width="60%" height={11} />
                          <Skeleton variant="rounded" width="80%" height={15} />
                        </Box>
                      ))}
                    </Box>
                  </Box>
                ))}
              </Box>
            ) : visible.length === 0 ? (
              <Box sx={{ py: "4rem", px: "1.5rem", textAlign: "center" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  No pools match your current filters.
                </Typography>
              </Box>
            ) : (
              visible.map((p, idx) => {
                const meta = venueMeta(p.protocol);
                const vol24 = p.volume24hUsd ?? (p.volume7dUsd != null ? p.volume7dUsd / 7 : null);
                const last = idx === visible.length - 1;
                return (
                  <Box
                    key={p.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenPool(p)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenPool(p);
                      }
                    }}
                    sx={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      px: "14px",
                      py: "16px",
                      cursor: "pointer",
                      outline: "none",
                      borderBottom: last ? "none" : "1px solid rgba(255, 255, 255, 0.07)",
                      transition: "background-color 120ms ease",
                      "&:hover, &:focus-visible": { backgroundColor: "rgba(255, 255, 255, 0.03)" },
                    }}
                  >
                    {/* Header: pair logos + pair name + protocol & pool type badge */}
                    <Box sx={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0, mb: "18px" }}>
                      <PairLogos legs={p.legs} size="40px" />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                          <Typography
                            sx={{ fontSize: "15.5px", lineHeight: "20px", fontWeight: 600, color: "common.black", minWidth: 0 }}
                            noWrap
                          >
                            {p.pair}
                          </Typography>
                          {positionByPool?.has(`${p.protocol}:${p.address}`) && (
                            <PositionBadge
                              tip={
                                (positionByPool.get(`${p.protocol}:${p.address}`) ?? 0) >= 0.01
                                  ? `Your liquidity: ${compactUsd(positionByPool.get(`${p.protocol}:${p.address}`))}`
                                  : "Active LP position"
                              }
                            />
                          )}
                        </Box>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "6px", mt: "4px", flexWrap: "wrap" }}>
                          <Box
                            sx={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "5px",
                              px: "8px",
                              py: "2px",
                              borderRadius: "9999px",
                              border: "1px solid rgba(255, 255, 255, 0.12)",
                              backgroundColor: "rgba(255, 255, 255, 0.03)",
                              maxWidth: "100%",
                            }}
                          >
                            {meta.logo && (
                              <Box
                                component="img"
                                src={meta.logo}
                                alt=""
                                sx={{ width: "13px", height: "13px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
                              />
                            )}
                            <Typography sx={{ fontSize: "11.5px", lineHeight: "15px", fontWeight: 500, color: "grey.200" }} noWrap>
                              {meta.name} · {poolTypeLabel(p.poolType)}
                              {isConcentrated(p) ? " CL" : ""}
                            </Typography>
                          </Box>
                        </Box>
                      </Box>
                    </Box>

                    {/* 4-column metric strip */}
                    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                          APY
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: "14px",
                            lineHeight: "18px",
                            fontWeight: 600,
                            color: p.apyPct != null ? UP : "grey.200",
                            fontVariantNumeric: "tabular-nums",
                          }}
                          noWrap
                        >
                          {pct(p.apyPct)}
                        </Typography>
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                          TVL
                        </Typography>
                        <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                          {compactUsd(p.tvlUsd)}
                        </Typography>
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }} noWrap>
                          24h Vol
                        </Typography>
                        <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: vol24 != null ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                          {vol24 != null ? compactUsd(vol24) : "—"}
                        </Typography>
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                          Fee
                        </Typography>
                        <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                          {feeText(p.feeBps)}
                        </Typography>
                      </Box>
                    </Box>
                  </Box>
                );
              })
            )}
          </Box>

          {/* Desktop List or Grid */}
          {view === "list" ? (
            <Box sx={{ display: { xs: "none", md: "block" }, width: "100%", overflowX: "auto" }}>
              <Box role="table" sx={{ minWidth: "780px", width: "100%" }}>
            {/* Portals Table Header Row — no bottom line under column headings (matching VaultsDirectory) */}
            <Box
              role="rowgroup"
              sx={{
                display: "grid",
                gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                alignItems: "center",
                px: "4px",
                pt: "6px",
                pb: "2px",
              }}
            >
              <PortalsHeadCell
                label="Pool"
                sortId="name"
                sort={sort}
                justClicked={justClicked}
                align="left"
                onClick={() => cycleSort("name")}
                onLeave={() => setJustClicked(null)}
              />
              <PortalsHeadCell
                label="Protocol"
                sort={sort}
                justClicked={justClicked}
                align="left"
              />
              <PortalsHeadCell
                label="APY"
                tip="Live annualized yield from swap fees and protocol incentives."
                sortId="apy"
                sort={sort}
                justClicked={justClicked}
                onClick={() => cycleSort("apy")}
                onLeave={() => setJustClicked(null)}
              />
              <PortalsHeadCell
                label="TVL"
                tip="Total liquidity locked in this pool (live on-chain reserves)."
                sortId="tvl"
                sort={sort}
                justClicked={justClicked}
                onClick={() => cycleSort("tvl")}
                onLeave={() => setJustClicked(null)}
              />
              <PortalsHeadCell
                label="24h Volume"
                tip="24-hour trading volume through this pool."
                sortId="vol24h"
                sort={sort}
                justClicked={justClicked}
                onClick={() => cycleSort("vol24h")}
                onLeave={() => setJustClicked(null)}
              />
              <PortalsHeadCell
                label="Fee Tier"
                tip="Swap fee paid by traders to liquidity providers."
                sortId="fee"
                sort={sort}
                justClicked={justClicked}
                onClick={() => cycleSort("fee")}
                onLeave={() => setJustClicked(null)}
              />
            </Box>

            {loading && rows.length === 0 ? (
              <Box sx={{ p: "12px 16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton
                    key={i}
                    variant="rounded"
                    height={58}
                    sx={{ borderRadius: "12px", bgcolor: "rgba(255, 255, 255, 0.06)" }}
                  />
                ))}
              </Box>
            ) : visible.length === 0 ? (
              <Box sx={{ py: "4rem", px: "1.5rem", textAlign: "center" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  No pools match your current filters.
                </Typography>
              </Box>
            ) : (
              <Box role="rowgroup">
                {visible.map((p, idx) => {
                  const meta = venueMeta(p.protocol);
                  const vol24 = p.volume24hUsd ?? (p.volume7dUsd != null ? p.volume7dUsd / 7 : null);
                  const last = idx === visible.length - 1;
                  return (
                    <Box
                      key={p.key}
                      role="row"
                      tabIndex={0}
                      onClick={() => onOpenPool(p)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenPool(p);
                        }
                      }}
                      sx={{
                        display: "grid",
                        gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                        alignItems: "center",
                        minHeight: "82px",
                        px: "4px",
                        borderBottom: last ? "none" : "1px solid rgba(255, 255, 255, 0.06)",
                        cursor: "pointer",
                        outline: "none",
                        transition: "background-color 120ms ease",
                        "&:hover, &:focus-visible": { backgroundColor: "rgba(255, 255, 255, 0.03)" },
                      }}
                    >
                      {/* Pool Pair (40x40 tokens matching VaultsDirectory) */}
                      <Box role="cell" sx={{ display: "flex", alignItems: "center", gap: "12px", px: "14px", py: "14px", minWidth: 0 }}>
                        <PairLogos legs={p.legs} size="40px" />
                        <Box sx={{ minWidth: 0 }}>
                          <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                            <Typography
                              sx={{
                                ...TYPE_BODY_S,
                                color: "common.black",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                minWidth: 0,
                              }}
                            >
                              {p.pair}
                            </Typography>
                            {positionByPool?.has(`${p.protocol}:${p.address}`) && (
                              <PositionBadge
                                tip={
                                  (positionByPool.get(`${p.protocol}:${p.address}`) ?? 0) >= 0.01
                                    ? `Your liquidity: ${compactUsd(positionByPool.get(`${p.protocol}:${p.address}`))}`
                                    : "Active LP position"
                                }
                              />
                            )}
                          </Box>
                          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                            {poolTypeLabel(p.poolType)}
                            {isConcentrated(p) ? " CL" : ""}
                          </Typography>
                        </Box>
                      </Box>

                      {/* Protocol */}
                      <Box role="cell" sx={{ display: "flex", alignItems: "center", gap: "8px", px: "14px", py: "14px", minWidth: 0 }}>
                        {meta.logo && (
                          <Box
                            component="img"
                            src={meta.logo}
                            alt=""
                            sx={{ width: "20px", height: "20px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
                          />
                        )}
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {meta.name}
                        </Typography>
                      </Box>

                      {/* APY */}
                      <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                        {p.apyPct != null && ((p.rewardsApyPct ?? 0) > 0 || isConcentrated(p)) ? (
                          <Tooltip
                            arrow
                            placement="top"
                            title={
                              <Box sx={{ display: "flex", flexDirection: "column", gap: "2px", fontVariantNumeric: "tabular-nums" }}>
                                {p.feeApyPct != null && <span>Swap fees: {pct(p.feeApyPct)}</span>}
                                {(p.rewardsApyPct ?? 0) > 0 && <span>Incentive rewards: {pct(p.rewardsApyPct)}</span>}
                                {isConcentrated(p) && (
                                  <span style={{ opacity: 0.72 }}>Concentrated pool: applies to active in-range liquidity.</span>
                                )}
                              </Box>
                            }
                          >
                            <Typography
                              component="span"
                              sx={{
                                ...TYPE_BODY_S,
                                color: UP,
                                fontVariantNumeric: "tabular-nums",
                                borderBottom: "1px dotted rgba(55, 174, 127, 0.45)",
                              }}
                            >
                              {pct(p.apyPct)}
                            </Typography>
                          </Tooltip>
                        ) : (
                          <Typography sx={{ ...TYPE_BODY_S, color: p.apyPct != null ? UP : "grey.200", fontVariantNumeric: "tabular-nums" }}>
                            {pct(p.apyPct)}
                          </Typography>
                        )}
                      </Box>

                      {/* TVL */}
                      <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                          {compactUsd(p.tvlUsd)}
                        </Typography>
                      </Box>

                      {/* 24h Volume */}
                      <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: vol24 != null ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }}>
                          {vol24 != null ? compactUsd(vol24) : "—"}
                        </Typography>
                      </Box>

                      {/* Fee Tier */}
                      <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                          {feeText(p.feeBps)}
                        </Typography>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        </Box>
      ) : (
        /* VIEW 2: Portals 4-Column Seamless Hairline Card Grid (matching VaultsDirectory) */
        <Box
          sx={{
            display: { xs: "none", md: "block" },
            width: "100%",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            overflow: "hidden",
            borderBottomLeftRadius: pageCount > 1 ? 0 : "24px",
            borderBottomRightRadius: pageCount > 1 ? 0 : "24px",
          }}
        >
          {loading && rows.length === 0 ? (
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
              {Array.from({ length: 8 }).map((_, i) => (
                <Box
                  key={i}
                  sx={{
                    p: "20px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    boxShadow: "1px 1px 0 0 rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <Skeleton variant="circular" width={40} height={40} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                  <Skeleton variant="rounded" width="68%" height={22} sx={{ mt: "4px", bgcolor: "rgba(255,255,255,0.06)" }} />
                  <Skeleton variant="rounded" width="84%" height={18} sx={{ bgcolor: "rgba(255,255,255,0.04)" }} />
                  <Skeleton variant="rounded" width="52%" height={16} sx={{ bgcolor: "rgba(255,255,255,0.04)" }} />
                </Box>
              ))}
            </Box>
          ) : visible.length === 0 ? (
            <Box sx={{ py: "3.5rem", px: "16px", textAlign: "center" }}>
              <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                No pools match your current filters.
              </Typography>
            </Box>
          ) : (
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
              {visible.map((p) => (
                <PoolGridCard
                  key={p.key}
                  pool={p}
                  positionUsd={positionByPool?.get(`${p.protocol}:${p.address}`)}
                  onClick={() => onOpenPool(p)}
                />
              ))}
            </Box>
          )}
        </Box>
          )}
        </>
      )}

      {/* Compact pagination footer when needed */}
      {!showPositions && pageCount > 1 && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            px: "16px",
            py: "12px",
            borderTop: "1px solid rgba(255, 255, 255, 0.06)",
          }}
        >
          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
            Showing {safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, sorted.length)} of {sorted.length} pools
          </Typography>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <ButtonBase
              disabled={safePage <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              sx={{
                height: "30px",
                px: "12px",
                borderRadius: "9999px",
                backgroundColor: "#161616",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "common.black",
                ...TYPE_BODY_XS,
                "&.Mui-disabled": { opacity: 0.35 },
                "&:hover": { backgroundColor: "#1F1F1F" },
              }}
            >
              Prev
            </ButtonBase>
            <ButtonBase
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              sx={{
                height: "30px",
                px: "12px",
                borderRadius: "9999px",
                backgroundColor: "#161616",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "common.black",
                ...TYPE_BODY_XS,
                "&.Mui-disabled": { opacity: 0.35 },
                "&:hover": { backgroundColor: "#1F1F1F" },
              }}
            >
              Next
            </ButtonBase>
          </Box>
        </Box>
      )}

      {!showPositions && (
        <EarnMobileBottomBar value={query} onChange={setQuery} placeholder="Search pools" />
      )}
    </Box>
  );
}
