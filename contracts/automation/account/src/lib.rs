#![no_std]
//! Seidar smart account — OpenZeppelin stellar-accounts (pinned rev), with
//! one change: the owner rule can't be removed or given an expiry.
//!
//! Deployed per user. The constructor installs one Default context rule (id
//! 0) whose only signer is the owner wallet (`Signer::Delegated(owner)`): the
//! owner can do anything, exactly like a normal wallet. Automation is added
//! later by the owner through OZ `add_context_rule`: a CallContract rule per
//! Blend pool / token, signed by the Seidar keeper key and constrained by the
//! Seidar guard policy (contracts/automation/guard). The keeper can never act
//! outside those rules.
//!
//! OZ lets an account remove (or expire) the last rule that can authorize
//! calls to itself, after which nothing — not even adding a rule back — can
//! ever be authorized again and every token in it is locked for good. One
//! wrong click in a front end would do that here, so rule 0 is permanent and
//! policy-free (a policy could refuse everything). The owner can still
//! rotate its key (add a signer to rule 0, then remove the old one).
//!
//! A keeper rule must never lose its guard: removing a rule's last policy is
//! refused (it would leave the keeper's signer unconstrained on the rule's
//! target). Disabling an automation removes the whole rule.
//!
//! Not upgradeable (no upgrade entry point): audit scope stays fixed; a new
//! version means a new account and an owner-signed migration.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl,
    crypto::Hash,
    panic_with_error, Address, BytesN, Env, Map, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{
    self, AuthDigestPreimage, AuthPayload, ContextRule, ContextRuleType, ExecutionEntryPoint, Signer, SmartAccount,
    SmartAccountError,
};

/// The owner's Default rule (the first rule the constructor adds).
pub const OWNER_RULE: u32 = 0;

const TTL_THRESHOLD: u32 = 17_280 * 29;
const TTL_EXTEND: u32 = 17_280 * 30;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AccountError {
    /// Rule 0 (the owner's) can't be removed, given an expiry or a policy.
    OwnerRule = 1,
    /// A rule's last policy can't be removed (remove the rule instead).
    LastPolicy = 2,
}

#[contract]
pub struct SeidarAccount;

#[contractimpl]
impl SeidarAccount {
    pub fn __constructor(e: &Env, owner: Address) {
        if owner == e.current_contract_address() {
            panic_with_error!(e, AccountError::OwnerRule);
        }
        let mut signers = Vec::new(e);
        signers.push_back(Signer::Delegated(owner));
        smart_account::add_context_rule(
            e,
            &ContextRuleType::Default,
            &String::from_str(e, "owner"),
            None,
            &signers,
            &Map::new(e),
        );
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }
}

#[contractimpl]
impl CustomAccountInterface for SeidarAccount {
    type Error = SmartAccountError;
    type Signature = AuthPayload;

    fn __check_auth(
        e: Env,
        signature_payload: Hash<32>,
        signatures: AuthPayload,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Self::Error> {
        e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        smart_account::do_check_auth(&e, &signature_payload, &signatures, &auth_contexts)
    }
}

#[contractimpl(contracttrait)]
impl SmartAccount for SeidarAccount {
    /// Rule 0 stays policy-free: a policy on it could refuse everything
    /// (bricking the account) or, once added, let its last signer go.
    fn add_policy(e: &Env, context_rule_id: u32, policy: Address, install_param: Val) -> u32 {
        if context_rule_id == OWNER_RULE {
            panic_with_error!(e, AccountError::OwnerRule);
        }
        e.current_contract_address().require_auth();
        smart_account::add_policy(e, context_rule_id, &policy, install_param)
    }

    /// A rule never loses its last policy: a keeper rule without the guard
    /// would let the keeper do anything on its target. Remove the whole rule
    /// (`remove_context_rule`) instead.
    fn remove_policy(e: &Env, context_rule_id: u32, policy_id: u32) {
        if smart_account::get_context_rule(e, context_rule_id).policy_ids.len() <= 1 {
            panic_with_error!(e, AccountError::LastPolicy);
        }
        e.current_contract_address().require_auth();
        smart_account::remove_policy(e, context_rule_id, policy_id);
    }

    fn remove_context_rule(e: &Env, context_rule_id: u32) {
        if context_rule_id == OWNER_RULE {
            panic_with_error!(e, AccountError::OwnerRule);
        }
        e.current_contract_address().require_auth();
        smart_account::remove_context_rule(e, context_rule_id);
    }

    fn update_context_rule_valid_until(e: &Env, context_rule_id: u32, valid_until: Option<u32>) -> ContextRule {
        if context_rule_id == OWNER_RULE && valid_until.is_some() {
            panic_with_error!(e, AccountError::OwnerRule);
        }
        e.current_contract_address().require_auth();
        smart_account::update_context_rule_valid_until(e, context_rule_id, valid_until)
    }
}

#[contractimpl(contracttrait)]
impl ExecutionEntryPoint for SeidarAccount {}
