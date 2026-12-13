// Deploy the Seidar automation contracts (router, guard, account code, strategy + its receiver).
//
//   testnet (free, friendbot-funded throwaway key, unless DEPLOYER_SECRET is set):
//     node contracts/scripts/deploy-automation.mjs testnet
//   mainnet (the owner's funded key; only after an external audit):
//     DEPLOYER_SECRET=S... node contracts/scripts/deploy-automation.mjs mainnet
//
// Steps:
//   1. upload router / guard / account / strategy / receiver WASMs (an upload whose code is already
//      on chain is skipped, so a failed later step can be re-run without paying again);
//   2. create the router with (admin, aggregator) — admin = the deployer unless SEIDAR_FEE_ADMIN set;
//   3. create the guard;
//   4. create the strategy with (guard, fee_to = router, fee_bps, receiver wasm hash) — it deploys
//      its own receiver;
//   5. read the strategy's config to get the receiver address.
// The account code is only UPLOADED (each owner deploys their own account from this code id).
// Prints the env for services/api and the WASM hashes.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../services/api/package.json"));
const sdk = require("@stellar/stellar-sdk");

const NET = process.argv[2] === "mainnet" ? "mainnet" : "testnet";
const cfg = {
  mainnet: {
    rpc: process.env.RPC_URL || "https://soroban-rpc.mainnet.stellar.gateway.fm",
    passphrase: sdk.Networks.PUBLIC,
    aggregator: process.env.SEIDAR_AGGREGATOR || "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4",
    keeper: process.env.SEIDAR_KEEPER || "<set SEIDAR_KEEPER>",
  },
  testnet: {
    rpc: "https://soroban-testnet.stellar.org",
    passphrase: sdk.Networks.TESTNET,
    // Seidar's testnet copy of the mainnet Soroswap aggregator wasm (net.ts TESTNET.aggregator).
    aggregator: process.env.TESTNET_SEIDAR_AGGREGATOR || "CCH3TC4BBAXVJMDNKQG44PWLI4OUN4JQ3CNCHN5JA2LM6LCJF5YJPHB3",
    keeper: process.env.TESTNET_SEIDAR_KEEPER || process.env.SEIDAR_KEEPER || "<set TESTNET_SEIDAR_KEEPER>",
  },
}[NET];

const FEE_BPS = Number(process.env.SEIDAR_AUTOMATION_FEE_BPS || 30);
const DCA_FEE_BPS = Number(process.env.SEIDAR_DCA_FEE_BPS || 20);
const server = new sdk.rpc.Server(cfg.rpc);
const wasmDir = path.join(here, "../target/wasm32v1-none/release");
const xlm = (s) => (Number(s) / 1e7).toFixed(4);

let kp;
if (process.env.DEPLOYER_SECRET) {
  kp = sdk.Keypair.fromSecret(process.env.DEPLOYER_SECRET);
} else if (NET === "testnet") {
  kp = sdk.Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
} else {
  throw new Error("DEPLOYER_SECRET (S...) required for mainnet");
}
const admin = process.env.SEIDAR_FEE_ADMIN || kp.publicKey();
console.log(`${NET} deployer ${kp.publicKey()} (router admin ${admin})`);

let spent = 0n;
async function run(label, op) {
  const acct = await server.getAccount(kp.publicKey());
  let tx = new sdk.TransactionBuilder(acct, { fee: "1000", networkPassphrase: cfg.passphrase }).addOperation(op).setTimeout(120).build();
  tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label}: ${JSON.stringify(sent.errorResult)}`);
  let res;
  for (let i = 0; i < 60; i++) {
    res = await server.getTransaction(sent.hash);
    if (res.status !== "NOT_FOUND") break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (res.status !== "SUCCESS") throw new Error(`${label}: ${res.status} ${sent.hash}`);
  const fee = BigInt(res.resultXdr.feeCharged().toString());
  spent += fee;
  console.log(`  OK ${label}: fee ${xlm(fee)} XLM  tx ${sent.hash}`);
  return res;
}

const hash = (w) => sdk.hash(w);
async function onChain(wasm) {
  const key = sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: hash(wasm) }));
  const r = await server.getLedgerEntries(key);
  return (r.entries ?? []).length > 0;
}
async function upload(label, wasm) {
  if (await onChain(wasm)) return console.log(`  = ${label}: already on chain, skipped`);
  await run(label, sdk.Operation.uploadContractWasm({ wasm }));
}
function create(label, wasm, args) {
  return run(
    label,
    sdk.Operation.createCustomContract({
      address: sdk.Address.fromString(kp.publicKey()),
      wasmHash: hash(wasm),
      salt: Buffer.from(sdk.hash(Buffer.from(`seidar-automation:${label}:${Date.now()}`))),
      constructorArgs: args,
    }),
  );
}
const ad = (a) => sdk.Address.fromString(a).toScVal();

const read = (name) => fs.readFileSync(path.join(wasmDir, name));
const routerW = read("seidar_router.wasm");
const guardW = read("seidar_guard.wasm");
const accountW = read("seidar_account.wasm");
const strategyW = read("seidar_strategy.wasm");
const receiverW = read("seidar_automation_receiver.wasm");
const accountHash = hash(accountW).toString("hex");
console.log(`wasm hashes:
  router   ${hash(routerW).toString("hex")}
  guard    ${hash(guardW).toString("hex")}
  account  ${accountHash}
  strategy ${hash(strategyW).toString("hex")}
  receiver ${hash(receiverW).toString("hex")}`);

await upload(`upload router (${routerW.length} B)`, routerW);
await upload(`upload guard (${guardW.length} B)`, guardW);
await upload(`upload account (${accountW.length} B)`, accountW);
await upload(`upload strategy (${strategyW.length} B)`, strategyW);
await upload(`upload receiver (${receiverW.length} B)`, receiverW);

const router = sdk.Address.fromScVal((await create("create router", routerW, [ad(admin), ad(cfg.aggregator)])).returnValue).toString();
const guard = sdk.Address.fromScVal((await create("create guard", guardW, [])).returnValue).toString();
const strategy = sdk.Address.fromScVal(
  (
    await create("create strategy (deploys its receiver)", strategyW, [
      ad(admin),
      ad(guard),
      ad(router),
      sdk.nativeToScVal(FEE_BPS, { type: "u32" }),
      sdk.nativeToScVal(DCA_FEE_BPS, { type: "u32" }),
      sdk.xdr.ScVal.scvBytes(hash(receiverW)),
    ])
  ).returnValue,
).toString();

// Read the strategy's receiver address from its config.
const cfgAcct = await server.getAccount(kp.publicKey());
const cfgTx = new sdk.TransactionBuilder(cfgAcct, { fee: "1000", networkPassphrase: cfg.passphrase })
  .addOperation(new sdk.Contract(strategy).call("config"))
  .setTimeout(60)
  .build();
const sim = await server.simulateTransaction(cfgTx);
const conf = sdk.scValToNative(sim.result.retval);
const receiver = String(conf.receiver);
const P = NET === "testnet" ? "TESTNET_" : "";

console.log(`\nSeidar automation (${NET}):
  router    ${router}
  guard     ${guard}
  strategy  ${strategy}
  receiver  ${receiver}
  account code hash ${accountHash}
total fees: ${xlm(spent)} XLM

Set on services/api (${NET} env):
  ${P}SEIDAR_GUARD=${guard}
  ${P}SEIDAR_STRATEGY=${strategy}
  ${P}SEIDAR_RECEIVER=${receiver}
  ${P}SEIDAR_ROUTER=${router}
  ${P}SEIDAR_ACCOUNT_WASM_HASH=${accountHash}
  ${P}SEIDAR_KEEPER=${cfg.keeper}
And the keeper process (one per network): ${P}KEEPER_SECRET=S... npm run keeper --workspace @seidar/api${NET === "testnet" ? " (with STELLAR_NETWORK=testnet)" : ""}
And the app: NEXT_PUBLIC_ENABLE_AUTOMATIONS=1`);
