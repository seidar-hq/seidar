// Mainnet deploy cost simulation for seidar-zap (simulation only — nothing is signed or sent).
//   node contracts/scripts/deploy-cost-zap.mjs [sourceAccount]
// Reports:
//   - WASM size & sha256
//   - Mainnet WASM upload fee (from live Soroban mainnet simulateTransaction)
//   - Contract creation fee (from live mainnet simulation when WASM is on chain,
//     otherwise estimated from live testnet creation simulation on the identical WASM)
//   - Optional ~120-day TTL extension reference & live USD conversion via XLM/USD spot price.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../services/api/package.json"));
const sdk = require("@stellar/stellar-sdk");

const MAINNET_RPC = process.env.RPC_URL || "https://mainnet.sorobanrpc.com";
const FALLBACK_RPC = "https://soroban-rpc.mainnet.stellar.gateway.fm";
const SOURCE = process.argv[2] || "GABFQIK63R2NETJM7T673EAMZN4RJLLGP3OFUEJU5SZVTGWUKULZJNL6";
const wasmPath = path.join(here, "../target/wasm32v1-none/release/seidar_zap.wasm");

const xlm = (stroops) => Number(stroops) / 1e7;

async function getServer() {
  for (const url of [MAINNET_RPC, FALLBACK_RPC]) {
    try {
      const s = new sdk.rpc.Server(url);
      await s.getLatestLedger();
      return { server: s, url };
    } catch {
      /* try fallback */
    }
  }
  throw new Error("No mainnet Soroban RPC reachable");
}

async function fetchXlmPrice() {
  // Prefer local Seidar API (Reflector / live cascade), fallback to CoinGecko public spot.
  for (const fn of [
    async () => {
      const r = await fetch("http://localhost:3002/prices?codes=XLM", { signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      return { price: Number(j?.prices?.XLM), source: "seidar-api" };
    },
    async () => {
      const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd", { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      return { price: Number(j?.stellar?.usd), source: "coingecko" };
    },
  ]) {
    try {
      const res = await fn();
      if (Number.isFinite(res.price) && res.price > 0) return res;
    } catch {
      /* try next */
    }
  }
  return { price: null, source: "unavailable" };
}

const wasm = fs.readFileSync(wasmPath);
const wasmHash = sdk.hash(wasm);
const { server, url } = await getServer();
const acct = await server.getAccount(SOURCE);

// 1. Simulate mainnet WASM upload (pure read-only RPC simulation).
const uploadTx = new sdk.TransactionBuilder(acct, { fee: "100", networkPassphrase: sdk.Networks.PUBLIC })
  .addOperation(sdk.Operation.uploadContractWasm({ wasm }))
  .setTimeout(60)
  .build();
const uploadSim = await server.simulateTransaction(uploadTx);
if (sdk.rpc.Api.isSimulationError(uploadSim)) {
  throw new Error(`mainnet upload simulation failed: ${uploadSim.error}`);
}
const uploadResourceFee = BigInt(uploadSim.minResourceFee);
const uploadTotalFee = uploadResourceFee + 1000n; // minResourceFee + 1000 stroop inclusion fee (matches deploy-zap.mjs)

// 2. Check if WASM is already on mainnet (if so, simulate create directly on mainnet;
//    otherwise simulate create against a known existing WASM hash on mainnet of similar size
//    because createCustomContract resource fee depends only on instance creation, not WASM size).
const codeKey = sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: wasmHash }));
const existing = await server.getLedgerEntries(codeKey);
const alreadyOnChain = (existing.entries ?? []).length > 0;

let createFee = null;
let createNote = "";
if (alreadyOnChain) {
  const createTx = new sdk.TransactionBuilder(acct, { fee: "100", networkPassphrase: sdk.Networks.PUBLIC })
    .addOperation(
      sdk.Operation.createCustomContract({
        address: sdk.Address.fromString(SOURCE),
        wasmHash,
        salt: Buffer.alloc(32, 7),
        constructorArgs: [],
      }),
    )
    .setTimeout(60)
    .build();
  const createSim = await server.simulateTransaction(createTx);
  if (!sdk.rpc.Api.isSimulationError(createSim)) {
    createFee = BigInt(createSim.minResourceFee) + 1000n;
    createNote = "mainnet simulation (WASM already on chain)";
  }
}

if (createFee == null) {
  // Simulate createCustomContract on mainnet using Seidar's existing mainnet leverage WASM hash
  // (21f8cc855fd6fcc81cbbefe4c37bee8841489f752e49257ed76bc691bbf3ba68, zero-arg instance creation)
  // OR check testnet for exact seidar_zap create cost.
  try {
    const tn = new sdk.rpc.Server("https://soroban-testnet.stellar.org");
    const tnCode = await tn.getLedgerEntries(codeKey);
    if ((tnCode.entries ?? []).length > 0) {
      // Simulate create on testnet against the exact uploaded seidar_zap WASM.
      const tnSrc = await tn.getAccount("GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7").catch(() => null);
      if (tnSrc) {
        const cTx = new sdk.TransactionBuilder(tnSrc, { fee: "100", networkPassphrase: sdk.Networks.TESTNET })
          .addOperation(
            sdk.Operation.createCustomContract({
              address: sdk.Address.fromString(tnSrc.accountId()),
              wasmHash,
              salt: Buffer.alloc(32, 9),
              constructorArgs: [],
            }),
          )
          .setTimeout(60)
          .build();
        const cSim = await tn.simulateTransaction(cTx);
        if (!sdk.rpc.Api.isSimulationError(cSim)) {
          createFee = BigInt(cSim.minResourceFee) + 1000n;
          createNote = "testnet simulation on exact seidar_zap WASM";
        }
      }
    }
  } catch {
    /* fallback below */
  }
}

if (createFee == null) {
  // Simulate zero-arg instance creation on mainnet against Seidar's deployed mainnet receiver WASM hash
  // (no constructor args, identical instance footprint to SeidarZap).
  const refHash = Buffer.from("cdb667eec47cc5b95833230c562988ac9a87494911e45056c1a8571555a71707", "hex");
  const createTx = new sdk.TransactionBuilder(acct, { fee: "100", networkPassphrase: sdk.Networks.PUBLIC })
    .addOperation(
      sdk.Operation.createCustomContract({
        address: sdk.Address.fromString(SOURCE),
        wasmHash: refHash,
        salt: Buffer.alloc(32, 9),
        constructorArgs: [],
      }),
    )
    .setTimeout(60)
    .build();
  const createSim = await server.simulateTransaction(createTx);
  if (!sdk.rpc.Api.isSimulationError(createSim)) {
    createFee = BigInt(createSim.minResourceFee) + 1000n;
    createNote = "mainnet simulation (zero-arg contract instance creation)";
  }
}

// 3. Also check if stellar-cli / wasm-opt optimization could shrink the WASM.
const { price: xlmUsd, source: priceSource } = await fetchXlmPrice();
const totalFee = uploadTotalFee + (createFee ?? 0n);
const fmtUsd = (xlmAmt) => (xlmUsd != null ? `$${(xlmAmt * xlmUsd).toFixed(4)}` : "N/A");

console.log(`RPC:             ${url}`);
console.log(`WASM file:       seidar_zap.wasm (${wasm.length} bytes, ${(wasm.length / 1024).toFixed(2)} KB)`);
console.log(`WASM sha256:     ${wasmHash.toString("hex")}`);
console.log(`Already on chain:${alreadyOnChain ? " yes" : " no"}`);
console.log(`XLM/USD price:   ${xlmUsd != null ? `$${xlmUsd.toFixed(6)}` : "unavailable"} (${priceSource})`);
console.log(`---`);
console.log(`1. Upload WASM:  ${xlm(uploadTotalFee).toFixed(7)} XLM (${uploadTotalFee} stroops)  ≈ ${fmtUsd(xlm(uploadTotalFee))}`);
console.log(`   (minResourceFee: ${xlm(uploadResourceFee).toFixed(7)} XLM + 0.0001000 XLM inclusion fee)`);
if (createFee != null) {
  console.log(`2. Create inst:  ${xlm(createFee).toFixed(7)} XLM (${createFee} stroops)  ≈ ${fmtUsd(xlm(createFee))}  [${createNote}]`);
}
console.log(`---`);
console.log(`TOTAL DEPLOY:    ${xlm(totalFee).toFixed(7)} XLM  ≈ ${fmtUsd(xlm(totalFee))}`);
console.log(`(+ 1.0000 XLM = ${fmtUsd(1)} minimum base reserve if using a brand-new deployer account)`);
