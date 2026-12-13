#![no_std]
//! Seidar Zap: atomic single-transaction swap + action for Stellar Vaults, Pools and Zenex Perps.
//!
//! Supported atomic flows (one wallet signature, revert-all on any failure):
//!   1. `zap_vault_deposit`:
//!      Swap `amount_in` of `token_in` -> `vault_asset` (via generic `SwapCall`), then deposit into:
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
//!      Swap `amount_in` of `token_in` -> `token_out` (via generic `SwapCall`), then call a pool's
//!      add-liquidity entry point (`PoolCall` with pre-authorized `PoolPull` transfers bounded to
//!      what this call brought in), optionally sweeping minted LP shares to `user`. Swap input
//!      and swap output the pool did not pull are refunded to `user`.
//!   4. `zap_pool_withdraw`:
//!      Call a pool's withdraw entry point (`PoolCall`, paying out to the zap), swap `swap_in` of
//!      `swap_token` -> `token_out` (`>= min_out`), sending all `token_out` and the leftover
//!      `swap_token` to `user`.
//!   5. `zap_zenex_open`:
//!      Swap `amount_in` of `token_in` -> Zenex `collateral` (USDC, `>= min_out >= margin + exec_fee_total`),
//!      deliver all received collateral to `user`, and immediately place the Zenex `create_order`
//!      (Market / Limit / Stop) plus optional Take-Profit and Stop-Loss exit orders in the same tx.
//!
//! Security properties:
//!   - No admin, no fees, no upgrade path, no stored state, no DEX baked in.
//!   - Never holds user funds between calls; stray tokens accidentally sent here cannot be drained
//!     by swaps, refunds, or deposits.
//!   - Storage rent: does not extend its own TTL inside user txs; Seidar extends TTL via
//!     `contracts/scripts/extend-ttl.mjs`.

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, vec, Address, Env,
    IntoVal, Symbol, Val, Vec,
};

/// One transfer of the swap's input token that `swap` is authorized to pull from this contract.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Pull {
    pub to: Address,
    pub amount: i128,
}

/// Generic DEX swap call executed by `SeidarZap`: `contract.function(args...)`.
/// Safe because `SeidarZap` pre-authorizes ONLY `pulls` of `token_in` (sum <= `amount`),
/// rejects `contract` equal to either token, the target protocol, or itself, measures output
/// strictly by balance delta, reverts below `min_out`, and refunds unspent input bounded to `amount`.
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
/// Safe because the zap pre-authorizes ONLY `pulls`, each token being the swap's input or
/// output and the per-token total bounded to what this call brought in; the pool contract
/// is distinct from the zap, the user, both tokens and the swap contract.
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
    /// Sentora principal deposit vault: `deposit(depositor, amount: u128, referrer: Option<Address>)`,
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
    /// 0..=2 optional TP/SL exit orders.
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

const ZENEX_KIND_MAX_OPEN: u32 = 2;
const ZENEX_KIND_TP: u32 = 4;
const ZENEX_KIND_SL: u32 = 5;

#[contract]
pub struct SeidarZap;

fn check_deadline(e: &Env, deadline: u64) {
    if e.ledger().timestamp() > deadline {
        panic_with_error!(e, ZapError::Expired);
    }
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

/// Pre-authorize exactly `swap.pulls` of `token_in` (sum <= `amount`), invoke `swap`,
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
        if p.amount <= 0 {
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
                let referrer: Option<Address> = None;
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
    /// (add-liquidity). Swap input and output the pool did not pull are refunded to `user`.
    /// When `share_token` is set, the LP shares minted to the zap are checked against
    /// `min_shares` and swept to `user`. Returns the LP shares swept (0 when unset).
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
        if amount_in <= 0 || min_out <= 0 || min_shares < 0 || pool.pulls.is_empty() {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &token_in, &token_out, &pool.contract, &swap);
        if let Some(s) = &share_token {
            if *s == me || *s == user || *s == token_in || *s == token_out {
                panic_with_error!(&e, ZapError::BadArgs);
            }
        }

        pull_exact_from_user(&e, &user, &me, &token_in, amount_in);
        let (received, unspent) = run_swap(&e, &token_in, amount_in, &token_out, &swap, min_out);

        // Pre-authorize the pool's pulls, bounded per token to what this call brought in.
        let mut pulled_in: i128 = 0;
        let mut pulled_out: i128 = 0;
        let mut auths: Vec<InvokerContractAuthEntry> = Vec::new(&e);
        for p in pool.pulls.iter() {
            if p.amount <= 0 {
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

        let shares_before = share_token
            .as_ref()
            .map(|s| token::Client::new(&e, s).balance(&me))
            .unwrap_or(0);

        e.authorize_as_current_contract(auths);
        e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());

        // Refund everything brought in that the pool did not pull.
        let refund_in = unspent - pulled_in;
        if refund_in > 0 {
            token::Client::new(&e, &token_in).transfer(&me, &user, &refund_in);
        }
        let refund_out = received - pulled_out;
        if refund_out > 0 {
            token::Client::new(&e, &token_out).transfer(&me, &user, &refund_out);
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

    /// Atomically withdraw from `pool` and swap `swap_in` of `swap_token` into `token_out`.
    /// The pool call pays out to the zap; the swap output and any leftover `swap_token`
    /// (surplus or unspent) go to `user`. Returns the `token_out` delivered to `user`.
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
        if swap_in <= 0 || min_out <= 0 {
            panic_with_error!(&e, ZapError::BadArgs);
        }
        check_distinct_swap(&e, &me, &user, &swap_token, &token_out, &pool.contract, &swap);
        if !pool.pulls.is_empty() {
            panic_with_error!(&e, ZapError::BadArgs);
        }

        let swap_client = token::Client::new(&e, &swap_token);
        let before = swap_client.balance(&me);
        e.invoke_contract::<Val>(&pool.contract, &pool.function, pool.args.clone());
        let withdrawn = swap_client
            .balance(&me)
            .checked_sub(before)
            .unwrap_or(0);
        if withdrawn < swap_in {
            panic_with_error!(&e, ZapError::InsufficientWithdrawal);
        }

        let (received, unspent) = run_swap(&e, &swap_token, swap_in, &token_out, &swap, min_out);
        token::Client::new(&e, &token_out).transfer(&me, &user, &received);

        let surplus = withdrawn - swap_in;
        let total_refund = surplus
            .checked_add(unspent)
            .unwrap_or_else(|| panic_with_error!(&e, ZapError::BadArgs));
        if total_refund > 0 {
            swap_client.transfer(&me, &user, &total_refund);
        }
        received
    }

    /// Atomically swap `amount_in` of `token_in` into Zenex `collateral` (USDC) and place a
    /// Zenex open order (Market / Limit / Stop) plus optional TP and SL exit orders.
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
            || (order.kind > 0 && order.trigger_price <= 0)
            || order.exits.len() > 2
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

        // Deliver all received collateral (including positive slippage) to `user` before Zenex
        // pulls `margin + exec_fee` directly from `user`.
        token::Client::new(&e, &collateral).transfer(&me, &user, &received);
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

        received
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod audit_tests;
