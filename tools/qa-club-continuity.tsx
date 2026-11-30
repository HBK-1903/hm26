// Real provider and IndexedDB: club-owned development, dismissal and season transitions.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { readSave, parseImportFile, SAVE_VERSION, type SaveBlob } from '../src/store/persist';
import { balanceM, facilityProjectQuote, matchdayGate, stadiumStatus } from '../src/data/clubDevelopment';
import { clubById } from '../src/data/clubs';
import { MatchSession } from '../src/engine/session';
import { buildEngineInput, matchEngineToDemo, matchEventsToDemo } from '../src/engine/adapter';
import { makeLiveCheckpoint, restoreLiveCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';
import type { Career, DemoFixture } from '../src/types';

const career: Career = {
  slot: 3, manager: { name: 'Kulüp Sürekliliği', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 },
  clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null },
};
const oldClub = clubById(career.clubId), other = clubById('manisa_spil');
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>;
const Capture = () => { game = useGame(); return null; };
let key = 0, passed = 0;
const failures: string[] = [];
const check = (label: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(label); console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
type Snapshot = SaveBlob & Record<string, any>;
const mount = async (snapshot?: Snapshot) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><Capture /></GameProvider>)); };
const snap = () => game.snapshotForBackup() as Snapshot;
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error('IndexedDB kaydı başarısız'); return (await readSave(career.slot))!.blob as Snapshot; };
const importBlob = (blob: Snapshot) => parseImportFile(JSON.stringify({ format: 'hm26-save', version: SAVE_VERSION, exportedAt: 1, blob })).blob as Snapshot;

try {
  await mount();
  const baseline = clone(snap());
  const legacy = clone(baseline);
  delete legacy.career.clubDevelopments; delete legacy.career.jobCooldownDays;
  await mount(importBlob(legacy));
  check('Yeni alanları olmayan eski kayıt özgün stadyum kapasitesini ve kayıt sürümünü korur', game.myClub.capacity === oldClub.capacity && game.career.clubDevelopments === undefined && snap().version === SAVE_VERSION);
  const corrupt = clone(baseline); corrupt.career.clubDevelopments = { [oldClub.id]: { stadiumUpgrades: 'three' } };
  let rejected = false; try { importBlob(corrupt); } catch { rejected = true; }
  const corruptProject = clone(baseline); corruptProject.career.clubDevelopments = { [oldClub.id]: { activeProject: { kind: 'stadium', daysLeft: 'soon', fromTo: 'x' } } };
  let rejectedProject = false; try { importBlob(corruptProject); } catch { rejectedProject = true; }
  check('Bozuk yeni stadyum ve proje alanları yedek içe aktarımında reddedilir', rejected && rejectedProject);

  const start = clone(baseline); start.budget = { tb: 100.123, wbExtra: 0.35 };
  await mount(start);
  const quote = facilityProjectQuote(oldClub, oldClub.facilities, undefined, 'stadium')!;
  let first!: ReturnType<typeof game.startFacilityProject>, second!: ReturnType<typeof game.startFacilityProject>;
  await act(async () => { first = game.startFacilityProject('stadium'); second = game.startFacilityProject('stadium'); });
  check('Stadyum projesinde maliyet ve proje tek işlem; çift tıklama ikinci kez ödemez', first.ok && !second.ok && game.budget.tb === balanceM(100.123 - quote.costM) && game.career.pending.activeProject?.daysLeft === quote.days);
  check('Projede önceden kaydedilen maaş payı ve ₺0,001M bütçe hassasiyeti korunur', game.budget.wbExtra === 0.35 && game.budget.tb === 96.973);
  const pending = await save(); await mount(pending);
  check('Proje, bütçe ve maaş payı IndexedDB üzerinden yeniden açılır', game.career.pending.activeProject?.kind === 'stadium' && game.career.pending.activeProject.daysLeft === quote.days && game.budget.tb === 96.973 && game.budget.wbExtra === 0.35);

  // Shorten the isolated test fixture; completion still uses the real day engine.
  const finalDay = clone(snap()); finalDay.career.pending.activeProject.daysLeft = 1;
  await mount(finalDay);
  let advanced!: ReturnType<typeof game.advanceDay>;
  await act(async () => { advanced = game.advanceDay(); });
  const upgraded = stadiumStatus(oldClub, game.career.clubDevelopments?.[oldClub.id]);
  check('Gün ilerletme stadyumu tamamlayıp kalıcı kapasiteyi artırır', !advanced.blocked && !game.career.pending.activeProject && upgraded.upgrades === 1 && game.myClub.capacity === stadiumStatus(oldClub).nextCapacity);
  const upgradedSave = await save(); await mount(upgradedSave);
  check('Tamamlanan stadyum ve bütçe kayıt/yükleme sonrasında korunur', game.myClub.capacity === upgraded.capacity && game.career.clubDevelopments?.[oldClub.id]?.stadiumUpgrades === 1 && game.budget.wbExtra === 0.35);

  const home = clone(snap()); const homeFixture = home.friendlies.find((f: DemoFixture) => f.homeId === oldClub.id)!;
  home.career.day = homeFixture.day; home.career.week = Math.ceil(homeFixture.day / 7); home.day = homeFixture.day;
  await mount(home);
  const beforeGate = game.budget.tb, gate = matchdayGate(game.myClub.capacity);
  await act(async () => { game.playLeagueMatch(homeFixture); game.playLeagueMatch(homeFixture); });
  const receipt = game.career.clubDevelopments?.[oldClub.id]?.gateReceipts;
  check('Gerçek hızlı ev maçı yeni kapasiteden bir kez model gelir üretir', game.budget.tb === balanceM(beforeGate + gate.incomeM) && receipt?.matches === 1 && receipt.amountM === gate.incomeM && game.inbox.filter((m) => m.title === 'Maç günü bilet geliri').length === 1, `kapasite=${upgraded.capacity}, gelir=${gate.incomeM}`);
  const afterHome = await save(); await mount(afterHome);
  await act(async () => { game.playLeagueMatch(homeFixture); });
  check('Kaydı açıp aynı maçı tekrarlamak ikinci bilet geliri yazmaz', game.budget.tb === balanceM(beforeGate + gate.incomeM) && game.career.clubDevelopments?.[oldClub.id]?.gateReceipts?.matches === 1);

  await mount(home);
  const liveAway = clubById(homeFixture.awayId);
  const liveSession = new MatchSession(buildEngineInput({ homeClub: oldClub, awayClub: liveAway, homeSquad: game.mySquad, awaySquad: game.squads[liveAway.id], homeTactic: game.tactics[0], seed: 48123, settings: game.career.settings, userSide: 'home', challengeClubId: oldClub.id }));
  const liveRaw = liveSession.finishNow();
  const liveResult = { ...matchEngineToDemo(liveRaw), homeId: oldClub.id, awayId: liveAway.id };
  const view: LiveMatchViewState = { events: matchEventsToDemo(liveRaw.events), speed: 'x2', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: true, crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [], phase: 'report', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
  const cp = makeLiveCheckpoint(liveSession, homeFixture, game.seasonNo, 0, view);
  let checkpointSaved = false;
  await act(async () => { checkpointSaved = await game.saveLiveCheckpoint(cp); });
  check('Yeni kuralın son düdük checkpointi doğrulanır, gelir sonuç işlenmeden yazılmaz', checkpointSaved && restoreLiveCheckpoint(cp, 1, oldClub.id, homeFixture.day).done && game.budget.tb === beforeGate);
  await act(async () => { game.playLeagueMatch(homeFixture, liveResult, 0, undefined, { managerCards: 0, managerSuspendedAtStart: false }); });
  const liveSave = await save(); await mount(liveSave);
  await act(async () => { game.playLeagueMatch(homeFixture, liveResult, 0, undefined, { managerCards: 0, managerSuspendedAtStart: false }); });
  check('Canlı maçın sonucu, checkpoint silinmesi ve tek bilet geliri birlikte kaydedilir', !game.liveMatchCheckpoint && game.budget.tb === balanceM(beforeGate + gate.incomeM) && game.career.clubDevelopments?.[oldClub.id]?.gateReceipts?.matches === 1);

  await mount(afterHome);
  const away = clone(snap()); const awayFixture = away.friendlies.find((f: DemoFixture) => f.awayId === oldClub.id)!;
  away.career.day = awayFixture.day; away.career.week = Math.ceil(awayFixture.day / 7); away.day = awayFixture.day;
  await mount(away); const beforeAway = game.budget.tb;
  await act(async () => { game.playLeagueMatch(awayFixture); });
  check('Deplasman maçında ev sahibi geliri kullanıcıya yazılmaz', game.budget.tb === beforeAway && game.career.clubDevelopments?.[oldClub.id]?.gateReceipts?.matches === 1);

  const neutral = clone(upgradedSave); neutral.career.day = 300; neutral.day = 300;
  const neutralFixture: DemoFixture = { homeId: oldClub.id, awayId: other.id, round: 0, day: 300, played: false, comp: 'kupa-ko', koRound: 'Final' };
  neutral.cup.rounds = [{ name: 'Final', day: 300, played: false, ties: [{ id: 'final', homeId: oldClub.id, awayId: other.id }] }];
  await mount(neutral); const beforeNeutral = game.budget.tb;
  await act(async () => { game.playLeagueMatch(neutralFixture); });
  check('Tarafsız Miras Kupası finalinde ev stadyumu gişesi yazılmaz', game.budget.tb === beforeNeutral && !game.career.clubDevelopments?.[oldClub.id]?.gateReceipts);

  const dismissal = clone(baseline);
  const dismissFixture: DemoFixture = dismissal.fixtures.find((fixture: DemoFixture) => fixture.comp === 'lig' && (fixture.homeId === oldClub.id || fixture.awayId === oldClub.id));
  dismissal.career.day = dismissFixture.day; dismissal.day = dismissFixture.day;
  dismissal.career.ultimatum = { left: 1, need: 4, got: 0, startDay: dismissFixture.day - 1 };
  await mount(dismissal); await act(async () => { game.playLeagueMatch(dismissFixture); });
  check('Gerçek maç sonrası karşılanmayan ültimatom işsizliğe ve geçerli tekliflere geçer', !!game.career.jobSearch && game.career.jobSearch.firedFrom === oldClub.id && game.career.jobSearch.offers.length > 0 && !game.career.jobSearch.offers.includes(oldClub.id));

  const unemployed = clone(upgradedSave);
  unemployed.career.day = 20; unemployed.day = 20;
  unemployed.career.pending.activeProject = { kind: 'stadium', daysLeft: 2, fromTo: 'Stadyum 3→4' };
  unemployed.career.jobSearch = { sinceDay: 20, offers: [other.id], firedFrom: oldClub.id, firedFromLeague: 'gecit', reason: 'Test' };
  unemployed.career.pendingCultureIssue = { id: 'issue-20', kind: 'community', day: 20, headline: 'Bekleyen karar', body: 'Test' };
  unemployed.inbox.unshift({ id: 'issue-20', kind: 'yonetim', title: 'Bekleyen karar', body: 'Test', day: 20, read: false });
  unemployed.tactics[0].customLineup = Array(11).fill('old-player'); unemployed.tactics[0].setPieces.captain = 'old-player';
  unemployed.promises = { 'old-player': { start: 1, window: 10, share: 0.5 } };
  unemployed.incomingOffers = [{ id: 'old-offer', state: 'open', expiresDay: 200 }];
  await mount(unemployed); const frozenBudget = game.budget.tb;
  let blockedProject!: ReturnType<typeof game.startFacilityProject>, blockedTransfer!: ReturnType<typeof game.buyPlayer>, invalidOffer!: ReturnType<typeof game.acceptJob>;
  await act(async () => { blockedProject = game.startFacilityProject('training'); blockedTransfer = game.buyPlayer(game.squads[other.id][0], 0, 10); game.setBudget((b) => ({ ...b, tb: 999 })); invalidOffer = game.acceptJob('not-an-offer'); });
  check('İşsizken yatırım, transfer, bütçe değişimi ve geçersiz teklif engellenir', !blockedProject.ok && !blockedTransfer.ok && !invalidOffer.ok && game.budget.tb === frozenBudget);
  let accepted!: ReturnType<typeof game.acceptJob>, repeated!: ReturnType<typeof game.acceptJob>;
  await act(async () => { accepted = game.acceptJob(other.id); repeated = game.acceptJob(other.id); });
  const oldSaved = game.career.clubDevelopments?.[oldClub.id];
  check('İş teklifi eski bütçe, tesis, stadyum ve projeyi kendi kulübünde bırakır', accepted.ok && !repeated.ok && oldSaved?.budget?.tb === frozenBudget && oldSaved?.budget?.wbExtra === 0.35 && oldSaved?.activeProject?.daysLeft === 2 && oldSaved?.stadiumUpgrades === 1);
  check('Yeni kulüp başlangıç bütçesini ve tesisini alır; eski kadro yükümlülükleri temizlenir', game.career.clubId === other.id && game.budget.tb === other.transferBudget && game.budget.wbExtra === undefined && JSON.stringify(game.career.clubFacilities) === JSON.stringify(other.facilities) && !game.tactics[0].customLineup && !game.tactics[0].setPieces.captain && Object.keys(game.promises ?? {}).length === 0 && game.incomingOffers[0].state === 'expired');
  check('Kulüp kararı eski kulüpte saklanır, eski kritik mesaj artık okunmamış görünmez', oldSaved?.pendingCultureIssue?.id === 'issue-20' && !game.career.pendingCultureIssue && game.inbox.find((m) => m.id === 'issue-20')?.read === true);
  check('Yeni görev ve 30 günlük bekleme gerçek iletiyle kaydedilir', game.career.jobCooldownDays === 30 && game.inbox.some((m) => m.id === `job-v1:1:20:${other.id}`));
  const movedSave = await save(); await mount(movedSave);
  check('Kulüp değişimi ve eski varlıklar kayıt/yükleme sonrasında korunur', game.career.clubId === other.id && game.career.clubDevelopments?.[oldClub.id]?.budget?.tb === frozenBudget && game.career.jobCooldownDays === 30);
  await act(async () => { game.advanceDay(); });
  await act(async () => { game.advanceDay(); });
  check('Eski kulübün projesi arka planda tamamlanır ve bekleme günleri ilerler', game.career.clubDevelopments?.[oldClub.id]?.activeProject === null && game.career.clubDevelopments?.[oldClub.id]?.stadiumUpgrades === 2 && game.career.jobCooldownDays === 28);
  const returning = clone(snap()); returning.career.jobSearch = { sinceDay: returning.career.day, offers: [oldClub.id], firedFrom: other.id, firedFromLeague: 'gecit', reason: 'Test dönüşü' };
  await mount(returning);
  await act(async () => { accepted = game.acceptJob(oldClub.id); });
  check('Eski kulübe dönüş son kayıtlı bütçeyi, maaş payını, kültürü ve güncel stadyumu geri getirir', accepted.ok && game.budget.tb === frozenBudget && game.budget.wbExtra === 0.35 && game.career.pendingCultureIssue?.id === 'issue-20' && game.myClub.capacity === stadiumStatus(oldClub, { stadiumUpgrades: 2 }).capacity);
  const returnedSave = await save(); await mount(returnedSave);
  check('Dönüşte restore edilen varlıklar kalıcıdır', game.career.clubId === oldClub.id && game.budget.tb === frozenBudget && game.myClub.capacity === stadiumStatus(oldClub, { stadiumUpgrades: 2 }).capacity);

  const month = clone(unemployed); month.career.day = 29; month.day = 29; month.career.pending.activeProject = null;
  await mount(month); const beforeMonth = game.budget.tb;
  await act(async () => { advanced = game.advanceDay(); });
  check('İşsizken 30. günde eski kulübe aylık finans veya karar uygulanmaz', !advanced.blocked && game.budget.tb === beforeMonth && !game.inbox.some((m) => m.id === 'fin-30'));
  const today = clone(unemployed); const todayFixture: DemoFixture = today.fixtures.find((f: DemoFixture) => f.homeId === oldClub.id || f.awayId === oldClub.id);
  today.career.day = todayFixture.day; today.day = todayFixture.day; today.career.pending.activeProject = null;
  await mount(today); const reportsBefore = game.matchReports?.length ?? 0;
  await act(async () => { advanced = game.advanceDay(); });
  const fixtureAfter = game.fixtures.find((f) => f.day === todayFixture.day && f.homeId === todayFixture.homeId && f.awayId === todayFixture.awayId);
  check('Kovulma gününde bekleyen maç AI tarafından oynanır, kullanıcı arşivine yazılmaz', !advanced.blocked && fixtureAfter?.played && (game.matchReports?.length ?? 0) === reportsBefore);

  const end = clone(unemployed); end.career.day = 300; end.day = 300; end.career.pending.activeProject = null; end.career.jobCooldownDays = 2;
  end.fixtures = end.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  end.cup.champion = oldClub.id;
  end.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: oldClub.id, awayId: other.id, hg: 1, ag: 0, winner: oldClub.id }] }];
  end.international.cups = end.international.cups.map((cup: any) => ({ ...cup, champion: oldClub.id }));
  end.table.gecit = end.table.gecit.map((row: any) => ({ ...row, p: 22, pts: row.clubId === oldClub.id ? 60 : 10, gf: row.clubId === oldClub.id ? 40 : 5, ga: 5 })).sort((a: any, b: any) => b.pts - a.pts);
  end.career.trophyCabinet = [{ season: '2025–26', type: 'lig', title: 'Önceki gerçek kayıt' }];
  await mount(end); const previousHistory = game.seasonHistory.length, previousTrophies = clone(game.career.trophyCabinet), beforeSeasonBudget = game.budget.tb;
  await act(async () => { advanced = game.advanceDay(); });
  check('İşsizken sezon kapanışı dünyayı ilerletir; eski kulübün başarısı/ödülü kullanıcıya yazılmaz', !advanced.blocked && game.seasonNo === 2 && game.career.day === 1 && game.budget.tb === beforeSeasonBudget && game.seasonHistory.length === previousHistory && JSON.stringify(game.career.trophyCabinet) === JSON.stringify(previousTrophies) && game.seasonFinale === null);
  check('İşsiz sezon geçişinde 30 günlük sayaç korunur ve teklifler güncel liglere göre yenilenir', game.career.jobCooldownDays === 1 && !!game.career.jobSearch?.offers.length && game.career.jobSearch.offers.every((id) => game.leagueOf[id] !== undefined));
  const seasonSave = await save(); await mount(seasonSave);
  await act(async () => { advanced = game.advanceDay(); });
  check('Sezon sıfırlanınca kalan bekleme günü kayıttan devam eder', !advanced.blocked && game.career.jobCooldownDays === 0);

  // Real user-managed league report, with other standings controlled to exercise
  // season closure without simulating a whole season in this fixture.
  const managed = clone(baseline); const leagueFixture = managed.fixtures.find((f: DemoFixture) => f.homeId === oldClub.id && f.comp === 'lig')!;
  managed.career.day = leagueFixture.day; managed.day = leagueFixture.day;
  await mount(managed); await act(async () => { game.playLeagueMatch(leagueFixture); });
  const champion = clone(snap()); champion.career.day = 300; champion.day = 300;
  champion.fixtures = champion.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  champion.cup.champion = other.id; champion.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: other.id, awayId: oldClub.id, hg: 1, ag: 0, winner: other.id }] }];
  champion.international.cups = champion.international.cups.map((cup: any) => ({ ...cup, champion: other.id }));
  champion.table.gecit = champion.table.gecit.map((row: any) => ({ ...row, p: 22, pts: row.clubId === oldClub.id ? 60 : 10, gf: row.clubId === oldClub.id ? 40 : 5, ga: 5 })).sort((a: any, b: any) => b.pts - a.pts);
  await mount(champion); await act(async () => { advanced = game.advanceDay(); });
  check('Görevdeyken gerçek arşiv maçıyla lig birinciliği kupa dolabına yazılır', !advanced.blocked && game.seasonNo === 2 && game.career.trophyCabinet?.some((trophy) => trophy.type === 'lig' && trophy.season === '2026–27'));
  const championSave = await save(); await mount(championSave);
  check('Sezon başarısı yeniden açıldığında da dolaptadır', !!game.career.trophyCabinet?.some((trophy) => trophy.type === 'lig' && trophy.season === '2026–27'));
} catch (error) {
  failures.push('Beklenmeyen test hatası'); console.error(error);
} finally { await act(async () => root.unmount()); }
console.log(`\nCLUB-CONTINUITY: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
