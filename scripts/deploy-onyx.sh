#!/usr/bin/env bash
# Deploy the Lintel Gno packages to the Onyx testnet.
#
# Safety properties:
#   * the deployer key lives only in a temporary keybase outside the repo
#     (created by scripts/lib/onyx.sh) and is deleted on exit, including on error
#   * the mnemonic is piped on stdin, never passed on the command line
#   * the mnemonic and any seed/mnemonic line are scrubbed from all output
#   * nothing is committed by this script
#   * the package paths are derived from the resolved deployer address, so no
#     literal namespace is ever broadcast
#
# Usage:
#   scripts/deploy-onyx.sh [--dry-run] [--help]
#
# Required environment (put them in .env, which is git-ignored):
#   GNO_DEPLOYER_MNEMONIC   deployer recovery phrase (never commit it)
# Optional:
#   GNO_RPC_URL             first endpoint of the fallback list
#   GNO_RPC_URLS            ordered endpoint list (default: official, then BonyNode)
#   GNO_CHAIN_ID            default onyx-1
#   GNO_DEPLOY_GAS_FEE      default 5000ugnot
#   GNO_DEPLOY_GAS_WANTED   default 5000000
#   GNO_MAX_DEPOSIT         default 1000000ugnot

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/onyx.sh
source "$SCRIPT_DIR/lib/onyx.sh"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      sed -n '2,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "unknown argument: $arg" ;;
  esac
done

load_env_file "${GNO_ENV_FILE:-$LINTEL_ROOT/.env}"

export GNO_CHAIN_ID="${GNO_CHAIN_ID:-$LINTEL_CHAIN_ID_DEFAULT}"
export GNO_RPC_URL="$(select_rpc_url)"

GNO_DIR="${GNO_DIR:-$LINTEL_ROOT/gno}"

log "network: $GNO_CHAIN_ID"
log "rpc:     $GNO_RPC_URL"
log "rpc list: $(rpc_url_candidates | tr '\n' ' ')"

if [ "$DRY_RUN" -eq 1 ]; then
  # The dry run needs the address too: the package paths are part of the plan
  # that is printed. The address is resolved from GNO_DEPLOYER_ADDRESS, or
  # from the mnemonic without ever writing it anywhere.
  if [ -z "${GNO_DEPLOYER_ADDRESS:-}" ] && [ -n "${GNO_DEPLOYER_MNEMONIC:-}" ]; then
    make_temp_keybase
    trap cleanup_temp_keybase EXIT INT TERM
    import_deployer_key
  fi
  resolve_deployer_address
  PURE_PKG_PATH="$(pure_pkg_path)"
  POLICY_PKG_PATH="$(policy_pkg_path)"
  TREASURY_PKG_PATH="$(treasury_pkg_path)"
  log "dry run: nothing is broadcast"
  # The approved dependency order: pure, then policy, then treasury. The
  # treasury realm imports the policy realm, so it must come last.
  log "would deploy $PURE_PKG_PATH"
  log "would deploy $POLICY_PKG_PATH"
  log "would deploy $TREASURY_PKG_PATH"
  log "dry run complete"
  exit 0
fi

require_cmd gnokey "Install the Gno toolchain: curl -fsSL https://raw.githubusercontent.com/gnolang/gno/master/misc/install.sh | sh"
[ -d "$GNO_DIR" ] || die "Gno sources not found at $GNO_DIR"

PURE_DIR="$(find_package_dir "$GNO_DIR" pure || true)"
POLICY_DIR="$(find_package_dir "$GNO_DIR" policy || true)"
TREASURY_DIR="$(find_package_dir "$GNO_DIR" treasury || true)"
[ -n "$PURE_DIR" ] || die "the pure package (gno.land/p/.../lintel) was not found under $GNO_DIR"
[ -n "$POLICY_DIR" ] || die "the policy realm (gno.land/r/.../lintel) was not found under $GNO_DIR"
[ -n "$TREASURY_DIR" ] || die "the treasury realm (gno.land/r/.../treasury) was not found under $GNO_DIR"

make_temp_keybase
trap cleanup_temp_keybase EXIT INT TERM

import_deployer_key
resolve_deployer_address
check_deployer_funded

PURE_PKG_PATH="$(pure_pkg_path)"
POLICY_PKG_PATH="$(policy_pkg_path)"
TREASURY_PKG_PATH="$(treasury_pkg_path)"

# The packages are staged in a temporary directory: the module path and every
# cross-package import are rewritten to the resolved deployer namespaces, so
# what is uploaded is exactly what the chain will serve.
LINTEL_STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lintel-onyx-stage.XXXXXX")"
chmod 700 "$LINTEL_STAGE_DIR"
export LINTEL_STAGE_DIR
cleanup_stage() { rm -rf -- "$LINTEL_STAGE_DIR"; }
trap 'cleanup_stage; cleanup_temp_keybase' EXIT INT TERM

STAGED_PURE="$(stage_package_dir "$PURE_DIR" "$PURE_PKG_PATH")"
STAGED_POLICY="$(stage_package_dir "$POLICY_DIR" "$POLICY_PKG_PATH")"
STAGED_TREASURY="$(stage_package_dir "$TREASURY_DIR" "$TREASURY_PKG_PATH")"

log "deploying pure package $PURE_PKG_PATH"
PURE_RESULT="$(deploy_package "$PURE_PKG_PATH" "$STAGED_PURE")"

log "deploying policy realm $POLICY_PKG_PATH"
POLICY_RESULT="$(deploy_package "$POLICY_PKG_PATH" "$STAGED_POLICY")"

log "deploying treasury realm $TREASURY_PKG_PATH"
TREASURY_RESULT="$(deploy_package "$TREASURY_PKG_PATH" "$STAGED_TREASURY")"

# The deployment manifest is only updated when the broadcast went to an
# approved Onyx endpoint, or when the operator named the manifest file
# explicitly. A run against any other endpoint (a local node, a mock) cannot
# attest a deployment, so the committed manifest is left untouched and the
# record is written to a temporary file instead.
MANIFEST_TARGET="${LINTEL_MANIFEST:-}"
if [ -z "$MANIFEST_TARGET" ]; then
  if is_approved_rpc_url "$GNO_RPC_URL"; then
    MANIFEST_TARGET="$LINTEL_ROOT/data/deployment.onyx.json"
  else
    MANIFEST_TARGET="$(mktemp "${TMPDIR:-/tmp}/lintel-onyx-manifest.XXXXXX.json")"
    chmod 600 "$MANIFEST_TARGET"
    log "the endpoint $GNO_RPC_URL is not an approved Onyx endpoint: the deployment record is written to $MANIFEST_TARGET and the committed manifest is left untouched"
  fi
fi
export LINTEL_MANIFEST="$MANIFEST_TARGET"

# Record what was actually broadcast: the transaction hash, the height and the
# time of each deploy. Nothing here is guessed.
DEPLOY_RECORD_FILE="$(mktemp "${TMPDIR:-/tmp}/lintel-onyx-deploy.XXXXXX.json")"
chmod 600 "$DEPLOY_RECORD_FILE"
export DEPLOY_RECORD_FILE
export DEPLOYER_ADDRESS
export DEPLOY_PURE_PATH="$PURE_PKG_PATH"
export DEPLOY_POLICY_PATH="$POLICY_PKG_PATH"
export DEPLOY_TREASURY_PATH="$TREASURY_PKG_PATH"
export DEPLOY_PURE_RESULT="$PURE_RESULT"
export DEPLOY_POLICY_RESULT="$POLICY_RESULT"
export DEPLOY_TREASURY_RESULT="$TREASURY_RESULT"
node "$SCRIPT_DIR/lib/manifest.mjs" --record-deployment

log "deployment broadcast; the package approver enables the packages shortly after"
log "run scripts/verify-live.mjs to confirm the packages are live"
