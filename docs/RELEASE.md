# Releasing pickleball_1226

The live site updates itself: every merge to `main` deploys to
https://panther37027.github.io/pickleball_1226/ through GitHub Actions.
The steps below are the extra bits a release needs, done from your own machine
(the cloud session can't push tags or sign in to itch.io for you).

## 1. Tag the release

```powershell
cd C:\repos\pickleball_1226
git switch main
git pull
git tag -a v1.3.0 081d904 -m "v1.3.0 — player rings, body variety, controls screen"
git push origin v1.3.0
```

`081d904` is the commit that brought v1.3.0 into `main`. For a later release, use its own version
and message, and leave the commit out to tag the latest `main`.

Versions before v1.3.0 can't be tagged: this repository's history starts just before it, so their
commits aren't here. `CHANGELOG.md` still describes them.

## 2. GitHub release (optional)

On GitHub: **Releases → Draft a new release**, choose the tag (for example `v1.3.0`), title it the same,
paste that version's section of `CHANGELOG.md`, and attach the zip from step 3 if you like.

## 3. itch.io

1. Build a copy that works at any address (relative paths):
   ```powershell
   npx vite build --base ./ --outDir dist-itch
   ```
2. Zip the **contents** of `dist-itch` (so `index.html` is at the top of the zip), e.g.
   `Compress-Archive -Path dist-itch\* -DestinationPath pickleball_1226.zip`
3. On itch.io: **Dashboard → Create new project**
   - Kind of project: **HTML**
   - Upload `pickleball_1226.zip` and tick **This file will be played in the browser**
   - Embed options: 1280 × 720, tick **Fullscreen button**
   - Add screenshots and the controls from the README
4. Save as Draft, check it plays, then set it to Public (or Restricted with a password to share privately).

## Before each release

- `npm run check`, `npm run e2e`, `npm run soak` all pass
- Work through the manual list in `docs/QA_CHECKLIST.md` §3 on your own machine
- Update `CHANGELOG.md` and the version in `package.json`
