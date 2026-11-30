// Versioned match rules: genuine pre-v4 checkpoints are golden compatibility
// fixtures. The hashes were recorded before changing possession behavior.
import { readFileSync } from 'node:fs';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { replaySimulation } from '../src/engine/core/replayCore';
import { hasManagerV3, hasTacticsV2, normalizeSimulationInput } from '../src/engine/core/simulationInput';
import { reduceMatchEvents } from '../src/engine/core/statReducer';
import type { CoreMatchEvent } from '../src/engine/core/types';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';
import { CLUBS, clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { autoLineup, isActiveOnPitch, teamProfile } from '../src/engine/profiles';
import { aiDefaultTactic, simulateMatch, type MatchInput } from '../src/engine/engine';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { backpassChance, pressRecoveryChance, resolveStartZone, runPossession } from '../src/engine/possession';
import { ALL_ZONES, ZONE_XY, bandOf, neighbors, oppositeZone } from '../src/engine/zones';
import { matchEventsToDemo, shotLogToDemo } from '../src/engine/adapter';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { MatchSession } from '../src/engine/session';
import type { TacticPlan, TriState } from '../src/types';

let passed = 0, failed = 0;
const check = (label: string, condition: unknown, detail = '') => {
  condition ? passed++ : failed++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`);
};
const golden = [
  { name: 'v1', file: 'legacy-live-tactics-v1.json', ruleset: undefined, step: 16, state: 'fdc05aa4', checksum: '35c3a3e7', commands: '3d83c3df', types: ['TACTIC_CHANGE', 'SUB_REQUEST'], result: 'd65d6707', events: '362f868a', final: 'd4ddbf29' },
  { name: 'v2', file: 'legacy-live-tactics-v2.json', ruleset: 'tactics-v2', step: 60, state: 'dc8dddef', checksum: 'd9b55479', commands: '741638a5', types: [], result: 'b3fbb3a9', events: 'b49a1047', final: 'fa6e92ba' },
  { name: 'v3', file: 'legacy-live-tactics-ai-v3.json', ruleset: 'tactics-ai-v3', step: 64, state: '4e076697', checksum: '54fb6389', commands: '25b6b118', types: ['TACTIC_CHANGE', 'SUB_REQUEST', 'TOUCHLINE_SHOUT', 'TEAM_TALK'], result: 'dfd3fbbf', events: '113cdd87', final: '64f01641' },
  { name: 'v4', file: 'legacy-live-possession-v4.json', ruleset: 'possession-v4', step: 29, state: '2098ae76', checksum: '68aeff2c', commands: 'ad93e3bf', types: ['TACTIC_CHANGE', 'TOUCHLINE_SHOUT', 'SUB_REQUEST'], result: '51eaaf05', events: 'c5571e94', final: '6a32a172' },
  { name: 'v5', file: 'legacy-live-match-flow-v5.json', ruleset: 'match-flow-v5', step: 3, state: '86008ba9', checksum: '3d67bd76', commands: 'bcbc3f5a', types: ['TACTIC_CHANGE', 'TOUCHLINE_SHOUT', 'SUB_REQUEST'], result: '891b6f24', events: 'b72f2861', final: 'c5410efe' },
  // Captured before v7: the user's GK is genuinely injured and v6 has already
  // credited that inactive keeper with a real saved shot.
  { name: 'v6', file: 'legacy-live-match-flow-v6.json', ruleset: 'match-flow-v6', step: 47, state: '83d63725', checksum: '4991cece', commands: '741638a5', types: [], result: '12ae491f', events: '3762a960', final: '9d6cc3c2' },
] as const;
for (const expected of golden) {
  const checkpoint = JSON.parse(readFileSync(new URL(`./fixtures/${expected.file}`, import.meta.url), 'utf8')) as LiveMatchCheckpoint;
  check(`${expected.name}: değişiklik öncesi kayıt ve komutlar sabit`, validLiveCheckpoint(checkpoint) && checkpoint.input.ruleset === expected.ruleset && checkpoint.step === expected.step && checkpoint.stateHash === expected.state && checkpoint.checksum === expected.checksum && checkpoint.commandHash === expected.commands && JSON.stringify(checkpoint.commands.map((command) => command.type)) === JSON.stringify(expected.types));
  const clubId = checkpoint.input.userSide === 'away' ? checkpoint.fixture.awayId : checkpoint.fixture.homeId;
  const live = restoreLiveCheckpoint(checkpoint, checkpoint.seasonNo, clubId, checkpoint.fixture.day);
  check(`${expected.name}: canlı sınır hash değeri birebir korunur`, liveSessionHash(live) === expected.state);
  const result = live.finishNow();
  const replay = replaySimulation(checkpoint.input, checkpoint.commands);
  check(`${expected.name}: kalan ham sonuç, olay günlüğü ve son hash birebir korunur`, deterministicReplayHash(result) === expected.result && deterministicReplayHash(live.getCoreEvents()) === expected.events && liveSessionHash(live) === expected.final);
  check(`${expected.name}: çekirdek replay ile tamamlanan canlı maç aynıdır`, JSON.stringify(replay.result) === JSON.stringify(result) && JSON.stringify(replay.events) === JSON.stringify(live.getCoreEvents()) && replay.commandHash === checkpoint.commandHash);
}

const rngFor = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const throws = (work: () => unknown) => { try { work(); return false; } catch { return true; } };
const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const homeTactic = aiDefaultTactic(home, away), awayTactic = aiDefaultTactic(away, home);
const raw: MatchInput = { homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic, awayTactic,
  seed: 45003, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home' };
const latest = toSimulationInput(raw);
const homeSlots = autoLineup(homeSquad, homeTactic.formation).slots;
const awaySlots = autoLineup(awaySquad, awayTactic.formation).slots;
const profile = (tactic: TacticPlan, side: 'home' | 'away', ruleset: 'tactics-ai-v3' | 'possession-v4') =>
  teamProfile(side === 'home' ? homeSlots : awaySlots, tactic, { home: side === 'home', derby: false, ruleset });
const attProfile = profile(homeTactic, 'home', 'possession-v4');
const defProfile = profile(awayTactic, 'away', 'possession-v4');
check('Yeni maçlar açık v8 girdisi kullanır; v2 taktik ve v3 yönetici yetenekleri devam eder', latest.ruleset === 'match-flow-v8' && hasTacticsV2(latest.ruleset) && hasManagerV3(latest.ruleset) && hasTacticsV2('tactics-v2') && !hasManagerV3('tactics-v2') && !hasTacticsV2(undefined));
const detailedTactic = { ...homeTactic, midLine: 'high' as const, strikerSupport: 'high' as const };
check('v4 takım profili v3 taktik hesaplarını aynen devralır', equal(profile(detailedTactic, 'home', 'tactics-ai-v3'), profile(detailedTactic, 'home', 'possession-v4')));
check('Dokuz bölge diğer takımın perspektifine iki eksende çevrilir ve dönüşüm tersinirdir', ALL_ZONES.every((zone) => {
  const other = oppositeZone(zone), a = ZONE_XY[zone], b = ZONE_XY[other];
  return oppositeZone(other) === zone && Math.abs(a.x - (100 - b.x)) <= 2 && Math.abs(a.y - (100 - b.y)) <= 2;
}));
check('Pres olasılığı sınırlıdır; baskı ve takım gücüne tepki verir, rakip ceza alanında uygulanmaz',
  pressRecoveryChance('high', 'C-D', 65, 65, 0) > pressRecoveryChance('mid', 'C-D', 65, 65, 0)
  && pressRecoveryChance('mid', 'C-D', 65, 65, 0) > pressRecoveryChance('low', 'C-D', 65, 65, 0)
  && pressRecoveryChance('high', 'C-D', 85, 65, 0) > pressRecoveryChance('high', 'C-D', 45, 65, 0)
  && pressRecoveryChance('high', 'C-D', 1e6, 0, -1e6) <= 0.06
  && pressRecoveryChance('high', 'C-A', 100, 0, -20) === 0);
check('Güvenli pas ve rakip baskısı geri dönüş seçimini artırır; doğrudan plan azaltır',
  backpassChance({ ...homeTactic, passRisk: 'safe' }, 'mid') > backpassChance({ ...homeTactic, passRisk: 'mid' }, 'mid')
  && backpassChance({ ...homeTactic, passRisk: 'mid' }, 'mid') > backpassChance({ ...homeTactic, passRisk: 'direct' }, 'mid')
  && backpassChance(homeTactic, 'high') > backpassChance(homeTactic, 'low'));

const order = { D: 0, M: 1, A: 2 } as const;
type Sample = { recoveries: number; backpasses: number; validActors: boolean; validPasses: boolean };
function possessionSample(press: TriState, ruleset: 'tactics-ai-v3' | 'possession-v4', count: number, passRisk = homeTactic.passRisk): Sample {
  const defence = { ...awayTactic, press }, attack = { ...homeTactic, passRisk };
  const attackProfile = profile(attack, 'home', ruleset), defenceProfile = profile(defence, 'away', ruleset);
  const sample: Sample = { recoveries: 0, backpasses: 0, validActors: true, validPasses: true };
  for (let i = 0; i < count; i++) {
    const rng = rngFor(1001 + i * 97);
    const pos = runPossession('home', resolveStartZone(attackProfile, rng, false), attackProfile, defenceProfile, attack, defence, homeSlots, awaySlots,
      { minute: 30, homeScore: 0, awayScore: 0, rng, jitter: 5, goalPaceMul: 1, weather: 'acik', ruleset });
    if (pos.outcome === 'dangerous') {
      sample.recoveries++;
      sample.validActors &&= !!pos.dispossessedBy && !!pos.ballHolder && isActiveOnPitch(pos.dispossessedBy) && isActiveOnPitch(pos.ballHolder)
        && awaySlots.includes(pos.dispossessedBy) && homeSlots.includes(pos.ballHolder) && bandOf(pos.end) !== 'A' && pos.path.at(-1) === pos.end;
    }
    let from = pos.start;
    for (const pass of pos.chain) {
      if (pass.intent === 'backpass') {
        sample.backpasses++;
        sample.validPasses &&= !!pass.toId && pass.fromId !== pass.toId && neighbors(from).includes(pass.zone)
          && order[bandOf(pass.zone)] < order[bandOf(from)] && homeSlots.some((slot) => slot.player.id === pass.fromId && isActiveOnPitch(slot))
          && homeSlots.some((slot) => slot.player.id === pass.toId && isActiveOnPitch(slot));
      }
      from = pass.zone;
    }
  }
  return sample;
}
const oldSample = possessionSample('high', 'tactics-ai-v3', 1000);
const low = possessionSample('low', 'possession-v4', 1500);
const mid = possessionSample('mid', 'possession-v4', 1500);
const high = possessionSample('high', 'possession-v4', 1500);
check('Eski örnek zincirlerde yeni pres ve geri pas kuralı çalışmaz', oldSample.recoveries === 0 && oldSample.backpasses === 0);
check('Aynı sınırlı zincir örneğinde yüksek pres daha fazla gerçek top kazanır', high.recoveries > mid.recoveries && mid.recoveries > low.recoveries && low.recoveries > 0, `düşük ${low.recoveries}, orta ${mid.recoveries}, yüksek ${high.recoveries} / 1500`);
check('Her örnek pres kazanımında aktif rakip ve kaybeden oyuncu ile gerçek bölge vardır', low.validActors && mid.validActors && high.validActors);
check('Gerçekleşen geri paslar farklı aktif takım arkadaşlarına, komşu alt banda gider', low.backpasses > 0 && mid.backpasses > 0 && high.backpasses > 0 && low.validPasses && mid.validPasses && high.validPasses, `toplam ${low.backpasses + mid.backpasses + high.backpasses}`);
const safe = possessionSample('mid', 'possession-v4', 1000, 'safe');
const direct = possessionSample('mid', 'possession-v4', 1000, 'direct');
check('Eşlenik zincirlerde güvenli plan doğrudan plandan daha çok geri pas tamamlar', safe.backpasses > direct.backpasses * 1.5, `güvenli ${safe.backpasses}, doğrudan ${direct.backpasses} / 1000`);
const inactiveDefenders = awaySlots.map((slot) => ({ ...slot, injured: true, sentOff: true }));
const solo = homeSlots.filter((slot) => slot.slotGroup === 'CM').slice(0, 1);
let inactiveWins = 0, soloBackpasses = 0;
for (let i = 0; i < 300; i++) {
  let rng = rngFor(61000 + i);
  const noDefence = runPossession('home', 'C-M', attProfile, defProfile, homeTactic, { ...awayTactic, press: 'high' }, homeSlots, inactiveDefenders,
    { minute: 30, homeScore: 0, awayScore: 0, rng, jitter: 5, goalPaceMul: 1, weather: 'acik', ruleset: 'possession-v4' });
  inactiveWins += Number(noDefence.outcome === 'dangerous');
  rng = rngFor(71000 + i);
  const alone = runPossession('home', 'C-M', attProfile, defProfile, { ...homeTactic, passRisk: 'safe' }, awayTactic, solo, awaySlots,
    { minute: 30, homeScore: 0, awayScore: 0, rng, jitter: 5, goalPaceMul: 1, weather: 'acik', ruleset: 'possession-v4' });
  soloBackpasses += alone.chain.filter((pass) => pass.intent === 'backpass').length;
}
check('Sakat/kartlı rakip pres kazanamaz; tek oyuncu kendisine geri pas veremez', inactiveWins === 0 && solo.length === 1 && soloBackpasses === 0);
const recoverer = awaySlots.find((slot) => slot.slotGroup === 'CM')!;
const recoveryContext = { minute: 30, homeScore: 0, awayScore: 0, jitter: 5, goalPaceMul: 1, weather: 'acik' as const, ruleset: 'possession-v4' as const, recoveryHolderId: recoverer.player.id };
const continuation = runPossession('away', 'C-M', defProfile, attProfile, awayTactic, homeTactic, awaySlots, homeSlots, { ...recoveryContext, rng: rngFor(123) });
const injuredRecoverer = awaySlots.map((slot) => slot.player.id === recoverer.player.id ? { ...slot, injured: true } : slot);
const fallback = runPossession('away', 'C-M', defProfile, attProfile, awayTactic, homeTactic, injuredRecoverer, homeSlots, { ...recoveryContext, rng: rngFor(123) });
check('Devam eden topa kazanıcı başlar; sakatlanmışsa aktif başka oyuncuya güvenli dönüş yapılır',
  (continuation.chain[0]?.fromId ?? continuation.ballHolder?.player.id) === recoverer.player.id
  && fallback.ballHolder?.player.id !== recoverer.player.id && fallback.chain.every((pass) => pass.fromId !== recoverer.player.id && pass.toId !== recoverer.player.id));

// Keep the original v4 sample fixed even as the default for new matches evolves.
const full = new MatchSession({ ...latest, ruleset: 'possession-v4' });
const result = full.finishNow(), core = full.getCoreEvents();
const current = new MatchSession(raw).finishNow();
const instant = simulateMatch(raw), quick = buildQuickMatchResult(raw, home.id, away.id);
const replay = replaySimulation(full.getSimulationInput(), full.getCommandLog());
check('v4 replay ve güncel canlı, anlık ve hızlı sonuç kendi kurallarında tutarlıdır',
  equal(result, replay.result) && equal(core, replay.events) && equal(current, instant) && equal(current, quick.engine) && equal(quick.shotsLog, shotLogToDemo(current.shotsLog)));
const recoveries = core.filter((event) => event.type === 'PRESS_RECOVERY');
const passes = core.filter((event) => event.type === 'BACKPASS_COMPLETED');
const reduced = reduceMatchEvents(core, true);
check('Pres istatistiği her iki takım için çekirdek defterinden birebir çıkar; kopya olay ikinci kez sayılmaz',
  recoveries.length > 0 && reduced.home.pressWins === result.stats.pressWinsH && reduced.away.pressWins === result.stats.pressWinsA
  && reduceMatchEvents([...core, recoveries[0]], true).home.pressWins === reduced.home.pressWins
  && reduceMatchEvents([...core, recoveries[0]], true).away.pressWins === reduced.away.pressWins,
  `ev ${result.stats.pressWinsH}, deplasman ${result.stats.pressWinsA}, geri pas ${passes.length}`);
const squadIds = { home: new Set(homeSquad.map((player) => player.id)), away: new Set(awaySquad.map((player) => player.id)) };
check('Defterde pres ve geri paslar doğru takımın gerçek oyuncularına aittir', passes.length > 0 && recoveries.every((event) => event.type === 'PRESS_RECOVERY'
  && squadIds[event.side].has(event.playerId) && squadIds[event.side === 'home' ? 'away' : 'home'].has(event.dispossessedId))
  && passes.every((event) => event.type === 'BACKPASS_COMPLETED' && squadIds[event.side].has(event.passerId) && squadIds[event.side].has(event.receiverId) && event.passerId !== event.receiverId));
let priorRecovery: (typeof recoveries)[number] | undefined;
let newRecovery: (typeof recoveries)[number] | undefined;
let linksValid = true, linked = 0, ghostAdvancedStarts = 0;
for (const event of core) {
  if (event.type === 'HALF_TIME') priorRecovery = undefined;
  if (event.type === 'PRESS_RECOVERY') newRecovery = event;
  if (event.type !== 'POSSESSION_ENDED') continue;
  if (event.startZone) {
    if (priorRecovery?.type === 'PRESS_RECOVERY') {
      linksValid &&= event.recoveryEventId === priorRecovery.id && event.side === priorRecovery.side && event.startZone === priorRecovery.zone;
      linked++;
    } else {
      linksValid &&= !event.recoveryEventId;
      if (bandOf(event.startZone) === 'A') ghostAdvancedStarts++;
    }
    if (newRecovery?.type === 'PRESS_RECOVERY') linksValid &&= newRecovery.side !== event.side;
    priorRecovery = newRecovery;
  } else priorRecovery = undefined; // terminal clock attribution is not another simulated possession
  newRecovery = undefined;
}
check('Her pres sonraki gerçek zincirin tarafına ve başlangıcına bağlanır; devre/son düdük sınırdır', linksValid && linked > 0 && ghostAdvancedStarts === 0, `${linked} bağlı devam; ${ghostAdvancedStarts} kanıtsız ileri başlangıç`);
check('Rakip AI v4 içinde yasal değişiklik yapar; kullanıcı tarafını yönetmez', core.some((event) => event.type === 'SUBSTITUTION' && event.side === 'away')
  && core.filter((event) => event.type === 'SUBSTITUTION' && event.side === 'away').length <= 5
  && core.every((event) => event.type !== 'SUBSTITUTION' || event.side !== 'home') && full.windowsLeft('away') >= 0);

const pressFact: CoreMatchEvent = { id: 'p', type: 'PRESS_RECOVERY', side: 'home', playerId: 'a', dispossessedId: 'b', zone: 'C-M', second: 10, minute: 0 };
const linkedEnd: CoreMatchEvent = { id: 'e', type: 'POSSESSION_ENDED', side: 'home', durationSeconds: 1, startZone: 'C-M', recoveryEventId: 'p', second: 11, minute: 0 };
const passFact: CoreMatchEvent = { id: 'b', type: 'BACKPASS_COMPLETED', side: 'home', passerId: 'a', receiverId: 'c', fromZone: 'C-M', toZone: 'C-D', second: 11, minute: 0 };
check('Defter çözücüsü sahte, yinelenmiş veya devreyi aşan pres bağlantılarını reddeder',
  reduceMatchEvents([pressFact, linkedEnd]).home.pressWins === 1
  && throws(() => reduceMatchEvents([pressFact, { ...linkedEnd, side: 'away' }]))
  && throws(() => reduceMatchEvents([pressFact, { ...linkedEnd, startZone: 'L-M' }]))
  && throws(() => reduceMatchEvents([pressFact, linkedEnd, { ...linkedEnd, id: 'e2', second: 12 }]))
  && throws(() => reduceMatchEvents([pressFact, { type: 'HALF_TIME', id: 'half', second: 10, minute: 0 }, linkedEnd])));
check('Defter çözücüsü aynı oyunculu, yana veya ileri giden sahte geri pasları reddeder',
  !throws(() => reduceMatchEvents([passFact]))
  && throws(() => reduceMatchEvents([{ ...passFact, receiverId: 'a' }]))
  && throws(() => reduceMatchEvents([{ ...passFact, toZone: 'L-M' }]))
  && throws(() => reduceMatchEvents([{ ...passFact, toZone: 'C-A' }])));

const legacyView = (JSON.parse(readFileSync(new URL('./fixtures/legacy-live-tactics-ai-v3.json', import.meta.url), 'utf8')) as LiveMatchCheckpoint).view;
const fixture = { day: 3, round: 1, homeId: home.id, awayId: away.id, comp: 'lig' as const, played: false };
const viewOf = (session: MatchSession): LiveMatchViewState => ({ ...legacyView, events: matchEventsToDemo(session.getEvents()), paused: true, decision: null,
  showTouchline: false, showTeamTalk: false, teamTalkPromptShown: session.getMinute() >= 45, coachFired: [] });
const checkpointOf = (session: MatchSession) => makeLiveCheckpoint(session, fixture, 1, 0, viewOf(session));
const restore = (checkpoint: LiveMatchCheckpoint) => restoreLiveCheckpoint(JSON.parse(JSON.stringify(checkpoint)), 1, home.id, 3);

// A real second-yellow note historically carried the literal side 'neutral'.
// Its information row must not lock a valid career, including older rulesets;
// the raw engine event, checksum and deterministic replay must remain intact.
const neutralHome = clubById('denizli_yesilova'), neutralAway = clubById('adana_seyhan');
const neutralTactic: TacticPlan = { id: 'p1', name: 'Ana Plan', formation: '4-3-3', plan: 'dengeli', press: 'mid', tempo: 'mid',
  direction: 'balanced', defLine: 'normal', passRisk: 'mid', width: 55, fbAdvanced: false, midLine: 'mid', strikerSupport: 'mid',
  setPieces: { captain: null, penalty: null, cornerL: null, cornerR: null, fkShort: null, fkLong: null } };
const neutralInput: MatchInput = { homeClub: neutralHome, awayClub: neutralAway, homeSquad: genSquad(neutralHome, 12345), awaySquad: genSquad(neutralAway, 12345),
  homeTactic: neutralTactic, seed: 1000, goalPace: 'dengeli', randomness: 'normal', userSide: 'home', challengeClubId: neutralHome.id,
  challengePoints: 45, riskIds: [], derby: false };
const neutralFixture = { ...fixture, homeId: neutralHome.id, awayId: neutralAway.id };
for (const ruleset of [undefined, 'tactics-v2', 'tactics-ai-v3', 'possession-v4', 'match-flow-v5'] as const) {
  let found: MatchSession | undefined;
  for (let seed = 1000; seed < 1100 && !found; seed++) {
    const candidate = new MatchSession({ ...toSimulationInput({ ...neutralInput, seed }), ruleset });
    while (!candidate.done) {
      candidate.step();
      if (candidate.getEvents().some((event) => event.side === 'neutral' && event.text === 'Teknik direktör savunmayı sıkılaştırdı.')) { found = candidate; break; }
    }
  }
  const label = ruleset ?? 'v1';
  if (!found) { check(`${label}: gerçek nötr bilgi satırı bulunur ve güvenle açılır`, false); continue; }
  const neutralCheckpoint = makeLiveCheckpoint(found, neutralFixture, 1, 0, viewOf(found));
  const neutralRow = neutralCheckpoint.view.events.find((event) => event.side === 'neutral');
  const valid = validLiveCheckpoint(neutralCheckpoint);
  const restoredNeutral = valid ? restoreLiveCheckpoint(JSON.parse(JSON.stringify(neutralCheckpoint)), 1, neutralHome.id, neutralFixture.day) : undefined;
  const sameBoundary = restoredNeutral && liveSessionHash(restoredNeutral) === neutralCheckpoint.stateHash;
  const uninterrupted = found.finishNow(), resumed = restoredNeutral?.finishNow();
  check(`${label}: gerçek nötr bilgi satırı checkpoint ve ham replay ile korunur`, !!neutralRow && valid && !!sameBoundary
    && equal(uninterrupted, resumed) && !!restoredNeutral && equal(found.getCoreEvents(), restoredNeutral.getCoreEvents()));
  const invalidNeutral = (kind: 'goal' | 'card') => {
    const corrupted: any = JSON.parse(JSON.stringify(neutralCheckpoint));
    corrupted.view.events.find((event: any) => event.side === 'neutral').kind = kind;
    const { checksum: _neutralChecksum, ...neutralBody } = corrupted;
    corrupted.checksum = deterministicReplayHash(neutralBody);
    return !validLiveCheckpoint(corrupted);
  };
  check(`${label}: checksum yenilense de nötr gol veya kart kabul edilmez`, invalidNeutral('goal') && invalidNeutral('card'));
}

const ongoing = new MatchSession({ ...latest, ruleset: 'possession-v4' });
while (!ongoing.done && ongoing.getStepCount() < 29) ongoing.step();
const observed = ongoing.getCoreEvents().filter((event) => event.type === 'PRESS_RECOVERY').at(-1);
const ball = ongoing.getBallState(), cp = checkpointOf(ongoing);
check('Gerçek v4 presi kazanıcı oyuncu ve bölgeyi canlı top durumuna taşır', observed?.type === 'PRESS_RECOVERY' && observed.second === ongoing.getElapsedSeconds()
  && ball.owner === observed.side && ball.ownerId === observed.playerId && ball.zone === observed.zone && equal(ball.path, [observed.zone]));
// Reconstruct the public momentum from actual possession, press and shot facts;
// removing the press contribution is a counterfactual calculation, not a match edit.
const signals: { minute: number; owner: 'home' | 'away'; press: 'home' | 'away' | null; shot: boolean; xg: number }[] = [];
let group: CoreMatchEvent[] = [];
for (const event of ongoing.getCoreEvents()) {
  group.push(event);
  if (event.type !== 'POSSESSION_ENDED' || !event.startZone) continue;
  const shots = group.filter((fact) => fact.type === 'SHOT');
  const press = group.find((fact) => fact.type === 'PRESS_RECOVERY');
  signals.push({ minute: event.minute, owner: event.side, press: press?.type === 'PRESS_RECOVERY' ? press.side : null,
    shot: shots.length > 0, xg: shots.reduce((sum, fact) => sum + (fact.type === 'SHOT' ? fact.pGoal : 0), 0) });
  group = [];
}
const recent = signals.filter((entry) => entry.minute >= ongoing.getMinute() - 5);
const momentum = (includePress: boolean) => {
  const count = (side: 'home' | 'away', field: 'owner' | 'press') => recent.filter((row) => row[field] === side).length;
  const poss = (count('home', 'owner') - count('away', 'owner')) / recent.length;
  const press = includePress ? count('home', 'press') - count('away', 'press') : 0;
  const shotCount = (side: 'home' | 'away') => recent.filter((row) => row.owner === side && row.shot).length;
  const xg = (side: 'home' | 'away') => recent.filter((row) => row.owner === side).reduce((sum, row) => sum + row.xg, 0);
  return Math.max(0, Math.min(100, Math.round((50 + poss * 22) * 0.46 + (50 + press * 10) * 0.27
    + (50 + (shotCount('home') - shotCount('away')) * 6 + (xg('home') - xg('away')) * 10) * 0.27)));
};
check('Kaydedilmiş ev presi canlı momentum hesabına gerçekten katkı yapar', recent.length >= 2 && ongoing.getMomentum() === momentum(true) && momentum(true) > momentum(false), `${momentum(false)} → ${momentum(true)}`);
check('Pres sınırındaki checkpoint mevcut v1 şemasında, yeni kalıcı alan eklenmeden doğrulanır', cp.schema === 'hm26-live-checkpoint-v1' && cp.input.ruleset === 'possession-v4'
  && validLiveCheckpoint(cp) && !JSON.stringify(cp).includes('pendingPressRecovery') && liveSessionHash(restore(cp)) === cp.stateHash);
const reopened = restore(cp);
const pressPlayer = observed?.type === 'PRESS_RECOVERY' ? observed.playerId : '';
const bench = ongoing.getBench('home')[0];
let commandsAccepted = true;
for (const session of [ongoing, reopened]) {
  commandsAccepted &&= session.queueTactic('home', { ...session.getTactic('home'), passRisk: 'safe' });
  commandsAccepted &&= session.useShout('home', 'pump').ok;
  commandsAccepted &&= !!bench && session.queueSub('home', pressPlayer, bench.id);
}
const queued = checkpointOf(ongoing), queuedRestored = restore(queued);
check('Presi yapan oyuncuya değişiklik ve iki taktik komutu aynı sınırda kabul edilip yeniden açılır',
  observed?.type === 'PRESS_RECOVERY' && observed.side === 'home' && commandsAccepted && validLiveCheckpoint(queued)
  && liveSessionHash(ongoing) === liveSessionHash(reopened) && liveSessionHash(ongoing) === liveSessionHash(queuedRestored));
for (const session of [ongoing, reopened, queuedRestored]) session.step();
const nextEnd = ongoing.getCoreEvents().filter((event) => event.type === 'POSSESSION_ENDED').at(-1);
check('Pres kazanıcısı değişse bile sonraki zincir kazanılan tarafta/bölgede başlar ve üç oturum aynı sürer',
  nextEnd?.type === 'POSSESSION_ENDED' && nextEnd.recoveryEventId === observed?.id && nextEnd.side === observed?.side && nextEnd.startZone === observed?.zone
  && !ongoing.getSlots('home').some((slot) => slot.player.id === pressPlayer) && !ongoing.getBallState().activeIds.includes(pressPlayer)
  && liveSessionHash(ongoing) === liveSessionHash(reopened) && liveSessionHash(ongoing) === liveSessionHash(queuedRestored));
const continued = ongoing.finishNow(), continued2 = reopened.finishNow(), continued3 = queuedRestored.finishNow();
const commandedReplay = replaySimulation(ongoing.getSimulationInput(), ongoing.getCommandLog());
check('v4 komutlu checkpoint, kalan maç ve çekirdek defteri deterministik tamamlanır', equal(continued, continued2) && equal(continued, continued3)
  && equal(continued, commandedReplay.result) && equal(ongoing.getCoreEvents(), commandedReplay.events) && liveSessionHash(ongoing) === liveSessionHash(queuedRestored));
const invalidVersion: any = JSON.parse(JSON.stringify(cp));
invalidVersion.input.ruleset = 'possession-v99';
const { checksum: _invalidChecksum, ...invalidBody } = invalidVersion;
invalidVersion.checksum = deterministicReplayHash(invalidBody);
check('Bilinmeyen kural, checksum yenilense de kayıt ve motor sınırında reddedilir', !validLiveCheckpoint(invalidVersion) && throws(() => normalizeSimulationInput(invalidVersion.input)));

// Both boundaries are genuine v4 seeds, not injected internal state.
const interval = new MatchSession({ ...latest, seed: 45030, ruleset: 'possession-v4' });
while (!interval.done && interval.getStepCount() < 38) interval.step();
const beforeHalf = interval.getCoreEvents().filter((event) => event.type === 'PRESS_RECOVERY').at(-1);
const halfRestored = restore(checkpointOf(interval));
const halfStart = interval.getCoreEvents().length;
interval.step(); halfRestored.step();
const halfEvents = interval.getCoreEvents().slice(halfStart);
const afterHalfEnd = halfEvents.find((event) => event.type === 'POSSESSION_ENDED');
check('Devre düdüğü önceki presi ikinci yarı başlangıcına taşımaz; kayıt tekrarı aynıdır', beforeHalf?.second === 2652
  && halfEvents.some((event) => event.type === 'HALF_TIME') && afterHalfEnd?.type === 'POSSESSION_ENDED' && !afterHalfEnd.recoveryEventId
  && liveSessionHash(interval) === liveSessionHash(halfRestored));
const terminal = new MatchSession({ ...latest, seed: 45039, ruleset: 'possession-v4' });
while (!terminal.done && terminal.getStepCount() < 87) terminal.step();
const beforeWhistle = terminal.getCoreEvents().filter((event) => event.type === 'PRESS_RECOVERY').at(-1);
const terminalRestored = restore(checkpointOf(terminal));
const terminalStart = terminal.getCoreEvents().length;
terminal.step(); terminalRestored.step();
const terminalEvents = terminal.getCoreEvents().slice(terminalStart);
const finalPossession = terminalEvents.find((event) => event.type === 'POSSESSION_ENDED');
check('Son düdükte yeni zincir uydurulmaz; kalan süre topu kazanan takıma yazılır ve tekrar aynıdır', terminal.done
  && beforeWhistle?.type === 'PRESS_RECOVERY' && finalPossession?.type === 'POSSESSION_ENDED' && !finalPossession.startZone && !finalPossession.recoveryEventId
  && finalPossession.side === beforeWhistle.side && terminalEvents.some((event) => event.type === 'FULL_TIME') && liveSessionHash(terminal) === liveSessionHash(terminalRestored));

console.log(`\nMAÇ KURALLARI AŞAMA 3: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
