// Keeper process entry: `npm run keeper --workspace @seidar/api`.
// One process per network: STELLAR_NETWORK=testnet runs the testnet keeper
// (TESTNET_KEEPER_SECRET, testnet automation rows only); mainnet reads KEEPER_SECRET.
// Needs the key whose public part is SEIDAR_KEEPER (TESTNET_SEIDAR_KEEPER) and the SEIDAR_*
// automation addresses; polls every KEEPER_POLL_MS (default 30s). Run ONE keeper per network:
// the guard's cooldowns and one-shot marks keep a second one from double-acting, but two would
// race each other into failed (fee-paying) transactions.

import { automationConfig } from "./smart-account-tx.js";
import { keeperTick } from "./keeper.js";
import { netEnv, network } from "./net.js";

/** The keeper secret for this network, checked against the configured keeper key. Never logged. */
export async function keeperSecret(): Promise<string> {
  // No fallback across networks: a testnet keeper never holds the mainnet key.
  const secret = netEnv("KEEPER_SECRET");
  const cfg = automationConfig();
  if (!secret || !cfg.enabled) throw new Error("KEEPER_SECRET and the SEIDAR_* automation addresses for this network are required");
  const sdk = await import("@stellar/stellar-sdk");
  let pub: string;
  try {
    pub = sdk.Keypair.fromSecret(secret).publicKey();
  } catch {
    throw new Error("KEEPER_SECRET is not a valid Stellar secret key");
  }
  if (pub !== cfg.keeper) throw new Error(`KEEPER_SECRET is not the key of SEIDAR_KEEPER (${cfg.keeper})`);
  return secret;
}

async function main() {
  let secret: string;
  try {
    secret = await keeperSecret();
  } catch (e) {
    console.error(`[keeper] ${e instanceof Error ? e.message : e}; exiting.`);
    process.exit(1);
  }
  const every = Number(process.env.KEEPER_POLL_MS) || 30_000;
  console.log(`[keeper] ${network()}: watching automations every ${every / 1000}s as ${automationConfig().keeper}`);
  let busy = false;
  async function loop() {
    if (busy) return;
    busy = true;
    try {
      const n = await keeperTick(secret);
      if (process.env.KEEPER_VERBOSE) console.log(`[keeper] checked ${n}`);
    } catch (e) {
      console.error("[keeper] tick failed:", e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  }
  setInterval(loop, every);
  loop();
}

if (process.argv[1] && /keeper-main\.(ts|js)$/.test(process.argv[1])) main();
