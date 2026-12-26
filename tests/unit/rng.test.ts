import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/sim/rng';

describe('rng', () => {
  it('RNG-01 same seed gives the same sequence', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it('RNG-02 different seeds give different sequences', () => {
    const a = createRng(1);
    const b = createRng(2);
    const same = Array.from({ length: 20 }, () => a.next() === b.next()).filter(Boolean).length;
    expect(same).toBeLessThan(2);
  });

  it('RNG-03 next() stays in [0, 1) and int() stays in bounds', () => {
    const r = createRng(7);
    const seen = new Set<number>();
    let [low, high] = [1, 0];
    for (let i = 0; i < 10000; i++) {
      const v = r.next();
      low = Math.min(low, v);
      high = Math.max(high, v);
      seen.add(r.int(1, 6));
    }
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeLessThan(1);
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('RNG-04 gaussian has roughly zero mean and the requested spread', () => {
    const r = createRng(99);
    const n = 20000;
    const xs = Array.from({ length: n }, () => r.gaussian(2));
    const mean = xs.reduce((s, x) => s + x, 0) / n;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(sd).toBeGreaterThan(1.9);
    expect(sd).toBeLessThan(2.1);
  });
});
