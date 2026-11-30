// v5–v7 match flow: deterministic rules, real event chains, save/replay and read-only advice.
// The 100-match probe is synthetic; it is not league calibration.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, simulateMatch, type MatchInput } from '../src/engine/engine';
import { MatchSession } from '../src/engine/session';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { replaySimulation } from '../src/engine/core/replayCore';
import { hasManagerV3, hasMatchFlowV5, hasMatchFlowV6, hasPossessionV4, hasTacticsV2, normalizeSimulationInput } from '../src/engine/core/simulationInput';
import { makeShotProbabilities } from '../src/engine/core/shotModel';
import { reduceMatchEvents } from '../src/engine/core/statReducer';
import type { BallControlReason, CoreMatchEvent, MatchSide } from '../src/engine/core/types';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { matchEventsToDemo } from '../src/engine/adapter';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, validLiveCheckpoint, type LiveMatchCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';
import { autoLineup, isActiveOnPitch, teamProfile } from '../src/engine/profiles';
import { runPossession } from '../src/engine/possession';
import { boundedMatchRating, cornerShotChance, foulCardBaseChance, foulChance, mismatchWeight, penaltyBaseChance, selectCornerReceiver, shotIntentCap, transitionFlankMultiplier } from '../src/engine/matchFlow';
import { refereeCardProbability, refereePenaltyProbability } from '../src/engine/referee';
import { buildLiveObservations } from '../src/engine/liveAnalysis';
import type { DemoFixture } from '../src/types';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const throws = (work: () => unknown) => { try { work(); return false; } catch { return true; } };
const rngFor = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const opposite = (side: MatchSide): MatchSide => side === 'home' ? 'away' : 'home';
const home = CLUBS[0], away = CLUBS[12];
const homeSquad = genSquad(home, 45001), awaySquad = genSquad(away, 45002);
const ht = aiDefaultTactic(home, away), at = aiDefaultTactic(away, home);
const input = (seed: number): MatchInput => ({ homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic: ht, awayTactic: at,
  seed, goalPace: 'dengeli', randomness: 'normal', weather: 'acik', userSide: 'home' });
const latest = toSimulationInput(input(45003));
const homeSlots = autoLineup(homeSquad, ht.formation).slots;
const awaySlots = autoLineup(awaySquad, at.formation).slots;
check('Yeni maç v8 kullanır ve v6 dengesi, top akışı ve önceki taktik kurallarını devralır', latest.ruleset === 'match-flow-v8'
  && hasMatchFlowV6(latest.ruleset) && hasMatchFlowV5(latest.ruleset) && hasPossessionV4(latest.ruleset) && hasManagerV3(latest.ruleset) && hasTacticsV2(latest.ruleset)
  && !hasMatchFlowV6('match-flow-v5') && hasMatchFlowV5('match-flow-v5') && !hasMatchFlowV5('possession-v4')
  && throws(() => normalizeSimulationInput({ ...latest, ruleset: 'match-flow-v99' as any })));

const foulLow = foulChance('low', -2, 'acik'), foulMid = foulChance('mid', -2, 'acik'), foulHigh = foulChance('high', -2, 'acik');
check('Faul olasılığı savunan takımın presine, mücadeleye ve zemine tepki verir; sınırlıdır',
  foulLow < foulMid && foulMid < foulHigh && foulChance('mid', -2, 'yagmur') > foulMid
  && foulChance('mid', -20, 'acik') > foulChance('mid', 20, 'acik')
  && foulChance('low', 1e9, 'acik') >= 0.02 && foulChance('high', -1e9, 'yagmur') <= 0.085);
const lenient = { id: 'l', label: 'L', strictness: 'lenient' as const, cardMultiplier: 0.82, penaltyMultiplier: 0.9, directRedChance: 0.004 };
const strict = { ...lenient, id: 's', strictness: 'strict' as const, cardMultiplier: 1.18, penaltyMultiplier: 1.1 };
check('Güç farkı desteği ve şut sınırı eşikte sıçramaz, yönlü ve sınırlıdır',
  mismatchWeight(10) === 0 && mismatchWeight(12) === 0.5 && mismatchWeight(14) === 1
  && mismatchWeight(-1e9) === 0 && mismatchWeight(1e9) === 1
  && Math.abs(mismatchWeight(10 + 1e-6) - mismatchWeight(10 - 1e-6)) < 1e-6
  && Math.abs(shotIntentCap(10) - 0.078) < 1e-9 && Math.abs(shotIntentCap(14) - 0.06) < 1e-9
  && shotIntentCap(12) < shotIntentCap(10) && shotIntentCap(12) > shotIntentCap(14));
check('Penaltı yalnız hücum bölgesindeki faul için olasıdır; merkez, kanat ve hakem farkı sınırlıdır',
  penaltyBaseChance('C-D') === 0 && penaltyBaseChance('L-M') === 0
  && penaltyBaseChance('L-A') === penaltyBaseChance('R-A') && penaltyBaseChance('L-A') > 0
  && penaltyBaseChance('C-A') > penaltyBaseChance('L-A') && penaltyBaseChance('C-A') < 0.08
  && refereePenaltyProbability(penaltyBaseChance('C-A'), strict) > refereePenaltyProbability(penaltyBaseChance('C-A'), lenient));
const ratingProbe = (ruleset: 'match-flow-v5' | 'match-flow-v6') => {
  const session = new MatchSession({ ...latest, ruleset });
  const core = (session as unknown as { core: { stats: { playerRows: Record<string, { rating: number }> }; addPlayerRating: (playerId: string, delta: number) => void } }).core;
  const playerId = homeSlots[0].player.id;
  core.stats.playerRows[playerId].rating = 9.9;
  core.addPlayerRating(playerId, 0.8);
  return core.stats.playerRows[playerId].rating;
};
check('Yeni maç reytingi 3–10 ölçeğinde kalır; eski maç hesabı dondurulmuştur',
  boundedMatchRating(-100) === 3 && boundedMatchRating(100) === 10 && ratingProbe('match-flow-v6') === 10
  && Math.abs(ratingProbe('match-flow-v5') - 10.7) < 1e-9);
check('Kart hesabı faulü yapanın presi ve sakinliğiyle değişir; hakem çarpanı korunur',
  foulCardBaseChance('low', false, 'acik') < foulCardBaseChance('mid', false, 'acik')
  && foulCardBaseChance('mid', false, 'acik') < foulCardBaseChance('high', false, 'acik')
  && foulCardBaseChance('high', true, 'acik') < foulCardBaseChance('high', false, 'acik')
  && refereeCardProbability(foulCardBaseChance('mid', false, 'acik'), strict) > refereeCardProbability(foulCardBaseChance('mid', false, 'acik'), lenient));
check('Kornerden şut şansı sınırlı, duran top hücumu ve savunmasına duyarlıdır',
  cornerShotChance(80, 60) > cornerShotChance(60, 80) && cornerShotChance(-1e9, 1e9) >= 0.3 && cornerShotChance(1e9, -1e9) <= 0.5);
const taker = homeSlots.find((slot) => slot.slotGroup !== 'GK')!;
const removed = homeSlots.filter((slot) => slot.player.id !== taker.player.id && slot.slotGroup !== 'GK')[0];
const unavailable = homeSlots.map((slot) => slot.player.id === removed.player.id ? { ...slot, sentOff: true } : slot);
const receivers = Array.from({ length: 100 }, (_, i) => selectCornerReceiver(unavailable, taker.player.id, rngFor(i + 10)));
check('Korner alıcısı farklı, aktif bir saha oyuncusudur; alıcı yoksa şut uydurulmaz', receivers.every((slot) => !!slot && slot.player.id !== taker.player.id && slot.player.id !== removed.player.id && slot.slotGroup !== 'GK' && isActiveOnPitch(slot))
  && new Set(receivers.map((slot) => slot?.player.id)).size > 1 && !selectCornerReceiver([taker, homeSlots.find((slot) => slot.slotGroup === 'GK')!], taker.player.id, rngFor(1)));
check('İleri beklerin kanat bedeli yalnız gerçek hızlı geçişte uygulanır', transitionFlankMultiplier(true, true, true) < 1
  && transitionFlankMultiplier(false, true, true) === 1 && transitionFlankMultiplier(true, false, true) === 1 && transitionFlankMultiplier(true, true, false) === 1);
const prof = (slots: typeof homeSlots, ruleset: 'possession-v4' | 'match-flow-v5') => teamProfile(slots, ht, { home: true, derby: false, ruleset });
const missingCB = homeSlots.find((slot) => slot.slotGroup === 'CB')!;
const ten = homeSlots.map((slot) => slot.player.id === missingCB.player.id ? { ...slot, sentOff: true } : slot);
check('11 kişi v5 profili v4 ile aynıdır; eksilen savunmacı orta saha ve bloğu zayıflatır',
  same(prof(homeSlots, 'possession-v4'), prof(homeSlots, 'match-flow-v5'))
  && prof(ten, 'match-flow-v5').block < prof(homeSlots, 'match-flow-v5').block
  && prof(ten, 'match-flow-v5').midfield < prof(homeSlots, 'match-flow-v5').midfield
  && prof(ten, 'match-flow-v5').press < prof(homeSlots, 'match-flow-v5').press);
const normalShot = makeShotProbabilities(0.2, { goalLineClearanceChance: 0.05 });
const withBlock = makeShotProbabilities(0.2, { goalLineClearanceChance: 0.05, blockShare: 0.13 });
check('Normal blok ayrı bir olasılıktır; şut dağılımı normalleşir ve gol olasılığı gizlice değiştirilmez',
  withBlock.pBlocked > normalShot.pBlocked && withBlock.pGoal === normalShot.pGoal
  && Math.abs(Object.values(withBlock).reduce((a, b) => a + b, 0) - 1) < 1e-9
  && throws(() => makeShotProbabilities(0.2, { blockShare: 0.6, saveShare: 0.5 })));

// Force six successful actions without a shot/foul/press, then exercise the
// actual final challenge (or lack of an active defender).
const homeProfile = prof(homeSlots, 'match-flow-v5');
const awayProfile = teamProfile(awaySlots, at, { home: false, derby: false, ruleset: 'match-flow-v5' });
const dominant = { ...homeProfile, wideAttack: 1000, centralAttack: 1000, transition: 1000 };
const passive = { ...awayProfile, block: 0, press: 0 };
const chain = (ruleset: 'possession-v4' | 'match-flow-v5' | 'match-flow-v6') => runPossession('home', 'C-M', dominant, passive, ht, at, homeSlots, awaySlots,
  { minute: 20, homeScore: 0, awayScore: 0, rng: () => 0.99, jitter: 0, goalPaceMul: 1, weather: 'acik', ruleset });
const cappedV6 = chain('match-flow-v6'), cappedV5 = chain('match-flow-v5'), cappedV4 = chain('possession-v4');
const noDefender = runPossession('home', 'C-M', dominant, passive, ht, at, homeSlots, [],
  { minute: 20, homeScore: 0, awayScore: 0, rng: () => 0.99, jitter: 0, goalPaceMul: 1, weather: 'acik', ruleset: 'match-flow-v6' });
const cappedDuels = Array.from({ length: 300 }, (_, i) => runPossession('home', 'C-M', dominant, passive, ht, at, homeSlots, awaySlots,
  { minute: 20, homeScore: 0, awayScore: 0, rng: rngFor(i + 9000), jitter: 0, goalPaceMul: 1, weather: 'acik', ruleset: 'match-flow-v6' }))
  .filter((pos) => pos.steps === 6 && pos.chain.length === 6 && pos.outcome === 'turnover');
check('Altı eylem sonundaki kayıp yalnız gerçek rakiple yapılan mücadeleden çıkar; eski kural değişmez',
  cappedV6.steps === 6 && cappedV6.chain.length === 6 && cappedV6.outcome === 'recycle' && !!cappedV6.ballHolder && !cappedV6.dispossessedBy
  && cappedV5.steps === 6 && cappedV5.outcome === 'recycle' && !cappedV5.dispossessedBy
  && noDefender.steps === 6 && noDefender.outcome === 'recycle' && !noDefender.dispossessedBy
  && cappedDuels.length > 0 && cappedDuels.every((pos) => !!pos.dispossessedBy && awaySlots.includes(pos.dispossessedBy) && isActiveOnPitch(pos.dispossessedBy))
  && cappedV4.steps === 6 && cappedV4.outcome === 'turnover' && !cappedV4.dispossessedBy, `${cappedDuels.length} gerçek son mücadele`);
const duels = Array.from({ length: 1000 }, (_, i) => runPossession('home', 'C-M', homeProfile, awayProfile, ht, at, homeSlots, awaySlots,
  { minute: 20, homeScore: 0, awayScore: 0, rng: rngFor(i + 500), jitter: 5, goalPaceMul: 1, weather: 'acik', ruleset: 'match-flow-v6' }));
const turnovers = duels.filter((pos) => pos.outcome === 'turnover');
check('Normal top kaybının kazananı mücadelede seçilen aktif rakiptir', turnovers.length > 0
  && turnovers.every((pos) => !!pos.dispossessedBy && awaySlots.includes(pos.dispossessedBy) && isActiveOnPitch(pos.dispossessedBy)), `${turnovers.length} top kaybı`);

// Gather real facts from completed steps, including halftime and terminal boundaries.
const seen: Record<BallControlReason, number> = { kickoff: 0, interception: 0, recycle: 0, time: 0, corner_clearance: 0, free_kick: 0, goal_kick: 0, keeper_claim: 0, block: 0, offside: 0 };
let links = 0, pressLinks = 0, linkErrors = 0, reasonErrors = 0, actorErrors = 0, cards = 0, cardErrors = 0;
let corners = 0, cornerShots = 0, cornerClearances = 0, cornerErrors = 0, cornerGoals = 0;
let goals = 0, kickoffErrors = 0, fouls = 0, penalties = 0, redCards = 0, halfChecks = 0, halfErrors = 0, terminalChecks = 0, terminalErrors = 0;
let holderInjuries = 0, holderInjuryErrors = 0, parityErrors = 0, statsErrors = 0;
let secondYellowAway = 0, unrecordedNotes = 0, timeOrderErrors = 0, ratingErrors = 0;
const ids = { home: new Set(homeSquad.map((p) => p.id)), away: new Set(awaySquad.map((p) => p.id)) };
let checkpointSession: MatchSession | undefined;
for (let seed = 80000; seed < 80100; seed++) {
  const session = new MatchSession(input(seed));
  let previous: CoreMatchEvent | undefined = session.getCoreEvents().find((event) => event.type === 'BALL_CONTROL');
  while (!session.done) {
    const beforeSecond = session.getElapsedSeconds(), beforeBall = session.getBallState();
    const beforeCount = session.getCoreEvents().length;
    const beforeSlots = { home: session.getSlots('home'), away: session.getSlots('away') };
    const fresh = session.step();
    const facts = session.getCoreEvents().slice(beforeCount);
    const latestControl = facts.filter((event) => event.type === 'BALL_CONTROL' || event.type === 'PRESS_RECOVERY').at(-1);
    if (latestControl && (latestControl.type === 'BALL_CONTROL' || latestControl.type === 'PRESS_RECOVERY')
      && fresh.some((event) => event.kind === 'injury' && event.playerId === latestControl.playerId)) {
      holderInjuries++;
      const ball = session.getBallState();
      if (ball.ownerId === latestControl.playerId || ball.activeIds.includes(latestControl.playerId)) holderInjuryErrors++;
    }
    const ended = facts.filter((event) => event.type === 'POSSESSION_ENDED' && event.startZone).at(-1);
    const crossedHalf = facts.some((event) => event.type === 'HALF_TIME');
    if (previous && !crossedHalf && !session.done && ended?.type === 'POSSESSION_ENDED') {
      if (previous.type === 'BALL_CONTROL') {
        links++;
        if (ended.continuationEventId !== previous.id || ended.side !== previous.side || ended.startZone !== previous.zone) linkErrors++;
      } else if (previous.type === 'PRESS_RECOVERY') {
        pressLinks++;
        if (ended.recoveryEventId !== previous.id || ended.side !== previous.side || ended.startZone !== previous.zone) linkErrors++;
      }
    }
    if (crossedHalf) {
      halfChecks++;
      const halfIndex = facts.findIndex((event) => event.type === 'HALF_TIME');
      const prior = facts[halfIndex - 1], kickoff = facts.find((event, index) => index > halfIndex && event.type === 'KICK_OFF');
      const halfControl = facts.find((event, index) => index > halfIndex && event.type === 'BALL_CONTROL' && event.reason === 'kickoff');
      if (prior?.type !== 'POSSESSION_ENDED' || prior.startZone || prior.durationSeconds !== 2700 - beforeSecond || prior.side !== beforeBall.owner
        || kickoff?.type !== 'KICK_OFF' || kickoff.side !== 'away' || halfControl?.type !== 'BALL_CONTROL' || halfControl.side !== 'away'
        || ended?.type !== 'POSSESSION_ENDED' || ended.continuationEventId !== halfControl.id || ended.startZone !== 'C-M' || ended.side !== 'away') halfErrors++;
    }
    if (session.done) {
      terminalChecks++;
      const terminal = facts.find((event) => event.type === 'POSSESSION_ENDED');
      if (terminal?.type !== 'POSSESSION_ENDED' || terminal.startZone || terminal.continuationEventId || terminal.recoveryEventId
          || terminal.side !== beforeBall.owner || !facts.some((event) => event.type === 'FULL_TIME')) terminalErrors++;
    }
    const afterSlots = { home: session.getSlots('home'), away: session.getSlots('away') };
    for (const fact of facts) {
      if (fact.type === 'BALL_CONTROL') {
        seen[fact.reason]++;
        const wasOrIsActive = [...beforeSlots[fact.side], ...afterSlots[fact.side]].some((slot) => slot.player.id === fact.playerId && isActiveOnPitch(slot));
        if (!ids[fact.side].has(fact.playerId) || !wasOrIsActive) actorErrors++;
        if (ended?.type === 'POSSESSION_ENDED' && fact.id !== ended.continuationEventId && fact.reason !== 'kickoff') {
          const stays = fact.reason === 'recycle' || fact.reason === 'time' || fact.reason === 'free_kick';
          if (fact.side !== (stays ? ended.side : opposite(ended.side))) reasonErrors++;
        }
        if (!checkpointSession && fact.reason === 'interception' && fact.side === 'home' && !session.done && session.getMinute() < 40
          && session.getSlots('home').some((slot) => slot.player.id === fact.playerId && isActiveOnPitch(slot)) && session.getBench('home').length > 0) {
          checkpointSession = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
        }
      }
      if (fact.type === 'FOUL_CALLED') {
        fouls++; if (fact.restartType === 'penalty') penalties++;
        if (!fact.foulerId || !fact.fouledId || !ids[opposite(fact.side)].has(fact.foulerId) || !ids[fact.side].has(fact.fouledId)) actorErrors++;
      }
      if (fact.type === 'RED_CARD') {
        redCards++;
        if (fact.side === 'away' && fact.reason === 'second_yellow') secondYellowAway++;
      }
    }
    const foul = facts.find((event) => event.type === 'FOUL_CALLED');
    const firstShotIndex = facts.findIndex((event) => event.type === 'SHOT');
    facts.forEach((fact, index) => {
      if (fact.type !== 'YELLOW_CARD' && fact.type !== 'RED_CARD') return;
      cards++;
      if (foul?.type !== 'FOUL_CALLED' || fact.side !== opposite(foul.side) || fact.playerId !== foul.foulerId
        || (firstShotIndex >= 0 && index > firstShotIndex)) cardErrors++;
    });
    facts.forEach((fact, index) => {
      if (fact.type === 'GOAL_CONFIRMED') {
        goals++;
        const next = facts[index + 1], control = facts[index + 2];
        if (next?.type !== 'KICK_OFF' || next.side !== opposite(fact.side) || control?.type !== 'BALL_CONTROL' || control.reason !== 'kickoff' || control.side !== next.side || control.zone !== 'C-M') kickoffErrors++;
      }
      if (fact.type !== 'RESTART_AWARDED' || fact.restartType !== 'corner') return;
      corners++;
      const following = facts.slice(index + 1);
      const cornerAttempts = following.filter((event) => event.type === 'SHOT' && event.shotType === 'corner');
      if (cornerAttempts.length === 0) {
        cornerClearances++;
        if (!following.some((event) => event.type === 'BALL_CONTROL' && event.reason === 'corner_clearance' && event.side === opposite(fact.side))) cornerErrors++;
      } else if (cornerAttempts.length === 1) {
        cornerShots++;
        const shot = cornerAttempts[0];
        if (shot.type !== 'SHOT' || shot.side !== fact.side || shot.shooterId === fact.takerId || shot.assisterId !== fact.takerId
          || shot.zone !== 'C-A' || !ids[fact.side].has(shot.shooterId)) cornerErrors++;
        if (shot.type === 'SHOT' && following.some((event) => event.type === 'GOAL_CONFIRMED' && event.shotId === shot.shotId && event.assisterId === fact.takerId)) cornerGoals++;
      } else cornerErrors++;
    });
    previous = facts.filter((event) => (event.type === 'BALL_CONTROL' && event.id !== (ended?.type === 'POSSESSION_ENDED' ? ended.continuationEventId : undefined))
      || (event.type === 'PRESS_RECOVERY' && event.id !== (ended?.type === 'POSSESSION_ENDED' ? ended.recoveryEventId : undefined))).at(-1);
  }
  const result = session.toResult(), stats = result.stats, summary = reduceMatchEvents(session.getCoreEvents(), true);
  if (result.events.some((event, index) => index > 0 && event.minute < result.events[index - 1].minute)) timeOrderErrors++;
  unrecordedNotes += result.events.filter((event) => event.text === 'Teknik direktör savunmayı sıkılaştırdı.').length;
  ratingErrors += Object.values(stats.playerRows).filter((row) => !Number.isFinite(row.rating) || row.rating < 3 || row.rating > 10).length;
  if (summary.totalPossessionSeconds !== session.getElapsedSeconds() || summary.home.shots !== stats.shotsH || summary.away.shots !== stats.shotsA
      || result.shotsLog.length !== stats.shotsH + stats.shotsA || summary.home.goals !== stats.hg || summary.away.goals !== stats.ag
      || Math.abs(summary.home.xg - stats.xgH) > 1e-8 || Math.abs(summary.away.xg - stats.xgA) > 1e-8) statsErrors++;
  if (seed < 80005) {
    const replay = replaySimulation(session.getSimulationInput(), session.getCommandLog());
    const quick = buildQuickMatchResult(input(seed), home.id, away.id);
    if (!same(result, simulateMatch(input(seed))) || !same(result, quick.engine) || !same(result, replay.result) || !same(session.getCoreEvents(), replay.events)) parityErrors++;
  }
}
check('Gerçek top kontrolü sonraki zincirin tarafına ve bölgesine bağlanır; pres bağlantısı korunur', links > 100 && pressLinks > 0 && linkErrors === 0, `${links} kontrol, ${pressLinks} pres, ${linkErrors} hata`);
check('Top kaybı rakibe, korunan top ve şutsuz serbest vuruş aynı takıma geçer; oyuncular gerçektir', reasonErrors === 0 && actorErrors === 0
  && seen.interception > 0 && seen.recycle > 0 && seen.free_kick > 0 && seen.goal_kick > 0 && seen.keeper_claim > 0 && seen.block > 0,
  `neden hatası ${reasonErrors}, aktör hatası ${actorErrors}; ${JSON.stringify(seen)}`);
check('Her gerçek kornerde savunma veya başka bir oyuncunun şutu var; skor/asist aynı çekirdek olgularına bağlı', corners > 30 && cornerShots > 0 && cornerClearances > 0 && cornerGoals > 0 && cornerErrors === 0,
  `${corners} korner: ${cornerShots} şut, ${cornerClearances} şutsuz, ${cornerGoals} gol, ${cornerErrors} hata`);
check('Faul ve kart doğru oyuncuya/takıma ait; kart duran top şutundan önce verilir', fouls > 100 && cards > 0 && penalties > 0 && redCards > 0 && cardErrors === 0,
  `${fouls} faul, ${cards} kart olayı, ${penalties} penaltı, ${redCards} kırmızı, ${cardErrors} hata`);
check('Onaylanan golden sonra santra gol yiyen takımındır', goals > 0 && kickoffErrors === 0, `${goals} gol, ${kickoffErrors} hata`);
check('Devre öncesi süre eski top sahibine, ikinci yarı santrası deplasmana yazılır', halfChecks === 100 && halfErrors === 0, `${halfChecks} devre, ${halfErrors} hata`);
check('Son düdük yeni zincir uydurmaz ve kalan süre gerçek son top sahibine yazılır', terminalChecks === 100 && terminalErrors === 0, `${terminalChecks} bitiş, ${terminalErrors} hata`);
check('Topu kazanan sakatlanırsa önceki gerçek olay korunur, canlı top aktörü temizlenir', holderInjuries > 0 && holderInjuryErrors === 0,
  `${holderInjuries} gerçek sakatlık, ${holderInjuryErrors} hata`);
check('100 maçta süre, şut, skor ve xG tek olay defteriyle eşleşir', statsErrors === 0, `${statsErrors} uyuşmazlık`);
check('Gerçek ikinci sarılar anlatılır; kaydedilmemiş taktik kararı ve geriye giden dakika üretilmez',
  secondYellowAway > 0 && unrecordedNotes === 0 && timeOrderErrors === 0,
  `${secondYellowAway} deplasman ikinci sarı, ${unrecordedNotes} sahte not, ${timeOrderErrors} sıralama hatası`);
check('100 maçın tüm oyuncu reytingleri gösterilen 3–10 ölçeğinde kalır', ratingErrors === 0, `${ratingErrors} hatalı satır`);
check('Beş gerçek maçta canlı, anlık, hızlı sonuç ve çekirdek tekrar birebir eşleşir', parityErrors === 0, `${parityErrors} uyuşmazlık`);

// Queue a real away substitution immediately before the half-time boundary.
// The second-half kickoff actor must be chosen after that accepted change.
const findHalf = new MatchSession(input(80500));
let beforeHalfStep = -1;
while (!findHalf.done && beforeHalfStep < 0) {
  const previousStep = findHalf.getStepCount(), eventCount = findHalf.getCoreEvents().length;
  findHalf.step();
  if (findHalf.getCoreEvents().slice(eventCount).some((event) => event.type === 'HALF_TIME')) beforeHalfStep = previousStep;
}
if (beforeHalfStep >= 0) {
  const halfSession = MatchSession.restore(findHalf.getSimulationInput(), [], beforeHalfStep);
  const striker = halfSession.getSlots('away').find((slot) => slot.slotGroup === 'ST' && isActiveOnPitch(slot));
  const incoming = halfSession.getBench('away')[0];
  const queued = !!striker && !!incoming && halfSession.queueSub('away', striker.player.id, incoming.id);
  const restored = MatchSession.restore(halfSession.getSimulationInput(), halfSession.getCommandLog(), halfSession.getStepCount());
  const count = halfSession.getCoreEvents().length;
  halfSession.step(); restored.step();
  const halfFacts = halfSession.getCoreEvents().slice(count);
  const substitution = halfFacts.findIndex((event) => event.type === 'SUBSTITUTION' && event.side === 'away' && event.playerOutId === striker?.player.id);
  const kickoff = halfFacts.findIndex((event) => event.type === 'KICK_OFF' && event.side === 'away');
  const kickoffActor = halfFacts[kickoff + 1];
  check('Devre sınırında kabul edilen değişiklik santradan önce uygulanır ve çıkan oyuncu santra aktörü olmaz',
    queued && substitution >= 0 && kickoff > substitution && kickoffActor?.type === 'BALL_CONTROL' && kickoffActor.reason === 'kickoff'
    && kickoffActor.playerId !== striker?.player.id && halfSession.getSlots('away').some((slot) => slot.player.id === kickoffActor.playerId && isActiveOnPitch(slot))
    && liveSessionHash(halfSession) === liveSessionHash(restored));
} else check('Devre sınırında kabul edilen değişiklik senaryosu bulundu', false);

const legacy = JSON.parse(readFileSync(new URL('./fixtures/legacy-live-tactics-ai-v3.json', import.meta.url), 'utf8')) as LiveMatchCheckpoint;
const fixture: DemoFixture = { day: 3, round: 1, homeId: home.id, awayId: away.id, comp: 'lig', played: false };
const viewOf = (session: MatchSession): LiveMatchViewState => ({ ...legacy.view, events: matchEventsToDemo(session.getEvents()), paused: true, decision: null,
  showTouchline: false, showTeamTalk: false, teamTalkPromptShown: session.getMinute() >= 45, coachFired: [], managerCards: 0 });
if (checkpointSession) {
  const original = checkpointSession as MatchSession;
  const control = original.getCoreEvents().filter((event) => event.type === 'BALL_CONTROL').at(-1);
  const playerId = control?.type === 'BALL_CONTROL' ? control.playerId : '';
  const substitute = original.getBench('home')[0];
  const accepted = !!substitute && original.queueSub('home', playerId, substitute.id) && original.useShout('home', 'pump').ok;
  const cp = makeLiveCheckpoint(original, fixture, 1, 0, viewOf(original));
  const saved = JSON.parse(JSON.stringify(cp)) as LiveMatchCheckpoint;
  const reopened = restoreLiveCheckpoint(saved, 1, home.id, fixture.day);
  const schemaKeys = ['schema', 'fixture', 'seasonNo', 'tacticIdx', 'input', 'step', 'commands', 'commandHash', 'stateHash', 'view', 'checksum'];
  check('Top kazanımı ve komutlu checkpoint mevcut v1 şemasında yeniden açılır', accepted && validLiveCheckpoint(saved)
    && same(Object.keys(cp).sort(), schemaKeys.sort()) && cp.schema === 'hm26-live-checkpoint-v1' && cp.input.ruleset === 'match-flow-v8'
    && !JSON.stringify(cp).includes('pendingBallControl') && liveSessionHash(original) === liveSessionHash(reopened));
  original.step(); reopened.step();
  const end = original.getCoreEvents().filter((event) => event.type === 'POSSESSION_ENDED' && event.startZone).at(-1);
  check('Topu kazanan değişse de sonraki zincir aynı taraf/bölgeden başlar; tekrar birebirdir', control?.type === 'BALL_CONTROL'
    && end?.type === 'POSSESSION_ENDED' && end.continuationEventId === control.id && end.side === control.side && end.startZone === control.zone
    && !original.getSlots('home').some((slot) => slot.player.id === playerId) && !original.getBallState().activeIds.includes(playerId)
    && liveSessionHash(original) === liveSessionHash(reopened));
  const result = original.finishNow(), resumed = reopened.finishNow(), replay = replaySimulation(original.getSimulationInput(), original.getCommandLog());
  check('v8 komutlu canlı devam, tüm ham olaylar ve tam maç replay ile aynıdır', same(result, resumed) && same(result, replay.result)
    && same(original.getCoreEvents(), reopened.getCoreEvents()) && same(original.getCoreEvents(), replay.events));
} else {
  check('Komutlu v8 checkpoint senaryosu bulundu', false);
}

const adviceSession = new MatchSession(input(80001));
while (!adviceSession.done && adviceSession.getMinute() < 30) adviceSession.step();
const beforeAdvice = liveSessionHash(adviceSession);
const adviceArgs = { events: adviceSession.getCoreEvents(), side: 'home' as const, second: adviceSession.getElapsedSeconds(),
  slots: adviceSession.getSlots('home'), opponentSlots: adviceSession.getSlots('away'), tactic: adviceSession.getTactic('home'), pumpActive: false, suggestionsEnabled: true };
const advice = buildLiveObservations(adviceArgs);
const recentShots = adviceArgs.events.filter((event) => event.type === 'SHOT' && event.second >= adviceArgs.second - 900 && event.second <= adviceArgs.second);
const own = recentShots.filter((event) => event.type === 'SHOT' && event.side === 'home').length;
const opp = recentShots.length - own;
const noAdvice = buildLiveObservations({ ...adviceArgs, suggestionsEnabled: false });
check('Canlı analiz yalnız son 15 dakikanın gerçek şutlarını sayar; motor hash ve RNG değişmez',
  advice[0]?.text.includes(`takımın ${own}, rakip ${opp}`) && liveSessionHash(adviceSession) === beforeAdvice
  && same(advice, buildLiveObservations(adviceArgs)));
check('Öneriler kapatıldığında gerçek gözlemler korunur, taktik/oyuncu tavsiyesi verilmez',
  noAdvice.length > 0 && noAdvice.every((item) => !item.text.includes('değerlendirebilirsin') && !item.text.includes('gözden geçirebilirsin'))
  && noAdvice[0].text.includes(`takımın ${own}, rakip ${opp}`));
const syntheticSlots = adviceArgs.slots.map((slot, index) => ({ ...slot, liveFitness: index === 1 ? 50 : slot.liveFitness,
  yellows: index === 1 ? 1 : slot.yellows, sentOff: index === 2 ? true : slot.sentOff }));
const detailed = buildLiveObservations({ ...adviceArgs, slots: syntheticSlots, tactic: { ...adviceArgs.tactic, press: 'high' } });
check('Kondisyon, kart ve eksik oyuncu uyarıları yalnız aktif ve gerçek giriş verisini kullanır',
  detailed.some((item) => item.key === 'fitness') && detailed.some((item) => item.key === 'cards') && detailed.some((item) => item.key === 'numbers'));
const lowPressPump = buildLiveObservations({ ...adviceArgs, slots: syntheticSlots, tactic: { ...adviceArgs.tactic, press: 'low' }, pumpActive: true, suggestionsEnabled: false });
const lowPressQuiet = buildLiveObservations({ ...adviceArgs, slots: syntheticSlots, tactic: { ...adviceArgs.tactic, press: 'low' }, pumpActive: false });
check('Geçici Yüklenin talimatı yüksek pres ayarıyla karıştırılmaz; öneri kapalıyken yalnız olgu yazılır',
  lowPressPump.some((item) => item.key === 'fitness' && item.text.includes('Yüklenin') && !item.text.includes('Yüksek pres') && !item.text.includes('değerlendirebilirsin'))
  && detailed.some((item) => item.key === 'fitness' && item.text.includes('Yüksek pres'))
  && !lowPressQuiet.some((item) => item.key === 'fitness'));
const legacyAdvice = buildLiveObservations({ ...adviceArgs, events: [], slots: adviceArgs.slots, opponentSlots: adviceArgs.slots, tactic: { ...adviceArgs.tactic, press: 'low' } });
check('Olayı olmayan eski veriye sahte pres kazanımı veya neden-sonuç yorumu eklenmez', !legacyAdvice.some((item) => item.key === 'press') && legacyAdvice[0].text.includes('takımın 0, rakip 0'));

// Deliberate rare-state injection: keep the game's established keeper-of-record
// accounting, but never present an injured/dismissed keeper as a shot actor.
let namelessSaves = 0, namelessSetPieceSaves = 0, inactiveKeeperErrors = 0;
for (let seed = 81000; seed < 81024; seed++) {
  const markedHome = homeSquad.map((player) => player.group === 'GK' ? { ...player, name: `EV_KALECI_${player.id}` } : player);
  const markedAway = awaySquad.map((player) => player.group === 'GK' ? { ...player, name: `DEP_KALECI_${player.id}` } : player);
  // Freeze this historical nameless-save assertion to the v6 behavior; v7
  // deliberately identifies and credits a real active temporary keeper.
  const session = new MatchSession({ ...toSimulationInput({ ...input(seed), homeSquad: markedHome, awaySquad: markedAway }), ruleset: 'match-flow-v6' });
  const core = (session as unknown as { core: { homeLine: { slots: typeof homeSlots }; awayLine: { slots: typeof awaySlots } } }).core;
  const homeKeeper = core.homeLine.slots.find((slot) => slot.slotGroup === 'GK')!;
  const awayKeeper = core.awayLine.slots.find((slot) => slot.slotGroup === 'GK')!;
  homeKeeper.sentOff = true; awayKeeper.injured = true;
  const forbiddenIds = new Set([homeKeeper.player.id, awayKeeper.player.id]);
  const forbiddenNames = [homeKeeper.player.name, awayKeeper.player.name];
  const result = session.finishNow(), facts = session.getCoreEvents();
  for (const event of result.events.filter((item) => item.kind === 'save')) {
    if ((event.playerId && forbiddenIds.has(event.playerId)) || forbiddenNames.some((name) => event.text.includes(name))) inactiveKeeperErrors++;
  }
  const attempts = facts.filter((event) => event.type === 'SHOT' && !event.goalkeeperId);
  const saves = facts.filter((event) => event.type === 'SHOT_RESOLVED' && event.outcome === 'save');
  namelessSaves += saves.filter((event) => attempts.some((shot) => shot.type === 'SHOT' && shot.shotId === event.shotId)).length;
  namelessSetPieceSaves += saves.filter((event) => attempts.some((shot) => shot.type === 'SHOT' && shot.shotType !== 'open_play' && shot.shotId === event.shotId)).length;
}
check('Saha dışındaki kaleci açık oyun veya duran top kurtarışında oyuncu olarak gösterilmez',
  namelessSaves > 0 && namelessSetPieceSaves > 0 && inactiveKeeperErrors === 0,
  `${namelessSaves} aktörsüz kurtarış (${namelessSetPieceSaves} duran top), ${inactiveKeeperErrors} hatalı anlatım`);

// The reducer must reject invalid links even if a caller constructs a corrupt ledger.
const controlFact: CoreMatchEvent = { id: 'c', type: 'BALL_CONTROL', side: 'home', playerId: 'a', zone: 'C-M', reason: 'recycle', second: 10, minute: 0 };
const linkedEnd: CoreMatchEvent = { id: 'p', type: 'POSSESSION_ENDED', side: 'home', startZone: 'C-M', continuationEventId: 'c', durationSeconds: 1, second: 11, minute: 0 };
check('Defter çözücüsü yanlış taraf/bölge, çift kullanım, iki bağlantı ve devre aşımını reddeder',
  !throws(() => reduceMatchEvents([controlFact, linkedEnd]))
  && throws(() => reduceMatchEvents([controlFact, { ...linkedEnd, side: 'away' }]))
  && throws(() => reduceMatchEvents([controlFact, { ...linkedEnd, startZone: 'L-M' }]))
  && throws(() => reduceMatchEvents([controlFact, linkedEnd, { ...linkedEnd, id: 'p2', second: 12 }]))
  && throws(() => reduceMatchEvents([controlFact, { ...linkedEnd, recoveryEventId: 'x' }]))
  && throws(() => reduceMatchEvents([controlFact, { id: 'h', type: 'HALF_TIME', second: 10, minute: 0 }, linkedEnd])));
console.log(`\nMAÇ AKIŞI V5/V6: ${passed}/${passed + failed}; 100 sentetik gerçek motor maçı.`);
if (failed) process.exitCode = 1;
