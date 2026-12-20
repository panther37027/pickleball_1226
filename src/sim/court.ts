/**
 * Regulation pickleball court geometry (USA Pickleball rulebook).
 * Units: metres. Origin at the centre of the net on the court surface.
 * x runs across the court (sideline to sideline), z runs along it (baseline to baseline),
 * y is up. The "near" side is z > 0, the "far" side is z < 0.
 */

const FT = 0.3048;
const IN = 0.0254;

export const COURT = {
  width: 20 * FT, // 6.096 m, sideline to sideline
  length: 44 * FT, // 13.411 m, baseline to baseline
  kitchenDepth: 7 * FT, // 2.134 m from the net on each side
  lineWidth: 2 * IN, // 0.0508 m
  netHeightPost: 36 * IN, // 0.9144 m at the sidelines
  netHeightCenter: 34 * IN, // 0.8636 m at the centre
  netPostOffset: 12 * IN, // posts stand 12 in outside each sideline
} as const;

export const HALF_WIDTH = COURT.width / 2;
export const HALF_LENGTH = COURT.length / 2;

/**
 * Net top height at a given x, modelled as a parabola from the centre (34 in)
 * to the posts (36 in), clamped beyond the posts.
 */
export function netHeightAt(x: number): number {
  const postX = HALF_WIDTH + COURT.netPostOffset;
  const t = Math.min(Math.abs(x) / postX, 1);
  return COURT.netHeightCenter + (COURT.netHeightPost - COURT.netHeightCenter) * t * t;
}

/** The two ends of the court. "near" is z > 0 (the default camera end), "far" is z < 0. */
export type Side = 'near' | 'far';
/** Left/right service court, from the point of view of a player on that side facing the net. */
export type CourtHalf = 'right' | 'left';

export const sideOf = (z: number): Side => (z >= 0 ? 'near' : 'far');
export const otherSide = (s: Side): Side => (s === 'near' ? 'far' : 'near');
/** +1 for near (z > 0), -1 for far. */
export const sideSign = (s: Side): number => (s === 'near' ? 1 : -1);

/** In bounds, lines included (boundary coordinates are the outer edges of the lines). */
export function isIn(x: number, z: number): boolean {
  return Math.abs(x) <= HALF_WIDTH && Math.abs(z) <= HALF_LENGTH;
}

/** In the non-volley zone (kitchen) on either side; the kitchen line is part of the kitchen. */
export function inKitchen(x: number, z: number): boolean {
  return Math.abs(x) <= HALF_WIDTH && Math.abs(z) <= COURT.kitchenDepth;
}

/**
 * x sign of a side's right or left service court. A player faces the net, so
 * "right" for the near player (facing -z) is +x, and for the far player (facing +z) is -x.
 */
export function courtHalfSign(side: Side, half: CourtHalf): number {
  const right = side === 'near' ? 1 : -1;
  return half === 'right' ? right : -right;
}

/** Which service court (right/left) a player at x stands in. */
export function courtHalfAt(side: Side, x: number): CourtHalf {
  return Math.sign(x || 1e-9) === courtHalfSign(side, 'right') ? 'right' : 'left';
}

export type ServeCall = 'in' | 'short' | 'long' | 'wide' | 'wrongSide';

/**
 * Line call for a serve's first bounce. The serve must land in the diagonal
 * service court on the other side. The centreline, sideline and baseline count
 * as in; the kitchen line counts as short.
 */
export function callServe(
  serverSide: Side,
  serverHalf: CourtHalf,
  x: number,
  z: number,
): ServeCall {
  const recvSide = otherSide(serverSide);
  if (sideOf(z) !== recvSide || z === 0) return 'short';
  const absZ = Math.abs(z);
  // The receiver's court diagonal to the server is the same named half (right → right).
  const boxSign = courtHalfSign(recvSide, serverHalf);
  if (absZ <= COURT.kitchenDepth) return 'short';
  if (absZ > HALF_LENGTH) return 'long';
  if (Math.abs(x) > HALF_WIDTH) return 'wide';
  if (x !== 0 && Math.sign(x) !== boxSign) return 'wrongSide';
  return 'in';
}
