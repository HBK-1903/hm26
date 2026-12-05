// HM26 — P2.2 rakibe özgü "tek öneri, tek bedel" seçimi.
// Saf kurallar: yalnızca rakibin fikstür skorlarından, puan tablosundan ve kadro reytinglerinden
// türetilen kanıtı kullanır. Her öneri TEK bir taktik değişikliği ve AÇIK bir bedel taşır.
// Öneri maç sonucunu değiştirmez; kabul edilirse yalnız o maçın taktik kopyasına uygulanır.
// Kurallar sezgisel eşiklerdir; denge QA'sı (tools/qa-match-suggestion.tsx) yönlerini motor profilinde doğrular.
import type { Player, TacticPlan, DemoFixture, MatchSuggestionDecision, MatchSuggestionKind } from '../types';
import type { OpponentScout } from './scout';
import { TRI_STATE_LABELS, DEFENSIVE_LINE_LABELS } from '../data/tacticLabels';

export type { MatchSuggestionDecision, MatchSuggestionKind };

export interface MatchSuggestion {
  kind: MatchSuggestionKind;
  title: string;
  /** Kanıt cümlesi: rakibin gerçek sayıları ya da kadro ortalaması */
  reason: string;
  /** Uygulanacak alanlar; yalnız plandan farklı olanlar */
  changes: Partial<TacticPlan>;
  /** İnsan okunur değişiklik satırları (ör. "Genişlik 50 → 40") */
  changeLabels: string[];
  /** Açık bedel: motorda hangi ölçü aşağı/yukarı gider */
  cost: string;
}

export const SUGGESTION_WIDTH = 40;
const MIN_MATCHES = 3;
const WING_GAP = 4;
const CONCEDE_PER_MATCH = 1.6;
const SCORE_PER_MATCH = 2.0;

const WING_GROUPS = new Set(['WG', 'WB', 'FB']);

/** En iyi iki kanat/bek oyuncusunun (hücum + teknik)/2 ortalaması; yeterli oyuncu yoksa null. */
export function wingIndex(squad: readonly Player[]): number | null {
  const wings = squad
    .filter((p) => WING_GROUPS.has(p.group))
    .slice()
    .sort((a, b) => b.ratings.gen - a.ratings.gen)
    .slice(0, 2);
  if (wings.length < 2) return null;
  const mean = wings.reduce((sum, p) => sum + (p.ratings.att + p.ratings.tek) / 2, 0) / wings.length;
  return Math.round(mean * 10) / 10;
}

export interface MatchSuggestionInput {
  plan: TacticPlan;
  ownStrength: number;
  oppStrength: number;
  oppScout: OpponentScout;
  ownWing: number | null;
  oppWing: number | null;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

function changeLabelsFor(plan: TacticPlan, changes: Partial<TacticPlan>): string[] {
  const labels: string[] = [];
  if (changes.width !== undefined && changes.width !== plan.width) labels.push(`Genişlik ${plan.width} → ${changes.width}`);
  if (changes.fbAdvanced !== undefined && changes.fbAdvanced !== plan.fbAdvanced) labels.push(`Bekler ileri: ${plan.fbAdvanced ? 'açık' : 'kapalı'} → ${changes.fbAdvanced ? 'açık' : 'kapalı'}`);
  if (changes.press !== undefined && changes.press !== plan.press) labels.push(`Pres ${TRI_STATE_LABELS[plan.press]} → ${TRI_STATE_LABELS[changes.press]}`);
  if (changes.tempo !== undefined && changes.tempo !== plan.tempo) labels.push(`Tempo ${TRI_STATE_LABELS[plan.tempo]} → ${TRI_STATE_LABELS[changes.tempo]}`);
  if (changes.defLine !== undefined && changes.defLine !== plan.defLine) labels.push(`Savunma hattı ${DEFENSIVE_LINE_LABELS[plan.defLine]} → ${DEFENSIVE_LINE_LABELS[changes.defLine]}`);
  return labels;
}

/** Plan zaten öneriyle aynıysa (ya da öneri hiçbir alanı değiştirmiyorsa) null döner. */
function withChanges(kind: MatchSuggestionKind, plan: TacticPlan, title: string, reason: string, changes: Partial<TacticPlan>, cost: string): MatchSuggestion | null {
  const labels = changeLabelsFor(plan, changes);
  if (labels.length === 0) return null;
  return { kind, title, reason, changes, changeLabels: labels, cost };
}

/**
 * Tek öneri seçer (öncelik: kanat → yüksek pres → derin savunma). Hiçbir kural
 * kanıtla eşleşmezse null: ekran "net öneri yok" der; uydurma öneri üretilmez.
 */
export function buildMatchSuggestion(input: MatchSuggestionInput): MatchSuggestion | null {
  const { plan, ownStrength, oppStrength, oppScout, ownWing, oppWing } = input;
  const played = oppScout.played;
  const hasSample = played >= MIN_MATCHES;

  if (ownWing !== null && oppWing !== null && oppWing - ownWing >= WING_GAP) {
    const suggestion = withChanges('wingSqueeze', plan,
      'Kanat alanını daralt',
      `Rakibin en iyi iki kanat/bek oyuncusunun ortalaması ${r2(oppWing)}, sizinki ${r2(ownWing)} (hücum + teknik).`,
      { width: SUGGESTION_WIDTH, fbAdvanced: false },
      'Kendi kanat hücumunuz zayıflar: genişlik ve bekler ileri çıkışı motorda kanat üretimini düşürür.');
    if (suggestion) return suggestion;
  }

  if (hasSample && oppScout.ga / played >= CONCEDE_PER_MATCH && ownStrength >= oppStrength) {
    const suggestion = withChanges('highPress', plan,
      'Yüksek pres',
      `Rakip son ${played} lig maçında maç başına ${r2(oppScout.ga / played)} gol yedi; gücünüz rakipten düşük değil (${ownStrength} / ${oppStrength}).`,
      { press: 'high', tempo: 'high' },
      'Kondisyon tüketimi artar: yüksek pres ve tempo maç sonunda yorgunluğu ve sakatlık riskini büyütür.');
    if (suggestion) return suggestion;
  }

  if (hasSample && oppScout.gf / played >= SCORE_PER_MATCH && ownStrength < oppStrength) {
    const suggestion = withChanges('deepBlock', plan,
      'Derin savunma',
      `Rakip maç başına ${r2(oppScout.gf / played)} gol atıyor ve kadro gücü sizinkinden yüksek (${oppStrength} / ${ownStrength}).`,
      { press: 'low', defLine: 'deep' },
      'Pres baskısı düşer: rakibe top kazandıran baskı azalır, pres skoru motorda geriler.');
    if (suggestion) return suggestion;
  }

  return null;
}

export function suggestionDecision(suggestion: MatchSuggestion, plan: TacticPlan, fixture: Pick<DemoFixture, 'day' | 'homeId' | 'awayId'>, accepted: boolean): MatchSuggestionDecision {
  return {
    day: fixture.day, homeId: fixture.homeId, awayId: fixture.awayId, planId: plan.id, accepted,
    kind: suggestion.kind, title: suggestion.title, changes: suggestion.changes,
    changeLabels: suggestion.changeLabels, cost: suggestion.cost,
  };
}

export function sameFixtureKey(decision: Pick<MatchSuggestionDecision, 'day' | 'homeId' | 'awayId'>, fixture: Pick<DemoFixture, 'day' | 'homeId' | 'awayId'>): boolean {
  return decision.day === fixture.day && decision.homeId === fixture.homeId && decision.awayId === fixture.awayId;
}

/**
 * Yalnız kabul edilmiş, aynı maça ve aynı plana ait karar taktiği değiştirir.
 * Ret, eşleşmeyen maç veya değişmiş plan orijinal planı aynen bırakır.
 */
export function applyMatchSuggestion(plan: TacticPlan, decision: MatchSuggestionDecision | null | undefined, fixture: Pick<DemoFixture, 'day' | 'homeId' | 'awayId'>): TacticPlan {
  if (!decision || !decision.accepted || decision.planId !== plan.id || !sameFixtureKey(decision, fixture)) return plan;
  return { ...plan, ...decision.changes };
}
