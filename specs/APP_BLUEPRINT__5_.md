# Lintel — Application Blueprint

> **APPROVED SPECIFICATION — GATE 9 PASSED 2026-12-05. Build not yet authorized.**
> Engineering companion to `FRONTEND_SPEC.md` (visual/interaction truth) and `GNO_ARCHITECTURE.md` (chain/RPC truth). On conflicts: chain behavior → `GNO_ARCHITECTURE.md`; visual behavior → `FRONTEND_SPEC.md`; everything else → this file.
> **No application or contract code may be written until the user explicitly instructs an agent to build.**

---

## 1. Blueprint status and source of truth

| Item | Value |
|------|-------|
| Status | Approved at Gate 9 (2026-12-05); build not yet authorized |
| Source of truth | `GATE_DECISIONS.md` (ledger of approved choices) → `GNO_ARCHITECTURE.md` → `FRONTEND_SPEC.md` → this file |
| Repository (origin) | **`https://github.com/dr4ken-soul/Lintel`**, default branch `main`. The only repo: all code is committed and pushed here. |
| Repo layout (monorepo, single package manager `pnpm`) | `web/` (Next.js app) · `gno/` (Gno packages & realms with `gno test`) · `scripts/` (deploy + seed) · `data/` (deployment manifest) |
| Definition of done | See `COMPLETE IMPLEMENTATION RULE` in §14 |

### Decisions and evidence
- Full triad (`/p/` + `/r/` + web) approved to target Technical Quality (40%) and Builder Retention ("imported by another project") — Gate 1.
- Zero off-chain database; Onyx state + deterministic permalinks — Gate 2.
- Groq server-side with proven model IDs — Gate 1.
- Walletless dry-runs via `vm/qeval` verified live against `onyx-1` — Gate 1 / research.
- Onyx RPC has no WebSocket subscriptions → confirmation uses `tx` polling — `GNO_ARCHITECTURE.md` §1.

### System boundary
```
┌──────────────────────────── Browser (judge / builder) ────────────────────────────┐
│  Next.js UI (RSC + client components)  ── Adena extension (window.adena)          │
└──────────────┬───────────────────────────────┬────────────────────────────────────┘
               │ HTTPS (reads, dry-runs)        │ signed tx (writes)
┌──────────────▼───────────────┐   ┌────────────▼─────────────────────────────────┐
│ web/ server routes           │   │ Onyx onyx-1 RPC  https://rpc.onyx.testnets…   │
│  /api/compile  /api/redteam  │   │  p/<d>/lintel · r/<d>/lintel · r/<d>/treasury │
│  (GROQ_API_KEY server-only)  │   │  any realm (inspect)                          │
└──────────────┬───────────────┘   └───────────────────────────────────────────────┘
               │ HTTPS
        ┌──────▼──────┐        ┌──────────────────────────┐
        │ Groq API    │        │ scripts/deploy-onyx (CI) │ gnokey/gnodev
        └─────────────┘        └──────────────────────────┘
Out of scope: databases, auth, custody of user keys, mainnet deployment, off-chain indexers.
```

---

## 2. Product structure

### Route and screen map
| Route | Renderer | Data sources | Writes |
|-------|----------|-------------|--------|
| `/` | RSC shell + client `StatutesClient` | `r/…/lintel.GetStatuteJSON`, `GetReceiptsJSON`, `GetStatsJSON`; `/status` | Register/Toggle/Trip/Reset via receipt |
| `/s/[statute]` | RSC (param decode) + client registration check | URL param; `GetStatuteJSON` | Register via receipt |
| `/vault` | RSC shell + client `VaultClient` | `bank/balances/<treasury>`, `GetStatsJSON`, `GetReceiptsJSON`, `treasury.DryRunAction`, `/api/redteam` | `AgentPayout/Rebalance/UpdateConfig` via receipt |
| `/inspect` | client `InspectClient` (`?realm=`) | `vm/qfuncs`, `vm/qfile`, `/status` | none |
| `/integrate` | RSC (manifest) + client dry-run | `data/deployment.onyx.json`, `SimulateCheck` | none |
| `#receipt` | global client `<dialog>` | Adena / commands | all |

### Navigation ownership
- `Header` (server component, reads manifest for network pill defaults) renders both the desktop nav and the mobile header; `MobileTabBar` is rendered only under `md` via CSS (not JS) to avoid hydration mismatch.
- `Footer` is a pure server component (no client islands; the product has no motion toggle).
- `ReceiptDialog` is mounted once in `app/layout.tsx` inside `LintelProvider`.

---

## 3. User flows and interaction contracts

### F1 — Author → Compile → Dry-run → Register (`/`)
1. User activates `+ Draft new clause` → `composer.open=true`, textarea focused.
2. `Compile` → `POST /api/compile { rule, target, func?, clauseId }` → `{ gno, params, hash, model, elapsedMs }` validated by `zod`. UI stage `compiled`.
3. `Dry-run on Onyx` → for each of 5 canonical vectors: `vm/qeval r/…/lintel.SimulateCheck(...)` (or `treasury.DryRunAction`) → verdict table; rail traces first HALT vector (or last vector if all pass).
4. `Register on-chain` → receipt dialog. Adena: `makeMsgCallMessage(pkgpath=r/…/lintel, func=RegisterClause, args=[…])`. On confirm → poll `tx` → `confirmed{hash,height}` → clause list refetches; the new clause appears with `§04`.
5. Failure at any step → stage `error`, input preserved, `Retry` repeats only the failed step.

### F2 — Prove a halt (`/vault`)
1. Load: telemetry + receipts (RSC prefetch, client revalidate every 20s while visible).
2. Dry-run: `treasury.DryRunAction(agentAddr, funcName, recipient, amount, extra)` → verdict JSON → table + Stamp.
3. Execute (only if Allowed): receipt dialog → Adena `DoContract` `AgentPayout` → poll → confirmed → telemetry refetch; receipt row appears with tx link.

### F3 — Scan (`/inspect`)
1. Submit realm → `vm/qfuncs` + `vm/qfile` (list) in parallel.
2. Select file → `vm/qfile` (content) → SHA-256 via `crypto.subtle` → matrix built from `qfuncs` JSON + source heuristics.
3. `Draft clause` → `router.push('/#composer')` with `sessionStorage['lintel:composer'] = { target, func }`.

### F4 — Integrate (`/integrate`)
Read-only; Copy buttons; `Run a live dry-run` → `SimulateCheck` with manifest-derived args → inline Stamp.

### Gesture and input ownership
| Surface | Vertical scroll | Horizontal | Tap/Click | Keyboard |
|---------|-----------------|-----------|-----------|----------|
| Page | native, never hijacked, no snap | native (none expected) | native | native |
| Code blocks | native | native `overflow-x-auto` | Copy button | Copy focusable |
| Clause rows | native (unfold changes height, no scroll lock) | — | toggles | Enter/Space on `<button>` |
| `<dialog>` open | background inert (native `showModal`) | — | tab panels | Tab trap native; Esc closes (guarded while confirming) |
| Canvas | none (`pointer-events-none`) | — | — | — |
No swipe navigation, no pull-to-refresh overrides, no custom scroll containers except the sticky rail (`overflow-auto` on desktop).

---

## 4. State model and ownership

Single provider: `LintelProvider` (React context + `useReducer`), one `walletState` consumed by header, composer, rail and dialog.

### State transition table
| Slice | From → Event → To | Guard | Side effect |
|-------|-------------------|-------|-------------|
| wallet | `unavailable` → mount, no `window.adena` | — | — |
| wallet | `disconnected` → click Connect → `connecting` → success → `connected{address}` | user approves | `adena.GetAccount` |
| wallet | `connected` → chain ≠ onyx-1 → `wrong_network` | — | — |
| wallet | `wrong_network` → Switch → `connected` | `SwitchNetwork` ok | — |
| wallet | any → `accountsChanged` → recompute | — | — |
| chain | `idle` → mount → `loading` → `live{height}` / `error{msg}` | `/status` | 15s poll; pause on hidden |
| composer | `idle` → compile → `compiling` → `compiled` / `error` | input non-empty | `/api/compile` |
| composer | `compiled` → dry-run → `dry_running` → `dry_run_done` / `error` | — | `vm/qeval` × vectors |
| receipt | closed → open(action) → `idle` → confirm → `confirming` → `confirmed` / `halted` / `error` | wallet `connected` | Adena + `tx` poll |
| receipt | `confirming` → cancel → `idle` (note: tx may still land) | user | stop polling |
| simulator | `idle` → `running` → `done{verdict}` / `error` | — | `DryRunAction` |
| arena | `idle` → `generating` → `simulating` → `done{attacks[]}` / `error` | — | `/api/redteam` + `DryRunAction` × N |
| scanner | `idle` → `scanning` → `scanned` / `error` | path regex `^gno\.land/[pre]/[a-z0-9_/]+$` | `qfuncs`/`qfile` |

---

## 5. Data model and contracts

### TypeScript domain types (`lib/types.ts`)
```ts
export type Verdict = { allowed: boolean; clauseId: string | null; code: string; reason: string; remainingBudgetUgnot: number | null };
export type ClauseSpec = { id: string; title: string; kind: 'SPEND_CAP' | 'ALLOWLIST' | 'WINDOW_CAP' | 'RESERVE_FLOOR' | 'FUNC_LOCK' | 'ORIGIN_LOCK' | 'CUSTOM';
  maxAmountUgnot?: number; windowBlocks?: number; windowCapUgnot?: number; minReserveBps?: number;
  allowedRecipients?: string[]; blockedFuncs?: string[]; requireDirect?: boolean; active: boolean; rule: string; gnoSource: string; sha256: string };
export type Statute = { key: string; target: string; agent: string; clauses: ClauseSpec[]; breakerTripped: boolean; registeredHeight: number | null };
export type Receipt = { id: string; block: number; action: string; agent: string; clauseId: string | null; allowed: boolean; code: string; reason: string; txHash: string | null };
export type ChainFacts = { network: string; blockHeight: number; checkedAt: number };
export type Deployment = { network: 'onyx-1'; deployer: string; pkgpath: string; realmpath: string; treasurypath: string; deployTx: string[]; deployHeight: number; seededAt: number };
```

### Requests and mutations
| Endpoint / call | Method | Input | Output | Errors (verbatim surfaced) |
|-----------------|--------|-------|--------|-----------------------------|
| `/api/compile` | POST | `{ rule: string; target: string; func?: string; clauseId: string; network: string }` | `{ gno: string; params: Partial<ClauseSpec>; hash: string; model: 'openai/gpt-oss-120b'; elapsedMs: number }` | `400 INVALID_INPUT` · `401 GROQ_KEY_MISSING` · `429 GROQ_RATE_LIMITED` · `502 GROQ_UPSTREAM` · `504 GROQ_TIMEOUT` |
| `/api/redteam` | POST | `{ rule: string; target: string; n: 1..5 }` | `{ attacks: { label: string; text: string; args: SimArgs }[]; model: 'qwen/qwen3.8-27b'; elapsedMs: number }` | same classes |
| `POST $RPC abci_query vm/qeval` | POST | `{ path:'vm/qeval', data: base64(expr) }` | `ResponseBase.Data` (Gno tuple text) | `RPC_CODE_EXEC_DISABLED` · `RPC_REALM_NOT_FOUND` · `RPC_TIMEOUT` · `RPC_BAD_DATA` |
| `POST $RPC status` | POST | `{}` | `sync_info.latest_block_height`, `node_info.network` | `RPC_UNREACHABLE` |
| `POST $RPC abci_query bank/balances/<addr>` | POST | — | coins JSON | `RPC_UNREACHABLE` |
| `POST $RPC abci_query vm/qfile` / `vm/qfuncs` / `vm/qrender` | POST | path + base64(pkgpath[/file[:args]]) | text / JSON / markdown | `RPC_REALM_NOT_FOUND` |
| `POST $RPC tx` | POST | `{ hash }` | `height`, `tx_result` | `TX_NOT_FOUND` (poll) · `TX_FAILED` (deliver_tx code ≠ 0, log contains `LINTEL_HALT:`) |
| Adena `DoContract` | wallet | `/vm.m_call` or `/vm.m_run` msgs | `{ hash, height? }` | user rejected · wrong network · on-chain panic |
| `gnokey maketx call|run` (display only) | CLI | exact args | — | — |

Groq prompt contract (`lib/groq.ts`): system prompt pins output to a JSON schema via `response_format: json_schema`; compiler returns `{ clause: Partial<ClauseSpec>, gno: string }`; red-team returns `{ attacks: [...] }` where each `args` is constrained to the `SimulateCheck`/`DryRunAction` signature. Output is **validated**, never trusted: `gno` is shown to the user as-is but only executed on-chain after dry-run; parametric values are clamped to `int64`.

---

## 6. Integrations, permissions, and privacy

| Integration | Permission / secret | Where used | Privacy |
|-------------|--------------------|-----------|---------|
| Onyx RPC | none (public) | RSC + client | no PII; only realm paths and addresses |
| Groq | `GROQ_API_KEY` | server routes only (`server-only` import) | rule text sent to Groq; UI states this under the composer: `Your rule text is sent to Groq for compilation. Nothing else leaves this page.` |
| Adena | user approval per tx | browser only | Lintel never sees keys; requests only `onyx-1` |
| `gnokey` | user's own keybase | user terminal | not touched by app |
| `gnomcp` | user's MCP config | user's agent | not touched by app |
| Deploy script | `GNO_DEPLOYER_MNEMONIC` | CI/local `.env.local`, git-ignored, temporary keybase deleted after run | never logged; addresses only in `data/deployment.onyx.json` |
| Analytics | **none** | — | — |

Security rules: no `dangerouslySetInnerHTML` except for `gnoweb`-style markdown of our own `Render()` output rendered through a sanitizing markdown renderer (`react-markdown` without `rehype-raw`); CSP default-src `'self'`, connect-src `https://rpc.onyx.testnets.gno.land https://rpc.gno.land` (plus preview host), img-src `'self' data:`; no third-party scripts.

---

## 7. Component and code organization

```
lintel/
├─ pnpm-workspace.yaml · package.json · tsconfig.base.json · .env.example · .gitignore
├─ .nvmrc (22) · .editorconfig · README.md
├─ web/
│  ├─ package.json  next react react-dom typescript tailwindcss @tailwindcss/postcss motion zod
│  │                @gnolang/gno-js-client @adena-wallet/sdk react-markdown vitest @playwright/test
│  ├─ next.config.ts · tsconfig.json · postcss.config.mjs · playwright.config.ts · vitest.config.ts
│  ├─ app/
│  │  ├─ layout.tsx            <LintelProvider> Header <main> Footer ReceiptDialog RegistrationMarks
│  │  ├─ page.tsx              '/'      RSC: fetch statutes → <StatutesClient initial=…>
│  │  ├─ s/[statute]/page.tsx  decode param (generateMetadata) → <StatuteSheet>
│  │  ├─ vault/page.tsx        RSC: telemetry → <VaultClient initial=…>
│  │  ├─ inspect/page.tsx      <InspectClient/> (reads ?realm=)
│  │  ├─ integrate/page.tsx    reads data/deployment.onyx.json → <IntegrateGuide/>
│  │  ├─ api/compile/route.ts  POST (server-only)
│  │  ├─ api/redteam/route.ts  POST (server-only)
│  │  ├─ globals.css           @theme tokens + keyframes
│  │  ├─ icon.png              supplied `Minimal Black Arch Emblem.png` resized to 512×512 (favicon) · apple-icon.png 180×180 same art
│  ├─ public/brand/    lintel-logo-mark.png (supplied `Minimal LINTEL Logo Mark.png`, transparent lockup, trimmed) · lintel-logo-mark.source.png (untouched original)
│  │  └─ not-found.tsx         halt sheet
│  ├─ components/
│  │  ├─ chrome/   Header.tsx MobileTabBar.tsx Footer.tsx NetworkPill.tsx WalletButton.tsx RegistrationMarks.tsx
│  │  ├─ statutes/ ClauseRow.tsx StatuteLedger.tsx Composer.tsx CallStackRail.tsx
│  │  ├─ vault/    Telemetry.tsx Simulator.tsx Arena.tsx ReceiptsTable.tsx
│  │  ├─ inspect/  Scanner.tsx SourceViewer.tsx CrossingMatrix.tsx
│  │  ├─ integrate/ IntegrateGuide.tsx
│  │  ├─ shared/   Stamp.tsx CodeBlock.tsx VerdictTable.tsx ReceiptDialog.tsx Tabs.tsx HaltSheet.tsx Skeleton.tsx ErrorBoundary.tsx
│  │  └─ icons.tsx (hand-authored inline SVG set)
│  ├─ lib/
│  │  ├─ provider/LintelProvider.tsx (reducer + contexts) · hooks.ts (useWallet, useChain, useReceipt…)
│  │  ├─ gno/rpc.ts (JSON-RPC fetch wrappers, timeouts, error classes) · decode.ts (Gno tuple parser) · commands.ts (gnokey/gnomcp builders)
│  │  ├─ groq.ts (server) · schemas.ts (zod) · permalinks.ts (base64url codec) · verdict.ts · wallet.ts (adena) · format.ts (ugnot↔GNOT, short hash) · sha.ts
│  │  └─ types.ts · deployment.ts (manifest loader) · constants.ts (RPC URLs, poll intervals)
│  ├─ data/deployment.onyx.json (generated; committed after deploy) · deployment.local.json (gnodev)
│  └─ tests/ (vitest) · e2e/ (playwright)
├─ gno/
│  ├─ go.mod (gno.land) · Makefile (targets: test, lint, deploy-local)
│  ├─ p/<deployer>/lintel/   lintel.gno (types, EvaluateAll, Assert, FormatAuditRow) · lintel_test.gno (table-driven)
│  ├─ r/<deployer>/lintel/   lintel.gno (state, RegisterClause, ToggleClause, Trip/Reset, CheckAndRecord, RecordRefusal) · queries.gno (SimulateCheck, GetStatuteJSON, GetReceiptsJSON, GetStatsJSON) · render.gno (Render) · lintel_test.gno
│  └─ r/<deployer>/treasury/ treasury.gno (AgentPayout, AgentRebalance, AgentUpdateConfig, Deposit, DryRunAction, Render) · treasury_test.gno (imports r/…/lintel via test realm)
└─ scripts/
   ├─ deploy-onyx.sh        wraps gnokey addpkg ×3 + seed calls; writes manifest
   ├─ seed.ts               registers §01–§03, runs 1 allowed + 1 halted payout via gnokey
   └─ verify-live.mjs       post-deploy: qeval each query fn, qfile sha compare, prints table
```

Component rules: server components by default; `"use client"` only where state/events exist; no component > 200 lines (split into `shared/`); props typed with domain types; no `any`; `lib/gno/*` is the only place that touches RPC.

---

## 8. Platform, accessibility, and responsive behavior
- Reference `FRONTEND_SPEC.md` §8–§9; enforced by Playwright `a11y` checks (`@axe-core/playwright`) in e2e for the five routes at both viewports, zero serious/critical violations.
- Hydration safety: block height renders only after mount (`suppressHydrationWarning` on the pill value) to avoid SSR/client mismatch.
- Mobile: bottom bar is CSS-only (`md:hidden`); `main` gets `pb-16 md:pb-0`.

---

## 9. Visual and motion linkage
- All motion durations/easings are CSS variables in `globals.css`; the `motion` library uses the same token values so CSS and JS animations stay in lockstep. Motion is always on: no reduce-motion toggle and no OS `prefers-reduced-motion` short-circuit (user decision, 2026-12-05).
- Strict numeral integrity is enforced by a `CountUp` component: verified live numeric values animate from zero to the exact final value over 480ms; missing, malformed, or non-finite values render an explicit unavailable state; hashes and non-numeric identifiers never animate.
- Verdicts always render through `<Stamp tone icon label>` so color + icon + text stay coupled.

---

## 10. Dependencies, tools, and install plan
| Package | Version policy | Why | License |
|---------|---------------|-----|---------|
| `next` | latest stable 15.x | App Router, RSC, route handlers | MIT |
| `react`, `react-dom` | 19.x | runtime | MIT |
| `typescript` | 5.x | strict | Apache-2.0 |
| `tailwindcss`, `@tailwindcss/postcss` | 4.x | tokens via `@theme` | MIT |
| `motion` | 12.x | trace + stamp animations | MIT |
| `zod` | 4.x | API validation | MIT |
| `@gnolang/gno-js-client` | 1.4.x | typed ABCI provider | Apache-2.0 |
| `@adena-wallet/sdk` | latest | wallet messaging | MIT |
| `react-markdown` | 10.x | our `Render()` markdown | MIT |
| `vitest`, `@vitejs/plugin-react` | latest | unit tests | MIT |
| `@playwright/test`, `@axe-core/playwright` | latest | visual + a11y audit | Apache-2.0 / MPL-2.0 |
| Gno toolchain | `v1.8.0` (`gno`, `gnokey`, `gnodev`) | contracts, tests, deploy | Apache-2.0 |
| `groq` SDK | none (plain `fetch`) | avoid extra dep | — |

Install: `pnpm install` (web), `go install github.com/gnolang/gno/cmd/gno@v1.8.0` + `gnokey` + `gnodev` (or `make toolchain`). No global installs beyond the Gno toolchain. **No library may be added beyond this table without user approval** (No-Substitution Rule).

---

## 11. Loading, failure, and lifecycle
| Situation | Behaviour |
|-----------|-----------|
| Initial load | RSC fetches statutes/receipts with 8s timeout; on failure renders page with `chainState=error` and inline halt sheet in the ledger (`Onyx RPC unreachable: <verbatim>`) + Retry; nav and hero still render |
| Async stage | Skeleton bars + `role="status"` text; AbortController on unmount/route change |
| Groq error | Halt-in-place, verbatim class, Retry; input preserved in `sessionStorage` |
| RPC error | Halt-in-place, verbatim; Retry; chain pill shows `unreachable` |
| Adena missing | Receipt Adena tab shows `Adena extension not detected.` + install link + auto-focuses `gnokey` tab |
| User rejects tx | `receipt.status=error` reason `Rejected in wallet.`; dialog stays open |
| On-chain panic | `TX_FAILED` → `halted` with `LINTEL_HALT:<clause>:<code>:<reason>` parsed and shown verbatim + human line |
| Poll timeout (30s) | `error` `Transaction not found after 30s. It may still confirm. Check gnoweb.` with hash |
| Route change mid-async | Abort; no state written |
| `document.hidden` | Stop chain polling and canvas rAF |
| Deployment manifest missing | Build fails fast with clear message: `Run scripts/deploy-onyx.sh or copy data/deployment.example.json` |

---

## 12. Implementation sequence
1. Scaffold monorepo, tokens, fonts, chrome (header/bottom bar/footer/canvas), provider skeleton, `lib/gno/rpc.ts` + `decode.ts` + unit tests.
2. Gno: `p/…/lintel` + tests → `r/…/lintel` + `Render()` + tests → `r/…/treasury` + tests → `gnodev` deploy → manifest.local.
3. `/` ledger + clause rows + rail (reads only) → composer UI states → `/api/compile` → dry-run vectors.
4. Receipt dialog + Adena + `tx` polling + command builders (gnokey/gnomcp).
5. `/vault` (telemetry, simulator, receipts) → `/api/redteam` + arena.
6. `/inspect` → `/integrate` → `/s/[statute]`.
7. `scripts/deploy-onyx.sh` + seed → live manifest → `verify-live.mjs`.
8. Playwright visual + a11y audit at `1440×900` and `390×844`; fix; `next build`; final live verification.

---

## 13. Acceptance criteria and consistency review
- [ ] All five routes match `FRONTEND_SPEC.md` §6 compositions (screenshot diff ≤ 0.1% excluding live numbers).
- [ ] All state transitions in §4 implemented and covered by vitest reducer tests.
- [ ] Every write path has three tabs in the receipt; Adena path confirmed live at least once; `gnokey` command executed verbatim at least once.
- [ ] Halt-in-place verified by forcing Groq 429 and RPC failure in e2e.
- [ ] No component imports RPC directly (lint rule: only `lib/gno/*`).
- [ ] axe: zero serious/critical on all routes at both viewports.
- [ ] `GNO_ARCHITECTURE.md` §4 payload shapes match `lib/gno/rpc.ts` byte-for-byte.

---

## 14. Open questions and handoff
**Gate 9 resolved (2026-12-05):** no open questions remain. Canonical dry-run vectors (approved): `0.40 GNOT allowlisted` (Allowed), `0.60 GNOT allowlisted` (Halt §01), `0.40 GNOT unlisted` (Halt §02), `3×0.40 within window` (Halt §03), `AgentUpdateConfig by agent` (Halt §02 func lock).

### COMPLETE IMPLEMENTATION RULE (standing command)
**Whenever the user says "build completely", implement everything end to end: every feature, integration, configuration, test and deployment described in `FRONTEND_SPEC.md`, `GNO_ARCHITECTURE.md`, this blueprint and `BUILD_GUIDE.md`, with real live integrations (live `gno test`, live `onyx-1` deployment via `.env` deployer key, live RPC/ABCI reads and simulations, live Groq compile and red-team, live Adena and `gnokey`/`gnomcp` flows), not mocks, not local-only, not partial. Run all tests (`gno test`, `gno lint`, `vitest`, `tsc --noEmit`, `next build`, Playwright audit, `scripts/verify-live.mjs`), verify, and fix every issue found. Nothing may be skipped, postponed or left unfinished. The only acceptable remaining steps are (1) `.env` credentials/secrets that require the user's input (`GROQ_API_KEY`, funded `GNO_DEPLOYER_MNEMONIC` if the faucet requires interactive CAPTCHA) and (2) final live testing that requires the user's participation (clicking approve in the Adena extension). Never claim completion while anything is unfinished; if genuinely blocked by an external dependency, state the blocker precisely and what is needed. Definition of done: fully built, live-integrated, configured and verified, with nothing outstanding except the two permitted steps.**
