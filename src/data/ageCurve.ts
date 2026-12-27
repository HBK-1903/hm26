// HM26 — Pozisyona göre sezon sonu düşüşü (P3).
// Zirveden sonra düşüşün başladığı yaş pozisyona göre değişir. Kanat ve bek oyuncuları hızla,
// stoperler daha geç düşer (Macro-Football yaş-eğrisi analizi). Varsayılan 31, eski davranışla aynıdır:
// 31 yaşındaki ve varsayılan gruptaki bir oyuncu için zar sırası ve düşüş değerleri değişmez.
// GK eğrisi için güvenilir bir kaynak bulunamadı; 32 bir varsayımdır ve oynanış verisiyle doğrulanmalıdır.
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
