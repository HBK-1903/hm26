// HM26 — Sezon ve simülasyon çekirdeği (P1.4 · game.tsx bölünmesi, 1. dalga).
// game.tsx içindeki saf dönüşümler buraya taşındı; gövdeler değişmedi. Dış bağımlılıklar (dünya tohumu,
// kadrolar, temel kadrolar, ülke etkisi, ayarlar) createSeasonSim bağlamı olarak verilir.
// GameProvider bu fabrikayı bağımlılıklar değiştikçe yeniden kurar (eski useCallback bağımlılık davranışı).
// Doğrulama: tools/qa-season-golden.tsx (620 günlük sabit tohum altın özeti) ve tarayıcı/jsdom sezon testleri.
import { PlayerInjury, Career, Club, Player, DemoFixture, TableRow, TacticPlan, InboxMsg, LeagueId, IncomingOffer, TransferLogEntry, SellOnClause, MatchArchiveEntry, CultureIssueKind, MatchSuggestionDecision } from '../types';
import { applyMatchSuggestion, sameFixtureKey } from '../engine/matchSuggestion';
import { clubById, clubByIdSafe, CLUBS, INTERNATIONAL_CLUBS, LEAGUES } from '../data/clubs';
import { calcGen, genSquad, genWeightedKeys, genYouthRegen, genAcademyDay, mulberry32, playerValue } from '../data/gen';
import { declineStartAge, seasonDecline, seasonGrowthAmount } from '../data/ageCurve';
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
import { seasonLabel, addCareerTrophy, hasUnplayedClubFixtureToday, nextCupRoundDay, resolveWorldSquads, incomingWageAllowance, clearPlayerClubContext, resolveNeedleRisk } from './careerRules';
import type { PersistedState, SeasonFinaleState, IncomingOfferResponse, RenewalQuote, DemoMatchEvent, ShotDot, MatchCardRow, EngineRow, DemoMatchResult, CareerTrophy } from './game';

export function initTables(leagueOf: Record<string, LeagueId>): Record<LeagueId, TableRow[]> {
  const t: Record<LeagueId, TableRow[]> = { zirve: [], gecit: [], kok: [] };
  (Object.keys(t) as LeagueId[]).forEach((l) => { t[l] = []; });
  Object.entries(leagueOf).forEach(([id, l]) => t[l].push({ clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }));
  return t;
}

export function initLeagueOf(): Record<string, LeagueId> {
  const out: Record<string, LeagueId> = {};
  CLUBS.forEach((c) => (out[c.id] = c.league));
  return out;
}

export const INJURY_TYPES: { type: PlayerInjury['type']; name: string; sev: 'hafif' | 'orta' | 'ciddi'; days: [number, number]; risk: boolean }[] = [
  { type: 'yorgunluk', name: 'Yorgunluk / Kas Sertliği', sev: 'hafif', days: [2, 5], risk: false },
  { type: 'adale_gerilmesi', name: 'Adale Gerilmesi (1. derece)', sev: 'hafif', days: [5, 10], risk: true },
  { type: 'ayak_bilegi_burkulmasi', name: 'Ayak Bileği Burkulması', sev: 'orta', days: [10, 21], risk: true },
  { type: 'adale_gerilmesi', name: 'Adale Yırtığı (2. derece)', sev: 'orta', days: [14, 28], risk: false },
  { type: 'diz_meniskus', name: 'Diz Menisküs Yırtığı', sev: 'ciddi', days: [45, 90], risk: false },
  { type: 'kirik', name: 'Taraksız Kemiği Kırığı', sev: 'ciddi', days: [30, 60], risk: false },
];

export interface SeasonSimContext {
  worldSeed: number;
  squads: Record<string, Player[]>;
  baseSquads: Record<string, Player[]>;
  eraMods: Record<string, number>;
  /** Güncel kariyer ayarları (maç hızı, rastgelelik); çağrıldığı anda okunur. */
  settings: () => Career['settings'];
}

export function createSeasonSim(ctx: SeasonSimContext) {
  const { worldSeed, squads, baseSquads, eraMods, settings } = ctx;

  const effectiveStrength = (clubId: string) => {
    const s = squads[clubId] ?? [];
    const top = [...s].sort((a, b) => b.ratings.gen - a.ratings.gen).slice(0, 11);
    const base = top.length ? Math.round(top.reduce((x, p) => x + p.ratings.gen, 0) / top.length) : clubById(clubId).strength;
    return Math.max(40, Math.min(95, base + (eraMods[clubId] ?? 0)));
  };

  const digestEngineRows = (stats: NonNullable<PersistedState['playerStats']>, rows: Record<string, { min: number; g: number; a: number; yellow: number; red: number; rating: number; conceded?: number; saves?: number; posGroup?: string }>, clubIdHome: string, squadHome: Player[], squadAway: Player[]): NonNullable<PersistedState['playerStats']> => {
    const out = { ...stats };
    Object.entries(rows).forEach(([pid, r]) => {
      if (!r.min) return;
      const club = squadHome.some((p) => p.id === pid) ? clubIdHome : (squadAway.some((p) => p.id === pid) ? '?' : '?');
      // Gerçek clubId çöz
      const realClub = squads ? Object.keys(squads).find((cid) => (squads[cid] ?? []).some((p) => p.id === pid)) ?? club : club;
      const prev = out[pid] ?? { playerId: pid, clubId: realClub, goals: 0, assists: 0, yellows: 0, reds: 0, ratingSum: 0, apps: 0, conceded: 0, cleanSheets: 0, saves: 0 };
      const con = r.conceded ?? 0;
      const isGK = r.posGroup === 'GK';
      out[pid] = {
        ...prev, clubId: realClub,
        goals: prev.goals + r.g, assists: prev.assists + r.a,
        yellows: prev.yellows + r.yellow, reds: prev.reds + r.red,
        ratingSum: prev.ratingSum + r.rating, apps: prev.apps + 1,
        // v0.9.5 GK hijyeni
        conceded: (prev.conceded ?? 0) + con,
        cleanSheets: (prev.cleanSheets ?? 0) + (isGK && con === 0 ? 1 : 0),
        saves: (prev.saves ?? 0) + (r.saves ?? 0),
      };
    });
    return out;
  };

  const simGoals = (strH: number, strA: number, rng: () => number): [number, number] => {
    const pace = settings().goalPace === 'dusuk' ? 0.85 : settings().goalPace === 'yuksek' ? 1.18 : 1;
    const jitter = settings().randomness === 'low' ? 0.45 : settings().randomness === 'high' ? 0.95 : 0.7;
    const base = (1.28 + (strH - strA) * 0.055 + 0.22) * pace;
    const lamH = Math.max(0.15, base + (rng() - 0.5) * 0.8 * (1 + jitter));
    const lamA = Math.max(0.12, (1.25 - base * 0.42) * pace + (rng() - 0.5) * 0.8 * (1 + jitter));
    const pois = (l: number) => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rng(); } while (p > L); return k - 1; };
    return [Math.min(6, pois(lamH)), Math.min(6, pois(lamA))];
  };

  const applyResultToTable = (table: Record<LeagueId, TableRow[]>, fixture: DemoFixture, hg: number, ag: number): Record<LeagueId, TableRow[]> => {
    if (fixture.comp !== 'lig' || !fixture.league) return table;
    const l = fixture.league;
    const rows = table[l].map((r) => ({ ...r }));
    const apply = (id: string, gf: number, ga: number) => {
      const row = rows.find((r) => r.clubId === id)!;
      row.p++; row.gf += gf; row.ga += ga;
      if (gf > ga) { row.w++; row.pts += 3; } else if (gf === ga) { row.d++; row.pts += 1; } else row.l++;
    };
    apply(fixture.homeId, hg, ag); apply(fixture.awayId, ag, hg);
    rows.sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    return { ...table, [l]: rows };
  };

  const simulateDayFixtures = (s: PersistedState, day: number, seedShift: number, includeMine = false): { s: PersistedState; notes: string[] } => {
    const notes: string[] = [];
    let fixtures = s.fixtures;
    let table = s.table;
    let cup = s.cup;
    let international = s.international;
    let friendlies = s.friendlies;
    const rng = mulberry32(worldSeed + day * 991 + seedShift);
    // Dalga 1 (v0.5): işsiz kullanıcıda eski kulübün maçları da AI'ya devredilir
    const isMine = (f: DemoFixture) => !includeMine && (f.homeId === s.career.clubId || f.awayId === s.career.clubId);

    // The simplified background match chooses an available XI, with no simulated
    // substitutions or invented ratings. Only newly played fixtures are counted.
    let pStats = s.playerStats ?? {};
    const aiXI = (clubId: string, opponentId: string) => {
      const club = clubByIdSafe(clubId), opponent = clubByIdSafe(opponentId);
      return aiStartingPlayers(squads[clubId] ?? [], club && opponent ? aiDefaultTactic(club, opponent).formation : '4-3-3');
    };
    const recordSide = (clubId: string, opponentId: string, goals: number, statRng: () => number) => {
      const squad = squads[clubId] ?? [];
      pStats = recordAiMatch(pStats, clubId, aiXI(clubId, opponentId), goals, statRng, squad.length > 0);
    };
    // New cup/friendly attribution must not consume the shared score RNG.
    const independentStatsRng = (comp: string, homeId: string, awayId: string) =>
      mulberry32((worldSeed + day * 9973 + seedShift * 173 + hash32(`ai-stats|${comp}|${homeId}|${awayId}`)) >>> 0);
    // C3: xG ana rng akışından BAĞIMSIZ tohumla üretilir; mevcut skor determinizmi değişmez
    const cfg = xgConfig(settings());
    const aiXg = (f: DemoFixture): [number, number] => {
      const xgRng = mulberry32((worldSeed + day * 7919 + seedShift * 131 + hash32(`${f.comp}|${f.homeId}|${f.awayId}`)) >>> 0);
      return fixtureXgPair(effectiveStrength(f.homeId), effectiveStrength(f.awayId), xgRng, cfg);
    };
    fixtures = fixtures.map((f) => {
      if (f.played || f.day !== day || isMine(f)) return f;
      const [hg, ag] = simGoals(effectiveStrength(f.homeId), effectiveStrength(f.awayId), rng);
      table = applyResultToTable(table, f, hg, ag);
      if (f.comp === 'lig') {
        recordSide(f.homeId, f.awayId, hg, rng);
        recordSide(f.awayId, f.homeId, ag, rng);
      }
      const [xgHome, xgAway] = aiXg(f);
      return { ...f, played: true, hg, ag, xgHome, xgAway };
    });

    // Kupa grup maçları
    let cupFixtureChanged = false;
    const newCupFixtures = cup.fixtures.map((f) => {
      if (f.played || f.day !== day || isMine(f)) return f;
      const [hg, ag] = simGoals(effectiveStrength(f.homeId), effectiveStrength(f.awayId), rng);
      const statRng = independentStatsRng(f.comp, f.homeId, f.awayId);
      recordSide(f.homeId, f.awayId, hg, statRng);
      recordSide(f.awayId, f.homeId, ag, statRng);
      const [xgHome, xgAway] = aiXg(f);
      cupFixtureChanged = true;
      return { ...f, played: true, hg, ag, xgHome, xgAway };
    });
    if (cupFixtureChanged) cup = { ...cup, fixtures: newCupFixtures };

    // Hazırlık maçları (AI tarafı yok ama güvenlik için)
    friendlies = friendlies.map((f) => {
      if (f.played || f.day !== day || isMine(f)) return f;
      const [hg, ag] = simGoals(effectiveStrength(f.homeId), effectiveStrength(f.awayId), rng);
      const statRng = independentStatsRng(f.comp, f.homeId, f.awayId);
      recordSide(f.homeId, f.awayId, hg, statRng);
      recordSide(f.awayId, f.homeId, ag, statRng);
      const [xgHome, xgAway] = aiXg(f);
      return { ...f, played: true, hg, ag, xgHome, xgAway };
    });

    // Kupa KO turları (AI)
    const mineId = s.career.clubId;
    const newRounds = cup.rounds.map((r) => {
      // Do not change an already recorded champion. For an in-progress old
      // save, resolve only still-unplayed AI ties whose scheduled day passed.
      if (cup.champion || r.day > day || r.ties.every((t) => t.winner)) return r;
      const ties = r.ties.map((t) => {
        if (t.winner || (!includeMine && (t.homeId === mineId || t.awayId === mineId))) return t;
        const [hg, ag] = simGoals(effectiveStrength(t.homeId), effectiveStrength(t.awayId), rng);
        let winner = hg > ag ? t.homeId : ag > hg ? t.awayId : null;
        let pens = false;
        if (!winner) { pens = true; winner = rng() < 0.5 ? t.homeId : t.awayId; }
        const statRng = independentStatsRng('kupa-ko', t.homeId, t.awayId);
        recordSide(t.homeId, t.awayId, hg, statRng);
        recordSide(t.awayId, t.homeId, ag, statRng);
        return { ...t, hg, ag, pens, winner };
      });
      const played = ties.every((t) => t.winner);
      return { ...r, ties, played };
    });
    if (JSON.stringify(newRounds) !== JSON.stringify(cup.rounds)) cup = { ...cup, rounds: newRounds };

    // International group/knockout fixtures use foreign fictional squads but never touch domestic league tables.
    for (const fixture of internationalFixtures(international.cups)) {
      if (fixture.played || fixture.day !== day || isMine(fixture)) continue;
      const [hg, ag] = simGoals(effectiveStrength(fixture.homeId), effectiveStrength(fixture.awayId), rng);
      const homeSquad = squads[fixture.homeId] ?? [], awaySquad = squads[fixture.awayId] ?? [];
      const homeXI = aiXI(fixture.homeId, fixture.awayId), awayXI = aiXI(fixture.awayId, fixture.homeId);
      const homeScorers = aiGoalScorers(homeXI, hg, rng, homeSquad.length > 0);
      const awayScorers = aiGoalScorers(awayXI, ag, rng, awaySquad.length > 0);
      let internationalCups = recordInternationalResult(international.cups, fixture, hg, ag, worldSeed + day * 313);
      internationalCups = recordInternationalScorers(internationalCups, fixture.internationalCupId, [
        ...homeScorers.map((player) => ({ playerId: player.id, clubId: fixture.homeId, goals: 1 })),
        ...awayScorers.map((player) => ({ playerId: player.id, clubId: fixture.awayId, goals: 1 })),
      ]);
      international = { ...international, cups: internationalCups };
      pStats = recordAiMatch(pStats, fixture.homeId, homeXI, hg, rng, homeSquad.length > 0, homeScorers);
      pStats = recordAiMatch(pStats, fixture.awayId, awayXI, ag, rng, awaySquad.length > 0, awayScorers);
    }

    return { s: { ...s, fixtures, table, cup, international, friendlies, playerStats: pStats }, notes };
  };

  const evolvePlayers = (s: PersistedState, newDay: number, playedToday: string | null, actualPlayedIds?: string[]): Record<string, Partial<Player>> => {
    const patch = { ...s.playerPatch };
    const rng = mulberry32(worldSeed + newDay * 313);
    const squad = squads[s.career.clubId] ?? [];
    const playedSet = new Set<string>();
    if (playedToday) {
      if (actualPlayedIds !== undefined) {
        // The real report, including injury-approved players and substitutes, is
        // authoritative. An unused substitute must not tire as if they played.
        actualPlayedIds.forEach((id) => playedSet.add(id));
      } else {
        // Legacy match results without a player report keep the old approximation.
        [...squad]
          .filter((p) => (patch[p.id]?.injuredDays ?? p.injuredDays) <= 0 && (patch[p.id]?.suspendedMatches ?? p.suspendedMatches) <= 0)
          .sort((a, b) => ((patch[b.id]?.form ?? b.form) + (patch[b.id]?.fitness ?? b.fitness)) - ((patch[a.id]?.form ?? a.form) + (patch[a.id]?.fitness ?? a.fitness)))
          .slice(0, 18).forEach((p) => playedSet.add(p.id));
      }
    }
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    squad.forEach((p) => {
      if (s.removedPlayers.includes(p.id)) return;
      const cur = patch[p.id] ? { ...p, ...patch[p.id] } : p;
      let { form, fitness, sharpness, injuredDays, suspendedMatches, ratings } = cur;
      let injury = cur.injury;
      // Recovery is a calendar-day operation, not a second post-match day.
      if (!playedToday) {
        injuredDays = Math.max(0, injuredDays - 1);
        if (injury) {
          injury = { ...injury, daysRemaining: injuredDays };
          const healthLvl2 = (s.career.clubFacilities?.health ?? clubById(s.career.clubId).facilities.health) || 2;
          if (injuredDays > 0 && healthLvl2 >= 3 && injuredDays % 7 === 0 && rng() < (healthLvl2 - 2) * 0.33) {
            injuredDays = Math.max(0, injuredDays - 1); // sağlık tesisi 3+: erken iyileşme şansı
            injury = { ...injury, daysRemaining: injuredDays };
          }
          if (injuredDays === 0) injury = undefined;
        }
      }
      if (playedToday && playedSet.has(p.id)) {
        fitness = clamp(fitness - (7 + Math.floor(rng() * 7)), 25, 100);      // maç yorgunluğu
        sharpness = clamp(sharpness + 6, 0, 100);
        form = clamp(form + Math.floor(rng() * 7) - 2, 20, 99);              // forma hafif yükseliş eğilimi
        // Previously a demo roll created and immediately erased a fictitious ban.
        // Consume the historical roll so unrelated injury randomness stays stable.
        rng();
        // Sakatlık riski (§10.7 injuryRate ayarı + yorgunluk)
        const injMul = s.career.settings.injuryRate === 'dusuk' ? 0.4 : s.career.settings.injuryRate === 'yuksek' ? 2 : 1;
        const healthLvl = (s.career.clubFacilities?.health ?? clubById(s.career.clubId).facilities.health) || 2;
        const healthDrain = 1 - (healthLvl - 1) * 0.08; // seviye başına %8 daha seyrek
        if (injuredDays === 0 && rng() < 0.018 * injMul * (fitness < 45 ? 2.2 : 1) * healthDrain) {
          const it = INJURY_TYPES[Math.floor(rng() * INJURY_TYPES.length)];
          injuredDays = it.days[0] + Math.floor(rng() * (it.days[1] - it.days[0]));
          injury = { type: it.type, name: it.name, daysRemaining: injuredDays, severity: it.sev, canPlayWithRisk: it.risk };
        }
      } else if (!playedToday) {
        fitness = clamp(fitness + 6, 0, 100);                                 // takvim günü dinlenme
        sharpness = clamp(sharpness - 1.5, 0, 100);
        form = clamp(form + Math.floor(rng() * 5) - 2, 20, 99);
      } else {
        // The day was already recovered on advanceDay. Unused players do not
        // receive a second rest, but a pre-existing ban is served by this match.
        rng(); // retain the historical form roll for subsequent match players
        if (suspendedMatches > 0) suspendedMatches = Math.max(0, suspendedMatches - 1);
      }
      // Mentoring is a daily activity and must not run twice on match day.
      if (!playedToday && cur.mentorId && cur.age <= 23) {
        const mentor = squad.find((m) => m.id === cur.mentorId);
        if (mentor && mentor.age >= 29) {
          sharpness = clamp(sharpness + 0.5, 0, 100);
          form = clamp(form + 0.3, 20, 99);
          if (cur.age <= 21 && mentor.ratings.gen >= ratings.gen + 8 && ratings.gen < cur.potential && rng() < 0.012) {
            // Ağabey gözetiminde seyrek gelişim sıçraması: yetenekler +1, GEN formülden (Tur 144).
            const lifted = { ...ratings };
            for (const key of genWeightedKeys(cur.group)) lifted[key] = (lifted[key] ?? 50) + 1;
            lifted.gen = calcGen(cur.group, lifted);
            if (lifted.gen <= cur.potential) ratings = lifted;
          }
        }
      }
      // Evolving fitness must not erase unrelated saved fields (wage, contract,
      // mentor, age and career history are also stored in the same patch).
      patch[p.id] = { ...(patch[p.id] ?? {}), form: Math.round(form), fitness: Math.round(fitness), sharpness: Math.round(sharpness), injuredDays, injury, suspendedMatches: Math.max(0, Math.round(suspendedMatches)), ratings };
    });
    return patch;
  };

  const maybeSpawnOffer = (s: PersistedState, newDay: number): { offers: IncomingOffer[]; notes: string[] } => {
    const notes: string[] = [];
    if (s.career.jobSearch || !inWindow(newDay)) return { offers: s.incomingOffers, notes };
    const rng = mulberry32(worldSeed + newDay * 6617);
    if (rng() > 0.16) return { offers: s.incomingOffers, notes };
    const squad = (squads[s.career.clubId] ?? []).filter((p) => !s.removedPlayers.includes(p.id));
    if (!squad.length) return { offers: s.incomingOffers, notes };
    // Hedef önceliği: satış listesi > yüksek performanslı genç/yıldız
    const listed = squad.filter((p) => s.transferListed.includes(p.id));
    const pool = listed.length ? listed : [...squad].sort((a, b) => b.ratings.gen - a.ratings.gen).slice(0, 7);
    const target = pool[Math.floor(rng() * pool.length)];
    if (s.incomingOffers.some((o) => o.playerId === target.id && o.state === 'open')) return { offers: s.incomingOffers, notes };
    if (target.wage < 500 && !listed.length && rng() < 0.5) return { offers: s.incomingOffers, notes }; // düşük profil oyuncuya seyrek ilgi
    const otherClubs = CLUBS.filter((c) => c.id !== s.career.clubId);
    const buyers = otherClubs.filter((c) => c.strength >= target.ratings.gen - 6);
    // A star can exceed every club's strength filter. Keep the same RNG draws,
    // but never let the fallback make the selling club its own buyer.
    const buyer = buyers[Math.floor(rng() * buyers.length)] ?? otherClubs[Math.floor(rng() * otherClubs.length)];
    if (!buyer) return { offers: s.incomingOffers, notes };
    const value = playerValue(target, s.leagueOf[s.career.clubId]);
    const fee = Math.round(value * (0.75 + rng() * 0.7) * 10) / 10;
    const of: IncomingOffer = {
      id: `of-${newDay}-${target.id}`,
      playerId: target.id, fromClubId: buyer.id, fee,
      day: newDay, expiresDay: newDay + 5, negotiable: rng() < 0.7, state: 'open',
    };
    notes.push(`📩 ${buyer.name}, ${target.name} için ₺${fee}M teklif gönderdi (Piyasa → Gelen Teklifler).`);
    return { offers: [of, ...s.incomingOffers], notes };
  };

  const buildKnockouts = (s: PersistedState): { s: PersistedState; notes: string[] } => {
    const notes: string[] = [];
    const cup = s.cup;
    if (cup.champion || cup.rounds.length > 0) return { s, notes };
    const allPlayed = cup.fixtures.length > 0 && cup.fixtures.every((f) => f.played);
    if (!allPlayed) return { s, notes };
    const winners: string[] = [];
    const seconds: { id: string; pts: number; gd: number; gf: number }[] = [];
    Object.keys(cup.groups).forEach((g) => {
      const t = cupGroupTable(cup, g);
      winners.push(t[0].clubId);
      seconds.push({ id: t[1].clubId, pts: t[1].pts, gd: t[1].gf - t[1].ga, gf: t[1].gf });
    });
    seconds.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
    const rng = mulberry32(worldSeed + 9999);
    const shuffle = (items: string[]) => {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
      return items;
    };
    const seeds = shuffle([...winners]);
    const unseeds = shuffle(seconds.slice(0, 7).map((x) => x.id));
    // Nine group winners and seven runners-up make seven mixed ties plus one
    // winner-v-winner tie. Never draw the last opponent from an unreduced pool.
    const qualified = [...seeds, ...unseeds];
    if (seeds.length !== 9 || unseeds.length !== 7 || new Set(qualified).size !== 16) return { s, notes };
    const ties: CupTie[] = unseeds.map((awayId, i) => ({ id: `r16-${i}`, homeId: seeds[i], awayId }));
    ties.push({ id: 'r16-7', homeId: seeds[7], awayId: seeds[8] });
    const day = nextCupRoundDay(s, CUP_R16_DAY, qualified);
    const userIn = ties.some((t) => t.homeId === s.career.clubId || t.awayId === s.career.clubId);
    notes.push(userIn
      ? 'Miras Kupası: Son 16 turuna yükseldin! Eşleşmen Müsabakalar → Miras Kupası ekranında.'
      : 'Miras Kupası grup aşaması tamamlandı. Son 16 kura yapıldı.');
    return { s: { ...s, cup: { ...cup, rounds: [{ name: 'Son 16', day, ties, played: false }] } }, notes };
  };

  const advanceKnockouts = (s: PersistedState): { s: PersistedState; notes: string[] } => {
    const notes: string[] = [];
    const cup = s.cup;
    // A recorded champion, including one from an old save, is historical data.
    // A confirmed cancellation has no winner and must not be redrawn.
    if (cup.champion || !cup.rounds.length || hasConfirmedCupCancellation(cup, s.inbox, s.seasonNo, s.career.day)) return { s, notes };
    const idx = cup.rounds.length - 1;
    const r = cup.rounds[idx];
    // Winners, not the cached `played` flag, are the evidence for advancement.
    // An incomplete earlier round must not be skipped or silently fabricated.
    const complete = (round: typeof r) => round.ties.length > 0 && round.ties.every((tie) =>
      !!tie.winner && (tie.winner === tie.homeId || tie.winner === tie.awayId));
    if (!cup.rounds.every(complete)) return { s, notes };
    if (r.name === 'Final') {
      const tie = r.ties.length === 1 ? r.ties[0] : undefined;
      if (!tie?.winner || tie.homeId === tie.awayId) return { s, notes };
      notes.push(`${clubById(tie.winner).name} Miras Kupası'nı kazandı! Final: Birlik Miras Stadyumu.`);
      return { s: { ...s, cup: { ...cup, champion: tie.winner } }, notes };
    }
    const sched: Record<string, { name: string; day: number; ties: number }> = {
      'Son 16': { name: 'Çeyrek Final', day: CUP_QF_DAY, ties: 8 },
      'Çeyrek Final': { name: 'Yarı Final', day: CUP_SF_DAY, ties: 4 },
      'Yarı Final': { name: 'Final', day: CUP_FINAL_DAY, ties: 2 },
    };
    const nxt = sched[r.name];
    if (!nxt || r.ties.length !== nxt.ties) return { s, notes };
    const rng = mulberry32(worldSeed + idx * 137 + 55);
    const winners = r.ties.map((tie) => tie.winner!);
    for (let i = winners.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [winners[i], winners[j]] = [winners[j], winners[i]];
    }
    // Some old draws contained a duplicate club. Preserve their actual results
    // and avoid self-matches whenever a legitimate pairing is still possible.
    const pair = (remaining: string[]): [string, string][] | null => {
      if (!remaining.length) return [];
      const [home, ...rest] = remaining;
      for (let i = 0; i < rest.length; i++) {
        if (home === rest[i]) continue;
        const tail = pair([...rest.slice(0, i), ...rest.slice(i + 1)]);
        if (tail) return [[home, rest[i]], ...tail];
      }
      return null;
    };
    const pairs = pair(winners);
    if (!pairs) {
      notes.push('Miras Kupası: Eski kurada aynı kulüp birden fazla kez tur atlamış; mevcut sonuçlar değiştirilmeden yeni eşleşme oluşturulamıyor.');
      return { s, notes };
    }
    const ties: CupTie[] = pairs.map(([homeId, awayId], i) => ({ id: `${nxt.name}-${i}`, homeId, awayId }));
    const day = nextCupRoundDay(s, nxt.day, winners);
    notes.push(`Miras Kupası: ${nxt.name} kurası ${dayToDate(day).split(' ').slice(0, 2).join(' ')} tarihinde.`);
    return { s: { ...s, cup: { ...cup, rounds: [...cup.rounds, { name: nxt.name, day, ties, played: false }] } }, notes };
  };

  const finishUserFixture = (s: PersistedState, fx: DemoFixture, hg: number, ag: number, xgHome?: number, xgAway?: number): PersistedState => {
    const xgBlock = typeof xgHome === 'number' && typeof xgAway === 'number' ? { xgHome, xgAway } : {};
    const add = (arr: DemoFixture[]) => arr.map((f) => (f.day === fx.day && f.homeId === fx.homeId && f.awayId === fx.awayId && f.comp === fx.comp && !f.played ? { ...f, played: true, hg, ag, ...xgBlock } : f));
    let table = applyResultToTable(s.table, fx, hg, ag);
    let fixtures = s.fixtures;
    let friendlies = s.friendlies;
    let cup = s.cup;
    let international = s.international;
    if (fx.comp === 'lig') fixtures = add(fixtures);
    else if (fx.comp === 'hazirlik') friendlies = add(friendlies);
    else if (fx.comp === 'kupa') cup = { ...cup, fixtures: cup.fixtures.map((f) => (f.day === fx.day && f.homeId === fx.homeId && f.awayId === fx.awayId ? { ...f, played: true, hg, ag, ...xgBlock } : f)) };
    else if (fx.comp === 'kupa-ko' && !cup.champion) cup = { ...cup, rounds: cup.rounds.map((r) => {
      // An overdue tie can be played today without changing the stored round's
      // historic date. Match the round and teams; never overwrite a winner.
      const sameRound = (!fx.koRound || fx.koRound === r.name) && (r.day === fx.day || (r.day < fx.day && fx.koRound === r.name));
      if (!sameRound || !r.ties.some((t) => !t.winner && t.homeId === fx.homeId && t.awayId === fx.awayId)) return r;
      const ties = r.ties.map((t) => (!t.winner && t.homeId === fx.homeId && t.awayId === fx.awayId) ? {
        ...t, hg, ag, pens: hg === ag,
        winner: hg > ag ? fx.homeId : ag > hg ? fx.awayId
          : mulberry32((s.career.seed + fx.day * 197 + hg * 13 + ag * 7) >>> 0)() < 0.5 ? fx.homeId : fx.awayId,
      } : t);
      return { ...r, ties, played: ties.every((t) => !!t.winner) };
    }) };
    else if (fx.comp === 'intl-grup' || fx.comp === 'intl-ko') international = { ...international, cups: recordInternationalResult(international.cups, fx, hg, ag, s.career.seed + fx.day * 313) };
    return { ...s, table, fixtures, friendlies, cup, international };
  };

  const startNewSeason = (s: PersistedState): { s: PersistedState; notes: string[] } => {
    const notes: string[] = [];
    // Resolve the actual state being closed, including any transaction batched
    // before React rendered. Every registered player is processed exactly once.
    const seasonSquads = resolveWorldSquads(baseSquads, s);
    const seasonPlayers = new Map(Object.values(seasonSquads).flat().map((player) => [player.id, player]));
    const jobless = !!s.career.jobSearch;
    const lid = s.leagueOf[s.career.clubId];
    const myTable = s.table[lid];
    const myRank = myTable.findIndex((r) => r.clubId === s.career.clubId) + 1;
    const myPts = myTable.find((r) => r.clubId === s.career.clubId)?.pts ?? 0;
    const cupCancelled = hasConfirmedCupCancellation(s.cup, s.inbox, s.seasonNo, s.career.day);
    const cupReach = cupCancelled ? 'İptal edildi' : !s.cup.rounds.length ? 'Grup Aşaması' : s.cup.champion === s.career.clubId ? 'Şampiyon' : (s.cup.rounds[s.cup.rounds.length - 1].ties.some((t) => t.homeId === s.career.clubId || t.awayId === s.career.clubId) ? s.cup.rounds[s.cup.rounds.length - 1].name : 'Tur');
    const season = seasonLabel(s.seasonNo);
    if (cupCancelled) notes.push('Miras Kupası onayınla iptal edildi; şampiyon ve finalist belirlenmedi. Önceki sonuçlar Gelen Kutusu arşivinde korunuyor.');
    // v4: kapanan sezonun xG/şut/korner özeti arşivden türetilir (yeni maç oynanmaz)
    const summary = seasonSummary(s.matchReports ?? [], s.career.clubId, s.seasonNo);
    const history = jobless ? s.seasonHistory : [...s.seasonHistory, {
      season, clubId: s.career.clubId, leagueId: lid, rank: myRank, pts: myPts, cup: cupReach,
      ...(summary.matches > 0 ? { xgf: summary.xgf, xga: summary.xga, shotAccuracy: summary.shotAccuracy ?? undefined, cornersPerMatch: summary.cornersPerMatch ?? undefined } : {}),
    }];
    // A cup might have been won by an AI manager before an appointment. Only
    // credit it to this career when its final is present in the user's archive.
    const managedFinal = (day: number, homeId: string, awayId: string, comp: MatchArchiveEntry['comp'], mayBeOverdue = false) => (s.matchReports ?? []).some((report) =>
      report.seasonNo === s.seasonNo && (report.day === day || (mayBeOverdue && report.day > day && report.day <= s.career.day))
      && report.comp === comp && report.homeId === homeId && report.awayId === awayId);
    const domesticFinal = s.cup.rounds.find((round) => round.name === 'Final');
    const wonDomesticFinal = s.cup.champion === s.career.clubId && !!domesticFinal?.ties.some((tie) =>
      tie.winner === s.career.clubId && managedFinal(domesticFinal.day, tie.homeId, tie.awayId, 'kupa-ko', true));
    const arrivals = s.inbox.map(parseJobMoveMessage).filter((move) => move && move.seasonNo === s.seasonNo && move.clubId === s.career.clubId && move.day <= s.career.day);
    const appointmentDay = Math.max(0, ...arrivals.map((move) => move!.day));
    const managedLeague = (s.matchReports ?? []).some((report) => report.seasonNo === s.seasonNo && report.comp === 'lig'
      && report.day >= appointmentDay && report.day <= s.career.day && (report.homeId === s.career.clubId || report.awayId === s.career.clubId));
    let trophies = [...(s.career.trophyCabinet ?? [])];
    if (!jobless) {
      if (myRank === 1 && managedLeague) trophies = addCareerTrophy(trophies, { season, type: 'lig', title: `${LEAGUES[lid].name} Şampiyonluğu` });
      if (wonDomesticFinal) trophies = addCareerTrophy(trophies, { season, type: 'kupa', title: 'Miras Kupası' });
      (s.international?.cups ?? []).filter((competition) => competition.champion === s.career.clubId && competition.rounds.some((round) =>
        round.name === 'Final' && round.ties.some((tie) => tie.winner === s.career.clubId && managedFinal(round.day, tie.homeId, tie.awayId, 'intl-ko'))))
        .forEach((competition) => { trophies = addCareerTrophy(trophies, { season, type: 'kupa', title: competition.name }); });
      if (myRank <= 2 && lid !== 'zirve' && managedLeague) trophies = addCareerTrophy(trophies, { season, type: 'yukse', title: `${LEAGUES[lid].name}'den yükselme` });
    }
    // SeasonFinale hesaplaması myNewLeague sonrasında yapılacak

    // Ödül (§12.2 öneri tablosu)
    const prizeTable: Record<LeagueId, number[]> = { zirve: [25, 15, 10, 8, 5, 2], gecit: [9, 6.5, 4.5, 3.5, 2, 0.8], kok: [4.5, 3, 2.2, 1.6, 0.8, 0.3] };
    const prizeBand = prizeTable[lid];
    const prize = jobless ? 0 : myRank <= 6 ? prizeBand[Math.min(myRank - 1, 5)] : prizeBand[5];
    const champ = myTable[0].clubId;
    notes.push(`${season} sezonu kapandı: ${clubById(champ).name} ${LEAGUES[lid].short} şampiyonu.`);
    if (jobless) notes.push('İş arayışı sürüyor; eski kulübün sezon sonucu kariyer başarısı olarak yazılmadı.');
    else notes.push(`Kulübün ${myRank}. bitirdi (${myPts} puan). Ödül: ₺${prize}M.`);

    // FAZ 4: yeni sezonda oyuncu istatistik merkezi sıfırlanır
    // (sezona ait gol kralı/asist kralı ayrıldığı için sezonsal; sonraki genişleme: kariyer toplamı)

    // Terfi/düşme: Zirve son2↔Geçit ilk2, Geçit son2↔Kök ilk2; Kök son 2 düşmez (ilk sürüm)
    const leagueOf = { ...s.leagueOf };
    const zr = s.table.zirve, gc = s.table.gecit, kk = s.table.kok;
    zr.slice(-2).forEach((r) => { leagueOf[r.clubId] = 'gecit'; notes.push(`${clubById(r.clubId).name} Geçit Ulusal'a düştü.`); });
    gc.slice(0, 2).forEach((r) => { leagueOf[r.clubId] = 'zirve'; notes.push(`${clubById(r.clubId).name} Miras Zirve'ye yükseldi!`); });
    gc.slice(-2).forEach((r) => { leagueOf[r.clubId] = 'kok'; notes.push(`${clubById(r.clubId).name} Kök Bölge'ye düştü.`); });
    kk.slice(0, 2).forEach((r) => { leagueOf[r.clubId] = 'gecit'; notes.push(`${clubById(r.clubId).name} Geçit Ulusal'a yükseldi!`); });
    const myNewLeague = leagueOf[s.career.clubId];
    if (!jobless && myNewLeague !== lid) {
      const order: LeagueId[] = ['zirve', 'gecit', 'kok'];
      notes.push(order.indexOf(myNewLeague) < order.indexOf(lid) ? `Kulübün yükseldi: ${LEAGUES[myNewLeague].name}.` : `Kulübün düştü: ${LEAGUES[myNewLeague].name}.`);
    }

    const ratedSeason = seasonRatings(s.playerStats ?? {}, s.matchReports ?? [], s.seasonNo);
    const seasonFinale: SeasonFinaleState | null = jobless ? null : {
      season, clubId: s.career.clubId, leagueId: lid, rank: myRank, pts: myPts, cup: cupReach,
      championId: champ, cupWinnerId: s.cup.champion ?? null,
      promoted: myNewLeague === 'zirve' && lid !== 'zirve' || (lid === 'kok' && myNewLeague === 'gecit'),
      relegated: (lid === 'zirve' && myNewLeague === 'gecit') || (lid === 'gecit' && myNewLeague === 'kok'),
      champion: champ === s.career.clubId,
      cupWon: s.cup.champion === s.career.clubId,
      // Dalga 4: ödüller — playerStats aşağıda sıfırlanmadan ÖNCE hesaplanır
      awards: computeSeasonAwards(s.playerStats ?? {}, (pid) => seasonPlayers.get(pid)?.age ?? null, 8, ratedSeason),
    };

    const newSeasonNo = s.seasonNo + 1;
    notes.push(`${2026 + s.seasonNo}–${26 + newSeasonNo} sezonu fikstürleri yenilendi; kamp ve transfer dönemi açıldı.`);
    const cup = buildCup(worldSeed + newSeasonNo * 31);
    const previousInternational = s.international;
    const internationalArchive = [...(s.internationalArchive ?? []), ...archiveInternationalSeason(previousInternational)].slice(-64);
    const international = buildInternationalSeason({ seasonNo: newSeasonNo, seed: worldSeed + newSeasonNo * 97, tables: s.table, domesticCup: s.cup });
    notes.push(`Uluslararası kura tamamlandı: ${international.cups.map((competition) => `${competition.name} (${competition.qualifiers.length}/16)`).join(' · ')}.`);

    // ── Aşama 2 sezon geçiş gelişimi: yaşlanma/gelişim/emeklilik + genç katılım (§8.3, §14) ──
    const rngAge = mulberry32(worldSeed + newSeasonNo * 4243);
    const playerPatch = { ...s.playerPatch };
    const removedPlayers = [...s.removedPlayers];
    const extraPlayers = [...s.extraPlayers];
    const clampAge = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    let retirees = 0, youths: { cid: string; p: Player }[] = [];
    // Dalga 3: kiralık dönüşleri (önce kiralık iade; sonra Bosman serbestleri)
    const loansBefore = s.loans ?? [];
    const backHome: Record<string, string> = {};
    const returnedLoans: { id: string; name: string }[] = [];
    expiringLoans(loansBefore, newSeasonNo).forEach((l) => {
      backHome[l.playerId] = l.fromClub;
      // The borrowing club only paid a share. Restore the exact saved parent
      // wage, never infer an unknown original amount for pre-feature loans.
      if (typeof l.parentWage === 'number' && Number.isFinite(l.parentWage) && l.parentWage >= 0) {
        playerPatch[l.playerId] = { ...(playerPatch[l.playerId] ?? {}), wage: l.parentWage };
      }
      const nm = playerPatch[l.playerId]?.name ?? seasonSquads[l.toClub]?.find((x) => x.id === l.playerId)?.name ?? l.playerId;
      returnedLoans.push({ id: l.playerId, name: String(nm) });
    });
    // Loan-return messages are emitted after contract expiry and retirement are
    // resolved; a player who becomes free cannot also be said to have returned.
    // Dalga 3: Bosman — sözleşmesi 0'a düşenler serbest
    const bosmanFA: Record<string, string> = {};
    const myLeavers: string[] = [];
    const allLeavers: { cid: string; name: string }[] = [];
    Object.entries(seasonSquads).forEach(([cid, arr]) => {
      arr.forEach((p0) => {
        if (removedPlayers.includes(p0.id)) return;
        // playerClub/seasonSquads is the authoritative owner; an old patch can
        // still name the borrower after a loan has already returned home.
        const cur = { ...p0, ...(playerPatch[p0.id] ?? {}), clubId: cid };
        const age = cur.age + 1;
        const r = { ...cur.ratings };
        // Gelişim: <24 potansiyele doğru; 31+ doğal düşüş (§8.6)
        if (age < 24 && cur.potential > r.gen) {
          // P2: oynama payına göre; zar çağrısı sayısı değişmez.
          const grow = seasonGrowthAmount(1 + Math.floor(rngAge() * 3), s.playerStats?.[cur.id]?.apps, cur.potential - r.gen);
          // Tur 144: GEN, yetenek değerlerinden hesaplanır. Her ağırlıklı yetenek grow kadar artar; GEN artışı grow olur.
          for (const key of genWeightedKeys(cur.group)) r[key] = clampAge((r[key] ?? 50) + grow, 35, 97);
          r.gen = calcGen(cur.group, r);
        } else if (age >= declineStartAge(cur.group)) {
          // P3: düşüş başlangıcı pozisyona göre (varsayılan 31 eski davranış).
          const drop = seasonDecline(age, cur.group, rngAge);
          // Tur 144: düşüş de yetenekler üzerinden uygulanır; GEN düşüşü drop kadar olur ve formülle tutarlı kalır.
          for (const key of genWeightedKeys(cur.group)) r[key] = clampAge((r[key] ?? 50) - drop, 30, 97);
          r.gen = calcGen(cur.group, r);
        }
        const owner = backHome[p0.id] ?? cid;
        const free = isFreeClub(owner);
        const cy = free ? 0 : Math.max(0, (cur.contractYears ?? 3) - 1);
        // Loan return happens first; an expiring parent contract must still
        // become free in this same season rather than linger at zero years.
        if (!free && cy === 0) {
          bosmanFA[p0.id] = FREE_CLUB;
          allLeavers.push({ cid: owner, name: cur.name });
          if (owner === s.career.clubId) myLeavers.push(cur.name);
          // serbest oyuncu yaşlanmaya devam eder; formu piyasaya göre düşer
          playerPatch[p0.id] = { ...(playerPatch[p0.id] ?? {}), age: cur.age + 1, contractYears: 0, form: Math.max(45, cur.form - 8), fitness: Math.max(70, cur.fitness - 10), clubId: FREE_CLUB };
          return;
        }
        // Emeklilik: 36+ kesin-ish, 34-35 olasılıklı
        const retire = age >= 36 || (age >= 34 && rngAge() < 0.35);
        if (retire && !cur.important && age >= 34) {
          removedPlayers.push(p0.id);
          retirees++;
          return;
        }
        playerPatch[p0.id] = {
          ...(playerPatch[p0.id] ?? {}),
          age, contractYears: cy, ratings: r,
          form: 62 + Math.floor(rngAge() * 25), fitness: 88 + Math.floor(rngAge() * 10), sharpness: 35 + Math.floor(rngAge() * 30),
          injuredDays: 0, suspendedMatches: 0,
        };
      });
    });
    const retiredIds = new Set(removedPlayers);
    const reallyReturned = returnedLoans.filter((row) => !bosmanFA[row.id] && !retiredIds.has(row.id));
    const myReturners = reallyReturned.filter((row) => loansBefore.find((loan) => loan.playerId === row.id)?.toClub === s.career.clubId);
    const myLoanOutBack = reallyReturned.filter((row) => loansBefore.find((loan) => loan.playerId === row.id)?.fromClub === s.career.clubId);
    if (!jobless && myReturners.length) notes.push(`🔁 Kiralık dönüşü: ${myReturners.map((row) => row.name).join(', ')} kulüplerine geri döndü.`);
    if (!jobless && myLoanOutBack.length) notes.push(`🔁 Kiralık oyuncuların kadroya döndü: ${myLoanOutBack.map((row) => row.name).join(', ')}.`);
    // Replenish actual clubs only, after retirement, Bosman and loan returns
    // establish each player's new owner. FA/free are not clubs or academies.
    const occupiedIds = new Set([...seasonPlayers.keys(), ...extraPlayers.map((player) => player.id), ...removedPlayers]);
    const rosterSizes: Record<string, number> = Object.fromEntries(Object.keys(baseSquads).map((id) => [id, 0]));
    Object.entries(seasonSquads).forEach(([cid, arr]) => arr.forEach((player) => {
      if (retiredIds.has(player.id)) return;
      const owner = bosmanFA[player.id] ?? backHome[player.id] ?? cid;
      if (Object.prototype.hasOwnProperty.call(rosterSizes, owner)) rosterSizes[owner]++;
    }));
    Object.entries(rosterSizes).forEach(([cid, size]) => {
      const club = clubByIdSafe(cid);
      if (!club) return;
      let needed = Math.max(0, 19 - size), index = 0;
      while (needed > 0) {
        const y = genYouthRegen(club, worldSeed, newSeasonNo, index++, leagueOf[cid] ?? club.league);
        if (occupiedIds.has(y.id)) continue;
        occupiedIds.add(y.id);
        extraPlayers.push(y);
        youths.push({ cid, p: y });
        needed--;
      }
    });
    if (retirees) notes.push(`👴 Sezon sonunda ${retirees} oyuncu profesyonel futbolu bıraktı.`);
    if (allLeavers.length) notes.push(`📝 Bosman: ${allLeavers.length} oyuncunun sözleşmesi bitti — bedelsiz serbest piyasasında; ${allLeavers.slice(0, 3).map((l) => `${l.name} (${clubById(l.cid)?.short ?? l.cid})`).join(', ')}${allLeavers.length > 3 ? '…' : ''}`);
    if (!jobless && myLeavers.length) notes.push(`⚠️ Yenileme yapmadığın ${myLeavers.length} oyuncun serbest kaldı: ${myLeavers.join(', ')} — tekrar almak istersen bedelsiz ama piyasada kapışılır.`);
    const myYouths = youths.filter((y) => y.cid === s.career.clubId);
    if (!jobless && myYouths.length) notes.push(`🎓 Akademiden ${myYouths.length} genç A takıma çıktı: ${myYouths.slice(0, 2).map((y) => y.p.name).join(', ')}${myYouths.length > 2 ? '…' : ''}`);
    // Existing extraPlayers were already in seasonSquads; newly generated
    // youngsters start their first season at their generated age and contract.
    // v0.9.5 Şartname FAZ A: kariyer dökümü arşivi — sezon istatistikleri sıfırlanmadan oyuncu yamalarına yaz
    // (sahte veri yok: sadece maça çıkmış (apps>0) oyuncu satır alır)
    Object.values(s.playerStats ?? {}).forEach((row) => {
      if (!row.apps) return;
      const prev = playerPatch[row.playerId] ?? {};
      const hist = [...(prev.careerHistory ?? [])];
      hist.push({
        season: s.seasonNo, clubId: row.clubId,
        apps: row.apps, goals: row.goals, assists: row.assists,
        conceded: (row.conceded ?? 0) || undefined,
        cleanSheets: (row.cleanSheets ?? 0) || undefined,
        saves: (row.saves ?? 0) || undefined,
        // Zero is the existing numeric sentinel when no match rating exists.
        avgRating: ratedSeason[row.playerId] ? +ratedSeason[row.playerId].average.toFixed(2) : 0,
      });
      playerPatch[row.playerId] = { ...prev, careerHistory: hist };
    });
    const endedOwnership = new Set([...Object.keys(bosmanFA), ...removedPlayers]);
    const sellOnClauses = normalizeSellOnClauses(s.sellOnClauses);
    endedOwnership.forEach((id) => { delete sellOnClauses[id]; });
    const returnedFromMyClub = returnedLoans.filter((row) => loansBefore.find((loan) => loan.playerId === row.id)?.toClub === s.career.clubId).map((row) => row.id);
    const clubContext = clearPlayerClubContext(s, [...endedOwnership, ...returnedFromMyClub]);
    return {
      s: {
        ...s,
        ...clubContext,
        sellOnClauses,
        // Offer days reset with the season; no old negotiation remains open.
        incomingOffers: s.incomingOffers.map((offer) => offer.state === 'open' ? { ...offer, state: 'expired' as const } : offer),
        leagueOf,
        seasonNo: newSeasonNo,
        seasonHistory: history,
      playerStats: {},
        seasonFinale,
        table: initTables(leagueOf),
        fixtures: buildLeagueFixtures(leagueOf),
        friendlies: buildFriendlies(s.career.clubId, worldSeed + newSeasonNo * 31),
        cup,
        international, internationalArchive,
        budget: { ...s.budget, tb: balanceM(s.budget.tb + prize) },
        playerPatch, removedPlayers, extraPlayers,
        playerClub: { ...s.playerClub, ...backHome, ...bosmanFA },
        loans: activeLoans(loansBefore, newSeasonNo),
        career: {
          ...s.career, day: 1, week: 1, managerYellowCards: 0, academyIntake: undefined,
          trophyCabinet: trophies,
          culture: jobless ? s.career.culture : addSeasonCultureHonors(normalizeClubCulture(s.career.culture, s.career.seed, s.career.clubId, clubById(s.career.clubId).rivalIds ?? []), newSeasonNo, s.career.day),
          ...(s.career.jobSearch ? { jobSearch: { ...s.career.jobSearch, offers: computeJobOffers(CLUBS, leagueOf, s.career.jobSearch.firedFrom, s.career.seed, 1).map((offer) => offer.club.id) } } : {}),
        },
        inbox: [...s.inbox,
          { id: `szn-${newSeasonNo}`, kind: 'lig', title: `Yeni sezon: ${2026 + s.seasonNo}–${26 + newSeasonNo}`, body: jobless ? `Yeni fikstürler ve kupa kuraları hazır. İş arayışın devam ediyor; teklifler güncel liglere göre yenilendi.` : `${season} kulüp sezon sonucu arşivlendi. Yeni fikstürler ve Miras Kupası kuraları hazır. Geçen sezon: ${myRank}. sıra, ${myPts}p, kupa: ${cupReach}.`, day: 1, read: false },
        ],
      },
      notes,
    };
  };

  return { effectiveStrength, digestEngineRows, simGoals, applyResultToTable, simulateDayFixtures, evolvePlayers, maybeSpawnOffer, buildKnockouts, advanceKnockouts, finishUserFixture, startNewSeason };
}

export type SeasonSim = ReturnType<typeof createSeasonSim>;
