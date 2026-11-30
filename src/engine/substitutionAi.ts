// Deterministic manager decision support. This module reads only the current
// football state: it does not mutate players, consume RNG, or queue commands.
import type { Player, PositionGroup, TacticPlan } from '../types';
import { effective, teamProfile, type LineupSlot, type TeamMatchProfile } from './profiles';
import type { MatchRuleset } from './core/simulationInput';

export interface SubstitutionContext {
  slots: readonly LineupSlot[];
  bench: readonly Player[];
  tactic: TacticPlan;
  minute: number;
  goalsFor: number;
  goalsAgainst: number;
  home: boolean;
  derby: boolean;
  ruleset?: MatchRuleset;
  /** Emergency checks consider only players currently unavailable through injury. */
  injuryOnly?: boolean;
  /** Players already reserved by an accepted, not-yet-applied request. */
  excludedOutIds?: readonly string[];
}

export interface SubstitutionDecision {
  outId: string;
  inId: string;
  score: number;
  reason: 'injury' | 'fitness' | 'card' | 'attack' | 'defence' | 'quality';
  attackChange: number;
  defenceChange: number;
  effectiveChange: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;
const attack = (p: TeamMatchProfile) => (p.midfield + p.wideAttack + p.centralAttack + p.finalThird + p.transition) / 5;
const defence = (p: TeamMatchProfile) => (p.block + p.press + p.setDef + p.keeper) / 4;
const naturalOrSecondary = (player: Player, group: PositionGroup) =>
  player.group === group || (Array.isArray(player.secondary) && player.secondary.includes(group));

/**
 * Compare all position-compatible, available substitutions against doing nothing.
 * The simulated profile change uses exactly the same ratings/tactics equations as
 * the match engine. Weights are conservative tuning hypotheses, not real-world
 * probabilities or a guarantee of a better result. Ties resolve by stable IDs.
 */
export function chooseSubstitution(context: SubstitutionContext): SubstitutionDecision | null {
  const { slots, bench, tactic } = context;
  if (!slots.length || !bench.length) return null;
  const minute = clamp(finite(context.minute, 0), 0, 120);
  const late = clamp((minute - 45) / 45, 0, 1);
  const matchPressure = clamp(finite(context.goalsAgainst, 0) - finite(context.goalsFor, 0), -1, 1) * late;
  const attackWeight = 0.5 + 0.3 * matchPressure;
  const profileContext = { home: context.home, derby: context.derby, ruleset: context.ruleset };
  const before = teamProfile([...slots], tactic, profileContext);
  const baselineAttack = attack(before), baselineDefence = defence(before);
  const reservedOut = new Set(context.excludedOutIds ?? []);
  let best: SubstitutionDecision | null = null;

  for (let index = 0; index < slots.length; index++) {
    const out = slots[index];
    if (out.sentOff || reservedOut.has(out.player.id) || (context.injuryOnly && !out.injured)) continue;
    // Do not immediately remove someone who has just entered, except for injury.
    if (!out.injured && out.subMinute !== undefined && minute - out.subMinute < 12) continue;
    // A healthy goalkeeper is not a tactical outfield substitution.
    if (out.slotGroup === 'GK' && !out.injured) continue;
    const outFitness = clamp(finite(out.liveFitness, 100), 0, 100);
    const outEffect = out.injured ? 0 : effective(out);
    const tiredness = clamp((90 - outFitness) / 30, 0, 1);
    const cardRisk = out.yellows > 0 ? 1 : 0;

    for (const incoming of bench) {
      // Recommend only a position-compatible, available bench player. The
      // separately derived temporary keeper is not a fabricated substitution.
      if (incoming.id === out.player.id || incoming.injuredDays > 0 || incoming.suspendedMatches > 0 || incoming.isRetired) continue;
      if ((out.slotGroup === 'GK') !== (incoming.group === 'GK')) continue;
      if (!naturalOrSecondary(incoming, out.slotGroup)) continue;
      const inFitness = clamp(finite(incoming.fitness, 0), 0, 100);
      const replacement: LineupSlot = { player: incoming, slotGroup: out.slotGroup, liveFitness: inFitness, yellows: 0, subMinute: minute };
      const effectiveChange = effective(replacement) - outEffect;
      // A small short-term trade-off can be reasonable; a very large quality
      // loss is not justified merely by a yellow card or an arbitrary minute.
      if (!out.injured && effectiveChange < -6) continue;
      const nextSlots = [...slots]; nextSlots[index] = replacement;
      const after = teamProfile(nextSlots, tactic, profileContext);
      const attackChange = attack(after) - baselineAttack;
      const defenceChange = defence(after) - baselineDefence;
      const profileGain = attackChange * attackWeight + defenceChange * (1 - attackWeight);
      const fitnessGain = clamp((inFitness - outFitness) / 25, -1, 1);
      // Compare with the no-change option (score 0). A clear need/gain must
      // outweigh the opportunity cost; injuries receive the highest priority.
      const score = (out.injured ? 1.2 : 0)
        + 0.24 * tiredness + 0.08 * fitnessGain
        + 0.20 * clamp(effectiveChange / 10, -1, 1)
        + 0.22 * clamp(profileGain / 2.5, -1, 1)
        + 0.09 * cardRisk - 0.12;
      if (score <= 0) continue;
      const reason: SubstitutionDecision['reason'] = out.injured ? 'injury'
        : cardRisk && outFitness >= 80 ? 'card'
        : outFitness < 80 ? 'fitness'
        : matchPressure > 0.25 && attackChange > defenceChange ? 'attack'
        : matchPressure < -0.25 && defenceChange > attackChange ? 'defence'
        : 'quality';
      const decision = { outId: out.player.id, inId: incoming.id, score, reason, attackChange, defenceChange, effectiveChange };
      const earlierTie = best && (decision.outId < best.outId || (decision.outId === best.outId && decision.inId < best.inId));
      if (!best || score > best.score + 1e-10 || (Math.abs(score - best.score) <= 1e-10 && earlierTie)) best = decision;
    }
  }
  return best;
}
