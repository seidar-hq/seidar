// Hands-off automation API (OZ smart account + guard + keeper). Dev-only until the audited
// contracts are deployed: with automationConfig().enabled false every route answers "not live" and
// builds nothing, so it is inert in production (contracts/automation/SECURITY.md).
//
// A user automation = one row in "automations" + the keeper rules it needs on the smart account
// (OZ context rules, signer = keeper, policy = guard; see automation-rules.ts and the guard):
//   protection   Repay rule (health below) + debt approve, or Unwind rounds on a paused pool
//   leverage     Repay rule (health below) + debt approve, optional Boost rule (health above)
//                + collateral approve                             — Automated Leverage Management
//   repay_price  Repay rule (price, one-shot, to a target) + debt approve, or Unwind rounds on a paused pool
//   boost_price  Boost rule (price, one-shot, floor + ceiling) + collateral approve
//   stop_loss    Close rule (price under, one-shot) + debt approve
//   take_profit  Close rule (price over, one-shot) + debt approve
//   switch       Switch rule (price, one-shot, source pinned) + new-collateral approve
//   limit              Swap rule on the sold token (budget + min rate)
//   limit_oco          Two Swap rules (take_profit + stop_loss) on the sold token; filling one cancels the other
//   limit_buy_oco      Entry Swap rule (quote -> base) plus linked take_profit + stop_loss Swap exit rules
//   limit_trailing_sl  Keeper-tracked trailing stop Swap rule (trigger = Always + max_fill oracle floor)
//   dca                Swap rule on the sold token (budget + per-run fill + max slippage, cooldown = interval)
//   lp_compound  Compound rules on the Aqua pool, AQUA and the pool tokens
//   lp_exit      LpExit rules on the Aqua pool and its share token
//
// XOXNO (mainnet): the same lending kinds on an XOXNO account — pool = the XOXNO controller,
// one keeper rule on the controller per role, no approve rules.
//
// Flow, all derived from what the owner signs on chain (there is no API login):
//   POST /automation/rule/build {owner, account, plan, role}  once per rule; the owner signs each.
//        Every rule is named with the plan's tag (automation-rules.ts planTag).
//   POST /automation/register {owner, account, plan}          finds the plan's rules on chain by
//        tag, checks target / signer / policy / guard params match the plan exactly, then the
//        keeper starts watching.
//   Disable: POST /automation/rule/remove per rule (owner-signed), then POST /automation/status
//        {owner, id, status: "off"} — refused while any of its rules is still on chain, so only
//        the owner (by removing them) can stop an automation. The keeper also stops on its own
//        when the rules are gone.

import {
  addRuleOp,
  automationPools,
  bandFromChain,
  bandOf,
  bandsOverlap,
  guardParams,
  parsePlan,
  planProblem,
  planTag,
  type Band,
  type Plan,
  type RuleSpec,
  XOXNO_CONTROLLER,
} from "./automation-rules.js";
import { xoxnoAccounts } from "./lending.js";
import { xoxnoCross, xoxnoPosition } from "./xoxno-position.js";
import { blendPosition, crossPrice, positionView, reserveFactors } from "./blend-position.js";
import { ensureSchema, getPool } from "./db.js";
import { isTestnet, network } from "./net.js";
import { sorobanView, sorobanViewRaw, withRpc } from "./rpc.js";
import { accountOwner, automationConfig, buildDeployAccount, buildSmartAccountTx, NOT_LIVE } from "./smart-account-tx.js";

const isContract = (v: string) => /^C[A-Z2-7]{55}$/.test(v);
const isAccount = (v: string) => /^G[A-Z2-7]{55}$/.test(v);
const fail = (error: string, status = 200) => ({ status, body: { ok: false, error } });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 220);
/** config/rules come back as objects on Postgres and strings on D1: parse defensively. */
export const asJson = <T>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};

export const KINDS = [
  "protection",
  "leverage",
  "repay_price",
  "boost_price",
  "stop_loss",
  "take_profit",
  "switch",
  "debt_switch",
  "limit",
  "limit_oco",
  "limit_buy_oco",
  "limit_trailing_sl",
  "dca",
  "lp_compound",
  "lp_exit",
] as const;
export type Kind = (typeof KINDS)[number];

// ---------- on-chain reads (injectable for tests) ----------

export type OnChainRule = { id: number; name: string; kind: string; target: string | null; signers: string[]; policies: string[] };
export type Chain = {
  owner(account: string): Promise<string | null>;
  /** Every context rule on the account (ids are never reused). */
  rules(account: string): Promise<OnChainRule[]>;
  /** The guard's installed params for a rule, as base64 XDR (null = none). */
  params(account: string, id: number): Promise<string | null>;
  /** The repeating repay/boost bands on one position. */
  bands(account: string, pool: string, accountId: string): Promise<Band[]>;
};

function toRule(id: number, r: { name?: unknown; context_type?: unknown; signers?: unknown[]; policies?: unknown[] }): OnChainRule {
  const ct = Array.isArray(r.context_type) ? r.context_type : [r.context_type];
  return {
    id,
    name: String(r.name ?? ""),
    kind: String(ct[0] ?? ""),
    target: ct[1] != null ? String(ct[1]) : null,
    signers: (r.signers ?? []).map((s) => (Array.isArray(s) ? `${String(s[0])}:${String(s[1] ?? "")}` : String(s))),
    policies: (r.policies ?? []).map(String),
  };
}

export const liveChain: Chain = {
  owner: accountOwner,
  async rules(account) {
    const sdk = await import("@stellar/stellar-sdk");
    const n = Number(await sorobanView(account, "get_context_rules_count"));
    const out: OnChainRule[] = [];
    for (let id = 0, seen = 0; seen < n && id < n + 64; id++) {
      const r = await sorobanView(account, "get_context_rule", [sdk.nativeToScVal(id, { type: "u32" })]).catch(() => null);
      if (!r) continue; // removed id
      seen++;
      out.push(toRule(id, r as Parameters<typeof toRule>[1]));
    }
    return out;
  },
  async params(account, id) {
    const sdk = await import("@stellar/stellar-sdk");
    const cfg = automationConfig();
    const v = await sorobanViewRaw(cfg.guard!, "params", [sdk.Address.fromString(account).toScVal(), sdk.nativeToScVal(id, { type: "u32" })]);
    return v.switch().name === "scvVoid" ? null : v.toXDR("base64");
  },
  async bands(account, pool, accountId) {
    const sdk = await import("@stellar/stellar-sdk");
    const cfg = automationConfig();
    const list = (await sorobanView(cfg.guard!, "bands", [
      sdk.Address.fromString(account).toScVal(),
      sdk.Address.fromString(pool).toScVal(),
      sdk.nativeToScVal(BigInt(accountId || "0"), { type: "u64" }),
    ])) as { kind?: unknown; level?: unknown }[];
    return (list ?? []).map(bandFromChain).filter((b): b is Band => b != null);
  },
};
let chain: Chain = liveChain;
/** Tests: replace the on-chain readers. */
export function useChain(c: Chain | null) {
  chain = c ?? liveChain;
}

/** Read one rule's on-chain GuardParams `max_amount` (null if unavailable/unset). */
export async function ruleMaxAmount(account: string, id: number, c: Chain = chain): Promise<bigint | null> {
  const xdr = await c.params(account, id);
  if (!xdr) return null;
  const sdk = await import("@stellar/stellar-sdk");
  const raw = sdk.scValToNative(sdk.xdr.ScVal.fromXDR(xdr, "base64")) as { max_amount?: unknown } | null;
  if (raw?.max_amount == null) return null;
  const max = BigInt(raw.max_amount as bigint | number | string);
  return max > 0n ? max : null;
}

/** Read one rule's on-chain GuardParams `fee_bps` ceiling (null if unavailable). */
export async function ruleFeeBps(account: string, id: number, c: Chain = chain): Promise<number | null> {
  const xdr = await c.params(account, id);
  if (!xdr) return null;
  const sdk = await import("@stellar/stellar-sdk");
  const raw = sdk.scValToNative(sdk.xdr.ScVal.fromXDR(xdr, "base64")) as { fee_bps?: unknown } | null;
  if (raw?.fee_bps == null) return null;
  const bps = Number(raw.fee_bps);
  return Number.isInteger(bps) && bps >= 0 ? bps : null;
}

/**
 * The plan's rules on the account, by role — each named with the plan's tag, on the spec's target,
 * signed by the keeper only, guarded by the Seidar guard only, with exactly the spec's guard
 * params. Returns the ids, or why the plan isn't fully (or exactly) installed.
 */
export async function planRulesOnChain(account: string, plan: Plan, c: Chain = chain): Promise<{ ids: Record<string, number> } | { error: string }> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const tag = await planTag(account, plan);
  const rules = (await c.rules(account)).filter((r) => r.name === tag);
  const ids: Record<string, number> = {};
  const used = new Set<number>();
  for (const spec of plan.rules) {
    const want = guardParams(sdk, spec).toXDR("base64");
    let found: number | null = null;
    for (const r of rules) {
      if (used.has(r.id) || r.kind !== "CallContract" || r.target !== spec.target) continue;
      if (r.signers.length !== 1 || r.signers[0] !== `Delegated:${cfg.keeper}`) continue;
      if (r.policies.length !== 1 || r.policies[0] !== cfg.guard) continue;
      if ((await c.params(account, r.id)) !== want) continue;
      found = r.id;
      break;
    }
    if (found == null) return { error: `the ${spec.role.replace("_", " ")} rule isn't on the account yet — finish every enable step first` };
    used.add(found);
    ids[spec.role] = found;
  }
  return { ids };
}

/** A new repeating repay/boost rule would overlap one already on this position (mirrors install). */
export async function bandProblem(account: string, spec: RuleSpec, c: Chain = chain): Promise<string | null> {
  const mine = bandOf(spec);
  if (!mine) return null;
  const existing = await c.bands(account, spec.pool, spec.xoxnoAccount ?? "0").catch(() => [] as Band[]);
  return existing.some((b) => bandsOverlap(mine, b))
    ? "this would overlap another automation on the position: a boost must end at or above every repay trigger, and a repeating price repay can't sit next to a repeating boost"
    : null;
}

// ---------- routes ----------

export async function getAutomationConfig() {
  const c = automationConfig();
  const ledger = await withRpc((srv) => srv.getLatestLedger())
    .then((l) => l.sequence)
    .catch(() => null);
  return {
    status: 200,
    body: {
      ok: true,
      // The contracts are live on this network: the UI gates Enable on this.
      enabled: c.enabled,
      network: network(),
      guard: c.guard,
      strategy: c.strategy,
      router: c.router,
      keeper: c.keeper,
      ledger,
      // Blend pools whose status allows the flash-loan automations now.
      supportedPools: c.enabled ? await automationPools().catch(() => []) : [],
      // Every Blend pool with its status (the panels say why one is off).
      blendPools: !c.enabled
        ? []
        : isTestnet()
          ? (await automationPools().catch(() => [])).map((address) => ({ address, name: "Blend testnet", status: 1 }))
          : await (await import("./pools.js")).blendPoolsInfo().then((ps) => ps.map((p) => ({ address: p.address, name: p.name, status: p.status }))).catch(() => []),
      xoxno: { controller: XOXNO_CONTROLLER, supported: c.enabled && !isTestnet() },
    },
  };
}

/** The next signature to create an owner's smart account (just the deploy; the account code must
 *  already be uploaded on this network by the deployment script). */
export async function deployAccount(body: { owner?: string } | null) {
  const owner = String(body?.owner ?? "");
  if (!isAccount(owner)) return fail("owner G-address required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    const { xdr, account } = await buildDeployAccount(owner);
    return { status: 200, body: { ok: true, xdr, account } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** Record an account after its deploy tx confirmed (owner verified on chain). Display names live
 *  in the owner's browser only: a server-side name anyone could set is a phishing vector. */
export async function registerAccount(body: { owner?: string; account?: string; hash?: string } | null) {
  const owner = String(body?.owner ?? "");
  const account = String(body?.account ?? "");
  if (!isAccount(owner) || !isContract(account)) return fail("owner + account required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    if ((await chain.owner(account)) !== owner) return fail("account is not a Seidar account owned by this wallet");
    const hash = String(body?.hash ?? "");
    await ensureSchema();
    await getPool().query(
      `INSERT INTO automation_accounts (address, owner_wallet, deploy_tx, network, name) VALUES ($1, $2, $3, $4, '')
       ON CONFLICT (address) DO NOTHING`,
      [account, owner, /^[0-9a-f]{64}$/.test(hash) ? hash : "", network()],
    );
    return { status: 200, body: { ok: true } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** The wallet's Seidar smart accounts on this network. */
export async function listSmartAccounts(owner: string) {
  if (!isAccount(owner)) return fail("invalid owner", 400);
  if (!automationConfig().enabled) return { status: 200, body: { ok: true, accounts: [] } };
  try {
    await ensureSchema();
    const { rows } = await getPool().query<{ address: string; deploy_tx: string; created_at: string }>(
      "SELECT address, deploy_tx, created_at FROM automation_accounts WHERE owner_wallet = $1 AND network = $2 ORDER BY created_at",
      [owner, network()],
    );
    return {
      status: 200,
      body: { ok: true, accounts: rows.map((r) => ({ address: r.address, txHash: r.deploy_tx, created_at: new Date(r.created_at).toISOString() })) },
    };
  } catch (e) {
    return fail(errMsg(e));
  }
}

export async function listAutomation(owner: string) {
  if (!isAccount(owner)) return fail("invalid owner", 400);
  if (!automationConfig().enabled) return { status: 200, body: { ok: true, automations: [], runs: [] } };
  try {
    await ensureSchema();
    const pool = getPool();
    const { rows: automations } = await pool.query<Record<string, unknown>>(
      "SELECT * FROM automations WHERE owner_wallet = $1 AND network = $2 ORDER BY id DESC",
      [owner, network()],
    );
    const ids = automations.map((p) => Number(p.id));
    const runs = ids.length
      ? (await pool.query("SELECT * FROM automation_runs WHERE automation_id IN (" + ids.map((_, i) => `$${i + 1}`).join(",") + ") ORDER BY id DESC LIMIT 200", ids)).rows
      : [];
    return {
      status: 200,
      body: {
        ok: true,
        automations: automations.map((a) => ({
          ...a,
          config: asJson(a.config, {}),
          rules: asJson(a.rules, []),
          state: asJson(a.state, {}),
        })),
        runs,
      },
    };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** The account's context rules on chain, with the guard's params decoded (the "rules" panel). */
export async function listRules(account: string) {
  if (!isContract(account)) return fail("account required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const cfg = automationConfig();
    const rules = await chain.rules(account);
    const out = [];
    for (const r of rules) {
      const raw = r.id === 0 ? null : await chain.params(account, r.id).catch(() => null);
      let params: unknown = null;
      try {
        params = raw ? sdk.scValToNative(sdk.xdr.ScVal.fromXDR(raw, "base64")) : null;
      } catch {
        params = null;
      }
      out.push({ ...r, keeper: r.signers.includes(`Delegated:${cfg.keeper}`), guarded: r.policies.includes(cfg.guard ?? ""), params });
    }
    return { status: 200, body: { ok: true, rules: JSON.parse(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** One owner-signed add_context_rule: the plan's rule for `role`, named with the plan's tag. */
export async function buildRuleStep(body: { owner?: string; account?: string; plan?: unknown; role?: string } | null) {
  const cfg = automationConfig();
  if (!cfg.enabled) return fail(NOT_LIVE);
  const owner = String(body?.owner ?? "");
  const account = String(body?.account ?? "");
  if (!isAccount(owner) || !isContract(account)) return fail("owner + smart account required", 400);
  const plan = parsePlan(body?.plan);
  if (!plan) return fail("invalid automation plan");
  const problem = planProblem(plan, { account, strategy: cfg.strategy, guard: cfg.guard });
  if (problem) return fail(problem);
  const spec = plan.rules.find((r) => r.role === body?.role);
  if (!spec) return fail("no such rule in this automation");
  // A Blend flash rule needs a pool whose status allows borrowing (Unwind is for the rest).
  if (!spec.xoxnoAccount && spec.pool !== XOXNO_CONTROLLER && ["Repay", "Boost", "Close", "Switch"].includes(spec.action) && !isTestnet()) {
    const { blendPoolsInfo, poolStatusNote } = await import("./pools.js");
    const info = (await blendPoolsInfo().catch(() => [])).find((p) => p.address === spec.pool);
    const note = info ? poolStatusNote(info.status) : null;
    if (note) return fail(note);
  }
  try {
    if ((await chain.owner(account)) !== owner) return fail("account is not a Seidar account owned by this wallet");
    const overlap = await bandProblem(account, spec);
    if (overlap) return fail(overlap);
    const tag = await planTag(account, plan);
    const { xdr } = await buildSmartAccountTx({ signer: owner, account, op: await addRuleOp(account, spec, tag) });
    return { status: 200, body: { ok: true, xdr, tag } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** Owner-signed remove_context_rule (the owner rule 0 is never removed). */
export async function buildRemoveRule(body: { owner?: string; account?: string; ruleId?: number } | null) {
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  const owner = String(body?.owner ?? "");
  const account = String(body?.account ?? "");
  const id = Number(body?.ruleId);
  if (!isAccount(owner) || !isContract(account)) return fail("owner + smart account required", 400);
  if (!Number.isInteger(id) || id <= 0) return fail("ruleId required (the owner rule 0 cannot be removed)");
  try {
    if ((await chain.owner(account)) !== owner) return fail("account is not a Seidar account owned by this wallet");
    const sdk = await import("@stellar/stellar-sdk");
    const op = new sdk.Contract(account).call("remove_context_rule", sdk.nativeToScVal(id, { type: "u32" }));
    const { xdr } = await buildSmartAccountTx({ signer: owner, account, op });
    return { status: 200, body: { ok: true, xdr } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** Start keeper watching once every rule of the plan is on chain, exactly as planned. */
export async function registerAutomation(body: { owner?: string; account?: string; plan?: unknown } | null) {
  const owner = String(body?.owner ?? "");
  const account = String(body?.account ?? "");
  if (!isAccount(owner) || !isContract(account)) return fail("owner + account required", 400);
  const cfg = automationConfig();
  if (!cfg.enabled) return fail(NOT_LIVE);
  const plan = parsePlan(body?.plan);
  if (!plan) return fail("invalid automation plan");
  const problem = planProblem(plan, { account, strategy: cfg.strategy, guard: cfg.guard });
  if (problem) return fail(problem);
  try {
    if ((await chain.owner(account)) !== owner) return fail("account is not a Seidar account owned by this wallet");
    const found = await planRulesOnChain(account, plan);
    if ("error" in found) return fail(found.error);
    const tag = await planTag(account, plan);
    await ensureSchema();
    const db = getPool();
    // A rule belongs to one live automation.
    const { rows: live } = await db.query<{ id: number; rules: unknown; tag: string }>(
      "SELECT id, rules, tag FROM automations WHERE account = $1 AND network = $2 AND status <> 'off'",
      [account, network()],
    );
    // The same signed plan again (a retry, or anyone replaying it): it already runs, exactly as signed.
    const foundIds = Object.values(found.ids).map(Number);
    const same = live.find((r) => {
      if (r.tag !== tag) return false;
      const ids = asJson<{ id: number }[]>(r.rules, []).map((x) => Number(x.id));
      return ids.length > 0 && ids.length === foundIds.length && ids.every((x) => foundIds.includes(x));
    });
    if (same) return { status: 200, body: { ok: true, id: Number(same.id), rules: asJson(same.rules, []) } };
    const taken = new Set(live.flatMap((r) => asJson<{ id: number }[]>(r.rules, []).map((x) => Number(x.id))));
    if (foundIds.some((id) => taken.has(id))) return fail("these rules already run an automation");
    const rules = plan.rules.map((r) => ({ id: found.ids[r.role], role: r.role, target: r.target }));
    const { rows } = await db.query(
      `INSERT INTO automations (account, owner_wallet, kind, pool, collateral, debt, config, rules, network, tag)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [account, owner, plan.kind, plan.pool, plan.collateral, plan.debt, JSON.stringify(plan.config), JSON.stringify(rules), network(), tag],
    );
    return { status: 200, body: { ok: true, id: rows[0]?.id, rules } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** The automation's rules that are still on the account. */
export async function rulesStillOn(account: string, ids: number[], c: Chain = chain): Promise<number[]> {
  const live = new Set((await c.rules(account)).map((r) => r.id));
  return ids.filter((id) => live.has(id));
}

/** Stop keeper watching: only once the owner has removed every rule of the automation on chain. */
export async function setAutomationStatus(body: { owner?: string; id?: number; status?: string } | null) {
  const owner = String(body?.owner ?? "");
  const id = Number(body?.id);
  if (!isAccount(owner) || !Number.isInteger(id)) return fail("owner + id required", 400);
  if (body?.status !== "off") return fail("status must be off (an automation restarts by enabling it again)");
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    await ensureSchema();
    const db = getPool();
    const { rows } = await db.query<{ account: string; rules: unknown }>("SELECT account, rules FROM automations WHERE id = $1 AND owner_wallet = $2", [id, owner]);
    if (!rows[0]) return fail("automation not found for this wallet");
    const ids = asJson<{ id: number }[]>(rows[0].rules, []).map((r) => Number(r.id));
    const left = await rulesStillOn(rows[0].account, ids);
    if (left.length) return fail(`remove its keeper rules first (still on the account: #${left.join(", #")})`);
    await db.query("UPDATE automations SET status = 'off', last_note = $3 WHERE id = $1 AND owner_wallet = $2", [id, owner, "Turned off: its rules were removed."]);
    return { status: 200, body: { ok: true } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/**
 * Move a token between the owner's wallet and their smart account: "in" is a plain transfer from
 * the wallet; "out" is the account's transfer back to its owner (owner-signed through rule 0).
 * Only ever between the account and its own owner — never a third address.
 */
export async function buildAccountTransfer(body: { owner?: string; account?: string; token?: string; amount?: string; direction?: string } | null) {
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  const owner = String(body?.owner ?? "");
  const account = String(body?.account ?? "");
  const token = String(body?.token ?? "");
  const amount = String(body?.amount ?? "");
  const dir = body?.direction;
  if (!isAccount(owner) || !isContract(account) || !isContract(token)) return fail("owner, account and token required", 400);
  if (!/^[1-9]\d{0,30}$/.test(amount)) return fail("amount must be a positive whole number of base units", 400);
  if (dir !== "in" && dir !== "out") return fail("direction must be in | out", 400);
  try {
    if ((await chain.owner(account)) !== owner) return fail("account is not a Seidar account owned by this wallet");
    const sdk = await import("@stellar/stellar-sdk");
    const a = (x: string) => sdk.Address.fromString(x).toScVal();
    const [from, to] = dir === "in" ? [owner, account] : [account, owner];
    const op = new sdk.Contract(token).call("transfer", a(from), a(to), sdk.nativeToScVal(BigInt(amount), { type: "i128" }));
    if (dir === "in") {
      const { buildInvoke } = await import("./rpc.js");
      const { xdr } = await buildInvoke({ from: owner, op });
      return { status: 200, body: { ok: true, xdr } };
    }
    const { xdr } = await buildSmartAccountTx({ signer: owner, account, op });
    return { status: 200, body: { ok: true, xdr } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** The smart account's token balances (the tokens Seidar lists that it holds). */
export async function accountBalances(account: string, tokens: string[]) {
  if (!isContract(account)) return fail("account required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  const list = tokens.filter(isContract).slice(0, 12);
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const out = await Promise.all(
      list.map(async (t) => {
        const b = await sorobanView(t, "balance", [sdk.Address.fromString(account).toScVal()]).catch(() => 0n);
        return { token: t, balance: String(b ?? 0) };
      }),
    );
    return { status: 200, body: { ok: true, balances: out } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** An Aqua pool as the LP automations see it: its tokens, share token, the account's shares and
 *  pending AQUA, and the oracle / reward token the rules use. Mainnet only. */
export async function automationAqua(pool: string, account: string) {
  if (!isContract(pool) || !isContract(account)) return fail("pool + account required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  if (isTestnet()) return fail("Aqua is mainnet only.");
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const { AQUA_TOKEN, LP_ORACLE } = await import("./automation-rules.js");
    const acct = sdk.Address.fromString(account).toScVal();
    const [tokens, share] = await Promise.all([sorobanView(pool, "get_tokens"), sorobanView(pool, "share_id")]);
    const [shares, reward] = await Promise.all([
      sorobanView(String(share), "balance", [acct]).catch(() => 0n),
      sorobanView(pool, "get_user_reward", [acct]).catch(() => 0n),
    ]);
    return {
      status: 200,
      body: { ok: true, tokens: (tokens as unknown[]).map(String), share: String(share), shares: String(shares ?? 0), pendingAqua: String(reward ?? 0), oracle: LP_ORACLE, aqua: AQUA_TOKEN },
    };
  } catch {
    return fail("Not an Aqua pool (or it can't be read right now).");
  }
}

type XAccount = { accountId: string; spokeId: number; supplied?: { sac: string; hubId: number; amountRaw: string }[]; borrow?: { sac: string; hubId: number; amountRaw: string }[] };

async function xAccountsOf(account: string): Promise<XAccount[]> {
  const r = await xoxnoAccounts(account);
  const body = r.body as { ok: boolean; accounts?: XAccount[] };
  return body.ok ? (body.accounts ?? []) : [];
}

/** The account's position as the guard prices it: Blend (pool oracle) or an XOXNO account. */
export async function automationPosition(account: string, pool: string, accountId?: string) {
  if (!isContract(account) || !isContract(pool)) return fail("account + pool required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    if (pool === XOXNO_CONTROLLER) {
      if (isTestnet()) return fail("XOXNO is mainnet only.");
      const accounts = await xAccountsOf(account);
      const list = accounts.map((x) => ({
        accountId: String(x.accountId),
        spokeId: Number(x.spokeId),
        hubId: Number(x.supplied?.[0]?.hubId ?? x.borrow?.[0]?.hubId ?? 1),
        hasDebt: (x.borrow ?? []).some((b) => BigInt(b.amountRaw ?? "0") > 0n),
      }));
      const pick = accountId ? list.find((x) => x.accountId === accountId) : (list.find((x) => x.hasDebt) ?? list[0]);
      if (!pick) return { status: 200, body: { ok: true, position: null, xoxnoAccounts: list } };
      const pos = await xoxnoPosition(Number(pick.accountId), account);
      const view = positionView(pos as unknown as Parameters<typeof positionView>[0]);
      return {
        status: 200,
        body: {
          ok: true,
          position: { ...view, accountId: pick.accountId, spokeId: pos.spokeId, legs: view.legs.map((l, i) => ({ ...l, hubId: pos.legs[i].hubId })) },
          xoxnoAccounts: list,
        },
      };
    }
    return { status: 200, body: { ok: true, position: positionView(await blendPosition(pool, account)) } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** Oracle price of base in quote — the value a price trigger compares. */
export async function automationPrice(pool: string, base: string, quote: string) {
  if (![pool, base, quote].every(isContract)) return fail("pool, base, quote required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    const price = pool === XOXNO_CONTROLLER ? await xoxnoCross(base, quote) : await crossPrice(pool, base, quote);
    return { status: 200, body: { ok: true, price } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** The pool's reserves with their collateral/liability factors (switch targets). */
export async function automationReserves(pool: string, spoke?: string, hub?: string) {
  if (!isContract(pool)) return fail("pool required", 400);
  if (!automationConfig().enabled) return fail(NOT_LIVE);
  try {
    if (pool === XOXNO_CONTROLLER) {
      const r = await fetch("https://api.xoxno.com/stellar-lending/reserves", { signal: AbortSignal.timeout(30_000) });
      const rows = ((await r.json()) as { spokeId: number; hubId: number; asset: string; decimals?: number; useAsCollateral?: boolean; liquidationThresholdBps?: number }[]) ?? [];
      const reserves = rows
        .filter((x) => x.spokeId === Number(spoke ?? 1) && x.hubId === Number(hub ?? 1) && x.useAsCollateral !== false && (x.liquidationThresholdBps ?? 0) > 0)
        .map((x) => ({ asset: x.asset, cf: (x.liquidationThresholdBps ?? 0) / 1e4, lf: 1, decimals: Number(x.decimals ?? 7) }));
      return { status: 200, body: { ok: true, reserves } };
    }
    const list = (await sorobanView(pool, "get_reserve_list")) as string[];
    const reserves = await Promise.all(list.map(async (asset) => ({ asset, ...(await reserveFactors(pool, asset)) })));
    return { status: 200, body: { ok: true, reserves } };
  } catch (e) {
    return fail(errMsg(e));
  }
}
