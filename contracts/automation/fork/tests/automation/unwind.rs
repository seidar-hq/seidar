//! Unwind (protection without a flash loan) on a mainnet fork, with the real
//! Blend Fixed v2.1 pool put on ice / frozen by its admin. Blend counts a
//! flash loan as a borrow, so the flash-based protection stops there; an
//! Unwind round withdraws a slice of collateral to the strategy, swaps it and
//! repays, and the guard holds each round to its value and health rules.





use crate::common::*;
use seidar_automation_iface::{BlendPoolClient, FlashLoan, Request, REQ_REPAY, REQ_WITHDRAW_COLLATERAL};
use seidar_guard::{Action, GuardParams, Trigger};
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{testutils::Address as _, vec, xdr::SorobanAuthorizationEntry, Address, IntoVal, Symbol, Vec};

/// Blend v2 statuses: 2 = admin on ice, 4 = admin frozen.
const ON_ICE: u32 = 2;
const FROZEN: u32 = 4;

struct Un {
    s: Setup,
    rule: u32,
}

/// Put the pool in `status` the way Blend's own set_status ends up doing:
/// its stored config (instance key "Config"). set_status itself consults the
/// backstop, which the fixture doesn't carry.
fn set_status(s: &Setup, status: u32) {
    let e = &s.f.e;
    let mut cfg = BlendPoolClient::new(e, &s.f.pool).get_config();
    cfg.status = status;
    e.as_contract(&s.f.pool, || e.storage().instance().set(&Symbol::new(e, "Config"), &cfg));
    assert_eq!(BlendPoolClient::new(e, &s.f.pool).get_config().status, status, "pool status");
}

fn unwind_params(s: &Setup, trigger: Trigger) -> GuardParams {
    GuardParams {
        // Rounds follow each other quickly; the trigger re-checks every one.
        cooldown_ledgers: 0,
        ..params(s, Action::Unwind, trigger)
    }
}

/// ~1.4-health XLM / USDC position, pool at `status`, Unwind rule with `trigger_hf`.
fn setup(status: u32, trigger_hf: i128) -> Un {
    let s = setup_position(20_000_0000000, 14_000_000);
    set_status(&s, status);
    let rule = install(&s, &s.f.pool.clone(), "keeper-unwind", unwind_params(&s, Trigger::HealthBelow(trigger_hf)));
    Un { s, rule }
}

/// Withdraw `bps` of the collateral, quote it on the real Soroswap pair:
/// (withdraw, repay = 98% of the quote, min_out = 98.5%).
fn sizing(s: &Setup, bps: i128) -> (i128, i128, i128) {
    let withdraw = collateral_of(s, &s.f.xlm) * bps / 10_000;
    let quote = quote_out(s, withdraw, &vec![&s.f.e, s.f.xlm.clone(), s.f.usdc.clone()]);
    (withdraw, quote * 98 / 100, quote * 985 / 1000)
}

/// Keeper auth for one round: the two pool.submits on the Unwind rule.
fn round_auths(s: &Setup, rule: u32, withdraw: i128, repay: i128) -> std::vec::Vec<SorobanAuthorizationEntry> {
    let e = &s.f.e;
    let out: Vec<Request> = vec![e, Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw }];
    let back: Vec<Request> = vec![e, Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay }];
    let submit = |spender: &Address, to: &Address, r: &Vec<Request>| {
        invocation(
            &s.f.pool,
            "submit",
            std::vec![sv(e, s.account.clone()), sv(e, spender.clone()), sv(e, to.clone()), sv(e, r.clone())],
            std::vec![],
        )
    };
    let mut all = std::vec::Vec::new();
    all.extend(keeper_auths(e, &s.account, &s.keeper, vec![e, rule], submit(&s.account, &s.strategy, &out)));
    all.extend(keeper_auths(e, &s.account, &s.keeper, vec![e, rule], submit(&s.strategy, &s.account, &back)));
    all
}

fn run(u: &Un, withdraw: i128, repay: i128, min_out: i128) -> Result<i128, ()> {
    let s = &u.s;
    let e = &s.f.e;
    e.set_auths(&round_auths(s, u.rule, withdraw, repay));
    metered(s, "unwind", || {
        SeidarStrategyClient::new(e, &s.strategy).try_unwind(
            &s.account,
            &u.rule,
            &s.f.xlm,
            &withdraw,
            &s.f.usdc,
            &repay,
            &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw),
            &min_out,
            &(e.ledger().timestamp() + 600),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("unwind refused: {err:?}"))
}

#[test]
fn flash_protection_is_blocked_on_ice() {
    // The reason Unwind exists: Blend refuses the flash loan itself.
    let s = setup_position(20_000_0000000, 14_000_000);
    set_status(&s, ON_ICE);
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-pool", params(&s, Action::Repay, Trigger::HealthBelow(15_000_000)));
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    let e = &s.f.e;
    let (withdraw, repay, min_out) = sizing(&s, 1_000);
    let requests: Vec<Request> = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(&s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(&s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(&s, flash, requests, &s.f.usdc, repay, (pool_rule, usdc_rule)));
    e.cost_estimate().budget().reset_unlimited();
    let res = SeidarStrategyClient::new(e, &s.strategy).try_protect(
        &s.account, &pool_rule, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
        &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw), &min_out, &(e.ledger().timestamp() + 600), &(e.ledger().sequence() + 12),
    );
    std::println!("flash on ice: {res:?}");
    assert!(res.is_err(), "Blend must refuse a flash loan on an on-ice pool");
}

#[test]
fn keeper_unwinds_on_an_on_ice_pool() {
    let u = setup(ON_ICE, 15_000_000);
    let s = &u.s;
    let debt_before = debt_of(s, &s.f.usdc);
    let coll_before = collateral_of(s, &s.f.xlm);
    let (withdraw, repay, min_out) = sizing(s, 500);
    let after = run(&u, withdraw, repay, min_out).expect("unwind should succeed on ice");
    std::println!("on ice: health {} -> {after}", s.hf);
    assert!(after > s.hf, "health must rise");
    assert!(debt_of(s, &s.f.usdc) < debt_before, "debt must fall");
    assert_eq!(collateral_of(s, &s.f.xlm), coll_before - withdraw, "only the round's slice leaves");
}

#[test]
fn keeper_unwinds_on_a_frozen_pool() {
    let u = setup(FROZEN, 15_000_000);
    let s = &u.s;
    let (withdraw, repay, min_out) = sizing(s, 500);
    let after = run(&u, withdraw, repay, min_out).expect("unwind should succeed frozen");
    std::println!("frozen: health {} -> {after}", s.hf);
    assert!(after > s.hf);
}

#[test]
fn rounds_reach_the_target() {
    let u = setup(ON_ICE, 18_000_000); // trigger 1.8, position ~1.4
    let s = &u.s;
    let mut hf = s.hf;
    let mut rounds = 0;
    while hf < 16_000_000 && rounds < 8 {
        let (withdraw, repay, min_out) = sizing(s, 800);
        hf = run(&u, withdraw, repay, min_out).expect("round");
        rounds += 1;
        std::println!("round {rounds}: health {hf}");
    }
    assert!(hf >= 16_000_000, "rounds must lift health past 1.6 (got {hf} after {rounds})");
}

#[test]
fn guard_refuses_unwind_when_not_triggered() {
    let u = setup(ON_ICE, 12_000_000); // trigger 1.2, position ~1.4
    let (withdraw, repay, min_out) = sizing(&u.s, 500);
    assert!(run(&u, withdraw, repay, min_out).is_err());
}

/// The guard's value rule, bracketed: the same round with the repay just
/// inside (slippage 3% + fee 0.3% of the withdrawn value) passes, just
/// outside fails — so the refusal is the value bound, nothing incidental.
#[test]
fn value_bound_is_what_refuses_a_short_repay() {
    let quoteless = |bps_of_value: i128| {
        let u = setup(ON_ICE, 15_000_000);
        let s = &u.s;
        let withdraw = collateral_of(s, &s.f.xlm) * 500 / 10_000;
        // Oracle value of the withdrawn XLM in USDC (what the guard compares).
        let fair = withdraw * oracle_cross(s, &s.f.xlm, &s.f.usdc) / 10_000_000;
        let repay = fair * bps_of_value / 10_000;
        let quote = quote_out(s, withdraw, &vec![&s.f.e, s.f.xlm.clone(), s.f.usdc.clone()]);
        // The swap must still cover the repay; the rest goes to the account.
        run(&u, withdraw, repay, repay.min(quote * 985 / 1000).max(repay))
    };
    assert!(quoteless(9_690).is_ok(), "96.9% of value is inside the 3.3% bound");
    assert!(quoteless(9_650).is_err(), "96.5% of value is outside the 3.3% bound");
}

#[test]
fn guard_refuses_an_unwind_skim() {
    // The keeper sizes a tiny repay and would leave the rest of the swap
    // output in the account's wallet instead of the pool: health would
    // still rise a little, but value repaid < withdrawn - slippage - fee.
    let u = setup(ON_ICE, 15_000_000);
    let (withdraw, repay, _) = sizing(&u.s, 500);
    let small = repay / 3;
    assert!(run(&u, withdraw, small, small).is_err());
}

#[test]
fn keeper_cannot_withdraw_to_itself_or_unarmed() {
    let u = setup(ON_ICE, 15_000_000);
    let s = &u.s;
    let e = &s.f.e;
    let thief = Address::generate(e);
    for to in [thief, s.strategy.clone()] {
        let requests: Vec<Request> =
            vec![e, Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: 100_0000000 }];
        let root = invocation(
            &s.f.pool,
            "submit",
            std::vec![sv(e, s.account.clone()), sv(e, s.account.clone()), sv(e, to.clone()), sv(e, requests.clone())],
            std::vec![],
        );
        e.cost_estimate().budget().reset_unlimited();
        e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, u.rule], root));
        let res = BlendPoolClient::new(e, &s.f.pool).try_submit(&s.account, &s.account, &to, &requests);
        std::println!("direct withdraw: {res:?}");
        assert!(res.is_err(), "a withdrawal outside an armed round must fail");
    }
}

#[test]
fn unwind_rule_install_bounds() {
    let s = setup_position(20_000_0000000, 14_000_000);
    let e = &s.f.e;
    // Trigger at or below 1.0 is no protection; the receiver may not be the pool.
    for p in [
        unwind_params(&s, Trigger::HealthBelow(10_000_000)),
        GuardParams { strategy: s.f.pool.clone(), ..unwind_params(&s, Trigger::HealthBelow(15_000_000)) },
    ] {
        e.mock_all_auths();
        let sa = stellar_accounts::smart_account::SmartAccountClient::new(e, &s.account);
        let mut policies: soroban_sdk::Map<Address, soroban_sdk::Val> = soroban_sdk::Map::new(e);
        policies.set(s.guard.clone(), p.into_val(e));
        let res = sa.try_add_context_rule(
            &stellar_accounts::smart_account::ContextRuleType::CallContract(s.f.pool.clone()),
            &soroban_sdk::String::from_str(e, "bad"),
            &None,
            &vec![e, stellar_accounts::smart_account::Signer::Delegated(s.keeper.clone())],
            &policies,
        );
        assert!(res.is_err() || matches!(res, Ok(Err(_))), "bad Unwind params must not install");
    }
}
