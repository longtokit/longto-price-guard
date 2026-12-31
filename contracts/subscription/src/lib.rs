#![no_std]
//! # Subscription
//!
//! Prepaid subscriptions to the hosted Price Guard service, paid in one SEP-41 token
//! (USDC in production, test XLM on testnet by default).
//!
//! - `payer` and `account` are separate, so an organisation's treasury can pay for the
//!   account that manages its API keys.
//! - Tokens go straight from the payer to the treasury. This contract never holds funds
//!   and never pulls a renewal on its own: every payment needs the payer's authorisation.
//! - The service (or any other contract) reads `subscription` / `is_active` to decide access.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token,
    Address, Env,
};

/// One billing period: 30 days.
pub const PERIOD_SECS: u64 = 30 * 86_400;
/// Most periods that can be bought in one call.
pub const MAX_PERIODS: u32 = 12;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
const TTL_EXTEND: u32 = 120 * DAY_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    /// Price of one period, in the token's smallest unit.
    pub price: i128,
    /// How many API keys the service should allow.
    pub seats: u32,
    /// Closed plans keep serving existing subscribers but cannot be bought.
    pub open: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Subscription {
    pub plan: u32,
    /// Unix seconds. Access ends at this instant.
    pub expires_at: u64,
    /// Lowest price paid per period for the remaining time; values the credit on a plan change.
    pub price: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidPlan = 1,
    PlanNotFound = 2,
    PlanClosed = 3,
    InvalidPeriods = 4,
    /// The plan now costs more than the payer agreed to.
    PriceTooHigh = 5,
    Overflow = 6,
}

#[contracttype]
enum DataKey {
    Admin,
    Token,
    Treasury,
    Plan(u32),
    Sub(Address),
}

#[contractevent(topics = ["plan_set"])]
pub struct PlanSet {
    #[topic]
    pub plan: u32,
    pub price: i128,
    pub seats: u32,
    pub open: bool,
}

#[contractevent(topics = ["subscribed"])]
pub struct Subscribed {
    #[topic]
    pub account: Address,
    pub payer: Address,
    pub plan: u32,
    pub periods: u32,
    pub amount: i128,
    pub expires_at: u64,
}

#[contract]
pub struct SubscriptionContract;

#[contractimpl]
impl SubscriptionContract {
    pub fn __constructor(env: Env, admin: Address, token: Address, treasury: Address) {
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Treasury, &treasury);
    }

    /// (admin, token, treasury)
    pub fn config(env: Env) -> (Address, Address, Address) {
        let s = env.storage().instance();
        (
            s.get(&DataKey::Admin).unwrap(),
            s.get(&DataKey::Token).unwrap(),
            s.get(&DataKey::Treasury).unwrap(),
        )
    }

    /// Create or replace a plan. Admin only.
    pub fn set_plan(env: Env, id: u32, plan: Plan) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        if id == 0 || plan.price <= 0 || plan.seats == 0 {
            panic_with_error!(&env, Error::InvalidPlan);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Plan(id), &plan);
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        PlanSet { plan: id, price: plan.price, seats: plan.seats, open: plan.open }.publish(&env);
    }

    pub fn plan(env: Env, id: u32) -> Option<Plan> {
        env.storage().instance().get(&DataKey::Plan(id))
    }

    /// Buy `periods` x 30 days of plan `id` for `account`.
    ///
    /// - Same plan, still active: the new time is added after the current expiry.
    /// - Other plan, still active: unused time is converted by value to the new plan. This
    ///   also needs `account`'s authorisation, so a stranger cannot move someone to another plan.
    /// - `max_total` caps what the payer can be charged if the price changes in between.
    pub fn subscribe(
        env: Env,
        payer: Address,
        account: Address,
        id: u32,
        periods: u32,
        max_total: i128,
    ) -> Subscription {
        payer.require_auth();
        if periods == 0 || periods > MAX_PERIODS {
            panic_with_error!(&env, Error::InvalidPeriods);
        }
        let plan = Self::plan(env.clone(), id)
            .unwrap_or_else(|| panic_with_error!(&env, Error::PlanNotFound));
        if !plan.open {
            panic_with_error!(&env, Error::PlanClosed);
        }
        let amount = plan
            .price
            .checked_mul(periods as i128)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));
        if amount > max_total {
            panic_with_error!(&env, Error::PriceTooHigh);
        }

        let now = env.ledger().timestamp();
        let key = DataKey::Sub(account.clone());
        let current: Option<Subscription> = env.storage().persistent().get(&key);
        let (credit, price) = match current {
            Some(c) if c.expires_at > now => {
                let left = c.expires_at - now;
                if c.plan == id {
                    (left, c.price.min(plan.price))
                } else {
                    if account != payer {
                        account.require_auth();
                    }
                    (convert(&env, left, c.price, plan.price), plan.price)
                }
            }
            _ => (0, plan.price),
        };
        let expires_at = (now + PERIOD_SECS * periods as u64)
            .checked_add(credit)
            .unwrap_or_else(|| panic_with_error!(&env, Error::Overflow));

        let sub = Subscription { plan: id, expires_at, price };
        env.storage().persistent().set(&key, &sub);
        env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        let s = env.storage().instance();
        s.extend_ttl(TTL_THRESHOLD, TTL_EXTEND);

        let token: Address = s.get(&DataKey::Token).unwrap();
        let treasury: Address = s.get(&DataKey::Treasury).unwrap();
        token::TokenClient::new(&env, &token).transfer(&payer, &treasury, &amount);

        Subscribed { account, payer, plan: id, periods, amount, expires_at }.publish(&env);
        sub
    }

    /// The stored subscription, active or expired.
    pub fn subscription(env: Env, account: Address) -> Option<Subscription> {
        env.storage().persistent().get(&DataKey::Sub(account))
    }

    pub fn is_active(env: Env, account: Address) -> bool {
        match Self::subscription(env.clone(), account) {
            Some(s) => s.expires_at > env.ledger().timestamp(),
            None => false,
        }
    }
}

/// Seconds left on the old plan -> seconds of the same value on the new plan.
fn convert(env: &Env, left: u64, old_price: i128, new_price: i128) -> u64 {
    (left as i128)
        .checked_mul(old_price)
        .and_then(|v| u64::try_from(v / new_price).ok())
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
}

#[cfg(test)]
mod test;
