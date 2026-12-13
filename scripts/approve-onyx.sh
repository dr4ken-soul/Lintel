#!/usr/bin/env bash
# Enable the parked Lintel packages on the Onyx testnet.
#
# WHY THIS SCRIPT EXISTS
#
# Onyx runs the "inert" code-submission policy. A submitted package is
# stored inert: it is not typechecked, not executed and not importable. The
# chain's `pkg_approvers` param decides who may enable it, and a
# MsgEnablePackage is accepted only when its signer is in that list.
#
# The Onyx genesis sets exactly one approver, the gpao approvals oracle
# (g1yaee4f2qt8yyzse54wq7r897ndupnvxcyl6adz). The deployer account that
# submitted the packages is NOT an approver, so a creator-signed enable is
# refused by the chain with:
#
#   std.UnauthorizedError: address <deployer> is not a pkg approver
#
# That refusal is the chain enforcing its own policy, and no script can or
# should route around it. This script therefore does the only correct thing:
# it builds the approval transaction the way the chain expects it, so the
# approver can sign and broadcast it.
#
# The approval names the source it approves (-pkgdir) and the height the
# package was submitted at (-pkg-height), so the chain re-checks exactly the
# bytes that were submitted. A generic approval is refused by the chain.
#
# Usage:
#   scripts/approve-onyx.sh --dry-run          # build and simulate, broadcast nothing
#   scripts/approve-onyx.sh --broadcast         # sign and broadcast the approvals
#   scripts/approve-onyx.sh --status            # report the approval state of every package
#
# Required environment:
#   GNO_APPROVER_MNEMONIC   the recovery phrase of an address listed in the
#                           chain's pkg_approvers param. It is piped on stdin,
#                           never passed as an argument, and never written to
#                           disk or logged.
# Optional:
#   GNO_RPC_URL, GNO_RPC_URLS, GNO_CHAIN_ID
#   GNO_APPROVER_ADDRESS     the approver address, derived from the key when unset
#   GNO_APPROVAL_GAS_FEE     default 100000ugnot
#   GNO_APPROVAL_GAS_WANTED  default 20000000
#
# The manifest records the package paths, the submission heights and the
# source hashes, so no namespace or height is written into this script.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/onyx.sh
source "$SCRIPT_DIR/lib/onyx.sh"

MODE="dry-run"
for arg in "$@"; do
  case "$arg" in
    --dry-run) MODE="dry-run" ;;
    --broadcast) MODE="broadcast" ;;
    --status) MODE="status" ;;
    -h | --help)
      sed -n '2,40p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "unknown argument: $arg" ;;
  esac
done

load_env_file "${GNO_ENV_FILE:-$LINTEL_ROOT/.env}"

export GNO_CHAIN_ID="${GNO_CHAIN_ID:-$LINTEL_CHAIN_ID_DEFAULT}"
export GNO_RPC_URL="$(select_rpc_url)"

MANIFEST_PATH="${LINTEL_MANIFEST:-$LINTEL_ROOT/data/deployment.onyx.json}"
[ -f "$MANIFEST_PATH" ] || die "deployment manifest not found: $MANIFEST_PATH"

read_manifest_field() {
  node -e '
    const fs = require("node:fs");
    const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const value = process.argv[2].split(".").reduce((acc, key) => (acc == null ? acc : acc[key]), manifest);
    if (value === undefined || value === null) process.exit(1);
    process.stdout.write(String(value));
  ' "$MANIFEST_PATH" "$1"
}

# Report the approval state of every package, as the chain sees it.
approval_status() {
  node -e '
    const fs = require("node:fs");
    const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const paths = Object.entries(manifest.packages || {}).map(([key, value]) => [key, value.pkgPath]);
    process.stdout.write(JSON.stringify(paths));
  ' "$MANIFEST_PATH" > "${TMPDIR:-/tmp}/lintel-approval-paths.$$.json"
  local paths_file="${TMPDIR:-/tmp}/lintel-approval-paths.$$.json"
  # The cleanup runs on exit, so the variable has to exist before the trap is
  # armed, and the trap has to tolerate it being unset.
  trap 'rm -f -- "${paths_file:-}"' EXIT INT TERM

  if ! node "$SCRIPT_DIR/lib/onyx-rpc.mjs" --package-status --paths "$paths_file" \
    --rpc-url "$GNO_RPC_URL" --rpc-urls "${GNO_RPC_URLS:-}" 2>&1; then
    log "could not read the package approval state from the node"
    return 1
  fi
}

if [ "$MODE" = "status" ]; then
  log "network: $GNO_CHAIN_ID"
  log "rpc:     $GNO_RPC_URL"
  approval_status
  exit $?
fi

APPROVER_ADDRESS="${GNO_APPROVER_ADDRESS:-}"
# The phrase may arrive under either name, so the dry run can be signed by
# the submitter on purpose. It is never copied into another variable.
if [ -z "${GNO_APPROVER_MNEMONIC:-}" ] && [ -z "${GNO_DEPLOYER_MNEMONIC:-}" ]; then
  die "GNO_APPROVER_MNEMONIC is not set. Only an address listed in the chain's pkg_approvers param can enable a parked package."
fi

make_temp_keybase
trap cleanup_temp_keybase EXIT INT TERM
import_approver_key
resolve_approver_address

log "network:   $GNO_CHAIN_ID"
log "rpc:       $GNO_RPC_URL"
log "approver:  $APPROVER_ADDRESS"

# The packages, in the order the chain expects them: the pure package has no
# imports, the policy realm imports it, and the treasury realm imports the
# policy realm.
read_manifest_field packages.pure.pkgPath >/dev/null 2>&1 ||
  die "the manifest does not record the pure package path"

approve_one() {
  local label="$1" pkgpath="$2" height="$3" pkgdir="$4"
  [ -n "$pkgpath" ] || die "$label: the manifest carries no package path"
  [ -n "$height" ] || die "$label: the manifest carries no submission height"
  [ -d "$pkgdir" ] || die "$label: package directory not found: $pkgdir"

  local fee="${GNO_APPROVAL_GAS_FEE:-100000ugnot}"
  local wanted="${GNO_APPROVAL_GAS_WANTED:-20000000}"
  validate_gas_fee "$fee"
  validate_gas_wanted "$wanted"
  validate_gas_fee_covers_gas "$fee" "$wanted"

  log "approving $label at $pkgpath (submitted at height $height)"

  local -a args=(
    maketx enablepkg
    -pkgpath "$pkgpath"
    -pkgdir "$pkgdir"
    -pkg-height "$height"
    -gas-fee "$fee"
    -gas-wanted "$wanted"
    -chainid "$GNO_CHAIN_ID"
    -remote "$GNO_RPC_URL"
    --home "$KEYBASE_DIR"
    -insecure-password-stdin
  )

  if [ "$MODE" = "dry-run" ]; then
    # -simulate only: the transaction is built and checked against the chain
    # and nothing is broadcast.
    printf '\n' | gnokey "${args[@]}" -simulate only d 2>&1 | scrub
    return 0
  fi

  printf '\n' | gnokey "${args[@]}" -broadcast=true d 2>&1 | scrub
}

# The staged package directories are the ones that were submitted: the module
# path and the cross-package imports were rewritten to the deployer namespace
# before the upload, so an approval has to name those same bytes.
GNO_DIR="${GNO_DIR:-$LINTEL_ROOT/gno}"
[ -d "$GNO_DIR" ] || die "Gno sources not found at $GNO_DIR"

LINTEL_STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lintel-approve-stage.XXXXXX")"
chmod 700 "$LINTEL_STAGE_DIR"
export LINTEL_STAGE_DIR
trap 'cleanup_temp_keybase; rm -rf -- "$LINTEL_STAGE_DIR"' EXIT INT TERM

DEPLOYER_ADDRESS="$(read_manifest_field deployerAddress)"
export DEPLOYER_ADDRESS
[ -n "$DEPLOYER_ADDRESS" ] || die "the manifest records no deployer address"

PURE_PKG_PATH="$(read_manifest_field packages.pure.pkgPath)"
POLICY_PKG_PATH="$(read_manifest_field packages.policy.pkgPath)"
TREASURY_PKG_PATH="$(read_manifest_field packages.treasury.pkgPath)"
PURE_HEIGHT="$(read_manifest_field packages.pure.txHeight)"
POLICY_HEIGHT="$(read_manifest_field packages.policy.txHeight)"
TREASURY_HEIGHT="$(read_manifest_field packages.treasury.txHeight)"

PURE_SRC="$(find_package_dir "$GNO_DIR" pure)" || die "the pure package source was not found"
POLICY_SRC="$(find_package_dir "$GNO_DIR" policy)" || die "the policy realm source was not found"
TREASURY_SRC="$(find_package_dir "$GNO_DIR" treasury)" || die "the treasury realm source was not found"

PURE_STAGED="$(stage_package_dir "$PURE_SRC" "$PURE_PKG_PATH")"
POLICY_STAGED="$(stage_package_dir "$POLICY_SRC" "$POLICY_PKG_PATH")"
TREASURY_STAGED="$(stage_package_dir "$TREASURY_SRC" "$TREASURY_PKG_PATH")"

if [ "$MODE" = "dry-run" ]; then
  log "dry run: the approvals are built and simulated, nothing is broadcast"
fi

approve_one "pure package" "$PURE_PKG_PATH" "$PURE_HEIGHT" "$PURE_STAGED"
approve_one "policy realm" "$POLICY_PKG_PATH" "$POLICY_HEIGHT" "$POLICY_STAGED"
approve_one "treasury realm" "$TREASURY_PKG_PATH" "$TREASURY_HEIGHT" "$TREASURY_STAGED"

if [ "$MODE" = "broadcast" ]; then
  log "approvals broadcast"
  log "run 'node scripts/verify-live.mjs' to verify the deployment"
fi
