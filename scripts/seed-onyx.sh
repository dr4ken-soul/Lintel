#!/usr/bin/env bash
# Seed the Lintel policy realm on Onyx with three statutes, then produce one
# allowed receipt and one recorded refused receipt, then write
# data/deployment.onyx.json.
#
# The call list lives in data/seed/statutes.seed.json so the realm's exported
# signatures can change without editing this script. The package paths and the
# agent address in that plan are placeholders ({POLICY_PKG}, {TREASURY_PKG},
# {PURE_PKG}, {AGENT_ADDR}); they are resolved from the funded deployer account
# before anything is signed, so the plan never carries a literal namespace.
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
#   GNO_RPC_URL, GNO_RPC_URLS, GNO_CHAIN_ID
#   GNO_CALL_GAS_FEE, GNO_CALL_GAS_WANTED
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
      sed -n '2,23p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "unknown argument: $arg" ;;
  esac
done

load_env_file "${GNO_ENV_FILE:-$LINTEL_ROOT/.env}"

export GNO_CHAIN_ID="${GNO_CHAIN_ID:-$LINTEL_CHAIN_ID_DEFAULT}"
export GNO_RPC_URL="$(select_rpc_url)"

SEED_PLAN="${LINTEL_SEED_PLAN:-$LINTEL_ROOT/data/seed/statutes.seed.json}"
[ -f "$SEED_PLAN" ] || die "seed plan not found: $SEED_PLAN"

require_cmd node "Node.js 18+ is required"

log "network: $GNO_CHAIN_ID"
log "rpc:     $GNO_RPC_URL"
log "rpc list: $(rpc_url_candidates | tr '\n' ' ')"
log "plan:    $SEED_PLAN"

if [ "$DRY_RUN" -eq 1 ]; then
  # The dry run resolves the address too, so the printed plan shows the real
  # package paths that would be called.
  if [ -z "${GNO_DEPLOYER_ADDRESS:-}" ] && [ -n "${GNO_DEPLOYER_MNEMONIC:-}" ]; then
    make_temp_keybase
    trap cleanup_temp_keybase EXIT INT TERM
    import_deployer_key
  fi
  resolve_deployer_address
  POLICY_PKG="$(policy_pkg_path)"
  TREASURY_PKG="$(treasury_pkg_path)"
  PURE_PKG="$(pure_pkg_path)"
  AGENT_ADDR="$DEPLOYER_ADDRESS"
  export POLICY_PKG TREASURY_PKG PURE_PKG AGENT_ADDR
  log "dry run: the seed plan is printed, nothing is broadcast"
  node "$SCRIPT_DIR/lib/seed-manifest.mjs" --print "$SEED_PLAN"
  log "dry run complete"
  exit 0
fi

require_cmd gnokey "Install the Gno toolchain: curl -fsSL https://raw.githubusercontent.com/gnolang/gno/master/misc/install.sh | sh"

make_temp_keybase
trap cleanup_temp_keybase EXIT INT TERM

import_deployer_key
resolve_deployer_address

POLICY_PKG="$(policy_pkg_path)"
TREASURY_PKG="$(treasury_pkg_path)"
PURE_PKG="$(pure_pkg_path)"
AGENT_ADDR="$DEPLOYER_ADDRESS"
export POLICY_PKG TREASURY_PKG PURE_PKG AGENT_ADDR

log "policy realm:   $POLICY_PKG"
log "treasury realm: $TREASURY_PKG"

# Send every call in the plan, collecting the transaction hash, the height and
# the time of each broadcast.
HASH_FILE="$(mktemp "${TMPDIR:-/tmp}/lintel-seed-hashes.XXXXXX")"
chmod 600 "$HASH_FILE"
cleanup_hashes() { rm -f -- "$HASH_FILE"; }
trap 'cleanup_hashes; cleanup_temp_keybase' EXIT INT TERM

while IFS=$'\t' read -r label hash height timestamp; do
  [ -n "$label" ] || continue
  printf '%s\t%s\t%s\t%s\n' "$label" "${hash:-}" "${height:-}" "${timestamp:-}" >>"$HASH_FILE"
done < <(
  node "$SCRIPT_DIR/lib/seed-manifest.mjs" --calls "$SEED_PLAN" |
  while IFS=$'\t' read -r label pkgpath func send_amount args_json; do
    [ -n "$label" ] || continue
    args=()
    while IFS= read -r one; do
      args+=("$one")
    done < <(node -e '
      const args = JSON.parse(process.argv[1]);
      for (const a of args) process.stdout.write(a + "\n");
    ' "$args_json")
    log "seeding $label -> $pkgpath.$func"
    if [ "$send_amount" = "-" ]; then
      send_amount=""
    fi
    if [ -n "$send_amount" ] && [ "$send_amount" != "0ugnot" ]; then
      log "attaching $send_amount to $pkgpath.$func"
      result="$(call_realm_with_send "$pkgpath" "$func" "$send_amount" "${args[@]+"${args[@]}"}")"
    else
      result="$(call_realm "$pkgpath" "$func" "${args[@]+"${args[@]}"}")"
    fi
    hash="${result%% *}"
    height="${result##* }"
    timestamp="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf '%s\t%s\t%s\t%s\n' "$label" "$hash" "$height" "$timestamp"
  done
)

# The deployment manifest is only updated when the seed ran against an approved
# Onyx endpoint, or when the operator named the manifest file explicitly. A run
# against any other endpoint cannot attest a deployment, so the committed
# manifest is left untouched and the record is written to a temporary file.
MANIFEST_TARGET="${LINTEL_MANIFEST:-}"
if [ -z "$MANIFEST_TARGET" ]; then
  if is_approved_rpc_url "$GNO_RPC_URL"; then
    MANIFEST_TARGET="$LINTEL_ROOT/data/deployment.onyx.json"
  else
    MANIFEST_TARGET="$(mktemp "${TMPDIR:-/tmp}/lintel-onyx-manifest.XXXXXX.json")"
    chmod 600 "$MANIFEST_TARGET"
    log "the endpoint $GNO_RPC_URL is not an approved Onyx endpoint: the seed record is written to $MANIFEST_TARGET and the committed manifest is left untouched"
  fi
fi
export LINTEL_MANIFEST="$MANIFEST_TARGET"

log "seed transactions broadcast; writing the deployment manifest"

# The manifest helper is a module; the driver reads the hash map by file path
# so nothing sensitive ever appears in argv.
export SEED_HASH_FILE="$HASH_FILE"
export DEPLOYER_ADDRESS
export SEED_PLAN
node "$SCRIPT_DIR/lib/seed-manifest.mjs"

log "done; run scripts/verify-live.mjs for the live checks"
