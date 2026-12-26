import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AmbienceKind, Sfx } from '../../src/audio/sfx';
import { createRng } from '../../src/sim/rng';
import { FakeAudioContext } from './helpers/fakeAudio';

beforeEach(() => {
  vi.useFakeTimers();
  FakeAudioContext.made = [];
  vi.stubGlobal('window', { AudioContext: FakeAudioContext, setTimeout, clearTimeout });
  const rng = createRng(5);
  vi.spyOn(Math, 'random').mockImplementation(() => rng.next());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const on = () => {
  const sfx = new Sfx();
  sfx.unlock();
  return { sfx, ctx: FakeAudioContext.made.at(-1)! };
};
/** Every one-off sound, at its extremes. */
const SOUNDS: Record<string, (s: Sfx) => void> = {
  'soft hit': (s) => s.paddle(0, -1, true),
  'hard hit': (s) => s.paddle(1, 1),
  'hit out of range': (s) => s.paddle(9, 5),
  'bounce on wood': (s) => s.bounce('wood', 1, 0.5),
  'bounce on court': (s) => s.bounce('court', 0),
  net: (s) => s.net(),
  whiff: (s) => s.whiff(),
  'point won': (s) => s.point(true),
  'point lost': (s) => s.point(false),
  applause: (s) => s.applause(),
  click: (s) => s.click(),
};
/** Let the ambience run: its own clock and the audio's together. */
function pass(ctx: FakeAudioContext, seconds: number): void {
  for (let i = 0; i < seconds * 4; i++) {
    ctx.currentTime += 0.25;
    vi.advanceTimersByTime(250);
    for (const n of ctx.nodes)
      if (n.stopped !== null && n.stopped <= ctx.currentTime && n.onended) {
        n.onended();
        n.onended = null;
      }
  }
}

describe('sound', () => {
  it('SND-02 every sound reaches the speakers and ends; muted, or before the first key press, none is made', () => {
    const early = new Sfx();
    for (const play of Object.values(SOUNDS)) play(early);
    expect(early.state).toBe('none');
    const { sfx, ctx } = on();
    for (const [name, play] of Object.entries(SOUNDS)) {
      const from = ctx.nodes.length;
      play(sfx);
      const heard = ctx.heard(from);
      expect(heard.length, name).toBeGreaterThan(0);
      for (const n of heard) expect(n.stopped! - ctx.currentTime, name).toBeLessThan(2);
    }
    sfx.muted = true;
    const from = ctx.nodes.length;
    for (const play of Object.values(SOUNDS)) play(sfx);
    expect(ctx.nodes.length).toBe(from);
  });

  it.each(['gym', 'tropical', 'wailupe', 'campus'] as const)(
    'SND-03 the %s background plays on with things going on in it, and stops clean',
    (kind) => {
      const { sfx, ctx } = on();
      sfx.setAmbience(kind);
      const steady = ctx.heard().length;
      expect(steady).toBeGreaterThan(0);
      sfx.setAmbience(kind); // already on
      expect(ctx.heard().length).toBe(steady);
      pass(ctx, 240);
      const played = ctx.nodes.length;
      expect(played).toBeGreaterThan(steady * 5);
      // The steady sounds under it all are the same ones, neither stopped nor piling up.
      expect(ctx.heard().filter((n) => n.stopped === null).length).toBe(steady);
      sfx.setAmbience(null);
      expect(ctx.heard().filter((n) => n.stopped === null)).toEqual([]);
      pass(ctx, 60);
      expect(ctx.nodes.length).toBe(played);
    },
  );

  it('SND-04 recorded hits are used once they load, never the same one twice running', async () => {
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        url.endsWith('missing.mp3')
          ? { ok: false }
          : { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer },
      ),
    );
    const { sfx, ctx } = on();
    sfx.loadSamples('/a/', {
      paddle: ['1.mp3', '2.mp3', '3.mp3', 'missing.mp3'],
      paddleSoft: 's.mp3',
    });
    await vi.waitFor(() => expect(sfx.sampleCount).toBe(4));
    const hit = (soft: boolean) => {
      const from = ctx.nodes.length;
      sfx.paddle(0.5, 0, soft);
      const [source, ...more] = ctx.heard(from);
      expect(more).toEqual([]);
      return (source!.buffer as { recording: string }).recording;
    };
    expect(hit(true)).toBe('/a/sfx/s.mp3');
    const takes = Array.from({ length: 30 }, () => hit(false));
    expect(new Set(takes).size).toBe(3);
    takes.forEach((t, i) => expect(t).not.toBe(takes[i - 1]));
  });

  it('SND-05 a jet, helicopter, janitor or flock is only heard at its own location, and passes', () => {
    const home: Record<string, AmbienceKind> = {
      jet: 'campus',
      helicopter: 'campus',
      janitor: 'gym',
      parakeets: 'wailupe',
    };
    for (const [what, where] of Object.entries(home))
      for (const kind of ['gym', 'tropical', 'wailupe', 'campus'] as const) {
        const { sfx, ctx } = on();
        sfx.setAmbience(kind);
        const from = ctx.nodes.length;
        if (what === 'jet') sfx.jet(10, 1);
        else sfx.passing(what as 'janitor', 10, -1);
        const heard = ctx.heard(from);
        expect(heard.length > 0, `${what} at ${kind}`).toBe(kind === where);
        for (const n of heard) expect(n.stopped! - ctx.currentTime).toBeLessThan(13);
      }
  });

  it('SND-06 the volume and mute settings change what is already playing', () => {
    const { sfx, ctx } = on();
    sfx.setAmbience('tropical');
    const [master, , background] = ctx.nodes;
    sfx.volume = 0.3;
    sfx.ambienceVolume = 0.2;
    sfx.refreshLevels();
    expect([master!.gain.value, background!.gain.value]).toEqual([0.3, 0.2]);
    sfx.muted = true;
    sfx.refreshLevels();
    expect([master!.gain.value, background!.gain.value]).toEqual([0, 0]);
  });
});
