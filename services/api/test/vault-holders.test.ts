import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { replayVaultHolders } from "../src/vault-holders.js";

const G1 = "GCKEHPAZCAIERF775J6O4U3HUWIT2FVFODQECWIXEZQJ2QQX63AHTZ2Q";
const G2 = "GCAIBLIFVVHTNWFIYF6FPMOSPNAIHB7BZPFA6HI5F56WT57XAGA7OBDA";
const G3 = "GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ";
const C1 = "CCL3WITWFFXIHV2I52ECV5DPIEOFSTU3PBPR53ILPLF2IP5KHECXRUTY";

describe("replayVaultHolders", () => {
  it("replays ERC-4626 share vaults and ranks holders descending", () => {
    const out = replayVaultHolders([
      { topic_0: "deposit", topics: [G1, G1], data: "{assets: 100, shares: 1000}", close_time: "2026-12-20T00:00:00Z" },
      { topic_0: "deposit", topics: [G2, G2], data: "{assets: 300, shares: 3000}", close_time: "2026-12-21T00:00:00Z" },
      { topic_0: "transfer", topics: [G2, C1], data: "{amount: 500}", close_time: "2026-12-22T00:00:00Z" },
      { topic_0: "withdraw", topics: [G1, G1], data: "{assets: 100, shares: 1000}", close_time: "2026-12-23T00:00:00Z" },
    ]);
    assert.equal(out.mode, "erc4626");
    assert.equal(out.total, 3000n);
    assert.equal(out.holders.length, 2);
    assert.equal(out.holders[0].address, G2);
    assert.equal(out.holders[0].rawBalance, 2500n);
    assert.equal(out.holders[0].txCount, 2);
    assert.equal(out.holders[1].address, C1);
    assert.equal(out.holders[1].rawBalance, 500n);
  });

  it("replays Sentora principal deposit vaults", () => {
    const out = replayVaultHolders([
      { topic_0: "DEPOSIT", topics: ["create"], data: `{amount: 5000, owner: ${G1}}`, close_time: "2026-12-20T10:00:00Z" },
      { topic_0: "DEPOSIT", topics: ["create"], data: `{amount: 2000, owner: ${G2}}`, close_time: "2026-12-21T10:00:00Z" },
      { topic_0: "WITHDRAW", topics: ["total"], data: `{amount: 5000, owner: ${G1}}`, close_time: "2026-12-22T10:00:00Z" },
    ]);
    assert.equal(out.mode, "principal");
    assert.equal(out.total, 2000n);
    assert.equal(out.holders.length, 1);
    assert.equal(out.holders[0].address, G2);
    assert.equal(out.holders[0].rawBalance, 2000n);
  });

  it("replays DeFindex SEP-41 mint/burn/transfer share events", () => {
    const out = replayVaultHolders([
      { topic_0: "mint", topics: [C1, G1], data: "100000000", close_time: "2026-12-20T00:00:00Z" },
      { topic_0: "mint", topics: [C1, G2], data: "250000000", close_time: "2026-12-21T00:00:00Z" },
      { topic_0: "burn", topics: [G1], data: "40000000", close_time: "2026-12-22T00:00:00Z" },
      { topic_0: "transfer", topics: [G2, G3], data: "50000000", close_time: "2026-12-23T00:00:00Z" },
    ]);
    assert.equal(out.mode, "sep41");
    assert.equal(out.total, 310000000n);
    assert.equal(out.holders.length, 3);
    assert.equal(out.holders[0].address, G2);
    assert.equal(out.holders[0].rawBalance, 200000000n);
    assert.equal(out.holders[1].address, G1);
    assert.equal(out.holders[1].rawBalance, 60000000n);
    assert.equal(out.holders[2].address, G3);
    assert.equal(out.holders[2].rawBalance, 50000000n);
  });
});
