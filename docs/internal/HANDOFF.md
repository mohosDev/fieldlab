# HANDOFF — FIELDLAB (بُعد) · 2026-12-12 (updated)

Hand this to whoever continues (another assistant or a later session). Read `CLAUDE.md` and
`desktop/README.md` too. Everything below is committed to branch **`dev`** and pushed.

## Who / how
- Owner: **Hosam**. Write to him in **Egyptian Arabic**, first person, short; technical terms stay English.
- Original training simulator. Never copy another product; no brand names ("Q15"/"SLAM Scanner" ok).
- Ask before anything paid or before installing npm packages.
- Production (`main`, tag `prod-v1`) is untouched. Do not release without Hosam saying so.

## Latest (most recent first)
- **Repo reorganized**: `desktop/src`→`desktop/app`, `desktop/tools`→`desktop/codegen`; internal docs in
  `docs/internal/`, screenshots in `docs/screenshots/`, old Unreal prototype in `archive/`. Web app stays at root.
  Full explainer: `docs/PROJECT-GUIDE.md`.
- **Performance pass done** (commits f3772d8, 0afdc1c, 7f38dfe, 1cba1f6 + fix 536dc60): precomputed route-guide
  arrow samples (159k→~2k raycasts/tick), static sun-shadow reuse, default quality `med` with a decimated live
  point preview (full cloud still used for processing), surface-RMS sampled directly. field tick 1.10→0.55ms,
  RMS check 34.6→16.7ms. Accuracy unchanged (98/100). 44 tests green.
- **Open next**: GPU/render-side perf if still heavy; realistic GLB world models; new instruments (TLS/Total Station).

## State at this handoff (branch `dev`, latest commit 9ec2045)
Today's work, all done, pushed, and the dev artifact republished:

1. **Feedback round (509617c)** — on the dev artifact https://claude.ai/artifact/NmQybMz1xJ8egYsCSgKXHh
   - Font Oi removed (files + CSS); titles back on Thmanyah bold.
   - Check point removed everywhere; every observed GCP is a Control; final accuracy measured
     against ground truth. Plan/processing/report/lessons wording updated.
   - Device panel vs phone split: Tab toggles device keys, M toggles the phone, each independent.
   - Loop closure requires a real 5 m walk-away; plain-Arabic toast.
   - Fast-turn warning + extra drift on sharp swings; base drift lowered (yawWalkDeg 0.004,
     turnScale 0.0008 in `src/core/slam/trajectory.ts`) → a careful walk ≈ few cm / 100 m.
   - Point buffer thins itself (`SweepCloud.thin()`); "memory full" toast gone.
   - Device web-UI Data tab restyled (compact rows).
   - Suggested route + GCP layout popup per world: `src/shell/suggested-plans.ts`, shown on entering
     the plan screen and via the "المسار وتوزيع النقاط المقترح" button; tested in `tests/plan.test.ts`.
   - Assessment PDF: "تنزيل التقييم PDF" on the report screen → `createAssessmentReport` in
     `src/office/mission-report.ts` (works on localhost/desktop only; the artifact blocks downloads).
2. **Launcher centred (7881db8)** — logo, lede and buttons on one centre axis.
3. **Desktop demo (9ec2045)** — see below.
- Tests: `npx tsc --noEmit && npm test` → **44 passing**.

## Desktop demo for testers (`desktop/`)
Encrypted, activation-gated Electron app. Built once; updates are cheap.
- **Make codes (Hosam only):** `node desktop/codegen/make-codes.mjs "name" 2027-03-12`
  (private key `desktop/codegen/signing-key.json` is on Hosam's Mac, git-ignored; public key in
  `desktop/app/config.json`). Per-code expiry; codes survive app updates.
- **Rebuild after a simulator change:** `node desktop/pack.mjs` then `node desktop/build-app.mjs`
  (`mac` / `win` to limit). Output in `desktop/dist/` (git-ignored): Mac `.dmg` arm64+x64, Win `.zip`.
- How it works: renderer AES-256-GCM encrypted into `payload.bin`, decrypted in memory only after a
  valid Ed25519-signed, unexpired code; served over a private `bud://` scheme; loader obfuscated;
  DevTools/menu/right-click off; fully offline (fonts + models bundled). Not 100% tamper-proof — told Hosam.
- Verified end-to-end on macOS (code → decrypt → boot). Guides: `desktop/README.md` (build/codes),
  `desktop/TESTERS.md` (install/activation to forward to each tester).

## Open / possible next (Hosam picks)
- Deliver installers to testers (upload once to Drive/WeTransfer, send file + code + TESTERS.md).
- Realistic world models: Hosam may send GLB (metres, textured, <~30–50 MB, CC/owned license) to replace
  the boxy worlds; set them up in `src/world/site.ts` + `WORLDS_BY_DEVICE`.
- Optional: one `npm` script combining pack+build.
- Longstanding items in `CLAUDE.md` (heritage world, office ceiling dark, mobile controls, next instruments).

## Guardrails
- Report to Hosam only via the project thread (he drives over Remote Control). Keep the live checklist current.
- Never commit `desktop/codegen/signing-key.json` or `desktop/dist/` / `desktop/build/` (all git-ignored).
- Don't force-push, don't touch `main`/production, don't install packages without asking.
