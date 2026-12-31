#![no_std]
//! A minimal SEP-40 price feed for testnet demos and tests.
//!
//! Real feeds (Reflector, RedStone) are read-only for us, so on testnet we cannot make them
//! go stale or disagree on purpose. This contract exposes the same read interface
//! (`decimals`, `lastprice`) plus an admin-only `set_price`, so the demo can show the guard
//! rejecting a stale or manipulated source.

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(soroban_sdk::Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
enum DataKey {
    Admin,
    Decimals,
    Price(Asset),
}

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn __constructor(env: Env, admin: Address, decimals: u32) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Decimals, &decimals);
    }

    /// Admin sets the latest price. `timestamp` is unix seconds.
    pub fn set_price(env: Env, asset: Asset, price: i128, timestamp: u64) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let key = DataKey::Price(asset);
        env.storage().persistent().set(&key, &PriceData { price, timestamp });
        env.storage().persistent().extend_ttl(&key, 17_280, 518_400);
        env.storage().instance().extend_ttl(17_280, 518_400);
    }

    pub fn decimals(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Decimals).unwrap_or(14)
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().persistent().get(&DataKey::Price(asset))
    }
}
