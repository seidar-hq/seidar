// Seidar Multi-Route Bridge Aggregator (Inbound & Outbound Stellar):
// Aggregates live quotes and builds executable transactions across:
//   1. Allbridge Core · CCTP V2     (Messenger.CCTP_V2 — resumed direct Stellar USDC routes, ~1 min)
//   2. Allbridge Core · NEAR Intents (Messenger.NEAR_INTENTS — 15+ chains & 80+ tokens -> USDC/XLM)
//   3. LayerZero V2 · Ondo OFT      (Ethereum USDY 0x96F6..985C -> Stellar USDY EID 30600, 1:1 burn & mint)
//   4. Circle CCTP V2 · Forwarding  (Outbound Stellar USDC -> 9 chains with gasless destination mint)
//
// Endpoints:
//   GET  /bridge/routes            source chains + tokens, Stellar destinations, outbound destinations
//   POST /bridge/quote             aggregated multi-provider quotes ranked by highest net output
//   POST /bridge/deposit           builds deposit / 1-click EVM approve+send tx for selected inbound route
//   POST /bridge/out/agg-build     builds Stellar XDR for selected outbound route (Circle CCTP V2 or Allbridge CCTP V2)
//   POST /bridge/submit            notifies NEAR Intents of manual deposit tx hash

import type { AllbridgeCoreSdk, Messenger, FeePaymentMethod, TokenWithChainDetails } from "@allbridge/bridge-core-sdk";
import { encodeFunctionData, decodeFunctionResult, formatUnits, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { cctpBuild, cctpRoutes, computeSwappedBurnUnits, DESTINATIONS as CCTP_OUT_DESTINATIONS } from "./cctp.js";
import { fetchOneClickTokens, intentsOutQuote, pickOneClickDestToken } from "./intents-in.js";
import { horizonUrl, networkPassphrase } from "./net.js";
import { rpcUrl, sorobanView } from "./rpc.js";
import { buildSwap } from "./swap.js";

// Ondo USDY LayerZero V2 OFT constants (verified on Ethereum & Stellar mainnet)
export const ETH_USDY_TOKEN = "0x96F6eF951840721AdBF46Ac996b59E0235CB985C" as const;
export const ETH_USDY_OFT_ADAPTER = "0xa6275720b3fB1Efe3E6EF2b5BF2293148852307D" as const;
export const STELLAR_LZ_EID = 30600;
export const STELLAR_USDY_OFT = "CAJ4WISNJNHNL6EMO75K7L4EBMUUNFTAQ3MFAQAFNLYRTB72B2NYJIIX";
export const STELLAR_USDY_SAC = "CB3YA656OYIHU57657I5KGSBRHE5I3OZU4VFC22PYAOANFZHEWNYGAGP";
export const STELLAR_USDY_ISSUER = "GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6";
export const STELLAR_USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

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

export type UnifiedOutDestination = {
  chain: string;
  name: string;
  kind: OutChainKind;
  domain: number | null;
  intentsChain: string | null;
  logo: string;
};

export const UNIFIED_OUT_DESTINATIONS: UnifiedOutDestination[] = [
  { chain: "BAS", name: "Base", kind: "evm", domain: 6, intentsChain: "base", logo: "https://icons.llamao.fi/icons/chains/rsz_base.jpg" },
  { chain: "ARB", name: "Arbitrum", kind: "evm", domain: 3, intentsChain: "arb", logo: "https://icons.llamao.fi/icons/chains/rsz_arbitrum.jpg" },
  { chain: "SOL", name: "Solana", kind: "solana", domain: 5, intentsChain: "sol", logo: "https://icons.llamao.fi/icons/chains/rsz_solana.jpg" },
  { chain: "ETH", name: "Ethereum", kind: "evm", domain: 0, intentsChain: "eth", logo: "https://icons.llamao.fi/icons/chains/rsz_ethereum.jpg" },
  { chain: "BSC", name: "BNB Chain", kind: "evm", domain: null, intentsChain: "bsc", logo: "https://icons.llamao.fi/icons/chains/rsz_bsc.jpg" },
  { chain: "OPT", name: "OP Mainnet", kind: "evm", domain: 2, intentsChain: "op", logo: "https://icons.llamao.fi/icons/chains/rsz_optimism.jpg" },
  { chain: "POL", name: "Polygon", kind: "evm", domain: 7, intentsChain: "pol", logo: "https://icons.llamao.fi/icons/chains/rsz_polygon.jpg" },
  { chain: "AVA", name: "Avalanche", kind: "evm", domain: 1, intentsChain: "avax", logo: "https://icons.llamao.fi/icons/chains/rsz_avalanche.jpg" },
  { chain: "UNI", name: "Unichain", kind: "evm", domain: 10, intentsChain: null, logo: "https://icons.llamao.fi/icons/chains/rsz_unichain.jpg" },
  { chain: "LIN", name: "Linea", kind: "evm", domain: 11, intentsChain: null, logo: "https://icons.llamao.fi/icons/chains/rsz_linea.jpg" },
  { chain: "BTC", name: "Bitcoin", kind: "btc", domain: null, intentsChain: "btc", logo: "https://icons.llamao.fi/icons/chains/rsz_bitcoin.jpg" },
  { chain: "TRX", name: "Tron", kind: "tron", domain: null, intentsChain: "tron", logo: "https://icons.llamao.fi/icons/chains/rsz_tron.jpg" },
  { chain: "XRP", name: "XRP Ledger", kind: "xrp", domain: null, intentsChain: "xrp", logo: "https://icons.llamao.fi/icons/chains/rsz_ripple.jpg" },
  { chain: "TON", name: "TON", kind: "ton", domain: null, intentsChain: "ton", logo: "https://icons.llamao.fi/icons/chains/rsz_ton.jpg" },
  { chain: "DOGE", name: "Dogecoin", kind: "doge", domain: null, intentsChain: "doge", logo: "https://icons.llamao.fi/icons/chains/rsz_dogecoin.jpg" },
  { chain: "LTC", name: "Litecoin", kind: "ltc", domain: null, intentsChain: "ltc", logo: "https://icons.llamao.fi/icons/chains/rsz_litecoin.jpg" },
  { chain: "SUI", name: "Sui", kind: "sui", domain: null, intentsChain: "sui", logo: "https://icons.llamao.fi/icons/chains/rsz_sui.jpg" },
  { chain: "APT", name: "Aptos", kind: "aptos", domain: null, intentsChain: "aptos", logo: "https://icons.llamao.fi/icons/chains/rsz_aptos.jpg" },
  { chain: "NEAR", name: "NEAR", kind: "near", domain: null, intentsChain: "near", logo: "https://icons.llamao.fi/icons/chains/rsz_near.jpg" },
  { chain: "GNO", name: "Gnosis", kind: "evm", domain: null, intentsChain: "gnosis", logo: "https://icons.llamao.fi/icons/chains/rsz_gnosis.jpg" },
];

export type AggregatedBridgeQuote = {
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

// Source-chain RPCs: the SDK needs one per chain to build direct transfers.
// Public endpoints by default; BRIDGE_RPC_<CHAIN> (e.g. BRIDGE_RPC_BAS) overrides any of them.
const EVM_RPC: Record<string, string> = {
  ETH: "https://ethereum-rpc.publicnode.com",
  POL: "https://polygon-bor-rpc.publicnode.com",
  ARB: "https://arbitrum-one-rpc.publicnode.com",
  AVA: "https://avalanche-c-chain-rpc.publicnode.com",
  OPT: "https://optimism-rpc.publicnode.com",
  BAS: "https://base-rpc.publicnode.com",
  BSC: "https://bsc-rpc.publicnode.com",
};

const EVM_CHAIN_HEX: Record<string, string> = {
  ETH: "0x1",
  OPT: "0xa",
  BSC: "0x38",
  POL: "0x89",
  BAS: "0x2105",
  ARB: "0xa4b1",
  AVA: "0xa86a",
  LIN: "0xe708",
  UNI: "0x82",
};

const NATIVE_SYMBOL: Record<string, string> = {
  ETH: "ETH",
  BAS: "ETH",
  ARB: "ETH",
  OPT: "ETH",
  LIN: "ETH",
  UNI: "ETH",
  POL: "POL",
  AVA: "AVAX",
  BSC: "BNB",
  SOL: "SOL",
  SRB: "XLM",
};

const LZ_OFT_ABI = parseAbi([
  "struct SendParam { uint32 dstEid; bytes32 to; uint256 amountLD; uint256 minAmountLD; bytes extraOptions; bytes composeMsg; bytes oftCmd; }",
  "struct MessagingFee { uint256 nativeFee; uint256 lzTokenFee; }",
  "struct OFTReceipt { uint256 amountSentLD; uint256 amountReceivedLD; }",
  "struct OFTLimit { uint256 minAmountLD; uint256 maxAmountLD; }",
  "struct OFTFeeDetail { int256 feeAmountLD; string description; }",
  "function quoteSend(SendParam _sendParam, bool _payInLzToken) view returns (MessagingFee msgFee)",
  "function quoteOFT(SendParam _sendParam) view returns (OFTLimit limit, OFTFeeDetail[] oftFeeDetails, OFTReceipt receipt)",
  "function send(SendParam _sendParam, MessagingFee _fee, address _refundAddress) payable returns ((bytes32 guid, uint64 nonce, MessagingFee fee) msgReceipt, OFTReceipt oftReceipt)",
]);

const ERC20_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

function ethRpcUrl(): string {
  return process.env.BRIDGE_RPC_ETH?.trim() || EVM_RPC.ETH;
}

async function ethCall(to: Address, data: Hex): Promise<Hex> {
  const r = await fetch(ethRpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
    signal: AbortSignal.timeout(12_000),
  });
  const j = (await r.json()) as { result?: Hex; error?: { message?: string } };
  if (j.error || !j.result) {
    throw new Error(j.error?.message || "Ethereum RPC call failed");
  }
  return j.result;
}

let usdyPriceCache: { at: number; price: number } | null = null;
async function getUsdyUsdPrice(): Promise<number> {
  if (usdyPriceCache && Date.now() - usdyPriceCache.at < 10 * 60_000) return usdyPriceCache.price;
  try {
    const r = await fetch("https://coins.llama.fi/prices/current/ethereum:0x96F6eF951840721AdBF46Ac996b59E0235CB985C", {
      signal: AbortSignal.timeout(6_000),
    });
    const j = (await r.json()) as { coins?: Record<string, { price?: number }> };
    const px = j.coins?.["ethereum:0x96F6eF951840721AdBF46Ac996b59E0235CB985C"]?.price;
    if (px && Number.isFinite(px) && px > 0.5) {
      usdyPriceCache = { at: Date.now(), price: px };
      return px;
    }
  } catch {}
  return usdyPriceCache?.price ?? 1.11;
}

let sdkP: Promise<{
  sdk: AllbridgeCoreSdk;
  Messenger: typeof Messenger;
  FeePaymentMethod: typeof FeePaymentMethod;
}> | null = null;

function core() {
  const rpcs = Object.fromEntries(
    Object.entries(EVM_RPC).map(([k, v]) => [k, process.env[`BRIDGE_RPC_${k}`]?.trim() || v]),
  );
  sdkP ??= import("@allbridge/bridge-core-sdk").then((m) => ({
    sdk: new m.AllbridgeCoreSdk({ ...m.nodeRpcUrlsDefault, ...rpcs, SRB: rpcUrl() }),
    Messenger: m.Messenger,
    FeePaymentMethod: m.FeePaymentMethod,
  }));
  return sdkP;
}

type ChainMap = Record<
  string,
  {
    chainSymbol: string;
    name: string;
    chainType: string;
    chainId?: string | number;
    tokens: TokenWithChainDetails[];
  }
>;
let chainsCache: { at: number; map: ChainMap } | null = null;

async function chains(): Promise<ChainMap> {
  if (chainsCache && Date.now() - chainsCache.at < 10 * 60_000) return chainsCache.map;
  const { sdk } = await core();
  const map = (await sdk.chainDetailsMap()) as unknown as ChainMap;
  chainsCache = { at: Date.now(), map };
  return map;
}

const hasIntents = (t: TokenWithChainDetails) => !!(t as { nearIntents?: unknown }).nearIntents;
const hasCctpV2 = (t: TokenWithChainDetails) => !!(t as { cctpV2Address?: string }).cctpV2Address;
const isUsdyEth = (chain: string, tokenAddr: string, sym?: string) =>
  chain.toUpperCase() === "ETH" &&
  (tokenAddr.toLowerCase() === ETH_USDY_TOKEN.toLowerCase() || sym?.toUpperCase() === "USDY");

function toHexChainId(chainSym: string, rawChainId?: string | number | null): string | null {
  if (typeof rawChainId === "string" && rawChainId.startsWith("0x")) return rawChainId;
  if (typeof rawChainId === "number" && Number.isFinite(rawChainId) && rawChainId > 0) {
    return `0x${rawChainId.toString(16)}`;
  }
  return EVM_CHAIN_HEX[chainSym.toUpperCase()] ?? null;
}

export const friendly = (e: unknown) => {
  const name = (e as { errorCode?: string; name?: string })?.errorCode ?? (e as { name?: string })?.name ?? "";
  const msg = e instanceof Error ? e.message : String(e);
  if (/trustline/i.test(name + msg)) return "Your Stellar wallet needs a trustline for this asset before it can arrive.";
  if (/ExceededRateLimit|RateLimit/i.test(name + msg)) return "Amount exceeds the current LayerZero daily pathway rate limit.";
  if (/AmountTooLow|too low|minimum|SlippageExceeded/i.test(name + msg)) return "Amount is below the bridge minimum.";
  if (/NoLiquidity|no liquidity|insufficient liquidity/i.test(name + msg))
    return "No solver liquidity for this amount right now. Try a different amount or route.";
  if (/DoesNotSupported|not supported/i.test(name + msg)) return "This route is not supported.";
  const cleaned = msg
    .replace(/\bBlockchain:\s*\S+/gi, "")
    .replace(/\bAsset\s*ID:\s*\S+/gi, "")
    .replace(/\bnep\d+:\S+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return (cleaned || msg).slice(0, 150);
};

async function stellarRecipientBytes32(gAddress: string): Promise<Hex> {
  const sdk = await import("@stellar/stellar-sdk");
  const raw32 = sdk.StrKey.decodeEd25519PublicKey(gAddress);
  return `0x${Buffer.from(raw32).toString("hex")}` as Hex;
}

async function quoteLayerZeroUsdy(amountStr: string, recipientG?: string): Promise<AggregatedBridgeQuote> {
  const amountLD = parseUnits(amountStr, 18);
  if (amountLD <= 0n) throw new Error("Enter an amount.");
  const toBytes32 =
    recipientG && /^G[A-Z2-7]{55}$/.test(recipientG)
      ? await stellarRecipientBytes32(recipientG)
      : await stellarRecipientBytes32(STELLAR_USDY_ISSUER);

  const probeParam = {
    dstEid: STELLAR_LZ_EID,
    to: toBytes32,
    amountLD,
    minAmountLD: (amountLD * 995n) / 1000n,
    extraOptions: "0x" as Hex,
    composeMsg: "0x" as Hex,
    oftCmd: "0x" as Hex,
  };

  const [rawOft, rawFee, usdyPx] = await Promise.all([
    ethCall(
      ETH_USDY_OFT_ADAPTER,
      encodeFunctionData({ abi: LZ_OFT_ABI, functionName: "quoteOFT", args: [probeParam] }),
    ),
    ethCall(
      ETH_USDY_OFT_ADAPTER,
      encodeFunctionData({ abi: LZ_OFT_ABI, functionName: "quoteSend", args: [probeParam, false] }),
    ),
    getUsdyUsdPrice(),
  ]);

  const [limit, , receipt] = decodeFunctionResult({
    abi: LZ_OFT_ABI,
    functionName: "quoteOFT",
    data: rawOft,
  });
  if (amountLD < limit.minAmountLD) {
    throw new Error(`Minimum LayerZero USDY bridge amount is ${formatUnits(limit.minAmountLD, 18)} USDY.`);
  }
  if (limit.maxAmountLD > 0n && amountLD > limit.maxAmountLD) {
    throw new Error("Amount exceeds the current LayerZero USDY pathway rate-limit capacity.");
  }

  const msgFee = decodeFunctionResult({
    abi: LZ_OFT_ABI,
    functionName: "quoteSend",
    data: rawFee,
  });

  const sentFmt = formatUnits(receipt.amountSentLD, 18);
  const recvFmt = formatUnits(receipt.amountReceivedLD, 18);
  const ethFeeFloat = Number(formatUnits(msgFee.nativeFee, 18));
  const inUsd = (Number(sentFmt) * usdyPx).toFixed(2);
  const outUsd = (Number(recvFmt) * usdyPx).toFixed(2);

  return {
    routeId: "layerzero-usdy",
    provider: "LayerZero V2 · Ondo OFT",
    protocolBadge: "LayerZero OFT",
    mode: "evm-direct",
    amountIn: sentFmt,
    amountOut: recvFmt,
    minAmountOut: recvFmt,
    feeLabel: `0 USDY + ~${ethFeeFloat < 0.0001 ? ethFeeFloat.toFixed(6) : ethFeeFloat.toFixed(4)} ETH`,
    nativeGasFee: formatUnits(msgFee.nativeFee, 18),
    nativeGasSymbol: "ETH",
    timeEstimate: 900, // ~15 min Ethereum -> Stellar finality
    estimated: false,
    amountInUsd: inUsd,
    amountOutUsd: outUsd,
  };
}

export async function bridgeRoutes() {
  const [map, usdyPrice, cctpOut, oneClickTokens] = await Promise.all([
    chains(),
    getUsdyUsdPrice(),
    cctpRoutes().catch(() => ({ ok: true, routes: [] as Array<{ domain: number; name: string; chain: string; kind: "evm" | "solana"; feeUsdc: number }> })),
    fetchOneClickTokens().catch(() => []),
  ]);

  const srbUsdcHasCctp = Boolean(map.SRB?.tokens.find((t) => t.symbol === "USDC" && hasCctpV2(t)));

  const sources = Object.values(map)
    .filter((c) => c.chainSymbol !== "SRB")
    .map((c) => {
      const tokens = c.tokens
        .filter((t) => hasIntents(t) || (srbUsdcHasCctp && t.symbol === "USDC" && hasCctpV2(t)))
        .map((t) => {
          const protocols: string[] = [];
          if (srbUsdcHasCctp && t.symbol === "USDC" && hasCctpV2(t)) protocols.push("Allbridge CCTP V2");
          if (hasIntents(t)) protocols.push("Allbridge NEAR Intents");
          return {
            symbol: t.symbol,
            name: t.name,
            decimals: t.decimals,
            tokenAddress: t.tokenAddress,
            isNative: !!(t as { isNative?: boolean }).isNative,
            usdPrice: Number((t as { usdPrice?: string }).usdPrice ?? 0) || (t.symbol === "USDC" ? 1 : null),
            protocols,
          };
        });

      // Add Ondo USDY on Ethereum via LayerZero V2 OFT (0x96F6...985C -> Stellar USDY)
      if (c.chainSymbol === "ETH" && !tokens.some((t) => t.symbol.toUpperCase() === "USDY")) {
        tokens.push({
          symbol: "USDY",
          name: "Ondo U.S. Dollar Yield",
          decimals: 18,
          tokenAddress: ETH_USDY_TOKEN,
          isNative: false,
          usdPrice: usdyPrice,
          protocols: ["LayerZero V2 OFT"],
        });
      }

      return {
        chain: c.chainSymbol,
        name: c.name,
        chainType: c.chainType,
        chainId: c.chainType === "EVM" ? toHexChainId(c.chainSymbol, c.chainId) : null,
        tokens,
      };
    })
    .filter((c) => c.tokens.length > 0);

  const destinations = [
    ...(map.SRB?.tokens ?? [])
      .filter((t) => hasIntents(t) || hasCctpV2(t))
      .map((t) => ({
        symbol: t.symbol,
        name: t.symbol === "USDC" ? "Circle USD Coin" : "Stellar Lumens",
        tokenAddress: t.tokenAddress,
        issuer: t.symbol === "USDC" ? STELLAR_USDC_ISSUER : null,
        decimals: t.decimals,
      })),
    {
      symbol: "USDY",
      name: "Ondo U.S. Dollar Yield (LayerZero OFT)",
      tokenAddress: STELLAR_USDY_SAC,
      issuer: STELLAR_USDY_ISSUER,
      decimals: 7,
    },
  ];

  // Outbound destinations from Stellar (unified across Circle CCTP V2 + Allbridge Core CCTP V2 + NEAR Intents 1Click)
  const cctpFeeByDomain = new Map((cctpOut.routes ?? []).map((r) => [r.domain, r.feeUsdc]));
  const hasStellarOneClickUsdc = oneClickTokens.some((t) => t.blockchain === "stellar" && t.symbol === "USDC");
  const outDestinations = UNIFIED_OUT_DESTINATIONS.map((d) => {
    const circleFeeUsdc = d.domain != null ? (cctpFeeByDomain.get(d.domain) ?? null) : null;
    const hasAllbridgeCctp = Boolean(map[d.chain]?.tokens.some((t) => t.symbol === "USDC" && hasCctpV2(t)));
    const intentsDest = hasStellarOneClickUsdc && d.intentsChain ? pickOneClickDestToken(oneClickTokens, d.intentsChain) : null;
    const hasNearIntents = Boolean(intentsDest);
    const destSymbol = circleFeeUsdc != null || hasAllbridgeCctp ? "USDC" : (intentsDest?.symbol ?? "USDC");
    return {
      domain: d.domain,
      chain: d.chain,
      intentsChain: d.intentsChain,
      name: d.name,
      kind: d.kind,
      logo: d.logo,
      destSymbol,
      chainId: d.kind === "evm" ? (EVM_CHAIN_HEX[d.chain] ?? null) : null,
      circleFeeUsdc,
      hasAllbridgeCctp,
      hasNearIntents,
    };
  }).filter((d) => d.circleFeeUsdc != null || d.hasAllbridgeCctp || d.hasNearIntents);

  return { ok: true, sources, destinations, outDestinations };
}

export async function bridgeQuote(b: {
  direction?: "in" | "out";
  fromChain?: string;
  fromToken?: string;
  toToken?: string;
  toChain?: string;
  domain?: number;
  amount?: string;
  toAccount?: string;
}) {
  try {
    const amountStr = String(b?.amount ?? "").trim();
    if (!/^\d*\.?\d+$/.test(amountStr) || !(Number(amountStr) > 0)) {
      return { ok: false, error: "Enter an amount." };
    }

    // Outbound aggregation: Stellar USDC -> External Chain (Circle CCTP V2 + Allbridge Core CCTP V2 + NEAR Intents 1Click)
    if (b?.direction === "out") {
      const targetChain = String(b.toChain ?? "").toUpperCase();
      const destMeta = UNIFIED_OUT_DESTINATIONS.find(
        (d) => d.chain === targetChain || (b.domain != null && d.domain != null && d.domain === Number(b.domain)),
      );
      if (!destMeta) return { ok: false, error: "Select a supported destination network." };

      const amtNum = Number(amountStr);
      const outTasks: Promise<AggregatedBridgeQuote>[] = [];

      if (destMeta.domain != null) {
        const domain = destMeta.domain;
        outTasks.push(
          (async (): Promise<AggregatedBridgeQuote> => {
            const r = await cctpRoutes();
            const row = r.routes.find((x) => x.domain === domain);
            if (!row) throw new Error("Circle CCTP V2 unavailable for this chain.");
            const outNum = amtNum - row.feeUsdc;
            if (outNum <= 0) throw new Error("Amount is below the Circle forwarding fee.");
            const outStr = outNum.toFixed(6).replace(/\.?0+$/, "");
            return {
              routeId: "circle-cctp",
              provider: "Circle CCTP V2 · Forwarding",
              protocolBadge: "Circle CCTP V2",
              mode: "stellar-xdr",
              amountIn: amountStr,
              amountOut: outStr,
              minAmountOut: outStr,
              destSymbol: "USDC",
              feeLabel: `~${row.feeUsdc.toFixed(2)} USDC`,
              timeEstimate: 20,
              estimated: false,
              amountInUsd: amtNum.toFixed(2),
              amountOutUsd: outNum.toFixed(2),
            };
          })(),
        );
      }

      if (destMeta.domain != null) {
        outTasks.push(
          (async (): Promise<AggregatedBridgeQuote> => {
            const [{ sdk, Messenger }, map] = await Promise.all([core(), chains()]);
            const srcUsdc = map.SRB?.tokens.find((t) => t.symbol === "USDC" && hasCctpV2(t));
            const dstUsdc = map[destMeta.chain]?.tokens.find((t) => t.symbol === "USDC" && hasCctpV2(t));
            if (!srcUsdc || !dstUsdc) throw new Error("Allbridge CCTP V2 not available on this chain.");
            const [recvBeforeGas, gasOpts] = await Promise.all([
              sdk.getAmountToBeReceived(amountStr, srcUsdc, dstUsdc, Messenger.CCTP_V2),
              sdk.getGasFeeOptions(srcUsdc, dstUsdc, Messenger.CCTP_V2),
            ]);
            const stableFee = Number(gasOpts.stablecoin?.float ?? 0);
            const netOut = Number(recvBeforeGas) - stableFee;
            if (!(netOut > 0)) throw new Error("Amount is below the Allbridge relayer fee.");
            const outStr = netOut.toFixed(6).replace(/\.?0+$/, "");
            const totalFee = Math.max(0, amtNum - netOut);
            return {
              routeId: "allbridge-cctp-out",
              provider: "Allbridge Core · CCTP V2",
              protocolBadge: "Allbridge CCTP V2",
              mode: "stellar-xdr",
              amountIn: amountStr,
              amountOut: outStr,
              minAmountOut: outStr,
              destSymbol: "USDC",
              feeLabel: `~${totalFee.toFixed(2)} USDC`,
              timeEstimate: 60,
              estimated: false,
              amountInUsd: amtNum.toFixed(2),
              amountOutUsd: netOut.toFixed(2),
            };
          })(),
        );
      }

      if (destMeta.intentsChain) {
        const ic = destMeta.intentsChain;
        outTasks.push(
          (async (): Promise<AggregatedBridgeQuote> => {
            const q = await intentsOutQuote({
              intentsChain: ic,
              amount: amountStr,
              destSymbol: b.toToken || undefined,
              recipient: b.toAccount || undefined,
              commit: false,
            });
            const inUsd = q.amountInUsd ? Number(q.amountInUsd) : amtNum;
            const outUsd = q.amountOutUsd ? Number(q.amountOutUsd) : Number(q.amountOut);
            const feeUsd = Math.max(0, inUsd - outUsd);
            return {
              routeId: "near-intents-out",
              provider: "NEAR Intents · 1Click",
              protocolBadge: "NEAR Intents",
              mode: "stellar-xdr",
              amountIn: q.amountIn,
              amountOut: q.amountOut,
              minAmountOut: q.minAmountOut,
              destSymbol: q.destSymbol,
              feeLabel: feeUsd >= 0.01 ? `~$${feeUsd.toFixed(2)}` : "<$0.01",
              timeEstimate: q.timeEstimate,
              estimated: false,
              amountInUsd: Number.isFinite(inUsd) ? inUsd.toFixed(2) : amtNum.toFixed(2),
              amountOutUsd: Number.isFinite(outUsd) ? outUsd.toFixed(2) : null,
            };
          })(),
        );
      }

      const settled = await Promise.allSettled(outTasks);
      const routes: AggregatedBridgeQuote[] = [];
      for (const s of settled) {
        if (s.status === "fulfilled") routes.push(s.value);
      }
      if (routes.length === 0) {
        const firstRej = settled.find((s) => s.status === "rejected") as PromiseRejectedResult | undefined;
        return { ok: false, error: friendly(firstRej?.reason ?? "No outbound route available.") };
      }
      routes.sort(
        (a, b2) =>
          Number(b2.amountOutUsd ?? b2.amountOut) - Number(a.amountOutUsd ?? a.amountOut) ||
          a.timeEstimate - b2.timeEstimate,
      );
      routes[0].best = true;
      return { ok: true, quote: routes[0], routes };
    }

    // Inbound aggregation: External Chain -> Stellar
    const fromChain = String(b?.fromChain ?? "").trim();
    const fromToken = String(b?.fromToken ?? "").trim();
    const toToken = String(b?.toToken ?? "USDC").trim().toUpperCase();

    // Dedicated LayerZero V2 OFT pathway for Ethereum USDY -> Stellar USDY
    if (toToken === "USDY" || isUsdyEth(fromChain, fromToken)) {
      if (fromChain.toUpperCase() !== "ETH" || !isUsdyEth(fromChain, fromToken) || toToken !== "USDY") {
        return {
          ok: false,
          error: "USDY bridges natively 1:1 between Ethereum USDY and Stellar USDY via LayerZero V2 OFT.",
        };
      }
      const lzQuote = await quoteLayerZeroUsdy(amountStr, b?.toAccount);
      lzQuote.best = true;
      return { ok: true, quote: lzQuote, routes: [lzQuote] };
    }

    const [{ sdk, Messenger }, map] = await Promise.all([core(), chains()]);
    const chainObj = map[fromChain];
    const src = chainObj?.tokens.find((t) => t.tokenAddress.toLowerCase() === fromToken.toLowerCase());
    const dst = map.SRB?.tokens.find((t) => t.symbol.toUpperCase() === toToken);
    if (!src || !dst) return { ok: false, error: "This route is not supported." };

    const tasks: Array<Promise<AggregatedBridgeQuote>> = [];

    // Candidate 1: Resumed Allbridge Core CCTP V2 direct bridge (for USDC -> Stellar USDC)
    if (toToken === "USDC" && hasCctpV2(src) && hasCctpV2(dst) && chainObj.chainType === "EVM") {
      tasks.push(
        (async () => {
          const [recvStr, gasOpts] = await Promise.all([
            sdk.getAmountToBeReceived(amountStr, src, dst, Messenger.CCTP_V2),
            sdk.getGasFeeOptions(src, dst, Messenger.CCTP_V2),
          ]);
          const recvNum = Number(recvStr);
          if (!(recvNum > 0)) throw new Error("Amount is too small for Allbridge CCTP V2.");
          const nativeGas = gasOpts.native?.float ?? null;
          const nativeSym = NATIVE_SYMBOL[fromChain.toUpperCase()] ?? "ETH";
          const bridgeFee = Math.max(0, Number(amountStr) - recvNum);
          const transferMs = chainObj && (src as { transferTime?: Record<string, Record<string, number>> }).transferTime?.SRB?.["4"];
          return {
            routeId: "allbridge-cctp",
            provider: "Allbridge Core · CCTP V2",
            protocolBadge: "Allbridge CCTP V2",
            mode: "evm-direct",
            amountIn: amountStr,
            amountOut: recvStr,
            minAmountOut: recvStr,
            feeLabel: nativeGas
              ? `${bridgeFee.toFixed(2)} USDC + ~${Number(nativeGas).toFixed(5)} ${nativeSym}`
              : `${bridgeFee.toFixed(2)} USDC`,
            nativeGasFee: nativeGas,
            nativeGasSymbol: nativeSym,
            timeEstimate: transferMs ? Math.max(30, Math.round(transferMs / 1000)) : 60,
            estimated: false,
            amountInUsd: Number(amountStr).toFixed(2),
            amountOutUsd: recvNum.toFixed(2),
          };
        })(),
      );
    }

    // Candidate 2: Allbridge Core over NEAR Intents (works for all 15+ chains & 80+ tokens, CEX or wallet)
    if (hasIntents(src) && hasIntents(dst)) {
      tasks.push(
        (async () => {
          const q = (await sdk.nearIntents.getQuote({
            amount: amountStr,
            sourceToken: src,
            destinationToken: dst,
          })) as unknown as {
            amountIn: string;
            amountOut: string;
            minAmountOut: string;
            timeEstimate: number;
            estimated?: boolean;
            amountInUsd?: string;
            amountOutUsd?: string;
          };
          return {
            routeId: "allbridge-intents",
            provider: "Allbridge Core · NEAR Intents",
            protocolBadge: "NEAR Intents",
            mode: "deposit",
            amountIn: q.amountIn,
            amountOut: q.amountOut,
            minAmountOut: q.minAmountOut,
            feeLabel: "Included in quote",
            timeEstimate: q.timeEstimate || 120,
            estimated: Boolean(q.estimated),
            amountInUsd: q.amountInUsd ?? null,
            amountOutUsd: q.amountOutUsd ?? null,
          };
        })(),
      );
    }

    if (tasks.length === 0) return { ok: false, error: "This route is not supported." };

    const settled = await Promise.allSettled(tasks);
    const routes: AggregatedBridgeQuote[] = [];
    for (const s of settled) {
      if (s.status === "fulfilled") routes.push(s.value);
    }
    if (routes.length === 0) {
      const firstRej = settled.find((s) => s.status === "rejected") as PromiseRejectedResult | undefined;
      return { ok: false, error: friendly(firstRej?.reason ?? "No quote available.") };
    }

    routes.sort((a, b2) => Number(b2.amountOut) - Number(a.amountOut) || a.timeEstimate - b2.timeEstimate);
    routes[0].best = true;
    return { ok: true, quote: routes[0], routes };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function bridgeDeposit(b: {
  routeId?: BridgeRouteId;
  fromChain?: string;
  fromToken?: string;
  toToken?: string;
  amount?: string;
  fromAccount?: string;
  toAccount?: string;
}) {
  try {
    const toAccount = String(b?.toAccount ?? "").trim();
    const fromAccount = String(b?.fromAccount ?? "").trim();
    const fromChain = String(b?.fromChain ?? "").trim();
    const fromToken = String(b?.fromToken ?? "").trim();
    const toToken = String(b?.toToken ?? "USDC").trim().toUpperCase();
    const amountStr = String(b?.amount ?? "").trim();

    if (!/^G[A-Z2-7]{55}$/.test(toAccount)) {
      return { ok: false, error: "A Stellar destination address (G…) is required." };
    }
    if (!fromAccount) {
      return { ok: false, error: "Enter your wallet address on the source network." };
    }

    // 1. LayerZero V2 OFT execution (Ethereum USDY -> Stellar USDY)
    if (b?.routeId === "layerzero-usdy" || toToken === "USDY" || isUsdyEth(fromChain, fromToken)) {
      if (!/^0x[0-9a-fA-F]{40}$/.test(fromAccount)) {
        return { ok: false, error: "Enter a valid Ethereum wallet address (0x…) to send USDY." };
      }
      const amountLD = parseUnits(amountStr, 18);
      const toBytes32 = await stellarRecipientBytes32(toAccount);
      const probeParam = {
        dstEid: STELLAR_LZ_EID,
        to: toBytes32,
        amountLD,
        minAmountLD: (amountLD * 995n) / 1000n,
        extraOptions: "0x" as Hex,
        composeMsg: "0x" as Hex,
        oftCmd: "0x" as Hex,
      };
      const rawOft = await ethCall(
        ETH_USDY_OFT_ADAPTER,
        encodeFunctionData({ abi: LZ_OFT_ABI, functionName: "quoteOFT", args: [probeParam] }),
      );
      const [, , receipt] = decodeFunctionResult({
        abi: LZ_OFT_ABI,
        functionName: "quoteOFT",
        data: rawOft,
      });

      const finalSendParam = {
        dstEid: STELLAR_LZ_EID,
        to: toBytes32,
        amountLD: receipt.amountSentLD,
        minAmountLD: receipt.amountReceivedLD,
        extraOptions: "0x" as Hex,
        composeMsg: "0x" as Hex,
        oftCmd: "0x" as Hex,
      };
      const rawFee = await ethCall(
        ETH_USDY_OFT_ADAPTER,
        encodeFunctionData({ abi: LZ_OFT_ABI, functionName: "quoteSend", args: [finalSendParam, false] }),
      );
      const msgFee = decodeFunctionResult({
        abi: LZ_OFT_ABI,
        functionName: "quoteSend",
        data: rawFee,
      });
      // 5% buffer on LayerZero native messaging fee; excess is automatically refunded to `fromAccount`.
      const bufferedNativeFee = (msgFee.nativeFee * 105n) / 100n;

      const rawAllowance = await ethCall(
        ETH_USDY_TOKEN,
        encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "allowance",
          args: [fromAccount as Address, ETH_USDY_OFT_ADAPTER],
        }),
      );
      const currentAllowance = decodeFunctionResult({
        abi: ERC20_ABI,
        functionName: "allowance",
        data: rawAllowance,
      });

      const approveTx =
        currentAllowance < receipt.amountSentLD
          ? {
              from: fromAccount,
              to: ETH_USDY_TOKEN,
              value: "0x0",
              data: encodeFunctionData({
                abi: ERC20_ABI,
                functionName: "approve",
                args: [ETH_USDY_OFT_ADAPTER, receipt.amountSentLD],
              }),
            }
          : null;

      const evmTx = {
        from: fromAccount,
        to: ETH_USDY_OFT_ADAPTER,
        value: `0x${bufferedNativeFee.toString(16)}`,
        data: encodeFunctionData({
          abi: LZ_OFT_ABI,
          functionName: "send",
          args: [finalSendParam, { nativeFee: bufferedNativeFee, lzTokenFee: 0n }, fromAccount as Address],
        }),
      };

      const sentFmt = formatUnits(receipt.amountSentLD, 18);
      const recvFmt = formatUnits(receipt.amountReceivedLD, 18);
      return {
        ok: true,
        mode: "evm-direct" as const,
        routeId: "layerzero-usdy" as const,
        provider: "LayerZero V2 · Ondo OFT",
        approveTx,
        evmTx,
        chainId: "0x1",
        explorerBase: "https://layerzeroscan.com/tx/",
        summary: {
          amountIn: sentFmt,
          amountOut: recvFmt,
          minAmountOut: recvFmt,
          timeEstimate: 900,
        },
      };
    }

    const [{ sdk, Messenger, FeePaymentMethod }, map] = await Promise.all([core(), chains()]);
    const chainObj = map[fromChain];
    const src = chainObj?.tokens.find((t) => t.tokenAddress.toLowerCase() === fromToken.toLowerCase());
    const dst = map.SRB?.tokens.find((t) => t.symbol.toUpperCase() === toToken);
    if (!src || !dst || !chainObj) return { ok: false, error: "This route is not supported." };

    // 2. Resumed Allbridge Core CCTP V2 direct EVM -> Stellar USDC execution
    if (b?.routeId === "allbridge-cctp") {
      if (chainObj.chainType !== "EVM" || !/^0x[0-9a-fA-F]{40}$/.test(fromAccount)) {
        return { ok: false, error: `Enter a valid ${chainObj.name} EVM wallet address (0x…).` };
      }
      const [allowed, recvStr] = await Promise.all([
        sdk.bridge.checkAllowance({
          token: src,
          owner: fromAccount,
          amount: amountStr,
          messenger: Messenger.CCTP_V2,
          gasFeePaymentMethod: FeePaymentMethod.WITH_NATIVE_CURRENCY,
        }),
        sdk.getAmountToBeReceived(amountStr, src, dst, Messenger.CCTP_V2),
      ]);

      const approveTx = allowed
        ? null
        : await sdk.bridge.rawTxBuilder.approve({
            token: src,
            owner: fromAccount,
            amount: amountStr,
            messenger: Messenger.CCTP_V2,
            gasFeePaymentMethod: FeePaymentMethod.WITH_NATIVE_CURRENCY,
          });

      const evmTx = await sdk.bridge.rawTxBuilder.send({
        amount: amountStr,
        fromAccountAddress: fromAccount,
        toAccountAddress: toAccount,
        sourceToken: src,
        destinationToken: dst,
        messenger: Messenger.CCTP_V2,
        gasFeePaymentMethod: FeePaymentMethod.WITH_NATIVE_CURRENCY,
      });

      return {
        ok: true,
        mode: "evm-direct" as const,
        routeId: "allbridge-cctp" as const,
        provider: "Allbridge Core · CCTP V2",
        approveTx,
        evmTx,
        chainId: toHexChainId(chainObj.chainSymbol, chainObj.chainId),
        explorerBase: "https://core.allbridge.io/scan?tx=",
        summary: {
          amountIn: amountStr,
          amountOut: recvStr,
          minAmountOut: recvStr,
          timeEstimate: 60,
        },
      };
    }

    // 3. Allbridge Core over NEAR Intents (one-time deposit address + optional 1-click EVM tx)
    const params = {
      amount: amountStr,
      sourceToken: src,
      destinationToken: dst,
      fromAccountAddress: fromAccount,
      toAccountAddress: toAccount,
    };
    const deposit = await sdk.nearIntents.createDeposit(params);
    let evmTx: unknown = null;
    let evmTxError: string | null = null;
    if (chainObj.chainType === "EVM") {
      try {
        const built = await sdk.nearIntents.buildSendTransaction({ ...params, nearIntentsDeposit: deposit });
        evmTx = built.rawTransaction;
      } catch (e) {
        evmTxError = friendly(e);
      }
    }
    return {
      ok: true,
      mode: "deposit" as const,
      routeId: "allbridge-intents" as const,
      provider: "Allbridge Core · NEAR Intents",
      deposit,
      evmTx,
      evmTxError,
      chainId: toHexChainId(chainObj.chainSymbol, chainObj.chainId),
      messenger: 7,
    };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function bridgeOutBuild(b: {
  routeId?: BridgeRouteId;
  from?: string;
  toChain?: string;
  domain?: number | null;
  recipient?: string;
  amount?: string;
  destSymbol?: string;
  swapQuote?: unknown;
  step?: "trustline" | "swap" | "approve" | "burn";
  usdcBefore?: string;
}) {
  try {
    if (b?.routeId === "allbridge-cctp-out" || b?.routeId === "near-intents-out") {
      const routeId = b.routeId;
      const from = String(b?.from ?? "").trim();
      const recipient = String(b?.recipient ?? "").trim();
      let amountStr = String(b?.amount ?? "").trim();
      const targetChain = String(b?.toChain ?? "").toUpperCase();
      if (!/^G[A-Z2-7]{55}$/.test(from)) return { ok: false, error: "Connect a Stellar wallet." };
      if (!recipient) return { ok: false, error: "Enter a destination address." };

      const sdkStellar = await import("@stellar/stellar-sdk");
      const usdcContract = new sdkStellar.Asset("USDC", STELLAR_USDC_ISSUER).contractId(networkPassphrase());
      const sacUsdcBalance = async (): Promise<bigint> => {
        try {
          const addr = sdkStellar.Address.fromString(from).toScVal();
          return BigInt(String((await sorobanView(usdcContract, "balance", [addr])) ?? 0));
        } catch {
          return 0n;
        }
      };

      // Chained step 0 / 1: ensure USDC trustline and execute swap -> USDC before outbound bridge.
      if (b.swapQuote && (!b.step || b.step === "swap")) {
        if (!b.step) {
          const r = await fetch(`${horizonUrl()}/accounts/${from}`, { signal: AbortSignal.timeout(10_000) });
          if (r.status === 404) return { ok: false, error: "Fund this Stellar wallet with XLM first." };
          if (!r.ok) return { ok: false, error: `Horizon answered ${r.status}` };
          const j = (await r.json()) as { balances?: { asset_type?: string; asset_code?: string; asset_issuer?: string }[] };
          const hasTrust = (j.balances ?? []).some(
            (x) => x.asset_type !== "native" && x.asset_code === "USDC" && x.asset_issuer === STELLAR_USDC_ISSUER,
          );
          if (!hasTrust) {
            const server = new sdkStellar.Horizon.Server(horizonUrl());
            const source = await server.loadAccount(from);
            const baseFee = await server.fetchBaseFee().catch(() => 100);
            const xdr = new sdkStellar.TransactionBuilder(source, {
              fee: String(Math.max(baseFee, 100)),
              networkPassphrase: networkPassphrase(),
            })
              .addOperation(sdkStellar.Operation.changeTrust({ asset: new sdkStellar.Asset("USDC", STELLAR_USDC_ISSUER) }))
              .setTimeout(180)
              .build()
              .toXDR();
            return {
              ok: true,
              xdr,
              label: "Add USDC trustline for swap & send",
              next: {
                routeId,
                from,
                toChain: targetChain,
                domain: b.domain,
                recipient,
                amount: amountStr,
                destSymbol: b.destSymbol,
                swapQuote: b.swapQuote,
                step: "swap",
                usdcBefore: "0",
              },
            };
          }
        }

        const usdcBefore = b.usdcBefore ?? (await sacUsdcBalance()).toString();
        const swapRes = await buildSwap({ quote: b.swapQuote, from, signer: from });
        if (!swapRes.body?.ok || !("xdr" in swapRes.body) || !swapRes.body.xdr) {
          return {
            ok: false,
            error: ("error" in swapRes.body && swapRes.body.error) || "Could not build the swap transaction.",
          };
        }
        return {
          ok: true,
          xdr: swapRes.body.xdr,
          label: "Swap token to USDC",
          next: {
            routeId,
            from,
            toChain: targetChain,
            domain: b.domain,
            recipient,
            amount: amountStr,
            destSymbol: b.destSymbol,
            step: "burn",
            usdcBefore,
          },
        };
      }

      // Measure actual swapped USDC delta when chained after a swap.
      if (b.step === "burn" && b.usdcBefore != null) {
        const afterUnits = await sacUsdcBalance();
        let burnUnits = computeSwappedBurnUnits(afterUnits - BigInt(b.usdcBefore));
        if (burnUnits <= 0n) {
          const fallbackNum = Number(amountStr);
          const fallbackUnits = fallbackNum > 0 ? BigInt(Math.floor(fallbackNum * 1e6)) * 10n : 0n;
          if (fallbackUnits > 0n && afterUnits >= fallbackUnits) burnUnits = fallbackUnits;
          else return { ok: false, error: "Swap did not deliver USDC yet. Wait a moment and retry." };
        }
        const maxWallet = computeSwappedBurnUnits(afterUnits);
        if (burnUnits > maxWallet) burnUnits = maxWallet;
        const whole = burnUnits / 10_000_000n;
        const frac = (burnUnits % 10_000_000n).toString().padStart(7, "0").slice(0, 6).replace(/0+$/, "");
        amountStr = frac ? `${whole}.${frac}` : `${whole}`;
      }

      if (routeId === "near-intents-out") {
        const destMeta = UNIFIED_OUT_DESTINATIONS.find((d) => d.chain === targetChain);
        if (!destMeta?.intentsChain) return { ok: false, error: "NEAR Intents is not available for this network." };
        const committed = await intentsOutQuote({
          intentsChain: destMeta.intentsChain,
          amount: amountStr,
          destSymbol: b.destSymbol,
          recipient,
          fromStellar: from,
          commit: true,
        });
        if (!committed.depositAddress || !committed.depositMemo) {
          return { ok: false, error: "NEAR Intents did not return a deposit address and memo." };
        }
        const server = new sdkStellar.Horizon.Server(horizonUrl());
        const source = await server.loadAccount(from);
        const baseFee = await server.fetchBaseFee().catch(() => 100);
        const tx = new sdkStellar.TransactionBuilder(source, {
          fee: String(Math.max(baseFee, 100)),
          networkPassphrase: networkPassphrase(),
        })
          .addOperation(
            sdkStellar.Operation.payment({
              destination: committed.depositAddress,
              asset: new sdkStellar.Asset("USDC", STELLAR_USDC_ISSUER),
              amount: Number(amountStr).toFixed(7).replace(/\.?0+$/, ""),
            }),
          )
          .addMemo(sdkStellar.Memo.text(committed.depositMemo.slice(0, 28)))
          .setTimeout(180)
          .build();
        return {
          ok: true,
          step: "burn",
          xdr: tx.toXDR(),
          label: `Send ${amountStr} USDC to ${destMeta.name} (NEAR Intents)`,
          depositAddress: committed.depositAddress,
          depositMemo: committed.depositMemo,
          next: null,
        };
      }

      const [{ sdk, Messenger, FeePaymentMethod }, map] = await Promise.all([core(), chains()]);
      const srcUsdc = map.SRB?.tokens.find((t) => t.symbol === "USDC" && hasCctpV2(t));
      const dstUsdc = map[targetChain]?.tokens.find((t) => t.symbol === "USDC" && hasCctpV2(t));
      if (!srcUsdc || !dstUsdc) return { ok: false, error: "Allbridge CCTP V2 is not available for this chain." };

      const xdr = await sdk.bridge.rawTxBuilder.send({
        amount: amountStr,
        fromAccountAddress: from,
        toAccountAddress: recipient,
        sourceToken: srcUsdc,
        destinationToken: dstUsdc,
        messenger: Messenger.CCTP_V2,
        gasFeePaymentMethod: FeePaymentMethod.WITH_STABLECOIN,
      });
      return {
        ok: true,
        step: "burn",
        xdr: String(xdr),
        label: `Bridge ${amountStr} USDC to ${map[targetChain]?.name ?? targetChain} via Allbridge CCTP V2`,
        next: null,
      };
    }

    return await cctpBuild({
      from: b?.from,
      domain: b?.domain ?? undefined,
      recipient: b?.recipient,
      amount: b?.amount,
      swapQuote: b?.swapQuote,
      step: b?.step,
      usdcBefore: b?.usdcBefore,
    });
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
}

export async function bridgeSubmit(b: { depositAddress?: string; depositMemo?: string; txId?: string }) {
  if (!b?.depositAddress || !b?.txId) return { ok: false, error: "depositAddress and txId required" };
  const { sdk } = await core();
  await sdk.nearIntents.submitDeposit({ depositAddress: b.depositAddress, depositMemo: b.depositMemo, txId: b.txId });
  return { ok: true };
}
