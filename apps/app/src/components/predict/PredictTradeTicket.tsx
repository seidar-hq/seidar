"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import TokenLogo from "@/components/common/TokenLogo";
import TokenSelectDialog, { type SwapToken } from "@/components/swap/TokenSelectDialog";
import { fromBase, useSwapQuote } from "@/components/swap/useSwapQuote";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import { formatAmount, formatUsd } from "@/lib/format";
import { postJson, refreshAfterTx, signAndSend, toBase } from "@/lib/tx";
import { useWallet } from "@/wallet/WalletContext";
import {
  PREDICT_FEE_PCT,
  PREDICT_USDC_ISSUER,
  fmtCents,
  usePredictActions,
  type PredictEvent,
  type PredictMarket,
  type PredictOrderBook,
  type PredictPortfolio,
} from "./usePredict";

type ExecStepState = "idle" | "bridging" | "wrapping" | "ordering" | "done" | "credited" | "error";

const QUICK_USD = [10, 25, 50, 100];
const SLIPPAGES = [1, 2, 5];

export function PredictTradeTicket({
  event,
  market,
  book,
  outcomeIdx,
  onOutcomeChange,
  portfolio,
  geoblocked,
  onCompleted,
}: {
  event: PredictEvent;
  market: PredictMarket;
  book: PredictOrderBook | null;
  outcomeIdx: 0 | 1;
  onOutcomeChange: (idx: 0 | 1) => void;
  portfolio: PredictPortfolio;
  geoblocked: boolean;
  onCompleted: () => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const { authedPost } = usePredictActions();
  const address = activeWallet?.address ?? null;
  const watchOnly = activeWallet?.walletId === "watch";

  const [mode, setMode] = useState<"BUY" | "SELL">("BUY");
  const [amountStr, setAmountStr] = useState("25");
  const [slippagePct, setSlippagePct] = useState(2);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedTokenContract, setSelectedTokenContract] = useState<string | null>(null);
  const [execState, setExecState] = useState<ExecStepState>("idle");
  const [execMsg, setExecMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tokens = useSwapTokens(address);
  const usdcToken = useMemo(
    () => tokens.find((t) => t.code === "USDC" && t.issuer === PREDICT_USDC_ISSUER) ?? null,
    [tokens],
  );
  const payToken: SwapToken | null = useMemo(() => {
    if (selectedTokenContract) {
      const hit = tokens.find((t) => t.contract === selectedTokenContract);
      if (hit) return hit;
    }
    const heldUsdc = usdcToken && usdcToken.balance >= 1 ? usdcToken : null;
    const held = tokens.find((t) => t.balance > 0);
    return heldUsdc ?? held ?? usdcToken ?? tokens[0] ?? null;
  }, [tokens, selectedTokenContract, usdcToken]);

  const tokenId = market.clobTokenIds[outcomeIdx] ?? market.clobTokenIds[0] ?? "";
  const matchedPos = useMemo(
    () => portfolio.open.find((p) => p.tokenId === tokenId) ?? null,
    [portfolio.open, tokenId],
  );

  const yesProb = market.outcomePrices[0] ?? 0.5;
  const noProb = market.outcomePrices[1] ?? 1 - yesProb;
  const liveProb = outcomeIdx === 0 ? yesProb : noProb;
  const effectiveAsk = book?.bestAsk ?? liveProb;
  const effectiveBid = book?.bestBid ?? liveProb;

  const numAmount = Number(amountStr) || 0;
  const needsSwap =
    mode === "BUY" && Boolean(payToken) && Boolean(usdcToken) && payToken!.contract !== usdcToken!.contract;
  const swapBase = needsSwap && numAmount > 0 && payToken ? toBase(amountStr, payToken.decimals) : null;
  const swapQ = useSwapQuote(
    needsSwap ? payToken : null,
    needsSwap ? usdcToken : null,
    swapBase,
    0.5,
  );

  const rawUsdcIn =
    mode === "BUY"
      ? needsSwap
        ? swapQ.quote
          ? fromBase(swapQ.quote.amountOut, usdcToken?.decimals ?? 7)
          : 0
        : numAmount
      : 0;

  const usingCredit = mode === "BUY" && rawUsdcIn > 0 && portfolio.cash.totalCashUsd >= rawUsdcIn - 0.02;
  const feeUsd = rawUsdcIn * (PREDICT_FEE_PCT / 100);
  const circleForwardEst = usingCredit || rawUsdcIn <= 0 ? 0 : 0.06;
  const netBetUsd = Math.max(0, rawUsdcIn - feeUsd - circleForwardEst);
  const maxBuyPrice = Math.min(0.99, Number((effectiveAsk * (1 + slippagePct / 100)).toFixed(4)));
  const estShares = mode === "BUY" ? (effectiveAsk > 0 ? netBetUsd / effectiveAsk : 0) : numAmount;
  const potentialPayout = mode === "BUY" ? estShares : numAmount * effectiveBid;
  const roiPct = netBetUsd > 0 ? ((potentialPayout - netBetUsd) / netBetUsd) * 100 : 0;

  useEffect(() => {
    setExecState("idle");
    setExecMsg(null);
  }, [event.slug, market.id, outcomeIdx, mode]);

  const executeBuy = async () => {
    if (!activeWallet || !address || rawUsdcIn < 1) return;
    setBusy(true);
    setExecState("bridging");
    setExecMsg(usingCredit ? "Signing instant order with your usable Safe USDC balance…" : "Preparing 1-step Stellar → Polymarket execution…");

    try {
      const stepPayload = await authedPost<{
        ok?: boolean;
        mode?: "instant" | "bridge";
        intentId?: string;
        xdr?: string;
        label?: string;
        next?: { path: string; body: Record<string, unknown> } | null;
        filledShares?: number;
        avgPrice?: number;
        error?: string;
      }>("/api/predict/buy/build", {
        from: address,
        eventSlug: event.slug,
        marketId: market.id,
        question: market.question,
        tokenId,
        outcome: market.outcomes[outcomeIdx] ?? (outcomeIdx === 0 ? "Yes" : "No"),
        negRisk: market.negRisk,
        amountUsd: Number(rawUsdcIn.toFixed(2)),
        maxPrice: maxBuyPrice,
        ...(needsSwap && swapQ.quote ? { swapQuote: swapQ.quote } : {}),
      });

      if (!stepPayload.ok) throw new Error(stepPayload.error || "Order preparation failed.");

      if (stepPayload.mode === "instant") {
        setExecState("done");
        setExecMsg(
          `Filled ${(stepPayload.filledShares ?? estShares).toFixed(2)} shares @ ${fmtCents(stepPayload.avgPrice ?? effectiveAsk)}!`,
        );
        onCompleted();
        setBusy(false);
        return;
      }

      if (!stepPayload.xdr || !stepPayload.intentId) throw new Error("Bridge transaction was not generated.");

      const firstSent = await signAndSend(stepPayload.xdr, activeWallet, undefined, { kind: "predict", protocol: "polymarket" });
      let burnHash = firstSent.hash;

      if (stepPayload.next) {
        setExecMsg("Confirming Circle CCTP burn on Stellar…");
        const secondBuilt = await postJson<{ ok?: boolean; xdr?: string; error?: string }>(
          stepPayload.next.path,
          stepPayload.next.body,
        );
        if (!secondBuilt.ok || !secondBuilt.xdr) {
          throw new Error(secondBuilt.error || "Failed to build CCTP burn step.");
        }
        const secondSent = await signAndSend(secondBuilt.xdr, activeWallet, undefined, {
          kind: "predict",
          protocol: "polymarket",
        });
        burnHash = secondSent.hash;
      }

      refreshAfterTx(address, "predict");
      setExecState("wrapping");
      setExecMsg("USDC bridging (~12s) → wrapping & filling order…");

      const deadline = Date.now() + 95_000;
      while (Date.now() < deadline) {
        const adv = await authedPost<{
          ok?: boolean;
          intent?: { status: string; filled_shares?: number; avg_price?: number; error?: string };
          error?: string;
        }>("/api/predict/intent/advance", {
          address,
          intentId: stepPayload.intentId,
          stellarTxHash: burnHash,
        });
        const st = adv.intent?.status;
        if (st === "ordering") setExecState("ordering");
        if (st === "filled") {
          setExecState("done");
          setExecMsg(
            `Filled ${(adv.intent?.filled_shares ?? estShares).toFixed(2)} shares @ ${fmtCents(adv.intent?.avg_price ?? effectiveAsk)}!`,
          );
          onCompleted();
          setBusy(false);
          return;
        }
        if (st === "credited") {
          setExecState("credited");
          setExecMsg(
            adv.intent?.error || "Odds moved past your slippage limit. Your USDC stays safely in your account for an instant retry or Stellar withdrawal.",
          );
          onCompleted();
          setBusy(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      throw new Error("Bridge still confirming — check Your Positions in a few seconds.");
    } catch (e) {
      setExecState("error");
      setExecMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const executeSell = async () => {
    if (!address || !(numAmount > 0)) return;
    setBusy(true);
    setExecState("ordering");
    setExecMsg("Executing gasless CLOB sell order…");
    try {
      const r = await authedPost<{
        ok?: boolean;
        status?: string;
        usdProceeds?: number;
        keptInCredit?: boolean;
        error?: string;
      }>("/api/predict/sell", {
        address,
        tokenId,
        marketId: market.id,
        question: market.question,
        outcome: market.outcomes[outcomeIdx] ?? "Yes",
        shares: numAmount,
        minPrice: Math.max(0.01, Number((effectiveBid * (1 - slippagePct / 100)).toFixed(4))),
        negRisk: market.negRisk,
      });
      if (!r.ok) throw new Error(r.error || "Sell failed.");
      setExecState("done");
      setExecMsg(
        r.keptInCredit
          ? `Sold for $${(r.usdProceeds ?? 0).toFixed(2)} — kept ready for instant <1s re-bets.`
          : `Sold for $${(r.usdProceeds ?? 0).toFixed(2)} — bridging back to your Stellar wallet (~8s). Check Your Positions to confirm receipt.`,
      );
      onCompleted();
    } catch (e) {
      setExecState("error");
      setExecMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const payInsufficient =
    mode === "BUY" && !usingCredit && payToken && numAmount > payToken.balance;
  const ctaDisabled =
    geoblocked ||
    watchOnly ||
    busy ||
    (isConnected &&
      (mode === "BUY"
        ? rawUsdcIn < 1 || Boolean(payInsufficient) || (needsSwap && !swapQ.quote)
        : !(numAmount > 0) || !matchedPos || numAmount > matchedPos.shares));

  const ctaLabel = geoblocked
    ? "Unavailable in your region"
    : !isConnected
      ? "Connect Wallet to Predict"
      : watchOnly
        ? "Watch-only wallet"
        : busy
          ? "Executing…"
          : mode === "SELL"
            ? !matchedPos
              ? "No shares held"
              : `Sell ${market.outcomes[outcomeIdx] ?? "Shares"}`
            : payInsufficient
              ? `Insufficient ${payToken?.code ?? "balance"}`
              : rawUsdcIn < 1
                ? "Minimum $1.00 bet"
                : usingCredit
                  ? `Instant Bet ${formatUsd(rawUsdcIn)}`
                  : `Bet ${formatUsd(rawUsdcIn)} via ${payToken?.code ?? "USDC"}`;

  return (
    <Box
      sx={{
        borderRadius: "1.25rem",
        p: "1.25rem",
        backgroundColor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
      }}
    >
      {/* Buy / Sell switch */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          p: "0.25rem",
          borderRadius: "0.875rem",
          backgroundColor: "surfaceBg.softInset",
          border: "0.0625rem solid",
          borderColor: "border.main1000",
        }}
      >
        {(["BUY", "SELL"] as const).map((m) => (
          <ButtonBase
            key={m}
            onClick={() => setMode(m)}
            sx={{
              height: "2.375rem",
              borderRadius: "0.6875rem",
              fontSize: "0.875rem",
              fontWeight: 700,
              color: mode === m ? "#141414" : "grey.200",
              backgroundColor: mode === m ? "#FAFAFA" : "transparent",
              transition: "all 180ms ease",
            }}
          >
            {m === "BUY" ? "Buy" : `Sell${matchedPos ? ` (${formatAmount(matchedPos.shares, 1)})` : ""}`}
          </ButtonBase>
        ))}
      </Box>

      {/* YES / NO outcome cards */}
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.625rem" }}>
        {([0, 1] as const).map((idx) => {
          const isYes = idx === 0;
          const active = outcomeIdx === idx;
          const label = market.outcomes[idx] ?? (isYes ? "Yes" : "No");
          const px = isYes ? yesProb : noProb;
          const accent = isYes ? "#10B981" : "#F43F5E";
          return (
            <ButtonBase
              key={idx}
              onClick={() => onOutcomeChange(idx)}
              sx={{
                p: "0.75rem 0.875rem",
                borderRadius: "0.875rem",
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: "0.2rem",
                backgroundColor: active
                  ? isYes
                    ? "rgba(16,185,129,0.18)"
                    : "rgba(244,63,94,0.16)"
                  : "surfaceBg.softInset",
                border: "0.0625rem solid",
                borderColor: active ? accent : "border.main1000",
                boxShadow: active ? `0 0 0 1px ${accent}` : "none",
                transition: "all 180ms ease",
              }}
            >
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: active ? "common.black" : "grey.200" }}>
                {label}
              </Typography>
              <Typography sx={{ fontSize: "1.125rem", fontWeight: 800, color: isYes ? "#34D399" : "#FB7185", fontVariantNumeric: "tabular-nums" }}>
                {fmtCents(px)}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      {/* Pay with Stellar token */}
      {mode === "BUY" && (
        <Box
          sx={{
            p: "0.875rem",
            borderRadius: "0.875rem",
            backgroundColor: "surfaceBg.softInset",
            border: "0.0625rem solid",
            borderColor: "surfaceBg.softInsetStrong",
            display: "flex",
            flexDirection: "column",
            gap: "0.625rem",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200" }}>Pay with</Typography>
            {usingCredit ? (
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.25rem",
                  px: "0.5rem",
                  py: "0.125rem",
                  borderRadius: "999rem",
                  backgroundColor: "rgba(16,185,129,0.15)",
                  color: "#34D399",
                  fontSize: "0.6875rem",
                  fontWeight: 700,
                }}
              >
                <BoltRoundedIcon sx={{ fontSize: "0.85rem" }} />
                Instant Balance ({formatUsd(portfolio.cash.totalCashUsd)})
              </Box>
            ) : payToken ? (
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                Bal: {formatAmount(payToken.balance, 4)} {payToken.code}
              </Typography>
            ) : null}
          </Box>

          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.625rem" }}>
            <InputBase
              value={amountStr}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmountStr(e.target.value)}
              placeholder="0"
              inputProps={{ inputMode: "decimal", "aria-label": "Bet amount" }}
              sx={{
                flex: 1,
                fontSize: "1.625rem",
                fontWeight: 800,
                color: "common.black",
                fontVariantNumeric: "tabular-nums",
              }}
            />
            {payToken && (
              <ButtonBase
                onClick={() => setPickerOpen(true)}
                sx={{
                  gap: "0.375rem",
                  pl: "0.45rem",
                  pr: "0.625rem",
                  height: "2.25rem",
                  borderRadius: "999rem",
                  backgroundColor: "surfaceBg.pill",
                  flexShrink: 0,
                  "&:hover": { opacity: 0.9 },
                }}
              >
                <TokenLogo code={payToken.code} issuer={payToken.issuer} size="1.375rem" />
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>{payToken.code}</Typography>
                <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.1rem", color: "grey.200" }} />
              </ButtonBase>
            )}
          </Box>

          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0.375rem" }}>
            {QUICK_USD.map((amt) => (
              <ButtonBase
                key={amt}
                onClick={() => {
                  if (needsSwap && payToken?.price && payToken.price > 0) {
                    setAmountStr((amt / payToken.price).toFixed(2));
                  } else {
                    setAmountStr(String(amt));
                  }
                }}
                sx={{
                  height: "1.875rem",
                  borderRadius: "0.5rem",
                  backgroundColor: "surfaceBg.pill",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: "common.black",
                  "&:hover": { backgroundColor: "#333333" },
                }}
              >
                ${amt}
              </ButtonBase>
            ))}
          </Box>
          {needsSwap && swapQ.quoting && (
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Quoting best Stellar DEX route → USDC…</Typography>
          )}
          {needsSwap && swapQ.quoteError && (
            <Typography sx={{ fontSize: "0.75rem", color: "#FB7185" }}>{swapQ.quoteError}</Typography>
          )}
        </Box>
      )}

      {mode === "SELL" && (
        <Box
          sx={{
            p: "0.875rem",
            borderRadius: "0.875rem",
            backgroundColor: "surfaceBg.softInset",
            border: "0.0625rem solid",
            borderColor: "surfaceBg.softInsetStrong",
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
          }}
        >
          <Box sx={{ display: "flex", justifyContent: "space-between" }}>
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Shares to sell</Typography>
            <ButtonBase
              onClick={() => matchedPos && setAmountStr(String(matchedPos.shares))}
              sx={{ fontSize: "0.75rem", fontWeight: 700, color: "common.black" }}
            >
              Max {matchedPos ? formatAmount(matchedPos.shares, 2) : "0"}
            </ButtonBase>
          </Box>
          <InputBase
            value={amountStr}
            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmountStr(e.target.value)}
            placeholder="0"
            inputProps={{ inputMode: "decimal", "aria-label": "Shares amount" }}
            sx={{ fontSize: "1.625rem", fontWeight: 800, color: "common.black" }}
          />
        </Box>
      )}

      {/* Slippage protection chips */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Tooltip title="If odds spike above your cap while Circle bridges your USDC (~12s), the order cancels cleanly and your USDC stays safely in your account for an instant retry or withdrawal." arrow>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", color: "grey.200", cursor: "help" }}>
            <Typography sx={{ fontSize: "0.75rem", fontWeight: 600 }}>Slippage Guard</Typography>
            <InfoOutlinedIcon sx={{ fontSize: "0.9rem" }} />
          </Box>
        </Tooltip>
        <Box sx={{ display: "flex", gap: "0.3rem" }}>
          {SLIPPAGES.map((s) => (
            <ButtonBase
              key={s}
              onClick={() => setSlippagePct(s)}
              sx={{
                px: "0.5rem",
                height: "1.625rem",
                borderRadius: "0.5rem",
                fontSize: "0.75rem",
                fontWeight: 700,
                backgroundColor: slippagePct === s ? "#FAFAFA" : "surfaceBg.softInset",
                color: slippagePct === s ? "#141414" : "grey.200",
              }}
            >
              {s}%
            </ButtonBase>
          ))}
        </Box>
      </Box>

      {/* Payout & Fee Breakdown */}
      <Box
        sx={{
          p: "0.875rem",
          borderRadius: "0.875rem",
          backgroundColor: "surfaceBg.softInset",
          display: "flex",
          flexDirection: "column",
          gap: "0.45rem",
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "space-between" }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
            {mode === "BUY" ? "Est. Shares" : "Est. Proceeds"}
          </Typography>
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
            {mode === "BUY" ? `${estShares.toFixed(2)} shares` : formatUsd(potentialPayout)}
          </Typography>
        </Box>
        {mode === "BUY" && (
          <>
            <Box sx={{ display: "flex", justifyContent: "space-between" }}>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Circle CCTP V2</Typography>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
                {usingCredit ? "Instant ($0)" : "~$0.06 forwarding fee"}
              </Typography>
            </Box>
            <Box sx={{ display: "flex", justifyContent: "space-between" }}>
              <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Seidar Fee (0.10%)</Typography>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
                {formatUsd(feeUsd)}
              </Typography>
            </Box>
            <Box sx={{ display: "flex", justifyContent: "space-between", pt: "0.35rem", borderTop: "0.0625rem solid", borderColor: "border.main1000" }}>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>Potential Payout</Typography>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 800, color: "#34D399", fontVariantNumeric: "tabular-nums" }}>
                {formatUsd(potentialPayout)} (+{roiPct.toFixed(0)}%)
              </Typography>
            </Box>
          </>
        )}
      </Box>

      {/* Primary Action Button */}
      <Button
        variant="contained"
        fullWidth
        disabled={ctaDisabled}
        onClick={() => (!isConnected ? openConnectModal() : mode === "BUY" ? void executeBuy() : void executeSell())}
        sx={{
          height: "3rem",
          borderRadius: "0.875rem",
          fontWeight: 800,
          fontSize: "0.9375rem",
          textTransform: "none",
          background:
            outcomeIdx === 0
              ? "linear-gradient(135deg, #10B981 0%, #059669 100%)"
              : "linear-gradient(135deg, #F43F5E 0%, #E11D48 100%)",
          boxShadow: outcomeIdx === 0 ? "0 8px 24px rgba(16,185,129,0.25)" : "0 8px 24px rgba(244,63,94,0.25)",
          "&.Mui-disabled": { background: "surfaceBg.pill", color: "grey.200", boxShadow: "none" },
        }}
      >
        {busy && <CircularProgress size={18} color="inherit" sx={{ mr: "0.5rem" }} />}
        {ctaLabel}
      </Button>

      {/* Live Execution Feedback Banner */}
      {execState !== "idle" && execMsg && (
        <Alert
          severity={
            execState === "done"
              ? "success"
              : execState === "credited"
                ? "warning"
                : execState === "error"
                  ? "error"
                  : "info"
          }
          icon={
            execState === "done" ? (
              <CheckCircleRoundedIcon />
            ) : execState === "error" ? (
              <ErrorRoundedIcon />
            ) : undefined
          }
          sx={{
            borderRadius: "0.75rem",
            fontSize: "0.8125rem",
            alignItems: "center",
          }}
        >
          {execMsg}
        </Alert>
      )}

      <TokenSelectDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tokens={tokens}
        selected={payToken?.contract ?? null}
        onSelect={(t) => {
          setSelectedTokenContract(t.contract);
          setPickerOpen(false);
        }}
      />
    </Box>
  );
}
