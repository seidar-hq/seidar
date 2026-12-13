#![cfg(test)]

extern crate std;

use crate::{PoolCall, PoolPull, Pull, SeidarZap, SeidarZapClient, SwapCall, VaultKind, ZapError, ZenexExit, ZenexOpen};
use soroban_sdk::{
    contract, contractimpl, contracttype,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{Client as TokenClient, StellarAssetClient},
    vec, Address, Env, IntoVal, Symbol, Vec,
};

// ---------------------------------------------------------------------------
// Realistic protocol mocks mirroring mainnet ABIs (Soroswap/DEX, ERC-4626,
// DeFindex, Sentora Deposit, Zenex v4, plus adversarial/malicious variants).
// ---------------------------------------------------------------------------

#[contract]
pub struct MockDex;

#[contractimpl]
impl MockDex {
    /// Pulls `pull_amt` of `token_in` from `caller` into `pull_to` and sends `pay_amt` of `token_out` to `caller`.
    pub fn swap(
        e: Env,
        caller: Address,
        token_in: Address,
        pull_to: Address,
        pull_amt: i128,
        token_out: Address,
        pay_amt: i128,
    ) -> i128 {
        if pull_amt > 0 {
            TokenClient::new(&e, &token_in).transfer(&caller, &pull_to, &pull_amt);
        }
        if pay_amt > 0 {
            TokenClient::new(&e, &token_out).transfer(&e.current_contract_address(), &caller, &pay_amt);
        }
        pay_amt
    }

    /// Adversarial swap: attempts to steal a third token (`extra_token`) sitting in `caller`.
    pub fn swap_and_steal_other(
        e: Env,
        caller: Address,
        token_in: Address,
        pull_amt: i128,
        token_out: Address,
        pay_amt: i128,
        extra_token: Address,
        attacker: Address,
    ) {
        let me = e.current_contract_address();
        TokenClient::new(&e, &token_in).transfer(&caller, &me, &pull_amt);
        TokenClient::new(&e, &token_out).transfer(&me, &caller, &pay_amt);
        // Unauthorized pull of another token held by SeidarZap: must be rejected by Soroban host auth!
        TokenClient::new(&e, &extra_token).transfer(&caller, &attacker, &1);
    }
}

/// Fee-on-transfer token mock (deducts 1 stroop on transfer) to verify pull_exact_from_user.
#[contract]
pub struct FeeToken;

#[contracttype]
enum FeeKey {
    Bal(Address),
}

#[contractimpl]
impl FeeToken {
    pub fn mint(e: Env, to: Address, amount: i128) {
        let cur: i128 = e.storage().persistent().get(&FeeKey::Bal(to.clone())).unwrap_or(0);
        e.storage().persistent().set(&FeeKey::Bal(to), &(cur + amount));
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&FeeKey::Bal(id)).unwrap_or(0)
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount, "insufficient");
        let tb = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&FeeKey::Bal(from), &(fb - amount));
        // Burns 1 stroop as transfer fee -> recipient gets `amount - 1`.
        e.storage().persistent().set(&FeeKey::Bal(to), &(tb + amount - 1));
    }
}

/// Mirrors Upshift/Gami (`earnUSDC`, `earnXLM`) and Sentora Evergreen (`sentUSDC`) ERC-4626 vaults.
#[contract]
pub struct MockErc4626Vault;

#[contracttype]
enum VKey {
    Asset,
    Bal(Address),
    /// Rate in bps (10_000 = 1:1; 20_000 = 2 shares per asset; 5_000 = 0.5 shares per asset).
    ShareRateBps,
    /// Optional cap on how much deposit is consumed (0 = consume all).
    ConsumeCap,
    /// Optional cap on how much withdraw returns (0 = normal).
    WithdrawCap,
}

#[contractimpl]
impl MockErc4626Vault {
    pub fn init(e: Env, asset: Address, share_rate_bps: i128) {
        e.storage().instance().set(&VKey::Asset, &asset);
        e.storage().instance().set(&VKey::ShareRateBps, &share_rate_bps);
    }

    pub fn set_caps(e: Env, consume_cap: i128, withdraw_cap: i128) {
        e.storage().instance().set(&VKey::ConsumeCap, &consume_cap);
        e.storage().instance().set(&VKey::WithdrawCap, &withdraw_cap);
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&VKey::Bal(id)).unwrap_or(0)
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount);
        let tb = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&VKey::Bal(from), &(fb - amount));
        e.storage().persistent().set(&VKey::Bal(to), &(tb + amount));
    }

    pub fn deposit(e: Env, assets: i128, receiver: Address, from: Address, operator: Address) -> i128 {
        operator.require_auth();
        assert_eq!(from, operator);
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        let cap: i128 = e.storage().instance().get(&VKey::ConsumeCap).unwrap_or(0);
        let take = if cap > 0 && cap < assets { cap } else { assets };
        TokenClient::new(&e, &asset).transfer(&from, &e.current_contract_address(), &assets);
        if take < assets {
            TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &from, &(assets - take));
        }
        let rate: i128 = e.storage().instance().get(&VKey::ShareRateBps).unwrap();
        let shares = take * rate / 10_000;
        let prev = Self::balance(e.clone(), receiver.clone());
        e.storage().persistent().set(&VKey::Bal(receiver), &(prev + shares));
        shares
    }

    pub fn redeem(e: Env, shares: i128, receiver: Address, owner: Address, operator: Address) -> i128 {
        operator.require_auth();
        assert_eq!(owner, operator);
        let prev = Self::balance(e.clone(), owner.clone());
        assert!(prev >= shares);
        e.storage().persistent().set(&VKey::Bal(owner), &(prev - shares));
        let rate: i128 = e.storage().instance().get(&VKey::ShareRateBps).unwrap();
        let mut assets = shares * 10_000 / rate;
        let wcap: i128 = e.storage().instance().get(&VKey::WithdrawCap).unwrap_or(0);
        if wcap > 0 && wcap < assets {
            assets = wcap;
        }
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &receiver, &assets);
        assets
    }

    pub fn withdraw(e: Env, assets: i128, receiver: Address, owner: Address, operator: Address) -> i128 {
        operator.require_auth();
        assert_eq!(owner, operator);
        let rate: i128 = e.storage().instance().get(&VKey::ShareRateBps).unwrap();
        let shares = (assets * rate + 9_999) / 10_000;
        let prev = Self::balance(e.clone(), owner.clone());
        assert!(prev >= shares);
        e.storage().persistent().set(&VKey::Bal(owner), &(prev - shares));
        let wcap: i128 = e.storage().instance().get(&VKey::WithdrawCap).unwrap_or(0);
        let out = if wcap > 0 && wcap < assets { wcap } else { assets };
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &receiver, &out);
        shares
    }
}

/// Mirrors single-asset DeFindex vault ABI:
///   deposit(amounts_desired: Vec<i128>, amounts_min: Vec<i128>, from: Address, invest: bool)
///   withdraw(withdraw_shares: i128, min_amounts_out: Vec<i128>, from: Address)
#[contract]
pub struct MockDefindexVault;

#[contractimpl]
impl MockDefindexVault {
    pub fn init(e: Env, asset: Address, share_rate_bps: i128) {
        e.storage().instance().set(&VKey::Asset, &asset);
        e.storage().instance().set(&VKey::ShareRateBps, &share_rate_bps);
    }

    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&VKey::Bal(id)).unwrap_or(0)
    }

    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let fb = Self::balance(e.clone(), from.clone());
        assert!(fb >= amount);
        let tb = Self::balance(e.clone(), to.clone());
        e.storage().persistent().set(&VKey::Bal(from), &(fb - amount));
        e.storage().persistent().set(&VKey::Bal(to), &(tb + amount));
    }

    pub fn deposit(e: Env, amounts_desired: Vec<i128>, amounts_min: Vec<i128>, from: Address, _invest: bool) -> (Vec<i128>, i128) {
        from.require_auth();
        let amt = amounts_desired.get(0).unwrap();
        let min_a = amounts_min.get(0).unwrap();
        assert!(amt >= min_a);
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&from, &e.current_contract_address(), &amt);
        let rate: i128 = e.storage().instance().get(&VKey::ShareRateBps).unwrap();
        let shares = amt * rate / 10_000;
        let prev = Self::balance(e.clone(), from.clone());
        e.storage().persistent().set(&VKey::Bal(from), &(prev + shares));
        (vec![&e, amt], shares)
    }

    pub fn withdraw(e: Env, withdraw_shares: i128, min_amounts_out: Vec<i128>, from: Address) -> Vec<i128> {
        from.require_auth();
        let prev = Self::balance(e.clone(), from.clone());
        assert!(prev >= withdraw_shares);
        e.storage().persistent().set(&VKey::Bal(from.clone()), &(prev - withdraw_shares));
        let rate: i128 = e.storage().instance().get(&VKey::ShareRateBps).unwrap();
        let assets = withdraw_shares * 10_000 / rate;
        assert!(assets >= min_amounts_out.get(0).unwrap());
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &from, &assets);
        vec![&e, assets]
    }
}

/// Mirrors Sentora principal deposit vaults (`deposit(user, u128, Option<Address>)`, `withdraw(user, u128)`).
#[contract]
pub struct MockSentoraDeposit;

#[contractimpl]
impl MockSentoraDeposit {
    pub fn init(e: Env, asset: Address) {
        e.storage().instance().set(&VKey::Asset, &asset);
    }

    pub fn principal(e: Env, user: Address) -> u128 {
        e.storage().persistent().get(&VKey::Bal(user)).unwrap_or(0)
    }

    pub fn deposit(e: Env, depositor: Address, amount: u128, _referrer: Option<soroban_sdk::String>) {
        depositor.require_auth();
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&depositor, &e.current_contract_address(), &(amount as i128));
        let prev = Self::principal(e.clone(), depositor.clone());
        e.storage().persistent().set(&VKey::Bal(depositor), &(prev + amount));
    }

    pub fn withdraw(e: Env, depositor: Address, amount: u128) {
        depositor.require_auth();
        let prev = Self::principal(e.clone(), depositor.clone());
        assert!(prev >= amount);
        e.storage().persistent().set(&VKey::Bal(depositor.clone()), &(prev - amount));
        let asset: Address = e.storage().instance().get(&VKey::Asset).unwrap();
        TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &depositor, &(amount as i128));
    }
}

/// Mirrors Zenex v4 trading market `create_order` ABI (pulls `margin + exec_fee` of collateral from `user`).
#[contract]
pub struct MockZenexMarket;

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct RecordedOrder {
    pub user: Address,
    pub is_long: bool,
    pub kind: u32,
    pub notional: i128,
    pub margin: i128,
    pub trigger_price: i128,
    pub price_bound: i128,
    pub expiration_ledger: u32,
}

#[contracttype]
enum ZKey {
    Collateral,
    ExecFee,
    Orders,
}

#[contractimpl]
impl MockZenexMarket {
    pub fn init(e: Env, collateral: Address, exec_fee: i128) {
        e.storage().instance().set(&ZKey::Collateral, &collateral);
        e.storage().instance().set(&ZKey::ExecFee, &exec_fee);
        e.storage().instance().set(&ZKey::Orders, &Vec::<RecordedOrder>::new(&e));
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_order(
        e: Env,
        user: Address,
        is_long: bool,
        kind: u32,
        notional: i128,
        margin: i128,
        trigger_price: i128,
        price_bound: i128,
        expiration_ledger: u32,
    ) -> u32 {
        user.require_auth();
        let collateral: Address = e.storage().instance().get(&ZKey::Collateral).unwrap();
        let exec_fee: i128 = e.storage().instance().get(&ZKey::ExecFee).unwrap();
        let pull = margin + exec_fee;
        if pull > 0 {
            TokenClient::new(&e, &collateral).transfer(&user, &e.current_contract_address(), &pull);
        }
        let mut list: Vec<RecordedOrder> = e.storage().instance().get(&ZKey::Orders).unwrap();
        list.push_back(RecordedOrder {
            user,
            is_long,
            kind,
            notional,
            margin,
            trigger_price,
            price_bound,
            expiration_ledger,
        });
        let id = list.len();
        e.storage().instance().set(&ZKey::Orders, &list);
        id
    }

    pub fn orders(e: Env) -> Vec<RecordedOrder> {
        e.storage().instance().get(&ZKey::Orders).unwrap()
    }
}

// ---------------------------------------------------------------------------
// Test fixture helpers
// ---------------------------------------------------------------------------

struct Fixture {
    env: Env,
    user: Address,
    zap: Address,
    dex: Address,
    xlm: Address,
    usdc: Address,
    other: Address,
}

fn setup(mock_auths: bool) -> Fixture {
    let env = Env::default();
    if mock_auths {
        env.mock_all_auths();
    }
    env.ledger().with_mut(|l| {
        l.timestamp = 1_700_000_000;
        l.sequence_number = 100_000;
    });
    let admin = Address::generate(&env);
    let user = Address::generate(&env);
    let xlm = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let usdc = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let other = env.register_stellar_asset_contract_v2(admin).address();
    let zap = env.register(SeidarZap, ());
    let dex = env.register(MockDex, ());

    // Seed user and DEX liquidity.
    if mock_auths {
        StellarAssetClient::new(&env, &xlm).mint(&user, &10_000_000_000); // 1000 XLM
        StellarAssetClient::new(&env, &usdc).mint(&dex, &100_000_000_000); // 10,000 USDC
        StellarAssetClient::new(&env, &xlm).mint(&dex, &100_000_000_000);
    }
    Fixture { env, user, zap, dex, xlm, usdc, other }
}

fn make_swap(
    e: &Env,
    dex: &Address,
    zap: &Address,
    token_in: &Address,
    pull_to: &Address,
    pull_amt: i128,
    token_out: &Address,
    pay_amt: i128,
    auth_pull_amt: i128,
) -> SwapCall {
    SwapCall {
        contract: dex.clone(),
        function: Symbol::new(e, "swap"),
        args: (
            zap.clone(),
            token_in.clone(),
            pull_to.clone(),
            pull_amt,
            token_out.clone(),
            pay_amt,
        )
            .into_val(e),
        pulls: vec![e, Pull { to: pull_to.clone(), amount: auth_pull_amt }],
    }
}

// ---------------------------------------------------------------------------
// 1. Happy path tests — all 3 Vault families + Zenex Perps (Market/Limit/TP/SL)
// ---------------------------------------------------------------------------

#[test]
fn vault_deposit_erc4626_atomic_deposits_full_dynamic_output() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(&f.env, &vault).init(&f.usdc, &10_000);

    // Swap 500 XLM -> 105 USDC (min_out 100 USDC -> +5 USDC positive slippage all deposited!).
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_050_000_000, 5_000_000_000);
    let shares = SeidarZapClient::new(&f.env, &f.zap).zap_vault_deposit(
        &f.user,
        &vault,
        &VaultKind::Erc4626,
        &f.xlm,
        &5_000_000_000,
        &f.usdc,
        &swap,
        &1_000_000_000,
        &1_000_000_000,
        &true,
        &1_700_001_000,
    );

    assert_eq!(shares, 1_050_000_000);
    assert_eq!(MockErc4626VaultClient::new(&f.env, &vault).balance(&f.user), 1_050_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&vault), 1_050_000_000);
    // Zero leftover balances on SeidarZap.
    assert_eq!(TokenClient::new(&f.env, &f.xlm).balance(&f.zap), 0);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
    assert_eq!(MockErc4626VaultClient::new(&f.env, &vault).balance(&f.zap), 0);
}

#[test]
fn vault_deposit_defindex_atomic_transfers_all_minted_shares() {
    let f = setup(true);
    let vault = f.env.register(MockDefindexVault, ());
    MockDefindexVaultClient::new(&f.env, &vault).init(&f.usdc, &9_500);

    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_000_000_000, 5_000_000_000);
    let shares = SeidarZapClient::new(&f.env, &f.zap).zap_vault_deposit(
        &f.user,
        &vault,
        &VaultKind::Defindex,
        &f.xlm,
        &5_000_000_000,
        &f.usdc,
        &swap,
        &980_000_000,
        &900_000_000,
        &true,
        &1_700_001_000,
    );

    assert_eq!(shares, 950_000_000);
    assert_eq!(MockDefindexVaultClient::new(&f.env, &vault).balance(&f.user), 950_000_000);
    assert_eq!(MockDefindexVaultClient::new(&f.env, &vault).balance(&f.zap), 0);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&vault), 1_000_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
}

#[test]
fn vault_deposit_sentora_atomic_deposits_min_out_and_keeps_surplus_for_user() {
    let f = setup(true);
    let vault = f.env.register(MockSentoraDeposit, ());
    MockSentoraDepositClient::new(&f.env, &vault).init(&f.usdc);

    // Swap produces 103 USDC; min_out is 100 USDC -> 100 deposited, 3 surplus stays in user wallet.
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_030_000_000, 5_000_000_000);
    let deposited = SeidarZapClient::new(&f.env, &f.zap).zap_vault_deposit(
        &f.user,
        &vault,
        &VaultKind::SentoraDeposit,
        &f.xlm,
        &5_000_000_000,
        &f.usdc,
        &swap,
        &1_000_000_000,
        &1_000_000_000,
        &false,
        &1_700_001_000,
    );

    assert_eq!(deposited, 1_000_000_000);
    assert_eq!(MockSentoraDepositClient::new(&f.env, &vault).principal(&f.user), 1_000_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.user), 30_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
}

#[test]
fn vault_withdraw_erc4626_redeem_and_withdraw_atomic() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    let vc = MockErc4626VaultClient::new(&f.env, &vault);
    vc.init(&f.usdc, &10_000);

    // Seed user deposit of 200 USDC.
    StellarAssetClient::new(&f.env, &f.usdc).mint(&f.user, &2_000_000_000);
    vc.deposit(&2_000_000_000, &f.user, &f.user, &f.user);

    // Redeem 100 shares -> yields 100 USDC, swap 95 USDC -> 475 XLM, refund 5 USDC surplus.
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.usdc, &f.dex, 950_000_000, &f.xlm, 4_750_000_000, 950_000_000);
    let xlm_before = TokenClient::new(&f.env, &f.xlm).balance(&f.user);
    let out = SeidarZapClient::new(&f.env, &f.zap).zap_vault_withdraw(
        &f.user,
        &vault,
        &VaultKind::Erc4626,
        &f.usdc,
        &1_000_000_000,
        &true,
        &950_000_000,
        &f.xlm,
        &swap,
        &4_700_000_000,
        &1_700_001_000,
    );
    assert_eq!(out, 4_750_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.xlm).balance(&f.user), xlm_before + 4_750_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.user), 50_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);

    // Withdraw exact 100 USDC (`is_shares = false`) -> swap 100 USDC -> 500 XLM.
    let swap2 = make_swap(&f.env, &f.dex, &f.zap, &f.usdc, &f.dex, 1_000_000_000, &f.xlm, 5_000_000_000, 1_000_000_000);
    let out2 = SeidarZapClient::new(&f.env, &f.zap).zap_vault_withdraw(
        &f.user,
        &vault,
        &VaultKind::Erc4626,
        &f.usdc,
        &1_000_000_000,
        &false,
        &1_000_000_000,
        &f.xlm,
        &swap2,
        &4_950_000_000,
        &1_700_001_000,
    );
    assert_eq!(out2, 5_000_000_000);
    assert_eq!(vc.balance(&f.user), 0);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
}

#[test]
fn vault_withdraw_defindex_and_sentora_atomic() {
    let f = setup(true);

    // DeFindex withdraw -> XLM
    let df = f.env.register(MockDefindexVault, ());
    let dfc = MockDefindexVaultClient::new(&f.env, &df);
    dfc.init(&f.usdc, &10_000);
    StellarAssetClient::new(&f.env, &f.usdc).mint(&f.user, &1_000_000_000);
    dfc.deposit(&vec![&f.env, 1_000_000_000], &vec![&f.env, 1_000_000_000], &f.user, &true);

    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.usdc, &f.dex, 1_000_000_000, &f.xlm, 5_000_000_000, 1_000_000_000);
    let got = SeidarZapClient::new(&f.env, &f.zap).zap_vault_withdraw(
        &f.user,
        &df,
        &VaultKind::Defindex,
        &f.usdc,
        &1_000_000_000,
        &true,
        &1_000_000_000,
        &f.xlm,
        &swap,
        &4_900_000_000,
        &1_700_001_000,
    );
    assert_eq!(got, 5_000_000_000);
    assert_eq!(dfc.balance(&f.user), 0);
    assert_eq!(dfc.balance(&f.zap), 0);

    // Sentora deposit vault withdraw -> XLM
    let sv = f.env.register(MockSentoraDeposit, ());
    let svc = MockSentoraDepositClient::new(&f.env, &sv);
    svc.init(&f.usdc);
    StellarAssetClient::new(&f.env, &f.usdc).mint(&f.user, &1_000_000_000);
    svc.deposit(&f.user, &1_000_000_000, &None);

    let swap2 = make_swap(&f.env, &f.dex, &f.zap, &f.usdc, &f.dex, 1_000_000_000, &f.xlm, 5_000_000_000, 1_000_000_000);
    let got2 = SeidarZapClient::new(&f.env, &f.zap).zap_vault_withdraw(
        &f.user,
        &sv,
        &VaultKind::SentoraDeposit,
        &f.usdc,
        &1_000_000_000,
        &false,
        &1_000_000_000,
        &f.xlm,
        &swap2,
        &4_900_000_000,
        &1_700_001_000,
    );
    assert_eq!(got2, 5_000_000_000);
    assert_eq!(svc.principal(&f.user), 0);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
}

#[test]
fn zenex_open_market_with_tp_and_sl_atomic() {
    let f = setup(true);
    let market = f.env.register(MockZenexMarket, ());
    let mc = MockZenexMarketClient::new(&f.env, &market);
    let exec_fee: i128 = 100_000; // 0.01 USDC per order
    mc.init(&f.usdc, &exec_fee);

    let margin = 1_000_000_000; // 100 USDC
    let notional = 5_000_000_000; // 500 USDC (5x)
    let exec_fee_total = exec_fee * 3; // main + TP + SL
    let min_out = margin + exec_fee_total;
    // Swap returns 102 USDC (positive slippage surplus stays in user wallet).
    let swap_out = 1_020_000_000;
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, swap_out, 5_000_000_000);

    let order = ZenexOpen {
        market: market.clone(),
        is_long: true,
        kind: 0,
        notional,
        margin,
        trigger_price: 0,
        price_bound: 250_000_000_000_000_000,
        expiration_ledger: 100_120,
        exec_fee_total,
        exits: vec![
            &f.env,
            ZenexExit { kind: 4, notional: i128::MAX, trigger_price: 300_000_000_000_000_000, expiration_ledger: 200_000 },
            ZenexExit { kind: 5, notional: i128::MAX, trigger_price: 150_000_000_000_000_000, expiration_ledger: 200_000 },
        ],
    };

    let received = SeidarZapClient::new(&f.env, &f.zap).zap_zenex_open(
        &f.user,
        &f.xlm,
        &5_000_000_000,
        &f.usdc,
        &swap,
        &min_out,
        &order,
        &1_700_001_000,
    );

    assert_eq!(received, swap_out);
    let recorded = mc.orders();
    assert_eq!(recorded.len(), 3);
    assert_eq!(recorded.get(0).unwrap().kind, 0);
    assert_eq!(recorded.get(0).unwrap().margin, margin);
    assert_eq!(recorded.get(1).unwrap().kind, 4);
    assert_eq!(recorded.get(1).unwrap().margin, 0);
    assert_eq!(recorded.get(2).unwrap().kind, 5);
    assert_eq!(recorded.get(2).unwrap().margin, 0);
    // User retains exact positive slippage surplus in USDC.
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.user), swap_out - min_out);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&market), min_out);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 0);
    assert_eq!(TokenClient::new(&f.env, &f.xlm).balance(&f.zap), 0);
}

// ---------------------------------------------------------------------------
// 2. Real-auth & Adversarial security tests (NO mock_all_auths on contract!)
// ---------------------------------------------------------------------------

#[test]
fn real_auth_user_signs_one_tree_for_erc4626_even_with_dynamic_swap_output() {
    let f = setup(false);
    let admin_env = &f.env;
    // Setup tokens/vault under temporary mock auth, then switch to strict real auth.
    admin_env.mock_all_auths();
    StellarAssetClient::new(admin_env, &f.xlm).mint(&f.user, &5_000_000_000);
    StellarAssetClient::new(admin_env, &f.usdc).mint(&f.dex, &50_000_000_000);
    let vault = admin_env.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(admin_env, &vault).init(&f.usdc, &10_000);

    // Dynamic swap outputs 107.3 USDC (unknown to user at signing time; only amount_in is in user's auth tree!).
    let swap = make_swap(admin_env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_073_000_000, 5_000_000_000);

    // Clear all mocks and grant ONLY the user's single signed tree (SeidarZap's own sub-auths run REAL host verification!).
    let sub_transfer = MockAuthInvoke {
        contract: &f.xlm,
        fn_name: "transfer",
        args: (f.user.clone(), f.zap.clone(), 5_000_000_000i128).into_val(admin_env),
        sub_invokes: &[],
    };
    let root_invoke = MockAuthInvoke {
        contract: &f.zap,
        fn_name: "zap_vault_deposit",
        args: (
            f.user.clone(),
            vault.clone(),
            VaultKind::Erc4626,
            f.xlm.clone(),
            5_000_000_000i128,
            f.usdc.clone(),
            swap.clone(),
            1_000_000_000i128,
            1_000_000_000i128,
            true,
            1_700_001_000u64,
        )
            .into_val(admin_env),
        sub_invokes: &[sub_transfer],
    };

    let shares = SeidarZapClient::new(admin_env, &f.zap)
        .mock_auths(&[MockAuth { address: &f.user, invoke: &root_invoke }])
        .zap_vault_deposit(
            &f.user,
            &vault,
            &VaultKind::Erc4626,
            &f.xlm,
            &5_000_000_000,
            &f.usdc,
            &swap,
            &1_000_000_000,
            &1_000_000_000,
            &true,
            &1_700_001_000,
        );

    assert_eq!(shares, 1_073_000_000);
    assert_eq!(MockErc4626VaultClient::new(admin_env, &vault).balance(&f.user), 1_073_000_000);
}

#[test]
#[should_panic]
fn real_auth_malicious_swap_cannot_overpull_stray_token_in() {
    let f = setup(false);
    let e = &f.env;
    e.mock_all_auths();
    StellarAssetClient::new(e, &f.xlm).mint(&f.user, &5_000_000_000);
    // Stray 100 XLM accidentally sitting in SeidarZap.
    StellarAssetClient::new(e, &f.xlm).mint(&f.zap, &1_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &50_000_000_000);
    let vault = e.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(e, &vault).init(&f.usdc, &10_000);

    // Swap tries to pull amount_in + 1 stroop while pulls authorizes amount_in.
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_001, &f.usdc, 1_000_000_000, 5_000_000_000);

    let sub_transfer = MockAuthInvoke {
        contract: &f.xlm,
        fn_name: "transfer",
        args: (f.user.clone(), f.zap.clone(), 5_000_000_000i128).into_val(e),
        sub_invokes: &[],
    };
    let root_invoke = MockAuthInvoke {
        contract: &f.zap,
        fn_name: "zap_vault_deposit",
        args: (
            f.user.clone(),
            vault.clone(),
            VaultKind::Erc4626,
            f.xlm.clone(),
            5_000_000_000i128,
            f.usdc.clone(),
            swap.clone(),
            1_000_000_000i128,
            1_000_000_000i128,
            true,
            1_700_001_000u64,
        )
            .into_val(e),
        sub_invokes: &[sub_transfer],
    };

    // Host auth MUST reject the unauthorized over-pull!
    SeidarZapClient::new(e, &f.zap)
        .mock_auths(&[MockAuth { address: &f.user, invoke: &root_invoke }])
        .zap_vault_deposit(
            &f.user,
            &vault,
            &VaultKind::Erc4626,
            &f.xlm,
            &5_000_000_000,
            &f.usdc,
            &swap,
            &1_000_000_000,
            &1_000_000_000,
            &true,
            &1_700_001_000,
        );
}

#[test]
#[should_panic]
fn real_auth_malicious_swap_cannot_steal_unrelated_stray_token() {
    let f = setup(false);
    let e = &f.env;
    e.mock_all_auths();
    StellarAssetClient::new(e, &f.xlm).mint(&f.user, &5_000_000_000);
    // Stray third token sitting in SeidarZap.
    StellarAssetClient::new(e, &f.other).mint(&f.zap, &5_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &50_000_000_000);
    let vault = e.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(e, &vault).init(&f.usdc, &10_000);
    let attacker = Address::generate(e);

    let swap = SwapCall {
        contract: f.dex.clone(),
        function: Symbol::new(e, "swap_and_steal_other"),
        args: (
            f.zap.clone(),
            f.xlm.clone(),
            5_000_000_000i128,
            f.usdc.clone(),
            1_000_000_000i128,
            f.other.clone(),
            attacker,
        )
            .into_val(e),
        pulls: vec![e, Pull { to: f.dex.clone(), amount: 5_000_000_000 }],
    };

    let sub_transfer = MockAuthInvoke {
        contract: &f.xlm,
        fn_name: "transfer",
        args: (f.user.clone(), f.zap.clone(), 5_000_000_000i128).into_val(e),
        sub_invokes: &[],
    };
    let root_invoke = MockAuthInvoke {
        contract: &f.zap,
        fn_name: "zap_vault_deposit",
        args: (
            f.user.clone(),
            vault.clone(),
            VaultKind::Erc4626,
            f.xlm.clone(),
            5_000_000_000i128,
            f.usdc.clone(),
            swap.clone(),
            1_000_000_000i128,
            1_000_000_000i128,
            true,
            1_700_001_000u64,
        )
            .into_val(e),
        sub_invokes: &[sub_transfer],
    };

    SeidarZapClient::new(e, &f.zap)
        .mock_auths(&[MockAuth { address: &f.user, invoke: &root_invoke }])
        .zap_vault_deposit(
            &f.user,
            &vault,
            &VaultKind::Erc4626,
            &f.xlm,
            &5_000_000_000,
            &f.usdc,
            &swap,
            &1_000_000_000,
            &1_000_000_000,
            &true,
            &1_700_001_000,
        );
}

#[test]
fn stray_funds_are_never_swept_during_partial_swap_or_partial_deposit() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    let vc = MockErc4626VaultClient::new(&f.env, &vault);
    vc.init(&f.usdc, &10_000);
    // Vault only consumes 90 USDC out of 100 USDC.
    vc.set_caps(&900_000_000, &0);

    // Pre-existing stray tokens sitting in SeidarZap must remain untouched.
    StellarAssetClient::new(&f.env, &f.xlm).mint(&f.zap, &777_000_000);
    StellarAssetClient::new(&f.env, &f.usdc).mint(&f.zap, &888_000_000);

    // Swap spends only 400 of 500 XLM and pays 100 USDC (100 XLM remains unspent).
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 4_000_000_000, &f.usdc, 1_000_000_000, 4_000_000_000);
    let xlm_start = TokenClient::new(&f.env, &f.xlm).balance(&f.user);

    let shares = SeidarZapClient::new(&f.env, &f.zap).zap_vault_deposit(
        &f.user,
        &vault,
        &VaultKind::Erc4626,
        &f.xlm,
        &5_000_000_000,
        &f.usdc,
        &swap,
        &1_000_000_000,
        &900_000_000,
        &true,
        &1_700_001_000,
    );

    assert_eq!(shares, 900_000_000);
    // User got 100 XLM unspent swap input + 10 USDC unconsumed deposit refunded.
    assert_eq!(TokenClient::new(&f.env, &f.xlm).balance(&f.user), xlm_start - 4_000_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.user), 100_000_000);
    // Stray balances on SeidarZap are 100% preserved!
    assert_eq!(TokenClient::new(&f.env, &f.xlm).balance(&f.zap), 777_000_000);
    assert_eq!(TokenClient::new(&f.env, &f.usdc).balance(&f.zap), 888_000_000);
}

#[test]
fn direct_invoker_bypass_targets_rejected() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    let zc = SeidarZapClient::new(&f.env, &f.zap);

    for bad_contract in [f.xlm.clone(), f.usdc.clone(), vault.clone(), f.zap.clone()] {
        let swap = SwapCall {
            contract: bad_contract,
            function: Symbol::new(&f.env, "transfer"),
            args: Vec::new(&f.env),
            pulls: vec![&f.env, Pull { to: f.dex.clone(), amount: 100 }],
        };
        let err = zc
            .try_zap_vault_deposit(
                &f.user,
                &vault,
                &VaultKind::Erc4626,
                &f.xlm,
                &100,
                &f.usdc,
                &swap,
                &100,
                &1,
                &true,
                &1_700_001_000,
            )
            .unwrap_err()
            .unwrap();
        assert_eq!(err, ZapError::BadArgs.into());
    }
}

#[test]
fn fee_on_transfer_input_rejected_protecting_stray_funds() {
    let f = setup(true);
    let fee_tok = f.env.register(FeeToken, ());
    let ftc = FeeTokenClient::new(&f.env, &fee_tok);
    ftc.mint(&f.user, &1_000);
    ftc.mint(&f.zap, &500);
    let vault = f.env.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(&f.env, &vault).init(&f.usdc, &10_000);

    let swap = make_swap(&f.env, &f.dex, &f.zap, &fee_tok, &f.dex, 100, &f.usdc, 100, 100);
    let err = SeidarZapClient::new(&f.env, &f.zap)
        .try_zap_vault_deposit(
            &f.user,
            &vault,
            &VaultKind::Erc4626,
            &fee_tok,
            &100,
            &f.usdc,
            &swap,
            &100,
            &1,
            &true,
            &1_700_001_000,
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ZapError::BadArgs.into());
    assert_eq!(ftc.balance(&f.zap), 500);
}

#[test]
fn slippage_and_min_shares_and_deadline_guards_enforce_atomicity() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(&f.env, &vault).init(&f.usdc, &5_000); // 0.5 shares per USDC
    let zc = SeidarZapClient::new(&f.env, &f.zap);

    // 1. Expired deadline -> Expired (#2)
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 100, &f.usdc, 100, 100);
    let err_exp = zc
        .try_zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &100, &f.usdc, &swap, &100, &1, &true, &1_699_999_999)
        .unwrap_err()
        .unwrap();
    assert_eq!(err_exp, ZapError::Expired.into());

    // 2. Output below min_out -> InsufficientOutput (#3)
    let bad_swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 100, &f.usdc, 99, 100);
    let err_out = zc
        .try_zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &100, &f.usdc, &bad_swap, &100, &1, &true, &1_700_001_000)
        .unwrap_err()
        .unwrap();
    assert_eq!(err_out, ZapError::InsufficientOutput.into());

    // 3. Vault mints 50 shares < min_shares 60 -> InsufficientShares (#4)
    let err_sh = zc
        .try_zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &100, &f.usdc, &swap, &100, &60, &true, &1_700_001_000)
        .unwrap_err()
        .unwrap();
    assert_eq!(err_sh, ZapError::InsufficientShares.into());

    // 4. min_shares == 0 -> BadArgs (#1, prevents 0-share deposit loss)
    let err_zero = zc
        .try_zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &100, &f.usdc, &swap, &100, &0, &true, &1_700_001_000)
        .unwrap_err()
        .unwrap();
    assert_eq!(err_zero, ZapError::BadArgs.into());
}

#[test]
fn withdraw_below_swap_in_reverts_insufficient_withdrawal() {
    let f = setup(true);
    let vault = f.env.register(MockErc4626Vault, ());
    let vc = MockErc4626VaultClient::new(&f.env, &vault);
    vc.init(&f.usdc, &10_000);
    StellarAssetClient::new(&f.env, &f.usdc).mint(&f.user, &1_000_000_000);
    vc.deposit(&1_000_000_000, &f.user, &f.user, &f.user);
    // Vault only returns 90 USDC when 100 requested.
    vc.set_caps(&0, &900_000_000);

    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.usdc, &f.dex, 1_000_000_000, &f.xlm, 5_000_000_000, 1_000_000_000);
    let err = SeidarZapClient::new(&f.env, &f.zap)
        .try_zap_vault_withdraw(
            &f.user,
            &vault,
            &VaultKind::Erc4626,
            &f.usdc,
            &1_000_000_000,
            &true,
            &1_000_000_000,
            &f.xlm,
            &swap,
            &4_900_000_000,
            &1_700_001_000,
        )
        .unwrap_err()
        .unwrap();
    assert_eq!(err, ZapError::InsufficientWithdrawal.into());
}

#[test]
fn zenex_validation_rejects_bad_orders_and_underfunded_min_out() {
    let f = setup(true);
    let market = f.env.register(MockZenexMarket, ());
    MockZenexMarketClient::new(&f.env, &market).init(&f.usdc, &100_000);
    let zc = SeidarZapClient::new(&f.env, &f.zap);
    let swap = make_swap(&f.env, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_000_000_000, 5_000_000_000);

    // min_out (100 USDC) < margin (100 USDC) + exec_fee_total (0.01 USDC) -> BadArgs
    let base_order = ZenexOpen {
        market: market.clone(),
        is_long: true,
        kind: 0,
        notional: 5_000_000_000,
        margin: 1_000_000_000,
        trigger_price: 0,
        price_bound: 250_000_000_000_000_000,
        expiration_ledger: 100_120,
        exec_fee_total: 100_000,
        exits: Vec::new(&f.env),
    };
    assert_eq!(
        zc.try_zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_000_000, &base_order, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // Invalid open order kind (3 = MarketDecrease) -> BadArgs
    let mut bad_kind = base_order.clone();
    bad_kind.kind = 3;
    assert_eq!(
        zc.try_zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_100_000, &bad_kind, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // Limit order with trigger_price == 0 -> BadArgs
    let mut bad_limit = base_order.clone();
    bad_limit.kind = 1;
    bad_limit.trigger_price = 0;
    assert_eq!(
        zc.try_zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_100_000, &bad_limit, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // Invalid exit kind (0 instead of 4 or 5) -> BadArgs
    let mut bad_exit = base_order.clone();
    bad_exit.exits = vec![&f.env, ZenexExit { kind: 0, notional: 100, trigger_price: 100, expiration_ledger: 200_000 }];
    assert_eq!(
        zc.try_zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_100_000, &bad_exit, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );

    // Already-expired Zenex order ledger -> Expired (#2) before running swap
    let mut expired_order = base_order.clone();
    expired_order.expiration_ledger = 99_999; // current ledger is 100_000
    assert_eq!(
        zc.try_zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_100_000, &expired_order, &1_700_001_000)
            .unwrap_err()
            .unwrap(),
        ZapError::Expired.into()
    );
}

#[test]
fn real_auth_zenex_open_with_tpsl_succeeds_in_one_user_tree_with_positive_slippage() {
    let f = setup(false);
    let e = &f.env;
    e.mock_all_auths();
    StellarAssetClient::new(e, &f.xlm).mint(&f.user, &5_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &50_000_000_000);
    let market = e.register(MockZenexMarket, ());
    let exec_fee: i128 = 100_000;
    MockZenexMarketClient::new(e, &market).init(&f.usdc, &exec_fee);

    let margin = 1_000_000_000;
    let notional = 5_000_000_000;
    let exec_fee_total = exec_fee * 3;
    let min_out = margin + exec_fee_total;
    // Positive slippage: swap pays 104 USDC instead of 100.03 USDC.
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_040_000_000, 5_000_000_000);
    let tp_exit = ZenexExit { kind: 4, notional: i128::MAX, trigger_price: 300_000_000_000_000_000, expiration_ledger: 200_000 };
    let sl_exit = ZenexExit { kind: 5, notional: i128::MAX, trigger_price: 150_000_000_000_000_000, expiration_ledger: 200_000 };
    let order = ZenexOpen {
        market: market.clone(),
        is_long: true,
        kind: 0,
        notional,
        margin,
        trigger_price: 0,
        price_bound: 250_000_000_000_000_000,
        expiration_ledger: 100_120,
        exec_fee_total,
        exits: vec![e, tp_exit.clone(), sl_exit.clone()],
    };

    // User signs ONE deterministic tree (independent of exact swap output!).
    let sub_in = MockAuthInvoke {
        contract: &f.xlm,
        fn_name: "transfer",
        args: (f.user.clone(), f.zap.clone(), 5_000_000_000i128).into_val(e),
        sub_invokes: &[],
    };
    let sub_main_pay = MockAuthInvoke {
        contract: &f.usdc,
        fn_name: "transfer",
        args: (f.user.clone(), market.clone(), margin + exec_fee).into_val(e),
        sub_invokes: &[],
    };
    let sub_main = MockAuthInvoke {
        contract: &market,
        fn_name: "create_order",
        args: (f.user.clone(), true, 0u32, notional, margin, 0i128, 250_000_000_000_000_000i128, 100_120u32).into_val(e),
        sub_invokes: &[sub_main_pay],
    };
    let sub_tp_pay = MockAuthInvoke {
        contract: &f.usdc,
        fn_name: "transfer",
        args: (f.user.clone(), market.clone(), exec_fee).into_val(e),
        sub_invokes: &[],
    };
    let sub_tp = MockAuthInvoke {
        contract: &market,
        fn_name: "create_order",
        args: (f.user.clone(), true, 4u32, i128::MAX, 0i128, tp_exit.trigger_price, 0i128, tp_exit.expiration_ledger).into_val(e),
        sub_invokes: &[sub_tp_pay],
    };
    let sub_sl_pay = MockAuthInvoke {
        contract: &f.usdc,
        fn_name: "transfer",
        args: (f.user.clone(), market.clone(), exec_fee).into_val(e),
        sub_invokes: &[],
    };
    let sub_sl = MockAuthInvoke {
        contract: &market,
        fn_name: "create_order",
        args: (f.user.clone(), true, 5u32, i128::MAX, 0i128, sl_exit.trigger_price, 0i128, sl_exit.expiration_ledger).into_val(e),
        sub_invokes: &[sub_sl_pay],
    };
    let root = MockAuthInvoke {
        contract: &f.zap,
        fn_name: "zap_zenex_open",
        args: (f.user.clone(), f.xlm.clone(), 5_000_000_000i128, f.usdc.clone(), swap.clone(), min_out, order.clone(), 1_700_001_000u64).into_val(e),
        sub_invokes: &[sub_in, sub_main, sub_tp, sub_sl],
    };

    let received = SeidarZapClient::new(e, &f.zap)
        .mock_auths(&[MockAuth { address: &f.user, invoke: &root }])
        .zap_zenex_open(&f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &min_out, &order, &1_700_001_000);

    assert_eq!(received, 1_040_000_000);
    assert_eq!(MockZenexMarketClient::new(e, &market).orders().len(), 3);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&f.user), 1_040_000_000 - min_out);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&f.zap), 0);
}

#[test]
#[should_panic]
fn real_auth_malicious_swap_cannot_pull_to_unauthorized_recipient() {
    let f = setup(false);
    let e = &f.env;
    e.mock_all_auths();
    StellarAssetClient::new(e, &f.xlm).mint(&f.user, &5_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &50_000_000_000);
    let vault = e.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(e, &vault).init(&f.usdc, &10_000);
    let attacker = Address::generate(e);

    // Swap pulls into `attacker`, while `pulls` only authorized `f.dex`.
    let swap = SwapCall {
        contract: f.dex.clone(),
        function: Symbol::new(e, "swap"),
        args: (f.zap.clone(), f.xlm.clone(), attacker, 5_000_000_000i128, f.usdc.clone(), 1_000_000_000i128).into_val(e),
        pulls: vec![e, Pull { to: f.dex.clone(), amount: 5_000_000_000 }],
    };

    let sub_transfer = MockAuthInvoke {
        contract: &f.xlm,
        fn_name: "transfer",
        args: (f.user.clone(), f.zap.clone(), 5_000_000_000i128).into_val(e),
        sub_invokes: &[],
    };
    let root = MockAuthInvoke {
        contract: &f.zap,
        fn_name: "zap_vault_deposit",
        args: (
            f.user.clone(),
            vault.clone(),
            VaultKind::Erc4626,
            f.xlm.clone(),
            5_000_000_000i128,
            f.usdc.clone(),
            swap.clone(),
            1_000_000_000i128,
            1_000_000_000i128,
            true,
            1_700_001_000u64,
        )
            .into_val(e),
        sub_invokes: &[sub_transfer],
    };

    SeidarZapClient::new(e, &f.zap)
        .mock_auths(&[MockAuth { address: &f.user, invoke: &root }])
        .zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_000_000, &1_000_000_000, &true, &1_700_001_000);
}

#[test]
#[should_panic]
fn real_auth_missing_user_signature_rejected() {
    let f = setup(false);
    let e = &f.env;
    e.mock_all_auths();
    StellarAssetClient::new(e, &f.xlm).mint(&f.user, &5_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &50_000_000_000);
    let vault = e.register(MockErc4626Vault, ());
    MockErc4626VaultClient::new(e, &vault).init(&f.usdc, &10_000);
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_000_000_000, 5_000_000_000);

    // No mock_auths granted -> host rejects missing user signature.
    SeidarZapClient::new(e, &f.zap)
        .mock_auths(&[])
        .zap_vault_deposit(&f.user, &vault, &VaultKind::Erc4626, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_000_000, &1_000_000_000, &true, &1_700_001_000);
}

// ---------------------------------------------------------------------------
// Pool zaps (add-liquidity / withdraw with swap)
// ---------------------------------------------------------------------------

#[contract]
pub struct MockPool;

#[contractimpl]
impl MockPool {
    /// Add-liquidity shape: pulls `amounts[i]` of `tokens[i]` from `caller` into the pool.
    pub fn deposit(e: Env, caller: Address, tokens: Vec<Address>, amounts: Vec<i128>) -> i128 {
        let mut total: i128 = 0;
        for i in 0..tokens.len() {
            let t = tokens.get(i).unwrap();
            let a = amounts.get(i).unwrap();
            TokenClient::new(&e, &t).transfer(&caller, &e.current_contract_address(), &a);
            total += a;
        }
        total
    }

    /// Withdraw shape: releases `amount` of `token` to `to`.
    pub fn withdraw(e: Env, to: Address, token: Address, amount: i128) -> i128 {
        TokenClient::new(&e, &token).transfer(&e.current_contract_address(), &to, &amount);
        amount
    }
}

#[test]
fn pool_deposit_splits_swap_and_refunds_leftovers() {
    let f = setup(true);
    let e = &f.env;
    let pool = e.register(MockPool, ());

    // Swap 500 XLM -> 105 USDC; the DEX pulls only 495 XLM, so 5 XLM stays unspent.
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 4_950_000_000, &f.usdc, 1_050_000_000, 4_950_000_000);
    let call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(e, "deposit"),
        args: (
            f.zap.clone(),
            vec![e, f.xlm.clone(), f.usdc.clone()],
            vec![e, 30_000_000i128, 1_000_000_000i128],
        )
            .into_val(e),
        pulls: vec![
            e,
            PoolPull { token: f.xlm.clone(), to: pool.clone(), amount: 30_000_000 },
            PoolPull { token: f.usdc.clone(), to: pool.clone(), amount: 1_000_000_000 },
        ],
    };

    let swept = SeidarZapClient::new(e, &f.zap).zap_pool_deposit(
        &f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_000_000, &call, &None, &0, &1_700_001_000,
    );

    assert_eq!(swept, 0);
    assert_eq!(TokenClient::new(e, &f.xlm).balance(&pool), 30_000_000);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&pool), 1_000_000_000);
    // Refunds: 5 XLM unspent - 3 XLM pulled = 2 XLM back; 105 - 100 = 5 USDC back.
    assert_eq!(TokenClient::new(e, &f.xlm).balance(&f.user), 10_000_000_000 - 5_000_000_000 + 20_000_000);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&f.user), 50_000_000);
    // Nothing left on the zap.
    assert_eq!(TokenClient::new(e, &f.xlm).balance(&f.zap), 0);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&f.zap), 0);
}

#[test]
fn pool_deposit_refuses_pull_beyond_what_the_call_brought_in() {
    let f = setup(true);
    let e = &f.env;
    let pool = e.register(MockPool, ());
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 5_000_000_000, &f.usdc, 1_000_000_000, 5_000_000_000);
    // The swap pays exactly 1 USDC, but the pool tries to pull one stroop more.
    let call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(e, "deposit"),
        args: (f.zap.clone(), vec![e, f.usdc.clone()], vec![e, 1_000_000_001i128]).into_val(e),
        pulls: vec![e, PoolPull { token: f.usdc.clone(), to: pool.clone(), amount: 1_000_000_001 }],
    };

    assert_eq!(
        SeidarZapClient::new(e, &f.zap)
            .try_zap_pool_deposit(
                &f.user, &f.xlm, &5_000_000_000, &f.usdc, &swap, &1_000_000_000, &call, &None, &0, &1_700_001_000,
            )
            .unwrap_err()
            .unwrap(),
        ZapError::BadArgs.into()
    );
}

#[test]
fn pool_withdraw_swaps_part_and_refunds_surplus() {
    let f = setup(true);
    let e = &f.env;
    let pool = e.register(MockPool, ());
    StellarAssetClient::new(e, &f.xlm).mint(&pool, &10_000_000_000);
    StellarAssetClient::new(e, &f.usdc).mint(&f.dex, &10_000_000_000);

    // The pool pays 10 XLM directly to the user; 8 XLM are pulled and swapped into 2 USDC,
    // leaving the 2 XLM surplus safely in the user's wallet and 0 on the zap.
    let call = PoolCall {
        contract: pool.clone(),
        function: Symbol::new(e, "withdraw"),
        args: (f.user.clone(), f.xlm.clone(), 10_000_000_000i128).into_val(e),
        pulls: vec![e],
    };
    let swap = make_swap(e, &f.dex, &f.zap, &f.xlm, &f.dex, 8_000_000_000, &f.usdc, 2_000_000_000, 8_000_000_000);

    let received = SeidarZapClient::new(e, &f.zap).zap_pool_withdraw(
        &f.user, &call, &f.xlm, &8_000_000_000, &f.usdc, &swap, &2_000_000_000, &1_700_001_000,
    );

    assert_eq!(received, 2_000_000_000);
    assert_eq!(TokenClient::new(e, &f.usdc).balance(&f.user), 2_000_000_000);
    assert_eq!(TokenClient::new(e, &f.xlm).balance(&f.user), 10_000_000_000 + 2_000_000_000);
    assert_eq!(TokenClient::new(e, &f.xlm).balance(&f.zap), 0);
}
