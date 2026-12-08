// Per-token 24h USD volume aggregated across Stellar's Soroban AMMs (Aqua, Soroswap, Phoenix, Sushi).
// Each pool's 24h USD volume is added to every constituent token by SAC / contract ID.

import { withCache } from "@seidar/cache";
import { getDexPools, type DexProtocol } from "./dex.js";

const SAC_CACHE = new Map<string, string>();
const AMM_OTHER: DexProtocol[] = ["phoenix", "soroswap", "sushi", "comet", "curve"];

/** Deterministic mainnet contract address (SAC) for a classic Stellar asset or native XLM. */
export async function assetSacContract(code: string, issuer: string | null): Promise<string | null> {
  if (!code) return null;
  const key = issuer ? `${code}:${issuer}` : "XLM";
  const hit = SAC_CACHE.get(key);
  if (hit) return hit;
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const asset = issuer ? new sdk.Asset(code, issuer) : sdk.Asset.native();
    const id = asset.contractId(sdk.Networks.PUBLIC);
    SAC_CACHE.set(key, id);
    return id;
  } catch {
    return null;
  }
}

async function aquaVolumes24h(): Promise<Record<string, number>> {
  const byContract: Record<string, number> = {};
  const r = await fetch("https://amm-api.aqua.network/pools/?size=1000", {
    signal: AbortSignal.timeout(8_000),
    headers: { accept: "application/json" },
  });
  if (!r.ok) throw new Error(`aqua ${r.status}`);
  const data = (await r.json()) as {
    items?: { tokens_addresses?: unknown; volume_usd?: unknown }[];
  };
  for (const item of data.items ?? []) {
    const raw = typeof item.volume_usd === "string" || typeof item.volume_usd === "number" ? Number(item.volume_usd) : NaN;
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const vol = raw / 1e7;
    const addrs = Array.isArray(item.tokens_addresses) ? item.tokens_addresses : [];
    const seen = new Set<string>();
    for (const c of addrs) {
      if (typeof c !== "string" || !/^C[A-Z2-7]{55}$/.test(c) || seen.has(c)) continue;
      seen.add(c);
      byContract[c] = (byContract[c] ?? 0) + vol;
    }
  }
  return byContract;
}

/** 24h AMM USD volume keyed by token contract address (C…). */
export async function ammVolumes24h(): Promise<Record<string, number>> {
  const { value } = await withCache(
    "dex:amm-vol24:v4",
    5 * 60_000,
    async () => {
      const [aqua, ...others] = await Promise.all([
        aquaVolumes24h().catch(() => ({} as Record<string, number>)),
        ...AMM_OTHER.map((p) =>
          Promise.race([
            getDexPools(p).catch(() => null),
            new Promise<null>((res) => setTimeout(() => res(null), 1_500)),
          ]),
        ),
      ]);
      const byContract: Record<string, number> = { ...aqua };
      for (const board of others) {
        for (const r of board?.rows ?? []) {
          const vol = r.volume24hUsd;
          if (vol == null || !Number.isFinite(vol) || vol <= 0) continue;
          const seen = new Set<string>();
          for (const a of r.assets ?? []) {
            if (!a.contract || seen.has(a.contract)) continue;
            seen.add(a.contract);
            byContract[a.contract] = (byContract[a.contract] ?? 0) + vol;
          }
        }
      }
      if (Object.keys(byContract).length === 0) throw new Error("empty-amm-volumes");
      return byContract;
    },
    { swr: true },
  );
  return value ?? {};
}
