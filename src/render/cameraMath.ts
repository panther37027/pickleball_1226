/**
 * Camera placement for each view, as plain math (no three.js), so it can be unit-tested.
 *
 * - chase: behind and above the near player, following them side to side (solo / co-op view)
 * - broadcast: from the side of the court, like TV, so both ends read the same (head-to-head view)
 * - overview: fixed, high behind the near baseline
 */
import { HALF_LENGTH, HALF_WIDTH } from '../sim/court';
import type { Vec3 } from '../sim/vec';

export type CameraMode = 'chase' | 'broadcast' | 'overview';
export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'broadcast', 'overview'];
export const CAMERA_LABELS: Readonly<Record<CameraMode, string>> = {
  chase: 'Chase',
  broadcast: 'Broadcast',
  overview: 'Overview',
};

export interface CameraPose {
  pos: Vec3;
  look: Vec3;
  /** Vertical field of view, degrees. A long lens from far away keeps players upright. */
  fov: number;
}

export interface CameraInputs {
  /** The player the chase camera follows. */
  focus: Vec3;
  ball: Vec3;
  /** Which end that player is on; chase and overview sit behind it. Default near. */
  side?: 'near' | 'far';
}

const mirror = (v: Vec3): Vec3 => ({ x: -v.x, y: v.y, z: -v.z });

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The chase camera's closest, metres behind the near baseline. */
const CHASE_BACK = 6.3;

/** Where the camera wants to be this frame (before smoothing). */
export function cameraTarget(mode: CameraMode, inputs: CameraInputs): CameraPose {
  if (inputs.side === 'far' && mode !== 'broadcast') {
    // Same view from the other end: mirror the inputs in, and the pose back out.
    const p = cameraTarget(mode, { focus: mirror(inputs.focus), ball: mirror(inputs.ball) });
    return { pos: mirror(p.pos), look: mirror(p.look), fov: p.fov };
  }
  const { focus, ball } = inputs;
  switch (mode) {
    case 'chase': {
      // Follow the player's x loosely, and always from far enough back to see the near baseline,
      // even when they're at the net or have changed ends.
      const x = clamp(focus.x * 0.5 + ball.x * 0.15, -2.5, 2.5);
      const z = Math.max(focus.z + 6, HALF_LENGTH + CHASE_BACK);
      return { pos: { x, y: 4.6, z }, look: { x: x * 0.4, y: 0.2, z: -3.5 }, fov: 50 };
    }
    case 'broadcast': {
      // From well off the +x sideline and fairly low, so players stay upright on screen;
      // drifts a little with the ball.
      const z = clamp(ball.z * 0.15, -1.5, 1.5);
      return { pos: { x: 24, y: 6, z }, look: { x: 0, y: 0.6, z: z * 1.2 }, fov: 27 };
    }
    case 'overview':
    default:
      return { pos: { x: 0, y: 6, z: HALF_LENGTH + 8 }, look: { x: 0, y: 0, z: -1 }, fov: 50 };
  }
}

/** Seconds for the title screen's camera to go once round the court. */
export const ORBIT_TIME = 100;

/** The title screen: a slow circuit of the court, inside the gym's walls and clear of the palms. */
export function orbitPose(t: number): CameraPose {
  const a = (t / ORBIT_TIME) * Math.PI * 2 + 0.5;
  return {
    pos: { x: Math.sin(a) * 8, y: 4.9 + 0.5 * Math.sin(a * 2), z: Math.cos(a) * 14 },
    look: { x: 0, y: 1, z: 0 },
    fov: 55,
  };
}

/** The widest view fitCourt will go to, degrees: past this, a tall window looks like a fisheye. */
const WIDEST = 95;

/**
 * The same view, widened if any corner of the court would be cut off. `aspect` = width / height of
 * the window: the views are composed for wide ones, and narrower ones need more.
 */
export function fitCourt(pose: CameraPose, aspect: number): CameraPose {
  const { pos, look } = pose;
  const unit = (v: Vec3): Vec3 => {
    const n = Math.hypot(v.x, v.y, v.z);
    return { x: v.x / n, y: v.y / n, z: v.z / n };
  };
  const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const ahead = unit({ x: look.x - pos.x, y: look.y - pos.y, z: look.z - pos.z });
  const right = unit({ x: -ahead.z, y: 0, z: ahead.x });
  const up = {
    x: right.y * ahead.z - right.z * ahead.y,
    y: right.z * ahead.x - right.x * ahead.z,
    z: right.x * ahead.y - right.y * ahead.x,
  };
  let need = 0;
  for (const x of [-HALF_WIDTH, HALF_WIDTH])
    for (const z of [-HALF_LENGTH, HALF_LENGTH]) {
      const to = { x: x - pos.x, y: -pos.y, z: z - pos.z };
      const depth = dot(to, ahead);
      if (depth <= 0) continue;
      need = Math.max(
        need,
        Math.abs(dot(to, up)) / depth,
        Math.abs(dot(to, right)) / depth / aspect,
      );
    }
  // A little air round the lines.
  const fov = (Math.atan(need * 1.05) * 360) / Math.PI;
  return { ...pose, fov: Math.max(pose.fov, Math.min(WIDEST, fov)) };
}

/**
 * Changing ends: the camera goes right round the court and back to where it started, over the
 * players walking round the net. `k` = 0..1 through it, `from` = the angle it starts at
 * (0 = behind the near baseline, half a turn = the far one, a quarter = the +x sideline).
 */
export function switchCamera(k: number, from = 0): CameraPose {
  // Gentle at both ends, without rushing the middle.
  const s = (k + k * k * (3 - 2 * k)) / 2;
  const a = from + Math.PI * 2 * s;
  const side = Math.sin(a) ** 2;
  return {
    pos: { x: Math.sin(a) * 8, y: 4.6 + 1.2 * side, z: Math.cos(a) * (HALF_LENGTH + CHASE_BACK) },
    look: { x: 0, y: 0.4, z: -Math.cos(a) * 3.2 },
    fov: 50,
  };
}

/** Seconds for the end-of-match camera to go once round the players. */
export const FINALE_ORBIT_TIME = 26;

/** The end of a match: closer and lower, circling the players by the net. `from` = where it starts;
 * `narrow` = a tall window, which needs a wider lens. */
export function finaleCamera(t: number, from = 0, narrow = false): CameraPose {
  const a = from + (t / FINALE_ORBIT_TIME) * Math.PI * 2;
  return {
    pos: { x: Math.sin(a) * 7.4, y: 3.1 + 0.5 * Math.sin(a * 2), z: Math.cos(a) * 9 },
    look: { x: 0, y: 0.7, z: 0 },
    fov: narrow ? 68 : 49,
  };
}

/**
 * Frame-rate independent exponential smoothing: moves `current` toward `target`
 * so that two half-steps land exactly where one full step does.
 * `sharpness` is roughly "how many times per second it closes most of the gap".
 */
export function smoothToward(
  current: number,
  target: number,
  dt: number,
  sharpness: number,
): number {
  return target + (current - target) * Math.exp(-sharpness * dt);
}

export function smoothPose(
  current: CameraPose,
  target: CameraPose,
  dt: number,
  sharpness = 4,
): CameraPose {
  const s = (a: Vec3, b: Vec3): Vec3 => ({
    x: smoothToward(a.x, b.x, dt, sharpness),
    y: smoothToward(a.y, b.y, dt, sharpness),
    z: smoothToward(a.z, b.z, dt, sharpness),
  });
  return {
    pos: s(current.pos, target.pos),
    look: s(current.look, target.look),
    fov: smoothToward(current.fov, target.fov, dt, sharpness),
  };
}
