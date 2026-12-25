import { describe, expect, it } from 'vitest';
import { AdaptiveResolution, sharpest } from '../../src/render/resolution';

/** Play `seconds` where a frame takes `cost(ratio)` ms, on a screen that refreshes every `vsync`. */
function play(
  r: AdaptiveResolution,
  seconds: number,
  cost: (ratio: number) => number,
  vsync = 1000 / 60,
) {
  let changes = 0;
  let late = 0;
  let frames = 0;
  for (let t = 0; t < seconds * 1000; frames++) {
    // Between refreshes the average is what counts, as with a real display queue.
    const ms = Math.max(vsync, cost(r.ratio));
    if (ms > vsync * 1.1) late++;
    if (r.frame(ms) !== null) changes++;
    t += ms;
  }
  return { changes, late: late / frames };
}

describe('drawing resolution', () => {
  it('RES-01 stays at the sharpest when frames are quick, on any screen', () => {
    for (const vsync of [1000 / 60, 1000 / 75, 1000 / 144]) {
      const r = new AdaptiveResolution(1.5);
      expect(play(r, 60, () => 5, vsync).changes).toBe(0);
      expect(r.ratio).toBe(1.5);
    }
  });

  it('RES-02 on a slow chip it goes coarser until play is smooth, then settles', () => {
    // 26 ms at full size, most of it per pixel.
    const cost = (ratio: number) => 4 + 22 * ratio * ratio;
    const r = new AdaptiveResolution(1);
    play(r, 12, cost);
    expect(cost(r.ratio)).toBeLessThan(19.5);
    expect(r.ratio).toBeGreaterThan(0.6);
    const settled = play(r, 180, cost);
    expect(settled.changes).toBeLessThan(12); // a rare try at sharper, not a constant wobble
    expect(settled.late).toBeLessThan(0.12);
  });

  it('RES-03 gets sharp again after something else was slowing the computer', () => {
    const r = new AdaptiveResolution(1);
    play(r, 6, (ratio) => 6 + 22 * ratio * ratio);
    expect(r.ratio).toBeLessThan(1);
    play(r, 120, () => 6);
    expect(r.ratio).toBe(1);
  });

  it('RES-04 goes back to sharp and stays there when fewer pixels do not help (a 30 fps limit)', () => {
    const r = new AdaptiveResolution(1);
    play(r, 60, () => 1000 / 30);
    expect(r.ratio).toBe(1);
    expect(play(r, 60, () => 1000 / 30).changes).toBe(0);
    r.reset(1.25); // a new window size: worth another look
    expect(r.ratio).toBe(1.25);
    play(r, 5, (ratio) => 30 * ratio);
    expect(r.ratio).toBeLessThan(1.25);
  });

  it('RES-06 a late frame now and then is not a reason to blur the picture', () => {
    const r = new AdaptiveResolution(1);
    let n = 0;
    // One in ten misses its turn: about 55 a second.
    expect(play(r, 60, () => (++n % 10 ? 10 : 33.3)).changes).toBe(0);
  });

  it('RES-05 pauses and long gaps are not slow frames, and huge screens start below full size', () => {
    const r = new AdaptiveResolution(1);
    for (let i = 0; i < 500; i++) expect(r.frame(i % 2 ? 5000 : 0)).toBeNull();
    expect(sharpest(1, 1920, 1080)).toBe(1);
    expect(sharpest(3, 390, 844)).toBe(2);
    expect(sharpest(2, 1920, 1080)).toBeLessThan(1.4);
    expect(sharpest(1, 3840, 2160)).toBeLessThan(0.7);
    expect(sharpest(1, 9000, 9000)).toBe(0.6);
  });

  it('RES-07 a busy processor is no reason to blur the picture, and it never gets very soft', () => {
    const r = new AdaptiveResolution(1);
    for (let i = 0; i < 3000; i++) expect(r.frame(28, 22)).toBeNull();
    expect(r.ratio).toBe(1);
    // A graphics chip far too slow, always a little better for fewer pixels.
    const slow = new AdaptiveResolution(1);
    let least = 1;
    for (let i = 0; i < 3000; i++) {
      slow.frame(8 + 80 * slow.ratio ** 2, 5);
      least = Math.min(least, slow.ratio);
    }
    expect(least).toBe(0.7);
  });
});
