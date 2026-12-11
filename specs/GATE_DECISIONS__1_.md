# Lintel — Gate Decision Ledger

> **APPROVED HANDOFF RECORD — GATE 9 PASSED 2026-12-05.**
> This ledger records every decision reached across **Gates 0–9** for **Lintel** (built for the **Gnome Tavern Hackathon | Gno.land**, deadline **2026-12-18 01:00 UTC**).
> The six-file specification set was approved by the user on 2026-12-05. **Build authorization was withheld in that session:** no application code, dependency installation, or transaction broadcast may begin until the user explicitly instructs an agent to build. Secrets (`GROQ_API_KEY`, deployer mnemonic) will be supplied by the user at the deploy step.

---

## 1. Source Reading & Intake Ledger

Every attached reference file in the workspace upload bundle was read completely from Line 1 through EOF before Gate 0:

| # | File | Lines Read | Status | Role in Lintel |
|---|------|-----------:|--------|----------------|
| 1 | `README.md` | 1–33 (EOF) | Complete | Bundle overview and scope rules |
| 2 | `SKILL.md` | 1–39 (EOF) | Complete | Non-negotiable icon, brand, copy, and gate rules |
| 3 | `FRONTEND_SKILL.md` | 1–172 (EOF) | Complete | Core UX, copy rules, state modeling, exact Tailwind spec standard |
| 4 | `CREATIVE_DIRECTION_PLAYBOOK.md` | 1–146 (EOF) | Complete | Concept comparison, monochrome distinctiveness check, anti-slop |
| 5 | `DESIGN_TRENDS_SKILL.md` | 1–135 (EOF) | Complete | Quiet utility, tactile archival specificity, functional AI |
| 6 | `COMPOSITION_RECIPES.md` | 1–353 (EOF) | Complete | Recipes #2, #4, #17, #19, #21, #23 adapted for Lintel |
| 7 | `UI_UX_INTERACTION_GUIDE.md` | 1–248 (EOF) | Complete | Gesture ownership, single-ID state sync, native `<dialog>`, WCAG 2.2 |
| 8 | `INTERACTION_MOTION_PLAYBOOK.md` | 1–225 (EOF) | Complete | Motion contracts, interruption/retargeting, strict numeral rules |
| 9 | `IMAGEGEN_SKILL.md` | 1–175 (EOF) | Complete | 5 asset jobs, background vs. foreground proof separation |
| 10 | `PROMPT_TEMPLATE.md` | 1–235 (EOF) | Complete | Sequential Gate 0–9 structure and internal consistency rules |
| 11 | `REFERENCE_CATALOG.md` | 1–175 (EOF) | Complete | Tool/skill/library catalog and audit boundaries |
| 12 | `TOOLING_AND_ASSETS_GUIDE.md` | 1–352 (EOF) | Complete | Runtime vs. CLI vs. MCP distinction, install justification |
| 13 | `FRONTEND_SPEC_TEMPLATE.md` | 1–367 (EOF) | Complete | Scaffold for `FRONTEND_SPEC.md` |
| 14 | `APP_BLUEPRINT_TEMPLATE.md` | 1–225 (EOF) | Complete | Scaffold for `APP_BLUEPRINT.md` |
| 15 | `APP_BLUEPRINT.md` (Terse sample) | 1–336 (EOF) | Complete | Structural reference for blueprint rigor & Complete Implementation Rule |
| 16 | `BUILD_GUIDE.md` (Terse sample) | 1–143 (EOF) | Complete | Structural reference for verification matrix & live deployment flow |
| 17 | `CLAUDE.md` (Terse sample) | 1–194 (EOF) | Complete | Structural reference for standing agent commands & No-Substitution Rule |
| 18 | `FRONTEND_SPEC.md` (Terse sample) | 1–543 (EOF) | Complete | Structural reference for token layer, exact Tailwind strings, & motion table |
| 19 | `image-1.png` | Visual inspection | Complete | DoraHacks Gnome Tavern prize pool ($40,000 GNOT), tags, 232 builds |

**Explicitly Noted Omissions (Approved in Gate 0):**
- `SOURCE_AUDIT_LEDGER.md` was referenced in `README.md` / `PROMPT_TEMPLATE.md` but not included in the 18 attached `.md` uploads.
- A literal heading named `"Step 3D"` was not present in the attached bundle; its specification-output requirements are fulfilled via `FRONTEND_SPEC_TEMPLATE.md` + `PROMPT_TEMPLATE.md` Gate 9 + the precision benchmark in the attached `FRONTEND_SPEC.md`.

---

## 2. Gate-by-Gate Decision Table

Status tags: **Approved** (explicitly selected by user) · **Proposed** (implementation detail derived from approved gates, subject to Gate 9 review) · **Deferred** (explicitly out of scope).

| Gate | Decision Topic | Selected Choice | Status | Notes / Implications |
|------|----------------|-----------------|--------|----------------------|
| **0A** | Project Name | **`Lintel`** | **Approved** | Single-word noun; zero `"Gno"` prefix (complies with Hackathon Section 2 naming rule). |
| **0B** | Creative Territory & Fingerprint | **A + C Hybrid: Living Statute Sheet + Customs Crossing Ledger** | **Approved** | Warm Archival Paper (`#F6F4EF`) + Iron Ink (`#141413`), full-width numbered clauses (`§01`…) that unfold inline, paired with a sticky right-hand Interrealm Call-Stack Crossing Rail. |
| **0C** | Design Dials | **`DESIGN_VARIANCE: 7` · `MOTION_INTENSITY: 5` · `VISUAL_DENSITY: 7`** | **Approved** | Asymmetric editorial document + live VM trace; crisp mechanical motion; high code/state precision without clutter. |
| **0D** | Missing File Handling | Proceed with the 18 attached files and record omissions transparently | **Approved** | Documented in §1 above. |
| **1A** | AI Provider & Model Strategy | **Groq API (Server-side)** using **`openai/gpt-oss-120b`** (compiler) + **`qwen/qwen3.8-27b`** (adversarial red-team), verified live against `/v1/models` | **Approved** | Server-only `GROQ_API_KEY`; rate-limit serialized queue (≤30 RPM); strict JSON output schemas. |
| **1B** | Live Target Realm Strategy | **Live Companion `treasury` Realm + Universal Onyx Realm Inspector** | **Approved** | Deploys a real companion realm importing `p/.../lintel` so judges can test allowed + blocked calls safely, plus an inspector for any deployed Onyx realm. |
| **1C** | Wallet, CLI & Signing Model | **Walletless Dry-Run + User Adena / `gnokey` / `gnomcp` + Build-Time `.env` Deployer** | **Approved** | Judges can author, compile, and dry-run (`vm/qeval` + `.app/simulate`) with zero wallet. State writes use Adena or copyable `gnokey`/`gnomcp`. Build script uses `.env` deployer mnemonic to ship live Onyx contracts & seed real txs. |
| **1D** | On-Chain Package Triad | **Full Triad: `/p/.../lintel` + `/r/.../lintel` + `/r/.../treasury` + Web App** | **Approved** | Directly targets upfront Technical Quality (40%) and Builder Retention ($30k pool) "imported by another project" & direct-tx criteria. |
| **2A** | Platform & Navigation | **Responsive Web App + `gnoweb` `Render()` Twin; Hybrid Navigation** | **Approved** | Fixed `h-14` top ledger header on desktop (`≥768px`) + fixed `h-16` bottom 4-tab bar on mobile (`<768px`). Zero hamburger menu. |
| **2B** | Persistence & Deep Links | **Zero Off-Chain Database (Stateless URLs + Onyx Chain State)** | **Approved** | Registered statutes & halted breach receipts live on Onyx (`onyx-1`); unsaved compiled statutes encode deterministically in `/s/[statute]`. |
| **3A** | Route Map | **5 Routes:** `/`, `/s/[statute]`, `/vault`, `/inspect`, `/integrate` | **Approved** | Clean separation between Statute Authoring (`/`), Permalink Proof (`/s/[statute]`), Adversarial Vault Sandbox (`/vault`), Universal Realm Scanner (`/inspect`), and Builder Integration (`/integrate`). |
| **3B** | Companion Realm Name | **`treasury`** (`gno.land/r/<deployer>/treasury`) | **Approved** | Single-word, zero `"Gno"` prefix, institutional clarity. |
| **3C** | Core Positioning Copy | **Lead:** *"Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do."* · **Proof:** *"Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx."* | **Approved** | Adheres strictly to `FRONTEND_SKILL.md` copy rules (no em dashes in UI copy, no AI hype buzzwords). |
| **3D** | Failure & Honesty Policy | **Strict Halt-in-Place + Retry (Zero Canned AI Fallback)** | **Approved** | Missing `GROQ_API_KEY`, rate limits, or timeouts halt at the exact clause/stage with verbatim error class and a `Retry` button while preserving user input. |
| **4** | Interaction, State & Gesture Contracts | **Single `activeClauseId` source of truth, native `<dialog>` receipt, non-hijacking scroll/touch ownership** | **Approved** | One `walletState` shared by header and receipt dialog; vertical page scroll never hijacked. |
| **5A** | `/` Hero & Primary Screen | **Editorial Statement + Living Statute Sheet (`§01`…) + Sticky Customs Call-Stack Rail** | **Approved** | Combines Recipes #2, #4, #17, and #23 into an unmistakable monochrome silhouette. |
| **5B** | Interior App Screens | **`/vault` Asymmetric Workbench + Red-Team Arena; `/inspect` Stacked Scanner -> Crossing Matrix; `/integrate` 4-Rung Live Code Guide** | **Approved** | Every snippet and package address dynamically reflects the live Onyx deployment. |
| **5C** | Footer Composition | **3-Column Archival Colophon** | **Approved** (motion switch removed by user correction 2026-12-05, see §4.1) | Natural document height (`≤96px` gap above footer); displays live `onyx-1` block height, package paths, and `gnoweb` links. No reduce-motion control. |
| **6A** | Palette & Typography | **Warm Archival Paper (`#F6F4EF`), White Sheet (`#FFFFFF`), Iron Ink (`#141413`), Forest Pass (`#0D6E4B`), Vermilion Halt (`#B42318`) + Newsreader / Instrument Sans / JetBrains Mono** | **Approved** | High WCAG AA/AAA contrast; green/red strictly reserved for semantic verdicts paired with text + SVG icon. |
| **6B** | Motion & Numeral Integrity | **480ms Crossing Trace Beat, 480ms Numeric Count-Up, 240ms Clause Unfold, 180ms Receipt Dialog, Numeral Integrity Rule** | **Approved** | Verified live numeric figures count up to their exact final value over 480ms; hashes remain static; loading never shows estimated digits; accessible names always expose the final value. |
| **7A** | Background Role & Medium | **Native 2D `<canvas>` Archival Ledger Registration Marks** | **Approved** | `fixed inset-0 z-0 pointer-events-none`, DPR ≤ 1.5, 4.5% ink ceiling, coalesced rAF on resize/scroll only, absent behind opaque `#FFFFFF` sheets, paused only while the tab is hidden (no reduced-motion mode, see §4.1). |
| **7B** | Brand Mark & Icons | **User-supplied brand files + hand-authored 1.75px inline SVGs** | **Approved** (user supplied the files 2026-12-05, superseding the typeset-wordmark-only proposal) | Repo `github.com/dr4ken-soul/Lintel` (branch `main`), root: `Minimal LINTEL Logo Mark.png` = site lockup (verified 1536×1024 RGBA transparent, black ink, arch emblem + word LINTEL) rendered in header/footer on paper `#F6F4EF` with no background; `Minimal Black Arch Emblem.png` = favicon and external emblem (verified 1254×1254 RGB opaque, cream ≈ `#F8F5EE` background, symbol only; user: favicon background does not matter). Destinations `web/public/brand/lintel-logo-mark.png`, `web/app/icon.png` (512×512), `web/app/apple-icon.png` (180×180). Zero fabricated marks; zero third-party icon packages; zero emoji. |
| **8A** | Frontend & Chain Stack | **Next.js App Router + React 19 + TypeScript + Tailwind + `@gnolang/gno-js-client` + Direct ABCI JSON-RPC + `@adena-wallet/sdk` / `window.adena` + `motion` + `vitest` + Gno v1.8.0** | **Approved** | Permissive MIT / Apache-2.0 licenses only; zero unapproved registries or MCPs. |
| **8B** | Handoff Deliverable Set | **6 Files:** `FRONTEND_SPEC.md`, `APP_BLUEPRINT.md`, `GNO_ARCHITECTURE.md`, `BUILD_GUIDE.md`, `CLAUDE.md`, `GATE_DECISIONS.md` | **Approved** | Portable relative paths throughout so the files can be handed straight to any coding agent. |
| **8C** | Path Portability | **Portable Relative Project-Root Paths Only** | **Approved** | No hardcoded drive letters or machine-specific paths anywhere in the specifications. |
| **8D** | Project Repository | **`https://github.com/dr4ken-soul/Lintel`** (origin, default branch `main`) | **Approved** (user 2026-12-05) | The only repository: all code is committed and pushed here; the brand files sit at its root (see 7B). Push rules in `CLAUDE.md` §7. |

---

## 3. Implementation Details (Approved at Gate 9, 2026-12-05)

The following concrete engineering details were flagged as Proposed after Gate 8 and **approved by the user at Gate 9**. They are binding:

1. **Seeded Default Statutes (`§01`, `§02`, `§03`):** Pre-registered live on Onyx during the deployment script against the companion `treasury` realm:
   - `§01` **Per-Call Spend Ceiling:** Rejects any agent crossing call attempting to transfer or spend more than `500,000 ugnot` (0.5 GNOT) in a single transaction (`MAX_SINGLE_OUTFLOW_EXCEEDED`).
   - `§02` **Recipient Allowlist & Origin Check:** Permits outflows only to explicitly registered recipient addresses and requires direct EOA/session origin (`UNLISTED_RECIPIENT` / `UNAUTHORIZED_REALM_HOP`).
   - `§03` **Sliding Window Rate & Drain Guard:** Blocks rapid consecutive agent withdrawals exceeding `1,000,000 ugnot` (1.0 GNOT) within 200 blocks or reducing vault solvency below its 50% reserve floor (`RESERVE_FLOOR_BREACH`).
2. **Composable DSL + Custom Gno Predicate Architecture:** Why this matters: Gno pure packages (`/p/`) are immutable once deployed, and Gno realms (`/r/`) cannot dynamically `eval()` arbitrary uncompiled strings at runtime without an `/e/` `MsgRun` transaction. Therefore, Lintel uses a **dual enforcement architecture** (documented in `GNO_ARCHITECTURE.md`):
   - **On-Chain Parametric Rule AST (`/p/.../lintel` + `/r/.../lintel`):** Evaluates composable typed rule clauses (spend caps, sliding block-window limits, recipient allowlists/blocklists, function-selector locks, reserve ratios, caller-hop depth) stored in `/r/.../lintel` and checked synchronously inside any target realm via `lintel.Assert(...)`.
   - **Arbitrary Compiled Gno Guard (`MsgRun` `/e/` Envelope + `.app/simulate`):** Simultaneously compiles any custom plain-English rule into standalone idiomatic `.gno` verification code that wraps multi-realm agent calls atomically via `MsgRun` (`gno_run` / Adena `MsgRun`) and dry-runs live against Onyx state via `.app/simulate` and `vm/qeval`.
3. **Typography Loading:** Loaded via `next/font/google` (`Newsreader`, `Instrument_Sans`, `JetBrains_Mono`) with `display: 'swap'` and metric-compatible fallbacks so layout shift (`CLS`) is `0`.

---

## 4. Gate 9 Outcome (2026-12-05)

| Item | Outcome |
|------|---------|
| Six-file specification set | **Approved** as the deliverable (`FRONTEND_SPEC.md`, `APP_BLUEPRINT.md`, `GNO_ARCHITECTURE.md`, `BUILD_GUIDE.md`, `CLAUDE.md`, `GATE_DECISIONS.md`) |
| 3 Proposed implementation details (§3 above) | **Approved** as written |
| Build authorization | **Not granted.** The user chose "Approve documents only, do NOT build yet." Code may begin only when the user explicitly instructs an agent to build. |
| Secret handling | User will supply `GROQ_API_KEY` and a funded `GNO_DEPLOYER_MNEMONIC` in `.env.local` at the live deploy step. Everything else is to be built and verified first. |

### 4.1 Post-Gate 9 user correction (2026-12-05): no reduce-motion control

The user directed that the frontend, UI, landing page and footer carry **no reduce-motion option or toggle of any kind**, because the motion, animation and transition system must always be on and work exactly as proposed. Consequences applied across all six files: the footer `Reduce motion` switch is removed; `motionPref` state and the `data-motion` attribute are removed; the OS `prefers-reduced-motion` setting no longer short-circuits any signature; the canvas no longer draws a static reduced frame; reduced-motion columns and rows are removed from the interaction and verification tables; a new acceptance criterion asserts that every signature plays even with OS reduce-motion enabled.

**Handoff instruction for the next agent:** read `CLAUDE.md` first. When the user says "build completely", treat it as the explicit authorization and execute `CLAUDE.md` §2 in full.

---

## 5. COMPLETE IMPLEMENTATION RULE (Binding Across All Files)

**This is an explicit, standing command to any AI agent reading this repository.**

Whenever the user says **“build completely,”** it means implement everything from beginning to end: every requested feature, function, integration, configuration, and deployment. This includes actual live integrations (live Gno `onyx-1` deployments, live RPC/ABCI queries and simulations, live Groq compilation and adversarial red-teaming, live Adena wallet + `gnokey`/`gnomcp` flows), not just local implementations, mockups, or partial builds.

Nothing may be skipped, postponed, or left unfinished. Complete the implementation, run all possible tests (`gno test`, `gno lint`, `vitest`, production Next.js build, and live RPC verification), verify functionality, and fix any issues found.

The only acceptable remaining steps are:
1. Providing `.env` credentials or secrets that require the user's input (`GROQ_API_KEY`, funded `GNO_DEPLOYER_MNEMONIC` if testnet faucet is gated by interactive CAPTCHA), and
2. Final live testing or confirmation that requires the user's participation (e.g., interactive browser Adena extension click).

Never claim a task is complete while any implementation remains unfinished. If genuinely blocked by an external dependency or permission, clearly explain the blocker and what is needed.

**Definition of done:** Everything requested is fully built, integrated not just locally but live too, configured, and verified, with nothing outstanding except the explicitly permitted steps above.
