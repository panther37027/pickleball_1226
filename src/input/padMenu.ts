import { classifyPad, menuButtons } from './devices';

export type PadMove = 'up' | 'down' | 'left' | 'right' | 'select' | 'back';

/**
 * Finds a way round the menus with any connected controller. Switch controllers confirm with A
 * (right button) and go back with B (bottom). Buttons are followed even while no menu is open, so
 * one held over from the match isn't taken as a new press.
 */
export class PadMenu {
  private held = new Set<string>();

  /** New presses since the last look, in order. */
  poll(pads: readonly (Gamepad | null)[]): PadMove[] {
    const moves: PadMove[] = [];
    for (const pad of pads) {
      if (!pad) continue;
      const { select, back } = menuButtons(classifyPad(pad.id));
      const pressed = (i: number) => Boolean(pad.buttons[i]?.pressed);
      const [x = 0, y = 0] = pad.axes;
      const now: Record<PadMove, boolean> = {
        up: pressed(12) || y < -0.6,
        down: pressed(13) || y > 0.6,
        left: pressed(14) || x < -0.6,
        right: pressed(15) || x > 0.6,
        select: pressed(select),
        back: pressed(back),
      };
      for (const move of Object.keys(now) as PadMove[]) {
        const key = `${pad.index}:${move}`;
        if (!now[move]) this.held.delete(key);
        else if (!this.held.has(key)) {
          this.held.add(key);
          moves.push(move);
        }
      }
    }
    return moves;
  }
}
