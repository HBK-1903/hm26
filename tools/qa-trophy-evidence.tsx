// A manager's actually won cup must survive dismissal, a job move and reload.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { readSave, type SaveBlob } from '../src/store/persist';
import { clubById } from '../src/data/clubs';
import type { Career, DemoFixture } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Kupa Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
const club = clubById(career.clubId), opponent = clubById('manisa_spil');
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
type Snapshot = SaveBlob & Record<string, any>;
const View = () => { game = useGame(); return null; };
const mount = async (snapshot?: Snapshot) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><View /></GameProvider>)); };
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error('Kayıt başarısız'); return (await readSave(career.slot))!.blob as Snapshot; };

try {
  await mount();
  const baseline = clone(game.snapshotForBackup() as Snapshot);
  const domestic: DemoFixture = { day: 300, round: 0, homeId: club.id, awayId: opponent.id, comp: 'kupa-ko', koRound: 'Final', played: false };
  const makeFinal = (seed: number, fired = false): Snapshot => {
    const s = clone(baseline);
    s.career.seed = seed; s.career.day = 300; s.career.week = 43; s.day = 300;
    s.fixtures = s.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
    s.friendlies = s.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
    s.cup.fixtures = s.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
    s.cup.rounds = [{ name: 'Final', day: 300, played: false, ties: [{ id: 'final', homeId: club.id, awayId: opponent.id }] }];
    s.cup.champion = undefined;
    s.international.cups = s.international.cups.map((cup: any) => ({ ...cup, champion: opponent.id, fixtures: cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 })) }));
    if (fired) s.career.ultimatum = { left: 1, got: 0, need: 4, startDay: 299 };
    return s;
  };
  let seed = 12345;
  for (let i = 0; i < 50; i++) {
    await mount(makeFinal(seed));
    const result = game.buildDemoMatch(club.id, opponent.id, game.tactics[0].name);
    if (result.hg > result.ag) break;
    seed++;
    if (i === 49) throw new Error('Kazanan gerçek motor skoru bulunamadı');
  }
  await mount(makeFinal(seed, true));
  const wonResult = game.buildDemoMatch(club.id, opponent.id, game.tactics[0].name);
  await act(async () => { game.playLeagueMatch(domestic); });
  check('Gerçek final galibiyeti ve aynı maçta kovulma kayıtla kanıtlanır', wonResult.hg > wonResult.ag && !!game.career.jobSearch && game.cup.rounds[0].ties[0].winner === club.id && game.matchReports?.some((report) => report.comp === 'kupa-ko' && report.day === 300));
  check('Kazanılan Miras Kupası işsiz kalınsa bile hemen kariyer dolabına yazılır', game.career.trophyCabinet?.filter((row) => row.season === '2026–27' && row.title === 'Miras Kupası').length === 1);
  const offerId = game.career.jobSearch!.offers[0];
  let accepted!: ReturnType<typeof game.acceptJob>;
  await act(async () => { accepted = game.acceptJob(offerId); });
  check('Görev değişimi gerçek kupa başarısını silmez', accepted.ok && game.career.trophyCabinet?.filter((row) => row.title === 'Miras Kupası').length === 1);
  const afterMove = await save(); await mount(afterMove);
  check('Kazanılan kupa ve yeni görev IndexedDB kaydından birlikte açılır', game.career.clubId === offerId && game.career.trophyCabinet?.filter((row) => row.title === 'Miras Kupası').length === 1);
  await act(async () => { game.advanceDay(); });
  check('Başka kulüpte sezon kapanışı başarıyı çoğaltmaz veya silmez', game.seasonNo === 2 && game.career.trophyCabinet?.filter((row) => row.title === 'Miras Kupası').length === 1);

  await mount(makeFinal(seed));
  await act(async () => { game.playLeagueMatch(domestic); });
  await act(async () => { game.advanceDay(); });
  check('Görevde kazanılan final sezon kapanışında ikinci kez eklenmez', game.seasonNo === 2 && game.career.trophyCabinet?.filter((row) => row.title === 'Miras Kupası').length === 1);

  // An opponent winning the real final is not credited to the manager.
  let losingSeed = seed + 1;
  for (let i = 0; i < 80; i++) {
    await mount(makeFinal(losingSeed));
    const result = game.buildDemoMatch(club.id, opponent.id, game.tactics[0].name);
    if (result.hg < result.ag) break;
    losingSeed++;
    if (i === 79) throw new Error('Kaybedilen gerçek motor skoru bulunamadı');
  }
  await act(async () => { game.playLeagueMatch(domestic); });
  check('Kaybedilen gerçek final için kupa uydurulmaz', game.cup.rounds[0].ties[0].winner === opponent.id && !game.career.trophyCabinet?.some((row) => row.title === 'Miras Kupası'));

  const international = makeFinal(seed);
  const cup = international.international.cups[0];
  cup.champion = undefined;
  cup.rounds = [{ name: 'Final', day: 300, played: false, ties: [{ id: 'intl-final', homeId: club.id, awayId: opponent.id }] }];
  const internationalFixture: DemoFixture = { ...domestic, comp: 'intl-ko', internationalCupId: cup.id };
  await mount(international);
  await act(async () => { game.playLeagueMatch(internationalFixture); });
  check('Kazanılan gerçek uluslararası final de o kupanın adıyla hemen kaydedilir', game.international.cups[0].rounds[0].ties[0].winner === club.id && game.career.trophyCabinet?.filter((row) => row.title === cup.name && row.season === '2026–27').length === 1);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nTROPHY-EVIDENCE: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
