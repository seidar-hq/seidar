//! XOXNO lending bindings: the controller's strategy ops and views, and its
//! price aggregator, field-for-field from the on-chain contract specs
//! (mainnet controller CAUCMIN5…2WE5JX, price aggregator CBGUF2G2…27NSMV;
//! `stellar contract info interface`, 2026-10-18).
//!
//! XOXNO lending accounts are numbered (`account_id`, a position NFT owned by
//! the caller); every strategy op runs the swap itself through XOXNO's swap
//! aggregator with opaque route bytes (`swap`) from XOXNO's quote server.
//! Health factor and USD totals are WAD (1e18); a debt-free account reads
//! i128::MAX.

use soroban_sdk::{contractclient, contracttype, Address, Bytes, Env, Map, Vec};

pub const WAD: i128 = 1_000_000_000_000_000_000;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct HubAssetKey {
    pub asset: Address,
    pub hub_id: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum PositionMode {
    Normal = 0,
    Multiply = 1,
    Long = 2,
    Short = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AccountAttributes {
    pub mode: PositionMode,
    pub spoke_id: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AccountPositionRaw {
    pub liquidation_bonus: u32,
    pub liquidation_fees: u32,
    pub liquidation_threshold: u32,
    pub loan_to_value: u32,
    pub scaled_amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DebtPositionRaw {
    pub scaled_amount: i128,
}

#[contractclient(name = "XoxnoClient")]
pub trait XoxnoController {
    fn repay_debt_with_collateral(
        e: Env,
        caller: Address,
        account_id: u64,
        collateral: HubAssetKey,
        collateral_amount: i128,
        debt: HubAssetKey,
        swap: Bytes,
        close_position: bool,
    );
    #[allow(clippy::too_many_arguments)]
    fn multiply(
        e: Env,
        caller: Address,
        account_id: u64,
        spoke_id: u32,
        collateral: HubAssetKey,
        debt_to_flash_loan: i128,
        debt: HubAssetKey,
        mode: PositionMode,
        swap: Bytes,
        initial_payment: Option<(HubAssetKey, i128)>,
        convert_swap: Option<Bytes>,
    ) -> u64;
    fn swap_collateral(e: Env, caller: Address, account_id: u64, current: HubAssetKey, amount: i128, new: HubAssetKey, swap: Bytes);
    fn swap_debt(e: Env, caller: Address, account_id: u64, existing_debt: HubAssetKey, amount: i128, new_debt: HubAssetKey, swap: Bytes);
    fn withdraw(e: Env, caller: Address, account_id: u64, withdrawals: Vec<(HubAssetKey, i128)>, to: Option<Address>) -> Vec<(HubAssetKey, i128)>;
    fn borrow(e: Env, caller: Address, account_id: u64, borrows: Vec<(HubAssetKey, i128)>, to: Option<Address>);
    fn supply(e: Env, caller: Address, account_id: u64, spoke_id: u32, assets: Vec<(HubAssetKey, i128)>) -> u64;
    fn get_health_factor(e: Env, account_id: u64) -> i128;
    fn get_total_collateral_usd(e: Env, account_id: u64) -> i128;
    fn get_total_borrow_usd(e: Env, account_id: u64) -> i128;
    fn get_account_positions(e: Env, account_id: u64) -> (Map<HubAssetKey, AccountPositionRaw>, Map<HubAssetKey, DebtPositionRaw>);
    fn get_account_attributes(e: Env, account_id: u64) -> AccountAttributes;
    fn get_collateral_amount(e: Env, account_id: u64, hub_asset: HubAssetKey) -> i128;
    fn get_borrow_amount(e: Env, account_id: u64, hub_asset: HubAssetKey) -> i128;
    fn price_aggregator(e: Env) -> Address;
    /// The liquidity pool contract supplies are paid into.
    fn get_pool_address(e: Env) -> Address;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum PriceKey {
    Token(Address),
    Ref(soroban_sdk::Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceFeedRaw {
    pub asset_decimals: u32,
    pub price_wad: i128,
    pub timestamp: u64,
}

/// The aggregator's verdict on one asset, under XOXNO's own per-asset
/// staleness / deviation policy (the same one the controller prices with).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceStatus {
    pub deviation: bool,
    pub error_code: Option<u32>,
    pub final_wad: i128,
    pub price_timestamp: u64,
    pub primary_wad: i128,
    pub secondary_wad: i128,
    pub stale: bool,
    pub valid: bool,
}

#[contractclient(name = "XoxnoPricesClient")]
pub trait XoxnoPrices {
    fn prices(e: Env, keys: Vec<PriceKey>) -> Map<PriceKey, PriceFeedRaw>;
    fn quotes(e: Env, keys: Vec<PriceKey>) -> Map<PriceKey, PriceStatus>;
}

/// USD price (WAD per whole token) and decimals of `asset` from XOXNO's
/// price aggregator: the price XOXNO itself would use, failing closed when
/// the aggregator calls it invalid, stale or deviating. Staleness follows
/// XOXNO's per-asset policy (a stablecoin's feed legitimately updates far
/// less often than XLM's), so the guard never prices a position differently
/// from the protocol that liquidates it.
pub fn usd_price(e: &Env, aggregator: &Address, asset: &Address) -> Option<(i128, u32)> {
    let key = PriceKey::Token(asset.clone());
    let q = XoxnoPricesClient::new(e, aggregator).quotes(&soroban_sdk::vec![e, key.clone()]).get(key)?;
    if !q.valid || q.stale || q.deviation || q.final_wad <= 0 {
        return None;
    }
    Some((q.final_wad, soroban_sdk::token::Client::new(e, asset).decimals()))
}

/// `usd_price` for several assets in one aggregator call (each aggregator
/// read is several oracle reads, so batching keeps a guarded action inside
/// the network's CPU limit). Prices in `assets` order; None if any fails.
pub fn usd_prices(e: &Env, aggregator: &Address, assets: &Vec<Address>) -> Option<Vec<(i128, u32)>> {
    let mut keys = Vec::new(e);
    for a in assets.iter() {
        keys.push_back(PriceKey::Token(a));
    }
    let m = XoxnoPricesClient::new(e, aggregator).quotes(&keys);
    let mut out = Vec::new(e);
    for a in assets.iter() {
        let q = m.get(PriceKey::Token(a.clone()))?;
        if !q.valid || q.stale || q.deviation || q.final_wad <= 0 {
            return None;
        }
        out.push_back((q.final_wad, soroban_sdk::token::Client::new(e, &a).decimals()));
    }
    Some(out)
}

/// USD (WAD) of `amount` raw units at a `usd_prices` entry.
pub fn usd_at(px: (i128, u32), amount: i128) -> Option<i128> {
    px.0.checked_mul(amount).map(|v| v / 10i128.pow(px.1))
}

/// USD value (WAD) of `amount` raw units of `asset`.
pub fn usd_value(e: &Env, aggregator: &Address, asset: &Address, amount: i128) -> Option<i128> {
    if amount == 0 {
        return Some(0);
    }
    let (px, dec) = usd_price(e, aggregator, asset)?;
    px.checked_mul(amount).map(|v| v / 10i128.pow(dec))
}

/// Health factor in Seidar's 7-decimal scale (debt-free = None).
pub fn health_7(e: &Env, controller: &Address, account_id: u64) -> Option<i128> {
    let hf = XoxnoClient::new(e, controller).get_health_factor(&account_id);
    if hf == i128::MAX {
        return None;
    }
    Some(hf / 100_000_000_000)
}
