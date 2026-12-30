// HM26 — Oyuncu Değişikliği Karar Masası: saf görünüm yardımcıları.
// Yalnız mevcut oyun verisini okur (LineupSlot, Player, MatchStats, SubstitutionDecision):
// motoru, RNG'yi, kayıt biçimini veya oyuncu sırasını değiştirmez; yeni sayı üretmez.
import type { Player } from '../../types';
import type { MatchStats } from '../../engine/engine';
import type { LineupSlot } from '../../engine/profiles';
import type { SubstitutionDecision } from '../../engine/substitutionAi';
import { hasMatchFlowV8, substitutionEntryFitness, type MatchRuleset } from '../../engine/core/simulationInput';
import { positionLabel } from '../../data/positionLabels';

export type SubFit = 'Doğal' | 'Yakın' | 'Uyumsuz';
export type FitnessBand = 'low' | 'mid' | 'ok';
export type SubPair = { outId: string | null; inId: string | null };
export type SubPending = readonly { outId: string; inId: string }[];
/** Motorun önerdiği, hâlâ seçilebilir çift. Biri sıradaysa öneri yok sayılır. */
export type ResolvedSuggestion = { decision: SubstitutionDecision; out: LineupSlot; incoming: Player };

export const SUB_REASON_LABEL: Record<SubstitutionDecision['reason'], string> = {
  injury: 'Sakatlık', fitness: 'Kondisyon', card: 'Sarı kart',
  attack: 'Skor için hücum profili', defence: 'Skoru korumak için savunma profili', quality: 'Takım profili',
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Yüzde olarak gösterilecek kondisyon: 0–100 arası tam sayı. */
export const fitnessPercent = (value: number) => Math.round(clamp(isNumber(value) ? value : 0, 0, 100));

/** Kondisyon bandı: çubuğun tonu yüzde metninin yanında yalnız destekleyici bilgidir. */
export const fitnessBand = (value: number): FitnessBand => value < 55 ? 'low' : value < 70 ? 'mid' : 'ok';

/** Canlı maç notu (0–10). Karne sekmesindeki `playerRating` ile aynı hesap ve aynı yuvarlama. */
export function liveMatchRating(slot: Pick<LineupSlot, 'player' | 'liveFitness' | 'yellows'>, playerRows: MatchStats['playerRows'] | undefined): number {
  const raw = (playerRows?.[slot.player.id]?.rating ?? 6.2) - (slot.liveFitness < 40 ? 0.45 : slot.liveFitness < 55 ? 0.2 : 0) - (slot.yellows ? 0.15 : 0);
  return clamp(Math.round(raw * 10) / 10, 5, 10);
}

/** Mevki uyumu: motorun öneride kullandığı ölçütle aynı (doğal mevki ya da kayıtlı yakın mevki). */
export function subFit(player: Pick<Player, 'group' | 'secondary'>, slotGroup: string): SubFit {
  if (player.group === slotGroup) return 'Doğal';
  return Array.isArray(player.secondary) && player.secondary.includes(slotGroup as Player['group']) ? 'Yakın' : 'Uyumsuz';
}

/** Rengi görmeyen ya da ekran okuyucu kullanan menajer için uyumun sözlü gerekçesi. */
export function subFitExplanation(fit: SubFit, slotGroup: string): string {
  const role = positionLabel(slotGroup);
  if (fit === 'Doğal') return `${role} doğal mevkisi`;
  if (fit === 'Yakın') return `${role} kayıtlı yakın mevkisi`;
  return `${role} doğal ya da yakın mevkisi değil`;
}

/** Öneri yalnız iki oyuncu da hâlâ seçilebiliyorsa geçerlidir; aksi hâlde hiçbir kart işaretlenmez. */
export function resolveSuggestion(suggestion: SubstitutionDecision | null | undefined, slots: readonly LineupSlot[], bench: readonly Player[], pending: SubPending): ResolvedSuggestion | null {
  if (!suggestion) return null;
  const out = slots.find((slot) => slot.player.id === suggestion.outId && !slot.sentOff && !pending.some((request) => request.outId === slot.player.id));
  const incoming = bench.find((player) => player.id === suggestion.inId && !pending.some((request) => request.inId === player.id));
  return out && incoming ? { decision: suggestion, out, incoming } : null;
}

/** Seçili çift tam olarak motorun önerdiği çift mi? Tahmini profil yalnız bu durumda gösterilir. */
export const isSuggestedPair = (suggestion: ResolvedSuggestion | null, pair: SubPair): boolean =>
  !!suggestion && pair.outId === suggestion.out.player.id && pair.inId === suggestion.incoming.id;

export type SuggestionMark =
  | { kind: 'none' }
  /** `ÖNERİLEN` rozeti. `linked`: önerilen çiftin iki ucu da seçili. `secondary`: kullanıcı başka bir çıkışa geçti. */
  | { kind: 'suggested'; linked: boolean; secondary: boolean }
  /** Kullanıcı başka bir saha oyuncusu seçti: bu yedek o yeni çıkış için önerilmedi. */
  | { kind: 'stale'; forName: string };

export function pitchSuggestionMark(playerId: string, suggestion: ResolvedSuggestion | null, pair: SubPair): SuggestionMark {
  if (!suggestion || playerId !== suggestion.out.player.id) return { kind: 'none' };
  return { kind: 'suggested', linked: isSuggestedPair(suggestion, pair), secondary: !!pair.outId && pair.outId !== playerId };
}

export function benchSuggestionMark(playerId: string, suggestion: ResolvedSuggestion | null, pair: SubPair): SuggestionMark {
  if (!suggestion || playerId !== suggestion.incoming.id) return { kind: 'none' };
  // Motor bu yedeği yalnız önerdiği saha oyuncusu için değerlendirdi; başka bir çıkış için öneri uydurulmaz.
  if (pair.outId && pair.outId !== suggestion.out.player.id) return { kind: 'stale', forName: suggestion.out.player.name };
  return { kind: 'suggested', linked: isSuggestedPair(suggestion, pair), secondary: false };
}

/** Sakatlık kararından açılışta yalnız gerçekten sakat, sahada ve sırada olmayan oyuncu ön-seçilir. */
export function injuredPreselectId(playerId: string | null | undefined, slots: readonly LineupSlot[], pending: SubPending): string | null {
  if (!playerId) return null;
  const slot = slots.find((candidate) => candidate.player.id === playerId);
  if (!slot || !slot.injured || slot.sentOff || pending.some((request) => request.outId === playerId)) return null;
  return playerId;
}

/** Masanın açılış seçimi. Bant önerilen çifti, sakatlık kararı yalnız sakat oyuncuyu seçer; diğer açılışlar boştur.
 * Seçim geçicidir: komut üretmez, kayda yazılmaz; kullanıcı her zaman değiştirebilir. */
export function initialSubSelection(input: {
  preselectSuggestion: boolean; canSubstitute: boolean; suggestion: ResolvedSuggestion | null;
  preselectOutId: string | null | undefined; slots: readonly LineupSlot[]; pending: SubPending;
}): SubPair {
  if (input.preselectSuggestion && input.canSubstitute && input.suggestion) {
    return { outId: input.suggestion.out.player.id, inId: input.suggestion.incoming.id };
  }
  return { outId: injuredPreselectId(input.preselectOutId, input.slots, input.pending), inId: null };
}

export interface PitchCardModel {
  id: string; name: string; shirt: number; roleLabel: string; naturalLabel: string; naturalDiffers: boolean;
  /** Canlı maç notu, tek ondalıkla ("6.8"). GEN ile aynı ölçü değildir. */
  rating: string; gen: number; fitness: number; band: FitnessBand;
  injured: boolean; yellow: boolean; red: boolean; queued: boolean;
  goals: number; assists: number; shots: number;
}

export function pitchCardModel(slot: LineupSlot, index: number, playerRows: MatchStats['playerRows'] | undefined, pending: SubPending): PitchCardModel {
  const row = playerRows?.[slot.player.id];
  return {
    id: slot.player.id, name: slot.player.name, shirt: slot.player.kitNumber ?? index + 1,
    roleLabel: positionLabel(slot.slotGroup), naturalLabel: positionLabel(slot.player.group), naturalDiffers: slot.player.group !== slot.slotGroup,
    rating: liveMatchRating(slot, playerRows).toFixed(1), gen: slot.player.ratings.gen, fitness: fitnessPercent(slot.liveFitness), band: fitnessBand(slot.liveFitness),
    injured: !!slot.injured, yellow: slot.yellows > 0, red: !!slot.sentOff,
    queued: pending.some((request) => request.outId === slot.player.id),
    goals: row?.g ?? 0, assists: row?.a ?? 0, shots: row?.shots ?? 0,
  };
}

export interface BenchCardModel {
  id: string; name: string; shirt: number | null; naturalLabel: string; gen: number;
  entryFitness: number; band: FitnessBand;
  /** Sakat ama iğne onayıyla kulübeye alınmış oyuncu. */
  needleApproved: boolean;
  /** Güncel maç kuralında giriş kondisyonu %50 ile sınırlanır. */
  riskLimit: boolean;
  queued: boolean;
  /** Yalnız çıkacak oyuncu seçiliyken anlamlıdır. */
  fit: SubFit | null; fitExplanation: string | null; roleLabel: string | null;
  form: number | null; sharpness: number | null;
}

export function benchCardModel(player: Player, outgoing: Pick<LineupSlot, 'slotGroup'> | null | undefined, riskIds: ReadonlySet<string>, ruleset: MatchRuleset | undefined, pending: SubPending): BenchCardModel {
  const entry = substitutionEntryFitness(player, riskIds, ruleset);
  const needleApproved = player.injuredDays > 0 && riskIds.has(player.id);
  const fit = outgoing ? subFit(player, outgoing.slotGroup) : null;
  return {
    id: player.id, name: player.name, shirt: player.kitNumber ?? null, naturalLabel: positionLabel(player.group), gen: player.ratings.gen,
    entryFitness: fitnessPercent(entry), band: fitnessBand(entry),
    needleApproved, riskLimit: needleApproved && hasMatchFlowV8(ruleset),
    queued: pending.some((request) => request.inId === player.id),
    fit, fitExplanation: fit && outgoing ? subFitExplanation(fit, outgoing.slotGroup) : null, roleLabel: outgoing ? positionLabel(outgoing.slotGroup) : null,
    form: isNumber(player.form) ? Math.round(player.form) : null, sharpness: isNumber(player.sharpness) ? Math.round(player.sharpness) : null,
  };
}

/** Seçilen görev için yedeklerin uyum dağılımı; sıra ve liste değişmez, yalnız sayılır. */
export function benchFitCounts(cards: readonly Pick<BenchCardModel, 'fit' | 'queued'>[]): Record<SubFit, number> {
  const counts: Record<SubFit, number> = { 'Doğal': 0, 'Yakın': 0, 'Uyumsuz': 0 };
  for (const card of cards) if (card.fit && !card.queued) counts[card.fit]++;
  return counts;
}

/** İşaretli ondalık fark; motorun ürettiği değeri yalnız biçimlendirir. */
export const formatProfileDelta = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;

export interface SubSummaryModel {
  state: 'empty' | 'out' | 'in' | 'pair';
  out: PitchCardModel | null;
  incoming: BenchCardModel | null;
  /** Motorun gerçekten ürettiği, sıfırdan büyük sayılar (örn. "Gol 1"). */
  outFacts: string[];
  suggestedPair: boolean;
  /** Yalnız gerçek öneri çiftinde; elle seçilen çift için tahmin üretilmez. */
  estimate: { attack: string; defence: string } | null;
}

export function subSummaryModel(input: {
  slots: readonly LineupSlot[]; bench: readonly Player[]; pair: SubPair; playerRows: MatchStats['playerRows'] | undefined;
  riskIds: ReadonlySet<string>; ruleset: MatchRuleset | undefined; pending: SubPending; suggestion: ResolvedSuggestion | null;
}): SubSummaryModel {
  const { slots, bench, pair, playerRows, riskIds, ruleset, pending, suggestion } = input;
  const outIndex = pair.outId ? slots.findIndex((slot) => slot.player.id === pair.outId) : -1;
  const outSlot = outIndex >= 0 ? slots[outIndex] : null;
  const inPlayer = pair.inId ? bench.find((player) => player.id === pair.inId) ?? null : null;
  const out = outSlot ? pitchCardModel(outSlot, outIndex, playerRows, pending) : null;
  const incoming = inPlayer ? benchCardModel(inPlayer, outSlot, riskIds, ruleset, pending) : null;
  const outFacts = out ? [out.goals > 0 ? `Gol ${out.goals}` : '', out.assists > 0 ? `Asist ${out.assists}` : '', out.shots > 0 ? `Şut ${out.shots}` : ''].filter(Boolean) : [];
  const suggestedPair = isSuggestedPair(suggestion, pair);
  return {
    state: out && incoming ? 'pair' : out ? 'out' : incoming ? 'in' : 'empty',
    out, incoming, outFacts, suggestedPair,
    estimate: suggestedPair && suggestion
      ? { attack: formatProfileDelta(suggestion.decision.attackChange), defence: formatProfileDelta(suggestion.decision.defenceChange) }
      : null,
  };
}

/** Ekran okuyucu için tek cümlelik özet; görünen özet şeridiyle aynı veriden üretilir. */
export function subSummarySentence(summary: SubSummaryModel): string {
  const { out, incoming } = summary;
  if (!out && !incoming) return '';
  const parts: string[] = [];
  if (out) parts.push(`Çıkan: forma ${out.shirt}, ${out.name}, maç notu ${out.rating}, kondisyon yüzde ${out.fitness}${out.injured ? ', sakat' : ''}${out.yellow ? ', sarı kartlı' : ''}.`);
  else parts.push('Çıkacak oyuncu henüz seçilmedi.');
  if (incoming) parts.push(`Giren: ${incoming.name}, genel puan ${incoming.gen}, oyuna giriş kondisyonu yüzde ${incoming.entryFitness}${incoming.fit ? `, mevki uyumu ${incoming.fit}` : ''}${incoming.needleApproved ? ', iğne onaylı sakatlık riski' : ''}.`);
  else parts.push('Girecek yedek henüz seçilmedi.');
  if (summary.estimate) parts.push(`Akıllı öneri çifti. Tahmini takım profili: hücum ${summary.estimate.attack}, savunma ${summary.estimate.defence}. Tahmindir, garanti değildir.`);
  return parts.join(' ');
}

/** Onayın ne zaman uygulanacağı: motor kabul edilen isteği bir sonraki uygun durakta işler. */
export function subTimingNote(input: { canSubstitute: boolean; subsLeft: number; windowsLeft: number; pendingCount: number; unavailableNotice?: string }): { tone: 'ready' | 'closed'; text: string } {
  const { canSubstitute, subsLeft, windowsLeft, pendingCount, unavailableNotice } = input;
  if (canSubstitute) {
    return { tone: 'ready', text: pendingCount > 0
      ? 'Onay hemen uygulamaz: değişiklik sıradakilerle birlikte, uygun ilk durakta sahaya yansır.'
      : 'Onay hemen uygulamaz: değişiklik sıraya girer, motor uygun ilk durakta uygular.' };
  }
  // Eski maç kuralı uyarısı kendi kutusunda açıklanır; aynı bilgiyi ikinci kez yazma.
  if (unavailableNotice) return { tone: 'closed', text: 'Onay şu an kapalı.' };
  if (subsLeft <= 0) return { tone: 'closed', text: pendingCount > 0 ? 'Kalan hakların tamamı sırada; yeni onay kapalı.' : 'Değişiklik hakkı kalmadı; onay kapalı.' };
  if (windowsLeft <= 0) return { tone: 'closed', text: 'Değişiklik durağı kalmadı; onay kapalı.' };
  return { tone: 'closed', text: 'Onay şu an kapalı.' };
}

/** Aynı noktaya gelen hızlı ikinci dokunuş, kapanan masanın altındaki denetime düşmesin diye yutulur.
 * Eşikler sinematik geçiş korumasıyla aynıdır; koordinatsız klavye/yardımcı teknoloji tıklamaları etkilenmez. */
export const REPEAT_TAP_MS = 600;
export const REPEAT_TAP_RADIUS = 36;
export type TapOrigin = { x: number; y: number; at: number };
type TapLike = { detail: number; clientX: number; clientY: number; timeStamp: number };
export function tapOrigin(event: TapLike): TapOrigin | null {
  if (!(event.detail > 0) && !event.clientX && !event.clientY) return null;
  return { x: event.clientX, y: event.clientY, at: event.timeStamp };
}
export function isRepeatTap(event: TapLike, origin: TapOrigin | null): boolean {
  if (!origin || (!(event.detail > 0) && !event.clientX && !event.clientY)) return false;
  const elapsed = event.timeStamp - origin.at;
  return elapsed >= 0 && elapsed < REPEAT_TAP_MS && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) <= REPEAT_TAP_RADIUS;
}
