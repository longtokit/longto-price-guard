#!/usr/bin/env bash
# Build the three contracts, deploy them to Stellar testnet, configure the feed and seed the mocks.
# Requires: Stellar CLI 30.x, Rust + the wasm32v1-none target, Node >= 22.12.
set -euo pipefail
cd "$(dirname "$0")/.."

NET=testnet
KEY="${STELLAR_ACCOUNT:-price-guard-demo}"
FEED="${FEED:-EURUSD}"
LTV_BPS="${LTV_BPS:-5000}"
CHAINLINK_PROXY="${CHAINLINK_PROXY:-CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4}"

command -v stellar >/dev/null || { echo "Stellar CLI not found: https://developers.stellar.org/docs/tools/cli"; exit 1; }
echo "Stellar CLI: $(stellar --version | head -1)"

if ! stellar keys address "$KEY" >/dev/null 2>&1; then
  echo "Creating and funding testnet account '$KEY'..."
  stellar keys generate "$KEY" --network "$NET" --fund
fi
ADMIN=$(stellar keys address "$KEY")
echo "Admin / demo account: $ADMIN"

echo "Building contracts..."
(cd contracts && stellar contract build)
WASM_DIR=$(dirname "$(ls contracts/target/*/release/price_guard.wasm | head -1)")

deploy() {
  local wasm="$1"; shift
  stellar contract deploy --wasm "$WASM_DIR/$wasm.wasm" --source-account "$KEY" --network "$NET" -- "$@" | tail -1
}

echo "Deploying mock oracle A (14 decimals)..."; MOCK_A=$(deploy mock_oracle --admin "$ADMIN" --decimals 14)
echo "Deploying mock oracle B (7 decimals)...";  MOCK_B=$(deploy mock_oracle --admin "$ADMIN" --decimals 7)
echo "Deploying price_guard...";                 GUARD=$(deploy price_guard --admin "$ADMIN")
echo "Deploying chainlink_adapter...";          CHAINLINK_ADAPTER=$(deploy chainlink_adapter --admin "$ADMIN" --proxy "$CHAINLINK_PROXY")
echo "Deploying guarded_vault...";               VAULT=$(deploy guarded_vault --guard "$GUARD" --feed "$FEED" --ltv_bps "$LTV_BPS")

SECRET=$(stellar keys secret "$KEY" 2>/dev/null || stellar keys show "$KEY")
touch .env.local
grep -v '^DEMO_SECRET=' .env.local > .env.local.tmp || true
echo "DEMO_SECRET=$SECRET" >> .env.local.tmp
mv .env.local.tmp .env.local
echo "Wrote DEMO_SECRET to .env.local (testnet only, git-ignored)"

CHAINLINK_ADAPTER="$CHAINLINK_ADAPTER" CHAINLINK_PROXY="$CHAINLINK_PROXY" GUARD="$GUARD" VAULT="$VAULT" MOCK_A="$MOCK_A" MOCK_B="$MOCK_B" ADMIN="$ADMIN" FEED="$FEED" LTV_BPS="$LTV_BPS" \
  DEMO_SECRET="$SECRET" npx tsx scripts/setup.ts
