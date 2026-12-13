#![no_std]
//! Seidar router — a user's own swap with Seidar's service fee, and the
//! fee vault for every Seidar fee.
//!
//! A smart account (or any wallet) calls `swap` itself; its auth covers the
//! call and the one input transfer into the router. The router sells the
//! input on the Soroswap aggregator along the caller's route, keeps
//! `fee_bps` of the output (the rate is an argument the user signs, capped at
//! MAX_FEE_BPS) and sends the rest — and any input the aggregator left — to
//! the user, failing unless the user receives at least `min_out`. The router
//! holds no user funds between calls.
//!
//! Fees from the automation strategy are sent here as well: a contract
//! address can hold any token, whereas a fee transfer to an account without
//! a trustline for a classic asset would fail the user's transaction. The
//! admin moves accrued fees out with `claim`. The admin can also point the
//! router at a new aggregator (Soroswap redeploys) — a user's signed
//! `min_out` is what bounds any swap, whatever the aggregator does — and hand
//! the admin role over in two steps (propose, then accept).

use seidar_automation_iface::{swap_with_fee, Route, MAX_FEE_BPS};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token, Address, Env, Vec,
};

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Aggregator,
    PendingAdmin,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RouterError {
    BadArgs = 1,
    FeeTooHigh = 2,
    InsufficientOutput = 3,
    NoPendingAdmin = 4,
}

#[contractevent]
pub struct Swapped {
    #[topic]
    pub user: Address,
    #[topic]
    pub token_in: Address,
    #[topic]
    pub token_out: Address,
    pub amount_in: i128,
    pub amount_out: i128,
    pub fee: i128,
}

#[contractevent]
pub struct Claimed {
    #[topic]
    pub token: Address,
    pub amount: i128,
    pub to: Address,
}

#[contractevent]
pub struct AdminChanged {
    pub admin: Address,
}

#[contractevent]
pub struct AggregatorChanged {
    pub aggregator: Address,
}

const TTL_THRESHOLD: u32 = 17_280 * 29;
const TTL_EXTEND: u32 = 17_280 * 30;

fn admin(e: &Env) -> Address {
    e.storage().instance().get(&Key::Admin).unwrap()
}

fn set_agg(e: &Env, aggregator: &Address) {
    if *aggregator == e.current_contract_address() {
        panic_with_error!(e, RouterError::BadArgs);
    }
    e.storage().instance().set(&Key::Aggregator, aggregator);
}

fn extend_ttl(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

#[contract]
pub struct SeidarRouter;

#[contractimpl]
impl SeidarRouter {
    pub fn __constructor(e: Env, admin: Address, aggregator: Address) {
        if admin == e.current_contract_address() || admin == aggregator {
            panic_with_error!(&e, RouterError::BadArgs);
        }
        set_agg(&e, &aggregator);
        e.storage().instance().set(&Key::Admin, &admin);
        extend_ttl(&e);
    }

    /// Sell `amount` of `token_in` from `user` for `token_out` along
    /// `routes`; `fee_bps` of the output stays here as Seidar's fee, the
    /// rest (>= `min_out`) goes to `user`. Returns what the user received.
    #[allow(clippy::too_many_arguments)]
    pub fn swap(
        e: Env,
        user: Address,
        token_in: Address,
        amount: i128,
        token_out: Address,
        min_out: i128,
        routes: Vec<Route>,
        fee_bps: u32,
    ) -> i128 {
        user.require_auth();
        let me = e.current_contract_address();
        if amount <= 0 || min_out < 0 || token_in == token_out || routes.is_empty() || user == me {
            panic_with_error!(&e, RouterError::BadArgs);
        }
        if fee_bps > MAX_FEE_BPS {
            panic_with_error!(&e, RouterError::FeeTooHigh);
        }
        token::Client::new(&e, &token_in).transfer(&user, &me, &amount);
        let aggregator: Address = e.storage().instance().get(&Key::Aggregator).unwrap();
        // The fee stays here (fee_to = this contract).
        let s = swap_with_fee(&e, &aggregator, &token_in, amount, &token_out, min_out, &routes, fee_bps, &me)
            .unwrap_or_else(|| panic_with_error!(&e, RouterError::BadArgs));
        if s.net < min_out || s.net <= 0 {
            panic_with_error!(&e, RouterError::InsufficientOutput);
        }
        token::Client::new(&e, &token_out).transfer(&me, &user, &s.net);
        if s.unspent > 0 {
            token::Client::new(&e, &token_in).transfer(&me, &user, &s.unspent);
        }
        Swapped { user, token_in, token_out, amount_in: amount - s.unspent, amount_out: s.net, fee: s.fee }.publish(&e);
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        s.net
    }

    /// Move accrued fees of `token` out (admin).
    pub fn claim(e: Env, token: Address, amount: i128, to: Address) {
        admin(&e).require_auth();
        let me = e.current_contract_address();
        if amount <= 0 || to == me {
            panic_with_error!(&e, RouterError::BadArgs);
        }
        token::Client::new(&e, &token).transfer(&me, &to, &amount);
        Claimed { token, amount, to }.publish(&e);
        extend_ttl(&e);
    }

    /// Point at a new aggregator (admin), e.g. when Soroswap redeploys it.
    pub fn set_aggregator(e: Env, aggregator: Address) {
        admin(&e).require_auth();
        set_agg(&e, &aggregator);
        AggregatorChanged { aggregator }.publish(&e);
        extend_ttl(&e);
    }

    /// Propose a new admin (admin); it takes over once it calls accept_admin.
    pub fn set_admin(e: Env, new_admin: Address) {
        admin(&e).require_auth();
        if new_admin == e.current_contract_address() {
            panic_with_error!(&e, RouterError::BadArgs);
        }
        e.storage().instance().set(&Key::PendingAdmin, &new_admin);
        extend_ttl(&e);
    }

    /// The proposed admin accepts the role.
    pub fn accept_admin(e: Env) {
        let pending: Address =
            e.storage().instance().get(&Key::PendingAdmin).unwrap_or_else(|| panic_with_error!(&e, RouterError::NoPendingAdmin));
        pending.require_auth();
        e.storage().instance().set(&Key::Admin, &pending);
        e.storage().instance().remove(&Key::PendingAdmin);
        AdminChanged { admin: pending }.publish(&e);
        extend_ttl(&e);
    }

    /// Pending admin proposed via `set_admin`.
    pub fn pending_admin(e: Env) -> Option<Address> {
        e.storage().instance().get(&Key::PendingAdmin)
    }

    /// (admin, aggregator).
    pub fn config(e: Env) -> (Address, Address) {
        (admin(&e), e.storage().instance().get(&Key::Aggregator).unwrap())
    }
}
