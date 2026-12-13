// Deploy seidar-zap (atomic swap + vault/pool/perps action).
//
//   testnet (free, friendbot-funded throwaway key):
//     node contracts/scripts/deploy-zap.mjs testnet
//   mainnet (the owner's funded key; only when the owner says we are ready):
//     DEPLOYER_SECRET=S... node contracts/scripts/deploy-zap.mjs mainnet
//
// Build first: stellar contract build --package seidar-zap
// Steps: upload the zap WASM (skipped when already on chain), create the contract.
// Prints the fee of every step and the contract address to set as ZAP_CONTRACT
// on the API and NEXT_PUBLIC_ZAP_CONTRACT in the app.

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
  },
  testnet: {
    rpc: "https://soroban-testnet.stellar.org",
    passphrase: sdk.Networks.TESTNET,
  },
}[NET];

const server = new sdk.rpc.Server(cfg.rpc);
const wasmDir = path.join(here, "../target/wasm32v1-none/release");
const xlm = (s) => (Number(s) / 1e7).toFixed(4);

let kp;
if (NET === "mainnet") {
  if (!process.env.DEPLOYER_SECRET) throw new Error("DEPLOYER_SECRET (S...) required for mainnet");
  kp = sdk.Keypair.fromSecret(process.env.DEPLOYER_SECRET);
} else {
  kp = sdk.Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}
console.log(`${NET} deployer ${kp.publicKey()}`);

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
  console.log(`  ✓ ${label}: fee ${xlm(fee)} XLM  tx ${sent.hash}`);
  return res;
}

const hash = (w) => sdk.hash(w);
async function onChain(wasm) {
  const key = sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: hash(wasm) }));
  const r = await server.getLedgerEntries(key);
  return (r.entries ?? []).length > 0;
}

const zapWasm = fs.readFileSync(path.join(wasmDir, "seidar_zap.wasm"));
console.log(`zap wasm ${hash(zapWasm).toString("hex")} (${zapWasm.length} B)`);
if (await onChain(zapWasm)) console.log("  = upload: already on chain, skipped");
else await run("upload zap", sdk.Operation.uploadContractWasm({ wasm: zapWasm }));

const created = await run(
  "create zap",
  sdk.Operation.createCustomContract({
    address: sdk.Address.fromString(kp.publicKey()),
    wasmHash: hash(zapWasm),
    salt: Buffer.alloc(32, 1),
    constructorArgs: [],
  }),
);
const contract = sdk.Address.fromScVal(created.returnValue).toString();
console.log(`\nseidar-zap: ${contract}`);
console.log(`API ZAP_CONTRACT=${contract}  app NEXT_PUBLIC_ZAP_CONTRACT=${contract}`);
console.log(`total fees: ${xlm(spent)} XLM`);
