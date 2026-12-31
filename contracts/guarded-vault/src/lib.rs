#![no_std]
//! # Guarded Vault (demo consumer)
//!
//! Shows how a lending app uses Price Guard: before it records a position, it asks the guard
//! for a safe price. If the oracles are stale or disagree, the call fails and nothing is
//! written. This is accounting only (no tokens move) so the demo stays focused on the guard.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, xdr::ScErrorType, Address, Env, Symbol,
};

/// Same shape as `price_guard::GuardedPrice`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardedPrice {
    pub price: i128,
    pub decimals: u32,
    pub timestamp: u64,
    pub sources_used: u32,
}

#[contractclient(name = "PriceGuardClient")]
pub trait PriceGuardInterface {
    fn get_price(env: Env, feed: Symbol) -> GuardedPrice;
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    /// Collateral in units of the feed's base asset, 7 decimals (Stellar convention).
    pub collateral: i128,
    /// Max borrow in quote units, 7 decimals.
    pub max_borrow: i128,
    /// Guarded price used (14 decimals).
    pub price: i128,
    pub sources_used: u32,
    pub opened_at: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidConfig = 2,
    /// The guard could not be reached or failed for an unknown reason.
    PriceUnavailable = 11,
    /// Guard: not enough fresh oracle readings.
    PriceStale = 12,
    /// Guard: oracles disagree beyond the allowed deviation.
    PriceDivergent = 13,
}

#[contracttype]
enum DataKey {
    Guard,
    Feed,
    LtvBps,
    Position(Address),
}

#[contractevent(topics = ["opened"])]
pub struct Opened {
    #[topic]
    pub user: Address,
    pub collateral: i128,
    pub max_borrow: i128,
    pub price: i128,
}

const DAY_LEDGERS: u32 = 17_280;

#[contract]
pub struct GuardedVault;

#[contractimpl]
impl GuardedVault {
    pub fn __constructor(env: Env, guard: Address, feed: Symbol, ltv_bps: u32) {
        if ltv_bps == 0 || ltv_bps > 10_000 {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Guard, &guard);
        s.set(&DataKey::Feed, &feed);
        s.set(&DataKey::LtvBps, &ltv_bps);
    }

    /// Max borrow for `collateral` (7 decimals) at the guarded price. Read-only.
    pub fn quote(env: Env, collateral: i128) -> i128 {
        if collateral <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let p = safe_price(&env);
        max_borrow(&env, collateral, p.price)
    }

    /// Record a position for `user`. Fails (and writes nothing) if the price is unsafe.
    pub fn open(env: Env, user: Address, collateral: i128) -> Position {
        user.require_auth();
        if collateral <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let p = safe_price(&env);
        let pos = Position {
            collateral,
            max_borrow: max_borrow(&env, collateral, p.price),
            price: p.price,
            sources_used: p.sources_used,
            opened_at: env.ledger().timestamp(),
        };
        let key = DataKey::Position(user.clone());
        env.storage().persistent().set(&key, &pos);
        env.storage().persistent().extend_ttl(&key, 7 * DAY_LEDGERS, 30 * DAY_LEDGERS);
        env.storage().instance().extend_ttl(7 * DAY_LEDGERS, 30 * DAY_LEDGERS);
        Opened {
            user,
            collateral,
            max_borrow: pos.max_borrow,
            price: pos.price,
        }
        .publish(&env);
        pos
    }

    pub fn position(env: Env, user: Address) -> Option<Position> {
        env.storage().persistent().get(&DataKey::Position(user))
    }

    pub fn config(env: Env) -> (Address, Symbol, u32) {
        let s = env.storage().instance();
        (
            s.get(&DataKey::Guard).unwrap(),
            s.get(&DataKey::Feed).unwrap(),
            s.get(&DataKey::LtvBps).unwrap(),
        )
    }
}

fn safe_price(env: &Env) -> GuardedPrice {
    let s = env.storage().instance();
    let guard: Address = s.get(&DataKey::Guard).unwrap();
    let feed: Symbol = s.get(&DataKey::Feed).unwrap();
    match PriceGuardClient::new(env, &guard).try_get_price(&feed) {
        Ok(Ok(p)) => p,
        Err(Ok(e)) if e.is_type(ScErrorType::Contract) => match e.get_code() {
            2 => panic_with_error!(env, Error::PriceStale),
            3 => panic_with_error!(env, Error::PriceDivergent),
            _ => panic_with_error!(env, Error::PriceUnavailable),
        },
        _ => panic_with_error!(env, Error::PriceUnavailable),
    }
}

/// collateral (7d) * price (14d) / 1e14 * ltv / 1e4  ->  quote units (7d)
fn max_borrow(env: &Env, collateral: i128, price: i128) -> i128 {
    let ltv: u32 = env.storage().instance().get(&DataKey::LtvBps).unwrap();
    let value = collateral
        .checked_mul(price)
        .map(|v| v / 100_000_000_000_000)
        .unwrap_or_else(|| panic_with_error!(env, Error::InvalidAmount));
    value * ltv as i128 / 10_000
}

#[cfg(test)]
mod test;
