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

export const LP_DEX_BY_PROTOCOL: Record<string, number> = {
  aqua: 0,
  soroswap: 1,
  phoenix: 2,
  comet: 3,
  curve: 4,
  aqua_clmm: 5,
  "aqua-clmm": 5,
  sushi: 6,
  sushi_v3: 6,
  "sushi-v3": 6,
};

export function resolveLpDex(config: Record<string, unknown>): number {
  if (typeof config.lpDex === "number" && Number.isInteger(config.lpDex) && config.lpDex >= 0 && config.lpDex <= 6) {
    return config.lpDex;
  }
  const proto = String(config.protocol ?? "aqua").toLowerCase();
  if (proto === "aqua" && (config.poolType === "concentrated" || config.tickLower != null || config.lpTickLower != null)) {
    return 5;
  }
  return LP_DEX_BY_PROTOCOL[proto] ?? 0;
}

export type LpExitDeps = {
  crossPrice?: (base: string, quote: string) => Promise<number>;
  view?: (contract: string, method: string, args?: import("@stellar/stellar-sdk").xdr.ScVal[]) => Promise<unknown>;
};

async function readLpExitState(
  dex: number,
  pool: string,
  account: string,
  config: Record<string, unknown>,
  view: NonNullable<LpExitDeps["view"]>,
): Promise<{ shares: bigint; reserves: bigint[]; total: bigint }> {
  const sdk = await import("@stellar/stellar-sdk");
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const i32 = (x: number) => sdk.nativeToScVal(x, { type: "i32" });
  const u32 = (x: number) => sdk.nativeToScVal(x, { type: "u32" });
  const u128 = (x: bigint) => sdk.nativeToScVal(x, { type: "u128" });
  const u256 = (x: bigint) => sdk.nativeToScVal(x, { type: "u256" });
  const big = (v: unknown) => BigInt(String(v ?? "0"));
  switch (dex) {
    case 0: {
      // Aqua
      const share = String(await view(pool, "share_id", []));
      const [sharesRaw, reservesRaw, totalRaw] = await Promise.all([
        view(share, "balance", [ad(account)]),
        view(pool, "get_reserves", []) as Promise<unknown[]>,
        view(pool, "get_total_shares", []),
      ]);
      return { shares: big(sharesRaw), reserves: reservesRaw.map(big), total: big(totalRaw) };
    }
    case 1: {
      // Soroswap pair (LP token = pair itself)
      const [sharesRaw, reservesRaw, totalRaw] = await Promise.all([
        view(pool, "balance", [ad(account)]),
        view(pool, "get_reserves", []) as Promise<unknown[]>,
        view(pool, "total_supply", []),
      ]);
      return { shares: big(sharesRaw), reserves: [big(reservesRaw[0]), big(reservesRaw[1])], total: big(totalRaw) };
    }
    case 2: {
      // Phoenix pool
      const info = (await view(pool, "query_pool_info", [])) as {
        asset_a: { amount: unknown };
        asset_b: { amount: unknown };
        asset_lp_share: { address: string; amount: unknown };
      };
      const share = String(info.asset_lp_share.address);
      const sharesRaw = await view(share, "balance", [ad(account)]);
      return {
        shares: big(sharesRaw),
        reserves: [big(info.asset_a.amount), big(info.asset_b.amount)],
        total: big(info.asset_lp_share.amount),
      };
    }
    case 3: {
      // Comet weighted pool (LP token = pool itself)
      const [sharesRaw, tokensRaw, totalRaw] = await Promise.all([
        view(pool, "balance", [ad(account)]),
        view(pool, "get_tokens", []) as Promise<unknown[]>,
        view(pool, "get_total_supply", []),
      ]);
      const reserves = await Promise.all(tokensRaw.map((t) => view(pool, "get_balance", [ad(String(t))]).then(big)));
      return { shares: big(sharesRaw), reserves, total: big(totalRaw) };
    }
    case 4: {
      // Curve StableSwap pool (LP token = pool itself)
      const [sharesRaw, reservesRaw, totalRaw] = await Promise.all([
        view(pool, "balance", [ad(account)]),
        view(pool, "get_balances", []) as Promise<unknown[]>,
        view(pool, "total_supply", []),
      ]);
      return { shares: big(sharesRaw), reserves: reservesRaw.map(big), total: big(totalRaw) };
    }
    case 5: {
      // Aqua CLMM range position: shares = total = liquidity, reserves = estimated principal out
      const lo = Number(config.tickLower ?? config.lpTickLower);
      const hi = Number(config.tickUpper ?? config.lpTickUpper);
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo >= hi) {
        throw new Error("Aqua CLMM LP exit requires valid tickLower < tickUpper");
      }
      const pos = (await view(pool, "get_position", [ad(account), i32(lo), i32(hi)])) as { liquidity: unknown };
      const liq = big(pos?.liquidity);
      if (liq <= 0n) return { shares: 0n, reserves: [0n, 0n], total: 0n };
      const est = (await view(pool, "estimate_withdraw_position", [ad(account), i32(lo), i32(hi), u128(liq)])) as unknown[];
      return { shares: liq, reserves: [big(est[0]), big(est[1])], total: liq };
    }
    case 6: {
      // Sushi V3 NFT position on PositionManager (`pool` = SUSHI.positionManager)
      const tokenId = Number(config.tokenId ?? config.lpTokenId);
      if (!Number.isInteger(tokenId) || tokenId < 0) {
        throw new Error("Sushi V3 LP exit requires a valid tokenId");
      }
      const owner = String(await view(pool, "owner_of", [u32(tokenId)]));
      if (owner !== account) return { shares: 0n, reserves: [0n, 0n], total: 0n };
      const pos = (await view(pool, "get_position_with_fees", [u32(tokenId)])) as {
        token0: unknown;
        token1: unknown;
        fee: unknown;
        liquidity: unknown;
      };
      const liq = big(pos?.liquidity);
      if (liq <= 0n) return { shares: 0n, reserves: [0n, 0n], total: 0n };
      const factory = String(await view(pool, "get_factory", []));
      const v3PoolRaw = await view(factory, "get_pool", [ad(String(pos.token0)), ad(String(pos.token1)), u32(Number(pos.fee))]);
      if (!v3PoolRaw) return { shares: 0n, reserves: [0n, 0n], total: 0n };
      const slot0 = (await view(String(v3PoolRaw), "slot0", [])) as { sqrt_price_x96: unknown };
      const princ = (await view(pool, "position_principal", [u32(tokenId), u256(big(slot0?.sqrt_price_x96))])) as unknown[];
      return { shares: liq, reserves: [big(princ[0]), big(princ[1])], total: liq };
    }
    default:
      throw new Error(`unsupported LP DEX ${dex}`);
  }
}

export async function sizeLpExit(a: LpAutomation, say: Say, deps?: LpExitDeps): Promise<LpBuilt | null> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  const ad = (x: string) => sdk.Address.fromString(x).toScVal();
  const base = String(a.config.base ?? "");
  const quoteAsset = String(a.config.quote ?? "");
  const level = Number(a.config.price);
  const over = a.config.direction === "over";
  const price = await (deps?.crossPrice ?? lpCrossPrice)(base, quoteAsset);
  const hit = over ? price > level : price < level;
  if (!hit) {
    await say(`Watching — price ${price.toPrecision(6)}, ${over ? "target" : "stop"} at ${level}`);
    return null;
  }
  const dex = resolveLpDex(a.config);
  const view = deps?.view ?? ((c, m, args) => sorobanView(c, m, args ?? []));
  const { shares, reserves, total } = await readLpExitState(dex, a.pool, a.account, a.config, view);
  if (shares <= 0n || total <= 0n || reserves.every((r) => r <= 0n)) {
    await say("Triggered, but the account holds no liquidity in this pool.");
    return null;
  }
  const slip = BigInt(Math.round(Number(a.config.maxSlippageBps ?? 150)));
  // Half the owner's bound: the guard re-reads reserves at execution.
  const mins = reserves.map((r) => (((r * shares) / total) * (20_000n - slip)) / 20_000n);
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
    label: `LP ${over ? "take profit" : "stop loss"}: price ${price.toPrecision(6)} crossed ${level}, liquidity withdrawn to the account`,
  };
}
