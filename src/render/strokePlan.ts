/**
 * Decides what each player's swing looks like from what's going on in the game: which side the ball
 * is coming to, when it will be struck and where, and how big a swing the shot needs. It only
 * watches: nothing here changes the game.
 */
import { COURT, sideSign } from '../sim/court';
import {
  type Game,
  IDEAL_CONTACT,
  CONTACT_END,
  SERVE_CONTACT_Y,
  SERVE_HOLD,
  type PlayerSim,
  shotFor,
} from '../sim/game';
import type { ShotType } from '../sim/shots';
import type { Vec3 } from '../sim/vec';
import { FIRST_TAU, LAST_TAU, READY_TAU, type Stroke, type StrokeKind } from './strokes';

/** Backswing, follow-through and extra height at the finish for each shot. */
export const STROKE_SIZE: Record<ShotType, readonly [number, number, number]> = {
  drive: [1, 1, 0],
  smash: [1, 1, 0],
  speedup: [0.55, 0.65, 0],
  drop: [0.5, 0.5, 0.05],
  dink: [0.32, 0.36, 0.04],
  lob: [0.6, 0.8, 0.22],
  serveSoft: [0.75, 0.75, 0],
  serveDeep: [1, 1, 0],
  serveLob: [0.9, 1, 0.12],
};
/** A ball met above this is hit overhead, m. */
const OVERHEAD_Y = 1.68;
/** The furthest a player's body turns from the net to watch the ball, radians. */
const WATCH = 0.6;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

class PlayerPlan {
  readonly stroke: Stroke = {
    id: 0,
    kind: 'forehand',
    tau: 0,
    back: 1,
    follow: 1,
    lift: 0,
    at: { x: 0, y: 0, z: 0 },
  };
  private readonly at: Vec3 = { x: 0, y: 0, z: 0 };
  /** Standing ready, turned and waiting, swinging, or following through. */
  private stage: 'ready' | 'waiting' | 'swinging' | 'struck' = 'ready';
  private hit: Game['lastHit'] = null;
  /** When the ball was, or will be, struck. */
  private strike = 0;
  /** From the feet to the ball when it was struck. */
  private offX = 0;
  private offZ = 0;
  /** Which swing (by its start) is being shown. */
  private swing = -Infinity;
  private yaw: number | null = null;
  private last = 0;

  constructor(
    private game: Game,
    private p: PlayerSim,
  ) {}

  /** The stroke to show at sim time `t`, with this player's feet at `feet`; null to stand ready. */
  update(t: number, feet: Vec3): Stroke | null {
    const { game, p, stroke } = this;
    const dt = clamp(t - this.last, 0, 0.1);
    this.last = t;
    const drop = game.waitingServer() === p.id ? game.dropTime : null;
    if (drop !== null) {
      const fall = Math.sqrt((2 * (SERVE_HOLD.up - SERVE_CONTACT_Y)) / game.params.gravity);
      const s = sideSign(game.sideOf(p.id));
      this.enter('swinging', 'serve');
      this.strike = game.t - drop + fall;
      this.meet(feet.x + SERVE_HOLD.right * s, SERVE_CONTACT_Y, feet.z - SERVE_HOLD.forward * s);
      this.size('serveDeep', 1);
      stroke.tau = Math.min(0, t - this.strike);
      return stroke;
    }

    const { lastHit } = game;
    if (lastHit?.player === p.id && lastHit !== this.hit) {
      // Struck: from here on it's a follow-through, wherever the feet go.
      this.offX = lastHit.at.x - p.pos.x;
      this.offZ = lastHit.at.z - p.pos.z;
      this.strike = lastHit.t;
      this.swing = p.swingStart;
      this.enter('struck', this.stage === 'ready' ? this.sideFor(lastHit.at) : stroke.kind);
      this.at.y = lastHit.at.y;
    }
    this.hit = lastHit;
    const after = t - this.strike;
    if (this.stage === 'struck' && lastHit?.player === p.id && after < LAST_TAU) {
      this.meet(feet.x + this.offX, this.at.y, feet.z + this.offZ);
      this.size(lastHit.shot, 1);
      stroke.tau = after;
      return stroke;
    }

    const into = game.t - p.swingStart;
    const swinging = p.swingButton !== null && !p.swingConnected && into <= CONTACT_END;
    const next = game.expectedContact(p.id);
    if (swinging) {
      if (this.swing !== p.swingStart) {
        this.swing = p.swingStart;
        this.strike = p.swingStart + IDEAL_CONTACT;
        stroke.at = null;
        const usual = this.stage === 'waiting' ? stroke.kind : 'forehand';
        this.enter('swinging', next ? this.sideFor(next.at) : usual);
      }
      if (next) {
        this.strike = next.t;
        this.meet(next.at.x, next.at.y, next.at.z);
      }
      this.size(shotFor(p.swingButton!, p.pos.z, next?.at.y ?? 1), 1 - Math.exp(-dt * 30));
      const left = this.strike - t;
      // The swing takes just as long as there is, however early or late it was started.
      stroke.tau =
        left > 0 ? (READY_TAU * left) / Math.max(left, this.strike - p.swingStart) : -left;
      return stroke;
    }
    // A swing that found nothing carries on through.
    if (this.stage === 'swinging' && stroke.kind !== 'serve' && after < LAST_TAU) {
      stroke.tau = Math.max(after, 0);
      return stroke;
    }

    if (next && !this.partnerHas(next.distance)) {
      const kind = this.sideFor(next.at);
      this.enter('waiting', kind);
      const near = Math.abs(p.pos.z) < COURT.kitchenDepth + 1.5;
      this.size(kind === 'overhead' ? 'smash' : near ? 'speedup' : 'drive', 1 - Math.exp(-dt * 12));
      this.meet(next.at.x, next.at.y, next.at.z);
      stroke.tau = clamp(t - next.t, FIRST_TAU, READY_TAU);
      return stroke;
    }
    this.stage = 'ready';
    return null;
  }

  /**
   * Which way to face: toward the target, but in play never far from the net, so a ball going past
   * is on the left or the right rather than always straight ahead. Returns a point to look at.
   */
  facing(t: number, feet: Vec3, toward: Vec3, out: Vec3): Vec3 {
    const live = this.game.phase === 'inPlay';
    const dx = toward.x - feet.x;
    const dz = toward.z - feet.z;
    let want = dx * dx + dz * dz > 1e-4 ? Math.atan2(-dx, -dz) : (this.yaw ?? 0);
    if (live) {
      const net = sideSign(this.game.sideOf(this.p.id)) > 0 ? 0 : Math.PI;
      const most = this.stage !== 'ready' ? WATCH * 0.35 : WATCH;
      want = net + clamp(wrap(want - net), -most, most);
    }
    const dt = clamp(t - this.last, 0, 0.1);
    const now = this.yaw ?? want;
    this.yaw = now + wrap(want - now) * (1 - Math.exp(-dt * 11));
    out.x = feet.x - Math.sin(this.yaw);
    out.y = 0;
    out.z = feet.z - Math.cos(this.yaw);
    return out;
  }

  /** On to the next stage: a new stroke, unless this one is just carrying on. */
  private enter(stage: PlayerPlan['stage'], kind: StrokeKind): void {
    const order = { ready: 0, waiting: 1, swinging: 2, struck: 3 };
    if (kind !== this.stroke.kind || this.stage === 'ready' || order[stage] < order[this.stage])
      this.stroke.id++;
    this.stage = stage;
    this.stroke.kind = kind;
  }

  private meet(x: number, y: number, z: number): void {
    this.at.x = x;
    this.at.y = y;
    this.at.z = z;
    this.stroke.at = this.at;
  }

  private size(shot: ShotType, k: number): void {
    const [back, follow, lift] = STROKE_SIZE[shot];
    const s = this.stroke;
    s.back += (back - s.back) * k;
    s.follow += (follow - s.follow) * k;
    s.lift += (lift - s.lift) * k;
  }

  /** Forehand, backhand or overhead for a ball met here, without dithering between two. */
  private sideFor(at: Vec3): StrokeKind {
    const was = this.stage === 'waiting' ? this.stroke.kind : null;
    if (at.y > OVERHEAD_Y - (was === 'overhead' ? 0.15 : 0)) return 'overhead';
    const right = (at.x - this.p.pos.x) * sideSign(this.game.sideOf(this.p.id));
    // A ball straight at you is a backhand, as real players mostly take it.
    const edge = 0.02 + (was === 'forehand' ? -0.15 : was === 'backhand' ? 0.15 : 0);
    return right >= edge ? 'forehand' : 'backhand';
  }

  /** Whether the ball is better placed for this player's partner. */
  private partnerHas(distance: number): boolean {
    for (const q of this.game.players) {
      if (q.team !== this.p.team || q === this.p) continue;
      const theirs = this.game.expectedContact(q.id);
      if (theirs && theirs.distance < distance) return true;
    }
    return false;
  }
}

const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/** One for each player in a match. */
export const strokePlans = (game: Game): PlayerPlan[] =>
  game.players.map((p) => new PlayerPlan(game, p));
export type { PlayerPlan };
