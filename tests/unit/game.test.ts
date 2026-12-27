import { describe, expect, it } from 'vitest';
import { AIController } from '../../src/sim/ai';
import { COURT, HALF_LENGTH, HALF_WIDTH } from '../../src/sim/court';
import {
  type Actions,
  Game,
  type GameEvent,
  IDEAL_CONTACT,
  NO_ACTIONS,
  SERVE_CONTACT_Y,
  SERVE_HOLD,
  aimFromMove,
  gradeFor,
  shotFor,
  SWITCH_REST,
} from '../../src/sim/game';
import { createRng } from '../../src/sim/rng';
import { rallyTarget } from '../../src/sim/shots';
import { isFiniteVec } from '../../src/sim/vec';

/** Run until the match is over (or a time limit), collecting every event and checking invariants each step. */
function play(game: Game, maxSeconds = 1500, drive?: (g: Game) => (Actions | undefined)[]) {
  const events: GameEvent[] = [];
  const steps = Math.round(maxSeconds * 120);
  for (let i = 0; i < steps && game.phase !== 'over'; i++) {
    game.step(drive ? drive(game) : []);
    events.push(...game.events);
    if (i % 30 === 0) {
      expect(isFiniteVec(game.ball.p) && isFiniteVec(game.ball.v)).toBe(true);
      for (const p of game.players) {
        const s = game.sideOf(p.id) === 'near' ? 1 : -1;
        // Never crosses the net, except to change ends (GAME-13 checks they go round it).
        if (game.phase !== 'switching') expect(p.pos.z * s).toBeGreaterThan(0);
        expect(Math.abs(p.pos.x)).toBeLessThanOrEqual(HALF_WIDTH + 2.5 + 1e-9);
        expect(Math.abs(p.pos.z)).toBeLessThanOrEqual(HALF_LENGTH + 3.5 + 1e-9);
      }
    }
  }
  const faults = events.flatMap((e) =>
    e.type === 'rule' && e.event.type === 'fault' ? [e.event.reason] : [],
  );
  return { events, faults };
}

describe('game', () => {
  it('GAME-01 a CPU-vs-CPU singles game plays to a legal finish', () => {
    const game = new Game({
      slots: [
        { kind: 'cpu', difficulty: 'medium' },
        { kind: 'cpu', difficulty: 'medium' },
      ],
      seed: 3,
    });
    const { faults } = play(game);
    expect(game.phase).toBe('over');
    const [a, b] = game.match.state.score;
    expect(Math.max(a, b)).toBeGreaterThanOrEqual(11);
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
    // The CPU follows the rules it can control.
    for (const r of ['twoBounceRule', 'kitchenVolley', 'hitTwice', 'wrongServer'])
      expect(faults).not.toContain(r);
  }, 60_000);

  it('GAME-02 the same seed plays the same game', () => {
    const run = () => {
      const g = new Game({
        slots: [
          { kind: 'cpu', difficulty: 'hard' },
          { kind: 'cpu', difficulty: 'easy' },
        ],
        seed: 9,
      });
      for (let i = 0; i < 120 * 60; i++) g.step();
      return [g.t, g.shotId, ...g.match.state.score, g.ball.p.x, g.ball.p.z];
    };
    expect(run()).toEqual(run());
  });

  it('GAME-03 a human serves by pressing a shot key', () => {
    const game = new Game({
      slots: [{ kind: 'human' }, { kind: 'cpu', difficulty: 'medium' }],
      seed: 1,
    });
    expect(game.waitingServer()).toBe(0);
    for (let i = 0; i < 60; i++) game.step();
    expect(game.phase).toBe('preServe'); // waits for the human
    game.step([{ ...NO_ACTIONS, drive: true }]);
    let struck = false;
    for (let i = 0; i < 60 && game.phase === 'preServe'; i++) {
      game.step();
      struck ||= game.events.some((e) => e.type === 'paddle' && e.shot === 'serveDeep');
    }
    expect(game.phase).toBe('inPlay');
    expect(struck).toBe(true);
  });

  it('GAME-11 the server holds the ball out in front; a shot button drops it onto the paddle', () => {
    const game = new Game({
      slots: [{ kind: 'human' }, { kind: 'cpu', difficulty: 'medium' }],
      seed: 1,
    });
    const me = game.players[0]!;
    // Held still, in front and above the paddle, for as long as the server likes.
    for (let i = 0; i < 240; i++) game.step();
    expect(game.dropTime).toBeNull();
    expect(game.ball.p.y).toBeCloseTo(SERVE_HOLD.up, 6);
    expect(game.ball.p.z).toBeLessThan(me.pos.z); // toward the net
    // One press: the ball falls straight down, faster and faster; the feet stay put.
    const at = { ...me.pos };
    const held = { ...game.ball.p };
    game.step([{ ...NO_ACTIONS, dink: true }]);
    let last = game.ball.p.y;
    let steps = 0;
    while (game.phase === 'preServe' && steps++ < 120) {
      const right = { ...NO_ACTIONS, move: { x: 1, z: 0 }, lob: steps === 5 };
      game.step([right]);
      if (game.phase !== 'preServe') break;
      expect(game.dropTime).not.toBeNull();
      expect(game.ball.p.y).toBeLessThanOrEqual(last);
      expect(game.ball.p.x).toBeCloseTo(held.x, 6);
      expect(me.pos).toEqual(at);
      last = game.ball.p.y;
    }
    expect(last).toBeGreaterThanOrEqual(SERVE_CONTACT_Y - 1e-9);
    expect(last).toBeLessThan(SERVE_CONTACT_Y + 0.05);
    expect(steps / 120).toBeGreaterThan(0.2);
    expect(steps / 120).toBeLessThan(0.35);
    // The first button counts, and the swing meets the ball at its ideal moment.
    expect(game.lastHit?.shot).toBe('serveSoft');
    expect(game.t - me.swingStart).toBeCloseTo(IDEAL_CONTACT, 1);
    expect(game.dropTime).toBeNull();
  });

  it('GAME-14 children hold the ball lower to serve and hit it lower, and are no likelier to miss', () => {
    /** One serve: the lowest the ball got before it was hit, and the fault, if any. */
    const serve = (
      k: number,
      seed: number,
      button: 'dink' | 'drive' | 'lob',
      x: number,
      z: number,
    ) => {
      const game = new Game({
        slots: [{ kind: 'human' }, { kind: 'cpu', difficulty: 'medium' }],
        seed,
      });
      game.setServeHeights([k, 1]);
      expect(game.ball.p.y).toBeCloseTo(SERVE_HOLD.up * k, 6); // straight away
      expect(game.serveReach(1)).toMatchObject({ up: SERVE_HOLD.up, contact: SERVE_CONTACT_Y });
      game.step([{ ...NO_ACTIONS, move: { x, z }, [button]: true }]);
      let lowest = Infinity;
      for (let i = 0; i < 480; i++) {
        if (game.phase === 'preServe') lowest = Math.min(lowest, game.ball.p.y);
        game.step();
        for (const e of game.events) {
          if (e.type === 'rule' && e.event.type === 'fault')
            return { lowest, fault: e.event.reason };
          if (e.type === 'bounce') return { lowest, fault: null };
        }
      }
      throw new Error('the serve never landed');
    };
    const faults = { adult: 0, child: 0 };
    for (const button of ['dink', 'drive', 'lob'] as const)
      for (let seed = 1; seed <= 12; seed++)
        for (const x of [-1, 0, 1])
          for (const z of [-1, 0, 1]) {
            const child = serve(0.6, seed, button, x, z);
            expect(child.lowest).toBeGreaterThanOrEqual(SERVE_CONTACT_Y * 0.6 - 1e-9);
            expect(child.lowest).toBeLessThan(SERVE_CONTACT_Y * 0.6 + 0.05);
            expect(child.fault).not.toBe('net');
            if (x === 0 && z >= 0) expect(child.fault, `${button} ${seed}`).toBeNull(); // not aimed at an edge
            if (child.fault) faults.child++;
            if (serve(1, seed, button, x, z).fault) faults.adult++;
          }
    expect(Math.abs(faults.child - faults.adult)).toBeLessThanOrEqual(4); // of 324 serves
  });

  it('GAME-12 before the serve the server and receiver move left and right, and nobody else moves', () => {
    const human = { kind: 'human' } as const;
    for (const slots of [
      [human, human],
      [human, human, human, human],
    ]) {
      const game = new Game({ slots, seed: 1 });
      const s = game.waitingServer()!;
      const r = game.waitingReceiver()!;
      const start = game.players.map((p) => ({ ...p.pos }));
      const run = (x: number) => {
        for (let i = 0; i < 360; i++)
          game.step(slots.map(() => ({ ...NO_ACTIONS, move: { x, z: x } })));
        return game.players.map((p) => p.pos.x);
      };
      const right = run(1);
      expect(game.ball.p.x).toBeCloseTo(game.serveHold(s).x, 6); // the ball goes with the server
      const left = run(-1);
      expect(right[s]! - left[s]!).toBeGreaterThan(2);
      expect(right[r]! - left[r]!).toBeGreaterThan(3);
      // The server stays behind their own service court (the right one, at 0-0).
      expect(Math.min(right[s]!, left[s]!)).toBeGreaterThan(0);
      expect(Math.max(right[s]!, left[s]!)).toBeLessThan(HALF_WIDTH);
      for (const p of game.players) {
        expect(p.pos.z).toBe(start[p.id]!.z); // sideways only
        if (p.id !== s && p.id !== r) expect(p.pos).toEqual(start[p.id]);
      }
    }
  });

  it('GAME-04 a human slot driven by actions plays a full game (same pipeline as the keyboard)', () => {
    const game = new Game({
      slots: [{ kind: 'human' }, { kind: 'cpu', difficulty: 'medium' }],
      seed: 4,
    });
    const pilot = new AIController(0, 'medium', createRng(77));
    const { events } = play(game, 1500, (g) => [pilot.decide(g, g.players[0]!)]);
    expect(game.phase).toBe('over');
    expect(events.filter((e) => e.type === 'paddle' && e.player === 0).length).toBeGreaterThan(20);
  }, 60_000);

  it('GAME-05 an idle human loses the rally', () => {
    const game = new Game({
      slots: [{ kind: 'cpu', difficulty: 'medium' }, { kind: 'human' }],
      seed: 2,
    });
    let fault: GameEvent | undefined;
    for (let i = 0; i < 120 * 10 && !fault; i++) {
      game.step();
      fault = game.events.find((e) => e.type === 'rule' && e.event.type === 'fault');
    }
    expect(fault).toBeDefined();
    if (fault?.type === 'rule' && fault.event.type === 'fault') {
      // Either the serve was a fault, or the idle human failed to return it.
      expect(fault.event.team === 1 || fault.event.reason.startsWith('serve')).toBe(true);
    }
  });

  it('GAME-06 a doubles game with four CPUs plays to a finish without partners colliding on a ball', () => {
    const cpu = { kind: 'cpu' as const, difficulty: 'medium' as const };
    const game = new Game({ slots: [cpu, cpu, cpu, cpu], seed: 6 });
    const { faults } = play(game, 2500);
    expect(game.phase).toBe('over');
    expect(faults).not.toContain('hitTwice');
  }, 90_000);
});

describe('movement assist', () => {
  it('GAME-10 with assist on, a human who is not steering still heads for the ball; with it off they stand still', () => {
    const moved = (assist: boolean) => {
      const game = new Game({
        slots: [{ kind: 'cpu', difficulty: 'medium' }, { kind: 'human' }],
        seed: 8,
        movementAssist: assist,
      });
      const start = { ...game.players[1]!.pos };
      for (let i = 0; i < 120 * 2.2; i++) game.step();
      const p = game.players[1]!.pos;
      return Math.hypot(p.x - start.x, p.z - start.z);
    };
    expect(moved(true)).toBeGreaterThan(0.2);
    expect(moved(false)).toBe(0);
  });
});

describe('swing timing, shot choice and aim', () => {
  it('GAME-07 timing grades around the ideal contact point', () => {
    expect(gradeFor(IDEAL_CONTACT)).toBe('perfect');
    expect(gradeFor(IDEAL_CONTACT + 0.05)).toBe('good');
    expect(gradeFor(IDEAL_CONTACT - 0.05)).toBe('good');
    expect(gradeFor(IDEAL_CONTACT + 0.1)).toBe('early'); // ball arrived late in the swing: swung early
    expect(gradeFor(IDEAL_CONTACT - 0.1)).toBe('late');
  });

  it('GAME-08 buttons become the right shot in context (SHT-08)', () => {
    const K = COURT.kitchenDepth;
    expect(shotFor('dink', K + 0.3, 0.5)).toBe('dink');
    expect(shotFor('dink', HALF_LENGTH - 0.5, 0.6)).toBe('drop');
    expect(shotFor('drive', HALF_LENGTH - 0.5, 0.9)).toBe('drive');
    expect(shotFor('drive', K + 0.5, 0.9)).toBe('speedup');
    expect(shotFor('drive', K + 1.5, 2.2)).toBe('smash');
    expect(shotFor('lob', K + 0.5, 0.8)).toBe('lob');
  });

  it('GAME-09 holding a direction aims the same way from both ends', () => {
    // "Toward the net" (near: -z, far: +z) means deeper; each player's right is their own right.
    expect(aimFromMove('near', { x: 0, z: -1 }).forward).toBe(1);
    expect(aimFromMove('far', { x: 0, z: 1 }).forward).toBe(1);
    const nearRight = rallyTarget('near', 'drive', aimFromMove('near', { x: 1, z: 0 }));
    const farRight = rallyTarget('far', 'drive', aimFromMove('far', { x: -1, z: 0 }));
    expect(nearRight.x).toBeGreaterThan(0);
    expect(farRight.x).toBeLessThan(0);
  });
});

describe('between points', () => {
  it('AI-06 CPUs do different things after a point (stay, wander, meet partner, fetch, go home), the same for a seed', () => {
    const run = (seed: number) => {
      const cpu = { kind: 'cpu', difficulty: 'medium' } as const;
      const game = new Game({ seed, slots: [cpu, cpu, cpu, cpu] });
      const kinds = new Set<string>();
      const log: string[] = [];
      let walked = 0;
      let stood = 0;
      let from: { x: number; z: number }[] | null = null;
      for (let i = 0; i < 120 * 600 && game.phase !== 'over'; i++) {
        if (kinds.size === 5 && log.length >= 40 && walked > 0.5) break;
        game.step();
        if (game.phase !== 'dead') {
          from = null;
          for (const p of game.players) expect(game.afterPointOf(p.id)).toBeNull();
          continue;
        }
        from ??= game.players.map((p) => ({ x: p.pos.x, z: p.pos.z }));
        for (const p of game.players) {
          const k = game.afterPointOf(p.id);
          if (!k) continue; // the step the point ended on: not decided yet
          kinds.add(k);
          if (log.length < 40) log.push(k);
          // Everyone stays on their own side of the net.
          expect(p.pos.z * (game.sideOf(p.id) === 'near' ? 1 : -1)).toBeGreaterThan(0);
          const d = Math.hypot(p.pos.x - from[p.id]!.x, p.pos.z - from[p.id]!.z);
          if (k === 'stay') stood = Math.max(stood, d);
          else walked = Math.max(walked, d);
        }
      }
      return { kinds, log, walked, stood };
    };
    const a = run(3);
    expect([...a.kinds].sort()).toEqual(['ball', 'home', 'partner', 'stay', 'wander']);
    expect(a.walked).toBeGreaterThan(0.5);
    expect(a.stood).toBeLessThan(0.6); // only the momentum they had when the point ended
    expect(run(3).log).toEqual(a.log);
    expect(run(4).log).not.toEqual(a.log);
  }, 30_000);

  it('GAME-13 changing ends: after the point everyone walks round the net to the other end, then serves', () => {
    const game = new Game({
      slots: Array.from({ length: 4 }, () => ({ kind: 'cpu', difficulty: 'medium' }) as const),
      seed: 8,
      match: { scoring: 'rally' },
    });
    const start = game.players.map((p) => game.sideOf(p.id));
    let last = game.players.map((p) => ({ ...p.pos }));
    let seconds = 0;
    let rest = 0;
    let was = game.phase;
    while (game.t < 600) {
      game.step();
      const moved = game.players.map((p, i) =>
        Math.hypot(p.pos.x - last[i]!.x, p.pos.z - last[i]!.z),
      );
      if (game.phase === 'switching') {
        seconds += 1 / 120;
        if (game.switchProgress === 1) {
          rest += 1 / 120;
          expect(game.players.every((p) => Math.hypot(p.vel.x, p.vel.z) === 0)).toBe(true);
        }
        expect(Math.max(...game.match.state.score)).toBe(6);
        for (const [i, p] of game.players.entries()) {
          expect(moved[i]!).toBeLessThan(0.05); // walking, never a jump
          if (Math.abs(p.pos.z) < 1.2) expect(Math.abs(p.pos.x)).toBeGreaterThan(HALF_WIDTH + 1);
        }
      } else if (was === 'switching') break;
      else if (was === 'dead' && game.phase === 'dead')
        for (const m of moved) expect(m).toBeLessThan(0.06); // still at their own end till then
      was = game.phase;
      last = game.players.map((p) => ({ ...p.pos }));
    }
    expect(seconds).toBeGreaterThan(2);
    expect(seconds).toBeLessThan(14);
    expect(rest).toBeCloseTo(SWITCH_REST, 1); // standing in place, while their names show
    expect(game.freshEnds).toBe(true);
    expect(game.phase).toBe('preServe');
    game.players.forEach((p, i) => {
      expect(game.sideOf(p.id)).not.toBe(start[i]);
      expect(Math.sign(p.pos.z)).toBe(game.sideOf(p.id) === 'near' ? 1 : -1);
    });
    const from = game.shotId;
    for (let i = 0; i < 120 * 8 && game.shotId < from + 2; i++) game.step();
    expect(game.shotId).toBeGreaterThan(from); // and play goes on
    expect(game.freshEnds).toBe(false);
  });
});
