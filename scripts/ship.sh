#!/usr/bin/env bash
# Tests, commits, pushes to GitHub and deploys to Vercel. Stops at the first problem.
# Usage: npm run ship -- "What changed"
# First time, with an empty repository: REPO=https://github.com/you/your-repo.git npm run ship
#   or let the GitHub CLI create one:   CREATE=private npm run ship     (or CREATE=public)
set -euo pipefail
cd "$(dirname "$0")/.."
stop() { echo "Stopped: $1" >&2; exit 1; }

echo "1. Checking the code"
npm run -s typecheck
npm test --silent > /tmp/price-guard-test.log 2>&1 || { grep -A8 '^not ok' /tmp/price-guard-test.log || tail -20 /tmp/price-guard-test.log; stop "a test failed. Nothing was pushed or deployed."; }

# This folder must be its own repository, not a part of one above it.
if [ ! -e .git ]; then git init -q -b main; fi
git add -A

echo "2. Looking for secrets"
FOUND=$(git diff --cached --name-only --diff-filter=d | grep -E '(^|/)(\.env[^/]*|state\.json|key\.env)$' | grep -vE '(^|/)\.env\.example$' || true)
FOUND="$FOUND$(git grep --cached -lE '(^|[^A-Z0-9])S[A-Z2-7]{55}([^A-Z0-9]|$)|whsec_[A-Za-z0-9_-]{30}|lpg_stellar_test_[A-Za-z0-9_-]{30}' || true)"
if [ -f .env.local ]; then
  # The real values, through stdin: they never appear in the process list or on screen.
  VALUES=$(sed -nE 's/^[A-Z_]*(SECRET|TOKEN|PASSWORD|KEY|KV_REST_API_URL)=//p' .env.local | tr -d "\"'\r" | awk 'length($0) >= 16')
  if [ -n "$VALUES" ]; then FOUND="$FOUND$(printf '%s\n' "$VALUES" | git grep --cached -lF -f - || true)"; fi
fi
if [ -n "$FOUND" ]; then
  git rm -r -q --cached . 2>/dev/null || true
  if git rev-parse -q --verify HEAD > /dev/null; then git reset -q; fi
  stop "these files seem to contain a secret, so nothing was committed:
$FOUND"
fi

if ! git remote get-url origin > /dev/null 2>&1; then
  if [ -n "${REPO:-}" ]; then
    git remote add origin "$REPO"
  elif [ -z "${CREATE:-}" ]; then
    stop "there is no GitHub repository yet. Create an empty one, then run:
  REPO=https://github.com/you/your-repo.git npm run ship"
  fi
fi

echo "3. Committing and pushing"
if ! git diff --cached --quiet; then git commit -q -m "${1:-Update Stellar Price Guard}"; fi
if git remote get-url origin > /dev/null 2>&1; then
  git push -u origin HEAD || stop "GitHub did not take the push. Nothing was deployed. The commit is safe on this computer."
else
  case "$CREATE" in private|public) ;; *) stop "CREATE must be private or public" ;; esac
  gh repo create longto-price-guard "--$CREATE" --source=. --remote=origin --push
fi

echo "4. Deploying"
npx vercel deploy --prod

SITE=https://stellar.longtokit.xyz
CODE=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$SITE/examples.md" || true)
[ "$CODE" = 200 ] || stop "deployed, but $SITE/examples.md answers $CODE. Look at the deployment in Vercel."
echo "Done: pushed, and $SITE is up to date."
