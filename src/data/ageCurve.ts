// HM26 — Pozisyona göre sezon sonu düşüşü (P3).
// Zirveden sonra düşüşün başladığı yaş pozisyona göre değişir. Kanat ve bek oyuncuları hızla,
// stoperler daha geç düşer (Macro-Football yaş-eğrisi analizi). Varsayılan 31, eski davranışla aynıdır:
// 31 yaşındaki ve varsayılan gruptaki bir oyuncu için zar sırası ve düşüş değerleri değişmez.
// Kaleci: oynama süresi temelli bir çalışmada düşüş ~31, etki temelli bir çalışmada zirve 33; 32 bu iki değerin ortasıdır.
import type { PositionGroup } from '../types';

export const DEFAULT_DECLINE_START = 31;

export const DECLINE_START_AGE: Partial<Record<PositionGroup, number>> = {
  WG: 29,
  FB: 30,
  WB: 30,
  AM: 30,
  CB: 32,
  GK: 32,
};

/** P2 — Tam sezon başlangıç sayısı (ilk 11). Bu sayının üstü aynı şekilde 1,0 çarpan alır. */
export const FULL_PLAY_STARTS = 30;

/**
 * P2 — Sezon sonu gelişim çarpanı. `apps` sezondaki ilk 11 başlangıç sayısıdır (playerStats.apps);
 * yedekte kalan genç 0,6 ile gelişir, tam oynayan 1,0 ile. Dakika verisi (değiştiriller dahil) tutulmadığı için
 * yalnızca başlangıçlar kullanılır.
 */
export function playGrowthFactor(apps: number | undefined): number {
  const share = Math.min(1, Math.max(0, (apps ?? 0) / FULL_PLAY_STARTS));
  return 0.6 + 0.4 * share;
}

/** P2 — Sezon sonu gelişim miktarı: taban zar × oynama çarpanı, potansiyel farkını aşmaz. */
export function seasonGrowthAmount(base: number, apps: number | undefined, potentialGap: number): number {
  return Math.min(potentialGap, Math.max(0, Math.round(base * playGrowthFactor(apps))));
}

export function declineStartAge(group: PositionGroup): number {
  return DECLINE_START_AGE[group] ?? DEFAULT_DECLINE_START;
}

/**
 * Sezon sonu gerileme miktarı. `roll` 0–1 arası bir zar fonksiyonudur (eski kodla aynı sırada çağrılır).
 * Dönüş değeri 0 ise düşüş yoktur; eşik öncesi zar çağrılmaz.
 */
export function seasonDecline(age: number, group: PositionGroup, roll: () => number): number {
  const rel = age - declineStartAge(group);
  if (rel < 0) return 0;
  if (rel >= 3) return 2 + Math.floor(roll() * 3);
  if (rel >= 1) return Math.floor(roll() * 2);
  return Math.floor(roll() * 1.4);
}
