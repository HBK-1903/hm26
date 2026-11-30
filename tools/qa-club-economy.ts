// Deterministic league/cash-flow checks plus a bounded fixed-roster opening projection.
// The projection is not a played season, financial forecast, or long-term balance proof.
import { CLUBS, clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { currentMarketFreeAgents } from '../src/data/playerComparison';
import { defaultTransferStatus, transferWageDemand } from '../src/data/transferNegotiation';
import { buildCup, buildFriendlies, buildLeagueFixtures } from '../src/data/calendar';
import { balanceM, matchdayGate } from '../src/data/clubDevelopment';
import { clubWithLeagueEconomy, leagueWageBudgetB, monthlyClubFinance, startingWageBudgetB } from '../src/data/clubEconomy';
import { availableIncomingWage } from '../src/data/market';
import { assessFfp } from '../src/data/culture';
import type { LeagueId } from '../src/types';

const failures: string[] = [];
let passed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  if (ok) passed++; else failures.push(name);
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const leagues: LeagueId[] = ['zirve', 'gecit', 'kok'];
const originals = JSON.stringify(CLUBS);
const yesilova = clubById('denizli_yesilova');
const mardin = clubById('mardin_dara');
const adana = clubById('adana_seyhan');
const kule = clubById('ist_kule');
check('Tavan: eski kulüp tabanı korunur; düşük taban kadro ölçeğiyle tamamlanır',
  startingWageBudgetB(yesilova) === 1000 && startingWageBudgetB(mardin) === 320
  && startingWageBudgetB(adana) === 2780 && startingWageBudgetB(kule) === 1600);
check('Terfi/düşüş mevcut lige göre hesaplanır; eski tabanın altına inmez',
  leagueWageBudgetB(yesilova, 'zirve') === 3100 && leagueWageBudgetB(yesilova, 'kok') === 1000
  && leagueWageBudgetB(mardin, 'gecit') === 728 && leagueWageBudgetB(mardin, 'zirve') === 2255
  && leagueWageBudgetB(adana, 'gecit') === 2780 && leagueWageBudgetB(kule, 'zirve') === 4960);
check('Bütün kulüplerde tavan ligler arasında sıralı, oyuncu bordrosuna bağlı değil ve orijinal veri değişmez',
  CLUBS.every((club) => {
    const [z, g, k] = leagues.map((league) => leagueWageBudgetB(club, league));
    const effective = clubWithLeagueEconomy(club, 'zirve');
    return z >= g && g >= k && k >= startingWageBudgetB(club) && effective !== club
      && effective.league === 'zirve' && Math.round(effective.wageBudget * 1000) === z;
  }) && JSON.stringify(CLUBS) === originals);

const facilities = { training: 2, health: 3, academy: 4, analysis: 1 };
const sample = [{ wage: 123 }, { wage: 44 }, { wage: 0 }];
const sampleGecit = monthlyClubFinance(yesilova, 'gecit', sample, facilities);
check('Sponsor, mevcut ücret ve tesisler ₺bin/ay üzerinden hassas, ayrı kalemlerdir',
  JSON.stringify(sampleGecit) === JSON.stringify({ sponsorB: 1188, payrollB: 167, facilitiesB: 300, netB: 721 }));
check('Aynı kulübün sponsor tutarı güncel lige bağlı; ücret artışı sponsor ve tavanı artırmaz',
  monthlyClubFinance(yesilova, 'zirve', sample, facilities).sponsorB === 1848
  && monthlyClubFinance(yesilova, 'kok', sample, facilities).sponsorB === 660
  && monthlyClubFinance(yesilova, 'gecit', [{ wage: 9999 }], facilities).sponsorB === 1188
  && leagueWageBudgetB(yesilova, 'gecit') === 1000);
check('Sponsorlar bütün kulüplerde lig sırasını korur; büyük düşüş eski %57 yerine yaklaşık %36',
  CLUBS.every((club) => {
    const [z, g, k] = leagues.map((league) => monthlyClubFinance(club, league, [], facilities).sponsorB);
    return z > g && g > k && z === club.strength * 28 && g === club.strength * 18 && k === club.strength * 10;
  }) && 1 - 18 / 28 < 0.36);
const oneMore = { ...facilities, training: facilities.training + 1 };
check('Bir tesis seviyesi aylık gideri tam ₺0,030M artırır; ligin ve maaşların etkisi yok',
  leagues.every((league) => {
    const a = monthlyClubFinance(yesilova, league, sample, facilities);
    const b = monthlyClubFinance(yesilova, league, [{ wage: 9999 }], oneMore);
    return b.facilitiesB - a.facilitiesB === 30 && b.sponsorB === a.sponsorB;
  }));
check('Gerçek maaş gideri destekle otomatik kapanmaz: yüksek bordroda net negatif kalabilir',
  monthlyClubFinance(yesilova, 'gecit', [{ wage: 9999 }], facilities).netB === 1188 - 9999 - 300);
check('Tavan aşımında yalnız çıkan maaş kadar takas/yenileme yapılabilir',
  availableIncomingWage(-100, 200) === 200 && availableIncomingWage(-100) === 0
  && availableIncomingWage(20, 200) === 220 && availableIncomingWage(0, 0) === 0);
const ffp = (payrollM: number) => assessFfp({ payrollM, wageCapM: 1, transferSpendM: 0, transferIncomeM: 0, baseBudgetM: 1 });
check('FFP %90 izleme, %102 dahil izleme ve %102 üzeri ihlal sınırını korur',
  ffp(0.899).status === 'clear' && ffp(0.9).status === 'watch'
  && ffp(1.02).status === 'watch' && ffp(1.021).status === 'breach');

// Identical actual inputs for old vs. new opening assumptions: 36 clubs ×
// 100 deterministic seeds. No transfers, renewals, prizes, knockout matches,
// outcomes or AI spending are simulated. We report both a 294-day / 9-month
// horizon seen in sampled current careers and a 300-day / 10-month stress
// horizon. Neither models the existing early-cup anomaly or guarantees a real
// season duration. The second scenario hypothetically spends half the starting
// cash up front and signs the two cheapest affordable domestic candidates; each
// scheduled home league, friendly and domestic cup group game within the
// horizon is assumed played and credited. This is not a playable forecast.
const seeds = Array.from({ length: 100 }, (_, i) => 12345 + i * 7919);
const fixtures = buildLeagueFixtures();
let allClubsNoOver = true, allOneAffordable = true, anyOldOver = false, noNegativeHalfSpend = true, noNegativeTwo = true;
for (const league of leagues) {
  let starts = 0, oldOver = 0, over = 0, one = 0, two = 0, failHalf = 0, failTwo = 0;
  let oldNet294 = 0, newNet294 = 0, oldNet300 = 0, newNet300 = 0;
  for (const club of CLUBS.filter((item) => item.league === league)) for (const seed of seeds) {
    starts++;
    const squad = genSquad(club, seed);
    const payrollB = squad.reduce((sum, player) => sum + player.wage, 0);
    const oldCapB = Math.round(club.wageBudget * 1000);
    const capB = leagueWageBudgetB(club, league);
    const roomB = capB - payrollB;
    const offers = currentMarketFreeAgents(seed, 0, league).filter((p) => !p.foreign)
      .map((p) => transferWageDemand(p.wage, defaultTransferStatus(p.ratings.gen), 3)).sort((a, b) => a - b);
    if (payrollB > oldCapB) oldOver++;
    if (roomB < 0) over++;
    if (offers.some((wage) => wage <= roomB)) one++;
    const twoFit = offers.length >= 2 && offers[0] + offers[1] <= roomB;
    if (twoFit) two++;
    const monthly = monthlyClubFinance(club, league, squad, club.facilities);
    const oldSponsorB = club.strength * 20;
    // Previous monthly net was rounded to ₺0.01M, not to ₺0.001M.
    // Historical pre-adjustment formula used ₺50 bin per facility level; do
    // not compare the old sponsor with the newly reduced maintenance rate.
    const oldFacilitiesB = Object.values(club.facilities).reduce((sum, level) => sum + level * 50, 0);
    const oldMonthlyM = Math.round((oldSponsorB - monthly.payrollB - oldFacilitiesB) / 10) / 100;
    const gateM = matchdayGate(club.capacity).incomeM;
    const homeDays = [...fixtures, ...buildFriendlies(club.id, seed), ...buildCup(seed).fixtures]
      .filter((fixture) => fixture.homeId === club.id).map((fixture) => fixture.day);
    let halfCash = balanceM(club.transferBudget * 0.5), twoCash = halfCash;
    let minHalf = halfCash, minTwo = twoCash;
    for (let day = 1; day <= 300; day++) {
      for (const matchDay of homeDays) if (matchDay === day) {
        halfCash = balanceM(halfCash + gateM);
        twoCash = balanceM(twoCash + gateM);
      }
      if (day % 30 === 0) {
        halfCash = balanceM(halfCash + monthly.netB / 1000);
        if (twoFit) twoCash = balanceM(twoCash + (monthly.netB - offers[0] - offers[1]) / 1000);
      }
      minHalf = Math.min(minHalf, halfCash);
      if (twoFit) minTwo = Math.min(minTwo, twoCash);
    }
    if (minHalf < 0) failHalf++;
    if (twoFit && minTwo < 0) failTwo++;
    const gates294 = homeDays.filter((day) => day <= 294).length * gateM;
    const gates300 = homeDays.filter((day) => day <= 300).length * gateM;
    oldNet294 += 9 * oldMonthlyM + gates294;
    newNet294 += 9 * monthly.netB / 1000 + gates294;
    oldNet300 += 10 * oldMonthlyM + gates300;
    newNet300 += 10 * monthly.netB / 1000 + gates300;
  }
  allClubsNoOver &&= over === 0;
  allOneAffordable &&= one === starts;
  anyOldOver ||= oldOver > 0;
  noNegativeHalfSpend &&= failHalf === 0;
  noNegativeTwo &&= failTwo === 0;
  console.log(`${league.toUpperCase()}: ${starts} başlangıç · eski/yeni tavan aşımı ${oldOver}/${over} · en az 1/2 teklif ${one}/${two} · 294 gün/9 ay eski/yeni net ort. ₺${(oldNet294 / starts).toFixed(2)}M / ₺${(newNet294 / starts).toFixed(2)}M · 300 gün/10 ay ₺${(oldNet300 / starts).toFixed(2)}M / ₺${(newNet300 / starts).toFixed(2)}M · %50 harcama 300 günde negatif ${failHalf}, iki teklifli negatif ${failTwo}`);
}
check('3.600 sınırlı başlangıçta yeni tavan bordroyu karşılıyor; eski tavanda aşım örnekleri var', allClubsNoOver && anyOldOver);
check('Her örnekte en az bir yerli serbest oyuncunun varsayılan talebi tavana sığıyor', allOneAffordable);
check('Varsayımsal yarı kasa harcamasıyla 300 günlük minimum sıfırın altında değil', noNegativeHalfSpend);
check('Yalnız iki teklifi de tavana sığan örneklerde, aynı varsayımla iki maaş sonrası minimum negatif değil', noNegativeTwo);

console.log(`\nCLUB-ECONOMY: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
