// Profiles and the token watchlist, kept per wallet.
//
// Reads of a profile (username, picture) are public: they show beside a wallet anywhere in the app.
// Writes need a wallet session (auth.ts: SEP-53 signed challenge -> bearer token), so only the
// owner can claim a username or change a picture. The watchlist is private to its owner.
//
// Usernames are unique ignoring case (profiles.username_key has a UNIQUE index: the database is
// the final judge, so two people racing for one name can't both get it).

import { checkSession } from "./auth.js";
import { ensureSchema, getPool } from "./db.js";
import { initFollowCursor } from "./follow-alerts.js";
import { deterministicWalletName } from "./wallet-name.js";

const isWallet = (v: string) => /^G[A-Z2-7]{55}$/.test(v);

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
const USERNAME_RE = /^[A-Za-z0-9_.]+$/;
/** Names that would read as Seidar staff or a system account. */
const RESERVED = new Set([
  "seidar", "admin", "administrator", "support", "help", "team", "official", "staff", "mod", "moderator",
  "system", "root", "stellar", "sdf", "security", "wallet", "api", "null", "undefined", "anonymous", "me", "you",
]);
/** Picture: a data URL of an image, small enough for a row (the app sends a 256px JPEG, ~20 KB). */
const AVATAR_MAX = 160_000;
const AVATAR_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const WATCH_MAX = 200;

export const usernameKey = (name: string) => name.trim().toLowerCase();

/** Why a username can't be used (null = fine). */
export function usernameProblem(raw: string): string | null {
  const name = raw.trim();
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) return `Use ${USERNAME_MIN}–${USERNAME_MAX} characters`;
  if (!USERNAME_RE.test(name)) return "Letters, numbers, underscores and dots only";
  if (/^[._]|[._]$/.test(name) || /[._]{2}/.test(name)) return "Dots and underscores can't start, end or repeat";
  if (RESERVED.has(usernameKey(name)) || usernameKey(name).startsWith("seidar")) return "That name is reserved";
  if (/^g[a-z2-7]{20,}$/i.test(name)) return "A username can't look like a wallet address";
  return null;
}

const bearer = (h: string | undefined | null) => (h && /^Bearer\s+(.+)$/i.exec(h)?.[1]?.trim()) || null;

type Row = { address: string; username: string | null; avatar: string | null };

/** Pick the first deterministic handle for `address` not currently held by another wallet. */
async function pickFreeDefaultName(pool: ReturnType<typeof getPool>, address: string, startNonce = 0): Promise<{ name: string; nonce: number }> {
  for (let nonce = startNonce; nonce < 32; nonce++) {
    const base = deterministicWalletName(address, nonce);
    const candidate = nonce < 24 ? base : `${base.slice(0, 15)}${address.slice(-4)}${nonce - 24}`;
    const taken = await pool.query<{ address: string }>("SELECT address FROM profiles WHERE username_key = $1 LIMIT 1", [usernameKey(candidate)]);
    if (taken.rows.length === 0 || taken.rows[0].address === address) return { name: candidate, nonce };
  }
  return { name: deterministicWalletName(address, 0), nonce: 0 };
}

/**
 * Assign a deterministic, non-conflicting username to `address` when it has none yet.
 * Retries higher nonces on unique-key collision so two wallets never receive the same handle.
 */
async function assignDefaultUsername(pool: ReturnType<typeof getPool>, address: string, hasRow: boolean): Promise<string> {
  const now = new Date().toISOString();
  for (let start = 0; start < 32; ) {
    const { name: candidate, nonce } = await pickFreeDefaultName(pool, address, start);
    start = nonce + 1;
    const key = usernameKey(candidate);
    try {
      if (hasRow) {
        await pool.query(
          "UPDATE profiles SET username = $1, username_key = $2, updated_at = $3 WHERE address = $4 AND username IS NULL",
          [candidate, key, now, address],
        );
      } else {
        await pool.query(
          `INSERT INTO profiles (address, username, username_key, avatar, updated_at)
           VALUES ($1, $2, $3, NULL, $4)
           ON CONFLICT (address) DO UPDATE SET
             username = COALESCE(profiles.username, EXCLUDED.username),
             username_key = COALESCE(profiles.username_key, EXCLUDED.username_key)`,
          [address, candidate, key, now],
        );
      }
      const check = await pool.query<{ username: string | null }>("SELECT username FROM profiles WHERE address = $1", [address]);
      if (check.rows[0]?.username) return check.rows[0].username;
      return candidate;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/unique|constraint/i.test(msg)) continue;
      throw e;
    }
  }
  return deterministicWalletName(address, 0);
}

/** Public profiles for up to 100 wallets: { [address]: { username, avatar } }. */
export async function getProfiles(addresses: string[]) {
  const list = [...new Set(addresses.filter(isWallet))].slice(0, 100);
  if (!list.length) return { status: 200, body: { ok: true, profiles: {} } };
  try {
    await ensureSchema();
    const pool = getPool();
    const marks = list.map((_, i) => `$${i + 1}`).join(", ");
    const { rows } = await pool.query<Row>(`SELECT address, username, avatar FROM profiles WHERE address IN (${marks})`, list);
    const byAddr = new Map(rows.map((r) => [r.address, r]));
    const profiles: Record<string, { username: string | null; avatar: string | null }> = {};
    for (const addr of list) {
      const existing = byAddr.get(addr);
      const username = existing?.username ?? (await assignDefaultUsername(pool, addr, Boolean(existing)));
      profiles[addr] = { username, avatar: existing?.avatar ?? null };
    }
    return { status: 200, body: { ok: true, profiles } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/**
 * People search: usernames (contains) and wallet addresses (prefix, or the exact wallet even before
 * it has a profile). Up to 10 hits; a wallet prefix is only searched for profile holders.
 */
export async function searchProfiles(raw: string) {
  const q = raw.trim();
  const nameKey = q.toLowerCase();
  const addressQ = q.toUpperCase();
  // Wallet prefixes contain no LIKE wildcards; usernames can contain `_` (escaped below).
  const canName = q.length >= 2 && q.length <= USERNAME_MAX && USERNAME_RE.test(q);
  const canAddress = /^G[A-Z2-7]{2,55}$/.test(addressQ);
  if (!canName && !canAddress) return { status: 200, body: { ok: true, results: [] } };
  try {
    await ensureSchema();
    const pool = getPool();
    const results: Row[] = [];
    const seen = new Set<string>();
    const add = (r: Row) => {
      if (results.length >= 10 || seen.has(r.address)) return;
      seen.add(r.address);
      results.push(r);
    };
    const byAddress = async () => {
      if (!canAddress) return;
      const { rows } = await pool.query<Row>(
        "SELECT address, username, avatar FROM profiles WHERE address LIKE $1 || '%' ORDER BY (address = $2) DESC, updated_at DESC LIMIT 10",
        [addressQ, addressQ],
      );
      rows.forEach(add);
      // A full wallet is findable by address even before it has a profile: assign its default handle.
      if (isWallet(addressQ) && !seen.has(addressQ) && results.length < 10) {
        seen.add(addressQ);
        const username = await assignDefaultUsername(pool, addressQ, false);
        results.push({ address: addressQ, username, avatar: null });
      }
    };
    const byName = async () => {
      if (!canName) return;
      // `_` is legal in usernames but a LIKE wildcard: escape it so the search is literal.
      const pattern = nameKey.replace(/\\/g, "\\\\").replace(/_/g, "\\_");
      const { rows } = await pool.query<Row>(
        "SELECT address, username, avatar FROM profiles WHERE username_key LIKE '%' || $1 || '%' ESCAPE '\\' ORDER BY (username_key = $2) DESC, (username_key LIKE $1 || '%' ESCAPE '\\') DESC, updated_at DESC LIMIT 10",
        [pattern, nameKey],
      );
      rows.forEach(add);
    };
    // A wallet-looking term leads with wallets; a name leads with names.
    if (canAddress && !canName) await byAddress();
    else if (canName && !canAddress) await byName();
    else {
      await byAddress();
      await byName();
    }
    for (const r of results) {
      if (!r.username) r.username = await assignDefaultUsername(pool, r.address, true);
    }
    return { status: 200, body: { ok: true, results } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Is this username free (for `address`, its own current name counts as free)? */
export async function usernameAvailable(name: string, address?: string) {
  const problem = usernameProblem(name);
  if (problem) return { status: 200, body: { ok: true, available: false, reason: problem } };
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ address: string }>("SELECT address FROM profiles WHERE username_key = $1 LIMIT 1", [usernameKey(name)]);
    const taken = rows.length > 0 && rows[0].address !== address;
    return { status: 200, body: { ok: true, available: !taken, ...(taken ? { reason: "That username is taken" } : {}) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/**
 * Save the caller's profile. `username`: a new name, "" to clear it, absent to keep it.
 * `avatar`: a data URL, "" to clear it, absent to keep it.
 */
export async function saveProfile(address: string, authHeader: string | undefined, body: { username?: unknown; avatar?: unknown }) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  const username = body.username === undefined ? undefined : String(body.username ?? "").trim();
  const avatar = body.avatar === undefined ? undefined : String(body.avatar ?? "");
  if (username) {
    const problem = usernameProblem(username);
    if (problem) return { status: 400, body: { ok: false, error: problem } };
  }
  if (avatar && (avatar.length > AVATAR_MAX || !AVATAR_RE.test(avatar))) return { status: 400, body: { ok: false, error: "Picture must be an image under 120 KB" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const cur = (await pool.query<Row>("SELECT address, username, avatar FROM profiles WHERE address = $1", [address])).rows[0] ?? null;
    const nextAvatar = avatar === undefined ? (cur?.avatar ?? null) : avatar || null;
    // Absent -> keep existing (or assign deterministic default); "" -> reset to deterministic default.
    const nextName =
      username === undefined
        ? (cur?.username ?? (await pickFreeDefaultName(pool, address)).name)
        : username || (await pickFreeDefaultName(pool, address)).name;
    if (nextName) {
      const taken = await pool.query<{ address: string }>("SELECT address FROM profiles WHERE username_key = $1 AND address <> $2 LIMIT 1", [usernameKey(nextName), address]);
      if (taken.rows.length) return { status: 409, body: { ok: false, error: "That username is taken" } };
    }
    const now = new Date().toISOString();
    try {
      if (cur) {
        await pool.query("UPDATE profiles SET username = $1, username_key = $2, avatar = $3, updated_at = $4 WHERE address = $5", [nextName, nextName ? usernameKey(nextName) : null, nextAvatar, now, address]);
      } else {
        await pool.query("INSERT INTO profiles (address, username, username_key, avatar, updated_at) VALUES ($1, $2, $3, $4, $5)", [address, nextName, nextName ? usernameKey(nextName) : null, nextAvatar, now]);
      }
    } catch (e) {
      // The unique index caught a race for the same name.
      if (/unique|constraint/i.test(e instanceof Error ? e.message : String(e))) return { status: 409, body: { ok: false, error: "That username is taken" } };
      throw e;
    }
    return { status: 200, body: { ok: true, profile: { username: nextName, avatar: nextAvatar } } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Followers/following counts for `address`, and (for a viewer) whether it follows them and has alerts on. */
async function followCounts(address: string, viewer?: string) {
  const pool = getPool();
  const [followers, following] = await Promise.all([
    pool.query<{ n: number | string }>("SELECT COUNT(*) AS n FROM follows WHERE followee = $1", [address]),
    pool.query<{ n: number | string }>("SELECT COUNT(*) AS n FROM follows WHERE follower = $1", [address]),
  ]);
  let isFollowing = false;
  let notify = false;
  if (viewer && isWallet(viewer) && viewer !== address) {
    const { rows } = await pool.query<{ notify: number | boolean }>(
      "SELECT notify FROM follows WHERE follower = $1 AND followee = $2 LIMIT 1",
      [viewer, address],
    );
    isFollowing = rows.length > 0;
    notify = Boolean(rows[0]?.notify);
  }
  return {
    followers: Number(followers.rows[0]?.n ?? 0),
    following: Number(following.rows[0]?.n ?? 0),
    isFollowing,
    notify,
  };
}

/** Public follow counts; `viewer` (optional) also learns whether it follows `address`. */
export async function getFollows(address: string, viewer?: string) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  try {
    await ensureSchema();
    return { status: 200, body: { ok: true, ...(await followCounts(address, viewer)) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** The wallets `address` follows, newest first, with any profile name/picture: the own profile's
 * Following list. */
export async function getFollowing(address: string) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const { rows } = await pool.query<Row>(
      `SELECT f.followee AS address, p.username, p.avatar
       FROM follows f
       LEFT JOIN profiles p ON p.address = f.followee
       WHERE f.follower = $1
       ORDER BY f.created_at DESC
       LIMIT 200`,
      [address],
    );
    const people = await Promise.all(
      rows.map(async (r) => ({
        ...r,
        username: r.username ?? (await assignDefaultUsername(pool, r.address, false)),
      })),
    );
    return { status: 200, body: { ok: true, people } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Follow (`follow: true`) or unfollow `target` as `address`; needs the follower's wallet session. */
export async function setFollow(address: string, authHeader: string | undefined, target: string, follow: boolean) {
  if (!isWallet(address) || !isWallet(target)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (address === target) return { status: 400, body: { ok: false, error: "You can't follow yourself" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  try {
    await ensureSchema();
    const pool = getPool();
    if (follow) await pool.query("INSERT INTO follows (follower, followee, notify) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING", [address, target]);
    else await pool.query("DELETE FROM follows WHERE follower = $1 AND followee = $2", [address, target]);
    return { status: 200, body: { ok: true, ...(await followCounts(target, address)) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Toggle trade alert notifications (`notify`) for an already-followed wallet `target`. */
export async function setFollowNotify(address: string, authHeader: string | undefined, target: string, notify: boolean) {
  if (!isWallet(address) || !isWallet(target)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (address === target) return { status: 400, body: { ok: false, error: "You can't follow yourself" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const existing = await pool.query("SELECT 1 FROM follows WHERE follower = $1 AND followee = $2 LIMIT 1", [address, target]);
    if (!existing.rows.length) return { status: 400, body: { ok: false, error: "Follow this wallet first" } };
    await pool.query("UPDATE follows SET notify = $3 WHERE follower = $1 AND followee = $2", [address, target, notify ? 1 : 0]);
    if (notify) await initFollowCursor(target);
    return { status: 200, body: { ok: true, ...(await followCounts(target, address)) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

const tokenIdOk = (t: string) => /^(XLM|[A-Za-z0-9]{1,12}(:G[A-Z2-7]{55})?|C[A-Z2-7]{55})$/.test(t);

/** Three default watchlisted tokens seeded for every newly connected wallet. */
export const DEFAULT_WATCHLIST_TOKENS = [
  "XLM",
  "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
] as const;

// Watchlist groups: named lists of related tokens beside Starred (like Jupiter's lists).
export const GROUP_MAX = 9; // + Starred = 10 lists
export const GROUP_NAME_MAX = 15;
export type WatchGroup = { id: string; name: string; tokens: string[] };

/** Clean groups from the app, or null when the shape is wrong. */
function cleanGroups(raw: unknown): WatchGroup[] | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const out: WatchGroup[] = [];
  const ids = new Set<string>();
  for (const g of raw.slice(0, GROUP_MAX)) {
    if (!g || typeof g !== "object") continue;
    const { id, name, tokens } = g as { id?: unknown; name?: unknown; tokens?: unknown };
    const gid = String(id ?? "");
    const gname = String(name ?? "").trim().slice(0, GROUP_NAME_MAX);
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(gid) || !gname || ids.has(gid)) continue;
    ids.add(gid);
    const list = Array.isArray(tokens) ? [...new Set(tokens.map(String).filter(tokenIdOk))].slice(0, WATCH_MAX) : [];
    out.push({ id: gid, name: gname, tokens: list });
  }
  return out;
}

function parseGroupsJson(raw: string | undefined): WatchGroup[] {
  if (!raw) return [];
  try {
    return cleanGroups(JSON.parse(raw)) ?? [];
  } catch {
    return [];
  }
}

async function readGroups(address: string): Promise<WatchGroup[]> {
  const { rows } = await getPool().query<{ groups: string }>("SELECT groups FROM watchlist_groups WHERE address = $1", [address]);
  return parseGroupsJson(rows[0]?.groups);
}

/** The caller's starred tokens and groups (private: needs the wallet session). */
export async function getWatchlist(address: string, authHeader: string | undefined) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const [{ rows }, { rows: groupRows }] = await Promise.all([
      pool.query<{ token: string }>("SELECT token FROM token_watchlist WHERE address = $1 ORDER BY created_at DESC", [address]),
      pool.query<{ groups: string }>("SELECT groups FROM watchlist_groups WHERE address = $1", [address]),
    ]);
    const initialized = rows.length > 0 || groupRows.length > 0;
    const groups = parseGroupsJson(groupRows[0]?.groups);
    if (!initialized) {
      return { status: 200, body: { ok: true, tokens: [...DEFAULT_WATCHLIST_TOKENS], groups: [], initialized: false } };
    }
    return { status: 200, body: { ok: true, tokens: rows.map((r) => r.token), groups, initialized: true } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/**
 * Replace the caller's starred tokens with `tokens` (the app sends its whole list), and, when
 * `groups` is sent, their groups too (also the whole list; omitted = left as they are).
 */
export async function saveWatchlist(address: string, authHeader: string | undefined, body: { tokens?: unknown; groups?: unknown }) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  const tokens = Array.isArray(body.tokens) ? [...new Set(body.tokens.map(String).filter(tokenIdOk))].slice(0, WATCH_MAX) : null;
  if (!tokens) return { status: 400, body: { ok: false, error: "tokens must be a list" } };
  const groups = cleanGroups(body.groups);
  if (body.groups !== undefined && !groups) return { status: 400, body: { ok: false, error: "groups must be a list" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const now = new Date().toISOString();
    if (groups) {
      await pool.query("DELETE FROM watchlist_groups WHERE address = $1", [address]);
      await pool.query("INSERT INTO watchlist_groups (address, groups, updated_at) VALUES ($1, $2, $3)", [address, JSON.stringify(groups), now]);
    } else {
      // Ensure a sentinel row exists so saving an empty watchlist still records initialization.
      const existing = await pool.query("SELECT 1 FROM watchlist_groups WHERE address = $1 LIMIT 1", [address]);
      if (!existing.rows.length) {
        await pool.query("INSERT INTO watchlist_groups (address, groups, updated_at) VALUES ($1, $2, $3)", [address, "[]", now]);
      }
    }
    await pool.query("DELETE FROM token_watchlist WHERE address = $1", [address]);
    // Oldest first, so ORDER BY created_at DESC returns the app's order (newest star first).
    const base = Date.now();
    for (let i = tokens.length - 1, k = 0; i >= 0; i--, k++) {
      await pool.query("INSERT INTO token_watchlist (address, token, created_at) VALUES ($1, $2, $3)", [address, tokens[i], new Date(base + k).toISOString()]);
    }
    return { status: 200, body: { ok: true, tokens, groups: groups ?? (await readGroups(address)) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

export const PORTFOLIO_WALLETS_MAX = 5;
const PORTFOLIO_NAME_MAX = 32;
const PORTFOLIOS_MAX = 25;

type SavedWallet = { address: string; walletId: string; name: string; peer?: { name: string; icon?: string } };
type SavedPortfolio = { id: string; name: string; wallets: string[] };
export type WorkspaceState = {
  wallets: SavedWallet[];
  portfolios: SavedPortfolio[];
  activeId: string;
  portfolioView: string;
};

function cleanWorkspace(raw: unknown): WorkspaceState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { wallets?: unknown; portfolios?: unknown; activeId?: unknown; portfolioView?: unknown };
  const walletsIn = Array.isArray(obj.wallets) ? obj.wallets : [];
  const wallets: SavedWallet[] = [];
  const walletAddrs = new Set<string>();
  for (const w of walletsIn) {
    if (!w || typeof w !== "object") continue;
    const item = w as { address?: unknown; walletId?: unknown; name?: unknown; peer?: unknown };
    const addr = String(item.address ?? "").trim().toUpperCase();
    const walletId = String(item.walletId ?? "").trim().slice(0, 32);
    if (!isWallet(addr) || !walletId || walletAddrs.has(addr)) continue;
    walletAddrs.add(addr);
    const name = String(item.name ?? "").trim().slice(0, 40);
    const p = item.peer && typeof item.peer === "object" ? (item.peer as { name?: unknown; icon?: unknown }) : null;
    const peer = p && typeof p.name === "string" && p.name.trim() ? { name: p.name.trim().slice(0, 40), ...(typeof p.icon === "string" && p.icon.startsWith("http") ? { icon: p.icon.slice(0, 300) } : {}) } : undefined;
    wallets.push({ address: addr, walletId, name, ...(peer ? { peer } : {}) });
  }

  const portfoliosIn = Array.isArray(obj.portfolios) ? obj.portfolios : [];
  const portfolios: SavedPortfolio[] = [];
  const pids = new Set<string>();
  const assigned = new Set<string>();
  for (const p of portfoliosIn.slice(0, PORTFOLIOS_MAX)) {
    if (!p || typeof p !== "object") continue;
    const item = p as { id?: unknown; name?: unknown; wallets?: unknown };
    const id = String(item.id ?? "").trim().slice(0, 32);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || pids.has(id)) continue;
    pids.add(id);
    const rawName = String(item.name ?? "").trim().slice(0, PORTFOLIO_NAME_MAX);
    const name = rawName && rawName !== "My Portfolio" ? rawName : `Portfolio ${portfolios.length + 1}`;
    const members = Array.isArray(item.wallets)
      ? item.wallets
          .map((a) => String(a).trim().toUpperCase())
          .filter((a) => walletAddrs.has(a) && !assigned.has(a))
          .slice(0, PORTFOLIO_WALLETS_MAX)
      : [];
    members.forEach((a) => assigned.add(a));
    portfolios.push({ id, name, wallets: members });
  }
  if (!portfolios.length) portfolios.push({ id: "p1", name: "Portfolio 1", wallets: [] });

  const orphans = wallets.map((w) => w.address).filter((a) => !assigned.has(a));
  for (const a of orphans) {
    const slot = portfolios.find((p) => p.wallets.length < PORTFOLIO_WALLETS_MAX);
    if (slot) slot.wallets.push(a);
    else if (portfolios.length < PORTFOLIOS_MAX) portfolios.push({ id: `p${portfolios.length + 1}`, name: `Portfolio ${portfolios.length + 1}`, wallets: [a] });
  }

  const rawActive = String(obj.activeId ?? "");
  const activeId = portfolios.some((p) => p.id === rawActive) ? rawActive : portfolios[0].id;
  const active = portfolios.find((p) => p.id === activeId)!;
  const rawView = String(obj.portfolioView ?? "all");
  const portfolioView = rawView === "all" || active.wallets.includes(rawView) ? rawView : "all";
  return { wallets, portfolios, activeId, portfolioView };
}

/** Read the caller's saved portfolios, linked wallets and active selection from DB. */
export async function getWorkspace(address: string, authHeader: string | undefined) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ state: string }>("SELECT state FROM user_portfolios WHERE address = $1", [address]);
    if (!rows.length) return { status: 200, body: { ok: true, state: null } };
    try {
      return { status: 200, body: { ok: true, state: cleanWorkspace(JSON.parse(rows[0].state)) } };
    } catch {
      return { status: 200, body: { ok: true, state: null } };
    }
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Save the caller's portfolios, linked wallets (max 5 per portfolio) and active selection to DB. */
export async function saveWorkspace(address: string, authHeader: string | undefined, body: unknown) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  const state = cleanWorkspace(body);
  if (!state) return { status: 400, body: { ok: false, error: "invalid workspace state" } };
  try {
    await ensureSchema();
    const pool = getPool();
    const now = new Date().toISOString();
    const json = JSON.stringify(state);
    await pool.query(
      `INSERT INTO user_portfolios (address, state, updated_at) VALUES ($1, $2, $3)
       ON CONFLICT (address) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
      [address, json, now],
    );
    return { status: 200, body: { ok: true, state } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}
