import type { DemoMatchEvent } from '../store/game';
import { eventTeamSide, isConfirmedGoal, isRedCard, isYellowCard, type MatchSide } from './matchPresentation';

// These are short, fictional touchline utterances about already displayed
// events. They are not attributed to a specific real/saved player, voiced, or
// saved as match facts. Avoid guessing anything beyond the cue and score.
const TOUCHLINE_LINES = {
  ownGoal: ['İşte bu, devam!', 'Güzel, oyunda kalalım!', 'Haydi, aynı ciddiyetle!', 'Tebrikler, devam ediyoruz!', 'Güzel iş, birlikte devam!', 'Harika, odaklanalım!'],
  ownEqual: ['Beraberliği yakaladık!', 'Eşitledik, devam!', 'Skora döndük, haydi!', 'Eşitlik geldi, bırakmayalım!', 'Berabereyiz, devam edelim!'],
  ownAhead: ['Öndeyiz, odaklanalım!', 'Üstünlük bizde, devam!', 'Öndeyiz, dikkatli olalım!', 'Güzel, öndeyiz!', 'Skor bizde, oyunda kalalım!'],
  ownReduce: ['Farkı azalttık, devam!', 'Bir adım daha attık!', 'Fark kapandı biraz, haydi!', 'Geri dönüş için devam!', 'Bu golle yaklaştık!'],
  rivalGoal: ['Başımızı kaldırıyoruz!', 'Hemen toparlanalım!', 'Daha bitmedi, devam!', 'Birlikte kalalım!', 'Haydi, oyuna dönelim!', 'Sakin, yeniden başlayalım!'],
  rivalEqual: ['Skor eşitlendi, devam!', 'Berabereyiz, toparlanalım!', 'Eşitlik var, odaklanalım!', 'Haydi, yeniden oyuna!'],
  rivalBehind: ['Gerideyiz, toparlanalım!', 'Henüz bitmedi, devam!', 'Başımızı kaldırıyoruz!', 'Birlikte oyuna dönelim!'],
  rivalReduce: ['Hâlâ öndeyiz, dikkat!', 'Öndeyiz, odaklanalım!', 'Haydi, oyundan kopmayalım!', 'Üstünlük bizde, devam!'],
  ownSave: ['Aferin, devam!', 'Güzel kurtarış!', 'İyi iş, odaklanalım!', 'Harika, oyundayız!', 'Kurtarış geldi, haydi!', 'Aynen böyle, devam!'],
  rivalSave: ['Yeniden deneyelim!', 'Devam, bir fırsat daha!', 'Başka şanslar arayalım!', 'Haydi, oyundan kopmayalım!', 'Bir daha deneyelim!', 'Devam çocuklar!'],
  ownMiss: ['Devam, yeniden deneyelim!', 'Başımızı kaldırıp devam!', 'Bir sonraki fırsata bakalım!', 'Haydi, sıradaki pozisyon!', 'Denemeye devam!'],
  rivalMiss: ['Dikkatli olalım!', 'Oyuna odaklanalım!', 'Haydi, birlikte kalalım!', 'Devam, konsantrasyon!', 'Sakin, oyundayız!'],
  ownYellow: ['Sakin kalalım!', 'Daha dikkatli, haydi!', 'Kartı unutmayalım!', 'Konsantrasyonu koruyalım!', 'Sakin, oyuna dönelim!'],
  ownRed: ['Birlikte kalalım!', 'Herkes oyuna odaklansın!', 'Toparlanalım, devam!', 'Başımızı kaldırıyoruz!', 'Şimdi birlikte hareket!'],
  rivalCard: ['Oyuna odaklanalım!', 'Sakin kalıp devam!', 'Haydi, konsantrasyon!', 'Pozisyona dönelim!', 'Dikkatimizi kaybetmeyelim!'],
  disallowed: ['Karar verildi, devam!', 'Oyuna odaklanalım!', 'Kararı gördük, devam!', 'Haydi, sıradaki pozisyon!'],
  substitution: ['Haydi, kolay gelsin!', 'Oyuna odaklanalım!', 'Haydi, birlikte devam!', 'Başarılar, devam!'],
  injury: ['Geçmiş olsun!', 'Umarım iyidir.', 'Geçmiş olsun, dikkat!', 'Önce sağlık!'],
} as const;

/** A score may be supplied only after the goal is actually visible. */
export function writtenTouchlineReaction(
  event: DemoMatchEvent | undefined, mySide: MatchSide, homeId: string, awayId: string,
  seed: number, visibleScore?: Readonly<{ home: number; away: number }>,
): string | null {
  if (!event) return null;
  let category: keyof typeof TOUCHLINE_LINES | null = null;
  const side = eventTeamSide(event, homeId, awayId);
  if (event.kind === 'goal') {
    if (!isConfirmedGoal(event) || !side) return null;
    const own = side === mySide;
    category = own ? 'ownGoal' : 'rivalGoal';
    if (visibleScore && Number.isSafeInteger(visibleScore.home) && visibleScore.home >= 0
        && Number.isSafeInteger(visibleScore.away) && visibleScore.away >= 0 && visibleScore[side] > 0) {
      const ours = visibleScore[mySide], theirs = visibleScore[mySide === 'home' ? 'away' : 'home'];
      category = own ? ours === theirs ? 'ownEqual' : ours > theirs ? 'ownAhead' : 'ownReduce'
        : ours === theirs ? 'rivalEqual' : ours > theirs ? 'rivalReduce' : 'rivalBehind';
    }
  } else if (event.kind === 'save' && side) {
    category = side === mySide ? 'ownSave' : 'rivalSave';
  } else if (event.kind === 'chance' && (event.side === 'home' || event.side === 'away')
      && event.anim?.outcome === 'miss' && (event.text.includes('kaleyi bulmadı') || event.text.includes('direğe çarptı'))) {
    category = event.side === mySide ? 'ownMiss' : 'rivalMiss';
  } else if (event.kind === 'card' && side && (isRedCard(event) || isYellowCard(event))) {
    category = side !== mySide ? 'rivalCard' : isRedCard(event) ? 'ownRed' : 'ownYellow';
  } else if (event.kind === 'var' && /gol/i.test(event.text) && /iptal/i.test(event.text)) {
    // An overturned goal never receives a goal or celebratory reaction.
    category = 'disallowed';
  } else if (event.kind === 'sub' && event.side === mySide && event.text.includes('≠')) {
    category = 'substitution';
  } else if (event.kind === 'injury' && event.anim?.eventType === 'injury' && event.playerId) {
    category = 'injury';
  }
  if (!category) return null;
  const bank = TOUCHLINE_LINES[category];
  const identity = JSON.stringify([seed, category, event.minute, event.side, event.playerId, event.scorerId, event.anim?.actors, event.path]);
  let hash = 2166136261;
  for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
  return bank[(hash >>> 0) % bank.length];
}

export interface LiveReaction {
  event: DemoMatchEvent;
  /** Team that scored, saved, or was carded; null when the saved data does not establish it. */
  eventSide: MatchSide | null;
  mood: 'celebrate' | 'concern' | 'tense' | 'neutral';
  title: string;
}

export function liveReactionForEvent(event: DemoMatchEvent, mySide: MatchSide, homeId: string, awayId: string): LiveReaction | null {
  if (event.kind !== 'goal' && event.kind !== 'save' && event.kind !== 'card') return null;
  if (event.kind === 'goal' && !isConfirmedGoal(event)) return null;
  const eventSide = eventTeamSide(event, homeId, awayId);
  const who = eventSide === null ? 'TAKIM BİLİNMİYOR' : eventSide === mySide ? 'TAKIMIMIZ' : 'RAKİP';
  const name = event.kind === 'goal' ? 'GOL' : event.kind === 'save' ? 'KURTARIŞ' : isRedCard(event) ? 'KIRMIZI KART' : 'KART';
  const mood = eventSide === null ? 'neutral' : event.kind === 'card' ? 'tense' : eventSide === mySide ? 'celebrate' : 'concern';
  return { event, eventSide, mood, title: `${name} · ${who}` };
}

/** Recent real reactions, newest first. Several events in one step are retained. */
export function recentLiveReactions(events: readonly DemoMatchEvent[], mySide: MatchSide, homeId: string, awayId: string, limit = 4): LiveReaction[] {
  const reactions: LiveReaction[] = [];
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  for (let index = events.length - 1; index >= 0 && reactions.length < max; index--) {
    const reaction = liveReactionForEvent(events[index], mySide, homeId, awayId);
    if (reaction) reactions.push(reaction);
  }
  return reactions;
}

/** A simulation step can contain multiple events; never rely on its last line. */
export function reactionFromBatch(events: readonly DemoMatchEvent[], mySide: MatchSide, homeId: string, awayId: string): LiveReaction | null {
  return recentLiveReactions(events, mySide, homeId, awayId, 1)[0] ?? null;
}
