"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import CheckRounded from "@mui/icons-material/CheckRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import TokenLogo from "@/components/common/TokenLogo";
import GlassDialog, { MODAL } from "@/components/common/GlassDialog";
import { useSwapTokens } from "@/components/swap/useSwapTokens";
import TxDialog from "@/components/tx/TxDialog";
import { useTxRunner } from "@/components/tx/useTxRunner";
import { apiJson } from "@/lib/api";
import { formatAmount, formatUsd } from "@/lib/format";
import { buildTrustline, hasTrustline } from "@/lib/payment";
import { explorerTx, postJson, refreshAfterTx, signAndSend } from "@/lib/tx";
import { useShared } from "@/lib/useShared";
import { STELLAR_LOGO } from "@/lib/wallets";
import { useThemeMode } from "@/theme/ThemeModeContext";
import { useWallet } from "@/wallet/WalletContext";
import BridgeTokenDialog, { TokenChip, sourceTokenLogos } from "./BridgeTokenDialog";
import { bridgeInputs, bridgeLayout, bridgeText, bridgeTooltip } from "./bridgeStyles";

export type BridgeRouteId =
  | "allbridge-cctp"
  | "allbridge-intents"
  | "layerzero-usdy"
  | "circle-cctp"
  | "allbridge-cctp-out"
  | "near-intents-out";

export type OutChainKind =
  | "evm"
  | "solana"
  | "btc"
  | "tron"
  | "xrp"
  | "ton"
  | "doge"
  | "ltc"
  | "sui"
  | "aptos"
  | "near";

export function validAddressForKind(addr: string, kind: OutChainKind): boolean {
  const a = addr.trim();
  if (!a) return false;
  switch (kind) {
    case "evm":
      return /^0x[0-9a-fA-F]{40}$/.test(a);
    case "solana":
      return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
    case "btc":
      return /^(bc1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
    case "tron":
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
    case "xrp":
      return /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(a);
    case "ton":
      return /^([UEk]Q[A-Za-z0-9_-]{46}|0:[0-9a-fA-F]{64})$/.test(a);
    case "doge":
      return /^D[5-9A-HJ-NP-U][1-9A-HJ-NP-Za-km-z]{32}$/.test(a);
    case "ltc":
      return /^(ltc1[a-z0-9]{25,87}|[LM3][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
    case "sui":
    case "aptos":
      return /^0x[0-9a-fA-F]{64}$/.test(a);
    case "near":
      return /^([a-z0-9_-]+(\.[a-z0-9_-]+)*|[0-9a-f]{64})$/.test(a) && a.length >= 2 && a.length <= 64;
  }
}

export type SourceToken = {
  symbol: string;
  name: string;
  decimals: number;
  tokenAddress: string;
  isNative: boolean;
  usdPrice: number | null;
  protocols?: string[];
};

export type SourceChain = {
  chain: string;
  name: string;
  chainType: string;
  chainId: string | null;
  tokens: SourceToken[];
};

export type OutDestination = {
  domain: number | null;
  chain: string;
  intentsChain?: string | null;
  name: string;
  kind: OutChainKind;
  logo?: string;
  destSymbol?: string;
  chainId: string | null;
  circleFeeUsdc: number | null;
  hasAllbridgeCctp: boolean;
  hasNearIntents?: boolean;
};

export type Quote = {
  routeId: BridgeRouteId;
  provider: string;
  protocolBadge: string;
  mode: "deposit" | "evm-direct" | "stellar-xdr";
  amountIn: string;
  amountOut: string;
  minAmountOut: string;
  destSymbol?: string;
  feeLabel: string;
  nativeGasFee?: string | null;
  nativeGasSymbol?: string | null;
  timeEstimate: number;
  estimated: boolean;
  amountInUsd?: string | null;
  amountOutUsd?: string | null;
  best?: boolean;
};

export type Deposit = {
  depositAddress: string;
  depositMemo?: string;
  amountIn: string;
  amountOut: string;
  minAmountOut: string;
  deadline: string;
  timeEstimate: number;
};

export type EvmTxPayload = {
  to?: string;
  from?: string;
  value?: string | number;
  data?: string;
};

export type DirectBridgeOrder = {
  routeId: BridgeRouteId;
  provider: string;
  approveTx: EvmTxPayload | null;
  evmTx: EvmTxPayload;
  chainId: string | null;
  explorerBase: string;
  summary: {
    amountIn: string;
    amountOut: string;
    minAmountOut: string;
    timeEstimate: number;
  };
};

export type OutCompletedOrder = {
  provider: string;
  hash: string;
  amountIn: string;
  amountOut: string;
  destChainName: string;
  recipient: string;
  explorerUrl: string;
};

export type StellarDestSymbol = "USDC" | "XLM" | "USDY";

export type BridgeState = {
  direction: "in" | "out";
  chain: SourceChain | undefined;
  token: SourceToken | undefined;
  dest: StellarDestSymbol;
  outChain: OutDestination | undefined;
  amount: string;
  routes: Quote[];
  selectedRouteId: BridgeRouteId | null;
  quote: Quote | null;
  deposit: Deposit | null;
  directOrder: DirectBridgeOrder | null;
  outCompleted: OutCompletedOrder | null;
  evmTx: EvmTxPayload | null;
  toAccount: string;
  fromAccount: string;
  outRecipient: string;
};

export const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const USDY_ISSUER = "GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6";
export const ETH_USDY_ADDRESS = "0x96F6eF951840721AdBF46Ac996b59E0235CB985C";

// Chain logos (crisp local SVGs where curated + DefiLlama fallback for others; accepts uppercase & lowercase codes).
const CHAIN_LOGO_OVERRIDES: Record<string, string> = {
  BASE: "/chains/base.svg",
  BAS: "/chains/base.svg",
};

const CHAIN_LOGO: Record<string, string> = {
  ETH: "ethereum",
  POL: "polygon",
  MATIC: "polygon",
  ARB: "arbitrum",
  AVA: "avalanche",
  AVAX: "avalanche",
  OPT: "optimism",
  OP: "optimism",
  BAS: "base",
  BASE: "base",
  BSC: "bsc",
  TRX: "tron",
  TRON: "tron",
  SOL: "solana",
  UNI: "unichain",
  LIN: "linea",
  SUI: "sui",
  GNO: "xdai",
  GNOSIS: "xdai",
  NEAR: "near",
  TON: "ton",
  BTC: "bitcoin",
  DOGE: "doge",
  XRP: "ripple",
  LTC: "litecoin",
  APT: "aptos",
  BCH: "bitcoin-cash",
  ZEC: "zcash",
  BERA: "berachain",
  MONAD: "monad",
  STARKNET: "starknet",
};

export const chainLogo = (c: string) => {
  const raw = c.trim();
  const up = raw.toUpperCase();
  if (up === "SRB" || up === "STELLAR" || up === "XLM") return STELLAR_LOGO;
  if (CHAIN_LOGO_OVERRIDES[raw]) return CHAIN_LOGO_OVERRIDES[raw];
  if (CHAIN_LOGO_OVERRIDES[up]) return CHAIN_LOGO_OVERRIDES[up];
  const slug = CHAIN_LOGO[raw] ?? CHAIN_LOGO[up];
  return slug ? `https://icons.llamao.fi/icons/chains/rsz_${slug}.jpg` : STELLAR_LOGO;
};

const isNumber = (v: string) => v === "" || /^\d*\.?\d*$/.test(v);
const ethereum = () =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;

export function fmtEta(sec: number): string {
  if (sec < 60) return `~${Math.max(10, Math.round(sec))}s`;
  return `~${Math.max(1, Math.round(sec / 60))} min`;
}

function ChainSelect<T extends { chain: string; name: string }>({
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  value: T | undefined;
  onChange: (c: T | undefined) => void;
  options: T[];
  placeholder: string;
  disabled: boolean;
}) {
  const theme = useTheme();
  const { isDarkMode } = useThemeMode();
  const s = useMemo(() => bridgeLayout(theme, isDarkMode), [theme, isDarkMode]);
  return (
    <Autocomplete
      value={value ?? undefined}
      onChange={(_, v) => onChange(v ?? undefined)}
      options={options}
      getOptionLabel={(o) => o.name}
      disabled={disabled}
      popupIcon={<KeyboardArrowDown sx={{ color: "grey.200", fontSize: "1.25rem" }} />}
      renderInput={(params) => (
        <TextField
          {...params}
          size="small"
          placeholder={placeholder}
          sx={s.networkDropdownContainer}
          slotProps={{
            input: {
              ...params.InputProps,
              style: s.networkInputStyle,
              startAdornment: value ? (
                <InputAdornment position="start" sx={s.inputAdornment}>
                  <img src={chainLogo(value.chain)} alt={value.name} style={s.networkLogoInInput} />
                </InputAdornment>
              ) : null,
            },
          }}
        />
      )}
      renderOption={(props, option, { selected }) => {
        const { key, ...rest } = props;
        return (
          <Box key={key} component="li" {...rest} sx={{ display: "flex !important", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1, minWidth: 0 }}>
              <Box sx={s.networkLogoDropdownContainer}>
                <img src={chainLogo(option.chain)} alt={option.name} style={s.networkLogoInDropdown} />
              </Box>
              <Typography variant="body3" sx={{ color: "sidebar.heading" }} noWrap>
                {option.name}
              </Typography>
            </Box>
            <Box sx={selected ? s.networkOptionCheck : s.networkOptionRadio}>
              {selected && <CheckRounded sx={{ fontSize: "0.625rem", color: isDarkMode ? "sidebar.purple100" : "sidebar.white" }} />}
            </Box>
          </Box>
        );
      }}
      isOptionEqualToValue={(a, b) => a.chain === b.chain}
      disableClearable
      noOptionsText="No networks found"
      slotProps={{ paper: { sx: s.networkDropdownPaper } }}
    />
  );
}

/** Static Stellar network badge. */
function StellarBadge() {
  const theme = useTheme();
  const { isDarkMode } = useThemeMode();
  const s = useMemo(() => bridgeLayout(theme, isDarkMode), [theme, isDarkMode]);
  return (
    <Box
      sx={{
        ...s.networkDropdownContainer,
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        height: "3rem",
        px: "0.875rem",
        borderRadius: "1.75rem",
        backgroundColor: isDarkMode ? theme.palette.overlay.white05 : theme.palette.grey[100],
      }}
    >
      <img src={STELLAR_LOGO} alt="Stellar" style={{ ...s.networkLogoInInput, margin: "0 0.25rem 0 0" }} />
      <Typography variant="body3" color="sidebar.heading">
        Stellar
      </Typography>
    </Box>
  );
}

const STELLAR_DEST_META: Array<{ symbol: StellarDestSymbol; issuer: string | null; desc: string }> = [
  { symbol: "USDC", issuer: USDC_ISSUER, desc: "Circle USD Coin · Allbridge CCTP V2 & NEAR Intents" },
  { symbol: "XLM", issuer: null, desc: "Stellar Lumens · Allbridge NEAR Intents (no trustline needed)" },
  { symbol: "USDY", issuer: USDY_ISSUER, desc: "Ondo U.S. Dollar Yield · LayerZero V2 OFT (from Ethereum USDY)" },
];

export default function BridgeForm({
  state,
  setState,
}: {
  state: BridgeState;
  setState: (p: Partial<BridgeState>) => void;
}) {
  const theme = useTheme();
  const { isDarkMode } = useThemeMode();
  const { isConnected, activeWallet, openConnectModal } = useWallet();
  const t = useMemo(() => bridgeText(theme, isDarkMode), [theme, isDarkMode]);
  const inputs = useMemo(() => bridgeInputs(theme), [theme]);
  const s = useMemo(() => bridgeLayout(theme, isDarkMode), [theme, isDarkMode]);
  const tip = useMemo(() => bridgeTooltip(theme), [theme]);
  const tx = useTxRunner();

  const { value: routesData, loading: routesLoading } = useShared<{
    sources?: SourceChain[];
    outDestinations?: OutDestination[];
  } | null>("bridge:routes:v2", () => apiJson("/api/bridge/routes", undefined, 90_000), 600_000);

  const sources = routesData?.sources ?? [];
  const outDestinations = routesData?.outDestinations ?? [];
  const stellarTokens = useSwapTokens(activeWallet?.address ?? null);
  const stellarUsdcBal = useMemo(
    () =>
      stellarTokens.find((tk) => tk.code.toUpperCase() === "USDC" && tk.issuer === USDC_ISSUER)?.balance ??
      stellarTokens.find((tk) => tk.code.toUpperCase() === "USDC")?.balance ??
      0,
    [stellarTokens],
  );

  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [trust, setTrust] = useState<boolean | null>(true);
  const [picker, setPicker] = useState<"source" | "dest" | null>(null);
  const seq = useRef(0);

  const { direction, chain, token, dest, outChain, amount, routes, selectedRouteId, quote, toAccount, fromAccount, outRecipient } = state;

  // Defaults on load: Base USDC -> Stellar USDC (inbound), Base (outbound).
  useEffect(() => {
    if (!chain && sources.length) {
      const c = sources.find((x) => x.chain === "BAS") ?? sources[0];
      setState({ chain: c, token: c.tokens.find((x) => x.symbol === "USDC") ?? c.tokens[0] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources.length]);

  useEffect(() => {
    if (!outChain && outDestinations.length) {
      setState({ outChain: outDestinations.find((x) => x.chain === "BAS") ?? outDestinations[0] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outDestinations.length]);

  useEffect(() => {
    if (activeWallet && !toAccount) setState({ toAccount: activeWallet.address });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWallet?.address]);

  // Trustline check for inbound USDC and USDY on the destination Stellar account.
  useEffect(() => {
    if (direction !== "in" || dest === "XLM" || !/^G[A-Z2-7]{55}$/.test(toAccount)) {
      setTrust(true);
      return;
    }
    const issuer = dest === "USDY" ? USDY_ISSUER : USDC_ISSUER;
    let live = true;
    void hasTrustline(toAccount, dest, issuer).then((v) => live && setTrust(v));
    return () => {
      live = false;
    };
  }, [direction, dest, toAccount]);

  // Debounced multi-provider aggregator quote
  useEffect(() => {
    setState({ routes: [], quote: null, selectedRouteId: null });
    setQuoteError(null);
    if (!isConnected || !(Number(amount) > 0)) return;
    if (direction === "in" && (!chain || !token)) return;
    if (direction === "out" && !outChain) return;

    const id = ++seq.current;
    const timer = setTimeout(async () => {
      setQuoting(true);
      type QuoteResp = { ok?: boolean; quote?: Quote; routes?: Quote[]; error?: string };
      const body =
        direction === "in"
          ? {
              direction: "in",
              fromChain: chain!.chain,
              fromToken: token!.tokenAddress,
              toToken: dest,
              toAccount,
              amount,
            }
          : {
              direction: "out",
              toChain: outChain!.chain,
              domain: outChain!.domain,
              amount,
            };
      const r: QuoteResp = await postJson<QuoteResp>("/api/bridge/quote", body).catch(
        (e): QuoteResp => ({ ok: false, error: String(e) }),
      );
      if (id !== seq.current) return;
      setQuoting(false);
      if (r.ok && (r.routes?.length || r.quote)) {
        const list = r.routes?.length ? r.routes : r.quote ? [r.quote] : [];
        const picked = list[0] ?? null;
        setState({ routes: list, quote: picked, selectedRouteId: picked?.routeId ?? null });
      } else {
        setQuoteError(r.error ?? "No quote available.");
      }
    }, 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, direction, chain?.chain, token?.tokenAddress, dest, outChain?.chain, amount, toAccount]);

  const fillFromBrowserWallet = async (field: "fromAccount" | "outRecipient") => {
    const eth = ethereum();
    if (!eth) return setQuoteError("No browser EVM wallet found. Paste your address instead.");
    const accts = (await eth.request({ method: "eth_requestAccounts" }).catch(() => [])) as string[];
    if (accts?.[0]) setState({ [field]: accts[0] });
  };

  const selectInboundToken = (c: SourceChain, tk: SourceToken) => {
    const isUsdy = tk.symbol.toUpperCase() === "USDY";
    const nextDest: StellarDestSymbol = isUsdy ? "USDY" : dest === "USDY" ? "USDC" : dest;
    setState(
      c.chain === chain?.chain
        ? { token: tk, dest: nextDest }
        : { chain: c, token: tk, dest: nextDest, amount: "", fromAccount: "" },
    );
  };

  const selectDestSymbol = (d: StellarDestSymbol) => {
    if (d === "USDY") {
      const ethChain = sources.find((x) => x.chain === "ETH");
      const usdyToken = ethChain?.tokens.find(
        (x) => x.symbol.toUpperCase() === "USDY" || x.tokenAddress.toLowerCase() === ETH_USDY_ADDRESS.toLowerCase(),
      );
      if (ethChain && usdyToken) {
        setState({
          dest: "USDY",
          chain: ethChain,
          token: usdyToken,
          ...(chain?.chain !== "ETH" ? { fromAccount: "" } : {}),
        });
        return;
      }
    } else if (token?.symbol.toUpperCase() === "USDY") {
      const fallbackToken = chain?.tokens.find((x) => x.symbol === "USDC") ?? chain?.tokens[0];
      setState({ dest: d, token: fallbackToken });
      return;
    }
    setState({ dest: d });
  };

  const flipDirection = () => {
    setQuoteError(null);
    setState({
      direction: direction === "in" ? "out" : "in",
      amount: "",
      routes: [],
      quote: null,
      selectedRouteId: null,
      deposit: null,
      directOrder: null,
      outCompleted: null,
      evmTx: null,
    });
  };

  const executeInbound = async () => {
    if (!chain || !token || !quote) return;
    setCreating(true);
    setQuoteError(null);
    type DepositResp = {
      ok?: boolean;
      mode?: "deposit" | "evm-direct";
      routeId?: BridgeRouteId;
      provider?: string;
      deposit?: Deposit;
      approveTx?: EvmTxPayload | null;
      evmTx?: EvmTxPayload | null;
      chainId?: string | null;
      explorerBase?: string;
      summary?: DirectBridgeOrder["summary"];
      error?: string;
    };
    const r: DepositResp = await postJson<DepositResp>("/api/bridge/deposit", {
      routeId: quote.routeId,
      fromChain: chain.chain,
      fromToken: token.tokenAddress,
      toToken: dest,
      amount,
      fromAccount,
      toAccount,
    }).catch((e): DepositResp => ({ ok: false, error: String(e) }));
    setCreating(false);

    if (!r.ok) {
      setQuoteError(r.error ?? "Could not prepare bridge transfer.");
      return;
    }
    if (r.mode === "evm-direct" && r.evmTx && r.summary) {
      setState({
        directOrder: {
          routeId: r.routeId ?? quote.routeId,
          provider: r.provider ?? quote.provider,
          approveTx: r.approveTx ?? null,
          evmTx: r.evmTx,
          chainId: r.chainId ?? chain.chainId,
          explorerBase: r.explorerBase ?? "https://core.allbridge.io/scan?tx=",
          summary: r.summary,
        },
        deposit: null,
      });
      return;
    }
    if (r.deposit) {
      setState({ deposit: r.deposit, evmTx: r.evmTx ?? null, directOrder: null });
    } else {
      setQuoteError("Could not create the bridge deposit.");
    }
  };

  const executeOutbound = async () => {
    if (!activeWallet || !outChain || !quote) return;
    setCreating(true);
    setQuoteError(null);
    try {
      type OutBuildResp = {
        ok?: boolean;
        xdr?: string;
        label?: string;
        next?: { path: string; body: Record<string, unknown> } | null;
        error?: string;
      };
      const first = await postJson<OutBuildResp>("/api/bridge/out/agg-build", {
        routeId: quote.routeId,
        from: activeWallet.address,
        toChain: outChain.chain,
        domain: outChain.domain,
        recipient: outRecipient.trim(),
        amount,
      });
      if (!first.ok || !first.xdr) {
        throw new Error(first.error || "Failed to build Stellar bridge transaction.");
      }
      const sent1 = await signAndSend(first.xdr, activeWallet, undefined, {
        kind: "bridge",
        protocol:
          quote.routeId === "allbridge-cctp-out"
            ? "allbridge"
            : quote.routeId === "near-intents-out"
              ? "near-intents"
              : "cctp",
      });
      let finalHash = sent1.hash;

      if (first.next) {
        const second = await postJson<OutBuildResp>(first.next.path, first.next.body);
        if (!second.ok || !second.xdr) {
          throw new Error(second.error || "Failed to build CCTP burn transaction.");
        }
        const sent2 = await signAndSend(second.xdr, activeWallet, undefined, {
          kind: "bridge",
          protocol: "cctp",
        });
        finalHash = sent2.hash;
      }

      refreshAfterTx(activeWallet.address, "bridge");
      setState({
        outCompleted: {
          provider: quote.provider,
          hash: finalHash,
          amountIn: amount,
          amountOut: quote.amountOut,
          destChainName: outChain.name,
          recipient: outRecipient.trim(),
          explorerUrl: explorerTx(finalHash),
        },
      });
    } catch (e) {
      setQuoteError(e instanceof Error ? e.message.slice(0, 160) : String(e));
    } finally {
      setCreating(false);
    }
  };

  const addTrustline = () => {
    if (!activeWallet || dest === "XLM") return;
    const issuer = dest === "USDY" ? USDY_ISSUER : USDC_ISSUER;
    const desc = dest === "USDY" ? "Allow this wallet to hold Ondo USDY" : "Allow this wallet to hold Circle USDC";
    void tx
      .runSingle(`Add ${dest} trustline`, desc, activeWallet, () => buildTrustline(activeWallet.address, dest, issuer), {
        kind: "trustline",
        protocol: "stellar",
      })
      .then((ok) => ok && setTrust(true));
  };

  // Validation & CTA state
  const amtNum = Number(amount) || 0;
  let cta = "CONFIRM";
  let ok = false;

  if (!isConnected) {
    cta = "CONNECT WALLET";
  } else if (direction === "in") {
    const validTo = /^G[A-Z2-7]{55}$/.test(toAccount);
    const evm = chain?.chainType === "EVM";
    const validFrom = evm ? /^0x[0-9a-fA-F]{40}$/.test(fromAccount) : fromAccount.trim().length >= 20;
    if (!chain || !token) cta = "SELECT NETWORK";
    else if (!(amtNum > 0)) cta = "ENTER AMOUNT";
    else if (!validTo) cta = "ENTER STELLAR ADDRESS";
    else if (trust === false) cta = `ADD ${dest} TRUSTLINE FIRST`;
    else if (!validFrom) cta = `ENTER YOUR ${chain.name.toUpperCase()} ADDRESS`;
    else if (!quote) cta = quoting ? "FINDING BEST ROUTES…" : "NO QUOTE";
    else {
      ok = true;
      cta = quote.mode === "evm-direct" ? `PREPARE ${quote.protocolBadge.toUpperCase()} TRANSFER` : "CREATE DEPOSIT ADDRESS";
    }
  } else {
    const validRecipient = outChain ? validAddressForKind(outRecipient, outChain.kind) : false;
    const insufficientUsdc = amtNum > stellarUsdcBal + 1e-6;
    if (!outChain) cta = "SELECT DESTINATION";
    else if (!(amtNum > 0)) cta = "ENTER AMOUNT";
    else if (insufficientUsdc) cta = "INSUFFICIENT STELLAR USDC";
    else if (!validRecipient) cta = `ENTER ${outChain.name.toUpperCase()} RECIPIENT`;
    else if (!quote) cta = quoting ? "FINDING BEST ROUTES…" : "NO QUOTE";
    else {
      ok = true;
      cta = `BRIDGE ${formatAmount(amtNum, 2)} USDC TO ${outChain.name.toUpperCase()}`;
    }
  }

  return (
    <Box sx={{ width: "100%", maxWidth: "43.750rem" }}>
      {/* Direction Header + Toggle */}
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", mb: "1rem", flexWrap: "wrap" }}>
        <Typography variant="subtitle2" sx={t.subheading}>
          {direction === "in" ? "Bridge to Stellar" : "Bridge from Stellar"}
        </Typography>
        <Box
          sx={{
            display: "inline-flex",
            p: "0.2rem",
            borderRadius: "999rem",
            backgroundColor: isDarkMode ? "overlay.white05" : "grey.100",
            border: `0.0625rem solid ${theme.palette.overlay.white08}`,
          }}
        >
          {(
            [
              { id: "in", label: "To Stellar" },
              { id: "out", label: "From Stellar" },
            ] as const
          ).map((tab) => {
            const active = direction === tab.id;
            return (
              <ButtonBase
                key={tab.id}
                onClick={() => tab.id !== direction && flipDirection()}
                sx={{
                  px: "0.875rem",
                  height: "1.875rem",
                  borderRadius: "999rem",
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  color: active ? "common.black" : "grey.200",
                  backgroundColor: active ? "overlay.white12" : "transparent",
                  transition: "background-color 150ms ease, color 150ms ease",
                }}
              >
                {tab.label}
              </ButtonBase>
            );
          })}
        </Box>
      </Box>

      {/* Locked until a wallet is connected */}
      <Box
        inert={!isConnected}
        aria-disabled={!isConnected}
        sx={isConnected ? undefined : { pointerEvents: "none", userSelect: "none", opacity: 0.5 }}
      >
        {/* Network Selector Row */}
        <Box sx={{ mb: "1rem" }}>
          <Typography variant="subtitle1" sx={{ mb: "0.75rem", ...t.bodyLarge }}>
            Select Network
          </Typography>
          <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, alignItems: "center", gap: "0.625rem" }}>
            <Box sx={{ flex: 1, width: "100%" }}>
              {direction === "in" ? (
                <ChainSelect
                  key={`in-${chain?.chain ?? "none"}`}
                  value={chain}
                  placeholder="From"
                  onChange={(c) => {
                    if (!c) return;
                    const nextToken = c.tokens.find((x) => x.symbol === "USDC") ?? c.tokens[0];
                    setState({
                      chain: c,
                      token: nextToken,
                      dest: dest === "USDY" && nextToken?.symbol !== "USDY" ? "USDC" : dest,
                      amount: "",
                      fromAccount: "",
                    });
                  }}
                  options={sources}
                  disabled={routesLoading && !sources.length}
                />
              ) : (
                <StellarBadge />
              )}
            </Box>

            <ButtonBase
              onClick={flipDirection}
              aria-label="Switch bridge direction"
              sx={{
                width: "2.25rem",
                height: "2.25rem",
                borderRadius: "50%",
                flexShrink: 0,
                backgroundColor: isDarkMode ? "overlay.white08" : "grey.200",
                color: "common.black",
                "&:hover": { backgroundColor: "overlay.white16" },
              }}
            >
              <SwapHorizRoundedIcon sx={{ fontSize: "1.125rem" }} />
            </ButtonBase>

            <Box sx={{ flex: 1, width: "100%" }}>
              {direction === "in" ? (
                <StellarBadge />
              ) : (
                <ChainSelect
                  key={`out-${outChain?.chain ?? "none"}`}
                  value={outChain}
                  placeholder="To"
                  onChange={(c) => c && setState({ outChain: c, outRecipient: "" })}
                  options={outDestinations}
                  disabled={routesLoading && !outDestinations.length}
                />
              )}
            </Box>
          </Box>
        </Box>

        {/* You Send Box */}
        <Box sx={{ mb: "1rem" }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: "0.5rem" }}>
            <Typography variant="subtitle2" sx={t.bodyLarge}>
              You send
            </Typography>
            {direction === "out" && (
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <Typography sx={{ fontSize: "0.75rem", color: "grey.200", fontVariantNumeric: "tabular-nums" }}>
                  Bal: {formatAmount(stellarUsdcBal, 2)} USDC
                </Typography>
                {stellarUsdcBal > 0 && (
                  <ButtonBase
                    onClick={() => setState({ amount: Number(stellarUsdcBal.toFixed(6)).toString() })}
                    sx={{
                      px: "0.45rem",
                      py: "0.1rem",
                      borderRadius: "999rem",
                      backgroundColor: "overlay.white08",
                      fontSize: "0.6875rem",
                      fontWeight: 700,
                      color: "primary.main",
                    }}
                  >
                    MAX
                  </ButtonBase>
                )}
              </Box>
            )}
          </Box>
          <Box sx={s.greyContainer}>
            <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%" }}>
              <TextField
                variant="outlined"
                placeholder="0"
                size="small"
                sx={{ ...s.transparentInput, flex: 1, "& .MuiInputBase-input": inputs.inputLarge }}
                onChange={(e) => isNumber(e.target.value) && setState({ amount: e.target.value })}
                value={amount}
              />
              {quoting && <CircularProgress size={18} />}
              {direction === "in" ? (
                chain && token ? (
                  <TokenChip symbol={token.symbol} chain={chain.chain} contract={token.tokenAddress} onClick={() => setPicker("source")} />
                ) : (
                  <Button variant="outlined" color="cancel" onClick={() => setPicker("source")} disabled={!sources.length} sx={{ borderRadius: "999rem" }}>
                    Select token
                  </Button>
                )
              ) : (
                <TokenChip symbol="USDC" chain="SRB" stellar onClick={() => {}} />
              )}
            </Box>
            <Box sx={{ ...s.flexSpaceBetween, width: "100%", mt: "0.75rem" }}>
              <Typography variant="body2" sx={t.secondary}>
                ≈
                {formatUsd(
                  quote?.amountInUsd
                    ? Number(quote.amountInUsd)
                    : direction === "out"
                      ? amtNum
                      : token?.usdPrice
                        ? amtNum * token.usdPrice
                        : 0,
                )}
              </Typography>
              <Typography variant="body2" sx={t.secondary}>
                on {direction === "in" ? (chain?.name ?? "—") : "Stellar"}
              </Typography>
            </Box>
          </Box>
        </Box>

        {/* You Receive Box */}
        <Box sx={{ mb: "1rem" }}>
          <Typography variant="subtitle2" sx={{ mb: "0.5rem", ...t.bodyLarge }}>
            {direction === "in" ? "You receive on Stellar" : `You receive on ${outChain?.name ?? "destination"}`}
          </Typography>
          <Box sx={s.greyContainer}>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "1rem", flexWrap: "wrap" }}>
              <Typography variant="h5" color={quote ? "common.black" : "grey.200"} sx={{ fontVariantNumeric: "tabular-nums" }}>
                {quote ? formatAmount(Number(quote.amountOut), 6) : "0"}
              </Typography>
              {direction === "in" ? (
                <TokenChip symbol={dest} chain="SRB" stellar onClick={() => setPicker("dest")} />
              ) : (
                <TokenChip symbol="USDC" chain={outChain?.chain ?? "BAS"} onClick={() => {}} />
              )}
            </Box>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                width: "100%",
                mt: "0.75rem",
                pt: "0.75rem",
                borderTop: `0.0625rem solid ${theme.palette.grey[300]}`,
                flexWrap: "wrap",
                gap: "0.5rem",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
                <img src="/assets/bridge/timer.svg" alt="" style={{ width: "1.25rem", height: "1.25rem" }} />
                <Typography variant="body1" color="grey.200">
                  {quote ? fmtEta(quote.timeEstimate) : "—"}
                </Typography>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                <Typography variant="body1" color="grey.200">
                  Min {quote ? `${formatAmount(Number(quote.minAmountOut), 6)} ${direction === "in" ? dest : "USDC"}` : "—"}
                </Typography>
                <Tooltip
                  arrow
                  placement="top"
                  componentsProps={tip.tooltipProps}
                  title={
                    <Box>
                      <Typography sx={tip.titleStyle}>Guaranteed minimum</Typography>
                      <Typography sx={tip.descriptionStyle}>
                        Seidar compares Allbridge Core (CCTP V2 &amp; NEAR Intents), Circle CCTP V2, and LayerZero V2 OFT in real time to pick the highest net output.
                      </Typography>
                    </Box>
                  }
                >
                  <InfoOutlinedIcon sx={{ fontSize: "1rem", color: "primary.main" }} />
                </Tooltip>
              </Box>
            </Box>
          </Box>
        </Box>

        {/* Multi-Route Aggregator Comparison Cards */}
        {routes.length > 0 && (
          <Box sx={{ mb: "1rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "grey.200" }}>
              Bridge Routes ({routes.length})
            </Typography>
            {routes.map((rt) => {
              const selected = (selectedRouteId ?? quote?.routeId) === rt.routeId;
              const recvSym = direction === "in" ? dest : "USDC";
              return (
                <ButtonBase
                  key={rt.routeId}
                  onClick={() => setState({ selectedRouteId: rt.routeId, quote: rt })}
                  sx={{
                    width: "100%",
                    p: "0.75rem 0.875rem",
                    borderRadius: "0.75rem",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    textAlign: "left",
                    backgroundColor: selected ? "overlay.white08" : "overlay.white04",
                    border: `0.0625rem solid ${selected ? theme.palette.primary.main : theme.palette.overlay.white08}`,
                    transition: "border-color 140ms ease, background-color 140ms ease",
                    "&:hover": { backgroundColor: "overlay.white08" },
                  }}
                >
                  <Box sx={{ display: "flex", flexDirection: "column", gap: "0.2rem", minWidth: 0 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "common.black" }}>
                        {rt.provider}
                      </Typography>
                      {rt.best && (
                        <Box
                          sx={{
                            px: "0.45rem",
                            py: "0.075rem",
                            borderRadius: "999rem",
                            backgroundColor: "rgba(34,197,94,0.16)",
                            color: "#4ADE80",
                            fontSize: "0.6875rem",
                            fontWeight: 700,
                          }}
                        >
                          Best
                        </Box>
                      )}
                    </Box>
                    <Typography sx={{ fontSize: "0.75rem", color: "grey.200" }}>
                      Fee: {rt.feeLabel} · {fmtEta(rt.timeEstimate)} ·{" "}
                      {rt.mode === "deposit"
                        ? "Deposit address / Wallet"
                        : rt.mode === "evm-direct"
                          ? "Direct 1-click wallet"
                          : "Direct Stellar wallet"}
                    </Typography>
                  </Box>
                  <Typography
                    sx={{
                      fontSize: "0.9375rem",
                      fontWeight: 800,
                      color: "common.black",
                      fontVariantNumeric: "tabular-nums",
                      flexShrink: 0,
                    }}
                  >
                    {formatAmount(Number(rt.amountOut), 4)} {recvSym}
                  </Typography>
                </ButtonBase>
              );
            })}
          </Box>
        )}

        {/* Address Fields */}
        {direction === "in" ? (
          <Box sx={{ mb: "1rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
            <Box sx={s.greyContainer}>
              <Typography variant="body1" sx={{ mb: "0.5rem", color: theme.palette.grey[200] }}>
                Your Stellar address (receives {dest})
              </Typography>
              <TextField
                value={toAccount}
                onChange={(e) => setState({ toAccount: e.target.value.trim() })}
                placeholder="G…"
                fullWidth
                size="small"
                sx={{ ...s.transparentInput, "& .MuiInputBase-input": inputs.inputMedium }}
              />
              {activeWallet && toAccount !== activeWallet.address && (
                <ButtonBase onClick={() => setState({ toAccount: activeWallet.address })} sx={{ mt: "0.5rem", color: "primary.main", fontSize: "0.8125rem" }}>
                  Use my connected wallet
                </ButtonBase>
              )}
            </Box>
            <Box sx={s.greyContainer}>
              <Typography variant="body1" sx={{ mb: "0.5rem", color: theme.palette.grey[200] }}>
                Your {chain?.name ?? "source"} address{" "}
                {quote?.mode === "evm-direct" ? "(sends & receives gas refunds)" : "(refunds go here if solvers cannot deliver)"}
              </Typography>
              <TextField
                value={fromAccount}
                onChange={(e) => setState({ fromAccount: e.target.value.trim() })}
                placeholder={chain?.chainType === "EVM" ? "0x…" : "Address"}
                fullWidth
                size="small"
                sx={{ ...s.transparentInput, "& .MuiInputBase-input": inputs.inputMedium }}
              />
              {chain?.chainType === "EVM" && (
                <ButtonBase onClick={() => void fillFromBrowserWallet("fromAccount")} sx={{ mt: "0.5rem", color: "primary.main", fontSize: "0.8125rem" }}>
                  Use browser wallet
                </ButtonBase>
              )}
            </Box>
          </Box>
        ) : (
          <Box sx={{ mb: "1rem" }}>
            <Box sx={s.greyContainer}>
              <Typography variant="body1" sx={{ mb: "0.5rem", color: theme.palette.grey[200] }}>
                Recipient address on {outChain?.name ?? "destination"} (receives native USDC)
              </Typography>
              <TextField
                value={outRecipient}
                onChange={(e) => setState({ outRecipient: e.target.value.trim() })}
                placeholder={outChain?.kind === "solana" ? "Solana address…" : "0x…"}
                fullWidth
                size="small"
                sx={{ ...s.transparentInput, "& .MuiInputBase-input": inputs.inputMedium }}
              />
              {outChain?.kind === "evm" && (
                <ButtonBase onClick={() => void fillFromBrowserWallet("outRecipient")} sx={{ mt: "0.5rem", color: "primary.main", fontSize: "0.8125rem" }}>
                  Use browser wallet
                </ButtonBase>
              )}
            </Box>
          </Box>
        )}
      </Box>

      {isConnected && direction === "in" && trust === false && (
        <Alert
          severity="warning"
          sx={{ mb: "0.75rem" }}
          action={
            toAccount === activeWallet?.address ? (
              <Button size="small" onClick={addTrustline}>
                Add trustline
              </Button>
            ) : undefined
          }
        >
          This Stellar account has no {dest} trustline yet, so it cannot receive {dest}.
        </Alert>
      )}

      {isConnected && quoteError && (
        <Alert severity="error" sx={{ mb: "0.75rem" }}>
          {quoteError}
        </Alert>
      )}

      <Button
        variant="solid"
        fullWidth
        disabled={isConnected && (!ok || creating)}
        onClick={() =>
          !isConnected
            ? void openConnectModal()
            : direction === "in"
              ? void executeInbound()
              : void executeOutbound()
        }
      >
        {creating ? "PREPARING TRANSFER…" : cta}
      </Button>

      <Typography variant="caption" color="grey.200" sx={{ display: "block", mt: "0.75rem" }}>
        Aggregates Allbridge Core (CCTP V2 &amp; NEAR Intents), Circle CCTP V2, and Ondo LayerZero V2 OFT for optimal Stellar bridging.
      </Typography>

      <TxDialog {...tx.dialog} />

      <BridgeTokenDialog
        open={picker === "source"}
        onClose={() => setPicker(null)}
        sources={sources}
        current={{ chain: chain?.chain, token: token?.tokenAddress }}
        onSelect={selectInboundToken}
      />

      <GlassDialog
        open={picker === "dest"}
        onClose={() => setPicker(null)}
        title="Receive on Stellar"
        subtitle="Pick the asset that arrives in your Stellar wallet."
        actions={null}
      >
        <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          {STELLAR_DEST_META.map((item) => (
            <ButtonBase
              key={item.symbol}
              onClick={() => {
                selectDestSymbol(item.symbol);
                setPicker(null);
              }}
              sx={{
                display: "flex",
                justifyContent: "flex-start",
                alignItems: "center",
                gap: "0.75rem",
                p: "0.75rem",
                borderRadius: "0.875rem",
                backgroundColor: dest === item.symbol ? MODAL.insetHover : "transparent",
                "&:hover": { backgroundColor: MODAL.inset },
              }}
            >
              <TokenLogo
                code={item.symbol}
                issuer={item.issuer}
                src={item.symbol === "USDY" ? sourceTokenLogos("USDY", "ETH", ETH_USDY_ADDRESS) : undefined}
                size="2.25rem"
              />
              <Box sx={{ textAlign: "left" }}>
                <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "#E3E3E3" }}>
                  {item.symbol}
                </Typography>
                <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }}>
                  {item.desc}
                </Typography>
              </Box>
            </ButtonBase>
          ))}
        </Box>
      </GlassDialog>
    </Box>
  );
}
