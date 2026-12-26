/**
 * A stand-in for the browser's audio that plays nothing but is as strict: a sound with a fade to
 * zero, a time in the past or a value that isn't a number throws, as it would (or would click).
 */
const finite = (what: string, v: number) => {
  if (!Number.isFinite(v)) throw new TypeError(`${what} is ${v}`);
};

class Param {
  value: number;
  constructor(
    private ctx: FakeAudioContext,
    value = 0,
  ) {
    this.value = value;
  }
  private set(v: number, t: number) {
    finite('value', v);
    finite('time', t);
    if (t < this.ctx.currentTime - 1e-9) throw new RangeError(`time ${t} has passed`);
    this.value = v;
  }
  setValueAtTime(v: number, t: number) {
    this.set(v, t);
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.set(v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (v <= 0 || this.value <= 0) throw new RangeError(`exponential ramp ${this.value} to ${v}`);
    this.set(v, t);
  }
}

export class FakeNode {
  readonly to = new Set<FakeNode | Param>();
  gain: Param;
  frequency: Param;
  Q: Param;
  pan: Param;
  playbackRate: Param;
  type = '';
  loop = false;
  buffer: unknown = null;
  started: number | null = null;
  stopped: number | null = null;
  onended: (() => void) | null = null;
  constructor(
    private ctx: FakeAudioContext,
    readonly kind: string,
  ) {
    this.gain = new Param(ctx, 1);
    this.frequency = new Param(ctx, 440);
    this.Q = new Param(ctx, 1);
    this.pan = new Param(ctx, 0);
    this.playbackRate = new Param(ctx, 1);
  }
  connect(n: FakeNode | Param) {
    this.to.add(n);
    return n;
  }
  disconnect() {
    this.to.clear();
  }
  start(t = this.ctx.currentTime) {
    finite('start', t);
    this.started = t;
  }
  stop(t = this.ctx.currentTime) {
    finite('stop', t);
    if (this.started === null) throw new Error('stopped before it started');
    if (t < this.started) throw new RangeError('stops before it starts');
    this.stopped = t;
  }
}

export class FakeAudioContext {
  /** Every context made, newest last. */
  static made: FakeAudioContext[] = [];
  currentTime = 1;
  state = 'running';
  readonly sampleRate = 100; // short buffers: nobody's listening
  readonly nodes: FakeNode[] = [];
  readonly destination = new FakeNode(this, 'destination');
  constructor() {
    FakeAudioContext.made.push(this);
  }
  private node(kind: string) {
    const n = new FakeNode(this, kind);
    this.nodes.push(n);
    return n;
  }
  createGain = () => this.node('gain');
  createConvolver = () => this.node('convolver');
  createBufferSource = () => this.node('buffer');
  createBiquadFilter = () => this.node('filter');
  createOscillator = () => this.node('oscillator');
  createStereoPanner = () => this.node('panner');
  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (i: number) => data[i]! };
  }
  decodeAudioData = (b: ArrayBuffer) => Promise.resolve({ recording: new TextDecoder().decode(b) });
  resume = () => {
    this.state = 'running';
    return Promise.resolve();
  };

  /** Whether a node's sound gets to the speakers. */
  audible(n: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (n === this.destination) return true;
    if (seen.has(n)) return false;
    seen.add(n);
    return [...n.to].some((x) => x instanceof FakeNode && this.audible(x, seen));
  }
  /** Things making sound (not the ones only moving another's volume or pitch) since `from`. */
  heard(from = 0): FakeNode[] {
    return this.nodes.slice(from).filter((n) => n.started !== null && this.audible(n));
  }
}
