// Gelişim dalgası denetimi (P1 potansiyel yumuşak tavanı ve azalan getiri, P3 pozisyona göre düşüş,
// P4 akademi potansiyel aralığı). Saf fonksiyonlar; tarayıcı gerektirmez.
// Çalıştırma: npx tsx tools/qa-development-wave.ts
import { CLUBS } from '../src/data/clubs';
import { genSquad, genAcademyDay, mulberry32 } from '../src/data/gen';
import { applyTrainingWeek, potentialOverFactor, ratingGainFactor } from '../src/data/training';
import { declineStartAge, seasonDecline, playGrowthFactor, seasonGrowthAmount } from '../src/data/ageCurve';
import type { Player } from '../src/types';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

// ---- P1: potansiyel tavanı ve azalan getiri ----
check('P1 potansiyel altında/eşitken gelişim çarpanı 1', potentialOverFactor(70, 72) === 1 && potentialOverFactor(72, 72) === 1);
check('P1 potansiyelin 1–2 puan üstü çarpan 0,5', potentialOverFactor(73, 72) === 0.5 && potentialOverFactor(74, 72) === 0.5);
check('P1 potansiyelin 3+ puan üstü çarpan 0,25', potentialOverFactor(75, 72) === 0.25);
check('P1 azalan getiri eşikleri (70/80/90)', ratingGainFactor(65) === 1 && ratingGainFactor(75) === 0.85 && ratingGainFactor(85) === 0.6 && ratingGainFactor(92) === 0.35);

// Aynı kadro kopyaları: potansiyel üstü (aşılmış) grup ile potansiyel altı grup, 43 hafta
const base = genSquad(CLUBS[0], 4242).filter((p) => p.age <= 22 && p.ratings.gen < 85).slice(0, 4);
const clone = (potential: (p: Player) => number, n: number): Player[] => {
  const out: Player[] = [];
  for (let c = 0; c < n; c++) for (const p of base) out.push({ ...p, id: `${p.id}_c${c}`, injuredDays: 0, potential: potential(p) });
  return out;
};
const runSeason = (squad: Player[]) => {
  let improved = 0; const notes: string[] = [];
  for (let w = 1; w <= 43; w++) {
    const res = applyTrainingWeek(squad, { area: 'Hücum', intensity: 'normal', sinceDay: 0 }, 3, 777, w * 7);
    improved += res.improved; notes.push(...res.noteLines);
  }
  return { improved, notes };
};
const over = runSeason(clone((p) => p.ratings.gen - 3, 60));
const under = runSeason(clone((p) => p.ratings.gen + 15, 60));
check('P1 potansiyeli aşmış oyuncular daha az gelişir', over.improved < under.improved * 0.75,
  `üstünde ${over.improved} · altında ${under.improved}`);
const crossing = runSeason(clone((p) => p.ratings.gen, 60));
check('P1 potansiyel aşılınca haftalık metin bunu söyler', crossing.notes.some((n) => n.includes('potansiyelini aştı')));
const again = runSeason(clone((p) => p.ratings.gen, 60));
check('P1 aynı girdi aynı sonucu verir (determinizm)', again.improved === crossing.improved && again.notes.join('|') === crossing.notes.join('|'));

// ---- P3: pozisyona göre düşüş ----
const oldDrop = (age: number, roll: () => number) => (age >= 34 ? 2 + Math.floor(roll() * 3) : age >= 32 ? Math.floor(roll() * 2) : Math.floor(roll() * 1.4));
let same = true;
for (let seed = 1; seed <= 50 && same; seed++) {
  const r1 = mulberry32(seed * 31), r2 = mulberry32(seed * 31);
  for (let age = 31; age <= 36; age++) if (oldDrop(age, r1) !== seasonDecline(age, 'DM', r2)) same = false;
}
check('P3 varsayılan pozisyon (DM) eski düşüşle birebir aynı', same);
check('P3 kanat 29 yaşında düşmeye başlar, stoper 31 yaşında başlamaz',
  declineStartAge('WG') === 29 && declineStartAge('CB') === 32 && seasonDecline(31, 'CB', () => 0.99) === 0);
check('P3 kanat 31 yaşında düşer (rel 2)', seasonDecline(31, 'WG', () => 0.99) === 1);

// ---- P2: oynama payına göre sezon sonu gelişimi ----
check('P2 oynama çarpanı: yedek 0,6, tam oynayan 1,0', playGrowthFactor(0) === 0.6 && playGrowthFactor(undefined) === 0.6 && playGrowthFactor(30) === 1 && playGrowthFactor(60) === 1);
check('P2 yarım sezon başlangıcı 0,8 çarpan', Math.abs(playGrowthFactor(15) - 0.8) < 1e-9);
check('P2 tam oynayan oyuncuda eski gelişim birebir korunur', [1, 2, 3].every((b) => seasonGrowthAmount(b, 30, 10) === b));
check('P2 yedek genç yavaşlar ama tamamen durmaz', seasonGrowthAmount(3, 0, 10) === 2 && seasonGrowthAmount(1, 0, 10) === 1);
check('P2 potansiyel farkını aşmaz', seasonGrowthAmount(3, 30, 1) === 1 && seasonGrowthAmount(3, 30, 0) === 0);
check('P3 kaleci düşüş başlangıcı 32 (kaynaklı orta değer)', declineStartAge('GK') === 32);

// ---- P4: akademi potansiyel aralığı ----
const lvl = 3, center = 8 + lvl * 2;
const deltas = new Set<number>();
let inRange = true, deterministic = true;
for (let season = 1; season <= 5; season++) for (const club of CLUBS.slice(0, 10)) {
  const a = genAcademyDay(club, 12345, season, lvl);
  const b = genAcademyDay(club, 12345, season, lvl);
  if (a.map((p) => p.potential).join() !== b.map((p) => p.potential).join()) deterministic = false;
  for (const p of a) {
    const d = p.potential - p.ratings.gen;
    deltas.add(d);
    const clamped = p.potential === p.ratings.gen || p.potential === 96;
    if (!clamped && (d < center - 4 || d > center + 4)) inRange = false;
  }
}
check('P4 akademi potansiyeli tohumla belirlenir (aynı girdi aynı çıktı)', deterministic);
check('P4 akademi potansiyeli 8+2·seviye ±4 aralığında', inRange);
check('P4 farklı oyuncularda farklı potansiyel aralığı görülür', deltas.size >= 3, `farklı fark: ${deltas.size}`);

console.log(`\nDEVELOPMENT-WAVE: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
