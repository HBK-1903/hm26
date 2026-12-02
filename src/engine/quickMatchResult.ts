// Quick-match path: adapt only the confirmed engine result; never post-edit the score.
import { matchEngineToDemo } from './adapter';
import type { MatchInput } from './engine';
import type { SimulationInput } from './core/simulationInput';
import { MatchSession } from './session';

export function buildQuickMatchResult(input: MatchInput | SimulationInput, homeId: string, awayId: string) {
  // simulateMatch uses the same session. Retaining it locally gives the UI
  // access to resolved facts without adding anything to a result or save.
  const session = new MatchSession(input);
  const match = session.finishNow();
  const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
  const result = matchEngineToDemo(match, { coreEvents: session.getCoreEvents(), playerName: (id) => names.get(id), seed: input.seed });
  result.homeId = homeId;
  result.awayId = awayId;
  return result;
}
