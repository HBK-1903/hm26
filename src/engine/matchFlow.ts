// Small, bounded v5/v6 match-flow decisions. Values are tuning hypotheses for
// HM26's coarse nine-zone model, not estimates from a real-world league.
import type { TriState } from '../types';
import { isActiveOnPitch, type LineupSlot } from './profiles';
import type { Weather } from './core/contracts';
import { bandOf, laneOf, type ZoneId } from './zones';

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Fade the old all-or-nothing mismatch assistance in gradually. */
export function mismatchWeight(qualityAdvantage: number): number {
  return clamp((qualityAdvantage - 10) / 4, 0, 1);
}

/** A favorite still has a bounded chance of creating an attempt on each action. */
export function shotIntentCap(qualityAdvantage: number): number {
  return 0.078 - 0.018 * mismatchWeight(qualityAdvantage);
}

/**
 * The nine-zone model does not know an exact foul location. Only a small part
 * of the attacking third is in the penalty area; the central lane is more
 * likely to contain it than a wing. This is a tuning hypothesis, not a claim
 * about the incident's recorded coordinates or a real league's frequency.
 */
export function penaltyBaseChance(zone: ZoneId): number {
  if (bandOf(zone) !== 'A') return 0;
  return laneOf(zone) === 'C' ? 0.05 : 0.025;
}

/** Match ratings are displayed on a three-to-ten scale. */
export function boundedMatchRating(value: number): number {
  return clamp(value, 3, 10);
}

/** A challenge can be a foul even when it is not in one narrow duel interval. */
export function foulChance(press: TriState, rawDuel: number, weather: Weather): number {
  const base = { low: 0.035, mid: 0.045, high: 0.055 }[press];
  const contest = clamp(-rawDuel * 0.001, -0.008, 0.012);
  return clamp(base + contest + (weather === 'yagmur' || weather === 'kotuZemin' ? 0.004 : 0), 0.02, 0.085);
}

/** The team committing the foul supplies press and calm instructions. */
export function foulCardBaseChance(press: TriState, defendingCool: boolean, weather: Weather): number {
  const base = { low: 0.125, mid: 0.17, high: 0.215 }[press];
  return clamp(base + (weather === 'yagmur' ? 0.015 : 0) - (defendingCool ? 0.025 : 0), 0.04, 0.5);
}

/** A delivery may produce a shot, or be cleared without a shot at all. */
export function cornerShotChance(setAttack: number, setDefence: number): number {
  return clamp(0.4 + clamp(setAttack - setDefence, -20, 20) * 0.005, 0.3, 0.5);
}

/** Choose a real active receiver, never the taker or a dismissed/injured player. */
export function selectCornerReceiver(slots: readonly LineupSlot[], takerId: string, rng: () => number): LineupSlot | null {
  const candidates = slots.filter((slot) => isActiveOnPitch(slot) && slot.player.id !== takerId && slot.slotGroup !== 'GK');
  if (!candidates.length) return null;
  const weights = candidates.map((slot) => {
    const ability = (slot.player.ratings.att * 0.55 + slot.player.ratings.fiz * 0.45) * slot.liveFitness / 100;
    const role = slot.slotGroup === 'ST' || slot.slotGroup === 'CB' ? 1.2 : 1;
    return Math.max(1, ability * role);
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    draw -= weights[i];
    if (draw < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/** Advanced full-backs expose a modest flank risk only on an immediate transition. */
export function transitionFlankMultiplier(isWide: boolean, advancedFullbacks: boolean, counter: boolean): number {
  return isWide && advancedFullbacks && counter ? 0.94 : 1;
}
