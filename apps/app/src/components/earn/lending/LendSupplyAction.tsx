"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pushNote } from "@/components/layout/NotificationButton";
import TxDialog from "@/components/tx/TxDialog";
import { formatAmount, formatUsd } from "@/lib/format";
import { readableError, refreshAfterTx, runBuilt, toBase, type TxStep } from "@/lib/tx";
import { WatchOnlyError } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { sanitizeAmount, type DetailRow } from "../ActionCard";
import { actionBlock, borrowHref, pct, type BlendPoolInfo, type Market, type UserLeg } from "../lendData";
import { CollapsibleDetails, GREEN, InputPanel, ORANGE, RED, SpaceRow, TokenPill, WalletGlyph } from "./LendActionPrimitives";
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
  const [isolateFromDebt, setIsolateFromDebt] = useState(false);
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
    const isPlainBlend = market.protocol === "blend" && (isolateFromDebt || !market.canCollateral);
    const actionKind =
      tab === "supply"
        ? isPreceptLend || isPlainBlend
          ? "lend"
          : "supply"
        : isPreceptLend || (myLeg && myLeg.lent >= n && myLeg.supplied === 0)
          ? "unlend"
          : "withdraw";
    const label = `${tab === "supply" ? "Supply" : "Withdraw"} ${formatAmount(n, 4)} ${market.code}`;
    setTx({ open: true, title: label, steps: [{ key: "s0", label, status: "building" }], error: null });
    try {
      const body: Record<string, unknown> = {
        protocol: market.protocol,
        from: me,
        actions: [{ action: actionKind, asset: market.contract, amount: baseAmt }],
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

  const detailRows: DetailRow[] = [
    { label: "Supply APY", value: pct(effSupplyApy), color: GREEN },
    ...(supBlnd != null ? [{ label: "BLND rewards", value: `+${pct(supBlnd)}`, color: GREEN }] : []),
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
        cta={!isConnected ? "Connect Wallet" : tab === "supply" ? `Supply ${market.code}` : `Withdraw ${market.code}`}
        blocker={blockReason}
        busy={busy}
        onSubmit={() => void handleSubmit()}
        footer={
          <CollapsibleDetails
            open={detailsOpen}
            onToggle={() => setDetailsOpen((o) => !o)}
            rows={detailRows}
            extra={
              market.protocol === "blend" && hasPoolDebt && tab === "supply" && market.canCollateral ? (
                <SpaceRow sx={{ pt: "4px" }}>
                  <Typography sx={{ fontSize: "12.5px", color: "grey.200" }}>Keep isolated from debt (Earn only)</Typography>
                  <Switch size="small" checked={isolateFromDebt} onChange={(e) => setIsolateFromDebt(e.target.checked)} />
                </SpaceRow>
              ) : null
            }
          />
        }
      >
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

        {/* Top Input Panel */}
        <InputPanel>
          <SpaceRow>
            <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>
              {tab === "supply" ? "You supply" : "You withdraw"}
            </Typography>
            {isConnected && (
              <ButtonBase
                onClick={() => spendableMax > 0 && setAmount(String(Number(spendableMax.toFixed(6))))}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  fontSize: "12.5px",
                  fontWeight: 500,
                  color: "rgba(255,255,255,0.62)",
                  fontVariantNumeric: "tabular-nums",
                  "&:hover": { color: "#FFFFFF" },
                }}
              >
                <WalletGlyph />
                <Shimmer on={tab === "supply" ? balLoading : posLoading} width="3.5rem" height="0.95rem">
                  {`${formatAmount(spendableMax, spendableMax >= 100 ? 2 : 4)} ${market.code}`}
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
              inputProps={{ inputMode: "decimal", "aria-label": tab === "supply" ? "Supply amount" : "Withdraw amount" }}
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: "28px",
                fontWeight: 600,
                lineHeight: 1.2,
                color: n > spendableMax + 1e-9 && isConnected ? RED : "#FFFFFF",
                fontVariantNumeric: "tabular-nums",
              }}
            />
            <TokenPill disabled>
              <TokenLogo code={market.code} issuer={market.issuer} contract={market.contract} src={market.xoxno?.logoUrl} size="28px" />
              <Typography sx={{ fontSize: "14.5px", fontWeight: 600, color: "#FFFFFF" }}>{market.code}</Typography>
            </TokenPill>
          </SpaceRow>

          <SpaceRow>
            <Typography sx={{ fontSize: "12.5px", color: "rgba(255,255,255,0.44)", fontVariantNumeric: "tabular-nums" }}>
              {px != null ? formatUsd(n * px) : "—"}
            </Typography>
            {isConnected && spendableMax > 0 && (
              <Box sx={{ display: "inline-flex", gap: "4px" }}>
                {[0.25, 0.5, 1].map((f) => (
                  <ButtonBase
                    key={f}
                    onClick={() => setAmount(String(Number((spendableMax * f).toFixed(6))))}
                    sx={{
                      px: "7px",
                      py: "2px",
                      borderRadius: "9999px",
                      fontSize: "11px",
                      fontWeight: 600,
                      color: "rgba(255,255,255,0.68)",
                      backgroundColor: "rgba(255,255,255,0.06)",
                      "&:hover": { backgroundColor: "rgba(255,255,255,0.14)", color: "#FFFFFF" },
                    }}
                  >
                    {f === 1 ? "MAX" : `${f * 100}%`}
                  </ButtonBase>
                ))}
              </Box>
            )}
          </SpaceRow>
        </InputPanel>

        {/* Bottom Output / Yield Preview Panel */}
        <InputPanel>
          <SpaceRow>
            <Typography sx={{ fontSize: "13px", fontWeight: 500, color: "rgba(255,255,255,0.56)" }}>
              {tab === "supply" ? "Estimated yearly yield" : "You receive"}
            </Typography>
            <Typography sx={{ fontSize: "12.5px", fontWeight: 600, color: GREEN, fontVariantNumeric: "tabular-nums" }}>
              {pct(effSupplyApy)} APY
            </Typography>
          </SpaceRow>
          <SpaceRow>
            <Typography
              sx={{
                fontSize: "22px",
                fontWeight: 600,
                color: tab === "supply" ? (yearlyUsd && yearlyUsd > 0 ? GREEN : "rgba(255,255,255,0.45)") : "#FFFFFF",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {tab === "supply"
                ? yearlyUsd != null && yearlyUsd > 0
                  ? `+${formatUsd(yearlyUsd)} / yr`
                  : "$0.00 / yr"
                : n > 0
                  ? `${formatAmount(n, 4)} ${market.code}`
                  : `0 ${market.code}`}
            </Typography>
          </SpaceRow>
          {tab === "withdraw" && suppliedTokens > 0 && (
            <Typography sx={{ fontSize: "12px", color: "rgba(255,255,255,0.46)", fontVariantNumeric: "tabular-nums" }}>
              Remaining supply: {formatAmount(Math.max(0, suppliedTokens - n), 4)} {market.code}
            </Typography>
          )}
        </InputPanel>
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
