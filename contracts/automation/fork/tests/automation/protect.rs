//! Liquidation protection (guard action Repay, health trigger) on a mainnet
//! fork. See tests/common for the harness.





use crate::common::*;
use seidar_automation_iface::{BlendPoolClient, FlashLoan, Request, REQ_REPAY, REQ_WITHDRAW_COLLATERAL};
use seidar_guard::{Action, Trigger};
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{vec, Vec};

struct Prot {
    s: Setup,
    pool_rule: u32,
    usdc_rule: u32,
}

/// XLM-collateral / USDC-debt position at ~1.4 health, protection rules
/// installed with `trigger_hf`.
fn setup(trigger_hf: i128) -> Prot {
    let s = setup_position(20_000_0000000, 14_000_000);
    let p = params(&s, Action::Repay, Trigger::HealthBelow(trigger_hf));
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-pool", p);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    Prot { s, pool_rule, usdc_rule }
}

/// Sizes a protective action: withdraw `bps` of collateral, swap quote via
/// the real Soroswap pair, repay 98.5% of the quote.
fn sizing(s: &Setup, bps: i128) -> (i128, i128, i128) {
    let withdraw = collateral_of(s, &s.f.xlm) * bps / 10_000;
    let quote = quote_out(s, withdraw, &vec![&s.f.e, s.f.xlm.clone(), s.f.usdc.clone()]);
    (withdraw, quote * 985 / 1000, quote * 99 / 100)
}

fn run_protect(p: &Prot, withdraw: i128, repay: i128, min_out: i128) -> Result<i128, ()> {
    let s = &p.s;
    let e = &s.f.e;
    let requests: Vec<Request> = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, repay, (p.pool_rule, p.usdc_rule)));
    metered(s, "protect", || {
        SeidarStrategyClient::new(e, &s.strategy).try_protect(&s.account, &p.pool_rule,
            &s.f.xlm,
            &withdraw,
            &s.f.usdc,
            &repay,
            &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw),
            &min_out,
            &(e.ledger().timestamp() + 600),
            &(e.ledger().sequence() + 12),
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("protect refused: {err:?}"))
}

#[test]
fn keeper_repays_with_collateral_when_triggered() {
    let p = setup(15_000_000); // trigger 1.5, position at ~1.4
    assert!(p.s.hf < 15_000_000 && p.s.hf > 13_000_000, "setup hf {}", p.s.hf);
    let debt_before = debt_of(&p.s, &p.s.f.usdc);
    let (withdraw, repay, min_out) = sizing(&p.s, 1_000);
    let after = run_protect(&p, withdraw, repay, min_out).expect("protect should succeed");
    std::println!("health {} -> {}", p.s.hf, after);
    assert!(after > p.s.hf, "health must rise");
    assert!(debt_of(&p.s, &p.s.f.usdc) < debt_before, "debt must fall");
}

#[test]
fn guard_refuses_when_not_triggered() {
    let p = setup(12_000_000); // trigger 1.2, position at ~1.4
    let (withdraw, repay, min_out) = sizing(&p.s, 1_000);
    assert!(run_protect(&p, withdraw, repay, min_out).is_err());
}

#[test]
fn guard_refuses_value_skim() {
    let p = setup(15_000_000);
    let (withdraw, repay, _) = sizing(&p.s, 1_000);
    // Keeper repays only half the swap value and would keep the rest.
    let skim = repay / 2;
    assert!(run_protect(&p, withdraw, skim, skim).is_err());
}

#[test]
fn guard_refuses_a_second_protection_inside_the_cooldown() {
    let p = setup(15_000_000);
    let (withdraw, repay, min_out) = sizing(&p.s, 300);
    run_protect(&p, withdraw, repay, min_out).expect("first protection");
    let (withdraw, repay, min_out) = sizing(&p.s, 300);
    assert!(run_protect(&p, withdraw, repay, min_out).is_err(), "cooldown must block");
}

/// When no guarded rule authorized the flash (the host only recorded auth,
/// as in the keeper's first simulation pass, or the owner signed through its
/// own rule), settle finds no keeper record and holds nothing against it.
/// The rule still has to be armed (live + triggered) by the strategy.
#[test]
fn simulation_without_enforce_still_settles() {
    let p = setup(15_000_000);
    let s = &p.s;
    let e = &s.f.e;
    let (withdraw, repay, min_out) = sizing(s, 1_000);
    e.mock_all_auths_allowing_non_root_auth();
    let after = SeidarStrategyClient::new(e, &s.strategy).protect(&s.account, &p.pool_rule, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
        &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw), &min_out, &(e.ledger().timestamp() + 600), &(e.ledger().sequence() + 12),
    );
    assert!(after > s.hf);
    // Not triggered: the strategy can't even arm it.
    let q = setup(12_000_000);
    let e = &q.s.f.e;
    e.mock_all_auths_allowing_non_root_auth();
    let (withdraw, repay, min_out) = sizing(&q.s, 1_000);
    let r = SeidarStrategyClient::new(e, &q.s.strategy).try_protect(&q.s.account, &q.pool_rule, &q.s.f.xlm, &withdraw, &q.s.f.usdc, &repay,
        &route(&q.s.f, Via::Aqua, &q.s.f.xlm, &q.s.f.usdc, withdraw), &min_out, &(e.ledger().timestamp() + 600), &(e.ledger().sequence() + 12),
    );
    assert!(r.is_err(), "arm checks the trigger");
}

#[test]
fn keeper_cannot_withdraw_directly() {
    let p = setup(15_000_000);
    let s = &p.s;
    let e = &s.f.e;
    let requests: Vec<Request> = vec![e, Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: 1_000_0000000 }];
    let root = invocation(
        &s.f.pool,
        "submit",
        std::vec![sv(e, s.account.clone()), sv(e, s.account.clone()), sv(e, s.account.clone()), sv(e, requests.clone())],
        std::vec![],
    );
    e.cost_estimate().budget().reset_unlimited();
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, p.pool_rule], root));
    let res = BlendPoolClient::new(e, &s.f.pool).try_submit(&s.account, &s.account, &s.account, &requests);
    assert!(res.is_err(), "direct collateral withdrawal by the keeper must fail");
}

#[test]
#[ignore]
fn debug_protect_trace() {
    let p = setup(15_000_000);
    let s = &p.s;
    let e = &s.f.e;
    let (withdraw, repay, min_out) = sizing(s, 1_000);
    let requests: Vec<Request> = vec![e,
        Request { request_type: REQ_REPAY, address: s.f.usdc.clone(), amount: repay },
        Request { request_type: REQ_WITHDRAW_COLLATERAL, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) + 1 },
        Request { request_type: REQ_REPAY, address: s.f.xlm.clone(), amount: withdraw + dust(s, &s.f.xlm) },
    ];
    let flash = FlashLoan { contract: s.receiver.clone(), asset: s.f.xlm.clone(), amount: withdraw };
    e.set_auths(&flash_auths(s, flash, requests, &s.f.usdc, repay, (p.pool_rule, p.usdc_rule)));
    e.cost_estimate().budget().reset_unlimited();
    SeidarStrategyClient::new(e, &s.strategy).protect(&s.account, &p.pool_rule, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
        &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw), &min_out, &(e.ledger().timestamp() + 600), &(e.ledger().sequence() + 12),
    );
}
