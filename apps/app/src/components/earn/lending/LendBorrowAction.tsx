"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pushNote } from "@/components/layout/NotificationButton";
import TxDialog from "@/components/tx/TxDialog";
import { formatAmount, formatUsd } from "@/lib/format";
import { readableError, refreshAfterTx, runBuilt, toBase, type TxStep } from "@/lib/tx";
import { WatchOnlyError } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { sanitizeAmount, type DetailRow } from "../ActionCard";
import { actionBlock, compactUsd, pct, type BlendPoolInfo, type Market, type UserLeg } from "../lendData";
import { CollapsibleDetails, GREEN, InputPanel, ORANGE, RED, SpaceRow, TokenPill, WalletGlyph } from "./LendActionPrimitives";
import { computeBorrowHealthSim, effectiveRates, pairRiskFactors, SAFE_BORROW_HEALTH } from "./lendRateMath";

export type BorrowActionTab = "borrow" | "repay";

export default function LendBorrowAction({
  collateral,
  debt,
  poolMarkets,
  tab,
  onTab,
  blndPx,
  collWalletBal,
  debtWalletBal,
  balLoading,
  posLoading,
  legs,
  poolInfo,
  spokeId,
  accountId,
  onPickCollateral,
  onPickDebt,
  onPreviewDelta,
}: {
  collateral: Market;
  debt: Market;
  poolMarkets: Market[];
  tab: BorrowActionTab;
  onTab: (next: BorrowActionTab) => void;
  blndPx: number | null;
  collWalletBal: number;
  debtWalletBal: number;
  balLoading: boolean;
  posLoading: boolean;
  legs: UserLeg[];
  poolInfo?: BlendPoolInfo | null;
  spokeId: number | null;
  accountId: string | null;
  onPickCollateral?: () => void;
  onPickDebt?: () => void;
  onPreviewDelta?: (delta: { deltaCollTokens: number; deltaDebtTokens: number }) => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;

  const [collAmt, setCollAmt] = useState("");
  const [debtAmt, setDebtAmt] = useState("");
  const [withWithdraw, setWithWithdraw] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({
    open: false,
    title: "",
    steps: [],
    error: null,
  });

  useEffect(() => {
    setCollAmt("");
    setDebtAmt("");
    setWithWithdraw(false);
    setDetailsOpen(false);
  }, [tab, collateral.key, debt.key]);

  const nColl = Number(collAmt || 0);
  const nDebt = Number(debtAmt || 0);

  const deltaCollTokens = tab === "borrow" ? nColl : withWithdraw ? -nColl : 0;
  const deltaDebtTokens = tab === "borrow" ? nDebt : -nDebt;

  useEffect(() => {
    onPreviewDelta?.({ deltaCollTokens, deltaDebtTokens });
  }, [deltaCollTokens, deltaDebtTokens, onPreviewDelta]);

  const sim = useMemo(
    () =>
      computeBorrowHealthSim({
        coll: collateral,
        debt,
        poolMarkets,
        legs,
        poolInfo,
        spokeId,
        deltaCollTokens,
        deltaDebtTokens,
      }),
    [collateral, debt, poolMarkets, legs, poolInfo, spokeId, deltaCollTokens, deltaDebtTokens],
  );

  const { ltv, liqThreshold } = pairRiskFactors(collateral, debt, spokeId);
  const cRates = effectiveRates(collateral, blndPx);
  const dRates = effectiveRates(debt, blndPx);

  const spendableColl =
    collateral.code === "XLM" && !collateral.issuer ? Math.max(0, Number((collWalletBal - 2).toFixed(7))) : collWalletBal;
  const maxRepayTokens = Math.min(debtWalletBal, sim.debtOwedTokens);

  // Quick LTV presets on Borrow tab (sizes debt relative to posted + new collateral).
  const setLtvPreset = (fracOfMaxLtv: number) => {
    const targetTokens = sim.maxBorrowTokens * fracOfMaxLtv;
    if (targetTokens > 0) setDebtAmt(String(Number(targetTokens.toFixed(6))));
  };

  const atFullRepay = tab === "repay" && nDebt > 0 && sim.debtOwedTokens > 0 && Math.abs(nDebt - sim.debtOwedTokens) < 1e-6;
  const atFullWithdraw =
    tab === "repay" && withWithdraw && nColl > 0 && sim.collPostedTokens > 0 && Math.abs(nColl - sim.collPostedTokens) < 1e-6 && atFullRepay;

  const blockReason = useMemo(() => {
    if (tab === "borrow") {
      const b = actionBlock(debt, "borrow");
      if (b) return b;
      if (!isConnected) return null;
      if (!(nColl > 0) && !(nDebt > 0)) return "Enter collateral or borrow amount";
      if (nColl > spendableColl + 1e-9) return `Insufficient ${collateral.code} balance`;
      if (nDebt > 0 && nDebt > sim.maxBorrowTokens + 1e-6) {
        return sim.collPostedTokens + nColl <= 0
          ? `Deposit ${collateral.code} collateral first`
          : "Exceeds safe borrow limit";
      }
      if (nDebt > 0 && sim.healthAfter != null && sim.healthAfter < SAFE_BORROW_HEALTH - 0.005) {
        return `Health below ${SAFE_BORROW_HEALTH.toFixed(1)} safety floor`;
      }
      return null;
    }
    if (!isConnected) return null;
    if (!(nDebt > 0) && !(withWithdraw && nColl > 0)) return "Enter repay amount";
    if (nDebt > 0 && !(sim.debtOwedTokens > 0)) return `No ${debt.code} debt to repay`;
    if (nDebt > debtWalletBal + 1e-9) return `Insufficient ${debt.code} balance`;
    if (withWithdraw && nColl > sim.collPostedTokens + 1e-6) return `Exceeds posted ${collateral.code}`;
    if (sim.healthAfter != null && sim.healthAfter < SAFE_BORROW_HEALTH - 0.005) {
      return `Withdraw leaves health below ${SAFE_BORROW_HEALTH.toFixed(1)}`;
    }
    return null;
  }, [tab, debt, collateral, isConnected, nColl, nDebt, spendableColl, sim, debtWalletBal, withWithdraw]);

  const cta = useMemo(() => {
    if (!isConnected) return "Connect Wallet";
    if (tab === "borrow") {
      if (nColl > 0 && nDebt > 0) return `Supply ${collateral.code} & Borrow ${debt.code}`;
      if (nColl > 0) return `Supply ${collateral.code} Collateral`;
      return `Borrow ${debt.code}`;
    }
    if (nDebt > 0 && withWithdraw && nColl > 0) return `Repay ${debt.code} & Withdraw ${collateral.code}`;
    if (withWithdraw && nColl > 0) return `Withdraw ${collateral.code}`;
    return `Repay ${debt.code}`;
  }, [isConnected, tab, nColl, nDebt, collateral.code, debt.code, withWithdraw]);

  const handleSubmit = async () => {
    if (!isConnected || !activeWallet || !me) {
      openConnectModal();
      return;
    }
    if (!collateral.contract || !debt.contract) return;
    const actions: { action: string; asset: string; amount: string }[] = [];
    if (tab === "borrow") {
      const cBase = nColl > 0 ? toBase(collAmt, collateral.decimals) : null;
      const dBase = nDebt > 0 ? toBase(debtAmt, debt.decimals) : null;
      if (cBase) actions.push({ action: "supply", asset: collateral.contract, amount: cBase });
      if (dBase) actions.push({ action: "borrow", asset: debt.contract, amount: dBase });
    } else {
      const dBase = nDebt > 0 ? (atFullRepay ? "max" : toBase(debtAmt, debt.decimals)) : null;
      const cBase = withWithdraw && nColl > 0 ? (atFullWithdraw ? "max" : toBase(collAmt, collateral.decimals)) : null;
      if (dBase) actions.push({ action: "repay", asset: debt.contract, amount: dBase });
      if (cBase) actions.push({ action: "withdraw", asset: collateral.contract, amount: cBase });
    }
    if (!actions.length) return;

    setBusy(true);
    setTx({ open: true, title: cta, steps: [{ key: "s0", label: cta, status: "building" }], error: null });
    try {
      const body: Record<string, unknown> = {
        protocol: collateral.protocol,
        from: me,
        actions,
      };
      if (collateral.protocol === "blend" || collateral.protocol === "precept") {
        body.pool = collateral.pool;
      } else {
        const existingAcc = accountId ?? legs.find((l) => l.xoxno?.accountId)?.xoxno?.accountId ?? "0";
        body.xoxno = {
          hubId: actions[0].asset === collateral.contract ? (collateral.xoxno?.hubId ?? 1) : (debt.xoxno?.hubId ?? 1),
          spokeId: spokeId ?? collateral.xoxno?.spokes[0]?.spokeId ?? 1,
          accountId: existingAcc,
        };
      }
      await runBuilt("/api/lending/build", body, activeWallet, (steps) => setTx((prev) => ({ ...prev, steps })));
      setCollAmt("");
      setDebtAmt("");
      pushNote(me, `${cta} on ${collateral.poolName}`);
      refreshAfterTx(me);
    } catch (e) {
      const msg = e instanceof WatchOnlyError ? e.message : readableError(e);
      setTx((prev) => ({ ...prev, error: msg }));
    } finally {
      setBusy(false);
    }
  };

  const healthColor = (h: number | null) =>
    h == null ? "rgba(255,255,255,0.65)" : h < 1.25 ? RED : h < 1.6 ? ORANGE : GREEN;

  const isAtomicTwoAction =
    (collateral.protocol === "blend" || collateral.protocol === "precept") &&
    ((tab === "borrow" && nColl > 0 && nDebt > 0) || (tab === "repay" && nDebt > 0 && withWithdraw && nColl > 0));

  const detailRows: DetailRow[] = [
    { label: `${debt.code} Borrow APY`, value: pct(dRates.effBorrowApy) },
    { label: `${collateral.code} Collateral APY`, value: pct(cRates.effSupplyApy), color: (cRates.effSupplyApy ?? 0) > 0 ? GREEN : undefined },
    { label: "Max LTV / Liq. threshold", value: `${(ltv * 100).toFixed(0)}% / ${(liqThreshold * 100).toFixed(0)}%` },
    { label: `${debt.code} available`, value: compactUsd(debt.availableUsd) },
    {
      label: "Execution",
      value: isAtomicTwoAction
        ? "1 atomic tx"
        : collateral.protocol === "xoxno" && ((tab === "borrow" && nColl > 0 && nDebt > 0) || (tab === "repay" && withWithdraw && nColl > 0 && nDebt > 0))
          ? "2 guided steps"
          : "1 tx",
    },
  ];

  return (
    <>
      <ActionCard
        portalsStyle
        tabs={[
          { id: "borrow", label: "Borrow", blocked: actionBlock(debt, "borrow") },
          { id: "repay", label: "Repay" },
        ]}
        active={tab}
        onTab={(id) => onTab(id as BorrowActionTab)}
        cta={cta}
        blocker={blockReason}
        busy={busy}
        onSubmit={() => void handleSubmit()}
        footer={
          <CollapsibleDetails
            open={detailsOpen}
            onToggle={() => setDetailsOpen((o) => !o)}
            summary={`${pct(dRates.effBorrowApy)} Borrow APY`}
            rows={detailRows}
          />
        }
      >
        {tab === "borrow" ? (
          <>
            {/* Box 1: Deposit Collateral (exact VaultActionPanel InputPanel geometry) */}
            <InputPanel sx={nColl > spendableColl + 1e-9 && isConnected ? { borderColor: "error.main" } : undefined}>
              <SpaceRow>
                <Typography variant="subtitle1" color="grey.200">
                  Deposit Collateral{sim.collPostedTokens > 0 ? " (optional)" : ""}
                </Typography>
                <ButtonBase
                  disabled={!isConnected || spendableColl <= 0}
                  onClick={() => spendableColl > 0 && setCollAmt(String(Number(spendableColl.toFixed(6))))}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    height: "1.375rem",
                    color: nColl > spendableColl + 1e-9 && isConnected ? "error.main" : "grey.200",
                    "&:hover": { color: "common.black" },
                  }}
                >
                  <WalletGlyph />
                  <Box component="span" sx={{ fontSize: "0.875rem", fontWeight: 400, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
                    <Shimmer on={isConnected && balLoading} width="3rem" height="0.875rem">
                      {isConnected ? formatAmount(spendableColl, spendableColl > 0 && spendableColl < 1 ? 4 : 2) : "0"}
                    </Shimmer>
                  </Box>
                </ButtonBase>
              </SpaceRow>

              <SpaceRow sx={{ alignItems: "center" }}>
                <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                  <InputBase
                    value={collAmt}
                    placeholder="0"
                    onChange={(e) => {
                      const v = sanitizeAmount(e.target.value);
                      if (v != null) setCollAmt(v);
                    }}
                    inputProps={{ inputMode: "decimal", "aria-label": "Collateral deposit amount" }}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: "1.75rem",
                      fontWeight: 500,
                      lineHeight: 1.15,
                      color: nColl > spendableColl + 1e-9 && isConnected ? RED : "common.black",
                      fontVariantNumeric: "tabular-nums",
                      "& input": { padding: 0 },
                      "& input::placeholder": { color: "grey.200", opacity: 0.7 },
                    }}
                  />
                  <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    {collateral.priceUsd != null ? formatUsd(nColl * collateral.priceUsd) : "$0.00"}
                    {sim.collPostedTokens > 0 ? ` · Posted ${formatAmount(sim.collPostedTokens, 3)}` : ""}
                  </Typography>
                </Box>
                <TokenPill disabled={!onPickCollateral} onClick={onPickCollateral} sx={{ pr: onPickCollateral ? "0.625rem" : "0.75rem" }}>
                  <TokenLogo
                    code={collateral.code}
                    issuer={collateral.issuer}
                    contract={collateral.contract}
                    src={collateral.xoxno?.logoUrl}
                    size="2rem"
                  />
                  <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>{collateral.code}</Typography>
                  {onPickCollateral && <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.0625rem", color: "grey.200" }} />}
                </TokenPill>
              </SpaceRow>
            </InputPanel>

            {/* Box 2: Borrow Debt (exact VaultActionPanel InputPanel geometry) */}
            <InputPanel sx={nDebt > sim.maxBorrowTokens + 1e-6 && nDebt > 0 ? { borderColor: "error.main" } : undefined}>
              <SpaceRow>
                <Typography variant="subtitle1" color="grey.200">
                  You borrow
                </Typography>
                <ButtonBase
                  disabled={sim.maxBorrowTokens <= 0}
                  onClick={() => sim.maxBorrowTokens > 0 && setDebtAmt(String(Number(sim.maxBorrowTokens.toFixed(6))))}
                  sx={{
                    fontSize: "0.875rem",
                    fontWeight: 400,
                    color: "grey.200",
                    fontVariantNumeric: "tabular-nums",
                    "&:hover": { color: "common.black" },
                  }}
                >
                  <Shimmer on={posLoading} width="3.5rem" height="0.875rem">
                    {`Max ${formatAmount(sim.maxBorrowTokens, sim.maxBorrowTokens > 0 && sim.maxBorrowTokens < 1 ? 4 : 2)}`}
                  </Shimmer>
                </ButtonBase>
              </SpaceRow>

              <SpaceRow sx={{ alignItems: "center" }}>
                <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                  <InputBase
                    value={debtAmt}
                    placeholder="0"
                    onChange={(e) => {
                      const v = sanitizeAmount(e.target.value);
                      if (v != null) setDebtAmt(v);
                    }}
                    inputProps={{ inputMode: "decimal", "aria-label": "Borrow amount" }}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: "1.75rem",
                      fontWeight: 500,
                      lineHeight: 1.15,
                      color: nDebt > sim.maxBorrowTokens + 1e-6 && nDebt > 0 ? RED : "common.black",
                      fontVariantNumeric: "tabular-nums",
                      "& input": { padding: 0 },
                      "& input::placeholder": { color: "grey.200", opacity: 0.7 },
                    }}
                  />
                  <Typography noWrap sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                    {debt.priceUsd != null ? formatUsd(nDebt * debt.priceUsd) : "$0.00"}
                  </Typography>
                </Box>
                <TokenPill disabled={!onPickDebt} onClick={onPickDebt} sx={{ pr: onPickDebt ? "0.625rem" : "0.75rem" }}>
                  <TokenLogo code={debt.code} issuer={debt.issuer} contract={debt.contract} src={debt.xoxno?.logoUrl} size="2rem" />
                  <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>{debt.code}</Typography>
                  {onPickDebt && <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.0625rem", color: "grey.200" }} />}
                </TokenPill>
              </SpaceRow>

              {sim.maxBorrowTokens > 0 && (
                <SpaceRow sx={{ pt: "2px" }}>
                  <Typography sx={{ fontSize: "11.5px", color: "rgba(255,255,255,0.44)" }}>Quick LTV</Typography>
                  <Box sx={{ display: "inline-flex", gap: "4px" }}>
                    {[
                      { label: "Safe", frac: 0.5 },
                      { label: "70%", frac: 0.7 },
                      { label: "Max", frac: 0.98 },
                    ].map((p) => (
                      <ButtonBase
                        key={p.label}
                        onClick={() => setLtvPreset(p.frac)}
                        sx={{
                          px: "8px",
                          py: "2px",
                          borderRadius: "9999px",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "rgba(255,255,255,0.68)",
                          backgroundColor: "rgba(255,255,255,0.06)",
                          "&:hover": { backgroundColor: "rgba(255,255,255,0.14)", color: "#FFFFFF" },
                        }}
                      >
                        {p.label}
                      </ButtonBase>
                    ))}
                  </Box>
                </SpaceRow>
              )}
            </InputPanel>
          </>
        ) : (
          <>
            {/* Repay Debt Box */}
            <InputPanel>
              <SpaceRow>
                <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>Repay Debt</Typography>
                {isConnected && (
                  <ButtonBase
                    onClick={() => maxRepayTokens > 0 && setDebtAmt(String(Number(maxRepayTokens.toFixed(6))))}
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
                    {`Owed ${formatAmount(sim.debtOwedTokens, 4)} ${debt.code}`}
                  </ButtonBase>
                )}
              </SpaceRow>
              <SpaceRow>
                <InputBase
                  value={debtAmt}
                  placeholder="0"
                  onChange={(e) => {
                    const v = sanitizeAmount(e.target.value);
                    if (v != null) setDebtAmt(v);
                  }}
                  inputProps={{ inputMode: "decimal", "aria-label": "Repay amount" }}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: "26px",
                    fontWeight: 600,
                    lineHeight: 1.2,
                    color: nDebt > debtWalletBal + 1e-9 && isConnected ? RED : "#FFFFFF",
                    fontVariantNumeric: "tabular-nums",
                  }}
                />
                <TokenPill disabled>
                  <TokenLogo code={debt.code} issuer={debt.issuer} contract={debt.contract} src={debt.xoxno?.logoUrl} size="26px" />
                  <Typography sx={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>{debt.code}</Typography>
                </TokenPill>
              </SpaceRow>
              <SpaceRow>
                <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums" }}>
                  Wallet: {formatAmount(debtWalletBal, 4)} {debt.code}
                </Typography>
                {maxRepayTokens > 0 && (
                  <ButtonBase
                    onClick={() => setDebtAmt(String(Number(maxRepayTokens.toFixed(6))))}
                    sx={{
                      px: "8px",
                      py: "2px",
                      borderRadius: "9999px",
                      fontSize: "11px",
                      fontWeight: 600,
                      color: "rgba(255,255,255,0.72)",
                      backgroundColor: "rgba(255,255,255,0.06)",
                      "&:hover": { backgroundColor: "rgba(255,255,255,0.14)", color: "#FFFFFF" },
                    }}
                  >
                    MAX
                  </ButtonBase>
                )}
              </SpaceRow>
            </InputPanel>

            {/* Optional inline Collateral Withdraw (atomic 1-tx on Blend/Precept) */}
            {sim.collPostedTokens > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <ButtonBase
                  onClick={() => {
                    setWithWithdraw((v) => !v);
                    if (withWithdraw) setCollAmt("");
                  }}
                  sx={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    px: "12px",
                    py: "8px",
                    borderRadius: "12px",
                    backgroundColor: "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    color: "rgba(255,255,255,0.78)",
                    fontSize: "12.5px",
                    fontWeight: 500,
                    "&:hover": { backgroundColor: "rgba(255,255,255,0.06)", color: "#FFFFFF" },
                  }}
                >
                  <span>+ Also withdraw {collateral.code} collateral</span>
                  <KeyboardArrowDownRoundedIcon
                    sx={{ fontSize: "17px", transform: withWithdraw ? "rotate(180deg)" : "none", transition: "transform 150ms" }}
                  />
                </ButtonBase>
                <Collapse in={withWithdraw}>
                  <InputPanel>
                    <SpaceRow>
                      <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Withdraw Collateral</Typography>
                      <ButtonBase
                        onClick={() => setCollAmt(String(Number(sim.collPostedTokens.toFixed(6))))}
                        sx={{ fontSize: "12px", color: "rgba(255,255,255,0.62)", "&:hover": { color: "#FFFFFF" } }}
                      >
                        Posted {formatAmount(sim.collPostedTokens, 4)} {collateral.code}
                      </ButtonBase>
                    </SpaceRow>
                    <SpaceRow>
                      <InputBase
                        value={collAmt}
                        placeholder="0"
                        onChange={(e) => {
                          const v = sanitizeAmount(e.target.value);
                          if (v != null) setCollAmt(v);
                        }}
                        inputProps={{ inputMode: "decimal", "aria-label": "Collateral withdraw amount" }}
                        sx={{ flex: 1, minWidth: 0, fontSize: "24px", fontWeight: 600, color: "#FFFFFF", fontVariantNumeric: "tabular-nums" }}
                      />
                      <TokenPill disabled>
                        <TokenLogo
                          code={collateral.code}
                          issuer={collateral.issuer}
                          contract={collateral.contract}
                          src={collateral.xoxno?.logoUrl}
                          size="24px"
                        />
                        <Typography sx={{ fontSize: "13.5px", fontWeight: 600, color: "#FFFFFF" }}>{collateral.code}</Typography>
                      </TokenPill>
                    </SpaceRow>
                  </InputPanel>
                </Collapse>
              </Box>
            )}
          </>
        )}

        {/* Live Before -> After Health & Liquidation Summary */}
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
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>Health Factor</Typography>
            <Typography sx={{ fontSize: "13px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: healthColor(sim.healthAfter) }}>
              {sim.healthBefore != null ? sim.healthBefore.toFixed(2) : "∞"}
              {(nColl > 0 || nDebt > 0) && (
                <> → {sim.healthAfter != null ? sim.healthAfter.toFixed(2) : "∞"}</>
              )}
            </Typography>
          </SpaceRow>
          <SpaceRow>
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.56)" }}>
              Liq. Price ({collateral.code}/{debt.code})
            </Typography>
            <Typography sx={{ fontSize: "13px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "#FFFFFF" }}>
              {sim.liqPriceAfter != null && sim.liqPriceAfter > 0
                ? `${sim.liqPriceAfter >= 1 ? sim.liqPriceAfter.toFixed(4) : sim.liqPriceAfter.toPrecision(4)}${
                    sim.liqMoveAfterPct != null ? ` (${sim.liqMoveAfterPct.toFixed(1)}%)` : ""
                  }`
                : "—"}
            </Typography>
          </SpaceRow>
        </Box>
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
