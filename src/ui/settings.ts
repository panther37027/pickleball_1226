/**
 * Player preferences, kept in this browser (localStorage). Storage can be missing or
 * throw (private mode, sandboxed previews), so everything falls back to defaults.
 */
import { type Binding, P1_KEYS, P2_LAPTOP_KEYS, P2_NUMPAD_KEYS } from '../input/bindings';
import type { CameraMode } from '../render/cameraMath';

export type P2Layout = 'laptop' | 'numpad' | 'custom';

/** How a human player looks (used when the character models are loaded). */
export interface LookChoice {
  body: 'male' | 'female';
  tone: 'light' | 'dark';
  /** Index into HAIRSTYLES, or -1 for none. */
  hair: number;
  /** Index into MODEL_HAIR_COLORS. */
  hairColor: number;
}

export interface Settings {
  p1Keys: Binding;
  p2Keys: Binding;
  p2Layout: P2Layout;
  volume: number; // 0..1
  ambienceVolume: number; // 0..1
  muted: boolean;
  scoreCalls: boolean;
  movementAssist: boolean;
  landingMarker: boolean;
  camera: CameraMode;
  reducedMotion: boolean;
  /** Player 1 and player 2. */
  looks: [LookChoice, LookChoice];
  /** Frame rate and frame time in a corner of the screen. */
  showPerf: boolean;
  /** How much players' heights and builds differ: 0 = all the same, 1 = normal, 2 = a lot. */
  bodyVariety: number;
  /** Show who plays with which keys or buttons before each match. */
  controlsPopup: boolean;
}

export const BODY_VARIETY_MAX = 2;

export const DEFAULT_LOOKS: [LookChoice, LookChoice] = [
  { body: 'male', tone: 'light', hair: 0, hairColor: 1 },
  { body: 'female', tone: 'dark', hair: 3, hairColor: 3 },
];

function parseLook(v: unknown, d: LookChoice): LookChoice {
  if (!v || typeof v !== 'object') return { ...d };
  const o = v as Partial<LookChoice>;
  const int = (x: unknown, lo: number, hi: number, dflt: number) =>
    typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : dflt;
  return {
    body: o.body === 'female' || o.body === 'male' ? o.body : d.body,
    tone: o.tone === 'dark' || o.tone === 'light' ? o.tone : d.tone,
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
    p1Keys: { ...P1_KEYS },
    p2Keys: { ...P2_LAPTOP_KEYS },
    p2Layout: 'laptop',
    volume: 0.8,
    ambienceVolume: 0.6,
    muted: false,
    scoreCalls: true,
    movementAssist: true,
    landingMarker: true,
    camera: 'chase',
    reducedMotion: Boolean(prefersReduced),
    looks: [{ ...DEFAULT_LOOKS[0] }, { ...DEFAULT_LOOKS[1] }],
    showPerf: false,
    bodyVariety: 1,
    controlsPopup: true,
  };
}

export function p2KeysFor(layout: P2Layout, custom: Binding): Binding {
  if (layout === 'laptop') return { ...P2_LAPTOP_KEYS };
  if (layout === 'numpad') return { ...P2_NUMPAD_KEYS };
  return { ...custom };
}

/** Merge whatever was stored over the defaults, ignoring anything malformed. */
export function parseSettings(raw: string | null): Settings {
  const d = defaultSettings();
  if (!raw) return d;
  try {
    const s = JSON.parse(raw) as Partial<Settings>;
    const keysOk = (b: unknown): b is Binding =>
      !!b &&
      typeof b === 'object' &&
      Object.values(b as object).every((v) => typeof v === 'string');
    return {
      p1Keys: keysOk(s.p1Keys) ? { ...d.p1Keys, ...s.p1Keys } : d.p1Keys,
      p2Keys: keysOk(s.p2Keys) ? { ...d.p2Keys, ...s.p2Keys } : d.p2Keys,
      p2Layout: s.p2Layout === 'numpad' || s.p2Layout === 'custom' ? s.p2Layout : 'laptop',
      volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : d.volume,
      ambienceVolume:
        typeof s.ambienceVolume === 'number'
          ? Math.min(1, Math.max(0, s.ambienceVolume))
          : d.ambienceVolume,
      muted: typeof s.muted === 'boolean' ? s.muted : d.muted,
      scoreCalls: typeof s.scoreCalls === 'boolean' ? s.scoreCalls : d.scoreCalls,
      movementAssist: typeof s.movementAssist === 'boolean' ? s.movementAssist : d.movementAssist,
      landingMarker: typeof s.landingMarker === 'boolean' ? s.landingMarker : d.landingMarker,
      camera: s.camera === 'broadcast' || s.camera === 'overview' ? s.camera : 'chase',
      reducedMotion: typeof s.reducedMotion === 'boolean' ? s.reducedMotion : d.reducedMotion,
      looks: [
        parseLook(Array.isArray(s.looks) ? s.looks[0] : null, DEFAULT_LOOKS[0]),
        parseLook(Array.isArray(s.looks) ? s.looks[1] : null, DEFAULT_LOOKS[1]),
      ],
      showPerf: typeof s.showPerf === 'boolean' ? s.showPerf : d.showPerf,
      bodyVariety:
        typeof s.bodyVariety === 'number' && Number.isFinite(s.bodyVariety)
          ? Math.min(BODY_VARIETY_MAX, Math.max(0, s.bodyVariety))
          : d.bodyVariety,
      controlsPopup: typeof s.controlsPopup === 'boolean' ? s.controlsPopup : d.controlsPopup,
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
