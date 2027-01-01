// HM26 — Yardımcı antrenör önerisi saf kural QA (Tur 147).
// Çalıştırma: npx tsx tools/qa-assistant-coach.ts
// Kontroller: geçerlilik (11 tekil, uygun oyuncu, bench sınırı), determinizm, mevki disiplini,
// kondisyon etkisi ve otomatik 11'den gerçekten farklı bir çıktı (çok sayıda kulüp × seed × formasyon üzerinde).
import { assistantLineup, assistantBoardIds, differingEngineSlots, starterOffersForBench, ASSISTANT_BENCH_SIZE } from '../src/engine/assistantCoach';
import { autoLineup } from '../src/engine/profiles';
import { canSlotGroup } from '../src/engine/tacticsStudio';
import { genSquad } from '../src/data/gen';
import { CLUBS } from '../src/data/clubs';
import type { Formation, Player } from '../src/types';

const canonicalGroup = (g: string) => g as any;
const FORMS: Formation[] = ['4-3-3', '4-2-3-1', '4-4-2', '4-1-4-1', '3-5-2', '5-3-2'];
const SEEDS = [0, 12345, 20260803];
let passed = 0, failed = 0;
const check = (name: string, cond: boolean, detail = '') => {
  cond ? passed++ : failed++;
  console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

let cases = 0, invalid = 0, nondet = 0, oopSlots = 0, totalSlots = 0, identical = 0, totalDiff = 0, benchBad = 0, unfitStarter = 0;
for (const club of CLUBS) for (const seed of SEEDS) {
  const squad = genSquad(club, seed);
  for (const formation of FORMS) {
    cases++;
    const a = assistantLineup({ squad, formation });
    const b = assistantLineup({ squad, formation });
    if (JSON.stringify(a) !== JSON.stringify(b)) nondet++;
    const ids = a.xi.map((p) => p.playerId);
    if (ids.length !== 11 || new Set(ids).size !== 11) invalid++;
    const byId = new Map(squad.map((p) => [p.id, p]));
    for (const pick of a.xi) {
      const p = byId.get(pick.playerId)!;
      if (p.injuredDays > 0 || p.suspendedMatches > 0) invalid++;
      if (p.fitness < 40) unfitStarter++;
      totalSlots++;
      if (!canSlotGroup(pick.slotGroup, p)) oopSlots++;
    }
    const benchIds = a.bench.map((b2) => b2.playerId);
    if (benchIds.length > ASSISTANT_BENCH_SIZE || benchIds.some((id) => ids.includes(id)) || new Set(benchIds).size !== benchIds.length) benchBad++;
    const auto = autoLineup(squad, formation).slots.map((s) => s.player.id);
    const diff = differingEngineSlots(ids, auto).length;
    totalDiff += diff;
    if (diff === 0) identical++;
  }
}
check('Her kulüp × seed × formasyonda 11 tekil oyuncu, sakat/cezalı yok', invalid === 0, `${cases} kadro-diziliş; geçersiz=${invalid}`);
check('Kondisyonu 40 altındakiler ilk 11\'de yok', unfitStarter === 0, `ihlal=${unfitStarter}`);
check('Yedekler 11 dışından, en fazla 9 kişi, tekrarsız', benchBad === 0, `ihlal=${benchBad}`);
check('Öneri deterministik (aynı girdi, aynı çıktı)', nondet === 0, `farklı çıktı=${nondet}`);
const oopRate = oopSlots / totalSlots;
check('Mevki dışı yuva oranı %2 altında', oopRate < 0.02, `${oopSlots}/${totalSlots} = %${(oopRate * 100).toFixed(2)}`);
const identicalRate = identical / cases;
check('Öneri otomatik 11\'den ayrı bir çıktı üretir (aynı kadro oranı %5 altında)', identicalRate < 0.05, `aynı=${identical}/${cases} (%${(identicalRate * 100).toFixed(1)}); ortalama farklı yuva=${(totalDiff / cases).toFixed(2)}`);

// Kondisyon etkisi: aynı yetenekteki iki oyuncudan yorgun olan, sahadaki yerini dinç klona bırakmalı.
{
  const base = genSquad(CLUBS[0], 12345);
  const starter = assistantLineup({ squad: base, formation: '4-4-2' }).xi.find((p) => p.slotGroup === 'CM')!;
  const s = base.find((p) => p.id === starter.playerId)!;
  const tired = base.map((p) => (p.id === s.id ? { ...p, fitness: 40 } : p));
  const clone: Player = { ...s, id: `${s.id}-klon`, name: 'Klon Oyuncu', fitness: 99, injuredDays: 0, suspendedMatches: 0 };
  const after = assistantLineup({ squad: [...tired, clone], formation: '4-4-2' });
  const afterIds = after.xi.map((p) => p.playerId);
  check('Yorgun (%40) oyuncu yerine aynı nitelikte dinç klon önerilir', afterIds.includes(clone.id) && !afterIds.includes(s.id), `klon=${afterIds.includes(clone.id)} yorgun=${afterIds.includes(s.id)}`);
}

// Tahta dönüşümü: öneri 11'i tahta sırasına çevirince her yuva dolu ve motor sırasıyla tutarlı.
{
  const squad = genSquad(CLUBS[1], 0);
  const lineup = assistantLineup({ squad, formation: '4-2-3-1' });
  const board = assistantBoardIds(lineup);
  check('Öneri tahta sırasına çevrilir: 11 dolu yuva', board.length === 11 && board.every((id) => !!id), `dolu=${board.filter(Boolean).length}`);
}

// Yedek→ilk 11 önerisi: saf, deterministik, ≤3 aday, yalnız uyan ve daha iyi yuvalar.
{
  let offerCases = 0, offerBad = 0, offerNondet = 0, offerNone = 0;
  for (const club of CLUBS.slice(0, 12)) for (const seed of SEEDS) {
    const squad = genSquad(club, seed);
    for (const formation of FORMS) {
      const lineup = assistantLineup({ squad, formation });
      const byId = new Map(squad.map((p) => [p.id, p]));
      const starters = lineup.xi.map((pick) => ({ index: pick.engineIndex, player: byId.get(pick.playerId)!, slotGroup: pick.slotGroup as any }));
      const bench = squad.find((p) => !lineup.xi.some((x) => x.playerId === p.id) && p.injuredDays <= 0 && p.suspendedMatches <= 0 && p.fitness >= 40);
      if (!bench) continue;
      offerCases++;
      const a = starterOffersForBench({ bench, starters: starters.map((s2) => ({ ...s2, slotGroup: canonicalGroup(s2.slotGroup) })) });
      const b = starterOffersForBench({ bench, starters: starters.map((s2) => ({ ...s2, slotGroup: canonicalGroup(s2.slotGroup) })) });
      if (JSON.stringify(a) !== JSON.stringify(b)) offerNondet++;
      if (a.length === 0) offerNone++;
      const compatible = starters.filter((s2) => canSlotGroup(s2.slotGroup, bench)).length;
      const ok = a.length === Math.min(3, compatible) && a.every((o) => o.benchId === bench.id && starters.some((s2) => s2.index === o.index && s2.player.id === o.starterId && canSlotGroup(s2.slotGroup, bench)));
      if (!ok) offerBad++;
    }
  }
  check('Yedek→ilk 11 önerisi: uyumlu yuvalardan en fazla 3 aday, geçerli kimlik', offerBad === 0, `${offerCases} vaka; ihlal=${offerBad}`);
  check('Yedek→ilk 11 önerisi deterministik', offerNondet === 0, `farklı çıktı=${offerNondet}`);
  check('Uyumlu ilk 11 yuvası varsa yedek için en az bir aday çıkar', offerNone === 0, `adaysız=${offerNone}/${offerCases}`);
}

console.log(`\nASSISTANT-COACH: ${passed} geçti, ${failed} başarısız`);
process.exit(failed ? 1 : 0);
