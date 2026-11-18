import * as sdk from "@stellar/stellar-sdk";
import { sorobanView } from "../src/rpc.js";
import { TESTNET } from "../src/net.js";
const a = (x: string) => sdk.Address.fromString(x).toScVal();
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const USDC = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
const pair = String(await sorobanView(TESTNET.soroswapRouter, "router_pair_for", [a(XLM), a(USDC)]));
const r = (await sorobanView(pair, "get_reserves")) as bigint[];
const t0 = String(await sorobanView(pair, "token_0"));
console.log("pair", pair, "token0", t0 === XLM ? "XLM" : "USDC", "reserves", r.map((x) => Number(x) / 1e7));
const list = (await sorobanView(TESTNET.blendPool, "get_reserve_list")) as string[];
for (const asset of list) {
  const res = (await sorobanView(TESTNET.blendPool, "get_reserve", [a(asset)])) as { data: { b_supply: bigint; d_supply: bigint; b_rate: bigint; d_rate: bigint }; config: { c_factor: number; l_factor: number; decimals: number } };
  const sym = String(await sorobanView(asset, "symbol").catch(() => "?"));
  const supplied = (Number(res.data.b_supply) * Number(res.data.b_rate)) / 1e12 / 10 ** res.config.decimals;
  const borrowed = (Number(res.data.d_supply) * Number(res.data.d_rate)) / 1e12 / 10 ** res.config.decimals;
  const pairOf = await sorobanView(TESTNET.soroswapRouter, "router_pair_for", [a(XLM), a(asset)]).catch(() => null);
  let pr = "";
  try { const rr = (await sorobanView(String(pairOf), "get_reserves")) as bigint[]; pr = rr.map((x) => (Number(x) / 1e7).toFixed(2)).join("/"); } catch { pr = "no pair"; }
  console.log(sym, asset, "supplied", supplied.toFixed(2), "borrowed", borrowed.toFixed(2), "cf", res.config.c_factor / 1e7, "lf", res.config.l_factor / 1e7, "xlm-pair", pr);
}
const cfg = (await sorobanView(TESTNET.blendPool, "get_config")) as { oracle: string; status: number };
console.log("pool status", cfg.status, "oracle", cfg.oracle);
