// Deterministic checks for the presentation-only live broadcast and v1 recovery.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { matchEventsToDemo } from '../src/engine/adapter';
import { MatchSession } from '../src/engine/session';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { broadcastScore, halftimeScoreFromFacts, liveBroadcastDwellMs, pitchCueForEvent, recordedCueZones, recordedPossessionSignal, recoverPendingBroadcast, recoverRevealedInjury } from '../src/engine/liveBroadcast';
import { liveSessionHash, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint } from '../src/engine/liveCheckpoint';
import type { CoreMatchEvent } from '../src/engine/core/types';
import type { DemoMatchEvent } from '../src/store/game';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const previous: DemoMatchEvent = { minute: 4, kind: 'info', text: 'Önceki motor olayı.' };
const batch: DemoMatchEvent[] = [
  { minute: 8, side: 'home', kind: 'save', text: 'Kurtarış', path: ['C-M', 'C-A'], anim: { eventType: 'shot', outcome: 'save', actors: ['shooter'] } },
  { minute: 8, side: 'home', kind: 'chance', text: 'Korner', path: ['C-A'] },
  { minute: 8, side: 'away', kind: 'card', text: 'Sarı kart', anim: { eventType: 'card', outcome: 'yellow' } },
  { minute: 8, side: 'away', kind: 'var', text: 'VAR kararı' },
];
const note: DemoMatchEvent = { minute: 8, kind: 'coach', text: 'Gerçek antrenör notu.' };
const all = [previous, ...batch];
const trace = { beforeEventCount: 1, events: batch };
const before = JSON.stringify({ all, batch });
const partial = recoverPendingBroadcast([previous, batch[0], note, batch[1]], all, trace);
check('Yalnız gösterilen önekten sonraki kart ve VAR sıralı kurtarılır', partial.status === 'partial' && equal(partial.pending, batch.slice(2)));
const afterNote = recoverPendingBroadcast([previous, batch[0], note], all, trace);
check('Kısmi yayından sonra eklenen not, yenilemede son motor işaretinin yerini almaz', afterNote.lastPresented === batch[0] && equal(afterNote.pending, batch.slice(1)));
check('Eksiksiz eski görünümde son adım veya geçmiş yeniden oynatılmaz', recoverPendingBroadcast([previous, ...batch, note], all, trace).status === 'complete');
check('İlk olay yoksa kalan sıra tahmin edilmez', recoverPendingBroadcast([previous, batch[1]], all, trace).status === 'ambiguous');
check('Sırası bozuk veya fazla olay içeren görünüm yeniden oynatılmaz', recoverPendingBroadcast([previous, batch[1], batch[0]], all, trace).status === 'ambiguous' && recoverPendingBroadcast([previous, ...batch, batch[3]], all, trace).status === 'ambiguous');
check('Önceki adımda birebir aynı olay varsa kimlik uydurulmaz', recoverPendingBroadcast([batch[0], previous, batch[0]], [batch[0], previous, ...batch], { beforeEventCount: 2, events: batch }).status === 'ambiguous');
check('Motorun son adım konumu veya içeriği uyuşmazsa kurtarma güvenli kalır', recoverPendingBroadcast([previous, batch[0]], all, { beforeEventCount: 0, events: batch }).status === 'ambiguous');
check('Aynı partide birebir tekrarlanan satırlar sayılarak sırada tutulur', equal(recoverPendingBroadcast([previous, batch[0], batch[0]], [previous, batch[0], batch[0], batch[1]], { beforeEventCount: 1, events: [batch[0], batch[0], batch[1]] }).pending, [batch[1]]));
check('Sunum kurtarması olay nesnelerini veya motor sırasını değiştirmez', JSON.stringify({ all, batch }) === before);

const injuryA: DemoMatchEvent = { minute: 8, side: 'home', kind: 'injury', text: 'A sakatlandı.', playerId: 'a', anim: { eventType: 'injury', actors: ['a'] } };
const injuryB: DemoMatchEvent = { minute: 12, side: 'home', kind: 'injury', text: 'B sakatlandı.', playerId: 'b', anim: { eventType: 'injury', actors: ['b'] } };
const repeatA: DemoMatchEvent = { ...injuryA, minute: 16, text: 'A yeniden sakatlandı.' };
const injuries = [injuryA, injuryB];
const injuryBefore = JSON.stringify(injuries);
check('Birden fazla gösterilmiş, tedavisiz eski sakatlık sırayla kurtarılır',
  recoverRevealedInjury(injuries, injuries, ['a', 'b'], 'home') === injuryB
  && recoverRevealedInjury(injuries, injuries, ['a'], 'home') === injuryA);
check('Gösterilmemiş sakatlık ve aynı oyuncunun gösterilmemiş yeni sakatlığı önden açıklanmaz',
  recoverRevealedInjury([injuryA], injuries, ['a', 'b'], 'home') === injuryA
  && recoverRevealedInjury([injuryA], [injuryA, repeatA], ['a'], 'home') === null);
check('Birebir yinelenen gerçek sakatlık satırının eksik kopyası görünmüş sayılmaz',
  recoverRevealedInjury([injuryA], [injuryA, { ...injuryA }], ['a'], 'home') === null
  && recoverRevealedInjury([injuryA, { ...injuryA }], [injuryA, { ...injuryA }], ['a'], 'home') !== null);
const legacyInjury = { ...injuryA, anim: undefined };
check('Eski görünüm animasyon alanı olmadan da gerçek olayla eşleşir; başka taraf/uydurma satır seçilmez',
  recoverRevealedInjury([legacyInjury], [injuryA], ['a'], 'home') === legacyInjury
  && recoverRevealedInjury(injuries, injuries, ['a', 'b'], 'away') === null
  && recoverRevealedInjury([injuryA], [], ['a'], 'home') === null);
check('Açıkça kapatılan eksik eski bildirim hemen tekrar açılmaz; başka gerçek sakatlık korunur',
  recoverRevealedInjury(injuries, injuries, ['a', 'b'], 'home', { ...injuryB, playerId: undefined }) === injuryA
  && JSON.stringify(injuries) === injuryBefore);

const goal: DemoMatchEvent = { minute: 12, side: 'home', kind: 'goal', text: 'Gol', path: ['L-M', 'C-A'], anim: { eventType: 'shot', outcome: 'goal', actors: ['p1'] } };
const awayGoal: DemoMatchEvent = { ...goal, side: 'away', text: 'Deplasman golü' };
const disallowed: DemoMatchEvent = { ...goal, text: 'Gol iptal edildi.' };
const score = { home: 3, away: 2 };
check('Bekleyen iki tarafın golleri yalnız sunulan skordan düşülür; motor verisi değişmez',
  equal(broadcastScore(score, [goal, awayGoal, goal, disallowed]), { home: 1, away: 1 }) && equal(score, { home: 3, away: 2 })
  && equal(broadcastScore(score, []), score));
check('İptal, tarafı belirsiz veya tutarsız eski görünümde sahte skor üretilmez',
  equal(broadcastScore(score, [disallowed]), score) && equal(broadcastScore(score, [{ ...goal, side: 'neutral' }]), score)
  && equal(broadcastScore({ home: 0, away: 1 }, [goal]), { home: 0, away: 1 }));
const goalTrace = { beforeEventCount: 1, events: [goal] };
const goalAll = [previous, goal];
check('Tek gollü adımda ilk satır henüz görünmediyse eşsiz eski olayla güvenli kurtarılır',
  equal(recoverPendingBroadcast([previous, note], goalAll, goalTrace).pending, [goal])
  && recoverPendingBroadcast([previous, goal], goalAll, goalTrace).status === 'complete');
check('Eski veya belirsiz görünümde referans, taraf ve benzersiz olay yoksa gol tekrar edilmez',
  recoverPendingBroadcast([], goalAll, goalTrace).status === 'ambiguous'
  && recoverPendingBroadcast([previous], [previous, { ...goal, side: 'neutral' }], { beforeEventCount: 1, events: [{ ...goal, side: 'neutral' }] }).status === 'ambiguous'
  && recoverPendingBroadcast([previous], [previous, goal, goal], { beforeEventCount: 1, events: [goal] }).status === 'ambiguous'
  && recoverPendingBroadcast([previous], [previous, batch[0], goal], { beforeEventCount: 1, events: [batch[0], goal] }).status === 'ambiguous');
check('Gol gösterilmeden önce iki gollü bir partinin bütünü, gösterilince yalnız kalanı kurtarılır',
  equal(recoverPendingBroadcast([previous], [previous, goal, awayGoal], { beforeEventCount: 1, events: [goal, awayGoal] }).pending, [goal, awayGoal])
  && equal(recoverPendingBroadcast([previous, goal, note], [previous, goal, awayGoal], { beforeEventCount: 1, events: [goal, awayGoal] }).pending, [awayGoal]));
const card: DemoMatchEvent = { minute: 12, side: 'away', kind: 'card', text: 'Sarı kart' };
check('Geçerli saha rotası yalnız kaydedilen iki bölgedir; aktör de kayıttandır', equal(recordedCueZones(goal), ['L-M', 'C-A']) && equal(pitchCueForEvent(goal, 1, false, []).actors, ['p1']));
check('Taraf veya bölge bilinmiyorsa kısmi rota ve aktör uydurulmaz', recordedCueZones({ ...goal, side: undefined }) === undefined && recordedCueZones({ ...goal, path: ['C-M', 'BAD'] as any }) === undefined && pitchCueForEvent(card, 2, false, []).actors === undefined);
check('Derbi kartına kaydedilmemiş itişme ve vole eklenmez', !pitchCueForEvent(card, 2, false, []).brawl && !pitchCueForEvent(card, 2, false, []).actionType && !pitchCueForEvent({ ...goal, anim: { eventType: 'volley', outcome: 'goal' } }, 3, false, []).actionType);
check('Doğrulanmamış direk özel saha sinyaline dönüşmez', !pitchCueForEvent({ ...card, visualEvent: 'woodwork' }, 3, false, []).actionType);
const clearance: DemoMatchEvent = { minute: 12, side: 'home', kind: 'chance', text: 'Çizgiden çıkarıldı', anim: { eventType: 'line_clearance', outcome: 'clearance' } };
check('Çizgi vurgusu yalnız kaydedilmiş uygun aksiyon ve sonuçla gösterilir', pitchCueForEvent(clearance, 3, false, []).actionType === 'line_clearance'
  && !pitchCueForEvent({ ...clearance, anim: { eventType: 'line_clearance', outcome: 'miss' } }, 3, false, []).actionType
  && !pitchCueForEvent({ ...card, visualEvent: 'line_clearance' as any }, 3, false, []).actionType);
const cancelled: DemoMatchEvent = { ...goal, text: 'Gol VAR ile iptal edildi.' };
check('İptal edilen eski gol satırı sahada gol kutlamasına dönüşmez', pitchCueForEvent(cancelled, 3, false, []).kind === 'info' && !pitchCueForEvent(cancelled, 3, false, []).actionType);
const free: DemoMatchEvent = { minute: 20, side: 'home', kind: 'info', text: 'Faul', visualEvent: 'free_kick' };
const restart = (kind: 'free_kick' | 'penalty', id: string): CoreMatchEvent => ({ type: 'RESTART_AWARDED', id, second: 1200, minute: 20, side: 'home', restartType: kind, takerId: 'p1', takerSelection: 'assigned', refereeId: 'ref' });
check('Serbest vuruş görsel türü yalnız eşsiz gerçek duran top olgusuyla gösterilir', pitchCueForEvent(free, 4, false, [restart('free_kick', 'a')]).actionType === 'free_kick' && !pitchCueForEvent(free, 4, false, []).actionType && !pitchCueForEvent(free, 4, false, [restart('penalty', 'b')]).actionType && !pitchCueForEvent(free, 4, false, [restart('free_kick', 'a'), restart('penalty', 'b')]).actionType);
const speedDurations = (['x1', 'x2', 'x4'] as const).map((speed) => liveBroadcastDwellMs(goal, speed));
check('Üç hız olay bekleme süresini küçültür ama sıfırlamaz', speedDurations[0] > speedDurations[1] && speedDurations[1] > speedDurations[2] && speedDurations[2] >= 200, speedDurations.join(' / '));
check('Eski kayıttaki çok uzun rota sınırsız beklemeye veya kısmi rota çizimine yol açmaz', liveBroadcastDwellMs({ ...goal, path: Array(100).fill('C-M') }, 'x4') <= 900 && recordedCueZones({ ...goal, path: Array(100).fill('C-M') }) === undefined);
check('Kart rengi ancak kayıtlı sonuç veya açık metin varsa seçilir', pitchCueForEvent(card, 1, false, []).color === '#f3c64e'
  && pitchCueForEvent({ ...card, text: 'Kart' }, 1, false, []).color === undefined
  && pitchCueForEvent({ ...card, text: 'Kart', anim: { eventType: 'card', outcome: 'red-direct' } }, 1, false, []).color === '#ef4444');
const pressRow: DemoMatchEvent = { minute: 10, kind: 'info', side: 'home', playerId: 'winner', text: 'Pres', path: ['C-M'], anim: { eventType: 'routine', attackingTeamId: 'h', path: ['C-M'], actors: ['winner'] } };
const pressFact: CoreMatchEvent = { type: 'PRESS_RECOVERY', id: 'p1', second: 620, minute: 10, side: 'home', zone: 'C-M', playerId: 'winner', dispossessedId: 'opponent' };
const passRow: DemoMatchEvent = { minute: 10, kind: 'info', side: 'away', playerId: 'passer', text: 'Pas', path: ['C-M', 'C-D'], anim: { eventType: 'routine', attackingTeamId: 'a', path: ['C-M', 'C-D'], actors: ['passer', 'receiver'] } };
const passFact: CoreMatchEvent = { type: 'BACKPASS_COMPLETED', id: 'b1', second: 620, minute: 10, side: 'away', fromZone: 'C-M', toZone: 'C-D', passerId: 'passer', receiverId: 'receiver' };
const possessionFacts = [pressFact, passFact];
const factsBefore = JSON.stringify({ pressRow, passRow, possessionFacts });
check('Pres ve geri pas işaretleri eşsiz kayıtlı olgu, bölge ve oyuncularla eşleşir', recordedPossessionSignal(pressRow, possessionFacts, 620) === 'press'
  && recordedPossessionSignal(passRow, possessionFacts, 620) === 'backpass'
  && pitchCueForEvent(passRow, 7, false, possessionFacts, 620).signal === 'backpass');
check('Eksik, başka saniyede, mükerrer veya çelişkili kanıttan özel aksiyon çıkarılmaz',
  !recordedPossessionSignal(pressRow, [], 620) && !recordedPossessionSignal(pressRow, possessionFacts)
  && !recordedPossessionSignal(pressRow, possessionFacts, 621)
  && !recordedPossessionSignal(pressRow, [pressFact, { ...pressFact, id: 'duplicate' }], 620)
  && !recordedPossessionSignal({ ...passRow, anim: { ...passRow.anim!, actors: ['passer', 'other'] } }, possessionFacts, 620)
  && !recordedPossessionSignal({ ...passRow, path: ['C-M', 'L-D'] }, possessionFacts, 620)
  && !recordedPossessionSignal({ ...pressRow, side: 'neutral' }, possessionFacts, 620));
const possessionDurations = (['x1', 'x2', 'x4'] as const).map((speed) => liveBroadcastDwellMs(passRow, speed, possessionFacts, 620));
check('Doğrulanmış pasın üç hızda okunur süresi vardır; gol ve kurtarış daha önemli kalır', equal(possessionDurations, [700, 320, 200])
  && (['x1', 'x2', 'x4'] as const).every((speed, i) => liveBroadcastDwellMs(goal, speed) > possessionDurations[i])
  && liveBroadcastDwellMs(passRow, 'x4', possessionFacts, 621) === 90, possessionDurations.join(' / '));
check('Yeni görsel sınıflandırma olayları veya motor olgularını değiştirmez', JSON.stringify({ pressRow, passRow, possessionFacts }) === factsBefore);
const facts = [
  { type: 'GOAL_CONFIRMED', side: 'home' },
  { type: 'GOAL_DISALLOWED', side: 'away' },
  { type: 'HALF_TIME' },
  { type: 'GOAL_CONFIRMED', side: 'away' },
] as CoreMatchEvent[];
check('Devre skoru düdükten önceki teyitli gollerden gelir; aynı adımdaki sonraki gol sayılmaz', equal(halftimeScoreFromFacts(facts), { home: 1, away: 0 }) && halftimeScoreFromFacts(facts.slice(0, 2)) === null);

const [home, away] = CLUBS.filter((club) => club.league === 'zirve').slice(0, 2);
const input: MatchInput = {
  homeClub: home, awayClub: away, homeSquad: genSquad(home, 20261024), awaySquad: genSquad(away, 20261024),
  homeTactic: aiDefaultTactic(home, away), awayTactic: aiDefaultTactic(away, home), seed: 1000,
  goalPace: 'dengeli', randomness: 'normal', userSide: 'home',
};
let realPress = 0, realPass = 0, realSignalsSafe = true, realHashSafe = true;
for (let seed = 1000; seed < 1006; seed++) {
  const session = new MatchSession({ ...toSimulationInput(input), seed, ruleset: 'possession-v4' });
  while (!session.done) {
    const fresh = matchEventsToDemo(session.step());
    for (const row of fresh) {
      const expected = row.text.includes('presle topu kazandı') ? 'press' : row.text.includes('geriye oynadı;') ? 'backpass' : undefined;
      if (!expected && row.anim?.eventType !== 'routine') continue;
      const beforeHash = liveSessionHash(session);
      const cue = pitchCueForEvent(row, 1, false, session.getCoreEvents(), session.getElapsedSeconds());
      liveBroadcastDwellMs(row, 'x4', session.getCoreEvents(), session.getElapsedSeconds());
      realHashSafe &&= beforeHash === liveSessionHash(session);
      // Ambiguous duplicate facts may legitimately suppress a cue; never label
      // a different real narration as a press or backpass.
      if (cue.signal === 'press') realPress++;
      if (cue.signal === 'backpass') realPass++;
      if (cue.signal) realSignalsSafe &&= cue.signal === expected;
    }
  }
}
check('Altı gerçek v4 maçında pres ve geri pas görselleri yalnız karşılık gelen gerçek satırlarda görünür', realSignalsSafe && realPress > 0 && realPass > 0, `${realPress} pres · ${realPass} geri pas`);
check('Gerçek v4 yayın animasyonunu okumak motorun canlı hash değerini değiştirmez', realHashSafe);
// Keep the original multi-event and halftime seed paired with its v3 rules.
const historicalInput = { ...toSimulationInput(input), ruleset: 'tactics-ai-v3' as const };
const original = new MatchSession(historicalInput);
let rawBatch: ReturnType<MatchSession['step']> = [];
while (!original.done) {
  rawBatch = original.step();
  if (rawBatch.length >= 3 && rawBatch[0].kind === 'save') break;
}
const originalHash = liveSessionHash(original);
const restored = MatchSession.restore(original.getSimulationInput(), original.getCommandLog(), original.getStepCount());
const replayed = restored.getRestoredStepPresentation();
const engineEvents = matchEventsToDemo(restored.getEvents());
const realBatch = matchEventsToDemo(rawBatch);
check('Gerçek çok olaylı adımın replay gözlemi motor sırasıyla aynıdır', !!replayed && equal(matchEventsToDemo(replayed.events), realBatch) && equal(engineEvents.slice(replayed.beforeEventCount, replayed.beforeEventCount + realBatch.length), realBatch), realBatch.map((event) => event.kind).join(' → '));
const realPrefix = engineEvents.slice(0, replayed!.beforeEventCount + 1);
const realRecovery = recoverPendingBroadcast(realPrefix, engineEvents, { beforeEventCount: replayed!.beforeEventCount, events: realBatch });
check('Gerçek adımın bir satırı kaydedilmişse yalnız kalan gerçek satırlar kurtarılır', realRecovery.status === 'partial' && equal(realRecovery.pending, realBatch.slice(1)));
check('Gözlem ve kurtarma motor hash değerini değiştirmez', originalHash === liveSessionHash(original) && originalHash === liveSessionHash(restored));
const interleaved = MatchSession.restore(original.getSimulationInput(), original.getCommandLog(), original.getStepCount());
const acceptedShout = interleaved.useShout('home', 'pump').ok;
const afterCommand = MatchSession.restore(interleaved.getSimulationInput(), interleaved.getCommandLog(), interleaved.getStepCount());
const commandTrace = afterCommand.getRestoredStepPresentation();
const commandEvents = matchEventsToDemo(afterCommand.getEvents());
const commandRecovery = recoverPendingBroadcast([...realPrefix, commandEvents[commandEvents.length - 1]], commandEvents,
  commandTrace && { beforeEventCount: commandTrace.beforeEventCount, events: matchEventsToDemo(commandTrace.events) });
check('Kuyruk ortasındaki gerçek motor komutu tekrar oynatılırken eksik sıra güvenle kurtarılır', acceptedShout && commandRecovery.status === 'partial' && equal(commandRecovery.pending, realBatch.slice(1)) && liveSessionHash(interleaved) === liveSessionHash(afterCommand));
const commandResultA = interleaved.finishNow(), commandResultB = afterCommand.finishNow();
check('Araya giren komuttan sonra maçın devamı ve ham sonucu aynıdır', equal(commandResultA, commandResultB) && liveSessionHash(interleaved) === liveSessionHash(afterCommand));
const resultA = original.finishNow(), resultB = restored.finishNow();
check('Kurtarılmış oturumun tüm kalan sonucu, RNG ve olayları aynıdır', equal(resultA, resultB) && liveSessionHash(original) === liveSessionHash(restored));

const atHalf = new MatchSession(historicalInput);
let halfBatch: ReturnType<MatchSession['step']> = [];
while (!atHalf.done) {
  halfBatch = atHalf.step();
  if (halfBatch.some((event) => event.kind === 'half' && event.minute === 45)) break;
}
const beforeHalf = halftimeScoreFromFacts(atHalf.getCoreEvents());
const afterHalf = atHalf.getStats();
check('Gerçek devre/gol partisinde ara skor sonraki golü içermez', halfBatch.some((event) => event.kind === 'goal') && !!beforeHalf && beforeHalf.home + beforeHalf.away + 1 === afterHalf.hg + afterHalf.ag, halfBatch.map((event) => event.kind).join(' → '));
for (const file of ['legacy-live-tactics-v1.json', 'legacy-live-tactics-v2.json']) {
  const checkpoint = JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')) as LiveMatchCheckpoint;
  const old = restoreLiveCheckpoint(checkpoint, checkpoint.seasonNo, checkpoint.input.homeClub.id, checkpoint.fixture.day);
  const last = old.getRestoredStepPresentation();
  const recovery = recoverPendingBroadcast(checkpoint.view.events, matchEventsToDemo(old.getEvents()), last && { beforeEventCount: last.beforeEventCount, events: matchEventsToDemo(last.events) });
  check(`${file}: eski checksum ve motor hash korunur, geçmiş kuyruğa alınmaz`, validLiveCheckpoint(checkpoint) && liveSessionHash(old) === checkpoint.stateHash && recovery.pending.length === 0);
}
console.log(`\nMAÇ SUNUMU AŞAMA 2: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
