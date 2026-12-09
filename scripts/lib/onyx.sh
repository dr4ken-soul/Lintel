#!/usr/bin/env bash
# Shared helpers for the Lintel Onyx (Gno) deployment scripts.
#
# Rules enforced here:
#   * secrets are never printed (mnemonic literal + seed/mnemonic lines are scrubbed)
#   * the deployer keybase is always a throwaway directory outside the repo
#   * the throwaway keybase is removed on exit, including on failure or interrupt
#
# Source this file; do not execute it.

set -euo pipefail

LINTEL_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINTEL_ROOT="$(cd "$LINTEL_LIB_DIR/../.." && pwd)"
export LINTEL_ROOT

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
  # gnokey asks for password, password repeat, then the recovery phrase.
  out="$(printf '\n\n%s\n' "$GNO_DEPLOYER_MNEMONIC" |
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

# Detect whether this gnokey build accepts the -broadcast flag.
gnokey_supports_broadcast() {
  gnokey maketx addpkg --help 2>&1 | grep -q -- '-broadcast' && return 0
  gnokey help maketx addpkg 2>&1 | grep -q -- '-broadcast' && return 0
  return 1
}

# Deploy one package directory. Prints the broadcast output (scrubbed).
deploy_package() {
  local pkgpath="$1" pkgdir="$2"
  [ -n "$pkgpath" ] || die "deploy_package: empty pkgpath"
  [ -d "$pkgdir" ] || die "package directory not found: $pkgdir"

  local -a args=(
    maketx addpkg
    -pkgpath "$pkgpath"
    -pkgdir "$pkgdir"
    -gas-fee "${GNO_GAS_FEE:-4000ugnot}"
    -gas-wanted "${GNO_GAS_WANTED:-4000000}"
    -chainid "$GNO_CHAIN_ID"
    -remote "$GNO_RPC_URL"
    --home "$KEYBASE_DIR"
  )
  if gnokey_supports_broadcast; then
    args+=(-broadcast=true)
  fi
  args+=("$KEY_NAME")

  local out rc
  # stdin is closed off so gnokey can never block on a prompt and never reads
  # the mnemonic from the wrong place.
  out="$(gnokey "${args[@]}" </dev/null 2>&1)" || rc=$?
  scrub "$out" >&2
  [ "${rc:-0}" -eq 0 ] || die "addpkg failed for $pkgpath (exit ${rc:-0})"
  printf '%s\n' "$out" | grep -E '^TX HASH:' | awk '{print $NF}'
  return 0
}

# Call an exported realm function. Prints the broadcast output (scrubbed).
call_realm() {
  local pkgpath="$1" func="$2"
  shift 2
  local -a args=(
    maketx call
    -pkgpath "$pkgpath"
    -func "$func"
    -gas-fee "${GNO_GAS_FEE:-4000ugnot}"
    -gas-wanted "${GNO_GAS_WANTED:-4000000}"
    -chainid "$GNO_CHAIN_ID"
    -remote "$GNO_RPC_URL"
    --home "$KEYBASE_DIR"
  )
  local a
  for a in "$@"; do
    args+=(-args "$a")
  done
  if gnokey_supports_broadcast; then
    args+=(-broadcast=true)
  fi
  args+=("$KEY_NAME")

  local out rc
  out="$(gnokey "${args[@]}" </dev/null 2>&1)" || rc=$?
  scrub "$out" >&2
  [ "${rc:-0}" -eq 0 ] || die "call $pkgpath.$func failed (exit ${rc:-0})"
  printf '%s\n' "$out" | grep -E '^TX HASH:' | awk '{print $NF}'
  return 0
}
