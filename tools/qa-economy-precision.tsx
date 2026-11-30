// Budget transactions retain the thousandth-of-a-million precision used by signing bonuses.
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
import { academySigningFeeM } from '../src/data/academy';
import { balanceM } from '../src/data/clubDevelopment';
import { clubById } from '../src/data/clubs';
import type { Career, DemoFixture, TableRow } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Finans Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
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
  baseline.budget.tb = 1.003;
  const ownPlayer = game.mySquad[0];
  let decision!: ReturnType<typeof game.requestBoardBudget>;
  await mount(baseline); await act(async () => { decision = game.requestBoardBudget(); });
  check('Reddedilen yönetim talebi küsuratlı bakiyeyi değiştirmez', decision.ok && !decision.approved && game.budget.tb === 1.003);

  const approved = clone(baseline); approved.career.day = 60; approved.day = 60; approved.career.boardConfidence = 70;
  approved.table.gecit = approved.table.gecit.map((row: TableRow) => row.clubId === career.clubId
    ? { ...row, p: 4, pts: 12, gf: 8, ga: 1 } : { ...row, p: 4, pts: 0, gf: 1, ga: 8 });
  await mount(approved); await act(async () => { decision = game.requestBoardBudget(); });
  check('Onaylanan yönetim kaynağı mevcut küsuratı koruyarak eklenir', decision.ok && decision.approved && game.budget.tb === balanceM(1.003 + decision.amount!));

  const culture = clone(baseline);
  culture.career.pendingCultureIssue = { id: 'culture-precision', kind: 'community', day: 1, headline: 'Test', body: 'Test' };
  await mount(culture);
  let choice!: ReturnType<typeof game.resolveCultureIssue>;
  await act(async () => { choice = game.resolveCultureIssue('culture-precision', 'defer'); });
  check('Bedelsiz kulüp kararı bakiyeyi yuvarlayıp değiştirmez', choice.ok && game.budget.tb === 1.003);
  await mount(culture); await act(async () => { choice = game.resolveCultureIssue('culture-precision', 'open_day'); });
  check('Ücretli kulüp kararı tam maliyeti düşer, bakiye hassasiyetini korur', choice.ok && game.budget.tb === 0.883);

  const injured = clone(baseline);
  injured.playerPatch[ownPlayer.id] = { injuredDays: 25, injury: { type: 'adale_gerilmesi', name: 'Kas', daysRemaining: 25, severity: 'orta', canPlayWithRisk: true } };
  await mount(injured);
  let firstClinic!: ReturnType<typeof game.clinicTreat>, secondClinic!: ReturnType<typeof game.clinicTreat>;
  await act(async () => { firstClinic = game.clinicTreat(ownPlayer.id); secondClinic = game.clinicTreat(ownPlayer.id); });
  check('Klinik bedeli bir kez düşer ve küsurat korunur', firstClinic.ok && !secondClinic.ok && game.budget.tb === 0.703);

  await mount(baseline);
  const academy = clone(baseline); academy.career.day = 8; academy.day = 8;
  const fillers = Array.from({ length: 29 - game.mySquad.length }, (_, i) => ({ ...ownPlayer, id: `academy-fill-${i}`, name: `Dolgu ${i}`, wage: 0 }));
  const candidates = [0, 1].map((i) => ({ ...ownPlayer, id: `academy-candidate-${i}`, name: `Aday ${i}`, age: 17, wage: 1, potential: 78 }));
  academy.extraSquads[career.clubId] = fillers;
  academy.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 2, candidates, signed: [], passed: [] };
  await mount(academy);
  let first!: ReturnType<typeof game.signAcademyCandidate>, second!: ReturnType<typeof game.signAcademyCandidate>;
  await act(async () => { first = game.signAcademyCandidate(candidates[0].id); second = game.signAcademyCandidate(candidates[1].id); });
  const afterFee = balanceM(1.003 - academySigningFeeM(candidates[0], 2));
  check('Akademi kayıt bedeli küsuratı korur; aynı gruptaki ikinci imza son kadro yerini aşamaz', first.ok && !second.ok && game.mySquad.length === 30 && game.budget.tb === afterFee);
  const persisted = await save(); await mount(persisted);
  check('Akademi bakiyesi ve tek oyuncu kayıt/yüklemede korunur', game.budget.tb === afterFee && game.mySquad.filter((p) => p.id.startsWith('academy-candidate-')).length === 1);

  await mount(baseline);
  const target = game.squads.manisa_spil.find((player) => !player.foreign)!;
  let purchase!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { purchase = game.buyPlayer(target, 0.1, target.wage); });
  check('Oyuncu alımı küsuratlı bakiyeden tam bedeli düşer', purchase.ok && game.budget.tb === 0.903);
  const bought = await save(); await mount(bought);
  check('Transfer sonrası küsuratlı bakiye ve oyuncu kayıt/yüklemede korunur', game.budget.tb === 0.903 && game.mySquad.some((p) => p.id === target.id));

  const month = clone(baseline); month.career.day = 29; month.day = 29;
  const past = (f: DemoFixture) => f.day <= 29 ? { ...f, played: true, hg: 0, ag: 0 } : f;
  month.fixtures = month.fixtures.map(past); month.friendlies = month.friendlies.map(past); month.cup.fixtures = month.cup.fixtures.map(past);
  await mount(month);
  const club = clubById(career.clubId);
  const payroll = game.mySquad.reduce((sum, player) => sum + player.wage, 0) / 1000;
  const facilities = game.career.clubFacilities ?? club.facilities;
  const facilityCost = Object.values(facilities).reduce((sum, level) => sum + level * 0.03, 0);
  const net = Math.round((club.strength * 0.018 - payroll - facilityCost) * 1000) / 1000;
  let day!: ReturnType<typeof game.advanceDay>;
  await act(async () => { day = game.advanceDay(); });
  const financeReport = game.inbox.find((item) => item.id === 'fin-30');
  check('Aylık gelir-gider kaydı ve maaş kalemi ₺0,001M hassasiyetini korur', !day.blocked && game.budget.tb === balanceM(1.003 + net)
    && (financeReport?.body ?? '').includes(`Maaş: ₺${payroll.toFixed(3)}M`)
    && (financeReport?.body ?? '').includes(`Sponsorluk: ₺${(club.strength * 0.018).toFixed(3)}M`));
  const monthSave = await save(); await mount(monthSave);
  check('Aylık finans bakiyesi yeniden açıldığında da aynıdır', game.budget.tb === balanceM(1.003 + net));

  // A signing and day advance may be grouped before React renders again. The
  // financial transaction must see the actual current squad, not a stale UI closure.
  await mount(month);
  const netWithSigning = Math.round((club.strength * 0.018 - payroll - target.wage / 1000 - facilityCost) * 1000) / 1000;
  let monthPurchase!: ReturnType<typeof game.buyPlayer>, sameBatchDay!: ReturnType<typeof game.advanceDay>;
  await act(async () => {
    monthPurchase = game.buyPlayer(target, 0.1, target.wage);
    sameBatchDay = game.advanceDay();
  });
  check('Aynı işlem grubunda imza sonrası ay sonu yeni maaşı da öder', monthPurchase.ok && !sameBatchDay.blocked
    && game.budget.tb === balanceM(1.003 - 0.1 + netWithSigning),
  `oyuncu=${target.wage}B/ay · beklenen=${balanceM(1.003 - 0.1 + netWithSigning)}M · gerçek=${game.budget.tb}M`);

  const season = clone(baseline); season.career.day = 300; season.day = 300;
  season.fixtures = season.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  season.friendlies = season.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  season.cup.fixtures = season.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  season.cup.champion = 'manisa_spil'; season.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: 'manisa_spil', awayId: career.clubId, hg: 1, ag: 0, winner: 'manisa_spil' }] }];
  season.international.cups = season.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil' }));
  season.table.gecit = season.table.gecit.map((row: TableRow) => ({ ...row, p: 22, pts: row.clubId === career.clubId ? 60 : 10 })).sort((a: TableRow, b: TableRow) => b.pts - a.pts);
  await mount(season); await act(async () => { day = game.advanceDay(); });
  check('Sezon ödülü küsuratlı bakiye kaybolmadan eklenir', !day.blocked && game.seasonNo === 2 && game.budget.tb === 10.003);
  const seasonSave = await save(); await mount(seasonSave);
  check('Sezon ödülü ve küsuratlı bakiye kayıt/yüklemede korunur', game.seasonNo === 2 && game.budget.tb === 10.003);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nECONOMY-PRECISION: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
