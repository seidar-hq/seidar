//! XOXNO lending automations (guard XOXNO rules + strategy x_repay /
//! x_boost / x_switch) on a mainnet fork: the real XOXNO controller, its
//! hub 1 / spoke 1 pools (XLM collateral, USDC debt), its price aggregator
//! and swap router with live route bytes from XOXNO's quote server
//! (fixture `xoxno.routes`). See tests/common for the harness.





use base64::Engine;
use crate::common::*;
use seidar_automation_iface::xoxno::{HubAssetKey, XoxnoClient};
use seidar_guard::{Action, GuardParams, Trigger};
use seidar_strategy::SeidarStrategyClient;
use soroban_sdk::{token, vec, Address, Bytes, Env};

struct XRoute {
    name: std::string::String,
    amount_in: i128,
    amount_out: i128,
    xdr: std::vec::Vec<u8>,
}

struct X {
    s: Setup,
    controller: Address,
    id: u64,
    xlm: HubAssetKey,
    usdc: HubAssetKey,
    routes: std::vec::Vec<XRoute>,
}

fn fixture_xoxno(e: &Env) -> (Address, std::vec::Vec<XRoute>) {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fork/fixtures/mainnet.json")).unwrap();
    let j: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let x = &j["xoxno"];
    let b64 = base64::engine::general_purpose::STANDARD;
    let routes = x["routes"]
        .as_array()
        .expect("fixture has no xoxno routes; re-run fork-snapshot.ts")
        .iter()
        .map(|r| XRoute {
            name: r["name"].as_str().unwrap().into(),
            amount_in: r["amountIn"].as_str().unwrap().parse().unwrap(),
            amount_out: r["amountOut"].as_str().unwrap().parse().unwrap(),
            xdr: b64.decode(r["xdr"].as_str().unwrap()).unwrap(),
        })
        .collect();
    (Address::from_str(e, x["controller"].as_str().unwrap()), routes)
}

/// A Seidar account with `coll` XLM supplied on XOXNO spoke 1 and `debt`
/// USDC borrowed (0 = none).
fn setup(coll: i128, debt: i128) -> X {
    let s = setup_bare();
    let e = &s.f.e;
    let (controller, routes) = fixture_xoxno(e);
    let xlm = HubAssetKey { asset: s.f.xlm.clone(), hub_id: 1 };
    let usdc = HubAssetKey { asset: s.f.usdc.clone(), hub_id: 1 };
    e.mock_all_auths();
    token::Client::new(e, &s.f.xlm).transfer(&s.f.whale, &s.account, &coll);
    let ctl = XoxnoClient::new(e, &controller);
    let id = ctl.supply(&s.account, &0, &1, &vec![e, (xlm.clone(), coll)]);
    if debt > 0 {
        ctl.borrow(&s.account, &id, &vec![e, (usdc.clone(), debt)], &None);
    }
    X { s, controller, id, xlm, usdc, routes }
}

fn xroute<'a>(x: &'a X, name: &str) -> &'a XRoute {
    x.routes.iter().find(|r| r.name == name).expect("no such xoxno route")
}

fn hf(x: &X) -> i128 {
    seidar_automation_iface::xoxno::health_7(&x.s.f.e, &x.controller, x.id).unwrap_or(i128::MAX)
}

fn xparams(x: &X, action: Action, trigger: Trigger) -> GuardParams {
    GuardParams {
        action,
        pool: x.controller.clone(),
        strategy: x.s.strategy.clone(),
        router: x.s.f.aggregator.clone(),
        asset: x.s.f.usdc.clone(),
        trigger,
        min_hf: 0,
        max_amount: 0,
        max_fill: 0,
        min_rate: 0,
        account_id: x.id,
        max_slippage_bps: 300,
        max_oracle_age: 3_600,
        cooldown_ledgers: 720,
        fee_bps: AUTOMATION_FEE_BPS,
        one_shot: false,
        sell: None,
        buy: None,
        max_hf: 0,
        lp_dex: 0,
        lp_tick_lower: 0,
        lp_tick_upper: 0,
        lp_token_id: 0,
    }
}

fn rule(x: &X, p: GuardParams) -> u32 {
    install(&x.s, &x.controller.clone(), "keeper-xoxno", p)
}

/// Keeper auth for each controller call the strategy makes as the account.
fn auths(x: &X, rule_id: u32, calls: std::vec::Vec<(&str, std::vec::Vec<soroban_sdk::xdr::ScVal>)>) -> std::vec::Vec<soroban_sdk::xdr::SorobanAuthorizationEntry> {
    let e = &x.s.f.e;
    calls
        .into_iter()
        .flat_map(|(f, args)| keeper_auths(e, &x.s.account, &x.s.keeper, vec![e, rule_id], invocation(&x.controller, f, args, std::vec![])))
        .collect()
}

fn fee_of(amount: i128) -> i128 {
    amount * AUTOMATION_FEE_BPS as i128 / 10_000
}

fn run_repay(x: &X, rule_id: u32, r: &str, close: bool) -> Result<i128, ()> {
    let e = &x.s.f.e;
    let rt = xroute(x, r);
    let swap = Bytes::from_slice(e, &rt.xdr);
    let acct = x.s.account.clone();
    let mut calls = std::vec![
        ("repay_debt_with_collateral", std::vec![
            sv(e, acct.clone()), sv(e, x.id), sv(e, x.xlm.clone()), sv(e, rt.amount_in), sv(e, x.usdc.clone()), sv(e, swap.clone()), sv(e, false),
        ]),
        ("withdraw", std::vec![
            sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.xlm.clone(), fee_of(rt.amount_in))]), sv(e, Some(x.s.strategy.clone())),
        ]),
    ];
    if close {
        calls.push(("withdraw", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.xlm.clone(), 0i128)]), sv(e, None::<Address>)]));
    }
    e.set_auths(&auths(x, rule_id, calls));
    metered(&x.s, if close { "x_close" } else { "x_repay" }, || {
        SeidarStrategyClient::new(e, &x.s.strategy).try_x_repay(
            &acct, &rule_id, &x.xlm, &rt.amount_in, &x.usdc, &swap, &close,
        )
    })
    .map(|r| r.unwrap())
    .map_err(|err| std::println!("x_repay refused: {err:?}"))
}

// ~$176 of XLM against $100 USDC: health ~1.39.
const COLL: i128 = 1_000_0000000;

#[test]
fn keeper_repays_xoxno_debt_with_collateral_when_triggered() {
    let x = setup(COLL, 100_0000000);
    let before = hf(&x);
    assert!(before < 15_000_000 && before > 11_000_000, "setup hf {before}");
    let r = rule(&x, xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000)));
    let ctl = XoxnoClient::new(&x.s.f.e, &x.controller);
    let debt_before = ctl.get_borrow_amount(&x.id, &x.usdc);
    let vault_before = token::Client::new(&x.s.f.e, &x.s.f.xlm).balance(&x.s.vault);
    let after = run_repay(&x, r, "x_xlm_usdc_200", false).expect("x_repay should succeed");
    std::println!("xoxno health {before} -> {after}");
    assert!(after > before, "health must rise");
    // The guard computes health itself; it must agree with XOXNO's (0.1%).
    let ctl_hf = hf(&x);
    assert!((after - ctl_hf).abs() * 1_000 <= ctl_hf, "guard health {after} vs controller {ctl_hf}");
    assert!(ctl.get_borrow_amount(&x.id, &x.usdc) < debt_before, "debt must fall");
    let fee = token::Client::new(&x.s.f.e, &x.s.f.xlm).balance(&x.s.vault) - vault_before;
    assert_eq!(fee, fee_of(200_0000000), "Seidar fee lands in the fee vault");
}

#[test]
fn xoxno_repay_refused_when_not_triggered() {
    let x = setup(COLL, 100_0000000);
    let r = rule(&x, xparams(&x, Action::Repay, Trigger::HealthBelow(12_000_000)));
    assert!(run_repay(&x, r, "x_xlm_usdc_200", false).is_err());
}

#[test]
fn xoxno_rule_bound_to_its_account() {
    // A rule for another XOXNO account id cannot touch this one.
    let x = setup(COLL, 100_0000000);
    let mut p = xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000));
    p.account_id = x.id + 1;
    let r = rule(&x, p);
    assert!(run_repay(&x, r, "x_xlm_usdc_200", false).is_err());
}

#[test]
fn xoxno_direct_controller_calls_refused() {
    // The keeper's signature alone (no strategy arm) moves nothing.
    let x = setup(COLL, 100_0000000);
    let r = rule(&x, xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000)));
    let e = &x.s.f.e;
    let keeper = x.s.keeper.clone();
    let legs = vec![e, (x.xlm.clone(), 100_0000000i128)];
    e.set_auths(&auths(&x, r, std::vec![("withdraw", std::vec![sv(e, x.s.account.clone()), sv(e, x.id), sv(e, legs.clone()), sv(e, Some(keeper.clone()))])]));
    let res = XoxnoClient::new(e, &x.controller).try_withdraw(&x.s.account, &x.id, &legs, &Some(keeper));
    assert!(res.is_err(), "unarmed withdraw must fail");
}

#[test]
fn keeper_closes_xoxno_position_on_price() {
    let x = setup(COLL, 100_0000000);
    let e = &x.s.f.e;
    // XLM/USDC below a price far above spot: fires now.
    let mut p = xparams(&x, Action::Close, Trigger::PriceBelow(price_cond(&x.s.f.xlm, &x.s.f.usdc, 10_000_000)));
    p.one_shot = true;
    let r = rule(&x, p);
    let wallet_before = token::Client::new(e, &x.s.f.xlm).balance(&x.s.account);
    let after = run_repay(&x, r, "x_xlm_usdc_700", true).expect("close should succeed");
    let ctl = XoxnoClient::new(e, &x.controller);
    assert_eq!(ctl.get_total_borrow_usd(&x.id), 0, "debt-free");
    assert_eq!(after, i128::MAX);
    let back = token::Client::new(e, &x.s.f.xlm).balance(&x.s.account) - wallet_before;
    std::println!("xoxno close: {back} XLM back in the account");
    assert!(back > 0, "remaining collateral returns to the account");
}

#[test]
fn keeper_switches_xoxno_collateral_on_price() {
    let x = setup(COLL, 30_0000000);
    let e = &x.s.f.e;
    let mut p = xparams(&x, Action::Switch, Trigger::PriceBelow(price_cond(&x.s.f.xlm, &x.s.f.usdc, 10_000_000)));
    p.one_shot = true;
    p.max_amount = 100_0000000;
    p.min_hf = 11_000_000;
    p.sell = Some(x.s.f.xlm.clone());
    let r = rule(&x, p);
    let rt = xroute(&x, "x_xlm_usdc_100");
    let swap = Bytes::from_slice(e, &rt.xdr);
    let ctl = XoxnoClient::new(e, &x.controller);
    let acct = x.s.account.clone();
    let usdc_before = ctl.get_collateral_amount(&x.id, &x.usdc);
    let quoted = rt.amount_out;
    e.set_auths(&auths(&x, r, std::vec![
        ("swap_collateral", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, x.xlm.clone()), sv(e, rt.amount_in), sv(e, x.usdc.clone()), sv(e, swap.clone())]),
        ("withdraw", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), fee_of(quoted))]), sv(e, Some(x.s.strategy.clone()))]),
    ]));
    let after = metered(&x.s, "x_switch", || {
        SeidarStrategyClient::new(e, &x.s.strategy).try_x_switch(&acct, &r, &x.xlm, &rt.amount_in, &x.usdc, &swap, &quoted)
    })
    .expect("x_switch should succeed")
    .unwrap();
    let added = ctl.get_collateral_amount(&x.id, &x.usdc) - usdc_before;
    std::println!("xoxno switch: +{added} USDC collateral, health {after}");
    assert!(added > 0 && after >= 11_000_000);
}

#[test]
fn keeper_boosts_xoxno_position_when_healthy() {
    // ~$176 XLM against $30 USDC: health ~4.6; boost above 2.5, floor 1.5.
    let x = setup(COLL, 30_0000000);
    let e = &x.s.f.e;
    let before = hf(&x);
    let mut p = xparams(&x, Action::Boost, Trigger::HealthAbove(25_000_000));
    p.min_hf = 15_000_000;
    let r = rule(&x, p);
    let borrow = 20_0000000i128;
    let routes = route(&x.s.f, Via::SoroswapPair, &x.s.f.usdc, &x.s.f.xlm, borrow);
    let min_out = quote_out(&x.s, borrow, &vec![e, x.s.f.usdc.clone(), x.s.f.xlm.clone()]) * 95 / 100;
    let acct = x.s.account.clone();
    e.set_auths(&auths(&x, r, std::vec![(
        "borrow",
        std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), borrow)]), sv(e, Some(x.s.strategy.clone()))],
    )]));
    let after = metered(&x.s, "x_boost", || {
        SeidarStrategyClient::new(e, &x.s.strategy).try_x_boost(&acct, &r, &x.usdc, &borrow, &x.xlm, &routes, &min_out)
    })
    .expect("x_boost should succeed")
    .unwrap();
    std::println!("xoxno boost: health {before} -> {after}");
    assert!(after < before && after >= 15_000_000);
}

#[test]
fn xoxno_boost_refused_below_floor() {
    let x = setup(COLL, 30_0000000);
    let e = &x.s.f.e;
    // Floor 4.0 under a 4.2 trigger: a 20 USDC boost lands below it.
    let mut p = xparams(&x, Action::Boost, Trigger::HealthAbove(42_000_000));
    p.min_hf = 40_000_000;
    let r = rule(&x, p);
    let borrow = 20_0000000i128;
    let routes = route(&x.s.f, Via::SoroswapPair, &x.s.f.usdc, &x.s.f.xlm, borrow);
    let min_out = quote_out(&x.s, borrow, &vec![e, x.s.f.usdc.clone(), x.s.f.xlm.clone()]) * 95 / 100;
    let acct = x.s.account.clone();
    e.set_auths(&auths(&x, r, std::vec![(
        "borrow",
        std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), borrow)]), sv(e, Some(x.s.strategy.clone()))],
    )]));
    let res = SeidarStrategyClient::new(e, &x.s.strategy).try_x_boost(&acct, &r, &x.usdc, &borrow, &x.xlm, &routes, &min_out);
    assert!(res.is_err());
}

#[test]
#[ignore]
fn cost_of_raw_swap_collateral() {
    let x = setup(COLL, 30_0000000);
    let e = &x.s.f.e;
    let rt = xroute(&x, "x_xlm_usdc_100");
    let swap = Bytes::from_slice(e, &rt.xdr);
    e.mock_all_auths();
    metered(&x.s, "raw swap_collateral", || XoxnoClient::new(e, &x.controller).swap_collateral(&x.s.account, &x.id, &x.xlm, &rt.amount_in, &x.usdc, &swap));
    let rt2 = xroute(&x, "x_xlm_usdc_200");
    let swap2 = Bytes::from_slice(e, &rt2.xdr);
    metered(&x.s, "raw repay_debt_with_collateral", || XoxnoClient::new(e, &x.controller).repay_debt_with_collateral(&x.s.account, &x.id, &x.xlm, &rt2.amount_in, &x.usdc, &swap2, &false));
    metered(&x.s, "hf", || seidar_automation_iface::xoxno::health_7(e, &x.controller, x.id));
    metered(&x.s, "coll usd", || XoxnoClient::new(e, &x.controller).get_total_collateral_usd(&x.id));
    let ctl = XoxnoClient::new(e, &x.controller);
    metered(&x.s, "bor usd", || ctl.get_total_borrow_usd(&x.id));
    metered(&x.s, "positions", || ctl.get_account_positions(&x.id));
    metered(&x.s, "coll amount", || ctl.get_collateral_amount(&x.id, &x.xlm));
    metered(&x.s, "borrow amount", || ctl.get_borrow_amount(&x.id, &x.usdc));
    let agg = ctl.price_aggregator();
    metered(&x.s, "quotes 2", || seidar_automation_iface::xoxno::XoxnoPricesClient::new(e, &agg).quotes(&vec![e,
        seidar_automation_iface::xoxno::PriceKey::Token(x.s.f.xlm.clone()), seidar_automation_iface::xoxno::PriceKey::Token(x.s.f.usdc.clone())]));
    metered(&x.s, "quotes 1", || seidar_automation_iface::xoxno::XoxnoPricesClient::new(e, &agg).quotes(&vec![e,
        seidar_automation_iface::xoxno::PriceKey::Token(x.s.f.xlm.clone())]));
    metered(&x.s, "prices 2", || seidar_automation_iface::xoxno::XoxnoPricesClient::new(e, &agg).prices(&vec![e,
        seidar_automation_iface::xoxno::PriceKey::Token(x.s.f.xlm.clone()), seidar_automation_iface::xoxno::PriceKey::Token(x.s.f.usdc.clone())]));
    metered(&x.s, "withdraw", || ctl.withdraw(&x.s.account, &x.id, &vec![e, (x.xlm.clone(), 1_0000000i128)], &None));
}

/// Two collaterals (XLM, USDC) and two debts (USDC, XLM): the heaviest shape
/// the hub-1 fixture supports. Every guarded action must stay inside the
/// network's CPU / memory limits on it (metered asserts them).
fn setup_multi() -> X {
    let x = setup(COLL, 0);
    let e = &x.s.f.e;
    e.mock_all_auths();
    let ctl = XoxnoClient::new(e, &x.controller);
    token::Client::new(e, &x.s.f.usdc).transfer(&x.s.f.whale, &x.s.account, &40_0000000);
    ctl.supply(&x.s.account, &x.id, &1, &vec![e, (x.usdc.clone(), 40_0000000i128)]);
    ctl.borrow(&x.s.account, &x.id, &vec![e, (x.usdc.clone(), 90_0000000i128), (x.xlm.clone(), 50_0000000i128)], &None);
    x
}

#[test]
fn xoxno_multi_asset_repay_fits_cpu() {
    let x = setup_multi();
    let before = hf(&x);
    std::println!("multi-asset hf {before}");
    let r = rule(&x, xparams(&x, Action::Repay, Trigger::HealthBelow(29_000_000)));
    let after = run_repay(&x, r, "x_xlm_usdc_200", false).expect("multi-asset x_repay should succeed");
    assert!(after > before);
    let ctl_hf = hf(&x);
    assert!((after - ctl_hf).abs() * 1_000 <= ctl_hf, "guard health {after} vs controller {ctl_hf}");
}

#[test]
fn xoxno_multi_asset_switch_fits_cpu() {
    let x = setup_multi();
    let e = &x.s.f.e;
    let mut p = xparams(&x, Action::Switch, Trigger::PriceBelow(price_cond(&x.s.f.xlm, &x.s.f.usdc, 10_000_000)));
    p.one_shot = true;
    p.max_amount = 100_0000000;
    p.min_hf = 11_000_000;
    p.sell = Some(x.s.f.xlm.clone());
    let r = rule(&x, p);
    let rt = xroute(&x, "x_xlm_usdc_100");
    let swap = Bytes::from_slice(e, &rt.xdr);
    let acct = x.s.account.clone();
    let quoted = rt.amount_out;
    e.set_auths(&auths(&x, r, std::vec![
        ("swap_collateral", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, x.xlm.clone()), sv(e, rt.amount_in), sv(e, x.usdc.clone()), sv(e, swap.clone())]),
        ("withdraw", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), fee_of(quoted))]), sv(e, Some(x.s.strategy.clone()))]),
    ]));
    metered(&x.s, "multi x_switch", || {
        SeidarStrategyClient::new(e, &x.s.strategy).try_x_switch(&acct, &r, &x.xlm, &rt.amount_in, &x.usdc, &swap, &quoted)
    })
    .expect("multi-asset x_switch should succeed")
    .unwrap();
}

#[test]
#[ignore]
fn cost_breakdown_warm() {
    let x = setup_multi();
    let e = &x.s.f.e;
    e.mock_all_auths();
    let ctl = XoxnoClient::new(e, &x.controller);
    let agg = ctl.price_aggregator();
    let id = x.id;
    // One contract call that does every read twice: the second pass is warm.
    let quotes = |n: usize| {
        let mut k = vec![e];
        for a in [&x.s.f.xlm, &x.s.f.usdc].iter().take(n) {
            k.push_back(seidar_automation_iface::xoxno::PriceKey::Token((*a).clone()));
        }
        seidar_automation_iface::xoxno::XoxnoPricesClient::new(e, &agg).quotes(&k)
    };
    for pass in 0..2 {
        std::println!("-- pass {pass}");
        metered(&x.s, "hf", || ctl.get_health_factor(&id));
        metered(&x.s, "positions", || ctl.get_account_positions(&id));
        metered(&x.s, "coll amount", || ctl.get_collateral_amount(&id, &x.xlm));
        metered(&x.s, "borrow amount", || ctl.get_borrow_amount(&id, &x.usdc));
        metered(&x.s, "coll usd", || ctl.get_total_collateral_usd(&id));
        metered(&x.s, "borrow usd", || ctl.get_total_borrow_usd(&id));
        metered(&x.s, "quotes 2", || quotes(2));
        metered(&x.s, "quotes 1", || quotes(1));
        metered(&x.s, "balance", || token::Client::new(e, &x.s.f.xlm).balance(&x.s.account));
        metered(&x.s, "decimals", || token::Client::new(e, &x.s.f.xlm).decimals());
    }
}

// ---------- second audit pass (AUDIT.md B2 / B3 on XOXNO) ----------

fn xerr(code: u32) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(code)
}

/// x_switch of `route` (XLM -> USDC) on rule `r`; the guard's error, if any.
fn try_switch(x: &X, r: u32, route_name: &str) -> Result<i128, soroban_sdk::Error> {
    let e = &x.s.f.e;
    let rt = xroute(x, route_name);
    let swap = Bytes::from_slice(e, &rt.xdr);
    let acct = x.s.account.clone();
    let quoted = rt.amount_out;
    e.set_auths(&auths(x, r, std::vec![
        ("swap_collateral", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, x.xlm.clone()), sv(e, rt.amount_in), sv(e, x.usdc.clone()), sv(e, swap.clone())]),
        ("withdraw", std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), fee_of(quoted))]), sv(e, Some(x.s.strategy.clone()))]),
    ]));
    match SeidarStrategyClient::new(e, &x.s.strategy).try_x_switch(&acct, &r, &x.xlm, &rt.amount_in, &x.usdc, &swap, &quoted) {
        Ok(Ok(h)) => Ok(h),
        Err(Ok(err)) => Err(err),
        other => panic!("unexpected x_switch result {other:?}"),
    }
}

fn switch_rule(x: &X, max_amount: i128, sell: &Address) -> u32 {
    let mut p = xparams(x, Action::Switch, Trigger::PriceBelow(price_cond(&x.s.f.xlm, &x.s.f.usdc, 10_000_000)));
    p.one_shot = true;
    p.max_amount = max_amount;
    p.min_hf = 11_000_000;
    p.sell = Some(sell.clone());
    rule(x, p)
}

/// First pass: only the Blend switch had the 99% floor, so a dust XOXNO
/// switch (100 XLM of a 700 XLM rule) spent the owner's one-shot rule.
#[test]
fn a_dust_xoxno_switch_cannot_spend_the_rule() {
    let x = setup(COLL, 30_0000000);
    let r = switch_rule(&x, 700_0000000, &x.s.f.xlm.clone());
    assert_eq!(try_switch(&x, r, "x_xlm_usdc_100"), Err(crate::second_pass::auth_refused()), "100 of 700 is a dust switch");
    let (_, spent) = seidar_guard::SeidarGuardClient::new(&x.s.f.e, &x.s.guard).usage(&x.s.account, &r);
    assert!(!spent);
    try_switch(&x, r, "x_xlm_usdc_700").expect("the whole amount switches");
}

#[test]
fn an_xoxno_switch_keeps_its_source() {
    let x = setup(COLL, 30_0000000);
    // A rule to switch some other collateral: switching XLM is refused.
    let r = switch_rule(&x, 100_0000000, &x.s.f.aqua.clone());
    assert_eq!(try_switch(&x, r, "x_xlm_usdc_100"), Err(crate::second_pass::auth_refused()));
}

#[test]
fn an_xoxno_repay_only_sells_and_repays_its_pinned_assets() {
    let x = setup(COLL, 100_0000000);
    let mut p = xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000));
    p.sell = Some(x.s.f.usdc.clone());
    let r = rule(&x, p);
    assert!(run_repay(&x, r, "x_xlm_usdc_200", false).is_err(), "pinned to sell USDC");
    let mut p = xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000));
    p.buy = Some(x.s.f.xlm.clone());
    let r = rule(&x, p);
    assert!(run_repay(&x, r, "x_xlm_usdc_200", false).is_err(), "pinned to repay XLM");
    let mut p = xparams(&x, Action::Repay, Trigger::HealthBelow(15_000_000));
    p.sell = Some(x.s.f.xlm.clone());
    p.buy = Some(x.s.f.usdc.clone());
    let r = rule(&x, p);
    run_repay(&x, r, "x_xlm_usdc_200", false).expect("pinned repay");
}

fn try_x_boost(x: &X, r: u32) -> Result<i128, soroban_sdk::Error> {
    let e = &x.s.f.e;
    let borrow = 20_0000000i128;
    let routes = route(&x.s.f, Via::SoroswapPair, &x.s.f.usdc, &x.s.f.xlm, borrow);
    let min_out = quote_out(&x.s, borrow, &vec![e, x.s.f.usdc.clone(), x.s.f.xlm.clone()]) * 95 / 100;
    let acct = x.s.account.clone();
    e.set_auths(&auths(x, r, std::vec![(
        "borrow",
        std::vec![sv(e, acct.clone()), sv(e, x.id), sv(e, vec![e, (x.usdc.clone(), borrow)]), sv(e, Some(x.s.strategy.clone()))],
    )]));
    match SeidarStrategyClient::new(e, &x.s.strategy).try_x_boost(&acct, &r, &x.usdc, &borrow, &x.xlm, &routes, &min_out) {
        Ok(Ok(h)) => Ok(h),
        Err(Ok(err)) => Err(err),
        other => panic!("unexpected x_boost result {other:?}"),
    }
}

#[test]
fn an_xoxno_boost_only_buys_its_pinned_collateral() {
    let x = setup(COLL, 30_0000000);
    let mut p = xparams(&x, Action::Boost, Trigger::HealthAbove(25_000_000));
    p.min_hf = 15_000_000;
    p.buy = Some(x.s.f.usdc.clone());
    let r = rule(&x, p);
    // The strategy supplies XLM: only USDC collateral may grow.
    assert_eq!(try_x_boost(&x, r), Err(xerr(2)));
}

#[test]
fn an_xoxno_boost_stays_under_its_ceiling() {
    let x = setup(COLL, 30_0000000);
    let mut p = xparams(&x, Action::Boost, Trigger::HealthAbove(25_000_000));
    p.min_hf = 15_000_000;
    p.max_hf = 20_000_000;
    let r = rule(&x, p);
    // 20 USDC more debt lands near ~2.9, above the 2.0 ceiling.
    assert_eq!(try_x_boost(&x, r), Err(xerr(19)));
}

#[test]
fn an_xoxno_boost_prices_pinned_assets_absent_from_positions() {
    let x = setup(COLL, 0);
    let e = &x.s.f.e;
    e.mock_all_auths();
    // Only XLM collateral and XLM debt exist in positions; USDC is pinned as `sell` (borrowed debt).
    XoxnoClient::new(e, &x.controller).borrow(&x.s.account, &x.id, &vec![e, (x.xlm.clone(), 200_0000000i128)], &None);
    let mut p = xparams(&x, Action::Boost, Trigger::HealthAbove(25_000_000));
    p.min_hf = 15_000_000;
    p.sell = Some(x.s.f.usdc.clone());
    p.buy = Some(x.s.f.xlm.clone());
    let r = rule(&x, p);
    let after = try_x_boost(&x, r).expect("pinned sell asset missing from initial positions must still be priced at arm_x");
    assert!(after >= 15_000_000);
}
