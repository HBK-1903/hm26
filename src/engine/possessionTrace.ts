// A transient observation of successful actions already resolved by the match
// engine. This is never part of a save, a replay hash, statistics or a result.
import type { PassIntent, Possession } from './possession';
import { ZONE_XY, type ZoneId } from './zones';

export interface PossessionAction {
  readonly fromId: string;
  readonly toId: string;
  readonly fromZone: ZoneId;
  readonly toZone: ZoneId;
  readonly intent: PassIntent;
}
export interface PossessionTrace {
  readonly side: 'home' | 'away';
  readonly path: readonly ZoneId[];
  readonly actions: readonly PossessionAction[];
}

const intents: readonly PassIntent[] = ['distribute', 'short', 'progressive', 'switch', 'through', 'cross', 'carry', 'backpass', 'long'];
const validZone = (zone: unknown): zone is ZoneId => typeof zone === 'string' && Object.prototype.hasOwnProperty.call(ZONE_XY, zone);
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256;

/** Reject a whole inconsistent chain rather than inventing an actor or route. */
export function validPossessionTrace(value: unknown): value is PossessionTrace {
  if (!value || typeof value !== 'object') return false;
  const trace = value as PossessionTrace;
  if ((trace.side !== 'home' && trace.side !== 'away') || !Array.isArray(trace.path) || !Array.isArray(trace.actions)
      || trace.actions.length < 1 || trace.actions.length > 6 || trace.path.length !== trace.actions.length + 1
      || !trace.path.every(validZone)) return false;
  return trace.actions.every((action, index) => !!action && validId(action.fromId) && validId(action.toId)
    && action.fromZone === trace.path[index] && action.toZone === trace.path[index + 1]
    && intents.includes(action.intent) && (index === 0 || trace.actions[index - 1].toId === action.fromId));
}

/** Copy the successful chain; the goalkeeper's initial setup is not a pass. */
export function traceResolvedPossession(possession: Possession): PossessionTrace | null {
  if (!Array.isArray(possession.path) || !Array.isArray(possession.chain)
      || possession.path[0] !== possession.start || possession.path[possession.path.length - 1] !== possession.end) return null;
  const chain = [...possession.chain];
  const setup = chain[0];
  if (setup && setup.toId === null && setup.intent === 'distribute' && setup.zone === possession.start) {
    if (chain[1] && chain[1].fromId !== setup.fromId) return null;
    chain.shift();
  }
  if (possession.path.length !== chain.length + 1) return null;
  const trace: PossessionTrace = {
    side: possession.owner,
    path: [...possession.path],
    actions: chain.map((action, index) => ({
      fromId: action.fromId, toId: action.toId ?? '', fromZone: possession.path[index],
      toZone: action.zone, intent: action.intent,
    })),
  };
  return validPossessionTrace(trace) ? trace : null;
}

/** Isolate observers from the engine's own transient snapshot. */
export function copyPossessionTrace(trace: PossessionTrace | null): PossessionTrace | null {
  return trace ? { side: trace.side, path: [...trace.path], actions: trace.actions.map((action) => ({ ...action })) } : null;
}
