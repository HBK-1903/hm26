// Maç motoru kalibrasyon raporu (E1) ve Poisson kıyası (E4).
// Hedefler oyunun tasarım hedefleridir; gerçek bir ligin birebir kopyası değildir. Aralıklar, açık kaynak
// bir futbol yöneticisi oyununun kalibrasyon tablosundan alınmıştır (github.com/Efe-Berberoglu/Football-Coach-Simulation).
// Rapor bilgilendiricidir; varsayılan olarak başarısızlıkta çıkış kodu 0 döner.
//   npx tsx tools/qa-match-calibration.ts                    → rapor
//   HM26_CALIBRATION_N=3000 npx tsx tools/qa-match-calibration.ts  → daha büyük örneklem
//   HM26_CALIBRATION_STRICT=1 npx tsx tools/qa-match-calibration.ts → hedef dışı ölçüt varsa çıkış 1
// Not: maç seçenekleri (goalPace, randomness, weather) `as any` ile geçilir; ölçüm betiğiyle aynıdır.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { simulateMatch, aiDefaultTactic } from '../src/engine/engine';

const N = Number(process.env.HM26_CALIBRATION_N ?? 1500);
const WORLD = 20260803;

type Metric = { name: string; value: number; lo?: number; hi?: number; unit?: string };
const stats = { matches: 0, goals: 0, home: 0, draw: 0, away: 0, zero: 0, corners: 0, yellows: 0, reds: 0 };
const totals: number[] = [];

for (let i = 0; i < N; i++) {
  const a = CLUBS[(i * 7) % CLUBS.length], b = CLUBS[(i * 13 + 5) % CLUBS.length];
  if (a.id === b.id) continue;
  const r = simulateMatch({
    homeClub: a, awayClub: b, homeSquad: genSquad(a, WORLD), awaySquad: genSquad(b, WORLD),
    homeTactic: aiDefaultTactic(a, b, b.strength), awayTactic: aiDefaultTactic(b, a, a.strength),
    seed: 7000 + i, goalPace: 'dengeli', randomness: 'normal', weather: 'acik',
  } as any);
  const s = r.stats as any;
  stats.matches++;
  const total = s.hg + s.ag;
  stats.goals += total; totals.push(total);
  if (s.hg > s.ag) stats.home++; else if (s.hg === s.ag) stats.draw++; else stats.away++;
  if (total === 0) stats.zero++;
  stats.corners += s.cornersH + s.cornersA;
  stats.yellows += s.yellowH + s.yellowA;
  stats.reds += s.redH + s.redA;
}

const m = stats.matches;
const mean = stats.goals / m;
const variance = totals.reduce((acc, x) => acc + (x - mean) ** 2, 0) / m;
const pct = (x: number) => (100 * x) / m;

const design: Metric[] = [
  { name: 'Gol (maç başına)', value: mean, lo: 2.5, hi: 3.1 },
  { name: 'Ev sahibi galibiyeti', value: pct(stats.home), lo: 42.5, hi: 47.5, unit: '%' },
  { name: 'Beraberlik', value: pct(stats.draw), lo: 23.5, hi: 28.5, unit: '%' },
  { name: 'Deplasman galibiyeti', value: pct(stats.away), lo: 26.5, hi: 31.5, unit: '%' },
  { name: '0-0 oranı', value: pct(stats.zero), lo: 6, hi: 8, unit: '%' },
  { name: 'Korner (iki takım, maç başına)', value: stats.corners / m, lo: 9, hi: 11 },
  { name: 'Sarı kart (iki takım, maç başına)', value: stats.yellows / m, lo: 4.0, hi: 4.8 },
  { name: 'Kırmızı kart (iki takım, maç başına)', value: stats.reds / m, lo: 0.1, hi: 0.2 },
];

// E4: gol toplamı Poisson ile karşılaştırılır. Poisson'da varyans/ortalama = 1 ve 0-0 oranı e^(−λ) olmalıdır.
const poissonZero = Math.exp(-mean) * 100;
const info: Metric[] = [
  { name: 'Gol varyansı / ortalaması (Poisson = 1)', value: variance / mean },
  { name: '0-0 oranı, Poisson beklentisi', value: poissonZero, unit: '%' },
];

console.log(`MAÇ KALİBRASYONU · ${m} maç · tohum ${WORLD} · çiftler i*7 / i*13+5`);
console.log('');
let outside = 0;
for (const x of design) {
  const ok = (x.lo === undefined || x.value >= x.lo) && (x.hi === undefined || x.value <= x.hi);
  if (!ok) outside++;
  const range = `${x.lo ?? ''}–${x.hi ?? ''}${x.unit ?? ''}`;
  console.log(`${ok ? '✅' : '❌'} ${x.name.padEnd(42)} ${x.value.toFixed(2).padStart(7)}${x.unit ?? ''}   hedef ${range}`);
}
console.log('');
console.log('Poisson kıyası (bilgi):');
for (const x of info) console.log(`   ${x.name.padEnd(42)} ${x.value.toFixed(2).padStart(7)}${x.unit ?? ''}`);
console.log('');
console.log(`KALİBRASYON: ${design.length - outside}/${design.length} hedef içinde`);
if (process.env.HM26_CALIBRATION_STRICT === '1' && outside > 0) process.exitCode = 1;
