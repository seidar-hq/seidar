// Token activity endpoints: top asset holders from Stellar Index enriched with Stellar Expert
// directory labels (exchanges, anchors, custodians, issuers).

import { withCache } from "@seidar/cache";
import { directory } from "./discover.js";
import { stellarIndex } from "./stellar-index.js";

const ASSET_ID_RE = /^(?:native|[A-Za-z0-9]{1,12}-G[A-Z2-7]{55}|C[A-Z2-7]{55})$/;
const G_ADDR_RE = /^G[A-Z2-7]{55}$/;
const TEN_MINUTES_MS = 10 * 60_000;

export type TokenHolder = {
  rank: number;
  address: string;
  balance: number;
  pct: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
};

export type AssetHoldersResponse = {
  ok: true;
  asset: string;
  holderCount: number | null;
  totalSupply: number | null;
  holders: TokenHolder[];
};

type RawHolder = { account_id?: string; balance?: string | number };

function normalizeAssetParam(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.toUpperCase() === "XLM" || s === "native") return "native";
  const normalized = s.includes(":") ? s.replace(":", "-") : s;
  return ASSET_ID_RE.test(normalized) ? normalized : null;
}

function parseStroops(raw: string | number | undefined): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw / 1e7 : 0;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return 0;
  // Convert 7-decimal stroop strings cleanly without overflowing MAX_SAFE_INTEGER.
  const padded = raw.padStart(8, "0");
  const whole = padded.slice(0, -7);
  const frac = padded.slice(-7);
  const n = Number(`${whole}.${frac}`);
  return Number.isFinite(n) ? n : 0;
}

/** Top 100 holders + funded holder count for any Stellar asset, cached for 10 min. */
export async function assetHolders(rawAsset: string): Promise<{ status: number; body: AssetHoldersResponse | { ok: false; error: string } }> {
  const asset = normalizeAssetParam(rawAsset);
  if (!asset) return { status: 400, body: { ok: false, error: "invalid asset" } };

  const cached = await withCache<AssetHoldersResponse>(
    `asset:holders:v1:${asset}`,
    TEN_MINUTES_MS,
    async () => {
      const [holdersData, supplyData] = await Promise.all([
        stellarIndex(`/assets/${encodeURIComponent(asset)}/holders?limit=100`),
        stellarIndex(`/assets/${encodeURIComponent(asset)}/supply`).catch(() => ({})),
      ]);

      const rawHolders = Array.isArray(holdersData.holders) ? (holdersData.holders as RawHolder[]) : [];
      const holderCount = Number.isFinite(Number(holdersData.holder_count)) ? Number(holdersData.holder_count) : null;
      const rawSupply =
        (supplyData as { total_supply?: string | number }).total_supply ??
        (supplyData as { circulating_supply?: string | number }).circulating_supply;
      const totalSupply = rawSupply != null ? parseStroops(rawSupply) : null;

      const addrs = rawHolders
        .map((h) => h.account_id ?? "")
        .filter((a) => G_ADDR_RE.test(a));
      const labels = addrs.length ? await directory(addrs).catch(() => new Map()) : new Map();

      const holders: TokenHolder[] = rawHolders
        .filter((h): h is { account_id: string; balance?: string | number } => typeof h.account_id === "string" && h.account_id.length > 0)
        .map((h, i) => {
          const bal = parseStroops(h.balance);
          const dir = labels.get(h.account_id);
          return {
            rank: i + 1,
            address: h.account_id,
            balance: bal,
            pct: totalSupply && totalSupply > 0 ? (bal / totalSupply) * 100 : null,
            label: dir?.name ?? null,
            domain: dir?.domain ?? null,
            tags: Array.isArray(dir?.tags) ? dir.tags : [],
          };
        });

      return { ok: true, asset, holderCount, totalSupply: totalSupply && totalSupply > 0 ? totalSupply : null, holders };
    },
    { swr: true },
  ).catch(() => null);

  if (!cached?.value) {
    return { status: 200, body: { ok: true, asset, holderCount: null, totalSupply: null, holders: [] } };
  }
  return { status: 200, body: cached.value };
}

/** Batch directory labels for wallet addresses (used by asset Traders & Trades tabs). */
export async function lookupDirectory(rawAddresses: string): Promise<Record<string, { label: string | null; domain: string | null; tags: string[] }>> {
  const unique = [...new Set(rawAddresses.split(",").map((s) => s.trim()).filter((a) => G_ADDR_RE.test(a)))].slice(0, 80);
  if (!unique.length) return {};
  const map = await directory(unique).catch(() => new Map());
  const out: Record<string, { label: string | null; domain: string | null; tags: string[] }> = {};
  for (const [addr, info] of map.entries()) {
    out[addr] = {
      label: info.name ?? null,
      domain: info.domain ?? null,
      tags: Array.isArray(info.tags) ? info.tags : [],
    };
  }
  return out;
}
