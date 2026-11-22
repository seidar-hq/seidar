/**
 * Canonical Polygon PoS (chainId 137) and Stellar Mainnet constants for Seidar Predict.
 */

export const POLYGON_CHAIN_ID = 137;
export const POLYGON_DEFAULT_RPC = "https://polygon-bor-rpc.publicnode.com";
export const STELLAR_CCTP_DOMAIN = 27;
export const POLYGON_CCTP_DOMAIN = 7;

export const GAMMA_API = "https://gamma-api.polymarket.com";
export const CLOB_API = "https://clob.polymarket.com";
export const DATA_API = "https://data-api.polymarket.com";
export const RELAYER_API = "https://relayer-v2.polymarket.com";
export const IRIS_API = "https://iris-api.circle.com";
export const PRIVY_API = "https://api.privy.io/v1";

/** Polygon Mainnet token & Polymarket V2/V1 settlement contracts. */
export const NATIVE_USDC = "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" as const;
export const USDC_E = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174" as const;
export const PUSD = "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB" as const;
export const COLLATERAL_ONRAMP = "0x93070a847efEf7F70739046A929D47a521F5B8ee" as const;
export const COLLATERAL_OFFRAMP = "0x2957922eb93258b93368531d39facca3b4dc5854" as const;
export const CONDITIONAL_TOKENS = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045" as const;
export const CTF_EXCHANGE_V2 = "0xe111180000d2663c0091e4f400237545b87b996b" as const;
export const NEG_RISK_CTF_EXCHANGE_V2 = "0xe2222d279d744050d28e00520010520000310f59" as const;
export const NEG_RISK_ADAPTER = "0xe2222d002000ba0053cef3375333610f64600036" as const;
export const CTF_EXCHANGE_V1 = "0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E" as const;
export const NEG_RISK_CTF_EXCHANGE_V1 = "0xC5d563A36AE78145C45a50134d48A1215220f80a" as const;
export const SAFE_PROXY_FACTORY = "0xaacfeea03eb1561c4e67d661e40682bd20e3541b" as const;
export const MULTI_SEND_CALL_ONLY = "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D" as const;

/** Circle CCTP V2 contracts (Polygon <-> Stellar). */
export const CCTP_TOKEN_MESSENGER_V2 = "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d" as const;
export const STELLAR_CCTP_FORWARDER = "CBZL2IH7F6BIDAA3WBNXYKIXSATJGMSW7K5P5MJ6STX5RXN47TZJDF5T";

/** Clamps builder fee bps to [6, 15] per fee policy (defaults to 10 bps = 0.10%). */
export function predictFeeBps(): number {
  const raw = Number(process.env.PREDICT_FEE_BPS ?? 10);
  if (!Number.isFinite(raw)) return 10;
  return Math.min(15, Math.max(6, Math.round(raw)));
}

export function polygonRpcUrl(): string {
  return (process.env.POLYGON_RPC_URL ?? "").trim() || POLYGON_DEFAULT_RPC;
}

export function pimlicoRpcUrl(): string {
  const key = (process.env.PIMLICO_API_KEY ?? "").trim();
  return key ? `https://api.pimlico.io/v2/${POLYGON_CHAIN_ID}/rpc?apikey=${key}` : "";
}
