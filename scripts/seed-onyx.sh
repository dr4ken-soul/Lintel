#!/usr/bin/env bash
# Seed the Lintel policy realm on Onyx with three statutes, then produce one
# allowed receipt and one halted receipt, then write data/deployment.onyx.json.
#
# The call list lives in data/seed/statutes.seed.json so the realm's exported
# signatures can change without editing this script.
#
# Safety properties (same as scripts/deploy-onyx.sh):
#   * temporary isolated keybase outside the repo, deleted on exit
#   * mnemonic piped on stdin, never on the command line
#   * mnemonic and seed/mnemonic lines scrubbed from all output
#
# Usage:
#   scripts/seed-onyx.sh [--dry-run] [--help]
#
# Required environment:
#   GNO_DEPLOYER_MNEMONIC   deployer recovery phrase (never commit it)
# Optional:
#   GNO_RPC_URL, GNO_CHAIN_ID, GNO_GAS_FEE, GNO_GAS_WANTED
#   LINTEL_SEED_PLAN        default data/seed/statutes.seed.json

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/onyx.sh
source "$SCRIPT_DIR/lib/onyx.sh"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "unknown argument: $arg" ;;
  esac
done

load_env_file "${GNO_ENV_FILE:-$LINTEL_ROOT/.env}"

export GNO_RPC_URL="${GNO_RPC_URL:-https://rpc.onyx.testnets.gno.land:443}"
export GNO_CHAIN_ID="${GNO_CHAIN_ID:-onyx-1}"

SEED_PLAN="${LINTEL_SEED_PLAN:-$LINTEL_ROOT/data/seed/statutes.seed.json}"
[ -f "$SEED_PLAN" ] || die "seed plan not found: $SEED_PLAN"

require_cmd node "Node.js 18+ is required"

log "network: $GNO_CHAIN_ID"
log "rpc:     $GNO_RPC_URL"
log "plan:    $SEED_PLAN"

if [ "$DRY_RUN" -eq 1 ]; then
  log "dry run: the seed plan is printed, nothing is broadcast"
  node -e '
    const fs = require("node:fs");
    const plan = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    for (const call of plan.calls || []) {
      console.log(`would call ${call.pkgpath}.${call.func}(${(call.args || []).join(", ")})  [${call.label}]`);
    }
  ' "$SEED_PLAN"
  log "dry run complete"
  exit 0
fi

require_cmd gnokey "Install the Gno toolchain: curl -fsSL https://raw.githubusercontent.com/gnolang/gno/master/misc/install.sh | sh"

make_temp_keybase
trap cleanup_temp_keybase EXIT INT TERM

import_deployer_key

# Send every call in the plan, collecting the transaction hash per label.
HASH_FILE="$(mktemp "${TMPDIR:-/tmp}/lintel-seed-hashes.XXXXXX")"
chmod 600 "$HASH_FILE"
cleanup_hashes() { rm -f -- "$HASH_FILE"; }
trap 'cleanup_hashes; cleanup_temp_keybase' EXIT INT TERM

while IFS=$'\t' read -r label hash; do
  [ -n "$label" ] || continue
  printf '%s\t%s\n' "$label" "${hash:-}" >>"$HASH_FILE"
done < <(
  node -e '
    const fs = require("node:fs");
    const plan = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    for (const call of plan.calls || []) {
      process.stdout.write([call.label, call.pkgpath, call.func, JSON.stringify(call.args || [])].join("\t") + "\n");
    }
  ' "$SEED_PLAN" | while IFS=$'\t' read -r label pkgpath func args_json; do
    [ -n "$label" ] || continue
    args=()
    while IFS= read -r one; do
      args+=("$one")
    done < <(node -e '
      const args = JSON.parse(process.argv[1]);
      for (const a of args) process.stdout.write(a + "\n");
    ' "$args_json")
    log "seeding $label -> $pkgpath.$func"
    hash="$(call_realm "$pkgpath" "$func" "${args[@]+"${args[@]}"}")"
    printf '%s\t%s\n' "$label" "$hash"
  done
)

log "seed transactions broadcast; writing the deployment manifest"

# The manifest helper is a module; the driver reads the hash map by file path
# so nothing sensitive ever appears in argv.
export SEED_HASH_FILE="$HASH_FILE"
export DEPLOYER_ADDRESS
export SEED_PLAN
export LINTEL_MANIFEST="${LINTEL_MANIFEST:-$LINTEL_ROOT/data/deployment.onyx.json}"
node "$SCRIPT_DIR/lib/seed-manifest.mjs"

log "done; run scripts/verify-live.mjs for the live checks"
