// Receive into Stellar from other networks with NEAR Intents' 1Click API (the same solver network
// Allbridge routes through, called directly). Quote -> one-time deposit address on the source
// network -> the user sends there from any wallet or exchange -> solvers deliver USDC or XLM to the
// Stellar address.
//
// No address on the source network is asked for. A deposit that can't be delivered is refunded
// into the NEAR Intents account of the recipient's own Stellar key (refundType INTENTS, account =
// hex of the ed25519 public key; the Intents verifier accepts Stellar SEP-53 signatures for it), not
// back to the sending address, which for an exchange deposit is the exchange's hot wallet.
//
//   GET  /bridge/in/networks                    source networks + tokens (1Click token list)
//   POST /bridge/in/quote { originAsset, amount, dest, recipient, commit? }
//        commit false: an estimate; true: a real quote with a deposit address
//   GET  /bridge/in/status?depositAddress=&memo=
//   POST /bridge/in/submit { depositAddress, txHash, memo? }   (speeds up detection)

import { withCache } from "@seidar/cache";

const ONECLICK = "https://1click.chaindefuser.com/v0";
const SLIPPAGE_BPS = 100;
const DEADLINE_MS = 60 * 60_000;

// Source networks shown, in order. EVM entries carry the chain id for "send with browser wallet".
export const IN_NETWORKS: { id: string; name: string; logo: string; evmChainId?: string }[] = [
  { id: "eth", name: "Ethereum", logo: "ethereum", evmChainId: "0x1" },
  { id: "base", name: "Base", logo: "base", evmChainId: "0x2105" },
  { id: "arb", name: "Arbitrum", logo: "arbitrum", evmChainId: "0xa4b1" },
  { id: "sol", name: "Solana", logo: "solana" },
  { id: "bsc", name: "BNB Chain", logo: "bsc", evmChainId: "0x38" },
  { id: "pol", name: "Polygon", logo: "polygon", evmChainId: "0x89" },
  { id: "op", name: "OP Mainnet", logo: "optimism", evmChainId: "0xa" },
  { id: "avax", name: "Avalanche", logo: "avalanche", evmChainId: "0xa86a" },
  { id: "btc", name: "Bitcoin", logo: "bitcoin" },
  { id: "tron", name: "Tron", logo: "tron" },
  { id: "xrp", name: "XRP Ledger", logo: "ripple" },
  { id: "ton", name: "TON", logo: "ton" },
  { id: "doge", name: "Dogecoin", logo: "dogecoin" },
  { id: "ltc", name: "Litecoin", logo: "litecoin" },
  { id: "sui", name: "Sui", logo: "sui" },
  { id: "aptos", name: "Aptos", logo: "aptos" },
  { id: "near", name: "NEAR", logo: "near" },
  { id: "gnosis", name: "Gnosis", logo: "gnosis", evmChainId: "0x64" },
];

export type OneClickToken = {
  assetId: string;
  decimals: number;
  blockchain: string;
  symbol: string;
  price?: number;
  contractAddress?: string;
};

export async function fetchOneClickTokens(): Promise<OneClickToken[]> {
  const r = await withCache("intents:tokens", 10 * 60_000, async () => {
    const res = await fetch(`${ONECLICK}/tokens`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`NEAR Intents answered ${res.status}`);
    return (await res.json()) as OneClickToken[];
  }, { swr: true });
  return r.value ?? [];
}

const tokens = fetchOneClickTokens;

const RANK = ["USDC", "USDT", "ETH", "SOL", "BTC", "BNB", "POL", "AVAX", "XRP", "TRX", "TON", "DOGE", "LTC", "SUI", "APT", "NEAR", "xDAI"];
const rank = (s: string) => {
  const i = RANK.indexOf(s);
  return i < 0 ? RANK.length : i;
};

export async function inNetworks() {
  const all = await tokens();
  const networks = IN_NETWORKS.map((n) => ({
    id: n.id,
    name: n.name,
    logo: `https://icons.llamao.fi/icons/chains/rsz_${n.logo}.jpg`,
    evmChainId: n.evmChainId ?? null,
    tokens: all
      .filter((t) => t.blockchain === n.id && !/deprecated/i.test(t.symbol))
      .sort((a, b) => rank(a.symbol) - rank(b.symbol) || a.symbol.localeCompare(b.symbol))
      .map((t) => ({ symbol: t.symbol, assetId: t.assetId, decimals: t.decimals, price: t.price ?? null, contract: t.contractAddress ?? null })),
  })).filter((n) => n.tokens.length > 0);
  return { ok: true, networks };
}

/** Decimal string -> base units for `decimals` (truncated). */
function toBase(amount: string, decimals: number): string | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(amount ?? "").trim());
  if (!m) return null;
  const frac = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  const v = BigInt(m[1] + frac);
  return v > 0n ? v.toString() : null;
}

/** NEAR Intents account of a Stellar key: the implicit account, hex of the ed25519 public key. */
async function intentsAccountOf(stellar: string): Promise<string> {
  const sdk = await import("@stellar/stellar-sdk");
  return Buffer.from(sdk.StrKey.decodeEd25519PublicKey(stellar)).toString("hex");
}

type QuoteBody = { originAsset?: string; amount?: string; dest?: string; recipient?: string; commit?: boolean };

/** Map raw 1Click / solver errors (long asset URIs, trustline traces) to concise user-facing guidance. */
export function friendlyInQuoteError(raw: string, destSymbol = "USDC"): string {
  const s = String(raw ?? "").trim();
  if (/trustline/i.test(s)) {
    return `Your wallet needs a ${destSymbol} trustline before ${destSymbol} can arrive.`;
  }
  if (/no liquidity|insufficient liquidity|failed to get quote/i.test(s)) {
    return "No liquidity available for this pair or amount right now. Try USDC or a different amount.";
  }
  if (/too low|minimum|below min/i.test(s)) {
    return "Amount is below the minimum for this route.";
  }
  if (/too high|maximum|exceeds/i.test(s)) {
    return "Amount is above the maximum available for this route right now.";
  }
  if (/not available|unsupported|not found/i.test(s)) {
    return "This route isn't available right now.";
  }
  const cleaned = s
    .replace(/\bBlockchain:\s*\S+/gi, "")
    .replace(/\bAsset\s*ID:\s*\S+/gi, "")
    .replace(/\bnep\d+:\S+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned ? cleaned.slice(0, 140) : "Couldn't get a quote for this amount.";
}

export async function inQuote(b: QuoteBody) {
  try {
    const recipient = String(b?.recipient ?? "");
    if (!/^G[A-Z2-7]{55}$/.test(recipient)) return { ok: false, error: "A Stellar address is required." };
    const all = await tokens();
    const origin = all.find((t) => t.assetId === b?.originAsset && t.blockchain !== "stellar");
    const dest = all.find((t) => t.blockchain === "stellar" && t.symbol === (b?.dest === "XLM" ? "XLM" : "USDC"));
    if (!origin || !dest) return { ok: false, error: "This route isn't supported." };
    const amount = toBase(String(b?.amount ?? ""), origin.decimals);
    if (!amount) return { ok: false, error: "Enter an amount." };
    const body = {
      dry: !b.commit,
      swapType: "EXACT_INPUT",
      slippageTolerance: SLIPPAGE_BPS,
      originAsset: origin.assetId,
      depositType: "ORIGIN_CHAIN",
      destinationAsset: dest.assetId,
      amount,
      refundTo: await intentsAccountOf(recipient),
      refundType: "INTENTS",
      recipient,
      recipientType: "DESTINATION_CHAIN",
      deadline: new Date(Date.now() + DEADLINE_MS).toISOString(),
    };
    const res = await fetch(`${ONECLICK}/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const j = (await res.json().catch(() => null)) as { quote?: Record<string, unknown>; message?: string } | null;
    if (!res.ok || !j?.quote) {
      const msg = String(j?.message ?? `NEAR Intents answered ${res.status}`);
      return { ok: false, error: friendlyInQuoteError(msg, dest.symbol) };
    }
    const q = j.quote;
    return {
      ok: true,
      quote: {
        amountIn: String(q.amountInFormatted ?? b.amount),
        amountInUsd: q.amountInUsd ?? null,
        amountOut: String(q.amountOutFormatted ?? ""),
        amountOutUsd: q.amountOutUsd ?? null,
        minAmountOut: q.minAmountOut != null ? (Number(q.minAmountOut) / 10 ** dest.decimals).toString() : null,
        timeEstimate: Number(q.timeEstimate ?? 0),
        depositAddress: (q.depositAddress as string | undefined) ?? null,
        depositMemo: (q.depositMemo as string | undefined) ?? null,
        deadline: (q.deadline as string | undefined) ?? null,
        amountInBase: amount,
        dest: dest.symbol,
      },
    };
  } catch (e) {
    return { ok: false, error: friendlyInQuoteError(e instanceof Error ? e.message : String(e)) };
  }
}

export async function inStatus(depositAddress: string, memo?: string) {
  if (!depositAddress) return { ok: false, error: "depositAddress required" };
  try {
    const qs = new URLSearchParams({ depositAddress, ...(memo ? { depositMemo: memo } : {}) });
    const res = await fetch(`${ONECLICK}/status?${qs}`, { signal: AbortSignal.timeout(15_000) });
    const j = (await res.json().catch(() => null)) as { status?: string; swapDetails?: { destinationChainTxHashes?: { hash?: string }[]; refundedAmountFormatted?: string } } | null;
    if (!res.ok) return { ok: true, status: "PENDING_DEPOSIT" };
    return {
      ok: true,
      // PENDING_DEPOSIT | KNOWN_DEPOSIT_TX | PROCESSING | SUCCESS | INCOMPLETE_DEPOSIT | REFUNDED | FAILED
      status: j?.status ?? "PENDING_DEPOSIT",
      deliveredTx: j?.swapDetails?.destinationChainTxHashes?.[0]?.hash ?? null,
      refunded: j?.swapDetails?.refundedAmountFormatted ?? null,
    };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
}

/** Pick the preferred destination token on a 1Click chain for outbound Stellar USDC sends. */
const OUT_DEST_PREF = ["USDC", "USDT", "BTC", "ETH", "SOL", "BNB", "XRP", "TRX", "TON", "DOGE", "LTC", "SUI", "APT", "NEAR", "xDAI", "POL", "AVAX"];
export function pickOneClickDestToken(all: OneClickToken[], chainId: string, preferredSym?: string): OneClickToken | null {
  const onChain = all.filter((t) => t.blockchain === chainId && !/deprecated/i.test(t.symbol));
  if (!onChain.length) return null;
  if (preferredSym) {
    const exact = onChain.find((t) => t.symbol.toUpperCase() === preferredSym.toUpperCase());
    if (exact) return exact;
  }
  for (const sym of OUT_DEST_PREF) {
    const found = onChain.find((t) => t.symbol.toUpperCase() === sym.toUpperCase());
    if (found) return found;
  }
  return onChain[0];
}

const DRY_RECIPIENT_BY_CHAIN: Record<string, string> = {
  eth: "0x1111111111111111111111111111111111111111",
  base: "0x1111111111111111111111111111111111111111",
  arb: "0x1111111111111111111111111111111111111111",
  bsc: "0x1111111111111111111111111111111111111111",
  pol: "0x1111111111111111111111111111111111111111",
  op: "0x1111111111111111111111111111111111111111",
  avax: "0x1111111111111111111111111111111111111111",
  gnosis: "0x1111111111111111111111111111111111111111",
  sol: "11111111111111111111111111111111",
  btc: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
  tron: "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL",
  xrp: "rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe",
  ton: "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c",
  doge: "D7Y55r6hNkcqDTvFW8G6zS7G2L4E3J9W1A",
  ltc: "ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9",
  sui: "0x0000000000000000000000000000000000000000000000000000000000000001",
  aptos: "0x0000000000000000000000000000000000000000000000000000000000000001",
  near: "intents.near",
};

const DRY_REFUND_INTENTS = "0000000000000000000000000000000000000000000000000000000000000001";

/** Outbound quote from Stellar USDC to any 1Click destination chain using `depositMode: "MEMO"`. */
export async function intentsOutQuote(b: {
  intentsChain: string;
  amount: string;
  destSymbol?: string;
  recipient?: string;
  fromStellar?: string;
  commit?: boolean;
}) {
  const all = await fetchOneClickTokens();
  const origin = all.find((t) => t.blockchain === "stellar" && t.symbol === "USDC");
  const dest = pickOneClickDestToken(all, b.intentsChain, b.destSymbol);
  if (!origin || !dest) throw new Error("NEAR Intents doesn't support this destination right now.");
  const amount = toBase(b.amount, origin.decimals);
  if (!amount) throw new Error("Enter an amount.");

  const commit = Boolean(b.commit);
  const recipient = b.recipient?.trim() || (!commit ? DRY_RECIPIENT_BY_CHAIN[b.intentsChain] : "");
  if (!recipient) throw new Error("Enter a recipient address.");
  const refundTo =
    b.fromStellar && /^G[A-Z2-7]{55}$/.test(b.fromStellar)
      ? await intentsAccountOf(b.fromStellar)
      : DRY_REFUND_INTENTS;

  const body = {
    dry: !commit,
    depositMode: "MEMO",
    swapType: "EXACT_INPUT",
    slippageTolerance: SLIPPAGE_BPS,
    originAsset: origin.assetId,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: dest.assetId,
    amount,
    refundTo,
    refundType: "INTENTS",
    recipient,
    recipientType: "DESTINATION_CHAIN",
    deadline: new Date(Date.now() + DEADLINE_MS).toISOString(),
  };

  const res = await fetch(`${ONECLICK}/quote`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const j = (await res.json().catch(() => null)) as { quote?: Record<string, unknown>; message?: string } | null;
  if (!res.ok || !j?.quote) {
    throw new Error(friendlyInQuoteError(String(j?.message ?? `NEAR Intents answered ${res.status}`), dest.symbol));
  }
  const q = j.quote;
  const amountOut = String(q.amountOutFormatted ?? "");
  const minAmountOut =
    q.minAmountOut != null ? (Number(q.minAmountOut) / 10 ** dest.decimals).toString() : amountOut;
  return {
    destSymbol: dest.symbol,
    amountIn: String(q.amountInFormatted ?? b.amount),
    amountInUsd: q.amountInUsd != null ? String(q.amountInUsd) : null,
    amountOut,
    amountOutUsd: q.amountOutUsd != null ? String(q.amountOutUsd) : null,
    minAmountOut,
    timeEstimate: Number(q.timeEstimate ?? 45) || 45,
    depositAddress: (q.depositAddress as string | undefined) ?? null,
    depositMemo: (q.depositMemo as string | undefined) ?? null,
    deadline: (q.deadline as string | undefined) ?? null,
  };
}

export async function inSubmit(b: { depositAddress?: string; txHash?: string; memo?: string }) {
  if (!b?.depositAddress || !b?.txHash) return { ok: false, error: "depositAddress and txHash required" };
  const res = await fetch(`${ONECLICK}/deposit/submit`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ depositAddress: b.depositAddress, txHash: b.txHash, ...(b.memo ? { memo: b.memo } : {}) }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return { ok: !!res?.ok };
}
