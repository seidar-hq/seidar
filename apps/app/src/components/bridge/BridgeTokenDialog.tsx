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
const SMOLDAPP_CHAIN: Record<string, number> = {
  eth: 1,
  ETH: 1,
  op: 10,
  OPT: 10,
  bsc: 56,
  BSC: 56,
  gnosis: 100,
  GNO: 100,
  pol: 137,
  POL: 137,
  base: 8453,
  BAS: 8453,
  arb: 42161,
  ARB: 42161,
  avax: 43114,
  AVA: 43114,
  linea: 59144,
  LIN: 59144,
};

// Pure-TS 32-bit Keccak-256 + EIP-55 checksum so lowercase EVM contract addresses resolve
// against case-sensitive TrustWallet asset paths across every JS/TS target without extra deps.
const KECCAK_RC_HI = [
  0x00000000, 0x00000000, 0x80000000, 0x80000000, 0x00000000, 0x00000000, 0x80000000, 0x80000000,
  0x00000000, 0x00000000, 0x00000000, 0x00000000, 0x00000000, 0x80000000, 0x80000000, 0x80000000,
  0x80000000, 0x80000000, 0x00000000, 0x80000000, 0x80000000, 0x80000000, 0x00000000, 0x80000000,
];
const KECCAK_RC_LO = [
  0x00000001, 0x00008082, 0x0000808a, 0x80008000, 0x0000808b, 0x80000001, 0x80008081, 0x00008009,
  0x0000008a, 0x00000088, 0x80008009, 0x8000000a, 0x8000808b, 0x0000008b, 0x00008089, 0x00008003,
  0x00008002, 0x00000080, 0x0000800a, 0x8000000a, 0x80008081, 0x00008080, 0x80000001, 0x80008008,
];
const KECCAK_ROTC = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
const KECCAK_PILN = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];

function rotlPair(h: number, l: number, s: number): [number, number] {
  if (s === 32) return [l, h];
  if (s < 32) return [(h << s) | (l >>> (32 - s)), (l << s) | (h >>> (32 - s))];
  const r = s - 32;
  return [(l << r) | (h >>> (32 - r)), (h << r) | (l >>> (32 - r))];
}

function keccak256Hex40(ascii: string): string {
  const hi = new Array<number>(25).fill(0);
  const lo = new Array<number>(25).fill(0);
  for (let i = 0; i < ascii.length; i++) {
    const lane = i >> 3;
    const shift = (i & 3) * 8;
    if ((i & 7) < 4) lo[lane] |= ascii.charCodeAt(i) << shift;
    else hi[lane] |= ascii.charCodeAt(i) << shift;
  }
  lo[ascii.length >> 3] ^= ascii.length & 7 ? 0x01 << ((ascii.length & 3) * 8) : 0x01;
  hi[16] ^= 0x80000000;

  const bcH = new Array<number>(5).fill(0);
  const bcL = new Array<number>(5).fill(0);
  for (let r = 0; r < 24; r++) {
    for (let i = 0; i < 5; i++) {
      bcH[i] = hi[i] ^ hi[i + 5] ^ hi[i + 10] ^ hi[i + 15] ^ hi[i + 20];
      bcL[i] = lo[i] ^ lo[i + 5] ^ lo[i + 10] ^ lo[i + 15] ^ lo[i + 20];
    }
    for (let i = 0; i < 5; i++) {
      const [tH, tL] = rotlPair(bcH[(i + 1) % 5], bcL[(i + 1) % 5], 1);
      const xH = bcH[(i + 4) % 5] ^ tH;
      const xL = bcL[(i + 4) % 5] ^ tL;
      for (let j = 0; j < 25; j += 5) {
        hi[j + i] ^= xH;
        lo[j + i] ^= xL;
      }
    }
    let tH = hi[1];
    let tL = lo[1];
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i];
      const nH = hi[j];
      const nL = lo[j];
      const [rH, rL] = rotlPair(tH, tL, KECCAK_ROTC[i]);
      hi[j] = rH;
      lo[j] = rL;
      tH = nH;
      tL = nL;
    }
    for (let j = 0; j < 25; j += 5) {
      for (let i = 0; i < 5; i++) {
        bcH[i] = hi[j + i];
        bcL[i] = lo[j + i];
      }
      for (let i = 0; i < 5; i++) {
        hi[j + i] ^= ~bcH[(i + 1) % 5] & bcH[(i + 2) % 5];
        lo[j + i] ^= ~bcL[(i + 1) % 5] & bcL[(i + 2) % 5];
      }
    }
    hi[0] ^= KECCAK_RC_HI[r];
    lo[0] ^= KECCAK_RC_LO[r];
  }

  let hex = "";
  const words = [lo[0], hi[0], lo[1], hi[1], lo[2]];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (let b = 0; b < 4; b++) {
      hex += ((w >>> (b * 8)) & 0xff).toString(16).padStart(2, "0");
    }
  }
  return hex;
}

export function toChecksumAddress(addr: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return addr;
  const lower = addr.slice(2).toLowerCase();
  const hash = keccak256Hex40(lower);
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  }
  return out;
}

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
  USDY: "https://assets.smold.app/api/token/1/0x96f6ef951840721adbf46ac996b59e0235cb985c/logo-128.png",
  XLM: "/tokens/xlm.png",
  WETH: "/assets/weth.png",
  ETH: `${TW}/ethereum/info/logo.png`,
  CBETH: `${TW}/base/assets/0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22/logo.png`,
  CBBTC: `${TW}/base/assets/0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf/logo.png`,
  AERO: `${TW}/base/assets/0x940181a94A35A4569E4529A3CDfB74e38FD98631/logo.png`,
  BRETT: `${TW}/base/assets/0x532f27101965dd16442E59d40670FaF5eBB142E4/logo.png`,
  DEGEN: `${TW}/base/assets/0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed/logo.png`,
  VIRTUAL: `${TW}/base/assets/0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b/logo.png`,
  TOSHI: `${TW}/base/assets/0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4/logo.png`,
  WELL: `${TW}/base/assets/0xA88594D404727625A9437C3f886C7643872296AE/logo.png`,
  EURC: `${TW}/base/assets/0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42/logo.png`,
  USDBC: "/tokens/usdc.png",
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
  DAI: `${TW}/ethereum/assets/0x6B175474E89094C44Da98b954EedeAC495271d0F/logo.png`,
  AAVE: `${TW}/ethereum/assets/0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9/logo.png`,
  UNI: `${TW}/ethereum/assets/0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984/logo.png`,
  LINK: `${TW}/ethereum/assets/0x514910771AF9Ca656af840dff83E8264EcF986CA/logo.png`,
  PEPE: `${TW}/ethereum/assets/0x6982508145454Ce325dDbE47a25d4ec3d2311933/logo.png`,
  SHIB: `${TW}/ethereum/assets/0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE/logo.png`,
  WSTETH: `${TW}/ethereum/assets/0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0/logo.png`,
  JUP: `${TW}/solana/assets/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN/logo.png`,
  BONK: `${TW}/solana/assets/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/logo.png`,
  WIF: `${TW}/solana/assets/EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm/logo.png`,
  XRP: `${TW}/ripple/info/logo.png`,
  TON: `${TW}/ton/info/logo.png`,
  DOGE: `${TW}/doge/info/logo.png`,
  LTC: `${TW}/litecoin/info/logo.png`,
  APT: `${TW}/aptos/info/logo.png`,
  NEAR: `${TW}/near/info/logo.png`,
  WNEAR: `${TW}/near/info/logo.png`,
  XDAI: `${TW}/xdai/info/logo.png`,
  GMX: `${TW}/arbitrum/assets/0xfc5A1A6EB076a2C7aD06eD22C90d7E710E35ad0a/logo.png`,
  PENDLE: `${TW}/arbitrum/assets/0x0c880f6761F1af8d9Aa9C466984b80DAb9a8c9e8/logo.png`,
  LDO: `${TW}/ethereum/assets/0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32/logo.png`,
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

/** Ordered candidate logo URLs for a cross-chain token (curated -> Smoldapp EVM -> EIP-55 TrustWallet -> icons). */
export const sourceTokenLogos = (symbol: string, chain?: string, contract?: string | null): string[] => {
  const out: string[] = [];
  const push = (u?: string | null) => {
    if (u && !out.includes(u)) out.push(u);
  };
  const sym = symbol.trim();
  const upper = sym.toUpperCase();
  const bare = upper.replace(/^\$/, "");
  push(EXACT_TOKEN_ICON[sym] ?? EXACT_TOKEN_ICON[upper] ?? EXACT_TOKEN_ICON[bare]);

  const rawContract = contract?.trim() ?? null;
  const isNativeSentinel = !rawContract || /^0x[eE]{40}$/.test(rawContract) || /^0x2$/i.test(rawContract);
  if (!isNativeSentinel && rawContract) {
    const isEvm = /^0x[0-9a-fA-F]{40}$/.test(rawContract);
    const evmLower = isEvm ? rawContract.toLowerCase() : null;
    const evmCheck = isEvm ? toChecksumAddress(rawContract) : rawContract;
    const chainId = chain ? (SMOLDAPP_CHAIN[chain] ?? SMOLDAPP_CHAIN[chain.toUpperCase()]) : undefined;
    if (chainId && evmLower) {
      push(`https://assets.smold.app/api/token/${chainId}/${evmLower}/logo-128.png`);
    }
    const twChain = chain ? (TW_CHAIN[chain] ?? TW_CHAIN[chain.toLowerCase()]) : undefined;
    if (twChain) {
      push(`${TW}/${twChain}/assets/${evmCheck}/logo.png`);
    }
  }

  push(`https://assets.coincap.io/assets/icons/${bare.toLowerCase()}@2x.png`);
  push(`https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${bare.toLowerCase()}.png`);
  return out;
};

/** Primary logo URL for a non-Stellar network token. */
export const sourceTokenLogo = (symbol: string, chain?: string, contract?: string | null) => sourceTokenLogos(symbol, chain, contract)[0];

/** Token logo with the chain's logo as a small badge. */
export function ChainTokenLogo({ symbol, chain, contract, size = "2.25rem" }: { symbol: string; chain: string; contract?: string | null; size?: string }) {
  return (
    <Box sx={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <TokenLogo code={symbol} src={sourceTokenLogos(symbol, chain, contract)} size={size} />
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
          <TokenLogo
            code={symbol}
            issuer={
              symbol === "USDC"
                ? "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
                : symbol === "USDY"
                  ? "GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6"
                  : null
            }
            src={symbol === "USDY" ? sourceTokenLogos("USDY", "ETH", "0x96F6eF951840721AdBF46Ac996b59E0235CB985C") : undefined}
            size="2rem"
          />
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
    <GlassDialog open={open} onClose={onClose} title="Select a token" subtitle="Bridge onto Stellar via Allbridge Core (CCTP V2 & NEAR Intents) or LayerZero V2 OFT." actions={null}>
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
