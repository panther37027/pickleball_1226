import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BallView } from '../../src/render/ballView';
import { DEFAULT_PHYSICS } from '../../src/sim/physics';
import { vec } from '../../src/sim/vec';

describe('the ball on screen', () => {
  it('RND-08 bounce marks fade within half a second and never pile up', () => {
    const view = new BallView(DEFAULT_PHYSICS.ballRadius);
    const marks = () => {
      const out: THREE.Object3D[] = [];
      view.root.traverse((o) => {
        if (o.name === 'bounce-mark' && o.visible) out.push(o);
      });
      return out;
    };
    let parts = 0;
    view.root.traverse(() => parts++);
    // A long match: 400 bounces, on a page that has been open a while.
    let now = 5000;
    for (let i = 0; i < 400; i++) {
      view.bounceMark(1, 2, now);
      for (let f = 0; f < 8; f++) {
        view.update(vec(0, 1, 0), null, true, (now += 1 / 60));
        for (const m of marks()) {
          expect(m.scale.x).toBeGreaterThanOrEqual(1);
          expect(m.scale.x).toBeLessThanOrEqual(4);
        }
      }
      expect(marks().length).toBeGreaterThan(0);
      expect(marks().length).toBeLessThanOrEqual(4);
    }
    now += 0.5;
    view.update(vec(0, 1, 0), null, true, now);
    expect(marks()).toEqual([]);
    let after = 0;
    view.root.traverse(() => after++);
    expect(after).toBe(parts);
  });
});
