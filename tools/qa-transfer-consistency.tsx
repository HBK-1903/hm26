// Real GameProvider and IndexedDB: wage budgets, ownership and transfer obligations.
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
import { genFreeAgent } from '../src/data/gen';
import { clubAcceptsLoan, loanWage } from '../src/data/market';
import { newPromise } from '../src/data/minutes';
import { renewalDemand } from '../src/data/contractNegotiation';
import type { Career, DemoFixture, Player } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Transfer Tutarlılığı', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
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
try {
  await mount();
  const baseline = snap();
  const my = game.mySquad, cap = Math.round(clubById(career.clubId).wageBudget * 1000);
  const payroll = my.reduce((sum, player) => sum + player.wage, 0);
  const targets = game.squads.manisa_spil.filter((player) => !player.foreign).slice(0, 3);
  const free = { ...genFreeAgent(831, 'kok', 2, 'FA'), id: 'fa-consistency-test', clubId: 'FA', foreign: false, wage: 10 };
  const own = [...my].sort((a, b) => b.wage - a.wage)[0];
  const tune = (headroom: number): Snapshot => {
    const copy = clone(baseline);
    const fill = cap - payroll - headroom;
    if (fill < 0) throw new Error(`Testte maaş alanı zaten yetersiz: ${fill}`);
    const filler: Player = { ...own, id: 'qa-payroll-filler', name: 'Bordro Dolgusu', wage: fill, foreign: false };
    copy.extraSquads[career.clubId] = [...(copy.extraSquads[career.clubId] ?? []), filler];
    return copy;
  };
  const obligation = { beneficiaryClubId: 'aydin_efe', pct: 20, signedFee: 1, signedDay: 1 };
  const offer = (id: string, playerId: string) => ({ id, playerId, fromClubId: 'sakarya_vadi', fee: 1, day: 1, expiresDay: 5, negotiable: true, state: 'open' });

  await mount(tune(20));
  let purchase!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { purchase = game.buyPlayer(targets[0], 0.1, 21); });
  check('Transfer mağazası aylık tavanı kendi başına uygular, aşan işlem değişiklik yapmaz', !purchase.ok && /maaş/i.test(purchase.reason ?? '') && !game.mySquad.some((p) => p.id === targets[0].id) && game.budget.tb === baseline.budget.tb);

  await mount(tune(20));
  let first!: ReturnType<typeof game.buyPlayer>, second!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { first = game.buyPlayer(targets[0], 0.1, 15); second = game.buyPlayer(targets[1], 0.1, 15); });
  check('Aynı olayda iki transfer eski maaş alanını iki kere tüketemez', first.ok && !second.ok && game.mySquad.some((p) => p.id === targets[0].id) && !game.mySquad.some((p) => p.id === targets[1].id));
  const saved = await save(); await mount(saved);
  check('Eşzamanlı transfer sonucu gerçek kayıt/yüklemede korunur', game.mySquad.some((p) => p.id === targets[0].id) && !game.mySquad.some((p) => p.id === targets[1].id));

  await mount(tune(-50));
  await act(async () => { purchase = game.buyPlayer(targets[0], 0, own.wage - 1, 3, 'ilk11', own.id); });
  check('Tavanı zaten aşan kulüp bordroyu azaltan takası yapabilir', purchase.ok && game.mySquad.some((p) => p.id === targets[0].id));
  await mount(tune(-50));
  await act(async () => { purchase = game.buyPlayer(targets[0], 0, own.wage + 1, 3, 'ilk11', own.id); });
  check('Tavanı zaten aşan kulüp bordroyu artıran takası yapamaz', !purchase.ok && /maaş/i.test(purchase.reason ?? '') && game.mySquad.some((p) => p.id === own.id));
  const extraRoom = tune(0); extraRoom.budget.wbExtra = 0.05;
  await mount(extraRoom);
  await act(async () => { purchase = game.buyPlayer(targets[0], 0, 50); });
  check('Finanstan aktarılmış ₺0,05M aylık maaş alanı store hesabına katılır', purchase.ok && game.mySquad.some((p) => p.id === targets[0].id));

  const oldSeller = tune(20); oldSeller.sellOnClauses[targets[0].id] = [obligation];
  await mount(oldSeller);
  await act(async () => { purchase = game.buyPlayer(targets[0], 0.1, 15, 3, 'ilk11', undefined, 10); });
  check('Hedefin eski kulübünün satış payı eski satışta kapanır; yeni kulüp yalnız yeni maddeyi üstlenir', purchase.ok && game.transferLog[0]?.sellOnPaid === 0.02 && game.sellOnClauses?.[targets[0].id]?.length === 1
    && game.sellOnClauses[targets[0].id][0].pct === 10 && game.sellOnClauses[targets[0].id][0].beneficiaryClubId === targets[0].clubId);

  const swapState = tune(10);
  swapState.sellOnClauses[own.id] = [obligation];
  (swapState.promises ??= {})[own.id] = newPromise(1, 0, 0);
  (swapState.minuteNoted ??= {})[own.id] = 1;
  swapState.transferListed.push(own.id);
  swapState.incomingOffers = [offer('swap-old-offer', own.id)];
  await mount(swapState);
  await act(async () => { purchase = game.buyPlayer(targets[0], 0, own.wage + 10, 3, 'ilk11', own.id); });
  check('Takas edilen oyuncunun maaşı gerçekten açılan alana sayılır', purchase.ok && !game.mySquad.some((p) => p.id === own.id) && game.mySquad.some((p) => p.id === targets[0].id));
  check('Nakit satış bedeli sıfır olan takasta eski satış payı ve kulüp-bağlı bekleyenler kapanır', !game.sellOnClauses?.[own.id] && !game.promises?.[own.id] && !game.minuteNoted?.[own.id] && !game.transferListed.includes(own.id) && game.incomingOffers.find((item) => item.id === 'swap-old-offer')?.state === 'expired');
  const swapSaved = await save(); await mount(swapSaved);
  check('Takas temizliği yeniden yüklemede sürer', !game.sellOnClauses?.[own.id] && !game.promises?.[own.id] && game.incomingOffers.find((item) => item.id === 'swap-old-offer')?.state === 'expired');

  const renew = tune(0); renew.playerPatch[own.id] = { ...(renew.playerPatch[own.id] ?? {}), contractYears: 1 };
  await mount(renew);
  const newWage = renewalDemand(own.wage);
  const quote = game.quoteRenewal(own.id, 3, { wage: newWage, tone: 'calm' });
  let renewal!: ReturnType<typeof game.renewContract>;
  await act(async () => { renewal = game.renewContract(own.id, 3, { wage: newWage, tone: 'calm' }); });
  check('Yenileme önizlemesi ve imzası, artan maaş tavana sığmıyorsa reddeder', newWage > own.wage && !quote.ok && !renewal.ok && game.playerOf(own.id)?.contractYears === 1);
  const overRenew = tune(-50); overRenew.playerPatch[own.id] = { ...(overRenew.playerPatch[own.id] ?? {}), contractYears: 1 };
  await mount(overRenew);
  const equalQuote = game.quoteRenewal(own.id, 3, { wage: own.wage, tone: 'calm' });
  const moreQuote = game.quoteRenewal(own.id, 3, { wage: own.wage + 1, tone: 'calm' });
  check('Tavan aşımında yenileme maaşı mevcut ücreti geçemez; oyuncunun kabulü ayrıca değerlendirilir', equalQuote.ok && !moreQuote.ok && /maaş/i.test(moreQuote.reason ?? ''));
  const batchRenew = tune(30); batchRenew.playerPatch[own.id] = { ...(batchRenew.playerPatch[own.id] ?? {}), contractYears: 1 };
  await mount(batchRenew);
  await act(async () => { renewal = game.renewContract(own.id, 3, { wage: newWage, tone: 'calm' }); purchase = game.buyPlayer(targets[0], 0, 30); });
  check('Aynı olayda yenilemenin artan maaşı sonraki transfer alanından düşer', renewal.ok && !purchase.ok && game.playerOf(own.id)?.wage === newWage && !game.mySquad.some((p) => p.id === targets[0].id));
  const saleThenBuy = tune(0); saleThenBuy.incomingOffers = [offer('same-event-sale', own.id)];
  await mount(saleThenBuy);
  let batchSale!: ReturnType<typeof game.respondOffer>;
  await act(async () => { batchSale = game.respondOffer('same-event-sale', true); purchase = game.buyPlayer(targets[0], 0, own.wage); });
  check('Aynı olayda satılan oyuncunun maaşı sonraki transfer için gerçekten açılır', batchSale.ok && purchase.ok && !game.mySquad.some((p) => p.id === own.id) && game.mySquad.some((p) => p.id === targets[0].id));

  await mount(tune(0));
  const loanTarget = Object.entries(game.squads).flatMap(([id, players]) => id === career.clubId ? [] : players)
    .find((player) => !player.foreign && clubById(player.clubId) && clubAcceptsLoan(clubById(player.clubId).strength, game.squads[player.clubId].length, player, false));
  if (!loanTarget) throw new Error('Kiralık adayı bulunamadı');
  let loan!: ReturnType<typeof game.loanIn>;
  await act(async () => { loan = game.loanIn(loanTarget); });
  check('Kiralık ücret payı da aynı aylık tavanı aşamaz', loanWage(loanTarget) > 0 && !loan.ok && !game.mySquad.some((p) => p.id === loanTarget.id));

  await mount(baseline);
  await act(async () => { purchase = game.buyPlayer(free, 1, free.wage); });
  check('Serbest oyuncuya kulüp bonservisi uydurularak bütçe düşülmez', !purchase.ok && game.budget.tb === baseline.budget.tb && !game.mySquad.some((p) => p.id === free.id));
  const ghost = { ...targets[0], id: 'untracked-club-player' };
  await act(async () => { purchase = game.buyPlayer(ghost, 0, 1); });
  check('Dünyada bulunmayan kulüplü oyuncuya hayali transfer yapılamaz', !purchase.ok && !game.transferLog.some((item) => item.playerName === ghost.name));
  const stale = clone(baseline); stale.playerClub[targets[0].id] = 'sakarya_vadi';
  await mount(stale);
  await act(async () => { purchase = game.buyPlayer(targets[0], 0, 1); });
  check('Görüşme başladıktan sonra kulübü değişen oyuncuya eski şartlarla imza atılmaz', !purchase.ok && game.playerOf(targets[0].id)?.clubId === 'sakarya_vadi');

  const saleState = clone(baseline);
  saleState.playerPatch[own.id] = { injuredDays: 8, injury: { type: 'adale_gerilmesi', name: 'Kas', daysRemaining: 8, severity: 'hafif', canPlayWithRisk: true } };
  saleState.riskPlayIds = [own.id]; (saleState.promises ??= {})[own.id] = newPromise(1, 0, 0); (saleState.minuteNoted ??= {})[own.id] = 1;
  saleState.sellOnClauses[own.id] = [obligation]; saleState.transferListed.push(own.id); saleState.incomingOffers = [offer('sale-cleanup', own.id)];
  await mount(saleState);
  let sale!: ReturnType<typeof game.respondOffer>;
  await act(async () => { sale = game.respondOffer('sale-cleanup', true); });
  check('Satılan oyuncunun eski kulübe özgü süre sözü, notu ve sakatlık onayı temizlenir', sale.ok && !game.promises?.[own.id] && !game.minuteNoted?.[own.id] && !game.riskPlayIds?.includes(own.id) && !game.sellOnClauses?.[own.id]);
  const saleSaved = await save(); await mount(saleSaved);
  check('Satış ve kulübe özgü onay temizliği kayıtta korunur', !game.promises?.[own.id] && !game.riskPlayIds?.includes(own.id) && !game.sellOnClauses?.[own.id] && game.playerOf(own.id)?.clubId === 'sakarya_vadi');

  const expiry = clone(baseline); expiry.playerPatch[own.id] = { contractYears: 1, age: 25 };
  expiry.sellOnClauses[own.id] = [obligation]; (expiry.promises ??= {})[own.id] = newPromise(1, 0, 0); (expiry.minuteNoted ??= {})[own.id] = 1;
  expiry.incomingOffers = [offer('expiry-old-offer', own.id)];
  await mount(seasonEnd(expiry));
  let day!: ReturnType<typeof game.advanceDay>;
  await act(async () => { day = game.advanceDay(); });
  check('Sözleşmesi bitip bedelsiz ayrılan oyuncunun sonraki-satış borcu ve açık eski teklifi kapanır', !day.blocked && game.playerOf(own.id)?.clubId === 'FA' && !game.sellOnClauses?.[own.id] && !game.promises?.[own.id] && !game.minuteNoted?.[own.id] && game.incomingOffers.find((item) => item.id === 'expiry-old-offer')?.state !== 'open');

  const loanExpiry = clone(baseline);
  loanExpiry.playerClub[loanTarget.id] = career.clubId;
  loanExpiry.playerPatch[loanTarget.id] = { clubId: career.clubId, contractYears: 1, age: 25, wage: loanWage(loanTarget) };
  loanExpiry.loans = [{ playerId: loanTarget.id, fromClub: loanTarget.clubId, toClub: career.clubId, seasonNo: 1, parentWage: loanTarget.wage }];
  loanExpiry.sellOnClauses[loanTarget.id] = [obligation];
  await mount(seasonEnd(loanExpiry));
  await act(async () => { day = game.advanceDay(); });
  const expiredLoan = game.playerOf(loanTarget.id);
  check('Kiralık dönüşünde asıl sözleşmesi biten oyuncu aynı sezon serbest kalır ve asıl maaşı geri gelir', !day.blocked && expiredLoan?.clubId === 'FA' && expiredLoan.contractYears === 0 && expiredLoan.wage === loanTarget.wage && !game.loans?.some((row) => row.playerId === loanTarget.id) && !game.sellOnClauses?.[loanTarget.id], `kulüp=${expiredLoan?.clubId}, yıl=${expiredLoan?.contractYears}, maaş=${expiredLoan?.wage}`);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nTRANSFER TUTARLILIĞI: ${passed}/${passed + failures.length}`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
