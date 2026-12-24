/** People watching from the side: seated figures that move a little, and cheer long rallies. */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import {
  HAIRSTYLES,
  MODEL_HAIR_COLORS,
  type PoseTweak,
  bakeFigure,
  crowdMotion,
} from './modelCharacter';
import { SKINS } from './skin';
import { std } from './venueKit';

/** A few skin tones, from fair to dark brown: each one more is another draw call or two. */
const CROWD_SKINS = [0, 2, 3, 5].map((i) => SKINS[i]!.color);

const CROWD_COLORS = [
  0xd35400, 0x2980b9, 0x27ae60, 0x8e44ad, 0xc0392b, 0xf1c40f, 0x7f8c8d, 0xecf0f1,
];

/**
 * Someone seated: a Quaternius figure baked into a still pose (cheap to draw), or a simple shape
 * until the models have loaded. `at.y` is the top of the seat; `yaw` 0 faces +z. `pose` changes
 * what they do with their arms (see TYPING).
 */
export function spectator(
  assets: GameAssets | null,
  rand: () => number,
  at: { x: number; y: number; z: number; yaw: number },
  seed: number,
  pose?: PoseTweak,
): THREE.Mesh[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const color = pick(CROWD_COLORS);
  if (!assets?.bodies) {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.45, 3, 6), std(color));
    body.position.set(at.x, at.y + 0.45, at.z);
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), std(0xd9a066));
    head.position.set(at.x, at.y + 0.95, at.z);
    return [body, head];
  }
  const look = {
    hair: rand() < 0.15 ? null : pick(HAIRSTYLES),
    body: pick(['male', 'female'] as const),
    skin: pick(CROWD_SKINS),
    hairColor: pick(MODEL_HAIR_COLORS),
    shirt: color,
    shorts: pick([0x23262d, 0x34495e, 0x6b5b45]),
    shoes: 0xdddddd,
  };
  const clip = pick(['Sitting_Idle_Loop', 'Sitting_Talking_Loop']);
  const turn = at.yaw + (pose ? 0 : (rand() - 0.5) * 0.5);
  return bakeFigure(
    assets,
    look,
    clip,
    rand() * 3,
    (pelvis) => {
      const rot = new THREE.Matrix4().makeRotationY(turn);
      const p = pelvis.clone().applyMatrix4(rot);
      return new THREE.Matrix4()
        .makeTranslation(at.x - p.x, at.y + 0.14 - p.y, at.z - p.z)
        .multiply(rot);
    },
    seed,
    pose,
  );
}

/** How long spectators keep their arms up after a long rally, seconds. */
const CHEER_TIME = 2.6;

/** Moves a venue's spectators: small movements all the time, arms up when they cheer. */
export function crowdDriver(): { update: (t: number) => void; cheer: () => void } {
  let last: number | null = null;
  let cheerFor = 0;
  crowdMotion.crowdCheer.value = 0;
  return {
    update: (t) => {
      const dt = last === null ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      crowdMotion.crowdTime.value += dt;
      cheerFor = Math.max(0, cheerFor - dt);
      // Up quickly, down slowly.
      const want = cheerFor > 0 ? 1 : 0;
      const c = crowdMotion.crowdCheer;
      c.value += Math.min(Math.max(want - c.value, -dt / 0.9), dt / 0.35);
    },
    cheer: () => {
      cheerFor = CHEER_TIME;
    },
  };
}
