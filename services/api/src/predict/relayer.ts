/**
 * Polygon PoS (chainId 137) Gnosis Safe Proxy + Polymarket Relayer V2 + CCTP V2 Burn engine.
 * Handles gasless Safe deployment, multi-call approvals, USDC <-> pUSD wrap/unwrap,
 * CTF/NegRisk winning redemptions, and Polygon -> Stellar CCTP V2 Fast Transfers.
 */

import { createHmac } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import {
  createPublicClient,
  encodeFunctionData,
  encodePacked,
  fallback,
  http,
  parseAbi,
  type Address,
  type Hex,
  zeroAddress,
} from "viem";
import { polygon } from "viem/chains";
import {
  CCTP_TOKEN_MESSENGER_V2,
  COLLATERAL_OFFRAMP,
  COLLATERAL_ONRAMP,
  CONDITIONAL_TOKENS,
  CTF_EXCHANGE_V1,
  CTF_EXCHANGE_V2,
  MULTI_SEND_CALL_ONLY,
  NATIVE_USDC,
  NEG_RISK_ADAPTER,
  NEG_RISK_CTF_EXCHANGE_V1,
  NEG_RISK_CTF_EXCHANGE_V2,
  POLYGON_CHAIN_ID,
  POLYGON_DEFAULT_RPC,
  PUSD,
  RELAYER_API,
  SAFE_PROXY_FACTORY,
  STELLAR_CCTP_DOMAIN,
  STELLAR_CCTP_FORWARDER,
  USDC_E,
  polygonRpcUrl,
} from "./constants.js";
import { privySendTransaction, privySignTypedData } from "./privy.js";

const ERC20_ABI = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

const ERC1155_ABI = parseAbi([
  "function setApprovalForAll(address operator, bool approved)",
  "function isApprovedForAll(address account, address operator) view returns (bool)",
  "function balanceOf(address account, uint256 id) view returns (uint256)",
]);

const SAFE_FACTORY_ABI = parseAbi([
  "function computeProxyAddress(address user) view returns (address)",
]);

const ONRAMP_ABI = parseAbi(["function wrap(address _asset, address _to, uint256 _amount)"]);
const OFFRAMP_ABI = parseAbi(["function unwrap(address _asset, address _to, uint256 _amount)"]);

const CTF_ABI = parseAbi([
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
]);
const NEG_RISK_ADAPTER_ABI = parseAbi([
  "function redeemPositions(bytes32 conditionId, uint256[] amounts)",
]);

const MULTI_SEND_ABI = parseAbi(["function multiSend(bytes transactions)"]);
const SAFE_ABI = parseAbi([
  "function nonce() view returns (uint256)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) returns (bool)",
]);

const TOKEN_MESSENGER_V2_ABI = parseAbi([
  "function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)",
]);

const MAX_UINT256 = (1n << 256n) - 1n;
const ZERO_BYTES32 = ("0x" + "00".repeat(32)) as Hex;

export type SafeCall = {
  to: Address;
  data: Hex;
  value?: bigint;
  operation?: 0 | 1;
};

let cachedClient: ReturnType<typeof createPublicClient> | null = null;

function polygonClient() {
  if (cachedClient) return cachedClient;
  const primary = polygonRpcUrl();
  const transports =
    primary === POLYGON_DEFAULT_RPC
      ? [http(POLYGON_DEFAULT_RPC, { timeout: 15_000 })]
      : [http(primary, { timeout: 15_000 }), http(POLYGON_DEFAULT_RPC, { timeout: 15_000 })];
  cachedClient = createPublicClient({
    chain: polygon,
    transport: fallback(transports),
  });
  return cachedClient;
}

/** Deterministic Gnosis Safe Proxy address derived on Polygon from the Privy EOA owner. */
export async function computeSafeAddress(eoaAddress: Address): Promise<Address> {
  return polygonClient().readContract({
    address: SAFE_PROXY_FACTORY,
    abi: SAFE_FACTORY_ABI,
    functionName: "computeProxyAddress",
    args: [eoaAddress],
  });
}

export async function isSafeDeployed(safeAddress: Address): Promise<boolean> {
  const code = await polygonClient().getCode({ address: safeAddress });
  return Boolean(code && code !== "0x" && code.length > 2);
}

export type SafeBalances = {
  nativeUsdc: number;
  usdcE: number;
  pUsd: number;
  nativeUsdcRaw: bigint;
  usdcERaw: bigint;
  pUsdRaw: bigint;
  totalCashUsd: number;
};

export async function readSafeBalances(safeAddress: Address): Promise<SafeBalances> {
  const client = polygonClient();
  const [nativeUsdcRaw, usdcERaw, pUsdRaw] = await Promise.all([
    client.readContract({ address: NATIVE_USDC, abi: ERC20_ABI, functionName: "balanceOf", args: [safeAddress] }),
    client.readContract({ address: USDC_E, abi: ERC20_ABI, functionName: "balanceOf", args: [safeAddress] }),
    client.readContract({ address: PUSD, abi: ERC20_ABI, functionName: "balanceOf", args: [safeAddress] }),
  ]);
  const nativeUsdc = Number(nativeUsdcRaw) / 1e6;
  const usdcE = Number(usdcERaw) / 1e6;
  const pUsd = Number(pUsdRaw) / 1e6;
  return {
    nativeUsdc,
    usdcE,
    pUsd,
    nativeUsdcRaw,
    usdcERaw,
    pUsdRaw,
    totalCashUsd: nativeUsdc + usdcE + pUsd,
  };
}

/** Polymarket Builder HMAC-SHA256 headers for app-wide attribution & gasless Relayer v2 access. */
export function builderHeaders(method: string, path: string, body = ""): Record<string, string> {
  const key = (process.env.POLY_BUILDER_API_KEY ?? "").trim();
  const secret = (process.env.POLY_BUILDER_SECRET ?? "").trim();
  const passphrase = (process.env.POLY_BUILDER_PASSPHRASE ?? "").trim();
  if (!key || !secret || !passphrase) return {};
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = `${timestamp}${method.toUpperCase()}${path}${body}`;
  const rawSecret = Buffer.from(secret.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const sig = createHmac("sha256", rawSecret)
    .update(payload)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return {
    POLY_BUILDER_API_KEY: key,
    POLY_BUILDER_TIMESTAMP: timestamp,
    POLY_BUILDER_PASSPHRASE: passphrase,
    POLY_BUILDER_SIGNATURE: sig,
  };
}

/** Optional standalone Relayer API headers bound to `POLY_RELAYER_API_KEY_ADDRESS`. */
export function relayerHeaders(): Record<string, string> {
  const key = (process.env.POLY_RELAYER_API_KEY ?? "").trim();
  const addr = (process.env.POLY_RELAYER_API_KEY_ADDRESS ?? "").trim();
  if (!key || !addr) return {};
  return {
    RELAYER_API_KEY: key,
    RELAYER_API_KEY_ADDRESS: addr,
  };
}

function relayerAuthHeaders(method: string, path: string, body = ""): Record<string, string> {
  const b = builderHeaders(method, path, body);
  if (Object.keys(b).length > 0) return b;
  const r = relayerHeaders();
  if (Object.keys(r).length > 0) return r;
  throw new Error("Polymarket Builder/Relayer API credentials are missing.");
}

async function fetchRelayerNonce(eoaAddress: Address): Promise<string> {
  const path = `/nonce?address=${eoaAddress}&type=SAFE`;
  const headers = relayerAuthHeaders("GET", "/nonce", "");
  const res = await fetch(`${RELAYER_API}${path}`, {
    headers,
    signal: AbortSignal.timeout(12_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Relayer nonce failed (${res.status}): ${text.slice(0, 160)}`);
  const json = JSON.parse(text) as { nonce?: string | number };
  return String(json.nonce ?? "0");
}

async function pollRelayerTransaction(txId: string, timeoutMs = 75_000): Promise<Hex> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const headers = relayerAuthHeaders("GET", "/transaction", "");
    const res = await fetch(`${RELAYER_API}/transaction?id=${encodeURIComponent(txId)}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const list = (await res.json()) as Array<{
        state?: string;
        transactionHash?: string;
        hash?: string;
        error?: string;
      }>;
      const item = Array.isArray(list) ? list[0] : (list as unknown as typeof list[0]);
      if (item) {
        const hash = (item.transactionHash ?? item.hash ?? "") as string;
        if (item.state === "STATE_FAILED" || item.state === "STATE_INVALID") {
          throw new Error(item.error || `Relayer tx ${item.state}`);
        }
        if ((item.state === "STATE_CONFIRMED" || item.state === "STATE_MINED") && hash.startsWith("0x")) {
          return hash as Hex;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Timed out waiting for Polymarket Relayer confirmation.");
}

async function submitToRelayer(payload: Record<string, unknown>): Promise<Hex> {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...relayerAuthHeaders("POST", "/submit", body),
  };
  const res = await fetch(`${RELAYER_API}/submit`, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Relayer submit ${res.status}: ${text.slice(0, 220)}`);
  const json = JSON.parse(text) as { transactionID?: string; transactionHash?: string; state?: string };
  if (json.transactionHash?.startsWith("0x") && (json.state === "STATE_CONFIRMED" || json.state === "STATE_MINED")) {
    return json.transactionHash as Hex;
  }
  if (!json.transactionID) {
    if (json.transactionHash?.startsWith("0x")) return json.transactionHash as Hex;
    throw new Error(`Relayer did not return transactionID: ${text.slice(0, 160)}`);
  }
  return pollRelayerTransaction(json.transactionID);
}

/** Deploys the user's Gnosis Safe Proxy on Polygon gaslessly via Polymarket Relayer V2. */
export async function deploySafeViaRelayer(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
): Promise<Hex | null> {
  if (await isSafeDeployed(safeAddress)) return null;
  const typedData = {
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      CreateProxy: [
        { name: "paymentToken", type: "address" },
        { name: "payment", type: "uint256" },
        { name: "paymentReceiver", type: "address" },
      ],
    },
    primaryType: "CreateProxy",
    domain: {
      name: "Polymarket Contract Proxy Factory",
      chainId: POLYGON_CHAIN_ID,
      verifyingContract: SAFE_PROXY_FACTORY,
    },
    message: {
      paymentToken: zeroAddress,
      payment: "0",
      paymentReceiver: zeroAddress,
    },
  };
  const signature = await privySignTypedData(walletId, typedData);
  return submitToRelayer({
    type: "SAFE-CREATE",
    from: eoaAddress,
    proxyWallet: safeAddress,
    data: "0x",
    signature,
    signatureParams: {
      paymentToken: zeroAddress,
      payment: "0",
      paymentReceiver: zeroAddress,
    },
    metadata: "Seidar Predict Safe deployment",
  });
}

function encodeMultiSend(calls: SafeCall[]): { to: Address; data: Hex; value: string; operation: 0 | 1 } {
  if (calls.length === 1) {
    const [c] = calls;
    return {
      to: c.to,
      data: c.data,
      value: String(c.value ?? 0n),
      operation: c.operation ?? 0,
    };
  }
  const chunks = calls.map((c) => {
    const cleanData = c.data.startsWith("0x") ? c.data.slice(2) : c.data;
    const byteLen = BigInt(cleanData.length / 2);
    return encodePacked(
      ["uint8", "address", "uint256", "uint256", "bytes"],
      [c.operation ?? 0, c.to, c.value ?? 0n, byteLen, c.data],
    );
  });
  const packed = ("0x" + chunks.map((x) => x.slice(2)).join("")) as Hex;
  return {
    to: MULTI_SEND_CALL_ONLY,
    data: encodeFunctionData({ abi: MULTI_SEND_ABI, functionName: "multiSend", args: [packed] }),
    value: "0",
    operation: 1,
  };
}

/** Signs EIP-712 SafeTx using Privy and executes 1 or more calls gaslessly via Polymarket Relayer. */
export async function executeSafeBatchViaRelayer(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
  calls: SafeCall[],
  metadata = "Seidar Predict Safe batch",
): Promise<Hex> {
  if (calls.length === 0) throw new Error("Empty Safe batch.");
  const packed = encodeMultiSend(calls);
  const nonce = await fetchRelayerNonce(eoaAddress);
  const typedData = {
    types: {
      EIP712Domain: [
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      SafeTx: [
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "data", type: "bytes" },
        { name: "operation", type: "uint8" },
        { name: "safeTxGas", type: "uint256" },
        { name: "baseGas", type: "uint256" },
        { name: "gasPrice", type: "uint256" },
        { name: "gasToken", type: "address" },
        { name: "refundReceiver", type: "address" },
        { name: "nonce", type: "uint256" },
      ],
    },
    primaryType: "SafeTx",
    domain: {
      chainId: POLYGON_CHAIN_ID,
      verifyingContract: safeAddress,
    },
    message: {
      to: packed.to,
      value: packed.value,
      data: packed.data,
      operation: packed.operation,
      safeTxGas: "0",
      baseGas: "0",
      gasPrice: "0",
      gasToken: zeroAddress,
      refundReceiver: zeroAddress,
      nonce,
    },
  };
  const signature = await privySignTypedData(walletId, typedData);
  return submitToRelayer({
    type: "SAFE",
    from: eoaAddress,
    to: packed.to,
    proxyWallet: safeAddress,
    data: packed.data,
    value: packed.value,
    nonce,
    signature,
    signatureParams: {
      gasPrice: "0",
      operation: String(packed.operation),
      safeTxnGas: "0",
      baseGas: "0",
      gasToken: zeroAddress,
      refundReceiver: zeroAddress,
    },
    metadata,
  });
}

/**
 * Sets all required Polymarket V2 & V1 allowances on the Safe in one gasless MultiSend batch.
 * Skips approvals that are already active on-chain.
 */
export async function approveAllPolymarketContracts(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
): Promise<Hex | null> {
  const client = polygonClient();
  const erc20Checks: Array<[Address, Address]> = [
    [NATIVE_USDC, COLLATERAL_ONRAMP],
    [USDC_E, COLLATERAL_ONRAMP],
    [PUSD, COLLATERAL_OFFRAMP],
    [PUSD, CTF_EXCHANGE_V2],
    [PUSD, NEG_RISK_CTF_EXCHANGE_V2],
    [PUSD, CTF_EXCHANGE_V1],
    [PUSD, NEG_RISK_CTF_EXCHANGE_V1],
  ];
  const erc1155Operators: Address[] = [
    CTF_EXCHANGE_V2,
    NEG_RISK_CTF_EXCHANGE_V2,
    NEG_RISK_ADAPTER,
    CTF_EXCHANGE_V1,
    NEG_RISK_CTF_EXCHANGE_V1,
  ];
  const [allowances, approvals] = await Promise.all([
    Promise.all(
      erc20Checks.map(([token, spender]) =>
        client.readContract({ address: token, abi: ERC20_ABI, functionName: "allowance", args: [safeAddress, spender] }),
      ),
    ),
    Promise.all(
      erc1155Operators.map((op) =>
        client.readContract({
          address: CONDITIONAL_TOKENS,
          abi: ERC1155_ABI,
          functionName: "isApprovedForAll",
          args: [safeAddress, op],
        }),
      ),
    ),
  ]);

  const calls: SafeCall[] = [];
  const threshold = 10n ** 18n;
  erc20Checks.forEach(([token, spender], i) => {
    if (allowances[i] < threshold) {
      calls.push({
        to: token,
        data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [spender, MAX_UINT256] }),
      });
    }
  });
  erc1155Operators.forEach((op, i) => {
    if (!approvals[i]) {
      calls.push({
        to: CONDITIONAL_TOKENS,
        data: encodeFunctionData({ abi: ERC1155_ABI, functionName: "setApprovalForAll", args: [op, true] }),
      });
    }
  });

  if (calls.length === 0) return null;
  return executeSafeBatchViaRelayer(walletId, eoaAddress, safeAddress, calls, "Seidar Predict approvals");
}

/** Gaslessly wraps NATIVE_USDC or USDC_E inside the Safe into 1:1 Polymarket pUSD. */
export async function wrapUsdcToPusd(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
  asset: Address,
  amountRaw: bigint,
): Promise<Hex> {
  const allowance = await polygonClient().readContract({
    address: asset,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [safeAddress, COLLATERAL_ONRAMP],
  });
  const calls: SafeCall[] = [];
  if (allowance < amountRaw) {
    calls.push({
      to: asset,
      data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [COLLATERAL_ONRAMP, MAX_UINT256] }),
    });
  }
  calls.push({
    to: COLLATERAL_ONRAMP,
    data: encodeFunctionData({ abi: ONRAMP_ABI, functionName: "wrap", args: [asset, safeAddress, amountRaw] }),
  });
  return executeSafeBatchViaRelayer(walletId, eoaAddress, safeAddress, calls, "Wrap USDC to pUSD");
}

/** Gaslessly unwraps Polymarket pUSD into native Polygon USDC (or USDC.e) inside the Safe. */
export async function unwrapPusdToUsdc(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
  asset: Address,
  amountRaw: bigint,
): Promise<Hex> {
  const allowance = await polygonClient().readContract({
    address: PUSD,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [safeAddress, COLLATERAL_OFFRAMP],
  });
  const calls: SafeCall[] = [];
  if (allowance < amountRaw) {
    calls.push({
      to: PUSD,
      data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [COLLATERAL_OFFRAMP, MAX_UINT256] }),
    });
  }
  calls.push({
    to: COLLATERAL_OFFRAMP,
    data: encodeFunctionData({ abi: OFFRAMP_ABI, functionName: "unwrap", args: [asset, safeAddress, amountRaw] }),
  });
  return executeSafeBatchViaRelayer(walletId, eoaAddress, safeAddress, calls, "Unwrap pUSD to USDC");
}

/** Gaslessly redeems settled winning CTF or NegRisk ERC-1155 shares into pUSD inside the Safe. */
export async function redeemWinningPositions(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
  conditionId: Hex,
  indexSets: bigint[],
  negRisk: boolean,
  amounts?: bigint[],
): Promise<Hex> {
  const call: SafeCall =
    negRisk && amounts && amounts.length > 0
      ? {
          to: NEG_RISK_ADAPTER,
          data: encodeFunctionData({
            abi: NEG_RISK_ADAPTER_ABI,
            functionName: "redeemPositions",
            args: [conditionId, amounts],
          }),
        }
      : {
          to: CONDITIONAL_TOKENS,
          data: encodeFunctionData({
            abi: CTF_ABI,
            functionName: "redeemPositions",
            args: [PUSD, ZERO_BYTES32, conditionId, indexSets],
          }),
        };
  return executeSafeBatchViaRelayer(walletId, eoaAddress, safeAddress, [call], "Redeem winning shares");
}

/** Builds Circle Stellar CCTP Forwarding hookData: 24-byte "cctp-forward" tag + UTF-8 Stellar G... address. */
export function buildStellarForwardHookData(stellarAddress: string): Hex {
  const tag = Buffer.alloc(24);
  Buffer.from("cctp-forward", "utf8").copy(tag, 0);
  const recipientBytes = Buffer.from(stellarAddress, "utf8");
  return ("0x" + Buffer.concat([tag, recipientBytes]).toString("hex")) as Hex;
}

/** Decodes STELLAR_CCTP_FORWARDER C... Soroban contract address into 32-byte bytes32 hex. */
export function stellarForwarderBytes32(): Hex {
  const raw = StrKey.decodeContract(STELLAR_CCTP_FORWARDER);
  return ("0x" + Buffer.from(raw).toString("hex")) as Hex;
}

/**
 * Executes Polygon -> Stellar CCTP V2 Fast Transfer (minFinalityThreshold: 1000, maxFee: 0)
 * from the user's Safe via Polymarket Relayer first (if allowed), with direct Safe execution via Privy EOA fallback.
 */
export async function executePolygonCctpBurn(
  walletId: string,
  eoaAddress: Address,
  safeAddress: Address,
  amountRaw: bigint,
  stellarAddress: string,
): Promise<Hex> {
  const forwarder32 = stellarForwarderBytes32();
  const hookData = buildStellarForwardHookData(stellarAddress);
  const calls: SafeCall[] = [];
  const allowance = await polygonClient().readContract({
    address: NATIVE_USDC,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [safeAddress, CCTP_TOKEN_MESSENGER_V2],
  });
  if (allowance < amountRaw) {
    calls.push({
      to: NATIVE_USDC,
      data: encodeFunctionData({
        abi: ERC20_ABI,
        functionName: "approve",
        args: [CCTP_TOKEN_MESSENGER_V2, MAX_UINT256],
      }),
    });
  }
  calls.push({
    to: CCTP_TOKEN_MESSENGER_V2,
    data: encodeFunctionData({
      abi: TOKEN_MESSENGER_V2_ABI,
      functionName: "depositForBurnWithHook",
      args: [
        amountRaw,
        STELLAR_CCTP_DOMAIN,
        forwarder32,
        NATIVE_USDC,
        forwarder32,
        0n,
        1000,
        hookData,
      ],
    }),
  });

  // Try gasless Safe execution via Polymarket Relayer first.
  try {
    return await executeSafeBatchViaRelayer(
      walletId,
      eoaAddress,
      safeAddress,
      calls,
      "Circle CCTP V2 Fast Transfer to Stellar",
    );
  } catch {
    // Relayer only sponsors allowlisted Polymarket contracts; execute directly via Safe.execTransaction from EOA.
    const packed = encodeMultiSend(calls);
    const client = polygonClient();
    const safeNonce = await client.readContract({
      address: safeAddress,
      abi: SAFE_ABI,
      functionName: "nonce",
    });
    const typedData = {
      types: {
        EIP712Domain: [
          { name: "chainId", type: "uint256" },
          { name: "verifyingContract", type: "address" },
        ],
        SafeTx: [
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "data", type: "bytes" },
          { name: "operation", type: "uint8" },
          { name: "safeTxGas", type: "uint256" },
          { name: "baseGas", type: "uint256" },
          { name: "gasPrice", type: "uint256" },
          { name: "gasToken", type: "address" },
          { name: "refundReceiver", type: "address" },
          { name: "nonce", type: "uint256" },
        ],
      },
      primaryType: "SafeTx",
      domain: {
        chainId: POLYGON_CHAIN_ID,
        verifyingContract: safeAddress,
      },
      message: {
        to: packed.to,
        value: packed.value,
        data: packed.data,
        operation: packed.operation,
        safeTxGas: "0",
        baseGas: "0",
        gasPrice: "0",
        gasToken: zeroAddress,
        refundReceiver: zeroAddress,
        nonce: safeNonce.toString(),
      },
    };
    const sig = await privySignTypedData(walletId, typedData);
    const execData = encodeFunctionData({
      abi: SAFE_ABI,
      functionName: "execTransaction",
      args: [
        packed.to,
        BigInt(packed.value),
        packed.data,
        packed.operation,
        0n,
        0n,
        0n,
        zeroAddress,
        zeroAddress,
        sig,
      ],
    });
    const txHash = await privySendTransaction(walletId, { to: safeAddress, data: execData });
    await client.waitForTransactionReceipt({ hash: txHash, timeout: 60_000 });
    return txHash;
  }
}
