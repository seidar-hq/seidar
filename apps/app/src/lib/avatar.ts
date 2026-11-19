// Default profile pictures: DiceBear's Gaze style, animated preset (10.x, CC0). The same wallet
// always gets the same face, and the seed is the address so no profile row is needed to draw one.

export function dicebearAvatar(address: string, animated = true): string {
  return `https://api.dicebear.com/10.x/gaze/svg?seed=${encodeURIComponent(address)}${animated ? "&tags=animation" : ""}`;
}
