# Continue on GPT — FIELDLAB performance pass

Paste this to GPT/Codex to continue. Repo: `/Users/mohamedhusam/Claude/VibeCoding/05_FIELDLAB`, branch `dev`.
Owner: **Hosam** — reply to him in Egyptian Arabic, first person, short. Technical terms in English.

## First, understand what exists
Read these before touching code:
- `docs/PROJECT-GUIDE.md` — full architecture, libraries, folder map (start here).
- `docs/internal/HANDOFF.md` — everything done up to now.
- `CLAUDE.md` — working rules and the SLAM/scoring model.

TL;DR: a browser survey-training simulator (TypeScript strict + Three.js, LiDAR in a Web Worker,
Vite, Vitest). Production and development are the SAME code, switched by `VITE_CHANNEL` + git branch.
Run: `npm run dev` → http://localhost:5173. Verify: `npx tsc --noEmit && npm test` (44 tests must stay green).

## The task
**The simulator runs heavy/laggy. Profile it and make it smooth without changing the survey results.**
Measure before/after (FPS, frame time, memory). Don't degrade processing accuracy or the scores.

## Likely hotspots (profile first, don't assume)
1. **Point-cloud size** — `src/app/mission.ts`: `MAX_POINTS = 6_000_000`. Holding/drawing up to 6M points
   is the prime suspect. Options: render a **decimated display buffer** (e.g. cap drawn points to
   ~1–2M via stride) while keeping the full cloud for office processing; or lower the cap. Keep
   `thin()` behaviour correct.
2. **Point rendering** — find where the cloud is drawn (THREE.Points + BufferGeometry). Check it uses
   `geometry.setDrawRange` / incremental `updateRange` instead of re-uploading the whole buffer each
   frame; confirm frustum culling; avoid per-frame allocations.
3. **LiDAR worker** — `src/field/lidar.worker*`: rays cast per frame via three-mesh-bvh. Consider
   fewer rays/frame or a fixed cadence; make sure results transfer (not copy) back to the main thread.
4. **Renderer** — `src/main.ts:25-27`: pixelRatio capped 1.5/1, antialias+shadows off on low. Consider
   making the **quality default `med`** and have quality actually gate the point budget and LiDAR rate.
5. **Frame loop** — `src/field/field.ts`: look for work done every frame that could be throttled.

## Method
- Run `npm run dev`, use the browser Performance panel; the driver `window.__go(__runs.gcpFull)` runs a
  full mission headlessly for repeatable measurement.
- Change one thing, measure, keep what helps. Add a short comment where you change a budget/cap.
- Keep `npx tsc --noEmit && npm test` green. Commit small steps to `dev` with clear messages.

## Guardrails
- Don't touch production (`main`, tag `prod-v1`). Don't force-push. Ask before installing packages.
- Never commit `desktop/codegen/signing-key.json` or `desktop/build` / `desktop/dist` (git-ignored).
- Don't change the physics/scoring so that accuracy numbers move; performance only.
