/**
 * The gym's janitor: in through a door at one end, along the floor between the bleachers and the
 * court behind a wide dust mop, and out through the door at the other end. Never on the court.
 */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { MODEL_HAIR_COLORS, aimBone, buildFigure } from './figure';
import { RareEvent } from './rareEvent';
import { hatToday } from './partyHats';
import { SKINS } from './skin';
import { box, std } from './venueKit';

const WALK = 1.25;
/** Down the -x side: clear of the players, and never between the broadcast camera and the court. */
const LANE = -7.4;

/** The walk from the door in the -z wall to the one in the +z wall. */
export function janitorPath(wall: number, door: number): THREE.CurvePath<THREE.Vector3> {
  const at = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  const path = new THREE.CurvePath<THREE.Vector3>();
  const inside = wall - 3.6;
  path.add(new THREE.LineCurve3(at(door, -wall - 1.6), at(door, -wall + 0.6)));
  path.add(
    new THREE.CubicBezierCurve3(
      at(door, -wall + 0.6),
      at(door, -wall + 2),
      at(LANE, -inside - 1.2),
      at(LANE, -inside),
    ),
  );
  path.add(new THREE.LineCurve3(at(LANE, -inside), at(LANE, inside)));
  path.add(
    new THREE.CubicBezierCurve3(
      at(LANE, inside),
      at(LANE, inside + 1.2),
      at(door, wall - 2),
      at(door, wall - 0.6),
    ),
  );
  path.add(new THREE.LineCurve3(at(door, wall - 0.6), at(door, wall + 1.6)));
  return path;
}

/** A dust mop pushed along +z: a wide fringed head, and a handle back up to the hands. */
function dustMop(): THREE.Group {
  const g = new THREE.Group();
  g.add(box(1.25, 0.05, 0.13, std(0x2f62b0), 0, 0.075, 1.25));
  const fringe = std(0xe9e6da, { roughness: 1 });
  for (let i = 0; i < 26; i++) {
    const strand = box(0.045, 0.045, 0.27, fringe, -0.63 + i * 0.05, 0.03, 1.25);
    strand.rotation.y = ((i % 3) - 1) * 0.16;
    g.add(strand);
  }
  const from = new THREE.Vector3(0, 0.09, 1.25);
  const to = new THREE.Vector3(0, 1.16, 0.27);
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, from.distanceTo(to), 8),
    std(0xc89a5a),
  );
  handle.position.copy(from).lerp(to, 0.5);
  handle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
  handle.castShadow = true;
  g.add(handle);
  return g;
}

/** `wall`: distance to the end walls; `door`: the doors' x. */
export function buildJanitor(
  assets: GameAssets | null,
  rand: () => number,
  wall: number,
  door: number,
): RareEvent {
  const path = janitorPath(wall, door);
  const length = path.getLength();
  const walker = new THREE.Group();
  walker.add(dustMop());

  const COVERALLS = 0x3d5a73;
  const fig = assets
    ? buildFigure(
        assets,
        {
          body: 'male',
          skin: SKINS[2]!.color,
          hair: 'Hair_Buzzed',
          hairColor: MODEL_HAIR_COLORS[1]!,
          shirt: COVERALLS,
          shorts: COVERALLS,
          shoes: 0x2a2522,
          trousers: true,
          partyHat: hatToday(0),
        },
        true,
      )
    : null;
  let mixer: THREE.AnimationMixer | null = null;
  if (fig) {
    walker.add(fig.model);
    mixer = new THREE.AnimationMixer(fig.model);
    const clip = assets!.clips.get('Walk_Loop');
    if (clip) mixer.clipAction(clip).play().timeScale = 0.9;
  } else {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.05, 3, 8), std(COVERALLS));
    body.position.y = 0.75;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), std(0xd9a066));
    head.position.y = 1.62;
    walker.add(body, head);
  }

  const dir = (d: readonly [number, number, number]) =>
    new THREE.Vector3(...d).applyQuaternion(walker.quaternion);
  /** Both hands on the handle: the right near the top, the left lower down it. */
  const hold = () => {
    if (!fig) return;
    for (const [s, upper, fore] of [
      ['r', [-0.05, -0.93, 0.3], [0.55, 0.12, 0.8]],
      ['l', [-0.05, -0.8, 0.6], [-0.6, -0.12, 0.8]],
    ] as const) {
      const a = fig.bones.get(`upperarm_${s}`);
      const b = fig.bones.get(`lowerarm_${s}`);
      const c = fig.bones.get(`hand_${s}`);
      if (!a || !b || !c) continue;
      aimBone(a, b, dir(upper), 1);
      aimBone(b, c, dir(fore), 1);
    }
  };

  // The doors open for them: a dark doorway in place of the door while they go through.
  const dark = std(0x07090a, { roughness: 1 });
  const doorways = [-1, 1].map((s) => {
    const d = box(1.5, 2.2, 0.04, dark, door, 1.1, s * (wall - 0.12));
    d.castShadow = false;
    return d;
  });

  const at = new THREE.Vector3();
  const event = new RareEvent('janitor', rand, length / WALK, ({ k, dt, direction }) => {
    const u = direction > 0 ? k : 1 - k;
    path.getPointAt(u, at);
    walker.position.copy(at);
    const along = path.getTangentAt(u).multiplyScalar(direction);
    walker.rotation.y = Math.atan2(along.x, along.z);
    // Out of sight behind the wall at each end.
    walker.visible = Math.abs(at.z) < wall + 0.5;
    doorways.forEach((d, i) => (d.visible = Math.abs(at.z - (i ? wall : -wall)) < 1.9));
    mixer?.update(dt);
    walker.updateMatrixWorld(true);
    hold();
  });
  walker.position.copy(path.getPointAt(0));
  event.group.add(walker, ...doorways);
  return event;
}
