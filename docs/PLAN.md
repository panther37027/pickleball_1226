# pickleball_1226 — Game Plan

A 3D browser pickleball game: 1v1 or 2v2, any mix of humans and CPU players, and several venues (starting with a gymnasium and a tropical resort).

Status: **v0.2 (2026-12-18)**: decisions recorded in §11; Phase 0 under way.

---

## 1. Scope

### MVP (first playable build)

- 1v1, one human vs. CPU, in the **gymnasium**
- Serve plus three rally shots: **dink, drive, lob**
- Full side-out scoring to 11, win by 2
- Kitchen (non-volley zone) and two-bounce rules enforced
- Basic SFX (paddle pop, bounce, net)
- Deployed to GitHub Pages

### v1.0

- 2v2 doubles, with any slot set to Human or CPU (up to 2 humans on keyboard, up to 4 with gamepads)
- Two-player local play on one keyboard, plus gamepad support
- **Tropical** venue, chosen from a venue menu
- CPU difficulty: Easy / Medium / Hard
- Context shots: the same three buttons produce a third-shot drop, overhead smash, and speed-up depending on situation
- Menus, pause, key-test screen, volume controls
- Ambient audio per venue, spoken score calls

### Later / out of scope for v1

- Online multiplayer (WebRTC/WebSocket), tournaments/career mode, character creator, replays

---

## 2. Recommended Tech Stack

| Layer            | Choice                                                          | Why                                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3D engine        | **Three.js** (WebGLRenderer; WebGPU optional later)             | Largest ecosystem and examples, small bundle, full control over the game loop. Its glTF loader and AnimationMixer handle rigged characters well.                                         |
| Language / build | **TypeScript + Vite**                                           | Fast dev server, simple static build for any host                                                                                                                                        |
| Physics          | **Custom ballistic sim** (no physics engine)                    | A pickleball only needs gravity, drag, bounce, net, and paddle contact. Custom code is deterministic, testable, and tunable; a general rigid-body engine adds jitter and nondeterminism. |
| Audio            | **Web Audio API** (Howler.js was planned; not needed)           | Built into every browser; sounds generated or decoded from small files                                                                                                                   |
| UI / HUD         | HTML/CSS overlay                                                | Faster to build and style than in-canvas UI; easy to test with Playwright                                                                                                                |
| Debug            | lil-gui, built-in frame-rate overlay (F)                        | Live tuning of shot/physics constants                                                                                                                                                    |
| Tests            | **Vitest** (unit/sim), **Playwright** (end-to-end, screenshots) | See `QA_CHECKLIST.md`                                                                                                                                                                    |
| CI/CD            | GitHub Actions → GitHub Pages                                   | Free, builds on every push                                                                                                                                                               |

**Alternatives considered**

- **Babylon.js:** a batteries-included engine (inspector, GUI, audio, physics built in). It's a strong choice if you prefer built-in tooling over a lean core. Most of its extras would go unused here, since we write custom ball physics and an HTML UI.
- **PlayCanvas:** comes with a visual editor, but the editor is a hosted cloud workflow. That fits a Git-first, CLI-driven repo less well.
- **Godot 4 (HTML5 export):** a great engine, but web exports are heavier and the workflow is editor-centric rather than code/test-centric.

> Note: none of these frameworks ships human/court models. Assets are framework-agnostic **glTF/GLB** files, so the asset plan below works with any of them.

---

## 3. Assets (models, animations, environments)

Prefer **CC0** (public-domain) assets so the repo can be public and the game shared freely.

| Need                        | Source                                                                             | License                                                          | Notes                                                                                                                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Player characters           | **Quaternius – Universal Base Characters**                                         | CC0                                                              | 6 game-ready humans (male/female, several proportions), glTF                                                                                                                                                                                         |
| Locomotion animations       | **Quaternius – Universal Animation Library 1 & 2**                                 | CC0                                                              | Idle, run, strafe, etc. on a shared humanoid rig                                                                                                                                                                                                     |
| Swing animations            | Mixamo (tennis forehand/backhand/serve) **or** authored in Blender                 | Mixamo: free, royalty-free, but raw files can't be redistributed | No CC0 pickleball swings exist. Plan A: retarget Mixamo tennis swings and ship them only inside the built game, not as raw files in a public repo. Plan B: short custom swing clips in Blender, plus procedural arm IK so the paddle meets the ball. |
| Venue props                 | **Kenney** asset packs, **Quaternius** nature packs (palms, rocks), **Poly Pizza** | CC0 (check each Poly Pizza item)                                 | Bleachers, benches, palms, umbrellas, tiki bar, etc.                                                                                                                                                                                                 |
| Skies / lighting / textures | **Poly Haven** HDRIs and PBR textures                                              | CC0                                                              | Sunset beach HDRI; wood-floor texture for the gym                                                                                                                                                                                                    |
| Court, net, paddle, ball    | **Built in code**                                                                  | —                                                                | Exact regulation dimensions, crisp lines, no asset dependency                                                                                                                                                                                        |

Pipeline: export to GLB, compress with `gltf-transform` (meshopt + KTX2 textures), and track all third-party files in `ASSETS.md` (source URL + license).

---

## 4. Hosting and Sharing

| Option                                 | Use it for                                             | Notes                                                                                                                                            |
| -------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **GitHub Pages** (recommended primary) | Always-current build from `main`                       | Free. URL: `https://panther37027.github.io/pickleball_1226/`. Free-plan Pages requires a **public** repo. Deploy with a GitHub Actions workflow. |
| **itch.io** (recommended for sharing)  | Sharing with friends and the wider indie-game audience | Upload the `dist/` zip as an HTML5 game; free; gives you a game page, embed, and analytics                                                       |
| Netlify / Cloudflare Pages / Vercel    | Per-pull-request preview URLs                          | Useful if you want to test branches before merging                                                                                               |

Set Vite's `base: '/pickleball_1226/'` for GitHub Pages builds.

---

## 5. Sound

| Sound                                | Variation                                                                        | Source idea                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Paddle "pop"                         | Soft (dink), medium (lob), sharp (drive/smash); random pitch ±5%                 | Freesound (CC0 filter), or record a real paddle on a phone                                |
| Ball bounce                          | Wood floor (gym) vs. hard court (tropical)                                       | Freesound / Kenney Impact Sounds (CC0)                                                    |
| Net hit, ball off paddle edge, whiff | —                                                                                | Freesound / jsfxr                                                                         |
| Ambience                             | Gym: sneaker squeaks, distant echo, light crowd. Tropical: waves, birds, breeze. | Freesound (CC0)                                                                           |
| Calls                                | "Out!", "Fault!", score call "4–2–1"                                             | Browser **Web Speech API** (speechSynthesis) for score calls, so no recordings are needed |
| UI                                   | Click, confirm, point-won sting                                                  | Kenney Interface Sounds (CC0) / jsfxr                                                     |
| Music (optional)                     | Menu loop                                                                        | CC0 / royalty-free loop, with a toggle                                                    |

Implementation notes: audio only starts after the first user gesture (browser autoplay policy). Gym SFX get a convolution reverb send for an indoor feel. Volume buses: Master / SFX / Ambience / Voice / Music.

---

## 6. Game Design

### 6.1 Court (regulation, metres internally)

- Court 20 × 44 ft (6.096 × 13.411 m); lines 2 in
- Non-volley zone (kitchen): 7 ft (2.134 m) from the net on each side
- Net: 36 in (0.914 m) at the sidelines, 34 in (0.864 m) at center (modeled as a sagging curve)
- Ball: ~74 mm diameter, ~26 g. Coefficient of restitution ~0.64 (a 78 in drop rebounds ~30–34 in), with high air drag (holes).

### 6.2 Modes and slots

- **Singles** (2 slots) or **Doubles** (4 slots). Each slot is Human (P1/P2/P3/P4) or CPU (Easy/Med/Hard).
- Humans can be opponents or teammates (co-op vs. CPU).
- Input devices: Keyboard-Left, Keyboard-Right, Gamepad 1–4.

### 6.3 Rules implemented (USA Pickleball 2026 rulebook basis)

- **Serve:** diagonal; server behind the baseline, within the centerline/sideline extensions. The ball must clear the kitchen, and **a serve landing on the kitchen line is short (fault)**. Serves that clip the net and land in are live (no lets). Underhand legality is enforced by the game, so the player can't make an illegal motion.
- **Two-bounce rule:** the return of serve must bounce, and so must the serving team's third shot. Volleys are legal after that.
- **Kitchen:** no volleying while touching the kitchen or its line, including momentum carrying the player in after a volley. A player may enter the kitchen anytime to play a bounced ball.
- **Faults:** out, into the net, double bounce, volley before the two-bounce rule is satisfied, kitchen violation, ball strikes a player before bouncing (fault on that player, even if the ball was headed out), whiff on serve.
- **Scoring (default): side-out.** Only the serving team scores; games to 11, win by 2 (options: 5/15).
  - Singles: serve from the right when the server's score is even, from the left when odd.
  - Doubles: score called as `server–receiver–server#`, game starts at **0–0–2**, partners switch sides only when their team scores, side-out after the second server faults.
- **Optional rally scoring:** every rally scores. Per the 2026 change, either team can win the game point (no "freeze"). One serve per side-out; the serving team's players switch courts when they score; when the receiving team wins a rally it scores, takes the serve without moving, and the player in the court matching its score (right = even) serves.
- **Momentum window:** after a volley, stepping into the kitchen within 0.75 s is a fault (a simple stand-in for "until the player regains balance").
- Line calls are automatic (no disputes) — one benefit of a video game.

### 6.4 Shots and hitting

Three shot buttons; the **direction held at contact** aims the shot (left/right = placement, toward/away from the net = shorter/deeper).

| Button    | Base shot                                       | Context variants (v1)                                                                                  |
| --------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Dink**  | Soft, low arc into the opponents' kitchen       | From mid/back court it becomes a **third-shot drop**                                                   |
| **Drive** | Fast, flat, deep (~15–20 m/s)                   | On a high ball near the net it becomes an **overhead smash**; at the kitchen it becomes a **speed-up** |
| **Lob**   | High arc (apex ~5–7 m), lands near the baseline | Defensive lob from deep                                                                                |

- **Hit zone:** a capsule around the player (arm + paddle reach ~1.0 m). Pressing a shot button starts the swing; contact happens if the ball enters the zone during the swing's contact window.
- **Timing quality** (Perfect / Good / Early / Late) scales accuracy and pace. Early pulls the shot cross-court; late pushes it.
- **Shot solver:** given a target landing point and the shot type's apex height or speed, solve the launch velocity numerically, including drag. Then add an error cone sized by timing, difficulty, and player movement at contact.
- **Serve:** the server holds the ball over the paddle in the free hand and can step left or right; any shot button drops it and hits it. Dink = soft serve, Drive = deep power serve, Lob = high lob serve. Direction aims.
- **Readability aids:** ball shadow (essential for judging depth), optional landing marker (on Easy), subtle ball trail.

### 6.5 Movement

- Run speed ~4.5 m/s with acceleration and deceleration. The player automatically faces the ball.
- Optional **movement assist** (accessibility/Easy): nudges the player toward the predicted hitting position.
- The CPU partner in doubles positions itself automatically. Human players control only their own character.

### 6.6 CPU AI

- **Parameters per difficulty:** reaction delay (150–400 ms), speed fraction, aim error, shot-selection quality, unforced-error rate.
- **Heuristics:**
  - Serve deep, return deep, then move up.
  - Third shot: drop when opponents are at the kitchen, drive when they're deep.
  - Dink rallies at the kitchen, with occasional speed-ups.
  - Lob when opponents crowd the net; smash high balls.
- **Doubles teamwork:** "mine/yours" ball ownership (closer player; the forehand takes the middle), stay side-by-side, move up together.

### 6.7 Camera

- **Solo / co-op:** elevated chase camera behind your baseline (classic tennis-game view).
- **Versus on one screen:** two options (see Questions). (a) A shared broadcast-style side camera with screen-relative controls for both players, or (b) vertical split-screen with each player behind their own baseline.

### 6.8 HUD and menus

Score bug (score + server number + whose serve), call text ("Fault – Kitchen"), pause menu, match setup (mode, slots, venue, difficulty, scoring), options (bindings, key test, audio, camera, assists), how-to-play overlay.

---

### 6.9 As built (v0.1.0)

- Contact is judged at the ball's closest point during the swing's contact window (0.03–0.27 s after the key press; ideal 0.14 s).
- Humans reach 1.25 m, the CPU 1.05 m. Movement assist (on by default) steers an idle human toward the ball and lets go within 1.6 m.
- Sound effects are synthesized with Web Audio instead of recorded files, so there is nothing to download or license.
- Characters and venues are built in code from low-poly shapes (no Quaternius/Mixamo files): same look, no downloads or licences. `ASSETS.md` stays empty of third-party files.

### 6.10 As built (v1.1.0)

- Players are the Quaternius Universal Base Characters (male and female, two skin tones, four hairstyles), animated with the free Universal Animation Library: idle blended with a crouch for the ready stance, jog, sprint, a short dance after winning a point. Clothes (team shirt, dark shorts, socks, shoes) are painted per vertex from the skeleton, so team colours need no extra textures.
- The free pack has no strafe or backpedal: the hips turn toward the direction of travel while the chest stays on the ball, and the jog plays backwards when moving away. Swings are code-driven: `src/render/strokes.ts` holds a whole-body pose for each moment of a stroke, shaped after recordings of tennis professionals; `strokePlan.ts` picks the stroke from `Game.expectedContact`, so the paddle meets the ball when and where the game says; `rig.ts` turns the joints. None of it affects play. No Mixamo files.
- Players pick their look in Options (figure, skin, hair, hair colour, for player 1 and player 2); CPUs get a fixed mix.
- The gym crowd is seated Quaternius figures, each baked into a still pose and merged by material (a handful of draw calls). Beach palms, bushes, plants and rocks come from the Ultimate Nature Pack.
- Paddle hits are short recordings (cut from a CC BY recording of a real game, plus a CC0 ping-pong tap for dinks and drops); bounces, net, ambience and applause stay synthesized. Everything falls back to the built-in versions if a file fails to load.
- `npm run assets` turns the raw downloads (git-ignored) into `public/assets/` (about 1.4 MB). Howler.js was never needed and is removed.

### 6.11 As built (v1.2.0–v1.3.0)

- Paddles are real-shaped (about 16 × 7.5 in). Up to four controllers, including Switch Pro Controllers, Joy-Con pairs and single sideways Joy-Cons; button names on screen follow the controller.
- Teams are red/yellow vs blue/green. Each person has a coloured ring underneath (white, pink, cyan, lavender); CPUs have none.
- Heights and builds vary a little each match, with an Options slider. Looks only: reach and speed are the same for everyone.
- A controls screen shows each person's keys or buttons before a match (can be turned off).
- Between points each CPU stays, wanders, meets its partner, steps toward the ball or goes back. These choices use their own random numbers, so rallies play out the same. Reactions to a point vary too.
- A frame-rate overlay (F, or Options) is in every build and replaces the dev-only stats.js meter.

### 6.12 As built (v1.4.0)

- Serve: the ball is held 1.08 m up, 0.4 m in front, and falls to a contact height of 0.75 m (about 0.26 s). The aim is fixed when the button is pressed, and the server's feet stay still during the drop.
- Before a serve the server slides within their half and the receiver from 0.6 m past the centre line to 1 m outside the sideline. CPUs pick a spot each time.
- The gym is modelled on photos of the Hillside gym: 26 × 34 m, wood over white walls, a pitched roof. Both ends are alike so the view is the same from either side. Walls are one-sided, so the broadcast camera looks in through the near one; so are the sound panels on them (`gymParts.ts`). The curtain on the near side isn't drawn from there.
- Title screen: the camera circles the court once every 100 s at 30 fps. It's the only menu that renders, and it stops with Reduce motion on or when the tab is hidden.
- Crowd motion: each spectator is still baked into plain meshes, with two extra poses stored as per-vertex offsets (hands, arms up). Heads turn about the neck to follow the ball: `src/render/watchers.ts` works out one angle a person each frame, and the shader applies it. A small shader blends them, so there are no skeletons to update.
- Beach (`src/render/island.ts`): the sun's path, sky, light, sea and clouds all follow one 240 s day (40 s of it night, lit brightly enough to play). The sea is one shader that mirrors the sky. Whales appear every three to seven minutes, on the side the camera is looking.
- Scoreboards are one canvas texture, redrawn only when the score or server changes.

### 6.13 As built (v1.5.0)

- Location links: `src/ui/location.ts` reads `?location=`, the end of the path, or the hash. GitHub Pages only serves real files, so the build writes a copy of `index.html` for each name (`vite.config.ts`).
- Google Maps' 3D models can't be extracted under its terms, so both new courts are modelled by hand from looking at it. Wailupe's mountains are real: heights on 30 rings out to 4.2 km from the USGS 3D Elevation Program, turned 17° so the court looks straight up the valley.
- Leaves are small cards rather than solid lumps (`src/render/foliage.ts`).
- Bird calls are synthesized from descriptions (`src/audio/birds.ts`): Oʻahu ʻelepaio, ʻapapane, Oʻahu ʻamakihi and kōlea at Wailupe; western meadowlark, American robin, black-capped chickadee and song sparrow at Jones Farm.
- Background sound sits around -45 to -55 dB, with paddle hits peaking near -7 dB. It's all generated (`src/audio/sfx.ts`), on the ambience volume.
- A jet (`src/render/jets.ts`) crosses Jones Farm every 75 to 170 s and tells the sound when it starts.
- Shared venue parts (materials, scoreboard, hoops, fences) are in `src/render/venueKit.ts`.

### 6.14 As built (v1.6.0)

- End of a match: the simulation stops and `src/render/finale.ts` takes over: everyone jogs to a place by the net, then dances or gets down and cries. Sitting and lying are posed in code over the idle clip (hips lowered or the whole figure tipped back, two-bone reach for the hands). The dance is the library's clip, broken up with both arms pumping. Tears are one instanced mesh with no simulation: each drop's place comes from the time.
- The camera circles once every 26 s at 30 fps, shifted sideways so the players aren't behind the results. With Reduce motion the camera goes at about a third of the speed and the numbers don't roll.
- Stats (`src/sim/stats.ts`) are counted from the game's events.
- Skin tones (`src/render/skin.ts`): the models come with one painted skin, so the shader moves it to one of six colours and keeps its shading.
- Names and genders (`src/ui/names.ts`): each visit sets aside a random gender and a male and female name for each position. What someone changes lasts until a location is picked or it's back to the title; nothing is saved.
- Rare sights share one timer (`src/render/rareEvent.ts`): the first 1.5 to 5 minutes after arriving, then every 5 to 10. The beach keeps its whales.
- The janitor walks between the bleachers and the court, and the helicopter flies over the volleyball sand, so neither crosses in front of play.
- The parakeets are rose-ringed parakeets, which live wild on Oʻahu.

### 6.15 As built (v1.7.0)

- Children and older people are the adult models with a different resting shape (`src/render/age.ts`): joints moved closer together, limbs slimmed, the torso eased toward a plain outline and smoothed, and a head that's a little large for the body. The skeleton moves to match, so every clip, swing and pose still works. Reach and speed are the same for all.
- The rules switch ends as soon as a team gets halfway, but the players stay put until the point is over. Then a `switching` phase walks each team round its own net post at 2.1 m/s and holds them there 2.5 s while their names show. The camera goes once round the court meanwhile and stays at the end it started at for the whole match, so a player who has changed ends is seen from the front.
- Each location's people are in `src/ui/names.ts`. Everyone gets a fresh line-up whenever a location is picked before a match.
- Hawaiian shirts are a print worked out in the shader, laid over the body in metres.

### 6.16 As built (v1.9.0)

- The graphics chip is the limit, not the processor: on an Intel UHD 620 a 1080p frame takes 9 to 14 ms of it, and nearly all of that goes with the number of pixels. `src/render/resolution.ts` changes the renderer's pixel ratio (0.7 to 2, less only on huge windows, and never more than 3.7 million pixels) after two slow looks of 24 frames each, or one very slow one. If going coarser doesn't help, something else is the limit, so it goes back and leaves it. When the processor alone needs more than 14 ms a frame it doesn't try.
- `mergeStatic` (`src/render/mergeStatic.ts`) paints plain colours onto the shapes, so they share one material, and splits scenery at `SHADOW_REACH`: only the near part looks for shadows. New scenery should use `std()` or `matte()` with a plain colour to get this for free.
- `std()` in `venueKit.ts` gives a Lambert material for anything rougher than 0.75. Highlights are most of the cost of a pixel and don't show on those.
- `warmUp()` in `main.ts` uses `compileAsync` after a location or players are added, and holds the last picture until the driver has finished. The location waits for the models (up to 4 s), so it's built once.
- Transparent two-sided materials need `forceSinglePass`, or three.js sets them up again twice every frame.
- The shot solver flies up to about 450 trial balls per shot, so `traceFlight` is written out in plain numbers.

### 6.17 As built (v1.10.0)

- On battery the laptop's processor drops to about 40% of its speed, and then the number of separate pieces drawn matters as much as pixels. Check changes unplugged as well as plugged in.
- `mergeStatic` keeps shapes indexed, so shared points are worked out once, and puts a far piece of under 1000 triangles in with the near one. Spectators carry their skin colour on the shape (`crowdSkin`), so a crowd is two or three bodies' worth of materials however many people it has.
- `src/render/slices.ts` cuts the hills into eight wedges by bearing and hides those out of view (`venue.cull`). It wasn't worth it for trees and walls: the extra pieces cost more than they saved.
- `shareSkeletons` moves each part's packing into its `bindMatrix`, so a figure's body, eyes, brows and hair use one skeleton.

### 6.18 As built (v1.10.1 and v1.10.2)

- `SmoothPicture` (`src/render/smoothing.ts`) draws to one side with 2 samples a pixel and copies the result straight to the canvas. Smoothing stays on at every size: leaving it out saves 21% of a frame at Wailupe, but drawing at 86% saves 17% and looks far better (v1.10.2). `AdaptiveResolution` goes down in steps of 10%. If two steps don't help, something else sets the pace, so it goes back up and waits for quick frames.
- Painted lines (`src/render/lines.ts`) work out how much of each pixel they cover, so they don't break up when they're thinner than one. Use `straight`, `curve` and `paintLines` for any new ones.
- `stillHands` (`src/render/hands.ts`) fixes the fingers to the hand when a player is built: 26 joints instead of 66. A new clip that moves fingers would need them back.
- Dan's laptop can hold every program to about 45 fps on battery, a blank page included. Check that first (time `requestAnimationFrame` on an empty page) before reading anything into a frame rate there. To compare versions, run Chrome with `--disable-gpu-vsync --disable-frame-rate-limit`.
- Keep each material's `side` when merging scenery: the gym's side camera looks in through the backs of the walls.

### 6.19 As built (v1.11.0)

- `Squad` (`src/render/squad.ts`) takes every player's parts and makes one skinned mesh in world space: each point carries its joint, its picture (skin, eyes, hair) and its colours, and one shader does what the separate materials did. The parts themselves stay in the scene, hidden, because the joints and the paddle are still posed there. A new part on a player must be in `ModelCharacter.skinned` or `.solid`, or it won't show.
- `lightAtCorners` (`src/render/farLight.ts`) finishes the colour, tone curve and all, in the vertex shader. `mergeStatic` uses it for plain dull scenery beyond `SHADOW_REACH`. It assumes the ACES tone curve and only hemisphere and sun lights.
- `rehearse` (`src/sim/rehearse.ts`) plays 24 shots while loading so the browser has already made the shot code quick.
- Measuring: at a steady 60 fps the graphics chip slows its clock until a frame just fits, so its times look the same whatever is drawn. Lift the frame limit, or draw flat out and wait with `readPixels`, alternating old and new.

## 7. Controls

### 7.1 Keyboard layout (fixed since v1.6)

Bindings use `KeyboardEvent.code`, so they work by physical key position regardless of keyboard layout.

| Action | P1 (left side) | P2 — laptop (**default**) | P2 — numpad (option) |
| ------ | -------------- | ------------------------- | -------------------- |
| Move   | W A S D        | ↑ ← ↓ →                   | ↑ ← ↓ →              |
| Dink   | V              | K                         | Numpad 1             |
| Drive  | B              | L                         | Numpad 2             |
| Lob    | N              | ;                         | Numpad 3             |
| Pause  | Esc            | Esc                       | Esc                  |

The laptop layout is the default; Options → Controls switches Player 2 to the numpad layout.
P1 uses the left hand for movement and the right hand for shots. On the laptop layout, P2 uses the right hand on the arrows and the left hand on K/L/;. On the numpad layout, P2 uses the left hand on the arrows and the right hand on the numpad.

### 7.2 Are two players on one keyboard feasible? **Yes, with caveats.**

- Each player needs 4 movement keys + 3 shot keys = 14 keys total. Peak simultaneous presses: ~3 per player (two diagonal movement keys + a shot), so ~6 at once.
- **Risk: key ghosting / rollover.** Many laptop and budget keyboards can't register certain 3+ key combinations (they're "2-key rollover" in parts of the matrix). Most gaming keyboards are fine (6KRO/NKRO).
- **Mitigations:**
  1. Defaults chosen so the players' keys sit in physically separate clusters.
  2. A **Key Test screen** that lights up pressed keys, so you can find combinations your keyboard supports.
  3. Two layouts to choose from for Player 2.
  4. **Gamepad support** (Xbox/PlayStation/generic via the browser Gamepad API), the robust path for 2+ humans and the only way to get 3–4 humans.
- **Avoid** Ctrl/Alt/Cmd (Ctrl+W closes the tab and can't be blocked) and Shift (pressing it 5 times opens the Windows Sticky Keys dialog).
- Call `preventDefault` on arrows and Space so the page doesn't scroll. Pause automatically when the window loses focus.

### 7.3 Gamepad (default)

Left stick / D-pad = move; A = Dink, X = Drive, Y = Lob; Start = pause.

### 6.20 As built (v1.14.0): phones and tablets

- `isTouchDevice` (`src/input/touch.ts`) decides once, as the page opens: the main pointer is a finger, or it's an iPad saying it's a Mac. Laptops with a touchscreen stay as they were.
- The one person is the device `touch`, which also reads the first keyboard's keys and any controller, so a paired one just works. `pickSlot` and `pickFormat` keep them in exactly one position.
- The stick floats: it starts where the thumb lands, and comes along when pushed past its edge. Shots count as the finger lands, not on the click.
- Layout is by size, not brand: `max-height: 500px` is a phone, taller is a tablet. `--left`, `--right`, `--top` and `--bottom` keep clear of the island and home bar.
- No full-screen button on Apple's: iPhones can't, and on an iPad dragging down (as on the stick) leaves full screen. `public/app.json` has no `start_url`, so a location link added to the Home Screen opens that location.
- `homeScreenDevice` (`src/ui/homeScreen.ts`) decides whether to explain Add to Home Screen: Safari itself, on an iPhone or iPad, not opened from there already and not inside another page. So the preview page never shows it. The Home Screen's copy has storage of its own: settings start afresh there.
- If a browser won't copy the smoothed picture to the canvas, `SmoothPicture` draws straight to it instead.

---

## 8. Architecture

```
src/
  sim/          # pure TypeScript, NO three.js imports — fully unit-testable, deterministic
    court.ts        # dimensions, zones, line tests
    ball.ts         # integrator: gravity, drag, bounce, net collision
    shots.ts        # shot solver (target → launch velocity), error model
    rules.ts        # match/rally state machine, faults, scoring
    player.ts       # movement, hit-zone, swing timing
    ai/             # CPU decision-making per difficulty
    rng.ts          # seeded RNG (determinism for tests & replays)
    match.ts        # composes everything; step(dt, inputs) -> events
  render/       # three.js scene, venues, characters, animation, camera
  input/        # keyboard/gamepad → abstract actions; bindings; key test
  audio/        # Web Audio: buses, synthesized sounds, recorded paddle hits
  ui/           # HTML/CSS menus & HUD
  venues/       # venue definitions (gym, tropical, ...) — data-driven
  main.ts
tests/
  unit/  e2e/  fixtures/
```

- **Fixed-timestep simulation** at 120 Hz with an accumulator; rendering interpolates between sim states. The game feels the same at any frame rate.
- **The sim emits events** (`paddleHit`, `bounce`, `netHit`, `fault`, `pointWon`, …). Render, audio, and UI subscribe to them, so the sim never knows about them.
- **Determinism:** seeded RNG plus fixed timestep means the same seed and the same inputs give the same rally. This makes AI-vs-AI soak tests and bug reproductions possible.
- A **test hook** (`window.__pickleball`, dev/test builds only) exposes seed setting, state reads, fast-forward, and scripted inputs for Playwright.
- A lint rule prevents `src/sim/**` from importing `three`.

---

## 9. Venues

Venues are data-driven: a venue definition holds models, lighting, sky, floor material, bounce sound, ambience, reverb, and camera tweaks. Adding a venue means writing a config plus assets, with no code changes.

| Venue               | Look                                                                       | Audio                  | Gameplay tweak (optional)         |
| ------------------- | -------------------------------------------------------------------------- | ---------------------- | --------------------------------- |
| **Gymnasium**       | Wood floor, painted multi-sport lines, bleachers, banners, overhead lights | Squeaks, echoey reverb | None (baseline)                   |
| **Tropical resort** | Court by the beach, palms, ocean, sunset HDRI, tiki bar                    | Waves, birds, breeze   | Optional light wind drift on lobs |
| Ideas for later     | Rooftop city at night, backyard, snowy mountain lodge, pro stadium         |                        |                                   |

---

## 10. Risks

| Risk                                         | Mitigation                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Swing animations don't line up with the ball | Contact point is driven by gameplay, not animation. Blend swing clips plus arm IK toward the contact point. |
| Hitting feels unfair or unreadable           | Ball shadow, generous hit window on Easy, tuning panel, early playtesting                                   |
| Keyboard ghosting in 2P                      | Key Test screen, two P2 layouts, gamepad support                                                            |
| Asset licensing                              | CC0-first. `ASSETS.md` ledger. Don't commit Mixamo raw files to a public repo.                              |
| Scope creep                                  | MVP first; v1 features gated by the checklist                                                               |
| Load size / performance                      | GLB compression, texture budgets, performance budget in QA                                                  |

---

## 11. Decisions (answered 2026-12-18)

| #   | Question       | Decision                                                                                                                 |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | Deadline       | No hard deadline                                                                                                         |
| 2   | Audience       | Mixed ages and skill; easy assists available and on for Easy                                                             |
| 3   | Art style      | Stylized low-poly (CC0 assets)                                                                                           |
| 4   | Two humans     | Both opponents and teammates supported                                                                                   |
| 5   | Versus camera  | Chase, behind player 1, like every match (v1.12.2; was the side camera). C switches                                      |
| 6   | Keyboard       | **Laptop layout by default**, with a numpad layout option for P2; gamepads supported                                     |
| 7   | Rules          | Full side-out rules by default, plus arcade / rally-scoring option                                                       |
| 8   | Platforms      | Desktop browsers only for v1                                                                                             |
| 9   | Repo / hosting | **Public** repo `panther37027/pickleball_1226`, hosted on **GitHub Pages**. Node 20+ and git are installed and required. |
| 10  | Animations     | Mixamo swings allowed; raw Mixamo files stay out of the public repo (`assets-private/`, git-ignored)                     |
| 11  | Extras         | Venues to be added and refined later; a few character colors and a music toggle for v1                                   |
