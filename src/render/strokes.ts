/**
 * How each stroke moves, as numbers: no three.js, so it can be tested on its own.
 *
 * The timing and shape follow motion-capture recordings of professional tennis players (3DTennisDS,
 * tennisdb.cs.pollub.pl, Lublin University of Technology): the hips lead the shoulders, the
 * shoulders the arm, and the racket trails until the last tenth of a second. Measured by us, then
 * made shorter for pickleball. The slam follows coaching advice, as the recordings have none.
 *
 * Everything is in the player's own frame, in metres for an adult: x = right, y = up, z = toward the
 * net. Turns are in radians, + = to the left. Times are seconds from the moment the ball is struck.
 */
import type { Vec3 } from '../sim/vec';

export type StrokeKind = 'forehand' | 'backhand' | 'overhead' | 'serve';

/** What a player's figure is asked to show. */
export interface Stroke {
  /** Changes when a new stroke starts, so the figure eases into it. */
  id: number;
  kind: StrokeKind;
  /** Seconds from the strike: before it is negative. Held at READY_TAU while waiting for the ball. */
  tau: number;
  /** Size of the backswing and of the follow-through: 1 is a full drive, a dink far less. */
  back: number;
  follow: number;
  /** Extra height at the finish, for a lob. */
  lift: number;
  /** Where the ball is struck, in the world; null for a swing at nothing. */
  at: Vec3 | null;
}

/** Turned and waiting, paddle back: the swing itself starts here. */
export const READY_TAU = -0.16;
/** The first moment of getting ready, and the end of the follow-through. */
export const FIRST_TAU = -0.32;
export const LAST_TAU = 0.36;

/** A whole-body pose, as places in an array so that two can be blended. */
export const P = {
  hips: 0,
  chest: 1,
  crouch: 2,
  leanSide: 3,
  leanFwd: 4,
  shiftX: 5,
  shiftZ: 6,
  rise: 7,
  /** The middle of the paddle's face. */
  face: 8,
  /** From the hand to the paddle's tip, and the way the palm (and forehand face) looks. */
  tip: 11,
  palm: 14,
  /** Where the hitting elbow points. */
  elbow: 17,
  /** The other hand, and how much it's placed rather than left to the clip. */
  off: 20,
  offWeight: 23,
  size: 24,
} as const;
export type BodyPose = Float64Array;
export const bodyPose = (): BodyPose => new Float64Array(P.size);

type V = readonly [number, number, number];
interface Key {
  t: number;
  /** Degrees. */
  hips: number;
  chest: number;
  /** The wrist; the face is a paddle's length further on. */
  wrist: V;
  tip: V;
  palm: V;
  off: V;
}

const WRIST_TO_FACE = 0.27;
/** The palm for a paddle swung round the body, and for one swung over or under. */
const round = (t: V, open = 0.08): V => [-t[2], open, t[0]];
const over = (t: V): V => [0, -t[2], t[1]];
const under = (t: V): V => [0, t[2], -t[1]];
const key = (
  t: number,
  hips: number,
  chest: number,
  wrist: V,
  tip: V,
  palm: (t: V) => V,
  off: V,
): Key => ({ t, hips, chest, wrist, tip, palm: palm(tip), off });

const KEYS: Record<StrokeKind, Key[]> = {
  forehand: [
    key(-0.32, -40, -55, [0.42, 1.14, -0.1], [0.45, 0.65, -0.35], round, [0.12, 1.2, 0.42]),
    key(-0.16, -48, -78, [0.5, 1.06, -0.36], [0.4, 0.3, -0.85], round, [0.16, 1.18, 0.45]),
    key(-0.07, -28, -40, [0.58, 1.0, -0.08], [0.55, -0.05, -0.8], round, [-0.08, 1.2, 0.46]),
    key(0, -12, 4, [0.46, 1.04, 0.43], [0.95, -0.12, 0.1], round, [-0.26, 1.2, 0.3]),
    key(0.05, -6, 15, [0.27, 1.14, 0.6], [0.45, 0.08, 0.85], round, [-0.32, 1.18, 0.22]),
    key(0.12, 3, 27, [-0.02, 1.3, 0.56], [-0.55, 0.35, 0.7], round, [-0.34, 1.12, 0.14]),
    key(0.22, 14, 42, [-0.24, 1.42, 0.36], [-0.8, 0.5, -0.1], round, [-0.34, 1.08, 0.08]),
    key(0.36, 18, 45, [-0.26, 1.42, 0.3], [-0.7, 0.62, -0.25], round, [-0.32, 1.06, 0.1]),
  ],
  backhand: [
    key(-0.32, 32, 52, [-0.24, 1.14, 0.22], [-0.5, 0.65, -0.35], round, [-0.36, 1.1, 0.12]),
    key(-0.16, 42, 72, [-0.36, 1.05, 0.08], [-0.45, 0.25, -0.8], round, [-0.42, 1.06, 0.06]),
    key(-0.07, 35, 57, [-0.36, 1.0, 0.27], [-0.82, 0.02, -0.5], round, [-0.48, 1.08, -0.02]),
    key(0, 26, 38, [-0.2, 1.04, 0.52], [-0.97, -0.08, 0.1], round, [-0.55, 1.08, -0.16]),
    key(0.05, 22, 29, [0.02, 1.12, 0.62], [-0.65, 0.1, 0.72], round, [-0.57, 1.06, -0.22]),
    key(0.12, 18, 19, [0.28, 1.24, 0.58], [0.05, 0.35, 0.92], round, [-0.57, 1.04, -0.24]),
    key(0.22, 14, 8, [0.5, 1.38, 0.38], [0.55, 0.55, 0.55], round, [-0.54, 1.02, -0.2]),
    key(0.36, 12, 5, [0.52, 1.4, 0.34], [0.5, 0.68, 0.45], round, [-0.5, 1.0, -0.14]),
  ],
  overhead: [
    key(-0.32, -40, -55, [0.4, 1.52, -0.08], [0.0, 0.95, -0.25], over, [-0.1, 1.8, 0.35]),
    key(-0.16, -45, -68, [0.38, 1.62, -0.22], [0.0, 0.2, -0.97], over, [-0.12, 1.86, 0.34]),
    key(-0.07, -22, -28, [0.32, 1.82, -0.05], [0.05, 0.1, -0.99], over, [-0.2, 1.6, 0.4]),
    key(0, 4, 12, [0.22, 1.92, 0.26], [0.05, 0.97, 0.2], over, [-0.18, 1.25, 0.3]),
    key(0.05, 12, 26, [0.12, 1.78, 0.52], [-0.05, 0.4, 0.9], over, [-0.16, 1.12, 0.22]),
    key(0.12, 18, 36, [-0.04, 1.4, 0.6], [-0.2, -0.45, 0.85], over, [-0.16, 1.06, 0.18]),
    key(0.22, 20, 42, [-0.2, 1.02, 0.46], [-0.4, -0.88, 0.2], over, [-0.18, 1.04, 0.16]),
    key(0.36, 20, 42, [-0.22, 0.98, 0.42], [-0.4, -0.88, 0.1], over, [-0.2, 1.04, 0.16]),
  ],
  serve: [
    key(-0.32, -14, -24, [0.36, 0.95, 0.0], [0.1, -0.7, 0.55], under, [-0.2, 1.15, 0.35]),
    key(-0.16, -24, -42, [0.42, 0.95, -0.34], [0.1, -0.75, -0.6], under, [-0.2, 1.15, 0.35]),
    key(-0.07, -14, -22, [0.36, 0.88, -0.1], [0.12, -0.92, -0.3], under, [-0.22, 1.12, 0.3]),
    key(0, -2, 2, [0.2, 0.95, 0.24], [0.1, -0.75, 0.6], under, [-0.26, 1.08, 0.22]),
    key(0.05, 4, 10, [0.14, 1.08, 0.44], [0.05, -0.2, 0.97], under, [-0.28, 1.06, 0.18]),
    key(0.12, 10, 18, [0.04, 1.26, 0.52], [-0.05, 0.4, 0.9], under, [-0.28, 1.05, 0.16]),
    key(0.22, 14, 26, [-0.08, 1.44, 0.44], [-0.15, 0.85, 0.5], under, [-0.28, 1.04, 0.16]),
    key(0.36, 14, 26, [-0.1, 1.45, 0.42], [-0.15, 0.88, 0.45], under, [-0.28, 1.04, 0.16]),
  ],
};
const ELBOW: Record<StrokeKind, V> = {
  forehand: [0.6, -0.8, -0.35],
  backhand: [0.35, -0.95, 0.1],
  overhead: [0.85, -0.1, -0.5],
  serve: [0.5, -0.4, -0.75],
};

/** Channels that come from the keys, and where each goes in a pose. */
const CHANNELS = [
  P.hips,
  P.chest,
  ...[P.face, P.tip, P.palm, P.off].flatMap((i) => [i, i + 1, i + 2]),
];
/** The first of the six for which way the paddle points and faces. */
const TURNS = CHANNELS.indexOf(P.tip);
const unit = (v: V): V => {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
};
const DEG = Math.PI / 180;
interface Table {
  t: number[];
  /** Per key, per channel: the value, and how fast it's changing. */
  value: number[][];
  slope: number[][];
}
function table(keys: readonly Key[]): Table {
  const t = keys.map((k) => k.t);
  const value = keys.map((k) => {
    const tip = unit(k.tip);
    return [
      k.hips * DEG,
      k.chest * DEG,
      ...k.wrist.map((w, i) => w + tip[i]! * WRIST_TO_FACE),
      ...tip,
      ...unit(k.palm),
      ...k.off,
    ];
  });
  const slope = value.map((v, i) =>
    v.map((_, c) =>
      i === 0 || i === t.length - 1
        ? 0
        : (value[i + 1]![c]! - value[i - 1]![c]!) / (t[i + 1]! - t[i - 1]!),
    ),
  );
  return { t, value, slope };
}
const TABLES = Object.fromEntries(
  Object.entries(KEYS).map(([k, keys]) => [k, table(keys)]),
) as Record<StrokeKind, Table>;
const STRIKE = 3; // which key is the strike

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const ease = (t: number) => t * t * (3 - 2 * t);

/** Where the face is at the strike when there's no ball to meet. */
export function usualContact(kind: StrokeKind): V {
  const v = TABLES[kind].value[STRIKE]!;
  return [v[2]!, v[3]!, v[4]!];
}

/** Read some of the channels at a moment, drawn in toward the strike by `size`. */
function sample(
  kind: StrokeKind,
  tau: number,
  size: number,
  from: number,
  to: number,
  out: BodyPose,
): void {
  const { t, value, slope } = TABLES[kind];
  let i = 0;
  while (i < t.length - 2 && tau > t[i + 1]!) i++;
  const span = t[i + 1]! - t[i]!;
  const x = (tau - t[i]!) / span;
  const x2 = x * x;
  const x3 = x2 * x;
  const h2 = 3 * x2 - 2 * x3;
  const m1 = (x3 - 2 * x2 + x) * span;
  const m2 = (x3 - x2) * span;
  for (let c = from; c < to; c++) {
    const v =
      (1 - h2) * value[i]![c]! +
      h2 * value[i + 1]![c]! +
      m1 * slope[i]![c]! +
      m2 * slope[i + 1]![c]!;
    const strike = value[STRIKE]![c]!;
    out[CHANNELS[c]!] = strike + (v - strike) * size;
  }
}

/** The whole body, `tau` seconds from the strike, with the paddle meeting `at` (own frame) at 0. */
export function strokePose(
  s: Pick<Stroke, 'kind' | 'tau' | 'back' | 'follow' | 'lift'>,
  at: readonly [number, number, number] | null,
  out: BodyPose,
): BodyPose {
  const tau = clamp(s.tau, FIRST_TAU, LAST_TAU);
  // A small shot is the same stroke, nearer all the way to how it is at the strike. The paddle turns
  // through less of the same arc: a blend of two opposite directions would be no direction at all.
  const size = tau < 0 ? s.back : s.follow;
  sample(s.kind, tau, size, 0, TURNS, out);
  sample(s.kind, tau * size, 1, TURNS, TURNS + 6, out);
  sample(s.kind, tau, size, TURNS + 6, CHANNELS.length, out);
  const strike = TABLES[s.kind].value[STRIKE]!;
  for (let k = 0; k < 3; k++) out[P.elbow + k] = ELBOW[s.kind][k]!;
  out[P.offWeight] = 1;

  // How far into meeting the ball: all of it at the strike, none at the start or the finish.
  const meet = tau < 0 ? ease(clamp(1 + tau / 0.17, 0, 1)) : 1 - ease(clamp(tau / 0.3, 0, 1));
  // The body gets there sooner than the arm, and takes longer to come up.
  const body =
    tau < 0 ? ease(clamp(1 + tau / 0.34, 0, 1)) : 1 - ease(clamp((tau - 0.06) / 0.34, 0, 1));
  // The paddle is down (or up) near the ball's height before it starts forward.
  const level = tau < 0 ? ease(clamp(1 + tau / 0.3, 0, 1)) : meet;
  const [hx, hy, hz] = [strike[2]!, strike[3]!, strike[4]!];
  const [bx, by, bz] = at ?? [hx, hy, hz];
  const low = clamp(1.05 - by, 0, 1);
  out[P.face]! += (bx - hx) * meet;
  out[P.face + 1]! += (by - hy) * level + (tau > 0 ? s.lift * ease(clamp(tau / 0.25, 0, 1)) : 0);
  out[P.face + 2]! += (bz - hz) * meet;
  // Down to a low ball with the knees first, then the back; the paddle's tip drops too.
  out[P.crouch] = 0.05 * (1 - Math.max(0, tau) / LAST_TAU) + clamp(low * 0.42, 0, 0.26) * body;
  if (s.kind === 'forehand' || s.kind === 'backhand')
    out[P.tip + 1]! -= clamp(low * 1.3, 0, 0.85) * meet;
  const away = Math.hypot(bx, bz) || 1;
  const high = s.kind === 'overhead';
  const reach = clamp(high ? (away - 0.3) * 0.5 : low * 0.5 + (away - 0.7) * 0.35, 0, 0.5) * body;
  out[P.leanSide] = (bx / away) * reach * 0.8;
  out[P.leanFwd] = (bz / away) * reach * 0.8 + 0.1 * body;
  // A step toward a wide one.
  const step = clamp(away - (high ? 0.38 : 0.62), 0, 0.42) * body;
  out[P.shiftX] = (bx / away) * step;
  out[P.shiftZ] = (bz / away) * step;
  out[P.rise] = 0;
  if (high) {
    // Lean back under it, then over it; off the ground for a high one, the paddle tilted to a wide one.
    out[P.leanFwd]! +=
      tau < 0
        ? -0.16 * Math.min(1, -tau / 0.12) * s.back
        : 0.3 * ease(clamp(tau / 0.15, 0, 1)) * s.follow;
    const hop = 1 - ease(clamp(Math.abs(tau) / 0.17, 0, 1));
    out[P.rise] = clamp(by - 2.06, 0, 0.45) * hop;
    out[P.crouch]! *= 1 - hop;
    out[P.tip]! += clamp(bx - hx, -0.6, 0.6) * meet;
  }
  // The free hand goes where the body goes.
  out[P.off]! += out[P.shiftX]! + out[P.leanSide]! * 0.4;
  out[P.off + 1]! += out[P.rise]! - out[P.crouch]! - Math.abs(out[P.leanFwd]!) * 0.25;
  out[P.off + 2]! += out[P.shiftZ]! + out[P.leanFwd]! * 0.4;
  return out;
}

/** Waiting for the ball: paddle up in front, the other hand by its throat. */
export const READY_POSE = still(
  [0.02, 1.2, 0.5],
  [-0.35, 0.72, 0.6],
  [-0.9, 0.1, -0.4],
  [0.3, -0.95, -0.1],
);
READY_POSE[P.offWeight] = 0.85;
/** Waiting to serve: the paddle low, under the ball in the other hand. */
export const SERVE_READY_POSE = still(
  [0.2, 0.68, 0.32],
  [-0.1, -0.35, 0.92],
  [0, 0.9, 0.35],
  [0.6, -0.4, -0.6],
);

function still(face: V, tip: V, palm: V, elbow: V): BodyPose {
  const out = bodyPose();
  out.set(face, P.face);
  out.set(unit(tip), P.tip);
  out.set(unit(palm), P.palm);
  out.set(elbow, P.elbow);
  out.set([-0.02, 1.06, 0.4], P.off);
  return out;
}
