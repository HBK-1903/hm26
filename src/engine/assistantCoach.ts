// HM26 — Yardımcı antrenör önerisi (Tur 147). Saf kural: RNG, saat ve kayıt şeması yok.
// Otomatik 11 (autoLineup) genel gücü ve doğal mevkiyi öncelikler; yardımcı antrenör ise
// kondisyonu, formu, son maç reytingi eğilimini ve üst üste oynama yükünü de tartar.
// Çıktı yalnız görünürlük ve kullanıcı kararı içindir; maç motoruna doğrudan girmez.
import type { Formation, MatchArchiveEntry, PositionGroup, Player } from '../types';
import { FORMATION_SLOTS } from './profiles';
import { fitnessMod, formMod, positionMod, positionOverall } from './ratings';
import { formTrend, recentRatings } from './squadInsights';
import { canSlotGroup } from './tacticsStudio';
import { engineToBoard } from './lineupOrder';

/** Yedek kulübesi üst sınırı (maç kadrosu kuralı). */
export const ASSISTANT_BENCH_SIZE = 9;
/** Bu kondisyonun altındakiler öneri dışıdır (motorun uygunluk eşiğiyle aynı). */
const MIN_FITNESS = 40;

export interface AssistantPick {
  playerId: string;
  /** Motor slot sırası (FORMATION_SLOTS). */
  engineIndex: number;
  slotGroup: PositionGroup;
  /** Kısa Türkçe gerekçeler (ekranda gösterilir). */
  reasons: string[];
}

export interface AssistantBenchPick {
  playerId: string;
  reasons: string[];
}

export interface AssistantLineup {
  formation: Formation;
  /** Motor slot sırası; eksik kalırsa kısa dizi döner. */
  xi: AssistantPick[];
  bench: AssistantBenchPick[];
}

export interface AssistantInput {
  squad: Player[];
  formation: Formation;
  riskIds?: ReadonlySet<string>;
  reports?: Pick<MatchArchiveEntry, 'playerRows'>[];
}

interface Metrics {
  avgRating: number | null;
  trend: ReturnType<typeof formTrend>;
  /** Son üç maçın üçünde de oynadıysa 3. */
  workload: number;
}

function metricsOf(player: Player, reports: Pick<MatchArchiveEntry, 'playerRows'>[]): Metrics {
  const ratings = recentRatings(player.id, reports);
  const avgRating = ratings.length >= 3 ? ratings.reduce((sum, v) => sum + v, 0) / ratings.length : null;
  return {
    avgRating,
    trend: formTrend(ratings),
    workload: recentRatings(player.id, reports, 3).length,
  };
}

/** Maç reytingi ortalaması 6.8 üzerindeyse hafif artış, altındaysa hafif düşüş (±%4 ile sınırlı). */
const ratingFactor = (avg: number | null): number => (avg === null ? 1 : Math.min(1.04, Math.max(0.96, 1 + (avg - 6.8) * 0.03)));

/** Kondisyonu 85 altında olan ve son üç maçın üçünde de oynayan oyuncuya dinlendirme payı. */
const restFactor = (fitness: number, workload: number): number => (workload >= 3 && fitness < 85 ? 0.97 : 1);

/** Yardımcı antrenör mevki dışı oynatmayı motorun cezasından da fazla çekinir: doğal ya da ikincil mevkide
 * uygun oyuncu varsa önce o önerilir. Bu, öneriyi otomatik 11'in mevki kuralına yaklaştırır. */
export const OUT_OF_POSITION_COACH_FACTOR = 0.88;

function slotScore(player: Player, slotGroup: PositionGroup, metrics: Metrics): number {
  const natural = player.group === slotGroup || canSlotGroup(slotGroup, player);
  return positionOverall(slotGroup, player.ratings)
    * fitnessMod(player.fitness)
    * formMod(player.form)
    * ratingFactor(metrics.avgRating)
    * restFactor(player.fitness, metrics.workload)
    * positionMod(player, slotGroup)
    * (natural ? 1 : OUT_OF_POSITION_COACH_FACTOR);
}

function reasonsFor(player: Player, slotGroup: PositionGroup, metrics: Metrics): string[] {
  const out: string[] = [];
  if (player.group === slotGroup) out.push('doğal mevki');
  else if (canSlotGroup(slotGroup, player)) out.push('ikincil mevki');
  else out.push(`mevki dışı (%${Math.round((1 - positionMod(player, slotGroup)) * 100)} ceza)`);
  if (player.fitness >= 90) out.push(`kondisyon %${player.fitness}`);
  else if (player.fitness < 75) out.push(`kondisyon %${player.fitness}, dikkat`);
  if (player.form >= 75) out.push('formda');
  else if (player.form < 40) out.push('formu düşük');
  if (metrics.trend === 'up') out.push('son maçlarda yükselişte');
  else if (metrics.trend === 'down') out.push('son maçlarda düşüşte');
  if (metrics.workload >= 3 && player.fitness < 85) out.push('son 3 maçta oynadı, dinlendirildi');
  return out;
}

/** Yardımcı antrenörün önerdiği 11 ve yedekler. Aynı girdi her zaman aynı çıktıyı verir. */
export function assistantLineup(input: AssistantInput): AssistantLineup {
  const { squad, formation, riskIds, reports = [] } = input;
  const available = squad.filter((p) =>
    (p.injuredDays <= 0 || riskIds?.has(p.id)) && p.suspendedMatches <= 0 && p.fitness >= MIN_FITNESS);
  const metrics = new Map(available.map((p) => [p.id, metricsOf(p, reports)]));
  const groups = FORMATION_SLOTS[formation];
  const picks: (AssistantPick | null)[] = groups.map(() => null);
  const used = new Set<string>();

  // 1) Kaleci: kaleci kaydı varsa en yüksek skorlu kaleci, yoksa en iyi uygun oyuncu.
  const keeperIdx = groups.indexOf('GK');
  if (keeperIdx >= 0) {
    const keepers = available.filter((p) => p.group === 'GK');
    const pool = keepers.length ? keepers : available;
    const best = [...pool].sort((a, b) =>
      slotScore(b, 'GK', metrics.get(b.id)!) - slotScore(a, 'GK', metrics.get(a.id)!) || a.id.localeCompare(b.id))[0];
    if (best) {
      used.add(best.id);
      picks[keeperIdx] = { playerId: best.id, engineIndex: keeperIdx, slotGroup: 'GK', reasons: reasonsFor(best, 'GK', metrics.get(best.id)!) };
    }
  }

  // 2) Sahanın geri kalanı: tüm (oyuncu, yuva) çiftleri skora göre sıralanır; kimlik sırası eşitlikleri bozar.
  const pairs: { p: Player; idx: number; s: number }[] = [];
  groups.forEach((slotGroup, idx) => {
    if (idx === keeperIdx) return;
    for (const p of available) {
      if (p.group === 'GK' && slotGroup !== 'GK') continue;
      pairs.push({ p, idx, s: slotScore(p, slotGroup, metrics.get(p.id)!) });
    }
  });
  pairs.sort((a, b) => b.s - a.s || a.p.id.localeCompare(b.p.id) || a.idx - b.idx);
  for (const { p, idx } of pairs) {
    if (picks[idx] || used.has(p.id)) continue;
    used.add(p.id);
    picks[idx] = { playerId: p.id, engineIndex: idx, slotGroup: groups[idx], reasons: reasonsFor(p, groups[idx], metrics.get(p.id)!) };
  }
  const xi = picks.filter((p): p is AssistantPick => p !== null);

  // 3) Yedekler: 11 dışındakilerin en iyi skoru; kadroda kaleci yoksa en iyi yedek kaleci kulübeye girer.
  const outside = available.filter((p) => !used.has(p.id));
  const bestScore = (p: Player) => Math.max(...groups.map((slotGroup) => slotScore(p, slotGroup, metrics.get(p.id)!)));
  const ranked = [...outside].sort((a, b) => bestScore(b) - bestScore(a) || a.id.localeCompare(b.id));
  let bench = ranked.slice(0, ASSISTANT_BENCH_SIZE);
  if (!bench.some((p) => p.group === 'GK')) {
    const keeper = ranked.find((p) => p.group === 'GK');
    if (keeper) bench = [...bench.slice(0, ASSISTANT_BENCH_SIZE - 1), keeper];
  }
  return {
    formation,
    xi,
    bench: bench.map((p) => ({
      playerId: p.id,
      // İlk gerekçe (mevki uyumu) yedeklerde anlamsız; yerine kulübe rolü yazılır.
      reasons: [
        p.group === 'GK' ? 'yedek kaleci' : 'yedek seçeneği',
        ...reasonsFor(p, p.group, metrics.get(p.id)!).slice(1),
      ].slice(0, 3),
    })),
  };
}

/** Öneriyi tahta (görsel) sırasına çevirir: tüm yuvalar, boş yuvalar null. */
export function assistantBoardIds(lineup: AssistantLineup): (string | null)[] {
  return engineToBoard(lineup.formation, lineup.xi.map((p) => p.playerId));
}

/** Motor sırasındaki iki 11 arasında farklı olan yuvaların indeksleri. */
export function differingEngineSlots(assistantIds: readonly (string | null | undefined)[], currentIds: readonly (string | null | undefined)[]): number[] {
  const n = Math.max(assistantIds.length, currentIds.length);
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) if ((assistantIds[i] ?? null) !== (currentIds[i] ?? null)) out.push(i);
  return out;
}

export interface StarterOffer {
  /** Tahta yuvası (0–10). */
  index: number;
  starterId: string;
  benchId: string;
  slotGroup: PositionGroup;
  /** Yedeğin o yuvadaki puanı ilk 11 oyuncusunun puanından yüzde kaç fazla (+) ya da az (−). */
  gainPct: number;
  reasons: string[];
}

/**
 * Yedek seçildiğinde, yedeğin uyabildiği ilk 11 yuvalarını sıralar (en fazla 3).
 * Aday olmak için yedeğin puanının yüksek olması gerekmez: ilk 11 → yedek tarafındaki
 * öneriyle aynı mantık, yani uyumlu olan herkes listelenir ve puan farkı etiketlenir.
 * Aynı puanlama (slotScore) kullanılır: kondisyon, form, reyting eğilimi, yük ve mevki cezası.
 */
export function starterOffersForBench(input: {
  bench: Player;
  starters: { index: number; player: Player; slotGroup: PositionGroup }[];
  reports?: Pick<MatchArchiveEntry, 'playerRows'>[];
}): StarterOffer[] {
  const { bench, starters, reports = [] } = input;
  const benchMetrics = metricsOf(bench, reports);
  const offers: StarterOffer[] = [];
  for (const starter of starters) {
    if (!canSlotGroup(starter.slotGroup, bench)) continue;
    const starterScore = slotScore(starter.player, starter.slotGroup, metricsOf(starter.player, reports));
    const benchScore = slotScore(bench, starter.slotGroup, benchMetrics);
    if (!(starterScore > 0)) continue;
    const reasons: string[] = [];
    if (starter.player.fitness < 75) reasons.push(`çıkacak oyuncunun kondisyonu %${starter.player.fitness}`);
    if (starter.player.form < 40) reasons.push(`çıkacak oyuncunun formu düşük (${starter.player.form})`);
    if (bench.fitness >= 85) reasons.push(`yedeğin kondisyonu %${bench.fitness}`);
    if (benchScore > starterScore) reasons.push('yedeğin puanı daha yüksek');
    else reasons.push('yedeğin puanı daha düşük; taktik nedeniyle');
    offers.push({
      index: starter.index,
      starterId: starter.player.id,
      benchId: bench.id,
      slotGroup: starter.slotGroup,
      gainPct: Math.round(((benchScore - starterScore) / starterScore) * 100),
      reasons,
    });
  }
  return offers.sort((a, b) => b.gainPct - a.gainPct || a.index - b.index).slice(0, 3);
}
