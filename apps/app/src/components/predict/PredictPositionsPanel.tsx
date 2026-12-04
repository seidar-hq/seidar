"use client";

import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { keyframes } from "@mui/system";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import EmojiEventsRoundedIcon from "@mui/icons-material/EmojiEventsRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { ConnectPill } from "@/components/trade/TradeLocked";
import Skeleton from "@/components/common/Skeleton";
import { formatAmount, formatUsd, shortAddress } from "@/lib/format";
import { refreshAfterTx, signAndSend } from "@/lib/tx";
import { useWallet } from "@/wallet/WalletContext";
import {
  fmtCents,
  usePredictActions,
  type PredictPortfolio,
  type PredictPosition,
} from "./usePredict";

const glow = keyframes`
  0%, 100% { box-shadow: 0 0 0 rgba(16,185,129,0); }
  50% { box-shadow: 0 0 24px rgba(16,185,129,0.22); }
`;

export function PredictPositionsPanel({
  portfolio,
  loading,
  onSelectEvent,
  onRefresh,
}: {
  portfolio: PredictPortfolio;
  loading: boolean;
  onSelectEvent: (slug: string) => void;
  onRefresh: () => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const { authedPost } = usePredictActions();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ tone: "info" | "success" | "error"; text: string } | null>(null);

  if (!isConnected) {
    return (
      <Box
        sx={{
          borderRadius: "0.875rem",
          p: "3rem 1.5rem",
          backgroundColor: "surfaceBg.section",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "1rem",
          textAlign: "center",
        }}
      >
        <EmojiEventsRoundedIcon sx={{ fontSize: "2.5rem", color: "grey.200" }} />
        <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black" }}>
          Connect your Stellar wallet to track &amp; settle predictions
        </Typography>
        <Typography sx={{ fontSize: "0.875rem", color: "grey.200", maxWidth: "30rem" }}>
          Your Freighter or Lobstr wallet deterministically controls your gasless Polymarket Safe. Any device loads your exact same positions automatically.
        </Typography>
        <ConnectPill onClick={openConnectModal} />
      </Box>
    );
  }

  const address = activeWallet?.address ?? "";

  const finalizeStellarClaim = async (intentId: string, label: string) => {
    if (!activeWallet) return;
    setStatusMsg({ tone: "info", text: `${label}: awaiting Circle CCTP Fast Transfer attestation (~8s)…` });
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const adv = await authedPost<{
        ok?: boolean;
        intent?: { status: string };
        stellarClaimXdr?: string;
        error?: string;
      }>("/api/predict/intent/advance", { address, intentId });
      if (adv.stellarClaimXdr) {
        setStatusMsg({ tone: "info", text: "Confirm in your Stellar wallet to receive USDC!" });
        await signAndSend(adv.stellarClaimXdr, activeWallet, undefined, { kind: "predict", protocol: "cctp" });
        refreshAfterTx(address, "predict");
        setStatusMsg({ tone: "success", text: "USDC delivered to your Stellar wallet!" });
        onRefresh();
        return;
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
    setStatusMsg({ tone: "info", text: "Still confirming Circle attestation — click Sign & Collect below shortly." });
  };

  const handleToggleKeepCredit = async (next: boolean) => {
    try {
      await authedPost("/api/predict/settings", { address, keepCredit: next });
      onRefresh();
    } catch (e) {
      setStatusMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const handleWithdrawCredit = async () => {
    setBusyId("withdraw");
    setStatusMsg({ tone: "info", text: "Initiating Circle CCTP V2 Fast Transfer (~8s) back to Stellar…" });
    try {
      const r = await authedPost<{ ok?: boolean; intentId?: string; usdOut?: number; error?: string }>(
        "/api/predict/withdraw",
        { address },
      );
      if (!r.ok || !r.intentId) throw new Error(r.error || "Withdraw failed.");
      await finalizeStellarClaim(r.intentId, `Withdrawing $${(r.usdOut ?? 0).toFixed(2)}`);
    } catch (e) {
      setStatusMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimWin = async (pos: PredictPosition) => {
    setBusyId(pos.tokenId);
    setStatusMsg({ tone: "info", text: `Redeeming "${pos.title}" gaslessly…` });
    try {
      const r = await authedPost<{ ok?: boolean; intentId?: string; keptInCredit?: boolean; error?: string }>(
        "/api/predict/claim",
        {
          address,
          conditionId: pos.conditionId,
          indexSets: [1, 2],
          negRisk: pos.negRisk,
          shares: pos.shares,
          question: pos.title,
        },
      );
      if (!r.ok) throw new Error(r.error || "Claim failed.");
      if (r.keptInCredit || !r.intentId) {
        setStatusMsg({ tone: "success", text: "Winnings redeemed into your Safe balance for instant <1s re-bets!" });
        onRefresh();
      } else {
        await finalizeStellarClaim(r.intentId, "Claiming winnings");
      }
    } catch (e) {
      setStatusMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickSell = async (pos: PredictPosition) => {
    setBusyId(pos.tokenId);
    setStatusMsg({ tone: "info", text: `Selling ${formatAmount(pos.shares, 1)} ${pos.outcome} shares…` });
    try {
      const r = await authedPost<{ ok?: boolean; intentId?: string; keptInCredit?: boolean; error?: string }>(
        "/api/predict/sell",
        {
          address,
          tokenId: pos.tokenId,
          question: pos.title,
          outcome: pos.outcome,
          shares: pos.shares,
          minPrice: Math.max(0.01, Number((pos.curPrice * 0.96).toFixed(4))),
          negRisk: pos.negRisk,
        },
      );
      if (!r.ok) throw new Error(r.error || "Sell failed.");
      if (r.keptInCredit || !r.intentId) {
        setStatusMsg({ tone: "success", text: "Position sold into your Safe balance!" });
        onRefresh();
      } else {
        await finalizeStellarClaim(r.intentId, "Settling sale proceeds");
      }
    } catch (e) {
      setStatusMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handlePendingStellarClaim = async (intentId: string) => {
    if (!activeWallet) return;
    setBusyId(intentId);
    try {
      const r = await authedPost<{ ok?: boolean; xdr?: string; error?: string }>("/api/predict/withdraw/claim-xdr", {
        address,
        intentId,
      });
      if (!r.ok || !r.xdr) throw new Error(r.error || "Unable to build claim transaction.");
      await signAndSend(r.xdr, activeWallet, undefined, { kind: "predict", protocol: "cctp" });
      refreshAfterTx(address, "predict");
      setStatusMsg({ tone: "success", text: "USDC claimed to your Stellar wallet!" });
      onRefresh();
    } catch (e) {
      setStatusMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const awaitingClaims = portfolio.intents.filter((i) => i.status === "awaiting_claim_tx");

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {/* Top KPI Summary Strip */}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(13.5rem, 1fr))", gap: "0.75rem" }}>
        {[
          { label: "Total Predict Equity", value: formatUsd(portfolio.totals.totalEquityUsd), color: "common.black" },
          { label: "Active Positions", value: formatUsd(portfolio.totals.positionsValueUsd), color: "common.black" },
          { label: "Claimable Wins", value: formatUsd(portfolio.totals.claimableUsd), color: "#34D399" },
          {
            label: "Usable Balance",
            value: formatUsd(portfolio.cash.totalCashUsd),
            sub: portfolio.account.safeAddress ? shortAddress(portfolio.account.safeAddress, 6, 4) : "Not provisioned yet",
            color: "common.black",
          },
        ].map((k) => (
          <Box
            key={k.label}
            sx={{
              p: "1rem 1.125rem",
              borderRadius: "0.875rem",
              backgroundColor: "surfaceBg.section",
              display: "flex",
              flexDirection: "column",
              gap: "0.25rem",
            }}
          >
            <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "grey.200" }}>{k.label}</Typography>
            <Typography sx={{ fontSize: "1.5rem", fontWeight: 800, color: k.color, fontVariantNumeric: "tabular-nums" }}>
              {k.value}
            </Typography>
            {k.sub && <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{k.sub}</Typography>}
          </Box>
        ))}
      </Box>

      {/* Settlement Toggle & Instant Re-bet Setting */}
      <Box
        sx={{
          p: "1rem 1.25rem",
          borderRadius: "0.875rem",
          backgroundColor: "surfaceBg.section",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <BoltRoundedIcon sx={{ color: "#34D399" }} />
          <Box>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
              Keep winnings ready for instant &lt;1s re-bets
            </Typography>
            <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
              When off (default), claims &amp; sales automatically bridge USDC back to your Stellar wallet in ~8s.
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <Switch
            checked={portfolio.account.keepCredit}
            onChange={(e) => void handleToggleKeepCredit(e.target.checked)}
            color="primary"
          />
          {portfolio.cash.totalCashUsd >= 0.5 && (
            <Button
              variant="outlined"
              disabled={busyId === "withdraw"}
              onClick={() => void handleWithdrawCredit()}
              sx={{
                borderRadius: "0.75rem",
                textTransform: "none",
                fontWeight: 700,
                borderColor: "rgba(255,255,255,0.16)",
                color: "common.black",
              }}
            >
              {busyId === "withdraw" ? <CircularProgress size={16} sx={{ mr: "0.5rem" }} /> : null}
              Withdraw {formatUsd(portfolio.cash.totalCashUsd)} to Stellar
            </Button>
          )}
        </Box>
      </Box>

      {statusMsg && (
        <Alert severity={statusMsg.tone} sx={{ borderRadius: "0.875rem" }}>
          {statusMsg.text}
        </Alert>
      )}

      {/* Pending 1-click Stellar Claims */}
      {awaitingClaims.length > 0 && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
            Ready to Collect on Stellar ({awaitingClaims.length})
          </Typography>
          {awaitingClaims.map((it) => (
            <Box
              key={it.id}
              sx={{
                p: "0.875rem 1rem",
                borderRadius: "0.875rem",
                backgroundColor: "surfaceBg.section",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                flexWrap: "wrap",
              }}
            >
              <Box>
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
                  Collect {formatUsd(it.amount_usd)} USDC to your Stellar wallet
                </Typography>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>{it.question}</Typography>
              </Box>
              <Button
                variant="contained"
                disabled={busyId === it.id}
                onClick={() => void handlePendingStellarClaim(it.id)}
                sx={{ borderRadius: "0.75rem", fontWeight: 700, textTransform: "none", backgroundColor: "#FAFAFA", color: "#141414" }}
              >
                {busyId === it.id ? <CircularProgress size={16} sx={{ mr: "0.4rem" }} /> : null}
                Sign &amp; Collect on Stellar
              </Button>
            </Box>
          ))}
        </Box>
      )}

      {/* Claimable Wins */}
      {portfolio.claimable.length > 0 && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "#34D399" }}>
            Claimable Wins ({portfolio.claimable.length})
          </Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(20rem, 1fr))", gap: "0.75rem" }}>
            {portfolio.claimable.map((pos) => (
              <Box
                key={pos.tokenId}
                sx={{
                  p: "1rem",
                  borderRadius: "0.875rem",
                  backgroundColor: "surfaceBg.section",
                  animation: `${glow} 2.6s ease-in-out infinite`,
                  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <Box sx={{ display: "flex", justifyContent: "space-between", gap: "0.75rem" }}>
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>{pos.title}</Typography>
                  <CheckCircleRoundedIcon sx={{ color: "#34D399" }} />
                </Box>
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Typography sx={{ fontSize: "0.8125rem", color: "#A7F3D0" }}>
                    Won ({pos.outcome}) · {formatAmount(pos.shares, 2)} shares
                  </Typography>
                  <Typography sx={{ fontSize: "1.125rem", fontWeight: 800, color: "#34D399" }}>
                    {formatUsd(pos.valueUsd)}
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  fullWidth
                  disabled={busyId === pos.tokenId}
                  onClick={() => void handleClaimWin(pos)}
                  sx={{
                    borderRadius: "0.75rem",
                    fontWeight: 800,
                    textTransform: "none",
                    backgroundColor: "#10B981",
                    "&:hover": { backgroundColor: "#059669" },
                  }}
                >
                  {busyId === pos.tokenId ? <CircularProgress size={16} sx={{ mr: "0.5rem" }} /> : null}
                  {portfolio.account.keepCredit ? "Redeem to Balance" : "Claim to Stellar (~8s)"}
                </Button>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* Open & Resolving Positions */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
          Open Positions ({portfolio.open.length + portfolio.resolving.length})
        </Typography>
        {loading ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(21rem, 1fr))", gap: "0.75rem" }}>
            {[0, 1, 2].map((i) => (
              <Box
                key={i}
                sx={{
                  p: "1rem",
                  borderRadius: "0.875rem",
                  backgroundColor: "surfaceBg.section",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <Skeleton variant="rounded" width="80%" height="1.25rem" />
                <Skeleton variant="rounded" width="55%" height="1rem" />
                <Skeleton variant="rounded" width="100%" height="2.25rem" sx={{ borderRadius: "0.625rem" }} />
              </Box>
            ))}
          </Box>
        ) : portfolio.open.length === 0 && portfolio.resolving.length === 0 ? (
          <Box
            sx={{
              p: "2rem",
              borderRadius: "0.875rem",
              backgroundColor: "surfaceBg.section",
              textAlign: "center",
            }}
          >
            <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
              No active prediction positions yet. Pick any market above to place your first bet straight from Stellar.
            </Typography>
          </Box>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(21rem, 1fr))", gap: "0.75rem" }}>
            {[...portfolio.open, ...portfolio.resolving].map((pos) => (
              <Box
                key={pos.tokenId}
                sx={{
                  p: "1rem",
                  borderRadius: "0.875rem",
                  backgroundColor: "surfaceBg.section",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem" }}>
                  <ButtonBase onClick={() => onSelectEvent(pos.eventSlug)} sx={{ textAlign: "left" }}>
                    <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black", "&:hover": { opacity: 0.85 } }}>
                      {pos.title}
                    </Typography>
                  </ButtonBase>
                  <ButtonBase onClick={() => onSelectEvent(pos.eventSlug)} sx={{ color: "grey.200" }}>
                    <OpenInNewRoundedIcon sx={{ fontSize: "1rem" }} />
                  </ButtonBase>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Box
                    sx={{
                      px: "0.5rem",
                      py: "0.1875rem",
                      borderRadius: "0.5rem",
                      backgroundColor: pos.outcome.toLowerCase().includes("no")
                        ? "rgba(244,63,94,0.16)"
                        : "rgba(16,185,129,0.16)",
                      color: pos.outcome.toLowerCase().includes("no") ? "#FB7185" : "#34D399",
                      fontSize: "0.75rem",
                      fontWeight: 700,
                    }}
                  >
                    {pos.outcome} · {formatAmount(pos.shares, 2)} shares
                  </Box>
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                    Avg {fmtCents(pos.avgPrice)} → Now {fmtCents(pos.curPrice)}
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pt: "0.5rem", borderTop: "0.0625rem solid rgba(255,255,255,0.05)" }}>
                  <Box>
                    <Typography sx={{ fontSize: "0.9375rem", fontWeight: 800, color: "common.black" }}>
                      {formatUsd(pos.valueUsd)}
                    </Typography>
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: pos.pnlUsd >= 0 ? "#34D399" : "#FB7185" }}>
                      {pos.pnlUsd >= 0 ? "+" : ""}
                      {formatUsd(pos.pnlUsd)} ({pos.pnlPct.toFixed(1)}%)
                    </Typography>
                  </Box>

                  {pos.status === "resolving" ? (
                    <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: "#FBBF24" }}>Resolving…</Typography>
                  ) : (
                    <Button
                      variant="outlined"
                      size="small"
                      disabled={busyId === pos.tokenId}
                      onClick={() => void handleQuickSell(pos)}
                      sx={{
                        borderRadius: "0.625rem",
                        textTransform: "none",
                        fontWeight: 700,
                        borderColor: "rgba(255,255,255,0.14)",
                        color: "common.black",
                      }}
                    >
                      {busyId === pos.tokenId ? <CircularProgress size={14} sx={{ mr: "0.35rem" }} /> : null}
                      Sell Now
                    </Button>
                  )}
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}
