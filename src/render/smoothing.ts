/**
 * Draws the picture with smooth edges, cheaply: two samples a pixel, which can hardly be told from
 * the four a canvas gives itself, and on a laptop's graphics chip saves a good part of the frame.
 *
 * The canvas is made without smoothing. The scene is drawn to one side with two samples, then put
 * straight onto the canvas in a single copy. (three's own way copies it twice.)
 */
import * as THREE from 'three';

const SAMPLES = 2;

export class SmoothPicture {
  private target: THREE.WebGLRenderTarget | null = null;
  private frame: WebGLFramebuffer | null = null;
  private buffers: WebGLRenderbuffer[] = [];
  /** This browser won't copy our buffer to the canvas: draw straight there, unsmoothed. */
  private plain = false;
  private readonly size = new THREE.Vector2();
  private readonly gl: WebGL2RenderingContext;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    // The driver restarted: what we made is gone.
    renderer.domElement.addEventListener('webglcontextrestored', () => (this.target = null));
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const { renderer, gl } = this;
    if (this.plain) return renderer.render(scene, camera);
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size);
    const fresh = this.target?.width !== w || this.target.height !== h;
    if (fresh) this.make(w, h);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const { state } = renderer;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, this.frame);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // Done with: the chip needn't keep them.
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    // Asking waits for the graphics chip, so only when the size is new.
    if (fresh && gl.getError() === gl.INVALID_OPERATION) {
      this.plain = true;
      renderer.render(scene, camera);
    }
  }

  private make(w: number, h: number): void {
    const { renderer, gl } = this;
    this.target?.dispose();
    for (const b of this.buffers) gl.deleteRenderbuffer(b);
    if (this.frame) gl.deleteFramebuffer(this.frame);
    this.frame = gl.createFramebuffer();
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    this.buffers = (
      [
        [gl.RGBA8, gl.COLOR_ATTACHMENT0], // the same as the canvas, or it can't be copied
        [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ] as const
    ).map(([format, place]) => {
      const b = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, b);
      return b;
    });
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.target = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
    // Finished colours, as for the screen, rather than ones for more work later; into our own buffers.
    (this.target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget =
      true;
    (
      renderer as THREE.WebGLRenderer & {
        setRenderTargetFramebuffer(t: THREE.WebGLRenderTarget, f: WebGLFramebuffer | null): void;
      }
    ).setRenderTargetFramebuffer(this.target, this.frame);
  }
}
