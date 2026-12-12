# Claude for Open Source — application notes

Apply at: https://claude.com/contact-sales/claude-for-oss
(Individual, 18+, in a country where Claude.ai is offered. You apply with your GitHub account.)

Hosam qualifies, if at all, through the **"Don't quite fit? Apply anyway and tell us about it"**
route — FIELDLAB is new and solo-maintained, so it does not meet the hard thresholds (dependent
repos, downloads, 100+ external PRs, etc.) on its own. Be honest; lead with the project's value.

---

## Draft to paste into "tell us about your work"

I'm the sole author and maintainer of **FIELDLAB (بُعد)**, an open-source, browser-based training
simulator for field surveyors, released under the MIT License.

Surveying and geomatics training is expensive and hardware-bound: students rarely get hands-on time
with SLAM scanners, total stations or GNSS rigs. FIELDLAB recreates the complete survey workflow in
the browser — device power-up and checks, mission planning, SLAM field capture with realistic drift
and loop closure, ground-control-point observation, USB transfer, office point-cloud processing and
georeferencing, volume/section extraction, export (LAS/PLY/DXF/CSV) and an honest accuracy score —
so a trainee can practice the whole chain end to end with no equipment.

It's built from scratch in TypeScript (strict) and Three.js, with a LiDAR simulation in a Web Worker
and a Vitest suite. The interface is **Arabic-first (RTL)** — technical education in Arabic is badly
underserved, and I want this to be a free resource for students across the region, with English and
Chinese also supported.

The SLAM scanner is the first complete instrument; the architecture already scopes the next ones
(fixed laser scanner, total station, GNSS RTK, mobile mapping, drone, GPR). Six months of Claude
would let me finish and maintain the project openly — building out those instruments, improving the
physics and documentation, and keeping the whole thing free for learners rather than paywalled.

Repository: <add the public GitHub URL after you publish the clone>
License: MIT. Stack: TypeScript, Three.js, Vite, Vitest.

---

## Before you submit
1. Publish the cleaned clone at `../FIELDLAB_OSS` as a **public** GitHub repo, and paste its URL above.
2. Apply with the GitHub account that owns that repo.
3. Expect a rolling review; approval is discretionary. No cost, no obligation if declined.
