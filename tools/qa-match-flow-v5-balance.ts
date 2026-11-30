// Reproducible paired regression probe, not a claim of real-league calibration.
// Each v4/v5/v6 triple shares squads, tactics, seed, weather and manager side.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { MatchSession } from '../src/engine/session';
import { reduceMatchEvents } from '../src/engine/core/statReducer';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import type { Club, TriState } from '../src/types';
import type { Weather } from '../src/engine/engine';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const groups = {
  zirve: CLUBS.filter((club) => club.league === 'zirve'),
  gecit: CLUBS.filter((club) => club.league === 'gecit'),
  kok: CLUBS.filter((club) => club.league === 'kok'),
};
const top = [...groups.zirve].sort((a, b) => b.strength - a.strength);
const bottom = [...groups.kok].sort((a, b) => a.strength - b.strength);
const worlds = [20261024, 20261025, 20261026].map((seed) => new Map(CLUBS.map((club) => [club.id, genSquad(club, seed)])));
const weather: Weather[] = ['acik', 'yagmur', 'sicak', 'rüzgar', 'kotuZemin'];
type Scenario = 'zirve' | 'gecit' | 'kok' | 'favori-ev' | 'favori-deplasman';
const scenarios: Scenario[] = ['zirve', 'gecit', 'kok', 'favori-ev', 'favori-deplasman'];
const perScenario = 100;
function pair(scenario: Scenario, i: number): [Club, Club] {
  if (scenario === 'favori-ev') return [top[i % top.length], bottom[(i * 5 + 1) % bottom.length]];
  if (scenario === 'favori-deplasman') return [bottom[(i * 7 + 2) % bottom.length], top[(i * 3 + 1) % top.length]];
  const group = groups[scenario], home = group[i % group.length];
  let away = group[(i * 5 + 3) % group.length];
  if (away.id === home.id) away = group[(i + 1) % group.length];
  return [home, away];
}
type Totals = { games: number; goals: number; xg: number; shots: number; scoreless: number; highScore: number;
  fouls: number; yellows: number; reds: number; corners: number; penalties: number; blocks: number; cornerShots: number;
  controls: number; links: number; press: number; homeGoals: number; awayGoals: number; homePossession: number };
const empty = (): Totals => ({ games: 0, goals: 0, xg: 0, shots: 0, scoreless: 0, highScore: 0, fouls: 0, yellows: 0, reds: 0,
  corners: 0, penalties: 0, blocks: 0, cornerShots: 0, controls: 0, links: 0, press: 0, homeGoals: 0, awayGoals: 0, homePossession: 0 });
const combined = { v4: empty(), v5: empty(), v6: empty() };
const scenarioV6 = new Map<Scenario, Totals>();
const violations: string[] = [];
const fold = (target: Totals, source: Totals) => { for (const key of Object.keys(target) as (keyof Totals)[]) target[key] += source[key]; };
const avg = (row: Totals, key: keyof Totals) => row[key] / row.games;
const summary = (row: Totals) => `gol ${avg(row, 'goals').toFixed(2)}, xG ${avg(row, 'xg').toFixed(2)}, şut ${avg(row, 'shots').toFixed(2)}, ev topu %${avg(row, 'homePossession').toFixed(2)}, 0-0 %${(100 * avg(row, 'scoreless')).toFixed(1)}`;
for (const [scenarioIndex, scenario] of scenarios.entries()) {
  const buckets = { v4: empty(), v5: empty(), v6: empty() };
  for (let i = 0; i < perScenario; i++) {
    const [homeClub, awayClub] = pair(scenario, i), squads = worlds[i % worlds.length];
    const userSide = i % 2 === 0 ? 'home' as const : 'away' as const;
    const base = {
      schema: 'hm26-simulation-v1' as const, matchId: `phase4-${scenario}-${i}`,
      seed: 20261026 + (scenarioIndex + 1) * 1000003 + i * 7919,
      homeClub, awayClub, homeSquad: squads.get(homeClub.id)!, awaySquad: squads.get(awayClub.id)!,
      homeTactic: aiDefaultTactic(homeClub, awayClub), awayTactic: aiDefaultTactic(awayClub, homeClub),
      goalPace: 'dengeli' as const, randomness: 'normal' as const, weather: weather[(i + scenarioIndex) % weather.length], userSide,
    };
    for (const [name, ruleset] of [['v4', 'possession-v4'], ['v5', 'match-flow-v5'], ['v6', 'match-flow-v6']] as const) {
      const session = new MatchSession({ ...base, ruleset });
      const result = session.finishNow(), stats = result.stats, events = session.getCoreEvents(), reduced = reduceMatchEvents(events, true), row = buckets[name];
      row.games++; row.goals += stats.hg + stats.ag; row.xg += stats.xgH + stats.xgA; row.shots += stats.shotsH + stats.shotsA;
      row.scoreless += Number(stats.hg + stats.ag === 0); row.highScore += Number(stats.hg + stats.ag >= 7);
      row.fouls += stats.foulsH + stats.foulsA; row.yellows += stats.yellowH + stats.yellowA; row.reds += stats.redH + stats.redA;
      row.corners += stats.cornersH + stats.cornersA; row.penalties += reduced.home.penalties + reduced.away.penalties;
      row.blocks += reduced.home.blockedShots + reduced.away.blockedShots;
      row.cornerShots += events.filter((event) => event.type === 'SHOT' && event.shotType === 'corner').length;
      row.controls += events.filter((event) => event.type === 'BALL_CONTROL').length;
      row.links += events.filter((event) => event.type === 'POSSESSION_ENDED' && !!event.continuationEventId).length;
      row.press += stats.pressWinsH + stats.pressWinsA; row.homeGoals += stats.hg; row.awayGoals += stats.ag; row.homePossession += stats.posH;
      const subs = events.filter((event) => event.type === 'SUBSTITUTION');
      if (reduced.totalPossessionSeconds !== session.getElapsedSeconds() || reduced.home.goals !== stats.hg || reduced.away.goals !== stats.ag
        || reduced.home.shots !== stats.shotsH || reduced.away.shots !== stats.shotsA
        || Math.abs(reduced.home.xg - stats.xgH) > 1e-8 || Math.abs(reduced.away.xg - stats.xgA) > 1e-8
        || (name !== 'v4' && (subs.some((event) => event.type === 'SUBSTITUTION' && event.side === userSide) || subs.length > 5
          || session.subsLeft('home') < 0 || session.subsLeft('away') < 0 || session.windowsLeft('home') < 0 || session.windowsLeft('away') < 0))) {
        violations.push(`${scenario}/${i}/${name}: olay, istatistik veya AI hakkı tutarsız`);
      }
    }
  }
  fold(combined.v4, buckets.v4); fold(combined.v5, buckets.v5); fold(combined.v6, buckets.v6); scenarioV6.set(scenario, buckets.v6);
  const a = buckets.v4, b = buckets.v6;
  const bounded = avg(b, 'goals') > 0.8 && avg(b, 'goals') < 4.5 && avg(b, 'xg') > 0.8 && avg(b, 'xg') < 4.5
    && avg(b, 'scoreless') < 0.4 && avg(b, 'highScore') < 0.15
    && Math.abs(avg(a, 'goals') - avg(b, 'goals')) < 1 && Math.abs(avg(a, 'xg') - avg(b, 'xg')) < 0.8;
  check(`${scenario}: skor ve xG geniş sentetik sınırları aşmıyor`, bounded, `v4 ${summary(a)} | v5 ${summary(buckets.v5)} | v6 ${summary(b)}`);
}
const strongHome = scenarioV6.get('favori-ev')!, strongAway = scenarioV6.get('favori-deplasman')!;
check('Güçlü taraf evde de deplasmanda da ortalamada daha çok topa ve gole sahip',
  avg(strongHome, 'homePossession') > 53 && avg(strongHome, 'homePossession') < 75
  && avg(strongAway, 'homePossession') > 25 && avg(strongAway, 'homePossession') < 47
  && strongHome.homeGoals > strongHome.awayGoals && strongAway.awayGoals > strongAway.homeGoals,
  `favori ev %${avg(strongHome, 'homePossession').toFixed(2)}, favori deplasmandayken ev %${avg(strongAway, 'homePossession').toFixed(2)}`);
check('Tüm eşleşmelerde süre/skor/şut defterle ve rakip AI haklarıyla tutarlı', violations.length === 0, violations.slice(0, 5).join(' | '));
const all = combined.v6;
check('Kornerlerin bazıları şutsuz biter; normal blok ve gerçek devam bağlantıları görülür',
  all.cornerShots > 0 && all.cornerShots < all.corners && all.blocks > 0 && all.controls > 0 && all.links > 0,
  `${all.corners} korner, ${all.cornerShots} korner şutu, ${all.blocks} blok, ${all.links} bağlantı`);
check('Faul, kart ve penaltı sayıları geniş regresyon aralıklarında kalır',
  avg(all, 'fouls') > 4 && avg(all, 'fouls') < 20 && avg(all, 'yellows') > 0.4 && avg(all, 'yellows') < 3.5
  && avg(all, 'reds') < 0.5 && avg(all, 'penalties') > 0.03 && avg(all, 'penalties') < 0.35,
  `faul ${avg(all, 'fouls').toFixed(2)}, sarı ${avg(all, 'yellows').toFixed(2)}, kırmızı ${avg(all, 'reds').toFixed(2)}, penaltı ${avg(all, 'penalties').toFixed(2)} / maç`);
check('Penaltı oranı eşlenik örnekte v5’e göre düşer ama sıfıra inmez', avg(all, 'penalties') < avg(combined.v5, 'penalties') && avg(all, 'penalties') > 0.03,
  `v5 ${avg(combined.v5, 'penalties').toFixed(3)} → v6 ${avg(all, 'penalties').toFixed(3)} / maç`);
console.log(`Toplam 500 eşlenik maç üçlüsü: v4 ${summary(combined.v4)} | v5 ${summary(combined.v5)} | v6 ${summary(all)}; v6 korner ${avg(all, 'corners').toFixed(2)}, korner şutu ${avg(all, 'cornerShots').toFixed(2)}, pres ${avg(all, 'press').toFixed(2)} / maç.`);

// Only the user-controlled defending side's press setting changes.
const home = CLUBS[0], away = CLUBS[12], homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const homeTactic = aiDefaultTactic(home, away), awayTactic = { ...aiDefaultTactic(away, home), plan: 'dengeli' as const, defLine: 'normal' as const };
const pressCases = 150;
const pressRows: Record<TriState, { wins: number; fouls: number; yellows: number; goals: number; xg: number }> = {
  low: { wins: 0, fouls: 0, yellows: 0, goals: 0, xg: 0 }, mid: { wins: 0, fouls: 0, yellows: 0, goals: 0, xg: 0 }, high: { wins: 0, fouls: 0, yellows: 0, goals: 0, xg: 0 },
};
for (const press of ['low', 'mid', 'high'] as const) for (let i = 0; i < pressCases; i++) {
  const session = new MatchSession(toSimulationInput({ homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic,
    awayTactic: { ...awayTactic, press }, seed: 900001 + i * 97, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'away' }));
  const stats = session.finishNow().stats, row = pressRows[press];
  row.wins += stats.pressWinsA; row.fouls += stats.foulsA; row.yellows += stats.yellowA; row.goals += stats.hg + stats.ag; row.xg += stats.xgH + stats.xgA;
}
const low = pressRows.low, mid = pressRows.mid, high = pressRows.high;
check('Rakip yalnız pres ayarını değiştirince gerçek pres kazanımları düşükten yükseğe artar',
  low.wins > 0 && mid.wins > low.wins && high.wins > mid.wins,
  `düşük ${(low.wins / pressCases).toFixed(2)}, orta ${(mid.wins / pressCases).toFixed(2)}, yüksek ${(high.wins / pressCases).toFixed(2)} / maç`);
check('Yüksek pres bu eşlenik örnekte daha çok faul ve sarı riski taşır; skor geniş sınırda kalır',
  high.fouls > low.fouls && high.yellows > low.yellows && [low, mid, high].every((row) => row.goals / pressCases > 0.8 && row.goals / pressCases < 4.5
    && row.xg / pressCases > 0.8 && row.xg / pressCases < 4.5),
  `faul ${(low.fouls / pressCases).toFixed(2)}→${(high.fouls / pressCases).toFixed(2)}, sarı ${(low.yellows / pressCases).toFixed(2)}→${(high.yellows / pressCases).toFixed(2)} / maç`);
console.log(`\nMAÇ AKIŞI V5/V6 DENGE: ${passed}/${passed + failed}; 500 eşlenik v4/v5/v6 üçlüsü ve ${pressCases} üçlü pres örneği. Gerçek lig kalibrasyonu değildir.`);
if (failed) process.exitCode = 1;
