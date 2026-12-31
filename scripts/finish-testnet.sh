#!/usr/bin/env bash
# Everything that needs testnet, in order. Stops at the first problem.
# Usage: npm run finish:testnet   (after npm install; needs Stellar CLI + Rust for the subscription contract)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "1/5 Oracles and feeds";            npm run --silent refeed
echo "2/5 Guard demo";                   npm run --silent demo
if [ -f deployments/subscription.testnet.json ]; then
  echo "3/5 Subscription contract already deployed, skipped"
else
  echo "3/5 Subscription contract";      npm run --silent deploy:subscription
fi
echo "4/5 Subscription demo";            npm run --silent demo:subscription
echo "5/5 Evidence in the docs";         npm run --silent evidence
