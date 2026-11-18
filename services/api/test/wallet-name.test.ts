import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deterministicWalletName } from "../src/wallet-name.js";
import { usernameProblem } from "../src/profiles.js";

describe("deterministic wallet usernames", () => {
  it("produces valid Fomo-style handles that are deterministic and vary by nonce", () => {
    const a = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
    const b = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const n1 = deterministicWalletName(a);
    const n2 = deterministicWalletName(a);
    const n3 = deterministicWalletName(a, 1);
    const nb = deterministicWalletName(b);

    assert.equal(n1, n2);
    assert.notEqual(n1, n3);
    assert.notEqual(n1, nb);
    assert.match(n1, /^[A-Z][a-z]+[A-Z][a-z]+[A-Z][a-z]+$/);
    assert.equal(usernameProblem(n1), null);
    assert.equal(usernameProblem(n3), null);
    assert.equal(usernameProblem(nb), null);
  });
});
