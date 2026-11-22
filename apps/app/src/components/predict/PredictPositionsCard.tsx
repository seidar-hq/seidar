"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ShowChartRoundedIcon from "@mui/icons-material/ShowChartRounded";
import { ConnectPill } from "@/components/trade/TradeLocked";
import { formatAmount, formatUsd } from "@/lib/format";
import { useWallet } from "@/wallet/WalletContext";
import { fmtCents, type PredictPortfolio } from "./usePredict";

/**
 * Compact neutral card beside SpotlightHero on the Predict page summarizing open/claimable positions.
 */
export function PredictPositionsCard({
  portfolio,
  loading,
  onSelectEvent,
  onOpenAllPositions,
}: {
  portfolio: PredictPortfolio;
  loading: boolean;
  onSelectEvent: (slug: string) => void;
  onOpenAllPositions: () => void;
}) {
  const { isConnected, openConnectModal } = useWallet();
  const rows = [...portfolio.claimable, ...portfolio.open, ...portfolio.resolving];
  const hasCredit = portfolio.cash.totalCashUsd >= 0.5;

  return (
    <Box
      sx={{
        height: { xs: "auto", lg: "23.5rem" },
        borderRadius: "1.25rem",
        p: "1.25rem",
        backgroundColor: "surfaceBg.section",
        border: "0.0625rem solid",
        borderColor: "border.main1000",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "0.875rem",
        minWidth: 0,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: "common.black" }}>
          Your Positions
        </Typography>
        <ButtonBase
          onClick={onOpenAllPositions}
          sx={{
            gap: "0.25rem",
            px: "0.625rem",
            height: "1.75rem",
            borderRadius: "999rem",
            backgroundColor: "surfaceBg.pill",
            fontSize: "0.75rem",
            fontWeight: 600,
            color: "grey.200",
            "&:hover": { color: "common.black" },
          }}
        >
          Manage <ArrowForwardRoundedIcon sx={{ fontSize: "0.875rem" }} />
        </ButtonBase>
      </Box>

      {!isConnected ? (
        <Box
          sx={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            gap: "0.875rem",
            px: "0.5rem",
          }}
        >
          <Box
            sx={{
              width: "2.75rem",
              height: "2.75rem",
              borderRadius: "0.875rem",
              backgroundColor: "surfaceBg.softInset",
              border: "0.0625rem solid",
              borderColor: "border.main1000",
              display: "grid",
              placeItems: "center",
              color: "grey.200",
            }}
          >
            <ShowChartRoundedIcon />
          </Box>
          <Box>
            <Typography sx={{ fontSize: "0.9375rem", fontWeight: 700, color: "common.black" }}>
              Track live bets &amp; payouts
            </Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", mt: "0.25rem" }}>
              Connect your Stellar wallet to see open contracts and claim winnings in ~8s.
            </Typography>
          </Box>
          <ConnectPill onClick={openConnectModal} />
        </Box>
      ) : (
        <>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <Box
              sx={{
                p: "0.75rem",
                borderRadius: "0.75rem",
                backgroundColor: "surfaceBg.softInset",
                border: "0.0625rem solid",
                borderColor: "surfaceBg.softInsetStrong",
              }}
            >
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Open Value</Typography>
              <Typography sx={{ fontSize: "1.125rem", fontWeight: 700, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                {formatUsd(portfolio.totals.positionsValueUsd)}
              </Typography>
              <Typography
                sx={{
                  fontSize: "0.6875rem",
                  fontWeight: 600,
                  color: portfolio.totals.unrealizedPnlUsd >= 0 ? "green.main" : "error.main",
                }}
              >
                {portfolio.totals.unrealizedPnlUsd >= 0 ? "+" : ""}
                {formatUsd(portfolio.totals.unrealizedPnlUsd)} PnL
              </Typography>
            </Box>

            <Box
              onClick={onOpenAllPositions}
              sx={{
                p: "0.75rem",
                borderRadius: "0.75rem",
                backgroundColor: "surfaceBg.softInset",
                border: "0.0625rem solid",
                borderColor: portfolio.totals.claimableUsd > 0 ? "rgba(16,185,129,0.4)" : "surfaceBg.softInsetStrong",
                cursor: "pointer",
              }}
            >
              <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>Claimable</Typography>
              <Typography
                sx={{
                  fontSize: "1.125rem",
                  fontWeight: 700,
                  color: portfolio.totals.claimableUsd > 0 ? "green.main" : "common.black",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatUsd(portfolio.totals.claimableUsd)}
              </Typography>
              <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>
                {portfolio.claimable.length} ready to claim
              </Typography>
            </Box>
          </Box>

          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "0.45rem",
            }}
          >
            {loading && rows.length === 0 ? (
              <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}>
                <CircularProgress size={20} />
              </Box>
            ) : rows.length === 0 ? (
              <Box
                sx={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  px: "0.5rem",
                }}
              >
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
                  No active predictions yet
                </Typography>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200", mt: "0.25rem" }}>
                  Pick any outcome below to fund and place a bet directly from Stellar.
                </Typography>
              </Box>
            ) : (
              rows.slice(0, 4).map((pos) => (
                <Box
                  key={pos.tokenId}
                  onClick={() => onSelectEvent(pos.eventSlug)}
                  sx={{
                    p: "0.625rem 0.75rem",
                    borderRadius: "0.75rem",
                    backgroundColor: "surfaceBg.softInset",
                    border: "0.0625rem solid",
                    borderColor: "surfaceBg.softInsetStrong",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                    cursor: "pointer",
                    transition: "background-color 150ms ease",
                    "&:hover": { backgroundColor: "surfaceBg.pill" },
                  }}
                >
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
                      {pos.title}
                    </Typography>
                    <Typography sx={{ fontSize: "0.6875rem", color: "grey.200" }}>
                      <Box
                        component="span"
                        sx={{
                          color: pos.outcome.toLowerCase().includes("no") ? "#FB7185" : "#34D399",
                          fontWeight: 700,
                        }}
                      >
                        {pos.outcome}
                      </Box>
                      {" · "}
                      {formatAmount(pos.shares, 1)} @ {fmtCents(pos.curPrice)}
                    </Typography>
                  </Box>
                  <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                    <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>
                      {formatUsd(pos.valueUsd)}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: "0.6875rem",
                        fontWeight: 600,
                        color: pos.pnlUsd >= 0 ? "green.main" : "error.main",
                      }}
                    >
                      {pos.pnlUsd >= 0 ? "+" : ""}
                      {formatUsd(pos.pnlUsd)}
                    </Typography>
                  </Box>
                </Box>
              ))
            )}
          </Box>

          {hasCredit && (
            <ButtonBase
              onClick={onOpenAllPositions}
              sx={{
                p: "0.5rem 0.75rem",
                borderRadius: "0.75rem",
                backgroundColor: "surfaceBg.softInset",
                border: "0.0625rem solid rgba(16,185,129,0.35)",
                justifyContent: "space-between",
              }}
            >
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#34D399" }}>
                Usable Balance Ready
              </Typography>
              <Typography sx={{ fontSize: "0.8125rem", fontWeight: 700, color: "common.black" }}>
                {formatUsd(portfolio.cash.totalCashUsd)} · Manage
              </Typography>
            </ButtonBase>
          )}
        </>
      )}
    </Box>
  );
}
