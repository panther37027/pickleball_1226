/**
 * Camera placement for each view, as plain math (no three.js), so it can be unit-tested.
 *
 * - chase: behind and above the near player, following them side to side (solo / co-op view)
 * - broadcast: from the side of the court, like TV, so both ends read the same (head-to-head view)
 * - overview: fixed, high behind the near baseline
 */
import { HALF_LENGTH } from '../sim/court';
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
      // Follow the player's x loosely, never closer to the net than just behind the baseline.
      const x = clamp(focus.x * 0.5 + ball.x * 0.15, -2.5, 2.5);
      const z = Math.max(focus.z, HALF_LENGTH - 1.5) + 6;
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
    pos: { x: Math.sin(a) * 8, y: 4.6 + 1.2 * side, z: Math.cos(a) * 12.7 },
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
