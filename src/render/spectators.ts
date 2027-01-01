/** People watching from the side: seated figures that move a little, and cheer long rallies. */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { type PoseTweak, bakeFigure, crowdMotion, watchers } from './crowd';
import { MODEL_HAIR_COLORS, type ModelLook } from './figure';
import { hatToday } from './partyHats';
import { SKINS } from './skin';
import { std } from './venueKit';

/** A few skin tones, from fair to dark brown: each one more is another draw call or two. */
const CROWD_SKINS = [0, 2, 3, 5].map((i) => SKINS[i]!.color);

/** Shirts at Wailupe, under the flowers. */
const ALOHA_COLORS = [0xd8342f, 0x1c7fb8, 0x158a78, 0xe5772a, 0x7b3fa0, 0xd63a7c, 0x1f4f8f];
const HAIR = {
  male: ['Hair_SimpleParted', 'Hair_Buzzed'],
  female: ['Hair_Long', 'Hair_Buns'],
} as const;

const CROWD_COLORS = [
  0xd35400, 0x2980b9, 0x27ae60, 0x8e44ad, 0xc0392b, 0xf1c40f, 0x7f8c8d, 0xecf0f1,
];

const HANDS_UP = 'Sitting_Talking_Loop';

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
  {
    pose,
    dress = 'plain',
    phones = false,
  }: {
    pose?: PoseTweak;
    dress?: 'plain' | 'aloha';
    /** Anyone holding their hands up in front of them has a phone in one. */
    phones?: boolean;
  } = {},
): THREE.Mesh[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  const color = pick(dress === 'aloha' ? ALOHA_COLORS : CROWD_COLORS);
  if (!assets?.bodies) {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.45, 3, 6), std(color));
    body.position.set(at.x, at.y + 0.45, at.z);
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), std(0xd9a066));
    head.position.set(at.x, at.y + 0.95, at.z);
    return [body, head];
  }
  // Mostly adults, with a few children and grandparents.
  const r = rand();
  const build = r < 0.14 ? 'child' : r < 0.32 ? 'older' : null;
  const body = pick(['male', 'female'] as const);
  const look: ModelLook = {
    body,
    build: build
      ? build === 'child'
        ? body === 'male'
          ? 'boy'
          : 'girl'
        : body === 'male'
          ? 'older-man'
          : 'older-woman'
      : undefined,
    hair: rand() < 0.15 && build !== 'child' ? null : pick(HAIR[body]),
    skin: pick(CROWD_SKINS),
    hairColor: build === 'older' ? 0xc9c5be : pick(MODEL_HAIR_COLORS),
    shirt: color,
    shorts: pick([0x23262d, 0x34495e, 0x6b5b45]),
    shoes: 0xdddddd,
    aloha: dress === 'aloha',
    partyHat: hatToday(Math.floor(seed * 1000)),
  };
  // Hands on the knees, or up in front.
  const clip = pick(['Sitting_Idle_Loop', HANDS_UP]);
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
    phones && clip === HANDS_UP,
  );
}

/** How long spectators keep their arms up after a long rally, seconds. */
const CHEER_TIME = 2.6;

/** Where the ball is on screen: set before a venue is updated. */
export const watched = { x: 0, z: 0 };

/** Moves a venue's spectators: eyes on the ball, small movements all the time, arms up to cheer. */
export function crowdDriver(): { update: (t: number) => void; cheer: () => void } {
  let last: number | null = null;
  let cheerFor = 0;
  crowdMotion.crowdCheer.value = 0;
  return {
    update: (t) => {
      const dt = last === null ? 0 : Math.min(0.1, Math.max(0, t - last));
      last = t;
      crowdMotion.crowdTime.value += dt;
      watchers.update(dt, watched);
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
