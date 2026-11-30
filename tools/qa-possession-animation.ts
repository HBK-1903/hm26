// Focused, deterministic checks for the transient possession animation input.
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { matchEventsToDemo } from '../src/engine/adapter';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { MatchSession } from '../src/engine/session';
import { liveSessionHash } from '../src/engine/liveCheckpoint';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { possessionTraceForEvent } from '../src/engine/liveBroadcast';
import { copyPossessionTrace, traceResolvedPossession, validPossessionTrace, type PossessionTrace } from '../src/engine/possessionTrace';
import { pitchPossessionActorPosition, pitchPossessionPhaseMs, pitchPossessionSegmentMs } from '../src/components/assets/pitchPresentation';
import type { CoreMatchEvent } from '../src/engine/core/types';
import type { Possession } from '../src/engine/possession';
import type { DemoMatchEvent } from '../src/store/game';

let total = 0, failures = 0;
const check = (name: string, result: unknown, details = '') => {
  total++; if (!result) failures++;
  console.log(`${result ? '✅' : '❌'} ${name}${details ? ` | ${details}` : ''}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const synthetic = {
  owner: 'home', start: 'C-D', end: 'C-D', path: ['C-D', 'C-M', 'C-D'],
  chain: [
    { fromId: 'keeper', toId: null, intent: 'distribute', zone: 'C-D' },
    { fromId: 'keeper', toId: 'mid', intent: 'progressive', zone: 'C-M' },
    { fromId: 'mid', toId: 'keeper', intent: 'backpass', zone: 'C-D' },
  ],
} as unknown as Possession;
const beforeSynthetic = JSON.stringify(synthetic);
const trace = traceResolvedPossession(synthetic);
check('Kalecinin pas öncesi hazırlığı yeni pas sayılmaz; tamamlanan iki eylem gerçek sırayla çıkar',
  !!trace && same(trace.path, ['C-D', 'C-M', 'C-D']) && same(trace.actions.map((action) => [action.fromId, action.toId, action.intent]),
    [['keeper', 'mid', 'progressive'], ['mid', 'keeper', 'backpass']]) && JSON.stringify(synthetic) === beforeSynthetic);
check('Eksik oyuncu, kopuk aktör zinciri, bilinmeyen bölge veya yarım rota reddedilir', !!trace
  && !validPossessionTrace({ ...trace, actions: [{ ...trace.actions[0], toId: '' }, trace.actions[1]] })
  && !validPossessionTrace({ ...trace, actions: [trace.actions[0], { ...trace.actions[1], fromId: 'wrong' }] })
  && !validPossessionTrace({ ...trace, path: ['C-D', 'BAD', 'C-D'] })
  && !validPossessionTrace({ ...trace, path: ['C-D', 'C-M'] })
  && traceResolvedPossession({ ...synthetic, end: 'R-A' }) === null
  && traceResolvedPossession({ ...synthetic, chain: [{ ...synthetic.chain[0], fromId: 'wrong-keeper' }, ...synthetic.chain.slice(1)] }) === null);
check('Sıfır eylem veya başarısız/eksik alıcı pas olarak uydurulmaz',
  traceResolvedPossession({ ...synthetic, path: ['C-D'], end: 'C-D', chain: [synthetic.chain[0]] }) === null
  && traceResolvedPossession({ ...synthetic, chain: [synthetic.chain[0], { ...synthetic.chain[1], toId: null }, synthetic.chain[2]] }) === null);
const cloned = copyPossessionTrace(trace)!;
(cloned.actions[0] as { fromId: string }).fromId = 'changed';
check('Gözlem kopyası başka gözlemin verisini değiştiremez', trace?.actions[0].fromId === 'keeper');

const event: DemoMatchEvent = { minute: 2, kind: 'goal', side: 'home', text: 'Gerçek gol', path: ['C-D', 'C-M', 'C-D'],
  anim: { eventType: 'shot', path: ['C-D', 'C-M', 'C-D'], actors: ['keeper'], outcome: 'goal' } };
check('Yalnız aynı tarafın tam ve tutarlı kayıtlı yolu gerçek olayla eşleşir',
  same(possessionTraceForEvent(event, trace, []), trace)
  && possessionTraceForEvent({ ...event, side: 'away' }, trace, []) === null
  && possessionTraceForEvent({ ...event, path: ['C-D', 'C-M'] }, trace, []) === null
  && possessionTraceForEvent({ ...event, anim: { ...event.anim!, path: ['R-M'] } }, trace, []) === null);
const backpass: DemoMatchEvent = { minute: 2, kind: 'info', side: 'home', text: 'Geri pas', playerId: 'mid', path: ['C-M', 'C-D'],
  anim: { eventType: 'routine', path: ['C-M', 'C-D'], actors: ['mid', 'keeper'] } };
const fact = { id: 'test', type: 'BACKPASS_COMPLETED', second: 123, minute: 2, side: 'home', passerId: 'mid', receiverId: 'keeper', fromZone: 'C-M', toZone: 'C-D' } as CoreMatchEvent;
const picked = possessionTraceForEvent(backpass, trace, [fact], 123);
check('Uzun zincirin geri pası yalnız aynı saniyedeki eşsiz çekirdek olayı ve iki aktörle seçilir',
  !!picked && picked.actions.length === 1 && picked.actions[0].fromId === 'mid' && picked.actions[0].toId === 'keeper'
  && same(picked.path, ['C-M', 'C-D']));
check('Eksik, çift, yanlış saniyeli veya çelişkili geri pas kanıtından eylem çıkarılmaz',
  possessionTraceForEvent(backpass, trace, [], 123) === null
  && possessionTraceForEvent(backpass, trace, [fact, fact], 123) === null
  && possessionTraceForEvent(backpass, trace, [fact], 124) === null
  && possessionTraceForEvent({ ...backpass, anim: { ...backpass.anim!, actors: ['mid', 'wrong'] } }, trace, [fact], 123) === null);
check('1×/2×/4× eylem ve aşama süreleri sınırlı ve kademeli; doğrulanmış geri pas 4× okunabilir',
  pitchPossessionSegmentMs(640) > pitchPossessionSegmentMs(260) && pitchPossessionSegmentMs(260) > pitchPossessionSegmentMs(90)
  && pitchPossessionSegmentMs(90) >= 75 && pitchPossessionSegmentMs(90, true) >= 150
  && pitchPossessionPhaseMs(640, 'align') + pitchPossessionPhaseMs(640, 'flight') === pitchPossessionSegmentMs(640)
  && Number.isFinite(pitchPossessionSegmentMs(NaN)));
const homePoint = pitchPossessionActorPosition({ x: 20, y: 18 }, 'home');
const awayPoint = pitchPossessionActorPosition({ x: 80, y: 82 }, 'away');
check('Bölge içindeki temsili noktalar hücum yönlerine simetrik ve saha içinde', homePoint.y > 18 && awayPoint.y < 82
  && Math.abs(homePoint.y + awayPoint.y - 100) < 0.001
  && pitchPossessionActorPosition({ x: -40, y: 300 }, 'home', 30).x >= 6
  && pitchPossessionActorPosition({ x: -40, y: 300 }, 'home', 30).y <= 94);

const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const input: MatchInput = { homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic: aiDefaultTactic(home, away),
  awayTactic: aiDefaultTactic(away, home), seed: 45003, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home' };
let traces = 0, silent = 0, narrated = 0, passes = 0, carries = 0, backpasses = 0, valid = true, stable = true, restored = true;
const sides = new Set<string>();
for (const seed of [45003, 45030, 45101]) {
  const session = new MatchSession({ ...toSimulationInput(input), seed });
  while (!session.done) {
    const fresh = matchEventsToDemo(session.step());
    const observation = session.getLastPossessionTrace();
    if (observation) {
      traces++; sides.add(observation.side);
      if (!fresh.length) silent++;
      if (fresh.some((item) => !!possessionTraceForEvent(item, observation, session.getCoreEvents(), session.getElapsedSeconds()))) narrated++;
      for (const action of observation.actions) {
        if (action.fromId === action.toId) carries++; else passes++;
        if (action.intent === 'backpass') backpasses++;
        const squad = observation.side === 'home' ? homeSquad : awaySquad;
        if (!squad.some((player) => player.id === action.fromId) || !squad.some((player) => player.id === action.toId)) valid = false;
      }
      valid &&= validPossessionTrace(observation);
      const hashBefore = liveSessionHash(session), eventHash = deterministicReplayHash(session.getCoreEvents());
      (observation.actions[0] as { fromId: string }).fromId = 'not-a-player';
      stable &&= session.getLastPossessionTrace()?.actions[0].fromId !== 'not-a-player'
        && liveSessionHash(session) === hashBefore && deterministicReplayHash(session.getCoreEvents()) === eventHash;
    }
    if (session.getStepCount() === 24) {
      const replay = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
      restored &&= liveSessionHash(replay) === liveSessionHash(session) && same(replay.getLastPossessionTrace(), session.getLastPossessionTrace());
    }
  }
  valid &&= session.getLastPossessionTrace() === null; // full-time is not a new possession
}
check('Üç gerçek v8 maçında iki takımın başarılı pas ve taşımaları oyuncu kimlikleriyle gözlemlenir',
  valid && sides.size === 2 && passes > 20 && carries > 0 && backpasses > 0,
  `zincir=${traces}, pas=${passes}, taşıma=${carries}, geri pas=${backpasses}`);
check('Anlatım olmayan adımlar ve gerçek olay rotaları için ayrı gerçek zincirler bulunur', silent > 0 && narrated > 0,
  `sessiz=${silent}, olayla eşleşen=${narrated}`);
check('Gözlem ve değiştirilmiş kopyalar motorun olaylarını, hash ve skor durumunu değiştirmez', stable);
check('Kayıttan deterministik yeniden kurulan maç aynı hash ve geçici son gözlemi üretir', restored);
console.log(`\nPOSSESSION-ANIMATION: ${total - failures}/${total}`);
if (failures) process.exitCode = 1;
