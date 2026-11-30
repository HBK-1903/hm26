// Aylık ücretler ₺ bin cinsinden. Başlangıç kadrolarının mevcut ölçeği kayıt
// uyumluluğu için korunur; yeni piyasa/altyapı adayları aynı ölçeği kullanır.
import type { AcademyIntake, LeagueId, Player } from '../types';

const LEAGUE_WAGE_PER_GEN: Record<LeagueId, number> = { zirve: 1.55, gecit: 0.5, kok: 0.22 };

/** Başlangıç kadrosunun, rastgele ±%12,5 uygulanmadan önceki maaş tabanı. */
export function squadWageBase(gen: number, league: LeagueId): number {
  return gen * LEAGUE_WAGE_PER_GEN[league];
}

/** Serbest oyuncu için teklif referansı; sözleşmede rol ve süre ayrıca etkilidir. */
export function generatedFreeWage(gen: number, league: LeagueId): number {
  return Math.max(1, Math.round(squadWageBase(gen, league)));
}

/** Yeni altyapı sözleşmesi, aynı GEN'deki kıdemli kadro tabanının %80'i. */
export function generatedYouthWage(gen: number, league: LeagueId): number {
  return Math.max(1, Math.round(squadWageBase(gen, league) * 0.8));
}

/**
 * Eski kısa liste yalnızca imzalanmamış, piyasada üretilmiş oyuncunun bir
 * anlık görüntüsünü tutabilir. Eski formülle birebir eşleşen bu görüntünün
 * teklif referansını güncelle; canlı dünya oyuncularına ASLA uygulama.
 * Bosman (`FA`) ve önceki kulüp sözleşmeleri mevcut ücretlerini korur.
 */
export function marketFreeSnapshotForOffer(player: Player, league: LeagueId): Player {
  const gen = player.ratings?.gen;
  if (player.clubId !== 'free' || player.contractYears !== 0 || !/^fa_\d+_\d+$/.test(player.id)
    || !Number.isInteger(gen) || player.wage !== Math.round(gen ** 2 * 0.06)) return player;
  return { ...player, wage: generatedFreeWage(gen, league) };
}

/**
 * Kayıtlı eski akademi listesindeki karar verilmemiş adayın teklifini düzelt.
 * İmzalanan/geçilen aday ve olağan dışı veya değiştirilmiş tutar aynen kalır.
 * Çağıran ayrıca oyuncunun dünyada kayıtlı olmadığını kontrol eder.
 */
export function academyCandidateForOffer(intake: AcademyIntake, player: Player, clubId: string, league: LeagueId): Player {
  const gen = player.ratings?.gen;
  if (intake.signed.includes(player.id) || intake.passed.includes(player.id) || player.clubId !== clubId
    || !/^yi_.+_s\d+_\d+$/.test(player.id) || player.contractYears !== 4
    || !Number.isInteger(gen) || player.wage !== Math.round(gen ** 2 * 0.05)) return player;
  return { ...player, wage: generatedYouthWage(gen, league) };
}
