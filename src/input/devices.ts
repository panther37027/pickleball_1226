/**
 * Live input from the keyboard and gamepads, turned into per-player screen sticks and
 * shot presses. Presses are buffered until the game consumes them, so a tap shorter
 * than a frame is never lost.
 */
import { type BindAction, type Binding, RESERVED_CODES } from './bindings';
import { TouchInput } from './touch';

/** `touch` is a phone or tablet's one player. */
export type DeviceId = 'touch' | 'kb1' | 'kb2' | 'pad0' | 'pad1' | 'pad2' | 'pad3';

export interface DeviceState {
  /** Screen-relative stick: right = +x, up = +y, length ≤ 1. */
  stick: { x: number; y: number };
  dink: boolean;
  drive: boolean;
  lob: boolean;
}

const DEADZONE = 0.25;
// Standard gamepad mapping, by position: 0 bottom, 1 right, 2 left, 3 top face button;
// 8 Back/Select (Switch −), 9 Start (Switch +), D-pad 12–15. Xbox calls the bottom button A;
// Nintendo calls it B. Chrome maps a single Joy-Con held sideways onto the same positions.
const PAD_DINK = [0];
const PAD_DRIVE = [2, 1];
const PAD_LOB = [3];
const PAD_PAUSE = [9, 8];

export type PadKind = 'switch-pro' | 'joycon-pair' | 'joycon-left' | 'joycon-right' | 'other';

/** What kind of controller a Gamepad API id describes (Nintendo's USB vendor id is 057e). */
export function classifyPad(id: string): PadKind {
  const s = id.toLowerCase();
  if (/joy-?con\s*l\s*\+\s*r|joy-?con \(l\/r\)|product: 200e/.test(s)) return 'joycon-pair';
  if (/joy-?con\s*\(?l\)?(?![+a-z])|product: 2006/.test(s)) return 'joycon-left';
  if (/joy-?con\s*\(?r\)?(?![a-z])|product: 2007/.test(s)) return 'joycon-right';
  if (/pro controller|057e|nintendo/.test(s)) return 'switch-pro';
  return 'other';
}

const isNintendo = (k: PadKind): boolean => k !== 'other';

const PAD_KIND_LABELS: Readonly<Record<PadKind, string>> = {
  'switch-pro': 'Switch Pro Controller',
  'joycon-pair': 'Joy-Con pair',
  'joycon-left': 'Joy-Con (L), sideways',
  'joycon-right': 'Joy-Con (R), sideways',
  other: 'Gamepad',
};

/** Names of the shot and pause buttons as printed on this kind of controller. */
export function padButtonNames(k: PadKind): {
  dink: string;
  drive: string;
  lob: string;
  pause: string;
} {
  if (k === 'joycon-left' || k === 'joycon-right')
    return {
      dink: 'bottom button',
      drive: 'left button',
      lob: 'top button',
      pause: k === 'joycon-left' ? '−' : '+',
    };
  if (isNintendo(k)) return { dink: 'B', drive: 'Y', lob: 'X', pause: '+' };
  return { dink: 'A', drive: 'X', lob: 'Y', pause: 'Start' };
}

/** Menu buttons: Nintendo confirms with A (right) and goes back with B (bottom); Xbox the other way. */
export function menuButtons(k: PadKind): { select: number; back: number } {
  return isNintendo(k) ? { select: 1, back: 0 } : { select: 0, back: 1 };
}

/** A connected controller as the setup screen shows it. */
export interface PadInfo {
  index: number;
  kind: PadKind;
  label: string;
}

export class InputDevices {
  readonly touch = new TouchInput();
  readonly held = new Set<string>();
  private pressed = new Set<string>();
  private padPrev: boolean[][] = [[], [], [], []];
  private padPressed: Set<number>[] = [new Set(), new Set(), new Set(), new Set()];
  /** Every code seen while held, for the key-test screen. */
  onKey: ((code: string, down: boolean) => void) | null = null;

  constructor(
    public kb1: Binding,
    public kb2: Binding,
  ) {
    window.addEventListener('keydown', (e) => {
      // In menus, arrows and Space belong to the menu (lists, buttons).
      if (this.isGameKey(e.code) && !document.body.classList.contains('menu-open'))
        e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.held.add(e.code);
      this.onKey?.(e.code, true);
    });
    window.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
      this.onKey?.(e.code, false);
    });
    // Losing focus must not leave keys stuck down.
    window.addEventListener('blur', () => this.held.clear());
  }

  private isGameKey(code: string): boolean {
    if (RESERVED_CODES.has(code)) return false;
    return (
      Object.values(this.kb1).includes(code) ||
      Object.values(this.kb2).includes(code) ||
      code === 'Space'
    );
  }

  /** Call once per animation frame to sample gamepad buttons. */
  pollPads(): void {
    const pads = navigator.getGamepads?.() ?? [];
    for (let i = 0; i < 4; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const prev = this.padPrev[i]!;
      pad.buttons.forEach((b, j) => {
        if (b.pressed && !prev[j]) this.padPressed[i]!.add(j);
        prev[j] = b.pressed;
      });
    }
  }

  connectedPads(): number[] {
    const pads = navigator.getGamepads?.() ?? [];
    return [0, 1, 2, 3].filter((i) => pads[i]);
  }

  /** Connected controllers (the browser only lists one after a button is pressed on it). */
  padInfo(): PadInfo[] {
    const pads = navigator.getGamepads?.() ?? [];
    const out: PadInfo[] = [];
    for (let i = 0; i < 4; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const kind = classifyPad(pad.id);
      const name = pad.id.replace(/\s*\(.*$/, '').trim() || 'Gamepad';
      out.push({ index: i, kind, label: kind === 'other' ? name : PAD_KIND_LABELS[kind] });
    }
    return out;
  }

  /** The kind of controller on a device slot (keyboards and empty slots are 'other'). */
  kindOf(device: DeviceId): PadKind {
    if (!device.startsWith('pad')) return 'other';
    const pad = (navigator.getGamepads?.() ?? [])[Number(device.slice(3))];
    return pad ? classifyPad(pad.id) : 'other';
  }

  /** Read a device: current stick plus shot presses since the last read (consumed). */
  read(device: DeviceId): DeviceState {
    if (device === 'touch') return this.readTouch();
    if (device === 'kb1' || device === 'kb2')
      return this.readKeys(device === 'kb1' ? this.kb1 : this.kb2);
    return this.readPad(Number(device.slice(3)));
  }

  /** The screen, or a keyboard or controller paired with the phone or tablet: whichever is in use. */
  private readTouch(): DeviceState {
    const { touch } = this;
    const all: DeviceState[] = [
      {
        stick: touch.stick,
        dink: touch.take('dink'),
        drive: touch.take('drive'),
        lob: touch.take('lob'),
      },
      this.readKeys(this.kb1),
      ...this.connectedPads().map((i) => this.readPad(i)),
    ];
    return {
      stick: all.find(({ stick: s }) => s.x || s.y)?.stick ?? { x: 0, y: 0 },
      dink: all.some((d) => d.dink),
      drive: all.some((d) => d.drive),
      lob: all.some((d) => d.lob),
    };
  }

  private readKeys(b: Binding): DeviceState {
    const h = (a: BindAction) => (this.held.has(b[a]) ? 1 : 0);
    let x = h('right') - h('left');
    let y = h('up') - h('down');
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    const take = (a: BindAction) => {
      const had = this.pressed.has(b[a]);
      this.pressed.delete(b[a]);
      return had;
    };
    return { stick: { x, y }, dink: take('dink'), drive: take('drive'), lob: take('lob') };
  }

  private readPad(i: number): DeviceState {
    const pad = (navigator.getGamepads?.() ?? [])[i];
    const none = { stick: { x: 0, y: 0 }, dink: false, drive: false, lob: false };
    if (!pad) return none;
    let x = pad.axes[0] ?? 0;
    let y = -(pad.axes[1] ?? 0);
    if (pad.buttons[14]?.pressed) x = -1;
    if (pad.buttons[15]?.pressed) x = 1;
    if (pad.buttons[12]?.pressed) y = 1;
    if (pad.buttons[13]?.pressed) y = -1;
    const len = Math.hypot(x, y);
    if (len < DEADZONE) {
      x = 0;
      y = 0;
    } else if (len > 1) {
      x /= len;
      y /= len;
    }
    const set = this.padPressed[i]!;
    const take = (btns: number[]) => {
      const had = btns.some((b) => set.has(b));
      for (const b of btns) set.delete(b);
      return had;
    };
    return { stick: { x, y }, dink: take(PAD_DINK), drive: take(PAD_DRIVE), lob: take(PAD_LOB) };
  }

  /** Was a pause button (Start / Switch + or −) pressed on any pad since the last call? */
  padStartPressed(): boolean {
    let any = false;
    for (const set of this.padPressed) {
      for (const b of PAD_PAUSE) {
        if (set.has(b)) any = true;
        set.delete(b);
      }
    }
    return any;
  }

  /** Drop any buffered presses (e.g. when a menu closes). */
  clearPresses(): void {
    this.pressed.clear();
    this.touch.clearPresses();
    for (const s of this.padPressed) s.clear();
  }
}
