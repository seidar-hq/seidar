import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeSwappedBurnUnits } from "../src/cctp.js";

describe("cctp swap+burn unit conversion", () => {
  it("floors 7-decimal Stellar delta units to CCTP 6-decimal multiples", () => {
    assert.equal(computeSwappedBurnUnits(123_456_789n), 123_456_780n);
    assert.equal(computeSwappedBurnUnits(10_000_000n), 10_000_000n);
    assert.equal(computeSwappedBurnUnits(15n), 10n);
  });

  it("returns 0n for dust below 10 stroops, zero, or negative deltas", () => {
    assert.equal(computeSwappedBurnUnits(9n), 0n);
    assert.equal(computeSwappedBurnUnits(0n), 0n);
    assert.equal(computeSwappedBurnUnits(-500n), 0n);
  });
});
