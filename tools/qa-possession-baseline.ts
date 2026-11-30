// Compare complete deterministic matches against the pre-animation golden file.
// The golden is deliberately read-only: a difference fails this test.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { MatchSession } from '../src/engine/session';
import { liveSessionHash } from '../src/engine/liveCheckpoint';
import { deterministicReplayHash } from '../src/engine/core/commandLog';

const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const raw: MatchInput = { homeClub: home, awayClub: away, homeSquad, awaySquad,
  homeTactic: aiDefaultTactic(home, away), awayTactic: aiDefaultTactic(away, home),
  seed: 45003, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home' };
const cases: unknown[] = [];
for (const ruleset of [undefined, 'tactics-v2', 'tactics-ai-v3', 'possession-v4', 'match-flow-v5', 'match-flow-v6', 'match-flow-v7', 'match-flow-v8'] as const) {
  for (const seed of [45003, 45030, 45101]) {
    const session = new MatchSession({ ...toSimulationInput(raw), ruleset, seed });
    const steps: unknown[] = [];
    let silent = 0, routed = 0;
    while (!session.done) {
      const fresh = session.step();
      if (!fresh.length) silent++;
      if (fresh.some(event => (event.path?.length ?? 0) > 1)) routed++;
      steps.push([session.getStepCount(), liveSessionHash(session), deterministicReplayHash(fresh)]);
    }
    cases.push({ ruleset: ruleset ?? 'v1', seed, steps, resultHash: deterministicReplayHash(session.toResult()), commandHash: session.getCommandLogHash(), coreHash: deterministicReplayHash(session.getCoreEvents()), silent, routed });
  }
}
const output = JSON.stringify(cases, null, 2) + '\n';
const goldenPath = new URL('./fixtures/possession-baseline-before.json', import.meta.url);
const expected = readFileSync(goldenPath, 'utf8');
const equal = output === expected;
console.log(`${equal ? '✅' : '❌'} ${cases.length} complete deterministic matches versus pre-animation golden; digest ${deterministicReplayHash(cases)}`);
if (!equal) process.exitCode = 1;
