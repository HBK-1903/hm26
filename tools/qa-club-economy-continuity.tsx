// Real provider, UI and isolated IndexedDB: legacy money, cap enforcement,
// budget transfers and controlled league transitions. No natural season is simulated.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { deleteSave, readSave, SAVE_VERSION, writeSave, type SaveBlob } from '../src/store/persist';
import { ClubScreen } from '../src/screens/Club';
import { Hub } from '../src/screens/Hub';
import { clubById } from '../src/data/clubs';
import { leagueWageBudgetB } from '../src/data/clubEconomy';
import { balanceM } from '../src/data/clubDevelopment';
import { genFreeAgent } from '../src/data/gen';
import { clubAcceptsLoan, loanWage } from '../src/data/market';
import type { Career, DemoFixture, Player } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Kulüp Ekonomi Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
type Snapshot = SaveBlob & Record<string, any>;
type Mode = 'none' | 'club' | 'hub';
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const View: React.FC<{ mode: Mode }> = ({ mode }) => { game = useGame(); return mode === 'club' ? <ClubScreen /> : mode === 'hub' ? <Hub go={() => {}} /> : null; };
const mount = async (mode: Mode, snapshot?: Snapshot, revision?: number) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot} initialUpdatedAt={revision}><View mode={mode} /></GameProvider>)); };
const snap = () => clone(game.snapshotForBackup() as Snapshot);
const save = async () => { let ok = false; await act(async () => { ok = await game.saveNow(); }); if (!ok) throw new Error(`Kayıt başarısız: ${game.saveError}`); return (await readSave(career.slot))!; };
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const btn = (text: string) => Array.from(document.querySelectorAll('button')).find((el) => (el.textContent ?? '').trim() === text) ?? null;
const clickText = async (text: string) => { const el = btn(text); if (!el || el.disabled) throw new Error(`Düğme yok/devre dışı: ${text}`); await act(async () => el.click()); };
const payrollB = () => game.mySquad.reduce((sum, p) => sum + p.wage, 0);
// Independent expected maintenance rate rather than importing production logic.
const facilitiesB = () => Object.values(game.career.clubFacilities ?? clubById(career.clubId).facilities).reduce((sum, value) => sum + value * 30, 0);
const markPast = (f: DemoFixture) => f.day <= 29 ? { ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 } : f;
const monthEnd = (source: Snapshot) => {
  const s = clone(source); s.career.day = 29; s.career.week = 5; s.day = 29;
  s.career.pendingCultureIssue = undefined;
  s.fixtures = s.fixtures.map(markPast); s.friendlies = s.friendlies.map(markPast); s.cup.fixtures = s.cup.fixtures.map(markPast);
  return s;
};
const finishSeason = (source: Snapshot, league: 'gecit' | 'zirve', placement: 'first' | 'last') => {
  const s = clone(source); s.career.day = 300; s.day = 300; s.career.pendingCultureIssue = undefined;
  s.fixtures = s.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: f.hg ?? 0, ag: f.ag ?? 0 }));
  s.friendlies = s.friendlies.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.fixtures = s.cup.fixtures.map((f: DemoFixture) => ({ ...f, played: true, hg: 0, ag: 0 }));
  s.cup.champion = 'manisa_spil'; s.cup.rounds = [{ name: 'Final', day: 300, played: true, ties: [{ id: 'final', homeId: 'manisa_spil', awayId: career.clubId, hg: 1, ag: 0, winner: 'manisa_spil' }] }];
  s.international.cups = s.international.cups.map((cup: any) => ({ ...cup, champion: 'manisa_spil' }));
  const own = s.table[league].find((row: any) => row.clubId === career.clubId);
  const others = s.table[league].filter((row: any) => row.clubId !== career.clubId);
  s.table[league] = placement === 'first' ? [own, ...others] : [...others, own];
  return s;
};

try {
  await deleteSave(career.slot); await mount('none');
  const baseline = snap();
  const original = game.mySquad[0];
  const initialPayroll = payrollB();
  const club = clubById(career.clubId);
  const target = game.squads.manisa_spil.find((p) => !p.foreign)!;
  const loanTarget = Object.entries(game.squads).flatMap(([id, players]) => id === career.clubId ? [] : players)
    .find((p) => !p.foreign && !!game.squads[p.clubId] && clubAcceptsLoan(clubById(p.clubId).strength, game.squads[p.clubId].length, p, false));
  if (!target || !loanTarget || loanWage(loanTarget) <= 0) throw new Error('Test için kulüplü veya kiralık yerli aday yok');
  const free = { ...genFreeAgent(831, 'gecit', 2, 'FA'), id: 'economy-free-test', clubId: 'FA', foreign: false, wage: 10 };
  const candidate: Player = { ...original, id: 'economy-academy-test', name: 'Ekonomi Genç', age: 17, wage: 10 };

  // A v3-shaped synthetic career goes through the existing IndexedDB migration;
  // neither its historical balance nor signed wage is repriced on opening.
  const legacy = clone(baseline); legacy.version = 3; legacy.career.day = 10; legacy.day = 10;
  legacy.budget = { tb: 30.321, wbExtra: 0.125 };
  const historicalReport = 'Sponsorluk: ₺0.792M · Maaş: ₺1.720M · Tesis: ₺0.600M · Net: −₺1.528M.';
  legacy.inbox.unshift({ id: 'historical-finance', kind: 'yonetim', title: 'Eski finans raporu', body: historicalReport, day: 30, read: true });
  legacy.playerPatch[original.id] = { ...(legacy.playerPatch[original.id] ?? {}), wage: 1720, contractYears: 2 };
  legacy.career.academyIntake = { day: 8, expiresDay: 18, seasonNo: 1, academyLevel: 3, candidates: [candidate], signed: [], passed: [] };
  await act(async () => root.render(<></>)); await writeSave(legacy);
  const readLegacy = (await readSave(career.slot))!;
  await mount('club', readLegacy.blob as Snapshot, readLegacy.meta.updatedAt);
  await clickText('Finans');
  const legacyPayroll = payrollB();
  const capB = 1125;
  check('Sentetik eski kayıt göç ve açılışta para, maaş, sözleşme ve eski aktarımı korur',
    SAVE_VERSION === 5 && readLegacy.blob.version === 5 && game.budget.tb === 30.321 && game.budget.wbExtra === 0.125
    && game.playerOf(original.id)?.wage === 1720 && game.playerOf(original.id)?.contractYears === 2
    && Math.round((game.myClub.wageBudget + game.budget.wbExtra!) * 1000) === capB
    && (await readSave(career.slot))?.blob.budget.tb === 30.321);
  check('Eski aylık finans raporu yeni oranlarla geriye dönük yeniden yazılmaz',
    game.inbox.find((m) => m.id === 'historical-finance')?.body === historicalReport
    && readLegacy.blob.inbox.find((m) => m.id === 'historical-finance')?.body === historicalReport);
  const budgetCard = q('[data-testid="wage-budget-card"]')?.textContent ?? '';
  const projection = q('[data-testid="monthly-finance-projection"]')?.textContent ?? '';
  const oldNetB = 1188 - legacyPayroll - facilitiesB();
  check('Aşım, tavan/bordro ve kasanın düşeceği aylık öngörü aynı tutarlarla açık',
    legacyPayroll > capB && budgetCard.includes(`₺${(legacyPayroll / 1000).toFixed(3)}M`) && budgetCard.includes('₺1.125M')
    && budgetCard.includes(`Tavan aşımı: ₺${((legacyPayroll - capB) / 1000).toFixed(3)}M/ay`)
    && projection.includes('₺1.188M') && projection.includes(`₺${(legacyPayroll / 1000).toFixed(3)}M`)
    && projection.includes(`₺${(Math.abs(oldNetB) / 1000).toFixed(3)}M`)
    && oldNetB < 0 && projection.includes('Maaş tavanı para değildir'));
  check('Yönetim FFP değerlendirmesi ekrandaki tavanı kullanır', game.boardBudgetRequest.ffp.status === 'breach'
    && Math.abs(game.boardBudgetRequest.ffp.payrollRatio - legacyPayroll / capB) < 1e-10);

  let purchase!: ReturnType<typeof game.buyPlayer>, loan!: ReturnType<typeof game.loanIn>, academy!: ReturnType<typeof game.signAcademyCandidate>;
  await act(async () => { purchase = game.buyPlayer(free, 0, 1); loan = game.loanIn(loanTarget); academy = game.signAcademyCandidate(candidate.id); });
  check('Aşımdayken yeni imza, kiralık ve akademi bordroyu büyütemez', !purchase.ok && !loan.ok && !academy.ok
    && /maaş/i.test(purchase.reason ?? '') && /maaş/i.test(loan.reason ?? '') && /maaş/i.test(academy.reason ?? '') && payrollB() === legacyPayroll);
  const equalQuote = game.quoteRenewal(original.id, 3, { wage: 1720, tone: 'calm' });
  const moreQuote = game.quoteRenewal(original.id, 3, { wage: 1721, tone: 'calm' });
  check('Aşımda yenileme eski maaşı aşamaz; gerçek oyuncu yanıtı ayrıca değerlendirilir', equalQuote.ok && !moreQuote.ok && /maaş/i.test(moreQuote.reason ?? ''));
  await act(async () => { purchase = game.buyPlayer(target, 0, 1721, 3, 'ilk11', original.id); });
  check('Aşımdayken takas çıkandan 1 bin fazla maaş getiremez', !purchase.ok && /maaş/i.test(purchase.reason ?? '') && payrollB() === legacyPayroll);
  await act(async () => { purchase = game.buyPlayer(target, 0, 1720, 3, 'ilk11', original.id); });
  check('Aşımda takas aynı bordro ile mümkün ve kayıtlı çıkış ücreti korunur', purchase.ok && payrollB() === legacyPayroll
    && game.playerOf(target.id)?.wage === 1720 && game.playerOf(original.id)?.wage === 1720);

  // Even a one-thousand overrun must not disappear behind a rounded 100%.
  const tiny = clone(baseline); tiny.budget.wbExtra = 0.001;
  tiny.playerPatch[original.id] = { ...(tiny.playerPatch[original.id] ?? {}), wage: original.wage + (1002 - initialPayroll) };
  await mount('club', tiny); await clickText('Finans');
  check('Tavanı yalnız 1 bin aşan kayıt finans ekranında açıkça işaretlenir',
    (q('[data-testid="wage-headroom"]')?.textContent ?? '').includes('Tavan aşımı: ₺0.001M/ay')
    && (q('[data-testid="wage-usage-percent"]')?.textContent ?? '').includes('%100,10')
    && q('[role="progressbar"][aria-label="Maaş bütçesi kullanımı"]')?.getAttribute('aria-valuetext')?.includes('tavan aşıldı'));
  await mount('hub', tiny);
  check('Ana merkez de aynı küçük aşımı gizlemez', (q('[data-testid="hub-wage-usage"]')?.textContent ?? '').includes('Tavan aşıldı')
    && (q('[data-testid="hub-wage-usage"]')?.textContent ?? '').includes('%100,10'));

  // One selection is one transaction, including two clicks in one React batch.
  const transfer = clone(baseline); transfer.budget = { tb: 3.003 };
  await mount('club', transfer); await clickText('Finans');
  const slider = q<HTMLInputElement>('input[aria-label="Maaş tavanına aktarılacak transfer bütçesi"]');
  if (!slider) throw new Error('Maaş bütçesi aktarım kaydırıcısı yok');
  await act(async () => { slider.value = '1'; Simulate.change(slider); });
  const confirm = btn('Aktarımı Onayla'); if (!confirm || confirm.disabled) throw new Error('Aktarım onayı devre dışı');
  await act(async () => { confirm.click(); confirm.click(); });
  check('Çift tık tek kez kasa harcar, tavanı artırır ve tek haber üretir', game.budget.tb === 2.003 && game.budget.wbExtra === 0.05
    && game.inbox.filter((item) => item.title === 'Bütçe aktarımı onaylandı').length === 1
    && game.inbox[0].body.includes('otomatik bitişi yoktur') && game.inbox[0].body.includes('maaşlar her ay kasadan ayrıca'));
  await act(async () => { slider.value = '1'; Simulate.change(slider); });
  const second = btn('Aktarımı Onayla'); if (!second || second.disabled) throw new Error('İkinci seçim onaylanamıyor');
  await act(async () => { second.click(); });
  check('Yeni bilinçli seçim ikinci ayrı işleme izin verir ve haber kimlikleri çakışmaz', game.budget.tb === 1.003 && game.budget.wbExtra === 0.1
    && new Set(game.inbox.filter((item) => item.title === 'Bütçe aktarımı onaylandı').map((item) => item.id)).size === 2);
  const transferSave = await save(); await mount('club', transferSave.blob as Snapshot, transferSave.meta.updatedAt); await clickText('Finans');
  check('Aktarım kasası, tavanı ve iki haber gerçek kayıt/yüklemede korunur', game.budget.tb === 1.003 && game.budget.wbExtra === 0.1
    && game.inbox.filter((item) => item.title === 'Bütçe aktarımı onaylandı').length === 2
    && (q('[data-testid="wage-budget-card"]')?.textContent ?? '').includes('Tavan: ₺1.100M'));
  let invalid!: ReturnType<typeof game.transferToWageBudget>;
  const invalidAmounts = [NaN, -1, 0, 0.05, 5.1];
  await act(async () => { for (const amount of invalidAmounts) { invalid = game.transferToWageBudget(amount); if (invalid.ok) failures.push(`Geçersiz tutar kabul edildi: ${amount}`); } });
  await act(async () => { invalid = game.transferToWageBudget(0.1); });
  check('Geçersiz aktarım ve kasada ₺1M bırakmayan aktarım hiçbir şeyi değiştirmez', !invalid.ok && game.budget.tb === 1.003
    && game.budget.wbExtra === 0.1 && game.inbox.filter((item) => item.title === 'Bütçe aktarımı onaylandı').length === 2);
  await mount('none', transfer);
  await act(async () => { game.setBudget((budget) => ({ ...budget, tb: 1.003 })); invalid = game.transferToWageBudget(1); });
  check('Aktarım aynı batch içindeki güncel kasayı kontrol eder, sahte haber üretmez', !invalid.ok && game.budget.tb === 1.003
    && (game.budget.wbExtra ?? 0) === 0 && !game.inbox.some((item) => item.title === 'Bütçe aktarımı onaylandı'));
  const unemployed = clone(transfer); unemployed.career.jobSearch = { sinceDay: 1, offers: ['manisa_spil'], firedFrom: career.clubId, firedFromLeague: 'gecit', reason: 'Test' };
  await mount('club', unemployed); await clickText('Finans');
  await act(async () => { invalid = game.transferToWageBudget(1); });
  check('İşsizken aktarım ekranı ve işlem kapalı; sahte haber veya para hareketi yok', !!q<HTMLInputElement>('input[aria-label="Maaş tavanına aktarılacak transfer bütçesi"]')?.disabled
    && !invalid.ok && game.budget.tb === 3.003 && !game.inbox.some((item) => item.title === 'Bütçe aktarımı onaylandı'));

  // Controlled results force promotion. The original contract and saved cash
  // are never rewritten; only the existing season prize is added at closure.
  await mount('none', baseline);
  const promoted = clone(baseline); promoted.budget = { tb: 5.003, wbExtra: 0.125 };
  for (const p of Object.values(game.squads).flat()) promoted.playerPatch[p.id] = { ...(promoted.playerPatch[p.id] ?? {}), age: 25, contractYears: 3 };
  promoted.playerPatch[original.id].wage = 78;
  await mount('none', finishSeason(promoted, 'gecit', 'first'));
  let day!: ReturnType<typeof game.advanceDay>;
  await act(async () => { day = game.advanceDay(); });
  check('Gerçek sezon kapanışında terfi, lig tavanı ve önceki sözleşme birlikte korunur', !day.blocked && game.seasonNo === 2 && game.myLeague === 'zirve'
    && Math.round(game.myClub.wageBudget * 1000) === 3100 && game.budget.wbExtra === 0.125 && game.budget.tb === 14.003
    && game.playerOf(original.id)?.wage === 78 && game.playerOf(original.id)?.contractYears === 2);
  const promotedSave = await save(); await mount('club', promotedSave.blob as Snapshot, promotedSave.meta.updatedAt); await clickText('Finans');
  check('Terfi kayıttan açıldığında lig payı ve tavan aynı görünür', game.myLeague === 'zirve' && game.playerOf(original.id)?.wage === 78
    && (q('[data-testid="wage-budget-card"]')?.textContent ?? '').includes('Tavan: ₺3.225M')
    && (q('[data-testid="wage-budget-card"]')?.textContent ?? '').includes('lig payı +₺2.100M')
    && (q('[data-testid="monthly-finance-projection"]')?.textContent ?? '').includes('₺1.848M'));
  await mount('club', monthEnd(promotedSave.blob as Snapshot)); await clickText('Finans');
  const promoPayroll = payrollB(), promoFacilities = facilitiesB(), promoNet = 1848 - promoPayroll - promoFacilities, promoCash = game.budget.tb;
  check('Terfi sonrası aylık öngörü gerçek kadro ve tesislerle yeni lig sponsorunu gösterir',
    (q('[data-testid="monthly-finance-projection"]')?.textContent ?? '').includes(`₺${(promoPayroll / 1000).toFixed(3)}M`)
    && (q('[data-testid="monthly-finance-projection"]')?.textContent ?? '').includes(`₺${(Math.abs(promoNet) / 1000).toFixed(3)}M`));
  await act(async () => { day = game.advanceDay(); });
  check('Terfi sonrası ilk ay hesaplanan net kasaya tam işlenir', !day.blocked && game.budget.tb === balanceM(promoCash + promoNet / 1000)
    && (game.inbox.find((m) => m.id === 'fin-30')?.body ?? '').includes('Sponsorluk: ₺1.848M'));
  const afterPromotedMonth = await save();

  // Demotion removes the promoted league increment but not existing contracts.
  const demote = clone(afterPromotedMonth.blob as Snapshot);
  for (const p of Object.values(game.squads).flat()) demote.playerPatch[p.id] = { ...(demote.playerPatch[p.id] ?? {}), age: 25, contractYears: 3 };
  demote.playerPatch[original.id].wage = 1720;
  await mount('none', finishSeason(demote, 'zirve', 'last'));
  const preDemotionCash = game.budget.tb;
  await act(async () => { day = game.advanceDay(); });
  check('Düşüşte lig payı azalır, taban ve eski yüksek kontrat geriye dönük değiştirilmez', !day.blocked && game.seasonNo === 3 && game.myLeague === 'gecit'
    && Math.round(game.myClub.wageBudget * 1000) === leagueWageBudgetB(club, 'gecit') && game.budget.wbExtra === 0.125
    && game.budget.tb === balanceM(preDemotionCash + 2) && game.playerOf(original.id)?.wage === 1720 && game.boardBudgetRequest.ffp.status === 'breach');
  const demotedSave = await save(); await mount('club', demotedSave.blob as Snapshot, demotedSave.meta.updatedAt); await clickText('Finans');
  check('Düşmüş kulüp, aşım ve eski kontrat kayıt/yüklemede aynı kalır', game.myLeague === 'gecit' && game.playerOf(original.id)?.wage === 1720
    && (q('[data-testid="wage-headroom"]')?.textContent ?? '').includes('Tavan aşımı')
    && (q('[data-testid="monthly-finance-projection"]')?.textContent ?? '').includes('₺1.188M'));
  const debt = monthEnd(demotedSave.blob as Snapshot); debt.budget.tb = 0.003;
  await mount('club', debt); await clickText('Finans');
  const debtPayroll = payrollB(), debtNet = 1188 - debtPayroll - facilitiesB();
  await act(async () => { day = game.advanceDay(); });
  check('Düşüş sonrası aylık sponsor düşer, eski maaş ödenir ve gerçek negatif kasa gizlenmez', !day.blocked && debtNet < 0
    && game.budget.tb === balanceM(0.003 + debtNet / 1000) && game.budget.tb < 0
    && (game.inbox.find((m) => m.id === 'fin-30')?.body ?? '').includes(`Maaş: ₺${(debtPayroll / 1000).toFixed(3)}M`)
    && (game.inbox.find((m) => m.id === 'fin-30')?.body ?? '').includes('Sponsorluk: ₺1.188M')
    && day.summary.some((line) => line.includes('kasa negatif')));
  check('FFP incelemesi aynı güncel aşımı kullanır', game.career.pendingCultureIssue?.kind === 'ffp'
    && game.boardBudgetRequest.ffp.status === 'breach' && (game.career.pendingCultureIssue?.body ?? '').includes(`%${Math.round(game.boardBudgetRequest.ffp.payrollRatio * 100)}`));
  await act(async () => { purchase = game.buyPlayer(free, 0, 1); });
  check('Negatif kasa bedelsiz imzada bile transferi sınırlar', !purchase.ok && /transfer bütçesi/i.test(purchase.reason ?? ''));
  const debtSave = await save(); await mount('club', debtSave.blob as Snapshot, debtSave.meta.updatedAt);
  check('Negatif kasa ve eski kontrat kayıt/yüklemede yuvarlanmadan korunur', game.budget.tb === balanceM(0.003 + debtNet / 1000)
    && game.playerOf(original.id)?.wage === 1720 && game.career.pendingCultureIssue?.kind === 'ffp');
  await clickText('Kültür');
  const optionButton = (text: string) => Array.from(document.querySelectorAll('div')).find((el) => el.textContent === text)?.parentElement?.querySelector<HTMLButtonElement>('button') ?? null;
  const appeal = optionButton('Kurula itiraz et'), audit = optionButton('Bağımsız mali denetim');
  if (!appeal || !audit) throw new Error('Mali inceleme seçenekleri bulunamadı');
  const freeEnabled = !appeal.disabled, paidDisabled = audit.disabled, balanceBeforeDecision = game.budget.tb;
  const issueId = game.career.pendingCultureIssue!.id;
  const confidenceBefore = game.career.boardConfidence ?? 70;
  let paidDecision!: ReturnType<typeof game.resolveCultureIssue>;
  await act(async () => { paidDecision = game.resolveCultureIssue(issueId, 'audit'); });
  check('Negatif kasada ücretli FFP denetimi UI ve store tarafından engellenir', paidDisabled && !paidDecision.ok
    && /bütçesi yetersiz/.test(paidDecision.reason ?? '') && game.career.pendingCultureIssue?.id === issueId && game.budget.tb === balanceBeforeDecision);
  if (freeEnabled) await act(async () => { appeal.click(); });
  check('Negatif kasada ücretsiz FFP itirazı UI üzerinden borcu değiştirmeden yapılabilir', freeEnabled
    && !game.career.pendingCultureIssue && game.career.culture?.lastFfpReviewSeason === game.seasonNo
    && game.career.boardConfidence === Math.max(0, confidenceBefore - 3) && game.budget.tb === balanceBeforeDecision
    && game.career.cultureHistory?.some((entry) => entry.id === issueId && entry.choice === 'appeal'),
  `ücretsiz=${freeEnabled}, ücretli-kapalı=${paidDisabled}, kasa=${game.budget.tb}M`);
  const decisionSave = await save(); await mount('club', decisionSave.blob as Snapshot, decisionSave.meta.updatedAt); await clickText('Kültür');
  check('Ücretsiz itiraz ve değişmemiş negatif kasa IndexedDB/reload sonrasında korunur', !game.career.pendingCultureIssue
    && game.career.culture?.lastFfpReviewSeason === game.seasonNo && game.budget.tb === balanceBeforeDecision
    && game.career.cultureHistory?.some((entry) => entry.id === issueId && entry.choice === 'appeal')
    && (document.body.textContent ?? '').includes('Bekleyen kulüp kararı yok'));

  // A warning is advisory: the manager can still spend the last cash, but the
  // upkeep is charged only when the non-stadium project really completes.
  const riskyProject = clone(baseline); riskyProject.budget.tb = 3.803;
  riskyProject.playerPatch[original.id] = { ...(riskyProject.playerPatch[original.id] ?? {}), wage: 1720 };
  await mount('club', riskyProject); await clickText('Tesisler'); await clickText('Proje');
  const forecast = q('[data-testid="project-finance-forecast"]')?.textContent ?? '';
  const projectPayroll = payrollB(), projectedNet = 1188 - projectPayroll - 390;
  check('Tesis onayı tamamlanma sonrası gider/net ve gerçek açık için rezerv uyarısını gösterir',
    projectedNet < 0 && forecast.includes('₺0.360M → ₺0.390M')
    && forecast.includes(`−₺${(Math.abs(projectedNet) / 1000).toFixed(3)}M/ay`)
    && forecast.includes(`önerilen rezerv: ₺${(Math.abs(projectedNet) * 3 / 1000).toFixed(3)}M`)
    && forecast.includes('önerilen rezervin altında') && forecast.includes('Garanti veya harcama engeli değildir')
    && !btn('Başlatmayı Onayla')?.disabled && game.budget.tb === 3.803);
  await clickText('Başlatmayı Onayla');
  check('Uyarıya rağmen onay tek maliyeti öder; tamamlanmamış proje tesisi artırmaz',
    game.budget.tb === 0.003 && game.career.pending.activeProject?.kind === 'training'
    && (game.career.clubFacilities ?? club.facilities).training === 3);
  const runningProject = await save();
  const completing = monthEnd(runningProject.blob as Snapshot); completing.career.pending.activeProject.daysLeft = 1;
  await mount('none', completing); const beforeCompletion = game.budget.tb;
  await act(async () => { day = game.advanceDay(); });
  check('Ay günü biten proje o ay yeni ₺0,030M tesis giderini bir kez uygular',
    !day.blocked && !game.career.pending.activeProject && game.career.clubFacilities?.training === 4
    && game.budget.tb === balanceM(beforeCompletion + projectedNet / 1000)
    && (game.inbox.find((m) => m.id === 'fin-30')?.body ?? '').includes('Tesis: ₺0.390M'));
  const finishedProject = await save(); await mount('none', finishedProject.blob as Snapshot, finishedProject.meta.updatedAt);
  check('Biten tesis, borç ve güncel aylık rapor kayıt/yüklemede korunur',
    game.career.clubFacilities?.training === 4 && game.budget.tb === balanceM(beforeCompletion + projectedNet / 1000)
    && (game.inbox.find((m) => m.id === 'fin-30')?.body ?? '').includes('Tesis: ₺0.390M'));

  await mount('club', baseline); await clickText('Tesisler');
  const stadiumProject = Array.from(document.querySelectorAll('button')).filter((el) => (el.textContent ?? '').trim() === 'Proje').at(-1);
  if (!stadiumProject) throw new Error('Stadyum proje düğmesi yok');
  await act(async () => stadiumProject.click());
  const stadiumForecast = q('[data-testid="project-finance-forecast"]')?.textContent ?? '';
  check('Stadyum projesi mevcut tesis giderini değiştirmez ve ek gider olmadığını açıklar',
    stadiumForecast.includes('₺0.360M → ₺0.360M') && stadiumForecast.includes('stadyum için ek tesis gideri yok')
    && game.budget.tb === baseline.budget.tb && !game.career.pending.activeProject);
} catch (error) {
  failures.push('Beklenmeyen entegrasyon hatası'); console.error('❌ Beklenmeyen entegrasyon hatası:', error);
} finally { await act(async () => root.unmount()); }
console.log(`\nCLUB-ECONOMY-CONTINUITY: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
