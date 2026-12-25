// Live depositor / holder breakdown for yield vaults (Upshift/Gami, Sentora deposit & share vaults,
// and DeFindex vaults), replayed from Stellar Index's public contract event archive and enriched with
// Stellar Expert directory labels and Seidar profile usernames.

import { withCache } from "@seidar/cache";
import { pricesByContract } from "./contract-price.js";
import { ensureSchema, getPool, inList } from "./db.js";
import { directory } from "./discover.js";
import { livePrices } from "./prices.js";
import { stellarIndex } from "./stellar-index.js";
import { isContract } from "./vaults.js";
import { getVaults } from "./vaults-list.js";

const PAGE = 500;
const MAX_PAGES = 20;
const TEN_MINUTES_MS = 10 * 60_000;
const ANY_ADDR = /^[GC][A-Z2-7]{55}$/;
const G_ADDR = /^G[A-Z2-7]{55}$/;
const STABLES = new Set(["USDC", "USDT", "USDT0", "PYUSD", "YUSDC", "USDY", "USDE", "SUSDE", "USDS", "XUSD", "SUSD"]);

export type RawHolderEvent = {
  topic_0?: unknown;
  topics?: unknown;
  data?: unknown;
  close_time?: string;
  ledger_closed_at?: string;
  created_at?: string;
};

export type ReplayedHolder = {
  address: string;
  rawBalance: bigint;
  txCount: number;
  lastActiveAt: number | null;
};

export type ReplayedLedger = {
  mode: "erc4626" | "principal" | "sep41";
  total: bigint;
  holders: ReplayedHolder[];
};

export type VaultHolderRow = {
  rank: number;
  address: string;
  isContract: boolean;
  pct: number;
  valueUsd: number | null;
  assetAmount: number | null;
  txCount: number;
  lastActiveAt: number | null;
  label: string | null;
  domain: string | null;
  tags: string[];
  username: string | null;
};

export type VaultHoldersResponse = {
  ok: true;
  address: string;
  holderCount: number;
  walletCount: number;
  contractCount: number;
  top1Pct: number;
  top5Pct: number;
  top10Pct: number;
  avgUsd: number | null;
  medianUsd: number | null;
  complete: boolean;
  holders: VaultHolderRow[];
};

function parseEventTime(ev: RawHolderEvent): number | null {
  const raw = ev.close_time ?? ev.ledger_closed_at ?? ev.created_at ?? "";
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

function parseFieldBigInt(dataStr: string, field: "shares" | "amount"): bigint | null {
  const m = dataStr.match(new RegExp(`\\b${field}:\\s*(\\d+)`));
  if (!m) return null;
  try {
    return BigInt(m[1]);
  } catch {
    return null;
  }
}

function parsePlainOrAmount(dataStr: string): bigint | null {
  const trimmed = dataStr.trim();
  if (/^\d+$/.test(trimmed)) {
    try {
      return BigInt(trimmed);
    } catch {
      return null;
    }
  }
  return parseFieldBigInt(dataStr, "amount") ?? parseFieldBigInt(dataStr, "shares");
}

function addressesInTopics(topics: unknown): string[] {
  if (!Array.isArray(topics)) return [];
  return topics.filter((x): x is string => typeof x === "string" && ANY_ADDR.test(x));
}

function detectMode(events: RawHolderEvent[]): "erc4626" | "principal" | "sep41" {
  let hasPrincipal = false;
  let hasErc4626 = false;
  for (const e of events) {
    if (e.topic_0 === "DEPOSIT" || e.topic_0 === "WITHDRAW") {
      hasPrincipal = true;
      break;
    }
    if ((e.topic_0 === "deposit" || e.topic_0 === "withdraw") && /\bshares:\s*\d+/.test(String(e.data ?? ""))) {
      hasErc4626 = true;
    }
  }
  if (hasPrincipal) return "principal";
  if (hasErc4626) return "erc4626";
  return "sep41";
}

/**
 * Replay vault events into positive holder balances, interaction counts, and last-active timestamps.
 * Supports Sentora principal vaults (`DEPOSIT`/`WITHDRAW`), ERC-4626 share vaults (`deposit`/`withdraw`/`transfer`),
 * and DeFindex SEP-41 share vaults (`mint`/`burn`/`transfer`).
 */
export function replayVaultHolders(events: RawHolderEvent[]): ReplayedLedger {
  const mode = detectMode(events);
  const map = new Map<string, { bal: bigint; txCount: number; lastActiveAt: number | null }>();

  const touch = (owner: string | undefined, delta: bigint, time: number | null) => {
    if (!owner || !ANY_ADDR.test(owner) || delta === 0n) return;
    const prev = map.get(owner);
    if (!prev) {
      map.set(owner, { bal: delta, txCount: 1, lastActiveAt: time });
    } else {
      prev.bal += delta;
      prev.txCount += 1;
      if (time != null && (prev.lastActiveAt == null || time > prev.lastActiveAt)) {
        prev.lastActiveAt = time;
      }
    }
  };

  for (const e of events) {
    const t0 = typeof e.topic_0 === "string" ? e.topic_0 : "";
    const dataStr = String(e.data ?? "");
    const time = parseEventTime(e);

    if (mode === "principal") {
      if (t0 !== "DEPOSIT" && t0 !== "WITHDRAW") continue;
      const owner = dataStr.match(/\bowner:\s*([GC][A-Z2-7]{55})\b/)?.[1];
      const amt = parseFieldBigInt(dataStr, "amount");
      if (!owner || amt == null) continue;
      touch(owner, t0 === "DEPOSIT" ? amt : -amt, time);
    } else if (mode === "erc4626") {
      const addrs = addressesInTopics(e.topics);
      if (t0 === "deposit") {
        const shares = parseFieldBigInt(dataStr, "shares");
        if (shares != null) touch(addrs.at(-1), shares, time);
      } else if (t0 === "withdraw") {
        const shares = parseFieldBigInt(dataStr, "shares");
        if (shares != null) touch(addrs.at(-1), -shares, time);
      } else if (t0 === "transfer") {
        const amt = parsePlainOrAmount(dataStr);
        if (amt != null && addrs.length >= 2) {
          touch(addrs[0], -amt, time);
          touch(addrs[1], amt, time);
        }
      }
    } else {
      // SEP-41 share token events (DeFindex vaults)
      const tag = t0.toLowerCase();
      const addrs = addressesInTopics(e.topics);
      if (tag === "mint") {
        const amt = parsePlainOrAmount(dataStr);
        // Mint topics are `[admin, to, ...]` or `[to]` — recipient is the last address.
        if (amt != null && addrs.length >= 1) touch(addrs.at(-1), amt, time);
      } else if (tag === "burn") {
        const amt = parsePlainOrAmount(dataStr);
        if (amt != null && addrs.length >= 1) touch(addrs[0], -amt, time);
      } else if (tag === "transfer") {
        const amt = parsePlainOrAmount(dataStr);
        if (amt != null && addrs.length >= 2) {
          touch(addrs[0], -amt, time);
          touch(addrs[1], amt, time);
        }
      }
    }
  }

  const holders: ReplayedHolder[] = [];
  let total = 0n;
  for (const [address, rec] of map.entries()) {
    if (rec.bal <= 0n) continue;
    total += rec.bal;
    holders.push({
      address,
      rawBalance: rec.bal,
      txCount: rec.txCount,
      lastActiveAt: rec.lastActiveAt,
    });
  }
  holders.sort((a, b) => (b.rawBalance > a.rawBalance ? 1 : b.rawBalance < a.rawBalance ? -1 : a.address.localeCompare(b.address)));
  return { mode, total, holders };
}

async function lookupUsernames(addresses: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const valid = addresses.filter((a) => G_ADDR.test(a)).slice(0, 100);
  if (!valid.length) return out;
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ address: string; username: string | null }>(
      `SELECT address, username FROM profiles WHERE address IN (${inList(valid.length, 1)})`,
      valid,
    );
    for (const r of rows) {
      if (r.username) out.set(r.address, r.username);
    }
  } catch {
    /* optional enrichment */
  }
  return out;
}

/** Top 100 live vault holders + concentration stats, cached 10 min with SWR. */
export async function vaultHolders(
  address: string,
): Promise<{ status: number; body: VaultHoldersResponse | { ok: false; error: string } }> {
  if (!isContract(address)) return { status: 400, body: { ok: false, error: "vault address required" } };

  const cached = await withCache<VaultHoldersResponse>(
    `vault:holders:v1:${address}`,
    TEN_MINUTES_MS,
    async () => {
      const events: RawHolderEvent[] = [];
      let cursor: unknown;
      let page = 0;
      do {
        const d = await stellarIndex(
          `/contracts/${address}?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(String(cursor))}` : ""}`,
        );
        const batch = Array.isArray(d.events) ? (d.events as RawHolderEvent[]) : [];
        events.push(...batch);
        cursor = d.next_cursor;
        if (batch.length === 0) break;
      } while (cursor && ++page < MAX_PAGES);
      const complete = !cursor;

      const replayed = replayVaultHolders(events);
      const vaults = await getVaults().catch(() => ({ rows: [] }));
      const row = vaults.rows.find((r) => r.address === address) ?? null;
      const tvlUsd = row && row.tvlUsd > 0 ? row.tvlUsd : null;

      let assetPriceUsd: number | null = null;
      if (row) {
        const codeUp = row.assetCode.toUpperCase();
        if (STABLES.has(codeUp)) {
          assetPriceUsd = 1;
        } else {
          const [byC, byCode] = await Promise.all([
            isContract(row.asset) ? pricesByContract([row.asset]).catch(() => ({ prices: {} as Record<string, number | null> })) : Promise.resolve({ prices: {} as Record<string, number | null> }),
            livePrices([codeUp]).catch(() => ({ prices: {} as Record<string, number | null> })),
          ]);
          const p = byC.prices[row.asset] ?? byCode.prices[codeUp] ?? null;
          if (typeof p === "number" && Number.isFinite(p) && p > 0) assetPriceUsd = p;
        }
      }

      const topRaw = replayed.holders.slice(0, 100);
      const gAddrs = topRaw.map((h) => h.address).filter((a) => G_ADDR.test(a));
      const [labels, usernames] = await Promise.all([
        gAddrs.length ? directory(gAddrs).catch(() => new Map()) : Promise.resolve(new Map()),
        lookupUsernames(gAddrs),
      ]);

      const total = replayed.total;
      const pctOf = (bal: bigint) => (total > 0n ? Number((bal * 1_000_000n) / total) / 10_000 : 0);

      let walletCount = 0;
      let contractCount = 0;
      for (const h of replayed.holders) {
        if (h.address.startsWith("C")) contractCount++;
        else walletCount++;
      }

      const topSum = (n: number) => {
        let sum = 0n;
        for (let i = 0; i < Math.min(n, replayed.holders.length); i++) sum += replayed.holders[i].rawBalance;
        return pctOf(sum);
      };

      const holders: VaultHolderRow[] = topRaw.map((h, i) => {
        const pct = pctOf(h.rawBalance);
        const valueUsd = tvlUsd != null ? (pct / 100) * tvlUsd : null;
        const assetAmount = valueUsd != null && assetPriceUsd != null && assetPriceUsd > 0 ? valueUsd / assetPriceUsd : null;
        const dir = labels.get(h.address);
        return {
          rank: i + 1,
          address: h.address,
          isContract: h.address.startsWith("C"),
          pct,
          valueUsd,
          assetAmount,
          txCount: h.txCount,
          lastActiveAt: h.lastActiveAt,
          label: dir?.name ?? null,
          domain: dir?.domain ?? null,
          tags: Array.isArray(dir?.tags) ? dir.tags : [],
          username: usernames.get(h.address) ?? null,
        };
      });

      const holderCount = replayed.holders.length;
      const avgUsd = tvlUsd != null && holderCount > 0 ? tvlUsd / holderCount : null;
      let medianUsd: number | null = null;
      if (tvlUsd != null && holderCount > 0) {
        const mid = Math.floor(holderCount / 2);
        const medBal =
          holderCount % 2 === 1
            ? replayed.holders[mid].rawBalance
            : (replayed.holders[mid - 1].rawBalance + replayed.holders[mid].rawBalance) / 2n;
        medianUsd = (pctOf(medBal) / 100) * tvlUsd;
      }

      return {
        ok: true,
        address,
        holderCount,
        walletCount,
        contractCount,
        top1Pct: topSum(1),
        top5Pct: topSum(5),
        top10Pct: topSum(10),
        avgUsd,
        medianUsd,
        complete,
        holders,
      };
    },
    { swr: true },
  ).catch(() => null);

  if (!cached?.value) {
    return {
      status: 200,
      body: {
        ok: true,
        address,
        holderCount: 0,
        walletCount: 0,
        contractCount: 0,
        top1Pct: 0,
        top5Pct: 0,
        top10Pct: 0,
        avgUsd: null,
        medianUsd: null,
        complete: false,
        holders: [],
      },
    };
  }
  return { status: 200, body: cached.value };
}
