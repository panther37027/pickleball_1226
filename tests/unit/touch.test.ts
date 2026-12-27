import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { P1_KEYS, P2_LAPTOP_KEYS } from '../../src/input/bindings';
import { InputDevices } from '../../src/input/devices';
import { STICK_REACH, TouchInput, isTouchDevice } from '../../src/input/touch';
import {
  type SetupChoices,
  TOUCH_SLOT_CHOICES,
  buildGameSetup,
  firstSetup,
  pickFormat,
  pickSlot,
  positions,
  setupProblems,
} from '../../src/ui/setup';

const length = ({ x, y }: { x: number; y: number }) => Math.hypot(x, y);

describe('the touch stick', () => {
  it('INP-16 it starts wherever the thumb lands; a resting thumb is still; up the screen is up', () => {
    const t = new TouchInput();
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.down(1, 200, 300);
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.move(1, 204, 297); // a wobble
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.move(1, 200, 300 - STICK_REACH);
    expect(t.stick.x).toBeCloseTo(0);
    expect(t.stick.y).toBeCloseTo(1);
    t.move(1, 200 + STICK_REACH / 2, 300);
    expect(t.stick.x).toBeGreaterThan(0.3);
    expect(t.stick.x).toBeLessThan(0.6);
    t.up(1);
    expect(t.stick).toEqual({ x: 0, y: 0 });
  });

  it('INP-17 it’s never quicker than full speed, and comes along with a thumb that goes too far', () => {
    const t = new TouchInput();
    t.down(1, 100, 100);
    for (const [x, y] of [
      [400, 100],
      [300, 500],
      [-900, -40],
    ] as const) {
      t.move(1, x, y);
      expect(length(t.stick)).toBeCloseTo(1);
      const { x0, y0 } = t.shown!;
      expect(Math.hypot(x - x0, y - y0)).toBeCloseTo(STICK_REACH);
    }
    // Turning back answers within a stick's width, however far it went.
    t.move(1, -900 + 2 * STICK_REACH, -40);
    expect(t.stick.x).toBeGreaterThan(0.9);
  });

  it('INP-18 only the first finger steers; each shot counts once, even while steering', () => {
    const t = new TouchInput();
    expect(t.down(1, 100, 100)).toBe(true);
    expect(t.down(2, 150, 100)).toBe(false);
    t.move(2, 100, 0);
    expect(t.stick).toEqual({ x: 0, y: 0 });
    t.move(1, 100 + STICK_REACH, 100);
    t.press('drive');
    t.up(2); // not the one steering
    expect(t.stick.x).toBeCloseTo(1);
    expect([t.take('dink'), t.take('drive'), t.take('drive')]).toEqual([false, true, false]);
    t.press('lob');
    t.reset();
    expect(t.take('lob')).toBe(false);
    expect(t.shown).toBeNull();
  });
});

describe('playing on a phone or tablet', () => {
  let page: EventTarget;
  let pads: unknown[];
  beforeEach(() => {
    page = new EventTarget();
    pads = [null, null, null, null];
    vi.stubGlobal('window', page);
    vi.stubGlobal('document', { body: { classList: { contains: () => false } } });
    vi.stubGlobal('navigator', { getGamepads: () => pads });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('INP-19 the one player can use the screen, or a paired keyboard or controller', () => {
    const d = new InputDevices({ ...P1_KEYS }, { ...P2_LAPTOP_KEYS });
    d.touch.down(1, 0, 0);
    d.touch.move(1, STICK_REACH, 0);
    d.touch.press('dink');
    const first = d.read('touch');
    expect(first.stick.x).toBeCloseTo(1);
    expect(first).toMatchObject({ dink: true, drive: false, lob: false });
    expect(d.read('touch').dink).toBe(false);
    d.touch.up(1);

    const press = (type: string, code: string) =>
      page.dispatchEvent(Object.assign(new Event(type), { code, repeat: false }));
    press('keydown', P1_KEYS.up);
    press('keydown', P1_KEYS.lob);
    expect(d.read('touch')).toMatchObject({ stick: { x: 0, y: 1 }, lob: true });
    press('keyup', P1_KEYS.up);

    const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
    pads[1] = { id: 'Pro Controller', index: 1, axes: [-1, 0], buttons };
    buttons[2]!.pressed = true;
    d.pollPads();
    expect(d.read('touch')).toMatchObject({ stick: { x: -1 }, drive: true });

    // A tap left over from a menu is dropped, like a key's.
    d.touch.press('drive');
    d.clearPresses();
    expect(d.read('touch').drive).toBe(false);
  });

  it('INP-20 phones and tablets get touch controls; computers don’t, with a touchscreen or without', () => {
    const MAC =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
    const is = (coarse: boolean, touchPoints: number, userAgent: string) =>
      isTouchDevice({ coarse, touchPoints, userAgent });
    expect(is(true, 5, 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')).toBe(true);
    expect(is(true, 5, 'Mozilla/5.0 (Linux; Android 16; Pixel 9)')).toBe(true);
    expect(is(true, 10, 'Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0.0.0 Safari/537.36')).toBe(
      true,
    ); // an Android tablet asking for desktop pages
    expect(is(true, 5, MAC)).toBe(true); // an iPad says it's a Mac
    expect(is(false, 5, MAC)).toBe(true); // …even with a trackpad attached
    expect(is(false, 0, MAC)).toBe(false);
    expect(is(false, 10, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);
  });
});

describe('match setup on a phone or tablet', () => {
  const people = (c: SetupChoices) => Object.values(buildGameSetup(c).humanDevices);

  it('SET-14 one person at most, whatever is picked: choosing You elsewhere changes places', () => {
    expect(TOUCH_SLOT_CHOICES.map((o) => o.value)).toEqual([
      'touch',
      'cpu-easy',
      'cpu-medium',
      'cpu-hard',
    ]);
    const c = firstSetup(true);
    expect(c.slots).toEqual(['touch', 'cpu-medium', 'cpu-medium', 'cpu-medium']);
    expect(firstSetup(false).slots[0]).toBe('kb1');
    c.slots[2] = 'cpu-hard';
    pickSlot(c, 2, 'touch');
    expect(c.slots).toEqual(['cpu-hard', 'cpu-medium', 'touch', 'cpu-medium']);
    // Every order of picks.
    for (let n = 0; n < 4 ** 4; n++) {
      const d = firstSetup(true);
      for (let k = 0; k < 4; k++) {
        const i = Math.floor(n / 4 ** k) % 4;
        pickSlot(d, i, TOUCH_SLOT_CHOICES[(n + k) % 4]!.value);
      }
      expect(people(d).length).toBeLessThanOrEqual(1);
      expect(setupProblems(d)).toEqual([]);
    }
  });

  it('SET-15 going from doubles to singles keeps you in the match, on your team', () => {
    for (const at of [0, 1, 2, 3]) {
      const c = firstSetup(true);
      pickSlot(c, at, 'touch');
      pickFormat(c, 'singles');
      expect(positions(c)).toHaveLength(2);
      expect(people(c)).toEqual(['touch']);
      if (at >= 2) expect(positions(c)[1]).toBe('touch');
      pickFormat(c, 'doubles');
      expect(people(c)).toEqual(['touch']);
    }
    // On a computer nobody is moved.
    const c = firstSetup(false);
    c.slots = ['cpu-easy', 'cpu-easy', 'kb1', 'cpu-hard'];
    pickFormat(c, 'singles');
    expect(c.slots).toEqual(['cpu-easy', 'cpu-easy', 'kb1', 'cpu-hard']);
  });
});
