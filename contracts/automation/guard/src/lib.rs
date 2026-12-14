#![no_std]
//! Seidar guard — an OpenZeppelin `Policy` that bounds what the Seidar keeper
//! can do with a user's smart account. Each keeper rule the owner installs
//! (OZ `add_context_rule`, signer = keeper) carries one `GuardParams`: WHAT
//! the keeper may do (`action`), WHEN (`trigger`) and within which limits.
//! Every authorized context must pass `enforce` or the transaction fails.
//! See contracts/automation/SECURITY.md for the threat model and
//! contracts/AUDIT.md for the findings this version fixes.
//!
//! Three rules hold for every action:
//!   1. The rule's signers must all have signed. OZ hands signer checks for
//!      a rule with policies to the policies, so the guard does it (a keeper
//!      rule must never run without the keeper's signature).
//!   2. Only the rule's pinned strategy can arm an action (`arm*` require its
//!      contract auth), and the strategy always settles in the same call:
//!      enforce refuses anything that was not armed for this rule, this
//!      ledger, and settle (strategy only) checks the outcome.
//!   3. Pools, swap venues and flash receivers come from the rule or the
//!      strategy, never from the keeper's arguments.
//!   4. What is sold / bought can be pinned per rule (`sell` / `buy`; a
//!      Switch's source is always pinned), and Repay / Boost / Unwind can
//!      carry a health ceiling (`max_hf`). One-shot rules must reach their
//!      target (Repay `min_hf`, Boost `max_hf`, Switch >= 99%, LpExit all
//!      shares, Close debt-free), so a dust action can't spend them.
//!   5. A repeating Repay / Unwind and a repeating Boost on one position
//!      install only if a boost can never end where the repay fires
//!      (`band_of`): otherwise the keeper could loop them, paying slippage
//!      and fees each turn.
//!
//! Actions (Blend actions are a single `pool.flash_loan` from the account
//! with the strategy's own receiver as flash contract; the receiver swaps the
//! flashed asset on the rule's aggregator and sends everything back):
//!   Repay   flash collateral -> swap to debt -> repay. Requests ⊆ {Repay,
//!           WithdrawCollateral}; repaid value (capped at what is owed) >=
//!           withdrawn value - slippage - fee; health must rise (and reach
//!           `min_hf` when set). Liquidation protection, repay on price.
//!   Boost   flash debt (a borrow) -> swap to collateral -> supply. Requests ⊆
//!           {SupplyCollateral}; supplied value >= borrowed value - slippage
//!           - fee; health afterwards in [min_hf, before).
//!   Close   like Repay, plus the rest of the collateral withdrawn to the
//!           account; afterwards the account must be debt-free. Stop loss /
//!           take profit (one-shot, price trigger only).
//!   Switch  flash collateral A -> swap to `asset` B -> supply B. At most
//!           `max_amount` of A (and, one-shot, at least 99% of what the rule
//!           allows); supplied value >= withdrawn value - slippage - fee;
//!           health >= `min_hf` when there is debt.
//!   Approve token.approve(account -> pool, expiry <= +16 ledgers) only while
//!           a guarded flash loan is in flight, for at most what its requests
//!           pull from the account in that token.
//!   Swap    token.transfer(account -> strategy) of exactly the amount the
//!           strategy armed this ledger; the strategy swaps on the pinned
//!           aggregator and must return >= amount x `min_rate` of `asset` to
//!           the account. Total sold <= `max_amount`. Limit orders and DCA.
//!   Unwind  Repay WITHOUT a flash loan, for pools whose status stops
//!           borrowing (on ice / frozen / setup). One round = two
//!           `pool.submit`s: WithdrawCollateral to the strategy, then Repay of
//!           another asset paid by the strategy with refunds to the account.
//!           Repaid value >= withdrawn value - slippage - fee; health must
//!           rise.
//! Aqua LP actions (`pool` = the Aqua pool, `asset` = the SEP-40 oracle):
//!   Compound  claim, swap the claimed AQUA on the pinned aggregator, deposit
//!             what the account gained into the same pool; LP shares grow.
//!   LpExit    withdraw ALL shares once a price trigger fires; every minimum
//!             >= pro-rata reserves - slippage. One-shot.
//! XOXNO lending (`pool` = the XOXNO controller, `account_id` = the XOXNO
//! account): repay_debt_with_collateral / borrow-swap-supply /
//! swap_collateral, value bounded on XOXNO's own price aggregator.
//!
//! Soroban forbids contract re-entry, and enforce() runs inside the pool's
//! own call (pool -> account.__check_auth -> guard), so it cannot read the
//! pool there: arm (before) reads, enforce checks the call against what arm
//! recorded, settle (after) checks the result.

use seidar_automation_iface::{
    price, price_or_base, read_position,
    xoxno::{self, HubAssetKey, XoxnoClient},
    AquaClPoolClient, AquaPoolClient, BlendPoolClient, CometPoolClient, CurvePoolClient, FlashLoan,
    PhoenixAutoUnstakeInfo, PhoenixPoolClient, Request, SoroswapPairClient, SushiCollectParams,
    SushiDecreaseLiquidityParams, SushiFactoryClient, SushiPoolClient, SushiPositionManagerClient,
    CLMM_MAX_TICK, CLMM_MIN_TICK, HF_NONE as IFACE_HF_NONE, LP_DEX_AQUA, LP_DEX_AQUA_CLMM, LP_DEX_COMET,
    LP_DEX_CURVE, LP_DEX_MAX, LP_DEX_PHOENIX, LP_DEX_SOROSWAP, LP_DEX_SUSHI_V3, MAX_FEE_BPS, MAX_FLASH_DUST,
    REQ_REPAY, REQ_SUPPLY_COLLATERAL, REQ_WITHDRAW_COLLATERAL, SCALAR_7, TTL_EXTEND, TTL_THRESHOLD,
};
use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, symbol_short, token, vec,
    Address, Env, Map, MuxedAddress, Symbol, TryFromVal, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Repay,
    Boost,
    Close,
    Switch,
    Approve,
    Swap,
    Compound,
    LpExit,
    Unwind,
    DebtSwitch,
}

/// `price` of `base` in `quote` (pool oracle, 7 decimals).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PriceCond {
    pub base: Address,
    pub quote: Address,
    pub price: i128,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum Trigger {
    /// No market condition (Approve, Compound; Swap limit orders — `min_rate` is the limit).
    Always,
    HealthBelow(i128),
    HealthAbove(i128),
    PriceBelow(PriceCond),
    PriceAbove(PriceCond),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct GuardParams {
    pub action: Action,
    /// Blend pool / Aqua pool / XOXNO controller (Swap: the Blend pool whose
    /// oracle prices a price trigger).
    pub pool: Address,
    /// The Seidar strategy: the only contract that can arm (and so run)
    /// this rule.
    pub strategy: Address,
    /// The only swap venue this rule's swaps may use (the Soroswap
    /// aggregator; XOXNO repay/close/switch swap inside the controller).
    pub router: Address,
    /// Switch: the new collateral. Swap: the token bought. Aqua LP: the
    /// SEP-40 oracle valuing the pool tokens.
    pub asset: Address,
    pub trigger: Trigger,
    /// Boost / Switch: health floor after the action. Repay: health target
    /// the action must reach (0 = only "higher than before"). 7 decimals.
    pub min_hf: i128,
    /// Switch: max collateral moved. Swap: total sell budget. Unwind: max
    /// collateral withdrawn per round (0 = no cap).
    pub max_amount: i128,
    /// Swap: most sold in one fill (a DCA slice; 0 = no cap). 0 otherwise.
    pub max_fill: i128,
    /// Swap: minimum output per input unit (raw token units, 18 decimals).
    pub min_rate: i128,
    /// XOXNO rules: the one XOXNO account (position NFT id) the rule may
    /// touch. 0 for every other rule.
    pub account_id: u64,
    /// Max value lost to the swap, in bps of the value going in.
    pub max_slippage_bps: u32,
    /// Seidar's service fee the owner accepted (bps of the swap output, at
    /// most 1%). Value bounds allow slippage + this fee; a Swap rule's
    /// `min_rate` is already what the account receives after it.
    pub fee_bps: u32,
    /// Oracle staleness bound in seconds (fail closed beyond it).
    pub max_oracle_age: u64,
    /// Minimum ledgers between two actions on this rule.
    pub cooldown_ledgers: u32,
    /// Fire once, then the rule is spent (Close, Switch, LpExit always are).
    pub one_shot: bool,
    /// The only asset the action may sell. Repay / Close / Unwind: the
    /// collateral withdrawn and swapped. Boost: the debt borrowed. Switch:
    /// the collateral switched out (required: `max_amount` is in its units).
    /// None = any (Blend / XOXNO still bound the value).
    pub sell: Option<Address>,
    /// The only asset the action may buy. Repay / Close / Unwind: the debt
    /// repaid. Boost: the collateral supplied. None = any. (Switch buys
    /// `asset`, Swap buys `asset`.)
    pub buy: Option<Address>,
    /// Repay / Boost / Unwind: health the action may not end above, 7
    /// decimals (0 = no ceiling). A one-shot Boost needs one (and a one-shot
    /// Repay a `min_hf` target), so a dust action can't spend the owner's
    /// single-use rule.
    pub max_hf: i128,
    /// LP venue for `Action::LpExit` (0 = Aqua, 1 = Soroswap, 2 = Phoenix,
    /// 3 = Comet, 4 = Curve, 5 = Aqua CLMM, 6 = Sushi V3). Must be 0 for every
    /// other action (Compound is Aqua-only).
    pub lp_dex: u32,
    /// Aqua CLMM (`lp_dex == 5`): lower tick of the pinned range (0 otherwise).
    pub lp_tick_lower: i32,
    /// Aqua CLMM (`lp_dex == 5`): upper tick of the pinned range (0 otherwise).
    pub lp_tick_upper: i32,
    /// Sushi V3 (`lp_dex == 6`): pinned position NFT `token_id` (0 otherwise).
    pub lp_token_id: u32,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Params(Address, u32),
    LastFire(Address, u32),
    Spent(Address, u32),
    Used(Address, u32),
    Flash(Address),
    SwapArmed(Address),
    Lp(Address),
    X(Address),
    U(Address),
    /// (account, pool, XOXNO account id): the repeating Repay / Unwind /
    /// Boost rules on one position, so two of them can't be installed in a
    /// combination the keeper could cycle (see `band_of`).
    Band(Address, Address, u64),
}

/// A repeating health-moving rule on one position (see `band_of`).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Band {
    pub rule_id: u32,
    /// BAND_REPAY_HEALTH, BAND_REPAY_PRICE or BAND_BOOST.
    pub kind: u32,
    /// Repay on health: its trigger. Boost: its floor (`min_hf`).
    pub level: i128,
}

pub const BAND_REPAY_HEALTH: u32 = 0;
pub const BAND_REPAY_PRICE: u32 = 1;
pub const BAND_BOOST: u32 = 2;

/// One Blend flash action in flight (this ledger only): what arm measured,
/// and what enforce allowed.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct FlashArmed {
    pub rule_id: u32,
    pub action: Action,
    pub ledger: u32,
    pub pool: Address,
    pub oracle: Address,
    /// The strategy's flash receiver (the only flash contract allowed).
    pub receiver: Address,
    /// Actual strategy fee bps for this run (checked <= GuardParams.fee_bps).
    pub fee_bps: u32,
    /// 7 decimals; HF_NONE when debt-free.
    pub health_before: i128,
    /// Underlying collateral per asset at arm time (the one-shot Switch floor).
    pub colls: Map<Address, i128>,
    /// Underlying liabilities per asset at arm time (DebtSwitch cap & floor).
    pub debts: Map<Address, i128>,
    /// enforce saw the flash loan.
    pub fired: bool,
    /// What its requests pull from the account, per token: the most an
    /// Approve rule may grant the pool while this action is in flight.
    pub pulls: Map<Address, i128>,
}

/// One Unwind round in flight (this ledger only).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct UArmed {
    pub rule_id: u32,
    pub ledger: u32,
    pub pool: Address,
    /// Actual strategy fee bps for this run (<= GuardParams.fee_bps).
    pub fee_bps: u32,
    /// 7 decimals (the trigger was checked against it).
    pub health_before: i128,
    pub oracle: Address,
    /// The collateral withdrawn to the strategy and its oracle value.
    pub withdrawn_asset: Address,
    pub withdrawn_value: i128,
    pub withdrew: bool,
    pub repaid: bool,
}

/// One XOXNO action in flight (this ledger only).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct XArmed {
    pub rule_id: u32,
    pub action: Action,
    pub ledger: u32,
    pub account_id: u64,
    pub aggregator: Address,
    /// Actual strategy fee bps for this run (<= GuardParams.fee_bps).
    pub fee_bps: u32,
    /// 7 decimals; HF_NONE when debt-free.
    pub health_before: i128,
    /// Tokens of the position (+ Switch / DebtSwitch target) priced together.
    pub tokens: Vec<Address>,
    /// USD (WAD): collateral - debt + those wallet balances.
    pub net_before: i128,
    /// Raw collateral per asset at arm time (one-shot Switch floor, Boost `buy`).
    pub colls_before: Map<Address, i128>,
    /// Raw debt per asset at arm time (DebtSwitch cap, floor & decrease check).
    pub debts_before: Map<Address, i128>,
    /// enforce saw the op: the asset and raw amount it swaps.
    pub fired: bool,
    pub moved_asset: Address,
    pub moved: i128,
    /// Seidar's fee taken (asset, raw amount); 0 = none yet.
    pub fee_asset: Address,
    pub fee: i128,
}

/// One LP action in flight (this ledger only).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct LpArmed {
    pub rule_id: u32,
    pub action: Action,
    pub lp_dex: u32,
    pub ledger: u32,
    /// Actual strategy fee bps for this run (<= GuardParams.fee_bps; 0 for LpExit).
    pub fee_bps: u32,
    /// The rule's pool and swap venue (the strategy uses these).
    pub pool: Address,
    pub router: Address,
    pub share_token: Address,
    pub shares_before: i128,
    /// Pool tokens, in pool order, with the account's balances at arm time.
    pub tokens: Vec<Address>,
    pub balances_before: Vec<i128>,
    pub reserves: Vec<i128>,
    pub total_shares: i128,
    /// Compound: the reward token and its balance at arm time.
    pub reward_token: Address,
    pub reward_before: i128,
    /// Compound: rewards claimed + pulled into the strategy.
    pub claimed: i128,
    pub pulled: i128,
    pub pull_armed: bool,
    /// Compound: amounts the deposit may take, per pool token.
    pub deposit: Vec<i128>,
    /// LpExit: shares the withdraw burns / transfers on a separate share token.
    pub burn: i128,
    /// Aqua CLMM: pinned range ticks; Sushi V3: pinned NFT token_id.
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub token_id: u32,
    /// Aqua CLMM: single-use flag for optional `claim_position_fees`.
    pub fees_claimed: bool,
    /// Sushi V3: enforce() saw `collect(..., recipient == account)`.
    pub collected: bool,
    /// enforce() saw the deposit / withdraw / decrease_liquidity (settle requires it).
    pub fired: bool,
}

/// A swap the strategy is about to pull funds for (this ledger only).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct SwapArmed {
    pub token: Address,
    pub amount: i128,
    pub rule_id: u32,
    pub ledger: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GuardError {
    NotInstalled = 1,
    NotAllowed = 2,
    BadArgs = 3,
    NotTriggered = 4,
    PriceUnavailable = 5,
    ValueMismatch = 6,
    Cooldown = 7,
    InvalidParams = 8,
    NotArmed = 9,
    Spent = 10,
    HealthNotImproved = 11,
    BelowFloor = 12,
    NotClosed = 13,
    OverBudget = 14,
    SharesNotGrown = 15,
    ValueLost = 16,
    /// The rule's signers did not all sign.
    Unsigned = 17,
    /// A repeating Repay / Unwind and a repeating Boost on one position
    /// whose bands overlap: the keeper could cycle them, paying slippage and
    /// fees on every turn.
    Overlap = 18,
    /// The action ended above the rule's health ceiling (`max_hf`).
    AboveCeiling = 19,
}

#[contractevent]
pub struct ActionAuthorized {
    #[topic]
    pub account: Address,
    pub rule_id: u32,
    pub action: Action,
    pub health_before: i128,
    pub value_in: i128,
    pub value_out: i128,
}

#[contractevent]
pub struct ActionSettled {
    #[topic]
    pub account: Address,
    pub action: Action,
    pub health_before: i128,
    pub health_after: i128,
}

const MAX_APPROVE_LEDGERS: u32 = 16;
/// Health of a debt-free position.
pub const HF_NONE: i128 = IFACE_HF_NONE;
/// Swap rate scale (min_rate = out per in x 1e18, raw units).
pub const RATE_SCALE: i128 = 1_000_000_000_000_000_000;

fn extend_instance(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn load(e: &Env, account: &Address, rule_id: u32) -> GuardParams {
    extend_instance(e);
    let key = Key::Params(account.clone(), rule_id);
    let p: GuardParams = e
        .storage()
        .persistent()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(e, GuardError::NotInstalled));
    e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    p
}

fn bump<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(e: &Env, key: &Key, v: &V) {
    e.storage().persistent().set(key, v);
    e.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
}

fn arg<T: TryFromVal<Env, soroban_sdk::Val>>(e: &Env, c: &ContractContext, i: u32) -> T {
    let v = c.args.get(i).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs));
    T::try_from_val(e, &v).unwrap_or_else(|_| panic_with_error!(e, GuardError::BadArgs))
}

fn mul(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_mul(b).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs))
}

/// `v` minus the owner's slippage allowance and the actual strategy fee (`<= p.fee_bps`).
fn keep_fee(e: &Env, slip_bps: u32, fee_bps: u32, v: i128) -> i128 {
    mul(e, v, 10_000 - slip_bps as i128 - fee_bps as i128) / 10_000
}

/// Grandfathered fee for this execution: the lesser of the strategy's live
/// rate and the owner's signed rule ceiling (`p.fee_bps`), always <= MAX_FEE_BPS.
/// Lowering the strategy fee immediately benefits existing rules; raising it
/// above an older rule's cap grandfathers that rule at its signed rate so open
/// orders and protections keep executing cleanly without rug risk.
fn effective_fee(e: &Env, p: &GuardParams, strategy_fee_bps: u32) -> u32 {
    if strategy_fee_bps > MAX_FEE_BPS {
        panic_with_error!(e, GuardError::OverBudget);
    }
    strategy_fee_bps.min(p.fee_bps)
}

/// Oracle value (oracle base units) of `amount` raw units of `asset`.
fn value(e: &Env, oracle: &Address, asset: &Address, amount: i128, max_age: u64) -> i128 {
    let px = price(e, oracle, asset, max_age).unwrap_or_else(|| panic_with_error!(e, GuardError::PriceUnavailable));
    let dec = token::Client::new(e, asset).decimals();
    mul(e, px, amount) / 10i128.pow(dec)
}

/// Oracle price of `base` in `quote`, 7 decimals.
fn cross_price(e: &Env, oracle: &Address, c: &PriceCond, max_age: u64) -> i128 {
    let pb = price(e, oracle, &c.base, max_age).unwrap_or_else(|| panic_with_error!(e, GuardError::PriceUnavailable));
    let pq = price(e, oracle, &c.quote, max_age).unwrap_or_else(|| panic_with_error!(e, GuardError::PriceUnavailable));
    mul(e, pb, SCALAR_7) / pq
}

fn check_trigger(e: &Env, p: &GuardParams, health: i128, oracle: &Address) {
    let hit = match &p.trigger {
        Trigger::Always => true,
        Trigger::HealthBelow(t) => health < *t,
        Trigger::HealthAbove(t) => health != HF_NONE && health > *t,
        Trigger::PriceBelow(c) => cross_price(e, oracle, c, p.max_oracle_age) < c.price,
        Trigger::PriceAbove(c) => cross_price(e, oracle, c, p.max_oracle_age) > c.price,
    };
    if !hit {
        panic_with_error!(e, GuardError::NotTriggered);
    }
}

fn check_live(e: &Env, p: &GuardParams, account: &Address, rule_id: u32) {
    let spent_key = Key::Spent(account.clone(), rule_id);
    if e.storage().persistent().has(&spent_key) {
        panic_with_error!(e, GuardError::Spent);
    }
    let now = e.ledger().sequence();
    let lf_key = Key::LastFire(account.clone(), rule_id);
    if let Some(last) = e.storage().persistent().get::<_, u32>(&lf_key) {
        e.storage().persistent().extend_ttl(&lf_key, TTL_THRESHOLD, TTL_EXTEND);
        if now < last.saturating_add(p.cooldown_ledgers) {
            panic_with_error!(e, GuardError::Cooldown);
        }
    }
}

fn mark_fired(e: &Env, p: &GuardParams, account: &Address, rule_id: u32) {
    bump(e, &Key::LastFire(account.clone(), rule_id), &e.ledger().sequence());
    if p.one_shot {
        bump(e, &Key::Spent(account.clone(), rule_id), &true);
    }
}

fn is_flash(a: Action) -> bool {
    matches!(a, Action::Repay | Action::Boost | Action::Close | Action::Switch | Action::DebtSwitch)
}

/// `asset` passes an optional pin (`GuardParams.sell` / `.buy`).
fn pinned(e: &Env, pin: &Option<Address>, asset: &Address) {
    if let Some(p) = pin {
        if p != asset {
            panic_with_error!(e, GuardError::NotAllowed);
        }
    }
}

/// The rule's health ceiling (`max_hf`, 0 = none). Debt-free (HF_NONE) is
/// above any ceiling: a rule with one never repays everything.
fn check_ceiling(e: &Env, p: &GuardParams, after: i128) {
    if p.max_hf > 0 && after > p.max_hf {
        panic_with_error!(e, GuardError::AboveCeiling);
    }
}

/// The band a repeating health-moving rule occupies on its position.
///
/// A Repay / Unwind raises health, a Boost lowers it. If a Boost may end
/// below the health a repeating Repay fires at — or a repeating Repay fires
/// on price, so its result is unbounded above while a repeating Boost can
/// fire — the keeper (honest, or compromised and skimming) can run them in
/// a loop, and every turn pays the swap's slippage and Seidar's fee out of
/// the position. One-shot rules fire once, so they can't loop.
fn band_of(p: &GuardParams, rule_id: u32) -> Option<Band> {
    if p.one_shot {
        return None;
    }
    match (p.action, &p.trigger) {
        (Action::Repay | Action::Unwind, Trigger::HealthBelow(t)) => Some(Band { rule_id, kind: BAND_REPAY_HEALTH, level: *t }),
        (Action::Repay | Action::Unwind, _) => Some(Band { rule_id, kind: BAND_REPAY_PRICE, level: 0 }),
        (Action::Boost, _) => Some(Band { rule_id, kind: BAND_BOOST, level: p.min_hf }),
        _ => None,
    }
}

/// Two bands the keeper could cycle (see `band_of`).
fn overlaps(a: &Band, b: &Band) -> bool {
    let (repay, boost) = match (a.kind, b.kind) {
        (BAND_BOOST, BAND_REPAY_HEALTH | BAND_REPAY_PRICE) => (b, a),
        (BAND_REPAY_HEALTH | BAND_REPAY_PRICE, BAND_BOOST) => (a, b),
        _ => return false,
    };
    // A boost ends at >= its floor: at or above the repay trigger, no repay follows.
    repay.kind == BAND_REPAY_PRICE || boost.level < repay.level
}

fn band_key(account: &Address, p: &GuardParams) -> Key {
    Key::Band(account.clone(), p.pool.clone(), p.account_id)
}

/// A keeper rule over the XOXNO controller.
fn is_xoxno(p: &GuardParams) -> bool {
    is_flash(p.action) && p.account_id > 0
}

// ---------- Blend flash actions ----------

fn flash_state(e: &Env, account: &Address) -> FlashArmed {
    let st: FlashArmed = e
        .storage()
        .temporary()
        .get(&Key::Flash(account.clone()))
        .unwrap_or_else(|| panic_with_error!(e, GuardError::NotArmed));
    if st.ledger != e.ledger().sequence() {
        panic_with_error!(e, GuardError::NotArmed);
    }
    st
}

fn enforce_flash(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address, rule_id: u32) {
    let mut st = flash_state(e, account);
    if st.rule_id != rule_id || st.fired || st.pool != c.contract {
        panic_with_error!(e, GuardError::NotArmed);
    }
    let from: Address = arg(e, c, 0);
    let flash: FlashLoan = arg(e, c, 1);
    let requests: Vec<Request> = arg(e, c, 2);
    if &from != account || flash.contract != st.receiver || flash.amount <= 0 || requests.is_empty() {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    // The flashed asset is what the action sells: the collateral (Repay,
    // Close, Switch) or the debt borrowed (Boost). For DebtSwitch, the
    // flashed asset is the new debt (`asset`), while `sell` is the old debt repaid.
    if p.action == Action::DebtSwitch {
        if flash.asset != p.asset {
            panic_with_error!(e, GuardError::NotAllowed);
        }
    } else {
        pinned(e, &p.sell, &flash.asset);
    }
    check_live(e, p, account, rule_id);
    let age = p.max_oracle_age;
    let flash_value = value(e, &st.oracle, &flash.asset, flash.amount, age);
    let (mut withdrawn, mut repaid, mut supplied) = (0i128, 0i128, 0i128);
    let cancel = flash.amount.checked_add(MAX_FLASH_DUST).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs));
    // Switch: raw amounts of the flashed collateral withdrawn / repaid, in total.
    let (mut sw_out, mut sw_back) = (0i128, 0i128);
    // DebtSwitch: raw amount of old debt repaid, in total.
    let mut ds_repay = 0i128;
    let mut pulls: Map<Address, i128> = Map::new(e);
    let mut pull = |a: &Address, amount: i128| {
        let v = pulls.get(a.clone()).unwrap_or(0);
        pulls.set(a.clone(), v.checked_add(amount).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs)));
    };
    for r in requests.iter() {
        if r.amount <= 0 {
            panic_with_error!(e, GuardError::BadArgs);
        }
        let a = &r.address;
        match (p.action, r.request_type) {
            (Action::Repay | Action::Close, REQ_WITHDRAW_COLLATERAL) => {
                pinned(e, &p.sell, a);
                withdrawn += value(e, &st.oracle, a, r.amount, age)
            }
            (Action::Repay | Action::Close, REQ_REPAY) => {
                if *a != flash.asset {
                    pinned(e, &p.buy, a);
                }
                // The receiver only approves `repay`, and the whole swap output
                // (net of the fee) goes to the account; Blend pulls at most what
                // is owed and refunds the rest to the account. So `repaid` at
                // face value is value the account kept, not a skim — the swap
                // just has to clear the slippage bound against the flash leg,
                // and settle checks health / debt-free afterwards.
                repaid += value(e, &st.oracle, a, r.amount, age);
                if *a != flash.asset {
                    pull(a, r.amount);
                }
            }
            (Action::Boost, REQ_SUPPLY_COLLATERAL) if *a != flash.asset => {
                pinned(e, &p.buy, a);
                supplied += value(e, &st.oracle, a, r.amount, age);
                pull(a, r.amount);
            }
            // Switch: withdraw A, cancel the flash with A, supply `asset`.
            (Action::Switch, REQ_WITHDRAW_COLLATERAL) if *a == flash.asset => {
                sw_out += r.amount;
                withdrawn += value(e, &st.oracle, a, r.amount, age)
            }
            (Action::Switch, REQ_REPAY) if *a == flash.asset => sw_back += r.amount,
            (Action::Switch, REQ_SUPPLY_COLLATERAL) if *a == p.asset => {
                supplied += value(e, &st.oracle, a, r.amount, age);
                pull(a, r.amount);
            }
            // DebtSwitch: flash new debt (`asset`), swap to old debt (`sell`), repay old debt.
            (Action::DebtSwitch, REQ_REPAY) if *a != flash.asset => {
                pinned(e, &p.sell, a);
                ds_repay = ds_repay.checked_add(r.amount).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs));
                pull(a, r.amount);
            }
            _ => panic_with_error!(e, GuardError::NotAllowed),
        }
    }
    // The flash leg is a liability; in Repay/Close one Repay of the flashed
    // collateral cancels it, so only the remainder is real debt reduction.
    let (value_in, value_out) = match p.action {
        Action::Repay => (withdrawn, repaid - flash_value),
        Action::Close => (flash_value, repaid - flash_value),
        Action::Boost => (flash_value, supplied),
        Action::Switch => {
            if flash.asset == p.asset || flash.amount > p.max_amount || sw_out > cancel || sw_back > cancel || sw_back < flash.amount {
                panic_with_error!(e, GuardError::OverBudget);
            }
            // One-shot: a dust switch must not spend the owner's rule.
            let avail = st.colls.get(flash.asset.clone()).unwrap_or(0);
            if avail <= 0 {
                panic_with_error!(e, GuardError::BadArgs);
            }
            let cap = p.max_amount.min(avail);
            if p.one_shot && (mul(e, flash.amount, 100) < mul(e, cap, 99) || (cap < 100 && flash.amount < cap)) {
                panic_with_error!(e, GuardError::BadArgs);
            }
            (flash_value, supplied)
        }
        Action::DebtSwitch => {
            let old_debt = p.sell.as_ref().unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
            let avail = st.debts.get(old_debt.clone()).unwrap_or(0);
            if avail <= 0 || ds_repay <= 0 {
                panic_with_error!(e, GuardError::BadArgs);
            }
            let cap = p.max_amount.min(avail);
            let max_repay = if avail <= p.max_amount {
                avail.checked_add(MAX_FLASH_DUST).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs))
            } else {
                p.max_amount
            };
            if ds_repay > max_repay {
                panic_with_error!(e, GuardError::OverBudget);
            }
            let eff = ds_repay.min(avail);
            if p.one_shot && (mul(e, eff, 100) < mul(e, cap, 99) || (cap < 100 && eff < cap)) {
                panic_with_error!(e, GuardError::BadArgs);
            }
            (flash_value, value(e, &st.oracle, old_debt, eff, age))
        }
        _ => panic_with_error!(e, GuardError::NotAllowed),
    };
    if value_out <= 0 || value_out < keep_fee(e, p.max_slippage_bps, st.fee_bps, value_in) {
        panic_with_error!(e, GuardError::ValueMismatch);
    }
    mark_fired(e, p, account, rule_id);
    st.fired = true;
    st.pulls = pulls;
    e.storage().temporary().set(&Key::Flash(account.clone()), &st);
    ActionAuthorized { account: account.clone(), rule_id, action: p.action, health_before: st.health_before, value_in, value_out }
        .publish(e);
}

/// token.approve(account -> pool) inside a guarded flash loan: the receiver
/// lets the pool pull the swap output (repay / supply). Never on its own.
fn enforce_approve(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address) {
    let from: Address = arg(e, c, 0);
    let spender: Address = arg(e, c, 1);
    let amount: i128 = arg(e, c, 2);
    let expiry: u32 = arg(e, c, 3);
    let now = e.ledger().sequence();
    if &from != account || spender != p.pool || amount < 0 || expiry > now.saturating_add(MAX_APPROVE_LEDGERS) {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let mut st = flash_state(e, account);
    if !st.fired || st.pool != p.pool {
        panic_with_error!(e, GuardError::NotArmed);
    }
    let allowed = st.pulls.get(c.contract.clone()).unwrap_or(0);
    if amount > allowed {
        panic_with_error!(e, GuardError::OverBudget);
    }
    st.pulls.remove(c.contract.clone());
    e.storage().temporary().set(&Key::Flash(account.clone()), &st);
}

// ---------- Unwind ----------

fn u_state(e: &Env, account: &Address) -> UArmed {
    let st: UArmed =
        e.storage().temporary().get(&Key::U(account.clone())).unwrap_or_else(|| panic_with_error!(e, GuardError::NotArmed));
    if st.ledger != e.ledger().sequence() {
        panic_with_error!(e, GuardError::NotArmed);
    }
    st
}

/// The two `pool.submit`s of an Unwind round (see the module docs).
fn enforce_unwind(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address, rule_id: u32) {
    let mut st = u_state(e, account);
    if st.rule_id != rule_id || st.pool != c.contract {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let from: Address = arg(e, c, 0);
    let spender: Address = arg(e, c, 1);
    let to: Address = arg(e, c, 2);
    let requests: Vec<Request> = arg(e, c, 3);
    if &from != account || requests.len() != 1 {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let r = requests.get(0).unwrap();
    if r.amount <= 0 {
        panic_with_error!(e, GuardError::BadArgs);
    }
    let v = value(e, &st.oracle, &r.address, r.amount, p.max_oracle_age);
    if !st.withdrew {
        // 1. Collateral out to the strategy (and nowhere else).
        if &spender != account || to != p.strategy || r.request_type != REQ_WITHDRAW_COLLATERAL {
            panic_with_error!(e, GuardError::NotAllowed);
        }
        pinned(e, &p.sell, &r.address);
        if p.max_amount > 0 && r.amount > p.max_amount {
            panic_with_error!(e, GuardError::OverBudget);
        }
        st.withdrawn_asset = r.address;
        st.withdrawn_value = v;
        st.withdrew = true;
    } else if !st.repaid {
        // 2. The swap output repays debt, paid by the strategy, refunds to the account.
        if spender != p.strategy || &to != account || r.request_type != REQ_REPAY || r.address == st.withdrawn_asset {
            panic_with_error!(e, GuardError::NotAllowed);
        }
        pinned(e, &p.buy, &r.address);
        if v <= 0 || v < keep_fee(e, p.max_slippage_bps, st.fee_bps, st.withdrawn_value) {
            panic_with_error!(e, GuardError::ValueMismatch);
        }
        st.repaid = true;
        mark_fired(e, p, account, rule_id);
        ActionAuthorized {
            account: account.clone(),
            rule_id,
            action: Action::Unwind,
            health_before: st.health_before,
            value_in: st.withdrawn_value,
            value_out: v,
        }
        .publish(e);
    } else {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    e.storage().temporary().set(&Key::U(account.clone()), &st);
}

// ---------- Swap (limit orders, DCA) ----------

fn enforce_swap(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address, rule_id: u32) {
    let from: Address = arg(e, c, 0);
    let to: Address = arg(e, c, 1);
    let amount: i128 = arg(e, c, 2);
    if &from != account || to != p.strategy || amount <= 0 {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let key = Key::SwapArmed(account.clone());
    let armed: SwapArmed = e
        .storage()
        .temporary()
        .get(&key)
        .unwrap_or_else(|| panic_with_error!(e, GuardError::NotArmed));
    e.storage().temporary().remove(&key);
    if armed.ledger != e.ledger().sequence() || armed.token != c.contract || armed.amount != amount || armed.rule_id != rule_id {
        panic_with_error!(e, GuardError::NotArmed);
    }
    check_live(e, p, account, rule_id);
    if p.max_fill > 0 && amount > p.max_fill {
        panic_with_error!(e, GuardError::OverBudget);
    }
    let used_key = Key::Used(account.clone(), rule_id);
    let used: i128 = e
        .storage()
        .persistent()
        .get::<_, i128>(&used_key)
        .unwrap_or(0)
        .checked_add(amount)
        .unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs));
    if used > p.max_amount {
        panic_with_error!(e, GuardError::OverBudget);
    }
    bump(e, &used_key, &used);
    bump(e, &Key::LastFire(account.clone(), rule_id), &e.ledger().sequence());
    if used == p.max_amount {
        bump(e, &Key::Spent(account.clone(), rule_id), &true);
    }
    ActionAuthorized { account: account.clone(), rule_id, action: Action::Swap, health_before: HF_NONE, value_in: amount, value_out: 0 }
        .publish(e);
}

// ---------- Aqua LP actions ----------

fn lp_state(e: &Env, account: &Address) -> LpArmed {
    let st: LpArmed = e
        .storage()
        .temporary()
        .get(&Key::Lp(account.clone()))
        .unwrap_or_else(|| panic_with_error!(e, GuardError::NotArmed));
    if st.ledger != e.ledger().sequence() {
        panic_with_error!(e, GuardError::NotArmed);
    }
    st
}

fn lp_save(e: &Env, account: &Address, st: &LpArmed) {
    e.storage().temporary().set(&Key::Lp(account.clone()), st);
}

/// Oracle value of `amount` raw units of `asset` (oracle units).
fn lp_value(e: &Env, oracle: &Address, asset: &Address, amount: i128, max_age: u64) -> i128 {
    if amount == 0 {
        return 0;
    }
    let px = price_or_base(e, oracle, asset, max_age).unwrap_or_else(|| panic_with_error!(e, GuardError::PriceUnavailable));
    let dec = token::Client::new(e, asset).decimals();
    mul(e, px, amount) / 10i128.pow(dec)
}

fn u128_i(e: &Env, v: u128) -> i128 {
    i128::try_from(v).unwrap_or_else(|_| panic_with_error!(e, GuardError::BadArgs))
}

fn check_lp_mins_i128(e: &Env, p: &GuardParams, st: &LpArmed, share: i128, mins: &Vec<i128>) {
    if mins.len() != st.reserves.len() || st.total_shares <= 0 {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    for (i, m) in mins.iter().enumerate() {
        let r = st.reserves.get(i as u32).unwrap();
        let due = mul(e, r, share) / st.total_shares;
        if m < mul(e, due, 10_000 - p.max_slippage_bps as i128) / 10_000 {
            panic_with_error!(e, GuardError::ValueMismatch);
        }
    }
}

/// Read `(share_token, tokens, reserves, total_shares)` from any supported LP DEX.
fn read_lp_pool(e: &Env, dex: u32, pool: &Address) -> (Address, Vec<Address>, Vec<i128>, i128) {
    match dex {
        LP_DEX_AQUA => {
            let c = AquaPoolClient::new(e, pool);
            let share_token = c.share_id();
            let tokens = c.get_tokens();
            let mut reserves = Vec::new(e);
            for r in c.get_reserves().iter() {
                reserves.push_back(u128_i(e, r));
            }
            (share_token, tokens, reserves, u128_i(e, c.get_total_shares()))
        }
        LP_DEX_SOROSWAP => {
            let c = SoroswapPairClient::new(e, pool);
            let tokens = vec![e, c.token_0(), c.token_1()];
            let (r0, r1) = c.get_reserves();
            (pool.clone(), tokens, vec![e, r0, r1], c.total_supply())
        }
        LP_DEX_PHOENIX => {
            let info = PhoenixPoolClient::new(e, pool).query_pool_info();
            let tokens = vec![e, info.asset_a.address, info.asset_b.address];
            let reserves = vec![e, info.asset_a.amount, info.asset_b.amount];
            (info.asset_lp_share.address, tokens, reserves, info.asset_lp_share.amount)
        }
        LP_DEX_COMET => {
            let c = CometPoolClient::new(e, pool);
            let tokens = c.get_tokens();
            let mut reserves = Vec::new(e);
            for t in tokens.iter() {
                reserves.push_back(c.get_balance(&t));
            }
            (pool.clone(), tokens, reserves, c.get_total_supply())
        }
        LP_DEX_CURVE => {
            let c = CurvePoolClient::new(e, pool);
            let reserves = c.get_balances();
            let mut tokens = Vec::new(e);
            for i in 0..reserves.len() {
                tokens.push_back(c.coins(&i));
            }
            (pool.clone(), tokens, reserves, c.total_supply())
        }
        _ => panic_with_error!(e, GuardError::InvalidParams),
    }
}

/// The pool's deposit / claim / withdraw and the token transfers or share
/// burn they authorize, against what arm_lp / arm_pull / arm_deposit allowed.
fn enforce_lp(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address) {
    let mut st = lp_state(e, account);
    // Every context must belong to the armed pool's rules.
    if st.action != p.action || st.pool != p.pool || st.lp_dex != p.lp_dex {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let fname = c.fn_name.clone();
    match p.action {
        Action::Compound if st.lp_dex == LP_DEX_AQUA && c.contract == p.pool && fname == symbol_short!("claim") => {
            let user: Address = arg(e, c, 0);
            if &user != account {
                panic_with_error!(e, GuardError::NotAllowed);
            }
        }
        Action::Compound if st.lp_dex == LP_DEX_AQUA && c.contract == p.pool && fname == symbol_short!("deposit") => {
            let user: Address = arg(e, c, 0);
            let desired: Vec<u128> = arg(e, c, 1);
            if &user != account || st.deposit.is_empty() || desired.len() != st.deposit.len() || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            for (i, d) in desired.iter().enumerate() {
                if u128_i(e, d) > st.deposit.get(i as u32).unwrap() {
                    panic_with_error!(e, GuardError::OverBudget);
                }
            }
            st.fired = true;
        }
        Action::Compound if st.lp_dex == LP_DEX_AQUA && fname == symbol_short!("transfer") => {
            let from: Address = arg(e, c, 0);
            let to: Address = arg(e, c, 1);
            let amount: i128 = arg(e, c, 2);
            if &from != account || amount <= 0 {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            if to == p.strategy {
                // Rewards into the strategy: exactly the armed pull, once.
                if c.contract != st.reward_token || !st.pull_armed || amount != st.pulled {
                    panic_with_error!(e, GuardError::NotArmed);
                }
                st.pull_armed = false;
            } else if to == p.pool {
                // A deposit leg: at most what arm_deposit allowed for this token.
                let i = st.tokens.first_index_of(&c.contract).unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
                let left = st.deposit.get(i).unwrap_or(0);
                if amount > left {
                    panic_with_error!(e, GuardError::OverBudget);
                }
                st.deposit.set(i, left - amount);
            } else {
                panic_with_error!(e, GuardError::NotAllowed);
            }
        }
        // Aqua LP exit: pool.withdraw(account, shares, mins) + share_token.burn(account, shares)
        Action::LpExit if st.lp_dex == LP_DEX_AQUA && c.contract == p.pool && fname == Symbol::new(e, "withdraw") => {
            let user: Address = arg(e, c, 0);
            let share: u128 = arg(e, c, 1);
            let mins_u: Vec<u128> = arg(e, c, 2);
            let share = u128_i(e, share);
            if &user != account || share <= 0 || share != st.shares_before || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            let mut mins = Vec::new(e);
            for m in mins_u.iter() {
                mins.push_back(u128_i(e, m));
            }
            check_lp_mins_i128(e, p, &st, share, &mins);
            st.burn = share;
            st.fired = true;
        }
        Action::LpExit
            if (st.lp_dex == LP_DEX_AQUA || st.lp_dex == LP_DEX_PHOENIX)
                && c.contract == st.share_token
                && fname == symbol_short!("burn") =>
        {
            let from: Address = arg(e, c, 0);
            let amount: i128 = arg(e, c, 1);
            if &from != account || amount <= 0 || amount != st.burn {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            st.burn = 0;
        }
        // Soroswap LP exit: pair.transfer(account, pair, shares) — strategy immediately calls pair.withdraw(account),
        // and settle_lp verifies shares_after == 0 and every token balance increased >= pro-rata minus slippage.
        Action::LpExit if st.lp_dex == LP_DEX_SOROSWAP && c.contract == p.pool && fname == symbol_short!("transfer") => {
            let from: Address = arg(e, c, 0);
            let to: Address = arg(e, c, 1);
            let amount: i128 = arg(e, c, 2);
            if &from != account || to != p.pool || amount <= 0 || amount != st.shares_before || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            st.fired = true;
        }
        // Phoenix LP exit: pool.withdraw_liquidity(account, shares, min_a, min_b, None, None)
        // (+ share_token.transfer(account, pool, shares) or share_token.burn(account, shares)).
        Action::LpExit if st.lp_dex == LP_DEX_PHOENIX && c.contract == p.pool && fname == Symbol::new(e, "withdraw_liquidity") => {
            let sender: Address = arg(e, c, 0);
            let share: i128 = arg(e, c, 1);
            let min_a: i128 = arg(e, c, 2);
            let min_b: i128 = arg(e, c, 3);
            let auto_unstake: Option<PhoenixAutoUnstakeInfo> = arg(e, c, 5);
            if &sender != account || share <= 0 || share != st.shares_before || auto_unstake.is_some() || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            check_lp_mins_i128(e, p, &st, share, &vec![e, min_a, min_b]);
            st.burn = share;
            st.fired = true;
        }
        Action::LpExit if st.lp_dex == LP_DEX_PHOENIX && c.contract == st.share_token && fname == symbol_short!("transfer") => {
            let from: Address = arg(e, c, 0);
            let to: Address = arg(e, c, 1);
            let amount: i128 = arg(e, c, 2);
            if &from != account || to != p.pool || amount <= 0 || amount != st.burn {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            st.burn = 0;
        }
        // Comet LP exit: pool.exit_pool(shares, mins, account).
        Action::LpExit if st.lp_dex == LP_DEX_COMET && c.contract == p.pool && fname == Symbol::new(e, "exit_pool") => {
            let share: i128 = arg(e, c, 0);
            let mins: Vec<i128> = arg(e, c, 1);
            let user: Address = arg(e, c, 2);
            if &user != account || share <= 0 || share != st.shares_before || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            check_lp_mins_i128(e, p, &st, share, &mins);
            st.fired = true;
        }
        // Curve LP exit: pool.remove_liquidity(account, shares, mins, MuxedAddress(account), false).
        Action::LpExit if st.lp_dex == LP_DEX_CURVE && c.contract == p.pool && fname == Symbol::new(e, "remove_liquidity") => {
            let caller: Address = arg(e, c, 0);
            let share: i128 = arg(e, c, 1);
            let mins: Vec<i128> = arg(e, c, 2);
            let receiver: MuxedAddress = arg(e, c, 3);
            let claim_admin_fees: bool = arg(e, c, 4);
            if &caller != account || receiver.address() != *account || claim_admin_fees || share <= 0 || share != st.shares_before || st.fired {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            check_lp_mins_i128(e, p, &st, share, &mins);
            st.fired = true;
        }
        // Aqua CLMM exit: pool.withdraw_position(account, tick_lower, tick_upper, full_liquidity, mins)
        // followed optionally by pool.claim_position_fees(account, tick_lower, tick_upper).
        Action::LpExit
            if st.lp_dex == LP_DEX_AQUA_CLMM && c.contract == p.pool && fname == Symbol::new(e, "withdraw_position") =>
        {
            let owner: Address = arg(e, c, 0);
            let tick_lower: i32 = arg(e, c, 1);
            let tick_upper: i32 = arg(e, c, 2);
            let amount: u128 = arg(e, c, 3);
            let mins_u: Vec<u128> = arg(e, c, 4);
            let share = u128_i(e, amount);
            if &owner != account
                || tick_lower != st.tick_lower
                || tick_upper != st.tick_upper
                || share <= 0
                || share != st.shares_before
                || st.fired
            {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            let mut mins = Vec::new(e);
            for m in mins_u.iter() {
                mins.push_back(u128_i(e, m));
            }
            check_lp_mins_i128(e, p, &st, share, &mins);
            st.fired = true;
        }
        Action::LpExit
            if st.lp_dex == LP_DEX_AQUA_CLMM && c.contract == p.pool && fname == Symbol::new(e, "claim_position_fees") =>
        {
            let owner: Address = arg(e, c, 0);
            let tick_lower: i32 = arg(e, c, 1);
            let tick_upper: i32 = arg(e, c, 2);
            if &owner != account
                || tick_lower != st.tick_lower
                || tick_upper != st.tick_upper
                || !st.fired
                || st.fees_claimed
            {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            st.fees_claimed = true;
        }
        // Sushi V3 exit: pm.decrease_liquidity(params) + pm.collect(params) on the pinned NFT `token_id`.
        Action::LpExit
            if st.lp_dex == LP_DEX_SUSHI_V3 && c.contract == p.pool && fname == Symbol::new(e, "decrease_liquidity") =>
        {
            let dp: SushiDecreaseLiquidityParams = arg(e, c, 0);
            let share = u128_i(e, dp.liquidity);
            if &dp.operator != account
                || dp.token_id != st.token_id
                || share <= 0
                || share != st.shares_before
                || dp.deadline < e.ledger().timestamp()
                || st.fired
            {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            check_lp_mins_i128(e, p, &st, share, &vec![e, u128_i(e, dp.amount0_min), u128_i(e, dp.amount1_min)]);
            st.fired = true;
        }
        Action::LpExit if st.lp_dex == LP_DEX_SUSHI_V3 && c.contract == p.pool && fname == Symbol::new(e, "collect") => {
            let cp: SushiCollectParams = arg(e, c, 0);
            if &cp.operator != account
                || &cp.recipient != account
                || cp.token_id != st.token_id
                || cp.amount0_max != u128::MAX
                || cp.amount1_max != u128::MAX
                || !st.fired
                || st.collected
            {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            st.collected = true;
        }
        _ => panic_with_error!(e, GuardError::NotAllowed),
    }
    lp_save(e, account, &st);
}

// ---------- XOXNO lending actions ----------

fn x_state(e: &Env, account: &Address) -> XArmed {
    let st: XArmed =
        e.storage().temporary().get(&Key::X(account.clone())).unwrap_or_else(|| panic_with_error!(e, GuardError::NotArmed));
    if st.ledger != e.ledger().sequence() {
        panic_with_error!(e, GuardError::NotArmed);
    }
    st
}

type XPositions = (Map<HubAssetKey, xoxno::AccountPositionRaw>, Map<HubAssetKey, xoxno::DebtPositionRaw>);

/// One read of an XOXNO account (see settle_x).
struct XNet {
    net: i128,
    prices: Vec<(i128, u32)>,
    debt_free: bool,
    /// 7 decimals; HF_NONE when debt-free. Computed like XOXNO's own (sum of
    /// collateral x price x liquidation threshold over debt x price) from
    /// the reads above: the controller's get_health_factor re-prices every
    /// leg, twice per action.
    health: i128,
    /// Raw collateral per asset (summed over hubs).
    colls: Map<Address, i128>,
    /// Raw debt per asset (summed over hubs).
    debts: Map<Address, i128>,
}

/// Every position asset must be one of `tokens` (fixed at arm time), so
/// before and after are valued over the same set.
fn x_net(
    e: &Env,
    controller: &Address,
    aggregator: &Address,
    account: &Address,
    account_id: u64,
    tokens: &Vec<Address>,
    positions: Option<XPositions>,
) -> XNet {
    let c = XoxnoClient::new(e, controller);
    let prices =
        xoxno::usd_prices(e, aggregator, tokens).unwrap_or_else(|| panic_with_error!(e, GuardError::PriceUnavailable));
    let usd = |asset: &Address, amount: i128| -> i128 {
        let i = tokens.first_index_of(asset).unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
        xoxno::usd_at(prices.get(i).unwrap(), amount).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs))
    };
    let (colls, debts) = positions.unwrap_or_else(|| c.get_account_positions(&account_id));
    let mut net = 0i128;
    let mut weighted = 0i128;
    let mut raw: Map<Address, i128> = Map::new(e);
    for (k, pos) in colls.iter() {
        let amount = c.get_collateral_amount(&account_id, &k);
        let v = usd(&k.asset, amount);
        raw.set(k.asset.clone(), raw.get(k.asset.clone()).unwrap_or(0).checked_add(amount).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs)));
        net += v;
        weighted += mul(e, v, pos.liquidation_threshold as i128) / 10_000;
    }
    let mut debt_free = true;
    let mut debt_usd = 0i128;
    let mut raw_debts: Map<Address, i128> = Map::new(e);
    for k in debts.keys().iter() {
        let d = c.get_borrow_amount(&account_id, &k);
        if d > 0 {
            debt_free = false;
        }
        raw_debts.set(k.asset.clone(), raw_debts.get(k.asset.clone()).unwrap_or(0).checked_add(d).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs)));
        let v = usd(&k.asset, d);
        net -= v;
        debt_usd += v;
    }
    let health = if debt_usd > 0 { mul(e, weighted, SCALAR_7) / debt_usd } else { HF_NONE };
    for t in tokens.iter() {
        let b = token::Client::new(e, &t).balance(account);
        net += usd(&t, b);
    }
    XNet { net, prices, debt_free, health, colls: raw, debts: raw_debts }
}

fn x_value_at(e: &Env, tokens: &Vec<Address>, n: &XNet, asset: &Address, amount: i128) -> i128 {
    let i = tokens.first_index_of(asset).unwrap_or_else(|| panic_with_error!(e, GuardError::NotAllowed));
    xoxno::usd_at(n.prices.get(i).unwrap(), amount).unwrap_or_else(|| panic_with_error!(e, GuardError::BadArgs))
}

/// The controller calls the account authorizes under an XOXNO rule.
fn enforce_x(e: &Env, c: &ContractContext, p: &GuardParams, account: &Address, rule_id: u32) {
    let mut st = x_state(e, account);
    if st.rule_id != rule_id || st.action != p.action || c.contract != p.pool {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let caller: Address = arg(e, c, 0);
    let account_id: u64 = arg(e, c, 1);
    if &caller != account || account_id != st.account_id {
        panic_with_error!(e, GuardError::NotAllowed);
    }
    let f = c.fn_name.clone();
    if !st.fired {
        // The op itself, once.
        let (asset, amount) = match p.action {
            Action::Repay | Action::Close if f == Symbol::new(e, "repay_debt_with_collateral") => {
                let coll: HubAssetKey = arg(e, c, 2);
                let amount: i128 = arg(e, c, 3);
                let debt: HubAssetKey = arg(e, c, 4);
                let close: bool = arg(e, c, 6);
                if p.action == Action::Repay && close {
                    panic_with_error!(e, GuardError::NotAllowed);
                }
                pinned(e, &p.sell, &coll.asset);
                pinned(e, &p.buy, &debt.asset);
                (coll.asset, amount)
            }
            Action::Boost if f == symbol_short!("borrow") => {
                let legs: Vec<(HubAssetKey, i128)> = arg(e, c, 2);
                let to: Option<Address> = arg(e, c, 3);
                if legs.len() != 1 || to.as_ref() != Some(&p.strategy) {
                    panic_with_error!(e, GuardError::NotAllowed);
                }
                let (k, amt) = legs.get(0).unwrap();
                pinned(e, &p.sell, &k.asset);
                (k.asset, amt)
            }
            Action::Switch if f == Symbol::new(e, "swap_collateral") => {
                let current: HubAssetKey = arg(e, c, 2);
                let amount: i128 = arg(e, c, 3);
                let new: HubAssetKey = arg(e, c, 4);
                if new.asset != p.asset || current.asset == p.asset {
                    panic_with_error!(e, GuardError::NotAllowed);
                }
                // The owner's source collateral: max_amount is in its units.
                pinned(e, &p.sell, &current.asset);
                if amount > p.max_amount {
                    panic_with_error!(e, GuardError::OverBudget);
                }
                // One-shot: a dust switch must not spend the owner's rule.
                let avail = st.colls_before.get(current.asset.clone()).unwrap_or(0);
                if avail <= 0 {
                    panic_with_error!(e, GuardError::BadArgs);
                }
                let cap = p.max_amount.min(avail);
                if p.one_shot && (mul(e, amount, 100) < mul(e, cap, 99) || (cap < 100 && amount < cap)) {
                    panic_with_error!(e, GuardError::BadArgs);
                }
                (current.asset, amount)
            }
            Action::DebtSwitch if f == Symbol::new(e, "swap_debt") => {
                let existing: HubAssetKey = arg(e, c, 2);
                let amount: i128 = arg(e, c, 3);
                let new_debt: HubAssetKey = arg(e, c, 4);
                if new_debt.asset != p.asset || existing.asset == p.asset {
                    panic_with_error!(e, GuardError::NotAllowed);
                }
                pinned(e, &p.sell, &existing.asset);
                let avail = st.debts_before.get(existing.asset.clone()).unwrap_or(0);
                if avail <= 0 {
                    panic_with_error!(e, GuardError::BadArgs);
                }
                // XOXNO's `swap_debt` takes `amount` in `new_debt` units (borrowed
                // and fed into `swap`); settle_x enforces `max_amount`, one-shot
                // 99% floor, and no over-borrow against actual `existing` debt repaid.
                (new_debt.asset, amount)
            }
            _ => panic_with_error!(e, GuardError::NotAllowed),
        };
        if amount <= 0 {
            panic_with_error!(e, GuardError::BadArgs);
        }
        mark_fired(e, p, account, rule_id);
        st.fired = true;
        st.moved_asset = asset;
        st.moved = amount;
        ActionAuthorized {
            account: account.clone(),
            rule_id,
            action: p.action,
            health_before: st.health_before,
            value_in: amount,
            value_out: 0,
        }
        .publish(e);
    } else {
        // After the op: Seidar's fee withdrawn to the strategy (once), or
        // (Close only) collateral withdrawn back to the account itself.
        if p.action == Action::Boost || f != Symbol::new(e, "withdraw") {
            panic_with_error!(e, GuardError::NotAllowed);
        }
        let legs: Vec<(HubAssetKey, i128)> = arg(e, c, 2);
        let to: Option<Address> = arg(e, c, 3);
        let to_self = to.is_none() || to.as_ref() == Some(account);
        if to.as_ref() == Some(&p.strategy) {
            if st.fee != 0 || legs.len() != 1 {
                panic_with_error!(e, GuardError::NotAllowed);
            }
            let (k, amt) = legs.get(0).unwrap();
            if amt <= 0 {
                panic_with_error!(e, GuardError::BadArgs);
            }
            st.fee_asset = k.asset;
            st.fee = amt;
        } else if !(to_self && p.action == Action::Close) {
            panic_with_error!(e, GuardError::NotAllowed);
        }
    }
    e.storage().temporary().set(&Key::X(account.clone()), &st);
}

fn valid_price(c: &PriceCond) -> bool {
    c.price > 0 && c.base != c.quote
}

/// The CallContract target a rule of this action must be installed on.
/// Never the account itself, the strategy or the guard: a keeper rule on
/// those would put the account's own management calls (or the arm/settle
/// machinery) behind the keeper's signature.
fn target_ok(e: &Env, p: &GuardParams, target: &Address, account: &Address) -> bool {
    if target == account || target == &p.strategy || target == &e.current_contract_address() {
        return false;
    }
    match p.action {
        Action::Repay | Action::Boost | Action::Close | Action::Switch | Action::DebtSwitch | Action::Unwind => {
            target == &p.pool
        }
        Action::Approve => target != &p.pool,
        Action::Swap => target != &p.asset && target != &p.pool,
        // Pool, share token, reward and pool tokens; enforce_lp checks each call.
        // CLMM venues (Aqua CLMM pool, Sushi V3 PositionManager) only authorize calls on `pool`.
        Action::Compound => true,
        Action::LpExit => p.lp_dex < LP_DEX_AQUA_CLMM || target == &p.pool,
    }
}

#[contract]
pub struct SeidarGuard;

#[contractimpl]
impl Policy for SeidarGuard {
    type AccountParams = GuardParams;

    fn enforce(e: &Env, context: Context, authenticated_signers: Vec<Signer>, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        // OZ leaves signer validation of a rule with policies to its policies:
        // every signer of this rule (the keeper) must have signed.
        if context_rule.signers.is_empty() || authenticated_signers.len() != context_rule.signers.len() {
            panic_with_error!(e, GuardError::Unsigned);
        }
        let p = load(e, &smart_account, context_rule.id);
        let Context::Contract(c) = context else { panic_with_error!(e, GuardError::NotAllowed) };
        match p.action {
            Action::Repay | Action::Boost | Action::Close | Action::Switch | Action::DebtSwitch if is_xoxno(&p) => {
                enforce_x(e, &c, &p, &smart_account, context_rule.id)
            }
            Action::Repay | Action::Boost | Action::Close | Action::Switch | Action::DebtSwitch
                if c.contract == p.pool && c.fn_name == Symbol::new(e, "flash_loan") =>
            {
                enforce_flash(e, &c, &p, &smart_account, context_rule.id)
            }
            Action::Approve if c.contract != p.pool && c.fn_name == symbol_short!("approve") => {
                enforce_approve(e, &c, &p, &smart_account)
            }
            Action::Swap if c.fn_name == symbol_short!("transfer") => enforce_swap(e, &c, &p, &smart_account, context_rule.id),
            Action::Compound | Action::LpExit => enforce_lp(e, &c, &p, &smart_account),
            Action::Unwind if c.contract == p.pool && c.fn_name == symbol_short!("submit") => {
                enforce_unwind(e, &c, &p, &smart_account, context_rule.id)
            }
            _ => panic_with_error!(e, GuardError::NotAllowed),
        }
    }

    fn install(e: &Env, params: GuardParams, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        extend_instance(e);
        let me = e.current_contract_address();
        let price_trigger = matches!(params.trigger, Trigger::PriceBelow(_) | Trigger::PriceAbove(_));
        let price_ok = match &params.trigger {
            Trigger::PriceBelow(c) | Trigger::PriceAbove(c) => valid_price(c),
            _ => true,
        };
        let target_matches = match &context_rule.context_type {
            ContextRuleType::CallContract(t) => target_ok(e, &params, t, &smart_account),
            _ => false,
        };
        let health_below = |t: i128| t > SCALAR_7 && t <= 3 * SCALAR_7;
        // Asset pins only where the action sells / buys a lending asset.
        let pins_ok = match params.action {
            Action::Repay | Action::Close | Action::Boost | Action::Unwind => params.sell.is_none() || params.sell != params.buy,
            // Switch / DebtSwitch: source asset is required (max_amount is in its units); new asset is `asset`.
            Action::Switch | Action::DebtSwitch => {
                params.buy.is_none() && params.sell.is_some() && params.sell.as_ref() != Some(&params.asset)
            }
            _ => params.sell.is_none() && params.buy.is_none(),
        };
        // Health ceiling: Repay / Boost / Unwind only, above the floor / target.
        let ceiling_ok = params.max_hf == 0
            || (matches!(params.action, Action::Repay | Action::Boost | Action::Unwind)
                && params.max_hf > SCALAR_7
                && params.max_hf > params.min_hf
                && match params.trigger {
                    Trigger::HealthBelow(t) => params.max_hf > t,
                    _ => true,
                });
        let lp_dex_ok = match params.action {
            Action::LpExit => params.lp_dex <= LP_DEX_MAX,
            Action::Compound => params.lp_dex == LP_DEX_AQUA,
            _ => params.lp_dex == 0,
        };
        let lp_pos_ok = match (params.action, params.lp_dex) {
            (Action::LpExit, LP_DEX_AQUA_CLMM) => {
                params.lp_tick_lower < params.lp_tick_upper
                    && params.lp_tick_lower >= CLMM_MIN_TICK
                    && params.lp_tick_upper <= CLMM_MAX_TICK
                    && params.lp_token_id == 0
            }
            (Action::LpExit, LP_DEX_SUSHI_V3) => params.lp_tick_lower == 0 && params.lp_tick_upper == 0,
            _ => params.lp_tick_lower == 0 && params.lp_tick_upper == 0 && params.lp_token_id == 0,
        };
        let ok = target_matches
            && pins_ok
            && lp_dex_ok
            && lp_pos_ok
            && params.max_hf >= 0
            && ceiling_ok
            && !context_rule.signers.is_empty()
            && price_ok
            && params.max_slippage_bps <= 300
            && params.fee_bps <= MAX_FEE_BPS
            && params.max_oracle_age > 0
            && params.max_oracle_age <= 3_600
            && params.min_hf >= 0
            && params.max_amount >= 0
            && params.min_rate >= 0
            && params.strategy != params.pool
            && params.strategy != smart_account
            && params.strategy != me
            && params.pool != smart_account
            && params.pool != me
            && params.router != params.pool
            && params.router != params.strategy
            && params.router != smart_account
            && params.router != me
            && (params.account_id == 0 || is_flash(params.action))
            && params.max_fill >= 0
            && (params.max_fill == 0 || params.action == Action::Swap)
            && match params.action {
                Action::Repay => {
                    (params.min_hf == 0 || params.min_hf > SCALAR_7)
                        // One-shot: the action must reach the owner's target
                        // (HF_NONE = repay everything), or a dust repay could
                        // spend the rule.
                        && (!params.one_shot || params.min_hf > SCALAR_7)
                        && match params.trigger {
                            Trigger::HealthBelow(t) => health_below(t) && (params.min_hf == 0 || params.min_hf > t),
                            _ => price_trigger,
                        }
                }
                Action::Boost => {
                    params.min_hf >= 11 * SCALAR_7 / 10
                        // One-shot: it must land under the owner's ceiling, so a
                        // dust boost can't spend the rule.
                        && (!params.one_shot || params.max_hf > 0)
                        && match params.trigger {
                            Trigger::HealthAbove(t) => t > params.min_hf,
                            _ => price_trigger,
                        }
                }
                Action::Close => price_trigger && params.one_shot,
                Action::Switch | Action::DebtSwitch => {
                    price_trigger
                        && params.one_shot
                        && params.max_amount > 0
                        && params.min_hf >= 105 * SCALAR_7 / 100
                        && params.asset != params.pool
                }
                Action::Approve => params.trigger == Trigger::Always,
                Action::Swap => {
                    params.max_amount > 0 && params.min_rate > 0 && (params.trigger == Trigger::Always || price_trigger)
                }
                // At most one compound per hour (each one pays swap fees).
                Action::Compound => params.trigger == Trigger::Always && params.cooldown_ledgers >= 720,
                Action::LpExit => price_trigger && params.one_shot,
                // As Repay; the withdrawn collateral goes to the strategy.
                // Rounds repeat by design (Blend's own health check bounds
                // each slice), so never one-shot.
                Action::Unwind => {
                    !params.one_shot
                        && match params.trigger {
                            Trigger::HealthBelow(t) => health_below(t),
                            _ => price_trigger,
                        }
                }
            };
        if !ok {
            panic_with_error!(e, GuardError::InvalidParams);
        }
        // No repeating Repay/Unwind + Boost pair the keeper could cycle.
        if let Some(band) = band_of(&params, context_rule.id) {
            let key = band_key(&smart_account, &params);
            let mut bands: Vec<Band> = e.storage().persistent().get(&key).unwrap_or_else(|| Vec::new(e));
            for other in bands.iter() {
                if overlaps(&band, &other) {
                    panic_with_error!(e, GuardError::Overlap);
                }
            }
            bands.push_back(band);
            bump(e, &key, &bands);
        }
        let key = Key::Params(smart_account, context_rule.id);
        e.storage().persistent().set(&key, &params);
        e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        extend_instance(e);
        let id = context_rule.id;
        if let Some(p) = e.storage().persistent().get::<_, GuardParams>(&Key::Params(smart_account.clone(), id)) {
            if band_of(&p, id).is_some() {
                let key = band_key(&smart_account, &p);
                let bands: Vec<Band> = e.storage().persistent().get(&key).unwrap_or_else(|| Vec::new(e));
                let mut left: Vec<Band> = Vec::new(e);
                for b in bands.iter() {
                    if b.rule_id != id {
                        left.push_back(b);
                    }
                }
                if left.is_empty() {
                    e.storage().persistent().remove(&key);
                } else {
                    bump(e, &key, &left);
                }
            }
        }
        for key in [
            Key::Params(smart_account.clone(), id),
            Key::LastFire(smart_account.clone(), id),
            Key::Spent(smart_account.clone(), id),
            Key::Used(smart_account.clone(), id),
        ] {
            e.storage().persistent().remove(&key);
        }
    }
}

#[contractimpl]
impl SeidarGuard {
    /// Blend flash phase 1, called by the rule's strategy (its contract
    /// auth): check the rule is live and triggered, record the account's
    /// position (health, collateral) and the pool oracle for this
    /// ledger, and the strategy's flash receiver. Returns the rule's pool
    /// and swap venue, which the strategy must use.
    pub fn arm(e: Env, account: Address, rule_id: u32, receiver: Address, fee_bps: u32) -> (Address, Address, u32) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        if !is_flash(p.action) || is_xoxno(&p) {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        let charged = effective_fee(&e, &p, fee_bps);
        check_live(&e, &p, &account, rule_id);
        let pos = read_position(&e, &p.pool, &account, p.max_oracle_age)
            .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
        if !pos.priced && !pos.debts.is_empty() {
            panic_with_error!(&e, GuardError::PriceUnavailable);
        }
        check_trigger(&e, &p, pos.health, &pos.oracle);
        e.storage().temporary().set(
            &Key::Flash(account),
            &FlashArmed {
                rule_id,
                action: p.action,
                ledger: e.ledger().sequence(),
                pool: p.pool.clone(),
                oracle: pos.oracle,
                receiver,
                fee_bps: charged,
                health_before: pos.health,
                colls: pos.colls,
                debts: pos.debts,
                fired: false,
                pulls: Map::new(&e),
            },
        );
        (p.pool, p.router, charged)
    }

    /// Blend flash phase 3 (strategy only): check the position against what
    /// enforce() allowed, consuming the record. Returns health after.
    ///
    /// A record enforce never saw means no keeper rule authorized the flash
    /// loan (the owner signed through its own rule, or the host was only
    /// recording auth in a simulation): nothing to hold the result to.
    pub fn settle(e: Env, account: Address) -> i128 {
        let st = flash_state(&e, &account);
        e.storage().temporary().remove(&Key::Flash(account.clone()));
        let p = load(&e, &account, st.rule_id);
        p.strategy.require_auth();
        let debt_free = BlendPoolClient::new(&e, &st.pool).get_positions(&account).liabilities.values().iter().all(|d| d <= 0);
        let after = if debt_free {
            HF_NONE
        } else {
            seidar_automation_iface::health_factor(&e, &st.pool, &account, p.max_oracle_age)
                .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable))
        };
        if !st.fired {
            return after;
        }
        match st.action {
            Action::Repay => {
                if after <= st.health_before || (p.min_hf > 0 && after < p.min_hf) {
                    panic_with_error!(&e, GuardError::HealthNotImproved)
                }
                check_ceiling(&e, &p, after);
            }
            Action::Boost => {
                if after < p.min_hf || after >= st.health_before {
                    panic_with_error!(&e, GuardError::BelowFloor)
                }
                check_ceiling(&e, &p, after);
            }
            Action::Close => {
                if !debt_free {
                    panic_with_error!(&e, GuardError::NotClosed)
                }
            }
            Action::Switch | Action::DebtSwitch => {
                if after < p.min_hf {
                    panic_with_error!(&e, GuardError::BelowFloor)
                }
            }
            _ => panic_with_error!(&e, GuardError::NotAllowed),
        }
        ActionSettled { account, action: st.action, health_before: st.health_before, health_after: after }.publish(&e);
        after
    }

    /// Swap phase 1, called by the rule's strategy: arm a pull of `amount`
    /// of `token_in` for rule `rule_id`; returns the pinned aggregator,
    /// the minimum output the strategy must deliver to the account, and the
    /// actual fee bps (`dca_fee_bps` for DCA rules, `fee_bps` for limit orders,
    /// strictly capped by `GuardParams.fee_bps`).
    #[allow(clippy::too_many_arguments)]
    pub fn arm_swap(
        e: Env,
        account: Address,
        rule_id: u32,
        token_in: Address,
        token_out: Address,
        amount: i128,
        fee_bps: u32,
        dca_fee_bps: u32,
    ) -> (Address, i128, u32) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        if p.action != Action::Swap || token_out != p.asset || token_in == token_out || amount <= 0 {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        let dca = p.max_fill > 0;
        let charged = effective_fee(&e, &p, if dca { dca_fee_bps } else { fee_bps });
        check_live(&e, &p, &account, rule_id);
        if p.max_fill > 0 && amount > p.max_fill {
            panic_with_error!(&e, GuardError::OverBudget);
        }
        // The owner's limit: amount x min_rate (rounded up). This is the floor
        // for a limit order (the owner set the price; the bought token may not
        // even have a pool-oracle feed).
        let mut min_out = mul(&e, amount, p.min_rate)
            .checked_add(RATE_SCALE - 1)
            .unwrap_or_else(|| panic_with_error!(&e, GuardError::BadArgs))
            / RATE_SCALE;
        if p.trigger != Trigger::Always || dca {
            let oracle = BlendPoolClient::new(&e, &p.pool).get_config().oracle;
            if p.trigger != Trigger::Always {
                check_trigger(&e, &p, HF_NONE, &oracle);
            }
            // DCA has no meaningful limit (it buys regardless of price), so its
            // sandwich protection is an oracle floor: the output must be worth at
            // least the input minus slippage and fee, priced by the pool oracle
            // (the base asset = 1 unit). Fail closed when a price is missing or
            // stale — a DCA on a token the pool oracle doesn't price can't install
            // against this pool. A limit order keeps its min_rate floor instead.
            if dca {
                let in_px = price_or_base(&e, &oracle, &token_in, p.max_oracle_age)
                    .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
                let out_px = price_or_base(&e, &oracle, &token_out, p.max_oracle_age)
                    .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
                let in_unit = 10i128.pow(token::Client::new(&e, &token_in).decimals());
                let out_unit = 10i128.pow(token::Client::new(&e, &token_out).decimals());
                let in_value = keep_fee(&e, p.max_slippage_bps, charged, mul(&e, in_px, amount) / in_unit);
                let floor = mul(&e, in_value, out_unit)
                    .checked_add(out_px - 1)
                    .unwrap_or_else(|| panic_with_error!(&e, GuardError::BadArgs))
                    / out_px;
                if floor > min_out {
                    min_out = floor;
                }
            }
        }
        e.storage().temporary().set(
            &Key::SwapArmed(account),
            &SwapArmed { token: token_in, amount, rule_id, ledger: e.ledger().sequence() },
        );
        (p.router, min_out, charged)
    }

    /// Swap phase 2 (strategy only): clear any leftover `SwapArmed` record
    /// if the swap ran without consuming it via `enforce_swap` (e.g., when
    /// authorized through the owner's rule 0).
    pub fn settle_swap(e: Env, account: Address, rule_id: u32) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        e.storage().temporary().remove(&Key::SwapArmed(account));
    }

    /// LP phase 1 (Compound / LpExit), called by the rule's strategy: check
    /// the rule (and LpExit's price trigger, priced by the oracle in
    /// `asset`), then record the account's shares and token balances and the
    /// pool's reserves for this ledger. `reward_token` is what Compound
    /// claims (AQUA); it only names which balance to watch.
    pub fn arm_lp(e: Env, account: Address, rule_id: u32, reward_token: Address, fee_bps: u32) -> LpArmed {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        if !matches!(p.action, Action::Compound | Action::LpExit) {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        if p.action == Action::LpExit && fee_bps != 0 {
            panic_with_error!(&e, GuardError::OverBudget);
        }
        let charged = if p.action == Action::LpExit { 0 } else { effective_fee(&e, &p, fee_bps) };
        check_live(&e, &p, &account, rule_id);
        if let Trigger::PriceBelow(c) | Trigger::PriceAbove(c) = &p.trigger {
            let pb = price_or_base(&e, &p.asset, &c.base, p.max_oracle_age).unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
            let pq = price_or_base(&e, &p.asset, &c.quote, p.max_oracle_age).unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
            let px = mul(&e, pb, SCALAR_7) / pq;
            let hit = if let Trigger::PriceBelow(_) = p.trigger { px < c.price } else { px > c.price };
            if !hit {
                panic_with_error!(&e, GuardError::NotTriggered);
            }
        }
        let (share_token, tokens, reserves, total_shares, shares_before, reward_token, reward_before) = match p.lp_dex {
            LP_DEX_AQUA_CLMM => {
                let c = AquaClPoolClient::new(&e, &p.pool);
                let tokens = c.get_tokens();
                let pos = c.get_position(&account, &p.lp_tick_lower, &p.lp_tick_upper);
                let liq = u128_i(&e, pos.liquidity);
                if tokens.len() != 2 || liq <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                let est = c.estimate_withdraw_position(&account, &p.lp_tick_lower, &p.lp_tick_upper, &pos.liquidity);
                if est.len() != 2 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                let e0 = u128_i(&e, est.get(0).unwrap());
                let e1 = u128_i(&e, est.get(1).unwrap());
                if e0 <= 0 && e1 <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                (p.pool.clone(), tokens, vec![&e, e0, e1], liq, liq, p.pool.clone(), 0)
            }
            LP_DEX_SUSHI_V3 => {
                let pm = SushiPositionManagerClient::new(&e, &p.pool);
                if pm.owner_of(&p.lp_token_id) != account {
                    panic_with_error!(&e, GuardError::NotAllowed);
                }
                let pos = pm.get_position_with_fees(&p.lp_token_id);
                let liq = u128_i(&e, pos.liquidity);
                if liq <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                let factory = pm.get_factory();
                let v3_pool = SushiFactoryClient::new(&e, &factory)
                    .get_pool(&pos.token0, &pos.token1, &pos.fee)
                    .unwrap_or_else(|| panic_with_error!(&e, GuardError::BadArgs));
                let sqrt_price = SushiPoolClient::new(&e, &v3_pool).slot0().sqrt_price_x96;
                let (p0, p1) = pm.position_principal(&p.lp_token_id, &sqrt_price);
                let e0 = u128_i(&e, p0);
                let e1 = u128_i(&e, p1);
                if e0 <= 0 && e1 <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                (p.pool.clone(), vec![&e, pos.token0, pos.token1], vec![&e, e0, e1], liq, liq, p.pool.clone(), 0)
            }
            _ => {
                let (share_token, tokens, reserves, total_shares) = read_lp_pool(&e, p.lp_dex, &p.pool);
                if tokens.is_empty() || tokens.len() != reserves.len() || total_shares <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                let shares_before = token::Client::new(&e, &share_token).balance(&account);
                if p.action == Action::LpExit && shares_before <= 0 {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                // LpExit claims nothing: it watches the share token instead.
                let reward_token = if p.action == Action::Compound { reward_token } else { share_token.clone() };
                let reward_before = token::Client::new(&e, &reward_token).balance(&account);
                (share_token, tokens, reserves, total_shares, shares_before, reward_token, reward_before)
            }
        };
        let mut balances_before = Vec::new(&e);
        for t in tokens.iter() {
            balances_before.push_back(token::Client::new(&e, &t).balance(&account));
        }
        let st = LpArmed {
            rule_id,
            action: p.action,
            lp_dex: p.lp_dex,
            ledger: e.ledger().sequence(),
            fee_bps: charged,
            pool: p.pool.clone(),
            router: p.router.clone(),
            shares_before,
            share_token,
            tokens,
            balances_before,
            reserves,
            total_shares,
            reward_before,
            reward_token,
            claimed: 0,
            pulled: 0,
            pull_armed: false,
            deposit: Vec::new(&e),
            burn: 0,
            tick_lower: p.lp_tick_lower,
            tick_upper: p.lp_tick_upper,
            token_id: p.lp_token_id,
            fees_claimed: false,
            collected: false,
            fired: false,
        };
        lp_save(&e, &account, &st);
        st
    }

    /// Compound phase 2 (strategy): allow pulling `amount` of the rewards
    /// just claimed into the strategy; returns how much was claimed.
    pub fn arm_pull(e: Env, account: Address, rule_id: u32, amount: i128) -> i128 {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        let mut st = lp_state(&e, &account);
        if p.action != Action::Compound || st.rule_id != rule_id || st.pulled != 0 {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        let claimed = token::Client::new(&e, &st.reward_token).balance(&account) - st.reward_before;
        if claimed <= 0 || amount <= 0 || amount > claimed {
            panic_with_error!(&e, GuardError::OverBudget);
        }
        st.claimed = claimed;
        st.pulled = amount;
        st.pull_armed = true;
        lp_save(&e, &account, &st);
        claimed
    }

    /// Compound phase 3 (strategy): allow depositing `amounts` (pool order)
    /// — each at most what the account gained since arm_lp, and the swapped
    /// part worth at least the pulled rewards minus slippage and fee.
    pub fn arm_deposit(e: Env, account: Address, rule_id: u32, amounts: Vec<i128>) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        let mut st = lp_state(&e, &account);
        if p.action != Action::Compound || st.rule_id != rule_id || !st.deposit.is_empty() || amounts.len() != st.tokens.len() {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        // When the pool holds the reward token itself and swaps was empty,
        // read claimed rewards here so depositing claimed reward tokens works.
        if st.claimed <= 0 {
            let claimed = token::Client::new(&e, &st.reward_token).balance(&account) - st.reward_before;
            if claimed <= 0 {
                panic_with_error!(&e, GuardError::NotAllowed);
            }
            st.claimed = claimed;
        }
        let mut swapped_value = 0i128;
        for (i, t) in st.tokens.iter().enumerate() {
            let a = amounts.get(i as u32).unwrap();
            let gained = token::Client::new(&e, &t).balance(&account) - st.balances_before.get(i as u32).unwrap();
            if a < 0 || a > gained {
                panic_with_error!(&e, GuardError::OverBudget);
            }
            if t != st.reward_token {
                swapped_value += lp_value(&e, &p.asset, &t, a, p.max_oracle_age);
            }
        }
        if st.pulled > 0 {
            let pulled_value = lp_value(&e, &p.asset, &st.reward_token, st.pulled, p.max_oracle_age);
            if swapped_value < keep_fee(&e, p.max_slippage_bps, st.fee_bps, pulled_value) {
                panic_with_error!(&e, GuardError::ValueMismatch);
            }
        }
        st.deposit = amounts;
        lp_save(&e, &account, &st);
    }

    /// LP last phase (strategy only): check the outcome and consume the
    /// record. Compound: the account holds more LP shares. LpExit: zero
    /// shares remain and every pool token landed in `account` at >= pro-rata
    /// minus slippage.
    pub fn settle_lp(e: Env, account: Address, rule_id: u32) -> i128 {
        let st = lp_state(&e, &account);
        let p = load(&e, &account, st.rule_id);
        p.strategy.require_auth();
        if st.rule_id != rule_id {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        e.storage().temporary().remove(&Key::Lp(account.clone()));
        let (after, sushi_owed_zero) = match st.lp_dex {
            LP_DEX_AQUA_CLMM => {
                let pos = AquaClPoolClient::new(&e, &st.pool).get_position(&account, &st.tick_lower, &st.tick_upper);
                (u128_i(&e, pos.liquidity), true)
            }
            LP_DEX_SUSHI_V3 => {
                let pos = SushiPositionManagerClient::new(&e, &st.pool).get_position_with_fees(&st.token_id);
                (u128_i(&e, pos.liquidity), pos.tokens_owed0 == 0 && pos.tokens_owed1 == 0)
            }
            _ => (token::Client::new(&e, &st.share_token).balance(&account), true),
        };
        if !st.fired {
            return after;
        }
        match st.action {
            Action::Compound if after <= st.shares_before => panic_with_error!(&e, GuardError::SharesNotGrown),
            Action::LpExit => {
                if after != 0
                    || (st.lp_dex == LP_DEX_AQUA && st.burn != 0)
                    || (st.lp_dex == LP_DEX_SUSHI_V3 && (!st.collected || !sushi_owed_zero))
                {
                    panic_with_error!(&e, GuardError::NotClosed);
                }
                for (i, t) in st.tokens.iter().enumerate() {
                    let r = st.reserves.get(i as u32).unwrap();
                    let due = mul(&e, r, st.shares_before) / st.total_shares;
                    let min_due = mul(&e, due, 10_000 - p.max_slippage_bps as i128) / 10_000;
                    let got = token::Client::new(&e, &t).balance(&account) - st.balances_before.get(i as u32).unwrap();
                    if got < min_due {
                        panic_with_error!(&e, GuardError::ValueMismatch);
                    }
                }
            }
            _ => {}
        }
        mark_fired(&e, &p, &account, rule_id);
        ActionSettled { account, action: st.action, health_before: st.shares_before, health_after: after }.publish(&e);
        after
    }

    /// Unwind phase 1, called by the rule's strategy: check the rule is live
    /// and triggered, record health + the pool oracle for this ledger.
    /// Returns the rule's pool, its aggregator and the health.
    pub fn arm_u(e: Env, account: Address, rule_id: u32, fee_bps: u32) -> (Address, Address, i128, u32) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        if p.action != Action::Unwind {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        let charged = effective_fee(&e, &p, fee_bps);
        check_live(&e, &p, &account, rule_id);
        let pos = read_position(&e, &p.pool, &account, p.max_oracle_age)
            .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable));
        if !pos.priced {
            panic_with_error!(&e, GuardError::PriceUnavailable);
        }
        check_trigger(&e, &p, pos.health, &pos.oracle);
        e.storage().temporary().set(
            &Key::U(account.clone()),
            &UArmed {
                rule_id,
                ledger: e.ledger().sequence(),
                pool: p.pool.clone(),
                fee_bps: charged,
                health_before: pos.health,
                oracle: pos.oracle,
                withdrawn_asset: p.pool.clone(),
                withdrawn_value: 0,
                withdrew: false,
                repaid: false,
            },
        );
        (p.pool, p.router, pos.health, charged)
    }

    /// Unwind last phase (strategy only): both submits ran and health rose
    /// (or the debt is gone). Returns health after.
    pub fn settle_u(e: Env, account: Address) -> i128 {
        let st = u_state(&e, &account);
        let p = load(&e, &account, st.rule_id);
        p.strategy.require_auth();
        e.storage().temporary().remove(&Key::U(account.clone()));
        let debt_free = BlendPoolClient::new(&e, &st.pool).get_positions(&account).liabilities.values().iter().all(|d| d <= 0);
        let after = if debt_free {
            HF_NONE
        } else {
            seidar_automation_iface::health_factor(&e, &st.pool, &account, p.max_oracle_age)
                .unwrap_or_else(|| panic_with_error!(&e, GuardError::PriceUnavailable))
        };
        if !st.withdrew {
            return after;
        }
        if !st.repaid {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        if after <= st.health_before {
            panic_with_error!(&e, GuardError::HealthNotImproved);
        }
        check_ceiling(&e, &p, after);
        ActionSettled { account, action: Action::Unwind, health_before: st.health_before, health_after: after }.publish(&e);
        after
    }

    /// XOXNO phase 1, called by the rule's strategy: check the rule is live
    /// and triggered for its XOXNO account, record the account's health and
    /// net value for this ledger. Returns the XOXNO account id the op must
    /// use, the pinned swap venue and the controller.
    pub fn arm_x(e: Env, account: Address, rule_id: u32, fee_bps: u32) -> (u64, Address, Address, u32) {
        let p = load(&e, &account, rule_id);
        p.strategy.require_auth();
        if !is_xoxno(&p) {
            panic_with_error!(&e, GuardError::NotAllowed);
        }
        let charged = effective_fee(&e, &p, fee_bps);
        check_live(&e, &p, &account, rule_id);
        let account_id = p.account_id;
        let ctl = XoxnoClient::new(&e, &p.pool);
        let aggregator = ctl.price_aggregator();
        let positions = ctl.get_account_positions(&account_id);
        let mut tokens: Vec<Address> = Vec::new(&e);
        for k in positions.0.keys().iter().chain(positions.1.keys().iter()) {
            if !tokens.contains(&k.asset) {
                tokens.push_back(k.asset);
            }
        }
        if matches!(p.action, Action::Switch | Action::DebtSwitch) && !tokens.contains(&p.asset) {
            tokens.push_back(p.asset.clone());
        }
        if matches!(p.action, Action::Boost | Action::DebtSwitch) {
            for pin in [&p.sell, &p.buy].into_iter().flatten() {
                if !tokens.contains(pin) {
                    tokens.push_back(pin.clone());
                }
            }
        }
        // A price trigger's assets are valued in the same batched read.
        if let Trigger::PriceBelow(c) | Trigger::PriceAbove(c) = &p.trigger {
            for a in [&c.base, &c.quote] {
                if !tokens.contains(a) {
                    tokens.push_back(a.clone());
                }
            }
        }
        let n = x_net(&e, &p.pool, &aggregator, &account, account_id, &tokens, Some(positions));
        let health = n.health;
        let cross = |c: &PriceCond| -> i128 {
            let pb = n.prices.get(tokens.first_index_of(&c.base).unwrap()).unwrap().0;
            let pq = n.prices.get(tokens.first_index_of(&c.quote).unwrap()).unwrap().0;
            mul(&e, pb, SCALAR_7) / pq
        };
        let hit = match &p.trigger {
            Trigger::Always => false,
            Trigger::HealthBelow(t) => health < *t,
            Trigger::HealthAbove(t) => health != HF_NONE && health > *t,
            Trigger::PriceBelow(c) => cross(c) < c.price,
            Trigger::PriceAbove(c) => cross(c) > c.price,
        };
        if !hit {
            panic_with_error!(&e, GuardError::NotTriggered);
        }
        let XNet { net: net_before, colls: colls_before, debts: debts_before, .. } = n;
        e.storage().temporary().set(
            &Key::X(account.clone()),
            &XArmed {
                rule_id,
                action: p.action,
                ledger: e.ledger().sequence(),
                account_id,
                aggregator,
                fee_bps: charged,
                health_before: health,
                tokens,
                net_before,
                colls_before,
                debts_before,
                fired: false,
                moved_asset: p.pool.clone(),
                moved: 0,
                fee_asset: p.pool.clone(),
                fee: 0,
            },
        );
        (account_id, p.router, p.pool, charged)
    }

    /// XOXNO phase 3 (strategy only), after the op: health outcome per
    /// action, value lost <= slippage + fee of the value swapped, fee <=
    /// armed fee_bps of it. Consumes the record. Returns health after (7 dec).
    pub fn settle_x(e: Env, account: Address) -> i128 {
        let st = x_state(&e, &account);
        let p = load(&e, &account, st.rule_id);
        p.strategy.require_auth();
        e.storage().temporary().remove(&Key::X(account.clone()));
        if !st.fired {
            return xoxno::health_7(&e, &p.pool, st.account_id).unwrap_or(HF_NONE);
        }
        let n = x_net(&e, &p.pool, &st.aggregator, &account, st.account_id, &st.tokens, None);
        let after = n.health;
        let moved = x_value_at(&e, &st.tokens, &n, &st.moved_asset, st.moved);
        let fee = if st.fee > 0 { x_value_at(&e, &st.tokens, &n, &st.fee_asset, st.fee) } else { 0 };
        if fee > mul(&e, moved, st.fee_bps as i128) / 10_000 {
            panic_with_error!(&e, GuardError::OverBudget);
        }
        let budget = mul(&e, moved, (p.max_slippage_bps + st.fee_bps) as i128) / 10_000;
        if st.net_before - n.net > budget {
            panic_with_error!(&e, GuardError::ValueLost);
        }
        match p.action {
            Action::Repay => {
                if after <= st.health_before || (p.min_hf > 0 && after < p.min_hf) {
                    panic_with_error!(&e, GuardError::HealthNotImproved)
                }
                check_ceiling(&e, &p, after);
            }
            Action::Boost => {
                if after < p.min_hf || after >= st.health_before {
                    panic_with_error!(&e, GuardError::BelowFloor)
                }
                check_ceiling(&e, &p, after);
                // The supply is the strategy's (not an account call the
                // guard sees): only the pinned collateral may grow.
                if let Some(buy) = &p.buy {
                    for (asset, amount) in n.colls.iter() {
                        if &asset != buy && amount > st.colls_before.get(asset.clone()).unwrap_or(0) {
                            panic_with_error!(&e, GuardError::NotAllowed)
                        }
                    }
                }
            }
            Action::Close => {
                if !n.debt_free {
                    panic_with_error!(&e, GuardError::NotClosed)
                }
            }
            Action::Switch => {
                if !n.debt_free && after < p.min_hf {
                    panic_with_error!(&e, GuardError::BelowFloor)
                }
            }
            Action::DebtSwitch => {
                if !n.debt_free && after < p.min_hf {
                    panic_with_error!(&e, GuardError::BelowFloor)
                }
                let old_debt = p.sell.as_ref().unwrap_or_else(|| panic_with_error!(&e, GuardError::NotAllowed));
                let avail = st.debts_before.get(old_debt.clone()).unwrap_or(0);
                let left = n.debts.get(old_debt.clone()).unwrap_or(0);
                let repaid = avail - left;
                if repaid <= 0 {
                    panic_with_error!(&e, GuardError::ValueMismatch);
                }
                if repaid > p.max_amount {
                    panic_with_error!(&e, GuardError::OverBudget);
                }
                let cap = p.max_amount.min(avail);
                if p.one_shot && (mul(&e, repaid, 100) < mul(&e, cap, 99) || (cap < 100 && repaid < cap)) {
                    panic_with_error!(&e, GuardError::BadArgs);
                }
                // Repaid old-debt USD must cover the new debt borrowed minus slippage & fee
                // (prevents over-borrowing new_debt beyond actual old_debt repaid).
                let repaid_usd = x_value_at(&e, &st.tokens, &n, old_debt, repaid);
                if repaid_usd < keep_fee(&e, p.max_slippage_bps, st.fee_bps, moved) {
                    panic_with_error!(&e, GuardError::ValueMismatch);
                }
            }
            _ => panic_with_error!(&e, GuardError::NotAllowed),
        }
        ActionSettled { account, action: p.action, health_before: st.health_before, health_after: after }.publish(&e);
        after
    }

    /// Read the installed parameters (UI / keeper).
    pub fn params(e: Env, smart_account: Address, rule_id: u32) -> Option<GuardParams> {
        e.storage().persistent().get(&Key::Params(smart_account, rule_id))
    }

    /// The repeating Repay / Unwind / Boost rules installed on one position
    /// (UI / API: why a new rule would overlap).
    pub fn bands(e: Env, smart_account: Address, pool: Address, account_id: u64) -> Vec<Band> {
        e.storage().persistent().get(&Key::Band(smart_account, pool, account_id)).unwrap_or_else(|| Vec::new(&e))
    }

    /// Amount sold so far on a Swap rule, and whether a rule is spent.
    pub fn usage(e: Env, smart_account: Address, rule_id: u32) -> (i128, bool) {
        (
            e.storage().persistent().get(&Key::Used(smart_account.clone(), rule_id)).unwrap_or(0),
            e.storage().persistent().has(&Key::Spent(smart_account, rule_id)),
        )
    }
}
