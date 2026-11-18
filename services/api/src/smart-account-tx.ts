// Seidar smart account (OpenZeppelin stellar-accounts) transactions, for the automations
// (contracts/automation; dev-only until the contracts are deployed — see automationConfig).
//
// Every call that needs the smart account's authorization is built here so the signer signs ONE
// normal transaction in their wallet:
//   1. simulate in record mode -> the account's auth tree;
//   2. fill the account's entry: signature = OZ AuthPayload
//      { signers: { Delegated(signer): b"" }, context_rule_ids: [ruleId per context] },
//      fresh nonce + expiration;
//   3. add the signer's delegated entry (source-account credentials, covered by the transaction
//      signature) rooted at account.__check_auth(AuthDigestPreimage);
//   4. re-simulate in enforce mode (this runs __check_auth and the guard for real), assemble.
// The owner signs with rule 0 (its Default rule); the keeper with the keeper rules it was given.
//
// Addresses come from env, per network (net.ts netEnv: mainnet NAME, testnet TESTNET_NAME), set
// only after the audited contracts are deployed (contracts/scripts/deploy-automation.mjs):
//   SEIDAR_ACCOUNT_WASM_HASH  the uploaded seidar_account.wasm (hex)
//   SEIDAR_GUARD, SEIDAR_STRATEGY, SEIDAR_RECEIVER (the strategy's own), SEIDAR_ROUTER (fee vault)
//   SEIDAR_KEEPER             the keeper's public key (G...)
// With any of them missing the automation routes answer "not live" and build nothing.

import { netEnv } from "./net.js";
import { humanizeSimError, networkPassphrase, withRpc } from "./rpc.js";

type Sdk = typeof import("@stellar/stellar-sdk");
type ScVal = import("@stellar/stellar-sdk").xdr.ScVal;
type Invocation = import("@stellar/stellar-sdk").xdr.SorobanAuthorizedInvocation;

export interface AutomationConfig {
  accountWasmHash: string | null;
  guard: string | null;
  strategy: string | null;
  receiver: string | null;
  router: string | null;
  keeper: string | null;
  /** Every address above is configured: the automation routes build transactions. */
  enabled: boolean;
}

const C = /^C[A-Z2-7]{55}$/;
const G = /^G[A-Z2-7]{55}$/;
const HASH = /^[0-9a-f]{64}$/;

export function automationConfig(): AutomationConfig {
  const pick = (name: string, re: RegExp) => {
    const v = netEnv(name);
    return v && re.test(v) ? v : null;
  };
  const cfg = {
    accountWasmHash: pick("SEIDAR_ACCOUNT_WASM_HASH", HASH),
    guard: pick("SEIDAR_GUARD", C),
    strategy: pick("SEIDAR_STRATEGY", C),
    receiver: pick("SEIDAR_RECEIVER", C),
    router: pick("SEIDAR_ROUTER", C),
    keeper: pick("SEIDAR_KEEPER", G),
  };
  return { ...cfg, enabled: Object.values(cfg).every((v) => v != null) };
}

export const NOT_LIVE = "Automations are not live on this network yet: the audited contracts aren't deployed.";

const sym = (sdk: Sdk, s: string) => sdk.xdr.ScVal.scvSymbol(s);
const addr = (sdk: Sdk, a: string) => sdk.Address.fromString(a).toScVal();

/** ScMap with keys sorted (Soroban requires canonical key order). */
export function scMap(sdk: Sdk, fields: Record<string, ScVal>): ScVal {
  return sdk.xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new sdk.xdr.ScMapEntry({ key: sym(sdk, k), val: fields[k] })),
  );
}

/** OZ `Signer::Delegated(addr)` as ScVal. */
export function delegatedSigner(sdk: Sdk, who: string): ScVal {
  return sdk.xdr.ScVal.scvVec([sym(sdk, "Delegated"), addr(sdk, who)]);
}

/** Contract each context of an auth tree calls, depth-first (the order __check_auth sees them). */
export function invocationTargets(sdk: Sdk, inv: Invocation): string[] {
  const f = inv.function();
  let c = "";
  try {
    if (f.switch().name === "sorobanAuthorizedFunctionTypeContractFn")
      c = sdk.Address.fromScAddress(f.contractFn().contractAddress()).toString();
  } catch {
    c = "";
  }
  return [c, ...inv.subInvocations().flatMap((s) => invocationTargets(sdk, s))];
}

/** Who an auth entry is for, for error messages. */
function authWho(sdk: Sdk, e: import("@stellar/stellar-sdk").xdr.SorobanAuthorizationEntry): string {
  try {
    const cred = e.credentials();
    if (cred.switch().name === "sorobanCredentialsSourceAccount") return "the transaction source";
    return sdk.Address.fromScAddress(cred.address().address()).toString();
  } catch {
    return "unknown";
  }
}

/** Every auth entry is the smart account's own (exported for tests: see buildSmartAccountTx). */
export function foreignAuth(sdk: Sdk, account: string, entries: import("@stellar/stellar-sdk").xdr.SorobanAuthorizationEntry[]): string | null {
  for (const e of entries) {
    const cred = e.credentials();
    const ok = cred.switch().name === "sorobanCredentialsAddress" && sdk.Address.fromScAddress(cred.address().address()).toString() === account;
    if (!ok) return authWho(sdk, e);
  }
  return null;
}

function payloadHash(sdk: Sdk, nonce: import("@stellar/stellar-sdk").xdr.Int64, expiration: number, invocation: Invocation): Buffer {
  const pre = sdk.xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new sdk.xdr.HashIdPreimageSorobanAuthorization({
      networkId: sdk.hash(Buffer.from(networkPassphrase())),
      nonce,
      signatureExpirationLedger: expiration,
      invocation,
    }),
  );
  return sdk.hash(pre.toXDR());
}

function randomNonce(sdk: Sdk): import("@stellar/stellar-sdk").xdr.Int64 {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return new sdk.xdr.Int64(Buffer.from(b).readBigInt64BE());
}

/**
 * Build a simulated, assembled, unsigned tx whose source is `signer` and in which `account`
 * authorizes through `signer` as a Delegated OZ signer. `ruleIds(i, total, contract)` picks the
 * context rule for the i-th context of the account's tree (`contract` is what it calls); the
 * owner always uses 0 (its Default rule).
 */
export async function buildSmartAccountTx(opts: {
  signer: string;
  account: string;
  op: unknown;
  ruleIds?: (i: number, total: number, contract: string) => number;
  /** Extra resource headroom (0.15 = +15%): keeper txs execute a little after simulation. */
  resourceMargin?: number;
}): Promise<{ xdr: string; retval: unknown }> {
  const sdk = await import("@stellar/stellar-sdk");
  if (!G.test(opts.signer)) throw new Error("signer must be a Stellar wallet (G...)");
  if (!C.test(opts.account)) throw new Error("account must be a smart account (C...)");
  const ruleIds = opts.ruleIds ?? (() => 0);
  const opIn = typeof opts.op === "string" ? sdk.xdr.Operation.fromXDR(opts.op, "base64") : opts.op;
  return withRpc(async (server) => {
    const src = await server.getAccount(opts.signer);
    const build = (op: unknown) =>
      new sdk.TransactionBuilder(new sdk.Account(src.accountId(), src.sequenceNumber()), {
        fee: "1000000",
        networkPassphrase: networkPassphrase(),
      })
        .addOperation(op as never)
        .setTimeout(300)
        .build();
    // 1. Record the auth trees (non-root: the keeper path authorizes the account below the
    //    strategy call).
    const recTx = build(opIn);
    const rec = await server.simulateTransaction(recTx, undefined, "record_allow_nonroot");
    if (sdk.rpc.Api.isSimulationError(rec)) throw new Error(humanizeSimError(rec.error));
    const expiration = rec.latestLedger + 60;
    const out: import("@stellar/stellar-sdk").xdr.SorobanAuthorizationEntry[] = [];
    const recorded = rec.result?.auth ?? [];
    // The signer signs the whole envelope, so any other recorded entry would be authorized by its
    // signature too. These flows only ever need the smart account's own authorization; anything
    // else (e.g. a "pool" inside a quoted route asking for the keeper's own XLM, or a simulation
    // answer that adds one) is refused, never signed.
    const foreign = foreignAuth(sdk, opts.account, recorded);
    if (foreign) throw new Error(`refusing to sign an unexpected authorization (${foreign})`);
    for (const e of recorded) {
      const cred = e.credentials();
      // 2. The smart account's entry: OZ AuthPayload, one rule id per context.
      const inv = e.rootInvocation();
      const targets = invocationTargets(sdk, inv);
      const ids = targets.map((t, i) => ruleIds(i, targets.length, t));
      const nonce = randomNonce(sdk);
      const hash = payloadHash(sdk, nonce, expiration, inv);
      const idsVec = sdk.xdr.ScVal.scvVec(ids.map((i) => sdk.nativeToScVal(i, { type: "u32" })));
      const payload = scMap(sdk, {
        context_rule_ids: idsVec,
        signers: sdk.xdr.ScVal.scvMap([
          new sdk.xdr.ScMapEntry({ key: delegatedSigner(sdk, opts.signer), val: sdk.xdr.ScVal.scvBytes(Buffer.alloc(0)) }),
        ]),
      });
      out.push(
        new sdk.xdr.SorobanAuthorizationEntry({
          credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsAddress(
            new sdk.xdr.SorobanAddressCredentials({
              address: cred.address().address(),
              nonce,
              signatureExpirationLedger: expiration,
              signature: payload,
            }),
          ),
          rootInvocation: inv,
        }),
      );
      // 3. The delegated signer's entry, covered by the transaction signature.
      const preimage = scMap(sdk, {
        account: addr(sdk, opts.account),
        context_rule_ids: idsVec,
        signature_payload: sdk.xdr.ScVal.scvBytes(hash),
      });
      out.push(
        new sdk.xdr.SorobanAuthorizationEntry({
          credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
          rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
            function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
              new sdk.xdr.InvokeContractArgs({
                contractAddress: sdk.Address.fromString(opts.account).toScAddress(),
                functionName: "__check_auth",
                args: [preimage],
              }),
            ),
            subInvocations: [],
          }),
        }),
      );
    }
    // 4. Re-simulate with the real auth (enforce) for footprint + fees.
    const hostFn = recTx.toEnvelope().v1().tx().operations()[0].body().invokeHostFunctionOp().hostFunction();
    const tx = build(sdk.Operation.invokeHostFunction({ func: hostFn, auth: out }));
    const sim = await server.simulateTransaction(tx, undefined, "enforce");
    if (sdk.rpc.Api.isSimulationError(sim)) throw new Error(humanizeSimError(sim.error));
    const margin = opts.resourceMargin ?? 0;
    if (margin > 0) {
      const res = sim.transactionData.build().resources();
      const up = (n: number) => Math.ceil(n * (1 + margin));
      sim.transactionData.setResources(up(res.instructions()), up(res.diskReadBytes()), up(res.writeBytes()));
      sim.minResourceFee = String(Math.ceil(Number(sim.minResourceFee) * (1 + 2 * margin)));
    }
    const assembled = sdk.rpc.assembleTransaction(tx, sim).build();
    let retval: unknown = null;
    try {
      retval = sim.result?.retval ? sdk.scValToNative(sim.result.retval) : null;
    } catch {
      retval = null;
    }
    return { xdr: assembled.toXDR(), retval };
  });
}

/** Deterministic contract id for (deployer, salt): the new account's address. */
export async function predictContractId(deployer: string, salt: Buffer): Promise<string> {
  const sdk = await import("@stellar/stellar-sdk");
  const pre = sdk.xdr.HashIdPreimage.envelopeTypeContractId(
    new sdk.xdr.HashIdPreimageContractId({
      networkId: sdk.hash(Buffer.from(networkPassphrase())),
      contractIdPreimage: sdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new sdk.xdr.ContractIdPreimageFromAddress({ address: sdk.Address.fromString(deployer).toScAddress(), salt }),
      ),
    }),
  );
  return sdk.StrKey.encodeContract(sdk.hash(pre.toXDR()));
}

/** True once the account code is installed on this network. */
export async function accountCodeInstalled(hash: string): Promise<boolean> {
  const sdk = await import("@stellar/stellar-sdk");
  const key = sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
  const res = await withRpc((server) => server.getLedgerEntries(key));
  return res.entries.length > 0;
}

/** Unsigned deploy of a new Seidar smart account owned by `owner` (the owner pays ~0.06 XLM). */
export async function buildDeployAccount(owner: string): Promise<{ xdr: string; account: string }> {
  const sdk = await import("@stellar/stellar-sdk");
  const cfg = automationConfig();
  if (!cfg.enabled || !cfg.accountWasmHash) throw new Error(NOT_LIVE);
  if (!(await accountCodeInstalled(cfg.accountWasmHash))) throw new Error(NOT_LIVE);
  const rand = new Uint8Array(16);
  crypto.getRandomValues(rand);
  const salt = Buffer.from(sdk.hash(Buffer.concat([Buffer.from(`seidar-account:${owner}:`), Buffer.from(rand)])));
  const account = await predictContractId(owner, salt);
  const op = sdk.Operation.createCustomContract({
    address: sdk.Address.fromString(owner),
    wasmHash: Buffer.from(cfg.accountWasmHash, "hex"),
    salt,
    constructorArgs: [addr(sdk, owner)],
  });
  const { buildInvoke } = await import("./rpc.js");
  const { xdr } = await buildInvoke({ from: owner, op });
  return { xdr, account };
}

/** The owner wallet of a Seidar smart account (rule 0's signer), or null. */
export async function accountOwner(account: string): Promise<string | null> {
  const sdk = await import("@stellar/stellar-sdk");
  const { sorobanView } = await import("./rpc.js");
  const rule = (await sorobanView(account, "get_context_rule", [sdk.nativeToScVal(0, { type: "u32" })]).catch(() => null)) as {
    signers?: unknown[];
    context_type?: unknown;
  } | null;
  const signer = Array.isArray(rule?.signers) ? (rule!.signers[0] as unknown[]) : null;
  const kind = Array.isArray(rule?.context_type) ? rule!.context_type[0] : rule?.context_type;
  if (!signer || String(signer[0]) !== "Delegated" || String(kind) !== "Default") return null;
  const who = String(signer[1]);
  return G.test(who) ? who : null;
}
