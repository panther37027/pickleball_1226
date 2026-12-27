/**
 * The touch controls' side of the game: a stick that appears under the left thumb, and shot buttons
 * for the right. No DOM here (see ui/touchControls.ts), so it can be tested.
 */

export type Shot = 'dink' | 'drive' | 'lob';
export const SHOTS: readonly Shot[] = ['dink', 'drive', 'lob'];

/** How far the thumb moves from where it landed for full speed, CSS pixels. */
export const STICK_REACH = 52;
/** Closer to the middle than this share of it is a resting thumb, not a push. */
const REST = 0.18;

export class TouchInput {
  /** The finger on the stick, where the stick's middle is, and where the finger is. */
  private finger: { id: number; x0: number; y0: number; x: number; y: number } | null = null;
  private pressed = new Set<Shot>();

  /** A finger landed where the stick goes. A second one there changes nothing. */
  down(id: number, x: number, y: number): boolean {
    if (this.finger) return false;
    this.finger = { id, x0: x, y0: y, x, y };
    return true;
  }

  move(id: number, x: number, y: number): void {
    const f = this.finger;
    if (f?.id !== id) return;
    f.x = x;
    f.y = y;
    // Past the edge the whole stick comes along, so turning back always answers at once.
    const far = Math.hypot(x - f.x0, y - f.y0);
    if (far <= STICK_REACH) return;
    const over = 1 - STICK_REACH / far;
    f.x0 += (x - f.x0) * over;
    f.y0 += (y - f.y0) * over;
  }

  up(id: number): void {
    if (this.finger?.id === id) this.finger = null;
  }

  press(shot: Shot): void {
    this.pressed.add(shot);
  }

  /** Where to draw the stick, or null with no thumb on it. */
  get shown(): { x0: number; y0: number; x: number; y: number } | null {
    return this.finger;
  }

  /** Right = +x, up = +y, length ≤ 1. */
  get stick(): { x: number; y: number } {
    const f = this.finger;
    if (!f) return { x: 0, y: 0 };
    const x = (f.x - f.x0) / STICK_REACH;
    const y = (f.y0 - f.y) / STICK_REACH;
    const len = Math.hypot(x, y);
    if (len < REST) return { x: 0, y: 0 };
    // From still at the edge of the rest zone to full speed at the end of its reach.
    const k = Math.min(1, (len - REST) / (1 - REST)) / len;
    return { x: x * k, y: y * k };
  }

  /** Was this shot pressed since the last call? */
  take(shot: Shot): boolean {
    return this.pressed.delete(shot);
  }

  clearPresses(): void {
    this.pressed.clear();
  }

  /** Everything let go: the page lost the fingers, or play stopped. */
  reset(): void {
    this.finger = null;
    this.pressed.clear();
  }
}

/** Phones and tablets, but not a laptop that happens to have a touchscreen. */
export function isTouchDevice(o: {
  /** The main way of pointing is a finger. */
  coarse: boolean;
  touchPoints: number;
  userAgent: string;
}): boolean {
  if (o.coarse || /iPhone|iPad|Android/.test(o.userAgent)) return true;
  // An iPad says it's a Mac, but no Mac has a touchscreen.
  return /Macintosh/.test(o.userAgent) && o.touchPoints > 1;
}
