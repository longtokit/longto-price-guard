#![cfg(test)]
extern crate std;

use super::*;
use mock_oracle::{Asset as MAsset, MockOracle, MockOracleClient};
use price_guard::{Asset, FeedConfig, PriceGuard, PriceGuardClient as GuardAdmin, Source};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Env, Symbol, Vec,
};

const NOW: u64 = 1_800_000_000;

fn cerr(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

fn setup<'a>() -> (Env, GuardedVaultClient<'a>, std::vec::Vec<MockOracleClient<'a>>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let asset = Symbol::new(&env, "XLM");

    let mut oracles = std::vec::Vec::new();
    let mut sources = Vec::new(&env);
    for _ in 0..3 {
        let id = env.register(MockOracle, (admin.clone(), 14u32));
        oracles.push(MockOracleClient::new(&env, &id));
        sources.push_back(Source { oracle: id, asset: Asset::Other(asset.clone()), max_age_secs: 0 });
    }
    let guard_id = env.register(PriceGuard, (admin.clone(),));
    let feed = Symbol::new(&env, "XLMUSD");
    GuardAdmin::new(&env, &guard_id).set_feed(
        &feed,
        &FeedConfig { sources, max_age_secs: 900, max_deviation_bps: 200, min_sources: 2 },
    );
    let vault_id = env.register(GuardedVault, (guard_id, feed, 5_000u32)); // 50% LTV
    (env.clone(), GuardedVaultClient::new(&env, &vault_id), oracles)
}

fn set(env: &Env, o: &MockOracleClient, price_14d: i128, ts: u64) {
    o.set_price(&MAsset::Other(Symbol::new(env, "XLM")), &price_14d, &ts);
}

const P: i128 = 40_000_000_000_000; // 0.40 USD with 14 decimals

#[test]
fn opens_position_with_safe_price() {
    let (env, vault, o) = setup();
    for x in &o {
        set(&env, x, P, NOW - 5);
    }
    let user = Address::generate(&env);
    // 1000 XLM (7d) at 0.40 = 400 USD; 50% LTV -> 200 USD (7d)
    let pos = vault.open(&user, &10_000_000_000);
    assert_eq!(pos.max_borrow, 2_000_000_000);
    assert_eq!(pos.sources_used, 3);
    assert_eq!(vault.position(&user), Some(pos));
    assert_eq!(vault.quote(&10_000_000_000), 2_000_000_000);
}

#[test]
fn blocks_when_oracles_diverge() {
    let (env, vault, o) = setup();
    set(&env, &o[0], P, NOW - 5);
    set(&env, &o[1], P, NOW - 5);
    set(&env, &o[2], P * 2, NOW - 5); // manipulated feed
    let user = Address::generate(&env);
    assert_eq!(vault.try_open(&user, &10_000_000_000), Err(Ok(cerr(Error::PriceDivergent))));
    assert_eq!(vault.position(&user), None);
}

#[test]
fn blocks_when_prices_are_stale() {
    let (env, vault, o) = setup();
    set(&env, &o[0], P, NOW - 5);
    set(&env, &o[1], P, NOW - 10_000);
    set(&env, &o[2], P, NOW - 10_000);
    assert_eq!(vault.try_quote(&1), Err(Ok(cerr(Error::PriceStale))));
}

#[test]
fn rejects_bad_amount() {
    let (env, vault, o) = setup();
    for x in &o {
        set(&env, x, P, NOW - 5);
    }
    let user = Address::generate(&env);
    assert_eq!(vault.try_open(&user, &0), Err(Ok(cerr(Error::InvalidAmount))));
}
