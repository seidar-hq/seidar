"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Slider from "@mui/material/Slider";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled, useTheme } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import { glassMenuPaperSx } from "@/components/wallet/WalletParts";
import { DetailRows, type DetailRow } from "@/components/earn/ActionCard";
import { pushNote } from "@/components/layout/NotificationButton";
import Shimmer from "@/components/common/Shimmer";
import Tabs, { GHOST_VARIANT, UNDERLINE_VARIANT } from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import TokenSelectDialog, { type SwapToken } from "@/components/swap/TokenSelectDialog";
import { fromBase, useSwapQuote, useTrustline } from "@/components/swap/useSwapQuote";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, hasTrustline } from "@/lib/payment";
import { TxError, TxPending, postJson, readableError, refreshAfterTx, runBuilt, signAndSend, toBase, type TxStep } from "@/lib/tx";
import { WatchOnlyError } from "@/lib/wallets";
import { invalidateShared } from "@/lib/useShared";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import { fmtPx, type PerpsAccount, type PerpsMarket } from "./usePerps";

export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_CONTRACT = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const LONG_ACCENT = "#00C46B";
const SHORT_ACCENT = "#E5484D";

export const cardSx = {
  display: "flex",
  flexDirection: "column",
  gap: "1rem",
  p: "1.25rem",
  borderRadius: "1.5rem",
  backgroundColor: "surfaceBg.section",
  border: (t: { palette: { border: { main1000: string } } }) => `1px solid ${t.palette.border.main1000}`,
} as const;

/** Zenex build + sign + submit, with the TxDialog state; refreshes the account afterwards. */
export function usePerpsTx(marketId?: string | null) {
  const { activeWallet } = useWallet();
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({ open: false, title: "", steps: [], error: null });
  const run = async (title: string, body: Record<string, unknown>) => {
    if (!activeWallet) return false;
    setTx({ open: true, title, steps: [{ key: "s0", label: title, status: "building" }], error: null });
    try {
      const payload = { ...body, ...(marketId ? { market: marketId } : {}), from: activeWallet.address };
      const r = await runBuilt("/api/zenex/build", payload, activeWallet, (steps) => setTx((t) => ({ ...t, steps })));
      // Keepers fill within seconds; refresh twice so the fill shows up.
      invalidateShared(`zenex:acct:${activeWallet.address}`);
      setTimeout(() => invalidateShared(`zenex:acct:${activeWallet.address}`), 8_000);
      return !r.unsigned;
    } catch (e) {
      setTx((t) => ({ ...t, error: e instanceof Error ? e.message : String(e) }));
      return false;
    }
  };
  const dialog = <TxDialog open={tx.open} title={tx.title} steps={tx.steps} error={tx.error} onClose={() => setTx((t) => ({ ...t, open: false }))} />;
  return { run, dialog };
}

export function useUsdcBalance() {
  const { activeWallet } = useWallet();
  const { byAddress } = useBalances(activeWallet ? [activeWallet.address] : []);
  return activeWallet ? (byAddress[activeWallet.address]?.tokens.find((t) => t.code === "USDC" && t.issuer === USDC_ISSUER)?.amount ?? 0) : 0;
}

// ---------- Swap-matched Amount panel primitives ----------

const SellPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "18px",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `0.0625rem solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

const SpaceRow = styled(Box)({ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" });

const AmountInput = styled(InputBase)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  fontSize: "1.75rem",
  fontWeight: 500,
  color: theme.palette.common.black,
  "& input": { padding: 0 },
  "& input::placeholder": { color: theme.palette.grey[200], opacity: 1 },
}));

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
}));

const SmallPill = styled(ButtonBase)(({ theme }) => ({
  padding: "0.25rem 0.5rem",
  borderRadius: "999rem",
  backgroundColor: theme.palette.overlay.white05,
  color: theme.palette.grey[200],
  fontSize: "0.75rem",
  "&:hover": { color: theme.palette.common.black },
}));

function WalletGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const boxSx = {
  borderRadius: "18px",
  backgroundColor: "surfaceBg.softInset",
  border: (t: { palette: { surfaceBg: { softInsetStrong: string } } }) => `0.0625rem solid ${t.palette.surfaceBg.softInsetStrong}`,
  p: "0.75rem 1rem",
  display: "flex",
  flexDirection: "column",
  gap: "0.375rem",
} as const;

function NumInput({ value, onChange, label, placeholder = "0.00" }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  return (
    <InputBase
      value={value}
      placeholder={placeholder}
      onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
      inputProps={{ inputMode: "decimal", "aria-label": label }}
      sx={{ flex: 1, minWidth: 0, fontSize: "1.25rem", fontWeight: 600, color: "common.black" }}
    />
  );
}

/** One-line TP/SL field: the placeholder names it, the unit sits on the right. */
function TpslInput({ value, onChange, label, unit, accent }: { value: string; onChange: (v: string) => void; label: string; unit: string; accent?: boolean }) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        height: "2.875rem",
        px: "0.875rem",
        borderRadius: "0.75rem",
        backgroundColor: "surfaceBg.softInset",
        border: (t) => `0.0625rem solid ${t.palette.surfaceBg.softInsetStrong}`,
        transition: "border-color 150ms",
        "&:focus-within": { borderColor: "primary.main" },
      }}
    >
      <InputBase
        value={value}
        placeholder={label}
        onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onChange(e.target.value)}
        inputProps={{ inputMode: "decimal", "aria-label": label }}
        sx={{ flex: 1, minWidth: 0, fontSize: "0.9375rem", fontWeight: 500, color: "common.black", "& input::placeholder": { color: "grey.200", opacity: 1 } }}
      />
      <Typography sx={{ fontSize: accent ? "0.9375rem" : "0.75rem", fontWeight: accent ? 600 : 400, color: accent ? "info.light" : "grey.200", flexShrink: 0 }}>{unit}</Typography>
    </Box>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        height: "1.875rem",
        px: "0.625rem",
        borderRadius: "999rem",
        fontSize: "0.75rem",
        color: active ? "sidebar.white" : "grey.200",
        backgroundColor: active ? "sidebar.primary" : "overlay.white04",
      }}
    >
      {children}
    </ButtonBase>
  );
}

const EXPIRIES = [
  { id: "1h", label: "1 hour", sec: 3600 },
  { id: "1d", label: "1 day", sec: 86400 },
  { id: "7d", label: "7 days", sec: 7 * 86400 },
  { id: "30d", label: "30 days", sec: 30 * 86400 },
] as const;
type ExpiryId = (typeof EXPIRIES)[number]["id"];

const trim = (v: number, dp: number) => (Number.isFinite(v) && v > 0 ? String(Number(v.toFixed(dp))) : "");

type OrderType = "market" | "limit" | "stop";
type BalanceEntry = { code?: string; issuer?: string | null; amount?: number };

async function fetchLiveUsdcBalance(address: string): Promise<number | null> {
  try {
    const res = await apiJson<{ tokens?: BalanceEntry[] }>(`/api/balances?address=${encodeURIComponent(address)}`, undefined, 15_000);
    const hit = (res?.tokens ?? []).find((t) => (t.code ?? "").toUpperCase() === "USDC" && (t.issuer ?? null) === USDC_ISSUER);
    return typeof hit?.amount === "number" && Number.isFinite(hit.amount) ? hit.amount : 0;
  } catch {
    return null;
  }
}

/** Subtle dot marks along the leverage track (matches Jupiter's dot-rail slider). */
function buildLevMarks(maxLev: number): { value: number }[] {
  const stops: number[] = [1.1];
  if (maxLev <= 10) {
    for (const v of [2, 5, 8, maxLev]) if (v > 1.1 && v <= maxLev && !stops.includes(v)) stops.push(v);
  } else if (maxLev <= 25) {
    for (const v of [5, 10, 15, 20, maxLev]) if (v <= maxLev && !stops.includes(v)) stops.push(v);
  } else {
    const step = Math.round(maxLev / 5);
    for (let i = 1; i <= 4; i++) stops.push(step * i);
    stops.push(maxLev);
  }
  return stops.map((value) => ({ value }));
}

export type PerpsSide = "long" | "short";

export default function OrderEntry({
  market,
  marketId,
  account,
  side: controlledSide,
  onSideChange,
}: {
  market: PerpsMarket | null;
  marketId?: string | null;
  account: PerpsAccount | null;
  side?: PerpsSide;
  onSideChange?: (next: PerpsSide) => void;
}) {
  const { isConnected, openConnectModal, activeWallet } = useWallet();
  const me = activeWallet?.address ?? null;
  const { byAddress, refreshing: balRefreshing } = useBalances(me ? [me] : []);
  const balBusy = !!me && ((byAddress[me]?.loading ?? true) || balRefreshing);
  const usdcBal = me ? (byAddress[me]?.tokens.find((t) => t.code === "USDC" && t.issuer === USDC_ISSUER)?.amount ?? 0) : 0;
  const swapTokens = useSwapTokens(me);

  const [internalSide, setInternalSide] = useState<PerpsSide>(controlledSide ?? "long");
  const side = controlledSide ?? internalSide;
  const setSide = (next: PerpsSide) => {
    setInternalSide(next);
    onSideChange?.(next);
  };
  const [type, setType] = useState<OrderType>("market");
  const [amountStr, setAmountStr] = useState("");
  const [payContract, setPayContract] = useState<string>(market?.market.collateral || USDC_CONTRACT);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lev, setLev] = useState(5);
  const [levStr, setLevStr] = useState("5");
  const [trigger, setTrigger] = useState("");
  const [slip, setSlip] = useState(50);
  /** Custom max slippage in percent; empty while a preset chip is chosen. */
  const [slipCustom, setSlipCustom] = useState("");
  const [slipEdit, setSlipEdit] = useState(false);
  const [expiry, setExpiry] = useState<ExpiryId>("7d");
  const [tpsl, setTpsl] = useState(false);
  // Each TP/SL row is a price and a $ amount; whichever was typed last is the source, the other follows.
  const [tpPrice, setTpPrice] = useState("");
  const [tpGain, setTpGain] = useState("");
  const [tpSrc, setTpSrc] = useState<"price" | "usd">("price");
  const [slPrice, setSlPrice] = useState("");
  const [slLoss, setSlLoss] = useState("");
  const [slSrc, setSlSrc] = useState<"price" | "usd">("price");
  const [expiryAnchor, setExpiryAnchor] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({ open: false, title: "", steps: [], error: null });
  const theme = useTheme();

  const L = market?.limits;
  const maxLev = Math.max(2, L?.maxLeverage ?? 50);
  const isLong = side === "long";
  const accent = isLong ? LONG_ACCENT : SHORT_ACCENT;
  const baseCode = (market?.market.symbol?.split("/")[0] || "XLM").toUpperCase();
  const mark = market?.price?.mid ?? 0;
  const entry = type !== "market" ? Number(trigger || 0) || mark : isLong ? (market?.price?.ask ?? 0) : (market?.price?.bid ?? 0);

  // Canonical USDC SwapToken (Zenex settlement collateral).
  const collateralContract = market?.market.collateral || USDC_CONTRACT;
  const usdcToken = useMemo<SwapToken>(() => {
    const found =
      swapTokens.find((t) => t.contract === collateralContract) ??
      swapTokens.find((t) => t.code.toUpperCase() === "USDC" && t.issuer === USDC_ISSUER);
    if (found) return found;
    return {
      code: "USDC",
      contract: collateralContract,
      decimals: market?.market.decimals ?? 7,
      name: "USD Coin",
      issuer: USDC_ISSUER,
      balance: usdcBal,
      usd: usdcBal,
      price: 1,
    };
  }, [swapTokens, collateralContract, market?.market.decimals, usdcBal]);

  const pickerTokens = useMemo(() => {
    if (swapTokens.some((t) => t.contract === usdcToken.contract)) return swapTokens;
    return [usdcToken, ...swapTokens];
  }, [swapTokens, usdcToken]);

  const payToken = useMemo(() => pickerTokens.find((t) => t.contract === payContract) ?? usdcToken, [pickerTokens, payContract, usdcToken]);
  const needsSwap = payToken.contract !== usdcToken.contract;

  const amountNum = Number(amountStr || 0);
  const swapSlipPct = Math.max(0.1, Math.min(10, slip / 100));
  const quoteInputBase = useMemo(() => {
    if (!needsSwap || !(amountNum > 0)) return null;
    return toBase(amountStr, payToken.decimals);
  }, [needsSwap, amountNum, amountStr, payToken.decimals]);

  const { quote, quoteError, quoting } = useSwapQuote(needsSwap ? payToken : null, needsSwap ? usdcToken : null, quoteInputBase, swapSlipPct);
  const { trust: usdcTrust } = useTrustline(me, needsSwap ? usdcToken : null);

  useEffect(() => {
    if (lev > maxLev) setLev(maxLev);
  }, [lev, maxLev]);

  useEffect(() => {
    setLevStr(String(lev));
  }, [lev]);

  /** Parse a typed leverage, clamp it to [1.1, maxLev] and round to the slider's step. */
  const applyLevInput = (raw: string) => {
    setLevStr(raw);
    const n = Number(raw);
    if (!raw || !Number.isFinite(n) || n <= 0) return;
    setLev(Math.max(1.1, Math.min(maxLev, Math.round(n * 10) / 10)));
  };

  const execFee = L?.execFee ?? 0;
  const orders = 1 + (tpsl && (tpSrc === "price" ? tpPrice : tpGain) ? 1 : 0) + (tpsl && (slSrc === "price" ? slPrice : slLoss) ? 1 : 0);

  // Spendable balance for the selected pay token.
  const payBalance = !needsSwap ? usdcBal : payToken.balance;
  const spendableMax = !needsSwap
    ? Math.max(0, Number((usdcBal - execFee * orders).toFixed(4)))
    : payToken.code === "XLM" && !payToken.issuer
      ? Math.max(0, Number((payBalance - 2).toFixed(7)))
      : payBalance;
  const insufficient = isConnected && amountNum > 0 && (!needsSwap ? amountNum + execFee * orders > usdcBal + 1e-9 : amountNum > spendableMax + 1e-6);

  // Effective USDC margin posted to Zenex: direct USDC amount, or quoted swap output minus keeper fees.
  const quotedUsdcOut = needsSwap && quote ? fromBase(quote.amountOut, usdcToken.decimals) : 0;
  const m = !needsSwap ? amountNum : Math.max(0, quotedUsdcOut - execFee * orders);
  const notional = m * lev;

  const inputUsd = needsSwap
    ? (quote?.amountInUsd ?? (payToken.price != null && amountNum > 0 ? amountNum * payToken.price : null))
    : amountNum > 0
      ? amountNum
      : null;

  const mm = L?.maintenanceMargin ?? 0;
  // Liquidation where equity meets maintenance (fees and accruals left out of the estimate).
  const liq = entry > 0 && notional > 0 ? (isLong ? entry * (1 + mm - m / notional) : entry * (1 - mm + m / notional)) : null;
  const longDominant = (market?.openInterest.long ?? 0) >= (market?.openInterest.short ?? 0);
  const feeRate = L ? ((isLong ? longDominant : !longDominant) ? L.feeDominant : L.feeNonDominant) : 0;
  const impact = L && L.impactScalar > 0 ? Math.min(notional * L.maxImpactRate, (notional * notional) / L.impactScalar) : 0;
  const tradeFee = notional * feeRate + impact;
  const existing = account?.positions.find((p) => p.side === side);
  const pnlAt = (px: number) => (entry > 0 && notional > 0 ? ((isLong ? px - entry : entry - px) / entry) * notional : 0);
  /** The price at which the position's PnL is `pnl` (USD). */
  const priceAt = (pnl: number) => (entry > 0 && notional > 0 ? entry * (1 + ((isLong ? 1 : -1) * pnl) / notional) : 0);
  const pxText = (v: number) => (v > 0 ? fmtPx(v) : "");
  const tp = tpSrc === "price" ? tpPrice : tpGain ? pxText(priceAt(Number(tpGain))) : "";
  const sl = slSrc === "price" ? slPrice : slLoss ? pxText(priceAt(-Number(slLoss))) : "";
  const tpN = Number(tp || 0);
  const slN = Number(sl || 0);
  const tpGainShown = tpSrc === "usd" ? tpGain : tpN > 0 && pnlAt(tpN) > 0 ? trim(pnlAt(tpN), 2) : "";
  const slLossShown = slSrc === "usd" ? slLoss : slN > 0 && pnlAt(slN) < 0 ? trim(-pnlAt(slN), 2) : "";
  const levMarks = useMemo(() => buildLevMarks(maxLev), [maxLev]);

  const blocker = useMemo(() => {
    if (!market) return "Loading market…";
    if (market.market.status !== 0) return `Market ${market.market.statusLabel.toLowerCase()}`;
    if (type !== "market" && !(Number(trigger) > 0)) return `Enter a ${type} price`;
    if (!(amountNum > 0)) return "Enter an amount";
    if (!needsSwap && amountNum + execFee * orders > usdcBal + 1e-9) return "Insufficient USDC";
    if (needsSwap && amountNum > spendableMax + 1e-6) return `Insufficient ${payToken.code}`;
    if (needsSwap && quoting && !quote) return "Finding best swap route…";
    if (needsSwap && quoteError && !quote) return quoteError;
    if (needsSwap && !quote) return "No swap route found";
    if (L && m < L.minOrderMargin) return `Min margin ${L.minOrderMargin} USDC`;
    if (L && notional < L.minOrderNotional) return `Min size ${L.minOrderNotional} USDC`;
    if (L && L.maxPositionNotional > 0 && notional + (existing?.notional ?? 0) > L.maxPositionNotional + 1e-9) return `Max position ${L.maxPositionNotional} USDC`;
    if (lev > maxLev) return `Max leverage ${maxLev}x`;
    if (type === "market" && slipCustom && !(Number(slipCustom) >= 0.05 && Number(slipCustom) <= 10)) return "Slippage must be 0.05% to 10%";
    if (tpsl && tp && (isLong ? tpN <= entry : tpN >= entry)) return `Take profit must be ${isLong ? "above" : "below"} entry`;
    if (tpsl && sl && (isLong ? slN >= entry : slN <= entry)) return `Stop loss must be ${isLong ? "below" : "above"} entry`;
    if (tpsl && sl && liq != null && (isLong ? slN <= liq : slN >= liq)) return "Stop loss is past liquidation";
    return null;
  }, [
    market,
    type,
    trigger,
    amountNum,
    needsSwap,
    execFee,
    orders,
    usdcBal,
    spendableMax,
    payToken.code,
    quoting,
    quote,
    quoteError,
    L,
    m,
    notional,
    existing,
    lev,
    maxLev,
    slipCustom,
    tpsl,
    tp,
    sl,
    isLong,
    tpN,
    slN,
    entry,
    liq,
  ]);

  const resetForm = () => {
    setAmountStr("");
    setTpPrice("");
    setTpGain("");
    setSlPrice("");
    setSlLoss("");
  };

  const submit = async () => {
    if (!activeWallet || !(amountNum > 0)) return;
    setBusy(true);
    try {
      const orderPayload = (marginUsdc: number, notionalUsdc: number) => ({
        from: activeWallet.address,
        market: marketId ?? market?.market.id ?? undefined,
        action: `open-${type}`,
        side,
        margin: marginUsdc.toFixed(7),
        notional: notionalUsdc.toFixed(7),
        triggerPrice: type !== "market" ? trigger : undefined,
        slippageBps: slip,
        expirySec: EXPIRIES.find((e) => e.id === expiry)?.sec,
        tp: tpsl && tp ? tp : undefined,
        sl: tpsl && sl ? sl : undefined,
      });

      // 1. Direct USDC open (single transaction, incl. TP/SL via Zenex router multicall).
      if (!needsSwap) {
        const label = `${type === "market" ? "Market" : type === "limit" ? "Limit" : "Stop"} ${side} ${formatAmount(notional, 2)} USDC`;
        setTx({ open: true, title: label, steps: [{ key: "s0", label, status: "building" }], error: null });
        const r = await runBuilt("/api/zenex/build", orderPayload(m, notional), activeWallet, (steps) => setTx((t) => ({ ...t, steps })));
        invalidateShared(`zenex:acct:${activeWallet.address}`);
        setTimeout(() => invalidateShared(`zenex:acct:${activeWallet.address}`), 8_000);
        if (!r.unsigned) resetForm();
        return;
      }

      // 2. Any-token Swap -> Open Perp (2 sequential txs until seidar-zap contract is deployed on mainnet).
      if (!quote) return;
      const steps: TxStep[] = [];
      const emit = (err: string | null = null) => setTx((t) => ({ ...t, steps: steps.map((s) => ({ ...s })), error: err }));

      const needUsdcTrust =
        usdcTrust === false || (usdcTrust === null && (await hasTrustline(activeWallet.address, "USDC", USDC_ISSUER)) === false);

      if (needUsdcTrust) {
        steps.push({ key: "trust", label: "Add USDC trustline", status: "queued" });
      }
      steps.push(
        { key: "swap", label: `Swap ${amountStr} ${payToken.code} → ~${formatAmount(quotedUsdcOut, 2)} USDC`, status: "queued" },
        { key: "open", label: `${type === "market" ? "Open" : `Place ${type}`} ${side} ${formatAmount(notional, 2)} USDC`, status: "queued" },
      );
      setTx({ open: true, title: `Swap ${payToken.code} & ${isLong ? "Long" : "Short"} ${baseCode}`, steps: steps.map((s) => ({ ...s })), error: null });

      const runOne = async (step: TxStep, buildXdr: () => Promise<string>, kind: string, protocol: string) => {
        step.status = "building";
        emit();
        const xdr = await buildXdr();
        step.xdr = xdr;
        const r = await signAndSend(
          xdr,
          activeWallet,
          (s) => {
            step.status = s;
            emit();
          },
          { kind, protocol },
        );
        step.hash = r.hash;
        step.status = "done";
        emit();
      };

      try {
        if (needUsdcTrust) {
          const st = steps.find((s) => s.key === "trust")!;
          await runOne(st, () => buildTrustline(activeWallet.address, "USDC", USDC_ISSUER), "trustline", "stellar");
        }

        const balBefore = await fetchLiveUsdcBalance(activeWallet.address);
        const swapStep = steps.find((s) => s.key === "swap")!;
        await runOne(
          swapStep,
          async () => {
            const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", {
              quote,
              from: activeWallet.address,
            });
            if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build swap transaction.");
            return b.xdr;
          },
          "swap",
          quote.provider ?? "soroswap",
        );

        // Measure exact USDC received from swap (falling back to min quoted output).
        const balAfter = await fetchLiveUsdcBalance(activeWallet.address);
        const delta = balBefore != null && balAfter != null && balAfter > balBefore ? balAfter - balBefore : null;
        const minQuoted = fromBase(quote.otherAmountThreshold || quote.amountOut, usdcToken.decimals);
        const receivedUsdc = delta != null && delta > 0 ? delta : minQuoted;
        let actualMargin = Math.max(0, receivedUsdc - execFee * orders);
        let actualNotional = actualMargin * lev;

        // Guard against positive swap slippage pushing notional past Zenex's max position cap.
        if (L && L.maxPositionNotional > 0) {
          const maxCap = Math.max(0, L.maxPositionNotional - (existing?.notional ?? 0) - 0.01);
          if (actualNotional > maxCap) {
            actualNotional = maxCap;
            actualMargin = actualNotional / lev;
          }
        }
        if (L && actualMargin < L.minOrderMargin) {
          throw new Error(`Swap received ${formatAmount(receivedUsdc, 2)} USDC, below the ${L.minOrderMargin} USDC minimum margin after keeper fee.`);
        }

        const openStep = steps.find((s) => s.key === "open")!;
        openStep.label = `${type === "market" ? "Open" : `Place ${type}`} ${side} ${formatAmount(actualNotional, 2)} USDC`;
        await runOne(
          openStep,
          async () => {
            const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/zenex/build", orderPayload(actualMargin, actualNotional));
            if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build Zenex order.");
            return b.xdr;
          },
          "perps",
          "zenex",
        );

        refreshAfterTx(activeWallet.address, "perps");
        invalidateShared(`zenex:acct:${activeWallet.address}`);
        setTimeout(() => invalidateShared(`zenex:acct:${activeWallet.address}`), 8_000);
        void pushNote(activeWallet.address, `Swapped ${amountStr} ${payToken.code} and placed ${side} ${baseCode} order.`);
        resetForm();
      } catch (e) {
        const cur = steps.find((s) => s.status !== "done" && s.status !== "queued") ?? steps.find((s) => s.status === "queued");
        if (e instanceof WatchOnlyError) {
          if (cur) cur.status = "unsigned";
          emit();
          return;
        }
        if (e instanceof TxPending) {
          if (cur) {
            cur.status = "submitted";
            cur.hash = e.hash;
          }
          emit();
          refreshAfterTx(activeWallet.address, "perps");
          return;
        }
        const msg = e instanceof TxError ? e.message : readableError(e);
        if (cur) {
          cur.status = "failed";
          cur.error = msg;
          if (e instanceof TxError && e.hash) cur.hash = e.hash;
        }
        emit(msg);
      }
    } catch (e) {
      setTx((t) => ({ ...t, error: readableError(e) }));
    } finally {
      setBusy(false);
    }
  };

  const details: DetailRow[] = [
    ...(type !== "market"
      ? [{ label: type === "limit" ? "Limit price" : "Stop price", value: entry > 0 ? `$${fmtPx(entry)}` : "—" }]
      : []),
    { label: "Liquidation price (est.)", value: liq != null && liq > 0 ? `$${fmtPx(liq)}` : "—", color: "orange.main" },
    { label: "Trading fee (est.)", value: notional > 0 ? `${formatUsd(tradeFee)} (${(feeRate * 100).toFixed(3)}% + impact)` : "—" },
    { label: `Keeper fee${orders > 1 ? ` x${orders}` : ""}`, value: `${formatAmount(execFee * orders, 2)} USDC` },
    {
      label: "You pay",
      value: amountNum > 0 ? (!needsSwap ? `${formatAmount(m + execFee * orders, 4)} USDC` : `${formatAmount(amountNum, 4)} ${payToken.code}`) : "—",
    },
  ];

  const ctaLabel = !isConnected
    ? "Connect wallet"
    : (blocker ?? `${needsSwap ? "Swap & " : ""}${type === "market" ? "Open" : `Place ${type}`} ${side}`);

  return (
    <Box sx={cardSx}>
      {/* Long / Short Ghost Tabs (matches Token page Buy / Sell design, retaining Long=green / Short=red) */}
      <Tabs
        tabs={[
          { id: "long", label: "Long", padding: "8px 12px" },
          { id: "short", label: "Short", padding: "8px 12px" },
        ]}
        activeTab={side}
        setActiveTab={(id) => setSide(id as "long" | "short")}
        isPathProvided={false}
        fullWidth={false}
        variant={GHOST_VARIANT}
        color={accent}
      />

      {/* Market | Limit | Stop spread evenly across full width */}
      <Box sx={{ mt: "-0.375rem" }}>
        <Tabs
          tabs={[
            { id: "market", label: "Market", padding: "0 0.75rem" },
            { id: "limit", label: "Limit", padding: "0 0.75rem" },
            { id: "stop", label: "Stop", padding: "0 0.75rem" },
          ]}
          activeTab={type}
          setActiveTab={(id) => setType(id as OrderType)}
          isPathProvided={false}
          fullWidth
          variant={UNDERLINE_VARIANT}
          color={accent}
        />
      </Box>

      {/* Limit / Stop price + expiry */}
      {type !== "market" && (
        <Box sx={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.5rem" }}>
          <Box sx={boxSx}>
            <Box sx={{ display: "flex", justifyContent: "space-between" }}>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>{type === "limit" ? "Limit price" : "Stop price"}</Typography>
              {mark > 0 && (
                <ButtonBase onClick={() => setTrigger(fmtPx(mark))} sx={{ fontSize: "0.75rem", color: "primary.main" }}>
                  Mark {fmtPx(mark)}
                </ButtonBase>
              )}
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <NumInput value={trigger} onChange={setTrigger} label={type === "limit" ? "Limit price" : "Stop price"} />
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>USD</Typography>
            </Box>
          </Box>
          <Box sx={{ ...boxSx, minWidth: "7.5rem" }}>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Expires in</Typography>
            <ButtonBase
              onClick={(e) => setExpiryAnchor(e.currentTarget)}
              aria-label="Expires in"
              aria-haspopup="listbox"
              aria-expanded={!!expiryAnchor}
              sx={{ justifyContent: "space-between", gap: "0.25rem", borderRadius: "0.5rem", fontSize: "1rem", fontWeight: 600, color: "common.black" }}
            >
              {EXPIRIES.find((e) => e.id === expiry)?.label}
              <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.25rem", color: "grey.200", transform: expiryAnchor ? "rotate(180deg)" : "none", transition: "transform 150ms" }} />
            </ButtonBase>
            <Menu
              anchorEl={expiryAnchor}
              open={!!expiryAnchor}
              onClose={() => setExpiryAnchor(null)}
              anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
              transformOrigin={{ vertical: "top", horizontal: "right" }}
              slotProps={{
                paper: { elevation: 0, sx: glassMenuPaperSx(theme, "10rem") },
                list: { sx: { p: "0.5rem", display: "flex", flexDirection: "column", gap: "0.25rem" } },
              }}
            >
              {EXPIRIES.map((e) => (
                <MenuItem
                  key={e.id}
                  selected={e.id === expiry}
                  onClick={() => {
                    setExpiry(e.id);
                    setExpiryAnchor(null);
                  }}
                  sx={{ borderRadius: "0.75rem", py: "0.625rem", gap: "0.75rem", justifyContent: "space-between", fontSize: "0.9375rem", color: "common.black" }}
                >
                  {e.label}
                  {e.id === expiry && <CheckRoundedIcon sx={{ fontSize: "1.125rem", color: "primary.main" }} />}
                </MenuItem>
              ))}
            </Menu>
          </Box>
        </Box>
      )}

      {/* Amount panel — matches the Sell panel on SwapWidget (MAX only, no HALF) */}
      <SellPanel>
        <SpaceRow>
          <Typography variant="subtitle1" color="grey.200">
            Amount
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
                  {formatAmount(payBalance, payBalance > 0 && payBalance < 1 ? 4 : 2)}
                </Shimmer>
              </Box>
            </Box>
            {spendableMax > 0 && (
              <SmallPill
                onClick={() => setAmountStr(trim(spendableMax, 4))}
                sx={{
                  color: "primary.main",
                  fontWeight: 600,
                  fontSize: "0.75rem",
                  lineHeight: 1,
                  height: "1.375rem",
                  px: "0.4375rem",
                  py: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                MAX
              </SmallPill>
            )}
          </Box>
        </SpaceRow>

        <SpaceRow sx={{ alignItems: "center" }}>
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
            <AmountInput
              placeholder="0"
              value={amountStr}
              inputProps={{ inputMode: "decimal", "aria-label": "Amount" }}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmountStr(e.target.value)}
            />
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", minHeight: "1.125rem" }}>
              <Typography variant="subtitle3" color={insufficient ? "error.main" : "grey.200"}>
                {inputUsd != null ? formatUsd(inputUsd) : "$0.00"}
              </Typography>
              {needsSwap && amountNum > 0 && (
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                  {quoting && <CircularProgress size={10} sx={{ color: "grey.200" }} />}
                  {(quote || (quoteError && !quoting)) && (
                    <Typography variant="subtitle3" color={quoteError && !quote ? "error.main" : "grey.200"}>
                      {quote ? formatAmount(quotedUsdcOut, 2) + " USDC" : quoteError}
                    </Typography>
                  )}
                </Box>
              )}
            </Box>
          </Box>

          <TokenPill onClick={() => setPickerOpen(true)} aria-label={`Select token (${payToken.code})`}>
            <TokenLogo code={payToken.code} issuer={payToken.issuer} contract={payToken.contract} size="2rem" />
            <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
              {payToken.code}
            </Typography>
            <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.0625rem", color: "grey.200" }} />
          </TokenPill>
        </SpaceRow>
      </SellPanel>

      {/* Leverage header + dot-marked ring slider; the value on the right is editable */}
      <Box>
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: "0.125rem" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Leverage</Typography>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "0.125rem",
              width: "4.5rem",
              height: "1.875rem",
              px: "0.625rem",
              borderRadius: "999rem",
              backgroundColor: "overlay.white04",
              border: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
              "&:focus-within": { borderColor: "primary.main" },
            }}
          >
            <InputBase
              value={levStr}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && applyLevInput(e.target.value)}
              onBlur={() => setLevStr(String(lev))}
              inputProps={{ inputMode: "decimal", "aria-label": "Leverage", style: { textAlign: "right", padding: 0 } }}
              sx={{ flex: 1, minWidth: 0, fontSize: "0.9375rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}
            />
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>x</Typography>
          </Box>
        </Box>
        <Box sx={{ px: "0.25rem", py: "0.25rem" }}>
          <Slider
            value={lev}
            min={1.1}
            max={maxLev}
            step={0.1}
            marks={levMarks}
            onChange={(_, v) => setLev(v as number)}
            aria-label="Leverage"
            sx={{
              color: accent,
              height: 4,
              py: "0.625rem",
              "& .MuiSlider-rail": {
                height: 4,
                borderRadius: 999,
                backgroundColor: "rgba(255, 255, 255, 0.14)",
                opacity: 1,
              },
              "& .MuiSlider-track": {
                height: 4,
                borderRadius: 999,
                border: "none",
                backgroundColor: accent,
                transition: "none",
              },
              "& .MuiSlider-mark": {
                width: 7,
                height: 7,
                borderRadius: "50%",
                backgroundColor: "#2C2C2C",
                border: "1.5px solid #0F0F0F",
                transform: "translate(-50%, -50%)",
                top: "50%",
                opacity: 1,
              },
              "& .MuiSlider-markActive": {
                backgroundColor: accent,
                borderColor: accent,
                opacity: 1,
              },
              "& .MuiSlider-thumb": {
                width: 16,
                height: 16,
                backgroundColor: "#0F0F0F",
                border: `2.5px solid ${accent}`,
                boxShadow: "none",
                transition: "box-shadow 120ms ease",
                "&:before": { display: "none" },
                "&:hover, &.Mui-focusVisible": {
                  boxShadow: isLong ? "0 0 0 4px rgba(0, 196, 107, 0.22)" : "0 0 0 4px rgba(229, 72, 77, 0.22)",
                },
                "&.Mui-active": {
                  boxShadow: isLong ? "0 0 0 6px rgba(0, 196, 107, 0.28)" : "0 0 0 6px rgba(229, 72, 77, 0.28)",
                },
              },
            }}
          />
        </Box>
      </Box>

      {/* Max slippage: current value + edit toggle, presets revealed when editing */}
      {type === "market" && (
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Max slippage</Typography>
            <ButtonBase
              onClick={() => setSlipEdit((v) => !v)}
              aria-label="Edit max slippage"
              sx={{ gap: "0.375rem", fontSize: "0.8125rem", color: "common.black" }}
            >
              {slipCustom || (slip / 100).toFixed(1)}%
              <EditOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200" }} />
            </ButtonBase>
          </Box>
          {slipEdit && (
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", justifyContent: "flex-end", mt: "0.5rem" }}>
              {[30, 50, 100].map((v) => (
                <Chip
                  key={v}
                  active={!slipCustom && slip === v}
                  onClick={() => {
                    setSlipCustom("");
                    setSlip(v);
                  }}
                >
                  {(v / 100).toFixed(1)}%
                </Chip>
              ))}
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.125rem",
                  width: "4.5rem",
                  height: "1.875rem",
                  px: "0.625rem",
                  borderRadius: "999rem",
                  backgroundColor: slipCustom ? "sidebar.primary" : "overlay.white04",
                  border: (t) => `0.0625rem solid ${slipCustom ? "transparent" : t.palette.overlay.white08}`,
                  "&:focus-within": { borderColor: "primary.main" },
                }}
              >
                <InputBase
                  value={slipCustom}
                  placeholder="Custom"
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!/^\d*\.?\d*$/.test(v) || Number(v || 0) > 10) return;
                    setSlipCustom(v);
                    if (Number(v) > 0) setSlip(Math.round(Number(v) * 100));
                  }}
                  inputProps={{ inputMode: "decimal", "aria-label": "Custom max slippage (%)" }}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: "0.75rem",
                    color: slipCustom ? "sidebar.white" : "common.black",
                    "& input": { p: 0, textAlign: "right" },
                    "& input::placeholder": { color: "grey.200", opacity: 1, textAlign: "center" },
                  }}
                />
                {slipCustom && <Typography sx={{ fontSize: "0.75rem", color: "sidebar.white" }}>%</Typography>}
              </Box>
            </Box>
          )}
        </Box>
      )}
      {type === "market" && slipCustom && Number(slipCustom) > 5 && Number(slipCustom) <= 10 && (
        <Typography sx={{ fontSize: "0.75rem", color: "warning.main", textAlign: "right", mt: "-0.5rem" }}>High slippage: the fill can be much worse than the price shown.</Typography>
      )}

      {/* Take profit / Stop loss */}
      <Box>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
            <Typography sx={{ fontSize: "0.9375rem", color: "common.black" }}>Take profit / Stop loss</Typography>
            <Tooltip
              arrow
              placement="top-start"
              title="Close the position automatically: take profit when the price reaches your target, stop loss before losses grow. Enter a price, or the $ you want to gain or can afford to lose. Both orders go in the same transaction as the trade."
            >
              <InfoOutlinedIcon sx={{ fontSize: "0.9375rem", color: "grey.200", cursor: "help" }} aria-label="About take profit and stop loss" />
            </Tooltip>
          </Box>
          <ButtonBase
            role="switch"
            aria-checked={tpsl}
            aria-label="Take profit / Stop loss"
            onClick={() => setTpsl((v) => !v)}
            sx={{ width: "2.75rem", height: "1.5rem", borderRadius: "999rem", p: "0.1875rem", justifyContent: "flex-start", backgroundColor: tpsl ? "green.main" : "overlay.white20", transition: "background-color 150ms" }}
          >
            <Box sx={{ width: "1.125rem", height: "1.125rem", borderRadius: "50%", backgroundColor: "#fff", transform: tpsl ? "translateX(1.25rem)" : "none", transition: "transform 150ms" }} />
          </ButtonBase>
        </Box>
        {tpsl && (
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem", mt: "0.625rem" }}>
            <TpslInput
              label="TP price"
              unit="USD"
              value={tp}
              onChange={(v) => {
                setTpSrc("price");
                setTpPrice(v);
              }}
            />
            <TpslInput
              label="Gain"
              unit="$"
              accent
              value={tpGainShown}
              onChange={(v) => {
                setTpSrc("usd");
                setTpGain(v);
              }}
            />
            <TpslInput
              label="SL price"
              unit="USD"
              value={sl}
              onChange={(v) => {
                setSlSrc("price");
                setSlPrice(v);
              }}
            />
            <TpslInput
              label="Loss"
              unit="$"
              accent
              value={slLossShown}
              onChange={(v) => {
                setSlSrc("usd");
                setSlLoss(v);
              }}
            />
          </Box>
        )}
      </Box>

      <DetailRows rows={details} />

      <Button
        variant="solid"
        disabled={busy || (isConnected && !!blocker)}
        onClick={() => (isConnected ? void submit() : void openConnectModal())}
        sx={{
          height: "3.25rem",
          borderRadius: "999rem",
          fontWeight: 600,
          textTransform: "uppercase",
          ...(isConnected && !blocker && !busy ? { background: accent, "&:hover": { background: isLong ? "#00B060" : "#D33F44" } } : {}),
        }}
      >
        {ctaLabel}
      </Button>

      {activeWallet?.walletId === "watch" && (
        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", lineHeight: 1.5 }}>
          This is a watch-only wallet: the transaction is built but not signed.
        </Typography>
      )}

      <TokenSelectDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tokens={pickerTokens}
        selected={payToken.contract}
        onSelect={(t) => {
          setPayContract(t.contract);
          setAmountStr("");
        }}
      />
      <TxDialog open={tx.open} title={tx.title} steps={tx.steps} error={tx.error} onClose={() => setTx((t) => ({ ...t, open: false }))} />
    </Box>
  );
}
