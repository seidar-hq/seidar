"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import { pushNote } from "@/components/layout/NotificationButton";
import TokenSelectDialog, { type SwapToken } from "@/components/swap/TokenSelectDialog";
import { fromBase, useSwapQuote, useTrustline, type Quote } from "@/components/swap/useSwapQuote";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import TxDialog from "@/components/tx/TxDialog";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, hasTrustline } from "@/lib/payment";
import {
  TxError,
  TxPending,
  postJson,
  readableError,
  refreshAfterTx,
  runBuilt,
  signAndSend,
  toBase,
  type TxStep,
} from "@/lib/tx";
import { WatchOnlyError } from "@/lib/wallets";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { DetailRows, sanitizeAmount, type DetailRow } from "./ActionCard";
import { apyText, vaultProtocol, withdrawalText, type VaultDetailInfo, type VaultListRow } from "./vaultData";

const GREEN = "#37AE7F";
const SLIPPAGE_PCT = 0.5;

const InputPanel = styled(Box)(({ theme }) => {
  const dark = theme.palette.mode === "dark";
  return {
    display: "flex",
    flexDirection: "column",
    gap: "0.625rem",
    width: "100%",
    padding: "1rem",
    borderRadius: "18px",
    backgroundColor: dark ? theme.palette.surfaceBg.softInset : theme.palette.grey[400],
    border: `1px solid ${dark ? theme.palette.surfaceBg.softInsetStrong : theme.palette.border.main600}`,
  };
});

const SpaceRow = styled(Box)({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  gap: "0.5rem",
});

const TokenPill = styled(ButtonBase)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.45rem",
  flexShrink: 0,
  height: "2.375rem",
  padding: "0.25rem 0.625rem 0.25rem 0.3rem",
  borderRadius: "9999px",
  backgroundColor: theme.palette.overlay.white08,
  border: `1px solid ${theme.palette.grey[300]}`,
  transition: "background-color 140ms ease",
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
  "&.Mui-disabled": { color: "inherit", opacity: 1 },
}));

function WalletGlyph() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path d="M18 4.5H5.5a2 2 0 0 0 0 4h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5V6.5" />
      <circle cx="16.75" cy="14" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

type BalanceEntry = { code?: string; issuer?: string | null; amount?: number };

async function fetchLiveAssetBalance(address: string, code: string, issuer: string | null): Promise<number | null> {
  try {
    const res = await apiJson<{ tokens?: BalanceEntry[] }>(`/api/balances?address=${encodeURIComponent(address)}`, undefined, 15_000);
    const hit = (res?.tokens ?? []).find(
      (t) => (t.code ?? "").toUpperCase() === code.toUpperCase() && (t.issuer ?? null) === issuer,
    );
    return typeof hit?.amount === "number" && Number.isFinite(hit.amount) ? hit.amount : 0;
  } catch {
    return null;
  }
}

export type VaultActionMode = "deposit" | "withdraw";

export default function VaultActionPanel({
  vault,
  detail,
  issuer,
  tab,
  onTab,
  deposited,
  mineShares,
  walletBal,
  vaultPrice,
  posLoading,
  balLoading,
}: {
  vault: VaultListRow;
  detail?: VaultDetailInfo;
  issuer: string | null;
  tab: VaultActionMode;
  onTab: (mode: VaultActionMode) => void;
  deposited: number;
  mineShares?: string | null;
  walletBal: number;
  vaultPrice: number | null;
  posLoading: boolean;
  balLoading: boolean;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;
  const swapTokens = useSwapTokens(me);
  const meta = vaultProtocol(vault.protocol);

  const [amount, setAmount] = useState("");
  const [payContract, setPayContract] = useState<string>(vault.asset);
  const [receiveContract, setReceiveContract] = useState<string>(vault.asset);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({
    open: false,
    title: "",
    steps: [],
    error: null,
  });

  // Reset input and collapse details when switching vault or tab
  useEffect(() => {
    setAmount("");
    setDetailsOpen(false);
  }, [tab, vault.address]);

  useEffect(() => {
    setPayContract(vault.asset);
    setReceiveContract(vault.asset);
  }, [vault.asset]);

  // Canonical SwapToken for the vault's underlying asset
  const vaultToken = useMemo<SwapToken>(() => {
    const found =
      swapTokens.find((t) => t.contract === vault.asset) ??
      swapTokens.find((t) => t.code.toUpperCase() === vault.assetCode.toUpperCase() && (t.issuer ?? null) === issuer);
    if (found) return found;
    return {
      code: vault.assetCode,
      contract: vault.asset,
      decimals: vault.assetDecimals,
      name: vault.assetCode,
      issuer,
      balance: walletBal,
      usd: vaultPrice != null ? walletBal * vaultPrice : 0,
      price: vaultPrice,
    };
  }, [swapTokens, vault.asset, vault.assetCode, vault.assetDecimals, issuer, walletBal, vaultPrice]);

  // Ensure vaultToken is always selectable in the picker even if catalogue hasn't merged it
  const pickerTokens = useMemo(() => {
    if (swapTokens.some((t) => t.contract === vaultToken.contract)) return swapTokens;
    return [vaultToken, ...swapTokens];
  }, [swapTokens, vaultToken]);

  const payToken = useMemo(
    () => pickerTokens.find((t) => t.contract === payContract) ?? vaultToken,
    [pickerTokens, payContract, vaultToken],
  );
  const receiveToken = useMemo(
    () => pickerTokens.find((t) => t.contract === receiveContract) ?? vaultToken,
    [pickerTokens, receiveContract, vaultToken],
  );

  const needsDepositSwap = tab === "deposit" && payToken.contract !== vaultToken.contract;
  const needsWithdrawSwap = tab === "withdraw" && receiveToken.contract !== vaultToken.contract;
  const needsSwap = needsDepositSwap || needsWithdrawSwap;

  const n = Number(amount || 0);
  const sharePrice = detail?.sharePrice ?? vault.sharePrice ?? null;
  const flatShares = detail?.rewardsPaidSeparately === true;
  const effectiveSharePrice = sharePrice && sharePrice > 0 && !flatShares ? sharePrice : 1;
  const vaultDisplayLabel = vault.symbol || detail?.symbol || vault.name;
  const shareSymbol = vaultDisplayLabel;

  // User's vault share balance (denominated in share tokens, matching the vault token pill)
  const userShares = deposited > 0 ? deposited / effectiveSharePrice : 0;
  // Underlying vault asset equivalent when withdrawing `n` vault shares
  const withdrawUnderlying = tab === "withdraw" && n > 0 ? n * effectiveSharePrice : 0;

  const quoteInputBase = useMemo(() => {
    if (!(n > 0)) return null;
    if (needsDepositSwap) return toBase(amount, payToken.decimals);
    if (needsWithdrawSwap && withdrawUnderlying > 0) return toBase(withdrawUnderlying, vault.assetDecimals);
    return null;
  }, [amount, n, needsDepositSwap, needsWithdrawSwap, payToken.decimals, withdrawUnderlying, vault.assetDecimals]);

  // Live swap quote when paying with a non-vault token (Deposit) or receiving a non-vault token (Withdraw)
  const quoteFrom = needsDepositSwap ? payToken : needsWithdrawSwap ? vaultToken : null;
  const quoteTo = needsDepositSwap ? vaultToken : needsWithdrawSwap ? receiveToken : null;
  const { quote, quoteError, quoting } = useSwapQuote(quoteFrom, quoteTo, needsSwap ? quoteInputBase : null, SLIPPAGE_PCT);

  // Trustline check for the token the user will receive from a swap
  const trustTarget = needsDepositSwap ? vaultToken : needsWithdrawSwap ? receiveToken : null;
  const { trust } = useTrustline(me, trustTarget);

  // Compute live spendable balance for the top input
  const payBalance = tab === "deposit" ? (payToken.contract === vaultToken.contract ? walletBal : payToken.balance) : userShares;
  const spendableMax =
    tab === "deposit" && payToken.code === "XLM" && !payToken.issuer
      ? Math.max(0, Number((payBalance - 2).toFixed(7)))
      : payBalance;
  const atMaxWithdraw = tab === "withdraw" && n > 0 && userShares > 0 && Math.abs(n - userShares) < 1e-6;

  // Input USD value directly below the input number
  const inputPrice = tab === "deposit" ? (payToken.price ?? (payToken.contract === vaultToken.contract ? vaultPrice : null)) : vaultPrice;
  const inputUsd =
    quote?.amountInUsd != null && needsSwap
      ? quote.amountInUsd
      : inputPrice != null
        ? (tab === "withdraw" ? withdrawUnderlying : n) * inputPrice
        : null;

  // Quoted output amount & USD value for "You receive"
  const quotedVaultUnderlying = useMemo(() => {
    if (tab !== "deposit" || !(n > 0)) return 0;
    if (!needsDepositSwap) return n;
    return quote ? fromBase(quote.amountOut, vault.assetDecimals) : 0;
  }, [tab, n, needsDepositSwap, quote, vault.assetDecimals]);

  const depositSharesOut = useMemo(() => {
    if (!(quotedVaultUnderlying > 0)) return 0;
    return quotedVaultUnderlying / effectiveSharePrice;
  }, [quotedVaultUnderlying, effectiveSharePrice]);

  const withdrawOut = useMemo(() => {
    if (tab !== "withdraw" || !(n > 0)) return 0;
    if (!needsWithdrawSwap) return withdrawUnderlying;
    return quote ? fromBase(quote.amountOut, receiveToken.decimals) : 0;
  }, [tab, n, needsWithdrawSwap, withdrawUnderlying, quote, receiveToken.decimals]);

  const receiveDisplayAmt = tab === "deposit" ? depositSharesOut : withdrawOut;
  const receiveUsd = useMemo(() => {
    if (!(n > 0)) return 0;
    if (tab === "deposit") {
      if (needsDepositSwap && quote?.amountOutUsd != null) return quote.amountOutUsd;
      return vaultPrice != null ? quotedVaultUnderlying * vaultPrice : inputUsd ?? 0;
    }
    if (needsWithdrawSwap && quote?.amountOutUsd != null) return quote.amountOutUsd;
    const rxPx = receiveToken.price ?? (receiveToken.contract === vaultToken.contract ? vaultPrice : null);
    return rxPx != null ? withdrawOut * rxPx : inputUsd ?? 0;
  }, [tab, n, needsDepositSwap, needsWithdrawSwap, quote, vaultPrice, quotedVaultUnderlying, inputUsd, receiveToken, vaultToken.contract, withdrawOut]);

  const over = isConnected && n > 0 && n > spendableMax + 1e-6;
  const perfFeeBps = detail?.feesBps?.performanceFee ?? detail?.feesBps?.vaultFee;

  const blocker = (() => {
    if (!isConnected) return null;
    if (tab === "deposit" && vault.paused) return "Vault paused";
    if (tab === "withdraw" && posLoading) return "Loading your position…";
    if (tab === "deposit" && balLoading) return "Loading your balance…";
    if (tab === "withdraw" && deposited <= 0) return "Nothing deposited";
    if (!(n > 0)) return "Enter an amount";
    if (tab === "deposit" && n > spendableMax + 1e-6) return `Insufficient ${payToken.code} balance`;
    if (tab === "withdraw" && n > userShares + 1e-6) return `Insufficient ${vaultDisplayLabel} balance`;
    if (needsSwap && quoting && !quote) return "Finding best route…";
    if (needsSwap && quoteError && !quote) return quoteError;
    if (needsSwap && !quote) return "No swap route found";
    return null;
  })();

  const submit = async () => {
    if (!activeWallet || !(n > 0)) return;
    setBusy(true);
    try {
      const baseVaultReq = { protocol: vault.protocol, vault: vault.address, caller: activeWallet.address, slippageBps: 50 };

      // 1. Direct same-token Deposit or Withdraw (single transaction)
      if (!needsSwap) {
        const body =
          tab === "withdraw" && atMaxWithdraw
            ? vault.protocol === "sentora"
              ? { ...baseVaultReq, action: "withdraw", shares: "max" }
              : { ...baseVaultReq, action: "withdraw-shares", shares: mineShares ?? "0" }
            : tab === "withdraw"
              ? { ...baseVaultReq, action: "withdraw", amounts: [toBase(withdrawUnderlying, vault.assetDecimals) ?? "0"] }
              : { ...baseVaultReq, action: "deposit", amounts: [toBase(amount, vault.assetDecimals) ?? "0"] };
        const label =
          tab === "deposit"
            ? `Deposit ${amount} ${vault.assetCode} · ${vault.name}`
            : `Withdraw ${atMaxWithdraw ? "all" : formatAmount(withdrawUnderlying, 4)} ${vault.assetCode} · ${vault.name}`;
        setTx({ open: true, title: `${meta.name} · ${vault.name}`, steps: [{ key: "s0", label, status: "building" }], error: null });
        const r = await runBuilt("/api/vaults/build", body, activeWallet, (steps) => setTx((t) => ({ ...t, steps })));
        if (!r.unsigned) setAmount("");
        return;
      }

      // 2. Cross-token Zap Deposit (Swap payToken -> vaultToken, then Deposit into vault)
      if (needsDepositSwap && quote) {
        const steps: TxStep[] = [];
        const emit = (err: string | null = null) => setTx((t) => ({ ...t, steps: steps.map((s) => ({ ...s })), error: err }));

        const needVaultTrust =
          !!vaultToken.issuer &&
          (trust === false || (trust === null && (await hasTrustline(activeWallet.address, vaultToken.code, vaultToken.issuer)) === false));

        if (needVaultTrust) {
          steps.push({ key: "trust", label: `Add ${vaultToken.code} trustline`, status: "queued" });
        }
        steps.push(
          { key: "swap", label: `Swap ${amount} ${payToken.code} → ~${formatAmount(quotedVaultUnderlying, 4)} ${vaultToken.code}`, status: "queued" },
          { key: "deposit", label: `Deposit ${vaultToken.code} into ${vault.name}`, status: "queued" },
        );
        setTx({ open: true, title: `Deposit ${payToken.code} → ${vault.name}`, steps: steps.map((s) => ({ ...s })), error: null });

        const runOne = async (step: TxStep, buildXdr: () => Promise<string>, kind: string, protocol: string) => {
          step.status = "building";
          emit();
          const xdr = await buildXdr();
          step.xdr = xdr;
          const r = await signAndSend(
            xdr,
            activeWallet,
            (s) => {
              step.status = s;
              emit();
            },
            { kind, protocol },
          );
          step.hash = r.hash;
          step.status = "done";
          emit();
        };

        try {
          if (needVaultTrust && vaultToken.issuer) {
            const st = steps.find((s) => s.key === "trust")!;
            await runOne(st, () => buildTrustline(activeWallet.address, vaultToken.code, vaultToken.issuer!), "trustline", "stellar");
          }

          const balBefore = await fetchLiveAssetBalance(activeWallet.address, vaultToken.code, vaultToken.issuer);
          const swapStep = steps.find((s) => s.key === "swap")!;
          await runOne(
            swapStep,
            async () => {
              const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", {
                quote,
                from: activeWallet.address,
              });
              if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build swap transaction.");
              return b.xdr;
            },
            "swap",
            quote.provider ?? "soroswap",
          );

          // Determine exact deposit amount from live balance delta (falling back to min quoted output)
          const balAfter = await fetchLiveAssetBalance(activeWallet.address, vaultToken.code, vaultToken.issuer);
          const delta = balBefore != null && balAfter != null && balAfter > balBefore ? balAfter - balBefore : null;
          const minQuoted = fromBase(quote.otherAmountThreshold || quote.amountOut, vault.assetDecimals);
          const depositAmt = delta != null && delta > 0 ? delta : minQuoted;
          const depositBase = toBase(depositAmt, vault.assetDecimals);
          if (!depositBase) throw new Error(`Swap confirmed, but received ${vaultToken.code} amount was zero.`);

          const depStep = steps.find((s) => s.key === "deposit")!;
          depStep.label = `Deposit ${formatAmount(depositAmt, 4)} ${vaultToken.code} into ${vault.name}`;
          await runOne(
            depStep,
            async () => {
              const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/vaults/build", {
                ...baseVaultReq,
                action: "deposit",
                amounts: [depositBase],
              });
              if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build vault deposit.");
              return b.xdr;
            },
            "vault",
            vault.protocol,
          );

          refreshAfterTx(activeWallet.address, "vault");
          void pushNote(activeWallet.address, `Deposited ${amount} ${payToken.code} into ${vault.name}.`);
          setAmount("");
        } catch (e) {
          const cur = steps.find((s) => s.status !== "done" && s.status !== "queued") ?? steps.find((s) => s.status === "queued");
          if (e instanceof WatchOnlyError) {
            if (cur) cur.status = "unsigned";
            emit();
            return;
          }
          if (e instanceof TxPending) {
            if (cur) {
              cur.status = "submitted";
              cur.hash = e.hash;
            }
            emit();
            refreshAfterTx(activeWallet.address, "vault");
            return;
          }
          const msg = e instanceof TxError ? e.message : readableError(e);
          if (cur) {
            cur.status = "failed";
            cur.error = msg;
            if (e instanceof TxError && e.hash) cur.hash = e.hash;
          }
          emit(msg);
        }
        return;
      }

      // 3. Cross-token Zap Withdraw (Withdraw vaultToken from vault, then Swap -> receiveToken)
      if (needsWithdrawSwap) {
        const steps: TxStep[] = [];
        const emit = (err: string | null = null) => setTx((t) => ({ ...t, steps: steps.map((s) => ({ ...s })), error: err }));

        const needRxTrust =
          !!receiveToken.issuer &&
          (trust === false || (trust === null && (await hasTrustline(activeWallet.address, receiveToken.code, receiveToken.issuer)) === false));

        steps.push({
          key: "withdraw",
          label: `Withdraw ${atMaxWithdraw ? "all" : formatAmount(withdrawUnderlying, 4)} ${vault.assetCode} from ${vault.name}`,
          status: "queued",
        });
        if (needRxTrust) {
          steps.push({ key: "trust", label: `Add ${receiveToken.code} trustline`, status: "queued" });
        }
        steps.push({ key: "swap", label: `Swap ${vault.assetCode} → ${receiveToken.code}`, status: "queued" });
        setTx({ open: true, title: `Withdraw ${vault.name} → ${receiveToken.code}`, steps: steps.map((s) => ({ ...s })), error: null });

        const runOne = async (step: TxStep, buildXdr: () => Promise<string>, kind: string, protocol: string) => {
          step.status = "building";
          emit();
          const xdr = await buildXdr();
          step.xdr = xdr;
          const r = await signAndSend(
            xdr,
            activeWallet,
            (s) => {
              step.status = s;
              emit();
            },
            { kind, protocol },
          );
          step.hash = r.hash;
          step.status = "done";
          emit();
        };

        try {
          const balBefore = await fetchLiveAssetBalance(activeWallet.address, vaultToken.code, vaultToken.issuer);
          const withdrawBody =
            atMaxWithdraw
              ? vault.protocol === "sentora"
                ? { ...baseVaultReq, action: "withdraw", shares: "max" }
                : { ...baseVaultReq, action: "withdraw-shares", shares: mineShares ?? "0" }
              : { ...baseVaultReq, action: "withdraw", amounts: [toBase(withdrawUnderlying, vault.assetDecimals) ?? "0"] };

          const wStep = steps.find((s) => s.key === "withdraw")!;
          await runOne(
            wStep,
            async () => {
              const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/vaults/build", withdrawBody);
              if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build withdrawal.");
              return b.xdr;
            },
            "vault",
            vault.protocol,
          );

          if (needRxTrust && receiveToken.issuer) {
            const st = steps.find((s) => s.key === "trust")!;
            await runOne(st, () => buildTrustline(activeWallet.address, receiveToken.code, receiveToken.issuer!), "trustline", "stellar");
          }

          const balAfter = await fetchLiveAssetBalance(activeWallet.address, vaultToken.code, vaultToken.issuer);
          const receivedVaultAmt = balBefore != null && balAfter != null && balAfter > balBefore ? balAfter - balBefore : null;

          // If this is a queued vault (e.g. Upshift 2-day queue) and no tokens arrived immediately, explain cleanly
          if (vault.withdrawalDays && receivedVaultAmt != null && receivedVaultAmt <= 0) {
            throw new Error(
              `Withdrawal request submitted (${vault.withdrawalDays}-day queue). Swap to ${receiveToken.code} once ${vault.assetCode} settles in your wallet.`,
            );
          }

          const swapAmt = receivedVaultAmt != null && receivedVaultAmt > 0 ? receivedVaultAmt : withdrawUnderlying;
          const swapBase = toBase(swapAmt, vault.assetDecimals);
          if (!swapBase) throw new Error(`Could not determine withdrawn ${vault.assetCode} amount for swap.`);

          const swapStep = steps.find((s) => s.key === "swap")!;
          swapStep.label = `Swap ${formatAmount(swapAmt, 4)} ${vault.assetCode} → ${receiveToken.code}`;
          await runOne(
            swapStep,
            async () => {
              const qResp = await postJson<{ ok?: boolean; quote?: Quote; error?: string }>("/api/swap/quote", {
                assetIn: vaultToken.contract,
                assetOut: receiveToken.contract,
                amount: swapBase,
                slippageBps: String(Math.round(SLIPPAGE_PCT * 100)),
              });
              if (!qResp.ok || !qResp.quote) throw new Error(qResp.error ?? "Could not quote withdrawal swap.");
              const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", {
                quote: qResp.quote,
                from: activeWallet.address,
              });
              if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build withdrawal swap.");
              return b.xdr;
            },
            "swap",
            quote?.provider ?? "soroswap",
          );

          refreshAfterTx(activeWallet.address, "vault");
          void pushNote(activeWallet.address, `Withdrew from ${vault.name} to ${receiveToken.code}.`);
          setAmount("");
        } catch (e) {
          const cur = steps.find((s) => s.status !== "done" && s.status !== "queued") ?? steps.find((s) => s.status === "queued");
          if (e instanceof WatchOnlyError) {
            if (cur) cur.status = "unsigned";
            emit();
            return;
          }
          if (e instanceof TxPending) {
            if (cur) {
              cur.status = "submitted";
              cur.hash = e.hash;
            }
            emit();
            refreshAfterTx(activeWallet.address, "vault");
            return;
          }
          const msg = e instanceof TxError ? e.message : readableError(e);
          if (cur) {
            cur.status = "failed";
            cur.error = msg;
            if (e instanceof TxError && e.hash) cur.hash = e.hash;
          }
          emit(msg);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const detailRows: DetailRow[] = [
    { label: "APY", value: apyText(vault), color: GREEN },
    { label: "Withdrawals", value: withdrawalText(vault) },
  ];
  if (tab === "deposit" && quotedVaultUnderlying > 0 && vault.apyPct != null && vaultPrice != null) {
    detailRows.push({ label: "Est. yearly earnings", value: formatUsd((quotedVaultUnderlying * vaultPrice * vault.apyPct) / 100) });
  }
  if (needsSwap) {
    detailRows.push({
      label: "Route",
      value:
        tab === "deposit"
          ? `${payToken.code} → ${vault.assetCode} → ${shareSymbol}`
          : `${shareSymbol} → ${vault.assetCode} → ${receiveToken.code}`,
    });
    if (quote?.priceImpactPct != null) {
      detailRows.push({ label: "Price impact", value: `${Number(quote.priceImpactPct).toFixed(2)}%` });
    }
  }
  if (perfFeeBps != null) {
    detailRows.push({ label: "Performance fee", value: `${(perfFeeBps / 100).toFixed(1)}%` });
  }

  const ctaLabel = !isConnected
    ? "Connect Wallet"
    : tab === "deposit"
      ? needsDepositSwap
        ? `Swap & Deposit ${payToken.code}`
        : "Deposit"
      : needsWithdrawSwap
        ? `Withdraw to ${receiveToken.code}`
        : "Withdraw";

  const receiveBalance = receiveToken.contract === vaultToken.contract ? walletBal : receiveToken.balance;

  const detailsDropdown =
    n > 0 ? (
      <Box>
        <ButtonBase
          onClick={() => setDetailsOpen((d) => !d)}
          sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}
        >
          <Typography variant="subtitle3" color="common.black">
            Details
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
            <Typography variant="subtitle3" color="grey.200" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {apyText(vault)} APY
            </Typography>
            <KeyboardArrowDownRoundedIcon
              sx={{
                fontSize: "1.125rem",
                color: "grey.200",
                transition: "transform .2s",
                transform: detailsOpen ? "rotate(180deg)" : "none",
              }}
            />
          </Box>
        </ButtonBase>
        <Collapse in={detailsOpen}>
          <Box sx={{ pt: "0.625rem" }}>
            <DetailRows rows={detailRows} />
          </Box>
        </Collapse>
      </Box>
    ) : null;

  return (
    <>
      <ActionCard
        portalsStyle
        tabs={[
          { id: "deposit", label: "Deposit", blocked: vault.paused ? "Vault paused" : null },
          { id: "withdraw", label: "Withdraw" },
        ]}
        active={tab}
        onTab={(id) => onTab(id as VaultActionMode)}
        cta={ctaLabel}
        blocker={isConnected ? blocker : null}
        busy={busy}
        onSubmit={() => (isConnected ? void submit() : void openConnectModal())}
        footer={detailsDropdown}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {/* TOP INPUT PANEL: always "You pay" */}
          <InputPanel sx={over ? { borderColor: "error.main" } : undefined}>
            <SpaceRow>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
                You pay
              </Typography>
              {/* Swap-style icon + amount only (no "Balance:" text, no MAX or %) */}
              <Box
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.25rem",
                  height: "1.375rem",
                  color: over ? "error.main" : "grey.200",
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
                  <Shimmer on={isConnected && (tab === "deposit" ? balLoading : posLoading)} width="3rem" height="0.875rem">
                    {isConnected ? formatAmount(payBalance, payBalance > 0 && payBalance < 1 ? 4 : 2) : "0"}
                  </Shimmer>
                </Box>
              </Box>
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
                  inputProps={{ inputMode: "decimal", "aria-label": "Amount to pay" }}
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
                {/* USD value directly under number entry */}
                <Typography
                  noWrap
                  sx={{
                    fontSize: "0.8125rem",
                    fontWeight: 400,
                    color: over ? "error.main" : "grey.200",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {inputUsd != null ? formatUsd(inputUsd) : "$0.00"}
                </Typography>
              </Box>

              {tab === "deposit" ? (
                <TokenPill onClick={() => setPickerOpen(true)} aria-label={`Select token (${payToken.code})`}>
                  <TokenLogo code={payToken.code} issuer={payToken.issuer} contract={payToken.contract} size="1.75rem" />
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
                    {payToken.code}
                  </Typography>
                  <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
                </TokenPill>
              ) : (
                <TokenPill disabled>
                  <Box sx={{ position: "relative", width: "1.75rem", height: "1.75rem", flexShrink: 0 }}>
                    <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="1.75rem" />
                    {meta.logo && (
                      <Box
                        component="img"
                        src={meta.logo}
                        alt=""
                        sx={{
                          position: "absolute",
                          right: "-2px",
                          bottom: "-2px",
                          width: "12px",
                          height: "12px",
                          borderRadius: "3px",
                          objectFit: "contain",
                          backgroundColor: "#0F0F0F",
                        }}
                      />
                    )}
                  </Box>
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", pr: "0.2rem", maxWidth: "8.5rem" }} noWrap>
                    {vaultDisplayLabel}
                  </Typography>
                </TokenPill>
              )}
            </SpaceRow>
          </InputPanel>

          {/* BOTTOM PANEL: You receive */}
          <InputPanel>
            <SpaceRow>
              <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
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
                  <Shimmer on={isConnected && (tab === "deposit" ? posLoading : balLoading)} width="3rem" height="0.875rem">
                    {isConnected
                      ? tab === "deposit"
                        ? formatAmount(userShares, userShares > 0 && userShares < 1 ? 4 : 2)
                        : formatAmount(receiveBalance, receiveBalance > 0 && receiveBalance < 1 ? 4 : 2)
                      : "0"}
                  </Shimmer>
                </Box>
              </Box>
            </SpaceRow>

            <SpaceRow sx={{ alignItems: "center" }}>
              <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", minHeight: "2rem" }}>
                  {needsSwap && quoting && n > 0 ? (
                    <CircularProgress size={18} sx={{ color: "grey.200" }} />
                  ) : (
                    <Typography
                      noWrap
                      sx={{
                        fontSize: "1.75rem",
                        fontWeight: 500,
                        lineHeight: 1.15,
                        color: receiveDisplayAmt > 0 ? "common.black" : "grey.200",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {receiveDisplayAmt > 0
                        ? formatAmount(receiveDisplayAmt, receiveDisplayAmt < 1 ? 5 : 4)
                        : "0"}
                    </Typography>
                  )}
                </Box>
                <Typography
                  noWrap
                  sx={{ fontSize: "0.8125rem", fontWeight: 400, color: "grey.200", fontVariantNumeric: "tabular-nums" }}
                >
                  {n > 0 && receiveUsd > 0 ? formatUsd(receiveUsd) : "$0.00"}
                </Typography>
              </Box>

              {tab === "deposit" ? (
                <TokenPill disabled>
                  <Box sx={{ position: "relative", width: "1.75rem", height: "1.75rem", flexShrink: 0 }}>
                    <TokenLogo code={vault.assetCode} issuer={issuer} contract={vault.asset} size="1.75rem" />
                    {meta.logo && (
                      <Box
                        component="img"
                        src={meta.logo}
                        alt=""
                        sx={{
                          position: "absolute",
                          right: "-2px",
                          bottom: "-2px",
                          width: "12px",
                          height: "12px",
                          borderRadius: "3px",
                          objectFit: "contain",
                          backgroundColor: "#0F0F0F",
                        }}
                      />
                    )}
                  </Box>
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", pr: "0.2rem", maxWidth: "8.5rem" }} noWrap>
                    {vaultDisplayLabel}
                  </Typography>
                </TokenPill>
              ) : (
                <TokenPill onClick={() => setPickerOpen(true)} aria-label={`Select receive token (${receiveToken.code})`}>
                  <TokenLogo code={receiveToken.code} issuer={receiveToken.issuer} contract={receiveToken.contract} size="1.75rem" />
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black" }}>
                    {receiveToken.code}
                  </Typography>
                  <KeyboardArrowDownRoundedIcon sx={{ fontSize: "1.125rem", color: "grey.200" }} />
                </TokenPill>
              )}
            </SpaceRow>
          </InputPanel>
        </Box>
      </ActionCard>

      <TokenSelectDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        tokens={pickerTokens}
        selected={tab === "deposit" ? payToken.contract : receiveToken.contract}
        onSelect={(t) => {
          if (tab === "deposit") setPayContract(t.contract);
          else setReceiveContract(t.contract);
        }}
      />

      <TxDialog
        open={tx.open}
        title={tx.title || `${meta.name} · ${vault.name}`}
        steps={tx.steps}
        error={tx.error}
        onClose={() => setTx((t) => ({ ...t, open: false }))}
      />
    </>
  );
}
