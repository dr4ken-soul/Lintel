# Lintel — hackathon demo video (production package)

Final film: `out/lintel-demo.mp4` — 1920×1080, 30fps, H.264 + AAC, 110.5s.
Watch it on YouTube: https://youtu.be/Nzpmjq8Fmp0
Branch: `demo-video` (pushed to GitHub; not merged into `main`, nothing deployed to Vercel).

## Layout

- `src/index.html` — the whole film as deterministic HTML/CSS/JS scenes
  driven by a virtual clock (`window.setTime(t)`). No CSS transitions, no
  `display` toggles, local fonts only.
- `src/render_frames.py` — captures every frame (3315) with Playwright's
  Chromium headless shell, 4 parallel pages, JPEG quality 92.
- `src/mix_audio.py` — builds the narration bed, ducks the music under it
  (sidechain), places SFX, two-pass loudnorm to the mix target.
- `assets/shots/` — real captures of the live deployment
  (home, vault, inspect, integrate, statute permalink; viewport + full page).
- `assets/sfx/` — CC0 stamp and clicks (see `docs/CREDITS.md`).
- `assets/music-free-uplifting-music.mp3` — CC0 music (Seth_Makes_Sounds).
- `assets/fonts/` — Liberation family (SIL OFL), bundled for offline renders.
- `audio/` — per-scene raw TTS (`s1-*.mp3` … `s7-*.mp3`), `narration.wav`
  (processed narration bed), `final-mix.wav` (full mix before the -1.2 dB
  safety trim applied at mux).
- `docs/STORYBOARD.md` — creative direction and scene-by-scene plan,
  written before production.
- `docs/SCRIPT.md` — final narration script with scene timings.
- `docs/CREDITS.md` — licence record for every third-party asset.
- `docs/SFX_PLAN.md` — sound effect events and justification.

## Tools and versions (this render)

- Node.js v26.12.1, npm 12.2.2 (present, not needed by the final route)
- Python 3.14.9 (`python3`)
- FFmpeg / ffprobe 9.0.1-11-ge47273f4d9-20260831
- Playwright (Python) + Chromium Headless Shell 160.0.8195.19
  (playwright chromium-headless-shell v1259), installed for this production
- edge-tts (pip, current at install time) — voice `en-GB-RyanNeural`,
  per-scene MP3 generation, no API key
- numpy (pip) — music energy/tempo analysis only

## Re-render steps

```bash
# 0. prerequisites: python3, ffmpeg, pip playwright + chromium, pip edge-tts
python3 -m pip install playwright edge-tts numpy
python3 -m playwright install chromium

# 1. (optional) refresh interface captures from the live app
#    edit BASE in capture script; saves to assets/shots/

# 2. (optional) regenerate narration after editing docs/SCRIPT.md lines
#    see src/gen script history: edge_tts.Communicate(text, "en-GB-RyanNeural")

# 3. render frames (writes ~/lintel-demo-work/frames equivalent below)
mkdir -p frames
#    point render_frames.py OUT at ./frames, then:
python3 src/render_frames.py

# 4. encode picture (separate pass, BT.709 tagged)
ffmpeg -nostdin -y -framerate 30 -i frames/f_%05d.jpg \
  -c:v libx264 -pix_fmt yuv420p -colorspace bt709 \
  -color_primaries bt709 -color_trc iec61966-2-1 \
  -crf 17 -preset medium -movflags +faststart video-only.mp4

# 5. mix audio (ducking, SFX, two-pass loudnorm)
python3 src/mix_audio.py   # writes audio/final-mix.wav

# 6. safety trim and mux (separate audio/video pass per PRODUCTION.md)
ffmpeg -nostdin -y -i audio/final-mix.wav \
  -af "volume=0.87,alimiter=limit=0.89:level=false" -ar 48000 mix-trim.wav
ffmpeg -nostdin -y -i video-only.mp4 -i mix-trim.wav \
  -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k \
  -movflags +faststart out/lintel-demo.mp4

# 7. verify
ffprobe out/lintel-demo.mp4
ffmpeg -nostdin -i out/lintel-demo.mp4 -af ebur128=peak=true -f null -
ffprobe -v error -count_frames -select_streams v:0 \
  -show_entries stream=nb_read_frames -of csv=p=0 out/lintel-demo.mp4
```

Expected verification for the shipped file: duration 110.500s, 1920×1080,
30/1 fps, 3315 decoded frames, integrated loudness -16.3 LUFS, true peak
-1.9 dBFS.

## Notes on truthfulness

- Interface plates are captures of the live production deployment,
  including its honest "realm unreadable / not available" state while the
  Onyx packages await approval.
- Verdict numbers (100,000 ALLOWED; 900,000 HALTED `01-amount-cap`
  `MAX_SINGLE_OUTFLOW_EXCEEDED`; counters 3/1/2) come from real
  `SimulateCheck` / `GetStatsJSON` queries against the local rehearsal
  chain running the same Gno packages, seeded per `data/seed/`. The film
  labels that segment "Local rehearsal chain · same Gno packages".
- The clause list is the committed seed registry
  (`data/seed/statutes.seed.json`), not inferred copy.
