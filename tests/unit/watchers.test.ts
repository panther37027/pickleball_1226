import { describe, expect, it } from 'vitest';
import { MOST_WATCHERS, Watchers } from '../../src/render/watchers';

const DT = 1 / 60;
/** People in a row at x = -10, facing the court (+x). */
const crowd = (n: number) => {
  const w = new Watchers();
  for (let i = 0; i < n; i++)
    w.add({ x: -10, z: i - n / 2, yaw: Math.PI / 2, seed: (i * 0.618) % 1 });
  return w;
};
const watch = (w: Watchers, seconds: number, at: (t: number) => { x: number; z: number }) => {
  const frames: number[][] = [];
  for (let t = 0; t < seconds; t += DT) {
    w.update(DT, at(t));
    frames.push([...w.turns]);
  }
  return frames;
};
const N = 12;
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;

describe('spectators watching', () => {
  it('CRW-01 heads follow the ball from one end of the court to the other, and back', () => {
    const w = crowd(N);
    // Facing +x, the +z end is to the right (a smaller angle), and the -z end to the left.
    const far = watch(w, 1.5, () => ({ x: 0, z: 7 })).at(-1)!;
    const near = watch(w, 1.5, () => ({ x: 0, z: -7 })).at(-1)!;
    expect(mean(far.slice(0, N))).toBeLessThan(-0.25);
    expect(mean(near.slice(0, N))).toBeGreaterThan(0.25);
  });

  it('CRW-02 everyone does it differently: some late, some less, and all glance away at times', () => {
    const w = crowd(N);
    watch(w, 1.9, () => ({ x: 0, z: 7 }));
    const early = watch(w, 0.25, () => ({ x: 0, z: -7 }))
      .at(-1)!
      .slice(0, N);
    expect(new Set(early.map((v) => v.toFixed(3))).size).toBe(N);
    expect(Math.max(...early) - Math.min(...early)).toBeGreaterThan(0.1);
    // A ball straight ahead for a minute: mostly on it, but not all the time.
    const still = watch(crowd(N), 60, () => ({ x: 0, z: 0 }));
    for (let i = 0; i < N; i++) {
      const own = still.map((f) => f[i]!);
      const usual = [...own].sort((a, b) => a - b)[own.length >> 1]!; // on the ball
      const away = own.filter((v) => Math.abs(v - usual) > 0.15).length / own.length;
      expect(away, `person ${i}`).toBeGreaterThan(0.01);
      expect(away, `person ${i}`).toBeLessThan(0.3);
    }
  });

  it('CRW-03 no head turns too far or too fast, even when the ball jumps or goes behind', () => {
    const w = crowd(N);
    let last = [...w.turns];
    const wild = watch(w, 30, (t) => ({
      x: Math.sin(Math.floor(t * 2) * 7) * 20,
      z: Math.cos(Math.floor(t * 2) * 5) * 20,
    }));
    for (const f of wild) {
      f.forEach((v, i) => {
        expect(Math.abs(v)).toBeLessThanOrEqual(1.06);
        expect(Math.abs(v - last[i]!)).toBeLessThanOrEqual(3.5 * DT + 1e-6);
      });
      last = f;
    }
    // Right behind them: they face front again, but for a glance.
    const behind = watch(w, 3, () => ({ x: -40, z: 0 }))
      .at(-1)!
      .slice(0, N);
    expect(behind.filter((v) => Math.abs(v) < 0.05).length).toBeGreaterThan(N * 0.6);
  });

  it('CRW-04 the same every visit; a pause changes nothing; a new location starts empty', () => {
    const [a, b] = [crowd(N), crowd(N)];
    const ball = (t: number) => ({ x: 3, z: Math.sin(t * 3) * 6 });
    expect(watch(a, 5, ball).at(-1)).toEqual(watch(b, 5, ball).at(-1));
    const before = [...a.turns];
    a.update(0, { x: 0, z: 99 });
    expect([...a.turns]).toEqual(before);
    a.clear();
    a.update(DT, { x: 0, z: 9 });
    expect(a.turns.every((v) => v === 0)).toBe(true);
    expect(crowd(MOST_WATCHERS + 5).turns.length).toBe(MOST_WATCHERS); // more would share
  });
});
