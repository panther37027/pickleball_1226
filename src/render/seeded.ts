/**
 * The same run of random numbers (0..1) on every visit, so scenery and crowds always look the same.
 * `seed` is a whole number above 0.
 */
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
