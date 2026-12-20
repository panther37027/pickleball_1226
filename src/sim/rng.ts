/**
 * Seeded pseudo-random number generator (mulberry32).
 * The simulation must use this instead of Math.random so that a seed plus
 * a list of inputs always reproduces the same rally (tests, replays, bug reports).
 */
export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Float in [min, max). */
  range(min: number, max: number): number;
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Approximately normal sample (Box–Muller), mean 0. */
  gaussian(stdDev?: number): number;
  /** Current internal state, to snapshot or restore. */
  readonly state: number;
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0;

  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    gaussian: (stdDev = 1) => {
      const u = 1 - next(); // (0, 1]
      const v = next();
      return stdDev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    get state() {
      return s;
    },
  };
}
