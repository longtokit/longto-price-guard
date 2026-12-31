#![no_std]
//! # Price Guard
//!
//! Reads one price from several SEP-40 oracles (Reflector, RedStone, or any contract with
//! `decimals()` + `lastprice(asset)`), and only returns a price when enough of them are
//! fresh and agree with each other.
//!
//! For each feed the admin configures:
//! - `sources`: oracle contract + the asset key that oracle uses for this feed
//!   (+ an optional per-source staleness limit)
//! - `max_age_secs`: a reading older than this is ignored (stale)
//! - `max_deviation_bps`: every fresh reading must be within this distance of the median
//! - `min_sources`: how many fresh readings are needed before any price is returned
//!
//! `get_price` returns the median (normalised to 14 decimals) or fails with a typed error.
//! `check` never fails: it returns a full report (one line per source) for dashboards
//! and off-chain agents.

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, Address, Env, Symbol, Vec,
};

/// Every price leaves the guard with this many decimals.
pub const PRICE_DECIMALS: u32 = 14;
/// Hard cap on sources per feed (keeps the median cheap and bounded).
pub const MAX_SOURCES: u32 = 8;
/// A reading dated further than this into the future is treated as invalid.
const MAX_CLOCK_SKEW_SECS: u64 = 60;
/// Timestamps above this are assumed to be milliseconds and converted to seconds.
const MS_THRESHOLD: u64 = 100_000_000_000;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 7 * DAY_LEDGERS;
const TTL_EXTEND: u32 = 30 * DAY_LEDGERS;

// ---------- SEP-40 interface (same XDR shape as Reflector / RedStone) ----------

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

#[contractclient(name = "Sep40Client")]
pub trait Sep40 {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

// ---------- Types ----------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Source {
    pub oracle: Address,
    pub asset: Asset,
    /// Per-source staleness limit in seconds; 0 = use the feed's `max_age_secs`.
    /// Lets slow push oracles (e.g. Chainlink: 24 h heartbeat, updates on 0.5% moves) sit
    /// next to fast ones without loosening the limit for everybody.
    pub max_age_secs: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FeedConfig {
    pub sources: Vec<Source>,
    pub max_age_secs: u64,
    pub max_deviation_bps: u32,
    pub min_sources: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum SourceStatus {
    /// Fresh and within `max_deviation_bps` of the median.
    Ok = 0,
    /// Older than `max_age_secs`.
    Stale = 1,
    /// The oracle has no price for this asset.
    Missing = 2,
    /// The call failed, or the price/timestamp is invalid (<= 0, in the future).
    Invalid = 3,
    /// Fresh but too far from the median.
    Outlier = 4,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum GuardStatus {
    Ok = 0,
    NotEnoughFreshSources = 1,
    Divergence = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SourceReading {
    pub oracle: Address,
    pub status: SourceStatus,
    /// Normalised to PRICE_DECIMALS. 0 when Missing/Invalid.
    pub price: i128,
    /// Unix seconds. 0 when Missing/Invalid.
    pub timestamp: u64,
    /// Distance from the median in basis points (fresh readings only).
    pub deviation_bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardReport {
    pub feed: Symbol,
    pub status: GuardStatus,
    /// Median of fresh readings (PRICE_DECIMALS). 0 if there were none.
    pub median: i128,
    pub fresh_count: u32,
    pub checked_at: u64,
    pub readings: Vec<SourceReading>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GuardedPrice {
    pub price: i128,
    pub decimals: u32,
    /// Oldest timestamp among the readings that were used.
    pub timestamp: u64,
    pub sources_used: u32,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    FeedNotConfigured = 1,
    NotEnoughFreshSources = 2,
    Divergence = 3,
    InvalidConfig = 4,
}

#[contracttype]
enum DataKey {
    Admin,
    Feed(Symbol),
}

#[contractevent(topics = ["feed_set"])]
pub struct FeedSet {
    #[topic]
    pub feed: Symbol,
    pub sources: u32,
    pub max_age_secs: u64,
    pub max_deviation_bps: u32,
    pub min_sources: u32,
}

// ---------- Contract ----------

#[contract]
pub struct PriceGuard;

#[contractimpl]
impl PriceGuard {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
    }

    pub fn admin(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    /// Create or replace a feed. Admin only.
    pub fn set_feed(env: Env, feed: Symbol, config: FeedConfig) {
        Self::admin(env.clone()).require_auth();
        let n = config.sources.len();
        if n == 0
            || n > MAX_SOURCES
            || config.min_sources == 0
            || config.min_sources > n
            || config.max_age_secs == 0
            || config.max_deviation_bps == 0
            || config.max_deviation_bps > 10_000
        {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let key = DataKey::Feed(feed.clone());
        env.storage().persistent().set(&key, &config);
        env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        FeedSet {
            feed,
            sources: n,
            max_age_secs: config.max_age_secs,
            max_deviation_bps: config.max_deviation_bps,
            min_sources: config.min_sources,
        }
        .publish(&env);
    }

    pub fn feed(env: Env, feed: Symbol) -> Option<FeedConfig> {
        env.storage().persistent().get(&DataKey::Feed(feed))
    }

    /// Full report, never fails (except for an unknown feed).
    pub fn check(env: Env, feed: Symbol) -> GuardReport {
        let config = Self::load(&env, &feed);
        evaluate(&env, feed, &config)
    }

    /// The safe price, or a typed error. This is what lending / swap contracts call.
    pub fn get_price(env: Env, feed: Symbol) -> GuardedPrice {
        let config = Self::load(&env, &feed);
        let report = evaluate(&env, feed, &config);
        match report.status {
            GuardStatus::NotEnoughFreshSources => {
                panic_with_error!(&env, Error::NotEnoughFreshSources)
            }
            GuardStatus::Divergence => panic_with_error!(&env, Error::Divergence),
            GuardStatus::Ok => {}
        }
        let mut oldest = u64::MAX;
        for r in report.readings.iter() {
            if r.status == SourceStatus::Ok && r.timestamp < oldest {
                oldest = r.timestamp;
            }
        }
        GuardedPrice {
            price: report.median,
            decimals: PRICE_DECIMALS,
            timestamp: oldest,
            sources_used: report.fresh_count,
        }
    }
}

impl PriceGuard {
    fn load(env: &Env, feed: &Symbol) -> FeedConfig {
        let key = DataKey::Feed(feed.clone());
        match env.storage().persistent().get::<_, FeedConfig>(&key) {
            Some(c) => {
                env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
                c
            }
            None => panic_with_error!(env, Error::FeedNotConfigured),
        }
    }
}

// ---------- Pure logic ----------

fn evaluate(env: &Env, feed: Symbol, config: &FeedConfig) -> GuardReport {
    let now = env.ledger().timestamp();
    let mut readings: Vec<SourceReading> = Vec::new(env);
    let mut fresh = [0i128; MAX_SOURCES as usize];
    let mut fresh_count: usize = 0;

    for source in config.sources.iter() {
        let max_age = if source.max_age_secs > 0 {
            source.max_age_secs
        } else {
            config.max_age_secs
        };
        let reading = read_source(env, &source, now, max_age);
        if reading.status == SourceStatus::Ok && fresh_count < fresh.len() {
            fresh[fresh_count] = reading.price;
            fresh_count += 1;
        }
        readings.push_back(reading);
    }

    let median = median(&mut fresh[..fresh_count]);
    let mut status = if (fresh_count as u32) < config.min_sources {
        GuardStatus::NotEnoughFreshSources
    } else {
        GuardStatus::Ok
    };

    // Mark outliers: any fresh reading too far from the median blocks the price.
    if fresh_count > 0 {
        for i in 0..readings.len() {
            let mut r = readings.get_unchecked(i);
            if r.status != SourceStatus::Ok {
                continue;
            }
            r.deviation_bps = deviation_bps(r.price, median);
            if r.deviation_bps > config.max_deviation_bps {
                r.status = SourceStatus::Outlier;
                if status == GuardStatus::Ok {
                    status = GuardStatus::Divergence;
                }
            }
            readings.set(i, r);
        }
    }

    GuardReport {
        feed,
        status,
        median,
        fresh_count: fresh_count as u32,
        checked_at: now,
        readings,
    }
}

fn read_source(env: &Env, source: &Source, now: u64, max_age: u64) -> SourceReading {
    let empty = |status| SourceReading {
        oracle: source.oracle.clone(),
        status,
        price: 0,
        timestamp: 0,
        deviation_bps: 0,
    };
    let client = Sep40Client::new(env, &source.oracle);

    // try_* so that one broken oracle cannot take the whole guard down.
    let decimals = match client.try_decimals() {
        Ok(Ok(d)) => d,
        _ => return empty(SourceStatus::Invalid),
    };
    let data = match client.try_lastprice(&source.asset) {
        Ok(Ok(Some(d))) => d,
        Ok(Ok(None)) => return empty(SourceStatus::Missing),
        _ => return empty(SourceStatus::Invalid),
    };

    let ts = if data.timestamp > MS_THRESHOLD {
        data.timestamp / 1000
    } else {
        data.timestamp
    };
    let price = match normalise(data.price, decimals) {
        Some(p) if p > 0 => p,
        _ => return empty(SourceStatus::Invalid),
    };
    if ts == 0 || ts > now.saturating_add(MAX_CLOCK_SKEW_SECS) {
        return empty(SourceStatus::Invalid);
    }
    let status = if now.saturating_sub(ts) > max_age {
        SourceStatus::Stale
    } else {
        SourceStatus::Ok
    };
    SourceReading {
        oracle: source.oracle.clone(),
        status,
        price,
        timestamp: ts,
        deviation_bps: 0,
    }
}

/// Rescale `price` from `decimals` to PRICE_DECIMALS. None on overflow or absurd decimals.
pub fn normalise(price: i128, decimals: u32) -> Option<i128> {
    if decimals > 38 {
        return None;
    }
    if decimals == PRICE_DECIMALS {
        Some(price)
    } else if decimals < PRICE_DECIMALS {
        price.checked_mul(10i128.checked_pow(PRICE_DECIMALS - decimals)?)
    } else {
        Some(price / 10i128.checked_pow(decimals - PRICE_DECIMALS)?)
    }
}

/// Median of a small slice (sorted in place). 0 for an empty slice.
pub fn median(values: &mut [i128]) -> i128 {
    let n = values.len();
    if n == 0 {
        return 0;
    }
    // insertion sort: n <= MAX_SOURCES
    for i in 1..n {
        let mut j = i;
        while j > 0 && values[j - 1] > values[j] {
            values.swap(j - 1, j);
            j -= 1;
        }
    }
    if n % 2 == 1 {
        values[n / 2]
    } else {
        let (a, b) = (values[n / 2 - 1], values[n / 2]);
        a / 2 + b / 2 + (a % 2 + b % 2) / 2
    }
}

/// |price - median| / median in basis points, saturating at u32::MAX.
pub fn deviation_bps(price: i128, median: i128) -> u32 {
    if median <= 0 {
        return u32::MAX;
    }
    let diff = (price - median).unsigned_abs();
    let bps = diff.saturating_mul(10_000) / median.unsigned_abs();
    if bps > u32::MAX as u128 {
        u32::MAX
    } else {
        bps as u32
    }
}

#[cfg(test)]
mod test;
