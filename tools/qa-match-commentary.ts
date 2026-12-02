// Focused, deterministic written-commentary tests. Synthetic rows exercise
// specific score transitions; real sessions and old checkpoints exercise replay.
import { readFileSync } from 'node:fs';
import { CLUBS } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { matchEventsToDemo } from '../src/engine/adapter';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import { liveSessionHash, restoreLiveCheckpoint, type LiveMatchCheckpoint } from '../src/engine/liveCheckpoint';
import { pitchCueForEvent } from '../src/engine/liveBroadcast';
import { liveReactionForEvent, writtenTouchlineReaction } from '../src/engine/liveReaction';
import { projectNarratedMatchEvents } from '../src/engine/matchCommentary';
import { compactMatchEvents } from '../src/engine/matchEvents';
import { isConfirmedGoal } from '../src/engine/matchPresentation';
import { buildQuickMatchResult } from '../src/engine/quickMatchResult';
import { MatchSession } from '../src/engine/session';
import { projectShotPresentations } from '../src/engine/shotPresentation';
import type { CoreMatchEvent, ShotOutcome, ShotType } from '../src/engine/core/types';
import type { DemoMatchEvent } from '../src/store/game';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const names: Record<string, string> = { p1: 'Ali Aksoy', p2: 'Deniz Kaya', p3: 'Can Yılmaz', p4: 'Efe Demir', g1: 'Mert Kaleci' };
const playerName = (id: string) => names[id];
const facts: CoreMatchEvent[] = [{ type: 'KICK_OFF', id: 'ko', second: 0, minute: 0, side: 'home' }];
const rows: DemoMatchEvent[] = [];
let seq = 0;
function shot(minute: number, side: 'home' | 'away', scorer: string, outcome: ShotOutcome, type: ShotType = 'open_play', assister?: string) {
  const shotId = `s${++seq}`, second = minute * 60;
  facts.push({ type: 'SHOT', id: `${shotId}-shot`, shotId, second, minute, side, shooterId: scorer, ...(assister ? { assisterId: assister } : {}),
    shotType: type, zone: 'C-A', xg: .1, pGoal: .1, pSave: .4, pBlocked: 0, pOffTarget: .48, pWoodwork: .02 });
  facts.push({ type: 'SHOT_RESOLVED', id: `${shotId}-end`, shotId, second, minute, outcome, ...(outcome === 'save' ? { goalkeeperId: 'g1' } : {}) });
  return shotId;
}
function goal(minute: number, side: 'home' | 'away', scorer: string, type: ShotType = 'open_play', assister?: string) {
  const shotId = shot(minute, side, scorer, 'goal', type, assister);
  facts.push({ type: 'GOAL_CONFIRMED', id: `${shotId}-goal`, shotId, minute, second: minute * 60, side, scorerId: scorer, ...(assister ? { assisterId: assister } : {}) });
  rows.push({ minute, side, kind: 'goal', text: 'Gol', scorerId: scorer, ...(assister ? { assisterId: assister } : {}),
    ...(type === 'open_play' ? { path: ['C-M', 'C-A'], anim: { eventType: 'shot' as const, outcome: 'goal', actors: [scorer], attackingTeamId: side, path: ['C-M', 'C-A'] } } : {}) });
}
goal(10, 'home', 'p1', 'open_play', 'p2');                              // 1-0
shot(12, 'home', 'p1', 'save');
rows.push({ minute: 12, side: 'home', kind: 'save', text: 'gerçek dışı köşe ve parmak', path: ['C-A'], anim: { eventType: 'shot', outcome: 'save', actors: ['p1'], attackingTeamId: 'home', path: ['C-A'] } });
shot(13, 'away', 'p3', 'off_target');
rows.push({ minute: 13, side: 'away', kind: 'chance', text: 'gerçek dışı direk', path: ['C-A'], anim: { eventType: 'woodwork', outcome: 'miss', actors: ['p3'], attackingTeamId: 'away', path: ['C-A'] }, visualEvent: 'woodwork' });
shot(14, 'home', 'p2', 'woodwork');
rows.push({ minute: 14, side: 'home', kind: 'chance', text: 'gerçek dışı üstten dışarı', path: ['C-A'], anim: { eventType: 'shot', outcome: 'miss', actors: ['p2'], attackingTeamId: 'home', path: ['C-A'] } });
facts.push({ type: 'PRESS_RECOVERY', id: 'press', minute: 15, second: 900, side: 'home', playerId: 'p1', dispossessedId: 'p3', zone: 'C-M' });
rows.push({ minute: 15, side: 'home', kind: 'info', playerId: 'p1', text: 'Ali Aksoy, Can Yılmaz karşısında presle topu kazandı.', path: ['C-M'], anim: { eventType: 'routine', actors: ['p1'], attackingTeamId: 'home', path: ['C-M'] } });
facts.push({ type: 'BACKPASS_COMPLETED', id: 'back', minute: 16, second: 960, side: 'home', passerId: 'p1', receiverId: 'p2', fromZone: 'C-M', toZone: 'C-D' });
rows.push({ minute: 16, side: 'home', kind: 'info', playerId: 'p1', text: 'Ali Aksoy geriye oynadı; Deniz Kaya ile oyun yeniden kuruluyor.', path: ['C-M', 'C-D'], anim: { eventType: 'routine', actors: ['p1', 'p2'], attackingTeamId: 'home', path: ['C-M', 'C-D'] } });
facts.push({ type: 'YELLOW_CARD', id: 'yellow', minute: 17, second: 1020, side: 'home', playerId: 'p1' });
rows.push({ minute: 17, side: 'home', kind: 'card', playerId: 'p1', text: 'Sarı kart: Ali Aksoy.', anim: { eventType: 'card', outcome: 'yellow' } });
facts.push({ type: 'SUBSTITUTION', id: 'sub', minute: 18, second: 1080, side: 'away', playerOutId: 'p3', playerInId: 'p4' });
rows.push({ minute: 18, side: 'away', kind: 'sub', text: 'Değişiklik: Can Yılmaz ≠ Efe Demir oyunda.' });
rows.push({ minute: 19, side: 'home', kind: 'injury', playerId: 'p2', text: 'Sakatlık: Deniz Kaya oyuna devam edemiyor (hafif).', anim: { eventType: 'injury', actors: ['p2'], outcome: 'hafif' } });
goal(20, 'away', 'p3');                                                   // 1-1
goal(30, 'home', 'p1', 'penalty');                                        // 2-1
goal(40, 'home', 'p1', 'corner', 'p2');                                  // 3-1, third
facts.push({ type: 'HALF_TIME', id: 'half', minute: 45, second: 2700 });
rows.push({ minute: 45, kind: 'half', text: 'İlk yarı sona erdi.' });
goal(80, 'away', 'p3');                                                   // 3-2
goal(87, 'away', 'p4', 'free_kick');                                      // 3-3
goal(90, 'away', 'p3');                                                   // 3-4
const disallowedId = shot(92, 'home', 'p1', 'goal');
facts.push({ type: 'VAR_DECISION', id: 'var', minute: 92, second: 5520, side: 'home', shotId: disallowedId, decision: 'overturned' });
facts.push({ type: 'GOAL_DISALLOWED', id: 'no-goal', minute: 92, second: 5520, side: 'home', shotId: disallowedId, reason: 'offside' });
rows.push({ minute: 92, side: 'home', kind: 'var', text: 'VAR kararı: gol iptal (ofsayt).' });
facts.push({ type: 'FULL_TIME', id: 'full', minute: 94, second: 5640 });
rows.push({ minute: 94, kind: 'half', text: 'Maç sona erdi.' });
const evidence = { coreEvents: facts, playerName, seed: 1001 };
const before = JSON.stringify({ facts, rows });
const projected = projectNarratedMatchEvents(rows, evidence);
const at = (minute: number) => projected.find((event) => event.minute === minute)!;
check('Gol, asist ve gerçek skor akışı doğru: ilk gol, beraberlik, öne geçme ve fark',
  /Ali Aksoy/.test(at(10).text) && /Asist: Deniz Kaya/.test(at(10).text) && /ilk|kilid|perde/i.test(at(10).text)
  && /eşit|beraber|denge|fark/i.test(at(20).text) && /öne|önde|üstünlük/i.test(at(30).text)
  && /fark|üstün|önde/i.test(at(40).text));
check('Penaltı, korner, frikik ve üçüncü gol yalnız gerçek tür/oyuncuyla anlatılıyor',
  /penalt|beyaz nokta/i.test(at(30).text) && /korner/i.test(at(40).text)
  && /Ali Aksoy bu maçtaki üçüncü golünü attı/.test(at(40).text) && /serbest vuruş/i.test(at(87).text));
check('Son bölümde fark azaltma, beraberlik ve öne geçme farklı duruma dayanıyor',
  /fark|yaklaş/i.test(at(80).text) && /eşit|beraber|denge/i.test(at(87).text) && /öne|üstünlük|denge/i.test(at(90).text));
check('Devre skoru 3-1, son skor 3-4; gelecek gol devreye sızmaz', at(45).text.includes('3-1') && !at(45).text.includes('3-4')
  && at(94).text.includes('3-4') && /deplasman/i.test(at(94).text));
check('Kurtarış, dışarı ve direk yalnız eşleşen gerçek sonuçla anlatılıyor', /Mert Kaleci/.test(at(12).text) && !/parmak|köşe/i.test(at(12).text)
  && /kaleyi bulmadı/.test(at(13).text) && !/direk/i.test(at(13).text)
  && /direğe çarptı/.test(at(14).text) && at(14).visualEvent === 'woodwork');
check('Gerçek pres ve geri pas iki oyuncu ve kayıtlı rotayla eşleşiyor', /Ali Aksoy/.test(at(15).text) && /Can Yılmaz/.test(at(15).text)
  && /Ali Aksoy/.test(at(16).text) && /Deniz Kaya/.test(at(16).text)
  && pitchCueForEvent(at(15), 1, false, facts, 900).signal === 'press' && pitchCueForEvent(at(16), 2, false, facts, 960).signal === 'backpass');
check('Sakatlık kesin maç sonu veya dönüş kararı uydurmuyor', /sakat/i.test(at(19).text) && !/maçtan çıkıyor|maçın geri kalan|geri dönmeyecek/i.test(at(19).text));
check('İptal edilen gol skor veya kutlama üretmiyor', !isConfirmedGoal(at(92)) && liveReactionForEvent(at(92), 'home', 'home', 'away') === null
  && !/GOL!/.test(at(92).text) && !!writtenTouchlineReaction(at(92), 'home', 'home', 'away', 1));
check('Olay türü, sırası, aktör kimliği ve ham kaynaklar değişmiyor', JSON.stringify({ facts, rows }) === before
  && projected.every((event, index) => event.minute === rows[index].minute && event.kind === rows[index].kind && event.side === rows[index].side
    && event.playerId === rows[index].playerId && event.scorerId === rows[index].scorerId)
  && equal(compactMatchEvents(rows), compactMatchEvents(projected)));

const ambiguous = [...facts, { ...facts.find((fact) => fact.type === 'GOAL_CONFIRMED' && fact.minute === 10)!, id: 'duplicate-goal', shotId: 'other-shot' } as CoreMatchEvent];
const safeBase = projectShotPresentations(rows, { coreEvents: ambiguous, playerName });
check('Aynı oyuncu/takım/dakikada belirsiz gol varsa skor durumu tahmin edilmiyor',
  projectNarratedMatchEvents(rows, { coreEvents: ambiguous, playerName, seed: 1 })[0].text === safeBase[0].text);
const wrongAssist = rows.map((event, index) => index === 0 ? { ...event, assisterId: 'p3' } : event);
check('Sunumdaki asist çekirdek kaydıyla çelişiyorsa yeni anlatımda isim uydurulmaz',
  !projectNarratedMatchEvents(wrongAssist, evidence)[0].text.includes('Asist:'));
const incomplete = projectNarratedMatchEvents(rows, { coreEvents: facts.filter((fact) => fact.type !== 'KICK_OFF'), playerName, seed: 1 });
check('Başlangıç kaydı eksikse gol sırası ve devre skoru tahmin edilmiyor',
  incomplete[0].text === projectShotPresentations(rows, { coreEvents: facts, playerName })[0].text && incomplete.find((event) => event.minute === 45)?.text === 'İlk yarı sona erdi.');
const duplicateKickoff = [...facts, { type: 'KICK_OFF', id: 'extra-ko', second: 0, minute: 0, side: 'away' } as CoreMatchEvent];
const malformed = projectNarratedMatchEvents(rows, { coreEvents: duplicateKickoff, playerName, seed: 1 });
check('Birden çok başlangıç kaydında gol ve düdük skor bağlamı güvenli kalıyor',
  malformed[0].text === projectShotPresentations(rows, { coreEvents: duplicateKickoff, playerName })[0].text
  && malformed.find((event) => event.minute === 45)?.text === 'İlk yarı sona erdi.');
const queued: DemoMatchEvent = { minute: 18, side: 'away', kind: 'sub', text: 'Değişiklik sıraya alındı; motor uygun ilk durakta uygulayacak.' };
check('Sıraya alınan değişiklik uygulanmış gibi anlatılmıyor', projectNarratedMatchEvents([queued], evidence)[0].text === queued.text);
const press = rows.find((event) => event.minute === 15)!;
const back = rows.find((event) => event.minute === 16)!;
const duplicatePress = [...facts, { ...(facts.find((fact) => fact.type === 'PRESS_RECOVERY') as Extract<CoreMatchEvent, { type: 'PRESS_RECOVERY' }>), id: 'duplicate-press' }];
const mismatchedBack = { ...back, anim: { ...back.anim!, actors: ['p1', 'p3'] } };
check('Mükerrer pres veya farklı alıcılı geri pas başka olguya bağlanmıyor',
  projectNarratedMatchEvents([press], { coreEvents: duplicatePress, playerName })[0].text === press.text
  && projectNarratedMatchEvents([mismatchedBack], evidence)[0].text === back.text);
const cancelled: DemoMatchEvent = { ...rows[0], text: 'Gol iptal edildi.', anim: { ...rows[0].anim!, outcome: 'overturned' } };
check('Çelişkili iptal edilmiş gol kulübe kutlaması olarak sunulmaz', !isConfirmedGoal(cancelled)
  && writtenTouchlineReaction(cancelled, 'home', 'home', 'away', 1, { home: 1, away: 0 }) === null
  && !isConfirmedGoal(projectNarratedMatchEvents([cancelled], evidence)[0]));

const goals = new Set<string>(), saves = new Set<string>(), shots = new Set<string>(), halfLines = new Set<string>(), bench = new Set<string>();
let reactionCategories = true;
for (let seed = 0; seed < 120; seed++) {
  const output = projectNarratedMatchEvents(rows, { ...evidence, seed });
  goals.add(output.find((event) => event.minute === 10)!.text);
  saves.add(output.find((event) => event.minute === 12)!.text);
  shots.add(output.find((event) => event.minute === 13)!.text);
  halfLines.add(output.find((event) => event.minute === 45)!.text);
  const goalRow = output.find((event) => event.minute === 20)!;
  const equalLine = writtenTouchlineReaction(goalRow, 'away', 'home', 'away', seed, { home: 1, away: 1 });
  const aheadLine = writtenTouchlineReaction(goalRow, 'away', 'home', 'away', seed, { home: 0, away: 1 });
  const awaySave = writtenTouchlineReaction(output.find((event) => event.minute === 12), 'away', 'home', 'away', seed);
  const homeSave = writtenTouchlineReaction(output.find((event) => event.minute === 12), 'home', 'home', 'away', seed);
  if (equalLine) bench.add(equalLine);
  reactionCategories &&= !!equalLine && /beraber|eşit|skora/i.test(equalLine) && !!aheadLine && /önde|üstünlük|skor/i.test(aheadLine)
    && !!awaySave && !!homeSave && awaySave !== homeSave;
}
check('Gol, kurtarış, kaçan şut, devre ve kulübede birçok farklı cümle erişilebilir',
  goals.size >= 40 && saves.size >= 6 && shots.size >= 6 && halfLines.size >= 4 && bench.size >= 4,
  `gol=${goals.size}, kurtarış=${saves.size}, dışarı=${shots.size}, devre=${halfLines.size}, kulübe=${bench.size}`);
check('Kulübe eşitlik/üstünlük ve doğru kurtaran takım bağlamını ayırt ediyor', reactionCategories);

const [home, away] = CLUBS.filter((club) => club.league === 'zirve').slice(0, 2);
const base: MatchInput = { homeClub: home, awayClub: away, homeSquad: genSquad(home, 20261024), awaySquad: genSquad(away, 20261024),
  homeTactic: aiDefaultTactic(home, away), awayTactic: aiDefaultTactic(away, home), seed: 1001,
  goalPace: 'dengeli', randomness: 'normal', userSide: 'home' };
let replayStable = true, unchanged = true, quickMatches = true, steps = 0, checkedPrefixes = 0;
for (const seed of [1001, 1002, 1003, 1004]) {
  const input = { ...base, seed };
  const nameMap = new Map([...input.homeSquad, ...input.awaySquad].map((p) => [p.id, p.name]));
  const s = new MatchSession(input);
  let previous: DemoMatchEvent[] = [];
  while (!s.done) {
    s.step(); steps++;
    const current = projectNarratedMatchEvents(matchEventsToDemo(s.getEvents()), { coreEvents: s.getCoreEvents(), playerName: (id) => nameMap.get(id), seed });
    if (current.length !== previous.length) {
      checkedPrefixes++;
      replayStable &&= previous.every((event, index) => event.text === current[index]?.text);
      previous = current;
    }
  }
  const hash = liveSessionHash(s), result = JSON.stringify(s.toResult()), core = JSON.stringify(s.getCoreEvents());
  const reopened = MatchSession.restore(s.getSimulationInput(), s.getCommandLog(), s.getStepCount());
  const replayed = projectNarratedMatchEvents(matchEventsToDemo(reopened.getEvents()), { coreEvents: reopened.getCoreEvents(), playerName: (id) => nameMap.get(id), seed });
  const quick = buildQuickMatchResult(input, home.id, away.id);
  unchanged &&= liveSessionHash(s) === hash && JSON.stringify(s.toResult()) === result && JSON.stringify(s.getCoreEvents()) === core
    && liveSessionHash(reopened) === hash && equal(previous, replayed);
  quickMatches &&= equal(previous, quick.events) && quick.hg === s.getStats().hg && quick.ag === s.getStats().ag;
}
check('Dört gerçek maçta büyüyen akış eski cümleleri değiştirmiyor', replayStable, `${steps} motor adımı, ${checkedPrefixes} dolu önek`);
check('Gerçek tekrar motor hash, çekirdek ve yazılı olay sırasını değiştirmiyor', unchanged);
check('Hızlı maç ve aynı canlı motorun tam metni/skoru eşleşiyor', quickMatches);
for (const file of ['tools/fixtures/legacy-live-tactics-v1.json', 'tools/fixtures/legacy-live-tactics-v2.json']) {
  try {
    const cp = JSON.parse(readFileSync(file, 'utf8')) as LiveMatchCheckpoint;
    const clubId = cp.input.userSide === 'away' ? cp.fixture.awayId : cp.fixture.homeId;
    const s = restoreLiveCheckpoint(cp, cp.seasonNo, clubId, cp.fixture.day);
    const original = JSON.stringify(s.getEvents());
    const playerNames = new Map([...cp.input.homeSquad, ...cp.input.awaySquad].map((p) => [p.id, p.name]));
    projectNarratedMatchEvents(matchEventsToDemo(s.getEvents()), { coreEvents: s.getCoreEvents(), playerName: (id) => playerNames.get(id), seed: cp.input.seed });
    check(`${file.split('/').at(-1)} eski canlı kayıt ham olay/hash değerini korur`, liveSessionHash(s) === cp.stateHash && JSON.stringify(s.getEvents()) === original);
  } catch (error) { check(`${file} eski kayıt`, false, String(error)); }
}
console.log(`\nYAZILI MAÇ ANLATIMI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
