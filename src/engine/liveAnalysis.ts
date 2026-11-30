// Read-only, short-window observations from completed engine facts. These do
// not issue commands, consume RNG, or introduce anything into a saved career.
import type { TacticPlan } from '../types';
import { isActiveOnPitch, type LineupSlot } from './profiles';
import type { CoreMatchEvent, MatchSide } from './core/types';

export interface LiveObservation {
  key: 'shots' | 'press' | 'fitness' | 'numbers' | 'cards';
  text: string;
}

export function buildLiveObservations(args: {
  events: readonly CoreMatchEvent[];
  side: MatchSide;
  second: number;
  slots: readonly LineupSlot[];
  opponentSlots: readonly LineupSlot[];
  tactic: TacticPlan;
  pumpActive: boolean;
  suggestionsEnabled: boolean;
}): LiveObservation[] {
  const start = Math.max(0, args.second - 15 * 60);
  const recent = args.events.filter((event) => event.second >= start && event.second <= args.second);
  const shots = recent.filter((event) => event.type === 'SHOT');
  const ownShots = shots.filter((event) => event.side === args.side).length;
  const opponentShots = shots.length - ownShots;
  const shotAdvice = args.suggestionsEnabled && opponentShots >= 3 && opponentShots >= ownShots + 2
    ? ' Savunma çizgini ve pres tercihini gözden geçirebilirsin.' : '';
  const observations: LiveObservation[] = [{
    key: 'shots',
    text: `Son 15 dakika: takımın ${ownShots}, rakip ${opponentShots} şut denemesi yaptı.${shotAdvice}`,
  }];

  const pressWins = recent.filter((event) => event.type === 'PRESS_RECOVERY' && event.side === args.side).length;
  // Historical rules do not always have press facts; never invent a zero.
  if (pressWins > 0) observations.push({ key: 'press', text: `Son 15 dakikada takımın ${pressWins} kez presle top kazandı.` });

  const active = args.slots.filter(isActiveOnPitch);
  const opponentActive = args.opponentSlots.filter(isActiveOnPitch);
  if (active.length !== opponentActive.length) {
    const advice = args.suggestionsEnabled && active.length < opponentActive.length ? ' Dizilişini ve orta saha dengesini değerlendirebilirsin.' : '';
    observations.push({ key: 'numbers', text: `Sahada takımın ${active.length}, rakip ${opponentActive.length} oyuncuyla oynuyor.${advice}` });
  }

  const tired = active.filter((slot) => slot.slotGroup !== 'GK' && slot.liveFitness < 70).length;
  if (tired > 0 && (args.tactic.press === 'high' || args.pumpActive)) {
    const reason = args.pumpActive
      ? 'Aktif “Yüklenin” talimatı kondisyon tüketimini artırır.'
      : 'Yüksek pres kondisyon tüketimini artırır.';
    const advice = args.suggestionsEnabled ? ' Presi veya oyuncu değişikliklerini değerlendirebilirsin.' : '';
    observations.push({ key: 'fitness', text: `${tired} saha oyuncusunun kondisyonu %70'in altında. ${reason}${advice}` });
  }
  const booked = active.filter((slot) => slot.yellows > 0).length;
  if (booked > 0) {
    const advice = args.suggestionsEnabled ? ' Değişiklikleri değerlendirirken kartları da hesaba katabilirsin.' : '';
    observations.push({ key: 'cards', text: `Sahada ${booked} sarı kartlı oyuncun var.${advice}` });
  }
  return observations;
}
