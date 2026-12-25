// Unified lending action builder: one request shape for Blend and XOXNO, one unsigned + simulated transaction back (user signs in wallet).
//
//   POST /lending/build {
//     protocol: "blend" | "xoxno",
//     from: G..., actions: [{ action, asset, amount }]   // amount: base units or "max"
//     pool?: C...                // Blend pool
//     xoxno?: { accountId?: string, spokeId: number, hubId: number }
//   }
//
// Blend `submit` is natively atomic across requests, so every action lands in
// ONE transaction. XOXNO takes one action kind per call; the
// response then carries `next` (the remaining actions) and the client builds
// again after the previous step confirms (fresh sequence each time).
//
// "max": Blend caps a withdraw to the live position inside the contract, so a large sentinel
// settles exactly. A Blend repay is different: the pool pulls the requested amount from the wallet
// first and refunds what exceeds the debt, so "max" repays the live debt + 0.1% (interest until the
// transaction lands; the rest comes back). XOXNO withdraw takes 0 = all; repay reads live debt + 0.2%.

import { PoolContract, RequestType } from "@blend-capital/blend-sdk";
import { isTestnet, networkPassphrase } from "./net.js";
import { sorobanView } from "./rpc.js";
import { invokeFor } from "./invoke.js";

/** Build for the position owner (wallet, or smart account via `signer`). */
const invokeAs = (from: string, signer: string | undefined, op: unknown) => invokeFor({ from, signer, op });

/** XOXNO builder options: a smart account is the caller, its owner wallet the source (SDK >= 1.0.234). */
const xoxnoOpts = (from: string, signer: string | undefined) => ({
  network: "mainnet" as const,
  caller: from,
  ...(isContract(from) ? { sourceAccount: signer! } : {}),
  sourceSequence: "0",
  controllerAddress: XOXNO_CONTROLLER,
});

export type LendingProtocol = "blend" | "xoxno" | "precept";
/** lend / unlend: plain supply that is never collateral (Blend Supply /
 *  Withdraw; XOXNO supply / withdraw in a spoke where it isn't collateral). */
export type LendingActionKind = "supply" | "withdraw" | "borrow" | "repay" | "lend" | "unlend";

export interface LendingAction {
  action: LendingActionKind;
  asset: string;
  amount: string;
}

export interface LendingBuildBody {
  protocol?: string;
  from?: string;
  /** Owner wallet that signs when `from` is a Seidar smart account. */
  signer?: string;
  actions?: LendingAction[];
  pool?: string;
  xoxno?: { accountId?: string; spokeId?: number; hubId?: number; resolveLatestAccount?: boolean };
}

const isContract = (v: string) => /^C[A-Z2-7]{55}$/.test(v);
const isAccount = (v: string) => /^G[A-Z2-7]{55}$/.test(v);
const KINDS = new Set(["supply", "withdraw", "borrow", "repay", "lend", "unlend"]);
const MAX_SENTINEL = (BigInt(1) << BigInt(62)).toString();

export const XOXNO_CONTROLLER = "CAUCMIN5KSXEVZ7NMXR3LZATGD5EFIEUI5XWTFLYRO2R5OTXI22WE5JX";

type Built = {
  ok: true;
  xdr: string;
  label: string;
  /** Remaining actions; client re-posts with these after this step confirms. */
  next: LendingBuildBody | null;
};
type Fail = { ok: false; error: string };

function fail(error: string): { status: number; body: Fail } {
  return { status: 200, body: { ok: false, error } };
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message.slice(0, 220) : String(e).slice(0, 220);
}

/** Blend v2 PoolError codes (blend-contracts-v2 pool/src/errors.rs). */
const BLEND_ERRORS: Record<string, string> = {
  "1200": "The pool rejected this request.",
  "1204": "The pool's status does not allow this action right now.",
  "1205": "This would put your health factor below the pool minimum — lower the amount.",
  "1206": "The pool is on ice or frozen — this action is paused by the pool.",
  "1207": "Not enough liquidity: the pool's utilization limit would be exceeded.",
  "1208": "Blend allows a limited number of positions per account — close one first.",
  "1209": "This asset isn't listed in this pool.",
  "1210": "The oracle price for this asset is unavailable or stale.",
  "1212": "A liquidation auction is running on this position. Wait for it to finish.",
  "1215": "Amount too small for the pool to account for. Try a larger amount.",
  "1216": "Amount too small: it rounds to zero in the pool. Try a larger amount.",
  "1217": "You don't have that much supplied in this pool.",
  "1218": "Amount too small: it rounds to zero in the pool. Try a larger amount.",
  "1219": "You don't owe that much of this asset in this pool.",
  "1220": "The reserve's supply cap is full.",
  "1223": "This reserve is disabled.",
  "1224": "Collateral is below the pool's minimum for borrowing.",
};

/** XOXNO controller codes users can hit (rs-lending-xlm catalog, as shipped in @xoxno/sdk-js). */
const XOXNO_ERRORS: Record<string, string> = {
  "43": "This XOXNO hub isn't active right now.",
  "44": "That XOXNO position belongs to another wallet.",
  "47": "Amount too small to borrow. Try a larger amount.",
  "49": "Amount too small to withdraw. Try a larger amount.",
  "100": "Not enough collateral: this would leave your XOXNO position under-collateralised. Repay some debt or withdraw less.",
  "102": "This would push your health factor too low. Lower the amount.",
  "104": "This spoke doesn't accept the asset as collateral.",
  "107": "This asset can't be borrowed on your spoke.",
  "109": "This XOXNO position holds as many assets as it can. Use another position.",
  "111": "XOXNO doesn't recognise that position type.",
  "112": "Not enough liquidity in the market for this amount right now.",
  "120": "You have no debt in this asset on XOXNO.",
  "121": "You have nothing supplied in this asset on XOXNO.",
  "122": "Repay your debt before closing this position.",
  "126": "With debt open, your collateral would fall below XOXNO's minimum. Keep more collateral.",
  "123": "This XOXNO market is insolvent right now, so the action is blocked.",
  "127": "The market's utilization limit would be exceeded. Try a smaller amount.",
  "205": "XOXNO's price sources disagree right now, so the action is paused. Try again shortly.",
  "206": "XOXNO's price feed is stale right now. Try again shortly.",
  "300": "That XOXNO spoke doesn't exist.",
  "301": "This spoke is deprecated.",
  "307": "This asset isn't listed on your spoke.",
  "310": "That position is on a different spoke. Pick the matching position or open a new one.",
  "311": "The spoke's supply cap is full.",
  "312": "The spoke's borrow cap is full.",
  "315": "This asset is paused on XOXNO.",
  "316": "This asset is frozen on XOXNO.",
};

function friendly(protocol: string, msg: string): string {
  const code = msg.match(/error #(\d+)/)?.[1];
  if ((protocol === "blend" || protocol === "precept") && code && BLEND_ERRORS[code]) {
    if (protocol === "precept" && code === "1224") return "Position is below this Precept market's minimum collateral or position size.";
    return BLEND_ERRORS[code];
  }
  // A pool asked for a reserve it doesn't have.
  if ((protocol === "blend" || protocol === "precept") && /Error\(Storage, MissingValue\)/.test(msg)) return BLEND_ERRORS["1209"];
  if (protocol === "xoxno" && code && XOXNO_ERRORS[code]) return XOXNO_ERRORS[code];
  // Our own RPC limits / network hiccups: not the user's input, so say to retry.
  if (/queue full|rate limit|429|timed? ?out|abort|ECONNRESET|fetch failed|503|502/i.test(msg))
    return "The Stellar network is busy right now. Try again in a moment.";
  return msg;
}

/** i128::MAX: Soroban token amounts are i128. */
const I128_MAX = (BigInt(1) << BigInt(127)) - BigInt(1);

function validAmount(a: string): boolean {
  return a === "max" || (/^\d{1,39}$/.test(a) && BigInt(a) > BigInt(0) && BigInt(a) <= I128_MAX);
}

const LABEL: Record<LendingActionKind, string> = {
  supply: "Supply",
  withdraw: "Withdraw",
  borrow: "Borrow",
  repay: "Repay",
  lend: "Lend",
  unlend: "Withdraw lent",
};

// ---------- Blend ----------

const BLEND_REQ: Record<LendingActionKind, number> = {
  supply: RequestType.SupplyCollateral,
  withdraw: RequestType.WithdrawCollateral,
  borrow: RequestType.Borrow,
  repay: RequestType.Repay,
  lend: RequestType.Supply,
  unlend: RequestType.Withdraw,
};

async function buildBlend(from: string, pool: string, actions: LendingAction[], signer?: string): Promise<Built> {
  if (!isContract(pool)) throw new Error("Blend pool contract required");
  for (const a of actions)
    if (a.amount === "max" && (a.action === "supply" || a.action === "borrow" || a.action === "lend"))
      throw new Error(`"max" is only valid for withdraw/repay`);
  // Repay "max": the live debt plus 0.1% (the pool refunds the excess).
  const repayAll = actions.some((a) => a.action === "repay" && a.amount === "max");
  const pos = repayAll ? await (await import("./blend-position.js")).blendPosition(pool, from) : null;
  const requests = actions.map((a) => {
    let amount = BigInt(a.amount === "max" ? MAX_SENTINEL : a.amount);
    if (a.action === "repay" && a.amount === "max") {
      const debt = pos?.legs.find((l) => l.asset === a.asset)?.debt ?? BigInt(0);
      if (debt <= BigInt(0)) throw new Error("You have no debt in this asset in this pool.");
      amount = debt + debt / BigInt(1000) + BigInt(1);
    }
    return { request_type: BLEND_REQ[a.action], address: a.asset, amount };
  });
  const Ctor = PoolContract as unknown as new (id: string) => { submit(a: unknown): string };
  const op = new Ctor(pool).submit({ from, spender: from, to: from, requests });
  const { xdr } = await invokeAs(from, signer, op);
  return { ok: true, xdr, label: actions.map((a) => LABEL[a.action]).join(" + "), next: null };
}

// ---------- XOXNO ----------

async function buildXoxno(
  from: string,
  actions: LendingAction[],
  x: { accountId?: string; spokeId?: number; hubId?: number; resolveLatestAccount?: boolean },
  signer?: string,
): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const lend = await import("@xoxno/sdk-js/stellar-lending");
  const hubId = Number(x.hubId);
  if (!Number.isInteger(hubId) || hubId <= 0) throw new Error("XOXNO hubId required");
  let accountId = x.accountId && /^\d+$/.test(x.accountId) ? x.accountId : "0";
  // After step 1 of a compound [supply, borrow] opens a new XOXNO account, look up the newest matching accountId.
  if (accountId === "0" && x.resolveLatestAccount) {
    try {
      const { createStellarLendingReadClient } = await import("@xoxno/sdk-js/stellar-lending/read");
      const client = createStellarLendingReadClient({ baseUrl: "https://api.xoxno.com" });
      const accounts = await client.positions(from);
      const matching = accounts
        .filter((a) => !x.spokeId || a.spokeId === x.spokeId)
        .sort((a, b) => Number(b.accountId) - Number(a.accountId));
      if (matching[0]?.accountId && /^\d+$/.test(String(matching[0].accountId))) {
        accountId = String(matching[0].accountId);
      }
    } catch {
      /* fall through to clear error below */
    }
  }
  const [first0, ...rest] = actions;
  // XOXNO lends through a spoke where the asset isn't collateral: same
  // supply / withdraw calls, the caller picks that spoke + account.
  const first: LendingAction = {
    ...first0,
    action: first0.action === "lend" ? "supply" : first0.action === "unlend" ? "withdraw" : first0.action,
  };
  if (isContract(from) && !(signer && isAccount(signer))) throw new Error("signer (owner wallet) required for a smart account");
  const opts = xoxnoOpts(from, signer);
  const base = { hubId, asset: first.asset };
  let built: { xdr: string };
  if (first.action === "supply") {
    const spokeId = Number(x.spokeId);
    if (!Number.isInteger(spokeId) || spokeId <= 0) throw new Error("XOXNO spokeId required to supply");
    if (first.amount === "max") throw new Error(`"max" is only valid for withdraw/repay`);
    built = lend.buildStellarSupplyTx(opts as never, { ...base, amount: first.amount, accountNonce: accountId, spokeId });
  } else {
    if (accountId === "0") throw new Error("No XOXNO position yet: supply first");
    if (first.action === "borrow") {
      if (first.amount === "max") throw new Error(`"max" is only valid for withdraw/repay`);
      built = lend.buildStellarBorrowTx(opts as never, { ...base, amount: first.amount, accountNonce: accountId });
    } else if (first.action === "withdraw") {
      built = lend.buildStellarWithdrawTx(opts as never, {
        ...base,
        amount: first.amount === "max" ? "0" : first.amount,
        accountNonce: accountId,
      });
    } else {
      let amount = first.amount;
      if (amount === "max") {
        const key = sdk.xdr.ScVal.scvMap([
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("asset"), val: sdk.Address.fromString(first.asset).toScVal() }),
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("hub_id"), val: sdk.nativeToScVal(hubId, { type: "u32" }) }),
        ]);
        const debt = BigInt(
          String(
            await sorobanView(XOXNO_CONTROLLER, "get_borrow_amount", [
              sdk.nativeToScVal(BigInt(accountId), { type: "u64" }),
              key,
            ]),
          ),
        );
        if (debt <= BigInt(0)) throw new Error("No debt to repay on this market");
        amount = (debt + debt / BigInt(500) + BigInt(1)).toString();
      }
      built = lend.buildStellarRepayTx(opts as never, { ...base, amount, accountNonce: accountId });
    }
  }
  // Re-assemble from the SDK's op with a fresh sequence + simulation.
  const env = sdk.TransactionBuilder.fromXDR(built.xdr, networkPassphrase()) as InstanceType<typeof sdk.Transaction>;
  const opXdr = env.toEnvelope().v1().tx().operations()[0].toXDR("base64");
  const { xdr } = await invokeAs(from, signer, opXdr);
  const nextXoxno = accountId === "0" && first.action === "supply" ? { ...x, resolveLatestAccount: true } : { ...x, accountId };
  const next: LendingBuildBody | null =
    rest.length > 0 ? { protocol: "xoxno", from, signer, actions: rest, xoxno: nextXoxno } : null;
  return { ok: true, xdr, label: LABEL[first.action], next };
}

// ---------- entry ----------

export async function buildLending(body: LendingBuildBody | null): Promise<{ status: number; body: Built | Fail }> {
  try {
    const protocol = String(body?.protocol ?? "") as LendingProtocol;
    const from = String(body?.from ?? "");
    const actions = Array.isArray(body?.actions) ? body.actions : [];
    if (!["blend", "xoxno", "precept"].includes(protocol)) return fail("protocol must be blend | xoxno | precept");
    if ((protocol === "xoxno" || protocol === "precept") && isTestnet())
      return fail(`${protocol === "precept" ? "Precept" : "XOXNO"} is mainnet only — turn Testnet mode off to use it.`);
    if (!isAccount(from) && !isContract(from)) return fail("from must be a G... account or Seidar smart account");
    if (actions.length === 0 || actions.length > 6) return fail("1..6 actions required");
    for (const a of actions) {
      if (!KINDS.has(String(a?.action)) || !isContract(String(a?.asset)) || !validAmount(String(a?.amount)))
        return fail("each action needs action=supply|withdraw|borrow|repay|lend|unlend, token contract, base-unit amount or \"max\"");
    }
    const clean = actions.map((a) => ({ action: a.action, asset: a.asset, amount: String(a.amount) }));
    const signer = body?.signer ? String(body.signer) : undefined;
    const built =
      protocol === "blend" || protocol === "precept"
        ? await buildBlend(from, String(body?.pool ?? ""), clean, signer)
        : await buildXoxno(from, clean, body?.xoxno ?? {}, signer);
    return { status: 200, body: built };
  } catch (e) {
    return fail(friendly(String(body?.protocol ?? ""), errMsg(e)));
  }
}

/**
 * Blend -> XOXNO atomic migration (XOXNO controller migrate_from_blend):
 * collateral, plain supply and debt move in ONE transaction, no flash fee.
 * Only Blend pools approved by the controller qualify (is_blend_pool_approved).
 * Debt caps carry +0.2% headroom; Blend refunds the excess on-chain.
 */
export async function buildBlendToXoxno(body: {
  from?: string;
  signer?: string;
  blendPool?: string;
  collateral?: string[];
  supply?: string[];
  debt?: { token?: string; amount?: string }[];
  spokeId?: number;
  hubId?: number;
  accountId?: string;
} | null): Promise<{ status: number; body: Built | Fail }> {
  try {
    const sdk = await import("@stellar/stellar-sdk");
    const lend = await import("@xoxno/sdk-js/stellar-lending");
    const from = String(body?.from ?? "");
    const blendPool = String(body?.blendPool ?? "");
    const signer = body?.signer ? String(body.signer) : undefined;
    if (!(isAccount(from) || (isContract(from) && signer && isAccount(signer))) || !isContract(blendPool))
      return fail("from (wallet or smart account + signer) and blendPool (C...) required");
    const collateral = (body?.collateral ?? []).filter(isContract);
    const supply = (body?.supply ?? []).filter(isContract);
    const debt = (body?.debt ?? []).filter((d) => isContract(String(d?.token)) && /^\d+$/.test(String(d?.amount)));
    if (collateral.length + supply.length === 0) return fail("nothing to migrate");
    const spokeId = Number(body?.spokeId);
    const hubId = Number(body?.hubId);
    if (!(spokeId > 0) || !(hubId > 0)) return fail("destination spokeId and hubId required");
    const approved = await sorobanView(XOXNO_CONTROLLER, "is_blend_pool_approved", [
      sdk.Address.fromString(blendPool).toScVal(),
    ]).catch(() => false);
    if (approved !== true) return fail("XOXNO does not accept migrations from this Blend pool.");
    const built = lend.buildStellarMigrateFromBlendTx(
      xoxnoOpts(from, signer) as never,
      {
        accountId: body?.accountId && /^\d+$/.test(body.accountId) ? body.accountId : "0",
        spokeId,
        hubId,
        blendPool,
        collateralTokens: collateral,
        supplyTokens: supply,
        debtCaps: debt.map((d) => {
          const a = BigInt(String(d.amount));
          return { token: String(d.token), cap: (a + a / BigInt(500) + BigInt(1)).toString() };
        }),
      },
    );
    const env = sdk.TransactionBuilder.fromXDR(built.xdr, networkPassphrase()) as InstanceType<typeof sdk.Transaction>;
    const opXdr = env.toEnvelope().v1().tx().operations()[0].toXDR("base64");
    const { xdr } = await invokeAs(from, signer, opXdr);
    return { status: 200, body: { ok: true, xdr, label: "Move Blend position to XOXNO", next: null } };
  } catch (e) {
    return fail(errMsg(e));
  }
}

/** XOXNO lending accounts (id, spoke, positions, health) for a wallet. */
export async function xoxnoAccounts(owner: string) {
  if (!isAccount(owner) && !isContract(owner)) return { status: 400, body: { ok: false, error: "invalid owner" } };
  try {
    const { createStellarLendingReadClient } = await import("@xoxno/sdk-js/stellar-lending/read");
    const client = createStellarLendingReadClient({ baseUrl: "https://api.xoxno.com" });
    const accounts = await client.positions(owner);
    return { status: 200, body: { ok: true, accounts } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: errMsg(e) } };
  }
}

/**
 * XOXNO's account-wide rules read from the controller: while an account has debt, its collateral
 * must be worth at least `minBorrowCollateralUsd` (a WAD, governance-set; $5 on 2026-10-31).
 */
export async function xoxnoLimits() {
  try {
    const { withCache } = await import("@seidar/cache");
    const r = await withCache("xoxno:limits:minBorrowColl", 30 * 60_000, async () => {
      const v = await sorobanView(XOXNO_CONTROLLER, "get_min_borrow_collateral_usd");
      return Number(BigInt(String(v))) / 1e18;
    });
    const minBorrowCollateralUsd = r.value;
    return { status: 200, body: { ok: true, minBorrowCollateralUsd } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: errMsg(e) } };
  }
}

/** XOXNO markets with hub + per-spoke capability (canSupply/canBorrow...). Reads directly on-chain via Soroban RPC. */
export async function xoxnoMarkets() {
  try {
    const { getXoxnoOnChainMarkets } = await import("./xoxno-markets.js");
    const { assets } = await getXoxnoOnChainMarkets();
    return { status: 200, body: { ok: true, assets } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: errMsg(e) } };
  }
}

// ---------- XOXNO leverage (multiply) ----------

const XOXNO_SWAP_URL = "https://stellar-swap.xoxno.com";
/** Same floor as the leverage figures on the pools page (pools.ts): health = ltv x collateral / debt. */
export const LEVERAGE_MIN_HEALTH = 1.3;

/**
 * One-transaction leverage on XOXNO (controller `multiply`): flash-borrow `debtAmount` of the debt
 * asset, swap it into the collateral asset through XOXNO's aggregator route, and supply that plus
 * the wallet's own `deposit` as collateral, in a new account on `spokeId`. Nothing executes unless
 * every step succeeds; the route's minimum out (slippage) is enforced on-chain.
 *
 *   POST /lending/xoxno/multiply { from, signer?, spokeId, collateral, debt, deposit, debtAmount, slippageBps }
 */
export async function buildXoxnoMultiply(body: {
  from?: string;
  signer?: string;
  spokeId?: number;
  collateral?: string;
  debt?: string;
  deposit?: string;
  debtAmount?: string;
  slippageBps?: number;
  /** Which way the position faces: XOXNO records it as the account's position mode. */
  side?: "long" | "short";
} | null): Promise<{ status: number; body: (Built & { quote: { amountOut: string; amountOutMin: string; priceImpact: number | null }; health: number }) | Fail }> {
  try {
    const from = String(body?.from ?? "");
    const signer = body?.signer ? String(body.signer) : undefined;
    if (!(isAccount(from) || (isContract(from) && signer && isAccount(signer)))) return fail("from (wallet or smart account + signer) required");
    const collateral = String(body?.collateral ?? "");
    const debt = String(body?.debt ?? "");
    const deposit = String(body?.deposit ?? "");
    const debtAmount = String(body?.debtAmount ?? "");
    const spokeId = Number(body?.spokeId);
    const slippageBps = Number(body?.slippageBps ?? 50);
    // Controller PositionMode: 1 multiply, 2 long, 3 short.
    const mode = body?.side === "long" ? 2 : body?.side === "short" ? 3 : 1;
    if (!isContract(collateral) || !isContract(debt) || collateral === debt) return fail("collateral and debt must be two different token contracts");
    if (!validAmount(deposit) || deposit === "max" || !validAmount(debtAmount) || debtAmount === "max") return fail("deposit and debtAmount must be base-unit amounts");
    if (!(Number.isInteger(spokeId) && spokeId > 0)) return fail("spokeId required");
    if (!(slippageBps >= 1 && slippageBps <= 500)) return fail("slippage must be between 0.01% and 5%");

    // Check the pair against XOXNO's live on-chain market list: collateral on this spoke, debt borrowable on it.
    const { getXoxnoOnChainMarkets } = await import("./xoxno-markets.js");
    const { assets } = await getXoxnoOnChainMarkets();
    const c = assets.find((a) => a.sac === collateral && a.spokes.some((s) => s.spokeId === spokeId));
    const d = assets.find((a) => a.sac === debt && a.spokes.some((s) => s.spokeId === spokeId));
    const cs = c?.spokes.find((s) => s.spokeId === spokeId);
    const ds = d?.spokes.find((s) => s.spokeId === spokeId);
    if (!c || !cs || cs.canBeCollateral === false || !(cs.ltvBps > 0)) return fail("This asset can't be collateral on that XOXNO spoke.");
    if (!d || !ds?.canBorrow) return fail(`${d?.symbol ?? "That asset"} can't be borrowed on this XOXNO spoke.`);
    if (!(c.priceUsd! > 0) || !(d.priceUsd! > 0)) return fail("XOXNO has no price for one of these assets right now. Try again shortly.");

    const lend = await import("@xoxno/sdk-js/stellar-lending");
    const sdk = await import("@stellar/stellar-sdk");
    const units = (v: string, dec: number) => Number(v) / 10 ** dec;
    const debtUsd = units(debtAmount, d.decimals) * d.priceUsd!;
    type Q = { amountOut?: string; amountOutMin?: string; priceImpact?: number; routeXdr?: string };
    class Refused extends Error {}

    // Quote, check health and build (the build simulates). Falls back to `maxSplits: 1` if a multi-split
    // route ever fails simulation inside `execute_strategy`.
    const attempt = async (maxSplits?: number) => {
      const quote = await lend.getStellarAggregatorQuote(
        { from: debt, to: collateral, amountIn: debtAmount, slippage: slippageBps / 10_000, platform: "aggregator", ...(maxSplits ? { maxSplits } : {}) } as never,
        { baseUrl: XOXNO_SWAP_URL },
      );
      const q = quote as unknown as Q;
      if (!q.routeXdr || !q.amountOutMin) throw new Refused("No swap route between these assets right now. Try a smaller amount.");
      // Health right after opening, at the route's minimum output (the worst case the chain accepts).
      const collUsd = (units(deposit, c.decimals) + units(q.amountOutMin, c.decimals)) * c.priceUsd!;
      const health = ((cs.ltvBps / 10_000) * collUsd) / debtUsd;
      if (!(health >= LEVERAGE_MIN_HEALTH))
        throw new Refused(`That leverage would open at health ${health.toFixed(2)}; Seidar keeps leveraged positions at ${LEVERAGE_MIN_HEALTH} or above. Lower the leverage.`);
      const opts = xoxnoOpts(from, signer);
      const built = lend.buildStellarMultiplyTx(opts as never, {
        accountNonce: "0",
        spokeId,
        collateral: { hubId: c.hubId, asset: collateral },
        debtToFlashLoan: debtAmount,
        debt: { hubId: d.hubId, asset: debt },
        mode,
        steps: lend.mapQuoteResponseToStrategySwap(quote as never),
        initialPayment: { hubId: c.hubId, asset: collateral, amount: deposit },
      });
      const env = sdk.TransactionBuilder.fromXDR(built.xdr, networkPassphrase()) as InstanceType<typeof sdk.Transaction>;
      const opXdr = env.toEnvelope().v1().tx().operations()[0].toXDR("base64");
      const { xdr } = await invokeAs(from, signer, opXdr);
      const minOut: string = q.amountOutMin;
      return { q: { ...q, amountOut: q.amountOut ?? minOut, amountOutMin: minOut }, health, xdr };
    };
    let res: Awaited<ReturnType<typeof attempt>>;
    try {
      try {
        res = await attempt();
      } catch (e) {
        if (e instanceof Refused || !/execute_strategy|swap step failed/i.test(errMsg(e))) throw e;
        res = await attempt(1);
      }
    } catch (e) {
      if (e instanceof Refused) return fail(e.message);
      throw e;
    }
    const { q, health, xdr } = res;
    return {
      status: 200,
      body: {
        ok: true,
        xdr,
        label: body?.side === "short" ? `Short ${d.symbol} with ${c.symbol}` : body?.side === "long" ? `Long ${c.symbol} with ${d.symbol}` : `Leverage ${c.symbol} with ${d.symbol}`,
        next: null,
        quote: { amountOut: q.amountOut, amountOutMin: q.amountOutMin, priceImpact: q.priceImpact ?? null },
        health,
      },
    };
  } catch (e) {
    return fail(friendly("xoxno", errMsg(e)));
  }
}

/**
 * One-transaction close / deleverage on XOXNO (`repay_debt_with_collateral`):
 * withdraws `collateralAmount`, swaps into the debt asset through XOXNO's aggregator,
 * repays debt, and when `fraction >= 0.9999` closes the whole position (`closePosition: true`).
 *
 *   POST /lending/xoxno/multiply/close { from, signer?, accountId, collateral, debt, fraction, slippageBps }
 */
export async function buildXoxnoMultiplyClose(body: {
  from?: string;
  signer?: string;
  accountId?: string | number;
  collateral?: string;
  debt?: string;
  fraction?: number;
  slippageBps?: number;
} | null): Promise<{ status: number; body: Built | Fail }> {
  try {
    if (isTestnet()) return fail("XOXNO is mainnet only — turn Testnet mode off to use it.");
    const from = String(body?.from ?? "");
    const signer = body?.signer ? String(body.signer) : undefined;
    const accountIdStr = String(body?.accountId ?? "").trim();
    const collateral = String(body?.collateral ?? "");
    const debt = String(body?.debt ?? "");
    const fraction = Number(body?.fraction ?? 1);
    const slippageBps = Number(body?.slippageBps ?? 50);

    if (!(isAccount(from) || (isContract(from) && signer && isAccount(signer))))
      return fail("from (wallet or smart account + signer) required");
    if (!/^\d+$/.test(accountIdStr) || Number(accountIdStr) <= 0) return fail("valid XOXNO accountId required");
    if (!isContract(collateral) || !isContract(debt) || collateral === debt)
      return fail("collateral and debt must be two different token contracts");
    if (!(fraction > 0 && fraction <= 1)) return fail("fraction must be between 0 and 1");
    if (!(slippageBps >= 1 && slippageBps <= 500)) return fail("slippage must be between 0.01% and 5%");

    const [{ xoxnoPosition }, { getXoxnoOnChainMarkets }, lend, sdk] = await Promise.all([
      import("./xoxno-position.js"),
      import("./xoxno-markets.js"),
      import("@xoxno/sdk-js/stellar-lending"),
      import("@stellar/stellar-sdk"),
    ]);

    const [pos, { assets }] = await Promise.all([xoxnoPosition(Number(accountIdStr), from), getXoxnoOnChainMarkets()]);
    const cLeg = pos.legs.find((l) => l.asset === collateral);
    const dLeg = pos.legs.find((l) => l.asset === debt);
    if (!cLeg || cLeg.collateral <= 0n) return fail("No collateral of this asset in that XOXNO position.");
    if (!dLeg || dLeg.debt <= 0n) return fail("No debt of this asset in that XOXNO position.");

    const full = fraction >= 0.9999;
    const part = (v: bigint) => (v * BigInt(Math.round(fraction * 1_000_000))) / 1_000_000n;
    const targetDebt = full ? dLeg.debt + dLeg.debt / 500n + 1n : part(dLeg.debt);
    if (targetDebt <= 0n) return fail("Amount too small to close.");

    // Size collateral to sell so swap output covers targetDebt (with slippage + 0.5% margin).
    const sizeColl = (debtOut: bigint) =>
      cLeg.price > 0n && dLeg.price > 0n
        ? (debtOut * dLeg.price * cLeg.scalar * BigInt(10_000 + slippageBps + 50)) /
          (cLeg.price * dLeg.scalar * 10_000n)
        : 0n;
    let sellColl = sizeColl(targetDebt);
    if (sellColl <= 0n) return fail("Unable to price collateral for close right now.");
    if (sellColl > cLeg.collateral) sellColl = cLeg.collateral;

    type Q = { amountOutMin?: string; routeXdr?: string };
    let quote: unknown = null;
    for (let i = 0; i < 2; i++) {
      const q = (await lend.getStellarAggregatorQuote(
        { from: collateral, to: debt, amountIn: sellColl.toString(), slippage: slippageBps / 10_000, platform: "aggregator" } as never,
        { baseUrl: XOXNO_SWAP_URL },
      )) as unknown as Q;
      const minOut = baseUnits(q?.amountOutMin);
      if (q?.routeXdr && minOut > 0n && (!full || minOut >= targetDebt || sellColl === cLeg.collateral)) {
        quote = q;
        break;
      }
      if (minOut > 0n && minOut < targetDebt && sellColl < cLeg.collateral) {
        const grown = (sellColl * targetDebt * 1005n) / (minOut * 1000n);
        sellColl = grown > cLeg.collateral ? cLeg.collateral : grown;
      } else {
        break;
      }
    }
    if (!quote) return fail("No swap route deep enough to close this XOXNO position right now. Try repaying manually.");

    const opts = xoxnoOpts(from, signer);
    const built = lend.buildStellarRepayDebtWithCollateralTx(opts as never, {
      accountNonce: accountIdStr,
      collateral: { hubId: cLeg.hubId, asset: collateral },
      collateralAmount: sellColl.toString(),
      debt: { hubId: dLeg.hubId, asset: debt },
      steps: lend.mapQuoteResponseToStrategySwap(quote as never),
      closePosition: full,
    });
    const env = sdk.TransactionBuilder.fromXDR(built.xdr, networkPassphrase()) as InstanceType<typeof sdk.Transaction>;
    const opXdr = env.toEnvelope().v1().tx().operations()[0].toXDR("base64");
    const { xdr } = await invokeAs(from, signer, opXdr);

    const cSym = assets.find((a) => a.sac === collateral)?.symbol ?? collateral.slice(0, 6);
    const dSym = assets.find((a) => a.sac === debt)?.symbol ?? debt.slice(0, 6);
    return {
      status: 200,
      body: {
        ok: true,
        xdr,
        label: full
          ? `Close XOXNO ${cSym} / ${dSym} position (one transaction)`
          : `Close ${Math.round(fraction * 100)}% of XOXNO ${cSym} / ${dSym} (one transaction)`,
        next: null,
      },
    };
  } catch (e) {
    return fail(friendly("xoxno", errMsg(e)));
  }
}

// ---------- Blend leverage ----------

/**
 * Seidar's leverage contract (contracts/leverage): opens the whole position in ONE transaction
 * through a Blend flash loan. Set BLEND_LEVERAGE_CONTRACT once it is deployed; until then
 * buildBlendLeverage falls back to the multi-transaction loop below.
 */
export function blendLeverageContract(): string | null {
  const c = process.env.BLEND_LEVERAGE_CONTRACT ?? "";
  return isContract(c) && !isTestnet() ? c : null;
}

/** The leverage contract's receiver (deployed by its constructor; never changes). */
const receivers = new Map<string, string>();
async function leverageReceiver(contract: string): Promise<string> {
  const hit = receivers.get(contract);
  if (hit) return hit;
  const { sorobanView } = await import("./rpc.js");
  const r = String(await sorobanView(contract, "receiver", []));
  if (!isContract(r)) throw new Error("Leverage contract has no receiver");
  receivers.set(contract, r);
  return r;
}

/** The contract's own floor (7 decimals) sits a hair under the API's so oracle rounding can't flip a sized trade. */
const ONE_STEP_MIN_HF = 12_900_000n;

/** What seidar-leverage `close` repays on a flash loan of `flash` (contracts/leverage: flash + 0.01% + 2). */
const flashRepayOf = (flash: bigint) => flash + flash / 10_000n + 2n;

/** A quote's base-unit integer ("123"), or 0 when it isn't one (never guess at "1.5" or "-5"). */
const baseUnits = (v: unknown) => (/^\d+$/.test(String(v ?? "")) ? BigInt(String(v)) : 0n);

async function buildOneStep(
  contract: string,
  o: {
    from: string;
    pool: string;
    coll: string;
    debt: string;
    deposit: bigint;
    target: bigint;
    slippageBps: number;
    cCode: string;
    dCode: string;
    rc: { decimals: number };
    rd: { decimals: number };
    fmt: (v: bigint, dec: number) => string;
  },
): Promise<Built> {
  const sdk = await import("@stellar/stellar-sdk");
  const { quoteSwap } = await import("./swap.js");
  const { encodeAggregatorSwapCall } = await import("./swap-route.js");
  const { borrowCapacity } = await import("./blend-position.js");
  const { withRpc } = await import("./rpc.js");
  // A route the contract can execute itself (Soroswap / Aqua legs on the aggregator).
  const q = await quoteSwap({ assetIn: o.debt, assetOut: o.coll, amount: o.target.toString(), tradeType: "EXACT_IN", slippageBps: String(o.slippageBps), smart: true });
  const quote = (q.body as { ok?: boolean; quote?: { amountIn?: string; rawTrade?: { amountOutMin?: string; distribution?: unknown[] } } }).quote;
  const minOut = baseUnits(quote?.rawTrade?.amountOutMin);
  if (!quote?.rawTrade?.distribution?.length || minOut <= 0n) throw new Error(`No swap route from ${o.dCode} to ${o.cCode} right now. Try a smaller amount.`);
  const supply = o.deposit + minOut;
  // Sized on-chain like Blend checks it, existing position included: the target must fit at the floor.
  const cap = await borrowCapacity(o.pool, o.from, o.debt, LEVERAGE_MIN_HEALTH, { asset: o.coll, amount: supply });
  if (o.target > cap)
    throw new Error(`At this swap price the position would open below health ${LEVERAGE_MIN_HEALTH}. Lower the leverage or the amount.`);
  // The receiver makes the swap; the contract takes it as a generic call (no DEX baked in).
  const swap = await encodeAggregatorSwapCall({
    receiver: await leverageReceiver(contract),
    tokenIn: o.debt,
    amount: o.target,
    tokenOut: o.coll,
    minOut,
    raw: quote.rawTrade as never,
  });
  const latest = await withRpc((s) => s.getLatestLedger());
  const a = (x: string) => sdk.Address.fromString(x).toScVal();
  const i128 = (v: bigint) => sdk.nativeToScVal(v, { type: "i128" });
  const op = new sdk.Contract(contract).call(
    "open",
    a(o.from),
    a(o.pool),
    a(o.coll),
    i128(o.deposit),
    a(o.debt),
    i128(o.target),
    swap,
    i128(minOut),
    i128(ONE_STEP_MIN_HF),
    sdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 300), { type: "u64" }),
    sdk.nativeToScVal(latest.sequence + 120, { type: "u32" }),
  );
  const { xdr } = await invokeAs(o.from, undefined, op);
  return {
    ok: true,
    xdr,
    label: `Supply ${o.fmt(supply, o.rc.decimals)} ${o.cCode}, borrow ${o.fmt(o.target, o.rd.decimals)} ${o.dCode} (one transaction)`,
    next: null,
  };
}

export interface BlendCloseBody {
  from?: string;
  pool?: string;
  collateral?: string;
  debt?: string;
  /** Share of the position to close: 1 = everything (all debt repaid, all collateral back). */
  fraction?: number;
  slippageBps?: number;
}

/**
 * One-step close (seidar-leverage `close`): flash-borrow collateral, swap it into the debt asset,
 * repay, withdraw and repay the flash loan, all in one transaction. Partial closes repay and
 * withdraw the same share of the position, so its health stays where it was. Only for pools that
 * allow borrowing (the flash loan is a borrow); on-ice or frozen pools close manually.
 *
 *   POST /lending/blend/leverage/close { from, pool, collateral, debt, fraction, slippageBps }
 */
export async function buildBlendLeverageClose(body: BlendCloseBody | null): Promise<{ status: number; body: Built | Fail }> {
  try {
    const from = String(body?.from ?? "");
    const pool = String(body?.pool ?? "");
    const coll = String(body?.collateral ?? "");
    const debt = String(body?.debt ?? "");
    const fraction = Number(body?.fraction ?? 1);
    const slippageBps = Number(body?.slippageBps ?? 50);
    if (!isAccount(from)) return fail("from must be a G... wallet");
    if (!isContract(pool) || !isContract(coll) || !isContract(debt) || coll === debt) return fail("pool, collateral and debt (two different tokens) required");
    if (!(fraction > 0 && fraction <= 1)) return fail("fraction must be between 0 and 1");
    if (!(slippageBps >= 1 && slippageBps <= 500)) return fail("slippage must be between 0.01% and 5%");
    const contract = blendLeverageContract();
    if (!contract) return fail("One-step close isn't available yet. Repay and withdraw step by step below.");
    const status = Number(((await sorobanView(pool, "get_config")) as { status?: unknown })?.status ?? 0);
    if (status > 1) return fail("This pool is on ice or frozen, so it can't lend the flash loan a one-step close needs. Repay and withdraw step by step below.");

    const sdk = await import("@stellar/stellar-sdk");
    const { blendPosition } = await import("./blend-position.js");
    const { quoteSwap } = await import("./swap.js");
    const { encodeAggregatorSwapCall } = await import("./swap-route.js");
    const { withRpc } = await import("./rpc.js");
    const pos = await blendPosition(pool, from);
    const cLeg = pos.legs.find((l) => l.asset === coll);
    const dLeg = pos.legs.find((l) => l.asset === debt);
    if (!cLeg || cLeg.collateral <= 0n) return fail("No collateral of this asset in this pool to close.");
    if (!dLeg || dLeg.debt <= 0n) return fail("No debt of this asset in this pool to repay.");
    const full = fraction >= 0.9999;
    const part = (v: bigint) => (v * BigInt(Math.round(fraction * 1_000_000))) / 1_000_000n;
    // Full: the debt plus a 0.2% buffer for interest accrued until the transaction lands (Blend
    // refunds the excess). Partial: that share of the debt.
    const repay = full ? dLeg.debt + dLeg.debt / 500n + 1n : part(dLeg.debt);
    if (repay <= 0n) return fail("Amount too small to close.");

    // Flash enough collateral that the swap covers the repayment: start from the oracle value plus
    // the slippage and a 0.5% margin, then check the quote and grow once if it falls short.
    const sizeFlash = (out: bigint) => (out * dLeg.price * cLeg.scalar * BigInt(10_000 + slippageBps + 50)) / (cLeg.price * dLeg.scalar * 10_000n);
    let flash = sizeFlash(repay);
    type Q = { amountOutMin?: string; distribution?: unknown[] };
    let raw: Q | null = null;
    let minOut = 0n;
    for (let i = 0; i < 2; i++) {
      if (flash <= 0n || flash > cLeg.collateral) break;
      const q = await quoteSwap({ assetIn: coll, assetOut: debt, amount: flash.toString(), tradeType: "EXACT_IN", slippageBps: String(slippageBps), smart: true });
      raw = ((q.body as { quote?: { rawTrade?: Q } }).quote?.rawTrade ?? null) as Q | null;
      minOut = baseUnits(raw?.amountOutMin);
      if (raw?.distribution?.length && minOut >= repay) break;
      flash = minOut > 0n ? (flash * repay * 1005n) / (minOut * 1000n) : 0n;
      raw = null;
    }
    if (!raw || minOut < repay) return fail("No swap route deep enough to repay this debt from the collateral right now. Try a smaller part, or repay step by step below.");
    // The flash loan is repaid from the collateral released, so that must cover it (with the contract's buffer).
    if (flashRepayOf(flash) > cLeg.collateral) return fail("The collateral isn't enough to cover the debt at this price. Repay part of it from your wallet below first.");

    const swap = await encodeAggregatorSwapCall({ receiver: await leverageReceiver(contract), tokenIn: coll, amount: flash, tokenOut: debt, minOut, raw: raw as never });
    // Partial: withdraw the same share of the collateral, a hair less so health can only improve.
    const withdraw = full ? null : (part(cLeg.collateral) * 998n) / 1000n;
    // ...and a partial close must release at least what repays the flash loan, or the wallet would top it up.
    if (withdraw != null && withdraw < flashRepayOf(flash)) return fail("That share is too small to close in one step. Choose a larger part.");
    const latest = await withRpc((s) => s.getLatestLedger());
    const a = (x: string) => sdk.Address.fromString(x).toScVal();
    const i128 = (v: bigint) => sdk.nativeToScVal(v, { type: "i128" });
    const op = new sdk.Contract(contract).call(
      "close",
      a(from),
      a(pool),
      a(coll),
      a(debt),
      i128(flash),
      swap,
      i128(minOut),
      i128(repay),
      withdraw == null ? sdk.xdr.ScVal.scvVoid() : i128(withdraw),
      i128(10_000_001n),
      sdk.nativeToScVal(BigInt(Math.floor(Date.now() / 1000) + 300), { type: "u64" }),
      sdk.nativeToScVal(latest.sequence + 120, { type: "u32" }),
    );
    const { xdr } = await invokeAs(from, undefined, op);
    const sym = async (t: string) => {
      const v = String((await sorobanView(t, "symbol").catch(() => "")) || "token");
      return v === "native" ? "XLM" : v.split(":")[0];
    };
    const [cCode, dCode] = await Promise.all([sym(coll), sym(debt)]);
    const fmt = (v: bigint, dec: number) => {
      const n = Number(v) / 10 ** dec;
      return n >= 1000 ? n.toFixed(2) : n >= 1 ? String(Number(n.toFixed(4))) : n.toPrecision(4);
    };
    return {
      status: 200,
      body: {
        ok: true,
        xdr,
        label: full
          ? `Close: repay ${fmt(dLeg.debt, dLeg.decimals)} ${dCode}, withdraw all ${cCode} (one transaction)`
          : `Close ${Math.round(fraction * 100)}%: repay ${fmt(repay, dLeg.decimals)} ${dCode}, withdraw ${fmt(withdraw!, cLeg.decimals)} ${cCode} (one transaction)`,
        next: null,
      },
    };
  } catch (e) {
    return fail(friendly("blend", errMsg(e)));
  }
}

/** Intermediate rounds may dip to this health; the chosen leverage is capped so the finished position sits at LEVERAGE_MIN_HEALTH. */
const LOOP_MIN_HEALTH = 1.1;
const LOOP_MAX_ROUNDS = 8;

export interface BlendLeverageBody {
  protocol?: "blend";
  from?: string;
  pool?: string;
  collateral?: string;
  debt?: string;
  slippageBps?: number;
  /** open: the wallet's deposit (base units) and the chosen leverage. */
  deposit?: string;
  leverage?: number;
  /** Carried between steps (set by the server in `next`). */
  phase?: "open" | "swap" | "supply";
  target?: string;
  borrowed?: string;
  amount?: string;
  collBefore?: string;
  round?: number;
}

/**
 * Leverage on Blend, as a loop of transactions (Blend has no flash-loan multiply): the first submit
 * supplies the deposit and borrows what keeps health >= LOOP_MIN_HEALTH; the borrowed asset is
 * swapped back into the collateral; the next submit supplies that output and borrows again, until
 * the target debt (deposit value x (leverage - 1)) is reached. Each step comes back with `next`,
 * built after the previous one confirms, so chain state is always read fresh.
 *
 *   POST /lending/blend/leverage { from, pool, collateral, debt, deposit, leverage, slippageBps }
 */
export async function buildBlendLeverage(body: BlendLeverageBody | null): Promise<{ status: number; body: Built | Fail }> {
  try {
    const from = String(body?.from ?? "");
    const pool = String(body?.pool ?? "");
    const coll = String(body?.collateral ?? "");
    const debt = String(body?.debt ?? "");
    const slippageBps = Number(body?.slippageBps ?? 50);
    const phase = body?.phase ?? "open";
    const round = Number(body?.round ?? 0);
    if (!isAccount(from)) return fail("from must be a G... wallet");
    if (!isContract(pool) || !isContract(coll) || !isContract(debt) || coll === debt) return fail("pool, collateral and debt (two different tokens) required");
    if (!(slippageBps >= 1 && slippageBps <= 500)) return fail("slippage must be between 0.01% and 5%");
    if (!["open", "swap", "supply"].includes(phase) || !(Number.isInteger(round) && round >= 0 && round <= LOOP_MAX_ROUNDS)) return fail("bad leverage step");

    const sdk = await import("@stellar/stellar-sdk");
    const { borrowCapacity, oraclePrice, poolOracle, reserveFactors } = await import("./blend-position.js");
    const balance = async (token: string) => BigInt(String(await sorobanView(token, "balance", [sdk.Address.fromString(from).toScVal()])));
    const symbol = async (t: string) => {
      const s = String((await sorobanView(t, "symbol").catch(() => "")) || "token");
      return s === "native" ? "XLM" : s.split(":")[0];
    };
    const [rc, rd, cCode, dCode] = await Promise.all([reserveFactors(pool, coll), reserveFactors(pool, debt), symbol(coll), symbol(debt)]);
    const fmt = (v: bigint, dec: number) => {
      const n = Number(v) / 10 ** dec;
      return n >= 1000 ? n.toFixed(2) : n >= 1 ? String(Number(n.toFixed(4))) : n.toPrecision(4);
    };
    const big = (v: unknown) => (/^\d+$/.test(String(v ?? "")) ? BigInt(String(v)) : -1n);
    const base = { protocol: "blend" as const, from, pool, collateral: coll, debt, slippageBps };

    // One Blend submit: supply `toSupply`, plus the next borrow while the target isn't reached.
    const submitRound = async (toSupply: bigint, target: bigint, borrowed: bigint, r: number): Promise<Built> => {
      const remaining = target - borrowed;
      let b = 0n;
      if (remaining > 0n && r < LOOP_MAX_ROUNDS) {
        const cap = await borrowCapacity(pool, from, debt, LOOP_MIN_HEALTH, { asset: coll, amount: toSupply });
        b = remaining < cap ? remaining : cap;
        // A dust top-up isn't worth another round of signatures.
        if (borrowed > 0n && b < remaining / 50n) b = 0n;
      }
      const actions: LendingAction[] = [{ action: "supply", asset: coll, amount: toSupply.toString() }];
      if (b > 0n) actions.push({ action: "borrow", asset: debt, amount: b.toString() });
      const built = await buildBlend(from, pool, actions, undefined);
      return {
        ok: true,
        xdr: built.xdr,
        label:
          b > 0n
            ? `Supply ${fmt(toSupply, rc.decimals)} ${cCode} + borrow ${fmt(b, rd.decimals)} ${dCode}`
            : `Supply ${fmt(toSupply, rc.decimals)} ${cCode} (last step)`,
        next:
          b > 0n
            ? ({ ...base, phase: "swap", target: target.toString(), borrowed: (borrowed + b).toString(), amount: b.toString(), round: r + 1 } as never)
            : null,
      };
    };

    if (phase === "open") {
      const deposit = big(body?.deposit);
      const L = Number(body?.leverage);
      if (deposit <= 0n) return fail("deposit must be a base-unit amount");
      if (!(L >= 1.1 && L <= 10)) return fail("leverage must be between 1.1x and 10x");
      if (!(rc.cf > 0)) return fail(`${cCode} can't be collateral in this pool.`);
      if (!(rd.lf > 0)) return fail(`${dCode} can't be borrowed in this pool.`);
      const status = Number(((await sorobanView(pool, "get_config")) as { status?: unknown })?.status ?? 0);
      if (status > 1) return fail("This Blend pool isn't allowing new borrowing right now.");
      // Finished-position health: (cf x lf) x L / (L - 1).
      const health = (rc.cf * rd.lf * L) / (L - 1);
      if (!(health >= LEVERAGE_MIN_HEALTH - 1e-9))
        return fail(`That leverage would leave health at ${health.toFixed(2)}; Seidar keeps leveraged positions at ${LEVERAGE_MIN_HEALTH} or above. Lower the leverage.`);
      if ((await balance(coll)) < deposit) return fail(`Not enough ${cCode} in your wallet.`);
      const oracle = await poolOracle(pool);
      const [pc, pd] = await Promise.all([oraclePrice(oracle, coll), oraclePrice(oracle, debt)]);
      if (pc <= 0n || pd <= 0n) return fail("The pool's oracle has no price for one of these assets right now.");
      const lev = BigInt(Math.round((L - 1) * 10_000));
      const target = (deposit * pc * lev * 10n ** BigInt(rd.decimals)) / (pd * 10_000n * 10n ** BigInt(rc.decimals));
      if (target <= 0n) return fail("Amount too small to leverage.");
      const oneStep = blendLeverageContract();
      if (oneStep) return { status: 200, body: await buildOneStep(oneStep, { from, pool, coll, debt, deposit, target, slippageBps, cCode, dCode, rc, rd, fmt }) };
      // The loop's first borrow: with no room (an existing position already near the limit) it would only supply.
      const room = await borrowCapacity(pool, from, debt, LOOP_MIN_HEALTH, { asset: coll, amount: deposit });
      if (room <= 0n) return fail(`Your position in this pool has no room to borrow ${dCode} right now. Repay some debt or add collateral first.`);
      return { status: 200, body: await submitRound(deposit, target, 0n, 0) };
    }

    const target = big(body?.target);
    const borrowed = big(body?.borrowed);
    if (target <= 0n || borrowed < 0n) return fail("bad leverage step");

    if (phase === "swap") {
      const amount = big(body?.amount);
      if (amount <= 0n) return fail("bad leverage step");
      const { quoteSwap, buildSwap } = await import("./swap.js");
      const q = await quoteSwap({ assetIn: debt, assetOut: coll, amount: amount.toString(), tradeType: "EXACT_IN", slippageBps: String(slippageBps) });
      const qb = q.body as { ok?: boolean; quote?: unknown; error?: string };
      // A timeout, rate limit or busy swap service isn't "no route": say which, so retrying makes sense.
      const busy = (err: unknown) => /busy|abort|timeout|timed out|rate limit|429|5\d\d/i.test(String(err ?? ""));
      const busyMsg = `The swap service is busy right now. Your Blend position is open with the ${dCode} borrowed; retry in a moment to continue.`;
      if (!qb.ok || !qb.quote)
        return fail(busy(qb.error) ? busyMsg : `No swap route from ${dCode} to ${cCode} right now. Your Blend position is open with the ${dCode} borrowed; retry to continue.`);
      const sb = (await buildSwap({ quote: qb.quote, from })).body as { ok?: boolean; xdr?: string; error?: string };
      if (!sb.ok || !sb.xdr) return fail(busy(sb.error) ? busyMsg : (sb.error ?? "Couldn't build the swap."));
      // Read before the swap lands; the next step supplies exactly what it returned.
      const collBefore = await balance(coll);
      return {
        status: 200,
        body: {
          ok: true,
          xdr: sb.xdr,
          label: `Swap ${fmt(amount, rd.decimals)} ${dCode} → ${cCode}`,
          next: { ...base, phase: "supply", target: target.toString(), borrowed: borrowed.toString(), collBefore: collBefore.toString(), round } as never,
        },
      };
    }

    // phase === "supply": what the swap returned (less its network fee when the collateral is XLM).
    const before = big(body?.collBefore);
    if (before < 0n) return fail("bad leverage step");
    const got = (await balance(coll)) - before;
    if (got <= 0n) return fail("The swap output hasn't reached your wallet yet. Try again in a moment.");
    return { status: 200, body: await submitRound(got, target, borrowed, round) };
  } catch (e) {
    return fail(friendly("blend", errMsg(e)));
  }
}
