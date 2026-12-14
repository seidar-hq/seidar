//! Aqua LP automations on a mainnet fork: auto-compounding a pool's AQUA
//! rewards and an LP stop loss, each with the refusals that bound the keeper.
//! Real Aqua XLM/USDC pool + share token + reward state, Reflector's Stellar
//! oracle and live AQUA routes on the Soroswap aggregator (see tests/common).





use crate::common::*;
use seidar_automation_iface::AquaPoolClient;
use seidar_guard::{Action, GuardParams, SeidarGuardClient, Trigger};
use seidar_strategy::{CompoundSwap, SeidarStrategyClient};
use soroban_sdk::{
    testutils::{AuthorizedFunction, Ledger as _},
    token, vec, Address, Env, IntoVal, Symbol, TryFromVal, Val, Vec,
};

const SCALAR_7: i128 = 10_000_000;

/// An account holding Aqua XLM/USDC liquidity, after `secs` of reward accrual.
fn lp_setup(secs: u64) -> Setup {
    let s = setup_bare();
    let e = &s.f.e;
    e.mock_all_auths();
    let xlm = token::Client::new(e, &s.f.xlm);
    let usdc = token::Client::new(e, &s.f.usdc);
    xlm.transfer(&s.f.whale, &s.account, &20_000_0000000);
    usdc.transfer(&s.f.whale, &s.account, &4_000_0000000);
    let pool = AquaPoolClient::new(e, &s.f.aqua_pool);
    pool.deposit(&s.account, &vec![e, 20_000_0000000u128, 4_000_0000000u128], &0);
    e.ledger().with_mut(|l| {
        l.sequence_number += (secs / 5) as u32;
        l.timestamp += secs;
    });
    s
}

fn lp_params(s: &Setup, action: Action, trigger: Trigger) -> GuardParams {
    GuardParams {
        action,
        pool: s.f.aqua_pool.clone(),
        strategy: s.strategy.clone(),
        router: s.f.aggregator.clone(),
        asset: s.f.oracle.clone(),
        trigger,
        min_hf: 0,
        max_amount: 0,
        max_fill: 0,
        min_rate: 0,
        account_id: 0,
        max_slippage_bps: 300,
        max_oracle_age: 3_600,
        cooldown_ledgers: 720,
        fee_bps: AUTOMATION_FEE_BPS,
        one_shot: action == Action::LpExit,
        sell: None,
        buy: None,
        max_hf: 0,
        lp_dex: 0,
        lp_tick_lower: 0,
        lp_tick_upper: 0,
        lp_token_id: 0,
    }
}

fn shares_of(s: &Setup) -> i128 {
    let e = &s.f.e;
    let share = AquaPoolClient::new(e, &s.f.aqua_pool).share_id();
    token::Client::new(e, &share).balance(&s.account)
}

/// XLM price in USDC as the guard reads it (Reflector, base USDC).
fn xlm_usdc_px(s: &Setup) -> i128 {
    let e = &s.f.e;
    seidar_automation_iface::price_or_base(e, &s.f.oracle, &s.f.xlm, 3_600).unwrap() * SCALAR_7
        / seidar_automation_iface::price_or_base(e, &s.f.oracle, &s.f.usdc, 3_600).unwrap()
}

// ---------- Compound ----------

struct CompoundCase {
    s: Setup,
    pool_rule: u32,
    rules: (u32, u32, u32),
}

fn compound_case() -> CompoundCase {
    let s = lp_setup(120);
    let p = lp_params(&s, Action::Compound, Trigger::Always);
    let pool_rule = install(&s, &s.f.aqua_pool.clone(), "keeper-compound", p.clone());
    let aqua_rule = install(&s, &s.f.aqua.clone(), "keeper-compound-aqua", p.clone());
    let xlm_rule = install(&s, &s.f.xlm.clone(), "keeper-compound-xlm", p.clone());
    let usdc_rule = install(&s, &s.f.usdc.clone(), "keeper-compound-usdc", p);
    CompoundCase { s, pool_rule, rules: (aqua_rule, xlm_rule, usdc_rule) }
}

/// The keeper's compound: half the claimable AQUA to XLM, half to USDC.
fn compound_args(s: &Setup) -> (Vec<CompoundSwap>, i128) {
    let e = &s.f.e;
    let claimable: u128 = e.invoke_contract(
        &s.f.aqua_pool,
        &Symbol::new(e, "get_user_reward"),
        vec![e, s.account.clone().into_val(e)],
    );
    let pull = (claimable as i128) * 999 / 1000;
    let half = pull / 2;
    let swaps = vec![
        e,
        CompoundSwap { token_out: s.f.xlm.clone(), amount_in: half, routes: route(&s.f, Via::Aqua, &s.f.aqua, &s.f.xlm, half), min_out: 1 },
        CompoundSwap {
            token_out: s.f.usdc.clone(),
            amount_in: pull - half,
            routes: route(&s.f, Via::Aqua, &s.f.aqua, &s.f.usdc, pull - half),
            min_out: 1,
        },
    ];
    (swaps, pull)
}

fn call_compound(c: &CompoundCase, swaps: &Vec<CompoundSwap>) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    SeidarStrategyClient::new(e, &s.strategy)
        .try_compound(
            &s.account, &c.pool_rule, &s.f.aqua, swaps, &0u128,
            &(e.ledger().timestamp() + 600),
        )
        .map(|r| r.unwrap())
        .map_err(|err| std::println!("compound refused: {err:?}"))
}

/// Dry pass (mocked auth, guard arm/value checks still run) on an identical
/// fork: the token amounts Aqua's deposit pulls, which the real pass signs.
/// Plain values (soroban objects belong to their Env): token strkey + amount.
fn deposit_transfers() -> (std::vec::Vec<(std::string::String, i128)>, std::vec::Vec<u128>) {
    let c = compound_case();
    let e = &c.s.f.e;
    e.mock_all_auths_allowing_non_root_auth();
    let (swaps, _) = compound_args(&c.s);
    call_compound(&c, &swaps).expect("dry compound");
    let mut out = std::vec::Vec::new();
    let mut desired: std::vec::Vec<u128> = std::vec::Vec::new();
    for (_, inv) in e.auths() {
        if let AuthorizedFunction::Contract((addr, name, args)) = &inv.function {
            if addr == &c.s.f.aqua_pool && name == &Symbol::new(e, "deposit") {
                desired = Vec::<u128>::try_from_val(e, &args.get(1).unwrap()).unwrap().iter().collect();
                for sub in inv.sub_invocations.iter() {
                    if let AuthorizedFunction::Contract((token, _, a)) = &sub.function {
                        out.push((token.to_string().to_string(), i128::try_from_val(e, &a.get(2).unwrap()).unwrap()));
                    }
                }
            }
        }
    }
    (out, desired)
}

/// The account's keeper-signed auth for one compound.
fn compound_auths(c: &CompoundCase, pull: i128, transfers: &[(std::string::String, i128)], desired: &[u128]) -> std::vec::Vec<soroban_sdk::xdr::SorobanAuthorizationEntry> {
    let s = &c.s;
    let e = &s.f.e;
    let (aqua_rule, xlm_rule, usdc_rule) = c.rules;
    let claim = invocation(&s.f.aqua_pool, "claim", std::vec![sv(e, s.account.clone())], std::vec![]);
    let pull_inv = invocation(&s.f.aqua, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, pull)], std::vec![]);
    let mut subs = std::vec::Vec::new();
    let mut ids = vec![e, c.pool_rule];
    let mut want: Vec<u128> = Vec::new(e);
    for d in desired {
        want.push_back(*d);
    }
    for (t, amt) in transfers {
        let t = Address::from_str(e, t);
        subs.push(invocation(&t, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.f.aqua_pool.clone()), sv(e, *amt)], std::vec![]));
        ids.push_back(if t == s.f.xlm { xlm_rule } else { usdc_rule });
    }
    let deposit = invocation(
        &s.f.aqua_pool,
        "deposit",
        std::vec![sv(e, s.account.clone()), sv(e, want), sv(e, 0u128)],
        subs,
    );
    let mut all = std::vec::Vec::new();
    all.extend(keeper_auths(e, &s.account, &s.keeper, vec![e, c.pool_rule], claim));
    all.extend(keeper_auths(e, &s.account, &s.keeper, vec![e, aqua_rule], pull_inv));
    all.extend(keeper_auths(e, &s.account, &s.keeper, ids, deposit));
    all
}

#[test]
fn keeper_compounds_aqua_rewards_into_more_shares() {
    let (transfers, desired) = deposit_transfers();
    let c = compound_case();
    let (swaps, pull) = compound_args(&c.s);
    std::println!("claimable AQUA {} -> pull {pull}; deposit {transfers:?}", pull * 1000 / 999);
    assert!(pull > 0, "no rewards accrued");
    let before = shares_of(&c.s);
    c.s.f.e.set_auths(&compound_auths(&c, pull, &transfers, &desired));
    let after = metered(&c.s, "compound", || call_compound(&c, &swaps)).expect("compound should succeed");
    std::println!("LP shares {before} -> {after}");
    assert!(after > before, "shares must grow");
    assert_eq!(after, shares_of(&c.s));
}

#[test]
fn second_compound_refused_inside_the_cooldown() {
    let (transfers, desired) = deposit_transfers();
    let c = compound_case();
    let (swaps, pull) = compound_args(&c.s);
    c.s.f.e.set_auths(&compound_auths(&c, pull, &transfers, &desired));
    call_compound(&c, &swaps).expect("first compound");
    // A few minutes later: rewards exist again, but the rule is cooling down.
    c.s.f.e.ledger().with_mut(|l| {
        l.sequence_number += 60;
        l.timestamp += 300;
    });
    let (swaps2, _) = compound_args(&c.s);
    c.s.f.e.mock_all_auths_allowing_non_root_auth();
    assert!(call_compound(&c, &swaps2).is_err());
}

#[test]
fn keeper_cannot_withdraw_with_a_compound_rule() {
    let c = compound_case();
    let s = &c.s;
    let e = &s.f.e;
    let shares = shares_of(s);
    let share_token = AquaPoolClient::new(e, &s.f.aqua_pool).share_id();
    let mins = vec![e, 0u128, 0u128];
    let withdraw = invocation(
        &s.f.aqua_pool,
        "withdraw",
        std::vec![sv(e, s.account.clone()), sv(e, shares as u128), sv(e, mins.clone())],
        std::vec![invocation(&share_token, "burn", std::vec![sv(e, s.account.clone()), sv(e, shares)], std::vec![])],
    );
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.pool_rule, c.pool_rule], withdraw));
    let r = SeidarStrategyClient::new(e, &s.strategy).try_lp_exit(&s.account, &c.pool_rule, &mins);
    assert!(r.is_err(), "a Compound rule must not authorize a withdrawal");
    assert_eq!(shares_of(s), shares);
}

// ---------- LP stop loss ----------

struct ExitCase {
    s: Setup,
    pool_rule: u32,
    share_rule: u32,
}

fn exit_case(trigger_px: impl FnOnce(i128) -> i128) -> ExitCase {
    let s = lp_setup(60);
    let px = xlm_usdc_px(&s);
    let p = lp_params(&s, Action::LpExit, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, trigger_px(px))));
    let share_token = AquaPoolClient::new(&s.f.e, &s.f.aqua_pool).share_id();
    let pool_rule = install(&s, &s.f.aqua_pool.clone(), "keeper-lp-exit", p.clone());
    let share_rule = install(&s, &share_token, "keeper-lp-exit-share", p);
    ExitCase { s, pool_rule, share_rule }
}

/// Pro-rata minimums at `bps` of the reserves the shares redeem for.
fn exit_mins(s: &Setup, bps: i128) -> Vec<u128> {
    let e = &s.f.e;
    let pool = AquaPoolClient::new(e, &s.f.aqua_pool);
    let shares = shares_of(s);
    let total = pool.get_total_shares() as i128;
    let mut out = Vec::new(e);
    for r in pool.get_reserves().iter() {
        out.push_back(((r as i128) * shares / total * bps / 10_000) as u128);
    }
    out
}

fn run_exit(c: &ExitCase, mins: Vec<u128>) -> Result<i128, ()> {
    let s = &c.s;
    let e = &s.f.e;
    let shares = shares_of(s);
    let share_token = AquaPoolClient::new(e, &s.f.aqua_pool).share_id();
    let withdraw = invocation(
        &s.f.aqua_pool,
        "withdraw",
        std::vec![sv(e, s.account.clone()), sv(e, shares as u128), sv(e, mins.clone())],
        std::vec![invocation(&share_token, "burn", std::vec![sv(e, s.account.clone()), sv(e, shares)], std::vec![])],
    );
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, c.pool_rule, c.share_rule], withdraw));
    metered(s, "lp_exit", || SeidarStrategyClient::new(e, &s.strategy).try_lp_exit(&s.account, &c.pool_rule, &mins))
        .map(|r| r.unwrap())
        .map_err(|err| std::println!("lp exit refused: {err:?}"))
}

#[test]
fn keeper_exits_the_pool_when_price_falls_below_the_stop() {
    let c = exit_case(|px| px * 105 / 100);
    let e = &c.s.f.e;
    let (xlm0, usdc0) = (token::Client::new(e, &c.s.f.xlm).balance(&c.s.account), token::Client::new(e, &c.s.f.usdc).balance(&c.s.account));
    let mins = exit_mins(&c.s, 9_900);
    let after = run_exit(&c, mins.clone()).expect("exit should fire");
    assert_eq!(after, 0, "all shares withdrawn");
    let got_xlm = token::Client::new(e, &c.s.f.xlm).balance(&c.s.account) - xlm0;
    let got_usdc = token::Client::new(e, &c.s.f.usdc).balance(&c.s.account) - usdc0;
    std::println!("exit returned {got_xlm} XLM + {got_usdc} USDC");
    assert!(got_xlm >= mins.get(0).unwrap() as i128 && got_usdc >= mins.get(1).unwrap() as i128);
    // One-shot: the rule is spent.
    let (_, spent) = SeidarGuardClient::new(e, &c.s.guard).usage(&c.s.account, &c.pool_rule);
    assert!(spent);
}

#[test]
fn lp_exit_refused_before_the_price_falls() {
    let c = exit_case(|px| px * 95 / 100);
    let mins = exit_mins(&c.s, 9_900);
    assert!(run_exit(&c, mins).is_err());
    assert!(shares_of(&c.s) > 0);
}

#[test]
fn lp_exit_refused_with_minimums_below_the_owner_bound() {
    let c = exit_case(|px| px * 105 / 100);
    // 90% minimums: under the 3% slippage bound, so a sandwich could take 10%.
    let mins = exit_mins(&c.s, 9_000);
    assert!(run_exit(&c, mins).is_err());
    assert!(shares_of(&c.s) > 0);
}

#[test]
fn guard_refuses_unsafe_lp_rules_at_install() {
    let s = setup_bare();
    let e = &s.f.e;
    e.mock_all_auths();
    let mut fast = lp_params(&s, Action::Compound, Trigger::Always);
    fast.cooldown_ledgers = 10;
    let mut repeat_exit = lp_params(&s, Action::LpExit, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, SCALAR_7)));
    repeat_exit.one_shot = false;
    let no_trigger_exit = lp_params(&s, Action::LpExit, Trigger::Always);
    for (name, p) in [("fast-compound", fast), ("repeat-exit", repeat_exit), ("no-trigger-exit", no_trigger_exit)] {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| install(&s, &s.f.aqua_pool.clone(), name, p)));
        assert!(r.is_err(), "{name} must be refused");
    }
}

#[allow(dead_code)]
fn _types(e: &Env, v: Val) -> Val {
    v.into_val(e)
}

fn dump(e: &Env, inv: &soroban_sdk::testutils::AuthorizedInvocation, d: usize) {
    if let AuthorizedFunction::Contract((a, n, args)) = &inv.function {
        std::println!("{}{}.{} {:?}", "  ".repeat(d), a.to_string().to_string(), n.to_string(), args.len());
        let _ = e;
    }
    for s in inv.sub_invocations.iter() {
        dump(e, s, d + 1);
    }
}

#[test]
#[ignore]
fn debug_lp_auth_trees() {
    let c = exit_case(|px| px * 105 / 100);
    let e = &c.s.f.e;
    e.mock_all_auths_allowing_non_root_auth();
    let mins = exit_mins(&c.s, 9_900);
    SeidarStrategyClient::new(e, &c.s.strategy).lp_exit(&c.s.account, &c.pool_rule, &mins);
    std::println!("== lp_exit");
    for (who, inv) in e.auths() {
        std::println!("signer {}", who.to_string().to_string());
        dump(e, &inv, 1);
    }
    let c = compound_case();
    let e = &c.s.f.e;
    e.mock_all_auths_allowing_non_root_auth();
    let (swaps, _) = compound_args(&c.s);
    call_compound(&c, &swaps).unwrap();
    std::println!("== compound");
    for (who, inv) in e.auths() {
        std::println!("signer {}", who.to_string().to_string());
        dump(e, &inv, 1);
    }
}
