// The one place that decides which default identicon the app uses for wallets without a saved
// profile picture. Every avatar goes through this URL (profile header, search, feed, following,
// discover, account modal and the share card), so changing the provider or style here changes it
// everywhere. Rendering (saved picture, fallbacks) lives in components/common/ProfileAvatar.tsx.

const AVATAR_API = "https://api.dicebear.com/10.x";
const AVATAR_STYLE = "gaze";
const AVATAR_TAGS = "animation";

export function profileAvatarUrl(address: string, animated = true): string {
  const tags = animated && AVATAR_TAGS ? `&tags=${AVATAR_TAGS}` : "";
  return `${AVATAR_API}/${AVATAR_STYLE}/svg?seed=${encodeURIComponent(address)}${tags}`;
}
