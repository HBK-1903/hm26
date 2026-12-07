// HM26 — Maç kadrosunda "Doğal mevki" ile "Maç görevi"ni ayırır (ikisi farklı kavramdır; motor etkisi yoktur).
import { positionLabel } from '../../data/positionLabels';
import type { Player } from '../../types';

export const matchPositionDetails = (player: Pick<Player, 'group'>, slotGroup: string) =>
  `Doğal mevki: ${positionLabel(player.group)} · Maç görevi: ${positionLabel(slotGroup)}`;
