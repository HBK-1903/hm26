// Bounded paired sample: compare the same squads, tactics and seeds under
// v2 and v3. This is an engineering regression probe, not balance validation.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { MatchSession } from '../src/engine/session';
import type { Club, Player } from '../src/types';

const leagues = (['zirve', 'gecit', 'kok'] as const).map((id) => CLUBS.filter((club) => club.league === id));
const top = [...leagues[0]].sort((a, b) => b.strength - a.strength);
const bottom = [...leagues[2]].sort((a, b) => a.strength - b.strength);
const worlds = [20261024, 20261025, 20261026].map((seed) => new Map(CLUBS.map((club) => [club.id, genSquad(club, seed)])));
type Scenario = 'zirve' | 'gecit' | 'kok' | 'favori_ev' | 'favori_deplasman';
const scenarios: Scenario[] = ['zirve', 'gecit', 'kok', 'favori_ev', 'favori_deplasman'];
const perScenario = 60;
type Totals = { games: number; goals: number; xg: number; scoreless: number; substitutions: number; withSub: number; maximum: number };
const totals = (): Totals => ({ games: 0, goals: 0, xg: 0, scoreless: 0, substitutions: 0, withSub: 0, maximum: 0 });
const rows = new Map<Scenario, { old: Totals; current: Totals }>();
const violations: string[] = [];
let replayChecks = 0;
function pair(scenario: Scenario, i: number): [Club, Club] {
  if (scenario === 'favori_ev') return [top[i % top.length], bottom[(i * 5 + 1) % bottom.length]];
  if (scenario === 'favori_deplasman') return [bottom[(i * 7 + 2) % bottom.length], top[(i * 3 + 1) % top.length]];
  const group = leagues[scenarios.indexOf(scenario)];
  const home = group[i % group.length];
  const away = group[(i * 5 + 3) % group.length];
  return [home, away.id === home.id ? group[(i + 1) % group.length] : away];
}
function add(bucket: Totals, session: MatchSession, opponent: 'home' | 'away') {
  const result = session.toResult();
  const subs = session.getEvents().filter((event) => event.kind === 'sub' && event.side === opponent).length;
  bucket.games++; bucket.goals += result.stats.hg + result.stats.ag; bucket.xg += result.stats.xgH + result.stats.xgA;
  bucket.scoreless += Number(result.stats.hg + result.stats.ag === 0);
  bucket.substitutions += subs; bucket.withSub += Number(subs > 0); bucket.maximum = Math.max(bucket.maximum, subs);
}
function observe(session: MatchSession, side: 'home' | 'away', initialSlots: ReturnType<MatchSession['getSlots']>, initialBench: Player[], label: string) {
  const active = new Map(initialSlots.map((slot) => [slot.player.id, slot.slotGroup]));
  const bench = new Map(initialBench.map((player) => [player.id, player]));
  const dismissed = new Set<string>();
  const events = session.getCoreEvents();
  let count = 0;
  for (const event of events) {
    if (event.type === 'RED_CARD' && event.side === side) dismissed.add(event.playerId);
    if (event.type !== 'SUBSTITUTION' || event.side !== side) continue;
    count++;
    const position = active.get(event.playerOutId), incoming = bench.get(event.playerInId);
    const compatible = position && incoming && ((position === 'GK') === (incoming.group === 'GK')) && (incoming.group === position || incoming.secondary?.includes(position));
    if (!position || !incoming || !compatible || dismissed.has(event.playerOutId) || incoming.injuredDays > 0 || incoming.suspendedMatches > 0 || incoming.isRetired) {
      violations.push(`${label}: geçersiz değişiklik ${event.playerOutId} → ${event.playerInId}`);
    }
    if (position) active.set(event.playerInId, position);
    active.delete(event.playerOutId); bench.delete(event.playerInId);
  }
  if (count > 5 || count !== 5 - session.subsLeft(side) || session.windowsLeft(side) < 0 || session.subsLeft(side) < 0) violations.push(`${label}: hak/durak sayacı tutarsız`);
}

for (const [scenarioIndex, scenario] of scenarios.entries()) {
  const row = { old: totals(), current: totals() }; rows.set(scenario, row);
  for (let i = 0; i < perScenario; i++) {
    const [homeClub, awayClub] = pair(scenario, i);
    const squads = worlds[i % worlds.length];
    const userSide = i % 2 === 0 ? 'home' as const : 'away' as const;
    const opponent = userSide === 'home' ? 'away' : 'home';
    const input = { ...toSimulationInput({ homeClub, awayClub, homeSquad: squads.get(homeClub.id)!, awaySquad: squads.get(awayClub.id)!,
      homeTactic: aiDefaultTactic(homeClub, awayClub), awayTactic: aiDefaultTactic(awayClub, homeClub),
      seed: 773091 + scenarioIndex * 100003 + i * 7919, goalPace: 'dengeli', randomness: 'normal', userSide }), ruleset: 'tactics-ai-v3' as const };
    const old = new MatchSession({ ...input, ruleset: 'tactics-v2' });
    const current = new MatchSession(input);
    const initialSlots = current.getSlots(opponent), initialBench = current.getBench(opponent);
    old.finishNow(); current.finishNow();
    add(row.old, old, opponent); add(row.current, current, opponent);
    const label = `${scenario}/${i}/${userSide}`;
    observe(current, opponent, initialSlots, initialBench, label);
    if (current.subsLeft(userSide) !== 5 || current.getCoreEvents().some((event) => event.type === 'SUBSTITUTION' && event.side === userSide)) violations.push(`${label}: kullanıcı takımına otomatik müdahale`);
    if (i % 20 === 0) {
      const replay = MatchSession.restore(current.getSimulationInput(), current.getCommandLog(), current.getStepCount());
      replayChecks++;
      if (deterministicReplayHash(replay.toResult()) !== deterministicReplayHash(current.toResult()) || deterministicReplayHash(replay.getCoreEvents()) !== deterministicReplayHash(current.getCoreEvents())) violations.push(`${label}: tekrar farklı`);
    }
  }
}

// Quick simulation intentionally supplies no user side: both teams are managed
// automatically after their selected starting lineups, as in the existing game.
const quickCounts = { home: 0, away: 0 };
for (let i = 0; i < 30; i++) {
  const scenario = scenarios[i % scenarios.length];
  const [homeClub, awayClub] = pair(scenario, i);
  const squads = worlds[i % worlds.length];
  const input = { ...toSimulationInput({ homeClub, awayClub, homeSquad: squads.get(homeClub.id)!, awaySquad: squads.get(awayClub.id)!,
    homeTactic: aiDefaultTactic(homeClub, awayClub), awayTactic: aiDefaultTactic(awayClub, homeClub),
    seed: 991003 + i * 7919, goalPace: 'dengeli', randomness: 'normal', challengeClubId: homeClub.id, challengePoints: 45 }), ruleset: 'tactics-ai-v3' as const };
  const session = new MatchSession(input);
  const slots = { home: session.getSlots('home'), away: session.getSlots('away') };
  const bench = { home: session.getBench('home'), away: session.getBench('away') };
  session.finishNow();
  for (const side of ['home', 'away'] as const) {
    observe(session, side, slots[side], bench[side], `hızlı/${i}/${side}`);
    quickCounts[side] += session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === side).length;
  }
  if (i % 10 === 0) {
    const replay = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
    replayChecks++;
    if (deterministicReplayHash(replay.toResult()) !== deterministicReplayHash(session.toResult()) || deterministicReplayHash(replay.getCoreEvents()) !== deterministicReplayHash(session.getCoreEvents())) violations.push(`hızlı/${i}: tekrar farklı`);
  }
}

const combined = { old: totals(), current: totals() };
const fold = (into: Totals, from: Totals) => { for (const key of ['games', 'goals', 'xg', 'scoreless', 'substitutions', 'withSub'] as const) into[key] += from[key]; into.maximum = Math.max(into.maximum, from.maximum); };
const describe = (value: Totals) => `n=${value.games}, değişiklik=${value.substitutions}, en az 1=${value.withSub}, en çok=${value.maximum}, gol/maç=${(value.goals / value.games).toFixed(2)}, xG/maç=${(value.xg / value.games).toFixed(2)}, 0-0=${(100 * value.scoreless / value.games).toFixed(1)}%`;
for (const [scenario, row] of rows) {
  fold(combined.old, row.old); fold(combined.current, row.current);
  console.log(`${scenario}: v2 ${describe(row.old)} | v3 ${describe(row.current)}`);
}
console.log(`\nToplam eşlenik örnek: v2 ${describe(combined.old)} | v3 ${describe(combined.current)}`);
console.log(`30 hızlı simülasyonda otomatik değişiklikler: ev=${quickCounts.home}, deplasman=${quickCounts.away}`);
console.log(`Tekrar kontrolü: ${replayChecks}; hak, mevki ve canlı kullanıcı tarafına müdahale ihlali: ${violations.length}`);
if (violations.length || combined.current.substitutions === 0 || combined.current.maximum > 5 || !quickCounts.home || !quickCounts.away) {
  console.error(violations.slice(0, 20).join('\n') || 'Örnek maçlarda geçerli AI değişikliği gerçekleşmedi.');
  process.exitCode = 1;
} else console.log('AI örnek simülasyonu: PASS (karar kalitesi veya tam denge kanıtı değildir).');
