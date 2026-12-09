# Lintel Onyx scripts

Tooling for deploying, seeding and verifying the Lintel Gno packages on the
Onyx testnet (`chain id onyx-1`).

| Script | Purpose |
| --- | --- |
| `deploy-onyx.sh` | Deploys the pure package, treasury realm and policy realm. |
| `seed-onyx.sh` | Registers three statutes, produces one allowed and one halted receipt, writes the manifest. |
| `verify-live.mjs` | Strict live checks: `status`, `vm/qfile`, `vm/qfuncs`, `vm/qeval`, `vm/qrender` for every package, plus the statute sections and the receipt ledger. |
| `manifest.mjs` | Manifest tooling: `init`, `show`, `update`. |
| `check-secrets.sh` | Pre-commit guard: no secret, keybase or key material is tracked. |
| `lib/onyx.sh` | Shared shell helpers (env loading, temp keybase, scrub, tx calls). |
| `lib/onyx-rpc.mjs` | Gno JSON-RPC client (`abci_query`, base64 data, `RPC_CODE_EXEC_DISABLED`). |
| `lib/manifest.mjs` | Reads live realm state and writes `data/deployment.onyx.json`. |

## Secrets

`GNO_DEPLOYER_MNEMONIC` is read from the environment (or the git-ignored `.env`)
and is never written to disk, logged, or committed:

* the key lives only in a temporary keybase created with `mktemp -d` outside the
  repository, with mode `700`, and it is removed on exit — including on failure
  and on `SIGINT`/`SIGTERM`
* the mnemonic is piped to `gnokey add --recover` on stdin, never passed as a
  command-line argument (argv is world-readable)
* every captured `gnokey` output is scrubbed of the mnemonic literal and of any
  line mentioning a mnemonic, seed phrase or private key

`.env`, keybases and key material are covered by `.gitignore`.

## Commands

```sh
# dry runs print the plan and broadcast nothing
scripts/deploy-onyx.sh --dry-run
scripts/seed-onyx.sh --dry-run

# live runs (need GNO_DEPLOYER_MNEMONIC and a funded Onyx account)
scripts/deploy-onyx.sh
scripts/seed-onyx.sh

# live verification (read-only)
node scripts/verify-live.mjs

# manifest
node scripts/manifest.mjs show
node scripts/manifest.mjs update

# secret hygiene guard (run before committing)
scripts/check-secrets.sh
```

## Transports

`lib/onyx-rpc.mjs` uses the JSON-RPC POST transport first. When the transport
fails outright (a proxy or an egress filter that blocks POST) or answers with a
JSON-RPC `-32601`, it retries over the URI transport:
`GET /abci_query?path=vm/qfile&data=<base64>`. The `data` argument is base64
in both transports, and the payload comes back base64 in
`response.ResponseBase.Data`. Both forms were confirmed against the live Onyx
node (`gno.land/r/gnoland/wugnot` returned its files, its `BalanceOf` value and
its rendered page).

The endpoint list is fixed: the official Onyx RPC first, the BonyNode
alternative second (`GNO_RPC_URLS` may reorder it, `GNO_RPC_URL` prepends a
single endpoint). The chain id is always `onyx-1`; the client refuses any other
chain id.

## Live verification

`scripts/verify-live.mjs` is strict and comprehensive. For every deployed
package — the pure package, the policy realm and the treasury realm — it runs:

* `vm/qfile` — the package exposes its source files
* `vm/qfuncs` — the package exposes its exported functions
* `vm/qeval` — the package answers a read-only query
* `vm/qrender` — a realm renders its page

and then it asserts, against the policy realm:

* `statute/§01/§02/§03` — the statute carries the three sections
* `receipts/ALLOWED` — the ledger holds an allowed receipt
* `receipts/HALTED` — the ledger holds a halted receipt

The run exits `0` only when the overall result is `PASS`. A `FAIL` (something
is wrong) and a `BLOCKED` (the node refuses code execution) both exit
non-zero, so a verification can never be mistaken for a healthy deployment.

The package paths come from the deployment manifest (or from `--pure-path`,
`--policy-path`, `--treasury-path`, or `DEPLOYER_ADDRESS`), never from a
literal namespace.

### Verification never mutates the deployment manifest

The committed deployment manifest `data/deployment.onyx.json` is read for the
package paths and is never written to. The verification results are written to
their own report file:

```
data/deployment.onyx.verify.json
```

Override it with `--report PATH` or `LINTEL_VERIFY_REPORT`.

### Manifest truthfulness

`data/deployment.onyx.json` only claims what actually happened:

* `status` is `not-deployed` until the deployer address and the transaction
  hash of every package are known, `partially-deployed` when some are, and
  `deployed` when all three are
* a package that was never broadcast carries a null transaction hash
* every package entry has room for the real values: `pkgPath`, `txHash`,
  `txHeight`, `deployedAt` and `sourceHash` (the sha256 of the source files)
* the verification results are not stored in the deployment manifest

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `GNO_RPC_URL` | `https://rpc.onyx.testnets.gno.land:443` | public Onyx RPC |
| `GNO_RPC_URLS` | official, then BonyNode | ordered fallback list |
| `GNO_CHAIN_ID` | `onyx-1` | |
| `GNO_DEPLOYER_MNEMONIC` | — | required for deploy/seed, never committed |
| `GNO_GAS_FEE` | `4000ugnot` | |
| `GNO_GAS_WANTED` | `4000000` | |
| `LINTEL_SEED_PLAN` | `data/seed/statutes.seed.json` | seed call list |
| `LINTEL_MANIFEST` | `data/deployment.onyx.json` | manifest path |
| `LINTEL_VERIFY_REPORT` | `data/deployment.onyx.verify.json` | verification report path |

## Code execution disabled

A node started with `rpc.allow_code_execution = false` refuses the queries that
run code (`vm/qeval`, `vm/qeval_json`, `vm/qrender`, `.app/simulate`). That is a
node policy rather than a broken deployment, so `verify-live.mjs` reports those
checks as `BLOCKED` with the code `RPC_CODE_EXEC_DISABLED` and finishes with
`overall: BLOCKED`; `vm/qfile` and `vm/qfuncs` still run and still have to pass.
`BLOCKED` is not `PASS`, so the process exits non-zero.

## Tests

```sh
corepack pnpm@9.15.9 test:scripts
```
