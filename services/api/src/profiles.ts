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

/** Public profiles for up to 100 wallets: { [address]: { username, avatar } }. */
export async function getProfiles(addresses: string[]) {
  const list = [...new Set(addresses.filter(isWallet))].slice(0, 100);
  if (!list.length) return { status: 200, body: { ok: true, profiles: {} } };
  try {
    await ensureSchema();
    const marks = list.map((_, i) => `$${i + 1}`).join(", ");
    const { rows } = await getPool().query<Row>(`SELECT address, username, avatar FROM profiles WHERE address IN (${marks})`, list);
    const profiles: Record<string, { username: string | null; avatar: string | null }> = {};
    for (const r of rows) profiles[r.address] = { username: r.username, avatar: r.avatar };
    return { status: 200, body: { ok: true, profiles } };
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
    const nextName = username === undefined ? (cur?.username ?? null) : username || null;
    const nextAvatar = avatar === undefined ? (cur?.avatar ?? null) : avatar || null;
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

const tokenIdOk = (t: string) => /^(XLM|[A-Za-z0-9]{1,12}(:G[A-Z2-7]{55})?|C[A-Z2-7]{55})$/.test(t);

/** The caller's starred tokens (private: needs the wallet session). */
export async function getWatchlist(address: string, authHeader: string | undefined) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ token: string }>("SELECT token FROM token_watchlist WHERE address = $1 ORDER BY created_at DESC", [address]);
    return { status: 200, body: { ok: true, tokens: rows.map((r) => r.token) } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}

/** Replace the caller's starred tokens with `tokens` (the app sends its whole list). */
export async function saveWatchlist(address: string, authHeader: string | undefined, body: { tokens?: unknown }) {
  if (!isWallet(address)) return { status: 400, body: { ok: false, error: "invalid address" } };
  if (!(await checkSession(address, bearer(authHeader)))) return { status: 401, body: { ok: false, error: "sign-in required" } };
  const tokens = Array.isArray(body.tokens) ? [...new Set(body.tokens.map(String).filter(tokenIdOk))].slice(0, WATCH_MAX) : null;
  if (!tokens) return { status: 400, body: { ok: false, error: "tokens must be a list" } };
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query("DELETE FROM token_watchlist WHERE address = $1", [address]);
    // Oldest first, so ORDER BY created_at DESC returns the app's order (newest star first).
    const base = Date.now();
    for (let i = tokens.length - 1, k = 0; i >= 0; i--, k++) {
      await pool.query("INSERT INTO token_watchlist (address, token, created_at) VALUES ($1, $2, $3)", [address, tokens[i], new Date(base + k).toISOString()]);
    }
    return { status: 200, body: { ok: true, tokens } };
  } catch {
    return { status: 200, body: { ok: false, error: "db-unavailable" } };
  }
}
