# Production summary — Lintel hackathon demo video

## Deliverable

`demo-video/out/lintel-demo.mp4`: 1920×1080, 30fps, H.264 (CRF 17) + AAC
192k, 110.5s, 13.3 MB, BT.709 tagged, integrated loudness -16.3 LUFS, true
peak -1.9 dBFS. Verified with ffprobe (3315 decoded frames, duration parity
video/audio) and an ebur128 pass on the muxed file. The whole film was
inspected via contact sheets from the final MP4; one inverted scene-fade
defect found in stills was fixed before the frame render, and two spacing
defects (late second line in S2, return-arrow target in S6) were fixed and
re-verified at full resolution.

Published on YouTube: https://youtu.be/Nzpmjq8Fmp0 (uploaded by the project
owner from `out/lintel-demo.mp4`; the unmodified rendered file stays in this
package for download and reuse).

## Files read from Motion-Design-Studio (complete list)

Cloned from https://github.com/dr4ken-soul/Motion-Design-Studio and read
end to end (20 files, 2,835 lines / 217,621 bytes in the second batch plus
the three files read first):

1. `SKILL.md` — 47,599 B, 719 lines (read in full)
2. `MODES.md` — 18,132 B, 355 lines (read in full)
3. `ANALYSIS.md` — 12,882 B, 193 lines (read in full)
4. `FORMATS.md` — 36,859 B, 462 lines
5. `CRAFT.md` — 28,249 B, 642 lines
6. `PRODUCTION.md` — 21,488 B, 178 lines
7. `TOOLS.md` — 28,680 B, 162 lines
8. `BRAND_DIRECTION.md` — 7,633 B, 72 lines
9. `TECHNIQUES.md` — 29,914 B, 304 lines
10. `SOUND.md` — 13,056 B, 121 lines
11. `MCPS.md` — 12,010 B, 66 lines
12. `scripts/analyze_sound.py` — 8,608 B, 198 lines
13. `scripts/beat_grid.py` — 1,789 B, 22 lines
14. `scripts/blender_xfx.py` — 5,595 B, 84 lines
15. `scripts/gradient_wipe.py` — 2,377 B, 35 lines
16. `scripts/lib-analyze.mjs` — 5,096 B, 128 lines
17. `scripts/make_ripomatic.py` — 6,214 B, 137 lines
18. `scripts/scan_sfx_refs.py` — 4,436 B, 80 lines
19. `scripts/timing-grid.mjs` — 5,603 B, 142 lines
20. `scripts/requirements.txt` — 14 B (`numpy`, `librosa`)

Applied framework: `hackathon-demo` format (FORMATS §A) with
`evidence-demo` as structural owner and `product-ui-film` for interface
beats; CRAFT easing/readability/persistence rules; PRODUCTION determinism
rules (virtual clock, no CSS transitions or display toggles, local fonts,
separate audio/video encode passes, no `-shortest` masking, frame-parity
verification); SOUND mix targets; licence verification from SOUND/CRAFT
(CC0/CC-BY only, source-page verification).

## Reference analysis (hackathon-demo repository)

All 11 videos in https://github.com/dr4ken-soul/hackathon-demo were probed
with ffprobe, loudness-measured, and viewed as 12-frame contact sheets
plus opening/mid/end frames (artifacts kept outside the repo during
production). Durations 1:04–3:52, mostly 720p30, integrated loudness
-15.4 to -22.7 LUFS. Shared grammar: pain hook under 10s, one stat, product
promise, guided UI task with visible cursor, proof surface, how-it-works,
dark end card with mark + tagline + URL. Adopted principles (original
execution, no copied branding/scripts/assets): concrete checkable failure
in the first seconds, one binary verdict device reused hook → flip → end
(here the HALTED stamp), burned-in caption plate with a step pill, real
interface capture with push-in zooms, honest scope line, loudness near
-16 LUFS, end card held at least 3s. Deliberately avoided the cluster's
weaknesses: proof sprawl (Steady, Plinth), quiet mixes (-20 LUFS and
below), and endings without a URL card.

## Lintel basis (verified in the repository)

Read: `README.md`, `specs/*.md` (APP_BLUEPRINT, FRONTEND_SPEC,
GATE_DECISIONS), `package.json` / `web/package.json`, `vercel.json`,
all `web/src/app` routes (`/`, `/vault`, `/inspect`, `/integrate`,
`/s/[statute]`, API routes, `not-found`), the clause composer, red-team
arena, vault simulator, inspect panel; Gno packages
`gno/p/deployer/lintel` (pure evaluator: `EvaluateAll`, `Assert`,
`FormatAuditRow`, clause kinds and halt codes), `gno/r/deployer/lintel`
(policy realm: `RegisterClause`, `SimulateCheck`, `GetStatuteJSON`,
`GetReceiptsJSON`, `GetStatsJSON`, circuit breaker), and
`gno/r/deployer/treasury` (`Deposit`, `AgentPayout`, `DryRunAction`);
`data/deployment.onyx.json` (status `pending-approval`, heights
1810225–1810227, seed statutes empty on the manifest) and
`data/seed/statutes.seed.json` (five clauses: 01-amount-cap 500000,
02-recipient-allowlist, 02-origin-lock, 03-window-cap, 03-reserve-floor
5000 bps; deposit 2000000; payouts 100000 allowed / 900000 halted).

On-screen evidence used in the film:
- Live deployment captures (this session): real Onyx height
  (1,849,392→1,849,395 during capture), honest "REALM UNREADABLE /
  not available" states while packages await GPAS approval.
- Local rehearsal chain queries run this session on the same Gno code:
  `SimulateCheck` 100000 → ALLOWED; 900000 → HALTED `01-amount-cap`
  `MAX_SINGLE_OUTFLOW_EXCEEDED` ("amount 900000 exceeds maximum 500000");
  `GetStatsJSON` → checks 3, allowed 1, halted 2, receipts 3.
  The film labels this segment as the local rehearsal chain.
- Not claimed: Layer-2 MsgRun guarding (specified, not implemented),
  live seeded Onyx statute (none seeded; approval pending), Groq-backed
  compile/red-team (no key in repo). The scope plate states the Onyx
  status and the mainnet judging path exactly as recorded.

## Creative direction (short version — full plan in docs/STORYBOARD.md)

The statute sheet brought alive: app's own cream paper ground with faint
crosshair grid, serif display + mono ledger type, authority red reserved
for HALTED, green reserved for ALLOWED. Motion language is documentary:
count-up numerals, a stamp that lands with an eased settle, ruled lines
drawing under arguments, slow push-ins on capture plates, one animated
cursor over the real interface. Logo appears last on the ink end card.

## Audio

- Narration: edge-tts `en-GB-RyanNeural`, generated per scene, 92.1s of
  speech total. One consistent British voice, no API key. (Pronunciation
  and naturalness were spot-checked via duration and waveform analysis;
  the generating service is a neural TTS, not a human recording — see
  Limitations.)
- Music: "Free Uplifting Music" by Seth_Makes_Sounds, CC0 verified at
  source; chosen over three other CC0 candidates for dynamic range and a
  composed ending; segment 40.0s–150.5s of the track carries the film.
  Sidechain-ducked under speech, one pre-lockup dip.
- SFX: three CC0 Freesound effects (stamp crunch, two clicks), logged in
  `docs/SFX_PLAN.md`.
- Mix: two-pass loudnorm, final -16.3 LUFS / -1.9 dBTP on the muxed MP4.

## Tools installed for this production

Node v26.12.1 and FFmpeg 9.0.1 were already present. Installed: Python
`playwright` + Chromium Headless Shell 160.0.8195.19 (frame capture),
`edge-tts` (narration), `numpy` (music analysis). No Blender or Remotion:
the skill's deterministic HTML route covered the film, and Remotion's
licence (free to 3 headcount) was unnecessary. Disk peaked at ~15G free
of 29G; intermediates (frames, rejected music) removed after encode.

## Limitations

- Narration is neural text-to-speech, not a human voice performance;
  phrasing is clean and intelligible but not a studio read.
- Live Onyx realm state could not be the verdict proof because the
  packages are inert pending GPAS approval; verdict evidence is from the
  local rehearsal chain and is labelled as such on screen and in the
  narration. If approval lands, S4/S5 plates can be re-captured from the
  live deployment without changing the edit.
- Interface captures are still plates with an animated cursor and push-in
  zooms (product-ui-film treatment), not a continuous screencast; the
  composer/compile flow requires a Groq key that is not configured, so it
  is not demonstrated as working.
- SFX stamp is a trimmed real recording (cabbage-crunch transient), not a
  sound-designed layered stamp; it reads clearly at mix level.
