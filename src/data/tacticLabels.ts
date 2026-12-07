import type { DefLine, FocusDir, GamePlan, PassRisk, TriState } from '../types';

/** Internal plan IDs are deliberately kept out of screen copy. */
export const GAME_PLAN_LABELS: Readonly<Record<GamePlan, string>> = {
  dengeli: 'Dengeli Oyun',
  posession: 'Topa Sahip Olma',
  yuksekPres: 'Yüksek Pres',
  hizliKontra: 'Hızlı Kontra',
  kanat: 'Kanat Oyunu',
  dusukBlok: 'Düşük Blok',
};

/** Values shared by settings where low/mid/high have the same meaning. */
export const TRI_STATE_LABELS: Readonly<Record<TriState, string>> = {
  low: 'Düşük',
  mid: 'Orta',
  high: 'Yüksek',
};

/** Pace, midfield line and striker support reuse TriState IDs but not meanings. */
export const TEMPO_LABELS: Readonly<Record<TriState, string>> = {
  low: 'Yavaş',
  mid: 'Dengeli',
  high: 'Hızlı',
};

export const MIDFIELD_LINE_LABELS: Readonly<Record<TriState, string>> = {
  low: 'Alçak',
  mid: 'Orta',
  high: 'Yüksek',
};

export const STRIKER_SUPPORT_LABELS: Readonly<Record<TriState, string>> = {
  low: 'Yakın',
  mid: 'Orta',
  high: 'Uzun',
};

export const PASS_RISK_LABELS: Readonly<Record<PassRisk, string>> = {
  safe: 'Güvenli',
  mid: 'Dengeli',
  direct: 'Direkt',
};

export const DEFENSIVE_LINE_LABELS: Readonly<Record<DefLine, string>> = {
  deep: 'Derin',
  normal: 'Normal',
  high: 'Önde',
};

export const ATTACK_DIRECTION_LABELS: Readonly<Record<FocusDir, string>> = {
  left: 'Sol',
  center: 'Merkez',
  right: 'Sağ',
  balanced: 'Dengeli',
};

export function gamePlanLabel(plan: GamePlan): string {
  return GAME_PLAN_LABELS[plan];
}
