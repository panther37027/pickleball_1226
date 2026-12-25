/**
 * Fallback low-poly player built from simple shapes, with procedural animation:
 * run cycle, ready stance, forehand / backhand / overhead swings, serve, and
 * celebrate / slump after points. Built in code: no model files to download or license.
 *
 * The model faces -z. Joint rotations: +x swings a limb forward, +z moves the right
 * arm outward (toward +x).
 */
import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';
import { buildPaddle } from './paddle';
import { CPU_SKINS, SKINS } from './skin';

export interface Look {
  shirt: number;
  shorts: number;
  skin: number;
  hair: number;
  shoes: number;
  /** 0 = short hair, 1 = ponytail, 2 = cap */
  style: 0 | 1 | 2;
}

export const SKIN_TONES = SKINS.slice(0, CPU_SKINS).map((s) => s.color);
export const HAIR_COLORS = [0x2b1b0e, 0x6b4423, 0xd9b45a, 0x111111];

const SWING_TIME = 0.32;
const CELEBRATE_TIME = 1.1;

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function mat(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true });
}

function limb(
  radiusTop: number,
  radiusBottom: number,
  length: number,
  m: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, length, 6), m);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  return mesh;
}

type SwingKind = 'forehand' | 'backhand' | 'overhead' | 'serve';

/** The serve, for the figure that's serving: where the ball is held, and how long ago it was let go. */
export interface ServePose {
  hold: Vec3;
  /** Seconds since the ball was dropped; null while it's in the hand. */
  dropped: number | null;
}

/** How firmly the free hand stays at the hold point: 1 holding, easing to 0 after the drop. */
export function holdWeight(serve: ServePose | null): number {
  if (!serve) return 0;
  return serve.dropped === null ? 1 : 1 - ease(Math.min(1, Math.max(0, serve.dropped / 0.3)));
}

/** At the end of a match: winners dance, losers sit or lie down and cry. */
export type FinaleMood = 'dance' | 'sit' | 'lie';
export interface FinalePose {
  mood: FinaleMood;
  /** 0 = still walking up, 1 = fully in the pose. */
  settled: number;
  /** Seconds, for the movement. */
  t: number;
}

/** What the game needs from a player's 3D figure: this built-in one, or ModelCharacter. */
export interface PlayerView {
  readonly root: THREE.Object3D;
  update(
    feet: Vec3,
    faceToward: Vec3,
    simT: number,
    swingStart: number,
    ball: Vec3,
    reducedMotion?: boolean,
  ): void;
  /** React to the end of a point; `style` picks one of CELEBRATE_STYLES reactions. */
  celebrate(win: boolean, simT: number, style?: number): void;
  /** Set before each update: how this player is serving, or null when they aren't. */
  setServe(serve: ServePose | null): void;
  /** Set before each update: the end-of-match pose, or null during play. */
  setFinale(pose: FinalePose | null): void;
  /** Where the eyes are, in the world (for tears). */
  eyes(): THREE.Vector3;
  /** Set after each update: where it's seen from, so what's out of sight can be left out. */
  seenFrom?(camera: THREE.Vector3): void;
  dispose(): void;
}

/** The built-in figure: used when the character models haven't loaded (or in unit tests). */
export class Character implements PlayerView {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private shoulderR = new THREE.Group();
  private shoulderL = new THREE.Group();
  private elbowR = new THREE.Group();
  private elbowL = new THREE.Group();
  private hipR = new THREE.Group();
  private hipL = new THREE.Group();
  private kneeR = new THREE.Group();
  private kneeL = new THREE.Group();

  private lastFeet: Vec3 | null = null;
  private lastT = 0;
  private speed = 0;
  private phase = 0;
  private lastSwingStart = -Infinity;
  private swingStart = -Infinity;
  private swingKind: SwingKind = 'forehand';
  private celebrateStart = -Infinity;
  private celebrateWin = true;
  private celebrateStyle = 0;
  private serve: ServePose | null = null;
  private finale: FinalePose | null = null;

  constructor(look: Look) {
    const shirt = mat(look.shirt);
    const shorts = mat(look.shorts);
    const skin = mat(look.skin);
    const hair = mat(look.hair);
    const shoes = mat(look.shoes);

    // Hips at waist height; everything hangs off them.
    this.body.position.y = 0.95;
    this.root.add(this.body);

    // Legs
    for (const [hip, knee, x] of [
      [this.hipR, this.kneeR, 0.1],
      [this.hipL, this.kneeL, -0.1],
    ] as const) {
      hip.position.set(x, 0, 0);
      hip.add(limb(0.075, 0.065, 0.44, shorts));
      knee.position.y = -0.44;
      knee.add(limb(0.06, 0.05, 0.45, skin));
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.24), shoes);
      shoe.position.set(0, -0.47, -0.05);
      shoe.castShadow = true;
      knee.add(shoe);
      hip.add(knee);
      this.body.add(hip);
    }

    // Torso (twists for swings)
    this.body.add(this.torso);
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.56, 7), shirt);
    chest.position.y = 0.3;
    chest.castShadow = true;
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.17, 0.14, 7), shorts);
    waist.position.y = -0.02;
    this.torso.add(chest, waist);

    // Head
    this.head.position.y = 0.72;
    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), skin);
    skull.castShadow = true;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 6), skin);
    neck.position.y = -0.13;
    this.head.add(skull, neck);
    if (look.style === 2) {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.135, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2),
        shirt,
      );
      cap.position.y = 0.02;
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.14), shirt);
      brim.position.set(0, 0.03, -0.15);
      this.head.add(cap, brim);
    } else {
      const top = new THREE.Mesh(
        new THREE.SphereGeometry(0.138, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2.2),
        hair,
      );
      top.position.set(0, 0.015, 0.01);
      this.head.add(top);
      if (look.style === 1) {
        const tail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.2, 5), hair);
        tail.position.set(0, -0.02, 0.15);
        tail.rotation.x = 2.6;
        this.head.add(tail);
      }
    }
    this.torso.add(this.head);

    // Arms
    for (const [shoulder, elbow, x] of [
      [this.shoulderR, this.elbowR, 0.25],
      [this.shoulderL, this.elbowL, -0.25],
    ] as const) {
      shoulder.position.set(x, 0.52, 0);
      const sleeve = limb(0.06, 0.05, 0.14, shirt);
      const upper = limb(0.048, 0.042, 0.28, skin);
      shoulder.add(sleeve, upper);
      elbow.position.y = -0.28;
      elbow.add(limb(0.04, 0.035, 0.26, skin));
      const hand = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), skin);
      hand.position.y = -0.29;
      elbow.add(hand);
      shoulder.add(elbow);
      this.torso.add(shoulder);
    }

    // Paddle in the right hand, pointing down the forearm (edge guard in the team colour).
    const paddle = buildPaddle(0xf2f2f2, look.shirt).group;
    paddle.rotation.x = Math.PI;
    paddle.position.set(0, -0.27, 0);
    this.elbowR.add(paddle);
  }

  /** Free GPU memory when this player is removed. */
  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) mat.dispose();
    });
  }

  setServe(serve: ServePose | null): void {
    this.serve = serve;
  }

  setFinale(pose: FinalePose | null): void {
    this.finale = pose;
  }

  eyes(): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.head.localToWorld(new THREE.Vector3(0, 0.03, -0.14));
  }

  /** The end-of-match pose, blended over whatever the figure was doing. */
  private poseFinale(f: FinalePose): void {
    const k = ease(f.settled);
    const to = (g: THREE.Group, x: number, y = 0, z = 0) =>
      g.rotation.set(mix(g.rotation.x, x, k), mix(g.rotation.y, y, k), mix(g.rotation.z, z, k));
    if (f.mood === 'dance') {
      const beat = f.t * 7;
      this.root.rotation.y += Math.sin(f.t * 0.9) * 0.9 * k;
      this.body.position.y += Math.abs(Math.sin(beat)) * 0.12 * k;
      to(this.shoulderR, 2.7 + Math.sin(beat) * 0.3, 0, 0.35);
      to(this.shoulderL, 2.7 - Math.sin(beat) * 0.3, 0, -0.35);
      to(this.torso, -0.05, Math.sin(beat) * 0.25, 0);
      return;
    }
    const sob = Math.sin(f.t * 11) * 0.05;
    const lying = f.mood === 'lie';
    this.body.position.y = mix(this.body.position.y, lying ? 0.17 : 0.14, k);
    this.body.rotation.x = lying ? (Math.PI / 2) * k : 0;
    for (const hip of [this.hipR, this.hipL]) to(hip, lying ? 0.85 : 2.15);
    for (const knee of [this.kneeR, this.kneeL]) to(knee, lying ? -1.5 : -1.75);
    to(this.torso, lying ? sob : -0.35 + sob);
    to(this.head, lying ? 0 : -0.45);
    to(this.shoulderR, 1.5, 0, -0.25);
    to(this.shoulderL, 1.5, 0, 0.25);
    this.elbowR.rotation.x = mix(this.elbowR.rotation.x, 2, k);
    this.elbowL.rotation.x = mix(this.elbowL.rotation.x, 2, k);
  }

  /** React to a point: arms up for the winners, a slump for the losers. */
  celebrate(win: boolean, simT: number, style = 0): void {
    this.celebrateStart = simT;
    this.celebrateWin = win;
    this.celebrateStyle = style % 3;
  }

  /**
   * Pose for this frame. `swingStart` is when the latest swing began (sim clock);
   * `ball` decides forehand, backhand or overhead at the start of a swing.
   */
  update(
    feet: Vec3,
    faceToward: Vec3,
    simT: number,
    swingStart: number,
    ball: Vec3,
    reducedMotion = false,
  ): void {
    // Speed from how far the feet moved since the last frame.
    const dt = simT - this.lastT;
    if (this.lastFeet && dt > 1e-4 && dt < 0.5) {
      const v = Math.hypot(feet.x - this.lastFeet.x, feet.z - this.lastFeet.z) / dt;
      this.speed += (v - this.speed) * Math.min(1, dt * 12);
      this.phase += dt * (4 + this.speed * 2.2);
    }
    this.lastFeet = { ...feet };
    this.lastT = simT;

    this.root.position.set(feet.x, 0, feet.z);
    const dx = faceToward.x - feet.x;
    const dz = faceToward.z - feet.z;
    if (dx * dx + dz * dz > 1e-4) this.root.rotation.y = Math.atan2(-dx, -dz);
    this.root.updateMatrixWorld();

    if (swingStart !== this.lastSwingStart) {
      this.lastSwingStart = swingStart;
      this.swingStart = swingStart;
      const local = this.root.worldToLocal(new THREE.Vector3(ball.x, ball.y, ball.z));
      this.swingKind = this.serve
        ? 'serve'
        : ball.y > 1.8
          ? 'overhead'
          : local.x >= -0.1
            ? 'forehand'
            : 'backhand';
    }

    // --- Legs: run cycle blended with a ready crouch ---
    const run = Math.min(1, this.speed / 3.5);
    const s = Math.sin(this.phase);
    const crouch = 0.25 * (1 - run);
    this.hipR.rotation.x = s * 0.75 * run + crouch;
    this.hipL.rotation.x = -s * 0.75 * run + crouch;
    this.kneeR.rotation.x = -Math.max(0, -Math.sin(this.phase + 0.6)) * 1.1 * run - crouch * 1.8;
    this.kneeL.rotation.x = -Math.max(0, Math.sin(this.phase + 0.6)) * 1.1 * run - crouch * 1.8;
    const bob = reducedMotion ? 0 : Math.abs(Math.cos(this.phase)) * 0.04 * run;
    this.body.position.y = 0.95 - crouch * 0.28 + bob;
    this.torso.rotation.x = -0.08 - 0.12 * run - crouch * 0.4;
    this.torso.rotation.y = 0;
    this.head.rotation.x = 0;
    this.head.rotation.y = 0;

    // --- Arms: ready position, counter-swing when running ---
    this.shoulderL.rotation.set(0.45 - s * 0.6 * run, 0, -0.25);
    this.elbowL.rotation.x = 0.9;
    this.shoulderR.rotation.set(0.75 + s * 0.3 * run, 0, 0.3);
    this.elbowR.rotation.x = 0.9;

    // --- Serving: the left arm holds the ball out in front, the paddle waits low beneath it ---
    const hold = holdWeight(this.serve);
    if (hold > 0) {
      this.shoulderL.rotation.x = mix(this.shoulderL.rotation.x, 0.95, hold);
      this.shoulderL.rotation.z = mix(this.shoulderL.rotation.z, 0.45, hold);
      this.elbowL.rotation.x = mix(this.elbowL.rotation.x, 0.35, hold);
    }
    if (this.serve) {
      this.shoulderR.rotation.set(0.15, 0, 0.1);
      this.elbowR.rotation.x = 1.0;
    }

    // --- Swing ---
    const p = (simT - this.swingStart) / SWING_TIME;
    if (p >= 0 && p <= 1) {
      const e = ease(p);
      if (this.swingKind === 'forehand') {
        this.shoulderR.rotation.set(mix(-0.7, 1.4, e), mix(0.3, -0.5, e), mix(1.1, 0.5, e));
        this.elbowR.rotation.x = mix(0.4, 0.7, e);
        this.torso.rotation.y = mix(0.5, -0.5, e);
      } else if (this.swingKind === 'backhand') {
        this.shoulderR.rotation.set(mix(0.2, 1.3, e), mix(-0.6, 0.4, e), mix(-1.0, 0.6, e));
        this.elbowR.rotation.x = mix(1.2, 0.4, e);
        this.torso.rotation.y = mix(-0.6, 0.4, e);
      } else if (this.swingKind === 'serve') {
        this.shoulderR.rotation.set(mix(-0.8, 1.7, e), 0, mix(0.3, -0.2, e));
        this.elbowR.rotation.x = mix(0.2, 0.7, e);
      } else {
        this.shoulderR.rotation.set(mix(3.4, 0.9, e), 0, mix(0.4, 0.1, e));
        this.elbowR.rotation.x = mix(1.4, 0.2, e);
        this.torso.rotation.x -= mix(0.25, -0.3, e);
      }
    }

    // --- After a point ---
    const c = (simT - this.celebrateStart) / CELEBRATE_TIME;
    if (c >= 0 && c <= 1) {
      const k = Math.sin(c * Math.PI);
      const style = this.celebrateStyle;
      if (this.celebrateWin) {
        // 0: both arms up with a hop · 1: a fist pump · 2: both arms up, no hop
        this.shoulderR.rotation.set(mix(this.shoulderR.rotation.x, 2.9, k), 0, 0.3);
        this.elbowR.rotation.x =
          style === 1 && !reducedMotion ? 0.2 + 0.6 * Math.abs(Math.sin(c * Math.PI * 3)) : 0.2;
        if (style !== 1) {
          this.shoulderL.rotation.set(mix(this.shoulderL.rotation.x, 2.9, k), 0, -0.3);
          this.elbowL.rotation.x = 0.2;
        }
        if (style === 0 && !reducedMotion)
          this.body.position.y += Math.abs(Math.sin(c * Math.PI * 2)) * 0.18;
      } else if (style === 1) {
        // A shake of the head
        this.torso.rotation.x += 0.15 * k;
        this.head.rotation.y = reducedMotion ? 0 : Math.sin(c * Math.PI * 6) * 0.4 * k;
      } else if (style === 2) {
        // A look up at the sky
        this.torso.rotation.x -= 0.1 * k;
        this.head.rotation.x = -0.45 * k;
      } else {
        this.torso.rotation.x += 0.35 * k;
        this.head.rotation.x = 0.5 * k;
        this.shoulderL.rotation.set(0.1, 0, -0.1);
        this.shoulderR.rotation.set(0.2, 0, 0.15);
      }
    }

    this.body.rotation.x = 0;
    if (this.finale) this.poseFinale(this.finale);
  }
}
