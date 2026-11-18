// News about one token, for the Watchlist's News panel (and anything else that wants it).
//
// Sources, chosen against what Jupiter's token news uses (posts on X + CoinDesk, Cointelegraph,
// CryptoSlate, Decrypt, The Block), adjusted for Stellar and for what is reachable keyless:
//   publishers   CoinDesk, Cointelegraph, Decrypt, The Block (RSS; CryptoSlate refuses bots with 403)
//   search       Google News RSS for the token's name / code (+ "Stellar"): every other publisher,
//                including issuers' own announcements (Circle, Franklin Templeton, Etherfuse…)
//   Stellar      stellar.org blog and Lumen Loop (RSS): ecosystem news the big outlets skip
// Not used: posts on X (the X API is paid: no keyless read), Reddit (refuses server reads with 403).
//
// An item is kept when its headline or excerpt names the token (code as a whole word, case-sensitive
// for short codes so "AQUA" isn't "aqua"; or its name), it is at most 30 days old, and its headline
// isn't a repeat. Newest first.
//
// "Recent happenings": with ANTHROPIC_API_KEY set, a short summary of the last 7 days' items, citing
// the items it used. Written only when there are at least two recent items, and cached against the
// set of items it read (re-written when that set changes, at most every 8 hours).

import { createHash } from "node:crypto";
import { withCache } from "@seidar/cache";

export type NewsItem = {
  title: string;
  link: string;
  /** Publisher or site ("CoinDesk", "Circle", "Stellar"). */
  source: string;
  /** ISO time, or "" when the feed gave none. */
  at: string;
  excerpt: string;
};

export type NewsSummary = { text: string; sources: { title: string; link: string; source: string }[]; at: string };

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; SeidarNews/1.0)" };
const FETCH_TIMEOUT_MS = 8_000;
const MAX_AGE_MS = 30 * 86_400_000;
const RECENT_MS = 7 * 86_400_000;
const MAX_ITEMS = 30;
const NEWS_TTL_MS = 20 * 60_000;
const SUMMARY_TTL_MS = 8 * 3600_000;
const SUMMARY_MODEL = "claude-opus-5-5";

const PUBLISHERS: { name: string; url: string }[] = [
  { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss" },
  { name: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { name: "Decrypt", url: "https://decrypt.co/feed" },
  { name: "The Block", url: "https://www.theblock.co/rss.xml" },
];
const STELLAR_FEEDS: { name: string; url: string }[] = [
  { name: "Stellar", url: "https://stellar.org/blog/rss.xml" },
  { name: "Lumen Loop", url: "https://lumenloop.com/rss.xml" },
];

const decode = (s: string) =>
  s
    .replace(/^<!\[CDATA\[|\]\]>$/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};
/** Text only: excerpts arrive as HTML (often twice-escaped). */
const plain = (s: string) =>
  decode(decode(s))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function parseRss(xml: string, fallbackSource: string): NewsItem[] {
  const out: NewsItem[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const block = m[0];
    let title = tag(block, "title");
    const link = tag(block, "link");
    if (!title || !link) continue;
    // Google News names the publisher in <source> and appends " - Publisher" to the headline.
    const src = tag(block, "source");
    if (src && title.endsWith(` - ${src}`)) title = title.slice(0, -(src.length + 3));
    const date = Date.parse(tag(block, "pubDate") || tag(block, "dc:date"));
    // Google News' "excerpt" is the headline again plus the publisher: not worth showing.
    let excerpt = plain(tag(block, "description")).slice(0, 320);
    const head = plain(title).slice(0, 40).toLowerCase();
    if (head && excerpt.toLowerCase().startsWith(head)) excerpt = "";
    out.push({
      title: plain(title),
      link,
      source: src || fallbackSource,
      at: Number.isFinite(date) ? new Date(date).toISOString() : "",
      excerpt,
    });
  }
  return out;
}

async function feed(url: string, source: string): Promise<NewsItem[]> {
  try {
    const r = await fetch(url, { headers: HEADERS, redirect: "follow", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!r.ok) return [];
    return parseRss(await r.text(), source);
  } catch {
    return [];
  }
}

/** The general feeds change for every token at once: read each once per 15 minutes, shared. */
async function sharedFeed(url: string, source: string): Promise<NewsItem[]> {
  const r = await withCache(`news:feed:${url}`, 15 * 60_000, () => feed(url, source), { swr: true });
  return r.value ?? [];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words that would match half the internet if used alone as a token's name. */
const GENERIC = new Set(["stellar", "lumens", "token", "coin", "dollar", "euro", "gold", "silver", "bitcoin", "ether", "usd", "aqua"]);

export type TokenRef = { code: string; issuer?: string | null; contract?: string | null; name?: string | null };

function matcher(t: TokenRef) {
  const code = t.code.trim();
  const tests: RegExp[] = [];
  // Short all-caps codes match case-sensitively, so "AQUA" doesn't catch "aqua" and "SHX" stays a ticker.
  if (code.length >= 2) tests.push(new RegExp(`(^|[^A-Za-z0-9$])\\$?${escapeRe(code)}(?![A-Za-z0-9])`, code.length <= 5 ? "" : "i"));
  const name = (t.name ?? "").trim();
  if (name.length >= 4 && name.toLowerCase() !== code.toLowerCase() && !GENERIC.has(name.toLowerCase())) {
    tests.push(new RegExp(`\\b${escapeRe(name)}\\b`, "i"));
  }
  if (code === "XLM") tests.push(/\bstellar\b/i, /\blumens?\b/i);
  return (s: string) => tests.some((re) => re.test(s));
}

function googleQuery(t: TokenRef) {
  const name = (t.name ?? "").trim();
  if (t.code === "XLM") return '"Stellar" (XLM OR lumens)';
  const names = [`"${t.code}"`, ...(name && name.toLowerCase() !== t.code.toLowerCase() ? [`"${name}"`] : [])];
  return `(${names.join(" OR ")}) Stellar`;
}

const normTitle = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function loadNews(t: TokenRef): Promise<NewsItem[]> {
  const q = encodeURIComponent(`${googleQuery(t)} when:30d`);
  const google = `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`;
  const lists = await Promise.all([
    feed(google, "Google News"),
    ...PUBLISHERS.map((p) => sharedFeed(p.url, p.name)),
    ...STELLAR_FEEDS.map((p) => sharedFeed(p.url, p.name)),
  ]);
  const [fromSearch, ...rest] = lists;
  const about = matcher(t);
  const now = Date.now();
  const fresh = (i: NewsItem) => !i.at || now - Date.parse(i.at) <= MAX_AGE_MS;
  // The search already asked for the token; its headlines still have to name it (Google matches body text).
  const picked = [...fromSearch.filter((i) => about(`${i.title} ${i.excerpt}`)), ...rest.flat().filter((i) => about(`${i.title} ${i.excerpt}`))].filter(fresh);

  const seen = new Set<string>();
  const unique = picked.filter((i) => {
    const k = normTitle(i.title);
    if (!k || seen.has(k) || seen.has(i.link)) return false;
    seen.add(k);
    seen.add(i.link);
    return true;
  });
  return unique.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0)).slice(0, MAX_ITEMS);
}

const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "2-3 plain sentences on what happened, past tense, no hype, no price predictions." },
    used: { type: "array", items: { type: "integer" }, description: "Numbers of the items the summary relies on." },
  },
  required: ["summary", "used"],
  additionalProperties: false,
} as const;

async function writeSummary(t: TokenRef, items: NewsItem[]): Promise<NewsSummary | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { jsonSchemaOutputFormat } = await import("@anthropic-ai/sdk/helpers/json-schema");
  const client = new Anthropic({ apiKey });
  const list = items.map((i, n) => `[${n + 1}] ${i.at.slice(0, 10)} · ${i.source}: ${i.title}${i.excerpt ? ` — ${i.excerpt}` : ""}`).join("\n");
  const who = `${t.code}${t.name && t.name !== t.code ? ` (${t.name})` : ""}`;
  try {
    const res = await client.beta.messages.parse({
      model: SUMMARY_MODEL,
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: jsonSchemaOutputFormat(SUMMARY_SCHEMA) },
      system:
        "You write the 'Recent happenings' note on a token's news panel in a DeFi app. Use only the numbered news items given. " +
        "State what happened concretely (who, what, when), in 2-3 short sentences. Skip items that aren't really about the token. " +
        "No investment advice, no price predictions, no adjectives like 'massive'. If nothing in the items is about the token, return an empty summary.",
      messages: [{ role: "user", content: `Token: ${who} on Stellar.\nToday: ${new Date().toISOString().slice(0, 10)}\n\nNews items:\n${list}` }],
    });
    if (res.stop_reason === "refusal") return null;
    const out = res.parsed_output;
    const text = out?.summary?.trim();
    if (!text) return null;
    const used = [...new Set((out?.used ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= items.length))];
    return { text, sources: used.map((n) => ({ title: items[n - 1].title, link: items[n - 1].link, source: items[n - 1].source })), at: new Date().toISOString() };
  } catch (e) {
    // Thrown, not returned: a failed call must not be cached as "no summary" for 8 hours.
    console.warn("[token-news] summary failed:", e instanceof Error ? e.message : e);
    throw e;
  }
}

const tokenKey = (t: TokenRef) => (t.contract && !t.issuer ? t.contract : t.issuer ? `${t.code}:${t.issuer}` : t.code);

export async function tokenNews(q: { code?: string; issuer?: string; contract?: string; name?: string }) {
  const code = (q.code ?? "").trim();
  if (!/^[A-Za-z0-9]{1,12}$/.test(code)) return { status: 400, body: { ok: false, error: "code required" } };
  const t: TokenRef = {
    code,
    issuer: q.issuer && /^G[A-Z2-7]{55}$/.test(q.issuer) ? q.issuer : null,
    contract: q.contract && /^C[A-Z2-7]{55}$/.test(q.contract) ? q.contract : null,
    name: (q.name ?? "").trim().slice(0, 60) || null,
  };
  const key = `${tokenKey(t)}|${t.name ?? ""}`;
  const news = await withCache(`news:token:v1:${key}`, NEWS_TTL_MS, () => loadNews(t), { swr: true });
  const items = news.value ?? [];

  // The summary reads the last week's items; it is cached against exactly that set.
  const recent = items.filter((i) => i.at && Date.now() - Date.parse(i.at) <= RECENT_MS).slice(0, 12);
  let summary: NewsSummary | null = null;
  if (recent.length >= 2 && process.env.ANTHROPIC_API_KEY) {
    const set = createHash("sha256").update(recent.map((i) => i.link).join("\n")).digest("hex").slice(0, 16);
    try {
      const r = await withCache(`news:summary:v1:${key}:${set}`, SUMMARY_TTL_MS, () => writeSummary(t, recent));
      summary = r.value ?? null;
    } catch {
      summary = null;
    }
  }
  return {
    status: 200,
    body: {
      ok: true,
      items,
      summary,
      sources: [...PUBLISHERS, ...STELLAR_FEEDS].map((p) => p.name).concat("Google News"),
      summaryAvailable: Boolean(process.env.ANTHROPIC_API_KEY),
    },
  };
}
