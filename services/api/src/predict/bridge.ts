/**
 * Orchestrates 1-step Stellar <-> Polygon Safe Predict execution:
 * - Account provisioning & activation (Privy EOA + Polygon Gnosis Safe + L2 CLOB keys)
 * - Instant Predict Credit execution vs Stellar -> Polygon CCTP V2 Buy Intents
 * - Early CLOB Sell, gasless CTF/NegRisk Claim, and Polygon -> Stellar CCTP V2 Fast Transfers
 * - Stellar Soroban CctpForwarder.mint_and_forward unsigned XDR builder
 */

import { randomUUID } from "node:crypto";
import type { Address, Hex } from "viem";
import { checkSession } from "../auth.js";
import { cctpBuild, cctpStatus } from "../cctp.js";
import { dbError, ensureSchema, getPool, isDbMissing, type DbPredictAccount, type DbPredictIntent } from "../db.js";
import { buildInvoke } from "../rpc.js";
import {
  IRIS_API,
  NATIVE_USDC,
  POLYGON_CCTP_DOMAIN,
  STELLAR_CCTP_FORWARDER,
  USDC_E,
  predictFeeBps,
} from "./constants.js";
import { ensureClobCredentials, getPredictBook, signV2ClobOrder, submitClobOrder } from "./polymarket.js";
import { createPredictPolicy, createPrivyWallet } from "./privy.js";
import {
  approveAllPolymarketContracts,
  computeSafeAddress,
  deploySafeViaRelayer,
  executePolygonCctpBurn,
  isSafeDeployed,
  readSafeBalances,
  redeemWinningPositions,
  unwrapPusdToUsdc,
  wrapUsdcToPusd,
} from "./relayer.js";

const isStellarWallet = (v: string) => /^G[A-Z2-7]{55}$/.test(v);

export function extractBearer(authHeader: string | undefined | null): string | null {
  if (!authHeader) return null;
  const m = /^Bearer\s+(.+)$/i.exec(authHeader);
  return m?.[1]?.trim() || null;
}

export async function requirePredictSession(stellarAddress: string, authHeader: string | undefined | null) {
  if (!isStellarWallet(stellarAddress)) {
    return { ok: false as const, status: 400, error: "Valid Stellar G... address is required." };
  }
  const token = extractBearer(authHeader);
  const valid = await checkSession(stellarAddress, token);
  if (!valid) {
    return {
      ok: false as const,
      status: 401,
      error: "Sign the Seidar wallet session prompt to authorize Predict trading.",
    };
  }
  return { ok: true as const };
}

export async function getPredictAccount(stellarAddress: string): Promise<DbPredictAccount | null> {
  if (!isStellarWallet(stellarAddress)) return null;
  await ensureSchema();
  const r = await getPool().query<DbPredictAccount>(
    "SELECT * FROM predict_accounts WHERE stellar_address = $1 LIMIT 1",
    [stellarAddress],
  );
  return r.rows[0] ?? null;
}

export async function getOrCreatePredictAccount(stellarAddress: string): Promise<DbPredictAccount> {
  const existing = await getPredictAccount(stellarAddress);
  if (existing) return existing;

  const policyId = (await createPredictPolicy(stellarAddress)) ?? "";
  const wallet = await createPrivyWallet(stellarAddress, policyId || null);
  const eoaAddress = wallet.address as Address;
  const safeAddress = await computeSafeAddress(eoaAddress);
  const deployed = await isSafeDeployed(safeAddress);
  const now = new Date().toISOString();

  await ensureSchema();
  await getPool().query(
    `INSERT INTO predict_accounts (
      stellar_address, privy_wallet_id, privy_policy_id, eoa_address, safe_address,
      safe_deployed, approved, clob_api_key, clob_secret, clob_passphrase, keep_credit, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (stellar_address) DO NOTHING`,
    [
      stellarAddress,
      wallet.id,
      policyId,
      eoaAddress,
      safeAddress,
      deployed ? 1 : 0,
      0,
      "",
      "",
      "",
      0,
      now,
      now,
    ],
  );
  return (await getPredictAccount(stellarAddress)) as DbPredictAccount;
}

/** Ensures Safe is deployed, all Polymarket V2/V1 allowances are active, and L2 CLOB credentials exist. */
export async function activatePredictAccount(stellarAddress: string, authHeader?: string | null) {
  const auth = await requirePredictSession(stellarAddress, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };

  try {
    let acct = await getOrCreatePredictAccount(stellarAddress);
    const eoa = acct.eoa_address as Address;
    const safe = acct.safe_address as Address;

    if (!acct.safe_deployed || !(await isSafeDeployed(safe))) {
      await deploySafeViaRelayer(acct.privy_wallet_id, eoa, safe);
    }
    if (!acct.approved) {
      await approveAllPolymarketContracts(acct.privy_wallet_id, eoa, safe);
    }
    const creds = await ensureClobCredentials(acct.privy_wallet_id, eoa, {
      apiKey: acct.clob_api_key,
      secret: acct.clob_secret,
      passphrase: acct.clob_passphrase,
    });
    const now = new Date().toISOString();
    await getPool().query(
      `UPDATE predict_accounts
       SET safe_deployed = $1, approved = $2, clob_api_key = $3, clob_secret = $4, clob_passphrase = $5, updated_at = $6
       WHERE stellar_address = $7`,
      [1, 1, creds.apiKey, creds.secret, creds.passphrase, now, stellarAddress],
    );
    acct = (await getPredictAccount(stellarAddress)) as DbPredictAccount;
    return {
      status: 200,
      body: {
        ok: true,
        account: {
          stellarAddress: acct.stellar_address,
          eoaAddress: acct.eoa_address,
          safeAddress: acct.safe_address,
          safeDeployed: true,
          approved: true,
          keepCredit: Boolean(acct.keep_credit),
        },
      },
    };
  } catch (e) {
    if (isDbMissing(e)) return dbError();
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) },
    };
  }
}

export async function updatePredictSettings(
  body: { address?: string; keepCredit?: boolean } | null,
  authHeader?: string | null,
) {
  const addr = body?.address?.trim() ?? "";
  const auth = await requirePredictSession(addr, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };
  try {
    await ensureSchema();
    const acct = await getOrCreatePredictAccount(addr);
    const keepCredit = body?.keepCredit ? 1 : 0;
    await getPool().query(
      "UPDATE predict_accounts SET keep_credit = $1, updated_at = $2 WHERE stellar_address = $3",
      [keepCredit, new Date().toISOString(), acct.stellar_address],
    );
    return { status: 200, body: { ok: true, keepCredit: Boolean(keepCredit) } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message : String(e) } };
  }
}

async function ensureReadyAccount(stellarAddress: string): Promise<DbPredictAccount> {
  const acct = await getOrCreatePredictAccount(stellarAddress);
  const eoa = acct.eoa_address as Address;
  const safe = acct.safe_address as Address;
  let dirty = false;
  let safeDeployed = Boolean(acct.safe_deployed);
  let approved = Boolean(acct.approved);
  let creds = {
    apiKey: acct.clob_api_key,
    secret: acct.clob_secret,
    passphrase: acct.clob_passphrase,
  };

  if (!safeDeployed && !(await isSafeDeployed(safe))) {
    await deploySafeViaRelayer(acct.privy_wallet_id, eoa, safe);
    safeDeployed = true;
    dirty = true;
  } else if (!safeDeployed) {
    safeDeployed = true;
    dirty = true;
  }

  if (!approved) {
    await approveAllPolymarketContracts(acct.privy_wallet_id, eoa, safe);
    approved = true;
    dirty = true;
  }

  if (!creds.apiKey || !creds.secret || !creds.passphrase) {
    creds = await ensureClobCredentials(acct.privy_wallet_id, eoa);
    dirty = true;
  }

  if (dirty) {
    await getPool().query(
      `UPDATE predict_accounts
       SET safe_deployed = $1, approved = $2, clob_api_key = $3, clob_secret = $4, clob_passphrase = $5, updated_at = $6
       WHERE stellar_address = $7`,
      [safeDeployed ? 1 : 0, approved ? 1 : 0, creds.apiKey, creds.secret, creds.passphrase, new Date().toISOString(), stellarAddress],
    );
    return (await getPredictAccount(stellarAddress)) as DbPredictAccount;
  }
  return acct;
}

/** Wraps any available NATIVE_USDC or USDC_E inside the Safe to ensure pUSD >= neededRaw. */
async function ensurePusdLiquidity(acct: DbPredictAccount, neededUsd: number) {
  const eoa = acct.eoa_address as Address;
  const safe = acct.safe_address as Address;
  const bal = await readSafeBalances(safe);
  const neededRaw = BigInt(Math.ceil(neededUsd * 1e6));
  if (bal.pUsdRaw >= neededRaw) return;
  let deficit = neededRaw - bal.pUsdRaw;
  if (bal.nativeUsdcRaw > 0n && deficit > 0n) {
    const amt = bal.nativeUsdcRaw >= deficit ? deficit : bal.nativeUsdcRaw;
    await wrapUsdcToPusd(acct.privy_wallet_id, eoa, safe, NATIVE_USDC, amt);
    deficit -= amt;
  }
  if (bal.usdcERaw > 0n && deficit > 0n) {
    const amt = bal.usdcERaw >= deficit ? deficit : bal.usdcERaw;
    await wrapUsdcToPusd(acct.privy_wallet_id, eoa, safe, USDC_E, amt);
  }
}

async function saveIntent(row: DbPredictIntent) {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO predict_intents (
      id, stellar_address, kind, status, event_slug, market_id, question, token_id, outcome, side,
      neg_risk, amount_usd, max_price, filled_shares, avg_price, stellar_tx_hash, polygon_tx_hash,
      order_id, cctp_message, cctp_attestation, error, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
    [
      row.id, row.stellar_address, row.kind, row.status, row.event_slug, row.market_id, row.question,
      row.token_id, row.outcome, row.side, row.neg_risk, row.amount_usd, row.max_price, row.filled_shares,
      row.avg_price, row.stellar_tx_hash, row.polygon_tx_hash, row.order_id, row.cctp_message,
      row.cctp_attestation, row.error, row.created_at, row.updated_at,
    ],
  );
}

async function updateIntent(id: string, patch: Partial<DbPredictIntent>) {
  const keys = Object.keys(patch) as (keyof DbPredictIntent)[];
  if (!keys.length) return;
  const sets = keys.map((k, idx) => `${String(k)} = $${idx + 1}`);
  const vals = keys.map((k) => patch[k]);
  vals.push(new Date().toISOString(), id);
  await getPool().query(
    `UPDATE predict_intents SET ${sets.join(", ")}, updated_at = $${vals.length - 1} WHERE id = $${vals.length}`,
    vals,
  );
}

export type BuyBuildBody = {
  from?: string;
  eventSlug?: string;
  marketId?: string;
  question?: string;
  tokenId?: string;
  outcome?: string;
  negRisk?: boolean;
  amountUsd?: number;
  maxPrice?: number;
  swapQuote?: unknown;
  step?: "approve" | "burn";
  clientSubmitOnly?: boolean;
};

/**
 * Phase 3: 1-Step Fund & Bet / Instant Predict Credit execution.
 * Uses Safe Predict Credit in <1s when funded; otherwise returns Stellar swap + CCTP V2 XDR.
 */
export async function startBuyIntent(body: BuyBuildBody | null, authHeader?: string | null) {
  const from = body?.from?.trim() ?? "";
  const auth = await requirePredictSession(from, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };

  const tokenId = body?.tokenId?.trim() ?? "";
  const amountUsd = Number(body?.amountUsd ?? 0);
  const maxPrice = Number(body?.maxPrice ?? 0.99);
  if (!tokenId) return { status: 400, body: { ok: false, error: "tokenId is required." } };
  if (!(amountUsd >= 1)) return { status: 400, body: { ok: false, error: "Minimum bet is $1.00." } };

  try {
    const acct = await ensureReadyAccount(from);
    const safe = acct.safe_address as Address;
    const eoa = acct.eoa_address as Address;
    const bal = await readSafeBalances(safe);
    const book = await getPredictBook(tokenId);
    const feeMult = 1 - predictFeeBps() / 10_000;
    const orderUsd = Number((amountUsd * feeMult).toFixed(2));
    const liveAsk = book.bestAsk ?? maxPrice;

    // Path A: Instant Predict Credit fill (<1s) when Safe cash covers bet
    if (bal.totalCashUsd >= amountUsd - 0.02) {
      if (liveAsk > maxPrice) {
        return {
          status: 200,
          body: {
            ok: false,
            error: `Best ask moved to ${(liveAsk * 100).toFixed(1)}¢ (above your ${(maxPrice * 100).toFixed(1)}¢ slippage cap).`,
          },
        };
      }
      await ensurePusdLiquidity(acct, orderUsd);
      const creds = { apiKey: acct.clob_api_key, secret: acct.clob_secret, passphrase: acct.clob_passphrase };

      if (body?.clientSubmitOnly) {
        const prepared = await signV2ClobOrder({
          walletId: acct.privy_wallet_id,
          eoaAddress: eoa,
          safeAddress: safe,
          creds,
          tokenId,
          side: "BUY",
          negRisk: Boolean(body?.negRisk),
          tickSize: book.tickSize,
          limitPrice: maxPrice,
          amountUsd: orderUsd,
          orderType: "GTC",
        });
        return {
          status: 200,
          body: {
            ok: true,
            mode: "client_submit",
            safeAddress: safe,
            signedOrder: {
              endpoint: prepared.endpoint,
              headers: prepared.headers,
              body: prepared.orderBody,
              estShares: prepared.estShares,
              execPrice: prepared.execPrice,
            },
          },
        };
      }

      const filled = await submitClobOrder({
        walletId: acct.privy_wallet_id,
        eoaAddress: eoa,
        safeAddress: safe,
        creds,
        tokenId,
        side: "BUY",
        negRisk: Boolean(body?.negRisk),
        tickSize: book.tickSize,
        limitPrice: maxPrice,
        amountUsd: orderUsd,
        orderType: "GTC",
      });
      const id = randomUUID();
      const now = new Date().toISOString();
      await saveIntent({
        id,
        stellar_address: from,
        kind: "buy",
        status: "filled",
        event_slug: body?.eventSlug ?? "",
        market_id: body?.marketId ?? "",
        question: body?.question ?? "",
        token_id: tokenId,
        outcome: body?.outcome ?? "Yes",
        side: "BUY",
        neg_risk: body?.negRisk ? 1 : 0,
        amount_usd: amountUsd,
        max_price: maxPrice,
        filled_shares: filled.estShares,
        avg_price: filled.execPrice,
        stellar_tx_hash: "",
        polygon_tx_hash: "",
        order_id: filled.orderId,
        cctp_message: "",
        cctp_attestation: "",
        error: "",
        created_at: now,
        updated_at: now,
      });
      return {
        status: 200,
        body: {
          ok: true,
          mode: "instant",
          intentId: id,
          status: "filled",
          safeAddress: safe,
          orderId: filled.orderId,
          filledShares: filled.estShares,
          avgPrice: filled.execPrice,
        },
      };
    }

    // Path B: Bridge fresh Stellar funds into Safe via Circle CCTP V2 Standard (0% Circle protocol fee)
    const built = await cctpBuild({
      from,
      domain: POLYGON_CCTP_DOMAIN,
      recipient: safe,
      amount: amountUsd.toFixed(6),
      ...(body?.step ? { step: body.step } : {}),
      ...(body?.swapQuote ? { swapQuote: body.swapQuote as never } : {}),
    });
    if (!built.ok) {
      return { status: 200, body: { ok: false, error: built.error } };
    }

    const intentId = randomUUID();
    const now = new Date().toISOString();
    await saveIntent({
      id: intentId,
      stellar_address: from,
      kind: "buy",
      status: "pending_bridge",
      event_slug: body?.eventSlug ?? "",
      market_id: body?.marketId ?? "",
      question: body?.question ?? "",
      token_id: tokenId,
      outcome: body?.outcome ?? "Yes",
      side: "BUY",
      neg_risk: body?.negRisk ? 1 : 0,
      amount_usd: amountUsd,
      max_price: maxPrice,
      filled_shares: 0,
      avg_price: 0,
      stellar_tx_hash: "",
      polygon_tx_hash: "",
      order_id: "",
      cctp_message: "",
      cctp_attestation: "",
      error: "",
      created_at: now,
      updated_at: now,
    });

    return {
      status: 200,
      body: {
        ok: true,
        mode: "bridge",
        intentId,
        safeAddress: safe,
        xdr: built.xdr,
        label: built.label,
        next: built.next
          ? {
              path: "/api/bridge/out/build",
              body: built.next,
            }
          : null,
        quote: built.quote,
      },
    };
  } catch (e) {
    if (isDbMissing(e)) return dbError();
    return {
      status: 200,
      body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) },
    };
  }
}

/**
 * Advances a `buy` or `withdraw`/`sell`/`claim` intent through its asynchronous steps:
 * - Buy: checks Circle Iris forwarding + Safe native USDC -> wraps to pUSD -> checks slippage -> fills CLOB (or credits Safe).
 * - Withdraw: polls Circle Iris v2/messages/7 -> builds Stellar CctpForwarder.mint_and_forward XDR once attested.
 */
export async function advanceIntent(
  body: { address?: string; intentId?: string; stellarTxHash?: string } | null,
  authHeader?: string | null,
) {
  const address = body?.address?.trim() ?? "";
  const intentId = body?.intentId?.trim() ?? "";
  const auth = await requirePredictSession(address, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };
  if (!intentId) return { status: 400, body: { ok: false, error: "intentId required." } };

  try {
    await ensureSchema();
    const res = await getPool().query<DbPredictIntent>(
      "SELECT * FROM predict_intents WHERE id = $1 AND stellar_address = $2 LIMIT 1",
      [intentId, address],
    );
    const intent = res.rows[0];
    if (!intent) return { status: 404, body: { ok: false, error: "Intent not found." } };
    if (intent.status === "filled" || intent.status === "completed") {
      return { status: 200, body: { ok: true, intent } };
    }

    if (body?.stellarTxHash && !intent.stellar_tx_hash) {
      await updateIntent(intentId, {
        stellar_tx_hash: body.stellarTxHash,
        status: intent.kind === "buy" ? "bridging" : intent.status,
      });
      intent.stellar_tx_hash = body.stellarTxHash;
      if (intent.kind === "buy") intent.status = "bridging";
    }

    const acct = await ensureReadyAccount(address);
    const safe = acct.safe_address as Address;
    const eoa = acct.eoa_address as Address;

    // 1. Advancing a BUY intent after Stellar burn
    if (intent.kind === "buy") {
      const bal = await readSafeBalances(safe);
      let irisState: string | null = null;
      if (intent.stellar_tx_hash) {
        const st = await cctpStatus(intent.stellar_tx_hash);
        if (st.ok) irisState = st.forwardState ?? st.status ?? null;
      }

      const feeMult = 1 - predictFeeBps() / 10_000;
      const neededCash = Math.max(0.85, (intent.amount_usd - 0.35) * feeMult);
      if (bal.totalCashUsd < neededCash) {
        return {
          status: 200,
          body: {
            ok: true,
            intent,
            bridgeStatus: irisState ?? "pending",
            safeCashUsd: bal.totalCashUsd,
          },
        };
      }

      await updateIntent(intentId, { status: "wrapping" });
      const usableUsd = Math.min(Number((bal.totalCashUsd * feeMult).toFixed(2)), intent.amount_usd);
      await ensurePusdLiquidity(acct, usableUsd);

      await updateIntent(intentId, { status: "ordering" });
      const book = await getPredictBook(intent.token_id);
      const liveAsk = book.bestAsk ?? intent.max_price;
      if (liveAsk > intent.max_price) {
        await updateIntent(intentId, {
          status: "credited",
          error: `Best ask moved to ${(liveAsk * 100).toFixed(1)}¢ (above ${(intent.max_price * 100).toFixed(1)}¢ cap). $${usableUsd.toFixed(2)} saved safely in Predict Credit.`,
        });
        const updated = (
          await getPool().query<DbPredictIntent>("SELECT * FROM predict_intents WHERE id = $1 LIMIT 1", [intentId])
        ).rows[0];
        return { status: 200, body: { ok: true, intent: updated, safeCashUsd: bal.totalCashUsd } };
      }

      const creds = { apiKey: acct.clob_api_key, secret: acct.clob_secret, passphrase: acct.clob_passphrase };
      try {
        const filled = await submitClobOrder({
          walletId: acct.privy_wallet_id,
          eoaAddress: eoa,
          safeAddress: safe,
          creds,
          tokenId: intent.token_id,
          side: "BUY",
          negRisk: Boolean(intent.neg_risk),
          tickSize: book.tickSize,
          limitPrice: intent.max_price,
          amountUsd: usableUsd,
          orderType: "GTC",
        });
        await updateIntent(intentId, {
          status: "filled",
          order_id: filled.orderId,
          filled_shares: filled.estShares,
          avg_price: filled.execPrice,
          error: "",
        });
      } catch (orderErr) {
        await updateIntent(intentId, {
          status: "credited",
          error: `Order not matched immediately (${orderErr instanceof Error ? orderErr.message.slice(0, 120) : "error"}). Funds remain safely in Predict Credit.`,
        });
      }
      const finalRow = (
        await getPool().query<DbPredictIntent>("SELECT * FROM predict_intents WHERE id = $1 LIMIT 1", [intentId])
      ).rows[0];
      return { status: 200, body: { ok: true, intent: finalRow } };
    }

    // 2. Advancing a Polygon -> Stellar Fast Transfer intent (sell/claim/withdraw)
    if (intent.polygon_tx_hash && !intent.cctp_attestation) {
      const irisRes = await fetch(
        `${IRIS_API}/v2/messages/${POLYGON_CCTP_DOMAIN}?transactionHash=${encodeURIComponent(intent.polygon_tx_hash)}`,
        { signal: AbortSignal.timeout(10_000) },
      );
      if (irisRes.ok) {
        const j = (await irisRes.json()) as {
          messages?: Array<{ status?: string; message?: string; attestation?: string }>;
        };
        const msg = j.messages?.[0];
        if (msg?.status === "complete" && msg.message && msg.attestation) {
          await updateIntent(intentId, {
            status: "awaiting_claim_tx",
            cctp_message: msg.message,
            cctp_attestation: msg.attestation,
          });
          intent.status = "awaiting_claim_tx";
          intent.cctp_message = msg.message;
          intent.cctp_attestation = msg.attestation;
        }
      }
    }

    if (intent.cctp_message && intent.cctp_attestation) {
      const claim = await buildStellarClaimXdrInternal(address, intent.cctp_message, intent.cctp_attestation);
      return { status: 200, body: { ok: true, intent, stellarClaimXdr: claim.xdr } };
    }
    return { status: 200, body: { ok: true, intent } };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) } };
  }
}

async function buildStellarClaimXdrInternal(stellarAddress: string, messageHex: string, attestationHex: string) {
  const sdk = await import("@stellar/stellar-sdk");
  const cleanMsg = Buffer.from(messageHex.replace(/^0x/, ""), "hex");
  const cleanAtt = Buffer.from(attestationHex.replace(/^0x/, ""), "hex");
  const contract = new sdk.Contract(STELLAR_CCTP_FORWARDER);
  const op = contract.call(
    "mint_and_forward",
    sdk.xdr.ScVal.scvBytes(cleanMsg),
    sdk.xdr.ScVal.scvBytes(cleanAtt),
  );
  return buildInvoke({ from: stellarAddress, op });
}

export async function buildStellarClaimXdr(
  body: { address?: string; intentId?: string } | null,
  authHeader?: string | null,
) {
  const address = body?.address?.trim() ?? "";
  const intentId = body?.intentId?.trim() ?? "";
  const auth = await requirePredictSession(address, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };
  if (!intentId) return { status: 400, body: { ok: false, error: "intentId required." } };

  try {
    await ensureSchema();
    const res = await getPool().query<DbPredictIntent>(
      "SELECT * FROM predict_intents WHERE id = $1 AND stellar_address = $2 LIMIT 1",
      [intentId, address],
    );
    const intent = res.rows[0];
    if (!intent) return { status: 404, body: { ok: false, error: "Intent not found." } };
    if (!intent.cctp_message || !intent.cctp_attestation) {
      return { status: 200, body: { ok: false, error: "Circle attestation is still confirming (~8s). Retry shortly." } };
    }
    const built = await buildStellarClaimXdrInternal(address, intent.cctp_message, intent.cctp_attestation);
    return {
      status: 200,
      body: {
        ok: true,
        xdr: built.xdr,
        label: `Claim ${intent.amount_usd.toFixed(2)} USDC to Stellar`,
      },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) } };
  }
}

/** Internal helper executing unwrap (pUSD -> NATIVE_USDC) + Polygon -> Stellar CCTP V2 Fast Transfer burn. */
async function triggerPolygonWithdraw(acct: DbPredictAccount, amountUsd?: number): Promise<{ polyHash: Hex; usdOut: number }> {
  const eoa = acct.eoa_address as Address;
  const safe = acct.safe_address as Address;
  const bal = await readSafeBalances(safe);
  const targetUsd = amountUsd && amountUsd > 0 ? Math.min(amountUsd, bal.totalCashUsd) : bal.totalCashUsd;
  const targetRaw = BigInt(Math.floor(targetUsd * 1e6));
  if (targetRaw < 500_000n) {
    throw new Error("Minimum Stellar withdrawal is $0.50 USDC.");
  }
  if (bal.nativeUsdcRaw < targetRaw && bal.pUsdRaw > 0n) {
    const deficit = targetRaw - bal.nativeUsdcRaw;
    const toUnwrap = bal.pUsdRaw >= deficit ? deficit : bal.pUsdRaw;
    await unwrapPusdToUsdc(acct.privy_wallet_id, eoa, safe, NATIVE_USDC, toUnwrap);
  }
  const after = await readSafeBalances(safe);
  const burnRaw = after.nativeUsdcRaw >= targetRaw ? targetRaw : after.nativeUsdcRaw;
  if (burnRaw < 500_000n) {
    throw new Error("Insufficient native Polygon USDC liquidity in Safe to withdraw.");
  }
  const polyHash = await executePolygonCctpBurn(acct.privy_wallet_id, eoa, safe, burnRaw, acct.stellar_address);
  return { polyHash, usdOut: Number(burnRaw) / 1e6 };
}

/** Phase 4: Early CLOB SELL, optionally auto-withdrawing proceeds to Stellar via CCTP V2 Fast Transfer. */
export async function sellPosition(
  body: {
    address?: string;
    tokenId?: string;
    marketId?: string;
    question?: string;
    outcome?: string;
    shares?: number;
    minPrice?: number;
    negRisk?: boolean;
    withdrawToStellar?: boolean;
  } | null,
  authHeader?: string | null,
) {
  const address = body?.address?.trim() ?? "";
  const auth = await requirePredictSession(address, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };
  const tokenId = body?.tokenId?.trim() ?? "";
  const shares = Number(body?.shares ?? 0);
  if (!tokenId || !(shares > 0)) return { status: 400, body: { ok: false, error: "tokenId and shares required." } };

  try {
    const acct = await ensureReadyAccount(address);
    const eoa = acct.eoa_address as Address;
    const safe = acct.safe_address as Address;
    const book = await getPredictBook(tokenId);
    const minPrice = Number(body?.minPrice ?? book.bestBid ?? 0.01);
    const creds = { apiKey: acct.clob_api_key, secret: acct.clob_secret, passphrase: acct.clob_passphrase };

    const sold = await submitClobOrder({
      walletId: acct.privy_wallet_id,
      eoaAddress: eoa,
      safeAddress: safe,
      creds,
      tokenId,
      side: "SELL",
      negRisk: Boolean(body?.negRisk),
      tickSize: book.tickSize,
      limitPrice: minPrice,
      shares,
      orderType: "GTC",
    });

    const estUsd = Number((shares * sold.execPrice).toFixed(2));
    const shouldWithdraw = body?.withdrawToStellar ?? !acct.keep_credit;
    const id = randomUUID();
    const now = new Date().toISOString();
    let polyHash = "";
    let usdOut = estUsd;
    let status = "filled";

    if (shouldWithdraw) {
      const w = await triggerPolygonWithdraw(acct, estUsd);
      polyHash = w.polyHash;
      usdOut = w.usdOut;
      status = "burning_polygon";
    }

    await saveIntent({
      id,
      stellar_address: address,
      kind: "sell",
      status,
      event_slug: "",
      market_id: body?.marketId ?? "",
      question: body?.question ?? "",
      token_id: tokenId,
      outcome: body?.outcome ?? "",
      side: "SELL",
      neg_risk: body?.negRisk ? 1 : 0,
      amount_usd: usdOut,
      max_price: minPrice,
      filled_shares: shares,
      avg_price: sold.execPrice,
      stellar_tx_hash: "",
      polygon_tx_hash: polyHash,
      order_id: sold.orderId,
      cctp_message: "",
      cctp_attestation: "",
      error: "",
      created_at: now,
      updated_at: now,
    });

    return {
      status: 200,
      body: {
        ok: true,
        intentId: id,
        status,
        orderId: sold.orderId,
        polygonTxHash: polyHash || null,
        usdProceeds: usdOut,
        keptInCredit: !shouldWithdraw,
      },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) } };
  }
}

/** Phase 4: Gasless CTF/NegRisk winning redemption, optionally auto-bridging to Stellar via CCTP V2 Fast Transfer. */
export async function claimPosition(
  body: {
    address?: string;
    conditionId?: string;
    indexSets?: number[];
    negRisk?: boolean;
    shares?: number;
    question?: string;
    withdrawToStellar?: boolean;
  } | null,
  authHeader?: string | null,
) {
  const address = body?.address?.trim() ?? "";
  const auth = await requirePredictSession(address, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };
  const conditionId = body?.conditionId?.trim() as Hex;
  if (!conditionId || !conditionId.startsWith("0x")) {
    return { status: 400, body: { ok: false, error: "Valid 0x conditionId required." } };
  }

  try {
    const acct = await ensureReadyAccount(address);
    const eoa = acct.eoa_address as Address;
    const safe = acct.safe_address as Address;
    const indexSets = (body?.indexSets?.length ? body.indexSets : [1, 2]).map((n) => BigInt(n));
    const shares = Number(body?.shares ?? 0);
    const negRisk = Boolean(body?.negRisk);

    const redeemHash = await redeemWinningPositions(
      acct.privy_wallet_id,
      eoa,
      safe,
      conditionId,
      indexSets,
      negRisk,
      negRisk && shares > 0 ? [BigInt(Math.round(shares * 1e6)), 0n] : undefined,
    );

    const shouldWithdraw = body?.withdrawToStellar ?? !acct.keep_credit;
    const id = randomUUID();
    const now = new Date().toISOString();
    let polyHash: string = redeemHash;
    let usdOut = shares;
    let status = "completed";

    if (shouldWithdraw) {
      const w = await triggerPolygonWithdraw(acct, shares > 0 ? shares : undefined);
      polyHash = w.polyHash;
      usdOut = w.usdOut;
      status = "burning_polygon";
    }

    await saveIntent({
      id,
      stellar_address: address,
      kind: "claim",
      status,
      event_slug: "",
      market_id: conditionId,
      question: body?.question ?? "Claim winnings",
      token_id: "",
      outcome: "Won",
      side: "SELL",
      neg_risk: negRisk ? 1 : 0,
      amount_usd: usdOut,
      max_price: 1,
      filled_shares: shares,
      avg_price: 1,
      stellar_tx_hash: "",
      polygon_tx_hash: polyHash,
      order_id: "",
      cctp_message: "",
      cctp_attestation: "",
      error: "",
      created_at: now,
      updated_at: now,
    });

    return {
      status: 200,
      body: {
        ok: true,
        intentId: id,
        status,
        redeemTxHash: redeemHash,
        polygonTxHash: polyHash,
        usdOut,
        keptInCredit: !shouldWithdraw,
      },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) } };
  }
}

/** Phase 4: Withdraw Predict Credit cash from Polygon Safe back to user's Stellar wallet in ~8s. */
export async function withdrawToStellar(
  body: { address?: string; amountUsd?: number } | null,
  authHeader?: string | null,
) {
  const address = body?.address?.trim() ?? "";
  const auth = await requirePredictSession(address, authHeader);
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error } };

  try {
    const acct = await ensureReadyAccount(address);
    const { polyHash, usdOut } = await triggerPolygonWithdraw(acct, body?.amountUsd);
    const id = randomUUID();
    const now = new Date().toISOString();
    await saveIntent({
      id,
      stellar_address: address,
      kind: "withdraw",
      status: "burning_polygon",
      event_slug: "",
      market_id: "",
      question: "Withdraw Predict Credit to Stellar",
      token_id: "",
      outcome: "USDC",
      side: "SELL",
      neg_risk: 0,
      amount_usd: usdOut,
      max_price: 1,
      filled_shares: usdOut,
      avg_price: 1,
      stellar_tx_hash: "",
      polygon_tx_hash: polyHash,
      order_id: "",
      cctp_message: "",
      cctp_attestation: "",
      error: "",
      created_at: now,
      updated_at: now,
    });
    return {
      status: 200,
      body: {
        ok: true,
        intentId: id,
        status: "burning_polygon",
        polygonTxHash: polyHash,
        usdOut,
      },
    };
  } catch (e) {
    return { status: 200, body: { ok: false, error: e instanceof Error ? e.message.slice(0, 220) : String(e) } };
  }
}

/** Ensures USDC_E unwrap support helper reference stays clean for future fallback needs. */
export { USDC_E };
