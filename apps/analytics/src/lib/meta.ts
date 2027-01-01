// Display metadata for the labels the API records (analytics.ts TX_KINDS / TX_PROTOCOLS).

export const KINDS: Record<string, { label: string; color: string }> = {
  swap: { label: "Swaps", color: "#5C84FF" },
  lending: { label: "Lend & Borrow", color: "#37AE7F" },
  vault: { label: "Vaults", color: "#8DE8FF" },
  liquidity: { label: "Liquidity", color: "#D48655" },
  perps: { label: "Perps", color: "#E85B5B" },
  bridge: { label: "Bridge", color: "#AEBFFF" },
  predict: { label: "Predict", color: "#C084FC" },
  claim: { label: "Reward claims", color: "#6EE7B7" },
  send: { label: "Transfers", color: "#8E8E93" },
  trustline: { label: "Trustlines", color: "#636366" },
  other: { label: "Other", color: "#48484A" },
};

export const kindMeta = (k: string) => KINDS[k] ?? { label: k, color: "#636366" };

export type ProtocolInfo = { id: string; name: string; logo: string; category: string; url: string; color: string };

export const PROTOCOLS: ProtocolInfo[] = [
  { id: "soroswap", name: "Soroswap", logo: "/protocols/soroswap.png", category: "DEX · Aggregator", url: "https://soroswap.finance", color: "#5C84FF" },
  { id: "blend", name: "Blend", logo: "/protocols/blend.png", category: "Lending", url: "https://blend.capital", color: "#37AE7F" },
  { id: "xoxno", name: "XOXNO", logo: "/protocols/xoxno.png", category: "Lending · Aggregator", url: "https://xoxno.com", color: "#8DE8FF" },
  { id: "precept", name: "Templar Precept", logo: "/protocols/precept.svg", category: "Lending", url: "https://templarprotocol.org", color: "#6EE7B7" },
  { id: "aquarius", name: "Aquarius", logo: "/protocols/aqua.png", category: "DEX · CLMM", url: "https://aqua.network", color: "#7C8BFF" },
  { id: "phoenix", name: "Phoenix", logo: "/protocols/phoenix.png", category: "DEX", url: "https://phoenix-hub.io", color: "#D48655" },
  { id: "sushi", name: "SushiSwap", logo: "/protocols/sushi.png", category: "DEX · V3", url: "https://sushi.com", color: "#F472B6" },
  { id: "comet", name: "Comet", logo: "/protocols/comet.svg", category: "DEX", url: "https://cometdex.io", color: "#AEBFFF" },
  { id: "curve", name: "Curve", logo: "/protocols/curve.png", category: "DEX · Stables", url: "https://curve.fi", color: "#F59E0B" },
  { id: "defindex", name: "DeFindex", logo: "/protocols/defindex.svg", category: "Vaults", url: "https://defindex.io", color: "#38BDF8" },
  { id: "upshift", name: "Upshift", logo: "/protocols/upshift.png", category: "Vaults", url: "https://upshift.finance", color: "#A78BFA" },
  { id: "sentora", name: "Sentora", logo: "/protocols/sentora.png", category: "Vaults", url: "https://sentora.com", color: "#2DD4BF" },
  { id: "zenex", name: "Zenex", logo: "/protocols/zenex.png", category: "Perps", url: "https://zenex.trade", color: "#E85B5B" },
  { id: "allbridge", name: "Allbridge Core", logo: "/protocols/allbridge.png", category: "Bridge", url: "https://allbridge.io", color: "#818CF8" },
  { id: "cctp", name: "Circle CCTP", logo: "/protocols/stellar.png", category: "Bridge", url: "https://circle.com", color: "#60A5FA" },
  { id: "near-intents", name: "NEAR Intents", logo: "/protocols/allbridge.png", category: "Bridge", url: "https://near.org", color: "#34D399" },
  { id: "layerzero", name: "LayerZero", logo: "/protocols/stellar.png", category: "Bridge", url: "https://layerzero.network", color: "#C4B5FD" },
  { id: "polymarket", name: "Polymarket", logo: "/assets/favicon.png", category: "Predict", url: "https://polymarket.com", color: "#C084FC" },
  { id: "stellar", name: "Stellar", logo: "/protocols/stellar.png", category: "Native", url: "https://stellar.org", color: "#8E8E93" },
];

export const protocolMeta = (id: string): ProtocolInfo =>
  PROTOCOLS.find((p) => p.id === id) ?? {
    id,
    name: id === "other" ? "Other" : id,
    logo: "/assets/favicon.png",
    category: "",
    url: "",
    color: "#5E5E63",
  };
