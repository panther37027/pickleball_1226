import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { P1_KEYS, P2_LAPTOP_KEYS } from '../../src/input/bindings';
import { InputDevices } from '../../src/input/devices';
import { PadMenu } from '../../src/input/padMenu';

/** A stand-in for the browser: a window that takes key events, and up to four controllers. */
let page: EventTarget;
let menuOpen: boolean;
let pads: (ReturnType<typeof pad> | null)[];
const pad = (id = 'Xbox Wireless Controller (Vendor: 045e)') => ({
  id,
  index: 0,
  axes: [0, 0],
  buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
});

beforeEach(() => {
  page = new EventTarget();
  menuOpen = false;
  pads = [null, null, null, null];
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', { body: { classList: { contains: () => menuOpen } } });
  vi.stubGlobal('navigator', { getGamepads: () => pads });
});
afterEach(() => vi.unstubAllGlobals());

const make = () => new InputDevices({ ...P1_KEYS }, { ...P2_LAPTOP_KEYS });
function key(type: 'keydown' | 'keyup', code: string, repeat = false): Event {
  const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
  page.dispatchEvent(e);
  return e;
}

describe('keyboard', () => {
  it('INP-10 a tap shorter than a frame still counts, once; holding a key is one press', () => {
    const d = make();
    key('keydown', P1_KEYS.drive);
    key('keyup', P1_KEYS.drive);
    expect(d.read('kb1')).toMatchObject({ dink: false, drive: true, lob: false });
    expect(d.read('kb1').drive).toBe(false);
    key('keydown', P1_KEYS.lob);
    expect(d.read('kb1').lob).toBe(true);
    key('keydown', P1_KEYS.lob, true); // the keyboard repeating it
    expect(d.read('kb1').lob).toBe(false);
    // Presses left over from a menu are dropped.
    key('keydown', P1_KEYS.dink);
    d.clearPresses();
    expect(d.read('kb1').dink).toBe(false);
  });

  it('INP-11 two players on one keyboard move apart; diagonals are no quicker; opposite keys cancel', () => {
    const d = make();
    key('keydown', P1_KEYS.up);
    key('keydown', P1_KEYS.right);
    key('keydown', P2_LAPTOP_KEYS.left);
    const { x, y } = d.read('kb1').stick;
    expect(Math.hypot(x, y)).toBeCloseTo(1, 9);
    expect(x).toBeCloseTo(y, 9);
    expect(d.read('kb2').stick).toEqual({ x: -1, y: 0 });
    key('keydown', P1_KEYS.left);
    expect(d.read('kb1').stick).toEqual({ x: 0, y: 1 });
  });

  it('INP-03 losing the window lets go of every key', () => {
    const d = make();
    key('keydown', P1_KEYS.up);
    expect(d.read('kb1').stick.y).toBe(1);
    page.dispatchEvent(new Event('blur'));
    expect(d.read('kb1').stick).toEqual({ x: 0, y: 0 });
    expect(d.held.size).toBe(0);
  });

  it('INP-12 game keys never scroll the page, but belong to the menu while one is open', () => {
    make();
    const stopped = (code: string) => key('keydown', code).defaultPrevented;
    expect(stopped('ArrowDown')).toBe(true); // player 2's
    expect(stopped('Space')).toBe(true);
    expect(stopped('KeyC')).toBe(false); // the camera
    menuOpen = true;
    expect(stopped('ArrowDown')).toBe(false);
  });
});

describe('controllers', () => {
  it('INP-04 a stick near its middle is still, one pushed to a corner is no quicker, and the D-pad works', () => {
    const d = make();
    const p = (pads[1] = pad());
    const stick = (x: number, y: number) => {
      p.axes = [x, y];
      return d.read('pad1').stick;
    };
    expect(stick(0.15, 0.15)).toEqual({ x: 0, y: 0 });
    expect(stick(0.5, 0).x).toBe(0.5);
    expect(stick(0, -1).y).toBe(1); // up on the stick is up on the screen
    const corner = stick(1, 1);
    expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(1, 9);
    for (const [button, x, y] of [
      [12, 0, 1],
      [13, 0, -1],
      [14, -1, 0],
      [15, 1, 0],
    ] as const) {
      p.axes = [0, 0];
      p.buttons[button]!.pressed = true;
      const at = d.read('pad1').stick;
      expect([at.x + 0, at.y + 0]).toEqual([x, y]);
      p.buttons[button]!.pressed = false;
    }
    expect(d.read('pad3')).toEqual({
      stick: { x: 0, y: 0 },
      dink: false,
      drive: false,
      lob: false,
    });
  });

  it('INP-13 each button press counts once, for its own player; pause works from any controller', () => {
    const d = make();
    const [a, b] = [(pads[0] = pad()), (pads[2] = pad())];
    const press = (p: typeof a, i: number, on: boolean) => {
      p.buttons[i]!.pressed = on;
      d.pollPads();
    };
    press(a, 0, true);
    d.pollPads(); // still held
    expect(d.read('pad2').dink).toBe(false);
    expect(d.read('pad0').dink).toBe(true);
    d.pollPads(); // and still
    expect(d.read('pad0').dink).toBe(false);
    // Either side button drives, the top one lobs.
    for (const [i, shot] of [
      [1, 'drive'],
      [2, 'drive'],
      [3, 'lob'],
    ] as const) {
      press(b, i, true);
      expect(d.read('pad2')[shot]).toBe(true);
      press(b, i, false);
    }
    for (const i of [8, 9]) {
      press(b, i, true);
      expect(d.padStartPressed()).toBe(true);
      expect(d.padStartPressed()).toBe(false);
      press(b, i, false);
    }
    press(a, 3, true);
    d.clearPresses();
    expect(d.read('pad0').lob).toBe(false);
  });

  it('INP-14 connected controllers are listed by name, in their own places', () => {
    const d = make();
    pads[0] = pad();
    pads[3] = pad('Joy-Con (R) (STANDARD GAMEPAD Vendor: 057e Product: 2007)');
    expect(d.padInfo()).toEqual([
      { index: 0, kind: 'other', label: 'Xbox Wireless Controller' },
      { index: 3, kind: 'joycon-right', label: 'Joy-Con (R), sideways' },
    ]);
    expect(d.kindOf('pad3')).toBe('joycon-right');
    expect(d.kindOf('pad1')).toBe('other');
    expect(d.kindOf('kb1')).toBe('other');
  });

  it('INP-15 in the menus each push of the stick or press of a button is one move, however long it’s held', () => {
    const menu = new PadMenu();
    const xbox = pad();
    const pro = { ...pad('Pro Controller (Vendor: 057e Product: 2009)'), index: 1 };
    const look = () => menu.poll([null, xbox, pro] as unknown as Gamepad[]);
    expect(look()).toEqual([]);
    xbox.axes = [0, 0.9];
    expect(look()).toEqual(['down']);
    expect(look()).toEqual([]);
    xbox.axes = [0, 0];
    look();
    xbox.axes = [0, 0.9];
    expect(look()).toEqual(['down']);
    // The bottom button selects on an Xbox pad and goes back on a Switch one.
    xbox.buttons[0]!.pressed = pro.buttons[0]!.pressed = true;
    expect(look()).toEqual(['select', 'back']);
    pro.buttons[14]!.pressed = true;
    expect(look()).toEqual(['left']);
  });
});
