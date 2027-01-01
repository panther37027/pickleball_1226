# Changelog

## [Unreleased]

## v1.18.0 — 2027-01-01

### Added

- Happy New Year! On January 1, 2027 only, by each player's own clock, everyone wears a silly hat: players, spectators and the janitor. There's a striped cone, a 2027 sign, a spotted top hat and bobbles on springs. Bob wears his on top of his cap.

## v1.17.0 — 2026-12-27

### Added

- Spectators at every location turn their heads to follow the ball. Each does it in their own way: some are slower, some turn less, and now and then they glance somewhere else.

## v1.16.1 — 2026-12-27

### Changed

- Hillside gym: the blue pad on each end wall has the same sloping edges as the ones on the side walls.
- The doors in the end walls are further apart, just past the green air ducts. The janitor still uses them.

## v1.16.0 — 2026-12-27

### Added

- Games to 5 points.
- Spectators at the Hillside gym who hold their hands up have a phone in them.

### Changed

- How to play is rewritten: shorter, in sections that start closed, with touch controls on phones and tablets, and with what it left out (serving, changing ends, drifting toward the ball).
- Match setup has a red box and a blue box for the two teams. Scoring, points and games are folded into Match options, with a summary. Start match is always in view and ready for Enter, as is Let's play after it. Changing something no longer moves you back to the top.
- Players' shorts, or trousers, are in their team's colour, and so is the line beside their name before the first point.
- Hillside gym: the blue pad on each end wall is in the middle of the pale part.

### Fixed

- Children hold the ball at their chest to serve, not at their face, and hit it lower. They're no likelier to miss.

### Removed

- Games to 21 points.

## v1.15.0 — 2026-12-27

### Added

- In Safari on an iPhone or iPad, the game says how to add it to the Home Screen, where it opens without Safari's bars. Skip it for now, or for good with Don't show again; the steps stay on the title screen. It never shows once the game is opened from the Home Screen.

### Changed

- Show frame rate is in the pause menu, on every device, instead of Options. F still works on a computer.

### Fixed

- Hillside gym: the blue pad on each end wall is one piece, as in the photos. The gaps in it were a pixel wide from the court, and looked jagged.

## v1.14.0 — 2026-12-26

Phones and tablets.

### Added

- Touch controls on iPhones, iPads, and Android phones and tablets, held sideways. The left thumb moves and aims with a stick that appears where it lands; Dink, Drive and Lob buttons are under the right thumb. Singles and doubles, for one person with the computer in the other places. A paired keyboard or controller works too.
- Menus and on-screen text that fit a phone and keep clear of its island, notch and home bar. Match setup, Options and How to play leave out what's only for computers.
- Held upright, the game asks to be turned, and pauses. It also pauses when you go to another app or the screen locks.
- Full screen on Android, from the title screen or the pause menu. On an iPhone or iPad, Add to Home Screen opens the game without Safari's bars, with its own icon.

### Changed

- Dropdown lists in the menus look the same in every browser. Safari drew them pale, with our pale text on them.

### Tests

- Browser tests on four pretend devices: an iPhone and an iPad in Safari's engine, and an Android phone and tablet in Chrome's (E2E-38..43, E2E-45), and one that computers are left as they were (E2E-44). INP-16..20, SET-14..15, TXT-05.

## v1.13.2 — 2026-12-26

### Fixed

- Hillside gym: the lines between the louvre's silver slats look even, and no longer come and go as the camera moves. The slats are now a picture.

## v1.13.1 — 2026-12-26

### Changed

- Bob is a little less stout.

### Fixed

- Hillside gym: the curtain on the near side is no longer drawn in the side view. Specks along its edge showed as a dotted line down the floor.

## v1.13.0 — 2026-12-26

The Hillside gym, closer to the photos.

### Added

- Bob has a look of his own at the Hillside gym: the older man, a little shorter and stouter, with a light tan skin tone, a white shirt, a blue baseball cap, and shorts in his team's colour. Anyone there called Bob who is an older man gets it, people included.
- Blue sound panels along both side walls, and a blue and brown curtain pulled back and tied at each side, in line with the net. The bleachers have an aisle where it hangs.

### Changed

- The side hoops stand 2 m out from the walls, past the ends of the bleachers, with fan boards, nets and rings at the regulation 3.05 m, so there's room to play across the gym.
- The end windows have seven panes across under one shallow arch.
- The left air duct starts with a slanted end; the right one comes down from the roof and curves away into the wall.
- The vent high on the right is a closed silver louvre in a frame that stands out from the wall.

### Tidied

- A code quality audit; the game looks and plays exactly as before. `main.ts` and the character models were each a file doing many jobs, and are now several, as are the locations. Copies of small helpers became one, and unused code is gone.
- More tests, for code they couldn't reach before: TXT-01..04, CHR-15..16, INP-15, SND-07.

### Tests

- New tests for keys and controllers, every sound, loading models, running and missed swings, and how the computer players react and move up (PLY-01, PLY-03, INP-03..04, INP-10..14, AI-02..03, SND-02..06, AST-02..04), and in the browser for menus by controller, Options and resizing (E2E-35..37).
- The checks that no camera passes through scenery (VEN-03, VEN-12) had been skipping most of it since it was merged into big pieces. They now cover everything; nothing was in the way.
- Whole computer-against-computer games now run on every push, and the browser tests are shared between four machines.

## v1.12.2 — 2026-12-25

### Changed

- Every match starts in the chase camera, behind the first person playing. Matches between people used to start in the side view. C or the Camera button still changes it during a match.
- The match opens in that view at once, instead of gliding in from the title screen when the controls window is turned off.

### Removed

- The Camera choice in Options, which picked the starting view.

## v1.12.1 — 2026-12-25

Backhands.

### Changed

- Computer players, and the movement help, take a ball on the backhand when that saves about a metre of running. They used to run round to the forehand every time. About 1 hit in 5 between two computers is now a backhand (it was 1 in 25), fewer in doubles, where partners cover each side.
- Computers' backhands are a little less accurate, so they're about as strong as before. Playing ones that only hit forehands they won 48 to 52% of points, over 545 points or more each, except Medium in singles (45%). Medium rallies are as long as they were; Hard ones run longer in singles.
- Tests: AI-07.

## v1.12.0 — 2026-12-25

Real swings.

### Changed

- Forehands, backhands, slams and serves use the whole body: hips, then shoulders, then arm, with the paddle trailing until just before the hit. Knees bend for a low ball, there's a step to a wide one and a hop for a high one, and the free arm balances. Their shape and timing follow recordings of professional tennis players, made shorter for pickleball.
- Players turn and take the paddle back as the ball comes, and follow through after the hit.
- Each shot has its own size of swing, from a dink to a drive or slam; a lob finishes high.
- During a rally players face the net rather than always turning straight to the ball.
- Working out a player's pose no longer goes over every joint above it each time, so the fuller swings take no longer than the old ones.

### Fixed

- Backhands were almost never shown (1 hit in 281): players had already turned to face the ball when the side was chosen.
- The paddle meets the ball. It was typically about 1 m away at the hit.
- The paddle no longer stops at the hit, or jumps at the start and end of a swing.
- Tests: CHR-03 rewritten, STR-01..04.

## v1.11.0 — 2026-12-25

Smoother rallies. Everything looks the same.

### Changed

- All the players, with their hair, eyes, glasses and paddles, are drawn as one piece instead of up to 40. Every location has about half as many pieces to draw (Wailupe 74 to 37, the gym 53 to 30), and the game's side of drawing takes about half as long.
- Hills, trees and houses out of reach of shadows are lit at the corners of each triangle instead of at every pixel: 8% less work for the graphics chip at Wailupe.
- Working out a shot takes less than half the time, and a few seconds of play nobody sees are run while loading, so the first shots of a match don't hold up a frame (4.9 to 0.5 ms).
- Together, at Wailupe: about 111 to 132 frames a second with the screen's limit lifted, and 62 to 69 with the processor slowed to a battery's pace, where the slowest half second went from 51 to 64.

### Fixed

- Since v1.10.1 most adults' fingers were left stretched out: their hair has a skeleton of its own, and that stopped the fingers from being set.
- Glasses were five separate things to draw, for each player wearing them.
- Changing location left the last one's shadow picture in the graphics chip's memory, 16 MB or more each time.
- Tests: CHR-13..14 rewritten, VEN-22.

## v1.10.2 — 2026-12-25

Smooth edges all the time, on battery too.

### Changed

- Edges stay smooth however slow it gets. v1.10.1 left smoothing out first, which looked ragged. Instead the picture gets smaller in finer steps (10% at a time, never under 70%), which saves nearly as much. It now aims for 55 or more frames a second (was 51).
- The court's lines, and the basketball lines at Wailupe and Jones Farm, are solid right to the far end. They used to break into dashes.
- The smoothed picture is copied to the screen once instead of twice, about 3% less work a frame.
- Tests: RES-08 rewritten to match.

## v1.10.1 — 2026-12-25

Smoother on battery, in every location.

### Changed

- When play slows, the edges stop being smoothed first, and the picture is only made softer if that isn't enough. On a laptop's graphics chip smoothing was a third of every frame: on battery Wailupe goes from about 63 to 75-80 frames a second with the screen's limit lifted, still at full sharpness.
- It reacts in about half a second instead of two, undoes a better picture at once if it turns out too much, and waits longer before trying it.
- Edges are smoothed with two samples instead of four, which can hardly be told apart.
- About a quarter less work for the processor each frame. Players' fingers never moved, but were worked out every frame; now they're part of the hand. Dull scenery, clouds, the court's surface and paddles share materials, so there's less to draw.

### Fixed

- On a computer that limits the frame rate itself, as some laptops do on battery, the picture could get softer for nothing and then stop adapting for good.
- Tests: CHR-14, RES-08..09.

## v1.10.0 — 2026-12-25

Wailupe runs as fast as the beach, and every location is lighter, mostly for a laptop on battery.

### Added

- The frame rate box (F) has a graph of the last half minute, with faint lines at 60 and 30 fps and its highest and lowest rate beside it.

### Changed

- The frame rate box no longer shows the milliseconds per frame, the worst frame or the work time.
- Every location has 21 to 29% fewer pieces to draw. The court's lines, the clouds and the spectators are each drawn together, and eyes and brows are left out while the back of the head is to the camera. Players' hair no longer has a shadow of its own.
- Wailupe: about 20% more frames a second with the screen's limit lifted (72 to 87, Intel UHD 620, 1080p). Hills behind the camera are left out, there are 8 neighbours watching instead of 13, and the bushes by the houses have fewer leaves.

### Fixed

- Points shared between triangles were worked out again for each one, in all the scenery and spectators.
- Each player's skeleton was sent to the graphics chip three or four times a frame. Now it's once.
- The title screen's view could stay still for good: the computer's reduced-motion setting was copied on the first visit and kept, even after it changed. The game now follows the computer unless you set Reduce motion yourself. If you had turned it on in the game, turn it on again.
- Tests: PRF-02, CHR-13, VEN-21, SET-13.

## v1.9.0 — 2026-12-24

Lighter scenery, and smoother play on a busy or slower computer.

### Changed

- All four locations take less work to draw, and look nearly the same: on an Intel UHD 620, 13 to 42% less graphics time a frame and 28 to 43% fewer things to draw. Things that differ only in colour are drawn together, ground and scenery beyond the reach of shadows no longer look for any, and hidden parts are skipped.
- Wailupe: mountainsides that can't be seen from the court are left out, and the trees and shrubs have fewer, larger leaves. Jones Farm's far trees too.
- The picture stays sharp when the processor is what's slow, since softening it doesn't help then, and it never gets as soft as before (70% at the least, was 60%).

### Fixed

- A dropped frame when the ball was hit: working out a shot now takes a fifth to a third of the time.
- A soft shot at a high ball right by the net could go almost straight up. It's now hit down.
- Shaders were chosen again up to 20 times a frame, for players' shadows and for clouds.
- Tests: SHT-10..11, RES-07, VEN-20.

## v1.8.0 — 2026-12-24

Smoother play, measured on a laptop with Intel UHD 620 graphics.

### Added

- Automatic resolution: when the graphics chip can't keep up, the picture is drawn with fewer pixels until play is smooth, and sharpens again when there's room. Text and menus stay sharp. The frame rate box (F) shows the current resolution.

### Changed

- Loading holds the page up for about half as long: a location is built once instead of twice, and its materials are prepared in the background. Changing location in a match waits for them too, instead of freezing.
- Grass, sand, courts and other dull surfaces use a cheaper material that looks the same.
- Fewer things to draw: each paddle is one piece instead of five.

### Fixed

- The game slowed down the longer you played: the ring drawn where the ball bounces was never removed, one more thing to draw for every bounce of the match. They now fade in half a second, as intended.
- A small stutter on dinks, drops, lobs and serves: working out the ball's flight is about four times quicker, with exactly the same result.
- A pause as the end-of-match scene began.
- The net and the fences were prepared again twice in every frame.
- Tests: BAL-11, RND-08, RES-01..06.

## v1.7.4 — 2026-12-24

### Fixed

- The chase camera cut off the near end of the court after changing ends, and whenever your player came up to the net. It now stays far enough back.
- Narrow windows cut off the ends of the court in the side view. Every camera now widens its view when the court wouldn't fit.
- The hoops' metal arms showed through the front of the backboards at Wailupe and Jones Farm.
- Tests: RND-07, VEN-19.

## v1.7.3 — 2026-12-24

### Added

- The version number on the Credits screen.
- Tests: CRD-02.

### Changed

- Bob at Hillside Gymnasium is an older man.
- Picking a location, going back to the title and opening the game always suggest new people. Typed names and chosen genders last for the matches in between, and are no longer saved.

## v1.7.2 — 2026-12-24

### Changed

- Changing ends: the camera goes right round the court and back to where it started, so it stays at the same end for the whole match. With Reduce motion it doesn't move.
- Everyone walks, rather than jogs, to the other end, and the names show again beside the players before the next serve.
- Wailupe and Intel Jones Farm always start with their own people, in a new random line-up each time you pick them. Names and genders chosen at the gym or the beach no longer carry over to them, and changes made there last until you pick a location again.

## v1.7.1 — 2026-12-24

### Added

- The model pack's painted faces: lips, cheeks and shading, in every skin tone (fainter on children).
- `npm run assets -- bodies` rebuilds only the character bodies.
- Tests: CHR-12.

### Changed

- The boy's and girl's heads are plain scaled-down adult heads, without the enlarged eyes and small jaw.

## v1.7.0 — 2026-12-24

### Added

- Children and older people as players: pick man, woman, boy, girl, older man or older woman for each position in Match setup. Age only changes looks: everyone runs and reaches the same. The crowds have a mix of ages too.
- Teams change ends when one of them first gets halfway (6 of 11, 8 of 15, 11 of 21). A "Switching sides" window shows while everyone walks round the net, and between the games of a best of 3.
- Intel Jones Farm's own players: Brian, Dan, Prathamesh and Joe, in a random order.
- Wailupe's own players: a random four of sixteen regulars, children and older people among them.
- At Wailupe, neighbours in Hawaiian shirts sit cross-legged on the grass and cheer long rallies.
- Tests: SCR-11 (rewritten), GAME-13, RND-06, NAM-06..07, AGE-01, CHR-11, VEN-18, E2E-33..34.

### Fixed

- Black patches on every player's face, under the nose and round the eyes, and eyebrows that ignored the hair colour.

## v1.6.2 — 2026-12-24

### Changed

- Match setup starts on doubles.
- Fewer, gentler tears at the end of a match, and a much smaller puddle.
- Lighter skin for the players, each with a different tan.
- Options has six skin tones, from fair to dark brown. The crowd is more varied too.
- Tests: CHR-10.

### Fixed

- The Skin option did nothing: the models' "light" and "dark" files have the same skin.

## v1.6.1 — 2026-12-24

### Added

- Pause menu: "End the match after the next point". Whoever is ahead then wins; if that point makes it level, its scorer wins.
- Tests: SCR-12, E2E-32.

### Fixed

- The end-of-match scene stood still with Reduce motion on. It now always plays, with a slower camera when Reduce motion is on.
- An error while drawing one frame could freeze the picture for good.

## v1.6.0 — 2026-12-24

### Added

- The end of a match is a scene: the winners dance, the losers sit or lie down and cry, and the camera circles them. Beside it, the result and stats that count up: points, rallies, shots by kind, perfect timing, fastest shot, longest rally and time played.
- Doubles at every location.
- A scoreboard at both ends of every location: carved driftwood between surfboards at the beach, a painted park sign at Wailupe.
- Every player has a name and a gender, random to start with and both can be changed in Match setup. The names show beside the players before the first point, and on the results. At Hillside Gymnasium one computer player is Bob unless you change him.
- Rare sights, every five to ten minutes: a janitor with a dust mop in the gym, a low helicopter at Jones Farm, and a flock of parakeets at Wailupe.
- Wailupe: a stream beside the road, seen and heard, and Hawaiian plantation houses with lānai, surfboards, hibiscus and a canoe, behind a lava-rock wall.
- Jones Farm: players on the benches and at the picnic table, working on laptops. They cheer long rallies.
- Tests: STA-01..02, END-01..04, NAM-01..05, SET-12, VEN-14..17, E2E-29..31.

### Changed

- Jones Farm's volleyball net is turned to run across its court.
- The figure (male or female) is chosen in Match setup instead of Options.

### Removed

- Changing the keys. Player 2 can still pick the laptop or numpad layout, and the key test is still there.

## v1.5.0 — 2026-12-23

### Added

- Two new singles courts:
  - Wailupe Valley, Oʻahu: a neighbourhood court on the lawn between the valley's real ridges, with native Hawaiian bird calls (ʻelepaio, ʻapapane, ʻamakihi and kōlea).
  - Intel Jones Farm, Oregon: a blue court between white campus buildings and maples, with a live scoreboard at each end, Oregon bird calls, and now and then a jet from the airport next door.
- Links to a location: add `/gym`, `/tropical`, `/wailupe` or `/jones-farm` to the address (or `?location=gym`).
- Credits on the title screen.
- Fuller background sounds, kept quiet: a far-off dribble, rally and whistle in the gym, and waves rolling in at the beach.
- Tests: LOC-01..03, SET-11, SND-01, CRD-01, VEN-11..13, E2E-24..28.

### Changed

- Without a link, the title screen shows a random location, which is also the first choice in Match setup.
- Picking doubles at a singles-only court moves the match to the gym, and picking such a court switches to singles.
- The credits moved from How to play to their own screen.

## v1.4.0 — 2026-12-23

### Added

- A drop serve: the server holds the ball over the paddle in the free hand, and a shot button lets it drop and hits it.
- The receiver can step left and right before the serve, as the server can. CPUs do too.
- A live scoreboard in the gym, under the windows at each end: HILLSIDE GYMNASIUM, both scores, and a dot by the serving team.
- The title screen's background slowly circles the court (it stays still with Reduce motion on).
- The gym crowd shifts its hands and looks around, and cheers with its arms up after rallies of 8 or more hits.
- The beach has a real ocean on every side with surf along the sand, slowly drifting clouds, and a sun that rises and sets. Once in a while a whale breaches or shows its tail.
- A few people watch from beach chairs under umbrellas, and cheer long rallies too.
- Tests: GAME-11..12, CHR-08..09, RND-05, VEN-05..10, E2E-20..23.

### Fixed

- The serving player's torso no longer spins round while they step from side to side.

### Changed

- The beach's round bushes are now yuccas, the tiki hut is gone, and shadows there are fainter.
- The gym is now Hillside Gymnasium, after photos of the real one: dark wood walls over white, a pitched timber roof with bell lamps, high windows, big green air ducts, blue wall pads and side hoops. The floor, court and lines are unchanged.
- The end hoops and the orange banner made way for the scoreboard; the bleachers are three rows, closer to the court.
- The server stands a little further behind the baseline.
- On wide screens the serve prompt sits at the very top, clear of the scoreboard.

### Added

- MIT licence for the code. Third-party models and sounds keep their own licences (`ASSETS.md`).

### Changed

- Docs match the code again: release steps, test IDs and where each test lives, "as built" notes for v1.2–v1.3.

### Removed

- The unused `stats.js` development dependency.

## v1.3.0 — 2026-12-20

### Added

- Frame rate on screen, in the public game and in local builds: Options → "Show frame rate", or F during a match. Shows fps, frame time, the worst frame, the game's own work per frame, draw calls and triangles.
- A coloured ring under each person (white, pink, cyan, lavender, in player order), so everyone can find themselves. CPUs have none.
- Body variety: players' heights and builds differ a little each match. Options → "Body variety" sets how much (all the way left = everyone the same). Only looks change: everyone reaches and runs the same.
- A controls screen before each match: each person's keyboard keys or controller buttons, team and ring colour. "Let's play", Enter, A or Esc starts; it can be turned off there or in Options.
- Between points the CPUs no longer all trot back in step: each one waits a moment, then stands, wanders, meets its partner, steps toward the ball or heads back, at a walk. Reactions to a point vary too: a dance, a fist pump or both arms up; a slump, a shake of the head or a look up at the sky.
- Tests: AI-06, CHR-06..07, PRF-01, SET-09..10, E2E-17..19.

### Changed

- Teams are red/yellow vs blue/green (were orange vs purple). Setup names the positions "Red", "Blue" (singles) or by team and shirt colour (doubles).
- Slow movement uses a walk animation instead of a slowed-down jog.
- The dev-only stats.js meter is replaced by the new frame-rate overlay.

## v1.2.1 — 2026-12-19

### Fixed

- Pressing Start / + on a controller could pause and immediately un-pause the game: the match and the pause menu each read the button separately. They now share one record of presses, so each press is used once. E2E-16 now also checks the game stays paused while + is held, and that a second press resumes.

## v1.2.0 — 2026-12-19

### Added

- Real-shaped paddles: a stretched rectangle with rounded corners (about 16 × 7.5 in), edge guard, neck and wrapped handle, on every player.
- Nintendo Switch controllers for up to four players: Pro Controller, a Joy-Con pair (one player) or a single Joy-Con held sideways. Prompts show B / Y / X; menus use A to select and B to go back from any controller; + or − pauses.
- Match setup lists the connected controllers by name, and warns when a picked gamepad isn't connected yet.
- How to play: pairing Switch controllers over Bluetooth.
- Tests: INP-08..09, CHR-05, E2E-16.

### Changed

- Gamepads: the right face button also hits a drive (Switch A), and Back/− pauses as well as Start/+.

## v1.1.0 — 2026-12-19

Real character models, a real crowd and real paddle sounds.

### Added

- Players are Quaternius character models with animation: ready stance, jog, sprint, sideways shuffles and backpedals, a little dance after winning a point. Team colours are painted onto their clothes.
- Player looks in Options: figure, skin, hair and hair colour for player 1 and player 2.
- The gym crowd is seated people instead of capsules; the beach has Quaternius palms, bushes, plants and rocks.
- Recorded paddle hits (four takes, never the same twice running) and a softer tap for dinks and drops.
- Credits in How to play.
- `npm run assets` builds the game's model and sound files from the original downloads.
- Tests: CHR-03..04, SET-08, VEN-04 (now automated), AST-01, E2E-14..15; VEN-03 also checks the beach models.

### Changed

- Everything that loads from a file falls back to the built-in shapes and generated sounds if it can't load.
- JavaScript is ~205 KB gzipped (glTF loader added); models and sounds add ~1.4 MB.

### Removed

- Howler.js (unused).

## v1.0.0 — 2026-12-19

The first full release: singles and doubles, any mix of people and CPUs, two venues.

### Added

- Venue ambience: gym room tone, crowd murmur and sneaker squeaks; beach waves, breeze and birds. Gym reverb. Applause after long rallies in the gym. Background-sound volume in Options.
- Smash effects: a brief slow-motion moment and a small camera nudge (off with Reduce motion).
- A ring where the ball bounces.
- `docs/RELEASE.md`: how to tag a release and put the game on itch.io.

### Changed

- Static scenery is merged by material (beach venue: 346 → 196 draw calls); materials are shared; players are freed between matches.

## Phases 7–8 — characters and venues

### Added

- Low-poly players built in code: jointed arms and legs, hair styles, paddle in hand; run cycle, ready crouch, forehand / backhand / overhead swings, serve, celebrate and slump after rallies.
- Gymnasium: wooden floor, bleachers with spectators, backboards, ceiling lights, banner; wooden bounce sound.
- Tropical resort: sunset sky, sand, palms, moving sea, tiki bar, umbrellas.
- Venue choice in match setup.
- Tests: VEN-01..03, CHR-01..02, E2E-13.

### Changed

- Capsule placeholders replaced by the new characters.

## Phases 6 + 10 — doubles, two players, gamepads, menus

### Added

- Menus: title, match setup, pause, results, options, key test and how to play. Keyboard (Tab / arrows / Enter / Esc) and gamepad (D-pad, A select, B back) navigation.
- Match setup: singles or doubles; every position can be Player 1 (keyboard), Player 2 (keyboard), Gamepad 1–4 or a CPU (Easy / Medium / Hard); side-out or rally scoring; games to 11 / 15 / 21; 1 game or best of 3; venue choice.
- Two players on one keyboard (P1: W A S D + V B N; P2: arrows + K L ; by default, or arrows + numpad 1 2 3).
- Gamepads: left stick or D-pad to move, A dink, X drive, Y lob, Start to pause.
- When people play on both teams, the side (broadcast) camera is used so both read the screen the same way.
- Options: rebind any key (saved in this browser), Player 2 layout, key test for keyboard ghosting, volume, mute, spoken score calls, movement assist, landing marker, default camera, reduced motion.
- Spoken score calls before each serve (browser speech; the score is always on screen too).
- Results screen with Rematch and Change setup.
- Tests: SET-01..07, E2E-02..08, E2E-10, E2E-12.

### Changed

- The page opens on the title screen over a still frame and only renders during a match (saves power everywhere, not just in previews).

## v0.1.0 — MVP (Phases 4–5)

### Added

- Playable game: you (Orange, keyboard) vs a CPU in singles to 11 with full rules.
  - W A S D to move, V dink/drop, B drive/speed-up/smash, N lob; hold a direction while you hit to aim.
  - Serve with the same keys: V soft, B deep, N lob.
  - Swing timing matters: perfect / good / early (pulls cross-court) / late (pushes down the line).
  - Contact happens at the ball's closest point; a ball that hits a player who isn't swinging is a fault.
  - Movement assist (on by default, M toggles) and slightly longer reach for humans.
  - R for a rematch when the game ends.
- CPU opponent (`src/sim/ai.ts`) with Easy / Medium / Hard: reaction delay, running speed, swing timing, accuracy and aggression; obeys the two-bounce rule and stays out of the kitchen on volleys; doubles partners split the court and don't both go for one ball.
- Synthesized sound effects (no audio files): paddle pop by shot strength, bounce, net, whiff, point chime.
- On-screen prompts for serving and the two-bounce rule.
- `npm run soak`: long CPU-vs-CPU checks (SOK, AI-01, AI-05).
- Tests: GAME-01..10, INP-01..07, E2E-03 (serve), E2E-11 (audio).

### Changed

- Dink and drop arcs raised a little (fewer nets).
- The Phase 1–3 auto-rally demo is replaced by the real game.

## Phase 3 — 2026-12-18

### Added

- Phase 3 rendering: code split into `src/render/` (scene, ball view, players, camera math).
- Players carry paddles, face the ball and swing forehand or backhand on each shot.
- Fading ball trail behind the ball.
- Three camera views with smooth, frame-rate-independent easing: Chase (default), Broadcast (side view for head-to-head play) and Overview. Switch with the Camera button or the C key.
- FPS meter in dev builds and on the preview page.
- Tests: RND-01..04, E2E-05.

## Phase 2 — 2026-12-18

### Added

- Phase 2 rules engine (`src/sim/rules.ts`): serve calls, two-bounce rule, kitchen volleys and momentum, out / net / double-bounce / body-hit / hit-twice / wrong-server faults; side-out scoring for singles and doubles (0-0-2 start, server #1/#2, court switching), rally scoring option, games to 11/15/21 win by 2, best-of-3/5 with end switches.
- Auto-play demo now plays real singles games to 11 and shows the score call.
- Tests: RUL-01..17, SCR-01..11, DEMO-03.

- Play/Pause button (and the P key). Pausing stops the render loop, so an idle page uses almost no power; drawing also stops while the tab is hidden.
- `npm run preview:page`: builds a self-contained preview (starts paused, Tuning panel, branch @ commit in the HUD) for the claude.ai preview page.
- `CLAUDE.md`: project notes for Claude, including the preview-page routine after every update.
- E2E-04: pause stops rendering, play restarts it.

### Changed

- Ball drawn 1.8× larger for readability (physics still uses the regulation 74 mm ball).
- Demo players take the ball near the top of its bounce instead of letting it drop low.

## Phase 1 — 2026-12-18

- Ball physics: RK4 flight with drag and topspin, calibrated bounce (78 in drop → ~32 in), net and net-cord collisions, landing predictor.
- Court zone rules: in/out, kitchen, diagonal service courts, serve calls (short/long/wide/wrong court).
- Shot solver for dink, drop, drive, speed-up, lob, smash and three serves; aiming; timing-based error model.
- Auto-rally demo with placeholder players, ball shadow and landing marker; tuning sliders in dev builds.
- Tests: CRT-01..07, BAL-01..10, SHT-01..07, SHT-09, DEMO-01..02, E2E-03.

## Phase 0 — 2026-12-18

- Project setup: Vite + TypeScript + Three.js, ESLint (sim purity rule), Prettier, Vitest, Playwright.
- GitHub Actions: CI (lint, typecheck, unit, build, e2e) and GitHub Pages deploy.
- Greybox scene: regulation court, sagging net, placeholder ball.
- Seeded RNG and court geometry with tests.
