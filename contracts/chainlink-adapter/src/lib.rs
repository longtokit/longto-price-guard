#![no_std]
//! # Chainlink → SEP-40 adapter
//!
//! Chainlink Data Feeds on Stellar are served by one proxy contract and selected by a 32-byte
//! `data_id`; the proxy is not SEP-40 (`latest_round(data_id, decimals) -> Round`). This adapter
//! maps SEP-40 asset keys to Chainlink data_ids and exposes `decimals()` + `lastprice(asset)`, so
//! Price Guard (or any SEP-40 consumer) can use Chainlink next to Reflector and RedStone.
//!
//! The adapter adds no trust: it only re-shapes the proxy's answer. If the proxy errors, has no
//! data, or the answer does not fit in i128, `lastprice` returns `None` and the guard marks the
//! source `Missing`.

use soroban_sdk::{
    contract, contractclient, contractevent, contractimpl, contracttype, Address, BytesN, Env,
    Symbol, I256,
};

/// Chainlink stores every answer at 18 decimals; we ask for (and report) 18.
pub const DECIMALS: u32 = 18;

// ---------- Chainlink DataFeedsProxy interface ----------

#[contracttype]
#[derive(Clone, Debug)]
pub struct Round {
    pub round_id: u64,
    pub answer: I256,
    pub timestamp: u64,
}

#[contractclient(name = "DataFeedsProxyClient")]
pub trait DataFeedsProxy {
    fn latest_round(env: Env, data_id: BytesN<32>, decimals: u32) -> Round;
}

// ---------- SEP-40 types (same XDR as price_guard / Reflector) ----------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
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
    Proxy,
    DataId(Asset),
}

#[contractevent(topics = ["mapped"])]
pub struct Mapped {
    pub asset: Asset,
    pub data_id: BytesN<32>,
}

const DAY_LEDGERS: u32 = 17_280;

#[contract]
pub struct ChainlinkAdapter;

#[contractimpl]
impl ChainlinkAdapter {
    pub fn __constructor(env: Env, admin: Address, proxy: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Proxy, &proxy);
    }

    /// Map a SEP-40 asset key to a Chainlink data_id. Admin only.
    pub fn set_data_id(env: Env, asset: Asset, data_id: BytesN<32>) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let key = DataKey::DataId(asset.clone());
        env.storage().persistent().set(&key, &data_id);
        env.storage().persistent().extend_ttl(&key, 7 * DAY_LEDGERS, 30 * DAY_LEDGERS);
        env.storage().instance().extend_ttl(7 * DAY_LEDGERS, 30 * DAY_LEDGERS);
        Mapped { asset, data_id }.publish(&env);
    }

    pub fn data_id(env: Env, asset: Asset) -> Option<BytesN<32>> {
        env.storage().persistent().get(&DataKey::DataId(asset))
    }

    pub fn proxy(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Proxy).unwrap()
    }

    // ----- SEP-40 read interface -----

    pub fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let data_id: BytesN<32> = env.storage().persistent().get(&DataKey::DataId(asset))?;
        let proxy = Self::proxy(env.clone());
        let round = match DataFeedsProxyClient::new(&env, &proxy).try_latest_round(&data_id, &DECIMALS) {
            Ok(Ok(r)) => r,
            _ => return None,
        };
        let price = round.answer.to_i128()?;
        Some(PriceData { price, timestamp: round.timestamp })
    }
}

#[cfg(test)]
mod test;
