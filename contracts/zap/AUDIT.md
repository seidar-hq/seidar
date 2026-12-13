# `seidar-zap` (`SeidarZap`) — Deep Security Audit Report (2026-12-13)

- **Scope:** `contracts/zap/src/lib.rs` (780 LOC), `contracts/zap/src/tests.rs` (21 unit tests), `contracts/zap/Cargo.toml`, `contracts/Cargo.toml`, `contracts/scripts/deploy-zap.mjs`.
- **Functions audited:**
  - Vaults: `zap_vault_deposit`, `zap_vault_withdraw` (`VaultKind::Erc4626`, `VaultKind::Defindex`, `VaultKind::SentoraDeposit`)
  - Pools: `zap_pool_deposit`, `zap_pool_withdraw`
  - Perps (Zenex v4): `zap_zenex_open`
- **Cross-checked against live protocol integrations in `services/api/src/`:** `vaults.ts`, `sentora.ts`, `dex-liquidity.ts`, `aqua-cl.ts`, `sushi-cl.ts`, `zenex.ts`.
- **Verification:** 7 proof-of-concept exploit & regression tests added in `contracts/zap/src/audit_tests.rs` (including strict real Soroban host auth tests without `mock_all_auths` on `SeidarZap`); all **28/28** tests pass under `cargo test -p seidar-zap`.

---

## 1. Executive Summary & Mainnet Readiness Verdict

**ALL AUDIT FINDINGS RESOLVED (RE-AUDITED 2026-12-13) — READY FOR TESTNET SOAK & MAINNET DEPLOY UPON OWNER APPROVAL.**

The initial audit of `SeidarZap` identified **2 Critical**, **3 High**, **2 Medium**, and **2 Low/Informational** findings. **All findings (Z-01 through Z-09) have now been patched in `contracts/zap/src/lib.rs`**, every PoC test in `contracts/zap/src/audit_tests.rs` was converted into an adversarial regression test asserting the attack is refused or the bug is fixed, and **31/31 tests pass** under `cargo test -p seidar-zap`.

| Area | Pre-Patch | Post-Patch Verdict | Summary of Remediation |
|---|---|---|---|
| **Pools (`zap_pool_deposit`, `zap_pool_withdraw`)** | BLOCK | **PASS** | **Z-01** fixed via real balance-delta refund accounting + post-call stray-balance invariants; **Z-02** fixed via strict function-name allowlists + recursive `args_contain_addr` blocking `me` in user-direct args; **Z-03 & Z-04** fixed by user-direct `zap_pool_withdraw` (all pool legs land in `user`'s wallet, 0 trapped tokens, works across all 6 DEXs) + user-direct `zap_pool_deposit` mode for Aquarius CLMM; **Z-06** fixed via strict `share_token`/`min_shares` pairing & `swap.contract` exclusion. |
| **Vaults (`zap_vault_deposit`, `zap_vault_withdraw`)** | HOLD | **PASS** | **Z-02** fixed via `is_allowed_swap_fn` in `run_swap`; **Z-08** fixed (`Option<String>::None` for Sentora referrer). Residual design note: `VaultKind::Defindex` targets single-asset DeFindex vaults; ERC-4626/DeFindex vaults must pull exact `received` on `deposit` (verified on OpenZeppelin ERC-4626 and single-asset DeFindex). |
| **Perps (`zap_zenex_open`)** | HOLD | **PASS** | **Z-02** fixed via `is_allowed_swap_fn`; **Z-07** fixed (Market `price_bound > 0`, Market `trigger_price == 0`, unique TP/SL exit kinds, and post-order `collateral.balance(&user) >= user_col_before` self-funding invariant). |

---

## 2. Findings Summary

| ID | Severity | Location | Title | PoC Test |
|---|---|---|---|---|
| **Z-01** | **Critical** | `lib.rs:562-609` | `zap_pool_deposit` computes refunds from pre-authorized `PoolPull` sums instead of balance deltas, permanently stranding unpulled/refunded user tokens | `poc_z01_pool_deposit_traps_unpulled_and_refunded_tokens` |
| **Z-02** | **Critical** | `lib.rs:163-189, 243, 599, 653` | Soroban direct-invoker authority bypass lets any attacker drain any third token held by `SeidarZap` or pre-plant `i128::MAX` `approve` allowances on Day 1 | `poc_z02_real_auth_pool_deposit_drains_any_third_token_via_direct_invoker`, `poc_z02_real_auth_pool_deposit_plants_infinite_allowance_on_zap`, `poc_z02_real_auth_swap_call_in_vault_zap_also_drains_third_token` |
| **Z-03** | **High** | `lib.rs:651-673` | `zap_pool_withdraw` permanently traps the second withdrawn token on every 2-asset AMM pool withdrawal | `poc_z03_pool_withdraw_traps_second_pool_token_in_zap` |
| **Z-04** | **High** | `lib.rs:532-673` | Real-protocol incompatibility: `zap_pool_withdraw` cannot atomically withdraw from Aquarius, Soroswap, Phoenix, or Comet; `zap_pool_deposit` strands Aquarius CLMM positions under `SeidarZap` | Code & ABI comparison vs `dex-liquidity.ts` / `aqua-cl.ts` / `sushi-cl.ts` |
| **Z-05** | **High** | `lib.rs:321, 356-363` | Exact-amount `auth_single_transfer` reverts if an ERC-4626/DeFindex vault pulls `< received`; DeFindex deposit/withdraw hardcoded to 1-asset `Vec` | Code & Soroban host auth analysis |
| **Z-06** | **Medium** | `lib.rs:548-556, 611-623` | `zap_pool_deposit` allows `min_shares == 0` when `share_token` is `Some`, ignores `min_shares > 0` when `share_token` is `None`, and omits `share_token == swap.contract` check | `poc_z06_pool_deposit_allows_zero_min_shares_and_ignores_min_shares_when_none` |
| **Z-07** | **Medium** | `lib.rs:694-775` | `zap_zenex_open` permits `price_bound == 0` on Market orders, negative `trigger_price`, duplicate TP/SL exit kinds, and understated `exec_fee_total` draining pre-existing wallet USDC | `poc_z07_zenex_open_validation_gaps_and_preexisting_balance_drain` |
| **Z-08** | **Low** | `lib.rs:100, 399` | Sentora `deposit` referrer typed as `Option<Address>` instead of `Option<String>` (works only while `None` because both encode to `ScVal::Void`) | Verified vs `sentora.ts:327` & live Stellar Index events |
| **Z-09** | **Info** | `lib.rs` (all) | No Soroban events emitted; `Pull.to == me` not rejected; no `version()` view | Code review |

---

## 3. Detailed Findings

### [Z-01] Critical — `zap_pool_deposit` Permanently Traps Unpulled or Refunded User Tokens

- **Location:** `contracts/zap/src/lib.rs:562-609`
- **Description:**
  Unlike `run_swap` (`lib.rs:253-262`) and `zap_vault_deposit` (`lib.rs:318-348`), `zap_pool_deposit` never measures `token_in` or `token_out` balances before and after invoking `pool.contract`. Instead, it subtracts the *pre-authorized* sums `pulled_in` / `pulled_out` from `unspent` / `received`:
  ```rust
  e.authorize_as_current_contract(auths);
  e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());

  // Refund everything brought in that the pool did not pull.
  let refund_in = unspent - pulled_in;   // BUG: uses authorized cap, not actual balance delta!
  let refund_out = received - pulled_out; // BUG: uses authorized cap, not actual balance delta!
  ```
- **Exploit / Failure Scenario:**
  Every real Stellar AMM (`Soroswap add_liquidity`, `Aquarius deposit / deposit_position`, `Phoenix provide_liquidity`, `Comet join_pool`, `Sushi V3 mint`) computes optimal deposit amounts at execution time from the live reserve ratio or tick price. Whenever the pool pulls less than the authorized desired amount — or pulls `desired` and refunds the excess to `caller = SeidarZap` — `SeidarZap` computes `refund = 0` and **permanently strands the user's unused tokens inside `SeidarZap`** (where any attacker can subsequently steal them via **Z-02**). Furthermore, `zap_pool_deposit` omits the `after >= before - max_allowed` stray-balance invariant check enforced in `run_swap` and `zap_vault_deposit`.
- **Proof of Concept:** `audit_tests::poc_z01_pool_deposit_traps_unpulled_and_refunded_tokens` (passes: 10 XLM + 30 USDC stranded in `SeidarZap`, user refunded 0).
- **Recommended Fix:**
  Snapshot `in_before` and `out_before` before `pool.invoke_contract`, enforce `in_after >= in_before - pulled_in` and `out_after >= out_before - pulled_out`, and compute actual refunds from the true balance deltas:
  ```rust
  let in_client = token::Client::new(&e, &token_in);
  let out_client = token::Client::new(&e, &token_out);
  let in_before = in_client.balance(&me);
  let out_before = out_client.balance(&me);

  e.authorize_as_current_contract(auths);
  e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());

  let in_after = in_client.balance(&me);
  let out_after = out_client.balance(&me);
  let min_in_left = in_before.checked_sub(pulled_in).unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
  let min_out_left = out_before.checked_sub(pulled_out).unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
  if in_after < min_in_left || out_after < min_out_left {
      panic_with_error!(&e, ZapError::BadArgs);
  }
  let actual_in = if in_before > in_after { in_before - in_after } else { 0 };
  let actual_out = if out_before > out_after { out_before - out_after } else { 0 };
  let refund_in = unspent - actual_in;
  if refund_in > 0 { in_client.transfer(&me, &user, &refund_in); }
  let refund_out = received - actual_out;
  if refund_out > 0 { out_client.transfer(&me, &user, &refund_out); }
  ```

---

### [Z-02] Critical — Direct-Invoker Authority Bypass Drains Any Third Token or Plants Infinite `approve` Allowances

- **Location:** `contracts/zap/src/lib.rs:163-189` (`check_distinct_swap`), `243` (`run_swap`), `599` (`zap_pool_deposit`), `653` (`zap_pool_withdraw`)
- **Description:**
  Under Soroban's authentication model, whenever contract `A` invokes `e.invoke_contract(B, fn_name, args)`, the Soroban host **automatically authorizes `A`** (`e.current_contract_address()`) as the direct invoker of `B::fn_name` — no `authorize_as_current_contract` entry is required.
  `check_distinct_swap` only blocks `swap.contract` and `target` (`pool.contract`) from matching `me`, `user`, `token_in`, or `token_out`. It does **not** prevent `pool.contract` or `swap.contract` from targeting **any third SEP-41/SAC token contract `T`** (e.g., USDC, XLM, AQUA, EURC, LP shares) with `function = "transfer"`, `"approve"`, `"burn"`, etc.
- **Concrete Exploit Scenarios (proven under strict real Soroban host auth):**
  1. **Instant 1-stroop drain of any token held by `SeidarZap` (zero fake contracts needed):**
     Suppose `SeidarZap` holds `10,000 USDC` (from accidental transfer, Z-01, or Z-03). An attacker calls `zap_pool_deposit` with `token_in = XLM` (1 stroop), `token_out = AQUA` (1 stroop), `pool.contract = USDC` (distinct from XLM & AQUA!), `pool.function = "transfer"`, `pool.args = (zap, attacker, 10_000 USDC)`, `pool.pulls = [PoolPull { token: AQUA, to: attacker, amount: 1 }]`, `share_token = None`, `min_shares = 0`. Soroban authorizes `USDC.transfer(zap, attacker, 10_000 USDC)` because `SeidarZap` is the direct invoker. The attacker steals all 10,000 USDC.
  2. **Day-1 infinite allowance planting (`approve`):**
     Even when `SeidarZap` holds `0` balance immediately after mainnet deployment, an attacker calls `zap_pool_deposit` once per major token (`USDC`, `XLM`, `AQUA`, `PYUSD`, `EURC`, `BLND`, ...) with `pool.contract = T`, `pool.function = "approve"`, `pool.args = (zap, attacker, i128::MAX, cur_ledger + 100_000)`. Thereafter, any stray deposit, dust, refund, or LP share ever touching `SeidarZap` can be swept anytime via `T.transfer_from(attacker, zap, attacker, amount)`.
  3. **Same direct-invoker bypass inside `zap_vault_deposit` / `zap_vault_withdraw` / `zap_zenex_open`:**
     Even if pool functions were removed, an attacker can deploy a trivial 10-line `SpoofToken` (returns `0` on 1st `balance()`, `100` on 2nd `balance()`) as `vault_asset` / `token_out` and a `SpoofVault` / `SpoofMarket` as `target`, and set `swap.contract = USDC`, `swap.function = "transfer"` (or `"approve"`). `run_swap` directly invokes `USDC.transfer(zap, attacker, ALL_USDC)` and succeeds under real host auth.
  4. **Theft of any non-token state owned by `SeidarZap`:**
     If `SeidarZap` ever owns a stateful protocol position (e.g., an Aquarius CLMM position or Blend/Zenex credit), any attacker can call `zap_pool_deposit` or `zap_pool_withdraw` with `pool.contract = that_protocol` and act as `SeidarZap`.
- **Proofs of Concept:**
  - `audit_tests::poc_z02_real_auth_pool_deposit_drains_any_third_token_via_direct_invoker`
  - `audit_tests::poc_z02_real_auth_pool_deposit_plants_infinite_allowance_on_zap`
  - `audit_tests::poc_z02_real_auth_swap_call_in_vault_zap_also_drains_third_token`
- **Recommended Fix:**
  Enforce a strict **function-name allowlist** on `SwapCall.function` and `PoolCall.function` (never a denylist alone, though explicitly excluding SEP-41 verbs `transfer`, `transfer_from`, `approve`, `burn`, `burn_from`, `clawback` is essential). Because every Soroban SAC and SEP-41 token exposes those exact holder-authenticated entry points, restricting `SwapCall.function` and `PoolCall.function` to explicit AMM/aggregator verbs prevents `SeidarZap` from ever directly invoking a token's holder-auth methods:
  ```rust
  fn is_allowed_swap_fn(e: &Env, f: &Symbol) -> bool {
      *f == Symbol::new(e, "swap")
          || *f == Symbol::new(e, "swap_exact_tokens_for_tokens")
          || *f == Symbol::new(e, "swap_chained")
          || *f == Symbol::new(e, "swap_chained_strict_receive")
          || *f == Symbol::new(e, "exchange")
          || *f == Symbol::new(e, "swap_exact_amount_in")
  }
  fn is_allowed_pool_deposit_fn(e: &Env, f: &Symbol) -> bool {
      *f == Symbol::new(e, "add_liquidity")
          || *f == Symbol::new(e, "deposit")
          || *f == Symbol::new(e, "deposit_position")
          || *f == Symbol::new(e, "provide_liquidity")
          || *f == Symbol::new(e, "join_pool")
          || *f == Symbol::new(e, "dep_tokn_amt_in_get_lp_tokns_out")
          || *f == Symbol::new(e, "mint")
  }
  fn is_allowed_pool_withdraw_fn(e: &Env, f: &Symbol) -> bool {
      *f == Symbol::new(e, "remove_liquidity")
          || *f == Symbol::new(e, "withdraw")
          || *f == Symbol::new(e, "withdraw_position")
          || *f == Symbol::new(e, "withdraw_liquidity")
          || *f == Symbol::new(e, "exit_pool")
          || *f == Symbol::new(e, "collect")
  }
  ```
  *Note:* For maximum defense-in-depth (even against a custom non-SEP-41 contract that happens to name a drain function `deposit`), `SeidarZap` should also never own persistent protocol positions (see Z-04) and should fix Z-01/Z-03 so it truly holds zero residual balances between transactions.

---

### [Z-03] High — `zap_pool_withdraw` Permanently Traps the Second Withdrawn Pool Token

- **Location:** `contracts/zap/src/lib.rs:651-673`
- **Description:**
  Every 2-asset AMM pool withdrawal on Stellar (`Soroswap remove_liquidity`, `Aquarius withdraw` / `withdraw_position`, `Phoenix withdraw_liquidity`, `Comet exit_pool`, `Curve remove_liquidity`, `Sushi collect`) returns **both** pool tokens (`token0` and `token1`) to a single recipient address (`me`).
  However, `zap_pool_withdraw`:
  1. Only snapshots `swap_token` before `pool.invoke_contract` (`line 652`).
  2. Snapshots `token_out` inside `run_swap` (`line 218`) — **after** `pool.invoke_contract` has already deposited `token_out` into `SeidarZap`!
  3. Never tracks or sweeps any other token paid out by the pool.
- **Failure Scenario:**
  A user withdraws from an `XLM/USDC` pool wanting all `USDC`. The pool sends `10 XLM + 100 USDC` to `SeidarZap`. `zap_pool_withdraw` swaps `10 XLM -> 20 USDC` and sends **only 20 USDC** to `user`. The **100 USDC** withdrawn directly from the pool is silently stranded in `SeidarZap` forever (and stealable via Z-02). If the user withdraws from an `XLM/AQUA` pool wanting `USDC`, the `AQUA` leg is likewise 100% trapped.
- **Proof of Concept:** `audit_tests::poc_z03_pool_withdraw_traps_second_pool_token_in_zap` (passes: user gets 20 USDC, 100 USDC trapped in `SeidarZap`).
- **Recommended Fix:**
  Snapshot `token_out` (and an optional `extra_tokens: Vec<Address>` for 3-token or cross-asset withdrawals) **before** `pool.invoke_contract`, and sweep the full delta of `token_out` (pool payout + swap output) plus every `extra_token` delta to `user`. (Or better: adopt the user-direct withdraw model in Z-04 so the pool pays all withdrawn tokens straight to `user` and `SeidarZap` only pulls `swap_in` of `swap_token` from `user`!)

---

### [Z-04] High — Real-Protocol Incompatibility in `zap_pool_withdraw` and Aquarius CLMM `zap_pool_deposit`

- **Location:** `contracts/zap/src/lib.rs:532-673` (cross-checked against `services/api/src/dex-liquidity.ts`, `aqua-cl.ts`, `sushi-cl.ts`)
- **Description:**
  1. **`zap_pool_withdraw` cannot work in one transaction with Soroswap, Aquarius, Phoenix, or Comet:**
     - `zap_pool_withdraw` forbids `pool.pulls` (`line 647`), never pulls LP shares from `user` to `me`, and asserts `swap_client.balance(&me) - before >= swap_in`.
     - In `dex-liquidity.ts`, **Soroswap** `remove_liquidity(..., to, deadline)`, **Aquarius** `withdraw(user, shares, mins)`, **Phoenix** `withdraw_liquidity(sender, ...)`, and **Comet** `exit_pool(shares, mins, user)` all burn LP shares from the **same address** that receives the withdrawn tokens.
     - Passing `user` as the pool caller sends tokens to `user` (not `me`), causing `zap_pool_withdraw` to always revert with `InsufficientWithdrawal`. Passing `me` fails because `me` holds zero LP shares.
  2. **`zap_pool_deposit` cannot safely work with Aquarius CLMM (`deposit_position`):**
     - In `aqua-cl.ts:271`, `deposit_position(user, tick_lower, tick_upper, amounts, min_liq)` keys the position in storage by `user` (there is no transferable LP share token).
     - Passing `user = me` makes `SeidarZap` the permanent owner of the CLMM position — the user cannot withdraw or claim fees, and any third party could withdraw it via Z-02!
     - Passing `user = actual_user` fails because `deposit_position` pulls tokens from `actual_user`, while `SeidarZap` holds the swapped `token_out`.
- **Recommended Fix:**
  - **For `zap_pool_withdraw`:** Support two modes (or adopt the cleaner `SentoraDeposit` withdraw pattern):
    1. **User-direct withdraw (works for ALL 6 venues including Aquarius CLMM!):** Invoke `pool.contract` with `user` as burner/recipient so all withdrawn tokens land in `user`'s wallet (solving Z-03 automatically!), measure `user_gained = swap_client.balance(&user) - user_before`, require `user_gained >= swap_in`, then call `pull_exact_from_user(&e, &user, &me, &swap_token, swap_in)` and run the swap! Note: for Soroban auth, `user` signs the pool withdraw + exact `transfer(user, zap, swap_in)` deterministically in one transaction.
    2. **Optional share-pull mode** (like `VaultKind::Defindex` withdraw) if a pool requires `me` as burner: accept `share_token: Option<Address>, share_amount: i128`, pull exact shares from `user` to `me`, refund unburned shares, and sweep all pool output tokens.
  - **For `zap_pool_deposit` on Aquarius CLMM:** Add a `deliver_to_user: bool` path (identical to `SentoraDeposit` and `zap_zenex_open`) that delivers swapped `token_out` + unspent `token_in` to `user` first, then invokes `deposit_position(user, ...)` so `user` owns their CLMM position directly and signs deterministic `deposit_position` auth.

---

### [Z-05] High — Exact-Amount `auth_single_transfer` Fragility & Single-Asset DeFindex Limitation

- **Location:** `contracts/zap/src/lib.rs:267-279, 321, 356-363, 459-464`
- **Description:**
  1. `auth_single_transfer` authorizes `vault_asset.transfer(me, vault, received)` for the *exact* `received` value. Under Soroban's strict exact-argument authorization matching, if any ERC-4626 or DeFindex vault pulls an actual amount `take < received` directly (rather than pulling `received` and refunding `received - take`), the Soroban host rejects the transfer with an authorization failure. (In `tests.rs:139-141`, `MockErc4626Vault` had to pull `assets` and refund `assets - take` to satisfy this constraint.)
  2. `VaultKind::Defindex` hardcodes 1-element vectors (`vec![&e, received]` / `vec![&e, min_out]` / `vec![&e, swap_in]`). Multi-asset DeFindex vaults (supported by `defindex-catalog.ts`) will panic or revert.
- **Recommended Fix:**
  Document that `VaultKind::Defindex` supports single-asset vaults only (or accept `asset_index` + `asset_count` to pad `0` for non-zap legs), and verify live mainnet simulation on every ERC-4626 and DeFindex vault before enabling in the UI (checking that `deposit` always pulls exact `desired[0]` / `assets`).

---

### [Z-06] Medium — `zap_pool_deposit` `min_shares` & `share_token` Validation Flaws

- **Location:** `contracts/zap/src/lib.rs:548-556, 611-623`
- **Description:**
  1. `min_shares == 0` is allowed when `share_token.is_some()` (line 548 checks `min_shares < 0`, unlike `zap_vault_deposit` line 303 which enforces `min_shares <= 0`), permitting 0-share deposits to succeed silently.
  2. `min_shares > 0` is silently ignored when `share_token.is_none()`, giving callers false slippage assurance and risking stranded LP shares in `SeidarZap` if `share_token` was omitted by mistake.
  3. `share_token` is not checked against `swap.contract` (lines 552-555 check `me`, `user`, `token_in`, `token_out`, omitting `swap.contract`).
- **Proof of Concept:** `audit_tests::poc_z06_pool_deposit_allows_zero_min_shares_and_ignores_min_shares_when_none`.
- **Recommended Fix:**
  ```rust
  match &share_token {
      Some(s) => {
          if min_shares <= 0 || *s == me || *s == user || *s == token_in || *s == token_out || *s == swap.contract {
              panic_with_error!(&e, ZapError::BadArgs);
          }
      }
      None => {
          if min_shares != 0 {
              panic_with_error!(&e, ZapError::BadArgs);
          }
      }
  }
  ```

---

### [Z-07] Medium — `zap_zenex_open` Validation Gaps & Unchecked Pre-Existing Wallet Balance Pull

- **Location:** `contracts/zap/src/lib.rs:694-775`
- **Description:**
  1. **Unbounded Market slippage (`price_bound == 0`):** Line 700 permits `order.price_bound == 0` even when `order.kind == 0` (`MarketIncrease`). In Zenex v4 (`services/api/src/zenex.ts:655`), `price_bound == 0` disables execution price protection completely.
  2. **Negative `trigger_price` on Market orders:** Line 701 only checks `(order.kind > 0 && order.trigger_price <= 0)`, allowing `trigger_price < 0` when `kind == 0`.
  3. **Duplicate exit order kinds:** `order.exits` allows `[TP, TP]` or `[SL, SL]` (both `kind == 4` or both `kind == 5`), burning duplicate keeper fees and placing conflicting full-close exits.
  4. **Understated `exec_fee_total` drains pre-existing user USDC:** `zap_zenex_open` trusts caller-supplied `order.exec_fee_total` (which may be `0`) without verifying `collateral.balance(&user)` before vs after `create_order`. If `exec_fee_total` is understated, Zenex pulls the difference from the user's pre-existing wallet USDC (provided it was in the signed auth tree).
- **Proof of Concept:** `audit_tests::poc_z07_zenex_open_validation_gaps_and_preexisting_balance_drain`.
- **Recommended Fix:**
  - Require `order.price_bound > 0` when `order.kind == 0` (`MarketIncrease`), and `order.trigger_price == 0` when `order.kind == 0`.
  - Reject duplicate exit kinds: `if order.exits.len() == 2 && order.exits.get(0).unwrap().kind == order.exits.get(1).unwrap().kind { panic_with_error!(&e, ZapError::BadArgs); }`.
  - Snapshot `user_col_before = col_client.balance(&user)` before transferring `received` to `user`, and assert `col_client.balance(&user) >= user_col_before` after placing all orders so a zap can never dip into pre-existing user collateral.

---

### [Z-08] Low — Sentora `deposit` Referrer Type Mismatch (`Option<Address>` vs `Option<String>`)

- **Location:** `contracts/zap/src/lib.rs:100, 399`
- **Description:**
  Live Sentora principal vaults (`services/api/src/sentora.ts:327` and live Stellar Index `DEPOSIT` events showing `referral_id: paltalabs`) take `referral_id: Option<String>`, not `Option<Address>`. Passing `Option::<Address>::None` works today only because all `Option::<T>::None` values encode identically as `ScVal::Void`, but any future change passing `Some(...)` would fail at runtime.
- **Recommended Fix:** Change `let referrer: Option<Address> = None;` to `let referrer: Option<soroban_sdk::String> = None;` and update the doc comment on line 100.

---

### [Z-09] Informational — Observability & Minor Hygiene

- **No Soroban events emitted:** Emitting compact topic/data events on completed zaps would improve indexing, explorer visibility, and analytics tracking at minimal cost.
- **`Pull.to == me` / `PoolPull.to == me` allowed:** Self-transfers are harmless (net 0 balance change) but waste gas/auth; rejecting `p.to == me` tightens invariants.
- **No `version()` view:** Adding a trivial `pub fn version() -> u32 { 1 }` helps deployment verification scripts confirm live bytecode.

---

## 4. Verified Security Properties (What IS Safe)

The following invariants were verified and hold cleanly:
1. **No admin / no upgrade / no stored state / no protocol fees:** Contract is purely stateless and immutable once deployed.
2. **Reentrancy protection:** Soroban natively forbids re-entering a contract already on the call stack, and `check_distinct_swap` explicitly rejects `swap.contract == me` and `target == me`.
3. **User signature enforcement:** Every public entry point calls `user.require_auth()` as its very first statement; `user`'s Soroban auth tree strictly scopes what downstream contracts can execute as `user`.
4. **Fee-on-transfer input protection:** `pull_exact_from_user` measures `balance(me)` before/after `transfer` and reverts unless the exact `amount` arrived (proven in `fee_on_transfer_input_rejected_protecting_stray_funds`).
5. **Swap input pull-bounding (for `token_in`):** `run_swap` validates every `Pull.amount > 0`, uses `checked_add`, enforces `total <= amount`, rejects `swap.contract == token_in | token_out | target | me`, verifies `in_after >= in_before - amount`, and refunds only `unspent = amount - spent` (protecting stray `token_in` during legitimate swaps).
6. **Arithmetic safety:** `[profile.release]` in `contracts/Cargo.toml` sets `overflow-checks = true`, `panic = "abort"`, `opt-level = "z"`, `lto = true`, and critical sums/deltas use `checked_add` / `checked_sub`.
7. **Deadline enforcement:** Every entry point checks `e.ledger().timestamp() > deadline` before moving funds; `zap_zenex_open` additionally checks `order.expiration_ledger < cur_ledger` and exit expirations before swapping.
8. **Storage rent safety:** Contract never calls `extend_ttl` inside user transactions (preventing user fee spikes; TTL managed out-of-band via `contracts/scripts/extend-ttl.mjs`).
9. **Real protocol ABI verification (verified against `services/api/src`):**
   - **ERC-4626 (`Upshift` / `Sentora Evergreen`):** `deposit(i128, Address, Address, Address)`, `redeem(...)`, `withdraw(...)` — **exact match**.
   - **DeFindex (single-asset):** `deposit(Vec<i128>, Vec<i128>, Address, bool)`, `withdraw(i128, Vec<i128>, Address)` — **exact match**.
   - **Sentora Principal:** `deposit(Address, u128, Option<T>::None)`, `withdraw(Address, u128)` — **exact wire match** (see Z-08).
   - **Zenex v4:** `create_order(user, is_long, kind, notional, margin, trigger_price, price_bound, expiration_ledger)` with `0/1/2` open, `4` TP, `5` SL — **exact match**.

---

## 5. Test Execution Summary (Post-Patch)

Command: `cargo test -p seidar-zap` (in `contracts/`)
- **Core unit & real-auth suite (`src/tests.rs`):** 21/21 passed
- **Post-patch adversarial & regression suite (`src/audit_tests.rs`):** 10/10 passed (all Z-01..Z-09 attacks verified refused; balance-delta refunds, 2-asset pool withdraw, Aquarius CLMM user-direct deposit, Zenex self-funding, and `version()` verified)
- **Total:** **31 passed, 0 failed**

---

## 6. Mainnet Deployment Cost Simulation — Patched WASM (2026-12-13)

Simulated via `node contracts/scripts/deploy-cost-zap.mjs` (read-only mainnet Soroban RPC simulation — nothing signed or submitted):

- **Artifact:** `seidar_zap.wasm` — **21,965 bytes** (`21.45 KB`, optimized from `25,755 bytes`)
- **WASM sha256:** `40e2145b83c579ce0043307e0856dee1df5f0a54a2bc00d1ee1f8d0a167ec4ab`
- **Exported functions (6):** `version`, `zap_pool_deposit`, `zap_pool_withdraw`, `zap_vault_deposit`, `zap_vault_withdraw`, `zap_zenex_open`
- **Live XLM/USD spot:** `$0.124624` (Seidar API / Reflector)

| Step | Fee (XLM) | Fee (USD) | Basis |
|---|---|---|---|
| Upload WASM | `29.4756 XLM` | `$3.6734` | Mainnet `simulateTransaction` (`294,754,618` resource + `1,000` inclusion stroops) |
| Create contract instance | `~0.0042 XLM` | `~$0.0005` | Zero-arg instance creation (`~42,282` stroops) |
| **Total Deploy Fee** | **`~29.4798 XLM`** | **`~$3.6739`** | One-time deployment cost |
| New account base reserve *(if brand-new deployer)* | `+1.0000 XLM` | `+$0.1246` | Stellar base reserve (refundable) |
| Periodic TTL rent (~120 days, est.) | `~26.5 XLM` | `~$3.30` | At ~0.0103 XLM/KB/day × 21.45 KB × 120d (`extend-ttl.mjs`) |
