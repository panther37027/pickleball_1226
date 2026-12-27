/** The stick and shot buttons on phones and tablets, drawn over the match. */
import { type Shot, type TouchInput, SHOTS } from '../input/touch';
import { h } from './dom';

const LABELS: Readonly<Record<Shot, string>> = { dink: 'Dink', drive: 'Drive', lob: 'Lob' };

export class TouchControls {
  readonly root: HTMLElement;
  private readonly base = h('div', { class: 'stick', hidden: true });
  private readonly knob = h('div', { class: 'knob' });

  constructor(
    host: HTMLElement,
    private readonly input: TouchInput,
  ) {
    this.base.append(this.knob);
    const zone = h('div', { class: 'stick-zone' }, h('div', { class: 'stick-hint' }, 'Move'));
    zone.addEventListener('pointerdown', (e) => {
      if (!input.down(e.pointerId, e.clientX, e.clientY)) return;
      hold(zone, e);
      this.draw();
    });
    zone.addEventListener('pointermove', (e) => {
      input.move(e.pointerId, e.clientX, e.clientY);
      this.draw();
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      zone.addEventListener(end, (e) => {
        input.up(e.pointerId);
        this.draw();
      });
    this.root = h(
      'div',
      { id: 'touch', hidden: true },
      zone,
      this.base,
      h('div', { class: 'shots' }, ...SHOTS.map((s) => this.shotButton(s))),
    );
    // No magnifying glass, text selection or page movement from a long or double press.
    this.root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    host.append(this.root);
  }

  /** The press counts as the finger lands: waiting for a click would be late for the ball. */
  private shotButton(shot: Shot): HTMLElement {
    const b = h('button', { type: 'button', class: `shot ${shot}` }, LABELS[shot]);
    b.addEventListener('pointerdown', (e) => {
      this.input.press(shot);
      b.classList.add('down');
      hold(b, e);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      b.addEventListener(end, () => b.classList.remove('down'));
    // A click with no finger behind it: a screen reader or a keyboard.
    b.addEventListener('click', (e) => {
      if (e.detail === 0) this.input.press(shot);
    });
    return b;
  }

  /** Shown only while there's someone to use them. */
  setVisible(on: boolean): void {
    if (this.root.hidden !== on) return;
    this.root.hidden = !on;
    this.input.reset();
    this.draw();
  }

  /** Everything let go. */
  release(): void {
    this.input.reset();
    this.draw();
  }

  private draw(): void {
    const s = this.input.shown;
    this.base.hidden = !s;
    this.root.classList.toggle('steering', s !== null);
    if (!s) return;
    this.base.style.transform = `translate(${s.x0}px, ${s.y0}px)`;
    this.knob.style.transform = `translate(${s.x - s.x0}px, ${s.y - s.y0}px)`;
  }
}

/** Keep getting a finger's moves after it slides off. */
function hold(el: Element, e: PointerEvent): void {
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    // Already lifted.
  }
}
