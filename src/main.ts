import './ui/ui.css';
import * as THREE from 'three';
import { Sfx } from './audio/sfx';
import { type Binding, P1_KEYS, screenToCourt } from './input/bindings';
import { PadMenu } from './input/padMenu';
import { primeSpeech, speakScore } from './audio/scoreCall';
import { cssColor } from './render/color';
import './testHook';
import { type DeviceId, InputDevices } from './input/devices';
import { isTouchDevice } from './input/touch';
import { BallView } from './render/ballView';
import {
  CAMERA_LABELS,
  CAMERA_MODES,
  type CameraMode,
  type CameraPose,
  cameraTarget,
  finaleCamera,
  fitCourt,
  orbitPose,
  smoothPose,
  switchCamera,
} from './render/cameraMath';
import { assetBase, getAssets, loadAssets } from './render/assets';
import { Character, HAIR_COLORS, type PlayerView, SKIN_TONES } from './render/character';
import { crowdMotion } from './render/crowd';
import { buildFigure } from './render/figure';
import { CELEBRATE_STYLES, ModelCharacter } from './render/modelCharacter';
import { hatToday } from './render/partyHats';
import { type FinalePart, Tears, castFinale, finaleAt, finalePose } from './render/finale';
import { watched } from './render/spectators';
import { applyBodyShape, bodyShape, disposeRing, makeRing, ringColor } from './render/playerMarks';
import { createScene } from './render/scene';
import { AdaptiveResolution, sharpest } from './render/resolution';
import { SmoothPicture } from './render/smoothing';
import { Squad } from './render/squad';
import { strokePlans } from './render/strokePlan';
import { CPU_SKINS } from './render/skin';
import { type VenueHandle, emptyVenue, loadVenue } from './render/venues';
import { rehearse } from './sim/rehearse';
import { HALF_WIDTH, type Side, sideSign as facing } from './sim/court';
import { type Actions, Game } from './sim/game';
import { DEFAULT_PHYSICS, SIM_DT } from './sim/physics';
import { MatchStats } from './sim/stats';
import { createRng } from './sim/rng';
import type { TeamId } from './sim/rules';
import { type Vec3, lerp } from './sim/vec';
import { PerfOverlay } from './ui/perf';
import { serveHeight, modelLook } from './ui/looks';
import {
  type Controls,
  type MatchInfo,
  hudText,
  humanIds,
  promptText,
  readyInfo,
  resultsInfo,
  shirtOf,
  teamColorOf,
} from './ui/matchText';
import { homeScreenDevice } from './ui/homeScreen';
import { NameTags } from './ui/nameTags';
import { TouchControls } from './ui/touchControls';
import { Menus } from './ui/screens';
import { locationFromUrl, nextLocation, randomLocation } from './ui/location';
import { isBob, type Chosen, type Person, lookIndex, personAt, suggest } from './ui/names';
import { loadSettings, p2KeysFor, saveSettings } from './ui/settings';
import {
  type GameSetup,
  type SetupChoices,
  TEAM_COLORS,
  TEAM_NAMES,
  buildGameSetup,
  firstSetup,
} from './ui/setup';

const $ = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
};
const hud = $('hud');
const promptEl = $('prompt');
/** A phone or tablet: one person, playing by touch, with it held sideways. */
const touch = isTouchDevice({
  coarse: window.matchMedia('(pointer: coarse)').matches,
  touchPoints: navigator.maxTouchPoints,
  userAgent: navigator.userAgent,
});
document.body.classList.toggle('touch', touch);
const { renderer, scene, camera } = createScene($('app'));
const sharpestNow = () => sharpest(window.devicePixelRatio, window.innerWidth, window.innerHeight);
const resolution = new AdaptiveResolution(sharpestNow());
const picture = new SmoothPicture(renderer);
renderer.setPixelRatio(resolution.ratio);
const perf = new PerfOverlay(document.body);

// ---------- Settings, input, sound ----------
const settings = loadSettings();
/** Someone's keys: player 1's never change, player 2 has two layouts to pick from. */
const keysOf = (dev: DeviceId): Readonly<Binding> =>
  dev === 'kb1' ? P1_KEYS : p2KeysFor(settings.p2Layout);
const devices = new InputDevices({ ...P1_KEYS }, { ...keysOf('kb2') });
const touchControls = touch ? new TouchControls(document.body, devices.touch) : null;
const sfx = new Sfx();
const applySettings = () => {
  devices.kb2 = { ...keysOf('kb2') };
  sfx.volume = settings.volume;
  sfx.ambienceVolume = settings.ambienceVolume;
  sfx.muted = settings.muted;
  sfx.refreshLevels();
  game.setMovementAssist(settings.movementAssist);
  if (perf.visible !== settings.showPerf) perf.setVisible(settings.showPerf);
};

// ---------- Game ----------
const params = { ...DEFAULT_PHYSICS };
/** The link's location (…/gym), or a random one: behind the title, and first in Match setup. */
const firstVenue = locationFromUrl(window.location) ?? randomLocation(Math.random());
let choices: SetupChoices = { ...firstSetup(touch), venue: firstVenue };
let setup: GameSetup = buildGameSetup(choices);
let seed = 1226;
const makeGame = () =>
  new Game({
    seed,
    physics: params,
    slots: setup.slots,
    match: setup.match,
    movementAssist: settings.movementAssist,
  });
let game = makeGame();
let stats = new MatchStats();
/** The players suggested for the next match, and what's been changed since. Never saved. */
let suggestions = suggest(Math.random);
const chosen: { names: string[]; genders: Chosen['genders'][number][] } = {
  names: ['', '', '', ''],
  genders: ['', '', '', ''],
};
/** A location was picked, or it's back to the title: new people, and nothing anyone typed before. */
function meetPeople(): void {
  chosen.names.fill('');
  chosen.genders.fill('');
  suggestions = suggest(Math.random);
}
const personFor = (c: SetupChoices, i: number) => personAt(c, chosen, suggestions, i);
/** Who's in this match, by player. */
let people: Person[] = [];
const takePeople = () => {
  people = game.players.map((p) => personFor(choices, p.id));
  game.setServeHeights(people.map((p) => serveHeight(p.kind)));
};
takePeople();
/** Nothing at first: the location is built once, when the models have loaded (or can't be). */
let venue: VenueHandle = emptyVenue(setup.venue);
let venueBuilt = false;
/** The graphics driver is still preparing new materials: hold the last picture until it's done. */
let warming = false;
let warmUps = 0;
/**
 * Prepare whatever has just been added to the scene without freezing the page: drawing it straight
 * away would wait for every shader, seconds on some computers.
 */
function warmUp(): void {
  const mine = ++warmUps;
  warming = true;
  const done = () => {
    if (mine !== warmUps || !warming) return;
    warming = false;
    lastMs = null;
    resolution.pause();
    if (!looping) draw(0, 0);
  };
  renderer.compileAsync(scene, camera).then(done, done);
  window.setTimeout(done, 5000); // whatever happens, don't leave a frozen picture
}
/** Put a location on screen, in place of the one that's there. */
function showVenue(id: VenueHandle['id']): void {
  venue = loadVenue(scene, id, venue, getAssets());
  venueBuilt = true;
  connectVenue();
}
/** Sounds that go with something passing by. */
function connectVenue(): void {
  if (venue.jets) venue.jets.onStart = (seconds, direction) => sfx.jet(seconds, direction);
  const rare = venue.rare;
  if (rare) rare.onStart = (seconds, direction) => sfx.passing(rare.name, seconds, direction);
}
connectVenue();
const ballView = new BallView(params.ballRadius);
scene.add(ballView.root);
let playerViews: PlayerView[] = [];
/** How each player's swing should look, from what's going on in the game. */
let plans = strokePlans(game);
const faceAt: Vec3 = { x: 0, y: 0, z: 0 };
let squad: Squad | null = null;
/** The coloured ring under each person (null for CPUs). */
let rings: (THREE.Mesh | null)[] = [];

/** CPUs each have a different tan; who gets which changes from visit to visit. */
const firstSkin = Math.floor(Math.random() * CPU_SKINS);

function buildPlayers(): void {
  for (const v of playerViews) {
    scene.remove(v.root);
    v.dispose();
  }
  for (const r of rings) {
    if (!r) continue;
    scene.remove(r);
    disposeRing(r);
  }
  // A ring under each person, a different colour for each.
  const humans = humanIds(setup);
  rings = game.players.map((p) => {
    const n = humans.indexOf(p.id);
    if (n < 0) return null;
    const r = makeRing(ringColor(n));
    scene.add(r);
    return r;
  });
  plans = strokePlans(game);
  const assets = getAssets();
  // Heights and builds vary from player to player (the same for a given match seed).
  const shapeRng = createRng(seed * 7919 + 17);
  playerViews = game.players.map((p) => {
    const view = makePlayerView(p.id, assets);
    const shape = bodyShape(shapeRng, settings.bodyVariety);
    // Bob is always the same size.
    if (!isBob(venue.id, people[p.id]!)) applyBodyShape(view.root, shape);
    scene.add(view.root);
    return view;
  });
  // With the models loaded, all of them are drawn as one.
  if (squad) scene.remove(squad.mesh);
  squad?.dispose();
  const members = playerViews.filter((v) => v instanceof ModelCharacter);
  squad = members.length ? new Squad(members) : null;
  if (squad) scene.add(squad.mesh);
}

function makePlayerView(id: number, assets: ReturnType<typeof getAssets>): PlayerView {
  const p = game.players[id]!;
  const human = lookIndex(choices, id);
  const look = modelLook({
    id,
    kind: people[id]!.kind,
    shirt: shirtOf(game, id),
    team: teamColorOf(game, id),
    picked: human === null ? null : settings.looks[human]!,
    firstSkin,
    bob: isBob(venue.id, people[id]!),
  });
  look.partyHat = hatToday(id);
  const fig = assets ? buildFigure(assets, look) : null;
  if (assets && fig) return new ModelCharacter(assets, fig);
  return new Character({
    shirt: shirtOf(game, id),
    shorts: teamColorOf(game, id),
    skin: SKIN_TONES[(p.id * 3 + 1) % SKIN_TONES.length]!,
    hair: HAIR_COLORS[(p.id * 2 + p.team) % HAIR_COLORS.length]!,
    shoes: 0xf2f2f2,
    style: ((p.id + p.team) % 3) as 0 | 1 | 2,
  });
}
buildPlayers();

// ---------- Fixed-step simulation, interpolated rendering ----------
const BUILD_LABEL: string = import.meta.env.VITE_BUILD_LABEL ?? '';
const sim = { timeScale: 1, paused: true };

interface Frame {
  ball: Vec3;
  players: Vec3[];
}
const capture = (): Frame => ({
  ball: { ...game.ball.p },
  players: game.players.map((p) => ({ ...p.pos })),
});
let prev = capture();
let curr = prev;

/** The human the chase camera follows (the first one), or player 0 when only CPUs play. */
const focusId = () => humanIds(setup)[0] ?? 0;

function startMatch(next: SetupChoices): void {
  choices = next;
  setup = buildGameSetup(choices);
  if (!venueBuilt || setup.venue !== venue.id) showVenue(setup.venue);
  seed++;
  attract = false;
  endFinale();
  game = makeGame();
  stats = new MatchStats();
  takePeople();
  cameraEnd = game.sideOf(focusId());
  buildPlayers();
  tears?.dispose();
  tears = new Tears(game.players.length / 2);
  tears.group.visible = false;
  scene.add(tears.group);
  warmUp();
  prev = capture();
  curr = prev;
  resultsShown = false;
  lastPhase = '';
  rallyShots = 0;
  setCamera('chase');
  draw(0, 0); // straight there, not gliding in from the title or the last match's ending
  if (settings.controlsPopup && humanIds(setup).length) {
    // Who plays with which keys or buttons, over a still frame of the court.
    setPaused(true);
    menus.showReady(readyInfo(matchInfo(), controls, devices.padInfo()));
  } else {
    menus.hide();
    setPaused(false);
  }
}

const matchInfo = (): MatchInfo => ({ game, setup, people });
const controls: Controls = { keysOf, padKind: (dev) => devices.kindOf(dev) };

function humanActions(): (Actions | undefined)[] {
  const out: (Actions | undefined)[] = [];
  // Movement is screen-relative: "up" is away from the camera, whoever is pressing it.
  const camSide = cameraEnd;
  for (const [id, dev] of Object.entries(setup.humanDevices)) {
    if (!dev) continue;
    const s = devices.read(dev);
    out[Number(id)] = {
      move: screenToCourt(cameraMode, s.stick.x, s.stick.y, camSide),
      dink: s.dink,
      drive: s.drive,
      lob: s.lob,
    };
  }
  return out;
}

// ---------- Camera ----------
/** Every match starts in chase; C or the button changes it for that match. */
let cameraMode: CameraMode = 'chase';
/** Before the first match and after quitting one: the title screen's view, circling the court. */
let attract = true;
/** Seconds the title view has been moving. */
let orbitT = 0;
/** The end of a match: everyone's part in it, the tears, and seconds since it began. */
let finale: { t: number; parts: FinalePart[]; tears: Tears; from: number } | null = null;
/** The tears for this match, hidden till the end: making them then would hold up the picture. */
let tears: Tears | null = null;
/** The end the camera sits at: where the first person started. It stays there when ends change. */
let cameraEnd: Side = 'near';
const camInputs = (f: Frame) => ({
  focus: f.players[focusId()] ?? f.players[0]!,
  ball: f.ball,
  side: cameraEnd,
});
let pose: CameraPose = cameraTarget(cameraMode, camInputs(curr));
const applyPose = () => {
  camera.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
  camera.lookAt(pose.look.x, pose.look.y, pose.look.z);
  if (Math.abs(camera.fov - pose.fov) > 1e-3) {
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
  }
};
applyPose();

// ---------- Sound ----------
const panFor = (x: number) => Math.max(-1, Math.min(1, x / (HALF_WIDTH + 1)));
/** Paddle hits in the current rally (for applause after long ones). */
let rallyShots = 0;
/** A rally with this many hits gets applause, and a cheer from the crowd. */
const LONG_RALLY = 8;
/** Brief slow-motion and camera nudge after a smash (off with reduced motion). */
let hitStopUntil = 0;
let shakeUntil = 0;
function playSounds(): void {
  for (const e of game.events) {
    if (e.type === 'paddle') {
      sfx.paddle(
        Math.min(1, e.speed / 20),
        panFor(game.ball.p.x),
        e.shot === 'dink' || e.shot === 'drop',
      );
      rallyShots++;
      if (e.shot === 'smash' && !settings.reducedMotion) {
        hitStopUntil = performance.now() + 90;
        shakeUntil = performance.now() + 260;
      }
    } else if (e.type === 'bounce') {
      sfx.bounce(venue.surface, 0.6, panFor(e.at.x));
      ballView.bounceMark(e.at.x, e.at.z, performance.now() / 1000);
    } else if (e.type === 'net') sfx.net(panFor(game.ball.p.x));
    else if (e.type === 'whiff' && game.players[e.player]?.human) sfx.whiff();
    else if (e.type === 'rule' && e.event.type === 'fault') {
      const humans = humanIds(setup);
      const myTeam = humans.length ? game.players[humans[0]!]!.team : 0;
      sfx.point(e.event.team !== myTeam);
      const faultTeam = e.event.team;
      // Everyone reacts a little differently: a random reaction, a moment apart.
      game.players.forEach((p, i) =>
        playerViews[i]?.celebrate(
          p.team !== faultTeam,
          game.t + Math.random() * 0.3,
          Math.floor(Math.random() * CELEBRATE_STYLES),
        ),
      );
      if (rallyShots >= LONG_RALLY) {
        venue.cheer?.();
        if (venue.ambience === 'gym') sfx.applause(); // a full crowd's worth
      }
      rallyShots = 0;
    }
  }
}

// ---------- HUD ----------
let lastHud = '';
let lastPrompt = '';
let lastPhase = '';
let resultsShown = false;
let overSince = 0;

function updateHud(): void {
  const text = (BUILD_LABEL && `${BUILD_LABEL}\n`) + hudText(matchInfo());
  if (text !== lastHud) {
    hud.innerText = text;
    lastHud = text;
  }
  const p = promptText(matchInfo(), controls);
  if (p !== lastPrompt) {
    promptEl.textContent = p;
    promptEl.hidden = !p;
    lastPrompt = p;
  }
}

/** The names stay at least this long, seconds, even if the first serve comes at once. */
const NAME_TIME = 3.5;
const nameTags = new NameTags(document.body);
/** Before the first point, and again once ends have changed: each player's name beside them. */
function updateNames(feet: Vec3[]): void {
  const show =
    !attract &&
    !finale &&
    game.phase !== 'over' &&
    (stats.rallies === 0
      ? game.phase === 'preServe' || game.t < NAME_TIME
      : game.freshEnds && (game.switchProgress ?? 1) === 1);
  nameTags.update(
    show
      ? game.players.map(({ id }) => ({
          name: people[id]!.name,
          color: cssColor(teamColorOf(game, id)),
          feet: feet[id]!,
        }))
      : null,
    camera,
  );
}

/** With Reduce motion the camera still goes round at the end, at this fraction of its speed. */
const FINALE_SLOW = 0.35;
/** Winners off to dance, losers down to cry, the camera round them all. */
function startFinale(): void {
  const winner = game.match.state.winner ?? 0;
  const parts = castFinale(
    game.players.map((p) => ({
      pos: p.pos,
      won: p.team === winner,
      end: facing(game.sideOf(p.id)),
    })),
    seed,
  );
  tears ??= new Tears(parts.filter((p) => p.mood !== 'dance').length);
  tears.group.visible = true;
  finale = {
    t: 0,
    parts,
    tears,
    from: Math.atan2(pose.pos.x, pose.pos.z),
  };
  scene.add(tears.group);
}
function endFinale(): void {
  if (!finale) return;
  finale.tears.dispose();
  tears = null;
  finale = null;
  camera.clearViewOffset();
}
/** Matches the breakpoints in ui.css: room at the side, or no room above and below (a phone). */
const wideWindow = () =>
  window.innerWidth >= 900 || (window.innerHeight <= 500 && window.innerWidth > window.innerHeight);
/** The results panel covers one side (or the bottom of a narrow window): centre on the rest. */
function frameFinale(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const wide = wideWindow();
  camera.setViewOffset(w, h, wide ? -0.15 * w : 0, wide ? 0 : 0.24 * h, w, h);
}
const finaleShowing = () => finale !== null && menus.current === 'results';
/** The celebration keeps the location's sounds going; the other menus are quiet. */
function finaleSound(): void {
  if (finale) sfx.setAmbience(finaleShowing() && !document.hidden ? venue.ambience : null);
}

/** Where the broadcast camera stands, as an angle round the court; the others are at an end. */
const CAMERA_ANGLE: Partial<Record<CameraMode, number>> = { broadcast: Math.PI / 2 };
const switchEl = $('switching');
/** The "Switching sides" window, up while everyone walks round the net. */
function updateSwitch(): void {
  const on = (game.switchProgress ?? 1) < 1 && !attract && !finale;
  if (switchEl.hidden !== on) return;
  switchEl.hidden = !on;
  if (!on) return;
  const st = game.match.state;
  const top = Math.max(...st.score);
  $('switching-why').textContent = top
    ? `${TEAM_NAMES[st.score[0] === top ? 0 : 1]} team got to ${top} first. Everyone changes ends.`
    : `Game ${st.game} is next. Everyone changes ends.`;
}

function checkPhase(): void {
  if (game.phase !== lastPhase) {
    if (game.phase === 'preServe' && settings.scoreCalls && !settings.muted)
      speakScore(game.match.scoreCall(), settings.volume);
    if (game.phase === 'over') overSince = game.t;
    lastPhase = game.phase;
  }
  if (game.phase === 'over' && !resultsShown && game.t - overSince > 1.8) {
    resultsShown = true;
    startFinale();
    setPaused(true);
    menus.showResults(resultsInfo(matchInfo(), stats));
    venue.cheer?.();
    sfx.applause(3.5);
    if (!looping) draw(0, 0);
  }
}

// ---------- Frame loop ----------
let frames = 0;
let lastMs: number | null = null;
let acc = 0;
let shots = 0;

/** Every figure where it is now, `alpha` of the way from one step of the game to the next. */
function drawPlayers(feet: readonly Vec3[], ballPos: Vec3, simT: number, alpha: number): void {
  const show = finale;
  const live = game.phase === 'inPlay';
  game.players.forEach((p, i) => {
    const walking = game.phase === 'switching' && Math.hypot(p.vel.x, p.vel.z) > 0.5;
    let face = live
      ? ballPos
      : walking // look where they're going
        ? { x: feet[i]!.x + p.vel.x, y: 0, z: feet[i]!.z + p.vel.z }
        : { x: feet[i]!.x * 0.5, y: 0, z: 0 };
    const s = facing(game.sideOf(p.id));
    const serve = game.serveReach(p.id);
    playerViews[i]?.setServe(
      game.waitingServer() === p.id
        ? {
            hold: {
              x: feet[i]!.x + serve.right * s,
              y: serve.up,
              z: feet[i]!.z - serve.forward * s,
            },
            dropped: game.dropTime,
          }
        : null,
    );
    playerViews[i]?.setFinale(show ? finalePose(show.parts[i]!, show.t) : null);
    const plan = plans[i]!;
    // What's on screen is up to a step behind the game's clock.
    const shown = game.t - (1 - alpha) * SIM_DT;
    if (show) playerViews[i]?.setStroke(null);
    else {
      face = plan.facing(shown, feet[i]!, face, faceAt);
      playerViews[i]?.setStroke(plan.update(shown, feet[i]!));
    }
    playerViews[i]?.update(feet[i]!, face, simT, settings.reducedMotion);
    rings[i]?.position.set(feet[i]!.x, 0.015, feet[i]!.z);
  });
  if (show) {
    const criers = game.players.filter((_, i) => show.parts[i]!.mood !== 'dance');
    show.tears.update(
      criers.map((p) => playerViews[p.id]!),
      criers.map((p) => finalePose(show.parts[p.id]!, show.t)),
    );
  }
}

/** Where the camera wants to be: round the title or the ending, or this match's own view. */
function cameraGoal(feet: Vec3[], ballPos: Vec3): CameraPose {
  if (attract) return orbitPose(orbitT);
  if (finale) {
    const t = finale.t * (settings.reducedMotion ? FINALE_SLOW : 1);
    return finaleCamera(t, finale.from, !wideWindow());
  }
  const switching = game.switchProgress ?? 1;
  if (switching < 1 && !settings.reducedMotion)
    return switchCamera(switching, CAMERA_ANGLE[cameraMode] ?? (cameraEnd === 'far' ? Math.PI : 0));
  return fitCourt(
    cameraTarget(cameraMode, camInputs({ ball: ballPos, players: feet })),
    window.innerWidth / window.innerHeight,
  );
}

function draw(frameDt: number, alpha: number): void {
  const ballPos = lerp(prev.ball, curr.ball, alpha);
  ballView.root.visible = game.phase !== 'switching'; // in someone's pocket
  ballView.update(
    ballPos,
    settings.landingMarker ? game.predictedLanding() : null,
    game.phase === 'inPlay' || game.phase === 'dead',
    performance.now() / 1000,
  );
  // On the title screen the players stand ready, breathing, on the title's own clock.
  const simT = attract ? orbitT : game.t + (finale?.t ?? 0) + alpha * SIM_DT;
  const show = finale;
  const feet = game.players.map((p, i) =>
    show
      ? finaleAt(show.parts[i]!, show.t).feet
      : lerp(prev.players[i] ?? p.pos, curr.players[i] ?? p.pos, alpha),
  );
  drawPlayers(feet, ballPos, simT, alpha);
  watched.x = ballPos.x;
  watched.z = ballPos.z;
  venue.update(
    performance.now() / 1000,
    Math.atan2(pose.look.x - pose.pos.x, pose.pos.z - pose.look.z),
  );
  const st = game.match.state;
  venue.setScore(
    TEAM_NAMES.map((name, t) => ({
      name,
      score: st.score[t as TeamId],
      serving: st.servingTeam === t,
      color: cssColor(TEAM_COLORS[t]![0]!),
    })),
  );
  const target = cameraGoal(feet, ballPos);
  pose = frameDt > 0 && !attract ? smoothPose(pose, target, frameDt, show ? 1.8 : 3) : target;
  applyPose();
  if (show) frameFinale();
  const shake = (shakeUntil - performance.now()) / 260;
  if (shake > 0) {
    camera.position.x += Math.sin(performance.now() * 0.09) * 0.06 * shake;
    camera.position.y += Math.cos(performance.now() * 0.11) * 0.05 * shake;
  }
  updateHud();
  camera.updateMatrixWorld();
  updateNames(feet);
  updateSwitch();
  if (venueBuilt && !warming) {
    venue.cull?.(camera);
    picture.render(scene, camera);
  }
}

function frame(timeMs: number): void {
  if (warming) return; // the match waits too
  const workStart = performance.now();
  frames++;
  // Changing size blanks the canvas, so do it just before drawing.
  if (renderer.getPixelRatio() !== resolution.ratio) renderer.setPixelRatio(resolution.ratio);
  const gap = lastMs === null ? 0 : timeMs - lastMs;
  const frameDt = lastMs === null ? 0 : Math.min((timeMs - lastMs) / 1000, 0.25);
  lastMs = timeMs;
  devices.pollPads();
  if (devices.padStartPressed()) togglePause();
  const slow = performance.now() < hitStopUntil ? 0.15 : 1;
  if (!sim.paused) acc += frameDt * sim.timeScale * slow;
  while (acc >= SIM_DT) {
    prev = curr;
    game.step(humanActions(), SIM_DT);
    stats.add(game.events, (p) => game.players[p]!.team);
    shots += game.events.filter((e) => e.type === 'paddle').length;
    playSounds();
    curr = capture();
    acc -= SIM_DT;
  }
  draw(frameDt || 1 / 60, acc / SIM_DT);
  checkPhase();
  const info = renderer.info.render;
  const work = performance.now() - workStart;
  perf.frame(timeMs, info.calls, info.triangles, resolution.ratio / window.devicePixelRatio);
  resolution.frame(gap, work);
}

// ---------- Play / pause (paused = not rendering, to save power) ----------
const playBtn = document.getElementById('play') as HTMLButtonElement | null;
let looping = false;
/** What the animation loop is drawing: a match, a moving view behind the title or the results, or nothing. */
let loop: 'match' | 'scene' | null = null;
let request = 0;
/**
 * Call `each` every frame from now on, in place of whatever was running. Our own loop rather than
 * three's: the next frame is booked before this one is drawn, so changing over in the middle of a
 * frame never leaves two loops running, and an error in one frame can't freeze the picture.
 */
function animate(each: ((timeMs: number) => void) | null): void {
  cancelAnimationFrame(request);
  if (!each) return;
  const tick = (timeMs: number) => {
    request = requestAnimationFrame(tick);
    each(timeMs);
  };
  request = requestAnimationFrame(tick);
}
function syncLoop(): void {
  touchControls?.setVisible(!sim.paused && Object.values(setup.humanDevices).includes('touch'));
  const want = document.hidden
    ? null
    : !sim.paused
      ? 'match'
      : finaleShowing() || (menus.current === 'title' && !settings.reducedMotion)
        ? 'scene'
        : null;
  if (want === loop) return;
  loop = want;
  looping = want !== null;
  lastMs = null;
  resolution.pause();
  if (want !== 'match') perf.paused();
  animate(want === 'match' ? frame : want === 'scene' ? sceneFrame : null);
}

/** Behind the title and the results: a slow circuit, at half the usual frame rate to save power. */
function sceneFrame(timeMs: number): void {
  if (warming || (lastMs !== null && timeMs - lastMs < 30)) return;
  frames++;
  const dt = lastMs === null ? 0 : Math.min((timeMs - lastMs) / 1000, 0.1);
  lastMs = timeMs;
  if (finale) finale.t += dt;
  else orbitT += dt;
  draw(dt, 0);
}
function setPaused(paused: boolean): void {
  sim.paused = paused;
  sfx.setAmbience(paused ? null : venue.ambience);
  syncLoop();
  // The on-screen button only shows during play, where it always pauses (the pause menu resumes).
  if (playBtn) playBtn.textContent = touch ? '❚❚' : '❚❚ Pause';
  if (!paused) devices.clearPresses();
}
function togglePause(): void {
  if (menus.current === 'pause') {
    menus.hide();
    setPaused(false);
  } else if (!menus.visible) {
    setPaused(true);
    draw(0, 0);
    menus.show('pause');
  }
}
playBtn?.addEventListener('click', () => {
  sfx.unlock();
  togglePause();
  playBtn.blur();
});

const camBtn = document.getElementById('camera') as HTMLButtonElement | null;
function setCamera(mode: CameraMode): void {
  cameraMode = mode;
  if (camBtn) {
    camBtn.textContent = `${touch ? '' : 'Camera: '}${CAMERA_LABELS[mode]}`;
    camBtn.setAttribute('aria-label', `Camera: ${CAMERA_LABELS[mode]}`);
  }
  if (!looping) draw(0, 0);
}
const nextCamera = () =>
  setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(cameraMode) + 1) % CAMERA_MODES.length]!);
camBtn?.addEventListener('click', () => {
  nextCamera();
  camBtn.blur();
});

// ---------- Phones and tablets ----------
/** Stop the match for something other than the pause button. */
function pauseMatch(): void {
  if (!sim.paused && !menus.visible) togglePause();
}
/**
 * Not on Apple's: iPhones can't (Add to Home Screen does the same), and on an iPad dragging down, as
 * you do on the stick, is how you leave full screen. Android tablets don't always say they're Android.
 */
const canFillScreen = () =>
  !/iPhone|iPad|Macintosh/.test(navigator.userAgent) &&
  document.fullscreenEnabled &&
  !document.fullscreenElement;
function fillScreen(): void {
  const turn = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => turn.lock?.('landscape'))
    .catch(() => {}); // not allowed: play as it is
}
/** An iPhone or iPad with the game open in Safari, bars and all: it could be on the Home Screen. */
const homeScreen = homeScreenDevice({
  userAgent: navigator.userAgent,
  touchPoints: navigator.maxTouchPoints,
  standalone:
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches,
  framed: window.self !== window.top,
});
if (touch) {
  const upright = window.matchMedia('(orientation: portrait)');
  // The page asks them to turn it back (#rotate).
  upright.addEventListener('change', () => upright.matches && pauseMatch());
  // Safari can report the old size while the screen is still turning.
  window.addEventListener('orientationchange', () =>
    window.setTimeout(() => window.dispatchEvent(new Event('resize')), 350),
  );
  // Two fingers are playing, not zooming.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  // Safari starts sound when a finger lifts, not when it lands.
  window.addEventListener('touchend', () => sfx.unlock());
  document.addEventListener('fullscreenchange', () => {
    // The button for it comes or goes.
    if (menus.current === 'title' || menus.current === 'pause') menus.show(menus.current, false);
  });
}

// ---------- Menus ----------
const menus: Menus = new Menus(
  document.body,
  settings,
  {
    screenChanged: () => {
      syncLoop();
      finaleSound();
    },
    nameOf: (i) => personFor(menus.setup, i).name,
    genderOf: (i) => personFor(menus.setup, i).kind,
    setName: (i, name) => {
      chosen.names[i] = name;
    },
    setGender: (i, kind) => {
      chosen.genders[i] = kind;
    },
    venueChosen: meetPeople,
    start: (c) => {
      sfx.unlock();
      startMatch(c);
    },
    resume: () => {
      menus.hide();
      setPaused(false);
    },
    restart: () => startMatch(choices),
    finalPoint: () => game.match.finalPoint,
    setFinalPoint: (on) => {
      game.match.finalPoint = on;
      draw(0, 0); // the note under the score
    },
    begin: () => {
      menus.hide();
      setPaused(false);
    },
    quitToTitle: () => {
      setPaused(true);
      attract = true;
      endFinale();
      game = makeGame();
      stats = new MatchStats();
      meetPeople();
      takePeople();
      cameraEnd = game.sideOf(focusId());
      buildPlayers();
      prev = capture();
      curr = prev;
      draw(0, 0);
      menus.hide();
      menus.show('title');
    },
    settingsChanged: (s) => {
      saveSettings(s);
      applySettings();
    },
    click: () => {
      sfx.unlock();
      if (touch) primeSpeech();
      sfx.click();
    },
    pads: () => devices.padInfo(),
    homeScreen: () => homeScreen,
    fullScreen: () => (canFillScreen() ? fillScreen : null),
  },
  touch,
);
menus.setup.venue = firstVenue;
devices.onKey = (code, down) => menus.keyEvent(code, down);

/**
 * [ and ]: the previous or next location, on any screen and in the middle of a match (the match
 * carries on). Left out of the help on purpose.
 */
function switchLocation(step: 1 | -1): void {
  const to = nextLocation(venue.id, step);
  setup.venue = to;
  choices.venue = to;
  menus.setup.venue = to;
  meetPeople(); // for the next match: one under way keeps its players
  showVenue(to);
  if (attract) {
    takePeople();
    buildPlayers();
  }
  warmUp();
  if (!sim.paused) sfx.setAmbience(venue.ambience);
  finaleSound();
  lastMs = null; // building the scenery takes a moment: don't let the ball jump
  if (menus.current === 'setup') menus.show('setup', false);
  if (!looping) draw(0, 0);
}

window.addEventListener('keydown', (e) => {
  sfx.unlock();
  // Typing a name: only Esc means anything else.
  const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
  if (e.repeat || (typing && e.code !== 'Escape')) return;
  if (e.code === 'BracketLeft') switchLocation(-1);
  if (e.code === 'BracketRight') switchLocation(1);
  if (menus.visible) {
    if (e.code === 'Escape') {
      menus.back();
      e.preventDefault();
    }
    return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyC') nextCamera();
  // F: frame rate on or off.
  if (e.code === 'KeyF') {
    settings.showPerf = !settings.showPerf;
    saveSettings(settings);
    perf.setVisible(settings.showPerf);
  }
  if (e.code === 'KeyM') {
    settings.movementAssist = !settings.movementAssist;
    saveSettings(settings);
    game.setMovementAssist(settings.movementAssist);
    game.message = `Movement assist ${settings.movementAssist ? 'on' : 'off'}`;
  }
});
window.addEventListener('pointerdown', () => sfx.unlock());
document.addEventListener('visibilitychange', () => {
  // Another app, or the screen locked: the ball shouldn't be in the air when they come back.
  if (touch && document.hidden) pauseMatch();
  syncLoop();
  finaleSound();
});
window.addEventListener('resize', () => {
  resolution.reset(sharpestNow());
  renderer.setPixelRatio(resolution.ratio);
  if (!looping) draw(0, 0);
});

// Pause presses go through the same buffer as the match loop's (devices.pollPads), so one press of +
// is used once: it can't pause and then immediately resume.
const padMenu = new PadMenu();
window.setInterval(() => {
  const act = menus.visible;
  devices.pollPads();
  if (act && devices.padStartPressed() && menus.current === 'pause') togglePause();
  const moves = padMenu.poll(navigator.getGamepads?.() ?? []);
  if (act) moves.forEach((m) => menus.padNav(m));
}, 90);

// A controller connecting or going away: refresh the setup screen's list.
for (const ev of ['gamepadconnected', 'gamepaddisconnected'])
  window.addEventListener(ev, () => {
    if (menus.visible && menus.current === 'setup') menus.show('setup', false);
  });

// ---------- Start: title screen over a slow view round the court ----------
applySettings();
setCamera(cameraMode);
draw(0, 0);
menus.show('title');
if (homeScreen && settings.homeScreenTip) menus.show('homescreen');

// Character models, scenery and recorded sounds load in the background. Until they arrive (or if
// any fail) the built-in figures, props and generated sounds are used.
let assetState: 'loading' | 'loaded' | 'none' = 'loading';
const FIRST_LOOK_MS = 4000;
const firstLook = window.setTimeout(() => {
  // A slow connection: show the built-in version for now.
  if (venueBuilt) return;
  showVenue(venue.id);
  warmUp();
}, FIRST_LOOK_MS);
void loadAssets().then((a) => {
  window.clearTimeout(firstLook);
  assetState = a ? 'loaded' : 'none';
  if (a || !venueBuilt) showVenue(venue.id);
  if (a) {
    buildPlayers();
    sfx.loadSamples(assetBase(), a.manifest);
  }
  rehearse(params);
  warmUp();
  if (!looping) draw(0, 0);
});

// ---------- Dev: tuning panel (the frame rate is in the pause menu, or F, in every build) ----------
if (import.meta.env.DEV) {
  void import('lil-gui').then(({ default: GUI }) => {
    const gui = new GUI({ title: 'Tuning' });
    const phys = gui.addFolder('Physics');
    phys.add(params, 'gravity', 5, 15, 0.01);
    phys.add(params, 'dragK', 0, 0.1, 0.0005);
    phys.add(params, 'magnusK', 0, 0.005, 0.0001);
    phys.add(params, 'restitution', 0.3, 0.95, 0.01);
    phys.add(params, 'bounceFriction', 0.3, 1, 0.01);
    gui.addFolder('Time').add(sim, 'timeScale', 0.1, 2, 0.05).name('speed');
    gui.close();
  });
}

// ---------- Test hook for Playwright (see testHook.ts) ----------
window.__pickleball = {
  frames: () => frames,
  ready: true,
  shots: () => shots,
  paused: () => sim.paused,
  screen: () => menus.current,
  camera: () => ({
    mode: cameraMode,
    pos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
  }),
  state: () => ({
    phase: game.phase,
    score: [...game.match.state.score],
    server: game.match.state.server,
    message: game.message,
    shotsMade: game.match.rally().shotsMade,
    players: game.players.length,
    ball: { ...game.ball.p },
    dropped: game.dropTime !== null,
  }),
  audio: () => sfx.state,
  assets: () => ({
    state: assetState,
    modelPlayers: playerViews.some((v) => v instanceof ModelCharacter),
    samples: sfx.sampleCount,
  }),
  side: (id) => game.sideOf(id),
  positions: () => game.players.map((p) => ({ x: p.pos.x, z: p.pos.z })),
  renderInfo: () => ({
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    shaders: renderer.info.programs?.length ?? 0,
    resolution: resolution.ratio,
  }),
  rings: () =>
    rings.map((r) => (r ? (r.material as THREE.MeshBasicMaterial).color.getHex() : null)),
  genders: () => people.map((p) => p.kind),
  bodies: () => playerViews.map((v) => ({ height: v.root.scale.y, width: v.root.scale.x })),
  perf: () => ({ visible: perf.visible, text: perf.text }),
  finale: () =>
    finale?.parts.map((p, i) => ({
      mood: p.mood,
      settled: finaleAt(p, finale!.t).settled,
      head: playerViews[i]!.eyes().y,
    })) ?? null,
  afterPoint: () => game.players.map((p) => game.afterPointOf(p.id)),
  venue: () => ({
    id: venue.id,
    cheer: crowdMotion.crowdCheer.value,
    jet: venue.jets?.flying ?? false,
    rare: venue.rare?.active ?? false,
    island: venue.island?.state() ?? null,
  }),
  scenery: (what) => {
    if (typeof what === 'number') venue.island?.setPhase(what);
    else if (what === 'cheer') venue.cheer?.();
    else if (what === 'jet') venue.jets?.launch();
    else if (what === 'rare') venue.rare?.launch();
    else venue.island?.callWhale(what);
  },
  speed: (x) => {
    sim.timeScale = Math.min(20, Math.max(0.1, x));
  },
};
