// Real provider + IndexedDB across controlled season boundaries: generated and
// migrated players must not age twice, reappear after retirement, or fabricate
// a club's youth players for the free-agent pool.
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
import { CLUBS, INTERNATIONAL_CLUBS, clubById } from '../src/data/clubs';
import { currentMarketFreeAgents, comparisonCandidates } from '../src/data/playerComparison';
import { marketSearchPlayers } from '../src/data/marketOpportunities';
import { genYouthRegen } from '../src/data/gen';
import type { Career, DemoFixture, Player } from '../src/types';

const career: Career = { slot: 3, manager: { name: 'Sezon Sürekliliği', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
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
const advanceSeason = async (source: Snapshot) => { await mount(seasonEnd(source)); let result!: ReturnType<typeof game.advanceDay>; await act(async () => { result = game.advanceDay(); }); if (result.blocked) throw new Error(result.reason); return result; };
try {
  await mount();
  const baseline = snap();
  const agents = currentMarketFreeAgents(career.seed, 0, 'gecit');
  const headroom = Math.round((game.myClub.wageBudget + (game.budget.wbExtra ?? 0)) * 1000) - game.mySquad.reduce((sum, player) => sum + player.wage, 0);
  // This suite tests season continuity, not wage-limit rejection: use a real
  // generated free agent whose contract fits the starting club's budget.
  const candidate = agents.find((p) => !p.foreign && p.age < 30 && p.wage <= headroom)!;
  if (!candidate) throw new Error('Maaş bütçesine uyan uygun serbest oyuncu yok');
  let signed!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { signed = game.buyPlayer(candidate, 0, candidate.wage, 3); });
  check('Gerçek serbest oyuncu imzası dünyada bir kayda dönüşür', signed.ok && game.mySquad.filter((p) => p.id === candidate.id).length === 1 && game.extraPlayers.filter((p) => p.id === candidate.id).length === 1, signed.reason ?? '');
  const signedSave = await save();
  await advanceSeason(signedSave);
  const one = game.playerOf(candidate.id);
  check('İmzalanan serbest oyuncu bir sezonda yalnız bir yaş alır, sözleşmesi bir yıl eksilir', !!one && one.age === candidate.age + 1 && one.contractYears === 2 && one.clubId === career.clubId, `önce=${candidate.age}/3 · sonra=${one?.age}/${one?.contractYears}`);
  const firstSeasonSave = await save(); await mount(firstSeasonSave);
  check('Serbest oyuncunun güncellenmiş sözleşmesi kayıttan aynen açılır', game.playerOf(candidate.id)?.age === candidate.age + 1 && game.playerOf(candidate.id)?.contractYears === 2);
  await advanceSeason(firstSeasonSave);
  const two = game.playerOf(candidate.id);
  check('İkinci sezon sonunda da tek yaş/yıl ilerler ve oyuncu hâlâ kulüptedir', !!two && two.age === candidate.age + 2 && two.contractYears === 1 && two.clubId === career.clubId, `sonra=${two?.age}/${two?.contractYears}/${two?.clubId}`);
  const secondSeasonSave = await save();
  await advanceSeason(secondSeasonSave);
  const expired = game.playerOf(candidate.id);
  check('Sözleşme gerçek üçüncü sezon sonunda sıfıra iner ve Bosman olur', !!expired && expired.age === candidate.age + 3 && expired.contractYears === 0 && expired.clubId === 'FA');
  check('Bosman oyuncu dünyada tekil kalır', Object.values(game.squads).flat().filter((p) => p.id === candidate.id).length === 1);

  // A real swap of the originally generated FA identity must use ownership,
  // not the permanent fa_ prefix, when shown later in the market.
  await mount(signedSave);
  const other = clubById('manisa_spil');
  const target = game.squads[other.id].find((p) => !p.foreign)!;
  let swap!: ReturnType<typeof game.buyPlayer>;
  await act(async () => { swap = game.buyPlayer(target, 0.1, target.wage, 3, 'ilk11', candidate.id); });
  const moved = game.squads[other.id].filter((p) => p.id === candidate.id);
  const search = marketSearchPlayers(game.squads, career.clubId, agents).filter((p) => p.id === candidate.id);
  check('Takasla başka kulübe giden eski serbest oyuncu orada tek ve güncel kulübüyle görünür', swap.ok && moved.length === 1 && search.length === 1 && search[0].clubId === other.id);

  // Hold all seeded players at a non-retirement age with contracts remaining;
  // then the two inserted FAs are the only possible free-pool records.
  await mount(baseline);
  const controlled = clone(baseline);
  for (const player of Object.values(game.squads).flat()) controlled.playerPatch[player.id] = { ...(controlled.playerPatch[player.id] ?? {}), age: 25, contractYears: 3 };
  const freeYoung: Player = { ...agents[0], age: 25, clubId: 'FA', contractYears: 0, important: false };
  const freeOld: Player = { ...agents[1], age: 35, clubId: 'FA', contractYears: 0, important: false };
  controlled.extraPlayers.push(freeYoung, freeOld);
  controlled.playerClub[freeYoung.id] = 'FA'; controlled.playerClub[freeOld.id] = 'FA';
  const closure = await advanceSeason(controlled);
  const young = game.playerOf(freeYoung.id);
  check('Zaten serbest oyuncunun yaşı bir artar, sözleşmesi sıfır kalır', !!young && young.age === 26 && young.contractYears === 0 && young.clubId === 'FA', `sonra=${young?.age}/${young?.contractYears}`);
  check('Kulüpsüz havuz için sahte altyapı takviyesi veya yeniden Bosman haberi üretilmez', game.extraPlayers.length === 2 && !(closure.summary ?? []).some((item) => item.includes('Bosman:')));
  check('Emeklilik yaşına gelen serbest oyuncu piyasadan çıkarılır', game.removedPlayers.includes(freeOld.id) && !game.playerOf(freeOld.id));
  const market = marketSearchPlayers(game.squads, career.clubId, agents.filter((p) => !game.removedPlayers.includes(p.id)));
  const comparison = comparisonCandidates({ squads: game.squads, ownClubId: career.clubId, seed: career.seed, cycleNo: 0, league: 'gecit', removedPlayers: game.removedPlayers, shortlistIds: [freeOld.id], shortlistSnapshots: [freeOld], initial: freeOld });
  check('Emekli aynı fa_ kimliğiyle arama veya karşılaştırmada yeniden görünmez', !market.some((p) => p.id === freeOld.id) && !comparison.some((p) => p.id === freeOld.id));
  const freeSave = await save(); await mount(freeSave);
  check('Serbest havuzu ve emeklilik kaydı yeniden açılınca korunur', game.playerOf(freeYoung.id)?.contractYears === 0 && game.removedPlayers.includes(freeOld.id) && !game.playerOf(freeOld.id));

  // Expiring contracts count as departures before the 19-player floor is
  // replenished; new season youngsters do not immediately age or lose a year.
  await mount(baseline);
  const depleted = clone(baseline);
  for (const player of Object.values(game.squads).flat()) depleted.playerPatch[player.id] = { ...(depleted.playerPatch[player.id] ?? {}), age: 25, contractYears: 3 };
  const departed = game.mySquad.slice(0, 7);
  departed.forEach((p) => { depleted.playerPatch[p.id].contractYears = 1; });
  await advanceSeason(depleted);
  const newcomer = genYouthRegen(clubById(career.clubId), career.seed, 2, 0);
  const actual = game.playerOf(newcomer.id);
  check('Bosman ayrılıkları sonrası gerçek kulüp 19 kişiye tamamlanır', game.mySquad.length === 19 && departed.every((p) => game.playerOf(p.id)?.clubId === 'FA'));
  check('Yeni sezon altyapı oyuncusu üretildiği yıl yaş veya sözleşme kaybetmez', !!actual && actual.age === newcomer.age && actual.contractYears === newcomer.contractYears, `beklenen=${newcomer.age}/${newcomer.contractYears} · gerçek=${actual?.age}/${actual?.contractYears}`);
  const youthSave = await save(); await advanceSeason(youthSave);
  const aged = game.playerOf(newcomer.id);
  check('Altyapı oyuncusu sonraki sezonda yalnız bir yaş ve bir sözleşme yılı ilerler', !!aged && aged.age === newcomer.age + 1 && aged.contractYears === newcomer.contractYears! - 1);

  // Repeated controlled closures exercise accumulation, not a naturally played
  // career: fixture results are supplied by seasonEnd, not simulated games.
  await mount(baseline);
  let worldSave = snap(), worldsValid = true, reloadsValid = true;
  for (let i = 0; i < 10; i++) {
    await advanceSeason(worldSave);
    const worldPlayers = Object.values(game.squads).flat();
    const ids = worldPlayers.map((player) => player.id);
    worldsValid &&= ids.length === new Set(ids).size && [...CLUBS, ...INTERNATIONAL_CLUBS].every((club) => (game.squads[club.id]?.length ?? 0) >= 19)
      && [...(game.squads.FA ?? []), ...(game.squads.free ?? [])].every((player) => player.contractYears === 0)
      && worldPlayers.every((player) => !game.removedPlayers.includes(player.id));
    if (i % 3 === 2) {
      const expectedIds = [...ids].sort().join('|');
      const saved = await save(); await mount(saved);
      reloadsValid &&= game.seasonNo === i + 2 && Object.values(game.squads).flat().map((player) => player.id).sort().join('|') === expectedIds;
    }
    worldSave = snap();
  }
  check('On kontrollü sezon geçişinde 60 kulüp, tekil oyuncular ve serbest sözleşmeleri tutarlıdır', worldsValid);
  check('Çok sezonlu dünyada üç ayrı kayıt/yükleme oyuncu kimliklerini korur', reloadsValid);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nPLAYER-SEASON-CONTINUITY: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
