// A narrowly scoped, user-confirmed repair for old duplicate semifinal draws.
// The existing inbox message body holds the original JSON, so no save field or
// version is added and the historical competition survives the season reset.
import type { Cup, CupRound } from './calendar';
import type { InboxMsg } from '../types';

const ARCHIVE_SEPARATOR = '\n\n[HM26_MIRAS_KUPASI_ARSIVI_V1]\n';
const cancellationId = (seasonNo: number) => `miras-cup-cancelled-${seasonNo}`;

/** Only the irreconcilable, fully recorded semifinal case may be cancelled. */
export function hasConflictingCupSemifinals(cup: Cup, day: number): boolean {
  if (cup.champion || !cup.rounds.length || cup.rounds.some((round) => round.name === 'Final')) return false;
  if (!cup.fixtures.length || cup.fixtures.some((fixture) => !fixture.played)) return false;
  const complete = (round: CupRound) => round.ties.length > 0 && round.ties.every((tie) =>
    !!tie.winner && (tie.winner === tie.homeId || tie.winner === tie.awayId));
  const semifinal = cup.rounds[cup.rounds.length - 1];
  return semifinal.name === 'Yarı Final' && semifinal.day <= day && semifinal.ties.length === 2
    && cup.rounds.every(complete) && !!semifinal.ties[0].winner
    && semifinal.ties[0].winner === semifinal.ties[1].winner;
}

export function cupCancellationMessageId(seasonNo: number): string {
  return cancellationId(seasonNo);
}

/** Store the whole original cup, including any extra legacy data, losslessly. */
export function makeCupCancellationMessage(cup: Cup, seasonNo: number, day: number, season: string): InboxMsg {
  const text = `${season} Miras Kupası, aynı kulübün iki yarı finali kazanması nedeniyle senin onayınla iptal edildi. Şampiyon veya finalist belirlenmedi, kupa verilmedi. Kıta kupası yerleri lig sıralarından doldurulur. Kaydedilmiş kura, skor ve günler bu iletinin arşivinde korunur.`;
  return { id: cancellationId(seasonNo), kind: 'lig', title: `${season} Miras Kupası iptal edildi`,
    body: `${text}${ARCHIVE_SEPARATOR}${JSON.stringify(cup)}`, day, read: false };
}

/** Parse only our own messages; never interpret unrelated inbox text as state. */
export function readCupCancellation(message: Pick<InboxMsg, 'id' | 'body'>): { text: string; cup: Cup } | null {
  if (!/^miras-cup-cancelled-[1-9]\d*$/.test(message.id)) return null;
  const separator = message.body.indexOf(ARCHIVE_SEPARATOR);
  if (separator < 0) return null;
  try {
    const cup: unknown = JSON.parse(message.body.slice(separator + ARCHIVE_SEPARATOR.length));
    if (!cup || typeof cup !== 'object' || Array.isArray(cup)) return null;
    const record = cup as Record<string, unknown>;
    if (!record.groups || typeof record.groups !== 'object' || Array.isArray(record.groups)
      || !Array.isArray(record.fixtures) || !Array.isArray(record.rounds)) return null;
    const validMatch = (item: any) => item && typeof item === 'object' && typeof item.homeId === 'string' && typeof item.awayId === 'string';
    if (!record.fixtures.every((fixture: any) => validMatch(fixture) && Number.isFinite(fixture.day))
      || !record.rounds.every((round: any) => round && typeof round.name === 'string' && Number.isFinite(round.day)
        && Array.isArray(round.ties) && round.ties.every(validMatch))) return null;
    return { text: message.body.slice(0, separator), cup: cup as Cup };
  } catch { return null; }
}

/** A marker counts only for this season and exactly the cup the user confirmed. */
export function hasConfirmedCupCancellation(cup: Cup, inbox: InboxMsg[], seasonNo: number, day: number): boolean {
  if (!hasConflictingCupSemifinals(cup, day)) return false;
  const message = inbox.find((item) => item.id === cancellationId(seasonNo));
  const archive = message ? readCupCancellation(message) : null;
  return !!archive && JSON.stringify(archive.cup) === JSON.stringify(cup);
}
