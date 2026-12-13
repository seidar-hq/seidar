// Live public activity for a yield vault (every depositor/withdrawer, not just one wallet).
// Primary source: Stellar Index (keyless public contract event archive, no 7-day retention cliff).
// Fallback: Soroban RPC getEvents (~7-day window) when Stellar Index is unavailable.
// Decodes DeFindex (single- and multi-asset), Upshift/Gami (ERC-4626 style), and Sentora vaults.

import { withCache } from "@seidar/cache";
import { pricesByContract } from "./contract-price.js";
import { livePrices } from "./prices.js";
import { withRpc } from "./rpc.js";
import { stellarIndex } from "./stellar-index.js";
import { isContract } from "./vaults.js";
import { getVaults } from "./vaults-list.js";

export type VaultActivityLeg = {
  code: string;
  contract: string;
  amount: number;
  priceUsd: number | null;
};

export type VaultActivityEvent = {
  type: "deposit" | "withdraw";
  time: number | null;
  account: string | null;
  tx: string | null;
  legs: VaultActivityLeg[];
  usd: number | null;
};

type VaultAssetSpec = {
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
const STABLES = new Set(["USDC", "USDT", "USDT0", "PYUSD", "YUSDC", "USDY", "USDE", "SUSDE", "USDS", "XUSD", "SUSD"]);

function parseNumArray(dataStr: string, field: string): number[] | null {
  const m = dataStr.match(new RegExp(`\\b${field}:\\s*\\[([^\\]]*)\\]`));
  if (!m) return null;
  const nums = m[1]
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
  return nums.length ? nums : null;
}

function parseSingleNum(dataStr: string, field: string): number | null {
  const m = dataStr.match(new RegExp(`\\b${field}:\\s*(-?\\d+)`));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseEventTime(ev: RawSiEvent): number | null {
  const raw = ev.close_time ?? ev.ledger_closed_at ?? ev.created_at ?? "";
  if (!raw) return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

function resolveVaultLegs(
  vaultRow: {
    asset: string;
    assetCode: string;
    assetDecimals: number;
    legs?: { asset: string; code: string; decimals: number; priceUsd: number | null }[];
  } | null,
  priceByContract: Record<string, number | null>,
  priceByCode: Record<string, number | null>,
): VaultAssetSpec[] {
  if (!vaultRow) return [];
  const priceOf = (contract: string, code: string, rowPx?: number | null): number | null => {
    const p =
      priceByContract[contract] ??
      rowPx ??
      priceByCode[code.toUpperCase()] ??
      (STABLES.has(code.toUpperCase()) ? 1 : null);
    return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : null;
  };
  if (vaultRow.legs && vaultRow.legs.length > 0) {
    return vaultRow.legs.map((l) => ({
      contract: l.asset,
      code: l.code,
      decimals: l.decimals ?? 7,
      priceUsd: priceOf(l.asset, l.code, l.priceUsd),
    }));
  }
  return [
    {
      contract: vaultRow.asset,
      code: vaultRow.assetCode,
      decimals: vaultRow.assetDecimals ?? 7,
      priceUsd: priceOf(vaultRow.asset, vaultRow.assetCode, null),
    },
  ];
}

function decodeSiEvents(
  rawEvents: RawSiEvent[],
  specs: VaultAssetSpec[],
  sharePrice: number | null,
): VaultActivityEvent[] {
  // DeFindex withdraw events omit the withdrawer address, while the matching `burn` event in the same tx has it.
  const burnOwnerByTx = new Map<string, string>();
  for (const ev of rawEvents) {
    const tx = ev.tx_hash ?? ev.transaction_hash ?? "";
    if (!tx) continue;
    const t0 = typeof ev.topic_0 === "string" ? ev.topic_0.toLowerCase() : "";
    if (t0 === "burn" && Array.isArray(ev.topics)) {
      const addr = ev.topics.find((x): x is string => typeof x === "string" && ANY_ADDR.test(x));
      if (addr && !burnOwnerByTx.has(tx)) burnOwnerByTx.set(tx, addr);
    }
  }

  const out: VaultActivityEvent[] = [];
  for (const ev of rawEvents) {
    const topics = Array.isArray(ev.topics) ? ev.topics : [];
    const t0 = typeof ev.topic_0 === "string" ? ev.topic_0 : "";
    const firstTopic = typeof topics[0] === "string" ? topics[0] : "";
    const tag = (t0 || firstTopic).toLowerCase();

    let action: "deposit" | "withdraw" | null = null;
    if (tag === "deposit") action = "deposit";
    else if (tag === "withdraw") action = "withdraw";
    if (!action) continue;

    const dataStr = String(ev.data ?? "");
    const tx = ev.tx_hash ?? ev.transaction_hash ?? null;
    const time = parseEventTime(ev);

    // Account resolution across DeFindex, Upshift/Gami, and Sentora.
    const fromData =
      dataStr.match(/\b(?:depositor|owner|from|user|withdrawer):\s*([GC][A-Z2-7]{55})\b/)?.[1] ?? null;
    const fromTopics =
      [...topics].reverse().find((x): x is string => typeof x === "string" && ANY_ADDR.test(x)) ?? null;
    const account = fromData ?? fromTopics ?? (tx ? burnOwnerByTx.get(tx) ?? null : null);

    const legs: VaultActivityLeg[] = [];
    // 1. DeFindex array forms: `amounts: [...]` or `amounts_withdrawn: [...]`
    const arr = parseNumArray(dataStr, action === "deposit" ? "amounts" : "amounts_withdrawn");
    if (arr && arr.length > 0) {
      for (let i = 0; i < arr.length; i++) {
        const raw = Math.abs(arr[i]);
        if (!(raw > 0)) continue;
        const spec = specs[i] ?? specs[0];
        if (!spec) continue;
        legs.push({
          code: spec.code,
          contract: spec.contract,
          amount: raw / 10 ** spec.decimals,
          priceUsd: spec.priceUsd,
        });
      }
    } else {
      // 2. Single-asset forms: Upshift/Gami (`assets`), Sentora (`amount`), or share fallback (`shares`).
      const spec = specs[0];
      if (!spec) continue;
      const assetsRaw = parseSingleNum(dataStr, "assets") ?? parseSingleNum(dataStr, "amount");
      let amount: number | null = null;
      if (assetsRaw != null && Math.abs(assetsRaw) > 0) {
        amount = Math.abs(assetsRaw) / 10 ** spec.decimals;
      } else {
        const sharesRaw = parseSingleNum(dataStr, "shares");
        if (sharesRaw != null && Math.abs(sharesRaw) > 0) {
          const pps = sharePrice && sharePrice > 0 ? sharePrice : 1;
          amount = (Math.abs(sharesRaw) / 10 ** spec.decimals) * pps;
        }
      }
      if (amount != null && Number.isFinite(amount) && amount > 0) {
        legs.push({
          code: spec.code,
          contract: spec.contract,
          amount,
          priceUsd: spec.priceUsd,
        });
      }
    }

    if (legs.length === 0) continue;

    let usdSum = 0;
    let pricedCount = 0;
    for (const l of legs) {
      if (l.priceUsd != null && Number.isFinite(l.priceUsd)) {
        usdSum += l.amount * l.priceUsd;
        pricedCount++;
      }
    }
    const usd = pricedCount === legs.length && Number.isFinite(usdSum) ? usdSum : null;
    out.push({ type: action, time, account, tx, legs, usd });
  }
  return out;
}

async function fetchViaStellarIndex(
  address: string,
  specs: VaultAssetSpec[],
  sharePrice: number | null,
  limit: number,
): Promise<VaultActivityEvent[]> {
  const raw: RawSiEvent[] = [];
  let cursor: string | null = null;
  // Fetch up to 4 pages (100/page) because vaults interleave mint/burn/rebalance events with deposit/withdraw.
  for (let page = 0; page < 4; page++) {
    const qs = cursor ? `?limit=100&cursor=${encodeURIComponent(cursor)}` : "?limit=100";
    const d = await stellarIndex(`/contracts/${address}${qs}`);
    const batch = Array.isArray(d.events) ? (d.events as RawSiEvent[]) : [];
    raw.push(...batch);
    const decodedSoFar = decodeSiEvents(raw, specs, sharePrice);
    if (decodedSoFar.length >= limit) return decodedSoFar.slice(0, limit);
    cursor = typeof d.next_cursor === "string" && d.next_cursor ? d.next_cursor : null;
    if (!cursor || batch.length === 0) break;
  }
  return decodeSiEvents(raw, specs, sharePrice).slice(0, limit);
}

async function fetchViaRpc(
  address: string,
  specs: VaultAssetSpec[],
  sharePrice: number | null,
  limit: number,
): Promise<VaultActivityEvent[]> {
  const sdk = await import("@stellar/stellar-sdk");
  const events = await withRpc(async (server) => {
    const latest = (await server.getLatestLedger()).sequence;
    const all: Awaited<ReturnType<typeof server.getEvents>>["events"] = [];
    for (const back of [17_280, 115_000]) {
      all.length = 0;
      try {
        let cursor: string | undefined;
        for (let page = 0; page < 30; page++) {
          const r = cursor
            ? await server.getEvents({ cursor, filters: [{ type: "contract", contractIds: [address] }], limit: 500 })
            : await server.getEvents({ startLedger: Math.max(1, latest - back), filters: [{ type: "contract", contractIds: [address] }], limit: 500 });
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

  const out: VaultActivityEvent[] = [];
  for (const ev of events) {
    const topics = ev.topic.map(native);
    const data = native(ev.value);
    const time = ev.ledgerClosedAt ? Date.parse(ev.ledgerClosedAt) : null;
    const names = topics.filter((x): x is string => typeof x === "string").map((x) => x.toLowerCase());
    const action: "deposit" | "withdraw" | null = names.includes("deposit")
      ? "deposit"
      : names.includes("withdraw")
        ? "withdraw"
        : null;
    if (!action || !data || typeof data !== "object" || Array.isArray(data)) continue;
    const d = data as Record<string, unknown>;
    const who = d.depositor ?? d.owner ?? d.from ?? d.user ?? [...topics].reverse().find((x) => typeof x === "string" && ANY_ADDR.test(x));
    const account = typeof who === "string" ? who : null;
    const legs: VaultActivityLeg[] = [];
    const arr = action === "deposit" ? d.amounts : d.amounts_withdrawn;
    if (Array.isArray(arr) && arr.length > 0) {
      for (let i = 0; i < arr.length; i++) {
        const raw = Math.abs(Number(arr[i] ?? 0));
        const spec = specs[i] ?? specs[0];
        if (!(raw > 0) || !spec) continue;
        legs.push({ code: spec.code, contract: spec.contract, amount: raw / 10 ** spec.decimals, priceUsd: spec.priceUsd });
      }
    } else if (specs[0]) {
      const spec = specs[0];
      const raw = d.assets ?? d.amount;
      let amount: number | null = raw != null ? Math.abs(Number(raw)) / 10 ** spec.decimals : null;
      if (!(amount && amount > 0) && d.shares != null) {
        amount = (Math.abs(Number(d.shares)) / 10 ** spec.decimals) * (sharePrice && sharePrice > 0 ? sharePrice : 1);
      }
      if (amount != null && Number.isFinite(amount) && amount > 0) {
        legs.push({ code: spec.code, contract: spec.contract, amount, priceUsd: spec.priceUsd });
      }
    }
    if (!legs.length) continue;
    const allPriced = legs.every((l) => l.priceUsd != null);
    const usd = allPriced ? legs.reduce((s, l) => s + l.amount * (l.priceUsd ?? 0), 0) : null;
    out.push({ type: action, time, account, tx: ev.txHash ?? null, legs, usd });
  }
  return out.reverse().slice(0, limit);
}

export async function vaultActivity(address: string, limit = 50) {
  if (!isContract(address)) return { status: 400, body: { ok: false, error: "vault address required" } };
  const n = Math.min(100, Math.max(10, limit));
  try {
    const out = await withCache(`vaultact:${address}:${n}`, 30_000, async () => {
      const vaults = await getVaults();
      const row = vaults.rows.find((r) => r.address === address) ?? null;
      const contracts = row
        ? [...new Set([row.asset, ...(row.legs?.map((l) => l.asset) ?? [])].filter(isContract))]
        : [];
      const codes = row
        ? [...new Set([row.assetCode, ...(row.legs?.map((l) => l.code) ?? [])].filter(Boolean))]
        : [];
      const [byContractResp, byCodeResp] = await Promise.all([
        contracts.length ? pricesByContract(contracts).catch(() => ({ prices: {} as Record<string, number | null> })) : Promise.resolve({ prices: {} as Record<string, number | null> }),
        codes.length ? livePrices(codes).catch(() => ({ prices: {} as Record<string, number | null> })) : Promise.resolve({ prices: {} as Record<string, number | null> }),
      ]);
      const specs = resolveVaultLegs(row, byContractResp.prices, byCodeResp.prices);
      const sharePrice = row?.sharePrice ?? null;

      let events: VaultActivityEvent[] = [];
      let source: "stellar-index" | "rpc-events" = "stellar-index";
      try {
        events = await fetchViaStellarIndex(address, specs, sharePrice, n);
      } catch {
        events = [];
      }
      if (events.length === 0) {
        source = "rpc-events";
        events = await fetchViaRpc(address, specs, sharePrice, n).catch(() => []);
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
    });
    const v = out.value as {
      events: VaultActivityEvent[];
      volume24hUsd: number;
      avgUsd: number | null;
      source: string;
    } | null;
    return {
      status: 200,
      body: {
        ok: !!v,
        events: v?.events ?? [],
        volume24hUsd: v?.volume24hUsd ?? 0,
        avgUsd: v?.avgUsd ?? null,
        source: v?.source ?? "stellar-index",
      },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message : String(e), events: [] } };
  }
}
