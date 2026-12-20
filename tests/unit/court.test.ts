import { describe, expect, it } from 'vitest';
import {
  COURT,
  HALF_WIDTH,
  callServe,
  courtHalfAt,
  courtHalfSign,
  inKitchen,
  isIn,
  netHeightAt,
} from '../../src/sim/court';

describe('court geometry', () => {
  it('CRT-01 regulation dimensions', () => {
    expect(COURT.width).toBeCloseTo(6.096, 3);
    expect(COURT.length).toBeCloseTo(13.411, 3);
    expect(COURT.kitchenDepth).toBeCloseTo(2.134, 3);
  });

  it('CRT-07 net is 34 in at centre, 36 in at the posts, rising in between', () => {
    expect(netHeightAt(0)).toBeCloseTo(0.8636, 4);
    expect(netHeightAt(HALF_WIDTH + COURT.netPostOffset)).toBeCloseTo(0.9144, 4);
    let prev = netHeightAt(0);
    for (let x = 0.1; x <= HALF_WIDTH; x += 0.1) {
      const h = netHeightAt(x);
      expect(h).toBeGreaterThanOrEqual(prev);
      expect(netHeightAt(-x)).toBeCloseTo(h, 10); // symmetric
      prev = h;
    }
  });
});

describe('court zones and serve calls', () => {
  const HL = COURT.length / 2;
  const K = COURT.kitchenDepth;

  it('CRT-02 a ball on the sideline or baseline is in', () => {
    expect(isIn(HALF_WIDTH, 3)).toBe(true);
    expect(isIn(-HALF_WIDTH, -3)).toBe(true);
    expect(isIn(0, HL)).toBe(true);
    expect(isIn(1, -HL)).toBe(true);
  });

  it('CRT-03 1 mm outside the line is out', () => {
    expect(isIn(HALF_WIDTH + 0.001, 3)).toBe(false);
    expect(isIn(0, -HL - 0.001)).toBe(false);
  });

  it('CRT-04 a serve on the kitchen line is short', () => {
    expect(callServe('near', 'right', -1, -K)).toBe('short');
    expect(callServe('far', 'right', 1, K)).toBe('short');
    expect(inKitchen(0, K)).toBe(true);
  });

  it('CRT-05 serve on the centreline, sideline or baseline of the right box is in', () => {
    // Near server in the right court (+x) serves diagonally to x <= 0 on the far side.
    expect(callServe('near', 'right', 0, -4)).toBe('in');
    expect(callServe('near', 'right', -HALF_WIDTH, -4)).toBe('in');
    expect(callServe('near', 'right', -1, -HL)).toBe('in');
    expect(callServe('near', 'right', -1, -HL - 0.01)).toBe('long');
    expect(callServe('near', 'right', -HALF_WIDTH - 0.01, -4)).toBe('wide');
    expect(callServe('near', 'right', 1, -4)).toBe('wrongSide');
  });

  it('CRT-06 diagonal service courts for each server position', () => {
    expect(courtHalfSign('near', 'right')).toBe(1);
    expect(courtHalfSign('far', 'right')).toBe(-1);
    expect(courtHalfAt('near', 1)).toBe('right');
    expect(courtHalfAt('far', 1)).toBe('left');
    expect(callServe('near', 'left', 1, -4)).toBe('in');
    expect(callServe('far', 'right', 1, 4)).toBe('in');
    expect(callServe('far', 'left', -1, 4)).toBe('in');
  });
});
