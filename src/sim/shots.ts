/**
 * Shot solver, aiming and error model.
 *
 * Every shot is described by a profile (how it should fly) and a target point on
 * the court. The solver finds the launch velocity that lands the ball on the
 * target with that profile, using the same physics as the game (drag + spin).
 * The error model then perturbs that velocity based on swing timing, difficulty
 * and how fast the player was moving.
 */
import {
  COURT,
  HALF_LENGTH,
  HALF_WIDTH,
  type CourtHalf,
  type Side,
  courtHalfSign,
  netHeightAt,
  otherSide,
  sideSign,
} from './court';
import {
  DEFAULT_PHYSICS,
  type BallState,
  type FlightSummary,
  type PhysicsParams,
  makeBall,
  traceFlight,
} from './physics';
import type { Rng } from './rng';
import { type Vec3, vec } from './vec';

export type ShotType =
  'dink' | 'drop' | 'drive' | 'speedup' | 'lob' | 'smash' | 'serveSoft' | 'serveDeep' | 'serveLob';

export const SERVE_TYPES: readonly ShotType[] = ['serveSoft', 'serveDeep', 'serveLob'];

/**
 * How a shot flies.
 * - clearance: ball bottom passes this far (m) above the net tape
 * - apex: highest point of the ball centre (m above the court)
 * - speed: launch speed (m/s); the solver picks the (lowest) angle
 * topspin is in rad/s (negative = backspin).
 */
export type ShotProfile =
  | { kind: 'clearance'; clearance: number; topspin: number }
  | { kind: 'apex'; apex: number; topspin: number }
  | { kind: 'speed'; speed: number; topspin: number };

export const SHOT_PROFILES: Readonly<Record<ShotType, ShotProfile>> = {
  dink: { kind: 'clearance', clearance: 0.24, topspin: 0 },
  drop: { kind: 'clearance', clearance: 0.32, topspin: 0 },
  drive: { kind: 'speed', speed: 19, topspin: 100 },
  speedup: { kind: 'speed', speed: 14, topspin: 80 },
  lob: { kind: 'apex', apex: 6, topspin: 40 },
  smash: { kind: 'speed', speed: 20, topspin: 60 },
  serveSoft: { kind: 'clearance', clearance: 1.1, topspin: 20 },
  serveDeep: { kind: 'clearance', clearance: 0.55, topspin: 90 },
  serveLob: { kind: 'apex', apex: 4.5, topspin: 20 },
};

/** Default landing depth (|z|, m from the net) for each shot. */
const DEFAULT_DEPTH: Readonly<Record<ShotType, number>> = {
  dink: 1.2,
  drop: 1.4,
  drive: HALF_LENGTH - 1.2,
  speedup: HALF_LENGTH - 2.5,
  lob: HALF_LENGTH - 0.8,
  smash: HALF_LENGTH - 2.5,
  serveSoft: COURT.kitchenDepth + 2.0,
  serveDeep: HALF_LENGTH - 0.9,
  serveLob: HALF_LENGTH - 1.3,
};

/** Player aim input in the player's own frame: right/forward in [-1, 1]. forward = deeper. */
export interface Aim {
  right: number;
  forward: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MARGIN = 0.3;

/**
 * Where a rally shot from `side` should land, given the player's aim input.
 * Neutral aim lands in the middle of the court at the shot's default depth.
 */
export function rallyTarget(side: Side, type: ShotType, aim: Aim = { right: 0, forward: 0 }): Vec3 {
  const recv = otherSide(side);
  const rightX = side === 'near' ? 1 : -1; // the hitter's right, in world x
  const depthRange = type === 'dink' || type === 'drop' ? 0.7 : 1.5;
  const maxDepth =
    type === 'dink' || type === 'drop' ? COURT.kitchenDepth - 0.25 : HALF_LENGTH - MARGIN;
  const depth = clamp(DEFAULT_DEPTH[type] + aim.forward * depthRange, 0.6, maxDepth);
  const x = clamp(
    aim.right * (HALF_WIDTH - 0.6) * rightX,
    -HALF_WIDTH + MARGIN,
    HALF_WIDTH - MARGIN,
  );
  return vec(x, 0, sideSign(recv) * depth);
}

/** Where a serve should land: the centre of the diagonal service court, shifted by aim. */
export function serveTarget(
  serverSide: Side,
  serverHalf: CourtHalf,
  type: ShotType,
  aim: Aim = { right: 0, forward: 0 },
): Vec3 {
  const recv = otherSide(serverSide);
  const boxSign = courtHalfSign(recv, serverHalf);
  const rightX = serverSide === 'near' ? 1 : -1;
  const xCentre = (boxSign * HALF_WIDTH) / 2;
  const xLo = boxSign > 0 ? 0.25 : -HALF_WIDTH + 0.25;
  const xHi = boxSign > 0 ? HALF_WIDTH - 0.25 : -0.25;
  const x = clamp(xCentre + aim.right * 1.2 * rightX, xLo, xHi);
  const depth = clamp(
    DEFAULT_DEPTH[type] + aim.forward * 1.0,
    COURT.kitchenDepth + 0.5,
    HALF_LENGTH - MARGIN,
  );
  return vec(x, 0, sideSign(recv) * depth);
}

/** The solver traces flights at the game's own step rate. */
const SOLVER_DT = 1 / 120;
/** Hard shots slow down rather than go into the net. */
const MIN_SPEED_SHOT_CLEARANCE = 0.05;

export interface SolvedShot {
  /** Launch velocity. */
  v: Vec3;
  /** Spin vector. */
  w: Vec3;
  /** True when the nominal flight lands within 5 cm of the target. */
  ok: boolean;
  flight: FlightSummary;
}

/** How closely the solver pins down a speed (m/s) or an angle (radians). */
const CLOSE = 1e-5;

/**
 * Where f crosses zero between lo and hi. Chandrupatla's method: it follows the curve where that's
 * safe, and halves the range where it isn't, so it needs far fewer flights than halving alone. It
 * matters: a shot is worked out within a single frame. f must rise with x; if it never crosses,
 * the nearest end is the best there is.
 */
function root(f: (x: number) => number, lo: number, hi: number, close = CLOSE): number {
  let a = hi;
  let fa = f(hi);
  let b = lo;
  let fb = f(lo);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (Math.sign(fa) === Math.sign(fb)) return fa > 0 ? lo : hi;
  let t = 0.5;
  for (let i = 0; i < 60; i++) {
    const x = a + t * (b - a);
    const fx = f(x);
    let c: number;
    let fc: number;
    if (Math.sign(fx) === Math.sign(fa)) {
      c = a;
      fc = fa;
    } else {
      c = b;
      fc = fb;
      b = a;
      fb = fa;
    }
    a = x;
    fa = fx;
    const nearest = close / Math.abs(b - a);
    if (fa === 0 || nearest > 0.5) break;
    // The curve through the last three points, if it's well behaved there.
    const xi = (a - b) / (c - b);
    const phi = (fa - fb) / (fc - fb);
    t =
      phi * phi < xi && (1 - phi) * (1 - phi) < 1 - xi
        ? (fa / (fb - fa)) * (fc / (fb - fc)) +
          (((c - a) / (b - a)) * (fa / (fc - fa)) * fb) / (fc - fb)
        : 0.5;
    t = clamp(t, nearest, 1 - nearest);
  }
  return Math.abs(fa) <= Math.abs(fb) ? a : b;
}

/** Topspin axis: ω points along up × (horizontal direction), so topspin pushes the ball down. */
function spinVector(dx: number, dz: number, topspin: number): Vec3 {
  return vec(dz * topspin, 0, -dx * topspin);
}

/**
 * Solve the launch velocity that sends the ball from `from` to `target` with the given profile.
 * Ignores the net for the solve itself (the clearance profiles are what keep it over).
 */
export function solveShot(
  from: Vec3,
  target: Vec3,
  profile: ShotProfile,
  params: PhysicsParams = DEFAULT_PHYSICS,
): SolvedShot {
  const ex = target.x - from.x;
  const ez = target.z - from.z;
  const dist = Math.hypot(ex, ez) || 1e-6;
  const dx = ex / dist;
  const dz = ez / dist;
  const w = spinVector(dx, dz, profile.topspin);
  const launch = (vh: number, vy: number): BallState =>
    makeBall(from, vec(dx * vh, vy, dz * vh), w);
  const trace = (b: BallState, stopAt: 'ground' | 'net' | 'apex' = 'ground') =>
    traceFlight(b, params, stopAt, SOLVER_DT);
  const along = (f: FlightSummary) => (f.landing.x - from.x) * dx + (f.landing.z - from.z) * dz;

  let vh = 0;
  let vy = 0;

  if (profile.kind === 'speed') {
    // Lowest angle that reaches the target at this speed. If that line would hit the
    // net (a hard shot at a short target), take pace off until it clears.
    let s = profile.speed;
    for (let attempt = 0; attempt < 12; attempt++) {
      const rangeAt = (theta: number) =>
        along(trace(launch(s * Math.cos(theta), s * Math.sin(theta)))) - dist;
      const theta = root(rangeAt, (-30 * Math.PI) / 180, (35 * Math.PI) / 180);
      vh = s * Math.cos(theta);
      vy = s * Math.sin(theta);
      const atNet = trace(launch(vh, vy), 'net');
      const crossesNet = Math.sign(from.z) !== Math.sign(target.z);
      if (!crossesNet || atNet.netY === null || atNet.netX === null) break;
      if (atNet.netY - params.ballRadius - netHeightAt(atNet.netX) >= MIN_SPEED_SHOT_CLEARANCE)
        break;
      s *= 0.92;
    }
  } else {
    // Inner solve: vertical launch speed for a given horizontal speed.
    let solveVy: (vh: number) => number;
    if (profile.kind === 'clearance') {
      const wantY = (x: number) => netHeightAt(x) + params.ballRadius + profile.clearance;
      solveVy = (h: number) =>
        root(
          (y) => {
            const f = trace(launch(h, y), 'net');
            if (f.netY === null || f.netX === null) return -1; // never reached the net: too low
            return f.netY - wantY(f.netX);
          },
          -15,
          25,
        );
    } else {
      const apex = Math.max(profile.apex, from.y + 0.3);
      solveVy = (h: number) => root((y) => trace(launch(h, y), 'apex').apexY - apex, 0, 30);
    }
    const rangeAt = (h: number) => along(trace(launch(h, solveVy(h)))) - dist;
    vh = root(rangeAt, 0.3, 40);
    vy = solveVy(vh);
  }

  const v = vec(dx * vh, vy, dz * vh);
  const flight = trace(makeBall(from, v, w));
  const miss = Math.hypot(flight.landing.x - target.x, flight.landing.z - target.z);
  return { v, w, ok: miss < 0.05, flight };
}

export type TimingGrade = 'perfect' | 'good' | 'early' | 'late';

interface ErrorSpec {
  azimuthDeg: number;
  elevationDeg: number;
  speedFrac: number;
  biasDeg: number;
}

const ERRORS: Readonly<Record<TimingGrade, ErrorSpec>> = {
  perfect: { azimuthDeg: 0.4, elevationDeg: 0.3, speedFrac: 0.01, biasDeg: 0 },
  good: { azimuthDeg: 1.2, elevationDeg: 0.8, speedFrac: 0.025, biasDeg: 0 },
  early: { azimuthDeg: 2.5, elevationDeg: 1.5, speedFrac: 0.04, biasDeg: 4 },
  late: { azimuthDeg: 2.5, elevationDeg: 1.5, speedFrac: 0.04, biasDeg: -4 },
};

export interface ErrorOptions {
  grade: TimingGrade;
  /** 1 = normal. Easy CPU might use 2, Hard 0.6. */
  difficultyScale?: number;
  /** Player speed at contact / max speed, 0..1. Hitting on the run is less accurate. */
  movement?: number;
}

/**
 * Perturb a solved launch velocity. Early swings pull the ball cross-court,
 * late swings push it down the line.
 */
export function applyShotError(from: Vec3, v: Vec3, opts: ErrorOptions, rng: Rng): Vec3 {
  const spec = ERRORS[opts.grade];
  const s = (opts.difficultyScale ?? 1) * (1 + 0.5 * clamp(opts.movement ?? 0, 0, 1));
  const deg = Math.PI / 180;
  const vh = Math.hypot(v.x, v.z);
  if (vh < 1e-6) return { ...v };
  const dz = v.z / vh;
  // Positive bias = cross-court: towards the opposite sideline from the hitter.
  const hitterSign = Math.sign(from.x) || 1;
  const crossSign = Math.sign(dz) * hitterSign;
  const az = (rng.gaussian(spec.azimuthDeg * s) + spec.biasDeg * crossSign) * deg;
  const el = rng.gaussian(spec.elevationDeg * s) * deg;
  const speedMul = 1 + rng.gaussian(spec.speedFrac * s);

  const cosA = Math.cos(az);
  const sinA = Math.sin(az);
  const hx = v.x * cosA - v.z * sinA;
  const hz = v.x * sinA + v.z * cosA;
  const elev = Math.atan2(v.y, vh) + el;
  const speed = Math.hypot(vh, v.y) * speedMul;
  const nh = Math.cos(elev) * speed;
  return vec((hx / vh) * nh, Math.sin(elev) * speed, (hz / vh) * nh);
}
