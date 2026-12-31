#!/usr/bin/env bash
# Prints the CHANGELOG.md section of a tag. Fails when the tag does not match both package versions.
# Usage: bash scripts/release-notes.sh v0.1.4
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${1#v}"
for p in sdk cli; do
  HAVE=$(node -p "require('./packages/$p/package.json').version")
  [ "$HAVE" = "$VERSION" ] || { echo "packages/$p is $HAVE, but the tag says $VERSION" >&2; exit 1; }
done
NOTES=$(awk -v head="## $VERSION" 'index($0, "## ") == 1 { on = ($0 == head || index($0, head " ") == 1); next } on' CHANGELOG.md)
[ -n "$(printf %s "$NOTES" | tr -d '[:space:]')" ] || { echo "CHANGELOG.md has no section for $VERSION" >&2; exit 1; }
printf '%s\n' "$NOTES"
cat <<TEXT

### Install

\`\`\`bash
npm install @longtokit/stellar @longtokit/stellar-cli
\`\`\`

Start with the [quickstart](https://stellar.longtokit.xyz/document/quickstart) or the [code templates](https://stellar.longtokit.xyz/document/examples). Testnet only, not audited.
TEXT
