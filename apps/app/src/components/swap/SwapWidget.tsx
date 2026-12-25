"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Popover from "@mui/material/Popover";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import { DialogCloseButton, MODAL } from "@/components/common/GlassDialog";
import Tabs from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import TxDialog from "@/components/tx/TxDialog";
import { useTxRunner } from "@/components/tx/useTxRunner";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, cleanAmount, hasTrustline } from "@/lib/payment";
import { postJson, toBase } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import { SWAP_TABS, SwapAccordion, SwapDetails, SwapSummary } from "./SwapLockedWidget";
import TokenSelectDialog, { type SwapToken } from "./TokenSelectDialog";
import LimitSlippageDialog, { SlippageInlineTrigger } from "./LimitSlippageDialog";
import { useSwapTokens } from "./useSwapTokens";
import { ReceiveFlow, SendFlow } from "./TransferFlows";
import InsightsTab from "./InsightsTab";
import type { LimitStrategy } from "@/components/automations/plans";
import SwapOrderModeTabs, { type SwapOrderMode } from "./SwapOrderModeTabs";
import { fromBase, useSwapQuote, useTrustline } from "./useSwapQuote";
import type { TvOrderLine } from "@/components/trade/perps/PerpsChart";

// ---------- DEX venues (swaps always route across all of them: Auto) ----------

export const DEXES = [
  { id: "soroswap", name: "Soroswap", logo: "/protocols/soroswap.png" },
  { id: "aqua", name: "Aquarius", logo: "/protocols/aqua.png" },
  { id: "phoenix", name: "Phoenix", logo: "/protocols/phoenix.png" },
  { id: "sdex", name: "Stellar DEX", logo: "/tokens/xlm.png" },
  { id: "sushi", name: "Sushi", logo: "/protocols/sushi.png" },
] as const;
const dexName = (id: string) => DEXES.find((d) => d.id === id)?.name ?? id;

// ---------- styles ----------

const Root = styled(Box)(({ theme }) => ({
  width: "100%",
  minHeight: "38.5rem",
  display: "flex",
  flexDirection: "column",
  borderRadius: "24px",
  border: `1px solid ${theme.palette.border.main1000}`,
  backgroundColor: theme.palette.surfaceBg.section,
  overflow: "clip",
  "& > .MuiPaper-root": {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    backgroundColor: "transparent",
    backgroundImage: "none",
    border: "none",
    borderRadius: "0 !important",
  },
  "& .MuiCollapse-root, & .MuiCollapse-wrapper, & .MuiCollapse-wrapperInner, & [role='region'], & .MuiAccordionDetails-root": {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
  },
}));

const Panel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.875rem",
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

const FlipButton = styled(IconButton)(({ theme }) => ({
  width: "2.75rem",
  height: "2.75rem",
  zIndex: 1,
  color: theme.palette.sidebar.white,
  backgroundColor: theme.palette.sidebar.primary,
  border: `0.25rem solid ${theme.palette.surfaceBg.section}`,
  "&:hover": { backgroundColor: theme.palette.sidebar.primary, opacity: 0.9 },
}));

function WalletGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}>
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const spendableMax = (t: SwapToken | null) =>
  !t ? 0 : Math.max(0, Number((t.balance - (t.code === "XLM" && !t.issuer ? 2 : 0)).toFixed(7)));

const MARKET_STABLES = new Set(["USDC", "EURC", "PYUSD", "USDT0", "USDGLO"]);

const MainButton = styled(Button)({ height: "3rem", borderRadius: "999rem" });

const DetailRow = ({ label, tip, value, color }: { label: string; tip: string; value: React.ReactNode; color?: string }) => (
  <SpaceRow>
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
      <Typography variant="subtitle3" color="grey.200">
        {label}
      </Typography>
      <Tooltip title={tip} arrow placement="top">
        <InfoOutlinedIcon sx={{ fontSize: "0.875rem", color: "grey.200" }} />
      </Tooltip>
    </Box>
    <Typography variant="subtitle3" color={color ?? "common.black"} sx={{ textAlign: "right" }}>
      {value}
    </Typography>
  </SpaceRow>
);

function TokenButton({ token, onClick }: { token: SwapToken | null; onClick: () => void }) {
  return (
    <TokenPill onClick={onClick}>
      {token ? (
        <>
          <TokenLogo code={token.code} issuer={token.issuer} size="2rem" />
          <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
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

// ---------- quote ----------


function usePrices(codes: string[]) {
  const key = codes.length ? `px:${[...codes].sort().join(",")}` : null;
  const { value } = useShared<{ prices?: Record<string, number | null> } | null>(
    key,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(codes.join(","))}`),
    60_000,
  );
  return value?.prices ?? {};
}

// ---------- Swap ----------

export type PairListener = (from: SwapToken | null, to: SwapToken | null) => void;
export type SwapChartOverlay = {
  liveRate?: number | null;
  orderLines: TvOrderLine[];
};
export type ChartOverlayListener = (overlay: SwapChartOverlay) => void;

/** The active wallet's balances are still loading, or updating after a transaction. */
function useBalanceBusy() {
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;
  const { byAddress, refreshing } = useBalances(address ? [address] : []);
  return !!address && ((byAddress[address]?.loading ?? true) || refreshing);
}

const CHART_STABLES = new Set(["USDC", "EURC", "PYUSD", "USDT0", "USDGLO"]);

/** Keep volatile/stable pairs oriented as BASE/STABLE (e.g. XLM/USDC) so switching Market/Limit/DCA or Buy/Sell never reloads or inverts the chart. */
function canonicalChartPair(from: SwapToken | null, to: SwapToken | null): { base: SwapToken | null; quote: SwapToken | null } {
  if (!from || !to) return { base: from, quote: to };
  const fromStable = CHART_STABLES.has(from.code.toUpperCase());
  const toStable = CHART_STABLES.has(to.code.toUpperCase());
  if (fromStable && !toStable) return { base: to, quote: from };
  return { base: from, quote: to };
}

function useSharedPairState(tokens: SwapToken[]) {
  const [fromC, setFromC] = useState<string | null>(null);
  const [toC, setToC] = useState<string | null>(null);

  useEffect(() => {
    if (!tokens.length || fromC) return;
    const xlm = tokens.find((t) => t.code === "XLM" && !t.issuer)?.contract ?? null;
    const usdc = tokens.find((t) => t.code === "USDC" && t.issuer?.startsWith("GA5ZSE"))?.contract ?? null;
    const [code, issuer] = (new URLSearchParams(window.location.search).get("buy") ?? "").split(":");
    const buy = code
      ? tokens.find((t) => (issuer?.startsWith("C") ? t.contract === issuer : t.code === code && (t.issuer ?? null) === (issuer || null)))?.contract
      : undefined;
    setFromC(buy && buy === xlm ? usdc : xlm);
    setToC(buy ?? usdc);
  }, [tokens, fromC]);

  const from = tokens.find((t) => t.contract === fromC) ?? null;
  const to = tokens.find((t) => t.contract === toC) ?? null;
  const chartPair = canonicalChartPair(from, to);

  return { fromC, toC, setFromC, setToC, from, to, chartPair };
}

function SwapPanel({
  tokens,
  fromC: controlledFromC,
  toC: controlledToC,
  setFromC: controlledSetFromC,
  setToC: controlledSetToC,
  chartBaseContract,
  onPairChange,
  onChartOverlayChange,
}: {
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
  const { activeWallet } = useWallet();
  const tx = useTxRunner();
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
  const [slipMode, setSlipMode] = useState<"auto" | "custom">("auto");
  const [customSlip, setCustomSlip] = useState("");
  const [slipDialogOpen, setSlipDialogOpen] = useState(false);
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [details, setDetails] = useState(false);
  const [addingTrust, setAddingTrust] = useState(false);

  // Default pair once the catalogue loads (only when used standalone/uncontrolled).
  useEffect(() => {
    if (isControlled || !tokens.length || fromC) return;
    const xlm = tokens.find((t) => t.code === "XLM" && !t.issuer)?.contract ?? null;
    const usdc = tokens.find((t) => t.code === "USDC" && t.issuer?.startsWith("GA5ZSE"))?.contract ?? null;
    const [code, issuer] = (new URLSearchParams(window.location.search).get("buy") ?? "").split(":");
    const buy = code
      ? tokens.find((t) => (issuer?.startsWith("C") ? t.contract === issuer : t.code === code && (t.issuer ?? null) === (issuer || null)))?.contract
      : undefined;
    setFromC(buy && buy === xlm ? usdc : xlm);
    setToC(buy ?? usdc);
  }, [isControlled, tokens, fromC, setFromC, setToC]);

  const from = tokens.find((t) => t.contract === fromC) ?? null;
  const to = tokens.find((t) => t.contract === toC) ?? null;
  const prices = usePrices([from?.code, to?.code].filter(Boolean) as string[]);
  useEffect(() => {
    if (isControlled || !from || !to) return;
    const cp = canonicalChartPair(from, to);
    onPairChange?.(cp.base, cp.quote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isControlled, from?.contract, to?.contract]);
  const isStablePair =
    !!from && !!to && MARKET_STABLES.has(from.code.toUpperCase()) && MARKET_STABLES.has(to.code.toUpperCase());
  const autoSlipPct = isStablePair ? 0.1 : 0.5;
  const slippage = slipMode === "auto" ? String(autoSlipPct) : customSlip || String(autoSlipPct);
  const slipNum = Number(slippage);
  const slipBad = !(slipNum > 0 && slipNum < 100);
  const pxIn = from ? (prices[from.code] ?? prices[from.code.toUpperCase()] ?? from.price) : null;
  const pxOut = to ? (prices[to.code] ?? prices[to.code.toUpperCase()] ?? to.price) : null;
  const rawInputNum = Number(amount || 0);
  const fromAmtNum = inputDenom === "usd" && pxIn && pxIn > 0 ? rawInputNum / pxIn : rawInputNum;
  const tokenAmountStr =
    inputDenom === "usd" && pxIn && pxIn > 0
      ? fromAmtNum > 0 && from
        ? String(Number(fromAmtNum.toFixed(from.decimals)))
        : ""
      : amount;
  const base = from && cleanAmount(tokenAmountStr) ? toBase(cleanAmount(tokenAmountStr)!, from.decimals) : null;
  const insufficient = !!from && !!cleanAmount(tokenAmountStr) && fromAmtNum > from.balance;

  // Receiving a classic asset needs a trustline on this wallet. XLM and
  // Soroban-only tokens have no issuer, so they never need one.
  const walletAddress = activeWallet?.address ?? null;
  const { trust, setTrust, checkingTrust } = useTrustline(walletAddress, to);
  const { quote, quoteError, quoting, quotePaused } = useSwapQuote(from, to, base, slipNum);

  const outAmount = quote && to ? fromBase(quote.amountOut, to.decimals) : 0;
  const minOut = quote && to ? fromBase(quote.otherAmountThreshold, to.decimals) : 0;
  const rate = quote && from && to && fromAmtNum > 0 ? outAmount / fromAmtNum : 0;
  const impact = quote?.priceImpactPct != null ? Number(quote.priceImpactPct) : null;
  const venues = [...new Set((quote?.routePlan ?? []).map((r) => r.swapInfo?.protocol).filter(Boolean) as string[])];
  const fromUsdVal =
    pxIn != null
      ? fromAmtNum * pxIn
      : fromAmtNum > 0 && typeof quote?.amountInUsd === "number" && quote.amountInUsd > 0
        ? quote.amountInUsd
        : null;
  const toUsdVal =
    pxOut != null
      ? outAmount * pxOut
      : outAmount > 0 && typeof quote?.amountOutUsd === "number" && quote.amountOutUsd > 0
        ? quote.amountOutUsd
        : null;
  const fromUsdText = fromAmtNum > 0 ? (fromUsdVal != null ? formatUsd(fromUsdVal) : "—") : formatUsd(0);
  const toUsdText = outAmount > 0 ? (toUsdVal != null ? formatUsd(toUsdVal) : "—") : formatUsd(0);
  const spotRate = pxIn && pxOut && pxOut > 0 ? pxIn / pxOut : null;

  useEffect(() => {
    if (!onChartOverlayChange) return;
    const lines: TvOrderLine[] = [];
    const execRate = rate > 0 ? rate : spotRate;
    const invertedChart = Boolean(chartBaseContract && from && chartBaseContract !== from.contract);
    const chartExec = execRate && execRate > 0 ? (invertedChart ? 1 / execRate : execRate) : null;
    if (from && to && fromAmtNum > 0 && chartExec && chartExec > 0) {
      if (!invertedChart) {
        const qty = `${formatAmount(fromAmtNum, fromAmtNum < 1 ? 4 : 2)} ${from.code}`;
        lines.push({
          id: "market-exec",
          price: chartExec,
          text: "Market Sell",
          quantity: qty,
          color: "#6C8CFF",
          lineStyle: 0,
        });
        const floorRate =
          minOut > 0 && fromAmtNum > 0
            ? minOut / fromAmtNum
            : !slipBad
              ? chartExec * (1 - slipNum / 100)
              : 0;
        if (floorRate > 0 && Math.abs(floorRate - chartExec) / chartExec > 0.0001) {
          lines.push({
            id: "market-min-fill",
            price: floorRate,
            text: `Min Fill (-${slippage}%)`,
            quantity: minOut > 0 ? `${formatAmount(minOut, minOut < 1 ? 4 : 2)} ${to.code}` : undefined,
            color: "#F59E0B",
            lineStyle: 2,
          });
        }
      } else {
        const qty =
          outAmount > 0
            ? `${formatAmount(outAmount, outAmount < 1 ? 4 : 2)} ${to.code}`
            : `${formatAmount(fromAmtNum, fromAmtNum < 1 ? 4 : 2)} ${from.code}`;
        lines.push({
          id: "market-exec",
          price: chartExec,
          text: "Market Buy",
          quantity: qty,
          color: "#22C55E",
          lineStyle: 0,
        });
        const maxFillRate =
          minOut > 0 && fromAmtNum > 0
            ? fromAmtNum / minOut
            : !slipBad
              ? chartExec * (1 + slipNum / 100)
              : 0;
        if (maxFillRate > 0 && Math.abs(maxFillRate - chartExec) / chartExec > 0.0001) {
          lines.push({
            id: "market-min-fill",
            price: maxFillRate,
            text: `Max Fill (+${slippage}%)`,
            quantity: minOut > 0 ? `${formatAmount(minOut, minOut < 1 ? 4 : 2)} ${to.code}` : undefined,
            color: "#F59E0B",
            lineStyle: 2,
          });
        }
      }
    }
    onChartOverlayChange({ liveRate: chartExec, orderLines: lines });
  }, [onChartOverlayChange, chartBaseContract, from, to, fromAmtNum, outAmount, rate, spotRate, minOut, slippage, slipNum, slipBad]);

  const flip = () => {
    setFromC(toC);
    setToC(fromC);
    setInputDenom("token");
    setAmount(quote && to ? String(Number(outAmount.toFixed(to.decimals))) : tokenAmountStr);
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

  const execute = async () => {
    if (!activeWallet || !quote || !from || !to) return;
    const ok = await tx.runSingle(`Swap ${from.code} → ${to.code}`, `Swap ${tokenAmountStr} ${from.code} for ~${formatAmount(outAmount, 4)} ${to.code}`, activeWallet, async () => {
      const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", {
        quote,
        from: activeWallet.address,
      });
      if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build the swap.");
      return b.xdr;
    }, { kind: "swap", protocol: quote.provider ?? "soroswap" });
    if (ok) setAmount("");
  };

  const watchOnly = activeWallet?.walletId === "watch";
  const checkingNeededTrust = !!activeWallet && !!to?.issuer && checkingTrust;
  const needsTrust = !!to?.issuer && trust === false;

  const addTrustline = async () => {
    const issuer = to?.issuer;
    if (!activeWallet || !to || !issuer) return;
    setAddingTrust(true);
    try {
      const ok = await tx.runSingle(
        `Add ${to.code} trustline`,
        `Allow this wallet to hold ${to.code}`,
        activeWallet,
        () => buildTrustline(activeWallet.address, to.code, issuer),
        { kind: "trustline", protocol: "stellar" },
      );
      if (ok) setTrust(true);
    } finally {
      setAddingTrust(false);
    }
  };

  const primaryAction = async () => {
    if (needsTrust) {
      if (!watchOnly) void addTrustline();
      return;
    }
    // The background check hasn't got an answer yet: ask once more before signing, so a wallet that
    // really lacks the trustline gets the Add button rather than a failed swap.
    if (activeWallet && to?.issuer && trust === null) {
      const v = await hasTrustline(activeWallet.address, to.code, to.issuer);
      if (v !== null) setTrust(v);
      if (v === false) return;
    }
    void execute();
  };

  let cta = "EXCHANGE";
  let disabled = true;
  if (!from || !to) cta = "SELECT TOKENS";
  else if (from.contract === to.contract) cta = "SELECT DIFFERENT TOKENS";
  else if (!base) cta = "ENTER AMOUNT";
  else if (slipBad) cta = "SET SLIPPAGE";
  else if (insufficient) cta = `INSUFFICIENT ${from.code}`;
  else if (checkingNeededTrust) cta = "CHECKING TRUSTLINE…";
  else if (addingTrust) cta = "ADDING TRUSTLINE…";
  else if (needsTrust) {
    cta = watchOnly ? "WATCH-ONLY WALLET" : `ADD ${to.code} TRUSTLINE`;
    disabled = watchOnly;
  } else if (quoting && !quote) cta = "FINDING BEST ROUTE…";
  else if (quotePaused) cta = "QUOTE PAUSED";
  else if (!quote) cta = "NO ROUTE";
  else disabled = false;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", p: "0.875rem 1rem 1rem" }}>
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
                  <Typography sx={{ fontSize: "1.75rem", fontWeight: 500, color: "common.black", lineHeight: 1 }}>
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
        <Panel sx={{ gap: "0.625rem" }}>
          <SpaceRow>
            <Typography variant="subtitle1" color="grey.200">
              Buy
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
                  color: "grey.200",
                }}
              >
                <Shimmer on={balBusy} width="3rem" height="0.875rem">
                  {to ? formatAmount(to.balance, to.balance > 0 && to.balance < 1 ? 4 : 2) : "0"}
                </Shimmer>
              </Box>
            </Box>
          </SpaceRow>
          <SpaceRow sx={{ alignItems: "center" }}>
            <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                <Typography sx={{ fontSize: "1.75rem", fontWeight: 500, color: quote ? "common.black" : "grey.200", lineHeight: 1.25 }} noWrap>
                  {quote ? formatAmount(outAmount, 6) : "0"}
                </Typography>
                {quoting && <CircularProgress size={16} />}
              </Box>
              <Typography variant="subtitle3" color="grey.200">
                {toUsdText}
              </Typography>
            </Box>
            <TokenButton token={to} onClick={() => setPicker("to")} />
          </SpaceRow>
        </Panel>
      </Box>

      <SpaceRow sx={{ pt: "0.125rem" }}>
        <SlippageInlineTrigger
          size="md"
          mode={slipMode}
          customValue={customSlip}
          onClick={() => setSlipDialogOpen(true)}
        />
        <Typography variant="subtitle3" color="grey.200" sx={{ fontVariantNumeric: "tabular-nums" }}>
          {slipMode === "auto" ? `${autoSlipPct}%` : `${slippage}%`}
        </Typography>
      </SpaceRow>
      {(slipBad || slipNum > 5) && (
        <Typography variant="subtitle3" color={slipBad ? "error.main" : "warning.main"} sx={{ textAlign: "right", mt: "-0.5rem" }}>
          {slipBad ? "Slippage must be above 0%." : "High slippage: you may receive much less."}
        </Typography>
      )}
      {quoteError && base && (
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
            {quoteError}
          </Typography>
        </Box>
      )}
      {impact != null && impact >= 3 && (
        <Typography variant="subtitle3" color={impact >= 10 ? "error.main" : "warning.main"} sx={{ textAlign: "center" }}>
          {impact >= 10 ? "Very high" : "High"} price impact ({impact.toFixed(2)}%).
        </Typography>
      )}

      <MainButton variant="solid" color="primary" fullWidth disabled={disabled} onClick={primaryAction}>
        {cta}
      </MainButton>

      {quote && from && to && (
        <Box>
          <ButtonBase onClick={() => setDetails((d) => !d)} sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}>
            <Typography variant="subtitle3" color="common.black">
              Details
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <Typography variant="subtitle3" color="grey.200">
                1 {from.code} = {formatAmount(rate, 6)} {to.code}
              </Typography>
              <KeyboardArrowDown sx={{ fontSize: "1.125rem", color: "grey.200", transition: "transform .2s", transform: details ? "rotate(180deg)" : "none" }} />
            </Box>
          </ButtonBase>
          <Collapse in={details}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem", pt: "0.75rem" }}>
              <DetailRow label="Rate" tip="Quoted exchange rate for this amount." value={`1 ${from.code} = ${formatAmount(rate, 6)} ${to.code}`} />
              <DetailRow
                label="Minimum received"
                tip="The least you receive after slippage; otherwise the swap reverts."
                value={`${formatAmount(minOut, 6)} ${to.code}`}
              />
              <DetailRow
                label="Price impact"
                tip="How much this trade moves the pool price."
                value={impact == null ? "—" : `${impact.toFixed(2)}%`}
                color={impact != null && impact >= 3 ? "warning.main" : undefined}
              />
              <DetailRow
                label="Route"
                tip="DEXs the aggregator splits this swap across."
                value={venues.length ? venues.map(dexName).join(" + ") : dexName(quote.platform)}
              />
              <DetailRow label="Max slippage" tip="Your slippage tolerance." value={`${slippage}%`} />
              <DetailRow label="Network fee" tip="Stellar network fee, paid in XLM by your wallet." value="< 0.01 XLM" />
            </Box>
          </Collapse>
        </Box>
      )}

      <Popover
        open={Boolean(pctAnchor)}
        anchorEl={pctAnchor}
        onClose={() => setPctAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: (t) => ({
              mt: "0.375rem",
              width: "16.5rem",
              p: "1rem",
              borderRadius: "1rem",
              backgroundColor: t.palette.mode === "dark" ? MODAL.bg : t.palette.background.paper,
              backgroundImage: "none",
              border: `0.0625rem solid ${t.palette.mode === "dark" ? MODAL.border : t.palette.border.main600}`,
              boxShadow: `0 0.75rem 2.25rem ${t.palette.shadow.heavy}`,
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
            }),
          },
        }}
      >
        <Typography variant="subtitle1" color="common.black" sx={{ fontWeight: 600 }}>
          Swap Amount
        </Typography>
        <Box
          sx={(t) => ({
            display: "flex",
            alignItems: "center",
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

      <LimitSlippageDialog
        open={slipDialogOpen}
        onClose={() => setSlipDialogOpen(false)}
        variant="market"
        mode={slipMode}
        customValue={customSlip}
        autoPct={autoSlipPct}
        onSelectAuto={() => {
          setSlipMode("auto");
          setCustomSlip("");
        }}
        onSelectCustom={(val) => {
          setSlipMode("custom");
          setCustomSlip(val);
        }}
      />

      <TokenSelectDialog
        open={picker !== null}
        onClose={() => setPicker(null)}
        tokens={tokens}
        selected={picker === "from" ? fromC : toC}
        onSelect={(t) => {
          if (picker === "from") {
            if (t.contract === toC) setToC(fromC);
            setFromC(t.contract);
          } else {
            if (t.contract === fromC) setFromC(toC);
            setToC(t.contract);
          }
        }}
      />
      <TxDialog {...tx.dialog} />
    </Box>
  );
}

/** A tab added after Swap / Send / Receive by the page hosting the widget (e.g. Portfolio's Tokens). */
export type ExtraTab = { id: string; label: string; node: React.ReactNode };

const TAB_IN = {
  animation: "seidarSwapTabIn 450ms cubic-bezier(.22,.9,.3,1) both",
  "@keyframes seidarSwapTabIn": {
    from: { opacity: 0, transform: "translateY(8px)" },
    to: { opacity: 1, transform: "none" },
  },
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
} as const;

/** Connected swap widget: Swap, Transfer (Send / Receive), wallet insights and any page-specific tabs. */
type TransferMode = "send" | "receive";

function AutomationsComingSoon({ mode }: { mode: "limit" | "dca" }) {
  const isDca = mode === "dca";
  return (
    <Box
      sx={{
        px: "1.25rem",
        py: "3.25rem",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        gap: "0.625rem",
      }}
    >
      <Box
        sx={{
          px: "0.75rem",
          py: "0.25rem",
          borderRadius: "9999px",
          backgroundColor: "rgba(52, 108, 255, 0.14)",
          border: "1px solid rgba(52, 108, 255, 0.28)",
          color: "#7FA5FF",
          fontSize: "0.75rem",
          fontWeight: 600,
          letterSpacing: "0.03em",
          textTransform: "uppercase",
        }}
      >
        Coming Soon
      </Box>
      <Typography sx={{ fontSize: "1.0625rem", fontWeight: 600, color: "common.black" }}>
        {isDca ? "Recurring DCA Orders" : "Limit & Trigger Orders"}
      </Typography>
      <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "18rem", lineHeight: 1.5 }}>
        {isDca
          ? "Automated dollar-cost averaging will unlock once Seidar smart-account contracts are live."
          : "Automated limit, stop-loss, and take-profit orders will unlock once Seidar smart-account contracts are live."}
      </Typography>
    </Box>
  );
}

export function SwapModalFlow({ tokens, onClose }: { tokens: SwapToken[]; onClose?: () => void }) {
  const [orderMode, setOrderMode] = useState<SwapOrderMode>("market");
  const [limitStrategy, setLimitStrategy] = useState<LimitStrategy>("take_profit");
  const pair = useSharedPairState(tokens);
  return (
    <Box sx={{ display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0, maxHeight: "86vh", overflow: "hidden" }}>
      <Box
        sx={{
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          p: "1.125rem 1.25rem 0.75rem",
        }}
      >
        <Typography sx={{ fontSize: "1.1875rem", fontWeight: 700, color: "common.black" }}>
          Swap
        </Typography>
        {onClose && (
          <DialogCloseButton onClick={onClose} aria-label="Close" sx={{ mr: "-0.375rem" }}>
            <CloseRoundedIcon />
          </DialogCloseButton>
        )}
      </Box>
      <Box sx={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain" }}>
        <Box sx={{ px: "1rem", pt: "0.25rem" }}>
          <SwapOrderModeTabs
            orderMode={orderMode}
            onOrderModeChange={setOrderMode}
            limitStrategy={limitStrategy}
            onLimitStrategyChange={setLimitStrategy}
          />
        </Box>
        {orderMode === "market" ? (
          <SwapPanel
            tokens={tokens}
            fromC={pair.fromC}
            toC={pair.toC}
            setFromC={pair.setFromC}
            setToC={pair.setToC}
            chartBaseContract={pair.chartPair.base?.contract ?? null}
          />
        ) : (
          <AutomationsComingSoon mode={orderMode} />
        )}
      </Box>
    </Box>
  );
}

const TRANSFER_MODES = [
  { id: "send", label: "Send", padding: "0 0.75rem" },
  { id: "receive", label: "Receive", padding: "0 0.75rem" },
];

export default function SwapWidget({
  onPairChange,
  onChartOverlayChange,
  extraTabs = [],
  showInsights = true,
}: {
  onPairChange?: PairListener;
  onChartOverlayChange?: ChartOverlayListener;
  extraTabs?: ExtraTab[];
  showInsights?: boolean;
}) {
  const [tab, setTab] = useState("swap");
  const [orderMode, setOrderMode] = useState<SwapOrderMode>("market");
  const [limitStrategy, setLimitStrategy] = useState<LimitStrategy>("take_profit");
  const [transferMode, setTransferMode] = useState<TransferMode>("send");
  const [swapHeight, setSwapHeight] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // The pill moves at once; the tab's content (e.g. a long token list) renders just after, so the
  // slide never waits on it.
  const shown = useDeferredValue(tab);
  const { address } = useWallet();
  const tokens = useSwapTokens(address);
  const pair = useSharedPairState(tokens);
  const onSwapMarket = shown === "swap" && orderMode === "market";

  // Capture the natural card height on the Swap (Market) phase so every other phase matches it exactly.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !onSwapMarket) return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) setSwapHeight((prev) => (prev === h ? prev : h));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onSwapMarket]);

  // Notify parent of canonical chart pair only when both tokens exist, so switching
  // Market <-> Limit <-> DCA never emits (null, null) or reloads the chart.
  useEffect(() => {
    if (pair.chartPair.base && pair.chartPair.quote) {
      onPairChange?.(pair.chartPair.base, pair.chartPair.quote);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair.chartPair.base?.contract, pair.chartPair.quote?.contract]);

  const rawTabs = [
    ...SWAP_TABS,
    ...(showInsights ? [{ id: "insights", label: "Insights" }] : []),
    ...extraTabs.map((t) => ({ id: t.id, label: t.label })),
  ];
  const compactTabs = rawTabs.length >= 5;
  const tabs = compactTabs ? rawTabs.map((t) => ({ ...t, padding: "0 0.35rem" })) : rawTabs;

  const lockedHeight = !onSwapMarket ? (swapHeight != null ? `${swapHeight}px` : "38.5rem") : undefined;

  return (
    <Root
      ref={rootRef}
      sx={
        lockedHeight
          ? {
              height: lockedHeight,
              maxHeight: lockedHeight,
            }
          : undefined
      }
    >
      <SwapAccordion elevation={0} expanded sx={{ flex: 1, minHeight: 0 }}>
        <SwapSummary
          sx={{
            flexShrink: 0,
            ...(compactTabs
              ? {
                  "& .MuiAccordionSummary-content": {
                    overflowX: "auto",
                    scrollbarWidth: "none",
                    "&::-webkit-scrollbar": { display: "none" },
                  },
                }
              : {}),
          }}
        >
          <Tabs tabs={tabs} activeTab={tab} setActiveTab={setTab} isPathProvided={false} fullWidth />
        </SwapSummary>
        <SwapDetails sx={{ p: 0, flex: 1, minHeight: 0, overflow: "hidden" }}>
          <Box
            key={shown}
            sx={{
              ...TAB_IN,
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              overflowY: shown === "feed" ? "hidden" : "auto",
              overscrollBehaviorY: "contain",
              scrollbarWidth: "thin",
            }}
          >
            {shown === "swap" && (
              <>
                <Box sx={{ px: "1rem", pt: "0.75rem", flexShrink: 0 }}>
                  <SwapOrderModeTabs
                    orderMode={orderMode}
                    onOrderModeChange={setOrderMode}
                    limitStrategy={limitStrategy}
                    onLimitStrategyChange={setLimitStrategy}
                  />
                </Box>
                {orderMode === "market" ? (
                  <SwapPanel
                    tokens={tokens}
                    fromC={pair.fromC}
                    toC={pair.toC}
                    setFromC={pair.setFromC}
                    setToC={pair.setToC}
                    chartBaseContract={pair.chartPair.base?.contract ?? null}
                    onChartOverlayChange={onChartOverlayChange}
                  />
                ) : (
                  <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <AutomationsComingSoon mode={orderMode} />
                  </Box>
                )}
              </>
            )}
            {shown === "transfer" && (
              <>
                <Box sx={{ px: "1rem", pt: "0.75rem", flexShrink: 0 }}>
                  <Tabs
                    tabs={TRANSFER_MODES}
                    activeTab={transferMode}
                    setActiveTab={(id) => setTransferMode(id as TransferMode)}
                    isPathProvided={false}
                    fullWidth
                    variant="underline"
                  />
                </Box>
                <Box key={transferMode} sx={{ ...TAB_IN, flex: 1, minHeight: 0 }}>
                  {transferMode === "send" ? <SendFlow tokens={tokens} hideHeader /> : <ReceiveFlow hideHeader />}
                </Box>
              </>
            )}
            {showInsights && shown === "insights" && <InsightsTab />}
            {extraTabs.map((t) =>
              t.id === shown ? (
                <Box key={t.id} sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                  {t.node}
                </Box>
              ) : null,
            )}
          </Box>
        </SwapDetails>
      </SwapAccordion>
    </Root>
  );
}
