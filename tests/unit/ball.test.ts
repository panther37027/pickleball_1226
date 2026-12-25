import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PHYSICS,
  SIM_DT,
  type BallEvent,
  type BallState,
  type PhysicsParams,
  makeBall,
  predictFirstBounce,
  rk4,
  stepBall,
  traceFlight,
} from '../../src/sim/physics';
import { netHeightAt } from '../../src/sim/court';
import { createRng } from '../../src/sim/rng';
import { isFiniteVec, vec } from '../../src/sim/vec';

const R = DEFAULT_PHYSICS.ballRadius;
const IN = 0.0254;

/** Step for `seconds`, collecting events. */
function run(
  ball: BallState,
  seconds: number,
  params: PhysicsParams = DEFAULT_PHYSICS,
  dt = SIM_DT,
) {
  const events: BallEvent[] = [];
  const states: BallState[] = [];
  let b = ball;
  let t = 0;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    const res = stepBall(b, dt, params, t);
    events.push(...res.events);
    b = res.ball;
    states.push(b);
    t += dt;
  }
  return { ball: b, events, states };
}

describe('ball physics', () => {
  it('BAL-01 a 78 in drop rebounds 30–34 in', () => {
    const { states, events } = run(makeBall(vec(0, 78 * IN + R, 3)), 2);
    const firstBounce = events.find((e) => e.type === 'bounce');
    expect(firstBounce).toBeDefined();
    const after = states.filter((_, i) => (i + 1) * SIM_DT > firstBounce!.t);
    const secondBounce = events.filter((e) => e.type === 'bounce')[1];
    const window = after.filter(
      (_, i) => !secondBounce || firstBounce!.t + i * SIM_DT < secondBounce.t,
    );
    const peak = Math.max(...window.map((s) => s.p.y)) - R;
    expect(peak).toBeGreaterThanOrEqual(30 * IN);
    expect(peak).toBeLessThanOrEqual(34 * IN);
  });

  it('BAL-02 with drag and spin off, flight matches the parabola within 1 mm', () => {
    const params = { ...DEFAULT_PHYSICS, dragK: 0, magnusK: 0 };
    const start = makeBall(vec(0, 1, 5), vec(1, 6, -5));
    const t = 0.5;
    const { ball } = run(start, t, params);
    const g = params.gravity;
    expect(ball.p.x).toBeCloseTo(0 + 1 * t, 3);
    expect(ball.p.y).toBeCloseTo(1 + 6 * t - 0.5 * g * t * t, 3);
    expect(ball.p.z).toBeCloseTo(5 - 5 * t, 3);
  });

  it('BAL-03 drag shortens the flight', () => {
    const launch = makeBall(vec(0, 1, 6), vec(0, 5, -12));
    const withDrag = predictFirstBounce(launch);
    const noDrag = predictFirstBounce(launch, { ...DEFAULT_PHYSICS, dragK: 0 });
    expect(withDrag).not.toBeNull();
    expect(noDrag).not.toBeNull();
    expect(Math.abs(withDrag!.at.z - 6)).toBeLessThan(Math.abs(noDrag!.at.z - 6));
  });

  it('BAL-04 never sinks into the floor, even at 40 m/s', () => {
    const { states } = run(makeBall(vec(1, 0.5, 4), vec(0, -40, 0)), 3);
    for (const s of states) expect(s.p.y).toBeGreaterThanOrEqual(R - 1e-6);
  });

  it('BAL-05 a ball below the tape hits the net and stays on the hitter side', () => {
    const { events, states } = run(makeBall(vec(0, 0.5, 3), vec(0, 0, -10)), 2);
    expect(events.some((e) => e.type === 'net')).toBe(true);
    for (const s of states) expect(s.p.z).toBeGreaterThan(0);
  });

  it('BAL-06 a ball clipping the tape carries over', () => {
    const y0 = netHeightAt(0) + 0.02;
    const { events, ball } = run(makeBall(vec(0, y0, 0.4), vec(0, 0, -8)), 1);
    expect(events.some((e) => e.type === 'netCord')).toBe(true);
    expect(events.some((e) => e.type === 'net')).toBe(false);
    expect(ball.p.z).toBeLessThan(0);
  });

  it('BAL-07 bounce position is within 1 cm of a fine-step reference', () => {
    const start = makeBall(vec(0.5, 1.2, 6), vec(-1, 3, -11), vec(-60, 0, 0));
    const coarse = run(start, 2).events.find((e) => e.type === 'bounce')!;
    const fine = run(start, 2, DEFAULT_PHYSICS, 1 / 4000).events.find((e) => e.type === 'bounce')!;
    expect(Math.hypot(coarse.at.x - fine.at.x, coarse.at.z - fine.at.z)).toBeLessThan(0.01);
  });

  it('BAL-08 same inputs give bit-identical trajectories', () => {
    const start = makeBall(vec(0.3, 0.9, 6), vec(0.5, 4, -14), vec(-80, 0, 5));
    const a = run(start, 3).states.map((s) => [s.p.x, s.p.y, s.p.z]);
    const b = run(start, 3).states.map((s) => [s.p.x, s.p.y, s.p.z]);
    expect(a).toEqual(b);
  });

  it('BAL-09 predictor matches the actual first bounce within 5 cm', () => {
    const start = makeBall(vec(-1, 1, 5.5), vec(1.2, 5, -10), vec(-50, 0, 0));
    const predicted = predictFirstBounce(start)!;
    const actual = run(start, 3).events.find((e) => e.type === 'bounce')!;
    expect(Math.hypot(predicted.at.x - actual.at.x, predicted.at.z - actual.at.z)).toBeLessThan(
      0.05,
    );
  });

  it('BAL-10 no NaN or Infinity across 10,000 random launches', () => {
    const rng = createRng(2026);
    for (let i = 0; i < 10_000; i++) {
      let b = makeBall(
        vec(rng.range(-4, 4), rng.range(0.1, 3), rng.range(-8, 8)),
        vec(rng.range(-10, 10), rng.range(-25, 25), rng.range(-30, 30)),
        vec(rng.range(-200, 200), rng.range(-50, 50), rng.range(-200, 200)),
      );
      for (let s = 0; s < 120; s++) b = stepBall(b, SIM_DT).ball;
      expect(isFiniteVec(b.p) && isFiniteVec(b.v)).toBe(true);
      expect(b.p.y).toBeGreaterThanOrEqual(R - 1e-6);
    }
  });

  it('BAL-11 the quick flight trace gives exactly the same flight as stepping the ball', () => {
    const rng = createRng(11);
    const r = (a: number, b: number) => a + rng.next() * (b - a);
    for (let i = 0; i < 300; i++) {
      const ball = makeBall(
        vec(r(-3, 3), r(0.2, 2.2), r(-7, 7)),
        vec(r(-10, 10), r(-6, 14), r(-20, 20)),
        vec(r(-100, 100), r(-20, 20), r(-100, 100)),
      );
      const dt = i % 2 ? 1 / 120 : 1 / 240;
      const quick = traceFlight(ball, DEFAULT_PHYSICS, 'ground', dt);
      let cur = ball;
      let t = 0;
      let apex = ball.p.y;
      for (;;) {
        const next = rk4(cur, dt, DEFAULT_PHYSICS);
        apex = Math.max(apex, next.p.y);
        if (next.p.y < DEFAULT_PHYSICS.ballRadius) {
          const f = (cur.p.y - DEFAULT_PHYSICS.ballRadius) / (cur.p.y - next.p.y);
          // toBe, not toBeCloseTo: a match must play out the same.
          expect(quick.landing.x).toBe(cur.p.x + (next.p.x - cur.p.x) * f);
          expect(quick.landing.z).toBe(cur.p.z + (next.p.z - cur.p.z) * f);
          expect(quick.tLand).toBe(t + f * dt);
          expect(quick.apexY).toBe(apex);
          break;
        }
        cur = next;
        t += dt;
      }
    }
  });
});
