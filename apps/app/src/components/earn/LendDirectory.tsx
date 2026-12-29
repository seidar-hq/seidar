"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Fade from "@mui/material/Fade";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Popper from "@mui/material/Popper";
import Skeleton from "@mui/material/Skeleton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import TokenLogo from "@/components/common/TokenLogo";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";
import { PositionBadge, StatusPill } from "./EarnUI";
import { EarnMobileBottomBar } from "./EarnMobileChrome";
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

type SortKey = "primary" | "tvl" | "secondary" | "util" | "ltv" | "collateralApy" | "name";
type SortState = { id: SortKey; dir: "asc" | "desc" } | null;

export type BorrowOption = {
  market: Market;
  tokenName: string;
  effBorrowApy: number | null;
  borrowBlndApr: number | null;
  maxLtvPct: number | null;
  liqThresholdPct: number | null;
};

export type EnrichedMarket = Market & {
  displayName: string;
  subtitle: string;
  tokenName: string;
  effSupplyApy: number | null;
  supplyBlndApr: number | null;
  effBorrowApy: number | null;
  borrowBlndApr: number | null;
  maxMult: number | null;
  canMult: boolean;
  /** Assets borrowable when posting this market as collateral (same Blend/Precept pool or shared XOXNO spoke). */
  borrowOptions: BorrowOption[];
  bestBorrowApy: number | null;
  bestBorrowBlndApr: number | null;
  maxPairLtvPct: number | null;
  maxLiqThresholdPct: number | null;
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
  sublabel,
  tip,
  align = "left",
  sortable,
  sortDir,
  justClicked,
  onClick,
  onMouseLeave,
}: {
  label: string;
  sublabel?: string;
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
        display: "inline-flex",
        flexDirection: "column",
        alignItems: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
        lineHeight: 1.2,
      }}
    >
      <Box
        component="span"
        sx={{
          ...TYPE_BODY_XS,
          fontWeight: active ? 700 : 500,
          color: "inherit",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </Box>
      {sublabel && (
        <Box
          component="span"
          sx={{
            fontSize: "11px",
            lineHeight: "14px",
            fontWeight: 500,
            color: "grey.200",
            opacity: 0.78,
            whiteSpace: "nowrap",
          }}
        >
          {sublabel}
        </Box>
      )}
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
function MarketIdentityCell({
  m,
  position,
}: {
  m: EnrichedMarket;
  position?: { suppliedUsd: number; borrowedUsd: number };
}) {
  const st = marketStatus(m.status);
  const posTip = position
    ? [
        position.suppliedUsd >= 0.01 ? `Supplied ${compactUsd(position.suppliedUsd)}` : null,
        position.borrowedUsd >= 0.01 ? `Borrowed ${compactUsd(position.borrowedUsd)}` : null,
      ]
        .filter(Boolean)
        .join(" · ") || "Active position"
    : undefined;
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
              minWidth: 0,
            }}
          >
            {m.displayName}
          </Typography>
          {position && <PositionBadge tip={posTip} />}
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

const KNOWN_TOKEN_NAMES: Record<string, string> = {
  XLM: "Stellar Lumens",
  USDC: "USD Coin",
  EURC: "Euro Coin",
  PYUSD: "PayPal USD",
  BLND: "Blend",
  AQUA: "Aquarius",
  CETES: "Etherfuse CETES",
  USTRY: "Etherfuse USTRY",
  TESOURO: "Etherfuse TESOURO",
  USDY: "Ondo US Dollar Yield",
  BENJI: "Franklin OnChain U.S. Gov",
  EARNUSDC: "Gami Earn USDC",
  EARNXLM: "Gami Earn XLM",
  SENTUSDC: "Sentora Evergreen USDC",
  USPC: "USPC",
  DEJAAA: "Centrifuge deJAAA",
};

function fmtLtv(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const rounded = Math.round(v * 10) / 10;
  return Math.abs(rounded - Math.round(rounded)) < 0.05 ? `${Math.round(rounded)}%` : `${rounded.toFixed(1)}%`;
}

/** Underlying Asset cell (icon + name, no pill). */
function AssetPillCell({ m }: { m: EnrichedMarket }) {
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0, maxWidth: "100%" }}>
      <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} src={m.xoxno?.logoUrl} size="24px" />
      <Typography component="span" sx={{ ...TYPE_BODY_S, color: "common.black" }} noWrap>
        {m.code}
      </Typography>
    </Box>
  );
}

/** Borrow tab Collateral cell: token icon and symbol abbreviation only. */
function CollateralCell({ m }: { m: EnrichedMarket }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, maxWidth: "100%" }}>
      <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} src={m.xoxno?.logoUrl} size="28px" />
      <Typography component="span" sx={{ ...TYPE_BODY_S, color: "common.black", fontWeight: 600, display: "block" }} noWrap>
        {m.code}
      </Typography>
    </Box>
  );
}

/** Overlapping borrowable token stack in the Borrow tab; hovering opens the "Borrow against <CODE>" card. */
const YouCanBorrowCell = memo(function YouCanBorrowCell({
  m,
  onEnter,
  onLeave,
  onToggle,
}: {
  m: EnrichedMarket;
  onEnter: (market: EnrichedMarket, el: HTMLElement) => void;
  onLeave: () => void;
  onToggle: (market: EnrichedMarket, el: HTMLElement) => void;
}) {
  const shown = m.borrowOptions.slice(0, 3);
  const extra = m.borrowOptions.length - shown.length;
  return (
    <Box
      role="button"
      tabIndex={0}
      aria-label={`View ${m.borrowOptions.length} borrowable ${m.borrowOptions.length === 1 ? "asset" : "assets"} against ${m.code}`}
      onMouseEnter={(e) => onEnter(m, e.currentTarget)}
      onMouseLeave={onLeave}
      onFocus={(e) => onEnter(m, e.currentTarget)}
      onBlur={onLeave}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(m, e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onToggle(m, e.currentTarget);
        }
      }}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        cursor: "pointer",
        outline: "none",
      }}
    >
      {shown.map((opt, idx) => (
        <Box
          key={opt.market.key}
          sx={{
            width: "26px",
            height: "26px",
            borderRadius: "50%",
            border: "2px solid #141414",
            backgroundColor: "#141414",
            display: "grid",
            placeItems: "center",
            overflow: "hidden",
            ml: idx === 0 ? 0 : "-8px",
            position: "relative",
            zIndex: shown.length - idx + 1,
            flexShrink: 0,
          }}
        >
          <TokenLogo code={opt.market.code} issuer={opt.market.issuer} contract={opt.market.contract} src={opt.market.xoxno?.logoUrl} size="22px" />
        </Box>
      ))}
      {extra > 0 && (
        <Box
          sx={{
            width: "26px",
            height: "26px",
            ml: "-6px",
            position: "relative",
            zIndex: shown.length + 2,
            borderRadius: "50%",
            backgroundColor: "#262626",
            border: "none",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "10.5px",
            fontWeight: 600,
            lineHeight: 1,
            color: "common.black",
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
          }}
        >
          +{extra}
        </Box>
      )}
    </Box>
  );
});

/** Floating hover card listing every asset borrowable against `market`, using Seidar dark surface tokens. */
function BorrowAgainstCard({
  market,
  onSelect,
}: {
  market: EnrichedMarket;
  onSelect: (borrowMarket: Market) => void;
}) {
  const count = market.borrowOptions.length;
  return (
    <Box
      sx={{
        width: "min(430px, calc(100vw - 24px))",
        borderRadius: "16px",
        backgroundColor: "#141414",
        border: "1px solid rgba(255, 255, 255, 0.12)",
        boxShadow: "0 18px 44px rgba(0, 0, 0, 0.68)",
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          px: "16px",
          py: "12px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        }}
      >
        <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }} noWrap>
          Borrow against {market.code}
        </Typography>
        <Typography
          sx={{
            fontSize: "12.5px",
            fontWeight: 500,
            color: "grey.200",
            fontVariantNumeric: "tabular-nums",
            flexShrink: 0,
          }}
        >
          {count} {count === 1 ? "asset" : "assets"}
        </Typography>
      </Box>

      {/* Column labels */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.45fr) minmax(74px, 0.78fr) minmax(56px, 0.56fr) minmax(76px, 0.76fr)",
          alignItems: "center",
          gap: "8px",
          px: "16px",
          pt: "10px",
          pb: "6px",
        }}
      >
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200" }}>Asset</Typography>
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200", textAlign: "right" }}>Borrow APY</Typography>
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200", textAlign: "right" }}>Max LTV</Typography>
        <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "grey.200", textAlign: "right" }}>Available</Typography>
      </Box>

      {/* Borrowable asset rows */}
      <Box sx={{ maxHeight: "320px", overflowY: "auto", px: "8px", pb: "8px", display: "flex", flexDirection: "column", gap: "2px" }}>
        {market.borrowOptions.map((opt) => (
            <ButtonBase
              key={opt.market.key}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(opt.market);
              }}
              sx={{
                display: "grid",
                gridTemplateColumns: "minmax(0, 1.45fr) minmax(74px, 0.78fr) minmax(56px, 0.56fr) minmax(76px, 0.76fr)",
                alignItems: "center",
                gap: "8px",
                width: "100%",
                px: "8px",
                py: "8px",
                borderRadius: "10px",
                textAlign: "left",
                transition: "background-color 120ms ease",
                "&:hover, &:focus-visible": {
                  backgroundColor: "rgba(255, 255, 255, 0.06)",
                },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                <TokenLogo code={opt.market.code} issuer={opt.market.issuer} contract={opt.market.contract} src={opt.market.xoxno?.logoUrl} size="28px" />
                <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }} noWrap>
                  {opt.market.code}
                </Typography>
              </Box>
              <Box sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "common.black", lineHeight: 1.25 }}>
                  {pct(opt.effBorrowApy)}
                </Typography>
                {opt.borrowBlndApr != null && (
                  <Typography sx={{ fontSize: "10.5px", color: UP, lineHeight: 1.2 }}>
                    −{pct(opt.borrowBlndApr)} BLND
                  </Typography>
                )}
              </Box>
              <Typography
                sx={{
                  fontSize: "14px",
                  fontWeight: 500,
                  color: "grey.200",
                  textAlign: "right",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {fmtLtv(opt.maxLtvPct)}
              </Typography>
              <Typography
                sx={{
                  fontSize: "13.5px",
                  fontWeight: 500,
                  color: "common.black",
                  textAlign: "right",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {compactUsd(opt.market.availableUsd)}
              </Typography>
            </ButtonBase>
          ))}
      </Box>
    </Box>
  );
}

type MarketIndex = {
  byPool: Map<string, Market[]>;
  xoxnoBorrowBySpoke: Map<number, Market[]>;
};

function buildMarketIndex(allMarkets: Market[]): MarketIndex {
  const byPool = new Map<string, Market[]>();
  const xoxnoBorrowBySpoke = new Map<number, Market[]>();
  for (const b of allMarkets) {
    if (b.protocol === "blend" || b.protocol === "precept") {
      const k = `${b.protocol}:${b.pool}`;
      let list = byPool.get(k);
      if (!list) {
        list = [];
        byPool.set(k, list);
      }
      list.push(b);
    } else if (b.protocol === "xoxno" && b.xoxno && b.canBorrow) {
      for (const s of b.xoxno.spokes) {
        if (!s.canBorrow) continue;
        let list = xoxnoBorrowBySpoke.get(s.spokeId);
        if (!list) {
          list = [];
          xoxnoBorrowBySpoke.set(s.spokeId, list);
        }
        list.push(b);
      }
    }
  }
  return { byPool, xoxnoBorrowBySpoke };
}

function computeBorrowOptions(
  m: Market,
  idx: MarketIndex,
  blndPx: number | null,
  tokenNameOf: (x: Market) => string,
): BorrowOption[] {
  if (!m.canCollateral || !(m.ltvPct && m.ltvPct > 0)) return [];
  if (m.status != null && m.status >= 2) return [];

  const out: BorrowOption[] = [];
  if (m.protocol === "blend" || m.protocol === "precept") {
    const peers = idx.byPool.get(`${m.protocol}:${m.pool}`) ?? [];
    for (const b of peers) {
      if (b.key === m.key || (m.contract && b.contract === m.contract)) continue;
      if (!b.canBorrow || actionBlock(b, "borrow")) continue;
      const borrowBlndApr = blndApr(b, "borrow", blndPx);
      const effBorrowApy = b.borrowApy != null ? Math.max(0, b.borrowApy - (borrowBlndApr ?? 0)) : null;
      const lf = b.lFactor != null && b.lFactor > 0 ? b.lFactor : 1;
      const maxLtvPct = m.ltvPct != null ? m.ltvPct * lf : null;
      out.push({
        market: b,
        tokenName: tokenNameOf(b),
        effBorrowApy,
        borrowBlndApr,
        maxLtvPct,
        liqThresholdPct: maxLtvPct,
      });
    }
  } else if (m.protocol === "xoxno" && m.xoxno) {
    const collSpokes = m.xoxno.spokes.filter((s) => s.canBeCollateral !== false && s.ltvBps > 0);
    if (!collSpokes.length) return [];
    const bestByKey = new Map<string, { market: Market; ltv: number; liq: number }>();
    for (const s of collSpokes) {
      const candidates = idx.xoxnoBorrowBySpoke.get(s.spokeId);
      if (!candidates) continue;
      const ltv = s.ltvBps / 100;
      const liq = s.liquidationThresholdBps != null && s.liquidationThresholdBps > 0 ? s.liquidationThresholdBps / 100 : ltv;
      for (const b of candidates) {
        if (b.key === m.key || (m.contract && b.contract === m.contract)) continue;
        const prev = bestByKey.get(b.key);
        if (!prev || ltv > prev.ltv) bestByKey.set(b.key, { market: b, ltv, liq });
      }
    }
    for (const { market: b, ltv, liq } of bestByKey.values()) {
      const effBorrowApy = b.borrowApy != null ? Math.max(0, b.borrowApy) : null;
      out.push({
        market: b,
        tokenName: tokenNameOf(b),
        effBorrowApy,
        borrowBlndApr: null,
        maxLtvPct: ltv,
        liqThresholdPct: liq,
      });
    }
  }

  out.sort((a, b) => b.market.availableUsd - a.market.availableUsd || b.market.suppliedUsd - a.market.suppliedUsd);
  return out;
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
const BORROW_TABLE_GRID =
  "minmax(185px, 1.85fr) minmax(125px, 1.15fr) minmax(118px, 1fr) minmax(96px, 0.85fr) minmax(108px, 0.95fr) minmax(110px, 0.95fr) minmax(104px, 0.95fr)";

/** Memoized table body so hovering "You can borrow" tokens never re-renders the table rows. */
const LendTableRows = memo(function LendTableRows({
  rows,
  mode,
  activeGrid,
  positionByMarket,
  onOpenMarket,
  onBorrowEnter,
  onBorrowLeave,
  onBorrowToggle,
}: {
  rows: EnrichedMarket[];
  mode: LendIndexMode;
  activeGrid: string;
  positionByMarket?: Map<string, { suppliedUsd: number; borrowedUsd: number }>;
  onOpenMarket: (m: Market, mode: LendIndexMode, pair?: { collateral?: Market; debt?: Market }) => void;
  onBorrowEnter: (market: EnrichedMarket, el: HTMLElement) => void;
  onBorrowLeave: () => void;
  onBorrowToggle: (market: EnrichedMarket, el: HTMLElement) => void;
}) {
  return (
    <Box role="rowgroup">
      {rows.map((m, idx) => {
        const openRow = () => {
          if (mode === "borrow") {
            onOpenMarket(m, "borrow", { collateral: m, debt: m.borrowOptions[0]?.market });
          } else if (mode === "multiply") {
            onOpenMarket(m, "multiply", { collateral: m });
          } else {
            onOpenMarket(m, mode);
          }
        };
        return (
          <Box
            key={m.key}
            role="row"
            tabIndex={0}
            onClick={openRow}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openRow();
              }
            }}
            sx={{
              display: "grid",
              gridTemplateColumns: activeGrid,
              alignItems: "center",
              px: "4px",
              minHeight: "82px",
              cursor: "pointer",
              outline: "none",
              borderBottom: idx < rows.length - 1 ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
              transition: "background-color 120ms ease",
              "&:hover, &:focus-visible": { backgroundColor: "rgba(255, 255, 255, 0.03)" },
            }}
          >
            <Box role="cell" sx={{ px: "14px", py: "14px", minWidth: 0 }}>
              <MarketIdentityCell m={m} position={positionByMarket?.get(`${m.protocol}:${m.pool}:${m.contract}`)} />
            </Box>
            <Box role="cell" sx={{ px: "14px", py: "14px", minWidth: 0 }}>
              {mode === "borrow" ? <CollateralCell m={m} /> : <AssetPillCell m={m} />}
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
                <Box role="cell" sx={{ px: "14px", py: "12px", minWidth: 0 }}>
                  <YouCanBorrowCell
                    m={m}
                    onEnter={onBorrowEnter}
                    onLeave={onBorrowLeave}
                    onToggle={onBorrowToggle}
                  />
                </Box>
                <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  <Typography sx={{ ...TYPE_BODY_S, color: (m.maxPairLtvPct ?? m.ltvPct) != null ? "common.black" : "grey.200" }}>
                    {fmtLtv(m.maxPairLtvPct ?? m.ltvPct)}
                  </Typography>
                  <Typography sx={{ fontSize: "12px", color: "grey.200", lineHeight: 1.3 }}>
                    {fmtLtv(m.maxLiqThresholdPct ?? m.maxPairLtvPct ?? m.ltvPct)}
                  </Typography>
                </Box>
                <Box role="cell" sx={{ px: "14px", py: "12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{compactUsd(m.suppliedUsd)}</Typography>
                  <Typography sx={{ fontSize: "12px", color: "grey.200", lineHeight: 1.3 }}>
                    {m.borrowedUsd > 0 || m.canBorrow ? compactUsd(m.borrowedUsd) : "—"}
                  </Typography>
                </Box>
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
                  <Typography sx={{ ...TYPE_BODY_S, color: "common.black" }}>{pct(m.bestBorrowApy)}</Typography>
                  {m.bestBorrowBlndApr != null ? (
                    <Typography sx={{ fontSize: "11px", color: UP, lineHeight: 1.25 }}>
                      −{pct(m.bestBorrowBlndApr)} BLND
                    </Typography>
                  ) : m.borrowOptions.length > 1 ? (
                    <Typography sx={{ fontSize: "11px", color: "grey.200", lineHeight: 1.25 }}>
                      from lowest
                    </Typography>
                  ) : null}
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
        );
      })}
    </Box>
  );
});

const LendDirectory = memo(function LendDirectory({
  markets,
  blndPx,
  loading,
  mode,
  onModeChange,
  onOpenMarket,
  positionByMarket,
  showPositions = false,
  onShowPositionsChange,
  positionsCount = 0,
  positionsContent,
}: {
  markets: Market[];
  blndPx: number | null;
  loading: boolean;
  mode: LendIndexMode;
  onModeChange: (next: LendIndexMode) => void;
  onOpenMarket: (m: Market, mode: LendIndexMode, pair?: { collateral?: Market; debt?: Market }) => void;
  positionByMarket?: Map<string, { suppliedUsd: number; borrowedUsd: number }>;
  showPositions?: boolean;
  onShowPositionsChange?: (open: boolean) => void;
  positionsCount?: number;
  positionsContent?: ReactNode;
}) {
  const { tokens: catalogueTokens } = useTokenCatalogue();
  const [sort, setSort] = useState<SortState>(() =>
    mode === "multiply" ? { id: "primary", dir: "desc" } : { id: "tvl", dir: "desc" },
  );
  const [justClickedCol, setJustClickedCol] = useState<SortKey | null>(null);
  const [protocolFilter, setProtocolFilter] = useState<LendProtocol | null>(null);
  const [minApy, setMinApy] = useState<number | null>(null);
  const [minTvl, setMinTvl] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [anchor, setAnchor] = useState<{ kind: "sort" | "protocol" | "apy" | "tvl"; el: HTMLElement } | null>(null);
  const [borrowHover, setBorrowHover] = useState<{ market: EnrichedMarket; el: HTMLElement } | null>(null);
  const lastHoverRef = useRef<{ market: EnrichedMarket; el: HTMLElement } | null>(null);
  const closeHoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popperRef = useRef<HTMLDivElement | null>(null);

  if (borrowHover) lastHoverRef.current = borrowHover;

  const cancelHoverClose = useCallback(() => {
    if (closeHoverTimer.current) {
      clearTimeout(closeHoverTimer.current);
      closeHoverTimer.current = null;
    }
  }, []);
  const scheduleHoverClose = useCallback(() => {
    cancelHoverClose();
    closeHoverTimer.current = setTimeout(() => setBorrowHover(null), 150);
  }, [cancelHoverClose]);
  const openBorrowHover = useCallback(
    (market: EnrichedMarket, el: HTMLElement) => {
      cancelHoverClose();
      setBorrowHover((prev) => (prev?.market.key === market.key && prev.el === el ? prev : { market, el }));
    },
    [cancelHoverClose],
  );
  const toggleBorrowHover = useCallback(
    (market: EnrichedMarket, el: HTMLElement) => {
      cancelHoverClose();
      setBorrowHover((prev) => (prev?.market.key === market.key ? null : { market, el }));
    },
    [cancelHoverClose],
  );

  const handleModeChange = useCallback(
    (next: LendIndexMode) => {
      if (showPositions) onShowPositionsChange?.(false);
      if (next === mode) return;
      cancelHoverClose();
      setBorrowHover(null);
      if (next === "borrow") setMinTvl(null);
      setSort(next === "multiply" ? { id: "primary", dir: "desc" } : { id: "tvl", dir: "desc" });
      onModeChange(next);
    },
    [mode, showPositions, cancelHoverClose, onModeChange, onShowPositionsChange],
  );

  useEffect(() => () => cancelHoverClose(), [cancelHoverClose]);

  useEffect(() => {
    if (!borrowHover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBorrowHover(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (borrowHover.el.contains(target) || popperRef.current?.contains(target)) return;
      setBorrowHover(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [borrowHover]);

  const tokenNameByKey = useMemo(() => {
    const byContract = new Map<string, string>();
    const byCode = new Map<string, string>();
    for (const t of catalogueTokens) {
      const name = t.name?.trim();
      if (!name) continue;
      if (t.contract) byContract.set(t.contract, name);
      const codeUp = t.code.toUpperCase();
      if (!byCode.has(codeUp)) byCode.set(codeUp, name);
    }
    return { byContract, byCode };
  }, [catalogueTokens]);

  const enriched = useMemo<EnrichedMarket[]>(() => {
    const tokenNameOf = (x: Market) =>
      (x.contract ? tokenNameByKey.byContract.get(x.contract) : undefined) ??
      x.xoxno?.name?.trim() ??
      tokenNameByKey.byCode.get(x.code.toUpperCase()) ??
      KNOWN_TOKEN_NAMES[x.code.toUpperCase()] ??
      "";
    const idx = buildMarketIndex(markets);
    return markets
      .filter((m) => m.suppliedUsd >= 1 || (m.status ?? 0) < 6)
      .map((m) => {
        const supplyBlndApr = blndApr(m, "supply", blndPx);
        const borrowBlndApr = blndApr(m, "borrow", blndPx);
        const effSupplyApy = m.supplyApy != null ? m.supplyApy + (supplyBlndApr ?? 0) : null;
        const effBorrowApy = m.borrowApy != null ? Math.max(0, m.borrowApy - (borrowBlndApr ?? 0)) : null;
        const canMult = canLeverage(m, markets);
        const maxMult = canMult ? computeMaxMultiply(m, markets) : null;
        const borrowOptions = computeBorrowOptions(m, idx, blndPx, tokenNameOf);
        let bestOpt: BorrowOption | null = null;
        let maxPairLtvPct: number | null = null;
        let maxLiqThresholdPct: number | null = null;
        for (const opt of borrowOptions) {
          if (opt.effBorrowApy != null && (bestOpt == null || bestOpt.effBorrowApy == null || opt.effBorrowApy < bestOpt.effBorrowApy)) {
            bestOpt = opt;
          }
          if (opt.maxLtvPct != null && (maxPairLtvPct == null || opt.maxLtvPct > maxPairLtvPct)) {
            maxPairLtvPct = opt.maxLtvPct;
            maxLiqThresholdPct = opt.liqThresholdPct ?? opt.maxLtvPct;
          }
        }
        return {
          ...m,
          displayName: marketDisplayName(m),
          subtitle: marketSubtitle(m),
          tokenName: tokenNameOf(m),
          effSupplyApy,
          supplyBlndApr,
          effBorrowApy,
          borrowBlndApr,
          maxMult,
          canMult,
          borrowOptions,
          bestBorrowApy: bestOpt?.effBorrowApy ?? null,
          bestBorrowBlndApr: bestOpt?.borrowBlndApr ?? null,
          maxPairLtvPct,
          maxLiqThresholdPct,
        };
      });
  }, [markets, blndPx, tokenNameByKey]);

  const modeRows = useMemo(() => {
    if (mode === "borrow") {
      return enriched.filter((m) => m.borrowOptions.length > 0);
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
        if (mode === "borrow") {
          const ok = m.borrowOptions.some((o) => o.effBorrowApy != null && o.effBorrowApy >= minApy);
          if (!ok) return false;
        } else {
          const rate = m.effSupplyApy;
          if (rate == null || rate < minApy) return false;
        }
      }
      if (minTvl != null) {
        if (m.suppliedUsd < minTvl) return false;
      }
      if (q) {
        const borrowHay = mode === "borrow" ? m.borrowOptions.map((o) => `${o.market.code} ${o.tokenName}`).join(" ") : "";
        const hay = `${m.displayName} ${m.code} ${m.tokenName} ${m.poolName} ${LEND_PROTOCOLS[m.protocol].name} ${borrowHay}`.toLowerCase();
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
          if (mode === "borrow") return m.bestBorrowApy ?? Infinity;
          return m.maxMult ?? -Infinity;
        case "tvl":
          return m.suppliedUsd;
        case "secondary":
          if (mode === "borrow") return m.borrowedUsd;
          if (mode === "multiply") return m.effSupplyApy ?? -Infinity;
          return m.utilPct ?? -Infinity;
        case "util":
          return m.utilPct ?? -Infinity;
        case "ltv":
          return mode === "borrow" ? (m.maxPairLtvPct ?? m.ltvPct ?? -1) : (m.ltvPct != null ? m.ltvPct : -1);
        case "collateralApy":
          return m.effSupplyApy ?? -Infinity;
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
            { id: "tvl", dir: "desc", label: "by highest Market size" },
            { id: "collateralApy", dir: "desc", label: "by highest Collateral APY" },
            { id: "primary", dir: "asc", label: "by lowest Borrow APY" },
            { id: "ltv", dir: "desc", label: "by highest Max LTV" },
            { id: "secondary", dir: "desc", label: "by most Borrowed" },
            { id: "name", dir: "asc", label: "from A→Z" },
          ]
        : [
            { id: "primary", dir: "desc", label: "by highest Multiply" },
            { id: "secondary", dir: "desc", label: "by highest Supply APY" },
            { id: "tvl", dir: "desc", label: "by highest Liquidity" },
            { id: "ltv", dir: "desc", label: "by highest Max LTV" },
            { id: "name", dir: "asc", label: "from A→Z" },
          ];

  const activeGrid = mode === "borrow" ? BORROW_TABLE_GRID : TABLE_GRID;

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
              maxWidth: "100%",
              overflowX: "auto",
              scrollbarWidth: "none",
              "&::-webkit-scrollbar": { display: "none" },
            }}
          >
            {MODE_TABS.map((t) => {
              const active = !showPositions && mode === t.id;
              return (
                <ButtonBase
                  key={t.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleModeChange(t.id)}
                  sx={{
                    height: "28px",
                    px: { xs: "10px", sm: "13px" },
                    borderRadius: "9999px",
                    fontSize: "13px",
                    fontWeight: active ? 600 : 500,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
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
            {onShowPositionsChange && (
              <ButtonBase
                role="tab"
                aria-selected={showPositions}
                onClick={() => {
                  cancelHoverClose();
                  setBorrowHover(null);
                  onShowPositionsChange(true);
                }}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  height: "28px",
                  px: { xs: "10px", sm: "13px" },
                  borderRadius: "9999px",
                  fontSize: "13px",
                  fontWeight: showPositions ? 600 : 500,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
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
            )}
          </Box>

          {showPositions && (
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
              {`${positionsCount} ${positionsCount === 1 ? "position" : "positions"}`}
            </Typography>
          )}
        </Box>

        {/* Single horizontally scrollable row: Market count + Sort + Protocol / APY / TVL filters (+ desktop Search) */}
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
            <Typography sx={{ ...TYPE_BODY_XS, color: "grey.200", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", mr: "2px" }}>
              {loading ? "Loading…" : `${sorted.length} ${sorted.length === 1 ? "market" : "markets"}`}
            </Typography>

            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", ml: { md: "auto" } }}>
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
              {mode !== "borrow" && (
                <FilterPill
                  label={minTvl != null ? `TVL ≥ ${compactUsd(minTvl)}` : "TVL"}
                  active={minTvl != null}
                  open={anchor?.kind === "tvl"}
                  onClick={(e) => setAnchor({ kind: "tvl", el: e.currentTarget })}
                  onClear={() => setMinTvl(null)}
                />
              )}
              {hasFilters && (
                <ButtonBase
                  onClick={clearFilters}
                  sx={{
                    height: "28px",
                    px: "8px",
                    borderRadius: "9999px",
                    whiteSpace: "nowrap",
                    ...TYPE_BODY_XS,
                    color: "grey.200",
                    "&:hover": { color: "common.black", backgroundColor: "rgba(255, 255, 255, 0.05)" },
                  }}
                >
                  Clear
                </ButtonBase>
              )}

              {/* Compact Search Pill (desktop/tablet — mobile uses floating bottom bar) */}
              <Box
                sx={{
                  display: { xs: "none", sm: "inline-flex" },
                  alignItems: "center",
                  gap: "6px",
                  height: "28px",
                  px: "10px",
                  borderRadius: "9999px",
                  backgroundColor: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid rgba(255, 255, 255, 0.10)",
                  width: "11.5rem",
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
        )}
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

      {/* ==================== POSITIONS OR MARKET LIST VIEW ==================== */}
      {showPositions ? (
        <Box sx={{ width: "100%" }}>{positionsContent}</Box>
      ) : (
        <>
          {/* Mobile stacked lending cards — zero horizontal scroll */}
          <Box sx={{ display: { xs: "flex", md: "none" }, flexDirection: "column", width: "100%" }}>
            {loading && !sorted.length ? (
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
                    <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <Skeleton variant="circular" width={40} height={40} sx={{ flexShrink: 0 }} />
                      <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
                        <Skeleton variant="rounded" width="58%" height={18} />
                        <Skeleton variant="rounded" width="4rem" height={18} sx={{ borderRadius: "9999px" }} />
                      </Box>
                    </Box>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <Skeleton variant="circular" width={18} height={18} />
                      <Skeleton variant="rounded" width="3.25rem" height={14} />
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
              sorted.map((m, idx) => {
                const pos = positionByMarket?.get(`${m.protocol}:${m.pool}:${m.contract}`);
                const hasPos = Boolean(pos && (pos.suppliedUsd > 0 || pos.borrowedUsd > 0));
                const posParts: string[] = [];
                if (pos && pos.suppliedUsd >= 0.01) posParts.push(`Supplied ${compactUsd(pos.suppliedUsd)}`);
                if (pos && pos.borrowedUsd >= 0.01) posParts.push(`Borrowed ${compactUsd(pos.borrowedUsd)}`);
                const status = marketStatus(m.status);
                const openRow = () => {
                  if (mode === "borrow") {
                    onOpenMarket(m, "borrow", { collateral: m, debt: m.borrowOptions[0]?.market });
                  } else if (mode === "multiply") {
                    onOpenMarket(m, "multiply", { collateral: m });
                  } else {
                    onOpenMarket(m, mode);
                  }
                };
                const last = idx === sorted.length - 1;
                return (
                  <Box
                    key={m.key}
                    role="button"
                    tabIndex={0}
                    onClick={openRow}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openRow();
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
                    {/* Header: protocol badge + market name + subtitle pill */}
                    <Box sx={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                      <ProtocolBadgeIcon protocol={m.protocol} size={40} />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                          <Typography
                            sx={{ fontSize: "15.5px", lineHeight: "20px", fontWeight: 600, color: "common.black", minWidth: 0 }}
                            noWrap
                          >
                            {m.displayName}
                          </Typography>
                          {hasPos && (
                            <PositionBadge tip={posParts.length > 0 ? posParts.join(" · ") : "Active position"} />
                          )}
                          {status && <StatusPill info={status} small />}
                        </Box>
                        <Box
                          sx={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            mt: "4px",
                            px: "8px",
                            py: "2px",
                            borderRadius: "9999px",
                            border: "1px solid rgba(255, 255, 255, 0.12)",
                            backgroundColor: "rgba(255, 255, 255, 0.03)",
                            maxWidth: "100%",
                          }}
                        >
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "15px", fontWeight: 500, color: "grey.200" }} noWrap>
                            {LEND_PROTOCOLS[m.protocol].name}
                          </Typography>
                        </Box>
                      </Box>
                    </Box>

                    {/* Asset row + Borrowable assets cluster on Borrow tab */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        <TokenLogo code={m.code} issuer={m.issuer} contract={m.contract} src={m.xoxno?.logoUrl} size="18px" />
                        <Typography sx={{ fontSize: "13px", lineHeight: "18px", fontWeight: 600, color: "common.black" }} noWrap>
                          {m.code}
                        </Typography>
                      </Box>
                      {mode === "borrow" && (
                        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", color: "grey.200" }}>Borrow</Typography>
                          <YouCanBorrowCell
                            m={m}
                            onEnter={openBorrowHover}
                            onLeave={scheduleHoverClose}
                            onToggle={toggleBorrowHover}
                          />
                        </Box>
                      )}
                    </Box>

                    {/* 4-column metric strip */}
                    {mode === "supply" && (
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
                              color: m.effSupplyApy != null && m.effSupplyApy > 0 ? UP : "common.black",
                              fontVariantNumeric: "tabular-nums",
                            }}
                            noWrap
                          >
                            {pct(m.effSupplyApy)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Supplied
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {compactUsd(m.suppliedUsd)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Util
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {pct(m.utilPct, 1)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Max LTV
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: m.ltvPct != null ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {m.ltvPct != null ? `${m.ltvPct.toFixed(0)}%` : "—"}
                          </Typography>
                        </Box>
                      </Box>
                    )}

                    {mode === "borrow" && (
                      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Max LTV
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: (m.maxPairLtvPct ?? m.ltvPct) != null ? "common.black" : "grey.200", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {fmtLtv(m.maxPairLtvPct ?? m.ltvPct)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Supplied
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {compactUsd(m.suppliedUsd)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }} noWrap>
                            Coll. APY
                          </Typography>
                          <Typography
                            sx={{
                              fontSize: "14px",
                              lineHeight: "18px",
                              fontWeight: 600,
                              color: m.effSupplyApy != null && m.effSupplyApy > 0 ? UP : "common.black",
                              fontVariantNumeric: "tabular-nums",
                            }}
                            noWrap
                          >
                            {pct(m.effSupplyApy)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }} noWrap>
                            Borrow APY
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {pct(m.bestBorrowApy)}
                          </Typography>
                        </Box>
                      </Box>
                    )}

                    {mode === "multiply" && (
                      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "8px" }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }} noWrap>
                            Max Mult
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: UP, fontVariantNumeric: "tabular-nums" }} noWrap>
                            {m.maxMult != null ? `${m.maxMult.toFixed(1)}x` : "—"}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }} noWrap>
                            Supply APY
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {pct(m.effSupplyApy)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Supplied
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {compactUsd(m.suppliedUsd)}
                          </Typography>
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: "11.5px", lineHeight: "14px", fontWeight: 500, color: "grey.200", mb: "4px" }}>
                            Max LTV
                          </Typography>
                          <Typography sx={{ fontSize: "14px", lineHeight: "18px", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }} noWrap>
                            {m.ltvPct != null ? `${m.ltvPct.toFixed(0)}%` : "—"}
                          </Typography>
                        </Box>
                      </Box>
                    )}
                  </Box>
                );
              })
            )}
          </Box>

          {/* Desktop Table */}
          <Box sx={{ display: { xs: "none", md: "block" }, width: "100%", overflowX: "auto" }}>
            <Box role="table" sx={{ minWidth: mode === "borrow" ? "860px" : "700px", width: "100%" }}>
          {/* Header Row — no top/bottom borders (matching VaultsDirectory) */}
          <Box
            role="rowgroup"
            sx={{
              display: "grid",
              gridTemplateColumns: activeGrid,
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
              <PortalsHeadCell label={mode === "borrow" ? "Collateral" : "Asset"} sortDir="none" />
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
                    label="You can borrow"
                    tip="Hover the tokens to inspect every asset borrowable against this collateral, with its Borrow APY, Max LTV, and available liquidity."
                    sortDir="none"
                  />
                  <PortalsHeadCell
                    label="Max LTV"
                    sublabel="Liq. threshold"
                    tip="Maximum borrow-to-collateral ratio (top) and liquidation threshold (bottom). On XOXNO liquidation sits above Max LTV; on Blend and Precept liquidation triggers at health factor < 1.0."
                    align="right"
                    sortable
                    sortDir={sortDirOf("ltv")}
                    justClicked={justClickedCol === "ltv"}
                    onClick={() => cycleSort("ltv")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Market size"
                    sublabel="Borrowed"
                    tip="Total value supplied in this collateral market (top) and amount borrowed from it (bottom). Hover 'You can borrow' for per-asset available liquidity."
                    align="right"
                    sortable
                    sortDir={sortDirOf("tvl")}
                    justClicked={justClickedCol === "tvl"}
                    onClick={() => cycleSort("tvl")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Collateral APY"
                    tip="Annual yield earned by this collateral while supplied, including BLND supply emissions where active."
                    align="right"
                    sortable
                    sortDir={sortDirOf("collateralApy")}
                    justClicked={justClickedCol === "collateralApy"}
                    onClick={() => cycleSort("collateralApy")}
                    onMouseLeave={() => setJustClickedCol(null)}
                  />
                  <PortalsHeadCell
                    label="Borrow APY"
                    tip="Lowest effective annual borrow rate across assets borrowable against this collateral."
                    align="right"
                    sortable
                    sortDir={sortDirOf("primary")}
                    justClicked={justClickedCol === "primary"}
                    onClick={() => cycleSort("primary")}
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
              <LendTableRows
                rows={sorted}
                mode={mode}
                activeGrid={activeGrid}
                positionByMarket={positionByMarket}
                onOpenMarket={onOpenMarket}
                onBorrowEnter={openBorrowHover}
                onBorrowLeave={scheduleHoverClose}
                onBorrowToggle={toggleBorrowHover}
              />
            )}
          </Box>
        </Box>
        </>
      )}

      {/* Smoothly animated hover card beside the "You can borrow" tokens */}
      <Popper
        open={!showPositions && mode === "borrow" && !!borrowHover}
        anchorEl={borrowHover?.el ?? lastHoverRef.current?.el ?? null}
        placement="right-start"
        transition
        modifiers={[
          { name: "offset", options: { offset: [-8, 12] } },
          { name: "flip", options: { fallbackPlacements: ["left-start", "bottom-start", "top-start"] } },
          { name: "preventOverflow", options: { padding: 12 } },
        ]}
        sx={{ zIndex: 1300 }}
      >
        {({ TransitionProps }) => {
          const shownMarket = borrowHover?.market ?? lastHoverRef.current?.market ?? null;
          if (!shownMarket) return null;
          const isEntering = Boolean(TransitionProps?.in);
          return (
            <Fade {...TransitionProps} timeout={{ enter: 220, exit: 150 }}>
              <Box
                ref={popperRef}
                onMouseEnter={cancelHoverClose}
                onMouseLeave={scheduleHoverClose}
                sx={{
                  transform: isEntering ? "translate3d(0, 0, 0) scale(1)" : "translate3d(-6px, 0, 0) scale(0.985)",
                  transition: "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)",
                  willChange: "transform, opacity",
                }}
              >
                <BorrowAgainstCard
                  market={shownMarket}
                  onSelect={(borrowMarket) => {
                    setBorrowHover(null);
                    onOpenMarket(borrowMarket, "borrow", { collateral: shownMarket, debt: borrowMarket });
                  }}
                />
              </Box>
            </Fade>
          );
        }}
      </Popper>

      {!showPositions && (
        <EarnMobileBottomBar value={search} onChange={setSearch} placeholder="Search markets" />
      )}
    </Box>
  );
});

export default LendDirectory;
