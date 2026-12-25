/**
 * Ball flight physics: gravity, quadratic air drag, simple Magnus (spin) force,
 * bounces with restitution and friction, and collisions with the net.
 *
 * Integration is RK4 at a fixed timestep. Ground and net contacts are located
 * inside a step (sub-step interpolation), so results don't depend much on dt
 * and the same inputs always give the same outputs.
 */
import { COURT, HALF_WIDTH, netHeightAt } from './court';
import { add, clone, cross, lerp, scale, type Vec3, vec } from './vec';

export interface PhysicsParams {
  /** m/s² */
  gravity: number;
  /** Drag acceleration = dragK · |v| · v  (1/m). Pickleballs have holes, so this is high. */
  dragK: number;
  /** Magnus acceleration = magnusK · (ω × v). */
  magnusK: number;
  /** Vertical speed kept on a bounce (calibrated: 78 in drop → ~32 in rebound, with drag). */
  restitution: number;
  /** Horizontal speed kept on a bounce. */
  bounceFriction: number;
  /** Spin kept on a bounce. */
  bounceSpinKeep: number;
  /** m (74 mm ball). */
  ballRadius: number;
  /** Forward speed kept when the ball clips the net tape and rolls over. */
  netCordSpeedKeep: number;
}

export const DEFAULT_PHYSICS: Readonly<PhysicsParams> = Object.freeze({
  gravity: 9.81,
  dragK: 0.0397,
  magnusK: 0.0015,
  restitution: 0.68,
  bounceFriction: 0.8,
  bounceSpinKeep: 0.5,
  ballRadius: 0.037,
  netCordSpeedKeep: 0.6,
});

/** Simulation step: 120 Hz. */
export const SIM_DT = 1 / 120;

export interface BallState {
  /** Centre position, m. */
  p: Vec3;
  /** Velocity, m/s. */
  v: Vec3;
  /** Spin vector, rad/s (direction = axis, right-hand rule). */
  w: Vec3;
}

export type BallEventType = 'bounce' | 'net' | 'netCord';
export interface BallEvent {
  type: BallEventType;
  /** Where it happened (for bounces, the point on the court surface). */
  at: Vec3;
  /** Time within the step's clock, s. */
  t: number;
}

export const makeBall = (p: Vec3, v: Vec3 = vec(), w: Vec3 = vec()): BallState => ({
  p: clone(p),
  v: clone(v),
  w: clone(w),
});

export const cloneBall = (b: BallState): BallState => makeBall(b.p, b.v, b.w);

function accel(v: Vec3, w: Vec3, params: PhysicsParams): Vec3 {
  const speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z); // hypot is several times slower
  const k = -params.dragK * speed;
  const m = cross(w, v);
  return {
    x: k * v.x + params.magnusK * m.x,
    y: k * v.y + params.magnusK * m.y - params.gravity,
    z: k * v.z + params.magnusK * m.z,
  };
}

/** One RK4 step of free flight (no contacts). */
export function rk4(b: BallState, dt: number, params: PhysicsParams): BallState {
  const { p, v, w } = b;
  const a1 = accel(v, w, params);
  const v2 = add(v, scale(a1, dt / 2));
  const a2 = accel(v2, w, params);
  const v3 = add(v, scale(a2, dt / 2));
  const a3 = accel(v3, w, params);
  const v4 = add(v, scale(a3, dt));
  const a4 = accel(v4, w, params);
  const dp = scale(add(add(v, scale(add(v2, v3), 2)), v4), dt / 6);
  const dv = scale(add(add(a1, scale(add(a2, a3), 2)), a4), dt / 6);
  return { p: add(p, dp), v: add(v, dv), w: clone(w) };
}

const NET_POST_X = HALF_WIDTH + COURT.netPostOffset;

export interface StepResult {
  ball: BallState;
  events: BallEvent[];
}

/**
 * Advance the ball by dt (normally SIM_DT), handling net and ground contacts.
 * t0 is the clock time at the start of the step, used to time-stamp events.
 */
export function stepBall(
  ball: BallState,
  dt: number,
  params: PhysicsParams = DEFAULT_PHYSICS,
  t0 = 0,
): StepResult {
  const events: BallEvent[] = [];
  let cur = ball;
  let remaining = dt;
  let t = t0;
  const r = params.ballRadius;

  // At most a few contacts per step (e.g. net then ground); loop guards against pathologies.
  for (let guard = 0; guard < 4 && remaining > 1e-9; guard++) {
    const next = rk4(cur, remaining, params);

    // --- Net plane crossing (z = 0) ---
    const crosses = (cur.p.z > 0 && next.p.z <= 0) || (cur.p.z < 0 && next.p.z >= 0);
    if (crosses) {
      const f = cur.p.z / (cur.p.z - next.p.z);
      const at = lerp(cur.p, next.p, f);
      if (Math.abs(at.x) <= NET_POST_X && at.y - r < netHeightAt(at.x)) {
        const h = netHeightAt(at.x);
        const side = Math.sign(cur.p.z) || 1;
        const vAt = lerp(cur.v, next.v, f);
        if (at.y < h) {
          // Into the net: dies and drops on the hitter's side.
          events.push({ type: 'net', at: { ...at, z: 0 }, t: t + f * remaining });
          cur = {
            p: { x: at.x, y: at.y, z: side * r * 1.05 },
            v: { x: vAt.x * 0.2, y: Math.min(vAt.y, 0) * 0.5, z: -vAt.z * 0.1 },
            w: vec(),
          };
        } else {
          // Clips the tape: pops up a little and carries over, slower.
          events.push({ type: 'netCord', at: { ...at, z: 0 }, t: t + f * remaining });
          cur = {
            p: { x: at.x, y: h + r, z: -side * 1e-4 },
            v: {
              x: vAt.x * params.netCordSpeedKeep,
              y: Math.abs(vAt.y) * 0.3 + 0.5,
              z: vAt.z * params.netCordSpeedKeep,
            },
            w: scale(cur.w, 0.3),
          };
        }
        t += f * remaining;
        remaining -= f * remaining;
        continue;
      }
    }

    // --- Ground contact ---
    if (next.p.y < r && cur.v.y <= 0.3 && cur.p.y <= r + 1e-6 && Math.abs(next.v.y) < 0.6) {
      // Rolling / resting on the surface: no more bouncing.
      const rolled = rk4({ ...cur, v: { ...cur.v, y: 0 } }, remaining, { ...params, gravity: 0 });
      const roll = Math.exp(-1.5 * remaining);
      cur = {
        p: { x: rolled.p.x, y: r, z: rolled.p.z },
        v: { x: rolled.v.x * roll, y: 0, z: rolled.v.z * roll },
        w: vec(),
      };
      break;
    }
    if (next.p.y < r) {
      // Secant search for the contact time inside the step.
      let lo = 0;
      let hi = remaining;
      let yLo = cur.p.y - r;
      let yHi = next.p.y - r;
      let contact = next;
      let tc = remaining;
      for (let i = 0; i < 3; i++) {
        tc = lo + (hi - lo) * (yLo / (yLo - yHi));
        contact = rk4(cur, tc, params);
        const y = contact.p.y - r;
        if (Math.abs(y) < 1e-6) break;
        if (y > 0) {
          lo = tc;
          yLo = y;
        } else {
          hi = tc;
          yHi = y;
        }
      }
      events.push({ type: 'bounce', at: { x: contact.p.x, y: 0, z: contact.p.z }, t: t + tc });
      cur = {
        p: { x: contact.p.x, y: r, z: contact.p.z },
        v: {
          x: contact.v.x * params.bounceFriction,
          y: -contact.v.y * params.restitution,
          z: contact.v.z * params.bounceFriction,
        },
        w: scale(contact.w, params.bounceSpinKeep),
      };
      t += tc;
      remaining -= tc;
      continue;
    }

    cur = next;
    t += remaining;
    remaining = 0;
  }

  return { ball: cur, events };
}

/**
 * Run the full physics (net included) forward and report the first bounce.
 * Used for the landing marker, AI anticipation and movement assist.
 */
export function predictFirstBounce(
  ball: BallState,
  params: PhysicsParams = DEFAULT_PHYSICS,
  maxTime = 6,
): { at: Vec3; t: number; hitNet: boolean } | null {
  let b = ball;
  let t = 0;
  let hitNet = false;
  while (t < maxTime) {
    const res = stepBall(b, SIM_DT, params, t);
    for (const e of res.events) {
      if (e.type === 'net') hitNet = true;
      if (e.type === 'bounce') return { at: e.at, t: e.t, hitNet };
    }
    b = res.ball;
    t += SIM_DT;
  }
  return null;
}

export interface FlightSummary {
  /** First ground contact (ignoring the net). */
  landing: Vec3;
  tLand: number;
  /** Ball centre height where it crosses z = 0, or null if it never reaches the net. */
  netY: number | null;
  netX: number | null;
  /** Highest centre height reached. */
  apexY: number;
}

/**
 * Fast free-flight trace that ignores the net (used by the shot solver).
 * stopAt 'net' ends the trace at the net plane; 'apex' ends it once the ball starts falling.
 *
 * The solver flies hundreds of these for one shot, inside one frame, so this is `rk4` written out
 * in plain numbers: the same sums in the same order (BAL-11 checks every bit), without making a
 * dozen little objects per step.
 */
export function traceFlight(
  ball: BallState,
  params: PhysicsParams = DEFAULT_PHYSICS,
  stopAt: 'ground' | 'net' | 'apex' = 'ground',
  dt = 1 / 240,
  maxTime = 8,
): FlightSummary {
  const r = params.ballRadius;
  const { dragK, magnusK, gravity } = params;
  const half = dt / 2;
  const sixth = dt / 6;
  const { x: wx, y: wy, z: wz } = ball.w;
  let { x: px, y: py, z: pz } = ball.p;
  let { x: vx, y: vy, z: vz } = ball.v;
  let t = 0;
  let netY: number | null = null;
  let netX: number | null = null;
  let apexY = py;
  while (t < maxTime) {
    let k = -dragK * Math.sqrt(vx * vx + vy * vy + vz * vz);
    const a1x = k * vx + magnusK * (wy * vz - wz * vy);
    const a1y = k * vy + magnusK * (wz * vx - wx * vz) - gravity;
    const a1z = k * vz + magnusK * (wx * vy - wy * vx);
    const v2x = vx + a1x * half;
    const v2y = vy + a1y * half;
    const v2z = vz + a1z * half;
    k = -dragK * Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
    const a2x = k * v2x + magnusK * (wy * v2z - wz * v2y);
    const a2y = k * v2y + magnusK * (wz * v2x - wx * v2z) - gravity;
    const a2z = k * v2z + magnusK * (wx * v2y - wy * v2x);
    const v3x = vx + a2x * half;
    const v3y = vy + a2y * half;
    const v3z = vz + a2z * half;
    k = -dragK * Math.sqrt(v3x * v3x + v3y * v3y + v3z * v3z);
    const a3x = k * v3x + magnusK * (wy * v3z - wz * v3y);
    const a3y = k * v3y + magnusK * (wz * v3x - wx * v3z) - gravity;
    const a3z = k * v3z + magnusK * (wx * v3y - wy * v3x);
    const v4x = vx + a3x * dt;
    const v4y = vy + a3y * dt;
    const v4z = vz + a3z * dt;
    k = -dragK * Math.sqrt(v4x * v4x + v4y * v4y + v4z * v4z);
    const a4x = k * v4x + magnusK * (wy * v4z - wz * v4y);
    const a4y = k * v4y + magnusK * (wz * v4x - wx * v4z) - gravity;
    const a4z = k * v4z + magnusK * (wx * v4y - wy * v4x);
    const nx = px + (vx + (v2x + v3x) * 2 + v4x) * sixth;
    const ny = py + (vy + (v2y + v3y) * 2 + v4y) * sixth;
    const nz = pz + (vz + (v2z + v3z) * 2 + v4z) * sixth;
    const nvy = vy + (a1y + (a2y + a3y) * 2 + a4y) * sixth;

    if (ny > apexY) apexY = ny;
    if (stopAt === 'apex' && nvy < 0)
      return { landing: { x: nx, y: ny, z: nz }, tLand: t, netY, netX, apexY };
    if (netY === null && pz !== 0 && Math.sign(pz) !== Math.sign(nz)) {
      const f = pz / (pz - nz);
      netY = py + (ny - py) * f;
      netX = px + (nx - px) * f;
      if (stopAt === 'net')
        return { landing: { x: nx, y: ny, z: nz }, tLand: t, netY, netX, apexY };
    }
    if (ny < r) {
      const f = (py - r) / (py - ny);
      const landing = { x: px + (nx - px) * f, y: 0, z: pz + (nz - pz) * f };
      return { landing, tLand: t + f * dt, netY, netX, apexY };
    }
    vx += (a1x + (a2x + a3x) * 2 + a4x) * sixth;
    vy = nvy;
    vz += (a1z + (a2z + a3z) * 2 + a4z) * sixth;
    px = nx;
    py = ny;
    pz = nz;
    t += dt;
  }
  return { landing: { x: px, y: py, z: pz }, tLand: t, netY, netX, apexY };
}
