# RIVER.EYE build sequence — browser verification

Date: 2026-11-30 · Dev server: `http://localhost:5185` · Browser: Chromium (Playwright, headless,
software WebGL) · Scripts: `scratch/_verify_build_seq.mjs`, `scratch/_verify_finale.mjs`
(both block Vite hot-reload so file saves cannot reload the page under test).

## Root cause — why `?build=1` showed nothing

1. **Intro-film mode.** Without `?mode=gis`, the app starts in film mode (`currentMode = "cinematic"`).
   The 3D scene is built only at the film's held title card and is **not rendered while the film
   plays** (`filmPlaying`). The sequence was started at the end of `boot()` — still behind the film —
   so all 46 s played into an undrawn scene.
2. **Competing camera.** `revealGis()` starts its own 3.2 s "enter 3D" flight, which fights the
   sequence camera.
3. **Story clock vs camera.** The render loop advances the camera by ≤ 0.1 s per frame; the story
   clock advanced ≤ 0.25 s per frame. Below ~10 fps the captions/stages ran ahead of the camera
   (e.g. "Building the city" while the camera was still at the opening altitude).
4. **HUD hiding.** `#ui-root` was hidden with `visibility`, which HUD panels override with their
   own `visibility: visible`.
5. **Late hotspot flight.** The pollution step awaits hotspot data before flying; a late answer could
   pull the camera back from the finale overview.

Earlier tests used `?mode=gis` (no film), which is why they appeared to work.

## Files modified

| File | Change |
|---|---|
| `src/main.js` | `?build=1` → start in 3D mode (no film); play once, after the scene is revealed; skip the competing "enter 3D" flight; `buildFrom=<s>` optional start second |
| `src/scene/buildSequence.js` | Replay button; HUD hidden via opacity + restored; story clock capped at 0.1 s/frame (same as render loop); late hotspot flight ignored after the finale starts; `play({ from })` |
| `src/scene/world.js` | `playBuildSequence(opts)`, `replayBuildSequence()` |

Normal `http://localhost:5185/` is unchanged (film first, no sequence).

## Browser test results

| Check | Result |
|---|---|
| Opens `/?build=1`, scene loads, sequence **auto-starts** (no film) | PASS — playing, HUD opacity 0, film not mounted |
| 0–5 s river terrain + RIVER.EYE branding | PASS — `01-opening-river-title.png` |
| 5–13 s buildings and roads rise from the ground (cyan build line) | PASS — `02-buildings-rise.png` |
| 13–19 s trees grow along the banks | PASS — `03-trees-grow.png` |
| 19–26 s bridges / Hadapsar reach | PASS — `04-bridge-construction.png` (built city, bridges in view) |
| 26–32 s bathymetry over the water | PASS — `05-bathymetry.png` |
| 32–39 s pollution detection: brackets on CH 11+310, animated data links, panel | PASS — `06-pollution-detection.png`; panel: BOD 29.21 mg/L, COD 63.11 mg/L (LIVE JalNetra, image 2026-11-24), Nitrogen High, Eutrophication Hypereutrophic, Coliform High |
| 39–46 s high overview of the whole corridor + title + tagline | PASS — `07-final-overview.png` (verified via `?build=1&buildFrom=39`) |
| Sequence ends, overlay removed, **HUD returns** | PASS — `08-hud-restored.png`, `ui-root` opacity restored |
| **Replay** restarts from the opening | PASS — `09-replay-restarted.png` (next state showed the opening caption) |
| **Skip** stops it, overlay removed, HUD restored | PASS — `10-after-skip-hud.png` |
| Duplicate playback prevented | PASS — `play()` returns while running; autostart guarded by `buildStarted` |
| Normal `/`: film mounted, **no** build overlay | PASS |
| Normal `/?mode=gis`: not playing, no overlay | PASS |
| Page errors | none |

Screenshots: `scratch/screenshots/river-eye-build-sequence-fixed/`

## Remaining limitations

- **Frame rate:** in this software-WebGL test the 46 s story took ~25 min of wall time because the
  clock is locked to the render loop (≤ 0.1 s per frame) to keep camera and story in sync. On a GPU
  at ≥ 10 fps it plays in real time; on a slow machine it plays slower but never skips a stage.
- **First frame hitch:** enabling the construction shader recompiles all building/tree/bridge
  materials once; the story clock starts after that.
- **Construction look:** it is a shader reveal of the real scene models (rise from ground with a
  cyan build line). No cranes, scaffolding or piece-by-piece masonry.
- **Labels:** 3D place labels (e.g. HADAPSAR, WADGAON SHERI) remain visible over the scene and can
  overlap the title in the finale.
- **Bridge stage:** bridges rise from the piers up across the reach; the camera frames the
  Hadapsar–Mundhwa stretch rather than a single dedicated bridge close-up.
