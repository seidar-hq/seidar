"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import InputBase from "@mui/material/InputBase";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import ErrorRoundedIcon from "@mui/icons-material/ErrorRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import TokenLogo from "@/components/common/TokenLogo";
import TokenSelectDialog, { type SwapToken } from "@/components/swap/TokenSelectDialog";
import { fromBase, useSwapQuote } from "@/components/swap/useSwapQuote";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import { formatAmount, formatUsd } from "@/lib/format";
import { postJson, refreshAfterTx, signAndSend, toBase } from "@/lib/tx";
import { useWallet } from "@/wallet/WalletContext";
import { CoinIcon } from "./CryptoMarketsHub";
import { RollingText, StrikeArrowIcon, parseStrikeLabel } from "./RollingNumber";
import { TeamLogoBadge } from "./TeamLogoBadge";
import {
  detectEventCoin,
  detectFastCryptoEvent,
  getMarketResolution,
  isUpDownMarket,
  isYesNoMarket,
  resolveTeamVisual,
  type MarketResolution,
  type ResolvedMatchup,
} from "./predictTeams";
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

const SLIPPAGES = [1, 2, 5];
const QUICK_ADD_USD = [1, 10, 100] as const;

const AmountPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.875rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "0.75rem",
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
  fontSize: "1.75rem",
  fontWeight: 500,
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

const DEFAULT_USDC_TOKEN: SwapToken = {
  code: "USDC",
  contract: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
  decimals: 7,
  name: "USD Coin",
  issuer: PREDICT_USDC_ISSUER,
  balance: 0,
  usd: 0,
  price: 1,
};

export function PredictTradeTicket({
  event,
  market,
  book,
  matchup,
  outcomeIdx,
  onOutcomeChange,
  onSelectMarket,
  portfolio,
  geoblocked,
  onCompleted,
  resolution: resolutionProp,
  onOpenNextRound,
}: {
  event: PredictEvent;
  market: PredictMarket;
  book: PredictOrderBook | null;
  matchup?: ResolvedMatchup | null;
  outcomeIdx: 0 | 1;
  onOutcomeChange: (idx: 0 | 1) => void;
  onSelectMarket?: (market: PredictMarket, outcomeIdx?: 0 | 1) => void;
  portfolio: PredictPortfolio;
  geoblocked: boolean;
  onCompleted: () => void;
  resolution?: MarketResolution | null;
  onOpenNextRound?: (nextSlug: string) => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const { authedPost } = usePredictActions();
  const address = activeWallet?.address ?? null;
  const watchOnly = activeWallet?.walletId === "watch";

  const [mode, setMode] = useState<"BUY" | "SELL">("BUY");
  const [amountStr, setAmountStr] = useState("");
  const [slippagePct, setSlippagePct] = useState(2);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedTokenContract, setSelectedTokenContract] = useState<string | null>(null);
  const [execState, setExecState] = useState<ExecStepState>("idle");
  const [execMsg, setExecMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nowSec, setNowSec] = useState(0);
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLElement | null>(null);

  const fastMeta = useMemo(() => detectFastCryptoEvent(event), [event]);
  const eventCoin = useMemo(() => detectEventCoin(event), [event]);
  useEffect(() => {
    if (!fastMeta || resolutionProp) return;
    const sync = () => setNowSec(Math.floor(Date.now() / 1000));
    sync();
    const id = setInterval(sync, 1000);
    return () => clearInterval(id);
  }, [fastMeta, resolutionProp]);
  const fastRoundEnded = Boolean(fastMeta && nowSec > 0 && nowSec >= fastMeta.endTime);

  const effectiveResolution = useMemo(
    () => resolutionProp ?? getMarketResolution(event, market, matchup, fastRoundEnded),
    [resolutionProp, event, market, matchup, fastRoundEnded],
  );

  const claimablePos = useMemo(
    () =>
      portfolio.claimable.find(
        (p) => p.conditionId === market.conditionId || event.markets.some((m) => m.conditionId === p.conditionId),
      ) ?? null,
    [portfolio.claimable, market.conditionId, event.markets],
  );

  const tokens = useSwapTokens(address);
  const usdcToken = useMemo(
    () =>
      tokens.find((t) => t.code.toUpperCase() === "USDC" && t.issuer === PREDICT_USDC_ISSUER) ??
      tokens.find((t) => t.code.toUpperCase() === "USDC") ??
      null,
    [tokens],
  );
  const payToken: SwapToken = useMemo(() => {
    if (selectedTokenContract) {
      const hit = tokens.find((t) => t.contract === selectedTokenContract);
      if (hit) return hit;
    }
    return usdcToken ?? DEFAULT_USDC_TOKEN;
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

  const isYesNo = isYesNoMarket(market);
  const isUpDown = isUpDownMarket(market);
  const isTwoWaySportsOutcomes = !isYesNo && !isUpDown;
  const isMultiLegMatchup =
    Boolean(matchup && matchup.kind !== "two-way") &&
    isYesNo &&
    (market.id === matchup?.leftMarket.id ||
      market.id === matchup?.rightMarket.id ||
      market.id === matchup?.drawMarket?.id);

  const label0 = market.outcomes[0] ?? "Yes";
  const label1 = market.outcomes[1] ?? "No";
  const activeOutcomeLabel = outcomeIdx === 0 ? label0 : label1;

  // Match outcome buttons on 2-way sports/spreads to real team logos when applicable
  const sideVisualForOutcome = (idx: 0 | 1, rawLbl: string) => {
    if (!isTwoWaySportsOutcomes) return null;
    if (matchup && matchup.kind === "two-way" && market.id === matchup.primaryMarket.id) {
      return idx === 0 ? matchup.leftVisual : matchup.rightVisual;
    }
    const low = rawLbl.toLowerCase();
    if (matchup) {
      if (low.includes(matchup.leftName.toLowerCase()) || low.startsWith(`${matchup.leftVisual.abbr.toLowerCase()} `)) {
        return matchup.leftVisual;
      }
      if (low.includes(matchup.rightName.toLowerCase()) || low.startsWith(`${matchup.rightVisual.abbr.toLowerCase()} `)) {
        return matchup.rightVisual;
      }
    }
    const cleaned = rawLbl.replace(/\s+[+-]\d+\.?\d*$/, "").trim();
    if (/^(over|under)$/i.test(cleaned)) return null;
    return resolveTeamVisual(cleaned, idx, event.teams);
  };

  const vis0 = sideVisualForOutcome(0, label0);
  const vis1 = sideVisualForOutcome(1, label1);

  const numAmount = Number(amountStr) || 0;
  const isPayUsdc =
    payToken.code.toUpperCase() === "USDC" && (!payToken.issuer || payToken.issuer === PREDICT_USDC_ISSUER);
  const needsSwap = mode === "BUY" && !isPayUsdc && Boolean(usdcToken);
  const swapBase = needsSwap && numAmount > 0 ? toBase(amountStr, payToken.decimals) : null;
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
  const totalFeeUsd = mode === "BUY" ? feeUsd + circleForwardEst : 0;
  const netBetUsd = Math.max(0, rawUsdcIn - totalFeeUsd);
  const maxBuyPrice = Math.min(0.99, Number((effectiveAsk * (1 + slippagePct / 100)).toFixed(4)));

  const matchedPosValueUsd = matchedPos
    ? matchedPos.valueUsd > 0
      ? matchedPos.valueUsd
      : matchedPos.shares * effectiveBid
    : 0;
  const sellUnits =
    mode === "SELL" && matchedPos
      ? numAmount >= matchedPosValueUsd - 0.01 && matchedPosValueUsd > 0
        ? matchedPos.shares
        : effectiveBid > 0
          ? Math.min(matchedPos.shares, numAmount / effectiveBid)
          : 0
      : 0;
  const sellInsufficient =
    mode === "SELL" && Boolean(matchedPos) && numAmount > matchedPosValueUsd + 0.02;

  const estPayoutUnits = mode === "BUY" ? (effectiveAsk > 0 ? netBetUsd / effectiveAsk : 0) : sellUnits;
  const potentialPayout = mode === "BUY" ? estPayoutUnits : sellUnits * effectiveBid;
  const roiPct = netBetUsd > 0 ? ((potentialPayout - netBetUsd) / netBetUsd) * 100 : 0;
  const usdEquivText =
    mode === "BUY"
      ? numAmount > 0
        ? rawUsdcIn > 0
          ? `≈${formatUsd(rawUsdcIn)}`
          : "—"
        : `≈${formatUsd(0)}`
      : `≈${formatUsd(numAmount > 0 ? numAmount : 0)}`;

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
        outcome: activeOutcomeLabel,
        negRisk: market.negRisk,
        amountUsd: Number(rawUsdcIn.toFixed(2)),
        maxPrice: maxBuyPrice,
        ...(needsSwap && swapQ.quote ? { swapQuote: swapQ.quote } : {}),
      });

      if (!stepPayload.ok) throw new Error(stepPayload.error || "Order preparation failed.");

      if (stepPayload.mode === "instant") {
        setExecState("done");
        setExecMsg(
          `Order filled (${activeOutcomeLabel}) @ ${fmtCents(stepPayload.avgPrice ?? effectiveAsk)}!`,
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
            `Order filled (${activeOutcomeLabel}) @ ${fmtCents(adv.intent?.avg_price ?? effectiveAsk)}!`,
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
    if (!address || !(sellUnits > 0)) return;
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
        outcome: activeOutcomeLabel,
        shares: sellUnits,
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
        : !(sellUnits > 0) || !matchedPos || sellInsufficient));

  const ctaLabel = geoblocked
    ? "Unavailable in your region"
    : !isConnected
      ? "Connect Wallet to Predict"
      : watchOnly
        ? "Watch-only wallet"
        : busy
          ? "Executing…"
          : numAmount <= 0
            ? "Enter amount"
            : mode === "SELL"
              ? !matchedPos
                ? "No position held"
                : sellInsufficient
                  ? "Exceeds position value"
                  : `Sell ${activeOutcomeLabel}`
              : payInsufficient
                ? `Insufficient ${payToken?.code ?? "balance"}`
                : rawUsdcIn < 1
                  ? "Minimum $1.00 bet"
                  : usingCredit
                    ? `Instant Bet ${formatUsd(rawUsdcIn)}`
                    : `Bet ${formatUsd(rawUsdcIn)} via ${payToken?.code ?? "USDC"}`;

  const executeClaim = async () => {
    if (!activeWallet || !address || !claimablePos) return;
    setBusy(true);
    setExecState("ordering");
    setExecMsg(`Claiming ${claimablePos.outcome} winnings gaslessly…`);
    try {
      const r = await authedPost<{ ok?: boolean; intentId?: string; keptInCredit?: boolean; error?: string }>(
        "/api/predict/claim",
        {
          address,
          conditionId: claimablePos.conditionId,
          indexSets: [1, 2],
          negRisk: claimablePos.negRisk,
          shares: claimablePos.shares,
          question: claimablePos.title,
        },
      );
      if (!r.ok) throw new Error(r.error || "Claim failed.");
      if (r.keptInCredit || !r.intentId) {
        setExecState("done");
        setExecMsg("Winnings redeemed into your Safe balance for instant <1s re-bets!");
        onCompleted();
        return;
      }

      setExecMsg("Awaiting Circle CCTP attestation (~8s) back to Stellar…");
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline) {
        const adv = await authedPost<{ ok?: boolean; stellarClaimXdr?: string }>(
          "/api/predict/intent/advance",
          { address, intentId: r.intentId },
        );
        if (adv.stellarClaimXdr) {
          setExecMsg("Confirm in your Stellar wallet to receive USDC!");
          await signAndSend(adv.stellarClaimXdr, activeWallet, undefined, { kind: "predict", protocol: "cctp" });
          refreshAfterTx(address, "predict");
          setExecState("done");
          setExecMsg("USDC winnings delivered to your Stellar wallet!");
          onCompleted();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      setExecState("credited");
      setExecMsg("Still confirming Circle attestation — finish claiming in Your Positions shortly.");
    } catch (e) {
      setExecState("error");
      setExecMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const hasSelectionDropdown =
    event.markets.length > 1 && !isMultiLegMatchup && Boolean(onSelectMarket);
  const selectionMenuOpen = Boolean(selectionAnchor);
  const activeStrike = parseStrikeLabel(
    market.groupItemTitle || market.question,
    market.question,
    event.title,
  );
  const headerImg =
    market.image && market.image !== event.image ? market.image : event.image;

  const ticketHeader = (
    <>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left" }}>
        {fastMeta ? (
          <CoinIcon id={fastMeta.asset} src={event.image} size="2.875rem" square />
        ) : eventCoin ? (
          <CoinIcon id={eventCoin.id} src={headerImg} size="2.875rem" square />
        ) : headerImg ? (
          <Box
            component="img"
            src={headerImg}
            alt={event.title}
            sx={{
              width: "2.875rem",
              height: "2.875rem",
              borderRadius: "0.625rem",
              objectFit: "cover",
              flexShrink: 0,
              backgroundColor: "surfaceBg.softInset",
            }}
          />
        ) : null}

        <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.18rem", alignItems: "flex-start" }}>
          {hasSelectionDropdown ? (
            <>
              <Typography
                noWrap
                sx={{
                  width: "100%",
                  fontSize: "0.875rem",
                  fontWeight: 500,
                  color: "grey.200",
                  lineHeight: 1.3,
                }}
              >
                {event.title}
              </Typography>
              <ButtonBase
                onClick={(e) => setSelectionAnchor(e.currentTarget)}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.3rem",
                  maxWidth: "100%",
                  borderRadius: "0.375rem",
                  py: "0.05rem",
                  pr: "0.15rem",
                  textAlign: "left",
                  "&:hover": { opacity: 0.86 },
                }}
              >
                {activeStrike.dir && <StrikeArrowIcon dir={activeStrike.dir} color="common.black" />}
                <Typography
                  noWrap
                  sx={{
                    fontSize: "1.0625rem",
                    fontWeight: 800,
                    color: "common.black",
                    lineHeight: 1.25,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {activeStrike.text}
                </Typography>
                <KeyboardArrowDownRoundedIcon
                  sx={{
                    fontSize: "1.2rem",
                    color: "grey.200",
                    flexShrink: 0,
                    transform: selectionMenuOpen ? "rotate(180deg)" : "none",
                    transition: "transform 160ms ease",
                  }}
                />
              </ButtonBase>
            </>
          ) : (
            <Typography
              sx={{
                fontSize: "0.9375rem",
                fontWeight: 700,
                color: "common.black",
                lineHeight: 1.3,
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {event.title}
            </Typography>
          )}
        </Box>
      </Box>

      {hasSelectionDropdown && (
        <Menu
          anchorEl={selectionAnchor}
          open={selectionMenuOpen}
          onClose={() => setSelectionAnchor(null)}
          slotProps={{
            paper: {
              elevation: 0,
              sx: {
                mt: "0.45rem",
                minWidth: "16.5rem",
                maxWidth: "22rem",
                maxHeight: "20.5rem",
                p: "0.375rem",
                borderRadius: "0.75rem",
                backgroundColor: "surfaceBg.section",
                backgroundImage: "none",
                border: (t) =>
                  `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255,255,255,0.12)" : t.palette.border.main600}`,
                boxShadow: "0 16px 36px rgba(0,0,0,0.45)",
              },
            },
            list: {
              sx: { p: 0, display: "flex", flexDirection: "column", gap: "0.15rem" },
            },
          }}
        >
          {event.markets.map((m) => {
            const isSelected = m.id === market.id;
            const mStrike = parseStrikeLabel(m.groupItemTitle || m.question, m.question, event.title);
            const mProb = isSelected ? yesProb : (m.outcomePrices[0] ?? 0.5);
            const subAvatar = m.image && m.image !== event.image ? m.image : null;
            const mClosed = Boolean(m.closed || !m.acceptingOrders);

            return (
              <MenuItem
                key={m.id}
                selected={isSelected}
                onClick={() => {
                  onSelectMarket?.(m, outcomeIdx);
                  setSelectionAnchor(null);
                }}
                sx={{
                  borderRadius: "0.5rem",
                  px: "0.625rem",
                  py: "0.5rem",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                  backgroundColor: isSelected ? "surfaceBg.softInset" : "transparent",
                  "&.Mui-selected": { backgroundColor: "surfaceBg.softInset" },
                  "&.Mui-selected:hover": { backgroundColor: "surfaceBg.pill" },
                  "&:hover": { backgroundColor: "surfaceBg.pill" },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", minWidth: 0 }}>
                  {subAvatar ? (
                    <Box
                      component="img"
                      src={subAvatar}
                      alt={mStrike.text}
                      sx={{ width: "1.375rem", height: "1.375rem", borderRadius: "0.375rem", objectFit: "cover", flexShrink: 0 }}
                    />
                  ) : mStrike.dir ? (
                    <StrikeArrowIcon dir={mStrike.dir} color={isSelected ? "common.black" : "grey.200"} />
                  ) : null}
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "0.875rem",
                      fontWeight: isSelected ? 700 : 600,
                      color: mClosed ? "grey.200" : "common.black",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {mStrike.text}
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", flexShrink: 0 }}>
                  <Typography
                    sx={{
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                      color: mClosed ? "grey.200" : "#4ADE80",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {mClosed ? "Closed" : fmtCents(mProb)}
                  </Typography>
                  {isSelected && <CheckRoundedIcon sx={{ fontSize: "1rem", color: "common.black" }} />}
                </Box>
              </MenuItem>
            );
          })}
        </Menu>
      )}
    </>
  );

  if (effectiveResolution.isClosed) {
    const resolvedWithWinner = Boolean(effectiveResolution.isResolved && effectiveResolution.winnerLabel);
    return (
      <Box
        sx={{
          borderRadius: "0.875rem",
          p: "1.25rem",
          backgroundColor: "surfaceBg.section",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: "1rem",
        }}
      >
        {ticketHeader}
        <Box
          sx={{
            width: "3rem",
            height: "3rem",
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            backgroundColor: resolvedWithWinner ? "#2563EB" : "rgba(245,158,11,0.16)",
            color: resolvedWithWinner ? "#FFFFFF" : "#FBBF24",
          }}
        >
          {resolvedWithWinner ? (
            <CheckRoundedIcon sx={{ fontSize: "1.625rem" }} />
          ) : (
            <ScheduleRoundedIcon sx={{ fontSize: "1.5rem" }} />
          )}
        </Box>

        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
          <Typography
            sx={{
              fontSize: resolvedWithWinner ? "1.25rem" : "1.125rem",
              fontWeight: 800,
              color: resolvedWithWinner ? "#3B82F6" : "common.black",
              lineHeight: 1.25,
            }}
          >
            {resolvedWithWinner
              ? `Outcome: ${effectiveResolution.winnerLabel}`
              : "Market Closed"}
          </Typography>
          <Typography sx={{ fontSize: "0.875rem", color: "grey.200", lineHeight: 1.4 }}>
            {resolvedWithWinner
              ? effectiveResolution.subtitle
              : `Awaiting final outcome resolution · ${effectiveResolution.subtitle}`}
          </Typography>
        </Box>

        {claimablePos && isConnected && (
          <Box
            sx={{
              width: "100%",
              mt: "0.25rem",
              p: "0.875rem",
              borderRadius: "0.75rem",
              backgroundColor: "rgba(16,185,129,0.1)",
              display: "flex",
              flexDirection: "column",
              gap: "0.625rem",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", color: "#34D399" }}>
                <EmojiEventsRoundedIcon sx={{ fontSize: "1rem" }} />
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700 }}>
                  Won {claimablePos.outcome}
                </Typography>
              </Box>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 800, color: "#34D399", fontVariantNumeric: "tabular-nums" }}>
                {formatUsd(claimablePos.valueUsd || claimablePos.shares)}
              </Typography>
            </Box>
            <Button
              variant="contained"
              fullWidth
              disabled={busy || watchOnly}
              onClick={() => void executeClaim()}
              sx={{
                height: "2.5rem",
                borderRadius: "0.625rem",
                fontWeight: 800,
                fontSize: "0.875rem",
                textTransform: "none",
                backgroundColor: "#16A34A",
                color: "#FFFFFF",
                "&:hover": { backgroundColor: "#15803D" },
              }}
            >
              {busy ? "Claiming…" : "Claim Winnings"}
            </Button>
          </Box>
        )}

        {fastMeta && onOpenNextRound && (
          <ButtonBase
            onClick={() => {
              const nowS = Math.floor(Date.now() / 1000);
              const curStart = Math.floor(nowS / fastMeta.intervalSec) * fastMeta.intervalSec;
              const targetStart =
                curStart <= fastMeta.startTime ? fastMeta.startTime + fastMeta.intervalSec : curStart;
              onOpenNextRound(`${fastMeta.asset.toLowerCase()}-updown-${fastMeta.intervalLabel}-${targetStart}`);
            }}
            sx={{
              width: "100%",
              height: "2.75rem",
              borderRadius: "0.75rem",
              backgroundColor: "#FAFAFA",
              color: "#141414",
              fontSize: "0.875rem",
              fontWeight: 700,
              gap: "0.4rem",
              "&:hover": { opacity: 0.92 },
            }}
          >
            Trade Live Round
            <ArrowForwardRoundedIcon sx={{ fontSize: "1rem" }} />
          </ButtonBase>
        )}

        {execState !== "idle" && execMsg && (
          <Alert
            severity={execState === "done" ? "success" : execState === "error" ? "error" : "info"}
            sx={{ width: "100%", borderRadius: "0.75rem", fontSize: "0.8125rem", textAlign: "left" }}
          >
            {execMsg}
          </Alert>
        )}
      </Box>
    );
  }

  return (
    <Box
      sx={{
        borderRadius: "0.875rem",
        p: "1.25rem",
        backgroundColor: "surfaceBg.section",
        display: "flex",
        flexDirection: "column",
        gap: "1rem",
      }}
    >
      {/* Contextual Market Header + Selection Dropdown */}
      {ticketHeader}

      {/* Buy / Sell underline tab bar matching Polymarket ticket */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: (t) =>
            `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255,255,255,0.08)" : t.palette.border.main600}`,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "1.25rem" }}>
          {(["BUY", "SELL"] as const).map((m) => {
            const active = mode === m;
            return (
              <ButtonBase
                key={m}
                onClick={() => setMode(m)}
                sx={{
                  position: "relative",
                  pb: "0.625rem",
                  pt: "0.15rem",
                  fontSize: "0.9375rem",
                  fontWeight: active ? 700 : 600,
                  color: active ? "common.black" : "grey.200",
                  transition: "color 160ms ease",
                  "&:hover": { color: "common.black" },
                  "&::after": active
                    ? {
                        content: '""',
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: "-0.0625rem",
                        height: "0.125rem",
                        borderRadius: "999rem",
                        backgroundColor: "common.black",
                      }
                    : undefined,
                }}
              >
                {m === "BUY" ? "Buy" : "Sell"}
              </ButtonBase>
            );
          })}
        </Box>
        <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "grey.200", pb: "0.5rem" }}>
          Market
        </Typography>
      </Box>

      {/* Multi-leg H2H team switcher (3-way Soccer with Draw or 2-market X vs Y) with team logos */}
      {isMultiLegMatchup && matchup && onSelectMarket && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: matchup.drawMarket ? "1fr auto 1fr" : "1fr 1fr",
            gap: "0.45rem",
          }}
        >
          {(() => {
            const leftActive = market.id === matchup.leftMarket.id;
            return (
              <ButtonBase
                onClick={() => onSelectMarket(matchup.leftMarket, 0)}
                sx={{
                  height: "2.625rem",
                  px: "0.625rem",
                  borderRadius: "0.75rem",
                  gap: "0.45rem",
                  justifyContent: "space-between",
                  backgroundColor: leftActive ? matchup.leftVisual.buttonBg : "surfaceBg.softInset",
                  color: leftActive ? matchup.leftVisual.buttonText : "common.black",
                  transition: "background-color 150ms ease",
                  "&:hover": {
                    backgroundColor: leftActive ? matchup.leftVisual.buttonBg : "surfaceBg.pill",
                  },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", minWidth: 0 }}>
                  <TeamLogoBadge
                    logo={matchup.leftVisual.logo}
                    fallbackLogo={matchup.leftVisual.fallbackLogo}
                    abbr={matchup.leftVisual.abbr}
                    bg={matchup.leftVisual.bg}
                    size="1.375rem"
                    framed={leftActive}
                  />
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "0.78125rem",
                      fontWeight: 700,
                      color: leftActive ? matchup.leftVisual.buttonText : "grey.200",
                    }}
                  >
                    {matchup.leftVisual.abbr}
                  </Typography>
                </Box>
                <Typography
                  component="div"
                  sx={{
                    fontSize: "0.8125rem",
                    fontWeight: 800,
                    color: leftActive ? matchup.leftVisual.buttonText : matchup.color0,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <RollingText value={fmtCents(matchup.leftProb)} />
                </Typography>
              </ButtonBase>
            );
          })()}

          {matchup.drawMarket && matchup.drawProb != null && (
            <ButtonBase
              onClick={() => onSelectMarket(matchup.drawMarket!, 0)}
              sx={{
                height: "2.625rem",
                px: "0.7rem",
                borderRadius: "0.75rem",
                gap: "0.35rem",
                backgroundColor: market.id === matchup.drawMarket.id ? "#404040" : "surfaceBg.softInset",
                color: "#FAFAFA",
                transition: "background-color 150ms ease",
              }}
            >
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 700 }}>Draw</Typography>
              <Typography component="div" sx={{ fontSize: "0.8125rem", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                <RollingText value={fmtCents(matchup.drawProb)} />
              </Typography>
            </ButtonBase>
          )}

          {(() => {
            const rightActive = market.id === matchup.rightMarket.id;
            return (
              <ButtonBase
                onClick={() => onSelectMarket(matchup.rightMarket, 0)}
                sx={{
                  height: "2.625rem",
                  px: "0.625rem",
                  borderRadius: "0.75rem",
                  gap: "0.45rem",
                  justifyContent: "space-between",
                  backgroundColor: rightActive ? matchup.rightVisual.buttonBg : "surfaceBg.softInset",
                  color: rightActive ? matchup.rightVisual.buttonText : "common.black",
                  transition: "background-color 150ms ease",
                  "&:hover": {
                    backgroundColor: rightActive ? matchup.rightVisual.buttonBg : "surfaceBg.pill",
                  },
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", minWidth: 0 }}>
                  <TeamLogoBadge
                    logo={matchup.rightVisual.logo}
                    fallbackLogo={matchup.rightVisual.fallbackLogo}
                    abbr={matchup.rightVisual.abbr}
                    bg={matchup.rightVisual.bg}
                    size="1.375rem"
                    framed={rightActive}
                  />
                  <Typography
                    noWrap
                    sx={{
                      fontSize: "0.78125rem",
                      fontWeight: 700,
                      color: rightActive ? matchup.rightVisual.buttonText : "grey.200",
                    }}
                  >
                    {matchup.rightVisual.abbr}
                  </Typography>
                </Box>
                <Typography
                  component="div"
                  sx={{
                    fontSize: "0.8125rem",
                    fontWeight: 800,
                    color: rightActive ? matchup.rightVisual.buttonText : matchup.color1,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <RollingText value={fmtCents(matchup.rightProb)} />
                </Typography>
              </ButtonBase>
            );
          })()}
        </Box>
      )}

      {/* Primary Outcome Buttons (centered Yes 64¢ / No 35¢ style, with team logos on 2-way sports) */}
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.625rem" }}>
        {([0, 1] as const).map((idx) => {
          const isZero = idx === 0;
          const active = outcomeIdx === idx;
          const rawLabel = isZero ? label0 : label1;
          const vis = isZero ? vis0 : vis1;
          const btnLabel = vis && rawLabel.length > 8 ? vis.abbr : rawLabel;
          const px = isZero ? yesProb : noProb;
          const accentFill = vis ? vis.buttonBg : isZero ? "#15803D" : "#DC2626";
          const hoverFill = vis ? vis.buttonBg : isZero ? "#166534" : "#B91C1C";
          const activeText = vis ? vis.buttonText : "#FFFFFF";
          const activeSubText = vis ? vis.buttonText : isZero ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.88)";

          return (
            <ButtonBase
              key={idx}
              onClick={() => onOutcomeChange(idx)}
              sx={{
                height: "3rem",
                px: "0.75rem",
                borderRadius: "0.625rem",
                display: "flex",
                alignItems: "center",
                justifyContent: vis ? "space-between" : "center",
                gap: "0.35rem",
                backgroundColor: active ? accentFill : "transparent",
                border: (t) =>
                  active
                    ? `0.0625rem solid ${accentFill}`
                    : `0.0625rem solid ${t.palette.mode === "dark" ? "rgba(255,255,255,0.12)" : t.palette.border.main600}`,
                color: active ? activeText : "grey.200",
                transition: "background-color 160ms ease, border-color 160ms ease, color 160ms ease",
                "&:hover": {
                  backgroundColor: active ? hoverFill : "surfaceBg.softInset",
                },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", minWidth: 0 }}>
                {vis && (
                  <TeamLogoBadge
                    logo={vis.logo}
                    fallbackLogo={vis.fallbackLogo}
                    abbr={vis.abbr}
                    bg={vis.bg}
                    size="1.375rem"
                    framed={active}
                  />
                )}
                <Typography
                  noWrap
                  sx={{
                    fontSize: "0.9375rem",
                    fontWeight: 700,
                    color: active ? activeSubText : "grey.200",
                  }}
                >
                  {btnLabel}
                </Typography>
              </Box>
              <Typography
                component="div"
                sx={{
                  fontSize: "0.9375rem",
                  fontWeight: 800,
                  color: active ? activeText : "grey.200",
                  fontVariantNumeric: "tabular-nums",
                  flexShrink: 0,
                }}
              >
                <RollingText value={fmtCents(px)} />
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      {/* Swap-matched Amount Panel + Top-Right Balance + TokenPill + Quick-Add Pills */}
      <AmountPanel>
        <SpaceRow>
          <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
            Amount
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem", minWidth: 0 }}>
            {mode === "BUY" && usingCredit && (
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.18rem",
                  px: "0.45rem",
                  py: "0.1rem",
                  borderRadius: "999rem",
                  backgroundColor: "rgba(16,185,129,0.15)",
                  color: "#34D399",
                  fontSize: "0.6875rem",
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                <BoltRoundedIcon sx={{ fontSize: "0.78rem" }} />
                Instant
              </Box>
            )}
            <Typography
              noWrap
              sx={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: payInsufficient || sellInsufficient ? "error.main" : "grey.200",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {mode === "BUY"
                ? isPayUsdc && portfolio.cash.totalCashUsd > (payToken?.balance ?? 0)
                  ? `Bal: ${formatUsd(portfolio.cash.totalCashUsd)}`
                  : `Bal: ${payToken ? formatAmount(payToken.balance, 2) : "0"} ${payToken?.code ?? "USDC"}`
                : `Bal: ${formatUsd(matchedPosValueUsd)}`}
            </Typography>
          </Box>
        </SpaceRow>

        <SpaceRow>
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
            <AmountInput
              placeholder="0"
              value={amountStr}
              inputProps={{ inputMode: "decimal", "aria-label": "Amount" }}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmountStr(e.target.value)}
            />
            {mode === "BUY" && !isPayUsdc && numAmount > 0 && (
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                {usdEquivText}
              </Typography>
            )}
          </Box>

          {mode === "BUY" ? (
            <TokenPill onClick={() => setPickerOpen(true)}>
              <TokenLogo code={payToken.code} issuer={payToken.issuer} size="2rem" />
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
                {payToken.code}
              </Typography>
              <KeyboardArrowDown sx={{ fontSize: "1rem", color: "grey.200" }} />
            </TokenPill>
          ) : (
            <TokenPill disableRipple sx={{ cursor: "default", "&:hover": { backgroundColor: "overlay.white08" } }}>
              <TokenLogo code="USDC" issuer={PREDICT_USDC_ISSUER} size="2rem" />
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black", pr: "0.25rem" }}>
                USDC
              </Typography>
            </TokenPill>
          )}
        </SpaceRow>

        {/* Quick-add increment pills (+$1, +$10, +$100) right-aligned with clean top spacing */}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.4rem", mt: "0.5rem" }}>
          {QUICK_ADD_USD.map((inc) => (
            <SmallPill
              key={inc}
              onClick={() => {
                if (mode === "BUY") {
                  if (needsSwap && payToken?.price && payToken.price > 0) {
                    const next = Number((numAmount + inc / payToken.price).toFixed(4));
                    setAmountStr(String(next));
                  } else {
                    const next = Number((numAmount + inc).toFixed(2));
                    setAmountStr(String(next));
                  }
                } else {
                  const rawNext = numAmount + inc;
                  const capped = matchedPosValueUsd > 0 ? Math.min(matchedPosValueUsd, rawNext) : rawNext;
                  setAmountStr(Number(capped.toFixed(2)).toString());
                }
              }}
              sx={{
                height: "1.875rem",
                px: "0.75rem",
                borderRadius: "0.5rem",
                fontSize: "0.75rem",
                fontWeight: 700,
                color: "common.black",
                backgroundColor: "overlay.white06",
                fontVariantNumeric: "tabular-nums",
                "&:hover": { backgroundColor: "overlay.white12" },
              }}
            >
              +${inc}
            </SmallPill>
          ))}
        </Box>

        {needsSwap && swapQ.quoting && (
          <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
            Quoting best Stellar DEX route → USDC…
          </Typography>
        )}
        {needsSwap && swapQ.quoteError && (
          <Typography sx={{ fontSize: "0.75rem", color: "#FB7185" }}>{swapQ.quoteError}</Typography>
        )}
      </AmountPanel>

      {/* Potential Payout + Collapsible Details — shown only once an amount is entered */}
      {numAmount > 0 && (
        <Box
          sx={{
            borderRadius: "0.75rem",
            backgroundColor: "surfaceBg.softInset",
            border: (t) =>
              `0.0625rem solid ${t.palette.mode === "dark" ? t.palette.surfaceBg.softInsetStrong : t.palette.border.main600}`,
            overflow: "hidden",
          }}
        >
          {/* Potential Payout / Est. Receive row */}
          <Box
            sx={{
              px: "0.9375rem",
              py: "0.8125rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
            }}
          >
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.1rem" }}>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
                {mode === "BUY" ? "Potential payout" : "Est. receive"}
              </Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                Avg. price {fmtCents(mode === "BUY" ? effectiveAsk : effectiveBid)}
              </Typography>
            </Box>
            <Typography
              component="div"
              sx={{
                fontSize: "1.0625rem",
                fontWeight: 800,
                color: mode === "BUY" ? "#34D399" : "common.black",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              <RollingText
                value={
                  mode === "BUY"
                    ? `${formatUsd(potentialPayout)} (+${Math.max(0, roiPct).toFixed(0)}%)`
                    : formatUsd(potentialPayout)
                }
              />
            </Typography>
          </Box>

          {/* Collapsible Details toggle */}
          <ButtonBase
            onClick={() => setDetailsOpen((prev) => !prev)}
            sx={{
              width: "100%",
              px: "0.9375rem",
              py: "0.625rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: (t) => `0.0625rem solid ${t.palette.overlay.white08}`,
              "&:hover": { backgroundColor: "overlay.white04" },
            }}
          >
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
              Details
            </Typography>
            <KeyboardArrowDownRoundedIcon
              sx={{
                fontSize: "1.125rem",
                color: "grey.200",
                transform: detailsOpen ? "rotate(180deg)" : "none",
                transition: "transform 180ms ease",
              }}
            />
          </ButtonBase>

          <Collapse in={detailsOpen} timeout={180}>
            <Box
              sx={{
                px: "0.9375rem",
                pb: "0.875rem",
                pt: "0.25rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.625rem",
              }}
            >
              {/* Combined Fee */}
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <Tooltip
                  title={
                    mode === "BUY"
                      ? usingCredit
                        ? "0.10% Seidar execution fee ($0 bridge fee when using Safe balance). Polymarket maker orders have 0% fee; market orders include Polymarket's dynamic category spread in the book price."
                        : "Combined 0.10% execution fee and ~$0.06 Circle CCTP V2 forwarding fee."
                      : "Gasless CLOB sell execution."
                  }
                  arrow
                  placement="top"
                >
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200", cursor: "help" }}>
                    <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Fee</Typography>
                    <InfoOutlinedIcon sx={{ fontSize: "0.85rem", color: "grey.200" }} />
                  </Box>
                </Tooltip>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                  {mode === "BUY" && rawUsdcIn > 0 && !usingCredit
                    ? `~${formatUsd(totalFeeUsd)}`
                    : formatUsd(totalFeeUsd)}
                </Typography>
              </Box>

              {/* Slippage tolerance + inline selector */}
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <Tooltip
                  title="If odds move past your slippage cap while executing, the order cancels cleanly and your USDC stays safely in your account for an instant retry or withdrawal."
                  arrow
                  placement="top"
                >
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", color: "grey.200", cursor: "help" }}>
                    <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Slippage</Typography>
                    <InfoOutlinedIcon sx={{ fontSize: "0.85rem", color: "grey.200" }} />
                  </Box>
                </Tooltip>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  {SLIPPAGES.map((s) => (
                    <ButtonBase
                      key={s}
                      onClick={() => setSlippagePct(s)}
                      sx={{
                        px: "0.45rem",
                        height: "1.5rem",
                        borderRadius: "0.375rem",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                        backgroundColor: slippagePct === s ? "common.black" : "overlay.white06",
                        color: slippagePct === s ? "surfaceBg.section" : "grey.200",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {s}%
                    </ButtonBase>
                  ))}
                </Box>
              </Box>

              {/* Worst-case execution price */}
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                  {mode === "BUY" ? "Max price" : "Min price"}
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                  {fmtCents(
                    mode === "BUY"
                      ? maxBuyPrice
                      : Math.max(0.01, Number((effectiveBid * (1 - slippagePct / 100)).toFixed(4))),
                  )}
                </Typography>
              </Box>
            </Box>
          </Collapse>
        </Box>
      )}

      {/* Primary Action Button */}
      <Button
        variant="contained"
        fullWidth
        disabled={ctaDisabled}
        onClick={() => (!isConnected ? openConnectModal() : mode === "BUY" ? void executeBuy() : void executeSell())}
        sx={{
          height: "3rem",
          borderRadius: "0.75rem",
          fontWeight: 800,
          fontSize: "0.9375rem",
          textTransform: "none",
          backgroundColor: isTwoWaySportsOutcomes ? "#2563EB" : outcomeIdx === 0 ? "#16A34A" : "#DC2626",
          color: "#FFFFFF",
          "&:hover": {
            backgroundColor: isTwoWaySportsOutcomes ? "#1D4ED8" : outcomeIdx === 0 ? "#15803D" : "#B91C1C",
          },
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
