"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pushNote } from "@/components/layout/NotificationButton";
import TxDialog from "@/components/tx/TxDialog";
import { formatAmount, formatUsd } from "@/lib/format";
import { readableError, refreshAfterTx, runBuilt, toBase, type TxStep } from "@/lib/tx";
import { WatchOnlyError } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { sanitizeAmount, type DetailRow } from "../ActionCard";
import { LEND_PROTOCOLS, actionBlock, borrowHref, pct, type BlendPoolInfo, type Market, type UserLeg } from "../lendData";
import { CollapsibleDetails, GREEN, InputPanel, ORANGE, SpaceRow, TokenPill, WalletGlyph } from "./LendActionPrimitives";
import { effectiveRates, SAFE_BORROW_HEALTH } from "./lendRateMath";

export type SupplyActionTab = "supply" | "withdraw";

export default function LendSupplyAction({
  market,
  poolMarkets,
  tab,
  onTab,
  blndPx,
  walletBal,
  balLoading,
  posLoading,
  legs,
  poolInfo,
  selectedAccountId,
  onSelectAccountId,
  onPreviewDeltaUsd,
}: {
  market: Market;
  poolMarkets: Market[];
  tab: SupplyActionTab;
  onTab: (next: SupplyActionTab) => void;
  blndPx: number | null;
  walletBal: number;
  balLoading: boolean;
  posLoading: boolean;
  legs: UserLeg[];
  poolInfo?: BlendPoolInfo | null;
  selectedAccountId: string | null;
  onSelectAccountId: (id: string | null) => void;
  onPreviewDeltaUsd?: (deltaUsd: number) => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;

  const [amount, setAmount] = useState("");
  const [useAsCollateral, setUseAsCollateral] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({
    open: false,
    title: "",
    steps: [],
    error: null,
  });

  useEffect(() => {
    setAmount("");
    setDetailsOpen(false);
  }, [tab, market.key]);

  useEffect(() => {
    setUseAsCollateral(false);
  }, [market.key]);

  const { effSupplyApy, supBlnd } = effectiveRates(market, blndPx);
  const px = market.priceUsd ?? null;

  // Find user's supply in this market and check if they also have debt in this pool/account.
  const myLeg = legs.find((l) => l.contract === market.contract) ?? null;
  const suppliedTokens = myLeg ? myLeg.supplied + myLeg.lent : 0;
  const hasPoolDebt = legs.some((l) => l.borrowed > 0 || l.borrowedUsd > 0.01);
  const primaryDebtLeg = legs.find((l) => l.borrowed > 0 || l.borrowedUsd > 0.01) ?? null;
  const primaryDebtMarket = primaryDebtLeg ? poolMarkets.find((m) => m.contract === primaryDebtLeg.contract) ?? null : null;

  const xoxnoAccounts = useMemo(() => {
    if (market.protocol !== "xoxno") return [];
    const seen = new Map<string, { accountId: string; spokeId: number; usd: number }>();
    for (const l of legs) {
      const id = l.xoxno?.accountId;
      if (!id) continue;
      const prev = seen.get(id) ?? { accountId: id, spokeId: l.xoxno?.spokeId ?? 0, usd: 0 };
      prev.usd += l.suppliedUsd;
      seen.set(id, prev);
    }
    return [...seen.values()];
  }, [market.protocol, legs]);

  // Safe max withdraw respecting active debt health factor >= 1.10.
  const maxWithdrawTokens = useMemo(() => {
    if (!(suppliedTokens > 0)) return 0;
    if (!hasPoolDebt || !myLeg || !px || px <= 0) return suppliedTokens;
    // Plain non-collateral lent tokens are always freely withdrawable first.
    const freeLent = myLeg.lent;
    const cf = (market.ltvPct ?? 0) / 100;
    if (cf <= 0 || !(myLeg.supplied > 0)) return suppliedTokens;
    const effColl = poolInfo?.effCollateralUsd ?? 0;
    const effDebt = poolInfo?.effDebtUsd ?? 0;
    if (effDebt <= 0) return suppliedTokens;
    const spareEff = Math.max(0, effColl - effDebt * SAFE_BORROW_HEALTH);
    const maxCollUsd = spareEff / cf;
    return Math.min(suppliedTokens, freeLent + maxCollUsd / px);
  }, [suppliedTokens, hasPoolDebt, myLeg, px, market.ltvPct, poolInfo]);

  const spendableMax =
    tab === "supply"
      ? market.code === "XLM" && !market.issuer
        ? Math.max(0, Number((walletBal - 2).toFixed(7)))
        : walletBal
      : maxWithdrawTokens;

  const n = Number(amount || 0);
  const deltaUsd = px != null && n > 0 ? (tab === "supply" ? n * px : -n * px) : 0;

  useEffect(() => {
    onPreviewDeltaUsd?.(deltaUsd);
  }, [deltaUsd, onPreviewDeltaUsd]);

  const newUtilPct = useMemo(() => {
    const nextSupplied = Math.max(0, market.suppliedUsd + deltaUsd);
    return nextSupplied > 0 ? Math.min(100, (market.borrowedUsd / nextSupplied) * 100) : market.utilPct;
  }, [market.suppliedUsd, market.borrowedUsd, market.utilPct, deltaUsd]);

  const yearlyUsd =
    px != null && effSupplyApy != null && n > 0 ? (n * px * effSupplyApy) / 100 : null;

  const atMaxWithdraw = tab === "withdraw" && n > 0 && suppliedTokens > 0 && Math.abs(n - suppliedTokens) < 1e-6 && !hasPoolDebt;

  // Choose XOXNO supply spoke silently (prefer highest-LTV or first supplyable spoke)
  const xoxnoSpokeId = useMemo(() => {
    if (market.protocol !== "xoxno" || !market.xoxno) return null;
    if (selectedAccountId) {
      const acc = xoxnoAccounts.find((a) => a.accountId === selectedAccountId);
      if (acc?.spokeId) return acc.spokeId;
    }
    const eligible = market.xoxno.spokes.filter((s) => s.canSupply);
    return [...eligible].sort((a, b) => b.ltvBps - a.ltvBps)[0]?.spokeId ?? null;
  }, [market.protocol, market.xoxno, selectedAccountId, xoxnoAccounts]);

  const blockReason = useMemo(() => {
    const protoBlock = tab === "supply" ? actionBlock(market, "supply") : null;
    if (protoBlock) return protoBlock;
    if (!isConnected) return null;
    if (!(n > 0)) return "Enter an amount";
    if (tab === "supply") {
      if (n > walletBal + 1e-9) return `Insufficient ${market.code} balance`;
      if (market.minPosition && n < market.minPosition && suppliedTokens === 0) {
        return `Minimum ${formatAmount(market.minPosition, 4)} ${market.code}`;
      }
    } else {
      if (!(suppliedTokens > 0)) return `No ${market.code} supplied`;
      if (n > maxWithdrawTokens + 1e-6) return hasPoolDebt ? "Lower amount to keep loan healthy" : `Exceeds supplied ${market.code}`;
    }
    return null;
  }, [tab, market, isConnected, n, walletBal, suppliedTokens, maxWithdrawTokens, hasPoolDebt]);

  const handleSubmit = async () => {
    if (!isConnected || !activeWallet || !me) {
      openConnectModal();
      return;
    }
    if (!market.contract || !(n > 0)) return;
    const baseAmt = atMaxWithdraw ? "max" : toBase(amount, market.decimals);
    if (!baseAmt) return;
    setBusy(true);
    const isPreceptLend = market.protocol === "precept" && !market.canCollateral;
    const isPlainBlend = market.protocol === "blend" && (!useAsCollateral || !market.canCollateral);
    const actions: { action: string; asset: string; amount: string }[] = [];
    if (tab === "supply") {
      actions.push({
        action: isPreceptLend || isPlainBlend ? "lend" : "supply",
        asset: market.contract,
        amount: baseAmt,
      });
    } else if (market.protocol === "blend" && myLeg && myLeg.lent > 0) {
      if (myLeg.supplied <= 0) {
        actions.push({ action: "unlend", asset: market.contract, amount: baseAmt });
      } else if (atMaxWithdraw) {
        actions.push({ action: "unlend", asset: market.contract, amount: "max" });
        actions.push({ action: "withdraw", asset: market.contract, amount: "max" });
      } else if (n <= myLeg.lent + 1e-9) {
        actions.push({ action: "unlend", asset: market.contract, amount: baseAmt });
      } else {
        actions.push({ action: "unlend", asset: market.contract, amount: "max" });
        const remBase = toBase(Math.max(0, n - myLeg.lent), market.decimals);
        if (remBase) actions.push({ action: "withdraw", asset: market.contract, amount: remBase });
      }
    } else {
      actions.push({
        action: isPreceptLend ? "unlend" : "withdraw",
        asset: market.contract,
        amount: baseAmt,
      });
    }
    const label = `${tab === "supply" ? "Supply" : "Withdraw"} ${formatAmount(n, 4)} ${market.code}`;
    setTx({ open: true, title: label, steps: [{ key: "s0", label, status: "building" }], error: null });
    try {
      const body: Record<string, unknown> = {
        protocol: market.protocol,
        from: me,
        actions,
      };
      if (market.protocol === "blend" || market.protocol === "precept") {
        body.pool = market.pool;
      } else {
        body.xoxno = {
          hubId: market.xoxno?.hubId ?? 1,
          spokeId: xoxnoSpokeId ?? 1,
          accountId: selectedAccountId ?? myLeg?.xoxno?.accountId ?? "0",
        };
      }
      await runBuilt("/api/lending/build", body, activeWallet, (steps) => setTx((prev) => ({ ...prev, steps })));
      setAmount("");
      pushNote(me, `${tab === "supply" ? "Supplied" : "Withdrew"} ${formatAmount(n, 4)} ${market.code} on ${market.poolName}`);
      refreshAfterTx(me);
    } catch (e) {
      const msg = e instanceof WatchOnlyError ? e.message : readableError(e);
      setTx((prev) => ({ ...prev, error: msg }));
    } finally {
      setBusy(false);
    }
  };

  const canToggleCollateral = market.protocol === "blend" && market.canCollateral;

  const detailRows: DetailRow[] = [
    { label: "Supply APY", value: pct(effSupplyApy), color: GREEN },
    ...(supBlnd != null ? [{ label: "BLND rewards", value: `+${pct(supBlnd)}`, color: GREEN }] : []),
    ...(canToggleCollateral && tab === "supply"
      ? [{ label: "Supply mode", value: useAsCollateral ? "Collateral" : "Earn only" }]
      : []),
    {
      label: "Utilization",
      value:
        newUtilPct != null && market.utilPct != null && Math.abs(newUtilPct - market.utilPct) >= 0.1
          ? `${market.utilPct.toFixed(1)}% → ${newUtilPct.toFixed(1)}%`
          : pct(market.utilPct, 1),
    },
    ...(market.backstopRate != null && market.backstopRate > 0
      ? [{ label: "Backstop fee", value: `${(market.backstopRate * 100).toFixed(1)}%` }]
      : []),
    ...(market.minPosition != null && market.minPosition > 0
      ? [{ label: "Minimum supply", value: `${formatAmount(market.minPosition, 4)} ${market.code}` }]
      : []),
  ];

  const hf = poolInfo?.healthFactor ?? null;

  const proto = LEND_PROTOCOLS[market.protocol];
  const over = isConnected && n > spendableMax + 1e-9;
  const inputUsd = px != null ? n * px : 0;
  const positionCode = `${market.protocol === "blend" ? "b" : market.protocol === "xoxno" ? "x" : "p"}${market.code}`;

  const renderPositionPill = () => (
    <TokenPill disabled sx={{ pr: "0.75rem" }}>
      <Box sx={{ position: "relative", width: "2rem", height: "2rem", flexShrink: 0 }}>
        <TokenLogo code={market.code} issuer={market.issuer} contract={market.contract} src={market.xoxno?.logoUrl} size="2rem" />
        <Box
          component="img"
          src={proto.logo}
          alt=""
          sx={{
            position: "absolute",
            right: "-2px",
            bottom: "-2px",
            width: "13px",
            height: "13px",
            borderRadius: "3px",
            objectFit: proto.logo.endsWith(".svg") ? "contain" : "cover",
            backgroundColor: "#0F0F0F",
          }}
        />
      </Box>
      <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black", maxWidth: "8.5rem" }} noWrap>
        {positionCode}
      </Typography>
    </TokenPill>
  );

  const renderAssetPill = () => (
    <TokenPill disabled sx={{ pr: "0.75rem" }}>
      <TokenLogo code={market.code} issuer={market.issuer} contract={market.contract} src={market.xoxno?.logoUrl} size="2rem" />
      <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>{market.code}</Typography>
    </TokenPill>
  );

  return (
    <>
      <ActionCard
        portalsStyle
        tabs={[
          { id: "supply", label: "Supply", blocked: actionBlock(market, "supply") },
          { id: "withdraw", label: "Withdraw" },
        ]}
        active={tab}
        onTab={(id) => onTab(id as SupplyActionTab)}
        cta={!isConnected ? "Connect Wallet" : tab === "supply" ? "Supply" : "Withdraw"}
        blocker={isConnected ? blockReason : null}
        busy={busy}
        onSubmit={() => void handleSubmit()}
        footer={
          <CollapsibleDetails
            open={detailsOpen}
            onToggle={() => setDetailsOpen((o) => !o)}
            summary={`${pct(effSupplyApy)} APY`}
            rows={detailRows}
          />
        }
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {/* Contextual cross-mode notice ONLY when wallet has active debt in the same pool */}
          {hasPoolDebt && (
            <Box
              component={Link}
              href={borrowHref(market, primaryDebtMarket ?? undefined, { action: "repay" })}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                px: "12px",
                py: "8px",
                borderRadius: "12px",
                textDecoration: "none",
                backgroundColor: "rgba(212, 134, 85, 0.10)",
                border: "1px solid rgba(212, 134, 85, 0.28)",
                "&:hover": { backgroundColor: "rgba(212, 134, 85, 0.16)" },
              }}
            >
              <Typography sx={{ fontSize: "12px", fontWeight: 500, color: ORANGE }}>
                Backing active loan{hf != null ? ` · HF ${hf.toFixed(2)}` : ""}
              </Typography>
              <Typography sx={{ fontSize: "12px", fontWeight: 600, color: "#FFFFFF" }}>Manage Borrow →</Typography>
            </Box>
          )}

          {/* XOXNO position selector ONLY when user holds 2+ accounts in this hub */}
          {xoxnoAccounts.length >= 2 && (
            <SpaceRow sx={{ px: "4px" }}>
              <Typography sx={{ fontSize: "12px", color: "grey.200" }}>Position</Typography>
              <Box sx={{ display: "inline-flex", gap: "4px", flexWrap: "wrap" }}>
                {xoxnoAccounts.map((a) => {
                  const sel = (selectedAccountId ?? xoxnoAccounts[0].accountId) === a.accountId;
                  return (
                    <ButtonBase
                      key={a.accountId}
                      onClick={() => onSelectAccountId(a.accountId)}
                      sx={{
                        px: "8px",
                        py: "3px",
                        borderRadius: "9999px",
                        fontSize: "11.5px",
                        fontWeight: 600,
                        backgroundColor: sel ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.04)",
                        color: sel ? "#FFFFFF" : "grey.200",
                      }}
                    >
                      #{a.accountId} · {formatUsd(a.usd)}
                    </ButtonBase>
                  );
                })}
              </Box>
            </SpaceRow>
          )}

          {/* TOP PANEL: Exact VaultActionPanel layout ("You pay" / clickable wallet glyph balance) */}
          <InputPanel sx={over ? { borderColor: "error.main" } : undefined}>
            <SpaceRow>
              <Typography variant="subtitle1" color="grey.200">
                {tab === "supply" ? "You supply" : "You withdraw"}
              </Typography>
              <ButtonBase
                disabled={!isConnected || spendableMax <= 0}
                onClick={() => spendableMax > 0 && setAmount(String(Number(spendableMax.toFixed(6))))}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.25rem",
                  height: "1.375rem",
                  color: over ? "error.main" : "grey.200",
                  "&:hover": { color: "common.black" },
                }}
              >
                <WalletGlyph />
                <Box
                  component="span"
                  sx={{
                    fontSize: "0.875rem",
                    fontWeight: 400,
                    lineHeight: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <Shimmer on={isConnected && (tab === "supply" ? balLoading : posLoading)} width="3rem" height="0.875rem">
                    {isConnected ? formatAmount(spendableMax, spendableMax > 0 && spendableMax < 1 ? 4 : 2) : "0"}
                  </Shimmer>
                </Box>
              </ButtonBase>
            </SpaceRow>

            <SpaceRow sx={{ alignItems: "center" }}>
              <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                <InputBase
                  placeholder="0"
                  value={amount}
                  onChange={(e) => {
                    const v = sanitizeAmount(e.target.value);
                    if (v != null) setAmount(v);
                  }}
                  inputProps={{ inputMode: "decimal", "aria-label": tab === "supply" ? "Amount to supply" : "Amount to withdraw" }}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: "1.75rem",
                    fontWeight: 500,
                    lineHeight: 1.15,
                    color: "common.black",
                    fontVariantNumeric: "tabular-nums",
                    "& input": { padding: 0 },
                    "& input::placeholder": { color: "grey.200", opacity: 0.7 },
                  }}
                />
                <Typography
                  noWrap
                  sx={{
                    fontSize: "0.8125rem",
                    fontWeight: 400,
                    color: over ? "error.main" : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatUsd(inputUsd)}
                </Typography>
              </Box>
              {tab === "supply" ? renderAssetPill() : renderPositionPill()}
            </SpaceRow>
          </InputPanel>

          {/* BOTTOM PANEL: Exact VaultActionPanel "You receive" layout */}
          <InputPanel>
            <SpaceRow>
              <Typography variant="subtitle1" color="grey.200">
                You receive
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
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  <Shimmer on={isConnected && (tab === "supply" ? posLoading : balLoading)} width="3rem" height="0.875rem">
                    {isConnected
                      ? tab === "supply"
                        ? formatAmount(suppliedTokens, suppliedTokens > 0 && suppliedTokens < 1 ? 4 : 2)
                        : formatAmount(walletBal, walletBal > 0 && walletBal < 1 ? 4 : 2)
                      : "0"}
                  </Shimmer>
                </Box>
              </Box>
            </SpaceRow>

            <SpaceRow sx={{ alignItems: "center" }}>
              <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "1.75rem",
                    fontWeight: 500,
                    lineHeight: 1.15,
                    color: n > 0 ? "common.black" : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {n > 0 ? formatAmount(n, n < 1 ? 5 : 4) : "0"}
                </Typography>
                <Typography
                  noWrap
                  sx={{
                    fontSize: "0.8125rem",
                    fontWeight: 400,
                    color: tab === "supply" && yearlyUsd != null && yearlyUsd > 0 ? GREEN : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {tab === "supply" && yearlyUsd != null && yearlyUsd > 0
                    ? `${formatUsd(inputUsd)} · +${formatUsd(yearlyUsd)}/yr`
                    : formatUsd(inputUsd)}
                </Typography>
              </Box>
              {tab === "supply" ? renderPositionPill() : renderAssetPill()}
            </SpaceRow>
          </InputPanel>

          {/* Blend Supply Mode: Collateral (default) vs. Earn-only */}
          {tab === "supply" && canToggleCollateral && (
            <SpaceRow sx={{ px: "2px", py: "4px" }}>
              <Box sx={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                <Typography sx={{ fontSize: "13.5px", fontWeight: 500, color: "common.black", lineHeight: 1.25 }}>
                  Use as collateral
                </Typography>
                <Tooltip
                  title="When on, your supply earns yield and can back borrowing in this pool. Turn off to earn the same APY while keeping these funds isolated from debt and liquidation."
                  arrow
                  placement="top"
                >
                  <InfoOutlinedIcon sx={{ fontSize: "14px", color: "rgba(255,255,255,0.42)", cursor: "help" }} />
                </Tooltip>
              </Box>
              <ButtonBase
                type="button"
                role="switch"
                aria-checked={useAsCollateral}
                aria-label="Use supplied asset as collateral"
                onClick={() => setUseAsCollateral((v) => !v)}
                sx={{
                  position: "relative",
                  width: "42px",
                  height: "24px",
                  borderRadius: "9999px",
                  p: "2px",
                  flexShrink: 0,
                  justifyContent: "flex-start",
                  backgroundColor: useAsCollateral ? GREEN : "rgba(255, 255, 255, 0.10)",
                  border: `1px solid ${useAsCollateral ? "rgba(55, 174, 127, 0.75)" : "rgba(255, 255, 255, 0.14)"}`,
                  boxShadow: useAsCollateral ? "inset 0 1px 2px rgba(0,0,0,0.18)" : "inset 0 1px 2px rgba(0,0,0,0.35)",
                  transition: "background-color 180ms ease, border-color 180ms ease",
                  "&:hover": {
                    backgroundColor: useAsCollateral ? "#3EC08D" : "rgba(255, 255, 255, 0.16)",
                  },
                }}
              >
                <Box
                  component="span"
                  sx={{
                    display: "block",
                    width: "18px",
                    height: "18px",
                    borderRadius: "9999px",
                    backgroundColor: "#FFFFFF",
                    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.38)",
                    transform: useAsCollateral ? "translateX(18px)" : "translateX(0px)",
                    transition: "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </ButtonBase>
            </SpaceRow>
          )}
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
