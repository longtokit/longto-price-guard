# How it works

Every answer comes from the `price_guard` contract. The API only reads it.

## The checks, in order

1. **Read** each source: `decimals()` and `lastprice(asset)`. If a call fails, that source is marked `INVALID` and the others continue.
2. **Normalise** the price to 14 decimals and the timestamp to seconds.
3. **Drop** readings that are too old, more than 60 seconds in the future, zero or negative.
4. **Count** what is left. Below `min_sources`, the guard refuses.
5. **Take the median** of the fresh readings.
6. **Compare** each fresh reading with the median. If any is further away than `max_deviation_bps`, the guard refuses.

## Results

| Status | Meaning | `get_price` |
|---|---|---|
| `OK` | Enough fresh sources and they agree | Returns the median |
| `NOT_ENOUGH_FRESH_SOURCES` | Too many are stale, missing or invalid | Error 2 |
| `DIVERGENCE` | At least one fresh source is too far away | Error 3 |

Each source also has its own status: `OK`, `STALE`, `MISSING`, `INVALID` or `OUTLIER`.

## The testnet feeds

| Setting | `EURUSD_LIVE` | `EURUSD` (sandbox) |
|---|---|---|
| Sources | Chainlink EURC/USD, Reflector FX | The same two, plus mock A and mock B |
| Maximum age | 15 minutes; 25 hours for Chainlink | The same |
| Maximum deviation from the median | 1% | 2% |
| Minimum fresh sources | 2 | 3 |

Use the live feed for prices. The sandbox exists so that you can break an oracle and see what happens.

Chainlink has a longer limit because it updates on a 0.5% move or once every 24 hours.

## Why refuse instead of removing the outlier?

An outlier is a sign that something is wrong, and the guard cannot know what. Refusing costs a delay. Using a wrong price can cost the whole pool.

With only two fresh sources, the guard sees that they disagree but not which one is wrong. With three or more, the report shows which source is the outlier.
