# pickleball_1226 — Test Plan and QA Checklist

Use this file during development and for every update or release.
Automated tests are listed with IDs (e.g. `RUL-07`). Each ID is the name of a Vitest/Playwright test, so failures trace back here. IDs marked _(not automated yet)_ have no test.

---

## 1. Strategy

| Layer           | Tool                                           | What it covers                                                                                                                                         | When it runs                               |
| --------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Unit            | Vitest                                         | `src/sim/**` (physics, shots, rules, scoring, AI decisions), players and strokes, sound, input, scenery, setup                                         | Every save (`test:watch`), every push (CI) |
| Simulation soak | Vitest (whole games, seeded)                   | Whole AI-vs-AI games checking invariants and difficulty                                                                                                | Every push (CI)                            |
| End-to-end      | Playwright (Chromium; four machines in CI)     | Boots the real build, drives menus/keys/controllers, reads state through the test hook. The only cover for `main.ts`, the menus and the drawing itself | Every push (CI)                            |
| Performance     | Playwright + in-game FPS counter / CDP metrics | FPS, frame time, load size, memory                                                                                                                     | Before release                             |
| Manual QA       | This checklist                                 | Feel, fun, audio, visuals, devices, edge cases                                                                                                         | Before each release / significant update   |

**Key principle:** game logic lives in the pure, deterministic `src/sim` layer. Most behavior is tested headlessly, fast and without a browser, by feeding inputs and asserting on state and events.

**Test hook**: `window.__pickleball` (declared at the end of `src/main.ts`) reads the state of the page and can fast-forward play or set off scenery.

**Coverage**: `npm run coverage` lists the lines the unit tests don't reach. Measured on 2026-12-25: unit tests reach 97% of `src/sim`, and the browser tests 95% of `main.ts` and 91% of the menus.

**Writing them**: keep `expect` out of loops that run thousands of times (it's slower than the thing it checks): keep the worst value, then check that. For rays through scenery use `nearby` (`tests/unit/helpers`). In browser tests wait for a condition, not a time.

---

## 2. Automated Test Specifications

### 2.1 Court geometry — `tests/unit/court.test.ts`

- `CRT-01` Court dimensions equal 6.096 × 13.411 m; kitchen depth 2.134 m each side
- `CRT-02` Point on the sideline/baseline counts as **in**
- `CRT-03` Point 1 mm outside the line counts as **out**
- `CRT-04` Serve landing on the kitchen line is **short** (fault)
- `CRT-05` Serve landing on the centerline / sideline / baseline of the correct box is **in**
- `CRT-06` Correct diagonal service box returned for server at right/left on each end
- `CRT-07` Net height: 0.914 m at the posts, 0.864 m at center, monotonic in between

### 2.2 Ball physics — `tests/unit/ball.test.ts`

- `BAL-01` Drop from 78 in (1.98 m) onto the court rebounds to 30–34 in (0.76–0.86 m)
- `BAL-02` With drag off, flight matches the analytic parabola within 1 mm
- `BAL-03` With drag on, range is shorter than the drag-free range for the same launch
- `BAL-04` Ball never passes through the floor at any timestep (high-speed drop, 40 m/s)
- `BAL-05` Ball hitting the net below its height stops/drops on the hitter's side
- `BAL-06` Ball clipping the net cord with enough height continues over (net-cord serve live)
- `BAL-07` Bounce event position is accurate to within 1 cm (sub-step interpolation)
- `BAL-08` Same seed + same inputs → bit-identical trajectory (determinism)
- `BAL-09` Trajectory predictor's landing point matches the actual landing within 5 cm
- `BAL-10` No NaN/Infinity across a randomized sweep of 10,000 launches
- `BAL-11` The quick flight trace used by the shot solver gives exactly the same flight as stepping the ball, to the last digit

### 2.3 Shot solver — `tests/unit/shots.test.ts`

- `SHT-01` With zero error, each shot type lands within 10 cm of its target from 20 sampled positions
- `SHT-02` Dink from the kitchen line lands in the opponents' kitchen and clears the net by ≤ 0.3 m
- `SHT-03` Drive speed at launch is 15–20 m/s and net clearance ≤ 0.6 m
- `SHT-04` Lob apex is 5–7 m and it lands within 1.5 m of the baseline
- `SHT-05` Serve profiles always land in the correct diagonal box at zero error
- `SHT-06` Error scatter grows from Perfect → Good → Early/Late timing
- `SHT-07` Early timing biases the shot cross-court; late biases it down the line
- `SHT-08` Context: Dink from mid/back court produces the drop profile; Drive on a ball above 1.8 m near the net produces a smash
- `SHT-09` Held direction shifts the target in the expected direction for both court ends (mirroring correct)
- `SHT-10` Working out any shot takes at most 200 simulated flights (it happens within one frame)
- `SHT-11` A soft shot at a high ball by the net is hit down, onto its target

### 2.4 Rules and faults — `tests/unit/rules.test.ts`

- `RUL-01` Serve into the wrong box → fault
- `RUL-02` Serve short (kitchen/line) → fault; long → fault; wide → fault
- `RUL-03` Net-cord serve landing in the correct box → ball in play (no let)
- `RUL-04` Receiver volleys the serve → fault on the receiver (two-bounce rule)
- `RUL-05` Serving team volleys the return (third shot) → fault (two-bounce rule)
- `RUL-06` Volley on the fourth shot → legal
- `RUL-07` Volley with a foot in the kitchen or on the kitchen line → fault
- `RUL-08` Volley outside, then momentum carries the player into the kitchen within the window → fault
- `RUL-09` Player steps into the kitchen to hit a **bounced** ball → legal
- `RUL-10` Ball bounces twice on one side → fault on that side
- `RUL-11` Ball hits a player before bouncing (even if headed out) → fault on that player
- `RUL-12` Ball into the net → fault on the hitter
- `RUL-13` Ball lands out → fault on the hitter
- `RUL-14` Whiffed serve → fault
- `RUL-15` Each fault emits exactly one `fault` event with the correct `reason`
- `RUL-16` The wrong player serving is a fault
- `RUL-17` The same team hitting twice in a row is a fault
- `RUL-08b` Stepping into the kitchen after the momentum window (0.75 s) is legal

### 2.5 Scoring — `tests/unit/rules.test.ts`

- `SCR-01` Singles: server serves from the right on an even score, left on odd
- `SCR-02` Singles: receiving team wins rally → side-out, no point
- `SCR-03` Doubles: game starts 0–0–2; first fault → side-out (not second server)
- `SCR-04` Doubles: serving team scores → server switches sides with partner; score increments
- `SCR-05` Doubles: server #1 faults → server #2 (partner) serves from their current side
- `SCR-06` Doubles: server #2 faults → side-out; the receiving team's right-court player becomes server #1
- `SCR-07` Score call string format `S–R–#` and the server's identity correct across a scripted 12-rally doubles sequence
- `SCR-08` Game to 11 must be won by 2 (10–10 → continues; 12–10 → over)
- `SCR-09` Game-length options 5 and 15 respected
- `SCR-10` Rally scoring: every rally scores; either team can win game point
- `SCR-11` Ends switch when a team first gets halfway (3 of 5, 6 of 11, 8 of 15) and between games, but not when that point ends the match
- `SCR-12` "The next point ends the match": ahead wins, level goes to the scorer, a side-out carries on

### 2.6 Player and input — `tests/unit/input.test.ts`, `tests/unit/devices.test.ts`, `tests/unit/players.test.ts`

- `PLY-01` Running builds up to top speed and no further (diagonals and half-pushed sticks included) and stops quickly (`tests/unit/players.test.ts`)
- `PLY-02` Player is clamped to the allowed area (can't cross the net) — covered by `GAME-01`
- `PLY-03` A swing with the ball out of reach misses once, and the ball flies on as if nobody swung (`tests/unit/players.test.ts`)
- `PLY-04` Timing grades assigned at the correct window boundaries — covered by `GAME-07`
- `INP-01` Default bindings for P1/P2 contain no duplicate codes
- `INP-02` A key used by both players in the built-in layouts would be reported
- `INP-03` Losing the window lets go of every key (`tests/unit/devices.test.ts`)
- `INP-04` Controllers: a stick near its middle is still, a corner is no quicker, and the D-pad works (`tests/unit/devices.test.ts`)
- `INP-05` Reserved keys (Ctrl/Alt/Meta/Shift, Esc, P, C) in a built-in layout would be reported
- `INP-10` A tap shorter than a frame still counts, once; holding a key is one press; presses left over from a menu are dropped
- `INP-11` Two players on one keyboard move apart; diagonals are no quicker; opposite keys cancel
- `INP-12` Game keys never scroll the page, but belong to the menu while one is open
- `INP-13` Each controller button press counts once, for its own player; pause works from any controller
- `INP-14` Connected controllers are listed by name, in their own places
- `INP-15` In the menus each push of the stick or press of a button is one move, however long it's held
- `INP-16` The touch stick starts wherever the thumb lands; a resting thumb is still; up the screen is up (`tests/unit/touch.test.ts`)
- `INP-17` It's never quicker than full speed, and comes along with a thumb that goes too far
- `INP-18` Only the first finger steers; each shot counts once, even while steering
- `INP-19` On a phone or tablet the one player can use the screen, or a paired keyboard or controller
- `INP-20` Phones and tablets get touch controls; computers don't, with a touchscreen or without

### 2.7 AI — `tests/soak/`, `tests/unit/players.test.ts`, `tests/unit/game.test.ts`

- `AI-01` CPU serves legally > 90% of the time on Medium (three seeded games; soak)
- `AI-02` Once the third shot is past, both partners on each team move up to the kitchen line in at least 80% of rallies, at every level
- `AI-03` Each level reacts to a shot after its own delay (within two steps), and never sooner
- `AI-04` Doubles partners never both commit to the same ball (ownership exclusive) — partly covered by `GAME-06` (partners never both hit it)
- `AI-05` Hard beats Easy in at least 8 of 10 seeded games (soak)
- `AI-07` Computers, and a person with movement help, take the shorter way to the ball: some hits are backhands, high balls stay overhead (`tests/unit/strokes.test.ts`)
- `AI-06` Between points CPUs do different things (stay, wander, meet their partner, step toward the ball, go back to position) on their own side, the same for a seed; this never changes how rallies play out (own random numbers)

### 2.7b Rendering — `tests/unit/camera.test.ts`

- `RND-01` Camera smoothing is frame-rate independent (two half-steps = one full step) and converges
- `RND-02` Chase camera stays behind the near baseline, follows the player side to side, looks toward the far side
- `RND-03` Broadcast camera sits off the sideline looking at the middle of the court
- `RND-05` The title view circles the court once, looking at it, inside the gym's walls and clear of the palms
- `RND-04` Every camera mode gives a finite pose
- `RND-06` Changing ends: the camera goes smoothly right round the court, back to where it started
- `RND-07` Every camera shows the whole court, wherever the players are and whatever the window's shape
- `RND-08` Bounce marks fade within half a second and never pile up (`tests/unit/ballView.test.ts`)

### 2.7c Game loop — `tests/unit/game.test.ts`, `tests/unit/input.test.ts`

- `GAME-01` CPU-vs-CPU singles plays to a legal finish; players never cross the net or leave the play area; the CPU never commits two-bounce, kitchen-volley, hit-twice or wrong-server faults
- `GAME-02` Same seed → same game
- `GAME-03` A human serves by pressing a shot key (the game waits for them)
- `GAME-04` A human slot driven by actions plays a full game (same pipeline as the keyboard)
- `GAME-05` An idle human loses the rally
- `GAME-06` Four-CPU doubles plays to a finish; partners never both hit one ball
- `GAME-07` Timing grades around the ideal contact point (early = swung too early)
- `GAME-08` Buttons become dink/drop, drive/speed-up/smash, lob by context
- `GAME-09` Holding a direction aims the same way from both ends
- `GAME-10` Movement assist steers an idle human toward the ball; off = no movement
- `GAME-11` The server holds the ball in front, above the paddle, until a shot button drops it; it falls straight down and is struck below the waist, a quarter of a second later, by the first button pressed
- `GAME-12` Before the serve the server (within their half) and the receiver move left and right; nobody else moves
- `GAME-13` Changing ends: after the point everyone walks round the net posts to the other end, never through the net or in a jump, stands there while the names show, then serves
- `GAME-14` Children hold the ball lower to serve and hit it lower, and are no likelier to miss
- `INP-06` Screen "up" moves toward the net from either end; broadcast view maps sideways
- `INP-07` Key names read naturally (V, ↑, Num 2, ;)
- `INP-08` Switch controllers are recognised from their ids (Pro Controller, Joy-Con pair, single Joy-Con L/R; Chrome and Firefox id styles)
- `INP-09` Button names and menu buttons follow the controller (Switch: B / Y / X, A selects, B goes back)

### 2.7d Random numbers — `tests/unit/rng.test.ts`

- `RNG-01` Same seed → same sequence
- `RNG-02` Different seeds → different sequences
- `RNG-03` `next()` stays in [0, 1) and `int()` stays in bounds
- `RNG-04` `gaussian` has roughly zero mean and the requested spread

### 2.8 Simulation soak — `tests/soak/`

`npm run soak` (a few seconds, part of `npm run check`). Runs whole games: singles Medium vs Medium, Hard vs Easy with rally scoring, and four-CPU doubles, several seeds each.

- `SOK-01` Every rally terminates (< 200 shots)
- `SOK-02` No NaN/Infinity in the ball position
- `SOK-03` Score is always valid (non-negative; server # ∈ {1,2}; game ends exactly at the win condition)
- `SOK-04` Each point emits exactly one `pointWon` or `rallyLost`
- `SOK-05` Average rally length within design range (4–16 shots at Medium vs. Medium)
- `SOK-06` Deterministic: re-running seed k reproduces an identical event log — covered by `GAME-02` (same end state after a minute of play)

### 2.9 Venues and characters — `tests/unit/venues.test.ts`, `tests/unit/character.test.ts`

- `VEN-01` Every venue builds with a name, a ball sound and an ambience; its animation runs
- `VEN-02` Switching venues removes the old one
- `VEN-03` Nothing in any venue blocks the broadcast, chase or overview camera's view of the court (built-in props and the Quaternius beach props)
- `CHR-01` Characters run, swing (forehand, backhand, overhead) and celebrate with finite poses
- `CHR-02` Characters face what they're looking at
- `CHR-03` Every stroke is smooth and finite, and puts the paddle's face on the ball, for low, wide and close balls and every shot (`tests/unit/strokes.test.ts`)
- `STR-01` The paddle is near its quickest at the hit, and the hips lead the shoulders
- `STR-02` A dink is less than half the swing of a drive
- `STR-03` In real rallies, with the real models (adult, child, older), the paddle meets the ball and doesn't jump
- `STR-04` Forehand, backhand or overhead by where the ball will be met, at either end
- `CHR-04` Clothes are painted by bone: shirt, shorts, socks, shoes; skin elsewhere
- `CHR-05` The paddle is real-sized and legal (~16 × 7.5 in; length ≤ 17 in; length + width ≤ 24 in)
- `CHR-06` Body variety: heights within ±7% and builds within ±12% at variety 1, twice that at 2, everyone the same at 0
- `CHR-09` The chest stays toward the net while the server or receiver steps side to side (real models; it used to spin right round) (`tests/unit/model.test.ts`)
- `CHR-10` Computer players are fair to tan, each different; people can pick any of six skin tones
- `CHR-11` No point on a face is missing its shading direction (they drew black) (`tests/unit/model.test.ts`)
- `CHR-12` The bodies carry the coordinates that place their painted skin, faces included (`tests/unit/model.test.ts`)
- `CHR-13` All the players are one thing to draw, with every point just where their own parts put it, glasses and dropped paddles included (`tests/unit/model.test.ts`)
- `CHR-14` Fingers fixed to the hand look the same, with 26 joints a player instead of 66, whatever the hair (`tests/unit/model.test.ts`)
- `CHR-15` People look as picked in Options, whoever they are; bald if they like (`tests/unit/looks.test.ts`)
- `CHR-16` Computers each get a skin tone of their own, hair to suit, and their team's colour on their legs; older ones go grey (`tests/unit/looks.test.ts`)
- `CHR-17` Bob always has the same skin tone, a white shirt, a blue cap, shorts in his team's colour, and no beard (`tests/unit/looks.test.ts`)
- `CHR-18` Bob is a little shorter and stouter than other older men, in a cap that fits his head (`tests/unit/model.test.ts`)
- `CHR-19` At the gym, whoever holds their hands up has a phone in both, and keeps hold of it (`tests/unit/model.test.ts`)
- `CHR-20` Only children hold the ball lower to serve, and lower for their size than adults (`tests/unit/looks.test.ts`)
- `CHR-21` New Year's hats come out on January 1, 2027, by the player's own clock, and no other day (`tests/unit/model.test.ts`)
- `CHR-22` Every hat sits on top of the head, whoever wears it, and stays there as they move (`tests/unit/model.test.ts`)
- `TXT-01` The score line: "You" for one person, each device for more, and games in a longer match (`tests/unit/matchText.test.ts`)
- `TXT-02` The prompt: how to serve, get ready to receive, or let it bounce; nothing for CPUs
- `TXT-03` The controls screen has a card for each person with their own keys or buttons
- `TXT-04` The results: who won, by how much, in words that fit who was playing
- `TXT-05` By touch: what to tap instead of keys, and one card, for you
- `TXT-06` Partners wear different shirts, but share their team's colour
- `AGE-01` Children and older people are the right size, stand on the ground, and children have bigger heads and narrower shoulders (`tests/unit/model.test.ts`)
- `CHR-08` Serving: the free hand holds the ball, then lets go; every pose is finite
- `CHR-07` Each person in a match gets their own ring colour, unlike any team shirt
- `PRF-01` Frame-rate overlay: frames per second per window; a hitch shows, a pause is not counted as a slow frame (`tests/unit/perf.test.ts`)
- `PRF-02` Its graph has the newest rate at the right, breaks at a pause, fits a faster screen, and gives its highest and lowest rate
- `RES-01` Drawing resolution stays at the sharpest when frames are quick, on 60, 75 and 144 Hz screens (`tests/unit/resolution.test.ts`)
- `RES-02` On a slow chip it goes coarser until play is smooth, then settles
- `RES-03` It gets sharp again when the computer is free
- `RES-04` It goes back to sharp and stays there when fewer pixels don't help (a 30 fps limit)
- `RES-05` Pauses and long gaps aren't slow frames; huge screens start below full size
- `RES-06` A late frame now and then doesn't soften the picture
- `RES-07` A busy processor doesn't soften the picture, and it never goes below 70%
- `RES-08` It reacts to a bad slowdown in about half a second, by a small step, and undoes a sharper try that fails at once
- `RES-09` With a limit on the frame rate it soon goes back to the best picture
- `VEN-05` Every location has a scoreboard at each end, on the centre line (to the right of the hoop at Wailupe)
- `VEN-06` The beach sun rises from the sea on the left, crosses, sets on the right and comes round again with no jumps
- `VEN-07` The beach has sea, drifting clouds, yuccas and no blob bushes; whales are rare (every three to seven minutes), both kinds; four umbrellas; faint shadows; a pause doesn't move the sky
- `VEN-08` Spectators are baked with small hand and head movements, and arms that go up to cheer (`tests/unit/model.test.ts`)
- `VEN-09` Each venue's spectators cheer when asked, then settle
- `VEN-11` Wailupe has its real ridges: high ground on both sides, a gap up the valley, the sea behind
- `VEN-12` The title view, and the camera when ends change, never pass through anything at any location
- `VEN-10` A few people sit under the beach umbrellas, feet on the sand (`tests/unit/model.test.ts`)
- `VEN-04` Every file in `public/` has an `ASSETS.md` row (`tests/unit/assets.test.ts`)
- `CRD-01` Everyone in `ASSETS.md` is on the Credits screen, with a licence link and changes for CC BY
- `CRD-02` The version shown in Credits matches the newest one in the changelog and the README
- `VEN-13` Jets cross the sky over Jones Farm now and then, and say when they start
- `VEN-14` Jones Farm: the volleyball net runs across its court; six people have laptops, four on the court benches
- `VEN-15` Wailupe has a flowing stream between the court and the road, and four plantation houses
- `VEN-16` The janitor, parakeets and helicopter come by every five to ten minutes and are hidden in between
- `VEN-17` The janitor keeps off the court; the helicopter comes in low but clears people, trees and roofs
- `VEN-18` At Wailupe neighbours in Hawaiian shirts sit cross-legged on the grass, off the court (`tests/unit/model.test.ts`)
- `VEN-19` Nothing pokes out of the front of a basketball backboard
- `VEN-20` Each location's still scenery is only a few pieces to draw, and none of it beyond the reach of shadows looks for any
- `VEN-21` Wailupe leaves out only the hills behind the camera, from every camera
- `VEN-22` Only scenery out of reach of shadows is lit at its corners; a location left behind gives back its shadow picture
- `VEN-23` The gym is fitted out as in the photos: arched end windows, a slanted duct and one into the wall, a closed louvre, panels and curtains on both sides, hoops out from the walls and clear of the bleachers
- `VEN-24` The gym curtain on the near side is never drawn from the side view, and always from inside
- `VEN-25` Every location's spectators watch the ball, and none of them share a place
- `CRW-01` Spectators' heads follow the ball from one end of the court to the other, and back (`tests/unit/watchers.test.ts`)
- `CRW-02` Everyone does it differently: some late, some less, and all glance away at times
- `CRW-03` No head turns too far or too fast, even when the ball jumps or goes behind
- `CRW-04` The same every visit; a pause changes nothing; a new location starts empty
- `STA-01` Match stats agree with what happened on court (`tests/unit/finale.test.ts`)
- `STA-02` Shots are counted by kind and team; the longest rally starts again each point
- `END-01` Winners dance and losers cry, each on their own side of the net and apart from each other
- `END-02` The built-in figures get down and cry; tears fall once they have settled
- `END-03` The end-of-match camera goes right round and never passes through anything, at any location
- `END-04` The models sit or lie on the ground with their hands to their face, or dance, and get up again (`tests/unit/model.test.ts`)
- `SND-01` The Hawaiian and Oregon birds have playable calls, each with its own shape (`tests/unit/location.test.ts`)
- `SND-02` Every sound reaches the speakers and ends; muted, or before the first key press, none is made (`tests/unit/sound.test.ts`, against a strict stand-in for Web Audio)
- `SND-03` Each location's background plays on with things going on in it, and stops clean
- `SND-04` Recorded hits are used once they load, never the same one twice running; a missing one is skipped
- `SND-05` A jet, helicopter, janitor or flock is only heard at its own location, and passes
- `SND-06` The volume and mute settings change what is already playing
- `SND-07` The score is called in words (`tests/unit/matchText.test.ts`)
- `AST-01` The asset manifest only names files that exist; `public/assets` stays under 3 MB
- `AST-02` With no manifest, or a broken one, the game goes on with its built-in shapes (`tests/unit/assetLoading.test.ts`)
- `AST-03` A model file that is missing or broken only leaves out what was in it
- `AST-04` The preview page's wrapped models load the same as the real ones, and only once

### 2.9b Setup and settings — `tests/unit/setup.test.ts`

- `SET-01` Default setup is doubles: you (keyboard P1) and a Medium CPU against two Medium CPUs
- `SET-02` Doubles with any mix of humans and CPUs in any position
- `SET-03` Retired in v1.12.2: every match starts in the chase camera (E2E-05..06)
- `SET-04` A device picked for two players is a problem; CPUs can repeat; unused positions are ignored
- `SET-05` Scoring, game length, match length and venue carry through
- `SET-06` Missing or broken saved settings fall back to defaults
- `SET-07` Picking the numpad layout gives Player 2 the numpad keys
- `SET-08` Saved player looks: valid ones are kept, broken ones fall back
- `SET-09` Frame rate, body variety and the controls screen settings: saved values kept, broken ones fall back
- `SET-11` Every location takes singles and doubles (`tests/unit/location.test.ts`)
- `SET-12` Keys are fixed: ones saved by older versions are ignored
- `SET-13` Reduced motion follows the computer unless the player sets it, whatever an older version saved
- `APP-01` Add to Home Screen is offered in Safari on an iPhone or iPad, and nowhere else (`tests/unit/homeScreen.test.ts`)
- `APP-02` It isn't offered once the game is on the Home Screen, or inside another page
- `APP-03` "Don't show again" is remembered
- `SET-14` By touch, one person at most, whatever is picked: choosing You elsewhere changes places (`tests/unit/touch.test.ts`)
- `SET-15` Going from doubles to singles keeps you in the match, on your team
- `SET-16` Games go to 5, 11 or 15 (11 to start with), and the match options read well folded away (`tests/unit/setup.test.ts`)
- `NAM-01` Random players are adults (but for Bob at the gym) with names to suit, never repeated in a match, and different each visit (`tests/unit/names.test.ts`)
- `NAM-02` Choosing man, woman, boy, girl, older man or older woman changes a random name to match, and leaves a typed one alone
- `NAM-03` Typed names are tidied; names and genders saved by older versions are never used
- `NAM-04` Bob, an older man, is the suggestion for one computer player at the gym, and can be changed
- `NAM-05` People take player 1's or 2's look from Options; computer players have their own
- `NAM-06` At Jones Farm the four are always Brian, Dan, Prathamesh and Joe, in any order; typing one of their names swaps places
- `NAM-07` At Wailupe a random four of the sixteen regulars turn up, each the right age
- `NAM-08` Bob himself is only an older man called Bob at the gym
- `LOC-01` A link opens the game at its location: `/gym`, `?location=gym` or `#gym` (`tests/unit/location.test.ts`)
- `LOC-02` Without a link the location is random, each as likely as the others
- `LOC-03` Stepping through the locations goes round them all, either way
- `SET-10` Teams are red/yellow and blue/green, every position named

### 2.10 End-to-end — `tests/e2e/smoke.spec.ts`

- `E2E-01` App loads with no console errors, unhandled rejections or 404s
- `E2E-02` The title screen circles the court; other menus stop rendering (power saving); a match renders (non-blank pixels)
- `E2E-03` Title → Setup → the default doubles match by keyboard only; B serves and the CPUs play it
- `E2E-04` Esc, or the on-screen button, pauses (rendering stops) and opens the pause menu; Resume or Esc continues
- `E2E-05` Camera button and C key cycle chase → broadcast → overview; Restart goes back to chase
- `E2E-06` Two players on one keyboard: P1 + CPU vs P2 + CPU doubles, straight into the chase camera, P1 serves
- `E2E-07` Picking the same device twice shows a warning and disables Start
- `E2E-08` A CPU-only match (fast-forwarded) ends with the celebration: winner dancing, loser down, camera circling, stats matching the score; other menus hold still; Rematch starts another
- `E2E-10` Players can be renamed: the name shows by them before the first point, and is never filled in again; the gym suggests Bob, an older man
- `E2E-11` Audio starts after the first key press
- `E2E-12` The key test screen shows held keys and the most held at once
- `E2E-13` Folded into `E2E-22` (gym) and `E2E-26` (the others), which check the same
- `E2E-14` The character models load and the players use them, with no errors
- `E2E-15` Recorded paddle sounds are ready after the first key press
- `E2E-16` Four Switch controllers (faked): listed in setup, the server serves with B, every stick moves its own player, + pauses (and stays paused while held), a second + resumes
- `E2E-17` Before a match the controls screen lists each person (device, team, ring colour, keys); nothing renders while it shows; Esc or Let's play starts; a ring of a different colour under each person, none under CPUs
- `E2E-18` The frame rate shows with F and from the pause menu (not Options), and is remembered after a reload
- `E2E-19` Players differ in height; Body variety at zero makes them all the same
- `E2E-20` The server steps sideways holding the ball; one key drops and serves it
- `E2E-21` With reduced motion the title screen stays still
- `E2E-22` A singles match plays at the gym and the crowd cheers, without errors
- `E2E-23` On the beach whales show and the sun moves, without errors
- `E2E-24` The `/wailupe` and `/intel` links open there, and a singles match plays without errors
- `E2E-25` Without a link the title is at one of the locations, and setup starts with it
- `E2E-26` Doubles can be played at the beach, Wailupe and Jones Farm
- `E2E-28` The location can change in the middle of a match, which carries on
- `E2E-27` The title has a Credits screen with everyone and the version on it
- `E2E-29` Keys can't be changed; Player 2 can still pick the numpad
- `E2E-30` The janitor, the parakeets and the helicopter come by, without errors
- `E2E-31` A player's gender can be chosen: the name and figure follow
- `E2E-32` The next point can end the match, from the pause menu, with a person playing; the ending's camera moves even with Reduce motion
- `E2E-33` Halfway through a game everyone changes ends, with a window that says so; the names show again and the camera ends where it began
- `E2E-34` Each location suggests its own people, and picking one always brings new people
- `E2E-35` Every menu works with a controller alone: D-pad to move, left and right to change a list or slider, A selects, B goes back
- `E2E-36` Everything in Options is remembered after a reload
- `E2E-37` The person receiving is told so; the picture fills the window, unstretched, when its size changes
- `E2E-44` A computer has no touch controls, and is never asked to turn
- `E2E-49` Match setup: a box for each team, Start match in view and ready for Enter, and options folded away until they're wanted
- `E2E-50` How to play: sections closed at first, and the keys of the layout in use
- `E2E-51` Names before the first point have their team's colour beside them

### 2.11 Phones and tablets — `tests/e2e/mobile.spec.ts`

Each on an iPhone and an iPad (Safari's engine), and an Android phone and tablet (Chrome's), held sideways.

- `E2E-38` Doubles by touch: the stick moves you, and a shot button serves while you steer
- `E2E-39` Singles by touch; only one position can be you, and picking another changes places
- `E2E-40` Turned upright, the match pauses and asks to be turned back
- `E2E-41` Going to another app pauses the match and lets go of the stick
- `E2E-42` Everything fits: buttons in reach on every screen, nothing on top of anything
- `E2E-43` A match by touch goes all the way to the results, and a rematch
- `E2E-45` Real fingers, two at once: one steers while the other hits (Chrome only)
- `E2E-46` Safari offers the Home Screen steps at each visit, until told not to; Chrome never does
- `E2E-47` Opened from the Home Screen, the game says nothing about it
- `E2E-48` The frame rate is switched on and off from the pause menu
- `E2E-52` How to play explains touch, not keys, in sections that open with a tap

---

## 3. Manual QA Checklist (run before each release)

Record build/commit, browser, OS, keyboard model, date, tester.

### 3.1 Smoke

- [ ] Loads from the live URL in a fresh browser profile in under 5 s on home broadband
- [ ] No console errors; no 404s in the Network tab
- [ ] Title music/ambience starts only after first interaction

### 3.2 Gameplay feel

- [ ] Serve: all three serve types land where aimed; faults happen when aiming badly
- [ ] Serve: the ball sits in the free hand over the paddle, drops on the button and meets the paddle; stepping left and right before a serve or a return feels right
- [ ] Dink, drive, lob are visually and audibly distinct
- [ ] Aim with direction keys feels predictable on both ends of the court
- [ ] Timing grades feel fair; Perfect is achievable but not trivial
- [ ] Ball depth is readable (shadow visible on both venues and at all camera angles)
- [ ] Kitchen and two-bounce faults trigger correctly and the call text explains why
- [ ] CPU Easy is beatable by a novice; Hard is challenging for an experienced player
- [ ] Rallies of 10+ shots happen naturally at the kitchen

### 3.3 Rules spot checks (play these deliberately)

- [ ] Volley the serve return → fault shown
- [ ] Step in the kitchen and volley → fault
- [ ] Serve onto the kitchen line → "Short" fault
- [ ] Net-cord serve that lands in → play continues
- [ ] Doubles: verify a full game's score calls and server positions against a paper scoresheet
- [ ] 10–10 → game continues to win by 2

### 3.4 Two players / devices

- [ ] Both players moving diagonally + both swinging simultaneously: no dropped inputs (use the Key Test screen)
- [ ] Laptop keyboard default layout works
- [ ] Full-size keyboard numpad layout works (Num Lock on and off)
- [ ] Gamepad connects mid-match; disconnect pauses the match
- [ ] iPhone and iPad, in Safari: both thumbs reach everything, shots feel on time, nothing under the island or home bar, sound plays, no zooming or scrolling during play
- [ ] The Home Screen steps match what Safari shows, on the iPhone and the iPad
- [ ] The same from the Home Screen: no Safari bars, held sideways, and no steps shown
- [ ] iPhone and iPad: 60 FPS in doubles at every location (pause menu → Show frame rate)
- [ ] An Android phone and tablet, in Chrome: the same, and Full screen turns it sideways
- [ ] Arrow keys / Space never scroll the page
- [ ] Ctrl/Alt/Shift are never required

### 3.5 Visuals and animation

- [ ] Swings connect with the ball (no paddle 30 cm away from contact)
- [ ] No foot sliding during runs; no T-poses
- [ ] Sideways shuffles and backpedals look natural enough (hips turn, chest stays on the ball)
- [ ] Real Switch controllers over Bluetooth (Chrome/Edge): a Pro Controller, a Joy-Con pair and a single sideways Joy-Con each control one player; A/B work in menus; + / − pause
- [ ] Look picker: skin, hair and hair colour (Options) and gender (Match setup) show in the next match; team shirts stay clear
- [ ] Red/yellow vs blue/green shirts are easy to tell apart on both venues; the ring under each person is visible on both courts and never flickers
- [ ] Body variety: tall and short, broad and slim players look natural (no stretched arms, the paddle stays in the hand); at the top of the slider too
- [ ] Between points: CPUs stroll, wait, meet their partner or fetch the ball (walking, not jogging in slow motion); reactions vary (dance, fist pump, arms up; slump, head shake, look up)
- [ ] Hillside gym: the scoreboard is readable and right from both ends, green ducts, arched windows, louvre, blue panels, curtain and wood walls look like the photos, the curtain never hides the court from the side, no rafter shadows on the court
- [ ] Every crowd follows the ball, not all together, with nothing odd at the neck
- [ ] Gym crowd: small hand movements, arms up and applause after a rally of 8 or more hits
- [ ] Beach: sea on every side, slow clouds, sunrise and sunset, court easy to read at night, a whale every three to seven minutes; people under the umbrellas move a little and cheer; shadows are faint
- [ ] Wailupe: bird calls sound natural and not too loud, and so does the stream; the ridges, lawn, houses and sea look right from both ends
- [ ] Jones Farm: the scoreboard is readable from both ends; the blue court and ball are easy to see
- [ ] Rare sights: the janitor's mop, the helicopter and the parakeets look and sound right, and don't get in the way of play
- [ ] End of a match: dancing and crying look right in singles and doubles; the stats count up and are easy to read
- [ ] Background sounds stay in the background: gym (squeaks, a far-off dribble and rally), ocean waves, Jones Farm's birds, and a jet that matches what you see
- [ ] Location links work on the public site; Credits links open
- [ ] Title screen: the view slowly circles the court and never passes through anything
- [ ] Gym crowd sits on the bleachers (no one floating or sunk into a seat)
- [ ] Each venue: lighting, sky, shadows look right; no z-fighting on court lines
- [ ] Window resize and fullscreen keep the correct aspect; HUD stays readable at 1280×720 and 4K

### 3.6 Audio

- [ ] Each shot type has a distinct pop; bounce sounds differ by venue
- [ ] Recorded paddle hits sound like a pickleball pop (no hiss, clicks or second hit in the clip); dinks sound softer
- [ ] Volume sliders affect only their bus; mute persists after reload
- [ ] Score calls are correct and well timed (or disabled cleanly)
- [ ] No audio pile-up or clipping during fast exchanges

### 3.7 Menus and flow

- [ ] Every screen is reachable with keyboard only, and with gamepad only
- [ ] Rematch keeps settings; quit to menu fully resets the match
- [ ] Pause → options → back resumes correctly
- [ ] The controls screen before a match shows the right keys or buttons for each person (keyboard, Xbox pad, Switch controllers) and starts with Enter, A, or Esc
- [ ] Frame rate overlay (F, or the pause menu) reads sensibly on the public site and in `npm run dev`

### 3.8 Accessibility

- [ ] Team colors distinguishable in grayscale / colorblind simulation
- [ ] All calls have on-screen text
- [ ] Reduced-motion option disables camera shake and hit-stop

### 3.9 Compatibility matrix

| Browser          | Windows | macOS | Notes                                |
| ---------------- | ------- | ----- | ------------------------------------ |
| Chrome (latest)  | [ ]     | [ ]   | Primary                              |
| Edge (latest)    | [ ]     | —     |                                      |
| Firefox (latest) | [ ]     | [ ]   |                                      |
| Safari (latest)  | —       | [ ]   | Check Web Audio and Gamepad behavior |

---

## 4. Performance Budgets

- [ ] 60 FPS sustained on an integrated-GPU laptop at 1080p (gym and tropical), doubles, mid-rally
- [ ] Frame time p95 < 20 ms on that machine
- [ ] Initial download (JS + first venue) < 15 MB compressed; each extra venue < 10 MB
- [ ] JS bundle < 1 MB gzipped (excluding assets)
- [ ] No memory growth > 50 MB over 10 consecutive matches (no leaks on venue switch / rematch)

---

## 5. Regression Process for Updates

1. Every PR: CI must pass (lint, typecheck, unit, build, e2e).
2. Any change to `src/sim/rules.ts` or scoring: update or add a test ID here first, then change the code.
3. Any change to physics or shot constants: the soak checks average rally length, serve faults and difficulty; retune the game rather than moving its limits.json`).
4. Art changes: look at the changed places by eye, from every camera.
5. Before a tagged release: full manual checklist §3 plus performance §4.

---

## 6. Bug Report Template (GitHub Issue)

```
Title: [area] short description
Build/commit:            Live URL or local:
Browser/OS:              Input device:
Mode: singles/doubles    Slots: P1 human, P2 CPU-Med, ...
Venue:                   Seed (from pause menu → debug):
Steps to reproduce:
Expected:
Actual:
Screenshot/video:
```
