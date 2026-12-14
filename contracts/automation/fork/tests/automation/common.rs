#![allow(dead_code)]
//! Shared mainnet-fork harness: fixture loader, OZ auth-entry builders, and
//! a Seidar account holding an XLM-collateral / USDC-debt Blend position.
//!
//! Real Blend Fixed v2.1 pool, Reflector oracle, XLM/USDC SACs, Soroswap
//! router/pairs, the Soroswap aggregator and the Aqua pools its live routes
//! used (fixture `routes`) from mainnet ledger entries; the Seidar account,
//! guard, strategy (+ the receiver it deploys) and router run on top as their
//! RELEASE WASMs (build first: `stellar contract build`), so CPU is metered as
//! on chain. The account's __check_auth and the guard policy run for real (no
//! mocked auth on keeper calls). The keeper is a delegated-signer stand-in
//! (always-approving custom account), exactly like OZ's own delegated-signer
//! tests.




use base64::Engine;
use seidar_automation_iface::{
    health_factor, price, BlendPoolClient, Request, Route, REQ_BORROW, REQ_SUPPLY_COLLATERAL,
};
use seidar_guard::{Action, GuardParams, PriceCond, Trigger};
use seidar_strategy::SeidarStrategyClient;

/// The release WASMs under test (contracts/target, `stellar contract build`).
pub const ACCOUNT_WASM: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/seidar_account.wasm"));
pub const GUARD_WASM: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/seidar_guard.wasm"));
pub const STRATEGY_WASM: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/seidar_strategy.wasm"));
pub const RECEIVER_WASM: &[u8] =
    include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/seidar_automation_receiver.wasm"));
pub const ROUTER_WASM: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/wasm32v1-none/release/seidar_router.wasm"));

/// Seidar's automation fee in these tests (0.3%, as on Seidar's deploys).
pub const AUTOMATION_FEE_BPS: u32 = 30;
/// Seidar's DCA fee in these tests (0.2%, as on Seidar's deploys).
pub const DCA_FEE_BPS: u32 = 20;
use soroban_ledger_snapshot::LedgerSnapshot;
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    map, testutils::{Address as _, Ledger as _}, token, vec,
    xdr::{
        Hash as XdrHash, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, LedgerEntry,
        LedgerKey, Limits, ReadXdr, ScVal, SorobanAddressCredentials, SorobanAuthorizationEntry,
        SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials, VecM, WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, Map, String, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, ContextRuleType, Signer, SmartAccountClient};

// ---------- keeper stand-in (delegated signer) ----------

#[contract]
pub struct Keeper;

#[contractimpl]
impl CustomAccountInterface for Keeper {
    type Error = soroban_sdk::Error;
    type Signature = Val;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: Val, _c: Vec<Context>) -> Result<(), Self::Error> {
        Ok(())
    }
}

// ---------- fixture ----------

/// A live aggregator route captured by the snapshot.
pub struct FixtureRoute {
    pub name: std::string::String,
    pub token_in: Address,
    pub token_out: Address,
    /// "protocol:pool>protocol:pool" per split leg.
    pub hops: std::vec::Vec<std::string::String>,
    pub routes: Vec<Route>,
}

pub struct Fork {
    pub e: Env,
    pub pool: Address,
    pub router: Address,
    pub aggregator: Address,
    pub xlm: Address,
    pub usdc: Address,
    pub whale: Address,
    pub routes: std::vec::Vec<FixtureRoute>,
    /// Aqua LP automations: AQUA, the XLM/USDC Aqua pool, Reflector's
    /// Stellar oracle (base USDC) and a live LP holder.
    pub aqua: Address,
    pub aqua_pool: Address,
    pub oracle: Address,
    pub lp_holder: Address,
}

pub fn load_fork() -> Fork {
    let raw = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../fork/fixtures/mainnet.json"))
        .expect("run services/api/scripts/fork-snapshot.ts first");
    let j: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let b64 = base64::engine::general_purpose::STANDARD;
    let mut entries = std::vec::Vec::new();
    for x in j["entries"].as_array().unwrap() {
        let key = LedgerKey::from_xdr(b64.decode(x["key"].as_str().unwrap()).unwrap(), Limits::none()).unwrap();
        let entry =
            LedgerEntry::from_xdr(b64.decode(x["entry"].as_str().unwrap()).unwrap(), Limits::none()).unwrap();
        // Keep everything alive for the test's duration.
        let live = x["liveUntil"].as_u64().map(|v| (v as u32).max(u32::MAX / 2));
        entries.push((std::boxed::Box::new(key), (std::boxed::Box::new(entry), live)));
    }
    let l = &j["ledger"];
    let mut network_id = [0u8; 32];
    let nid = l["networkId"].as_str().unwrap();
    for i in 0..32 {
        network_id[i] = u8::from_str_radix(&nid[i * 2..i * 2 + 2], 16).unwrap();
    }
    let snapshot = LedgerSnapshot {
        // Mainnet runs protocol 29; the soroban-sdk 28 host caps at 28 (OZ
        // main is on 28). Contract semantics under test are unchanged.
        protocol_version: (l["protocolVersion"].as_u64().unwrap() as u32).min(28),
        sequence_number: l["sequence"].as_u64().unwrap() as u32,
        timestamp: l["timestamp"].as_u64().unwrap(),
        network_id,
        base_reserve: 5_000_000,
        min_persistent_entry_ttl: 2_073_600,
        min_temp_entry_ttl: 17_280,
        max_entry_ttl: 3_110_400,
        ledger_entries: entries,
    };
    let e = Env::from_ledger_snapshot(snapshot);
    let a = |k: &str| Address::from_str(&e, j[k].as_str().unwrap());
    let mut routes = std::vec::Vec::new();
    for r in j["routes"].as_array().expect("fixture has no aggregator routes; re-run fork-snapshot.ts") {
        let sc = ScVal::from_xdr(b64.decode(r["xdr"].as_str().unwrap()).unwrap(), Limits::none()).unwrap();
        let v = Val::try_from_val(&e, &sc).unwrap();
        routes.push(FixtureRoute {
            name: r["name"].as_str().unwrap().into(),
            token_in: Address::from_str(&e, r["tokenIn"].as_str().unwrap()),
            token_out: Address::from_str(&e, r["tokenOut"].as_str().unwrap()),
            hops: r["hops"].as_array().unwrap().iter().map(|h| h.as_str().unwrap().into()).collect(),
            routes: Vec::<Route>::try_from_val(&e, &v).unwrap(),
        });
    }
    Fork {
        pool: a("pool"),
        router: a("router"),
        aggregator: a("aggregator"),
        xlm: a("xlm"),
        usdc: a("usdc"),
        whale: a("whale"),
        aqua: a("aqua"),
        aqua_pool: a("aquaPool"),
        oracle: a("oracle"),
        lp_holder: a("lpHolder"),
        routes,
        e,
    }
}

// ---------- aggregator routes ----------

/// Which live route shape a test swaps along.
#[derive(Clone, Copy, Debug)]
pub enum Via {
    /// One Soroswap pair.
    SoroswapPair,
    /// Soroswap, split across two paths.
    SoroswapSplit,
    /// One Aqua pool.
    Aqua,
    /// Half Soroswap pair, half Aqua (both live legs in one route).
    Mixed,
}

/// The aggregator's protocol fee (config.protocol_bps = 10 on mainnet) is
/// taken from the input before routing: legs carry amount - fee.
pub const AGG_FEE_BPS: i128 = 10;

fn legs<'a>(f: &'a Fork, from: &Address, to: &Address, pick: impl Fn(&FixtureRoute) -> bool) -> &'a FixtureRoute {
    f.routes
        .iter()
        .find(|r| &r.token_in == from && &r.token_out == to && pick(r))
        .expect("no such route in the fixture")
}

/// Split `amount` over `shares` proportionally (the last leg takes the rest).
fn scale(e: &Env, legs: std::vec::Vec<(i128, Vec<seidar_automation_iface::Hop>)>, amount: i128) -> Vec<Route> {
    let net = amount - amount * AGG_FEE_BPS / 10_000;
    let total: i128 = legs.iter().map(|l| l.0).sum();
    let mut out = Vec::new(e);
    let mut left = net;
    for (i, (share, hops)) in legs.iter().enumerate() {
        let amt = if i + 1 == legs.len() { left } else { net * share / total };
        left -= amt;
        out.push_back(Route { amount_in: amt, hops: hops.clone() });
    }
    out
}

/// A live route of shape `via` from `from` to `to`, sized for `amount`.
pub fn route(f: &Fork, via: Via, from: &Address, to: &Address, amount: i128) -> Vec<Route> {
    let e = &f.e;
    let soro_pair = |r: &FixtureRoute| r.hops.len() == 1 && r.hops[0].starts_with("soroswap:") && !r.hops[0].contains('>');
    let aqua = |r: &FixtureRoute| r.hops.iter().all(|h| h.starts_with("aqua:"));
    let take = |r: &FixtureRoute| r.routes.iter().map(|x| (x.amount_in, x.hops)).collect::<std::vec::Vec<_>>();
    let l = match via {
        Via::SoroswapPair => take(legs(f, from, to, soro_pair)),
        Via::SoroswapSplit => take(legs(f, from, to, |r| r.hops.len() > 1 && r.hops.iter().all(|h| h.starts_with("soroswap:")))),
        Via::Aqua => take(legs(f, from, to, aqua)),
        Via::Mixed => {
            let mut a = take(legs(f, from, to, soro_pair));
            let b = take(legs(f, from, to, aqua));
            a[0].0 = 1;
            a.push((1, b[0].1.clone()));
            a
        }
    };
    scale(e, l, amount)
}

// ---------- auth entry helpers (mirror OZ auth_entries.rs) ----------

// Fresh nonces per keeper call (a reused nonce would fail for the wrong reason).
static NONCE: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(7);
fn next_nonce() -> i64 {
    NONCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

pub fn sv<T: IntoVal<Env, Val>>(e: &Env, v: T) -> ScVal {
    ScVal::try_from_val(e, &v.into_val(e)).unwrap()
}

pub fn invocation(
    contract: &Address,
    name: &str,
    args: std::vec::Vec<ScVal>,
    subs: std::vec::Vec<SorobanAuthorizedInvocation>,
) -> SorobanAuthorizedInvocation {
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: contract.into(),
            function_name: name.try_into().unwrap(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: subs.try_into().unwrap_or(VecM::default()),
    }
}

fn payload_hash(e: &Env, nonce: i64, exp: u32, inv: &SorobanAuthorizedInvocation) -> BytesN<32> {
    let pre = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
        network_id: XdrHash(e.ledger().get().network_id),
        nonce,
        signature_expiration_ledger: exp,
        invocation: inv.clone(),
    });
    e.crypto().sha256(&Bytes::from_slice(e, &pre.to_xdr(Limits::none()).unwrap())).to_bytes()
}

fn entry(address: &Address, nonce: i64, exp: u32, signature: ScVal, root: SorobanAuthorizedInvocation) -> SorobanAuthorizationEntry {
    SorobanAuthorizationEntry {
        credentials: SorobanCredentials::Address(SorobanAddressCredentials {
            address: address.into(),
            nonce,
            signature_expiration_ledger: exp,
            signature,
        }),
        root_invocation: root,
    }
}

/// Account entry signed by the keeper (delegated) + the keeper's nested entry.
pub fn keeper_auths(
    e: &Env,
    account: &Address,
    keeper: &Address,
    rule_ids: Vec<u32>,
    root: SorobanAuthorizedInvocation,
) -> [SorobanAuthorizationEntry; 2] {
    let exp = e.ledger().sequence() + 100;
    let (account_nonce, delegate_nonce) = (next_nonce(), next_nonce());
    let signer = Signer::Delegated(keeper.clone());
    let preimage = AuthDigestPreimage {
        account: account.clone(),
        signature_payload: payload_hash(e, account_nonce, exp, &root),
        context_rule_ids: rule_ids.clone(),
    };
    let payload = AuthPayload { signers: map![e, (signer, Bytes::new(e))], context_rule_ids: rule_ids };
    [
        entry(account, account_nonce, exp, sv(e, payload), root),
        entry(keeper, delegate_nonce, exp, ScVal::Void, invocation(account, "__check_auth", std::vec![sv(e, preimage)], std::vec![])),
    ]
}

// ---------- scenario ----------

pub struct Setup {
    pub f: Fork,
    pub guard: Address,
    /// The strategy's own flash receiver (deployed by its constructor).
    pub receiver: Address,
    pub account: Address,
    pub owner: Address,
    pub keeper: Address,
    pub strategy: Address,
    /// Seidar router = fee vault (the strategy's fee_to).
    pub vault: Address,
    pub admin: Address,
    pub hf: i128,
}

pub struct Deployed {
    pub account: Address,
    pub owner: Address,
    pub keeper: Address,
    pub guard: Address,
    pub strategy: Address,
    pub receiver: Address,
    pub vault: Address,
    pub admin: Address,
}

/// A set of Seidar automation WASMs to deploy (the release build, or a
/// saved earlier build for the baseline replays in baseline.rs).
pub struct Wasms {
    pub account: &'static [u8],
    pub guard: &'static [u8],
    pub strategy: &'static [u8],
    pub receiver: &'static [u8],
    pub router: &'static [u8],
}

pub const RELEASE: Wasms =
    Wasms { account: ACCOUNT_WASM, guard: GUARD_WASM, strategy: STRATEGY_WASM, receiver: RECEIVER_WASM, router: ROUTER_WASM };

/// The Seidar contracts as on chain: router (fee vault), guard, strategy
/// (deploys its receiver), and one smart account owned by a fresh wallet.
pub fn deploy(f: &Fork) -> Deployed {
    deploy_with(f, &RELEASE)
}

pub fn deploy_with(f: &Fork, w: &Wasms) -> Deployed {
    let e = &f.e;
    let owner = Address::generate(e);
    let account = e.register(w.account, (owner.clone(),));
    let keeper = e.register(Keeper, ());
    let guard = e.register(w.guard, ());
    let admin = Address::generate(e);
    let vault = e.register(w.router, (admin.clone(), f.aggregator.clone()));
    let receiver_hash = e.deployer().upload_contract_wasm(w.receiver);
    let strategy = e.register(w.strategy, (admin.clone(), guard.clone(), vault.clone(), AUTOMATION_FEE_BPS, DCA_FEE_BPS, receiver_hash));
    let receiver = SeidarStrategyClient::new(e, &strategy).config().receiver;
    Deployed { account, owner, keeper, guard, strategy, receiver, vault, admin }
}

/// A fresh Seidar account with `coll` XLM collateral and USDC debt at
/// health ~`target_hf` (0 = no debt) in the real Blend pool.
pub fn setup_position(coll: i128, target_hf: i128) -> Setup {
    setup_position_with(coll, target_hf, &RELEASE)
}

pub fn setup_position_with(coll: i128, target_hf: i128, w: &Wasms) -> Setup {
    let f = load_fork();
    let e = &f.e;
    // Setup is many transactions on-chain; only keeper calls are metered.
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths();
    let Deployed { account, owner, keeper, guard, strategy, receiver, vault, admin } = deploy_with(&f, w);

    token::Client::new(e, &f.xlm).transfer(&f.whale, &account, &coll);
    let pool = BlendPoolClient::new(e, &f.pool);
    let mut hf = i128::MAX;
    if target_hf > 0 {
        pool.submit(&account, &account, &account, &vec![e,
            Request { request_type: REQ_SUPPLY_COLLATERAL, address: f.xlm.clone(), amount: coll },
            Request { request_type: REQ_BORROW, address: f.usdc.clone(), amount: 100_0000000 },
        ]);
        let hf100 = health_factor(e, &f.pool, &account, 3_600).unwrap();
        // Debt scales HF inversely: borrow up to the target.
        let total = 100_0000000i128 * hf100 / target_hf;
        pool.submit(&account, &account, &account, &vec![e,
            Request { request_type: REQ_BORROW, address: f.usdc.clone(), amount: total - 100_0000000 },
        ]);
        hf = health_factor(e, &f.pool, &account, 3_600).unwrap();
    } else {
        pool.submit(&account, &account, &account, &vec![e,
            Request { request_type: REQ_SUPPLY_COLLATERAL, address: f.xlm.clone(), amount: coll },
        ]);
    }
    Setup { f, guard, receiver, account, owner, keeper, strategy, vault, admin, hf }
}

/// A fresh Seidar account (no Blend position) with the Seidar contracts.
pub fn setup_bare() -> Setup {
    let f = load_fork();
    let e = &f.e;
    e.cost_estimate().budget().reset_unlimited();
    e.mock_all_auths();
    let Deployed { account, owner, keeper, guard, strategy, receiver, vault, admin } = deploy(&f);
    Setup { f, guard, receiver, account, owner, keeper, strategy, vault, admin, hf: i128::MAX }
}

pub fn params(s: &Setup, action: Action, trigger: Trigger) -> GuardParams {
    GuardParams {
        action,
        pool: s.f.pool.clone(),
        strategy: s.strategy.clone(),
        router: s.f.aggregator.clone(),
        asset: s.f.usdc.clone(),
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

/// Owner installs a keeper rule on CallContract(`target`) with `p`.
pub fn install(s: &Setup, target: &Address, name: &str, p: GuardParams) -> u32 {
    let e = &s.f.e;
    e.mock_all_auths();
    let sa = SmartAccountClient::new(e, &s.account);
    let mut policies: Map<Address, Val> = Map::new(e);
    policies.set(s.guard.clone(), p.into_val(e));
    let signers = vec![e, Signer::Delegated(s.keeper.clone())];
    sa.add_context_rule(&ContextRuleType::CallContract(target.clone()), &String::from_str(e, name), &None, &signers, &policies)
        .id
}

/// Approve rule for `token` (the allowance Blend pulls a repay/supply with).
pub fn install_approve(s: &Setup, token: &Address) -> u32 {
    let p = params(s, Action::Approve, Trigger::Always);
    install(s, token, "keeper-approve", p)
}

/// Current oracle price of `base` in `quote`, 7 decimals (as the guard sees it).
pub fn oracle_cross(s: &Setup, base: &Address, quote: &Address) -> i128 {
    let e = &s.f.e;
    let oracle = BlendPoolClient::new(e, &s.f.pool).get_config().oracle;
    price(e, &oracle, base, 3_600).unwrap() * 10_000_000 / price(e, &oracle, quote, 3_600).unwrap()
}

pub fn price_cond(base: &Address, quote: &Address, price: i128) -> PriceCond {
    PriceCond { base: base.clone(), quote: quote.clone(), price }
}

pub fn quote_out(s: &Setup, amount: i128, path: &Vec<Address>) -> i128 {
    let e = &s.f.e;
    let amounts: Vec<i128> =
        e.invoke_contract(&s.f.router, &Symbol::new(e, "router_get_amounts_out"), vec![e, amount.into_val(e), path.into_val(e)]);
    amounts.last().unwrap()
}

pub fn quote_in(s: &Setup, amount_out: i128, path: &Vec<Address>) -> i128 {
    let e = &s.f.e;
    let amounts: Vec<i128> =
        e.invoke_contract(&s.f.router, &Symbol::new(e, "router_get_amounts_in"), vec![e, amount_out.into_val(e), path.into_val(e)]);
    amounts.first().unwrap()
}

/// Underlying collateral / debt of `asset` for the account.
pub fn collateral_of(s: &Setup, asset: &Address) -> i128 {
    let pool = BlendPoolClient::new(&s.f.e, &s.f.pool);
    let r = pool.get_reserve(asset);
    let b = pool.get_positions(&s.account).collateral.get(r.config.index).unwrap_or(0);
    b * r.data.b_rate / 1_000_000_000_000
}

pub fn debt_of(s: &Setup, asset: &Address) -> i128 {
    let pool = BlendPoolClient::new(&s.f.e, &s.f.pool);
    let r = pool.get_reserve(asset);
    let d = pool.get_positions(&s.account).liabilities.get(r.config.index).unwrap_or(0);
    (d * r.data.d_rate + 1_000_000_000_000 - 1) / 1_000_000_000_000
}

/// Keeper auth for one flash action: pool.flash_loan + the receiver's
/// approve of `approve_asset`, on rules [pool_rule, token_rule].
pub fn flash_auths(
    s: &Setup,
    flash: seidar_automation_iface::FlashLoan,
    requests: Vec<Request>,
    approve_asset: &Address,
    approve_amount: i128,
    rules: (u32, u32),
) -> [SorobanAuthorizationEntry; 2] {
    let e = &s.f.e;
    let approve = invocation(
        approve_asset,
        "approve",
        std::vec![sv(e, s.account.clone()), sv(e, s.f.pool.clone()), sv(e, approve_amount), sv(e, e.ledger().sequence() + 12)],
        std::vec![],
    );
    let root = invocation(
        &s.f.pool,
        "flash_loan",
        std::vec![sv(e, s.account.clone()), sv(e, flash), sv(e, requests)],
        std::vec![approve],
    );
    keeper_auths(e, &s.account, &s.keeper, vec![e, rules.0, rules.1], root)
}

/// Meter a keeper call against the real network limits (100M CPU, 40MB).
pub fn metered<T>(s: &Setup, label: &str, f: impl FnOnce() -> T) -> T {
    let e = &s.f.e;
    // Budget is per transaction on-chain; setup steps must not count. The
    // SDK's post-call auth observation uses a shadow budget that accumulates
    // across the test Env, so meter unlimited and assert the limits here.
    e.cost_estimate().budget().reset_unlimited();
    let out = f();
    let cpu = e.cost_estimate().budget().cpu_instruction_cost();
    let mem = e.cost_estimate().budget().memory_bytes_cost();
    std::println!("{label} cost: cpu {cpu} mem {mem}");
    assert!(cpu < 100_000_000 && mem < 40 * 1024 * 1024, "{label} over network limits");
    out
}

/// The strategy's flash-cancel margin for `asset` (mirrors flash_dust).
pub fn dust(s: &Setup, asset: &Address) -> i128 {
    seidar_automation_iface::flash_dust(&s.f.e, &s.f.pool, asset)
}
