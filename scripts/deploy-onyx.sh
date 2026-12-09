#!/usr/bin/env bash
# Deploy the Lintel Gno packages to the Onyx testnet.
#
# Safety properties:
#   * the deployer key lives only in a temporary keybase outside the repo
#     (created by scripts/lib/onyx.sh) and is deleted on exit, including on error
#   * the mnemonic is piped on stdin, never passed on the command line
#   * the mnemonic and any seed/mnemonic line are scrubbed from all output
#   * nothing is committed by this script
#
# Usage:
#   scripts/deploy-onyx.sh [--dry-run] [--help]
#
# Required environment (put them in .env, which is git-ignored):
#   GNO_DEPLOYER_MNEMONIC   deployer recovery phrase (never commit it)
# Optional:
#   GNO_RPC_URL             default https://rpc.onyx.testnets.gno.land:443
#   GNO_CHAIN_ID            default onyx-1
#   GNO_GAS_FEE             default 4000ugnot
#   GNO_GAS_WANTED          default 4000000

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

export GNO_RPC_URL="${GNO_RPC_URL:-https://rpc.onyx.testnets.gno.land:443}"
export GNO_CHAIN_ID="${GNO_CHAIN_ID:-onyx-1}"

GNO_DIR="${GNO_DIR:-$LINTEL_ROOT/gno}"

# On-chain package paths. Deploy order matters: a realm that imports another
# package needs that package live first.
PURE_PKG_PATH="${LINTEL_PURE_PKG_PATH:-gno.land/p/deployer/lintel}"
POLICY_PKG_PATH="${LINTEL_POLICY_PKG_PATH:-gno.land/r/deployer/lintel}"
TREASURY_PKG_PATH="${LINTEL_TREASURY_PKG_PATH:-gno.land/r/deployer/treasury}"

log "network: $GNO_CHAIN_ID"
log "rpc:     $GNO_RPC_URL"

if [ "$DRY_RUN" -eq 1 ]; then
  log "dry run: nothing is broadcast"
  for pkg in "$PURE_PKG_PATH" "$TREASURY_PKG_PATH" "$POLICY_PKG_PATH"; do
    log "would deploy $pkg"
  done
  log "dry run complete"
  exit 0
fi

require_cmd gnokey "Install the Gno toolchain: curl -fsSL https://raw.githubusercontent.com/gnolang/gno/master/misc/install.sh | sh"
[ -d "$GNO_DIR" ] || die "Gno sources not found at $GNO_DIR"

PURE_DIR="$GNO_DIR/p/deployer/lintel"
TREASURY_DIR="$GNO_DIR/r/deployer/treasury"
POLICY_DIR="$GNO_DIR/r/deployer/lintel"

for d in "$PURE_DIR" "$TREASURY_DIR" "$POLICY_DIR"; do
  [ -d "$d" ] || die "package directory not found: $d"
done

make_temp_keybase
trap cleanup_temp_keybase EXIT INT TERM

import_deployer_key

log "deploying pure package $PURE_PKG_PATH"
deploy_package "$PURE_PKG_PATH" "$PURE_DIR"

log "deploying treasury realm $TREASURY_PKG_PATH"
deploy_package "$TREASURY_PKG_PATH" "$TREASURY_DIR"

log "deploying policy realm $POLICY_PKG_PATH"
deploy_package "$POLICY_PKG_PATH" "$POLICY_DIR"

log "deployment broadcast; the package approver enables the packages shortly after"
log "run scripts/verify-live.mjs to confirm the packages are live"
