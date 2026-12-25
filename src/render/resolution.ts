/**
 * Keeps play smooth on slower graphics chips by drawing a plainer picture when frames take too
 * long, and a better one again when there's room. Menus and text are drawn by the browser, so they stay sharp.
 * Pure logic: it only says how the picture should be drawn.
 */
import type { Samples } from './smoothing';

/**
 * Slower than this on average (about 51 a second), twice running, and the picture gets coarser. The
 * odd late frame is normal and not worth a softer picture.
 */
const SLOW_MS = 19.5;
/** At or under this there may be room for a sharper one. */
const FAST_MS = 17.2;
/** Slower than this (under 48 a second) and one look is enough. */
const CRAWL_MS = 21;
/** Just after trying a better picture, slower than this (under 55) and it's undone at once. */
const TRIAL_MS = 18.2;
/** Frames looked at before each decision, and how many good ones in a row before going sharper. */
const LOOK = 24;
const STEADY = 1200;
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

/** How the picture is drawn: pixels per CSS pixel, and samples a pixel to smooth the edges. */
export interface Level {
  ratio: number;
  samples: Samples;
}

/**
 * From the best picture to the quickest. Smooth edges go first: on a laptop's graphics chip they cost
 * as much as a third of the pixels, and a sharp picture without them looks better than a blurred one.
 * More than two samples can hardly be told from two.
 */
function ladder(top: number): Level[] {
  const levels: Level[] = [
    { ratio: top, samples: 2 },
    { ratio: top, samples: 0 },
  ];
  const softest = Math.min(top, SOFTEST);
  for (let ratio = top; ratio > softest;) {
    ratio = Math.max(softest, ratio * STEP);
    levels.push({ ratio, samples: 0 });
  }
  return levels;
}

export class AdaptiveResolution {
  private levels: Level[];
  private at = 0;
  private sum = 0;
  private longest = 0;
  private work = 0;
  private count = 0;
  private good = 0;
  /** Good frames wanted before trying sharper: more after each try that didn't hold. */
  private patience = STEADY;
  private justRaised = false;
  /** The last look was slow too. */
  private slowBefore = false;
  /** Average frame time and level before going coarser, to see whether it helped. */
  private before: { ms: number; at: number } | null = null;
  /**
   * Coarser didn't help (a limit on the frame rate, as some laptops have on battery, or a busy
   * processor): leave it alone until frames are quick again.
   */
  private hopeless = false;

  constructor(top: number) {
    this.levels = ladder(top);
  }

  get level(): Level {
    return this.levels[this.at]!;
  }
  get ratio(): number {
    return this.level.ratio;
  }

  /** The window or screen changed: start again from the sharpest. */
  reset(top: number): void {
    this.levels = ladder(top);
    this.at = 0;
    this.patience = STEADY;
    this.hopeless = false;
    this.before = null;
    this.justRaised = false;
    this.pause();
  }

  /** Drawing stopped, or something slow is about to happen: don't count it. */
  pause(): void {
    this.sum = 0;
    this.longest = 0;
    this.work = 0;
    this.count = 0;
    this.good = 0;
    this.slowBefore = false;
  }

  /**
   * Give the time since the last frame and how much of it the processor was at work on it, ms.
   * Returns the new level, or null for no change.
   */
  frame(ms: number, work = 0): Level | null {
    if (ms <= 0 || ms > 250) return null;
    this.sum += ms;
    this.longest = Math.max(this.longest, ms);
    this.work += work;
    if (++this.count < LOOK) return null;
    // Leaving out the longest, so that one hitch can't pass for a slow spell.
    const mean = (this.sum - this.longest) / (this.count - 1);
    const work1 = this.work / this.count;
    // Most of a slow frame is the processor's: a coarser picture won't make it quick.
    const busy = work1 > BUSY_MS && work1 > mean * 0.6;
    this.sum = 0;
    this.longest = 0;
    this.work = 0;
    this.count = 0;
    if (this.hopeless) {
      this.hopeless = mean > FAST_MS;
      return null;
    }
    if (mean > (this.justRaised ? TRIAL_MS : SLOW_MS)) {
      const again = this.slowBefore || this.justRaised || mean > CRAWL_MS;
      this.slowBefore = !again;
      this.good = 0;
      return again && !busy ? this.coarser(mean) : null;
    }
    this.slowBefore = false;
    this.before = null;
    this.good = mean <= FAST_MS ? this.good + LOOK : 0;
    if (this.good < this.patience || this.at === 0) {
      if (this.good >= STEADY) this.justRaised = false;
      return null;
    }
    this.good = 0;
    this.justRaised = true;
    this.at--;
    return this.level;
  }

  private coarser(mean: number): Level | null {
    this.good = 0;
    if (this.justRaised) {
      // That last step up was too much: wait longer before the next try.
      this.justRaised = false;
      this.patience = Math.min(this.patience * 3, 60 * 180);
    }
    // The first look may have been only partly slow: the one after a single step says it better.
    if (this.before && this.at - this.before.at === 1)
      this.before.ms = Math.max(this.before.ms, mean);
    if (this.before && this.at - this.before.at >= 2 && mean > this.before.ms * 0.93) {
      this.hopeless = true;
      this.at = this.before.at;
      return this.level;
    }
    if (this.at === this.levels.length - 1) return null;
    this.before ??= { ms: mean, at: this.at };
    this.at++;
    return this.level;
  }
}
