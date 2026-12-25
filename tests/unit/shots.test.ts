import { describe, expect, it } from 'vitest';
import {
  COURT,
  HALF_LENGTH,
  HALF_WIDTH,
  callServe,
  inKitchen,
  netHeightAt,
  type CourtHalf,
  type Side,
} from '../../src/sim/court';
import { DEFAULT_PHYSICS, makeBall, traceFlight } from '../../src/sim/physics';
import { createRng } from '../../src/sim/rng';
import {
  SHOT_PROFILES,
  type ShotType,
  type TimingGrade,
  applyShotError,
  rallyTarget,
  serveTarget,
  solveShot,
} from '../../src/sim/shots';
import { type Vec3, vec } from '../../src/sim/vec';

const R = DEFAULT_PHYSICS.ballRadius;
const K = COURT.kitchenDepth;

/** Ball-bottom clearance over the tape for a solved flight. */
const clearance = (netY: number | null, netX: number | null) =>
  netY === null || netX === null ? -Infinity : netY - R - netHeightAt(netX);

const ZONES: Record<string, { z: [number, number]; y: [number, number] }> = {
  dink: { z: [K, K + 0.8], y: [0.25, 0.6] },
  drop: { z: [K + 2.5, HALF_LENGTH + 0.3], y: [0.5, 1.0] },
  drive: { z: [K + 3, HALF_LENGTH + 0.3], y: [0.7, 1.1] },
  speedup: { z: [K, K + 1], y: [0.8, 1.2] },
  lob: { z: [K, HALF_LENGTH], y: [0.5, 1.1] },
  smash: { z: [K + 0.5, K + 3], y: [2.2, 2.6] },
};

describe('shot solver', () => {
  it('SHT-01 each rally shot lands within 10 cm of its target from 20 positions', () => {
    const rng = createRng(11);
    for (const [type, zone] of Object.entries(ZONES) as [ShotType, (typeof ZONES)[string]][]) {
      for (let i = 0; i < 20; i++) {
        const side: Side = i % 2 ? 'near' : 'far';
        const sgn = side === 'near' ? 1 : -1;
        const from = vec(
          rng.range(-HALF_WIDTH + 0.3, HALF_WIDTH - 0.3),
          rng.range(...zone.y),
          sgn * rng.range(...zone.z),
        );
        const target = rallyTarget(side, type, {
          right: rng.range(-1, 1),
          forward: rng.range(-1, 1),
        });
        const s = solveShot(from, target, SHOT_PROFILES[type]);
        const miss = Math.hypot(s.flight.landing.x - target.x, s.flight.landing.z - target.z);
        expect(miss, `${type} #${i}`).toBeLessThan(0.1);
        expect(clearance(s.flight.netY, s.flight.netX), `${type} #${i} clears net`).toBeGreaterThan(
          0,
        );
      }
    }
  });

  it('SHT-02 a dink from the kitchen line lands in the other kitchen, clearing the net by ≤ 30 cm', () => {
    const s = solveShot(vec(0.5, 0.4, K + 0.1), rallyTarget('near', 'dink'), SHOT_PROFILES.dink);
    expect(inKitchen(s.flight.landing.x, s.flight.landing.z)).toBe(true);
    expect(s.flight.landing.z).toBeLessThan(0);
    const c = clearance(s.flight.netY, s.flight.netX);
    expect(c).toBeGreaterThan(0);
    expect(c).toBeLessThanOrEqual(0.3);
  });

  it('SHT-03 a drive from the baseline leaves at 15–20 m/s and clears the net by ≤ 60 cm', () => {
    const s = solveShot(
      vec(1, 0.9, HALF_LENGTH - 0.5),
      rallyTarget('near', 'drive'),
      SHOT_PROFILES.drive,
    );
    const speed = Math.hypot(s.v.x, s.v.y, s.v.z);
    expect(speed).toBeGreaterThanOrEqual(15);
    expect(speed).toBeLessThanOrEqual(20);
    expect(clearance(s.flight.netY, s.flight.netX)).toBeLessThanOrEqual(0.6);
  });

  it('SHT-04 a lob peaks at 5–7 m and lands within 1.5 m of the baseline', () => {
    const s = solveShot(vec(0, 0.8, K + 0.3), rallyTarget('near', 'lob'), SHOT_PROFILES.lob);
    expect(s.flight.apexY).toBeGreaterThanOrEqual(5);
    expect(s.flight.apexY).toBeLessThanOrEqual(7);
    expect(HALF_LENGTH - Math.abs(s.flight.landing.z)).toBeLessThanOrEqual(1.5);
  });

  it('SHT-05 every serve type lands in the diagonal box from both ends and both courts', () => {
    for (const side of ['near', 'far'] as Side[]) {
      for (const half of ['right', 'left'] as CourtHalf[]) {
        const sgn = side === 'near' ? 1 : -1;
        const rightX = side === 'near' ? 1 : -1;
        const x = (half === 'right' ? rightX : -rightX) * 1.5;
        const from = vec(x, 0.7, sgn * (HALF_LENGTH + 0.2));
        for (const type of ['serveSoft', 'serveDeep', 'serveLob'] as ShotType[]) {
          const s = solveShot(from, serveTarget(side, half, type), SHOT_PROFILES[type]);
          expect(
            callServe(side, half, s.flight.landing.x, s.flight.landing.z),
            `${side} ${half} ${type}`,
          ).toBe('in');
        }
      }
    }
  });

  it('SHT-10 working out any shot takes few simulated flights: it happens within one frame', () => {
    let flights = 0;
    // Each flight reads gravity once.
    const params = Object.defineProperty({ ...DEFAULT_PHYSICS }, 'gravity', {
      get: () => (flights++, DEFAULT_PHYSICS.gravity),
    });
    const rng = createRng(5);
    let most = 0;
    for (const type of Object.keys(SHOT_PROFILES) as ShotType[])
      for (let i = 0; i < 60; i++) {
        const from = vec(rng.range(-4, 4), rng.range(0.1, 2.5), rng.range(0.3, HALF_LENGTH + 1));
        const aim = { right: rng.range(-1, 1), forward: rng.range(-1, 1) };
        flights = 0;
        solveShot(from, rallyTarget('near', type, aim), SHOT_PROFILES[type], params);
        most = Math.max(most, flights);
      }
    expect(most).toBeGreaterThan(10); // the count works
    expect(most).toBeLessThanOrEqual(200);
  });

  it('SHT-11 a soft shot at a high ball by the net is hit down, onto its target', () => {
    const from = vec(3.8, 2.04, 1.24);
    const s = solveShot(from, vec(0.06, 0, -1.79), SHOT_PROFILES.dink);
    expect(s.v.y).toBeLessThan(0);
    expect(s.ok).toBe(true);
  });
});

describe('shot error model', () => {
  const from = vec(1.5, 0.9, HALF_LENGTH - 1);
  const target = rallyTarget('near', 'drive');
  const solved = solveShot(from, target, SHOT_PROFILES.drive);

  const landings = (grade: TimingGrade, n = 300): Vec3[] => {
    const rng = createRng(5);
    return Array.from({ length: n }, () => {
      const v = applyShotError(from, solved.v, { grade }, rng);
      return traceFlight(makeBall(from, v, solved.w)).landing;
    });
  };
  const spread = (pts: Vec3[]) => {
    const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const mz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
    return Math.sqrt(pts.reduce((s, p) => s + (p.x - mx) ** 2 + (p.z - mz) ** 2, 0) / pts.length);
  };
  const meanX = (pts: Vec3[]) => pts.reduce((s, p) => s + p.x, 0) / pts.length;

  it('SHT-06 scatter grows from perfect to good to early/late', () => {
    const p = spread(landings('perfect'));
    const g = spread(landings('good'));
    const e = spread(landings('early'));
    expect(p).toBeLessThan(g);
    expect(g).toBeLessThan(e);
  });

  it('SHT-07 early pulls cross-court, late pushes down the line', () => {
    // Hitter is at +x, so cross-court is towards -x.
    const nominal = solved.flight.landing.x;
    expect(meanX(landings('early'))).toBeLessThan(nominal - 0.3);
    expect(meanX(landings('late'))).toBeGreaterThan(nominal + 0.3);
  });
});

describe('aiming', () => {
  it('SHT-09 aim moves the target the right way from both ends', () => {
    for (const side of ['near', 'far'] as Side[]) {
      const neutral = rallyTarget(side, 'drive');
      const right = rallyTarget(side, 'drive', { right: 1, forward: 0 });
      const deeper = rallyTarget(side, 'drive', { right: 0, forward: 1 });
      const shorter = rallyTarget(side, 'drive', { right: 0, forward: -1 });
      // Near player faces -z, so their right is +x; far player faces +z, so their right is -x.
      if (side === 'near') expect(right.x).toBeGreaterThan(neutral.x);
      else expect(right.x).toBeLessThan(neutral.x);
      expect(Math.abs(deeper.z)).toBeGreaterThan(Math.abs(neutral.z));
      expect(Math.abs(shorter.z)).toBeLessThan(Math.abs(neutral.z));
      // Always lands on the other side, in bounds.
      for (const t of [neutral, right, deeper, shorter]) {
        expect(Math.sign(t.z)).toBe(side === 'near' ? -1 : 1);
        expect(Math.abs(t.x)).toBeLessThanOrEqual(HALF_WIDTH);
        expect(Math.abs(t.z)).toBeLessThanOrEqual(HALF_LENGTH);
      }
    }
  });
});
