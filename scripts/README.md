# Lintel Onyx scripts

Tooling for deploying, seeding and verifying the Lintel Gno packages on the
Onyx testnet (`chain id onyx-1`).

| Script | Purpose |
| --- | --- |
| `deploy-onyx.sh` | Deploys the pure package, then the policy realm, then the treasury realm. |
| `seed-onyx.sh` | Registers the three statute sections, produces one allowed and one recorded refused receipt, writes the manifest. |
| `verify-live.mjs` | Strict live checks: `status`, `vm/qfile`, `vm/qfuncs`, `vm/qeval`, `vm/qrender` for every package, plus the statute sections and the receipt ledger. |
| `approve-onyx.sh` | Builds the approval transaction that enables the parked packages, for the chain's package approver. `--status` reports the approval state, `--dry-run` simulates it, `--broadcast` signs and sends it. |
| `manifest.mjs` | Manifest tooling: `init`, `show`, `update`. |
| `check-secrets.sh` | Pre-commit guard: no secret, keybase or key material is tracked. |
| `lib/onyx.sh` | Shared shell helpers (env loading, temp keybase, scrub, tx calls). |
| `lib/onyx-rpc.mjs` | Gno JSON-RPC client (`abci_query`, base64 data, `RPC_CODE_EXEC_DISABLED`). |
| `lib/manifest.mjs` | Reads live realm state and writes `data/deployment.onyx.json`. |

## Deployment order and namespaces

The three packages are deployed in the approved dependency order:

1. `gno.land/p/<deployer>/lintel` — the pure rule engine
2. `gno.land/r/<deployer>/lintel` — the policy realm
3. `gno.land/r/<deployer>/treasury` — the treasury realm

The treasury realm imports the policy realm, so it must come last. The pure
package has to exist before the realms that import it.

`<deployer>` is the address of the funded account: it is resolved from the
mnemonic in the temporary keybase (or from `GNO_DEPLOYER_ADDRESS`) and every
package path, import and seed call is derived from it. No script, plan or
manifest file carries a literal namespace.

The package paths are also rewritten in the staged sources before the upload
(`stage_package_dir` in `lib/onyx.sh`), so what the chain serves is exactly
what the deployed namespace is.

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

* `status` is `not-deployed` until the transaction hash of every package is
  known, and `deployed` when all three are
* a package that was never broadcast carries a null transaction hash
* every package entry has room for the real values: `pkgPath`, `txHash`,
  `txHeight`, `deployedAt` and `sourceHash` (the sha256 of the source files)
* the verification results are not stored in the deployment manifest: they land
  in `data/deployment.onyx.verify.json`

The deploy and seed scripts only write the repository's own manifest when the
run went to an approved Onyx endpoint (the official node or the BonyNode
alternative) or when `LINTEL_MANIFEST` names the file explicitly. A run against
any other endpoint cannot attest a deployment, so the record goes to a
temporary file and the committed manifest is left untouched.

## Enabling the parked packages

Onyx runs the `inert` code-submission policy. A submitted package is stored
inert: it is not typechecked, not executed and not importable. The chain's
`pkg_approvers` param decides who may enable it, and a `MsgEnablePackage` is
accepted only when its signer is in that list.

The Onyx genesis lists exactly one approver, the gpao approvals oracle
(`g1yaee4f2qt8yyzse54wq7r897ndupnvxcyl6adz`). The deployer account that
submitted the packages is not an approver, so a creator-signed approval is
refused by the chain with:

```
std.UnauthorizedError: address <deployer> is not a pkg approver
```

That refusal is the chain enforcing its own policy. `scripts/approve-onyx.sh`
does the only correct thing: it builds the approval the chain expects, so
the approver can sign and send it.

```sh
# the approval state of every submitted package, read from the chain
scripts/approve-onyx.sh --status

# build and simulate the approval, broadcast nothing
GNO_APPROVER_MNEMONIC=... scripts/approve-onyx.sh --dry-run

# sign and broadcast the approvals (the approver key)
GNO_APPROVER_MNEMONIC=... scripts/approve-onyx.sh --broadcast
```

The approval names the source it approves (`-pkgdir`) and the height the
package was submitted at (`-pkg-height`), so the chain re-checks exactly the
bytes that were submitted. A generic approval is refused by the chain.

The package paths, the submission heights and the source hashes all come from
the deployment manifest, so no namespace or height is written into the
script. The approver key is a different key from the deployer key, it lives
only in a throwaway keybase outside the repository, and the mnemonic is piped
on stdin and never logged or committed.

## Seed plan

`data/seed/statutes.seed.json` is the call list. It carries placeholders
instead of package paths:

| Placeholder | Resolves to |
| --- | --- |
| `{POLICY_PKG}` | `gno.land/r/<deployer>/lintel` |
| `{TREASURY_PKG}` | `gno.land/r/<deployer>/treasury` |
| `{PURE_PKG}` | `gno.land/p/<deployer>/lintel` |
| `{AGENT_ADDR}` | the funded deployer address |
| `{STATUTE_KEY}` | `<target realm>/<agent address>`, the key of the statute |

The statute carries three sections:

* §01 — a single outflow cap of `500000ugnot` (`AmountLimit`)
* §02 — a recipient allowlist plus an origin lock (`RecipientAllowlist` with
  the agent on the list and `requireDirect`, and `OriginLock`)
* §03 — a `1000000ugnot` spend cap over a `200` block window and a `5000bps`
  reserve floor (`WindowCap` and `ReserveFloor`)

The plan then records one allowed crossing (`100000ugnot`) and one refused
crossing (`900000ugnot`, above the §01 cap), and it exercises `ToggleClause`,
`TripCircuitBreaker` and `ResetCircuitBreaker` so the statute is left active
and the breaker closed.

The realm signatures the plan uses are:

* `RegisterClause(targetRealm, agentAddr, id, title, kind, maxAmount, windowBlocks, windowCap, minReserveBps, recipientsCSV, blockedFuncsCSV, requireDirect, gnoSource)`
* `ToggleClause(statuteKey, clauseID, active)`
* `TripCircuitBreaker(statuteKey, reason)` / `ResetCircuitBreaker(statuteKey, reason)`
* `CheckAndRecord(agentAddr, funcName, recipient, amount, vaultBalanceBefore, argsSummary)`
* `SimulateCheck(targetRealm, agentAddr, funcName, recipient, amount, vaultBalanceBefore)`
* `GetStatuteJSON(targetRealm, agentAddr)`, `GetReceiptsJSON(targetRealm, limit)`, `GetStatsJSON()`

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `GNO_RPC_URL` | `https://rpc.onyx.testnets.gno.land:443` | public Onyx RPC |
| `GNO_RPC_URLS` | official, then BonyNode | ordered fallback list |
| `GNO_CHAIN_ID` | `onyx-1` | |
| `GNO_DEPLOYER_MNEMONIC` | — | required for deploy/seed, never committed |
| `GNO_DEPLOYER_ADDRESS` | — | the funded `g1…` address; derived from the key when unset |
| `GNO_DEPLOY_GAS_FEE` | `5000ugnot` | approved range `1000ugnot`..`100000ugnot` |
| `GNO_DEPLOY_GAS_WANTED` | `5000000` | approved range `500000`..`20000000` |
| `GNO_MAX_DEPOSIT` | `1000000ugnot` | approved range `0ugnot`..`10000000ugnot` |
| `GNO_CALL_GAS_FEE` | `2000ugnot` | seed calls |
| `GNO_CALL_GAS_WANTED` | `2000000` | seed calls |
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
