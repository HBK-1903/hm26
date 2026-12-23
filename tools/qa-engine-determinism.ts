// Determinism guard for historical and current match rulesets.
// `--write` records a baseline; the default mode compares the current engine with it.
// The baseline is computed from the frozen SimulationInput contract, so every ruleset
// (historical, absent and match-flow-v8) must keep the same full-result hash.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/engine';
import { SimulationCore } from '../src/engine/core/simulation';
import type { MatchRuleset, SimulationInput } from '../src/engine/core/simulationInput';
import { deterministicReplayHash } from '../src/engine/core/commandLog';

const BASELINE = new URL('./engine-determinism-baseline.json', import.meta.url);
const RULESETS: (MatchRuleset | undefined)[] = [undefined, 'tactics-v2', 'tactics-ai-v3', 'possession-v4', 'match-flow-v5', 'match-flow-v6', 'match-flow-v7', 'match-flow-v8'];
const PAIRS: [number, number][] = [[0, 12], [3, 7], [20, 1]];
const SEEDS = 12;

function input(ruleset: MatchRuleset | undefined, pair: [number, number], seed: number): SimulationInput {
  const home = CLUBS[pair[0]], away = CLUBS[pair[1]];
  return {
    schema: 'hm26-simulation-v1',
    ...(ruleset === undefined ? {} : { ruleset }),
    matchId: `determinism-${home.id}-${away.id}-${seed}`,
    seed,
    homeClub: home, awayClub: away,
    homeSquad: genSquad(home, seed * 7 + 1), awaySquad: genSquad(away, seed * 7 + 2),
    homeTactic: aiDefaultTactic(home, away, away.strength),
    awayTactic: aiDefaultTactic(away, home, home.strength),
    goalPace: 'dengeli', randomness: 'normal',
  };
}

function computeHashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ruleset of RULESETS) for (const pair of PAIRS) for (let seed = 1; seed <= SEEDS; seed++) {
    const key = `${ruleset ?? 'absent'}|${pair.join('-')}|${seed}`;
    const result = new SimulationCore(input(ruleset, pair, 900000 + seed * 13)).finishNow();
    out[key] = deterministicReplayHash(result);
  }
  return out;
}

const current = computeHashes();
const count = Object.keys(current).length;
if (process.argv.includes('--write')) {
  writeFileSync(BASELINE, JSON.stringify({ schema: 'engine-determinism-v1', count, hashes: current }, null, 2) + '\n');
  console.log(`DETERMINISM baseline written: ${count} matches`);
  process.exit(0);
}
if (!existsSync(BASELINE)) { console.error('DETERMINISM baseline missing; run with --write on the reference engine.'); process.exit(2); }
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as { hashes: Record<string, string> };
const mismatches = Object.keys(baseline.hashes).filter((key) => current[key] !== baseline.hashes[key]);
const missing = Object.keys(baseline.hashes).filter((key) => !(key in current));
console.log(`DETERMINISM: ${count - mismatches.length}/${Object.keys(baseline.hashes).length} ruleset-match hashes unchanged`);
if (mismatches.length || missing.length) {
  for (const key of [...mismatches, ...missing].slice(0, 20)) console.log(`  ✖ ${key}`);
  process.exit(1);
}
