// Focused checks for the new manager decision, not the full regression suite.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic } from '../src/engine/tactics';
import { autoLineup } from '../src/engine/profiles';
import { chooseSubstitution } from '../src/engine/substitutionAi';
import { MatchSession } from '../src/engine/session';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint } from '../src/engine/liveCheckpoint';
import type { SimulationInput } from '../src/engine/core/simulationInput';

let checks = 0;
function check(label: string, condition: unknown) { assert.ok(condition, label); checks++; console.log(`✓ ${label}`); }
const home = CLUBS[0], away = CLUBS[12];
const tactic = aiDefaultTactic(home, away);
const lineup = autoLineup(genSquad(home, 45001), tactic.formation);
const original = lineup.slots.find((slot) => slot.slotGroup === 'CM')!;
const ratings = { gen: 75, tek: 75, att: 75, def: 75, fiz: 75, men: 75 };
const player = { ...original.player, ratings, group: 'CM' as const, secondary: [], fitness: 85, form: 70, sharpness: 75 };
const slot = { ...original, player, slotGroup: 'CM' as const, liveFitness: 85, yellows: 0 };
const equal = { ...player, id: 'replacement' };
const ctx = { slots: [slot], bench: [equal], tactic, minute: 70, goalsFor: 0, goalsAgainst: 0, home: true, derby: false, ruleset: 'tactics-ai-v3' as const };
check('Eşdeğer ve sağlıklı değişiklik yerine bekleyebilir', chooseSubstitution(ctx) === null);
check('Sarı kart, diğer koşullar eşitken karar puanına katkı sağlar', chooseSubstitution({ ...ctx, slots: [{ ...slot, yellows: 1 }] })?.reason === 'card');
check('Kırmızı kartlı oyuncu değiştirilemez', chooseSubstitution({ ...ctx, slots: [{ ...slot, sentOff: true, liveFitness: 30 }] }) === null);
check('Yeni giren sağlıklı oyuncu hemen tekrar çıkarılmaz', chooseSubstitution({ ...ctx, slots: [{ ...slot, subMinute: 69, liveFitness: 30 }] }) === null);
const tired = { ...slot, liveFitness: 50 };
check('Taze, uygun mevkili yedek yorgun oyuncu için değerlendirilir', chooseSubstitution({ ...ctx, slots: [tired], bench: [{ ...equal, fitness: 98 }] })?.inId === equal.id);
const wrongRole = { ...equal, group: 'GK' as const, secondary: [] };
check('Saha oyuncusunun yerine kaleci önerilmez', chooseSubstitution({ ...ctx, slots: [tired], bench: [wrongRole] }) === null);
const weak = { ...equal, ratings: { gen: 20, tek: 20, att: 20, def: 20, fiz: 20, men: 20 }, fitness: 100 };
check('Sırf yorgun diye çok daha zayıf yedekle değişim zorlanmaz', chooseSubstitution({ ...ctx, slots: [tired], bench: [weak] }) === null);
const first = { ...equal, id: 'a', fitness: 98 }, second = { ...equal, id: 'z', fitness: 98 };
check('Eşit adaylarda sıralama dizi düzeninden bağımsızdır', chooseSubstitution({ ...ctx, slots: [tired], bench: [first, second] })?.inId === 'a' && chooseSubstitution({ ...ctx, slots: [tired], bench: [second, first] })?.inId === 'a');
const keeper = lineup.slots.find((item) => item.slotGroup === 'GK')!;
const backup = { ...keeper.player, id: 'keeper-backup', injuredDays: 0, suspendedMatches: 0 };
const injuredKeeper = { ...keeper, injured: true, liveFitness: 30 };
check('Sakat kaleci yalnız uygun bir kaleciyle değiştirilir', chooseSubstitution({ ...ctx, slots: [injuredKeeper], bench: [equal, backup], injuryOnly: true })?.inId === backup.id);
const attackers = { ...player, id: 'attack', fitness: 95, ratings: { ...ratings, att: 95, def: 60 } };
const defenders = { ...player, id: 'defend', fitness: 95, ratings: { ...ratings, att: 55, def: 90 } };
const choices = { ...ctx, slots: [{ ...slot, liveFitness: 75 }], bench: [attackers, defenders], minute: 85 };
check('Aynı kadroda skor bağlamı hücum/savunma tercihini değiştirebilir', chooseSubstitution({ ...choices, goalsFor: 0, goalsAgainst: 1 })?.inId === 'attack' && chooseSubstitution({ ...choices, goalsFor: 1, goalsAgainst: 0 })?.inId === 'defend');

const v1 = JSON.parse(readFileSync('tools/fixtures/legacy-live-tactics-v1.json', 'utf8'));
const v2 = JSON.parse(readFileSync('tools/fixtures/legacy-live-tactics-v2.json', 'utf8'));
for (const [name, checkpoint, expectedState, expectedResult, expectedEvents] of [
  ['v1', v1, 'fdc05aa4', 'd65d6707', '362f868a'],
  ['v2', v2, 'dc8dddef', 'b3fbb3a9', 'b49a1047'],
] as const) {
  const restored = restoreLiveCheckpoint(checkpoint, 1, checkpoint.fixture.homeId, checkpoint.fixture.day);
  check(`${name} canlı kaydı özgün durumla açılır`, liveSessionHash(restored) === expectedState);
  const result = restored.finishNow();
  check(`${name} kalan maç ve olaylar özgün kurallarla sürer`, deterministicReplayHash(result) === expectedResult && deterministicReplayHash(restored.getCoreEvents()) === expectedEvents);
}
const input: SimulationInput = { ...v1.input, ruleset: 'tactics-ai-v3' };
// Keep the original v3 AI coverage above and below, but exercise the new
// same-window and final-whistle guarantees only under the v8 match rules.
const currentInput: SimulationInput = { ...input, ruleset: 'match-flow-v8' };
const session = new MatchSession(input);
while (!session.done && session.getMinute() < 70) session.step();
const state = liveSessionHash(session), ledger = session.getCommandLogHash();
const suggestion = session.getSubstitutionSuggestion('home');
check('Öneri okumak maç durumunu veya komut günlüğünü değiştirmez', liveSessionHash(session) === state && session.getCommandLogHash() === ledger && JSON.stringify(suggestion) === JSON.stringify(session.getSubstitutionSuggestion('home')));
check('Rakip AI kullanıcı tarafında otomatik değişiklik yapmaz', session.getCoreEvents().every((event) => event.type !== 'SUBSTITUTION' || event.side !== 'home'));
const out = session.getSlots('home').find((item) => !item.sentOff && item.slotGroup !== 'GK')!;
const bench = session.getBench('home')[0];
check('Elle seçilen değişiklik mevcut komut yolundan kabul edilir', session.queueSub('home', out.player.id, bench.id));
const afterQueue = session.getSubstitutionSuggestion('home');
check('Bekleyen komuttaki oyuncular yeniden önerilmez', !afterQueue || (afterQueue.outId !== out.player.id && afterQueue.inId !== bench.id));
const checkpoint = makeLiveCheckpoint(session, v1.fixture, v1.seasonNo, v1.tacticIdx, v1.view);
const restored = restoreLiveCheckpoint(JSON.parse(JSON.stringify(checkpoint)), 1, v1.fixture.homeId, v1.fixture.day);
check('Yeni AI ve bekleyen komutla canlı durum aynı şekilde yeniden açılır', liveSessionHash(session) === liveSessionHash(restored));
const result = session.finishNow(), replayed = restored.finishNow();
check('Yeni AI tekrarı aynı maç sonucunu ve olay günlüğünü üretir', JSON.stringify(result) === JSON.stringify(replayed) && JSON.stringify(session.getCoreEvents()) === JSON.stringify(restored.getCoreEvents()));
check('Rakibin değişiklikleri oyuncu ve durak sınırlarını aşmaz', session.subsLeft('away') >= 0 && session.windowsLeft('away') >= 0 && session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === 'away').length <= 5);
const homeSubs = session.getCoreEvents().filter((event) => event.type === 'SUBSTITUTION' && event.side === 'home');
check('Kullanıcı tarafında yalnız onaylanan değişiklik gerçekleşir ve olay olarak yazılır', homeSubs.length === 1 && homeSubs[0].type === 'SUBSTITUTION' && homeSubs[0].playerOutId === out.player.id && homeSubs[0].playerInId === bench.id);

// A genuine AI injury before the planned 60th-minute decision: no fabricated
// internal state, and the resulting substitution is visible in both ledgers.
const injurySession = new MatchSession({ ...input, seed: 62000 });
let injuryId: string | undefined;
while (!injurySession.done && injurySession.getMinute() < 55 && !injuryId) {
  const fresh = injurySession.step();
  injuryId = fresh.find((event) => event.side === 'away' && event.kind === 'injury' && event.playerId && injurySession.getSlots('away').some((slot) => slot.player.id === event.playerId && slot.injured))?.playerId;
}
const emergencyChoice = injurySession.getSubstitutionSuggestion('away');
const emergencyEvents = injurySession.step();
check('Rakip gerçek sakatlıkta planlı dakikayı beklemeden uygun yedekle değişir', !!injuryId && emergencyChoice?.reason === 'injury' && emergencyChoice.outId === injuryId && emergencyEvents.some((event) => event.side === 'away' && event.kind === 'sub') && injurySession.getCoreEvents().some((event) => event.type === 'SUBSTITUTION' && event.side === 'away' && event.playerOutId === injuryId));

// Consume three separate windows, then accept one more exchange during the
// current opportunity. The next step crosses a minute in this deterministic
// seed: acceptance must not silently turn into a rejected request.
function useThreeWindows(current: MatchSession) {
  for (let window = 0; window < 3; window++) {
    const leaving = current.getSlots('home').find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff && slot.subMinute === undefined)!;
    const entering = current.getBench('home')[0];
    assert.ok(current.queueSub('home', leaving.player.id, entering.id));
    current.step();
    assert.equal(current.windowsLeft('home'), 2 - window);
    if (window < 2) { const target = current.getMinute() + 3; while (!current.done && current.getMinute() < target) current.step(); }
  }
}
const windowSession = new MatchSession(currentInput);
useThreeWindows(windowSession);
const windowMinute = windowSession.getMinute();
const windowOut = windowSession.getSlots('home').find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff && slot.subMinute === undefined)!;
const windowIn = windowSession.getBench('home')[0];
check('Son durakta yeni kurallı istek açıkken kabul edilebilir', windowSession.windowsLeft('home') === 0 && windowSession.canOfferSubstitution('home') && windowSession.queueSub('home', windowOut.player.id, windowIn.id));
const waiting = makeLiveCheckpoint(windowSession, v1.fixture, v1.seasonNo, v1.tacticIdx, v1.view);
const waitingReplay = restoreLiveCheckpoint(JSON.parse(JSON.stringify(waiting)), 1, v1.fixture.homeId, v1.fixture.day);
check('Aynı duraktaki bekleyen istek kayıttan güvenle yeniden oynatılır', liveSessionHash(windowSession) === liveSessionHash(waitingReplay) && windowSession.getCommandLogHash() === waitingReplay.getCommandLogHash());
const windowEvents = windowSession.step(); waitingReplay.step();
check('Dakika değişse de kabul edilen aynı-durak isteği uygulanır; yeni hak harcanmaz', windowSession.getMinute() > windowMinute && windowSession.getSlots('home').some((slot) => slot.player.id === windowIn.id) && windowSession.subsLeft('home') === 1 && windowSession.windowsLeft('home') === 0 && !windowEvents.some((event) => event.text.includes('işlem iptal')) && liveSessionHash(windowSession) === liveSessionHash(waitingReplay));
check('Üç duraktan sonra yeni durakta tekrar değişiklik önerilmez', !windowSession.canOfferSubstitution('home') && windowSession.getSubstitutionSuggestion('home') === null);
while (!windowSession.done && windowSession.getMinute() < 45) windowSession.step();
const halfOut = windowSession.getSlots('home').find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff)!;
const halfIn = windowSession.getBench('home')[0];
const halfQueued = windowSession.canOfferSubstitution('home') && windowSession.queueSub('home', halfOut.player.id, halfIn.id);
windowSession.step();
check('Üç durak doluyken devre arası ücretsiz beşinci değişiklik yapılabilir', halfQueued && windowSession.getSlots('home').some((slot) => slot.player.id === halfIn.id) && windowSession.subsLeft('home') === 0 && windowSession.windowsLeft('home') === 0 && !windowSession.canOfferSubstitution('home'));
for (const ruleset of ['tactics-v2', 'tactics-ai-v3', 'match-flow-v7'] as const) {
  const historical = new MatchSession({ ...input, ruleset });
  useThreeWindows(historical);
  const safeOldOffer = !historical.canOfferSubstitution('home');
  while (!historical.done && historical.getMinute() < 45) historical.step();
  check(`${ruleset}: eski tekrar kuralı değişmez; arayüz riskli son durak yerine devre arasını sunar`, safeOldOffer && historical.canOfferSubstitution('home'));
}

// An accepted late substitution must not disappear when the next step reaches
// full time. Locate that boundary through ordinary deterministic replay.
const terminal = new MatchSession(currentInput);
while (!terminal.done && terminal.getMinute() < 89) terminal.step();
while (!terminal.done) {
  const trial = MatchSession.restore(terminal.getSimulationInput(), terminal.getCommandLog(), terminal.getStepCount());
  trial.step();
  if (trial.done) break;
  terminal.step();
}
const lastOut = terminal.getSlots('home').find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff)!;
const lastIn = terminal.getBench('home')[0];
const lastSecond = terminal.getElapsedSeconds();
const lateAccepted = !!lastOut && !!lastIn && terminal.queueSub('home', lastOut.player.id, lastIn.id);
const lateCheckpoint = makeLiveCheckpoint(terminal, v1.fixture, v1.seasonNo, v1.tacticIdx, v1.view);
const lateReplay = restoreLiveCheckpoint(JSON.parse(JSON.stringify(lateCheckpoint)), 1, v1.fixture.homeId, v1.fixture.day);
const terminalEvents = terminal.step(); lateReplay.step();
const logged = terminal.getCoreEvents().find((event) => event.type === 'SUBSTITUTION' && event.side === 'home' && event.playerInId === lastIn.id);
check('Son düdükten önce onaylanan değişiklik terminal adımda kaybolmaz', lateAccepted && terminal.done && terminal.getSlots('home').some((slot) => slot.player.id === lastIn.id) && terminalEvents.some((event) => event.kind === 'sub' && event.side === 'home') && !!logged && logged.second === lastSecond);
check('Son dakika değişikliğinin kayıt tekrarı ve sonuç günlüğü aynıdır', terminal.done && lateReplay.done && liveSessionHash(terminal) === liveSessionHash(lateReplay) && JSON.stringify(terminal.getCoreEvents()) === JSON.stringify(lateReplay.getCoreEvents()));
console.log(`\nAI yöneticisi: ${checks} odaklı kontrol geçti.`);
