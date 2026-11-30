// Wage ceilings and operating cash flow are separate: the ceiling permits a
// contract, but actual wages are still charged to the club each month.
// Calculations use ₺ bin to match Player.wage and the existing ₺0.001M ledger.
import type { Club, Facilities, LeagueId, Player } from '../types';
import { squadWageBase } from './wageBalance';

// genSquad starts with 22 players. The reserve is relative to the same
// strength/league wage reference, not to the current payroll: increasing a
// player's contract must never automatically raise the club's ceiling.
const STARTING_ROSTER = 22;
const STARTING_WAGE_RESERVE = 1.18;
// A smaller league still pays less, but a one-tier relegation no longer cuts
// the largest sponsor by over half while the same contracts remain payable.
const SPONSOR_BIN_PER_STRENGTH: Record<LeagueId, number> = { zirve: 28, gecit: 18, kok: 10 };
// The four non-stadium facilities share this monthly cost per level. It is
// deliberately independent of payroll, cash, league and upgrade spending.
export const FACILITY_MAINTENANCE_BIN_PER_LEVEL = 30;

/** Original club identity is preserved if its documented ceiling is higher. */
export function startingWageBudgetB(club: Pick<Club, 'strength' | 'league' | 'wageBudget'>): number {
  const existingB = Math.round(club.wageBudget * 1000);
  const referenceB = STARTING_ROSTER * squadWageBase(club.strength, club.league) * STARTING_WAGE_RESERVE;
  const minimumB = Math.ceil(referenceB / 10 - 1e-9) * 10;
  return Math.max(existingB, minimumB);
}

/**
 * Promotions use the same league scale as incoming generated wages. Relegation
 * never reduces the original club baseline; existing contracts are not altered
 * even if a previously promoted club's payroll is above its new ceiling.
 * Always pass the original club definition, not a previously adjusted clone.
 */
export function leagueWageBudgetB(club: Pick<Club, 'strength' | 'league' | 'wageBudget'>, currentLeague: LeagueId): number {
  const start = startingWageBudgetB(club);
  const multiplier = Math.max(1, squadWageBase(1, currentLeague) / squadWageBase(1, club.league));
  return Math.ceil(start * multiplier - 1e-9);
}

/** Keep a single effective club value for UI and board calculations. */
export function clubWithLeagueEconomy(club: Club, currentLeague: LeagueId): Club {
  return { ...club, league: currentLeague, wageBudget: leagueWageBudgetB(club, currentLeague) / 1000 };
}

export interface MonthlyClubFinance {
  sponsorB: number;
  payrollB: number;
  facilitiesB: number;
  netB: number;
}

/**
 * A projection and the actual monthly posting share this calculation. Sponsor
 * income depends on the club's fixed strength and current league, never on its
 * payroll or spend. Ticket receipts, prizes and transfers are separate events.
 */
export function monthlyClubFinance(
  club: Pick<Club, 'strength'>, currentLeague: LeagueId,
  squad: readonly Pick<Player, 'wage'>[], facilities: Facilities,
): MonthlyClubFinance {
  const sponsorB = Math.round(club.strength * SPONSOR_BIN_PER_STRENGTH[currentLeague]);
  const payrollB = Math.round(squad.reduce((sum, player) => sum + (player.wage ?? 0), 0));
  const facilitiesB = Math.round(Object.values(facilities).reduce((sum, level) => sum + (level ?? 1), 0) * FACILITY_MAINTENANCE_BIN_PER_LEVEL);
  return { sponsorB, payrollB, facilitiesB, netB: sponsorB - payrollB - facilitiesB };
}
