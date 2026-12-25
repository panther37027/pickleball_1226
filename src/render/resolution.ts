/**
 * Keeps play smooth on slower graphics chips by drawing fewer pixels when frames take too long,
 * and more again when there's room. Menus and text are drawn by the browser, so they stay sharp.
 * Pure logic: it only says what the renderer's pixel ratio should be.
 */

/**
 * Slower than this on average (about 51 a second), twice running, and the picture gets coarser. The
 * odd late frame is normal and not worth a softer picture.
 */
const SLOW_MS = 19.5;
/** At or under this there may be room for a sharper one. */
const FAST_MS = 17.2;
/** Frames looked at before each decision, and how many good ones in a row before going sharper. */
const LOOK = 45;
const STEADY = 360;
/** Each step's share of the last; about a quarter fewer pixels. */
const STEP = 0.86;
/** Never coarser than this many drawn pixels per CSS pixel, nor more than this many in all. */
const COARSEST = 0.6;
/** How far it goes to keep play smooth: any softer and the players look blurred, for little gain. */
const SOFTEST = 0.7;
/** When the processor alone needs this long a frame, ms, fewer pixels won't make play smooth. */
const BUSY_MS = 14;
const MOST_PIXELS = 3_700_000;

export const sharpest = (devicePixelRatio: number, width: number, height: number): number =>
  Math.max(
    COARSEST,
    Math.min(devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / Math.max(1, width * height))),
  );

export class AdaptiveResolution {
  ratio: number;
  private sum = 0;
  private work = 0;
  private count = 0;
  private good = 0;
  /** Good frames wanted before trying sharper: more after each try that didn't hold. */
  private patience = STEADY;
  private justRaised = false;
  /** The last look was slow too. */
  private slowBefore = false;
  /** Average frame time and ratio before going coarser, to see whether it helped. */
  private before: { ms: number; ratio: number; steps: number } | null = null;
  /** Coarser didn't help (a 30 fps limit, or a busy processor): leave it alone. */
  private hopeless = false;

  constructor(private top: number) {
    this.ratio = top;
  }

  /** The window or screen changed: start again from the sharpest. */
  reset(top: number): void {
    this.top = top;
    this.ratio = top;
    this.patience = STEADY;
    this.hopeless = false;
    this.before = null;
    this.justRaised = false;
    this.pause();
  }

  /** Drawing stopped, or something slow is about to happen: don't count it. */
  pause(): void {
    this.sum = 0;
    this.work = 0;
    this.count = 0;
    this.good = 0;
    this.slowBefore = false;
  }

  /**
   * Give the time since the last frame and how much of it the processor was at work on it, ms.
   * Returns a new pixel ratio, or null for no change.
   */
  frame(ms: number, work = 0): number | null {
    if (this.hopeless || ms <= 0 || ms > 250) return null;
    this.sum += ms;
    this.work += work;
    if (++this.count < LOOK) return null;
    const mean = this.sum / this.count;
    const busy = this.work / this.count > BUSY_MS;
    this.sum = 0;
    this.work = 0;
    this.count = 0;
    if (mean > SLOW_MS) {
      const again = this.slowBefore;
      this.slowBefore = !again;
      this.good = 0;
      return again && !busy ? this.coarser(mean) : null;
    }
    this.slowBefore = false;
    this.before = null;
    this.good = mean <= FAST_MS ? this.good + LOOK : 0;
    if (this.good < this.patience || this.ratio >= this.top) {
      if (this.good >= STEADY) this.justRaised = false;
      return null;
    }
    this.good = 0;
    this.justRaised = true;
    this.ratio = Math.min(this.top, this.ratio / STEP);
    return this.ratio;
  }

  private coarser(mean: number): number | null {
    this.good = 0;
    if (this.justRaised) {
      // That last step up was too much: wait longer before the next try.
      this.justRaised = false;
      this.patience = Math.min(this.patience * 3, 60 * 180);
    }
    if (this.before && this.before.steps >= 2 && mean > this.before.ms * 0.93) {
      this.hopeless = true;
      this.ratio = this.before.ratio;
      return this.ratio;
    }
    const softest = Math.min(this.top, SOFTEST);
    if (this.ratio <= softest) return null;
    this.before ??= { ms: mean, ratio: this.ratio, steps: 0 };
    this.before.steps++;
    this.ratio = Math.max(softest, this.ratio * STEP);
    return this.ratio;
  }
}
