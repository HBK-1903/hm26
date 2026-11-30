// HM26 Aşama 1 — dünya çekirdeği: 3 lig + kupa + takvim + dünya dönemi/zorluk + otomatik kayıt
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

export const SEED_BASE = 20260803;
export { dayToDate };

export interface IncomingOfferResponse {
  ok: boolean;
  outcome?: 'accepted' | 'counter-accepted' | 'rejected';
  reason?: string;
  fee?: number;
  settlement?: SellOnSettlement;
  budgetAfter?: number;
}

export interface RenewalQuote {
  ok: boolean;
  reason?: string;
  accepted?: boolean;
  years?: number;
  wage?: number;
  demand?: number;
  bonus?: number;
  budgetAfter?: number;
}

export interface DemoMatchEvent { minute: number; text: string; kind: 'info' | 'goal' | 'card' | 'chance' | 'save' | 'var' | 'sub' | 'half' | 'injury' | 'coach'; side?: 'home' | 'away' | 'neutral'; path?: string[]; anim?: MatchStateEvent['anim']; playerId?: string; scorerId?: string; assisterId?: string; visualEvent?: 'free_kick' | 'brawl' | 'woodwork' | 'volley'; visualActors?: string[]; }
// Dalga 2 (§5-D): vuruş haritası noktası — dikey saha yüzde koordinatı (ev üst yarı, dep alt yarı)
export interface ShotDot { minute: number; side: 'home' | 'away'; x: number; y: number; xg: number; outcome: 'goal' | 'save' | 'miss' | 'clearance' | 'woodwork' }
export interface MatchCardRow { min: number; g: number; a: number; shots: number; saves: number; yellow: number; red: number; posGroup: string; rating: number }
export interface EngineRow { min: number; g: number; a: number; shots: number; saves: number; yellow: number; red: number; posGroup: string; endFit: number; rating: number }

export interface DemoMatchResult {
  homeId: string; awayId: string; hg: number; ag: number;
  events: DemoMatchEvent[]; xgHome: number; xgAway: number;
  posHome: number; shotsH: number; shotsA: number; shotsOnH: number; shotsOnA: number;
  insights: string[];
  // Dalga 2 (§5-D): gerçek istatistikler + vuruş haritası + 11'li karne
  cornersH: number; cornersA: number; foulsH: number; foulsA: number;
  yellowH: number; yellowA: number; redH: number; redA: number; savesH: number; savesA: number;
  wideH: number; wideA: number; centralH: number; centralA: number; pressWinsH: number; pressWinsA: number;
  shotsLog: ShotDot[];
  playerRows: Record<string, EngineRow>;
  referee?: { label: string; strictness: 'lenient' | 'balanced' | 'strict' };
  // Transient engine evidence; the existing player patch stores resulting status.
  injuries?: { playerId: string; days: number }[];
  suspensions?: { playerId: string; matches: number }[];
}

interface SeasonFinaleState {
  season: string; clubId: string; leagueId: LeagueId; rank: number; pts: number; cup: string;
  championId: string; cupWinnerId: string | null;
  promoted: boolean; relegated: boolean; champion: boolean; cupWon: boolean;
  awards?: SeasonAwards | null; // Dalga 4: sezon ödül töreni (hesaplanmadan önce sıfırlanan playerStats'ten)
}

interface PersistedState {
  seasonFinale: SeasonFinaleState | null;
  table: Record<LeagueId, TableRow[]>;
  fixtures: DemoFixture[];   // 3 lig
  friendlies: DemoFixture[];
  cup: Cup;
  international: InternationalSeason;
  internationalArchive: InternationalArchiveEntry[];
  inbox: InboxMsg[];
  tactics: TacticPlan[];
  extraSquads: Record<string, Player[]>;     // Aşama 1 uyumluluk — migrate edilir
  budget: { tb: number; wbExtra?: number };
  career: Career;
  seasonNo: number;
  leagueOf: Record<string, LeagueId>;
  // v4: sezon kapanış özet alanları (xgf/xga/şut isabeti/korner) opsiyonel — eski kayıtlarda yok
  seasonHistory: { season: string; clubId: string; leagueId: LeagueId; rank: number; pts: number; cup: string; xgf?: number; xga?: number; shotAccuracy?: number; cornersPerMatch?: number }[];
  transfers: { id: string; name: string; fee: number; wage: number; day: number }[]; // Aşama 1 basit log
  /** FAZ 4 — sezon boyu oyuncu istatistikleri (gol/asist/kart) */
  playerStats?: Record<string, {
    playerId: string; clubId: string;
    goals: number; assists: number; yellows: number; reds: number; ratingSum: number; apps: number;
    conceded?: number;    // gol yeme: aktif kaleci veya kaleye geçen saha oyuncusu
    cleanSheets?: number; // gol yememe (GK pozisyonu, min>0 & conceded==0)
    saves?: number;       // Dalga 1: kaleci kurtarışları (kurtarış yüzdesi için; eski kayıtlarda yok → 0)
  }>;
  // Aşama 2 — kalıcı dünya modeli
  playerClub: Record<string, string>;        // playerId → clubId (override; yoksa p.clubId)
  playerPatch: Record<string, Partial<Player>>; // dinamik durumlar + gelişim/yaşlanma
  extraPlayers: Player[];                    // serbest/youth regen üretilmiş nesneler
  removedPlayers: string[];                  // emekli/ayrılanlar (dünyadan çıkar)
  incomingOffers: IncomingOffer[];           // AI → kendi oyuncularına teklif
  transferLog: TransferLogEntry[];           // §11.5 geçmiş
  matchReports?: MatchArchiveEntry[];        // Wave 13: exact scored/referee/player-report evidence
  sellOnClauses?: Record<string, SellOnClause[]>; // Wave 11: future resale obligations, JSON-safe and backward compatible
  transferListed: string[];                  // satış listesi
  oppMatchDays: Record<string, number>;      // oyuncu bazlı maç ritmi (son maç günü)
  loans?: LoanEntry[];                       // Dalga 3: aktif kiralıklar (eski kayıtlarda boş)
  promises?: Record<string, MinutePromise>;  // Dalga 6: süre sözleri (playerId → söz)
  minuteNoted?: Record<string, number>;      // Dalga 6: son dakika-şikayeti bildirimi günü (30g soğuma)
  riskPlayIds?: string[];                    // v0.9.9: iğneyle oynatma onayı verilen sakat oyuncular (tek maçlık kumar)
  liveMatchCheckpoint?: LiveMatchCheckpoint; // v5: saved atomically with the career, absent outside a live match
}

type CareerTrophy = NonNullable<Career['trophyCabinet']>[number];
const seasonLabel = (seasonNo: number) => `${2025 + seasonNo}–${String(26 + seasonNo).padStart(2, '0')}`;
const addCareerTrophy = (trophies: CareerTrophy[], trophy: CareerTrophy): CareerTrophy[] =>
  trophies.some((row) => row.season === trophy.season && row.type === trophy.type && row.title === trophy.title)
    ? trophies : [...trophies, trophy];

function hasUnplayedClubFixtureToday(s: PersistedState): boolean {
  const mine = (fixture: { homeId: string; awayId: string }) => fixture.homeId === s.career.clubId || fixture.awayId === s.career.clubId;
  const fixtures = [...s.fixtures, ...s.friendlies, ...s.cup.fixtures, ...internationalFixtures(s.international.cups)];
  return fixtures.some((fixture) => !fixture.played && fixture.day === s.career.day && mine(fixture))
    || (!s.cup.champion && s.cup.rounds.some((round) => round.day <= s.career.day && round.ties.some((tie) => !tie.winner && mine(tie))));
}

// A draw may be recovered from an older in-progress save after its nominal
// date. New matches must be in the future: today's AI fixtures were already
// simulated before the draw. Avoid colliding with the participants' fixtures.
// Existing rounds and their recorded scores/dates are never rewritten here.
function nextCupRoundDay(s: PersistedState, nominalDay: number, clubs: string[]): number {
  let day = Math.max(nominalDay, s.career.day + 1);
  const participants = new Set(clubs);
  const fixtures = [...s.fixtures, ...s.friendlies, ...s.cup.fixtures, ...internationalFixtures(s.international.cups)];
  while (fixtures.some((fixture) => fixture.day === day && (participants.has(fixture.homeId) || participants.has(fixture.awayId)))) day++;
  return day;
}

/** Resolve ownership from the current state, including legacy/academy players.
 * One player ID is one world record, even if an older save contains duplicates. */
function resolveWorldSquads(baseSquads: Record<string, Player[]>, state: PersistedState): Record<string, Player[]> {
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
  for (const { base, originalClub } of records.values()) {
    const patch = state.playerPatch[base.id];
    let player = patch ? { ...base, ...patch } : base;
    // JSON omits `injury: undefined`; do not resurrect an old healed diagnosis.
    if (player.injuredDays <= 0 && player.injury) player = { ...player, injury: undefined };
    const clubId = state.playerClub[player.id] ?? originalClub;
    (merged[clubId] ??= []).push({ ...player, clubId });
  }
  return merged;
}

/** The squad must come from the current transaction state, not a rendered
 * closure: multiple actions can happen before React has rendered again. */
function incomingWageAllowance(state: PersistedState, squad: Player[], releasedWage = 0): number {
  const club = clubById(state.career.clubId);
  const baseM = leagueWageBudgetB(club, state.leagueOf[club.id] ?? club.league) / 1000;
  const cap = Math.round((baseM + (state.budget.wbExtra ?? 0)) * 1000);
  const payroll = squad.reduce((sum, player) => sum + player.wage, 0);
  return availableIncomingWage(cap - payroll, releasedWage);
}

/** These records describe the managed club's relationship with a player,
 * not permanent properties that should follow them to their next club. */
function clearPlayerClubContext(state: PersistedState, playerIds: Iterable<string>): Partial<PersistedState> {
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

function resolveNeedleRisk(cur: PersistedState, playedIds: string[], worldSeed: number, playerOf: (id: string) => Player | null): { state: PersistedState; aggravated: string[] } {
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

interface AdvanceResult { blocked: boolean; reason?: string; summary: string[] }

interface GameState extends PersistedState {
  myClub: Club;
  myLeague: LeagueId;
  mySquad: Player[];
  squads: Record<string, Player[]>;
  nextFixture: DemoFixture | null;
  unread: number;
  effectiveStrength: (clubId: string) => number;
  boardBudgetRequest: BoardBudgetAssessment;
  careerOpportunities: CareerOpportunityResult;
  saveNow: (silent?: boolean) => Promise<boolean>;
  saveError: string | null;
  snapshotForBackup: () => SaveBlob;
  restoreBackup: (blob: SaveBlob) => Promise<boolean>;
}

interface GameActions {
  clearSeasonFinale: () => void;
  /** The confirmation UI must pass true; all eligibility checks are repeated at transaction time. */
  cancelConflictingDomesticCup: (confirmed: boolean) => { ok: boolean; reason?: string };
  advanceDay: () => AdvanceResult;
  buildDemoMatch: (homeId: string, awayId: string, tacticName: string, tacticIdx?: number) => DemoMatchResult;
  playLeagueMatch: (fx: DemoFixture, overrideResult?: DemoMatchResult, tacticIdx?: number, interview?: InterviewOption, live?: { managerCards: number; managerSuspendedAtStart: boolean }) => DemoMatchResult;
  saveLiveCheckpoint: (checkpoint: LiveMatchCheckpoint) => Promise<boolean>;
  discardLiveCheckpoint: () => Promise<boolean>;
  updateTactic: (idx: number, t: TacticPlan) => void;
  setInbox: (fn: (m: InboxMsg[]) => InboxMsg[]) => void;
  setCareer: (fn: (c: Career) => Career) => void;
  updateMarketShortlist: (playerIds: string[], players: Player[]) => void;
  recordManagerYellow: () => { yellows: number; banned: boolean };
  consumeManagerSuspension: (wasSuspended: boolean) => void;
  setBudget: (fn: (b: { tb: number; wbExtra?: number }) => { tb: number; wbExtra?: number }) => void;
  transferToWageBudget: (amountM: number) => { ok: boolean; reason?: string };
  startFacilityProject: (kind: FacilityKind) => { ok: boolean; reason?: string };
  requestBoardBudget: () => { ok: boolean; approved?: boolean; amount?: number; reason?: string };
  addSquadPlayer: (p: Player, fee: number) => void;
  // Aşama 2
  buyPlayer: (p: Player, fee: number, wage: number, years?: number, status?: 'rotasyon' | 'ilk11' | 'yildiz', swapPlayerId?: string, sellOnPct?: number) => { ok: boolean; reason?: string };
  /** v0.9.9 — Avrupa Kliniği: ₺0,3M kasaya, sakatlık süresi 14g kısalır (sakatlık başına 1 kez) */
  clinicTreat: (playerId: string) => { ok: boolean; reason?: string };
  /** v0.9.9 — iğneyle oynatma onayı (riskli sakat oyuncuyu bir maçlığına kadroya sokar) */
  setRiskPlay: (playerId: string, on: boolean) => void;
  /** v0.9.9 — maç sonu iğne kumarı çözümü: oynayan onaylılar için %25 nüks */
  applyRiskOutcome: (playedIds: string[]) => string[];
  /** v0.9.9 — ağabeylik: 29+ oyuncu ≤21 gence atanır (gelişim desteği) */
  setMentor: (youngId: string, seniorId: string | null) => { ok: boolean; reason?: string };
  quoteRenewal: (playerId: string, years: number, terms: RenewalTerms) => RenewalQuote;
  renewContract: (playerId: string, years: number, terms?: RenewalTerms) => RenewalQuote;
  /** previewCounter: kabulde satış yapmaz; gerçek ret ise teklifi kapatır. */
  respondOffer: (offerId: string, accept: boolean, counterFee?: number, options?: { tone?: TransferTone; previewCounter?: boolean }) => IncomingOfferResponse;
  resolveCultureIssue: (issueId: string, choice: CultureChoice) => { ok: boolean; reason?: string };
  toggleTransferList: (playerId: string) => void;
  playerOf: (playerId: string) => Player | null;
  clubOfPlayer: (playerId: string) => string | null;
  // Dalga 1 (v0.5)
  setTrainingFocus: (f: TrainingFocus) => void;
  signAcademyCandidate: (playerId: string) => { ok: boolean; reason?: string };
  passAcademyCandidate: (playerId: string) => void;
  acceptJob: (clubId: string) => { ok: boolean; reason?: string };
  acceptCareerOpportunity: (clubId: string) => { ok: boolean; reason?: string };
  // Dalga 2/3 (v0.5.2): kiralık paketi
  loanIn: (p: Player) => { ok: boolean; reason?: string };
  loanOut: (playerId: string) => { ok: boolean; reason?: string };
  // Dalga 6: süre sözü
  promiseMinutes: (playerId: string) => { ok: boolean; reason?: string };
  /** Dalga 6: oyuncunun güncel dakika memnuniyeti + söz durumu (UI rozetleri için) */
  minuteState: (playerId: string, rank: number, age: number) => { g: number; label: string | null; promise: 'none' | 'active' | 'kept' | 'broken' };
}

const GameCtx = createContext<(GameState & GameActions) | null>(null);
export const useGame = () => useContext(GameCtx)!;

// ─────────────────────────────────────────────────────────────
// Başlangıç durumu kurulumu
// ─────────────────────────────────────────────────────────────
function initTables(leagueOf: Record<string, LeagueId>): Record<LeagueId, TableRow[]> {
  const t: Record<LeagueId, TableRow[]> = { zirve: [], gecit: [], kok: [] };
  (Object.keys(t) as LeagueId[]).forEach((l) => { t[l] = []; });
  Object.entries(leagueOf).forEach(([id, l]) => t[l].push({ clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }));
  return t;
}

function initLeagueOf(): Record<string, LeagueId> {
  const out: Record<string, LeagueId> = {};
  CLUBS.forEach((c) => (out[c.id] = c.league));
  return out;
}

// Sistem D: ölçülebilir sakatlık çeşitleri (id, gösterim, ort tipik süre, şiddet)
const INJURY_TYPES: { type: PlayerInjury['type']; name: string; sev: 'hafif' | 'orta' | 'ciddi'; days: [number, number]; risk: boolean }[] = [
  { type: 'yorgunluk', name: 'Yorgunluk / Kas Sertliği', sev: 'hafif', days: [2, 5], risk: false },
  { type: 'adale_gerilmesi', name: 'Adale Gerilmesi (1. derece)', sev: 'hafif', days: [5, 10], risk: true },
  { type: 'ayak_bilegi_burkulmasi', name: 'Ayak Bileği Burkulması', sev: 'orta', days: [10, 21], risk: true },
  { type: 'adale_gerilmesi', name: 'Adale Yırtığı (2. derece)', sev: 'orta', days: [14, 28], risk: false },
  { type: 'diz_meniskus', name: 'Diz Menisküs Yırtığı', sev: 'ciddi', days: [45, 90], risk: false },
  { type: 'kirik', name: 'Taraksız Kemiği Kırığı', sev: 'ciddi', days: [30, 60], risk: false },
];

export function GameProvider({ career: initialCareer, snapshot, initialUpdatedAt, children }: {
  career: Career;
  snapshot?: SaveBlob | null;
  initialUpdatedAt?: number;
  onExitToMenu?: () => void;
  children: React.ReactNode;
}) {
  const [st, setSt] = useState<PersistedState>(() => {
    if (snapshot) {
      const px = snapshot as unknown as PersistedState;
      // Aşama 1 → 2 migrasyonu: eksik alanları güvenli varsayılanlarla doldur
      const pxAny = px as unknown as Record<string, unknown>;
      const fallbackLeagueOf = px.leagueOf ?? initLeagueOf();
      const fallbackTable = px.table ?? initTables(fallbackLeagueOf);
      const fallbackCup = px.cup ?? buildCup((snapshot.career ?? initialCareer).seed);
      const fallbackIntl = buildInternationalSeason({ seasonNo: px.seasonNo ?? 1, seed: (snapshot.career ?? initialCareer).seed, tables: fallbackTable, domesticCup: fallbackCup });
      return {
        ...px,
        leagueOf: fallbackLeagueOf, table: fallbackTable, cup: fallbackCup,
        seasonNo: Number.isSafeInteger(px.seasonNo) && px.seasonNo >= 1 ? px.seasonNo : 1,
        seasonHistory: Array.isArray(px.seasonHistory) ? px.seasonHistory : [],
        international: normalizeInternationalSeason(pxAny.international, fallbackIntl),
        internationalArchive: Array.isArray(pxAny.internationalArchive) ? pxAny.internationalArchive as InternationalArchiveEntry[] : [],
        playerClub: (pxAny.playerClub as Record<string, string>) ?? {},
        playerPatch: (pxAny.playerPatch as Record<string, Partial<Player>>) ?? {},
        extraPlayers: (pxAny.extraPlayers as Player[]) ?? [],
        removedPlayers: (pxAny.removedPlayers as string[]) ?? [],
        incomingOffers: (pxAny.incomingOffers as IncomingOffer[]) ?? [],
        transferLog: (pxAny.transferLog as TransferLogEntry[]) ?? [],
        matchReports: (pxAny.matchReports as MatchArchiveEntry[]) ?? [],
        sellOnClauses: normalizeSellOnClauses(pxAny.sellOnClauses),
        transferListed: (pxAny.transferListed as string[]) ?? [],
        oppMatchDays: (pxAny.oppMatchDays as Record<string, number>) ?? {},
        loans: (pxAny.loans as LoanEntry[]) ?? [],
        promises: (pxAny.promises as Record<string, MinutePromise>) ?? {},
        minuteNoted: (pxAny.minuteNoted as Record<string, number>) ?? {},
        extraSquads: (pxAny.extraSquads as Record<string, Player[]>) ?? {},
        career: {
          ...(snapshot.career ?? initialCareer),
          pending: {
            ...(snapshot.career ?? initialCareer).pending,
            marketShortlist: Array.isArray((snapshot.career ?? initialCareer).pending?.marketShortlist) ? (snapshot.career ?? initialCareer).pending.marketShortlist : [],
            marketShortlistPlayers: Array.isArray((snapshot.career ?? initialCareer).pending?.marketShortlistPlayers) ? (snapshot.career ?? initialCareer).pending.marketShortlistPlayers : [],
            activeProject: (snapshot.career ?? initialCareer).pending?.activeProject ?? null,
          },
          academyIntake: normalizeAcademyIntake((snapshot.career ?? initialCareer).academyIntake),
          culture: normalizeClubCulture((snapshot.career ?? initialCareer).culture, (snapshot.career ?? initialCareer).seed, (snapshot.career ?? initialCareer).clubId, clubById((snapshot.career ?? initialCareer).clubId).rivalIds ?? []),
          cultureHistory: (snapshot.career ?? initialCareer).cultureHistory ?? [],
        },
      };
    }
    const leagueOf = initLeagueOf();
    const table = initTables(leagueOf);
    const cup = buildCup(initialCareer.seed);
    const international = buildInternationalSeason({ seasonNo: 1, seed: initialCareer.seed, tables: table, domesticCup: cup });
    return {
      career: {
        ...initialCareer,
        culture: normalizeClubCulture(initialCareer.culture, initialCareer.seed, initialCareer.clubId, clubById(initialCareer.clubId).rivalIds ?? []),
        cultureHistory: initialCareer.cultureHistory ?? [],
      },
      seasonNo: 1,
      leagueOf,
      table,
      fixtures: buildLeagueFixtures(),
      friendlies: buildFriendlies(initialCareer.clubId, initialCareer.seed),
      cup,
      international,
      internationalArchive: [],
      inbox: [
        { id: 'm1', kind: 'yonetim', title: '2026–27 sezon hedefi', body: `${clubById(initialCareer.clubId).name} yönetim kurulundan hedef: “${clubById(initialCareer.clubId).boardGoal}”. Sportif hedef iş güvenliğinde öndedir.`, day: 1, read: false },
        { id: 'm2', kind: 'kadro', title: 'Kamp brifingi', body: 'Hazırlık kampı başladı. İlk hazırlık maçı 6. günde; lig fikstürü 27. günde başlar. Yoğunluk önerisi: Dengeli.', day: 1, read: false },
        { id: 'm3', kind: 'lig', title: 'Miras Kupası kuraları', body: 'Tam kura: 9 grup × 4 kulüp. Grup eşleşmeleri “Müsabakalar → Miras Kupası”nda. 9 lider + en iyi 7 ikinci Son 16 turuna yükselir.', day: 1, read: true },
        { id: 'm4-intl', kind: 'lig', title: 'Uluslararası kupalar: sezon kuraları', body: `${international.cups.map((competition) => `${competition.name}: 16 kulüp, 4 grup × 4; her gruptan ilk 2 çeyrek finale çıkar.`).join(' ')} Toplamda 24 yabancı kulüpten 16’sı kıta katsayısıyla katılır.`, day: 1, read: false },
      ],
      tactics: [
        { id: 'p1', name: 'Ana Plan', formation: '4-3-3', plan: 'dengeli', press: 'mid', tempo: 'mid', direction: 'balanced', defLine: 'normal', passRisk: 'mid', width: 55, fbAdvanced: false, midLine: 'mid', strikerSupport: 'mid', setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } },
        { id: 'p2', name: 'Hücum Planı', formation: '4-3-3', plan: 'yuksekPres', press: 'high', tempo: 'high', direction: 'balanced', defLine: 'high', passRisk: 'direct', width: 60, fbAdvanced: true, midLine: 'high', strikerSupport: 'low', setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } },
        { id: 'p3', name: 'Savunma Planı', formation: '5-3-2', plan: 'dusukBlok', press: 'low', tempo: 'low', direction: 'balanced', defLine: 'deep', passRisk: 'safe', width: 40, fbAdvanced: false, midLine: 'low', strikerSupport: 'high', setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } },
        { id: 'p4', name: 'Kontra Planı', formation: '4-2-3-1', plan: 'hizliKontra', press: 'mid', tempo: 'high', direction: 'balanced', defLine: 'normal', passRisk: 'direct', width: 50, fbAdvanced: false, midLine: 'mid', strikerSupport: 'low', setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } },
        { id: 'p5', name: 'Özel Plan', formation: '4-2-3-1', plan: 'kanat', press: 'mid', tempo: 'mid', direction: 'balanced', defLine: 'normal', passRisk: 'mid', width: 75, fbAdvanced: true, midLine: 'mid', strikerSupport: 'mid', setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } },
      ],
      extraSquads: {},
      budget: { tb: clubById(initialCareer.clubId).transferBudget },
      seasonHistory: [],
      seasonFinale: null,
      transfers: [],
      playerClub: {}, playerPatch: {}, extraPlayers: [], removedPlayers: [],
      incomingOffers: [], transferLog: [], matchReports: [], sellOnClauses: {}, transferListed: [], oppMatchDays: {}, 
    };
  });

  const stateRef = useRef(st);
  const lastQuickResultRef = useRef<{ seasonNo: number; id: string; result: DemoMatchResult } | null>(null);
  const clinicInFlightRef = useRef(new Set<string>()); // klinik çift tıklama kilidi
  // Serialise writes within this session; an import locks and drains the queue before replacing a slot.
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const deferredSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // null = new empty slot; undefined = legacy caller with no metadata revision available.
  const saveRevisionRef = useRef<number | null | undefined>(snapshot ? initialUpdatedAt : null);
  const restoreLockRef = useRef(false);
  const checkpointDiscardingRef = useRef(false);
  const mountedRef = useRef(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  stateRef.current = st;
  // Keep functional updates and ref-based transactions in the same synchronous
  // sequence, even when React batches several actions in a single event.
  const commitUpdate = useCallback((update: (current: PersistedState) => PersistedState) => {
    const current = stateRef.current;
    const next = update(current);
    if (next !== current) { stateRef.current = next; setSt(next); }
  }, []);
  useEffect(() => { applyComfortSettings(st.career.settings); }, []); // girişte konfor ayarları uygulanır

  const worldSeed = st.career.seed;
  // §6.4 Dünya Dönemi etkisi: kariyer başında sabitlenir (kilitlenen rekabet kuralı)
  const eraMods = useMemo(() => {
    const era = st.career.manager.era;
    const rng = mulberry32(worldSeed + 101);
    const out: Record<string, number> = {};
    const all = [...CLUBS].sort((a, b) => b.strength - a.strength);
    if (era === 'yerlesik') {
      all.slice(0, 5).forEach((c) => (out[c.id] = 2));       // tarihî güçlüler belirginleşir
      all.slice(-5).forEach((c) => (out[c.id] = -1));
    } else if (era === 'acik') {
      all.slice(0, 5).forEach((c) => (out[c.id] = -1));      // favori avantajı kırılır
      all.slice(-6).forEach((c) => (out[c.id] = 2));         // beklenmedik adaylar
      all.slice(5, 17).forEach((c) => (out[c.id] = rng() < 0.5 ? 1 : 0));
    } else {
      // Geçiş Dönemi (varsayılan): hafif karışıklık
      all.slice(0, 4).forEach((c) => (out[c.id] = 1));
      all.slice(-5).forEach((c) => (out[c.id] = 1));
    }
    CLUBS.filter((c) => !(c.id in out)).forEach((c) => (out[c.id] = 0));
    return out;
  }, [worldSeed, st.career.manager.era]);

  // Tüm kulüp kadroları (36) seed'den bir kez; §8.5 + §16.3
  const baseSquads = useMemo(() => {
    const out: Record<string, Player[]> = {};
    [...CLUBS, ...INTERNATIONAL_CLUBS].forEach((c) => { out[c.id] = genSquad(c, worldSeed); });
    return out;
  }, [worldSeed]);

  // Seed-generated players plus the saved ownership and development overrides.
  const squads = useMemo(() => resolveWorldSquads(baseSquads, st),
    [baseSquads, st.playerPatch, st.playerClub, st.extraPlayers, st.removedPlayers, st.extraSquads]);

  // Oyuncu lookup (base squad + overrides).
  const playerOf = useCallback((playerId: string): Player | null => {
    for (const arr of Object.values(squads)) { const p = arr.find((x) => x.id === playerId); if (p) return p; }
    return null;
  }, [squads]);

  const clubOfPlayer = useCallback((playerId: string): string | null => {
    const p = playerOf(playerId);
    return p ? p.clubId : null;
  }, [playerOf]);

  const effectiveStrength = useCallback((clubId: string) => {
    const s = squads[clubId] ?? [];
    const top = [...s].sort((a, b) => b.ratings.gen - a.ratings.gen).slice(0, 11);
    const base = top.length ? Math.round(top.reduce((x, p) => x + p.ratings.gen, 0) / top.length) : clubById(clubId).strength;
    return Math.max(40, Math.min(95, base + (eraMods[clubId] ?? 0)));
  }, [squads, eraMods]);

  const myClub = useMemo(() => {
    const club = clubById(st.career.clubId);
    const effective = clubWithLeagueEconomy(club, st.leagueOf[club.id] ?? club.league);
    return { ...effective, capacity: stadiumStatus(club, st.career.clubDevelopments?.[club.id]).capacity };
  }, [st.career.clubId, st.career.clubDevelopments, st.leagueOf]);
  const myLeague = myClub.league;
  const mySquad = squads[st.career.clubId] ?? [];
  const evaluateBoardBudget = useCallback((state: PersistedState, renderedSquad?: Player[]): BoardBudgetAssessment => {
    const original = clubById(state.career.clubId);
    const club = clubWithLeagueEconomy(original, state.leagueOf[original.id] ?? original.league);
    return assessBoardBudget({
      career: state.career, club, seasonNo: state.seasonNo,
      leagueTable: state.table[club.league] ?? [],
      // Transaction-time callers may run before React renders a new squad.
      squad: renderedSquad ?? resolveWorldSquads(baseSquads, state)[club.id] ?? [], transferLog: state.transferLog ?? [], inbox: state.inbox,
      budget: state.budget,
    });
  }, [baseSquads]);
  const boardBudgetRequest = evaluateBoardBudget(st, mySquad);
  const evaluateCareerOpportunities = useCallback((state: PersistedState): CareerOpportunityResult => {
    if (state.career.jobSearch) return { offers: [], reason: 'İşsizken gelen teklifleri değerlendir.', upperLeagueUnlocked: false };
    if (state.liveMatchCheckpoint) return { offers: [], reason: 'Devam eden maç tamamlanmadan kulüp değiştirilemez.', upperLeagueUnlocked: false };
    if (hasUnplayedClubFixtureToday(state)) return { offers: [], reason: 'Önce bugünkü kulüp maçını tamamla.', upperLeagueUnlocked: false };
    return computeCareerOpportunities({ clubs: CLUBS, leagueOf: state.leagueOf, table: state.table, currentClubId: state.career.clubId,
      confidence: state.career.boardConfidence ?? 70, seasonNo: state.seasonNo, day: state.career.day, inbox: state.inbox, reports: state.matchReports, cooldownDays: state.career.jobCooldownDays });
  }, []);
  const careerOpportunityOptions = evaluateCareerOpportunities(st);

  // Kullanıcının tüm resmi maçları (lig + kupa + hazırlık), gün sıralı
  const allMyFixtures = useMemo(() => {
    const mine = (f: DemoFixture) => f.homeId === st.career.clubId || f.awayId === st.career.clubId;
    return [...st.fixtures.filter((f) => f.comp === 'lig' && f.league === st.leagueOf[st.career.clubId] && mine(f)),
      ...st.cup.fixtures.filter(mine),
      ...st.friendlies.filter(mine),
      ...internationalFixtures(st.international?.cups ?? []).filter(mine),
      ...st.cup.rounds.flatMap((r) => r.ties.filter((t) => mine(t as unknown as DemoFixture) && (t.winner || !st.cup.champion)).map((t) => ({
        ...(t as unknown as Record<string, unknown>), round: 0, played: !!t.winner,
        // Only an unplayed overdue tie is offered today. The stored round and
        // any completed results retain their original dates and scores.
        day: t.winner ? r.day : Math.max(r.day, st.career.day), comp: 'kupa-ko' as const, koRound: r.name,
      }) as DemoFixture))]
      .sort((a, b) => a.day - b.day);
  }, [st.fixtures, st.cup, st.friendlies, st.international, st.career.clubId, st.career.day, st.leagueOf]);

  const nextFixture = useMemo(() => allMyFixtures.find((f) => !f.played) ?? null, [allMyFixtures]);

  const unread = st.inbox.filter((m) => !m.read).length;

  // ── Kaydetme (§3.3: gün sonu / maç sonu / transfer / sezon / çıkış) ──
  const snapshotForBackup = useCallback((): SaveBlob => {
    const s = stateRef.current;
    return JSON.parse(JSON.stringify({ ...s, version: SAVE_VERSION, day: s.career.day })) as SaveBlob;
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (!mountedRef.current || restoreLockRef.current || checkpointDiscardingRef.current) return false;
    const s = stateRef.current;
    let full: SaveBlob;
    try {
      // Capture the state at request time so delayed writes cannot observe later mutations.
      full = snapshotForBackup();
    } catch {
      if (mountedRef.current) setSaveError('Kariyer kaydedilemedi. Sayfayı kapatmadan yeniden dene.');
      return false;
    }
    const isFirstWrite = s.career.day === 1 && s.fixtures.every((f) => !f.played);
    const task = saveQueueRef.current.then(async () => {
      // A restore supersedes saves that had not started yet.
      if (!mountedRef.current || restoreLockRef.current) return false;
      try {
        const options = { expectedUpdatedAt: saveRevisionRef.current };
        const saved = isFirstWrite ? await writeSaveRetry(full, 3, options) : await writeSave(full, options);
        if (!saved) throw new Error('save-retries-exhausted');
        saveRevisionRef.current = saved.updatedAt;
        if (mountedRef.current) setSaveError(null);
        return true;
      } catch (error) {
        console.error('[save] Kariyer kaydedilemedi:', error);
        if (mountedRef.current) setSaveError(error instanceof SaveConflictError ? error.message : 'Kariyer kaydedilemedi. Cihazın depolama alanını ve izinlerini kontrol et; sayfayı kapatmadan yeniden dene.');
        return false;
      }
    });
    saveQueueRef.current = task.then(() => undefined);
    return task;
  }, [snapshotForBackup]);

  // Every acknowledged live checkpoint is written with the whole career and the
  // same IndexedDB revision check as ordinary saves/backup restores.
  const saveLiveCheckpoint = useCallback(async (checkpoint: LiveMatchCheckpoint): Promise<boolean> => {
    const current = stateRef.current;
    const previous = current.liveMatchCheckpoint;
    if (checkpointDiscardingRef.current || (previous && previous.input?.matchId !== checkpoint.input.matchId) ||
        checkpoint.fixture.day !== current.career.day || checkpoint.seasonNo !== current.seasonNo) return false;
    const next = { ...current, liveMatchCheckpoint: checkpoint };
    stateRef.current = next;
    setSt(next);
    return saveNow();
  }, [saveNow]);

  const discardLiveCheckpoint = useCallback(async (): Promise<boolean> => {
    if (checkpointDiscardingRef.current || restoreLockRef.current || !mountedRef.current) return false;
    checkpointDiscardingRef.current = true;
    let full: SaveBlob;
    try { full = snapshotForBackup(); }
    catch {
      checkpointDiscardingRef.current = false;
      if (mountedRef.current) setSaveError('Maç kaydı silinemedi; mevcut durum korunuyor.');
      return false;
    }
    delete full.liveMatchCheckpoint;
    const task = saveQueueRef.current.then(async () => {
      try {
        const saved = await writeSave(full, { expectedUpdatedAt: saveRevisionRef.current });
        saveRevisionRef.current = saved.updatedAt;
        const next = { ...stateRef.current };
        delete next.liveMatchCheckpoint;
        stateRef.current = next; setSt(next);
        if (mountedRef.current) setSaveError(null);
        return true;
      } catch (error) {
        console.error('[save] Maç kaydı silinemedi:', error);
        if (mountedRef.current) setSaveError(error instanceof SaveConflictError ? error.message : 'Maç kaydı silinemedi; mevcut durum korunuyor. Depolamayı kontrol edip tekrar dene.');
        return false;
      }
    });
    saveQueueRef.current = task.then(() => undefined);
    try { return await task; } finally { checkpointDiscardingRef.current = false; }
  }, [snapshotForBackup]);

  // Group related settings/budget/inbox changes from the same interaction into one save.
  const scheduleSave = useCallback(() => {
    if (deferredSaveRef.current) clearTimeout(deferredSaveRef.current);
    deferredSaveRef.current = setTimeout(() => { deferredSaveRef.current = null; void saveNow(); }, 200);
  }, [saveNow]);
  useEffect(() => () => { if (deferredSaveRef.current) clearTimeout(deferredSaveRef.current); }, []);

  const restoreBackup = useCallback(async (blob: SaveBlob): Promise<boolean> => {
    if (restoreLockRef.current) return false;
    restoreLockRef.current = true;
    // Any already-started write finishes before the replacement. Later autosaves/pagehide stay locked.
    await saveQueueRef.current;
    try {
      await writeSave({ ...blob, career: { ...blob.career, slot: stateRef.current.career.slot } }, { expectedUpdatedAt: saveRevisionRef.current });
      if (mountedRef.current) setSaveError(null);
      // Keep locked until reload so the old in-memory career cannot overwrite the imported save.
      return true;
    } catch (error) {
      console.error('[save] Yedek içe aktarılamadı:', error);
      restoreLockRef.current = false;
      if (mountedRef.current) setSaveError(error instanceof SaveConflictError ? error.message : 'Yedek kaydedilemedi; mevcut kariyer değiştirilmedi. Depolama alanını ve izinlerini kontrol et.');
      return false;
    }
  }, []);

  // FIX P1/3 devamı: mount sonrası 300ms'de ilk kariyer kaydını yaz (başarısızsa 3 retry'lı yukarıda)
  useEffect(() => {
    const freshAndEmpty = !snapshot && stateRef.current.career.day === 1;
    if (!freshAndEmpty) return;
    const t = setTimeout(() => { void saveNow(); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Çıkışta kaydet
  useEffect(() => {
    const h = () => { void saveNow(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') h(); };
    window.addEventListener('pagehide', h);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.removeEventListener('pagehide', h); document.removeEventListener('visibilitychange', onVisibility); };
  }, [saveNow]);

  // ── Örnek gol dağılımı + dünya/zorluk ayarları (§8.4, §10.9) ──

  // Motor maçı için: res.engine.playerRows üzerinden tam doğru birikim (gol+asist+kartlar)
  const digestEngineRows = useCallback((stats: NonNullable<PersistedState['playerStats']>, rows: Record<string, { min: number; g: number; a: number; yellow: number; red: number; rating: number; conceded?: number; saves?: number; posGroup?: string }>, clubIdHome: string, squadHome: Player[], squadAway: Player[]): NonNullable<PersistedState['playerStats']> => {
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
  }, [squads]);

  const simGoals = useCallback((strH: number, strA: number, rng: () => number): [number, number] => {
    const pace = stateRef.current.career.settings.goalPace === 'dusuk' ? 0.85 : stateRef.current.career.settings.goalPace === 'yuksek' ? 1.18 : 1;
    const jitter = stateRef.current.career.settings.randomness === 'low' ? 0.45 : stateRef.current.career.settings.randomness === 'high' ? 0.95 : 0.7;
    const base = (1.28 + (strH - strA) * 0.055 + 0.22) * pace;
    const lamH = Math.max(0.15, base + (rng() - 0.5) * 0.8 * (1 + jitter));
    const lamA = Math.max(0.12, (1.25 - base * 0.42) * pace + (rng() - 0.5) * 0.8 * (1 + jitter));
    const pois = (l: number) => { let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= rng(); } while (p > L); return k - 1; };
    return [Math.min(6, pois(lamH)), Math.min(6, pois(lamA))];
  }, []);

  const applyResultToTable = useCallback((table: Record<LeagueId, TableRow[]>, fixture: DemoFixture, hg: number, ag: number): Record<LeagueId, TableRow[]> => {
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
  }, []);

  // AI fikstürlerini simüle et (belirli gün veya tümü)
  const simulateDayFixtures = useCallback((s: PersistedState, day: number, seedShift: number, includeMine = false): { s: PersistedState; notes: string[] } => {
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
    const cfg = xgConfig(stateRef.current.career.settings);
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
  }, [worldSeed, effectiveStrength, simGoals, applyResultToTable, squads]);


  // ── Aşama 2: dinamik durum evrimi (§8.3) ──
  // Maç günü: oynamış oyuncularda kondisyon düşer, sharpness yükselir, küçük kart/ceza riski.
  // Maçsız gün: kondisyon toparlanır, forma hafif regresyon, sakat sayacı azalır.
  const evolvePlayers = useCallback((s: PersistedState, newDay: number, playedToday: string | null, actualPlayedIds?: string[]): Record<string, Partial<Player>> => {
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
            ratings = { ...ratings, gen: ratings.gen + 1 };   // ağabey gözetiminde seyrek gelişim sıçraması
          }
        }
      }
      // Evolving fitness must not erase unrelated saved fields (wage, contract,
      // mentor, age and career history are also stored in the same patch).
      patch[p.id] = { ...(patch[p.id] ?? {}), form: Math.round(form), fitness: Math.round(fitness), sharpness: Math.round(sharpness), injuredDays, injury, suspendedMatches: Math.max(0, Math.round(suspendedMatches)), ratings };
    });
    return patch;
  }, [worldSeed, squads]);

  // ── Aşama 2: AI gelen teklif üretimi (§11.3) — pencere içinde, haftada 0-2 teklif ──
  const maybeSpawnOffer = useCallback((s: PersistedState, newDay: number): { offers: IncomingOffer[]; notes: string[] } => {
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
  }, [worldSeed, squads]);

  // Kupa grup aşaması → Son 16 kurulumu (§4.3: 9 lider + en iyi 7 ikinci)
  const buildKnockouts = useCallback((s: PersistedState): { s: PersistedState; notes: string[] } => {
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
  }, [worldSeed]);

  const advanceKnockouts = useCallback((s: PersistedState): { s: PersistedState; notes: string[] } => {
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
  }, [worldSeed]);

  // Kullanıcı maçını sonuca işle (tüm resmi/comp varyantları dahil)
  const finishUserFixture = useCallback((s: PersistedState, fx: DemoFixture, hg: number, ag: number, xgHome?: number, xgAway?: number): PersistedState => {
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
  }, [applyResultToTable]);

  // Sezon sonu: yükselme/düşme + yeni sezon (§4.3, §14)
  const startNewSeason = useCallback((s: PersistedState): { s: PersistedState; notes: string[] } => {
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
          const grow = Math.min(cur.potential - r.gen, 1 + Math.floor(rngAge() * 3));
          r.gen = clampAge(r.gen + grow, 35, 97);
          r.tek = clampAge(r.tek + Math.floor(grow * 0.8), 35, 97);
          r.men = clampAge((r.men ?? 50) + Math.floor(grow * 0.5), 35, 97);
          r.fiz = clampAge(r.fiz + Math.floor(grow * 0.6), 35, 97);
        } else if (age >= 31) {
          const drop = age >= 34 ? 2 + Math.floor(rngAge() * 3) : age >= 32 ? Math.floor(rngAge() * 2) : Math.floor(rngAge() * 1.4);
          r.gen = clampAge(r.gen - drop, 30, 97); r.fiz = clampAge(r.fiz - drop - 1, 30, 97);
          r.att = clampAge((r.att ?? 50) - Math.floor(drop * 0.7), 30, 97);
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
  }, [worldSeed, baseSquads]);

  // ── GÜN İLERLETME MOTORU ──
  const clearSeasonFinale = useCallback(() => { commitUpdate((s) => ({ ...s, seasonFinale: null })); setTimeout(() => { void saveNow(); }, 150); }, [saveNow]);

  const cancelConflictingDomesticCup = useCallback((confirmed: boolean): { ok: boolean; reason?: string } => {
    if (confirmed !== true) return { ok: false, reason: 'İptal için açık onayın gerekiyor.' };
    const s = stateRef.current;
    if (s.liveMatchCheckpoint) return { ok: false, reason: 'Önce devam eden maçını tamamla.' };
    if (hasConfirmedCupCancellation(s.cup, s.inbox, s.seasonNo, s.career.day)) return { ok: false, reason: 'Bu kupa zaten iptal edildi.' };
    if (!hasConflictingCupSemifinals(s.cup, s.career.day)) return { ok: false, reason: 'Bu kupada iptal gerektiren çelişkili yarı final yok.' };
    if (s.inbox.some((item) => item.id === cupCancellationMessageId(s.seasonNo))) {
      return { ok: false, reason: 'Bu sezonun iptal arşivi okunamıyor; mevcut kaydı değiştirmeden yedeğini koru.' };
    }
    // One synchronous transition stores the full pre-cancellation cup inside an
    // existing inbox message; two rapid confirmations cannot duplicate it.
    const message = makeCupCancellationMessage(s.cup, s.seasonNo, s.career.day, seasonLabel(s.seasonNo));
    const next = { ...s, inbox: [message, ...s.inbox] };
    stateRef.current = next; setSt(next);
    // Save immediately; the shared save-error banner/backup path remains active.
    void saveNow();
    return { ok: true };
  }, [saveNow]);

  const advanceDay = useCallback((): AdvanceResult => {
    const s = stateRef.current;
    if (s.liveMatchCheckpoint) return { blocked: true, reason: 'Devam eden maçını tamamlamadan gün ilerlemez.', summary: [] };
    const stDay = s.career.day;
    const todayFixtures = allMyFixtures.filter((f) => !f.played && f.day === stDay);
    const jobless = !!s.career.jobSearch; // Dalga 1 (v0.5): işsiz menajer günü maç engeli olmadan geçirir
    // §5.4 — Kritik karar varsa ilerleme engellenir ve sebep girer
    if (todayFixtures.length > 0 && !jobless) {
      const fixture = todayFixtures[0];
      const matchName = fixture.comp === 'hazirlik' ? 'hazırlık maçın' : fixture.comp === 'lig' ? 'lig maçın' : fixture.comp.startsWith('intl-') ? `${s.international.cups.find((competition) => competition.id === fixture.internationalCupId)?.name ?? 'Uluslararası kupa'} maçın` : 'Miras Kupası maçın';
      return { blocked: true, reason: `Bugün ${matchName} var — Maç Merkezinden sonucu işlemeden gün ilerlemez.`, summary: [] };
    }
    const summary: string[] = [];
    const start = jobless && hasUnplayedClubFixtureToday(s) ? simulateDayFixtures(s, stDay, 0, true).s : s;
    const cooldown = Number.isSafeInteger(start.career.jobCooldownDays) ? Math.max(0, Math.min(30, start.career.jobCooldownDays! - 1)) : undefined;
    let next: PersistedState = { ...start, career: { ...start.career, day: stDay + 1, week: Math.ceil((stDay + 1) / 7), ...(cooldown !== undefined ? { jobCooldownDays: cooldown } : {}) } };
    const academyIntake = next.career.academyIntake;
    if (academyIntake && academyIntakeExpired(academyIntake, next.career.day)) {
      const decided = new Set([...academyIntake.signed, ...academyIntake.passed]);
      const undecided = academyIntake.candidates.map((candidate) => candidate.id).filter((id) => !decided.has(id));
      if (undecided.length) {
        const passed = [...academyIntake.passed, ...undecided];
        next = { ...next, career: { ...next.career, academyIntake: { ...academyIntake, passed } }, inbox: [{ id: `academy-expired-${next.career.clubId}-${academyIntake.seasonNo}`, kind: 'kadro', title: 'Akademi seçmeleri kapandı', body: 'Teklif süresi doldu; imzalanmayan adaylar artık sözleşmeye açık değil. Altyapıya katılan gençler kadro ve kayıt geçmişinde tutuluyor.', day: next.career.day, read: false }, ...next.inbox] };
        summary.push('Akademi adayları için 10 günlük teklif süresi kapandı; kararsız adaylar ayrıldı.');
      }
    }
    const culture = normalizeClubCulture(next.career.culture, next.career.seed, next.career.clubId, clubById(next.career.clubId).rivalIds ?? []);
    if (!jobless && !next.career.pendingCultureIssue) {
      const original = clubById(next.career.clubId);
      const club = clubWithLeagueEconomy(original, next.leagueOf[original.id] ?? original.league);
      // Reviews happen on a 30-day boundary; use transaction state even if a
      // transfer and the day advance were batched before a React render.
      const squad = next.career.day % 30 === 0
        ? resolveWorldSquads(baseSquads, next)[club.id] ?? [] : squads[club.id] ?? [];
      const payrollM = squad.reduce((sum, player) => sum + (player.wage ?? 0), 0) / 1000;
      const wageCapM = Math.round((club.wageBudget + (next.budget.wbExtra ?? 0)) * 1000) / 1000;
      const totals = clubSeasonTransferTotals(next.transferLog, club.id, next.seasonNo);
      const ffp = assessFfp({ payrollM, wageCapM, transferSpendM: totals.spendM, transferIncomeM: totals.incomeM, baseBudgetM: club.transferBudget });
      let issue: Career['pendingCultureIssue'];
      if (next.career.day % 30 === 0 && ffp.status === 'breach' && culture.lastFfpReviewSeason !== next.seasonNo) {
        issue = { id: `ffp-${next.seasonNo}`, kind: 'ffp', day: next.career.day, headline: 'Mali uyum incelemesi', body: `Kayıtlı maaş oranı %${Math.round(ffp.payrollRatio * 100)}, net transfer harcaması ₺${ffp.netSpendM.toFixed(2)}M. Kurul iki seçenekli mali inceleme talep ediyor.` };
      } else if (next.career.day % 60 === 0) {
        issue = { id: `community-${next.seasonNo}-${next.career.day}`, kind: 'community', day: next.career.day, headline: 'Mahalle futbol günü', body: 'Kulüp yönetimi akademi sahasını çocuklara açma veya etkinliği ileri tarihe bırakma kararı istiyor.' };
      }
      if (issue) {
        next = { ...next, career: { ...next.career, culture, pendingCultureIssue: issue }, inbox: [{ id: issue.id, kind: 'yonetim', title: issue.headline, body: issue.body, day: next.career.day, read: false }, ...next.inbox] };
        summary.push(`${issue.headline}: kulüp kültürü kararını bekliyor.`);
      } else next = { ...next, career: { ...next.career, culture } };
    }
    summary.push(`Yeni gün: ${dayToDate(next.career.day)}.`);

    // AI simülasyonu (yeni günün fikstürleri)
    const sim = simulateDayFixtures(next, next.career.day, 0, jobless);
    next = sim.s;

    // Kupa grup sonu eleme kurulumu
    const ko = buildKnockouts(next);
    if (ko.notes.length) summary.push(...ko.notes);
    next = ko.s;
    const adv = advanceKnockouts(next);
    if (adv.notes.length) summary.push(...adv.notes);
    next = adv.s;

    const priorInternational = next.international;
    const nextInternational = advanceInternationalSeason(priorInternational, worldSeed + next.seasonNo * 613);
    next = { ...next, international: nextInternational };
    nextInternational.cups.forEach((competition) => {
      const prior = priorInternational.cups.find((candidate) => candidate.id === competition.id);
      if ((prior?.rounds.length ?? 0) < competition.rounds.length) {
        const latestRound = competition.rounds[competition.rounds.length - 1];
        summary.push(`${competition.name}: ${latestRound?.name} eşleşmeleri belli oldu.`);
      }
      if (!prior?.champion && competition.champion) summary.push(`${clubById(competition.champion).name}, ${competition.name}'nı kazandı!`);
    });

    // Aşama 2: dinamik durum evrimi (yeni gün; bugün maç oynandıysa kondisyon düşümü)
    const dailyPatch = evolvePlayers(next, next.career.day, null);
    const dailySquad = (squads[next.career.clubId] ?? []).map((player) => ({ ...player, ...(dailyPatch[player.id] ?? {}) }));
    // An approval belongs to this injury only, not a later unrelated injury.
    next = { ...next, playerPatch: dailyPatch, ...(next.riskPlayIds ? { riskPlayIds: activeRiskPlayIds(next.riskPlayIds, dailySquad) } : {}) };

    // Aşama 2: teklif yaşam döngüsü — süresi dolanlar 'expired'
    const expired = next.incomingOffers.filter((o) => o.state === 'open' && o.expiresDay < next.career.day);
    if (expired.length) {
      next = { ...next, incomingOffers: next.incomingOffers.map((o) => (expired.includes(o) ? { ...o, state: 'expired' as const } : o)) };
    }
    const spawned = maybeSpawnOffer(next, next.career.day);
    if (spawned.offers !== next.incomingOffers || spawned.notes.length) {
      next = { ...next, incomingOffers: spawned.offers, inbox: spawned.notes.length ? [{ id: `ofm-${next.career.day}`, kind: 'transfer', title: 'Yeni transfer teklifi', body: spawned.notes[0], day: next.career.day, read: false }, ...next.inbox] : next.inbox };
      summary.push(...spawned.notes);
    }

    // Projects remain with their club. A former club's project keeps progressing
    // while the manager is elsewhere; its assets are restored if they return.
    const developments = { ...(next.career.clubDevelopments ?? {}) };
    let developmentChanged = false;
    for (const [clubId, development] of Object.entries(developments)) {
      if (clubId === next.career.clubId || !development?.activeProject) continue;
      const club = clubByIdSafe(clubId);
      if (!club) continue;
      const project = development.activeProject;
      const daysLeft = project.daysLeft - 1;
      if (daysLeft > 0) {
        developments[clubId] = { ...development, activeProject: { ...project, daysLeft } };
      } else {
        const completed = completeFacilityProject(club, development.facilities ?? club.facilities, development, project);
        developments[clubId] = { ...completed.development, facilities: completed.facilities, activeProject: null };
      }
      developmentChanged = true;
    }
    const proj = next.career.pending.activeProject;
    if (proj) {
      const left = proj.daysLeft - 1;
      if (left <= 0) {
        const club = clubById(next.career.clubId);
        const completed = completeFacilityProject(club, next.career.clubFacilities ?? club.facilities, developments[club.id], proj);
        if (proj.kind === 'stadium') {
          developments[club.id] = completed.development;
          developmentChanged = true;
        }
        next = { ...next, career: { ...next.career, clubFacilities: completed.facilities, pending: { ...next.career.pending, activeProject: null } } };
        summary.push(completed.changed
          ? `Tesis yatırımı tamamlandı: ${proj.fromTo} — yeni seviye canlıda.`
          : `Tesis projesi kapandı: ${proj.fromTo} — tesis zaten en yüksek seviyede.`);
      } else {
        next = { ...next, career: { ...next.career, pending: { ...next.career.pending, activeProject: { ...proj, daysLeft: left } } } };
        summary.push(`Proje ilerliyor: ${proj.fromTo} — kalan ${left} gün.`);
      }
    }
    if (developmentChanged) next = { ...next, career: { ...next.career, clubDevelopments: developments } };

    // Dalga 1 (v0.5) — Haftalık antrenman (pazartesi): odak × yoğunluk × tesis gerçek rating gelişimi üretir
    if (weekdayOf(next.career.day) === 'Pazartesi' && !next.career.jobSearch) {
      const focus: TrainingFocus = next.career.trainingFocus ?? { area: 'Teknik', intensity: 'normal', sinceDay: 1 };
      const facs = next.career.clubFacilities ?? clubById(next.career.clubId).facilities;
      // Training follows the day's recovery, not yesterday's stale snapshot.
      const myTeam = (squads[next.career.clubId] ?? []).map((player) => ({ ...player, ...(next.playerPatch[player.id] ?? {}) }));
      const tr = applyTrainingWeek(myTeam, focus, facs.training ?? 2, next.career.seed, next.career.day);
      const patchAcc = { ...next.playerPatch };
      for (const [pid, pp] of Object.entries(tr.patches)) patchAcc[pid] = { ...(patchAcc[pid] ?? {}), ...pp };
      next = {
        ...next,
        playerPatch: patchAcc,
        inbox: [{ id: `tr-${next.career.day}`, kind: 'kadro', title: `Haftalık antrenman raporu — ${focus.area} (${focus.intensity})`, body: `Tesis lev.${facs.training} · Gelişen: ${tr.improved} oyuncu${tr.strained ? ` · Zorlanan: ${tr.strained}` : ''}. ${tr.noteLines.slice(0, 2).join(' ')}`, day: next.career.day, read: false }, ...next.inbox],
      };
      summary.push(`Antrenman haftası işlendi: ${focus.area}/${focus.intensity} — ${tr.improved} gelişim${tr.strained ? `, ${tr.strained} zorlanma` : ''}.`);

      // Dalga 6: Dakika memnuniyeti haftalık değerlendirmesi + süre sözleri
      {
        const myId2 = next.career.clubId;
        const byGen = [...(squads[myId2] ?? [])].sort((a, b) => b.ratings.gen - a.ratings.gen);
        const playedLeague = next.fixtures.filter((f) => f.played && f.comp === 'lig' && (f.homeId === myId2 || f.awayId === myId2)).length;
        const stats = next.playerStats ?? {};
        let promises = { ...(next.promises ?? {}) };
        const noted = { ...(next.minuteNoted ?? {}) };
        let patchAcc2 = { ...next.playerPatch };
        const msgs: InboxMsg[] = [];
        byGen.forEach((p, rank) => {
          // (a) aktif sözler
          const pr = promises[p.id];
          if (pr) {
            const ev = evalPromise(pr, playedLeague, stats[p.id]?.apps ?? 0);
            if (ev === 'kept') {
              delete promises[p.id];
              patchAcc2[p.id] = { ...(patchAcc2[p.id] ?? {}), form: Math.min(99, (patchAcc2[p.id]?.form ?? p.form) + 4) };
              msgs.push({ id: `pm-k-${p.id}-${next.career.day}`, kind: 'kadro', title: `Söz tutuldu: ${p.name}`, body: `${p.name}, söz verilen ${pr.window} maçlık pencerede yeterli süre buldu. Soyunma odası güveni yükseldi (+form).`, day: next.career.day, read: false });
            } else if (ev === 'broken') {
              delete promises[p.id];
              patchAcc2[p.id] = { ...(patchAcc2[p.id] ?? {}), form: Math.max(20, (patchAcc2[p.id]?.form ?? p.form) - 6) };
              msgs.push({ id: `pm-b-${p.id}-${next.career.day}`, kind: 'kadro', title: `⚠ Söz bozuldu: ${p.name}`, body: `${p.name}'e verilen süre sözü tutulmadı (${pr.window} maç penceresinde hedef %${Math.round(pr.share * 100)}). Oyuncu kırgın — form kaybı yaşadı; yenileme görüşmeleri zorlaştı.`, day: next.career.day, read: false });
            }
          }
          // (b) şikayet üretimi — 30 gün soğumayla
          const g = minuteGrievance(rank, p.age, stats[p.id]?.apps ?? 0, playedLeague);
          if (grievanceLabel(g) === 'kırgın' && !promises[p.id] && (noted[p.id] ?? -99) + 30 < next.career.day) {
            noted[p.id] = next.career.day;
            patchAcc2[p.id] = { ...(patchAcc2[p.id] ?? {}), form: Math.max(20, (patchAcc2[p.id]?.form ?? p.form) - 3) };
            msgs.push({ id: `pm-n-${p.id}-${next.career.day}`, kind: 'kadro', title: `Dakika şikayeti: ${p.name}`, body: `${p.name} (${minuteRole(rank, p.age) === 'key' ? 'kilit rol beklentisi' : 'rotasyon beklentisi'}) yeterli süre bulamıyor. Profilinden "Süre Sözü Ver" ile durumu yönetebilir ya da rolüne uygun pay verebilirsin. Görmezden gelmek forma çeker.`, day: next.career.day, read: false });
          }
        });
        if (msgs.length) next = { ...next, inbox: [...msgs, ...next.inbox] };
        next = { ...next, promises, minuteNoted: noted, playerPatch: patchAcc2 };
      }
    }

    // Dalga 1 (v0.5) — Akademi günü (sezon başı Temmuz 2. hafta): 2–6 aday listelenir
    if (next.career.day === ACADEMY_INTAKE_DAY && !next.career.jobSearch) {
      const cObj2 = clubById(next.career.clubId);
      const facs = next.career.clubFacilities ?? cObj2.facilities;
      const candidates = genAcademyDay(cObj2, next.career.seed, next.seasonNo, facs.academy ?? 2, next.leagueOf[cObj2.id] ?? cObj2.league);
      next = {
        ...next,
        career: { ...next.career, academyIntake: { day: next.career.day, expiresDay: next.career.day + 10, seasonNo: next.seasonNo, academyLevel: facs.academy ?? 2, candidates, signed: [], passed: [], signingFees: {} } },
        inbox: [{ id: `aka-${next.career.day}`, kind: 'kadro', title: `Akademi günü: ${candidates.length} aday`, body: `Akademi (seviye ${facs.academy}) ${candidates.length} genç üretti. En potansiyelli: ${candidates[0]?.name} (Pot ${candidates[0]?.potential}). Kulüp > Akademi sekmesinden sözleşme teklifi yapılabilir. Teklif aralığı ~10 gün.`, day: next.career.day, read: false }, ...next.inbox],
      };
      summary.push(`Akademi günü: ${candidates.length} aday listede (en yüksek potansiyel ${candidates[0]?.potential}).`);
    }

    // Piyasa güncellemesini not et (§11.1 ritmi)
    const cycle = next.career.settings.marketRefresh === 'sakin' ? 30 : next.career.settings.marketRefresh === 'yogun' ? 7 : 14;
    if (next.career.day % cycle === 1) summary.push(`Piyasa yenilendi (${cycle} gün döngüsü); yeni fırsatlar Fırsatlar sekmesinde.`);

    // Transfer penceresi haberi
    if (inWindow(next.career.day) && !inWindow(next.career.day - 1)) summary.push('Transfer penceresi açıldı — Piyasa akışı serbest.');

    // Sistem A — Aylık finansal nakit akışı (her 30 günde bir)
    if (!jobless && next.career.day % 30 === 0 && next.career.day > 1) {
      const club = clubById(next.career.clubId);
      const facs = next.career.clubFacilities ?? club.facilities;
      // Resolve the authoritative transaction state: it already includes
      // academy players, transfers and loans, even before React re-renders.
      const currentSquad = resolveWorldSquads(baseSquads, next)[club.id] ?? [];
      const finance = monthlyClubFinance(club, next.leagueOf[club.id] ?? club.league, currentSquad, facs);
      const netM = finance.netB / 1000;
      const tbNew = balanceM(next.budget.tb + netM);
      next = {
        ...next,
        budget: { ...next.budget, tb: tbNew },
        inbox: [{ id: `fin-${next.career.day}`, kind: 'yonetim', title: 'Aylık Finans Raporu', body: `Sponsorluk: ₺${(finance.sponsorB / 1000).toFixed(3)}M · Maaş: ₺${(finance.payrollB / 1000).toFixed(3)}M · Tesis: ₺${(finance.facilitiesB / 1000).toFixed(3)}M · Net: ${netM >= 0 ? '+' : '−'}₺${Math.abs(netM).toFixed(3)}M. Kasa: ₺${tbNew.toFixed(3)}M.`, day: next.career.day, read: false }, ...next.inbox],
      };
      summary.push(`Nakit akışı: ${netM >= 0 ? '+' : '−'}₺${Math.abs(netM).toFixed(3)}M (maaş+tesis ödendi).`);
      if (tbNew < 0) summary.push('UYARI: kasa negatif — transfer kısıtlaması etkinleşti.');
    }

    // A new champion is set only from a completed Final above. Existing saved
    // champions remain valid history. Only the explicit, archived recovery may
    // close without one; all other season completion requirements still apply.
    const leagueDone = next.fixtures.every((f) => f.played || !(f.homeId === next.career.clubId || f.awayId === next.career.clubId));
    const internationalDone = next.international.cups.every((competition) => !!competition.champion);
    const cupDone = !!next.cup.champion || hasConfirmedCupCancellation(next.cup, next.inbox, next.seasonNo, next.career.day);
    if (leagueDone && cupDone && internationalDone) {
      const nw = startNewSeason(next);
      summary.push(...nw.notes);
      next = nw.s;
    }

    setSt(next);
    stateRef.current = next;
    setTimeout(() => { void saveNow(); }, 150);
    return { blocked: false, summary };
  }, [allMyFixtures, simulateDayFixtures, buildKnockouts, advanceKnockouts, startNewSeason, saveNow, evolvePlayers, maybeSpawnOffer, squads, baseSquads]);

  // ── Hızlı maç sonucu üretici: MatchSession sonucu, post-score müdahalesi olmadan ──
  const buildDemoMatch = useCallback((homeId: string, awayId: string, tacticName: string, tacticIdx?: number): DemoMatchResult => {
    const homeClub0 = clubById(homeId), awayClub0 = clubById(awayId);
    const career = stateRef.current.career;
    const chosen = (tacticIdx === undefined ? undefined : stateRef.current.tactics[tacticIdx])
      ?? stateRef.current.tactics.find((t) => t.name === tacticName) ?? stateRef.current.tactics[0];
    // The user's plan belongs to their actual side, including on away fixtures.
    const homeTactic = homeId === career.clubId ? chosen : aiDefaultTactic(homeClub0, awayClub0);
    const awayTactic = awayId === career.clubId ? chosen : undefined;
    // Dayanıklı maç seed'i: her gün + her rakip çifti deterministic
    const seed = worldSeed + homeId.length * 13 + awayId.length * 17 + career.day * 101;
    const input = buildEngineInput({
      homeClub: { ...homeClub0, league: stateRef.current.leagueOf[homeId] ?? homeClub0.league },
      awayClub: { ...awayClub0, league: stateRef.current.leagueOf[awayId] ?? awayClub0.league },
      homeSquad: squads[homeId] ?? [],
      awaySquad: squads[awayId] ?? [],
      homeTactic,
      awayTactic,
      seed,
      settings: career.settings,
      derby: homeClub0.derby === awayId || awayClub0.derby === homeId,
      challengeClubId: career.clubId,
      challengePoints: career.manager.challengePoints,
      riskIds: stateRef.current.riskPlayIds ?? [],
    });
    // challengePoints are not allowed to alter a completed score. All quick-result fields
    // come from the same deterministic engine result and its event-derived statistics.
    return buildQuickMatchResult(input, homeId, awayId);
  }, [worldSeed, squads, stateRef]);

  const playLeagueMatch = useCallback((fx: DemoFixture, overrideResult?: DemoMatchResult, tacticIdx = 0, interview?: InterviewOption, live?: { managerCards: number; managerSuspendedAtStart: boolean }): DemoMatchResult => {
    // P0 (SPEC Böl.I/1): canlı maçtan gelen sonuç varsa DIRECT kullan — aksi halde bağımsız re-simülasyon skoru çöpe atardı
    const s = stateRef.current;
    if (s.career.jobSearch) throw new Error('İşsizken eski kulübün maçını yönetemezsin.');
    if (!live && s.liveMatchCheckpoint) throw new Error('Devam eden canlı maç tamamlanmadan yeni maç başlatılamaz.');
    const reportId = `report-${fx.comp}-${fx.day}-${fx.homeId}-${fx.awayId}`;
    const alreadyCommitted = !live && (s.matchReports ?? []).some((report) => report.id === reportId && report.seasonNo === s.seasonNo);
    // Double activation of the quick-result button must not add fatigue, stats or
    // board effects twice. Prefer the exact result already displayed this session.
    const last = lastQuickResultRef.current;
    if (alreadyCommitted && last?.id === reportId && last.seasonNo === s.seasonNo) return last.result;
    const res = overrideResult ?? buildDemoMatch(fx.homeId, fx.awayId, s.tactics[tacticIdx]?.name ?? s.tactics[0]?.name ?? 'Ana Plan', tacticIdx);
    if (alreadyCommitted || (live && (!s.liveMatchCheckpoint || s.liveMatchCheckpoint.fixture.day !== fx.day || s.liveMatchCheckpoint.fixture.homeId !== fx.homeId || s.liveMatchCheckpoint.fixture.awayId !== fx.awayId))) return res;
    {
      let next = finishUserFixture(s, fx, res.hg, res.ag, res.xgHome, res.xgAway);
      // Discard stale approvals at kickoff, before a new match injury could make
      // an old approval seem applicable again. Replay input remains untouched.
      if (s.riskPlayIds) next = { ...next, riskPlayIds: activeRiskPlayIds(s.riskPlayIds, squads[s.career.clubId] ?? []) };
      // Wave 13: exact engine/player-row evidence is now read from the adapter's public projection (legacy nested result remains supported).
      const engineRows = (res as unknown as { engine?: { playerRows: Record<string, { min: number; g: number; a: number; yellow: number; red: number; rating: number; conceded?: number; saves?: number; posGroup?: string }> } }).engine?.playerRows
        ?? res.playerRows;
      if ((fx.comp === 'intl-grup' || fx.comp === 'intl-ko') && engineRows) {
        const scorerLines = Object.entries(engineRows).filter(([, row]) => row.g > 0).map(([playerId, row]) => ({ playerId, clubId: (squads[fx.homeId] ?? []).some((player) => player.id === playerId) ? fx.homeId : fx.awayId, goals: row.g }));
        next = { ...next, international: { ...next.international, cups: recordInternationalScorers(next.international.cups, fx.internationalCupId, scorerLines) } };
      }
      if (engineRows && Object.keys(engineRows).length) {
        const st0 = next.playerStats ?? {};
        next = { ...next, playerStats: digestEngineRows(st0, engineRows, fx.homeId, squads[fx.homeId] ?? [], squads[fx.awayId] ?? []) };
      }
      const playerClubIds = Object.fromEntries(Object.keys(engineRows ?? {}).map((playerId) => [playerId,
        (squads[fx.homeId] ?? []).some((player) => player.id === playerId) ? fx.homeId : fx.awayId]));
      const playerRows = Object.fromEntries(Object.entries(engineRows ?? {}).map(([playerId, row]) => [playerId, {
        min: row.min, g: row.g, a: row.a, yellow: row.yellow, red: row.red, rating: row.rating, posGroup: row.posGroup ?? '',
      }]));
      const matchReport: MatchArchiveEntry = {
        id: reportId, day: s.career.day, seasonNo: s.seasonNo, comp: fx.comp,
        homeId: fx.homeId, awayId: fx.awayId, hg: res.hg, ag: res.ag, xgHome: res.xgHome, xgAway: res.xgAway,
        foulsHome: res.foulsH, foulsAway: res.foulsA, yellowsHome: res.yellowH, yellowsAway: res.yellowA, redsHome: res.redH, redsAway: res.redA,
        ...(res.referee ? { referee: res.referee } : {}), playerRows, playerClubIds,
        // C1: motorun tam istatistik bloğu (gelecekteki sezon analizlerini besler; eski kayıtlarda alan yok)
        poss: res.posHome,
        shotsH: res.shotsH, shotsA: res.shotsA, shotsOnH: res.shotsOnH, shotsOnA: res.shotsOnA,
        cornersH: res.cornersH, cornersA: res.cornersA, savesH: res.savesH, savesA: res.savesA,
        pressH: res.pressWinsH, pressA: res.pressWinsA, wideH: res.wideH, wideA: res.wideA, centralH: res.centralH, centralA: res.centralA,
        // C2: sıkıştırılmış dakikalı olaylar (gol/kart/değişiklik)
        events: compactMatchEvents(res.events ?? []),
      };
      // Fixture IDs repeat in later seasons. Keep older-season reports rather
      // than deleting a real match that happened on the same calendar day.
      next = { ...next, matchReports: [matchReport, ...(next.matchReports ?? []).filter((report) => report.id !== reportId || report.seasonNo !== s.seasonNo)].slice(0, 256) };
      // A final won under this manager is already a career achievement, even
      // if dismissal or a job move happens before the world season closes.
      const wonFinal = (round: { name: string; day: number; ties: { homeId: string; awayId: string; winner?: string }[] }, mayBeOverdue = false) =>
        round.name === 'Final' && (round.day === fx.day || (mayBeOverdue && fx.koRound === 'Final' && round.day < fx.day))
        && round.ties.some((tie) => tie.homeId === fx.homeId && tie.awayId === fx.awayId && tie.winner === s.career.clubId);
      const userInFinal = fx.homeId === s.career.clubId || fx.awayId === s.career.clubId;
      const wonTitle = !userInFinal ? undefined : fx.comp === 'kupa-ko' && next.cup.rounds.some((round) => wonFinal(round, true)) ? 'Miras Kupası'
        : fx.comp === 'intl-ko' ? next.international.cups.find((competition) => competition.id === fx.internationalCupId && competition.rounds.some((round) => wonFinal(round)))?.name : undefined;
      if (wonTitle) next = { ...next, career: { ...next.career, trophyCabinet: addCareerTrophy(next.career.trophyCabinet ?? [], { season: seasonLabel(s.seasonNo), type: 'kupa', title: wonTitle }) } };
      // Credited exactly once with the result, including quick and live matches.
      // The receipt is an explicit simple model, not an invented attendance feed.
      const gateId = `gate-${s.seasonNo}-${fx.comp}-${fx.day}-${fx.homeId}-${fx.awayId}`;
      const neutralDomesticFinal = fx.comp === 'kupa-ko' && fx.koRound === 'Final';
      if (fx.homeId === s.career.clubId && !neutralDomesticFinal && !s.inbox.some((message) => message.id === gateId)) {
        const club = clubById(s.career.clubId);
        const development = s.career.clubDevelopments?.[club.id];
        const stadium = stadiumStatus(club, development);
        const gate = matchdayGate(stadium.capacity);
        next = {
          ...next,
          budget: { ...next.budget, tb: balanceM(next.budget.tb + gate.incomeM) },
          career: { ...next.career, clubDevelopments: { ...next.career.clubDevelopments, [club.id]: recordGateReceipt(development, s.seasonNo, gate.incomeM) } },
          inbox: [{ id: gateId, kind: 'yonetim', title: 'Maç günü bilet geliri', body: `Model: ${stadium.capacity.toLocaleString('tr-TR')} kapasitenin %65'i, bilet ₺50. ${gate.attendance.toLocaleString('tr-TR')} seyirci × ₺50 ≈ ₺${gate.incomeM.toFixed(2)}M (₺0,01M'ye yuvarlandı) kasaya işlendi.`, day: s.career.day, read: false }, ...next.inbox],
        };
      }
      // Dalga 2: maçta kullanılan planın taktiksel uyum sayacı (formasyon değiştiyse sayaç 1'e döner)
      const usedPlanIdx = Math.max(0, Math.min(tacticIdx ?? 0, next.tactics.length - 1));
      next = { ...next, tactics: next.tactics.map((t, i) => (i === usedPlanIdx ? { ...t, ...bumpFamiliarity(t) } : t)) };
      // Aşama 2: maç günü yorgunluk/sakatlık evrimi; gerçek dakikalar iğneyle oynayanları da kapsar.
      const actualPlayedIds = engineRows ? Object.entries(engineRows).filter(([, r]) => r.min > 0).map(([id]) => id) : undefined;
      next = { ...next, playerPatch: evolvePlayers(next, s.career.day, s.career.clubId, actualPlayedIds) };
      // Older quick-result projections exposed these only in the nested engine.
      const oldEngine = (res as unknown as { engine?: { injuries?: DemoMatchResult['injuries']; suspensions?: DemoMatchResult['suspensions'] } }).engine;
      const health = applyMatchHealthEvidence(squads[s.career.clubId] ?? [], next.playerPatch, {
        events: res.events, injuries: res.injuries ?? oldEngine?.injuries, suspensions: res.suspensions ?? oldEngine?.suspensions,
      });
      next = { ...next, playerPatch: health.patches };
      if (health.notes.length) next = { ...next, inbox: [{ id: `health-${fx.comp}-${fx.day}-${fx.homeId}-${fx.awayId}`, kind: 'kadro', title: 'Maç sonrası sağlık ve ceza raporu', body: health.notes.join(' · '), day: s.career.day, read: false }, ...next.inbox] };
      // Maç sonu otomatik kayıt (§3.3)
      next = { ...next, inbox: [{ id: `ms-${fx.day}-${fx.homeId}`, kind: 'lig', title: `Maç sonucu: ${clubById(fx.homeId).short} ${res.hg}–${res.ag} ${clubById(fx.awayId).short}`, body: `xG ${res.xgHome.toFixed(2)}–${res.xgAway.toFixed(2)} · topa sahip olma ${res.posHome}% . ${res.insights[0]} Maç raporu arşive işlendi.`, day: s.career.day, read: false }, ...next.inbox] };
      // Sistem B — Yönetim Güveni (başl. 70): sonuca göre güncelle, ültimatom eşikleri
      const myGoals = fx.homeId === s.career.clubId ? res.hg : res.ag;
      const oppGoals = fx.homeId === s.career.clubId ? res.ag : res.hg;
      const oppStr = clubById(fx.homeId === s.career.clubId ? fx.awayId : fx.homeId).strength;
      const myStr = clubById(s.career.clubId).strength;
      const isDerby = (clubById(fx.homeId).rivalIds ?? []).includes(fx.awayId) || (clubById(fx.awayId).rivalIds ?? []).includes(fx.homeId); // Derby identity uses fictional club ids.
      const opponentId = fx.homeId === s.career.clubId ? fx.awayId : fx.homeId;
      const myReds = fx.homeId === s.career.clubId ? res.redH : res.redA;
      const culture = normalizeClubCulture(next.career.culture, next.career.seed, next.career.clubId, clubById(next.career.clubId).rivalIds ?? []);
      const nextCulture = { ...culture, honors: [...culture.honors] };
      const pendingCultureIssue = next.career.pendingCultureIssue;
      let cultureIssue = pendingCultureIssue;
      if (myReds > 0) nextCulture.discipline = Math.max(0, nextCulture.discipline - Math.min(8, myReds * 4));
      if (isDerby && myGoals < oppGoals) {
        nextCulture.nemesisClubId = opponentId;
        nextCulture.fanTrust = Math.max(0, nextCulture.fanTrust - 4);
        nextCulture.ultrasHeat = Math.min(100, nextCulture.ultrasHeat + 12);
        if (!cultureIssue) cultureIssue = { id: `ultras-${fx.day}-${opponentId}`, kind: 'ultras', day: s.career.day, headline: 'Derbi sonrası taraftar toplantısı', body: `${clubById(opponentId).short} karşısındaki ${myGoals}–${oppGoals} yenilginin ardından tribün temsilcileri açıklama bekliyor.` };
      } else if (isDerby && myGoals > oppGoals && culture.nemesisClubId === opponentId) {
        nextCulture.fanTrust = Math.min(100, nextCulture.fanTrust + 4);
        nextCulture.ultrasHeat = Math.max(0, nextCulture.ultrasHeat - 6);
        const honorId = `derby-honor-${opponentId}`;
        if (!nextCulture.honors.some((honor) => honor.id === honorId)) nextCulture.honors.push({ id: honorId, title: `${clubById(opponentId).short} derbisi zaferi`, seasonNo: s.seasonNo, earnedDay: s.career.day });
      }
      if (myReds > 0 && !cultureIssue) {
        const scandal = myReds >= 2 || isDerby;
        cultureIssue = { id: `${scandal ? 'scandal' : 'discipline'}-${fx.day}-${fx.homeId}-${fx.awayId}`, kind: scandal ? 'scandal' : 'discipline', day: s.career.day, headline: scandal ? 'Maç sonrası disiplin skandalı' : 'Disiplin kurulu açıklama bekliyor', body: `${clubById(s.career.clubId).short} maçında ${myReds} kırmızı kart gösterildi${isDerby ? ' (derbi)' : ''}. Kulüp özür/disiplin planı açıklayabilir veya oyuncuların arkasında durabilir.` };
      }
      // Maç sonu röportajı: seçilen ton mevcut kültür alanlarını küçük ölçekte etkiler (yeni kalıcı alan yok)
      if (interview) Object.assign(nextCulture, applyInterviewEffect(nextCulture, interview.effect));
      next = { ...next, career: { ...next.career, culture: nextCulture, pendingCultureIssue: cultureIssue } };
      if (cultureIssue && cultureIssue.id !== pendingCultureIssue?.id) next = { ...next, inbox: [{ id: cultureIssue.id, kind: 'yonetim', title: cultureIssue.headline, body: cultureIssue.body, day: s.career.day, read: false }, ...next.inbox] };
      if (interview) {
        next = { ...next, inbox: [{ id: `int-${fx.day}-${fx.homeId}-${fx.awayId}`, kind: 'yonetim', title: INTERVIEW_INBOX_TITLE, body: `“${interview.quote}” — ${s.career.manager.name}`, day: s.career.day, read: false }, ...next.inbox] };
      }
      const isCupKo = fx.comp === 'kupa-ko' || fx.comp === 'intl-ko';
      let conf = next.career.boardConfidence ?? 70;
      let delta = 0; let note: string | null = null;
      if (myGoals > oppGoals) {
        delta = oppStr > myStr + 8 ? 5 : 2;
        if (isDerby) delta = 6;
        if (isCupKo) delta += 3;
        note = `Galibiyet (${myGoals}–${oppGoals}) yönetimi memnun etti.`;
      } else if (myGoals === oppGoals) {
        delta = oppStr > myStr ? 1 : -1;
      } else {
        delta = myStr > oppStr + 8 ? -4 : -2;
        if (isDerby) delta = -6;
        if (isCupKo) delta -= 3;
        note = isDerby ? 'Derbi mağlubiyeti yönetimde sarsıntı yarattı.' : 'Mağlubiyet yönetimi düşündürdü.';
      }
      conf = Math.max(0, Math.min(100, conf + delta));
      next = { ...next, career: { ...next.career, boardConfidence: conf } };
      if (delta !== 0) {
        next = { ...next, inbox: [{ id: `brd-${fx.day}-${fx.homeId}`, kind: 'yonetim', title: `Yönetim güveni: %${conf} (${delta > 0 ? '+' : ''}${delta})`, body: note ?? (delta > 0 ? 'Kulüpten iyi sinyaller geliyor.' : 'Tempo düşüşü hissediliyor; sonuç beklentisi artıyor.'), day: s.career.day, read: false }, ...next.inbox] };
      }
      // Dalga 1 (v0.5) — Ültimatom gerçek sayaç: aktifse her resmi maç +puan işlenir, bittiğinde kader belli
      let ult = next.career.ultimatum ? { ...next.career.ultimatum } : null;
      if (ult && (fx.comp === 'lig' || fx.comp === 'kupa' || fx.comp === 'kupa-ko' || fx.comp === 'intl-grup' || fx.comp === 'intl-ko')) {
        const pts = myGoals > oppGoals ? 3 : myGoals === oppGoals ? 1 : 0;
        ult = { ...ult, left: ult.left - 1, got: ult.got + pts };
        const verdict = evaluateUltimatum(ult.left, ult.got, ult.need);
        if (verdict === 'fired') {
          const offerIds = computeJobOffers(CLUBS, next.leagueOf, next.career.clubId, next.career.seed, next.career.day).map((o) => o.club.id);
          next = {
            ...next,
            career: {
              ...next.career, ultimatum: undefined, boardConfidence: 0,
              jobSearch: { sinceDay: next.career.day, offers: offerIds, firedFrom: next.career.clubId, firedFromLeague: next.leagueOf[next.career.clubId], reason: `Ültimatom karşılanamadı (${ult.got}/${ult.need} puan)` },
            },
            inbox: [{ id: `sack-${next.career.day}`, kind: 'kritik', title: 'Görevden alındın', body: `${clubById(next.career.clubId).name} yönetimi sözleşmeyi feshetti: “${ult.got}/${ult.need} puan” eşiği tutmadı. Kariyerin bitmedi — Ana Merkez'deki iş tekliflerini değerlendir (${offerIds.length} kulüp kapıda). İşsizken kendi maçların AI'ya devredilir.`, day: next.career.day, read: false }, ...next.inbox],
          };
        } else if (verdict === 'saved') {
          const conf2 = Math.min(100, conf + 20);
          next = {
            ...next,
            career: { ...next.career, ultimatum: undefined, boardConfidence: conf2 },
            inbox: [{ id: `ultok-${next.career.day}`, kind: 'yonetim', title: 'Ültimatom aşıldı', body: `${ult.got}/${ult.need} puan toplandı — yönetim güveni toparlandı (%${conf2}).`, day: next.career.day, read: false }, ...next.inbox],
          };
        } else {
          next = { ...next, career: { ...next.career, ultimatum: ult }, inbox: [{ id: `ultp-${next.career.day}-${fx.homeId}`, kind: 'kritik', title: `Ültimatom: ${ult.left} maç kaldı`, body: `Şu ana kadar ${ult.got}/${ult.need} puan toplandı. ${ult.left} resmi maç hakkın kaldı.`, day: next.career.day, read: false }, ...next.inbox] };
        }
      } else if (!next.career.jobSearch && conf < 25) {
        // Ültimatomu başlat (tek sefer)
        next = {
          ...next,
          career: { ...next.career, ultimatum: { left: 3, need: 4, got: 0, startDay: next.career.day } },
          inbox: [{ id: `ult-${fx.day}`, kind: 'kritik', title: '3 Maçlık Ültimatom', body: 'Önümüzdeki 3 resmi maçtan en az 4 puan bekleniyor. Aksi halde sözleşme feshedilir ve iş piyasasına çıkarsın.', day: s.career.day, read: false }, ...next.inbox],
        };
      } else if (conf < 40) {
        next = { ...next, inbox: [{ id: `wrn-${fx.day}`, kind: 'yonetim', title: 'İş Güvenliği Uyarısı', body: 'Yönetim sonuçlardan memnun değil. Yakın dönemde iyileşme bekleniyor.', day: s.career.day, read: false }, ...next.inbox] };
      }
      if (live) {
        let discipline = { managerYellowCards: next.career.managerYellowCards ?? 0, managerSuspendedMatches: next.career.managerSuspendedMatches ?? 0 };
        for (let i = 0; i < live.managerCards; i++) discipline = registerManagerYellowRule(discipline.managerYellowCards, discipline.managerSuspendedMatches);
        next = { ...next, career: { ...next.career, managerYellowCards: discipline.managerYellowCards, managerSuspendedMatches: consumeManagerBan(discipline.managerSuspendedMatches, live.managerSuspendedAtStart) } };
        const playedIds = Object.entries(res.playerRows ?? {}).filter(([, row]) => row.min > 0).map(([id]) => id);
        next = resolveNeedleRisk(next, playedIds, worldSeed, playerOf).state;
        // Clearing the checkpoint and committing all result/discipline/risk effects
        // are captured by the same subsequent IndexedDB transaction.
        delete next.liveMatchCheckpoint;
      }
      stateRef.current = next;
      if (!live) lastQuickResultRef.current = { seasonNo: s.seasonNo, id: reportId, result: res };
      setSt(next);
    }
    setTimeout(() => { void saveNow(); }, 200);
    return res;
  }, [buildDemoMatch, finishUserFixture, saveNow, digestEngineRows, squads, worldSeed, playerOf]);

  const updateTactic = useCallback((idx: number, t: TacticPlan) => {
    commitUpdate((s) => s.career.jobSearch ? s : ({ ...s, tactics: s.tactics.map((x, i) => (i === idx ? t : x)) }));
    setTimeout(() => { void saveNow(); }, 300);
  }, [saveNow]);


  const setInbox = useCallback((fn: (m: InboxMsg[]) => InboxMsg[]) => {
    const s = stateRef.current;
    const next = { ...s, inbox: fn(s.inbox) };
    stateRef.current = next; setSt(next);
    scheduleSave();
  }, [scheduleSave]);

  const setCareer = useCallback((fn: (c: Career) => Career) => {
    const s = stateRef.current;
    const next = { ...s, career: fn(s.career) };
    stateRef.current = next; setSt(next);
    scheduleSave();
  }, [scheduleSave]);

  const updateMarketShortlist = useCallback((playerIds: string[], players: Player[]) => {
    const s = stateRef.current;
    const ids = [...new Set(playerIds)];
    const unique = [...new Map(players.filter((player) => ids.includes(player.id)).map((player) => [player.id, player])).values()];
    const next: PersistedState = {
      ...s,
      career: { ...s.career, pending: { ...s.career.pending, marketShortlist: ids, marketShortlistPlayers: unique } },
    };
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 120);
  }, [saveNow]);

  const recordManagerYellow = useCallback(() => {
    const cur = stateRef.current;
    const discipline = registerManagerYellowRule(cur.career.managerYellowCards ?? 0, cur.career.managerSuspendedMatches ?? 0);
    const next = { ...cur, career: { ...cur.career, managerYellowCards: discipline.managerYellowCards, managerSuspendedMatches: discipline.managerSuspendedMatches } };
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 120);
    return { yellows: discipline.managerYellowCards, banned: discipline.banned };
  }, [saveNow]);

  const consumeManagerSuspension = useCallback((wasSuspended: boolean) => {
    if (!wasSuspended) return;
    const cur = stateRef.current;
    const next = { ...cur, career: { ...cur.career, managerSuspendedMatches: consumeManagerBan(cur.career.managerSuspendedMatches ?? 0, wasSuspended) } };
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 120);
  }, [saveNow]);

  const setBudget = useCallback((fn: (b: { tb: number; wbExtra?: number }) => { tb: number; wbExtra?: number }) => {
    const s = stateRef.current;
    if (s.career.jobSearch) return;
    const next = { ...s, budget: fn({ ...s.budget }) };
    stateRef.current = next; setSt(next);
    scheduleSave();
  }, [scheduleSave]);

  // Cash and the wage ceiling are different things. Record the one-off cost,
  // increase to the ceiling, and receipt in one transaction using current
  // state, so a stale screen cannot spend money the club no longer has.
  const transferToWageBudget = useCallback((amountM: number): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp bütçesi aktarılamaz.' };
    if (!Number.isFinite(amountM) || amountM < 0.1 || amountM > 5 || Math.abs(amountM * 10 - Math.round(amountM * 10)) > 1e-8) {
      return { ok: false, reason: 'Aktarım ₺0,1M adımlarla en fazla ₺5M olabilir.' };
    }
    if (s.budget.tb + 1e-9 < amountM + 1) return { ok: false, reason: 'Aktarımdan sonra kasada en az ₺1M kalmalı.' };
    const club = clubById(s.career.clubId);
    const extra = balanceM((s.budget.wbExtra ?? 0) + amountM * 0.05);
    const capB = Math.round((leagueWageBudgetB(club, s.leagueOf[club.id] ?? club.league) / 1000 + extra) * 1000);
    const prefix = `fx-${club.id}-${s.seasonNo}-${s.career.day}-`;
    let sequence = 1;
    while (s.inbox.some((item) => item.id === `${prefix}${sequence}`)) sequence++;
    const next: PersistedState = {
      ...s,
      budget: { ...s.budget, tb: balanceM(s.budget.tb - amountM), wbExtra: extra },
      inbox: [{ id: `${prefix}${sequence}`, kind: 'yonetim', title: 'Bütçe aktarımı onaylandı', body: `Kasadan bir kez ₺${amountM.toFixed(1)}M düşüldü; aylık maaş tavanı ₺${(amountM * 0.05).toFixed(3)}M artırıldı. Yeni tavan: ₺${(capB / 1000).toFixed(3)}M/ay. Tavan artışının otomatik bitişi yoktur; gerçek maaşlar her ay kasadan ayrıca ödenir.`, day: s.career.day, read: false }, ...s.inbox],
    };
    stateRef.current = next; setSt(next);
    scheduleSave();
    return { ok: true };
  }, [scheduleSave]);

  const startFacilityProject = useCallback((kind: FacilityKind): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp yatırımı başlatamazsın.' };
    if (s.career.pending.activeProject) return { ok: false, reason: 'Önce devam eden projeyi tamamla.' };
    if (!Object.prototype.hasOwnProperty.call(FACILITY_LABELS, kind)) return { ok: false, reason: 'Geçersiz tesis.' };
    const club = clubById(s.career.clubId);
    const quote = facilityProjectQuote(club, s.career.clubFacilities ?? club.facilities, s.career.clubDevelopments?.[club.id], kind);
    if (!quote) return { ok: false, reason: 'Tesis zaten en yüksek seviyede.' };
    if (s.budget.tb < quote.costM) return { ok: false, reason: 'Transfer bütçesi yetersiz.' };
    const fromTo = `${FACILITY_LABELS[kind]} ${quote.level}→${quote.nextLevel}`;
    const next: PersistedState = {
      ...s,
      budget: { ...s.budget, tb: balanceM(s.budget.tb - quote.costM) },
      career: { ...s.career, pending: { ...s.career.pending, activeProject: { kind, daysLeft: quote.days, fromTo } } },
      inbox: [{ id: `project-${club.id}-${s.seasonNo}-${s.career.day}-${kind}`, kind: 'yonetim', title: `${FACILITY_LABELS[kind]} yatırımı başladı`, body: `${fromTo}. Maliyet: ₺${quote.costM.toFixed(2)}M; süre: ${quote.days} gün.`, day: s.career.day, read: false }, ...s.inbox],
    };
    // Cost and project are a single state transition; rapid clicks cannot charge twice.
    stateRef.current = next; setSt(next);
    scheduleSave();
    return { ok: true };
  }, [scheduleSave]);

  const requestBoardBudget = useCallback((): { ok: boolean; approved?: boolean; amount?: number; reason?: string } => {
    const s = stateRef.current;
    const assessment = evaluateBoardBudget(s);
    if (!assessment.canRequest) return { ok: false, reason: assessment.blockedReason ?? 'Talep şu anda gönderilemez.' };
    const amount = assessment.approved ? assessment.amount : 0;
    const balance = balanceM(s.budget.tb + amount);
    const evidence = `Yönetim güveni %${assessment.confidence} · lig ${assessment.rank === null ? 'henüz sıralama yok' : `${assessment.rank}. sıra`} (${assessment.matches} maç) · mali durum ${assessment.ffp.status === 'clear' ? 'uyumlu' : assessment.ffp.status === 'watch' ? 'izlemede' : 'ihlal riski'}.`;
    const body = assessment.approved
      ? `Yönetim ₺${amount.toFixed(1)}M ek transfer bütçesini onayladı. Yeni bakiye ₺${balance.toFixed(3)}M. ${evidence} Bu kulüpte bu sezon başka ek bütçe onayı verilmez.`
      : `Yönetim ek transfer bütçesini reddetti; bakiye değişmedi. ${assessment.reasons.join(' ')} ${evidence} 30 gün sonra yeniden talep edebilirsin.`;
    const next: PersistedState = {
      ...s,
      budget: { ...s.budget, tb: balance },
      inbox: [{ id: boardBudgetMessageId(s.career.clubId, s.seasonNo, s.career.day, assessment.approved), kind: 'yonetim', title: assessment.approved ? 'Ek bütçe talebi onaylandı' : 'Ek bütçe talebi reddedildi', body, day: s.career.day, read: false }, ...s.inbox],
    };
    // Update the ref synchronously: rapid clicks cannot grant money twice before React renders.
    stateRef.current = next; setSt(next);
    scheduleSave();
    return { ok: true, approved: assessment.approved, amount, reason: assessment.approved ? undefined : assessment.reasons.join(' ') };
  }, [evaluateBoardBudget, scheduleSave]);

  const resolveCultureIssue = useCallback((issueId: string, choice: CultureChoice): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp kararı veremezsin.' };
    const issue = s.career.pendingCultureIssue;
    if (!issue || issue.id !== issueId) return { ok: false, reason: 'Bu kulüp kültürü kararı artık beklemede değil.' };
    const culture = normalizeClubCulture(s.career.culture, s.career.seed, s.career.clubId, clubById(s.career.clubId).rivalIds ?? []);
    const resolution = resolveCultureChoice({ culture, kind: issue.kind, choice, transferBudgetM: s.budget.tb, seasonNo: s.seasonNo, day: s.career.day });
    if (!resolution.ok || !resolution.culture || resolution.budget === undefined) return { ok: false, reason: resolution.reason ?? 'Karar uygulanamadı.' };
    const history = [...(s.career.cultureHistory ?? []), { id: issue.id, kind: issue.kind, day: issue.day, choice }].slice(-100);
    const boardConfidence = Math.max(0, Math.min(100, (s.career.boardConfidence ?? 70) + (resolution.boardDelta ?? 0)));
    const next: PersistedState = {
      ...s,
      budget: { ...s.budget, tb: resolution.budget },
      career: { ...s.career, culture: resolution.culture, pendingCultureIssue: undefined, cultureHistory: history, boardConfidence },
      inbox: [{ id: `culture-choice-${issue.id}`, kind: 'yonetim', title: 'Kulüp kültürü kararı uygulandı', body: resolution.message ?? 'Karar kayda geçti.', day: s.career.day, read: false }, ...s.inbox],
    };
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 120);
    return { ok: true };
  }, [saveNow]);

  const addSquadPlayer = useCallback((p: Player, fee: number) => {
    commitUpdate((s) => s.career.jobSearch ? s : ({ ...s, extraSquads: { ...s.extraSquads, [s.career.clubId]: [...(s.extraSquads[s.career.clubId] ?? []), p] }, budget: { ...s.budget, tb: balanceM(s.budget.tb - fee) }, transfers: [...s.transfers, { id: p.id, name: p.name, fee, wage: p.wage, day: s.career.day }] }));
    setTimeout(() => { void saveNow(); }, 150);
  }, [saveNow]);

  // Dalga 1 (v0.5) — Haftalık antrenman odağı
  const setTrainingFocus = useCallback((f: TrainingFocus) => {
    commitUpdate((s) => s.career.jobSearch ? s : ({ ...s, career: { ...s.career, trainingFocus: f } }));
    setTimeout(() => { void saveNow(); }, 200);
  }, [saveNow]);

  // Dalga 1 (v0.5) — Akademi adayına sözleşme (kadro 30 limiti geçerli)
  const signAcademyCandidate = useCallback((playerId: string): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp adına sözleşme imzalayamazsın.' };
    const intake = s.career.academyIntake;
    if (!intake) return { ok: false, reason: 'Aktif akademi günü yok' };
    if (academyIntakeExpired(intake, s.career.day)) return { ok: false, reason: 'Akademi sözleşme süresi doldu.' };
    const savedCandidate = intake.candidates.find((c) => c.id === playerId);
    if (!savedCandidate) return { ok: false, reason: 'Aday bulunamadı' };
    if (intake.signed.includes(playerId) || intake.passed.includes(playerId)) return { ok: false, reason: 'Bu aday için karar verilmiş' };
    const world = resolveWorldSquads(baseSquads, s);
    const cur = world[s.career.clubId] ?? [];
    if (Object.values(world).some((players) => players.some((player) => player.id === playerId))) return { ok: false, reason: 'Aday zaten kayıtlı bir kadroda.' };
    const club = clubById(s.career.clubId);
    const league = s.leagueOf[club.id] ?? club.league;
    const cand = academyCandidateForOffer(intake, savedCandidate, club.id, league);
    const wageCap = Math.round((leagueWageBudgetB(club, league) / 1000 + (s.budget.wbExtra ?? 0)) * 1000);
    const currentWage = cur.reduce((sum, player) => sum + (player.wage ?? 0), 0);
    const signing = evaluateAcademySigning({ player: cand, academyLevel: intake.academyLevel ?? (s.career.clubFacilities ?? club.facilities).academy, transferBudgetM: s.budget.tb, currentMonthlyWage: currentWage, monthlyWageCap: wageCap, rosterSize: cur.length });
    if (!signing.ok) return { ok: false, reason: signing.reason };
    const next: PersistedState = {
      ...s,
      extraSquads: { ...s.extraSquads, [s.career.clubId]: [...(s.extraSquads[s.career.clubId] ?? []), { ...cand, clubId: s.career.clubId }] },
      budget: { ...s.budget, tb: balanceM(s.budget.tb - signing.fee) },
      transferLog: [{ id: `academy-${playerId}`, day: s.career.day, seasonNo: s.seasonNo, playerName: cand.name, age: cand.age, group: cand.group, fromClubId: null, toClubId: s.career.clubId, fee: signing.fee, kind: 'youth' }, ...s.transferLog],
      career: { ...s.career, academyIntake: { ...intake, candidates: intake.candidates.map((candidate) => candidate.id === playerId ? cand : candidate), signed: [...intake.signed, playerId], signingFees: { ...(intake.signingFees ?? {}), [playerId]: signing.fee } } },
      inbox: [{ id: `aks-${playerId}`, kind: 'kadro', title: 'Akademi sözleşmesi', body: `${cand.name} (${cand.age}) profesyonel sözleşmeyle kadroya katıldı. Pot ${cand.potential} · Gen ${cand.ratings.gen}. Kayıt bedeli ₺${signing.fee.toFixed(2)}M; maaş ₺${cand.wage} bin/ay.`, day: s.career.day, read: false }, ...s.inbox],
    };
    setSt(next); stateRef.current = next;
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [baseSquads, saveNow]);

  const passAcademyCandidate = useCallback((playerId: string) => {
    commitUpdate((s) => {
      const intake = s.career.academyIntake;
      if (s.career.jobSearch || !intake || academyIntakeExpired(intake, s.career.day) || intake.signed.includes(playerId) || intake.passed.includes(playerId)) return s;
      return { ...s, career: { ...s.career, academyIntake: { ...intake, passed: [...intake.passed, playerId] } } };
    });
    setTimeout(() => { void saveNow(); }, 200);
  }, [saveNow]);

  // Club assets stay at their club; the manager's plans may travel, player
  // assignments and pending obligations may not. Switching is one transition.
  const moveToClub = useCallback((s: PersistedState, nc: Club): { ok: boolean } => {
    const clubId = nc.id;
    const oldClub = clubById(s.career.clubId);
    const previous = s.career.clubDevelopments ?? {};
    const incoming = previous[clubId];
    const developments = {
      ...previous,
      [oldClub.id]: {
        ...previous[oldClub.id],
        facilities: { ...(s.career.clubFacilities ?? oldClub.facilities) },
        budget: { ...s.budget },
        activeProject: s.career.pending.activeProject,
        culture: normalizeClubCulture(s.career.culture, s.career.seed, oldClub.id, oldClub.rivalIds ?? []),
        pendingCultureIssue: s.career.pendingCultureIssue,
        cultureHistory: s.career.cultureHistory ?? [],
        academyIntake: s.career.academyIntake,
      },
      // A project's canonical copy for the managed club is in career.pending.
      [clubId]: { ...incoming, activeProject: null },
    };
    const savedBudget = incoming?.budget;
    const hasSavedBudget = !!savedBudget && Number.isFinite(savedBudget.tb);
    const budget = hasSavedBudget ? { ...savedBudget! } : { tb: nc.transferBudget };
    const intake = incoming?.academyIntake?.seasonNo === s.seasonNo ? incoming.academyIntake : undefined;
    const next: PersistedState = {
      ...s,
      budget,
      tactics: s.tactics.map((plan) => ({ ...plan, customLineup: undefined, customBench: undefined, familiarityMatches: 0, familiarityFormation: undefined, setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } })),
      incomingOffers: s.incomingOffers.map((offer) => offer.state === 'open' ? { ...offer, state: 'expired' as const } : offer),
      promises: {}, minuteNoted: {}, riskPlayIds: [],
      career: {
        ...s.career, clubId, boardConfidence: 60, jobSearch: undefined, ultimatum: undefined, jobCooldownDays: 30,
        clubDevelopments: developments,
        clubFacilities: { ...(incoming?.facilities ?? nc.facilities) },
        pending: { ...s.career.pending, activeProject: incoming?.activeProject ?? null },
        culture: normalizeClubCulture(incoming?.culture, s.career.seed, nc.id, nc.rivalIds ?? []),
        pendingCultureIssue: incoming?.pendingCultureIssue,
        cultureHistory: incoming?.cultureHistory ?? [],
        academyIntake: intake,
      },
      inbox: [{ id: jobMoveMessageId(s.seasonNo, s.career.day, clubId), kind: 'yonetim', title: `${nc.short} ile sözleşme imzalandı`, body: `${nc.name} teknik direktörlüğüne getirildin. Yönetim güveni %60; hedef ${nc.boardGoal}. ${hasSavedBudget ? 'Daha önce ayrılırken kaydedilen kulüp bütçesi devralındı; aradaki AI finansı hesaplanmaz.' : 'Kulübün başlangıç bütçesi modeli ve tesisleri devralındı.'} Eski kulübün varlıkları ve projesi orada kaldı; açık satış teklifleri ve süre sözleri kapatıldı, kadro atamaları temizlendi.`, day: s.career.day, read: false }, ...s.inbox.map((message) => message.id === s.career.pendingCultureIssue?.id || message.id.startsWith('sack-') ? { ...message, read: true } : message)],
    };
    stateRef.current = next; setSt(next);
    scheduleSave();
    return { ok: true };
  }, [scheduleSave]);

  const acceptJob = useCallback((clubId: string): { ok: boolean; reason?: string } => {
    const current = stateRef.current;
    const js = current.career.jobSearch;
    if (!js) return { ok: false, reason: 'Aktif iş araması yok' };
    const nc = clubByIdSafe(clubId);
    if (!nc || clubId === current.career.clubId || !js.offers.includes(clubId)) return { ok: false, reason: 'Bu kulüpten geçerli teklif yok' };
    if (current.liveMatchCheckpoint) return { ok: false, reason: 'Devam eden maç tamamlanmadan kulüp değiştirilemez.' };
    // A dismissal can leave another fixture on the same day; the old club must
    // play it under AI before it stops being the managed side.
    const s = hasUnplayedClubFixtureToday(current) ? simulateDayFixtures(current, current.career.day, 0, true).s : current;
    return moveToClub(s, nc);
  }, [moveToClub, simulateDayFixtures]);

  const acceptCareerOpportunity = useCallback((clubId: string): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    const options = evaluateCareerOpportunities(s);
    const candidate = options.offers.find((offer) => offer.club.id === clubId);
    if (!candidate) return { ok: false, reason: options.reason ?? 'Bu kariyer fırsatı artık geçerli değil.' };
    return moveToClub(s, candidate.club);
  }, [evaluateCareerOpportunities, moveToClub]);

  // ── Aşama 2: Transfer aksiyonları ──
  const buyPlayer = useCallback((p: Player, fee: number, wage: number, years: number = 3, status: 'rotasyon' | 'ilk11' | 'yildiz' = 'ilk11', swapPlayerId?: string, sellOnPct: number = 0): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken transfer yapılamaz.' };
    const myId = s.career.clubId;
    // A previous action in the same React batch may have changed ownership,
    // roster size or the foreign quota before the rendered squads catch up.
    const world = resolveWorldSquads(baseSquads, s);
    const currentPlayer = Object.values(world).flat().find((player) => player.id === p.id);
    const fromId = currentPlayer?.clubId ?? p.clubId;
    const myLive = world[myId] ?? [];
    if (!p.id || s.removedPlayers.includes(p.id) || (!currentPlayer && !isFreeClub(p.clubId))) return { ok: false, reason: 'Oyuncu artık piyasada değil.' };
    if (currentPlayer && currentPlayer.clubId === myId) return { ok: false, reason: 'Oyuncu zaten kadronuzda.' };
    if (currentPlayer && (!(currentPlayer.clubId === p.clubId || (isFreeClub(currentPlayer.clubId) && isFreeClub(p.clubId)))
      || currentPlayer.wage !== p.wage || currentPlayer.contractYears !== p.contractYears)) {
      return { ok: false, reason: 'Oyuncunun kulübü veya sözleşmesi değişti; görüşmeyi güncel koşullarla yeniden aç.' };
    }
    const acquiredPlayer = currentPlayer ?? p;
    const inWin = inWindow(s.career.day);
    const isFree = isFreeClub(fromId);
    const normalizedSellOnPct = Math.round(Number(sellOnPct) * 10) / 10;
    if (!Number.isFinite(fee) || fee < 0 || !Number.isSafeInteger(wage) || wage < 0) return { ok: false, reason: 'Bonservis ve maaş geçerli, negatif olmayan tutarlar olmalı (maaş ₺B tam sayı).' };
    if (isFree && fee !== 0) return { ok: false, reason: 'Serbest oyuncu için kulüp bonservisi ödenmez.' };
    if (![2, 3, 4, 5].includes(years)) return { ok: false, reason: 'Sözleşme süresi 2–5 yıl arasında olmalı.' };
    if (!['rotasyon', 'ilk11', 'yildiz'].includes(status)) return { ok: false, reason: 'Oyuncu statüsü geçersiz.' };
    if (!Number.isFinite(normalizedSellOnPct) || normalizedSellOnPct < 0 || normalizedSellOnPct > 30) return { ok: false, reason: 'Satış payı %0–30 arasında olmalı.' };
    if (isFree && normalizedSellOnPct > 0) return { ok: false, reason: 'Serbest oyuncu için satış payı anlaşması yapılamaz.' };
    const priorClauses = normalizeSellOnClauses(s.sellOnClauses)[p.id] ?? [];
    // Dalga 3: serbest statü genişletildi — 'FA' (Bosman serbesti) pencere dışında da alınabilir
    if (!inWin && !isFree) return { ok: false, reason: 'Transfer penceresi kapalı — pencere dışında yalnız serbest oyuncu alınabilir.' };
    // Dalga 3: kiralık oyuncu kalıcı alınamaz
    if (onLoan(s.loans ?? [], p.id)) return { ok: false, reason: 'Oyuncu şu an kiralık; kiralık süresi bitmeden kalıcı transfer konuşulamaz.' };
    if (s.budget.tb < fee) return { ok: false, reason: `Transfer bütçesi yetersiz: ₺${s.budget.tb.toFixed(3)}M < ₺${fee.toFixed(3)}M.` };
    if (myLive.length >= 30 && !swapPlayerId) return { ok: false, reason: 'Kadro üst sınırı 30 — önce satış yapın (veya takasla yer açın).' };
    // v0.9.9 takas: verilecek oyuncu doğrulaması
    let swapP: Player | null = null;
    if (swapPlayerId) {
      const sp = myLive.find((player) => player.id === swapPlayerId);
      if (!sp) return { ok: false, reason: 'Takas oyuncusu kadronuzda değil.' };
      if (isFree) return { ok: false, reason: 'Serbest oyuncuyla takas olmaz — bedelsiz imzalanır.' };
      if (onLoan(s.loans ?? [], swapPlayerId)) return { ok: false, reason: 'Kiralık oyuncu takasa verilemez.' };
      swapP = sp;
    }
    // Kotayı takas sonrası kadroya göre denetle (yabancı oyuncu çıkıyorsa yeri açılır).
    const quotaSquad = swapP ? myLive.filter((x) => x.id !== swapP!.id) : myLive;
    const quotaChk = canAddForeign(quotaSquad, s.leagueOf[myId] ?? 'zirve', acquiredPlayer);
    if (!quotaChk.ok) return { ok: false, reason: quotaChk.reason };
    const maxWage = incomingWageAllowance(s, myLive, swapP?.wage ?? 0);
    if (wage > maxWage) return { ok: false, reason: `Maaş bütçesi aşılıyor: bu işlem için en fazla ₺${maxWage}B/ay kullanılabilir.` };
    // Any old clause belongs to the seller's completed resale, not the new
    // owner. AI club balances are not modelled; the cash paid by us is gross.
    const sellerSettlement = calculateSellOnSettlement(isFree ? 0 : fee, priorClauses);
    const entry: TransferLogEntry = {
      id: `tr-${p.id}-${s.career.day}`, day: s.career.day, seasonNo: s.seasonNo,
      playerName: acquiredPlayer.name, age: acquiredPlayer.age, group: acquiredPlayer.group,
      fromClubId: fromId, toClubId: myId, fee, kind: 'in',
      ...(sellerSettlement.totalPaid > 0 ? { sellOnPaid: sellerSettlement.totalPaid } : {}),
      ...(normalizedSellOnPct > 0 ? { sellOnPct: normalizedSellOnPct } : {}),
      ...(swapP ? { exchangePlayerName: swapP.name } : {}),
    };
    commitUpdate((cur) => {
      const patch = { ...cur.playerPatch };
      const currentSellOn = normalizeSellOnClauses(cur.sellOnClauses);
      delete currentSellOn[p.id];
      // The existing model values the outgoing swap as a zero-cash sale. Its
      // old next-sale obligations settle on that zero cash, not a later resale.
      if (swapP) delete currentSellOn[swapP.id];
      const sellOnClauses = normalizedSellOnPct > 0 && fromId && !isFreeClub(fromId)
        ? withSellOnClause(currentSellOn, p.id, { beneficiaryClubId: fromId, pct: normalizedSellOnPct, signedFee: fee, signedDay: cur.career.day })
        : currentSellOn;
      const clubContext = clearPlayerClubContext(cur, [p.id, ...(swapP ? [swapP.id] : [])]);
      patch[p.id] = { ...(patch[p.id] ?? {}), wage, clubId: myId, contractYears: years } as Partial<Player>;
      if (swapP && fromId) {
        // v0.9.9 takas: benim oyuncum satıcı kulübe gider
        patch[swapP.id] = { ...(cur.playerPatch[swapP.id] ?? {}), clubId: fromId } as Partial<Player>;
      }
      return {
        ...cur,
        ...clubContext,
        playerClub: { ...cur.playerClub, [p.id]: myId, ...(swapP && fromId ? { [swapP.id]: fromId } : {}) },
        playerPatch: patch,
        sellOnClauses,
        // Academy and migrated players already live in extraSquads; signing a
        // Bosman moves that existing record instead of creating a duplicate.
        extraPlayers: isFree && !currentPlayer
          ? [...cur.extraPlayers, { ...acquiredPlayer, clubId: myId, contractYears: years }] : cur.extraPlayers,
        budget: { ...cur.budget, tb: balanceM(cur.budget.tb - fee) },
        transferLog: [...(swapP && fromId ? [{ id: `sw-${swapP.id}-${cur.career.day}`, day: cur.career.day, seasonNo: cur.seasonNo, playerName: swapP.name, age: swapP.age, group: swapP.group, fromClubId: myId, toClubId: fromId, fee: 0, kind: 'out' as const }] : []), entry, ...cur.transferLog],
        transfers: [...cur.transfers, { id: p.id, name: acquiredPlayer.name, fee, wage, day: cur.career.day }],
        // Dalga 10 Pazarlık: statü + yıl; yıldız ise söz kaydı
        ...(status === 'yildiz' ? (() => {
          const playedLeague = cur.fixtures.filter((f) => f.played && f.comp === 'lig' && (f.homeId === cur.career.clubId || f.awayId === cur.career.clubId)).length;
          const apps = (cur.playerStats ?? {})[p.id]?.apps ?? 0;
          return { promises: { ...(clubContext.promises ?? cur.promises ?? {}), [p.id]: newPromise(cur.career.day, playedLeague, apps) } };
        })() : {}),
        inbox: [{ id: `ti-${p.id}`, kind: 'transfer', title: `Transfer: ${acquiredPlayer.name}`, body: `${acquiredPlayer.name}, ${fromId && clubByIdSafe(fromId) ? clubById(fromId).name + ' kulübünden' : 'serbest statüden'} ₺${fee.toFixed(3)}M bonservisle kadrona katıldı (${years} yıl). Statü: ${status === 'yildiz' ? '⭐ Yıldız (ilk 11 garantisi — 10 maçlık süre sözü kaydedildi)' : status === 'ilk11' ? 'İlk 11' : 'Rotasyon'}. Maaş: ₺${wage}B/ay.${swapP && fromId ? ` Takas: ${swapP.name} ${clubByIdSafe(fromId)?.name ?? fromId} kulübüne geçti.` : ''}${normalizedSellOnPct > 0 && fromId ? ` Sonraki satış gelirinin %${normalizedSellOnPct}’i ${clubByIdSafe(fromId)?.name ?? fromId} kulübüne ödenecek.` : ''}`, day: cur.career.day, read: false }, ...cur.inbox],
      };
    });
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [baseSquads, commitUpdate, saveNow]);

  // v0.9.9 — Avrupa Kliniği sevki (₺0,3M → 14 gün kısaltma, sakatlık başına 1 hakk)
  const clinicTreat = useCallback((playerId: string): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp adına tedavi yaptıramazsın.' };
    const p = playerOf(playerId);
    if (!p || (s.playerClub[playerId] ?? p.clubId) !== s.career.clubId) return { ok: false, reason: 'Oyuncu kadronuzda değil.' };
    if ((p.injuredDays ?? 0) <= 0 || !p.injury) return { ok: false, reason: 'Oyuncu sakat değil.' };
    if (p.injury.clinicUsed || clinicInFlightRef.current.has(playerId)) return { ok: false, reason: 'Bu sakatlıkta klinik hakkı zaten kullanıldı.' };
    if (s.budget.tb < CLINIC_COST_M) return { ok: false, reason: 'Kasa yetersiz — klinik sevki ₺0,3M gerektirir.' };
    clinicInFlightRef.current.add(playerId);
    const newDays = clinicRemainingDays(p.injuredDays);
    commitUpdate((cur) => ({
      ...cur,
      playerPatch: { ...cur.playerPatch, [playerId]: { ...(cur.playerPatch[playerId] ?? {}), injuredDays: newDays, injury: newDays > 0 ? { ...(cur.playerPatch[playerId]?.injury ?? p.injury!), daysRemaining: newDays, clinicUsed: true } : undefined } },
      ...(newDays === 0 && cur.riskPlayIds ? { riskPlayIds: cur.riskPlayIds.filter((id) => id !== playerId) } : {}),
      budget: { ...cur.budget, tb: balanceM(cur.budget.tb - CLINIC_COST_M) },
      inbox: [{ id: `clin-${playerId}-${cur.career.day}`, kind: 'kadro', title: `Avrupa Kliniği: ${p.name}`, body: `${p.name}, özel kliniğe sevk edildi — tedavi süresi 14 gün kısaldı (kalan ≈${newDays} gün). Maliyet kasadan karşılandı: ₺0,3M.`, day: cur.career.day, read: false }, ...cur.inbox],
    }));
    setTimeout(() => { clinicInFlightRef.current.delete(playerId); void saveNow(); }, 150);
    return { ok: true };
  }, [playerOf, saveNow]);

  // v0.9.9 — İğneyle oynatma: risk izni verilen sakat oyuncu bir maçlığına kadroya girer
  const setRiskPlay = useCallback((playerId: string, on: boolean) => {
    if (stateRef.current.career.jobSearch) return;
    if (on) {
      const p = playerOf(playerId);
      if (!p || p.clubId !== stateRef.current.career.clubId || p.injuredDays <= 0 || !p.injury?.canPlayWithRisk) return;
    }
    commitUpdate((cur) => {
      const cur0 = cur.riskPlayIds ?? [];
      const next = on ? [...new Set([...cur0, playerId])] : cur0.filter((x) => x !== playerId);
      return { ...cur, riskPlayIds: next };
    });
    setTimeout(() => { void saveNow(); }, 150);
  }, [playerOf, saveNow]);

  // v0.9.9 — İğne kumarı maç sonu çözümü: oynayan onaylılar %25 nüks (sakatlık 14-42g ekler)
  const applyRiskOutcome = useCallback((playedIds: string[]): string[] => {
    const outcome = resolveNeedleRisk(stateRef.current, playedIds, worldSeed, playerOf);
    stateRef.current = outcome.state; setSt(outcome.state);
    setTimeout(() => { void saveNow(); }, 200);
    return outcome.aggravated;
  }, [playerOf, saveNow, worldSeed]);

  // v0.9.9 — Ağabeylik (mentoring): 29+ kurt ≤21 gence atanır
  const setMentor = useCallback((youngId: string, seniorId: string | null): { ok: boolean; reason?: string } => {
    const y = playerOf(youngId);
    const s0 = stateRef.current;
    if (s0.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp kadrosunu yönetemezsin.' };
    if (!y || y.clubId !== s0.career.clubId) return { ok: false, reason: 'Genç oyuncu kulübünüzde değil.' };
    if (seniorId !== null) {
      const m = playerOf(seniorId);
      const s = stateRef.current;
      const mySq = squads[s.career.clubId] ?? [];
      if (!m || !mySq.some((x) => x.id === seniorId)) return { ok: false, reason: 'Ağabey adayının kadronuzda olması gerekir.' };
      if (m.age < 29) return { ok: false, reason: 'Ağabey en az 29 yaşında olmalı.' };
      if (y.age > 21) return { ok: false, reason: 'Mentorluk yalnızca 21 ve altı oyunculara atanır.' };
      if (seniorId === youngId) return { ok: false, reason: 'Oyuncu kendi kendine ağabey olamaz.' };
    }
    commitUpdate((cur) => ({ ...cur, playerPatch: { ...cur.playerPatch, [youngId]: { ...(cur.playerPatch[youngId] ?? {}), mentorId: seniorId } } }));
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [playerOf, squads, saveNow]);

  const respondOffer = useCallback((offerId: string, accept: boolean, counterFee?: number, options?: { tone?: TransferTone; previewCounter?: boolean }): IncomingOfferResponse => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp tekliflerini yönetemezsin.' };
    const offer = s.incomingOffers.find((item) => item.id === offerId);
    if (!offer || offer.state !== 'open') return { ok: false, reason: 'Bu teklif artık açık değil.' };
    if (options?.previewCounter && (accept || counterFee === undefined)) return { ok: false, reason: 'Karşı teklif bedeli gerekli.' };

    // An explicit refusal is always possible, including for a now-invalid player.
    if (!accept && counterFee === undefined) {
      const next: PersistedState = { ...s, incomingOffers: s.incomingOffers.map((item) => item.id === offerId ? { ...item, state: 'rejected' as const } : item) };
      stateRef.current = next; setSt(next);
      setTimeout(() => { void saveNow(); }, 150);
      return { ok: true, outcome: 'rejected' };
    }
    if (offer.expiresDay < s.career.day) return { ok: false, reason: 'Teklifin süresi doldu.' };
    if (!Number.isFinite(offer.fee) || offer.fee <= 0) return { ok: false, reason: 'Teklif bedeli geçersiz.' };
    if (onLoan(s.loans ?? [], offer.playerId)) return { ok: false, reason: 'Kiralık oyuncu satılamaz.' };
    const player = playerOf(offer.playerId);
    const currentClub = player ? s.playerClub[player.id] ?? player.clubId : null;
    if (!player || currentClub !== s.career.clubId || s.removedPlayers.includes(offer.playerId)) {
      return { ok: false, reason: 'Oyuncu artık kadronuzda değil.' };
    }
    const buyer = clubByIdSafe(offer.fromClubId);
    if (!buyer || buyer.id === s.career.clubId) return { ok: false, reason: 'Alıcı kulüp bulunamadı.' };

    const isCounter = !accept && counterFee !== undefined;
    let fee = offer.fee;
    if (isCounter) {
      if (!Number.isFinite(counterFee) || counterFee! < 0) return { ok: false, reason: 'Karşı teklif bedeli geçersiz.' };
      // Keep legacy callers' exact value for the acceptance boundary; the UI itself sends hundredths.
      fee = counterFee!;
      const result = evaluateIncomingCounter({ seed: s.career.seed, offer, fee, tone: options?.tone });
      if (!result.accepted) {
        const next: PersistedState = {
          ...s,
          incomingOffers: s.incomingOffers.map((item) => item.id === offerId ? { ...item, state: 'rejected' as const } : item),
          inbox: [{ id: `trn-${offerId}`, kind: 'transfer', title: 'Karşı teklif reddedildi', body: `${buyer.name}, ${player.name} için önerdiğin ₺${fee.toFixed(2)}M bedeli yüksek buldu ve masadan kalktı.`, day: s.career.day, read: false }, ...s.inbox],
        };
        stateRef.current = next; setSt(next);
        setTimeout(() => { void saveNow(); }, 150);
        return { ok: true, outcome: 'rejected', fee };
      }
      // The buyer agreed, but the manager has not yet authorized a sale.
      if (options?.previewCounter) return { ok: true, outcome: 'counter-accepted', fee };
    }

    const clauses = normalizeSellOnClauses(s.sellOnClauses);
    const settlement = calculateSellOnSettlement(fee, clauses[offer.playerId] ?? []);
    delete clauses[offer.playerId];
    const nextBudget = balanceM(s.budget.tb + settlement.retainedFee);
    const entry: TransferLogEntry = { id: `to-${offerId}${isCounter ? '-c' : ''}`, day: s.career.day, seasonNo: s.seasonNo,
      playerName: player.name, age: player.age, group: player.group, fromClubId: s.career.clubId, toClubId: buyer.id,
      fee, kind: 'out', sellOnPaid: settlement.totalPaid };
    const paidTo = settlement.payouts.map((row) => `${clubByIdSafe(row.clubId)?.short ?? row.clubId} ${formatTransferMoney(row.amount)}`).join(', ');
    const next: PersistedState = {
      ...s,
      ...clearPlayerClubContext(s, [offer.playerId]),
      // Other offers for a transferred player are no longer actionable.
      incomingOffers: s.incomingOffers.map((item) => item.id === offerId ? { ...item, state: 'accepted' as const, fee }
        : item.playerId === offer.playerId && item.state === 'open' ? { ...item, state: 'expired' as const } : item),
      playerClub: { ...s.playerClub, [offer.playerId]: buyer.id },
      budget: { ...s.budget, tb: nextBudget },
      sellOnClauses: clauses,
      transferLog: [entry, ...s.transferLog],
      transferListed: s.transferListed.filter((id) => id !== offer.playerId),
      inbox: [{ id: `ts-${offerId}`, kind: 'transfer', title: `Satış: ${player.name}`,
        body: `${player.name}, ${formatTransferMoney(fee)} brüt bedelle ${buyer.name} kulübüne satıldı.${settlement.totalPaid > 0 ? ` Önceki satış payı: ${formatTransferMoney(settlement.totalPaid)} (${paidTo}); bütçeye net ${formatTransferMoney(settlement.retainedFee)} eklendi.` : ''} Transfer bütçen ₺${nextBudget.toFixed(3)}M oldu.`,
        day: s.career.day, read: false }, ...s.inbox],
    };
    // Synchronous ref update prevents two clicks or another stale offer selling twice.
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true, outcome: 'accepted', fee, settlement, budgetAfter: nextBudget };
  }, [playerOf, saveNow]);

  const toggleTransferList = useCallback((playerId: string) => {
    commitUpdate((cur) => {
      if (cur.career.jobSearch) return cur;
      const listed = cur.transferListed.includes(playerId);
      const p = playerOf(playerId);
      return {
        ...cur,
        transferListed: listed ? cur.transferListed.filter((x) => x !== playerId) : [...cur.transferListed, playerId],
        inbox: listed ? cur.inbox : [{ id: `tl-${playerId}`, kind: 'transfer', title: 'Satış listesine eklendi', body: `${p?.name ?? 'Oyuncu'} satış listesine alındı — AI kulüpler pencere içinde teklifle gelebilir. Kadro ekranından geri alınabilir.`, day: cur.career.day, read: false }, ...cur.inbox.filter((message) => message.id !== `tl-${playerId}`)],
      };
    });
    scheduleSave();
  }, [playerOf, scheduleSave]);

  // Quote and signature share every eligibility, financial and player-response rule.
  // The quote is ephemeral; only the existing wage/contract fields are saved on signature.
  const quoteRenewal = useCallback((playerId: string, years: number, terms?: RenewalTerms): RenewalQuote => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken sözleşme görüşemezsin.' };
    // Resolve the whole roster from the ref: a purchase, sale, or renewal may
    // have happened earlier in this event before React rendered new squads.
    const world = resolveWorldSquads(baseSquads, s);
    const p = Object.values(world).flat().find((player) => player.id === playerId);
    if (!p || s.removedPlayers.includes(playerId)) return { ok: false, reason: 'Oyuncu bulunamadı.' };
    if (p.clubId !== s.career.clubId) return { ok: false, reason: 'Oyuncu kadronuzda değil.' };
    const myLive = world[s.career.clubId] ?? [];
    if (onLoan(s.loans ?? [], playerId)) return { ok: false, reason: 'Kiralık oyuncunun sözleşmesi kendi kulübüne aittir.' };
    if ((p.contractYears ?? 3) > 2) return { ok: false, reason: 'Sözleşme yenileme son 2 yılda açılır.' };
    if (!RENEWAL_YEARS.some((value) => value === years)) return { ok: false, reason: 'Süre 3, 4 veya 5 yıl olmalı.' };
    if (!Number.isFinite(p.wage) || p.wage < 0) return { ok: false, reason: 'Oyuncunun mevcut maaşı geçersiz.' };
    const offer = terms ?? { wage: renewalDemand(p.wage), tone: 'calm' as const };
    const maxWage = Math.max(1, Math.ceil(renewalDemand(p.wage) * 2));
    if (!Number.isSafeInteger(offer.wage) || offer.wage < 0 || offer.wage > maxWage || !['calm', 'witty', 'firm'].includes(offer.tone)) {
      return { ok: false, reason: 'Maaş veya görüşme üslubu geçersiz.' };
    }
    const byGen = [...myLive].sort((a, b) => b.ratings.gen - a.ratings.gen);
    const rank = byGen.findIndex((player) => player.id === playerId);
    const playedLeague = s.fixtures.filter((f) => f.played && f.comp === 'lig' && (f.homeId === s.career.clubId || f.awayId === s.career.clubId)).length;
    const apps = (s.playerStats ?? {})[playerId]?.apps ?? 0;
    if (grievanceLabel(minuteGrievance(rank < 0 ? 20 : rank, p.age, apps, playedLeague)) === 'kırgın' && !(s.promises ?? {})[playerId]) {
      return { ok: false, reason: `${p.name} kırgın: süre garantisi olmadan yeni sözleşme konuşmuyor. Profilinde "Süre Sözü Ver" (önümüzdeki 10 maçta ≥%55) ya da düzenli oynat.` };
    }
    const bonus = renewalBonus(p.wage); // ₺M, mevcut maaşın altı ayı
    if (s.budget.tb < bonus) return { ok: false, reason: `İmza bonusu için bütçe yetersiz (₺${bonus.toFixed(3)}M gerekli).` };
    const allowedWage = incomingWageAllowance(s, myLive, p.wage);
    if (offer.wage > allowedWage) return { ok: false, reason: `Maaş bütçesi aşılıyor: yenileme için en fazla ₺${allowedWage}B/ay kullanılabilir.` };
    const response = evaluateRenewalOffer({ currentWage: p.wage, offeredWage: offer.wage, tone: offer.tone, seed: s.career.seed, day: s.career.day, playerId });
    return { ok: true, accepted: response.accepted, demand: response.demand, wage: offer.wage, years, bonus, budgetAfter: balanceM(s.budget.tb - bonus) };
  }, [baseSquads]);

  const renewContract = useCallback((playerId: string, years: number, terms?: RenewalTerms): RenewalQuote => {
    const quote = quoteRenewal(playerId, years, terms);
    if (!quote.ok) return quote;
    if (!quote.accepted) return { ...quote, ok: false, reason: `Oyuncu en az ₺${quote.demand}B/ay bekliyor.` };
    const s = stateRef.current;
    const p = playerOf(playerId)!;
    const next: PersistedState = {
      ...s,
      playerPatch: { ...s.playerPatch, [playerId]: { ...(s.playerPatch[playerId] ?? {}), contractYears: years, wage: quote.wage! } },
      budget: { ...s.budget, tb: quote.budgetAfter! },
      inbox: [{ id: `rw-${playerId}-${s.career.day}`, kind: 'transfer', title: 'Sözleşme yenilendi', body: `${p.name} ile ${years} yıllık yeni sözleşme imzalandı. İmza bonusu: ₺${quote.bonus!.toFixed(3)}M. Yeni maaş ₺${quote.wage}B/ay.`, day: s.career.day, read: false }, ...s.inbox],
    };
    // A second click sees the newly extended contract before React renders again.
    stateRef.current = next; setSt(next);
    setTimeout(() => { void saveNow(); }, 100);
    return quote;
  }, [quoteRenewal, playerOf, saveNow]);

  // ── Dalga 3: Kiralık alma (AI kulübünden, pencere içinde, kapı ücreti yok, maaş yarı yarıya) ──
  const loanIn = useCallback((p: Player): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kiralama yapılamaz.' };
    const myId = s.career.clubId;
    const world = resolveWorldSquads(baseSquads, s);
    const player = Object.values(world).flat().find((item) => item.id === p.id);
    if (!player) return { ok: false, reason: 'Oyuncu artık piyasada değil.' };
    const fromId = player.clubId;
    if (!fromId || fromId === myId) return { ok: false, reason: 'Oyuncu zaten kadronuzda veya kulüpsüz — kiralık olamaz.' };
    if (fromId !== p.clubId || player.wage !== p.wage || player.contractYears !== p.contractYears) return { ok: false, reason: 'Oyuncunun kulübü veya sözleşmesi değişti; kiralık teklifini yeniden aç.' };
    if (isFreeClub(fromId)) return { ok: false, reason: 'Serbest oyuncu kiralık olmaz — direkt imzala.' };
    if (!inWindow(s.career.day)) return { ok: false, reason: 'Kiralık işlemi yalnız transfer penceresinde yapılır.' };
    if (onLoan(s.loans ?? [], p.id)) return { ok: false, reason: 'Oyuncu zaten kiralık (üst üste kiralık yok).' };
    if ((world[myId]?.length ?? 0) >= 30) return { ok: false, reason: 'Kadro üst sınırı 30.' };
    const q = canAddForeign(world[myId] ?? [], s.leagueOf[myId] ?? 'zirve', player);
    if (!q.ok) return { ok: false, reason: q.reason };
    const parent = clubByIdSafe(fromId);
    if (!parent || !clubAcceptsLoan(parent.strength, world[fromId]?.length ?? 0, player, false))
      return { ok: false, reason: `${parent?.name ?? 'Kulüp'} bu oyuncuyu kiralık vermiyor (ilk 11 önceliği veya kadro derinliği az).` };
    const wageShare = loanWage(player);
    const maxWage = incomingWageAllowance(s, world[myId] ?? []);
    if (wageShare > maxWage) return { ok: false, reason: `Maaş bütçesi aşılıyor: kiralık için en fazla ₺${maxWage}B/ay kullanılabilir.` };
    commitUpdate((cur) => ({
      ...cur,
      ...clearPlayerClubContext(cur, [p.id]),
      playerClub: { ...cur.playerClub, [p.id]: myId },
      playerPatch: { ...cur.playerPatch, [p.id]: { ...(cur.playerPatch[p.id] ?? {}), clubId: myId, wage: wageShare } },
      loans: [...(cur.loans ?? []), { playerId: p.id, fromClub: fromId, toClub: myId, seasonNo: cur.seasonNo, parentWage: player.wage }],
      inbox: [{ id: `ln-${p.id}-${cur.career.day}`, kind: 'transfer', title: `Kiralık: ${p.name}`, body: `${p.name}, ${parent.name} kulübünden sezon sonuna kadar kiralandı. Bonservis ₺0; kulübünün maaş payı ₺${wageShare}B/ay. ${LOAN_RETURN_TERMS}`, day: cur.career.day, read: false }, ...cur.inbox],
    }));
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [baseSquads, commitUpdate, saveNow]);

  // ── Dalga 3: Kiralık gönderme (kendi oyuncum → alt/aynı lig AI kulübü, deterministik hedef) ──
  const loanOut = useCallback((playerId: string): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kiralama yapılamaz.' };
    const myId = s.career.clubId;
    const world = resolveWorldSquads(baseSquads, s);
    const p = world[myId]?.find((player) => player.id === playerId);
    if (!p) return { ok: false, reason: 'Oyuncu kadronuzda değil.' };
    if (!inWindow(s.career.day)) return { ok: false, reason: 'Kiralık işlemi yalnız transfer penceresinde yapılır.' };
    if (onLoan(s.loans ?? [], playerId)) return { ok: false, reason: 'Oyuncu zaten kiralık.' };
    if ((world[myId]?.length ?? 0) <= 19) return { ok: false, reason: 'Kadro 19 oyuncunun altına düşemez.' };
    // hedef kulüp: aynı veya alt ligde, kadrosu yer olan ilk uygun kulüp (deterministik sıra: lig sırası + kulüp id)
    const ORDER: LeagueId[] = ['zirve', 'gecit', 'kok'];
    const myLeagueIx = ORDER.indexOf(s.leagueOf[myId] ?? 'zirve');
    const cands = CLUBS.filter((c) => c.id !== myId && ORDER.indexOf(s.leagueOf[c.id] ?? c.league) >= myLeagueIx)
      .sort((a, b) => a.id.localeCompare(b.id))
      .filter((c) => aiAcceptsInboundLoan(c.strength, world[c.id]?.length ?? 22, p));
    const target = cands[0];
    if (!target) return { ok: false, reason: 'Uygun kulüp bulunamadı (kadro dolu veya oyuncu profili uymuyor).' };
    commitUpdate((cur) => ({
      ...cur,
      ...clearPlayerClubContext(cur, [playerId]),
      playerClub: { ...cur.playerClub, [playerId]: target.id },
      playerPatch: { ...cur.playerPatch, [playerId]: { ...(cur.playerPatch[playerId] ?? {}), clubId: target.id } },
      loans: [...(cur.loans ?? []), { playerId, fromClub: myId, toClub: target.id, seasonNo: cur.seasonNo }],
      inbox: [{ id: `lo-${playerId}-${cur.career.day}`, kind: 'transfer', title: `Kiraya verildi: ${p.name}`, body: `${p.name}, sezon sonuna dek ${target.name} kulübüne kiralandı. ₺${p.wage}B/ay maaşı kiralayan kulüp karşılar. ${LOAN_RETURN_TERMS} Satış listesinden çıkarıldı.`, day: cur.career.day, read: false }, ...cur.inbox],
    }));
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [baseSquads, commitUpdate, saveNow]);

  // ── Dalga 6: Süre sözü ──
  const minuteState = useCallback((playerId: string, rank: number, age: number) => {
    const s = stateRef.current;
    const playedLeague = s.fixtures.filter((f) => f.played && f.comp === 'lig' && (f.homeId === s.career.clubId || f.awayId === s.career.clubId)).length;
    const apps = (s.playerStats ?? {})[playerId]?.apps ?? 0;
    const g = minuteGrievance(rank, age, apps, playedLeague);
    const pr = (s.promises ?? {})[playerId];
    const promise: 'active' | 'none' = pr && evalPromise(pr, playedLeague, apps) === 'active' ? 'active' : 'none';
    return { g, label: grievanceLabel(g), promise };
  }, []);

  const promiseMinutes = useCallback((playerId: string): { ok: boolean; reason?: string } => {
    const s = stateRef.current;
    if (s.career.jobSearch) return { ok: false, reason: 'İşsizken kulüp adına söz veremezsin.' };
    const p = playerOf(playerId);
    if (!p || (clubOfPlayer(playerId) ?? p.clubId) !== s.career.clubId) return { ok: false, reason: 'Oyuncu kadronuzda değil.' };
    if ((s.promises ?? {})[playerId]) return { ok: false, reason: 'Bu oyuncuya hâlihazırda aktif bir söz verilmiş — pencere kapanmadan yeni söz verilemez.' };
    const playedLeague = s.fixtures.filter((f) => f.played && f.comp === 'lig' && (f.homeId === s.career.clubId || f.awayId === s.career.clubId)).length;
    const apps = (s.playerStats ?? {})[playerId]?.apps ?? 0;
    const pr = newPromise(s.career.day, playedLeague, apps);
    commitUpdate((cur) => ({
      ...cur,
      promises: { ...(cur.promises ?? {}), [playerId]: pr },
      inbox: [{ id: `pm-v-${playerId}-${cur.career.day}`, kind: 'kadro', title: `Süre sözü: ${p.name}`, body: `${p.name}'e önümüzdeki ${pr.window} maçta en az %${Math.round(pr.share * 100)} kadro payı sözü verildi. Tutarsa güven + form yükselir; bozulursa oyuncu kırılır (form -6).`, day: cur.career.day, read: false }, ...cur.inbox],
    }));
    setTimeout(() => { void saveNow(); }, 150);
    return { ok: true };
  }, [playerOf, clubOfPlayer, saveNow]);

  const value: GameState & GameActions = {
    ...st,
    // Presentation and lineup pickers must agree with the engine boundary even
    // when opening an older save with stale injury approvals.
    riskPlayIds: st.riskPlayIds ? activeRiskPlayIds(st.riskPlayIds, mySquad) : st.riskPlayIds,
    myClub, myLeague, mySquad, squads, nextFixture, unread,
    effectiveStrength, boardBudgetRequest, careerOpportunities: careerOpportunityOptions, saveNow, saveError, snapshotForBackup, restoreBackup,
    advanceDay, buildDemoMatch, playLeagueMatch, saveLiveCheckpoint, discardLiveCheckpoint, updateTactic, setInbox, setCareer, updateMarketShortlist, recordManagerYellow, consumeManagerSuspension, setBudget, transferToWageBudget, startFacilityProject, requestBoardBudget, addSquadPlayer, clearSeasonFinale, cancelConflictingDomesticCup,
    setTrainingFocus, signAcademyCandidate, passAcademyCandidate, acceptJob, acceptCareerOpportunity,
    buyPlayer, clinicTreat, setRiskPlay, applyRiskOutcome, setMentor, respondOffer, toggleTransferList, playerOf, clubOfPlayer, quoteRenewal, renewContract,
    loanIn, loanOut, promiseMinutes, minuteState, resolveCultureIssue,
  };
  return <GameCtx.Provider value={value}>{children}</GameCtx.Provider>;
}

