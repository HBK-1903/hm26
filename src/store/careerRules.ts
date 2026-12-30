// HM26 — Kariyer kuralları (saf yardımcılar): game.tsx'ten taşındı; davranış değişmedi.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PlayerInjury, Career, Club, Player, DemoFixture, TableRow, TacticPlan, InboxMsg, LeagueId, IncomingOffer, TransferLogEntry, SellOnClause, MatchArchiveEntry, CultureIssueKind } from '../types';
import { clubById, clubByIdSafe, CLUBS, INTERNATIONAL_CLUBS, LEAGUES } from '../data/clubs';
import { genSquad, genYouthRegen, genAcademyDay, mulberry32, playerValue } from '../data/gen';
import { academyCandidateForOffer } from '../data/wageBalance';
import { clubWithLeagueEconomy, leagueWageBudgetB, monthlyClubFinance } from '../data/clubEconomy';
import { careerOpportunities as computeCareerOpportunities, computeJobOffers, evaluateUltimatum, jobMoveMessageId, parseJobMoveMessage, type CareerOpportunityResult } from '../data/jobs';
import { applyTrainingWeek, TrainingFocus } from '../data/training';
import { availableIncomingWage, canAddForeign, clubAcceptsLoan, aiAcceptsInboundLoan, loanWage, expiringLoans, activeLoans, onLoan, isFreeClub, FREE_CLUB, LOAN_RETURN_TERMS, LoanEntry } from '../data/market';
import { computeSeasonAwards, SeasonAwards } from '../data/awards';
import { minuteGrievance, grievanceLabel, evalPromise, newPromise, MinutePromise, minuteRole } from '../data/minutes';
import type { MatchStateEvent } from '../engine/engine';
import { buildEngineInput } from '../engine/adapter';
import { aiDefaultTactic } from '../engine/tactics';
import { buildQuickMatchResult } from '../engine/quickMatchResult';
import { fixtureXgPair, xgConfig, hash32 } from '../engine/leagueXg';
import { aiGoalScorers, aiStartingPlayers, recordAiMatch } from '../engine/aiMatchStats';
import { seasonRatings } from '../engine/seasonRatings';
import { compactMatchEvents } from '../engine/matchEvents';
import { seasonSummary } from '../engine/teamInsights';
import { activeRiskPlayIds, CLINIC_COST_M, clinicRemainingDays, needleOutcome } from '../engine/medical';
import { applyMatchHealthEvidence } from '../engine/postMatchHealth';
import { Cup, CupTie, buildCup, buildFriendlies, buildLeagueFixtures, cupGroupTable, dayToDate, inWindow, weekdayOf, ACADEMY_INTAKE_DAY, CUP_R16_DAY, CUP_QF_DAY, CUP_SF_DAY, CUP_FINAL_DAY } from '../data/calendar';
import { cupCancellationMessageId, hasConflictingCupSemifinals, hasConfirmedCupCancellation, makeCupCancellationMessage } from '../data/domesticCupRecovery';
import { writeSave, writeSaveRetry, SaveBlob, SaveConflictError, SAVE_VERSION } from './persist';
import { applyComfortSettings } from '../utils/comfort';
import { consumeManagerBan, registerManagerYellow as registerManagerYellowRule } from '../engine/discipline';
import { normalizeSellOnClauses, withSellOnClause, calculateSellOnSettlement, formatTransferMoney, type SellOnSettlement } from '../data/transferNegotiation';
import { evaluateIncomingCounter } from '../data/saleNegotiation';
import { evaluateRenewalOffer, renewalBonus, renewalDemand, RENEWAL_YEARS, type RenewalTerms } from '../data/contractNegotiation';
import type { TransferTone } from '../data/transferPresentation';
import { academyIntakeExpired, evaluateAcademySigning, normalizeAcademyIntake } from '../data/academy';
import { addSeasonCultureHonors, assessFfp, clubSeasonTransferTotals, normalizeClubCulture, resolveCultureChoice, type CultureChoice } from '../data/culture';
import { assessBoardBudget, boardBudgetMessageId, type BoardBudgetAssessment } from '../data/boardBudget';
import { balanceM, completeFacilityProject, FACILITY_LABELS, facilityProjectQuote, matchdayGate, recordGateReceipt, stadiumStatus, type FacilityKind } from '../data/clubDevelopment';
import { applyInterviewEffect, INTERVIEW_INBOX_TITLE, type InterviewOption } from '../data/interview';
import { bumpFamiliarity } from '../engine/tacticsStudio';
import type { LiveMatchCheckpoint } from '../engine/liveCheckpoint';
import { advanceInternationalSeason, archiveInternationalSeason, buildInternationalSeason, internationalFixtures, normalizeInternationalSeason, recordInternationalResult, recordInternationalScorers, type InternationalArchiveEntry, type InternationalCup, type InternationalSeason } from '../data/international';
import type { PersistedState } from './game';

type CareerTrophy = NonNullable<Career['trophyCabinet']>[number];

export const seasonLabel = (seasonNo: number) => `${2025 + seasonNo}–${String(26 + seasonNo).padStart(2, '0')}`;
export const addCareerTrophy = (trophies: CareerTrophy[], trophy: CareerTrophy): CareerTrophy[] =>
  trophies.some((row) => row.season === trophy.season && row.type === trophy.type && row.title === trophy.title)
    ? trophies : [...trophies, trophy];

export function hasUnplayedClubFixtureToday(s: PersistedState): boolean {
  const mine = (fixture: { homeId: string; awayId: string }) => fixture.homeId === s.career.clubId || fixture.awayId === s.career.clubId;
  const fixtures = [...s.fixtures, ...s.friendlies, ...s.cup.fixtures, ...internationalFixtures(s.international.cups)];
  return fixtures.some((fixture) => !fixture.played && fixture.day === s.career.day && mine(fixture))
    || (!s.cup.champion && s.cup.rounds.some((round) => round.day <= s.career.day && round.ties.some((tie) => !tie.winner && mine(tie))));
}

// A draw may be recovered from an older in-progress save after its nominal
// date. New matches must be in the future: today's AI fixtures were already
// simulated before the draw. Avoid colliding with the participants' fixtures.
// Existing rounds and their recorded scores/dates are never rewritten here.
export function nextCupRoundDay(s: PersistedState, nominalDay: number, clubs: string[]): number {
  let day = Math.max(nominalDay, s.career.day + 1);
  const participants = new Set(clubs);
  const fixtures = [...s.fixtures, ...s.friendlies, ...s.cup.fixtures, ...internationalFixtures(s.international.cups)];
  while (fixtures.some((fixture) => fixture.day === day && (participants.has(fixture.homeId) || participants.has(fixture.awayId)))) day++;
  return day;
}

const GK_KIT_NUMBERS = [1, 12, 13];
const isKitNumber = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 99;

/** Forma numaraları her kadroda benzersiz tutulur (Tur 144). Kadroda önce kalan oyuncular numarasını korur;
 * sonradan gelenler (transfer, kiralık, satış, akademi, Bosman) çakışır ya da numarası yoksa en küçük boş
 * numarayı alır (kaleci 1/12/13 öncelikli). Deterministiktir, RNG kullanmaz; çakışması olmayan kadroda
 * hiçbir oyuncu değişmez. */
export function normalizeSquadKits(players: Player[], incumbentIds: ReadonlySet<string>): Player[] {
  const ordered = [...players.filter((p) => incumbentIds.has(p.id)), ...players.filter((p) => !incumbentIds.has(p.id))];
  const used = new Set<number>();
  const assigned = new Map<string, number>();
  const pending: Player[] = [];
  for (const player of ordered) {
    if (isKitNumber(player.kitNumber) && !used.has(player.kitNumber)) {
      used.add(player.kitNumber);
      assigned.set(player.id, player.kitNumber);
    } else pending.push(player);
  }
  const outfield = Array.from({ length: 98 }, (_, i) => i + 2).filter((n) => !GK_KIT_NUMBERS.includes(n));
  const anyNumber = Array.from({ length: 99 }, (_, i) => i + 1);
  for (const player of pending) {
    const pool = player.group === 'GK' ? [...GK_KIT_NUMBERS, ...outfield, ...anyNumber] : [...outfield, ...anyNumber];
    const number = pool.find((n) => !used.has(n));
    if (number === undefined) continue;
    used.add(number);
    assigned.set(player.id, number);
  }
  return players.map((player) => {
    const next = assigned.get(player.id);
    if (next === undefined || next === player.kitNumber) return player;
    return { ...player, kitNumber: next };
  });
}

/** Resolve ownership from the current state, including legacy/academy players.
 * One player ID is one world record, even if an older save contains duplicates. */
export function resolveWorldSquads(baseSquads: Record<string, Player[]>, state: PersistedState): Record<string, Player[]> {
  const merged: Record<string, Player[]> = {};
  const records = new Map<string, { base: Player; originalClub: string }>();
  const removed = new Set(state.removedPlayers);
  const record = (base: Player, originalClub = base.clubId) => {
    if (base.id && !removed.has(base.id)) records.set(base.id, { base, originalClub });
  };
  Object.values(baseSquads).forEach((players) => players.forEach((player) => record(player)));
  state.extraPlayers.forEach((player) => record(player));
  // Legacy extraSquads are overrides, not additional copies of seeded players.
  Object.entries(state.extraSquads).forEach(([clubId, players]) => players.forEach((player) => record(player, clubId)));
  const incumbents: Record<string, Set<string>> = {};
  for (const { base, originalClub } of records.values()) {
    const patch = state.playerPatch[base.id];
    let player = patch ? { ...base, ...patch } : base;
    // JSON omits `injury: undefined`; do not resurrect an old healed diagnosis.
    if (player.injuredDays <= 0 && player.injury) player = { ...player, injury: undefined };
    const clubId = state.playerClub[player.id] ?? originalClub;
    (merged[clubId] ??= []).push({ ...player, clubId });
    if (clubId === originalClub) (incumbents[clubId] ??= new Set()).add(player.id);
  }
  // Tur 144: forma numaraları kulüp kadrosu içinde benzersiz; gelenler numaralarını kadroya göre alır.
  for (const clubId of Object.keys(merged)) {
    if (isFreeClub(clubId)) continue;
    merged[clubId] = normalizeSquadKits(merged[clubId], incumbents[clubId] ?? new Set());
  }
  return merged;
}

/** The squad must come from the current transaction state, not a rendered
 * closure: multiple actions can happen before React has rendered again. */
export function incomingWageAllowance(state: PersistedState, squad: Player[], releasedWage = 0): number {
  const club = clubById(state.career.clubId);
  const baseM = leagueWageBudgetB(club, state.leagueOf[club.id] ?? club.league) / 1000;
  const cap = Math.round((baseM + (state.budget.wbExtra ?? 0)) * 1000);
  const payroll = squad.reduce((sum, player) => sum + player.wage, 0);
  return availableIncomingWage(cap - payroll, releasedWage);
}

/** These records describe the managed club's relationship with a player,
 * not permanent properties that should follow them to their next club. */
export function clearPlayerClubContext(state: PersistedState, playerIds: Iterable<string>): Partial<PersistedState> {
  const departed = new Set(playerIds);
  const promises = state.promises ? { ...state.promises } : undefined;
  const minuteNoted = state.minuteNoted ? { ...state.minuteNoted } : undefined;
  for (const id of departed) { if (promises) delete promises[id]; if (minuteNoted) delete minuteNoted[id]; }
  return {
    ...(promises ? { promises } : {}),
    ...(minuteNoted ? { minuteNoted } : {}),
    ...(state.riskPlayIds ? { riskPlayIds: state.riskPlayIds.filter((id) => !departed.has(id)) } : {}),
    transferListed: state.transferListed.filter((id) => !departed.has(id)),
    incomingOffers: state.incomingOffers.map((offer) => departed.has(offer.playerId) && offer.state === 'open' ? { ...offer, state: 'expired' as const } : offer),
  };
}

export function resolveNeedleRisk(cur: PersistedState, playedIds: string[], worldSeed: number, playerOf: (id: string) => Player | null): { state: PersistedState; aggravated: string[] } {
  const approved = cur.riskPlayIds ?? [];
  // A stale approval in an old save is not an injection for a healed player.
  // playerOf reflects the squad at match start, before the post-match day update.
  const played = approved.filter((id) => playedIds.includes(id) && (playerOf(id)?.injuredDays ?? 0) > 0);
  const aggravated: string[] = [];
  const patch = { ...cur.playerPatch };
  const newInbox = [...cur.inbox];
  played.forEach((id, i) => {
    const result = needleOutcome(worldSeed + cur.career.day * 131 + i * 17);
    const p = playerOf(id);
    const prev = patch[id] ?? {};
    if (result.aggravated) {
      const nd = (prev.injuredDays ?? p?.injuredDays ?? 0) + result.extraDays;
      const prevInj = prev.injury ?? p?.injury;
      patch[id] = { ...prev, injuredDays: nd, injury: prevInj ? { ...prevInj, daysRemaining: nd } : undefined };
      aggravated.push(id);
      newInbox.unshift({ id: `risk-${id}-${cur.career.day}`, kind: 'kritik', title: `💉 Nüks: ${prevInj?.name ?? 'Sakatlık'}`, body: `İğneyle oynatma kumarı tutmadı — sakatlık ${result.extraDays} gün uzadı (toplam ~${nd} gün). Sağlık ekibi yoğun bakımda.`, day: cur.career.day, read: false });
    }
  });
  return { state: { ...cur, playerPatch: patch, inbox: newInbox, riskPlayIds: (cur.riskPlayIds ?? []).filter((id) => !approved.includes(id)) }, aggravated };
}
