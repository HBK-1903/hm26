// Pre-balance candidate snapshots, real provider transactions, save/reload and promotion.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { GameProvider, useGame } from '../src/store/game';
import { deleteSave, readSave, SAVE_VERSION, writeSave, type SaveBlob } from '../src/store/persist';
import { MarketScreen } from '../src/screens/Market';
import { ClubScreen } from '../src/screens/Club';
import { clubById } from '../src/data/clubs';
import { genYouthRegen } from '../src/data/gen';
import { generatedFreeWage, generatedYouthWage } from '../src/data/wageBalance';
import { audio } from '../src/audio/engine';
import type { Career, DemoFixture, Player } from '../src/types';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/wage-balance-before.json', import.meta.url), 'utf8'));
const career: Career = { slot: 3, manager: { name: 'Maaş Sürekliliği', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
type Snapshot = SaveBlob & Record<string, any>;
type Mode = 'none' | 'market' | 'club';
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));
const View: React.FC<{ mode: Mode }> = ({ mode }) => { game = useGame(); return mode === 'market' ? <MarketScreen /> : mode === 'club' ? <ClubScreen /> : null; };
const mount = async (mode: Mode, snapshot?: Snapshot, fresh = true, revision?: number) => { if (fresh) key++; await act(async () => root.render(<GameProvider key={key} career={career} snapshot={snapshot} initialUpdatedAt={revision}><View mode={mode} /></GameProvider>)); };
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error(`Kayıt başarısız: ${game.saveError}`); return (await readSave(career.slot))!; };
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const button = (text: string, within: ParentNode = document) => Array.from(within.querySelectorAll('button')).find((element) => (element.textContent ?? '').trim() === text) ?? null;
const click = async (element: HTMLButtonElement | null, label: string) => {
  if (!element || element.disabled) throw new Error(`Tıklanamadı: ${label}; body=${document.body.textContent?.slice(-1200)}`);
  await act(async () => element.click());
};
const clickId = (id: string) => click(q<HTMLButtonElement>(`[data-testid="${id}"]`), id);
const clickText = (text: string) => click(button(text), text);
const marketRow = (id: string) => q<HTMLElement>(`[data-testid="market-player"][data-player-id="${id}"]`);
const academyRow = (id: string) => q<HTMLElement>(`[data-testid="academy-candidate"][data-player-id="${id}"]`);
const oldFree: Player = fixture.legacyFreePreviousCycle;
const oldCurrent: Player = fixture.legacyFreeCurrentCycle;
const oldYouth: Player = fixture.legacyYouthSigned;
const academy: Player[] = fixture.legacyAcademyCandidates;
const signedFree: Player = { ...oldCurrent, clubId: career.clubId, contractYears: 3, wage: 321 };
const bosman: Player = { ...oldCurrent, id: 'bosman_legacy_test', name: 'Bosman Kaydı', clubId: 'FA', contractYears: 0, wage: 222 };
const signedAcademy = academy[1];
audio.setPrefs({ master: 0, fx: 0, crowd: 0, music: 0 });
try {
  await deleteSave(career.slot);
  await mount('none');
  const baseline = clone(game.snapshotForBackup() as Snapshot);
  const originalId = game.mySquad[0].id;
  const legacy = clone(baseline);
  legacy.version = 3;
  legacy.career.day = 10; legacy.day = 10;
  legacy.budget.wbExtra = 2;
  legacy.playerPatch[originalId] = { ...(legacy.playerPatch[originalId] ?? {}), wage: 777, contractYears: 2 };
  legacy.extraPlayers.push(signedFree, bosman);
  legacy.playerClub[signedFree.id] = career.clubId; legacy.playerClub[bosman.id] = 'FA';
  legacy.extraSquads[career.clubId] = [oldYouth, signedAcademy];
  legacy.career.pending.marketShortlist = [oldFree.id, signedFree.id, bosman.id];
  legacy.career.pending.marketShortlistPlayers = [oldFree, oldCurrent, bosman];
  legacy.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: academy, signed: [signedAcademy.id], passed: [academy[2].id], signingFees: { [signedAcademy.id]: 0.2 } };
  await act(async () => root.render(<></>));
  await writeSave(legacy);
  const readLegacy = (await readSave(career.slot))!;
  await mount('market', readLegacy.blob as Snapshot, true, readLegacy.meta.updatedAt);
  check('Eski v3 kariyer IndexedDB üzerinden açılır; kayıt sürümü değişmez', readLegacy.blob.version === SAVE_VERSION && SAVE_VERSION === 5 && game.career.day === 10);
  check('Mevcut, eski serbest imzası, eski genç ve Bosman ücretleri aynen korunur', game.playerOf(originalId)?.wage === 777
    && game.playerOf(signedFree.id)?.wage === 321 && game.playerOf(oldYouth.id)?.wage === oldYouth.wage
    && game.playerOf(signedAcademy.id)?.wage === signedAcademy.wage && game.playerOf(bosman.id)?.wage === 222);

  const shortlist = Array.from(document.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('Kısa Liste')) ?? null;
  await click(shortlist, 'Kısa Liste');
  const balancedBase = generatedFreeWage(oldFree.ratings.gen, 'gecit');
  check('Eski çevrimin kısa liste kartı yeni tabanı; kayıtlı oyuncu ve Bosman kendi maaşını gösterir',
    (marketRow(oldFree.id)?.textContent ?? '').includes(`Ücret referansı: ₺${balancedBase} bin/ay`)
    && (marketRow(signedFree.id)?.textContent ?? '').includes('Mevcut maaş: ₺321 bin/ay')
    && (marketRow(bosman.id)?.textContent ?? '').includes('Son maaş: ₺222 bin/ay'));
  check('Açmak anlık görüntüyü ve eski sözleşmeleri kayıt içinde sessizce değiştirmez',
    game.career.pending.marketShortlistPlayers?.find((p) => p.id === oldFree.id)?.wage === oldFree.wage
    && (await readSave(career.slot))?.blob.career.pending.marketShortlistPlayers?.find((p) => p.id === oldFree.id)?.wage === oldFree.wage
    && game.playerOf(signedFree.id)?.wage === 321);
  await click(marketRow(oldFree.id)?.querySelector<HTMLButtonElement>('button[aria-label$="karşılaştır"]') ?? null, 'Eski serbest karşılaştır');
  check('Karşılaştırma masası aynı düzeltilmiş tabanı kullanır', q('[data-testid="comparison-player-1"]')?.getAttribute('data-player-id') === oldFree.id
    && (q('[data-testid="comparison-table"]')?.textContent ?? '').includes(`₺${balancedBase} bin/ay`));
  await mount('none', readLegacy.blob as Snapshot, false); await mount('market', readLegacy.blob as Snapshot, false);
  await click(Array.from(document.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('Kısa Liste')) ?? null, 'Kısa Liste tekrar');
  await click(button('Teklif', marketRow(oldFree.id)!), 'Eski serbeste teklif');
  await clickId('transfer-send-seller');
  check('Eski kısa liste adayının sözleşme masası kartla aynı referansı gösterir', (q('[data-testid="transfer-wage-panel"]')?.textContent ?? '').includes(`Ücret referansı: ₺${balancedBase} bin/ay`));
  await clickText('5 yıl'); await clickText('Rotasyon');
  const acceptedWage = Number(q<HTMLInputElement>('input[aria-label="Aylık maaş teklifi"]')?.value);
  await clickId('transfer-reply-player-calm'); await clickId('transfer-send-player'); await clickId('transfer-review'); await clickId('transfer-sign');
  check('Eski kısa liste adayı yeni seçilen ücretle tek kez imzalanır', game.mySquad.filter((p) => p.id === oldFree.id).length === 1
    && game.playerOf(oldFree.id)?.wage === acceptedWage && acceptedWage < oldFree.wage);
  const afterFree = await save();
  await mount('club', afterFree.blob as Snapshot, true, afterFree.meta.updatedAt);
  check('Eski imzalar ve yeni serbest sözleşmesi gerçek kayıt/yüklemede korunur', game.playerOf(oldFree.id)?.wage === acceptedWage
    && game.playerOf(originalId)?.wage === 777 && game.playerOf(signedFree.id)?.wage === 321
    && game.playerOf(oldYouth.id)?.wage === oldYouth.wage && game.playerOf(bosman.id)?.wage === 222);

  await clickText('Akademi');
  const academyAsk = generatedYouthWage(academy[0].ratings.gen, 'gecit');
  check('Eski akademide bekleyen teklif düzelir; imzalanmış ve geçilmiş adayların değeri değişmez',
    (academyRow(academy[0].id)?.textContent ?? '').includes(`Maaş ₺${academyAsk} bin/ay`)
    && (academyRow(signedAcademy.id)?.textContent ?? '').includes(`Maaş ₺${signedAcademy.wage} bin/ay`)
    && (academyRow(academy[2].id)?.textContent ?? '').includes(`Maaş ₺${academy[2].wage} bin/ay`)
    && game.career.academyIntake?.candidates.find((p) => p.id === academy[0].id)?.wage === academy[0].wage);
  const academySign = Array.from(academyRow(academy[0].id)!.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('İmzala')) ?? null;
  await click(academySign, 'Eski akademi adayını imzala');
  check('Akademi ekranı ve store aynı güncel maaşla bir kez imzalar', game.playerOf(academy[0].id)?.wage === academyAsk
    && game.career.academyIntake?.signed.includes(academy[0].id) && game.career.academyIntake?.candidates.find((p) => p.id === academy[0].id)?.wage === academyAsk
    && game.transferLog.filter((item) => item.id === `academy-${academy[0].id}`).length === 1
    && game.inbox.some((item) => item.id === `aks-${academy[0].id}` && item.body.includes(`maaş ₺${academyAsk} bin/ay`)));
  const afterAcademy = await save();
  await mount('club', afterAcademy.blob as Snapshot, true, afterAcademy.meta.updatedAt); await clickText('Akademi');
  check('Akademide imzalanan yeni ücret ve daha önce imzalanan eski ücret kayıttan değişmeden açılır', game.playerOf(academy[0].id)?.wage === academyAsk
    && game.playerOf(signedAcademy.id)?.wage === signedAcademy.wage
    && (academyRow(academy[0].id)?.textContent ?? '').includes(`Maaş ₺${academyAsk} bin/ay`));

  // The UI and store must use the same integer-thousand cap at the exact
  // boundary; (1 + 0.001) * 1000 is 1000.9999999999999 in JavaScript.
  await mount('none', baseline);
  const boundary = clone(baseline);
  const boundaryCap = Math.round((clubById(career.clubId).wageBudget + 0.001) * 1000);
  const currentPayroll = game.mySquad.reduce((sum, player) => sum + player.wage, 0);
  const adjustmentPlayer = game.mySquad[0];
  const boundaryWage = adjustmentPlayer.wage + boundaryCap - academyAsk - currentPayroll;
  if (boundaryWage < 0) throw new Error('Akademi sınır fixture maaşı negatif');
  boundary.budget.wbExtra = 0.001;
  boundary.playerPatch[adjustmentPlayer.id] = { ...(boundary.playerPatch[adjustmentPlayer.id] ?? {}), wage: boundaryWage };
  boundary.career.day = 10; boundary.day = 10;
  boundary.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: [academy[0]], signed: [], passed: [], signingFees: {} };
  await mount('club', boundary); await clickText('Akademi');
  const boundaryButton = Array.from(academyRow(academy[0].id)!.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('İmzala'));
  const boundaryEnabled = !!boundaryButton && !boundaryButton.disabled;
  if (boundaryEnabled) await click(boundaryButton ?? null, 'Sınırdaki akademi imzası');
  const boundarySigned = game.playerOf(academy[0].id)?.wage === academyAsk && game.career.academyIntake?.signed.includes(academy[0].id);
  check('Akademide tam binlik maaş sınırında UI üzerinden imza gerçekleşir', boundaryEnabled && boundarySigned,
    `bordro+teklif=${currentPayroll + boundaryWage - adjustmentPlayer.wage + academyAsk}, tavan=${boundaryCap}, UI=${boundaryEnabled}, imza=${!!boundarySigned}`);
  const overBoundary = clone(boundary);
  overBoundary.playerPatch[adjustmentPlayer.id].wage = boundaryWage + 1;
  await mount('club', overBoundary); await clickText('Akademi');
  const overButton = Array.from(academyRow(academy[0].id)!.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('İmzala'));
  let overResult!: ReturnType<typeof game.signAcademyCandidate>;
  await act(async () => { overResult = game.signAcademyCandidate(academy[0].id); });
  check('Akademide tavan 1 bin aşılınca hem UI hem store imzayı reddeder', !!overButton?.disabled && !overResult.ok && !game.playerOf(academy[0].id),
    `bordro+teklif=${boundaryCap + 1}, tavan=${boundaryCap}`);

  const collision = clone(afterAcademy.blob as Snapshot);
  const elsewhere = { ...academy[3], clubId: 'manisa_spil', wage: 145 };
  collision.extraPlayers.push(elsewhere); collision.playerClub[elsewhere.id] = elsewhere.clubId;
  await mount('club', collision); await clickText('Akademi');
  const duplicateButton = Array.from(academyRow(elsewhere.id)!.querySelectorAll('button')).find((item) => (item.textContent ?? '').startsWith('İmzala'));
  let duplicate!: ReturnType<typeof game.signAcademyCandidate>;
  await act(async () => { duplicate = game.signAcademyCandidate(elsewhere.id); });
  check('Zaten başka kulüpte kayıtlı eski akademi adayı UI ve store’da yeniden imzalanamaz', !!duplicateButton?.disabled && !duplicate.ok
    && game.playerOf(elsewhere.id)?.clubId === elsewhere.clubId && game.playerOf(elsewhere.id)?.wage === 145);

  // Controlled season closure; supplied results and table ordering are test inputs.
  await mount('none', baseline);
  const promoted = clone(baseline);
  for (const player of Object.values(game.squads).flat()) promoted.playerPatch[player.id] = { ...(promoted.playerPatch[player.id] ?? {}), age: 25, contractYears: 3 };
  game.mySquad.slice(0, 7).forEach((player) => { promoted.playerPatch[player.id].contractYears = 1; });
  const ownRow = promoted.table.gecit.find((row: any) => row.clubId === career.clubId);
  promoted.table.gecit = [ownRow, ...promoted.table.gecit.filter((row: any) => row.clubId !== career.clubId)];
  promoted.career.day = 300; promoted.day = 300;
  promoted.fixtures = promoted.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  promoted.friendlies = promoted.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  promoted.cup.fixtures = promoted.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  promoted.cup.champion = 'manisa_spil'; promoted.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: 'manisa_spil', awayId: career.clubId, hg: 1, ag: 0, winner: 'manisa_spil' }] }];
  promoted.international.cups = promoted.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil' }));
  await mount('none', promoted);
  let closure!: ReturnType<typeof game.advanceDay>;
  await act(async () => { closure = game.advanceDay(); });
  const expectedYouth = genYouthRegen(clubById(career.clubId), career.seed, 2, 0, 'zirve');
  check('Kontrollü terfi sonrası gerçek sezon takviyesinin ücreti yeni ligle hesaplanır', !closure.blocked && game.seasonNo === 2 && game.myLeague === 'zirve'
    && game.playerOf(expectedYouth.id)?.wage === expectedYouth.wage && expectedYouth.wage === generatedYouthWage(expectedYouth.ratings.gen, 'zirve'), `ücret=${game.playerOf(expectedYouth.id)?.wage}`);
  const promotedSave = await save(); await mount('none', promotedSave.blob as Snapshot, true, promotedSave.meta.updatedAt);
  check('Terfi sonrası genç sözleşmesi kayıt/yüklemede aynen korunur', game.myLeague === 'zirve' && game.playerOf(expectedYouth.id)?.wage === expectedYouth.wage);
  const daySeven = clone(promotedSave.blob as Snapshot); daySeven.career.day = 7; daySeven.day = 7;
  const playedBefore = (f: DemoFixture) => f.day <= 7 ? { ...f, played: true, hg: 0, ag: 0 } : f;
  daySeven.fixtures = daySeven.fixtures.map(playedBefore); daySeven.friendlies = daySeven.friendlies.map(playedBefore); daySeven.cup.fixtures = daySeven.cup.fixtures.map(playedBefore);
  await mount('none', daySeven);
  let advance!: ReturnType<typeof game.advanceDay>;
  await act(async () => { advance = game.advanceDay(); });
  const intake = game.career.academyIntake;
  check('Terfiden sonra gün 8 akademisinin gerçek yeni adayları güncel lig ücretindedir', !advance.blocked && game.career.day === 8 && !!intake?.candidates.length
    && intake.candidates.every((p) => p.wage === generatedYouthWage(p.ratings.gen, 'zirve')));
} catch (error) {
  failures.push('Beklenmeyen entegrasyon hatası');
  console.error('❌ Beklenmeyen entegrasyon hatası:', error);
} finally {
  await act(async () => root.unmount());
}
console.log(`\nWAGE-CONTINUITY: ${passed}/${passed + failures.length}`);
if (failures.length) process.exitCode = 1;
