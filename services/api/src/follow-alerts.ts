// Trade alert notifications for followed wallets: scans Horizon operations for wallets whose
// followers opted into trade alerts (follows.notify = 1) and pushes unread notifications when a
// swap or Zenex perps trade succeeds.

import { classifyActivityOp, protocolNames, type ActivityItem, type ActivityOp } from "./activity.js";
import { ensureSchema, getPool, inList } from "./db.js";
import { horizonUrl, withNetwork } from "./net.js";

const isWallet = (v: string) => /^G[A-Z2-7]{55}$/.test(v);
const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const GLOBAL_COOLDOWN_MS = 45_000;
const FOLLOWER_COOLDOWN_MS = 20_000;
const FOLLOWEE_COOLDOWN_MS = 20_000;
const INFLIGHT_MAX_MS = 25_000;
const MAX_FOLLOWEES_PER_PASS = 20;

const lastScanAt = new Map<string, number>();
const inflight = new Map<string, { at: number; p: Promise<number> }>();

export type FollowAlertDeps = {
  fetchOps?: (address: string, limit: number) => Promise<ActivityOp[]>;
  now?: () => number;
};

const ZENEX_SKIP_ACTIONS = new Set(["Cancel perps order", "Claim perps credit"]);

function fmtAmt(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1000) return Math.round(n).toLocaleString("en-US");
  if (n >= 1) return n.toFixed(2).replace(/\.?0+$/, "");
  return n.toPrecision(3);
}

/** True when Horizon operation id `a` is strictly newer than cursor `b`. */
export function isNewerOpId(a: string, b: string): boolean {
  if (!a) return false;
  if (!b) return true;
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return BigInt(a) > BigInt(b);
  return a !== b;
}

/** Formats a classified Horizon operation into a trade notification string, or null if not a trade. */
export function formatTradeAlert(item: ActivityItem, label: string): string | null {
  if (!item.ok) return null;
  const isPerpsTrade = item.protocol === "Zenex" && !ZENEX_SKIP_ACTIONS.has(item.action);
  if (item.kind !== "swap" && !isPerpsTrade) return null;

  if (item.kind === "swap") {
    const outLeg = item.legs.find((l) => l.dir === "out");
    const inLeg = item.legs.find((l) => l.dir === "in");
    const sold = outLeg ? `${fmtAmt(outLeg.amount)} ${outLeg.code}`.trim() : "";
    const bought = inLeg ? `${fmtAmt(inLeg.amount)} ${inLeg.code}`.trim() : "";
    const pair = sold && bought ? `${sold} → ${bought}` : sold || bought || "assets";
    const venue = item.protocol ? ` on ${item.protocol}` : "";
    return `${label} traded: Swap ${pair}${venue}`.slice(0, 500);
  }

  const moved = item.legs
    .map((l) => `${fmtAmt(l.amount)} ${l.code}`.trim())
    .filter(Boolean)
    .join(", ");
  return `${label} traded: ${item.action}${moved ? ` (${moved})` : ""} on Zenex`.slice(0, 500);
}

async function defaultFetchOps(address: string, limit: number): Promise<ActivityOp[]> {
  return withNetwork("mainnet", async () => {
    const url = `${horizonUrl()}/accounts/${address}/operations?order=desc&limit=${limit}&include_failed=false&join=transactions`;
    const r = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(`horizon ${r.status}`);
    const body = (await r.json()) as { _embedded?: { records?: ActivityOp[] } };
    return body._embedded?.records ?? [];
  });
}

async function upsertCursor(address: string, lastOpId: string, checkedAt: string): Promise<void> {
  await getPool().query(
    "INSERT INTO follow_trade_cursors (address, last_op_id, checked_at) VALUES ($1, $2, $3) ON CONFLICT (address) DO UPDATE SET last_op_id = $2, checked_at = $3",
    [address, lastOpId, checkedAt],
  );
}

/**
 * Sets the baseline Horizon cursor when trade alerts are enabled for `target` so existing history
 * does not trigger retroactive notifications.
 */
export async function initFollowCursor(target: string, deps?: FollowAlertDeps): Promise<void> {
  if (!isWallet(target)) return;
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ last_op_id: string }>(
      "SELECT last_op_id FROM follow_trade_cursors WHERE address = $1 LIMIT 1",
      [target],
    );
    if (rows[0]?.last_op_id) return;
    const ops = await (deps?.fetchOps ?? defaultFetchOps)(target, 1).catch(() => []);
    const topId = ops[0]?.id ?? "";
    const nowIso = new Date((deps?.now ?? Date.now)()).toISOString();
    await upsertCursor(target, topId, nowIso);
  } catch {
    /* non-fatal; next check pass will establish baseline before alerting */
  }
}

async function loadLabels(addresses: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!addresses.length) return out;
  const { rows } = await getPool().query<{ address: string; username: string | null }>(
    `SELECT address, username FROM profiles WHERE address IN (${inList(addresses.length, 1)})`,
    addresses,
  );
  for (const r of rows) {
    if (r.username) out.set(r.address, r.username);
  }
  return out;
}

async function runAlertScan(onlyFollower?: string, deps?: FollowAlertDeps): Promise<number> {
  const nowFn = deps?.now ?? Date.now;
  const fetchOps = deps?.fetchOps ?? defaultFetchOps;
  await ensureSchema();
  const pool = getPool();

  const followeeQuery = onlyFollower
    ? pool.query<{ followee: string }>(
        "SELECT DISTINCT followee FROM follows WHERE notify = 1 AND follower = $1 LIMIT 20",
        [onlyFollower],
      )
    : pool.query<{ followee: string }>(
        "SELECT DISTINCT followee FROM follows WHERE notify = 1 LIMIT 20",
      );
  const { rows: followeeRows } = await followeeQuery;
  const followees = followeeRows.map((r) => r.followee).filter(isWallet).slice(0, MAX_FOLLOWEES_PER_PASS);
  if (!followees.length) return 0;

  const [subRes, curRes, labels, names] = await Promise.all([
    pool.query<{ follower: string; followee: string }>(
      `SELECT follower, followee FROM follows WHERE notify = 1 AND followee IN (${inList(followees.length, 1)})`,
      followees,
    ),
    pool.query<{ address: string; last_op_id: string; checked_at: string }>(
      `SELECT address, last_op_id, checked_at FROM follow_trade_cursors WHERE address IN (${inList(followees.length, 1)})`,
      followees,
    ),
    loadLabels(followees),
    protocolNames().catch(() => new Map<string, string>()),
  ]);

  const subscribersByFollowee = new Map<string, string[]>();
  for (const r of subRes.rows) {
    const list = subscribersByFollowee.get(r.followee) ?? [];
    list.push(r.follower);
    subscribersByFollowee.set(r.followee, list);
  }
  const cursors = new Map(curRes.rows.map((r) => [r.address, r]));

  let inserted = 0;
  for (const followee of followees) {
    const cur = cursors.get(followee);
    const nowMs = nowFn();
    if (cur?.checked_at) {
      const elapsed = nowMs - new Date(cur.checked_at).getTime();
      if (Number.isFinite(elapsed) && elapsed < FOLLOWEE_COOLDOWN_MS) continue;
    }

    const subscribers = subscribersByFollowee.get(followee) ?? [];
    if (!subscribers.length) continue;

    // First observation establishes a baseline without back-alerting historical trades.
    if (!cur) {
      const baseline = await fetchOps(followee, 1).catch(() => null);
      if (baseline) await upsertCursor(followee, baseline[0]?.id ?? "", new Date(nowMs).toISOString());
      continue;
    }

    const ops = await fetchOps(followee, 10).catch(() => null);
    if (!ops) continue;
    const newestId = ops[0]?.id ?? cur.last_op_id;
    const nowIso = new Date(nowMs).toISOString();
    const freshOps = ops.filter((op) => isNewerOpId(op.id, cur.last_op_id));

    // Advance the cursor before inserting notifications so concurrent ticks cannot re-alert.
    await upsertCursor(followee, isNewerOpId(newestId, cur.last_op_id) ? newestId : cur.last_op_id, nowIso);
    if (!freshOps.length) continue;

    const label = labels.get(followee) ?? shortAddr(followee);
    const alerts: string[] = [];
    for (const op of [...freshOps].reverse()) {
      const item = await classifyActivityOp(op, followee).catch(() => null);
      if (!item) continue;
      if (!item.protocol && item.counterparty) item.protocol = names.get(item.counterparty) ?? null;
      if (item.kind === "swap" && !item.protocol) item.protocol = "Soroswap aggregator";
      const text = formatTradeAlert(item, label);
      if (text) alerts.push(text);
    }
    if (!alerts.length) continue;

    for (const text of alerts) {
      for (const follower of subscribers) {
        await pool.query("INSERT INTO notifications (wallet, text) VALUES ($1, $2)", [follower, text]);
        inserted++;
      }
    }
  }
  return inserted;
}

/**
 * Checks followed wallets that have trade alerts enabled and emits unread notifications for any
 * newly settled trades. Safe against concurrent callers and Horizon rate limits.
 */
export async function checkFollowTradeAlerts(onlyFollower?: string, deps?: FollowAlertDeps): Promise<number> {
  if (onlyFollower && !isWallet(onlyFollower)) return 0;
  const key = onlyFollower ?? "__all__";
  const now = (deps?.now ?? Date.now)();
  const cooldown = onlyFollower ? FOLLOWER_COOLDOWN_MS : GLOBAL_COOLDOWN_MS;
  const customRun = Boolean(deps?.fetchOps || deps?.now);

  if (!customRun) {
    const prevAt = lastScanAt.get(key) ?? 0;
    if (now - prevAt < cooldown) return 0;
    const active = inflight.get(key);
    if (active && now - active.at < INFLIGHT_MAX_MS) return active.p;
  }

  const p = runAlertScan(onlyFollower, deps)
    .then((count) => {
      if (!customRun) {
        if (lastScanAt.size > 500) lastScanAt.clear();
        lastScanAt.set(key, Date.now());
      }
      return count;
    })
    .finally(() => {
      if (!customRun && inflight.get(key)?.p === p) inflight.delete(key);
    });

  if (!customRun) inflight.set(key, { at: now, p });
  return p;
}
