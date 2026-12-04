"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Link from "@mui/material/Link";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import QRCode from "qrcode";
import { ConnectPill } from "@/components/trade/TradeLocked";
import { CopyButton } from "@/components/wallet/WalletParts";
import { formatAmount, shortAddress } from "@/lib/format";
import { postJson } from "@/lib/tx";
import { useThemeMode } from "@/theme/ThemeModeContext";
import { useWallet } from "@/wallet/WalletContext";
import BridgeForm, { chainLogo, fmtEta, type BridgeState, type EvmTxPayload } from "./BridgeForm";
import { bridgeLayout, bridgeText, summaryStyles } from "./bridgeStyles";

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
    <Typography variant="subtitle3" color="grey.200">
      {label}
    </Typography>
    <Typography variant="subtitle3" color="common.black" sx={{ textAlign: "right", wordBreak: "break-all" }}>
      {value}
    </Typography>
  </Box>
);

function useCountdown(deadline: string | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return "expired";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, "0")}`;
}

type EthProvider = {
  request: (a: { method: string; params?: unknown[] }) => Promise<unknown>;
};

function toHexValue(val: string | number | undefined): string {
  if (val == null || val === "") return "0x0";
  const s = String(val);
  return s.startsWith("0x") ? s : `0x${BigInt(s).toString(16)}`;
}

async function waitForEvmReceipt(eth: EthProvider, txHash: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const receipt = (await eth
      .request({ method: "eth_getTransactionReceipt", params: [txHash] })
      .catch(() => null)) as { status?: string } | null;
    if (receipt) {
      if (receipt.status === "0x0") throw new Error("Token approval reverted on chain.");
      return;
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

async function sendRawEvmTx(eth: EthProvider, from: string, tx: EvmTxPayload): Promise<string> {
  return (await eth.request({
    method: "eth_sendTransaction",
    params: [{ from, to: tx.to, data: tx.data, value: toHexValue(tx.value) }],
  })) as string;
}

export function DepositPanel({ state, onReset }: { state: BridgeState; onReset: () => void }) {
  const d = state.deposit!;
  const [qr, setQr] = useState<string | null>(null);
  const [txId, setTxId] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const left = useCountdown(d.deadline);
  const evm = state.chain?.chainType === "EVM";

  useEffect(() => {
    void QRCode.toDataURL(d.depositAddress, { margin: 1, width: 300 }).then(setQr);
  }, [d.depositAddress]);

  const report = async (hash: string) => {
    setSent(hash);
    await postJson("/api/bridge/submit", { depositAddress: d.depositAddress, depositMemo: d.depositMemo, txId: hash }).catch(() => {});
  };

  const sendWithWallet = async () => {
    setErr(null);
    const eth = (window as unknown as { ethereum?: EthProvider }).ethereum;
    if (!eth || !state.evmTx) return setErr("No browser EVM wallet found. Send manually to the address above.");
    try {
      if (state.chain?.chainId) await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: state.chain.chainId }] });
      const [from] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const hash = await sendRawEvmTx(eth, from, state.evmTx);
      await report(hash);
    } catch (e) {
      setErr(e instanceof Error ? e.message.slice(0, 160) : "The wallet rejected the transaction.");
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Typography variant="subtitle1" color="common.black">
        Send exactly {d.amountIn} {state.token?.symbol} on {state.chain?.name}
      </Typography>
      <Box sx={{ alignSelf: "center", p: "0.75rem", backgroundColor: "#FFFFFF", borderRadius: "1rem" }}>
        {qr ? <Box component="img" src={qr} alt="Deposit address QR" sx={{ width: "11rem", height: "11rem", display: "block" }} /> : <Box sx={{ width: "11rem", height: "11rem" }} />}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", p: "0.75rem", borderRadius: "0.75rem", backgroundColor: "surfaceBg.softInset" }}>
        <Typography variant="subtitle3" color="common.black" sx={{ flex: 1, wordBreak: "break-all" }}>
          {d.depositAddress}
        </Typography>
        <CopyButton text={d.depositAddress} />
      </Box>
      {d.depositMemo && <Row label="Memo (required)" value={<>{d.depositMemo} <CopyButton text={d.depositMemo} size="0.875rem" /></>} />}
      <Row label="You receive" value={`${formatAmount(Number(d.amountOut), 6)} ${state.dest} (min ${formatAmount(Number(d.minAmountOut), 6)})`} />
      <Row label="To" value={shortAddress(state.toAccount, 6, 6)} />
      <Row label="Send within" value={left === "expired" ? "Expired: create a new deposit" : left ?? "—"} />
      {evm && !sent && (
        <Button variant="solid" color="primary" disabled={left === "expired"} onClick={() => void sendWithWallet()}>
          Send with browser wallet
        </Button>
      )}
      {!sent && (
        <Box sx={{ display: "flex", gap: "0.5rem" }}>
          <TextField size="small" fullWidth placeholder="Sent manually? Paste the tx hash" value={txId} onChange={(e) => setTxId(e.target.value.trim())} />
          <Button variant="outlined" color="cancel" disabled={txId.length < 20} onClick={() => void report(txId)}>
            Submit
          </Button>
        </Box>
      )}
      {sent && (
        <Typography variant="subtitle3" color="green.main">
          Deposit sent ({shortAddress(sent, 8, 6)}). Funds usually arrive on Stellar in {fmtEta(d.timeEstimate)}.
        </Typography>
      )}
      {err && (
        <Typography variant="subtitle3" color="error.main">
          {err}
        </Typography>
      )}
      <Link href={`https://explorer.near-intents.org/?search=${d.depositAddress}`} target="_blank" rel="noopener" variant="subtitle3">
        Track on NEAR Intents explorer
      </Link>
      <Button variant="outlined" color="cancel" onClick={onReset}>
        New transfer
      </Button>
    </Box>
  );
}

function DirectBridgePanel({ state, onReset }: { state: BridgeState; onReset: () => void }) {
  const order = state.directOrder!;
  const [step, setStep] = useState<"ready" | "approving" | "sending" | "sent">("ready");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const runDirectTransfer = async () => {
    setErr(null);
    const eth = (window as unknown as { ethereum?: EthProvider }).ethereum;
    if (!eth) {
      setErr("No browser EVM wallet detected (e.g. MetaMask or Rabby).");
      return;
    }
    try {
      if (order.chainId) {
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: order.chainId }] });
      }
      const [connectedFrom] = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      if (state.fromAccount && connectedFrom.toLowerCase() !== state.fromAccount.toLowerCase()) {
        throw new Error(`Switch your browser wallet to ${shortAddress(state.fromAccount, 6, 4)} or update your source address.`);
      }

      if (order.approveTx) {
        setStep("approving");
        const approveHash = await sendRawEvmTx(eth, connectedFrom, order.approveTx);
        await waitForEvmReceipt(eth, approveHash);
      }

      setStep("sending");
      const bridgeHash = await sendRawEvmTx(eth, connectedFrom, order.evmTx);
      setTxHash(bridgeHash);
      setStep("sent");
    } catch (e) {
      setStep("ready");
      setErr(e instanceof Error ? e.message.slice(0, 180) : "Transaction cancelled or failed.");
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Typography variant="subtitle1" color="common.black">
        {order.provider}
      </Typography>
      <Row label="Send" value={`${formatAmount(Number(order.summary.amountIn), 6)} ${state.token?.symbol ?? ""} on ${state.chain?.name ?? ""}`} />
      <Row label="Receive on Stellar" value={`${formatAmount(Number(order.summary.amountOut), 6)} ${state.dest}`} />
      <Row label="Stellar recipient" value={shortAddress(state.toAccount, 6, 6)} />
      <Row label="Estimated finality" value={fmtEta(order.summary.timeEstimate)} />
      {order.approveTx && step === "ready" && (
        <Typography variant="caption" color="grey.200">
          Your wallet will prompt once to approve {state.token?.symbol} and once to initiate the cross-chain burn/send.
        </Typography>
      )}

      {step !== "sent" && (
        <Button
          variant="solid"
          color="primary"
          disabled={step === "approving" || step === "sending"}
          onClick={() => void runDirectTransfer()}
        >
          {(step === "approving" || step === "sending") && <CircularProgress size={16} color="inherit" sx={{ mr: "0.5rem" }} />}
          {step === "approving"
            ? `APPROVING ${state.token?.symbol ?? "TOKEN"}…`
            : step === "sending"
              ? "SIGNING BRIDGE TRANSFER…"
              : `SEND WITH ${state.chain?.name.toUpperCase() ?? "BROWSER"} WALLET`}
        </Button>
      )}

      {step === "sent" && txHash && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.625rem", p: "0.875rem", borderRadius: "0.75rem", backgroundColor: "surfaceBg.softInset" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", color: "#4ADE80" }}>
            <CheckCircleRoundedIcon sx={{ fontSize: "1.125rem" }} />
            <Typography sx={{ fontSize: "0.875rem", fontWeight: 700 }}>
              Bridge transaction submitted!
            </Typography>
          </Box>
          <Typography variant="subtitle3" color="grey.200">
            Tx: {shortAddress(txHash, 8, 6)} · {state.dest} arrives on Stellar in {fmtEta(order.summary.timeEstimate)}.
          </Typography>
          <Link href={`${order.explorerBase}${txHash}`} target="_blank" rel="noopener" variant="subtitle3">
            {order.routeId === "layerzero-usdy" ? "Track live on LayerZero Scan" : "Track live on Allbridge Explorer"}
          </Link>
        </Box>
      )}

      {err && (
        <Typography variant="subtitle3" color="error.main">
          {err}
        </Typography>
      )}

      <Button variant="outlined" color="cancel" onClick={onReset}>
        New transfer
      </Button>
    </Box>
  );
}

function OutCompletedPanel({ state, onReset }: { state: BridgeState; onReset: () => void }) {
  const c = state.outCompleted!;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#4ADE80" }}>
        <CheckCircleRoundedIcon sx={{ fontSize: "1.25rem" }} />
        <Typography variant="subtitle1" sx={{ fontWeight: 700, color: "#4ADE80" }}>
          Stellar burn confirmed
        </Typography>
      </Box>
      <Row label="Route" value={c.provider} />
      <Row label="Sent from Stellar" value={`${formatAmount(Number(c.amountIn), 6)} USDC`} />
      <Row label={`Delivered on ${c.destChainName}`} value={`${formatAmount(Number(c.amountOut), 6)} USDC`} />
      <Row label="Recipient" value={shortAddress(c.recipient, 6, 6)} />
      <Row label="Stellar Tx" value={shortAddress(c.hash, 8, 6)} />
      <Link href={c.explorerUrl} target="_blank" rel="noopener" variant="subtitle3">
        View transaction on Stellar Explorer
      </Link>
      <Button variant="outlined" color="cancel" onClick={onReset}>
        New transfer
      </Button>
    </Box>
  );
}

function TransactionSummary({ state, onReset }: { state: BridgeState; onReset: () => void }) {
  const theme = useTheme();
  const { isDarkMode } = useThemeMode();
  const { isConnected, openConnectModal } = useWallet();
  const s = useMemo(() => summaryStyles(theme, isDarkMode), [theme, isDarkMode]);

  const fromName = state.direction === "in" ? (state.chain?.name ?? "Source") : "Stellar";
  const toName = state.direction === "in" ? "Stellar" : (state.outChain?.name ?? "Destination");
  const sendSym = state.direction === "in" ? (state.token?.symbol ?? "") : "USDC";
  const recvSym = state.direction === "in" ? state.dest : "USDC";
  const badgeChain = state.direction === "in" ? state.chain?.chain : state.outChain?.chain;

  return (
    <Card elevation={0} sx={{ ...s.txnSummaryCard, gap: "1.25rem" }}>
      <Typography variant="h6" color="common.black">
        Transaction Summary
      </Typography>
      {!isConnected ? (
        <Box sx={s.lockedBody}>
          <Box component="img" src="/assets/bridgeSummaryLocked.svg" alt="" sx={s.lockedIllustration} />
          <Typography variant="subtitle10" color="sidebar.subText" sx={{ textAlign: "center", maxWidth: "16.375rem" }}>
            Connect a wallet to bridge assets to or from Stellar.
          </Typography>
          <ConnectPill onClick={openConnectModal} sx={{ alignSelf: "center" }} />
        </Box>
      ) : state.deposit ? (
        <DepositPanel state={state} onReset={onReset} />
      ) : state.directOrder ? (
        <DirectBridgePanel state={state} onReset={onReset} />
      ) : state.outCompleted ? (
        <OutCompletedPanel state={state} onReset={onReset} />
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {badgeChain && <Box component="img" src={chainLogo(badgeChain)} alt="" sx={{ width: "1.5rem", height: "1.5rem", borderRadius: "50%" }} />}
            <Typography variant="subtitle1" color="common.black">
              {fromName} → {toName}
            </Typography>
          </Box>
          <Row label="Send" value={state.amount ? `${state.amount} ${sendSym}` : "—"} />
          <Row label="Receive" value={state.quote ? `${formatAmount(Number(state.quote.amountOut), 6)} ${recvSym}` : "—"} />
          <Row label="Minimum" value={state.quote ? `${formatAmount(Number(state.quote.minAmountOut), 6)} ${recvSym}` : "—"} />
          <Row label="Fee" value={state.quote ? state.quote.feeLabel : "—"} />
          <Row label="Estimated time" value={state.quote ? fmtEta(state.quote.timeEstimate) : "—"} />
          <Row label="Selected route" value={state.quote ? state.quote.provider : "Auto (best return)"} />
          <Typography variant="caption" color="grey.200">
            {state.direction === "out"
              ? "Sign once in your Stellar wallet to burn USDC on Stellar and automatically deliver native USDC on the destination chain."
              : state.quote?.mode === "evm-direct"
                ? `Direct 1-click transfer via ${state.quote.protocolBadge}. No intermediate deposit address required.`
                : "Quotes Allbridge Core (CCTP V2 & NEAR Intents), Circle CCTP V2, and Ondo LayerZero V2 OFT in parallel."}
          </Typography>
        </Box>
      )}
    </Card>
  );
}

const INITIAL: BridgeState = {
  direction: "in",
  chain: undefined,
  token: undefined,
  dest: "USDC",
  outChain: undefined,
  amount: "",
  routes: [],
  selectedRouteId: null,
  quote: null,
  deposit: null,
  directOrder: null,
  outCompleted: null,
  evmTx: null,
  toAccount: "",
  fromAccount: "",
  outRecipient: "",
};

export default function Bridge() {
  const theme = useTheme();
  const { isDarkMode } = useThemeMode();
  const t = useMemo(() => bridgeText(theme, isDarkMode), [theme, isDarkMode]);
  const s = useMemo(() => bridgeLayout(theme, isDarkMode), [theme, isDarkMode]);
  const [state, setStateRaw] = useState<BridgeState>(INITIAL);
  const setState = (p: Partial<BridgeState>) => setStateRaw((cur) => ({ ...cur, ...p }));

  return (
    <Box sx={{ backgroundColor: "transparent", minHeight: "100vh" }}>
      <Box sx={{ display: "grid", gap: "1rem", gridTemplateColumns: "1fr 28.5625rem", mt: "0.4rem", "@media (max-width: 75rem)": { gridTemplateColumns: "1fr" } }}>
        <Box sx={{ ...s.bridgeSectionCard, padding: { xs: "1rem", sm: "1.500rem" } }}>
          <Box sx={{ mb: "1.500rem" }}>
            <Typography variant="h5" sx={{ ...t.heading, mb: "0.500rem" }}>
              Bridge Aggregator
            </Typography>
            <Typography variant="body1" sx={{ ...t.body }}>
              Move USDC, USDY, XLM and cross-chain assets to and from Stellar across Allbridge Core, Circle CCTP V2, and LayerZero V2 OFT.
            </Typography>
          </Box>
          <Box sx={{ ...s.bridgeWidgetWrapper, minHeight: { xs: "auto", md: "50vh" } }}>
            <BridgeForm state={state} setState={setState} />
          </Box>
        </Box>
        <Box sx={{ display: "flex" }}>
          <TransactionSummary
            state={state}
            onReset={() =>
              setState({
                deposit: null,
                directOrder: null,
                outCompleted: null,
                evmTx: null,
                amount: "",
                routes: [],
                selectedRouteId: null,
                quote: null,
              })
            }
          />
        </Box>
      </Box>
    </Box>
  );
}
