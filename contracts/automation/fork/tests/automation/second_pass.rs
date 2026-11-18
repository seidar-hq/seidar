//! Second audit pass (AUDIT.md "Automation contracts: second pass"). Each
//! test pins one finding or invariant of the second pass: overlapping
//! repay/boost bands (B1), asset pins (B2), one-shot targets / ceilings
//! (B3, B4), rule targets (B5) and the account's policy rules (B6).

use crate::common::*;
use seidar_automation_iface::{FlashLoan, Request, REQ_REPAY, REQ_SUPPLY_COLLATERAL, REQ_WITHDRAW_COLLATERAL};
use seidar_guard::{Action, GuardParams, SeidarGuardClient, Trigger};
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{testutils::Ledger as _, vec, Address, IntoVal, Map, String, Val, Vec};
use stellar_accounts::smart_account::{ContextRuleType, Signer, SmartAccountClient};

const S7: i128 = 10_000_000;

fn deadline(s: &Setup) -> u64 {
    s.f.e.ledger().timestamp() + 600
}
fn expiry(s: &Setup) -> u32 {
    s.f.e.ledger().sequence() + 12
}
fn advance(s: &Setup, ledgers: u32) {
    s.f.e.ledger().with_mut(|l| {
        l.sequence_number += ledgers;
        l.timestamp += 5 * ledgers as u64;
    });
}
fn err(code: u32) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(code)
}
/// A refusal inside the account's __check_auth (guard.enforce): the host
/// reports it as a failed authorization, not as the guard's own code.
pub fn auth_refused() -> soroban_sdk::Error {
    soroban_sdk::Error::from_type_and_code(soroban_sdk::xdr::ScErrorType::Context, soroban_sdk::xdr::ScErrorCode::InvalidAction)
}

/// add_context_rule(CallContract(target), [keeper], {guard: p}); Err(code)
/// when the guard (or the account) refuses it.
fn try_install(s: &Setup, target: &Address, p: GuardParams) -> Result<u32, soroban_sdk::Error> {
    let e = &s.f.e;
    e.mock_all_auths();
    let sa = SmartAccountClient::new(e, &s.account);
    let mut policies: Map<Address, Val> = Map::new(e);
    policies.set(s.guard.clone(), p.into_val(e));
    match sa.try_add_context_rule(
        &ContextRuleType::CallContract(target.clone()),
        &String::from_str(e, "keeper"),
        &None,
        &vec![e, Signer::Delegated(s.keeper.clone())],
        &policies,
    ) {
        Ok(Ok(rule)) => Ok(rule.id),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected install result {other:?}"),
    }
}

fn repay_p(s: &Setup, trigger: Trigger, min_hf: i128) -> GuardParams {
    let mut p = params(s, Action::Repay, trigger);
    p.min_hf = min_hf;
    p
}
fn boost_p(s: &Setup, trigger: Trigger, floor: i128) -> GuardParams {
    let mut p = params(s, Action::Boost, trigger);
    p.min_hf = floor;
    p
}
fn xlm_px(s: &Setup) -> i128 {
    oracle_cross(s, &s.f.xlm, &s.f.usdc)
}

/// Protect: withdraw `bps` of the XLM collateral, swap, repay 98.5% of the quote.
fn protect(s: &Setup, rules: (u32, u32), bps: i128) -> Result<i128, soroban_sdk::Error> {
    let e = &s.f.e;
    let withdraw = collateral_of(s, &s.f.xlm) * bps / 10_000;
    let quote = quote_out(s, withdraw, &vec![e, s.f.xlm.clone(), s.f.usdc.clone()]);
    let repay = quote * 985 / 1000;
    let requests: Vec<Request> = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, repay, rules));
    match metered(s, "protect", || {
        SeidarStrategyClient::new(e, &s.strategy).try_protect(&s.account, &rules.0, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
            &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw), &(quote * 99 / 100), &deadline(s), &expiry(s))
    }) {
        Ok(Ok(h)) => Ok(h),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected protect result {other:?}"),
    }
}

/// Boost: borrow `borrow` USDC, swap to XLM, supply 99% of the quote.
fn boost(s: &Setup, rules: (u32, u32), borrow: i128) -> Result<i128, soroban_sdk::Error> {
    let e = &s.f.e;
    let out = quote_out(s, borrow, &vec![e, s.f.usdc.clone(), s.f.xlm.clone()]);
    let supply = out * 99 / 100;
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.usdc.clone(), amount: borrow };
    let requests = vec![e, Request { request_type: REQ_SUPPLY_COLLATERAL, address: s.f.xlm.clone(), amount: supply }];
    e.set_auths(&flash_auths(s, flash, requests, &s.f.xlm, supply, rules));
    match metered(s, "boost", || {
        SeidarStrategyClient::new(e, &s.strategy).try_boost(&s.account, &rules.0, &s.f.usdc, &borrow, &s.f.xlm, &supply,
            &route(&s.f, Via::SoroswapSplit, &s.f.usdc, &s.f.xlm, borrow), &supply, &deadline(s), &expiry(s))
    }) {
        Ok(Ok(h)) => Ok(h),
        Err(Ok(e)) => Err(e),
        other => panic!("unexpected boost result {other:?}"),
    }
}

// ---------- B1: repay / boost bands ----------

#[test]
fn a_boost_that_could_end_below_a_repay_trigger_is_refused() {
    let s = setup_position(20_000_0000000, 25_000_000);
    try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(20 * S7 / 10), 23 * S7 / 10)).expect("repay installs");
    // Floor 1.5 < trigger 2.0: a boost could land where the repay fires.
    let r = try_install(&s, &s.f.pool, boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 15 * S7 / 10));
    assert_eq!(r, Err(err(18)), "overlapping boost must be refused");
    // Floor at the trigger: a boost ends where no repay fires.
    try_install(&s, &s.f.pool, boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 20 * S7 / 10)).expect("disjoint boost installs");
    let bands = SeidarGuardClient::new(&s.f.e, &s.guard).bands(&s.account, &s.f.pool, &0);
    assert_eq!(bands.len(), 2);
}

#[test]
fn a_repay_a_boost_could_trigger_is_refused() {
    let s = setup_position(20_000_0000000, 25_000_000);
    try_install(&s, &s.f.pool, boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 15 * S7 / 10)).expect("boost installs");
    assert_eq!(try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(20 * S7 / 10), 0)), Err(err(18)));
    // Unwind is a repay too.
    let mut u = params(&s, Action::Unwind, Trigger::HealthBelow(20 * S7 / 10));
    u.cooldown_ledgers = 0;
    assert_eq!(try_install(&s, &s.f.pool, u), Err(err(18)));
    try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(14 * S7 / 10), 0)).expect("repay below the floor installs");
}

#[test]
fn a_repeating_price_repay_cannot_sit_with_a_boost() {
    let s = setup_position(20_000_0000000, 25_000_000);
    let px = xlm_px(&s);
    try_install(&s, &s.f.pool, boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 20 * S7 / 10)).expect("boost installs");
    // Its result is unbounded above, so it could re-arm the boost forever.
    let price_repay = repay_p(&s, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px / 2)), 0);
    assert_eq!(try_install(&s, &s.f.pool, price_repay.clone()), Err(err(18)));
    // One-shot (with its target) fires once: no loop.
    let one = GuardParams { one_shot: true, min_hf: 30 * S7 / 10, ..price_repay };
    try_install(&s, &s.f.pool, one).expect("one-shot price repay installs");
}

#[test]
fn removing_a_rule_frees_its_band() {
    let s = setup_position(20_000_0000000, 25_000_000);
    let e = &s.f.e;
    let repay = try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(20 * S7 / 10), 0)).unwrap();
    let overlapping = boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 15 * S7 / 10);
    assert_eq!(try_install(&s, &s.f.pool, overlapping.clone()), Err(err(18)));
    e.mock_all_auths();
    SmartAccountClient::new(e, &s.account).remove_context_rule(&repay);
    assert_eq!(SeidarGuardClient::new(e, &s.guard).bands(&s.account, &s.f.pool, &0).len(), 0);
    try_install(&s, &s.f.pool, overlapping).expect("band freed");
}

#[test]
fn bands_are_per_position() {
    let s = setup_position(20_000_0000000, 25_000_000);
    try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(20 * S7 / 10), 0)).unwrap();
    // Another position (the XOXNO controller, account 7): independent.
    let mut b = boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 15 * S7 / 10);
    let other = s.f.aqua_pool.clone();
    b.pool = other.clone();
    try_install(&s, &other, b).expect("a different pool is a different position");
}

/// The loop the bands prevent, replayed with legal (disjoint) bands: the
/// boost lands at or above the repay trigger, so the repay can't follow.
/// (With the first-pass guard, floor 1.5 / trigger 2.0 let a keeper boost to
/// ~1.7 and repay straight back: tests/automation/baseline.rs.)
#[test]
fn a_boost_ends_where_no_repay_fires() {
    let s = setup_position(20_000_0000000, 25_000_000);
    let repay = try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(20 * S7 / 10), 23 * S7 / 10)).unwrap();
    let mut b = boost_p(&s, Trigger::HealthAbove(24 * S7 / 10), 20 * S7 / 10);
    b.max_hf = 23 * S7 / 10;
    let boost_rule = try_install(&s, &s.f.pool, b).unwrap();
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    let xlm_rule = install_approve(&s, &s.f.xlm.clone());
    let debt = debt_of(&s, &s.f.usdc);
    // A boost that would end at ~1.7 (below the floor) is refused...
    assert_eq!(boost(&s, (boost_rule, xlm_rule), debt / 2), Err(err(12)));
    // ...one to ~2.1 is fine.
    let after = boost(&s, (boost_rule, xlm_rule), debt / 5).expect("boost inside the band");
    std::println!("boost 2.5 -> {after}");
    assert!(after >= 20 * S7 / 10 && after <= 23 * S7 / 10);
    // Same ledger (the oracle stays fresh): the repay is simply not triggered.
    assert_eq!(protect(&s, (repay, usdc_rule), 1_000), Err(err(4)), "no repay after a boost");
}

// ---------- B3 / B4: ceilings and one-shot targets ----------

#[test]
fn a_repay_cannot_overshoot_its_ceiling() {
    let s = setup_position(20_000_0000000, 14_000_000);
    let mut p = repay_p(&s, Trigger::HealthBelow(145 * S7 / 100), 15 * S7 / 10);
    p.max_hf = 165 * S7 / 100;
    let rule = try_install(&s, &s.f.pool, p).unwrap();
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    // Selling 15% of the collateral pushes health past the 1.65 ceiling.
    assert_eq!(protect(&s, (rule, usdc_rule), 1_500), Err(err(19)));
    let after = protect(&s, (rule, usdc_rule), 1_000).expect("a repay into [1.5, 1.65]");
    std::println!("repay 1.4 -> {after}");
    assert!(after >= 15 * S7 / 10 && after <= 165 * S7 / 100);
}

#[test]
fn a_dust_repay_cannot_spend_a_one_shot_rule() {
    let s = setup_position(20_000_0000000, 16_000_000);
    let px = xlm_px(&s);
    let p = GuardParams {
        one_shot: true,
        ..repay_p(&s, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px * 105 / 100)), 20 * S7 / 10)
    };
    let rule = try_install(&s, &s.f.pool, p).unwrap();
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    // 0.1% of the collateral: health barely moves, under the 2.0 target.
    assert_eq!(protect(&s, (rule, usdc_rule), 10), Err(err(11)));
    let (_, spent) = SeidarGuardClient::new(&s.f.e, &s.guard).usage(&s.account, &rule);
    assert!(!spent, "the rule is still armed");
    let after = protect(&s, (rule, usdc_rule), 1_800).expect("the real repay reaches the target");
    std::println!("one-shot repay 1.6 -> {after}");
    assert!(after >= 20 * S7 / 10);
    advance(&s, 1_000);
    assert_eq!(protect(&s, (rule, usdc_rule), 1_000), Err(err(10)), "then it is spent");
}

#[test]
fn a_dust_boost_cannot_spend_a_one_shot_rule() {
    let s = setup_position(20_000_0000000, 25_000_000);
    let px = xlm_px(&s);
    let mut p = boost_p(&s, Trigger::PriceAbove(price_cond(&s.f.xlm, &s.f.usdc, px * 95 / 100)), 19 * S7 / 10);
    p.one_shot = true;
    p.max_hf = 23 * S7 / 10;
    let rule = try_install(&s, &s.f.pool, p).unwrap();
    let xlm_rule = install_approve(&s, &s.f.xlm.clone());
    let debt = debt_of(&s, &s.f.usdc);
    assert_eq!(boost(&s, (rule, xlm_rule), debt / 1_000), Err(err(19)), "a dust boost stays above the ceiling");
    let after = boost(&s, (rule, xlm_rule), debt / 5).expect("boost to ~2.2");
    std::println!("one-shot boost 2.5 -> {after}");
    assert!(after <= 23 * S7 / 10);
    advance(&s, 1_000);
    assert_eq!(boost(&s, (rule, xlm_rule), debt / 50), Err(err(10)), "then it is spent");
}

// ---------- B2: asset pins ----------

#[test]
fn a_repay_only_sells_and_repays_its_pinned_assets() {
    let s = setup_position(20_000_0000000, 14_000_000);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    // Pinned to sell USDC: selling XLM is refused.
    let mut p = repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0);
    p.sell = Some(s.f.usdc.clone());
    let wrong_sell = try_install(&s, &s.f.pool, p).unwrap();
    assert_eq!(protect(&s, (wrong_sell, usdc_rule), 1_000), Err(auth_refused()));
    // Pinned to repay XLM: repaying USDC is refused.
    let mut p = repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0);
    p.buy = Some(s.f.xlm.clone());
    let wrong_buy = try_install(&s, &s.f.pool, p).unwrap();
    assert_eq!(protect(&s, (wrong_buy, usdc_rule), 1_000), Err(auth_refused()));
    // The right pins pass.
    let mut p = repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0);
    p.sell = Some(s.f.xlm.clone());
    p.buy = Some(s.f.usdc.clone());
    let right = try_install(&s, &s.f.pool, p).unwrap();
    protect(&s, (right, usdc_rule), 1_000).expect("pinned repay");
}

#[test]
fn a_boost_only_borrows_and_buys_its_pinned_assets() {
    let s = setup_position(20_000_0000000, 25_000_000);
    let xlm_rule = install_approve(&s, &s.f.xlm.clone());
    let debt = debt_of(&s, &s.f.usdc);
    let mut p = boost_p(&s, Trigger::HealthAbove(20 * S7 / 10), 15 * S7 / 10);
    p.sell = Some(s.f.xlm.clone());
    let wrong_sell = try_install(&s, &s.f.pool, p).unwrap();
    assert_eq!(boost(&s, (wrong_sell, xlm_rule), debt / 5), Err(auth_refused()));
    let mut p = boost_p(&s, Trigger::HealthAbove(20 * S7 / 10), 15 * S7 / 10);
    p.buy = Some(s.f.usdc.clone());
    let wrong_buy = try_install(&s, &s.f.pool, p).unwrap();
    assert_eq!(boost(&s, (wrong_buy, xlm_rule), debt / 5), Err(auth_refused()));
    // Control: the right pins pass.
    let mut p = boost_p(&s, Trigger::HealthAbove(20 * S7 / 10), 15 * S7 / 10);
    p.sell = Some(s.f.usdc.clone());
    p.buy = Some(s.f.xlm.clone());
    let right = try_install(&s, &s.f.pool, p).unwrap();
    boost(&s, (right, xlm_rule), debt / 5).expect("pinned boost");
}

/// A Switch's `max_amount` is in units of the collateral it sells; with no
/// source pinned (first pass) a keeper could switch a different collateral
/// — e.g. 1,000 units of a $60k asset under a "1,000 XLM" rule. The source
/// is now required at install and enforced.
#[test]
fn a_switch_needs_and_keeps_its_source() {
    let s = setup_position(20_000_0000000, 0);
    let px = xlm_px(&s);
    let mut p = params(&s, Action::Switch, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px * 105 / 100)));
    p.asset = s.f.usdc.clone();
    p.max_amount = 5_000_0000000;
    p.min_hf = 11 * S7 / 10;
    p.one_shot = true;
    assert_eq!(try_install(&s, &s.f.pool, p.clone()), Err(err(8)), "no source: refused at install");
    assert_eq!(try_install(&s, &s.f.pool, GuardParams { sell: Some(s.f.usdc.clone()), ..p.clone() }), Err(err(8)), "source = target");
    assert_eq!(
        try_install(&s, &s.f.pool, GuardParams { sell: Some(s.f.xlm.clone()), buy: Some(s.f.usdc.clone()), ..p.clone() }),
        Err(err(8)),
        "a switch buys `asset`, never `buy`"
    );
    // Pinned to another source: switching XLM is refused.
    let e = &s.f.e;
    let rule = try_install(&s, &s.f.pool, GuardParams { sell: Some(s.f.aqua.clone()), ..p }).unwrap();
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    let amount = 5_000_0000000i128;
    let supply = quote_out(&s, amount, &vec![e, s.f.xlm.clone(), s.f.usdc.clone()]) * 99 / 100;
    let requests = vec![e,
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: amount + dust(&s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: amount + dust(&s, &s.f.xlm) },
        Request { request_type: REQ_SUPPLY_COLLATERAL, address: s.f.usdc.clone(), amount: supply },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount };
    e.set_auths(&flash_auths(&s, flash, requests, &s.f.usdc, supply, (rule, usdc_rule)));
    let r = SeidarStrategyClient::new(e, &s.strategy).try_switch(&s.account, &rule, &s.f.xlm, &amount, &s.f.usdc, &supply,
        &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, amount), &supply, &deadline(&s), &expiry(&s));
    assert_eq!(r.err().and_then(|x| x.ok()), Some(auth_refused()));
    assert_eq!(collateral_of(&s, &s.f.usdc), 0, "nothing switched");
}

// ---------- install bounds added in the second pass ----------

#[test]
fn second_pass_install_bounds() {
    let s = setup_position(1_000_0000000, 0);
    let px = xlm_px(&s);
    let cond = || price_cond(&s.f.xlm, &s.f.usdc, px);
    let refused: std::vec::Vec<(&str, Address, GuardParams)> = std::vec![
        ("one-shot repay without a target", s.f.pool.clone(), GuardParams { one_shot: true, ..repay_p(&s, Trigger::PriceBelow(cond()), 0) }),
        ("one-shot boost without a ceiling", s.f.pool.clone(), GuardParams { one_shot: true, ..boost_p(&s, Trigger::PriceAbove(cond()), 15 * S7 / 10) }),
        ("ceiling under the boost floor", s.f.pool.clone(), GuardParams { max_hf: 14 * S7 / 10, ..boost_p(&s, Trigger::PriceAbove(cond()), 15 * S7 / 10) }),
        ("ceiling under the repay trigger", s.f.pool.clone(), GuardParams { max_hf: 14 * S7 / 10, ..repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0) }),
        ("ceiling on a close", s.f.pool.clone(), GuardParams { one_shot: true, max_hf: 20 * S7 / 10, ..params(&s, Action::Close, Trigger::PriceBelow(cond())) }),
        ("one-shot unwind", s.f.pool.clone(), GuardParams { one_shot: true, ..params(&s, Action::Unwind, Trigger::HealthBelow(15 * S7 / 10)) }),
        ("pins on an approve rule", s.f.usdc.clone(), GuardParams { sell: Some(s.f.xlm.clone()), ..params(&s, Action::Approve, Trigger::Always) }),
        ("sell = buy", s.f.pool.clone(), GuardParams { sell: Some(s.f.xlm.clone()), buy: Some(s.f.xlm.clone()), ..repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0) }),
        ("a rule on the account itself", s.account.clone(), GuardParams { cooldown_ledgers: 720, ..params(&s, Action::Compound, Trigger::Always) }),
        ("a rule on the strategy", s.strategy.clone(), GuardParams { cooldown_ledgers: 720, ..params(&s, Action::Compound, Trigger::Always) }),
        ("a rule on the guard", s.guard.clone(), params(&s, Action::Approve, Trigger::Always)),
        ("pool = account", s.f.usdc.clone(), GuardParams { pool: s.account.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
        ("pool = guard", s.f.usdc.clone(), GuardParams { pool: s.guard.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
        ("router = account", s.f.usdc.clone(), GuardParams { router: s.account.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
        ("router = guard", s.f.usdc.clone(), GuardParams { router: s.guard.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
        ("strategy = account", s.f.usdc.clone(), GuardParams { strategy: s.account.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
        ("strategy = guard", s.f.usdc.clone(), GuardParams { strategy: s.guard.clone(), ..params(&s, Action::Approve, Trigger::Always) }),
    ];
    for (why, target, p) in refused {
        assert_eq!(try_install(&s, &target, p), Err(err(8)), "{why} must be refused");
    }
    s.f.e.mock_all_auths();
    let router = seidar_strategy::SeidarStrategyClient::new(&s.f.e, &s.strategy).fee().0;
    assert_eq!(seidar_router::SeidarRouterClient::new(&s.f.e, &router).try_set_aggregator(&router), Err(Ok(err(1))));
}

// ---------- B6: the account keeps its guards ----------

#[test]
fn a_keeper_rule_never_loses_its_guard() {
    let s = setup_position(1_000_0000000, 0);
    let e = &s.f.e;
    let rule = try_install(&s, &s.f.pool, repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0)).unwrap();
    let sa = SmartAccountClient::new(e, &s.account);
    e.mock_all_auths();
    let policy_id = sa.get_policy_id(&s.guard);
    // Removing the guard would leave the keeper unconstrained on the pool.
    assert_eq!(sa.try_remove_policy(&rule, &policy_id).err().and_then(|x| x.ok()), Some(err(2)));
    // Rule 0 never takes a policy (one could refuse everything).
    let p: Val = repay_p(&s, Trigger::HealthBelow(15 * S7 / 10), 0).into_val(e);
    assert_eq!(sa.try_add_policy(&0, &s.guard, &p).err().and_then(|x| x.ok()), Some(err(1)));
    // Removing the whole rule still works (and uninstalls the guard).
    sa.remove_context_rule(&rule);
    assert!(SeidarGuardClient::new(e, &s.guard).params(&s.account, &rule).is_none());
    assert_eq!(sa.try_remove_context_rule(&0).err().and_then(|x| x.ok()), Some(err(1)));
}
