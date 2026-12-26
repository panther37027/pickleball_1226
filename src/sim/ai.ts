/**
 * CPU player. Reads the game like a human would (with a reaction delay),
 * predicts where the ball will be, runs there, and times its swing. It uses
 * exactly the same Actions as a human, so it can't do anything a person can't.
 */
import { COURT, HALF_LENGTH, HALF_WIDTH, type Side, sideOf, sideSign } from './court';
import type { Actions, BallSample, Game, PlayerSim, ShotButton } from './game';
import { CPU_SERVE_DELAY, IDEAL_CONTACT, PLAYER_MAX_SPEED } from './game';
import { type Rng, createRng } from './rng';
import type { TimingGrade } from './shots';

export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export interface AIParams {
  /** Seconds after the opponent's hit before reacting. */
  reaction: number;
  /** Fraction of full running speed. */
  speed: number;
  /** Std dev of swing timing, s. */
  timingSigma: number;
  /** Shot error multiplier (1 = same as a human). */
  errorScale: number;
  /**
   * The same on the backhand. The running it saves makes for steadier shots, so this is set to
   * keep each level about as strong as when it always ran round to the forehand.
   */
  backhandError: number;
  /** 0..1: how often it goes for attacking shots. */
  aggression: number;
}

export const AI_LEVELS: Readonly<Record<Difficulty, AIParams>> = {
  easy: {
    reaction: 0.34,
    speed: 0.78,
    timingSigma: 0.055,
    errorScale: 1.6,
    backhandError: 1.6,
    aggression: 0.25,
  },
  medium: {
    reaction: 0.24,
    speed: 0.88,
    timingSigma: 0.04,
    errorScale: 1.15,
    backhandError: 2,
    aggression: 0.45,
  },
  hard: {
    reaction: 0.13,
    speed: 1.0,
    timingSigma: 0.022,
    errorScale: 0.7,
    backhandError: 0.95,
    aggression: 0.65,
  },
};

interface Plan {
  shotId: number;
  /** Where to stand at contact. */
  feet: { x: number; z: number };
  /** The forehand spot, which partners go by to settle whose ball it is. */
  spot: { x: number; z: number };
  backhand: boolean;
  /** Predicted contact time. */
  contactT: number;
  /** When to start the swing. */
  pressAt: number;
  button: ShotButton;
  aim: { right: number; forward: number };
  pressed: boolean;
}

/** Arm plus paddle: how far to the side of the feet the ball should pass, m. */
const SIDE_REACH = 0.65;
/** A backhand has to save this much running, m: most players would rather hit a forehand. */
const FOREHAND_FIRST = 1;
/** How much less exact a computer player's timing is on the backhand. */
const BACKHAND_TIMING = 1.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** What a CPU does between the end of a point and the next serve. */
export type AfterPoint = 'stay' | 'wander' | 'partner' | 'ball' | 'home';

/** One after-point plan: wait, then stroll somewhere at an easy pace. */
interface AfterPlan {
  kind: AfterPoint;
  start: number;
  delay: number;
  target: { x: number; z: number };
  urgency: number;
}

export class AIController {
  readonly params: AIParams;
  private plan: Plan | null = null;
  private serveDelay: number;
  private noPlanFor = -1;
  private after: AfterPlan | null = null;
  /** How far from the centre line to stand for this serve (serving or receiving). */
  private serveSpot: number | null = null;
  /**
   * Its own random numbers for what to do between points, so that choice never changes how
   * rallies play out (seeded from the main stream without drawing from it).
   */
  private idleRng: Rng;

  constructor(
    readonly player: number,
    readonly level: Difficulty,
    private rng: Rng,
  ) {
    this.params = AI_LEVELS[level];
    this.serveDelay = CPU_SERVE_DELAY;
    this.idleRng = createRng((rng.state ^ 0x9e3779b9) >>> 0);
  }

  /** How wild the next shot may be: a backhand is less accurate. */
  get errorScale(): number {
    return this.plan?.backhand ? this.params.backhandError : this.params.errorScale;
  }
  get speedFactor(): number {
    return this.params.speed;
  }

  serveGrade(): TimingGrade {
    const r = this.rng.next();
    const perfect = this.level === 'hard' ? 0.6 : this.level === 'medium' ? 0.4 : 0.2;
    return r < perfect ? 'perfect' : 'good';
  }

  /** What this CPU chose to do after the last point (null during play). For tests. */
  get afterPoint(): AfterPoint | null {
    return this.after?.kind ?? null;
  }

  decide(game: Game, me: PlayerSim): Actions {
    const side = game.sideOf(me.id);
    const none: Actions = { move: { x: 0, z: 0 }, dink: false, drive: false, lob: false };
    if (game.phase === 'dead') return this.betweenPoints(game, me, side, none);
    this.after = null;

    if (game.phase !== 'preServe') this.serveSpot = null;
    if (game.phase === 'preServe') {
      this.plan = null;
      if (game.waitingServer() === me.id && game.dropTime !== null) return none;
      if (game.waitingServer() === me.id && game.preServeTime >= this.serveDelay) {
        this.serveDelay = CPU_SERVE_DELAY + this.rng.range(0, 0.6);
        const r = this.rng.next();
        const button: ShotButton = r < 0.65 ? 'drive' : r < 0.85 ? 'dink' : 'lob';
        const aim = { right: this.rng.range(-0.7, 0.7), forward: this.rng.range(-0.6, 0.6) };
        return {
          move: this.worldFromAim(side, aim),
          dink: button === 'dink',
          drive: button === 'drive',
          lob: button === 'lob',
        };
      }
      return this.shuffle(game, me);
    }
    if (game.phase !== 'inPlay') return none;

    const rally = game.match.rally();
    const incoming = rally.hitterTeam !== null && rally.hitterTeam !== me.team;

    if (!incoming) {
      this.plan = null;
      return this.moveToward(me, this.homeSpot(game, me, side), 1);
    }

    // React only after the reaction delay.
    const hitT = game.lastHit?.t ?? 0;
    if (game.t < hitT + this.params.reaction) {
      return this.moveToward(me, this.homeSpot(game, me, side), 0.5);
    }

    if (!this.plan || this.plan.shotId !== game.shotId) {
      if (this.noPlanFor !== game.shotId) {
        this.plan = this.makePlan(game, me, side);
        if (!this.plan) this.noPlanFor = game.shotId;
      }
    }
    const plan = this.plan;
    if (!plan || plan.shotId !== game.shotId)
      return this.moveToward(me, this.homeSpot(game, me, side), 0.8);

    // Doubles: only one partner goes for the ball.
    const partner = game.partnerOf(me.id);
    if (partner && !this.isMine(game, me, partner, plan)) {
      return this.moveToward(me, this.homeSpot(game, me, side), 1);
    }

    if (!plan.pressed && game.t >= plan.pressAt) {
      plan.pressed = true;
      return {
        move: this.worldFromAim(side, plan.aim),
        dink: plan.button === 'dink',
        drive: plan.button === 'drive',
        lob: plan.button === 'lob',
      };
    }
    // Hold the aim through the contact window so the shot goes where intended.
    if (plan.pressed && game.t <= plan.contactT + 0.1) {
      return { move: this.worldFromAim(side, plan.aim), dink: false, drive: false, lob: false };
    }
    return this.moveToward(me, plan.feet, 1);
  }

  /**
   * Between points, people don't all trot back to the same spots in step. Each CPU picks
   * something to do (stand still, wander a few steps, go to its partner, step toward where the
   * ball ended up, or head back to position), after a short random pause, at an easy pace.
   */
  private betweenPoints(game: Game, me: PlayerSim, side: Side, none: Actions): Actions {
    if (!this.after) {
      const s = sideSign(side);
      const partner = game.partnerOf(me.id);
      const ball = game.ball.p;
      const ballMine = ball.y > -1 && sideOf(ball.z) === side;
      const r = this.idleRng.next();
      let kind: AfterPoint;
      let target = { x: me.pos.x, z: me.pos.z };
      if (r < 0.2) kind = 'stay';
      else if (r < 0.45) {
        kind = 'wander';
        target = {
          x: me.pos.x + this.idleRng.range(-1.5, 1.5),
          z: me.pos.z + this.idleRng.range(-1.2, 1.2),
        };
      } else if (r < 0.62 && partner) {
        // Meet the partner (a word, a paddle tap): stop a little short of them.
        kind = 'partner';
        const dx = partner.pos.x - me.pos.x;
        const dz = partner.pos.z - me.pos.z;
        const d = Math.hypot(dx, dz);
        const k = d > 0.8 ? (d - 0.7) / (2 * d) : 0; // meet in the middle
        target = { x: me.pos.x + dx * k, z: me.pos.z + dz * k };
      } else if (r < 0.78 && ballMine) {
        // A few steps toward where the ball ended up, as if to fetch it.
        kind = 'ball';
        const dx = ball.x - me.pos.x;
        const dz = ball.z - me.pos.z;
        const d = Math.hypot(dx, dz);
        const k = d > 0.1 ? Math.min(3, d * 0.6) / d : 0;
        target = { x: me.pos.x + dx * k, z: me.pos.z + dz * k };
      } else {
        kind = 'home';
        target = this.homeSpot(game, me, side);
      }
      // Stay on my own side, clear of the net, near the court.
      target = {
        x: clamp(target.x, -HALF_WIDTH - 1.5, HALF_WIDTH + 1.5),
        z: s * clamp(target.z * s, 0.8, HALF_LENGTH + 2),
      };
      this.after = {
        kind,
        start: game.t,
        delay: this.idleRng.range(0.05, 0.6),
        target,
        urgency: this.idleRng.range(0.2, 0.55),
      };
    }
    const a = this.after;
    if (a.kind === 'stay' || game.t < a.start + a.delay) return none;
    return this.moveToward(me, a.target, a.urgency);
  }

  /** Pick a contact point on the ball's predicted path that we can reach in time. */
  private makePlan(game: Game, me: PlayerSim, side: Side): Plan | null {
    const rally = game.match.rally();
    const mustBounce = rally.shotsMade < 3;
    const samples = game.predict();
    const s = sideSign(side);
    const speed = PLAYER_MAX_SPEED * this.params.speed;
    let best: { sample: BallSample; feet: { x: number; z: number } } | null = null;
    let fallback: { sample: BallSample; feet: { x: number; z: number }; late: number } | null =
      null;

    for (let i = 0; i < samples.length; i += 2) {
      const smp = samples[i]!;
      if (sideOf(smp.p.z) !== side) continue;
      if (smp.bounces >= 2) break;
      const bounced = smp.bounces >= 1;
      if (!bounced && mustBounce) continue;
      const y = smp.p.y;
      if (bounced) {
        // Take it near the top of the bounce, at a comfortable height.
        if (y < 0.3 || y > 1.5 || smp.v.y > 0.6) continue;
      } else {
        // Volley: only from outside the kitchen, between knee and head height.
        if (y < 0.45 || y > 2.4) continue;
        if (Math.abs(smp.p.z) < COURT.kitchenDepth + 0.2) continue;
      }
      // Stand a little behind and to the forehand side of the ball.
      const feet = {
        x: clamp(smp.p.x - SIDE_REACH * s, -HALF_WIDTH - 2, HALF_WIDTH + 2),
        z: smp.p.z + 0.15 * s,
      };
      if (Math.abs(feet.z) < 0.4) continue;
      const dist = Math.hypot(feet.x - me.pos.x, feet.z - me.pos.z);
      const need = dist / speed + 0.08;
      const have = smp.t - game.t;
      if (have >= need) {
        best = { sample: smp, feet };
        break;
      }
      const late = need - have;
      if (!fallback || late < fallback.late) fallback = { sample: smp, feet, late };
    }
    const pick = best ?? fallback;
    if (!pick) return null;

    const button = this.chooseShot(game, me, side, pick.sample);
    const aim = this.chooseAim(game, me, button);
    // Only for a ball they'd have got to anyway: it's a choice of stroke, not extra reach.
    const feet = best ? this.footwork(me, pick.sample, pick.feet, s) : pick.feet;
    const sigma = this.params.timingSigma * (feet === pick.feet ? 1 : BACKHAND_TIMING);
    const pressAt = pick.sample.t - IDEAL_CONTACT + this.rng.gaussian(sigma);
    return {
      shotId: game.shotId,
      feet,
      backhand: feet !== pick.feet,
      spot: pick.feet,
      contactT: pick.sample.t,
      pressAt,
      button,
      aim,
      pressed: false,
    };
  }

  /** The forehand spot, or the one across the ball from it when that's clearly the shorter way. */
  private footwork(
    me: PlayerSim,
    ball: BallSample,
    forehand: { x: number; z: number },
    s: number,
  ): { x: number; z: number } {
    if (ball.p.y > 1.6) return forehand; // overhead
    const x = clamp(ball.p.x + SIDE_REACH * s, -HALF_WIDTH - 2, HALF_WIDTH + 2);
    const run = (to: number) => Math.hypot(to - me.pos.x, forehand.z - me.pos.z);
    return run(x) + FOREHAND_FIRST < run(forehand.x) ? { x, z: forehand.z } : forehand;
  }

  private chooseShot(game: Game, me: PlayerSim, side: Side, smp: BallSample): ShotButton {
    const rally = game.match.rally();
    const r = this.rng.next();
    const agg = this.params.aggression;
    const depth = Math.abs(smp.p.z);
    const opp = game.opponentsOf(me.id);
    const oppAtNet =
      opp.reduce((a, o) => a + Math.abs(o.pos.z), 0) / Math.max(1, opp.length) <
      COURT.kitchenDepth + 1.6;

    if (smp.p.y > 1.8 && depth < COURT.kitchenDepth + 3) return 'drive'; // smash
    if (rally.shotsMade === 1) return r < 0.7 ? 'drive' : r < 0.85 ? 'dink' : 'lob'; // return of serve: deep
    if (rally.shotsMade === 2)
      return oppAtNet ? (r < 0.75 - agg * 0.3 ? 'dink' : 'drive') : r < 0.35 ? 'dink' : 'drive';
    if (depth < COURT.kitchenDepth + 1.4) {
      if (smp.p.y > 1.2 && r < 0.4 + agg * 0.4) return 'drive'; // speed-up on a high ball
      return r < 0.9 - agg * 0.15 ? 'dink' : r < 0.97 ? 'drive' : 'lob';
    }
    if (oppAtNet) return r < 0.55 ? 'dink' : r < 0.9 ? 'drive' : 'lob';
    void side;
    return r < 0.3 ? 'dink' : r < 0.85 ? 'drive' : 'lob';
  }

  /** Aim away from the nearest opponent, with some variety. */
  private chooseAim(
    game: Game,
    me: PlayerSim,
    button: ShotButton,
  ): { right: number; forward: number } {
    const side = game.sideOf(me.id);
    const s = sideSign(side);
    const opp = game.opponentsOf(me.id);
    // Opponent x in my "right" frame (my right is +x for near, -x for far).
    const oppRight = opp.length ? opp.reduce((a, o) => a + o.pos.x * s, 0) / opp.length : 0;
    const away = clamp(-oppRight / HALF_WIDTH, -1, 1);
    const right = clamp(away * 0.6 + this.rng.range(-0.5, 0.5), -0.9, 0.9);
    const forward = button === 'dink' ? this.rng.range(-0.6, 0.4) : this.rng.range(-0.4, 0.6);
    return { right, forward };
  }

  /** Doubles: the partner closer to the contact point takes it; ties go to whoever it's in front of. */
  private isMine(game: Game, me: PlayerSim, partner: PlayerSim, plan: Plan): boolean {
    const mine = Math.hypot(plan.spot.x - me.pos.x, plan.spot.z - me.pos.z);
    const theirs = Math.hypot(plan.spot.x - partner.pos.x, plan.spot.z - partner.pos.z);
    if (Math.abs(mine - theirs) > 0.25) return mine < theirs;
    void game;
    return me.id < partner.id;
  }

  /** Where to wait: at the kitchen once the third shot is past, otherwise near the baseline. */
  private homeSpot(game: Game, me: PlayerSim, side: Side): { x: number; z: number } {
    const s = sideSign(side);
    const rally = game.match.rally();
    const partner = game.partnerOf(me.id);
    let x = 0;
    if (partner) {
      // Split the court with the partner: stay on my half.
      const myRight = me.pos.x * s >= partner.pos.x * s;
      x = (myRight ? 1.5 : -1.5) * s;
    } else if (game.ballLive) {
      x = clamp(game.ball.p.x * 0.4, -1.5, 1.5);
    }
    const servingTeam = game.match.state.servingTeam;
    const forward = rally.shotsMade >= 3 || (me.team !== servingTeam && rally.shotsMade >= 2);
    const depth = forward ? COURT.kitchenDepth + 0.35 : HALF_LENGTH - 0.6;
    return { x, z: s * depth };
  }

  /** Before a serve: the server and the receiver step left or right to a spot of their choice. */
  private shuffle(game: Game, me: PlayerSim): Actions {
    const serving = game.waitingServer() === me.id;
    const none: Actions = { move: { x: 0, z: 0 }, dink: false, drive: false, lob: false };
    if (!serving && game.waitingReceiver() !== me.id) return none;
    this.serveSpot ??= serving ? this.idleRng.range(0.7, 2.2) : this.idleRng.range(1.1, 2);
    return this.moveToward(me, { x: Math.sign(me.pos.x) * this.serveSpot, z: me.pos.z }, 0.6);
  }

  private moveToward(me: PlayerSim, spot: { x: number; z: number }, urgency: number): Actions {
    const dx = spot.x - me.pos.x;
    const dz = spot.z - me.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return { move: { x: 0, z: 0 }, dink: false, drive: false, lob: false };
    // Ease off as we arrive so we don't overshoot.
    const k = Math.min(1, d / 0.6) * urgency;
    return { move: { x: (dx / d) * k, z: (dz / d) * k }, dink: false, drive: false, lob: false };
  }

  /** World-space move vector that reads as this aim (see aimFromMove). */
  private worldFromAim(
    side: Side,
    aim: { right: number; forward: number },
  ): { x: number; z: number } {
    const s = sideSign(side);
    return { x: aim.right * s, z: -aim.forward * s };
  }
}
