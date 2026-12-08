export const PREDICT_CATEGORY_IDS = [
  "trending",
  "politics",
  "sports",
  "crypto",
  "esports",
  "finance",
  "tech",
  "culture",
  "economy",
  "weather",
  "mentions",
] as const;

export type PredictCategoryId = (typeof PREDICT_CATEGORY_IDS)[number];

export type HubCategoryId = "economy" | "finance" | "politics" | "tech" | "culture" | "weather";

export function isHubCategory(cat: string): cat is HubCategoryId {
  return cat === "economy" || cat === "finance" || cat === "politics" || cat === "tech" || cat === "culture" || cat === "weather";
}

export const PREDICT_CATEGORIES: ReadonlyArray<{
  id: PredictCategoryId;
  label: string;
  dividerAfter?: boolean;
}> = [
  { id: "trending", label: "Trending", dividerAfter: true },
  { id: "politics", label: "Politics" },
  { id: "sports", label: "Sports" },
  { id: "crypto", label: "Crypto" },
  { id: "esports", label: "Esports" },
  { id: "finance", label: "Finance" },
  { id: "tech", label: "Tech" },
  { id: "culture", label: "Culture" },
  { id: "economy", label: "Economy" },
  { id: "weather", label: "Weather" },
  { id: "mentions", label: "Mentions" },
];

const VALID_CATEGORY_SET = new Set<string>(PREDICT_CATEGORY_IDS);

export function categoryFromPathname(pathname: string | null | undefined): PredictCategoryId {
  if (!pathname) return "trending";
  const match = /^\/(?:trade|trade-swap)\/predict\/([^/?#]+)/i.exec(pathname);
  const seg = match?.[1]?.toLowerCase() ?? "";
  if (seg === "fast") return "crypto";
  if (seg === "iran" || seg === "geopolitics" || seg === "elections") return "politics";
  if (seg === "art") return "culture";
  if (seg === "breaking" || seg === "new") return "trending";
  return VALID_CATEGORY_SET.has(seg) ? (seg as PredictCategoryId) : "trending";
}
