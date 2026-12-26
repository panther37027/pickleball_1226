/** `window.__pickleball`: how the browser tests see into the game, and hurry it along. */
import type { CameraMode } from './render/cameraMath';
import type { VenueHandle } from './render/venues';
import type { Side } from './sim/court';
import type { Vec3 } from './sim/vec';

export interface TestHook {
  frames: () => number;
  ready: boolean;
  shots: () => number;
  paused: () => boolean;
  screen: () => string | null;
  camera: () => { mode: CameraMode; pos: Vec3 };
  state: () => {
    phase: string;
    score: number[];
    server: number;
    message: string;
    shotsMade: number;
    players: number;
    /** The ball, and whether the server has let go of it. */
    ball: Vec3;
    dropped: boolean;
  };
  audio: () => string;
  /** Whether the model files have loaded, and whether players use them. */
  assets: () => { state: string; modelPlayers: boolean; samples: number };
  side: (id: number) => Side;
  /** Each player's feet on the court (metres). */
  positions: () => { x: number; z: number }[];
  /** Draw calls and triangles in the last frame (performance checks). */
  renderInfo: () => {
    calls: number;
    triangles: number;
    shaders: number;
    resolution: number;
  };
  /** Ring colours under each player (null for CPUs). */
  rings: () => (number | null)[];
  /** Who each player is in this match: man, woman, boy, girl… */
  genders: () => string[];
  /** Each player's figure scale (height, width). */
  bodies: () => { height: number; width: number }[];
  /** Whether the frame-rate overlay is showing, and its text. */
  perf: () => { visible: boolean; text: string };
  /** The end-of-match scene: each player's part and figure, or null. */
  finale: () => { mood: string; settled: number; head: number }[] | null;
  /** What each CPU chose to do after the last point (null during play, and for people). */
  afterPoint: () => (string | null)[];
  /** The scenery: the crowd's cheer (0..1), and the beach's sun and whales. */
  venue: () => {
    id: string;
    cheer: number;
    jet: boolean;
    /** The janitor, helicopter or parakeets are out. */
    rare: boolean;
    island: ReturnType<NonNullable<VenueHandle['island']>['state']> | null;
  };
  /** Set off scenery now: a cheer, a whale, or a time of day (0..1). */
  scenery: (what: 'cheer' | 'breach' | 'fluke' | 'jet' | 'rare' | number) => void;
  /** Fast-forward for tests (1 = normal). */
  speed: (x: number) => void;
}

declare global {
  interface Window {
    __pickleball?: TestHook;
  }
}
