# pickleball_1226

A 3D browser pickleball game: singles or doubles, any mix of human and CPU players, multiple venues (a gymnasium, a tropical beach, Wailupe Valley and Intel Jones Farm).

**Play:** https://panther37027.github.io/pickleball_1226/ (updates on every push to `main`)

> Status: **v1.15.0** — singles and doubles (red/yellow vs blue/green), any mix of people (keyboard for one or two, up to four controllers including Nintendo Switch Pro Controllers and Joy-Cons) and CPUs, touch controls on phones and tablets (one person), full rules, a drop serve, Quaternius character models with animation and whole-body swings and varied body shapes, a coloured ring under each person, a controls screen before each match, named players of all ages, teams that change ends halfway, a frame-rate overlay with a graph (F), four locations with live scoreboards and rare sights (Hillside Gymnasium, a tropical beach, Wailupe Valley and Intel Jones Farm), an end-of-match celebration with stats, recorded paddle sounds.

### Links to a location

Add a name to the address to open the game there, on the title screen and as the first choice in Match setup. Without one, each visit starts at a random location.

| Location           | Links                             |
| ------------------ | --------------------------------- |
| Hillside Gymnasium | `/gym`, `/hillside`               |
| Tropical resort    | `/tropical`, `/beach`, `/hawaii`  |
| Wailupe Valley     | `/wailupe`                        |
| Intel Jones Farm   | `/jones-farm`, `/jones`, `/intel` |

For example https://panther37027.github.io/pickleball_1226/wailupe. `?location=wailupe` works everywhere, including itch.io and the preview page.

## Run it locally

Requires Node 20+ and git.

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # lint + typecheck + unit tests + build
npm run e2e        # browser smoke tests (first time: npx playwright install chromium webkit)
```

## Docs

- [`docs/RELEASE.md`](docs/RELEASE.md) — tagging a release and publishing on itch.io
- [`docs/PLAN.md`](docs/PLAN.md) — game design, tech stack, assets, hosting, sound, controls, architecture, decisions
- [`docs/DEV_CHECKLIST.md`](docs/DEV_CHECKLIST.md) — phased development checklist
- [`docs/QA_CHECKLIST.md`](docs/QA_CHECKLIST.md) — automated test specs and manual QA checklist
- [`ASSETS.md`](ASSETS.md) — third-party asset licenses · [`CHANGELOG.md`](CHANGELOG.md)

## Stack

Three.js · TypeScript · Vite · Web Audio · Vitest · Playwright · GitHub Actions → GitHub Pages

## Controls

Laptop layout is the default; a numpad layout for Player 2 is in Options, and every key can be rebound there.

| Action | Player 1 | Player 2 (laptop, default) | Player 2 (numpad option) |
| ------ | -------- | -------------------------- | ------------------------ |
| Move   | W A S D  | Arrow keys                 | Arrow keys               |
| Dink   | V        | K                          | Numpad 1                 |
| Drive  | B        | L                          | Numpad 2                 |
| Lob    | N        | ;                          | Numpad 3                 |
| Pause  | Esc      | Esc                        | Esc                      |

Up to four gamepads, including Nintendo Switch controllers over Bluetooth (use Chrome or Edge): left stick to move; bottom / left / top face button for dink / drive / lob (Xbox A / X / Y, Switch B / Y / X); Start or + to pause. A Joy-Con pair counts as one controller; a single Joy-Con is held sideways.

On an iPhone, iPad, or Android phone or tablet, held sideways: drag anywhere on the left to move and aim, and tap Dink, Drive or Lob on the right. One person plays; the computer takes the other places.

## Project layout

```
src/sim/      pure game logic (no three.js, no DOM) — unit-tested
src/render/   three.js scene: a file for each location, the players, the crowd, the cameras
src/input/    keyboard, controllers and touch
src/audio/    sounds, bird calls, the called score
src/ui/       menus, on-screen text, names and looks, settings, frame-rate overlay
src/main.ts   entry point: runs the match and joins the rest together
tests/        unit/ (Vitest) · soak/ (whole CPU games) · e2e/ (Playwright)
public/       files served as they are, including the built models and sounds
scripts/      asset and preview-page builds
docs/         plan, checklists, release steps
```

## License

The code is under the [MIT License](LICENSE). Third-party models and sounds in `public/assets/` keep their own licences (CC0, and CC BY 4.0 for the recorded paddle hits, which must be credited): see [`ASSETS.md`](ASSETS.md).
