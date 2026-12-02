// Fact, ambiguity and genuine MatchSession checks for the new broadcast scenes.
// These projections never alter the simulation, checkpoint or archive schema.
import { clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { MatchSession } from '../src/engine/session';
import { matchEventsToDemo } from '../src/engine/adapter';
import { broadcastScore } from '../src/engine/liveBroadcast';
import { liveSessionHash } from '../src/engine/liveCheckpoint';
import { momentForRevealedEvent, type MomentEvidence } from '../src/engine/liveMoments';
import { archivedHighlightEvents, makeHighlightReel } from '../src/engine/highlights';
import { EV_GOAL, EV_RED, SIDE_HOME } from '../src/engine/matchEvents';
import type { CoreMatchEvent, ShotOutcome } from '../src/engine/core/types';
import type { DemoMatchEvent } from '../src/store/game';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const players = { home: [{ id: 'h1', name: 'Ali Aksoy' }, { id: 'h2', name: 'Can Kaya' }], away: [{ id: 'ag', name: 'Dep Kaleci' }, { id: 'a1', name: 'Efe Aydın' }] };
const evidence = (events: DemoMatchEvent[], coreEvents: CoreMatchEvent[], score = { home: 0, away: 0 }): MomentEvidence => ({ homeId: 'H', awayId: 'A', players, events, coreEvents, visibleScore: score });
const shotFacts = (outcome: ShotOutcome, type: 'penalty' | 'free_kick' | 'corner' | 'open_play' = 'penalty', keeper = true): CoreMatchEvent[] => [
  { type: 'SHOT', id: 'shot', shotId: 's', second: 600, minute: 10, side: 'home', shooterId: type === 'corner' ? 'h2' : 'h1',
    ...(type === 'corner' ? { assisterId: 'h1' } : {}), shotType: type, zone: 'C-A', xg: .1, pGoal: .1, pSave: .4, pBlocked: .1, pOffTarget: .38, pWoodwork: .02,
    ...(keeper ? { goalkeeperId: 'ag', keeperOfRecordId: 'ag' } : { keeperOfRecordId: 'ag' }) },
  { type: 'SHOT_RESOLVED', id: 'resolution', shotId: 's', second: 600, minute: 10, outcome, ...(keeper && outcome === 'save' ? { goalkeeperId: 'ag' } : {}) },
  ...(outcome === 'goal' ? [{ type: 'GOAL_CONFIRMED', id: 'goal', shotId: 's', second: 600, minute: 10, side: 'home', scorerId: type === 'corner' ? 'h2' : 'h1' } as CoreMatchEvent] : []),
];
const restartFact = (restartType: 'penalty' | 'free_kick' | 'corner'): CoreMatchEvent => ({ type: 'RESTART_AWARDED', id: 'r', second: 600, minute: 10,
  side: 'home', restartType, takerId: 'h1', takerSelection: 'assigned', refereeId: 'ref' });
const setPiece = (type: 'penalty' | 'free_kick' | 'corner', outcome: ShotOutcome) => {
  const word = type === 'penalty' ? 'penaltıyı' : type === 'free_kick' ? 'serbest vuruşu' : 'korneri';
  const shooter = type === 'corner' ? 'Can Kaya' : 'Ali Aksoy';
  const award: DemoMatchEvent = type === 'corner'
    ? { minute: 10, side: 'home', kind: 'chance', playerId: 'h1', text: 'Korner: Ali Aksoy topun başında.' }
    : { minute: 10, side: 'home', kind: 'info', playerId: 'h1', text: type === 'penalty' ? 'Hakem penaltı verdi — Ali Aksoy beyaz noktada.' : 'Hakem serbest vuruş verdi — Ali Aksoy kullanacak.' };
  const row: DemoMatchEvent = outcome === 'goal' ? { minute: 10, side: 'home', kind: 'goal', scorerId: type === 'corner' ? 'h2' : 'h1',
    text: type === 'corner' ? 'GOOOL! Ali Aksoy ortaladı, Can Kaya kornerden golü attı.' : `GOOOL! ${shooter} ${word} gole çevirdi.` }
    : outcome === 'save' ? { minute: 10, side: 'away', kind: 'save', playerId: 'ag',
      text: type === 'corner' ? 'Can Kaya kornerden vurdu; Dep Kaleci kurtardı.' : `Dep Kaleci ${word} kurtardı.` }
      : outcome === 'woodwork' ? { minute: 10, side: 'home', kind: 'info', text: type === 'corner' ? 'Can Kaya kornerden gelen topu direğe gönderdi.' : `${shooter} ${word} direğe gönderdi.` }
        : { minute: 10, side: 'home', kind: outcome === 'blocked' ? 'chance' : 'info', text: `${shooter} vuruşu ${outcome === 'blocked' ? 'savunmadan döndü' : 'kaleyi bulmadı'}.` };
  const core = [restartFact(type), ...shotFacts(outcome, type)];
  return { award, row, core, ev: evidence([award, row], core, { home: outcome === 'goal' ? 1 : 0, away: 0 }) };
};

for (const outcome of ['goal', 'save', 'blocked', 'off_target', 'woodwork'] as const) {
  const { award, row, ev } = setPiece('penalty', outcome);
  const before = JSON.stringify(ev), shownAward = momentForRevealedEvent(award, ev), result = momentForRevealedEvent(row, ev);
  check(`Penaltı ${outcome}: karar satırı gelecek sonucu/kaleciyi göstermez`, shownAward?.kind === 'penalty' && shownAward.phase === 'awarded'
    && shownAward.taker?.id === 'h1' && shownAward.outcome === null && shownAward.goalkeeper === null && shownAward.shooter === null);
  check(`Penaltı ${outcome}: sonuç satırında yalnız gerçek vuran, aktif kaleci ve sonuç`, result?.kind === 'penalty' && result.phase === 'resolved'
    && result.outcome === outcome && result.taker?.id === 'h1' && result.shooter?.id === 'h1' && result.goalkeeper?.id === 'ag' && before === JSON.stringify(ev));
}
const penalty = setPiece('penalty', 'save');
const legacyCore = [restartFact('penalty'), ...shotFacts('save', 'penalty', false)];
const legacyPenalty = momentForRevealedEvent(penalty.row, evidence([penalty.award, penalty.row], legacyCore));
check('Eski istatistik kalecisi aktif kaleci olarak gösterilmez', legacyPenalty?.kind === 'penalty' && legacyPenalty.outcome === 'save' && legacyPenalty.goalkeeper === null);
const wrongKeeperCore = penalty.core.map((f) => f.type === 'SHOT_RESOLVED' ? { ...f, goalkeeperId: 'a1' } : f) as CoreMatchEvent[];
const wrongKeeper = momentForRevealedEvent(penalty.row, evidence([penalty.award, penalty.row], wrongKeeperCore));
check('Kaleci çekirdek kayıtları çelişirse oyuncu kimliği gösterilmez', wrongKeeper?.kind === 'penalty' && wrongKeeper.goalkeeper === null);
check('Aynı sonuç satırı veya aynı saniyede ikinci duran top kararı eşleşmeyi belirsiz yapar',
  momentForRevealedEvent(penalty.row, evidence([penalty.award, penalty.row, { ...penalty.row }], penalty.core))?.kind !== 'penalty'
  && momentForRevealedEvent(penalty.row, evidence([penalty.award, penalty.row], [...penalty.core, { ...restartFact('penalty'), id: 'r2' } as CoreMatchEvent]))?.kind !== 'penalty');
const futureGoal = setPiece('penalty', 'goal');
const futureSave = setPiece('penalty', 'save');
check('Gizli sonuç gol yerine kurtarış olsa da karar anı gösterimi aynıdır', equal(
  momentForRevealedEvent(futureGoal.award, evidence([futureGoal.award, futureGoal.row], futureGoal.core)),
  momentForRevealedEvent(futureSave.award, evidence([futureSave.award, futureSave.row], futureSave.core))));
for (const type of ['free_kick', 'corner'] as const) for (const outcome of ['goal', 'save', 'off_target', 'woodwork', 'blocked'] as const) {
  const { award, row, ev } = setPiece(type, outcome), pre = momentForRevealedEvent(award, ev), post = momentForRevealedEvent(row, ev);
  check(`${type}/${outcome}: kullanacak oyuncu ayrı, sonuç yalnız kendi satırında`, pre?.kind === 'setpiece' && pre.restart === type
    && pre.outcome === null && pre.goalkeeper === null && post?.kind === 'setpiece' && post.restart === type && post.outcome === outcome
    && post.taker?.id === 'h1' && post.shooter?.id === (type === 'corner' ? 'h2' : 'h1'));
}
const corner = setPiece('corner', 'save');
const clearance: DemoMatchEvent = { minute: 10, kind: 'info', side: 'away', playerId: 'a1', text: 'Efe Aydın korneri uzaklaştırdı; şut çıkmadı.' };
const clearFacts: CoreMatchEvent[] = [restartFact('corner'), { type: 'BALL_CONTROL', id: 'clear', minute: 10, second: 600, side: 'away', playerId: 'a1', zone: 'C-D', reason: 'corner_clearance' }];
const clear = momentForRevealedEvent(clearance, evidence([corner.award, clearance], clearFacts));
check('Korner sonucu gerçek şutsuz uzaklaştırma satırından gösterilir', clear?.kind === 'setpiece' && clear.outcome === 'no_shot' && clear.taker?.id === 'h1');
check('Şut da varsa şutsuz korner sonucuna karar verilmez', momentForRevealedEvent(clearance, evidence([corner.award, clearance], [...clearFacts, ...shotFacts('save', 'corner')])) === null);

const reviewGoal: DemoMatchEvent = { minute: 10, kind: 'goal', side: 'home', scorerId: 'h1', text: 'GOL!', anim: { eventType: 'shot', outcome: 'goal', attackingTeamId: 'H', actors: ['h1'], path: ['C-A'] } };
const review: DemoMatchEvent = { minute: 10, kind: 'var', side: 'home', text: 'VAR kararı: gol iptal (ofsayt).' };
const reviewStarted: CoreMatchEvent = { type: 'VAR_REVIEW_STARTED', id: 'review', second: 600, minute: 10, side: 'home', shotId: 's', reason: 'goal' };
const decisionFact = (decision: 'confirmed' | 'overturned'): CoreMatchEvent => ({ type: 'VAR_DECISION', id: 'var', second: 600, minute: 10, side: 'home', shotId: 's', decision });
const confirmedFacts = [...shotFacts('goal', 'open_play'), reviewStarted, decisionFact('confirmed')];
const cancelledFacts: CoreMatchEvent[] = [...shotFacts('goal', 'open_play').filter((f) => f.type !== 'GOAL_CONFIRMED'), reviewStarted, decisionFact('overturned'),
  { type: 'GOAL_DISALLOWED', id: 'disallowed', second: 600, minute: 10, side: 'home', shotId: 's', reason: 'offside' }];
const confirmed = momentForRevealedEvent(reviewGoal, evidence([reviewGoal], confirmedFacts, { home: 1, away: 0 }));
const overturned = momentForRevealedEvent(review, evidence([review], cancelledFacts));
check('Doğrulanan VAR golü ancak görünen gerçek skorda onaylı olarak çizilir', confirmed?.kind === 'var' && confirmed.decision === 'confirmed'
  && confirmed.score.home === 1 && momentForRevealedEvent(reviewGoal, evidence([reviewGoal], confirmedFacts)) === null);
check('İptal VAR satırı gerçek inceleme ve iptal kararıyla eşleşir', overturned?.kind === 'var' && overturned.decision === 'overturned' && overturned.score.home === 0);
check('Çelişkili VAR, çift karar veya eksik inceleme kesin sonuç olarak gösterilmez',
  momentForRevealedEvent(review, evidence([review], [...cancelledFacts, decisionFact('confirmed')])) === null
  && momentForRevealedEvent(review, evidence([review], cancelledFacts.filter((f) => f.type !== 'VAR_REVIEW_STARTED'))) === null
  && momentForRevealedEvent(review, evidence([review, { ...review }], cancelledFacts)) === null);

const yellow: DemoMatchEvent = { minute: 10, kind: 'card', side: 'home', playerId: 'h1', text: 'Sarı kart: Ali Aksoy.', anim: { eventType: 'card', outcome: 'yellow' } };
const red: DemoMatchEvent = { ...yellow, text: 'İkinci sarı → kırmızı! Ali Aksoy oyun dışı.', anim: { eventType: 'card', outcome: 'red' } };
const yellowFact: CoreMatchEvent = { type: 'YELLOW_CARD', id: 'yellow', minute: 10, second: 600, side: 'home', playerId: 'h1' };
const redFact: CoreMatchEvent = { type: 'RED_CARD', id: 'red', minute: 10, second: 600, side: 'home', playerId: 'h1', reason: 'second_yellow' };
const yellowScene = momentForRevealedEvent(yellow, evidence([yellow], [yellowFact]));
const redScene = momentForRevealedEvent(red, evidence([red], [yellowFact, redFact]));
check('Sarı ve ikinci sarıdan kırmızı gerçek oyuncu/renk/dakika ile ayrılır', yellowScene?.kind === 'card' && yellowScene.color === 'yellow'
  && yellowScene.actor?.id === 'h1' && redScene?.kind === 'card' && redScene.color === 'red' && redScene.minute === 10);
check('İkinci sarının çekirdek sarısı ayrıca sunulan sarı kart diye gösterilmez', momentForRevealedEvent(yellow, evidence([yellow], [yellowFact, redFact])) === null);
check('Eksik, yanlış taraflı veya çift kart kaydından oyuncu/renk uydurulmaz', momentForRevealedEvent(yellow, evidence([yellow], [])) === null
  && momentForRevealedEvent(yellow, evidence([yellow], [{ ...yellowFact, side: 'away' } as CoreMatchEvent])) === null
  && momentForRevealedEvent(yellow, evidence([yellow, { ...yellow }], [yellowFact])) === null);
const injured: DemoMatchEvent = { minute: 10, kind: 'injury', side: 'home', playerId: 'h1', text: 'Sakatlık: Ali Aksoy oyuna devam edemiyor (hafif).',
  anim: { eventType: 'injury', attackingTeamId: 'H', actors: ['h1'], outcome: 'hafif' } };
const injuredScene = momentForRevealedEvent(injured, evidence([injured], []));
check('Sakatlık gerçek satır/anim aktöründen; sahte tanı veya süre olmadan gösterilir', injuredScene?.kind === 'injury' && injuredScene.actor?.id === 'h1'
  && !('severity' in injuredScene) && !('days' in injuredScene));
check('Tedavi dönüşü, eksik aktör veya çelişkili takım sakatlık sahnesi değildir',
  momentForRevealedEvent({ ...injured, text: 'Ali Aksoy tedavi sonrası oyuna döndü.', anim: undefined }, evidence([injured], [])) === null
  && momentForRevealedEvent({ ...injured, anim: { ...injured.anim!, actors: ['h2'] } }, evidence([injured], [])) === null
  && momentForRevealedEvent({ ...injured, anim: { ...injured.anim!, attackingTeamId: 'A' } }, evidence([injured], [])) === null);

const stream: DemoMatchEvent[] = [
  { minute: 11, kind: 'goal', side: 'home', text: 'Gerçek gol' }, { minute: 13, kind: 'card', side: 'away', text: 'Gerçek kart' },
  { minute: 12, kind: 'var', side: 'home', text: 'Gol iptal edildi.' }, { minute: 13, kind: 'save', side: 'away', text: 'Kurtarış' },
];
const story = makeHighlightReel(stream, 1, 0, { homeId: 'H', awayId: 'A' });
check('Maç hikâyesi dakika etiketlerine göre yeniden sıralamaz; kayıtlı sıra ve gerçek skor korunur',
  equal(story.moments.map((row) => [row.minute, row.text]), stream.map((row) => [row.minute, row.text])) && story.scoreIsComplete
  && equal(story.moments.map((row) => row.score), stream.map(() => ({ home: 1, away: 0 }))));
const incomplete = makeHighlightReel(stream, 2, 0);
check('Eksik gol arşivinde olay anı skoru uydurulmaz', !incomplete.scoreIsComplete && incomplete.moments.every((row) => row.score === null));
const archive = archivedHighlightEvents([[5, EV_GOAL, SIDE_HOME], [7, EV_RED, SIDE_HOME]], () => undefined);
check('Eski arşiv yalnız saklanan olay ve dakikayı gösterir; kişi ve rota icat edilmez', archive.length === 2 && archive[0].text === 'Gol' && archive[1].text === 'Kırmızı kart'
  && archive.every((row) => !row.playerId && !row.path && !row.anim));

// Observe whole genuine matches including hidden suffixes. Check every emitted
// new projection against independent core facts and compare result with a
// second session that never sees the presentation code.
const home = clubById('denizli_yesilova'), away = clubById('manisa_spil');
const homeSquad = genSquad(home, 20261024), awaySquad = genSquad(away, 20261024);
const counts = { matches: 0, varConfirmed: 0, varOverturned: 0, yellow: 0, red: 0, injury: 0, penaltyAward: 0, penaltyResult: 0,
  cornerAward: 0, cornerResult: 0, cornerNoShot: 0, freeAward: 0, freeResult: 0 };
let realFactual = true, realUnchanged = true;
for (let seed = 4100; seed < 4260; seed++) {
  const input: MatchInput = { homeClub: home, awayClub: away, homeSquad, awaySquad, homeTactic: aiDefaultTactic(home, away),
    seed, userSide: 'home', goalPace: 'dengeli', randomness: 'normal' };
  const session = new MatchSession(input), comparison = new MatchSession(input);
  const shown = matchEventsToDemo(session.getEvents());
  while (!session.done) {
    const batch = matchEventsToDemo(session.step());
    const facts = session.getCoreEvents(), stats = session.getStats();
    const hash = liveSessionHash(session);
    for (let i = 0; i < batch.length; i++) {
      const row = batch[i]; shown.push(row);
      const visibleScore = broadcastScore({ home: stats.hg, away: stats.ag }, batch.slice(i + 1));
      const scene = momentForRevealedEvent(row, { homeId: home.id, awayId: away.id, players: { home: homeSquad, away: awaySquad },
        events: [...shown, ...batch.slice(i + 1)], coreEvents: facts, visibleScore });
      if (!scene) continue;
      if (scene.kind === 'var') {
        counts[scene.decision === 'confirmed' ? 'varConfirmed' : 'varOverturned']++;
        realFactual &&= facts.some((f) => f.type === 'VAR_DECISION' && f.side === scene.side && f.minute === scene.minute && f.decision === scene.decision)
          && (scene.decision === 'confirmed' ? row.kind === 'goal' : row.kind === 'var') && equal(scene.score, visibleScore);
      } else if (scene.kind === 'card') {
        counts[scene.color]++;
        realFactual &&= scene.actor?.id === row.playerId && facts.some((f) => (f.type === (scene.color === 'red' ? 'RED_CARD' : 'YELLOW_CARD'))
          && 'playerId' in f && f.playerId === row.playerId && f.side === scene.side && f.minute === scene.minute);
      } else if (scene.kind === 'injury') {
        counts.injury++; realFactual &&= scene.actor?.id === row.playerId && row.anim?.eventType === 'injury';
      } else if (scene.kind === 'penalty' || scene.kind === 'setpiece') {
        const key = scene.restart === 'penalty' ? 'penalty' : scene.restart === 'corner' ? 'corner' : 'free';
        if (scene.phase === 'awarded') {
          counts[`${key}Award`]++; realFactual &&= scene.outcome === null && scene.goalkeeper === null && scene.shooter === null && scene.taker?.id === row.playerId
            && facts.some((f) => f.type === 'RESTART_AWARDED' && f.minute === scene.minute && f.side === scene.side && f.restartType === scene.restart && f.takerId === row.playerId);
        } else if (scene.outcome === 'no_shot') {
          counts.cornerNoShot++; realFactual &&= row.text.includes('şut çıkmadı') && scene.restart === 'corner';
        } else {
          counts[`${key}Result`]++;
          const shot = facts.find((f) => f.type === 'SHOT' && f.minute === scene.minute && f.side === scene.side
            && f.shotType === scene.restart && f.shooterId === scene.shooter?.id);
          realFactual &&= !!shot && shot.type === 'SHOT' && facts.some((f) => f.type === 'SHOT_RESOLVED' && f.shotId === shot.shotId && f.outcome === scene.outcome)
            && (!scene.goalkeeper || shot.goalkeeperId === scene.goalkeeper.id);
        }
      }
    }
    realUnchanged &&= hash === liveSessionHash(session);
  }
  counts.matches++;
  realUnchanged &&= equal(session.toResult(), comparison.finishNow());
  if (counts.matches >= 40 && Object.entries(counts).every(([key, value]) => key === 'matches' || value > 0)) break;
}
check('Gerçek maçlarda her yeni sahne türü motor ve sunulan satırla uyuşur', realFactual && Object.entries(counts).every(([key, value]) => key === 'matches' || value > 0), JSON.stringify(counts));
check('Gerçek maç gözlemi hash veya bağımsız maç sonucunu değiştirmez', realUnchanged);
console.log(`\nYAYIN SAHNELERİ KANITLARI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
