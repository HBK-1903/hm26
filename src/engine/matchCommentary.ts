// Written broadcast lines are a presentation of recorded facts, never a new
// simulation event. They consume no match RNG and add nothing to a save.
import type { DemoMatchEvent } from '../store/game';
import type { BackpassCompletedEvent, CoreMatchEvent, GoalConfirmedEvent, PressRecoveryEvent, ShotAttemptEvent } from './core/types';
import { isConfirmedGoal, isRedCard, isYellowCard } from './matchPresentation';
import { projectShotPresentations, type ShotPresentationEvidence } from './shotPresentation';

export interface MatchCommentaryEvidence extends ShotPresentationEvidence {
  /** The match seed is used only to choose a stable written phrase. */
  seed?: number;
}

type NameLine = (name: string) => string;
const GOAL: readonly NameLine[] = [
  (name) => `GOL! ${name} ağları buldu.`,
  (name) => `GOL! ${name} takımına golü getirdi.`,
  (name) => `GOL! ${name} sahneye çıktı.`,
  (name) => `GOL! ${name} topu ağlara gönderdi.`,
  (name) => `GOL! ${name} skoru değiştirdi.`,
  (name) => `GOL! ${name} fileleri havalandırdı.`,
  (name) => `GOL! ${name} adını golcüler arasına yazdırdı.`,
  (name) => `GOL! Tabelayı değiştiren isim ${name}.`,
  (name) => `GOL! ${name} adına bir gol yazılıyor.`,
  (name) => `GOL! ${name} topu kaleye gönderdi ve golü buldu.`,
  (name) => `GOL! Ağları sarsan oyuncu ${name}.`,
  (name) => `GOL! ${name} takımının skoruna katkı yaptı.`,
];
const PENALTY_GOAL: readonly NameLine[] = [
  (name) => `GOL! ${name} penaltıyı gole çevirdi.`,
  (name) => `GOL! Penaltıda ${name} golü buldu.`,
  (name) => `GOL! ${name} beyaz noktadan ağları sarstı.`,
  (name) => `GOL! ${name} penaltı vuruşuyla skoru değiştirdi.`,
  (name) => `GOL! Penaltıyı kullanan ${name} takımına golü getirdi.`,
];
const FREE_KICK_GOAL: readonly NameLine[] = [
  (name) => `GOL! ${name} serbest vuruşu gole çevirdi.`,
  (name) => `GOL! Serbest vuruşta ${name} ağları buldu.`,
  (name) => `GOL! ${name} serbest vuruştan skoru değiştirdi.`,
  (name) => `GOL! Serbest vuruş golünü ${name} kaydetti.`,
];
const CORNER_GOAL: readonly NameLine[] = [
  (name) => `GOL! Kornerden gelen golün sahibi ${name}.`,
  (name) => `GOL! ${name} korner sonrasında ağları buldu.`,
  (name) => `GOL! Kornerde ${name} skoru değiştirdi.`,
  (name) => `GOL! ${name} korner pozisyonunu golle tamamladı.`,
];

const SCORE_LINES = {
  first: [
    'Maçın ilk golü geldi.', 'Bu golle maçın kilidi açıldı.', 'İlk gol tabelaya yazıldı.',
    'Karşılaşmanın ilk golünü izledik.', 'Skor perdesi açıldı.', 'İlk kez ağlar sarsıldı.',
  ],
  equal: [
    'Skora denge geldi.', 'Takım beraberliği yakaladı.', 'Artık skor eşit.',
    'Bu golle eşitlik sağlandı.', 'Tabelada yeniden beraberlik var.', 'Aradaki fark kapandı.',
  ],
  lead: [
    'Takımı öne geçti.', 'Üstünlük golü atan tarafa geçti.', 'Takımı şimdi önde.',
    'Beraberlik bozuldu; golü atan takım önde.', 'Tabelada üstünlük golü atan takımda.', 'Öne geçiren gol geldi.',
  ],
  reduce: [
    'Takımı aradaki farkı azalttı.', 'Bu golle fark biraz olsun kapandı.', 'Golü atan takım skora yaklaştı.',
    'Aradaki fark azaldı.', 'Takımı geri dönüş için bir adım attı.', 'Tabeladaki fark küçüldü.',
  ],
  extend: [
    'Takımı farkı artırdı.', 'Önde olan takım bir gol daha buldu.', 'Tabeladaki fark açıldı.',
    'Takımı üstünlüğünü genişletti.', 'Golü atan takım farkı büyüttü.', 'Öndeki takım skor avantajını artırdı.',
  ],
  lateEqual: [
    'Son bölümde skora denge geldi.', 'Maçın son bölümünde beraberlik sağlandı.',
    'Son dakikalara girilirken eşitlik geldi.', 'Geç gelen golle skor eşitlendi.',
  ],
  lateLead: [
    'Maçın son bölümünde öne geçtiler.', 'Geç gelen gol üstünlüğü getirdi.',
    'Son bölümde tabeladaki denge bozuldu.', 'Son dakikalara girilirken öne geçtiler.',
  ],
  lateFirst: [
    'Maçın ilk golü son bölümde geldi.', 'Geç gelen bu golle skor perdesi açıldı.',
    'Son dakikalara girilirken ilk gol geldi.', 'Maçın kilidi son bölümde açıldı.',
  ],
  lateReduce: [
    'Son bölümde farkı azalttılar.', 'Geç gelen golle aradaki fark küçüldü.',
    'Son dakikalara girilirken skora yaklaştılar.', 'Maçın son bölümünde fark azaldı.',
  ],
  lateExtend: [
    'Son bölümde farkı artırdılar.', 'Geç gelen gol üstünlüklerini genişletti.',
    'Son dakikalara girilirken fark açıldı.', 'Öndeki takım son bölümde bir gol daha buldu.',
  ],
} as const;

const COMMENTARY = {
  save: [
    'Kaleden gol sesi çıkmadı.', 'Bu vuruşta gole izin yok.', 'Şutun karşılığında kurtarış var.',
    'Gol girişimi kurtarışla karşılandı.', 'Kurtarış geldi, skor değişmedi.', 'Vuruş kurtarıldı.',
    'Şut ağlara gitmedi.', 'Kurtarışla gol fırsatı değerlendirilmedi.',
  ],
  woodwork: [
    'Direk gole izin vermedi.', 'Bu kez direk gole engel oldu.', 'Çerçeveye takılan bir vuruş.',
    'Top ağlarla değil, direkle buluştu.', 'Direğe çarpan bir deneme.', 'Direk golü önledi.',
    'Bu denemede top direğe çarptı.', 'Top direğe takıldı.',
  ],
  offTarget: [
    'Bu denemede gol yok.', 'Vuruş sonuç vermedi.', 'Skor değişmiyor.',
    'Şutun sonucunda gol gelmedi.', 'Gol arayışı bu vuruşta karşılık bulmadı.', 'Tabelayı değiştirmeyen bir deneme.',
    'Şut ağlara gitmedi.', 'Bu fırsatta skor değişmedi.',
  ],
  yellow: [
    'Oyuncu artık sarı kartla oynuyor.', 'Hakemin uyarısı kartla geldi.', 'Maçın kalanında kartını da hesaba katması gerekecek.',
    'Bu karar oyuncunun hanesine yazıldı.', 'Hakem oyuncuyu kartla uyardı.', 'Oyuncu sarı kart gördü.',
    'Sarı kartlı oyuncu oyuna devam ediyor.', 'Hakemin gösterdiği kart sarı.',
  ],
  red: [
    'Takım sahada bir kişi eksildi.', 'Bu kararın ardından takım bir oyuncusunu kaybetti.',
    'Sahadaki oyuncu sayısı bir azaldı.', 'Kırmızı kart takımın oyun düzenini etkileyecek.',
    'Takımı maça bir oyuncusu eksik devam edecek.', 'Oyuncu artık bu maçta devam edemeyecek.',
    'Kart gören oyuncu sahadan ayrılıyor.', 'Hakemin kararıyla takım bir oyuncusunu kaybetti.',
  ],
  disallowed: [
    'Bu pozisyonda skor değişmiyor.', 'Gol geçerli sayılmadı.', 'Tabelaya gol yazılmayacak.',
    'Kararın ardından gol geçersiz.', 'Karar sonrası skor aynı kaldı.', 'Bu pozisyon gol olarak kaydedilmedi.',
  ],
  substitution: [
    'Teknik ekip değişiklik hakkını kullandı.', 'Sahadaki oyunculardan biri değişti.',
    'Takım oyuncu değişikliğini tamamladı.', 'Saha kenarından değişiklik geldi.',
    'Oyuncu değişikliği yapıldı.', 'Teknik ekip kadroda değişikliğe gitti.',
  ],
  injury: [
    'Sakatlık oyundaki düzeni etkiliyor.', 'Oyuncu şu anda devam edemiyor.',
    'Sakatlık sonrası takımın düzeni değişiyor.', 'Oyuncunun sakatlığı oyuna ara vermesine yol açtı.',
    'Sahadaki sakatlık takım için önemli bir gelişme.', 'Sakatlanan oyuncu şu anda oyunda kalamıyor.',
  ],
} as const;

type ScoreLine = (home: number, away: number) => string;
const WHISTLE_LINES = {
  halfDraw: [
    (h, a) => `İlk yarı sona erdi. Devre skoru ${h}-${a}; taraflar eşit.`,
    (h, a) => `Devre arası: ilk 45 dakika ${h}-${a} eşitlikle tamamlandı.`,
    (h, a) => `İlk yarının düdüğü çaldı; devreye ${h}-${a} beraberlikle giriliyor.`,
    (h, a) => `İlk yarı geride kaldı. Tabelada ${h}-${a} eşitlik var.`,
  ],
  halfHome: [
    (h, a) => `İlk yarı sona erdi. Ev sahibi devreye ${h}-${a} önde giriyor.`,
    (h, a) => `Devre arası: ev sahibi ilk 45 dakikayı ${h}-${a} üstün bitirdi.`,
    (h, a) => `İlk yarının düdüğü çaldı; skor ${h}-${a}, ev sahibi önde.`,
    (h, a) => `İlk yarı geride kaldı. Ev sahibi ${h}-${a} üstün.`,
  ],
  halfAway: [
    (h, a) => `İlk yarı sona erdi. Deplasman takımı devreye ${h}-${a} önde giriyor.`,
    (h, a) => `Devre arası: deplasman takımı ilk 45 dakikayı ${h}-${a} üstün bitirdi.`,
    (h, a) => `İlk yarının düdüğü çaldı; skor ${h}-${a}, deplasman takımı önde.`,
    (h, a) => `İlk yarı geride kaldı. Deplasman takımı ${h}-${a} üstün.`,
  ],
  fullDraw: [
    (h, a) => `Son düdük! Doksan dakika ${h}-${a} eşitlikle tamamlandı.`,
    (h, a) => `Maçın son düdüğü çaldı; skor ${h}-${a}. Taraflar eşit.`,
    (h, a) => `Karşılaşma tamamlandı. Tabelada ${h}-${a} beraberlik var.`,
    (h, a) => `Son düdükle skor ${h}-${a}; karşılaşma eşitlikle tamamlandı.`,
  ],
  fullHome: [
    (h, a) => `Son düdük! Ev sahibi doksan dakikayı ${h}-${a} önde tamamladı.`,
    (h, a) => `Maç sona erdi; ev sahibi ${h}-${a} üstünlükle bitirdi.`,
    (h, a) => `Karşılaşma tamamlandı. Tabelada ${h}-${a}, ev sahibi önde.`,
    (h, a) => `Son düdük çaldı; ev sahibi ${h}-${a} üstün.`,
  ],
  fullAway: [
    (h, a) => `Son düdük! Deplasman takımı doksan dakikayı ${h}-${a} önde tamamladı.`,
    (h, a) => `Maç sona erdi; deplasman takımı ${h}-${a} üstünlükle bitirdi.`,
    (h, a) => `Karşılaşma tamamlandı. Tabelada ${h}-${a}, deplasman takımı önde.`,
    (h, a) => `Son düdük çaldı; deplasman takımı ${h}-${a} üstün.`,
  ],
} satisfies Record<string, readonly ScoreLine[]>;

type PairLine = (first: string, second: string) => string;
const PRESS: readonly PairLine[] = [
  (winner, opponent) => `${winner}, ${opponent} karşısında presle topu kazandı.`,
  (winner, opponent) => `${winner} pres yaptı; ${opponent} karşısında topu kazandı.`,
  (winner, opponent) => `${opponent} ile mücadelede presin karşılığını ${winner} aldı.`,
  (winner, opponent) => `${winner} rakibi ${opponent} karşısında presle topu aldı.`,
  (winner, opponent) => `Presle gelen top kazanımı: ${winner}, ${opponent} karşısında başarılı.`,
  (winner, opponent) => `${winner} presle topu kazanan isim; karşısındaki oyuncu ${opponent}.`,
  (winner, opponent) => `${opponent} karşısındaki preste ${winner} topu kazandı.`,
  (winner, opponent) => `Topun yeni sahibi ${winner}; ${opponent} karşısında pres yaptı.`,
];
const BACKPASS: readonly PairLine[] = [
  (passer, receiver) => `${passer} geriye oynadı; ${receiver} topu aldı.`,
  (passer, receiver) => `${passer} topu geriye gönderdi, ${receiver} aldı.`,
  (passer, receiver) => `Geri pas: ${passer} → ${receiver}.`,
  (passer, receiver) => `${passer} gerideki ${receiver} ile oynadı.`,
  (passer, receiver) => `${receiver}, ${passer} tarafından geriye gönderilen topu aldı.`,
  (passer, receiver) => `${passer} geriye oynadı; pası ${receiver} aldı.`,
  (passer, receiver) => `${passer} geriye pas verdi, alıcı ${receiver}.`,
  (passer, receiver) => `${passer} tercihini geri pastan yana kullandı; ${receiver} aldı.`,
];

function hash(value: string): number {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  // Mix high bits back into the low bits before modulo selection. Without this
  // finalizer, separate category hashes correlate and many goal/score phrase
  // combinations are unreachable for otherwise ordinary consecutive seeds.
  result ^= result >>> 16;
  result = Math.imul(result, 0x85ebca6b);
  result ^= result >>> 13;
  result = Math.imul(result, 0xc2b2ae35);
  return (result ^ (result >>> 16)) >>> 0;
}
const sideKey = (minute: number, side: string) => JSON.stringify([minute, side]);
const goalKey = (minute: number, side: string, scorer: string) => JSON.stringify([minute, side, scorer]);
const knownSide = (side: unknown): side is 'home' | 'away' => side === 'home' || side === 'away';
type PossessionFact = PressRecoveryEvent | BackpassCompletedEvent;

function possessionFactKey(fact: PossessionFact): string {
  return fact.type === 'PRESS_RECOVERY'
    ? JSON.stringify(['press', fact.minute, fact.side, fact.playerId, fact.zone])
    : JSON.stringify(['backpass', fact.minute, fact.side, fact.passerId, fact.receiverId, fact.fromZone, fact.toZone]);
}

/** Legacy display rows have no fact ID. Match both participants and the full
 * recorded route, and only use a one-to-one match in the projection below. */
function possessionPresentationKey(event: DemoMatchEvent): string | null {
  const path = event.path, anim = event.anim, actors = anim?.actors;
  if (event.kind !== 'info' || !knownSide(event.side) || anim?.eventType !== 'routine'
      || !event.playerId || !Array.isArray(path) || !Array.isArray(anim.path) || !Array.isArray(actors)
      || path.length !== anim.path.length || path.some((zone, index) => zone !== anim.path![index])
      || actors[0] !== event.playerId) return null;
  if (path.length === 1 && actors.length === 1 && event.text.includes('presle topu kazandı')) {
    return JSON.stringify(['press', event.minute, event.side, event.playerId, path[0]]);
  }
  if (path.length === 2 && actors.length === 2 && actors[1] && actors[1] !== actors[0] && event.text.includes('geriye oynadı')) {
    return JSON.stringify(['backpass', event.minute, event.side, actors[0], actors[1], path[0], path[1]]);
  }
  return null;
}

interface GoalContext {
  fact: GoalConfirmedEvent;
  before: { home: number; away: number };
  scorerGoals: number;
  shot: ShotAttemptEvent | null;
}

/**
 * Project the real score at each confirmed goal. With missing kickoff,
 * malformed/duplicate goal facts, or multiple same-key goals, do not guess.
 */
function goalContexts(facts: readonly CoreMatchEvent[]): Map<string, GoalContext | null> {
  const result = new Map<string, GoalContext | null>();
  const kickoffs = facts.flatMap((fact, index) => fact.type === 'KICK_OFF' && fact.second === 0 ? [index] : []);
  if (kickoffs.length !== 1) return result;
  const kickoff = kickoffs[0];
  const goals = facts.flatMap((fact, index) => fact.type === 'GOAL_CONFIRMED' ? [{ fact, index }] : []);
  const shotIds = new Set<string>();
  for (const { fact, index } of goals) {
    if (index <= kickoff || !knownSide(fact.side) || !Number.isSafeInteger(fact.minute) || fact.minute < 0
        || !fact.scorerId || !fact.shotId || shotIds.has(fact.shotId)) return result;
    shotIds.add(fact.shotId);
  }
  const shots = new Map<string, ShotAttemptEvent | null>();
  for (const fact of facts) {
    if (fact.type === 'SHOT') shots.set(fact.shotId, shots.has(fact.shotId) ? null : fact);
  }
  const score = { home: 0, away: 0 };
  const scorerGoals = new Map<string, number>();
  for (const { fact } of goals) {
    const countKey = JSON.stringify([fact.side, fact.scorerId]);
    const count = (scorerGoals.get(countKey) ?? 0) + 1;
    scorerGoals.set(countKey, count);
    const candidate = shots.get(fact.shotId);
    const shot = candidate && candidate.side === fact.side && candidate.shooterId === fact.scorerId && candidate.minute === fact.minute
      ? candidate : null;
    const key = goalKey(fact.minute, fact.side, fact.scorerId);
    const context: GoalContext = { fact, before: { ...score }, scorerGoals: count, shot };
    result.set(key, result.has(key) ? null : context);
    score[fact.side]++;
  }
  return result;
}

function scoreAtWhistle(facts: readonly CoreMatchEvent[], type: 'HALF_TIME' | 'FULL_TIME', minute: number): { home: number; away: number } | null {
  const kickoffs = facts.flatMap((fact, index) => fact.type === 'KICK_OFF' && fact.second === 0 ? [index] : []);
  const markers = facts.flatMap((fact, index) => fact.type === type && fact.minute === minute ? [index] : []);
  if (kickoffs.length !== 1 || markers.length !== 1 || kickoffs[0] >= markers[0]) return null;
  const score = { home: 0, away: 0 };
  const seen = new Set<string>();
  for (let i = 0; i < markers[0]; i++) {
    const fact = facts[i];
    if (fact.type !== 'GOAL_CONFIRMED') continue;
    if (i <= kickoffs[0] || !knownSide(fact.side) || !fact.shotId || seen.has(fact.shotId)) return null;
    seen.add(fact.shotId);
    score[fact.side]++;
  }
  return score;
}

function recordedCounts(facts: readonly CoreMatchEvent[], kind: 'SUBSTITUTION' | 'GOAL_DISALLOWED'): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fact of facts) {
    if (fact.type !== kind || !knownSide(fact.side)) continue;
    const key = sideKey(fact.minute, fact.side);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * First correct potentially inaccurate legacy shot text, then add varied,
 * fact-grounded commentary. Unmatched or ambiguous goals keep their safe text.
 * A prefix replay gives the same line as the full match unless the additional
 * data reveals a genuine ambiguous match. Original event objects stay intact.
 */
export function projectNarratedMatchEvents(
  events: readonly DemoMatchEvent[], evidence?: MatchCommentaryEvidence,
): DemoMatchEvent[] {
  const safe = projectShotPresentations(events, evidence);
  if (!evidence?.coreEvents.length) return safe;
  const facts = evidence.coreEvents;
  const goals = goalContexts(facts);
  const subCounts = recordedCounts(facts, 'SUBSTITUTION');
  const disallowedCounts = recordedCounts(facts, 'GOAL_DISALLOWED');
  const possessionFacts = new Map<string, PossessionFact | null>();
  for (const fact of facts) {
    if (fact.type !== 'PRESS_RECOVERY' && fact.type !== 'BACKPASS_COMPLETED') continue;
    const key = possessionFactKey(fact);
    possessionFacts.set(key, possessionFacts.has(key) ? null : fact);
  }
  const presentationPossessions = new Map<string, number>();
  const presentationGoals = new Map<string, number>();
  const presentationSubs = new Map<string, number>();
  const presentationVars = new Map<string, number>();
  for (const event of safe) {
    const possessionKey = possessionPresentationKey(event);
    if (possessionKey) presentationPossessions.set(possessionKey, (presentationPossessions.get(possessionKey) ?? 0) + 1);
    if (!knownSide(event.side)) continue;
    if (isConfirmedGoal(event) && event.scorerId) {
      const key = goalKey(event.minute, event.side, event.scorerId);
      presentationGoals.set(key, (presentationGoals.get(key) ?? 0) + 1);
    }
    const sideMinute = sideKey(event.minute, event.side);
    if (event.kind === 'sub') presentationSubs.set(sideMinute, (presentationSubs.get(sideMinute) ?? 0) + 1);
    if (event.kind === 'var') presentationVars.set(sideMinute, (presentationVars.get(sideMinute) ?? 0) + 1);
  }
  const last = new Map<string, number>();
  const choose = <T,>(bank: readonly T[], category: string, event: DemoMatchEvent, extra = ''): T => {
    const identity = JSON.stringify([evidence.seed ?? 0, event.minute, event.side, event.kind, event.scorerId,
      event.playerId, event.anim?.actors, event.path, extra]);
    let index = hash(`${category}|${identity}`) % bank.length;
    if (bank.length > 1 && last.get(category) === index) index = (index + 1) % bank.length;
    last.set(category, index);
    return bank[index];
  };
  const nameOf = (id?: string) => id ? evidence.playerName?.(id)?.trim() || undefined : undefined;

  return safe.map((event) => {
    if (isConfirmedGoal(event) && knownSide(event.side) && event.scorerId) {
      const key = goalKey(event.minute, event.side, event.scorerId);
      const context = presentationGoals.get(key) === 1 ? goals.get(key) : null;
      const scorer = nameOf(event.scorerId);
      if (!context || !scorer) return event;
      const shotType = context.shot?.shotType;
      const goalBank = shotType === 'penalty' ? PENALTY_GOAL : shotType === 'free_kick' ? FREE_KICK_GOAL
        : shotType === 'corner' ? CORNER_GOAL : GOAL;
      let text = choose(goalBank, `goal-${shotType ?? 'general'}`, event, context.fact.id)(scorer);
      const assister = event.assisterId && event.assisterId === context.fact.assisterId && event.assisterId !== event.scorerId
        ? nameOf(event.assisterId) : undefined;
      if (assister) text += ` Asist: ${assister}.`;
      const own = context.before[event.side];
      const other = context.before[event.side === 'home' ? 'away' : 'home'];
      const relation = own === 0 && other === 0 ? 'first'
        : own + 1 === other ? 'equal' : own === other ? 'lead' : own < other ? 'reduce' : 'extend';
      const scoreBank = event.minute >= 80
        ? relation === 'equal' ? SCORE_LINES.lateEqual : relation === 'lead' ? SCORE_LINES.lateLead
          : relation === 'first' ? SCORE_LINES.lateFirst : relation === 'reduce' ? SCORE_LINES.lateReduce : SCORE_LINES.lateExtend
        : SCORE_LINES[relation];
      text += ` ${choose(scoreBank, `score-${relation}-${event.minute >= 80 ? 'late' : 'normal'}`, event, context.fact.id)}`;
      if (context.scorerGoals === 3) text += ` ${scorer} bu maçtaki üçüncü golünü attı.`;
      return { ...event, text };
    }

    if (event.kind === 'half' && ((event.minute === 45 && event.text === 'İlk yarı sona erdi.')
        || (event.minute >= 90 && event.text === 'Maç sona erdi.'))) {
      const half = event.minute === 45;
      const score = scoreAtWhistle(facts, half ? 'HALF_TIME' : 'FULL_TIME', event.minute);
      if (score) {
        const bank = half
          ? score.home === score.away ? WHISTLE_LINES.halfDraw : score.home > score.away ? WHISTLE_LINES.halfHome : WHISTLE_LINES.halfAway
          : score.home === score.away ? WHISTLE_LINES.fullDraw : score.home > score.away ? WHISTLE_LINES.fullHome : WHISTLE_LINES.fullAway;
        return { ...event, text: choose(bank, half ? 'half' : 'full', event)(score.home, score.away) };
      }
    }

    const possessionKey = possessionPresentationKey(event);
    const possession = possessionKey && presentationPossessions.get(possessionKey) === 1 ? possessionFacts.get(possessionKey) : null;
    if (possession?.type === 'PRESS_RECOVERY' && possession.dispossessedId !== possession.playerId) {
      const winner = nameOf(possession.playerId), opponent = nameOf(possession.dispossessedId);
      if (winner && opponent) return { ...event, text: choose(PRESS, 'press', event, possession.id)(winner, opponent) };
    } else if (possession?.type === 'BACKPASS_COMPLETED') {
      const passer = nameOf(possession.passerId), receiver = nameOf(possession.receiverId);
      if (passer && receiver) return { ...event, text: choose(BACKPASS, 'backpass', event, possession.id)(passer, receiver) };
    }

    let bank: readonly string[] | undefined;
    let category = '';
    if (event.kind === 'save' && (!event.anim?.outcome || event.anim.outcome === 'save')) {
      bank = COMMENTARY.save; category = 'save';
    } else if (event.kind === 'chance' && event.anim?.outcome === 'miss' && event.visualEvent === 'woodwork' && event.text.includes('direğe çarptı')) {
      bank = COMMENTARY.woodwork; category = 'woodwork';
    } else if (event.kind === 'chance' && event.anim?.outcome === 'miss' && event.text.includes('kaleyi bulmadı')) {
      bank = COMMENTARY.offTarget; category = 'off-target';
    } else if (isRedCard(event)) {
      bank = COMMENTARY.red; category = 'red';
    } else if (isYellowCard(event)) {
      bank = COMMENTARY.yellow; category = 'yellow';
    } else if (event.kind === 'var' && knownSide(event.side)
        && /gol/i.test(event.text) && /iptal/i.test(event.text)
        && disallowedCounts.get(sideKey(event.minute, event.side)) === 1 && presentationVars.get(sideKey(event.minute, event.side)) === 1) {
      bank = COMMENTARY.disallowed; category = 'disallowed';
    } else if (event.kind === 'sub' && knownSide(event.side) && event.text.includes('≠')
        && subCounts.get(sideKey(event.minute, event.side)) === 1 && presentationSubs.get(sideKey(event.minute, event.side)) === 1) {
      // A queued change is also kind=sub, but is not a completed change.
      bank = COMMENTARY.substitution; category = 'sub';
    } else if (event.kind === 'injury' && knownSide(event.side) && event.playerId
        && event.anim?.eventType === 'injury' && event.anim.actors?.includes(event.playerId)
        && event.text.includes('oyuna devam edemiyor')) {
      // The engine's original injury row is itself recorded evidence. It may
      // later be treated, so do not assert that the player is out for the match.
      bank = COMMENTARY.injury; category = 'injury';
    }
    return bank ? { ...event, text: `${event.text} ${choose(bank, category, event)}` } : event;
  });
}
