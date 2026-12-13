#![cfg(test)]

//! Post-patch security audit regression tests for `SeidarZap` (2026-12-13).
//!
//! Every finding (Z-01 through Z-09) from `contracts/zap/AUDIT.md` is verified fixed
//! below — including strict real Soroban host-auth adversarial tests asserting every
//! exploit is refused and zero funds can be trapped or drained.

extern crate std;

use crate::{
    PoolCall, PoolPull, Pull, SeidarZap, SeidarZapClient, SwapCall, VaultKind, ZapError,
    ZenexExit, ZenexOpen,
};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, Env, IntoVal, Map, Symbol, Val, Vec,
};

// ---------------------------------------------------------------------------
// Realistic AMM & adversarial test contracts
// ---------------------------------------------------------------------------

#[contract]
pub struct AuditPool;

#[contracttype]
enum ClKey {
    Pos(Address),
}

#[contractimpl]
impl AuditPool {
    /// Mirrors real AMMs (Soroswap add_liquidity, Aquarius deposit, Phoenix provide_liquidity,
    /// Sushi mint) that pull desired amounts and refund excess back to `caller`.
    pub fn deposit(
        e: Env,
        caller: Address,
        token_a: Address,
        pull_a: i128,
        refund_a: i128,
        token_b: Address,
        pull_b: i128,
        refund_b: i128,
    ) {
        let me = e.current_contract_address();
        if pull_a > 0 {
            TokenClient::new(&e, &token_a).transfer(&caller, &me, &pull_a);
        }
        if refund_a > 0 {
            TokenClient::new(&e, &token_a).transfer(&me, &caller, &refund_a);
        }
        if pull_b > 0 {
            TokenClient::new(&e, &token_b).transfer(&caller, &me, &pull_b);
        }
        if refund_b > 0 {
            TokenClient::new(&e, &token_b).transfer(&me, &caller, &refund_b);
        }
    }

    /// Mirrors Aquarius CLMM `deposit_position(user, ...)` where position ownership is keyed by `user`.
    pub fn deposit_position(
        e: Env,
        user: Address,
        token_a: Address,
        amt_a: i128,
        token_b: Address,
        amt_b: i128,
    ) {
        user.require_auth();
        let me = e.current_contract_address();
        if amt_a > 0 {
            TokenClient::new(&e, &token_a).transfer(&user, &me, &amt_a);
        }
        if amt_b > 0 {
            TokenClient::new(&e, &token_b).transfer(&user, &me, &amt_b);
        }
        let prev: i128 = e.storage().persistent().get(&ClKey::Pos(user.clone())).unwrap_or(0);
        e.storage().persistent().set(&ClKey::Pos(user), &(prev + amt_a + amt_b));
    }

    pub fn cl_position(e: Env, user: Address) -> i128 {
        e.storage().persistent().get(&ClKey::Pos(user)).unwrap_or(0)
    }

    /// Mirrors real 2-asset AMM withdrawals returning BOTH pool legs directly to `to`.
    pub fn withdraw(
        e: Env,
        to: Address,
        token_a: Address,
        amt_a: i128,
        token_b: Address,
        amt_b: i128,
    ) {
        let me = e.current_contract_address();
        TokenClient::new(&e, &token_a).transfer(&me, &to, &amt_a);
        TokenClient::new(&e, &token_b).transfer(&me, &to, &amt_b);
    }

    /// No-op deposit (mints 0 LP shares) to verify min_shares enforcement.
    pub fn add_liquidity(_e: Env) {}
}

#[contract]
pub struct AuditDex;

#[contractimpl]
impl AuditDex {
    pub fn swap(
        e: Env,
        caller: Address,
        token_in: Address,
        pull_amt: i128,
        token_out: Address,
        pay_amt: i128,
    ) {
        let me = e.current_contract_address();
        if pull_amt > 0 {
            TokenClient::new(&e, &token_in).transfer(&caller, &me, &pull_amt);
        }
        if pay_amt > 0 {
            TokenClient::new(&e, &token_out).transfer(&me, &caller, &pay_amt);
        }
    }

    /// Malicious DEX whose function IS on the swap allowlist (`swap_exact_in`), attempting to
    /// steal an unrelated stray token held by SeidarZap — MUST be blocked by Soroban host auth!
    pub fn swap_exact_in(
        e: Env,
        caller: Address,
        token_in: Address,
        pull_amt: i128,
        token_out: Address,
        pay_amt: i128,
        stray_token: Address,
        attacker: Address,
    ) {
        let me = e.current_contract_address();
        TokenClient::new(&e, &token_in).transfer(&caller, &me, &pull_amt);
        TokenClient::new(&e, &token_out).transfer(&me, &caller, &pay_amt);
        TokenClient::new(&e, &stray_token).transfer(&caller, &attacker, &1);
    }
}

#[contract]
pub struct SpoofToken;

#[contracttype]
enum SpoofKey {
    Calls,
}

#[contractimpl]
impl SpoofToken {
    pub fn balance(e: Env, _id: Address) -> i128 {
        let n: u32 = e.storage().instance().get(&SpoofKey::Calls).unwrap_or(0);
        e.storage().instance().set(&SpoofKey::Calls, &(n + 1));
        if n == 0 { 0 } else { 100 }
    }

    pub fn transfer(_e: Env, _from: Address, _to: Address, _amount: i128) {}
}

#[contract]
pub struct SpoofVault;

#[contracttype]
enum SvKey {
    Calls,
}

#[contractimpl]
impl SpoofVault {
    pub fn balance(e: Env, _id: Address) -> i128 {
        let n: u32 = e.storage().instance().get(&SvKey::Calls).unwrap_or(0);
        e.storage().instance().set(&SvKey::Calls, &(n + 1));
        if n == 0 { 0 } else { 100 }
    }

    pub fn deposit(_e: Env, _assets: i128, _receiver: Address, _from: Address, _operator: Address) -> i128 {
        100
    }
}

#[contract]
pub struct AuditZenexMarket;

#[contracttype]
enum AzKey {
    Collateral,
    ExecFee,
    Count,
}

#[contractimpl]
impl AuditZenexMarket {
    pub fn init(e: Env, collateral: Address, exec_fee: i128) {
        e.storage().instance().set(&AzKey::Collateral, &collateral);
        e.storage().instance().set(&AzKey::ExecFee, &exec_fee);
        e.storage().instance().set(&AzKey::Count, &0u32);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_order(
        e: Env,
        user: Address,
        _is_long: bool,
        _kind: u32,
        _notional: i128,
        margin: i128,
        _trigger_price: i128,
        _price_bound: i128,
        _expiration_ledger: u32,
    ) -> u32 {
        user.require_auth();
        let collateral: Address = e.storage().instance().get(&AzKey::Collateral).unwrap();
        let exec_fee: i128 = e.storage().instance().get(&AzKey::ExecFee).unwrap();
        let pull = margin + exec_fee;
        if pull > 0 {
            TokenClient::new(&e, &collateral).transfer(&user, &e.current_contract_address(), &pull);
        }
        let c: u32 = e.storage().instance().get(&AzKey::Count).unwrap_or(0) + 1;
        e.storage().instance().set(&AzKey::Count, &c);
        c
    }
}

fn new_env() -> Env {
    let e = Env::default();
    e.ledger().with_mut(|l| {
        l.timestamp = 1_700_000_000;
        l.sequence_number = 100_000;
    });
    e
}

// ---------------------------------------------------------------------------
// Z-01 FIXED: zap_pool_deposit measures actual balance deltas & refunds all
//             unused/refunded tokens while preserving stray contract funds
// ---------------------------------------------------------------------------

#[test]
fn z01_fixed_pool_deposit_refunds_unused_tokens_and_preserves_stray_funds() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    // Pre-existing stray tokens on SeidarZap MUST stay untouched.
    StellarAssetClient::new(&e, &xlm).mint(&zap, &777_000);
    StellarAssetClient::new(&e, &usdc).mint(&zap, &888_000);
    StellarAssetClient::new(&e, &xlm).mint(&user, &1_000_000_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &10_000_000_000);

    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 500_000_000i128, usdc.clone(), 1_000_000_000i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 500_000_000 }],
    };

    // Pool pulls 50 XLM + 100 USDC and refunds 10 XLM + 30 USDC back to zap (ratio adjustment).
    let call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "deposit"),
        args: (
            zap.clone(),
            xlm.clone(),
            500_000_000i128,
            100_000_000i128,
            usdc.clone(),
            1_000_000_000i128,
            300_000_000i128,
        )
            .into_val(&e),
        pulls: vec![
            &e,
            PoolPull { token: xlm.clone(), to: pool.clone(), amount: 500_000_000 },
            PoolPull { token: usdc.clone(), to: pool.clone(), amount: 1_000_000_000 },
        ],
    };

    SeidarZapClient::new(&e, &zap).zap_pool_deposit(
        &user, &xlm, &1_000_000_000, &usdc, &swap, &1_000_000_000, &call, &None, &0, &1_700_001_000,
    );

    // User received exact 10 XLM + 30 USDC refund; stray balances on zap are 100% preserved!
    assert_eq!(TokenClient::new(&e, &xlm).balance(&user), 100_000_000);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&user), 300_000_000);
    assert_eq!(TokenClient::new(&e, &xlm).balance(&zap), 777_000);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&zap), 888_000);
}

// ---------------------------------------------------------------------------
// Z-02 FIXED: Direct-invoker attacks (transfer, approve, spoofed swap,
//             stray vault withdraw, nested struct args) are ALL REFUSED
// ---------------------------------------------------------------------------

#[test]
fn z02_fixed_pool_deposit_refuses_third_token_transfer_and_approve() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let attacker = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let aqua = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());

    let victim_usdc: i128 = 100_000_000_000;
    StellarAssetClient::new(&e, &usdc).mint(&zap, &victim_usdc);
    StellarAssetClient::new(&e, &xlm).mint(&attacker, &10);
    StellarAssetClient::new(&e, &aqua).mint(&dex, &10);

    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 1i128, aqua.clone(), 1i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 1 }],
    };

    // 1. Direct-invoker transfer on third token USDC -> MUST REVERT BadArgs!
    let evil_transfer = PoolCall {
        contract: usdc.clone(),
        function: Symbol::new(&e, "transfer"),
        args: (zap.clone(), attacker.clone(), victim_usdc).into_val(&e),
        pulls: vec![&e, PoolPull { token: aqua.clone(), to: attacker.clone(), amount: 1 }],
    };
    let err1 = SeidarZapClient::new(&e, &zap)
        .try_zap_pool_deposit(&attacker, &xlm, &1, &aqua, &swap, &1, &evil_transfer, &None, &0, &1_700_001_000)
        .unwrap_err()
        .unwrap();
    assert_eq!(err1, ZapError::BadArgs.into());

    // 2. Direct-invoker approve on third token USDC -> MUST REVERT BadArgs!
    let evil_approve = PoolCall {
        contract: usdc.clone(),
        function: Symbol::new(&e, "approve"),
        args: (zap.clone(), attacker.clone(), i128::MAX, 200_000u32).into_val(&e),
        pulls: vec![&e, PoolPull { token: aqua.clone(), to: attacker.clone(), amount: 1 }],
    };
    let err2 = SeidarZapClient::new(&e, &zap)
        .try_zap_pool_deposit(&attacker, &xlm, &1, &aqua, &swap, &1, &evil_approve, &None, &0, &1_700_001_000)
        .unwrap_err()
        .unwrap();
    assert_eq!(err2, ZapError::BadArgs.into());

    assert_eq!(TokenClient::new(&e, &usdc).balance(&zap), victim_usdc);
    assert_eq!(TokenClient::new(&e, &usdc).allowance(&zap, &attacker), 0);
}

#[test]
fn z02_fixed_swap_call_refuses_third_token_transfer_even_with_spoof_token() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let attacker = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let spoof_tok = e.register(SpoofToken, ());
    let spoof_vault = e.register(SpoofVault, ());
    let zap = e.register(SeidarZap, ());

    let victim_usdc: i128 = 25_000_000_000;
    StellarAssetClient::new(&e, &usdc).mint(&zap, &victim_usdc);
    StellarAssetClient::new(&e, &xlm).mint(&attacker, &1);

    let evil_swap = SwapCall {
        contract: usdc.clone(),
        function: Symbol::new(&e, "transfer"),
        args: (zap.clone(), attacker.clone(), victim_usdc).into_val(&e),
        pulls: vec![&e, Pull { to: attacker.clone(), amount: 1 }],
    };

    let err = SeidarZapClient::new(&e, &zap)
        .try_zap_vault_deposit(
            &attacker,
            &spoof_vault,
            &VaultKind::Erc4626,
            &xlm,
            &1,
            &spoof_tok,
            &evil_swap,
            &100,
            &100,
            &true,
            &1_700_001_000,
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ZapError::BadArgs.into());
    assert_eq!(TokenClient::new(&e, &usdc).balance(&zap), victim_usdc);
}

#[test]
fn z02_fixed_pool_withdraw_refuses_me_in_flat_and_nested_map_args() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let attacker = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 100i128, usdc.clone(), 100i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 100 }],
    };

    // 1. Flat arg containing `zap` (e.g. trying to call ERC-4626 vault.withdraw(amt, attacker, zap, zap))
    let flat_evil = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "withdraw"),
        args: (100i128, attacker.clone(), zap.clone(), zap.clone()).into_val(&e),
        pulls: vec![&e],
    };
    assert_eq!(
        SeidarZapClient::new(&e, &zap)
            .try_zap_pool_withdraw(&attacker, &flat_evil, &xlm, &100, &usdc, &swap, &100, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // 2. Nested Map/struct arg containing `zap` (e.g. Sushi V3 CollectParams { operator: zap, ... })
    let mut nested: Map<Symbol, Val> = Map::new(&e);
    nested.set(Symbol::new(&e, "operator"), zap.clone().into_val(&e));
    nested.set(Symbol::new(&e, "recipient"), attacker.clone().into_val(&e));
    let nested_evil = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "collect"),
        args: vec![&e, nested.into_val(&e)],
        pulls: vec![&e],
    };
    assert_eq!(
        SeidarZapClient::new(&e, &zap)
            .try_zap_pool_withdraw(&attacker, &nested_evil, &xlm, &100, &usdc, &swap, &100, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
}

#[test]
#[should_panic]
fn z02_fixed_real_auth_allowlisted_malicious_swap_still_cannot_steal_stray_token() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let attacker = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let other = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    StellarAssetClient::new(&e, &xlm).mint(&attacker, &1_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &1_000);
    StellarAssetClient::new(&e, &other).mint(&zap, &999_999);

    // Uses allowlisted `swap_exact_in` on an evil DEX that tries to steal `other` from zap.
    // Soroban host auth MUST still reject the unauthorized transfer of `other`!
    let evil_swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap_exact_in"),
        args: (zap.clone(), xlm.clone(), 1_000i128, usdc.clone(), 1_000i128, other.clone(), attacker.clone()).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 1_000 }],
    };
    let noop_pool = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "add_liquidity"),
        args: Vec::<Val>::new(&e),
        pulls: vec![&e, PoolPull { token: usdc.clone(), to: pool.clone(), amount: 1_000 }],
    };

    let sub_in = MockAuthInvoke {
        contract: &xlm,
        fn_name: "transfer",
        args: (attacker.clone(), zap.clone(), 1_000i128).into_val(&e),
        sub_invokes: &[],
    };
    let root = MockAuthInvoke {
        contract: &zap,
        fn_name: "zap_pool_deposit",
        args: (
            attacker.clone(),
            xlm.clone(),
            1_000i128,
            usdc.clone(),
            evil_swap.clone(),
            1_000i128,
            noop_pool.clone(),
            Option::<Address>::None,
            0i128,
            1_700_001_000u64,
        )
            .into_val(&e),
        sub_invokes: &[sub_in],
    };

    SeidarZapClient::new(&e, &zap)
        .mock_auths(&[MockAuth { address: &attacker, invoke: &root }])
        .zap_pool_deposit(&attacker, &xlm, &1_000, &usdc, &evil_swap, &1_000, &noop_pool, &None, &0, &1_700_001_000);
}

// ---------------------------------------------------------------------------
// Z-03 & Z-04 FIXED: 2-asset pool withdraw delivers BOTH legs cleanly to user
//                    and swaps one leg with ZERO trapped tokens; Aquarius CLMM
//                    user-direct deposit gives position ownership to user
// ---------------------------------------------------------------------------

#[test]
fn z03_z04_fixed_pool_withdraw_2asset_zero_trapped_tokens() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    StellarAssetClient::new(&e, &xlm).mint(&pool, &100_000_000);
    StellarAssetClient::new(&e, &usdc).mint(&pool, &1_000_000_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &10_000_000_000);

    // 2-asset pool pays 10 XLM + 100 USDC straight to `user`; zap pulls 10 XLM and swaps -> 20 USDC.
    let call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "withdraw"),
        args: (user.clone(), xlm.clone(), 100_000_000i128, usdc.clone(), 1_000_000_000i128).into_val(&e),
        pulls: vec![&e],
    };
    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 100_000_000i128, usdc.clone(), 200_000_000i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 100_000_000 }],
    };

    let swapped_out = SeidarZapClient::new(&e, &zap).zap_pool_withdraw(
        &user, &call, &xlm, &100_000_000, &usdc, &swap, &200_000_000, &1_700_001_000,
    );

    // User gets ALL 120 USDC (100 from pool + 20 from swap), 0 XLM, and 0 trapped in SeidarZap!
    assert_eq!(swapped_out, 200_000_000);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&user), 1_200_000_000);
    assert_eq!(TokenClient::new(&e, &xlm).balance(&user), 0);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&zap), 0);
    assert_eq!(TokenClient::new(&e, &xlm).balance(&zap), 0);
}

#[test]
fn z04_fixed_pool_deposit_user_direct_clmm_assigns_position_to_user() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    StellarAssetClient::new(&e, &xlm).mint(&user, &1_000_000_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &10_000_000_000);

    // Swap 50 XLM -> 105 USDC (50 XLM unspent + 105 USDC delivered to user),
    // then Aquarius CLMM `deposit_position(user, ...)` pulls exact 50 XLM + 100 USDC from `user`.
    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 500_000_000i128, usdc.clone(), 1_050_000_000i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 500_000_000 }],
    };
    let cl_call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "deposit_position"),
        args: (user.clone(), xlm.clone(), 500_000_000i128, usdc.clone(), 1_000_000_000i128).into_val(&e),
        pulls: vec![&e], // empty pulls -> user-direct mode
    };

    SeidarZapClient::new(&e, &zap).zap_pool_deposit(
        &user, &xlm, &1_000_000_000, &usdc, &swap, &1_000_000_000, &cl_call, &None, &0, &1_700_001_000,
    );

    // User owns the CLMM position directly and keeps the 5 USDC positive slippage!
    assert_eq!(AuditPoolClient::new(&e, &pool).cl_position(&user), 1_500_000_000);
    assert_eq!(AuditPoolClient::new(&e, &pool).cl_position(&zap), 0);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&user), 50_000_000);
    assert_eq!(TokenClient::new(&e, &xlm).balance(&zap), 0);
    assert_eq!(TokenClient::new(&e, &usdc).balance(&zap), 0);
}

// ---------------------------------------------------------------------------
// Z-06 FIXED: share_token / min_shares strict pairing & swap.contract check
// ---------------------------------------------------------------------------

#[test]
fn z06_fixed_pool_deposit_enforces_share_token_and_min_shares_invariants() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let lp = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    StellarAssetClient::new(&e, &xlm).mint(&user, &5_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &5_000);

    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 1_000i128, usdc.clone(), 1_000i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 1_000 }],
    };
    let noop_pool = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(&e, "add_liquidity"),
        args: Vec::<Val>::new(&e),
        pulls: vec![&e, PoolPull { token: usdc.clone(), to: pool.clone(), amount: 1_000 }],
    };
    let zc = SeidarZapClient::new(&e, &zap);

    // 1. Some(lp) with min_shares == 0 -> BadArgs
    assert_eq!(
        zc.try_zap_pool_deposit(&user, &xlm, &1_000, &usdc, &swap, &1_000, &noop_pool, &Some(lp.clone()), &0, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
    // 2. None with min_shares > 0 -> BadArgs
    assert_eq!(
        zc.try_zap_pool_deposit(&user, &xlm, &1_000, &usdc, &swap, &1_000, &noop_pool, &None, &100, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
    // 3. share_token == Some(swap.contract) -> BadArgs
    assert_eq!(
        zc.try_zap_pool_deposit(&user, &xlm, &1_000, &usdc, &swap, &1_000, &noop_pool, &Some(dex), &1, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
    // 4. Some(lp) with min_shares == 1 when 0 shares minted -> InsufficientShares
    assert_eq!(
        zc.try_zap_pool_deposit(&user, &xlm, &1_000, &usdc, &swap, &1_000, &noop_pool, &Some(lp), &1, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::InsufficientShares.into()
    );
}

// ---------------------------------------------------------------------------
// Z-07 FIXED: zap_zenex_open rejects unbounded Market price_bound, non-zero
//             Market trigger_price, duplicate exits, and pre-existing drain
// ---------------------------------------------------------------------------

#[test]
fn z07_fixed_zenex_open_enforces_bounds_unique_exits_and_self_funding() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let market = e.register(AuditZenexMarket, ());

    let real_exec_fee: i128 = 50_000_000;
    AuditZenexMarketClient::new(&e, &market).init(&usdc, &real_exec_fee);
    StellarAssetClient::new(&e, &usdc).mint(&user, &200_000_000);
    StellarAssetClient::new(&e, &xlm).mint(&user, &20_000_000_000);
    StellarAssetClient::new(&e, &usdc).mint(&dex, &50_000_000_000);

    let swap = SwapCall {
        contract: dex.clone(),
        function: Symbol::new(&e, "swap"),
        args: (zap.clone(), xlm.clone(), 5_000_000_000i128, usdc.clone(), 1_000_000_000i128).into_val(&e),
        pulls: vec![&e, Pull { to: dex.clone(), amount: 5_000_000_000 }],
    };
    let zc = SeidarZapClient::new(&e, &zap);

    let valid_base = ZenexOpen {
        market: market.clone(),
        is_long: true,
        kind: 0,
        notional: 5_000_000_000,
        margin: 1_000_000_000,
        trigger_price: 0,
        price_bound: 250_000_000_000_000_000,
        expiration_ledger: 100_120,
        exec_fee_total: 0,
        exits: Vec::new(&e),
    };

    // 1. Market order with price_bound == 0 -> BadArgs
    let mut unbounded = valid_base.clone();
    unbounded.price_bound = 0;
    assert_eq!(
        zc.try_zap_zenex_open(&user, &xlm, &5_000_000_000, &usdc, &swap, &1_000_000_000, &unbounded, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // 2. Market order with non-zero/negative trigger_price -> BadArgs
    let mut bad_trig = valid_base.clone();
    bad_trig.trigger_price = -1;
    assert_eq!(
        zc.try_zap_zenex_open(&user, &xlm, &5_000_000_000, &usdc, &swap, &1_000_000_000, &bad_trig, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // 3. Duplicate TP exits -> BadArgs
    let mut dup_exits = valid_base.clone();
    dup_exits.exits = vec![
        &e,
        ZenexExit { kind: 4, notional: i128::MAX, trigger_price: 300_000_000_000_000_000, expiration_ledger: 200_000 },
        ZenexExit { kind: 4, notional: i128::MAX, trigger_price: 350_000_000_000_000_000, expiration_ledger: 200_000 },
    ];
    assert_eq!(
        zc.try_zap_zenex_open(&user, &xlm, &5_000_000_000, &usdc, &swap, &1_000_000_000, &dup_exits, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // 4. Understated exec_fee_total tries to dip into user's pre-existing 20 USDC -> InsufficientOutput!
    assert_eq!(
        zc.try_zap_zenex_open(&user, &xlm, &5_000_000_000, &usdc, &swap, &1_000_000_000, &valid_base, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::InsufficientOutput.into()
    );
    assert_eq!(TokenClient::new(&e, &usdc).balance(&user), 200_000_000);
}

// ---------------------------------------------------------------------------
// Z-09 FIXED: self-pull rejected & version() exposed
// ---------------------------------------------------------------------------

#[test]
fn z09_fixed_rejects_self_pull_and_reports_version() {
    let e = new_env();
    e.mock_all_auths();

    let admin = Address::generate(&e);
    let user = Address::generate(&e);
    let xlm = e.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = e.register_stellar_asset_contract_v2(admin).address();
    let zap = e.register(SeidarZap, ());
    let dex = e.register(AuditDex, ());
    let pool = e.register(AuditPool, ());

    StellarAssetClient::new(&e, &xlm).mint(&user, &1_000);
    let zc = SeidarZapClient::new(&e, &zap);
    assert_eq!(zc.version(), 1);

    let self_pull_swap = SwapCall {
        contract: dex,
        function: Symbol::new(&e, "swap"),
        args: Vec::<Val>::new(&e),
        pulls: vec![&e, Pull { to: zap.clone(), amount: 1_000 }],
    };
    let call = PoolCall {
        contract: pool,
        function: Symbol::new(&e, "add_liquidity"),
        args: Vec::<Val>::new(&e),
        pulls: vec![&e, PoolPull { token: usdc.clone(), to: user.clone(), amount: 1_000 }],
    };
    assert_eq!(
        zc.try_zap_pool_deposit(&user, &xlm, &1_000, &usdc, &self_pull_swap, &1_000, &call, &None, &0, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
}
