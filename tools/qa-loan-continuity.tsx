// Real loan, JSON/IndexedDB reload and season return; legacy loan data is not guessed.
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
import { CLUBS } from '../src/data/clubs';
import { clubAcceptsLoan, LOAN_RETURN_TERMS, loanWage } from '../src/data/market';
import type { Career, DemoFixture, Player } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Kiralık Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
type Snapshot = SaveBlob & Record<string, any>;
const View = () => { game = useGame(); return null; };
const mount = async (snapshot?: Snapshot) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><View /></GameProvider>)); };
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error('Kayıt başarısız'); return (await readSave(career.slot))!.blob as Snapshot; };
const seasonEnd = (source: Snapshot): Snapshot => {
  const s = clone(source); s.career.day = 300; s.day = 300;
  s.fixtures = s.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  s.friendlies = s.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.fixtures = s.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.champion = 'manisa_spil'; s.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: 'manisa_spil', awayId: 'denizli_yesilova', hg: 1, ag: 0, winner: 'manisa_spil' }] }];
  s.international.cups = s.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil' }));
  return s;
};
try {
  await mount();
  const baseline = clone(game.snapshotForBackup() as Snapshot);
  const parent = CLUBS.find((club) => club.id !== career.clubId && game.squads[club.id]?.some((player) => !player.foreign && player.age < 30 && player.wage >= 4 && (player.contractYears ?? 3) > 2 && clubAcceptsLoan(club.strength, game.squads[club.id].length, player, false)))!;
  const target: Player = game.squads[parent.id].find((player) => !player.foreign && player.age < 30 && player.wage >= 4 && (player.contractYears ?? 3) > 2 && clubAcceptsLoan(parent.strength, game.squads[parent.id].length, player, false))!;
  if (!target) throw new Error('Uygun gerçek kiralık oyuncu bulunamadı');
  let first!: ReturnType<typeof game.loanIn>, duplicate!: ReturnType<typeof game.loanIn>, buy!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { first = game.loanIn(target); duplicate = game.loanIn(target); buy = game.buyPlayer(target, 0, target.wage); });
  check('Gerçek kiralama tek işlem; aynı oyuncuya tekrar kiralama/kalıcı alım engellenir', first.ok && !duplicate.ok && !buy.ok && game.loans?.filter((row) => row.playerId === target.id).length === 1);
  check('Kiralayanın maaş payı yarımdır ve orijinal ücret sözleşmeyle saklanır', game.mySquad.find((p) => p.id === target.id)?.wage === loanWage(target) && (game.loans?.find((row) => row.playerId === target.id) as any)?.parentWage === target.wage, `asıl=${target.wage} · pay=${loanWage(target)}`);
  check('Kiralama haberi gerçek maaş payını, sözleşme bitişini ve emeklilik koşulunu açıklar', (game.inbox[0]?.body ?? '').includes(`₺${loanWage(target)}B/ay`) && (game.inbox[0]?.body ?? '').includes(LOAN_RETURN_TERMS) && LOAN_RETURN_TERMS.includes('emekli olmazsa'));
  const loanSave = await save();
  const imported = parseImportFile(JSON.stringify({ format: 'hm26-save', version: SAVE_VERSION, exportedAt: 1, blob: loanSave })).blob as Snapshot;
  await mount(imported);
  check('Orijinal maaş ve kiralık durumu yedek ve kayıt üzerinden açılır', game.mySquad.some((p) => p.id === target.id && p.wage === loanWage(target)) && (game.loans?.find((row) => row.playerId === target.id) as any)?.parentWage === target.wage && SAVE_VERSION === 5);
  await mount(seasonEnd(imported));
  await act(async () => { game.advanceDay(); });
  check('Sezon dönüşünde oyuncu asıl kulübüne ve gerçek sözleşme maaşına döner', game.seasonNo === 2 && game.squads[parent.id]?.find((p) => p.id === target.id)?.wage === target.wage && !game.mySquad.some((p) => p.id === target.id) && !game.loans?.some((row) => row.playerId === target.id));
  const returned = await save(); await mount(returned);
  check('Orijinal maaş ve asıl kulüp dönüşten sonra da kalıcıdır', game.squads[parent.id]?.find((p) => p.id === target.id)?.wage === target.wage);
  await mount(seasonEnd(returned)); await act(async () => { game.advanceDay(); });
  const afterSecond = game.squads[parent.id]?.find((p) => p.id === target.id);
  check('Kiralıktan dönen oyuncu sonraki sezonda da kendi kulübünde normal yaşlanır ve sözleşmesi ilerler', !!afterSecond && afterSecond.age === target.age + 2 && afterSecond.contractYears === (target.contractYears ?? 3) - 2 && afterSecond.wage === target.wage, `yaş=${afterSecond?.age}, sözleşme=${afterSecond?.contractYears}`);

  // A returning loan must be counted at the parent, not at the borrower,
  // before clubs below the 19-player floor are replenished.
  await mount(loanSave);
  const depth = clone(loanSave);
  for (const player of Object.values(game.squads).flat()) depth.playerPatch[player.id] = { ...(depth.playerPatch[player.id] ?? {}), age: 25, contractYears: 3 };
  const borrowers = game.mySquad.filter((player) => player.id !== target.id);
  const parents = game.squads[parent.id];
  depth.removedPlayers.push(...borrowers.slice(18).map((player) => player.id), ...parents.slice(18).map((player) => player.id));
  await mount(seasonEnd(depth)); await act(async () => { game.advanceDay(); });
  check('Kiralık dönüşü 19 kişilik genç takviyesinde doğru kulübe sayılır', game.mySquad.length === 19 && game.squads[parent.id].length === 19 && game.squads[parent.id].some((p) => p.id === target.id) && game.mySquad.some((p) => p.id === `y_${career.clubId}_s2_0`) && !game.squads[parent.id].some((p) => p.id.startsWith(`y_${parent.id}_s2_`)));

  const legacy = seasonEnd(loanSave);
  delete legacy.loans.find((row: any) => row.playerId === target.id).parentWage;
  const legacyImport = parseImportFile(JSON.stringify({ format: 'hm26-save', version: SAVE_VERSION, exportedAt: 1, blob: legacy })).blob as Snapshot;
  await mount(legacyImport); await act(async () => { game.advanceDay(); });
  check('Eski kiralıkta kaydedilmemiş orijinal maaş uydurulmaz; kayıt açılır ve oyuncu döner', game.seasonNo === 2 && game.squads[parent.id]?.find((p) => p.id === target.id)?.wage === loanWage(target));

  const inboundExpiry = clone(loanSave);
  inboundExpiry.playerPatch[target.id] = { ...(inboundExpiry.playerPatch[target.id] ?? {}), age: 25, contractYears: 1 };
  await mount(seasonEnd(inboundExpiry));
  let inboundEnd!: ReturnType<typeof game.advanceDay>;
  await act(async () => { inboundEnd = game.advanceDay(); });
  check('Gelen kiralığın sözleşmesi biterse asıl maaşıyla serbest kalır; dönüş diye bildirilmez', game.playerOf(target.id)?.clubId === 'FA' && game.playerOf(target.id)?.wage === target.wage && !game.loans?.some((row) => row.playerId === target.id) && !inboundEnd.summary.some((line) => /kiralık.*döndü/i.test(line) && line.includes(target.name)));

  const inboundRetirement = clone(loanSave);
  inboundRetirement.playerPatch[target.id] = { ...(inboundRetirement.playerPatch[target.id] ?? {}), age: 35, contractYears: 3, important: false };
  await mount(seasonEnd(inboundRetirement));
  await act(async () => { inboundEnd = game.advanceDay(); });
  check('Gelen kiralık emekli olursa dünyadan çıkar; asıl kulübüne döndü diye bildirilmez', game.removedPlayers.includes(target.id) && game.playerOf(target.id) === null && !game.loans?.some((row) => row.playerId === target.id) && !inboundEnd.summary.some((line) => /kiralık.*döndü/i.test(line) && line.includes(target.name)));

  const badLoan = clone(loanSave); badLoan.loans[0].parentWage = -1;
  let rejected = false;
  try { parseImportFile(JSON.stringify({ format: 'hm26-save', version: SAVE_VERSION, exportedAt: 1, blob: badLoan })); } catch { rejected = true; }
  check('Geçersiz orijinal maaş içeren yedek mevcut kaydı değiştirmeden reddedilir', rejected && (await readSave(career.slot))?.blob?.career.clubId === career.clubId);

  await mount(baseline);
  const payrollBeforeLoanOut = game.mySquad.reduce((sum, p) => sum + p.wage, 0);
  const outboundCandidates = game.mySquad.filter((p) => p.age < 30 && (p.contractYears ?? 3) > 1);
  let outgoing: Player | undefined, outbound!: ReturnType<typeof game.loanOut>, repeated!: ReturnType<typeof game.loanOut>;
  for (const player of outboundCandidates) {
    await act(async () => { outbound = game.loanOut(player.id); if (outbound.ok) repeated = game.loanOut(player.id); });
    if (outbound.ok) { outgoing = player; break; }
  }
  if (!outgoing) throw new Error('Kiralık gönderilecek oyuncu bulunamadı');
  check('Kendi oyuncusu aynı anda iki kez kiraya gönderilemez', !repeated.ok && game.loans?.filter((row) => row.playerId === outgoing!.id).length === 1 && !game.mySquad.some((p) => p.id === outgoing!.id));
  check('Dış kiralamada gerçek bordrodan çıkan tam maaş ve sözleşme/emeklilik koşulu haberde aynıdır', game.mySquad.reduce((sum, p) => sum + p.wage, 0) === payrollBeforeLoanOut - outgoing.wage && (game.inbox[0]?.body ?? '').includes(`₺${outgoing.wage}B/ay maaşı kiralayan kulüp karşılar`) && (game.inbox[0]?.body ?? '').includes(LOAN_RETURN_TERMS));
  const outboundSave = await save(); await mount(seasonEnd(outboundSave));
  await act(async () => { game.advanceDay(); });
  check('Dışarı gönderilen oyuncu sezon sonunda kendi kulübüne ücretini koruyarak döner', game.seasonNo === 2 && game.mySquad.find((p) => p.id === outgoing!.id)?.wage === outgoing.wage && !game.loans?.some((row) => row.playerId === outgoing!.id));
  const outgoingExpiry = clone(outboundSave);
  outgoingExpiry.playerPatch[outgoing.id] = { ...(outgoingExpiry.playerPatch[outgoing.id] ?? {}), contractYears: 1, age: 25 };
  await mount(seasonEnd(outgoingExpiry));
  let advance!: ReturnType<typeof game.advanceDay>;
  await act(async () => { advance = game.advanceDay(); });
  check('Dış kiralıktaki son yıl sözleşmesi biterse oyuncu döndü denmeden serbest kalır', game.playerOf(outgoing.id)?.clubId === 'FA' && game.playerOf(outgoing.id)?.wage === outgoing.wage && !game.loans?.some((row) => row.playerId === outgoing!.id) && !advance.summary.some((line) => /kiralık.*döndü/i.test(line) && line.includes(outgoing!.name)));
  const outgoingRetirement = clone(outboundSave);
  outgoingRetirement.playerPatch[outgoing.id] = { ...(outgoingRetirement.playerPatch[outgoing.id] ?? {}), age: 35, contractYears: 3, important: false };
  await mount(seasonEnd(outgoingRetirement));
  await act(async () => { advance = game.advanceDay(); });
  check('Dış kiralıktaki oyuncu emekli olursa kadroya döndü diye bildirilmez', game.removedPlayers.includes(outgoing.id) && game.playerOf(outgoing.id) === null && !game.loans?.some((row) => row.playerId === outgoing!.id) && !advance.summary.some((line) => /kiralık.*döndü/i.test(line) && line.includes(outgoing!.name)));
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nLOAN-CONTINUITY: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
