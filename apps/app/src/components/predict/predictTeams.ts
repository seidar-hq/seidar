import type { PredictEvent, PredictMarket, PredictTeamInfo } from "./usePredict";

export type FastCryptoMeta = {
  asset: "BTC" | "ETH" | "SOL" | "XRP";
  intervalSec: 300 | 900;
  intervalLabel: "5m" | "15m";
  startTime: number;
  endTime: number;
};

export type SpotCoinId = "BNB" | "BTC" | "DOGE" | "ETH" | "HYPE" | "SOL" | "XRP";

export type CryptoPriceMarketMeta = {
  asset: SpotCoinId;
  name: string;
  chartColor: string;
  defaultRange: "1h" | "6h" | "1d" | "1w" | "1m" | "max";
};

export type TeamVisual = {
  abbr: string;
  bg: string;
  buttonBg: string;
  buttonText: string;
  chartColor: string;
  logo: string | null;
  fallbackLogo?: string | null;
  record?: string | null;
};

export type SportsMarketGroup = "moneyline" | "spreads" | "totals" | "props";

export type ResolvedMatchup = {
  kind: "two-way" | "three-way" | "two-market-h2h";
  primaryMarket: PredictMarket;
  leftName: string;
  rightName: string;
  leftProb: number;
  rightProb: number;
  drawProb: number | null;
  leftTokenId: string;
  rightTokenId: string;
  drawTokenId: string | null;
  leftMarket: PredictMarket;
  rightMarket: PredictMarket;
  drawMarket: PredictMarket | null;
  leftVisual: TeamVisual;
  rightVisual: TeamVisual;
  color0: string;
  color1: string;
};

type StaticTeamEntry = { abbr: string; bg: string; chartColor: string; logo?: string };

const soccerLogo = (id: number) => `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png`;

const TEAM_MAP: Record<string, StaticTeamEntry> = {
  // NFL (US pro league uses 3-letter Polymarket badges / abbreviation tiles)
  buccaneers: { abbr: "TB", bg: "#C8102E", chartColor: "#EF4444" },
  "tampa bay": { abbr: "TB", bg: "#C8102E", chartColor: "#EF4444" },
  lions: { abbr: "DET", bg: "#0076B6", chartColor: "#0EA5E9" },
  detroit: { abbr: "DET", bg: "#0076B6", chartColor: "#0EA5E9" },
  steelers: { abbr: "PIT", bg: "#FFB612", chartColor: "#F59E0B" },
  pittsburgh: { abbr: "PIT", bg: "#FFB612", chartColor: "#F59E0B" },
  eagles: { abbr: "PHI", bg: "#004C54", chartColor: "#10B981" },
  philadelphia: { abbr: "PHI", bg: "#004C54", chartColor: "#10B981" },
  chiefs: { abbr: "KC", bg: "#E31837", chartColor: "#EF4444" },
  bills: { abbr: "BUF", bg: "#00338D", chartColor: "#3B82F6" },
  ravens: { abbr: "BAL", bg: "#241773", chartColor: "#8B5CF6" },
  "49ers": { abbr: "SF", bg: "#AA0000", chartColor: "#EF4444" },
  cowboys: { abbr: "DAL", bg: "#041E42", chartColor: "#38BDF8" },
  packers: { abbr: "GB", bg: "#203731", chartColor: "#22C55E" },
  bears: { abbr: "CHI", bg: "#0B162A", chartColor: "#F97316" },
  saints: { abbr: "NO", bg: "#D3BC8D", chartColor: "#F59E0B" },
  vikings: { abbr: "MIN", bg: "#4F2683", chartColor: "#A855F7" },
  bengals: { abbr: "CIN", bg: "#FB4F14", chartColor: "#F97316" },
  texans: { abbr: "HOU", bg: "#03202F", chartColor: "#38BDF8" },
  chargers: { abbr: "LAC", bg: "#0080C6", chartColor: "#38BDF8" },
  broncos: { abbr: "DEN", bg: "#FB4F14", chartColor: "#F97316" },
  commanders: { abbr: "WAS", bg: "#773141", chartColor: "#F43F5E" },
  seahawks: { abbr: "SEA", bg: "#002244", chartColor: "#22C55E" },
  rams: { abbr: "LAR", bg: "#003594", chartColor: "#3B82F6" },
  dolphins: { abbr: "MIA", bg: "#008E97", chartColor: "#14B8A6" },
  patriots: { abbr: "NE", bg: "#002244", chartColor: "#60A5FA" },
  jets: { abbr: "NYJ", bg: "#125740", chartColor: "#22C55E" },
  giants: { abbr: "NYG", bg: "#0B2265", chartColor: "#3B82F6" },
  raiders: { abbr: "LV", bg: "#27272A", chartColor: "#38BDF8" },
  falcons: { abbr: "ATL", bg: "#A71930", chartColor: "#EF4444" },
  panthers: { abbr: "CAR", bg: "#0085CA", chartColor: "#38BDF8" },
  cardinals: { abbr: "ARI", bg: "#97233F", chartColor: "#F43F5E" },
  browns: { abbr: "CLE", bg: "#FF3C00", chartColor: "#F97316" },
  colts: { abbr: "IND", bg: "#002C5F", chartColor: "#3B82F6" },
  jaguars: { abbr: "JAX", bg: "#006778", chartColor: "#06B6D4" },
  titans: { abbr: "TEN", bg: "#0C2340", chartColor: "#38BDF8" },
  // NBA
  celtics: { abbr: "BOS", bg: "#007A33", chartColor: "#22C55E" },
  lakers: { abbr: "LAL", bg: "#552583", chartColor: "#A855F7" },
  warriors: { abbr: "GSW", bg: "#1D428A", chartColor: "#3B82F6" },
  knicks: { abbr: "NYK", bg: "#F58426", chartColor: "#F97316" },
  nuggets: { abbr: "DEN", bg: "#0E2240", chartColor: "#F59E0B" },
  thunder: { abbr: "OKC", bg: "#007AC1", chartColor: "#38BDF8" },
  mavericks: { abbr: "DAL", bg: "#00538C", chartColor: "#3B82F6" },
  cavaliers: { abbr: "CLE", bg: "#860038", chartColor: "#E11D48" },
  bucks: { abbr: "MIL", bg: "#00471B", chartColor: "#22C55E" },
  sixers: { abbr: "PHI", bg: "#006BB6", chartColor: "#3B82F6" },
  "76ers": { abbr: "PHI", bg: "#006BB6", chartColor: "#3B82F6" },
  heat: { abbr: "MIA", bg: "#98002E", chartColor: "#F43F5E" },
  suns: { abbr: "PHX", bg: "#E56020", chartColor: "#F97316" },
  timberwolves: { abbr: "MIN", bg: "#0C2340", chartColor: "#38BDF8" },
  rockets: { abbr: "HOU", bg: "#CE1141", chartColor: "#EF4444" },
  pacers: { abbr: "IND", bg: "#002D62", chartColor: "#F59E0B" },
  magic: { abbr: "ORL", bg: "#0077C0", chartColor: "#38BDF8" },
  grizzlies: { abbr: "MEM", bg: "#5D76A9", chartColor: "#60A5FA" },
  spurs: { abbr: "SAS", bg: "#27272A", chartColor: "#38BDF8" },
  clippers: { abbr: "LAC", bg: "#C8102E", chartColor: "#EF4444" },
  pistons: { abbr: "DET", bg: "#C8102E", chartColor: "#EF4444" },
  hawks: { abbr: "ATL", bg: "#E03A3E", chartColor: "#EF4444" },
  hornets: { abbr: "CHA", bg: "#1D1160", chartColor: "#06B6D4" },
  nets: { abbr: "BKN", bg: "#27272A", chartColor: "#38BDF8" },
  raptors: { abbr: "TOR", bg: "#CE1141", chartColor: "#EF4444" },
  jazz: { abbr: "UTA", bg: "#002B5C", chartColor: "#38BDF8" },
  pelicans: { abbr: "NOP", bg: "#0C2340", chartColor: "#F59E0B" },
  kings: { abbr: "SAC", bg: "#5A2D81", chartColor: "#A855F7" },
  "trail blazers": { abbr: "POR", bg: "#E03A3E", chartColor: "#EF4444" },
  blazers: { abbr: "POR", bg: "#E03A3E", chartColor: "#EF4444" },
  wizards: { abbr: "WAS", bg: "#002B5C", chartColor: "#3B82F6" },
  // MLB & NHL
  dodgers: { abbr: "LAD", bg: "#005A9C", chartColor: "#3B82F6" },
  yankees: { abbr: "NYY", bg: "#1C2841", chartColor: "#60A5FA" },
  mets: { abbr: "NYM", bg: "#002D72", chartColor: "#F97316" },
  phillies: { abbr: "PHI", bg: "#E81828", chartColor: "#EF4444" },
  braves: { abbr: "ATL", bg: "#CE1141", chartColor: "#EF4444" },
  astros: { abbr: "HOU", bg: "#EB6E1F", chartColor: "#F97316" },
  "red sox": { abbr: "BOS", bg: "#BD3039", chartColor: "#EF4444" },
  cubs: { abbr: "CHC", bg: "#0E3386", chartColor: "#3B82F6" },
  padres: { abbr: "SD", bg: "#2F241D", chartColor: "#F59E0B" },
  oilers: { abbr: "EDM", bg: "#041E42", chartColor: "#F97316" },
  "maple leafs": { abbr: "TOR", bg: "#00205B", chartColor: "#3B82F6" },
  bruins: { abbr: "BOS", bg: "#FFB81C", chartColor: "#F59E0B" },
  rangers: { abbr: "NYR", bg: "#0038A8", chartColor: "#3B82F6" },
  avalanche: { abbr: "COL", bg: "#6F263D", chartColor: "#F43F5E" },
  // Major Soccer Clubs (real official crests + fallback crest URLs)
  arsenal: { abbr: "ARS", bg: "#EF0107", chartColor: "#EF4444", logo: soccerLogo(359) },
  chelsea: { abbr: "CHE", bg: "#034694", chartColor: "#3B82F6", logo: soccerLogo(363) },
  liverpool: { abbr: "LIV", bg: "#C8102E", chartColor: "#EF4444", logo: soccerLogo(364) },
  "man city": { abbr: "MCI", bg: "#6CABDD", chartColor: "#38BDF8", logo: soccerLogo(382) },
  "manchester city": { abbr: "MCI", bg: "#6CABDD", chartColor: "#38BDF8", logo: soccerLogo(382) },
  "man united": { abbr: "MUN", bg: "#DA291C", chartColor: "#EF4444", logo: soccerLogo(360) },
  "manchester united": { abbr: "MUN", bg: "#DA291C", chartColor: "#EF4444", logo: soccerLogo(360) },
  tottenham: { abbr: "TOT", bg: "#132257", chartColor: "#60A5FA", logo: soccerLogo(367) },
  newcastle: { abbr: "NEW", bg: "#241F20", chartColor: "#38BDF8", logo: soccerLogo(361) },
  "aston villa": { abbr: "AVL", bg: "#670E36", chartColor: "#F43F5E", logo: soccerLogo(362) },
  "real madrid": { abbr: "RMA", bg: "#1D4ED8", chartColor: "#60A5FA", logo: soccerLogo(86) },
  barcelona: { abbr: "BAR", bg: "#A50044", chartColor: "#F43F5E", logo: soccerLogo(83) },
  atletico: { abbr: "ATM", bg: "#CB3524", chartColor: "#EF4444", logo: soccerLogo(1068) },
  bayern: { abbr: "BAY", bg: "#DC052D", chartColor: "#EF4444", logo: soccerLogo(132) },
  dortmund: { abbr: "BVB", bg: "#CA8A04", chartColor: "#FACC15", logo: soccerLogo(124) },
  psg: { abbr: "PSG", bg: "#004170", chartColor: "#3B82F6", logo: soccerLogo(160) },
  inter: { abbr: "INT", bg: "#0068A8", chartColor: "#38BDF8", logo: soccerLogo(110) },
  "ac milan": { abbr: "ACM", bg: "#FB090B", chartColor: "#EF4444", logo: soccerLogo(103) },
  juventus: { abbr: "JUV", bg: "#27272A", chartColor: "#38BDF8", logo: soccerLogo(111) },
  napoli: { abbr: "NAP", bg: "#087EC4", chartColor: "#38BDF8", logo: soccerLogo(114) },
};

const FALLBACK_PAIR: [TeamVisual, TeamVisual] = [
  { abbr: "T1", bg: "#0284C7", buttonBg: "#2563EB", buttonText: "#FFFFFF", chartColor: "#38BDF8", logo: null, fallbackLogo: null },
  { abbr: "T2", bg: "#DC2626", buttonBg: "#DC2626", buttonText: "#FFFFFF", chartColor: "#EF4444", logo: null, fallbackLogo: null },
];

export function isYesNoMarket(market: PredictMarket | null | undefined): boolean {
  if (!market) return true;
  const o0 = (market.outcomes[0] ?? "Yes").trim().toLowerCase();
  const o1 = (market.outcomes[1] ?? "No").trim().toLowerCase();
  return o0 === "yes" && o1 === "no";
}

export function isUpDownMarket(market: PredictMarket | null | undefined): boolean {
  if (!market) return false;
  const o0 = (market.outcomes[0] ?? "").trim().toLowerCase();
  const o1 = (market.outcomes[1] ?? "").trim().toLowerCase();
  return o0 === "up" && o1 === "down";
}

function isOverUnderMarket(market: PredictMarket | null | undefined): boolean {
  if (!market) return false;
  const o0 = (market.outcomes[0] ?? "").trim().toLowerCase();
  const o1 = (market.outcomes[1] ?? "").trim().toLowerCase();
  return (o0 === "over" && o1 === "under") || (o0 === "under" && o1 === "over");
}

function isNonMatchupLine(m: PredictMarket): boolean {
  const smt = (m.sportsMarketType ?? "").toLowerCase();
  if (smt === "moneyline") return false;
  if (smt && smt !== "moneyline") return true;
  if (isOverUnderMarket(m)) return true;
  const text = `${m.groupItemTitle} ${m.question}`.toLowerCase();
  return /\bspread\b|\bhandicap\b|\bo\/u\b|\btotals?\b|\bover\/under\b|\byards\b|\btouchdowns?\b|\bassists\b|\brebounds\b|\bpoints scored\b|[+-]\d+\.5/.test(
    text,
  );
}

export function detectFastCryptoEvent(event: PredictEvent | null | undefined): FastCryptoMeta | null {
  if (!event) return null;
  const slugMatch = /^(btc|eth|sol|xrp)-updown-(5m|15m)-(\d+)/i.exec(event.slug.trim());
  if (slugMatch) {
    const asset = slugMatch[1].toUpperCase() as FastCryptoMeta["asset"];
    const intervalLabel = slugMatch[2].toLowerCase() as "5m" | "15m";
    const intervalSec: 300 | 900 = intervalLabel === "15m" ? 900 : 300;
    const startTime = Number(slugMatch[3]);
    if (Number.isFinite(startTime) && startTime > 0) {
      return { asset, intervalSec, intervalLabel, startTime, endTime: startTime + intervalSec };
    }
  }
  const pm = event.primaryMarket;
  if (!isUpDownMarket(pm)) return null;
  const titleLow = event.title.toLowerCase();
  const assetMatch = /\b(bitcoin|btc|ethereum|eth|solana|sol|xrp)\b/i.exec(titleLow);
  if (!assetMatch) return null;
  const rawA = assetMatch[1].toLowerCase();
  const asset: FastCryptoMeta["asset"] =
    rawA === "bitcoin" || rawA === "btc"
      ? "BTC"
      : rawA === "ethereum" || rawA === "eth"
        ? "ETH"
        : rawA === "solana" || rawA === "sol"
          ? "SOL"
          : "XRP";
  const endMs = event.endDate ? Date.parse(event.endDate) : NaN;
  const startMs = event.startDate ? Date.parse(event.startDate) : NaN;
  const diffSec = Number.isFinite(endMs) && Number.isFinite(startMs) ? Math.round((endMs - startMs) / 1000) : 0;
  let intervalLabel: "5m" | "15m" | null = null;
  if (diffSec >= 240 && diffSec <= 360) intervalLabel = "5m";
  else if (diffSec >= 840 && diffSec <= 960) intervalLabel = "15m";
  else if (/-updown-15m/i.test(event.slug) || /\b15\s*m(in)?/i.test(titleLow)) intervalLabel = "15m";
  else if (/-updown-5m/i.test(event.slug) || /\b5\s*m(in)?/i.test(titleLow)) intervalLabel = "5m";
  if (!intervalLabel) return null;
  const intervalSec: 300 | 900 = intervalLabel === "15m" ? 900 : 300;
  const startTime = Number.isFinite(startMs)
    ? Math.floor(startMs / 1000)
    : Number.isFinite(endMs)
      ? Math.floor(endMs / 1000) - intervalSec
      : Math.floor(Date.now() / 1000 / intervalSec) * intervalSec;
  return { asset, intervalSec, intervalLabel, startTime, endTime: startTime + intervalSec };
}

const SPOT_COINS: ReadonlyArray<{
  id: SpotCoinId;
  name: string;
  chartColor: string;
  pattern: RegExp;
}> = [
  { id: "BTC", name: "Bitcoin", chartColor: "#F7931A", pattern: /\b(bitcoin|btc)\b/i },
  { id: "ETH", name: "Ethereum", chartColor: "#627EEA", pattern: /\b(ethereum|eth)\b/i },
  { id: "SOL", name: "Solana", chartColor: "#14F195", pattern: /\b(solana|sol)\b/i },
  { id: "XRP", name: "XRP", chartColor: "#38BDF8", pattern: /\b(xrp|ripple)\b/i },
  { id: "BNB", name: "BNB", chartColor: "#F3BA2F", pattern: /\b(bnb|binance coin)\b/i },
  { id: "DOGE", name: "Dogecoin", chartColor: "#EAB308", pattern: /\b(dogecoin|doge)\b/i },
  { id: "HYPE", name: "Hyperliquid", chartColor: "#2DD4BF", pattern: /\b(hyperliquid|hype)\b/i },
];

export function detectEventCoin(
  event: PredictEvent | null | undefined,
): { id: SpotCoinId; name: string; chartColor: string } | null {
  if (!event) return null;
  for (const c of SPOT_COINS) {
    if (c.pattern.test(event.title)) {
      return { id: c.id, name: c.name, chartColor: c.chartColor };
    }
  }
  const metaHay = `${event.category} ${(event.tags ?? []).join(" ")}`;
  for (const c of SPOT_COINS) {
    if (c.pattern.test(metaHay) && c.pattern.test(`${event.title} ${event.slug}`)) {
      return { id: c.id, name: c.name, chartColor: c.chartColor };
    }
  }
  return null;
}

export function detectCryptoPriceEvent(
  event: PredictEvent | null | undefined,
): CryptoPriceMarketMeta | null {
  if (!event) return null;
  if (detectFastCryptoEvent(event)) return null;
  if (extractMatchup(event)) return null;

  const title = event.title.trim();
  const titleLow = title.toLowerCase();
  if (/\bfdv\b|pre-?market|airdrop|\btge\b|token\s*launch/i.test(titleLow)) return null;

  const coin = detectEventCoin(event);
  if (!coin) return null;

  const hasPriceSignal =
    /what price will .+ (hit|reach)/i.test(title) ||
    /\b(above|below|over|under)\b.*(___|\$?\d)/i.test(title) ||
    /\bwill\b.+\b(hit|reach|dip|drop|fall|surpass|break|close|stay|trade)\b.*\$?\d/i.test(title) ||
    /\bprice\b.*\b(on|in|by|at|between)\b/i.test(title) ||
    /\bbetween\s*\$?\d/i.test(title) ||
    /\b(up or down|higher or lower|green or red|all[- ]time high|\bath\b)\b/i.test(title) ||
    event.markets.some((m) => /^[↑▲↗↓▼↘]\s*\$?[\d,.]+/.test((m.groupItemTitle || "").trim()));

  if (!hasPriceSignal) return null;

  let defaultRange: CryptoPriceMarketMeta["defaultRange"] = "1m";
  if (/\b1\s*h(our)?\b|\bhourly\b/i.test(titleLow)) {
    defaultRange = "1h";
  } else if (/\b4\s*h(ours?)?\b/i.test(titleLow)) {
    defaultRange = "6h";
  } else if (
    /\bon\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/i.test(
      title,
    ) ||
    /\btoday\b|\bdaily\b/i.test(titleLow)
  ) {
    defaultRange = "1d";
  } else if (/\d{1,2}\s*[-–]\s*\d{1,2}|\bweekly\b|\bthis week\b/i.test(titleLow)) {
    defaultRange = "1w";
  } else if (
    /\bin\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(
      title,
    ) ||
    /\bmonthly\b|\bthis month\b/i.test(titleLow)
  ) {
    defaultRange = "1m";
  } else if (/\b202[5-9]\b|\byearly\b|\ball[- ]time high\b|\bath\b/i.test(titleLow)) {
    defaultRange = "max";
  } else if (event.endDate) {
    const days = (Date.parse(event.endDate) - Date.now()) / 86_400_000;
    if (Number.isFinite(days) && days <= 2.2) defaultRange = "1d";
    else if (Number.isFinite(days) && days <= 9) defaultRange = "1w";
    else if (Number.isFinite(days) && days > 60) defaultRange = "max";
  }

  return {
    asset: coin.id,
    name: coin.name,
    chartColor: coin.chartColor,
    defaultRange,
  };
}

function makeAbbr(name: string): string {
  const words = name
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "TM";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  if (words.length === 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return words
    .slice(-3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function findBackendTeam(name: string, eventTeams?: PredictTeamInfo[]): PredictTeamInfo | null {
  if (!eventTeams || eventTeams.length === 0) return null;
  const low = name.trim().toLowerCase();
  for (const t of eventTeams) {
    const tn = t.name.toLowerCase();
    const ta = t.abbr.toLowerCase();
    if (tn === low || ta === low || tn.includes(low) || low.includes(tn)) {
      return t;
    }
  }
  const tokens = low.split(/\s+/).filter((w) => w.length >= 3);
  for (const t of eventTeams) {
    const tn = t.name.toLowerCase();
    if (tokens.some((tok) => tn.includes(tok))) return t;
  }
  return null;
}

function normalizeHex(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(cleaned)) return null;
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned;
  return `#${full.toUpperCase()}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex);
  if (!norm) return [148, 163, 184];
  const n = Number.parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (h < 60) [rn, gn, bn] = [c, x, 0];
  else if (h < 120) [rn, gn, bn] = [x, c, 0];
  else if (h < 180) [rn, gn, bn] = [0, c, x];
  else if (h < 240) [rn, gn, bn] = [0, x, c];
  else if (h < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(rn)}${toHex(gn)}${toHex(bn)}`.toUpperCase();
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastTextFor(hex: string): "#FFFFFF" | "#111111" {
  return relativeLuminance(hex) > 0.42 ? "#111111" : "#FFFFFF";
}

function resolveSafeButtonColors(
  hex: string | null | undefined,
  fallbackIdx: 0 | 1,
): { buttonBg: string; buttonText: string } {
  const fallbackBg = fallbackIdx === 0 ? "#2563EB" : "#DC2626";
  const norm = normalizeHex(hex);
  if (!norm) return { buttonBg: fallbackBg, buttonText: "#FFFFFF" };
  const [r, g, b] = hexToRgb(norm);
  const [h, s, l] = rgbToHsl(r, g, b);
  const lum = relativeLuminance(norm);

  // Neutral silver / grey / black / white teams (e.g. Raiders, Spurs, Nets) -> vivid accent instead of washed-out grey
  if (s < 0.22 || l < 0.11 || l > 0.84) {
    return { buttonBg: fallbackBg, buttonText: "#FFFFFF" };
  }
  // Saturated but too dark for dark ticket surfaces (e.g. Cowboys, Bears, Texans) -> lift while keeping hue
  if (l < 0.26) {
    return { buttonBg: hslToHex(h, Math.max(s, 0.55), 0.36), buttonText: "#FFFFFF" };
  }
  // Washed-out bright champagne/sand (e.g. Saints) -> rich amber with crisp white text
  if (lum > 0.42 && s < 0.48) {
    return { buttonBg: "#CA8A04", buttonText: "#FFFFFF" };
  }
  // Crisp gold/yellow (e.g. Steelers, Bruins, Dortmund) uses dark ink text
  return { buttonBg: norm, buttonText: contrastTextFor(norm) };
}

function ensureReadableChartColor(hex: string | null | undefined, fallbackIdx: 0 | 1): string {
  const fallback = fallbackIdx === 0 ? "#38BDF8" : "#EF4444";
  const norm = normalizeHex(hex);
  if (!norm) return fallback;
  const [r, g, b] = hexToRgb(norm);
  const [h, s, l] = rgbToHsl(r, g, b);
  if (s < 0.22 || l < 0.12 || l > 0.9) return fallback;
  if (l < 0.46) return hslToHex(h, Math.max(s, 0.65), 0.56);
  return norm;
}

function resolveSafeBadgeBg(hex: string | null | undefined, fallbackIdx: 0 | 1): string {
  const fallback = fallbackIdx === 0 ? "#0284C7" : "#DC2626";
  const norm = normalizeHex(hex);
  if (!norm) return fallback;
  const [r, g, b] = hexToRgb(norm);
  const [h, s, l] = rgbToHsl(r, g, b);
  if (l < 0.1 || (s < 0.22 && l > 0.45)) return "#27272A";
  if (l > 0.72) return hslToHex(h, Math.max(s, 0.55), 0.42);
  return norm;
}

function colorDist(a: string, b: string): number {
  const [r0, g0, b0] = hexToRgb(a);
  const [r1, g1, b1] = hexToRgb(b);
  return Math.hypot(r0 - r1, g0 - g1, b0 - b1);
}

export function ensureDistinctColors(c0: string, c1: string): [string, string] {
  if (colorDist(c0, c1) >= 95) return [c0, c1];
  const [r0, g0, b0] = hexToRgb(c0);
  const isReddish = r0 > 170 && g0 < 100 && b0 < 100;
  return [c0, isReddish ? "#38BDF8" : "#EF4444"];
}

export function resolveTeamVisual(
  name: string,
  fallbackIdx: 0 | 1,
  eventTeams?: PredictTeamInfo[],
  marketImage?: string | null,
  eventImage?: string | null,
): TeamVisual {
  const clean = name.trim();
  const low = clean.toLowerCase();

  let staticHit: StaticTeamEntry | null = TEAM_MAP[low] ?? null;
  if (!staticHit) {
    for (const key of Object.keys(TEAM_MAP)) {
      if (low.includes(key)) {
        staticHit = TEAM_MAP[key];
        break;
      }
    }
  }

  const backendHit = findBackendTeam(clean, eventTeams);
  const subMarketLogo =
    marketImage && (!eventImage || marketImage !== eventImage) ? marketImage : null;
  const fallback = FALLBACK_PAIR[fallbackIdx];

  const abbr = backendHit?.abbr || staticHit?.abbr || makeAbbr(clean) || fallback.abbr;
  const rawBrandColor = staticHit?.bg || backendHit?.color || fallback.bg;
  const rawChartColor = staticHit?.chartColor || backendHit?.color || fallback.chartColor;
  const bg = resolveSafeBadgeBg(rawBrandColor, fallbackIdx);
  const { buttonBg, buttonText } = resolveSafeButtonColors(rawBrandColor, fallbackIdx);
  const chartColor = ensureReadableChartColor(rawChartColor, fallbackIdx);
  const logo = backendHit?.logo || subMarketLogo || staticHit?.logo || null;
  const fallbackLogo =
    backendHit?.fallbackLogo || (staticHit?.logo && staticHit.logo !== logo ? staticHit.logo : null);

  return {
    abbr,
    bg,
    buttonBg,
    buttonText,
    chartColor,
    logo,
    fallbackLogo,
    record: backendHit?.record ?? null,
  };
}

export function getTeamVisual(name: string, fallbackIdx: 0 | 1): TeamVisual {
  return resolveTeamVisual(name, fallbackIdx);
}

function cleanSideLabel(raw: string): string {
  return raw
    .replace(/^will\s+/i, "")
    .replace(/\s+win(?:\s+the\s+match|\s+the\s+game|\s+in\s+regulation)?\??$/i, "")
    .trim();
}

function distinctRightButtonVisual(left: TeamVisual, right: TeamVisual): TeamVisual {
  if (colorDist(left.buttonBg, right.buttonBg) >= 85) return right;
  const alt = colorDist(left.buttonBg, "#DC2626") >= 95 ? "#DC2626" : "#2563EB";
  return { ...right, buttonBg: alt, buttonText: "#FFFFFF" };
}

export function extractMatchup(event: PredictEvent | null | undefined): ResolvedMatchup | null {
  if (!event || event.markets.length === 0) return null;

  // 1. Two-way moneyline (2 named team outcomes on a single market)
  const twoWayMoneyline = event.markets.find((m) => {
    if (m.outcomes.length < 2) return false;
    if (isYesNoMarket(m) || isUpDownMarket(m) || isOverUnderMarket(m)) return false;
    const smt = (m.sportsMarketType ?? "").toLowerCase();
    if (smt === "moneyline") return true;
    return !isNonMatchupLine(m);
  });

  if (twoWayMoneyline) {
    const leftName = twoWayMoneyline.outcomes[0].trim();
    const rightName = twoWayMoneyline.outcomes[1].trim();
    const leftVisual = resolveTeamVisual(leftName, 0, event.teams);
    const rightVisual = distinctRightButtonVisual(
      leftVisual,
      resolveTeamVisual(rightName, 1, event.teams),
    );
    const [color0, color1] = ensureDistinctColors(leftVisual.chartColor, rightVisual.chartColor);
    const p0 = twoWayMoneyline.outcomePrices[0] ?? 0.5;
    const p1 = twoWayMoneyline.outcomePrices[1] ?? 1 - p0;
    return {
      kind: "two-way",
      primaryMarket: twoWayMoneyline,
      leftName,
      rightName,
      leftProb: p0,
      rightProb: p1,
      drawProb: null,
      leftTokenId: twoWayMoneyline.clobTokenIds[0] ?? "",
      rightTokenId: twoWayMoneyline.clobTokenIds[1] ?? "",
      drawTokenId: null,
      leftMarket: twoWayMoneyline,
      rightMarket: twoWayMoneyline,
      drawMarket: null,
      leftVisual,
      rightVisual,
      color0,
      color1,
    };
  }

  // 2. Three-way Soccer/Draw OR two-market X vs Y head-to-head
  const explicitMoneylines = event.markets.filter(
    (m) => (m.sportsMarketType ?? "").toLowerCase() === "moneyline" && isYesNoMarket(m),
  );
  const candidatePool =
    explicitMoneylines.length >= 2
      ? explicitMoneylines
      : event.markets.filter((m) => isYesNoMarket(m) && !isNonMatchupLine(m));

  const drawMarket =
    candidatePool.find((m) => /\bdraw\b|\btie\b/i.test(m.groupItemTitle || m.question)) ?? null;
  const nonDraw = candidatePool.filter((m) => m.id !== drawMarket?.id);

  let leftMarket: PredictMarket | null = null;
  let rightMarket: PredictMarket | null = null;

  if (explicitMoneylines.length >= 2 && nonDraw.length >= 2) {
    leftMarket = nonDraw[0];
    rightMarket = nonDraw[1];
  } else {
    const titleParts = event.title.split(/\s+(?:vs\.?|v\.?|[–—])\s+/i).map((s) => s.trim()).filter(Boolean);
    if (titleParts.length === 2 && !/up\s+or\s+down/i.test(event.title)) {
      const findByPart = (part: string, excludeId?: string) => {
        const pLow = part.toLowerCase();
        const toks = pLow.split(/\s+/).filter((w) => w.length >= 3);
        return (
          nonDraw.find((m) => {
            if (m.id === excludeId) return false;
            const label = `${m.groupItemTitle} ${m.question}`.toLowerCase();
            return label.includes(pLow) || toks.some((tok) => label.includes(tok));
          }) ?? null
        );
      };
      leftMarket = findByPart(titleParts[0]);
      rightMarket = findByPart(titleParts[1], leftMarket?.id);
    } else if (drawMarket && nonDraw.length === 2) {
      leftMarket = nonDraw[0];
      rightMarket = nonDraw[1];
    }
  }

  if (leftMarket && rightMarket) {
    const leftName = cleanSideLabel(leftMarket.groupItemTitle || leftMarket.question);
    const rightName = cleanSideLabel(rightMarket.groupItemTitle || rightMarket.question);
    const leftVisual = resolveTeamVisual(leftName, 0, event.teams, leftMarket.image, event.image);
    const rightVisual = distinctRightButtonVisual(
      leftVisual,
      resolveTeamVisual(rightName, 1, event.teams, rightMarket.image, event.image),
    );
    const [color0, color1] = ensureDistinctColors(leftVisual.chartColor, rightVisual.chartColor);
    return {
      kind: drawMarket ? "three-way" : "two-market-h2h",
      primaryMarket: leftMarket,
      leftName,
      rightName,
      leftProb: leftMarket.outcomePrices[0] ?? 0.5,
      rightProb: rightMarket.outcomePrices[0] ?? 0.5,
      drawProb: drawMarket ? (drawMarket.outcomePrices[0] ?? 0.25) : null,
      leftTokenId: leftMarket.clobTokenIds[0] ?? "",
      rightTokenId: rightMarket.clobTokenIds[0] ?? "",
      drawTokenId: drawMarket ? (drawMarket.clobTokenIds[0] ?? null) : null,
      leftMarket,
      rightMarket,
      drawMarket,
      leftVisual,
      rightVisual,
      color0,
      color1,
    };
  }

  return null;
}

export function isHeadToHeadMatchup(event: PredictEvent | null | undefined): boolean {
  return extractMatchup(event) !== null;
}

export function classifySportsMarket(m: PredictMarket, primaryId: string): SportsMarketGroup {
  if (m.id === primaryId) return "moneyline";
  const smt = (m.sportsMarketType ?? "").toLowerCase();
  if (smt === "moneyline") return "moneyline";
  if (smt.includes("spread") || smt.includes("handicap")) return "spreads";
  if (smt.includes("total") || smt === "ou") return "totals";
  const text = `${m.groupItemTitle} ${m.question}`.toLowerCase();
  const o0 = (m.outcomes[0] ?? "").toLowerCase();
  if (/spread|handicap|[+-]\d+\.5/.test(text)) return "spreads";
  if (o0.includes("over") || o0.includes("under") || /\btotal\b|\bo\/u\b|over\s*\/?\s*under/.test(text)) {
    return "totals";
  }
  if (/draw|moneyline|match winner|winner/.test(text) && !isNonMatchupLine(m)) return "moneyline";
  return "props";
}

export function parseScore(score: string | null | undefined): [string, string] | null {
  if (!score) return null;
  const m = /^\s*([A-Za-z0-9.]+)\s*[-–:]\s*([A-Za-z0-9.]+)\s*$/.exec(score);
  if (!m) return null;
  return [m[1], m[2]];
}

export function isFinalPeriod(period: string | null | undefined): boolean {
  if (!period) return false;
  return /^(final|ft|aet|pen|finished|ended|complete|full\s*time|f\/ot|f\/so|final\/ot|ot\s*final)/i.test(
    period.trim(),
  );
}

export type MarketResolution = {
  isClosed: boolean;
  isResolved: boolean;
  winnerLabel: string | null;
  winnerIdx: 0 | 1 | null;
  winnerColor: string | null;
  subtitle: string;
};

export function getMarketResolution(
  event: PredictEvent,
  market: PredictMarket,
  matchup?: ResolvedMatchup | null,
  fastRoundEnded = false,
): MarketResolution {
  const eventEnded = Boolean(event.closed || event.ended || isFinalPeriod(event.period));
  const umaResolved = (market.umaResolutionStatus ?? "").trim().toLowerCase() === "resolved";
  const marketClosed = Boolean(
    market.closed || !market.acceptingOrders || umaResolved || fastRoundEnded,
  );
  const subtitle =
    matchup && market.id === matchup.primaryMarket.id
      ? event.title
      : market.groupItemTitle || market.question || event.title;

  if (!marketClosed && !eventEnded) {
    return {
      isClosed: false,
      isResolved: false,
      winnerLabel: null,
      winnerIdx: null,
      winnerColor: null,
      subtitle,
    };
  }

  // Multi-leg matchup (e.g. 3-way Soccer with Draw or 2-market H2H)
  if (
    matchup &&
    matchup.kind !== "two-way" &&
    (market.id === matchup.leftMarket.id ||
      market.id === matchup.rightMarket.id ||
      market.id === matchup.drawMarket?.id)
  ) {
    const leftSettled =
      (matchup.leftMarket.outcomePrices[0] ?? 0) >= 0.99 &&
      (matchup.leftMarket.closed || eventEnded);
    const rightSettled =
      (matchup.rightMarket.outcomePrices[0] ?? 0) >= 0.99 &&
      (matchup.rightMarket.closed || eventEnded);
    const drawSettled = Boolean(
      matchup.drawMarket &&
        (matchup.drawMarket.outcomePrices[0] ?? 0) >= 0.99 &&
        (matchup.drawMarket.closed || eventEnded),
    );
    if (leftSettled) {
      return {
        isClosed: true,
        isResolved: true,
        winnerLabel: matchup.leftName,
        winnerIdx: 0,
        winnerColor: matchup.color0,
        subtitle: event.title,
      };
    }
    if (rightSettled) {
      return {
        isClosed: true,
        isResolved: true,
        winnerLabel: matchup.rightName,
        winnerIdx: 0,
        winnerColor: matchup.color1,
        subtitle: event.title,
      };
    }
    if (drawSettled) {
      return {
        isClosed: true,
        isResolved: true,
        winnerLabel: "Draw",
        winnerIdx: 0,
        winnerColor: "#94A3B8",
        subtitle: event.title,
      };
    }
  }

  // Multi-outcome Yes/No race
  if (!matchup && event.markets.length > 1 && isYesNoMarket(market)) {
    const p0 = market.outcomePrices[0] ?? 0.5;
    const p1 = market.outcomePrices[1] ?? 1 - p0;
    if (p0 >= 0.99 && p1 <= 0.01) {
      return {
        isClosed: true,
        isResolved: true,
        winnerLabel: market.groupItemTitle || market.outcomes[0] || "Yes",
        winnerIdx: 0,
        winnerColor: "#22C55E",
        subtitle: event.title,
      };
    }
    if (p1 >= 0.99 && p0 <= 0.01) {
      const winnerMkt = event.markets.find(
        (m) => (m.outcomePrices[0] ?? 0) >= 0.99 && (m.closed || eventEnded),
      );
      if (winnerMkt && eventEnded) {
        return {
          isClosed: true,
          isResolved: true,
          winnerLabel: winnerMkt.groupItemTitle || winnerMkt.question,
          winnerIdx: 0,
          winnerColor: "#22C55E",
          subtitle: event.title,
        };
      }
      return {
        isClosed: true,
        isResolved: true,
        winnerLabel: market.outcomes[1] ?? "No",
        winnerIdx: 1,
        winnerColor: "#EF4444",
        subtitle: market.groupItemTitle || market.question || event.title,
      };
    }
    return {
      isClosed: true,
      isResolved: false,
      winnerLabel: null,
      winnerIdx: null,
      winnerColor: null,
      subtitle,
    };
  }

  // Standard 2-outcome market (Sports Moneyline, Spreads, Totals, Binary Yes/No, Fast Crypto Up/Down)
  const p0 = market.outcomePrices[0] ?? 0.5;
  const p1 = market.outcomePrices[1] ?? 1 - p0;
  const settled0 = p0 >= 0.99 && p1 <= 0.01;
  const settled1 = p1 >= 0.99 && p0 <= 0.01;

  if (settled0 || settled1) {
    const winnerIdx: 0 | 1 = settled0 ? 0 : 1;
    const winnerLabel = market.outcomes[winnerIdx] ?? (winnerIdx === 0 ? "Yes" : "No");
    const isPrimaryMatchup = Boolean(matchup && market.id === matchup.primaryMarket.id);
    const winnerColor = isPrimaryMatchup && matchup
      ? winnerIdx === 0
        ? matchup.color0
        : matchup.color1
      : winnerIdx === 0
        ? "#22C55E"
        : "#EF4444";
    return {
      isClosed: true,
      isResolved: true,
      winnerLabel,
      winnerIdx,
      winnerColor,
      subtitle: isPrimaryMatchup ? event.title : subtitle,
    };
  }

  return {
    isClosed: true,
    isResolved: false,
    winnerLabel: null,
    winnerIdx: null,
    winnerColor: null,
    subtitle,
  };
}
