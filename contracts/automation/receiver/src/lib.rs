#![no_std]
//! Seidar automation flash receiver — Blend's `exec_op` callback for the
//! strategy's flash loans. A separate contract from the strategy because
//! Soroban forbids re-entry (strategy -> pool -> strategy). The strategy
//! deploys it in its own constructor, so the pair is fixed.
//!
//! Only the strategy can stage an operation (`stage`, invoker-authenticated);
//! `exec_op` runs only against the staged op, only when the staged pool is
//! the direct caller, only for the exact caller / token / amount, and only
//! when the loan really arrived on top of whatever the receiver held when it
//! was staged. It swaps the flashed asset into `out_asset` on the staged
//! aggregator, sends Seidar's service fee (`fee_bps` of the output, fixed in
//! the strategy) to the fee vault and ALL the rest — plus any input the swap
//! did not spend — to the account, and lets the pool pull `approve_amount`
//! (a repay or a supply). It never holds funds outside a single flash loan;
//! `pending()` lets the strategy revert when a pool never called back.

use seidar_automation_iface::{swap_with_fee, Staged, TTL_EXTEND, TTL_THRESHOLD};
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env};

fn extend(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Strategy,
    Staged,
    /// The receiver's balance of the staged op's input token when it was staged.
    Held,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ReceiverError {
    NoStagedOp = 1,
    BadArgs = 2,
    InsufficientOutput = 3,
    /// exec_op was called without the flash loan having arrived.
    NotFunded = 4,
}

#[contract]
pub struct SeidarReceiver;

#[contractimpl]
impl SeidarReceiver {
    pub fn __constructor(e: Env, strategy: Address) {
        if strategy == e.current_contract_address() {
            panic_with_error!(&e, ReceiverError::BadArgs);
        }
        e.storage().instance().set(&Key::Strategy, &strategy);
        extend(&e);
    }

    /// The strategy this receiver serves.
    pub fn strategy(e: Env) -> Address {
        e.storage().instance().get(&Key::Strategy).unwrap()
    }

    /// Stage the next flash op. Only the pinned strategy (direct caller).
    pub fn stage(e: Env, op: Staged) {
        extend(&e);
        let strategy: Address = e.storage().instance().get(&Key::Strategy).unwrap();
        strategy.require_auth();
        let held = token::Client::new(&e, &op.flash_asset).balance(&e.current_contract_address());
        e.storage().temporary().set(&Key::Held, &held);
        e.storage().temporary().set(&Key::Staged, &op);
    }

    /// True while a staged op has not been run: the strategy checks this
    /// after the flash loan, so a pool that never called back can't leave a
    /// stale op behind.
    pub fn pending(e: Env) -> bool {
        e.storage().temporary().has(&Key::Staged)
    }

    /// Blend flash-loan callback; `caller` is the position owner (`from`).
    /// Returns nothing: Blend's FlashLoanClient decodes a unit return.
    pub fn exec_op(e: Env, caller: Address, token: Address, amount: i128, _fee: i128) {
        extend(&e);
        let p: Staged = e
            .storage()
            .temporary()
            .get(&Key::Staged)
            .unwrap_or_else(|| panic_with_error!(&e, ReceiverError::NoStagedOp));
        let held: i128 = e.storage().temporary().get(&Key::Held).unwrap_or_else(|| panic_with_error!(&e, ReceiverError::NoStagedOp));
        e.storage().temporary().remove(&Key::Staged);
        e.storage().temporary().remove(&Key::Held);
        // Only the staged pool may run the op (it is the direct caller of a
        // real flash loan): no other contract can make the receiver swap.
        p.pool.require_auth();
        if caller != p.account || token != p.flash_asset || amount != p.amount || amount <= 0 {
            panic_with_error!(&e, ReceiverError::BadArgs);
        }
        if e.ledger().timestamp() > p.deadline {
            panic_with_error!(&e, ReceiverError::BadArgs);
        }
        let me = e.current_contract_address();
        // The loan must really be here, on top of what the receiver held when
        // the op was staged: stray tokens can't be swapped or refunded.
        let need = held.checked_add(amount).unwrap_or_else(|| panic_with_error!(&e, ReceiverError::BadArgs));
        if token::Client::new(&e, &p.flash_asset).balance(&me) < need {
            panic_with_error!(&e, ReceiverError::NotFunded);
        }
        let s = swap_with_fee(
            &e, &p.aggregator, &p.flash_asset, amount, &p.out_asset, p.min_out, &p.routes, p.fee_bps, &p.fee_to,
        )
        .unwrap_or_else(|| panic_with_error!(&e, ReceiverError::BadArgs));
        if s.net < p.approve_amount || s.net < p.min_out {
            panic_with_error!(&e, ReceiverError::InsufficientOutput);
        }
        // Everything bought (net of the fee) goes to the account, and so does
        // any flashed input the swap left (it was borrowed against the
        // account); Blend then pulls `approve_amount` through this allowance
        // (guard: only inside this guarded flash, at most what it pulls).
        let out_token = token::Client::new(&e, &p.out_asset);
        out_token.transfer(&me, &p.account, &s.net);
        if s.unspent > 0 {
            token::Client::new(&e, &p.flash_asset).transfer(&me, &p.account, &s.unspent);
        }
        out_token.approve(&p.account, &p.pool, &p.approve_amount, &p.approve_expiry);
    }
}
