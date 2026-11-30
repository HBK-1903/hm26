// v7 goalkeeper availability: unit probes, injected rare edges, and a real
// deterministic injury/checkpoint. Nothing here changes a production save.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, simulateMatch, type MatchInput } from '../src/engine/engine';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { MatchSession } from '../src/engine/session';
import { autoLineup, isActiveOnPitch, keeperAbility, lineupWithKeeperRole, resolveKeeper, teamProfile, type LineupSlot } from '../src/engine/profiles';
import { matchEventsToDemo } from '../src/engine/adapter';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { replaySimulation } from '../src/engine/core/replayCore';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const ht = aiDefaultTactic(home, away), at = aiDefaultTactic(away, home);
const input = (seed: number): MatchInput => ({ homeClub: home, awayClub: away, homeSquad, awaySquad,
  homeTactic: ht, awayTactic: at, seed, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home' });
const slots = autoLineup(homeSquad, ht.formation).slots;
const keeper = slots.find((slot) => slot.slotGroup === 'GK')!;
const off = slots.map((slot) => slot === keeper ? { ...slot, injured: true } : slot);
const temporary = resolveKeeper(off, 'match-flow-v7');
const projected = lineupWithKeeperRole(off, 'match-flow-v7');
check('Yeni maç v8 kullanır ve v7 kaleci kuralını korur', toSimulationInput(input(85022)).ruleset === 'match-flow-v8'
  && resolveKeeper(slots, 'match-flow-v7') === keeper);
check('Sakat/kırmızı GK yerine yalnız aktif, deterministik ve kadrodaki oyuncu seçilir', !!temporary && temporary !== keeper && isActiveOnPitch(temporary)
  && temporary === resolveKeeper(off, 'match-flow-v7') && off.includes(temporary)
  && keeperAbility(temporary) === Math.max(...off.filter(isActiveOnPitch).map(keeperAbility))
  && resolveKeeper(slots.map((s) => s === keeper ? { ...s, sentOff: true } : s), 'match-flow-v7')?.player.id === temporary.player.id);
check('Geçici kaleci saha pozisyonunu kaplar, özgün kadro ve oyuncu pozisyonu değişmez', !!temporary
  && projected.find((s) => s.player.id === temporary.player.id)?.slotGroup === 'GK'
  && temporary.slotGroup !== 'GK' && slots.find((s) => s.player.id === temporary.player.id)?.slotGroup === temporary.slotGroup
  && projected.filter(isActiveOnPitch).length === off.filter(isActiveOnPitch).length);
check('Saha oyuncusunun kaleci becerisi genel puanı sayılmaz; kayıtlı kalecilik puanı kullanılabilir', !!temporary
  && keeperAbility(temporary) <= 45 && keeperAbility(temporary) < temporary.player.ratings.gen
  && keeperAbility({ ...temporary, player: { ...temporary.player, ratings: { ...temporary.player.ratings, kal: 66 } } }) === 66);
check('Hiç aktif oyuncu yoksa oyuncu uydurulmaz; v6 eski kaleciye dönmeye devam eder', !resolveKeeper(off.map((slot) => ({ ...slot, sentOff: true })), 'match-flow-v7')
  && resolveKeeper(off, 'match-flow-v6')?.player.id === keeper.player.id);
const specialistElsewhere: LineupSlot = { ...keeper, slotGroup: 'CM', injured: false, player: { ...keeper.player, id: 'test-specialist', ratings: { ...keeper.player.ratings, kal: 50 } } };
const giftedOutfielder: LineupSlot = { ...off.find((slot) => slot.slotGroup !== 'GK')!, player: { ...off.find((slot) => slot.slotGroup !== 'GK')!.player, id: 'test-outfielder', ratings: { ...off.find((slot) => slot.slotGroup !== 'GK')!.player.ratings, kal: 99 } } };
const sameA = { ...giftedOutfielder, player: { ...giftedOutfielder.player, id: 'first' } }, sameB = { ...giftedOutfielder, player: { ...giftedOutfielder.player, id: 'second' } };
check('Boş kalede sahadaki uzman önce gelir; eşit geçici adaylarda kadro sırası kazanır',
  resolveKeeper([off[0], giftedOutfielder, specialistElsewhere], 'match-flow-v7')?.player.id === 'test-specialist'
  && resolveKeeper([off[0], sameA, sameB], 'match-flow-v7')?.player.id === 'first');
check('V7 takım profili sakat GK puanına değil aktif geçici kaleciye bağlıdır', !!temporary
  && teamProfile(off, ht, { home: true, derby: false, ruleset: 'match-flow-v7' }).keeper
    < teamProfile(slots, ht, { home: true, derby: false, ruleset: 'match-flow-v7' }).keeper
  && teamProfile(off.map((slot) => slot === off.find((s) => s.player.id === keeper.player.id)
    ? { ...slot, player: { ...slot.player, ratings: { ...slot.player.ratings, kal: 1 } } } : slot), ht, { home: true, derby: false, ruleset: 'match-flow-v7' }).keeper
    === teamProfile(off, ht, { home: true, derby: false, ruleset: 'match-flow-v7' }).keeper);
// A valid old squad can lack the optional keeper rating. A still-active natural
// GK should retain the v6 team-profile fallback; v7 only changes emergency
// outfield keeping, not the ordinary specialist's surrounding match balance.
const missingRating = slots.map((slot) => slot.player.id === keeper.player.id
  ? { ...slot, player: { ...slot.player, ratings: { ...slot.player.ratings, kal: undefined } } } : slot);
const oldMissingProfile = teamProfile(missingRating, ht, { home: true, derby: false, ruleset: 'match-flow-v6' });
const newMissingProfile = teamProfile(missingRating, ht, { home: true, derby: false, ruleset: 'match-flow-v7' });
check('İsteğe bağlı kalecilik puanı eksik ama aktif uzman GK profili v6 davranışını korur',
  equal(oldMissingProfile, newMissingProfile), `kaleci=${oldMissingProfile.keeper.toFixed(4)}/${newMissingProfile.keeper.toFixed(4)}`);

// All football is simulated by the real engine. v6/v7 are compared until a
// goalkeeper leaves; after that their behavior is intentionally different.
let paired = 0, pairedErrors = 0;
for (let seed = 85000; seed < 85020; seed++) {
  const a = new MatchSession({ ...toSimulationInput(input(seed)), ruleset: 'match-flow-v6' });
  const b = new MatchSession(input(seed));
  while (!a.done && !b.done) {
    const aFresh = a.step(), bFresh = b.step();
    paired++;
    if (!equal(aFresh, bFresh) || !equal(a.getStats(), b.getStats()) || !equal(a.getCoreEvents(), b.getCoreEvents())) pairedErrors++;
    if (['home', 'away'].some((side) => a.getSlots(side as 'home' | 'away').some((s) => s.slotGroup === 'GK' && !isActiveOnPitch(s)))) break;
  }
}
check('Kaleci sahadayken 20 eşlenik maçın adımları v6 davranışını aynen korur', paired > 100 && pairedErrors === 0, `${paired} adım, ${pairedErrors} fark`);
const missingSquad = homeSquad.map((player) => player.group === 'GK' ? { ...player, ratings: { ...player.ratings, kal: undefined } } : player);
let missingSteps = 0, missingDifferences = 0;
for (let seed = 85100; seed < 85105; seed++) {
  const match = { ...input(seed), homeSquad: missingSquad };
  const a = new MatchSession({ ...toSimulationInput(match), ruleset: 'match-flow-v6' });
  const b = new MatchSession(match);
  while (!a.done && !b.done) {
    const aFresh = a.step(), bFresh = b.step(); missingSteps++;
    if (!equal(aFresh, bFresh) || !equal(a.getStats(), b.getStats()) || !equal(a.getCoreEvents(), b.getCoreEvents())) missingDifferences++;
    if (['home', 'away'].some((side) => a.getSlots(side as 'home' | 'away').some((s) => s.slotGroup === 'GK' && !isActiveOnPitch(s)))) break;
  }
}
check('Kalecilik puanı olmayan aktif uzmanla beş eşlenik maç kaleci ayrılana kadar aynıdır',
  missingSteps > 100 && missingDifferences === 0, `${missingSteps} adım, ${missingDifferences} fark`);

// Genuine injury, no fault injection: keep the user keeper unavailable until
// at least one opposing shot has been resolved. Seed was found before v7.
const live = new MatchSession(input(85040));
const absentId = live.getSlots('home').find((slot) => slot.slotGroup === 'GK')!.player.id;
let injuryMinute = -1, absentShots = 0, saves = 0, goals = 0, attributionErrors = 0, oldKeeperLeaks = 0;
let savedCheckpoint: ReturnType<typeof makeLiveCheckpoint> | undefined;
const viewTemplate = JSON.parse(readFileSync('tools/fixtures/legacy-live-match-flow-v6.json', 'utf8')).view as LiveMatchViewState;
const fixture = { day: 3, round: 1, homeId: home.id, awayId: away.id, comp: 'lig' as const, played: false };
while (!live.done) {
  const beforeSlots = live.getSlots('home');
  const absent = beforeSlots.some((slot) => slot.player.id === absentId && slot.injured);
  const beforeRow = live.getStats().playerRows[absentId];
  const expected = resolveKeeper(beforeSlots, 'match-flow-v7');
  const count = live.getCoreEvents().length;
  const fresh = live.step();
  if (fresh.some((event) => event.kind === 'injury' && event.playerId === absentId)) injuryMinute = live.getMinute();
  const facts = live.getCoreEvents().slice(count);
  if (!absent) continue;
  const afterRow = live.getStats().playerRows[absentId];
  if (afterRow.saves !== beforeRow.saves || afterRow.conceded !== beforeRow.conceded || afterRow.rating !== beforeRow.rating) oldKeeperLeaks++;
  for (const shot of facts) {
    if (shot.type !== 'SHOT' || shot.side !== 'away') continue;
    absentShots++;
    const resolution = facts.find((event) => event.type === 'SHOT_RESOLVED' && event.shotId === shot.shotId);
    if (!expected || shot.goalkeeperId !== expected.player.id || shot.keeperOfRecordId !== expected.player.id || shot.goalkeeperId === absentId) attributionErrors++;
    if (resolution?.type === 'SHOT_RESOLVED' && resolution.outcome === 'save') {
      saves++;
      if (resolution.goalkeeperId !== expected?.player.id || resolution.keeperOfRecordId !== expected?.player.id) attributionErrors++;
    }
    if (facts.some((event) => event.type === 'GOAL_CONFIRMED' && event.shotId === shot.shotId)) goals++;
  }
  if (absentShots >= 3 && saves > 0 && goals > 0 && !live.done) {
    const view: LiveMatchViewState = { ...viewTemplate, events: matchEventsToDemo(live.getEvents()), paused: true, decision: null,
      lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, showTeamTalk: false, phase: 'live', managerCards: 0 };
    savedCheckpoint = makeLiveCheckpoint(live, fixture, 1, 0, view);
    break;
  }
}
check('Gerçek maçta sakatlanan kaleci yokken şut, kurtarış ve gol aktif geçici kaleciye gider', injuryMinute >= 0 && absentShots >= 3 && saves > 0 && goals > 0 && attributionErrors === 0 && oldKeeperLeaks === 0,
  `seed=85040, sakatlık=${injuryMinute}′, şut=${absentShots}, kurtarış=${saves}, gol=${goals}, hata=${attributionErrors + oldKeeperLeaks}`);
if (savedCheckpoint) {
  const reopened = restoreLiveCheckpoint(JSON.parse(JSON.stringify(savedCheckpoint)), 1, home.id, fixture.day);
  check('Geçici kaleci gerçek checkpoint sonrası aynı aktif oyuncu ve hash ile açılır', validLiveCheckpoint(savedCheckpoint)
    && savedCheckpoint.schema === 'hm26-live-checkpoint-v1' && savedCheckpoint.input.ruleset === 'match-flow-v8'
    && equal(Object.keys(savedCheckpoint).sort(), ['schema', 'fixture', 'seasonNo', 'tacticIdx', 'input', 'step', 'commands', 'commandHash', 'stateHash', 'view', 'checksum'].sort())
    && liveSessionHash(reopened) === liveSessionHash(live)
    && resolveKeeper(reopened.getSlots('home'), 'match-flow-v7')?.player.id === resolveKeeper(live.getSlots('home'), 'match-flow-v7')?.player.id);
  const aWait = live.waitForInjuredPlayer(absentId), bWait = reopened.waitForInjuredPlayer(absentId);
  let steps = 0, sameSteps = true;
  while (!live.done && live.getSlots('home').some((slot) => slot.player.id === absentId && slot.injured) && steps++ < 10) {
    sameSteps &&= equal(live.step(), reopened.step()) && liveSessionHash(live) === liveSessionHash(reopened);
  }
  check('Tedavi kararı tekrar edilir; asıl kaleci dönünce geçici rol otomatik biter', aWait && bWait && sameSteps && !live.done
    && resolveKeeper(live.getSlots('home'), 'match-flow-v7')?.player.id === absentId
    && resolveKeeper(reopened.getSlots('home'), 'match-flow-v7')?.player.id === absentId);
  const final = live.finishNow(), continued = reopened.finishNow();
  const replay = replaySimulation(live.getSimulationInput(), live.getCommandLog());
  check('Sakatlık, tedavi, canlı devam ve replay ham sonuç ve olaylarda aynı', equal(final, continued) && equal(final, replay.result)
    && equal(live.getCoreEvents(), replay.events) && liveSessionHash(live) === liveSessionHash(reopened));
} else check('Gerçek sakat kalecili güncel checkpoint bulundu', false);

// No command: live, quick and core replay must share exactly the same result.
const plain = new MatchSession(input(85022));
const liveFinal = plain.finishNow();
const quick = buildQuickMatchResult(input(85022), home.id, away.id);
const replay = replaySimulation(plain.getSimulationInput(), []);
check('Gerçek GK sakatlığı içeren maç canlı/hızlı/çekirdek replay eşitliğini korur', equal(liveFinal, simulateMatch(input(85022)))
  && equal(liveFinal, quick.engine) && equal(liveFinal, replay.result) && equal(plain.getCoreEvents(), replay.events));

// Deliberate state injection, used only to exercise rare red/substitution edges.
for (const cause of ['injured', 'sentOff'] as const) {
  const session = new MatchSession(input(91000));
  const core = (session as unknown as { core: { homeLine: { slots: LineupSlot[] } } }).core;
  const old = core.homeLine.slots.find((slot) => slot.slotGroup === 'GK')!;
  old[cause] = true;
  const standIn = resolveKeeper(session.getSlots('home'), 'match-flow-v7');
  const backup = session.getBench('home').find((player) => player.group === 'GK');
  const outgoing = cause === 'injured' ? old.player.id : standIn?.player.id;
  const accepted = !!backup && !!outgoing && session.queueSub('home', outgoing, backup.id);
  session.step();
  const newKeeper = resolveKeeper(session.getSlots('home'), 'match-flow-v7');
  check(`${cause}: uygun yedek kaleci girince aktif GK görevi ona geçer`, accepted && !!backup && newKeeper?.player.id === backup.id
    && lineupWithKeeperRole(session.getSlots('home'), 'match-flow-v7').some((slot) => slot.player.id === backup.id && slot.slotGroup === 'GK'));
}

console.log(`\nKEEPER-V7: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
