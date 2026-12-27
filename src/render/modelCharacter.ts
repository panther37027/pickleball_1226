/**
 * A player drawn with the Quaternius character models and animation library.
 *
 * Body movement (idle, jog, sprint, celebrations) comes from the animation clips. Two things are
 * done in code on top of them, because the free pack doesn't have them:
 *  - sideways shuffles and backpedals: the hips turn toward the direction of travel while the
 *    chest keeps facing the ball, and the jog plays backwards when moving away;
 *  - paddle swings: the whole body is posed frame by frame (strokes.ts), so the paddle meets the
 *    ball where and when the game says it does.
 */
import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';
import { HEADWEAR } from './age';
import type { GameAssets } from './assets';
import { type FinalePose, type PlayerView, type ServePose, holdWeight } from './character';
import type { Figure } from './figure';
import { stillHands, withoutFingers } from './hands';
import { PADDLE, buildPaddle } from './paddle';
import { Rig } from './rig';
import type { SquadMember } from './squad';
import {
  P,
  READY_POSE,
  READY_TAU,
  SERVE_READY_POSE,
  type Stroke,
  bodyPose,
  strokePose,
} from './strokes';
import { clamp, ease } from '../sim/num';

/** The models face +z; our players face -z (see Character). */
const FACE_FIX = Math.PI;
const CELEBRATE_TIME = 1.2;
/** Speeds at which the walk and jog clips' feet don't slide (m/s). */
const WALK_SPEED = 1.4;
const JOG_SPEED = 3.2;
const SPRINT_SPEED = 5.2;

const UP = new THREE.Vector3(0, 1, 0);

/** How many reactions there are to a point, won or lost (picked at random each point). */
export const CELEBRATE_STYLES = 3;

/** How a player is moving, in their own frame (m/s): forward is toward the ball. */
interface Gait {
  fwd: number;
  side: number;
  speed: number;
  /** Mostly away from the ball. */
  backwards: boolean;
  /** 0..1: standing to moving, and jogging to sprinting. */
  moving: number;
  sprint: number;
}

/** A direction in the player's own frame: x = right, y = up, z = forward. */
type Dir = [number, number, number];

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _bq = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _side = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _hq = new THREE.Quaternion();
const _hw = new THREE.Quaternion();
const _foot = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const BACK = ['spine_01', 'spine_02', 'spine_03'] as const;

/** The first mesh in a group. */
function meshIn(o: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) found ??= c as THREE.Mesh;
  });
  return found;
}

export class ModelCharacter implements PlayerView, SquadMember {
  readonly root = new THREE.Group();
  private fig: Figure;
  private rig = new Rig(this.root);
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private bone: (n: string) => THREE.Bone | undefined;

  private lastFeet: Vec3 | null = null;
  private lastT = 0;
  private vel = new THREE.Vector3();
  private stroke: Stroke | null = null;
  /** The pose being shown, the one it's easing from, and what it's easing to. */
  private pose = bodyPose();
  private poseFrom = bodyPose();
  private poseTo = bodyPose();
  private showing: number | null = null;
  private easeStart = -Infinity;
  private easeTime = 0.3;
  /** How the paddle sits in the hand: its turn, and the middle of its face. */
  private grip = new THREE.Quaternion();
  private gripFace = new THREE.Vector3();
  /** Where the feet were before the body moved over them. */
  private stance = (['l', 'r'] as const).map((side) => ({
    side,
    at: new THREE.Vector3(),
    turn: new THREE.Quaternion(),
  }));
  private celebrateStart = -Infinity;
  private celebrateWin = true;
  /** Which reaction: see CelebrateStyle. */
  private celebrateStyle = 0;
  private hipYaw = 0;
  /** Each bone as the clips left it, before the turns and aiming done in code. */
  private clipPose = new Map<THREE.Bone, THREE.Quaternion>();
  private serve: ServePose | null = null;
  private finale: FinalePose | null = null;
  /** Holds the model, so it can sit on the ground or lie on its back. */
  private tilt = new THREE.Group();
  /** Points on the face in the head bone's own space, found in the bind pose. */
  private face: {
    eyes: THREE.Vector3;
    cheeks: Record<'l' | 'r', THREE.Vector3>;
  } | null = null;
  /** The paddle in the hand, and the one dropped on the ground by someone crying. */
  private paddle: THREE.Object3D | null = null;
  private dropped: THREE.Object3D | null = null;

  constructor(assets: GameAssets, fig: Figure) {
    this.fig = fig;
    stillHands(fig, assets.clips.get('Idle_Loop'));
    fig.model.rotation.y = FACE_FIX;
    this.tilt.add(fig.model);
    this.root.add(this.tilt);
    this.bone = (n) => fig.bones.get(n);
    for (const b of fig.bones.values()) this.clipPose.set(b, b.quaternion.clone());
    this.mixer = new THREE.AnimationMixer(fig.model);
    for (const name of [
      'Idle_Loop',
      'Crouch_Idle_Loop',
      'Walk_Loop',
      'Jog_Fwd_Loop',
      'Sprint_Loop',
      'Dance_Loop',
    ]) {
      const clip = assets.clips.get(name);
      if (!clip) continue;
      const a = this.mixer.clipAction(withoutFingers(clip));
      a.play();
      a.setEffectiveWeight(name === 'Idle_Loop' ? 1 : 0);
      this.actions.set(name, a);
    }
    this.pose.set(READY_POSE);
    this.addPaddle(fig);
    this.findFace();
  }

  /** A paddle in the right hand, built in the bind pose so it sits in the grip. */
  private addPaddle(fig: Figure): void {
    const hand = this.bone('hand_r');
    const mid = this.bone('middle_01_r');
    const thumb = this.bone('thumb_01_r');
    if (!hand || !mid || !thumb) return;
    fig.model.updateMatrixWorld(true);
    const h = hand.getWorldPosition(new THREE.Vector3());
    const fingers = mid.getWorldPosition(new THREE.Vector3()).sub(h).normalize();
    const toThumb = thumb.getWorldPosition(new THREE.Vector3()).sub(h).normalize();
    // Handshake grip: the paddle sticks out past the thumb side, its face parallel to the palm.
    const palm = new THREE.Vector3().crossVectors(fingers, toThumb).normalize();
    const axis = fingers.clone().addScaledVector(toThumb, 0.8).normalize();
    const side = new THREE.Vector3().crossVectors(axis, palm).normalize();
    const basis = new THREE.Matrix4().makeBasis(
      side,
      axis,
      new THREE.Vector3().crossVectors(side, axis),
    );
    const world = basis.setPosition(h.clone().addScaledVector(fingers, 0.06));

    // The hand closes around the middle of the handle; the butt cap sits just below the fist.
    const group = buildPaddle();
    group.position.y = -0.065;
    const paddle = new THREE.Group().add(group);
    paddle.matrixAutoUpdate = false;
    paddle.matrix.copy(hand.matrixWorld.clone().invert().multiply(world));
    hand.add(paddle);
    this.paddle = paddle;
    paddle.matrix.decompose(_a, this.grip, _b);
    this.gripFace.set(0, -0.065 + PADDLE.handleLength / 2 + PADDLE.length / 2, 0);
    this.gripFace.applyMatrix4(paddle.matrix);
    const floor = group.clone();
    floor.rotation.set(-Math.PI / 2, 0, 0.7);
    floor.position.set(0.62, 0.02, -0.15);
    floor.visible = false;
    this.root.add(floor);
    this.dropped = floor;
  }

  private findFace(): void {
    const head = this.bone('Head');
    if (!head) return;
    this.root.updateMatrixWorld(true);
    const h = head.getWorldPosition(new THREE.Vector3());
    const k = this.fig.build ? this.fig.build.scale * this.fig.build.head : 1;
    // The figure faces -z here.
    const at = (x: number, y: number, z: number) =>
      head.worldToLocal(new THREE.Vector3(h.x + x * k, h.y + y * k, h.z - z * k));
    this.face = {
      eyes: at(0, 0.1, 0.12),
      cheeks: { l: at(-0.06, 0, 0.17), r: at(0.06, 0, 0.17) },
    };
  }

  setFinale(pose: FinalePose | null): void {
    this.finale = pose;
  }

  /** The parts to draw, for a Squad. */
  get skinned(): readonly THREE.SkinnedMesh[] {
    return this.fig.meshes;
  }
  get solid(): SquadMember['solid'] {
    const out: { mesh: THREE.Mesh; joint: THREE.Object3D | (() => THREE.Object3D) }[] = [];
    const head = this.bone('Head');
    for (const name of HEADWEAR)
      head?.getObjectByName(name)?.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) out.push({ mesh: o as THREE.Mesh, joint: head });
      });
    const held = this.paddle && meshIn(this.paddle);
    const dropped = this.dropped && meshIn(this.dropped);
    if (held && dropped)
      out.push({ mesh: held, joint: () => (this.dropped!.visible ? dropped : held) });
    return out;
  }

  eyes(): THREE.Vector3 {
    const head = this.bone('Head');
    if (!head || !this.face) return this.root.position.clone().setY(1.6);
    head.updateWorldMatrix(true, false);
    return head.localToWorld(this.face.eyes.clone());
  }

  /** The middle of the paddle's face, in the world. */
  paddleFace(out: THREE.Vector3): THREE.Vector3 {
    const hand = this.bone('hand_r');
    return hand ? hand.localToWorld(out.copy(this.gripFace)) : out.copy(this.root.position);
  }

  /** Losing the match: down on the ground, knees up, hands over the face, shoulders heaving. */
  private grieve(f: FinalePose, k: number): void {
    const lying = f.mood === 'lie';
    const pelvis = this.bone('pelvis');
    if (!pelvis) return;
    // Sitting, the hips come down to the ground; on their back, the hips' depth is their height.
    const hips = this.root.worldToLocal(this.rig.at(pelvis, new THREE.Vector3()));
    this.tilt.rotation.x = lying ? (Math.PI / 2) * k : 0;
    this.tilt.position.y = (lying ? 0.15 + hips.z : 0.13 - hips.y) * k;
    this.rig.moved(this.tilt);

    const sob = Math.sin(f.t * 11) * (0.6 + 0.4 * Math.sin(f.t * 1.7));
    const right = this.dirWorld([1, 0, 0]);
    this.rig.turn(this.bone('spine_01'), right, (lying ? 0 : -0.3) * k);
    this.rig.turn(this.bone('spine_02'), right, ((lying ? -0.08 : -0.32) + sob * 0.05) * k);
    this.rig.turn(this.bone('Head'), right, ((lying ? -0.2 : -0.3) + sob * 0.05) * k);
    for (const [s, x] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      const leg = (from: string, to: string, dir: Dir) => {
        const a = this.bone(`${from}_${s}`);
        const b = this.bone(`${to}_${s}`);
        if (a && b) this.rig.aim(a, b, this.dirWorld(dir), k);
      };
      leg('thigh', 'calf', [x * 0.17, 0.64, 0.75]);
      leg('calf', 'foot', [x * 0.03, -0.74, 0.6]);
      leg('foot', 'ball', [x * 0.1, -0.25, 1]);
      if (!this.face) continue;
      const head = this.bone('Head')!;
      const wrist = head.localToWorld(this.face.cheeks[s].clone());
      this.reachArm(s, wrist, this.dirWorld(lying ? [x, 0.1, 0.8] : [x * 0.6, -1, 0.3]), k);
      const hand = this.bone(`hand_${s}`);
      const mid = this.bone(`middle_01_${s}`);
      if (hand && mid)
        this.rig.aim(
          hand,
          mid,
          this.dirWorld(lying ? [-x * 0.25, 0.05, -1] : [-x * 0.25, 1, 0.1]),
          k,
        );
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.fig.model);
    for (const m of this.fig.meshes) m.skeleton.dispose();
    for (const o of this.fig.owned) o.dispose();
  }

  setServe(serve: ServePose | null): void {
    this.serve = serve;
  }

  setStroke(stroke: Stroke | null): void {
    this.stroke = stroke;
  }

  celebrate(win: boolean, simT: number, style = 0): void {
    this.celebrateStart = simT;
    this.celebrateWin = win;
    this.celebrateStyle = style % CELEBRATE_STYLES;
  }

  /** Player-frame direction → world direction. */
  private dirWorld([x, y, z]: Dir): THREE.Vector3 {
    return new THREE.Vector3(x, y, -z).applyQuaternion(this.root.quaternion);
  }

  /** How far the shoulders are turned from the way the player faces (radians, + = to the left). */
  private chestYaw(): number {
    const l = this.bone('upperarm_l');
    const r = this.bone('upperarm_r');
    if (!l || !r) return 0;
    const across = this.rig
      .at(r, _b)
      .sub(this.rig.at(l, _a))
      .applyQuaternion(_q.copy(this.root.quaternion).invert());
    return Math.atan2(-across.z, across.x);
  }

  /** Bend an arm so its wrist is at a point, the elbow toward `pole`. */
  private reachArm(side: 'l' | 'r', wrist: THREE.Vector3, pole: THREE.Vector3, w: number): void {
    const upper = this.bone(`upperarm_${side}`);
    const fore = this.bone(`lowerarm_${side}`);
    const hand = this.bone(`hand_${side}`);
    if (upper && fore && hand) this.rig.reach(upper, fore, hand, wrist, pole, w);
  }

  /** Bend the left arm so the hand is just above a point (holding the ball from the top). */
  private reachLeft(to: Vec3, w: number): void {
    // The wrist sits behind and above the ball; the fingers close over it. Elbow out and down.
    const k = this.fig.build?.scale ?? 1; // a child's hand is smaller
    const wrist = new THREE.Vector3(to.x, to.y + 0.13 * k, to.z).add(
      this.dirWorld([-0.05 * k, 0, -0.07 * k]),
    );
    this.reachArm('l', wrist, this.dirWorld([-0.6, -0.8, 0]), w);
    const hand = this.bone('hand_l');
    const mid = this.bone('middle_01_l');
    if (hand && mid) this.rig.aim(hand, mid, this.dirWorld([0.25, -0.7, 0.6]), w);
  }

  update(feet: Vec3, faceToward: Vec3, simT: number, reducedMotion = false): void {
    const dt = this.stepTo(feet, simT);
    const dx = faceToward.x - feet.x;
    const dz = faceToward.z - feet.z;
    if (dx * dx + dz * dz > 1e-4) this.root.rotation.y = Math.atan2(-dx, -dz);
    const end = this.finale;
    const settled = end ? ease(clamp(end.settled, 0, 1)) : 0;
    const grief = end && end.mood !== 'dance' ? settled : 0;
    // Dancers turn this way and that.
    if (end?.mood === 'dance') this.root.rotation.y += Math.sin(end.t * 0.9) * settled;
    this.tilt.position.set(0, 0, 0);
    this.tilt.rotation.set(0, 0, 0);
    if (this.paddle) this.paddle.visible = grief < 0.4;
    if (this.dropped) this.dropped.visible = grief >= 0.4;

    const gait = this.gait();
    // How far through its reaction to the last point (outside 0..1: not reacting).
    const c = (simT - this.celebrateStart) / CELEBRATE_TIME;
    const reacting = c >= 0 && c <= 1;
    const cheering = this.celebrateWin && reacting && gait.speed < 1;
    let dance = end?.mood === 'dance' ? settled : 0;
    if (!end && cheering && this.celebrateStyle === 0 && !reducedMotion)
      dance = Math.sin(Math.min(1, c * 4) * Math.PI * 0.5) * (c > 0.8 ? (1 - c) / 0.2 : 1);
    const armsUp = !end && cheering && this.celebrateStyle !== 0 ? Math.sin(c * Math.PI) : 0;

    this.playClips(dt, gait, dance, grief);
    if (end && grief > 0) {
      this.grieve(end, grief);
      return;
    }
    this.shuffle(dt, gait);
    this.stoop();
    if (!end && !this.celebrateWin && reacting) this.sulk(c, reducedMotion);
    // Both arms up; for a fist pump only the paddle arm, below.
    if (armsUp > 0 && this.celebrateStyle === 2)
      this.raiseArm('l', [-0.35, 1, 0.1], [-0.2, 1, 0], armsUp);
    if (end && dance > 0) this.pumpArms(end.t, dance);

    // Serving: the free hand holds the ball out over the paddle, then lets go.
    const hold = holdWeight(this.serve);
    if (hold > 0) {
      this.rig.turn(this.bone('spine_03'), UP, -0.3 * hold); // bring the left shoulder forward
      this.reachLeft(this.serve!.hold, hold);
    }

    // The paddle: ready in front, or a stroke.
    this.easePose(simT, feet, reducedMotion);
    if (dance > 0.5) return;
    const busy = this.stroke ? 1 : 0;
    this.poseBody(hold);
    const free = Math.max(busy, 1 - gait.moving) * (1 - armsUp) * (1 - hold);
    this.poseArms(Math.max(busy, 1 - 0.5 * gait.sprint), free);
    if (armsUp > 0) {
      // Twice, unless motion is reduced.
      const pump = reducedMotion ? 1 : 0.75 + 0.25 * Math.abs(Math.cos(c * Math.PI * 3));
      this.raiseArm('r', [0.3, 1, 0.1], [0.15, pump, 0.1], armsUp);
    }
  }

  /** Move to where the feet are now, keeping track of the speed. Returns the seconds gone by. */
  private stepTo(feet: Vec3, simT: number): number {
    let dt = simT - this.lastT;
    if (dt < 0 || dt > 0.5) dt = 0; // a new match, or a long pause
    if (this.lastFeet && dt > 1e-4) {
      const v = new THREE.Vector3(
        feet.x - this.lastFeet.x,
        0,
        feet.z - this.lastFeet.z,
      ).divideScalar(dt);
      this.vel.lerp(v, Math.min(1, dt * 10));
    }
    this.lastFeet = { ...feet };
    this.lastT = simT;
    this.root.position.set(feet.x, 0, feet.z);
    return dt;
  }

  /** How they're moving, in their own frame: forward is toward the ball. */
  private gait(): Gait {
    const inv = this.root.quaternion.clone().invert();
    const local = this.vel.clone().applyQuaternion(inv);
    const fwd = -local.z;
    const side = local.x;
    const speed = Math.hypot(fwd, side);
    return {
      fwd,
      side,
      speed,
      backwards: fwd < -0.3 * speed,
      moving: clamp((speed - 0.2) / 0.4, 0, 1),
      sprint: clamp((speed - JOG_SPEED) / (SPRINT_SPEED - JOG_SPEED), 0, 1),
    };
  }

  /** The clips under everything else: idle (with a little crouch), walk, jog, sprint and dance. */
  private playClips(dt: number, gait: Gait, dance: number, grief: number): void {
    const { speed, moving, sprint, backwards } = gait;
    const jogMix = clamp((speed - 1.3) / 1.0, 0, 1);
    const set = (n: string, w: number) => this.actions.get(n)?.setEffectiveWeight(w);
    const still = (1 - moving) * (1 - dance);
    const walking = this.actions.has('Walk_Loop') ? 1 - jogMix : 0;
    set('Idle_Loop', still * (0.6 + 0.4 * grief));
    set('Crouch_Idle_Loop', still * 0.4 * (1 - grief));
    set('Walk_Loop', moving * walking * (1 - dance));
    set('Jog_Fwd_Loop', moving * (1 - walking) * (1 - sprint) * (1 - dance));
    set('Sprint_Loop', moving * (1 - walking) * sprint * (1 - dance));
    set('Dance_Loop', dance);
    // Backpedal: the walk and jog run backwards when moving away from the ball.
    const way = backwards ? -1 : 1;
    const pace = (n: string, rate: number) => {
      const action = this.actions.get(n);
      if (action) action.timeScale = rate;
    };
    pace('Walk_Loop', way * clamp(speed / WALK_SPEED, 0.5, 1.4));
    pace('Jog_Fwd_Loop', way * clamp(speed / JOG_SPEED, 0.55, 1.4));
    pace('Sprint_Loop', clamp(speed / SPRINT_SPEED, 0.7, 1.3));
    // Undo last frame's turns first: the mixer only writes a bone when its clip value changes, so
    // on a bone the clip holds still the turns below would pile up (a slowly spinning torso).
    for (const [b, q] of this.clipPose) b.quaternion.copy(q);
    this.mixer.update(dt);
    for (const [b, q] of this.clipPose) q.copy(b.quaternion);
    this.rig.reset();
  }

  /** Moving sideways: the hips turn toward the direction of travel, the chest stays on the ball. */
  private shuffle(dt: number, { fwd, side, speed, backwards, moving }: Gait): void {
    const run = clamp((speed - 0.25) / (JOG_SPEED - 0.25), 0, 1);
    const along = backwards ? -fwd : fwd;
    const wantYaw =
      speed > 0.4 ? clamp(Math.atan2(-side, Math.max(along, 0.15)), -1.1, 1.1) * run : 0;
    this.hipYaw += (wantYaw - this.hipYaw) * Math.min(1, dt * 10);
    this.rig.turn(this.bone('pelvis'), UP, this.hipYaw);
    this.rig.turn(this.bone('spine_01'), UP, -this.hipYaw * 0.6);
    this.rig.turn(this.bone('spine_02'), UP, -this.hipYaw * 0.4);
    // The jog swings the shoulders from side to side: steady them while stepping sideways, and
    // more so with a ball held out to serve.
    const steady = moving * (this.serve ? 0.85 : speed > 0.1 ? 0.6 * Math.abs(side / speed) : 0);
    if (steady > 0) this.rig.turn(this.bone('spine_03'), UP, -this.chestYaw() * steady);
  }

  /** An older player's bent back, with the head still up. */
  private stoop(): void {
    const stoop = this.fig.build?.stoop ?? 0;
    if (!stoop) return;
    const across = this.dirWorld([1, 0, 0]);
    this.rig.turn(this.bone('spine_01'), across, -0.3 * stoop);
    this.rig.turn(this.bone('spine_02'), across, -0.3 * stoop);
    this.rig.turn(this.bone('spine_03'), across, -0.35 * stoop);
    this.rig.turn(this.bone('Head'), across, 0.75 * stoop);
  }

  /** After losing a point: a slump, a shake of the head, or a look up at the sky. */
  private sulk(c: number, reducedMotion: boolean): void {
    const k = Math.sin(c * Math.PI);
    const right = this.dirWorld([1, 0, 0]);
    if (this.celebrateStyle === 0) {
      this.rig.turn(this.bone('spine_02'), right, -0.35 * k);
      this.rig.turn(this.bone('Head'), right, -0.45 * k);
    } else if (this.celebrateStyle === 1) {
      this.rig.turn(this.bone('spine_02'), right, -0.15 * k);
      const shake = reducedMotion ? 0 : Math.sin(c * Math.PI * 6) * 0.4 * k;
      this.rig.turn(this.bone('Head'), UP, shake);
    } else {
      this.rig.turn(this.bone('spine_02'), right, 0.12 * k);
      this.rig.turn(this.bone('Head'), right, 0.4 * k);
    }
  }

  /** Winning the match: every few seconds the dance breaks into both arms pumping overhead. */
  private pumpArms(t: number, dance: number): void {
    const wave = Math.sin(t * 0.8 + 0.6);
    const up = dance * ease(clamp((wave - 0.15) / 0.35, 0, 1));
    const beat = Math.abs(Math.sin(t * 6.5));
    if (up > 0)
      for (const [s, x] of [
        ['l', -1],
        ['r', 1],
      ] as const)
        this.raiseArm(s, [x * 0.45, 0.7 + 0.5 * beat, 0.15], [x * (0.5 - 0.45 * beat), 1, 0.1], up);
    this.tilt.position.y = 0.09 * up * beat;
  }

  /** Point the upper arm and forearm these ways, in the player's own frame. */
  private raiseArm(side: 'l' | 'r', upperTo: Dir, foreTo: Dir, w: number): void {
    const upper = this.bone(`upperarm_${side}`);
    const fore = this.bone(`lowerarm_${side}`);
    const hand = this.bone(`hand_${side}`);
    if (!upper || !fore || !hand) return;
    this.rig.aim(upper, fore, this.dirWorld(upperTo), w);
    this.rig.aim(fore, hand, this.dirWorld(foreTo), w);
  }

  /** Work out the pose for now, easing over from the last one whenever something new starts. */
  private easePose(simT: number, feet: Vec3, reducedMotion: boolean): void {
    const { stroke } = this;
    const id = stroke ? stroke.id : this.serve ? -2 : -1;
    if (id !== this.showing) {
      if (this.showing !== null) this.easeStart = simT;
      this.showing = id;
      this.poseFrom.set(this.pose);
      this.easeTime = stroke ? 0.2 : 0.32;
    }
    let to: Float64Array = this.serve ? SERVE_READY_POSE : READY_POSE;
    let x = clamp((simT - this.easeStart) / this.easeTime, 0, 1);
    if (simT < this.easeStart) x = 1; // a new match
    if (stroke) {
      let at: Dir | null = null;
      if (stroke.at) {
        // From the feet, in the player's own frame and an adult's size.
        const k = this.size();
        const v = _a.set(stroke.at.x - feet.x, stroke.at.y, stroke.at.z - feet.z);
        v.applyQuaternion(_q.copy(this.root.quaternion).invert()).divide(this.root.scale);
        at = [v.x / k, v.y / k, -v.z / k];
      }
      to = strokePose(stroke, at, this.poseTo);
      if (reducedMotion) to[P.rise] = 0;
      // Whatever it's easing from, it's there by the time the ball is.
      if (stroke.tau > READY_TAU) x = Math.max(x, clamp(1 - (stroke.tau + 0.02) / READY_TAU, 0, 1));
    }
    const w = ease(x);
    for (let i = 0; i < to.length; i++) {
      const from = this.poseFrom[i]!;
      this.pose[i] = from + (to[i]! - from) * w;
    }
  }

  /** This figure's size next to an adult's (its root's own scale is on top of this). */
  private size(): number {
    return this.fig.build?.scale ?? 1;
  }

  /** Hips, back and knees, with the feet staying where the clip put them, or stepping to the ball. */
  private poseBody(serving: number): void {
    const p = this.pose;
    const k = this.size();
    const crouch = p[P.crouch]!;
    const rise = p[P.rise]!;
    const hips = p[P.hips]!;
    const moved = Math.abs(hips) + crouch + rise + Math.abs(p[P.shiftX]!) + Math.abs(p[P.shiftZ]!);
    const legs = moved > 0.002;
    if (legs)
      for (const s of this.stance) {
        const foot = this.bone(`foot_${s.side}`);
        if (!foot) continue;
        this.rig.at(foot, s.at);
        this.rig.turned(foot, s.turn);
      }
    this.tilt.position.set(p[P.shiftX]! * k, (rise - crouch) * k, -p[P.shiftZ]! * k);
    this.rig.moved(this.tilt);
    this.rig.turn(this.bone('pelvis'), UP, hips);
    // The shoulders turn further than the hips, shared along the back.
    const twist = (p[P.chest]! - hips) / 3;
    for (const n of BACK) this.rig.turn(this.bone(n), UP, twist);
    const lean = Math.hypot(p[P.leanSide]!, p[P.leanFwd]!);
    if (lean > 1e-3) {
      const axis = this.dirWorld([-p[P.leanFwd]!, 0, p[P.leanSide]!]).normalize();
      for (const n of BACK) this.rig.turn(this.bone(n), axis, lean / 3);
      this.rig.turn(this.bone('neck_01'), axis, -lean * 0.6);
    }
    // Eyes on the ball.
    this.rig.turn(this.bone('neck_01'), UP, -p[P.chest]! * 0.4 * (1 - serving));
    this.rig.turn(this.bone('Head'), UP, -p[P.chest]! * 0.45 * (1 - serving));
    if (!legs) return;
    const [sx, sz] = [p[P.shiftX]!, p[P.shiftZ]!];
    for (const s of this.stance) {
      const foot = this.bone(`foot_${s.side}`);
      const thigh = this.bone(`thigh_${s.side}`);
      const calf = this.bone(`calf_${s.side}`);
      if (!foot || !thigh || !calf) continue;
      // The foot on the ball's side steps out; the other stays behind.
      const step = (s.side === 'r') === sx > 0 ? 1.15 : 0.15;
      _foot.set(sx * step * k, rise * k, -sz * step * k);
      _foot.multiply(this.root.scale).applyQuaternion(this.root.quaternion).add(s.at);
      this.rig.reach(
        thigh,
        calf,
        foot,
        _foot,
        this.dirWorld([s.side === 'r' ? 0.25 : -0.25, 0, 1]),
        1,
      );
      this.rig.orient(foot, s.turn, 1);
    }
  }

  /** The paddle's face where the pose has it, and the other hand, as firmly as asked. */
  private poseArms(w: number, free: number): void {
    const p = this.pose;
    const k = this.size();
    const upper = this.bone('upperarm_r');
    const fore = this.bone('lowerarm_r');
    const hand = this.bone('hand_r');
    if (!upper || !fore || !hand) return;
    // Which way the hand must be turned for the paddle to point and face as it should.
    _axis.set(p[P.tip]!, p[P.tip + 1]!, -p[P.tip + 2]!).normalize();
    _b.set(p[P.palm]!, p[P.palm + 1]!, -p[P.palm + 2]!);
    _side.crossVectors(_axis, _b).normalize();
    _m.makeBasis(_side, _axis, _b.crossVectors(_side, _axis));
    _hw.setFromRotationMatrix(_m).premultiply(this.root.quaternion);
    _hw.multiply(_hq.copy(this.grip).invert());
    // And so where the wrist goes.
    const wrist = _wrist.set(p[P.face]!, p[P.face + 1]!, -p[P.face + 2]!).multiplyScalar(k);
    this.root.localToWorld(wrist);
    this.rig.at(hand, _a);
    const scale = _side.setFromMatrixColumn(hand.matrixWorld, 0).length();
    wrist.sub(_b.copy(this.gripFace).multiplyScalar(scale).applyQuaternion(_hw));
    this.rig.reach(
      upper,
      fore,
      hand,
      wrist,
      this.dirWorld([p[P.elbow]!, p[P.elbow + 1]!, p[P.elbow + 2]!]),
      w,
    );
    // Half the turn of the wrist happens along the forearm, as in a real arm.
    const along = this.rig.at(hand, _b).sub(this.rig.at(fore, _a)).normalize();
    _hq.copy(_hw).multiply(this.rig.turned(hand, _bq).invert());
    const turn = 2 * Math.atan2(_hq.x * along.x + _hq.y * along.y + _hq.z * along.z, _hq.w);
    const twist = turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    const share = 0.5 * clamp((Math.PI - Math.abs(twist)) / 0.8, 0, 1);
    this.rig.turn(fore, _axis.copy(along), twist * share * w);
    this.rig.orient(hand, _hw, w);

    const off = p[P.offWeight]! * free;
    if (off <= 0) return;
    const to = _wrist.set(p[P.off]!, p[P.off + 1]!, -p[P.off + 2]!).multiplyScalar(k);
    this.reachArm('l', this.root.localToWorld(to), this.dirWorld([-0.6, -0.8, -0.1]), off);
  }
}
