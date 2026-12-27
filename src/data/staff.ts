// Yardımcı kadro (Tur 132E): salt sunum. Kadro, ad ve kıdem kulüp kimliğinden deterministik olarak türetilir.
// Bu modül rastgelelik ya da saat kullanmaz; kayıt şemasına ve motora dokunmaz.
import type { Club } from '../types';
import { MALE_FIRST, SURNAME, isBlacklistedName } from './names';

export type StaffRole = 'assistant' | 'goalkeeperCoach' | 'physio' | 'analyst';

export const STAFF_ROLES: { id: StaffRole; label: string }[] = [
  { id: 'assistant', label: 'Asistan' },
  { id: 'goalkeeperCoach', label: 'Kaleci antrenörü' },
  { id: 'physio', label: 'Fizyoterapist' },
  { id: 'analyst', label: 'Analist' },
];

export interface StaffMember { role: StaffRole; roleLabel: string; name: string; yearsAtClub: number }

/** FNV-1a 32-bit: a stable string hash. Only used for presentation; it never touches the match or career RNG. */
export function staffHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function staffName(seed: string): string {
  // Walk the hash forward until the pair is not a blacklisted real name (the list is short, so this ends quickly).
  for (let k = 0; k < 16; k += 1) {
    const h = staffHash(`${seed}:${k}`);
    const name = `${MALE_FIRST[h % MALE_FIRST.length]} ${SURNAME[Math.floor(h / MALE_FIRST.length) % SURNAME.length]}`;
    if (!isBlacklistedName(name)) return name;
  }
  return MALE_FIRST[0];
}

/** The four support-staff members of a club. Same club, same staff, in every career and every session. */
export function clubStaff(club: Pick<Club, 'id'>): StaffMember[] {
  return STAFF_ROLES.map((r) => ({
    role: r.id,
    roleLabel: r.label,
    name: staffName(`staff:${club.id}:${r.id}`),
    yearsAtClub: 1 + (staffHash(`years:${club.id}:${r.id}`) % 9),
  }));
}
