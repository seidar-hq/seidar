// Send USDC out of Stellar with Circle CCTP V2 (burn on Stellar, Circle mints native USDC on the
// destination). Stellar is CCTP domain 27 (Standard transfers only, ~5 s attestation). The burn
// carries Circle's Forwarding Service hook, so Circle also broadcasts the mint on the destination:
// the user needs no gas or wallet there. Circle's forwarding fee is taken out of the amount sent.
// The protocol fee for Standard transfers is 0 (Circle "fees" page).
//
//   GET  /bridge/out/routes                          destinations + live forwarding fees
//   POST /bridge/out/build { from, domain, recipient, amount, step? }
//        -> USDC approve (only when the allowance is short), then deposit_for_burn_with_hook
//   GET  /bridge/out/status?hash=<burn tx hash>       Circle Iris attestation + forwarding state
//
// Sources (checked 2026-11-14): developers.circle.com/cctp (supported chains and domains, Stellar
// contracts, Stellar reference, forwarding service, fees), Iris mainnet fee API answers forwardFee
// for 27 -> each destination below. USDC only: XLM can't go through CCTP.

import { withCache } from "@seidar/cache";
import { withRpc, buildInvoke, sorobanView } from "./rpc.js";
import { horizonUrl, networkPassphrase } from "./net.js";
import { buildSwap } from "./swap.js";

const IRIS = "https://iris-api.circle.com";
const STELLAR_DOMAIN = 27;
const TOKEN_MESSENGER_MINTER = "CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** Standard finality (the only kind Stellar offers as a source). */
const FINALITY_STANDARD = 2000;
/** Forwarding Service hook, v0: "cctp-forward" in 24 bytes, version 0, length 0 (32 bytes). */
const FORWARD_HOOK = "636374702d666f72776172640000000000000000000000000000000000000000";
const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Approvals last ~1 hour of ledgers: long enough to sign the burn that follows. */
const APPROVE_LEDGERS = 720;

export type OutDestination = { domain: number; name: string; chain: string; kind: "evm" | "solana" };
// Domain ids from Circle's supported-chains table; each answered a forwardFee quote from Stellar.
export const DESTINATIONS: OutDestination[] = [
  { domain: 6, name: "Base", chain: "BAS", kind: "evm" },
  { domain: 3, name: "Arbitrum", chain: "ARB", kind: "evm" },
  { domain: 5, name: "Solana", chain: "SOL", kind: "solana" },
  { domain: 0, name: "Ethereum", chain: "ETH", kind: "evm" },
  { domain: 2, name: "OP Mainnet", chain: "OPT", kind: "evm" },
  { domain: 7, name: "Polygon", chain: "POL", kind: "evm" },
  { domain: 1, name: "Avalanche", chain: "AVA", kind: "evm" },
  { domain: 10, name: "Unichain", chain: "UNI", kind: "evm" },
  { domain: 11, name: "Linea", chain: "LIN", kind: "evm" },
];

type FeeRow = { finalityThreshold: number; minimumFee: number; forwardFee?: { low: number; med: number; high: number } };

/** Circle's live fees for Stellar -> domain, forwarding included. Amounts in USDC (6-decimal ints). */
async function fees(domain: number): Promise<{ minimumBps: number; forward: { low: number; med: number; high: number } }> {
  const r = await withCache(`cctp:fees:${domain}`, 60_000, async () => {
    const res = await fetch(`${IRIS}/v2/burn/USDC/fees/${STELLAR_DOMAIN}/${domain}?forward=true`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Circle fee service answered ${res.status}`);
    return (await res.json()) as FeeRow[];
  });
  const row = (r.value ?? []).find((x) => x.finalityThreshold === FINALITY_STANDARD);
  if (!row?.forwardFee) throw new Error("Circle isn't quoting this route right now.");
  return { minimumBps: Number(row.minimumFee) || 0, forward: row.forwardFee };
}

export async function cctpRoutes() {
  const out = await Promise.all(
    DESTINATIONS.map(async (d) => {
      try {
        const f = await fees(d.domain);
        return { ...d, feeUsdc: f.forward.high / 1e6 };
      } catch {
        return null;
      }
    }),
  );
  return { ok: true, token: "USDC", routes: out.filter((x): x is NonNullable<typeof x> => !!x) };
}

const isEvm = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);
const isSolana = (v: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);

/** The 32-byte mint recipient: an EVM address left-padded; on Solana the owner's USDC token account. */
async function mintRecipient(d: OutDestination, recipient: string): Promise<Buffer> {
  if (d.kind === "evm") {
    if (!isEvm(recipient)) throw new Error(`Enter a valid ${d.name} address (0x…).`);
    return Buffer.concat([Buffer.alloc(12), Buffer.from(recipient.slice(2), "hex")]);
  }
  if (!isSolana(recipient)) throw new Error("Enter a valid Solana address.");
  const web3 = await import("@solana/web3.js");
  const spl = await import("@solana/spl-token");
  // Circle: on Solana the mint recipient must be the recipient's USDC associated token account.
  const ata = spl.getAssociatedTokenAddressSync(new web3.PublicKey(SOLANA_USDC_MINT), new web3.PublicKey(recipient), true);
  return Buffer.from(ata.toBytes());
}

/** Decimal USDC -> Stellar units (7 decimals), truncated to 6 decimals (CCTP burns 6). */
function toStellarUnits(amount: string): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) throw new Error("Enter an amount.");
  const frac = (m[2] ?? "").slice(0, 6).padEnd(6, "0");
  return (BigInt(m[1]) * 1_000_000n + BigInt(frac)) * 10n;
}

/** Truncate Stellar 7-decimal USDC balance delta to a 6-decimal CCTP-compatible unit multiple. */
export function computeSwappedBurnUnits(deltaUnits: bigint): bigint {
  if (deltaUnits <= 0n) return 0n;
  return (deltaUnits / 10n) * 10n;
}

function formatUnits7(units: bigint): string {
  const whole = units / 10_000_000n;
  const frac = (units % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

async function readUsdcTrustline(account: string): Promise<boolean> {
  const r = await fetch(`${horizonUrl()}/accounts/${account}`, { signal: AbortSignal.timeout(10_000) });
  if (r.status === 404) throw new Error("Fund this Stellar wallet with XLM first.");
  if (!r.ok) throw new Error(`Horizon answered ${r.status}`);
  const j = (await r.json()) as { balances?: { asset_type?: string; asset_code?: string; asset_issuer?: string }[] };
  return (j.balances ?? []).some((x) => x.asset_type !== "native" && x.asset_code === "USDC" && x.asset_issuer === USDC_ISSUER);
}

type BuildBody = {
  from?: string;
  domain?: number;
  recipient?: string;
  amount?: string;
  swapQuote?: unknown;
  step?: "trustline" | "swap" | "approve" | "burn";
  usdcBefore?: string;
};

export async function cctpBuild(b: BuildBody) {
  try {
    const from = String(b?.from ?? "");
    if (!/^G[A-Z2-7]{55}$/.test(from)) return { ok: false, error: "Connect a Stellar wallet." };
    const d = DESTINATIONS.find((x) => x.domain === Number(b?.domain));
    if (!d) return { ok: false, error: "This network isn't supported." };
    const recipient = String(b?.recipient ?? "").trim();
    const recipient32 = await mintRecipient(d, recipient);
    const f = await fees(d.domain);

    const sdk = await import("@stellar/stellar-sdk");
    const usdc = new sdk.Asset("USDC", USDC_ISSUER).contractId(networkPassphrase());
    const addr = (v: string) => sdk.Address.fromString(v).toScVal();
    const i128 = (v: bigint) => sdk.nativeToScVal(v, { type: "i128" });

    const maxFeeFor = (units: bigint) => {
      const bpsFee6 = BigInt(Math.ceil((Number(units / 10n) * f.minimumBps) / 10_000));
      return (BigInt(f.forward.high) + bpsFee6) * 10n;
    };
    const sacUsdcBalance = async (): Promise<bigint> => {
      try {
        return BigInt(String((await sorobanView(usdc, "balance", [addr(from)])) ?? 0));
      } catch {
        return 0n;
      }
    };

    // Chained step 0 / 1: ensure USDC trustline and execute swap -> USDC before CCTP approve & burn.
    if (b.swapQuote && (!b.step || b.step === "swap")) {
      const estUnits = toStellarUnits(String(b?.amount ?? "0"));
      if (estUnits <= 0n) return { ok: false, error: "Enter an amount." };
      const estFee = maxFeeFor(estUnits);
      if (estFee >= estUnits) {
        return { ok: false, error: `Send more than ${(Number(estFee) / 1e7).toFixed(2)} USDC: Circle's fee for ${d.name} is about that much.` };
      }

      if (!b.step) {
        const hasTrust = await readUsdcTrustline(from);
        if (!hasTrust) {
          const server = new sdk.Horizon.Server(horizonUrl());
          const source = await server.loadAccount(from);
          const baseFee = await server.fetchBaseFee().catch(() => 100);
          const xdr = new sdk.TransactionBuilder(source, { fee: String(Math.max(baseFee, 100)), networkPassphrase: networkPassphrase() })
            .addOperation(sdk.Operation.changeTrust({ asset: new sdk.Asset("USDC", USDC_ISSUER) }))
            .setTimeout(180)
            .build()
            .toXDR();
          return {
            ok: true,
            xdr,
            label: "Add USDC trustline for swap & send",
            next: { from, domain: d.domain, recipient, amount: b.amount, swapQuote: b.swapQuote, step: "swap", usdcBefore: "0" },
          };
        }
      }

      const usdcBefore = b.usdcBefore ?? (await sacUsdcBalance()).toString();
      const swapRes = await buildSwap({ quote: b.swapQuote, from, signer: from });
      if (!swapRes.body?.ok || !("xdr" in swapRes.body) || !swapRes.body.xdr) {
        return { ok: false, error: ("error" in swapRes.body && swapRes.body.error) || "Could not build the swap transaction." };
      }
      return {
        ok: true,
        xdr: swapRes.body.xdr,
        label: "Swap token to USDC",
        next: { from, domain: d.domain, recipient, amount: b.amount, step: "approve", usdcBefore },
      };
    }

    // Resolve final burn units: measure actual delta received from the swap when chained.
    let amount: bigint;
    if (b.step === "approve" && b.usdcBefore != null) {
      const afterUnits = await sacUsdcBalance();
      let burnUnits = computeSwappedBurnUnits(afterUnits - BigInt(b.usdcBefore));
      if (burnUnits <= 0n) {
        const fallback = toStellarUnits(String(b?.amount ?? "0"));
        if (afterUnits >= fallback && fallback > 0n) burnUnits = fallback;
        else return { ok: false, error: "Swap did not deliver USDC yet. Wait a moment and retry." };
      }
      const maxWallet = computeSwappedBurnUnits(afterUnits);
      if (burnUnits > maxWallet) burnUnits = maxWallet;
      amount = burnUnits;
    } else {
      amount = toStellarUnits(String(b?.amount ?? ""));
    }
    if (amount <= 0n) return { ok: false, error: "Enter an amount." };

    const maxFee = maxFeeFor(amount);
    if (maxFee >= amount) {
      return { ok: false, error: `Send more than ${(Number(maxFee) / 1e7).toFixed(2)} USDC: Circle's fee for ${d.name} is about that much.` };
    }

    // Approval step (only if TokenMessengerMinter allowance is below burn amount).
    if (b.step !== "burn") {
      const allowance = BigInt(String((await sorobanView(usdc, "allowance", [addr(from), addr(TOKEN_MESSENGER_MINTER)])) ?? 0));
      if (allowance < amount) {
        const latest = await withRpc((server) => server.getLatestLedger());
        const op = new sdk.Contract(usdc).call("approve", addr(from), addr(TOKEN_MESSENGER_MINTER), i128(amount), sdk.nativeToScVal(latest.sequence + APPROVE_LEDGERS, { type: "u32" }));
        const { xdr } = await buildInvoke({ from, op });
        return {
          ok: true,
          xdr,
          label: "Allow Circle CCTP to move your USDC",
          next: { from, domain: d.domain, recipient, amount: formatUnits7(amount), step: "burn" },
        };
      }
    }

    // Final step: burn USDC on Stellar with Circle Forwarding Service hook.
    const op = new sdk.Contract(TOKEN_MESSENGER_MINTER).call(
      "deposit_for_burn_with_hook",
      addr(from),
      i128(amount),
      sdk.nativeToScVal(d.domain, { type: "u32" }),
      sdk.xdr.ScVal.scvBytes(recipient32),
      addr(usdc),
      sdk.xdr.ScVal.scvBytes(Buffer.alloc(32)),
      i128(maxFee),
      sdk.nativeToScVal(FINALITY_STANDARD, { type: "u32" }),
      sdk.xdr.ScVal.scvBytes(Buffer.from(FORWARD_HOOK, "hex")),
    );
    const { xdr } = await buildInvoke({ from, op });
    const send = Number(amount) / 1e7;
    return {
      ok: true,
      xdr,
      label: `Send ${send} USDC to ${d.name} (Circle CCTP)`,
      next: null,
      quote: { amount: send, maxFee: Number(maxFee) / 1e7, receiveMin: (Number(amount) - Number(maxFee)) / 1e7, destination: d.name },
    };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 220) };
  }
}

/** Circle's view of a burn: attestation status and the forwarded mint on the destination. */
export async function cctpStatus(hash: string) {
  if (!/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, error: "hash required" };
  try {
    const res = await fetch(`${IRIS}/v2/messages/${STELLAR_DOMAIN}?transactionHash=${hash}`, { signal: AbortSignal.timeout(10_000) });
    if (res.status === 404) return { ok: true, status: "pending", forwardState: null };
    if (!res.ok) return { ok: false, error: `Circle answered ${res.status}` };
    const j = (await res.json()) as { messages?: { status?: string; forwardState?: string; forwardTxHash?: string; destinationMintTxHash?: string; delayReason?: string | null }[] };
    const m = j.messages?.[0];
    return {
      ok: true,
      status: m?.status ?? "pending",
      forwardState: m?.forwardState ?? null,
      forwardTxHash: m?.forwardTxHash ?? null,
      mintTxHash: m?.destinationMintTxHash ?? null,
      delayReason: m?.delayReason ?? null,
    };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
}
