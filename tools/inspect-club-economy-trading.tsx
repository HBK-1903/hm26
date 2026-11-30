// Bounded diagnostic, not a balance guarantee or a simulated human population.
// The provider generates the calendar, players, offers, scores and seasons.
// No cash, wage, ownership, offer, score, fixture or table is injected. The
// policy uses the same seller/player negotiation functions as OfferFlow, then
// executes real provider transactions. Free culture choices; no board requests,
// loans, facilities or manual tactics. Stop and report if dismissed.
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
import { clubById, clubByIdSafe } from '../src/data/clubs';
import { playerValue } from '../src/data/gen';
import { balanceM, matchdayGate, stadiumStatus } from '../src/data/clubDevelopment';
import { leagueWageBudgetB } from '../src/data/clubEconomy';
import { inWindow } from '../src/data/calendar';
import { canAddForeign, isFreeClub, onLoan } from '../src/data/market';
import { marketSearchPlayers } from '../src/data/marketOpportunities';
import { currentMarketFreeAgents, marketRefreshDays } from '../src/data/playerComparison';
import { counterCashAsk, defaultTransferStatus, sellOnCredit, transferLeakRisk, transferOfferLeaks, transferWageDemand } from '../src/data/transferNegotiation';
import { respondToPlayerWithTone, respondToSellerWithTone } from '../src/data/transferPresentation';
import { renewalBonus, renewalDemand } from '../src/data/contractNegotiation';
import type { Career, LeagueId, Player } from '../src/types';

const clubs = (process.env.HM26_CLUBS ?? 'adana_seyhan,denizli_yesilova,mardin_dara').split(',').filter(Boolean);
const seasons = Number(process.env.HM26_SEASONS ?? 3), seed = Number(process.env.HM26_SEED ?? 12345);
const mode = process.env.HM26_POLICY ?? 'balanced';
if (!clubs.length || !Number.isSafeInteger(seed) || !Number.isInteger(seasons) || seasons < 1 || seasons > 5 || !['balanced', 'ambitious'].includes(mode)) {
  throw new Error('Kulüp, tamsayı seed, 1–5 sezon ve balanced/ambitious politikası belirt');
}
const policy = mode === 'balanced'
  ? { paid: 1, free: 1, sales: 1, renewals: 2, reserveRate: 0.10, minReserve: 1, maxConversion: 1 }
  : { paid: 2, free: 2, sales: 2, renewals: 4, reserveRate: 0.03, minReserve: 0.25, maxConversion: 3 };
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, mountKey = 0;
const View = () => { game = useGame(); return null; };
const errors: string[] = [];
let checks = 0, completed = 0, censored = 0, reloads = 0;
const totals = { paidAttempts: 0, freeAttempts: 0, renewalAttempts: 0, saleProposals: 0, paid: 0, free: 0, sales: 0, renewals: 0,
  saleOffers: 0, invalidOffers: 0, counterRejected: 0, counterErrors: 0, playerLowRejected: 0, renewLowRejected: 0, sellOnPaidM: 0,
  noPurchaseCandidate: 0, renewalBlocked: 0, conversions: 0, months: 0, gates: 0, matches: 0, cupFinals: 0, promotions: 0, relegations: 0 };
const assert = (ok: unknown, detail: string) => { checks++; if (!ok) errors.push(detail); };
const sumWages = (players: readonly Player[]) => players.reduce((sum, player) => sum + player.wage, 0);
const asMoney = (value: number) => balanceM(value);
const prizeTable: Record<LeagueId, number[]> = { zirve: [25, 15, 10, 8, 5, 2], gecit: [9, 6.5, 4.5, 3.5, 2, 0.8], kok: [4.5, 3, 2.2, 1.6, 0.8, 0.3] };
// Independent expected rates: do not import the production calculation here.
const sponsorRate: Record<LeagueId, number> = { zirve: 28, gecit: 18, kok: 10 };
const finance = (club: ReturnType<typeof clubById>) => {
  const facilities = game.career.clubFacilities ?? club.facilities;
  const sponsor = Math.round(club.strength * sponsorRate[game.myLeague]);
  const payroll = Math.round(sumWages(game.mySquad));
  const facility = Math.round(Object.values(facilities).reduce((sum, level) => sum + (level ?? 1), 0) * 30);
  return { sponsor, payroll, facility, net: sponsor - payroll - facility };
};
const cap = () => Math.round((game.myClub.wageBudget + (game.budget.wbExtra ?? 0)) * 1000);
const contractView = () => game.mySquad.map((p) => [p.id, p.wage, p.contractYears]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const durableView = () => ({ season: game.seasonNo, day: game.career.day, league: game.myLeague, cash: game.budget.tb,
  extra: game.budget.wbExtra ?? 0, contracts: contractView(), transfers: game.transferLog, offers: game.incomingOffers, clauses: game.sellOnClauses ?? {} });

type Metrics = { opening: number; league: LeagueId; paid: number; free: number; sales: number; renewals: number;
  paidM: number; salesGrossM: number; salesNetM: number; bonusM: number; convertedM: number; gateM: number; monthlyM: number;
  matches: number; months: number; gates: number; min: number; negativeDays: number; maxPayroll: number; maxRatio: number; midReload: boolean };
const newMetrics = (): Metrics => ({ opening: game.budget.tb, league: game.myLeague, paid: 0, free: 0, sales: 0, renewals: 0,
  paidM: 0, salesGrossM: 0, salesNetM: 0, bonusM: 0, convertedM: 0, gateM: 0, monthlyM: 0, matches: 0, months: 0, gates: 0,
  min: game.budget.tb, negativeDays: 0, maxPayroll: sumWages(game.mySquad), maxRatio: sumWages(game.mySquad) / Math.max(1, cap()), midReload: false });

try {
  for (let index = 0; index < clubs.length; index++) {
    const clubId = clubs[index], club = clubById(clubId), slot = (index % 3 + 1) as 1 | 2 | 3;
    const reserve = Math.max(policy.minReserve, club.transferBudget * policy.reserveRate);
    const career: Career = { slot, manager: { name: `Ekonomi Ticaret ${index + 1}`, portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId, seed, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
    await act(async () => root.render(<></>));
    await deleteSave(slot);
    await act(async () => root.render(<GameProvider key={++mountKey} career={career}><View /></GameProvider>));
    let metrics = newMetrics(), overallMin = game.budget.tb, steps = 0, issues = 0;
    const doneDays = new Set<string>(), seenOffers = new Set<string>(), renewedAttempts = new Set<string>();
    const acquired = new Map<string, number>();
    const touch = () => {
      metrics.min = Math.min(metrics.min, game.budget.tb); overallMin = Math.min(overallMin, game.budget.tb);
      const payroll = sumWages(game.mySquad);
      metrics.maxPayroll = Math.max(metrics.maxPayroll, payroll); metrics.maxRatio = Math.max(metrics.maxRatio, payroll / Math.max(1, cap()));
      assert(Number.isFinite(game.budget.tb) && Number.isSafeInteger(payroll), `${clubId} geçersiz para veya maaş: ${game.budget.tb}/${payroll}`);
    };
    const log = (action: string, detail: Record<string, unknown>) => console.log(`ACTION ${JSON.stringify({ club: clubId, policy: mode, seed, season: game.seasonNo, day: game.career.day, action, ...detail })}`);

    const reload = async (label: string) => {
      const expected = durableView();
      let saved = false; await act(async () => { saved = await game.saveNow(); });
      // The prior provider must stop before its latest IndexedDB revision is read.
      await act(async () => root.render(<></>));
      const record = await readSave(slot);
      if (!saved || !record) throw new Error(`${clubId} ${label}: kayıt okunamadı`);
      assert(record.blob.budget.tb === expected.cash && record.blob.seasonNo === expected.season, `${clubId} ${label}: yazılan kasa/sezon uyuşmazlığı`);
      await act(async () => root.render(<GameProvider key={++mountKey} career={career} snapshot={record.blob} initialUpdatedAt={record.meta.updatedAt}><View /></GameProvider>));
      reloads++;
      assert(JSON.stringify(durableView()) === JSON.stringify(expected), `${clubId} ${label}: kasa/maaş/sözleşme/teklif/transfer/pay reload uyuşmazlığı`);
    };

    const convertIfNeeded = async (neededWage: number, fee: number): Promise<boolean> => {
      const headroom = cap() - sumWages(game.mySquad);
      if (neededWage <= Math.max(0, headroom)) return true;
      // ₺0.1M raises the ceiling by ₺5B/month, not the actual salary. If a
      // relegated roster is already over cap, cover that deficit first.
      const amount = Math.ceil((neededWage - headroom) / 5) / 10;
      if (amount > policy.maxConversion || amount > 5 || game.budget.tb - fee - amount < Math.max(1, reserve)) return false;
      const before = game.budget.tb, extra = game.budget.wbExtra ?? 0, payroll = sumWages(game.mySquad);
      let result!: ReturnType<typeof game.transferToWageBudget>;
      await act(async () => { result = game.transferToWageBudget(amount); });
      if (!result.ok) { log('conversion-rejected', { amount, reason: result.reason }); return false; }
      totals.conversions++; metrics.convertedM = asMoney(metrics.convertedM + amount);
      assert(game.budget.tb === asMoney(before - amount) && (game.budget.wbExtra ?? 0) === asMoney(extra + amount * 0.05)
        && sumWages(game.mySquad) === payroll, `${clubId}: bütçe aktarımı kasa/tavan/maaş uyuşmazlığı`);
      log('conversion', { amount, cash: game.budget.tb, cap: cap(), payroll }); touch();
      return neededWage <= Math.max(0, cap() - sumWages(game.mySquad));
    };

    // Reproduce the real scene's reservation price, counter, leak and player
    // response; an accepted negotiation alone does not alter the save.
    const terms = (player: Player, price: number, sellPct: number) => {
      const free = isFreeClub(player.clubId), credit = free ? 0 : sellOnCredit(price, sellPct);
      let fee = free ? 0 : Math.round(price * 10) / 10;
      let leak = false, sellerAccepted = free, rounds = 0;
      const checkLeak = (offerValue: number) => {
        const risk = transferLeakRisk({ playerGen: player.ratings.gen, price, offerValue, round: rounds });
        leak ||= transferOfferLeaks({ seed, day: game.career.day, playerId: player.id, round: rounds, risk });
      };
      if (free) { rounds = 1; checkLeak(0); }
      else {
        const floor = Math.round(price * 0.92 * 100) / 100;
        const input = { price, currentAsk: Math.round(price * 1.2 * 100) / 100, floor, patience: 3, offerValue: fee + credit,
          tone: 'calm' as const, usedDiscount: 0, usedExtraPatience: false, seed, day: game.career.day, playerId: player.id, round: 1 };
        rounds = 1;
        const first = respondToSellerWithTone(input); checkLeak(input.offerValue);
        if (first.outcome === 'accept') sellerAccepted = true;
        else if (first.outcome === 'counter') {
          fee = counterCashAsk(first.ask, 0, credit); rounds = 2;
          const second = respondToSellerWithTone({ ...input, currentAsk: first.ask, patience: first.patience, usedDiscount: first.usedDiscount,
            usedExtraPatience: first.usedExtraPatience, offerValue: fee + credit, round: 2 });
          checkLeak(fee + credit); sellerAccepted = second.outcome === 'accept';
        }
      }
      const years = 3 as const, status = defaultTransferStatus(player.ratings.gen);
      const wage = transferWageDemand(player.wage, status, years, leak);
      return { fee, wage, years, status, leak, rounds, sellerAccepted, sellPct };
    };

    const attemptPurchase = async (free: boolean) => {
      if ((free ? metrics.free >= policy.free : metrics.paid >= policy.paid)) return;
      if (free) totals.freeAttempts++; else totals.paidAttempts++;
      if (game.mySquad.length >= 30) { totals.noPurchaseCandidate++; log('purchase-skipped', { type: free ? 'free' : 'paid', reason: '30 oyunculuk kadro sınırı' }); return; }
      const cycle = Math.floor(game.career.day / marketRefreshDays(game.career.settings.marketRefresh));
      const generated = currentMarketFreeAgents(seed, cycle, game.myLeague).filter((p) => !game.removedPlayers.includes(p.id));
      const market = marketSearchPlayers(game.squads, clubId, generated)
        .filter((p) => isFreeClub(p.clubId) === free && p.age <= 32 && !(p.injuredDays > 0) && !onLoan(game.loans ?? [], p.id))
        .filter((p) => canAddForeign(game.mySquad, game.myLeague, p).ok)
        .sort((a, b) => (b.ratings.gen + Math.max(0, b.potential - b.ratings.gen) * 0.15 - Math.max(0, b.age - 28) * 0.25)
          - (a.ratings.gen + Math.max(0, a.potential - a.ratings.gen) * 0.15 - Math.max(0, a.age - 28) * 0.25) || a.id.localeCompare(b.id));
      let selected: { player: Player; price: number; deal: ReturnType<typeof terms> } | undefined;
      for (const player of market) {
        const price = free ? 0 : playerValue(player, game.leagueOf[player.clubId] ?? clubByIdSafe(player.clubId)?.league ?? game.myLeague);
        const sellPct = !free && mode === 'ambitious' ? 10 : 0;
        const deal = terms(player, price, sellPct);
        const headroom = cap() - sumWages(game.mySquad);
        const conversion = deal.wage <= Math.max(0, headroom) ? 0 : Math.ceil((deal.wage - headroom) / 5) / 10;
        const enoughConversion = !conversion || (conversion <= policy.maxConversion && conversion <= 5
          && game.budget.tb - deal.fee - conversion >= Math.max(1, reserve));
        if (deal.sellerAccepted && deal.fee <= game.budget.tb - reserve && enoughConversion) { selected = { player, price, deal }; break; }
      }
      if (!selected) { totals.noPurchaseCandidate++; log('purchase-skipped', { type: free ? 'free' : 'paid', reason: 'uygun bütçe/maaş/kota adayı yok', cash: game.budget.tb, cap: cap(), payroll: sumWages(game.mySquad), candidates: market.length }); return; }
      const { player, price, deal } = selected;
      const low = Math.max(0, Math.floor(deal.wage * 0.85));
      const lowReply = respondToPlayerWithTone({ baseDemand: deal.wage, offeredWage: low, usedDiscount: 0, tone: 'calm', alreadyTried: false, seed, day: game.career.day, playerId: player.id });
      if (!lowReply.accepted) totals.playerLowRejected++;
      const reply = respondToPlayerWithTone({ baseDemand: deal.wage, offeredWage: deal.wage, usedDiscount: lowReply.usedDiscount, tone: 'calm', alreadyTried: true, seed, day: game.career.day, playerId: player.id });
      assert(reply.accepted && deal.sellerAccepted, `${clubId}: müzakere kabulü olmadan imza`);
      if (!await convertIfNeeded(deal.wage, deal.fee)) { totals.noPurchaseCandidate++; log('purchase-skipped', { type: free ? 'free' : 'paid', reason: 'maaş alanı açılamadı' }); return; }
      const before = game.budget.tb, payroll = sumWages(game.mySquad), length = game.mySquad.length;
      let result!: ReturnType<typeof game.buyPlayer>;
      await act(async () => { result = game.buyPlayer(player, deal.fee, deal.wage, deal.years, deal.status, undefined, deal.sellPct); });
      if (!result.ok) { totals.noPurchaseCandidate++; assert(game.budget.tb === before, `${clubId}: reddedilen alım kasayı değiştirdi`); log('purchase-rejected', { player: player.id, reason: result.reason }); return; }
      if (free) { metrics.free++; totals.free++; } else { metrics.paid++; totals.paid++; metrics.paidM = asMoney(metrics.paidM + deal.fee); }
      acquired.set(player.id, game.seasonNo);
      const signed = game.mySquad.find((p) => p.id === player.id);
      assert(game.budget.tb === asMoney(before - deal.fee) && game.mySquad.length === length + 1
        && sumWages(game.mySquad) === payroll + deal.wage && signed?.wage === deal.wage && signed.contractYears === deal.years
        && game.clubOfPlayer(player.id) === clubId && (deal.sellPct === 0 || game.sellOnClauses?.[player.id]?.some((clause) => clause.pct === deal.sellPct && clause.beneficiaryClubId === player.clubId)),
      `${clubId}: alım kasa/kadro/maaş/sözleşme/pay uyuşmazlığı ${player.id}`);
      log('purchase', { type: free ? 'free' : 'paid', player: player.id, from: player.clubId, gen: player.ratings.gen, age: player.age,
        previousYears: player.contractYears, referenceWage: player.wage, price, fee: deal.fee, wage: deal.wage,
        years: deal.years, sellPct: deal.sellPct, leak: deal.leak, sellerRounds: deal.rounds, lowRejected: !lowReply.accepted, cash: game.budget.tb }); touch();
    };

    const attemptRenewals = async () => {
      if (metrics.renewals >= policy.renewals) return;
      const window = game.career.day < 100 ? 'summer' : 'winter';
      const candidates = [...game.mySquad].filter((p) => p.contractYears <= 2 && p.age < 34 && !onLoan(game.loans ?? [], p.id)
        && !game.transferListed.includes(p.id) && !renewedAttempts.has(`${game.seasonNo}:${window}:${p.id}`))
        .sort((a, b) => a.contractYears - b.contractYears || b.ratings.gen - a.ratings.gen || a.id.localeCompare(b.id));
      let considered = 0;
      for (const player of candidates) {
        if (metrics.renewals >= policy.renewals || considered++ >= 3) break;
        renewedAttempts.add(`${game.seasonNo}:${window}:${player.id}`); totals.renewalAttempts++;
        const low = Math.max(0, Math.floor(renewalDemand(player.wage) * 0.85));
        const before = game.budget.tb, payroll = sumWages(game.mySquad);
        const lowQuote = game.quoteRenewal(player.id, 3, { wage: low, tone: 'calm' });
        if (!lowQuote.ok) { totals.renewalBlocked++; log('renewal-blocked', { player: player.id, reason: lowQuote.reason }); continue; }
        if (!lowQuote.accepted) totals.renewLowRejected++;
        const wage = lowQuote.demand ?? renewalDemand(player.wage);
        const quote = game.quoteRenewal(player.id, 3, { wage, tone: 'calm' });
        if (!quote.ok || !quote.accepted || (quote.budgetAfter ?? -Infinity) < reserve) {
          totals.renewalBlocked++; log('renewal-blocked', { player: player.id, reason: quote.reason ?? 'rezerv veya oyuncu beklentisi', wage }); continue;
        }
        let result!: ReturnType<typeof game.renewContract>;
        await act(async () => { result = game.renewContract(player.id, 3, { wage, tone: 'calm' }); });
        if (!result.ok || !result.accepted) { totals.renewalBlocked++; assert(game.budget.tb === before, `${clubId}: reddedilen yenileme kasa değiştirdi`); log('renewal-rejected', { player: player.id, reason: result.reason }); continue; }
        const bonus = renewalBonus(player.wage), updated = game.mySquad.find((p) => p.id === player.id);
        metrics.renewals++; totals.renewals++; metrics.bonusM = asMoney(metrics.bonusM + bonus);
        assert(game.budget.tb === asMoney(before - bonus) && updated?.wage === wage && updated.contractYears === 3
          && sumWages(game.mySquad) === payroll - player.wage + wage && result.bonus === bonus,
        `${clubId}: yenileme bonus/maaş/sözleşme uyuşmazlığı ${player.id}`);
        log('renewal', { player: player.id, oldYears: player.contractYears, oldWage: player.wage, wage, bonus, lowRejected: !lowQuote.accepted, cash: game.budget.tb }); touch();
      }
    };

    const listForSale = async () => {
      if (metrics.sales >= policy.sales || !inWindow(game.career.day) || game.mySquad.length <= 20 || game.transferListed.some((id) => game.mySquad.some((p) => p.id === id))) return;
      const options = game.mySquad.filter((p) => p.group !== 'GK' && !p.important && !onLoan(game.loans ?? [], p.id));
      // The ambitious policy may resell a previous acquisition with a real
      // next-sale clause; otherwise list a lower-rated squad player.
      const resell = mode === 'ambitious' ? options.find((p) => (acquired.get(p.id) ?? Infinity) < game.seasonNo && !!game.sellOnClauses?.[p.id]?.length) : undefined;
      const player = resell ?? options.sort((a, b) => a.ratings.gen - b.ratings.gen || b.wage - a.wage || a.id.localeCompare(b.id))[0];
      if (!player) return;
      await act(async () => { game.toggleTransferList(player.id); });
      assert(game.transferListed.includes(player.id), `${clubId}: satış listesi güncellenmedi`);
      log('listed', { player: player.id, wage: player.wage, resell: !!resell });
    };

    const handleOffers = async () => {
      for (const offer of game.incomingOffers.filter((item) => item.state === 'open')) {
        const key = `${game.seasonNo}:${offer.id}`;
        if (seenOffers.has(key)) continue;
        seenOffers.add(key); totals.saleOffers++;
        const validOffer = offer.fromClubId !== clubId && !!clubByIdSafe(offer.fromClubId) && Number.isFinite(offer.fee) && offer.fee > 0;
        assert(validOffer, `${clubId}: geçersiz doğal teklif ${offer.id}, alıcı=${offer.fromClubId}, bedel=${offer.fee}`);
        if (!validOffer) { totals.invalidOffers++; log('offer-invalid', { offer: offer.id, buyer: offer.fromClubId, fee: offer.fee }); continue; }
        if (metrics.sales >= policy.sales) { log('offer-unanswered', { offer: offer.id, reason: 'sezon satış hedefi doldu' }); continue; }
        const player = game.mySquad.find((p) => p.id === offer.playerId);
        if (!player || game.mySquad.length <= 20 || onLoan(game.loans ?? [], offer.playerId) || offer.expiresDay < game.career.day) {
          log('offer-unanswered', { offer: offer.id, reason: 'kadro derinliği, oyuncu, kiralık veya süresi dolmuş teklif' }); continue;
        }
        const before = game.budget.tb, payroll = sumWages(game.mySquad), length = game.mySquad.length;
        const clauses = game.sellOnClauses?.[player.id] ?? [];
        const counter = offer.negotiable && mode === 'ambitious' ? Math.round(offer.fee * 1.45 * 100) / 100
          : Math.round(offer.fee * 1.2 * 100) / 100;
        let preview!: ReturnType<typeof game.respondOffer>;
        totals.saleProposals++;
        await act(async () => { preview = game.respondOffer(offer.id, false, counter, { tone: 'calm', previewCounter: true }); });
        assert(game.budget.tb === before && game.mySquad.length === length, `${clubId}: satış önizlemesi işlem yaptı`);
        if (!preview.ok) {
          totals.counterErrors++; assert(false, `${clubId}: karşı teklif değerlendirilemedi ${offer.id}: ${preview.reason}`);
          log('sale-counter-error', { offer: offer.id, player: player.id, gross: offer.fee, counter, reason: preview.reason }); continue;
        }
        if (preview.outcome === 'rejected') {
          totals.counterRejected++; log('sale-counter-rejected', { offer: offer.id, player: player.id, gross: offer.fee, counter }); continue;
        }
        if (preview.outcome !== 'counter-accepted') { errors.push(`${clubId}: karşı teklif sonucu belirsiz`); continue; }
        let result!: ReturnType<typeof game.respondOffer>;
        await act(async () => { result = game.respondOffer(offer.id, false, counter, { tone: 'calm' }); });
        if (!result.ok || result.outcome !== 'accepted' || !result.settlement) { errors.push(`${clubId}: satış onayı başarısız ${offer.id}: ${result.reason}`); continue; }
        const grossUnits = Math.round(counter * 1000), pct = Math.min(50, clauses.reduce((sum, clause) => sum + clause.pct, 0));
        const paidUnits = Math.floor(grossUnits * pct / 100 + 1e-9), expectedNet = (grossUnits - paidUnits) / 1000;
        metrics.sales++; totals.sales++; totals.sellOnPaidM = asMoney(totals.sellOnPaidM + paidUnits / 1000);
        metrics.salesGrossM = asMoney(metrics.salesGrossM + counter); metrics.salesNetM = asMoney(metrics.salesNetM + expectedNet);
        assert(result.settlement.retainedFee === expectedNet && result.settlement.totalPaid === paidUnits / 1000
          && game.budget.tb === asMoney(before + expectedNet) && sumWages(game.mySquad) === payroll - player.wage
          && game.mySquad.length === length - 1 && game.clubOfPlayer(player.id) === offer.fromClubId
          && !game.sellOnClauses?.[player.id]?.length, `${clubId}: satış bedeli/pay/kadro/maaş uyuşmazlığı ${offer.id}`);
        log('sale', { offer: offer.id, player: player.id, gen: player.ratings.gen, age: player.age, years: player.contractYears,
          marketValue: playerValue(player, game.myLeague), to: offer.fromClubId, original: offer.fee, gross: counter, net: expectedNet, pct, cash: game.budget.tb }); touch();
      }
    };

    console.log(`START ${JSON.stringify({ club: clubId, seed, policy: mode, seasons, league: game.myLeague, cash: game.budget.tb, payroll: sumWages(game.mySquad), cap: cap(), reserve })}`);
    while (game.seasonNo <= seasons && steps++ < seasons * 900) {
      if (game.career.jobSearch) {
        censored++; console.log(`CENSORED ${JSON.stringify({ club: clubId, seed, policy: mode, season: game.seasonNo, day: game.career.day, reason: 'dismissal', cash: game.budget.tb, min: overallMin })}`); break;
      }
      if (game.career.pendingCultureIssue) {
        const issue = game.career.pendingCultureIssue;
        const choice = issue.kind === 'community' ? 'defer' : issue.kind === 'ultras' ? 'firm_statement' : issue.kind === 'ffp' ? 'appeal' : 'stand_by';
        const before = game.budget.tb; let result!: ReturnType<typeof game.resolveCultureIssue>;
        await act(async () => { result = game.resolveCultureIssue(issue.id, choice); });
        assert(result.ok && game.budget.tb === before, `${clubId}: ücretsiz kültür kararı ${issue.kind}: ${result.reason}`); issues++; continue;
      }
      const dayKey = `${game.seasonNo}:${game.career.day}`;
      if (!doneDays.has(dayKey)) {
        doneDays.add(dayKey);
        await handleOffers(); await listForSale();
        if ([2, 10, 168, 180, 190].includes(game.career.day)) await attemptRenewals();
        if ([3, 16, 30, 169, 181, 191].includes(game.career.day) && inWindow(game.career.day)) await attemptPurchase(false);
        if ([4, 20, 170, 182, 192].includes(game.career.day)) await attemptPurchase(true);
        if (game.career.day >= 22 && !metrics.midReload) { metrics.midReload = true; await reload('sezon ortası'); }
      }
      const fixture = game.nextFixture;
      if (fixture && fixture.day < game.career.day) throw new Error(`${clubId} geçmiş fikstür: ${fixture.comp} ${fixture.day} < ${game.career.day}`);
      if (fixture && fixture.day === game.career.day) {
        const before = game.budget.tb, isGate = fixture.homeId === clubId && !(fixture.comp === 'kupa-ko' && fixture.koRound === 'Final');
        const gate = isGate ? matchdayGate(stadiumStatus(club, game.career.clubDevelopments?.[clubId]).capacity).incomeM : 0;
        await act(async () => { game.playLeagueMatch(fixture); });
        totals.matches++; metrics.matches++;
        if (isGate) { totals.gates++; metrics.gates++; metrics.gateM = asMoney(metrics.gateM + gate); }
        assert(game.budget.tb === asMoney(before + gate), `${clubId}: ${fixture.day} bilet geliri ${before}+${gate} != ${game.budget.tb}`);
        touch(); continue;
      }
      const previousSeason = game.seasonNo, nextDay = game.career.day + 1, before = game.budget.tb, priorCup = game.cup;
      const beforeContracts = game.mySquad.map((p) => ({ id: p.id, wage: p.wage, years: p.contractYears }));
      const monthly = finance(club);
      let result!: ReturnType<typeof game.advanceDay>;
      await act(async () => { result = game.advanceDay(); });
      if (result.blocked) throw new Error(`${clubId} gün ${nextDay - 1}: ${result.reason}`);
      const transitioned = game.seasonNo !== previousSeason, finale = transitioned ? game.seasonFinale : null;
      if (transitioned && !finale) throw new Error(`${clubId} sezon özeti yok`);
      const prize = finale ? prizeTable[metrics.league][Math.min(finale.rank - 1, 5)] : 0;
      const month = nextDay % 30 === 0;
      if (month) {
        totals.months++; metrics.months++; metrics.monthlyM = asMoney(metrics.monthlyM + monthly.net / 1000);
        const report = game.inbox.find((item) => item.id === `fin-${nextDay}`)?.body ?? '';
        assert(report.includes(`Sponsorluk: ₺${(monthly.sponsor / 1000).toFixed(3)}M`) && report.includes(`Maaş: ₺${(monthly.payroll / 1000).toFixed(3)}M`)
          && report.includes(`Tesis: ₺${(monthly.facility / 1000).toFixed(3)}M`), `${clubId}: ${nextDay} aylık rapor bileşenleri hatalı`);
      }
      const expected = asMoney(asMoney(before + (month ? monthly.net / 1000 : 0)) + prize);
      assert(game.budget.tb === expected, `${clubId}: gün ${nextDay} kasa ${game.budget.tb} != ${expected} (maaş=${monthly.payroll}, ödül=${prize})`);
      touch(); if (game.budget.tb < 0) metrics.negativeDays++;
      if (transitioned) {
        completed++; totals.cupFinals++;
        const final = priorCup.rounds.at(-1), tie = final?.ties[0], winner = finale?.cupWinnerId;
        const genuine = !!tie && !!winner && (tie.winner === winner || (!tie.winner && final?.day === nextDay
          && tie.homeId !== clubId && tie.awayId !== clubId && [tie.homeId, tie.awayId].includes(winner)
          && result.summary.some((line) => line.includes(clubById(winner).name) && line.includes("Miras Kupası'nı kazandı"))));
        assert(priorCup.rounds.length === 4 && priorCup.rounds.every((r, i) => r.name === ['Son 16', 'Çeyrek Final', 'Yarı Final', 'Final'][i]
          && r.ties.length === [8, 4, 2, 1][i] && (i === 3 || r.ties.every((t) => !!t.winner))) && genuine,
        `${clubId}: gerçek kupa finali/şampiyonu yok`);
        const expectedLeagueCap = leagueWageBudgetB(club, game.myLeague);
        assert(Math.round(game.myClub.wageBudget * 1000) === expectedLeagueCap, `${clubId}: terfi/düşüş maaş tavanı yanlış`);
        for (const old of beforeContracts) {
          const current = game.mySquad.find((p) => p.id === old.id);
          if (current) assert(current.wage === old.wage && current.contractYears === Math.max(0, old.years - 1), `${clubId}: sezon geçişi sözleşmeyi değiştirdi ${old.id}`);
        }
        if (finale?.promoted) totals.promotions++;
        if (finale?.relegated) totals.relegations++;
        const reconciled = asMoney(metrics.opening - metrics.paidM - metrics.bonusM - metrics.convertedM + metrics.salesNetM + metrics.gateM + metrics.monthlyM + prize);
        assert(game.budget.tb === reconciled, `${clubId}: sezon defteri ${reconciled} != ${game.budget.tb}`);
        console.log(`SEASON ${JSON.stringify({ club: clubId, seed, policy: mode, n: previousSeason, closingDay: nextDay, league: `${metrics.league}->${game.myLeague}`,
          opening: metrics.opening, end: game.budget.tb, min: metrics.min, negativeDays: metrics.negativeDays, paid: metrics.paid, free: metrics.free,
          sales: metrics.sales, renewals: metrics.renewals, paidM: metrics.paidM, salesGrossM: metrics.salesGrossM, salesNetM: metrics.salesNetM,
          bonusM: metrics.bonusM, convertedM: metrics.convertedM, gateM: metrics.gateM, monthlyM: metrics.monthlyM, prize,
          matches: metrics.matches, gates: metrics.gates, months: metrics.months, maxPayrollB: metrics.maxPayroll, maxCapRatio: +metrics.maxRatio.toFixed(3),
          rank: finale?.rank, promotion: finale?.promoted, relegation: finale?.relegated, cupWinner: winner, midReload: metrics.midReload, reconciled })}`);
        await reload('sezon sonu');
        await act(async () => { game.clearSeasonFinale(); });
        metrics = newMetrics();
      }
    }
    if (steps >= seasons * 900) errors.push(`${clubId}: adım sınırına ulaşıldı`);
    console.log(`END ${JSON.stringify({ club: clubId, seed, policy: mode, season: game.seasonNo, day: game.career.day, cash: game.budget.tb, min: overallMin, issues, steps })}`);
  }
} catch (error) { errors.push(`Beklenmeyen hata: ${error instanceof Error ? error.stack : String(error)}`); }
finally { await act(async () => root.unmount()); }
console.log(`TRADING-PLAYTHROUGH ${JSON.stringify({ seed, policy: mode, requestedCareers: clubs.length, requestedSeasonsEach: seasons, completed, censored, reloads, checks, ...totals, errors: errors.length })}`);
for (const error of errors) console.error('❌', error);
if (errors.length) process.exitCode = 1;
