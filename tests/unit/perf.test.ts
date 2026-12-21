import { describe, expect, it } from 'vitest';
import { PerfCounter, perfText } from '../../src/ui/perf';

describe('frame rate overlay', () => {
  it('PRF-01 counts frames per second, frame time, the worst frame and our own work; a pause is not a slow frame', () => {
    const c = new PerfCounter(500);
    let t = 1000;
    let snap = null;
    // 60 fps with one 50 ms hitch
    for (let i = 0; i < 40 && !snap; i++) {
      t += i === 10 ? 50 : 1000 / 60;
      snap = c.frame(t, 4);
    }
    expect(snap).not.toBeNull();
    expect(snap!.worstMs).toBeCloseTo(50);
    expect(snap!.workMs).toBeCloseTo(4);
    expect(snap!.fps).toBeGreaterThan(50);
    expect(snap!.fps).toBeLessThan(60);
    // A steady 30 fps
    snap = null;
    for (let i = 0; i < 40 && !snap; i++) snap = c.frame((t += 1000 / 30), 2);
    expect(snap!.fps).toBeCloseTo(30, 0);
    expect(snap!.frameMs).toBeCloseTo(33.3, 0);
    // Paused for 5 s, then resumed: the gap doesn't count.
    c.reset();
    t += 5000;
    snap = null;
    for (let i = 0; i < 40 && !snap; i++) snap = c.frame((t += 1000 / 60), 1);
    expect(snap!.worstMs).toBeLessThan(20);
    expect(perfText(snap, 120, 85_400)).toMatch(
      /^60 fps · 16\.7 ms .*\nwork 1\.0 ms · 120 draws · 85k tris$/,
    );
    expect(perfText(null, 1, 0)).toContain('-- fps');
  });
});
