/**
 * Which way each spectator is looking: after the ball, each in their own way. Some are quicker than
 * others, some turn less of the way, and now and then everyone glances somewhere else. No three.js:
 * the crowd's shader turns the heads (see crowd.ts).
 */
import { clamp } from '../sim/num';
import { seededRandom } from './seeded';

/** The most people any location can seat. */
export const MOST_WATCHERS = 32;
/** How far a head turns, radians. */
const FURTHEST = 1.05;
/** Beyond this from straight ahead it's behind them, and they give up on it by the second one. */
const [LOSING, LOST] = [1.7, 2.5];
/** The fastest a head turns, radians a second. */
const QUICKEST = 3.5;

export interface Watcher {
  x: number;
  z: number;
  /** The way they sit: 0 faces +z, a quarter turn +x. */
  yaw: number;
  /** 0..1, a different one each. */
  seed: number;
}

interface Head extends Watcher {
  turn: number;
  /** Seconds behind the ball. */
  slow: number;
  /** The share of the way they turn. */
  keen: number;
  /** Seconds to the next glance away, seconds left of this one, and where it goes, radians. */
  until: number;
  glance: number;
  aside: number;
  random: () => number;
}

export class Watchers {
  /** Each one's head, radians to their left of straight ahead (toward +x for someone facing +z). */
  readonly turns = new Float32Array(MOST_WATCHERS);
  private heads: Head[] = [];

  /** A new location: nobody there yet. */
  clear(): void {
    this.heads = [];
    this.turns.fill(0);
  }

  /** Someone sits down. Returns their place in `turns`. */
  add(w: Watcher): number {
    const i = this.heads.length % MOST_WATCHERS;
    const random = seededRandom(1 + Math.floor(w.seed * 1e6) + i * 7919);
    for (let k = 0; k < 3; k++) random(); // the first few follow the seed closely
    this.heads[i] = {
      ...w,
      turn: 0,
      slow: 0.1 + random() * 0.35,
      keen: 0.7 + random() * 0.3,
      until: 2 + random() * 14,
      glance: 0,
      aside: 0,
      random,
    };
    return i;
  }

  update(dt: number, ball: { x: number; z: number }): void {
    if (dt <= 0) return;
    this.heads.forEach((h, i) => {
      if (h.glance > 0) h.glance -= dt;
      else if ((h.until -= dt) <= 0) {
        h.aside = (h.random() < 0.5 ? -1 : 1) * (0.25 + h.random() * 0.6);
        h.glance = 0.7 + h.random() * 1.3;
        h.until = 6 + h.random() * 16;
      }
      let to = Math.atan2(ball.x - h.x, ball.z - h.z) - h.yaw;
      to = Math.atan2(Math.sin(to), Math.cos(to));
      const interest = 1 - clamp((Math.abs(to) - LOSING) / (LOST - LOSING), 0, 1);
      const want = h.glance > 0 ? h.aside : clamp(to * h.keen, -FURTHEST, FURTHEST) * interest;
      const step = (want - h.turn) * (1 - Math.exp(-dt / h.slow));
      h.turn += clamp(step, -QUICKEST * dt, QUICKEST * dt);
      this.turns[i] = h.turn;
    });
  }
}
