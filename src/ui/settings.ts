/**
 * Player preferences, kept in this browser (localStorage). Storage can be missing or
 * throw (private mode, sandboxed previews), so everything falls back to defaults.
 */
import { type Binding, P2_LAPTOP_KEYS, P2_NUMPAD_KEYS } from '../input/bindings';
import { SKINS } from '../render/skin';
import { clamp } from '../sim/num';

export type P2Layout = 'laptop' | 'numpad';

/** How a human player looks (used when the character models are loaded). */
export interface LookChoice {
  /** Index into SKINS. */
  skin: number;
  /** Index into HAIRSTYLES, or -1 for none. */
  hair: number;
  /** Index into MODEL_HAIR_COLORS. */
  hairColor: number;
}

export interface Settings {
  p2Layout: P2Layout;
  volume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  scoreCalls: boolean;
  movementAssist: boolean;
  landingMarker: boolean;
  reducedMotion: boolean;
  /** They set that themselves. Until then it follows the computer's own setting, on every visit. */
  motionChosen: boolean;
  /** Player 1 and player 2. */
  looks: [LookChoice, LookChoice];
  /** Frame rate and frame time in a corner of the screen. */
  showPerf: boolean;
  /** How much players' heights and builds differ: 0 = all the same, 1 = normal, 2 = a lot. */
  bodyVariety: number;
  /** Show who plays with which keys or buttons before each match. */
  controlsPopup: boolean;
  /** In Safari on an iPhone or iPad: say at each visit how to add the game to the Home Screen. */
  homeScreenTip: boolean;
}

export const BODY_VARIETY_MAX = 2;

export const DEFAULT_LOOKS: [LookChoice, LookChoice] = [
  { skin: 1, hair: 0, hairColor: 1 },
  { skin: 2, hair: 3, hairColor: 3 },
];

function parseLook(v: unknown, d: LookChoice): LookChoice {
  if (!v || typeof v !== 'object') return { ...d };
  const o = v as Partial<LookChoice>;
  const int = (x: unknown, lo: number, hi: number, dflt: number) =>
    typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : dflt;
  return {
    skin: int(o.skin, 0, SKINS.length - 1, d.skin),
    hair: int(o.hair, -1, 3, d.hair),
    hairColor: int(o.hairColor, 0, 4, d.hairColor),
  };
}

const KEY = 'pickleball1226.settings.v1';

export function defaultSettings(): Settings {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    p2Layout: 'laptop',
    volume: 0.8,
    ambienceVolume: 0.6,
    muted: false,
    scoreCalls: true,
    movementAssist: true,
    landingMarker: true,
    reducedMotion: Boolean(prefersReduced),
    motionChosen: false,
    looks: [{ ...DEFAULT_LOOKS[0] }, { ...DEFAULT_LOOKS[1] }],
    showPerf: false,
    bodyVariety: 1,
    controlsPopup: true,
    homeScreenTip: true,
  };
}

/** Player 2's keys (player 1's are always P1_KEYS). */
export const p2KeysFor = (layout: P2Layout): Readonly<Binding> =>
  layout === 'numpad' ? P2_NUMPAD_KEYS : P2_LAPTOP_KEYS;

/** Merge whatever was stored over the defaults, ignoring anything malformed. */
export function parseSettings(raw: string | null): Settings {
  const d = defaultSettings();
  if (!raw) return d;
  try {
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      p2Layout: s.p2Layout === 'numpad' ? 'numpad' : 'laptop',
      volume: typeof s.volume === 'number' ? clamp(s.volume, 0, 1) : d.volume,
      ambienceVolume:
        typeof s.ambienceVolume === 'number' ? clamp(s.ambienceVolume, 0, 1) : d.ambienceVolume,
      muted: typeof s.muted === 'boolean' ? s.muted : d.muted,
      scoreCalls: typeof s.scoreCalls === 'boolean' ? s.scoreCalls : d.scoreCalls,
      movementAssist: typeof s.movementAssist === 'boolean' ? s.movementAssist : d.movementAssist,
      landingMarker: typeof s.landingMarker === 'boolean' ? s.landingMarker : d.landingMarker,
      // Older saves kept a copy of the computer's setting from the first visit, for good.
      reducedMotion:
        s.motionChosen === true && typeof s.reducedMotion === 'boolean'
          ? s.reducedMotion
          : d.reducedMotion,
      motionChosen: s.motionChosen === true,
      looks: [
        parseLook(Array.isArray(s.looks) ? s.looks[0] : null, DEFAULT_LOOKS[0]),
        parseLook(Array.isArray(s.looks) ? s.looks[1] : null, DEFAULT_LOOKS[1]),
      ],
      showPerf: typeof s.showPerf === 'boolean' ? s.showPerf : d.showPerf,
      bodyVariety:
        typeof s.bodyVariety === 'number' && Number.isFinite(s.bodyVariety)
          ? clamp(s.bodyVariety, 0, BODY_VARIETY_MAX)
          : d.bodyVariety,
      controlsPopup: typeof s.controlsPopup === 'boolean' ? s.controlsPopup : d.controlsPopup,
      homeScreenTip: typeof s.homeScreenTip === 'boolean' ? s.homeScreenTip : d.homeScreenTip,
    };
  } catch {
    return d;
  }
}

export function loadSettings(): Settings {
  try {
    return parseSettings(window.localStorage.getItem(KEY));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(s: Settings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable: settings last for this visit only.
  }
}
