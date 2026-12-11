# CLAUDE.md — Lintel

Standing orders for any AI coding agent (Claude Code, Cursor, Gemini CLI, or similar) working in this repository. Read this file completely before touching any file. Then read `GNO_ARCHITECTURE.md`, `APP_BLUEPRINT.md`, `FRONTEND_SPEC.md`, `BUILD_GUIDE.md`, and `GATE_DECISIONS.md`.

---

## 0. PRE-BUILD GATE (NON-NEGOTIABLE)

**The specification set was approved by the user on 2026-12-05 (Gate 9). Build authorization was withheld in that session: do not write, scaffold, or modify any application or contract code until the user explicitly instructs you to build.** When the user says "build completely" (or an equivalent explicit build instruction), that instruction **is** the authorization: §2 applies in full and no further confirmation gate is needed. Until then, only spec edits explicitly requested by the user are permitted.

---

## 1. PROJECT OVERVIEW

- **Name:** Lintel (single word; never prefix anything with "Gno").
- **What:** Plug-and-Play Semantic Firewall & Guardrail Package for AI Sessions on Gno.land. Plain-language rules are compiled into deterministic Gno predicates and enforced synchronously at Interrealm crossings; breaches halt the call on-chain with a structured reason.
- **Where:** Gno.land **Onyx testnet (`onyx-1`)** for the Gnome Tavern Hackathon (deadline 2026-12-18 01:00 UTC). Mainnet is out of scope.
- **Triad:** `gno.land/p/<deployer>/lintel` (pure package) · `gno.land/r/<deployer>/lintel` (policy registry + circuit breaker + `gnoweb` `Render()`) · `gno.land/r/<deployer>/treasury` (companion vault proving enforcement) · Next.js web app.
- **AI:** Server-side Groq only. `openai/gpt-oss-120b` compiles rules; `qwen/qwen3.8-27b` generates adversarial red-team attacks. `GROQ_API_KEY` is server-only.
- **Wallet:** Walletless for all reads and dry-runs. Writes via Adena (browser) or copy-ready `gnokey` / `gnomcp` commands.
- **Data:** Zero off-chain database. Onyx chain state + deterministic `/s/[statute]` permalinks + `data/deployment.onyx.json`.
- **Judging weights:** Technical 40% · User appeal 20% · Creativity 20% · Docs & demo 20%. Optimize for maximum winning potential; time is not a constraint.
- **Project repository:** **`https://github.com/dr4ken-soul/Lintel`** (origin, default branch `main`). This is the one and only repo: all code lives here and every commit is pushed here. See §7.

---

## 2. STANDING COMMAND — RULE: COMPLETE IMPLEMENTATION — NO UNFINISHED WORK

**Whenever the user says "build completely" (or "build it", "implement", "finish the project"), it means: implement everything from beginning to end. Every feature, function, integration, configuration, test, and deployment described in `FRONTEND_SPEC.md`, `GNO_ARCHITECTURE.md`, `APP_BLUEPRINT.md`, and `BUILD_GUIDE.md` must be fully built with real live integrations: live Gno contracts passing `gno test`, live `onyx-1` deployment through the `.env` deployer key, live RPC/ABCI reads and simulations, live Groq compilation and red-teaming, live Adena and `gnokey`/`gnomcp` flows. Not mocks. Not local-only. Not partial.**

**Nothing may be skipped, postponed, stubbed, or left as "TODO". Run all tests (`gno test ./...`, `gno lint ./...`, `vitest run`, `tsc --noEmit`, `next build`, Playwright audit, `scripts/verify-live.mjs`), verify functionality, and fix every issue found.**

**The only acceptable remaining steps are:**
1. `.env` credentials or secrets that require the user's input (`GROQ_API_KEY`; a funded `GNO_DEPLOYER_MNEMONIC` if the testnet faucet requires an interactive CAPTCHA), and
2. Final live testing or confirmation that requires the user's participation (clicking Approve inside the Adena extension).

**Never claim a task is complete while any implementation remains unfinished. If genuinely blocked by an external dependency or permission, explain the exact blocker and what is needed to proceed.**

**Definition of done:** Everything requested is fully built, integrated live (not just locally), configured, and verified, with nothing outstanding except the two permitted steps above.

---

## 3. HARD RULES

### 3.1 No-Substitution Rule
Do not replace, downgrade, or fake any approved choice. No mock RPC, no mock Groq, no mock wallet, no mock receipts, no hardcoded chain numbers, no placeholder logos, no "for now" alternatives. If something cannot be done, stop and explain the blocker.

### 3.2 Dependency Rule
Only the dependencies listed in `APP_BLUEPRINT.md` §10 may be installed (all MIT / Apache-2.0). Adding anything else requires explicit user approval. No component libraries, no icon packages, no CSS-in-JS, no state libraries.

### 3.3 Honesty Rule (chain + AI)
- Every chain figure (block height, balance, gas, hash, count) must come from a live response and be displayed with its block height where the design requires it. Never fabricate or estimate numbers. Verified numeric live readouts count up to their exact final value over 480ms; hashes and other non-numeric identifiers are never animated. Accessible names expose the final value, never an intermediate frame.
- Groq output is shown verbatim and validated; it is never replaced by canned text on failure.
- Failure policy is **Halt-in-Place + Retry**: show the verbatim error class and message, preserve the user's input, offer Retry. Never silently fall back.
- No fabricated metrics, testimonials, customer logos, or mock screenshots presented as proof.

### 3.4 Copy Rule (interface copy)
- Full stop ends a thought; a comma carries it on. No comma splices, no choppy fragments unless the fragment is complete on its own.
- **No em dashes (`—`) in interface copy.** Use a full stop or a comma.
- No AI hype words. Plain, precise, institutional English matching the approved lead and proof copy exactly:
  - Lead: `Session caps limit how much an agent can spend. Lintel governs what its code is allowed to do.`
  - Proof: `Write a plain-language rule, compile it into deterministic Gno, and halt any crossing call that violates it on Onyx.`

### 3.5 Icon & Brand Rule
- Icons: **hand-authored inline SVG only** (`components/icons.tsx`), `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.75"`, square caps, miter joins, `aria-hidden="true"` with an adjacent text label. No emoji, no Unicode glyph icons, no icon library.
- Brand: **two user-supplied files at the root of the project repo `github.com/dr4ken-soul/Lintel` (branch `main`) are the only brand assets.** `Minimal LINTEL Logo Mark.png` (verified 1536×1024 transparent RGBA lockup: arch emblem over the word LINTEL, black ink) is the site logo for header and footer on paper `#F6F4EF`. `Minimal Black Arch Emblem.png` (verified 1254×1254 opaque, cream ≈ `#F8F5EE` background, symbol only) is the favicon, apple-icon, and the asset for any external surface (README, submission art, embeds). Use both exactly as supplied: never recolor, redraw, regenerate, or ship a placeholder. Prep (trim/resize) per `BUILD_GUIDE.md` §3.1; destinations `web/public/brand/lintel-logo-mark.png`, `web/app/icon.png`, `web/app/apple-icon.png`. Raw URLs are in `FRONTEND_SPEC.md` §4 if the files are missing.

### 3.6 Visual System Rule
Use the tokens in `FRONTEND_SPEC.md` §4 exactly: paper `#F6F4EF`, sheet `#FFFFFF`, ink `#141413`, pass `#0D6E4B`, halt `#B42318`, warn `#9A6700`; Newsreader / Instrument Sans / JetBrains Mono; `rounded-none` / `rounded-[2px]`; 1px ink rules; no gradients, no glass, no centered hero trio, no card grids. Green and red are reserved for verdicts and always paired with icon + text.

### 3.7 Motion Rule
Durations are tokens only: 120ms hover · 180ms receipt/stamp · 240ms unfold · 480ms crossing trace and 480ms numeric count-up. **Motion is always on (explicit user decision, 2026-12-05): there is no reduce-motion toggle, switch, or setting anywhere in the UI, and the OS `prefers-reduced-motion` preference must not disable, shorten, or skip any signature. Never add such a control.** Nothing else animates. Layout never animates except the clause unfold.

### 3.8 Chain Rule
- All RPC access goes through `web/lib/gno/*`. Components never call `fetch` to the RPC directly.
- Payload shapes must match `GNO_ARCHITECTURE.md` §4 byte-for-byte.
- Target network is `onyx-1` only. Never `pearl-1`, `gnoland1`, or `staging`.
- Gno code must be deterministic (no `time.Now()`, no randomness in predicates), pass `gno test` and `gno lint`, and keep `/p/` free of `/r/` imports.
- `GNO_DEPLOYER_MNEMONIC` is used only by `scripts/deploy-onyx.sh` on a temporary keybase that is deleted afterwards. It is never read by the web server and never logged.

### 3.9 Accessibility Rule
WCAG 2.2 AA minimum: landmarks, one `h1` per route, visible focus ring, ≥44px mobile targets, labels on every input, `role="status"`/`role="alert"` on async outcomes, native `<dialog>` with focus return, no color-only meaning, contrast pairs per `FRONTEND_SPEC.md` §9. (Motion is always on by product decision; do not add a reduced-motion control.)

### 3.10 Gate Discipline
Decisions in `GATE_DECISIONS.md` marked **Approved** are final. **Proposed** items may be refined only with user approval. Any new product decision (new route, new library, new AI provider, new copy) must be asked, not assumed.

---

## 4. REPOSITORY MAP

Root = `https://github.com/dr4ken-soul/Lintel` (default branch `main`); every path below is relative to that repo root.

```
web/                 Next.js app (App Router, React 19, TS strict, Tailwind v4)
  app/               routes: / · /s/[statute] · /vault · /inspect · /integrate · /api/compile · /api/redteam
  components/        chrome · statutes · vault · inspect · integrate · shared · icons.tsx
  lib/               provider · gno/{rpc,decode,commands} · groq · schemas · permalinks · verdict · wallet · format · sha · types · deployment · constants
  data/              deployment.onyx.json (live manifest) · deployment.local.json (devnet)
  public/brand/      lintel-logo-mark.png (supplied lockup, trimmed) · lintel-logo-mark.source.png (original)
  app/icon.png · app/apple-icon.png   favicon + iOS icon generated from the supplied arch emblem
  tests/ e2e/        vitest units · Playwright visual + axe audit
gno/                 Gno v1.8.0 sources
  p/<deployer>/lintel/     pure package + tests
  r/<deployer>/lintel/     policy realm, queries, Render + tests
  r/<deployer>/treasury/   companion vault + tests
scripts/             deploy-onyx.sh · seed.ts · verify-live.mjs
```

---

## 5. VERIFICATION COMMANDS (run all before claiming done)

```bash
cd gno && gno test ./... && gno lint ./... && cd ..
pnpm --filter web exec tsc --noEmit
pnpm --filter web test
pnpm --filter web build
pnpm --filter web exec playwright test
node scripts/verify-live.mjs          # after live deployment
```
Then walk the 18-row verification matrix in `BUILD_GUIDE.md` §8 and paste the results into the final report. Items that require the user (Adena approve click, faucet CAPTCHA) are listed explicitly as pending user participation, never as "done".

---

## 6. COMMUNICATION RULES

- Before starting a build: restate the plan in ≤10 lines and confirm the authorization exists.
- During a build: report what is live vs. local vs. pending at the end of each phase.
- When blocked: state the exact command, the exact error, and the exact thing needed from the user.
- Never say "complete", "done", "finished", or "all tests pass" unless every verification command above has actually run and passed in this session.

---

## 7. REPOSITORY & PUSH RULES

- **Project repository (origin): `https://github.com/dr4ken-soul/Lintel`, default branch `main`.** It is the only repository. All work is done inside it and pushed back to it; never create a second repo.
- If the working directory is not this repo yet, clone it first: `git clone https://github.com/dr4ken-soul/Lintel.git && cd Lintel`. The two brand files sit at the repo root (§3.5); the six spec `.md` files belong at the repo root too.
- Commit directly on `main` (or a short-lived branch merged into `main`) with imperative messages prefixed by area: `web:`, `gno:`, `scripts:`, `docs:`. **Push after each verified phase of `APP_BLUEPRINT.md` §12** so progress is never only local.
- Never commit `.env.local`, `GNO_DEPLOYER_MNEMONIC`, `.gnokey-deploy/`, or any key material. Confirm `.gitignore` lists them before the first commit.
- Never force-push or rewrite history on `main`.
- `data/deployment.onyx.json` **is** committed and pushed (it carries the live package paths used by `/integrate` and the footer); push it before deploying the web app.
