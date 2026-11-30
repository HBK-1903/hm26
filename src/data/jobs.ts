// HM26 — Dalga 1 P0: Kovulma sonrası iş piyasası (saf fonksiyonlar, test edilebilir)
import { Club, LeagueId, type InboxMsg, type MatchArchiveEntry, type TableRow } from '../types';
import { mulberry32 } from './gen';

export interface JobOffer {
  club: Club;
  /** teklif cazibe özeti */
  tagline: string;
}

const LEAGUE_ORDER: LeagueId[] = ['zirve', 'gecit', 'kok'];

/**
 * Kovulan menajer için deterministik iş teklifleri.
 * Kural: aynı ya da bir alt ligde, krizdeki (düşük güç) kulüpler güven verir.
 * En fazla 3 teklif; hepsi birbirinden farklı ve kovulduğun kulüpten farklı.
 */
export function computeJobOffers(
  clubs: Club[],
  leagueOf: Record<string, LeagueId>,
  firedFromId: string,
  seasonSeed: number,
  firedDay: number,
): JobOffer[] {
  const curLeague = leagueOf[firedFromId] ?? 'zirve';
  const curIdx = LEAGUE_ORDER.indexOf(curLeague);
  const eligible = clubs.filter((c) => {
    if (c.id === firedFromId) return false;
    const li = LEAGUE_ORDER.indexOf(leagueOf[c.id] ?? c.league);
    return li >= curIdx; // aynı lig veya daha alt; yükselme/düşme dikkate alınır
  }).sort((a, b) => a.strength - b.strength); // en düşük güç önce

  const rng = mulberry32(seasonSeed * 7919 + firedDay * 37 + 5);
  const pool = eligible.slice(0, 8); // en kırılgan 8 kulüpten seç
  const picked = new Set<string>();
  const offers: JobOffer[] = [];
  const taglines = [
    'Yönetim sabırlı profilde teknik adam arıyor.',
    'Kriz içinden çıkacak karakterli bir hoca bekleniyor.',
    'Altyapıdan kopmak istemeyen yapıya liderlik fırsatı.',
    'Kısıtlı bütçede maksimum verim isteyen kurul',
  ];
  while (offers.length < 3 && pool.length > 0 && picked.size < pool.length) {
    const c = pool[Math.floor(rng() * pool.length)];
    if (picked.has(c.id)) continue;
    picked.add(c.id);
    offers.push({ club: c, tagline: taglines[Math.floor(rng() * taglines.length)] + ` Hedef: ${c.boardGoal}` });
  }
  return offers;
}

/** A local career-opportunity model, not a simulation of AI manager vacancies. */
export interface CareerOpportunity {
  club: Club;
  league: LeagueId;
  rank: number | null;
  matches: number;
  points: number | null;
}
export interface CareerOpportunityResult {
  offers: CareerOpportunity[];
  reason: string | null;
  upperLeagueUnlocked: boolean;
}

const sortedTable = (rows: readonly TableRow[]) => [...rows].sort((a, b) =>
  b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);

/** This versioned inbox ID is also evidence for the career timeline and cooldown. */
export const jobMoveMessageId = (season: number, day: number, clubId: string) => `job-v1:${season}:${day}:${clubId}`;
export function parseJobMoveMessage(message: Pick<InboxMsg, 'id' | 'day'>): { seasonNo: number; day: number; clubId: string } | null {
  const match = /^job-v1:(\d+):(\d+):([^:]+)$/.exec(message.id);
  if (!match) return null;
  const seasonNo = Number(match[1]), day = Number(match[2]);
  if (!Number.isSafeInteger(seasonNo) || seasonNo < 1 || !Number.isSafeInteger(day) || day < 1 || day !== message.day) return null;
  return { seasonNo, day, clubId: match[3] };
}

export function careerOpportunities(input: {
  clubs: readonly Club[]; leagueOf: Record<string, LeagueId>; table: Record<LeagueId, TableRow[]>;
  currentClubId: string; confidence: number; seasonNo: number; day: number; inbox: readonly InboxMsg[];
  reports?: readonly MatchArchiveEntry[]; cooldownDays?: number;
}): CareerOpportunityResult {
  const currentClub = input.clubs.find((club) => club.id === input.currentClubId);
  if (!currentClub) return { offers: [], reason: 'Mevcut kulüp bulunamadı.', upperLeagueUnlocked: false };
  const league = input.leagueOf[currentClub.id] ?? currentClub.league;
  const currentRows = sortedTable(input.table[league] ?? []);
  const currentIndex = currentRows.findIndex((row) => row.clubId === currentClub.id);
  const currentRow = currentRows[currentIndex];
  const rank = currentIndex >= 0 && (currentRow?.p ?? 0) > 0 ? currentIndex + 1 : null;
  // Club table includes matches before the appointment; only archived matches
  // actually managed by the user in the current tenure count as experience.
  const arrivals = input.inbox.map(parseJobMoveMessage).filter((move) => move && move.seasonNo === input.seasonNo && move.clubId === currentClub.id && move.day <= input.day);
  const appointmentDay = Math.max(0, ...arrivals.map((move) => move!.day));
  const managedMatches = new Set((input.reports ?? []).filter((report) => report.seasonNo === input.seasonNo && report.comp === 'lig'
    && report.day >= appointmentDay && report.day <= input.day && (report.homeId === currentClub.id || report.awayId === currentClub.id)).map((report) => report.id || `${report.day}:${report.homeId}:${report.awayId}`)).size;
  const upperLeagueUnlocked = managedMatches >= 5 && rank !== null && rank <= 4 && input.confidence >= 70;
  if (managedMatches < 4) return { offers: [], reason: `Kariyer fırsatları için bu kulüpte kaydedilmiş en az 4 lig maçın gerekir (${managedMatches}/4).`, upperLeagueUnlocked };
  const lastMove = Math.max(0, ...input.inbox.flatMap((message) => {
    const move = parseJobMoveMessage(message);
    return move && move.seasonNo === input.seasonNo && move.day <= input.day && input.clubs.some((club) => club.id === move.clubId) ? [move.day] : [];
  }));
  const savedCooldown = Number.isSafeInteger(input.cooldownDays) ? Math.max(0, Math.min(30, input.cooldownDays!)) : 0;
  const cooldown = Math.max(savedCooldown, lastMove ? lastMove + 30 - input.day : 0);
  if (cooldown > 0) return { offers: [], reason: `Son kulüp değişiminden sonra ${cooldown} gün beklemelisin.`, upperLeagueUnlocked };
  const currentLeagueIndex = LEAGUE_ORDER.indexOf(league);
  const minLeague = Math.max(0, currentLeagueIndex - (upperLeagueUnlocked ? 1 : 0));
  const rowsByLeague = Object.fromEntries(LEAGUE_ORDER.map((id) => [id, sortedTable(input.table[id] ?? [])])) as Record<LeagueId, TableRow[]>;
  const offers = input.clubs.flatMap((club): CareerOpportunity[] => {
    if (club.id === currentClub.id || club.isInternational) return [];
    const candidateLeague = input.leagueOf[club.id] ?? club.league;
    if (LEAGUE_ORDER.indexOf(candidateLeague) < minLeague) return [];
    const rows = rowsByLeague[candidateLeague];
    const index = rows.findIndex((row) => row.clubId === club.id);
    const row = rows[index];
    return [{ club, league: candidateLeague, rank: row && row.p > 0 ? index + 1 : null, matches: row?.p ?? 0, points: row && row.p > 0 ? row.pts : null }];
  }).sort((a, b) =>
    Math.abs(LEAGUE_ORDER.indexOf(a.league) - currentLeagueIndex) - Math.abs(LEAGUE_ORDER.indexOf(b.league) - currentLeagueIndex)
    || (b.rank ?? 0) - (a.rank ?? 0) || a.club.strength - b.club.strength || a.club.id.localeCompare(b.club.id));
  const upper = upperLeagueUnlocked ? offers.find((offer) => LEAGUE_ORDER.indexOf(offer.league) === currentLeagueIndex - 1) : undefined;
  const selected = (upper ? [upper, ...offers.filter((offer) => offer.club.id !== upper.club.id)] : offers).slice(0, 3);
  return { offers: selected, reason: selected.length ? null : 'Uygun kulüp bulunamadı.', upperLeagueUnlocked };
}

/** Ültimatom değerlendirmesi: 3 maç bitti mi, başarı var mı? */
export function evaluateUltimatum(left: number, got: number, need: number): 'active' | 'saved' | 'fired' {
  if (left > 0) return 'active';
  return got >= need ? 'saved' : 'fired';
}
