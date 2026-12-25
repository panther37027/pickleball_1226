import { describe, expect, it } from 'vitest';
import { GRAPH_LENGTH, PerfCounter, drawText, graphLines, rangeText } from '../../src/ui/perf';

describe('frame rate overlay', () => {
  it('PRF-01 counts frames per second; a hitch shows, a pause is not a slow frame', () => {
    const c = new PerfCounter(500);
    let t = 1000;
    const next = (gap: (i: number) => number) => {
      for (let i = 0; i < 60; i++) {
        const fps = c.frame((t += gap(i)));
        if (fps !== null) return fps;
      }
      throw new Error('no rate');
    };
    // 60 fps with one 50 ms hitch
    const hitch = next((i) => (i === 10 ? 50 : 1000 / 60));
    expect(hitch).toBeGreaterThan(50);
    expect(hitch).toBeLessThan(59);
    // A steady 30 fps
    expect(next(() => 1000 / 30)).toBeCloseTo(30, 0);
    // Paused for 5 s, then resumed: the gap doesn't count.
    c.reset();
    t += 5000;
    expect(next(() => 1000 / 60)).toBeCloseTo(60, 0);
    expect(drawText(120, 85_400, 0.86)).toBe('120 draws · 85k tris · 86% resolution');
  });

  it('PRF-02 the graph has the newest rate at the right, breaks at a pause, and fits a faster screen', () => {
    const { lines, top } = graphLines([60, 30, null, 0], GRAPH_LENGTH - 1, 100);
    expect(top).toBe(60);
    expect(lines).toEqual([
      [
        [GRAPH_LENGTH - 4, 0],
        [GRAPH_LENGTH - 3, 50],
      ],
      [[GRAPH_LENGTH - 1, 100]],
    ]);
    const quick = graphLines([144, 72], 100, 100);
    expect(quick.top).toBe(144);
    expect(quick.lines[0]!.map(([, y]) => y)).toEqual([0, 50]);
    expect(graphLines([], 100, 100).lines).toEqual([]);
    // Its highest and lowest, for the numbers beside it.
    expect(rangeText([59.6, 41.2, null, 55])).toBe('max 60\nmin 41');
    expect(rangeText([])).toBe('');
  });
});
