// Token icons for every token in the DEX catalogues (Aqua, Phoenix,
// Soroswap, Sushi), resolved per CONTRACT so a copycat sharing a ticker
// never borrows the real token's logo:
//   1. Soroswap's token list entry for that contract;
//   2. the exact asset's stellar.toml image, as indexed by Stellar Index
//      (asset lookup by contract address).
// Results persist in token_icons (icon, checked_at): each contract is
// looked up once; misses are re-checked weekly. Unknown contracts are filled
// in the background, a few at a time, so a request never waits on hundreds
// of lookups.

import { runInBackground, withCache } from "@seidar/cache";
import { ensureSchema, getPool, inList } from "./db.js";
import { getDexPools, DEX_PROTOCOLS } from "./dex.js";

const LIST_URL = "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json";
const RECHECK_MS = 7 * 24 * 3600_000;

let listIcons: Record<string, string> | null = null;
let listAt = 0;
async function soroswapIcons(): Promise<Record<string, string>> {
  if (listIcons && Date.now() - listAt < 6 * 3600_000) return listIcons;
  try {
    const body = (await fetch(LIST_URL, { signal: AbortSignal.timeout(15000) }).then((r) => r.json())) as {
      assets?: { contract?: string; icon?: string }[];
    };
    const map: Record<string, string> = {};
    for (const a of body.assets ?? []) if (a.contract && a.icon && !map[a.contract]) map[a.contract] = a.icon;
    listIcons = map;
    listAt = Date.now();
  } catch {
    listIcons = listIcons ?? {};
  }
  return listIcons;
}

/** The asset's own published image (stellar.toml via Stellar Index), or null. */
async function indexIcon(contract: string): Promise<string | null> {
  const r = await fetch(`https://api.stellarindex.io/v1/assets/${contract}`, {
    signal: AbortSignal.timeout(12000),
    headers: { accept: "application/json" },
  });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error(`stellar index ${r.status}`);
  const d = (await r.json()) as { data?: { image?: string } };
  const img = d.data?.image || null;
  return img && /^https:\/\//.test(img) ? img : null;
}

let schemaReady = false;
async function schema() {
  if (schemaReady) return;
  await ensureSchema();
  // D1 creates token_icons with the rest of the schema; Postgres adds it here.
  if (!process.env.DATABASE_URL) {
    schemaReady = true;
    return;
  }
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS token_icons (
      contract TEXT PRIMARY KEY,
      icon TEXT,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  schemaReady = true;
}

/** When the running fill started (0: none). Expires: a cancelled Worker request never resets it. */
let filling = 0;
const FILL_MAX_MS = 60_000;
/** Look up icons for contracts not checked recently (background, 2 at a time). */
async function fill(contracts: string[]) {
  if (Date.now() - filling < FILL_MAX_MS || !contracts.length) return;
  const started = (filling = Date.now());
  try {
    const list = await soroswapIcons();
    let i = 0;
    const worker = async () => {
      while (i < contracts.length) {
        const c = contracts[i++];
        let icon: string | null = list[c] ?? null;
        try {
          if (!icon) icon = await indexIcon(c);
        } catch {
          continue; // rate-limited / offline: retried on a later request
        }
        await getPool()
          .query(
            `INSERT INTO token_icons (contract, icon, checked_at) VALUES ($1, $2, $3)
             ON CONFLICT (contract) DO UPDATE SET icon = $2, checked_at = $3`,
            [c, icon, new Date().toISOString()],
          )
          .catch(() => {});
        await new Promise((r) => setTimeout(r, 400));
      }
    };
    await Promise.all([worker(), worker()]);
  } finally {
    if (filling === started) filling = 0;
  }
}

/**
 * Icons for every DEX token: byContract, plus byCode for tickers that map to
 * exactly one contract across the catalogues (safe to look up by code).
 */
export async function dexTokenIcons() {
  try {
    const body = await withCache(
      "tokens:icons:v1",
      5 * 60_000,
      async () => {
        await schema();
        const tokens = new Map<string, string>(); // contract -> code
        const list = await soroswapIcons();
        const dexResults = await Promise.all(DEX_PROTOCOLS.map((p) => getDexPools(p).catch(() => null)));
        for (const d of dexResults) {
          for (const r of d?.rows ?? []) for (const a of r.assets) if (a.contract) tokens.set(a.contract, a.code.toUpperCase());
        }
        const contracts = [...tokens.keys()];
        const rows: { contract: string; icon: string | null; checked_at: Date | string | null }[] = [];
        for (let i = 0; i < contracts.length; i += 90) {
          const part = contracts.slice(i, i + 90);
          const r = await getPool().query<{ contract: string; icon: string | null; checked_at: Date | string | null }>(
            `SELECT contract, icon, checked_at FROM token_icons WHERE contract IN (${inList(part.length, 1)})`,
            part,
          );
          rows.push(...r.rows);
        }
        const known = new Map(rows.map((r) => [r.contract, r]));
        const byContract: Record<string, string> = { ...list };
        for (const c of contracts) {
          const icon = list[c] ?? known.get(c)?.icon ?? null;
          if (icon) byContract[c] = icon;
        }
        const stale = contracts.filter((c) => {
          if (list[c]) return false;
          const k = known.get(c);
          return !k?.checked_at || (!k.icon && Date.now() - new Date(k.checked_at).getTime() > RECHECK_MS);
        });
        runInBackground(fill(stale));
        const codeCount = new Map<string, number>();
        for (const code of tokens.values()) codeCount.set(code, (codeCount.get(code) ?? 0) + 1);
        const byCode: Record<string, string> = {};
        for (const [c, code] of tokens) if (codeCount.get(code) === 1 && byContract[c]) byCode[code] = byContract[c];
        return { ok: true as const, byContract, byCode, pending: stale.length };
      },
      { swr: true },
    );
    return { status: 200, body: body.value ?? { ok: false, error: "unavailable" } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) } };
  }
}
