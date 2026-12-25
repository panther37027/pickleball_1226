import { describe, expect, it } from 'vitest';
import { COURT, HALF_LENGTH } from '../../src/sim/court';
import { Match, halfway, type MatchConfig, type RuleEvent, type TeamId } from '../../src/sim/rules';
import { vec } from '../../src/sim/vec';

const K = COURT.kitchenDepth;
const faultOf = (events: RuleEvent[]) => events.find((e) => e.type === 'fault');

/**
 * Singles match where player 0 (near, team 0) serves from the right court (+x).
 * A legal serve lands on the far side at x < 0, beyond the kitchen.
 */
function singles(config: Partial<MatchConfig> = {}) {
  return new Match({ format: 'singles', ...config });
}
const GOOD_SERVE = vec(-1.5, 0, -5);
const NEAR_BASE = vec(1, 0, HALF_LENGTH - 0.5);
const FAR_BASE = vec(-1, 0, -(HALF_LENGTH - 0.5));
const NEAR_COURT = vec(0.5, 0, 4);
const FAR_COURT = vec(0.5, 0, -4);

/** Serve in, return bounces in, third shot bounces in → rally is at the 4th shot. */
function playToFourthShot(m: Match) {
  m.serve(0);
  m.bounce(GOOD_SERVE);
  m.hit(1, FAR_BASE, 1);
  m.bounce(NEAR_COURT);
  m.hit(0, NEAR_BASE, 2);
}

describe('rally rules', () => {
  it('RUL-01 a serve into the wrong service court is a fault', () => {
    const m = singles();
    m.serve(0);
    const f = faultOf(m.bounce(vec(1.5, 0, -5)));
    expect(f).toMatchObject({ team: 0, reason: 'serveWrongCourt' });
  });

  it('RUL-02 short, long and wide serves are faults', () => {
    for (const [at, reason] of [
      [vec(-1, 0, -K), 'serveShort'],
      [vec(-1, 0, -HALF_LENGTH - 0.05), 'serveLong'],
      [vec(-COURT.width / 2 - 0.05, 0, -5), 'serveWide'],
    ] as const) {
      const m = singles();
      m.serve(0);
      expect(faultOf(m.bounce(at))).toMatchObject({ team: 0, reason });
    }
  });

  it('RUL-03 a net-cord serve that lands in the right court stays in play', () => {
    const m = singles();
    m.serve(0);
    // The physics reports a net-cord as a non-event for the rules; only the bounce matters.
    expect(m.bounce(GOOD_SERVE)).toEqual([]);
    expect(m.state.phase).toBe('inPlay');
  });

  it('RUL-04 volleying the serve is a fault on the receiver', () => {
    const m = singles();
    m.serve(0);
    expect(faultOf(m.hit(1, FAR_BASE, 0.5))).toMatchObject({ team: 1, reason: 'twoBounceRule' });
  });

  it('RUL-05 the serving side volleying the return is a fault', () => {
    const m = singles();
    m.serve(0);
    m.bounce(GOOD_SERVE);
    m.hit(1, FAR_BASE, 1);
    expect(faultOf(m.hit(0, NEAR_BASE, 1.5))).toMatchObject({ team: 0, reason: 'twoBounceRule' });
  });

  it('RUL-06 a volley on the fourth shot is legal', () => {
    const m = singles();
    playToFourthShot(m);
    expect(m.hit(1, vec(0, 0, -(K + 1)), 3)).toEqual([]);
    expect(m.state.phase).toBe('inPlay');
  });

  it('RUL-07 volleying with a foot in the kitchen or on its line is a fault', () => {
    for (const foot of [vec(0, 0, -1), vec(0, 0, -K)]) {
      const m = singles();
      playToFourthShot(m);
      expect(faultOf(m.hit(1, foot, 3))).toMatchObject({ team: 1, reason: 'kitchenVolley' });
    }
  });

  it('RUL-08 momentum into the kitchen right after a volley is a fault', () => {
    const m = singles();
    playToFourthShot(m);
    m.hit(1, vec(0, 0, -(K + 0.2)), 3); // legal volley just outside the kitchen
    expect(m.playerFoot(1, vec(0, 0, -(K + 0.1)), 3.2)).toEqual([]);
    expect(faultOf(m.playerFoot(1, vec(0, 0, -(K - 0.1)), 3.4))).toMatchObject({
      team: 1,
      reason: 'kitchenMomentum',
    });
  });

  it('RUL-08b stepping into the kitchen after the momentum window is fine', () => {
    const m = singles();
    playToFourthShot(m);
    m.hit(1, vec(0, 0, -(K + 0.2)), 3);
    expect(m.playerFoot(1, vec(0, 0, -1), 3 + 1.0)).toEqual([]);
  });

  it('RUL-09 stepping into the kitchen to play a bounced ball is legal', () => {
    const m = singles();
    playToFourthShot(m);
    m.bounce(vec(0, 0, -1)); // dink lands in the far kitchen
    expect(m.hit(1, vec(0, 0, -1), 3)).toEqual([]);
  });

  it('RUL-10 two bounces on one side is a fault on that side', () => {
    const m = singles();
    m.serve(0);
    m.bounce(GOOD_SERVE);
    expect(faultOf(m.bounce(vec(-1, 0, -6)))).toMatchObject({ team: 1, reason: 'doubleBounce' });
  });

  it('RUL-11 the ball striking a player before it bounces is a fault on that player, even if headed out', () => {
    const m = singles();
    playToFourthShot(m);
    expect(faultOf(m.bodyHit(1))).toMatchObject({ team: 1, player: 1, reason: 'bodyHit' });
  });

  it('RUL-12 into the net is a fault on the hitter', () => {
    const m = singles();
    m.serve(0);
    m.bounce(GOOD_SERVE);
    m.hit(1, FAR_BASE, 1);
    expect(faultOf(m.net())).toMatchObject({ team: 1, reason: 'net' });
  });

  it('RUL-13 landing out is a fault on the hitter', () => {
    const m = singles();
    m.serve(0);
    m.bounce(GOOD_SERVE);
    m.hit(1, FAR_BASE, 1);
    expect(faultOf(m.bounce(vec(0, 0, HALF_LENGTH + 0.2)))).toMatchObject({
      team: 1,
      reason: 'out',
    });
  });

  it('RUL-14 a whiffed serve is a fault', () => {
    const m = singles();
    expect(faultOf(m.serveMissed(0))).toMatchObject({ team: 0, reason: 'serveWhiff' });
  });

  it('RUL-15 each fault emits exactly one fault event and ends the rally', () => {
    const m = singles();
    m.serve(0);
    const events = m.bounce(vec(1.5, 0, -5));
    expect(events.filter((e) => e.type === 'fault')).toHaveLength(1);
    expect(m.state.phase).toBe('dead');
    // Nothing more is refereed until the next rally starts.
    expect(m.bounce(GOOD_SERVE)).toEqual([]);
    expect(m.net()).toEqual([]);
  });

  it('RUL-16 the wrong player serving is a fault', () => {
    const m = new Match({ format: 'doubles' });
    expect(faultOf(m.serve(1))).toMatchObject({ team: 0, reason: 'wrongServer' });
  });

  it('RUL-17 the same team hitting twice in a row is a fault', () => {
    const m = new Match({ format: 'doubles' });
    m.serve(0);
    m.bounce(GOOD_SERVE);
    m.hit(2, FAR_BASE, 1);
    m.bounce(NEAR_COURT);
    m.hit(0, NEAR_BASE, 2);
    m.bounce(FAR_COURT);
    m.hit(3, FAR_BASE, 3);
    expect(faultOf(m.hit(2, FAR_BASE, 3.1))).toMatchObject({ team: 1, reason: 'hitTwice' });
  });
});

describe('scoring', () => {
  it('SCR-01 singles: serve from the right on an even score, left on odd', () => {
    const m = singles();
    expect(m.state.court[0]).toBe('right');
    m.awardRally(0);
    expect(m.state.score).toEqual([1, 0]);
    expect(m.state.court[0]).toBe('left');
    m.awardRally(0);
    expect(m.state.court[0]).toBe('right');
    // Receiver stands diagonal: same named court.
    expect(m.receiver()).toBe(1);
    expect(m.state.court[1]).toBe(m.state.court[0]);
  });

  it('SCR-02 singles: receiver winning the rally is a side-out, no point', () => {
    const m = singles();
    const events = m.awardRally(1);
    expect(m.state.score).toEqual([0, 0]);
    expect(m.state.servingTeam).toBe(1);
    expect(events.some((e) => e.type === 'sideOut')).toBe(true);
  });

  it('SCR-03 doubles: game starts 0-0-2 and the first lost rally is a side-out', () => {
    const m = new Match({ format: 'doubles' });
    expect(m.scoreCall()).toBe('0-0-2');
    m.awardRally(1);
    expect(m.state.servingTeam).toBe(1);
    expect(m.state.serverNumber).toBe(1);
    expect(m.scoreCall()).toBe('0-0-1');
  });

  it('SCR-04 doubles: serving team scores and the server switches courts with the partner', () => {
    const m = new Match({ format: 'doubles' });
    m.awardRally(0);
    expect(m.state.score).toEqual([1, 0]);
    expect(m.state.server).toBe(0);
    expect(m.state.court[0]).toBe('left');
    expect(m.state.court[1]).toBe('right');
  });

  it('SCR-05 doubles: server #1 loses the rally → partner serves as #2 from where they stand', () => {
    const m = new Match({ format: 'doubles' });
    m.awardRally(1); // side-out to team 1, player 2 serves as #1
    m.awardRally(0); // team 1 loses → player 3 serves as #2
    expect(m.state.server).toBe(3);
    expect(m.state.serverNumber).toBe(2);
    expect(m.state.court[3]).toBe('left');
  });

  it('SCR-06 doubles: server #2 loses → side-out; the right-court player serves first', () => {
    const m = new Match({ format: 'doubles' });
    m.awardRally(1);
    m.awardRally(0);
    m.awardRally(0);
    expect(m.state.servingTeam).toBe(0);
    expect(m.state.serverNumber).toBe(1);
    expect(m.state.court[m.state.server]).toBe('right');
  });

  it('SCR-07 doubles score calls and servers across a scripted sequence', () => {
    const m = new Match({ format: 'doubles' });
    // S = serving team wins the rally, R = receiving team wins.
    const script: [string, string, number][] = [
      // [winner, call after, server after]
      ['R', '0-0-1', 2],
      ['S', '1-0-1', 2],
      ['S', '2-0-1', 2],
      ['R', '2-0-2', 3],
      ['R', '0-2-1', 0],
      ['S', '1-2-1', 0],
      ['R', '1-2-2', 1],
      ['S', '2-2-2', 1],
      ['R', '2-2-1', 2],
      ['R', '2-2-2', 3],
      ['S', '3-2-2', 3],
      ['R', '2-3-1', 0],
    ];
    expect(m.scoreCall()).toBe('0-0-2');
    script.forEach(([w, call, server], i) => {
      const serving = m.state.servingTeam;
      const winner: TeamId = w === 'S' ? serving : serving === 0 ? 1 : 0;
      m.awardRally(winner);
      expect(m.scoreCall(), `rally ${i + 1}`).toBe(call);
      expect(m.state.server, `rally ${i + 1} server`).toBe(server);
    });
    // Team 1 has 3 (odd): its first server (player 2) should be in the left court.
    expect(m.state.court[2]).toBe('left');
  });

  it('SCR-08 games to 11 must be won by 2', () => {
    const m = singles();
    for (let i = 0; i < 10; i++) m.awardRally(0);
    m.awardRally(1); // side-out to team 1
    for (let i = 0; i < 10; i++) m.awardRally(1);
    expect(m.state.score).toEqual([10, 10]);
    m.awardRally(1); // 11-10, not over
    expect(m.state.over).toBe(false);
    const events = m.awardRally(1); // 12-10
    expect(events.some((e) => e.type === 'gameOver' && e.winner === 1)).toBe(true);
    expect(m.state.over).toBe(true);
  });

  it('SCR-09 game length 15 and 21 are respected', () => {
    for (const target of [15, 21]) {
      const m = singles({ pointsToWin: target });
      for (let i = 0; i < target - 1; i++) m.awardRally(0);
      expect(m.state.over).toBe(false);
      m.awardRally(0);
      expect(m.state.over).toBe(true);
      expect(m.state.winner).toBe(0);
    }
  });

  it('SCR-10 rally scoring: every rally scores, and the receiving team can win the game', () => {
    const m = singles({ scoring: 'rally' });
    m.awardRally(1);
    expect(m.state.score).toEqual([0, 1]);
    expect(m.state.servingTeam).toBe(1);
    // Team 1 at 10-9, receiving; team 0 serving loses the rally → team 1 wins 11-9.
    const m2 = singles({ scoring: 'rally' });
    for (let i = 0; i < 9; i++) m2.awardRally(0);
    for (let i = 0; i < 10; i++) m2.awardRally(1);
    m2.awardRally(0); // 10-10
    m2.awardRally(1); // 10-11, team 1 now serving
    expect(m2.state.score).toEqual([10, 11]);
    m2.awardRally(0); // 11-11
    m2.awardRally(0); // 12-11 serving
    const events = m2.awardRally(0); // 13-11
    expect(events.some((e) => e.type === 'gameOver' && e.winner === 0)).toBe(true);
    // And a receiving team can close it out:
    const m3 = singles({ scoring: 'rally' });
    for (let i = 0; i < 10; i++) m3.awardRally(1); // team 1 to 10 (serving after the first)
    m3.awardRally(0); // 1-10, team 0 serving
    const end = m3.awardRally(1); // receiving team 1 wins the rally → 11-1
    expect(end.some((e) => e.type === 'gameOver' && e.winner === 1)).toBe(true);
  });

  it('SCR-11 ends switch when a team first gets halfway (6 of 11, 8 of 15, 11 of 21), and between games', () => {
    for (const [pointsToWin, half] of [
      [11, 6],
      [15, 8],
      [21, 11],
    ] as const) {
      expect(halfway(pointsToWin)).toBe(half);
      const m = singles({ pointsToWin, scoring: 'rally' });
      const start = m.state.teamSide;
      const at: number[] = [];
      for (let i = 0; !m.state.over; i++) {
        // Team 1 trails and gets to halfway later: that doesn't switch again.
        const e = m.awardRally(i % 5 < 3 ? 0 : 1);
        if (e.some((x) => x.type === 'switchEnds')) at.push(Math.max(...m.state.score));
      }
      expect(at).toEqual([half]);
      expect(m.state.teamSide).toEqual([start[1], start[0]]);
    }
    const m = singles({ bestOf: 3 });
    const sides0 = m.state.teamSide;
    for (let i = 0; i < 11; i++) m.awardRally(0); // game 1 to team 0
    expect(m.state.game).toBe(2);
    expect(m.state.teamSide).toEqual(sides0); // once at 6, once more for the new game
    expect(m.state.servingTeam).toBe(1); // other team serves first in game 2
    // Not when that point ends the match.
    const last = singles();
    for (let i = 0; i < 5; i++) last.awardRally(0);
    last.finalPoint = true;
    const events = last.awardRally(0);
    expect(last.state.over).toBe(true);
    expect(events.some((e) => e.type === 'switchEnds')).toBe(false);
  });

  it('SCR-12 "the next point ends the match": ahead wins, level goes to the scorer, a side-out carries on', () => {
    const at = (score: [number, number], over: Partial<MatchConfig> = {}) => {
      const m = singles({ scoring: 'rally', ...over });
      for (let i = 0; i < score[0]; i++) m.awardRally(0);
      for (let i = 0; i < score[1]; i++) m.awardRally(1);
      m.finalPoint = true;
      return m;
    };
    const cases: [[number, number], TeamId, TeamId][] = [
      [[3, 1], 0, 0],
      [[5, 2], 1, 0], // still behind
      [[4, 3], 1, 1], // 4–4
      [[0, 0], 1, 1],
    ];
    for (const [score, scorer, winner] of cases) {
      const m = at(score);
      const events = m.awardRally(scorer);
      expect(m.state.over, String(score)).toBe(true);
      expect(m.state.winner, String(score)).toBe(winner);
      expect(events.filter((e) => e.type === 'matchOver')).toHaveLength(1);
      expect(m.state.score[scorer]).toBe(score[scorer] + 1);
    }
    // Side-out scoring: winning the serve back isn't a point.
    const m = singles();
    m.finalPoint = true;
    m.awardRally(1);
    expect(m.state.over).toBe(false);
    m.awardRally(1);
    expect(m.state).toMatchObject({ over: true, winner: 1, score: [0, 1] });
    // Best of three: a game up and ahead wins; at a game each the last one decides.
    for (const [who, winner] of [
      [0, 0],
      [1, 1],
    ] as const) {
      const three = at([11, 0], { bestOf: 3 });
      expect(three.state.over).toBe(false);
      three.awardRally(who);
      expect(three.state).toMatchObject({ over: true, winner });
    }
    // Switched off again, play goes on.
    const off = at([2, 1]);
    off.finalPoint = false;
    off.awardRally(0);
    expect(off.state.over).toBe(false);
  });
});
