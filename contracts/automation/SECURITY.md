# Seidar automation contracts — threat model + audit notes

Status: **not deployed, not audited.** Mainnet-fork tested (see below).
Addresses go in `services/api` env (`SEIDAR_GUARD/STRATEGY/RECEIVER/ROUTER/KEEPER`,
`SEIDAR_ACCOUNT_WASM_HASH`) after deploy + audit.

> **2026-11-12 re-audit.** These contracts were ported into `seidar/contracts/automation` and
> re-audited; `contracts/AUDIT.md` ("Automation contracts") is the findings log (A1–A10, four of them
> critical/high exploits that worked against the original code). The hardened design differs from the
> description below in three load-bearing ways, reflected inline:
> - the **strategy pins the guard and deploys its own receiver** in its constructor, and only the
>   strategy can `arm`/`settle` (so the keeper can't substitute a no-op guard, a fake receiver or its
>   own swap venue) — the swap venue is the **rule's** `router`;
> - `enforce` requires **every signer of a keeper rule to have signed** (OZ defers that check to the
>   policy);
> - an XOXNO rule is marked by **`account_id` > 0** (not `min_rate`), and a **DCA** Swap rule by
>   `max_fill` > 0 (which adds an oracle floor). `GuardParams` therefore carries `strategy`,
>   `account_id` and `max_fill`.

## Contracts

| Crate | Role |
|---|---|
| `account` | Per-user smart account: OpenZeppelin `stellar-accounts` (pinned git rev). Constructor installs one **Default** rule (id 0) whose only signer is the owner wallet (`Signer::Delegated(owner)`). Overrides `remove_context_rule` / `update_context_rule_valid_until` so **rule 0 can't be removed or expired** (A7: otherwise one click bricks the account). Not upgradeable. |
| `guard` | OZ `Policy` on every keeper rule. Each rule's params pin WHAT (action), WHEN (trigger) and the limits. The only thing that can make the keeper's signature count. |
| `strategy` | Keeper entry points: `protect` (repay), `boost`, `close`, `switch` (one guarded Blend flash loan each, then `guard.settle`), `unwind` (repay without a flash loan, for pools that stopped borrowing), `swap` (limit order / DCA slice), `compound` / `lp_exit` (Aqua), `x_repay` / `x_boost` / `x_switch` (XOXNO). It **pins the guard and deploys its own receiver** in its constructor; the keeper passes only `(account, rule_id, …)`. |
| `receiver` | Blend flash-loan callback (`exec_op`): swap the flashed asset on the rule's aggregator, send the fee to the vault and ALL the rest (plus unspent input) to the account, approve the pool for the repay/supply. Deployed by the strategy so the pair is fixed. Refuses a callback without the loan on top of what it held (`NotFunded`, A3) and requires the staged pool to be the direct caller. Separate contract because Soroban forbids re-entry. |
| `router` | A user's own swap with Seidar's fee (`swap`: user-signed, fee ≤ 1% taken from the output, rest ≥ `min_out` to the user), and the vault every Seidar fee accrues in; admin-only `claim`. |
| `blend_iface` | Blend v2 / SEP-40 / Soroswap aggregator bindings, the shared swap + fee helpers, Blend-exact health factor. |
| `fork` | Mainnet-fork test suite (real Blend Fixed v2.1, Reflector, SACs, Soroswap entries). |

## Trust model

- **Owner** (Default rule 0) can do anything, like a normal wallet. Automation
  is opt-in: the owner adds keeper rules with OZ `add_context_rule`. A keeper
  rule only counts when **every signer of the rule signed** (A1).
- **Keeper** signs only through CallContract rules guarded by `guard`. It can
  never send funds anywhere but the pool (repay / supply) or the strategy for a
  swap whose whole output must come straight back; never use a different flash
  receiver or strategy, or (limit orders) a different aggregator; never act
  before the owner's trigger. Worst case it does nothing.
- **Actions** (`GuardParams.action`; Blend actions are one `pool.flash_loan`
  from the account with the pinned receiver):

  | Action | Requests allowed | Value rule (oracle) | After (`settle`) | Trigger |
  |---|---|---|---|---|
  | Repay | Repay, WithdrawCollateral | repaid (net of flash) ≥ withdrawn − slippage | health strictly higher, or debt-free | HealthBelow (1.0, 3.0] or price |
  | Boost | SupplyCollateral (≠ flash asset) | supplied ≥ borrowed − slippage | health ≥ owner floor `min_hf` (≥ 1.1) and lower than before | HealthAbove (> floor) or price |
  | Close | Repay, WithdrawCollateral | repaid (net) ≥ swapped − slippage | debt-free | price only, one-shot |
  | Switch | Withdraw/Repay of the flashed collateral (≤ flash + MAX_FLASH_DUST in total), SupplyCollateral of `asset` | supplied ≥ withdrawn − slippage, flash ≤ `max_amount` | health ≥ `min_hf` (≥ 1.05) when in debt | price only, one-shot |
  | Approve | `token.approve(account, pool, .., expiry ≤ +16)` | — | — | — |
  | Swap | `token.transfer(account → strategy, armed amount)` | strategy must return ≥ amount × `min_rate` of `asset` (measured balance) | budget: total ≤ `max_amount` | none (limit = `min_rate`) or price |
| Compound (Aqua) | `pool.claim(account)`; AQUA `transfer(account → strategy)` of ≤ what was just claimed; `pool.deposit(account, ≤ what the account gained per token)` and its token transfers to the pool | swapped tokens deposited ≥ pulled AQUA − slippage − fee (oracle in `asset`, base asset = 1) | LP shares strictly higher | none; cooldown ≥ 720 ledgers |
| LpExit (Aqua) | `pool.withdraw(account, ≤ shares held, mins)` + its share-token `burn` | every min ≥ pro-rata reserves − slippage | fewer shares, burn consumed | price only, one-shot |
| Unwind | two `pool.submit`s from the account, in order: `WithdrawCollateral` of one asset with `to` = the strategy (≤ `max_amount` when set); then `Repay` of another asset with `spender` = the strategy, `to` = the account | repaid ≥ withdrawn − slippage − fee | health strictly higher, or debt-free | HealthBelow (1.0, 3.0] or price |

- **Phases.** `guard.arm` (strategy, before the flash) records health + the
  pool oracle for this ledger; `enforce` consumes it (same ledger, single use),
  checks trigger, cooldown, one-shot and request values, and records what it
  allowed; `guard.settle` (strategy, after the flash) consumes that and checks
  the resulting position. The receiver only executes ops staged by its pinned
  strategy in the same transaction, so every allowed flash is settled.
- **Swaps.** `guard.arm_swap` only accepts calls authenticated as the rule's
  pinned strategy; it pins the aggregator and returns the minimum output. The
  account's transfer is allowed only for exactly that armed token + amount +
  rule, this ledger; a direct keeper transfer (to itself or the strategy) is
  refused.
- **Routes.** Every swap goes through the Soroswap aggregator's
  `swap_exact_in` with a route the keeper fetched for that attempt (the split
  across Soroswap / Aqua / … pools changes block to block, so it can't be
  pinned). The aggregator pulls the whole input from the caller once —
  `token_in.transfer(caller → aggregator, amount)`, verified for Soroswap,
  Aqua and split routes by simulating mainnet
  (`services/api/scripts/aggregator-auth-probe.ts`) — and the strategy /
  receiver pre-authorize exactly that transfer. Output is measured by
  balance, never taken from the aggregator. For flash actions the aggregator
  address itself comes from the keeper: a fake one could take the flashed
  amount, but it then has to deliver at least `approve_amount`, which the
  guard's value rule bounds to the owner's slippage — the same worst case as
  a bad route on the real aggregator.
- **Fees.** Seidar's service fee is a share of each swap's output.
  Automations: `fee_bps` is fixed in the strategy at deployment (≤ 1%,
  checked in the constructor) and sent to `fee_to` (the router contract,
  which can hold any token — a fee transfer to an account without a
  trustline would fail the user's transaction). The keeper cannot change
  either. The owner's rule carries the fee it accepted
  (`GuardParams.fee_bps`, ≤ 1% at install): flash actions may lose at most
  slippage + that fee in oracle value; a Swap rule's `min_rate` is what the
  account receives after the fee. User swaps go through `router.swap`, whose
  fee rate is an argument inside the user's signed auth (≤ 1%). Accrued fees
  move only with the router admin's signature (`claim`).
- **Flash dust.** Blend mints the flash liability in d-tokens rounded up
  and burns a repay rounded down, so the flashed collateral is withdrawn and
  repaid with a margin of one d-token (`flash_dust` = d_rate/1e12 + 2
  stroops, read live; the guard accepts at most `MAX_FLASH_DUST` = 1000) and
  one extra stroop is withdrawn so the flash asset always nets a transfer to
  the account. No dust debt is left behind, and interest accruing between
  simulation and execution can't touch a balance outside the footprint.
- **Settle without a record** means no keeper rule authorized the flash
  (each guarded rule writes one in `enforce`): the owner ran the strategy
  through its own rule, or the host was only recording auth (simulation).
  Nothing is checked then — the owner may do anything.
- Install bounds: see the table; slippage ≤ 3%, oracle age ≤ 1h, price
  triggers need base ≠ quote and price > 0. Expiring orders use OZ
  `valid_until` on the rule.

## Unwind: protection where flash loans are refused

Blend counts a flash loan as a borrow (`execute_submit_with_flash_loan`
checks `Borrow` first), and a pool above status 1 refuses borrows: on ice
(2-3), frozen (4-5) and setup (6). Every flash-based action stops there
(fork: `#1206` InvalidPoolStatus). Withdraw, WithdrawCollateral and Repay
still work in every status, so an Unwind rule protects positions there:

- `receiver` = the strategy (install refuses the pool itself). Only the
  strategy can arm a round (`arm_u` requires its auth), and every round
  settles (`settle_u`).
- **Round.** `arm_u` checks the trigger against health measured now and
  records the pool oracle. The first account-authorized `submit` must be one
  `WithdrawCollateral` to the strategy (never to the keeper or anywhere
  else); the guard records its oracle value. Blend's own health check keeps
  the position at health >= 1 after it, which bounds each slice — the keeper
  repeats rounds until its target. The second must be one `Repay` of a
  different asset paid by the strategy (spender) with refunds to the account
  (`to`); its oracle value must be at least the withdrawn value minus
  slippage and fee. Any swap output beyond the repay goes to the account.
- **Outcome.** `settle_u`: health strictly higher (or debt-free). A repay in
  an asset the account owes nothing in is refunded to the account by Blend,
  so health falls and the round fails.
- **Fork** (`tests/unwind.rs`, pool status written as `set_status` would):
  a round on an on-ice and on a frozen pool (1.40 -> 1.47), rounds to a
  1.6 target (2 rounds), the value bound bracketed (96.9% of the withdrawn
  value repaid passes, 96.5% fails), no trigger, a keeper withdrawal outside
  an armed round (to itself or the strategy), install bounds. CPU ~41M per
  round.

## XOXNO lending rules

A Repay / Boost / Close / Switch rule with `account_id > 0` is an XOXNO rule:
`pool` = the XOXNO controller, `router` = the aggregator Boost swaps on,
`account_id` = the one XOXNO account (position NFT) the rule may touch. XOXNO runs repay-with-collateral and collateral
swaps itself, routing through its own swap aggregator with opaque bytes from
XOXNO's quote server, so the guard cannot check a route; it bounds the
outcome instead:

- **Arming.** Only the strategy can arm (`arm_x` requires `receiver`'s
  auth), and every strategy entry point settles. The keeper's signature on a
  direct controller call finds no armed record and fails (`#9`).
- **The op.** `enforce` pins the controller, the caller (the account), the
  account id, the function per action (`repay_debt_with_collateral` with
  `close_position = false`; `borrow` to the strategy for Boost;
  `swap_collateral` into `asset`, at most `max_amount`) and allows it once.
  Afterwards only Seidar's fee — one `withdraw` to the strategy — and, for
  Close, withdrawals back to the account itself.
- **Value.** `arm_x` and `settle_x` value the account — collateral − debt
  + its wallet balance of every position token — with XOXNO's own price
  aggregator (`quotes`, under XOXNO's per-asset staleness / deviation
  policy, so the guard prices exactly as the protocol that liquidates;
  `max_oracle_age` is unused for these rules). The value may fall by at
  most `(max_slippage_bps + fee_bps)` of the value the op swapped, and the
  fee by at most `fee_bps` of it (`#16` / `#14`).
- **Health.** As for Blend: Repay must raise health, Boost lands in
  `[min_hf, before)`, Close ends debt-free, Switch keeps `min_hf` with debt.
  XOXNO's WAD health factor is read in Seidar's 7-decimal scale.
- **Boost** does not use XOXNO's `multiply`: it only works on accounts
  opened in Multiply/Long/Short mode (`#111` on Normal accounts, `#25` on a
  mode change). The strategy borrows to itself, swaps on `router` (fee from
  the output) and supplies the output into the account; the strategy
  pre-authorizes exactly the supply's transfer into XOXNO's pool.
- **CPU.** Fork costs (of the 100M network limit): repay ~65M, switch
  ~70M, close ~60M, boost ~45M; on a 4-leg account (XLM + USDC collateral,
  USDC + XLM debt) repay and switch ~75M. One batched `quotes` read per
  phase, and the guard computes health itself (collateral x price x
  liquidation threshold over debt x price, checked against the
  controller's to 0.1% in the fork tests) instead of calling
  `get_health_factor`, which re-prices every leg. Accounts with more
  assets cost ~5M per extra leg: re-check before enabling them.

## Re-entry design note

Soroban forbids contract re-entry. `guard.enforce` runs inside the pool's own
call (pool → account.`__check_auth` → guard), so it cannot read the pool; it
reads only (a) the health snapshot `arm()` wrote earlier in the same ledger
and (b) the oracle + token contracts. A keeper arming a different contract
gains nothing: `enforce` trusts only records the installed guard computed.

## Verified on a mainnet fork (`cargo test -p seidar-fork-tests`)

Real mainnet ledger entries (Blend Fixed v2.1 `CBAKAZ…`, Reflector, XLM/USDC
SACs, Soroswap router/factory/pairs, the Soroswap aggregator `CARVQXFP…` and
the Aqua pools of the live routes it quoted) via
`services/api/scripts/fork-snapshot.ts` (`fork/tests/protect.rs`,
`fork/tests/actions.rs`), plus a live testnet run of the real keeper
(`services/api/scripts/automation-live-e2e.ts`: protection, boost on price,
limit order, stop loss — all executed on-chain). 56 fork tests:

- Repay: protection on health (1.40 → higher, debt falls, ~29M CPU), repay
  on target price; refused when not triggered (`#4`), on a value skim (`#6`),
  inside the cooldown (`#7`), and a direct keeper `pool.submit` withdrawal.
- Boost: on health and on price; refused below the trigger, before the price,
  and when the result would fall below the owner floor (`#12`).
- Close: stop loss to collateral, take profit to the debt asset (debt-free
  after); refused before the price, when debt would remain (`#13`), and when
  one swap would lose more than the slippage bound (`#6`).
- Switch: XLM → USDC collateral on price, then refused as spent (`#10`);
  refused over the owner amount (`#14`) and before the price.
- Swap: limit order fills at/above the limit with all output to the account,
  partial fills up to the budget then refused, refused below the limit and
  over budget; a keeper transfer to itself or an un-armed pull to the
  strategy is refused.
- Routes: every action swaps on the aggregator along a route captured live
  (protect: Aqua; boost: Soroswap split over two paths; close: one Soroswap
  pair; repay on price: half Soroswap, half Aqua; switch: Aqua). One limit
  order fills along all four route shapes for the same pair. Refused: a
  route for the reverse pair and one leaving input unswapped (aggregator
  `BadRoute`), an empty route, and a flash through a fake aggregator that
  keeps the input and claims a huge output (output is measured; the
  position is untouched).
- Fees (`fork/tests/fees.rs`): a repay sends exactly 0.3% of the swap output
  to the vault; a limit order's fee comes off the output and the owner's
  limit still holds; router user swaps along three route shapes keep
  exactly their 0.25%; refused: a router fee above 1%, a net below the
  user's minimum, a fee claim without the admin, a strategy deployed with a
  fee above 1%, and a rule accepting a fee above 1%.
- Aqua LP (`fork/tests/lp.rs`, real XLM/USDC pool, share token, reward
  state and Reflector's Stellar oracle): a compound claims AQUA, swaps it to
  both pool tokens along live Aqua routes and redeposits — LP shares grow
  (~50M CPU); refused inside the cooldown (`#7`). An LP stop loss withdraws
  every share at/above the pro-rata minimums once the price falls through
  the stop, then the rule is spent; refused before the price (`#4`) and with
  minimums under the slippage bound (`#6`). A Compound rule cannot authorize
  a withdrawal; unsafe LP rules (compound cooldown < 720, LpExit without a
  price trigger or not one-shot) are rejected at install.
- XOXNO (`fork/tests/xoxno.rs`, the real controller, hub 1 / spoke 1 XLM
  and USDC pools, price aggregator and swap router with live route bytes):
  repay with collateral on health (1.38 → 1.70, 0.3% fee to the vault), close
  on price (debt-free, the rest of the XLM back in the account), collateral
  switch XLM → USDC on price, boost on health through the Soroswap
  aggregator; refused when not triggered, below the boost floor, for a rule
  bound to another account id, and a direct controller withdrawal under the
  keeper's signature. Repay and switch also run on a 4-leg account inside
  the CPU limit.
- Unsafe rules are rejected at install (floor < 1.1, Close without a price
  trigger or not one-shot, Swap without a rate, slippage > 3%, trigger > 3.0,
  fee > 1%).

The fork runs at protocol 28 (soroban-sdk 28 host cap; mainnet is at 29).

## Before mainnet

- **Completed in fourth-pass pre-mainnet upgrade (2026-12-13, verified by 107 mainnet-fork tests in `contracts/AUDIT.md`):**
  1. **Admin-adjustable strategy fees + separate DCA fee with grandfathering:** `seidar_strategy` now supports `admin`, `set_fee`, `set_dca_fee`, and 2-step `set_admin`/`accept_admin` hard-capped at `<= MAX_FEE_BPS` (`100 bps` = `1.00%`). Existing user rules are grandfathered at `min(strategy_fee, GuardParams.fee_bps)`: lowering fees immediately benefits existing rules and tightens slippage bounds, while raising fees above an older rule's cap lets that rule keep executing cleanly at its signed rate (zero broken orders, zero rug risk).
  2. **Debt Switch (`Action::DebtSwitch`):** implemented and mainnet-fork verified on both **Blend** (`strategy::debt_switch`, 50.7M CPU) and **XOXNO** (`strategy::x_debt_switch` via XOXNO's native `swap_debt`, 74.0M CPU), with unified `GuardParams` semantics (`sell = Some(old_debt)`, `asset = new_debt`, `max_amount` in `old_debt` units, `min_hf >= 1.05`, one-shot 99% floor, and over-borrow extraction protection), plus keeper execution wired in `services/api/src/keeper.ts`.
  3. **Multi-DEX LP Exit / Take-Profit (`Action::LpExit`, `GuardParams.lp_dex`):** supports all **7** Stellar DEX LP venues — **Aqua (0)**, **Soroswap (1)**, **Phoenix (2)**, **Comet (3)**, **Curve (4)**, **Aqua CLMM (5)** (pinned `lp_tick_lower < lp_tick_upper`, principal + automatic accrued fee claim), and **Sushi V3 (6)** (pinned NFT `lp_token_id`, atomic `decrease_liquidity` + `collect` with `recipient == account` and `tokens_owed == 0` verified in `settle_lp`) — for both Stop-Loss (`PriceBelow`) and Take-Profit (`PriceAbove`), with universal post-exit balance-delta verification in `settle_lp` and keeper execution wired in `services/api/src/keeper-lp.ts`.
  4. **Instance & persistent TTL extensions + self-aliasing hardening** across all 5 automation contracts (`account`, `guard`, `strategy`, `receiver`, `router`).
- **Remaining before live mainnet deploy:**
  - Add frontend plan builder UI (`apps/app`) for `DebtSwitch` and non-Aqua `LpExit` venues (`services/api` keeper + `automation-rules.ts` are already wired and tested).
  - External audit of `guard`, `strategy`, `receiver`, `router`, and the OZ rev in use.
  - Re-run the fork suite on a fresh snapshot and against every pool enabled.
  - Deploy (only after explicit owner sign-off), pin WASM hashes + addresses in `configs/networks.json`.
