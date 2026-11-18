import { describe, it } from "node:test";
import assert from "node:assert/strict";
import app from "../src/index.js";
import { classifyActivityOp } from "../src/activity.js";
import { formatTradeAlert, isNewerOpId } from "../src/follow-alerts.js";

const G1 = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const G2 = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_ISSUER = G2;

describe("follow trade alerts", () => {
  it("orders Horizon operation ids numerically", () => {
    assert.equal(isNewerOpId("100", "99"), true);
    assert.equal(isNewerOpId("99", "100"), false);
    assert.equal(isNewerOpId("100", "100"), false);
    assert.equal(isNewerOpId("100", ""), true);
    assert.equal(isNewerOpId("", "100"), false);
  });

  it("formats Stellar DEX swap alerts and ignores non-trades", async () => {
    const swapItem = await classifyActivityOp(
      {
        id: "25001",
        paging_token: "25001",
        type: "path_payment_strict_send",
        created_at: "2026-11-16T12:00:00Z",
        transaction_hash: "abc",
        transaction_successful: true,
        source_account: G1,
        from: G1,
        to: G1,
        source_asset_type: "native",
        source_amount: "100.0000000",
        asset_type: "credit_alphanum4",
        asset_code: "USDC",
        asset_issuer: USDC_ISSUER,
        amount: "13.7500000",
      },
      G1,
    );
    assert.ok(swapItem);
    assert.equal(formatTradeAlert(swapItem, "alice"), "alice traded: Swap 100 XLM → 13.75 USDC on Stellar DEX");

    const sendItem = await classifyActivityOp(
      {
        id: "25002",
        paging_token: "25002",
        type: "payment",
        created_at: "2026-11-16T12:01:00Z",
        transaction_hash: "def",
        transaction_successful: true,
        source_account: G1,
        from: G1,
        to: G2,
        asset_type: "native",
        amount: "50",
      },
      G1,
    );
    assert.ok(sendItem);
    assert.equal(formatTradeAlert(sendItem, "alice"), null);
  });

  it("formats Zenex perps trades and skips failed or cancelled ops", () => {
    assert.equal(
      formatTradeAlert(
        {
          id: "25003",
          at: "2026-11-16T12:02:00Z",
          hash: "ghi",
          ok: true,
          kind: "position",
          action: "Perps order",
          protocol: "Zenex",
          counterparty: "CDOF5KRURJ7RRBPORHYSSKT727X3IBNF3LGOFHZND4HBTS5FRUZRJEZT",
          legs: [{ code: "USDC", issuer: USDC_ISSUER, amount: 250, dir: "out" }],
          feeXlm: null,
        },
        "alice",
      ),
      "alice traded: Perps order (250 USDC) on Zenex",
    );

    assert.equal(
      formatTradeAlert(
        {
          id: "25004",
          at: "2026-11-16T12:03:00Z",
          hash: "jkl",
          ok: false,
          kind: "swap",
          action: "Swap",
          protocol: "Soroswap",
          counterparty: null,
          legs: [],
          feeXlm: null,
        },
        "alice",
      ),
      null,
    );

    assert.equal(
      formatTradeAlert(
        {
          id: "25005",
          at: "2026-11-16T12:04:00Z",
          hash: "mno",
          ok: true,
          kind: "position",
          action: "Cancel perps order",
          protocol: "Zenex",
          counterparty: null,
          legs: [],
          feeXlm: null,
        },
        "alice",
      ),
      null,
    );
  });

  it("validates PUT /follow/notify inputs and requires auth", async () => {
    const badAddr = await app.request("/follow/notify?address=bogus", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: G2, notify: true }),
    });
    assert.equal(badAddr.status, 400);

    const selfFollow = await app.request(`/follow/notify?address=${G1}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: G1, notify: true }),
    });
    assert.equal(selfFollow.status, 400);

    const unauth = await app.request(`/follow/notify?address=${G1}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: G2, notify: true }),
    });
    assert.equal(unauth.status, 401);
  });
});
