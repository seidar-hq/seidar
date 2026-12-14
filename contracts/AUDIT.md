# seidar-leverage: internal audit (2026-10-30)

Scope: `leverage/` (open, close), `receiver/` (exec_op, stage, pending), `iface/` (Blend v2 bindings,
health factor, SwapCall), `scripts/deploy.mjs`, `scripts/extend-ttl.mjs`. Not an external audit.

## Design in one paragraph

The user signs one call. `open` flash-borrows the debt asset, swaps it into collateral and supplies
it; `close` flash-borrows the collateral asset, swaps it into the debt asset, repays, withdraws and
repays the flash loan. The Blend flash-loan callback lives in a separate receiver (Soroban forbids
re-entry) that the leverage constructor deploys itself. Neither contract has an admin, fees, upgrade
path or stored configuration besides the receiver address. The swap is a `SwapCall` (contract,
function, args, pulls) passed per transaction, so no DEX interface is baked in.

## Blend v2 behaviour relied on (verified in blend-contracts-v2 `main`)

| Fact | Source |
|---|---|
| `flash_loan(from, {contract, asset, amount}, requests)` records the borrow (pool + reserve must allow borrowing, utilisation < 100%), validates health with the requests applied, transfers to the receiver, calls `exec_op(from, asset, amount, 0)`, then settles the requests | `pool/src/pool/submit.rs` |
| Settlement nets per token: one `transfer_from(user)` for what the user owes, one `transfer` for what the user is owed (allowance needed only for the net amount owed) | `handle_transfer_with_allowance` |
| Repay above the debt: the user pays the request amount, the pool refunds the excess | `actions.rs apply_repay` |
| WithdrawCollateral above the balance is capped at the balance | `actions.rs apply_withdraw_collateral` |
| Oracle prints older than 24 h (or ≤ 0) are invalid | `pool.rs load_price` |
| RequestType: 2 SupplyCollateral, 3 WithdrawCollateral, 5 Repay | `actions.rs` |

## Threat model and findings

| # | Area | Question | Result |
|---|---|---|---|
| 1 | Auth | Can anyone open/close for someone else? | No: `user.require_auth()` first; approvals and `flash_loan(from = user)` are in the user's signed tree (test `user_signs_one_tree…`, `*_needs_the_users_signature`). |
| 2 | Receiver staging | Can an outsider stage or run an op? | `stage` requires the pinned leverage contract as direct invoker (test `only_the_leverage_contract_can_stage`); `exec_op` needs a staged op for the exact user/token/amount and clears it (test `receiver_rejects_unstaged_exec_op`). |
| 3 | Stale op | A pool that never calls `exec_op` could leave a staged op behind. | **Fixed**: after the flash loan the leverage checks `receiver.pending()` and reverts with `NotExecuted` (#4) (test `open_refuses_a_pool_that_never_runs_the_swap`). |
| 4 | Generic swap | Can the swap call take more than the loan, or funds sitting in the receiver? | The receiver pre-authorizes only `pulls` of the flashed token, together ≤ the flashed amount, each > 0 (test `swap_cannot_pull_more_than_the_loan`: stray funds untouched). No other receiver-authorized action exists. **Re-audit 2026-11-01**: the other tests mock all auths, so this host rule was never exercised; `pulls_are_enforced_by_real_auth` now runs open with only the user's signature mocked and a malicious swap: an exact pull passes auth (then fails on output, #3), a pull of more than authorized or to another address is refused by the host, stray funds untouched. **External review 2026-11-02**: that held only with a real pool. A fake pool could call `exec_op` WITHOUT lending, so the receiver treated stray funds as the loan (refunding them as "unspent", or letting the pulls take them). **Fixed**: `stage` records the receiver's balance of the input token and `exec_op` requires the loan on top of it (`NotFunded` #4 receiver; tests `a_fake_pool_cannot_drain_stray_funds_from_the_receiver`, both variants, and `stray_funds_dont_block_or_join_a_real_open_and_close`). |
| 5 | Swap output | Fee-on-transfer, lying return values, partial fills? | Output measured by balance delta; below `min_out` reverts (#3 receiver); unspent input is returned to the user (tests `a_swap_that_pays_nothing…`, `unspent_swap_input…`, `refuses_when_swap_returns_less…`, `close_refuses_a_swap_below_min_out`). |
| 6 | Re-entry | Swap contract calling back into pool/leverage/receiver? | All are on the call stack: Soroban rejects re-entry. |
| 7 | Allowances | Anything left approved to the pool? | open: Blend pulls exactly `deposit + min_out` (asserted 0 after open). Not reset afterwards on purpose: only a fake pool would leave it, and a fake pool the user signed for can pull it during the call anyway, so a reset adds a signed entry to every open and protects nothing. close: both allowances reset to 0 after the flash loan (asserted in every close test). |
| 8 | Close dust | Rounding leaving flash debt or collateral? | Flash repaid with +0.01% +2 stroops (refunded). **2026-11-02**: was +1, which for a loan under 10,000 stroops could leave 1 d-token of flash debt (Blend mints the liability rounded up, burns the repayment rounded down; ~0.4% of such sizes at USDC's rate), so a full close would revert #3; 2 stroops cover a d-token while the debt rate is below 2.0 (test `a_tiny_flash_close_leaves_no_flash_debt` finds such a size on the fork and closes with it); full withdraw padded +0.1% (capped by Blend). Tests assert zero debt in both assets and zero collateral after a full close (long and short). |
| 9 | Health | Could the contract refuse what Blend accepts, or accept unsafe positions? | Same 24 h price rule as Blend; open requires `min_hf ≥ 1.0` and checks it; partial close checks `min_hf` when debt remains; Blend itself also enforces health ≥ 1 inside the flash loan. |
| 10 | Arithmetic | Overflow / negative amounts? | `overflow-checks = true` in release; explicit checks on all user amounts (BadArgs #1 tests for every argument). |
| 11 | Deadline / expiry | Stale signed transactions? | `deadline` (ledger timestamp) and `approve_expiry` (ledger) fixed at signing (test `refuses_expired_deadline`). |
| 12 | Malicious pool | A user-specified fake pool. | It can only act on the user's own signed approvals, and any run that doesn't execute the staged swap reverts (#4 NotExecuted); since 2026-11-02 a callback without the loan delivered reverts too (#4 NotFunded, row 4), so it can't reach funds left in the shared receiver. The app only ever passes real Blend pools. Residual: a phishing front end could get a user to sign against a fake pool, as with any dapp. |
| 13 | Storage rent | Who pays to keep the contracts alive? | **Changed**: the contracts no longer extend their own TTL (a user's transaction would have paid ~3.4 XLM every ~16 days at mainnet rent of ~0.0103 XLM/KB/day). Seidar runs `scripts/extend-ttl.mjs`; first needed ~120 days after upload. |
| 14 | Limits | CPU/memory within network limits? | open 12–25 M CPU, close 12–24 M CPU (limit 100 M), memory < 10 MB, asserted in tests. |
| 16 | Direct-invoker auth (2026-11-01) | The receiver calls the swap contract directly, and Soroban authorizes a contract for any call it makes directly. A swap whose contract IS the flashed or output token (`transfer` / `approve` from the receiver) would skip `pulls`. | Not exploitable before (such a call delivers no output, so `min_out` reverts the whole transaction), but the `pulls` guarantee didn't hold as written. **Fixed**: the receiver refuses a swap contract equal to either token (`BadArgs` #2; test `the_swap_cannot_be_a_call_on_either_token`). Receiver WASM 6,294 → 6,323 B (6,811 B after the 2026-11-02 delivery check). |
| 15 | Future-proofing | What could force a redeploy? | Not a DEX change (generic swap), not a new Blend v2 pool (pool is an argument), not oracle staleness differences. Only a Blend interface change (a "v3" pool with a different `flash_loan`) would need a new contract. |

## External review (2026-11-02): what was changed and what was left

An outside AI review (12 findings, none critical) and a follow-up review were checked against the code and Blend's source.

| Finding | Decision |
|---|---|
| Fake pool drains stray receiver funds | **Fixed** (row 4). |
| `open` doesn't reset the allowance | Left (row 7). |
| Dust flash repay (+1) | **Fixed**: +2 (row 8). |
| `withdraw: None` padding uses `+` | **Fixed**: `checked_add` (same revert, clean error code). |
| `pulls.to` unrestricted | Left: requiring `to == swap.contract` breaks routers that pull to a pair, and buys nothing: the user signs the swap call, and `min_out` is the economic guard. |
| `deposit = 0`, `min_hf ≥ 1.0` | Left: intentional (boost with existing collateral; Blend enforces 1.00001; 1.3 is app policy). |
| API partial-close guard | **Fixed** in the API: refuses unless the withdrawal covers `flash + 0.01% + 2`. |
| API `amountOutMin` parsing | **Fixed**: strict integer, anything else is "no route". |
| API ignores `min_collateral` | Left: the simulation fails with Blend #1224, which the API already words, and the app shows the pool minimum. |
| Loop fallback can end below 1.3 | Left: only runs while no contract is configured. |
| Manual TTL | Unchanged (row 13). The contracts hold no funds; positions live in Blend, so an archived contract only blocks one-step open/close until restored, never a withdrawal. |

## Mainnet deployment (2026-11-02)

seidar-leverage `CB2XUBNX5WI77MAPZ76X67CUPWGOGDFBK7TIBQ2UTFAVGTIPFTTQCOMZ`, receiver
`CA2DDRJS5W57WRSEXJJX7V62KXXPFO4IXF5NSPU7PZOOO7JUP6ZNXTTC`, deployed by
`GDZHOPYA2T6OTWT5GLYDDOV4DDRLBAS5DHBQMPVQQGKLRDPPALUISB6W` for 27.29 XLM. Code fetched back from
chain: leverage `21f8cc855fd6fcc81cbbefe4c37bee8841489f752e49257ed76bc691bbf3ba68`, receiver
`cdb667eec47cc5b95833230c562988ac9a87494911e45056c1a8571555a71707` (the audited builds). Receiver
points back to the leverage contract, `pending` false, unstaged `exec_op` refused #1.



- No external audit. The fork tests run the release WASMs on real mainnet state (Blend Fixed v2.1,
  Reflector, Soroswap aggregator) but are not a formal verification.
- One-step close needs the pool to allow borrowing (a flash loan is a borrow): on-ice or frozen
  pools, or a reserve with borrowing disabled, close with the manual Repay/Withdraw flow.
- Closing uses the collateral of one asset; a debt backed by several collaterals may need a
  partial close or a manual step first (the app says so before signing).

## Deployment checklist (one shot)

1. `stellar contract build` and `cargo test --release -p seidar-leverage-fork-tests` (34/34 on 2026-11-02).
2. `node contracts/scripts/deploy-cost.mjs`: mainnet upload fees by simulation (31.31 XLM on
   2026-11-02 for 14,230 B + 6,811 B), plus ~0.01 XLM create and the 1 XLM account reserve.
   WASM sha256: leverage `21f8cc855fd6fcc81cbbefe4c37bee8841489f752e49257ed76bc691bbf3ba68`,
   receiver `cdb667eec47cc5b95833230c562988ac9a87494911e45056c1a8571555a71707` (deploy.mjs prints both).
3. `node contracts/scripts/deploy.mjs testnet`: full dry run of the exact WASMs (redone 2026-11-02 with the
   final WASMs: CAJVGZZ4XDERVJIW5ZOY7FR4T45XUGAX3LCUOMCPB2X6VUQT3IN3XAE4, receiver
   CASFZWKJBXYWJ3RDYD5TJEGUQWXBYXDON7V4WWME7C3C4DVJMZQD2Z2A; receiver/leverage wiring read back,
   `pending` false, unstaged `exec_op` refused #1).
4. Mainnet: `DEPLOYER_SECRET=… node contracts/scripts/deploy.mjs mainnet`. A failed step can be
   re-run: uploads already on chain are skipped.
5. Set `BLEND_LEVERAGE_CONTRACT` in `services/api/wrangler.toml`, deploy the API, then simulate an
   open and a close build against mainnet before announcing it.
6. Every ~100 days: `node contracts/scripts/extend-ttl.mjs <contract> 120` (simulate), then with
   `--send` and the deployer key.

---

# Automation contracts: audit (2026-11-12)

Scope: `automation/` — `account` (OZ smart account), `guard` (OZ Policy), `strategy` (keeper entry
points), `receiver` (Blend flash callback), `router` (user swaps + fee vault), `iface` (Blend v2 /
SEP-40 / Soroswap / Aqua / XOXNO bindings + the shared swap/fee/position helpers). Ported from
`real_seidar/contracts` (which the owner flagged as "not done well and unaudited even by AI") and
re-audited iteratively against blend-contracts-v2 `main`, the OZ stellar-contracts rev `33b665bc`
source, and the live Soroswap aggregator / XOXNO interfaces. The leverage contracts (`leverage/`,
`receiver/`, `iface/`) are untouched and separate (their own iface, their own fork suite); the
leverage WASMs still build to the audited mainnet hashes with the automation crates in the
workspace.

Threat model unchanged from `automation/SECURITY.md`; the trust boundary is a **compromised keeper**
(it may sign anything) and a **phishing front end** (it may ask the owner to sign a bad rule). The
guard is the only thing that makes the keeper's signature count. "Worst case the keeper does
nothing" is the target.

## Method

The ported crates were first built and run against the real_seidar code as-is (baseline), with five
adversarial tests added that each *assert the attack is refused*. Four of them FAILED on the ported
code — i.e. the attacks worked — which located the findings below. The code was then fixed and the
tests re-run until every test (including the adversarial ones) passes. Everything runs on a mainnet
fork (`contracts/fork/fixtures/mainnet.json`) with the contracts registered as their **release
WASMs**, so CPU/memory are metered as on chain; the account's `__check_auth` and the guard policy
run for real (no mocked auth on keeper calls). Suite: `fork/tests/automation`, one binary.

Baseline evidence (ported real_seidar code, the attack SUCCEEDS):
- F1 unsigned keeper rule: `Ok(()); collateral 199999999999 -> 179999999995` (2,000 XLM moved with
  no signature at all).
- F2 stray receiver funds: `Ok(()); pocket holds 5000000000` (500 XLM left in the receiver, taken by
  an outsider through a fake pool).
- F3 boost past the owner's floor: `Ok(()); health 25000000 -> 15967070` (floor 2.0 bypassed).
- F5 keeper's own swap venue: `it kept 19999999999 XLM for 3419545743 USDC` (~3.25% skimmed on every
  action, above the owner's slippage bound).

## Findings

| # | Sev | Finding | Fix | Test |
|---|---|---|---|---|
| A1 | Critical | Keeper rule runs with no signature. OZ `do_check_auth` defers signer validation of any rule that has a policy to the policy, passing it the signers that actually authenticated. The ported guard ignored that list, so a keeper rule authorized any caller — the whole position was controllable by anyone. | `enforce` now requires the rule to have at least one signer and that every signer authenticated (`authenticated_signers.len() == context_rule.signers.len()`); `install` refuses a signer-less rule. | `exploits::a_keeper_rule_without_the_keepers_signature_is_refused`, `every_signer_of_a_keeper_rule_must_sign` |
| A2 | Critical | Keeper chose the guard, the flash receiver and the swap venue. The strategy took `guard`, `receiver` and `aggregator` as arguments and `guard.arm` was permissionless, so a compromised keeper could run an action through a no-op "guard" that never settles, a fake receiver, or its own "aggregator" and pocket everything above the owner's bound. | The strategy pins the guard and deploys its own receiver in its constructor; `arm*`/`settle*` require `strategy.require_auth()`; the swap venue is the rule's `router` (returned by `arm`; the strategy has no aggregator argument). | `exploits::a_boost_cannot_skip_the_owners_floor`, `a_keeper_cannot_pick_its_own_swap_venue` |
| A3 | High | Stray funds in the shared receiver drainable by a fake pool. `exec_op` ran whenever its strategy had staged an op, for whichever contract called back, without checking the loan arrived. | The receiver records its balance of the flash asset at `stage` and `exec_op` refuses (`NotFunded`) unless the loan is on top of it; `exec_op` also requires the staged pool to be the direct caller; a pool that returns without calling back leaves a staged op the strategy detects (`pending()` → `NotExecuted`). | `exploits::stray_funds_in_the_receiver_cannot_be_taken`, `a_pool_that_never_calls_back_reverts_the_action`, `only_the_strategy_stages_in_its_receiver` |
| A4 | High | DCA / loose limit orders had no sandwich bound. A Swap rule's only guard was `min_rate`; a DCA order (buy regardless of price) sets `min_rate` to dust, so a compromised keeper could route it through a pool that returns almost nothing. | New `max_fill` marks a DCA rule; for it `arm_swap` adds an oracle floor — output worth at least the input minus slippage and fee, priced by the pool oracle (base asset = 1), fail-closed on a missing/stale price. A limit order (no `max_fill`) keeps its `min_rate` floor (works for feed-less tokens). `max_fill` also caps the size of one fill. | `actions::dca_slice_fills_within_the_oracle_floor`, `dca_slice_refused_through_a_thin_route` |
| A5 | Medium | Approve rule granted the pool an unbounded allowance. `enforce_approve` only checked the spender and expiry. | The approve is allowed only while a guarded flash of the same rule is in flight (`st.fired`), and the amount is bounded by what that flash's requests actually pull from the account in that token. | covered by every flash test (protect/boost/close/switch all approve ≤ the pulled amount) |
| A6 | Medium | One-shot rule spendable on a dust action. A phishing front end (or a keeper, within its rule) could fire a one-shot Switch/LpExit on a tiny amount and consume the owner's single-use rule. | one-shot Switch requires the flashed amount ≥ 99% of `min(max_amount, available collateral)`; LpExit must withdraw all shares. | `actions::keeper_switches_collateral_on_price`, `lp::keeper_exits_the_pool_when_price_falls_below_the_stop` |
| A7 | Medium | Account could be bricked. OZ lets an account remove or expire the last rule that can authorize calls to itself, after which nothing — not even adding a rule back — can be authorized and every token is locked. One stray front-end click would do it. | `seidar-account` overrides `remove_context_rule` / `update_context_rule_valid_until` to refuse removing or expiring rule 0 (the owner's Default rule). The owner can still rotate its key. | compiles; rule 0 is installed in the constructor |
| A8 | Low | Repay target not enforced. `settle` only checked that health rose, not that it reached the owner's target. | `GuardParams.min_hf` (when set for Repay) is checked in `settle` / `settle_x` (health ≥ min_hf as well as higher than before). | existing repay tests |
| A9 | Low | Rule installable on the wrong target. A rule's `GuardParams` were not checked against the `CallContract` target it was installed on. | `install` checks the target matches the action, and that `strategy`/`router`/`pool` are three distinct addresses. The API rule builder mirrors every install bound so the owner gets a plain reason before signing. | `actions::guard_rejects_unsafe_rules_at_install`, `unwind::unwind_rule_install_bounds`, `lp::guard_refuses_unsafe_lp_rules_at_install` |
| A10 | Low | Router admin hand-off was single-step; the aggregator could be set to the router itself; a swap to the router's own address was allowed. | `set_admin` proposes and `accept_admin` (new admin's auth) completes; `set_aggregator` and `swap` refuse the router's own address. | `fees::only_the_admin_moves_accrued_fees`, `router_refuses_*` |

Design notes kept from the leverage external review and re-verified here:
- The aggregator / swap venue may not be either swapped token (Soroban's direct-invoker rule would
  let a "swap" that is a `transfer`/`approve` on the token skip the pre-authorized pull). The shared
  `aggregator_swap` refuses it and measures output by balance.
- Flash dust (`flash_dust`): the flash collateral is withdrawn and repaid with a d-token + 2-stroop
  margin so no dust debt is left and the flash asset always nets a transfer to the account.
- `settle` with no keeper record (owner ran the strategy through its own rule, or the host was only
  recording auth in a simulation) checks nothing: there is no keeper action to hold to the rule.

## Coverage (`cargo test --release -p seidar-automation-fork-tests`)

73 passed, 0 failed, 5 ignored (CPU-benchmark helpers), 331 s, on real Blend Fixed v2.1, Reflector,
XLM/USDC SACs, the Soroswap aggregator + the Soroswap/Aqua pools of its captured live routes, the
Aqua XLM/USDC pool, and the XOXNO controller. Repay / Boost / Close / Switch / Swap (limit + DCA) /
Unwind / Aqua LP compound + exit / XOXNO repay/close/switch/boost, each with its refusals; the fee
split; and the five exploit tests (F1–F5), each asserting the baseline attack is now refused. CPU is
asserted < 100M per action in the harness (e.g. a DCA slice ~14M, a repay ~29M, XOXNO 4-leg ~75M).

Residual / out of scope (needs an external auditor or owner decision):
- No external/professional audit; the fork suite is not formal verification and runs at protocol 28
  (host cap; mainnet is 29) — re-run on a fresh snapshot before mainnet.
- OZ `stellar-accounts` rev `33b665bc` is itself unaudited by us; the pin is kept.
- XOXNO / Aqua route bytes are opaque; the guard bounds the outcome by value, not the route.
- XOXNO fork coverage is hub 1 / spoke 1 (+ a 4-leg account); re-measure CPU before other
  hubs/spokes (~5M per extra leg).
- A phishing front end can still get an owner to sign a bad rule; the guard bounds what the rule then
  allows, but the owner must read what they sign.

## Deployment (when the owner is ready; testnet first)

Not deployed on any network. `scripts/deploy-automation.mjs <testnet|mainnet>` uploads and deploys
`router`, `guard`, `account` (code only) and `strategy` (which deploys its receiver), then prints
the addresses + the account WASM hash for `services/api` env (`SEIDAR_GUARD/STRATEGY/RECEIVER/
ROUTER/KEEPER`, `SEIDAR_ACCOUNT_WASM_HASH`) and the UI flag `NEXT_PUBLIC_ENABLE_AUTOMATIONS=1`. The
keeper runs as its own process: `KEEPER_SECRET=S... npm run keeper --workspace @seidar/api`.

## Third-pass line-by-line review & fixes (2026-11-18)

Re-audited every Rust module in `contracts/automation/{account,guard,strategy,receiver,router,iface}/src/*.rs`,
pinned OpenZeppelin `stellar-accounts` rev `33b665bc` (`smart_account/{mod.rs,storage.rs}`, `policies/mod.rs`),
contract/API/UI wiring across `services/api/src/{automation-rules.ts,automation.ts,smart-account-tx.ts,keeper.ts}`
and `apps/app/src/components/automations/{plans.ts,Strategies.tsx}`, plus release WASM artifacts and live
testnet/mainnet fee profiles.

| # | Sev | Finding | Fix | Test |
|---|---|---|---|---|
| C1 | Medium | `guard::arm_x` omitted pinned `p.sell` and `p.buy` when building `tokens` for `xoxno::usd_prices`. An `Action::Boost` rule targeting a debt (`p.sell`) or collateral (`p.buy`) leg not yet present in `positions` under a health trigger could pass `arm_x`, then fail in `settle_x -> x_net` with `GuardError::NotAllowed` (#2) when looking up the new leg's asset in `st.tokens`. | For `Action::Boost`, `arm_x` now appends `p.sell` and `p.buy` (if absent) to `tokens` so both are priced at arm time alongside existing position assets. Scoped to `Boost` so `Switch`/`Repay` keep rejecting invalid/unheld pins inside `enforce_x`. | `xoxno::an_xoxno_boost_prices_pinned_assets_absent_from_positions`, `xoxno::an_xoxno_switch_keeps_its_source` |
| C2 | Low | `guard::check_live` gated `Key::Spent` behind `if p.one_shot && ...`, even though `enforce_swap` writes `Key::Spent` when a repeating `Action::Swap` exhausts `max_amount` and `usage()` reports it unconditionally. A spent Swap rule went through oracle pricing in `arm_swap` before failing later in `enforce_swap` with `OverBudget`. | `check_live` now checks `Key::Spent` unconditionally so spent `Swap` rules fail fast in `arm_swap` with `GuardError::Spent` (#10). | `actions::spent_swap_rule_fails_fast_at_arm_and_swap_clears_armed_state` |
| C3 | Low | `strategy::swap` had no guard settle call; invoking `strategy::swap` via owner rule `0` (bypassing `enforce_swap`) left `Key::SwapArmed` in temporary storage for that ledger. | Added `SeidarGuard::settle_swap(account, rule_id)` (strategy-auth-required, clears `Key::SwapArmed(account)`) and invoked it at the end of `SeidarStrategy::swap`. | `actions::spent_swap_rule_fails_fast_at_arm_and_swap_clears_armed_state` |
| C4 | Low / Hardening | `guard::install` checked `target != account/strategy/guard` and `strategy != pool`, `router != pool`, `router != strategy`, but did not check `pool`/`router`/`strategy` against `smart_account` or `guard` for non-pool-targeted rules (`Approve`, `Swap`, `Compound`, `LpExit`). `enforce_flash` and `arm_swap` had unchecked integer additions; `SeidarRouter::__constructor` did not share `set_aggregator`'s self-address rejection. | `guard::install` now rejects any aliasing across `{smart_account, guard, strategy, pool, router}`; `enforce_flash` (`flash.amount.checked_add(MAX_FLASH_DUST)`) and `arm_swap` (`checked_add(out_px - 1)`) return `GuardError::BadArgs` on overflow; `SeidarRouter::__constructor` validates `aggregator` through shared `set_agg`. | `second_pass::second_pass_install_bounds` |

### Cross-layer wiring & resolved off-chain findings (`services/api/` and `apps/app/`, outside `contracts/`)

Exact function names, `GuardParams` layout, ScVal ordering/encodings, fee/slippage caps (`MAX_FEE_BPS = 100`,
`max_slippage_bps <= 300`), oracle age bounds (`1..=3600`), and error codes align between `contracts/automation/`
and `services/api/src/{automation-rules.ts,automation.ts,smart-account-tx.ts,keeper.ts}`. The four off-chain
findings previously noted outside this crate scope are now **Fixed**:

1. **Fixed — `services/api/src/keeper.ts` (`decide` Unwind continuation, L697–L707 & L720–L740):** `protection`
   `Unwind` now submits rounds only while `hf < triggerHf` and marks `done` when `continuing && (hf == null || hf >= triggerHf)`
   instead of submitting Round 2+ that would revert `NotTriggered` (#4); `repay_price` `Unwind` re-checks `priceHit`
   on every round including continuations.
2. **Fixed — `services/api/src/keeper.ts` (`effectiveSwitchAmount` L48–L54, `sizeSwitch` L397–L404, `sizeXSwitch` L646–L648) & `services/api/src/automation.ts` (`ruleMaxAmount` L152–L160):**
   `"all"` switches now read on-chain `GuardParams.max_amount` and clamp `amount` to `min(heldMax, max_amount)` so >2%
   yield accrual never trips `OverBudget` (#14).
3. **Fixed — `services/api/src/keeper.ts` (`xSwitchQuotedOut` L58–L70, `sizeXSwitch` L659–L666):** computes XOXNO
   `oracleOut` using `xoxno::usd_at` integer math across `from`/`to` decimals and passes `min(q.amountOut, oracleOut)`
   as `quoted_out` while preserving the `q.amountOut` slippage floor check.
4. **Fixed — `apps/app/src/components/automations/Strategies.tsx` (`LimitPanel` L426–L470 & `DcaPanel` L502–L525):**
   requires `ctx.ledger != null` (disables submission and shows `"Loading current ledger…"` while unset) before
   constructing a non-null plan, ensuring an off-chain expiring rule never launches with `validUntil: null`.

### Build artifacts (`stellar contract build`) & measured deployment costs (2026-11-18)

Protocol check: both `https://mainnet.sorobanrpc.com` and `https://soroban-testnet.stellar.org` report
`contractMaxSizeBytes = 131,072` (mainnet `minPersistentTtl = 2,073,600` ledgers vs testnet `120,960`).

| Contract | Release WASM (bytes) | SHA-256 | Mainnet Sim Upload (XLM) | Testnet Live Upload (XLM) | Testnet Live Create (XLM) |
|---|---:|---|---:|---:|---:|
| `account` (`seidar_account.wasm`) | 42,552 | `2dd992f87637b897b7f0e5f6e12adc2c4ed707258359d674d59f381d023aa8dd` | 47.1772380 | 0.0105602 *(cached)* | 0.0132912 *(per user)* |
| `guard` (`seidar_guard.wasm`) | 66,114 | `fec5bee5e7f20d1c53fe2da6d584e0cb7c77953a4ad374200325c66830c3551c` | 87.7765488 | 6.2779333 *(fresh)* | 0.0019109 |
| `strategy` (`seidar_strategy.wasm`) | 32,310 | `7f17d71534f2a8dee9c226f5f229c6b181650f12f1bcbca3eb7767d21aba154d` | 45.5550153 | 3.2485798 *(fresh)* | 0.0079073 *(incl. receiver)* |
| `receiver` (`seidar_automation_receiver.wasm`) | 9,950 | `be260dc135c91de589c96a1c898a338869ea13cb824050955718de7cef2d4179` | 14.6413109 | 0.0025975 *(cached)* | 0 *(29,050 stroops standalone)* |
| `router` (`seidar_router.wasm`) | 9,284 | `76cf4b14da0c6db04e827b5e98aaccdf186168890a1d161ab6d400214acc260b` | 13.8943083 | 0.9909198 *(fresh)* | 0.0039670 |

- Mainnet upload simulation total (all 5 WASMs fresh): **2,090,444,213 stroops (209.0444213 XLM)**, ~\$28.81 USD at CoinGecko spot `\$0.137802`/XLM (`simulateTransaction` on `createCustomContract` cannot run on mainnet before upload, returning `HostError: Error(Storage, MissingValue)`).
- Testnet live suite instantiate (`router` + `guard` + `strategy`/`receiver`): **137,852 stroops (0.0137852 XLM)**; per-user `SeidarAccount` instantiate: **132,912 stroops (0.0132912 XLM)** (`writeBytes: 864`).
- Legacy leverage WASMs rebuilt identically (`seidar_leverage.wasm` 14,230 B `21f8cc85…ba68`, `seidar_leverage_receiver.wasm` 6,811 B `cdb667ee…1707`).

## Fourth-pass pre-mainnet features & deep adversarial audit (2026-12-13)

Added the three pre-mainnet features across `contracts/automation/{iface,account,guard,strategy,receiver,router}`,
`contracts/scripts/deploy-automation.mjs`, and `services/api/src/automation-rules.ts`, followed by a full
line-by-line adversarial audit and 104-test mainnet-fork verification (`cargo test --release -p seidar-automation-fork-tests`: **104 passed, 0 failed, 8 ignored**):

1. **Admin-adjustable strategy fees + separate DCA fee with grandfathering (`seidar_strategy` + `seidar_guard`):**
   - `SeidarStrategy` adds `admin`, `dca_fee_bps`, `set_fee`, `set_dca_fee`, 2-step `set_admin`/`accept_admin`, `pending_admin`, and `dca_fee`, all hard-capped at `<= MAX_FEE_BPS` (`100 bps` = `1.00%`).
   - **Grandfathering (`effective_fee = strategy_fee.min(GuardParams.fee_bps)`):** Every `guard::arm*` computes and returns `charged = strategy_fee.min(p.fee_bps)` (rejecting `> MAX_FEE_BPS`). Lowering fees immediately benefits existing rules and tightens `keep_fee()` / `settle_x()` slippage bounds; raising fees above an older rule's signed cap grandfathers that rule at its signed `GuardParams.fee_bps` so open Limit / DCA / Liquidation Protection rules keep executing cleanly with zero rug risk.
   - `arm_swap` selects `dca_fee_bps` when `max_fill > 0` (DCA) and `fee_bps` when `max_fill == 0` (Limit), grandfathered by `p.fee_bps`.
2. **Blend & XOXNO Debt Switch (`Action::DebtSwitch`):**
   - **Blend (`strategy::debt_switch`):** flash-borrows `new_debt` (`asset`), swaps to `old_debt` (`sell`), repays `old_debt` (`REQ_REPAY`); metered on live mainnet Blend Fixed v2.1 at **50.72M CPU / 14.48 MB**.
   - **XOXNO (`strategy::x_debt_switch`):** invokes XOXNO mainnet controller's native `swap_debt(caller, account_id, existing_debt, amount, new_debt, swap)` + optional collateral-leg fee bounded by `settle_x`; metered on live mainnet XOXNO at **73.96M CPU / 16.53 MB**.
   - Unified `GuardParams` semantics across Blend & XOXNO (`sell = Some(old_debt)`, `asset = new_debt`, `max_amount` in `old_debt` units, `min_hf >= 1.05`, `one_shot = true`, price trigger).
3. **Multi-DEX LP Exit / Take-Profit (`Action::LpExit`, `GuardParams.lp_dex`):**
   - Supports all **7** Stellar DEX LP venues for both Stop-Loss (`PriceBelow`) and Take-Profit (`PriceAbove`): **Aqua (0)**, **Soroswap (1)**, **Phoenix (2)**, **Comet (3)**, **Curve (4)**, **Aqua CLMM (5)** (pinned `lp_tick_lower < lp_tick_upper`, `withdraw_position` + automatic `claim_position_fees` when fees > 0), and **Sushi V3 (6)** (pinned NFT `lp_token_id`, atomic `decrease_liquidity` + `collect` with `recipient == account` and `tokens_owed == 0` verified in `settle_lp`), all verified against live mainnet contract ABIs (`CAM7DY53...`, `CBHCRSVX...`, `CAS3FL6T...`, `CDBO7EYI...`, `CBIDXEOP...`, `CARTUL5A...`).
   - Real mainnet Soroswap pair LP exit (`CAM7DY53...OOABP`) requires only **1 keeper rule** (`CallContract(pair)`) and runs at **13.09M CPU / 6.69 MB**; Aqua CLMM and Sushi V3 also require only **1 keeper rule** (`CallContract(pool / positionManager)`).

### Fourth-pass findings (`D1–D7`)

| # | Sev | Finding | Fix | Test |
|---|---|---|---|---|
| D1 | High | Missing Soroban instance TTL bumps across `seidar_guard`, `seidar_strategy`, `seidar_receiver`, `seidar_account`, and `seidar_router` admin calls (`__constructor`, `claim`, `set_aggregator`, `set_admin`, `accept_admin`); `Key::LastFire` TTL also unrefreshed in `check_live`. On mainnet, unbumped contract instance entries archive and fail with `MissingValue` until restored. | Added `TTL_THRESHOLD`/`TTL_EXTEND` (`29d`/`30d`) instance TTL extensions across all 5 automation contracts (`load`/`install`/`uninstall` in `guard`, `config`/`__constructor` in `strategy`, `__constructor`/`stage`/`exec_op` in `receiver`, `__constructor`/`__check_auth` in `account`, all admin entrypoints + `__constructor` in `router`) plus `Key::LastFire` TTL refresh in `check_live`. | Full 104-test fork suite |
| D2 | High | Live mainnet fork verification of XOXNO `swap_debt` revealed that XOXNO interprets `amount` in **`new_debt` units** (borrowed and fed into `swap`), whereas `GuardParams.max_amount` and user intent are in **`old_debt` units**. Checking `amount <= avail` in `enforce_x` rejected legitimate switches (`Error(Contract, #5)` when passing `existing_debt` units). | `enforce_x` records `(new_debt.asset, amount)` as the USD swapped basis (`moved`) for exact fee & slippage accounting, while `settle_x` measures actual `repaid = debts_before - debts_after` in `old_debt` units and enforces `repaid > 0`, `repaid <= p.max_amount`, the one-shot 99% floor, and `repaid_usd >= keep_fee(moved_usd)` (blocking over-borrow extraction). | `fourth_pass::keeper_switches_xoxno_debt_and_enforces_fee_and_dust_bounds` |
| D3 | High | Over-borrow extraction & dust-spend risk on `Action::DebtSwitch` (and tiny-balance `< 100` stroops edge case on `Action::Switch`): flashing excess `new_debt` beyond actual `old_debt` owed would let Blend cap repay and dump surplus into the wallet while saddling the position with excess new debt; `cap < 100` allowed `amount * 100 >= cap * 99` to pass for `amount = 1`. | `FlashArmed` snapshots `pos.debts`; `enforce_flash` caps `ds_repay` at `avail + MAX_FLASH_DUST` (full switch) or `p.max_amount` (partial switch), values `value_out` on `ds_repay.min(avail)`, and both `Switch` & `DebtSwitch` (Blend + XOXNO) reject `avail <= 0` and require `eff >= cap` when `cap < 100`. | `fourth_pass::blend_debt_switch_refuses_over_borrow_dust_spend_and_bad_installs`, `fourth_pass::keeper_switches_blend_debt_on_price_and_spends_rule` |
| D4 | Medium | Zero-rug fee guardrail needed when making `strategy.fee_bps` / `dca_fee_bps` admin-adjustable: raising fees must never charge an existing rule above its consented rate or silently break open DCA/Limit/Protection rules, and lowering fees must tighten value bounds so a keeper cannot pocket the fee reduction via worse routing. | Every `guard::arm*` enforces `strategy_fee <= MAX_FEE_BPS`, computes grandfathered `charged = strategy_fee.min(p.fee_bps)`, stores `charged` in `FlashArmed`/`UArmed`/`XArmed`/`LpArmed`, and returns it to `strategy` so `strategy` charges strictly `charged` and `keep_fee()`/`settle_x()` enforce bounds against it. | `fourth_pass::strategy_admin_fee_changes_lower_immediately_and_grandfather_existing_rules`, `fourth_pass::dca_uses_separate_dca_fee_bps_and_grandfathers_existing_rules`, `fourth_pass::blend_flash_repay_grandfathers_fee_when_strategy_raises_fee` |
| D5 | Medium | Multi-DEX LP Exit defense-in-depth across fungible & CLMM venues: Soroswap's `pair.withdraw(to)` requires no account auth, Curve's `remove_liquidity` takes a `MuxedAddress` receiver + `claim_admin_fees`, Phoenix takes `auto_unstake`, Aqua CLMM positions are keyed by `(tick_lower, tick_upper)` with separate fee claims, and Sushi V3 NFTs require 2-step `decrease_liquidity` + `collect(recipient)`. | `enforce_lp` strictly pins DEX-specific call shapes (`receiver.address() == account`, `!claim_admin_fees`, `auto_unstake.is_none()`, `to == pool`, pinned `tick_lower`/`tick_upper`, pinned `token_id`, `collect.recipient == account`, `amount_max == u128::MAX`), AND `settle_lp` verifies across **all 7 venues** that post-exit shares/liquidity `== 0` (and Sushi `tokens_owed == 0`) and every pool token's balance in `account` increased by at least `expected * (1 - max_slippage_bps)`. | `fourth_pass::keeper_exits_real_mainnet_soroswap_lp_on_take_profit_with_single_rule`, `fourth_pass::keeper_exits_phoenix_comet_and_curve_lp_and_refuses_bad_dex_params`, `fourth_pass::keeper_exits_aqua_clmm_with_fees_and_out_of_range_and_refuses_bad_installs`, `fourth_pass::keeper_exits_sushi_v3_nft_atomically_and_blocks_wrong_owner_or_recipient`, `fourth_pass::lp_exit_settle_refuses_under_delivering_pool` |
| D6 | Low / Hardening | Self-aliasing checks missing in `SeidarAccount::__constructor` (`owner == self`), `SeidarReceiver::__constructor` (`strategy == self`), `SeidarStrategy::__constructor`/`set_admin` (`admin/guard/fee_to` aliasing), and `SeidarRouter::__constructor`/`set_admin`/`claim` (`admin == self`, `to == self`); `enforce_approve` did not consume `st.pulls[token]` after the single approval; `arm_deposit` blocked zero-swap compounding on pools containing `reward_token` and did not guard against duplicate `arm_deposit` calls. | Added self-aliasing rejections across all constructors and admin setters; `enforce_approve` now removes `c.contract` from `st.pulls` after authorizing once; `arm_deposit` checks `st.deposit.is_empty()` and reads claimed rewards when `swaps` is empty. | `fourth_pass::router_refuses_self_admin_and_self_claim`, `fourth_pass::strategy_fee_cap_and_two_step_admin_handover` |
| D7 | Info (Scope / Residual) | Keeper execution paths (`services/api/src/{keeper.ts,keeper-lp.ts,automation.ts,automation-rules.ts}`) are wired for Blend & XOXNO `debt_switch`, all 7 LP venues (`Aqua`, `Soroswap`, `Phoenix`, `Comet`, `Curve`, `Aqua CLMM`, `Sushi V3`), and live `fee()`/`dca_fee()` grandfathering. Frontend plan builders (`apps/app`) for `DebtSwitch` and non-Aqua `LpExit` venues remain to be added. | Keeper & API unit tests cover all new paths (`services/api/test/automation.test.ts`); UI forms tracked separately. | `services/api` `npm test` (148/148 passed) |

### Updated release WASMs & live mainnet upload simulation (2026-12-13)

Simulated read-only against `https://soroban-rpc.mainnet.stellar.gateway.fm` at spot `\$0.123676`/XLM (`contractMaxSizeBytes = 131,072` — all WASMs well under limit; **NOT deployed**):

| Contract | Release WASM (bytes) | SHA-256 | Mainnet Sim Upload (XLM) | Est. USD |
|---|---:|---|---:|---:|
| `account` (`seidar_account.wasm`) | 42,622 | `bbb1aafc5e28b4ae4763aee7979a69fd62052d561e8a77d3dae2ab3c8e9128b3` | 47.3216111 | \$5.85 |
| `guard` (`seidar_guard.wasm`) | 80,433 | `9f10c0cd4411a25791a2c6b7cd484ab9c2f6b954eec42555c17ec99f253de66b` | ~107.94 | ~\$13.35 |
| `strategy` (`seidar_strategy.wasm`) | 41,662 | `4deff4d344b2d4d09d70eb3133d36db05d33c87bef92df07352ee5ec732860c9` | ~56.61 | ~\$7.00 |
| `receiver` (`seidar_automation_receiver.wasm`) | 10,022 | `8c5d7b959ceeb695878679d4cf0d5b1b1c2b2b0571c06b98a3d05281246bf559` | 14.8211426 | \$1.83 |
| `router` (`seidar_router.wasm`) | 9,530 | `f615ecc93a9fd0572c2e38e19348b1d42644de00957de463878f5ff00f602b0c` | 14.2218413 | \$1.76 |
| **Total (5 fresh uploads)** | **184,269** | — | **~240.91** | **~\$29.79** |

Plus `~0.14 XLM` (`~\$0.02`) for instantiating `router`, `guard`, and `strategy` (+ its child `receiver`) = **~241.05 XLM (~\$29.81)** total mainnet deployment cost.


---

# seidar-zap: internal audit (2026-12-10)

Scope: `contracts/zap/src/lib.rs` (`zap_vault_deposit`, `zap_vault_withdraw`, `zap_zenex_open`),
`contracts/zap/src/tests.rs` (18 tests incl. strict real-auth adversarial tests). Not an external audit.
**Not deployed to testnet or mainnet.**

## Design summary

Stateless, zero-admin, zero-fee, non-upgradeable Soroban contract that executes atomic single-transaction
**Swap + Protocol Action** flows for both **Vaults** and **Zenex Perps** without baking in any DEX address:

1. `zap_vault_deposit`: pulls exact `amount_in` of `token_in` from `user`, runs a generic `SwapCall`
   into `vault_asset` (enforcing `received >= min_out` by balance delta, refunding unspent `token_in`),
   and deposits into:
   - `VaultKind::Erc4626` (Upshift/Gami `earnUSDC`/`earnXLM`, Sentora Evergreen `sentUSDC`): deposits
     100% of dynamic `received` with `receiver = user, from = zap, operator = zap` (deterministic
     single-tree `user` auth; no `vault_asset` trustline needed on `user`), asserts `shares_gained >= min_shares`.
   - `VaultKind::Defindex` (single-asset DeFindex vaults): deposits 100% of dynamic `received`,
     measures minted share delta, asserts `shares_gained >= min_shares`, and transfers all shares to `user`.
   - `VaultKind::SentoraDeposit` (Sentora principal vaults): delivers all `received` to `user` and
     invokes `deposit(user, min_out as u128, None)` so `user`'s auth stays deterministic while any
     positive slippage (`received - min_out`) remains in `user`'s wallet.
2. `zap_vault_withdraw`: withdraws from `Erc4626` (`redeem` / `withdraw`), `Defindex` (`withdraw` shares),
   or `SentoraDeposit` (`withdraw` principal), verifies `withdrawn >= swap_in`, runs `SwapCall` into
   `token_out` (`received >= min_out`), delivers `token_out` and refunds any surplus/unspent `vault_asset`
   to `user`.
3. `zap_zenex_open`: swaps `amount_in` of `token_in` -> Zenex collateral (`USDC`, `received >= min_out >= margin + exec_fee_total`),
   delivers all received collateral to `user` (positive slippage stays in `user`'s wallet), and invokes
   Zenex v4 `create_order` for the open order (`MarketIncrease` / `LimitIncrease` / `StopIncrease`) plus
   up to 2 atomic TP/SL exit orders (`LimitDecrease` = 4 / `StopDecrease` = 5) in the same transaction.

## Threat model & findings

| # | Sev | Area | Finding / Question | Resolution & Test |
|---|---|---|---|---|
| Z1 | Low | Arithmetic | Balance-delta lower-bound checks (`asset_before - received`, `shares_before - withdraw_amount`) used unchecked `-` after balance updates. | **Fixed**: replaced with `checked_sub(...).unwrap_or_else(BadArgs)` across `zap_vault_deposit`, `zap_vault_withdraw`, and `run_swap`. |
| Z2 | Medium | Slippage / Share Guard | `zap_vault_deposit` originally permitted `min_shares == 0`, which could allow a misconfigured caller or zero-mint vault to consume `received` while minting 0 shares. | **Fixed**: strictly requires `min_shares > 0` (`ZapError::BadArgs` #1); verified in `slippage_and_min_shares_and_deadline_guards_enforce_atomicity`. |
| Z3 | Medium | Direct-Invoker & Aliasing | In Soroban, a direct contract call grants the caller's own auth to the callee. Passing `swap.contract` equal to `token_in`, `token_out`, `target`, or `seidar-zap` (or aliasing `user` to any contract role) could bypass `pulls` or create unexpected auth paths. | **Fixed**: `check_distinct_swap` rejects any aliasing across `{me, user, token_in, token_out, target, swap.contract}`; verified in `direct_invoker_bypass_targets_rejected`. |
| Z4 | Low | Stale Perps Orders | `zap_zenex_open` checked timestamp `deadline` but did not reject already-expired Zenex `expiration_ledger` values before executing the swap. | **Fixed**: rejects `order.expiration_ledger < cur_ledger` and any `exit.expiration_ledger < cur_ledger` with `ZapError::Expired` (#2) up front; verified in `zenex_validation_rejects_bad_orders_and_underfunded_min_out`. |
| Z5 | Critical (prevented) | Stray Funds / Malicious Swap | Could a malicious `swap` over-pull `token_in`, pull to an unauthorized address, or drain an unrelated stray token sitting in `seidar-zap`? | **Verified under real Soroban host auth** (no `mock_all_auths` on `SeidarZap`): `run_swap` pre-authorizes ONLY `pulls` of `token_in` (each > 0, sum <= `amount`). Tests `real_auth_malicious_swap_cannot_overpull_stray_token_in`, `real_auth_malicious_swap_cannot_pull_to_unauthorized_recipient`, and `real_auth_malicious_swap_cannot_steal_unrelated_stray_token` all fail at the host auth boundary. |
| Z6 | High (prevented) | Fee-on-Transfer Input | Could a fee-on-transfer `token_in` deliver `< amount_in` and let `pulls` consume stray `token_in` held by `seidar-zap`? | **Prevented**: `pull_exact_from_user` checks `balance_after - balance_before == amount_in`, reverting `BadArgs` (#1); verified in `fee_on_transfer_input_rejected_protecting_stray_funds`. |
| Z7 | High (prevented) | Deterministic Auth with Dynamic Slippage | Soroban signs exact sub-invocation arguments; dynamic swap output breaks `user`-signed downstream calls if not isolated. | **Verified under real host auth**: `ERC-4626` / `DeFindex` deposits isolate dynamic `received` inside `seidar-zap`'s own `authorize_as_current_contract`; `SentoraDeposit` and `ZenexOpen` pass fixed `min_out` / `margin` in `user`'s signed tree while delivering positive slippage to `user` (`real_auth_user_signs_one_tree_for_erc4626_even_with_dynamic_swap_output`, `real_auth_zenex_open_with_tpsl_succeeds_in_one_user_tree_with_positive_slippage`). |
| Z8 | Medium (prevented) | Partial Swap / Partial Deposit Refunds | Could refunds leak stray funds sitting in `seidar-zap`? | **Prevented**: `unspent = amount - spent` and `leftover = received - consumed` are strictly bounded to this call's own balances (`stray_funds_are_never_swept_during_partial_swap_or_partial_deposit`). |

## Residual risks & next steps before mainnet

- **No external/professional audit yet.** Tests run against ABI-faithful mocks under real Soroban host auth (`cargo test -p seidar-zap`: **18/18 passed**), not yet against a live mainnet-fork snapshot of Upshift, DeFindex, Sentora, and Zenex v4. Run a mainnet-fork simulation + testnet dry run before mainnet deploy.
- **Phishing front-end risk:** `vault`, `market`, and `swap` are caller-supplied (so no redeploy is needed when new vaults or DEXs launch); users must trust the front end building the transaction, as with `seidar-leverage`.
- **Storage rent:** `seidar-zap` stores zero state and does not self-extend TTL; extend its code/instance TTL periodically with `contracts/scripts/extend-ttl.mjs`.
- **API/App wiring:** `services/api` and `apps/app` still execute multi-token Vault and Perps zaps via the 2-step sequential fallback until `seidar-zap` is deployed and its address is configured (e.g. `SEIDAR_ZAP_CONTRACT`).

## Build artifact (`stellar contract build --package seidar-zap`, 2026-12-10)

| Contract | Release WASM (bytes) | SHA-256 | Exports |
|---|---:|---|---|
| `zap` (`seidar_zap.wasm`) | 15,073 | `0168719b6936f0e7c15a8ad564f3149415ebd0ed33bfe6d6803ffe71b71d4a63` | `zap_vault_deposit`, `zap_vault_withdraw`, `zap_zenex_open` |
