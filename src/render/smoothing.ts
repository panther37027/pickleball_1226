/**
 * Draws the picture with smooth edges, by an amount that can change from one frame to the next.
 *
 * A canvas can only be smoothed as it was when it was made: usually four samples a pixel, which on
 * a laptop's graphics chip is a third of the frame. So the canvas is made without, and the scene is
 * drawn to one side with as many samples as wanted, then copied over.
 */
import * as THREE from 'three';

/** Samples a pixel: 0 is no smoothing, straight to the canvas. */
export type Samples = 0 | 2;

export class SmoothPicture {
  samples: Samples = 2;
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly size = new THREE.Vector2();

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const { renderer, samples } = this;
    if (samples === 0) {
      this.drop();
      renderer.render(scene, camera);
      return;
    }
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size);
    if (this.target?.samples !== samples) this.drop();
    this.target ??= this.make(samples, w, h);
    this.target.setSize(w, h); // does nothing if it's that size already
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    // Same size and format, so a plain copy will do: no extra drawing.
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const from = renderer.properties.get(this.target) as { __webglFramebuffer: WebGLFramebuffer };
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, from.__webglFramebuffer);
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  private make(samples: number, w: number, h: number): THREE.WebGLRenderTarget {
    const target = new THREE.WebGLRenderTarget(w, h, {
      samples,
      colorSpace: THREE.SRGBColorSpace,
      internalFormat: 'RGBA8',
      generateMipmaps: false,
      resolveDepthBuffer: false,
    });
    // Finished colours, as for the screen, rather than ones for more work later.
    (target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    return target;
  }

  private drop(): void {
    this.target?.dispose();
    this.target = null;
  }
}
