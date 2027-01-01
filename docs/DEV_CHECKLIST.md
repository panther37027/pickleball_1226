# pickleball_1226 — Development Checklist

Work top to bottom. Each phase has a **Done when** gate. Run the matching tests in `QA_CHECKLIST.md` before checking off a phase.
Legend: `[ ]` todo · `[~]` in progress · `[x]` done · **(MVP)** = needed for the first playable build.

---

## Phase 0 — Project setup (MVP)

- [x] Answer the open questions in `PLAN.md` §11
- [x] Create GitHub repo `panther37027/pickleball_1226` (public)
- [x] `.gitignore` (node_modules, dist, test-results, playwright-report, assets-private)
- [x] `git init`, first commit, push to GitHub
- [x] Scaffold Vite + TypeScript
- [x] Install: `three`, `@types/three` (Howler.js was installed here and removed in v1.1: unused)
- [x] Install dev: `vitest`, `@playwright/test`, `eslint`, `typescript-eslint`, `prettier`, `lil-gui`, `stats.js`
- [x] `tsconfig` strict mode on (relative imports; path aliases skipped for now)
- [x] ESLint rule: `src/sim/**` may not import `three`, DOM globals or `Math.random`
- [x] npm scripts: `dev`, `build`, `preview`, `test`, `test:watch`, `e2e`, `lint`, `typecheck`, `check` (all of them)
- [x] GitHub Actions `ci.yml`: install → lint → typecheck → unit → build → e2e (Chromium)
- [x] GitHub Actions `deploy.yml`: build with `base: '/pickleball_1226/'` → GitHub Pages on push to `main`
- [x] Enable Pages (Settings → Pages → Source: GitHub Actions)
- [x] `README.md` (how to run, controls), `ASSETS.md` (license ledger), `CHANGELOG.md`
- **Done when:** a blank Three.js scene deploys to the Pages URL and CI is green.

## Phase 1 — Simulation core: court and ball (MVP)

- [x] `court.ts`: regulation dimensions; zone queries (in/out, service box, kitchen, which side); line-inclusion rules (kitchen line counts as short on serve)
- [x] `rng.ts`: seeded PRNG (mulberry32) with tests
- [x] `physics.ts`: fixed-step RK4 integrator (120 Hz) — gravity, quadratic drag, bounce (restitution + friction), topspin (Magnus)
- [x] Net collision: sagging-height curve, net-cord deflection, ball into net
- [x] Ball/ground event detection with precise bounce position (sub-step interpolation)
- [x] Trajectory predictor (used by the AI, the landing marker, and movement assist)
- [x] `shots.ts`: solver that turns a target point + shot profile into a launch velocity (iterative, drag-aware); profiles for serve-soft, serve-deep, serve-lob, dink, drop, drive, speed-up, lob, smash
- [x] Error model: timing quality × difficulty × player movement → aim/pace scatter
- [x] Debug: lil-gui sliders for physics constants and sim speed (dev builds)
- [x] Auto-rally demo (`src/sim/autoRally.ts`) on the live site: CPU vs CPU with the real physics, ball shadow, landing marker
- **Done when:** unit tests pass for bounce height, drag, net clearance, and solver accuracy (lands within 10 cm of target with zero error).

## Phase 2 — Rules engine (MVP)

- [x] Rally state machine (`src/sim/rules.ts`): preServe → inPlay → dead, with point, side-out, game-over and match-over events
- [x] Serve legality: correct server, correct court, diagonal target box, short/long/wide, net-cord-in = live
- [x] Two-bounce rule tracking (return must bounce; third shot must bounce)
- [x] Kitchen: player-foot position at volley contact, plus post-volley momentum window
- [x] Faults: out, net, double bounce, body hit, early volley, kitchen, whiff on serve
- [x] Side-out scoring — singles (even/odd court positioning)
- [x] Side-out scoring — doubles (0–0–2 start, server #1/#2, partner switching, side-outs)
- [x] Rally scoring option (either team can win game point)
- [x] Game length options 11/15/21, win by 2; best-of-1/3 matches
- [x] Event emission: `serve`, `paddleHit`, `bounce`, `netHit`, `fault{reason}`, `pointWon`, `sideOut`, `gameOver`
- [x] Wrong-server and hit-twice faults; auto-play demo runs on the real rules and shows the score call
- **Done when:** ✅ the rules test suite passes, including the doubles scoring sequences in `QA_CHECKLIST.md`.

## Phase 3 — Greybox rendering (MVP)

- [x] Renderer setup: tone mapping, sRGB, shadows, resize handling, devicePixelRatio cap
- [x] Procedural court (surface, lines, kitchen tint), net with posts, ball, paddle meshes
- [x] Capsule placeholder players with paddles; they face the ball and swing (forehand/backhand) on each shot
- [x] Fixed-timestep loop with render interpolation
- [x] Ball shadow decal, ball trail, optional landing marker
- [x] Camera modes with frame-rate-independent smoothing: chase (behind the near player), broadcast (side view for head-to-head), overview; C key / Camera button
- [x] stats.js FPS panel (dev only; replaced by the frame-rate overlay in v1.3)
- **Done when:** ✅ an AI-vs-AI rally renders smoothly from scripted sim inputs.

## Phase 4 — Input and human control, 1v1 (MVP)

- [x] Input abstraction: devices → actions (`moveX`, `moveZ`, `dink`, `drive`, `lob`, `pause`)
- [x] Keyboard via `KeyboardEvent.code`; `preventDefault` for arrows/Space; clear held keys on blur
- [x] Player movement: accel/decel, max speed, court bounds, auto-face ball
- [x] Swing: hit-zone capsule, contact window, timing grade (Perfect/Good/Early/Late)
- [x] Aim from held direction at contact
- [x] Serve flow: position at the correct box, any shot button serves
- [x] Context shot selection (drop / smash / speed-up)
- [x] Pause on Esc / P; drawing stops while the tab is hidden
- [x] Movement assist (on by default, M toggles) and slightly longer reach for humans
- [x] Basic synthesized SFX (paddle pop by shot strength, bounce, net, whiff, point chime)
- **Done when:** ✅ a human can serve, rally with all three shots, and win/lose points against a scripted feeder.

## Phase 5 — CPU AI (MVP: Medium only)

- [x] Perception with reaction delay; uses the trajectory predictor
- [x] Positioning: serve/return positions, transition to the kitchen, recovery
- [x] Shot selection heuristics (see `PLAN.md` §6.6)
- [x] Difficulty presets Easy/Medium/Hard (params table in `ai/difficulty.ts`)
- [x] AI-vs-AI headless soak test (see QA)
- **Done when:** ✅ Medium CPU wins ~40–60% of points against Medium CPU over 1,000 seeded points, and rallies average 4–10 shots.

> ### 🏁 Milestone M1 — MVP playable ✅ (v0.1.0)
>
> 1 human vs. CPU, gymnasium greybox (or basic gym), full singles rules, basic SFX, live on GitHub Pages. Tag `v0.1.0`.

## Phase 6 — Doubles and multiple humans

- [x] Four-slot match setup; each slot Human (device) or CPU (difficulty)
- [x] Partner AI: ball ownership ("mine/yours"), side-by-side positioning, move up together
- [x] Keyboard-Left / Keyboard-Right profiles (P1/P2); P2 laptop layout default, numpad layout option
- [x] Gamepad API: connect/disconnect, deadzones, mapping, assign pad → slot
- [x] Versus camera: shared broadcast-style side camera (v1.12.2: starts in chase, C switches)
- [x] Key Test screen (live pressed-key display, ghosting check)
- [x] Key rebinding UI, saved to localStorage (removed in v1.6)
- **Done when:** ✅ 2 keyboard humans + 2 CPU can complete a doubles game; 4 humans work with gamepads (gamepad play still needs a hands-on check with real controllers).

## Phase 7 — Characters and animation

> As built: characters are made in code from simple low-poly shapes instead of Quaternius models and
> Mixamo clips. No downloads or licences, matches the low-poly style, and the swing can be shaped to the ball.

- [x] Low-poly characters built in code (`src/render/character.ts`): head, hair/cap/ponytail, torso, jointed arms and legs, shoes, paddle in hand
- [x] Locomotion: run cycle driven by speed, ready crouch when still, arm counter-swing
- [x] Swings: forehand, backhand, overhead (smash) and serve, with torso twist; chosen from where the ball is at swing start
- [x] Paddle attached to the hand; contact point is still decided by the game, not the animation
- [x] Celebration (arms up, hop) for the side that wins a rally; slump for the side that loses
- [x] Distinct looks per player (shirt shade by team, skin tone, hair colour, hair style)
- [ ] A look picker in match setup (later)
- **Done when:** ✅ swings visibly meet the ball for each shot type; no T-poses; reduced motion removes the bob and hop.

## Phase 8 — Venues

- [x] Venue definitions built in code (`src/render/venues.ts`): sky, lights, ground, court colours, props, ball sound, ambience
- [x] **Gymnasium:** maple plank floor, green court, walls with a blue band, ceiling light panels, bleachers with spectators, backboards, banner
- [x] **Tropical:** sunset sky dome and sun, sand, green apron and blue court, moving sea, palms, tiki bar, umbrellas
- [ ] Optional wind for tropical (later; off by default in the plan)
- [x] Venue select in match setup; switching venues frees the old one's memory. No loading screen needed: nothing is downloaded.
- [x] Test that no venue object blocks any camera's view of the court (VEN-03)
- **Done when:** ✅ both venues run without errors (E2E-13). Performance budget check in Phase 11.

## Phase 9 — Audio

- [x] Web Audio engine with buses (master, effects, background); unlocks on the first key press or click
- [x] Event → sound: paddle pop by shot strength, bounce by surface (wood / court), net, whiff, UI click
- [x] Pitch/volume variation; stereo pan by court position
- [x] Venue ambience: gym room tone, crowd murmur and sneaker squeaks; beach waves, breeze and birds. Gym reverb send. Applause after long rallies in the gym
- [x] Spoken score calls (browser speech; toggle in Options)
- [x] All sounds synthesized: nothing to license (`ASSETS.md` stays empty)
- [ ] Menu music (later; optional)
- **Done when:** ✅ every game event has a sound, sliders and mute work, no autoplay console errors (E2E-01, E2E-11).

## Phase 10 — UI and game flow

- [x] Title → Match Setup → Match → Results → Rematch / Change setup / Title
- [x] HUD: score, score call, serving side, call text, serve and two-bounce prompts
- [x] Pause menu: resume, restart, options, how to play, quit
- [x] Options: bindings, P2 layout, key test, volume, background volume, mute, score calls, movement assist, landing marker, camera, reduced motion
- [x] How-to-play screen with control table
- **Done when:** ✅ every screen is reachable by keyboard alone and by gamepad alone (gamepad needs a hands-on check).

## Phase 11 — Polish, performance, accessibility

- [x] Contact at the ball's closest point; CPU difficulty curve checked with soak games (Hard beats Easy, Hard beats Medium by a closer score)
- [x] Smash: brief slow-motion and a small camera nudge; expanding ring where the ball bounces; celebrations (all motion effects off with Reduce motion)
- [x] Performance: static scenery merged by material (beach 346 → 196 draw calls); shared materials; players freed between matches; rendering stops in menus, pause and hidden tabs
- [x] Load size: ~163 KB gzipped JavaScript, no other downloads
- [x] Team colours orange vs purple (distinct in common colour-blindness types; changed to red/yellow vs blue/green in v1.3); every call shown as text; reduced motion option
- [ ] Hands-on playtest notes from real players (`docs/playtests/`)
- [ ] Cross-browser pass on real machines: Chrome, Edge, Firefox, Safari (CI covers Chromium only)
- **Done when:** the manual QA checklist passes on your machine.

## Phase 12 — Release

- [x] `CHANGELOG.md` v1.0.0, version 1.0.0 in `package.json`
- [x] GitHub Pages deploy from `main`
- [x] `docs/RELEASE.md`: tagging, GitHub release and itch.io steps
- [ ] Tag the current release, `v1.3.0` (needs to be pushed from your machine; see `docs/RELEASE.md`)
- [ ] itch.io page (needs your itch.io account; see `docs/RELEASE.md`)

> ### 🏁 Milestone M2 — v1.0 ✅ (tag and itch.io page pending)
>
> Singles + doubles, any human/CPU mix, keyboard + gamepad, gym + tropical, full audio, live on Pages and itch.io.

---

## v1.1 — Models and recorded sounds

- [x] `npm run assets`: raw downloads (git-ignored) → `public/assets/` (trimmed clips, smaller textures, compressed models, cut sounds), logged in `ASSETS.md`
- [x] Quaternius players: two figures, two skin tones, four hairstyles; clothes painted per vertex in team colours; paddle in the right hand
- [x] Animation: idle + crouch ready stance, jog, sprint, dance after a won point, slump after a lost one; hips turn for shuffles, jog reverses for backpedals; code-driven swings with the paddle face kept forward
- [x] Look picker in Options (player 1 and player 2)
- [x] Gym: seated Quaternius crowd, baked and merged (~110 draw calls in doubles); beach: Quaternius palms, bushes, plants, rocks
- [x] Recorded paddle hits (CC BY, credited) and a soft tap for dinks/drops (CC0); synthesized sounds as fallback
- [x] Credits in How to play
- [x] Tests: CHR-03..04, SET-08, VEN-04, AST-01, E2E-14..15
- [ ] Recorded bounces, gym room tone, beach waves, applause (need more Freesound downloads; see `ASSETS.md`)
- [ ] Hands-on look and listen: swings, shuffles, the crowd, the paddle sounds

---

## v1.2 — Paddles and Switch controllers

- [x] Real-shaped paddle (rounded rectangle, edge guard, neck, handle) shared by both figures
- [x] Switch controllers: recognise Pro / Joy-Con pair / single Joy-Con; B / Y / X prompts; A selects and B goes back in menus from any controller; + / − pause
- [x] Setup lists connected controllers; warning for a picked gamepad that isn't connected
- [x] Tests: INP-08..09, CHR-05, E2E-16
- [ ] Hands-on: real Switch controllers over Bluetooth in Chrome/Edge

---

## v1.3 — Telling players apart, and livelier points

- [x] Frame-rate overlay in every build (Options → Show frame rate, or F): fps with a graph, draw calls, triangles, resolution (replaces the dev-only stats.js meter)
- [x] A coloured ring under each person (white, pink, cyan, lavender in player order); none under CPUs
- [x] Body variety: random heights and builds per match, with an Options slider (0 = everyone the same, up to 2× the normal range); looks only
- [x] Controls screen before each match: each person's device, team, ring colour and keys or buttons; can be turned off
- [x] Teams recoloured: red/yellow vs blue/green
- [x] Between points: CPUs stay, wander, meet their partner, step toward the ball or go back, after a random pause and at an easy walk (own random numbers, so rallies are unchanged); reactions vary (dance, fist pump, arms up; slump, head shake, look up); a walk clip for slow movement
- [x] Tests: AI-06, CHR-06..07, PRF-01, SET-09..10, E2E-17..19
- [ ] Hands-on: colours, rings, body variety and between-point behaviour on both venues
- [x] MIT licence; docs brought back in line with the code and tests

---

## v1.4 — Drop serve and Hillside Gymnasium

- [x] Serve: the server holds the ball over the paddle in the free hand; a shot button drops it and the paddle meets it below the waist
- [x] Before the serve the server and the receiver move left and right (people and CPUs)
- [x] Gym restyled after photos of the Hillside gym: wood walls, pitched timber roof, end and side windows, green air ducts, wall pads, doors, side hoops, bell lamps; floor and court unchanged
- [x] A live scoreboard ("Hillside Gymnasium") under the windows at each end, in place of the hoops and the banner
- [x] Fixed: the server's (and receiver's) torso spun round while stepping side to side
- [x] Title screen: the camera slowly circles the court (still with Reduce motion; other menus don't render)
- [x] Gym crowd: small hand and head movements, and a cheer with the applause after long rallies
- [x] Beach: sea all round the island, drifting clouds, a sun that rises and sets over four minutes, rare whales (breach or tail), yuccas in place of the round bushes
- [x] Beach: a few spectators in chairs under umbrellas in place of the tiki hut; fainter shadows
- [x] Tests: GAME-11..12, CHR-08..09, RND-05, VEN-05..10, E2E-20..23
- [ ] Hands-on: serve feel, and the gym from every camera

---

## v1.5 — New locations, links and credits

- [x] Location links (`/gym`, `/wailupe`…): a page per name in the Pages build, `?location=` everywhere
- [x] A random location behind the title screen, also the first choice in Match setup
- [x] Wailupe Valley (singles): real USGS terrain, lawn court, hoops and chain-link, native Hawaiian bird calls
- [x] Intel Jones Farm (singles): blue court between white buildings, maples, volleyball court, scoreboards
- [x] Singles-only venues: setup keeps venue and format in step
- [x] Credits screen on the title ("Claude and Dan" and everyone in `ASSETS.md`), and a rule to keep it current
- [x] Quiet background sounds for each location: gym and court sounds, ocean waves, Oregon birds
- [x] Jets over Jones Farm now and then, seen and heard
- [x] Tests: LOC-01..03, SET-11, SND-01, CRD-01, VEN-11..13, E2E-24..28
- [ ] Hands-on: listen to the birds; both courts from every camera
- [ ] Recorded bird calls in place of the synthesized ones (needs a free-to-use source)

---

## v1.6 — The end of a match, names and rare sights

- [x] Doubles at every location (the singles-only rule from v1.5 is gone)
- [x] A scoreboard to suit each location, at both ends
- [x] End of a match: winners dance, losers sit or lie and cry, the camera circles, stats count up
- [x] Names and genders: random, changed in Match setup, remembered; names shown before the first point; Bob suggested at the gym
- [x] Key remapping removed (Player 2's two layouts and the key test stay)
- [x] Jones Farm: volleyball net turned, players with laptops
- [x] Wailupe: stream with sound, plantation houses
- [x] Rare sights every five to ten minutes: janitor, helicopter, parakeets
- [x] Tests: STA-01..02, END-01..04, NAM-01..05, SET-12, VEN-14..17, E2E-29..31
- [x] v1.6.1: the next point can end the match (pause menu); the ending always moves; one bad frame can't freeze the picture
- [x] v1.6.2: fewer tears; lighter, varied skin tones, and a Skin option that works
- [ ] Hands-on: listen to the stream, helicopter, parakeets and mop

---

## v1.7 — All ages, changing ends, and each location's own people

- [x] Boy, girl, older man and older woman, reshaped from the adult models (`src/render/age.ts`)
- [x] One list in Match setup for man, woman, boy, girl, older man, older woman; random players are adults except at Wailupe
- [x] Change ends halfway through every game and between games: a window, and a walk round the net
- [x] Jones Farm: Brian, Dan, Prathamesh and Joe. Wailupe: a random four of sixteen regulars
- [x] Wailupe spectators: cross-legged on the grass, in Hawaiian shirts
- [x] Black patches on faces fixed (missing normals in the model files)
- [x] Tests: SCR-11, GAME-13, RND-06, NAM-06..07, AGE-01, CHR-11, VEN-18, E2E-33..34
- [x] v1.7.1: the model pack's painted faces show (`npm run assets` used to drop the bodies' texture coordinates); children have plain scaled-down heads
- [x] v1.7.2: full-circle camera when ends change, names shown again, and Wailupe and Jones Farm always start with their own people
- [x] v1.7.3: Bob is an older man; new people every time a location is picked, never a name typed before; version number in Credits
- [x] v1.7.4: every camera keeps the whole court in view; clean backboards

---

## v1.8 — Smooth play

- [x] Performance audit of all four locations: frame time, graphics time by part, loading, hitches, memory
- [x] Automatic resolution, cheaper matte surfaces, background material preparation, one build per location, quicker shot solver
- [x] Bounce marks were never removed, so matches got slower as they went on: fixed
- [x] Tests: BAL-11, RND-08, RES-01..06
- [ ] Hands-on: a phone, a Mac and a 4K screen
- [ ] Ideas: a picture quality setting; fewer short-lived objects per frame in the players' animation

---

## v1.9 — Lighter scenery, smoother under load

- [x] Scenery at all four locations: plain colours drawn together, shadows only near the court, hidden land left out, fewer leaves far off
- [x] Second audit, with a slowed processor and with other programs busy: shot solver, shader re-checks, bone matrices, when to soften the picture
- [x] Tried and dropped: drawing only the background at a lower resolution. The extra pass cost more than it saved
- [x] Tests: SHT-10..11, RES-07, VEN-20
- [ ] Hands-on: play while something heavy is running

---

## v1.10 — Wailupe as fast as the beach

- [x] Timed Wailupe against the beach in real matches, by part, and with the laptop unplugged
- [x] Fewer pieces to draw everywhere; shared points stay shared; one skeleton per player; hills in slices
- [x] Fewer, simpler spectators at Wailupe
- [x] Frame rate graph in place of the millisecond figures
- [x] Reduced motion follows the computer unless set in Options
- [x] Tests: PRF-02, CHR-13, VEN-21, SET-13
- [x] v1.10.1, for battery: smoothing goes before sharpness, quicker to react, still hands, fewer materials (CHR-14, RES-08..09)
- [x] v1.10.2: edges always smooth, finer steps in size, solid lines to the far end
- [x] v1.11.0, audit of active play: players as one piece, light at corners far off, quicker shots, shadow memory given back (CHR-13..14, VEN-22)
- [x] Hands-on: smooth on battery (Dan, 2026-12-25)

---

## v1.12 — Real swings

- [x] Measured 85 swings by two professional tennis players (3DTennisDS): turns, timing, paths
- [x] Paddle guided to the ball, right side chosen, quickest at the hit, no jumps
- [x] Whole body: hips, shoulders, knees, step, hop, free arm; getting ready early; a size for each shot
- [x] Joints worked out once a change, not once a question (`src/render/rig.ts`)
- [x] Tests: CHR-03, STR-01..04
- [ ] Hands-on look: each shot, both ends, and a match on battery
- [x] v1.12.1: computer players and the movement help take some balls on the backhand (AI-07), tuned to be about as strong as before
- [x] v1.12.2: every match starts in the chase camera
- [x] Test audit: gaps filled, blind checks fixed, soak on every push, browser tests on four machines
- [x] Code quality audit: big files split, copies and dead code removed, checked to look and play exactly the same

---

## v1.13 — Hillside gym, closer to the photos

- [x] Ducts, louvre, arched windows, hoops out on arms, blue panels, tied-back curtain (`src/render/gymParts.ts`)
- [x] Bob's own build, white shirt, blue cap, team-coloured shorts
- [x] Tests: VEN-19, VEN-23..24, CHR-17..18, NAM-08
- [ ] Hands-on look: Dan, against the real gym
- [x] v1.13.1: the near curtain is never drawn from the side view (VEN-24)
- [x] v1.13.2: the louvre's slats are a picture, so their fine lines blend evenly

---

## v1.14 — Phones and tablets

- [x] Touch stick and shot buttons; one person, singles or doubles
- [x] Sideways layout for phones and tablets; turn-me screen; pausing for other apps
- [x] Full screen (Android), Home Screen icon and settings (iPhone, iPad)
- [x] Tests: INP-16..20, SET-14..15, TXT-05, E2E-38..45 on four pretend devices, a CI machine each
- [ ] Hands-on: iPhone 17 Pro and iPad Pro (4th gen)
- [ ] Hands-on: an Android phone and tablet
- [x] v1.15.0: Home Screen steps in Safari (APP-01..03, E2E-46..47); frame rate in the pause menu (E2E-48); one blue pad on each gym end wall (VEN-23)

---

## v1.16 — Match setup, How to play and team colours

- [x] How to play audited and rewritten: closed sections, touch controls (E2E-50, E2E-52)
- [x] Match setup: team boxes, folded match options, Enter to start; 5 points in, 21 out (E2E-03, E2E-49, SET-16)
- [x] Team-coloured shorts and name lines (CHR-16, TXT-06, E2E-51)
- [x] Gym: phones in both hands, end pad centred (CHR-19, VEN-23)
- [x] Children serve from chest height (GAME-14, CHR-20)
- [x] v1.16.1: sloping edges on the end pads, and doors past the ducts (VEN-23, VEN-17)
- [x] v1.17.0: spectators follow the ball (CRW-01..04, VEN-25); no slower at any location, timed frame by frame against v1.16.1
- [x] v1.18.0: New Year's hats, on January 1, 2027 only (CHR-21..22); `src/render/partyHats.ts`
- [ ] Hands-on look: Dan

---

## Ongoing (every change)

Standing rules for every change.

- Branch per feature → PR → CI green → squash-merge to `main` without asking (auto-deploys); CI red → debug, don't merge
- Add or adjust tests with every rules/physics change
- Run `npm run check` before pushing
- Log new third-party assets in `ASSETS.md`
- Note user-visible changes in `CHANGELOG.md`
