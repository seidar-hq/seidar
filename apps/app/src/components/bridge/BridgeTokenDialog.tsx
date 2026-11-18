"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import KeyboardArrowDown from "@mui/icons-material/KeyboardArrowDown";
import GlassDialog, { MODAL } from "@/components/common/GlassDialog";
import TokenLogo from "@/components/common/TokenLogo";
import { SearchIcon } from "@/components/icons/HeaderIcons";
import { chainLogo, type SourceChain, type SourceToken } from "./BridgeForm";

// Source-token picker for the bridge: every token on every supported chain, with chain filters.

const TW = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains";

const EXACT_TOKEN_ICON: Record<string, string> = {
  USDC: "/tokens/usdc.png",
  "USDC.E": "/tokens/usdc.png",
  SUSDC: "/tokens/usdc.png",
  AUSDC: "/tokens/usdc.png",
  LAUSDC: "/tokens/usdc.png",
  MWUSDC: "/tokens/usdc.png",
  GTUSDCP: "/tokens/usdc.png",
  SPARKUSDC: "/tokens/usdc.png",
  STEAKUSDC: "/tokens/usdc.png",
  USDT: "/assets/USDT.svg",
  USDT0: "/tokens/usdt0.png",
  "USD₮0": "/tokens/usdt0.png",
  XLM: "/tokens/xlm.png",
  WETH: "/assets/weth.png",
  ETH: `${TW}/ethereum/info/logo.png`,
  POL: `${TW}/polygon/info/logo.png`,
  MATIC: `${TW}/polygon/info/logo.png`,
  AVAX: `${TW}/avalanchec/info/logo.png`,
  BNB: `${TW}/smartchain/info/logo.png`,
  TRX: `${TW}/tron/info/logo.png`,
  SOL: `${TW}/solana/info/logo.png`,
  SUI: `${TW}/sui/info/logo.png`,
  ARB: `${TW}/arbitrum/info/logo.png`,
  OP: `${TW}/optimism/info/logo.png`,
  BTC: `${TW}/bitcoin/info/logo.png`,
  "BTC(OMNI)": `${TW}/bitcoin/info/logo.png`,
  WBTC: `${TW}/ethereum/assets/0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599/logo.png`,
  CBBTC: `${TW}/ethereum/assets/0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf/logo.png`,
  DAI: `${TW}/ethereum/assets/0x6B175474E89094C44Da98b954EedeAC495271d0F/logo.png`,
  AAVE: `${TW}/ethereum/assets/0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9/logo.png`,
  UNI: `${TW}/ethereum/assets/0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984/logo.png`,
  LINK: `${TW}/ethereum/assets/0x514910771AF9Ca656af840dff83E8264EcF986CA/logo.png`,
  PEPE: `${TW}/ethereum/assets/0x6982508145454Ce325dDbE47a25d4ec3d2311933/logo.png`,
  SHIB: `${TW}/ethereum/assets/0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE/logo.png`,
  WSTETH: `${TW}/ethereum/assets/0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0/logo.png`,
  XRP: `${TW}/ripple/info/logo.png`,
  TON: `${TW}/ton/info/logo.png`,
  DOGE: `${TW}/doge/info/logo.png`,
  LTC: `${TW}/litecoin/info/logo.png`,
  APT: `${TW}/aptos/info/logo.png`,
  NEAR: `${TW}/near/info/logo.png`,
  WNEAR: `${TW}/near/info/logo.png`,
  XDAI: `${TW}/xdai/info/logo.png`,
};

const TW_CHAIN: Record<string, string> = {
  ETH: "ethereum",
  eth: "ethereum",
  POL: "polygon",
  pol: "polygon",
  ARB: "arbitrum",
  arb: "arbitrum",
  AVA: "avalanchec",
  avax: "avalanchec",
  OPT: "optimism",
  op: "optimism",
  BAS: "base",
  base: "base",
  BSC: "smartchain",
  bsc: "smartchain",
  TRX: "tron",
  tron: "tron",
  SOL: "solana",
  sol: "solana",
  SUI: "sui",
  sui: "sui",
  gnosis: "xdai",
};

/** Logo for a non-Stellar network token (local/TrustWallet assets by symbol or contract, then cryptocurrency-icons). */
export const sourceTokenLogo = (symbol: string, chain?: string, contract?: string | null) => {
  const sym = symbol.trim();
  const upper = sym.toUpperCase();
  if (EXACT_TOKEN_ICON[sym]) return EXACT_TOKEN_ICON[sym];
  if (EXACT_TOKEN_ICON[upper]) return EXACT_TOKEN_ICON[upper];
  const bare = upper.replace(/^\$/, "");
  if (EXACT_TOKEN_ICON[bare]) return EXACT_TOKEN_ICON[bare];
  const twChain = chain ? TW_CHAIN[chain] : undefined;
  if (twChain && contract && !/^0x[eE]{40}$/.test(contract) && !/^0x2$/i.test(contract)) {
    return `${TW}/${twChain}/assets/${contract}/logo.png`;
  }
  return `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${bare.toLowerCase()}.png`;
};

/** Token logo with the chain's logo as a small badge. */
export function ChainTokenLogo({ symbol, chain, contract, size = "2.25rem" }: { symbol: string; chain: string; contract?: string | null; size?: string }) {
  return (
    <Box sx={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <TokenLogo code={symbol} src={sourceTokenLogo(symbol, chain, contract)} size={size} />
      <Box
        component="img"
        src={chainLogo(chain)}
        alt=""
        sx={{ position: "absolute", right: "-0.2rem", bottom: "-0.2rem", width: "45%", height: "45%", borderRadius: "50%", border: `0.125rem solid ${MODAL.bg}` }}
      />
    </Box>
  );
}

/** The chip inside the amount box that opens the picker. */
export function TokenChip({ symbol, chain, contract, onClick, stellar }: { symbol: string; chain: string; contract?: string | null; onClick: () => void; stellar?: boolean }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        height: "2.75rem",
        pl: "0.375rem",
        pr: "0.75rem",
        borderRadius: "999rem",
        backgroundColor: "overlay.white08",
        flexShrink: 0,
        "&:hover": { backgroundColor: "overlay.white20" },
      }}
    >
      {stellar ? (
        <Box sx={{ position: "relative", width: "2rem", height: "2rem" }}>
          <TokenLogo code={symbol} issuer={symbol === "USDC" ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" : null} size="2rem" />
          <Box component="img" src={chainLogo("SRB")} alt="" sx={{ position: "absolute", right: "-0.2rem", bottom: "-0.2rem", width: "45%", height: "45%", borderRadius: "50%" }} />
        </Box>
      ) : (
        <ChainTokenLogo symbol={symbol} chain={chain} contract={contract} size="2rem" />
      )}
      <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: "common.black" }}>{symbol}</Typography>
      <KeyboardArrowDown sx={{ fontSize: "1.125rem", color: "grey.200" }} />
    </ButtonBase>
  );
}

export default function BridgeTokenDialog({
  open,
  onClose,
  sources,
  current,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  sources: SourceChain[];
  current: { chain?: string; token?: string };
  onSelect: (chain: SourceChain, token: SourceToken) => void;
}) {
  const [q, setQ] = useState("");
  const [chainFilter, setChainFilter] = useState<string>("all");
  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    return sources
      .filter((c) => chainFilter === "all" || c.chain === chainFilter)
      .flatMap((c) => c.tokens.map((t) => ({ c, t })))
      .filter(({ c, t }) => !query || `${t.symbol} ${t.name} ${c.name}`.toLowerCase().includes(query));
  }, [sources, q, chainFilter]);

  return (
    <GlassDialog open={open} onClose={onClose} title="Select a token" subtitle="Any token below arrives on Stellar as USDC or XLM." actions={null}>
      <Box sx={{ display: "flex", alignItems: "center", gap: "0.625rem", height: "3rem", px: "1rem", borderRadius: "999rem", backgroundColor: MODAL.inset }}>
        <Box sx={{ color: MODAL.muted, display: "inline-flex" }}>
          <SearchIcon size="1.125rem" />
        </Box>
        <InputBase autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search token or network" sx={{ flex: 1, fontSize: "0.9375rem", color: "#E3E3E3" }} />
      </Box>
      <Box sx={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {[{ chain: "all", name: "All" }, ...sources].map((c) => {
          const active = chainFilter === c.chain;
          return (
            <ButtonBase
              key={c.chain}
              onClick={() => setChainFilter(c.chain)}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: "0.375rem",
                height: "2.25rem",
                px: "0.75rem",
                borderRadius: "999rem",
                fontSize: "0.8125rem",
                color: active ? "sidebar.white" : "#E3E3E3",
                backgroundColor: active ? "sidebar.primary" : MODAL.inset,
              }}
            >
              {c.chain !== "all" && <Box component="img" src={chainLogo(c.chain)} alt="" sx={{ width: "1.125rem", height: "1.125rem", borderRadius: "50%" }} />}
              {c.name}
            </ButtonBase>
          );
        })}
      </Box>
      <Box sx={{ display: "flex", flexDirection: "column", gap: "0.25rem", maxHeight: "22rem", overflowY: "auto", overflowX: "hidden" }}>
        {rows.length === 0 && (
          <Typography sx={{ color: MODAL.muted, fontSize: "0.875rem", p: "1rem", textAlign: "center" }}>No tokens match.</Typography>
        )}
        {rows.map(({ c, t }) => {
          const selected = current.chain === c.chain && current.token === t.tokenAddress;
          return (
            <ButtonBase
              key={`${c.chain}:${t.tokenAddress}`}
              onClick={() => {
                onSelect(c, t);
                onClose();
              }}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                p: "0.625rem 0.75rem",
                borderRadius: "0.875rem",
                textAlign: "left",
                backgroundColor: selected ? MODAL.insetHover : "transparent",
                "&:hover": { backgroundColor: MODAL.inset },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: "0.75rem", minWidth: 0 }}>
                <ChainTokenLogo symbol={t.symbol} chain={c.chain} contract={t.tokenAddress} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: "0.9375rem", fontWeight: 600, color: "#E3E3E3" }}>{t.symbol}</Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: MODAL.muted }} noWrap>
                    {t.name} · {c.name}
                  </Typography>
                </Box>
              </Box>
              {t.usdPrice != null && (
                <Typography sx={{ fontSize: "0.8125rem", color: MODAL.muted, flexShrink: 0 }}>
                  ${t.usdPrice >= 100 ? t.usdPrice.toFixed(0) : t.usdPrice.toFixed(t.usdPrice >= 1 ? 2 : 4)}
                </Typography>
              )}
            </ButtonBase>
          );
        })}
      </Box>
    </GlassDialog>
  );
}
