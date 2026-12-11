# Lintel — Build Guide

> **APPROVED SPECIFICATION — GATE 9 PASSED 2026-12-05. Build not yet authorized.**
> Runbook for taking Lintel from an empty folder to a verified live deployment on Gno.land Onyx (`onyx-1`) plus the Next.js web app.
> Read first: `CLAUDE.md` (standing orders) → `GNO_ARCHITECTURE.md` (chain truth) → `APP_BLUEPRINT.md` (structure) → `FRONTEND_SPEC.md` (visual truth).
> **No code may be written until the user explicitly instructs you to build (for example, "build completely").**

---

## 0. Standing Command — COMPLETE IMPLEMENTATION, NO UNFINISHED WORK

**Whenever the user says "build completely", implement everything end to end with real live integrations, run every test, verify, and fix every issue. The only things that may remain are `.env` secrets requiring the user's input and final live confirmation that requires the user's participation (for example, clicking Approve in the Adena extension). Never claim completion while anything is unfinished. If genuinely blocked, state the exact external blocker and what is needed.**

---

## 1. Prerequisites

| Tool | Version | Check |
|------|---------|-------|
| Node.js | 22 LTS | `node -v` |
| pnpm | 9+ | `pnpm -v` |
| Go | 1.23+ (for Gno toolchain) | `go version` |
| `gno`, `gnokey`, `gnodev` | **v1.8.0** | `gno version` |
| Groq API key | — | `curl -s -H "Authorization: Bearer $GROQ_API_KEY" https://api.groq.com/openai/v1/models` lists `openai/gpt-oss-120b` and `qwen/qwen3.8-27b` |
| Adena wallet (browser extension) | latest | for live writes in the UI |
| Playwright browsers | — | `pnpm --filter web exec playwright install chromium` |

Install the Gno toolchain:
```bash
go install github.com/gnolang/gno/cmd/gno@v1.8.0
go install github.com/gnolang/gno/cmd/gnokey@v1.8.0
go install github.com/gnolang/gno/cmd/gnodev@v1.8.0
```

---

## 2. Environment variables

Copy `.env.example` to `.env.local` (never commit `.env.local`; it is git-ignored). **The user supplies `GROQ_API_KEY` and `GNO_DEPLOYER_MNEMONIC` at the live deploy step (Gate 9c decision, 2026-12-05); build and verify everything that does not need them first, then request the secrets.**

| Variable | Required for | Example | Notes |
|----------|--------------|---------|-------|
| `GROQ_API_KEY` | Compiler + red-team | `gsk_…` | Server-only. Missing → composer halts with `GROQ_KEY_MISSING` and Retry; the rest of the app works. |
| `GNO_RPC_URL` | All chain reads | `https://rpc.onyx.testnets.gno.land:443` | Default to Onyx; `http://127.0.0.1:26657` for local devnet. |
| `GNO_CHAIN_ID` | Network guard | `onyx-1` | Must match `/status → node_info.network`; mismatch renders a halt banner. |
| `GNO_GNOWEB_URL` | Links | `https://onyx.testnets.gno.land` | |
| `GNO_DEPLOYER_MNEMONIC` | Deploy script only | 24 words | Build-time only. Temporary keybase `.gnokey-deploy/` is deleted after the run. Never read by the web server. |
| `NEXT_PUBLIC_DEPLOYMENT_MANIFEST` | Optional | `data/deployment.onyx.json` | Defaults to the committed manifest. |

---

## 3. Repository bootstrap

The project repository is **`https://github.com/dr4ken-soul/Lintel`** (default branch `main`). Everything below happens inside that clone and is pushed back to it (see `CLAUDE.md` §7).

```bash
git clone https://github.com/dr4ken-soul/Lintel.git
cd Lintel
pnpm init                 # only if package.json does not exist yet
# create pnpm-workspace.yaml: packages: ["web"]
pnpm --filter web create next-app@latest . --ts --app --tailwind --src-dir=false --import-alias "@/*" --use-pnpm --no-eslint
pnpm --filter web add motion zod react-markdown @gnolang/gno-js-client @adena-wallet/sdk
pnpm --filter web add -D vitest @vitejs/plugin-react @playwright/test @axe-core/playwright
mkdir -p gno/p gno/r scripts data
```

Then create the structure in `APP_BLUEPRINT.md` §7 exactly. Do not add dependencies outside `APP_BLUEPRINT.md` §10.

---

### 3.1 Brand assets (user-supplied; never generate a stand-in)

Both files live at the root of the project repo `github.com/dr4ken-soul/Lintel` (branch `main`). If they are absent in the build environment, download them:

```bash
curl -L -o "Minimal LINTEL Logo Mark.png"  "https://raw.githubusercontent.com/dr4ken-soul/Lintel/main/Minimal%20LINTEL%20Logo%20Mark.png"
curl -L -o "Minimal Black Arch Emblem.png" "https://raw.githubusercontent.com/dr4ken-soul/Lintel/main/Minimal%20Black%20Arch%20Emblem.png"
```

Verified 2026-12-05:

| File | Facts | Used as |
|------|-------|---------|
| `Minimal LINTEL Logo Mark.png` | 1536×1024 PNG, RGBA, transparent background, black `#000000` ink, arch emblem stacked over the word LINTEL (content ≈ 1119×907 px) | Site logo in header (`h-11 w-auto` desktop, `h-9 w-auto` mobile) and footer (`h-12 w-auto`) on paper `#F6F4EF`; no background needed; no extra text beside it |
| `Minimal Black Arch Emblem.png` | 1254×1254 PNG, RGB, fully opaque, cream background ≈ `#F8F5EE`, ink `#0F0F0F`, symbol only | Favicon `web/app/icon.png` (512×512), `web/app/apple-icon.png` (180×180), and any external surface (README, DoraHacks submission art, embeds) |

One-off prep (local tool step; not a project dependency). Pillow or ImageMagick, either is fine:

```bash
mkdir -p web/public/brand
cp "Minimal LINTEL Logo Mark.png" web/public/brand/lintel-logo-mark.source.png
python3 - <<'PY'
from PIL import Image
src = Image.open("Minimal LINTEL Logo Mark.png").convert("RGBA")
mask = src.getchannel("A").point(lambda a: 255 if a > 24 else 0)
box = mask.getbbox()
out = src.crop(box); out.save("web/public/brand/lintel-logo-mark.png", optimize=True)
print("trimmed lockup:", out.size)   # use these as <Image width height> in the header
em = Image.open("Minimal Black Arch Emblem.png").convert("RGB")
em.resize((512, 512), Image.LANCZOS).save("web/app/icon.png", optimize=True)
em.resize((180, 180), Image.LANCZOS).save("web/app/apple-icon.png", optimize=True)
print("icon + apple-icon written")
PY
```

Rules: never upscale, recolor, redraw, or regenerate either file; keep the untouched originals; the trimmed dimensions printed above are the `width`/`height` props for `next/image` in the header.

---

## 4. Gno contracts: write, test, verify locally

### 4.1 Pure package `gno/p/<deployer>/lintel/lintel.gno`
```gno
package lintel

type ClauseKind int
const (
  SPEND_CAP ClauseKind = iota
  ALLOWLIST
  WINDOW_CAP
  RESERVE_FLOOR
  FUNC_LOCK
  ORIGIN_LOCK
  CUSTOM
)

type ActionContext struct {
  RealmPath          string
  FuncName           string
  Caller             address
  OriginCaller       address
  IsDirectUserCall   bool
  Recipient          address
  AmountUgnot        int64
  ArgsSummary        string
  BlockHeight        int64
  VaultBalanceBefore int64
}

type ClauseSpec struct {
  ID               string
  Title            string
  Kind             ClauseKind
  MaxAmountUgnot   int64
  WindowBlocks     int64
  WindowCapUgnot   int64
  MinReserveBps    int64
  AllowedRecipients []address
  BlockedFuncs     []string
  RequireDirect    bool
  Active           bool
  GnoSource        string
}

type Verdict struct {
  Allowed             bool
  ClauseID            string
  Code                string
  Reason              string
  RemainingBudgetUgnot int64
}

func EvaluateAll(clauses []ClauseSpec, windowSpentUgnot int64, ctx ActionContext) Verdict { … }
func Assert(clauses []ClauseSpec, windowSpentUgnot int64, ctx ActionContext) { v := EvaluateAll(...); if !v.Allowed { panic("LINTEL_HALT:" + v.ClauseID + ":" + v.Code + ":" + v.Reason) } }
func FormatAuditRow(v Verdict, ctx ActionContext) string { … }
```
Rules: deterministic (no `time.Now()`, no realm access), pure, `int64` micro-units everywhere, codes are stable strings (`MAX_SINGLE_OUTFLOW_EXCEEDED`, `UNLISTED_RECIPIENT`, `UNAUTHORIZED_REALM_HOP`, `WINDOW_CAP_EXCEEDED`, `RESERVE_FLOOR_BREACH`, `BLOCKED_FUNCTION`, `CIRCUIT_BREAKER_TRIPPED`).

### 4.2 Policy realm `gno/r/<deployer>/lintel/`
- Files: `lintel.gno` (state + crossings), `queries.gno` (read-only, qeval-safe), `render.gno`, `lintel_test.gno`.
- Crossing functions take `cur realm` first; ownership = `cur.OriginCaller()` for `RegisterClause/ToggleClause/Trip/Reset` on their own statute key; `CheckAndRecord` callable by any realm but records caller realm via `cur.PreviousRealm()` and `cur.OriginCaller()`.
- Sliding window: map `agent → []{block, amount}` pruned to `WindowBlocks`.
- Receipts: append-only slice capped at 500 with monotonic `id`.
- `Render(path)` uses only `std` Markdown helpers; `""`, `statute/<key>`, `receipt/<id>`.

### 4.3 Companion realm `gno/r/<deployer>/treasury/`
- `AgentPayout(cur realm, recipient address, amount int64, memo string)`: `cross("lintel", "CheckAndRecord", ...)` before `banker.NewBanker(std).Send(ctx.Caller? → treasury pays recipient)`; on allowed, transfer coins, append op.
- `AgentRebalance`, `AgentUpdateConfig` (blocked for non-owner by §02/§03 func lock), `Deposit(cur realm)` (coins sent with the call), `DryRunAction(...)` read-only, `Render(path)`.
- Tests: `treasury_test.gno` deploys both realms with `inmemory` and asserts allowed/halted paths, including the panic string format.

### 4.4 Test and lint
```bash
cd gno && gno test ./... && gno lint ./...
```
Both must pass with zero warnings before any deployment.

### 4.5 Local devnet smoke
```bash
gnodev &                                 # chain id "dev", rpc 127.0.0.1:26657, gnoweb 127.0.0.1:8888
gnokey addpkgname … (see §6 with -remote http://127.0.0.1:26657 -chainid dev)
GNO_RPC_URL=http://127.0.0.1:26657 GNO_CHAIN_ID=dev pnpm --filter web dev
```
Verify in the UI: `/` lists 0 statutes → register §01 via composer or seed → `/vault` dry-run → `Halted §01` for 0.6 GNOT.

---

## 5. Web app build & verification

```bash
pnpm --filter web dev            # http://localhost:3000
pnpm --filter web exec tsc --noEmit
pnpm --filter web test           # vitest: decode.ts, permalinks.ts, verdict.ts, commands.ts, reducer
pnpm --filter web build          # production build, must be clean
pnpm --filter web exec playwright test   # visual + a11y at 1440×900 and 390×844
```

Playwright audit checklist (`web/e2e/audit.spec.ts`): screenshots of `/`, `/vault`, `/inspect`, `/integrate` at both viewports; axe zero serious/critical; a motion assertion that Clause Unfold (240ms), Crossing Trace (480ms), Receipt (180ms) and Stamp (180ms) actually animate and that no reduce-motion control exists in the DOM; no horizontal scroll at 390px; halt-in-place forced by routing `/api/compile` to 429 via `page.route`.

---

## 6. Live deployment to Onyx (`onyx-1`)

All commands below are what `scripts/deploy-onyx.sh` runs. Run them manually only for debugging.

```bash
export REMOTE=https://rpc.onyx.testnets.gno.land:443
export CHAINID=onyx-1
export KB=.gnokey-deploy
gnokey keybase init $KB --in-memory=false
echo "$GNO_DEPLOYER_MNEMONIC" | gnokey keybase add $KB deployer --recover --testnet
DEPLOYER=$(gnokey keybase list $KB | awk '/deployer/{print $1}')   # g1…
gnokey query account $DEPLOYER -remote $REMOTE -chainid $CHAINID    # must hold ugnot for gas + storage deposit
```

Fund the deployer at `https://faucet.gno.land` if the balance is zero (interactive CAPTCHA may require the user).

```bash
# 1. pure package
gnokey maketx addpkg $KB deployer "lintel" --pkgpath gno.land/p/$DEPLOYER/lintel --pkgdir gno/p/$DEPLOYER/lintel \
  -deposit 10000000ugnot -gas-fee 100000ugnot -gas-wanted 25000000 -broadcast -remote $REMOTE -chainid $CHAINID
# 2. policy realm
gnokey maketx addpkg $KB deployer "lintel" --pkgpath gno.land/r/$DEPLOYER/lintel --pkgdir gno/r/$DEPLOYER/lintel \
  -deposit 10000000ugnot -gas-fee 100000ugnot -gas-wanted 25000000 -broadcast -remote $REMOTE -chainid $CHAINID
# 3. companion realm
gnokey maketx addpkg $KB deployer "treasury" --pkgpath gno.land/r/$DEPLOYER/treasury --pkgdir gno/r/$DEPLOYER/treasury \
  -deposit 10000000ugnot -gas-fee 100000ugnot -gas-wanted 25000000 -broadcast -remote $REMOTE -chainid $CHAINID
# 4. seed treasury with 10 GNOT
gnokey maketx send $KB deployer g1<treasury-realm-addr> 10000000ugnot -gas-fee 100000ugnot -gas-wanted 1000000 -broadcast -remote $REMOTE -chainid $CHAINID
```
Then `scripts/seed.ts` (via `gnokey maketx call`):
1. `RegisterClause` ×3 (§01 SPEND_CAP 500000ugnot · §02 ALLOWLIST + FUNC_LOCK + ORIGIN_LOCK · §03 WINDOW_CAP 1000000ugnot/200 blocks + RESERVE_FLOOR 5000bps) targeting `gno.land/r/$DEPLOYER/treasury`.
2. `treasury.AgentPayout(payee, 400000ugnot, "seed allowed")` → must confirm.
3. `treasury.AgentPayout(payee, 600000ugnot, "seed halted")` → must fail with `LINTEL_HALT:§01:MAX_SINGLE_OUTFLOW_EXCEEDED:…` (recorded as a refusal receipt via `RecordRefusal` when the panic path is used, the tx reverts; therefore the seed also calls `lintel.RecordRefusal(...)` in a separate tx so the receipt exists on-chain).
4. Write `data/deployment.onyx.json`: `{ network, deployer, pkgpath, realmpath, treasurypath, deployTx[], deployHeight, seededAt }`.

Post-deploy verification (`scripts/verify-live.mjs`, must print all green):
```bash
node scripts/verify-live.mjs
#  status → network == onyx-1, prints height
#  vm/qfile gno.land/p/$DEPLOYER/lintel → file list; each file sha256 compared to local
#  vm/qeval r/$DEPLOYER/lintel.GetStatsJSON() → totalStatutes >= 3
#  vm/qeval r/$DEPLOYER/treasury.DryRunAction(...) 0.4 → allowed true; 0.6 → allowed false code MAX_SINGLE_OUTFLOW_EXCEEDED
#  vm/qrender r/$DEPLOYER/lintel: → non-empty markdown
```

---

## 7. Web deployment

Any Node host that runs `next build` + `next start` (Vercel, Fly, Railway, a VPS). Set `GROQ_API_KEY`, `GNO_RPC_URL`, `GNO_CHAIN_ID`, `GNO_GNOWEB_URL`. **Never** set `GNO_DEPLOYER_MNEMONIC` on the web host. Commit `data/deployment.onyx.json` before building so `/integrate` and the footer read the live paths.

---

## 8. Final live verification matrix (all must pass)

| # | Check | Command / action | Pass condition |
|---|-------|------------------|----------------|
| 1 | Gno unit tests | `gno test ./...` | ok, 0 fail |
| 2 | Gno lint | `gno lint ./...` | 0 warnings |
| 3 | TypeScript | `tsc --noEmit` | 0 errors |
| 4 | Unit | `vitest run` | all green |
| 5 | Build | `next build` | clean |
| 6 | Visual/a11y | `playwright test` | 8 screenshots + axe pass |
| 7 | Packages live | `verify-live.mjs` | 3 pkgpaths found, sha matches |
| 8 | Seed | `GetStatsJSON` | ≥3 clauses, ≥1 allowed + ≥1 halted receipt |
| 9 | Compiler | UI `/` → compile a rule | real `.gno` rendered, sha shown |
| 10 | Dry-run | UI `/` → Dry-run | verdict table with block height |
| 11 | Vault halt | `/vault` → 0.60 GNOT allowlisted → Dry-run | `HALTED §01` + verbatim reason |
| 12 | Vault pass | `/vault` → 0.40 GNOT allowlisted → Dry-run | `ALLOWED` |
| 13 | Adena write (user) | `/vault` → Execute → Approve in Adena | `CONFIRMED · block N` + hash |
| 14 | gnokey command | Copy from receipt → run in terminal | tx confirms |
| 15 | Inspect | `/inspect` → `gno.land/r/gnoland/wugnot` | files + source + matrix |
| 16 | Permalink | Copy permalink from §01 → open in private window | sheet + `Registered on Onyx · block …` |
| 17 | Motion always on | Playwright + manual check with OS reduce-motion enabled | every §7.4 signature plays at full duration; no reduce-motion control exists in the UI |
| 18 | Mobile | 390×844 | bottom bar, no horizontal scroll, rail stacked |
| 19 | Brand assets | `ls web/public/brand web/app/icon.png web/app/apple-icon.png` + header/footer screenshot at both viewports | lockup and favicon render from the supplied files; no text or drawn stand-in; lockup legible at `h-11`/`h-9` |

Items 13 (and faucet funding if gated) are the only steps that legitimately require the user.

---

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `vm/qeval` → 403 / `allows no code execution` | RPC node disables code execution | Surface `RPC_CODE_EXEC_DISABLED`; fall back to `vm/qrender` for read-only views; note in README |
| `insufficient funds` on addpkg | gas + storage deposit | Fund deployer; keep `-deposit 10000000ugnot` |
| Tx confirmed but UI shows `TX_NOT_FOUND` | indexer lag | Poll `tx` not indexer; extend to 45s |
| `LINTEL_HALT:` panic on allowed-looking call | window/reserve state differs from expectation | Open `r/…/lintel` on gnoweb, read receipts; dry-run shows per-clause table |
| Groq 429 | rate limit | App shows retry-after; serialized queue ≤30 RPM |
| Adena `wrong_network` | extension on mainnet | `SwitchNetwork("onyx-1")` flow; `AddNetwork` if missing |
| Hydration warning on block height | SSR vs client height | `suppressHydrationWarning` on the pill value only |
| Canvas blurry on retina | DPR mismatch | Confirm `Math.min(devicePixelRatio, 1.5)` and `ctx.scale` |

---

## 10. Submission checklist (Gnome Tavern)

- [ ] Live URLs: web app, `gnoweb` pages for `r/…/lintel`, `r/…/treasury`, source of `p/…/lintel`.
- [ ] 2–3 minute demo script: lead copy → `/vault` halt → `/` compile + dry-run → `/inspect` on another realm → `/integrate` import.
- [ ] README with architecture diagram (from `APP_BLUEPRINT.md` §1), setup, env, verification matrix output.
- [ ] `data/deployment.onyx.json` committed; deploy tx hashes listed.
- [ ] Disclosure: testnet only; no mainnet deployment; AI compilation is server-side via Groq.
