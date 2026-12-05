// Explainable squad planning: derived from the current roster, formation and
// recorded contracts only. Nothing here adds or invents persistent career data.
import type { Formation, LeagueId, Player, PositionGroup } from '../types';
import type { LoanEntry } from '../data/market';
import { FOREIGN_QUOTA, isFreeClub } from '../data/market';
import { FORMATION_SLOTS } from './profiles';
import { positionLabel, tacticalSlotLabel } from '../data/positionLabels';

export type PlanningRole = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'WG' | 'ST';
const ROLES: { id: PlanningRole; label: string; groups: PositionGroup[] }[] = [
  { id: 'GK', label: positionLabel('GK'), groups: ['GK'] },
  { id: 'CB', label: positionLabel('CB'), groups: ['CB'] },
  { id: 'FB', label: tacticalSlotLabel('FB/WB'), groups: ['FB', 'WB'] },
  { id: 'DM', label: positionLabel('DM'), groups: ['DM'] },
  { id: 'CM', label: positionLabel('CM'), groups: ['CM'] },
  { id: 'AM', label: positionLabel('AM'), groups: ['AM'] },
  { id: 'WG', label: positionLabel('WG'), groups: ['WG'] },
  { id: 'ST', label: positionLabel('ST'), groups: ['ST'] },
];

export interface SquadNeed {
  id: PlanningRole;
  label: string;
  slots: number;
  target: number;
  available: number;
  total: number;
  shortfall: number;
  temporary: boolean;
}

export function uniquePlayers(squad: readonly Player[]): Player[] {
  const seen = new Set<string>();
  return squad.filter((player) => {
    if (!player.id || seen.has(player.id)) return false;
    seen.add(player.id);
    return true;
  });
}

export function playerFitsRole(player: Player, role: PlanningRole): boolean {
  const groups = ROLES.find((item) => item.id === role)?.groups ?? [];
  return groups.includes(player.group) || (Array.isArray(player.secondary) && player.secondary.some((group) => groups.includes(group)));
}

/** Target is one backup beyond formation slots; secondary positions may overlap. */
export function assessSquadNeeds(squad: readonly Player[], formation: Formation): SquadNeed[] {
  const players = uniquePlayers(squad);
  const slots = FORMATION_SLOTS[formation] ?? FORMATION_SLOTS['4-3-3'];
  return ROLES.flatMap((role) => {
    const required = slots.filter((slot) => role.groups.includes(slot)).length;
    if (!required) return [];
    const candidates = players.filter((player) => playerFitsRole(player, role.id));
    const available = candidates.filter((player) => player.injuredDays <= 0 && player.suspendedMatches <= 0 && player.fitness >= 40).length;
    const target = required + 1;
    return [{ id: role.id, label: role.label, slots: required, target, available, total: candidates.length,
      shortfall: Math.max(0, target - available), temporary: candidates.length >= target && available < target }];
  }).sort((a, b) => b.shortfall - a.shortfall || a.available - a.slots - (b.available - b.slots) || a.label.localeCompare(b.label, 'tr'));
}

export function assessContracts(squad: readonly Player[], loans: readonly LoanEntry[], clubId: string) {
  const players = uniquePlayers(squad);
  const borrowed = new Set(loans.filter((loan) => loan.toClub === clubId).map((loan) => loan.playerId));
  const own = players.filter((player) => !borrowed.has(player.id));
  const expiring = own.filter((player) => typeof player.contractYears === 'number' && Number.isFinite(player.contractYears) && player.contractYears <= 1)
    .sort((a, b) => (a.contractYears! - b.contractYears!) || b.ratings.gen - a.ratings.gen || a.id.localeCompare(b.id));
  const unknown = own.filter((player) => typeof player.contractYears !== 'number' || !Number.isFinite(player.contractYears));
  return { expiring, unknown, borrowed: players.filter((player) => borrowed.has(player.id)) };
}

export interface Recommendation { reason: string; score: number; blockers: string[]; warnings: string[] }

/** A transparent local heuristic, not a promise that seller or player will agree. */
export function explainRecommendation(input: {
  player: Player; needs: readonly SquadNeed[]; squad: readonly Player[]; league: LeagueId;
  valueM: number; budgetM: number; wageHeadroomB: number; onLoan: boolean; windowOpen: boolean;
}): Recommendation {
  const { player, needs } = input;
  const squad = uniquePlayers(input.squad);
  const free = isFreeClub(player.clubId);
  const need = needs.find((row) => row.shortfall > 0 && playerFitsRole(player, row.id));
  const potentialRoom = Number.isFinite(player.potential) && Number.isFinite(player.ratings.gen) ? Math.max(0, player.potential - player.ratings.gen) : 0;
  const reasons: string[] = need
    ? [`${need.label}: ${need.slots} yuva, ${need.available} uygun seçenek (yedek hedefi ${need.target})`]
    : [`Mevki: ${ROLES.find((row) => row.groups.includes(player.group))?.label ?? positionLabel(player.group)} · GEN ${player.ratings.gen}`];
  if (potentialRoom >= 6) reasons.push(`POT−GEN ${potentialRoom}`);
  if (free) reasons.push('Serbest · bonservis yok');
  else if (typeof player.contractYears === 'number' && Number.isFinite(player.contractYears) && player.contractYears <= 1) reasons.push(`Kayıtlı sözleşme: ${player.contractYears} yıl`);
  reasons.push(`Model değer ₺${input.valueM.toFixed(2)}M${input.valueM <= input.budgetM ? ' ≤ bütçe' : ' > bütçe'}`);

  const blockers: string[] = [];
  if (squad.length >= 30) blockers.push('30 kişilik kadro dolu');
  if (player.foreign && squad.filter((p) => p.foreign).length >= (FOREIGN_QUOTA[input.league] ?? 0)) blockers.push('Yabancı kotası dolu');
  if (input.onLoan) blockers.push('Oyuncu şu an kiralık');
  if (!free && !input.windowOpen) blockers.push('Transfer penceresi kapalı');
  if (player.injuredDays > 0) blockers.push(`Sakatlık: ${player.injuredDays} gün`);
  // The old/current wage is a reference, not the actual deal: role and years
  // can bring the demand below it, and a club transfer may release swap wages.
  // Keep the risk visible without treating it as an automatic veto or penalty.
  const warnings: string[] = [];
  if (input.wageHeadroomB < player.wage) {
    const wageLabel = player.clubId === 'free' ? 'Ücret referansı' : free ? 'Son maaşı' : 'Mevcut maaşı';
    warnings.push(`Maaş riski: ${wageLabel} ₺${player.wage} bin/ay, kullanılabilir ₺${Math.max(0, input.wageHeadroomB)} bin/ay; beklenti rol ve süreye göre değişir${free ? '' : ', takas maaş alanını etkileyebilir'}`);
  }
  const score = player.ratings.gen + (need ? 55 + 18 * need.shortfall : 0) + Math.min(potentialRoom, 20) * 0.5
    + (input.valueM <= input.budgetM ? 12 : -12) - blockers.length * 18;
  return { reason: [...reasons, ...blockers, ...warnings].join(' · '), score, blockers, warnings };
}
