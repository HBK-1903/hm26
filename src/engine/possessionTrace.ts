// A transient observation of actions already resolved by the match engine. This
// is never part of a save, a replay hash, statistics or a result. Every field
// below is copied from a decision the engine already made; nothing is inferred,
// invented or drawn from the RNG for presentation.
import type { PassIntent, Possession } from './possession';
import { ZONE_XY, type ZoneId } from './zones';

export interface PossessionAction {
  readonly fromId: string;
  readonly toId: string;
  readonly fromZone: ZoneId;
  readonly toZone: ZoneId;
  readonly intent: PassIntent;
}

/** Shot outcomes that the presentation can show. `line_clearance` is a blocked shot cleared off the line. */
export type ShotVisualOutcome = 'goal' | 'save' | 'blocked' | 'line_clearance' | 'woodwork' | 'off_target';

/** Facts about the final shot of a possession, read from the step resolution. */
export interface ShotFacts {
  readonly shooterId: string;
  readonly outcome: ShotVisualOutcome;
  readonly keeperId?: string;
  readonly blockerId?: string;
  /** A goal the engine recorded and VAR then cancelled. */
  readonly overturned?: boolean;
}

/**
 * How the chain ended. `fromId` is the carrier who lost or was fouled; `byId` is
 * the defender the engine credited. Missing actors stay absent: never invented.
 * The engine does not separate interceptions from tackles or produce out-of-play
 * terminals, so those kinds are not represented here.
 */
export type PossessionTerminal =
  | { readonly kind: 'dispossessed'; readonly zone: ZoneId; readonly fromId: string; readonly byId?: string }
  | { readonly kind: 'press_turnover'; readonly zone: ZoneId; readonly fromId: string; readonly byId: string }
  | { readonly kind: 'foul'; readonly zone: ZoneId; readonly fromId?: string; readonly byId?: string }
  | ({ readonly kind: 'shot'; readonly zone: ZoneId } & ShotFacts)
  | { readonly kind: 'recycle' | 'time'; readonly zone: ZoneId };

export interface PossessionTrace {
  readonly side: 'home' | 'away';
  readonly path: readonly ZoneId[];
  readonly actions: readonly PossessionAction[];
  /** Optional and transient. Absent when the engine's ending has no verifiable actor/zone. */
  readonly terminal?: PossessionTerminal;
}

const intents: readonly PassIntent[] = ['distribute', 'short', 'progressive', 'switch', 'through', 'cross', 'carry', 'backpass', 'long'];
const shotOutcomes: readonly ShotVisualOutcome[] = ['goal', 'save', 'blocked', 'line_clearance', 'woodwork', 'off_target'];
const validZone = (zone: unknown): zone is ZoneId => typeof zone === 'string' && Object.prototype.hasOwnProperty.call(ZONE_XY, zone);
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 256;
const optionalId = (id: unknown): boolean => id === undefined || validId(id);

/** A terminal must describe the trace's own final zone and actors that continue the chain. */
function validTerminal(terminal: unknown, trace: Omit<PossessionTrace, 'terminal'>): terminal is PossessionTerminal {
  if (!terminal || typeof terminal !== 'object') return false;
  const value = terminal as Record<string, unknown>;
  const last = trace.actions[trace.actions.length - 1];
  if (!last || value.zone !== trace.path[trace.path.length - 1] || !validZone(value.zone)) return false;
  switch (value.kind) {
    case 'dispossessed':
      return validId(value.fromId) && value.fromId === last.toId && optionalId(value.byId);
    case 'press_turnover':
      return validId(value.fromId) && value.fromId === last.toId && validId(value.byId);
    case 'foul':
      return optionalId(value.fromId) && optionalId(value.byId);
    case 'shot': {
      if (!validId(value.shooterId) || !shotOutcomes.includes(value.outcome as ShotVisualOutcome)) return false;
      if (!optionalId(value.keeperId) || !optionalId(value.blockerId)) return false;
      if ((value.outcome === 'blocked' || value.outcome === 'line_clearance') && !validId(value.blockerId)) return false;
      if (value.overturned !== undefined && (typeof value.overturned !== 'boolean' || value.outcome !== 'goal')) return false;
      return true;
    }
    case 'recycle':
    case 'time':
      return true;
    default:
      return false;
  }
}

/** Reject a whole inconsistent chain rather than inventing an actor or route. */
export function validPossessionTrace(value: unknown): value is PossessionTrace {
  if (!value || typeof value !== 'object') return false;
  const trace = value as PossessionTrace;
  if ((trace.side !== 'home' && trace.side !== 'away') || !Array.isArray(trace.path) || !Array.isArray(trace.actions)
      || trace.actions.length < 1 || trace.actions.length > 6 || trace.path.length !== trace.actions.length + 1
      || !trace.path.every(validZone)) return false;
  const chainValid = trace.actions.every((action, index) => !!action && validId(action.fromId) && validId(action.toId)
    && action.fromZone === trace.path[index] && action.toZone === trace.path[index + 1]
    && intents.includes(action.intent) && (index === 0 || trace.actions[index - 1].toId === action.fromId));
  if (!chainValid) return false;
  return trace.terminal === undefined || validTerminal(trace.terminal, trace);
}

function terminalFor(possession: Possession, shot: ShotFacts | null): PossessionTerminal | null {
  const zone = possession.end;
  switch (possession.outcome) {
    case 'turnover': {
      const fromId = possession.ballHolder?.player.id;
      if (!fromId) return null;
      const byId = possession.dispossessedBy?.player.id;
      return byId ? { kind: 'dispossessed', zone, fromId, byId } : { kind: 'dispossessed', zone, fromId };
    }
    case 'dangerous': {
      const fromId = possession.ballHolder?.player.id, byId = possession.dispossessedBy?.player.id;
      return fromId && byId ? { kind: 'press_turnover', zone, fromId, byId } : null;
    }
    case 'foul': {
      const fromId = possession.fouled?.player.id, byId = possession.fouler?.player.id;
      return { kind: 'foul', zone, ...(fromId ? { fromId } : {}), ...(byId ? { byId } : {}) };
    }
    case 'shot':
      return shot ? { kind: 'shot', zone, ...shot } : null;
    case 'recycle':
    case 'time':
      return { kind: possession.outcome, zone };
    default:
      return null;
  }
}

/**
 * Copy the successful chain; the goalkeeper's initial setup is not a pass.
 * `shot` carries the facts the engine resolved for a shot ending; without them no shot terminal is attached.
 */
export function traceResolvedPossession(possession: Possession, shot: ShotFacts | null = null): PossessionTrace | null {
  if (!Array.isArray(possession.path) || !Array.isArray(possession.chain)
      || possession.path[0] !== possession.start || possession.path[possession.path.length - 1] !== possession.end) return null;
  const chain = [...possession.chain];
  const setup = chain[0];
  if (setup && setup.toId === null && setup.intent === 'distribute' && setup.zone === possession.start) {
    if (chain[1] && chain[1].fromId !== setup.fromId) return null;
    chain.shift();
  }
  if (possession.path.length !== chain.length + 1) return null;
  const base = {
    side: possession.owner,
    path: [...possession.path],
    actions: chain.map((action, index) => ({
      fromId: action.fromId, toId: action.toId ?? '', fromZone: possession.path[index],
      toZone: action.zone, intent: action.intent,
    })),
  };
  if (!validPossessionTrace(base)) return null;
  // An unverifiable ending is omitted, leaving the already validated chain intact.
  const terminal = terminalFor(possession, shot);
  if (terminal && validTerminal(terminal, base)) return { ...base, terminal };
  return base;
}

/** Isolate observers from the engine's own transient snapshot. */
export function copyPossessionTrace(trace: PossessionTrace | null): PossessionTrace | null {
  if (!trace) return null;
  const copy: PossessionTrace = { side: trace.side, path: [...trace.path], actions: trace.actions.map((action) => ({ ...action })) };
  return trace.terminal ? { ...copy, terminal: { ...trace.terminal } } : copy;
}
