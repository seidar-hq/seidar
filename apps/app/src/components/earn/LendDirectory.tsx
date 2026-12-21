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
import { StatusPill } from "./EarnUI";
import { canLeverage, leverageSpokes, maxLeverage } from "./leverage";
import {
  LEND_PROTOCOLS,
  actionBlock,
  blndApr,
  compactUsd,
  marketDisplayName,
  marketStatus,
  marketSubtitle,
  pct,
  type LendProtocol,
  type Market,
} from "./lendData";

export type LendIndexMode = "supply" | "borrow" | "multiply";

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

type SortKey = "primary" | "tvl" | "secondary" | "util" | "ltv" | "name";
type SortState = { id: SortKey; dir: "asc" | "desc" } | null;

export type EnrichedMarket = Market & {
  displayName: string;
  subtitle: string;
  effSupplyApy: number | null;
  supplyBlndApr: number | null;
  effBorrowApy: number | null;
  borrowBlndApr: number | null;
  maxMult: number | null;
  canMult: boolean;
};

const APY_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ 1%", min: 1 },
  { label: "≥ 3%", min: 3 },
  { label: "≥ 6%", min: 6 },
  { label: "≥ 10%", min: 10 },
] as const;

const TVL_PRESETS = [
  { label: "Any", min: null as number | null },
  { label: "≥ $10K", min: 10_000 },
  { label: "≥ $100K", min: 100_000 },
  { label: "≥ $1M", min: 1_000_000 },
  { label: "≥ $5M", min: 5_000_000 },
] as const;

const MODE_TABS: { id: LendIndexMode; label: string }[] = [
  { id: "supply", label: "Supply" },
  { id: "borrow", label: "Borrow" },
  { id: "multiply", label: "Multiply" },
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
      style={{ transition: "transform 140ms ease", transform: rotated ? "rotate(180deg)" : "none", flexShrink: 0 }}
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
            "&:hover": { color: "common.black" },
            "&:hover::before": { opacity: 1, transform: "scale(1)" },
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

function FilterPill({
  label,
  active,
  open,
  onClick,
  onClear,
}: {
  label: string;
  active?: boolean;
  open?: boolean;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  onClear?: () => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={(t) => ({
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        height: "28px",
        px: "11px",
        borderRadius: "9999px",
        border: `1px solid ${active ? "rgba(255, 255, 255, 0.24)" : t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.10)" : t.palette.border.main1000}`,
        backgroundColor: active ? "rgba(255, 255, 255, 0.08)" : "rgba(255, 255, 255, 0.02)",
        color: active ? "common.black" : "grey.200",
        ...TYPE_BODY_XS,
        whiteSpace: "nowrap",
        transition: "background-color 140ms ease, border-color 140ms ease, color 140ms ease",
        "&:hover": {
          backgroundColor: "rgba(255, 255, 255, 0.07)",
          borderColor: "rgba(255, 255, 255, 0.20)",
          color: "common.black",
        },
      })}
    >
      <span>{label}</span>
      {active && onClear ? (
        <Box
          component="span"
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
          sx={{ display: "inline-flex", alignItems: "center", ml: "2px", opacity: 0.75, "&:hover": { opacity: 1 } }}
        >
          <CloseRoundedIcon sx={{ fontSize: "13px" }} />
        </Box>
      ) : (
        <ChevronDownSm rotated={open} />
      )}
    </ButtonBase>
  );
}

const popoverPaperSx = {
  mt: "6px",
  minWidth: "184px",
  p: "6px",
  borderRadius: "16px",
  backgroundColor: "#141414",
  backgroundImage: "none",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.55)",
} as const;

function PopoverOption({
  selected,
  label,
  icon,
  right,
  onClick,
}: {
  selected: boolean;
  label: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        width: "100%",
        px: "10px",
        py: "7px",
        borderRadius: "10px",
        textAlign: "left",
        backgroundColor: selected ? "rgba(255, 255, 255, 0.08)" : "transparent",
        color: selected ? "common.black" : "grey.200",
        transition: "background-color 120ms ease, color 120ms ease",
        "&:hover": { backgroundColor: "rgba(255, 255, 255, 0.06)", color: "common.black" },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
        {icon}
        <Typography sx={{ ...TYPE_BODY_XS, color: "inherit" }} noWrap>
          {label}
        </Typography>
      </Box>
      {right ?? (selected ? <CheckRoundedIcon sx={{ fontSize: "15px", color: "common.black" }} /> : null)}
    </ButtonBase>
  );
}

function ProtocolBadgeIcon({ protocol, size = 40 }: { protocol: LendProtocol; size?: number }) {
  const proto = LEND_PROTOCOLS[protocol];
  const bg =
    protocol === "blend"
      ? "#00C86F"
      : protocol === "precept"
        ? "#0C1E40"
        : "#0B0B0D";
  return (
    <Box
      sx={{
        position: "relative",
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        flexShrink: 0,
        backgroundColor: bg,
        overflow: "hidden",
        display: "grid",
        placeItems: "center",
      }}
    >
      <Box
        component="img"
        src={proto.logo}
        alt={proto.name}
        sx={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
        }}
      />
    </Box>
  );
}

/** Portals-style Market identity cell: 40x40 full-bleed protocol circle + name + uppercase subtitle. */
function MarketIdentityCell({ m }: { m: EnrichedMarket }) {
  const st = marketStatus(m.status);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
      <ProtocolBadgeIcon protocol={m.protocol} size={40} />
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <Typography
            sx={{
              ...TYPE_BODY_S,
              color: "common.black",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {m.displayName}
          </Typography>
          {st && <StatusPill info={st} small />}
        </Box>
        <Typography
          sx={{
            ...TYPE_BODY_XS,
            fontSize: "12px",
            color: "grey.200",
            textTransform: "uppercase",
            letterSpacing: "0.02em",
            mt: "1px",
          }}
          noWrap
        >
          {m.subtitle}
        </Typography>
      </Box>
    </Box>
  );
}

/** Underlying Asset cell (icon + name, no pill). */
function AssetPillCell({ m }: { m: EnrichedMarket }) {
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0, maxWidth: "100%" }}>
      <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} size="24px" />
      <Typography component="span" sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
        {m.code}
      </Typography>
    </Box>
  );
}

function computeMaxMultiply(m: Market, allMarkets: Market[]): number | null {
  const longSpokes = leverageSpokes(m, allMarkets, "long");
  const shortSpokes = leverageSpokes(m, allMarkets, "short");
  let best = 0;
  for (const s of longSpokes) {
    const cLtv = m.protocol === "blend" ? (m.ltvPct ?? 0) / 100 : (m.xoxno?.spokes.find((x) => x.spokeId === s.spokeId)?.ltvBps ?? 0) / 10_000;
    for (const d of s.options) {
      const pLtv = cLtv * (d.protocol === "blend" ? (d.lFactor ?? 0) : 1);
      const lev = maxLeverage(pLtv);
      if (lev > best) best = lev;
    }
  }
  for (const s of shortSpokes) {
    for (const c of s.options) {
      const cLtv = c.protocol === "blend" ? (c.ltvPct ?? 0) / 100 : (c.xoxno?.spokes.find((x) => x.spokeId === s.spokeId)?.ltvBps ?? 0) / 10_000;
      const pLtv = cLtv * (m.protocol === "blend" ? (m.lFactor ?? 0) : 1);
      const lev = maxLeverage(pLtv);
      if (lev > best) best = lev;
    }
  }
  return best > 1.1 ? best : null;
}

const TABLE_GRID = "minmax(220px, 2.35fr) minmax(105px, 1.05fr) minmax(110px, 1fr) minmax(110px, 1fr) minmax(96px, 0.9fr) minmax(88px, 0.85fr)";

export default function LendDirectory({
  markets,
  blndPx,
  loading,
  mode,
  onModeChange,
  onOpenMarket,
}: {
  markets: Market[];
  blndPx: number | null;
  loading: boolean;
  mode: LendIndexMode;
  onModeChange: (next: LendIndexMode) => void;
  onOpenMarket: (m: Market, mode: LendIndexMode) => void;
}) {
  const [sort, setSort] = useState<SortState>({ id: "tvl", dir: "desc" });
  const [justClickedCol, setJustClickedCol] = useState<SortKey | null>(null);
  const [protocolFilter, setProtocolFilter] = useState<LendProtocol | null>(null);
  const [minApy, setMinApy] = useState<number | null>(null);
  const [minTvl, setMinTvl] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [anchor, setAnchor] = useState<{ kind: "sort" | "protocol" | "apy" | "tvl"; el: HTMLElement } | null>(null);

  // Reset default sort cleanly when switching modes
  useEffect(() => {
    if (mode === "multiply") setSort({ id: "primary", dir: "desc" });
    else if (mode === "borrow") setSort({ id: "tvl", dir: "desc" });
    else setSort({ id: "tvl", dir: "desc" });
  }, [mode]);

  const enriched = useMemo<EnrichedMarket[]>(() => {
    return markets
      .filter((m) => m.suppliedUsd >= 1 || (m.status ?? 0) < 6)
      .map((m) => {
        const supplyBlndApr = blndApr(m, "supply", blndPx);
        const borrowBlndApr = blndApr(m, "borrow", blndPx);
        const effSupplyApy = m.supplyApy != null ? m.supplyApy + (supplyBlndApr ?? 0) : null;
        const effBorrowApy = m.borrowApy != null ? Math.max(0, m.borrowApy - (borrowBlndApr ?? 0)) : null;
        const canMult = canLeverage(m, markets);
        const maxMult = canMult ? computeMaxMultiply(m, markets) : null;
        return {
          ...m,
          displayName: marketDisplayName(m),
          subtitle: marketSubtitle(m),
          effSupplyApy,
          supplyBlndApr,
          effBorrowApy,
          borrowBlndApr,
          maxMult,
          canMult,
        };
      });
  }, [markets, blndPx]);

  const modeRows = useMemo(() => {
    if (mode === "borrow") {
      return enriched.filter((m) => m.canBorrow && !actionBlock(m, "borrow"));
    }
    if (mode === "multiply") {
      return enriched.filter((m) => m.canMult && m.maxMult != null && !actionBlock(m, "leverage"));
    }
    // Supply: show supplyable markets (exclude frozen/setup without supply)
    return enriched.filter((m) => !actionBlock(m, "supply") || m.suppliedUsd >= 1_000);
  }, [enriched, mode]);

  const protocolCounts = useMemo(() => {
    const counts = new Map<LendProtocol, number>();
    for (const r of modeRows) counts.set(r.protocol, (counts.get(r.protocol) ?? 0) + 1);
    return counts;
  }, [modeRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return modeRows.filter((m) => {
      if (protocolFilter && m.protocol !== protocolFilter) return false;
      if (minApy != null) {
        const rate = mode === "borrow" ? m.effBorrowApy : m.effSupplyApy;
        if (rate == null || rate < minApy) return false;
      }
      if (minTvl != null) {
        const liq = mode === "borrow" ? m.availableUsd : m.suppliedUsd;
        if (liq < minTvl) return false;
      }
      if (q) {
        const hay = `${m.displayName} ${m.code} ${m.poolName} ${LEND_PROTOCOLS[m.protocol].name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [modeRows, protocolFilter, minApy, minTvl, search, mode]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const active = sort ?? { id: "tvl" as SortKey, dir: "desc" as const };
    const mul = active.dir === "asc" ? 1 : -1;
    const numVal = (m: EnrichedMarket): number => {
      switch (active.id) {
        case "primary":
          if (mode === "supply") return m.effSupplyApy ?? -Infinity;
          if (mode === "borrow") return m.effBorrowApy ?? Infinity;
          return m.maxMult ?? -Infinity;
        case "tvl":
          return mode === "borrow" ? m.availableUsd : m.suppliedUsd;
        case "secondary":
          if (mode === "borrow") return m.borrowedUsd;
          if (mode === "multiply") return m.effSupplyApy ?? -Infinity;
          return m.utilPct ?? -Infinity;
        case "util":
          return m.utilPct ?? -Infinity;
        case "ltv":
          return m.ltvPct != null ? m.ltvPct : -1;
        case "name":
          return 0;
      }
    };
    list.sort((a, b) => {
      if (active.id === "name") return a.displayName.localeCompare(b.displayName) * mul;
      const av = numVal(a);
      const bv = numVal(b);
      if (av === bv) return b.suppliedUsd - a.suppliedUsd;
      return (av - bv) * mul;
    });
    return list;
  }, [filtered, sort, mode]);

  const cycleSort = (id: SortKey) => {
    setJustClickedCol(id);
    setSort((prev) => {
      if (!prev || prev.id !== id) return { id, dir: id === "primary" && mode === "borrow" ? "asc" : "desc" };
      if (prev.dir === "desc") return { id, dir: "asc" };
      if (prev.dir === "asc") return id === "primary" && mode === "borrow" ? { id, dir: "desc" } : null;
      return null;
    });
  };

  const sortDirOf = (id: SortKey): "none" | "asc" | "desc" => (sort?.id === id ? sort.dir : "none");

  const hasFilters = protocolFilter != null || minApy != null || minTvl != null || search.trim().length > 0;
  const clearFilters = () => {
    setProtocolFilter(null);
    setMinApy(null);
    setMinTvl(null);
    setSearch("");
  };

  const sortOptions: { id: SortKey; dir: "asc" | "desc"; label: string }[] =
    mode === "supply"
      ? [
          { id: "tvl", dir: "desc", label: "by highest Supplied" },
          { id: "primary", dir: "desc", label: "by highest Supply APY" },
          { id: "ltv", dir: "desc", label: "by highest Max LTV" },
          { id: "util", dir: "desc", label: "by highest Utilization" },
          { id: "name", dir: "asc", label: "from A→Z" },
        ]
      : mode === "borrow"
        ? [
            { id: "tvl", dir: "desc", label: "by highest Available" },
            { id: "primary", dir: "asc", label: "by lowest Borrow APY" },
            { id: "secondary", dir: "desc", label: "by most Borrowed" },
            { id: "util", dir: "desc", label: "by highest Utilization" },
            { id: "name", dir: "asc", label: "from A→Z" },
          ]
        : [
            { id: "primary", dir: "desc", label: "by highest Multiply" },
            { id: "secondary", dir: "desc", label: "by highest Supply APY" },
            { id: "tvl", dir: "desc", label: "by highest Liquidity" },
            { id: "ltv", dir: "desc", label: "by highest Max LTV" },
            { id: "name", dir: "asc", label: "from A→Z" },
          ];

  const activeSortLabel =
    sortOptions.find((o) => sort && o.id === sort.id && o.dir === sort.dir)?.label ?? sortOptions[0].label;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", width: "100%" }}>
      {/* Single-line Toolbar: Supply/Borrow/Multiply + Sort / Protocol / APY / TVL + Search */}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          px: "16px",
          py: "12px",
        }}
      >
        {/* Left: Supply / Borrow / Multiply segmented tabs + market count */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", minWidth: 0 }}>
          <Box
            role="tablist"
            aria-label="Lending mode"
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
            {MODE_TABS.map((t) => {
              const active = mode === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => onModeChange(t.id)}
                  sx={{
                    height: "28px",
                    px: "13px",
                    borderRadius: "9999px",
                    fontSize: "13px",
                    fontWeight: active ? 600 : 500,
                    color: active ? "#FFFFFF" : "grey.200",
                    backgroundColor: active ? "#346CFF" : "transparent",
                    transition: "background-color 140ms ease, color 140ms ease",
                    "&:hover": {
                      color: "#FFFFFF",
                      backgroundColor: active ? "#346CFF" : "rgba(255, 255, 255, 0.06)",
                    },
                  }}
                >
                  {t.label}
                </ButtonBase>
              );
            })}
          </Box>

          <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {loading ? "Loading…" : `${sorted.length} ${sorted.length === 1 ? "market" : "markets"}`}
          </Typography>
        </Box>

        {/* Right: Sort + Protocol / APY / TVL filters + Search on the same line */}
        <Box sx={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", minWidth: 0 }}>
          <FilterPill
            label={`Sort ${activeSortLabel}`}
            open={anchor?.kind === "sort"}
            onClick={(e) => setAnchor({ kind: "sort", el: e.currentTarget })}
          />
          <FilterPill
            label={protocolFilter ? LEND_PROTOCOLS[protocolFilter].name : "Protocol"}
            active={protocolFilter != null}
            open={anchor?.kind === "protocol"}
            onClick={(e) => setAnchor({ kind: "protocol", el: e.currentTarget })}
            onClear={() => setProtocolFilter(null)}
          />
          <FilterPill
            label={minApy != null ? `APY ≥ ${minApy}%` : "APY"}
            active={minApy != null}
            open={anchor?.kind === "apy"}
            onClick={(e) => setAnchor({ kind: "apy", el: e.currentTarget })}
            onClear={() => setMinApy(null)}
          />
          <FilterPill
            label={minTvl != null ? `TVL ≥ ${compactUsd(minTvl)}` : mode === "borrow" ? "Available" : "TVL"}
            active={minTvl != null}
            open={anchor?.kind === "tvl"}
            onClick={(e) => setAnchor({ kind: "tvl", el: e.currentTarget })}
            onClear={() => setMinTvl(null)}
          />
          {hasFilters && (
            <ButtonBase
              onClick={clearFilters}
              sx={{
                height: "28px",
                px: "8px",
                borderRadius: "9999px",
                ...TYPE_BODY_XS,
                color: "grey.200",
                "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
              }}
            >
              Clear
            </ButtonBase>
          )}

          {/* Compact Search Pill */}
          <Box
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "28px",
              px: "10px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255, 255, 255, 0.03)",
              border: "1px solid rgba(255, 255, 255, 0.10)",
              width: { xs: "100%", sm: "11.5rem" },
              transition: "border-color 140ms ease, background-color 140ms ease",
              "&:focus-within": { borderColor: "rgba(255, 255, 255, 0.28)", backgroundColor: "rgba(255, 255, 255, 0.05)" },
            }}
          >
            <SearchRoundedIcon sx={{ fontSize: "14px", color: "grey.200", flexShrink: 0 }} />
            <InputBase
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search markets"
              fullWidth
              inputProps={{ "aria-label": "Filter lending markets" }}
              sx={{
                ...TYPE_BODY_XS,
                color: "common.black",
                "& input": { p: 0, "&::placeholder": { color: "rgba(255, 255, 255, 0.45)", opacity: 1 } },
              }}
            />
            {search && (
              <ButtonBase onClick={() => setSearch("")} aria-label="Clear search" sx={{ color: "grey.200", "&:hover": { color: "common.black" } }}>
                <CloseRoundedIcon sx={{ fontSize: "13px" }} />
              </ButtonBase>
            )}
          </Box>
        </Box>
      </Box>

      {/* Popovers */}
      <Popover
        open={anchor?.kind === "sort"}
        anchorEl={anchor?.kind === "sort" ? anchor.el : null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        {sortOptions.map((o) => (
          <PopoverOption
            key={`${o.id}:${o.dir}`}
            selected={!!sort && sort.id === o.id && sort.dir === o.dir}
            label={`Sort ${o.label}`}
            onClick={() => {
              setSort({ id: o.id, dir: o.dir });
              setAnchor(null);
            }}
          />
        ))}
      </Popover>

      <Popover
        open={anchor?.kind === "protocol"}
        anchorEl={anchor?.kind === "protocol" ? anchor.el : null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        <PopoverOption
          selected={protocolFilter === null}
          label="All protocols"
          right={<Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>{modeRows.length}</Typography>}
          onClick={() => {
            setProtocolFilter(null);
            setAnchor(null);
          }}
        />
        {(["blend", "xoxno", "precept"] as LendProtocol[]).map((id) => {
          const meta = LEND_PROTOCOLS[id];
          const count = protocolCounts.get(id) ?? 0;
          return (
            <PopoverOption
              key={id}
              selected={protocolFilter === id}
              label={meta.name}
              icon={<ProtocolBadgeIcon protocol={id} size={18} />}
              right={<Typography sx={{ ...TYPE_BODY_XS, color: "grey.200" }}>{count}</Typography>}
              onClick={() => {
                setProtocolFilter(id);
                setAnchor(null);
              }}
            />
          );
        })}
      </Popover>

      <Popover
        open={anchor?.kind === "apy"}
        anchorEl={anchor?.kind === "apy" ? anchor.el : null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        {APY_PRESETS.map((p) => (
          <PopoverOption
            key={p.label}
            selected={minApy === p.min}
            label={p.label}
            onClick={() => {
              setMinApy(p.min);
              setAnchor(null);
            }}
          />
        ))}
      </Popover>

      <Popover
        open={anchor?.kind === "tvl"}
        anchorEl={anchor?.kind === "tvl" ? anchor.el : null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        slotProps={{ paper: { sx: popoverPaperSx } }}
      >
        {TVL_PRESETS.map((p) => (
          <PopoverOption
            key={p.label}
            selected={minTvl === p.min}
            label={p.label}
            onClick={() => {
              setMinTvl(p.min);
              setAnchor(null);
            }}
          />
        ))}
      </Popover>

      {/* ==================== LIST VIEW (Portals table matching VaultsDirectory) ==================== */}
      <Box sx={{ width: "100%", overflowX: "auto" }}>
        <Box role="table" sx={{ minWidth: "700px", width: "100%" }}>
          {/* Header Row — no top/bottom borders (matching VaultsDirectory) */}
          <Box
            role="rowgroup"
            sx={{
              display: "grid",
              gridTemplateColumns: TABLE_GRID,
              px: "4px",
              pt: "6px",
              pb: "2px",
            }}
          >
              <PortalsHeadCell
                label="Market"
                sortable
                sortDir={sortDirOf("name")}
                justClicked={justClickedCol === "name"}
                onClick={() => cycleSort("name")}
                onMouseLeave={() => setJustClickedCol(null)}
              />
              <PortalsHeadCell label="Asset" sortDir="none" />
              {mode === "supply" && (
                <>
                  <PortalsHeadCell
                    label="Supply APY"
                    tip="Annual yield paid to suppliers, including BLND emissions where active."
                    align="right"
                    sortable
                    sortDir={sortDirOf("primary")}
                    justClicked={justClickedCol === "primary"}
                    onClick={() => cycleSort("primary")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Supplied"
                    tip="Total value supplied in this market."
                    align="right"
                    sortable
                    sortDir={sortDirOf("tvl")}
                    justClicked={justClickedCol === "tvl"}
                    onClick={() => cycleSort("tvl")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Utilization"
                    align="right"
                    sortable
                    sortDir={sortDirOf("util")}
                    justClicked={justClickedCol === "util"}
                    onClick={() => cycleSort("util")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Max LTV"
                    tip="Maximum borrow power unlocked when supplied as collateral."
                    align="right"
                    sortable
                    sortDir={sortDirOf("ltv")}
                    justClicked={justClickedCol === "ltv"}
                    onClick={() => cycleSort("ltv")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                </>
              )}
              {mode === "borrow" && (
                <>
                  <PortalsHeadCell
                    label="Borrow APY"
                    tip="Annual borrowing rate (net of BLND borrow offsets where active)."
                    align="right"
                    sortable
                    sortDir={sortDirOf("primary")}
                    justClicked={justClickedCol === "primary"}
                    onClick={() => cycleSort("primary")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Available"
                    tip="Liquidity currently available to borrow."
                    align="right"
                    sortable
                    sortDir={sortDirOf("tvl")}
                    justClicked={justClickedCol === "tvl"}
                    onClick={() => cycleSort("tvl")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Borrowed"
                    align="right"
                    sortable
                    sortDir={sortDirOf("secondary")}
                    justClicked={justClickedCol === "secondary"}
                    onClick={() => cycleSort("secondary")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Utilization"
                    align="right"
                    sortable
                    sortDir={sortDirOf("util")}
                    justClicked={justClickedCol === "util"}
                    onClick={() => cycleSort("util")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                </>
              )}
              {mode === "multiply" && (
                <>
                  <PortalsHeadCell
                    label="Max Multiply"
                    tip="Highest safe one-step or looped leverage supported for this market."
                    align="right"
                    sortable
                    sortDir={sortDirOf("primary")}
                    justClicked={justClickedCol === "primary"}
                    onClick={() => cycleSort("primary")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Supply APY"
                    align="right"
                    sortable
                    sortDir={sortDirOf("secondary")}
                    justClicked={justClickedCol === "secondary"}
                    onClick={() => cycleSort("secondary")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Supplied"
                    align="right"
                    sortable
                    sortDir={sortDirOf("tvl")}
                    justClicked={justClickedCol === "tvl"}
                    onClick={() => cycleSort("tvl")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Max LTV"
                    align="right"
                    sortable
                    sortDir={sortDirOf("ltv")}
                    justClicked={justClickedCol === "ltv"}
                    onClick={() => cycleSort("ltv")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                </>
              )}
            </Box>

            {/* Rows */}
            {loading && !sorted.length ? (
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
            ) : !sorted.length ? (
              <Box sx={{ py: "4rem", px: "1.5rem", textAlign: "center" }}>
                <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>
                  {hasFilters
                    ? "No lending markets match those filters."
                    : mode === "multiply"
                      ? "No markets currently support Multiply."
                      : "No lending markets loaded right now."}
                </Typography>
              </Box>
            ) : (
              <Box role="rowgroup">
                {sorted.map((m, idx) => (
                  <Box
                    key={m.key}
                    role="row"
                    tabIndex={0}
                    onClick={() => onOpenMarket(m, mode)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenMarket(m, mode);
                      }
                    }}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: TABLE_GRID,
                      alignItems: "center",
                      px: "4px",
                      minHeight: "82px",
                      cursor: "pointer",
                      outline: "none",
                      borderBottom: idx < sorted.length - 1 ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
                      transition: "background-color 120ms ease",
                      "&:hover, &:focus-visible": { backgroundColor: "rgba(255, 255, 255, 0.03)" },
                    }}
                  >
                    <Box role="cell" sx={{ px: "14px", py: "14px", minWidth: 0 }}>
                      <MarketIdentityCell m={m} />
                    </Box>
                    <Box role="cell" sx={{ px: "14px", py: "14px", minWidth: 0 }}>
                      <AssetPillCell m={m} />
                    </Box>

                    {mode === "supply" && (
                      <>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: m.effSupplyApy != null && m.effSupplyApy > 0 ? UP : "common.black" }}>
                            {pct(m.effSupplyApy)}
                          </Typography>
                          {m.supplyBlndApr != null && (
                            <Typography sx={{ fontSize: "11px", color: "grey.200", lineHeight: 1.25 }}>
                              +{pct(m.supplyBlndApr)} BLND
                            </Typography>
                          )}
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{compactUsd(m.suppliedUsd)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{pct(m.utilPct, 1)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: m.ltvPct != null ? "common.black" : "grey.200" }}>
                            {m.ltvPct != null ? `${m.ltvPct.toFixed(0)}%` : "—"}
                          </Typography>
                        </Box>
                      </>
                    )}

                    {mode === "borrow" && (
                      <>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{pct(m.effBorrowApy)}</Typography>
                          {m.borrowBlndApr != null && (
                            <Typography sx={{ fontSize: "11px", color: UP, lineHeight: 1.25 }}>
                              −{pct(m.borrowBlndApr)} BLND
                            </Typography>
                          )}
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{compactUsd(m.availableUsd)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "grey.200" }}>{compactUsd(m.borrowedUsd)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{pct(m.utilPct, 1)}</Typography>
                        </Box>
                      </>
                    )}

                    {mode === "multiply" && (
                      <>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: UP, fontWeight: 600 }}>
                            {m.maxMult != null ? `${m.maxMult.toFixed(1)}x` : "—"}
                          </Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{pct(m.effSupplyApy)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{compactUsd(m.suppliedUsd)}</Typography>
                        </Box>
                        <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>
                            {m.ltvPct != null ? `${m.ltvPct.toFixed(0)}%` : "—"}
                          </Typography>
                        </Box>
                      </>
                    )}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </Box>
    </Box>
  );
}
