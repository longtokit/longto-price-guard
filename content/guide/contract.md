# Use the contract

Call the guard from your own Soroban contract. It is open to everyone and needs no subscription.

```rust
use soroban_sdk::{contractclient, contracttype, Env, Symbol};

#[contracttype]
pub struct GuardedPrice {
    pub price: i128,       // 14 decimals
    pub decimals: u32,
    pub timestamp: u64,    // oldest reading used
    pub sources_used: u32,
}

#[contractclient(name = "PriceGuardClient")]
pub trait PriceGuard {
    fn get_price(env: Env, feed: Symbol) -> GuardedPrice;
}

let p = PriceGuardClient::new(&env, &guard_id).get_price(&Symbol::new(&env, "EURUSD_LIVE"));
```

If the price is unsafe, the call fails and your transaction is rolled back. To handle the refusal yourself, use `try_get_price`. `contracts/guarded-vault` in the repository shows how.

## Testnet addresses

| Contract | ID |
|---|---|
| `price_guard` | `CBSBQOB6FCAWBZHLAWIAVRFYJWJLDDBX2Q2TYE5CCEXLLB2RBQVM76E4` |
| `guarded_vault` (example) | `CB3LMSC3MVZLPU74E5NDVHUZCTTVJOK2YFVRDG564ECEDWDVPNEZYT6C` |
| `chainlink_adapter` | `CA2MIJK5RXBIJEWNYS7E7PG4633UHKC7CJWVXSWWXINGUT7G3W4ACI2N` |

## Functions

| Function | Who | What |
|---|---|---|
| `get_price(feed)` | Anyone | The safe price, or an error |
| `check(feed)` | Anyone | Full report for each source |
| `feed(feed)` | Anyone | The feed's settings |
| `set_feed(feed, config)` | Admin | Creates or replaces a feed |

## Errors

| Code | Name |
|---|---|
| 1 | `FeedNotConfigured` |
| 2 | `NotEnoughFreshSources` |
| 3 | `Divergence` |
| 4 | `InvalidConfig` |

The admin of the shared testnet guard can change its feeds. For your own sources and limits, deploy your own copy.
