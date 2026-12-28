"use client";

import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ArrowOutwardRoundedIcon from "@mui/icons-material/ArrowOutwardRounded";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import TokenLogo from "@/components/common/TokenLogo";
import { formatAmount, formatUsd } from "@/lib/format";
import { compactUsd, pct, type BlendPoolInfo, type Market, type UserLeg } from "../lendData";
import { effectiveRates, type BorrowHealthSim } from "./lendRateMath";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";
const RED = "#E85B5B";
const BLUE = "#5C84FF";

type CollLegItem = {
  leg: UserLeg;
  market: Market | null;
  tokens: number;
  usd: number;
  apy: number | null;
};

type DebtLegItem = {
  leg: UserLeg;
  market: Market | null;
  tokens: number;
  usd: number;
  apy: number | null;
};

type EarnOnlyItem = {
  leg: UserLeg;
  market: Market | null;
  tokens: number;
  usd: number;
};

function healthBadge(hf: number | null, hasDebt: boolean) {
  if (!hasDebt || hf == null) {
    return { label: "No Debt", color: "rgba(255,255,255,0.62)", bg: "rgba(255,255,255,0.06)", border: "rgba(255,255,255,0.10)" };
  }
  if (hf < 1.15) {
    return { label: "At Risk", color: RED, bg: "rgba(232, 91, 91, 0.14)", border: "rgba(232, 91, 91, 0.34)" };
  }
  if (hf < 1.5) {
    return { label: "Moderate", color: ORANGE, bg: "rgba(212, 134, 85, 0.14)", border: "rgba(212, 134, 85, 0.34)" };
  }
  return { label: "Healthy", color: GREEN, bg: "rgba(55, 174, 127, 0.14)", border: "rgba(55, 174, 127, 0.34)" };
}

export default function LendMyLoanPanel({
  isConnected,
  onConnect,
  collateral,
  debt,
  poolMarkets,
  legs,
  poolInfo,
  blndPx,
  sim,
  onSelectCollateral,
  onSelectDebt,
  onOpenSupply,
}: {
  isConnected: boolean;
  onConnect: () => void;
  collateral: Market;
  debt: Market;
  poolMarkets: Market[];
  legs: UserLeg[];
  poolInfo: BlendPoolInfo | null;
  blndPx: number | null;
  sim: BorrowHealthSim | null;
  onSelectCollateral: (m: Market) => void;
  onSelectDebt: (m: Market) => void;
  onOpenSupply: (m: Market) => void;
}) {
  const mktByContract = new Map(poolMarkets.map((m) => [m.contract, m]));

  const collLegs: CollLegItem[] = [];
  const debtLegs: DebtLegItem[] = [];
  const earnOnlyLegs: EarnOnlyItem[] = [];

  for (const l of legs) {
    const m = mktByContract.get(l.contract) ?? null;
    const totalTokens = l.supplied + l.lent;
    const collRatio = totalTokens > 0 ? l.supplied / totalTokens : 0;
    const lentRatio = totalTokens > 0 ? l.lent / totalTokens : 0;
    const collUsd = l.suppliedUsd * collRatio;
    const lentUsd = l.suppliedUsd * lentRatio;

    if (l.supplied > 0 || collUsd > 0.01) {
      const rates = m ? effectiveRates(m, blndPx) : null;
      collLegs.push({
        leg: l,
        market: m,
        tokens: l.supplied,
        usd: collUsd,
        apy: rates?.effSupplyApy ?? m?.supplyApy ?? null,
      });
    }
    if (l.lent > 0 && lentUsd > 0.01) {
      earnOnlyLegs.push({
        leg: l,
        market: m,
        tokens: l.lent,
        usd: lentUsd,
      });
    }
    if (l.borrowed > 0 || l.borrowedUsd > 0.01) {
      const rates = m ? effectiveRates(m, blndPx) : null;
      debtLegs.push({
        leg: l,
        market: m,
        tokens: l.borrowed,
        usd: l.borrowedUsd,
        apy: rates?.effBorrowApy ?? m?.borrowApy ?? null,
      });
    }
  }

  collLegs.sort((a, b) => b.usd - a.usd);
  debtLegs.sort((a, b) => b.usd - a.usd);
  earnOnlyLegs.sort((a, b) => b.usd - a.usd);

  const totalCollUsd = collLegs.reduce((s, r) => s + r.usd, 0);
  const totalDebtUsd = debtLegs.reduce((s, r) => s + r.usd, 0);
  const netEquityUsd = Math.max(0, totalCollUsd - totalDebtUsd);
  const earnRateSum =
    collLegs.reduce((s, r) => s + r.usd * (r.apy ?? 0), 0) -
    debtLegs.reduce((s, r) => s + r.usd * (r.apy ?? 0), 0);
  const netApy = netEquityUsd > 0.01 ? earnRateSum / netEquityUsd : null;

  const hfBefore = poolInfo?.healthFactor ?? sim?.healthBefore ?? null;
  const hfAfter = sim?.healthAfter ?? hfBefore;
  const curLtvPct = sim ? sim.ltvBeforePct : totalCollUsd > 0.01 ? Math.min(100, (totalDebtUsd / totalCollUsd) * 100) : 0;
  const nextLtvPct = sim ? sim.ltvAfterPct : curLtvPct;
  const hasPreview = Boolean(
    sim &&
      (Math.abs(sim.ltvAfterPct - sim.ltvBeforePct) > 0.05 ||
        (sim.healthBefore !== sim.healthAfter && (sim.healthBefore != null || sim.healthAfter != null))),
  );
  const activeHf = hasPreview ? hfAfter : hfBefore;
  const hasPosition = collLegs.length > 0 || debtLegs.length > 0;
  const isMultiLeg = collLegs.length > 1 || debtLegs.length > 1;
  const displayLtvPct = hasPreview ? nextLtvPct : curLtvPct;
  const hasEffectiveDebt = totalDebtUsd > 0.01 || (hasPreview && nextLtvPct > 0.05);

  const weightedMaxLtvPct = (() => {
    if (totalCollUsd > 0.01 && collLegs.length > 0) {
      const effColl = collLegs.reduce((s, r) => s + r.usd * ((r.market?.ltvPct ?? collateral.ltvPct ?? 0) / 100), 0);
      if (effColl > 0) return (effColl / totalCollUsd) * 100;
    }
    return collateral.ltvPct ?? 0;
  })();

  const borrowHeadroomUsd = sim ? Math.max(0, sim.maxBorrowUsd) : Math.max(0, (totalCollUsd * weightedMaxLtvPct) / 100 - totalDebtUsd);
  const badge = healthBadge(activeHf, hasEffectiveDebt);
  const ltvFillPct = Math.min(100, Math.max(0, displayLtvPct));
  const barColor =
    !hasEffectiveDebt
      ? "rgba(255,255,255,0.22)"
      : activeHf != null && activeHf < 1.15
        ? RED
        : activeHf != null && activeHf < 1.5
          ? ORANGE
          : GREEN;

  if (!isConnected) {
    return (
      <Box
        sx={{
          p: "24px 20px",
          borderRadius: "16px",
          backgroundColor: "rgba(255, 255, 255, 0.02)",
          border: "1px solid rgba(255, 255, 255, 0.07)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          minHeight: "236px",
          gap: "12px",
        }}
      >
        <Box
          sx={{
            width: "40px",
            height: "40px",
            borderRadius: "12px",
            backgroundColor: "rgba(92, 132, 255, 0.12)",
            border: "1px solid rgba(92, 132, 255, 0.28)",
            display: "grid",
            placeItems: "center",
            color: BLUE,
          }}
        >
          <AccountBalanceWalletOutlinedIcon sx={{ fontSize: "20px" }} />
        </Box>
        <Box sx={{ maxWidth: "340px" }}>
          <Typography sx={{ fontSize: "15px", fontWeight: 600, color: "#FFFFFF" }}>
            Connect wallet to view your loan
          </Typography>
          <Typography sx={{ fontSize: "13px", color: "rgba(255,255,255,0.52)", mt: "4px", lineHeight: 1.45 }}>
            Track every collateral asset, borrowed balance, and shared health factor for this pool in one place.
          </Typography>
        </Box>
        <ButtonBase
          onClick={onConnect}
          sx={{
            mt: "4px",
            height: "36px",
            px: "18px",
            borderRadius: "9999px",
            backgroundColor: "#346CFF",
            color: "#FFFFFF",
            fontSize: "13px",
            fontWeight: 600,
            transition: "opacity 140ms ease",
            "&:hover": { opacity: 0.9 },
          }}
        >
          Connect Wallet
        </ButtonBase>
      </Box>
    );
  }

  const cRates = effectiveRates(collateral, blndPx);
  const dRates = effectiveRates(debt, blndPx);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Top Pool-Wide Loan Summary + LTV Meter */}
      <Box
        sx={{
          p: "14px 16px",
          borderRadius: "16px",
          background:
            "linear-gradient(180deg, rgba(255, 255, 255, 0.032) 0%, rgba(255, 255, 255, 0.015) 100%)",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" },
            gap: "12px",
            alignItems: "center",
          }}
        >
          {/* 1. Net Equity */}
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.50)" }}>
              Net Equity
            </Typography>
            <Typography
              sx={{
                fontSize: "20px",
                fontWeight: 600,
                color: "#FFFFFF",
                letterSpacing: "-0.02em",
                fontVariantNumeric: "tabular-nums",
                mt: "2px",
              }}
            >
              {formatUsd(netEquityUsd)}
            </Typography>
          </Box>

          {/* 2. Net APY */}
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.50)" }}>
              Net APY
            </Typography>
            <Typography
              sx={{
                fontSize: "20px",
                fontWeight: 600,
                letterSpacing: "-0.02em",
                fontVariantNumeric: "tabular-nums",
                mt: "2px",
                color:
                  netApy == null
                    ? "rgba(255,255,255,0.45)"
                    : netApy >= 0
                      ? GREEN
                      : ORANGE,
              }}
            >
              {netApy != null ? `${netApy >= 0 ? "+" : ""}${netApy.toFixed(2)}%` : "—"}
            </Typography>
          </Box>

          {/* 3. Pool Health Factor */}
          <Box
            sx={{
              gridColumn: { xs: "1 / -1", sm: "auto" },
              display: "flex",
              flexDirection: "column",
              alignItems: { xs: "flex-start", sm: "flex-end" },
              minWidth: 0,
            }}
          >
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
              <ShieldOutlinedIcon sx={{ fontSize: "13px", color: "rgba(255,255,255,0.48)" }} />
              <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.50)" }}>
                Health Factor
              </Typography>
            </Box>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px", mt: "3px" }}>
              <Typography
                sx={{
                  fontSize: "20px",
                  fontWeight: 600,
                  letterSpacing: "-0.02em",
                  fontVariantNumeric: "tabular-nums",
                  color: hasEffectiveDebt ? badge.color : "#FFFFFF",
                }}
              >
                {hasEffectiveDebt && activeHf != null ? activeHf.toFixed(2) : "∞"}
              </Typography>
              <Box
                component="span"
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  height: "22px",
                  px: "8px",
                  borderRadius: "9999px",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: badge.color,
                  backgroundColor: badge.bg,
                  border: `1px solid ${badge.border}`,
                  whiteSpace: "nowrap",
                }}
              >
                {badge.label}
              </Box>
            </Box>
          </Box>
        </Box>

        {/* Sleek Pool LTV Meter */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px", fontVariantNumeric: "tabular-nums" }}>
              <Typography sx={{ fontSize: "12px", fontWeight: 500, color: "rgba(255,255,255,0.52)" }}>
                Pool LTV
              </Typography>
              <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "#FFFFFF" }}>
                {hasPreview ? `${curLtvPct.toFixed(1)}% → ${nextLtvPct.toFixed(1)}%` : `${curLtvPct.toFixed(1)}%`}
              </Typography>
            </Box>
            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "10px", fontVariantNumeric: "tabular-nums" }}>
              {borrowHeadroomUsd > 0.01 && (
                <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.48)" }}>
                  Available to borrow{" "}
                  <Box component="span" sx={{ color: "#FFFFFF", fontWeight: 600 }}>
                    {compactUsd(borrowHeadroomUsd)}
                  </Box>
                </Typography>
              )}
              <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.48)" }}>
                Max{" "}
                <Box component="span" sx={{ color: "rgba(255,255,255,0.82)", fontWeight: 600 }}>
                  {weightedMaxLtvPct.toFixed(0)}%
                </Box>
              </Typography>
            </Box>
          </Box>

          <Box
            sx={{
              position: "relative",
              height: "6px",
              borderRadius: "9999px",
              backgroundColor: "rgba(255,255,255,0.07)",
              overflow: "visible",
            }}
          >
            <Box
              sx={{
                height: "100%",
                width: `${Math.max(ltvFillPct, hasEffectiveDebt ? 2 : 0)}%`,
                borderRadius: "9999px",
                backgroundColor: barColor,
                transition: "width 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease",
              }}
            />
            {weightedMaxLtvPct > 0 && weightedMaxLtvPct < 100 && (
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  left: `${weightedMaxLtvPct}%`,
                  top: "-3px",
                  bottom: "-3px",
                  width: "2px",
                  borderRadius: "2px",
                  backgroundColor: "rgba(255,255,255,0.45)",
                  transform: "translateX(-50%)",
                }}
              />
            )}
          </Box>
        </Box>
      </Box>

      {/* Active Collateral & Borrowed Legs Breakdown — or Clean Empty Loan Overview */}
      {hasPosition ? (
        <>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
              gap: "10px",
              alignItems: "stretch",
            }}
          >
            {/* Left Column: Collateral Legs */}
            <Box
              sx={{
                p: "12px",
                borderRadius: "16px",
                backgroundColor: "rgba(255, 255, 255, 0.02)",
                border: "1px solid rgba(255, 255, 255, 0.07)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                minWidth: 0,
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "4px" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Box sx={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: GREEN }} />
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "rgba(255,255,255,0.72)" }}>
                    Collateral ({collLegs.length})
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                  {formatUsd(totalCollUsd)}
                </Typography>
              </Box>

              {collLegs.length === 0 ? (
                <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.42)", px: "4px", py: "10px" }}>
                  No collateral posted yet.
                </Typography>
              ) : (
                <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {collLegs.map((item) => {
                    const isSelected = item.leg.contract === collateral.contract;
                    const clickable = Boolean(item.market);
                    return (
                      <ButtonBase
                        key={item.leg.contract}
                        disabled={!clickable}
                        onClick={() => item.market && onSelectCollateral(item.market)}
                        sx={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                          px: "10px",
                          py: "9px",
                          borderRadius: "12px",
                          textAlign: "left",
                          backgroundColor: isSelected ? "rgba(55, 174, 127, 0.09)" : "rgba(255, 255, 255, 0.025)",
                          border: `1px solid ${isSelected ? "rgba(55, 174, 127, 0.42)" : "rgba(255, 255, 255, 0.06)"}`,
                          transition: "background-color 140ms ease, border-color 140ms ease",
                          "&:hover": clickable
                            ? {
                                backgroundColor: isSelected ? "rgba(55, 174, 127, 0.13)" : "rgba(255, 255, 255, 0.055)",
                                borderColor: isSelected ? "rgba(55, 174, 127, 0.6)" : "rgba(255, 255, 255, 0.14)",
                              }
                            : undefined,
                        }}
                      >
                        <Box sx={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                          <TokenLogo
                            code={item.leg.code}
                            issuer={item.market?.issuer}
                            contract={item.leg.contract}
                            src={item.market?.xoxno?.logoUrl}
                            size="28px"
                          />
                          <Box sx={{ minWidth: 0 }}>
                            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                              <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2 }}>
                                {item.leg.code}
                              </Typography>
                              {isSelected && (
                                <Box
                                  component="span"
                                  sx={{
                                    fontSize: "10px",
                                    fontWeight: 600,
                                    color: GREEN,
                                    px: "5px",
                                    py: "1px",
                                    borderRadius: "9999px",
                                    backgroundColor: "rgba(55, 174, 127, 0.16)",
                                    lineHeight: 1.3,
                                  }}
                                >
                                  Active
                                </Box>
                              )}
                            </Box>
                            <Typography
                              noWrap
                              sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.50)", fontVariantNumeric: "tabular-nums", mt: "1px" }}
                            >
                              {formatAmount(item.tokens, item.tokens >= 100 ? 2 : 4)} {item.leg.code}
                            </Typography>
                          </Box>
                        </Box>

                        <Box sx={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2 }}>
                            {formatUsd(item.usd)}
                          </Typography>
                          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: GREEN, mt: "1px" }}>
                            {item.apy != null ? `+${item.apy.toFixed(2)}% APY` : "—"}
                          </Typography>
                        </Box>
                      </ButtonBase>
                    );
                  })}
                </Box>
              )}

              {/* Subtle Earn-Only Supply Note if user also has isolated earn supply in this pool */}
              {earnOnlyLegs.length > 0 && (
                <Box
                  sx={{
                    mt: "auto",
                    pt: "6px",
                    borderTop: "1px solid rgba(255,255,255,0.06)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  {earnOnlyLegs.map((e) => (
                    <ButtonBase
                      key={e.leg.contract}
                      disabled={!e.market}
                      onClick={() => e.market && onOpenSupply(e.market)}
                      sx={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "6px",
                        px: "6px",
                        py: "4px",
                        borderRadius: "8px",
                        color: "rgba(255,255,255,0.55)",
                        "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,0.04)" },
                      }}
                    >
                      <Typography noWrap sx={{ fontSize: "11.5px", fontWeight: 500 }}>
                        Earn-only {e.leg.code} (isolated)
                      </Typography>
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: "3px", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                        <Typography sx={{ fontSize: "11.5px", fontWeight: 600, color: GREEN }}>
                          {formatUsd(e.usd)}
                        </Typography>
                        <ArrowOutwardRoundedIcon sx={{ fontSize: "12px" }} />
                      </Box>
                    </ButtonBase>
                  ))}
                </Box>
              )}
            </Box>

            {/* Right Column: Borrowed Legs */}
            <Box
              sx={{
                p: "12px",
                borderRadius: "16px",
                backgroundColor: "rgba(255, 255, 255, 0.02)",
                border: "1px solid rgba(255, 255, 255, 0.07)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
                minWidth: 0,
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: "4px" }}>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Box sx={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: BLUE }} />
                  <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "rgba(255,255,255,0.72)" }}>
                    Borrowed ({debtLegs.length})
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                  {formatUsd(totalDebtUsd)}
                </Typography>
              </Box>

              {debtLegs.length === 0 ? (
                <Box sx={{ px: "4px", py: "10px", display: "flex", flexDirection: "column", gap: "3px" }}>
                  <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.68)" }}>
                    No borrowed debt yet
                  </Typography>
                  <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.44)", lineHeight: 1.4 }}>
                    Your posted collateral can borrow up to {compactUsd(borrowHeadroomUsd)} across this pool.
                  </Typography>
                </Box>
              ) : (
                <Box sx={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {debtLegs.map((item) => {
                    const isSelected = item.leg.contract === debt.contract;
                    const clickable = Boolean(item.market);
                    return (
                      <ButtonBase
                        key={item.leg.contract}
                        disabled={!clickable}
                        onClick={() => item.market && onSelectDebt(item.market)}
                        sx={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                          px: "10px",
                          py: "9px",
                          borderRadius: "12px",
                          textAlign: "left",
                          backgroundColor: isSelected ? "rgba(92, 132, 255, 0.10)" : "rgba(255, 255, 255, 0.025)",
                          border: `1px solid ${isSelected ? "rgba(92, 132, 255, 0.45)" : "rgba(255, 255, 255, 0.06)"}`,
                          transition: "background-color 140ms ease, border-color 140ms ease",
                          "&:hover": clickable
                            ? {
                                backgroundColor: isSelected ? "rgba(92, 132, 255, 0.15)" : "rgba(255, 255, 255, 0.055)",
                                borderColor: isSelected ? "rgba(92, 132, 255, 0.65)" : "rgba(255, 255, 255, 0.14)",
                              }
                            : undefined,
                        }}
                      >
                        <Box sx={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                          <TokenLogo
                            code={item.leg.code}
                            issuer={item.market?.issuer}
                            contract={item.leg.contract}
                            src={item.market?.xoxno?.logoUrl}
                            size="28px"
                          />
                          <Box sx={{ minWidth: 0 }}>
                            <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                              <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2 }}>
                                {item.leg.code}
                              </Typography>
                              {isSelected && (
                                <Box
                                  component="span"
                                  sx={{
                                    fontSize: "10px",
                                    fontWeight: 600,
                                    color: "#8BAEFF",
                                    px: "5px",
                                    py: "1px",
                                    borderRadius: "9999px",
                                    backgroundColor: "rgba(92, 132, 255, 0.18)",
                                    lineHeight: 1.3,
                                  }}
                                >
                                  Active
                                </Box>
                              )}
                            </Box>
                            <Typography
                              noWrap
                              sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.50)", fontVariantNumeric: "tabular-nums", mt: "1px" }}
                            >
                              {formatAmount(item.tokens, item.tokens >= 100 ? 2 : 4)} {item.leg.code}
                            </Typography>
                          </Box>
                        </Box>

                        <Box sx={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                          <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF", lineHeight: 1.2 }}>
                            {formatUsd(item.usd)}
                          </Typography>
                          <Typography sx={{ fontSize: "11.5px", fontWeight: 500, color: ORANGE, mt: "1px" }}>
                            {item.apy != null ? `${item.apy.toFixed(2)}% APR` : "—"}
                          </Typography>
                        </Box>
                      </ButtonBase>
                    );
                  })}
                </Box>
              )}
            </Box>
          </Box>

          {isMultiLeg && (
            <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.44)", px: "4px" }}>
              All collateral and debt in this pool share one health factor. Click any asset above to manage it on the right.
            </Typography>
          )}
        </>
      ) : (
        <Box
          sx={{
            p: "16px",
            borderRadius: "16px",
            backgroundColor: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.07)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "10px",
            }}
          >
            <Box sx={{ p: "10px 12px", borderRadius: "12px", backgroundColor: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
              <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.48)" }}>
                {collateral.code} Collateral APY
              </Typography>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: GREEN, fontVariantNumeric: "tabular-nums", mt: "2px" }}>
                {pct(cRates.effSupplyApy)}
              </Typography>
            </Box>
            <Box sx={{ p: "10px 12px", borderRadius: "12px", backgroundColor: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
              <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.48)" }}>
                {debt.code} Borrow APY
              </Typography>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums", mt: "2px" }}>
                {pct(dRates.effBorrowApy)}
              </Typography>
            </Box>
            <Box sx={{ p: "10px 12px", borderRadius: "12px", backgroundColor: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.05)" }}>
              <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.48)" }}>
                Max LTV
              </Typography>
              <Typography sx={{ fontSize: "16px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums", mt: "2px" }}>
                {weightedMaxLtvPct > 0 ? `${weightedMaxLtvPct.toFixed(0)}%` : "—"}
              </Typography>
            </Box>
          </Box>
          <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.50)", lineHeight: 1.45 }}>
            No active loan in this pool yet. Enter collateral and borrow amounts on the right to preview your live LTV and health factor.
          </Typography>
        </Box>
      )}
    </Box>
  );
}
