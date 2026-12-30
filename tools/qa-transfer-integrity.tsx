// Transfer integrity: GEN/ratings/potential, identity across transfers, kit numbers and development.
// Real GameProvider + IndexedDB (jsdom). Each scenario mounts the real store, performs a real action
// and checks invariants on the moved player and on every squad that the action touched.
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
import { CLUBS, clubById } from '../src/data/clubs';
import { calcGen, genAcademyDay, genFreeAgent, genSquad } from '../src/data/gen';
import { clubAcceptsLoan, loanWage } from '../src/data/market';
import { renewalDemand } from '../src/data/contractNegotiation';
import type { Career, DemoFixture, Player } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Transfer Bütünlüğü', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', weather: 'acik', animation: 'normal', reduceMotion: false, theme: 'dark' } as any } as any;
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
type Snapshot = SaveBlob & Record<string, any>;
const View = () => { game = useGame(); return null; };
const mount = async (snapshot?: Snapshot) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><View /></GameProvider>)); };
const snap = () => clone(game.snapshotForBackup() as Snapshot);
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error('Kayıt başarısız'); return (await readSave(career.slot))!.blob as Snapshot; };
const seasonEnd = (source: Snapshot): Snapshot => {
  const s = clone(source); s.career.day = 300; s.day = 300;
  s.fixtures = s.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  s.friendlies = s.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.fixtures = s.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.champion = 'manisa_spil'; s.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: 'manisa_spil', awayId: career.clubId, hg: 1, ag: 0, winner: 'manisa_spil' }] }];
  s.international.cups = s.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil' }));
  return s;
};

const RATING_KEYS = ['tek', 'att', 'def', 'fiz', 'men', 'kal'] as const;
const GEN_KEYS = ['gen', ...RATING_KEYS] as const;
// Oyuncu içi tutarlılık: GEN ağırlıklı formülle eşleşir, potansiyel GEN'in altına düşmez, değerler tam sayı ve 0–100 aralığında.
function playerIssues(p: Player): string[] {
  const issues: string[] = [];
  const r = p.ratings as any;
  if (!r) return ['ratings yok'];
  for (const k of GEN_KEYS) {
    const v = r[k];
    if (v === undefined) { if (k === 'kal' && p.group !== 'GK') continue; if (k === 'kal') continue; issues.push(`${k} yok`); continue; }
    if (!Number.isInteger(v) || v < 0 || v > 100) issues.push(`${k}=${v} aralık dışı`);
  }
  const expected = calcGen(p.group, { tek: r.tek, att: r.att, def: r.def, fiz: r.fiz, men: r.men, kal: r.kal ?? 0 });
  if (r.gen !== expected) issues.push(`GEN ${r.gen} ≠ formül ${expected}`);
  if (!(p.potential >= r.gen)) issues.push(`potansiyel ${p.potential} < GEN ${r.gen}`);
  if (p.kitNumber !== undefined && !(Number.isInteger(p.kitNumber) && p.kitNumber >= 1 && p.kitNumber <= 99)) issues.push(`forma ${p.kitNumber} aralık dışı`);
  return issues;
}
// Kadro düzeyi: kulüp üyeliği, kimlik tekrarı ve forma numarası benzersizliği.
function squadIssues(clubId: string, players: Player[]): { issues: string[]; missingKit: number; duplicateKits: number[] } {
  const issues: string[] = [];
  for (const p of players) { if (p.clubId !== clubId) issues.push(`${p.name} kulübü ${p.clubId} ≠ ${clubId}`); }
  const ids = players.map((p) => p.id); if (new Set(ids).size !== ids.length) issues.push('aynı kimlik iki kez');
  const kits = players.map((p) => p.kitNumber).filter((k): k is number => Number.isInteger(k));
  const dup = [...new Set(kits.filter((k, i) => kits.indexOf(k) !== i))];
  return { issues, missingKit: players.length - kits.length, duplicateKits: dup };
}
const identity = (p: Player) => JSON.stringify({ group: p.group, age: p.age, ratings: p.ratings, potential: p.potential, foreign: p.foreign, side: p.side, secondary: p.secondary });
const allSquads = () => Object.entries(game.squads).filter(([, list]) => Array.isArray(list)) as [string, Player[]][];

async function checkWorld(label: string, clubs?: string[]) {
  const targets = clubs ?? allSquads().map(([id]) => id);
  let playerProblems = 0, kitDup = 0, missing = 0;
  const details: string[] = [];
  for (const id of targets) {
    const list = (id === career.clubId ? game.mySquad : game.squads[id]) ?? [];
    for (const p of list) { const i = playerIssues(p); if (i.length) { playerProblems++; if (details.length < 4) details.push(`${p.name}: ${i.join('; ')}`); } }
    const s = squadIssues(id, list); if (s.issues.length && details.length < 6) details.push(`${id}: ${s.issues.slice(0, 2).join('; ')}`);
    kitDup += s.duplicateKits.length; missing += s.missingKit;
  }
  check(`${label}: tüm oyuncularda GEN formülü, potansiyel ve değer aralığı tutarlı`, playerProblems === 0, playerProblems ? details.join(' | ') : `${targets.length} kadro`);
  return { kitDup, missing };
}

const kitsOf = (list: Player[]) => list.map((p) => p.kitNumber).filter((k) => Number.isInteger(k)) as number[];

try {
  await mount();
  const baseline = snap();

  // 0. Başlangıç dünyası: kurulum kadrolarının tamamı tutarlı mı, forma numaraları benzersiz mi?
  const world0 = await checkWorld('Başlangıç dünyası');
  const squadsKitDup = allSquads().filter(([id, list]) => squadIssues(id, list).duplicateKits.length).map(([id]) => id);
  check('Başlangıç dünyasında her kadroda forma numaraları benzersiz', squadsKitDup.length === 0, squadsKitDup.length ? squadsKitDup.join(', ') : `${allSquads().length} kadro`);
  const missingBase = allSquads().reduce((n, [, list]) => n + list.filter((p) => p.kitNumber === undefined).length, 0);
  check('Başlangıç dünyasındaki tüm oyuncularda forma numarası var', missingBase === 0, `eksik ${missingBase}`);

  // 1. Satın alma: oyuncu kimliği (GEN, yetenek, potansiyel, yaş, grup) değişmez; forma numarası yeni kadroda benzersiz kalır.
  const buyTarget = game.squads.manisa_spil.filter((p) => !p.foreign)[0];
  const before1 = buyTarget ? identity(buyTarget) : '';
  const kitBefore1 = buyTarget?.kitNumber;
  let purchase!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { purchase = game.buyPlayer(buyTarget, 0.1, 15, 3, 'ilk11'); });
  const moved1 = game.playerOf(buyTarget.id);
  check('Satın alma: işlem kabul edilir ve oyuncu kadroya girer', purchase.ok && moved1?.clubId === career.clubId, purchase.reason ?? '');
  check('Satın alma: oyuncunun GEN, yetenek, potansiyel ve yaş bilgisi değişmez', moved1 && identity(moved1) === before1);
  const k1 = squadIssues(career.clubId, game.mySquad);
  check('Satın alma sonrası kadroda forma numaraları benzersiz', k1.duplicateKits.length === 0, k1.duplicateKits.length ? `çakışan: ${k1.duplicateKits.join(', ')} (oyuncu ${buyTarget.name}, eski no ${kitBefore1})` : '');
  check('Satın alınan oyuncunun forma numarası kadroda var', moved1?.kitNumber !== undefined, `no=${moved1?.kitNumber}`);
  await checkWorld('Satın alma sonrası');

  // 2. Kiralık: aynı kimlik kuralları; forma numarası benzersiz.
  await mount(baseline);
  const loanTarget = Object.entries(game.squads).flatMap(([id, players]) => id === career.clubId ? [] : players)
    .find((player) => !player.foreign && clubById(player.clubId) && clubAcceptsLoan(clubById(player.clubId).strength, game.squads[player.clubId].length, player, false));
  if (!loanTarget) throw new Error('Kiralık adayı bulunamadı');
  const before2 = identity(loanTarget);
  let loan!: ReturnType<typeof game.loanIn>;
  await act(async () => { loan = game.loanIn(loanTarget); });
  const moved2 = game.playerOf(loanTarget.id);
  check('Kiralık: işlem kabul edilir', loan.ok && moved2?.clubId === career.clubId, loan.reason ?? '');
  check('Kiralık: oyuncu kimliği (GEN, yetenek, potansiyel) değişmez', moved2 && identity(moved2) === before2);
  const k2 = squadIssues(career.clubId, game.mySquad);
  check('Kiralık sonrası kadroda forma numaraları benzersiz', k2.duplicateKits.length === 0, k2.duplicateKits.length ? `çakışan: ${k2.duplicateKits.join(', ')}` : '');

  // 3. Gelen satış teklifi kabul edilir: satılan oyuncu alıcı kulübe gider, kimliği ve forma numarası için alıcı kadrosu kontrol edilir.
  await mount(baseline);
  const own = [...game.mySquad].sort((a, b) => b.wage - a.wage)[0];
  const ownBefore = identity(own);
  const offer = { id: 'qa-integrity-offer', playerId: own.id, fromClubId: 'sakarya_vadi', fee: 1, day: 1, expiresDay: 5, negotiable: true, state: 'open' };
  const seeded = snap(); seeded.incomingOffers = [offer];
  await mount(seeded);
  let sale!: ReturnType<typeof game.respondOffer>;
  await act(async () => { sale = game.respondOffer('qa-integrity-offer', true); });
  const sold = game.playerOf(own.id);
  check('Satış: teklif kabul edilir ve oyuncu alıcı kulübe geçer', sale.ok && sold?.clubId === 'sakarya_vadi', sale.reason ?? '');
  check('Satış: oyuncunun GEN, yetenek ve potansiyeli değişmez', sold && identity(sold) === ownBefore);
  const buyerSquad = game.squads.sakarya_vadi ?? [];
  const k3 = squadIssues('sakarya_vadi', buyerSquad);
  check('Satış sonrası alıcı kadrosunda forma numaraları benzersiz', k3.duplicateKits.length === 0, k3.duplicateKits.length ? `çakışan: ${k3.duplicateKits.join(', ')} (oyuncu ${own.name}, no ${own.kitNumber})` : '');

  // 4. Sözleşme yenileme: GEN/yetenek/potansiyel değişmez, yalnız sözleşme ve ücret değişir.
  await mount(baseline);
  // Yenileme yalnızca son iki sözleşme yılında açılır: ön koşul olarak sözleşme 2 yıla çekilir.
  const renewPick = [...game.mySquad].sort((a, b) => a.wage - b.wage)[0];
  const renewSeed = snap();
  renewSeed.playerPatch = { ...(renewSeed.playerPatch ?? {}), [renewPick.id]: { ...((renewSeed.playerPatch ?? {})[renewPick.id] ?? {}), contractYears: 2 } };
  await mount(renewSeed);
  const renewTarget = renewPick;
  const renewBefore = identity(renewTarget);
  let renewal!: ReturnType<typeof game.renewContract>;
  await act(async () => { renewal = game.renewContract(renewTarget.id, 3, { wage: renewalDemand(renewTarget.wage), tone: 'calm' } as any); });
  const renewed = game.playerOf(renewTarget.id);
  check('Yenileme: işlem kabul edilir', renewal.ok && renewed?.contractYears === 3, (renewal as any).reason ?? '');
  check('Yenileme: GEN, yetenek ve potansiyel değişmez', renewed && identity(renewed) === renewBefore);
  check('Yenileme: forma numarası korunur', renewed?.kitNumber === renewTarget.kitNumber, `${renewTarget.kitNumber} → ${renewed?.kitNumber}`);

  // 5. Akademi: aday imzası; GEN formülü, potansiyel ve forma numarası.
  const academyPlayers = genAcademyDay(clubById(career.clubId), 4242, 2, 3) as Player[];
  const seededAcademy = snap();
  seededAcademy.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: academyPlayers, signed: [], passed: [] };
  seededAcademy.career.day = 8; seededAcademy.day = 8;
  await mount(seededAcademy);
  const cand = academyPlayers[0];
  let signed!: ReturnType<typeof game.signAcademyCandidate>;
  await act(async () => { signed = game.signAcademyCandidate(cand.id); });
  const youthNow = (game.mySquad as Player[]).find((p) => p.id === cand.id) ?? (game.squads[career.clubId] ?? []).find((p) => p.id === cand.id);
  check('Akademi: aday imzası kabul edilir', signed.ok, signed.reason ?? '');
  check('Akademi: imzalanan gencin GEN, yetenek ve potansiyeli tutarlı', !!youthNow && playerIssues(youthNow).length === 0, youthNow ? playerIssues(youthNow).join('; ') : 'oyuncu bulunamadı');
  check('Akademi: imzalanan gencin forma numarası var', youthNow?.kitNumber !== undefined, `no=${youthNow?.kitNumber}`);
  const k5 = squadIssues(career.clubId, game.mySquad);
  check('Akademi sonrası kadroda forma numaraları benzersiz', k5.duplicateKits.length === 0, k5.duplicateKits.length ? `çakışan: ${k5.duplicateKits.join(', ')}` : '');

  // 6. Serbest oyuncu (Bosman): üretim tutarlılığı; kulübe katılınca forma numarası atanır ve kadro benzersiz kalır.
  const freeAgents = Array.from({ length: 3 }, (_, i) => ({ ...genFreeAgent(831, 'kok', i, 'FA'), id: `fa-integrity-${i}`, clubId: 'FA', foreign: false, wage: 10 }) as Player);
  const freeIssues = freeAgents.flatMap((p) => playerIssues(p).map((m) => `${p.name}: ${m}`));
  check('Serbest oyuncu üretimi: GEN, yetenek ve potansiyel tutarlı', freeIssues.length === 0, freeIssues.slice(0, 2).join(' | ') || `${freeAgents.length} aday`);
  const freeSeed = snap();
  freeSeed.extraPlayers = [...(freeSeed.extraPlayers ?? []), ...freeAgents];
  await mount(freeSeed);
  let freeSign!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { freeSign = game.buyPlayer(freeAgents[0], 0, 10, 3, 'ilk11'); });
  const joined = game.playerOf(freeAgents[0].id);
  check('Serbest oyuncu (Bosman) kulübe katılır', freeSign.ok && joined?.clubId === career.clubId, freeSign.reason ?? '');
  check('Serbest oyuncunun GEN, yetenek ve potansiyeli katılımda değişmez', joined && identity(joined) === identity(freeAgents[0]));
  check('Serbest oyuncu kulübe katılınca forma numarası alır', joined?.kitNumber !== undefined, `no=${joined?.kitNumber}`);
  const kFree = squadIssues(career.clubId, game.mySquad);
  check('Serbest oyuncu katılımı sonrası kadroda forma numaraları benzersiz', kFree.duplicateKits.length === 0, kFree.duplicateKits.length ? `çakışan: ${kFree.duplicateKits.join(', ')}` : '');

  // 7. Sezon sonu gelişimi: GEN formülü ve potansiyel tüm kadrolarda korunur; gelişim gerçekten uygulanır.
  const beforeDev = new Map<string, string>();
  for (const [, list] of allSquads()) for (const p of list) beforeDev.set(p.id, JSON.stringify(p.ratings));
  await mount(seasonEnd(baseline));
  let day!: ReturnType<typeof game.advanceDay>;
  await act(async () => { day = game.advanceDay(); });
  const changed = allSquads().flatMap(([, list]) => list).filter((p) => beforeDev.has(p.id) && JSON.stringify(p.ratings) !== beforeDev.get(p.id)).length;
  check('Sezon sonu: gelişim işlemi değer üretir (en az bir oyuncu değişir)', changed > 0, `değişen oyuncu ${changed}`);
  await checkWorld('Sezon sonu gelişimi sonrası');
  const devKitDup = allSquads().filter(([id, list]) => squadIssues(id, list).duplicateKits.length).map(([id]) => id);
  check('Sezon sonu sonrası her kadroda forma numaraları benzersiz', devKitDup.length === 0, devKitDup.join(', '));

  console.log(`\nTRANSFER BÜTÜNLÜĞÜ: ${passed} geçti, ${failures.length} kaldı`);
  void world0; void save;
} catch (error) {
  console.log('❌ beklenmeyen hata:', (error as Error).stack ?? String(error));
  failures.push('beklenmeyen hata');
} finally {
  root.unmount();
}
if (failures.length) process.exitCode = 1;
