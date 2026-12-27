/**
 * Performance overlay: frames per second with a graph of the last half minute, and what each frame
 * draws, in a corner of the screen. Shown when "Show frame rate" (pause menu) is on, or with the F key,
 * in every build.
 *
 * `PerfCounter` and `graphLines` are pure (no DOM) so they can be tested; `PerfOverlay` draws them.
 */

/** Counts frames and works out the rate every `windowMs`. */
export class PerfCounter {
  private frames = 0;
  private windowStart: number | null = null;
  /** Frames per second over the last full window. */
  fps: number | null = null;

  constructor(private readonly windowMs = 500) {}

  /** Forget the window so far (after a pause), so the gap isn't counted as a slow frame. */
  reset(): void {
    this.frames = 0;
    this.windowStart = null;
  }

  /** Record a frame that started at `startMs`. Returns the new rate when a window completes, otherwise null. */
  frame(startMs: number): number | null {
    if (this.windowStart === null) {
      this.windowStart = startMs;
      return null;
    }
    this.frames++;
    const elapsed = startMs - this.windowStart;
    if (elapsed < this.windowMs) return null;
    this.fps = (this.frames * 1000) / elapsed;
    this.frames = 0;
    this.windowStart = startMs;
    return this.fps;
  }
}

/** Rates kept for the graph: half a minute, two a second. */
export const GRAPH_LENGTH = 60;
type Point = readonly [x: number, y: number];

/**
 * Lines for the graph in a `w` × `h` box, newest at the right, 0 fps at the bottom. The top is 60
 * fps, or the fastest shown on a quicker screen. A null in `rates` is a pause: the line breaks there.
 */
export function graphLines(
  rates: readonly (number | null)[],
  w: number,
  h: number,
): { lines: Point[][]; top: number } {
  const top = Math.max(60, ...rates.map((r) => r ?? 0));
  const lines: Point[][] = [[]];
  rates.forEach((r, i) => {
    if (r === null) lines.push([]);
    else
      lines
        .at(-1)!
        .push([w - ((rates.length - 1 - i) * w) / (GRAPH_LENGTH - 1), h - (r / top) * h]);
  });
  return { lines: lines.filter((l) => l.length > 0), top };
}

/** The highest and lowest rate on the graph, one above the other. */
export function rangeText(rates: readonly (number | null)[]): string {
  const seen = rates.filter((r) => r !== null);
  if (!seen.length) return '';
  return `max ${Math.round(Math.max(...seen))}\nmin ${Math.round(Math.min(...seen))}`;
}

/** What a frame draws, from the renderer. */
export function drawText(calls: number, triangles: number, resolution?: number): string {
  return (
    `${calls} draws · ${(triangles / 1000).toFixed(0)}k tris` +
    (resolution === undefined ? '' : ` · ${Math.round(resolution * 100)}% resolution`)
  );
}

/** Size of the graph, CSS pixels. */
const GRAPH = { width: 150, height: 34 } as const;

/** The on-screen box. Costs nothing while hidden. */
export class PerfOverlay {
  readonly el: HTMLElement;
  readonly counter = new PerfCounter();
  private readonly rate = document.createElement('b');
  private readonly graph = document.createElement('canvas');
  private readonly range = document.createElement('small');
  private readonly draws = document.createElement('div');
  private rates: (number | null)[] = [];
  private shown = false;

  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'perf';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.hidden = true;
    this.el.append(this.rate, this.graph, this.range, this.draws);
    host.append(this.el);
  }

  get visible(): boolean {
    return this.shown;
  }

  get text(): string {
    return `${this.rate.textContent}\n${this.draws.textContent}`;
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.el.hidden = !on;
    this.counter.reset();
    this.rates = [];
    this.rate.textContent = '-- fps';
    if (on) this.plot();
  }

  /** Call once per rendered frame. */
  frame(startMs: number, calls: number, triangles: number, resolution?: number): void {
    if (!this.shown) return;
    const fps = this.counter.frame(startMs);
    if (fps === null && this.draws.textContent) return;
    this.draws.textContent = drawText(calls, triangles, resolution);
    if (fps === null) return;
    this.rate.textContent = `${Math.round(fps)} fps`;
    this.rates = [...this.rates, fps].slice(-GRAPH_LENGTH);
    this.plot();
  }

  /** Rendering stopped (pause, menu, hidden tab): say so rather than show a stale rate. */
  paused(): void {
    this.counter.reset();
    if (!this.shown) return;
    this.rate.textContent = 'paused';
    if (this.rates.length && this.rates.at(-1) !== null) this.rates.push(null);
  }

  private plot(): void {
    this.range.textContent = rangeText(this.rates);
    const { width: w, height: h } = GRAPH;
    const sharp = window.devicePixelRatio || 1;
    this.graph.width = Math.round(w * sharp);
    this.graph.height = Math.round(h * sharp);
    this.graph.style.width = `${w}px`;
    this.graph.style.height = `${h}px`;
    const ctx = this.graph.getContext('2d');
    if (!ctx) return;
    ctx.scale(sharp, sharp);
    const PAD = 2;
    const { lines, top } = graphLines(this.rates, w - PAD, h - 2 * PAD);
    // Faint lines at 60 and 30 fps.
    ctx.fillStyle = '#ffffff30';
    for (const mark of [60, 30]) ctx.fillRect(0, PAD + (1 - mark / top) * (h - 2 * PAD), w, 1);
    ctx.strokeStyle = '#b8f5c8';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const line of lines)
      line.forEach(([x, y], i) => {
        if (i === 0) ctx.moveTo(x, y + PAD);
        ctx.lineTo(x, y + PAD);
      });
    ctx.stroke();
  }
}
