"use client";

import { useMemo } from "react";
import { useMarketAssets } from "@/components/market/marketData";
import { useTokenCatalogue } from "@/portfolio/usePortfolio";
import { useBalances } from "@/wallet/useBalances";
import type { SwapToken } from "./TokenSelectDialog";

/** Swap catalogue tokens with the active wallet's balances and live market prices merged in. */
export function useSwapTokens(address: string | null) {
  const { tokens } = useTokenCatalogue();
  const { byAddress } = useBalances(address ? [address] : []);
  const { assets } = useMarketAssets();
  const held = address ? byAddress[address]?.tokens : undefined;

  return useMemo<SwapToken[]>(() => {
    const mktByKey = new Map<string, number>();
    for (const a of assets) {
      if (typeof a.price !== "number" || !(a.price > 0)) continue;
      if (a.contract) mktByKey.set(a.contract, a.price);
      mktByKey.set(`${a.code.toUpperCase()}:${a.issuer ?? ""}`, a.price);
    }
    const out: SwapToken[] = tokens.map((t) => {
      const b = held?.find((h) => h.code === t.code && (h.issuer ?? null) === (t.issuer ?? null));
      const mktPx = mktByKey.get(t.contract) ?? mktByKey.get(`${t.code.toUpperCase()}:${t.issuer ?? ""}`) ?? null;
      return {
        code: t.code,
        contract: t.contract,
        decimals: t.decimals ?? 7,
        name: t.name ?? null,
        issuer: t.issuer,
        balance: b?.amount ?? 0,
        usd: b?.usd ?? 0,
        price: b?.price ?? mktPx ?? (typeof t.price === "number" && t.price > 0 ? t.price : null),
      };
    });
    return out;
  }, [tokens, held, assets]);
}
