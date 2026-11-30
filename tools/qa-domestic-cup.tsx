// Provider-level domestic cup regression. Synthetic brackets are isolated test
// data; no user save or historical result is changed. A separate real playthrough
// exercises the generated calendar and actual quick-match results end to end.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { CompsScreen } from '../src/screens/Comps';
import { InboxScreen } from '../src/screens/Inbox';
import { deleteSave, readSave, parseImportFile, SAVE_VERSION, type SaveBlob } from '../src/store/persist';
import { CLUBS, clubById } from '../src/data/clubs';
import { buildCup, cupGroupTable, type CupRound } from '../src/data/calendar';
import { cupCancellationMessageId, hasConfirmedCupCancellation, readCupCancellation } from '../src/data/domesticCupRecovery';
import { buildInternationalSeason } from '../src/data/international';
import { balanceM } from '../src/data/clubDevelopment';
import { monthlyClubFinance } from '../src/data/clubEconomy';
import type { Career, DemoFixture } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Miras Kupa Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
type Snapshot = SaveBlob & Record<string, any>;
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const View = () => { game = useGame(); return null; };
const mount = async (snapshot?: Snapshot, revision?: number, showComps = false, showInbox = false) => {
  await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot} initialUpdatedAt={revision}><View />{showComps && <CompsScreen />}{showInbox && <InboxScreen go={() => {}} />}</GameProvider>));
};
const openCupTree = async () => {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === 'Eleme');
  if (!button) throw new Error('Kupa eleme sekmesi bulunamadı');
  await act(async () => { button.click(); });
};
const snapshot = () => clone(game.snapshotForBackup() as Snapshot);
const played = (f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 1, ag: f.ag ?? 0 });
const ids = [career.clubId, ...CLUBS.map((club) => club.id).filter((id) => id !== career.clubId)].slice(0, 16);
const completedRound = (name: string, day: number, clubs: string[]): CupRound => ({ name, day, played: true,
  ties: Array.from({ length: clubs.length / 2 }, (_, i) => ({ id: `${name}-${i}`, homeId: clubs[i * 2], awayId: clubs[i * 2 + 1], hg: 2, ag: 1, winner: clubs[i * 2] })) });
const r16 = completedRound('Son 16', 149, ids);
const qf = completedRound('Çeyrek Final', 223, r16.ties.map((tie) => tie.winner!));
const sf = completedRound('Yarı Final', 265, qf.ties.map((tie) => tie.winner!));
const finalClubs = sf.ties.map((tie) => tie.winner!);

try {
  await deleteSave(career.slot); await mount();
  const baseline = snapshot();
  const make = (day: number, allLeagueDone = false): Snapshot => {
    const s = clone(baseline);
    s.career.day = day; s.career.week = Math.ceil(day / 7); s.day = day;
    s.career.pendingCultureIssue = undefined;
    s.fixtures = s.fixtures.map((f: DemoFixture) => allLeagueDone || f.day <= day ? played(f) : f);
    s.friendlies = s.friendlies.map(played);
    s.cup.fixtures = s.cup.fixtures.map(played);
    s.cup.rounds = []; delete s.cup.champion;
    s.international.cups = s.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil', fixtures: cup.fixtures.map(played),
      rounds: [{ name: 'Final', day: 279, played: true, ties: [{ id: `${cup.id}-final`, homeId: 'manisa_spil', awayId: 'adana_seyhan', hg: 1, ag: 0, winner: 'manisa_spil' }] }] }));
    return s;
  };
  let day!: ReturnType<typeof game.advanceDay>;

  // All nine group winners and the seven best runners-up must occur once,
  // across independently generated group draws, with no club facing itself.
  for (const seed of [7, 12345, 12346, 777, 20261221]) {
    const s = make(72); s.career.seed = seed; s.cup = buildCup(seed); s.cup.fixtures = s.cup.fixtures.map(played);
    await mount(s); await act(async () => { day = game.advanceDay(); });
    const draw = game.cup.rounds[0];
    const winners = Object.keys(game.cup.groups).map((group) => cupGroupTable(game.cup, group)[0]);
    const runners = Object.keys(game.cup.groups).map((group) => cupGroupTable(game.cup, group)[1])
      .sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf).slice(0, 7);
    const qualified = [...winners, ...runners].map((row) => row.clubId);
    const drawn = draw?.ties.flatMap((tie) => [tie.homeId, tie.awayId]) ?? [];
    check(`Son 16: 9 lider + 7 ikinci, her kulüp bir kez (seed ${seed})`, !day.blocked && draw?.name === 'Son 16' && draw.day === 149
      && draw.ties.length === 8 && new Set(drawn).size === 16 && qualified.every((id) => drawn.includes(id))
      && draw.ties.every((tie) => tie.homeId !== tie.awayId), `katılan=${drawn.length}, tekil=${new Set(drawn).size}`);
  }

  const openRound = (round: CupRound): CupRound => ({ ...round, played: false,
    ties: round.ties.map(({ id, homeId, awayId }) => ({ id, homeId, awayId })) });
  const mixed = make(148); mixed.cup.rounds = [openRound(r16)];
  await mount(mixed); await act(async () => { day = game.advanceDay(); });
  const afterAi = clone(game.cup.rounds[0]);
  check('Karışık Son 16: AI maçları oynar, kullanıcı maçı bekler, şampiyon yok', !day.blocked && game.career.day === 149
    && !game.cup.champion && afterAi.ties.filter((tie) => !!tie.winner).length === 7
    && !afterAi.ties[0].winner && game.nextFixture?.comp === 'kupa-ko' && game.nextFixture.day === 149);
  const mixedFx = game.nextFixture;
  if (mixedFx?.comp === 'kupa-ko' && mixedFx.day === 149) {
    await act(async () => { game.playLeagueMatch(mixedFx); });
    const afterUser = clone(game.cup.rounds[0]);
    await act(async () => { day = game.advanceDay(); });
    check('Kullanıcı sonucu ardından AI sonuçları korunur ve çeyrek final oluşur', !day.blocked && afterUser.ties.every((tie) => !!tie.winner)
      && JSON.stringify(afterUser.ties.slice(1)) === JSON.stringify(afterAi.ties.slice(1)) && game.cup.rounds[1]?.name === 'Çeyrek Final'
      && !game.cup.champion && game.matchReports?.some((report) => report.comp === 'kupa-ko' && report.day === 149));
  } else check('Kullanıcı sonucu ardından AI sonuçları korunur ve çeyrek final oluşur', false, 'Kullanıcı maçı bulunamadı');

  const aiIds = CLUBS.map((club) => club.id).filter((id) => id !== career.clubId).slice(0, 16);
  const aiOnly = make(148); aiOnly.cup.rounds = [openRound(completedRound('Son 16', 149, aiIds))];
  await mount(aiOnly); await act(async () => { day = game.advanceDay(); });
  check('Yalnız AI Son 16: sekiz gerçek sonuçtan çeyrek final kurulur, şampiyon yok', !day.blocked && !game.cup.champion
    && game.cup.rounds[0].ties.every((tie) => !!tie.winner && tie.hg !== undefined && tie.ag !== undefined)
    && game.cup.rounds[1]?.name === 'Çeyrek Final' && game.cup.rounds[1].ties.length === 4);

  const stages: { input: CupRound[]; from: number; expected: string; scheduled: number; ties: number }[] = [
    { input: [r16], from: 149, expected: 'Çeyrek Final', scheduled: 223, ties: 4 },
    { input: [r16, qf], from: 223, expected: 'Yarı Final', scheduled: 265, ties: 2 },
    { input: [r16, qf, sf], from: 265, expected: 'Final', scheduled: 300, ties: 1 },
  ];
  let finalDraw: Snapshot | null = null;
  for (const stage of stages) {
    const s = make(stage.from); s.cup.rounds = clone(stage.input);
    const historical = JSON.stringify(s.cup.rounds);
    await mount(s); await act(async () => { day = game.advanceDay(); });
    const next = game.cup.rounds.at(-1);
    const actualPairs = next?.ties.flatMap((tie) => [tie.homeId, tie.awayId]) ?? [];
    const advancing = stage.input.at(-1)!.ties.map((tie) => tie.winner!);
    const success = !day.blocked && !game.cup.champion && game.cup.rounds.length === stage.input.length + 1
      && next?.name === stage.expected && next.day === stage.scheduled && next.ties.length === stage.ties
      && actualPairs.length === advancing.length && new Set(actualPairs).size === advancing.length && advancing.every((id) => actualPairs.includes(id))
      && next.ties.every((tie) => !tie.winner && tie.homeId !== tie.awayId)
      && JSON.stringify(game.cup.rounds.slice(0, stage.input.length)) === historical;
    check(`${stage.input.at(-1)!.name} tamamlanınca ${stage.expected} kurulur, eski sonuçlar ve takvim korunur`, success,
      `tur=${next?.name}, şampiyon=${game.cup.champion ?? 'yok'}`);
    if (stage.expected === 'Final' && success) finalDraw = snapshot();
  }
  if (finalDraw) {
    await mount(finalDraw);
    let saved = false; await act(async () => { saved = await game.saveNow(); });
    await act(async () => root.render(<></>));
    const record = await readSave(career.slot);
    if (!saved || !record) throw new Error('Kupa ara kaydı okunamadı');
    await mount(record.blob as Snapshot, record.meta.updatedAt);
    const before = JSON.stringify(game.cup);
    await act(async () => { day = game.advanceDay(); });
    check('Kura kayıt/yüklemeden sonra değişmez veya yinelenmez', !day.blocked && JSON.stringify(game.cup) === before && game.cup.rounds.length === 4);
  } else check('Kura kayıt/yüklemeden sonra değişmez veya yinelenmez', false, 'Final kurası oluşmadı');

  // An old already-crowned competition is evidence, even if the former bug
  // declared it early. It must not be redrawn, rewritten or made to block a save.
  const legacy = make(200); legacy.cup.rounds = clone([r16]); legacy.cup.champion = r16.ties[0].winner;
  const oldCup = JSON.stringify(legacy.cup), oldBudget = legacy.budget.tb;
  await mount(legacy); await act(async () => { day = game.advanceDay(); });
  check('Önceden tamamlanmış eski kupa sonucu ve kasa açılış/ilerleyişte değiştirilmez', !day.blocked && JSON.stringify(game.cup) === oldCup && game.budget.tb === oldBudget && game.seasonNo === 1);
  const legacyEnd = make(293, true); legacyEnd.cup = clone(legacy.cup); legacyEnd.budget.tb = 12.345;
  await mount(legacyEnd); await act(async () => { day = game.advanceDay(); });
  check('Eski şampiyonlu kayıt mevcut sonucu koruyarak sezonu bitirebilir; şemaya alan eklenmez', !day.blocked && game.seasonNo === 2
    && game.seasonFinale?.cupWinnerId === legacy.cup.champion && SAVE_VERSION === 5 && !game.career.trophyCabinet?.some((t) => t.title === 'Miras Kupası'));
  const qualification = (cup: any) => buildInternationalSeason({ seasonNo: 2, seed: 12345, tables: legacyEnd.table, domesticCup: cup });
  check('Finali olmayan eski şampiyonluğa hayalî finalist eklenmez', JSON.stringify(qualification(legacy.cup)) === JSON.stringify(qualification({ ...legacy.cup, rounds: [] })));

  const unknown = make(293, true);
  unknown.cup.rounds = [{ ...clone(r16), name: 'Eski bilinmeyen tur' }];
  await mount(unknown); await act(async () => { day = game.advanceDay(); });
  check('Final veya mevcut şampiyon olmadan alternatif sezon koşulu kapanış yapmaz', !day.blocked && game.seasonNo === 1 && !game.cup.champion);

  const duplicate = make(149); const oldDuplicate = clone(r16);
  oldDuplicate.ties[1] = { ...oldDuplicate.ties[1], homeId: oldDuplicate.ties[0].winner!, winner: oldDuplicate.ties[0].winner! };
  duplicate.cup.rounds = [oldDuplicate];
  await mount(duplicate); await act(async () => { day = game.advanceDay(); });
  const duplicateNext = game.cup.rounds[1];
  check('Eski çift kulüplü kura: mümkünse geçmiş skorları koruyup kendiyle maçsız eşleştir', !day.blocked
    && JSON.stringify(game.cup.rounds[0]) === JSON.stringify(oldDuplicate) && duplicateNext?.ties.length === 4
    && duplicateNext.ties.every((tie) => tie.homeId !== tie.awayId)
    && duplicateNext.ties.flatMap((tie) => [tie.homeId, tie.awayId]).filter((id) => id === oldDuplicate.ties[0].winner).length === 2);
  const impossible = make(293, true); const badSemi = clone(sf);
  badSemi.ties[1] = { ...badSemi.ties[1], homeId: badSemi.ties[0].winner!, winner: badSemi.ties[0].winner! };
  impossible.cup.rounds = [badSemi];
  await mount(impossible, undefined, true); await act(async () => { day = game.advanceDay(); });
  check('Eski çelişkili çift finalistte skor veya sahte final uydurulmaz; durum bildirilir', !day.blocked && game.seasonNo === 1
    && !game.cup.champion && game.cup.rounds.length === 1 && JSON.stringify(game.cup.rounds[0]) === JSON.stringify(badSemi)
    && day.summary.some((line) => line.includes('aynı kulüp')));
  await openCupTree();
  const conflictAlert = document.querySelector('[role="alert"]')?.textContent ?? '';
  check('Eski çelişkili yarı final uyarısı kupa ağacında görünür, geçmiş sonuçlar korunur',
    conflictAlert.includes('aynı kulüp') && conflictAlert.includes('kariyer yedeğini sakla')
    && JSON.stringify(game.cup.rounds[0]) === JSON.stringify(badSemi));

  const conflictedCup = clone(game.cup), priorTrophies = clone(game.career.trophyCabinet ?? []);
  const cancellationId = cupCancellationMessageId(game.seasonNo);
  const button = (label: string) => [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  let noConfirm!: ReturnType<typeof game.cancelConflictingDomesticCup>;
  await act(async () => { noConfirm = game.cancelConflictingDomesticCup(false); });
  check('Açık onay verilmezse provider kupayı veya arşivi değiştirmez', !noConfirm.ok
    && !game.inbox.some((message) => message.id === cancellationId) && JSON.stringify(game.cup) === JSON.stringify(conflictedCup));
  const review = button('İptal seçeneğini incele');
  if (!review) throw new Error('Kupa kurtarma seçeneği yok');
  await act(async () => { review.click(); });
  const modal = document.querySelector('[role="dialog"]');
  const modalText = modal?.textContent ?? '';
  check('İptal onayı sonuçsuz finali, lig sırası ve yedek önerisini önceden açıklar', !!modal
    && modalText.includes('şampiyon ve finalist belirlenmeden') && modalText.includes('lig sırasından') && modalText.includes('Yedekleme')
    && !game.inbox.some((message) => message.id === cancellationId));
  const back = button('Vazgeç'); if (!back) throw new Error('Vazgeç düğmesi yok');
  await act(async () => { back.click(); });
  check('Vazgeç kapanır; iptal olmadan sezon ve kaydedilmiş kupa değişmez', !document.querySelector('[role="dialog"]')
    && !game.inbox.some((message) => message.id === cancellationId) && game.seasonNo === 1 && JSON.stringify(game.cup) === JSON.stringify(conflictedCup));
  await act(async () => { button('İptal seçeneğini incele')?.click(); });
  await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  check('Escape onay değil vazgeçmedir; kayıt değişmez', !document.querySelector('[role="dialog"]')
    && !game.inbox.some((message) => message.id === cancellationId));
  await act(async () => { button('İptal seçeneğini incele')?.click(); });
  let repeated!: ReturnType<typeof game.cancelConflictingDomesticCup>;
  await act(async () => { button('Kupayı İptal Et ve Devam Et')?.click(); repeated = game.cancelConflictingDomesticCup(true); });
  const message = game.inbox.find((item) => item.id === cancellationId);
  const recoveredArchive = message && readCupCancellation(message);
  check('Yalnız onay iptal eder; çift tetikleme tek arşiv oluşturur, kupa/şampiyon değiştirilmez', !repeated.ok
    && game.inbox.filter((item) => item.id === cancellationId).length === 1 && !game.cup.champion
    && JSON.stringify(game.cup) === JSON.stringify(conflictedCup) && JSON.stringify(recoveredArchive?.cup) === JSON.stringify(conflictedCup)
    && JSON.stringify(game.career.trophyCabinet ?? []) === JSON.stringify(priorTrophies));
  check('Onay sonrası durum kupa ağacında doğru görünür ve yeniden iptal düğmesi yok',
    (document.body.textContent ?? '').includes('Miras Kupası onayınla iptal edildi') && !button('İptal seçeneğini incele'));
  check('Arşiv gövdesi değiştirilmiş veya başka sezon için kullanılmışsa iptal sayılmaz', !!message
    && !hasConfirmedCupCancellation(conflictedCup, [{ ...message, body: message.body + 'bozuk' }], 1, game.career.day)
    && !hasConfirmedCupCancellation(conflictedCup, [message], 2, game.career.day));
  let savedCancellation = false; await act(async () => { savedCancellation = await game.saveNow(); });
  await act(async () => root.render(<></>));
  const cancelledRecord = await readSave(career.slot);
  if (!cancelledRecord) throw new Error('İptal kaydı yok');
  const importedCancellation = parseImportFile(JSON.stringify({ format: 'hm26-save', version: SAVE_VERSION, blob: cancelledRecord.blob })).blob as Snapshot;
  const importedMessage = importedCancellation.inbox.find((item: any) => item.id === cancellationId);
  check('İptal mevcut v5 kayıt ve dışa/içe aktarma içinde tüm kupa verisini eksiksiz korur', savedCancellation
    && cancelledRecord.blob.version === 5 && JSON.stringify(readCupCancellation(importedMessage)?.cup) === JSON.stringify(conflictedCup)
    && JSON.stringify((cancelledRecord.blob as Snapshot).cup) === JSON.stringify(conflictedCup));
  await mount(cancelledRecord.blob as Snapshot, cancelledRecord.meta.updatedAt, true);
  await openCupTree();
  check('İptal ve tam geçmiş kayıt/yüklemeden sonra da görünür; tekrarlanamaz',
    hasConfirmedCupCancellation(game.cup, game.inbox, game.seasonNo, game.career.day)
    && (document.body.textContent ?? '').includes('Miras Kupası onayınla iptal edildi') && !button('İptal seçeneğini incele')
    && JSON.stringify(game.cup) === JSON.stringify(conflictedCup));
  const beforeClosingTable = clone(game.table);
  await act(async () => { day = game.advanceDay(); });
  const expectedWithoutCup = buildInternationalSeason({ seasonNo: 2, seed: career.seed + 2 * 97, tables: beforeClosingTable });
  check('Onaydan sonra diğer yarışmalar bitmişse sezon şampiyonsuz kapanır; eski kupa arşivi kalır', !day.blocked
    && game.seasonNo === 2 && game.seasonFinale?.cupWinnerId === null && game.seasonFinale?.cupWon === false
    && game.seasonFinale?.cup === 'İptal edildi' && game.seasonHistory.at(-1)?.cup === 'İptal edildi'
    && JSON.stringify(readCupCancellation(game.inbox.find((item) => item.id === cancellationId)!)?.cup) === JSON.stringify(conflictedCup)
    && JSON.stringify(game.career.trophyCabinet ?? []) === JSON.stringify(priorTrophies));
  check('İptal sonrası kıta katılımı kupa galibi/finalisti uydurmadan lig sırasıyla kurulur',
    JSON.stringify(game.international) === JSON.stringify(expectedWithoutCup)
    && game.international.cups.flatMap((cup) => cup.qualifiers).every((row) => !/Miras Cup holder|Miras Cup finalist/.test(row.route)));
  check('Önceki sezon iptali yeni sezonun normal kupasına bulaşmaz',
    !hasConfirmedCupCancellation(game.cup, game.inbox, game.seasonNo, game.career.day) && !game.cup.champion && game.cup.rounds.length === 0);
  let savedAfterSeason = false; await act(async () => { savedAfterSeason = await game.saveNow(); });
  await act(async () => root.render(<></>));
  const endedRecord = await readSave(career.slot); if (!endedRecord) throw new Error('Sezon sonrası kayıt yok');
  await mount(endedRecord.blob as Snapshot, endedRecord.meta.updatedAt, false, true);
  const archiveCard = [...document.querySelectorAll('[role="button"]')].find((item) => item.textContent?.includes('Miras Kupası iptal edildi')) as HTMLElement | undefined;
  await act(async () => { archiveCard?.click(); });
  const archiveDetail = document.querySelector('[data-testid="cancelled-cup-archive"]');
  await act(async () => { (archiveDetail?.querySelector('summary') as HTMLElement | null)?.click(); });
  const archiveText = archiveDetail?.textContent ?? '';
  check('Sezon/yükleme sonrası Gelen Kutusu arşivi eski grup ve yarı final skor/günlerini okunur gösterir', savedAfterSeason
    && !!archiveDetail && archiveText.includes('Grup maçları') && archiveText.includes('Yarı Final')
    && archiveText.includes(`${badSemi.day}. gün`) && archiveText.includes('2–1')
    && archiveText.includes(clubById(badSemi.ties[0].winner!).name)
    && !(document.querySelector('[role="dialog"]')?.textContent ?? '').includes('HM26_MIRAS_KUPASI_ARSIVI'));

  // A forged/corrupt marker or a superficially similar ordinary cup cannot be
  // used to bypass season completion. Existing champions stay untouched.
  const variants: [string, Snapshot][] = [];
  const normalSemi = make(293, true); normalSemi.cup.rounds = [clone(sf)]; variants.push(['normal yarı final', normalSemi]);
  const crownedConflict = make(293, true); crownedConflict.cup.rounds = [clone(badSemi)]; crownedConflict.cup.champion = badSemi.ties[0].winner; variants.push(['önceden kayıtlı şampiyon', crownedConflict]);
  const futureSemi = make(264, true); futureSemi.cup.rounds = [clone(badSemi)]; variants.push(['tarihi gelmemiş yarı final', futureSemi]);
  const incompletePast = make(293, true); incompletePast.cup.rounds = [openRound(r16), clone(badSemi)]; variants.push(['bitmemiş önceki tur', incompletePast]);
  const incompleteGroups = make(293, true); incompleteGroups.cup.rounds = [clone(badSemi)]; incompleteGroups.cup.fixtures[0].played = false; variants.push(['bitmemiş grup', incompleteGroups]);
  const invalidWinner = make(293, true); invalidWinner.cup.rounds = [clone(badSemi)]; invalidWinner.cup.rounds[0].ties[1].homeId = sf.ties[1].homeId; variants.push(['eşleşme dışı galip', invalidWinner]);
  const existingFinal = make(293, true); existingFinal.cup.rounds = [clone(badSemi), { name: 'Final', day: 300, played: false, ties: [{ id: 'final', homeId: ids[0], awayId: ids[1] }] }]; variants.push(['finali olan kupa', existingFinal]);
  for (const [label, variant] of variants) {
    const before = JSON.stringify(variant.cup);
    await mount(variant, undefined, true); await openCupTree();
    let denied!: ReturnType<typeof game.cancelConflictingDomesticCup>;
    await act(async () => { denied = game.cancelConflictingDomesticCup(true); });
    check(`Kurtarma ${label} için sunulmaz veya uygulanmaz`, !denied.ok && !button('İptal seçeneğini incele')
      && JSON.stringify(game.cup) === before && !game.inbox.some((item) => item.id === cupCancellationMessageId(1)));
  }
  const damaged = clone(cancelledRecord.blob as Snapshot);
  damaged.inbox.find((item: any) => item.id === cancellationId).body += 'bozuk';
  await mount(damaged); await act(async () => { day = game.advanceDay(); });
  let damagedAttempt!: ReturnType<typeof game.cancelConflictingDomesticCup>;
  await act(async () => { damagedAttempt = game.cancelConflictingDomesticCup(true); });
  check('Bozulmuş iptal arşivi sezonu açmaz ve üzerine yeni arşiv yazılmaz', !day.blocked && game.seasonNo === 1
    && !damagedAttempt.ok && game.inbox.filter((item) => item.id === cancellationId).length === 1 && !game.cup.champion);
  for (const pending of ['league', 'international'] as const) {
    const waiting = clone(cancelledRecord.blob as Snapshot);
    if (pending === 'league') {
      const fixture = waiting.fixtures.find((item: DemoFixture) => item.homeId === career.clubId || item.awayId === career.clubId);
      fixture.played = false; fixture.day = 400;
    } else { delete waiting.international.cups[0].champion; waiting.international.cups[0].rounds = []; }
    await mount(waiting); await act(async () => { day = game.advanceDay(); });
    check(`İptal ${pending === 'league' ? 'bitmemiş lig maçını' : 'bitmemiş kıta kupasını'} atlamaz`, !day.blocked && game.seasonNo === 1);
  }

  // Real provider quick final: day 300 posts wages but cannot close a season
  // while the user's actual final remains unplayed. The neutral final has no gate.
  const final = make(299, true); final.budget.tb = 20.123;
  final.cup.rounds = clone([r16, qf, sf, { name: 'Final', day: 300, played: false,
    ties: [{ id: 'final', homeId: finalClubs[0], awayId: finalClubs[1] }] }]);
  await mount(final);
  const initialCash = game.budget.tb;
  const club = clubById(career.clubId);
  const finance = monthlyClubFinance(club, game.myLeague, game.mySquad, game.career.clubFacilities ?? club.facilities);
  const expectedMonthCash = balanceM(initialCash + finance.netB / 1000);
  await act(async () => { day = game.advanceDay(); });
  check('Final günü gerçek aylık finans işlenir; oynanmamış final sezonu kapatmaz', !day.blocked && game.seasonNo === 1 && game.career.day === 300
    && game.budget.tb === expectedMonthCash && !game.cup.champion && game.nextFixture?.comp === 'kupa-ko' && game.nextFixture.koRound === 'Final'
    && game.inbox.some((item) => item.id === 'fin-300'), `blocked=${day.blocked}, season=${game.seasonNo}, day=${game.career.day}, cash=${game.budget.tb}/${expectedMonthCash}, champion=${game.cup.champion}, next=${JSON.stringify(game.nextFixture)}`);
  await act(async () => { day = game.advanceDay(); });
  check('Kullanıcı finali işlenmeden gün ilerlemez', day.blocked && /kupa/i.test(day.reason ?? '') && game.seasonNo === 1);
  const fx = game.nextFixture;
  if (!fx || fx.comp !== 'kupa-ko' || fx.koRound !== 'Final') throw new Error('Kullanıcı finali bulunamadı');
  await act(async () => { game.playLeagueMatch(fx); });
  const winner = game.cup.rounds.at(-1)?.ties[0].winner;
  check('Gerçek final skoru arşive geçer; tarafsız final için sahte bilet geliri yazılmaz', !!winner && game.budget.tb === expectedMonthCash
    && game.matchReports?.some((report) => report.comp === 'kupa-ko' && report.day === 300 && report.homeId === fx.homeId && report.awayId === fx.awayId)
    && !game.inbox.some((item) => item.id.startsWith('gate-1-kupa-ko-300-')));
  const finishedCup = clone(game.cup); finishedCup.champion = winner;
  await act(async () => { day = game.advanceDay(); });
  check('Sezon yalnız gerçek final sonrasında kapanır; şampiyon final galibidir', !day.blocked && game.seasonNo === 2
    && game.seasonFinale?.cupWinnerId === winner && game.career.day === 1
    && (winner === career.clubId ? game.career.trophyCabinet?.filter((t) => t.title === 'Miras Kupası').length === 1 : !game.career.trophyCabinet?.some((t) => t.title === 'Miras Kupası')));
  const realRunner = winner === fx.homeId ? fx.awayId : fx.homeId;
  const champs = game.international.cups.find((cup) => cup.id === 'champions')?.qualifiers ?? [];
  const shield = game.international.cups.find((cup) => cup.id === 'continental')?.qualifiers ?? [];
  check('Gerçek final galibi kıta kupasına gider; uygun finaliste ikinci kupa yolu açılır', champs.some((row) => row.clubId === winner)
    && (champs.some((row) => row.clubId === realRunner) || shield.some((row) => row.clubId === realRunner))
    && JSON.stringify(game.international) === JSON.stringify(buildInternationalSeason({ seasonNo: 2, seed: career.seed + 2 * 97, tables: final.table, domesticCup: finishedCup })));

  const aiFinal = make(299, true); aiFinal.budget.tb = 20.123;
  aiFinal.cup.rounds = [{ name: 'Final', day: 300, played: false,
    ties: [{ id: 'ai-final', homeId: aiIds[0], awayId: aiIds[1] }] }];
  await mount(aiFinal);
  const aiFinance = monthlyClubFinance(club, game.myLeague, game.mySquad, game.career.clubFacilities ?? club.facilities);
  const oldLeague = game.myLeague;
  await act(async () => { day = game.advanceDay(); });
  const prizeTable = { zirve: [25, 15, 10, 8, 5, 2], gecit: [9, 6.5, 4.5, 3.5, 2, 0.8], kok: [4.5, 3, 2.2, 1.6, 0.8, 0.3] };
  const prize = prizeTable[oldLeague][Math.min((game.seasonFinale?.rank ?? 1) - 1, 5)];
  check('AI finali 300. günde oynanır; aylık finans ve sıralama ödülü bir kez işlenir', !day.blocked && game.seasonNo === 2
    && [aiIds[0], aiIds[1]].includes(game.seasonFinale?.cupWinnerId ?? '')
    && game.budget.tb === balanceM(balanceM(aiFinal.budget.tb + aiFinance.netB / 1000) + prize)
    && game.inbox.filter((item) => item.id === 'fin-300').length === 1);

  // Old in-progress saves may be beyond a bracket date. Do not change the
  // already completed round, invent a score, or leave a pending match in the past.
  const lateDraw = make(250); lateDraw.cup.rounds = clone([r16]);
  await mount(lateDraw); await act(async () => { day = game.advanceDay(); });
  check('Gecikmiş turdan yeni kura geleceğe konur; tamamlanmış tur aynen korunur', !day.blocked && !game.cup.champion
    && JSON.stringify(game.cup.rounds[0]) === JSON.stringify(r16) && game.cup.rounds[1]?.name === 'Çeyrek Final'
    && game.cup.rounds[1].day > game.career.day && (game.nextFixture?.day ?? Infinity) >= game.career.day);

  const lateMixed = make(250); const partlyPlayed = clone(qf); partlyPlayed.played = false;
  partlyPlayed.ties[0] = { id: qf.ties[0].id, homeId: qf.ties[0].homeId, awayId: qf.ties[0].awayId };
  lateMixed.cup.rounds = clone([r16, partlyPlayed]);
  await mount(lateMixed, undefined, true);
  await openCupTree();
  check('Gecikmiş eski kupa maçı ve sonuçların korunduğu kupa ağacında açıklanır',
    (document.body.textContent ?? '').includes('Eski takvimde geciken maçlar şimdi oynanır; tamamlanmış sonuçlar korunur.')
    && game.cup.rounds[1].day === 223);
  const delayedFx = game.nextFixture;
  await act(async () => { day = game.advanceDay(); });
  check('Eski kısmen oynanmış turda bekleyen kullanıcı maçı bugün oynanabilir ve günü engeller', day.blocked
    && delayedFx?.comp === 'kupa-ko' && delayedFx.day === 250 && game.cup.rounds[1].day === 223);
  if (delayedFx?.comp === 'kupa-ko' && delayedFx.day === 250) {
    await act(async () => { game.playLeagueMatch(delayedFx); });
    const recoveredRound = clone(game.cup.rounds[1]);
    await act(async () => { day = game.advanceDay(); });
    check('Gecikmiş kullanıcı sonucu gerçek günde yazılır; eski AI skorları ve tur tarihi değişmez', !day.blocked
      && recoveredRound.day === 223 && !!recoveredRound.ties[0].winner
      && JSON.stringify(recoveredRound.ties.slice(1)) === JSON.stringify(partlyPlayed.ties.slice(1))
      && game.matchReports?.some((report) => report.comp === 'kupa-ko' && report.day === 250 && report.homeId === delayedFx.homeId)
      && game.cup.rounds[2]?.name === 'Yarı Final');
  } else check('Gecikmiş kullanıcı sonucu gerçek günde yazılır; eski AI skorları ve tur tarihi değişmez', false, 'Maç bugüne sunulmadı');

  const lateAi = make(250); const partlyAi = clone(qf); partlyAi.played = false;
  partlyAi.ties[1] = { id: qf.ties[1].id, homeId: qf.ties[1].homeId, awayId: qf.ties[1].awayId };
  lateAi.cup.rounds = clone([r16, partlyAi]);
  await mount(lateAi); await act(async () => { day = game.advanceDay(); });
  check('Gecikmiş AI eşleşmesi oynanır, mevcut sonuçlar değişmeden sonraki tur kurulur', !day.blocked
    && game.cup.rounds[1].day === 223 && !!game.cup.rounds[1].ties[1].winner
    && JSON.stringify(game.cup.rounds[1].ties[0]) === JSON.stringify(partlyAi.ties[0]) && game.cup.rounds[2]?.name === 'Yarı Final');

  const lateFinal = make(320, true); lateFinal.cup.rounds = [{ name: 'Final', day: 300, played: false,
    ties: [{ id: 'late-final', homeId: finalClubs[0], awayId: finalClubs[1] }] }];
  let winningSeed: number | undefined;
  for (let seed = 12345; seed < 12375; seed++) {
    lateFinal.career.seed = seed; await mount(lateFinal);
    const probe = game.buildDemoMatch(finalClubs[0], finalClubs[1], game.tactics[0].name);
    if (probe.hg > probe.ag) { winningSeed = seed; break; }
  }
  if (winningSeed === undefined) throw new Error('Gecikmiş final için gerçek motor galibiyeti bulunamadı');
  const overdueFinal = game.nextFixture;
  await act(async () => { day = game.advanceDay(); });
  if (overdueFinal?.comp === 'kupa-ko' && overdueFinal.day === 320 && day.blocked) {
    await act(async () => { game.playLeagueMatch(overdueFinal); });
    const genuineWin = game.cup.rounds[0].day === 300 && game.cup.rounds[0].ties[0].winner === career.clubId
      && game.matchReports?.some((report) => report.comp === 'kupa-ko' && report.day === 320)
      && game.career.trophyCabinet?.filter((t) => t.title === 'Miras Kupası').length === 1;
    await act(async () => { day = game.advanceDay(); });
    check('Gecikmiş gerçek final galibiyeti anında kupa verir ve sezon kapanışında tek kalır', genuineWin
      && !day.blocked && game.seasonNo === 2 && game.seasonFinale?.cupWinnerId === career.clubId
      && game.career.trophyCabinet?.filter((t) => t.title === 'Miras Kupası').length === 1, `seed=${winningSeed}`);
  } else check('Gecikmiş gerçek final galibiyeti anında kupa verir ve sezon kapanışında tek kalır', false,
    `maç=${overdueFinal?.day}/${overdueFinal?.comp}, engel=${day.blocked}`);
} catch (error) { failures.push('Beklenmeyen kupa entegrasyonu hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nDOMESTIC-CUP: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
