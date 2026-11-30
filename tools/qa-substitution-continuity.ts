// Deterministic substitution, checkpoint and historical ruleset regression.
// The v7 golden file was captured before the v8 entry-fitness change.
import { readFileSync } from 'node:fs';
import { MatchSession } from '../src/engine/session';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint } from '../src/engine/liveCheckpoint';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { hasMatchFlowV7, isMatchRuleset, substitutionEntryFitness, type SimulationInput } from '../src/engine/core/simulationInput';

const fixture = JSON.parse(readFileSync('tools/fixtures/legacy-live-match-flow-v7-risk-sub.json', 'utf8')) as {
  checkpoint: LiveMatchCheckpoint;
  expected: { playerId: string; outgoingId: string; enteredFitness: number; resultHash: string; eventsHash: string; finalHash: string };
};
const { checkpoint: old, expected } = fixture;
const side = old.input.userSide!;
const clubId = side === 'home' ? old.fixture.homeId : old.fixture.awayId;
let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const snapshot = (session: MatchSession) => makeLiveCheckpoint(session, old.fixture, old.seasonNo, old.tacticIdx, old.view);
const restore = (cp: LiveMatchCheckpoint) => restoreLiveCheckpoint(cp, cp.seasonNo, clubId, cp.fixture.day);

{
  const historical = restore(old);
  const entered = historical.getSlots(side).find((slot) => slot.player.id === expected.playerId);
  check('Değişiklikten önce üretilen v7 kayıt checksum ve kondisyonla açılır', validLiveCheckpoint(old) && old.input.ruleset === 'match-flow-v7' && old.stateHash === 'a83143f0' && old.checksum === '422faf25' && entered?.liveFitness === expected.enteredFitness && entered.liveFitness === 98);
  const result = historical.finishNow();
  check('Eski v7 kaydının kalan maç sonucu, olayları ve son durumu değişmez', deterministicReplayHash(result) === expected.resultHash && deterministicReplayHash(historical.getCoreEvents()) === expected.eventsHash && liveSessionHash(historical) === expected.finalHash);
}

{
  const input: SimulationInput = { ...old.input, ruleset: 'match-flow-v8' };
  const original = new MatchSession(input);
  const eligible = original.getBench(side).some((p) => p.id === expected.playerId);
  const accepted = original.queueSub(side, expected.outgoingId, expected.playerId);
  const before = snapshot(original), restoredBefore = restore(before);
  check('v8 ve v7 kaleci kuralları tanınır; onaylı sakat yedek beklerken kayıt yeniden açılır', isMatchRuleset(input.ruleset) && hasMatchFlowV7(input.ruleset) && eligible && accepted && validLiveCheckpoint(before) && restoredBefore.getPendingSubstitutions(side).length === 1 && restoredBefore.getCommandLogHash() === original.getCommandLogHash());
  original.step(); restoredBefore.step();
  const entry = original.getSlots(side).find((slot) => slot.player.id === expected.playerId);
  const after = snapshot(original), restoredAfter = restore(after);
  check('v8 sakat yedeği ilk girişte en fazla %50 kondisyonla başlatır', entry?.liveFitness === 50 && liveSessionHash(original) === liveSessionHash(restoredBefore) && liveSessionHash(original) === liveSessionHash(restoredAfter));
  check('Giriş hesabı mevcut düşük kondisyonu artırmaz; eski v7 değişmez', substitutionEntryFitness({ id: expected.playerId, fitness: 45 }, new Set([expected.playerId]), 'match-flow-v8') === 45 && substitutionEntryFitness({ id: expected.playerId, fitness: 98 }, new Set([expected.playerId]), 'match-flow-v7') === 98 && substitutionEntryFitness({ id: expected.playerId, fitness: 98 }, new Set(), 'match-flow-v8') === 98);
  const a = original.finishNow(), b = restoredAfter.finishNow();
  check('v8 sakat yedek sonrası kayıtlı maç bitişe kadar deterministik devam eder', deterministicReplayHash(a) === deterministicReplayHash(b) && liveSessionHash(original) === liveSessionHash(restoredAfter));
}

{
  const input: SimulationInput = { ...old.input, ruleset: 'match-flow-v8', riskIds: [] };
  const session = new MatchSession(input);
  const outs = session.getSlots(side).filter((slot) => !slot.sentOff && slot.slotGroup !== 'GK').slice(0, 5);
  const ins = session.getBench(side).slice(0, 5);
  const allAccepted = outs.length === 5 && ins.length === 5 && outs.every((slot, index) => session.queueSub(side, slot.player.id, ins[index].id));
  const rejected = !session.queueSub(side, outs[0].player.id, ins[0].id) && !session.canOfferSubstitution(side);
  const pending = session.getPendingSubstitutions(side);
  const cp = snapshot(session), replay = restore(cp);
  check('Beş farklı bekleyen istek sınırı doldurur; yinelenen istek kabul edilmez', allAccepted && rejected && pending.length === 5 && session.subsLeft(side) === 5 && session.getCommandLog().filter((c) => c.type === 'SUB_REQUEST').length === 5);
  check('Sıradaki beş çift yeni saklama alanı olmadan komutlardan geri kurulur', replay.getPendingSubstitutions(side).length === 5 && JSON.stringify(replay.getPendingSubstitutions(side)) === JSON.stringify(pending) && replay.getCommandLogHash() === session.getCommandLogHash());
  session.step(); replay.step();
  const events = session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === side);
  check('Beş değişiklik tek durakta bir kez uygulanır ve sonraki kayıt aynı açılır', session.subsLeft(side) === 0 && session.windowsLeft(side) === 2 && session.getPendingSubstitutions(side).length === 0 && events.length === 5 && ins.every((p) => session.getSlots(side).some((slot) => slot.player.id === p.id)) && liveSessionHash(session) === liveSessionHash(replay) && liveSessionHash(restore(snapshot(session))) === liveSessionHash(session));
}

// The third opportunity is consumed at 5:56; the next possession crosses
// the minute. The fourth request must reuse the already-spent opportunity in
// v8, while a historical v7 command must replay with the old cancellation.
for (const ruleset of ['match-flow-v7', 'match-flow-v8'] as const) {
  const session = new MatchSession({ ...old.input, ruleset, seed: 45003, riskIds: [] });
  let lastMinute = -1;
  for (let index = 0; index < 3; index++) {
    while (!session.done && session.getMinute() === lastMinute) session.step();
    const outgoing = session.getSlots(side).find((slot) => !slot.sentOff && !slot.injured && slot.slotGroup !== 'GK' && !slot.subMinute);
    const incoming = session.getBench(side).find((player) => player.group !== 'GK');
    if (!outgoing || !incoming || !session.queueSub(side, outgoing.player.id, incoming.id)) throw new Error(`${ruleset}: üçüncü durak kurulamadı`);
    session.step(); lastMinute = session.getMinute();
  }
  const outgoing = session.getSlots(side).find((slot) => !slot.sentOff && !slot.injured && slot.slotGroup !== 'GK' && !slot.subMinute);
  const incoming = session.getBench(side).find((player) => player.group !== 'GK');
  if (!outgoing || !incoming) throw new Error(`${ruleset}: dördüncü çift bulunamadı`);
  const beforeMinute = session.getMinute(), canOffer = session.canOfferSubstitution(side);
  const queued = session.queueSub(side, outgoing.player.id, incoming.id);
  const pending = snapshot(session), replay = restore(pending);
  check(`${ruleset}: üçüncü durak sonrası bekleyen komut orijinal sınırında geri kurulur`, session.windowsLeft(side) === 0 && session.subsLeft(side) === 2 && queued && validLiveCheckpoint(pending) && replay.getPendingSubstitutions(side).length === 1 && liveSessionHash(session) === liveSessionHash(replay) && canOffer === (ruleset === 'match-flow-v8'));
  const fresh = session.step(); replay.step();
  const entered = session.getSlots(side).some((slot) => slot.player.id === incoming.id);
  const expected = ruleset === 'match-flow-v8';
  check(`${ruleset}: dakika sınırında ${expected ? 'kabul edilen değişiklik durak harcamadan uygulanır' : 'eski iptal davranışı korunur'}`, session.getMinute() > beforeMinute && entered === expected && session.windowsLeft(side) === 0 && session.subsLeft(side) === (expected ? 1 : 2) && (expected ? fresh.some((event) => event.kind === 'sub') : fresh.some((event) => event.text.includes('IFAB kuralı'))) && liveSessionHash(session) === liveSessionHash(replay) && liveSessionHash(session) === liveSessionHash(restore(snapshot(session))));
  const result = session.finishNow(), replayResult = replay.finishNow();
  check(`${ruleset}: sınır sonrası maç sonucu ve olayları kayıttan deterministik devam eder`, deterministicReplayHash(result) === deterministicReplayHash(replayResult) && liveSessionHash(session) === liveSessionHash(replay));
}

// At the final whistle v8 applies an already accepted request, whereas older
// replays intentionally keep their original terminal-boundary behavior.
for (const ruleset of ['match-flow-v7', 'match-flow-v8'] as const) {
  const input: SimulationInput = { ...old.input, ruleset, seed: 45003, riskIds: [] };
  const dry = new MatchSession(input); dry.finishNow();
  const fullTime = dry.getCoreEvents().find((event) => event.type === 'FULL_TIME')?.second;
  if (fullTime === undefined) throw new Error(`${ruleset}: son düdük yok`);
  const session = new MatchSession(input);
  const availableAtKickoff = session.canOfferSubstitution(side);
  while (!session.done && fullTime - session.getElapsedSeconds() > 128) session.step();
  for (;;) {
    if (session.done) throw new Error(`${ruleset}: son değişiklik sınırı kaçırıldı`);
    const probe = MatchSession.restore(input, session.getCommandLog(), session.getStepCount());
    probe.step();
    if (probe.done) break;
    session.step();
  }
  const outgoing = session.getSlots(side).find((slot) => !slot.sentOff && !slot.injured && slot.slotGroup !== 'GK');
  const incoming = session.getBench(side).find((player) => player.group !== 'GK');
  if (!outgoing || !incoming) throw new Error(`${ruleset}: son düdük çifti bulunamadı`);
  const expected = ruleset === 'match-flow-v8';
  const safeToOffer = session.canOfferSubstitution(side);
  // Directly reconstruct an old previously accepted command even when the
  // new UI conservatively blocks offering it near the whistle.
  const queued = session.queueSub(side, outgoing.player.id, incoming.id);
  const replay = restore(snapshot(session));
  const fresh = session.step(); replay.step();
  const entered = session.getSlots(side).some((slot) => slot.player.id === incoming.id);
  check(`${ruleset}: son düdükte ${expected ? 'kabul edilmiş değişiklik kaybolmaz' : 'eski komut tekrarı korunur, yeni güvenli olmayan onay engellenir'}`, availableAtKickoff && safeToOffer === expected && queued && session.done && replay.done && entered === expected && (expected ? fresh.some((event) => event.kind === 'sub') : !fresh.some((event) => event.kind === 'sub')) && liveSessionHash(session) === liveSessionHash(replay) && liveSessionHash(session) === liveSessionHash(restore(snapshot(session))));
}

console.log(`\nDEĞİŞİKLİK SÜREKLİLİĞİ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
