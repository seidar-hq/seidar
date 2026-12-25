// Live public on-chain activity for a lending market (Blend, Precept, XOXNO).
// Primary: Stellar Index (keyless public contract event archive, no 7-day retention cliff).
// Fallback: Soroban RPC getEvents (~7-day window) when Stellar Index is unavailable.

import { withCache } from "@seidar/cache";
import { XOXNO_CONTROLLER } from "./lending.js";
import { getPoolData } from "./pools.js";
import { withRpc } from "./rpc.js";
import { stellarIndex } from "./stellar-index.js";
import { getXoxnoOnChainMarkets } from "./xoxno-markets.js";

export type LendActivityType = "supply" | "withdraw" | "borrow" | "repay" | "multiply" | "liquidate";

export type LendActivityLeg = {
  code: string;
  contract: string;
  amount: number;
  priceUsd: number | null;
};

export type LendActivityEvent = {
  type: LendActivityType;
  time: number | null;
  account: string | null;
  tx: string | null;
  legs: LendActivityLeg[];
  usd: number | null;
};

type AssetMeta = {
  contract: string;
  code: string;
  decimals: number;
  priceUsd: number | null;
};

type RawSiEvent = {
  ledger?: number;
  close_time?: string;
  ledger_closed_at?: string;
  created_at?: string;
  tx_hash?: string;
  transaction_hash?: string;
  topic_0?: unknown;
  topics?: unknown;
  data?: unknown;
};

const ANY_ADDR = /^[GC][A-Z2-7]{55}$/;
const CONTRACT_RE = /^C[A-Z2-7]{55}$/;
const STABLES = new Set(["USDC", "USDT", "USDT0", "PYUSD", "YUSDC", "USDY", "USDE", "SUSDE", "USDS", "USPC"]);

function parseEventTime(ev: RawSiEvent): number | null {
  const raw = ev.close_time ?? ev.ledger_closed_at ?? ev.created_at ?? "";
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

function classifyBlendTopic(topic: string): LendActivityType | null {
  switch (topic.toLowerCase()) {
    case "supply":
    case "supply_collateral":
      return "supply";
    case "withdraw":
    case "withdraw_collateral":
      return "withdraw";
    case "borrow":
      return "borrow";
    case "repay":
      return "repay";
    case "flash_loan":
      return "multiply";
    case "new_auction":
    case "new_liquidation_auction":
    case "fill_auction":
      return "liquidate";
    default:
      return null;
  }
}

function classifyXoxnoTopic(topic: string): LendActivityType | null {
  const t = topic.toLowerCase();
  if (t.includes("supply") || t.includes("deposit") || t.includes("collateral_add")) return "supply";
  if (t.includes("withdraw") || t.includes("redeem")) return "withdraw";
  if (t.includes("borrow")) return "borrow";
  if (t.includes("repay")) return "repay";
  if (t.includes("multiply") || t.includes("leverage") || t.includes("flash")) return "multiply";
  if (t.includes("liquidat")) return "liquidate";
  return null;
}

function firstPositiveBigIntFromData(data: unknown): number | null {
  if (typeof data === "number" && Number.isFinite(data) && data > 0) return data;
  if (typeof data === "bigint" && data > 0n) return Number(data);
  if (Array.isArray(data) && data.length > 0) {
    const n = Number(data[0]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const o = data as Record<string, unknown>;
    for (const k of ["amount", "assets", "debt_amount", "collateral_amount", "value"]) {
      const n = Number(o[k]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  const str = String(data ?? "");
  // Blend Stellar Index tuple `[amount, bTokens]` or struct `amount: 12345`
  const named = str.match(/\b(?:amount|assets|collateral_amount|debt_amount|repaid|withdrawn):\s*(\d+)/i);
  if (named) {
    const n = Number(named[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const bracket = str.match(/\[\s*(\d+)/);
  if (bracket) {
    const n = Number(bracket[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const bare = str.match(/^(\d+)$/);
  if (bare) {
    const n = Number(bare[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function extractContracts(topics: unknown[], dataStr: string): string[] {
  const found: string[] = [];
  for (const t of topics) {
    if (typeof t === "string" && CONTRACT_RE.test(t) && !found.includes(t)) found.push(t);
  }
  const matches = dataStr.match(/\bC[A-Z2-7]{55}\b/g);
  if (matches) {
    for (const m of matches) if (!found.includes(m)) found.push(m);
  }
  return found;
}

function extractAccount(topics: unknown[], dataStr: string, assetContract: string | null, hasSeparateTopic0: boolean): string | null {
  const named = dataStr.match(/\b(?:caller|user|from|owner|borrower|supplier|liquidator|account):\s*([GC][A-Z2-7]{55})\b/i);
  if (named) return named[1];
  const gFromTopics = [...topics].reverse().find((x): x is string => typeof x === "string" && /^G[A-Z2-7]{55}$/.test(x));
  if (gFromTopics) return gFromTopics;
  const gFromData = dataStr.match(/\bG[A-Z2-7]{55}\b/);
  if (gFromData) return gFromData[0];
  // Blend topic layout:
  // - Stellar Index (`topic_0` separate): topics = [asset, user_address]
  // - Soroban RPC (`topic_0` inside topics): topics = [action, asset, user_address]
  const idx = hasSeparateTopic0 ? 1 : 2;
  const candidate = topics[idx];
  if (typeof candidate === "string" && ANY_ADDR.test(candidate) && candidate !== assetContract) return candidate;
  const fallback = [...topics]
    .reverse()
    .find((x): x is string => typeof x === "string" && ANY_ADDR.test(x) && x !== assetContract);
  return fallback ?? null;
}

/** Decode Stellar Index events for Blend, Precept, or XOXNO into normalized lending activity rows. */
export function decodeLendingSiEvents(
  rawEvents: RawSiEvent[],
  protocol: "blend" | "precept" | "xoxno",
  metaByContract: Map<string, AssetMeta>,
  filterAssets: Set<string>,
): LendActivityEvent[] {
  const out: LendActivityEvent[] = [];
  for (const ev of rawEvents) {
    const topics = Array.isArray(ev.topics) ? ev.topics : [];
    const tag = String(ev.topic_0 ?? topics[0] ?? "");
    if (!tag) continue;
    const type = protocol === "xoxno" ? classifyXoxnoTopic(tag) : classifyBlendTopic(tag);
    if (!type) continue;

    const dataStr = typeof ev.data === "string" ? ev.data : JSON.stringify(ev.data ?? "");
    const contracts = extractContracts(topics, dataStr);
    const matchedContract =
      contracts.find((c) => metaByContract.has(c)) ??
      (typeof topics[1] === "string" && CONTRACT_RE.test(topics[1]) ? topics[1] : null);

    if (filterAssets.size > 0 && matchedContract && !filterAssets.has(matchedContract)) {
      const anyMatch = contracts.some((c) => filterAssets.has(c));
      if (!anyMatch) continue;
    }

    const assetContract =
      (filterAssets.size > 0 ? contracts.find((c) => filterAssets.has(c)) : null) ??
      matchedContract;
    const meta = assetContract ? metaByContract.get(assetContract) ?? null : null;

    const rawAmt = firstPositiveBigIntFromData(ev.data);
    if (type !== "liquidate" && !(rawAmt && rawAmt > 0)) continue;

    const account = extractAccount(topics, dataStr, assetContract, Boolean(ev.topic_0));
    const tx = ev.tx_hash ?? ev.transaction_hash ?? null;
    const time = parseEventTime(ev);

    const legs: LendActivityLeg[] = [];
    if (assetContract && rawAmt && rawAmt > 0) {
      const decimals = meta?.decimals ?? 7;
      const code = meta?.code ?? `${assetContract.slice(0, 4)}…`;
      const priceUsd =
        meta?.priceUsd ?? (STABLES.has(code.toUpperCase()) ? 1 : null);
      legs.push({
        code,
        contract: assetContract,
        amount: rawAmt / 10 ** decimals,
        priceUsd,
      });
    }

    if (legs.length === 0 && type !== "liquidate") continue;

    let usd: number | null = null;
    if (legs.length > 0 && legs.every((l) => l.priceUsd != null && Number.isFinite(l.priceUsd))) {
      usd = legs.reduce((s, l) => s + l.amount * (l.priceUsd ?? 0), 0);
    }

    out.push({ type, time, account, tx, legs, usd });
  }
  return out;
}

async function fetchViaStellarIndex(
  contract: string,
  protocol: "blend" | "precept" | "xoxno",
  metaByContract: Map<string, AssetMeta>,
  filterAssets: Set<string>,
  limit: number,
): Promise<LendActivityEvent[]> {
  const raw: RawSiEvent[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 4; page++) {
    const qs = cursor ? `?limit=100&cursor=${encodeURIComponent(cursor)}` : "?limit=100";
    const d = await stellarIndex(`/contracts/${contract}${qs}`);
    const batch = Array.isArray(d.events) ? (d.events as RawSiEvent[]) : [];
    raw.push(...batch);
    const decoded = decodeLendingSiEvents(raw, protocol, metaByContract, filterAssets);
    if (decoded.length >= limit) return decoded.slice(0, limit);
    cursor = typeof d.next_cursor === "string" && d.next_cursor ? d.next_cursor : null;
    if (!cursor || batch.length === 0) break;
  }
  return decodeLendingSiEvents(raw, protocol, metaByContract, filterAssets).slice(0, limit);
}

async function fetchViaRpc(
  contract: string,
  protocol: "blend" | "precept" | "xoxno",
  metaByContract: Map<string, AssetMeta>,
  filterAssets: Set<string>,
  limit: number,
): Promise<LendActivityEvent[]> {
  const sdk = await import("@stellar/stellar-sdk");
  const events = await withRpc(async (server) => {
    const latest = (await server.getLatestLedger()).sequence;
    const all: Awaited<ReturnType<typeof server.getEvents>>["events"] = [];
    for (const back of [17_280, 100_000]) {
      all.length = 0;
      try {
        let cursor: string | undefined;
        for (let page = 0; page < 15; page++) {
          const r = cursor
            ? await server.getEvents({ cursor, filters: [{ type: "contract", contractIds: [contract] }], limit: 500 })
            : await server.getEvents({ startLedger: Math.max(1, latest - back), filters: [{ type: "contract", contractIds: [contract] }], limit: 500 });
          all.push(...r.events);
          if (!r.cursor || r.cursor === cursor) break;
          cursor = r.cursor;
          if (Number(BigInt(cursor.split("-")[0]) >> 32n) >= r.latestLedger) break;
        }
      } catch {
        break;
      }
      if (all.length >= limit * 2) break;
    }
    return all;
  });

  const native = (v: import("@stellar/stellar-sdk").xdr.ScVal): unknown => {
    try {
      return sdk.scValToNative(v);
    } catch {
      return null;
    }
  };

  const normalized: RawSiEvent[] = events.reverse().map((ev) => ({
    ledger: ev.ledger,
    ledger_closed_at: ev.ledgerClosedAt,
    tx_hash: ev.txHash,
    topics: ev.topic.map(native),
    data: native(ev.value),
  }));

  return decodeLendingSiEvents(normalized, protocol, metaByContract, filterAssets).slice(0, limit);
}

async function loadAssetMetas(protocol: "blend" | "precept" | "xoxno", pool: string): Promise<Map<string, AssetMeta>> {
  const map = new Map<string, AssetMeta>();
  try {
    if (protocol === "xoxno") {
      const { assets } = await getXoxnoOnChainMarkets();
      for (const a of assets) {
        if (!map.has(a.sac)) {
          map.set(a.sac, { contract: a.sac, code: a.symbol, decimals: a.decimals ?? 7, priceUsd: a.priceUsd });
        }
      }
    } else {
      const { assets } = await getPoolData(protocol);
      for (const a of assets) {
        if (a.pool === pool && a.asset && !map.has(a.asset)) {
          map.set(a.asset, {
            contract: a.asset,
            code: a.code,
            decimals: a.decimals ?? 7,
            priceUsd: a.priceUsd ?? null,
          });
        }
      }
    }
  } catch {
    /* fallback to short contract codes */
  }
  return map;
}

/** Public on-chain activity for a lending market (30s SWR cached). */
export async function lendingActivity(
  protocolRaw: string,
  poolRaw: string,
  assetsRaw: string,
  limitRaw = 50,
) {
  const protocol = protocolRaw.trim().toLowerCase();
  const pool = poolRaw.trim();
  if (protocol !== "blend" && protocol !== "precept" && protocol !== "xoxno") {
    return { status: 400, body: { ok: false, error: "protocol must be blend | precept | xoxno" } };
  }
  const contract = protocol === "xoxno" ? XOXNO_CONTROLLER : pool;
  if (!CONTRACT_RE.test(contract)) {
    return { status: 400, body: { ok: false, error: "valid pool contract required" } };
  }
  const limit = Math.min(100, Math.max(5, Math.trunc(Number(limitRaw) || 50)));
  const filterAssets = new Set(
    assetsRaw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => CONTRACT_RE.test(s)),
  );
  const filterKey = [...filterAssets].sort().join(",");
  const cacheKey = `lend:activity:v2:${protocol}:${contract}:${filterKey}:${limit}`;

  const out = await withCache(
    cacheKey,
    30_000,
    async () => {
      const metaByContract = await loadAssetMetas(protocol, pool);
      let events: LendActivityEvent[] = [];
      let source: "stellar-index" | "rpc" | "none" = "none";
      try {
        const si = await fetchViaStellarIndex(contract, protocol, metaByContract, filterAssets, limit);
        if (si.length > 0) {
          events = si;
          source = "stellar-index";
        }
      } catch {
        /* fall through to RPC */
      }
      if (events.length === 0) {
        try {
          const rpc = await fetchViaRpc(contract, protocol, metaByContract, filterAssets, limit);
          events = rpc;
          source = rpc.length > 0 ? "rpc" : "none";
        } catch {
          events = [];
          source = "none";
        }
      }
      const cutoff24h = Date.now() - 86_400_000;
      let volume24hUsd = 0;
      let usdSum = 0;
      let usdCount = 0;
      for (const e of events) {
        if (e.usd != null && Number.isFinite(e.usd) && e.usd > 0) {
          usdSum += e.usd;
          usdCount++;
          if (e.time != null && e.time >= cutoff24h) volume24hUsd += e.usd;
        }
      }
      return {
        events,
        volume24hUsd,
        avgUsd: usdCount > 0 ? usdSum / usdCount : null,
        source,
      };
    },
    { swr: true },
  );

  return {
    status: 200,
    body: {
      ok: true,
      events: out.value?.events ?? [],
      volume24hUsd: out.value?.volume24hUsd ?? 0,
      avgUsd: out.value?.avgUsd ?? null,
      source: out.value?.source ?? "none",
    },
  };
}
