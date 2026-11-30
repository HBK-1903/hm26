// Production match snapshot. Unlike the older Wave-2 clock contract in input.ts,
// this contains the full existing HM26 squads/tactics needed by the simulation.
// It is plain data: no React, DOM, timer, storage, or callback is allowed inside.
import type { Club, Player, TacticPlan } from '../../types';
import type { Weather } from './contracts';

/** Rules are frozen per match so a saved replay continues with its original engine. */
export type MatchRuleset = 'tactics-v2' | 'tactics-ai-v3' | 'possession-v4' | 'match-flow-v5' | 'match-flow-v6' | 'match-flow-v7' | 'match-flow-v8';

/** The absent ruleset remains the original, pre-v2 implementation. */
export function isMatchRuleset(value: unknown): value is MatchRuleset {
  return value === 'tactics-v2' || value === 'tactics-ai-v3' || value === 'possession-v4' || value === 'match-flow-v5' || value === 'match-flow-v6' || value === 'match-flow-v7' || value === 'match-flow-v8';
}
export function hasTacticsV2(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'tactics-v2' || ruleset === 'tactics-ai-v3' || hasPossessionV4(ruleset);
}
export function hasManagerV3(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'tactics-ai-v3' || hasPossessionV4(ruleset);
}
export function hasPossessionV4(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'possession-v4' || hasMatchFlowV5(ruleset);
}
export function hasMatchFlowV5(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'match-flow-v5' || hasMatchFlowV6(ruleset);
}
export function hasMatchFlowV6(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'match-flow-v6' || hasMatchFlowV7(ruleset);
}
/** Match-flow v7 and successors assign a currently active emergency goalkeeper. */
export function hasMatchFlowV7(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'match-flow-v7' || hasMatchFlowV8(ruleset);
}
/** New matches also cap an approved risk player's fitness when entering as a substitute. */
export function hasMatchFlowV8(ruleset: MatchRuleset | undefined): boolean {
  return ruleset === 'match-flow-v8';
}

/** The reserve display and the engine must agree on the player's entry fitness. */
export function substitutionEntryFitness(player: Pick<Player, 'id' | 'fitness'>, riskIds: ReadonlySet<string>, ruleset: MatchRuleset | undefined): number {
  return hasMatchFlowV8(ruleset) && riskIds.has(player.id) ? Math.min(50, player.fitness) : player.fitness;
}

export interface SimulationInput {
  readonly schema: 'hm26-simulation-v1';
  /** Absent in historical checkpoints: retain their original match rules. */
  readonly ruleset?: MatchRuleset;
  readonly matchId: string;
  readonly seed: number;
  readonly homeClub: Club;
  readonly awayClub: Club;
  readonly homeSquad: Player[];
  readonly awaySquad: Player[];
  readonly homeTactic: TacticPlan;
  readonly awayTactic?: TacticPlan;
  readonly goalPace: 'dusuk' | 'dengeli' | 'yuksek';
  readonly randomness: 'low' | 'normal' | 'high';
  readonly weather?: Weather;
  readonly derby?: boolean;
  readonly cup?: boolean;
  readonly userSide?: 'home' | 'away';
  readonly challengeClubId?: string;
  readonly challengePoints?: number;
  readonly riskIds?: string[];
}

function copyFreeze(value: unknown): unknown {
  if (value === null || value === undefined || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(copyFreeze));
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Error('Simulation input must contain plain data only.');
    return Object.freeze(Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, copyFreeze(item)])));
  }
  throw new Error('Simulation input must contain finite, plain data only.');
}

/** Validate the production boundary and detach it from caller-owned save/UI state. */
export function normalizeSimulationInput(input: SimulationInput): SimulationInput {
  if (input.schema !== 'hm26-simulation-v1' || !input.matchId?.trim()) throw new Error('Invalid simulation schema or match ID.');
  if (input.ruleset !== undefined && !isMatchRuleset(input.ruleset)) throw new Error('Unsupported match ruleset.');
  if (!Number.isSafeInteger(input.seed)) throw new Error('Simulation seed must be a safe integer.');
  if (!input.homeClub?.id || !input.awayClub?.id || input.homeClub.id === input.awayClub.id) throw new Error('A match requires two distinct clubs.');
  if (!Array.isArray(input.homeSquad) || !Array.isArray(input.awaySquad) || !input.homeTactic?.formation) throw new Error('Simulation requires squad and tactic data.');
  if (!['dusuk', 'dengeli', 'yuksek'].includes(input.goalPace) || !['low', 'normal', 'high'].includes(input.randomness)) throw new Error('Invalid match settings.');
  return copyFreeze(input) as SimulationInput;
}
