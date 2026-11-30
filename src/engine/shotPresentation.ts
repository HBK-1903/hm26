// Read-only projection of resolved shot facts into the match presentation.
// The original events, RNG, core log and saved live checkpoint remain unchanged.
import type { DemoMatchEvent } from '../store/game';
import type { CoreMatchEvent, ShotOutcome } from './core/types';
import { ZONE_XY } from './zones';
import { isConfirmedGoal } from './matchPresentation';

export interface ShotPresentationEvidence {
  coreEvents: readonly CoreMatchEvent[];
  playerName?: (id: string) => string | undefined;
}

type MatchSide = 'home' | 'away';
const keyFor = (minute: number, side: MatchSide, shooter: string, zone: string) =>
  JSON.stringify([minute, side, shooter, zone]);

/** These animation shapes are attached by the open-play shot branch only. */
function isOpenPlayShot(event: DemoMatchEvent): boolean {
  const anim = event.anim;
  if (!anim || !['shot', 'woodwork', 'volley'].includes(anim.eventType)) return false;
  return (event.kind === 'chance' && anim.outcome === 'miss')
    || (event.kind === 'goal' && anim.outcome === 'goal')
    || (event.kind === 'save' && anim.outcome === 'save');
}

function isOpenPlayMiss(event: DemoMatchEvent): boolean {
  return isOpenPlayShot(event) && event.kind === 'chance' && event.anim?.outcome === 'miss';
}

function presentationKey(event: DemoMatchEvent): string | null {
  const actor = event.anim?.actors?.[0];
  const path = event.anim?.path ?? event.path;
  const zone = path?.[path.length - 1];
  if (!Number.isFinite(event.minute) || (event.side !== 'home' && event.side !== 'away')
      || typeof actor !== 'string' || !actor || typeof zone !== 'string'
      || !Object.prototype.hasOwnProperty.call(ZONE_XY, zone)) return null;
  return keyFor(event.minute, event.side, actor, zone);
}

function nameFor(id: string | undefined, nameOf?: ShotPresentationEvidence['playerName']): string | undefined {
  return id && nameOf ? nameOf(id)?.trim() || undefined : undefined;
}

function shotText(event: DemoMatchEvent, outcome: 'off_target' | 'woodwork' | null, nameOf?: ShotPresentationEvidence['playerName']): string {
  const name = nameFor(event.anim?.actors?.[0], nameOf);
  const lead = name ? `${name} şutunu çekti` : 'Şut çekildi';
  if (outcome === 'woodwork') return `${lead}; top direğe çarptı.`;
  if (outcome === 'off_target') return `${lead}; top kaleyi bulmadı.`;
  return `${lead}; sonucun ayrıntısı doğrulanamadı.`;
}

function goalText(event: DemoMatchEvent, nameOf?: ShotPresentationEvidence['playerName']): string {
  const scorer = nameFor(event.scorerId, nameOf);
  const assister = event.assisterId !== event.scorerId ? nameFor(event.assisterId, nameOf) : undefined;
  const goal = scorer ? `GOL! ${scorer} golü attı.` : 'GOL! Top ağlarla buluştu.';
  return assister ? `${goal} Asist: ${assister}.` : goal;
}

function saveText(event: DemoMatchEvent, goalkeeperId: string | undefined, nameOf?: ShotPresentationEvidence['playerName']): string {
  const shooterId = event.anim?.actors?.[0];
  const shooter = nameFor(shooterId, nameOf);
  const keeper = goalkeeperId !== shooterId ? nameFor(goalkeeperId, nameOf) : undefined;
  const lead = shooter ? `${shooter} şutunu çekti` : 'Şut çekildi';
  return keeper ? `${lead}; ${keeper} kurtardı.` : `${lead}; şut kurtarıldı.`;
}

/**
 * A legacy presentation event has no shot ID. Match it to a core shot only if
 * minute, attacking side, shooter and recorded final zone identify exactly one
 * event on BOTH sides. Missing or ambiguous evidence is presented neutrally.
 * This is deliberately stricter than pairing by minute or guessing by order.
 */
export function projectShotPresentations(
  events: readonly DemoMatchEvent[],
  evidence?: ShotPresentationEvidence,
): DemoMatchEvent[] {
  type Resolution = { outcome: ShotOutcome; goalkeeperId?: string };
  const resolutions = new Map<string, Resolution | null>();
  for (const event of evidence?.coreEvents ?? []) {
    if (event.type !== 'SHOT_RESOLVED') continue;
    resolutions.set(event.shotId, resolutions.has(event.shotId) ? null : { outcome: event.outcome, goalkeeperId: event.goalkeeperId });
  }

  const shotsByKey = new Map<string, (Resolution | null)[]>();
  for (const event of evidence?.coreEvents ?? []) {
    if (event.type !== 'SHOT' || event.shotType !== 'open_play' || !event.zone
        || !Object.prototype.hasOwnProperty.call(ZONE_XY, event.zone)) continue;
    const key = keyFor(event.minute, event.side, event.shooterId, event.zone);
    const shots = shotsByKey.get(key) ?? [];
    shots.push(resolutions.get(event.shotId) ?? null);
    shotsByKey.set(key, shots);
  }

  const presentationsByKey = new Map<string, number>();
  for (const event of events) {
    if (!isOpenPlayShot(event)) continue;
    const key = presentationKey(event);
    if (key) presentationsByKey.set(key, (presentationsByKey.get(key) ?? 0) + 1);
  }
  const matchingResolution = (event: DemoMatchEvent): Resolution | null => {
    const key = presentationKey(event);
    const candidates = key ? shotsByKey.get(key) : undefined;
    return key && presentationsByKey.get(key) === 1 && candidates?.length === 1 ? candidates[0] : null;
  };

  return events.map((event) => {
    if (isOpenPlayMiss(event)) {
      const resolved = matchingResolution(event)?.outcome;
      const outcome = resolved === 'woodwork' || resolved === 'off_target' ? resolved : null;
      const { visualEvent: _oldVisual, visualActors: _oldActors, ...base } = event;
      const actors = event.anim?.actors;
      return {
        ...base,
        text: shotText(event, outcome, evidence?.playerName),
        anim: { ...event.anim!, eventType: outcome === 'woodwork' ? 'woodwork' : 'shot' },
        ...(outcome === 'woodwork' ? { visualEvent: 'woodwork' as const, ...(actors?.length ? { visualActors: [...actors] } : {}) } : {}),
      };
    }

    // A goal/save is already an explicit recorded outcome. The old text also
    // asserted an unrecorded shot direction, power or keeper technique, and a
    // hash could invent a volley. Keep known scorer/assist and only name the
    // active goalkeeper when the shot has a unique matching core resolution.
    if (isOpenPlayShot(event) && (event.kind === 'save' || isConfirmedGoal(event))) {
      const resolved = matchingResolution(event);
      const goalkeeper = resolved?.outcome === 'save' ? resolved.goalkeeperId : undefined;
      const { visualEvent, visualActors, ...base } = event;
      const safeVisual = visualEvent !== 'volley' && visualEvent !== 'woodwork' ? visualEvent : undefined;
      return {
        ...base,
        text: event.kind === 'goal' ? goalText(event, evidence?.playerName) : saveText(event, goalkeeper, evidence?.playerName),
        anim: { ...event.anim!, eventType: 'shot' },
        ...(safeVisual ? { visualEvent: safeVisual, ...(visualActors ? { visualActors } : {}) } : {}),
      };
    }
    return event;
  });
}
