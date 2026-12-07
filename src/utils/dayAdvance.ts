// HM26 — Gün ilerletme özeti yardımcıları (boş günleri sessiz geçirir, "maça kadar" akışını durdurur)
// Motor sonucu değişmez: yalnızca arayüzün hangi özet satırlarını göstereceğine ve otomatik ilerletmenin
// ne zaman duracağına karar verir.

/** Her gün üretilen, tek başına bir karar veya olay gerektirmeyen rutin satırlar. */
const ROUTINE_DAY_NOTE = /^(Yeni gün:|Piyasa yenilendi|Nakit akışı:)/;

/** Özet satırlarından yalnızca oyuncunun dikkat etmesi gerekenleri döndürür. */
export function notableDayNotes(summary: readonly string[]): string[] {
  return summary.filter((line) => line.trim().length > 0 && !ROUTINE_DAY_NOTE.test(line.trim()));
}

/** "Maça kadar ilerle" için en fazla bu kadar gün tek seferde işlenir (güvenlik sınırı). */
export const AUTO_ADVANCE_DAY_LIMIT = 45;

export interface AutoAdvanceRun {
  steps: number;
  notes: string[];
  newMessages: number;
}

export type AutoAdvanceStop =
  | { kind: 'continue' }
  | { kind: 'stop'; reason: 'blocked' | 'message' | 'notable' | 'match-day' | 'limit' | 'user' | 'situation' };

/**
 * Bir gün işlendikten sonra otomatik ilerletmenin devam edip etmeyeceğine karar verir.
 * Kritik karar, yeni ileti, olağandışı özet veya maç günü durdurur; boş günler sessizce geçer.
 */
export function decideAutoAdvance(input: {
  blocked: boolean;
  newMessages: number;
  notableCount: number;
  daysLeftAfterStep: number;
  steps: number;
}): AutoAdvanceStop {
  if (input.blocked) return { kind: 'stop', reason: 'blocked' };
  if (input.newMessages > 0) return { kind: 'stop', reason: 'message' };
  if (input.notableCount > 0) return { kind: 'stop', reason: 'notable' };
  if (input.daysLeftAfterStep <= 0) return { kind: 'stop', reason: 'match-day' };
  if (input.steps >= AUTO_ADVANCE_DAY_LIMIT) return { kind: 'stop', reason: 'limit' };
  return { kind: 'continue' };
}

export const AUTO_STOP_TEXT: Record<Exclude<AutoAdvanceStop, { kind: 'continue' }>['reason'], string> = {
  blocked: 'Bugün bir karar veya maç bekliyor; ilerleme durdu.',
  message: 'Yeni bir ileti geldi; gelen kutusunda okuyabilirsin.',
  notable: 'Dikkat gerektiren bir gelişme var.',
  'match-day': 'Maç gününe ulaştın; Maç Merkezine geçebilirsin.',
  limit: 'Tek seferde en fazla 45 gün işlenir; kalan günler için tekrar dene.',
  user: 'İlerletme sen durdurdun.',
  situation: 'Devam eden bir maç, kariyer durumu veya sezon sonu olduğu için ilerleme durdu.',
};
