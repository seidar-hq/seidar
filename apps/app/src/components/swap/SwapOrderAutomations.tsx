"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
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
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { createSmartAccount, enableAutomation, toBase as toAutoBase, useAutomation, useOraclePrice, useTokens } from "@/lib/automation";
import { formatAmount, formatUsd } from "@/lib/format";
import { cleanAmount } from "@/lib/payment";
import { toBase } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import TokenSelectDialog, { type SwapToken } from "./TokenSelectDialog";
import LimitSlippageDialog, { SlippagePersonIcon } from "./LimitSlippageDialog";
import { fromBase, useSwapQuote } from "./useSwapQuote";
import type { ChartOverlayListener, PairListener } from "./SwapWidget";
import type { TvOrderLine } from "@/components/trade/perps/PerpsChart";

const STABLES = new Set(["USDC", "EURC", "PYUSD", "USDT0", "USDGLO"]);
const BUY_STRATEGIES = new Set<LimitStrategy>(["buy_dip", "buy_pump", "limit_buy_oco"]);

type ExpiryPreset = "custom" | "1h" | "1d" | "1w" | "30d";

const Panel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.75rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "0.875rem",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `0.0625rem solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

const SpaceRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});

const AmountInput = styled(InputBase)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  fontSize: "1.875rem",
  fontWeight: 600,
  color: theme.palette.common.black,
  "& input": { padding: 0 },
  "& input::placeholder": { color: theme.palette.grey[200], opacity: 1 },
}));

const TokenPill = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.5rem",
  flexShrink: 0,
  height: "2.5rem",
  padding: "0.25rem 0.625rem 0.25rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
}));

const SmallPill = styled(ButtonBase)(({ theme }) => ({
  padding: "0.25rem 0.5rem",
  borderRadius: "999rem",
  backgroundColor: theme.palette.overlay.white05,
  color: theme.palette.grey[200],
  fontSize: "0.75rem",
  fontWeight: 600,
  "&:hover": { color: theme.palette.common.black },
}));

const PresetPill = styled(ButtonBase, { shouldForwardProp: (p) => p !== "active" })<{
  active?: boolean;
}>(({ theme, active }) => ({
  padding: "0.25rem 0.5rem",
  borderRadius: "999rem",
  fontSize: "0.75rem",
  fontWeight: 600,
  lineHeight: 1.2,
  backgroundColor: active ? theme.palette.overlay.white20 : theme.palette.overlay.white05,
  color: active ? theme.palette.common.black : theme.palette.grey[200],
  transition: "background-color 140ms ease, color 140ms ease",
  "&:hover": {
    backgroundColor: active ? theme.palette.overlay.white20 : theme.palette.overlay.white16,
    color: theme.palette.common.black,
  },
}));

const FlipButton = styled(IconButton)(({ theme }) => ({
  width: "2.75rem",
  height: "2.75rem",
  zIndex: 1,
  color: theme.palette.sidebar.white,
  backgroundColor: theme.palette.sidebar.primary,
  border: `0.25rem solid ${theme.palette.surfaceBg.section}`,
  "&:hover": { backgroundColor: theme.palette.sidebar.primary, opacity: 0.9 },
}));

const MainButton = styled(Button)({ height: "3rem", borderRadius: "999rem" });

function WalletGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TokenButton({ token, onClick }: { token: SwapToken | null; onClick: () => void }) {
  return (
    <TokenPill onClick={onClick}>
      {token ? (
        <>
          <TokenLogo code={token.code} issuer={token.issuer} size="2.25rem" />
          <Typography variant="subtitle1" color="common.black">
            {token.code}
          </Typography>
        </>
      ) : (
        <Typography variant="subtitle3" color="common.black" sx={{ pl: "0.5rem" }}>
          Select Token
        </Typography>
      )}
      <KeyboardArrowDown sx={{ fontSize: "1rem", color: "grey.200" }} />
    </TokenPill>
  );
}

function CompactTokenButton({ token, onClick }: { token: SwapToken | null; onClick: () => void }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.375rem",
        flexShrink: 0,
        py: "0.25rem",
        pl: "0.3125rem",
        pr: "0.5rem",
        borderRadius: "6.25rem",
        backgroundColor: "overlay.white08",
        border: "0.0625rem solid",
        borderColor: "grey.300",
        "&:hover": { backgroundColor: "overlay.white20" },
      }}
    >
      {token && <TokenLogo code={token.code} issuer={token.issuer} size="1.375rem" />}
      <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
        {token?.code ?? "Select"}
      </Typography>
      <KeyboardArrowDown sx={{ fontSize: "1rem", color: "grey.200" }} />
    </ButtonBase>
  );
}

function usePrices(codes: string[]) {
  const key = codes.length ? `px:${[...codes].sort().join(",")}` : null;
  const { value } = useShared<{ prices?: Record<string, number | null> } | null>(
    key,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(codes.join(","))}`),
    60_000,
  );
  return value?.prices ?? {};
}

function useBalanceBusy() {
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;
  const { byAddress, refreshing } = useBalances(address ? [address] : []);
  return !!address && ((byAddress[address]?.loading ?? true) || refreshing);
}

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

const spendableMax = (t: SwapToken) => Math.max(0, Number((t.balance - (t.code === "XLM" && !t.issuer ? 2 : 0)).toFixed(7)));

const EXPIRY_PRESETS: { id: ExpiryPreset; label: string; seconds?: number }[] = [
  { id: "custom", label: "Custom" },
  { id: "1h", label: "1H", seconds: 3600 },
  { id: "1d", label: "1D", seconds: 86_400 },
  { id: "1w", label: "1W", seconds: 7 * 86_400 },
  { id: "30d", label: "30D", seconds: 30 * 86_400 },
];

type DcaUnit = "minute" | "hour" | "day" | "week";
const DCA_UNITS: { id: DcaUnit; label: string; seconds: number }[] = [
  { id: "minute", label: "minute", seconds: 60 },
  { id: "hour", label: "hour", seconds: 3600 },
  { id: "day", label: "day", seconds: 86_400 },
  { id: "week", label: "week", seconds: 7 * 86_400 },
];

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

export default function SwapOrderAutomations({
  mode,
  limitStrategy = "take_profit",
  tokens,
  fromC: controlledFromC,
  toC: controlledToC,
  setFromC: controlledSetFromC,
  setToC: controlledSetToC,
  chartBaseContract,
  onPairChange,
  onChartOverlayChange,
}: {
  mode: "limit" | "dca";
  limitStrategy?: LimitStrategy;
  tokens: SwapToken[];
  fromC?: string | null;
  toC?: string | null;
  setFromC?: (c: string | null) => void;
  setToC?: (c: string | null) => void;
  chartBaseContract?: string | null;
  onPairChange?: PairListener;
  onChartOverlayChange?: ChartOverlayListener;
}) {
  const balBusy = useBalanceBusy();
  const { activeWallet, openConnectModal } = useWallet();
  const owner = activeWallet?.address ?? null;
  const signer = activeWallet ? { address: activeWallet.address, walletId: activeWallet.walletId } : null;
  const { cfg, accounts, reload } = useAutomation(owner);
  const autoTokens = useTokens();
  const flow = useFlow(reload);

  const [localFromC, setLocalFromC] = useState<string | null>(null);
  const [localToC, setLocalToC] = useState<string | null>(null);
  const isControlled = controlledSetFromC !== undefined && controlledSetToC !== undefined;
  const fromC = isControlled ? (controlledFromC ?? null) : localFromC;
  const toC = isControlled ? (controlledToC ?? null) : localToC;
  const setFromC = isControlled ? controlledSetFromC : setLocalFromC;
  const setToC = isControlled ? controlledSetToC : setLocalToC;
  const [amount, setAmount] = useState("");
  const [inputDenom, setInputDenom] = useState<"token" | "usd">("token");
  const [pctAnchor, setPctAnchor] = useState<HTMLElement | null>(null);
  const [customPct, setCustomPct] = useState("");
  const [triggerPrice, setTriggerPrice] = useState("");
  const [tpPrice, setTpPrice] = useState("");
  const [slPrice, setSlPrice] = useState("");
  const [activePreset, setActivePreset] = useState<number | null>(5);
  const [tpPreset, setTpPreset] = useState<number | null>(10);
  const [slPreset, setSlPreset] = useState<number | null>(-10);
  const [stopLossMode, setStopLossMode] = useState<"fixed" | "trailing">("fixed");
  const [limitSlipMode, setLimitSlipMode] = useState<"auto" | "custom">("auto");
  const [limitCustomSlip, setLimitCustomSlip] = useState("");
  const [slipDialogOpen, setSlipDialogOpen] = useState(false);
  const [trailPct, setTrailPct] = useState("5");
  const [trailPreset, setTrailPreset] = useState<number | null>(5);
  const [useActivation, setUseActivation] = useState(false);
  const [activationPrice, setActivationPrice] = useState("");
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>("30d");
  const [customHours, setCustomHours] = useState("0");
  const [customMinutes, setCustomMinutes] = useState("0");
  const [dcaEvery, setDcaEvery] = useState("1");
  const [dcaUnit, setDcaUnit] = useState<DcaUnit>("day");
  const [dcaUnitAnchor, setDcaUnitAnchor] = useState<HTMLElement | null>(null);
  const [orderCount, setOrderCount] = useState("2");
  const [showPriceRange, setShowPriceRange] = useState(false);
  const [dcaMinPrice, setDcaMinPrice] = useState("");
  const [dcaMaxPrice, setDcaMaxPrice] = useState("");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const prevStratRef = useRef<LimitStrategy | null>(null);
  const seededKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isControlled || !tokens.length || fromC) return;
    const xlm = tokens.find((t) => t.code === "XLM" && !t.issuer)?.contract ?? null;
    const usdc = tokens.find((t) => t.code === "USDC" && t.issuer?.startsWith("GA5ZSE"))?.contract ?? null;
    if (mode === "limit" && BUY_STRATEGIES.has(limitStrategy)) {
      setFromC(usdc ?? xlm);
      setToC(xlm ?? usdc);
    } else {
      setFromC(xlm);
      setToC(usdc);
    }
  }, [isControlled, tokens, fromC, mode, limitStrategy, setFromC, setToC]);

  const from = tokens.find((t) => t.contract === fromC) ?? null;
  const to = tokens.find((t) => t.contract === toC) ?? null;

  // Auto-orient stable/volatile pair when switching between SELL and BUY limit strategies.
  useEffect(() => {
    if (mode !== "limit") {
      prevStratRef.current = null;
      return;
    }
    if (!from || !to) return;
    if (prevStratRef.current === limitStrategy) return;
    prevStratRef.current = limitStrategy;
    const wantBuy = BUY_STRATEGIES.has(limitStrategy);
    const fromStable = STABLES.has(from.code.toUpperCase());
    const toStable = STABLES.has(to.code.toUpperCase());
    if (wantBuy && !fromStable && toStable) {
      setFromC(to.contract);
      setToC(from.contract);
      seededKeyRef.current = null;
      setActivationPrice("");
    } else if (!wantBuy && fromStable && !toStable) {
      setFromC(to.contract);
      setToC(from.contract);
      seededKeyRef.current = null;
      setActivationPrice("");
    }
  }, [mode, limitStrategy, from, to, setFromC, setToC]);

  const prices = usePrices([from?.code, to?.code].filter(Boolean) as string[]);

  useEffect(() => {
    if (isControlled || !from || !to) return;
    onPairChange?.(from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isControlled, from?.contract, to?.contract]);

  const account = accounts[0]?.address ?? "";
  const pool = cfg?.supportedPools[0] ?? cfg?.blendPools?.[0]?.address ?? "";

  const isBuyStrategy = mode === "limit" && BUY_STRATEGIES.has(limitStrategy);
  const isOco = mode === "limit" && limitStrategy === "oco";
  const isBracket = mode === "limit" && limitStrategy === "limit_buy_oco";
  const priceBase: "sell" | "buy" = isBuyStrategy ? "buy" : "sell";
  const baseTok = priceBase === "buy" ? to : from;
  const quoteTok = priceBase === "buy" ? from : to;
  const baseCode = baseTok?.code ?? "Token";
  const quoteCode = quoteTok?.code ?? "Token";
  const isUsdQuote = STABLES.has(quoteCode.toUpperCase()) && quoteCode.toUpperCase() !== "EURC";

  const pxIn = from ? (prices[from.code] ?? prices[from.code.toUpperCase()] ?? from.price) : null;
  const pxOut = to ? (prices[to.code] ?? prices[to.code.toUpperCase()] ?? to.price) : null;
  const spotRate = useMemo(() => (pxIn && pxOut && pxOut > 0 ? pxIn / pxOut : null), [pxIn, pxOut]);
  const spotDisplay = useMemo(() => {
    if (isBuyStrategy) return pxIn && pxOut && pxIn > 0 ? pxOut / pxIn : null;
    return spotRate;
  }, [isBuyStrategy, pxIn, pxOut, spotRate]);

  const { price: oraclePx, loaded: oracleLoaded } = useOraclePrice(
    mode === "limit" && pool ? pool : null,
    baseTok?.contract ?? null,
    quoteTok?.contract ?? null,
  );
  const livePrice = oraclePx ?? spotDisplay;

  // Seed target prices + highlighted preset pill whenever strategy or pair changes.
  useEffect(() => {
    const k = `${mode}:${limitStrategy}:${from?.contract ?? ""}:${to?.contract ?? ""}`;
    if (seededKeyRef.current === k) return;
    if (!(livePrice && livePrice > 0)) return;
    seededKeyRef.current = k;
    if (mode === "limit") {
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
    } else if (spotRate && spotRate > 0) {
      setTriggerPrice(fmtPxInput(spotRate));
    }
  }, [mode, limitStrategy, from?.contract, to?.contract, livePrice, spotRate]);

  const rawInputNum = Number(amount || 0);
  const fromAmtNum = inputDenom === "usd" ? (pxIn && pxIn > 0 ? rawInputNum / pxIn : 0) : rawInputNum;
  const tokenAmountStr =
    inputDenom === "usd"
      ? fromAmtNum > 0 && from
        ? String(Number(fromAmtNum.toFixed(from.decimals)))
        : ""
      : amount;

  const base = from && cleanAmount(tokenAmountStr) ? toBase(cleanAmount(tokenAmountStr)!, from.decimals) : null;
  const { quote, quoting } = useSwapQuote(from, to, mode === "dca" ? base : null, 0.5);
  const marketOutAmount = quote && to ? fromBase(quote.amountOut, to.decimals) : 0;

  // For DCA price range, price the volatile token in the stable/counter token (matching dcaPlan & keeper).
  const dcaFromStable = !!from && STABLES.has(from.code.toUpperCase());
  const dcaToStable = !!to && STABLES.has(to.code.toUpperCase());
  const dcaRangeTok = !dcaFromStable && dcaToStable ? from : to;
  const dcaRangeQuote = !dcaFromStable && dcaToStable ? to : from;

  const triggerNum = Number(triggerPrice || 0);
  const tpNum = Number(tpPrice || 0);
  const slNum = Number(slPrice || 0);
  const isTrailingStop = mode === "limit" && limitStrategy === "stop_loss" && stopLossMode === "trailing";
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
  const perOrderIn = fromAmtNum > 0 && ordersNum > 0 ? fromAmtNum / ordersNum : 0;
  const perOrderUsd = pxIn != null ? perOrderIn * pxIn : null;
  const dcaTotalSec = dcaIntervalSec * Math.max(0, ordersNum - 1);
  const dcaMinNum = Number(dcaMinPrice || 0);
  const dcaMaxNum = Number(dcaMaxPrice || 0);
  const dcaRangeBad = showPriceRange && dcaMinNum > 0 && dcaMaxNum > 0 && dcaMinNum >= dcaMaxNum;

  const estOutAmount = useMemo(() => {
    if (mode !== "limit") {
      return marketOutAmount > 0 ? marketOutAmount : spotRate != null && fromAmtNum > 0 ? fromAmtNum * spotRate : 0;
    }
    if (fromAmtNum <= 0) return 0;
    if (isTrailingStop) {
      if (trailingInitialTrigger && trailingInitialTrigger > 0) return fromAmtNum * trailingInitialTrigger;
      return marketOutAmount;
    }
    if (isOco) {
      if (tpNum > 0) return fromAmtNum * tpNum;
      return marketOutAmount;
    }
    if (triggerNum > 0) {
      return isBuyStrategy ? fromAmtNum / triggerNum : fromAmtNum * triggerNum;
    }
    return marketOutAmount;
  }, [mode, fromAmtNum, isTrailingStop, trailingInitialTrigger, isOco, tpNum, triggerNum, isBuyStrategy, marketOutAmount, spotRate]);

  const fromUsdVal = pxIn != null ? fromAmtNum * pxIn : null;
  const fromUsdText = fromAmtNum > 0 ? (fromUsdVal != null ? formatUsd(fromUsdVal) : "—") : formatUsd(0);

  // Emit live interactive order lines to the TradingView chart so the user sees orders move in real time
  // when typing, clicking % presets, or dragging lines directly on the chart.
  useEffect(() => {
    if (!onChartOverlayChange) return;
    const lines: TvOrderLine[] = [];
    const chartInvertedForLimit = Boolean(
      chartBaseContract && baseTok ? chartBaseContract !== baseTok.contract : isBuyStrategy,
    );
    const chartInvertedForFrom = Boolean(chartBaseContract && from && chartBaseContract !== from.contract);

    if (from && to && from.contract !== to.contract) {
      const qty =
        fromAmtNum > 0
          ? `${formatAmount(fromAmtNum, fromAmtNum < 1 ? 4 : 2)} ${from.code}`
          : undefined;
      const toChartPx = (p: number) => (chartInvertedForLimit ? (p > 0 ? 1 / p : 0) : p);
      const fromChartPx = (cp: number) => (chartInvertedForLimit ? (cp > 0 ? 1 / cp : 0) : cp);

      if (mode === "limit") {
        if (isTrailingStop) {
          if (trailingInitialTrigger && trailingInitialTrigger > 0) {
            const cp = toChartPx(trailingInitialTrigger);
            if (cp > 0) {
              lines.push({
                id: "limit-trailing-sl",
                price: cp,
                text: `Trailing SL (-${trailPct || "0"}%)`,
                quantity: qty,
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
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
            const cp = toChartPx(activationNum);
            if (cp > 0) {
              lines.push({
                id: "limit-trailing-activation",
                price: cp,
                text: "Trail Activation",
                color: "#6C8CFF",
                lineStyle: 1,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
                  if (v > 0) setActivationPrice(fmtPxInput(v));
                },
              });
            }
          }
        } else if (isOco) {
          if (tpNum > 0) {
            const cp = toChartPx(tpNum);
            if (cp > 0) {
              lines.push({
                id: "limit-oco-tp",
                price: cp,
                text: "Take Profit",
                quantity: qty,
                color: "#22C55E",
                lineStyle: 0,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
                  if (v > 0) {
                    setTpPrice(fmtPxInput(v));
                    setTpPreset(null);
                  }
                },
              });
            }
          }
          if (slNum > 0) {
            const cp = toChartPx(slNum);
            if (cp > 0) {
              lines.push({
                id: "limit-oco-sl",
                price: cp,
                text: "Stop Loss",
                quantity: qty,
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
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
            const cp = toChartPx(triggerNum);
            if (cp > 0) {
              lines.push({
                id: "limit-bracket-entry",
                price: cp,
                text: "Entry Limit",
                quantity: qty,
                color: "#6C8CFF",
                lineStyle: 0,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
                  if (v > 0) {
                    setTriggerPrice(fmtPxInput(v));
                    setActivePreset(null);
                  }
                },
              });
            }
          }
          if (tpNum > 0) {
            const cp = toChartPx(tpNum);
            if (cp > 0) {
              lines.push({
                id: "limit-bracket-tp",
                price: cp,
                text: "Take Profit",
                color: "#22C55E",
                lineStyle: 0,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
                  if (v > 0) {
                    setTpPrice(fmtPxInput(v));
                    setTpPreset(null);
                  }
                },
              });
            }
          }
          if (slNum > 0) {
            const cp = toChartPx(slNum);
            if (cp > 0) {
              lines.push({
                id: "limit-bracket-sl",
                price: cp,
                text: "Stop Loss",
                color: "#EF4444",
                lineStyle: 2,
                onMove: (nextCp) => {
                  const v = fromChartPx(nextCp);
                  if (v > 0) {
                    setSlPrice(fmtPxInput(v));
                    setSlPreset(null);
                  }
                },
              });
            }
          }
        } else if (triggerNum > 0) {
          const cp = toChartPx(triggerNum);
          if (cp > 0) {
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
              id: `limit-${limitStrategy}`,
              price: cp,
              text: label,
              quantity: qty,
              color: isStop ? "#EF4444" : limitStrategy === "take_profit" ? "#22C55E" : "#6C8CFF",
              lineStyle: isStop ? 2 : 0,
              onMove: (nextCp) => {
                const v = fromChartPx(nextCp);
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
        const dcaSpotChartPx =
          spotRate && spotRate > 0 ? (chartInvertedForFrom ? 1 / spotRate : spotRate) : null;
        if (fromAmtNum > 0 && dcaSpotChartPx && dcaSpotChartPx > 0) {
          lines.push({
            id: "dca-spot",
            price: dcaSpotChartPx,
            text: `DCA (${ordersNum || 1} orders)`,
            quantity: qty,
            color: "#6C8CFF",
            lineStyle: 1,
          });
        }
        // DCA Min/Max inputs are prices of `dcaRangeTok` in `dcaRangeQuote` (USD when quote is a stablecoin).
        if (showPriceRange && dcaRangeTok && dcaRangeQuote) {
          const chartInvertedForDca = Boolean(chartBaseContract && chartBaseContract !== dcaRangeTok.contract);
          const dcaPxToChart = (p: number) => (chartInvertedForDca ? (p > 0 ? 1 / p : 0) : p);
          const chartToDcaPx = (cp: number) => (chartInvertedForDca ? (cp > 0 ? 1 / cp : 0) : cp);
          if (dcaMinNum > 0) {
            const cp = dcaPxToChart(dcaMinNum);
            if (cp > 0) {
              lines.push({
                id: "dca-min",
                price: cp,
                text: `DCA Min ($${dcaMinPrice})`,
                color: "#22C55E",
                lineStyle: 2,
                onMove: (nextCp) => {
                  const v = chartToDcaPx(nextCp);
                  if (v > 0) setDcaMinPrice(fmtPxInput(v));
                },
              });
            }
          }
          if (dcaMaxNum > 0) {
            const cp = dcaPxToChart(dcaMaxNum);
            if (cp > 0) {
              lines.push({
                id: "dca-max",
                price: cp,
                text: `DCA Max ($${dcaMaxPrice})`,
                color: "#F59E0B",
                lineStyle: 2,
                onMove: (nextCp) => {
                  const v = chartToDcaPx(nextCp);
                  if (v > 0) setDcaMaxPrice(fmtPxInput(v));
                },
              });
            }
          }
        }
      }
    }

    const chartLiveRate =
      spotRate && spotRate > 0
        ? chartInvertedForFrom
          ? 1 / spotRate
          : spotRate
        : livePrice && livePrice > 0
          ? chartInvertedForLimit
            ? 1 / livePrice
            : livePrice
          : null;

    onChartOverlayChange({
      liveRate: chartLiveRate,
      orderLines: lines,
    });
  }, [
    onChartOverlayChange,
    chartBaseContract,
    baseTok,
    from,
    to,
    mode,
    limitStrategy,
    isBuyStrategy,
    isTrailingStop,
    isOco,
    isBracket,
    fromAmtNum,
    triggerNum,
    tpNum,
    slNum,
    trailingInitialTrigger,
    trailingAnchorPx,
    trailPct,
    useActivation,
    activationNum,
    spotRate,
    livePrice,
    ordersNum,
    showPriceRange,
    dcaMinNum,
    dcaMaxNum,
    dcaMinPrice,
    dcaMaxPrice,
    dcaRangeTok,
    dcaRangeQuote,
  ]);

  const expirySeconds = useMemo(() => {
    if (expiryPreset !== "custom") {
      return EXPIRY_PRESETS.find((e) => e.id === expiryPreset)?.seconds ?? 30 * 86_400;
    }
    const hrs = Math.max(0, Math.floor(Number(customHours || 0)));
    const mins = Math.max(0, Math.floor(Number(customMinutes || 0)));
    return hrs * 3600 + mins * 60;
  }, [expiryPreset, customHours, customMinutes]);

  const insufficient = !!from && !!cleanAmount(tokenAmountStr) && fromAmtNum > from.balance;

  const flip = () => {
    setFromC(toC);
    setToC(fromC);
    seededKeyRef.current = null;
    setActivationPrice("");
    setDcaMinPrice("");
    setDcaMaxPrice("");
  };

  const toggleInputDenom = () => {
    if (!(pxIn && pxIn > 0)) return;
    if (inputDenom === "token") {
      setAmount(rawInputNum > 0 ? String(Number((rawInputNum * pxIn).toFixed(2))) : "");
      setInputDenom("usd");
    } else {
      setAmount(fromAmtNum > 0 && from ? String(Number(fromAmtNum.toFixed(from.decimals))) : "");
      setInputDenom("token");
    }
  };

  const applySpendPct = (pct: number) => {
    if (!from) return;
    const maxTok = spendableMax(from);
    const tok = maxTok * (Math.min(100, Math.max(0, pct)) / 100);
    if (inputDenom === "usd" && pxIn && pxIn > 0) {
      setAmount(tok > 0 ? String(Number((tok * pxIn).toFixed(2))) : "");
    } else {
      setAmount(tok > 0 ? String(Number(tok.toFixed(7))) : "");
    }
  };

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

  const submitOrder = () => {
    if (!owner) {
      void openConnectModal();
      return;
    }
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
    const amountBase = toAutoBase(tokenAmountStr, sellTok.decimals);
    if (!amountBase) return;

    if (mode === "limit") {
      const validUntil = cfg.ledger + Math.max(60, Math.round(expirySeconds / 5));
      const expiresAt = Date.now() + expirySeconds * 1000;

      if (limitStrategy === "oco") {
        const plan = limitOcoPlan({
          pool,
          sell: sellTok,
          buy: buyTok,
          amount: amountBase,
          tpPrice: tpNum,
          slPrice: slNum,
          validUntil,
          expiresAt,
        });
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
      const customSlipBps =
        limitSlipMode === "custom"
          ? Math.round(Math.min(50, Math.max(0, Number(limitCustomSlip) || 0)) * 100)
          : undefined;
      const plan = limitPlan({
        pool,
        sell: sellTok,
        buy: buyTok,
        amount: amountBase,
        price: triggerNum,
        triggerDir: dir,
        priceBase,
        strategy: limitStrategy,
        slippageBps: customSlipBps,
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
      const fillAmt = String(Number((fromAmtNum / safeOrders).toFixed(sellTok.decimals)));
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
        priceBase: dcaRangeTok?.contract,
        priceQuote: dcaRangeQuote?.contract,
      });
      flow.run("Start DCA schedule", (on) => enableAutomation(signer, account, plan, autoTokens, on));
    }
  };

  const readyCta =
    mode === "dca"
      ? "START DCA"
      : isTrailingStop
        ? "PLACE TRAILING STOP"
        : limitStrategy === "take_profit"
          ? "PLACE TAKE PROFIT"
          : limitStrategy === "stop_loss"
            ? "PLACE STOP LOSS"
            : limitStrategy === "buy_dip"
              ? "PLACE BUY THE DIP"
              : limitStrategy === "buy_pump"
                ? "PLACE BUY THE PUMP"
                : limitStrategy === "oco"
                  ? "PLACE OCO ORDER"
                  : "PLACE BRACKET ORDER";

  const oracleMissing = mode === "limit" && !!pool && oracleLoaded && oraclePx == null && !!baseTok && !!quoteTok && from?.contract !== to?.contract;

  let cta = readyCta;
  let disabled = true;
  if (!from || !to) cta = "SELECT TOKENS";
  else if (from.contract === to.contract) cta = "SELECT DIFFERENT TOKENS";
  else if (!(fromAmtNum > 0)) cta = "ENTER AMOUNT";
  else if (insufficient) cta = `INSUFFICIENT ${from.code}`;
  else if (mode === "limit") {
    let limitIssue: string | null = null;
    if (isTrailingStop) {
      if (!(trailPctNum >= 0.5 && trailPctNum <= 90)) limitIssue = "TRAIL MUST BE 0.5% – 90%";
      else if (useActivation && !(activationNum > 0)) limitIssue = "ENTER ACTIVATION PRICE";
      else if (useActivation && livePrice != null && livePrice > 0 && activationNum <= livePrice) limitIssue = "ACTIVATION MUST BE ABOVE MARKET";
    } else if (!isOco && !(triggerNum > 0)) limitIssue = isBracket ? "ENTER ENTRY PRICE" : "ENTER LIMIT PRICE";
    else if ((isOco || isBracket) && (!(tpNum > 0) || !(slNum > 0))) limitIssue = "ENTER TP & SL PRICES";
    else if (isOco && !(tpNum > slNum)) limitIssue = "TP MUST BE ABOVE SL";
    else if (isBracket && !(slNum < triggerNum && triggerNum < tpNum)) limitIssue = "REQUIRE SL < ENTRY < TP";
    else if (livePrice != null && livePrice > 0 && limitStrategy === "take_profit" && triggerNum <= livePrice) limitIssue = "TP MUST BE ABOVE MARKET";
    else if (livePrice != null && livePrice > 0 && limitStrategy === "stop_loss" && triggerNum >= livePrice) limitIssue = "SL MUST BE BELOW MARKET";
    else if (livePrice != null && livePrice > 0 && limitStrategy === "buy_dip" && triggerNum >= livePrice) limitIssue = "PRICE MUST BE BELOW MARKET";
    else if (livePrice != null && livePrice > 0 && limitStrategy === "buy_pump" && triggerNum <= livePrice) limitIssue = "PRICE MUST BE ABOVE MARKET";
    else if (livePrice != null && livePrice > 0 && isOco && tpNum <= livePrice) limitIssue = "TP MUST BE ABOVE MARKET";
    else if (livePrice != null && livePrice > 0 && isOco && slNum >= livePrice) limitIssue = "SL MUST BE BELOW MARKET";
    else if (livePrice != null && livePrice > 0 && isBracket && triggerNum >= livePrice) limitIssue = "ENTRY MUST BE BELOW MARKET";

    if (limitIssue) cta = limitIssue;
    else if (expirySeconds < 300 || expirySeconds > 180 * 86_400) cta = "SET EXPIRY (5M – 180D)";
    else if (oracleMissing) cta = "ORACLE DOES NOT PRICE PAIR";
    else if (!owner) {
      cta = "CONNECT WALLET";
      disabled = false;
    } else if (!cfg?.enabled) cta = "AUTOMATIONS COMING SOON";
    else if (!account) {
      cta = "CREATE SMART ACCOUNT";
      disabled = false;
    } else disabled = false;
  } else if (!(dcaIntervalSec >= 60)) cta = "SET FREQUENCY";
  else if (!(ordersNum >= 2)) cta = "MIN 2 ORDERS";
  else if (dcaRangeBad) cta = "MIN PRICE MUST BE BELOW MAX";
  else if (!owner) {
    cta = "CONNECT WALLET";
    disabled = false;
  } else if (!cfg?.enabled) cta = "AUTOMATIONS COMING SOON";
  else if (!account) {
    cta = "CREATE SMART ACCOUNT";
    disabled = false;
  } else disabled = false;

  const singleStrat: LimitSingleStrategy =
    limitStrategy === "take_profit" || limitStrategy === "stop_loss" || limitStrategy === "buy_dip" || limitStrategy === "buy_pump"
      ? limitStrategy
      : "take_profit";
  const needsSlipBuffer = limitStrategy === "stop_loss" || limitStrategy === "buy_pump";
  const bracketBuyQty = isBracket && fromAmtNum > 0 && triggerNum > 0 ? fromAmtNum / triggerNum : 0;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem", p: "0.875rem 1rem 1rem" }}>
      {mode === "limit" ? (
        <>
          {/* 1. Sell / Spend Card */}
          <Panel sx={{ gap: "0.625rem" }}>
            <SpaceRow>
              <Typography variant="subtitle1" color="grey.200">
                {isBuyStrategy ? "Spend" : "Sell"}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem" }}>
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
                      color: insufficient ? "error.main" : "grey.200",
                    }}
                  >
                    <Shimmer on={balBusy} width="3rem" height="0.875rem">
                      {from ? formatAmount(from.balance, from.balance > 0 && from.balance < 1 ? 4 : 2) : "0"}
                    </Shimmer>
                  </Box>
                </Box>
                {from && spendableMax(from) > 0 && (
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <SmallPill
                      onClick={() => applySpendPct(100)}
                      sx={{ color: "primary.main", fontWeight: 600, fontSize: "0.75rem", lineHeight: 1, height: "1.375rem", px: "0.4375rem", py: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                    >
                      MAX
                    </SmallPill>
                    <SmallPill
                      onClick={(e) => setPctAnchor(e.currentTarget)}
                      sx={{
                        fontWeight: 600,
                        fontSize: "0.75rem",
                        lineHeight: 1,
                        height: "1.375rem",
                        px: "0.4375rem",
                        py: 0,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        ...(pctAnchor ? { color: "common.black", backgroundColor: "overlay.white20" } : {}),
                      }}
                    >
                      %
                    </SmallPill>
                  </Box>
                )}
              </Box>
            </SpaceRow>

            <SpaceRow sx={{ alignItems: "center" }}>
              <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
                <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.125rem", minWidth: 0 }}>
                  {inputDenom === "usd" && (
                    <Typography sx={{ fontSize: "1.875rem", fontWeight: 600, color: "common.black", lineHeight: 1 }}>
                      $
                    </Typography>
                  )}
                  <AmountInput
                    placeholder="0"
                    value={amount}
                    inputProps={{ inputMode: "decimal" }}
                    onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
                  />
                </Box>
                <ButtonBase
                  onClick={toggleInputDenom}
                  disabled={!(pxIn && pxIn > 0)}
                  sx={{
                    alignSelf: "flex-start",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    color: insufficient ? "error.main" : "grey.200",
                    borderRadius: "0.375rem",
                    py: "0.0625rem",
                    px: "0.125rem",
                    ml: "-0.125rem",
                    "&:hover": { color: "common.black" },
                    "&.Mui-disabled": { opacity: 0.6 },
                  }}
                >
                  <Typography variant="subtitle3" color="inherit">
                    {inputDenom === "usd"
                      ? `${fromAmtNum > 0 ? formatAmount(fromAmtNum, 4) : "0"} ${from?.code ?? ""}`
                      : fromUsdText}
                  </Typography>
                  <SwapVertRoundedIcon sx={{ fontSize: "0.875rem", opacity: 0.85, display: "block" }} />
                </ButtonBase>
              </Box>
              <TokenButton token={from} onClick={() => setPicker("from")} />
            </SpaceRow>

            {from?.code === "XLM" && !from.issuer && from.balance < 2 && (
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", pt: "0.125rem" }}>
                <InfoOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200", flexShrink: 0 }} />
                <Typography sx={{ fontSize: "0.75rem", color: "common.black", fontWeight: 500 }}>
                  We recommend keeping at least 2 XLM for Stellar network reserves.
                </Typography>
              </Box>
            )}
          </Panel>

          {/* 2. Compact Single-Row Receive Strip */}
          <Panel sx={{ py: "0.75rem", px: "1rem" }}>
            <SpaceRow>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.5rem", minWidth: 0, flex: 1 }}>
                <Typography variant="subtitle1" color="grey.200" sx={{ flexShrink: 0 }}>
                  {isTrailingStop ? "Receive (Est.)" : isOco ? "Receive (TP)" : "Receive"}
                </Typography>
                <Typography
                  sx={{
                    fontSize: "0.9375rem",
                    fontWeight: 600,
                    color: estOutAmount > 0 ? "common.black" : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                  noWrap
                >
                  {estOutAmount > 0 ? formatAmount(estOutAmount, 6) : "0"}
                </Typography>
                {quoting && <CircularProgress size={13} />}
              </Box>
              <CompactTokenButton token={to} onClick={() => setPicker("to")} />
            </SpaceRow>
          </Panel>

          {/* 2b. Compact Single-Row Stop Loss Mode Strip (Fixed / Trailing) */}
          {limitStrategy === "stop_loss" && (
            <Panel sx={{ py: "0.75rem", px: "1rem" }}>
              <SpaceRow>
                <Typography variant="subtitle1" color="grey.200" sx={{ flexShrink: 0 }}>
                  Stop Type
                </Typography>
                <Box
                  sx={(t) => ({
                    display: "inline-flex",
                    alignItems: "center",
                    p: "0.1875rem",
                    borderRadius: "999rem",
                    backgroundColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.05)" : t.palette.overlay.white08,
                    border: `0.0625rem solid ${t.palette.overlay.white08}`,
                    flexShrink: 0,
                  })}
                >
                  {(["fixed", "trailing"] as const).map((m) => {
                    const active = stopLossMode === m;
                    return (
                      <ButtonBase
                        key={m}
                        onClick={() => setStopLossMode(m)}
                        sx={{
                          px: "0.625rem",
                          py: "0.25rem",
                          borderRadius: "999rem",
                          fontSize: "0.75rem",
                          fontWeight: active ? 700 : 600,
                          color: active ? "common.black" : "grey.200",
                          backgroundColor: active ? "overlay.white20" : "transparent",
                          transition: "all 140ms ease",
                          "&:hover": { color: "common.black" },
                        }}
                      >
                        {m === "fixed" ? "Fixed" : "Trailing"}
                      </ButtonBase>
                    );
                  })}
                </Box>
              </SpaceRow>
            </Panel>
          )}

          {/* 3. Trigger Card(s) */}
          {!isOco && !isBracket && (
            <Panel sx={{ py: "0.9375rem", gap: "0.625rem" }}>
              <SpaceRow sx={{ alignItems: "center", flexWrap: "wrap" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexWrap: "wrap", minWidth: 0 }}>
                  <Typography variant="subtitle2" color="grey.200">
                    {isTrailingStop ? "Sell 1" : isBuyStrategy ? "Buy when 1" : "Sell when 1"}
                  </Typography>
                  {baseTok && <TokenLogo code={baseTok.code} issuer={baseTok.issuer} size="1.125rem" />}
                  <Typography variant="subtitle2" color="common.black" sx={{ fontWeight: 600 }}>
                    {baseCode}
                  </Typography>
                  <Typography variant="subtitle2" color="grey.200">
                    {isTrailingStop
                      ? "if it drops"
                      : limitStrategy === "take_profit"
                        ? "reaches"
                        : limitStrategy === "buy_pump"
                          ? "breaks above"
                          : "drops to"}
                  </Typography>
                </Box>
              </SpaceRow>

              {isTrailingStop ? (
                <>
                  <SpaceRow sx={{ alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                    <Box sx={{ flex: 1, minWidth: "5rem", display: "flex", alignItems: "baseline", gap: "0.2rem" }}>
                      <InputBase
                        placeholder="5"
                        value={trailPct}
                        inputProps={{ inputMode: "decimal", "aria-label": "Trail distance percentage" }}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^\d*\.?\d{0,2}$/.test(v)) {
                            setTrailPct(v);
                            const n = Number(v);
                            setTrailPreset([1, 3, 5, 10, 15].includes(n) && v !== "" ? n : null);
                          }
                        }}
                        sx={{
                          width: "4.25rem",
                          fontSize: "1.625rem",
                          fontWeight: 700,
                          color: "common.black",
                          fontVariantNumeric: "tabular-nums",
                          "& input": { p: 0 },
                        }}
                      />
                      <Typography sx={{ fontSize: "1.5rem", fontWeight: 700, color: "grey.200" }}>%</Typography>
                    </Box>

                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem", flexWrap: "wrap" }}>
                      {[1, 3, 5, 10, 15].map((pct) => (
                        <PresetPill
                          key={pct}
                          active={trailPreset === pct}
                          onClick={() => {
                            setTrailPct(String(pct));
                            setTrailPreset(pct);
                          }}
                        >
                          {pct}%
                        </PresetPill>
                      ))}
                    </Box>
                  </SpaceRow>

                  <SpaceRow sx={{ flexWrap: "wrap", pt: "0.125rem" }}>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                      {trailingAnchorPx != null && trailingAnchorPx > 0
                        ? `${useActivation && activationNum > 0 ? "Activates" : "Market"} ${isUsdQuote ? "$" : ""}${fmtPxInput(trailingAnchorPx)}${trailingInitialTrigger ? ` · Trigger ${isUsdQuote ? "$" : ""}${fmtPxInput(trailingInitialTrigger)}` : ""}`
                        : `Ratchets with ${baseCode} peak · triggers -${trailPctNum || 0}% off high`}
                    </Typography>
                    <Tooltip
                      title="Keeper tracks the live Blend oracle high-watermark off-chain and triggers on pullback. SeidarGuard enforces a ≤ 3% on-chain Blend oracle value floor so swaps cannot be sandwiched."
                      arrow
                      placement="top"
                    >
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", cursor: "help" }}>
                        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontWeight: 600 }}>≤ 3% oracle floor</Typography>
                        <InfoOutlinedIcon sx={{ fontSize: "0.875rem", color: "grey.200" }} />
                      </Box>
                    </Tooltip>
                  </SpaceRow>

                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem", pt: "0.125rem" }}>
                    <ButtonBase
                      onClick={() => {
                        if (useActivation) {
                          setUseActivation(false);
                          setActivationPrice("");
                        } else {
                          setUseActivation(true);
                          if (!activationPrice && livePrice && livePrice > 0) setActivationPrice(fmtPxInput(livePrice * 1.05));
                        }
                      }}
                      sx={{
                        alignSelf: "flex-start",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: useActivation ? "common.black" : "grey.200",
                        "&:hover": { color: "common.black" },
                      }}
                    >
                      {useActivation ? "− Remove activation price" : "+ Activation price (optional)"}
                    </ButtonBase>

                    {useActivation && (
                      <Box
                        sx={(t) => ({
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.5rem",
                          p: "0.5rem 0.75rem",
                          borderRadius: "0.625rem",
                          backgroundColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.03)" : t.palette.background.paper,
                          border: `0.0625rem solid ${t.palette.overlay.white08}`,
                        })}
                      >
                        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", flexShrink: 0 }}>
                          Activate once 1 {baseCode} ≥
                        </Typography>
                        <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: "0.125rem", justifyContent: "flex-end" }}>
                          {isUsdQuote && <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>$</Typography>}
                          <InputBase
                            placeholder={livePrice && livePrice > 0 ? fmtPxInput(livePrice * 1.05) : "0.00"}
                            value={activationPrice}
                            inputProps={{ inputMode: "decimal", "aria-label": "Activation price" }}
                            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setActivationPrice(e.target.value)}
                            sx={{
                              flex: 1,
                              fontSize: "0.9375rem",
                              fontWeight: 600,
                              color: "common.black",
                              fontVariantNumeric: "tabular-nums",
                              "& input": { p: 0, textAlign: "right" },
                            }}
                          />
                        </Box>
                        {!isUsdQuote && (
                          <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontWeight: 600, flexShrink: 0 }}>
                            {quoteCode}
                          </Typography>
                        )}
                      </Box>
                    )}
                  </Box>
                </>
              ) : (
                <>
                  <SpaceRow>
                    <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: "0.125rem" }}>
                      {isUsdQuote && (
                        <Typography sx={{ fontSize: "1.625rem", fontWeight: 700, color: "common.black" }}>$</Typography>
                      )}
                      <InputBase
                        placeholder="0.00"
                        value={triggerPrice}
                        inputProps={{ inputMode: "decimal" }}
                        onChange={(e) => {
                          if (/^\d*\.?\d*$/.test(e.target.value)) {
                            setTriggerPrice(e.target.value);
                            setActivePreset(null);
                          }
                        }}
                        sx={{
                          flex: 1,
                          fontSize: "1.625rem",
                          fontWeight: 700,
                          color: "common.black",
                          fontVariantNumeric: "tabular-nums",
                          "& input": { p: 0 },
                        }}
                      />
                    </Box>
                    {!isUsdQuote && (
                      <Typography variant="subtitle2" color="grey.200" sx={{ fontWeight: 600 }}>
                        {quoteCode}
                      </Typography>
                    )}
                  </SpaceRow>

                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem", pt: "0.25rem" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.3125rem", flexWrap: "wrap" }}>
                      {SINGLE_PRESETS[singleStrat].map((p) => (
                        <PresetPill
                          key={p.label}
                          active={activePreset === p.delta}
                          onClick={() => applyOffset(p.delta, "trigger")}
                        >
                          {p.label}
                        </PresetPill>
                      ))}
                    </Box>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
                      <ButtonBase
                        onClick={() => applyOffset(0, "trigger")}
                        sx={{ fontSize: "0.75rem", color: "grey.200", "&:hover": { color: "common.black" } }}
                      >
                        Market {livePrice != null && livePrice > 0 ? `${isUsdQuote ? "$" : ""}${fmtPxInput(livePrice)}` : "—"}
                        {!isUsdQuote && livePrice != null ? ` ${quoteCode}` : ""}
                      </ButtonBase>
                      <ButtonBase
                        onClick={() => setSlipDialogOpen(true)}
                        aria-label="Edit slippage tolerance"
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.25rem",
                          fontSize: "0.75rem",
                          fontWeight: 500,
                          color: "grey.200",
                          "&:hover": { color: "common.black" },
                        }}
                      >
                        <SlippagePersonIcon size={13} />
                        <Box
                          component="span"
                          sx={{
                            borderBottom: "1px dotted currentColor",
                            lineHeight: 1.2,
                            pb: "1px",
                          }}
                        >
                          {limitSlipMode === "auto" ? "Auto" : `${limitCustomSlip || "0"}%`}
                        </Box>
                      </ButtonBase>
                    </Box>
                  </Box>
                </>
              )}
            </Panel>
          )}

          {isOco && (
            <>
              <Panel sx={{ py: "0.875rem", gap: "0.625rem" }}>
                <SpaceRow sx={{ flexWrap: "wrap" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                    <Typography variant="subtitle3" color="grey.200">
                      Take Profit when 1
                    </Typography>
                    {baseTok && <TokenLogo code={baseTok.code} issuer={baseTok.issuer} size="1rem" />}
                    <Typography variant="subtitle3" color="common.black" sx={{ fontWeight: 600 }}>
                      {baseCode}
                    </Typography>
                    <Typography variant="subtitle3" color="grey.200">
                      reaches
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    {[5, 10, 25].map((pct) => (
                      <PresetPill key={pct} active={tpPreset === pct} onClick={() => applyOffset(pct, "tp")}>
                        +{pct}%
                      </PresetPill>
                    ))}
                  </Box>
                </SpaceRow>
                <SpaceRow>
                  <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: "0.125rem" }}>
                    {isUsdQuote && <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, color: "common.black" }}>$</Typography>}
                    <InputBase
                      placeholder="0.00"
                      value={tpPrice}
                      inputProps={{ inputMode: "decimal" }}
                      onChange={(e) => {
                        if (/^\d*\.?\d*$/.test(e.target.value)) {
                          setTpPrice(e.target.value);
                          setTpPreset(null);
                        }
                      }}
                      sx={{ flex: 1, fontSize: "1.375rem", fontWeight: 700, color: "common.black", "& input": { p: 0 } }}
                    />
                  </Box>
                  {!isUsdQuote && (
                    <Typography variant="subtitle2" color="grey.200" sx={{ fontWeight: 600 }}>
                      {quoteCode}
                    </Typography>
                  )}
                </SpaceRow>
                <SpaceRow>
                  <Typography sx={{ fontSize: "0.75rem", color: "#A3F063", fontWeight: 500 }}>
                    {fmtDeltaPct(tpNum, livePrice) ? `${fmtDeltaPct(tpNum, livePrice)} vs market` : "Triggers above target"}
                  </Typography>
                  {fromAmtNum > 0 && tpNum > 0 && to && (
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                      Receive ≈ {formatAmount(fromAmtNum * tpNum, 4)} {to.code}
                    </Typography>
                  )}
                </SpaceRow>
              </Panel>

              <Panel sx={{ py: "0.875rem", gap: "0.625rem" }}>
                <SpaceRow sx={{ flexWrap: "wrap" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                    <Typography variant="subtitle3" color="grey.200">
                      Stop Loss when 1
                    </Typography>
                    {baseTok && <TokenLogo code={baseTok.code} issuer={baseTok.issuer} size="1rem" />}
                    <Typography variant="subtitle3" color="common.black" sx={{ fontWeight: 600 }}>
                      {baseCode}
                    </Typography>
                    <Typography variant="subtitle3" color="grey.200">
                      drops to
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    {[-5, -10, -20].map((pct) => (
                      <PresetPill key={pct} active={slPreset === pct} onClick={() => applyOffset(pct, "sl")}>
                        {pct}%
                      </PresetPill>
                    ))}
                  </Box>
                </SpaceRow>
                <SpaceRow>
                  <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: "0.125rem" }}>
                    {isUsdQuote && <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, color: "common.black" }}>$</Typography>}
                    <InputBase
                      placeholder="0.00"
                      value={slPrice}
                      inputProps={{ inputMode: "decimal" }}
                      onChange={(e) => {
                        if (/^\d*\.?\d*$/.test(e.target.value)) {
                          setSlPrice(e.target.value);
                          setSlPreset(null);
                        }
                      }}
                      sx={{ flex: 1, fontSize: "1.375rem", fontWeight: 700, color: "common.black", "& input": { p: 0 } }}
                    />
                  </Box>
                  {!isUsdQuote && (
                    <Typography variant="subtitle2" color="grey.200" sx={{ fontWeight: 600 }}>
                      {quoteCode}
                    </Typography>
                  )}
                </SpaceRow>
                <SpaceRow>
                  <Typography sx={{ fontSize: "0.75rem", color: "#F87171", fontWeight: 500 }}>
                    {fmtDeltaPct(slNum, livePrice) ? `${fmtDeltaPct(slNum, livePrice)} vs market · 1.5% buffer` : "1.5% fill buffer"}
                  </Typography>
                  {fromAmtNum > 0 && slNum > 0 && to && (
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                      Receive ≈ {formatAmount(fromAmtNum * slNum, 4)} {to.code}
                    </Typography>
                  )}
                </SpaceRow>
              </Panel>
            </>
          )}

          {isBracket && (
            <>
              <Panel sx={{ py: "0.875rem", gap: "0.625rem" }}>
                <SpaceRow sx={{ flexWrap: "wrap" }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                    <Typography variant="subtitle3" color="grey.200">
                      1. Buy when 1
                    </Typography>
                    {baseTok && <TokenLogo code={baseTok.code} issuer={baseTok.issuer} size="1rem" />}
                    <Typography variant="subtitle3" color="common.black" sx={{ fontWeight: 600 }}>
                      {baseCode}
                    </Typography>
                    <Typography variant="subtitle3" color="grey.200">
                      drops to
                    </Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                    {[-2, -5, -10].map((delta) => (
                      <PresetPill key={delta} active={activePreset === delta} onClick={() => applyOffset(delta, "trigger")}>
                        {delta}%
                      </PresetPill>
                    ))}
                  </Box>
                </SpaceRow>
                <SpaceRow>
                  <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: "0.125rem" }}>
                    {isUsdQuote && <Typography sx={{ fontSize: "1.375rem", fontWeight: 700, color: "common.black" }}>$</Typography>}
                    <InputBase
                      placeholder="0.00"
                      value={triggerPrice}
                      inputProps={{ inputMode: "decimal" }}
                      onChange={(e) => {
                        if (/^\d*\.?\d*$/.test(e.target.value)) {
                          setTriggerPrice(e.target.value);
                          setActivePreset(null);
                        }
                      }}
                      sx={{ flex: 1, fontSize: "1.375rem", fontWeight: 700, color: "common.black", "& input": { p: 0 } }}
                    />
                  </Box>
                  {!isUsdQuote && (
                    <Typography variant="subtitle2" color="grey.200" sx={{ fontWeight: 600 }}>
                      {quoteCode}
                    </Typography>
                  )}
                </SpaceRow>
                <SpaceRow>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                    {livePrice != null && livePrice > 0
                      ? `Market ${isUsdQuote ? "$" : ""}${fmtPxInput(livePrice)}`
                      : `Buys ${baseCode} below entry price`}
                  </Typography>
                  {bracketBuyQty > 0 && (
                    <Typography sx={{ fontSize: "0.75rem", color: "#A3F063", fontWeight: 600 }}>
                      ≈ {formatAmount(bracketBuyQty, 4)} {baseCode}
                    </Typography>
                  )}
                </SpaceRow>
              </Panel>

              <Panel sx={{ py: "0.875rem", gap: "0.75rem" }}>
                <SpaceRow>
                  <Typography variant="subtitle3" color="grey.200">
                    2. Linked OCO Exit
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                    Auto-activates after entry fills
                  </Typography>
                </SpaceRow>

                <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "0.625rem" }}>
                  {[
                    {
                      role: "tp" as const,
                      title: "Take Profit",
                      color: "#A3F063",
                      value: tpPrice,
                      set: setTpPrice,
                      preset: tpPreset,
                      setPreset: setTpPreset,
                      pills: [10, 25],
                      fallbackNote: "Above entry",
                    },
                    {
                      role: "sl" as const,
                      title: "Stop Loss",
                      color: "#F87171",
                      value: slPrice,
                      set: setSlPrice,
                      preset: slPreset,
                      setPreset: setSlPreset,
                      pills: [-5, -10],
                      fallbackNote: "Below entry",
                    },
                  ].map((leg) => (
                    <Box
                      key={leg.role}
                      sx={(t) => ({
                        p: "0.625rem 0.75rem",
                        borderRadius: "0.625rem",
                        backgroundColor: t.palette.mode === "dark" ? "rgba(255, 255, 255, 0.03)" : t.palette.background.paper,
                        border: `0.0625rem solid ${t.palette.overlay.white08}`,
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.375rem",
                      })}
                    >
                      <SpaceRow>
                        <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: leg.color }}>{leg.title}</Typography>
                        <Box sx={{ display: "flex", gap: "0.25rem" }}>
                          {leg.pills.map((pct) => (
                            <PresetPill
                              key={pct}
                              active={leg.preset === pct}
                              onClick={() => applyOffset(pct, leg.role, triggerNum > 0 ? triggerNum : livePrice)}
                              sx={{ fontSize: "0.6875rem", px: "0.375rem", py: "0.125rem" }}
                            >
                              {pct > 0 ? `+${pct}%` : `${pct}%`}
                            </PresetPill>
                          ))}
                        </Box>
                      </SpaceRow>
                      <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.125rem" }}>
                        {isUsdQuote && <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>$</Typography>}
                        <InputBase
                          placeholder="0.00"
                          value={leg.value}
                          inputProps={{ inputMode: "decimal" }}
                          onChange={(e) => {
                            if (/^\d*\.?\d*$/.test(e.target.value)) {
                              leg.set(e.target.value);
                              leg.setPreset(null);
                            }
                          }}
                          sx={{ flex: 1, fontSize: "1.0625rem", fontWeight: 600, color: "common.black", "& input": { p: 0 } }}
                        />
                      </Box>
                      <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>
                        {fmtDeltaPct(Number(leg.value || 0), triggerNum > 0 ? triggerNum : null) ?? leg.fallbackNote}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </Panel>
            </>
          )}

          {/* 4. Expires in Row + Optional Custom Hour / Minutes */}
          <SpaceRow sx={{ flexWrap: "wrap" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexShrink: 0 }}>
              <Typography variant="subtitle3" color="sidebar.heading" sx={{ whiteSpace: "nowrap" }}>
                Expires in
              </Typography>
              <Tooltip
                title={
                  isBracket
                    ? "Signs 3 guarded Swap rules on your smart account (Entry Buy, Take Profit, Stop Loss). Expires automatically on-chain."
                    : isOco
                      ? "Signs 2 guarded Swap rules (Take Profit & Stop Loss). Filling one cancels the other automatically."
                      : isTrailingStop
                        ? "Keeper tracks the live oracle peak watermark off-chain while SeidarGuard enforces a ≤ 3% oracle value floor and automatic on-chain expiry."
                        : "Order automatically expires on-chain if not filled within the chosen window."
                }
                arrow
                placement="top"
              >
                <InfoOutlinedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
              </Tooltip>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.3125rem", flexWrap: "wrap" }}>
              {EXPIRY_PRESETS.map((opt) => (
                <PresetPill
                  key={opt.id}
                  active={expiryPreset === opt.id}
                  onClick={() => setExpiryPreset(opt.id)}
                >
                  {opt.label}
                </PresetPill>
              ))}
            </Box>
          </SpaceRow>

          {expiryPreset === "custom" && (
            <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.625rem" }}>
              {(
                [
                  { label: "Hour", value: customHours, set: setCustomHours, max: 4320 },
                  { label: "Minutes", value: customMinutes, set: setCustomMinutes, max: 59 },
                ] as const
              ).map((f) => (
                <Box
                  key={f.label}
                  sx={(t) => ({
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                    height: "2.75rem",
                    px: "0.875rem",
                    borderRadius: "0.75rem",
                    backgroundColor: t.palette.mode === "dark" ? t.palette.surfaceBg.softInset : t.palette.grey[400],
                    border: `0.0625rem solid ${t.palette.mode === "dark" ? t.palette.surfaceBg.softInsetStrong : t.palette.border.main600}`,
                  })}
                >
                  <InputBase
                    value={f.value}
                    inputProps={{ inputMode: "numeric", "aria-label": f.label }}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (/^\d*$/.test(raw) && Number(raw || 0) <= f.max) f.set(raw);
                    }}
                    sx={{
                      flex: 1,
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      color: "common.black",
                      fontVariantNumeric: "tabular-nums",
                      "& input": { p: 0 },
                    }}
                  />
                  <Typography variant="subtitle3" color="grey.200">
                    {f.label}
                  </Typography>
                </Box>
              ))}
            </Box>
          )}
        </>
      ) : (
        <>
          <Box sx={{ position: "relative", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <Panel sx={{ gap: "0.625rem" }}>
              <SpaceRow>
                <Typography variant="subtitle1" color="grey.200">
                  Sell
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.4375rem" }}>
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
                        color: insufficient ? "error.main" : "grey.200",
                      }}
                    >
                      <Shimmer on={balBusy} width="3rem" height="0.875rem">
                        {from ? formatAmount(from.balance, from.balance > 0 && from.balance < 1 ? 4 : 2) : "0"}
                      </Shimmer>
                    </Box>
                  </Box>
                  {from && spendableMax(from) > 0 && (
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                      <SmallPill
                        onClick={() => applySpendPct(100)}
                        sx={{ color: "primary.main", fontWeight: 600, fontSize: "0.75rem", lineHeight: 1, height: "1.375rem", px: "0.4375rem", py: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
                      >
                        MAX
                      </SmallPill>
                      <SmallPill
                        onClick={(e) => setPctAnchor(e.currentTarget)}
                        sx={{
                          fontWeight: 600,
                          fontSize: "0.75rem",
                          lineHeight: 1,
                          height: "1.375rem",
                          px: "0.4375rem",
                          py: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          ...(pctAnchor ? { color: "common.black", backgroundColor: "overlay.white20" } : {}),
                        }}
                      >
                        %
                      </SmallPill>
                    </Box>
                  )}
                </Box>
              </SpaceRow>

              <SpaceRow sx={{ alignItems: "center" }}>
                <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
                  <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.125rem", minWidth: 0 }}>
                    {inputDenom === "usd" && (
                      <Typography sx={{ fontSize: "1.875rem", fontWeight: 600, color: "common.black", lineHeight: 1 }}>
                        $
                      </Typography>
                    )}
                    <AmountInput
                      placeholder="0"
                      value={amount}
                      inputProps={{ inputMode: "decimal" }}
                      onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
                    />
                  </Box>
                  <ButtonBase
                    onClick={toggleInputDenom}
                    disabled={!(pxIn && pxIn > 0)}
                    sx={{
                      alignSelf: "flex-start",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.25rem",
                      color: insufficient ? "error.main" : "grey.200",
                      borderRadius: "0.375rem",
                      py: "0.0625rem",
                      px: "0.125rem",
                      ml: "-0.125rem",
                      "&:hover": { color: "common.black" },
                      "&.Mui-disabled": { opacity: 0.6 },
                    }}
                  >
                    <Typography variant="subtitle3" color="inherit">
                      {inputDenom === "usd"
                        ? `${fromAmtNum > 0 ? formatAmount(fromAmtNum, 4) : "0"} ${from?.code ?? ""}`
                        : fromUsdText}
                    </Typography>
                    <SwapVertRoundedIcon sx={{ fontSize: "0.875rem", opacity: 0.85, display: "block" }} />
                  </ButtonBase>
                </Box>
                <TokenButton token={from} onClick={() => setPicker("from")} />
              </SpaceRow>
            </Panel>

            <Box sx={{ position: "relative", height: 0, display: "flex", justifyContent: "center", alignItems: "center", my: "-0.25rem" }}>
              <FlipButton onClick={flip} aria-label="Swap direction">
                <SwapVertRoundedIcon />
              </FlipButton>
            </Box>

            <Panel sx={{ py: "0.75rem", px: "1rem" }}>
              <SpaceRow>
                <Typography variant="subtitle1" color="grey.200">
                  Buy
                </Typography>
                <CompactTokenButton token={to} onClick={() => setPicker("to")} />
              </SpaceRow>
            </Panel>
          </Box>

          {/* Every / Over 2-column cards */}
          <Box sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: "0.625rem" }}>
            <Panel sx={{ py: "0.875rem", px: "1rem", gap: "0.625rem" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.3125rem" }}>
                <Typography variant="subtitle3" color="grey.200">
                  Every
                </Typography>
                <Tooltip title="How often each recurring swap order executes." arrow placement="top">
                  <InfoOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200" }} />
                </Tooltip>
              </Box>
              <SpaceRow sx={{ alignItems: "center" }}>
                <InputBase
                  placeholder="1"
                  value={dcaEvery}
                  inputProps={{ inputMode: "numeric", "aria-label": "DCA interval" }}
                  onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 999 && setDcaEvery(e.target.value)}
                  sx={{
                    flex: 1,
                    minWidth: "2rem",
                    fontSize: "1.625rem",
                    fontWeight: 700,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                    "& input": { p: 0 },
                  }}
                />
                <ButtonBase
                  onClick={(e) => setDcaUnitAnchor(e.currentTarget)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    px: "0.625rem",
                    py: "0.3125rem",
                    borderRadius: "999rem",
                    backgroundColor: "overlay.white08",
                    border: "0.0625rem solid",
                    borderColor: "overlay.white08",
                    color: "common.black",
                    fontSize: "0.8125rem",
                    fontWeight: 600,
                    flexShrink: 0,
                    "&:hover": { backgroundColor: "overlay.white16" },
                  }}
                >
                  {dcaUnit}
                  <KeyboardArrowDown sx={{ fontSize: "1rem", color: "grey.200" }} />
                </ButtonBase>
              </SpaceRow>
            </Panel>

            <Panel sx={{ py: "0.875rem", px: "1rem", gap: "0.625rem" }}>
              <Typography variant="subtitle3" color="grey.200">
                Over
              </Typography>
              <Box sx={{ display: "flex", alignItems: "baseline", gap: "0.5rem" }}>
                <InputBase
                  placeholder="2"
                  value={orderCount}
                  inputProps={{ inputMode: "numeric", "aria-label": "Number of orders" }}
                  onChange={(e) => /^\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 365 && setOrderCount(e.target.value)}
                  sx={{
                    width: "3.5rem",
                    fontSize: "1.625rem",
                    fontWeight: 700,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                    "& input": { p: 0 },
                  }}
                />
                <Typography variant="subtitle2" color="grey.200" sx={{ fontWeight: 500 }}>
                  Orders
                </Typography>
              </Box>
            </Panel>
          </Box>

          {/* Optional USD Price Range */}
          {!showPriceRange ? (
            <Box
              sx={{
                pt: "0.375rem",
                borderTop: "0.0625rem solid",
                borderColor: "overlay.white08",
              }}
            >
              <ButtonBase
                onClick={() => setShowPriceRange(true)}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.375rem",
                  py: "0.25rem",
                  fontSize: "0.875rem",
                  fontWeight: 600,
                  color: "common.black",
                  "&:hover": { opacity: 0.85 },
                }}
              >
                <AddRoundedIcon sx={{ fontSize: "1.125rem" }} />
                Add price range
              </ButtonBase>
            </Box>
          ) : (
            <Panel sx={{ py: "0.875rem", px: "1rem", gap: "0.625rem" }}>
              <SpaceRow>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.3125rem" }}>
                  <Typography variant="subtitle3" color="grey.200">
                    USD Price Range (Optional)
                  </Typography>
                  <Tooltip title="Only execute DCA orders while the bought token's oracle price is within this range." arrow placement="top">
                    <InfoOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200" }} />
                  </Tooltip>
                </Box>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                  {dcaRangeTok && <TokenLogo code={dcaRangeTok.code} issuer={dcaRangeTok.issuer} size="1.125rem" />}
                  <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
                    {dcaRangeTok?.code ?? "Token"}
                  </Typography>
                  <IconButton
                    size="small"
                    aria-label="Remove price range"
                    onClick={() => {
                      setShowPriceRange(false);
                      setDcaMinPrice("");
                      setDcaMaxPrice("");
                    }}
                    sx={{ p: "0.125rem", color: "grey.200", "&:hover": { color: "common.black" } }}
                  >
                    <CloseRoundedIcon sx={{ fontSize: "1.0625rem" }} />
                  </IconButton>
                </Box>
              </SpaceRow>

              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                {[
                  { label: "Min USD price", value: dcaMinPrice, set: setDcaMinPrice },
                  { label: "Max USD price", value: dcaMaxPrice, set: setDcaMaxPrice },
                ].map((field, idx) => (
                  <Box key={field.label} sx={{ display: "contents" }}>
                    {idx === 1 && (
                      <Typography sx={{ fontSize: "0.9375rem", color: "grey.200", flexShrink: 0 }}>-</Typography>
                    )}
                    <Box
                      sx={(t) => ({
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: "0.1875rem",
                        height: "2.625rem",
                        px: "0.75rem",
                        borderRadius: "0.625rem",
                        backgroundColor: t.palette.mode === "dark" ? "rgba(0, 0, 0, 0.28)" : t.palette.background.paper,
                        border: `0.0625rem solid ${t.palette.overlay.white08}`,
                      })}
                    >
                      <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "grey.200" }}>$</Typography>
                      <InputBase
                        placeholder="0.00"
                        value={field.value}
                        inputProps={{ inputMode: "decimal", "aria-label": field.label }}
                        onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && field.set(e.target.value)}
                        sx={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: "0.9375rem",
                          fontWeight: 600,
                          color: "common.black",
                          fontVariantNumeric: "tabular-nums",
                          "& input": { p: 0 },
                        }}
                      />
                    </Box>
                  </Box>
                ))}
              </Box>
            </Panel>
          )}

          {/* Per-order & duration summary strip */}
          {from && (
            <Box
              sx={(t) => ({
                px: "0.875rem",
                py: "0.6875rem",
                borderRadius: "0.75rem",
                border: `0.0625rem solid ${t.palette.mode === "dark" ? t.palette.surfaceBg.softInsetStrong : t.palette.border.main600}`,
                backgroundColor: "transparent",
              })}
            >
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                <Box component="span" sx={{ fontWeight: 700, color: "common.black" }}>
                  {perOrderIn > 0 ? `${formatAmount(perOrderIn, 2)} ${from.code}` : `0 ${from.code}`}
                </Box>
                {perOrderUsd != null && perOrderIn > 0 ? ` (≈ ${formatUsd(perOrderUsd)})` : ""} per order · runs for{" "}
                {fmtDuration(dcaTotalSec)}
              </Typography>
            </Box>
          )}
        </>
      )}

      <MainButton variant="solid" color="primary" fullWidth disabled={disabled} onClick={submitOrder}>
        {cta}
      </MainButton>

      {/* Custom % Swap Amount Popover */}
      <Popover
        open={Boolean(pctAnchor)}
        anchorEl={pctAnchor}
        onClose={() => setPctAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: (t) => ({
              mt: "0.5rem",
              width: "16.5rem",
              p: "1rem",
              borderRadius: "1rem",
              backgroundColor: t.palette.mode === "dark" ? MODAL.bg : t.palette.background.paper,
              backgroundImage: "none",
              border: `0.0625rem solid ${t.palette.mode === "dark" ? MODAL.border : t.palette.border.main600}`,
              boxShadow: `0 0.75rem 2.25rem ${t.palette.shadow.heavy}`,
              display: "flex",
              flexDirection: "column",
              gap: "0.875rem",
            }),
          },
        }}
      >
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
          Swap Amount
        </Typography>
        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
            height: "2.875rem",
            px: "0.875rem",
            borderRadius: "0.75rem",
            backgroundColor: t.palette.mode === "dark" ? "rgba(0, 0, 0, 0.3)" : t.palette.grey[400],
            border: `0.0625rem solid ${t.palette.mode === "dark" ? MODAL.border : t.palette.border.main600}`,
            "&:focus-within": { borderColor: t.palette.primary.main },
          })}
        >
          <InputBase
            autoFocus
            placeholder="0.00"
            value={customPct}
            inputProps={{ inputMode: "decimal", "aria-label": "Percentage of balance" }}
            onChange={(e) => {
              const v = e.target.value;
              if (/^\d*\.?\d{0,2}$/.test(v) && Number(v || 0) <= 100) setCustomPct(v);
            }}
            sx={{
              flex: 1,
              fontSize: "1rem",
              fontWeight: 600,
              color: "common.black",
              fontVariantNumeric: "tabular-nums",
              "& input": { p: 0 },
            }}
          />
          <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "primary.main" }}>%</Typography>
        </Box>
        <Box sx={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setCustomPct("");
              setAmount("");
            }}
            sx={{ borderRadius: "999rem", px: "0.875rem", textTransform: "none", fontWeight: 600 }}
          >
            Reset
          </Button>
          <Button
            size="small"
            variant="solid"
            color="primary"
            disabled={!(Number(customPct || 0) > 0 && Number(customPct || 0) <= 100)}
            onClick={() => {
              applySpendPct(Number(customPct));
              setPctAnchor(null);
            }}
            sx={{ borderRadius: "999rem", px: "1rem", textTransform: "none", fontWeight: 600 }}
          >
            Apply
          </Button>
        </Box>
      </Popover>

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
        open={picker !== null}
        onClose={() => setPicker(null)}
        tokens={tokens}
        selected={picker === "from" ? fromC : toC}
        onSelect={(t) => {
          seededKeyRef.current = null;
          setActivationPrice("");
          setDcaMinPrice("");
          setDcaMaxPrice("");
          if (picker === "from") {
            if (t.contract === toC) setToC(fromC);
            setFromC(t.contract);
          } else {
            if (t.contract === fromC) setFromC(toC);
            setToC(t.contract);
          }
        }}
      />
      <LimitSlippageDialog
        open={slipDialogOpen}
        onClose={() => setSlipDialogOpen(false)}
        mode={limitSlipMode}
        customValue={limitCustomSlip}
        autoPct={needsSlipBuffer ? 1.5 : 0}
        onSelectAuto={() => {
          setLimitSlipMode("auto");
          setLimitCustomSlip("");
        }}
        onSelectCustom={(val) => {
          setLimitSlipMode("custom");
          setLimitCustomSlip(val);
        }}
      />
      <TxDialog open={flow.open} title={flow.title} steps={flow.steps} error={flow.error} onClose={flow.close} />
    </Box>
  );
}
