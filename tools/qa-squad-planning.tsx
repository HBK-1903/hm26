// Squad-planning evidence and real React screens, including free-agent ownership.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;
(globalThis as any).matchMedia = dom.window.matchMedia;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { assessContracts, assessSquadNeeds, explainRecommendation, playerFitsRole, uniquePlayers } from '../src/engine/squadPlanning';
import { clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { currentMarketFreeAgents } from '../src/data/playerComparison';
import { isFreeClub } from '../src/data/market';
import { transferWageDemand } from '../src/data/transferNegotiation';
import { GameProvider, useGame } from '../src/store/game';
import { SquadScreen } from '../src/screens/Squad';
import { MarketScreen } from '../src/screens/Market';
import type { SaveBlob } from '../src/store/persist';
import type { Career, Player, PositionGroup } from '../src/types';

const club = clubById('denizli_yesilova'), other = clubById('manisa_spil');
const base = genSquad(club, 12345)[0];
const player = (id: string, group: PositionGroup, changes: Partial<Player> = {}): Player => ({ ...base, id, name: id, group, secondary: [], clubId: club.id, injuredDays: 0, suspendedMatches: 0, fitness: 90, foreign: false, contractYears: 3, ...changes });
const squad = [
  player('gk1', 'GK'), player('gk1', 'GK'),
  player('cb1', 'CB'), player('cb2', 'CB', { injuredDays: 8 }), player('cb3', 'CB'),
  player('fb1', 'FB'), player('wb1', 'WB'), player('fb3', 'FB', { suspendedMatches: 2 }),
  player('dm1', 'DM'), player('cm1', 'CM', { fitness: 39 }), player('hybrid', 'ST', { secondary: ['CM'], contractYears: 1 }),
  player('wing1', 'WG'), player('wing2', 'WG', { contractYears: undefined }), player('striker', 'ST', { contractYears: 0 }),
];
let passed = 0; const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { if (ok) passed++; else failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const copy = JSON.stringify(squad);
const needs433 = assessSquadNeeds(squad, '4-3-3');
const need = (id: string) => needs433.find((row) => row.id === id)!;
check('Mükerrer oyuncu aynı mevkide bir kez sayılır', uniquePlayers(squad).length === squad.length - 1 && need('GK').slots === 1 && need('GK').target === 2 && need('GK').available === 1 && need('GK').shortfall === 1);
check('Sakat, cezalı ve 40 altı kondisyon seçenek olarak sayılmaz', need('CB').total === 3 && need('CB').available === 2 && need('FB').total === 3 && need('FB').available === 2 && need('CM').total === 2 && need('CM').available === 1);
check('Geçici eksik yalnız mevcut aday sayısı yeterli ama müsaitlik yetersizse işaretlenir', need('CB').temporary && need('FB').temporary && !need('GK').temporary);
check('İkinci mevki açıkça diğer grupta da sayılır; diziliş değişince yuva hedefi değişir', playerFitsRole(squad.find((p) => p.id === 'hybrid')!, 'CM') && need('CM').available === 1 && need('ST').slots === 1 && assessSquadNeeds(squad, '4-4-2').find((row) => row.id === 'ST')?.slots === 2);
check('Değerlendirme kaynak kadroyu değiştirmez', JSON.stringify(squad) === copy);
const loans = [{ playerId: 'striker', fromClub: other.id, toClub: club.id, seasonNo: 1 }];
const contracts = assessContracts(squad, loans, club.id);
check('Kiralık oyuncunun süresi kulübün yenileme uyarısına yazılmaz', contracts.borrowed.map((p) => p.id).join() === 'striker' && contracts.expiring.map((p) => p.id).join() === 'hybrid');
check('Bilinmeyen sözleşme süresi bitiyor diye uydurulmaz', contracts.unknown.map((p) => p.id).join() === 'wing2' && !contracts.expiring.some((p) => p.id === 'wing2'));

const target = player('candidate', 'GK', { clubId: other.id, foreign: true, contractYears: 1, injuredDays: 7, wage: 150, potential: 83, ratings: { ...base.ratings, gen: 70 } });
const recommended = explainRecommendation({ player: target, needs: needs433, squad: [...squad, ...Array.from({ length: 5 }, (_, i) => player(`foreign${i}`, 'CB', { foreign: true }))], league: 'gecit', valueM: 5, budgetM: 2, wageHeadroomB: 100, onLoan: true, windowOpen: false });
check('Öneri gerekçesi gerçek açık, kayıtlı potansiyel/sözleşme ve değere dayanır', recommended.reason.includes('Kaleci: 1 yuva, 1 uygun seçenek') && recommended.reason.includes('POT−GEN 13') && recommended.reason.includes('Kayıtlı sözleşme: 1 yıl') && recommended.reason.includes('Model değer ₺5.00M > bütçe'));
check('Kota, kiralık, pencere ve sakatlık sınırlamaları gerekçede açıkça vardır', ['Yabancı kotası dolu', 'Oyuncu şu an kiralık', 'Transfer penceresi kapalı', 'Sakatlık: 7 gün'].every((text) => recommended.blockers.some((blocker) => blocker.includes(text))));
check('Önceki maaş kesin engel yerine rol, süre ve takası belirten görünür bir risktir', recommended.warnings.some((warning) => warning.includes('Mevcut maaşı ₺150 bin/ay') && warning.includes('rol ve süre') && warning.includes('takas')) && recommended.reason.includes('Maaş riski:') && !recommended.blockers.some((blocker) => blocker.includes('maaşı')));
const coveredNeeds = needs433.map((row) => ({ ...row, shortfall: 0 }));
const cleanTarget = { ...target, foreign: false, injuredDays: 0, wage: 1 };
const recommendation = (needs: typeof needs433) => explainRecommendation({ player: cleanTarget, needs, squad, league: 'gecit', valueM: 1, budgetM: 2, wageHeadroomB: 200, onLoan: false, windowOpen: true });
check('Aynı oyuncu bir kadro açığını kapatıyorsa şeffaf puan daha yüksektir', recommendation(needs433).score > recommendation(coveredNeeds).score && recommendation(needs433).reason !== recommendation(coveredNeeds).reason);
const negotiable = { ...cleanTarget, clubId: 'free', wage: 100 };
const rotationDemand = transferWageDemand(negotiable.wage, 'rotasyon', 5);
const budgetCase = (wageHeadroomB: number) => explainRecommendation({ player: negotiable, needs: needs433, squad, league: 'gecit', valueM: 0, budgetM: 2, wageHeadroomB, onLoan: false, windowOpen: false });
const risky = budgetCase(rotationDemand), ample = budgetCase(negotiable.wage);
check('Pazarlıkla karşılanabilen referans-altı maaş fırsatı otomatik elenmez veya cezalandırılmaz', rotationDemand === 90 && risky.score === ample.score && risky.blockers.length === 0 && risky.warnings.length === 1 && risky.warnings[0].includes('Ücret referansı') && !risky.warnings[0].includes('takas') && ample.warnings.length === 0);
const free = { ...cleanTarget, id: 'fa_stable', clubId: 'free', contractYears: 0 };
const signed = { ...free, clubId: other.id, contractYears: 2 };
const freeExplanation = explainRecommendation({ player: free, needs: needs433, squad, league: 'gecit', valueM: 0, budgetM: 2, wageHeadroomB: 200, onLoan: false, windowOpen: false });
const signedExplanation = explainRecommendation({ player: signed, needs: needs433, squad, league: 'gecit', valueM: 3, budgetM: 2, wageHeadroomB: 200, onLoan: false, windowOpen: false });
check('Kimliği aynı kalsa da imzalanmış eski serbest oyuncu bedelsiz sayılmaz', isFreeClub(free.clubId) && !isFreeClub(signed.clubId) && freeExplanation.reason.includes('Serbest · bonservis yok') && !signedExplanation.reason.includes('bonservis yok') && signedExplanation.blockers.includes('Transfer penceresi kapalı'));

const career: Career = { slot: 2, manager: { name: 'Kadro Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: club.id, seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, navigated = false, key = 0;
const View: React.FC<{ mode: 'squad' | 'market' | 'none' }> = ({ mode }) => { game = useGame(); return mode === 'squad' ? <SquadScreen goXI={() => {}} goMarket={() => { navigated = true; }} /> : mode === 'market' ? <MarketScreen /> : null; };
const mount = async (mode: 'squad' | 'market' | 'none', snapshot?: SaveBlob) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><View mode={mode} /></GameProvider>)); };
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const text = () => document.body.textContent ?? '';
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === label) ?? null;
const click = async (element: HTMLButtonElement | null, label: string) => { if (!element || element.disabled) throw new Error(`Düğme yok: ${label}`); await act(async () => element.click()); };
try {
  await mount('none');
  const snapshot = game.snapshotForBackup() as SaveBlob & Record<string, any>;
  await mount('squad', snapshot);
  const panel = q('[data-testid="squad-planning"]')!;
  const toggle = panel.querySelector<HTMLButtonElement>('button')!;
  check('Kadro planı küçük ekrana uygun biçimde başlangıçta kapalıdır', toggle.getAttribute('aria-expanded') === 'false' && !!panel.querySelector('[hidden]'));
  await click(toggle, 'Kadro planı');
  const displayedNeeds = assessSquadNeeds(game.mySquad, game.tactics[0].formation);
  check('Açılan kadro planı gerçek diziliş ve her hesabın değerlerini gösterir', toggle.getAttribute('aria-expanded') === 'true' && displayedNeeds.every((row) => panel.querySelector(`[data-need="${row.id}"]`)?.textContent?.includes(`${row.available}/${row.target} uygun · ${row.slots} yuva`)));
  check('Panel ikinci mevki çakışmasını ve kondisyon kuralını açıklar', panel.textContent?.includes('İkinci mevkiler gruplar arasında çakışabilir') && panel.textContent?.includes("kondisyonu 40'ın altındaki"));
  await click(button('Gerekçeli piyasa önerilerine git →'), 'Piyasa bağlantısı');
  check('Kadro planından piyasa geçişi kullanıcı eylemiyle çalışır', navigated);

  await mount('market', snapshot);
  const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="market-player"]'));
  check('Piyasa fırsatları kanıtlı açık/değer gerekçesini gösterir', rows.length > 0 && rows.every((row) => row.textContent?.includes('Model değer ₺')) && !!q('[data-testid="market-needs"]'));

  // A generated agent has since signed for another club; its old ID is not ownership.
  const outside = JSON.parse(JSON.stringify(snapshot)); outside.career.day = 100; outside.day = 100;
  const signedAgent = currentMarketFreeAgents(career.seed, Math.floor(100 / 14), 'gecit')[0];
  signedAgent.clubId = other.id; signedAgent.name = 'Tekil İmzalı Oyuncu'; signedAgent.contractYears = 3; signedAgent.foreign = false;
  outside.extraPlayers.push(signedAgent); outside.playerClub[signedAgent.id] = other.id;
  await mount('market', outside);
  await click(button('Oyuncu Ara'), 'Oyuncu Ara');
  const search = q<HTMLInputElement>('[aria-label="Oyuncu veya kulüp ara"]')!;
  await act(async () => { search.value = signedAgent.name; Simulate.change(search); });
  const matching = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="market-player"]')).filter((row) => row.dataset.playerId === signedAgent.id);
  check('Eski serbest oyuncu kimliği aramada güncel kulübüyle bir kez gösterilir', matching.length === 1 && matching[0].textContent?.includes(other.name) && !matching[0].textContent?.includes('Bedelsiz') && matching[0].textContent?.includes('Pencere Kapalı'));
  let purchase!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { purchase = game.buyPlayer(signedAgent, 0, signedAgent.wage); });
  check('Mağaza sınırı da kulübe imzalanmış oyuncuyu kapalı pencerede serbest saymaz', !purchase.ok && purchase.reason?.includes('penceresi kapalı'));

  // A Bosman academy player is stored in extraSquads, not extraPlayers. The
  // existing world record must be moved, never inserted a second time.
  const academySave = JSON.parse(JSON.stringify(snapshot));
  const academyFree = player('academy-bosman', 'ST', { clubId: other.id, contractYears: 0, foreign: false, wage: 10 });
  academySave.extraSquads[other.id] = [academyFree];
  academySave.playerClub[academyFree.id] = 'FA';
  await mount('none', academySave);
  const candidate = game.squads.FA.find((p) => p.id === academyFree.id)!;
  await act(async () => { purchase = game.buyPlayer(candidate, 0, candidate.wage); });
  check('Serbest kalan akademi oyuncusunun imzası dünyadaki kaydı çoğaltmaz', purchase.ok && game.mySquad.filter((p) => p.id === academyFree.id).length === 1 && game.extraPlayers.filter((p) => p.id === academyFree.id).length === 0);

  // Repeated purchase actions in one React batch must charge/transfer only once.
  await mount('none', snapshot);
  const paidTarget = game.squads[other.id].find((p) => !p.foreign)!;
  const beforeBudget = game.budget.tb;
  let first!: ReturnType<typeof game.buyPlayer>, second!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { first = game.buyPlayer(paidTarget, 0.5, paidTarget.wage); second = game.buyPlayer(paidTarget, 0.5, paidTarget.wage); });
  check('Aynı anda yinelenen transfer ikinci kez onaylanmaz veya ücretlendirilmez', first.ok && !second.ok && game.budget.tb === Math.round((beforeBudget - 0.5) * 1000) / 1000 && game.transferLog.filter((row) => row.playerName === paidTarget.name).length === 1);

  // A legacy extraSquads entry is an ownership override even if the original
  // seeded squad also contains the same player; newer playerClub wins over it.
  const legacyMove = JSON.parse(JSON.stringify(snapshot));
  legacyMove.extraSquads[club.id] = [paidTarget];
  await mount('none', legacyMove);
  check('Eski kadro kaydı başlangıç kulübündeki kopyaya üstün gelir', game.mySquad.filter((p) => p.id === paidTarget.id).length === 1 && !game.squads[other.id].some((p) => p.id === paidTarget.id));
  legacyMove.playerClub[paidTarget.id] = other.id;
  await mount('none', legacyMove);
  check('Daha yeni kulüp aktarımı eski kadro kopyasına üstün gelir', !game.mySquad.some((p) => p.id === paidTarget.id) && game.squads[other.id].filter((p) => p.id === paidTarget.id).length === 1);

  const nearFull = JSON.parse(JSON.stringify(snapshot));
  await mount('none', snapshot);
  const fillers = Array.from({ length: 29 - game.mySquad.length }, (_, i) => player(`qa-fill-${i}`, 'CM', { wage: 1 }));
  nearFull.extraSquads[club.id] = fillers;
  await mount('none', nearFull);
  const targets = game.squads[other.id].filter((p) => !p.foreign).slice(0, 2);
  await act(async () => { first = game.buyPlayer(targets[0], 0.5, targets[0].wage); second = game.buyPlayer(targets[1], 0.5, targets[1].wage); });
  check('Aynı anda farklı iki transfer son kadro yerini iki kez kullanamaz', first.ok && !second.ok && game.mySquad.length === 30);

  await mount('none', snapshot);
  const plan = game.tactics[0], width = plan.width === 42 ? 43 : 42;
  await act(async () => {
    game.updateTactic(0, { ...plan, width });
    game.setInbox((messages) => [{ id: 'batch-test', kind: 'yonetim', title: 'Test', body: 'Test', day: 1, read: false }, ...messages]);
    game.setCareer((current) => ({ ...current, boardConfidence: 72 }));
  });
  check('Aynı React grubunda taktik, ileti ve kariyer güncellemeleri birbirini silmez', game.tactics[0].width === width && game.inbox.some((message) => message.id === 'batch-test') && game.career.boardConfidence === 72);
} catch (error) { failures.push('Beklenmeyen ekran hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nSQUAD-PLANNING: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
