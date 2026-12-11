# CLAUDE.md — FIELDLAB handoff

You're picking up FIELDLAB from another Claude session. Read this first, then `README.md` (how to run, code map) and `docs/SLAM_Platform_Vision.md` (the product vision and phases).

## What it is
A browser simulator (Vite + TypeScript strict + Three.js + three-mesh-bvh, LiDAR in a Web Worker, Vitest) that trains field surveyors on survey instruments end to end: prep → plan → field capture → USB transfer → office processing → extraction → export → score. The SLAM Scanner is the first complete instrument. The UI is Arabic (RTL) and uses Hosam's neo-brutal design system (lime `#b8f03c`, ink `#0b0b0b`, canvas `#f5f5ef`).

## Working with Hosam
- Write to him in **Egyptian Arabic**, in the first person, and keep it short. Technical terms stay in English (loop closure, GCP, drift).
- **It's an original simulator.** Never copy another product's name, look, models or scenes (VRscan3D was studied only as a reference). Use generic device names ("SLAM Scanner", "Fixed Laser Scanner"), never brand names.
- He decides what ships. **Functionality comes first; UI polish was deliberately postponed.**
- Tell him before anything paid.
- Commits end with `Co-Authored-By: Claude …`. Never put a model ID in commits or code.

## Release flow
- Branch `dev` = all work. Branch `main` = production. Tag `prod-v1` = what the Production link actually serves (commit 21ab4b7).
  - Note: on 2026-12-10, `main` on GitHub was accidentally fast-forwarded to `dev`. Ask Hosam before resetting it to `prod-v1`.
- `VITE_CHANNEL=dev` (`src/app/channel.ts`) shows all 8 devices and every built world. Production shows SLAM only, plus the worlds listed in `RELEASED` in `src/devices/catalog.ts` (currently `slam:villa`, `slam:office`).
- Release = fast-forward `main` from `dev` (only when Hosam says so), add a new `RELEASED` entry if needed, and rebuild production.
- Hosam views the app through two private claude.ai artifacts, built with `npm run build` / `npm run build:dev` (base `./`):
  - Production: https://claude.ai/artifact/NaGFYH8KTxU8fRT4SHxNMZ
  - Dev: https://claude.ai/artifact/NmQybMz1xJ8egYsCSgKXHh
  - Before publishing: delete `<out>/fonts`, strip `@font-face{…}` from `<out>/assets/*.css`, and add a Google Fonts `<link>` for IBM Plex Sans Arabic / Sans / Mono to `<out>/index.html`. The artifact sandbox blocks downloads, so the LAS/PLY/DXF/CSV buttons only work on localhost.

## How to verify (do this, don't guess)
- `npx tsc --noEmit && npm test` (41 tests).
- In the browser on `npm run dev`, run `await __go(__runs.gcpFull)` (or `rtkFull`, `localFull`; `gcp`/`rtk`/`local` skip the ground floor and must be rejected) for a full Q15 run: door before Start, outside loop + ground floor, GCP observe/Grab, USB copy, processing (30 s stages skipped). Returns accepted / surface mm / check mm / issues. Don't edit `src/` while a run is going: Vite reloads the page.
  - The driver is `src/dev/drive.ts` and loads only on the dev server. Hooks: `window.__fieldlab` (ctx), `__field` (walk/grab/stop…), `__office` (runOpt/runFit/runAdj/role/volumeAt/section).
  - If the tab is hidden, rAF stops, so the driver pumps `ctx.frame(0.1)` itself.
- Recent results (GCP method, accuracy / score):

  | Run | Accuracy | Score |
  |---|---|---|
  | Villa indoor | 3.7 cm | 97 |
  | Villa night | 3.1 cm | 99 |
  | Villa crowd | 5.8 cm | 89 |
  | Office corridor | 9.4 cm | 83 |
  | Construction site | 8.8 cm | 79 |
  | Tunnel | 11.2 cm | 77 |

  Pile volumes on the construction site came within 1–11% of truth.

## Q15 round (2026-12-11)
- Device is Q15 (integrated power): MASTER boots the sensors, CAMERA is a separate button, GNSS is a third button in RTK only (`power('gnss')` = receiver power; corrections need GNSS on + Base APP radio matched; GNSS/MASTER off drops corrections and Fixed at once).
- Acceptance (`src/office/processing.ts`): Check RMS < 10 mm, Surface RMS < 15 mm (`SURFACE_LIMIT_M`; 10 mm rejected correct runs at random), ≥3 Control covering `hullMin` of the site, loop, required areas, no door changes while recording. Each issue carries `fix: 'setup' | 'resurvey'` and the delivery panel shows it next to the locked LAS button.
- RTK base: `src/field/base-station.ts` (tripod + team droid `public/models/base-droid.glb`, decimated from `Materials/3D Models/Skinny+Droid.fbx`). Heavy source assets live in `Materials/` (git-ignored).
- Artifacts can't carry the GLB/wasm models (binary files are not published), so 3D device/phone/droid only show on localhost.

## SLAM model, in short
- **Device** (`slam-device.ts`):
  - Power order MASTER → SENSOR → CAMERA.
  - Phone Wi-Fi.
  - Init on the ground, still for 2 s.
  - Start, then 15 s standstill.
  - Grab GCP within 0.45 m.
  - Stop, then a 2 s data check.
  - USB copy (FAT32 has a 4 GB file limit; eject is blocked while copying).
  - RTK fix needs open sky and CORS.
  - Mistakes are counted as procedure errors.
- **Drift and degeneracy:** drift grows with distance, speed and degeneracy. Degeneracy comes from the worker's horizontal-normal information matrix (long plain corridor ⇒ 4).
- **Loop closure** is detected with a 3D radius of 2 m and a 30 s gap.
- **Office:**
  - `applyLoopClosures` is a least-squares pose graph: heading first, then translation.
  - Control points join it as anchors (constraints from the start to their pose).
  - The GCP roles are Control, Check and off, and RMS Check is the honest accuracy.
  - 4-parameter fit (`georef.ts`).
- **Scoring** (100) is in `scoreMission` in `office.ts`:

  | Part | Points |
  |---|---|
  | Prep | 5 |
  | Procedure | 5 |
  | Control | 15 |
  | Loops | 15 |
  | Walking | 10 |
  | Coverage & cleanliness | 10 |
  | Accuracy vs the world's target | 40 |

## Known shortcuts (each is a `shortcut:` comment in the code)
- Degeneracy drift is isotropic; real drift is mostly along the corridor.
- Ghost removal uses the simulator's per-point "hit a person" flag; real tools compare passes.
- Pose graph: heading and translation are solved in sequence, all constraints are weighted equally and treated as exact.
- The stockpile volume base is the median height of a ring around the pile (flat ground assumed).
- Non-SLAM devices have no simulation yet; in dev they get a walk-only map preview.

## Open items / next steps (Hosam picks)
- **SLAM:**
  - heritage-alley world (locked)
  - office ceiling renders dark (UI)
  - mobile/touch controls
  - he hasn't yet confirmed real mouse use for measure/volume picking
- **Next instruments:** TLS is suggested first (closest to SLAM; worlds ready), then Total Station, GNSS, MMS, drone, caged drone, GPR. Their world lists are already in `WORLDS_BY_DEVICE`.
- Hosam said he would test and come back with what to do next. Ask him for his findings before starting anything big.
