#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger},
    Address, BytesN, Env, Symbol, I256,
};

const NOW: u64 = 1_800_000_000;

/// Stand-in for Chainlink's DataFeedsProxy: one stored round, or a panic for "no data".
#[contract]
struct FakeProxy;

#[contracttype]
enum FakeKey {
    Round,
}

#[contractimpl]
impl FakeProxy {
    pub fn put(env: Env, answer: I256, timestamp: u64) {
        env.storage().instance().set(&FakeKey::Round, &Round { round_id: 7, answer, timestamp });
    }
    pub fn latest_round(env: Env, _data_id: BytesN<32>, decimals: u32) -> Round {
        assert_eq!(decimals, 18);
        env.storage().instance().get(&FakeKey::Round).expect("NoDataPresent")
    }
}

fn eur(env: &Env) -> Asset {
    Asset::Other(Symbol::new(env, "EUR"))
}

fn setup<'a>() -> (Env, ChainlinkAdapterClient<'a>, FakeProxyClient<'a>) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let proxy_id = env.register(FakeProxy, ());
    let adapter_id = env.register(ChainlinkAdapter, (admin, proxy_id.clone()));
    (env.clone(), ChainlinkAdapterClient::new(&env, &adapter_id), FakeProxyClient::new(&env, &proxy_id))
}

#[test]
fn maps_asset_to_data_id_and_returns_price() {
    let (env, adapter, proxy) = setup();
    let id = BytesN::from_array(&env, &[1u8; 32]);
    adapter.set_data_id(&eur(&env), &id);
    // 1.1712 with 18 decimals
    proxy.put(&I256::from_i128(&env, 1_171_200_000_000_000_000), &(NOW - 60));
    assert_eq!(adapter.decimals(), 18);
    assert_eq!(
        adapter.lastprice(&eur(&env)),
        Some(PriceData { price: 1_171_200_000_000_000_000, timestamp: NOW - 60 })
    );
}

#[test]
fn unknown_asset_or_proxy_error_is_none() {
    let (env, adapter, _proxy) = setup();
    assert_eq!(adapter.lastprice(&eur(&env)), None); // not mapped
    adapter.set_data_id(&eur(&env), &BytesN::from_array(&env, &[2u8; 32]));
    assert_eq!(adapter.lastprice(&eur(&env)), None); // proxy has no data -> panics -> None
}

#[test]
fn works_as_a_price_guard_source() {
    use price_guard::{Asset as GAsset, FeedConfig, GuardStatus, PriceGuard, PriceGuardClient, Source};
    let (env, adapter, proxy) = setup();
    adapter.set_data_id(&eur(&env), &BytesN::from_array(&env, &[3u8; 32]));
    proxy.put(&I256::from_i128(&env, 1_171_200_000_000_000_000), &(NOW - 20_000));

    let admin = Address::generate(&env);
    let guard = PriceGuardClient::new(&env, &env.register(PriceGuard, (admin,)));
    let feed = Symbol::new(&env, "EURUSD");
    let mut sources = soroban_sdk::Vec::new(&env);
    sources.push_back(Source {
        oracle: adapter.address.clone(),
        asset: GAsset::Other(Symbol::new(&env, "EUR")),
        max_age_secs: 90_000, // Chainlink heartbeat is 24 h
    });
    guard.set_feed(&feed, &FeedConfig { sources, max_age_secs: 900, max_deviation_bps: 200, min_sources: 1 });
    let p = guard.get_price(&feed);
    assert_eq!(p.price, 117_120_000_000_000); // normalised 18 -> 14 decimals
    assert_eq!(guard.check(&feed).status, GuardStatus::Ok);
}
