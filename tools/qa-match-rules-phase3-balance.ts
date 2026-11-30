// Bounded paired regression probe, not a claim of league-wide realism.
// The same squads, tactics, seeds and weather are run under v3 and v4.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { MatchSession } from '../src/engine/session';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { autoLineup, tickFatigue } from '../src/engine/profiles';
import type { Club, Player, TriState } from '../src/types';
import type { Weather } from '../src/engine/engine';

let passed = 0, failed = 0;
const check = (label: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`);
};
const groups = {
  zirve: CLUBS.filter((club) => club.league === 'zirve'),
  gecit: CLUBS.filter((club) => club.league === 'gecit'),
  kok: CLUBS.filter((club) => club.league === 'kok'),
};
const top = [...groups.zirve].sort((a, b) => b.strength - a.strength);
const bottom = [...groups.kok].sort((a, b) => a.strength - b.strength);
const worlds = [20261024, 20261025, 20261026].map((seed) => new Map(CLUBS.map((club) => [club.id, genSquad(club, seed)])));
type Scenario = 'zirve' | 'gecit' | 'kok' | 'favori-ev' | 'favori-deplasman';
const scenarios: Scenario[] = ['zirve', 'gecit', 'kok', 'favori-ev', 'favori-deplasman'];
const weather: Weather[] = ['acik', 'yagmur', 'sicak', 'rüzgar', 'kotuZemin'];
const perScenario = 100;
function pair(scenario: Scenario, i: number): [Club, Club] {
  if (scenario === 'favori-ev') return [top[i % top.length], bottom[(i * 5 + 1) % bottom.length]];
  if (scenario === 'favori-deplasman') return [bottom[(i * 7 + 2) % bottom.length], top[(i * 3 + 1) % top.length]];
  const group = groups[scenario];
  const home = group[i % group.length];
  let away = group[(i * 5 + 3) % group.length];
  if (away.id === home.id) away = group[(i + 1) % group.length];
  return [home, away];
}
type Totals = { games: number; goals: number; xg: number; shots: number; scoreless: number; highScore: number;
  press: number; backpasses: number; withPress: number; linked: number; fouls: number; yellow: number; red: number; corners: number; substitutions: number };
const empty = (): Totals => ({ games: 0, goals: 0, xg: 0, shots: 0, scoreless: 0, highScore: 0, press: 0, backpasses: 0,
  withPress: 0, linked: 0, fouls: 0, yellow: 0, red: 0, corners: 0, substitutions: 0 });
const combined = { v3: empty(), v4: empty() };
const violations: string[] = [];
function fold(target: Totals, source: Totals) {
  for (const key of Object.keys(target) as (keyof Totals)[]) target[key] += source[key];
}
const summary = (row: Totals) => `gol ${(row.goals / row.games).toFixed(2)}, xG ${(row.xg / row.games).toFixed(2)}, şut ${(row.shots / row.games).toFixed(2)}, 0-0 ${(100 * row.scoreless / row.games).toFixed(1)}%, pres ${(row.press / row.games).toFixed(2)}, geri pas ${(row.backpasses / row.games).toFixed(2)}`;
for (const [scenarioIndex, scenario] of scenarios.entries()) {
  const buckets = { v3: empty(), v4: empty() };
  for (let i = 0; i < perScenario; i++) {
    const [homeClub, awayClub] = pair(scenario, i);
    const squads = worlds[i % worlds.length];
    const userSide = i % 2 === 0 ? 'home' as const : 'away' as const;
    const base = {
      schema: 'hm26-simulation-v1' as const, matchId: `phase3-balance-${scenario}-${i}`,
      seed: 20261026 + (scenarioIndex + 1) * 1000003 + i * 7919,
      homeClub, awayClub, homeSquad: squads.get(homeClub.id)!, awaySquad: squads.get(awayClub.id)!,
      homeTactic: aiDefaultTactic(homeClub, awayClub), awayTactic: aiDefaultTactic(awayClub, homeClub),
      goalPace: 'dengeli' as const, randomness: 'normal' as const, weather: weather[(i + scenarioIndex) % weather.length], userSide,
    };
    for (const [name, ruleset] of [['v3', 'tactics-ai-v3'], ['v4', 'possession-v4']] as const) {
      const session = new MatchSession({ ...base, ruleset });
      const result = session.finishNow(), stats = result.stats, events = session.getCoreEvents(), row = buckets[name];
      const press = events.filter((event) => event.type === 'PRESS_RECOVERY');
      const backwards = events.filter((event) => event.type === 'BACKPASS_COMPLETED');
      const subs = events.filter((event) => event.type === 'SUBSTITUTION');
      row.games++; row.goals += stats.hg + stats.ag; row.xg += stats.xgH + stats.xgA; row.shots += stats.shotsH + stats.shotsA;
      row.scoreless += Number(stats.hg + stats.ag === 0); row.highScore += Number(stats.hg + stats.ag >= 7);
      row.press += stats.pressWinsH + stats.pressWinsA; row.backpasses += backwards.length; row.withPress += Number(press.length > 0);
      row.linked += events.filter((event) => event.type === 'POSSESSION_ENDED' && !!event.recoveryEventId).length;
      row.fouls += stats.foulsH + stats.foulsA; row.yellow += stats.yellowH + stats.yellowA; row.red += stats.redH + stats.redA;
      row.corners += stats.cornersH + stats.cornersA; row.substitutions += subs.length;
      if (name === 'v4' && (press.length !== stats.pressWinsH + stats.pressWinsA || subs.some((event) => event.type === 'SUBSTITUTION' && event.side === userSide)
        || subs.length > 5 || session.subsLeft('home') < 0 || session.subsLeft('away') < 0 || session.windowsLeft('home') < 0 || session.windowsLeft('away') < 0)) {
        violations.push(`${scenario}/${i}: olay, istatistik veya AI hakkı tutarsız`);
      }
      if (name === 'v3' && (press.length || backwards.length)) violations.push(`${scenario}/${i}: eski kurala v4 olayı sızdı`);
    }
  }
  fold(combined.v3, buckets.v3); fold(combined.v4, buckets.v4);
  const a = buckets.v3, b = buckets.v4;
  const bounded = b.goals / b.games >= 0.8 && b.goals / b.games <= 4.5 && b.xg / b.games >= 0.8 && b.xg / b.games <= 4.5
    && b.scoreless / b.games < 0.4 && b.highScore / b.games < 0.12
    && Math.abs(a.goals / a.games - b.goals / b.games) < 0.8 && Math.abs(a.xg / a.games - b.xg / b.games) < 0.6;
  check(`${scenario}: v4 geniş skor/xG sınırlarında, eşlenik v3'ten aşırı sapmıyor`, bounded, `v3 ${summary(a)} | v4 ${summary(b)}`);
}
check('Yeni olaylar ve rakip AI hakları 500 v4 maçın tamamında tutarlı', violations.length === 0, violations.slice(0, 5).join(' | '));
check('Pres ve geri pas yeni örnekte yaygın ama zorunlu değil; bağlı devam kayıtları var',
  combined.v4.withPress / combined.v4.games > 0.4 && combined.v4.withPress < combined.v4.games
  && combined.v4.press / combined.v4.games > 0.25 && combined.v4.press / combined.v4.games < 6
  && combined.v4.backpasses / combined.v4.games > 2 && combined.v4.backpasses / combined.v4.games < 35
  && combined.v4.linked > 0 && combined.v3.press === 0 && combined.v3.backpasses === 0,
  `pres görülen maç ${combined.v4.withPress}/${combined.v4.games}, bağlı devam ${combined.v4.linked}`);
console.log(`Toplam 500 eşlenik maç çifti: v3 ${summary(combined.v3)} | v4 ${summary(combined.v4)}`);
console.log(`Diğer v3→v4 / maç: faul ${(combined.v3.fouls / 500).toFixed(2)}→${(combined.v4.fouls / 500).toFixed(2)}, sarı ${(combined.v3.yellow / 500).toFixed(2)}→${(combined.v4.yellow / 500).toFixed(2)}, kırmızı ${(combined.v3.red / 500).toFixed(2)}→${(combined.v4.red / 500).toFixed(2)}, korner ${(combined.v3.corners / 500).toFixed(2)}→${(combined.v4.corners / 500).toFixed(2)}, rakip değişiklik ${(combined.v3.substitutions / 500).toFixed(2)}→${(combined.v4.substitutions / 500).toFixed(2)}`);

// The defending team's press setting is the only changed tactic in this second
// sample; it remains user-controlled so the AI cannot overwrite the setting.
const home = CLUBS[0], away = CLUBS[12], homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const ht = aiDefaultTactic(home, away), at = { ...aiDefaultTactic(away, home), plan: 'dengeli' as const, defLine: 'normal' as const };
const pressCases = 150;
const pressRows: Record<TriState, { wins: number; goals: number; xg: number; withPress: number; fitness: number }> = {
  low: { wins: 0, goals: 0, xg: 0, withPress: 0, fitness: 0 }, mid: { wins: 0, goals: 0, xg: 0, withPress: 0, fitness: 0 }, high: { wins: 0, goals: 0, xg: 0, withPress: 0, fitness: 0 },
};
for (const press of ['low', 'mid', 'high'] as const) for (let i = 0; i < pressCases; i++) {
  const session = new MatchSession({ ...toSimulationInput({ homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic: ht, awayTactic: { ...at, press },
    seed: 900001 + i * 97, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'away' }), ruleset: 'possession-v4' });
  const stats = session.finishNow().stats, row = pressRows[press];
  row.wins += stats.pressWinsA; row.goals += stats.hg + stats.ag; row.xg += stats.xgH + stats.xgA;
  row.withPress += Number(stats.pressWinsA > 0);
  const awayIds = new Set(awaySquad.map((player: Player) => player.id));
  const players = Object.entries(stats.playerRows).filter(([id, value]) => awayIds.has(id) && value.min >= 80 && value.posGroup !== 'GK');
  row.fitness += players.reduce((sum, [, value]) => sum + value.endFit, 0) / Math.max(1, players.length);
}
const low = pressRows.low, mid = pressRows.mid, high = pressRows.high;
check('Tam maçta yalnız rakip pres ayarı değiştiğinde kazanımlar düşükten yükseğe artar',
  low.wins > 0 && mid.wins > low.wins && high.wins > mid.wins && high.wins > low.wins * 2,
  `düşük ${(low.wins / pressCases).toFixed(2)}, orta ${(mid.wins / pressCases).toFixed(2)}, yüksek ${(high.wins / pressCases).toFixed(2)} / maç`);
check('Pres karşılaştırmasında skor ve xG geniş sınırlar içinde kalır', [low, mid, high].every((row) => row.goals / pressCases > 0.8 && row.goals / pressCases < 4.5 && row.xg / pressCases > 0.8 && row.xg / pressCases < 4.5)
  && Math.abs(high.goals - low.goals) / pressCases < 0.8 && Math.abs(high.xg - low.xg) / pressCases < 0.8,
  `gol ${(low.goals / pressCases).toFixed(2)}→${(high.goals / pressCases).toFixed(2)}, xG ${(low.xg / pressCases).toFixed(2)}→${(high.xg / pressCases).toFixed(2)}`);
const freshSlots = autoLineup(awaySquad, at.formation).slots;
const lowSlots = structuredClone(freshSlots), highSlots = structuredClone(freshSlots);
tickFatigue(lowSlots, { ...at, press: 'low' }, 90, false, 0, false, false, 1, 90);
tickFatigue(highSlots, { ...at, press: 'high' }, 90, false, 0, true, false, 1, 90);
check('Eşit oyuncu ve sürede yüksek presin mevcut kondisyon bedeli korunur', highSlots.every((slot, index) => slot.liveFitness < lowSlots[index].liveFitness),
  `tam maçta 80+ dakika oynayan saha oyuncularının ortalaması düşük ${(low.fitness / pressCases).toFixed(2)}, yüksek ${(high.fitness / pressCases).toFixed(2)}`);
console.log(`\nAŞAMA 3 DENGE: ${passed}/${passed + failed}; 500 eşlenik v3/v4 çifti ve ${pressCases} üçlü pres örneği. Gerçek lig kalibrasyonu değildir.`);
if (failed) process.exitCode = 1;
