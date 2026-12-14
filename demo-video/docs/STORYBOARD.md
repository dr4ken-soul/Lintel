# Lintel demo video — storyboard and production plan

Format: `hackathon-demo` (FORMATS §A). Structural owner `evidence-demo`,
interface layer `product-ui-film`. 1920×1080, 30fps, H.264, BT.709.
Target runtime ~115s. Caption plate on every frame (mutable playback).

## Creative direction

- **Concept:** the statute sheet. Lintel is a governing document that lives
  onchain, so the film is dressed as an official instrument that comes alive:
  cream paper ground with a faint crosshair grid (the app's own skin), ink
  black serif display type, mono ledger data, and one authority red used only
  for the HALTED stamp.
- **Semantic colour:** ink/paper is the world. Deep green appears only for
  ALLOWED, stamp red only for HALTED. One device, reused hook → flip → end.
- **Typography:** serif display (Newsreader-style, Liberation Serif locally)
  at hero sizes, mono (Liberation Mono) for ledger data and the persistent
  plate. Max two families.
- **Motion language:** documents being stamped and ruled. Entries ease-out
  cubic, the stamp lands hard with a 2-frame settle, counters count in
  tabular numerals, camera is slow push-ins on plates only. No glow, no
  particles, no glass cards, no repeated fade-up.
- **Evidence rule:** every number on screen is either (a) live app state
  captured from the production deployment, or (b) a real query result from the
  local rehearsal chain running the same Gno packages, labelled as such.
  Nothing is mocked and presented as live.

## Persistent layer

Bottom-left caption plate: mono uppercase scene caption of the current VO
line beat, plus a step pill `01 / 07`. Fixed geometry, never moves.

## Scenes

### S1 Hook (0–6s)
- Purpose: earn attention with a concrete failure.
- Composition: huge `900,000 ugnot` centre-left; small mono label above
  `AGENT PAYOUT — TREASURY REALM`; red HALTED stamp slams in rotated -6°.
- Animation: amount counts up fast (12f), stamp scales 1.6→1 with ease-out,
  2f overshoot settle, ink ring draws.
- VO: "This payout of nine hundred thousand ugnot never left the treasury."
- Audio: music starts under; stamp thud +1 frame after visual peak.
- Transition: stamp ring wipes to S2.

### S2 Problem (6–20s)
- Purpose: name the broken status quo with one artifact.
- Composition: headline split across two lines, paper ground:
  "Session caps limit how much an agent can spend." then second line fades:
  "Lintel governs what its code is allowed to do." (the product's own words).
- VO: "Today's agent guardrails mostly cap how much an agent can spend. They
  rarely say what the agent's code is allowed to do. Lintel governs the second
  question."
- Transition: headline rules underline draws, pushes into S3 plate.

### S3 The statute (20–38s)
- Purpose: show the real interface and the seeded statute.
- Composition: live home capture plate (heading + ledger frame) left 60%;
  right column lists the five seeded clauses with ids.
- Camera: slow push-in (drift) on the plate; cursor moves to "Open the
  composer" region (illustrative pointer over the real capture).
- VO: "You write the rules in plain language. Lintel compiles them into
  deterministic Gno and registers them as a living statute on the policy
  realm. Here is the seeded statute: five clauses, from a single outflow cap
  to a reserve floor."
- On-screen clause list is the registry from `data/seed/statutes.seed.json`.

### S4 Verdict flow (38–68s) — the core proof
- Purpose: one allowed crossing, one halted, both real simulations.
- Composition: terminal-style ledger plate (labelled "LOCAL REHEARSAL CHAIN —
  SAME GNO PACKAGES, SEEDED") running `SimulateCheck`:
  1. amount 100,000 → green ALLOWED plate, receipt row writes itself.
  2. amount 900,000 → red HALTED stamp, clause `01-amount-cap`,
     code `MAX_SINGLE_OUTFLOW_EXCEEDED`, reason line
     `amount 900000 exceeds maximum 500000`.
- VO: "Before money moves, the treasury asks the policy realm to judge the
  crossing. One hundred thousand passes every clause and is allowed. Nine
  hundred thousand breaks the single outflow cap, and the call is halted
  before any coin moves. The refusal is recorded with the clause, the code
  and the reason."
- Transition: receipt row slides down into S5 ledger.

### S5 Ledger (68–88s)
- Purpose: every crossing leaves a receipt; counters are real.
- Composition: receipt fields build as labelled rows (id, action, amount,
  verdict, clause, code, height); counters count up: checks 3, allowed 1,
  halted 2 (local chain stats). Right side: live vault capture with real
  Onyx height, labelled live.
- VO: "Every judgment becomes a receipt on the crossings ledger, verdict,
  clause, code and height included. On the rehearsal chain the counters read
  three checks, one allowed, two halted. The live site reads the same shape
  from the Onyx testnet."

### S6 Architecture and honest scope (88–108s)
- Purpose: system in one diagram plus truthful scope.
- Composition: three nodes — PURE EVALUATOR `gno.land/p/…/lintel` →
  POLICY REALM `gno.land/r/…/lintel` → TREASURY REALM `gno.land/r/…/treasury`
  — with payment arrow returning through the judge. Below: scope plate:
  "Onyx testnet packages submitted (heights 1810225–1810227), approval
  pending. The judged deployment is Gno.land mainnet. Writes are signed in
  Adena."
- VO: "Three packages do the work. A pure evaluator holds the clause logic, a
  policy realm holds the statute and the receipts, and the treasury realm
  holds the funds and asks permission before it pays. The Onyx testnet
  packages are submitted and awaiting package approval, and the same build
  deploys to Gno.land mainnet for judging."

### S7 Verdict and lockup (108–118s)
- Purpose: close cleanly, logo last.
- Composition: ink ground. "Rules first. Then money moves." holds, Lintel
  wordmark rises last, URLs in mono: live app + GitHub repo.
- VO: "Lintel. Rules first, then money moves."
- Audio: music resolves; 0.5s near-silence before the final line.

## Audio plan (see docs/SFX_PLAN.md)

- Music: "Free Uplifting Music" — Seth_Makes_Sounds, Freesound CC0, verified
  on the source page. Real progression and ending; two-bar intro trimmed.
- VO: edge-tts, one British voice (`en-GB-RyanNeural`), generated per scene.
- SFX: CC0 stamp thud, soft UI clicks, low riser into S4 (Freesound CC0 via
  Openverse, licence-verified on source pages).
- Mix target −15 LUFS integrated, peak ≤ −1.0 dBTP, music ducked under VO.

## Rendering route

Single-file HTML scenes driven by a deterministic virtual clock
(`setTime(t)`), captured frame-by-frame with Playwright's Chromium
headless shell, encoded with FFmpeg (`-framerate 30`, BT.709 tags, separate
audio pass per PRODUCTION.md). No CSS transitions, no `display` toggles,
local fonts only.
