"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Slider from "@mui/material/Slider";
import Typography from "@mui/material/Typography";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pushNote } from "@/components/layout/NotificationButton";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { readableError, refreshAfterTx, runBuilt, toBase, type TxStep } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { WatchOnlyError } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { sanitizeAmount, type DetailRow } from "../ActionCard";
import { actionBlock, borrowHref, pct, type Market, type UserLeg } from "../lendData";
import { MIN_HEALTH, SLIPPAGE_BPS, maxLeverage, type LevSide } from "../leverage";
import { CollapsibleDetails, GREEN, InputPanel, ORANGE, RED, SpaceRow, TokenPill, WalletGlyph } from "./LendActionPrimitives";
import { evalLeveragePoint, pairRiskFactors } from "./lendRateMath";

export type MultiplyActionTab = "multiply" | "close";

export default function LendMultiplyAction({
  collateral,
  debt,
  side,
  onSideChange,
  canShort,
  tab,
  onTab,
  leverage,
  onLeverageChange,
  blndPx,
  collWalletBal,
  balLoading,
  legs,
  spokeId,
  accountId,
  onPickPair,
}: {
  collateral: Market;
  debt: Market;
  side: LevSide;
  onSideChange: (s: LevSide) => void;
  canShort: boolean;
  tab: MultiplyActionTab;
  onTab: (next: MultiplyActionTab) => void;
  leverage: number;
  onLeverageChange: (L: number) => void;
  blndPx: number | null;
  collWalletBal: number;
  balLoading: boolean;
  legs: UserLeg[];
  spokeId: number | null;
  accountId: string | null;
  onPickPair?: () => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;

  const [amount, setAmount] = useState("");
  const [closeFrac, setCloseFrac] = useState(1);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({
    open: false,
    title: "",
    steps: [],
    error: null,
  });

  const blendCfg = useShared<{ oneStep?: boolean } | null>(
    collateral.protocol === "blend" ? "lev:blend" : null,
    () => apiJson("/api/lending/blend/leverage", undefined, 60_000),
    600_000,
  );
  const oneStepBlend = collateral.protocol === "blend" && blendCfg.value?.oneStep === true;

  useEffect(() => {
    setAmount("");
    setDetailsOpen(false);
  }, [tab, collateral.key, debt.key, side]);

  const { ltv, liqThreshold, spokeId: resolvedSpoke } = pairRiskFactors(collateral, debt, spokeId);
  const maxL = Math.max(1.1, maxLeverage(ltv));
  const L = Math.min(Math.max(leverage, 1.1), maxL);

  useEffect(() => {
    if (leverage > maxL) onLeverageChange(Math.max(1.1, Math.floor(Math.min(2, maxL) * 10) / 10));
  }, [leverage, maxL, onLeverageChange]);

  const pt = useMemo(
    () => evalLeveragePoint(collateral, debt, ltv, liqThreshold, blndPx, L, side),
    [collateral, debt, ltv, liqThreshold, blndPx, L, side],
  );

  const spendableMax =
    collateral.code === "XLM" && !collateral.issuer ? Math.max(0, Number((collWalletBal - 2).toFixed(7))) : collWalletBal;
  const n = Number(amount || 0);
  const pc = collateral.priceUsd ?? null;
  const pd = debt.priceUsd ?? null;
  const depositUsd = pc != null ? n * pc : null;
  const exposureUsd = depositUsd != null ? depositUsd * L : null;
  const debtUsd = depositUsd != null ? depositUsd * (L - 1) : null;
  const debtTokens = debtUsd != null && pd && pd > 0 ? debtUsd / pd : null;

  // Active open position for Close tab (supports both Blend and XOXNO!)
  const collLeg = legs.find((l) => l.contract === collateral.contract && l.supplied > 0) ?? null;
  const debtLeg = legs.find((l) => l.contract === debt.contract && l.borrowed > 0) ?? null;
  const hasOpenPair = Boolean(collLeg && debtLeg);
  const closeAccountId = accountId ?? collLeg?.xoxno?.accountId ?? debtLeg?.xoxno?.accountId ?? null;
  const canOneStepClose =
    hasOpenPair &&
    ((collateral.protocol === "blend" && oneStepBlend && (collateral.status ?? 0) <= 1) ||
      (collateral.protocol === "xoxno" && Boolean(closeAccountId)));

  const blockReason = useMemo(() => {
    if (tab === "multiply") {
      const blk = actionBlock(collateral, "leverage") ?? actionBlock(debt, "borrow");
      if (blk) return blk;
      if (maxL <= 1.1) return "Pair LTV too low for leverage";
      if (!isConnected) return null;
      if (!(n > 0)) return "Enter margin amount";
      if (n > spendableMax + 1e-9) return `Insufficient ${collateral.code} balance`;
      if (!(debtTokens && debtTokens > 0)) return "Prices unavailable";
      return null;
    }
    if (!isConnected) return null;
    if (!hasOpenPair) return "No open position for this pair";
    if (!canOneStepClose) return "One-step close unavailable — repay manually";
    return null;
  }, [tab, collateral, debt, maxL, isConnected, n, spendableMax, debtTokens, hasOpenPair, canOneStepClose]);

  const handleSubmit = async () => {
    if (!isConnected || !activeWallet || !me) {
      openConnectModal();
      return;
    }
    if (!collateral.contract || !debt.contract) return;
    setBusy(true);
    const title =
      tab === "multiply"
        ? `${side === "short" ? "Short" : "Long"} ${side === "short" ? debt.code : collateral.code} ${L.toFixed(1)}x`
        : `Close ${Math.round(closeFrac * 100)}% ${collateral.code} / ${debt.code}`;
    setTx({ open: true, title, steps: [{ key: "s0", label: title, status: "building" }], error: null });

    try {
      if (tab === "multiply") {
        if (collateral.protocol === "blend") {
          await runBuilt(
            "/api/lending/blend/leverage",
            {
              protocol: "blend",
              from: me,
              pool: collateral.pool,
              collateral: collateral.contract,
              debt: debt.contract,
              deposit: toBase(amount, collateral.decimals),
              leverage: L,
              slippageBps: SLIPPAGE_BPS,
            },
            activeWallet,
            (steps) => setTx((prev) => ({ ...prev, steps })),
          );
        } else {
          await runBuilt(
            "/api/lending/xoxno/multiply",
            {
              from: me,
              spokeId: resolvedSpoke ?? 1,
              collateral: collateral.contract,
              debt: debt.contract,
              deposit: toBase(amount, collateral.decimals),
              debtAmount: toBase(debtTokens!, debt.decimals),
              slippageBps: SLIPPAGE_BPS,
              side,
            },
            activeWallet,
            (steps) => setTx((prev) => ({ ...prev, steps })),
          );
        }
        setAmount("");
      } else {
        if (collateral.protocol === "blend") {
          await runBuilt(
            "/api/lending/blend/leverage/close",
            {
              from: me,
              pool: collateral.pool,
              collateral: collateral.contract,
              debt: debt.contract,
              fraction: closeFrac,
              slippageBps: SLIPPAGE_BPS,
            },
            activeWallet,
            (steps) => setTx((prev) => ({ ...prev, steps })),
          );
        } else {
          await runBuilt(
            "/api/lending/xoxno/multiply/close",
            {
              from: me,
              accountId: closeAccountId,
              collateral: collateral.contract,
              debt: debt.contract,
              fraction: closeFrac,
              slippageBps: SLIPPAGE_BPS,
            },
            activeWallet,
            (steps) => setTx((prev) => ({ ...prev, steps })),
          );
        }
      }
      pushNote(me, `${title} on ${collateral.poolName}`);
      refreshAfterTx(me);
    } catch (e) {
      const msg = e instanceof WatchOnlyError ? e.message : readableError(e);
      setTx((prev) => ({ ...prev, error: msg }));
    } finally {
      setBusy(false);
    }
  };

  const detailRows: DetailRow[] = [
    { label: "Effective Max LTV", value: `${(ltv * 100).toFixed(1)}%` },
    { label: "Liq. Threshold", value: `${(liqThreshold * 100).toFixed(1)}%` },
    { label: "Min Health Floor", value: `${MIN_HEALTH.toFixed(2)}` },
    { label: "Swap Slippage", value: `${(SLIPPAGE_BPS / 100).toFixed(2)}%` },
    {
      label: "Execution",
      value: collateral.protocol === "xoxno" || oneStepBlend ? "1-tx flash loop" : "Multi-step loop",
    },
  ];

  const baseCode = side === "short" ? debt.code : collateral.code;

  return (
    <>
      <ActionCard
        portalsStyle
        tabs={[
          { id: "multiply", label: "Multiply", blocked: actionBlock(collateral, "leverage") },
          { id: "close", label: "Close" },
        ]}
        active={tab}
        onTab={(id) => onTab(id as MultiplyActionTab)}
        cta={
          !isConnected
            ? "Connect Wallet"
            : tab === "multiply"
              ? `${side === "short" ? "Short" : "Long"} ${baseCode} ${L.toFixed(1)}x`
              : `Close ${Math.round(closeFrac * 100)}%`
        }
        blocker={blockReason}
        busy={busy}
        onSubmit={() => void handleSubmit()}
        footer={
          <CollapsibleDetails
            open={detailsOpen}
            onToggle={() => setDetailsOpen((o) => !o)}
            summary={`${pt.netApy >= 0 ? "+" : ""}${pct(pt.netApy)} Net APY`}
            rows={detailRows}
          />
        }
      >
        {tab === "multiply" ? (
          <>
            {/* Long / Short direction switch */}
            {canShort && (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "4px",
                  p: "3px",
                  borderRadius: "12px",
                  backgroundColor: "#141414",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                {(["long", "short"] as LevSide[]).map((s) => {
                  const active = side === s;
                  const accent = s === "long" ? GREEN : RED;
                  return (
                    <ButtonBase
                      key={s}
                      onClick={() => onSideChange(s)}
                      sx={{
                        height: "32px",
                        borderRadius: "9px",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: active ? "#FFFFFF" : "rgba(255,255,255,0.56)",
                        backgroundColor: active ? (s === "long" ? "rgba(55, 174, 127, 0.22)" : "rgba(232, 91, 91, 0.22)") : "transparent",
                        border: active ? `1px solid ${accent}55` : "1px solid transparent",
                        transition: "all 130ms ease",
                      }}
                    >
                      {s === "long" ? `Long ${baseCode}` : `Short ${baseCode}`}
                    </ButtonBase>
                  );
                })}
              </Box>
            )}

            {/* Margin deposit InputPanel */}
            <InputPanel>
              <SpaceRow>
                <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>Deposit Margin</Typography>
                {isConnected && (
                  <ButtonBase
                    onClick={() => spendableMax > 0 && setAmount(String(Number(spendableMax.toFixed(6))))}
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "12.5px",
                      color: "rgba(255,255,255,0.62)",
                      fontVariantNumeric: "tabular-nums",
                      "&:hover": { color: "#FFFFFF" },
                    }}
                  >
                    <WalletGlyph />
                    <Shimmer on={balLoading} width="3.5rem" height="0.95rem">
                      {`${formatAmount(spendableMax, spendableMax >= 100 ? 2 : 4)} ${collateral.code}`}
                    </Shimmer>
                  </ButtonBase>
                )}
              </SpaceRow>
              <SpaceRow>
                <InputBase
                  value={amount}
                  placeholder="0"
                  onChange={(e) => {
                    const v = sanitizeAmount(e.target.value);
                    if (v != null) setAmount(v);
                  }}
                  inputProps={{ inputMode: "decimal", "aria-label": "Margin deposit amount" }}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: "26px",
                    fontWeight: 600,
                    lineHeight: 1.2,
                    color: n > spendableMax + 1e-9 && isConnected ? RED : "#FFFFFF",
                    fontVariantNumeric: "tabular-nums",
                  }}
                />
                <TokenPill disabled={!onPickPair} onClick={onPickPair}>
                  <TokenLogo
                    code={collateral.code}
                    issuer={collateral.issuer}
                    contract={collateral.contract}
                    src={collateral.xoxno?.logoUrl}
                    size="26px"
                  />
                  <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>{collateral.code}</Typography>
                  {onPickPair && <KeyboardArrowDownRoundedIcon sx={{ fontSize: "16px", color: "rgba(255,255,255,0.65)" }} />}
                </TokenPill>
              </SpaceRow>
              <SpaceRow>
                <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums" }}>
                  {depositUsd != null ? formatUsd(depositUsd) : "—"}
                </Typography>
                <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.52)" }}>
                  Borrowing {debt.code}
                </Typography>
              </SpaceRow>
            </InputPanel>

            {/* Leverage Slider Card */}
            <InputPanel sx={{ gap: "8px" }}>
              <SpaceRow>
                <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>Leverage</Typography>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <Typography
                    sx={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: pt.netApy >= 0 ? GREEN : ORANGE,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {pt.netApy >= 0 ? "+" : ""}
                    {pct(pt.netApy)} Net APY
                  </Typography>
                  <Typography sx={{ fontSize: "18px", fontWeight: 700, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                    {L.toFixed(1)}x
                  </Typography>
                </Box>
              </SpaceRow>

              <Slider
                value={L}
                min={1.1}
                max={Math.max(1.2, maxL)}
                step={0.1}
                disabled={maxL <= 1.1}
                onChange={(_, v) => typeof v === "number" && onLeverageChange(v)}
                sx={{
                  color: "#346CFF",
                  py: "6px",
                  "& .MuiSlider-thumb": { width: 16, height: 16, boxShadow: "0 0 0 4px rgba(52,108,255,0.22)" },
                  "& .MuiSlider-rail": { opacity: 0.25 },
                }}
              />

              <SpaceRow>
                {[1.5, 2, 3, maxL]
                  .filter((v, i, arr) => v >= 1.1 && v <= maxL + 0.01 && arr.findIndex((x) => Math.abs(x - v) < 0.08) === i)
                  .map((v) => {
                    const active = Math.abs(L - v) < 0.06;
                    return (
                      <ButtonBase
                        key={v}
                        onClick={() => onLeverageChange(Number(v.toFixed(1)))}
                        sx={{
                          flex: 1,
                          py: "4px",
                          borderRadius: "8px",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          fontVariantNumeric: "tabular-nums",
                          backgroundColor: active ? "rgba(52,108,255,0.22)" : "rgba(255,255,255,0.05)",
                          color: active ? "#FFFFFF" : "rgba(255,255,255,0.64)",
                          "&:hover": { backgroundColor: "rgba(255,255,255,0.12)", color: "#FFFFFF" },
                        }}
                      >
                        {Math.abs(v - maxL) < 0.05 ? `Max ${maxL.toFixed(1)}x` : `${v.toFixed(1)}x`}
                      </ButtonBase>
                    );
                  })}
              </SpaceRow>
            </InputPanel>

            {/* Live Risk & Sizing Summary */}
            <Box
              sx={{
                px: "12px",
                py: "10px",
                borderRadius: "14px",
                backgroundColor: "rgba(255,255,255,0.025)",
                border: "1px solid rgba(255,255,255,0.06)",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <SpaceRow>
                <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Total Exposure</Typography>
                <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                  {exposureUsd != null && exposureUsd > 0 ? formatUsd(exposureUsd) : "—"}
                </Typography>
              </SpaceRow>
              <SpaceRow>
                <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Health Factor</Typography>
                <Typography
                  sx={{
                    fontSize: "13px",
                    fontWeight: 600,
                    fontVariantNumeric: "tabular-nums",
                    color: pt.health == null ? "grey.200" : pt.health < 1.35 ? ORANGE : GREEN,
                  }}
                >
                  {pt.health != null ? pt.health.toFixed(2) : "—"}
                </Typography>
              </SpaceRow>
              <SpaceRow>
                <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Liq. Price</Typography>
                <Typography sx={{ fontSize: "13px", fontWeight: 600, color: ORANGE, fontVariantNumeric: "tabular-nums" }}>
                  {pt.liqPrice != null
                    ? `${pt.liqPrice >= 1 ? pt.liqPrice.toFixed(4) : pt.liqPrice.toPrecision(4)}${
                        pt.liqMovePct != null ? ` (${pt.liqMovePct >= 0 ? "+" : ""}${pt.liqMovePct.toFixed(1)}%)` : ""
                      }`
                    : "—"}
                </Typography>
              </SpaceRow>
            </Box>
          </>
        ) : (
          /* Close / Deleverage Tab (Blend + XOXNO 1-Tx Parity) */
          <InputPanel sx={{ gap: "12px" }}>
            <SpaceRow>
              <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>Share to Close</Typography>
              <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                {Math.round(closeFrac * 100)}%
              </Typography>
            </SpaceRow>

            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
              {[0.25, 0.5, 0.75, 1].map((f) => {
                const sel = closeFrac === f;
                return (
                  <ButtonBase
                    key={f}
                    onClick={() => setCloseFrac(f)}
                    sx={{
                      height: "34px",
                      borderRadius: "10px",
                      fontSize: "13px",
                      fontWeight: 600,
                      backgroundColor: sel ? "#346CFF" : "rgba(255,255,255,0.06)",
                      color: sel ? "#FFFFFF" : "rgba(255,255,255,0.7)",
                      "&:hover": { backgroundColor: sel ? "#346CFF" : "rgba(255,255,255,0.12)", color: "#FFFFFF" },
                    }}
                  >
                    {f === 1 ? "All" : `${f * 100}%`}
                  </ButtonBase>
                );
              })}
            </Box>

            {hasOpenPair && collLeg && debtLeg ? (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "6px", pt: "4px" }}>
                <SpaceRow>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Collateral</Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                    {formatAmount(collLeg.supplied * closeFrac, 4)} {collateral.code}
                  </Typography>
                </SpaceRow>
                <SpaceRow>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Debt Repaid</Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}>
                    {formatAmount(debtLeg.borrowed * closeFrac, 4)} {debt.code}
                  </Typography>
                </SpaceRow>
                <SpaceRow>
                  <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Est. Equity Returned</Typography>
                  <Typography sx={{ fontSize: "13px", fontWeight: 600, color: GREEN, fontVariantNumeric: "tabular-nums" }}>
                    {formatUsd(Math.max(0, (collLeg.suppliedUsd - debtLeg.borrowedUsd) * closeFrac))}
                  </Typography>
                </SpaceRow>
              </Box>
            ) : (
              <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.48)" }}>
                No open {collateral.code} / {debt.code} leveraged position in the active wallet.
              </Typography>
            )}

            {hasOpenPair && !canOneStepClose && (
              <Box
                component={Link}
                href={borrowHref(collateral, debt, { action: "repay" })}
                sx={{
                  fontSize: "12.5px",
                  fontWeight: 600,
                  color: "#75A5FF",
                  textDecoration: "none",
                  "&:hover": { textDecoration: "underline" },
                }}
              >
                Repay & withdraw manually →
              </Box>
            )}
          </InputPanel>
        )}
      </ActionCard>

      <TxDialog
        open={tx.open}
        title={tx.title}
        steps={tx.steps}
        error={tx.error}
        onClose={() => setTx((prev) => ({ ...prev, open: false }))}
      />
    </>
  );
}
