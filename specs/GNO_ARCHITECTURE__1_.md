# Lintel — Gno.land On-Chain & RPC Architecture

> **APPROVED SPECIFICATION — GATE 9 PASSED 2026-12-05. Build not yet authorized.**
> Companion to `FRONTEND_SPEC.md` and `APP_BLUEPRINT.md`.
> **If any frontend assumption, prompt, or helper conflicts with the GnoVM, Interrealm v2, or Onyx (`onyx-1`) RPC behavior documented here, this file wins.**
> No application or contract code may be written until the user explicitly instructs an agent to build.

---

## 1. Network Truth (`onyx-1` Testnet & `gnoland-1` Mainnet Line)

Verified against official Gno.land documentation (`https://docs.gno.land/resources/gnoland-networks/`, checked 2026-12-05):

| Property | Onyx Testnet (Hackathon Target) | Mainnet (Retention Target) | Local Devnet (`gnodev`) |
|----------|---------------------------------|----------------------------|-------------------------|
| **Chain ID** | `onyx-1` | `gnoland-1` | `dev` |
| **JSON-RPC Endpoint** | `https://rpc.onyx.testnets.gno.land:443` | `https://rpc.gno.land:443` | `http://127.0.0.1:26657` |
| **Alias RPC** | `https://rpc.latest.testnets.gno.land:443` | — | — |
| **WebSocket** | `wss://rpc.onyx.testnets.gno.land:443/websocket` | `wss://rpc.gno.land:443/websocket` | `ws://127.0.0.1:26657/websocket` |
| **`gnoweb` Base URL** | `https://onyx.testnets.gno.land` | `https://gno.land` | `http://127.0.0.1:8888` |
| **GraphQL Tx Indexer** | `https://indexer.onyx.testnets.gno.land/graphql` | `https://indexer.gno.land/graphql` | — |
| **Testnet Faucet** | `https://faucet.gno.land` | None (real GNOT) | Auto-funded at boot |
| **Toolchain Target** | Gno `v1.8.0`+ (`gno`, `gnokey`, `gnodev`) | Same | Same |
| **Retired Networks** | `pearl-1` (Pearl), `gnoland1` (Betanet), `staging` (503 since 2026-07-10) — **NEVER target these.** | | |

### Important Chain Mechanics
1. **No WebSocket Event Subscriptions:** Gno/TM2 JSON-RPC is request-response only (`docs.gno.land/builders/rpc-clients/`). Detecting transaction confirmation or state updates uses transaction broadcast response + lightweight block-height/query polling.
2. **Storage Deposit (`ugnot`):** Storing persistent realm state on Onyx locks `ugnot` (~100 `ugnot` per byte). Deployment transactions (`addpkg`) and state-growing `MsgCall` transactions require sufficient gas (`-gas-wanted 10000000` to `25000000` for `addpkg`, `5000000` to `10000000` for `MsgCall`) plus account balance to cover the storage deposit.
3. **Address-Based Namespaces:** Every `g1...` deployer address automatically owns `gno.land/p/<g1-addr>/...` and `gno.land/r/<g1-addr>/...` on Onyx without requiring governance namespace registration.
   - Pure Package Path: `gno.land/p/<DEPLOYER_ADDR>/lintel`
   - Firewall Realm Path: `gno.land/r/<DEPLOYER_ADDR>/lintel`
   - Companion Vault Path: `gno.land/r/<DEPLOYER_ADDR>/treasury`
4. **Project Naming Compliance:** Neither package names (`lintel`, `treasury`) nor UI titles may use the `"Gno"` prefix or imply official endorsement by Gno.land.

---

## 2. Why Dual-Layer Enforcement? (GnoVM Determinism & Interrealm v2)

In Gno:
- **Pure packages (`/p/`)** are stateless and **immutable** post-deployment; they cannot import `/r/` realms (`docs.gno.land/resources/gno-interrealm-v2/`).
- **Realms (`/r/`)** hold persistent state and expose crossing functions declared with `func Fn(cur realm, ...)`. Caller provenance is inspected via `runtime.PreviousRealm()` / `runtime.OriginCaller()` and attached coins via ` banker.OriginSend()`.
- **Ephemeral packages (`/e/`)** execute arbitrary Go/Gno `main()` scripts in the caller's user-realm context within a single atomic transaction (`MsgRun` in Adena / `gnokey maketx run` / `gnomcp` `gno_run`).

To be **both** a plug-and-play library that other realms import **and** an expressive AI-compiled semantic firewall for arbitrary rules across *any* existing Onyx realm, Lintel implements two synchronized, deterministic Gno layers:

### Layer 1: Synchronous Cross-Realm Guard (`/p/.../lintel` + `/r/.../lintel`)
For realm builders (and our companion `treasury` realm):
1. **`gno.land/p/<DEPLOYER_ADDR>/lintel` (Pure Package):**
   - Zero external `/r/` dependencies so **any** pure package or realm on Gno.land can `import "gno.land/p/<DEPLOYER_ADDR>/lintel"`.
   - Defines canonical types and pure deterministic evaluator functions:
     - `ActionContext`: `{ RealmPath string, FuncName string, Caller address, OriginCaller address, IsDirectUserCall bool, CoinsSent int64, Recipient address, Amount int64, Args []string, BlockHeight int64, VaultBalanceBefore int64 }`
     - `ClauseSpec`: `{ ID string, Title string, Kind ClauseKind, MaxAmount int64, WindowBlocks int64, WindowCap int64, MinReserveBps int64, AllowedRecipients []address, BlockedFuncs []string, RequireDirectUser bool, Active bool }`
     - `Verdict`: `{ Allowed bool, ClauseID string, Code string, Reason string, RemainingBudget int64 }`
     - `EvaluateAll(clauses []ClauseSpec, windowSpent int64, ctx ActionContext) Verdict` — pure, deterministic, unit-tested in isolation, O(N) over active clauses with zero heap bloat.
     - `FormatAuditRow(v Verdict, ctx ActionContext) string` — canonical Markdown formatter for `gnoweb` `Render()`.
2. **`gno.land/r/<DEPLOYER_ADDR>/lintel` (Stateful Policy & Circuit-Breaker Realm):**
   - Imports `gno.land/p/<DEPLOYER_ADDR>/lintel`.
   - Stores per-owner / per-session **Statutes** (collections of `ClauseSpec`s + SHA-256 hash of the natural-language + `.gno` source), sliding block-window spend accumulators, emergency **Circuit-Breaker** state (`Frozen bool`), and an append-only ring/list of **Crossing Receipts** (both `ALLOWED` and `HALTED` attempts with block height and caller).
   - Exposes Crossing Functions (`func ...(cur realm, ...)`):
     - `RegisterClause(cur realm, targetRealm string, agentAddr address, id, title, kind string, maxAmount, windowBlocks, windowCap, minReserveBps int64, recipientsCSV, blockedFuncsCSV string, requireDirect bool, gnoSource string) string`
     - `ToggleClause(cur realm, statuteKey string, clauseID string, active bool)`
     - `TripCircuitBreaker(cur realm, statuteKey string, reason string)` / `ResetCircuitBreaker(cur realm, statuteKey string)`
     - `CheckAndRecord(cur realm, agentAddr address, funcName string, recipient address, amount int64, vaultBalanceBefore int64, argsSummary string) (bool, string)` — invoked across realm boundaries by protected realms like `treasury`; panics with structured `LINTEL_HALT:<ClauseID>:<Code>:<Reason>` on breach (when atomic revert is desired) or records a non-reverting refusal receipt via `RecordRefusal` in dry-run/audit mode.
   - Exposes Read-Only Query Functions (callable free via `vm/qeval`):
     - `SimulateCheck(targetRealm string, agentAddr string, funcName string, recipient string, amount int64, vaultBalanceBefore int64) string` — returns deterministic JSON string with per-clause pass/halt breakdown, remaining sliding-window allowance, and Interrealm hop trace.
     - `GetStatuteJSON(targetRealm string, agentAddr string) string`
     - `GetReceiptsJSON(targetRealm string, limit int) string`
     - `GetStatsJSON() string`
     - `Render(path string) string` — rich `gnoweb` Markdown UI supporting `""` (overview + live statutes + recent halts), `"statute/<key>"` (full statute clauses + `.gno` predicates), and `"receipt/<id>"` (detailed crossing trace + prefilled `txlink` actions).

### Layer 2: Arbitrary Compiled Gno Guard (`MsgRun` `/e/` Envelope)
When a user writes a bespoke domain rule (for example, *"Never swap if pool reserve ratio shifts more than 1.5%, and require memo prefix 'INV-2026-'"*) or wants to guard an **existing third-party Onyx realm** that hasn't imported Lintel yet:
1. Groq (`openai/gpt-oss-120b`) compiles the English rule into **both**:
   - Parametric `ClauseSpec` parameters (when representable in Layer 1), **and**
   - A complete, inspectable `.gno` guard function + `package main` `/e/` `MsgRun` wrapper that imports the target realm + `p/.../lintel`, asserts pre-state and post-state invariants around the crossing call, and `panic("LINTEL_HALT: ...")` if any condition fails—rolling back the entire transaction atomically.
2. Before any user signs, Lintel dry-runs the exact call against live Onyx state via ABCI `vm/qeval` / `.app/simulate` and displays the exact frame-by-frame Interrealm trace and gas/block metadata.

---

## 3. Companion Target Realm: `gno.land/r/<DEPLOYER_ADDR>/treasury`

Built to prove real, live protection on Onyx without touching strangers' funds:
- Holds real testnet `ugnot` (seeded by the deployer script at build time, plus an open `Deposit(cur realm)` function so any judge can top it up).
- Tracks `Owner`, authorized `AgentSessionAddr`, `ReserveFloorBps`,Whitelisted `Payees`, and operation nonces.
- Imports both `gno.land/p/<DEPLOYER_ADDR>/lintel` and `gno.land/r/<DEPLOYER_ADDR>/lintel`.
- Exposes realistic agent-callable crossing functions:
  1. `AgentPayout(cur realm, recipient address, amount int64, memo string)` — calls `lintel.CheckAndRecord(cross, ...)` before transferring `ugnot` via `banker`.
  2. `AgentRebalance(cur realm, targetPool address, amount int64, maxSlippageBps int64)` — checks slippage, reserve floor, and window cap through Lintel.
  3. `AgentUpdateConfig(cur realm, newPayee address)` — sensitive admin-like mutation that Statute `§02`/`§03` explicitly blocks for non-owner agent keys (`BLOCKED_FUNCTION`).
  4. `DryRunAction(agentAddr string, funcName string, recipient string, amount int64, argExtra string) string` — read-only `vm/qeval` entry point returning the exact live Lintel evaluation JSON against `treasury`'s current `ugnot` balance at the latest Onyx block height!
  5. `Render(path string) string` — native `gnoweb` treasury ledger showing current `ugnot` balance, active Lintel link, and recent agent operations.

---

## 4. Exact ABCI & JSON-RPC Contracts

All chain reads run over standard HTTPS POST to `GNO_RPC_URL` (`https://rpc.onyx.testnets.gno.land:443`) so they never depend on a local binary in production serverless routes:

### 4.1 Latest Block Height (`/status`)
- **Request:** `{"jsonrpc":"2.0","id":1,"method":"status","params":{}}`
- **Extracted values:** `result.sync_info.latest_block_height` (parsed as integer `blockHeight`) and `result.node_info.network` (must equal `"onyx-1"`).
- **Rule:** Every single chain read response returned by `/api/chain/*` attaches `{ blockHeight, network }` from the live node. No on-chain figure is ever rendered in the UI without its block number.

### 4.2 Read-Only Expression Evaluation (`abci_query` -> `vm/qeval`)
- **Request:**
  ```json
  {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "abci_query",
    "params": {
      "path": "vm/qeval",
      "data": "<base64-encoded: gno.land/r/<addr>/lintel.GetStatsJSON()>"
    }
  }
  ```
- **Decoding:** Base64-decode `result.response.ResponseBase.Data`. Gno's `vm/qeval` returns typed Go tuple text such as `("{\"totalStatutes\":3,...}" string)`. Our parser (`lib/gno/decode.ts`) deterministically unwraps Gno string literals (unescaping `\"` and `\n`) and checks `ResponseBase.Error` first.
- **Node Refusal Handling:** Per Gno PR #6413 (`rpc.allow_code_execution`), if an RPC node ever refuses `vm/qeval` with HTTP 403 or `allows no code execution`, the client surfaces the verbatim error class (`RPC_CODE_EXEC_DISABLED`) rather than faking output.

### 4.3 Live Realm Source & Function Introspection (`/inspect` Route)
Used to inspect **any** deployed realm on Onyx (including other Gnome Tavern submissions!):
1. **List files in package (`vm/qfile`):**
   - `path: "vm/qfile"`, `data: base64("gno.land/r/gnoland/wugnot")` -> returns newline-separated `.gno` filenames in that realm.
2. **Fetch exact `.gno` file source (`vm/qfile`):**
   - `path: "vm/qfile"`, `data: base64("gno.land/r/gnoland/wugnot/wugnot.gno")` -> returns the exact live on-chain source bytes!
3. **Fetch exported function signatures (`vm/qfuncs`):**
   - `path: "vm/qfuncs"`, `data: base64("gno.land/r/gnoland/wugnot")` -> returns JSON array of exported functions, parameters, and return types.
4. **Fetch `gnoweb` Markdown output (`vm/qrender`):**
   - `path: "vm/qrender"`, `data: base64("gno.land/r/<addr>/lintel:")` -> returns live rendered Markdown.

---

## 5. Signing & Transaction Broadcast Contracts

Lintel supports three honest, real execution paths—zero mock receipts:

### 5.1 Browser Wallet Path (Adena Wallet)
- Detected via `window.adena` (or `@adena-wallet/sdk`).
- **Network verification:** Calls `adena.GetAccount()` and checks `chainId === "onyx-1"`. If on mainnet or another chain, prompts `adena.SwitchNetwork("onyx-1")` (with `adena.AddNetwork` if `onyx-1` is not yet configured in the user's extension).
- **Contract Call (`DoContract`):**
  - Message type `/vm.m_call` for `RegisterClause`, `ToggleClause`, `TripCircuitBreaker`, or `AgentPayout`.
  - Message type `/vm.m_run` when executing an `/e/` guarded `MsgRun` script.
  - Returns real `hash`, `height`, and `deliver_tx` events, or structured `LINTEL_HALT` abort reason if the transaction reverted on-chain.

### 5.2 CLI / Agent Path (`gnokey` & `gnomcp`)
Every write action in Lintel's Receipt Dialog also renders two copy-ready, exact tabs alongside Adena:
1. **`gnokey` tab:** Pre-filled `gnokey maketx call` or `gnokey maketx run` command with `-pkgpath`, `-func`, `-args`, `-gas-fee 100000ugnot`, `-gas-wanted 8000000`, `-chainid onyx-1`, `-remote https://rpc.onyx.testnets.gno.land:443`.
2. **`gnomcp` tab:** Pre-filled MCP tool invocation JSON (`gno_call` / `gno_run` / `gno_session_propose` scope config) so users running Claude Code, Cursor, or Gemini CLI with `gnomcp` can paste the prompt/scope directly into their AI coding agent.

### 5.3 Build-Time Live Deployment & Seed Script (`scripts/deploy-onyx.sh` / `.ts`)
Using `GNO_DEPLOYER_MNEMONIC` in `.env.local`:
1. Imports the key into an isolated, git-ignored temporary keybase (`.gnokey-deploy/`).
2. Queries `bank/balances/<DEPLOYER_ADDR>` on `onyx-1`.
3. Publishes `gno.land/p/<DEPLOYER_ADDR>/lintel`, `gno.land/r/<DEPLOYER_ADDR>/lintel`, and `gno.land/r/<DEPLOYER_ADDR>/treasury` to `https://rpc.onyx.testnets.gno.land:443`.
4. Seeds the companion `treasury` with testnet `ugnot`, registers Statutes `§01`–`§03` in `r/.../lintel`, executes **at least 1 real allowed agent payout** and **at least 1 recorded refusal receipt** on Onyx, and writes the verified addresses, tx hashes, and deployment block numbers to `data/deployment.onyx.json` (committed and pushed to the project repository `https://github.com/dr4ken-soul/Lintel`, branch `main`).

---

## 6. COMPLETE IMPLEMENTATION RULE

**This is a standing command to any AI agent reading this file.**

Whenever the user says **“build completely,”** it means implement everything from beginning to end: every requested feature, function, integration, configuration, and deployment. This includes actual live integrations (real Gno `v1.8.0` compilation & tests, live `onyx-1` package/realm deployment, live RPC/ABCI reads, live Groq compiler & red-team calls, live Adena + `gnokey`/`gnomcp` execution), not just local implementations, mockups, or partial builds.

Nothing should be skipped, postponed, or left unfinished. Complete the implementation, run all possible tests, verify functionality, and fix any issues found.

The only acceptable remaining steps are providing `.env` credentials or secrets that require the user's input, and final live testing or confirmation that requires the user's participation.

Never claim a task is complete while any implementation remains unfinished. If genuinely blocked by an external dependency or permission, clearly explain the blocker and what is needed.

**Definition of done:** Everything requested is fully built, integrated not just locally but live too, configured, and verified, with nothing outstanding except the explicitly permitted steps above.
