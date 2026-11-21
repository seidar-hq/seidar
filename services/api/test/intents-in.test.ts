import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { friendlyInQuoteError } from "../src/intents-in.js";

describe("friendlyInQuoteError", () => {
  it("converts raw 1Click trustline errors without exposing blockchain or nep245 asset IDs", () => {
    const raw =
      "Destination address does not have a trustline for this asset. Blockchain: stellar:pubnet Asset ID: nep245:v2_1.omni.hot.tg:1100_111bzQBB65GxAPAVoxqmMcg";
    const msg = friendlyInQuoteError(raw, "USDC");
    assert.equal(msg, "Your wallet needs a USDC trustline before USDC can arrive.");
    assert.ok(!msg.includes("Blockchain:"));
    assert.ok(!msg.includes("nep245:"));
  });

  it("explains solver liquidity errors concisely", () => {
    assert.match(friendlyInQuoteError("No liquidity available", "XLM"), /No liquidity available/i);
  });

  it("handles below-minimum amount errors", () => {
    assert.equal(friendlyInQuoteError("Amount is too low for route", "USDC"), "Amount is below the minimum for this route.");
  });

  it("strips Blockchain, Asset ID, and nep245 metadata from unknown errors", () => {
    const msg = friendlyInQuoteError("Route failed Blockchain: stellar:pubnet Asset ID: nep245:foo_bar", "USDC");
    assert.equal(msg, "Route failed");
  });
});
