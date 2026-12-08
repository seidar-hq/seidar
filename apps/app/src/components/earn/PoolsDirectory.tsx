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
import { PairLogos } from "@/components/common/TokenLogo";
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
const DOWN = "#E85B5B";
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

function FilterPill({
  label,
  active,
  open,
  onClick,
  onClear,
}: {
  label: string;
  active: boolean;
  open: boolean;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  onClear?: () => void;
}) {
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        height: "32px",
        borderRadius: "9999px",
        backgroundColor: active ? "rgba(255, 255, 255, 0.10)" : "#161616",
        border: `1px solid ${active ? "rgba(255, 255, 255, 0.22)" : "rgba(255, 255, 255, 0.08)"}`,
        transition: "background-color 140ms ease, border-color 140ms ease",
        "&:hover": {
          backgroundColor: active ? "rgba(255, 255, 255, 0.14)" : "#1D1D1D",
          borderColor: "rgba(255, 255, 255, 0.16)",
        },
      }}
    >
      <ButtonBase
        onClick={onClick}
        sx={{
          display: "inline-flex",
          alignItems: "center",
          gap: "5px",
          height: "100%",
          pl: "12px",
          pr: active && onClear ? "6px" : "10px",
          borderRadius: "9999px",
          color: active ? "common.black" : "grey.200",
          ...TYPE_BODY_XS,
          whiteSpace: "nowrap",
        }}
      >
        <span>{label}</span>
        <ChevronDownSm rotated={open} />
      </ButtonBase>
      {active && onClear && (
        <ButtonBase
          aria-label={`Clear ${label} filter`}
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "22px",
            height: "22px",
            mr: "4px",
            borderRadius: "9999px",
            color: "grey.200",
            "&:hover": { color: "common.black", backgroundColor: "rgba(255,255,255,0.10)" },
          }}
        >
          <CloseRoundedIcon sx={{ fontSize: "13px" }} />
        </ButtonBase>
      )}
    </Box>
  );
}

/** Compact pill badge inside Grid cards matching VaultGridCard (`CardDeltaPill`). */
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

function PoolGridCard({
  pool,
  rank,
  maxApy,
  totalTvl,
  onClick,
}: {
  pool: Pool;
  rank: number;
  maxApy: number;
  totalTvl: number;
  onClick: () => void;
}) {
  const meta = venueMeta(pool.protocol);
  const vol24 = pool.volume24hUsd ?? (pool.volume7dUsd != null ? pool.volume7dUsd / 7 : null);
  const ratio = pool.apyPct != null && maxApy > 0 ? pool.apyPct / maxApy : 0;
  const activeBars = pool.apyPct == null || pool.apyPct <= 0 ? 0 : ratio >= 0.65 ? 3 : ratio >= 0.3 ? 2 : 1;
  const tvlSharePct = totalTvl > 0 && (pool.tvlUsd ?? 0) > 0 ? ((pool.tvlUsd ?? 0) / totalTvl) * 100 : 0;
  const volToTvlPct = vol24 != null && (pool.tvlUsd ?? 0) > 0 ? (vol24 / (pool.tvlUsd ?? 1)) * 100 : null;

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
      {/* Top Row: Pair icons + L-branch connector + Pair title + 3-bar yield strength + #rank pill */}
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px" }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: "11px", minWidth: 0, flex: 1 }}>
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, pt: "1px" }}>
            <PairLogos legs={pool.legs} size="2.4rem" />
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
              {pool.pair}
            </Typography>
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
              {poolTypeLabel(pool.poolType)}
              {isConcentrated(pool) ? " CL" : ""} · {feeText(pool.feeBps)}
            </Typography>
          </Box>
        </Box>

        {/* Top-right compact yield signal bars + rank pill (matching VaultGridCard) */}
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

      {/* Center protocol divider pill */}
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
              sx={{ width: "14px", height: "14px", borderRadius: "4px", objectFit: "contain" }}
            />
          )}
          <Typography component="span" sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "common.black" }}>
            {meta.name}
          </Typography>
        </Box>
      </Box>

      {/* 3 Stacked Live Metric Rows (APY, TVL, 24h Volume) matching VaultGridCard */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>APY</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {pct(pool.apyPct)}
            </Typography>
            {pool.rewardsApyPct != null && pool.rewardsApyPct > 0 ? (
              <CardDeltaPill
                tag="Rew"
                value={1}
                text={`+${pool.rewardsApyPct.toFixed(1)}%`}
              />
            ) : (
              <CardDeltaPill
                tag="Fee"
                value={pool.apyPct != null && pool.apyPct > 0 ? 1 : null}
                text={feeText(pool.feeBps)}
              />
            )}
          </Box>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>TVL</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {compactUsd(pool.tvlUsd)}
            </Typography>
            <CardDeltaPill
              tag="Share"
              value={null}
              text={tvlSharePct >= 0.1 ? `${tvlSharePct.toFixed(1)}%` : tvlSharePct > 0 ? "<0.1%" : "—"}
            />
          </Box>
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <Typography sx={{ fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "grey.200" }}>24h Volume</Typography>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <Typography sx={{ fontSize: "17px", lineHeight: "22px", fontWeight: 500, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
              {vol24 != null ? compactUsd(vol24) : "—"}
            </Typography>
            <CardDeltaPill
              tag="Vol/TVL"
              value={volToTvlPct != null && volToTvlPct >= 10 ? 1 : null}
              text={volToTvlPct != null ? `${volToTvlPct >= 100 ? volToTvlPct.toFixed(0) : volToTvlPct.toFixed(1)}%` : "—"}
            />
          </Box>
        </Box>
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
}: {
  rows: Pool[];
  loading: boolean;
  onOpenPool: (p: Pool) => void;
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

  const maxApy = useMemo(() => {
    let m = 0;
    for (const r of rows) {
      if (r.apyPct != null && Number.isFinite(r.apyPct) && r.apyPct > m) m = r.apyPct;
    }
    return m;
  }, [rows]);

  const totalTvl = useMemo(() => {
    let sum = 0;
    for (const r of rows) {
      if (r.tvlUsd != null && Number.isFinite(r.tvlUsd) && r.tvlUsd > 0) sum += r.tvlUsd;
    }
    return sum;
  }, [rows]);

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
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%" }}>
      {/* Portals Filter Toolbar */}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          px: "16px",
          pt: "14px",
          pb: "12px",
        }}
      >
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 }}>
          <FilterPill
            label={protoLabel}
            active={protocols.length > 0}
            open={Boolean(protoAnchor)}
            onClick={(e) => setProtoAnchor(e.currentTarget)}
            onClear={() => setProtocols([])}
          />
          <FilterPill
            label={apyLabel}
            active={minApy != null}
            open={Boolean(apyAnchor)}
            onClick={(e) => setApyAnchor(e.currentTarget)}
            onClear={() => setMinApy(null)}
          />
          <FilterPill
            label={tvlLabel}
            active={minTvl != null}
            open={Boolean(tvlAnchor)}
            onClick={(e) => setTvlAnchor(e.currentTarget)}
            onClear={() => setMinTvl(null)}
          />

          {/* Compact inline search pill */}
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "32px",
              px: "10px",
              borderRadius: "9999px",
              backgroundColor: "#161616",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              width: { xs: "100%", sm: "13rem" },
              transition: "border-color 140ms ease",
              "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.22)" },
            }}
          >
            <SearchRoundedIcon sx={{ fontSize: "15px", color: "grey.200", flexShrink: 0 }} />
            <InputBase
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search pools…"
              inputProps={{ "aria-label": "Search pools" }}
              sx={{
                flex: 1,
                fontSize: "13px",
                fontWeight: 500,
                color: "common.black",
                "& input": { p: 0 },
                "& input::placeholder": { color: "grey.200", opacity: 0.75 },
              }}
            />
            {query && (
              <ButtonBase
                aria-label="Clear search"
                onClick={() => setQuery("")}
                sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}
              >
                <CloseRoundedIcon sx={{ fontSize: "14px" }} />
              </ButtonBase>
            )}
          </Box>

          {hasFilters && (
            <ButtonBase
              onClick={resetAll}
              sx={{
                ...TYPE_BODY_XS,
                color: "grey.200",
                px: "8px",
                height: "32px",
                borderRadius: "9999px",
                "&:hover": { color: "common.black", backgroundColor: "rgba(255,255,255,0.05)" },
              }}
            >
              Reset
            </ButtonBase>
          )}
        </Box>

        {/* Right: Grid Sort selector (in Grid view) + List / Grid segmented switcher */}
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
          {view === "grid" && (
            <ButtonBase
              onClick={(e) => setGridSortAnchor(e.currentTarget)}
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                height: "32px",
                px: "12px",
                borderRadius: "9999px",
                backgroundColor: "#161616",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                color: "grey.200",
                ...TYPE_BODY_XS,
                "&:hover": { color: "common.black", borderColor: "rgba(255, 255, 255, 0.18)" },
              }}
            >
              <Box component="span" sx={{ color: "rgba(255,255,255,0.45)" }}>Sort</Box>
              <Box component="span" sx={{ color: "common.black" }}>{activeGridSortLabel}</Box>
              <ChevronDownSm rotated={Boolean(gridSortAnchor)} />
            </ButtonBase>
          )}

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

      {/* VIEW 1: Portals List Table */}
      {view === "list" ? (
        <Box sx={{ width: "100%", overflowX: "auto" }}>
          <Box sx={{ minWidth: "780px" }}>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                alignItems: "center",
                px: "12px",
                py: "6px",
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
              <Box sx={{ display: "flex", flexDirection: "column", px: "12px", pb: "12px", gap: "4px" }}>
                {Array.from({ length: 8 }).map((_, i) => (
                  <Box
                    key={i}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                      alignItems: "center",
                      height: "62px",
                      px: "10px",
                      borderTop: "1px solid rgba(255, 255, 255, 0.05)",
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <Skeleton variant="circular" width={36} height={36} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                        <Skeleton variant="rounded" width={120} height={14} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                        <Skeleton variant="rounded" width={72} height={11} sx={{ bgcolor: "rgba(255,255,255,0.04)" }} />
                      </Box>
                    </Box>
                    <Skeleton variant="rounded" width={78} height={14} sx={{ bgcolor: "rgba(255,255,255,0.05)" }} />
                    <Skeleton variant="rounded" width={54} height={14} sx={{ ml: "auto", bgcolor: "rgba(255,255,255,0.05)" }} />
                    <Skeleton variant="rounded" width={68} height={14} sx={{ ml: "auto", bgcolor: "rgba(255,255,255,0.05)" }} />
                    <Skeleton variant="rounded" width={64} height={14} sx={{ ml: "auto", bgcolor: "rgba(255,255,255,0.05)" }} />
                    <Skeleton variant="rounded" width={46} height={14} sx={{ ml: "auto", bgcolor: "rgba(255,255,255,0.05)" }} />
                  </Box>
                ))}
              </Box>
            ) : visible.length === 0 ? (
              <Box sx={{ py: "3.5rem", px: "16px", textAlign: "center", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  No pools match your current filters.
                </Typography>
              </Box>
            ) : (
              <Box sx={{ display: "flex", flexDirection: "column", px: "12px", pb: "10px" }}>
                {visible.map((p) => {
                  const meta = venueMeta(p.protocol);
                  const vol24 = p.volume24hUsd ?? (p.volume7dUsd != null ? p.volume7dUsd / 7 : null);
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
                        display: "grid",
                        gridTemplateColumns: GRID_COLUMNS_DESKTOP,
                        alignItems: "center",
                        minHeight: "62px",
                        borderTop: "1px solid rgba(255, 255, 255, 0.05)",
                        borderRadius: "12px",
                        cursor: "pointer",
                        transition: "background-color 140ms ease",
                        "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.035)" },
                      }}
                    >
                      {/* Pool Pair */}
                      <Box sx={{ display: "flex", alignItems: "center", gap: "12px", px: "10px", minWidth: 0 }}>
                        <PairLogos legs={p.legs} size="2.25rem" />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography
                            sx={{
                              ...TYPE_BODY_S,
                              color: "common.black",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {p.pair}
                          </Typography>
                          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }} noWrap>
                            {poolTypeLabel(p.poolType)}
                            {isConcentrated(p) ? " CL" : ""}
                          </Typography>
                        </Box>
                      </Box>

                      {/* Protocol */}
                      <Box sx={{ display: "flex", alignItems: "center", gap: "7px", px: "10px", minWidth: 0 }}>
                        {meta.logo && (
                          <Box
                            component="img"
                            src={meta.logo}
                            alt=""
                            sx={{ width: "18px", height: "18px", borderRadius: "5px", objectFit: "contain", flexShrink: 0 }}
                          />
                        )}
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
                          {meta.name}
                        </Typography>
                      </Box>

                      {/* APY */}
                      <Box sx={{ px: "10px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: p.apyPct != null ? UP : "grey.200", fontVariantNumeric: "tabular-nums" }}>
                          {pct(p.apyPct)}
                        </Typography>
                      </Box>

                      {/* TVL */}
                      <Box sx={{ px: "10px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                          {compactUsd(p.tvlUsd)}
                        </Typography>
                      </Box>

                      {/* 24h Volume */}
                      <Box sx={{ px: "10px", textAlign: "right" }}>
                        <Typography sx={{ ...TYPE_BODY_S, color: vol24 != null ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }}>
                          {vol24 != null ? compactUsd(vol24) : "—"}
                        </Typography>
                      </Box>

                      {/* Fee Tier */}
                      <Box sx={{ px: "10px", textAlign: "right" }}>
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
                    p: "16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "14px",
                    boxShadow: "1px 1px 0 0 rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: "11px" }}>
                    <Skeleton variant="circular" width={40} height={40} sx={{ bgcolor: "rgba(255,255,255,0.06)" }} />
                    <Box sx={{ flex: 1 }}>
                      <Skeleton variant="rounded" width="70%" height={14} sx={{ mb: "6px", bgcolor: "rgba(255,255,255,0.06)" }} />
                      <Skeleton variant="rounded" width="45%" height={11} sx={{ bgcolor: "rgba(255,255,255,0.04)" }} />
                    </Box>
                  </Box>
                  <Skeleton variant="rounded" width="100%" height={124} sx={{ borderRadius: "10px", bgcolor: "rgba(255,255,255,0.04)" }} />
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
              {visible.map((p, idx) => (
                <PoolGridCard
                  key={p.key}
                  pool={p}
                  rank={safePage * pageSize + idx + 1}
                  maxApy={maxApy}
                  totalTvl={totalTvl}
                  onClick={() => onOpenPool(p)}
                />
              ))}
            </Box>
          )}
        </Box>
      )}

      {/* Compact pagination footer when needed */}
      {pageCount > 1 && (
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
    </Box>
  );
}
