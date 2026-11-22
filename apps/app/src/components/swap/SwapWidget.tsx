"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { styled } from "@mui/material/styles";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import SwapVertRoundedIcon from "@mui/icons-material/SwapVertRounded";
import Tabs from "@/components/common/Tabs";
import TokenLogo from "@/components/common/TokenLogo";
import Shimmer from "@/components/common/Shimmer";
import TxDialog from "@/components/tx/TxDialog";
import { useTxRunner } from "@/components/tx/useTxRunner";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, cleanAmount, hasTrustline } from "@/lib/payment";
import { postJson, toBase } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { useBalances } from "@/wallet/useBalances";
import { useWallet } from "@/wallet/WalletContext";
import { SWAP_TABS, SwapAccordion, SwapDetails, SwapSummary } from "./SwapLockedWidget";
import TokenSelectDialog, { type SwapToken } from "./TokenSelectDialog";
import { useSwapTokens } from "./useSwapTokens";
import { ReceiveFlow, SendFlow } from "./TransferFlows";
import InsightsTab from "./InsightsTab";
import { fromBase, useSwapQuote, useTrustline } from "./useSwapQuote";

// ---------- DEX venues (swaps always route across all of them: Auto) ----------

export const DEXES = [
  { id: "soroswap", name: "Soroswap", logo: "/protocols/soroswap.png" },
  { id: "aqua", name: "Aquarius", logo: "/protocols/aqua.png" },
  { id: "phoenix", name: "Phoenix", logo: "/protocols/phoenix.png" },
  { id: "sdex", name: "Stellar DEX", logo: "/tokens/xlm.png" },
  { id: "sushi", name: "Sushi", logo: "/protocols/sushi.png" },
] as const;
const dexName = (id: string) => DEXES.find((d) => d.id === id)?.name ?? id;

// ---------- styles ----------

const Root = styled(Box)(({ theme }) => ({
  width: "100%",
  minHeight: "38.5rem",
  display: "flex",
  flexDirection: "column",
  borderRadius: "0.875rem",
  backgroundColor: theme.palette.surfaceBg.section,
  overflow: "hidden",
}));

const Panel = styled(Box)(({ theme }) => {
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

const SpaceRow = styled(Box)({ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" });

const AmountInput = styled(InputBase)(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  fontSize: "1.75rem",
  fontWeight: 500,
  color: theme.palette.common.black,
  "& input": { padding: 0 },
  "& input::placeholder": { color: theme.palette.grey[200], opacity: 1 },
}));

const TokenPill = styled(ButtonBase, { shouldForwardProp: (p) => p !== "hidden" })<{ hidden?: boolean }>(({ theme, hidden }) => ({
  display: "inline-flex",
  alignItems: "center",
  gap: "0.5rem",
  flexShrink: 0,
  height: "2.5rem",
  padding: "0.25rem 0.625rem 0.25rem 0.25rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.overlay.white08,
  border: `0.0625rem solid ${theme.palette.grey[300]}`,
  opacity: hidden ? 0 : 1,
  pointerEvents: hidden ? "none" : "auto",
  transition: "background-color 160ms ease, border-color 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
  "&:hover": { backgroundColor: theme.palette.overlay.white20 },
  "&:active": { transform: "scale(0.965)" },
}));

const SmallPill = styled(ButtonBase)(({ theme }) => ({
  padding: "0.25rem 0.5rem",
  borderRadius: "999rem",
  backgroundColor: theme.palette.overlay.white05,
  color: theme.palette.grey[200],
  fontSize: "0.75rem",
  "&:hover": { color: theme.palette.common.black },
}));

const FlipButton = styled(IconButton)(({ theme }) => ({
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  width: "2.75rem",
  height: "2.75rem",
  zIndex: 1,
  color: theme.palette.sidebar.white,
  backgroundColor: theme.palette.sidebar.primary,
  border: `0.25rem solid ${theme.palette.surfaceBg.section}`,
  "&:hover": { backgroundColor: theme.palette.sidebar.primary, opacity: 0.9 },
}));

const SlippageBox = styled(Box)(({ theme }) => ({
  display: "flex",
  alignItems: "center",
  gap: "0.25rem",
  width: "6rem",
  flexShrink: 1,
  minWidth: "4.5rem",
  height: "2.5rem",
  padding: "0.5rem 0.75rem",
  borderRadius: "6.25rem",
  backgroundColor: theme.palette.grey[400],
}));

const MainButton = styled(Button)({ height: "3rem", borderRadius: "999rem" });

const DetailRow = ({ label, tip, value, color }: { label: string; tip: string; value: React.ReactNode; color?: string }) => (
  <SpaceRow>
    <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
      <Typography variant="subtitle3" color="grey.200">
        {label}
      </Typography>
      <Tooltip title={tip} arrow placement="top">
        <InfoOutlinedIcon sx={{ fontSize: "0.875rem", color: "grey.200" }} />
      </Tooltip>
    </Box>
    <Typography variant="subtitle3" color={color ?? "common.black"} sx={{ textAlign: "right" }}>
      {value}
    </Typography>
  </SpaceRow>
);

function TokenButton({
  token,
  onClick,
  buttonRef,
  hidden,
}: {
  token: SwapToken | null;
  onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  hidden?: boolean;
}) {
  return (
    <TokenPill ref={buttonRef} hidden={hidden} onClick={onClick}>
      {token ? (
        <>
          <TokenLogo code={token.code} issuer={token.issuer} contract={token.contract} size="2.25rem" />
          <Typography variant="subtitle1" color="common.black">
            {token.code}
          </Typography>
        </>
      ) : (
        <Typography variant="subtitle3" color="common.black" sx={{ pl: "0.5rem" }}>
          Select Token
        </Typography>
      )}
      <KeyboardArrowDown sx={{ fontSize: "1rem", color: "grey.200" }} />
    </TokenPill>
  );
}

// ---------- quote ----------


function usePrices(codes: string[]) {
  const key = codes.length ? `px:${[...codes].sort().join(",")}` : null;
  const { value } = useShared<{ prices?: Record<string, number | null> } | null>(
    key,
    () => apiJson(`/api/prices?codes=${encodeURIComponent(codes.join(","))}`),
    60_000,
  );
  return value?.prices ?? {};
}

// ---------- Swap ----------

export type PairListener = (from: SwapToken | null, to: SwapToken | null) => void;

/** The active wallet's balances are still loading, or updating after a transaction. */
function useBalanceBusy() {
  const { activeWallet } = useWallet();
  const address = activeWallet?.address ?? null;
  const { byAddress, refreshing } = useBalances(address ? [address] : []);
  return !!address && ((byAddress[address]?.loading ?? true) || refreshing);
}

function SwapPanel({ tokens, onPairChange }: { tokens: SwapToken[]; onPairChange?: PairListener }) {
  const balBusy = useBalanceBusy();
  const { activeWallet } = useWallet();
  const tx = useTxRunner();
  const [fromC, setFromC] = useState<string | null>(null);
  const [toC, setToC] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState("0.5");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [lastSide, setLastSide] = useState<"from" | "to">("from");
  const [morphActive, setMorphActive] = useState(false);
  const fromBtnRef = useRef<HTMLButtonElement | null>(null);
  const toBtnRef = useRef<HTMLButtonElement | null>(null);
  const [details, setDetails] = useState(false);
  const [addingTrust, setAddingTrust] = useState(false);

  const openPicker = (side: "from" | "to") => {
    setLastSide(side);
    setPicker(side);
  };
  const activeSide = picker ?? lastSide;
  const hiddenSide = picker !== null || morphActive ? activeSide : null;

  // Default pair once the catalogue loads: XLM -> USDC, or XLM / USDC -> the token in ?buy=CODE:ISSUER
  // (Home's Swap buttons) when the catalogue has it.
  useEffect(() => {
    if (!tokens.length || fromC) return;
    const xlm = tokens.find((t) => t.code === "XLM" && !t.issuer)?.contract ?? null;
    const usdc = tokens.find((t) => t.code === "USDC" && t.issuer?.startsWith("GA5ZSE"))?.contract ?? null;
    const [code, issuer] = (new URLSearchParams(window.location.search).get("buy") ?? "").split(":");
    // CODE:ISSUER (classic), CODE:CONTRACT (Soroban-only) or XLM.
    const buy = code
      ? tokens.find((t) => (issuer?.startsWith("C") ? t.contract === issuer : t.code === code && (t.issuer ?? null) === (issuer || null)))?.contract
      : undefined;
    setFromC(buy && buy === xlm ? usdc : xlm);
    setToC(buy ?? usdc);
  }, [tokens, fromC]);

  const from = tokens.find((t) => t.contract === fromC) ?? null;
  const to = tokens.find((t) => t.contract === toC) ?? null;
  const prices = usePrices([from?.code, to?.code].filter(Boolean) as string[]);
  useEffect(() => {
    onPairChange?.(from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.contract, to?.contract]);
  const slipNum = Number(slippage);
  const slipBad = !(slipNum > 0 && slipNum < 100);
  const base = from && cleanAmount(amount) ? toBase(cleanAmount(amount)!, from.decimals) : null;
  const insufficient = !!from && !!cleanAmount(amount) && Number(amount) > from.balance;

  // Receiving a classic asset needs a trustline on this wallet. XLM and
  // Soroban-only tokens have no issuer, so they never need one.
  const walletAddress = activeWallet?.address ?? null;
  const { trust, setTrust, checkingTrust } = useTrustline(walletAddress, to);
  const { quote, quoteError, quoting, quotePaused } = useSwapQuote(from, to, base, slipNum);

  const outAmount = quote && to ? fromBase(quote.amountOut, to.decimals) : 0;
  const minOut = quote && to ? fromBase(quote.otherAmountThreshold, to.decimals) : 0;
  const rate = quote && from && to && Number(amount) > 0 ? outAmount / Number(amount) : 0;
  const impact = quote?.priceImpactPct != null ? Number(quote.priceImpactPct) : null;
  const venues = [...new Set((quote?.routePlan ?? []).map((r) => r.swapInfo?.protocol).filter(Boolean) as string[])];
  const pxIn = from ? (prices[from.code] ?? prices[from.code.toUpperCase()] ?? from.price) : null;
  const pxOut = to ? (prices[to.code] ?? prices[to.code.toUpperCase()] ?? to.price) : null;
  const fromAmtNum = Number(amount || 0);
  const fromUsdVal =
    pxIn != null
      ? fromAmtNum * pxIn
      : fromAmtNum > 0 && typeof quote?.amountInUsd === "number" && quote.amountInUsd > 0
        ? quote.amountInUsd
        : null;
  const toUsdVal =
    pxOut != null
      ? outAmount * pxOut
      : outAmount > 0 && typeof quote?.amountOutUsd === "number" && quote.amountOutUsd > 0
        ? quote.amountOutUsd
        : null;
  const fromUsdText = fromAmtNum > 0 ? (fromUsdVal != null ? `≈${formatUsd(fromUsdVal)}` : "—") : `≈${formatUsd(0)}`;
  const toUsdText = outAmount > 0 ? (toUsdVal != null ? `≈${formatUsd(toUsdVal)}` : "—") : `≈${formatUsd(0)}`;

  const flip = () => {
    setFromC(toC);
    setToC(fromC);
    setAmount(quote && to ? String(Number(outAmount.toFixed(to.decimals))) : amount);
  };

  const execute = async () => {
    if (!activeWallet || !quote || !from || !to) return;
    const ok = await tx.runSingle(`Swap ${from.code} → ${to.code}`, `Swap ${amount} ${from.code} for ~${formatAmount(outAmount, 4)} ${to.code}`, activeWallet, async () => {
      const b = await postJson<{ ok?: boolean; xdr?: string; error?: string }>("/api/swap/build", {
        quote,
        from: activeWallet.address,
      });
      if (!b.ok || !b.xdr) throw new Error(b.error ?? "Could not build the swap.");
      return b.xdr;
    }, { kind: "swap", protocol: quote.provider ?? "soroswap" });
    if (ok) setAmount("");
  };

  const watchOnly = activeWallet?.walletId === "watch";
  const checkingNeededTrust = !!activeWallet && !!to?.issuer && checkingTrust;
  const needsTrust = !!to?.issuer && trust === false;

  const addTrustline = async () => {
    const issuer = to?.issuer;
    if (!activeWallet || !to || !issuer) return;
    setAddingTrust(true);
    try {
      const ok = await tx.runSingle(
        `Add ${to.code} trustline`,
        `Allow this wallet to hold ${to.code}`,
        activeWallet,
        () => buildTrustline(activeWallet.address, to.code, issuer),
        { kind: "trustline", protocol: "stellar" },
      );
      if (ok) setTrust(true);
    } finally {
      setAddingTrust(false);
    }
  };

  const primaryAction = async () => {
    if (needsTrust) {
      if (!watchOnly) void addTrustline();
      return;
    }
    // The background check hasn't got an answer yet: ask once more before signing, so a wallet that
    // really lacks the trustline gets the Add button rather than a failed swap.
    if (activeWallet && to?.issuer && trust === null) {
      const v = await hasTrustline(activeWallet.address, to.code, to.issuer);
      if (v !== null) setTrust(v);
      if (v === false) return;
    }
    void execute();
  };

  let cta = "EXCHANGE";
  let disabled = true;
  if (!from || !to) cta = "SELECT TOKENS";
  else if (from.contract === to.contract) cta = "SELECT DIFFERENT TOKENS";
  else if (!base) cta = "ENTER AMOUNT";
  else if (slipBad) cta = "SET SLIPPAGE";
  else if (insufficient) cta = `INSUFFICIENT ${from.code}`;
  else if (checkingNeededTrust) cta = "CHECKING TRUSTLINE…";
  else if (addingTrust) cta = "ADDING TRUSTLINE…";
  else if (needsTrust) {
    cta = watchOnly ? "WATCH-ONLY WALLET" : `ADD ${to.code} TRUSTLINE`;
    disabled = watchOnly;
  } else if (quoting && !quote) cta = "FINDING BEST ROUTE…";
  else if (quotePaused) cta = "QUOTE PAUSED";
  else if (!quote) cta = "NO ROUTE";
  else disabled = false;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "0.875rem", p: "1.25rem 1rem 1rem" }}>
      <Box sx={{ position: "relative", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        <Panel>
          <SpaceRow>
            <Typography variant="subtitle1" color="grey.200">
              From
            </Typography>
            {from && from.balance > 0 && (
              <SmallPill
                onClick={() =>
                  // Keep 2 XLM back for the reserve and fees when selling native XLM.
                  setAmount(String(Math.max(0, Number((from.balance - (from.code === "XLM" && !from.issuer ? 2 : 0)).toFixed(7)))))
                }
                sx={{ color: "primary.main", fontWeight: 600 }}
              >
                MAX
              </SmallPill>
            )}
          </SpaceRow>
          <SpaceRow>
            <AmountInput
              placeholder="0"
              value={amount}
              inputProps={{ inputMode: "decimal" }}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setAmount(e.target.value)}
            />
            <TokenButton token={from} buttonRef={fromBtnRef} hidden={hiddenSide === "from"} onClick={() => openPicker("from")} />
          </SpaceRow>
          <SpaceRow>
            <Typography variant="subtitle3" color={insufficient ? "error.main" : "grey.200"}>
              Balance:{" "}
              <Shimmer on={balBusy} width="3.5rem" height="0.875rem">
                {from ? formatAmount(from.balance, 4) : "0"}
              </Shimmer>
            </Typography>
            <Typography variant="subtitle3" color="grey.200">
              {fromUsdText}
            </Typography>
          </SpaceRow>
        </Panel>
        <FlipButton onClick={flip} aria-label="Swap direction">
          <SwapVertRoundedIcon />
        </FlipButton>
        <Panel>
          <Typography variant="subtitle1" color="grey.200">
            To
          </Typography>
          <SpaceRow>
            <Box sx={{ flex: 1, display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
              <Typography sx={{ fontSize: "1.75rem", fontWeight: 500, color: quote ? "common.black" : "grey.200" }} noWrap>
                {quote ? formatAmount(outAmount, 6) : "0"}
              </Typography>
              {quoting && <CircularProgress size={16} />}
            </Box>
            <TokenButton token={to} buttonRef={toBtnRef} hidden={hiddenSide === "to"} onClick={() => openPicker("to")} />
          </SpaceRow>
          <SpaceRow>
            <Typography variant="subtitle3" color="grey.200">
              Balance:{" "}
              <Shimmer on={balBusy} width="3.5rem" height="0.875rem">
                {to ? formatAmount(to.balance, 4) : "0"}
              </Shimmer>
            </Typography>
            <Typography variant="subtitle3" color="grey.200">
              {toUsdText}
            </Typography>
          </SpaceRow>
        </Panel>
      </Box>

      <SpaceRow>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem", flexShrink: 0 }}>
          <Typography variant="subtitle3" color="sidebar.heading" sx={{ whiteSpace: "nowrap" }}>
            Max Slippage
          </Typography>
          <Tooltip title="The swap reverts if the price moves against you by more than this percentage." arrow placement="top">
            <InfoOutlinedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
          </Tooltip>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
          {["0.1", "0.5", "1"].map((v) => (
            <SmallPill key={v} onClick={() => setSlippage(v)} sx={slippage === v ? { color: "common.black", backgroundColor: "overlay.white20" } : undefined}>
              {v}%
            </SmallPill>
          ))}
          <SlippageBox>
            <InputBase
              value={slippage}
              onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && Number(e.target.value || 0) <= 50 && setSlippage(e.target.value)}
              sx={{ flex: 1, fontSize: "0.875rem", color: "common.black", "& input": { textAlign: "right", p: 0 } }}
            />
            <Typography variant="subtitle3" color="sidebar.heading">
              %
            </Typography>
          </SlippageBox>
        </Box>
      </SpaceRow>
      {(slipBad || slipNum > 5) && (
        <Typography variant="subtitle3" color={slipBad ? "error.main" : "warning.main"} sx={{ textAlign: "right", mt: "-0.5rem" }}>
          {slipBad ? "Slippage must be above 0%." : "High slippage: you may receive much less."}
        </Typography>
      )}
      {quoteError && base && (
        <Box
          sx={{
            display: "flex",
            alignItems: "flex-start",
            gap: "0.5rem",
            p: "0.75rem",
            borderRadius: "0.75rem",
            backgroundColor: "rgba(255, 69, 58, 0.12)",
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: "1rem", mt: "0.125rem", color: "#FF6B6B", flexShrink: 0 }} />
          <Typography
            sx={{
              fontSize: "0.8125rem",
              lineHeight: 1.5,
              color: "#FF9494",
              minWidth: 0,
              overflowWrap: "anywhere",
              wordBreak: "break-word",
            }}
          >
            {quoteError}
          </Typography>
        </Box>
      )}
      {impact != null && impact >= 3 && (
        <Typography variant="subtitle3" color={impact >= 10 ? "error.main" : "warning.main"} sx={{ textAlign: "center" }}>
          {impact >= 10 ? "Very high" : "High"} price impact ({impact.toFixed(2)}%).
        </Typography>
      )}

      <MainButton variant="solid" color="primary" fullWidth disabled={disabled} onClick={primaryAction}>
        {cta}
      </MainButton>

      {quote && from && to && (
        <Box>
          <ButtonBase onClick={() => setDetails((d) => !d)} sx={{ width: "100%", justifyContent: "space-between", py: "0.25rem" }}>
            <Typography variant="subtitle3" color="common.black">
              Details
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
              <Typography variant="subtitle3" color="grey.200">
                1 {from.code} = {formatAmount(rate, 6)} {to.code}
              </Typography>
              <KeyboardArrowDown sx={{ fontSize: "1.125rem", color: "grey.200", transition: "transform .2s", transform: details ? "rotate(180deg)" : "none" }} />
            </Box>
          </ButtonBase>
          <Collapse in={details}>
            <Box sx={{ display: "flex", flexDirection: "column", gap: "0.5rem", pt: "0.75rem" }}>
              <DetailRow label="Rate" tip="Quoted exchange rate for this amount." value={`1 ${from.code} = ${formatAmount(rate, 6)} ${to.code}`} />
              <DetailRow
                label="Minimum received"
                tip="The least you receive after slippage; otherwise the swap reverts."
                value={`${formatAmount(minOut, 6)} ${to.code}`}
              />
              <DetailRow
                label="Price impact"
                tip="How much this trade moves the pool price."
                value={impact == null ? "—" : `${impact.toFixed(2)}%`}
                color={impact != null && impact >= 3 ? "warning.main" : undefined}
              />
              <DetailRow
                label="Route"
                tip="DEXs the aggregator splits this swap across."
                value={venues.length ? venues.map(dexName).join(" + ") : dexName(quote.platform)}
              />
              <DetailRow label="Max slippage" tip="Your slippage tolerance." value={`${slippage}%`} />
              <DetailRow label="Network fee" tip="Stellar network fee, paid in XLM by your wallet." value="< 0.01 XLM" />
            </Box>
          </Collapse>
        </Box>
      )}

      <TokenSelectDialog
        open={picker !== null}
        onClose={() => setPicker(null)}
        tokens={tokens}
        selected={activeSide === "from" ? fromC : toC}
        anchorRef={activeSide === "from" ? fromBtnRef : toBtnRef}
        anchorToken={activeSide === "from" ? from : to}
        onMorphStateChange={setMorphActive}
        onSelect={(t) => {
          if (activeSide === "from") {
            if (t.contract === toC) setToC(fromC);
            setFromC(t.contract);
          } else {
            if (t.contract === fromC) setFromC(toC);
            setToC(t.contract);
          }
        }}
      />
      <TxDialog {...tx.dialog} />
    </Box>
  );
}

/** A tab added after Swap / Send / Receive by the page hosting the widget (e.g. Portfolio's Tokens). */
export type ExtraTab = { id: string; label: string; node: React.ReactNode };

const TAB_IN = {
  animation: "seidarSwapTabIn 450ms cubic-bezier(.22,.9,.3,1) both",
  "@keyframes seidarSwapTabIn": {
    from: { opacity: 0, transform: "translateY(8px)" },
    to: { opacity: 1, transform: "none" },
  },
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
} as const;

/** Connected swap widget: Swap, Send, Receive, wallet insights and any page-specific tabs. */
export default function SwapWidget({ onPairChange, extraTabs = [], showInsights = true }: { onPairChange?: PairListener; extraTabs?: ExtraTab[]; showInsights?: boolean }) {
  const [tab, setTab] = useState("swap");
  // The pill moves at once; the tab's content (e.g. a long token list) renders just after, so the
  // slide never waits on it.
  const shown = useDeferredValue(tab);
  const { address } = useWallet();
  const tokens = useSwapTokens(address);
  const rawTabs = [
    ...SWAP_TABS,
    ...(showInsights ? [{ id: "insights", label: "Insights" }] : []),
    ...extraTabs.map((t) => ({ id: t.id, label: t.label })),
  ];
  const compactTabs = rawTabs.length >= 5;
  const tabs = compactTabs ? rawTabs.map((t) => ({ ...t, padding: "0 0.35rem" })) : rawTabs;

  return (
    <Root>
      <SwapAccordion elevation={0} expanded sx={{ flex: 1 }}>
        <SwapSummary
          sx={
            compactTabs
              ? {
                  "& .MuiAccordionSummary-content": {
                    overflowX: "auto",
                    scrollbarWidth: "none",
                    "&::-webkit-scrollbar": { display: "none" },
                  },
                }
              : undefined
          }
        >
          <Tabs tabs={tabs} activeTab={tab} setActiveTab={setTab} isPathProvided={false} fullWidth />
        </SwapSummary>
        <SwapDetails sx={{ p: 0 }}>
          <Box key={shown} sx={TAB_IN}>
            {shown === "swap" && <SwapPanel tokens={tokens} onPairChange={onPairChange} />}
            {shown === "send" && <SendFlow tokens={tokens} />}
            {shown === "receive" && <ReceiveFlow />}
            {showInsights && shown === "insights" && <InsightsTab />}
            {extraTabs.map((t) => (t.id === shown ? <Box key={t.id}>{t.node}</Box> : null))}
          </Box>
        </SwapDetails>
      </SwapAccordion>
    </Root>
  );
}
