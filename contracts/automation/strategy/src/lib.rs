#![no_std]
//! Seidar strategy — the keeper's entry points. Each one runs a single
//! guarded action for a Seidar smart account: the guard arms it (only this
//! strategy can), the account's authorization goes through the owner's keeper
//! rules -> guard.enforce, and every action ends with the guard's settle.
//!
//! What the keeper chooses: which rule, the sizes, the aggregator route and
//! the minimums. What it cannot: the pool, the swap venue, the flash
//! receiver or the guard (the rule and this contract pin them), the fee
//! (fixed at deployment), or where the output goes (always the account).
//!
//! Blend actions are one flash loan from the account with this strategy's
//! own receiver as callback (`receiver.exec_op` swaps the flashed asset on
//! the rule's aggregator, sends all output to the account and approves the
//! pool to pull `approve_amount` of it):
//!   protect  flash collateral -> debt:  [Repay(debt), WithdrawCollateral(c), Repay(c)]
//!            (the flash leg is withdrawn + repaid with a flash_dust margin;
//!            one extra stroop is withdrawn so the flash asset always nets a
//!            transfer to the account — otherwise interest accruing between
//!            simulation and execution can flip Blend's rounding and touch
//!            the account's balance outside the simulated footprint)
//!   boost    flash debt -> collateral:  [SupplyCollateral(c)]          (keeps the borrow)
//!   close    like protect + the rest of the collateral withdrawn to the account
//!   switch   flash collateral A -> B:   [WithdrawCollateral(A), Repay(A), SupplyCollateral(B)]
//! After the flash loan the strategy reverts unless the receiver ran the
//! staged op (a pool that never calls back), then calls guard.settle.
//!
//! unwind is protection without a flash loan, for pools whose status stops
//! borrowing: guard.arm_u -> pool.submit(account -> here: WithdrawCollateral)
//! -> swap (fee from the output) -> pool.submit(Repay, paid from here, refund
//! to the account) -> rest of the output to the account -> guard.settle_u.
//!
//! swap is a hands-off limit order / DCA slice: guard.arm_swap pins the
//! aggregator and the minimum output, the account's tokens come in (guard:
//! exactly the armed amount), the strategy swaps and sends the whole output
//! (and any unspent input) to the account.
//!
//! Aqua LP: compound (claim -> pull rewards -> swap -> deposit what the
//! account gained -> shares must grow) and lp_exit (withdraw every share once
//! the price trigger fires). XOXNO lending: x_repay / x_boost / x_switch, the
//! controller runs the op; the guard bounds the outcome in settle_x.
//!
//! Seidar's service fee — `fee_bps` of each swap's output, sent to `fee_to`
//! (the Seidar router, which can hold any token) — is fixed when the strategy
//! is deployed; the owner's rule carries the fee it accepted
//! (GuardParams.fee_bps) inside the guard's value bound.

use seidar_automation_iface::xoxno::{HubAssetKey, XoxnoClient};
use seidar_automation_iface::{
    flash_dust, swap_with_fee, AquaPoolClient, BlendPoolClient, FlashLoan, FlashReceiverClient, Request, Route, Staged,
    MAX_FEE_BPS, REQ_REPAY, REQ_SUPPLY_COLLATERAL, REQ_WITHDRAW_COLLATERAL,
};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, vec, Address, Bytes,
    BytesN, Env, IntoVal, Symbol, Val, Vec,
};

#[contracttype]
#[derive(Clone)]
enum Key {
    /// (guard, receiver, fee_to, fee_bps), fixed at deployment.
    Config,
}

/// One compound swap: `amount_in` of the reward into `token_out`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CompoundSwap {
    pub token_out: Address,
    pub amount_in: i128,
    pub routes: Vec<Route>,
    pub min_out: i128,
}

/// The guard's Action, mirrored variant for variant (decodes its record).
#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GuardAction {
    Repay,
    Boost,
    Close,
    Switch,
    Approve,
    Swap,
    Compound,
    LpExit,
    Unwind,
}

/// The guard's LP record, as arm_lp returns it (same field names/types).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct LpArmed {
    pub rule_id: u32,
    pub action: GuardAction,
    pub ledger: u32,
    pub pool: Address,
    pub router: Address,
    pub share_token: Address,
    pub shares_before: i128,
    pub tokens: Vec<Address>,
    pub balances_before: Vec<i128>,
    pub reserves: Vec<i128>,
    pub total_shares: i128,
    pub reward_token: Address,
    pub reward_before: i128,
    pub claimed: i128,
    pub pulled: i128,
    pub pull_armed: bool,
    pub deposit: Vec<i128>,
    pub burn: i128,
    pub fired: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub guard: Address,
    pub receiver: Address,
    pub fee_to: Address,
    pub fee_bps: u32,
}

fn config(e: &Env) -> Config {
    e.storage().instance().get(&Key::Config).unwrap()
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum StrategyError {
    BadArgs = 1,
    BadPath = 3,
    InsufficientOutput = 4,
    /// The pool returned without running the staged swap.
    NotExecuted = 5,
}

#[contractevent]
pub struct Executed {
    #[topic]
    pub account: Address,
    #[topic]
    pub kind: Symbol,
    pub amount_in: i128,
    pub amount_out: i128,
    pub health_after: i128,
}

fn check_route(e: &Env, routes: &Vec<Route>, from: &Address, to: &Address) {
    if routes.is_empty() || from == to {
        panic_with_error!(e, StrategyError::BadPath);
    }
}

fn check_deadline(e: &Env, deadline: u64) {
    if e.ledger().timestamp() > deadline {
        panic_with_error!(e, StrategyError::BadArgs);
    }
}

fn add(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_add(b).unwrap_or_else(|| panic_with_error!(e, StrategyError::BadArgs))
}

/// guard.arm -> build the op on the rule's pool / aggregator -> receiver.stage
/// -> pool.flash_loan -> (the receiver must have run) -> guard.settle.
fn run_flash(
    e: &Env,
    account: &Address,
    rule_id: u32,
    build: impl FnOnce(&Address, &Address, &Config) -> (Staged, Vec<Request>),
) -> i128 {
    let cfg = config(e);
    let (pool, aggregator): (Address, Address) = e.invoke_contract(
        &cfg.guard,
        &Symbol::new(e, "arm"),
        (account.clone(), rule_id, cfg.receiver.clone()).into_val(e),
    );
    let (staged, requests) = build(&pool, &aggregator, &cfg);
    let flash = FlashLoan { contract: cfg.receiver.clone(), asset: staged.flash_asset.clone(), amount: staged.amount };
    let rc = FlashReceiverClient::new(e, &cfg.receiver);
    rc.stage(&staged);
    BlendPoolClient::new(e, &pool).flash_loan(account, &flash, &requests);
    if rc.pending() {
        panic_with_error!(e, StrategyError::NotExecuted);
    }
    e.invoke_contract(&cfg.guard, &Symbol::new(e, "settle"), vec![e, account.into_val(e)])
}

#[allow(clippy::too_many_arguments)]
fn staged(
    cfg: &Config,
    account: &Address,
    pool: &Address,
    aggregator: &Address,
    flash_asset: &Address,
    amount: i128,
    out_asset: &Address,
    routes: Vec<Route>,
    min_out: i128,
    approve_amount: i128,
    deadline: u64,
    approve_expiry: u32,
) -> Staged {
    Staged {
        account: account.clone(),
        pool: pool.clone(),
        aggregator: aggregator.clone(),
        flash_asset: flash_asset.clone(),
        amount,
        out_asset: out_asset.clone(),
        routes,
        min_out,
        approve_amount,
        deadline,
        approve_expiry,
        fee_bps: cfg.fee_bps,
        fee_to: cfg.fee_to.clone(),
    }
}

fn arm_x(e: &Env, guard: &Address, account: &Address, rule_id: u32) -> (u64, Address, Address) {
    e.invoke_contract(guard, &Symbol::new(e, "arm_x"), (account.clone(), rule_id).into_val(e))
}

fn settle_x(e: &Env, guard: &Address, account: &Address) -> i128 {
    e.invoke_contract(guard, &Symbol::new(e, "settle_x"), vec![e, account.into_val(e)])
}

/// Seidar's fee on an XOXNO op: `fee_bps` of `base` raw units of `key`,
/// withdrawn from the position to this contract and forwarded to fee_to.
fn x_fee(e: &Env, ctl: &XoxnoClient, account: &Address, id: u64, key: &HubAssetKey, base: i128) -> i128 {
    let cfg = config(e);
    let amt = base.checked_mul(cfg.fee_bps as i128).unwrap_or_else(|| panic_with_error!(e, StrategyError::BadArgs)) / 10_000;
    if amt <= 0 {
        return 0;
    }
    let me = e.current_contract_address();
    ctl.withdraw(account, &id, &vec![e, (key.clone(), amt)], &Some(me.clone()));
    token::Client::new(e, &key.asset).transfer(&me, &cfg.fee_to, &amt);
    amt
}

/// Send `amount` of `token` held here to `to` (no-op for 0).
fn pay(e: &Env, token: &Address, to: &Address, amount: i128) {
    if amount > 0 {
        token::Client::new(e, token).transfer(&e.current_contract_address(), to, &amount);
    }
}

#[contract]
pub struct SeidarStrategy;

#[contractimpl]
impl SeidarStrategy {
    /// Deploys this strategy's own flash receiver from `receiver_wasm`, so
    /// the receiver (which only runs ops this strategy staged) can't be
    /// swapped for another.
    pub fn __constructor(e: Env, guard: Address, fee_to: Address, fee_bps: u32, receiver_wasm: BytesN<32>) {
        if fee_bps > MAX_FEE_BPS {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        let receiver = e
            .deployer()
            .with_current_contract(BytesN::from_array(&e, &[0u8; 32]))
            .deploy_v2(receiver_wasm, (e.current_contract_address(),));
        e.storage().instance().set(&Key::Config, &Config { guard, receiver, fee_to, fee_bps });
    }

    /// (guard, receiver, fee_to, fee_bps), fixed at deployment.
    pub fn config(e: Env) -> Config {
        config(&e)
    }

    /// Seidar's service fee on every swap output: (fee_to, fee_bps).
    pub fn fee(e: Env) -> (Address, u32) {
        let c = config(&e);
        (c.fee_to, c.fee_bps)
    }

    /// Repay `repay` of `debt` with `withdraw` of `collateral` (Repay rule `rule_id`).
    #[allow(clippy::too_many_arguments)]
    pub fn protect(
        e: Env,
        account: Address,
        rule_id: u32,
        collateral: Address,
        withdraw: i128,
        debt: Address,
        repay: i128,
        routes: Vec<Route>,
        min_out: i128,
        deadline: u64,
        approve_expiry: u32,
    ) -> i128 {
        if withdraw <= 0 || repay <= 0 || min_out < repay {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_route(&e, &routes, &collateral, &debt);
        check_deadline(&e, deadline);
        let after = run_flash(&e, &account, rule_id, |pool, agg, cfg| {
            let cancel = add(&e, withdraw, flash_dust(&e, pool, &collateral));
            let requests = vec![
                &e,
                Request { request_type: REQ_REPAY, address: debt.clone(), amount: repay },
                Request { request_type: REQ_WITHDRAW_COLLATERAL, address: collateral.clone(), amount: add(&e, cancel, 1) },
                Request { request_type: REQ_REPAY, address: collateral.clone(), amount: cancel },
            ];
            (staged(cfg, &account, pool, agg, &collateral, withdraw, &debt, routes, min_out, repay, deadline, approve_expiry), requests)
        });
        Executed { account, kind: Symbol::new(&e, "repay"), amount_in: withdraw, amount_out: repay, health_after: after }.publish(&e);
        after
    }

    /// Borrow `borrow` of `debt`, swap it to `collateral`, supply `supply` (Boost rule).
    #[allow(clippy::too_many_arguments)]
    pub fn boost(
        e: Env,
        account: Address,
        rule_id: u32,
        debt: Address,
        borrow: i128,
        collateral: Address,
        supply: i128,
        routes: Vec<Route>,
        min_out: i128,
        deadline: u64,
        approve_expiry: u32,
    ) -> i128 {
        if borrow <= 0 || supply <= 0 || min_out < supply {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_route(&e, &routes, &debt, &collateral);
        check_deadline(&e, deadline);
        let after = run_flash(&e, &account, rule_id, |pool, agg, cfg| {
            let requests = vec![&e, Request { request_type: REQ_SUPPLY_COLLATERAL, address: collateral.clone(), amount: supply }];
            (staged(cfg, &account, pool, agg, &debt, borrow, &collateral, routes, min_out, supply, deadline, approve_expiry), requests)
        });
        Executed { account, kind: Symbol::new(&e, "boost"), amount_in: borrow, amount_out: supply, health_after: after }.publish(&e);
        after
    }

    /// Close the position (Close rule): swap `withdraw` collateral to repay
    /// all debt, and withdraw `rest` more collateral to the account.
    #[allow(clippy::too_many_arguments)]
    pub fn close(
        e: Env,
        account: Address,
        rule_id: u32,
        collateral: Address,
        withdraw: i128,
        rest: i128,
        debt: Address,
        repay: i128,
        routes: Vec<Route>,
        min_out: i128,
        deadline: u64,
        approve_expiry: u32,
    ) -> i128 {
        if withdraw <= 0 || rest < 0 || repay <= 0 || min_out < repay {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_route(&e, &routes, &collateral, &debt);
        check_deadline(&e, deadline);
        let after = run_flash(&e, &account, rule_id, |pool, agg, cfg| {
            let cancel = add(&e, withdraw, flash_dust(&e, pool, &collateral));
            let requests = vec![
                &e,
                Request { request_type: REQ_REPAY, address: debt.clone(), amount: repay },
                Request { request_type: REQ_WITHDRAW_COLLATERAL, address: collateral.clone(), amount: add(&e, add(&e, cancel, 1), rest) },
                Request { request_type: REQ_REPAY, address: collateral.clone(), amount: cancel },
            ];
            (staged(cfg, &account, pool, agg, &collateral, withdraw, &debt, routes, min_out, repay, deadline, approve_expiry), requests)
        });
        Executed { account, kind: Symbol::new(&e, "close"), amount_in: add(&e, withdraw, rest), amount_out: repay, health_after: after }
            .publish(&e);
        after
    }

    /// Move `amount` of collateral `from` into `supply` of collateral `to`
    /// (Switch rule).
    #[allow(clippy::too_many_arguments)]
    pub fn switch(
        e: Env,
        account: Address,
        rule_id: u32,
        from: Address,
        amount: i128,
        to: Address,
        supply: i128,
        routes: Vec<Route>,
        min_out: i128,
        deadline: u64,
        approve_expiry: u32,
    ) -> i128 {
        if amount <= 0 || supply <= 0 || min_out < supply {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_route(&e, &routes, &from, &to);
        check_deadline(&e, deadline);
        let after = run_flash(&e, &account, rule_id, |pool, agg, cfg| {
            let cancel = add(&e, amount, flash_dust(&e, pool, &from));
            let requests = vec![
                &e,
                Request { request_type: REQ_WITHDRAW_COLLATERAL, address: from.clone(), amount: add(&e, cancel, 1) },
                Request { request_type: REQ_REPAY, address: from.clone(), amount: cancel },
                Request { request_type: REQ_SUPPLY_COLLATERAL, address: to.clone(), amount: supply },
            ];
            (staged(cfg, &account, pool, agg, &from, amount, &to, routes, min_out, supply, deadline, approve_expiry), requests)
        });
        Executed { account, kind: Symbol::new(&e, "switch"), amount_in: amount, amount_out: supply, health_after: after }.publish(&e);
        after
    }

    /// One Unwind round (Unwind rule `rule_id`): withdraw `withdraw` of
    /// `collateral` here, swap it to `debt` along the keeper's `routes` (at
    /// least `min_out` after the fee), repay `repay` of it (fixed up front:
    /// the account's auth covers the submit verbatim) and send the rest of
    /// the output to the account. Returns the health after.
    #[allow(clippy::too_many_arguments)]
    pub fn unwind(
        e: Env,
        account: Address,
        rule_id: u32,
        collateral: Address,
        withdraw: i128,
        debt: Address,
        repay: i128,
        routes: Vec<Route>,
        min_out: i128,
        deadline: u64,
    ) -> i128 {
        if withdraw <= 0 || repay <= 0 || min_out < repay {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_deadline(&e, deadline);
        check_route(&e, &routes, &collateral, &debt);
        let cfg = config(&e);
        let (pool, aggregator, _): (Address, Address, i128) =
            e.invoke_contract(&cfg.guard, &Symbol::new(&e, "arm_u"), (account.clone(), rule_id).into_val(&e));
        let me = e.current_contract_address();
        let blend = BlendPoolClient::new(&e, &pool);
        let coll = token::Client::new(&e, &collateral);
        let before = coll.balance(&me);
        blend.submit(
            &account,
            &account,
            &me,
            &vec![&e, Request { request_type: REQ_WITHDRAW_COLLATERAL, address: collateral.clone(), amount: withdraw }],
        );
        let got = coll.balance(&me) - before;
        if got <= 0 {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        let s = swap_with_fee(&e, &aggregator, &collateral, got, &debt, min_out, &routes, cfg.fee_bps, &cfg.fee_to)
            .unwrap_or_else(|| panic_with_error!(&e, StrategyError::BadPath));
        if s.net < min_out {
            panic_with_error!(&e, StrategyError::InsufficientOutput);
        }
        // Blend pulls the repay from this contract (spender).
        e.authorize_as_current_contract(vec![
            &e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: debt.clone(),
                    fn_name: Symbol::new(&e, "transfer"),
                    args: (me.clone(), pool.clone(), repay).into_val(&e),
                },
                sub_invocations: Vec::new(&e),
            }),
        ]);
        blend.submit(&account, &me, &account, &vec![&e, Request { request_type: REQ_REPAY, address: debt.clone(), amount: repay }]);
        pay(&e, &debt, &account, s.net - repay);
        pay(&e, &collateral, &account, s.unspent);
        let after: i128 = e.invoke_contract(&cfg.guard, &Symbol::new(&e, "settle_u"), vec![&e, account.into_val(&e)]);
        Executed { account, kind: Symbol::new(&e, "unwind"), amount_in: got, amount_out: repay, health_after: after }.publish(&e);
        after
    }

    /// Auto-compound an Aqua pool's rewards (Compound rule `rule_id`):
    /// claim, swap the slices the keeper sized, deposit what the account
    /// gained back into the pool. Returns the account's LP shares after.
    pub fn compound(
        e: Env,
        account: Address,
        rule_id: u32,
        reward_token: Address,
        swaps: Vec<CompoundSwap>,
        min_shares: u128,
        deadline: u64,
    ) -> i128 {
        check_deadline(&e, deadline);
        let cfg = config(&e);
        let armed: LpArmed =
            e.invoke_contract(&cfg.guard, &Symbol::new(&e, "arm_lp"), (account.clone(), rule_id, reward_token.clone()).into_val(&e));
        if armed.action != GuardAction::Compound {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        let aqua = AquaPoolClient::new(&e, &armed.pool);
        aqua.claim(&account);
        let mut pull = 0i128;
        for sw in swaps.iter() {
            if sw.amount_in <= 0 || sw.token_out == reward_token || !armed.tokens.contains(&sw.token_out) {
                panic_with_error!(&e, StrategyError::BadArgs);
            }
            check_route(&e, &sw.routes, &reward_token, &sw.token_out);
            pull = add(&e, pull, sw.amount_in);
        }
        if pull > 0 {
            let _: i128 = e.invoke_contract(&cfg.guard, &Symbol::new(&e, "arm_pull"), (account.clone(), rule_id, pull).into_val(&e));
            let me = e.current_contract_address();
            token::Client::new(&e, &reward_token).transfer(&account, &me, &pull);
            for sw in swaps.iter() {
                let s = swap_with_fee(&e, &armed.router, &reward_token, sw.amount_in, &sw.token_out, sw.min_out, &sw.routes, cfg.fee_bps, &cfg.fee_to)
                    .unwrap_or_else(|| panic_with_error!(&e, StrategyError::BadPath));
                if s.net < sw.min_out || s.net <= 0 {
                    panic_with_error!(&e, StrategyError::InsufficientOutput);
                }
                pay(&e, &sw.token_out, &account, s.net);
                pay(&e, &reward_token, &account, s.unspent);
            }
        }
        // Deposit exactly what the account gained in each pool token.
        let mut amounts: Vec<i128> = Vec::new(&e);
        let mut desired: Vec<u128> = Vec::new(&e);
        for (i, t) in armed.tokens.iter().enumerate() {
            let gained = token::Client::new(&e, &t).balance(&account) - armed.balances_before.get(i as u32).unwrap();
            let a = if gained > 0 { gained } else { 0 };
            amounts.push_back(a);
            desired.push_back(a as u128);
        }
        let _: Val = e.invoke_contract(&cfg.guard, &Symbol::new(&e, "arm_deposit"), (account.clone(), rule_id, amounts).into_val(&e));
        aqua.deposit(&account, &desired, &min_shares);
        let after: i128 = e.invoke_contract(&cfg.guard, &Symbol::new(&e, "settle_lp"), (account.clone(), rule_id).into_val(&e));
        Executed { account, kind: Symbol::new(&e, "compound"), amount_in: pull, amount_out: after - armed.shares_before, health_after: after }
            .publish(&e);
        after
    }

    /// LP stop loss (LpExit rule `rule_id`): withdraw all of the account's
    /// shares from the rule's Aqua pool once the guard's price trigger fires.
    /// `min_amounts` (pool order) must meet the guard's pro-rata bound.
    pub fn lp_exit(e: Env, account: Address, rule_id: u32, min_amounts: Vec<u128>) -> i128 {
        let cfg = config(&e);
        let armed: LpArmed = e.invoke_contract(
            &cfg.guard,
            &Symbol::new(&e, "arm_lp"),
            (account.clone(), rule_id, e.current_contract_address()).into_val(&e),
        );
        if armed.action != GuardAction::LpExit || armed.shares_before <= 0 {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        AquaPoolClient::new(&e, &armed.pool).withdraw(&account, &(armed.shares_before as u128), &min_amounts);
        let after: i128 = e.invoke_contract(&cfg.guard, &Symbol::new(&e, "settle_lp"), (account.clone(), rule_id).into_val(&e));
        Executed { account, kind: Symbol::new(&e, "lp_exit"), amount_in: armed.shares_before, amount_out: 0, health_after: after }
            .publish(&e);
        after
    }

    /// Hands-off limit order or DCA slice (Swap rule `rule_id`): sell
    /// `amount` of `token_in` for `token_out` along the keeper's aggregator
    /// `routes`; the whole output goes to the account.
    #[allow(clippy::too_many_arguments)]
    pub fn swap(
        e: Env,
        account: Address,
        rule_id: u32,
        token_in: Address,
        token_out: Address,
        amount: i128,
        routes: Vec<Route>,
        deadline: u64,
    ) -> i128 {
        if amount <= 0 {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_deadline(&e, deadline);
        check_route(&e, &routes, &token_in, &token_out);
        let cfg = config(&e);
        let me = e.current_contract_address();
        let (aggregator, min_out): (Address, i128) = e.invoke_contract(
            &cfg.guard,
            &Symbol::new(&e, "arm_swap"),
            (account.clone(), rule_id, token_in.clone(), token_out.clone(), amount).into_val(&e),
        );
        // Pull exactly the armed amount (account auth -> guard Swap rule).
        token::Client::new(&e, &token_in).transfer(&account, &me, &amount);
        // The guard's minimum is what the account must receive, after the fee.
        let s = swap_with_fee(&e, &aggregator, &token_in, amount, &token_out, min_out, &routes, cfg.fee_bps, &cfg.fee_to)
            .unwrap_or_else(|| panic_with_error!(&e, StrategyError::BadPath));
        if s.net < min_out || s.net <= 0 {
            panic_with_error!(&e, StrategyError::InsufficientOutput);
        }
        pay(&e, &token_out, &account, s.net);
        pay(&e, &token_in, &account, s.unspent);
        let _: Val = e.invoke_contract(
            &cfg.guard,
            &Symbol::new(&e, "settle_swap"),
            (account.clone(), rule_id).into_val(&e),
        );
        Executed { account, kind: Symbol::new(&e, "swap"), amount_in: amount, amount_out: s.net, health_after: i128::MAX }
            .publish(&e);
        s.net
    }

    /// XOXNO: repay `debt` with `amount` of `collateral` (Repay rule), or
    /// with `close` (Close rule) repay it all and withdraw every remaining
    /// collateral back to the account.
    #[allow(clippy::too_many_arguments)]
    pub fn x_repay(
        e: Env,
        account: Address,
        rule_id: u32,
        collateral: HubAssetKey,
        amount: i128,
        debt: HubAssetKey,
        swap: Bytes,
        close: bool,
    ) -> i128 {
        if amount <= 0 || collateral == debt {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        let cfg = config(&e);
        let (id, _, controller) = arm_x(&e, &cfg.guard, &account, rule_id);
        let ctl = XoxnoClient::new(&e, &controller);
        ctl.repay_debt_with_collateral(&account, &id, &collateral, &amount, &debt, &swap, &false);
        x_fee(&e, &ctl, &account, id, &collateral, amount);
        if close {
            // XOXNO withdraws everything for an amount of 0.
            let (colls, _) = ctl.get_account_positions(&id);
            let mut rest = Vec::new(&e);
            for k in colls.keys().iter() {
                rest.push_back((k, 0i128));
            }
            if !rest.is_empty() {
                ctl.withdraw(&account, &id, &rest, &None);
            }
        }
        let hf = settle_x(&e, &cfg.guard, &account);
        let kind = if close { "x_close" } else { "x_repay" };
        Executed { account, kind: Symbol::new(&e, kind), amount_in: amount, amount_out: 0, health_after: hf }.publish(&e);
        hf
    }

    /// XOXNO: borrow `debt_amount` more `debt` to this contract, swap it to
    /// `collateral` on the rule's aggregator and supply the output into the
    /// account on its own spoke (Boost rule).
    #[allow(clippy::too_many_arguments)]
    pub fn x_boost(
        e: Env,
        account: Address,
        rule_id: u32,
        debt: HubAssetKey,
        debt_amount: i128,
        collateral: HubAssetKey,
        routes: Vec<Route>,
        min_out: i128,
    ) -> i128 {
        if debt_amount <= 0 || min_out <= 0 || collateral == debt {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        check_route(&e, &routes, &debt.asset, &collateral.asset);
        let cfg = config(&e);
        let (id, aggregator, controller) = arm_x(&e, &cfg.guard, &account, rule_id);
        let ctl = XoxnoClient::new(&e, &controller);
        let me = e.current_contract_address();
        ctl.borrow(&account, &id, &vec![&e, (debt.clone(), debt_amount)], &Some(me.clone()));
        let s = swap_with_fee(&e, &aggregator, &debt.asset, debt_amount, &collateral.asset, min_out, &routes, cfg.fee_bps, &cfg.fee_to)
            .unwrap_or_else(|| panic_with_error!(&e, StrategyError::BadPath));
        if s.net < min_out {
            panic_with_error!(&e, StrategyError::InsufficientOutput);
        }
        // Borrowed input the swap left belongs to the account.
        pay(&e, &debt.asset, &account, s.unspent);
        let spoke = ctl.get_account_attributes(&id).spoke_id;
        // The controller pays the supply into its pool from this contract.
        e.authorize_as_current_contract(vec![
            &e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: collateral.asset.clone(),
                    fn_name: Symbol::new(&e, "transfer"),
                    args: (me.clone(), ctl.get_pool_address(), s.net).into_val(&e),
                },
                sub_invocations: Vec::new(&e),
            }),
        ]);
        ctl.supply(&me, &id, &spoke, &vec![&e, (collateral, s.net)]);
        let hf = settle_x(&e, &cfg.guard, &account);
        Executed { account, kind: Symbol::new(&e, "x_boost"), amount_in: debt_amount, amount_out: s.net, health_after: hf }
            .publish(&e);
        hf
    }

    /// XOXNO: move `amount` of collateral `current` into `new` (Switch
    /// rule). `quoted_out` is the route's quoted output of `new`; Seidar's
    /// fee is fee_bps of it, withdrawn from the new collateral (the guard
    /// caps the fee at fee_bps of the value swapped, whatever is quoted).
    #[allow(clippy::too_many_arguments)]
    pub fn x_switch(
        e: Env,
        account: Address,
        rule_id: u32,
        current: HubAssetKey,
        amount: i128,
        new: HubAssetKey,
        swap: Bytes,
        quoted_out: i128,
    ) -> i128 {
        if amount <= 0 || quoted_out <= 0 || current == new {
            panic_with_error!(&e, StrategyError::BadArgs);
        }
        let cfg = config(&e);
        let (id, _, controller) = arm_x(&e, &cfg.guard, &account, rule_id);
        let ctl = XoxnoClient::new(&e, &controller);
        ctl.swap_collateral(&account, &id, &current, &amount, &new, &swap);
        x_fee(&e, &ctl, &account, id, &new, quoted_out);
        let hf = settle_x(&e, &cfg.guard, &account);
        Executed { account, kind: Symbol::new(&e, "x_switch"), amount_in: amount, amount_out: quoted_out, health_after: hf }
            .publish(&e);
        hf
    }
}
