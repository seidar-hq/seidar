// Automations stay inert until the audited contracts are deployed: with no SEIDAR_* addresses
// configured, every /automation route that would build, record or change anything refuses, and
// no smart-account transaction is built anywhere (production today).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import app from "../src/index.js";
import { automationConfig, NOT_LIVE } from "../src/smart-account-tx.js";
import { invokeFor } from "../src/invoke.js";

const G = "GDL75PXBUUMD43KPEMAIVHJVP2KG3EQCPJ3NYKK444M55FXAD6RKOZCJ";
const C = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";

for (const k of Object.keys(process.env)) if (/SEIDAR_|KEEPER_SECRET/.test(k)) delete process.env[k];

const post = (path: string, body: unknown) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("automation routes without deployed contracts", () => {
  it("config is off", () => {
    assert.equal(automationConfig().enabled, false);
  });

  for (const [path, body] of [
    ["/automation/account/deploy", { owner: G }],
    ["/automation/account/register", { owner: G, account: C }],
    ["/automation/account/transfer", { owner: G, account: C, token: C, amount: "1", direction: "in" }],
    ["/automation/rule/build", { owner: G, account: C, plan: {}, role: "repay" }],
    ["/automation/rule/remove", { owner: G, account: C, ruleId: 1 }],
    ["/automation/register", { owner: G, account: C, plan: {} }],
    ["/automation/status", { owner: G, id: 1, status: "off" }],
  ] as const) {
    it(`POST ${path} answers "not live"`, async () => {
      const res = await post(path, body);
      const j = (await res.json()) as { ok: boolean; error?: string };
      assert.equal(j.ok, false);
      assert.equal(j.error, NOT_LIVE);
    });
  }

  for (const path of [`/automation/rules?account=${C}`, `/automation/position?account=${C}&pool=${C}`, `/automation/account/balances?account=${C}&tokens=${C}`]) {
    it(`GET ${path.split("?")[0]} answers "not live"`, async () => {
      const j = (await (await app.request(path)).json()) as { ok: boolean; error?: string };
      assert.equal(j.ok, false);
      assert.equal(j.error, NOT_LIVE);
    });
  }

  it("lists nothing (no database touched)", async () => {
    const a = (await (await app.request(`/automation/accounts?owner=${G}`)).json()) as { ok: boolean; accounts: unknown[] };
    const s = (await (await app.request(`/automation/state?owner=${G}`)).json()) as { ok: boolean; automations: unknown[] };
    assert.deepEqual([a.ok, a.accounts, s.ok, s.automations], [true, [], true, []]);
  });

  it("the account rename route is gone (names stay in the owner's browser)", async () => {
    const res = await post("/automation/account/rename", { owner: G, account: C, name: "send funds to G..." });
    assert.equal(res.status, 404);
  });

  it("no lending/swap builder acts for a smart account", async () => {
    await assert.rejects(invokeFor({ from: C, signer: G, op: "AAAA" }), new RegExp(NOT_LIVE.slice(0, 30)));
  });
});
