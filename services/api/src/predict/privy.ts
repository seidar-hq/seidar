/**
 * Privy Server Wallets REST client for hardware-isolated Polygon EOA signers.
 * One deterministic wallet per Stellar address via privy-idempotency-key.
 */

import { POLYGON_CHAIN_ID, PRIVY_API } from "./constants.js";

function privyAuthHeaders(): Record<string, string> {
  const appId = (process.env.PRIVY_APP_ID ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "").trim();
  const appSecret = (process.env.PRIVY_APP_SECRET ?? "").trim();
  if (!appId || !appSecret) throw new Error("Privy credentials are not configured on the API server.");
  const basic = Buffer.from(`${appId}:${appSecret}`).toString("base64");
  return {
    Authorization: `Basic ${basic}`,
    "privy-app-id": appId,
    "content-type": "application/json",
  };
}

async function privyFetch<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...privyAuthHeaders(),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.idempotencyKey) headers["privy-idempotency-key"] = init.idempotencyKey;
  const res = await fetch(`${PRIVY_API}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Privy ${path} ${res.status}: ${text.slice(0, 200)}`);
  }
  return JSON.parse(text) as T;
}

export type PrivyWallet = {
  id: string;
  address: `0x${string}`;
  chain_type: string;
  policy_ids?: string[];
};

/**
 * Attempts to create a Privy allowlist policy locking EIP-155 execution.
 * Returns null gracefully if the current Privy tier restricts policy creation via REST.
 */
export async function createPredictPolicy(stellarAddress: string): Promise<string | null> {
  try {
    const out = await privyFetch<{ id?: string }>("/policies", {
      method: "POST",
      idempotencyKey: `seidar-policy-${stellarAddress}`,
      body: JSON.stringify({
        version: "1.0",
        name: `Seidar Predict ${stellarAddress.slice(0, 6)}`,
        chain_type: "ethereum",
        rules: [
          {
            name: "Allow Polygon mainnet signing",
            method: "eth_signTypedData_v4",
            conditions: [],
            action: "ALLOW",
          },
          {
            name: "Allow Polygon Safe execution & CCTP burn",
            method: "eth_sendTransaction",
            conditions: [
              {
                field_source: "ethereum_transaction",
                field: "chain_id",
                operator: "eq",
                value: String(POLYGON_CHAIN_ID),
              },
            ],
            action: "ALLOW",
          },
        ],
      }),
    });
    return out.id ?? null;
  } catch {
    return null;
  }
}

/** Creates (or returns idempotently) the embedded Polygon EOA wallet for `stellarAddress`. */
export async function createPrivyWallet(stellarAddress: string, policyId?: string | null): Promise<PrivyWallet> {
  const body: Record<string, unknown> = { chain_type: "ethereum" };
  if (policyId) body.policy_ids = [policyId];
  return privyFetch<PrivyWallet>("/wallets", {
    method: "POST",
    idempotencyKey: `seidar-predict-${stellarAddress}`,
    body: JSON.stringify(body),
  });
}

export async function privySignTypedData(walletId: string, typedData: Record<string, unknown>): Promise<`0x${string}`> {
  const out = await privyFetch<{ data?: { signature?: string }; signature?: string }>(`/wallets/${walletId}/rpc`, {
    method: "POST",
    body: JSON.stringify({
      method: "eth_signTypedData_v4",
      params: { typed_data: typedData },
    }),
  });
  const sig = out.data?.signature ?? out.signature;
  if (!sig || !sig.startsWith("0x")) throw new Error("Privy did not return a typed-data signature.");
  return sig as `0x${string}`;
}

export async function privySignMessage(walletId: string, message: string): Promise<`0x${string}`> {
  const out = await privyFetch<{ data?: { signature?: string }; signature?: string }>(`/wallets/${walletId}/rpc`, {
    method: "POST",
    body: JSON.stringify({
      method: "personal_sign",
      params: { message, encoding: "utf-8" },
    }),
  });
  const sig = out.data?.signature ?? out.signature;
  if (!sig || !sig.startsWith("0x")) throw new Error("Privy did not return a personal_sign signature.");
  return sig as `0x${string}`;
}

export async function privySendTransaction(
  walletId: string,
  tx: { to: `0x${string}`; data?: `0x${string}`; value?: string; gas_limit?: string },
): Promise<`0x${string}`> {
  const out = await privyFetch<{ data?: { hash?: string }; hash?: string }>(`/wallets/${walletId}/rpc`, {
    method: "POST",
    body: JSON.stringify({
      method: "eth_sendTransaction",
      caip2: `eip155:${POLYGON_CHAIN_ID}`,
      params: {
        transaction: {
          to: tx.to,
          data: tx.data ?? "0x",
          value: tx.value ?? "0x0",
          chain_id: POLYGON_CHAIN_ID,
          ...(tx.gas_limit ? { gas_limit: tx.gas_limit } : {}),
        },
      },
    }),
  });
  const hash = out.data?.hash ?? out.hash;
  if (!hash || !hash.startsWith("0x")) throw new Error("Privy did not return a transaction hash.");
  return hash as `0x${string}`;
}
