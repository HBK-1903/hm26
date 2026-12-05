// HM26 — Maç raporu: "Karar → Kanıt → Sonuç" özeti (saf veri katmanı, UI'dan bağımsız)
//
// Bu modül yalnızca seçili taktik planı, maç istatistikleri ve beklenen puanı yan yana koyar.
// Nedensellik iddiası üretmez: plan ile sonuç arasındaki ilişki "birlikte görüldü" diye sunulur.
import type { TacticPlan } from '../types';
import {
  DEFENSIVE_LINE_LABELS, GAME_PLAN_LABELS, PASS_RISK_LABELS, TEMPO_LABELS, TRI_STATE_LABELS,
} from './tacticLabels';

export interface PlanEvidenceStats {
  goalsFor: number;
  goalsAgainst: number;
  xgFor: number;
  xgAgainst: number;
  shotsFor: number;
  shotsOnFor: number;
  shotsAgainst: number;
  possessionFor: number;      // %
  pressWinsFor: number;
  pressWinsAgainst: number;
  wideFor: number;
  centralFor: number;
  expectedPoints: number;     // xG'den Poisson beklentisi (0-3)
  actualPoints: number;       // gerçek puan (0, 1, 3)
}

export type EvidenceTone = 'ok' | 'danger' | 'neutral';

export interface PlanEvidence {
  decision: { title: string; details: string[] } | null;
  evidence: { label: string; value: string; tone: EvidenceTone }[];
  outcome: { headline: string; detail: string; scoreLine: string };
  caveat: string;
}

/** Ortak eşik: xG farkı bu değerin altındaysa "dengeli" kabul edilir (görsel ton için). */
const XG_EDGE = 0.2;
/** Beklenti farkı bu eşiğin altındaysa "beklentiye yakın" kabul edilir. */
const XP_NEAR = 0.5;

const fmt2 = (value: number) => (Number.isFinite(value) ? value.toFixed(2).replace('.', ',') : '—');

export function buildPlanEvidence(plan: TacticPlan | null, s: PlanEvidenceStats): PlanEvidence {
  const xgDiff = s.xgFor - s.xgAgainst;
  const xgTone: EvidenceTone = xgDiff > XG_EDGE ? 'ok' : xgDiff < -XG_EDGE ? 'danger' : 'neutral';
  const xpDiff = s.actualPoints - s.expectedPoints;
  const detail = xpDiff > XP_NEAR ? 'Beklenti üstü' : xpDiff < -XP_NEAR ? 'Beklenti altı' : 'Beklentiye yakın';
  const resultWord = s.goalsFor === s.goalsAgainst ? 'Beraberlik' : s.goalsFor > s.goalsAgainst ? 'Galibiyet' : 'Mağlubiyet';

  return {
    decision: plan
      ? {
          title: `${GAME_PLAN_LABELS[plan.plan]} · ${plan.formation}`,
          details: [
            `Pres ${TRI_STATE_LABELS[plan.press]}`,
            `Tempo ${TEMPO_LABELS[plan.tempo]}`,
            `Savunma hattı ${DEFENSIVE_LINE_LABELS[plan.defLine]}`,
            `Pas riski ${PASS_RISK_LABELS[plan.passRisk]}`,
          ],
        }
      : null,
    evidence: [
      { label: 'Gol beklentisi (xG)', value: `${fmt2(s.xgFor)} – ${fmt2(s.xgAgainst)}`, tone: xgTone },
      { label: 'Şut / isabet', value: `${s.shotsFor} / ${s.shotsOnFor} · rakip şut ${s.shotsAgainst}`, tone: 'neutral' },
      { label: 'Topa sahip olma', value: `%${Math.round(s.possessionFor)}`, tone: 'neutral' },
      { label: 'Presle kazanılan top', value: `${s.pressWinsFor} – ${s.pressWinsAgainst}`, tone: s.pressWinsFor > s.pressWinsAgainst ? 'ok' : s.pressWinsFor < s.pressWinsAgainst ? 'danger' : 'neutral' },
      { label: 'Hücum tercihi (kanat / merkez)', value: `${s.wideFor} / ${s.centralFor}`, tone: 'neutral' },
    ],
    outcome: {
      headline: `${resultWord} · beklenen ${fmt2(s.expectedPoints)} puan, alınan ${s.actualPoints}`,
      detail,
      scoreLine: `${s.goalsFor}–${s.goalsAgainst}`,
    },
    caveat: plan
      ? 'Bu tablo planı ve maç verilerini birlikte gösterir; tek maç, planın sonucu nedenlediğinin kanıtı değildir. Rakip, şans ve kadro durumu da sonucu etkiler.'
      : 'Bu maçta kayıtlı bir taktik planı bulunamadı; yalnızca maç verileri gösteriliyor.',
  };
}
