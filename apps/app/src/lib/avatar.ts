// The one place that decides which default identicon the app uses for wallets without a saved
// profile picture. Every avatar goes through this URL (profile header, search, feed, following,
// discover, account modal and the share card), so changing the provider or style here changes it
// everywhere. Rendering (saved picture, fallbacks) lives in components/common/ProfileAvatar.tsx.

const AVATAR_API = "https://api.dicebear.com/10.x";
const AVATAR_STYLE = "gaze";
const AVATAR_TAGS = "animation";

const AVATAR_PALETTE = [
  "6366f1",
  "0ea5e9",
  "10b981",
  "f59e0b",
  "ec4899",
  "8b5cf6",
  "14b8a6",
  "f97316",
  "3b82f6",
  "06b6d4",
  "84cc16",
  "e11d48",
  "a855f7",
  "22c55e",
  "eab308",
  "fb7185",
] as const;

/** Deterministic FNV-1a hash so a wallet always resolves to the same background color. */
export function avatarBackgroundHex(address: string): string {
  const clean = address.trim().toUpperCase();
  if (!clean) return AVATAR_PALETTE[0];
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return AVATAR_PALETTE[(hash >>> 0) % AVATAR_PALETTE.length];
}

export const avatarBackgroundColor = (address: string): string => `#${avatarBackgroundHex(address)}`;

export function profileAvatarUrl(address: string, animated = true): string {
  const tags = animated && AVATAR_TAGS ? `&tags=${AVATAR_TAGS}` : "";
  const bg = avatarBackgroundHex(address);
  return `${AVATAR_API}/${AVATAR_STYLE}/svg?seed=${encodeURIComponent(address)}&backgroundColor=${bg}${tags}`;
}
