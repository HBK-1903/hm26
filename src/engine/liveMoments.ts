// Read-only, transient match-day illustrations. These projections never change
// the match, its RNG, the revealed event prefix or the checkpoint schema.
import type { Club, ClubDevelopment } from '../types';
import { stadiumStatus } from '../data/clubDevelopment';
import type { DemoMatchEvent } from '../store/game';
import type { CoreMatchEvent, ShotOutcome } from './core/types';
import type { Weather } from './core/contracts';
import { eventTeamSide, isConfirmedGoal, isRedCard, isYellowCard, type MatchSide } from './matchPresentation';

// kitNumber is copied from the squad row when present; the pitch-style token shows it. Never derived from the id.
type PlayerRef = { id: string; name: string; kitNumber?: number };
type Score = { home: number; away: number };
type Shot = Extract<CoreMatchEvent, { type: 'SHOT' }>;
type Resolution = Extract<CoreMatchEvent, { type: 'SHOT_RESOLVED' }>;
type Substitution = Extract<CoreMatchEvent, { type: 'SUBSTITUTION' }>;
type Restart = Extract<CoreMatchEvent, { type: 'RESTART_AWARDED' }>;
type RestartType = Restart['restartType'];
type Disallowed = Extract<CoreMatchEvent, { type: 'GOAL_DISALLOWED' }>;

export type MatchMoment =
  | { kind: 'goal' | 'save'; minute: number; side: MatchSide | null; actor: PlayerRef | null; score: Score }
  | { kind: 'sub'; minute: number; side: MatchSide; outgoing: PlayerRef | null; incoming: PlayerRef | null }
  | { kind: 'var'; minute: number; side: MatchSide; decision: 'confirmed' | 'overturned'; score: Score; reason?: 'offside' }
  | { kind: 'card'; minute: number; side: MatchSide; color: 'yellow' | 'red'; actor: PlayerRef | null }
  | { kind: 'injury'; minute: number; side: MatchSide; actor: PlayerRef | null }
  | { kind: 'penalty' | 'setpiece'; minute: number; side: MatchSide; restart: RestartType; phase: 'awarded' | 'resolved';
      taker: PlayerRef | null; shooter: PlayerRef | null; goalkeeper: PlayerRef | null; outcome: ShotOutcome | 'no_shot' | null }
  | { kind: 'fulltime'; side: MatchSide; outcome: 'win' | 'draw' | 'loss'; score: Score };

export interface MomentEvidence {
  homeId: string;
  awayId: string;
  players: Record<MatchSide, readonly PlayerRef[]>;
  /** Include the entire current broadcast batch, including its still-hidden suffix,
   * only for detecting collisions. A hidden row is never rendered here. */
  events: readonly DemoMatchEvent[];
  coreEvents: readonly CoreMatchEvent[];
  /** The score already shown by the broadcast, not the engine's future score. */
  visibleScore: Readonly<Score>;
}

const otherSide = (side: MatchSide): MatchSide => side === 'home' ? 'away' : 'home';
const knownSide = (side: DemoMatchEvent['side']): side is MatchSide => side === 'home' || side === 'away';
const validScore = (score: Readonly<Score>) => Number.isSafeInteger(score.home) && score.home >= 0
  && Number.isSafeInteger(score.away) && score.away >= 0;

function playerFor(evidence: MomentEvidence, side: MatchSide, id?: string): PlayerRef | null {
  if (!id) return null;
  const matches = evidence.players[side].filter((player) => player.id === id);
  // A corrupt/ambiguous input must not borrow an actor from the other side.
  if (matches.length !== 1 || evidence.players[otherSide(side)].some((player) => player.id === id)) return null;
  const name = matches[0].name.trim();
  const kitNumber = matches[0].kitNumber;
  return name ? { id, name, ...(Number.isInteger(kitNumber) && kitNumber! > 0 ? { kitNumber: kitNumber! } : {}) } : null;
}

function uniqueResolution(core: readonly CoreMatchEvent[], shotId: string): Resolution | null {
  const matching = core.filter((fact): fact is Resolution => fact.type === 'SHOT_RESOLVED' && fact.shotId === shotId);
  return matching.length === 1 ? matching[0] : null;
}

function goalMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (!isConfirmedGoal(event) || !knownSide(event.side) || !validScore(evidence.visibleScore) || evidence.visibleScore[event.side] < 1) return null;
  const side = event.side;
  const candidates = evidence.coreEvents.filter((fact) => fact.type === 'GOAL_CONFIRMED' && fact.minute === event.minute
    && fact.side === side && (!event.scorerId || fact.scorerId === event.scorerId));
  // A conflicting overturned decision is never a celebration, even with an
  // otherwise goal-looking presentation row.
  const goals = candidates.filter((fact) => fact.type === 'GOAL_CONFIRMED'
    && !evidence.coreEvents.some((other) => (other.type === 'GOAL_DISALLOWED' && other.shotId === fact.shotId)
      || (other.type === 'VAR_DECISION' && other.shotId === fact.shotId && other.decision === 'overturned')));
  if (!goals.length) return null;
  const rows = evidence.events.filter((row) => isConfirmedGoal(row) && row.minute === event.minute && row.side === side
    && row.scorerId === event.scorerId);
  const actor = event.scorerId && goals.length === 1 && rows.length === 1 ? playerFor(evidence, side, event.scorerId) : null;
  return { kind: 'goal', minute: event.minute, side, actor, score: { ...evidence.visibleScore } };
}

/** Open-play save rows use the attacker's side and path. Set-piece saves use
 * the keeper's side/playerId instead. Do not pair either by ordering alone. */
function saveMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (event.kind !== 'save' || !validScore(evidence.visibleScore) || (event.anim?.outcome && event.anim.outcome !== 'save')) return null;
  let side = eventTeamSide(event, evidence.homeId, evidence.awayId);
  const attackingId = event.anim?.attackingTeamId;
  const attackingSide = attackingId === evidence.homeId ? 'home' : attackingId === evidence.awayId ? 'away' : null;
  if (attackingId && (!attackingSide || event.side !== attackingSide)) side = null;
  const shots = evidence.coreEvents.filter((fact): fact is Shot => fact.type === 'SHOT' && fact.minute === event.minute
    && (!side || fact.side === otherSide(side)));
  let relevant: Shot[];
  let rowCount = 0;
  if (attackingId && attackingSide && event.side === attackingSide) {
    const path = event.anim?.path ?? event.path;
    const pathsAgree = !event.anim?.path || !event.path || (event.anim.path.length === event.path.length
      && event.anim.path.every((zone, index) => zone === event.path![index]));
    const shooter = event.anim?.actors?.[0], zone = path?.[path.length - 1];
    if (!pathsAgree || !shooter || !zone || event.anim?.outcome !== 'save') return null;
    relevant = shots.filter((shot) => shot.shotType === 'open_play' && shot.side === attackingSide && shot.shooterId === shooter && shot.zone === zone);
    rowCount = evidence.events.filter((row) => {
      const rowPath = row.anim?.path ?? row.path;
      return row.kind === 'save' && row.minute === event.minute && row.side === attackingSide
        && row.anim?.attackingTeamId === attackingId && row.anim?.actors?.[0] === shooter
        && rowPath?.[rowPath.length - 1] === zone;
    }).length;
  } else if (!attackingId && side) {
    relevant = shots.filter((shot) => shot.shotType !== 'open_play');
    rowCount = evidence.events.filter((row) => row.kind === 'save' && row.minute === event.minute && row.side === side
      && !row.anim?.attackingTeamId && row.playerId === event.playerId).length;
  } else {
    // With no reliable team identity only a unique save in this minute can be
    // illustrated; it remains anonymous and uses neutral colours.
    relevant = shots;
    rowCount = evidence.events.filter((row) => row.kind === 'save' && row.minute === event.minute).length;
    if (relevant.length !== 1 || rowCount !== 1) return null;
  }
  const saved = relevant.filter((shot) => uniqueResolution(evidence.coreEvents, shot.shotId)?.outcome === 'save');
  if (!saved.length) return null;
  let actor: PlayerRef | null = null;
  if (side && relevant.length === 1 && rowCount === 1) {
    const shot = saved[0];
    const resolution = uniqueResolution(evidence.coreEvents, shot.shotId);
    const keeper = resolution?.goalkeeperId;
    // v7 records the active keeper, including a temporary outfield keeper.
    // Historical keeper-of-record alone is not evidence that player was active.
    if (keeper && shot.goalkeeperId === keeper && (attackingId || event.playerId === keeper)) {
      actor = playerFor(evidence, side, keeper);
    }
  }
  return { kind: 'save', minute: event.minute, side, actor, score: { ...evidence.visibleScore } };
}

// The live checkpoint does not store presentation-event IDs. Never attach a
// core fact by minute or by batch order alone: duplicate-looking rows/facts
// are intentionally left without a close-up.
function sameRow(a: DemoMatchEvent, b: DemoMatchEvent): boolean {
  return a.kind === b.kind && a.minute === b.minute && a.side === b.side && a.text === b.text
    && a.playerId === b.playerId && a.scorerId === b.scorerId;
}
const uniqueRow = (event: DemoMatchEvent, evidence: MomentEvidence) => evidence.events.filter((row) => sameRow(event, row)).length === 1;

function varMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (!knownSide(event.side) || !validScore(evidence.visibleScore) || !uniqueRow(event, evidence)) return null;
  const side = event.side;
  if (event.kind === 'var' && /iptal/i.test(event.text)) {
    const rows = evidence.events.filter((row) => row.kind === 'var' && row.minute === event.minute && row.side === side);
    const decisions = evidence.coreEvents.filter((fact) => fact.type === 'VAR_DECISION' && fact.minute === event.minute && fact.side === side);
    if (rows.length !== 1 || decisions.length !== 1 || decisions[0].type !== 'VAR_DECISION'
        || decisions[0].decision !== 'overturned' || !decisions[0].shotId) return null;
    const { shotId, second } = decisions[0];
    const reviews = evidence.coreEvents.filter((fact) => fact.type === 'VAR_REVIEW_STARTED' && fact.shotId === shotId
      && fact.side === side && fact.minute === event.minute && fact.second === second);
    const disallowed = evidence.coreEvents.filter((fact) => fact.type === 'GOAL_DISALLOWED' && fact.shotId === shotId
      && fact.side === side && fact.minute === event.minute && fact.second === second);
    const confirmed = evidence.coreEvents.some((fact) => fact.type === 'GOAL_CONFIRMED' && fact.shotId === shotId);
    const resolution = uniqueResolution(evidence.coreEvents, shotId);
    if (reviews.length !== 1 || disallowed.length !== 1 || confirmed || resolution?.outcome !== 'goal'
        || resolution.second !== second) return null;
    const disallowedFact = disallowed[0] as Disallowed;
    const offside = disallowedFact.reason === 'offside';
    return { kind: 'var', minute: event.minute, side, decision: 'overturned', score: { ...evidence.visibleScore }, ...(offside ? { reason: 'offside' as const } : {}) };
  }
  // A reviewed-and-confirmed goal is a goal row in the current engine. Its
  // score/scene are still withheld until the goal route has been revealed.
  if (!isConfirmedGoal(event) || !event.scorerId || !goalMoment(event, evidence)) return null;
  const rows = evidence.events.filter((row) => isConfirmedGoal(row) && row.minute === event.minute
    && row.side === side && row.scorerId === event.scorerId);
  const goals = evidence.coreEvents.filter((fact) => fact.type === 'GOAL_CONFIRMED' && fact.minute === event.minute
    && fact.side === side && fact.scorerId === event.scorerId);
  if (rows.length !== 1 || goals.length !== 1 || goals[0].type !== 'GOAL_CONFIRMED') return null;
  const { shotId, second } = goals[0];
  const decisions = evidence.coreEvents.filter((fact) => fact.type === 'VAR_DECISION' && fact.shotId === shotId);
  const reviews = evidence.coreEvents.filter((fact) => fact.type === 'VAR_REVIEW_STARTED' && fact.shotId === shotId
    && fact.side === side && fact.minute === event.minute && fact.second === second);
  const resolution = uniqueResolution(evidence.coreEvents, shotId);
  if (decisions.length !== 1 || decisions[0].type !== 'VAR_DECISION' || decisions[0].decision !== 'confirmed'
      || decisions[0].side !== side || decisions[0].second !== second || reviews.length !== 1
      || resolution?.outcome !== 'goal' || resolution.second !== second
      || evidence.coreEvents.some((fact) => fact.type === 'GOAL_DISALLOWED' && fact.shotId === shotId)) return null;
  return { kind: 'var', minute: event.minute, side, decision: 'confirmed', score: { ...evidence.visibleScore } };
}

function cardMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (event.kind !== 'card' || !knownSide(event.side) || !event.playerId || !uniqueRow(event, evidence)) return null;
  const side = event.side, color = isRedCard(event) ? 'red' : isYellowCard(event) ? 'yellow' : null;
  if (!color) return null;
  const facts = evidence.coreEvents.filter((fact) => ((fact.type === 'RED_CARD' && color === 'red') || (fact.type === 'YELLOW_CARD' && color === 'yellow'))
    && fact.minute === event.minute && fact.side === side && fact.playerId === event.playerId);
  const rows = evidence.events.filter((row) => row.kind === 'card' && row.minute === event.minute && row.side === side
    && row.playerId === event.playerId && (color === 'red' ? isRedCard(row) : isYellowCard(row)));
  if (facts.length !== 1 || rows.length !== 1) return null;
  // A second-yellow dismissal records BOTH facts but emits a red-card row.
  if (color === 'yellow' && evidence.coreEvents.some((fact) => fact.type === 'RED_CARD' && fact.reason === 'second_yellow'
      && fact.side === side && fact.playerId === event.playerId && fact.second === facts[0].second)) return null;
  return { kind: 'card', minute: event.minute, side, color, actor: playerFor(evidence, side, event.playerId) };
}

function injuryMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (event.kind !== 'injury' || !knownSide(event.side) || !event.playerId || !uniqueRow(event, evidence)
      || event.anim?.eventType !== 'injury' || event.anim.actors?.[0] !== event.playerId
      || event.anim.attackingTeamId !== (event.side === 'home' ? evidence.homeId : evidence.awayId)
      || !event.text.startsWith('Sakatlık: ') || !event.text.includes('oyuna devam edemiyor')) return null;
  return { kind: 'injury', minute: event.minute, side: event.side, actor: playerFor(evidence, event.side, event.playerId) };
}

/** The award row reveals only the restart and its taker, never the shot or
 * goalkeeper already resolved later in the same engine step. */
function restartAwardMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (!knownSide(event.side) || !event.playerId || !uniqueRow(event, evidence)) return null;
  const side = event.side, taker = playerFor(evidence, side, event.playerId);
  if (!taker) return null;
  const restart: RestartType | null = event.kind === 'info' && event.text === `Hakem penaltı verdi — ${taker.name} beyaz noktada.` ? 'penalty'
    : event.kind === 'info' && event.text === `Hakem serbest vuruş verdi — ${taker.name} kullanacak.` ? 'free_kick'
      : event.kind === 'chance' && event.text === `Korner: ${taker.name} topun başında.` ? 'corner' : null;
  if (!restart) return null;
  const facts = evidence.coreEvents.filter((fact) => fact.type === 'RESTART_AWARDED' && fact.minute === event.minute
    && fact.side === side && fact.restartType === restart && fact.takerId === event.playerId);
  const rows = evidence.events.filter((row) => row.minute === event.minute && row.side === side && row.playerId === event.playerId
    && row.kind === event.kind && row.text === event.text);
  if (facts.length !== 1 || rows.length !== 1) return null;
  return { kind: restart === 'penalty' ? 'penalty' : 'setpiece', minute: event.minute, side, restart,
    phase: 'awarded', taker, shooter: null, goalkeeper: null, outcome: null };
}

const restartWord = (restart: RestartType) => restart === 'penalty' ? 'penaltı' : restart === 'free_kick' ? 'serbest vuruş' : 'korner';

/** Match a result only when its own already-revealed raw row describes it.
 * The engine has no presentation shot ID, so ambiguous results are skipped. */
function resultRowMatches(event: DemoMatchEvent, shot: Shot, resolution: Resolution, evidence: MomentEvidence): boolean {
  if (event.minute !== shot.minute || event.anim || shot.shotType === 'open_play' || shot.shotType === 'counter'
      || resolution.minute !== shot.minute || resolution.second !== shot.second) return false;
  const shooter = playerFor(evidence, shot.side, shot.shooterId);
  if (!shooter) return false;
  const word = restartWord(shot.shotType);
  const text = event.text.toLocaleLowerCase('tr-TR');
  if (resolution.outcome === 'goal') {
    return isConfirmedGoal(event) && event.side === shot.side && event.scorerId === shot.shooterId && text.includes(word)
      && evidence.coreEvents.filter((fact) => fact.type === 'GOAL_CONFIRMED' && fact.shotId === shot.shotId
        && fact.side === shot.side && fact.scorerId === shot.shooterId && fact.second === shot.second).length === 1
      && !evidence.coreEvents.some((fact) => (fact.type === 'GOAL_DISALLOWED' && fact.shotId === shot.shotId)
        || (fact.type === 'VAR_DECISION' && fact.shotId === shot.shotId && fact.decision === 'overturned'));
  }
  if (resolution.outcome === 'save') {
    if (event.kind !== 'save' || event.side !== otherSide(shot.side)) return false;
    // Old saves can name an inactive statistical keeper; use it only to match
    // the row, never as the active goalkeeper shown in the illustration.
    if (event.playerId && event.playerId !== (shot.goalkeeperId ?? shot.keeperOfRecordId)) return false;
    return text.includes(word) || event.text === `${shooter.name} vurdu; vuruş kurtarıldı.`;
  }
  if (event.side !== shot.side) return false;
  if (resolution.outcome === 'blocked') return event.kind === 'chance' && event.text === `${shooter.name} vuruşu savunmadan döndü.`;
  if (resolution.outcome === 'off_target') return event.kind === 'info' && event.text === `${shooter.name} vuruşu kaleyi bulmadı.`;
  if (resolution.outcome === 'woodwork') {
    const direct = `${shooter.name} ${shot.shotType === 'penalty' ? 'penaltıyı' : shot.shotType === 'corner' ? 'korneri' : 'serbest vuruşu'} direğe gönderdi.`;
    const delivered = `${shooter.name} kornerden gelen topu direğe gönderdi.`;
    return event.kind === 'info' && (event.text === direct || (shot.shotType === 'corner' && event.text === delivered));
  }
  return false;
}

function restartResultMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (!uniqueRow(event, evidence)) return null;
  const matches = evidence.coreEvents.flatMap((fact) => {
    if (fact.type !== 'SHOT' || fact.shotType === 'open_play' || fact.shotType === 'counter') return [];
    const resolution = uniqueResolution(evidence.coreEvents, fact.shotId);
    if (!resolution || !resultRowMatches(event, fact, resolution, evidence)) return [];
    const restarts = evidence.coreEvents.filter((restart): restart is Restart => restart.type === 'RESTART_AWARDED'
      && restart.second === fact.second && restart.minute === fact.minute && restart.side === fact.side
      && restart.restartType === fact.shotType && (restart.takerId === fact.shooterId
        || (fact.shotType === 'corner' && restart.takerId === fact.assisterId)));
    return restarts.length === 1 ? [{ shot: fact, resolution, restart: restarts[0] }] : [];
  });
  if (matches.length !== 1) return null;
  const { shot, resolution, restart } = matches[0];
  if (evidence.events.filter((row) => resultRowMatches(row, shot, resolution, evidence)).length !== 1) return null;
  // A single shot ID and single restart must not be reused by another result.
  if (evidence.coreEvents.filter((fact) => fact.type === 'SHOT' && fact.shotId === shot.shotId).length !== 1
      || evidence.coreEvents.filter((fact) => fact.type === 'RESTART_AWARDED' && fact.minute === restart.minute
        && fact.second === restart.second && fact.side === restart.side && fact.restartType === restart.restartType).length !== 1) return null;
  const activeKeeper = shot.goalkeeperId && (resolution.outcome !== 'save' || resolution.goalkeeperId === shot.goalkeeperId)
    ? playerFor(evidence, otherSide(shot.side), shot.goalkeeperId) : null;
  return { kind: restart.restartType === 'penalty' ? 'penalty' : 'setpiece', minute: event.minute, side: shot.side,
    restart: restart.restartType, phase: 'resolved', taker: playerFor(evidence, shot.side, restart.takerId),
    shooter: playerFor(evidence, shot.side, shot.shooterId), goalkeeper: activeKeeper, outcome: resolution.outcome };
}

/** The clearance row explicitly records that a corner produced no shot. */
function cornerClearanceMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (event.kind !== 'info' || !knownSide(event.side) || !event.playerId || !uniqueRow(event, evidence)) return null;
  const defender = playerFor(evidence, event.side, event.playerId);
  if (!defender || event.text !== `${defender.name} korneri uzaklaştırdı; şut çıkmadı.`) return null;
  const controls = evidence.coreEvents.filter((fact) => fact.type === 'BALL_CONTROL' && fact.minute === event.minute
    && fact.side === event.side && fact.playerId === event.playerId && fact.reason === 'corner_clearance');
  if (controls.length !== 1 || controls[0].type !== 'BALL_CONTROL') return null;
  const attacking = otherSide(event.side), second = controls[0].second;
  const restarts = evidence.coreEvents.filter((fact): fact is Restart => fact.type === 'RESTART_AWARDED' && fact.restartType === 'corner'
    && fact.side === attacking && fact.minute === event.minute && fact.second === second);
  if (restarts.length !== 1 || evidence.coreEvents.some((fact) => fact.type === 'SHOT' && fact.shotType === 'corner'
      && fact.side === attacking && fact.second === second)) return null;
  return { kind: 'setpiece', minute: event.minute, side: attacking, restart: 'corner', phase: 'resolved',
    taker: playerFor(evidence, attacking, restarts[0].takerId), shooter: null, goalkeeper: null, outcome: 'no_shot' };
}

const completedSub = (row: DemoMatchEvent) => row.kind === 'sub' && row.text.includes(' ≠ ')
  && /^(Değişiklik: |Teknik direktör kararı: )/.test(row.text) && row.text.includes(' oyunda');
const pairInRow = (row: DemoMatchEvent, outgoing: PlayerRef, incoming: PlayerRef) => {
  const pair = `${outgoing.name} ≠ ${incoming.name} oyunda`;
  return row.text.startsWith(`Değişiklik: ${pair}`) || row.text.startsWith(`Teknik direktör kararı: ${pair}`);
};

function subMoment(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (!knownSide(event.side) || !completedSub(event)) return null;
  const side = event.side;
  const facts = evidence.coreEvents.filter((fact): fact is Substitution => fact.type === 'SUBSTITUTION'
    && fact.minute === event.minute && fact.side === side);
  const rows = evidence.events.filter((row) => completedSub(row) && row.minute === event.minute && row.side === side);
  // Queued/failed requests are not substitutions. In a legacy or inconsistent
  // batch, refuse to guess which extra row corresponds to a recorded change.
  if (!facts.length || rows.length !== facts.length) return null;
  const matches = facts.flatMap((fact) => {
    const outgoing = playerFor(evidence, side, fact.playerOutId), incoming = playerFor(evidence, side, fact.playerInId);
    return outgoing && incoming && outgoing.id !== incoming.id && pairInRow(event, outgoing, incoming) ? [{ outgoing, incoming }] : [];
  });
  const match = matches.length === 1 && rows.filter((row) => pairInRow(row, matches[0].outgoing, matches[0].incoming)).length === 1
    ? matches[0] : null;
  return { kind: 'sub', minute: event.minute, side, outgoing: match?.outgoing ?? null, incoming: match?.incoming ?? null };
}

/** Call only for a newly revealed event (never an in-flight goal or restored row). */
export function momentForRevealedEvent(event: DemoMatchEvent, evidence: MomentEvidence): MatchMoment | null {
  if (event.kind === 'var') return varMoment(event, evidence);
  if (event.kind === 'card') return cardMoment(event, evidence);
  if (event.kind === 'injury') return injuryMoment(event, evidence);
  const restart = restartAwardMoment(event, evidence) ?? restartResultMoment(event, evidence) ?? cornerClearanceMoment(event, evidence);
  if (restart) return restart;
  if (event.kind === 'goal') return varMoment(event, evidence) ?? goalMoment(event, evidence);
  if (event.kind === 'save') return saveMoment(event, evidence);
  if (event.kind === 'sub') return subMoment(event, evidence);
  return null;
}

export function finalWhistleMoment(score: Readonly<Score>, side: MatchSide): MatchMoment | null {
  if (!validScore(score)) return null;
  const ours = score[side], theirs = score[otherSide(side)];
  return { kind: 'fulltime', side, outcome: ours > theirs ? 'win' : ours < theirs ? 'loss' : 'draw', score: { ...score } };
}

export const WEATHER_LABEL: Record<Weather, string> = {
  acik: 'Açık', yagmur: 'Yağmur', sicak: 'Sıcak', 'rüzgar': 'Rüzgâr', kotuZemin: 'Kötü zemin',
};

/** Capacity/level come from completed development records, not estimated attendance. */
export function stadiumIdentity(home: Club, away: Club, development: ClubDevelopment | undefined, engineDerby: boolean, weather: Weather) {
  const status = stadiumStatus(home, development);
  const linked = home.rivalIds.includes(away.id) || away.rivalIds.includes(home.id);
  const sharedName = linked && home.derby && home.derby === away.derby ? home.derby : undefined;
  const direct = home.derby === away.id || away.derby === home.id;
  const derby = engineDerby || !!sharedName || direct;
  return { stadium: home.stadium, ...status, derby, derbyName: sharedName || (derby ? 'Derbi' : null), weather, weatherLabel: WEATHER_LABEL[weather] ?? 'Hava bilinmiyor' };
}

/** Season flags and recorded winners must both agree; promotion is not a trophy. */
export function wonSeasonTrophies(args: { clubId: string; recordClubId: string; champion: boolean; championId: string; cupWon: boolean; cupWinnerId: string | null }): string[] {
  if (args.recordClubId !== args.clubId) return [];
  const trophies: string[] = [];
  if (args.champion && args.championId === args.clubId) trophies.push('Lig Şampiyonluğu');
  if (args.cupWon && args.cupWinnerId === args.clubId) trophies.push('Miras Kupası');
  return trophies;
}
