/** Small sums used all over the game and its drawing. */

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 0..1 to 0..1, starting and ending gently. */
export const ease = (t: number): number => t * t * (3 - 2 * t);

/** 0 at `a`, 1 at `b`, easing between them and steady beyond. */
export const smooth = (a: number, b: number, v: number): number =>
  ease(clamp((v - a) / (b - a), 0, 1));
