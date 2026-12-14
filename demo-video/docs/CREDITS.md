# Credits and licence record

Every third-party asset used in the final film, verified against its source
page on 14 December 2026. All are CC0 (public domain dedication): copying,
modifying and distributing, including commercially and in hackathon
submissions, is allowed without attribution. Attribution is given anyway.

## Music

- **Track:** "Free Uplifting Music"
- **Author:** Seth_Makes_Sounds
- **Source:** https://freesound.org/people/Seth_Makes_Sounds/sounds/670819/
- **Licence:** CC0 (verified on the source page: "You can copy, modify,
  distribute and perform the sound, even for commercial purposes, all without
  the need of asking permission to the author"; Openverse record also lists
  `cc0 1.0`, https://creativecommons.org/publicdomain/zero/1.0/)
- **File in repo:** `assets/music-free-uplifting-music.mp3` (160.0s, stereo)
- **Edits:** film uses the segment starting at 40.0s for 110.5s, so the
  track's own ending lands under the lockup; 1.5s fade-in, 2.5s fade-out,
  sidechain-ducked under narration, loudness-normalised into the mix.

### Music candidates considered and rejected

- "The Lucky Ticket" and "Positive Weekend" by Antenalosmusic: listed CC0 on
  Openverse, but both sounds are deleted on Freesound, so the licence could
  not be verified at source. Rejected.
- "Good Vibe Background Music" and "Cute Happy Background Music" by
  Seth_Makes_Sounds (CC0): usable, but flatter dynamic range (loudness range
  1.7 LU and 7.2 LU against 11.9 LU for the chosen track) and no clear
  composed ending. Held as backups, not used.
- "Emotional Uplifting Soundtrack - For Her" by MusicByMisterbates: source
  page asks for attribution ("please credit the name of the Author and
  Music"), so it is not CC0 as listed; not used.
- "Low key background music fragment" by Clacksberg: source page returns
  404. Rejected.

## Sound effects

| File | Source sound | Author | Licence | Use in film |
|---|---|---|---|---|
| `assets/sfx/stamp.wav` | "Fall to splat.wav" (crunch section, 1.34s–1.99s trimmed) | jameswrowles | CC0 (verified on source page) | HALTED stamps at 0:02.03 and 0:48.23 (1 frame after the visual peak) |
| `assets/sfx/click.wav` | "Basic Mouse Click UI" | Philip_Berger (NXRT) | CC0 (source page: "Creative Commons 0") | UI confirmations at 0:44.43 and 1:06.10 |
| `assets/sfx/click2.wav` | "Classic Click" | adh.dreaming | CC0 (verified on source page) | Cursor click 0:28.93, counter settle 1:09.10 |

Source URLs:
- https://freesound.org/people/jameswrowles/sounds/248255/
- https://freesound.org/people/NXRT/sounds/640020/
- https://freesound.org/people/adh.dreaming/sounds/671105/

All SFX trimmed, loudness-normalised and faded per `docs/SFX_PLAN.md`.

## Fonts

Liberation Serif, Liberation Sans and Liberation Mono (TTF files in
`assets/fonts/`): copyright Red Hat / Ascender, licensed under the SIL Open
Font License 1.1 with the GNU Font Exception (freely redistributable,
including embedded in video). Bundled locally so renders need no network.

## Interface screenshots (`assets/shots/`)

Captured 14 December 2026 from the live production deployment
(https://lintel-41kvpy78o-psycho-projects.vercel.app) with Playwright
Chromium at 1920×1080: `home-viewport.png`, `home-full.png`,
`vault-viewport.png`, `vault-full.png`, `inspect-*`, `integrate-*`,
`statute-cap-*`. First-party product captures; no third-party rights.

## Software

- FFmpeg 9.0.1 (GPLv3) — frame capture encode and audio mix.
- Playwright Chromium Headless Shell 160.0.8195.19 (BSD-3-Clause Chromium).
- edge-tts (MIT-licensed client) against Microsoft's free speech service;
  the narration voice itself is a Microsoft neural voice. No API key used.
- Python 3.14.9 standard library + numpy for tempo/energy analysis.

The Motion-Design-Studio skill repository (MIT) informed the production
method; no code or assets from it are redistributed here.
