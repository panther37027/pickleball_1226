import './ui/ui.css';
import type * as THREE from 'three';
import { Sfx } from './audio/sfx';
import { type Binding, keyName, screenToCourt } from './input/bindings';
import {
  type DeviceId,
  InputDevices,
  classifyPad,
  menuButtons,
  padButtonNames,
} from './input/devices';
import { BallView } from './render/ballView';
import {
  CAMERA_LABELS,
  CAMERA_MODES,
  type CameraMode,
  type CameraPose,
  cameraTarget,
  orbitPose,
  smoothPose,
} from './render/cameraMath';
import { assetBase, getAssets, loadAssets } from './render/assets';
import { Character, HAIR_COLORS, type PlayerView, SKIN_TONES } from './render/character';
import {
  CELEBRATE_STYLES,
  HAIRSTYLES,
  MODEL_HAIR_COLORS,
  type ModelLook,
  ModelCharacter,
  buildFigure,
  crowdMotion,
} from './render/modelCharacter';
import {
  RING_COLOR_NAMES,
  applyBodyShape,
  bodyShape,
  disposeRing,
  makeRing,
  ringColor,
  ringCss,
} from './render/playerMarks';
import { createScene } from './render/scene';
import { type VenueHandle, loadVenue } from './render/venues';
import { HALF_WIDTH, type Side, sideSign as facing } from './sim/court';
import { type Actions, Game, SERVE_HOLD } from './sim/game';
import { DEFAULT_PHYSICS, SIM_DT } from './sim/physics';
import { createRng } from './sim/rng';
import type { TeamId } from './sim/rules';
import { type Vec3, lerp } from './sim/vec';
import { PerfOverlay } from './ui/perf';
import { type ReadyInfo, Menus } from './ui/screens';
import { locationFromUrl, nextLocation, randomLocation } from './ui/location';
import { loadSettings, saveSettings } from './ui/settings';
import {
  type GameSetup,
  type SetupChoices,
  DEFAULT_SETUP,
  TEAM_COLORS,
  TEAM_NAMES,
  buildGameSetup,
  chooseVenue,
} from './ui/setup';

const $ = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el;
};
const hud = $('hud');
const promptEl = $('prompt');
const { renderer, scene, camera } = createScene($('app'));
const perf = new PerfOverlay(document.body);

// ---------- Settings, input, sound ----------
const settings = loadSettings();
const devices = new InputDevices({ ...settings.p1Keys }, { ...settings.p2Keys });
const sfx = new Sfx();
const applySettings = () => {
  devices.kb1 = { ...settings.p1Keys };
  devices.kb2 = { ...settings.p2Keys };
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
let choices: SetupChoices = {
  ...DEFAULT_SETUP,
  slots: [...DEFAULT_SETUP.slots],
  venue: firstVenue,
};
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
/** Ids of the people (not CPUs) in this match, in player order. */
const humanIds = () => Object.keys(setup.humanDevices).map(Number);

let venue: VenueHandle = loadVenue(scene, setup.venue, null, getAssets());
/** Put a location on screen, in place of the one that's there. */
function showVenue(id: VenueHandle['id']): void {
  venue = loadVenue(scene, id, venue, getAssets());
  connectVenue();
}
/** Sounds that go with something passing by. */
function connectVenue(): void {
  if (venue.jets) venue.jets.onStart = (seconds, direction) => sfx.jet(seconds, direction);
}
connectVenue();
const ballView = new BallView(params.ballRadius);
scene.add(ballView.root);
let playerViews: PlayerView[] = [];
/** The coloured ring under each person (null for CPUs). */
let rings: (THREE.Mesh | null)[] = [];

/** CPU looks: a fixed mix of figures, skin tones and hair, different from player to player. */
const CPU_LOOKS: Omit<ModelLook, 'shirt' | 'shorts' | 'shoes'>[] = [
  { body: 'female', tone: 'light', hair: 'Hair_Long', hairColor: MODEL_HAIR_COLORS[2]! },
  { body: 'male', tone: 'dark', hair: 'Hair_Buzzed', hairColor: MODEL_HAIR_COLORS[3]! },
  { body: 'female', tone: 'dark', hair: 'Hair_Buns', hairColor: MODEL_HAIR_COLORS[0]! },
  { body: 'male', tone: 'light', hair: 'Hair_SimpleParted', hairColor: MODEL_HAIR_COLORS[4]! },
];

function modelLookFor(id: number, shirt: number): ModelLook {
  const dev = setup.humanDevices[id];
  const human =
    dev === 'kb1'
      ? 0
      : dev === 'kb2'
        ? 1
        : dev
          ? Object.keys(setup.humanDevices).indexOf(String(id)) % 2
          : -1;
  const clothes = { shirt, shorts: 0x23262d, shoes: 0xe9e9e9 };
  if (human >= 0) {
    const c = settings.looks[human]!;
    return {
      body: c.body,
      tone: c.tone,
      hair: c.hair >= 0 ? HAIRSTYLES[c.hair]! : null,
      hairColor: MODEL_HAIR_COLORS[c.hairColor]!,
      ...clothes,
    };
  }
  return { ...CPU_LOOKS[id % CPU_LOOKS.length]!, ...clothes };
}

/** Shirt colour for a player: the team's first colour, or its second for the second player. */
function shirtOf(id: number): number {
  const p = game.players[id]!;
  const nth = game.players.filter((q) => q.team === p.team && q.id < p.id).length;
  return TEAM_COLORS[p.team]![nth]!;
}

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
  const people = humanIds();
  rings = game.players.map((p) => {
    const n = people.indexOf(p.id);
    if (n < 0) return null;
    const r = makeRing(ringColor(n));
    scene.add(r);
    return r;
  });
  const assets = getAssets();
  // Heights and builds vary from player to player (the same for a given match seed).
  const shapeRng = createRng(seed * 7919 + 17);
  playerViews = game.players.map((p) => {
    const view = makePlayerView(p.id, assets);
    applyBodyShape(view.root, bodyShape(shapeRng, settings.bodyVariety));
    scene.add(view.root);
    return view;
  });
}

function makePlayerView(id: number, assets: ReturnType<typeof getAssets>): PlayerView {
  const p = game.players[id]!;
  const fig = assets ? buildFigure(assets, modelLookFor(p.id, shirtOf(p.id))) : null;
  if (assets && fig) return new ModelCharacter(assets, fig);
  return new Character({
    shirt: shirtOf(p.id),
    shorts: 0x23262d,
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
const focusId = () => humanIds()[0] ?? 0;

function startMatch(next: SetupChoices): void {
  choices = next;
  setup = buildGameSetup(choices);
  if (setup.venue !== venue.id) showVenue(setup.venue);
  seed++;
  attract = false;
  game = makeGame();
  buildPlayers();
  prev = capture();
  curr = prev;
  resultsShown = false;
  lastPhase = '';
  rallyShots = 0;
  setCamera(setup.camera ?? settings.camera);
  if (settings.controlsPopup && humanIds().length) {
    // Who plays with which keys or buttons, over a still frame of the court.
    setPaused(true);
    draw(0, 0);
    menus.showReady(readyInfo());
  } else {
    menus.hide();
    setPaused(false);
  }
}

/** The controls for one device, as rows of (action, key or button). */
function controlRows(dev: DeviceId): [string, string][] {
  if (dev.startsWith('pad')) {
    const b = padButtonNames(devices.kindOf(dev));
    return [
      ['Move and aim', 'Left stick or D-pad'],
      ['Dink / drop', b.dink],
      ['Drive / smash', b.drive],
      ['Lob', b.lob],
      ['Pause', b.pause],
    ];
  }
  const k: Binding = dev === 'kb1' ? settings.p1Keys : settings.p2Keys;
  return [
    ['Move and aim', `${keyName(k.up)} ${keyName(k.left)} ${keyName(k.down)} ${keyName(k.right)}`],
    ['Dink / drop', keyName(k.dink)],
    ['Drive / smash', keyName(k.drive)],
    ['Lob', keyName(k.lob)],
    ['Pause', 'P or Esc'],
  ];
}

function readyInfo(): ReadyInfo {
  const pads = devices.padInfo();
  return {
    players: humanIds().map((id, n) => {
      const dev = setup.humanDevices[id]!;
      const pad = pads.find((p) => `pad${p.index}` === dev);
      const device =
        dev === 'kb1'
          ? 'Player 1 · keyboard'
          : dev === 'kb2'
            ? 'Player 2 · keyboard'
            : `Gamepad ${Number(dev.slice(3)) + 1}${pad ? ` · ${pad.label}` : ''}`;
      const team = game.players[id]!.team;
      return {
        name: soloHuman() ? `You (${device})` : device,
        team: `${TEAM_NAMES[team]} team`,
        shirt: `#${shirtOf(id).toString(16).padStart(6, '0')}`,
        ring: ringCss(n),
        ringName: RING_COLOR_NAMES[n % RING_COLOR_NAMES.length]!,
        rows: controlRows(dev),
      };
    }),
  };
}

function humanActions(): (Actions | undefined)[] {
  const out: (Actions | undefined)[] = [];
  // Movement is screen-relative: "up" is away from the camera, whoever is pressing it.
  const camSide = game.sideOf(focusId());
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
let cameraMode: CameraMode = settings.camera;
/** Before the first match and after quitting one: the title screen's view, circling the court. */
let attract = true;
/** Seconds the title view has been moving. */
let orbitT = 0;
const camInputs = (f: Frame) => ({
  focus: f.players[focusId()] ?? f.players[0]!,
  ball: f.ball,
  side: game.sideOf(focusId()),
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

// ---------- Names, sound and score calls ----------
const deviceLabel = (d: DeviceId) =>
  d === 'kb1' ? 'P1' : d === 'kb2' ? 'P2' : `Pad ${Number(d.slice(3)) + 1}`;
/** True when exactly one person is playing (so we can say "You"). */
const soloHuman = () => humanIds().length === 1;
function teamLabel(team: number): string {
  const ids = game.players.filter((p) => p.team === team).map((p) => p.id);
  const who = ids.map((id) => {
    const d = setup.humanDevices[id];
    return d ? (soloHuman() ? 'You' : deviceLabel(d)) : 'CPU';
  });
  if (ids.length === 1 && who[0] === 'You') return 'You';
  const names = who.every((w) => w === 'CPU') ? 'CPU' : who.join(' + ');
  return `${TEAM_NAMES[team]} (${names})`;
}
const teamHasSoloHuman = (team: number) =>
  soloHuman() &&
  game.players.some((p) => p.team === team && setup.humanDevices[p.id] !== undefined);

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
      const humans = humanIds();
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

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];
function speakScore(): void {
  if (!settings.scoreCalls || settings.muted || !('speechSynthesis' in window)) return;
  try {
    const words = game.match
      .scoreCall()
      .split('-')
      .map((n) => NUMBER_WORDS[Number(n)] ?? n)
      .join(', ');
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(words);
    u.rate = 1.1;
    u.volume = settings.volume;
    window.speechSynthesis.speak(u);
  } catch {
    // Speech not available: the score is always on screen too.
  }
}

// ---------- HUD ----------
let lastHud = '';
let lastPrompt = '';
let lastPhase = '';
let resultsShown = false;
let overSince = 0;

function serveKeys(dev: DeviceId): string {
  if (dev.startsWith('pad')) {
    const b = padButtonNames(devices.kindOf(dev));
    return `${b.dink} soft · ${b.drive} deep · ${b.lob} lob — stick to move and aim`;
  }
  const k: Binding = dev === 'kb1' ? settings.p1Keys : settings.p2Keys;
  return (
    `${keyName(k.dink)} soft · ${keyName(k.drive)} deep · ${keyName(k.lob)} lob` +
    ` — ${keyName(k.up)} ${keyName(k.left)} ${keyName(k.down)} ${keyName(k.right)} to move and aim`
  );
}

function updateHud(): void {
  const st = game.match.state;
  const nearTeam: TeamId = st.teamSide[0] === 'near' ? 0 : 1;
  const farTeam: TeamId = nearTeam === 0 ? 1 : 0;
  const games =
    (setup.match.bestOf ?? 1) > 1 ? ` · games ${st.games[nearTeam]}–${st.games[farTeam]}` : '';
  const text =
    `${BUILD_LABEL ? `${BUILD_LABEL}\n` : ''}` +
    `${teamLabel(nearTeam)} ${st.score[nearTeam]} – ${st.score[farTeam]} ${teamLabel(farTeam)}${games}\n` +
    `Call "${game.match.scoreCall()}" · ${TEAM_NAMES[st.servingTeam]} serving\n` +
    `${game.message}`;
  if (text !== lastHud) {
    hud.innerText = text;
    lastHud = text;
  }

  let p = '';
  const server = game.waitingServer();
  const dev = server !== null ? setup.humanDevices[server] : undefined;
  if (server !== null && dev) {
    const who = soloHuman() ? 'Your serve' : `${deviceLabel(dev)} to serve`;
    p = `${who}: ${serveKeys(dev)}`;
  } else if (game.phase === 'preServe' && setup.humanDevices[game.waitingReceiver() ?? -1]) {
    const to = setup.humanDevices[game.waitingReceiver()!]!;
    p = `${soloHuman() ? 'You receive' : `${deviceLabel(to)} to receive`}: move left or right to get ready`;
  } else if (game.phase === 'inPlay' && game.match.rally().shotsMade <= 2 && humanIds().length) {
    p = 'Two-bounce rule: let the return and the third shot bounce';
  }
  if (p !== lastPrompt) {
    promptEl.textContent = p;
    promptEl.hidden = !p;
    lastPrompt = p;
  }
}

function checkPhase(): void {
  if (game.phase !== lastPhase) {
    if (game.phase === 'preServe') speakScore();
    if (game.phase === 'over') overSince = game.t;
    lastPhase = game.phase;
  }
  if (game.phase === 'over' && !resultsShown && game.t - overSince > 1.8) {
    resultsShown = true;
    const st = game.match.state;
    const w = (st.winner ?? 0) as TeamId;
    const l: TeamId = w === 0 ? 1 : 0;
    const headline = teamHasSoloHuman(w)
      ? 'You win!'
      : soloHuman()
        ? 'You lose this one'
        : `${teamLabel(w)} wins`;
    const detail =
      (setup.match.bestOf ?? 1) > 1
        ? `Games ${st.games[w]}–${st.games[l]} · last game ${st.score[w]}–${st.score[l]}`
        : `${teamLabel(w)} ${st.score[w]} – ${st.score[l]} ${teamLabel(l)}`;
    setPaused(true);
    menus.showResults({ headline, detail });
  }
}

// ---------- Frame loop ----------
let frames = 0;
let lastMs: number | null = null;
let acc = 0;
let shots = 0;

function draw(frameDt: number, alpha: number): void {
  const ballPos = lerp(prev.ball, curr.ball, alpha);
  const live = game.phase === 'inPlay';
  ballView.update(
    ballPos,
    settings.landingMarker ? game.predictedLanding() : null,
    live || game.phase === 'dead',
  );
  // On the title screen the players stand ready, breathing, on the title's own clock.
  const simT = attract ? orbitT : game.t + alpha * SIM_DT;
  const feet = game.players.map((p, i) =>
    lerp(prev.players[i] ?? p.pos, curr.players[i] ?? p.pos, alpha),
  );
  game.players.forEach((p, i) => {
    const face = live ? ballPos : { x: feet[i]!.x * 0.5, y: 0, z: 0 };
    const s = facing(game.sideOf(p.id));
    playerViews[i]?.setServe(
      game.waitingServer() === p.id
        ? {
            hold: {
              x: feet[i]!.x + SERVE_HOLD.right * s,
              y: SERVE_HOLD.up,
              z: feet[i]!.z - SERVE_HOLD.forward * s,
            },
            dropped: game.dropTime,
          }
        : null,
    );
    playerViews[i]?.update(feet[i]!, face, simT, p.swingStart, ballPos, settings.reducedMotion);
    rings[i]?.position.set(feet[i]!.x, 0.015, feet[i]!.z);
  });
  venue.update(
    performance.now() / 1000,
    Math.atan2(pose.look.x - pose.pos.x, pose.pos.z - pose.look.z),
  );
  const st = game.match.state;
  venue.setScore?.(
    TEAM_NAMES.map((name, t) => ({
      name,
      score: st.score[t as TeamId],
      serving: st.servingTeam === t,
      color: `#${TEAM_COLORS[t]![0]!.toString(16).padStart(6, '0')}`,
    })),
  );
  const target = attract
    ? orbitPose(orbitT)
    : cameraTarget(cameraMode, camInputs({ ball: ballPos, players: feet }));
  pose = frameDt > 0 && !attract ? smoothPose(pose, target, frameDt, 3) : target;
  applyPose();
  const shake = (shakeUntil - performance.now()) / 260;
  if (shake > 0) {
    camera.position.x += Math.sin(performance.now() * 0.09) * 0.06 * shake;
    camera.position.y += Math.cos(performance.now() * 0.11) * 0.05 * shake;
  }
  updateHud();
  renderer.render(scene, camera);
  frames++;
}

function frame(timeMs: number): void {
  const workStart = performance.now();
  const frameDt = lastMs === null ? 0 : Math.min((timeMs - lastMs) / 1000, 0.25);
  lastMs = timeMs;
  devices.pollPads();
  if (devices.padStartPressed()) togglePause();
  const slow = performance.now() < hitStopUntil ? 0.15 : 1;
  if (!sim.paused) acc += frameDt * sim.timeScale * slow;
  while (acc >= SIM_DT) {
    prev = curr;
    game.step(humanActions(), SIM_DT);
    shots += game.events.filter((e) => e.type === 'paddle').length;
    playSounds();
    curr = capture();
    acc -= SIM_DT;
  }
  draw(frameDt || 1 / 60, acc / SIM_DT);
  checkPhase();
  const info = renderer.info.render;
  perf.frame(timeMs, performance.now() - workStart, info.calls, info.triangles);
}

// ---------- Play / pause (paused = not rendering, to save power) ----------
const playBtn = document.getElementById('play') as HTMLButtonElement | null;
let looping = false;
/** What the animation loop is drawing: a match, the title screen's moving view, or nothing. */
let loop: 'match' | 'title' | null = null;
function syncLoop(): void {
  const want = document.hidden
    ? null
    : !sim.paused
      ? 'match'
      : menus.current === 'title' && !settings.reducedMotion
        ? 'title'
        : null;
  if (want === loop) return;
  loop = want;
  looping = want !== null;
  lastMs = null;
  if (want !== 'match') perf.paused();
  renderer.setAnimationLoop(want === 'match' ? frame : want === 'title' ? titleFrame : null);
}

/** The title screen: a slow circuit of the court, at half the usual frame rate to save power. */
function titleFrame(timeMs: number): void {
  if (lastMs !== null && timeMs - lastMs < 30) return;
  const dt = lastMs === null ? 0 : Math.min((timeMs - lastMs) / 1000, 0.1);
  lastMs = timeMs;
  orbitT += dt;
  draw(dt, 0);
}
function setPaused(paused: boolean): void {
  sim.paused = paused;
  sfx.setAmbience(paused ? null : venue.ambience);
  syncLoop();
  // The on-screen button only shows during play, where it always pauses (the pause menu resumes).
  if (playBtn) playBtn.textContent = '❚❚ Pause';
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
  if (camBtn) camBtn.textContent = `Camera: ${CAMERA_LABELS[mode]}`;
  if (!looping) draw(0, 0);
}
const nextCamera = () =>
  setCamera(CAMERA_MODES[(CAMERA_MODES.indexOf(cameraMode) + 1) % CAMERA_MODES.length]!);
camBtn?.addEventListener('click', () => {
  nextCamera();
  camBtn.blur();
});

// ---------- Menus ----------
const menus = new Menus(document.body, settings, {
  screenChanged: () => syncLoop(),
  start: (c) => {
    sfx.unlock();
    startMatch(c);
  },
  resume: () => {
    menus.hide();
    setPaused(false);
  },
  restart: () => startMatch(choices),
  begin: () => {
    menus.hide();
    setPaused(false);
  },
  quitToTitle: () => {
    setPaused(true);
    attract = true;
    game = makeGame();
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
    sfx.click();
  },
  pads: () => devices.padInfo(),
});
menus.setup.venue = firstVenue;
devices.onKey = (code, down) => menus.keyEvent(code, down);

/**
 * [ and ]: the previous or next location, on any screen and in the middle of a match (the match
 * carries on). A doubles match skips the singles courts. Left out of the help on purpose.
 */
function switchLocation(step: 1 | -1): void {
  const keys = [settings.p1Keys, settings.p2Keys].flatMap((k) => Object.values(k));
  if (keys.includes(step < 0 ? 'BracketLeft' : 'BracketRight')) return; // someone plays with it
  const doubles = attract ? menus.setup.format === 'doubles' : game.players.length === 4;
  const to = nextLocation(venue.id, step, doubles);
  if (to === venue.id) return;
  setup.venue = to;
  choices.venue = to;
  chooseVenue(menus.setup, to);
  showVenue(to);
  if (!sim.paused) sfx.setAmbience(venue.ambience);
  lastMs = null; // building the scenery takes a moment: don't let the ball jump
  if (menus.current === 'setup') menus.show('setup', false);
  if (!looping) draw(0, 0);
}

window.addEventListener('keydown', (e) => {
  sfx.unlock();
  if (menus.capturing || e.repeat) return;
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
  // F: frame rate on or off (unless someone plays with F).
  const bound = [settings.p1Keys, settings.p2Keys].some((k) => Object.values(k).includes('KeyF'));
  if (e.code === 'KeyF' && !bound) {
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
document.addEventListener('visibilitychange', syncLoop);
window.addEventListener('resize', () => {
  if (!looping) draw(0, 0);
});

// Gamepad menu navigation from any connected controller. Switch controllers confirm with
// A (right button) and go back with B (bottom). Pause presses go through the same buffer as
// the match loop's (devices.pollPads), so one press of + is used once: it can't pause and then
// immediately resume. Menu buttons are tracked even while no menu is open, so one held over
// from the match isn't taken as a new press.
const padPrev: Record<string, boolean> = {};
window.setInterval(() => {
  const act = menus.visible;
  devices.pollPads();
  if (act && devices.padStartPressed() && menus.current === 'pause') togglePause();
  for (const pad of navigator.getGamepads?.() ?? []) {
    if (!pad) continue;
    const { select, back } = menuButtons(classifyPad(pad.id));
    const pressed = (i: number) => Boolean(pad.buttons[i]?.pressed);
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    const map: [string, boolean, Parameters<Menus['padNav']>[0]][] = [
      ['up', pressed(12) || ay < -0.6, 'up'],
      ['down', pressed(13) || ay > 0.6, 'down'],
      ['left', pressed(14) || ax < -0.6, 'left'],
      ['right', pressed(15) || ax > 0.6, 'right'],
      ['select', pressed(select), 'select'],
      ['back', pressed(back), 'back'],
    ];
    for (const [name, now, dir] of map) {
      const key = `${pad.index}:${name}`;
      if (act && now && !padPrev[key]) menus.padNav(dir);
      padPrev[key] = now;
    }
  }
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

// Character models, scenery and recorded sounds load in the background. Until they arrive (or if
// any fail) the built-in figures, props and generated sounds are used.
let assetState: 'loading' | 'loaded' | 'none' = 'loading';
void loadAssets().then((a) => {
  assetState = a ? 'loaded' : 'none';
  if (!a) return;
  showVenue(venue.id);
  buildPlayers();
  sfx.loadSamples(assetBase(), a.manifest);
  if (!looping) draw(0, 0);
});

// ---------- Dev: tuning panel (the frame rate is in Options, or F, in every build) ----------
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

// ---------- Test hook for Playwright ----------
declare global {
  interface Window {
    __pickleball?: {
      frames: () => number;
      ready: boolean;
      shots: () => number;
      paused: () => boolean;
      screen: () => string | null;
      camera: () => { mode: CameraMode; pos: Vec3 };
      state: () => {
        phase: string;
        score: number[];
        server: number;
        message: string;
        shotsMade: number;
        players: number;
        /** The ball, and whether the server has let go of it. */
        ball: Vec3;
        dropped: boolean;
      };
      audio: () => string;
      /** Whether the model files have loaded, and whether players use them. */
      assets: () => { state: string; modelPlayers: boolean; samples: number };
      side: (id: number) => Side;
      /** Each player's feet on the court (metres). */
      positions: () => { x: number; z: number }[];
      /** Draw calls and triangles in the last frame (performance checks). */
      renderInfo: () => { calls: number; triangles: number };
      /** Ring colours under each player (null for CPUs). */
      rings: () => (number | null)[];
      /** Each player's figure scale (height, width). */
      bodies: () => { height: number; width: number }[];
      /** Whether the frame-rate overlay is showing, and its text. */
      perf: () => { visible: boolean; text: string };
      /** What each CPU chose to do after the last point (null during play, and for people). */
      afterPoint: () => (string | null)[];
      /** The scenery: the crowd's cheer (0..1), and the beach's sun and whales. */
      venue: () => {
        id: string;
        cheer: number;
        jet: boolean;
        island: ReturnType<NonNullable<VenueHandle['island']>['state']> | null;
      };
      /** Set off scenery now: a cheer, a whale, or a time of day (0..1). */
      scenery: (what: 'cheer' | 'breach' | 'fluke' | 'jet' | number) => void;
      /** Fast-forward for tests (1 = normal). */
      speed: (x: number) => void;
    };
  }
}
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
  }),
  rings: () =>
    rings.map((r) => (r ? (r.material as THREE.MeshBasicMaterial).color.getHex() : null)),
  bodies: () => playerViews.map((v) => ({ height: v.root.scale.y, width: v.root.scale.x })),
  perf: () => ({ visible: perf.visible, text: perf.el.textContent ?? '' }),
  afterPoint: () => game.players.map((p) => game.afterPointOf(p.id)),
  venue: () => ({
    id: venue.id,
    cheer: crowdMotion.crowdCheer.value,
    jet: venue.jets?.flying ?? false,
    island: venue.island?.state() ?? null,
  }),
  scenery: (what) => {
    if (typeof what === 'number') venue.island?.setPhase(what);
    else if (what === 'cheer') venue.cheer?.();
    else if (what === 'jet') venue.jets?.launch();
    else venue.island?.callWhale(what);
  },
  speed: (x) => {
    sim.timeScale = Math.min(20, Math.max(0.1, x));
  },
};
