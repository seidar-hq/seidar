// Keeper sizing for the Aqua LP automations (contracts/automation/guard Compound / LpExit,
// contracts/automation/strategy compound / lp_exit):
//   lp_compound  once the account's pending AQUA is worth the owner's minimum, claim it, swap it
//                into the pool's tokens (half each for a two-token pool; a pool holding AQUA keeps
//                its half) along fresh aggregator routes, and deposit it back.
//   lp_exit      once Reflector's price crosses the owner's stop, withdraw every share at pro-rata
//                minimums inside the owner's bound.
// The v2 strategy reads the pool and the swap venue from the rule (arm_lp pins them), so the keeper
// passes only (account, pool_rule, reward_token, swaps, ...). Rules are still matched per auth
// context by the contract each one calls (pool, AQUA, a pool token, the share token).

import type { AggQuote } from "./aggregator-quote.js";
import { AQUA_TOKEN, LP_ORACLE } from "./automation-rules.js";
import { sorobanView } from "./rpc.js";
import { automationConfig } from "./smart-account-tx.js";

type RuleRef = { id: number; role: string; target: string };
export type LpAutomation = {
  id: number;
  account: string;
  pool: string;
  config: Record<string, unknown>;
  rules: RuleRef[];
};
export type LpBuilt = {
  op: unknown;
  ruleIds: (i: number, total: number, contract: string) => number;
  withdrawn: bigint;
  repaid: bigint;
  label: string;
};
type Quote = (amount: bigint, path: string[]) => Promise<AggQuote>;
type Say = (text: string) => Promise<void>;

function ruleFor(a: LpAutomation, contract: string): number {
  const r = a.rules.find((x) => x.target === contract);
  if (!r) throw new Error(`no keeper rule for ${contract.slice(0, 6)}…`);
  return r.id;
}
const poolRule = (a: LpAutomation) => ruleFor(a, a.pool);

/** Reflector price of `asset` (oracle units); its base asset is one unit. */
async function oraclePx(asset: string): Promise<{ px: bigint; dec: number }> {
  const sdk = await import("@stellar/stellar-sdk");
  const dec = Number(await sorobanView(LP_ORACLE, "decimals", []));
  const key = sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol("Stellar"), sdk.Address.fromString(asset).toScVal()]);
  const p = (await sorobanView(LP_ORACLE, "lastprice", [key]).catch(() => null)) as { price?: bigint } | null;
  if (p?.price != null && BigInt(p.price) > 0n) return { px: BigInt(p.price), dec };
  const base = (await sorobanView(LP_ORACLE, "base", [])) as unknown[];
  if (Array.isArray(base) && String(base[1]) === asset) return { px: 10n ** BigInt(dec), dec };
  throw new NoFeedError([asset]);
}

/** Reflector has no price for these assets (full contract ids). */
export class NoFeedError extends Error {
  constructor(public missing: string[]) {
    super(`no oracle price for ${missing.map((m) => `${m.slice(0, 6)}…`).join(", ")}`);
  }
}

/** Oracle price of `base` in `quote` (a plain number, as the UI sets it). */
export async function lpCrossPrice(base: string, quote: string): Promise<number> {
  const [b, q] = await Promise.allSettled([oraclePx(base), oraclePx(quote)]);
  const missing = [b, q].flatMap((r) => (r.status === "rejected" && r.reason instanceof NoFeedError ? r.reason.missing : []));
  if (missing.length) throw new NoFeedError(missing);
  if (b.status === "rejected") throw b.reason;
  if (q.status === "rejected") throw q.reason;
  return Number(b.value.px) / Number(q.value.px);
}

const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

export async function sizeCompound(a: LpAutomation, quote: Quote, say: Say): Promise<LpBuilt | null> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const reward = BigInt(String(await sorobanView(a.pool, "get_user_reward", [ad(a.account)])));
  const { px, dec } = await oraclePx(AQUA_TOKEN);
  const usd = (Number(reward) / 1e7) * (Number(px) / 10 ** dec);
  const min = Number(a.config.minRewardUsd ?? 1);
  if (usd < min) {
    await say(`Waiting — ${(Number(reward) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 2 })} AQUA pending (~$${usd.toFixed(2)}), compounds at $${min}.`);
    return null;
  }
  const tokens = ((await sorobanView(a.pool, "get_tokens", [])) as unknown[]).map(String);
  const others = tokens.filter((t) => t !== AQUA_TOKEN);
  if (others.length === 0) return null;
  const pull = tokens.includes(AQUA_TOKEN) ? (reward * 999n) / 2000n : (reward * 999n) / 1000n;
  const swaps: import("@stellar/stellar-sdk").xdr.ScVal[] = [];
  let left = pull;
  for (let i = 0; i < others.length; i++) {
    const amount = i === others.length - 1 ? left : pull / BigInt(others.length);
    left -= amount;
    const q = await quote(amount, [AQUA_TOKEN, others[i]]);
    const minOut = (q.out * 985n) / 1000n;
    if (minOut <= 0n) {
      await say("Waiting — pending rewards too small to swap.");
      return null;
    }
    swaps.push(
      sdk.xdr.ScVal.scvMap([
        new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("amount_in"), val: sdk.nativeToScVal(amount, { type: "i128" }) }),
        new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("min_out"), val: sdk.nativeToScVal(minOut, { type: "i128" }) }),
        new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("routes"), val: q.routes }),
        new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("token_out"), val: ad(others[i]) }),
      ]),
    );
  }
  const op = new sdk.Contract(cfg.strategy!).call(
    "compound",
    ad(a.account),
    sdk.nativeToScVal(poolRule(a), { type: "u32" }),
    ad(AQUA_TOKEN),
    sdk.xdr.ScVal.scvVec(swaps),
    sdk.nativeToScVal(0n, { type: "u128" }),
    sdk.nativeToScVal(deadline(), { type: "u64" }),
  );
  const humanAqua = (Number(reward) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return {
    op,
    ruleIds: (_i, _t, contract) => ruleFor(a, contract),
    withdrawn: pull,
    repaid: 0n,
    label: `Compounded ${humanAqua} AQUA (~$${usd.toFixed(2)}) back into the pool`,
  };
}

export async function sizeLpExit(a: LpAutomation, say: Say): Promise<LpBuilt | null> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const base = String(a.config.base ?? "");
  const quoteAsset = String(a.config.quote ?? "");
  const level = Number(a.config.price);
  const price = await lpCrossPrice(base, quoteAsset);
  const hit = a.config.direction === "over" ? price > level : price < level;
  if (!hit) {
    await say(`Watching — price ${price.toPrecision(6)}, stop at ${level}`);
    return null;
  }
  const share = String(await sorobanView(a.pool, "share_id", []));
  const shares = BigInt(String(await sorobanView(share, "balance", [ad(a.account)])));
  if (shares <= 0n) {
    await say("Triggered, but the account holds no liquidity in this pool.");
    return null;
  }
  const [reserves, total] = await Promise.all([
    sorobanView(a.pool, "get_reserves", []) as Promise<unknown[]>,
    sorobanView(a.pool, "get_total_shares", []),
  ]);
  const slip = BigInt(Math.round(Number(a.config.maxSlippageBps ?? 150)));
  // Half the owner's bound: the guard re-reads reserves at execution.
  const mins = reserves.map((r) => (((BigInt(String(r)) * shares) / BigInt(String(total))) * (20_000n - slip)) / 20_000n);
  const op = new sdk.Contract(cfg.strategy!).call(
    "lp_exit",
    ad(a.account),
    sdk.nativeToScVal(poolRule(a), { type: "u32" }),
    sdk.xdr.ScVal.scvVec(mins.map((m) => sdk.nativeToScVal(m, { type: "u128" }))),
  );
  return {
    op,
    ruleIds: (_i, _t, contract) => ruleFor(a, contract),
    withdrawn: shares,
    repaid: 0n,
    label: `LP stop loss: price ${price.toPrecision(6)} crossed ${level}, liquidity withdrawn to the account`,
  };
}
