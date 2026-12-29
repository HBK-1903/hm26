// Focused, deterministic evidence tests for optional match-day illustrations.
import { clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { stadiumStatus } from '../src/data/clubDevelopment';
import { matchEventsToDemo } from '../src/engine/adapter';
import { broadcastScore } from '../src/engine/liveBroadcast';
import { liveSessionHash } from '../src/engine/liveCheckpoint';
import { finalWhistleMoment, momentForRevealedEvent, stadiumIdentity, wonSeasonTrophies, WEATHER_LABEL, type MomentEvidence } from '../src/engine/liveMoments';
import { MatchSession } from '../src/engine/session';
import { aiDefaultTactic, type MatchInput } from '../src/engine/engine';
import type { CoreMatchEvent, ShotOutcome, ShotType } from '../src/engine/core/types';
import type { DemoMatchEvent } from '../src/store/game';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const players = { home: [{ id: 'h1', name: 'Ali Aksoy' }, { id: 'h2', name: 'Can Kaya' }, { id: 'h3', name: 'Bora Demir' }, { id: 'hg', name: 'Ev Kaleci' }],
  away: [{ id: 'a1', name: 'Efe Yılmaz' }, { id: 'a2', name: 'Mert Aydın' }, { id: 'a3', name: 'Kaya Çınar' }, { id: 'ag', name: 'Dep Kaleci' }] };
const facts: CoreMatchEvent[] = [];
const events: DemoMatchEvent[] = [];
const evidence: MomentEvidence = { homeId: 'H', awayId: 'A', players, coreEvents: facts, events, visibleScore: { home: 1, away: 0 } };
const moment = (event: DemoMatchEvent, overrides: Partial<MomentEvidence> = {}) => momentForRevealedEvent(event, { ...evidence, ...overrides });
const addShot = (id: string, minute: number, side: 'home' | 'away', shooter: string, keeper: string | undefined, outcome: ShotOutcome, shotType: ShotType = 'open_play') => {
  facts.push({ type: 'SHOT', id: `${id}-shot`, shotId: id, second: minute * 60, minute, side, shooterId: shooter, shotType, zone: 'C-A',
    xg: .1, pGoal: .1, pSave: .4, pBlocked: 0, pOffTarget: .48, pWoodwork: .02, ...(keeper ? { goalkeeperId: keeper } : {}) });
  facts.push({ type: 'SHOT_RESOLVED', id: `${id}-resolved`, shotId: id, second: minute * 60, minute, outcome, ...(keeper && outcome === 'save' ? { goalkeeperId: keeper } : {}) });
};
const goal: DemoMatchEvent = { minute: 10, kind: 'goal', side: 'home', text: 'GOL!', scorerId: 'h1', anim: { eventType: 'shot', outcome: 'goal', attackingTeamId: 'H', actors: ['h1'], path: ['C-A'] } };
addShot('goal', 10, 'home', 'h1', 'ag', 'goal');
facts.push({ type: 'GOAL_CONFIRMED', id: 'goal-confirmed', shotId: 'goal', side: 'home', scorerId: 'h1', second: 600, minute: 10 });
events.push(goal);
const before = JSON.stringify({ facts, events, players, score: evidence.visibleScore });
const g = moment(goal);
check('Gerçek onaylı gol, doğru oyuncu/takım ve yalnız görünen skoru taşır', g?.kind === 'goal' && g.actor?.id === 'h1' && g.actor.name === 'Ali Aksoy' && equal(g.score, { home: 1, away: 0 }));
check('Projeksiyon ham kayıtları ve görünen skoru değiştirmez', before === JSON.stringify({ facts, events, players, score: evidence.visibleScore }));
check('VAR kanıtı olmayan iptal satırı, çelişkili çekirdek veya sıfır skor gol sahnesi olmaz',
  !moment({ ...goal, text: 'Gol iptal edildi.' }) && !moment({ ...goal, anim: { ...goal.anim!, outcome: 'overturned' } })
  && !moment(goal, { coreEvents: [...facts, { type: 'GOAL_DISALLOWED', id: 'no', shotId: 'goal', side: 'home', reason: 'offside', minute: 10, second: 600 }] })
  && !moment(goal, { visibleScore: { home: 0, away: 0 } }) && !moment(goal, { coreEvents: [] }));
const offsideRow: DemoMatchEvent = { minute: 10, kind: 'var', side: 'home', text: 'VAR incelemesi: ofsayt, gol iptal edildi.' };
const offsideFacts = [...facts.filter((f) => f.type !== 'GOAL_CONFIRMED'),
  { type: 'VAR_REVIEW_STARTED', id: 'off-review', side: 'home', shotId: 'goal', reason: 'offside', second: 600, minute: 10 },
  { type: 'VAR_DECISION', id: 'off-decision', side: 'home', shotId: 'goal', decision: 'overturned', second: 600, minute: 10 },
  { type: 'GOAL_DISALLOWED', id: 'off-disallowed', shotId: 'goal', side: 'home', reason: 'offside', minute: 10, second: 600 }] as CoreMatchEvent[];
const offside = moment(offsideRow, { coreEvents: offsideFacts, events: [offsideRow] }) as any;
check('Ofsayt iptali gol gibi sunulur ve gol sahnesi olarak kutlanmaz', offside?.kind === 'var' && offside.decision === 'overturned' && offside.reason === 'offside' && offside.score.home === 1 && offside.score.away === 0);
check('Ofsayt iptali yalnız VAR kaydı tek ise üretilir', (moment(offsideRow, { coreEvents: offsideFacts, events: [offsideRow, offsideRow] }) as any) === null);
const unknownGoal = moment({ ...goal, scorerId: undefined }, { events: [{ ...goal, scorerId: undefined }] });
check('Eksik oyuncu kimliği veya aynı gol satırının iki kopyası isim uydurmaz', unknownGoal?.kind === 'goal' && unknownGoal.actor === null
  && (moment(goal, { events: [goal, { ...goal }] }) as any)?.actor === null);
check('Oyuncu yanlış/iki kadroda ise kimlik gösterilmez', (moment(goal, { players: { ...players, away: [...players.away, players.home[0]] } }) as any)?.actor === null);

addShot('save1', 12, 'home', 'h1', 'ag', 'save');
const openSave: DemoMatchEvent = { minute: 12, kind: 'save', side: 'home', text: 'Kurtarıldı', path: ['C-M', 'C-A'],
  anim: { eventType: 'shot', outcome: 'save', attackingTeamId: 'H', actors: ['h1'], path: ['C-M', 'C-A'] } };
events.push(openSave);
const s = moment(openSave);
check('Açık oyunda kurtarış tarafı hücumcu değil rakip kaleci, isim çekirdek şutundan', s?.kind === 'save' && s.side === 'away' && s.actor?.id === 'ag');
check('Aynı açık oyun anahtarında ikinci sunum veya vuruş varsa kaleci tahmin edilmez',
  (moment(openSave, { events: [...events, { ...openSave }] }) as any)?.actor === null
  && (moment(openSave, { coreEvents: [...facts, { ...facts.find((f) => f.type === 'SHOT' && f.shotId === 'save1')!, id: 'duplicate', shotId: 'other' } as CoreMatchEvent] }) as any)?.actor === null);
check('Çelişkili güzergâh/sonuç veya gerçek kurtarış kaydı yoksa sahne yok',
  !moment({ ...openSave, path: ['L-M', 'L-A'] }) && !moment({ ...openSave, anim: { ...openSave.anim!, outcome: 'miss' } })
  && !moment(openSave, { coreEvents: facts.filter((f) => !(f.type === 'SHOT_RESOLVED' && f.shotId === 'save1')) }));
addShot('set-save', 15, 'away', 'a1', 'hg', 'save', 'penalty');
const setSave: DemoMatchEvent = { minute: 15, kind: 'save', side: 'home', playerId: 'hg', text: 'Ev Kaleci penaltıyı kurtardı.' };
events.push(setSave);
const ss = moment(setSave);
check('Duran top kurtarışında satırın tarafı zaten kaleci tarafıdır', ss?.kind === 'save' && ss.side === 'home' && ss.actor?.id === 'hg');
const inactive = facts.map((f) => f.type === 'SHOT' && f.shotId === 'set-save' ? { ...f, goalkeeperId: undefined, keeperOfRecordId: 'hg' }
  : f.type === 'SHOT_RESOLVED' && f.shotId === 'set-save' ? { ...f, goalkeeperId: undefined, keeperOfRecordId: 'hg' } : f) as CoreMatchEvent[];
check('Eski pasif istatistik kalecisi aktif kurtaran diye gösterilmez', (moment(setSave, { coreEvents: inactive }) as any)?.actor === null);
check('Duran top kaleci kimliği çelişirse başka oyuncu atanmaz', (moment({ ...setSave, playerId: 'h2' }, { events: [...events.slice(0, -1), { ...setSave, playerId: 'h2' }] }) as any)?.actor === null);

const sub1: DemoMatchEvent = { minute: 61, kind: 'sub', side: 'home', text: 'Değişiklik: Ali Aksoy ≠ Can Kaya oyunda. (1/5 · durak 1/3)' };
const sub2: DemoMatchEvent = { minute: 61, kind: 'sub', side: 'home', text: 'Teknik direktör kararı: Bora Demir ≠ Ev Kaleci oyunda (takım profili).' };
const subFacts: CoreMatchEvent[] = [
  { type: 'SUBSTITUTION', id: 'sub1', side: 'home', playerOutId: 'h1', playerInId: 'h2', minute: 61, second: 3660 },
  { type: 'SUBSTITUTION', id: 'sub2', side: 'home', playerOutId: 'h3', playerInId: 'hg', minute: 61, second: 3660 },
];
const subEvidence = { coreEvents: [...facts, ...subFacts], events: [...events, sub1, sub2] };
const sm1 = moment(sub1, subEvidence), sm2 = moment(sub2, subEvidence);
check('Aynı dakika iki değişiklik sıra tahmini olmadan metin ve çekirdek çiftiyle ayrı eşleşir',
  sm1?.kind === 'sub' && sm1.outgoing?.id === 'h1' && sm1.incoming?.id === 'h2'
  && sm2?.kind === 'sub' && sm2.outgoing?.id === 'h3' && sm2.incoming?.id === 'hg');
check('Sıraya alınan istek, iptal ve çekirdek kaydı olmayan eski satır sahne açmaz',
  !moment({ minute: 61, side: 'home', kind: 'sub', text: 'Değişiklik sıraya alındı; motor uygulayacak.' }, subEvidence)
  && !moment({ ...sub1, text: 'Değişiklik iptal edildi.' }, subEvidence) && !moment(sub1, { events: [sub1], coreEvents: facts }));
check('Eşit sayıda gerçek fakat adı çözülemeyen değişiklikte anonim sahne, fazladan satırda sahne yok',
  (moment({ ...sub1, text: 'Değişiklik: Bilinmeyen ≠ Oyuncu oyunda.' }, { ...subEvidence, events: [{ ...sub1, text: 'Değişiklik: Bilinmeyen ≠ Oyuncu oyunda.' }, sub2] }) as any)?.outgoing === null
  && !moment(sub1, { ...subEvidence, events: [sub1, sub2, { ...sub1 }] }));
const sameNamePlayers = { ...players, home: [...players.home, { id: 'h4', name: 'Ali Aksoy' }, { id: 'h5', name: 'Can Kaya' }] };
const sameNameFacts = [{ ...subFacts[0], id: 'sub3', playerOutId: 'h4', playerInId: 'h5' } as CoreMatchEvent, subFacts[0]];
check('Aynı adları taşıyan iki farklı çekirdek çifti kimlik olarak ayrıştırılmaz',
  (moment(sub1, { coreEvents: sameNameFacts, events: [sub1, { ...sub1 }], players: sameNamePlayers }) as any)?.incoming === null);

const final = (home: number, away: number, side: 'home' | 'away') => finalWhistleMoment({ home, away }, side);
check('Son düdük tepkisi gerçek skor ve kullanıcı tarafı için galibiyet/beraberlik/mağlubiyettir',
  (final(2, 1, 'home') as any)?.outcome === 'win' && (final(2, 1, 'away') as any)?.outcome === 'loss'
  && (final(1, 1, 'away') as any)?.outcome === 'draw' && !final(-1, 0, 'home'));
const season = { clubId: 'H', recordClubId: 'H', champion: true, championId: 'H', cupWon: true, cupWinnerId: 'H' };
check('Sadece doğrulanmış lig/kupa galibi için doğru bir veya iki kupa', equal(wonSeasonTrophies(season), ['Lig Şampiyonluğu', 'Miras Kupası'])
  && equal(wonSeasonTrophies({ ...season, champion: false }), ['Miras Kupası']) && equal(wonSeasonTrophies({ ...season, cupWon: false }), ['Lig Şampiyonluğu']));
check('Yükselme/kupa bayrağı tek başına veya çelişen şampiyon, kulüp ve kazanan kimliği kupa üretmez',
  equal(wonSeasonTrophies({ ...season, champion: false, cupWon: false }), [])
  && equal(wonSeasonTrophies({ ...season, championId: 'A', cupWinnerId: 'A' }), [])
  && equal(wonSeasonTrophies({ ...season, recordClubId: 'A' }), []));
const home = clubById('denizli_yesilova'), derbyRival = clubById('manisa_spil'), other = clubById('sakarya_vadi');
const basic = stadiumIdentity(home, other, undefined, false, 'acik');
const improved = stadiumIdentity(home, derbyRival, { stadiumUpgrades: 1 }, false, 'yagmur');
check('Stat kapasitesi, seviyesi ve tamamlanmış yükseltme gerçek kulüp verisinden; seyirci sayısı değil',
  basic.capacity === home.capacity && basic.upgrades === 0 && equal({ capacity: improved.capacity, level: improved.level, upgrades: improved.upgrades },
    { capacity: stadiumStatus(home, { stadiumUpgrades: 1 }).capacity, level: stadiumStatus(home, { stadiumUpgrades: 1 }).level, upgrades: 1 }));
check('Kayıtlı eşleşen derbi adı/rakipliği koreografi açar; normal rakip açmaz', improved.derby && improved.derbyName === home.derby && !basic.derby
  && stadiumIdentity(home, other, undefined, true, 'sicak').derby);
check('Motorun beş hava/zemin durumu ayrı ve gerçek etiketlerle eşlenir', equal(Object.keys(WEATHER_LABEL).sort(), ['acik', 'kotuZemin', 'rüzgar', 'sicak', 'yagmur'].sort())
  && WEATHER_LABEL.yagmur === 'Yağmur' && WEATHER_LABEL.sicak === 'Sıcak' && WEATHER_LABEL['rüzgar'] === 'Rüzgâr');

// Real complete sessions: every presentation projection is invoked without
// changing the match, then compared against an independent unobserved replay.
const counts = { goal: 0, save: 0, sub: 0, namedGoal: 0, namedSave: 0, namedSub: 0 };
let identical = true, factual = true;
for (let seed = 4100; seed < 4106; seed++) {
  const input: MatchInput = { homeClub: home, awayClub: derbyRival, homeSquad: genSquad(home, 20261024), awaySquad: genSquad(derbyRival, 20261024),
    homeTactic: aiDefaultTactic(home, derbyRival), seed, userSide: 'home', goalPace: 'dengeli', randomness: 'normal' };
  const session = new MatchSession(input), untouched = new MatchSession(input);
  const shown = matchEventsToDemo(session.getEvents());
  while (!session.done) {
    const batch = matchEventsToDemo(session.step());
    for (let index = 0; index < batch.length; index++) {
      const row = batch[index];
      shown.push(row);
      if (!['goal', 'save', 'sub'].includes(row.kind)) continue;
      const stats = session.getStats();
      const visibleScore = broadcastScore({ home: stats.hg, away: stats.ag }, batch.slice(index + 1));
      const hash = liveSessionHash(session);
      const projected = momentForRevealedEvent(row, { homeId: home.id, awayId: derbyRival.id, players: { home: input.homeSquad, away: input.awaySquad },
        coreEvents: session.getCoreEvents(), events: [...shown, ...batch.slice(index + 1)], visibleScore });
      identical &&= hash === liveSessionHash(session);
      if (!projected || !['goal', 'save', 'sub'].includes(projected.kind)) continue;
      counts[projected.kind as 'goal' | 'save' | 'sub']++;
      if (projected.kind === 'goal') { if (projected.actor) counts.namedGoal++; factual &&= !projected.actor || projected.actor.id === row.scorerId; }
      if (projected.kind === 'save') { if (projected.actor) counts.namedSave++; factual &&= !projected.actor || session.getCoreEvents().some((fact) => fact.type === 'SHOT_RESOLVED' && fact.outcome === 'save' && fact.goalkeeperId === projected.actor?.id && fact.minute === row.minute); }
      if (projected.kind === 'sub') { if (projected.outgoing && projected.incoming) counts.namedSub++; factual &&= !projected.outgoing || session.getCoreEvents().some((fact) => fact.type === 'SUBSTITUTION' && fact.side === projected.side && fact.minute === row.minute && fact.playerOutId === projected.outgoing?.id && fact.playerInId === projected.incoming?.id); }
    }
  }
  identical &&= equal(session.toResult(), untouched.finishNow());
}
check('Altı gerçek maçta gol, kurtarış ve değişiklik sahneleri gerçek aktörlerle üretildi', Object.values(counts).every((n) => n > 0) && factual, JSON.stringify(counts));
check('Tüm sahne projeksiyonları sonrası oturum hash ve bağımsız motor sonuçları değişmedi', identical);
console.log(`\nCANLI MAÇ SAHNELERİ: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;
