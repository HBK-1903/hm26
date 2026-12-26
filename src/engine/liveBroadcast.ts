// Presentation-only scheduling and recovery. No engine result or save schema is changed.
import type { DemoMatchEvent } from '../store/game';
import type { PitchEvent } from '../components/assets/PhaserPitch';
import type { CoreMatchEvent } from './core/types';
import { presentationDelayMs, type PresentationSpeed } from './adapters/liveProjection';
import { isConfirmedGoal, isRedCard, isYellowCard } from './matchPresentation';
import { ZONE_XY, type ZoneId } from './zones';
import { copyPossessionTrace, validPossessionTrace, type PossessionTrace } from './possessionTrace';

/** Compare only the documented event fields, independent of JSON key order. */
function eventIdentity(event: DemoMatchEvent): string {
  const anim = event.anim;
  return JSON.stringify([
    event.minute, event.kind, event.text, event.side ?? null, event.path ?? null,
    event.playerId ?? null, event.scorerId ?? null, event.assisterId ?? null,
    event.visualEvent ?? null, event.visualActors ?? null,
    anim ? [anim.eventType, anim.attackingTeamId ?? null, anim.outcome ?? null, anim.path ?? null, anim.actors ?? null] : null,
  ]);
}

/** Recover only an injury whose latest actual incident has already been shown.
 * A saved view can omit the current broadcast suffix, so an earlier injury of
 * the same player must not cause a newer, unseen incident to be revealed. */
export function recoverRevealedInjury(
  shown: readonly DemoMatchEvent[], engineEvents: readonly DemoMatchEvent[],
  awaiting: readonly string[], side: 'home' | 'away', excluded?: DemoMatchEvent | null,
): DemoMatchEvent | null {
  const waiting = new Set(awaiting);
  if (waiting.size === 0) return null;
  // These stable fields also work when an older saved view omitted animation
  // metadata. Count identical incidents rather than assuming each is unique.
  const key = (event: DemoMatchEvent) => JSON.stringify([event.minute, event.text, event.side, event.playerId]);
  const lastByPlayer = new Map<string, string>();
  const actualCounts = new Map<string, number>();
  for (const event of engineEvents) {
    if (event.kind !== 'injury' || event.side !== side || !event.playerId || !waiting.has(event.playerId) || event.anim?.eventType !== 'injury') continue;
    const id = key(event);
    lastByPlayer.set(event.playerId, id);
    actualCounts.set(id, (actualCounts.get(id) ?? 0) + 1);
  }
  const shownCounts = new Map<string, number>();
  for (const event of shown) {
    if (event.kind !== 'injury' || event.side !== side || !event.playerId || !waiting.has(event.playerId)) continue;
    const id = key(event);
    shownCounts.set(id, (shownCounts.get(id) ?? 0) + 1);
  }
  for (let i = shown.length - 1; i >= 0; i--) {
    const event = shown[i];
    if (event.kind !== 'injury' || event.side !== side || !event.playerId || !waiting.has(event.playerId)) continue;
    // An explicitly dismissed, incomplete old notification must not instantly
    // reopen under the same text just because its feed row has a player ID.
    if (excluded?.kind === 'injury' && excluded.minute === event.minute && excluded.text === event.text) continue;
    const id = key(event);
    if (lastByPlayer.get(event.playerId) === id && (shownCounts.get(id) ?? 0) >= (actualCounts.get(id) ?? 1)) return event;
  }
  return null;
}

export interface BroadcastRecovery {
  pending: DemoMatchEvent[];
  status: 'complete' | 'partial' | 'ambiguous';
  /** The last shown batch row, even when a manager/coach note followed it. */
  lastPresented?: DemoMatchEvent;
}

/**
 * The existing v1 view already stores the lines revealed to the player. On
 * restore, compare them with ONLY the last replayed engine step. Recover a
 * remaining suffix when the prefix can be identified without guessing. Older
 * checkpoints normally contain the complete batch and are not replayed.
 *
 * Identical events outside the last step, a missing first line, or a view that
 * is not a prefix normally make identity ambiguous. The one safe exception is
 * a sided goal at the start of the batch, anchored by an earlier unique event:
 * a new checkpoint can be written while that goal's route is in flight. Never
 * guess when that anchor is absent. No cursor is added to the checkpoint.
 */
export function recoverPendingBroadcast(
  shown: readonly DemoMatchEvent[], allEngineEvents: readonly DemoMatchEvent[],
  lastStep: { beforeEventCount: number; events: readonly DemoMatchEvent[] } | undefined,
): BroadcastRecovery {
  const batch = lastStep?.events ?? [];
  if (!lastStep || batch.length === 0 || (batch.length === 1 && !isConfirmedGoal(batch[0]))) return { pending: [], status: 'complete' };
  const start = lastStep.beforeEventCount;
  if (!Number.isSafeInteger(start) || start < 0 || start + batch.length > allEngineEvents.length) return { pending: [], status: 'ambiguous' };
  const keys = batch.map(eventIdentity);
  if (keys.some((key, index) => key !== eventIdentity(allEngineEvents[start + index]))) return { pending: [], status: 'ambiguous' };
  const keySet = new Set(keys);
  if (allEngineEvents.some((event, index) => (index < start || index >= start + batch.length) && keySet.has(eventIdentity(event)))) {
    return { pending: [], status: 'ambiguous' };
  }
  // Keep the original view object reference for the active cue. UI-only notes
  // can follow it without becoming the match event restored on the pitch.
  const visible = shown.filter((event) => keySet.has(eventIdentity(event)));
  if (visible.length === 0) {
    // A new goal may be in flight before its first line is revealed. Recover
    // it only when a unique earlier engine event anchors the saved view, the
    // first batch row is an actual sided goal, and the batch has no collisions.
    // This also works for a one-row goal step without adding a save cursor.
    const shownKeys = new Set(shown.map(eventIdentity));
    const prior = allEngineEvents.slice(0, start).map(eventIdentity);
    const counts = new Map<string, number>();
    for (const event of allEngineEvents) {
      const key = eventIdentity(event);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const anchored = prior.some((key) => shownKeys.has(key) && counts.get(key) === 1);
    if (anchored && isConfirmedGoal(batch[0]) && (batch[0].side === 'home' || batch[0].side === 'away')) {
      return { pending: [...batch], status: 'partial' };
    }
    return { pending: [], status: 'ambiguous' };
  }
  if (visible.length > keys.length || visible.some((event, index) => eventIdentity(event) !== keys[index])) {
    return { pending: [], status: 'ambiguous' };
  }
  return visible.length === keys.length
    ? { pending: [], status: 'complete' }
    : { pending: batch.slice(visible.length), status: 'partial', lastPresented: visible[visible.length - 1] };
}

/** Withhold only known, not-yet-presented goals; never alter the engine score. */
export function broadcastScore(
  engine: Readonly<{ home: number; away: number }>, unshown: readonly DemoMatchEvent[],
): { home: number; away: number } {
  const waiting = { home: 0, away: 0 };
  for (const event of unshown) {
    if (!isConfirmedGoal(event)) continue;
    if (event.side !== 'home' && event.side !== 'away') return { ...engine };
    waiting[event.side]++;
  }
  // An inconsistent old/corrupt-looking view is not a reason to invent a score.
  if (waiting.home > engine.home || waiting.away > engine.away) return { ...engine };
  return { home: engine.home - waiting.home, away: engine.away - waiting.away };
}

/** Goals before the recorded half-time marker, not the later step's score. */
export function halftimeScoreFromFacts(events: readonly CoreMatchEvent[]): { home: number; away: number } | null {
  const score = { home: 0, away: 0 };
  for (const event of events) {
    if (event.type === 'HALF_TIME') return score;
    if (event.type === 'GOAL_CONFIRMED') score[event.side]++;
  }
  return null;
}

/** A bounded dwell per cue, scaled by the player's selected speed. */
export function liveBroadcastDwellMs(
  event: DemoMatchEvent | undefined, speed: PresentationSpeed,
  coreEvents: readonly CoreMatchEvent[] = [], elapsedSeconds?: number,
): number {
  const base = presentationDelayMs(speed);
  if (!event) return base;
  const dramatic = event.kind === 'goal' || event.kind === 'save' || event.kind === 'card'
    || event.kind === 'var' || event.kind === 'injury' || event.anim?.eventType === 'shot'
    || event.anim?.eventType === 'woodwork' || event.anim?.eventType === 'line_clearance';
  const minimum = dramatic ? ({ x1: 950, x2: 500, x4: 240 } as const)[speed] : base;
  // A verified recovery/backpass deserves a little time to read, but stays
  // shorter than a decisive event at each speed. Unverified info is unchanged.
  const signal = recordedPossessionSignal(event, coreEvents, elapsedSeconds);
  const possession = signal === 'backpass' ? ({ x1: 700, x2: 320, x4: 200 } as const)[speed]
    : signal === 'press' ? ({ x1: 700, x2: 320, x4: 160 } as const)[speed] : 0;
  // Phaser's segment budget is based on the same speed. A malformed long path
  // is not drawn at all and must not stall playback either. Live playback also
  // waits for actual cue completion if rendering exceeds this nominal dwell.
  const zones = recordedCueZones(event);
  const segments = zones?.length ?? 0;
  const motionBudget = segments > 1 ? Math.min(900, Math.max(base * (dramatic ? 1.3 : 0.9), segments * 45)) : 0;
  return Math.ceil(Math.max(base, minimum, possession, motionBudget));
}

/** Never draw a partial/unknown route or borrow another event's actors/height. */
export function recordedCueZones(event: DemoMatchEvent): ZoneId[] | undefined {
  if (event.side !== 'home' && event.side !== 'away') return undefined;
  for (const candidate of [event.path, event.anim?.path]) {
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.length <= 12
        && candidate.every((zone) => typeof zone === 'string' && Object.prototype.hasOwnProperty.call(ZONE_XY, zone))) {
      return [...candidate] as ZoneId[];
    }
  }
  return undefined;
}

/**
 * v4 does not persist a presentation-event ID. Recognise its two possession
 * cues only when the complete recorded shape AND exactly one core fact agree at
 * the current simulation second. Old/ambiguous rows stay ordinary information;
 * text, earlier minutes and other players are never used to guess a cue.
 */
export function recordedPossessionSignal(
  event: DemoMatchEvent, coreEvents: readonly CoreMatchEvent[], elapsedSeconds?: number,
): PitchEvent['signal'] {
  if (!Number.isSafeInteger(elapsedSeconds) || (elapsedSeconds ?? -1) < 0 || event.kind !== 'info'
      || (event.side !== 'home' && event.side !== 'away') || event.anim?.eventType !== 'routine'
      || !event.playerId || !Array.isArray(event.path) || !Array.isArray(event.anim.path)) return undefined;
  const path = recordedCueZones(event), actors = event.anim.actors;
  if (!path || event.path.length !== path.length || event.path.some((zone, index) => zone !== path[index])
      || event.anim.path.length !== path.length || event.anim.path.some((zone, index) => zone !== path[index])
      || !Array.isArray(actors) || actors[0] !== event.playerId) return undefined;
  const candidates = coreEvents.filter((fact) => {
    if ((fact.type !== 'PRESS_RECOVERY' && fact.type !== 'BACKPASS_COMPLETED')
        || fact.second !== elapsedSeconds || fact.minute !== event.minute || fact.side !== event.side) return false;
    if (fact.type === 'PRESS_RECOVERY') return path.length === 1 && path[0] === fact.zone
      && actors.length === 1 && actors[0] === fact.playerId && !!fact.dispossessedId && fact.dispossessedId !== fact.playerId;
    if (fact.type === 'BACKPASS_COMPLETED') return path.length === 2 && path[0] === fact.fromZone && path[1] === fact.toZone
      && actors.length === 2 && actors[0] === fact.passerId && actors[1] === fact.receiverId && !!fact.receiverId && fact.receiverId !== fact.passerId;
    return false;
  });
  return candidates.length === 1 ? (candidates[0].type === 'PRESS_RECOVERY' ? 'press' : 'backpass') : undefined;
}

/** Attach a transient chain only to its own recorded cue. A verified backpass
 * can identify one action of a longer chain; other partial matches are unsafe. */
export function possessionTraceForEvent(
  event: DemoMatchEvent, trace: PossessionTrace | null, coreEvents: readonly CoreMatchEvent[], elapsedSeconds?: number,
): PossessionTrace | null {
  if (!validPossessionTrace(trace) || event.side !== trace.side) return null;
  const path = recordedCueZones(event);
  if (!path) return null;
  const samePath = (candidate: readonly unknown[]) => candidate.length === path.length && candidate.every((zone, index) => zone === path[index]);
  // Do not select one of two contradictory versions of the event's route.
  if ((event.path !== undefined && (!Array.isArray(event.path) || !samePath(event.path)))
      || (event.anim?.path !== undefined && (!Array.isArray(event.anim.path) || !samePath(event.anim.path)))) return null;
  const signal = recordedPossessionSignal(event, coreEvents, elapsedSeconds);
  if (event.kind === 'info' && event.anim?.eventType === 'routine' && event.anim.actors?.length === 2) {
    if (signal !== 'backpass') return null;
    const actors = event.anim.actors;
    const matches = trace.actions.filter((action) => action.fromZone === path[0] && action.toZone === path[1]
      && action.fromId === actors[0] && action.toId === actors[1] && action.intent === 'backpass');
    if (matches.length !== 1) return null;
    return { side: trace.side, path: [...path], actions: [{ ...matches[0] }] };
  }
  return samePath(trace.path) ? copyPossessionTrace(trace) : null;
}

/** The caller supplies the shot-fact-corrected event, not the raw checkpoint row. */
export function pitchCueForEvent(
  event: DemoMatchEvent, sequence: number, reduceMotion: boolean, coreEvents: readonly CoreMatchEvent[], elapsedSeconds?: number,
): PitchEvent {
  const cancelledGoal = event.kind === 'goal' && !isConfirmedGoal(event);
  const kind: PitchEvent['kind'] = !cancelledGoal && (event.kind === 'goal' || event.kind === 'save' || event.kind === 'card'
    || event.kind === 'var' || event.kind === 'chance' || event.kind === 'injury' || event.kind === 'sub' || event.kind === 'half') ? event.kind : 'info';
  // A legacy/corrupt-looking cancelled goal is not a confirmed goal cue.
  let action = cancelledGoal ? undefined : event.anim?.eventType ?? event.visualEvent;
  // Older hash-based labels did not record a volley or a brawl. A free-kick
  // label on a foul may actually precede a penalty; require a unique restart.
  if (action === 'volley' || action === 'brawl') action = undefined;
  if (action === 'woodwork' && !(event.kind === 'chance' && event.anim?.outcome === 'miss')) action = undefined;
  if (action === 'line_clearance' && !(event.kind === 'chance' && event.anim?.outcome === 'clearance')) action = undefined;
  if (action === 'free_kick') {
    const restarts = coreEvents.filter((fact) => fact.type === 'RESTART_AWARDED' && fact.minute === event.minute && fact.side === event.side);
    if (restarts.length !== 1 || restarts[0].type !== 'RESTART_AWARDED' || restarts[0].restartType !== 'free_kick') action = undefined;
  }
  return {
    path: recordedCueZones(event), kind, side: event.side === 'home' || event.side === 'away' ? event.side : undefined,
    signal: recordedPossessionSignal(event, coreEvents, elapsedSeconds),
    color: isRedCard(event) ? '#ef4444' : isYellowCard(event) ? '#f3c64e' : undefined,
    actors: event.anim?.actors ?? event.visualActors,
    actionType: action, minute: event.minute, sequence, reduceMotion,
  };
}

/* ───────── Kritik anlarda yavaşlatma (presentation only) ─────────
 * Classifies a recorded broadcast event for pacing. Nothing here changes the
 * engine, a save, a statistic or the RNG: it only decides how long a cue is shown
 * and at what playback rate. */
export type CriticalMomentKind = 'goal' | 'save' | 'shot' | 'woodwork' | 'penalty' | 'var' | 'red';
/** Playback rate while a strike (shot, woodwork, penalty) is on screen. */
export const CRITICAL_STRIKE_RATE = 0.7;

export function criticalMomentKind(event: DemoMatchEvent | undefined, coreEvents: readonly CoreMatchEvent[] = []): CriticalMomentKind | null {
  if (!event) return null;
  if (event.kind === 'goal') return 'goal';
  if (event.kind === 'save') return 'save';
  if (event.kind === 'var') return 'var';
  if (event.kind === 'card' && isRedCard(event)) return 'red';
  if (event.anim?.eventType === 'woodwork' || event.visualEvent === 'woodwork') return 'woodwork';
  if (event.anim?.eventType === 'shot') return 'shot';
  // A penalty is a restart the engine recorded for this side and minute.
  if (coreEvents.some((fact) => fact.type === 'RESTART_AWARDED' && fact.minute === event.minute && fact.side === event.side && fact.restartType === 'penalty')) return 'penalty';
  return null;
}

/** Strikes slow to CRITICAL_STRIKE_RATE; other critical moments drop x2/x4 to x1. */
export function isStrikeMoment(kind: CriticalMomentKind | null): boolean {
  return kind === 'shot' || kind === 'woodwork' || kind === 'penalty';
}
