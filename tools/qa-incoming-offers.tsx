// Real-provider regression for an empty AI buyer pool. A normally generated
// high-rated player is bought/listed and naturally generated offers are used;
// no offer, cash, player rating, score or fixture is injected into the save.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { deleteSave, readSave } from '../src/store/persist';
import { CLUBS, clubById, clubByIdSafe } from '../src/data/clubs';
import { playerValue } from '../src/data/gen';
import { balanceM } from '../src/data/clubDevelopment';
import { defaultTransferStatus, transferLeakRisk, transferOfferLeaks, transferWageDemand } from '../src/data/transferNegotiation';
import { respondToPlayerWithTone, respondToSellerWithTone } from '../src/data/transferPresentation';
import type { Career } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Doğal Teklif Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'adana_seyhan', seed: 20261221, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const View = () => { game = useGame(); return null; };
try {
  await deleteSave(career.slot);
  await act(async () => root.render(<GameProvider key={++key} career={career}><View /></GameProvider>));
  const player = game.squads.arvona_sky.find((p) => p.id === 'arvona_sky_AM_1');
  if (!player) throw new Error('Doğal yüksek reytingli piyasa oyuncusu bulunamadı');
  const price = playerValue(player, clubById(player.clubId).league), fee = Math.round(price * 1.2 * 100) / 100;
  const seller = respondToSellerWithTone({ price, currentAsk: fee, floor: Math.round(price * 0.92 * 100) / 100, patience: 3,
    offerValue: fee, tone: 'calm', usedDiscount: 0, usedExtraPatience: false, seed: career.seed, day: 1, playerId: player.id, round: 1 });
  const risk = transferLeakRisk({ playerGen: player.ratings.gen, price, offerValue: fee, round: 1 });
  const leaked = transferOfferLeaks({ seed: career.seed, day: 1, playerId: player.id, round: 1, risk });
  const status = defaultTransferStatus(player.ratings.gen), wage = transferWageDemand(player.wage, status, 3, leaked);
  const playerReply = respondToPlayerWithTone({ baseDemand: wage, offeredWage: wage, usedDiscount: 0, tone: 'calm', alreadyTried: false,
    seed: career.seed, day: 1, playerId: player.id });
  check('Doğal oyuncu alıcı kuvvet filtresinden yüksek ve iki tarafın geçerli teklifi var', player.ratings.gen - 6 > Math.max(...CLUBS.map((club) => club.strength))
    && seller.outcome === 'accept' && playerReply.accepted && fee <= game.budget.tb, `GEN=${player.ratings.gen}, ücret=${wage}, bonservis=${fee}`);
  let purchase!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { purchase = game.buyPlayer(player, fee, wage, 3, status, undefined, 10); });
  check('Gerçek alım ve satış listesi oluşturulur', purchase.ok && game.mySquad.some((p) => p.id === player.id));
  await act(async () => { game.toggleTransferList(player.id); });
  const seen = new Set<string>(); let previous = 0;
  while (game.career.day < 19) {
    for (const offer of game.incomingOffers.filter((item) => item.state === 'open' && item.playerId === player.id && item.day < 19)) {
      if (seen.has(offer.id)) continue;
      seen.add(offer.id); previous++;
      const before = game.budget.tb;
      let refusal!: ReturnType<typeof game.respondOffer>;
      await act(async () => { refusal = game.respondOffer(offer.id, false); });
      if (!refusal.ok || game.budget.tb !== before) throw new Error(`Önceki teklif reddi başarısız ${offer.id}`);
    }
    const fx = game.nextFixture;
    if (fx && fx.day === game.career.day) await act(async () => { game.playLeagueMatch(fx); });
    else {
      let day!: ReturnType<typeof game.advanceDay>;
      await act(async () => { day = game.advanceDay(); });
      if (day.blocked) throw new Error(`Gün ilerlemedi: ${day.reason}`);
    }
  }
  const offer = game.incomingOffers.find((item) => item.state === 'open' && item.playerId === player.id && item.day === 19);
  check('Önceki doğal teklifler reddedildikten sonra 19. günde yeni gerçek teklif üretilir', !!offer && previous > 0, `önceki=${previous}, teklif=${offer?.id}`);
  check('Boş alıcı havuzunda seçilen kulüp başka ve geçerli kulüptür', !!offer && offer.fromClubId !== career.clubId && !!clubByIdSafe(offer.fromClubId),
    `yöneten=${career.clubId}, alıcı=${offer?.fromClubId}`);
  if (offer) {
    let saved = false; await act(async () => { saved = await game.saveNow(); });
    await act(async () => root.render(<></>));
    const record = await readSave(career.slot);
    if (!saved || !record) throw new Error('Teklif kaydı okunamadı');
    await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={record.blob} initialUpdatedAt={record.meta.updatedAt}><View /></GameProvider>));
    const restored = game.incomingOffers.find((item) => item.id === offer.id);
    check('Üretilmiş teklif ve alıcısı IndexedDB yeniden açılışında korunur', restored?.state === 'open' && restored.fromClubId === offer.fromClubId);
    const before = game.budget.tb, payroll = game.mySquad.reduce((sum, p) => sum + p.wage, 0);
    let sale!: ReturnType<typeof game.respondOffer>;
    await act(async () => { sale = game.respondOffer(offer.id, true); });
    check('Doğal teklif onaylanınca satış payı, kasa, kadro ve ücret doğru işlenir', sale.ok && sale.outcome === 'accepted' && !!sale.settlement
      && sale.settlement.totalPaid === Math.floor(Math.round(offer.fee * 1000) * 0.1) / 1000
      && game.budget.tb === balanceM(before + sale.settlement.retainedFee) && !game.mySquad.some((p) => p.id === player.id)
      && game.clubOfPlayer(player.id) === offer.fromClubId && game.mySquad.reduce((sum, p) => sum + p.wage, 0) === payroll - wage,
    `sonuç=${sale.outcome ?? 'yok'}, neden=${sale.reason ?? 'yok'}`);
  } else { check('Üretilmiş teklif ve alıcısı IndexedDB yeniden açılışında korunur', false); check('Doğal teklif onaylanınca satış payı, kasa, kadro ve ücret doğru işlenir', false); }

  // Normal nonempty buyer pools retain the pre-fix deterministic sequence:
  // the same natural player, day, buyer and price from the recorded baseline.
  const ordinaryCareer: Career = { ...career, slot: 2 };
  await act(async () => root.render(<></>));
  await deleteSave(ordinaryCareer.slot);
  await act(async () => root.render(<GameProvider key={++key} career={ordinaryCareer}><View /></GameProvider>));
  const ordinary = game.mySquad.find((p) => p.id === 'adana_seyhan_FB_0');
  if (!ordinary) throw new Error('Normal kulüp oyuncusu bulunamadı');
  await act(async () => { game.toggleTransferList(ordinary.id); });
  while (game.career.day < 11) {
    const fx = game.nextFixture;
    if (fx && fx.day === game.career.day) await act(async () => { game.playLeagueMatch(fx); });
    else {
      let day!: ReturnType<typeof game.advanceDay>;
      await act(async () => { day = game.advanceDay(); });
      if (day.blocked) throw new Error(`Normal teklif günü ilerlemedi: ${day.reason}`);
    }
  }
  const normalOffer = game.incomingOffers.find((item) => item.playerId === ordinary.id && item.day === 11 && item.state === 'open');
  check('Boş olmayan alıcı havuzunda önceki seedin kulübü ve bedeli değişmez',
    CLUBS.some((club) => club.id !== ordinaryCareer.clubId && club.strength >= ordinary.ratings.gen - 6)
    && normalOffer?.fromClubId === 'antalya_lara' && normalOffer.fee === 14.3,
    `alıcı=${normalOffer?.fromClubId}, bedel=${normalOffer?.fee}`);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nINCOMING-OFFERS: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
