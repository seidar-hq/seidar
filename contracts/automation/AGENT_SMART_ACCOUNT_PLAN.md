# Seidar Modular Smart Account & Agent Policy Plan

**Status:** Planned (not deployed to mainnet — live deployment is strictly manual and gated on explicit owner approval)  
**Target Network:** Stellar Mainnet (Soroban, `soroban-sdk = "28"`, OpenZeppelin `stellar-accounts` rev `33b665bc`)

---

## 1. Objective

Deploy a minimal, modular smart-account foundation for **Seidar Agents** first — without paying upfront for or shipping the monolithic automation suite — so that:

1. **Autonomous bounded execution:** An agent can hold funds in a user-owned Soroban smart account (`SeidarAccount`) and execute transactions on the user's behalf strictly within user-approved, on-chain guardrails enforced by a small `agent_policy` contract.
2. **User-signed arrangement:** Whenever a user prefers to sign transactions themselves (or an action falls outside the agent's policy), the agent still prepares, simulates, and arranges the exact transaction(s) for one-click wallet signing.
3. **Zero-migration extensibility:** Future automation modules (Limit/DCA swaps, Blend/XOXNO lending protection/boost/debt-switch, 7-DEX LP exit/auto-compound) plug into existing user smart accounts later as new OpenZeppelin context rules without redeploying or migrating user accounts.

---

## 2. Why This Architecture Works Piece-by-Piece

- **`SeidarAccount` (`contracts/automation/account`) is already modular.**  
  Built on OpenZeppelin `stellar-accounts`, Rule 0 is locked to the user's wallet (owner). It does **not** hardcode any guard, strategy, router, or keeper address. Every permission is added later via `add_context_rule`, each carrying its own signer and `policy: Address`.
- **Small single-purpose policies replace the 80 KB monolithic `seidar_guard.wasm`.**  
  Instead of deploying the full 80.4 KB `seidar_guard` + 41.7 KB `seidar_strategy` + `receiver` + `router` upfront (~241 XLM), we deploy only the smart account WASM plus a lean `agent_policy` contract (~10–15 KB).

---

## 3. Phased Contract Rollout & Cost Model

### Phase 1 — Agent Smart Account + Policy Guard (First Deploy)
- **Contracts:**
  - `seidar_account.wasm` (42.6 KB, already built & tested) — `~47.32 XLM` (`~$5.85`) one-time upload.
  - `agent_policy.wasm` (~10–15 KB, new OpenZeppelin `Policy` contract) — `~14–20 XLM` (`~$1.75–$2.50`) upload + `~0.01 XLM` instantiation.
- **Total initial deploy cost:** **`~61–67 XLM` (`~$7.60–$8.35`)**, which **already includes the first 120 days (~4 months) of Soroban storage rent**.
- **Ongoing renewal rent:** `~63–70 XLM` (`~$7.80–$8.65`) every ~100–120 days (`~$2/month`) via `extend-ttl.mjs`.
- **Per-user account deployment:** `~0.06 XLM` (`< $0.01`), paid by the user when creating their smart account; the user's ~1 KB account instance auto-extends on use.

### Phase 2+ — Plug-in Automation Modules (Later, Zero Migration)
Each module has its own small `(guard, strategy)` pair attached as a new OZ context rule on the user's existing `C...` smart account:
- **Module 1 (Swap Automations):** `swap_guard` + `swap_strategy` (Limit, OCO, Trailing SL, DCA).
- **Module 2 (Lending Automations):** `lending_guard` + `lending_strategy` + `receiver` (Blend & XOXNO Repay/Boost/Close/Switch/DebtSwitch — kept together so `band_of` conflict checks remain intact).
- **Module 3 (LP Automations):** `lp_guard` + `lp_strategy` (7-DEX LP Exit & Aqua Compound).

---

## 4. `agent_policy` Contract Design (Small Policy Guard)

Implements OpenZeppelin's `Policy` trait (`install`, `enforce`, `uninstall`) for an agent signer attached to a user's `SeidarAccount`:

| Guardrail | Enforcement in `enforce()` |
|---|---|
| **Session expiry** | Rejects any invocation past `expires_at` ledger timestamp/sequence. |
| **Allowlisted targets & functions** | Only permits calls to user-approved protocol contract IDs and function symbols (e.g., Soroswap/XOXNO routers, Blend/Precept/XOXNO lending, vaults, pools). Blocks arbitrary `token.transfer` to unknown recipients. |
| **Per-tx & rolling daily spend cap** | Tracks cumulative outflow per token (or USD-equivalent ceiling) within a 24h rolling window; rejects anything exceeding `max_per_tx` or `max_per_day`. |
| **Self-recipient / value retention** | Ensures swap outputs, vault shares, and lending withdrawals return to the user's smart account (`account`) — prevents draining funds to external addresses. |
| **Instant user revocation** | Owner (Rule 0) can revoke or pause the agent rule in a single transaction (`remove_context_rule`) or withdraw all funds at any time. |
| **No admin custody / no upgrade backdoor** | Stateless or per-account isolated policy storage; Seidar cannot bypass user limits. |

---

## 5. Dual Execution Modes for Seidar Agent

1. **Autonomous Mode (Smart Account + `agent_policy`):**
   - User deposits funds into their Seidar smart account (`C...`) and grants an agent session rule bounded by `agent_policy`.
   - Agent plans, simulates, signs with its scoped agent key, and submits transactions on the user's behalf within policy bounds.
2. **User-Signed Mode (Arrange & Sign Yourself):**
   - Works for **both** the user's main `G...` wallet and their `C...` smart account.
   - Agent researches, quotes, arranges multi-step routes/params, builds & simulates unsigned XDRs via Seidar's existing API builders (`/swap/build`, `/lending/build`, `/vaults/build`, `/dex/*/build`), and presents a clear review card for the user to sign in their own wallet.

---

## 6. API, DB & UI Wiring Plan

1. **Per-module config (`services/api/src/smart-account-tx.ts`):**
   - Replace the all-or-nothing `automationConfig().enabled` check with granular module flags:
     - `accountEnabled` (true as soon as `SEIDAR_ACCOUNT_WASM_HASH` is set)
     - `modules: { agentPolicy: boolean, swap: boolean, lending: boolean, lp: boolean }`
   - Expose this manifest on `GET /automation/config`.
2. **Agent capability discovery (`services/api/src/agent.ts`):**
   - Read the module manifest dynamically so the agent exposes **Arrange (User-Sign)** tools immediately and **Autonomous Execute** tools when `agentPolicy` is enabled and the user has an active on-chain OZ context rule (`get_context_rule`).
   - Record deployed smart accounts and session metadata in `smart_accounts` / `session_grants` (keeping Postgres `runSchema` and D1 `SQLITE_SCHEMA` in `services/api/src/db.ts` in sync).
3. **UI (`apps/app`):**
   - Agent chat panel supports both:
     - **Sign-myself** transaction cards (one-click `TxDialog` signing)
     - **Smart Account setup & policy drawer** (deploy smart account, fund/withdraw, configure daily cap / expiry / allowed protocols, revoke session).

---

## 7. Pre-Deploy Checklist (When Ready for Mainnet)

- [ ] Implement `contracts/automation/agent-policy` crate and add to `contracts/Cargo.toml`.
- [ ] Write unit + mainnet-fork adversarial tests (spend cap overflow, expiry, unauthorized target, recipient hijack, revocation).
- [ ] Run `stellar contract build --package seidar-agent-policy` and simulate mainnet deploy cost.
- [ ] Wire granular `automationConfig()` in `services/api/src/smart-account-tx.ts`.
- [ ] Wire Agent dual-mode tool execution (User-Sign + Autonomous Policy) in `services/api/src/agent.ts`.
- [ ] Obtain explicit owner approval before running any mainnet deploy script.
