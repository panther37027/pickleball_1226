/** Running totals for a match, for the end-of-game screen. Fed with each step's game events. */
import type { GameEvent } from './game';
import type { PlayerId, TeamId } from './rules';

export interface TeamStats {
  /** Points scored, over every game of the match. */
  points: number;
  /** Rallies won, whether or not they scored. */
  rallies: number;
  /** Every paddle hit, serves included. */
  shots: number;
  /** Dinks and drops. */
  soft: number;
  /** Drives and speed-ups. */
  drives: number;
  lobs: number;
  smashes: number;
  /** Shots hit with perfect timing. */
  perfect: number;
  /** Fastest shot, m/s. */
  fastest: number;
}

const blank = (): TeamStats => ({
  points: 0,
  rallies: 0,
  shots: 0,
  soft: 0,
  drives: 0,
  lobs: 0,
  smashes: 0,
  perfect: 0,
  fastest: 0,
});

export class MatchStats {
  readonly teams: [TeamStats, TeamStats] = [blank(), blank()];
  /** Rallies finished. */
  rallies = 0;
  /** Most hits in one rally. */
  longest = 0;
  private hits = 0;

  add(events: readonly GameEvent[], teamOf: (p: PlayerId) => TeamId): void {
    for (const e of events) {
      if (e.type === 'paddle') {
        const t = this.teams[teamOf(e.player)];
        t.shots++;
        this.longest = Math.max(this.longest, ++this.hits);
        t.fastest = Math.max(t.fastest, e.speed);
        if (e.grade === 'perfect') t.perfect++;
        if (e.shot === 'dink' || e.shot === 'drop') t.soft++;
        else if (e.shot === 'drive' || e.shot === 'speedup') t.drives++;
        else if (e.shot === 'lob') t.lobs++;
        else if (e.shot === 'smash') t.smashes++;
      } else if (e.type === 'rule' && e.event.type === 'fault') {
        this.rallies++;
        this.hits = 0;
        this.teams[e.event.team === 0 ? 1 : 0].rallies++;
      } else if (e.type === 'rule' && e.event.type === 'pointWon') {
        this.teams[e.event.team].points++;
      }
    }
  }
}
