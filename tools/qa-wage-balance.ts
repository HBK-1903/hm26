// Wage generation, legacy candidates and transfer ranges. Synthetic inputs only.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CLUBS, INTERNATIONAL_CLUBS, clubById } from '../src/data/clubs';
import { genAcademyDay, genFreeAgent, genSquad, genYouthRegen } from '../src/data/gen';
import { academyCandidateForOffer, generatedFreeWage, generatedYouthWage, marketFreeSnapshotForOffer, squadWageBase } from '../src/data/wageBalance';
import { comparisonCandidates, currentMarketFreeAgents } from '../src/data/playerComparison';
import { defaultTransferStatus, transferWageDemand, transferWageRange, type TransferContractYears, type TransferPlayerStatus } from '../src/data/transferNegotiation';
import { respondToPlayerWithTone } from '../src/data/transferPresentation';
import type { AcademyIntake, LeagueId, Player } from '../src/types';

const before = JSON.parse(readFileSync(new URL('./fixtures/wage-balance-before.json', import.meta.url), 'utf8'));
const seeds: number[] = before.sample.seeds;
const leagues: LeagueId[] = before.sample.leagues;
const stripWage = (p: Player) => { const { wage: _wage, ...rest } = p; return rest; };
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
let passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => {
  if (ok) passed++; else failures.push(name);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};

const squads = seeds.flatMap((seed) => [...CLUBS, ...INTERNATIONAL_CLUBS].map((club) => genSquad(club, seed)));
const agents = seeds.flatMap((seed) => leagues.flatMap((league) => [0, 1, 7].flatMap((cycle) =>
  Array.from({ length: 12 }, (_, index) => ({ league, player: genFreeAgent(seed + cycle * 977, league, index, 'free') })))));
const youth = seeds.flatMap((seed) => CLUBS.flatMap((club) => [2, 5].flatMap((season) => [0, 1, 5].map((index) =>
  ({ league: club.league, player: genYouthRegen(club, seed, season, index) })))));
const academy = seeds.flatMap((seed) => CLUBS.flatMap((club) => [1, 5].map((level) =>
  ({ league: club.league, players: genAcademyDay(club, seed, 2, level) }))));

// Tur 144: forma numarası (kitNumber) onaylı kadro alanıdır. Maaş ve diğer kadro alanları eski golden ile
// aynı kalmalı (forma numarası hariç); forma numaralı kadro ise ayrı, yenilenmiş golden ile karşılaştırılır.
const withoutKitNumber = (squad: { kitNumber?: number }[]) => squad.map(({ kitNumber, ...rest }) => rest);
check('Önceden oluşturulan 240 kadro maaşları dahil byte-byte aynı (forma numarası hariç)', digest(squads.map(withoutKitNumber)) === before.hash.squadsAllFields, `${squads.length} kadro`);
check('240 kadro forma numaralarıyla birlikte yenilenmiş golden ile aynı', digest(squads) === before.hash.squadsWithKitNumber, `${squads.length} kadro`);
check('432 serbest adayın maaş dışı kimlik ve özellikleri aynı', digest(agents.map(({ player }) => stripWage(player))) === before.hash.freeExceptWage, `${agents.length} aday`);
check('864 yeni sezon gencinin maaş dışı özellikleri aynı', digest(youth.map(({ player }) => stripWage(player))) === before.hash.youthExceptWage, `${youth.length} genç`);
check('288 akademi grubunun maaş dışı özellikleri ve sırası aynı', digest(academy.map(({ players }) => players.map(stripWage))) === before.hash.academyExceptWage, `${academy.length} grup`);
check('Yeni serbest ücretleri her ligde aynı GEN için başlangıç kadrosu ölçeğinde', agents.every(({ league, player }) =>
  player.wage === generatedFreeWage(player.ratings.gen, league) && Math.abs(player.wage - squadWageBase(player.ratings.gen, league)) <= 0.5));
check('Yeni genç ve akademi ücretleri aynı ligde kadro tabanının yaklaşık %80’i',
  youth.every(({ league, player }) => player.wage === generatedYouthWage(player.ratings.gen, league) && Math.abs(player.wage - squadWageBase(player.ratings.gen, league) * 0.8) <= 0.500001)
  && academy.every(({ league, players }) => players.every((player) => player.wage === generatedYouthWage(player.ratings.gen, league))));
check('Yeni ücretler pozitif, tam sayı ve üretim tekrarı deterministik',
  agents.every(({ player }) => Number.isSafeInteger(player.wage) && player.wage > 0)
  && youth.every(({ player }) => Number.isSafeInteger(player.wage) && player.wage > 0)
  && JSON.stringify(genFreeAgent(12345, 'gecit', 0, 'free')) === JSON.stringify(genFreeAgent(12345, 'gecit', 0, 'free'))
  && JSON.stringify(genAcademyDay(CLUBS[0], 12345, 2, 3)) === JSON.stringify(genAcademyDay(CLUBS[0], 12345, 2, 3)));
check('Aynı 70 GEN için lig ve genç ölçekleri sıralı',
  leagues.map((league) => generatedFreeWage(70, league)).join(',') === '109,35,15'
  && leagues.map((league) => generatedYouthWage(70, league)).join(',') === '87,28,12');
const promoted = clubById('denizli_yesilova');
const originalYouth = genYouthRegen(promoted, 12345, 2, 0);
const promotedYouth = genYouthRegen(promoted, 12345, 2, 0, 'zirve');
const originalAcademy = genAcademyDay(promoted, 12345, 2, 3);
const promotedAcademy = genAcademyDay(promoted, 12345, 2, 3, 'zirve');
check('Yükselen kulüpte yeni genç/akademi teklifinin yalnız maaşı yeni lige bağlanır',
  JSON.stringify(stripWage(originalYouth)) === JSON.stringify(stripWage(promotedYouth))
  && promotedYouth.wage === generatedYouthWage(promotedYouth.ratings.gen, 'zirve') && promotedYouth.wage > originalYouth.wage
  && JSON.stringify(originalAcademy.map(stripWage)) === JSON.stringify(promotedAcademy.map(stripWage))
  && promotedAcademy.every((player) => player.wage === generatedYouthWage(player.ratings.gen, 'zirve')));

const comparableSquad = genSquad(promoted, 12345).find((p) => p.ratings.gen === 72)!;
const comparableFree = currentMarketFreeAgents(12345, 0, 'gecit').find((p) => p.ratings.gen === 72)!;
const defaultAsk = transferWageDemand(comparableFree.wage, defaultTransferStatus(comparableFree.ratings.gen), 3);
check('72 GEN önceki 39/311/379 örneği artık 39/36/44',
  comparableSquad.wage === 39 && comparableFree.wage === 36 && defaultAsk === 44,
  `kadro=${comparableSquad.wage}, serbest tabanı=${comparableFree.wage}, yıldız/3 yıl=${defaultAsk} bin/ay`);
check('72 sınırında varsayılan rol ve mevcut katsayılar korunur', defaultTransferStatus(71) === 'ilk11' && defaultTransferStatus(72) === 'yildiz'
  && transferWageDemand(100, 'ilk11', 3) === 108 && transferWageDemand(100, 'yildiz', 3) === 122
  && transferWageDemand(100, 'rotasyon', 5) === 90 && transferWageDemand(100, 'yildiz', 2, true) === 141);

let rangesOk = true, roleOrder = true, timeOrder = true, responseOk = true;
const statuses: TransferPlayerStatus[] = ['rotasyon', 'ilk11', 'yildiz'];
const years: TransferContractYears[] = [2, 3, 4, 5];
for (let reference = 0; reference <= 5000; reference++) {
  const range = transferWageRange(reference);
  const asks = statuses.map((status) => years.map((year) => transferWageDemand(reference, status, year)));
  roleOrder &&= years.every((_, i) => asks[0][i] <= asks[1][i] && asks[1][i] <= asks[2][i]);
  timeOrder &&= asks.every((byYear) => byYear.every((ask, i) => i === 0 || ask <= byYear[i - 1]));
  for (const status of statuses) for (const year of years) for (const leaked of [false, true]) {
    const demand = transferWageDemand(reference, status, year, leaked);
    const bestPossible = demand - Math.floor(demand * 0.03);
    rangesOk &&= Number.isInteger(range.min) && Number.isInteger(range.max) && range.min <= bestPossible && demand <= range.max;
  }
  const baseDemand = transferWageDemand(reference, 'rotasyon', 5);
  const response = respondToPlayerWithTone({ baseDemand, offeredWage: baseDemand, usedDiscount: 0, tone: 'calm', alreadyTried: false, seed: 1, day: 1, playerId: 'range' });
  responseOk &&= response.accepted && response.demand === baseDemand;
}
check('0–5.000 bin referansta her rol/süre/sızıntı ve %3 indirim kaydırıcı aralığında', rangesOk, '5.001 referans × 24 koşul');
check('Rol ve süre sırası tutarlı; tam beklenti sakin teklifte kabul edilir', roleOrder && timeOrder && responseOk);
check('Uzun rotasyon sözleşmesinde eski maaşın altı gerçekten teklif edilebilir', transferWageRange(100).min < transferWageDemand(100, 'rotasyon', 5) && transferWageDemand(100, 'rotasyon', 5) < 100);

const oldFree: Player = before.legacyFreePreviousCycle;
const originalFree = JSON.stringify(oldFree);
const normalizedFree = marketFreeSnapshotForOffer(oldFree, 'gecit');
check('Önceki çevrimde kısa listeye alınmış eski serbest adayın yalnız ücret referansı düzelir',
  normalizedFree.wage === generatedFreeWage(oldFree.ratings.gen, 'gecit') && normalizedFree.wage < oldFree.wage
  && JSON.stringify(stripWage(normalizedFree)) === JSON.stringify(stripWage(oldFree)) && JSON.stringify(oldFree) === originalFree,
  `eski=${oldFree.wage}, yeni=${normalizedFree.wage} bin/ay`);
const oldBosman = { ...oldFree, clubId: 'FA' };
const formerSigning = { ...oldFree, clubId: promoted.id, contractYears: 3 };
const modifiedSnapshot = { ...oldFree, wage: oldFree.wage + 1 };
check('Bosman, imzalı oyuncu ve kullanıcı/kayıtça değiştirilmiş tutar otomatik düşürülmez',
  marketFreeSnapshotForOffer(oldBosman, 'gecit') === oldBosman
  && marketFreeSnapshotForOffer(formerSigning, 'gecit') === formerSigning
  && marketFreeSnapshotForOffer(modifiedSnapshot, 'gecit') === modifiedSnapshot);
const current = { ...oldFree, clubId: 'FA', wage: 444 };
const compared = comparisonCandidates({ squads: { [promoted.id]: [], FA: [current] }, ownClubId: promoted.id, seed: 12345, cycleNo: 0, league: 'gecit', shortlistIds: [oldFree.id], shortlistSnapshots: [oldFree] });
check('Dünya kaydı eski kısa liste anlık görüntüsünden üstündür; Bosman ücreti korunur', compared.find((p) => p.id === oldFree.id)?.wage === 444 && compared.find((p) => p.id === oldFree.id)?.clubId === 'FA');
const comparedLegacy = comparisonCandidates({ squads: { [promoted.id]: [] }, ownClubId: promoted.id, seed: 12345, cycleNo: 0, league: 'gecit', shortlistIds: [oldFree.id], shortlistSnapshots: [oldFree] });
check('Karşılaştırma masası da eski kısa listenin güncel teklif tabanını gösterir', comparedLegacy.find((p) => p.id === oldFree.id)?.wage === normalizedFree.wage);

const oldAcademy: Player[] = before.legacyAcademyCandidates;
const intake: AcademyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: oldAcademy, signed: [], passed: [], signingFees: {} };
const first = oldAcademy[0];
const quoted = academyCandidateForOffer(intake, first, promoted.id, 'gecit');
check('Eski akademi penceresinde yalnız karar verilmemiş teklif düzelir', quoted.wage === generatedYouthWage(first.ratings.gen, 'gecit') && quoted.wage < first.wage
  && JSON.stringify(stripWage(quoted)) === JSON.stringify(stripWage(first)) && intake.candidates[0].wage === first.wage);
check('İmzalı, geçilmiş, farklı kulüplü ve değiştirilmiş akademi kaydı korunur',
  academyCandidateForOffer({ ...intake, signed: [first.id] }, first, promoted.id, 'gecit') === first
  && academyCandidateForOffer({ ...intake, passed: [first.id] }, first, promoted.id, 'gecit') === first
  && academyCandidateForOffer(intake, first, 'another_club', 'gecit') === first
  && academyCandidateForOffer(intake, { ...first, wage: first.wage + 1 }, promoted.id, 'gecit').wage === first.wage + 1);

// Bounded opening-day sample: real initial payroll/caps, local free candidates,
// default role/3-year demand; no financial moves, gameplay or season simulation.
const affordability = leagues.map((league) => {
  let clubs = 0, overCap = 0, oldAffordable = 0, newAffordable = 0, retrograde = 0;
  for (const club of CLUBS.filter((c) => c.league === league)) for (let i = 0; i < 20; i++) {
    const seed = 12345 + i;
    const squad = genSquad(club, seed);
    const room = Math.round(club.wageBudget * 1000) - squad.reduce((sum, player) => sum + player.wage, 0);
    const free = currentMarketFreeAgents(seed, 0, league).filter((p) => !p.foreign);
    const affordable = (old: boolean) => free.some((player) => {
      const base = old ? Math.round(player.ratings.gen ** 2 * 0.06) : player.wage;
      return transferWageDemand(base, defaultTransferStatus(player.ratings.gen), 3) <= room;
    });
    const old = affordable(true), current = affordable(false);
    clubs++; if (room < 0) overCap++; if (old) oldAffordable++; if (current) newAffordable++; if (old && !current) retrograde++;
  }
  return { league, clubs, overCap, oldAffordable, newAffordable, retrograde };
});
check('Başlangıç örnekleminde her ligde daha çok kulüp yerli adaya erişir; var olan tavan korunur',
  affordability.every((item) => item.clubs === 240 && item.newAffordable > item.oldAffordable && item.retrograde === 0), JSON.stringify(affordability));
console.log(`\nWAGE-BALANCE: ${passed}/${passed + failures.length}`);
if (failures.length) process.exitCode = 1;
