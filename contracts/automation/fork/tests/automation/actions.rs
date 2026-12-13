//! Boost, Close (stop loss / take profit), collateral Switch and hands-off
//! limit-order Swap on a mainnet fork — each with the refusals that bound
//! the keeper. See tests/common for the harness.





use crate::common::*;
use seidar_automation_iface::{FlashLoan, Partner, Request, Route, REQ_REPAY, REQ_SUPPLY_COLLATERAL, REQ_WITHDRAW_COLLATERAL};
use seidar_guard::{Action, SeidarGuardClient, Trigger, RATE_SCALE};
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{contract, contractimpl, testutils::Ledger as _, token, vec, Address, Env, Vec};

const SCALAR_7: i128 = 10_000_000;

fn deadline(s: &Setup) -> u64 {
    s.f.e.ledger().timestamp() + 600
}
fn expiry(s: &Setup) -> u32 {
    s.f.e.ledger().sequence() + 12
}
fn xlm_usdc(s: &Setup) -> Vec<Address> {
    vec![&s.f.e, s.f.xlm.clone(), s.f.usdc.clone()]
}
fn usdc_xlm(s: &Setup) -> Vec<Address> {
    vec![&s.f.e, s.f.usdc.clone(), s.f.xlm.clone()]
}
fn advance(s: &Setup, ledgers: u32) {
    s.f.e.ledger().with_mut(|l| {
        l.sequence_number += ledgers;
        l.timestamp += 5 * ledgers as u64;
    });
}

// ---------- Boost (ALM boost / boost on target price) ----------

struct BoostCase {
    s: Setup,
    pool_rule: u32,
    xlm_rule: u32,
}

fn boost_case(trigger: impl FnOnce(&Setup) -> Trigger, min_hf: i128) -> BoostCase {
    let s = setup_position(20_000_0000000, 25_000_000); // ~2.5 health
    let mut p = params(&s, Action::Boost, trigger(&s));
    p.min_hf = min_hf;
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-boost", p);
    let xlm_rule = install_approve(&s, &s.f.xlm.clone());
    BoostCase { s, pool_rule, xlm_rule }
}

/// Borrow `borrow` USDC, swap to XLM, supply 99% of the quote.
fn run_boost(c: &BoostCase, borrow: i128) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let out = quote_out(s, borrow, &usdc_xlm(s));
    let supply = out * 99 / 100;
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.usdc.clone(), amount: borrow };
    let requests = vec![e, Request { request_type: REQ_SUPPLY_COLLATERAL, address: s.f.xlm.clone(), amount: supply }];
    e.set_auths(&flash_auths(s, flash, requests, &s.f.xlm, supply, (c.pool_rule, c.xlm_rule)));
    metered(s, "boost", || {
        SeidarStrategyClient::new(e, &s.strategy).try_boost(&s.account, &c.pool_rule, &s.f.usdc, &borrow, &s.f.xlm, &supply,
            &route(&s.f, Via::SoroswapSplit, &s.f.usdc, &s.f.xlm, borrow), &supply, &deadline(s), &expiry(s),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("boost refused: {err:?}"))
}

#[test]
fn keeper_boosts_when_health_is_above_trigger() {
    let c = boost_case(|_| Trigger::HealthAbove(20_000_000), 15_000_000);
    let debt = debt_of(&c.s, &c.s.f.usdc);
    // ~20% more debt: health ~2.5 -> ~2.1.
    let after = run_boost(&c, debt / 5).expect("boost should succeed");
    std::println!("boost health {} -> {}", c.s.hf, after);
    assert!(after < c.s.hf && after >= 15_000_000);
    assert!(debt_of(&c.s, &c.s.f.usdc) > debt, "debt must grow");
}

#[test]
fn boost_refused_when_health_below_trigger() {
    let c = boost_case(|_| Trigger::HealthAbove(28_000_000), 15_000_000);
    let debt = debt_of(&c.s, &c.s.f.usdc);
    assert!(run_boost(&c, debt / 5).is_err());
}

#[test]
fn boost_refused_below_the_owner_floor() {
    let c = boost_case(|_| Trigger::HealthAbove(21_000_000), 20_000_000);
    let debt = debt_of(&c.s, &c.s.f.usdc);
    // Doubling the debt lands near 1.3 < floor 2.0.
    assert!(run_boost(&c, debt).is_err());
}

#[test]
fn keeper_boosts_on_target_price() {
    let c = boost_case(
        |s| {
            let px = oracle_cross(s, &s.f.xlm, &s.f.usdc);
            Trigger::PriceAbove(price_cond(&s.f.xlm, &s.f.usdc, px * 95 / 100))
        },
        15_000_000,
    );
    let debt = debt_of(&c.s, &c.s.f.usdc);
    run_boost(&c, debt / 5).expect("price is above the trigger");
}

#[test]
fn boost_on_price_refused_until_price_is_reached() {
    let c = boost_case(
        |s| {
            let px = oracle_cross(s, &s.f.xlm, &s.f.usdc);
            Trigger::PriceAbove(price_cond(&s.f.xlm, &s.f.usdc, px * 105 / 100))
        },
        15_000_000,
    );
    let debt = debt_of(&c.s, &c.s.f.usdc);
    assert!(run_boost(&c, debt / 5).is_err());
}

// ---------- Repay on target price ----------

#[test]
fn keeper_repays_on_target_price() {
    let s = setup_position(20_000_0000000, 20_000_000);
    let px = oracle_cross(&s, &s.f.xlm, &s.f.usdc);
    let p = params(&s, Action::Repay, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px * 105 / 100)));
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-repay-px", p);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    let e = &s.f.e;
    let withdraw = collateral_of(&s, &s.f.xlm) / 10;
    let quote = quote_out(&s, withdraw, &xlm_usdc(&s));
    let repay = quote * 985 / 1000;
    let requests = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(&s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(&s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(&s, flash, requests, &s.f.usdc, repay, (pool_rule, usdc_rule)));
    let after = metered(&s, "repay-on-price", || {
        SeidarStrategyClient::new(e, &s.strategy).protect(&s.account, &pool_rule, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
            &route(&s.f, Via::Mixed, &s.f.xlm, &s.f.usdc, withdraw), &(quote * 99 / 100), &deadline(&s), &expiry(&s),
        )
    });
    assert!(after > s.hf);
}

// ---------- Close (stop loss / take profit) ----------

struct CloseCase {
    s: Setup,
    pool_rule: u32,
    usdc_rule: u32,
}

/// Sized so the full close fits the pair's depth within the 3% slippage
/// bound (the guard refuses larger single-swap closes — see
/// close_refused_when_the_swap_loses_too_much).
fn close_case(coll: i128, trigger_pct: i128, below: bool) -> CloseCase {
    let s = setup_position(coll, 20_000_000);
    let px = oracle_cross(&s, &s.f.xlm, &s.f.usdc);
    let cond = price_cond(&s.f.xlm, &s.f.usdc, px * trigger_pct / 100);
    let mut p = params(&s, Action::Close, if below { Trigger::PriceBelow(cond) } else { Trigger::PriceAbove(cond) });
    p.one_shot = true;
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-close", p);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    CloseCase { s, pool_rule, usdc_rule }
}

/// Close: swap `withdraw` XLM to USDC (repay = whole output), withdraw `rest`.
fn run_close(c: &CloseCase, withdraw: i128, rest: i128) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let out = quote_out(s, withdraw, &xlm_usdc(s));
    let repay = out * 99 / 100;
    let requests = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) + 1 + rest },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, repay, (c.pool_rule, c.usdc_rule)));
    metered(s, "close", || {
        SeidarStrategyClient::new(e, &s.strategy).try_close(&s.account, &c.pool_rule, &s.f.xlm, &withdraw, &rest, &s.f.usdc, &repay,
            &route(&s.f, Via::SoroswapPair, &s.f.xlm, &s.f.usdc, withdraw), &repay, &deadline(s), &expiry(s),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("close refused: {err:?}"))
}

/// XLM needed (with 2% margin) to buy back the whole debt.
fn close_to_collateral_sizing(s: &Setup) -> (i128, i128) {
    let debt = debt_of(s, &s.f.usdc);
    let need = quote_in(s, debt * 102 / 100, &xlm_usdc(s));
    let coll = collateral_of(s, &s.f.xlm);
    (need, coll - need)
}

#[test]
fn stop_loss_closes_to_collateral() {
    let c = close_case(5_000_0000000, 105, true); // price is below 105% of now
    let (withdraw, rest) = close_to_collateral_sizing(&c.s);
    let xlm = token::Client::new(&c.s.f.e, &c.s.f.xlm);
    let before = xlm.balance(&c.s.account);
    run_close(&c, withdraw, rest).expect("stop loss should close");
    assert_eq!(debt_of(&c.s, &c.s.f.usdc), 0, "debt-free");
    let got = xlm.balance(&c.s.account) - before;
    std::println!("closed: {got} XLM back, collateral left {}", collateral_of(&c.s, &c.s.f.xlm));
    assert!(got > 0 && got >= rest * 99 / 100);
}

#[test]
fn take_profit_closes_to_debt_asset() {
    let c = close_case(2_000_0000000, 95, false); // price is above 95% of now
    // Swap everything but the flash-cancel margin.
    let all = collateral_of(&c.s, &c.s.f.xlm) - dust(&c.s, &c.s.f.xlm) - 2;
    let usdc = token::Client::new(&c.s.f.e, &c.s.f.usdc);
    let before = usdc.balance(&c.s.account);
    run_close(&c, all, 0).expect("take profit should close");
    assert_eq!(debt_of(&c.s, &c.s.f.usdc), 0, "debt-free");
    std::println!("closed to USDC: +{}", usdc.balance(&c.s.account) - before);
}

#[test]
fn stop_loss_refused_before_the_price_drops() {
    let c = close_case(5_000_0000000, 95, true); // price is NOT below 95% of now
    let (withdraw, rest) = close_to_collateral_sizing(&c.s);
    assert!(run_close(&c, withdraw, rest).is_err());
}

#[test]
fn close_refused_when_the_swap_loses_too_much() {
    // 20k XLM position: buying back its debt in one swap moves the pair
    // more than the owner's 3% bound against the oracle.
    let c = close_case(20_000_0000000, 105, true);
    let (withdraw, rest) = close_to_collateral_sizing(&c.s);
    assert!(run_close(&c, withdraw, rest).is_err());
}

#[test]
fn close_refused_when_debt_would_remain() {
    let c = close_case(5_000_0000000, 105, true);
    let (withdraw, rest) = close_to_collateral_sizing(&c.s);
    // Swap only half of what's needed: the account stays in debt.
    assert!(run_close(&c, withdraw / 2, rest).is_err());
}

// ---------- Collateral switch ----------

struct SwitchCase {
    s: Setup,
    pool_rule: u32,
    usdc_rule: u32,
}

fn switch_case(max_amount: i128, trigger_pct: i128) -> SwitchCase {
    let s = setup_position(20_000_0000000, 0); // collateral only
    let px = oracle_cross(&s, &s.f.xlm, &s.f.usdc);
    let mut p = params(&s, Action::Switch, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px * trigger_pct / 100)));
    p.asset = s.f.usdc.clone();
    p.max_amount = max_amount;
    p.min_hf = 11_000_000;
    p.one_shot = true;
    p.sell = Some(s.f.xlm.clone());
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-switch", p);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    SwitchCase { s, pool_rule, usdc_rule }
}

fn run_switch(c: &SwitchCase, amount: i128) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let supply = quote_out(s, amount, &xlm_usdc(s)) * 99 / 100;
    let requests = vec![e,
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: amount + dust(s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: amount + dust(s, &s.f.xlm) },
        Request { request_type: REQ_SUPPLY_COLLATERAL, address: s.f.usdc.clone(), amount: supply },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, supply, (c.pool_rule, c.usdc_rule)));
    metered(s, "switch", || {
        SeidarStrategyClient::new(e, &s.strategy).try_switch(&s.account, &c.pool_rule, &s.f.xlm, &amount, &s.f.usdc, &supply,
            &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, amount), &supply, &deadline(s), &expiry(s),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("switch refused: {err:?}"))
}

#[test]
fn keeper_switches_collateral_on_price() {
    let c = switch_case(5_000_0000000, 105);
    run_switch(&c, 5_000_0000000).expect("switch should succeed");
    assert!(collateral_of(&c.s, &c.s.f.usdc) > 0, "now holds USDC collateral");
    assert!(collateral_of(&c.s, &c.s.f.xlm) < 15_100_0000000);
    // One-shot: a second switch is refused even though the price still qualifies.
    advance(&c.s, 1_000);
    assert!(run_switch(&c, 1_000_0000000).is_err(), "rule is spent");
}

#[test]
fn switch_refused_over_the_owner_amount() {
    let c = switch_case(5_000_0000000, 105);
    assert!(run_switch(&c, 6_000_0000000).is_err());
}

#[test]
fn switch_refused_before_the_price() {
    let c = switch_case(5_000_0000000, 95);
    assert!(run_switch(&c, 5_000_0000000).is_err());
}

// ---------- Hands-off limit order (Swap) ----------

struct SwapCase {
    s: Setup,
    rule: u32,
}

/// Rule: sell up to `budget` XLM for USDC at >= `rate_pct`% of the current pool quote.
fn swap_case(budget: i128, rate_pct: i128) -> SwapCase {
    let s = setup_position(20_000_0000000, 0);
    // Some loose XLM in the account to sell.
    s.f.e.mock_all_auths();
    token::Client::new(&s.f.e, &s.f.xlm).transfer(&s.f.whale, &s.account, &10_000_0000000);
    let unit = 100_0000000;
    let quote = quote_out(&s, unit, &xlm_usdc(&s));
    let mut p = params(&s, Action::Swap, Trigger::Always);
    p.asset = s.f.usdc.clone();
    p.max_amount = budget;
    p.min_rate = quote * RATE_SCALE / unit * rate_pct / 100;
    let rule = install(&s, &s.f.xlm.clone(), "keeper-limit", p);
    SwapCase { s, rule }
}

fn run_swap(c: &SwapCase, amount: i128) -> Result<i128, ()> {
    run_swap_via(c, amount, route(&c.s.f, Via::SoroswapPair, &c.s.f.xlm, &c.s.f.usdc, amount))
}

/// Sell `amount` XLM for USDC along `routes` (whatever the keeper fetched).
fn run_swap_via(c: &SwapCase, amount: i128, routes: Vec<Route>) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let root = invocation(
        &s.f.xlm,
        "transfer",
        std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, amount)],
        std::vec![],
    );
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.rule], root));
    metered(s, "swap", || {
        SeidarStrategyClient::new(e, &s.strategy).try_swap(
            &s.account, &c.rule, &s.f.xlm, &s.f.usdc, &amount, &routes, &deadline(s),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("swap refused: {err:?}"))
}

/// A DCA rule: sell `budget` USDC total, `fill` per run, no meaningful limit
/// (min_rate ~ dust); the oracle floor (max_slippage) protects each slice.
fn dca_case(budget: i128, fill: i128, slip_bps: u32) -> SwapCase {
    let s = setup_position(20_000_0000000, 0);
    s.f.e.mock_all_auths();
    token::Client::new(&s.f.e, &s.f.usdc).transfer(&s.f.whale, &s.account, &2_000_0000000);
    let mut p = params(&s, Action::Swap, Trigger::Always);
    p.asset = s.f.xlm.clone(); // buying XLM with USDC
    p.max_amount = budget;
    p.max_fill = fill;
    p.min_rate = 1; // "buy at any price" — the oracle floor is the real bound
    p.max_slippage_bps = slip_bps;
    let rule = install(&s, &s.f.usdc.clone(), "keeper-dca", p);
    SwapCase { s, rule }
}

fn run_dca(c: &SwapCase, amount: i128) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let routes = route(&s.f, Via::SoroswapPair, &s.f.usdc, &s.f.xlm, amount);
    let root = invocation(&s.f.usdc, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, amount)], std::vec![]);
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.rule], root));
    metered(s, "dca", || SeidarStrategyClient::new(e, &s.strategy).try_swap(&s.account, &c.rule, &s.f.usdc, &s.f.xlm, &amount, &routes, &deadline(s)))
        .map(|r| r.unwrap())
        .map_err(|err| std::println!("dca refused: {err:?}"))
}

#[test]
fn dca_slice_fills_within_the_oracle_floor() {
    let c = dca_case(500_0000000, 100_0000000, 100); // 100 USDC/run, 1% slippage
    let xlm = token::Client::new(&c.s.f.e, &c.s.f.xlm);
    let before = xlm.balance(&c.s.account);
    let out = run_dca(&c, 100_0000000).expect("a 100 USDC slice fills");
    std::println!("DCA: 100 USDC -> {out} XLM");
    assert_eq!(xlm.balance(&c.s.account) - before, out, "all output to the account");
    // A slice over the per-run cap is refused.
    advance(&c.s, 1_000);
    assert!(run_dca(&c, 200_0000000).is_err(), "over the per-run fill cap");
}

#[test]
fn dca_slice_refused_through_a_thin_route() {
    // Swap the whole per-run slice along only half the route's depth: the
    // output falls below the oracle floor (max_slippage 0.5%), so it's refused.
    let c = dca_case(500_0000000, 100_0000000, 50);
    let s = &c.s;
    let e = &s.f.e;
    let amount = 100_0000000;
    let thin = route(&s.f, Via::SoroswapPair, &s.f.usdc, &s.f.xlm, amount / 4);
    let root = invocation(&s.f.usdc, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, amount)], std::vec![]);
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.rule], root));
    let r = SeidarStrategyClient::new(e, &s.strategy).try_swap(&s.account, &c.rule, &s.f.usdc, &s.f.xlm, &amount, &thin, &deadline(s));
    assert!(r.is_err(), "a thin route under the oracle floor is refused");
}

#[test]
fn limit_order_fills_at_or_above_the_limit() {
    let c = swap_case(1_000_0000000, 97); // limit 97% of spot, small size
    let usdc = token::Client::new(&c.s.f.e, &c.s.f.usdc);
    let before = usdc.balance(&c.s.account);
    let out = run_swap(&c, 1_000_0000000).expect("limit order should fill");
    assert_eq!(usdc.balance(&c.s.account) - before, out, "all output to the account");
    let (used, spent) = SeidarGuardClient::new(&c.s.f.e, &c.s.guard).usage(&c.s.account, &c.rule);
    assert_eq!(used, 1_000_0000000);
    assert!(spent, "fully filled order is spent");
}

#[test]
fn limit_order_refused_below_the_limit() {
    let c = swap_case(1_000_0000000, 110); // limit 10% above spot
    assert!(run_swap(&c, 1_000_0000000).is_err());
}

#[test]
fn limit_order_refused_over_budget() {
    let c = swap_case(1_000_0000000, 97);
    assert!(run_swap(&c, 1_500_0000000).is_err());
}

#[test]
fn limit_order_partial_fills_up_to_the_budget() {
    let c = swap_case(1_000_0000000, 97);
    run_swap(&c, 400_0000000).expect("first fill");
    advance(&c.s, 1_000);
    run_swap(&c, 600_0000000).expect("second fill");
    advance(&c.s, 1_000);
    assert!(run_swap(&c, 1_0000000).is_err(), "budget used up");
}

#[test]
fn spent_swap_rule_fails_fast_at_arm_and_swap_clears_armed_state() {
    let c = swap_case(1_000_0000000, 97);
    run_swap(&c, 1_000_0000000).expect("full fill spends swap budget");
    advance(&c.s, 1_000);
    let e = &c.s.f.e;
    e.mock_all_auths();
    let arm_err = SeidarGuardClient::new(e, &c.s.guard)
        .try_arm_swap(&c.s.account, &c.rule, &c.s.f.xlm, &c.s.f.usdc, &1_0000000, &AUTOMATION_FEE_BPS, &DCA_FEE_BPS)
        .err()
        .and_then(|x| x.ok());
    assert_eq!(arm_err, Some(soroban_sdk::Error::from_contract_error(10)), "arm_swap must fail fast with GuardError::Spent");

    // Owner-authorized swaps (rule 0) bypass enforce_swap; strategy.swap must still clear SwapArmed.
    let c2 = swap_case(1_000_0000000, 97);
    let s = &c2.s;
    let e = &s.f.e;
    let amount = 400_0000000i128;
    let routes = route(&s.f, Via::SoroswapPair, &s.f.xlm, &s.f.usdc, amount);
    e.mock_all_auths_allowing_non_root_auth();
    SeidarStrategyClient::new(e, &s.strategy).swap(&s.account, &c2.rule, &s.f.xlm, &s.f.usdc, &amount, &routes, &deadline(s));
    let root = invocation(&s.f.xlm, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, amount)], std::vec![]);
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c2.rule], root));
    let leftover = token::Client::new(e, &s.f.xlm).try_transfer(&s.account, &s.strategy, &amount);
    assert!(leftover.is_err(), "settle_swap must clear SwapArmed");
}

#[test]
fn keeper_cannot_transfer_to_itself_through_a_swap_rule() {
    let c = swap_case(1_000_0000000, 97);
    let s = &c.s;
    let e = &s.f.e;
    let root = invocation(
        &s.f.xlm,
        "transfer",
        std::vec![sv(e, s.account.clone()), sv(e, s.keeper.clone()), sv(e, 100_0000000i128)],
        std::vec![],
    );
    e.cost_estimate().budget().reset_unlimited();
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.rule], root));
    let res = token::Client::new(e, &s.f.xlm).try_transfer(&s.account, &s.keeper, &100_0000000);
    assert!(res.is_err(), "direct transfer to the keeper must fail");
}

#[test]
fn keeper_cannot_pull_to_the_strategy_without_a_swap() {
    let c = swap_case(1_000_0000000, 97);
    let s = &c.s;
    let e = &s.f.e;
    let root = invocation(
        &s.f.xlm,
        "transfer",
        std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, 100_0000000i128)],
        std::vec![],
    );
    e.cost_estimate().budget().reset_unlimited();
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.rule], root));
    let res = token::Client::new(e, &s.f.xlm).try_transfer(&s.account, &s.strategy, &100_0000000);
    assert!(res.is_err(), "an un-armed pull must fail");
}

// ---------- Aggregator routes ----------

#[test]
fn limit_order_fills_along_every_live_route() {
    // Same pair, different routes: the keeper passes whatever the aggregator
    // quoted for that attempt and the contracts accept it.
    let c = swap_case(2_000_0000000, 97);
    let usdc = token::Client::new(&c.s.f.e, &c.s.f.usdc);
    for via in [Via::SoroswapPair, Via::SoroswapSplit, Via::Aqua, Via::Mixed] {
        let amount = 400_0000000;
        let before = usdc.balance(&c.s.account);
        let out = run_swap_via(&c, amount, route(&c.s.f, via, &c.s.f.xlm, &c.s.f.usdc, amount))
            .unwrap_or_else(|_| panic!("{via:?} route should fill"));
        std::println!("{via:?}: 400 XLM -> {out} USDC");
        assert_eq!(usdc.balance(&c.s.account) - before, out, "all output to the account");
        advance(&c.s, 1_000);
    }
}

#[test]
fn limit_order_refused_on_a_route_for_the_reverse_pair() {
    let c = swap_case(1_000_0000000, 97);
    let amount = 400_0000000;
    let wrong = route(&c.s.f, Via::SoroswapPair, &c.s.f.usdc, &c.s.f.xlm, amount);
    assert!(run_swap_via(&c, amount, wrong).is_err());
}

#[test]
fn limit_order_refused_when_the_route_leaves_input_unswapped() {
    let c = swap_case(1_000_0000000, 97);
    let xlm = token::Client::new(&c.s.f.e, &c.s.f.xlm);
    let before = xlm.balance(&c.s.account);
    let amount = 400_0000000;
    // Legs sized for half the input: the rest would sit in the aggregator.
    let half = route(&c.s.f, Via::Aqua, &c.s.f.xlm, &c.s.f.usdc, amount / 2);
    assert!(run_swap_via(&c, amount, half).is_err());
    assert_eq!(xlm.balance(&c.s.account), before, "nothing left the account");
}

#[test]
fn limit_order_refused_with_an_empty_route() {
    let c = swap_case(1_000_0000000, 97);
    assert!(run_swap_via(&c, 400_0000000, Vec::new(&c.s.f.e)).is_err());
}

#[test]
fn guard_rejects_unsafe_rules_at_install() {
    let s = setup_position(1_000_0000000, 0);
    let px = oracle_cross(&s, &s.f.xlm, &s.f.usdc);
    let cond = || price_cond(&s.f.xlm, &s.f.usdc, px);
    let tries = [
        // Boost floor below 1.1
        { let mut p = params(&s, Action::Boost, Trigger::HealthAbove(20_000_000)); p.min_hf = 10_500_000; p },
        // Close without a price trigger
        { let mut p = params(&s, Action::Close, Trigger::HealthBelow(12_000_000)); p.one_shot = true; p },
        // Close that is not one-shot
        params(&s, Action::Close, Trigger::PriceBelow(cond())),
        // Swap without a limit rate
        { let mut p = params(&s, Action::Swap, Trigger::Always); p.max_amount = 1; p },
        // Slippage above 3%
        { let mut p = params(&s, Action::Repay, Trigger::HealthBelow(12_000_000)); p.max_slippage_bps = 500; p },
        // Repay trigger above 3.0
        params(&s, Action::Repay, Trigger::HealthBelow(31_000_000)),
        // Service fee above 1%
        { let mut p = params(&s, Action::Repay, Trigger::HealthBelow(12_000_000)); p.fee_bps = 101; p },
    ];
    for (i, p) in tries.into_iter().enumerate() {
        let e = &s.f.e;
        e.mock_all_auths();
        let sa = stellar_accounts::smart_account::SmartAccountClient::new(e, &s.account);
        let mut policies: soroban_sdk::Map<Address, soroban_sdk::Val> = soroban_sdk::Map::new(e);
        policies.set(s.guard.clone(), soroban_sdk::IntoVal::into_val(&p, e));
        let res = sa.try_add_context_rule(
            &stellar_accounts::smart_account::ContextRuleType::CallContract(s.f.pool.clone()),
            &soroban_sdk::String::from_str(e, "bad"),
            &None,
            &vec![e, stellar_accounts::smart_account::Signer::Delegated(s.keeper.clone())],
            &policies,
        );
        assert!(res.is_err(), "unsafe rule #{i} must be rejected");
    }
    let _ = SCALAR_7;
}

#[test]
#[ignore]
fn debug_close_trace() {
    let c = close_case(5_000_0000000, 105, true);
    let s = &c.s;
    let e = &s.f.e;
    let (withdraw, rest) = close_to_collateral_sizing(s);
    let out = quote_out(s, withdraw, &xlm_usdc(s));
    let repay = out * 99 / 100;
    std::println!("debt {} withdraw {withdraw} rest {rest} out {out} repay {repay}", debt_of(s, &s.f.usdc));
    let requests = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) + 1 + rest },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, repay, (c.pool_rule, c.usdc_rule)));
    e.cost_estimate().budget().reset_unlimited();
    SeidarStrategyClient::new(e, &s.strategy).close(
        &s.account, &c.pool_rule, &s.f.xlm, &withdraw, &rest, &s.f.usdc, &repay,
        &route(&s.f, Via::SoroswapPair, &s.f.xlm, &s.f.usdc, withdraw), &repay, &deadline(s), &expiry(s),
    );
}
