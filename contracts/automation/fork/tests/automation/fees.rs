//! Seidar's service fees on a mainnet fork: the automation fee fixed in the
//! strategy (flash actions and limit orders), the user-swap fee taken by the
//! router, and who can move accrued fees. See tests/common for the harness.





use crate::common::*;
use seidar_automation_iface::{FlashLoan, Request, REQ_REPAY, REQ_WITHDRAW_COLLATERAL};
use seidar_guard::{Action, Trigger, RATE_SCALE};
use seidar_router::SeidarRouterClient;
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{testutils::Address as _, token, vec, Address};

fn xlm_usdc(s: &Setup) -> soroban_sdk::Vec<Address> {
    vec![&s.f.e, s.f.xlm.clone(), s.f.usdc.clone()]
}

#[test]
fn automation_fee_goes_to_the_vault() {
    let s = setup_position(20_000_0000000, 20_000_000);
    let px = oracle_cross(&s, &s.f.xlm, &s.f.usdc);
    let p = params(&s, Action::Repay, Trigger::PriceBelow(price_cond(&s.f.xlm, &s.f.usdc, px * 105 / 100)));
    let pool_rule = install(&s, &s.f.pool.clone(), "keeper-repay-px", p);
    let usdc_rule = install_approve(&s, &s.f.usdc.clone());
    let e = &s.f.e;
    let usdc = token::Client::new(e, &s.f.usdc);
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
    let (vault0, acct0) = (usdc.balance(&s.vault), usdc.balance(&s.account));
    let after = metered(&s, "repay-with-fee", || {
        SeidarStrategyClient::new(e, &s.strategy).protect(
            &s.account, &pool_rule, &s.f.xlm, &withdraw, &s.f.usdc, &repay,
            &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, withdraw), &(quote * 99 / 100), &(e.ledger().timestamp() + 600),
            &(e.ledger().sequence() + 12),
        )
    });
    assert!(after > s.hf);
    let fee = usdc.balance(&s.vault) - vault0;
    // Net = repaid + what stayed in the account; the fee is 0.3% of net + fee.
    let net = repay + usdc.balance(&s.account) - acct0;
    std::println!("automation fee {fee} on {} gross", net + fee);
    assert!(fee > 0);
    assert_eq!(fee, (net + fee) * AUTOMATION_FEE_BPS as i128 / 10_000);
}

#[test]
fn limit_order_fee_comes_off_the_output_and_the_limit_still_holds() {
    let s = setup_position(20_000_0000000, 0);
    let e = &s.f.e;
    e.mock_all_auths();
    token::Client::new(e, &s.f.xlm).transfer(&s.f.whale, &s.account, &10_000_0000000);
    let unit = 100_0000000;
    let quote = quote_out(&s, unit, &xlm_usdc(&s));
    let mut p = params(&s, Action::Swap, Trigger::Always);
    p.max_amount = 1_000_0000000;
    p.min_rate = quote * RATE_SCALE / unit * 97 / 100;
    let rule = install(&s, &s.f.xlm.clone(), "keeper-limit", p.clone());
    let amount = 400_0000000;
    let root = invocation(&s.f.xlm, "transfer", std::vec![sv(e, s.account.clone()), sv(e, s.strategy.clone()), sv(e, amount)], std::vec![]);
    e.set_auths(&keeper_auths(e, &s.account, &s.keeper, vec![e, rule], root));
    let usdc = token::Client::new(e, &s.f.usdc);
    let (vault0, acct0) = (usdc.balance(&s.vault), usdc.balance(&s.account));
    let out = metered(&s, "limit-with-fee", || {
        SeidarStrategyClient::new(e, &s.strategy).swap(
            &s.account, &rule, &s.f.xlm, &s.f.usdc, &amount,
            &route(&s.f, Via::SoroswapPair, &s.f.xlm, &s.f.usdc, amount), &(e.ledger().timestamp() + 600),
        )
    });
    let fee = usdc.balance(&s.vault) - vault0;
    assert_eq!(usdc.balance(&s.account) - acct0, out, "the account gets the net");
    assert_eq!(fee, (out + fee) * AUTOMATION_FEE_BPS as i128 / 10_000);
    let min_out = (amount * p.min_rate + RATE_SCALE - 1) / RATE_SCALE;
    assert!(out >= min_out, "owner's limit holds after the fee");
}

#[test]
#[should_panic]
fn strategy_refuses_a_fee_above_the_cap() {
    let f = load_fork();
    let e = &f.e;
    let admin = Address::generate(e);
    let vault = Address::generate(e);
    let guard = e.register(GUARD_WASM, ());
    let receiver_hash = e.deployer().upload_contract_wasm(RECEIVER_WASM);
    e.register(STRATEGY_WASM, (admin, guard, vault, 101u32, 20u32, receiver_hash));
}

// ---------- user swaps through the router ----------

fn user_with_xlm(s: &Setup) -> Address {
    let e = &s.f.e;
    e.mock_all_auths();
    let user = Address::generate(e);
    token::Client::new(e, &s.f.xlm).transfer(&s.f.whale, &user, &2_000_0000000);
    user
}

#[test]
fn user_swap_through_the_router_pays_its_fee() {
    let s = setup_position(1_000_0000000, 0);
    let user = user_with_xlm(&s);
    let e = &s.f.e;
    let usdc = token::Client::new(e, &s.f.usdc);
    let amount = 400_0000000;
    for via in [Via::SoroswapPair, Via::Aqua, Via::Mixed] {
        let (vault0, user0) = (usdc.balance(&s.vault), usdc.balance(&user));
        let quote = quote_out(&s, amount, &xlm_usdc(&s));
        let net = metered(&s, "router-swap", || {
            SeidarRouterClient::new(e, &s.vault).swap(
                &user, &s.f.xlm, &amount, &s.f.usdc, &(quote * 97 / 100), &route(&s.f, via, &s.f.xlm, &s.f.usdc, amount), &25,
            )
        });
        let fee = usdc.balance(&s.vault) - vault0;
        std::println!("{via:?}: user {net}, fee {fee}");
        assert_eq!(usdc.balance(&user) - user0, net);
        assert_eq!(fee, (net + fee) * 25 / 10_000);
    }
}

#[test]
fn router_refuses_a_fee_above_the_cap() {
    let s = setup_position(1_000_0000000, 0);
    let user = user_with_xlm(&s);
    let e = &s.f.e;
    let amount = 100_0000000;
    let r = SeidarRouterClient::new(e, &s.vault).try_swap(
        &user, &s.f.xlm, &amount, &s.f.usdc, &0, &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, amount), &101,
    );
    assert!(r.is_err());
}

#[test]
fn router_refuses_when_the_net_is_below_the_minimum() {
    let s = setup_position(1_000_0000000, 0);
    let user = user_with_xlm(&s);
    let e = &s.f.e;
    let amount = 100_0000000;
    let quote = quote_out(&s, amount, &xlm_usdc(&s));
    // 0.5% under the quote passes without a fee; the 1% fee pushes it below.
    let r = SeidarRouterClient::new(e, &s.vault).try_swap(
        &user, &s.f.xlm, &amount, &s.f.usdc, &(quote * 995 / 1000), &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, amount), &100,
    );
    assert!(r.is_err());
}

#[test]
fn only_the_admin_moves_accrued_fees() {
    let s = setup_position(1_000_0000000, 0);
    let user = user_with_xlm(&s);
    let e = &s.f.e;
    let usdc = token::Client::new(e, &s.f.usdc);
    let amount = 400_0000000;
    let router = SeidarRouterClient::new(e, &s.vault);
    router.swap(&user, &s.f.xlm, &amount, &s.f.usdc, &0, &route(&s.f, Via::Aqua, &s.f.xlm, &s.f.usdc, amount), &25);
    let fees = usdc.balance(&s.vault);
    assert!(fees > 0);
    // Without the admin's signature: refused.
    e.set_auths(&[]);
    assert!(router.try_claim(&s.f.usdc, &fees, &user).is_err());
    // Admin: fees move to the destination it names.
    let dest = Address::generate(e);
    e.mock_all_auths();
    router.claim(&s.f.usdc, &fees, &dest);
    assert_eq!(e.auths()[0].0, s.admin, "claim is authorized by the admin");
    assert_eq!(usdc.balance(&dest), fees);
}
