/**
 * The game simulation: players (human or CPU), swings, the serve flow, ball
 * physics and the rules engine, stepped together at a fixed rate.
 *
 * Pure logic. Human players are driven by `Actions` supplied each step (from the
 * keyboard or a gamepad); CPU players by `AIController`s owned by the game.
 */
import { type AfterPoint, AIController, type Difficulty } from './ai';
import {
  COURT,
  HALF_LENGTH,
  HALF_WIDTH,
  type Side,
  courtHalfSign,
  otherSide,
  sideOf,
  sideSign,
} from './court';
import {
  DEFAULT_PHYSICS,
  type BallState,
  type PhysicsParams,
  SIM_DT,
  makeBall,
  stepBall,
} from './physics';
import { type Rng, createRng } from './rng';
import {
  DEFAULT_MATCH,
  FAULT_TEXT,
  Match,
  type MatchConfig,
  type PlayerId,
  type RuleEvent,
  type TeamId,
} from './rules';
import {
  type Aim,
  SHOT_PROFILES,
  type ShotType,
  type TimingGrade,
  applyShotError,
  rallyTarget,
  serveTarget,
  solveShot,
} from './shots';
import { type Vec3, vec } from './vec';
import { clamp } from './num';

export type ShotButton = 'dink' | 'drive' | 'lob';
const SHOT_BUTTONS: readonly ShotButton[] = ['dink', 'drive', 'lob'];

/** What a player wants this step. `move` is a world-space direction (x, z), length ≤ 1. */
export interface Actions {
  move: { x: number; z: number };
  /** Pressed this step (edge), not held. */
  dink: boolean;
  drive: boolean;
  lob: boolean;
}
export const NO_ACTIONS: Readonly<Actions> = Object.freeze({
  move: Object.freeze({ x: 0, z: 0 }),
  dink: false,
  drive: false,
  lob: false,
});

export type Slot = { kind: 'human' } | { kind: 'cpu'; difficulty: Difficulty };

export interface GameConfig {
  match: Partial<MatchConfig>;
  /** One per player: 2 for singles, 4 for doubles. Order = player ids. */
  slots: Slot[];
  seed: number;
  physics?: PhysicsParams;
  /** When a human isn't pressing a direction, gently steer them toward the ball. Default on. */
  movementAssist?: boolean;
}

// ---- Tunables ----
export const PLAYER_MAX_SPEED = 4.5; // m/s
const PLAYER_ACCEL = 22; // m/s²
const SWING_DURATION = 0.32; // s
const CONTACT_START = 0.03; // s after the swing starts
export const CONTACT_END = 0.27;
export const IDEAL_CONTACT = 0.14;
const REACH = 1.05; // m, horizontal, feet to ball
/** Humans get a little more reach than the CPU: reading depth on a screen is harder than in life. */
const HUMAN_REACH = 1.25;
const ASSIST_STRENGTH = 0.85;
/** Assist lets go when the ball is this close, so it never walks you into the ball. */
const ASSIST_RELEASE = 1.6;
const CONTACT_MIN_Y = 0.1;
const CONTACT_MAX_Y = 2.8;
const BODY_RADIUS = 0.22;
const BODY_HEIGHT = 1.75;
const DEAD_TIME = 1.6;
const GAME_OVER_TIME = 3.2;
export const CPU_SERVE_DELAY = 1.1;
/** The serve: the ball is held here in front of the server (metres, their own frame), then dropped. */
export const SERVE_HOLD = { right: 0.2, up: 1.08, forward: 0.4 } as const;
/** Height at which the paddle meets the dropped ball: below the waist, as the rules ask. */
export const SERVE_CONTACT_Y = 0.75;
/** Where someone holds the ball to serve (see SERVE_HOLD) and hits it, for their size. */
export interface ServeReach {
  right: number;
  up: number;
  forward: number;
  contact: number;
}
/** Sideways speed while waiting for the serve, m/s. */
const SERVER_SLIDE = 2.5;
const RECEIVER_SLIDE = 3.2;
/** How far the receiver may stand past the centre line, and outside the sideline. */
const RECEIVER_PAST_CENTRE = 0.6;
const RECEIVER_PAST_SIDELINE = 1;
/** Changing ends: walking pace, m/s, and how far outside the net posts they pass. */
const SWITCH_SPEED = 2.1;
/** Everyone stands in their new places this long before the serve, seconds (their names show). */
export const SWITCH_REST = 2.5;
const SWITCH_WIDE = 1.2;
const NET_GAP = 0.25; // players can't get closer to the net than this

export interface PlayerSim {
  id: PlayerId;
  team: TeamId;
  pos: Vec3;
  vel: Vec3;
  /** Sim time the current/last swing started. */
  swingStart: number;
  swingButton: ShotButton | null;
  /** Whether the current swing has already struck the ball. */
  swingConnected: boolean;
  human: boolean;
}

export type GameEvent =
  | { type: 'paddle'; player: PlayerId; shot: ShotType; grade: TimingGrade; speed: number }
  | { type: 'whiff'; player: PlayerId }
  | { type: 'bounce'; at: Vec3 }
  | { type: 'net' }
  | { type: 'netCord' }
  | { type: 'rule'; event: RuleEvent };

/** 'switching': between points, everyone walks round the net to the other end. */
export type GamePhase = 'preServe' | 'inPlay' | 'dead' | 'switching' | 'over';

/** One ball-flight sample for anticipation (AI, assist). */
export interface BallSample {
  t: number;
  p: Vec3;
  v: Vec3;
  /** Bounces since the last hit, at this sample. */
  bounces: number;
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const pathLength = (p: Vec3[]) => p.slice(1).reduce((sum, q, i) => sum + dist(p[i]!, q), 0);

/** Where a player will meet the ball: see Game.expectedContact. */
export interface ExpectedContact {
  t: number;
  at: Vec3;
  /** From the player's feet, m. */
  distance: number;
}
/** How far ahead a player starts getting ready for the ball, s. */
const ANTICIPATE = 0.6;

/** How far away a ball at this height and offset is, or null if it's out of the player's reach. */
function reachTo(p: PlayerSim, y: number, dx: number, dz: number, stretch = 1): number | null {
  if (y < CONTACT_MIN_Y || y > CONTACT_MAX_Y) return null;
  const reach = (y > 2.1 ? 0.85 : 1) * (p.human ? HUMAN_REACH : REACH);
  const away = Math.hypot(dx, dz);
  return away > reach * stretch ? null : away;
}
/** Whether the ball is still coming closer (one right beside you is close enough). */
const stillClosing = (away: number, dx: number, dz: number, v: Vec3): boolean =>
  away > 0.5 && (dx * v.x + dz * v.z) / away < -0.5;

/** Timing grade from how far into the swing the ball was struck. */
export function gradeFor(sinceSwingStart: number): TimingGrade {
  const d = sinceSwingStart - IDEAL_CONTACT;
  if (Math.abs(d) < 0.035) return 'perfect';
  if (Math.abs(d) < 0.075) return 'good';
  // Contact late in the swing means the player swung too early, and vice versa.
  return d > 0 ? 'early' : 'late';
}

/** Which shot a button produces in context. */
export function shotFor(button: ShotButton, playerZ: number, ballY: number): ShotType {
  const depth = Math.abs(playerZ);
  if (button === 'dink') return depth > COURT.kitchenDepth + 1.8 ? 'drop' : 'dink';
  if (button === 'lob') return 'lob';
  if (ballY > 1.7 && depth < COURT.kitchenDepth + 3.2) return 'smash';
  if (depth < COURT.kitchenDepth + 1.2) return 'speedup';
  return 'drive';
}

/** Player-frame aim from a world-space move direction. Forward = toward the opponent = deeper. */
export function aimFromMove(side: Side, move: { x: number; z: number }): Aim {
  const s = sideSign(side);
  return { right: clamp(move.x * s, -1, 1), forward: clamp(-move.z * s, -1, 1) };
}

export class Game {
  readonly config: GameConfig;
  readonly match: Match;
  readonly players: PlayerSim[];
  readonly params: PhysicsParams;
  ball: BallState;
  phase: GamePhase = 'preServe';
  t = 0;
  /** Increments on every paddle contact (serve included). */
  shotId = 0;
  lastHit: {
    player: PlayerId;
    t: number;
    /** Where the ball was struck. */
    at: Vec3;
    shot: ShotType;
    grade: TimingGrade;
  } | null = null;
  message = '';
  /** Events from the most recent step. */
  events: GameEvent[] = [];
  /** Time spent in the current preServe phase. */
  preServeTime = 0;

  private rng: Rng;
  private ai: (AIController | null)[];
  /** Silent CPU "pilots" for humans, used only for movement assist. */
  private assist: (AIController | null)[];
  private deadTimer = 0;
  /** The serve under way: the ball has left the server's hand and is falling to the paddle. */
  private drop: { t: number; button: ShotButton; aim: Aim } | null = null;
  private prediction: { shotId: number; samples: BallSample[] } | null = null;
  private landing: { shotId: number; at: Vec3 | null } | null = null;
  private lastHitterTeam: TeamId | null = null;
  /** The rules have changed ends, but the players haven't set off yet. */
  private switchDue = false;
  /** Everyone's way round the net while they change ends. */
  private walk: { t: number; seconds: number; paths: Vec3[][] } | null = null;

  private heights: readonly number[] = [];

  constructor(config: Partial<GameConfig> = {}) {
    const slots: Slot[] = config.slots ?? [
      { kind: 'human' },
      { kind: 'cpu', difficulty: 'medium' },
    ];
    const format = slots.length === 4 ? 'doubles' : 'singles';
    this.config = {
      match: { ...DEFAULT_MATCH, ...config.match, format },
      slots,
      seed: config.seed ?? 1226,
      physics: config.physics,
      movementAssist: config.movementAssist ?? true,
    };
    this.params = config.physics ?? { ...DEFAULT_PHYSICS };
    this.rng = createRng(this.config.seed);
    this.match = new Match(this.config.match);
    this.players = slots.map((slot, id) => ({
      id,
      team: this.match.teamOf(id),
      pos: vec(),
      vel: vec(),
      swingStart: -Infinity,
      swingButton: null,
      swingConnected: false,
      human: slot.kind === 'human',
    }));
    this.ai = slots.map((slot, id) =>
      slot.kind === 'cpu'
        ? new AIController(id, slot.difficulty, createRng(this.config.seed * 31 + id * 7 + 1))
        : null,
    );
    this.assist = slots.map((slot, id) =>
      slot.kind === 'human'
        ? new AIController(id, 'hard', createRng(this.config.seed * 17 + id))
        : null,
    );
    this.ball = makeBall(vec(0, -10, 0));
    this.setupServe();
  }

  /**
   * How high each player holds and hits the ball to serve, as a share of an adult: children do it
   * lower. It changes nothing else: everyone runs and reaches the same.
   */
  setServeHeights(heights: readonly number[]): void {
    this.heights = heights;
    if (this.phase === 'preServe' && !this.drop)
      this.ball = makeBall(this.serveHold(this.match.state.server));
  }

  serveReach(p: PlayerId): ServeReach {
    const k = this.heights[p] ?? 1;
    const { right, up, forward } = SERVE_HOLD;
    return { right: right * k, up: up * k, forward: forward * k, contact: SERVE_CONTACT_Y * k };
  }

  /** Turn movement assist on or off mid-game. */
  setMovementAssist(on: boolean): void {
    this.config.movementAssist = on;
  }

  // ---------- Queries used by AI, render and UI ----------

  sideOf(p: PlayerId): Side {
    const side = this.match.sideOfPlayer(p);
    return this.switchDue ? otherSide(side) : side;
  }

  partnerOf(p: PlayerId): PlayerSim | null {
    return this.players.find((q) => q.team === this.players[p]!.team && q.id !== p) ?? null;
  }

  opponentsOf(p: PlayerId): PlayerSim[] {
    return this.players.filter((q) => q.team !== this.players[p]!.team);
  }

  /** True while ball is in play and struck. */
  get ballLive(): boolean {
    return this.phase === 'inPlay';
  }

  /** Predicted ball flight from now until it dies (second bounce, net, or 3 s). Cached per shot. */
  predict(): BallSample[] {
    return this.flight().filter((s) => s.t >= this.t - 1e-9);
  }

  /** The same from whenever it was first worked out, one sample a step. */
  private flight(): BallSample[] {
    if (this.prediction && this.prediction.shotId === this.shotId) return this.prediction.samples;
    const samples: BallSample[] = [];
    let b = this.ball;
    let t = this.t;
    let bounces = this.match.rally().bouncesSinceHit;
    for (let i = 0; i < 360; i++) {
      const res = stepBall(b, SIM_DT, this.params, t);
      b = res.ball;
      t += SIM_DT;
      let stop = false;
      for (const e of res.events) {
        if (e.type === 'bounce') bounces++;
        if (e.type === 'net') stop = true;
      }
      samples.push({ t, p: { ...b.p }, v: { ...b.v }, bounces });
      if (stop || bounces >= 2) break;
    }
    this.prediction = { shotId: this.shotId, samples };
    return samples;
  }

  /**
   * When and where a player will meet the ball in flight, if they carry on as they are: during a
   * swing, the moment it will strike; before one, the ball's closest point, if that's soon and
   * they're allowed to play it there. For showing the swing; it changes nothing in the game.
   */
  expectedContact(id: PlayerId): ExpectedContact | null {
    const p = this.players[id]!;
    if (this.phase !== 'inPlay' || p.team === this.lastHitterTeam) return null;
    const since = this.t - p.swingStart;
    const swinging = p.swingButton !== null && !p.swingConnected && since <= CONTACT_END;
    const samples = this.flight();
    if (!samples.length) return null;
    const mustBounce = this.match.rally().shotsMade < 3;
    const first = Math.max(0, Math.round((this.t - samples[0]!.t) / SIM_DT) + 1);
    for (let i = first; i < samples.length; i++) {
      const s = samples[i]!;
      const ahead = s.t - this.t;
      const into = s.t - p.swingStart;
      if (swinging ? into > CONTACT_END : ahead > ANTICIPATE || s.bounces >= 2) return null;
      if (swinging ? into < CONTACT_START : mustBounce && s.bounces === 0) continue;
      if (sideOf(s.p.z) !== this.sideOf(id)) continue;
      const lead = swinging ? ahead : Math.min(ahead, 0.3);
      const dx = s.p.x - p.pos.x - p.vel.x * lead;
      const dz = s.p.z - p.pos.z - p.vel.z * lead;
      const d = reachTo(p, s.p.y, dx, dz, swinging ? 1 : 1.5);
      if (d === null) continue;
      if (stillClosing(d, dx, dz, s.v) && !(swinging && into >= CONTACT_END - SIM_DT)) continue;
      return { t: s.t, at: s.p, distance: d };
    }
    return null;
  }

  /** First predicted bounce of the ball in flight, for the landing marker. */
  predictedLanding(): Vec3 | null {
    if (this.phase !== 'inPlay') return null;
    const bouncesNow = this.match.rally().bouncesSinceHit;
    if (bouncesNow > 0) return null;
    // It doesn't move until the next shot.
    if (this.landing?.shotId !== this.shotId) {
      const s = this.predict().find((x) => x.bounces > bouncesNow);
      this.landing = { shotId: this.shotId, at: s ? { x: s.p.x, y: 0, z: s.p.z } : null };
    }
    return this.landing.at;
  }

  /** What a CPU chose to do after the last point (null for people, and during play). */
  afterPointOf(p: PlayerId): AfterPoint | null {
    if (this.phase !== 'dead') return null;
    return this.ai[p]?.afterPoint ?? null;
  }

  /** The player whose serve it is, if we're waiting on a serve. */
  waitingServer(): PlayerId | null {
    return this.phase === 'preServe' ? this.match.state.server : null;
  }

  /** The player who will receive this serve, while we wait for it. */
  waitingReceiver(): PlayerId | null {
    return this.phase === 'preServe' ? this.match.receiver() : null;
  }

  /** Where the server holds the ball: out in front, above the paddle. */
  serveHold(p: PlayerId): Vec3 {
    const s = sideSign(this.sideOf(p));
    const { x, z } = this.players[p]!.pos;
    const r = this.serveReach(p);
    return vec(x + r.right * s, r.up, z - r.forward * s);
  }

  /** Ends have just changed, and the next serve hasn't been struck. */
  freshEnds = false;

  /** How far round the net everyone is, 0..1 (1 = in their new places); null when not changing ends. */
  get switchProgress(): number | null {
    return this.walk ? Math.min(1, this.walk.t / this.walk.seconds) : null;
  }

  /** Seconds since the server let go of the ball; null while it's still in the hand. */
  get dropTime(): number | null {
    return this.drop ? this.t - this.drop.t : null;
  }

  // ---------- Stepping ----------

  /** Advance one fixed step. `inputs[id]` supplies actions for human players. */
  step(inputs: (Actions | undefined)[] = [], dt = SIM_DT): void {
    this.events = [];
    this.t += dt;
    if (this.phase === 'switching') {
      this.stepSwitch(dt);
      return;
    }
    const actions = this.players.map((p) =>
      p.human ? this.humanActions(p, inputs[p.id]) : this.ai[p.id]!.decide(this, p),
    );

    switch (this.phase) {
      case 'over':
        for (const p of this.players) this.movePlayer(p, NO_ACTIONS, dt);
        this.stepBallOnly(dt);
        return;
      case 'dead':
        for (const p of this.players) this.movePlayer(p, actions[p.id]!, dt);
        this.stepBallOnly(dt);
        this.deadTimer -= dt;
        if (this.deadTimer <= 0) {
          this.match.nextRally();
          const from = this.players.map((p) => ({ ...p.pos }));
          const walk = this.switchDue;
          this.switchDue = false;
          this.setupServe();
          if (walk) this.beginSwitch(from);
        }
        return;
      case 'preServe':
        this.preServeTime += dt;
        this.stepPreServe(actions, dt);
        return;
      case 'inPlay':
        this.stepInPlay(actions, dt);
        return;
    }
  }

  /** A human's input, with movement assist filling in when they aren't steering. */
  private humanActions(p: PlayerSim, input: Actions | undefined): Actions {
    const a = input ?? NO_ACTIONS;
    const pilot = this.assist[p.id];
    if (!pilot) return a;
    // Always let the pilot think, so it's ready when needed; only its movement is ever used.
    const suggestion = pilot.decide(this, p);
    if (!this.config.movementAssist || this.phase !== 'inPlay') return a;
    if (Math.hypot(a.move.x, a.move.z) > 0.1) return a;
    const rally = this.match.rally();
    if (rally.hitterTeam === null || rally.hitterTeam === p.team) return a;
    if (Math.hypot(this.ball.p.x - p.pos.x, this.ball.p.z - p.pos.z) < ASSIST_RELEASE) return a;
    return {
      ...a,
      move: { x: suggestion.move.x * ASSIST_STRENGTH, z: suggestion.move.z * ASSIST_STRENGTH },
    };
  }

  /**
   * Before the serve: the server and the receiver may move left and right. The server holds the
   * ball above the paddle; a shot button lets it drop, and the paddle meets it on the way down.
   */
  private stepPreServe(actions: Actions[], dt: number): void {
    const server = this.players[this.match.state.server]!;
    const receiver = this.players[this.match.receiver()]!;
    const side = this.sideOf(server.id);
    this.slide(receiver, actions[receiver.id]!.move.x, dt);

    if (!this.drop) {
      const a = actions[server.id]!;
      this.slide(server, a.move.x, dt);
      this.ball = makeBall(this.serveHold(server.id));
      const button = SHOT_BUTTONS.find((b) => a[b]);
      if (!button) return;
      server.vel = vec(); // feet still for the serve
      this.drop = { t: this.t, button, aim: aimFromMove(side, a.move) };
      return;
    }

    const since = this.t - this.drop.t;
    const hold = this.serveHold(server.id);
    const { contact } = this.serveReach(server.id);
    const y = hold.y - 0.5 * this.params.gravity * since * since;
    // Start the swing so its ideal moment is when the ball reaches the paddle.
    const fall = Math.sqrt((2 * (hold.y - contact)) / this.params.gravity);
    if (since >= fall - IDEAL_CONTACT && server.swingButton === null) {
      server.swingStart = this.drop.t + fall - IDEAL_CONTACT;
      server.swingButton = this.drop.button;
      server.swingConnected = true;
    }
    this.ball = makeBall({ ...hold, y: Math.max(y, contact) });
    if (since >= fall) this.serve(server, this.drop.button, this.drop.aim);
  }

  /** Sideways steps along the baseline: the server within their half, the receiver a bit wider. */
  private slide(p: PlayerSim, moveX: number, dt: number): void {
    const serving = p.id === this.match.state.server;
    const side = this.sideOf(p.id);
    // The receiver stands diagonally opposite: the same-named half as the server's.
    const hs = courtHalfSign(side, this.match.state.court[this.match.state.server]!);
    const inner = serving ? 0.15 : -RECEIVER_PAST_CENTRE;
    const outer = serving ? HALF_WIDTH - 0.15 : HALF_WIDTH + RECEIVER_PAST_SIDELINE;
    const want = clamp(moveX, -1, 1) * (serving ? SERVER_SLIDE : RECEIVER_SLIDE);
    p.vel.x += clamp(want - p.vel.x, -PLAYER_ACCEL * dt, PLAYER_ACCEL * dt);
    p.vel.z = 0;
    const x = p.pos.x + p.vel.x * dt;
    p.pos.x = clamp(x, Math.min(hs * inner, hs * outer), Math.max(hs * inner, hs * outer));
    if (p.pos.x !== x) p.vel.x = 0;
  }

  private serve(server: PlayerSim, button: ShotButton, aim: Aim): void {
    const side = this.sideOf(server.id);
    const half = this.match.state.court[server.id]!;
    const type: ShotType =
      button === 'dink' ? 'serveSoft' : button === 'drive' ? 'serveDeep' : 'serveLob';
    this.drop = null;
    this.handleRule(this.match.serve(server.id));
    if (this.phase !== 'preServe') return;
    const grade: TimingGrade = server.human ? 'good' : this.ai[server.id]!.serveGrade();
    const target = serveTarget(side, half, type, aim);
    this.launch(server, { ...this.ball.p }, target, type, grade);
    this.phase = 'inPlay';
    this.freshEnds = false;
  }

  private stepInPlay(actions: Actions[], dt: number): void {
    // 1. Movement and swing starts
    for (const p of this.players) {
      const a = actions[p.id]!;
      this.movePlayer(p, a, dt);
      const button = SHOT_BUTTONS.find((b) => a[b]);
      if (button && this.t - p.swingStart >= SWING_DURATION) {
        p.swingStart = this.t;
        p.swingButton = button;
        p.swingConnected = false;
      }
    }

    // 2. Ball physics and the rules it triggers
    const res = stepBall(this.ball, dt, this.params, this.t);
    this.ball = res.ball;
    for (const e of res.events) {
      if (e.type === 'bounce') {
        this.events.push({ type: 'bounce', at: e.at });
        this.handleRule(this.match.bounce(e.at));
      } else if (e.type === 'net') {
        this.events.push({ type: 'net' });
        this.handleRule(this.match.net());
      } else {
        this.events.push({ type: 'netCord' });
        this.message += ' · net cord!';
      }
      if (this.phase !== 'inPlay') return;
    }

    // 3. Paddle contact
    for (const p of this.players) {
      if (this.phase !== 'inPlay') return;
      if (this.tryContact(p, actions[p.id]!)) break;
    }

    this.missedSwings(dt);
    if (this.phase === 'inPlay') this.bodyHits();
    if (this.phase === 'inPlay') this.watchFeet();
  }

  /** Swings that ended without meeting the ball. */
  private missedSwings(dt: number): void {
    for (const p of this.players) {
      const since = this.t - p.swingStart;
      if (p.swingButton && !p.swingConnected && since >= CONTACT_END && since < CONTACT_END + dt)
        this.events.push({ type: 'whiff', player: p.id });
    }
  }

  /** The ball striking a player's body. */
  private bodyHits(): void {
    if (!this.lastHit || this.t - this.lastHit.t <= 0.12) return;
    const { x, y, z } = this.ball.p;
    if (y >= BODY_HEIGHT || y <= 0.08) return;
    for (const p of this.players) {
      if (p.team === this.lastHitterTeam) continue;
      // A player mid-swing gets the paddle there first.
      const since = this.t - p.swingStart;
      if (p.swingButton && !p.swingConnected && since >= 0 && since <= CONTACT_END) continue;
      if (Math.hypot(x - p.pos.x, z - p.pos.z) >= BODY_RADIUS + this.params.ballRadius) continue;
      this.handleRule(this.match.bodyHit(p.id));
      return;
    }
  }

  /** Feet, for momentum into the kitchen after a volley. */
  private watchFeet(): void {
    for (const p of this.players) {
      this.handleRule(this.match.playerFoot(p.id, p.pos, this.t));
      if (this.phase !== 'inPlay') return;
    }
  }

  /** Strike the ball if this player's swing is in its contact window and the ball is in reach. */
  private tryContact(p: PlayerSim, a: Actions): boolean {
    if (!p.swingButton || p.swingConnected) return false;
    const since = this.t - p.swingStart;
    if (since < CONTACT_START || since > CONTACT_END) return false;
    if (p.team === this.lastHitterTeam) return false;
    const b = this.ball.p;
    const side = this.sideOf(p.id);
    if (sideOf(b.z) !== side) return false;
    const dx = b.x - p.pos.x;
    const dz = b.z - p.pos.z;
    const away = reachTo(p, b.y, dx, dz);
    if (away === null) return false;
    // While the ball is still coming closer, wait for it (unless the swing is about to finish):
    // contact happens at the ball's closest point, and timing is judged there.
    if (stillClosing(away, dx, dz, this.ball.v) && since < CONTACT_END - SIM_DT) return false;

    // Rules first: a volley might be illegal.
    const evs = this.match.hit(p.id, p.pos, this.t);
    p.swingConnected = true;
    this.handleRule(evs);
    if (this.phase !== 'inPlay') return true;

    const grade = gradeFor(since);
    const shot = shotFor(p.swingButton, p.pos.z, b.y);
    const target = rallyTarget(side, shot, aimFromMove(side, a.move));
    this.launch(p, { ...b }, target, shot, grade);
    return true;
  }

  private launch(p: PlayerSim, from: Vec3, target: Vec3, shot: ShotType, grade: TimingGrade): void {
    const solved = solveShot(from, target, SHOT_PROFILES[shot], this.params);
    const scale = this.ai[p.id]?.errorScale ?? 1;
    const movement = Math.hypot(p.vel.x, p.vel.z) / PLAYER_MAX_SPEED;
    const v = applyShotError(from, solved.v, { grade, difficultyScale: scale, movement }, this.rng);
    this.ball = makeBall(from, v, solved.w);
    this.shotId++;
    this.lastHitterTeam = p.team;
    this.lastHit = { player: p.id, t: this.t, at: from, shot, grade };
    this.message = `${SHOT_LABELS[shot]} · ${grade}`;
    this.events.push({
      type: 'paddle',
      player: p.id,
      shot,
      grade,
      speed: Math.hypot(v.x, v.y, v.z),
    });
  }

  private stepBallOnly(dt: number): void {
    if (this.ball.p.y < -1) return;
    const res = stepBall(this.ball, dt, this.params, this.t);
    this.ball = res.ball;
    for (const e of res.events) {
      if (e.type === 'bounce') this.events.push({ type: 'bounce', at: e.at });
      if (e.type === 'net') this.events.push({ type: 'net' });
    }
  }

  private movePlayer(p: PlayerSim, a: Actions, dt: number): void {
    let mx = a.move.x;
    let mz = a.move.z;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const maxSpeed = PLAYER_MAX_SPEED * (p.human ? 1 : this.ai[p.id]!.speedFactor);
    const tx = mx * maxSpeed;
    const tz = mz * maxSpeed;
    const dvx = tx - p.vel.x;
    const dvz = tz - p.vel.z;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = PLAYER_ACCEL * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    p.vel.x += dvx * k;
    p.vel.z += dvz * k;
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;

    const s = sideSign(this.sideOf(p.id));
    if (p.pos.z * s < NET_GAP) {
      p.pos.z = NET_GAP * s;
      p.vel.z = 0;
    }
    p.pos.x = clamp(p.pos.x, -HALF_WIDTH - 2.5, HALF_WIDTH + 2.5);
    p.pos.z = clamp(p.pos.z, -HALF_LENGTH - 3.5, HALF_LENGTH + 3.5);
  }

  /** Put everyone in position for the next serve. */
  private setupServe(): void {
    const st = this.match.state;
    if (st.over) {
      this.phase = 'over';
      return;
    }
    this.phase = 'preServe';
    this.preServeTime = 0;
    this.lastHit = null;
    this.lastHitterTeam = null;
    this.prediction = null;
    this.landing = null;
    this.drop = null;
    const server = st.server;
    const sSide = this.sideOf(server);
    const half = st.court[server]!;
    const rSide = otherSide(sSide);
    const receiver = this.match.receiver();
    for (const p of this.players) {
      p.vel = vec();
      p.swingButton = null;
      p.swingConnected = false;
      p.swingStart = -Infinity;
      const side = this.sideOf(p.id);
      const s = sideSign(side);
      const myHalf = st.court[p.id]!;
      const hx = courtHalfSign(side, myHalf);
      if (p.id === server)
        p.pos = vec(courtHalfSign(sSide, half) * 1.3, 0, s * (HALF_LENGTH + 0.45));
      else if (p.id === receiver)
        p.pos = vec(courtHalfSign(rSide, half) * 1.5, 0, s * (HALF_LENGTH - 0.1));
      else if (side === sSide) p.pos = vec(hx * 1.6, 0, s * (HALF_LENGTH - 0.3));
      else p.pos = vec(hx * 1.5, 0, s * (COURT.kitchenDepth + 0.3));
    }
    // Show the ball in the server's hand.
    this.ball = makeBall(this.serveHold(server));
    this.message = '';
  }

  /** Send everyone from where they were, round the net posts, to their places for the next serve. */
  private beginSwitch(from: Vec3[]): void {
    const paths = this.players.map((p, i) => {
      const s = sideSign(this.sideOf(p.id)); // the end they're going to
      // Each team goes round its own post, partners one outside the other.
      const partner = this.partnerOf(p.id);
      const lane = -s * (HALF_WIDTH + SWITCH_WIDE + (partner && partner.id < p.id ? 0.9 : 0));
      return [from[i]!, vec(lane, 0, -s * 1.4), vec(lane, 0, s * 1.4), { ...p.pos }];
    });
    const seconds = Math.max(...paths.map(pathLength)) / SWITCH_SPEED;
    this.walk = { t: 0, seconds, paths };
    this.phase = 'switching';
    this.freshEnds = true;
    this.stepSwitch(0);
  }

  private stepSwitch(dt: number): void {
    const walk = this.walk!;
    walk.t += dt;
    this.players.forEach((p, i) => {
      const path = walk.paths[i]!;
      let left = Math.min(walk.t * SWITCH_SPEED, pathLength(path));
      let k = 0;
      while (k < path.length - 2 && left > dist(path[k]!, path[k + 1]!)) {
        left -= dist(path[k]!, path[k + 1]!);
        k++;
      }
      const [a, b] = [path[k]!, path[k + 1]!];
      const d = dist(a, b) || 1;
      const u = Math.min(1, left / d);
      const pace = k === path.length - 2 && u >= 1 ? 0 : SWITCH_SPEED;
      p.pos = vec(a.x + (b.x - a.x) * u, 0, a.z + (b.z - a.z) * u);
      p.vel = vec(((b.x - a.x) / d) * pace, 0, ((b.z - a.z) / d) * pace);
    });
    if (walk.t < walk.seconds) return;
    this.players.forEach((p, i) => {
      p.pos = { ...walk.paths[i]!.at(-1)! };
      p.vel = vec();
    });
    if (walk.t < walk.seconds + SWITCH_REST) return;
    this.walk = null;
    this.phase = 'preServe';
    this.preServeTime = 0;
  }

  private handleRule(events: RuleEvent[]): void {
    let ended = false;
    let text = '';
    for (const e of events) {
      this.events.push({ type: 'rule', event: e });
      if (e.type === 'fault') {
        ended = true;
        text = FAULT_TEXT[e.reason];
      }
      if (e.type === 'switchEnds') this.switchDue = true;
      if (e.type === 'gameOver') text += ` · Game ${e.score[0]}-${e.score[1]}`;
      if (e.type === 'matchOver') text += ' · Match over';
    }
    if (!ended) return;
    this.message = text;
    if (this.match.state.over) {
      this.phase = 'over';
      return;
    }
    const gameEnded = events.some((e) => e.type === 'gameOver');
    this.phase = 'dead';
    this.deadTimer = gameEnded ? GAME_OVER_TIME : DEAD_TIME;
  }
}

const SHOT_LABELS: Readonly<Record<ShotType, string>> = {
  dink: 'Dink',
  drop: 'Drop',
  drive: 'Drive',
  speedup: 'Speed-up',
  lob: 'Lob',
  smash: 'Smash',
  serveSoft: 'Soft serve',
  serveDeep: 'Deep serve',
  serveLob: 'Lob serve',
};
