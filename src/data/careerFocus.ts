// HM26 — İlk maç rehberi (P1.1) ve kariyer odak kartları (P2.1).
// Saf görünüm modeli: yalnız mevcut kariyer durumundan türetilir; motor veya kayıt şeması değişmez.
import type { Career } from '../types';

export type FirstMatchStepId = 'squad' | 'tactics' | 'training';
export interface FirstMatchStep { id: FirstMatchStepId; label: string; hint: string; done: boolean }
export interface FirstMatchPlan { visible: boolean; steps: FirstMatchStep[]; doneCount: number }

/**
 * İlk lig maçından önce gösterilen kısa görev dizisi. Adımlar yalnız gerçekten yapılan işlerle tamamlanır:
 * kadro ve taktik ekranı açılınca işaretlenir, antrenman odağı kaydedilince tamamlanır.
 * Rehber kapatılınca veya ilk lig maçı oynanınca görünmez.
 */
export function firstMatchPlan(input: { career: Career; leagueMatchesPlayed: number }): FirstMatchPlan {
  const ob = input.career.onboarding ?? {};
  const visible = !input.career.jobSearch && !ob.dismissed && input.leagueMatchesPlayed === 0;
  const steps: FirstMatchStep[] = [
    { id: 'squad', label: 'Kadroyu incele', hint: 'Form, sakatlık ve maaş yükünü gözden geçir.', done: !!ob.squadReviewed },
    { id: 'tactics', label: 'Taktik planını gözden geçir', hint: 'Diziliş ve planı tahtada kontrol et; değiştirmek zorunda değilsin.', done: !!ob.tacticsReviewed },
    { id: 'training', label: 'Antrenman odağını seç', hint: 'Haftalık gelişim odağını belirle.', done: !!input.career.trainingFocus },
  ];
  return { visible, steps, doneCount: steps.filter((step) => step.done).length };
}

export interface FocusCard { id: 'week' | 'month' | 'season'; title: string; body: string; tone: 'info' | 'warn' | 'ok' }

export interface FocusInput {
  unavailablePlayers: number;          // sakat veya cezalı oyuncu sayısı
  nextFixtureDaysLeft: number | null;  // sonraki maça kalan gün (yoksa null)
  nextOpponent: string | null;
  activeProject: { fromTo: string; daysLeft: number } | null;
  academyDeadlineDaysLeft: number | null;
  boardGoal: string | null;
  rank: number | null;                 // güncel lig sırası (henüz maç yoksa null)
  wageRatioPct?: number | null;        // maaş yükü / maaş tavanı yüzdesi (tavan yoksa null)
}

/**
 * En fazla üç odak kartı: bu hafta, bu ay, sezon. Yalnız gerçek durum varsa kart çıkar; boş kart gösterilmez.
 */
export function seasonFocusCards(input: FocusInput): FocusCard[] {
  const cards: FocusCard[] = [];
  if (input.unavailablePlayers > 0) {
    cards.push({ id: 'week', title: 'Bu hafta', tone: 'warn', body: `${input.unavailablePlayers} oyuncu sakat veya cezalı; kadro uygunluğunu kontrol et.` });
  } else if (input.nextFixtureDaysLeft !== null && input.nextFixtureDaysLeft <= 7) {
    const opp = input.nextOpponent ? ` ${input.nextOpponent} maçına` : ' maçına';
    const when = input.nextFixtureDaysLeft === 0 ? 'bugün çıkılacak' : `${input.nextFixtureDaysLeft} gün kaldı`;
    cards.push({ id: 'week', title: 'Bu hafta', tone: 'info', body: input.nextFixtureDaysLeft === 0 ? `${opp.trim() || 'Maç'} ${when}.` : `${opp} ${when}.` });
  }
  // "Bu ay" slotu tek kart taşır. Öncelik: maaş tavanı aşımı > tesis projesi > akademi süresi > yaklaşan maaş tavanı.
  const wage = input.wageRatioPct ?? null;
  // Tavan aşımında oran ondalıklı gösterilir (100,4 → "%100" yanıltıcı olmasın).
  const pct = wage === null ? '' : wage > 100 ? wage.toFixed(1).replace('.', ',') : String(Math.round(wage));
  if (wage !== null && wage > 100) {
    cards.push({ id: 'month', title: 'Bu ay', tone: 'warn', body: `Maaş yükü bütçe tavanının %${pct}'i; yenileme ve maaş kararlarını gözden geçir.` });
  } else if (input.activeProject) {
    cards.push({ id: 'month', title: 'Bu ay', tone: 'info', body: `${input.activeProject.fromTo} tesis projesi · ${input.activeProject.daysLeft} gün kaldı.` });
  } else if (input.academyDeadlineDaysLeft !== null && input.academyDeadlineDaysLeft <= 10) {
    cards.push({ id: 'month', title: 'Bu ay', tone: 'warn', body: `Akademi adaylarının teklif süresi ${input.academyDeadlineDaysLeft} gün sonra doluyor.` });
  } else if (wage !== null && wage > 90) {
    cards.push({ id: 'month', title: 'Bu ay', tone: 'warn', body: `Maaş yükü tavanın %${pct}'ine ulaştı; yeni sözleşmelerde pay daralıyor.` });
  }
  if (input.rank !== null) {
    const goal = input.boardGoal ? `Hedef: ${input.boardGoal}` : 'Yönetim hedefi henüz tanımlı değil';
    cards.push({ id: 'season', title: 'Sezon hedefi', tone: 'ok', body: `${goal} · şu an ${input.rank}. sıra.` });
  }
  return cards.slice(0, 3);
}
