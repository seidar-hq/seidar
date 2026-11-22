// Logo URL for a classic asset (CODE:ISSUER): Soroswap's token list first, then the issuer's
// stellar.toml image as indexed by Stellar Index. Matched on code AND issuer so a copycat ticker
// never borrows a real token's logo. Memory-cached; misses are retried after a day.

const LIST_URL = "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json";
const HIT_TTL = 7 * 24 * 3600_000;
const MISS_TTL = 24 * 3600_000;

const cache = new Map<string, { at: number; url: string | null }>();
let list: { at: number; map: Map<string, string> } | null = null;

async function soroswapList(): Promise<Map<string, string>> {
  if (list && Date.now() - list.at < 6 * 3600_000) return list.map;
  const map = new Map<string, string>();
  try {
    const body = (await fetch(LIST_URL, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json())) as {
      assets?: { code?: string; issuer?: string; icon?: string }[];
    };
    for (const a of body.assets ?? [])
      if (a.code && a.issuer && a.icon) map.set(`${a.code.toUpperCase()}:${a.issuer}`, a.icon);
  } catch {
    if (list) return list.map;
  }
  list = { at: Date.now(), map };
  return map;
}

async function indexImage(code: string, issuer: string): Promise<string | null> {
  try {
    const r = await fetch(`https://api.stellarindex.io/v1/assets/${code}-${issuer}/metadata`, {
      signal: AbortSignal.timeout(12_000),
      headers: { accept: "application/json" },
    });
    if (!r.ok) return null;
    // The token's own image only: an org logo is the issuer's company logo, not the token's.
    const j = (await r.json()) as { data?: { image?: string } };
    return j.data?.image || null;
  } catch {
    return null;
  }
}

export async function tokenLogo(code: string, issuer: string): Promise<string | null> {
  const upper = code.toUpperCase();
  const key = `${upper}:${issuer}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.url ? HIT_TTL : MISS_TTL)) return hit.url;

  const { getMarketAssets } = await import("./market.js");
  const market = await getMarketAssets().catch(() => null);
  const listed =
    market && "assets" in market.body
      ? market.body.assets?.find((a) => a.code.toUpperCase() === upper && a.issuer === issuer)?.icon ?? null
      : null;

  // Stellar Expert serves images from its CDN; prefer cached/direct HTTPS Soroswap list entries
  // before hitting Stellar Index remotely, and fall back to slow IPFS entries last.
  const listUrl = (await soroswapList()).get(key) ?? null;
  const directList = listUrl && /^https:\/\//.test(listUrl) && !/\/ipfs\//.test(listUrl) ? listUrl : null;
  const url = listed ?? directList ?? (await indexImage(code, issuer)) ?? listUrl;
  cache.set(key, { at: Date.now(), url: url && (/^https:\/\//.test(url) || /^ipfs:\/\//.test(url)) ? url : null });
  return cache.get(key)!.url;
}
