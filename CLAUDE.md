# pickleball_1226 — notes for Claude

A 3D browser pickleball game (Three.js + TypeScript + Vite) for Dan (GitHub `panther37027`).
Design, decisions and controls: `docs/PLAN.md`. Work through `docs/DEV_CHECKLIST.md` in order.
Test IDs and the manual QA list: `docs/QA_CHECKLIST.md`.
Project layout: see `README.md`. Menus, HUD and settings are in `src/ui/`; tests are in `tests/unit`,
`tests/soak` and `tests/e2e`.

## Commands

```bash
npm install
npm run dev            # http://localhost:5173 (Tuning panel included)
npm run check          # lint + typecheck + unit tests + soak + build — run before every push
npm run e2e            # Playwright browser tests (needs: npx playwright install chromium webkit)
npm run e2e -- --project=iphone   # one device: chromium (a computer), iphone, ipad, android-phone, android-tablet
npm run preview:page   # build the shareable preview page into .preview/ (see below)
npm run soak           # whole CPU-vs-CPU games (a few seconds; part of `npm run check`)
npm run coverage       # which lines the unit tests reach (main.ts and the menus: see e2e)
npm run terrain        # re-sample Wailupe's mountains from USGS (only to change the area or detail)
npm run assets         # rebuild public/assets from the raw downloads in quaternius/ and downloads/
                       # (`npm run assets -- bodies` for just the character bodies)
```

In a cloud session with no Playwright browser download, run e2e with an existing Chrome:
`PW_CHROME_PATH=/usr/bin/google-chrome npx playwright test`.

## How work is done here

- Before a major update (a new feature, or a list of changes), ask Dan clarifying questions first.
  Look at the code enough to ask only what it can't answer, a few at a time, each with a
  recommendation, and say what you'll assume for the rest. Small fixes don't need it.
- One branch per phase or feature (`phase-3`, …) → pull request into `main` → CI must be green.
  Merging `main` deploys to GitHub Pages: https://panther37027.github.io/pickleball_1226/
- Merge pull requests without asking once CI passes (Dan's standing OK, 2026-12-23): wait for the
  whole CI run on the PR's latest commit, squash-merge exactly that commit
  (`gh pr merge N --squash --delete-branch --match-head-commit SHA`), then check that the Pages
  deploy succeeds and tell Dan. GitHub's own auto-merge doesn't wait here: `main` has no required
  checks.
- Say how long it took: when reporting a PR or other major update, end with the time from Dan's
  request to it being live (or done), and how much of that was spent waiting for CI and the deploy.
  Use recorded times (the session's log, `git log`, `gh run list`), never a guess, and say so if
  Dan's own replies or a break are part of it.
- If CI fails, don't merge: read the log, fix the cause, push, and wait for CI again. Never skip,
  weaken or delete a test just to get a pass. Ask Dan if the fix needs a decision from him, or if
  he has said to hold the PR or left review comments that aren't settled.
- `src/sim/**` is pure game logic: no three.js, no DOM, no `Math.random` (use `src/sim/rng.ts`).
  ESLint enforces this. Rendering lives in `src/render/` and `src/main.ts`.
- Every rules/physics change gets a test with an ID from `docs/QA_CHECKLIST.md` (add new IDs there).
- Keep docs current with each change: tick `docs/DEV_CHECKLIST.md`, add to `CHANGELOG.md`,
  update the README status line.
- Credits: whenever something made by someone else is added, changed or removed (models, sounds,
  textures, fonts, data, code we ship), update `src/ui/credits.ts` in the same change. It fills the
  title screen's Credits, which always says "Claude and Dan". CC BY work needs the author, a link,
  the licence and what was changed. `CRD-01` checks it against `ASSETS.md`.
- New third-party assets get a row in `ASSETS.md`. Never commit raw Mixamo files (`assets-private/`).
- Raw downloads (`quaternius/`, `downloads/`) are git-ignored; only `npm run assets` output in
  `public/assets/` is committed. In a cloud session, stage the downloads from Dan's folder and run
  with `ASSET_SRC=<folder>`.

## Preview page — after every update

Dan reviews changes on a claude.ai preview page instead of running the build himself.
Every time code changes on a branch (each push, or each round of fixes he asks for):

1. `npm run preview:page` — builds `.preview/` (relative paths, Tuning panel, opens on the title screen,
   HUD shows branch @ commit). Run it after committing, so the label has no `+changes`.
2. Update the **same** artifact so the link never changes:
   slug `c431dfd5-c859-4d10-821b-cd064830edd9`
   (https://claude.ai/artifact/REAYA8TDEF77yEuBjy6syS, title "Pickleball 1226 preview").
   Get its current version (`get_artifact`), then `publish_files` with that slug, `base_version`,
   `mode: "replace"` (asset file names change every build), and every file under `.preview/`
   with its path relative to `.preview/` as `as` (e.g. `assets/index-XXXX.js`).
   Use a version label like `phase-2 @ 047f07b`.
3. Open it for Dan (`open_artifact`) and tell him what changed and what to look for.

The game opens on the title screen, whose background slowly circles the court at 30 fps. The results
screen does the same round the end-of-match celebration. With Reduce motion the title stays still and
the ending's camera goes slower. It must stop rendering whenever it's paused, in any other menu, or
in a hidden tab: that's how the preview saves power.
If the artifact tools aren't available in a session, say so and give Dan the `npm run dev` steps instead.
