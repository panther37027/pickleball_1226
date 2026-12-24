/** Something worth looking up for that happens at a location once every five to ten minutes. */
import * as THREE from 'three';

type Rand = () => number;

/** Seconds between one and the next, and before the first after arriving. */
export const RARE_GAP = [300, 600] as const;
const FIRST = [90, 300] as const;

/** One moment of an event: `k` 0..1 through it, `s` seconds in, `dt` seconds since the last. */
export interface RareMoment {
  k: number;
  s: number;
  dt: number;
  /** 1 or -1: which way it crosses, picked each time. */
  direction: 1 | -1;
  /** The way the camera looked when it began (radians, 0 = -z). */
  heading: number;
}

export class RareEvent {
  readonly group = new THREE.Group();
  /** Called as one begins, for its sound. */
  onStart?: (seconds: number, direction: 1 | -1) => void;
  private clock = 0;
  private last: number | null = null;
  private next: number;
  private began: number | null = null;
  private direction: 1 | -1 = 1;
  private heading = 0;

  constructor(
    readonly name: 'janitor' | 'helicopter' | 'parakeets',
    private rand: Rand,
    /** How long it lasts, seconds. */
    readonly seconds: number,
    private play: (m: RareMoment) => void,
  ) {
    this.group.name = name;
    this.group.userData.dynamic = true;
    this.group.visible = false;
    this.next = FIRST[0] + rand() * (FIRST[1] - FIRST[0]);
  }

  get active(): boolean {
    return this.began !== null;
  }

  /** Start one at the next update (tests and screenshots do this). */
  launch(): void {
    if (!this.active) this.next = this.clock;
  }

  update(t: number, heading = 0): void {
    // Our own clock: a pause doesn't bring the next one closer.
    const dt = this.last === null ? 0 : Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    this.clock += dt;
    if (this.began === null) {
      if (this.clock < this.next) return;
      this.began = this.clock;
      this.direction = this.rand() < 0.5 ? 1 : -1;
      this.heading = heading;
      this.group.visible = true;
      this.onStart?.(this.seconds, this.direction);
    }
    const s = this.clock - this.began;
    if (s >= this.seconds) {
      this.began = null;
      this.group.visible = false;
      this.next = this.clock + RARE_GAP[0] + this.rand() * (RARE_GAP[1] - RARE_GAP[0]);
      return;
    }
    this.play({ k: s / this.seconds, s, dt, direction: this.direction, heading: this.heading });
  }
}
