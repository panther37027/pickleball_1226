/**
 * Key bindings (by KeyboardEvent.code, so they follow physical key positions on any layout)
 * and the mapping from screen directions to court directions for each camera.
 * No DOM here, so it can be unit-tested.
 */
import type { CameraMode } from '../render/cameraMath';

export type BindAction = 'up' | 'down' | 'left' | 'right' | 'dink' | 'drive' | 'lob';
export const BIND_ACTIONS: readonly BindAction[] = [
  'up',
  'down',
  'left',
  'right',
  'dink',
  'drive',
  'lob',
];
export const BIND_LABELS: Readonly<Record<BindAction, string>> = {
  up: 'Move up',
  down: 'Move down',
  left: 'Move left',
  right: 'Move right',
  dink: 'Dink / drop',
  drive: 'Drive / smash',
  lob: 'Lob',
};

export type Binding = Record<BindAction, string>;

export const P1_KEYS: Readonly<Binding> = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  dink: 'KeyV',
  drive: 'KeyB',
  lob: 'KeyN',
};

/** Player 2 default: fits a laptop keyboard. */
export const P2_LAPTOP_KEYS: Readonly<Binding> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  dink: 'KeyK',
  drive: 'KeyL',
  lob: 'Semicolon',
};

/** Player 2 option for full-size keyboards with a numpad. */
export const P2_NUMPAD_KEYS: Readonly<Binding> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  dink: 'Numpad1',
  drive: 'Numpad2',
  lob: 'Numpad3',
};

/** Keys the game never uses for play: browser shortcuts (Ctrl+W closes the tab) and Windows Sticky Keys (Shift ×5). */
export const RESERVED_CODES: ReadonlySet<string> = new Set([
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'ShiftLeft',
  'ShiftRight',
  'Escape',
  'Tab',
  'KeyP',
  'KeyC',
  'F5',
  'F11',
  'F12',
]);

/** Human-friendly key name for a code. */
export function keyName(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  const names: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Space: 'Space',
    Enter: 'Enter',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
  };
  return names[code] ?? code;
}

/** Problems with a set of key layouts (empty = fine). Keeps the built-in ones honest in tests. */
export function bindingProblems(bindings: Binding[]): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  bindings.forEach((b, i) => {
    for (const a of BIND_ACTIONS) {
      const code = b[a];
      if (RESERVED_CODES.has(code))
        problems.push(`Player ${i + 1} ${BIND_LABELS[a]}: ${keyName(code)} is reserved`);
      const prev = seen.get(code);
      if (prev)
        problems.push(
          `${keyName(code)} is used twice (${prev} and Player ${i + 1} ${BIND_LABELS[a]})`,
        );
      seen.set(code, `Player ${i + 1} ${BIND_LABELS[a]}`);
    }
  });
  return problems;
}

/**
 * Turn a screen-relative stick (right = +x, up = +y) into a court direction (x, z),
 * so "up" always moves up the screen whichever camera is active.
 */
export function screenToCourt(
  mode: CameraMode,
  sx: number,
  sy: number,
  side: 'near' | 'far' = 'near',
): { x: number; z: number } {
  if (mode === 'broadcast') {
    // Camera on the +x sideline looking toward -x: screen right = -z (toward the far end), screen up = -x.
    return { x: -sy, z: -sx };
  }
  // Behind the player's own baseline: screen up = toward the net.
  const s = side === 'near' ? 1 : -1;
  return { x: sx * s, z: -sy * s };
}
