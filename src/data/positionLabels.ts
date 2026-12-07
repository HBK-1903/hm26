import type { PositionGroup } from '../types';

/** The only user-facing names for the match engine's natural-position groups. */
export const POSITION_GROUPS = ['GK', 'CB', 'FB', 'WB', 'DM', 'CM', 'AM', 'WG', 'ST'] as const satisfies readonly PositionGroup[];

export const POSITION_LABELS: Readonly<Record<PositionGroup, string>> = {
  GK: 'Kaleci',
  CB: 'Stoper',
  FB: 'Bek',
  WB: 'Kanat bek',
  DM: 'Ön libero',
  CM: 'Merkez orta saha',
  AM: 'Ofansif orta saha',
  WG: 'Kanat',
  ST: 'Santrfor',
};

/** Compact Turkish tags are shared by tight layouts such as filters and pitch markers. */
export const POSITION_SHORT_LABELS: Readonly<Record<PositionGroup, string>> = {
  GK: 'KL',
  CB: 'STP',
  FB: 'BK',
  WB: 'KB',
  DM: 'DOS',
  CM: 'MOS',
  AM: 'OOS',
  WG: 'KNT',
  ST: 'SN',
};

export const TACTICAL_SLOT_GROUPS = ['FB/WB', 'DM/CM', 'WG/AM', 'WG/CM'] as const;
export type TacticalSlotGroup = PositionGroup | typeof TACTICAL_SLOT_GROUPS[number];

const COMBINED_SLOT_LABELS: Readonly<Record<typeof TACTICAL_SLOT_GROUPS[number], string>> = {
  'FB/WB': 'Bek / kanat bek',
  'DM/CM': 'Ön libero / merkez orta saha',
  'WG/AM': 'Kanat / ofansif orta saha',
  'WG/CM': 'Kanat / merkez orta saha',
};

function isPositionGroup(group: string): group is PositionGroup {
  return Object.prototype.hasOwnProperty.call(POSITION_LABELS, group);
}

/** Safe fallback prevents a corrupt or new internal identifier leaking into UI copy. */
export function positionLabel(group: PositionGroup | string | null | undefined): string {
  return typeof group === 'string' && isPositionGroup(group) ? POSITION_LABELS[group] : 'Mevki bilgisi yok';
}

/** Compact counterpart of positionLabel; unknown values are never echoed verbatim. */
export function positionShortLabel(group: PositionGroup | string | null | undefined): string {
  return typeof group === 'string' && isPositionGroup(group) ? POSITION_SHORT_LABELS[group] : '—';
}

/** Human-readable compatibility requirement for a formation-board slot. */
export function tacticalSlotLabel(group: TacticalSlotGroup | string | null | undefined): string {
  if (typeof group !== 'string') return 'Mevki bilgisi yok';
  if (Object.prototype.hasOwnProperty.call(COMBINED_SLOT_LABELS, group)) {
    return COMBINED_SLOT_LABELS[group as keyof typeof COMBINED_SLOT_LABELS];
  }
  return positionLabel(group);
}

/** Compact counterpart used only when the layout cannot fit full position names. */
export function tacticalSlotShortLabel(group: TacticalSlotGroup | string | null | undefined): string {
  if (typeof group !== 'string') return '—';
  if (group.includes('/')) return group.split('/').map(positionShortLabel).join('/');
  return positionShortLabel(group);
}
