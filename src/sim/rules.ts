/**
 * Rules engine: referees each rally and keeps the score.
 *
 * It knows nothing about physics or rendering. The game feeds it facts as they
 * happen (a serve, a paddle hit, a bounce, the net, a ball striking a player,
 * where a player's feet are) and it answers with rule events: faults, points,
 * side-outs, server changes, end switches and game/match over.
 *
 * Based on the 2026 USA Pickleball rulebook (side-out scoring by default, with
 * a rally-scoring option).
 */
import { type CourtHalf, type Side, callServe, inKitchen, isIn, sideOf } from './court';
import type { Vec3 } from './vec';

export type Format = 'singles' | 'doubles';
export type Scoring = 'sideout' | 'rally';
export type TeamId = 0 | 1;
/** Players 0..3. Singles: team 0 = [0], team 1 = [1]. Doubles: team 0 = [0, 1], team 1 = [2, 3]. */
export type PlayerId = number;

export interface MatchConfig {
  format: Format;
  scoring: Scoring;
  /** Points to win a game: 11, 15 or 21. Always win by 2. */
  pointsToWin: number;
  /** Games in the match: 1, 3 or 5. */
  bestOf: number;
}

export const DEFAULT_MATCH: Readonly<MatchConfig> = {
  format: 'singles',
  scoring: 'sideout',
  pointsToWin: 11,
  bestOf: 1,
};

export type FaultReason =
  | 'serveShort'
  | 'serveLong'
  | 'serveWide'
  | 'serveWrongCourt'
  | 'wrongServer'
  | 'serveWhiff'
  | 'twoBounceRule'
  | 'kitchenVolley'
  | 'kitchenMomentum'
  | 'out'
  | 'net'
  | 'doubleBounce'
  | 'bodyHit'
  | 'hitTwice';

export const FAULT_TEXT: Readonly<Record<FaultReason, string>> = {
  serveShort: 'Short serve',
  serveLong: 'Long serve',
  serveWide: 'Wide serve',
  serveWrongCourt: 'Serve to the wrong court',
  wrongServer: 'Wrong server',
  serveWhiff: 'Missed serve',
  twoBounceRule: 'Two-bounce rule',
  kitchenVolley: 'Kitchen volley',
  kitchenMomentum: 'Kitchen: momentum after volley',
  out: 'Out',
  net: 'Into the net',
  doubleBounce: 'Double bounce',
  bodyHit: 'Ball hit a player',
  hitTwice: 'Hit twice',
};

export type RuleEvent =
  | { type: 'serve'; server: PlayerId }
  | { type: 'fault'; team: TeamId; player: PlayerId | null; reason: FaultReason }
  | { type: 'pointWon'; team: TeamId; score: [number, number] }
  | { type: 'rallyLost'; team: TeamId }
  | { type: 'serverChange'; server: PlayerId; serverNumber: 1 | 2 }
  | { type: 'sideOut'; team: TeamId; server: PlayerId }
  | { type: 'switchEnds' }
  | { type: 'gameOver'; winner: TeamId; game: number; score: [number, number] }
  | { type: 'matchOver'; winner: TeamId; games: [number, number] };

/** Teams change ends in every game when one of them first gets to this: 6 of 11, 8 of 15, 11 of 21. */
export const halfway = (pointsToWin: number): number => Math.ceil(pointsToWin / 2);

export type RallyPhase = 'preServe' | 'inPlay' | 'dead';

/** Seconds after a volley during which stepping into the kitchen is still a fault. */
export const MOMENTUM_WINDOW = 0.75;

export interface MatchState {
  config: MatchConfig;
  score: [number, number];
  games: [number, number];
  /** 1-based game number. */
  game: number;
  servingTeam: TeamId;
  server: PlayerId;
  /** Doubles side-out scoring only: first or second server. */
  serverNumber: 1 | 2;
  /** Which end each team is on. */
  teamSide: [Side, Side];
  /** Which service court (right/left) each player stands in. */
  court: CourtHalf[];
  phase: RallyPhase;
  over: boolean;
  winner: TeamId | null;
}

const other = (t: TeamId): TeamId => (t === 0 ? 1 : 0);

export class Match {
  readonly config: MatchConfig;
  /** The next point scored ends the match: ahead wins, and if that makes it level, its scorer does. */
  finalPoint = false;
  private s: MatchState;

  // Rally bookkeeping
  private hitterTeam: TeamId | null = null;
  private shotsMade = 0;
  private bouncesSinceHit = 0;
  private momentumUntil = new Map<PlayerId, number>();
  /** Which team served first in the current game (alternates each game). */
  private firstServer: TeamId = 0;
  private switchedThisGame = false;

  constructor(config: Partial<MatchConfig> = {}) {
    this.config = { ...DEFAULT_MATCH, ...config };
    const n = this.config.format === 'singles' ? 2 : 4;
    this.s = {
      config: this.config,
      score: [0, 0],
      games: [0, 0],
      game: 1,
      servingTeam: 0,
      server: 0,
      serverNumber: 2,
      teamSide: ['near', 'far'],
      court: new Array<CourtHalf>(n).fill('right'),
      phase: 'preServe',
      over: false,
      winner: null,
    };
    this.startGame(0);
  }

  // ---------- Queries ----------

  get state(): Readonly<MatchState> {
    return {
      ...this.s,
      score: [...this.s.score],
      games: [...this.s.games],
      court: [...this.s.court],
      teamSide: [...this.s.teamSide],
    };
  }

  players(team: TeamId): PlayerId[] {
    if (this.config.format === 'singles') return [team];
    return team === 0 ? [0, 1] : [2, 3];
  }

  teamOf(p: PlayerId): TeamId {
    if (this.config.format === 'singles') return p as TeamId;
    return p < 2 ? 0 : 1;
  }

  sideOfPlayer(p: PlayerId): Side {
    return this.s.teamSide[this.teamOf(p)];
  }

  /** The player who should return the serve: diagonal from the server (right → right). */
  receiver(): PlayerId {
    const recvTeam = other(this.s.servingTeam);
    const half = this.s.court[this.s.server]!;
    return (
      this.players(recvTeam).find((p) => this.s.court[p] === half) ?? this.players(recvTeam)[0]!
    );
  }

  /** Where the current rally stands: who hit last, how many shots, bounces since the last hit. */
  rally(): { hitterTeam: TeamId | null; shotsMade: number; bouncesSinceHit: number } {
    return {
      hitterTeam: this.hitterTeam,
      shotsMade: this.shotsMade,
      bouncesSinceHit: this.bouncesSinceHit,
    };
  }

  /** Score as called before a serve: "4-2-1" (doubles side-out) or "4-2". */
  scoreCall(): string {
    const srv = this.s.score[this.s.servingTeam];
    const rcv = this.s.score[other(this.s.servingTeam)];
    if (this.config.format === 'doubles' && this.config.scoring === 'sideout')
      return `${srv}-${rcv}-${this.s.serverNumber}`;
    return `${srv}-${rcv}`;
  }

  // ---------- Facts from the game ----------

  /** A serve was struck by `player`. */
  serve(player: PlayerId): RuleEvent[] {
    if (this.s.phase !== 'preServe' || this.s.over) return [];
    if (this.teamOf(player) === this.s.servingTeam && player !== this.s.server) {
      return this.fault(this.s.servingTeam, player, 'wrongServer');
    }
    if (player !== this.s.server) return [];
    this.s.phase = 'inPlay';
    this.hitterTeam = this.s.servingTeam;
    this.shotsMade = 1;
    this.bouncesSinceHit = 0;
    this.momentumUntil.clear();
    return [{ type: 'serve', server: player }];
  }

  /** The server swung and missed the ball. */
  serveMissed(player: PlayerId): RuleEvent[] {
    if (this.s.phase !== 'preServe' || player !== this.s.server) return [];
    return this.fault(this.s.servingTeam, player, 'serveWhiff');
  }

  /** `player` struck the ball during the rally. `foot` is where their feet are at contact. */
  hit(player: PlayerId, foot: Vec3, t: number): RuleEvent[] {
    if (this.s.phase !== 'inPlay') return [];
    const team = this.teamOf(player);
    if (team === this.hitterTeam) return this.fault(team, player, 'hitTwice');
    const volley = this.bouncesSinceHit === 0;
    if (volley && this.shotsMade < 3) return this.fault(team, player, 'twoBounceRule');
    if (volley && inKitchen(foot.x, foot.z)) return this.fault(team, player, 'kitchenVolley');
    if (volley) this.momentumUntil.set(player, t + MOMENTUM_WINDOW);
    this.hitterTeam = team;
    this.shotsMade++;
    this.bouncesSinceHit = 0;
    return [];
  }

  /** The ball touched the court at `at`. */
  bounce(at: Vec3): RuleEvent[] {
    if (this.s.phase !== 'inPlay' || this.hitterTeam === null) return [];
    this.bouncesSinceHit++;
    const hitter = this.hitterTeam;
    const hitterSide = this.s.teamSide[hitter];
    if (this.bouncesSinceHit === 1) {
      if (sideOf(at.z) === hitterSide) return this.fault(hitter, null, 'net');
      if (this.shotsMade === 1) {
        const call = callServe(hitterSide, this.s.court[this.s.server]!, at.x, at.z);
        if (call !== 'in') {
          const reason: FaultReason =
            call === 'short'
              ? 'serveShort'
              : call === 'long'
                ? 'serveLong'
                : call === 'wide'
                  ? 'serveWide'
                  : 'serveWrongCourt';
          return this.fault(hitter, this.s.server, reason);
        }
      } else if (!isIn(at.x, at.z)) {
        return this.fault(hitter, null, 'out');
      }
      return [];
    }
    // Second bounce: the receiving side failed to play it.
    return this.fault(other(hitter), null, 'doubleBounce');
  }

  /** The ball went into the net (did not cross). */
  net(): RuleEvent[] {
    if (this.s.phase !== 'inPlay' || this.hitterTeam === null) return [];
    return this.fault(this.hitterTeam, null, 'net');
  }

  /** The ball struck a player's body or clothing (not the paddle). */
  bodyHit(player: PlayerId): RuleEvent[] {
    if (this.s.phase !== 'inPlay') return [];
    return this.fault(this.teamOf(player), player, 'bodyHit');
  }

  /** Report a player's foot position; catches momentum into the kitchen after a volley. */
  playerFoot(player: PlayerId, foot: Vec3, t: number): RuleEvent[] {
    if (this.s.phase !== 'inPlay') return [];
    const until = this.momentumUntil.get(player);
    if (until === undefined) return [];
    if (t > until) {
      this.momentumUntil.delete(player);
      return [];
    }
    if (inKitchen(foot.x, foot.z) && sideOf(foot.z) === this.sideOfPlayer(player)) {
      return this.fault(this.teamOf(player), player, 'kitchenMomentum');
    }
    return [];
  }

  /** After a dead ball, get ready for the next serve. */
  nextRally(): void {
    if (this.s.over) return;
    this.s.phase = 'preServe';
    this.hitterTeam = null;
    this.shotsMade = 0;
    this.bouncesSinceHit = 0;
    this.momentumUntil.clear();
  }

  /** Test/scripting helper: award the current rally to a team without playing it. */
  awardRally(winner: TeamId): RuleEvent[] {
    if (this.s.over) return [];
    this.s.phase = 'dead';
    const events = this.score(winner);
    this.nextRally();
    return events;
  }

  // ---------- Internals ----------

  private fault(team: TeamId, player: PlayerId | null, reason: FaultReason): RuleEvent[] {
    this.s.phase = 'dead';
    return [{ type: 'fault', team, player, reason }, ...this.score(other(team))];
  }

  private score(winner: TeamId): RuleEvent[] {
    const events: RuleEvent[] = [];
    const serving = this.s.servingTeam;
    const doubles = this.config.format === 'doubles';

    if (this.config.scoring === 'sideout') {
      if (winner === serving) {
        this.s.score[winner]++;
        events.push({ type: 'pointWon', team: winner, score: [...this.s.score] });
        if (doubles) this.swapCourts(winner);
        else this.placeSingles();
      } else {
        events.push({ type: 'rallyLost', team: serving });
        if (doubles && this.s.serverNumber === 1) {
          this.s.serverNumber = 2;
          this.s.server = this.partnerOf(this.s.server);
          events.push({ type: 'serverChange', server: this.s.server, serverNumber: 2 });
        } else {
          this.sideOut(winner);
          events.push({ type: 'sideOut', team: winner, server: this.s.server });
        }
      }
    } else {
      this.s.score[winner]++;
      events.push({ type: 'pointWon', team: winner, score: [...this.s.score] });
      if (winner === serving) {
        if (doubles) this.swapCourts(winner);
        else this.placeSingles();
      } else {
        this.sideOut(winner);
        events.push({ type: 'sideOut', team: winner, server: this.s.server });
      }
    }

    const scored = this.config.scoring === 'rally' || winner === serving;
    events.push(...this.checkGameEnd(scored ? winner : null));
    return events;
  }

  private partnerOf(p: PlayerId): PlayerId {
    return this.players(this.teamOf(p)).find((q) => q !== p)!;
  }

  private swapCourts(team: TeamId): void {
    for (const p of this.players(team))
      this.s.court[p] = this.s.court[p] === 'right' ? 'left' : 'right';
  }

  /** Singles: server stands right on an even score, left on odd; receiver stands diagonal. */
  private placeSingles(): void {
    const half: CourtHalf = this.s.score[this.s.servingTeam] % 2 === 0 ? 'right' : 'left';
    this.s.court[0] = half;
    this.s.court[1] = half;
  }

  private sideOut(newTeam: TeamId): void {
    this.s.servingTeam = newTeam;
    if (this.config.format === 'singles') {
      this.s.server = newTeam;
      this.placeSingles();
      return;
    }
    if (this.config.scoring === 'sideout') {
      // First server is whoever stands in the right court.
      this.s.serverNumber = 1;
      this.s.server = this.players(newTeam).find((p) => this.s.court[p] === 'right')!;
    } else {
      // Rally scoring: players don't move; the player in the court matching the score serves.
      const half: CourtHalf = this.s.score[newTeam] % 2 === 0 ? 'right' : 'left';
      this.s.server = this.players(newTeam).find((p) => this.s.court[p] === half)!;
    }
  }

  /** `scored`: who just scored, or null when the rally only changed the serve. */
  private checkGameEnd(scored: TeamId | null): RuleEvent[] {
    const events: RuleEvent[] = [];
    const [a, b] = this.s.score;
    const target = this.config.pointsToWin;
    const scorer = scored === null || !this.finalPoint ? null : scored;
    if (scorer === null && !this.switchedThisGame && Math.max(a, b) >= halfway(target)) {
      this.switchedThisGame = true;
      this.s.teamSide = [this.s.teamSide[1], this.s.teamSide[0]];
      events.push({ type: 'switchEnds' });
    }
    const leader: TeamId = a === b && scorer !== null ? scorer : a > b ? 0 : 1;
    const lead = Math.abs(a - b);
    if (scorer !== null || (Math.max(a, b) >= target && lead >= 2)) {
      this.s.games[leader]++;
      events.push({ type: 'gameOver', winner: leader, game: this.s.game, score: [a, b] });
      const needed = Math.ceil(this.config.bestOf / 2);
      if (scorer !== null || this.s.games[leader] >= needed) {
        const [g0, g1] = this.s.games;
        const winner: TeamId = g0 === g1 ? leader : g0 > g1 ? 0 : 1;
        this.s.over = true;
        this.s.winner = winner;
        this.s.phase = 'dead';
        events.push({ type: 'matchOver', winner, games: [...this.s.games] });
      } else {
        this.s.game++;
        this.s.teamSide = [this.s.teamSide[1], this.s.teamSide[0]];
        events.push({ type: 'switchEnds' });
        this.startGame(other(this.firstServer));
      }
    }
    return events;
  }

  private startGame(firstServer: TeamId): void {
    this.firstServer = firstServer;
    this.switchedThisGame = false;
    this.s.score = [0, 0];
    this.s.servingTeam = firstServer;
    // Each team's first-listed player starts in the right court.
    for (const team of [0, 1] as TeamId[]) {
      const [a, b] = this.players(team);
      this.s.court[a!] = 'right';
      if (b !== undefined) this.s.court[b] = 'left';
    }
    this.s.server = this.players(firstServer)[0]!;
    // Doubles side-out: the first serving team of a game gets only one server ("0-0-2").
    this.s.serverNumber = 2;
    this.s.phase = 'preServe';
  }
}
