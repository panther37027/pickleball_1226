/**
 * Things that set players apart at a glance:
 *  - a coloured ring on the court under each person (CPUs get none), a different colour for
 *    each person in the match;
 *  - body variation: each player's height and build differ a little (only how they look:
 *    reach and speed are the same for everyone).
 */
import * as THREE from 'three';
import type { Rng } from '../sim/rng';
import { clamp } from '../sim/num';
import { cssColor } from './color';

/**
 * Ring colours, in order of the people in a match (first person, second, …). Chosen to stand
 * apart from the team shirts (red, yellow, blue, green) and from both courts.
 */
export const RING_COLORS = [0xffffff, 0xff4fd8, 0x00e5ff, 0xb388ff] as const;
export const RING_COLOR_NAMES = ['White', 'Pink', 'Cyan', 'Lavender'] as const;

/** Ring colour for the `n`th person (0-based) in the match. */
export const ringColor = (n: number): number => RING_COLORS[n % RING_COLORS.length]!;

/** CSS colour for a ring (for menus). */
export const ringCss = (n: number): string => cssColor(ringColor(n));

/** A flat ring lying on the court, to sit under a player's feet. */
export function makeRing(color: number): THREE.Mesh {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.53, 48),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.015;
  ring.renderOrder = 1;
  ring.name = 'player-ring';
  return ring;
}

export function disposeRing(ring: THREE.Mesh): void {
  ring.geometry.dispose();
  (ring.material as THREE.Material).dispose();
}

// ---------------------------------------------------------------- body variation

/** Height and build multipliers (1 = the model as made). */
export interface BodyShape {
  height: number;
  build: number;
}

/** At variety 1: heights within about ±7% (roughly 163–187 cm), builds within ±12%. */
export const BODY_RANGE = { height: 0.07, build: 0.12 } as const;

/**
 * A random body shape. `variety` scales the range: 0 = everyone the same, 1 = normal,
 * 2 = twice as varied. Values cluster around average (triangular spread), like real people.
 */
export function bodyShape(rng: Rng, variety: number): BodyShape {
  const v = clamp(variety, 0, 2);
  const tri = () => rng.next() + rng.next() - 1; // -1..1, most often near 0
  return {
    height: 1 + tri() * BODY_RANGE.height * v,
    build: 1 + tri() * BODY_RANGE.build * v,
  };
}

/** Scale a figure: taller overall, and wider (not taller) for a heavier build. */
export function applyBodyShape(obj: THREE.Object3D, s: BodyShape): void {
  obj.scale.set(s.height * s.build, s.height, s.height * s.build);
}
