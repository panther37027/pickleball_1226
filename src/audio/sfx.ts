/**
 * Sound effects with the Web Audio API. Paddle hits use short recordings when they've loaded
 * (public/assets/sfx, see ASSETS.md); everything else, and the paddle until then, is synthesized.
 * The browser only allows audio after a user gesture, so call unlock() from a key or click handler.
 */
import { type Bird, HAWAIIAN_BIRDS, OREGON_BIRDS } from './birds';
import { clamp } from '../sim/num';

export type Surface = 'court' | 'wood';
export type AmbienceKind = 'gym' | 'tropical' | 'wailupe' | 'campus';

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private sfxBus: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private ambNodes: AudioNode[] = [];
  private ambTimer: number | null = null;
  private ambKind: AmbienceKind | null = null;
  private sampleUrls: { paddle: string[]; soft: string | null } | null = null;
  private samples: { paddle: AudioBuffer[]; soft: AudioBuffer | null } = { paddle: [], soft: null };
  private samplesRequested = false;
  private lastSample = -1;
  private lastBird = 0;
  private birdEcho = 0;
  volume = 0.8;
  ambienceVolume = 0.6;
  muted = false;

  /** Create/resume the audio context. Safe to call repeatedly. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.sfxBus = this.ctx.createGain();
        this.sfxBus.connect(this.master);
        this.ambBus = this.ctx.createGain();
        this.ambBus.connect(this.master);
        // Indoor reverb: a convolver with a short, generated decay. Only the gym sends to it.
        this.reverb = this.ctx.createConvolver();
        this.reverb.buffer = this.impulse(1.3);
        this.reverbSend = this.ctx.createGain();
        this.reverbSend.gain.value = 0;
        this.sfxBus.connect(this.reverbSend).connect(this.reverb).connect(this.master);
        // One second of white noise, reused for every noisy sound.
        const buf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.noise = buf;
      }
      // iPhones also have "interrupted": a call, or another app's sound.
      if (this.ctx.state !== 'running') void this.ctx.resume();
      this.decodeSamples();
    } catch {
      this.ctx = null;
    }
  }

  /** Recorded sounds to use once audio is unlocked (file names relative to base). */
  loadSamples(base: string, files: { paddle: string[]; paddleSoft: string | null }): void {
    this.sampleUrls = {
      paddle: files.paddle.map((f) => `${base}sfx/${f}`),
      soft: files.paddleSoft ? `${base}sfx/${files.paddleSoft}` : null,
    };
    this.decodeSamples();
  }

  /** How many recorded sounds are ready. */
  get sampleCount(): number {
    return this.samples.paddle.length + (this.samples.soft ? 1 : 0);
  }

  private decodeSamples(): void {
    const ctx = this.ctx;
    const urls = this.sampleUrls;
    if (!ctx || !urls || this.samplesRequested) return;
    this.samplesRequested = true;
    const get = (url: string) =>
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(url))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
    for (const u of urls.paddle)
      void get(u).then((b) => {
        if (b) this.samples.paddle.push(b);
      });
    if (urls.soft)
      void get(urls.soft).then((b) => {
        if (b) this.samples.soft = b;
      });
  }

  private playSample(
    ctx: AudioContext,
    buf: AudioBuffer,
    dest: AudioNode,
    gain: number,
    rate: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start();
  }

  get state(): string {
    return this.ctx?.state ?? 'none';
  }

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  private ready(): AudioContext | null {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return null;
    this.master.gain.value = this.volume;
    return this.ctx;
  }

  private out(ctx: AudioContext, pan: number): AudioNode {
    const bus = this.sfxBus ?? this.master!;
    if (!ctx.createStereoPanner) return bus;
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    p.connect(bus);
    return p;
  }

  /** Apply volume / mute changes to sound that is already playing. */
  refreshLevels(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    if (this.ambBus) this.ambBus.gain.value = this.muted ? 0 : this.ambienceVolume;
  }

  // ---------- Venue ambience ----------

  /** Start the background sound for a venue, or stop it with null (menus, pause). */
  setAmbience(kind: AmbienceKind | null): void {
    if (kind === this.ambKind) return;
    this.stopAmbience();
    this.ambKind = kind;
    if (!kind || !this.ctx || !this.ambBus || !this.noise) return;
    const ctx = this.ctx;
    this.ambBus.gain.value = this.muted ? 0 : this.ambienceVolume;
    this.reverbSend!.gain.value = kind === 'gym' ? 0.22 : 0;
    // The valley walls send birdsong back a little.
    this.birdEcho = kind === 'wailupe' ? 0.35 : kind === 'campus' ? 0.12 : 0;
    const loop = (filterType: BiquadFilterType, freq: number, q: number, gain: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(this.ambBus!);
      src.start();
      this.ambNodes.push(src, f, g);
      return g;
    };
    const lfo = (target: AudioParam, rate: number, depth: number) => {
      const o = ctx.createOscillator();
      o.frequency.value = rate;
      const d = ctx.createGain();
      d.gain.value = depth;
      o.connect(d).connect(target);
      o.start();
      this.ambNodes.push(o, d);
    };
    if (kind === 'gym') {
      loop('lowpass', 180, 0.7, 0.05); // room tone
      const crowd = loop('bandpass', 550, 0.8, 0.025); // murmur
      lfo(crowd.gain, 0.15, 0.012);
    } else if (kind === 'wailupe') {
      const breeze = loop('bandpass', 900, 0.4, 0.014); // wind in the trees
      lfo(breeze.gain, 0.09, 0.009);
      loop('highpass', 4200, 0.5, 0.005); // leaves
      // The stream: a low rush and a brighter chatter, each rising and falling on its own.
      const rush = loop('bandpass', 520, 0.6, 0.03);
      lfo(rush.gain, 0.23, 0.008);
      const chatter = loop('bandpass', 1900, 0.8, 0.012);
      lfo(chatter.gain, 0.61, 0.004);
    } else if (kind === 'campus') {
      loop('lowpass', 140, 0.8, 0.06); // rooftop fans
      const breeze = loop('bandpass', 800, 0.4, 0.01);
      lfo(breeze.gain, 0.11, 0.006);
    } else {
      // The sea: a low, steady roar with a slow swell; single waves wash in on top (see wave()).
      const roar = loop('lowpass', 320, 0.5, 0.11);
      lfo(roar.gain, 0.09, 0.045);
      const surf = loop('bandpass', 750, 0.5, 0.024);
      lfo(surf.gain, 0.14, 0.018);
      loop('highpass', 3500, 0.5, 0.004); // breeze
    }
    // Now and then something small: see detail().
    const later = (wait: number) => {
      this.ambTimer = window.setTimeout(() => {
        if (this.ambKind === kind) later(this.detail(kind));
      }, wait * 1000);
    };
    later(1.5);
  }

  /** One passing sound for a venue. Returns how long to wait for the next, in seconds. */
  private detail(kind: AmbienceKind): number {
    const r = Math.random();
    switch (kind) {
      case 'gym':
        if (r < 0.5) this.squeak();
        else if (r < 0.72) this.dribble();
        else if (r < 0.96) this.farRally();
        else this.whistle();
        return 3 + Math.random() * 6;
      case 'tropical':
        this.wave();
        if (r < 0.12) this.bird();
        return 5 + Math.random() * 5;
      case 'wailupe':
        if (r < 0.55) {
          this.gurgle();
          return 0.6 + Math.random() * 1.6;
        }
        this.callBird(HAWAIIAN_BIRDS);
        return 2 + Math.random() * 5;
      case 'campus':
        this.callBird(OREGON_BIRDS);
        return 4 + Math.random() * 7;
    }
  }

  /** A sound from somewhere across the gym: quiet, to one side, with plenty of echo. */
  private far(gain: number): AudioNode | null {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    const pan = ctx.createStereoPanner?.();
    if (pan) {
      pan.pan.value = Math.random() * 1.6 - 0.8;
      g.connect(pan).connect(this.ambBus);
    } else g.connect(this.ambBus);
    if (this.reverb) {
      const wet = ctx.createGain();
      wet.gain.value = 0.5;
      g.connect(wet).connect(this.reverb);
    }
    window.setTimeout(() => g.disconnect(), 7000);
    return g;
  }

  /** Someone bouncing a basketball at the other end: a few thumps, quicker as it settles. */
  private dribble(): void {
    const to = this.far(0.1);
    if (!to || !this.ctx) return;
    const settle = Math.random() < 0.4;
    let gap = 0.42 + Math.random() * 0.12;
    let t = 0;
    for (let i = 0; i < (settle ? 9 : 4 + Math.floor(Math.random() * 4)); i++) {
      this.tone(this.ctx, to, { freq: 125, endFreq: 72, gain: 0.8, decay: 0.13, delay: t });
      this.tone(this.ctx, to, { freq: 310, endFreq: 190, gain: 0.25, decay: 0.05, delay: t });
      t += gap;
      if (settle) gap *= 0.8;
    }
  }

  /** A rally on a court further down: soft pops, back and forth. */
  private farRally(): void {
    const to = this.far(0.07);
    if (!to || !this.ctx) return;
    let t = 0;
    for (let i = 0; i < 3 + Math.floor(Math.random() * 5); i++) {
      const f = 980 + Math.random() * 160;
      this.tone(this.ctx, to, { freq: f, endFreq: f * 0.6, gain: 0.7, decay: 0.05, delay: t });
      this.tone(this.ctx, to, { freq: 230, endFreq: 140, gain: 0.3, decay: 0.06, delay: t + 0.38 });
      t += 0.75 + Math.random() * 0.35;
    }
  }

  /** A referee's whistle, a long way off. */
  private whistle(): void {
    const to = this.far(0.016);
    if (!to || !this.ctx) return;
    for (const f of [2350, 2420])
      this.tone(this.ctx, to, { freq: f, endFreq: f * 1.02, gain: 0.5, decay: 0.45 });
  }

  /** Filtered noise that swells and dies away, its brightness following; stops with the venue. */
  private swell(o: {
    rise: number;
    fall: number;
    gain: number;
    type: BiquadFilterType;
    freq: readonly [number, number, number];
    pan: readonly [number, number];
    /** Chop the sound this many times a second (rotor blades). */
    chop?: number;
  }): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus || !this.noise) return;
    const t = ctx.currentTime;
    const end = t + o.rise + o.fall;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = 0.5;
    f.frequency.setValueAtTime(o.freq[0], t);
    f.frequency.exponentialRampToValueAtTime(o.freq[1], t + o.rise);
    f.frequency.exponentialRampToValueAtTime(o.freq[2], end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + o.rise);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(f).connect(g);
    const nodes: AudioNode[] = [src, f, g];
    if (o.chop) {
      const blade = ctx.createOscillator();
      blade.type = 'sawtooth';
      blade.frequency.value = o.chop;
      const depth = ctx.createGain();
      depth.gain.value = 0.5;
      const gate = ctx.createGain();
      gate.gain.value = 0.5;
      blade.connect(depth).connect(gate.gain);
      f.disconnect();
      f.connect(gate).connect(g);
      blade.start(t);
      blade.stop(end + 0.1);
      nodes.push(blade, depth, gate);
    }
    const pan = ctx.createStereoPanner?.();
    if (pan) {
      pan.pan.setValueAtTime(o.pan[0], t);
      pan.pan.linearRampToValueAtTime(o.pan[1], end);
      g.connect(pan).connect(this.ambBus);
      nodes.push(pan);
    } else g.connect(this.ambBus);
    src.start(t);
    src.stop(end + 0.1);
    this.ambNodes.push(...nodes);
    src.onended = () => {
      this.ambNodes = this.ambNodes.filter((n) => !nodes.includes(n));
      for (const n of nodes) n.disconnect();
    };
  }

  /** Water tumbling over a stone: a run of small round bubbles. */
  private gurgle(): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return;
    let delay = 0;
    for (let i = 0; i < 3 + Math.floor(Math.random() * 5); i++) {
      const f = 380 + Math.random() * 520;
      this.tone(ctx, this.ambBus, {
        freq: f,
        endFreq: f * (1.25 + Math.random() * 0.5),
        gain: 0.006 + Math.random() * 0.01,
        decay: 0.05 + Math.random() * 0.06,
        delay,
      });
      delay += 0.05 + Math.random() * 0.12;
    }
  }

  /** One wave: it builds, breaks bright, and hisses back down the sand. */
  private wave(): void {
    const side = Math.random() * 1.2 - 0.6;
    const size = 0.6 + Math.random() * 0.4;
    this.swell({
      rise: 1.6 + Math.random(),
      fall: 3.5 + Math.random() * 1.5,
      gain: 0.15 * size,
      type: 'lowpass',
      freq: [260, 1500, 500],
      pan: [side, side * 0.5],
    });
  }

  /** A jet going over: `direction` 1 = left to right. Started by the venue when one appears. */
  jet(seconds: number, direction: 1 | -1): void {
    if (this.ambKind !== 'campus') return;
    this.swell({
      rise: seconds * 0.55,
      fall: seconds * 0.6,
      gain: 0.2,
      type: 'lowpass',
      freq: [240, 900, 180],
      pan: [-0.7 * direction, 0.8 * direction],
    });
    // The whine of the engines, dropping as it goes by.
    this.swell({
      rise: seconds * 0.45,
      fall: seconds * 0.4,
      gain: 0.016,
      type: 'bandpass',
      freq: [2600, 2300, 1500],
      pan: [-0.7 * direction, 0.6 * direction],
    });
  }

  /** A rare sight goes by (see rareEvent.ts): `direction` 1 = left to right. */
  passing(what: 'janitor' | 'helicopter' | 'parakeets', seconds: number, direction: 1 | -1): void {
    if (what === 'janitor' && this.ambKind === 'gym') {
      // The mop on the boards: a long soft brush.
      this.swell({
        rise: seconds * 0.5,
        fall: seconds * 0.5,
        gain: 0.09,
        type: 'bandpass',
        freq: [2100, 2700, 2100],
        pan: [-0.5, -0.4],
      });
    } else if (what === 'helicopter' && this.ambKind === 'campus') {
      const pan = [-0.8 * direction, 0.8 * direction] as const;
      const [rise, fall] = [seconds * 0.5, seconds * 0.5];
      // Blades: low noise chopped 13 times a second, over the engine's whine.
      this.swell({ rise, fall, gain: 1.7, type: 'lowpass', freq: [170, 420, 150], pan, chop: 13 });
      this.swell({ rise, fall, gain: 0.05, type: 'bandpass', freq: [1500, 1650, 1250], pan });
    } else if (what === 'parakeets' && this.ambKind === 'wailupe') {
      this.squawks(seconds, direction);
    }
  }

  /** A flock going over: lots of short, sharp "kee-ak" calls, loudest as they pass. */
  private squawks(seconds: number, direction: 1 | -1): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return;
    const out = ctx.createGain();
    const t = ctx.currentTime;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.14, t + seconds * 0.5);
    out.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    const nodes: AudioNode[] = [out];
    const pan = ctx.createStereoPanner?.();
    if (pan) {
      pan.pan.setValueAtTime(-0.8 * direction, t);
      pan.pan.linearRampToValueAtTime(0.8 * direction, t + seconds);
      out.connect(pan).connect(this.ambBus);
      nodes.push(pan);
    } else out.connect(this.ambBus);
    for (let at = 0; at < seconds - 0.3; at += 0.05 + Math.random() * 0.2) {
      const f = 2700 + Math.random() * 900;
      const gain = 0.3 + Math.random() * 0.7;
      const type = 'triangle' as const;
      this.tone(ctx, out, { freq: f, endFreq: f * 1.35, gain, decay: 0.07, type, delay: at });
      this.tone(ctx, out, {
        freq: f * 1.25,
        endFreq: f * 0.8,
        gain: gain * 0.8,
        decay: 0.11,
        type,
        delay: at + 0.075,
      });
    }
    this.ambNodes.push(...nodes);
    window.setTimeout(
      () => {
        this.ambNodes = this.ambNodes.filter((n) => !nodes.includes(n));
        for (const n of nodes) n.disconnect();
      },
      (seconds + 0.5) * 1000,
    );
  }

  private stopAmbience(): void {
    if (this.ambTimer !== null) window.clearTimeout(this.ambTimer);
    this.ambTimer = null;
    for (const n of this.ambNodes) {
      try {
        (n as AudioScheduledSourceNode).stop?.();
      } catch {
        // already stopped
      }
      n.disconnect();
    }
    this.ambNodes = [];
    this.ambKind = null;
  }

  private squeak(): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return;
    const f = 2200 + Math.random() * 1600;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.025, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(this.ambBus);
    o.start(t);
    o.stop(t + 0.1);
  }

  /** One of a place's birds, somewhere off to one side (see birds.ts). */
  private callBird(birds: readonly Bird[]): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return;
    let i = Math.floor(Math.random() * (birds.length - 1));
    if (i >= this.lastBird) i++; // never the same bird twice running
    this.lastBird = i;
    const level = 0.018 + Math.random() * 0.03; // near or far
    const out = ctx.createGain();
    out.gain.value = level;
    let to: AudioNode = this.ambBus;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.6 - 0.8;
      pan.connect(this.ambBus);
      to = pan;
    }
    out.connect(to);
    const echo = ctx.createGain();
    echo.gain.value = this.birdEcho;
    if (this.reverb) out.connect(echo).connect(this.reverb);
    const start = ctx.currentTime + 0.02;
    let end = start;
    for (const n of birds[i]!.call(Math.random)) {
      const o = ctx.createOscillator();
      const t = start + n.at;
      const [a, b, c] = n.pitch;
      o.frequency.setValueAtTime(a, t);
      o.frequency.linearRampToValueAtTime(b, t + n.length / 2);
      o.frequency.linearRampToValueAtTime(c, t + n.length);
      if (n.wobble) {
        const w = ctx.createOscillator();
        w.frequency.value = n.wobble[0];
        const depth = ctx.createGain();
        depth.gain.value = n.wobble[1];
        w.connect(depth).connect(o.frequency);
        w.start(t);
        w.stop(t + n.length + 0.02);
      }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(n.loud, t + Math.min(0.02, n.length / 3));
      g.gain.setValueAtTime(n.loud, t + n.length * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n.length);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + n.length + 0.02);
      end = Math.max(end, t + n.length);
    }
    window.setTimeout(() => out.disconnect(), (end - ctx.currentTime + 0.2) * 1000);
  }

  private bird(): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus) return;
    const base = 2800 + Math.random() * 1500;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
      const o = ctx.createOscillator();
      const t = ctx.currentTime + i * 0.13;
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 1.4, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.02, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(this.ambBus);
      o.start(t);
      o.stop(t + 0.1);
    }
  }

  /** Crowd applause after a long rally (gym). */
  applause(seconds = 1.6): void {
    const ctx = this.ready();
    if (!ctx || !this.ambBus || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.6;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    // Clapping texture: chop the noise with a fast square-wave tremolo.
    const trem = ctx.createOscillator();
    trem.type = 'square';
    trem.frequency.value = 11;
    const tg = ctx.createGain();
    tg.gain.value = 0.5;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    trem.connect(tg).connect(chop.gain);
    src.connect(f).connect(chop).connect(g).connect(this.ambBus);
    src.start(t);
    trem.start(t);
    src.stop(t + seconds + 0.05);
    trem.stop(t + seconds + 0.05);
  }

  private burst(
    ctx: AudioContext,
    dest: AudioNode,
    opts: { freq: number; q: number; gain: number; decay: number; type?: BiquadFilterType },
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq;
    f.Q.value = opts.q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.decay);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + opts.decay + 0.02);
  }

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      freq: number;
      endFreq?: number;
      gain: number;
      decay: number;
      type?: OscillatorType;
      delay?: number;
    },
  ): void {
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    const t = ctx.currentTime + (opts.delay ?? 0);
    o.frequency.setValueAtTime(opts.freq, t);
    if (opts.endFreq) o.frequency.exponentialRampToValueAtTime(opts.endFreq, t + opts.decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.decay);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + opts.decay + 0.02);
  }

  /** The pickleball "pop". strength 0 = soft dink, 1 = hard drive; soft = a dink or drop. */
  paddle(strength: number, pan = 0, soft = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const s = clamp(strength, 0, 1);
    const pitch = 1 + (Math.random() - 0.5) * 0.08;
    const dest = this.out(ctx, pan);
    // Recorded hits: a different take each time (never the same twice running), harder = louder
    // and a touch higher. Soft shots use the lighter ping-pong-style tap when there is one.
    const takes = this.samples.paddle;
    if (soft && this.samples.soft) {
      this.playSample(ctx, this.samples.soft, dest, 0.45 + s * 0.3, pitch * 0.92);
      return;
    }
    if (takes.length) {
      let i = Math.floor(Math.random() * takes.length);
      if (takes.length > 1 && i === this.lastSample) i = (i + 1) % takes.length;
      this.lastSample = i;
      this.playSample(ctx, takes[i]!, dest, 0.4 + s * 0.6, pitch * (0.94 + s * 0.12));
      return;
    }
    this.burst(ctx, dest, {
      freq: (1700 + s * 900) * pitch,
      q: 2.5,
      gain: 0.35 + s * 0.45,
      decay: 0.05 - s * 0.015,
    });
    this.tone(ctx, dest, {
      freq: (950 + s * 450) * pitch,
      endFreq: 600 * pitch,
      gain: 0.25 + s * 0.3,
      decay: 0.045,
    });
  }

  bounce(surface: Surface, strength = 0.6, pan = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const dest = this.out(ctx, pan);
    const g = 0.15 + 0.35 * clamp(strength, 0, 1);
    const wood = surface === 'wood';
    this.tone(ctx, dest, {
      freq: wood ? 260 : 210,
      endFreq: wood ? 140 : 120,
      gain: g,
      decay: wood ? 0.09 : 0.06,
    });
    this.burst(ctx, dest, { freq: wood ? 900 : 1200, q: 1.2, gain: g * 0.5, decay: 0.035 });
  }

  net(pan = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const dest = this.out(ctx, pan);
    this.burst(ctx, dest, { freq: 380, q: 0.8, gain: 0.5, decay: 0.16, type: 'lowpass' });
    this.tone(ctx, dest, { freq: 120, endFreq: 70, gain: 0.3, decay: 0.12 });
  }

  whiff(pan = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.burst(ctx, this.out(ctx, pan), {
      freq: 2400,
      q: 0.7,
      gain: 0.12,
      decay: 0.12,
      type: 'highpass',
    });
  }

  /** Short chime when a point or game ends. */
  point(good: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const dest = this.out(ctx, 0);
    const notes = good ? [660, 880] : [440, 330];
    notes.forEach((f, i) =>
      this.tone(ctx, dest, { freq: f, gain: 0.12, decay: 0.22, type: 'triangle', delay: i * 0.11 }),
    );
  }

  click(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.tone(ctx, this.out(ctx, 0), { freq: 1200, gain: 0.08, decay: 0.03, type: 'square' });
  }
}
