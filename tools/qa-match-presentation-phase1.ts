// Short, deterministic checks for the phase-one presentation fixes.
// No career/save schema or simulation rules are changed by these projections.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { aiDefaultTactic, type EngineShot, type MatchInput } from '../src/engine/engine';
import { matchEventsToDemo, shotLogToDemo } from '../src/engine/adapter';
import { MatchSession } from '../src/engine/session';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { projectShotPresentations } from '../src/engine/shotPresentation';
import { liveSessionHash, restoreLiveCheckpoint, type LiveMatchCheckpoint } from '../src/engine/liveCheckpoint';
import { compactMatchEvents } from '../src/engine/matchEvents';
import { makeHighlightReel } from '../src/engine/highlights';
import { eventTeamSide, isConfirmedGoal } from '../src/engine/matchPresentation';
import { ALL_ZONES, ZONE_XY } from '../src/engine/zones';
import type { CoreMatchEvent, ShotOutcome } from '../src/engine/core/types';
import type { DemoMatchEvent } from '../src/store/game';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const freeze = <T,>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
};

const miss: DemoMatchEvent = {
  minute: 22, side: 'home', kind: 'chance', text: 'Oyuncu vurdu. Direğe çarpıp geri döndü!',
  path: ['C-M', 'C-A'], anim: { eventType: 'woodwork', outcome: 'miss', actors: ['p1'], path: ['C-M', 'C-A'] },
  visualEvent: 'woodwork', visualActors: ['p1'],
};
const facts = (id: string, outcome: ShotOutcome, changes: Record<string, unknown> = {}): CoreMatchEvent[] => [
  { type: 'SHOT', id: `attempt-${id}`, shotId: id, minute: 22, second: 1320, side: 'home', shooterId: 'p1', shotType: 'open_play', zone: 'C-A', xg: .1, pGoal: .1, pSave: .4, pBlocked: 0, pOffTarget: .48, pWoodwork: .02, ...changes } as CoreMatchEvent,
  { type: 'SHOT_RESOLVED', id: `resolution-${id}`, shotId: id, minute: 22, second: 1320, outcome } as CoreMatchEvent,
];
const frozenMiss = freeze(structuredClone(miss));
const originalMiss = JSON.stringify(frozenMiss);
const outside = projectShotPresentations([frozenMiss], { coreEvents: facts('a', 'off_target'), playerName: () => 'Deniz Yılmaz' })[0];
check('Dışarı çıkan gerçek şutta sahte direk ve korner yerine doğrulanmış sonuç gösterilir', outside.anim?.eventType === 'shot' && !outside.visualEvent && outside.text.includes('Deniz Yılmaz') && outside.text.includes('kaleyi bulmadı') && !/direk|korner/i.test(outside.text));
const woodworkInput = { ...miss, text: 'Oyuncu vurdu, üstten dışarı.', anim: { ...miss.anim!, eventType: 'shot' as const }, visualEvent: undefined, visualActors: undefined };
const woodwork = projectShotPresentations([woodworkInput], { coreEvents: facts('b', 'woodwork') })[0];
check('Gerçek direk sonucu anlatıma, sahaya ve ses işaretine tutarlı aktarılır', woodwork.anim?.eventType === 'woodwork' && woodwork.visualEvent === 'woodwork' && woodwork.visualActors?.[0] === 'p1' && woodwork.text.includes('direğe çarptı') && !woodwork.text.includes('üstten'));
check('Sunum özgün olay ve iç içe nesnelerini değiştirmez', JSON.stringify(frozenMiss) === originalMiss && frozenMiss.anim?.eventType === 'woodwork' && frozenMiss.visualActors?.[0] === 'p1');

const duplicateFacts = [...facts('c', 'woodwork'), ...facts('d', 'off_target')];
const ambiguous = projectShotPresentations([miss], { coreEvents: duplicateFacts })[0];
const duplicatePresentation = projectShotPresentations([miss, structuredClone(miss)], { coreEvents: facts('e', 'woodwork') });
const absent = projectShotPresentations([miss])[0];
check('Aynı dakika, bölge ve oyuncuda birden fazla şut varsa sonuç tahmin edilmez', ambiguous.anim?.eventType === 'shot' && !ambiguous.visualEvent && ambiguous.text.includes('doğrulanamadı'));
check('Tek şuta birden fazla sunum adayı eşleşirse veya kanıt yoksa tarafsız gösterilir', [...duplicatePresentation, absent].every((event) => event.anim?.eventType === 'shot' && !event.visualEvent && event.text.includes('doğrulanamadı')));
for (const [label, changes] of [
  ['dakika', { minute: 23 }], ['takım', { side: 'away' }], ['oyuncu', { shooterId: 'other' }], ['bölge', { zone: 'L-A' }], ['duran top', { shotType: 'corner' }],
] as const) {
  const result = projectShotPresentations([miss], { coreEvents: facts(`wrong-${label}`, 'woodwork', changes) })[0];
  check(`Farklı ${label} başka şutun direk sonucuna bağlanmaz`, result.anim?.eventType === 'shot' && !result.visualEvent && result.text.includes('doğrulanamadı'));
}
const noPath: DemoMatchEvent = { ...miss, path: undefined, anim: { ...miss.anim!, path: undefined } };
check('Bölge kaydı olmayan olaya rota veya özel sonuç uydurulmaz', projectShotPresentations([noPath], { coreEvents: facts('no-path', 'woodwork') })[0].text.includes('doğrulanamadı'));
const volleyGoal: DemoMatchEvent = { minute: 31, side: 'home', kind: 'goal', text: 'Gol! Topu köşeye bıraktı! Vole vuruşu!', scorerId: 'p1', assisterId: 'p2', anim: { eventType: 'volley', outcome: 'goal', actors: ['p1'] }, visualEvent: 'volley', visualActors: ['p1'] };
const knownNames: Record<string, string> = { p1: 'Deniz Yılmaz', p2: 'Efe Kaya', g1: 'Can Kaleci' };
const cleanGoal = projectShotPresentations([volleyGoal], { coreEvents: [], playerName: (id) => knownNames[id] })[0];
check('Kaydedilmemiş yön ve vole kaldırılırken golcü ve kayıtlı asist korunur', isConfirmedGoal(cleanGoal) && cleanGoal.anim?.eventType === 'shot' && !cleanGoal.visualEvent && cleanGoal.text.includes('Deniz Yılmaz') && cleanGoal.text.includes('Efe Kaya') && !/köşe|vole/i.test(cleanGoal.text));
const fakeSave: DemoMatchEvent = { ...miss, kind: 'save', text: 'Deniz köşeye vurdu; kaleci parmak ucuyla çıkardı!', anim: { ...miss.anim!, eventType: 'shot', outcome: 'save' }, visualEvent: undefined };
const saveFacts = facts('save', 'save').map((event): CoreMatchEvent => event.type === 'SHOT_RESOLVED' ? { ...event, goalkeeperId: 'g1' } : event);
const resolvedSave = projectShotPresentations([fakeSave], { coreEvents: saveFacts, playerName: (id) => knownNames[id] })[0];
const ambiguousSave = projectShotPresentations([fakeSave], { coreEvents: [...saveFacts, ...facts('save2', 'save')], playerName: (id) => knownNames[id] })[0];
check('Kurtarışta yalnız eşsiz çekirdek kaydıyla doğrulanan kaleci adı gösterilir; yön ve teknik uydurulmaz', resolvedSave.text.includes('Deniz Yılmaz') && resolvedSave.text.includes('Can Kaleci') && !/köşe|parmak/i.test(resolvedSave.text) && ambiguousSave.text.includes('kurtarıldı') && !ambiguousSave.text.includes('Can Kaleci'));
const cancelledGoal: DemoMatchEvent = { ...volleyGoal, text: 'Gol VAR ile iptal edildi.' };
check('İptal edilmiş çelişkili gol, temizlenirken onaylı gole dönüşmez', !isConfirmedGoal(projectShotPresentations([cancelledGoal])[0]));
const setPieceSave: DemoMatchEvent = { minute: 34, side: 'away', kind: 'save', text: 'Kaleci penaltıyı kurtardı.', playerId: 'g1' };
check('Kayıtlı duran top kurtarışı açık oyun şutuyla karıştırılmaz', projectShotPresentations([setPieceSave])[0] === setPieceSave);

const goal: DemoMatchEvent = { minute: 10, kind: 'goal', side: 'home', text: 'Gol', scorerId: 'p1' };
const varDecision: DemoMatchEvent = { minute: 11, kind: 'var', side: 'away', text: 'Gol iptal edildi.' };
const save: DemoMatchEvent = { minute: 12, kind: 'save', side: 'home', text: 'Kaleci kurtardı.', anim: { eventType: 'shot', outcome: 'save', attackingTeamId: 'home' } };
const card: DemoMatchEvent = { minute: 13, kind: 'card', side: 'away', text: 'Sarı kart', anim: { eventType: 'card', outcome: 'yellow' } };
const important = [goal, varDecision, save, card];
const unchanged = projectShotPresentations(important, { coreEvents: [] });
const reel = makeHighlightReel(unchanged, 1, 0, { homeId: 'home', awayId: 'away' });
check('Gol, VAR, kurtarış ve kart sırası ile teyitli skor korunur', unchanged.map((event) => event.kind).join(',') === 'goal,var,save,card' && unchanged[0] === goal && unchanged[1] === varDecision && unchanged[3] === card && save.text === 'Kaleci kurtardı.' && reel.scoreIsComplete && reel.moments.map((moment) => moment.kind).join(',') === 'goal,var,save,card' && reel.moments.at(-1)?.score?.home === 1);
check('Açık oyun kurtarışında kaleci takımı ve hücum yolu karıştırılmaz', eventTeamSide(unchanged[2], 'home', 'away') === 'away' && reel.moments[2].side === 'away' && reel.moments[2].pathSide === 'home');

const shots: EngineShot[] = ALL_ZONES.flatMap((zone) => [
  { minute: 1, side: 'home' as const, zone, xg: .1, outcome: 'miss' as const },
  { minute: 1, side: 'away' as const, zone, xg: .1, outcome: 'miss' as const },
]);
const points = shotLogToDemo(shots);
check('Dokuz bölgede ev ve deplasman aynı koordinat kaynağından iki eksende aynalanır', ALL_ZONES.every((zone, index) => {
  const home = points[index * 2], away = points[index * 2 + 1];
  return home.x === ZONE_XY[zone].x && home.y === ZONE_XY[zone].y && home.x + away.x === 100 && home.y + away.y === 100;
}));

const [home, away] = CLUBS.filter((club) => club.league === 'zirve').slice(0, 2);
const input: MatchInput = {
  homeClub: home, awayClub: away, homeSquad: genSquad(home, 20261024), awaySquad: genSquad(away, 20261024),
  homeTactic: aiDefaultTactic(home, away), awayTactic: aiDefaultTactic(away, home), seed: 1001,
  goalPace: 'dengeli', randomness: 'normal', userSide: 'home',
};
// These two contradictory shot outcomes were captured under v3. Keep the
// historical seed and ruleset together when the default engine evolves.
const historicalInput = { ...toSimulationInput(input), ruleset: 'tactics-ai-v3' as const };
const session = new MatchSession(historicalInput);
const result = session.finishNow();
const rawEvents = matchEventsToDemo(result.events);
const factsForMatch = session.getCoreEvents();
const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
const beforeResult = JSON.stringify(result), beforeHash = liveSessionHash(session), beforeFacts = JSON.stringify(factsForMatch);
const shown = projectShotPresentations(rawEvents, { coreEvents: factsForMatch, playerName: (id) => names.get(id) });
const raw5 = rawEvents.find((event) => event.minute === 5 && event.anim?.outcome === 'miss');
const raw58 = rawEvents.find((event) => event.minute === 58 && event.anim?.outcome === 'miss');
const shown5 = shown.find((event) => event.minute === 5 && event.anim?.outcome === 'miss');
const shown58 = shown.find((event) => event.minute === 58 && event.anim?.outcome === 'miss');
check('Sabit seed 1001 / 5. dakikada hatalı direk sunumu düzelir', raw5?.anim?.eventType === 'woodwork' && shown5?.anim?.eventType === 'shot' && !!shown5?.text.includes('kaleyi bulmadı'));
check('Sabit seed 1001 / 58. dakikada gerçek direk sunulur', raw58?.anim?.eventType === 'shot' && shown58?.anim?.eventType === 'woodwork' && !!shown58?.text.includes('direğe çarptı'));
check('Olay sunumu motor sonucu, çekirdek olayları ve canlı maç hash değerini değiştirmez', JSON.stringify(session.toResult()) === beforeResult && JSON.stringify(session.getCoreEvents()) === beforeFacts && liveSessionHash(session) === beforeHash);
check('Sunum, mevcut gol/kart/değişiklik arşivinin şemasını ve içeriğini değiştirmez', JSON.stringify(compactMatchEvents(rawEvents)) === JSON.stringify(compactMatchEvents(shown)));
const quick = buildQuickMatchResult(historicalInput, home.id, away.id);
check('Hızlı maç aynı çekirdek sonucu ve skorla düzeltilmiş sunumu kullanır', JSON.stringify(quick.engine) === beforeResult && quick.hg === result.stats.hg && quick.ag === result.stats.ag && quick.events.find((event) => event.minute === 5 && event.anim?.outcome === 'miss')?.anim?.eventType === 'shot');
check('Hızlı sonuç ve canlı rapor aynı şut haritasını üretir', JSON.stringify(quick.shotsLog) === JSON.stringify(shotLogToDemo(result.shotsLog)));

// A real possession can produce multiple events at once (e.g. save, corner,
// restart). The feed must retain their order and the score must still come
// from confirmed core goals; this does not claim each event gets live audio.
const batchedSession = new MatchSession(historicalInput);
let batchOk = false;
while (!batchedSession.done && !batchOk) {
  const fresh = matchEventsToDemo(batchedSession.step());
  if (fresh.length < 2 || !fresh.slice(0, -1).some((event) => ['goal', 'var', 'save', 'card'].includes(event.kind))) continue;
  const rawBatch = matchEventsToDemo(batchedSession.getEvents()).slice(-fresh.length);
  const projected = projectShotPresentations(matchEventsToDemo(batchedSession.getEvents()), { coreEvents: batchedSession.getCoreEvents() });
  const shownBatch = projected.slice(-fresh.length);
  const goals = batchedSession.getCoreEvents().filter((event) => event.type === 'GOAL_CONFIRMED');
  const stats = batchedSession.getStats();
  batchOk = JSON.stringify(fresh) === JSON.stringify(rawBatch)
    && fresh.every((event, index) => shownBatch[index].kind === event.kind && shownBatch[index].minute === event.minute)
    && stats.hg === goals.filter((event) => event.side === 'home').length
    && stats.ag === goals.filter((event) => event.side === 'away').length;
}
check('Gerçek çok olaylı motor adımında akış sırası ve onaylı skor korunur', batchOk);

for (const file of ['tools/fixtures/legacy-live-tactics-v1.json', 'tools/fixtures/legacy-live-tactics-v2.json']) {
  try {
    const checkpoint = JSON.parse(readFileSync(file, 'utf8')) as LiveMatchCheckpoint;
    const clubId = checkpoint.input.userSide === 'away' ? checkpoint.fixture.awayId : checkpoint.fixture.homeId;
    const restored = restoreLiveCheckpoint(checkpoint, checkpoint.seasonNo, clubId, checkpoint.fixture.day);
    const raw = JSON.stringify(restored.getEvents());
    const hash = liveSessionHash(restored);
    projectShotPresentations(matchEventsToDemo(restored.getEvents()), { coreEvents: restored.getCoreEvents() });
    const reopened = restoreLiveCheckpoint(checkpoint, checkpoint.seasonNo, clubId, checkpoint.fixture.day);
    check(`${file.split('/').at(-1)} eski canlı kayıt ve olay hash değeri korunur`, hash === checkpoint.stateHash && liveSessionHash(restored) === hash && liveSessionHash(reopened) === hash && JSON.stringify(restored.getEvents()) === raw);
  } catch (error) {
    check(`${file.split('/').at(-1)} eski canlı kayıt açılır`, false, error instanceof Error ? error.message : String(error));
  }
}

console.log(`\nMAÇ SUNUMU AŞAMA 1: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
