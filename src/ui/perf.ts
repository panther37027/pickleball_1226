/**
 * Performance overlay: frames per second, frame time and render cost, in a corner of the
 * screen. Shown when Options → "Show frame rate" is on, or with the F key, in every build.
 *
 * `PerfCounter` is pure (no DOM) so it can be tested; `PerfOverlay` draws it.
 */

export interface PerfSnapshot {
  /** Frames per second over the last window. */
  fps: number;
  /** Average time between frames, ms. */
  frameMs: number;
  /** Longest time between two frames in the window, ms (stutter shows up here). */
  worstMs: number;
  /** Average time spent on our own work per frame (simulation + drawing), ms. */
  workMs: number;
}

/** Collects frame timings and summarises them every `windowMs`. */
export class PerfCounter {
  private frames = 0;
  private sumGap = 0;
  private worstGap = 0;
  private sumWork = 0;
  private windowStart: number | null = null;
  private lastFrame: number | null = null;
  latest: PerfSnapshot | null = null;

  constructor(private readonly windowMs = 500) {}

  /** Forget the last frame time (after a pause), so the gap isn't counted as a slow frame. */
  reset(): void {
    this.frames = 0;
    this.sumGap = 0;
    this.worstGap = 0;
    this.sumWork = 0;
    this.windowStart = null;
    this.lastFrame = null;
  }

  /**
   * Record one frame that started at `startMs` and took `workMs` of our own time.
   * Returns a new snapshot when a window completes, otherwise null.
   */
  frame(startMs: number, workMs: number): PerfSnapshot | null {
    if (this.lastFrame !== null) {
      const gap = startMs - this.lastFrame;
      this.sumGap += gap;
      this.worstGap = Math.max(this.worstGap, gap);
      this.sumWork += workMs;
      this.frames++;
    }
    this.lastFrame = startMs;
    this.windowStart ??= startMs;
    const elapsed = startMs - this.windowStart;
    if (elapsed < this.windowMs || this.frames === 0) return null;
    this.latest = {
      fps: (this.frames * 1000) / this.sumGap,
      frameMs: this.sumGap / this.frames,
      worstMs: this.worstGap,
      workMs: this.sumWork / this.frames,
    };
    this.frames = 0;
    this.sumGap = 0;
    this.worstGap = 0;
    this.sumWork = 0;
    this.windowStart = startMs;
    return this.latest;
  }
}

/** One line of text for a snapshot, plus draw calls and triangles from the renderer. */
export function perfText(
  s: PerfSnapshot | null,
  calls: number,
  triangles: number,
  resolution?: number,
): string {
  const r =
    `${calls} draws · ${(triangles / 1000).toFixed(0)}k tris` +
    (resolution === undefined ? '' : ` · ${Math.round(resolution * 100)}% resolution`);
  if (!s) return `-- fps\n${r}`;
  return (
    `${Math.round(s.fps)} fps · ${s.frameMs.toFixed(1)} ms (worst ${s.worstMs.toFixed(0)})\n` +
    `work ${s.workMs.toFixed(1)} ms · ${r}`
  );
}

/** The on-screen box. Costs nothing while hidden. */
export class PerfOverlay {
  readonly el: HTMLElement;
  readonly counter = new PerfCounter();
  private shown = false;

  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'perf';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.hidden = true;
    host.append(this.el);
  }

  get visible(): boolean {
    return this.shown;
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.el.hidden = !on;
    this.counter.reset();
  }

  /** Call once per rendered frame. */
  frame(
    startMs: number,
    workMs: number,
    calls: number,
    triangles: number,
    resolution?: number,
  ): void {
    if (!this.shown) return;
    if (this.counter.frame(startMs, workMs) || !this.el.textContent)
      this.el.textContent = perfText(this.counter.latest, calls, triangles, resolution);
  }

  /** Rendering stopped (pause, menu, hidden tab): say so rather than show a stale rate. */
  paused(): void {
    this.counter.reset();
    if (this.shown) this.el.textContent = `paused\n${this.el.textContent?.split('\n')[1] ?? ''}`;
  }
}
