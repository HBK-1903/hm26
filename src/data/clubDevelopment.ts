// Club development uses only deterministic local data. Old careers without a
// development record keep their original capacity and facility levels.
import { FACILITY_TIERS } from './meta';
import type { Club, ClubDevelopment, Facilities, FacilityProject } from '../types';

export type FacilityKind = FacilityProject['kind'];

export const FACILITY_LABELS: Record<FacilityKind, string> = {
  training: 'Antrenman Tesisi', health: 'Sağlık Tesisi', academy: 'Akademi',
  analysis: 'Analiz Birimi', stadium: 'Stadyum',
};

// Transparent, deliberately simple economy assumptions: one upgrade adds 25%
// of the original capacity; a completed home match sells 65% at ₺50 per seat.
export const STADIUM_CAPACITY_STEP = 0.25;
export const STADIUM_OCCUPANCY = 0.65;
export const STADIUM_TICKET_TL = 50;
// Receipts/quotes are in ₺0.01M increments; balances can already contain
// ₺0.001M signing bonuses, so arithmetic must not discard that precision.
export const moneyM = (amount: number): number => Math.round((amount + Number.EPSILON) * 100) / 100;
export const balanceM = (amount: number): number => Math.round((amount + Number.EPSILON) * 1000) / 1000;

export function initialStadiumLevel(club: Club): number {
  return Math.max(1, Math.min(4, Math.round(club.capacity / 10000) + 1));
}

export function stadiumStatus(club: Club, development?: ClubDevelopment) {
  const initialLevel = initialStadiumLevel(club);
  const raw = development?.stadiumUpgrades;
  const upgrades = Number.isSafeInteger(raw) ? Math.max(0, Math.min(5 - initialLevel, raw as number)) : 0;
  const capacity = club.capacity + Math.round(club.capacity * STADIUM_CAPACITY_STEP * upgrades / 100) * 100;
  const nextCapacity = upgrades < 5 - initialLevel
    ? club.capacity + Math.round(club.capacity * STADIUM_CAPACITY_STEP * (upgrades + 1) / 100) * 100
    : null;
  return { initialLevel, upgrades, level: initialLevel + upgrades, capacity, nextCapacity };
}

export function matchdayGate(capacity: number): { attendance: number; incomeM: number } {
  const seats = Number.isFinite(capacity) ? Math.max(0, Math.floor(capacity)) : 0;
  const attendance = Math.floor(seats * STADIUM_OCCUPANCY);
  return { attendance, incomeM: moneyM(attendance * STADIUM_TICKET_TL / 1_000_000) };
}

export function facilityProjectQuote(club: Club, facilities: Facilities, development: ClubDevelopment | undefined, kind: FacilityKind) {
  const value = kind === 'stadium' ? stadiumStatus(club, development).level : facilities[kind];
  const level = Number.isFinite(value) ? Math.max(1, Math.min(5, Math.floor(value))) : 1;
  const tier = level < 5 ? FACILITY_TIERS[level - 1] : undefined;
  if (!tier) return null;
  return {
    kind, level, nextLevel: level + 1,
    costM: moneyM(tier.cost * (kind === 'stadium' ? 1.5 : 1)),
    days: Math.round(tier.days * (kind === 'stadium' ? 1.5 : 1)),
    note: tier.note,
  };
}

/** Complete the same project for a current or previously managed club. */
export function completeFacilityProject(club: Club, facilities: Facilities, development: ClubDevelopment | undefined, project: FacilityProject) {
  const nextFacilities = { ...facilities };
  let nextDevelopment = { ...(development ?? {}) };
  let changed = false;
  if (project.kind === 'stadium') {
    const status = stadiumStatus(club, development);
    if (status.level < 5) {
      nextDevelopment = { ...nextDevelopment, stadiumUpgrades: status.upgrades + 1 };
      changed = true;
    }
  } else if (project.kind in nextFacilities) {
    const kind = project.kind as keyof Facilities;
    const current = Number.isFinite(nextFacilities[kind]) ? nextFacilities[kind] : 1;
    nextFacilities[kind] = Math.min(5, Math.max(1, current) + 1);
    changed = nextFacilities[kind] > current;
  }
  return { facilities: nextFacilities, development: nextDevelopment, changed };
}

/** Record only actually credited receipts, not reconstructed pre-feature fixtures. */
export function recordGateReceipt(development: ClubDevelopment | undefined, seasonNo: number, incomeM: number): ClubDevelopment {
  const current = development?.gateReceipts?.seasonNo === seasonNo ? development.gateReceipts : null;
  return {
    ...(development ?? {}),
    gateReceipts: { seasonNo, matches: (current?.matches ?? 0) + 1, amountM: moneyM((current?.amountM ?? 0) + incomeM) },
  };
}
