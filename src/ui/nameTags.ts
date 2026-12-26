import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';

const spot = new THREE.Vector3();
const across = new THREE.Vector3();

/** Each player's name beside them, in HTML over the picture. */
export class NameTags {
  private readonly box = document.createElement('div');
  private readonly tags: HTMLElement[] = [];

  constructor(host: HTMLElement) {
    this.box.id = 'names';
    host.append(this.box);
  }

  /** `players` null hides them all. Call once the camera is where it's going to be. */
  update(
    players: readonly { name: string; color: string; feet: Vec3 }[] | null,
    camera: THREE.Camera,
  ): void {
    if (this.box.hidden !== !players) this.box.hidden = !players;
    if (!players) return;
    while (this.tags.length < players.length) {
      const el = document.createElement('span');
      this.tags.push(el);
      this.box.append(el);
    }
    across.setFromMatrixColumn(camera.matrixWorld, 0);
    this.tags.forEach((el, i) => {
      const p = players[i];
      el.hidden = !p;
      if (!p) return;
      if (el.textContent !== p.name) el.textContent = p.name;
      el.style.borderColor = p.color;
      spot.set(p.feet.x, 1.45, p.feet.z).addScaledVector(across, 0.5).project(camera);
      if (spot.z > 1) el.hidden = true; // behind the camera
      const x = ((spot.x + 1) / 2) * window.innerWidth;
      const y = ((1 - spot.y) / 2) * window.innerHeight;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`;
    });
  }
}
