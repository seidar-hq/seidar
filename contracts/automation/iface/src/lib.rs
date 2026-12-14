#![no_std]
//! Blend v2 pool + SEP-40 oracle bindings, field-for-field from
//! blend-capital/blend-contracts-v2 (pool/src/storage.rs, pool/src/pool/*.rs)
//! and the sep-40-oracle crate, the Soroswap aggregator and Aqua pool
//! interfaces, plus the shared swap / fee helpers and an on-chain position
//! read that mirrors Blend's own `PositionData::calculate_from_positions` +
//! `as_health_factor`. Shared by the Seidar automation contracts (guard,
//! strategy, receiver, router); the leverage contract has its own copy
//! (contracts/iface) so its audited WASM never changes with this one.

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contractclient, contracttype, token, vec, Address, BytesN, Env, IntoVal, Map, MuxedAddress, Symbol, Vec, U256,
};

pub mod xoxno;

/// Soroban instance / persistent TTL bump window (~29d threshold, ~30d extend).
pub const TTL_THRESHOLD: u32 = 17_280 * 29;
pub const TTL_EXTEND: u32 = 17_280 * 30;

/// Supported LP DEX identifiers for `Action::LpExit` (`GuardParams.lp_dex`).
/// 0..=4 are fungible-share AMMs; 5..=6 are concentrated-liquidity (CLMM) venues.
pub const LP_DEX_AQUA: u32 = 0;
pub const LP_DEX_SOROSWAP: u32 = 1;
pub const LP_DEX_PHOENIX: u32 = 2;
pub const LP_DEX_COMET: u32 = 3;
pub const LP_DEX_CURVE: u32 = 4;
pub const LP_DEX_AQUA_CLMM: u32 = 5;
pub const LP_DEX_SUSHI_V3: u32 = 6;
pub const LP_DEX_MAX: u32 = LP_DEX_SUSHI_V3;

/// Uniswap v3 / Aqua CLMM tick bounds.
pub const CLMM_MIN_TICK: i32 = -887_272;
pub const CLMM_MAX_TICK: i32 = 887_272;

/// Blend v2 RequestType values (pool/src/pool/actions.rs).
pub const REQ_SUPPLY: u32 = 0;
pub const REQ_WITHDRAW: u32 = 1;
pub const REQ_SUPPLY_COLLATERAL: u32 = 2;
pub const REQ_WITHDRAW_COLLATERAL: u32 = 3;
pub const REQ_BORROW: u32 = 4;
pub const REQ_REPAY: u32 = 5;

pub const SCALAR_7: i128 = 10_000_000;
pub const SCALAR_12: i128 = 1_000_000_000_000;

/// Largest flash-cancel margin the guard accepts (see flash_dust).
pub const MAX_FLASH_DUST: i128 = 1_000;

/// Health of a debt-free position.
pub const HF_NONE: i128 = i128::MAX;

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Request {
    pub request_type: u32,
    pub address: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct FlashLoan {
    pub contract: Address,
    pub asset: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Positions {
    pub liabilities: Map<u32, i128>,
    pub collateral: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PoolConfig {
    pub oracle: Address,
    pub min_collateral: i128,
    pub bstop_rate: u32,
    pub status: u32,
    pub max_positions: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct ReserveConfig {
    pub index: u32,
    pub decimals: u32,
    pub c_factor: u32,
    pub l_factor: u32,
    pub util: u32,
    pub max_util: u32,
    pub r_base: u32,
    pub r_one: u32,
    pub r_two: u32,
    pub r_three: u32,
    pub reactivity: u32,
    pub supply_cap: i128,
    pub enabled: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct ReserveData {
    pub d_rate: i128,
    pub b_rate: i128,
    pub ir_mod: i128,
    pub b_supply: i128,
    pub d_supply: i128,
    pub backstop_credit: i128,
    pub last_time: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Reserve {
    pub asset: Address,
    pub config: ReserveConfig,
    pub data: ReserveData,
    pub scalar: i128,
}

#[contractclient(name = "BlendPoolClient")]
pub trait BlendPool {
    fn get_config(e: Env) -> PoolConfig;
    fn get_reserve_list(e: Env) -> Vec<Address>;
    fn get_reserve(e: Env, asset: Address) -> Reserve;
    fn get_positions(e: Env, address: Address) -> Positions;
    fn submit(e: Env, from: Address, spender: Address, to: Address, requests: Vec<Request>) -> Positions;
    fn flash_loan(e: Env, from: Address, flash_loan: FlashLoan, requests: Vec<Request>) -> Positions;
}

/// SEP-40 asset key.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
pub trait PriceFeed {
    fn base(e: Env) -> Asset;
    fn decimals(e: Env) -> u32;
    fn lastprice(e: Env, asset: Asset) -> Option<PriceData>;
}

/// Aqua AMM pool (constant product / stable), from the mainnet contract's
/// interface. Amounts are u128 in pool token order (`get_tokens`); LP shares
/// are a separate token (`share_id`) the pool mints and burns.
#[contractclient(name = "AquaPoolClient")]
pub trait AquaPool {
    fn share_id(e: Env) -> Address;
    fn get_tokens(e: Env) -> Vec<Address>;
    fn get_reserves(e: Env) -> Vec<u128>;
    fn get_total_shares(e: Env) -> u128;
    fn claim(e: Env, user: Address) -> u128;
    fn deposit(e: Env, user: Address, desired_amounts: Vec<u128>, min_shares: u128) -> (Vec<u128>, u128);
    fn withdraw(e: Env, user: Address, share_amount: u128, min_amounts: Vec<u128>) -> Vec<u128>;
}

/// Soroswap pair contract (mainnet `CAM7DY53...OOABP`): LP shares are the pair
/// itself; exiting transfers shares to the pair and calls `withdraw(to)`.
#[contractclient(name = "SoroswapPairClient")]
pub trait SoroswapPair {
    fn token_0(e: Env) -> Address;
    fn token_1(e: Env) -> Address;
    fn get_reserves(e: Env) -> (i128, i128);
    fn total_supply(e: Env) -> i128;
    fn withdraw(e: Env, to: Address) -> (i128, i128);
}

/// Phoenix pool structs + withdraw ABI (mainnet `CBHCRSVX...BIZX`).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PhoenixAsset {
    pub address: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PhoenixPoolResponse {
    pub asset_a: PhoenixAsset,
    pub asset_b: PhoenixAsset,
    pub asset_lp_share: PhoenixAsset,
    pub stake_address: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PhoenixAutoUnstakeInfo {
    pub stake_amount: i128,
    pub stake_timestamp: u64,
}

#[contractclient(name = "PhoenixPoolClient")]
pub trait PhoenixPool {
    fn query_pool_info(e: Env) -> PhoenixPoolResponse;
    fn withdraw_liquidity(
        e: Env,
        sender: Address,
        share_amount: i128,
        min_a: i128,
        min_b: i128,
        deadline: Option<u64>,
        auto_unstake: Option<PhoenixAutoUnstakeInfo>,
    ) -> (i128, i128);
}

/// Comet weighted pool (mainnet `CAS3FL6T...VEAM`): LP shares are the pool
/// itself; `exit_pool` burns `user`'s LP balance directly.
#[contractclient(name = "CometPoolClient")]
pub trait CometPool {
    fn get_tokens(e: Env) -> Vec<Address>;
    fn get_balance(e: Env, token: Address) -> i128;
    fn get_total_supply(e: Env) -> i128;
    fn exit_pool(e: Env, pool_amount_in: i128, min_amounts_out: Vec<i128>, user: Address);
}

/// Curve StableSwap pool on Stellar (mainnet `CDBO7EYI...5NJQ`): LP shares
/// are the pool itself; `remove_liquidity` burns `caller`'s LP balance and
/// sends coins to `receiver`.
#[contractclient(name = "CurvePoolClient")]
pub trait CurvePool {
    fn coins(e: Env, i: u32) -> Address;
    fn get_balances(e: Env) -> Vec<i128>;
    fn total_supply(e: Env) -> i128;
    fn remove_liquidity(
        e: Env,
        caller: Address,
        burn_amount: i128,
        min_amounts: Vec<i128>,
        receiver: MuxedAddress,
        claim_admin_fees: bool,
    ) -> Vec<i128>;
}

/// Aqua concentrated-liquidity pool (mainnet `CBIDXEOP...G3CW`): positions are
/// keyed on the pool by `(owner, tick_lower, tick_upper)`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct AquaClPositionData {
    pub fee_growth_inside_0_last_x128: U256,
    pub fee_growth_inside_1_last_x128: U256,
    pub liquidity: u128,
    pub tokens_owed_0: u128,
    pub tokens_owed_1: u128,
}

#[contractclient(name = "AquaClPoolClient")]
pub trait AquaClPool {
    fn get_tokens(e: Env) -> Vec<Address>;
    fn get_position(e: Env, recipient: Address, tick_lower: i32, tick_upper: i32) -> AquaClPositionData;
    fn estimate_withdraw_position(e: Env, owner: Address, tick_lower: i32, tick_upper: i32, amount: u128) -> Vec<u128>;
    fn get_position_fees(e: Env, owner: Address, tick_lower: i32, tick_upper: i32) -> Vec<u128>;
    fn withdraw_position(
        e: Env,
        owner: Address,
        tick_lower: i32,
        tick_upper: i32,
        amount: u128,
        min_amounts: Vec<u128>,
    ) -> Vec<u128>;
    fn claim_position_fees(e: Env, owner: Address, tick_lower: i32, tick_upper: i32) -> Vec<u128>;
}

/// Sushi V3 concentrated-liquidity interfaces (mainnet PositionManager
/// `CARTUL5A...UQZ4`, Factory `CD3KRK...GLYF`, Pool `CCR2CH...H2MQ`).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SushiSlot0 {
    pub sqrt_price_x96: U256,
    pub tick: i32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SushiPositionInfo {
    pub fee: u32,
    pub fee_growth_inside0_last_x128: U256,
    pub fee_growth_inside1_last_x128: U256,
    pub liquidity: u128,
    pub nonce: u64,
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub token0: Address,
    pub token1: Address,
    pub token_id: u32,
    pub tokens_owed0: u128,
    pub tokens_owed1: u128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SushiDecreaseLiquidityParams {
    pub amount0_min: u128,
    pub amount1_min: u128,
    pub deadline: u64,
    pub liquidity: u128,
    pub operator: Address,
    pub token_id: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SushiCollectParams {
    pub amount0_max: u128,
    pub amount1_max: u128,
    pub operator: Address,
    pub recipient: Address,
    pub token_id: u32,
}

#[contractclient(name = "SushiFactoryClient")]
pub trait SushiFactory {
    fn get_pool(e: Env, token_a: Address, token_b: Address, fee: u32) -> Option<Address>;
}

#[contractclient(name = "SushiPoolClient")]
pub trait SushiPool {
    fn slot0(e: Env) -> SushiSlot0;
}

#[contractclient(name = "SushiPositionManagerClient")]
pub trait SushiPositionManager {
    fn owner_of(e: Env, token_id: u32) -> Address;
    fn get_factory(e: Env) -> Address;
    fn get_position_with_fees(e: Env, token_id: u32) -> SushiPositionInfo;
    fn position_principal(e: Env, token_id: u32, sqrt_price_x96: U256) -> (u128, u128);
    fn position_total(e: Env, token_id: u32, sqrt_price_x96: U256) -> (u128, u128);
    fn decrease_liquidity(e: Env, params: SushiDecreaseLiquidityParams) -> (u128, u128);
    fn collect(e: Env, params: SushiCollectParams) -> (u128, u128);
}

// Soroswap aggregator route types, field-for-field from the mainnet
// contract's interface (CARVQXFP…DDC4, `stellar contract info interface`).
// A route splits the input across several hop chains; the keeper takes a
// fresh one from the Soroswap API for every attempt.

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SoroswapHop {
    pub pair: Address,
    pub token_in: Address,
    pub token_out: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct AquaHop {
    /// (sorted pool tokens, pool hash, token out) per step.
    pub steps: Vec<(Vec<Address>, BytesN<32>, Address)>,
    pub token_in: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SushiHop {
    pub pool: Address,
    pub token_in: Address,
    pub token_out: Address,
    pub zero_for_one: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PhoenixHop {
    pub pool: Address,
    pub token_in: Address,
    pub token_out: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CometHop {
    pub pool: Address,
    pub token_in: Address,
    pub token_out: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum Hop {
    Soroswap(SoroswapHop),
    Aqua(AquaHop),
    Sushi(SushiHop),
    Phoenix(PhoenixHop),
    Comet(CometHop),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Route {
    pub amount_in: i128,
    pub hops: Vec<Hop>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Partner {
    pub bps: u32,
    pub id: Symbol,
}

#[contractclient(name = "AggregatorClient")]
pub trait Aggregator {
    #[allow(clippy::too_many_arguments)]
    fn swap_exact_in(
        e: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        token_out: Address,
        min_out: i128,
        routes: Vec<Route>,
        partner: Option<Partner>,
    ) -> i128;
}

/// Sell `amount` of `token_in` held by the current contract on the
/// aggregator along `routes`. Returns (output received, input left unspent),
/// both measured by balance: the aggregator's return value is never trusted.
///
/// The aggregator pulls the whole input from the caller once —
/// token_in.transfer(caller, aggregator, amount_in) — whatever the route
/// (checked by simulating Soroswap, Aqua and split routes on mainnet), so
/// exactly that one transfer is pre-authorized; any other pull fails the
/// transaction. The aggregator may not be either token: a contract the
/// caller invokes directly is authorized as the caller without any
/// pre-authorization (Soroban's direct-invoker rule), so a "swap" that is a
/// call on the token itself would skip that limit.
#[allow(clippy::too_many_arguments)]
pub fn aggregator_swap(
    e: &Env,
    aggregator: &Address,
    token_in: &Address,
    amount: i128,
    token_out: &Address,
    min_out: i128,
    routes: &Vec<Route>,
) -> Option<(i128, i128)> {
    if aggregator == token_in || aggregator == token_out || token_in == token_out || amount <= 0 {
        return None;
    }
    let me = e.current_contract_address();
    let input = token::Client::new(e, token_in);
    let output = token::Client::new(e, token_out);
    let in_before = input.balance(&me);
    let out_before = output.balance(&me);
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token_in.clone(),
                fn_name: Symbol::new(e, "transfer"),
                args: (me.clone(), aggregator.clone(), amount).into_val(e),
            },
            sub_invocations: Vec::new(e),
        }),
    ]);
    // (authorize_as_current_contract covers the very next call only.)
    AggregatorClient::new(e, aggregator).swap_exact_in(&me, token_in, &amount, token_out, &min_out, routes, &None);
    let out = output.balance(&me) - out_before;
    let spent = in_before - input.balance(&me);
    Some((out, amount - spent))
}

/// Largest Seidar service fee any contract will charge (1%).
pub const MAX_FEE_BPS: u32 = 100;

/// The outcome of `swap_with_fee`.
pub struct Swapped {
    /// Output left with the current contract after the fee.
    pub net: i128,
    pub fee: i128,
    /// Input the aggregator did not take (0 on the real aggregator).
    pub unspent: i128,
}

/// `aggregator_swap`, then Seidar's service fee: `fee_bps` of the output
/// goes to `fee_to` (kept in place when that is the current contract).
/// `min_net` is the minimum after the fee; callers still check the net they
/// rely on. None when the swap arguments are refused (see aggregator_swap).
#[allow(clippy::too_many_arguments)]
pub fn swap_with_fee(
    e: &Env,
    aggregator: &Address,
    token_in: &Address,
    amount: i128,
    token_out: &Address,
    min_net: i128,
    routes: &Vec<Route>,
    fee_bps: u32,
    fee_to: &Address,
) -> Option<Swapped> {
    let fee_bps = fee_bps.min(MAX_FEE_BPS) as i128;
    // The aggregator refuses a zero minimum (InvalidAmount).
    let gross_min = (min_net.checked_mul(10_000)? / (10_000 - fee_bps)).max(1);
    let (out, unspent) = aggregator_swap(e, aggregator, token_in, amount, token_out, gross_min, routes)?;
    let fee = out.checked_mul(fee_bps)? / 10_000;
    let me = e.current_contract_address();
    if fee > 0 && fee_to != &me {
        token::Client::new(e, token_out).transfer(&me, fee_to, &fee);
    }
    Some(Swapped { net: out - fee, fee, unspent })
}

/// Price of `asset` in oracle base units (oracle decimals), failing closed
/// on missing, non-positive, future-dated or stale prints.
pub fn price(e: &Env, oracle: &Address, asset: &Address, max_age: u64) -> Option<i128> {
    let p = OracleClient::new(e, oracle).lastprice(&Asset::Stellar(asset.clone()))?;
    let now = e.ledger().timestamp();
    if p.price <= 0 || p.timestamp > now || now - p.timestamp > max_age {
        return None;
    }
    Some(p.price)
}

/// Like `price`, but the oracle's own base asset (USDC on Reflector's
/// Stellar feed, which never prints it) is worth exactly one unit.
pub fn price_or_base(e: &Env, oracle: &Address, asset: &Address, max_age: u64) -> Option<i128> {
    if let Some(p) = price(e, oracle, asset, max_age) {
        return Some(p);
    }
    let o = OracleClient::new(e, oracle);
    if o.base() == Asset::Stellar(asset.clone()) {
        return Some(10i128.pow(o.decimals()));
    }
    None
}

/// One read of an account's Blend position, priced by the pool oracle.
pub struct PositionRead {
    pub oracle: Address,
    /// Underlying collateral per asset (rounded down, like Blend).
    pub colls: Map<Address, i128>,
    /// Underlying liabilities per asset (rounded up, like Blend).
    pub debts: Map<Address, i128>,
    /// Health factor, 7 decimals (1.0 = 10_000_000), computed exactly like
    /// Blend: effective collateral (b_rate x c_factor) over effective
    /// liabilities (d_rate / l_factor). HF_NONE without liabilities.
    pub health: i128,
    /// False when a leg's price is missing or older than `max_age` (health
    /// is then meaningless: callers fail closed).
    pub priced: bool,
}

/// Read `account`'s position in `pool` (see PositionRead).
pub fn read_position(e: &Env, pool: &Address, account: &Address, max_age: u64) -> Option<PositionRead> {
    let client = BlendPoolClient::new(e, pool);
    let positions = client.get_positions(account);
    let oracle = client.get_config().oracle;
    let list = client.get_reserve_list();
    let mut colls: Map<Address, i128> = Map::new(e);
    let mut debts: Map<Address, i128> = Map::new(e);
    let mut coll_base: i128 = 0;
    let mut liab_base: i128 = 0;
    let mut priced = true;
    for (idx, b_tokens) in positions.collateral.iter() {
        if b_tokens <= 0 {
            continue;
        }
        let asset = list.get(idx)?;
        let r = client.get_reserve(&asset);
        let underlying = b_tokens.checked_mul(r.data.b_rate)? / SCALAR_12;
        colls.set(asset.clone(), underlying);
        match price(e, &oracle, &asset, max_age) {
            Some(px) => {
                let effective = underlying.checked_mul(r.config.c_factor as i128)? / SCALAR_7;
                coll_base = coll_base.checked_add(px.checked_mul(effective)? / r.scalar)?;
            }
            None => priced = false,
        }
    }
    for (idx, d_tokens) in positions.liabilities.iter() {
        if d_tokens <= 0 {
            continue;
        }
        let asset = list.get(idx)?;
        let r = client.get_reserve(&asset);
        // Ceil, like Blend's liability side.
        let underlying = (d_tokens.checked_mul(r.data.d_rate)? + SCALAR_12 - 1) / SCALAR_12;
        debts.set(asset.clone(), underlying);
        let l = r.config.l_factor as i128;
        match price(e, &oracle, &asset, max_age) {
            Some(px) if l > 0 => {
                let effective = (underlying.checked_mul(SCALAR_7)? + l - 1) / l;
                liab_base = liab_base.checked_add((px.checked_mul(effective)? + r.scalar - 1) / r.scalar)?;
            }
            _ => priced = false,
        }
    }
    let health = if debts.is_empty() {
        HF_NONE
    } else if liab_base > 0 {
        coll_base.checked_mul(SCALAR_7)? / liab_base
    } else {
        priced = false;
        HF_NONE
    };
    Some(PositionRead { oracle, colls, debts, health, priced })
}

/// Health factor of `account` in `pool`, 7 decimals: HF_NONE without debt,
/// None when a needed price is missing/stale (callers fail closed).
pub fn health_factor(e: &Env, pool: &Address, account: &Address, max_age: u64) -> Option<i128> {
    let r = read_position(e, pool, account, max_age)?;
    if !r.priced {
        return None;
    }
    Some(r.health)
}

/// One staged flash-loan swap, shared by seidar-strategy (stages it) and
/// seidar-automation-receiver (executes it inside Blend's `exec_op` callback):
/// swap the flashed `amount` of `flash_asset` into `out_asset` on the
/// aggregator along `routes`, send all output to `account`, then let `pool`
/// pull `approve_amount` of it from the account (repay or supply).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Staged {
    pub account: Address,
    pub pool: Address,
    pub aggregator: Address,
    pub flash_asset: Address,
    pub amount: i128,
    pub out_asset: Address,
    pub routes: Vec<Route>,
    pub min_out: i128,
    pub approve_amount: i128,
    pub deadline: u64,
    /// Allowance expiry ledger, fixed when the tx is signed: the account's
    /// auth covers approve(.., expiry) verbatim, so it cannot be derived
    /// from the execution ledger.
    pub approve_expiry: u32,
    /// Seidar's service fee on the swap output (the strategy's own,
    /// fixed at its deployment) and where it goes.
    pub fee_bps: u32,
    pub fee_to: Address,
}

#[contractclient(name = "FlashReceiverClient")]
pub trait FlashReceiver {
    fn stage(e: Env, op: Staged);
    /// True while a staged op has not been run (a pool that never called exec_op).
    fn pending(e: Env) -> bool;
}

/// Extra amount withdrawn and repaid to cancel a flash leg of `asset`.
/// Blend mints the flash liability in d-tokens rounded up and burns a repay
/// rounded down, so repaying exactly the flashed amount can leave one
/// d-token of debt (fatal for a full close, untidy elsewhere). One d-token
/// is worth d_rate / 1e12 stroops (1.0001 on mainnet XLM today, 3.1 on
/// testnet), so withdraw + repay flash + this margin: transfers net to zero,
/// Blend caps the repay at what is owed, and nothing is left behind.
pub fn flash_dust(e: &Env, pool: &Address, asset: &Address) -> i128 {
    BlendPoolClient::new(e, pool).get_reserve(asset).data.d_rate / SCALAR_12 + 2
}
