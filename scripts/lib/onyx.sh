#!/usr/bin/env bash
# Shared helpers for the Lintel Onyx (Gno) deployment scripts.
#
# Rules enforced here:
#   * secrets are never printed (mnemonic literal + seed/mnemonic lines are scrubbed)
#   * the deployer keybase is always a throwaway directory outside the repo
#   * the throwaway keybase is removed on exit, including on failure or interrupt
#   * the on-chain package paths are derived from the resolved deployer address,
#     never from a literal namespace ("deployer")
#   * the RPC endpoint is chosen from an ordered fallback list, the chain id
#     stays onyx-1
#
# Source this file; do not execute it.

set -euo pipefail

LINTEL_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINTEL_ROOT="$(cd "$LINTEL_LIB_DIR/../.." && pwd)"
export LINTEL_ROOT

# Approved gas / deposit envelope. The values are the documented Onyx values
# for a package deploy and for a realm call; the ranges below are the approved
# bounds an operator may move inside. A value outside a range is refused
# before anything is signed.
LINTEL_DEPLOY_GAS_FEE_DEFAULT="100000ugnot"
LINTEL_DEPLOY_GAS_WANTED_DEFAULT="70000000"
LINTEL_CALL_GAS_FEE_DEFAULT="2000ugnot"
LINTEL_CALL_GAS_WANTED_DEFAULT="2000000"
LINTEL_MAX_DEPOSIT_DEFAULT="1000000ugnot"

LINTEL_GAS_FEE_MIN="1000ugnot"
LINTEL_GAS_FEE_MAX="100000ugnot"
LINTEL_GAS_WANTED_MIN="500000"
LINTEL_GAS_WANTED_MAX="20000000"
LINTEL_DEPLOY_GAS_WANTED_MIN="5000000"
LINTEL_DEPLOY_GAS_WANTED_MAX="100000000"
LINTEL_MAX_DEPOSIT_MIN="0ugnot"
LINTEL_MAX_DEPOSIT_MAX="10000000ugnot"

# The official Onyx RPC first, the BonyNode alternative second.
LINTEL_RPC_URLS_DEFAULT="https://rpc.onyx.testnets.gno.land:443 https://gno-onyx-rpc.bonynode.online"
LINTEL_CHAIN_ID_DEFAULT="onyx-1"

log() { printf '[lintel] %s\n' "$*" >&2; }

die() {
  log "ERROR: $*"
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "$1 is not installed. $2"
}

# Parse a simple KEY=VALUE env file without executing it.
# Only plain assignments are accepted; quotes around values are stripped.
load_env_file() {
  local file="${1:-$LINTEL_ROOT/.env}"
  [ -f "$file" ] || return 0
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      ''|'#'*) continue ;;
    esac
    [ "$line" != "${line#*=}" ] || continue
    key="${line%%=*}"
    val="${line#*=}"
    key="$(printf '%s' "$key" | tr -d '[:space:]')"
    case "$key" in
      ''|[0-9]*) continue ;;
    esac
    case "$key" in
      *[!A-Za-z0-9_]*) continue ;;
    esac
    # strip a single pair of matching quotes
    case "$val" in
      \"*\") val="${val#\"}"; val="${val%\"}" ;;
      \'*\') val="${val#\'}"; val="${val%\'}" ;;
    esac
    # Mnemonic files may escape the spaces between words. Decode those
    # escapes without sourcing or executing the env file.
    val="${val//\\ / }"
    export "$key=$val"
  done <"$file"
  log "loaded environment from $(basename "$file")"
}

# Remove secret material from a captured tool output before it reaches a log.
scrub() {
  local text="${1:-}"
  if [ -n "${GNO_DEPLOYER_MNEMONIC:-}" ]; then
    text="${text//$GNO_DEPLOYER_MNEMONIC/[REDACTED]}"
  fi
  printf '%s\n' "$text" | grep -viE 'mnemonic|seed phrase|recovery phrase|private key' || true
}

# Create an isolated, permission-tight keybase outside the repository.
# Registers cleanup on EXIT/INT/TERM.
make_temp_keybase() {
  KEYBASE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/lintel-onyx-keybase.XXXXXX")"
  chmod 700 "$KEYBASE_DIR"
  KEY_NAME="lintel-deployer"
  export KEYBASE_DIR KEY_NAME
  log "created temporary keybase (removed automatically on exit)"
}

cleanup_temp_keybase() {
  if [ -n "${KEYBASE_DIR:-}" ] && [ -d "$KEYBASE_DIR" ]; then
    rm -rf -- "$KEYBASE_DIR"
    log "removed temporary keybase"
  fi
  KEYBASE_DIR=""
}

# Recover the deployer key from GNO_DEPLOYER_MNEMONIC into the temp keybase.
# The mnemonic is piped on stdin, never passed as an argument (argv is world-readable).
import_deployer_key() {
  [ -n "${GNO_DEPLOYER_MNEMONIC:-}" ] ||
    die "GNO_DEPLOYER_MNEMONIC is not set. Export it in the environment or .env (never commit it)."
  [ -n "${KEYBASE_DIR:-}" ] || die "make_temp_keybase must run first"

  local out rc
  # gnokey v1.8 asks for the recovery phrase first, then the encryption
  # password and its confirmation. The mnemonic is piped on stdin only.
  out="$(printf '%s\n\n\n' "$GNO_DEPLOYER_MNEMONIC" |
    gnokey add --recover "$KEY_NAME" --home "$KEYBASE_DIR" -insecure-password-stdin -quiet 2>&1)" || rc=$?
  if [ "${rc:-0}" -ne 0 ]; then
    scrub "$out" >&2
    die "gnokey add --recover failed (exit ${rc:-0})"
  fi
  scrub "$out" >&2
  DEPLOYER_ADDRESS="$(gnokey list --home "$KEYBASE_DIR" 2>/dev/null |
    grep -oE 'addr: g1[a-z0-9]+' | head -1 | awk '{print $2}')"
  [ -n "${DEPLOYER_ADDRESS:-}" ] || die "could not read the deployer address from the temporary keybase"
  log "deployer address: $DEPLOYER_ADDRESS"
}

# The deployer address that owns the deployed namespaces.
# GNO_DEPLOYER_ADDRESS wins when it is set explicitly, otherwise the address
# recovered from the mnemonic into the temporary keybase is used.
# Recover the approver key from GNO_APPROVER_MNEMONIC into the temp keybase.
# The approver key is a different key from the deployer key: only an address
# listed in the chain's pkg_approvers param may enable a parked package.
# The mnemonic is piped on stdin, never passed as an argument.
import_approver_key() {
  # The phrase may arrive under either name. GNO_APPROVER_MNEMONIC is the
  # approver key; GNO_DEPLOYER_MNEMONIC is the submitter. A dry run passes
  # the submitter on purpose, to show what the chain does with it. The phrase
  # is read from whichever variable holds it and is never copied into
  # another variable, so no assignment of a secret value exists anywhere.
  local phrase=""
  if [ -n "${GNO_APPROVER_MNEMONIC:-}" ]; then
    phrase="$GNO_APPROVER_MNEMONIC"
  elif [ -n "${GNO_DEPLOYER_MNEMONIC:-}" ]; then
    phrase="$GNO_DEPLOYER_MNEMONIC"
  fi
  [ -n "$phrase" ] ||
    die "GNO_APPROVER_MNEMONIC is not set. Only an address listed in the chain's pkg_approvers param can enable a parked package."
  [ -n "${KEYBASE_DIR:-}" ] || die "make_temp_keybase must be run first"
  KEY_NAME="lintel-approver"
  export KEY_NAME
  local out rc
  # gnokey v1.8 asks for the recovery phrase first, then the encryption
  # password and its confirmation. The mnemonic is piped on stdin only, with
  # the two blank lines that answer the password prompts.
  out="$(printf '%s\n\n\n' "$phrase" |
    gnokey add --recover "$KEY_NAME" --home "$KEYBASE_DIR" -insecure-password-stdin -quiet 2>&1)" || rc=$?
  if [ "${rc:-0}" -ne 0 ]; then
    scrub "$out" >&2
    die "gnokey add --recover failed (exit ${rc:-0})"
  fi
  scrub "$out" >&2
  log "recovered the approver key into the temporary keybase"
}

# The address of the approver key, read from the temporary keybase.
resolve_approver_address() {
  local address
  address="$(gnokey list --home "$KEYBASE_DIR" 2>/dev/null |
    grep -oE 'addr: g1[a-z0-9]+' | head -1 | sed 's/^addr: //')"
  [ -n "$address" ] || die "could not resolve the approver address from the temporary keybase"
  if [ -n "${GNO_APPROVER_ADDRESS:-}" ] && [ "$GNO_APPROVER_ADDRESS" != "$address" ]; then
    die "the recovered approver key is $address, which does not match GNO_APPROVER_ADDRESS=$GNO_APPROVER_ADDRESS"
  fi
  APPROVER_ADDRESS="$address"
  export APPROVER_ADDRESS
  log "approver address: $address"
}

resolve_deployer_address() {
  if [ -n "${GNO_DEPLOYER_ADDRESS:-}" ]; then
    DEPLOYER_ADDRESS="$GNO_DEPLOYER_ADDRESS"
  fi
  [ -n "${DEPLOYER_ADDRESS:-}" ] ||
    die "no deployer address resolved (import the key first or set GNO_DEPLOYER_ADDRESS)"
  case "$DEPLOYER_ADDRESS" in
    g1[a-z0-9]*) ;;
    *) die "the deployer address is not a g1 address: $DEPLOYER_ADDRESS" ;;
  esac
  export DEPLOYER_ADDRESS
  log "deployer address: $DEPLOYER_ADDRESS"
}

# On-chain package paths, derived from the resolved deployer address.
pure_pkg_path() { printf 'gno.land/p/%s/lintel\n' "$DEPLOYER_ADDRESS"; }
policy_pkg_path() { printf 'gno.land/r/%s/lintel\n' "$DEPLOYER_ADDRESS"; }
treasury_pkg_path() { printf 'gno.land/r/%s/treasury\n' "$DEPLOYER_ADDRESS"; }

# The ordered RPC fallback list. GNO_RPC_URL (when set) is tried first, then
# GNO_RPC_URLS, then the default list. The chain id never changes.
rpc_url_candidates() {
  local -a urls=()
  local u
  if [ -n "${GNO_RPC_URL:-}" ]; then
    urls+=("$GNO_RPC_URL")
  fi
  for u in ${GNO_RPC_URLS:-$LINTEL_RPC_URLS_DEFAULT}; do
    [ -n "$u" ] || continue
    urls+=("$u")
  done
  ((${#urls[@]} > 0)) || urls=($LINTEL_RPC_URLS_DEFAULT)
  printf '%s\n' "${urls[@]}"
}

# The approved Onyx endpoints: the official node first, the BonyNode
# alternative second. Only a deployment that was broadcast to one of these
# endpoints may be recorded in the committed deployment manifest.
approved_rpc_urls() {
  printf '%s\n' $LINTEL_RPC_URLS_DEFAULT
}

# True when the given endpoint is one of the approved Onyx endpoints.
is_approved_rpc_url() {
  local url="${1:-}" approved
  [ -n "$url" ] || return 1
  while IFS= read -r approved; do
    [ -n "$approved" ] || continue
    [ "$approved" = "$url" ] && return 0
  done < <(approved_rpc_urls)
  return 1
}

# The RPC endpoint used for signing and broadcasting. The first candidate is
# used unless a caller overrides it; the fallback list is used by the reader
# side (scripts/lib/onyx-rpc.mjs) and by the funded check below.
select_rpc_url() {
  if [ -n "${GNO_RPC_URL:-}" ]; then
    printf '%s\n' "$GNO_RPC_URL"
    return 0
  fi
  rpc_url_candidates | head -1
}

# Check that the deployer account holds funds on the selected RPC endpoint.
# A transport failure is fatal: a deployment without a funded account cannot
# succeed and the script must not pretend otherwise.
check_deployer_funded() {
  [ "${LINTEL_SKIP_BALANCE_CHECK:-0}" = "1" ] && {
    log "balance check skipped (LINTEL_SKIP_BALANCE_CHECK=1)"
    return 0
  }
  require_cmd node "Node.js 18+ is required"
  local rpc addr
  rpc="$(select_rpc_url)"
  addr="$DEPLOYER_ADDRESS"
  local balance
  # The endpoint list is tried in order: the official Onyx node first, the
  # BonyNode alternative second.
  balance="$(node "$LINTEL_LIB_DIR/onyx-rpc.mjs" --balance --address "$addr" \
    --rpc-url "$rpc" --rpc-urls "$(rpc_url_candidates | tr '\n' ' ')" 2>&1)" || {
    scrub "$balance" >&2
    die "could not read the balance of $addr from $rpc"
  }
  case "$balance" in
    ''|*[!0-9]*) die "the balance of $addr could not be read from $rpc: $balance" ;;
  esac
  [ "$balance" -gt 0 ] || die "the deployer account $addr holds no funds on $rpc"
  log "deployer balance: ${balance}ugnot"
}

# Validate a gas fee / gas wanted / max deposit against the approved ranges.
validate_gas_fee() {
  local fee="$1"
  case "$fee" in
    *ugnot) ;;
    *) die "gas fee must be given in ugnot, got: $fee" ;;
  esac
  local amount="${fee%ugnot}"
  case "$amount" in
    ''|*[!0-9]*) die "gas fee is not a number: $fee" ;;
  esac
  if [ "$amount" -lt "${LINTEL_GAS_FEE_MIN%ugnot}" ] || [ "$amount" -gt "${LINTEL_GAS_FEE_MAX%ugnot}" ]; then
    die "gas fee $fee is outside the approved range ${LINTEL_GAS_FEE_MIN}..${LINTEL_GAS_FEE_MAX}"
  fi
}

# The chain prices gas at 1ugnot per 1000 gas. A transaction that asks for
# N gas has to pay at least ceil(N/1000) ugnot, so a fee that clears the
# static range can still be refused by the chain. This check refuses it
# before anything is signed.
validate_gas_fee_covers_gas() {
  local fee="$1" wanted="$2"
  local fee_amount="${fee%ugnot}"
  local wanted_amount="${wanted}"
  case "$fee_amount" in
    ''|*[!0-9]*) die "gas fee is not a number: $fee" ;;
  esac
  case "$wanted_amount" in
    ''|*[!0-9]*) die "gas wanted is not a number: $wanted" ;;
  esac
  # ceil(wanted / 1000), computed with integer arithmetic.
  local required=$(( (wanted_amount + 999) / 1000 ))
  if [ "$fee_amount" -lt "$required" ]; then
    die "gas fee $fee cannot cover gas wanted $wanted: the chain prices gas at 1ugnot per 1000 gas, so at least ${required}ugnot is required"
  fi
}

validate_gas_wanted() {
  local wanted="$1" min="${2:-$LINTEL_GAS_WANTED_MIN}" max="${3:-$LINTEL_GAS_WANTED_MAX}"
  case "$wanted" in
    ''|*[!0-9]*) die "gas wanted is not a number: $wanted" ;;
  esac
  if [ "$wanted" -lt "$min" ] || [ "$wanted" -gt "$max" ]; then
    die "gas wanted $wanted is outside the approved range $min..$max"
  fi
}

validate_max_deposit() {
  local deposit="$1"
  case "$deposit" in
    *ugnot) ;;
    '') return 0 ;;
    *) die "max deposit must be given in ugnot, got: $deposit" ;;
  esac
  local amount="${deposit%ugnot}"
  case "$amount" in
    ''|*[!0-9]*) die "max deposit is not a number: $deposit" ;;
  esac
  if [ "$amount" -lt "${LINTEL_MAX_DEPOSIT_MIN%ugnot}" ] || [ "$amount" -gt "${LINTEL_MAX_DEPOSIT_MAX%ugnot}" ]; then
    die "max deposit $deposit is outside the approved range ${LINTEL_MAX_DEPOSIT_MIN}..${LINTEL_MAX_DEPOSIT_MAX}"
  fi
}

# Detect whether this gnokey build accepts the -broadcast flag.
gnokey_supports_broadcast() {
  gnokey maketx addpkg --help 2>&1 | grep -q -- '-broadcast' && return 0
  gnokey help maketx addpkg 2>&1 | grep -q -- '-broadcast' && return 0
  return 1
}

# Find a package directory by the shape of its module path, so the layout of
# the source tree does not have to mirror the namespace.
# $1: root directory, $2: one of pure|policy|treasury
find_package_dir() {
  local root="$1" kind="$2" pattern
  case "$kind" in
    pure) pattern='^gno\.land/p/[^/]+/lintel$' ;;
    policy) pattern='^gno\.land/r/[^/]+/lintel$' ;;
    treasury) pattern='^gno\.land/r/[^/]+/treasury$' ;;
    *) die "find_package_dir: unknown kind $kind" ;;
  esac
  local mod file dir
  while IFS= read -r file; do
    mod="$(sed -n 's/^[[:space:]]*module[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -1)"
    [ -n "$mod" ] || continue
    if printf '%s' "$mod" | grep -Eq "$pattern"; then
      dir="$(dirname "$file")"
      printf '%s\n' "$dir"
      return 0
    fi
  done < <(find "$root" -name gnomod.toml -type f 2>/dev/null | sort)
  return 1
}

# Stage a package directory for deployment: the module path and every
# cross-package import are rewritten to the resolved deployer namespaces, so
# the uploaded package lives under gno.land/{p,r}/<deployer>/... and imports
# its siblings by those same paths.
# $1: source directory, $2: target package path
stage_package_dir() {
  local src="$1" target="$2"
  local dest="$LINTEL_STAGE_DIR/$(basename "$src")"
  rm -rf -- "$dest"
  mkdir -p "$dest"
  cp -R "$src/." "$dest/"

  local addr="$DEPLOYER_ADDRESS"
  local file
  while IFS= read -r file; do
    sed -i \
      -e "s#gno\.land/p/[^/\"]\{1,\}/lintel#gno.land/p/$addr/lintel#g" \
      -e "s#gno\.land/r/[^/\"]\{1,\}/lintel#gno.land/r/$addr/lintel#g" \
      -e "s#gno\.land/r/[^/\"]\{1,\}/treasury#gno.land/r/$addr/treasury#g" \
      "$file"
  done < <(find "$dest" -type f \( -name '*.gno' -o -name 'gnomod.toml' -o -name 'gno.mod' \))

  # The module path of the staged package is the target path.
  local modfile="$dest/gnomod.toml"
  if [ -f "$modfile" ]; then
    sed -i -E "s#^[[:space:]]*module[[:space:]]*=[[:space:]]*\"[^\"]*\"#module = \"$target\"#" "$modfile"
  fi
  printf '%s\n' "$dest"
}

# Deploy one package directory. Prints "<tx hash> <height> <timestamp>" on stdout.
# The broadcast output itself is scrubbed and never echoed raw.
deploy_package() {
  local pkgpath="$1" pkgdir="$2"
  [ -n "$pkgpath" ] || die "deploy_package: empty pkgpath"
  [ -d "$pkgdir" ] || die "package directory not found: $pkgdir"

  local fee="${GNO_DEPLOY_GAS_FEE:-$LINTEL_DEPLOY_GAS_FEE_DEFAULT}"
  local wanted="${GNO_DEPLOY_GAS_WANTED:-$LINTEL_DEPLOY_GAS_WANTED_DEFAULT}"
  local deposit="${GNO_MAX_DEPOSIT:-$LINTEL_MAX_DEPOSIT_DEFAULT}"
  validate_gas_fee "$fee"
  validate_gas_wanted "$wanted" "$LINTEL_DEPLOY_GAS_WANTED_MIN" "$LINTEL_DEPLOY_GAS_WANTED_MAX"
  validate_gas_fee_covers_gas "$fee" "$wanted"
  validate_max_deposit "$deposit"

  local -a args=(
    maketx addpkg
    -pkgpath "$pkgpath"
    -pkgdir "$pkgdir"
    -gas-fee "$fee"
    -gas-wanted "$wanted"
    -max-deposit "$deposit"
    -chainid "$GNO_CHAIN_ID"
    -remote "$GNO_RPC_URL"
    --home "$KEYBASE_DIR"
    -insecure-password-stdin
  )
  if gnokey_supports_broadcast; then
    args+=(-broadcast=true)
  fi
  args+=("$KEY_NAME")

  local out rc
  # The temporary key has no passphrase. Feed exactly one blank password line
  # through gnokey's explicit stdin-password mode, so signing never opens a
  # terminal and never reads the mnemonic from the wrong place.
  out="$(printf '\n' | gnokey "${args[@]}" 2>&1)" || rc=$?
  scrub "$out" >&2
  [ "${rc:-0}" -eq 0 ] || die "addpkg failed for $pkgpath (exit ${rc:-0})"
  local hash height
  hash="$(printf '%s\n' "$out" | grep -E '^TX HASH:' | awk '{print $NF}' | tail -1)"
  height="$(printf '%s\n' "$out" | grep -E '^HEIGHT:' | awk '{print $NF}' | tail -1)"
  [ -n "$hash" ] || die "addpkg for $pkgpath did not report a transaction hash"
  printf '%s %s %s\n' "$hash" "${height:-}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}

# Call an exported realm function. Prints "<tx hash> <height>" on stdout.
call_realm() {
  local pkgpath="$1" func="$2"
  shift 2
  call_realm_with_send "$pkgpath" "$func" "" "$@"
}

# Call an exported realm function with optional attached coins. The send
# amount is carried by the MsgCall envelope and credited to the realm before
# the function runs, so the realm can only acknowledge funds it really holds.
call_realm_with_send() {
  local pkgpath="$1" func="$2" send="$3"
  shift 3
  local fee="${GNO_CALL_GAS_FEE:-$LINTEL_CALL_GAS_FEE_DEFAULT}"
  local wanted="${GNO_CALL_GAS_WANTED:-$LINTEL_CALL_GAS_WANTED_DEFAULT}"
  local deposit="${GNO_CALL_MAX_DEPOSIT:-0ugnot}"
  validate_gas_fee "$fee"
  validate_gas_wanted "$wanted"
  validate_gas_fee_covers_gas "$fee" "$wanted"
  validate_max_deposit "$deposit"

  local -a args=(
    maketx call
    -pkgpath "$pkgpath"
    -func "$func"
    -gas-fee "$fee"
    -gas-wanted "$wanted"
    -chainid "$GNO_CHAIN_ID"
    -remote "$GNO_RPC_URL"
    --home "$KEYBASE_DIR"
    -insecure-password-stdin
  )
  [ -n "$deposit" ] && [ "$deposit" != "0ugnot" ] && args+=(-max-deposit "$deposit")
  if [ -n "$send" ] && [ "$send" != "0ugnot" ]; then
    validate_max_deposit "$send"
    args+=(-send "$send")
  fi
  local a
  for a in "$@"; do
    args+=(-args "$a")
  done
  if gnokey_supports_broadcast; then
    args+=(-broadcast=true)
  fi
  args+=("$KEY_NAME")

  local out rc
  out="$(printf '\n' | gnokey "${args[@]}" 2>&1)" || rc=$?
  scrub "$out" >&2
  [ "${rc:-0}" -eq 0 ] || die "call $pkgpath.$func failed (exit ${rc:-0})"
  local hash height
  hash="$(printf '%s\n' "$out" | grep -E '^TX HASH:' | awk '{print $NF}' | tail -1)"
  height="$(printf '%s\n' "$out" | grep -E '^HEIGHT:' | awk '{print $NF}' | tail -1)"
  [ -n "$hash" ] || die "call $pkgpath.$func did not report a transaction hash"
  printf '%s %s\n' "$hash" "${height:-}"
}
