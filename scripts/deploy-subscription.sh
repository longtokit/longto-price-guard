#!/usr/bin/env bash
# Deploys only the subscription contract to testnet and publishes the plans on it.
# Leaves the contracts from `npm run deploy` untouched. Run `npm run deploy` once before this.
set -euo pipefail
cd "$(dirname "$0")/.."

NET=testnet
KEY="${STELLAR_ACCOUNT:-price-guard-demo}"
TREASURY_KEY="${TREASURY_ACCOUNT:-price-guard-treasury}"
TOKEN="${SUB_TOKEN:-native}"

command -v stellar >/dev/null || { echo "Stellar CLI not found: https://developers.stellar.org/docs/tools/cli"; exit 1; }
[ -f deployments/testnet.json ] || { echo "Run npm run deploy first"; exit 1; }
ADMIN=$(stellar keys address "$KEY") || { echo "Key '$KEY' not found. Run npm run deploy, or set STELLAR_ACCOUNT."; exit 1; }
if ! stellar keys address "$TREASURY_KEY" >/dev/null 2>&1; then
  echo "Creating and funding treasury account '$TREASURY_KEY'..."
  stellar keys generate "$TREASURY_KEY" --network "$NET" --fund
fi
TREASURY=$(stellar keys address "$TREASURY_KEY")

echo "Building subscription contract..."
(cd contracts && stellar contract build --package subscription)
WASM=$(ls contracts/target/*/release/subscription.wasm | head -1)

TOKEN_ID=$(npx tsx scripts/setup-subscription.ts token "$TOKEN")
echo "Payment token: $TOKEN ($TOKEN_ID)"
ID=$(stellar contract deploy --wasm "$WASM" --source-account "$KEY" --network "$NET" -- \
  --admin "$ADMIN" --token "$TOKEN_ID" --treasury "$TREASURY" | tail -1)
echo "Subscription contract: $ID"

SUBSCRIPTION="$ID" SUB_TOKEN="$TOKEN" TOKEN_ID="$TOKEN_ID" TREASURY="$TREASURY" ADMIN="$ADMIN" \
  npx tsx scripts/setup-subscription.ts setup
