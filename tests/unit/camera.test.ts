import { describe, expect, it } from 'vitest';
import { CAMERA_MODES, cameraTarget, smoothPose, smoothToward } from '../../src/render/cameraMath';
import { HALF_LENGTH, HALF_WIDTH } from '../../src/sim/court';
import { vec } from '../../src/sim/vec';

describe('camera', () => {
  it('RND-01 smoothing is frame-rate independent and converges', () => {
    const oneStep = smoothToward(0, 10, 0.1, 4);
    const twoSteps = smoothToward(smoothToward(0, 10, 0.05, 4), 10, 0.05, 4);
    expect(twoSteps).toBeCloseTo(oneStep, 10);
    let v = 0;
    for (let i = 0; i < 300; i++) v = smoothToward(v, 10, 1 / 60, 4);
    expect(v).toBeCloseTo(10, 3);
  });

  it('RND-02 chase camera stays behind the near baseline, follows the player and looks toward the far side', () => {
    for (const x of [-HALF_WIDTH, 0, HALF_WIDTH]) {
      for (const z of [0.5, 3, HALF_LENGTH, HALF_LENGTH + 2]) {
        const pose = cameraTarget('chase', { focus: vec(x, 0, z), ball: vec(0, 1, 0) });
        expect(pose.pos.z).toBeGreaterThan(HALF_LENGTH + 3);
        expect(pose.pos.y).toBeGreaterThan(2);
        expect(pose.look.z).toBeLessThan(0);
        expect(Math.abs(pose.pos.x)).toBeLessThanOrEqual(2.5);
      }
    }
    const left = cameraTarget('chase', { focus: vec(-2, 0, 6), ball: vec(0, 1, 0) });
    const right = cameraTarget('chase', { focus: vec(2, 0, 6), ball: vec(0, 1, 0) });
    expect(left.pos.x).toBeLessThan(right.pos.x);
  });

  it('RND-03 broadcast camera sits off the sideline, looking at the middle of the court', () => {
    for (const bz of [-6, 0, 6]) {
      const pose = cameraTarget('broadcast', { focus: vec(0, 0, 6), ball: vec(0, 1, bz) });
      expect(pose.pos.x).toBeGreaterThan(HALF_WIDTH + 5);
      expect(Math.abs(pose.look.x)).toBeLessThan(0.01);
      expect(Math.abs(pose.look.z)).toBeLessThan(2);
    }
  });

  it('RND-04 every mode gives a finite pose and smoothing a pose stays finite', () => {
    for (const mode of CAMERA_MODES) {
      const t = cameraTarget(mode, { focus: vec(1, 0, 5), ball: vec(0, 2, -3) });
      const p = smoothPose(
        t,
        cameraTarget(mode, { focus: vec(-1, 0, 6), ball: vec(1, 1, 3) }),
        1 / 60,
      );
      for (const v of [t.pos, t.look, p.pos, p.look]) {
        expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
      }
      expect(p.fov).toBeGreaterThan(15);
      expect(p.fov).toBeLessThan(80);
    }
  });
});
