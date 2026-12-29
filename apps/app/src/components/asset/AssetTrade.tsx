"use client";

// Buy / Sell card on the token page: Market (meta-aggregator), Limit (Take Profit, Stop Loss,
// Trailing Stop, Buy Dip, Buy Pump, OCO, Bracket), and DCA — all wired to live draggable chart lines.

import { useEffect, useMemo, useRef, useState } from "react";
import { Asset, Networks } from "@stellar/stellar-sdk";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Slider from "@mui/material/Slider";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, type Theme } from "@mui/material/styles";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import { useFlow } from "@/components/automations/parts";
import {
  dcaPlan,
  limitBuyOcoPlan,
  limitOcoPlan,
  limitPlan,
  trailingStopPlan,
  type LimitSingleStrategy,
  type LimitStrategy,
} from "@/components/automations/plans";
import { MODAL } from "@/components/common/GlassDialog";
import Tabs, { GHOST_VARIANT } from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import { DetailRows, sanitizeAmount, type DetailRow } from "@/components/earn/ActionCard";
import SwapOrderModeTabs, { type SwapOrderMode } from "@/components/swap/SwapOrderModeTabs";
import TokenSelectDialog from "@/components/swap/TokenSelectDialog";
import { fromBase, useSwapQuote, useTrustline } from "@/components/swap/useSwapQuote";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import type { TvOrderLine } from "@/components/trade/perps/PerpsChart";
import TxDialog from "@/components/tx/TxDialog";
import { useTxRunner } from "@/components/tx/useTxRunner";
import { apiJson } from "@/lib/api";
import { createSmartAccount, enableAutomation, toBase as toAutoBase, useAutomation, useOraclePrice, useTokens } from "@/lib/automation";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, cleanAmount, hasTrustline } from "@/lib/payment";
import { postJson, toBase } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { useWallet } from "@/wallet/WalletContext";

export type TradeSide = "buy" | "sell";
type Side = TradeSide;
type ExpiryPreset = "custom" | "1h" | "1d" | "1w" | "30d";
type DcaUnit = "minute" | "hour" | "day" | "week";

const SLIPPAGES = ["0.5", "1", "2"];
const USD_STABLES = new Set(["USDC", "PYUSD", "USDT0", "USDGLO"]);
const BUY_STRATEGIES = new Set<LimitStrategy>(["buy_dip", "buy_pump", "limit_buy_oco"]);

const EXPIRY_PRESETS: { id: ExpiryPreset; label: string; seconds?: number }[] = [
  { id: "1h", label: "1H", seconds: 3600 },
  { id: "1d", label: "1D", seconds: 86_400 },
  { id: "1w", label: "1W", seconds: 7 * 86_400 },
  { id: "30d", label: "30D", seconds: 30 * 86_400 },
  { id: "custom", label: "Custom" },
];

const DCA_UNITS: { id: DcaUnit; label: string; seconds: number }[] = [
  { id: "minute", label: "minute", seconds: 60 },
  { id: "hour", label: "hour", seconds: 3600 },
  { id: "day", label: "day", seconds: 86_400 },
  { id: "week", label: "week", seconds: 7 * 86_400 },
];

const SINGLE_PRESETS: Record<LimitSingleStrategy, { label: string; delta: number }[]> = {
  take_profit: [
    { label: "Market", delta: 0 },
    { label: "+1%", delta: 1 },
    { label: "+5%", delta: 5 },
    { label: "+10%", delta: 10 },
  ],
  stop_loss: [
    { label: "Market", delta: 0 },
    { label: "-1%", delta: -1 },
    { label: "-5%", delta: -5 },
    { label: "-10%", delta: -10 },
  ],
  buy_dip: [
    { label: "Market", delta: 0 },
    { label: "-1%", delta: -1 },
    { label: "-5%", delta: -5 },
    { label: "-10%", delta: -10 },
  ],
  buy_pump: [
    { label: "Market", delta: 0 },
    { label: "+1%", delta: 1 },
    { label: "+5%", delta: 5 },
    { label: "+10%", delta: 10 },
  ],
};

/** Stellar amounts carry at most 7 decimals. */
const to7 = (v: number) => {
  const s = v.toFixed(7).replace(/\.?0+$/, "");
  return s === "" ? "0" : s;
};

const fmtPxInput = (v: number): string => {
  if (!(v > 0) || !Number.isFinite(v)) return "";
  if (v >= 100) return v.toFixed(2);
  return String(Number(v.toPrecision(5)));
};

const fmtDeltaPct = (target: number, ref: number | null) => {
  if (!(target > 0) || !(ref && ref > 0)) return null;
  const p = ((target - ref) / ref) * 100;
  return `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`;
};

function fmtDuration(totalSec: number): string {
  if (totalSec <= 0) return "0 minutes";
  const units: [number, string][] = [
    [7 * 86_400, "week"],
    [86_400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  for (const [sec, label] of units) {
    if (totalSec >= sec && totalSec % sec === 0) {
      const n = totalSec / sec;
      return `${n} ${label}${n === 1 ? "" : "s"}`;
    }
  }
  const mins = Math.max(1, Math.round(totalSec / 60));
  return `${mins} minute${mins === 1 ? "" : "s"}`;
}

const InputPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "18px",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `1px solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

const SpaceRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});

const TokenPill = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.45rem",
  flexShrink: 0,
  height: "2.4375rem",
  padding: "0.21875rem 0.625rem 0.21875rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
  transition: "background-color 140ms ease",
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
  "&.Mui-disabled": { color: "inherit", opacity: 1 },
}));

function WalletGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const tradeBoxSx = (t: Theme) => {
  const dark = t.palette.mode === "dark";
  return {
    borderRadius: "18px",
    backgroundColor: dark ? t.palette.surfaceBg.softInset : t.palette.grey[400],
    border: `1px solid ${dark ? t.palette.surfaceBg.softInsetStrong : t.palette.border.main600}`,
    p: "0.875rem 1rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.5rem",
    transition: "border-color 150ms",
    "&:focus-within": { borderColor: t.palette.primary.main },
  };
};

function usePrices(codes: string[]) {
  const key = codes.length ? `px:${[...codes].sort().join(",")}` : null;
  const { value } = useShared<{ prices?: Record<string, number | null> } | null>(
    key,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(codes.join(","))}`),
    60_000,
  );
  return value?.prices ?? {};
}

const PillBtn = ({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <ButtonBase
    onClick={onClick}
    sx={{
      px: "0.5rem",
      py: "0.2rem",
      borderRadius: "999rem",
      fontSize: "0.75rem",
      fontWeight: 600,
      lineHeight: 1.25,
      backgroundColor: active ? "overlay.white20" : "overlay.white05",
      color: active ? "common.black" : "grey.200",
      transition: "background-color 140ms ease, color 140ms ease",
      "&:hover": { backgroundColor: active ? "overlay.white20" : "overlay.white12", color: "common.black" },
    }}
  >
    {children}
  </ButtonBase>
);

/** Vault/Pool-matched token pill: clickable when selectable, locked pill when fixed to the page's asset. */
function TokenChip({
  token,
  onClick,
}: {
  token: { code: string; issuer: string | null; contract: string; icon?: string | null } | null;
  onClick?: () => void;
}) {
  return (
    <TokenPill disabled={!onClick} onClick={onClick} aria-label={onClick ? `Select token (${token?.code ?? "token"})` : undefined} sx={!onClick ? { pr: "0.75rem" } : undefined}>
      {token && <TokenLogo code={token.code} issuer={token.issuer} contract={token.contract} src={token.icon} size="2rem" />}
      <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
        {token?.code ?? "Select"}
      </Typography>
      {onClick && <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.0625rem", color: "grey.200" }} />}
    </TokenPill>
  );
}

function PriceFieldBox({
  label,
  accent,
  value,
  onChange,
  quoteCode,
  isUsdQuote,
  deltaText,
  presets,
  activePreset,
  onPreset,
}: {
  label: string;
  accent?: string;
  value: string;
  onChange: (v: string) => void;
  quoteCode: string;
  isUsdQuote: boolean;
  deltaText: string | null;
  presets: { label: string; delta: number }[];
  activePreset: number | null;
  onPreset: (delta: number) => void;
}) {
  return (
    <Box sx={tradeBoxSx}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
          {accent && <Box sx={{ width: "0.4375rem", height: "0.4375rem", borderRadius: "50%", backgroundColor: accent }} />}
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>{label}</Typography>
        </Box>
        {deltaText && (
          <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: accent ?? "grey.200", fontVariantNumeric: "tabular-nums" }}>
            {deltaText}
          </Typography>
        )}
      </Box>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.25rem" }}>
        {isUsdQuote && (
          <Typography sx={{ fontSize: "1.25rem", fontWeight: 600, color: "grey.200", lineHeight: 1 }}>$</Typography>
        )}
        <InputBase
          value={value}
          placeholder="0.00"
          onChange={(e) => {
            const v = sanitizeAmount(e.target.value);
            if (v != null) onChange(v);
          }}
          inputProps={{ inputMode: "decimal", "aria-label": label }}
          sx={{ flex: 1, minWidth: 0, fontSize: "1.25rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}
        />
        {!isUsdQuote && (
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200", flexShrink: 0 }}>{quoteCode}</Typography>
        )}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap", pt: "0.125rem" }}>
        {presets.map((p) => (
          <PillBtn key={p.label} active={activePreset === p.delta} onClick={() => onPreset(p.delta)}>
            {p.label}
          </PillBtn>
        ))}
      </Box>
    </Box>
  );
}

export default function AssetTrade({
  code,
  issuer,
  contract,
  icon = null,
  side: controlledSide,
  onSideChange,
  onOrderLinesChange,
}: {
  code: string;
  issuer: string | null;
  contract: string | null;
  icon?: string | null;
  side?: Side;
  onSideChange?: (next: Side) => void;
  onOrderLinesChange?: (lines: TvOrderLine[]) => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const address = activeWallet?.address ?? null;
  const watchOnly = activeWallet?.walletId === "watch";
  const signer = activeWallet ? { address: activeWallet.address, walletId: activeWallet.walletId } : null;
  const tokens = useSwapTokens(address);
  const tx = useTxRunner();
  const { cfg, accounts, reload } = useAutomation(address);
  const autoTokens = useTokens();
  const flow = useFlow(reload);

  const asset = useMemo(() => {
    const listed = tokens.find((t) =>
      contract ? t.contract === contract : t.code.toUpperCase() === code.toUpperCase() && (t.issuer ?? null) === issuer,
    );
    if (listed) return { ...listed, icon };
    if (!tokens.length || !issuer || !/^G[A-Z2-7]{55}$/.test(issuer)) return null;
    try {
      const sac = new Asset(code, issuer).contractId(Networks.PUBLIC);
      return { code, contract: sac, decimals: 7, name: null, issuer, balance: 0, usd: 0, price: null, icon };
    } catch {
      return null;
    }
  }, [tokens, code, issuer, contract, icon]);

  const [internalSide, setInternalSide] = useState<Side>(controlledSide ?? "buy");
  const side = controlledSide ?? internalSide;
  const setSide = (next: Side) => {
    setInternalSide(next);
    onSideChange?.(next);
  };
  const [orderMode, setOrderMode] = useState<SwapOrderMode>("market");
  const [limitStrategy, setLimitStrategy] = useState<LimitStrategy>((controlledSide ?? "buy") === "sell" ? "take_profit" : "buy_dip");
  const [otherC, setOtherC] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState("0.5");
  const [editSlip, setEditSlip] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [picker, setPicker] = useState(false);
  const [inverted, setInverted] = useState(false);
  const [addingTrust, setAddingTrust] = useState(false);

  // Limit order state
  const [triggerPrice, setTriggerPrice] = useState("");
  const [tpPrice, setTpPrice] = useState("");
  const [slPrice, setSlPrice] = useState("");
  const [activePreset, setActivePreset] = useState<number | null>(-5);
  const [tpPreset, setTpPreset] = useState<number | null>(10);
  const [slPreset, setSlPreset] = useState<number | null>(-10);
  const [stopLossMode, setStopLossMode] = useState<"fixed" | "trailing">("fixed");
  const [trailPct, setTrailPct] = useState("5");
  const [trailPreset, setTrailPreset] = useState<number | null>(5);
  const [useActivation, setUseActivation] = useState(false);
  const [activationPrice, setActivationPrice] = useState("");
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("30d");
  const [customHours, setCustomHours] = useState("0");
  const [customMinutes, setCustomMinutes] = useState("0");

  // DCA state
  const [dcaEvery, setDcaEvery] = useState("1");
  const [dcaUnit, setDcaUnit] = useState<DcaUnit>("day");
  const [dcaUnitAnchor, setDcaUnitAnchor] = useState<HTMLElement | null>(null);
  const [orderCount, setOrderCount] = useState("2");
  const [showPriceRange, setShowPriceRange] = useState(false);
  const [dcaMinPrice, setDcaMinPrice] = useState("");
  const [dcaMaxPrice, setDcaMaxPrice] = useState("");

  const seededKeyRef = useRef<string | null>(null);
  const lastBuyStratRef = useRef<LimitStrategy>("buy_dip");
  const lastSellStratRef = useRef<LimitStrategy>("take_profit");

  // Default counter-token: USDC, or XLM on USDC's own page. Also reset when switching to a new token.
  const prevAssetContractRef = useRef<string | null>(null);
  useEffect(() => {
    if (!tokens.length || !asset) return;
    const changed = prevAssetContractRef.current !== null && prevAssetContractRef.current !== asset.contract;
    prevAssetContractRef.current = asset.contract;
    if (changed) {
      setAmount("");
      setActivationPrice("");
      setDcaMinPrice("");
      setDcaMaxPrice("");
      seededKeyRef.current = null;
    }
    if (!otherC || otherC === asset.contract || changed) {
      const usdc = tokens.find((t) => t.code === "USDC" && t.issuer?.startsWith("GA5ZSE"));
      const xlm = tokens.find((t) => t.code === "XLM" && !t.issuer);
      setOtherC((usdc && usdc.contract !== asset.contract ? usdc : xlm)?.contract ?? null);
    }
  }, [tokens, asset, otherC]);

  // Synchronize Buy/Sell toggle with Limit strategy selection.
  const handleSideChange = (nextSide: Side) => {
    if (nextSide === side) return;
    setSide(nextSide);
    setAmount("");
    if (orderMode === "limit") {
      if (nextSide === "buy" && !BUY_STRATEGIES.has(limitStrategy)) {
        setLimitStrategy(lastBuyStratRef.current);
      } else if (nextSide === "sell" && BUY_STRATEGIES.has(limitStrategy)) {
        setLimitStrategy(lastSellStratRef.current);
      }
      seededKeyRef.current = null;
    }
  };

  const handleOrderModeChange = (nextMode: SwapOrderMode) => {
    setOrderMode(nextMode);
    if (nextMode === "limit") {
      if (side === "buy" && !BUY_STRATEGIES.has(limitStrategy)) {
        setLimitStrategy(lastBuyStratRef.current);
      } else if (side === "sell" && BUY_STRATEGIES.has(limitStrategy)) {
        setLimitStrategy(lastSellStratRef.current);
      }
      seededKeyRef.current = null;
    }
  };

  const handleLimitStrategyChange = (strat: LimitStrategy) => {
    setLimitStrategy(strat);
    if (BUY_STRATEGIES.has(strat)) {
      lastBuyStratRef.current = strat;
      if (side !== "buy") {
        setSide("buy");
        setAmount("");
      }
    } else {
      lastSellStratRef.current = strat;
      if (side !== "sell") {
        setSide("sell");
        setAmount("");
      }
    }
    seededKeyRef.current = null;
  };

  const other = tokens.find((t) => t.contract === otherC) ?? null;
  const from = side === "buy" ? other : asset;
  const to = side === "buy" ? asset : other;
  const isBuy = side === "buy";

  const n = Number(amount) || 0;
  const base = from && cleanAmount(amount) ? toBase(cleanAmount(amount)!, from.decimals) : null;
  const slipNum = Number(slippage);
  const slipBad = !(slipNum > 0 && slipNum < 100);
  const prices = usePrices([from?.code, to?.code].filter(Boolean) as string[]);
  const pxIn = from ? (prices[from.code] ?? prices[from.code.toUpperCase()] ?? from.price) : null;
  const pxOut = to ? (prices[to.code] ?? prices[to.code.toUpperCase()] ?? to.price) : null;
  const assetUsd = asset ? (prices[asset.code] ?? prices[asset.code.toUpperCase()] ?? asset.price) : null;
  const otherUsd = other
    ? USD_STABLES.has(other.code.toUpperCase())
      ? 1
      : (prices[other.code] ?? prices[other.code.toUpperCase()] ?? other.price)
    : null;
  const isUsdQuote = Boolean(other && USD_STABLES.has(other.code.toUpperCase()));
  const quoteCode = other?.code ?? "USD";

  // Live price of 1 `asset` in `other` units (the pricing denomination used by Limit orders).
  const spotAssetInOther = assetUsd && otherUsd && otherUsd > 0 ? assetUsd / otherUsd : null;

  const account = accounts[0]?.address ?? "";
  const pool = cfg?.supportedPools[0] ?? cfg?.blendPools?.[0]?.address ?? "";
  const { price: oraclePx, loaded: oracleLoaded } = useOraclePrice(
    orderMode === "limit" && pool ? pool : null,
    asset?.contract ?? null,
    other?.contract ?? null,
  );
  const livePrice = oraclePx ?? spotAssetInOther;

  // Seed Limit target prices when mode, strategy, or pair changes.
  useEffect(() => {
    if (orderMode !== "limit") return;
    const k = `${orderMode}:${limitStrategy}:${asset?.contract ?? ""}:${other?.contract ?? ""}`;
    if (seededKeyRef.current === k) return;
    if (!(livePrice && livePrice > 0)) return;
    seededKeyRef.current = k;
    if (limitStrategy === "take_profit") {
      setTriggerPrice(fmtPxInput(livePrice * 1.05));
      setActivePreset(5);
    } else if (limitStrategy === "stop_loss") {
      setTriggerPrice(fmtPxInput(livePrice * 0.95));
      setActivePreset(-5);
    } else if (limitStrategy === "buy_dip") {
      setTriggerPrice(fmtPxInput(livePrice * 0.95));
      setActivePreset(-5);
    } else if (limitStrategy === "buy_pump") {
      setTriggerPrice(fmtPxInput(livePrice * 1.05));
      setActivePreset(5);
    } else if (limitStrategy === "oco") {
      setTpPrice(fmtPxInput(livePrice * 1.1));
      setSlPrice(fmtPxInput(livePrice * 0.9));
      setTpPreset(10);
      setSlPreset(-10);
    } else if (limitStrategy === "limit_buy_oco") {
      const entry = livePrice * 0.95;
      setTriggerPrice(fmtPxInput(entry));
      setTpPrice(fmtPxInput(entry * 1.15));
      setSlPrice(fmtPxInput(entry * 0.92));
      setActivePreset(-5);
      setTpPreset(15);
      setSlPreset(-8);
    }
  }, [orderMode, limitStrategy, asset?.contract, other?.contract, livePrice]);

  const market = useSwapQuote(from, to, orderMode === "market" || orderMode === "dca" ? base : null, slipNum);
  const quote = market.quote;
  const outMarket = quote && to ? fromBase(quote.amountOut, to.decimals) : 0;
  const impact = quote?.priceImpactPct != null ? Number(quote.priceImpactPct) : null;

  const isOco = orderMode === "limit" && limitStrategy === "oco";
  const isBracket = orderMode === "limit" && limitStrategy === "limit_buy_oco";
  const isTrailingStop = orderMode === "limit" && limitStrategy === "stop_loss" && stopLossMode === "trailing";
  const triggerNum = Number(triggerPrice || 0);
  const tpNum = Number(tpPrice || 0);
  const slNum = Number(slPrice || 0);
  const trailPctNum = Number(trailPct || 0);
  const trailingBps = Math.round(trailPctNum * 100);
  const activationNum = Number(activationPrice || 0);
  const trailingAnchorPx = useActivation && activationNum > 0 ? activationNum : livePrice;
  const trailingInitialTrigger =
    trailingAnchorPx && trailingAnchorPx > 0 && trailPctNum > 0 && trailPctNum < 100
      ? trailingAnchorPx * (1 - trailPctNum / 100)
      : null;

  const dcaEveryNum = Math.max(0, Math.floor(Number(dcaEvery || 0)));
  const dcaUnitSec = DCA_UNITS.find((u) => u.id === dcaUnit)?.seconds ?? 86_400;
  const dcaIntervalSec = dcaEveryNum * dcaUnitSec;
  const ordersNum = Math.max(0, Math.floor(Number(orderCount || 0)));
  const perOrderIn = n > 0 && ordersNum > 0 ? n / ordersNum : 0;
  const dcaTotalSec = dcaIntervalSec * Math.max(0, ordersNum - 1);
  const dcaMinNum = Number(dcaMinPrice || 0);
  const dcaMaxNum = Number(dcaMaxPrice || 0);
  const dcaRangeBad = showPriceRange && dcaMinNum > 0 && dcaMaxNum > 0 && dcaMinNum >= dcaMaxNum;

  const expirySeconds = useMemo(() => {
    if (expiryPreset !== "custom") {
      return EXPIRY_PRESETS.find((e) => e.id === expiryPreset)?.seconds ?? 30 * 86_400;
    }
    const hrs = Math.max(0, Math.floor(Number(customHours || 0)));
    const mins = Math.max(0, Math.floor(Number(customMinutes || 0)));
    return hrs * 3600 + mins * 60;
  }, [expiryPreset, customHours, customMinutes]);

  const out = useMemo(() => {
    if (orderMode === "market") return outMarket;
    if (orderMode === "dca") {
      if (outMarket > 0) return outMarket;
      if (n > 0 && pxIn && pxOut && pxOut > 0) return (n * pxIn) / pxOut;
      return 0;
    }
    if (n <= 0) return 0;
    if (isTrailingStop) return trailingInitialTrigger && trailingInitialTrigger > 0 ? n * trailingInitialTrigger : 0;
    if (isOco) return tpNum > 0 ? n * tpNum : 0;
    if (triggerNum > 0) return isBuy ? n / triggerNum : n * triggerNum;
    return 0;
  }, [orderMode, outMarket, n, pxIn, pxOut, isTrailingStop, trailingInitialTrigger, isOco, tpNum, triggerNum, isBuy]);

  // Emit live draggable order lines onto the Token page's PriceChart (USD-denominated).
  useEffect(() => {
    if (!onOrderLinesChange) return;
    const lines: TvOrderLine[] = [];
    const quoteToUsd = otherUsd && otherUsd > 0 ? otherUsd : isUsdQuote ? 1 : null;
    const toChartUsd = (p: number) => (quoteToUsd && p > 0 ? p * quoteToUsd : 0);
    const fromChartUsd = (u: number) => (quoteToUsd && u > 0 ? u / quoteToUsd : 0);
    const qty = n > 0 && from ? `${formatAmount(n, n < 1 ? 4 : 2)} ${from.code}` : undefined;

    if (asset && other && asset.contract !== other.contract) {
      if (orderMode === "market") {
        if (n > 0 && assetUsd && assetUsd > 0) {
          lines.push({
            id: "token-market-exec",
            price: assetUsd,
            text: isBuy ? `Market Buy ${asset.code}` : `Market Sell ${asset.code}`,
            quantity: qty,
            color: isBuy ? "#22C55E" : "#EF4444",
            lineStyle: 0,
          });
        }
      } else if (orderMode === "limit") {
        if (isTrailingStop) {
          if (trailingInitialTrigger && trailingInitialTrigger > 0) {
            const u = toChartUsd(trailingInitialTrigger);
            if (u > 0) {
              lines.push({
                id: "token-limit-trailing-sl",
                price: u,
                text: `Trailing SL (-${trailPct || "0"}%)`,
                quantity: qty,
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0 && trailingAnchorPx && trailingAnchorPx > 0 && v < trailingAnchorPx) {
                    const nextPct = Math.min(90, Math.max(0.5, ((trailingAnchorPx - v) / trailingAnchorPx) * 100));
                    setTrailPct(String(Number(nextPct.toFixed(2))));
                    setTrailPreset(null);
                  }
                },
              });
            }
          }
          if (useActivation && activationNum > 0) {
            const u = toChartUsd(activationNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-trailing-act",
                price: u,
                text: "Trail Activation",
                color: "#6C8CFF",
                lineStyle: 1,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) setActivationPrice(fmtPxInput(v));
                },
              });
            }
          }
        } else if (isOco) {
          if (tpNum > 0) {
            const u = toChartUsd(tpNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-oco-tp",
                price: u,
                text: "Take Profit",
                quantity: qty,
                color: "#22C55E",
                lineStyle: 0,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) {
                    setTpPrice(fmtPxInput(v));
                    setTpPreset(null);
                  }
                },
              });
            }
          }
          if (slNum > 0) {
            const u = toChartUsd(slNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-oco-sl",
                price: u,
                text: "Stop Loss",
                quantity: qty,
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) {
                    setSlPrice(fmtPxInput(v));
                    setSlPreset(null);
                  }
                },
              });
            }
          }
        } else if (isBracket) {
          if (triggerNum > 0) {
            const u = toChartUsd(triggerNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-bracket-entry",
                price: u,
                text: "Entry Limit",
                quantity: qty,
                color: "#6C8CFF",
                lineStyle: 0,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) {
                    setTriggerPrice(fmtPxInput(v));
                    setActivePreset(null);
                  }
                },
              });
            }
          }
          if (tpNum > 0) {
            const u = toChartUsd(tpNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-bracket-tp",
                price: u,
                text: "Take Profit",
                color: "#22C55E",
                lineStyle: 0,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) {
                    setTpPrice(fmtPxInput(v));
                    setTpPreset(null);
                  }
                },
              });
            }
          }
          if (slNum > 0) {
            const u = toChartUsd(slNum);
            if (u > 0) {
              lines.push({
                id: "token-limit-bracket-sl",
                price: u,
                text: "Stop Loss",
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextUsd) => {
                  const v = fromChartUsd(nextUsd);
                  if (v > 0) {
                    setSlPrice(fmtPxInput(v));
                    setSlPreset(null);
                  }
                },
              });
            }
          }
        } else if (triggerNum > 0) {
          const u = toChartUsd(triggerNum);
          if (u > 0) {
            const isStop = limitStrategy === "stop_loss";
            const label =
              limitStrategy === "take_profit"
                ? "Take Profit"
                : limitStrategy === "stop_loss"
                  ? "Stop Loss"
                  : limitStrategy === "buy_dip"
                    ? "Buy the Dip"
                    : "Buy Breakout";
            lines.push({
              id: `token-limit-${limitStrategy}`,
              price: u,
              text: label,
              quantity: qty,
              color: isStop ? "#EF4444" : limitStrategy === "take_profit" ? "#22C55E" : "#6C8CFF",
              lineStyle: isStop ? 2 : 0,
              onMove: (nextUsd) => {
                const v = fromChartUsd(nextUsd);
                if (v > 0) {
                  setTriggerPrice(fmtPxInput(v));
                  setActivePreset(null);
                }
              },
            });
          }
        }
      } else {
        // DCA mode
        if (n > 0 && assetUsd && assetUsd > 0) {
          lines.push({
            id: "token-dca-spot",
            price: assetUsd,
            text: `DCA ${isBuy ? "Buy" : "Sell"} (${ordersNum || 1} orders)`,
            quantity: qty,
            color: "#6C8CFF",
            lineStyle: 1,
          });
        }
        if (showPriceRange) {
          // Min/Max USD price is directly this token's USD price on PriceChart (both Buy and Sell).
          if (dcaMinNum > 0) {
            lines.push({
              id: "token-dca-min",
              price: dcaMinNum,
              text: `DCA Min ($${dcaMinPrice})`,
              color: "#22C55E",
              lineStyle: 2,
              onMove: (nextUsd) => {
                if (nextUsd > 0) setDcaMinPrice(fmtPxInput(nextUsd));
              },
            });
          }
          if (dcaMaxNum > 0) {
            lines.push({
              id: "token-dca-max",
              price: dcaMaxNum,
              text: `DCA Max ($${dcaMaxPrice})`,
              color: "#F59E0B",
              lineStyle: 2,
              onMove: (nextUsd) => {
                if (nextUsd > 0) setDcaMaxPrice(fmtPxInput(nextUsd));
              },
            });
          }
        }
      }
    }

    onOrderLinesChange(lines);
  }, [
    onOrderLinesChange,
    asset,
    other,
    from,
    orderMode,
    isBuy,
    limitStrategy,
    isTrailingStop,
    isOco,
    isBracket,
    n,
    assetUsd,
    otherUsd,
    isUsdQuote,
    triggerNum,
    tpNum,
    slNum,
    trailingInitialTrigger,
    trailingAnchorPx,
    trailPct,
    useActivation,
    activationNum,
    ordersNum,
    showPriceRange,
    dcaMinNum,
    dcaMaxNum,
    dcaMinPrice,
    dcaMaxPrice,
  ]);

  const { trust, setTrust, checkingTrust } = useTrustline(address, orderMode === "market" ? to : null);
  const needsTrust = orderMode === "market" && !!to?.issuer && trust === false;
  const insufficient = !!from && n > from.balance + 1e-9;
  const pct = from && from.balance > 0 ? Math.min(100, (n / from.balance) * 100) : 0;
  const pickable = useMemo(() => tokens.filter((t) => t.contract !== asset?.contract), [tokens, asset]);

  if (!asset) {
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
          borderRadius: "24px",
          border: (t) => `1px solid ${t.palette.border.main1000}`,
          backgroundColor: "surfaceBg.section",
          padding: "16px",
        }}
      >
        <Typography sx={{ fontSize: "1.125rem", fontWeight: 500, color: "common.black" }}>Buy / Sell {code}</Typography>
        <Typography variant="subtitle3" color="grey.200">
          {tokens.length ? `${code} can't be traded on Seidar yet.` : "Loading tokens…"}
        </Typography>
      </Box>
    );
  }

  const applyOffset = (pctDelta: number, target: "trigger" | "tp" | "sl", ref?: number | null) => {
    const baseRate = ref ?? livePrice;
    if (!baseRate || baseRate <= 0) return;
    const formatted = fmtPxInput(baseRate * (1 + pctDelta / 100));
    if (target === "tp") {
      setTpPrice(formatted);
      setTpPreset(pctDelta);
    } else if (target === "sl") {
      setSlPrice(formatted);
      setSlPreset(pctDelta);
    } else {
      setTriggerPrice(formatted);
      setActivePreset(pctDelta);
    }
  };

  const oracleMissing =
    orderMode === "limit" && !!pool && oracleLoaded && oraclePx == null && !!other && asset.contract !== other.contract;

  const blocker = (() => {
    if (!from || !to) return "Select a token";
    if (!(n > 0)) return "Enter an amount";
    if (insufficient) return `Insufficient ${from.code}`;
    if (orderMode === "market") {
      if (checkingTrust && to.issuer) return "Checking trustline…";
      if (addingTrust) return "Adding trustline…";
      if (needsTrust) return null;
      if (slipBad) return "Set slippage";
      if (market.quoting && !quote) return "Finding best route…";
      if (market.quotePaused) return "Quote paused";
      if (!quote) return "No route";
      return null;
    }
    if (orderMode === "limit") {
      if (isTrailingStop) {
        if (!(trailPctNum >= 0.5 && trailPctNum <= 90)) return "Trail must be 0.5% – 90%";
        if (useActivation && !(activationNum > 0)) return "Enter activation price";
        if (useActivation && livePrice != null && livePrice > 0 && activationNum <= livePrice) return "Activation must be above market";
      } else if (!isOco && !(triggerNum > 0)) return isBracket ? "Enter entry price" : "Enter limit price";
      else if ((isOco || isBracket) && (!(tpNum > 0) || !(slNum > 0))) return "Enter TP & SL prices";
      else if (isOco && !(tpNum > slNum)) return "TP must be above SL";
      else if (isBracket && !(slNum < triggerNum && triggerNum < tpNum)) return "Require SL < Entry < TP";
      else if (livePrice != null && livePrice > 0 && limitStrategy === "take_profit" && triggerNum <= livePrice) return "TP must be above market";
      else if (livePrice != null && livePrice > 0 && limitStrategy === "stop_loss" && triggerNum >= livePrice) return "SL must be below market";
      else if (livePrice != null && livePrice > 0 && limitStrategy === "buy_dip" && triggerNum >= livePrice) return "Price must be below market";
      else if (livePrice != null && livePrice > 0 && limitStrategy === "buy_pump" && triggerNum <= livePrice) return "Price must be above market";
      else if (livePrice != null && livePrice > 0 && isOco && tpNum <= livePrice) return "TP must be above market";
      else if (livePrice != null && livePrice > 0 && isOco && slNum >= livePrice) return "SL must be below market";
      else if (livePrice != null && livePrice > 0 && isBracket && triggerNum >= livePrice) return "Entry must be below market";
      if (expirySeconds < 300 || expirySeconds > 180 * 86_400) return "Set expiry (5m – 180d)";
      if (oracleMissing) return "Oracle does not price pair";
      if (!cfg?.enabled) return "Automations coming soon";
      return null;
    }
    if (!(dcaIntervalSec >= 60)) return "Set frequency";
    if (!(ordersNum >= 2)) return "Min 2 orders";
    if (dcaRangeBad) return "Min price must be below max";
    if (!cfg?.enabled) return "Automations coming soon";
    return null;
  })();

  const needsSmartAccount = orderMode !== "market" && !!cfg?.enabled && !account;

  const readyCta =
    orderMode === "market"
      ? `${isBuy ? "Buy" : "Sell"} ${code}`
      : needsSmartAccount
        ? "Create smart account"
        : orderMode === "dca"
          ? `Start DCA ${isBuy ? "Buy" : "Sell"} ${code}`
          : isTrailingStop
            ? `Place Trailing Stop`
            : limitStrategy === "take_profit"
              ? `Place Take Profit`
              : limitStrategy === "stop_loss"
                ? `Place Stop Loss`
                : limitStrategy === "buy_dip"
                  ? `Place Buy the Dip`
                  : limitStrategy === "buy_pump"
                    ? `Place Buy Breakout`
                    : limitStrategy === "oco"
                      ? `Place OCO Order`
                      : `Place Bracket Order`;

  const cta = !isConnected
    ? "Connect wallet"
    : needsTrust
      ? watchOnly
        ? "Watch-only wallet"
        : `Add ${to?.code} trustline`
      : (blocker ?? readyCta);

  const addTrustline = async () => {
    if (!activeWallet || !to?.issuer) return;
    setAddingTrust(true);
    try {
      const ok = await tx.runSingle(
        `Add ${to.code} trustline`,
        `Allow this wallet to hold ${to.code}`,
        activeWallet,
        () => buildTrustline(activeWallet.address, to.code, to.issuer!),
        { kind: "trustline", protocol: "stellar" },
      );
      if (ok) setTrust(true);
    } finally {
      setAddingTrust(false);
    }
  };

  const submitAutomation = () => {
    if (!signer) return;
    if (cfg?.enabled && !account) {
      flow.run("Create smart account", (on) => createSmartAccount(signer, on));
      return;
    }
    if (!from || !to || !account || !pool || cfg?.ledger == null) return;
    const sellTok = autoTokens.find((t) => t.code === from.code) ?? {
      code: from.code,
      contract: from.contract,
      decimals: from.decimals,
    };
    const buyTok = autoTokens.find((t) => t.code === to.code) ?? {
      code: to.code,
      contract: to.contract,
      decimals: to.decimals,
    };
    const amountBase = toAutoBase(amount, sellTok.decimals);
    if (!amountBase) return;

    if (orderMode === "limit") {
      const validUntil = cfg.ledger + Math.max(60, Math.round(expirySeconds / 5));
      const expiresAt = Date.now() + expirySeconds * 1000;

      if (limitStrategy === "oco") {
        const plan = limitOcoPlan({ pool, sell: sellTok, buy: buyTok, amount: amountBase, tpPrice: tpNum, slPrice: slNum, validUntil, expiresAt });
        flow.run("Place OCO order", (on) => enableAutomation(signer, account, plan, autoTokens, on));
        return;
      }
      if (limitStrategy === "limit_buy_oco") {
        const plan = limitBuyOcoPlan({
          pool,
          quote: sellTok,
          base: buyTok,
          amount: amountBase,
          entryPrice: triggerNum,
          tpPrice: tpNum,
          slPrice: slNum,
          validUntil,
          expiresAt,
        });
        flow.run("Place Limit Buy → OCO bracket", (on) => enableAutomation(signer, account, plan, autoTokens, on));
        return;
      }
      if (isTrailingStop) {
        const plan = trailingStopPlan({
          pool,
          sell: sellTok,
          buy: buyTok,
          amount: amountBase,
          trailingBps,
          activationPrice: useActivation && activationNum > 0 ? activationNum : null,
          validUntil,
          expiresAt,
        });
        flow.run("Place Trailing Stop Loss", (on) => enableAutomation(signer, account, plan, autoTokens, on));
        return;
      }
      const dir: "below" | "above" = limitStrategy === "take_profit" || limitStrategy === "buy_pump" ? "above" : "below";
      const plan = limitPlan({
        pool,
        sell: sellTok,
        buy: buyTok,
        amount: amountBase,
        price: triggerNum,
        triggerDir: dir,
        priceBase: isBuy ? "buy" : "sell",
        strategy: limitStrategy,
        validUntil,
        expiresAt,
      });
      const titles: Record<LimitSingleStrategy, string> = {
        take_profit: "Place Take Profit order",
        stop_loss: "Place Stop Loss order",
        buy_dip: "Place Buy the Dip order",
        buy_pump: "Place Buy the Pump order",
      };
      flow.run(titles[limitStrategy], (on) => enableAutomation(signer, account, plan, autoTokens, on));
    } else {
      const safeOrders = Math.max(2, ordersNum);
      const fillAmt = String(Number((n / safeOrders).toFixed(sellTok.decimals)));
      const fillBase = toAutoBase(fillAmt, sellTok.decimals) ?? amountBase;
      const intervalSec = Math.max(60, Math.round(dcaIntervalSec));
      const plan = dcaPlan({
        pool,
        sell: sellTok,
        buy: buyTok,
        amount: amountBase,
        fill: fillBase,
        intervalSec,
        minPrice: showPriceRange && dcaMinNum > 0 ? dcaMinNum : null,
        maxPrice: showPriceRange && dcaMaxNum > 0 ? dcaMaxNum : null,
        priceBase: asset.contract,
        priceQuote: other?.contract,
      });
      flow.run("Start DCA schedule", (on) => enableAutomation(signer, account, plan, autoTokens, on));
    }
  };

  const submit = async () => {
    if (!activeWallet || !from || !to) return;
    if (orderMode !== "market") {
      submitAutomation();
      return;
    }
    if (needsTrust) return void addTrustline();
    if (to.issuer && trust === null) {
      const v = await hasTrustline(activeWallet.address, to.code, to.issuer);
      if (v !== null) setTrust(v);
      if (v === false) return;
    }
    if (!quote) return;
    const ok = await tx.runSingle(
      `${isBuy ? "Buy" : "Sell"} ${code}`,
      `Swap ${amount} ${from.code} for ~${formatAmount(outMarket, 4)} ${to.code}`,
      activeWallet,
      async () => {
        const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", { quote, from: activeWallet.address });
        if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build the swap.");
        return b.xdr;
      },
      { kind: "swap", protocol: quote.provider ?? "soroswap" },
    );
    if (ok) setAmount("");
  };

  const setPct = (p: number) => {
    if (!from || from.balance <= 0) return;
    const maxSpend = Math.max(0, from.balance - (from.code === "XLM" && !from.issuer ? 2 : 0));
    const v = p >= 100 ? maxSpend : (maxSpend * p) / 100;
    setAmount(p > 0 && v > 0 ? to7(Math.floor(v * 1e7) / 1e7) : "");
  };

  const rate = (() => {
    if (!from || !to || !(n > 0) || !(out > 0)) return null;
    const r = out / n;
    return inverted ? `1 ${to.code} = ${formatAmount(1 / r, 6)} ${from.code}` : `1 ${from.code} = ${formatAmount(r, 6)} ${to.code}`;
  })();

  const orderUsd = pxIn != null && n > 0 ? n * pxIn : n > 0 && typeof quote?.amountInUsd === "number" && quote.amountInUsd > 0 ? quote.amountInUsd : null;
  const receiveUsd = pxOut != null && out > 0 ? out * pxOut : out > 0 && typeof quote?.amountOutUsd === "number" && quote.amountOutUsd > 0 ? quote.amountOutUsd : null;

  const details: DetailRow[] =
    orderMode === "market"
      ? [
          { label: "Order value", value: orderUsd != null ? formatUsd(orderUsd) : "—" },
          { label: "Minimum received", value: quote && to ? `${formatAmount(fromBase(quote.otherAmountThreshold, to.decimals), 6)} ${to.code}` : "—" },
          { label: "Est. price impact", value: impact != null ? `${impact.toFixed(2)}%` : "—", color: impact != null && impact > 3 ? "error.main" : undefined },
        ]
      : orderMode === "limit"
        ? [
            { label: "Order value", value: orderUsd != null ? formatUsd(orderUsd) : "—" },
            {
              label: "Market price",
              value: livePrice != null ? (isUsdQuote ? `$${fmtPxInput(livePrice)}` : `${fmtPxInput(livePrice)} ${quoteCode}`) : "—",
            },
            { label: "Expires in", value: fmtDuration(expirySeconds) },
          ]
        : [
            { label: "Order value", value: orderUsd != null ? formatUsd(orderUsd) : "—" },
            {
              label: "Per order",
              value: perOrderIn > 0 && from ? `${formatAmount(perOrderIn, perOrderIn < 1 ? 4 : 2)} ${from.code}` : "—",
            },
            { label: "Total duration", value: fmtDuration(dcaTotalSec) },
          ];

  const ready = isConnected && (needsTrust ? !watchOnly && !addingTrust : !blocker);
  const singleStrat: LimitSingleStrategy =
    limitStrategy === "take_profit" || limitStrategy === "stop_loss" || limitStrategy === "buy_dip" || limitStrategy === "buy_pump"
      ? limitStrategy
      : isBuy
        ? "buy_dip"
        : "take_profit";

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
        borderRadius: "24px",
        border: (t) => `1px solid ${t.palette.border.main1000}`,
        backgroundColor: "surfaceBg.section",
        padding: "16px",
      }}
    >
      {/* Buy / Sell Ghost Tabs (matches Vault & Pool Deposit / Withdraw header) */}
      <Box sx={{ pr: { xs: "2.5rem", md: 0 } }}>
        <Tabs
          tabs={[
            { id: "buy", label: "Buy", padding: "8px 12px" },
            { id: "sell", label: "Sell", padding: "8px 12px" },
          ]}
          activeTab={side}
          setActiveTab={(id) => handleSideChange(id as Side)}
          isPathProvided={false}
          fullWidth={false}
          variant={GHOST_VARIANT}
        />
      </Box>

      {/* Market / Limit / DCA Order Mode Tabs */}
      <Box sx={{ mt: "-0.375rem" }}>
        <SwapOrderModeTabs
          orderMode={orderMode}
          onOrderModeChange={handleOrderModeChange}
          limitStrategy={limitStrategy}
          onLimitStrategyChange={handleLimitStrategyChange}
        />
      </Box>

      {/* Top Input Panel: You pay (matches Vault & Pool InputPanel) */}
      <InputPanel sx={insufficient ? { borderColor: "error.main" } : undefined}>
        <SpaceRow>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
            You pay
          </Typography>
          <ButtonBase
            disabled={!isConnected || !from || from.balance <= 0}
            onClick={() => setPct(100)}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.25rem",
              height: "1.375rem",
              borderRadius: "999rem",
              color: insufficient ? "error.main" : "grey.200",
              "&:hover:not(:disabled)": { color: "common.black" },
            }}
          >
            <WalletGlyph />
            <Box
              component="span"
              sx={{
                fontSize: "0.875rem",
                fontWeight: 400,
                lineHeight: 1,
                display: "inline-flex",
                alignItems: "center",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {isConnected && from
                ? formatAmount(from.balance, from.balance > 0 && from.balance < 1 ? 4 : 2)
                : "0"}
            </Box>
          </ButtonBase>
        </SpaceRow>

        <SpaceRow sx={{ alignItems: "center" }}>
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
            <InputBase
              value={amount}
              placeholder="0"
              onChange={(e) => {
                const v = sanitizeAmount(e.target.value);
                if (v != null) setAmount(v);
              }}
              inputProps={{ inputMode: "decimal", "aria-label": `Pay ${from?.code ?? ""}` }}
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: "1.75rem",
                fontWeight: 500,
                lineHeight: 1.15,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
                "& input": { padding: 0 },
                "& input::placeholder": { color: "grey.200", opacity: 0.7 },
              }}
            />
            <Typography
              noWrap
              sx={{
                fontSize: "0.8125rem",
                fontWeight: 400,
                color: insufficient ? "error.main" : "grey.200",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {orderUsd != null ? formatUsd(orderUsd) : "$0.00"}
            </Typography>
          </Box>
          <TokenChip token={from} onClick={isBuy ? () => setPicker(true) : undefined} />
        </SpaceRow>
      </InputPanel>

      {/* Share of Balance Slider */}
      {isConnected && from && from.balance > 0 && (
        <Box sx={{ display: "flex", alignItems: "center", gap: "1rem", px: "0.375rem", my: "-0.25rem" }}>
          <Slider
            value={Math.round(pct)}
            onChange={(_, v) => setPct(v as number)}
            step={1}
            marks={[0, 25, 50, 75, 100].map((value) => ({ value }))}
            aria-label="Share of balance"
            sx={{ flex: 1, color: "primary.main", "& .MuiSlider-mark": { width: "0.375rem", height: "0.375rem", borderRadius: "50%" } }}
          />
          <Typography sx={{ width: "3rem", textAlign: "right", fontSize: "0.875rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
            {Math.round(pct)}%
          </Typography>
        </Box>
      )}

      {/* Limit Controls */}
      {orderMode === "limit" && (
        <>
          {!isOco && !isBracket && (
            <>
              {limitStrategy === "stop_loss" && (
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", px: "0.25rem" }}>
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Stop Loss Type</Typography>
                  <Box
                    sx={{
                      display: "inline-flex",
                      p: "0.1875rem",
                      borderRadius: "999rem",
                      backgroundColor: "overlay.white05",
                      border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                    }}
                  >
                    {(["fixed", "trailing"] as const).map((m) => (
                      <ButtonBase
                        key={m}
                        onClick={() => setStopLossMode(m)}
                        sx={{
                          px: "0.625rem",
                          py: "0.2rem",
                          borderRadius: "999rem",
                          fontSize: "0.75rem",
                          fontWeight: stopLossMode === m ? 700 : 600,
                          color: stopLossMode === m ? "common.black" : "grey.200",
                          backgroundColor: stopLossMode === m ? "overlay.white20" : "transparent",
                        }}
                      >
                        {m === "fixed" ? "Fixed" : "Trailing"}
                      </ButtonBase>
                    ))}
                  </Box>
                </Box>
              )}

              {isTrailingStop ? (
                <Box sx={tradeBoxSx}>
                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
                      Trail distance ({code})
                    </Typography>
                    {trailingInitialTrigger != null && (
                      <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#EF4444", fontVariantNumeric: "tabular-nums" }}>
                        Est. {isUsdQuote ? `$${fmtPxInput(trailingInitialTrigger)}` : `${fmtPxInput(trailingInitialTrigger)} ${quoteCode}`}
                      </Typography>
                    )}
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.25rem" }}>
                    <InputBase
                      value={trailPct}
                      placeholder="5"
                      onChange={(e) => {
                        const v = e.target.value;
                        if (/^\d*\.?\d{0,2}$/.test(v)) {
                          setTrailPct(v);
                          const num = Number(v);
                          setTrailPreset([1, 3, 5, 10, 15].includes(num) && v !== "" ? num : null);
                        }
                      }}
                      inputProps={{ inputMode: "decimal", "aria-label": "Trail distance percentage" }}
                      sx={{ width: "4rem", fontSize: "1.25rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}
                    />
                    <Typography sx={{ fontSize: "1.125rem", fontWeight: 600, color: "grey.200" }}>%</Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
                    {[1, 3, 5, 10, 15].map((p) => (
                      <PillBtn
                        key={p}
                        active={trailPreset === p}
                        onClick={() => {
                          setTrailPct(String(p));
                          setTrailPreset(p);
                        }}
                      >
                        {p}%
                      </PillBtn>
                    ))}
                  </Box>
                  <Box sx={{ pt: "0.25rem", borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}` }}>
                    {!useActivation ? (
                      <ButtonBase
                        onClick={() => {
                          setUseActivation(true);
                          if (!activationPrice && livePrice && livePrice > 0) setActivationPrice(fmtPxInput(livePrice * 1.05));
                        }}
                        sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", fontSize: "0.75rem", fontWeight: 600, color: "primary.main" }}
                      >
                        <AddRoundedIcon sx={{ fontSize: "0.9375rem" }} />
                        Add activation price
                      </ButtonBase>
                    ) : (
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                        <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Activate at</Typography>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                          {isUsdQuote && <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>$</Typography>}
                          <InputBase
                            value={activationPrice}
                            placeholder="0.00"
                            onChange={(e) => {
                              const v = sanitizeAmount(e.target.value);
                              if (v != null) setActivationPrice(v);
                            }}
                            sx={{ width: "5.5rem", fontSize: "0.875rem", fontWeight: 600, color: "common.black", "& input": { textAlign: "right", p: 0 } }}
                          />
                          <IconButton
                            size="small"
                            aria-label="Remove activation price"
                            onClick={() => {
                              setUseActivation(false);
                              setActivationPrice("");
                            }}
                            sx={{ p: "0.125rem", color: "grey.200" }}
                          >
                            <CloseRoundedIcon sx={{ fontSize: "0.9375rem" }} />
                          </IconButton>
                        </Box>
                      </Box>
                    )}
                  </Box>
                </Box>
              ) : (
                <PriceFieldBox
                  label={
                    limitStrategy === "take_profit"
                      ? `Take Profit (${code})`
                      : limitStrategy === "stop_loss"
                        ? `Stop Loss (${code})`
                        : limitStrategy === "buy_dip"
                          ? `Buy Limit (${code})`
                          : `Breakout Price (${code})`
                  }
                  accent={limitStrategy === "stop_loss" ? "#EF4444" : limitStrategy === "take_profit" ? "#22C55E" : "#6C8CFF"}
                  value={triggerPrice}
                  onChange={(v) => {
                    setTriggerPrice(v);
                    setActivePreset(null);
                  }}
                  quoteCode={quoteCode}
                  isUsdQuote={isUsdQuote}
                  deltaText={fmtDeltaPct(triggerNum, livePrice)}
                  presets={SINGLE_PRESETS[singleStrat]}
                  activePreset={activePreset}
                  onPreset={(d) => applyOffset(d, "trigger")}
                />
              )}
            </>
          )}

          {isOco && (
            <>
              <PriceFieldBox
                label={`Take Profit (${code})`}
                accent="#22C55E"
                value={tpPrice}
                onChange={(v) => {
                  setTpPrice(v);
                  setTpPreset(null);
                }}
                quoteCode={quoteCode}
                isUsdQuote={isUsdQuote}
                deltaText={fmtDeltaPct(tpNum, livePrice)}
                presets={[
                  { label: "+5%", delta: 5 },
                  { label: "+10%", delta: 10 },
                  { label: "+20%", delta: 20 },
                ]}
                activePreset={tpPreset}
                onPreset={(d) => applyOffset(d, "tp")}
              />
              <PriceFieldBox
                label={`Stop Loss (${code})`}
                accent="#EF4444"
                value={slPrice}
                onChange={(v) => {
                  setSlPrice(v);
                  setSlPreset(null);
                }}
                quoteCode={quoteCode}
                isUsdQuote={isUsdQuote}
                deltaText={fmtDeltaPct(slNum, livePrice)}
                presets={[
                  { label: "-5%", delta: -5 },
                  { label: "-10%", delta: -10 },
                  { label: "-15%", delta: -15 },
                ]}
                activePreset={slPreset}
                onPreset={(d) => applyOffset(d, "sl")}
              />
            </>
          )}

          {isBracket && (
            <>
              <PriceFieldBox
                label={`Entry Limit (${code})`}
                accent="#6C8CFF"
                value={triggerPrice}
                onChange={(v) => {
                  setTriggerPrice(v);
                  setActivePreset(null);
                }}
                quoteCode={quoteCode}
                isUsdQuote={isUsdQuote}
                deltaText={fmtDeltaPct(triggerNum, livePrice)}
                presets={[
                  { label: "-1%", delta: -1 },
                  { label: "-5%", delta: -5 },
                  { label: "-10%", delta: -10 },
                ]}
                activePreset={activePreset}
                onPreset={(d) => applyOffset(d, "trigger")}
              />
              <PriceFieldBox
                label="Take Profit"
                accent="#22C55E"
                value={tpPrice}
                onChange={(v) => {
                  setTpPrice(v);
                  setTpPreset(null);
                }}
                quoteCode={quoteCode}
                isUsdQuote={isUsdQuote}
                deltaText={fmtDeltaPct(tpNum, triggerNum > 0 ? triggerNum : livePrice)}
                presets={[
                  { label: "+5%", delta: 5 },
                  { label: "+10%", delta: 10 },
                  { label: "+20%", delta: 20 },
                ]}
                activePreset={tpPreset}
                onPreset={(d) => applyOffset(d, "tp", triggerNum > 0 ? triggerNum : livePrice)}
              />
              <PriceFieldBox
                label="Stop Loss"
                accent="#EF4444"
                value={slPrice}
                onChange={(v) => {
                  setSlPrice(v);
                  setSlPreset(null);
                }}
                quoteCode={quoteCode}
                isUsdQuote={isUsdQuote}
                deltaText={fmtDeltaPct(slNum, triggerNum > 0 ? triggerNum : livePrice)}
                presets={[
                  { label: "-5%", delta: -5 },
                  { label: "-8%", delta: -8 },
                  { label: "-15%", delta: -15 },
                ]}
                activePreset={slPreset}
                onPreset={(d) => applyOffset(d, "sl", triggerNum > 0 ? triggerNum : livePrice)}
              />
            </>
          )}

          {/* Expiry Row */}
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.375rem", px: "0.25rem" }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Expiry</Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
                {EXPIRY_PRESETS.map((e) => (
                  <PillBtn key={e.id} active={expiryPreset === e.id} onClick={() => setExpiryPreset(e.id)}>
                    {e.label}
                  </PillBtn>
                ))}
              </Box>
            </Box>
            {expiryPreset === "custom" && (
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.5rem" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", px: "0.5rem", py: "0.25rem", borderRadius: "0.5rem", backgroundColor: "overlay.white04" }}>
                  <InputBase
                    value={customHours}
                    onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 4320 && setCustomHours(e.target.value)}
                    sx={{ width: "2.5rem", fontSize: "0.8125rem", fontWeight: 600, color: "common.black", "& input": { textAlign: "right", p: 0 } }}
                  />
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>h</Typography>
                </Box>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", px: "0.5rem", py: "0.25rem", borderRadius: "0.5rem", backgroundColor: "overlay.white04" }}>
                  <InputBase
                    value={customMinutes}
                    onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 59 && setCustomMinutes(e.target.value)}
                    sx={{ width: "2.25rem", fontSize: "0.8125rem", fontWeight: 600, color: "common.black", "& input": { textAlign: "right", p: 0 } }}
                  />
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>m</Typography>
                </Box>
              </Box>
            )}
          </Box>
        </>
      )}

      {/* DCA Controls */}
      {orderMode === "dca" && (
        <>
          <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: "0.625rem" }}>
            <Box sx={tradeBoxSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Every</Typography>
                <Tooltip title="How often each recurring order executes." arrow placement="top">
                  <InfoOutlinedIcon sx={{ fontSize: "0.875rem", color: "grey.200" }} />
                </Tooltip>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.25rem" }}>
                <InputBase
                  placeholder="1"
                  value={dcaEvery}
                  inputProps={{ inputMode: "numeric", "aria-label": "DCA interval" }}
                  onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 999 && setDcaEvery(e.target.value)}
                  sx={{ flex: 1, minWidth: "1.75rem", fontSize: "1.25rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}
                />
                <ButtonBase
                  onClick={(e) => setDcaUnitAnchor(e.currentTarget)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.1875rem",
                    px: "0.5rem",
                    py: "0.2rem",
                    borderRadius: "999rem",
                    backgroundColor: "overlay.white08",
                    color: "common.black",
                    fontSize: "0.8125rem",
                    fontWeight: 500,
                    flexShrink: 0,
                  }}
                >
                  {dcaUnit}
                  <KeyboardArrowDown sx={{ fontSize: "0.9375rem", color: "grey.200" }} />
                </ButtonBase>
              </Box>
            </Box>

            <Box sx={tradeBoxSx}>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Over</Typography>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.375rem" }}>
                <InputBase
                  placeholder="2"
                  value={orderCount}
                  inputProps={{ inputMode: "numeric", "aria-label": "Number of orders" }}
                  onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 365 && setOrderCount(e.target.value)}
                  sx={{ width: "3rem", fontSize: "1.25rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}
                />
                <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Orders</Typography>
              </Box>
            </Box>
          </Box>

          {/* Optional USD Price Range */}
          {!showPriceRange ? (
            <ButtonBase
              onClick={() => setShowPriceRange(true)}
              sx={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: "0.25rem", px: "0.25rem", fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}
            >
              <AddRoundedIcon sx={{ fontSize: "1rem" }} />
              Add price range
            </ButtonBase>
          ) : (
            <Box sx={tradeBoxSx}>
              <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>USD Price Range ({code})</Typography>
                <IconButton
                  size="small"
                  aria-label="Remove price range"
                  onClick={() => {
                    setShowPriceRange(false);
                    setDcaMinPrice("");
                    setDcaMaxPrice("");
                  }}
                  sx={{ p: "0.125rem", color: "grey.200" }}
                >
                  <CloseRoundedIcon sx={{ fontSize: "0.9375rem" }} />
                </IconButton>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                {[
                  { label: "Min USD", value: dcaMinPrice, set: setDcaMinPrice },
                  { label: "Max USD", value: dcaMaxPrice, set: setDcaMaxPrice },
                ].map((f, idx) => (
                  <Box key={f.label} sx={{ display: "contents" }}>
                    {idx === 1 && <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>–</Typography>}
                    <Box
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: "0.1875rem",
                        height: "2.25rem",
                        px: "0.625rem",
                        borderRadius: "0.5rem",
                        backgroundColor: "overlay.white04",
                        border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
                      }}
                    >
                      <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>$</Typography>
                      <InputBase
                        placeholder={f.label}
                        value={f.value}
                        onChange={(e) => {
                          const v = sanitizeAmount(e.target.value);
                          if (v != null) f.set(v);
                        }}
                        sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", fontWeight: 600, color: "common.black", "& input": { p: 0 } }}
                      />
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>
          )}
        </>
      )}

      {/* Bottom Panel: You receive (matches Vault & Pool InputPanel) */}
      <InputPanel>
        <SpaceRow>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
            {orderMode === "limit" && isTrailingStop ? "You receive (Est.)" : orderMode === "limit" && isOco ? "You receive (TP)" : "You receive"}
          </Typography>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", height: "1.375rem", color: "grey.200" }}>
            <WalletGlyph />
            <Box
              component="span"
              sx={{
                fontSize: "0.875rem",
                fontWeight: 400,
                lineHeight: 1,
                display: "inline-flex",
                alignItems: "center",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {isConnected && to
                ? formatAmount(to.balance, to.balance > 0 && to.balance < 1 ? 4 : 2)
                : "0"}
            </Box>
          </Box>
        </SpaceRow>

        <SpaceRow sx={{ alignItems: "center" }}>
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minHeight: "2rem" }}>
              {orderMode === "market" && market.quoting && n > 0 ? (
                <CircularProgress size={18} sx={{ color: "grey.200" }} />
              ) : (
                <Typography
                  noWrap
                  sx={{
                    fontSize: "1.75rem",
                    fontWeight: 500,
                    lineHeight: 1.15,
                    color: out > 0 ? "common.black" : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {out > 0 ? formatAmount(out, out < 1 ? 5 : 4) : "0"}
                </Typography>
              )}
            </Box>
            <Typography
              noWrap
              sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200", fontVariantNumeric: "tabular-nums" }}
            >
              {receiveUsd != null && receiveUsd > 0 ? formatUsd(receiveUsd) : "$0.00"}
            </Typography>
          </Box>
          <TokenChip token={to} onClick={isBuy ? undefined : () => setPicker(true)} />
        </SpaceRow>
      </InputPanel>

      {orderMode === "market" && market.quoteError && base && !insufficient && !slipBad && !needsTrust && (
        <Box
          sx={{
            display: "flex",
            alignItems: "flex-start",
            gap: "0.5rem",
            p: "0.75rem",
            borderRadius: "0.75rem",
            backgroundColor: "rgba(255, 69, 58, 0.12)",
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: "1rem", mt: "0.125rem", color: "#FF6B6B", flexShrink: 0 }} />
          <Typography
            sx={{
              fontSize: "0.8125rem",
              lineHeight: 1.5,
              color: "#FF9494",
              minWidth: 0,
              overflowWrap: "anywhere",
              wordBreak: "break-word",
            }}
          >
            {market.quoteError}
          </Typography>
        </Box>
      )}

      <Button
        variant="solid"
        color="primary"
        fullWidth
        disabled={isConnected && !ready}
        onClick={() => (isConnected ? void submit() : void openConnectModal())}
        sx={{
          height: "3.25rem",
          borderRadius: "999rem",
          fontSize: "0.9375rem",
          fontWeight: 600,
          textTransform: "uppercase",
        }}
      >
        {cta}
      </Button>

      {/* Collapsible Details Dropdown (matches Vault & Pool ActionCard footer) */}
      <Box>
        <ButtonBase
          onClick={() => setDetailsOpen((d) => !d)}
          sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
        >
          <Typography variant="subtitle3" color="common.black">
            Details
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", minWidth: 0 }}>
            <Typography variant="subtitle3" color="grey.200" sx={{ fontVariantNumeric: "tabular-nums" }} noWrap>
              {orderMode === "market"
                ? rate
                  ? rate
                  : `${slippage}% max slippage`
                : orderMode === "limit"
                  ? `Expires in ${fmtDuration(expirySeconds)}`
                  : `${ordersNum} orders`}
            </Typography>
            <KeyboardArrowDownRoundedIcon
              sx={{
                fontSize: "1.125rem",
                color: "grey.200",
                flexShrink: 0,
                transition: "transform .2s",
                transform: detailsOpen ? "rotate(180deg)" : "none",
              }}
            />
          </Box>
        </ButtonBase>

        <Collapse in={detailsOpen}>
          <Box sx={{ pt: "0.625rem", display: "flex", flexDirection: "column", gap: "0.625rem" }}>
            {orderMode === "market" && rate && (
              <ButtonBase onClick={() => setInverted((v) => !v)} sx={{ alignSelf: "flex-start", gap: "0.375rem", fontSize: "0.8125rem", color: "grey.200" }}>
                {rate}
                <SwapHorizRoundedIcon sx={{ fontSize: "1rem" }} />
              </ButtonBase>
            )}

            <DetailRows rows={details} />

            {orderMode === "market" && (
              <Box>
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>Max slippage</Typography>
                  <ButtonBase onClick={() => setEditSlip((v) => !v)} sx={{ gap: "0.375rem", fontSize: "0.875rem", color: "common.black" }} aria-label="Edit max slippage">
                    {slippage}%
                    <EditOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200" }} />
                  </ButtonBase>
                </Box>
                {editSlip && (
                  <Box sx={{ display: "flex", gap: "0.375rem", justifyContent: "flex-end", mt: "0.5rem" }}>
                    {SLIPPAGES.map((v) => (
                      <ButtonBase
                        key={v}
                        onClick={() => setSlippage(v)}
                        sx={{
                          px: "0.75rem",
                          height: "1.875rem",
                          borderRadius: "999rem",
                          fontSize: "0.8125rem",
                          color: slippage === v ? "common.white" : "grey.200",
                          backgroundColor: slippage === v ? "sidebar.primary" : "overlay.white04",
                        }}
                      >
                        {v}%
                      </ButtonBase>
                    ))}
                    <InputBase
                      value={SLIPPAGES.includes(slippage) ? "" : slippage}
                      placeholder="Custom"
                      onChange={(e) => {
                        const v = sanitizeAmount(e.target.value);
                        if (v != null) setSlippage(v || "0.5");
                      }}
                      inputProps={{ inputMode: "decimal", "aria-label": "Custom slippage" }}
                      sx={{ width: "4.5rem", height: "1.875rem", px: "0.625rem", borderRadius: "999rem", fontSize: "0.8125rem", backgroundColor: "overlay.white04", color: "common.black" }}
                    />
                  </Box>
                )}
                {!slipBad && slipNum > 5 && (
                  <Typography sx={{ fontSize: "0.75rem", color: "warning.main", textAlign: "right", mt: "0.375rem" }}>
                    High slippage: you may receive much less.
                  </Typography>
                )}
              </Box>
            )}
          </Box>
        </Collapse>
      </Box>

      {/* DCA Unit Dropdown Popover */}
      <Popover
        open={Boolean(dcaUnitAnchor)}
        anchorEl={dcaUnitAnchor}
        onClose={() => setDcaUnitAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: (t) => ({
              mt: "0.375rem",
              minWidth: "7.5rem",
              p: "0.375rem",
              borderRadius: "0.75rem",
              backgroundColor: t.palette.mode === "dark" ? MODAL.bg : t.palette.background.paper,
              backgroundImage: "none",
              border: `0.0625rem solid ${t.palette.mode === "dark" ? MODAL.border : t.palette.border.main600}`,
              boxShadow: `0 0.5rem 1.75rem ${t.palette.shadow.heavy}`,
              display: "flex",
              flexDirection: "column",
              gap: "0.125rem",
            }),
          },
        }}
      >
        {DCA_UNITS.map((u) => {
          const active = dcaUnit === u.id;
          return (
            <ButtonBase
              key={u.id}
              onClick={() => {
                setDcaUnit(u.id);
                setDcaUnitAnchor(null);
              }}
              sx={{
                justifyContent: "flex-start",
                px: "0.625rem",
                py: "0.4375rem",
                borderRadius: "0.5rem",
                fontSize: "0.8125rem",
                fontWeight: active ? 700 : 500,
                color: active ? "common.black" : "grey.200",
                backgroundColor: active ? "overlay.white16" : "transparent",
                "&:hover": { backgroundColor: "overlay.white08", color: "common.black" },
              }}
            >
              {u.label}
            </ButtonBase>
          );
        })}
      </Popover>

      <TokenSelectDialog
        open={picker}
        onClose={() => setPicker(false)}
        tokens={pickable}
        selected={otherC}
        onSelect={(t) => {
          seededKeyRef.current = null;
          setOtherC(t.contract);
        }}
      />
      <TxDialog {...tx.dialog} />
      <TxDialog open={flow.open} title={flow.title} steps={flow.steps} error={flow.error} onClose={flow.close} />
    </Box>
  );
}
