# Task brief for GPT (or any assistant) — open-source FIELDLAB + apply for Claude for Open Source

Hand this over if the current session stops. Everything here is already DONE unless marked TODO.
Talk to Hosam in Egyptian Arabic, first person, short.

## Context
FIELDLAB (بُعد) is an original browser-based field-survey training simulator (TypeScript + Three.js),
private repo `mohosDev/fieldlab`, working branch `dev`. Hosam wants to open-source a cleaned copy and
apply to Anthropic's "Claude for Open Source" program (6 months free Claude Ultra).

## What's already done (by the previous session)
- A **cleaned public clone** was created at `/Users/mohamedhusam/Claude/VibeCoding/FIELDLAB_OSS`
  (separate, clean git history, one commit). It is a copy of `dev` HEAD with:
  - Removed internal docs: `CLAUDE.md`, `HANDOFF.md`, `.impeccable/`.
  - **Thmanyah Sans fonts removed** — Thmanyah's license forbids redistribution. The font files and
    their `@font-face` rules are gone; the CSS falls back to IBM Plex Sans Arabic (SIL OFL, bundled).
    Added `FONTS.md` explaining this.
  - Added **MIT `LICENSE`** (copyright "Hosam", 2026) and a License section in `README.md`.
  - Verified: no private signing key, no private claude.ai artifact links, no personal data.
- The **application letter draft** is in `APPLICATION-LETTER.md` (in the private repo).
- Eligibility reality: FIELDLAB is new + solo, so it only fits the program's "apply anyway, tell us
  about it" route. Program page: https://claude.com/contact-sales/claude-for-oss

## TODO — these are Hosam's own outward actions; help him, don't do them for him
1. **Publish the clone** as a PUBLIC GitHub repo (new repo, e.g. `mohosDev/fieldlab` public, or a new
   name). From `/Users/mohamedhusam/Claude/VibeCoding/FIELDLAB_OSS`:
   `git remote add origin <url> && git push -u origin main`. (Confirm the repo name with Hosam first.)
2. Paste the public repo URL into `APPLICATION-LETTER.md` where marked.
3. Hosam applies at the program page with his GitHub account and pastes the letter. (He signs in and
   submits himself — do not submit forms or create accounts on his behalf.)

## If Hosam wants changes first
- Different license than MIT: replace `LICENSE` in the clone and the README section.
- Keep Thmanyah look locally: it's only removed from the PUBLIC clone; his private `dev` repo and the
  desktop/artifact builds still use Thmanyah.
- Rebuild the clone from scratch: `git archive HEAD | tar -x -C <newdir>` from the private repo, then
  repeat the cleanup above.

## Guardrails
- Don't make anything public or submit the application without Hosam's explicit go — those are
  irreversible. Prepare, show him, let him press the button.
- Never commit `desktop/codegen/signing-key.json` or the `desktop/build` / `desktop/dist` folders.
- Don't touch production (`main`, tag `prod-v1`). Don't force-push. Ask before installing packages.
