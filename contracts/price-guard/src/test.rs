#![cfg(test)]
extern crate std;

use super::*;
use mock_oracle::{Asset as MAsset, MockOracle, MockOracleClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Address, Env, Symbol,
};

const NOW: u64 = 1_800_000_000;

fn cerr(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

struct Setup<'a> {
    env: Env,
    guard: PriceGuardClient<'a>,
    oracles: std::vec::Vec<MockOracleClient<'a>>,
    feed: Symbol,
}

fn sym(env: &Env) -> Symbol {
    Symbol::new(env, "EUR")
}

/// Three mock oracles with different decimals (14, 7, 18) to exercise normalisation.
fn setup<'a>(min_sources: u32) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);

    let mut oracles = std::vec::Vec::new();
    let mut sources = Vec::new(&env);
    for decimals in [14u32, 7, 18] {
        let id = env.register(MockOracle, (admin.clone(), decimals));
        oracles.push(MockOracleClient::new(&env, &id));
        sources.push_back(Source {
            oracle: id,
            asset: Asset::Other(sym(&env)),
            max_age_secs: 0,
        });
    }

    let guard_id = env.register(PriceGuard, (admin.clone(),));
    let guard = PriceGuardClient::new(&env, &guard_id);
    let feed = Symbol::new(&env, "EURUSD");
    guard.set_feed(
        &feed,
        &FeedConfig {
            sources,
            max_age_secs: 900,
            max_deviation_bps: 200, // 2%
            min_sources,
        },
    );
    Setup { env, guard, oracles, feed }
}

/// price given as a human number * 1e4 (e.g. 1.0850 -> 10850), set with each oracle's decimals.
fn set(s: &Setup, idx: usize, price_e4: i128, ts: u64) {
    let decimals = [14u32, 7, 18][idx];
    let raw = if decimals >= 4 {
        price_e4 * 10i128.pow(decimals - 4)
    } else {
        price_e4
    };
    s.oracles[idx].set_price(&MAsset::Other(sym(&s.env)), &raw, &ts);
}

fn e14(price_e4: i128) -> i128 {
    price_e4 * 10i128.pow(10)
}

#[test]
fn returns_median_when_sources_agree() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10860, NOW - 20);
    set(&s, 2, 10840, NOW - 30);
    let p = s.guard.get_price(&s.feed);
    assert_eq!(p.price, e14(10850));
    assert_eq!(p.decimals, 14);
    assert_eq!(p.sources_used, 3);
    assert_eq!(p.timestamp, NOW - 30);
}

#[test]
fn ignores_stale_source_if_enough_remain() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10860, NOW - 10);
    set(&s, 2, 99999, NOW - 5_000); // stale and wildly off: must not matter
    let p = s.guard.get_price(&s.feed);
    assert_eq!(p.sources_used, 2);
    assert_eq!(p.price, e14(10855));
    let r = s.guard.check(&s.feed);
    assert_eq!(r.readings.get(2).unwrap().status, SourceStatus::Stale);
}

#[test]
fn rejects_when_too_few_fresh_sources() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10860, NOW - 5_000);
    // oracle 2 never set -> Missing
    let res = s.guard.try_get_price(&s.feed);
    assert_eq!(res, Err(Ok(cerr(Error::NotEnoughFreshSources))));
    let r = s.guard.check(&s.feed);
    assert_eq!(r.status, GuardStatus::NotEnoughFreshSources);
    assert_eq!(r.readings.get(1).unwrap().status, SourceStatus::Stale);
    assert_eq!(r.readings.get(2).unwrap().status, SourceStatus::Missing);
}

#[test]
fn rejects_divergent_source() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10860, NOW - 10);
    set(&s, 2, 12000, NOW - 10); // +10.6% vs median
    assert_eq!(s.guard.try_get_price(&s.feed), Err(Ok(cerr(Error::Divergence))));
    let r = s.guard.check(&s.feed);
    assert_eq!(r.status, GuardStatus::Divergence);
    let outlier = r.readings.get(2).unwrap();
    assert_eq!(outlier.status, SourceStatus::Outlier);
    assert!(outlier.deviation_bps > 1000);
}

#[test]
fn rejects_future_and_non_positive_prices() {
    let s = setup(1);
    set(&s, 0, 10850, NOW + 3_600); // future
    set(&s, 1, 0, NOW);             // zero price
    set(&s, 2, 10850, NOW - 1);
    let r = s.guard.check(&s.feed);
    assert_eq!(r.readings.get(0).unwrap().status, SourceStatus::Invalid);
    assert_eq!(r.readings.get(1).unwrap().status, SourceStatus::Invalid);
    assert_eq!(r.status, GuardStatus::Ok);
    assert_eq!(r.fresh_count, 1);
}

#[test]
fn accepts_millisecond_timestamps() {
    let s = setup(3);
    set(&s, 0, 10850, (NOW - 10) * 1000);
    set(&s, 1, 10850, NOW - 10);
    set(&s, 2, 10850, NOW - 10);
    let p = s.guard.get_price(&s.feed);
    assert_eq!(p.sources_used, 3);
    assert_eq!(p.timestamp, NOW - 10);
}

#[test]
fn broken_oracle_does_not_break_guard() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10850, NOW - 10);
    // replace source 2 with an address that is not a contract
    let mut cfg = s.guard.feed(&s.feed).unwrap();
    let bogus = Address::generate(&s.env);
    cfg.sources.set(
        2,
        Source { oracle: bogus, asset: Asset::Other(sym(&s.env)), max_age_secs: 0 },
    );
    s.guard.set_feed(&s.feed, &cfg);
    let r = s.guard.check(&s.feed);
    assert_eq!(r.readings.get(2).unwrap().status, SourceStatus::Invalid);
    assert_eq!(s.guard.get_price(&s.feed).sources_used, 2);
}

#[test]
fn unknown_feed_and_bad_config_fail() {
    let s = setup(2);
    let other = Symbol::new(&s.env, "NOPE");
    assert_eq!(s.guard.try_check(&other), Err(Ok(cerr(Error::FeedNotConfigured))));
    let bad = FeedConfig {
        sources: vec![&s.env],
        max_age_secs: 60,
        max_deviation_bps: 100,
        min_sources: 1,
    };
    assert_eq!(s.guard.try_set_feed(&other, &bad), Err(Ok(cerr(Error::InvalidConfig))));
}

#[test]
fn set_feed_requires_admin() {
    let s = setup(2);
    s.env.set_auths(&[]);
    let cfg = s.guard.feed(&s.feed).unwrap();
    assert!(s.guard.try_set_feed(&s.feed, &cfg).is_err());
}

#[test]
fn per_source_max_age_overrides_feed_default() {
    let s = setup(2);
    set(&s, 0, 10850, NOW - 10);
    set(&s, 1, 10850, NOW - 10);
    set(&s, 2, 10850, NOW - 20_000); // slow push oracle, 5.5 h old
    assert_eq!(s.guard.check(&s.feed).readings.get(2).unwrap().status, SourceStatus::Stale);
    let mut cfg = s.guard.feed(&s.feed).unwrap();
    let mut slow = cfg.sources.get(2).unwrap();
    slow.max_age_secs = 90_000; // 25 h, like a Chainlink heartbeat
    cfg.sources.set(2, slow);
    s.guard.set_feed(&s.feed, &cfg);
    let r = s.guard.check(&s.feed);
    assert_eq!(r.readings.get(2).unwrap().status, SourceStatus::Ok);
    assert_eq!(r.fresh_count, 3);
}

#[test]
fn math_helpers() {
    assert_eq!(median(&mut []), 0);
    assert_eq!(median(&mut [5]), 5);
    assert_eq!(median(&mut [9, 1, 5]), 5);
    assert_eq!(median(&mut [4, 1, 3, 2]), 2); // (2+3)/2 rounds down
    assert_eq!(median(&mut [7, 9]), 8);
    assert_eq!(deviation_bps(102, 100), 200);
    assert_eq!(deviation_bps(98, 100), 200);
    assert_eq!(deviation_bps(1, 0), u32::MAX);
    assert_eq!(normalise(1, 7), Some(10_000_000));
    assert_eq!(normalise(1_000_000_000_000_000_000, 18), Some(100_000_000_000_000));
    assert_eq!(normalise(i128::MAX, 0), None);
    assert_eq!(normalise(1, 39), None);
}
