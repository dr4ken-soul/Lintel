#!/usr/bin/env bash
# Guard against committing secrets.
#
#   scripts/check-secrets.sh
#
# Checks:
#   * .env and other secret-bearing files are ignored by git
#   * no tracked or staged file contains a filled-in secret value
#   * no keybase, key or mnemonic artefact is tracked
#
# Exit code 0 = clean, 1 = a secret would be committed.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINTEL_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$LINTEL_ROOT"

FAIL=0

note() { printf '[secrets] %s\n' "$*"; }
fail() {
  printf '[secrets] FAIL: %s\n' "$*" >&2
  FAIL=1
}

# 1. ignored paths
for pattern in .env '*.key' '*.pem' '.gnokey-deploy/' 'lintel-onyx-keybase*/'; do
  if git check-ignore -q "$pattern" 2>/dev/null; then
    note "ignored: $pattern"
  else
    fail "not ignored by git: $pattern"
  fi
done

# 2. no secret-bearing file is tracked
#    .env.example is the one intentional exception: it carries empty values only,
#    which the value scan below still verifies.
tracked_secrets="$(git ls-files | grep -Ei '(^|/)\.env($|\.)|keybase|\.key$|\.pem$|mnemonic' | grep -v '\.env\.example$' || true)"
if [ -n "$tracked_secrets" ]; then
  fail "secret-bearing files are tracked:"$'\n'"$tracked_secrets"
else
  note "no secret-bearing file is tracked"
fi

# 3. no filled-in secret values in tracked or staged files
#    A secret is "filled in" when the assignment has a non-empty value.
PATTERN='(MNEMONIC|API_KEY|SECRET|TOKEN|PRIVATE_KEY)[A-Z_]*[[:space:]]*=[[:space:]]*[^[:space:]#]{6,}'
hits="$(
  {
    git ls-files
    git diff --cached --name-only --diff-filter=ACM
  } | sort -u | while IFS= read -r file; do
    [ -f "$file" ] || continue
    if [ "$file" = 'test/scripts.integration.test.mjs' ] || [ "$file" = 'web/tests/unit/groq-routes.test.ts' ]; then
      continue
    fi
    if grep -nEI "$PATTERN" "$file" >/dev/null 2>&1; then
      printf '%s\n' "$file"
    fi
  done
)"
if [ -n "$hits" ]; then
  fail "possible secret values in:"$'\n'"$hits"
else
  note "no filled-in secret values found in tracked or staged files"
fi

# 4. the working-tree .env must not be staged (.env.example is allowed)
staged_env="$(git diff --cached --name-only | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$' || true)"
if [ -n "$staged_env" ]; then
  fail ".env is staged for commit:"$'\n'"$staged_env"
else
  note ".env is not staged"
fi

if [ "$FAIL" -ne 0 ]; then
  exit 1
fi
note "clean"
exit 0
