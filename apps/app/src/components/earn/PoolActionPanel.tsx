"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import InputBase from "@mui/material/InputBase";
import Slider from "@mui/material/Slider";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import Shimmer from "@/components/common/Shimmer";
import TokenLogo from "@/components/common/TokenLogo";
import TxDialog from "@/components/tx/TxDialog";
import { floorAmount, formatAmount, formatUsd } from "@/lib/format";
import { postJson, runBuilt, toBase, type TxStep } from "@/lib/tx";
import type { SupplyRow } from "@/portfolio/usePortfolio";
import { useWallet } from "@/wallet/WalletContext";
import ActionCard, { DetailRows, sanitizeAmount, type DetailRow } from "./ActionCard";
import { pct } from "./lendData";
import PoolRange, { type ClInfo, type RangeValue } from "./PoolRange";
import { feeText, poolTypeLabel, type Pool, type PoolLeg } from "./poolData";

const GREEN = "#37AE7F";
const ORANGE = "#D48655";

export type PoolActionMode = "supply" | "withdraw";

export type ClPosition = {
  tokenId?: number;
  tickLower: number;
  tickUpper: number;
  priceLower: number;
  priceUpper: number;
  inRange: boolean;
  liquidity: string;
  amounts: string[];
  fees: string[];
};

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

const TokenPill = styled(Box)(({ theme }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.45rem",
  flexShrink: 0,
  height: "2.4375rem",
  padding: "0.21875rem 0.75rem 0.21875rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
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

const fmtPx = (v: number) => (v >= 1000 ? formatAmount(v, 2) : v >= 1 ? v.toFixed(4) : v.toPrecision(4));

function TokenAmountRow({
  leg,
  amount,
  onAmount,
  balance,
  balLoading,
  usdPrice,
  isConnected,
  over,
  disabled,
  quoting,
  note,
  onMax,
}: {
  leg: PoolLeg;
  amount: string;
  onAmount: (v: string) => void;
  balance: number | null;
  balLoading: boolean;
  usdPrice: number | null;
  isConnected: boolean;
  over: boolean;
  disabled?: boolean;
  quoting?: boolean;
  note?: string;
  onMax?: () => void;
}) {
  const n = Number(amount || 0);
  const usdVal = usdPrice != null && n > 0 ? n * usdPrice : 0;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem", opacity: disabled ? 0.45 : 1 }}>
      <SpaceRow>
        <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "grey.200" }}>
          {note ?? leg.code}
        </Typography>
        <ButtonBase
          disabled={!isConnected || !onMax || !balance || balLoading || disabled}
          onClick={onMax}
          sx={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.25rem",
            height: "1.375rem",
            px: "0.25rem",
            borderRadius: "999px",
            color: over ? "error.main" : "grey.200",
            "&:hover:not(.Mui-disabled)": { color: "common.black" },
            "&.Mui-disabled": { color: over ? "error.main" : "grey.200" },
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
            <Shimmer on={isConnected && balLoading} width="3rem" height="0.875rem">
              {isConnected
                ? balance == null
                  ? "N/A"
                  : formatAmount(balance, balance > 0 && balance < 1 ? 4 : 2)
                : "0"}
            </Shimmer>
          </Box>
        </ButtonBase>
      </SpaceRow>

      <SpaceRow sx={{ alignItems: "center" }}>
        <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.2rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <InputBase
              placeholder="0"
              value={disabled ? "0" : amount}
              disabled={disabled}
              onChange={(e) => {
                const v = sanitizeAmount(e.target.value);
                if (v != null) onAmount(v);
              }}
              inputProps={{ inputMode: "decimal", "aria-label": `Amount of ${leg.code}` }}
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
            {quoting && <CircularProgress size={14} sx={{ color: "grey.200", flexShrink: 0 }} />}
          </Box>
          <Typography
            noWrap
            sx={{
              fontSize: "0.8125rem",
              fontWeight: 400,
              color: over ? "error.main" : "grey.200",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {usdPrice != null ? formatUsd(usdVal) : "$0.00"}
          </Typography>
        </Box>

        <TokenPill>
          <TokenLogo code={leg.code} issuer={leg.issuer} contract={leg.contract} size="2rem" />
          <Typography sx={{ fontSize: "0.96875rem", fontWeight: 600, color: "common.black" }}>
            {leg.code}
          </Typography>
        </TokenPill>
      </SpaceRow>
    </Box>
  );
}

export default function PoolActionPanel({
  pool,
  cl,
  clInfo,
  clPositions,
  clPosLoaded,
  myLp,
  lpLoading,
  lpBusy,
  spot,
  reservePx,
  bal,
  balLoading,
  usd,
  tab,
  onTab,
}: {
  pool: Pool;
  cl: boolean;
  clInfo: ClInfo | null;
  clPositions: ClPosition[];
  clPosLoaded: boolean;
  myLp: SupplyRow | undefined;
  lpLoading: boolean;
  lpBusy: boolean;
  spot: number | null;
  reservePx: number | null;
  bal: (l: PoolLeg | undefined) => number | null;
  balLoading: boolean;
  usd: (i: number) => number | null;
  tab: PoolActionMode;
  onTab: (mode: PoolActionMode) => void;
}) {
  const { activeWallet, isConnected, openConnectModal } = useWallet();
  const me = activeWallet?.address ?? null;
  const legs = pool.legs;
  const legCount = Math.max(2, legs.length);
  const freeRatio = pool.protocol === "curve";

  const [amounts, setAmounts] = useState<string[]>(() => Array.from({ length: legCount }, () => ""));
  const [quoteSide, setQuoteSide] = useState<number | null>(null);
  const [quotingSide, setQuotingSide] = useState<number | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [simplePrimary, setSimplePrimary] = useState<0 | 1>(0);
  const [range, setRange] = useState<RangeValue>({ full: false, lower: null, upper: null });
  const [rangeSeeded, setRangeSeeded] = useState(false);
  const [pctOut, setPctOut] = useState(100);
  const [selectedPosIdx, setSelectedPosIdx] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tx, setTx] = useState<{ open: boolean; title: string; steps: TxStep[]; error: string | null }>({
    open: false,
    title: "",
    steps: [],
    error: null,
  });

  // Reset form when switching pool or tab
  useEffect(() => {
    setAmounts(Array.from({ length: legCount }, () => ""));
    setQuoteSide(null);
    setQuotingSide(null);
    setDetailsOpen(false);
  }, [pool.address, tab, legCount]);

  useEffect(() => {
    setRangeSeeded(false);
    setRange({ full: false, lower: null, upper: null });
    setSelectedPosIdx(0);
  }, [pool.address]);

  // Seed default Balanced (-10% / +11%) range once live CLMM pool info arrives
  useEffect(() => {
    if (!cl || rangeSeeded || !clInfo?.ok || !(clInfo.price > 0)) return;
    const step = Math.max(1, clInfo.tickSpacing || 1);
    const snap = (p: number, dir: "floor" | "ceil") => {
      const rel = Math.log(p / clInfo.price) / Math.log(1.0001);
      const steps = dir === "floor" ? Math.floor(rel / step) : Math.ceil(rel / step);
      return clInfo.price * Math.pow(1.0001, steps * step);
    };
    const lo = snap(clInfo.price * 0.9, "floor");
    const hi = snap(clInfo.price * 1.11, "ceil");
    setRange({ full: false, lower: lo, upper: Math.max(hi, lo * Math.pow(1.0001, step)) });
    setRangeSeeded(true);
  }, [cl, rangeSeeded, clInfo]);

  // Keep selected CLMM position index within bounds
  useEffect(() => {
    if (selectedPosIdx >= clPositions.length) setSelectedPosIdx(0);
  }, [clPositions.length, selectedPosIdx]);

  // Determine whether a CLMM custom range is single-sided (only needs leg 0 or leg 1)
  const rangeAboveSpot = cl && !range.full && clInfo?.ok && range.lower != null && clInfo.price < range.lower;
  const rangeBelowSpot = cl && !range.full && clInfo?.ok && range.upper != null && clInfo.price >= range.upper;
  const legDisabled = (i: number) => (i === 1 && !!rangeAboveSpot) || (i === 0 && !!rangeBelowSpot);

  // If simple mode primary leg becomes disabled by an out-of-range band, switch to the active leg
  useEffect(() => {
    if (rangeAboveSpot && simplePrimary !== 0) setSimplePrimary(0);
    else if (rangeBelowSpot && simplePrimary !== 1) setSimplePrimary(1);
  }, [rangeAboveSpot, rangeBelowSpot, simplePrimary]);

  // Paired amount quote for CLMM pools (live /api/dex/cl/build action="cl_quote")
  useEffect(() => {
    if (!cl || quoteSide == null || legs.length < 2) return;
    const v = amounts[quoteSide];
    if (!v || !(Number(v) > 0)) return;
    if (!range.full && !(range.lower && range.upper && range.upper > range.lower)) return;
    const other = 1 - quoteSide;
    if (legDisabled(other)) {
      setAmounts((cur) => {
        const next = [...cur];
        next[other] = "0";
        return next;
      });
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setQuotingSide(other);
      try {
        const want = [0, 1].map((i) => (i === quoteSide ? (toBase(v, legs[i].decimals) ?? "0") : "0"));
        const r = await postJson<{ ok?: boolean; used?: string[] }>("/api/dex/cl/build", {
          protocol: pool.protocol,
          pool: pool.address,
          action: "cl_quote",
          full: range.full,
          priceLower: range.lower,
          priceUpper: range.upper,
          amounts: want,
        }).catch(() => null);
        if (!cancelled && r?.ok && r.used) {
          const n = Number(r.used[other]) / 10 ** legs[other].decimals;
          setAmounts((cur) => {
            const next = [...cur];
            next[other] = n > 0 ? String(Number(n.toFixed(Math.min(7, legs[other].decimals)))) : "0";
            return next;
          });
        }
      } finally {
        if (!cancelled) setQuotingSide(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amounts[quoteSide ?? 0], quoteSide, range.full, range.lower, range.upper, pool.address, cl]);

  const spendableMax = (l: PoolLeg | undefined) => {
    const b = bal(l);
    if (b == null || b <= 0) return null;
    if (l && l.code.toUpperCase() === "XLM" && !l.issuer) {
      return Math.max(0, Number((b - 2).toFixed(7)));
    }
    return b;
  };

  const setLegAmount = (i: number, v: string) => {
    setQuoteSide(i);
    setAmounts((cur) => {
      const next = Array.from({ length: legCount }, (_, k) => cur[k] ?? "");
      next[i] = v;
      if (!cl && !freeRatio && legCount === 2 && reservePx && v && Number(v) > 0) {
        next[1 - i] = String(Number((i === 0 ? Number(v) * reservePx : Number(v) / reservePx).toFixed(7)));
      } else if (!cl && !freeRatio && legCount === 2 && !v) {
        next[1 - i] = "";
      }
      return next;
    });
  };

  const runTx = async (title: string, path: string, body: unknown, clearAmounts = false) => {
    if (!activeWallet) return;
    setBusy(true);
    setTx({ open: true, title, steps: [{ key: "s0", label: title, status: "building" }], error: null });
    try {
      const r = await runBuilt(path, body, activeWallet, (steps) => setTx((t) => ({ ...t, steps })));
      if (clearAmounts && !r.unsigned) setAmounts(Array.from({ length: legCount }, () => ""));
    } catch (e) {
      setTx((t) => ({ ...t, error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  // Validation for Deposit
  const overLeg = (i: number) => {
    if (!isConnected || legDisabled(i)) return false;
    const b0 = spendableMax(legs[i]);
    return b0 != null && Number(amounts[i] || 0) > b0 + 1e-9;
  };
  const overIdx = legs.findIndex((_, i) => overLeg(i));
  const anyAmount = legs.some((_, i) => !legDisabled(i) && Number(amounts[i] || 0) > 0);
  const clRangeInvalid = cl && !range.full && !(range.lower && range.upper && range.upper > range.lower);

  const depositBlocker = (() => {
    if (!isConnected) return null;
    if (cl && !clInfo) return "Loading range data…";
    if (cl && !clInfo?.ok) return "Range data unavailable";
    if (clRangeInvalid) return "Set a valid range";
    if (!anyAmount) return "Enter an amount";
    if (overIdx >= 0) return `Insufficient ${legs[overIdx]?.code ?? "token"} balance`;
    return null;
  })();

  const activeClPos = clPositions[selectedPosIdx] ?? null;

  const withdrawBlocker = (() => {
    if (!isConnected) return null;
    if (cl) {
      if (!clPosLoaded) return "Loading positions…";
      if (!activeClPos) return "No position in this pool";
      if (Number(activeClPos.liquidity) <= 0) return "No liquidity to remove";
      return null;
    }
    if (lpLoading || lpBusy) return "Loading your position…";
    if (!myLp?.shares) return "No liquidity in this pool";
    return null;
  })();

  const submit = () => {
    if (!isConnected) {
      void openConnectModal();
      return;
    }
    if (tab === "supply") {
      const baseAmts = legs.map((l, i) => (legDisabled(i) ? "0" : (toBase(amounts[i] || "0", l?.decimals ?? 7) ?? "0")));
      if (cl) {
        void runTx(
          `Add liquidity · ${pool.pair}`,
          "/api/dex/cl/build",
          {
            protocol: pool.protocol,
            pool: pool.address,
            from: activeWallet!.address,
            action: "cl_deposit",
            full: range.full,
            priceLower: range.lower,
            priceUpper: range.upper,
            amounts: baseAmts,
            slippageBps: 100,
          },
          true,
        );
      } else {
        void runTx(
          `Add liquidity · ${pool.pair}`,
          "/api/dex/liquidity/build",
          {
            protocol: pool.protocol,
            pool: pool.address,
            from: activeWallet!.address,
            action: "deposit",
            amounts: baseAmts,
            slippageBps: 100,
          },
          true,
        );
      }
      return;
    }

    // Withdraw
    if (cl && activeClPos) {
      void runTx(
        `Remove liquidity · ${pool.pair}`,
        "/api/dex/cl/build",
        pool.protocol === "sushi"
          ? { protocol: pool.protocol, pool: pool.address, from: me, action: "cl_withdraw", tokenId: activeClPos.tokenId }
          : { protocol: pool.protocol, pool: pool.address, from: me, action: "cl_withdraw", tickLower: activeClPos.tickLower, tickUpper: activeClPos.tickUpper },
      );
    } else if (!cl && myLp?.shares) {
      void runTx(
        `Remove liquidity · ${pool.pair}`,
        "/api/dex/liquidity/build",
        {
          protocol: pool.protocol,
          pool: pool.address,
          from: me,
          action: "withdraw",
          shares: ((BigInt(myLp.shares) * BigInt(pctOut)) / BigInt(100)).toString(),
          slippageBps: 100,
        },
      );
    }
  };

  // Collapsible Details rows (same pattern as VaultActionPanel)
  const detailRows: DetailRow[] = [
    { label: "Total APY", value: pct(pool.apyPct), color: GREEN },
    { label: "Fee tier", value: feeText(pool.feeBps) },
    { label: "Pool type", value: poolTypeLabel(pool.poolType) },
  ];
  if (spot != null && legs[0] && legs[1]) {
    detailRows.push({ label: "Pool price", value: `1 ${legs[0].code} = ${fmtPx(spot)} ${legs[1].code}` });
  }
  if (cl && clInfo?.ok) {
    const inRange =
      range.full ||
      (range.lower != null && range.upper != null && clInfo.price >= range.lower && clInfo.price < range.upper);
    detailRows.push({
      label: "Range status",
      value: range.full ? "Full range" : inRange ? "In range" : "Out of range",
      color: inRange ? GREEN : ORANGE,
    });
    detailRows.push({ label: "Tick spacing", value: String(clInfo.tickSpacing) });
  }
  detailRows.push({ label: "Max slippage", value: "1.0%" });

  const detailsFooter = (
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
            {pct(pool.apyPct)} APY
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
  );

  const ctaLabel = !isConnected
    ? "Connect Wallet"
    : tab === "supply"
      ? "Add Liquidity"
      : "Remove Liquidity";

  const activeBlocker = tab === "supply" ? depositBlocker : withdrawBlocker;

  const secondaryLegIdx: 0 | 1 = simplePrimary === 0 ? 1 : 0;

  return (
    <>
      <ActionCard
        portalsStyle
        tabs={[
          { id: "supply", label: "Deposit" },
          { id: "withdraw", label: "Withdraw" },
        ]}
        active={tab}
        onTab={(id) => onTab(id as PoolActionMode)}
        cta={ctaLabel}
        blocker={isConnected ? activeBlocker : null}
        busy={busy}
        onSubmit={submit}
        footer={detailsFooter}
      >
        {tab === "supply" && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {/* CLMM-only Advanced toggle header */}
            {cl && (
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
                  Concentrated Range
                </Typography>
                <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                  {!advanced && legs.length >= 2 && !rangeAboveSpot && !rangeBelowSpot && (
                    <ButtonBase
                      onClick={() => setSimplePrimary((p) => (p === 0 ? 1 : 0))}
                      aria-label="Switch primary token"
                      sx={{
                        width: "1.75rem",
                        height: "1.75rem",
                        borderRadius: "999px",
                        color: "grey.200",
                        "&:hover": { color: "common.black", backgroundColor: "overlay.white08" },
                      }}
                    >
                      <SwapVertRoundedIcon sx={{ fontSize: "1.05rem" }} />
                    </ButtonBase>
                  )}
                  <Typography
                    component="label"
                    htmlFor="pool-cl-advanced"
                    sx={{ fontSize: "0.8125rem", fontWeight: 500, color: "grey.200", cursor: "pointer", userSelect: "none" }}
                  >
                    Advanced
                  </Typography>
                  <Switch
                    id="pool-cl-advanced"
                    size="small"
                    checked={advanced}
                    onChange={(_, v) => setAdvanced(v)}
                    sx={{
                      "& .MuiSwitch-switchBase.Mui-checked": { color: "#FFFFFF" },
                      "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": { backgroundColor: GREEN, opacity: 1 },
                    }}
                  />
                </Box>
              </Box>
            )}

            {/* Token inputs */}
            {cl && !advanced && legs.length >= 2 ? (
              /* CLMM Simple mode: single primary input card + live paired amount line */
              <InputPanel sx={overLeg(simplePrimary) || overLeg(secondaryLegIdx) ? { borderColor: "error.main" } : undefined}>
                <TokenAmountRow
                  leg={legs[simplePrimary]}
                  amount={amounts[simplePrimary]}
                  onAmount={(v) => setLegAmount(simplePrimary, v)}
                  balance={bal(legs[simplePrimary])}
                  balLoading={balLoading}
                  usdPrice={usd(simplePrimary)}
                  isConnected={isConnected}
                  over={overLeg(simplePrimary)}
                  disabled={legDisabled(simplePrimary)}
                  quoting={quotingSide === simplePrimary}
                  note={`Deposit ${legs[simplePrimary].code}`}
                  onMax={
                    spendableMax(legs[simplePrimary]) != null
                      ? () => setLegAmount(simplePrimary, floorAmount(spendableMax(legs[simplePrimary])!, 7))
                      : undefined
                  }
                />
                {!legDisabled(secondaryLegIdx) && (
                  <Box
                    sx={{
                      pt: "0.55rem",
                      mt: "0.15rem",
                      borderTop: "1px solid rgba(255,255,255,0.07)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                    }}
                  >
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", minWidth: 0 }}>
                      <TokenLogo
                        code={legs[secondaryLegIdx].code}
                        issuer={legs[secondaryLegIdx].issuer}
                        contract={legs[secondaryLegIdx].contract}
                        size="1.125rem"
                      />
                      <Typography sx={{ fontSize: "0.75rem", color: overLeg(secondaryLegIdx) ? "error.main" : "grey.200" }} noWrap>
                        Paired {legs[secondaryLegIdx].code}
                      </Typography>
                    </Box>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                      {quotingSide === secondaryLegIdx && <CircularProgress size={11} sx={{ color: "grey.200" }} />}
                      <Typography
                        sx={{
                          fontSize: "0.8125rem",
                          fontWeight: 600,
                          color: overLeg(secondaryLegIdx) ? "error.main" : "common.black",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {Number(amounts[secondaryLegIdx] || 0) > 0
                          ? `${formatAmount(Number(amounts[secondaryLegIdx]), 4)} ${legs[secondaryLegIdx].code}`
                          : `0 ${legs[secondaryLegIdx].code}`}
                      </Typography>
                    </Box>
                  </Box>
                )}
              </InputPanel>
            ) : cl && legs.length >= 2 ? (
              /* CLMM Advanced mode: unified dual-token input card with divider */
              <InputPanel sx={overIdx >= 0 ? { borderColor: "error.main" } : undefined}>
                <TokenAmountRow
                  leg={legs[0]}
                  amount={amounts[0] ?? ""}
                  onAmount={(v) => setLegAmount(0, v)}
                  balance={bal(legs[0])}
                  balLoading={balLoading}
                  usdPrice={usd(0)}
                  isConnected={isConnected}
                  over={overLeg(0)}
                  disabled={legDisabled(0)}
                  quoting={quotingSide === 0}
                  note={legDisabled(0) ? `${legs[0].code} (not needed in this range)` : legs[0].code}
                  onMax={
                    spendableMax(legs[0]) != null
                      ? () => setLegAmount(0, floorAmount(spendableMax(legs[0])!, 7))
                      : undefined
                  }
                />
                <Box sx={{ height: "1px", backgroundColor: "rgba(255,255,255,0.07)", my: "0.25rem" }} />
                <TokenAmountRow
                  leg={legs[1]}
                  amount={amounts[1] ?? ""}
                  onAmount={(v) => setLegAmount(1, v)}
                  balance={bal(legs[1])}
                  balLoading={balLoading}
                  usdPrice={usd(1)}
                  isConnected={isConnected}
                  over={overLeg(1)}
                  disabled={legDisabled(1)}
                  quoting={quotingSide === 1}
                  note={legDisabled(1) ? `${legs[1].code} (not needed in this range)` : legs[1].code}
                  onMax={
                    spendableMax(legs[1]) != null
                      ? () => setLegAmount(1, floorAmount(spendableMax(legs[1])!, 7))
                      : undefined
                  }
                />
              </InputPanel>
            ) : (
              /* Non-CLMM (Soroswap, Phoenix, Aquarius, Comet, Curve): Vault-style InputPanels for every pool coin */
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {legs.map((l, i) => (
                  <InputPanel key={l.contract} sx={overLeg(i) ? { borderColor: "error.main" } : undefined}>
                    <TokenAmountRow
                      leg={l}
                      amount={amounts[i] ?? ""}
                      onAmount={(v) => setLegAmount(i, v)}
                      balance={bal(l)}
                      balLoading={balLoading}
                      usdPrice={usd(i)}
                      isConnected={isConnected}
                      over={overLeg(i)}
                      note={freeRatio ? `${l.code} (optional)` : `Token ${String.fromCharCode(65 + i)}`}
                      onMax={
                        spendableMax(l) != null
                          ? () => setLegAmount(i, floorAmount(spendableMax(l)!, 7))
                          : undefined
                      }
                    />
                  </InputPanel>
                ))}
              </Box>
            )}

            {/* CLMM-ONLY Price Range section */}
            {cl && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem", pt: "0.15rem" }}>
                <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "common.black" }}>
                  Price range
                </Typography>
                {clInfo?.ok ? (
                  <PoolRange info={clInfo} value={range} onChange={setRange} advanced={advanced} />
                ) : clInfo ? (
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>
                    This pool&apos;s range data is unavailable right now.
                  </Typography>
                ) : (
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    <Shimmer on width="100%" height="2.75rem" />
                    <Shimmer on width="100%" height="5.5rem" />
                    <Shimmer on width="100%" height="2.25rem" />
                  </Box>
                )}
              </Box>
            )}
          </Box>
        )}

        {tab === "withdraw" && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {!isConnected ? (
              <InputPanel>
                <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
                  Connect your wallet to inspect and withdraw liquidity from this pool.
                </Typography>
              </InputPanel>
            ) : cl ? (
              !clPosLoaded ? (
                <InputPanel>
                  <Shimmer on width="7rem" height="0.875rem" />
                  <Shimmer on width="100%" height="3.25rem" />
                </InputPanel>
              ) : clPositions.length === 0 ? (
                <InputPanel>
                  <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
                    You have no active range positions in this pool.
                  </Typography>
                </InputPanel>
              ) : (
                <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {clPositions.map((p, i) => {
                    const selected = i === selectedPosIdx;
                    const hasFees = p.fees.some((f) => Number(f) > 0);
                    return (
                      <InputPanel
                        key={p.tokenId ?? `${p.tickLower}:${p.tickUpper}`}
                        onClick={() => setSelectedPosIdx(i)}
                        sx={{
                          cursor: clPositions.length > 1 ? "pointer" : "default",
                          borderColor: selected ? "rgba(255,255,255,0.24)" : undefined,
                        }}
                      >
                        <SpaceRow>
                          <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "common.black" }}>
                            {p.tokenId != null ? `Position #${p.tokenId}` : `Range ${i + 1}`}
                          </Typography>
                          <Box
                            sx={{
                              px: "0.5rem",
                              py: "0.15rem",
                              borderRadius: "999px",
                              fontSize: "0.6875rem",
                              fontWeight: 600,
                              color: p.inRange ? GREEN : ORANGE,
                              backgroundColor: p.inRange ? "rgba(55,174,127,0.14)" : "rgba(212,134,85,0.14)",
                            }}
                          >
                            {p.inRange ? "In range" : "Out of range"}
                          </Box>
                        </SpaceRow>
                        <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                          {fmtPx(p.priceLower)} → {p.priceUpper > 1e30 ? "∞" : fmtPx(p.priceUpper)} {legs[1]?.code}/{legs[0]?.code}
                        </Typography>
                        <Typography sx={{ fontSize: "0.8125rem", color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                          <Shimmer on={lpBusy} width="8rem">
                            {p.amounts
                              .map((x, k) => `${formatAmount(Number(x) / 10 ** (legs[k]?.decimals ?? 7), 4)} ${legs[k]?.code}`)
                              .join(" + ")}
                          </Shimmer>
                        </Typography>
                        {hasFees && (
                          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", pt: "0.35rem", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                            <Typography sx={{ fontSize: "0.75rem", color: GREEN, fontVariantNumeric: "tabular-nums" }}>
                              Fees: {p.fees.map((x, k) => `${formatAmount(Number(x) / 10 ** (legs[k]?.decimals ?? 7), 5)} ${legs[k]?.code}`).join(" + ")}
                            </Typography>
                            <ButtonBase
                              onClick={(e) => {
                                e.stopPropagation();
                                void runTx(
                                  `Collect fees · ${pool.pair}`,
                                  "/api/dex/cl/build",
                                  pool.protocol === "sushi"
                                    ? { protocol: pool.protocol, pool: pool.address, from: me, action: "cl_collect", tokenId: p.tokenId }
                                    : { protocol: pool.protocol, pool: pool.address, from: me, action: "cl_claim" },
                                );
                              }}
                              sx={{
                                px: "0.55rem",
                                py: "0.2rem",
                                borderRadius: "999px",
                                fontSize: "0.7rem",
                                fontWeight: 600,
                                color: GREEN,
                                backgroundColor: "rgba(55,174,127,0.12)",
                                "&:hover": { backgroundColor: "rgba(55,174,127,0.22)" },
                              }}
                            >
                              Collect
                            </ButtonBase>
                          </Box>
                        )}
                      </InputPanel>
                    );
                  })}
                </Box>
              )
            ) : !myLp?.shares ? (
              lpLoading || lpBusy ? (
                <InputPanel>
                  <Shimmer on width="7rem" height="0.875rem" />
                  <Shimmer on width="100%" height="3.25rem" />
                </InputPanel>
              ) : (
                <InputPanel>
                  <Typography sx={{ fontSize: "0.875rem", color: "grey.200" }}>
                    You have no liquidity in this pool.
                  </Typography>
                </InputPanel>
              )
            ) : (
              /* Non-CLMM Withdraw */
              <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <InputPanel>
                  <SpaceRow>
                    <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>Withdraw amount</Typography>
                    <Typography sx={{ fontSize: "0.8125rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                      <Shimmer on={lpBusy} width="4rem">{formatUsd(myLp.usd)}</Shimmer>
                    </Typography>
                  </SpaceRow>
                  <Typography sx={{ fontSize: "1.75rem", fontWeight: 600, color: "common.black", lineHeight: 1.1, fontVariantNumeric: "tabular-nums" }}>
                    {pctOut}%
                  </Typography>
                  <Slider
                    value={pctOut}
                    min={1}
                    max={100}
                    onChange={(_, v) => setPctOut(v as number)}
                    sx={{ color: GREEN, py: "0.4rem" }}
                  />
                  <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "0.35rem" }}>
                    {[25, 50, 75, 100].map((v) => (
                      <ButtonBase
                        key={v}
                        onClick={() => setPctOut(v)}
                        sx={{
                          height: "1.875rem",
                          borderRadius: "999px",
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          color: pctOut === v ? "#0A0A0A" : "common.black",
                          backgroundColor: pctOut === v ? "#FFFFFF" : "overlay.white08",
                          transition: "background-color 140ms ease",
                        }}
                      >
                        {v}%
                      </ButtonBase>
                    ))}
                  </Box>
                </InputPanel>

                <InputPanel>
                  <Typography sx={{ fontSize: "0.8125rem", color: "grey.200" }}>You receive (est.)</Typography>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                    {(myLp.legs ?? []).map((l) => (
                      <SpaceRow key={l.code}>
                        <Box sx={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                          <TokenLogo code={l.code} issuer={l.issuer} size="1.375rem" />
                          <Typography sx={{ fontSize: "0.875rem", fontWeight: 500, color: "common.black" }}>{l.code}</Typography>
                        </Box>
                        <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "common.black", fontVariantNumeric: "tabular-nums" }}>
                          <Shimmer on={lpBusy} width="4.5rem">
                            {formatAmount((l.amount * pctOut) / 100, 4)}
                          </Shimmer>
                        </Typography>
                      </SpaceRow>
                    ))}
                  </Box>
                </InputPanel>

                {pool.protocol === "aqua" && (
                  <Button
                    variant="outlined"
                    color="cancel"
                    fullWidth
                    disabled={busy}
                    onClick={() =>
                      void runTx(`Claim AQUA rewards · ${pool.pair}`, "/api/dex/liquidity/build", {
                        protocol: pool.protocol,
                        pool: pool.address,
                        from: me,
                        action: "claim",
                      })
                    }
                    sx={{ height: "2.625rem", borderRadius: "999px", fontSize: "0.8125rem", fontWeight: 600 }}
                  >
                    Claim AQUA Rewards
                  </Button>
                )}
              </Box>
            )}
          </Box>
        )}
      </ActionCard>

      <TxDialog
        open={tx.open}
        title={tx.title}
        steps={tx.steps}
        error={tx.error}
        onClose={() => setTx((t) => ({ ...t, open: false }))}
      />
    </>
  );
}
