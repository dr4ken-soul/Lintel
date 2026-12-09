# Lintel Onyx scripts

Tooling for deploying, seeding and verifying the Lintel Gno packages on the
Onyx testnet (`chain id onyx-1`).

| Script | Purpose |
| --- | --- |
| `deploy-onyx.sh` | Deploys the pure package, treasury realm and policy realm. |
| `seed-onyx.sh` | Registers three statutes, produces one allowed and one halted receipt, writes the manifest. |
| `verify-live.mjs` | Live checks: `status`, `vm/qfile`, `vm/qeval`, `vm/qrender`. |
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

## Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `GNO_RPC_URL` | `https://rpc.onyx.testnets.gno.land:443` | public Onyx RPC |
| `GNO_CHAIN_ID` | `onyx-1` | |
| `GNO_DEPLOYER_MNEMONIC` | — | required for deploy/seed, never committed |
| `GNO_GAS_FEE` | `4000ugnot` | |
| `GNO_GAS_WANTED` | `4000000` | |
| `LINTEL_SEED_PLAN` | `data/seed/statutes.seed.json` | seed call list |
| `LINTEL_MANIFEST` | `data/deployment.onyx.json` | manifest path |

## Code execution disabled

A node started with `rpc.allow_code_execution = false` refuses the queries that
run code (`vm/qeval`, `vm/qeval_json`, `vm/qrender`, `.app/simulate`). That is a
node policy rather than a broken deployment, so `verify-live.mjs` reports those
checks as `BLOCKED` with the code `RPC_CODE_EXEC_DISABLED` and finishes with
`overall: BLOCKED`; `vm/qfile` and `status` still run and still have to pass.

## Tests

```sh
node --test test/scripts.test.mjs test/verify-live.e2e.test.mjs
```
