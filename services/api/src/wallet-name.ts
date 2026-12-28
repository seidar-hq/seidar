// Deterministic Fomo-style wallet names (e.g. "FreshMistyTakin"), up to 19 chars so every
// generated name satisfies Seidar's 3–20 character alphanumeric username rule without truncation.

const ADJ_1 = [
  "Fresh", "Bold", "Calm", "Crisp", "Swift", "Bright", "Silent", "Lucky",
  "Keen", "Noble", "Warm", "Cool", "Pure", "Vivid", "Wild", "Brisk",
  "Clear", "Agile", "Daring", "Fierce", "Gentle", "Grand", "Jolly", "Lively",
  "Prime", "Quick", "Rare", "Steady", "True", "Wise", "Zesty", "Amber",
  "Azure", "Coral", "Dawn", "Dusk", "Flint", "Frost", "Golden", "Hyper",
  "Jade", "Lunar", "Mint", "Nova", "Onyx", "Pearl", "Pixel", "Prism",
  "Quartz", "Royal", "Ruby", "Sage", "Silver", "Solar", "Spark", "Star",
  "Steel", "Storm", "Sunny", "Tidal", "Turbo", "Ultra", "Velvet", "Zen",
] as const;

const ADJ_2 = [
  "Misty", "Cosmic", "Copper", "Breezy", "Cloudy", "Craggy", "Dewy", "Drafty",
  "Dreamy", "Dusky", "Dusty", "Early", "Even", "Faint", "Fluffy", "Foggy",
  "Glassy", "Hazy", "Hollow", "Icy", "Lofty", "Mellow", "Mighty", "Mossy",
  "Muted", "Nimble", "Oaken", "Pebbly", "Placid", "Rustic", "Sandy", "Shadow",
  "Silky", "Smoky", "Snowy", "Soft", "Spring", "Starry", "Still", "Stony",
  "Stormy", "Summer", "Tawny", "Timber", "Wavy", "Winter", "Wiry", "Zephyr",
  "Boreal", "Cobalt", "Dense", "Fabled", "Gilded", "Jazzy", "Lavish", "Mystic",
  "Nordic", "Pastel", "Quiet", "Rosy", "Runic", "Secret", "Sleek", "Spry",
] as const;

const NOUNS = [
  "Takin", "Otter", "Lynx", "Heron", "Falcon", "Bison", "Badger", "Condor",
  "Crane", "Dingo", "Eagle", "Ferret", "Finch", "Fox", "Gecko", "Hare",
  "Hawk", "Ibex", "Jackal", "Jay", "Kestrel", "Kiwi", "Koala", "Lark",
  "Lemur", "Loon", "Macaw", "Marten", "Mink", "Moose", "Newt", "Ocelot",
  "Orca", "Osprey", "Owl", "Panda", "Panther", "Puffin", "Puma", "Quail",
  "Raven", "Robin", "Seal", "Serval", "Shark", "Sloth", "Snipe", "Stoat",
  "Swan", "Tapir", "Tern", "Tiger", "Toucan", "Viper", "Vole", "Walrus",
  "Weasel", "Whale", "Wolf", "Wombat", "Wren", "Yak", "Zebra", "Alpaca",
  "Bobcat", "Caribou", "Cougar", "Coyote", "Crow", "Dolphin", "Dove", "Elk",
  "Emu", "Fawn", "Gannet", "Gazelle", "Gibbon", "Gopher", "Grouse", "Gull",
  "Harrier", "Hound", "Hyena", "Iguana", "Impala", "Jaguar", "Kudu", "Leopard",
  "Marmot", "Meerkat", "Merlin", "Monkey", "Narwhal", "Numbat", "Okapi", "Opossum",
  "Oryx", "Pelican", "Penguin", "Petrel", "Pika", "Plover", "Pony", "Raccoon",
  "Ram", "Rooster", "Salmon", "Shrike", "Skink", "Snapper", "Sparrow", "Squid",
  "Stag", "Stork", "Swallow", "Tarsier", "Thrush", "Trout", "Turtle", "Urchin",
  "Vulture", "Wahoo", "Warbler", "Wasp", "Wildcat", "Wrasse", "Cheetah", "Manta",
] as const;

function fnv1a(input: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Avalanche mix so nearby addresses spread uniformly.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic 3-word handle for a Stellar address; increment `nonce` to resolve rare collisions. */
export function deterministicWalletName(address: string, nonce = 0): string {
  const key = nonce === 0 ? address : `${address}#${nonce}`;
  const h1 = fnv1a(key, 0x811c9dc5);
  const h2 = fnv1a(key, 0x9e3779b9);
  const h3 = fnv1a(key, 0x27d4eb2d);
  return `${ADJ_1[h1 % ADJ_1.length]}${ADJ_2[h2 % ADJ_2.length]}${NOUNS[h3 % NOUNS.length]}`;
}

/** True when `name` matches one of the legacy auto-generated handles previously assigned to `address`. */
export function isGeneratedWalletName(address: string, name: string | null | undefined): boolean {
  const clean = name?.trim().toLowerCase();
  if (!clean || !address) return false;
  for (let nonce = 0; nonce < 32; nonce++) {
    const base = deterministicWalletName(address, nonce);
    const candidate = nonce < 24 ? base : `${base.slice(0, 15)}${address.slice(-4)}${nonce - 24}`;
    if (candidate.toLowerCase() === clean) return true;
  }
  return false;
}

/** Returns `name` only when it is a user-chosen Seidar username (strips legacy auto-generated handles). */
export function cleanProfileUsername(address: string, name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  return isGeneratedWalletName(address, trimmed) ? null : trimmed;
}
