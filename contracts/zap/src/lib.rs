#![no_std]
//! Seidar Zap: atomic single-transaction swap + action for Stellar Vaults, Pools and Zenex Perps.
//!
//! Supported atomic flows (one wallet signature, revert-all on any failure):
//!   1. `zap_vault_deposit`:
//!      Swap `amount_in` of `token_in` -> `vault_asset` (via allowlisted `SwapCall`), then deposit into:
//!      - `VaultKind::Erc4626` (Upshift/Gami `earnUSDC`/`earnXLM`, Sentora Evergreen `sentUSDC`):
//!        deposits 100% of dynamic swap output directly to `user` as share receiver.
//!      - `VaultKind::Defindex` (single-asset DeFindex vaults):
//!        deposits 100% of dynamic swap output and transfers all minted vault shares to `user`.
//!      - `VaultKind::SentoraDeposit` (Sentora XLM/USDC/PYUSD principal vaults):
//!        transfers all swap output (`>= min_out`) to `user` and deposits exact `min_out` on
//!        `user`'s behalf (keeping `user`'s signed auth deterministic; positive slippage stays
//!        in `user`'s wallet).
//!   2. `zap_vault_withdraw`:
//!      Withdraw from any supported vault (`Erc4626`, `Defindex`, `SentoraDeposit`) and swap
//!      `swap_in` of `vault_asset` -> `token_out` (`>= min_out`), sending all `token_out` and any
//!      leftover `vault_asset` to `user`.
//!   3. `zap_pool_deposit`:
//!      Swap `amount_in` of `token_in` -> `token_out` (via allowlisted `SwapCall`), then invoke
//!      an allowlisted pool add-liquidity entry point (`PoolCall`):
//!      - Custodial-for-tx mode (`!pool.pulls.is_empty()`): pre-authorizes `PoolPull` transfers
//!        bounded per token to what this call brought in, measures actual balance deltas after the
//!        pool call, refunds all truly unpulled/refunded `token_in` and `token_out` to `user`, and
//!        sweeps minted LP shares (`>= min_shares`) when `share_token` is set.
//!      - User-direct mode (`pool.pulls.is_empty()`, e.g. Aquarius CLMM `deposit_position`):
//!        delivers `received` `token_out` and `unspent` `token_in` to `user` first, verifies
//!        `SeidarZap` does not appear in `pool.args`, and invokes the pool so `user` owns the
//!        position directly.
//!   4. `zap_pool_withdraw`:
//!      Invoke an allowlisted user-direct pool withdraw entry point (`PoolCall` with `pool.pulls`
//!      empty and `SeidarZap` forbidden anywhere in `pool.args`) so ALL withdrawn pool legs land
//!      directly in `user`'s wallet (preventing multi-asset trapping and working natively across
//!      Soroswap, Aquarius Standard/CLMM, Phoenix, Comet, Curve, and Sushi V3). Verifies `user`
//!      gained `>= swap_in` of `swap_token`, pulls exact `swap_in` from `user`, swaps into
//!      `token_out` (`>= min_out`), and returns `received` `token_out` + unspent `swap_token` to `user`.
//!   5. `zap_zenex_open`:
//!      Swap `amount_in` of `token_in` -> Zenex `collateral` (USDC, `>= min_out >= margin + exec_fee_total`),
//!      deliver all received collateral to `user`, place the Zenex `create_order` (Market / Limit / Stop)
//!      plus up to 2 distinct Take-Profit / Stop-Loss exit orders in the same tx, and verify `user`'s
//!      pre-existing collateral balance was never reduced.
//!
//! Security properties:
//!   - No admin, no fees, no upgrade path, no stored state, no DEX baked in.
//!   - Strict function-name allowlists on `SwapCall` and `PoolCall` block Soroban direct-invoker
//!     abuse of SEP-41/SAC token functions (`transfer`, `transfer_from`, `approve`, `burn`, etc.).
//!   - Recursive address scan forbids `SeidarZap` from appearing in user-direct `PoolCall.args`.
//!   - Never holds user funds between calls; balance-delta accounting and post-call stray-balance
//!     invariants protect accidental transfers from being swept or drained.
//!   - Storage rent: does not extend its own TTL inside user txs; Seidar extends TTL via
//!     `contracts/scripts/extend-ttl.mjs`.

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, vec, Address,
    Env, IntoVal, Map, String, Symbol, TryFromVal, Val, Vec,
};

/// One transfer of the swap's input token that `swap` is authorized to pull from this contract.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Pull {
    pub to: Address,
    pub amount: i128,
}

/// Generic DEX swap call executed by `SeidarZap`: `contract.function(args...)`.
/// Safe because `function` is restricted to explicit DEX swap verbs, `SeidarZap` pre-authorizes
/// ONLY `pulls` of `token_in` (sum <= `amount`, `to != me`), rejects `contract` equal to either
/// token, the target protocol, `user`, or itself, measures output strictly by balance delta,
/// reverts below `min_out`, and refunds unspent input bounded to `amount`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SwapCall {
    pub contract: Address,
    pub function: Symbol,
    pub args: Vec<Val>,
    pub pulls: Vec<Pull>,
}

/// One transfer of `token` from the zap to `to`, pre-authorized for a downstream pool call.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PoolPull {
    pub token: Address,
    pub to: Address,
    pub amount: i128,
}

/// Generic downstream pool call executed by `SeidarZap`: `contract.function(args...)`.
/// Safe because `function` is restricted to explicit AMM deposit/withdraw verbs, the pool contract
/// is distinct from `me`, `user`, both tokens, and the swap contract, and either:
///   - pulls are bounded per token to what this call brought in (with post-call balance-delta refunds), or
///   - user-direct mode verifies `me` does not appear anywhere in `args`.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PoolCall {
    pub contract: Address,
    pub function: Symbol,
    pub args: Vec<Val>,
    pub pulls: Vec<PoolPull>,
}

/// Vault contract ABI families supported by `SeidarZap`.
#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum VaultKind {
    /// ERC-4626 share vault: `deposit(assets, receiver, from, operator)`,
    /// `redeem(shares, receiver, owner, operator)`, `withdraw(assets, receiver, owner, operator)`.
    Erc4626 = 0,
    /// Single-asset DeFindex vault: `deposit(amounts_desired, amounts_min, from, invest)`,
    /// `withdraw(shares, min_amounts_out, from)`.
    Defindex = 1,
    /// Sentora principal deposit vault: `deposit(depositor, amount: u128, referral_id: Option<String>)`,
    /// `withdraw(depositor, amount: u128)`.
    SentoraDeposit = 2,
}

/// Optional TP/SL exit order placed atomically alongside a Zenex open order.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct ZenexExit {
    /// 4 = LimitDecrease (TP), 5 = StopDecrease (SL).
    pub kind: u32,
    /// FULL_CLOSE (`i128::MAX`) or partial notional in collateral atomic units.
    pub notional: i128,
    /// 18-decimal trigger price.
    pub trigger_price: i128,
    /// Expiration ledger sequence.
    pub expiration_ledger: u32,
}

/// Parameters for opening a Zenex v4 perpetual order atomically after swapping into collateral.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct ZenexOpen {
    /// Zenex trading contract (e.g. XLM-USD market).
    pub market: Address,
    pub is_long: bool,
    /// 0 = MarketIncrease, 1 = LimitIncrease, 2 = StopIncrease.
    pub kind: u32,
    pub notional: i128,
    pub margin: i128,
    pub trigger_price: i128,
    pub price_bound: i128,
    pub expiration_ledger: u32,
    /// Total keeper execution fee across the main order and any attached exits.
    pub exec_fee_total: i128,
    /// 0..=2 optional TP/SL exit orders (at most one TP and one SL).
    pub exits: Vec<ZenexExit>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ZapError {
    BadArgs = 1,
    Expired = 2,
    InsufficientOutput = 3,
    InsufficientShares = 4,
    InsufficientWithdrawal = 5,
}

const ZENEX_KIND_MARKET: u32 = 0;
const ZENEX_KIND_MAX_OPEN: u32 = 2;
const ZENEX_KIND_TP: u32 = 4;
const ZENEX_KIND_SL: u32 = 5;
const MAX_SCAN_DEPTH: u32 = 4;

#[contract]
pub struct SeidarZap;

fn check_deadline(e: &Env, deadline: u64) {
    if e.ledger().timestamp() > deadline {
        panic_with_error!(e, ZapError::Expired);
    }
}

/// Strict allowlist of DEX / aggregator swap entry points.
/// Blocks Soroban direct-invoker abuse of SEP-41/SAC token methods (`transfer`, `approve`, `burn`,
/// etc.) and vault withdrawal methods on arbitrary third contracts.
fn is_allowed_swap_fn(e: &Env, f: &Symbol) -> bool {
    *f == Symbol::new(e, "swap")
        || *f == Symbol::new(e, "swap_exact_in")
        || *f == Symbol::new(e, "swap_exact_tokens_for_tokens")
        || *f == Symbol::new(e, "swap_chained")
        || *f == Symbol::new(e, "swap_chained_strict_receive")
        || *f == Symbol::new(e, "swap_exact_amount_in")
        || *f == Symbol::new(e, "exchange")
        || *f == Symbol::new(e, "exact_input")
        || *f == Symbol::new(e, "exact_input_single")
}

/// Strict allowlist of AMM add-liquidity entry points across Soroswap, Aquarius (standard + CLMM),
/// Phoenix, Comet, Curve, and Sushi V3.
fn is_allowed_pool_deposit_fn(e: &Env, f: &Symbol) -> bool {
    *f == Symbol::new(e, "add_liquidity")
        || *f == Symbol::new(e, "deposit")
        || *f == Symbol::new(e, "deposit_position")
        || *f == Symbol::new(e, "provide_liquidity")
        || *f == Symbol::new(e, "join_pool")
        || *f == Symbol::new(e, "dep_tokn_amt_in_get_lp_tokns_out")
        || *f == Symbol::new(e, "mint")
}

/// Strict allowlist of AMM remove-liquidity / collect entry points.
fn is_allowed_pool_withdraw_fn(e: &Env, f: &Symbol) -> bool {
    *f == Symbol::new(e, "remove_liquidity")
        || *f == Symbol::new(e, "withdraw")
        || *f == Symbol::new(e, "withdraw_position")
        || *f == Symbol::new(e, "withdraw_liquidity")
        || *f == Symbol::new(e, "exit_pool")
        || *f == Symbol::new(e, "collect")
}

/// Recursively checks whether `needle` appears anywhere inside `val` (flat arg, Vec, or Map/struct).
/// Fail-closed if nesting exceeds `MAX_SCAN_DEPTH`.
fn val_contains_addr(e: &Env, val: Val, needle: &Address, depth: u32) -> bool {
    if let Ok(addr) = Address::try_from_val(e, &val) {
        return addr == *needle;
    }
    if let Ok(vec_val) = Vec::<Val>::try_from_val(e, &val) {
        if depth >= MAX_SCAN_DEPTH {
            return true;
        }
        for item in vec_val.iter() {
            if val_contains_addr(e, item, needle, depth + 1) {
                return true;
            }
        }
        return false;
    }
    if let Ok(map_val) = Map::<Val, Val>::try_from_val(e, &val) {
        if depth >= MAX_SCAN_DEPTH {
            return true;
        }
        for (k, v) in map_val.iter() {
            if val_contains_addr(e, k, needle, depth + 1)
                || val_contains_addr(e, v, needle, depth + 1)
            {
                return true;
            }
        }
        return false;
    }
    false
}

fn args_contain_addr(e: &Env, args: &Vec<Val>, needle: &Address) -> bool {
    for arg in args.iter() {
        if val_contains_addr(e, arg, needle, 0) {
            return true;
        }
    }
    false
}

fn check_distinct_swap(
    e: &Env,
    me: &Address,
    user: &Address,
    token_in: &Address,
    token_out: &Address,
    target: &Address,
    swap: &SwapCall,
) {
    if user == me
        || user == token_in
        || user == token_out
        || user == target
        || user == &swap.contract
        || token_in == token_out
        || target == me
        || target == token_in
        || target == token_out
        || swap.contract == *me
        || swap.contract == *token_in
        || swap.contract == *token_out
        || swap.contract == *target
        || swap.pulls.is_empty()
        || !is_allowed_swap_fn(e, &swap.function)
    {
        panic_with_error!(e, ZapError::BadArgs);
    }
}

/// Pull `amount` of `token` from `user` into `me` and verify exact balance arrival
/// (blocks fee-on-transfer tokens from draining stray contract funds).
fn pull_exact_from_user(e: &Env, user: &Address, me: &Address, token_addr: &Address, amount: i128) {
    let client = token::Client::new(e, token_addr);
    let before = client.balance(me);
    client.transfer(user, me, &amount);
    let after = client.balance(me);
    if after.checked_sub(before) != Some(amount) {
        panic_with_error!(e, ZapError::BadArgs);
    }
}

/// Pre-authorize exactly `swap.pulls` of `token_in` (sum <= `amount`, `to != me`), invoke `swap`,
/// verify `received >= min_out` by balance delta, and return `(received, unspent)` where
/// `0 <= unspent <= amount`.
fn run_swap(
    e: &Env,
    token_in: &Address,
    amount: i128,
    token_out: &Address,
    swap: &SwapCall,
    min_out: i128,
) -> (i128, i128) {
    let me = e.current_contract_address();
    let input = token::Client::new(e, token_in);
    let output = token::Client::new(e, token_out);
    let in_before = input.balance(&me);
    let out_before = output.balance(&me);

    let mut total: i128 = 0;
    let mut auths: Vec<InvokerContractAuthEntry> = Vec::new(e);
    for p in swap.pulls.iter() {
        if p.amount <= 0 || p.to == me {
            panic_with_error!(e, ZapError::BadArgs);
        }
        total = total
            .checked_add(p.amount)
            .unwrap_or_else(|| panic_with_error!(e, ZapError::BadArgs));
        auths.push_back(InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token_in.clone(),
                fn_name: Symbol::new(e, "transfer"),
                args: (me.clone(), p.to.clone(), p.amount).into_val(e),
            },
            sub_invocations: Vec::new(e),
        }));
    }
    if total <= 0 || total > amount {
        panic_with_error!(e, ZapError::BadArgs);
    }

    e.authorize_as_current_contract(auths);
    e.invoke_contract::<Val>(&swap.contract, &swap.function, swap.args.clone());

    let out_after = output.balance(&me);
    let received = out_after
        .checked_sub(out_before)
        .unwrap_or_else(|| panic_with_error!(e, ZapError::InsufficientOutput));
    if received < min_out {
        panic_with_error!(e, ZapError::InsufficientOutput);
    }

    let in_after = input.balance(&me);
    // Ensure the swap never pulled more than `amount` (protects stray contract balances).
    let min_allowed_in = in_before
        .checked_sub(amount)
        .unwrap_or_else(|| panic_with_error!(e, ZapError::BadArgs));
    if in_after < min_allowed_in {
        panic_with_error!(e, ZapError::BadArgs);
    }
    let spent = if in_before > in_after { in_before - in_after } else { 0 };
    let unspent = amount - spent;
    (received, unspent)
}

/// Pre-authorize `token.transfer(me, to, amount)` for a downstream protocol deposit.
fn auth_single_transfer(e: &Env, me: &Address, token_addr: &Address, to: &Address, amount: i128) {
    e.authorize_as_current_contract(vec![
        e,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: token_addr.clone(),
                fn_name: Symbol::new(e, "transfer"),
                args: (me.clone(), to.clone(), amount).into_val(e),
            },
            sub_invocations: Vec::new(e),
        }),
    ]);
}

#[contractimpl]
impl SeidarZap {
    /// Contract interface version for deployment verification.
    pub fn version() -> u32 {
        1
    }

    /// Atomically swap `amount_in` of `token_in` into `vault_asset` and deposit into `vault`.
    /// Returns shares minted (for `Erc4626` / `Defindex`) or principal deposited (`SentoraDeposit`).
    #[allow(clippy::too_many_arguments)]
    pub fn zap_vault_deposit(
        e: Env,
        user: Address,
        vault: Address,
        kind: VaultKind,
        token_in: Address,
        amount_in: i128,
        vault_asset: Address,
        swap: SwapCall,
        min_out: i128,
        min_shares: i128,
        invest: bool,
        deadline: u64,
    ) -> i128 {
        user.require_auth();
        check_deadline(&e, deadline);
        let me = e.current_contract_address();
        if amount_in <= 0 || min_out <= 0 || min_shares <= 0 {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &token_in, &vault_asset, &vault, &swap);

        pull_exact_from_user(&e, &user, &me, &token_in, amount_in);
        let (received, unspent) = run_swap(&e, &token_in, amount_in, &vault_asset, &swap, min_out);
        if unspent > 0 {
            token::Client::new(&e, &token_in).transfer(&me, &user, &unspent);
        }

        let asset_client = token::Client::new(&e, &vault_asset);
        match kind {
            VaultKind::Erc4626 => {
                let share_client = token::Client::new(&e, &vault);
                let asset_before = asset_client.balance(&me);
                let user_shares_before = share_client.balance(&user);

                auth_single_transfer(&e, &me, &vault_asset, &vault, received);
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, "deposit"),
                    (received, user.clone(), me.clone(), me.clone()).into_val(&e),
                );

                let shares_gained = share_client
                    .balance(&user)
                    .checked_sub(user_shares_before)
                    .unwrap_or(0);
                if shares_gained < min_shares {
                    panic_with_error!(&e, ZapError::InsufficientShares);
                }

                // Refund any vault_asset not consumed by the vault, strictly bounded to `received`.
                let asset_after = asset_client.balance(&me);
                let min_allowed = asset_before
                    .checked_sub(received)
                    .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
                if asset_after < min_allowed {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
                let consumed = if asset_before > asset_after { asset_before - asset_after } else { 0 };
                let leftover = received - consumed;
                if leftover > 0 {
                    asset_client.transfer(&me, &user, &leftover);
                }
                shares_gained
            }
            VaultKind::Defindex => {
                let share_client = token::Client::new(&e, &vault);
                let asset_before = asset_client.balance(&me);
                let my_shares_before = share_client.balance(&me);

                auth_single_transfer(&e, &me, &vault_asset, &vault, received);
                let desired: Vec<i128> = vec![&e, received];
                let mins: Vec<i128> = vec![&e, min_out];
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, "deposit"),
                    (desired, mins, me.clone(), invest).into_val(&e),
                );

                let shares_gained = share_client
                    .balance(&me)
                    .checked_sub(my_shares_before)
                    .unwrap_or(0);
                if shares_gained < min_shares {
                    panic_with_error!(&e, ZapError::InsufficientShares);
                }
                if shares_gained > 0 {
                    share_client.transfer(&me, &user, &shares_gained);
                }

                let asset_after = asset_client.balance(&me);
                let min_allowed = asset_before
                    .checked_sub(received)
                    .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
                if asset_after < min_allowed {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
                let consumed = if asset_before > asset_after { asset_before - asset_after } else { 0 };
                let leftover = received - consumed;
                if leftover > 0 {
                    asset_client.transfer(&me, &user, &leftover);
                }
                shares_gained
            }
            VaultKind::SentoraDeposit => {
                if min_out < min_shares {
                    panic_with_error!(&e, ZapError::InsufficientShares);
                }
                let deposit_u128 = u128::try_from(min_out)
                    .unwrap_or_else(|_| panic_with_error!(&e, ZapError::BadArgs));
                // Deliver all received output to `user` first; Sentora pulls exact `min_out`
                // from `user` (deterministic auth) and any positive slippage stays in `user`'s wallet.
                asset_client.transfer(&me, &user, &received);
                let referrer: Option<String> = None;
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, "deposit"),
                    (user.clone(), deposit_u128, referrer).into_val(&e),
                );
                min_out
            }
        }
    }

    /// Atomically withdraw from `vault` and swap `swap_in` of `vault_asset` into `token_out`.
    /// Returns the amount of `token_out` delivered to `user`.
    #[allow(clippy::too_many_arguments)]
    pub fn zap_vault_withdraw(
        e: Env,
        user: Address,
        vault: Address,
        kind: VaultKind,
        vault_asset: Address,
        withdraw_amount: i128,
        is_shares: bool,
        swap_in: i128,
        token_out: Address,
        swap: SwapCall,
        min_out: i128,
        deadline: u64,
    ) -> i128 {
        user.require_auth();
        check_deadline(&e, deadline);
        let me = e.current_contract_address();
        if withdraw_amount <= 0 || swap_in <= 0 || min_out <= 0 {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &vault_asset, &token_out, &vault, &swap);

        let asset_client = token::Client::new(&e, &vault_asset);
        let withdrawn: i128 = match kind {
            VaultKind::Erc4626 => {
                let asset_before = asset_client.balance(&me);
                let fn_name = if is_shares { "redeem" } else { "withdraw" };
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, fn_name),
                    (withdraw_amount, me.clone(), user.clone(), user.clone()).into_val(&e),
                );
                asset_client
                    .balance(&me)
                    .checked_sub(asset_before)
                    .unwrap_or(0)
            }
            VaultKind::Defindex => {
                if !is_shares {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
                pull_exact_from_user(&e, &user, &me, &vault, withdraw_amount);
                let share_client = token::Client::new(&e, &vault);
                let shares_before = share_client.balance(&me);
                let asset_before = asset_client.balance(&me);

                let mins: Vec<i128> = vec![&e, swap_in];
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, "withdraw"),
                    (withdraw_amount, mins, me.clone()).into_val(&e),
                );

                // Refund any unburned shares bounded strictly to `withdraw_amount`.
                let shares_after = share_client.balance(&me);
                let min_shares_left = shares_before
                    .checked_sub(withdraw_amount)
                    .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
                if shares_after < min_shares_left {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
                let burned = if shares_before > shares_after { shares_before - shares_after } else { 0 };
                let shares_left = withdraw_amount - burned;
                if shares_left > 0 {
                    share_client.transfer(&me, &user, &shares_left);
                }

                asset_client
                    .balance(&me)
                    .checked_sub(asset_before)
                    .unwrap_or(0)
            }
            VaultKind::SentoraDeposit => {
                if is_shares || swap_in > withdraw_amount {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
                let amt_u128 = u128::try_from(withdraw_amount)
                    .unwrap_or_else(|_| panic_with_error!(&e, ZapError::BadArgs));
                let user_before = asset_client.balance(&user);
                e.invoke_contract::<Val>(
                    &vault,
                    &Symbol::new(&e, "withdraw"),
                    (user.clone(), amt_u128).into_val(&e),
                );
                let user_gained = asset_client
                    .balance(&user)
                    .checked_sub(user_before)
                    .unwrap_or(0);
                if user_gained < swap_in {
                    panic_with_error!(&e, ZapError::InsufficientWithdrawal);
                }
                pull_exact_from_user(&e, &user, &me, &vault_asset, swap_in);
                swap_in
            }
        };

        if withdrawn < swap_in {
            panic_with_error!(&e, ZapError::InsufficientWithdrawal);
        }

        let (received, unspent) = run_swap(&e, &vault_asset, swap_in, &token_out, &swap, min_out);
        token::Client::new(&e, &token_out).transfer(&me, &user, &received);

        // Refund any vault_asset surplus (`withdrawn - swap_in`) plus unspent swap input to `user`.
        let surplus = withdrawn - swap_in;
        let total_refund = surplus
            .checked_add(unspent)
            .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
        if total_refund > 0 {
            asset_client.transfer(&me, &user, &total_refund);
        }
        received
    }

    /// Atomically swap `amount_in` of `token_in` into `token_out` and deposit into `pool`
    /// (add-liquidity).
    ///
    /// Supports two modes:
    ///   - Custodial-for-tx (`!pool.pulls.is_empty()`): pre-authorizes bounded `PoolPull` transfers
    ///     from the zap, measures actual balance deltas around the pool call, refunds all truly
    ///     unspent/refunded `token_in` and `token_out` to `user`, and sweeps LP shares when
    ///     `share_token` is set.
    ///   - User-direct (`pool.pulls.is_empty()`, e.g. Aquarius CLMM `deposit_position`): delivers
    ///     swapped `token_out` and unspent `token_in` directly to `user` before invoking `pool`
    ///     with `user` as position owner (`me` is forbidden anywhere in `pool.args`).
    #[allow(clippy::too_many_arguments)]
    pub fn zap_pool_deposit(
        e: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        token_out: Address,
        swap: SwapCall,
        min_out: i128,
        pool: PoolCall,
        share_token: Option<Address>,
        min_shares: i128,
        deadline: u64,
    ) -> i128 {
        user.require_auth();
        check_deadline(&e, deadline);
        let me = e.current_contract_address();
        if amount_in <= 0 || min_out <= 0 || !is_allowed_pool_deposit_fn(&e, &pool.function) {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &token_in, &token_out, &pool.contract, &swap);

        // Enforce strict share_token / min_shares pairing (prevents 0-share loss and ignored min_shares).
        match &share_token {
            Some(s) => {
                if min_shares <= 0
                    || pool.pulls.is_empty()
                    || *s == me
                    || *s == user
                    || *s == token_in
                    || *s == token_out
                    || *s == swap.contract
                {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
            }
            None => {
                if min_shares != 0 {
                    panic_with_error!(&e, ZapError::BadArgs);
                }
            }
        }

        // User-direct mode (e.g. Aquarius CLMM deposit_position): deliver funds to user first so
        // `user` owns the position directly and `me` can never be impersonated inside `pool.args`.
        if pool.pulls.is_empty() {
            if args_contain_addr(&e, &pool.args, &me) {
                panic_with_error!(&e, ZapError::BadArgs);
            }
            pull_exact_from_user(&e, &user, &me, &token_in, amount_in);
            let (received, unspent) = run_swap(&e, &token_in, amount_in, &token_out, &swap, min_out);
            token::Client::new(&e, &token_out).transfer(&me, &user, &received);
            if unspent > 0 {
                token::Client::new(&e, &token_in).transfer(&me, &user, &unspent);
            }
            e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());
            return 0;
        }

        pull_exact_from_user(&e, &user, &me, &token_in, amount_in);
        let (received, unspent) = run_swap(&e, &token_in, amount_in, &token_out, &swap, min_out);

        // Pre-authorize the pool's pulls, bounded per token to what this call brought in.
        let mut pulled_in: i128 = 0;
        let mut pulled_out: i128 = 0;
        let mut auths: Vec<InvokerContractAuthEntry> = Vec::new(&e);
        for p in pool.pulls.iter() {
            if p.amount <= 0 || p.to == me {
                panic_with_error!(&e, ZapError::BadArgs);
            }
            if p.token == token_in {
                pulled_in = pulled_in
                    .checked_add(p.amount)
                    .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
            } else if p.token == token_out {
                pulled_out = pulled_out
                    .checked_add(p.amount)
                    .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
            } else {
                panic_with_error!(&e, ZapError::BadArgs);
            }
            auths.push_back(InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: p.token.clone(),
                    fn_name: Symbol::new(&e, "transfer"),
                    args: (me.clone(), p.to.clone(), p.amount).into_val(&e),
                },
                sub_invocations: Vec::new(&e),
            }));
        }
        if pulled_in > unspent || pulled_out > received {
            panic_with_error!(&e, ZapError::BadArgs);
        }

        let in_client = token::Client::new(&e, &token_in);
        let out_client = token::Client::new(&e, &token_out);
        let in_before = in_client.balance(&me);
        let out_before = out_client.balance(&me);
        let shares_before = share_token
            .as_ref()
            .map(|s| token::Client::new(&e, s).balance(&me))
            .unwrap_or(0);

        e.authorize_as_current_contract(auths);
        e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());

        // Measure actual consumption by balance delta (prevents trapping unpulled/refunded tokens
        // AND enforces the stray-balance protection invariant).
        let in_after = in_client.balance(&me);
        let out_after = out_client.balance(&me);
        let min_in_left = in_before
            .checked_sub(pulled_in)
            .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
        let min_out_left = out_before
            .checked_sub(pulled_out)
            .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
        if in_after < min_in_left || out_after < min_out_left {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        let actual_in = if in_before > in_after { in_before - in_after } else { 0 };
        let actual_out = if out_before > out_after { out_before - out_after } else { 0 };

        let refund_in = unspent - actual_in;
        if refund_in > 0 {
            in_client.transfer(&me, &user, &refund_in);
        }
        let refund_out = received - actual_out;
        if refund_out > 0 {
            out_client.transfer(&me, &user, &refund_out);
        }

        if let Some(s) = &share_token {
            let share_client = token::Client::new(&e, s);
            let gained = share_client.balance(&me).checked_sub(shares_before).unwrap_or(0);
            if gained < min_shares {
                panic_with_error!(&e, ZapError::InsufficientShares);
            }
            if gained > 0 {
                share_client.transfer(&me, &user, &gained);
            }
            gained
        } else {
            0
        }
    }

    /// Atomically withdraw from `pool` directly to `user` and swap `swap_in` of `swap_token`
    /// into `token_out`.
    ///
    /// Because the pool call runs user-direct (`me` forbidden anywhere in `pool.args`), ALL
    /// withdrawn pool assets (second token, fees, rewards, surplus `swap_token`) stay safely in
    /// `user`'s wallet and works across every Stellar DEX (Soroswap, Aquarius Standard/CLMM,
    /// Phoenix, Comet, Curve, Sushi V3). Returns the `token_out` delivered from the swap to `user`.
    pub fn zap_pool_withdraw(
        e: Env,
        user: Address,
        pool: PoolCall,
        swap_token: Address,
        swap_in: i128,
        token_out: Address,
        swap: SwapCall,
        min_out: i128,
        deadline: u64,
    ) -> i128 {
        user.require_auth();
        check_deadline(&e, deadline);
        let me = e.current_contract_address();
        if swap_in <= 0
            || min_out <= 0
            || !pool.pulls.is_empty()
            || !is_allowed_pool_withdraw_fn(&e, &pool.function)
            || args_contain_addr(&e, &pool.args, &me)
        {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &swap_token, &token_out, &pool.contract, &swap);

        let swap_client = token::Client::new(&e, &swap_token);
        let user_before = swap_client.balance(&user);
        e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());
        let user_gained = swap_client
            .balance(&user)
            .checked_sub(user_before)
            .unwrap_or(0);
        if user_gained < swap_in {
            panic_with_error!(&e, ZapError::InsufficientWithdrawal);
        }

        pull_exact_from_user(&e, &user, &me, &swap_token, swap_in);
        let (received, unspent) = run_swap(&e, &swap_token, swap_in, &token_out, &swap, min_out);
        token::Client::new(&e, &token_out).transfer(&me, &user, &received);
        if unspent > 0 {
            swap_client.transfer(&me, &user, &unspent);
        }
        received
    }

    /// Atomically swap `amount_in` of `token_in` into Zenex `collateral` (USDC) and place a
    /// Zenex open order (Market / Limit / Stop) plus optional TP and SL exit orders.
    /// Guarantees `user`'s pre-existing collateral balance is never reduced.
    /// Returns the total collateral received from the swap.
    #[allow(clippy::too_many_arguments)]
    pub fn zap_zenex_open(
        e: Env,
        user: Address,
        token_in: Address,
        amount_in: i128,
        collateral: Address,
        swap: SwapCall,
        min_out: i128,
        order: ZenexOpen,
        deadline: u64,
    ) -> i128 {
        user.require_auth();
        check_deadline(&e, deadline);
        let me = e.current_contract_address();

        if amount_in <= 0
            || min_out <= 0
            || order.kind > ZENEX_KIND_MAX_OPEN
            || order.margin <= 0
            || order.notional <= 0
            || order.exec_fee_total < 0
            || order.price_bound < 0
            || (order.kind == ZENEX_KIND_MARKET && (order.price_bound <= 0 || order.trigger_price != 0))
            || (order.kind > ZENEX_KIND_MARKET && order.trigger_price <= 0)
            || order.exits.len() > 2
        {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        if order.exits.len() == 2
            && order.exits.get(0).unwrap().kind == order.exits.get(1).unwrap().kind
        {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        let required_collateral = order
            .margin
            .checked_add(order.exec_fee_total)
            .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
        if min_out < required_collateral {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        let cur_ledger = e.ledger().sequence();
        if order.expiration_ledger < cur_ledger {
            panic_with_error!(&e, ZapError::Expired);
        }
        for exit in order.exits.iter() {
            if (exit.kind != ZENEX_KIND_TP && exit.kind != ZENEX_KIND_SL)
                || exit.notional <= 0
                || exit.trigger_price <= 0
            {
                panic_with_error!(&e, ZapError::BadArgs);
            }
            if exit.expiration_ledger < cur_ledger {
                panic_with_error!(&e, ZapError::Expired);
            }
        }
        check_distinct_swap(&e, &me, &user, &token_in, &collateral, &order.market, &swap);

        pull_exact_from_user(&e, &user, &me, &token_in, amount_in);
        let (received, unspent) = run_swap(&e, &token_in, amount_in, &collateral, &swap, min_out);

        let col_client = token::Client::new(&e, &collateral);
        let user_col_before = col_client.balance(&user);

        // Deliver all received collateral (including positive slippage) to `user` before Zenex
        // pulls `margin + exec_fee` directly from `user`.
        col_client.transfer(&me, &user, &received);
        if unspent > 0 {
            token::Client::new(&e, &token_in).transfer(&me, &user, &unspent);
        }

        let create_sym = Symbol::new(&e, "create_order");
        e.invoke_contract::<Val>(
            &order.market,
            &create_sym,
            (
                user.clone(),
                order.is_long,
                order.kind,
                order.notional,
                order.margin,
                order.trigger_price,
                order.price_bound,
                order.expiration_ledger,
            )
                .into_val(&e),
        );

        for exit in order.exits.iter() {
            e.invoke_contract::<Val>(
                &order.market,
                &create_sym,
                (
                    user.clone(),
                    order.is_long,
                    exit.kind,
                    exit.notional,
                    0i128,
                    exit.trigger_price,
                    0i128,
                    exit.expiration_ledger,
                )
                    .into_val(&e),
            );
        }

        // Ensure the swap fully funded margin + all keeper fees (never dips into pre-existing user USDC).
        if col_client.balance(&user) < user_col_before {
            panic_with_error!(&e, ZapError::InsufficientOutput);
        }

        received
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod audit_tests;
