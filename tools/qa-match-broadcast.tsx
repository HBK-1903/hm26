// Maç önü yayını: gerçek GameProvider ve MatchSession ile seçili kadro ve yan etkiler.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).Element = dom.window.Element;
(globalThis as any).SVGElement = dom.window.SVGElement;
(globalThis as any).localStorage = dom.window.localStorage;
(globalThis as any).Image = dom.window.Image;
(globalThis as any).getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { GameProvider, useGame } from '../src/store/game';
import { readSave, SAVE_VERSION, type SaveBlob } from '../src/store/persist';
import { MatchPrep } from '../src/screens/MatchPrep';
import { clubById } from '../src/data/clubs';
import { MatchSession } from '../src/engine/session';
import { buildEngineInput } from '../src/engine/adapter';
import { aiDefaultTactic } from '../src/engine/tactics';
import { pitchTeamColors } from '../src/components/assets/pitchPresentation';
import { positionLabel } from '../src/data/positionLabels';
import type { Career, DemoFixture } from '../src/types';

const career = { slot: 3, manager: { name: 'Yayın Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 },
  clubId: 'denizli_yesilova', seed: 12345, day: 1, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null } } as Career;
let g: ReturnType<typeof useGame>;
let sessionActive = false;
const onSession = (active: boolean) => { sessionActive = active; };
const Harness: React.FC<{ prep: boolean }> = ({ prep }) => { g = useGame(); return prep ? <MatchPrep go={() => {}} onMatchSessionChange={onSession} /> : null; };
const root = createRoot(dom.window.document.getElementById('root')!);
let key = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failures.push(name); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };
const q = <T extends Element = HTMLElement>(selector: string) => dom.window.document.querySelector<T>(selector);
const all = <T extends Element = HTMLElement>(selector: string) => Array.from(dom.window.document.querySelectorAll<T>(selector));
const id = (testId: string) => q<HTMLButtonElement>(`[data-testid="${testId}"]`);
const body = () => dom.window.document.body.textContent ?? '';
const click = async (element: HTMLButtonElement | null, name: string) => { if (!element || element.disabled) throw new Error(`Tıklanamadı: ${name}`); await act(async () => element.click()); };
const clickId = (testId: string) => click(id(testId), testId);
const mount = async (prep: boolean, snapshot?: SaveBlob) => { key++; await act(async () => root.render(<GameProvider key={key} career={career} snapshot={snapshot}><Harness prep={prep} /></GameProvider>)); };
await mount(false);
await act(async () => { await g.saveNow(); });
const baseline = (await readSave(career.slot))?.blob as SaveBlob & Record<string, any>;
if (!baseline) throw new Error('Başlangıç kaydı yok');
const players = [...g.mySquad];
if (players.length < 15) throw new Error('Test için yeterli kadro yok');

const fixtureSave = (side: 'home' | 'away', requireAlternate = false) => {
  const save = structuredClone(baseline) as SaveBlob & Record<string, any>;
  const own = save.fixtures.filter((f: DemoFixture) => f.comp === 'lig' && f.league === save.leagueOf[career.clubId] && (f.homeId === career.clubId || f.awayId === career.clubId));
  const fixture = own.find((f: DemoFixture) => (side === 'home' ? f.homeId === career.clubId : f.awayId === career.clubId)
    && (!requireAlternate || pitchTeamColors(clubById(f.homeId), clubById(f.awayId)).alternateAway));
  if (!fixture) throw new Error(`${side} maç fikstürü yok`);
  for (const f of own) f.played = true;
  fixture.played = false; fixture.day = save.career.day;
  save.cup.fixtures = []; save.cup.rounds = []; save.friendlies = []; save.international.cups = [];
  const injury = (canPlayWithRisk: boolean) => ({ type: 'adale_gerilmesi', name: 'Test sakatlığı', daysRemaining: 5, severity: 'hafif', canPlayWithRisk });
  save.playerPatch[players[0].id] = { ...(save.playerPatch[players[0].id] ?? {}), injuredDays: 5, injury: injury(true) };
  save.playerPatch[players[1].id] = { ...(save.playerPatch[players[1].id] ?? {}), injuredDays: 5, injury: injury(false) };
  save.playerPatch[players[2].id] = { ...(save.playerPatch[players[2].id] ?? {}), suspendedMatches: 2 };
  // Deliberately includes stale approvals; the engine must filter them too.
  save.riskPlayIds = [players[0].id, players[1].id, players[3].id, 'missing-player'];
  save.tactics[1] = { ...save.tactics[1], name: 'Özel Test Planı', formation: '3-5-2',
    customLineup: players.slice(0, 11).map((p) => p.id), customBench: [players[14].id, players[13].id] };
  return save;
};
const engine = (index: number) => {
  const f = g.nextFixture!;
  const home = clubById(f.homeId), away = clubById(f.awayId);
  const side = f.homeId === g.career.clubId ? 'home' : 'away';
  const tactic = g.tactics[index];
  const input = buildEngineInput({ homeClub: home, awayClub: away,
    homeSquad: g.squads[home.id] ?? [], awaySquad: g.squads[away.id] ?? [],
    homeTactic: side === 'home' ? tactic : aiDefaultTactic(home, away), awayTactic: side === 'away' ? tactic : undefined,
    seed: 20260803 + f.day * 101 + f.homeId.length * 13, settings: g.career.settings,
    derby: home.derby === away.id, userSide: side, challengeClubId: g.career.clubId,
    challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] });
  return { input, side, home, away, match: new MatchSession(input) };
};
const choosePlan = () => click(q<HTMLButtonElement>('[aria-label="Maç planı seçimi"] button:nth-child(2)'), 'ikinci taktik');
const presentedSlots = () => all('[data-testid="broadcast-player"]').map((node) => ({ id: node.getAttribute('data-player-id'), group: node.getAttribute('data-slot-group'), name: node.querySelector('strong')?.textContent?.replace(/^#\d+\s*·\s*/, '') }));
const presentedPositionCopyMatches = (expected: { id: string; group: string }[]) => {
  const rows = all('[data-testid="broadcast-player"]');
  return rows.length === expected.length && rows.every((node, index) => {
    const player = g.playerOf(expected[index].id);
    return !!player && node.querySelector('span')?.textContent === positionLabel(expected[index].group)
      && node.querySelector('small')?.textContent === `Doğal mevki: ${positionLabel(player.group)}`;
  });
};
const walkoutPositionCopyMatches = (expected: { id: string; group: string }[]) => {
  const rows = all('[data-testid="walkout-player"]');
  return rows.length === expected.length && rows.every((node, index) => {
    const player = g.playerOf(expected[index].id), title = node.querySelector('title')?.textContent ?? '';
    return !!player && title.includes(`Doğal mevki: ${positionLabel(player.group)}`)
      && title.includes(`Maç görevi: ${positionLabel(expected[index].group)}`);
  });
};

for (const side of ['home', 'away'] as const) {
  // Away fixture deliberately clashes, so live pitch selects the alternate kit.
  const save = fixtureSave(side, side === 'away');
  await mount(true, save);
  await choosePlan();
  const current = engine(1), slots = current.match.getSlots(current.side).map((s) => ({ id: s.player.id, group: s.slotGroup, name: s.player.name }));
  const before = JSON.stringify(g.snapshotForBackup());
  const expectedResult = JSON.stringify(new MatchSession(current.input).finishNow());
  check(`${side}: özel 3-5-2 planında motor onaylı sakatı seçer, yasaklı/cezalıyı çıkarır`, slots.length === 11
    && slots.some((p) => p.id === players[0].id) && !slots.some((p) => p.id === players[1].id || p.id === players[2].id)
    && JSON.stringify(g.riskPlayIds) === JSON.stringify([players[0].id]));
  await clickId('open-match-broadcast');
  check(`${side}: yayın gerçek iki kulüp ve ev sahibi stadını gösterir, maç başlamaz`, !!q('[data-testid="match-broadcast-intro"]')
    && body().includes(current.home.name) && body().includes(current.away.name) && body().includes(current.home.stadium)
    && !sessionActive && !q('[role="timer"]'));
  await clickId('broadcast-lineup-open');
  check(`${side}: kadro sırası ve Türkçe görev/doğal mevki gerçek MatchSession ilk 11'i ile aynı`, JSON.stringify(presentedSlots()) === JSON.stringify(slots)
    && presentedPositionCopyMatches(slots) && (q('[data-testid="match-broadcast-intro"]')?.textContent ?? '').includes('3-5-2'), JSON.stringify(presentedSlots()));
  await clickId('broadcast-open-walkout');
  const ceremony = all('[data-testid="walkout-player"]').map((node) => ({ id: node.getAttribute('data-player-id'), group: node.getAttribute('data-slot-group'), name: node.querySelector('title')?.textContent?.split(' · ')[0] }));
  check(`${side}: sahaya çıkan 2D oyuncular gerçek motorun kadrosu, sırası ve Türkçe mevkileridir`, JSON.stringify(ceremony) === JSON.stringify(slots)
    && walkoutPositionCopyMatches(slots) && q('[data-testid="match-walkout"]')?.getAttribute('data-motion') === 'reduced'
    && all('[data-testid="walkout-player"]').every((node) => node.getAttribute('data-progress') === '1.000'), JSON.stringify(ceremony));
  const colors = pitchTeamColors(current.home, current.away), kit = colors[side];
  const alternate = side === 'away' && colors.alternateAway;
  check(`${side}: seremoni forması canlı sahanın ana/alternatif rengiyle aynıdır`, (side === 'home' || alternate)
    && q('[data-testid="match-walkout"]')?.getAttribute('data-kit') === (alternate ? 'alternate' : 'primary')
    && all('[data-testid="walkout-player"]').every((node) => node.getAttribute('data-kit-color') === kit.fill && node.getAttribute('data-kit-trim') === kit.outline)
    && (q('[data-testid="match-walkout"]')?.textContent ?? '').includes('Alternatif forma') === alternate, `${current.home.id} - ${current.away.id}: ${kit.fill} / ${kit.outline}`);
  check(`${side}: seremonide gerçek ev sahibi stadı vardır, maç ve kariyer ilerlemez`, (q('[data-testid="walkout-scene"] svg')?.getAttribute('aria-label') ?? '').includes(current.home.stadium)
    && before === JSON.stringify(g.snapshotForBackup()) && !sessionActive && !q('[role="timer"]'));
  const rosterSummary = q<HTMLElement>('[data-testid="walkout-roster"] summary');
  if (rosterSummary) await act(async () => { rosterSummary.click(); });
  const rosterRows = all('[data-testid="walkout-roster"] li');
  check(`${side}: sahaya çıkış kadro dökümü doğal mevki ve maç görevini ayrı yazar`, rosterRows.length === slots.length && rosterRows.every((node, index) => {
    const player = g.playerOf(slots[index].id);
    return !!player && (node.textContent ?? '').includes(`Maç görevi: ${positionLabel(slots[index].group)}`)
      && (node.textContent ?? '').includes(`Doğal mevki: ${positionLabel(player.group)}`);
  }));
  await clickId('walkout-back');
  check(`${side}: seremoniden seçili kadroya dönülür, odak sahneyi açan kontroldedir`, q('[data-testid="match-broadcast-intro"]')?.getAttribute('data-stage') === 'lineup'
    && dom.window.document.activeElement === id('broadcast-open-walkout'));
  await clickId('broadcast-back');
  check(`${side}: geri dönmek maçı veya kariyeri değiştirmez`, q('[data-testid="match-broadcast-intro"]')?.getAttribute('data-stage') === 'fixture'
    && before === JSON.stringify(g.snapshotForBackup()) && !sessionActive);
  await click(q<HTMLButtonElement>('[role="dialog"][aria-modal="true"] [aria-label="Kapat"]'), 'yayını kapat');
  check(`${side}: aç-kapat sonrası aynı girişten motorun tam sonucu değişmez`, !q('[data-testid="match-broadcast-intro"]')
    && before === JSON.stringify(g.snapshotForBackup()) && expectedResult === JSON.stringify(new MatchSession(engine(1).input).finishNow()));
}

const awaySave = fixtureSave('away');
await mount(true, awaySave);
await clickId('open-arrival');
await clickId('arrival-open-broadcast');
check('Geliş sahnesinden yayın açılabilir; canlı maç henüz başlamaz', !q('[data-testid="arrival-scene"]') && !!q('[data-testid="match-broadcast-intro"]') && !sessionActive);
await clickId('broadcast-lineup-open');
await clickId('broadcast-open-walkout');
await clickId('walkout-start');
check('Seremonideki manuel maç düğmesi gerçek canlı oturumu başlatır', sessionActive && !q('[data-testid="match-broadcast-intro"]') && !!q('[role="timer"]'));
await mount(false, awaySave);
check('Canlı oturumdan ayrılınca işaret temizlenir', !sessionActive);
await mount(true, awaySave);
await clickId('open-match-broadcast');
await clickId('broadcast-skip');
check('Yayını atla, gerçek canlı maça doğrudan geçer', sessionActive && !!q('[role="timer"]') && !q('[data-testid="match-broadcast-intro"]'));
await mount(false, awaySave);

const early = fixtureSave('away');
const f = early.fixtures.find((item: DemoFixture) => !item.played && (item.homeId === career.clubId || item.awayId === career.clubId));
f.day++;
await mount(true, early);
check('Maç günü değilken yayın, geliş ve maça başlama devre dışıdır', !!id('open-match-broadcast')?.disabled && !!id('open-arrival')?.disabled
  && !!all<HTMLButtonElement>('button').find((el) => /Maç için \d+ gün kaldı/.test(el.textContent ?? ''))?.disabled && !sessionActive);

const unavailable = fixtureSave('home');
unavailable.riskPlayIds = [];
for (const player of players) unavailable.playerPatch[player.id] = { ...(unavailable.playerPatch[player.id] ?? {}), injuredDays: 7, suspendedMatches: 0 };
await mount(true, unavailable);
await clickId('open-match-broadcast'); await clickId('broadcast-lineup-open');
check('Uygun oyuncu yoksa kadro uydurulmaz ve açıklayıcı boş durum gösterilir', presentedSlots().length === 0 && body().includes('gösterilecek oyuncu bulunmuyor')
  && !!id('broadcast-open-walkout')?.disabled && !q('[data-testid="walkout-player"]'));
await click(q<HTMLButtonElement>('[role="dialog"][aria-modal="true"] [aria-label="Kapat"]'), 'boş yayını kapat');

for (const count of [1, 3]) {
  const shortSave = fixtureSave('away');
  shortSave.riskPlayIds = [];
  const available = new Set(players.slice(0, count).map((player) => player.id));
  for (const player of players) shortSave.playerPatch[player.id] = { ...(shortSave.playerPatch[player.id] ?? {}),
    injuredDays: available.has(player.id) ? 0 : 7, injury: undefined, suspendedMatches: 0 };
  await mount(true, shortSave); await choosePlan();
  const actual = engine(1), expected = actual.match.getSlots(actual.side).map((slot) => ({ id: slot.player.id, group: slot.slotGroup, name: slot.player.name }));
  const before = JSON.stringify(g.snapshotForBackup());
  await clickId('open-match-broadcast'); await clickId('broadcast-lineup-open');
  check(`${count} uygun oyuncu: eksik kadro dürüstçe sayılır, sahne isteğe bağlı açılabilir`, expected.length === count
    && presentedSlots().length === count && body().includes(`Kullanılabilir kadrodan ${count} oyuncu seçilebildi`) && !id('broadcast-open-walkout')?.disabled);
  await clickId('broadcast-open-walkout');
  const shown = all('[data-testid="walkout-player"]').map((node) => ({ id: node.getAttribute('data-player-id'), group: node.getAttribute('data-slot-group'), name: node.querySelector('title')?.textContent?.split(' · ')[0] }));
  check(`${count} uygun oyuncu: seremonide motorun gerçek oyuncuları dışında kimse üretilmez`, JSON.stringify(shown) === JSON.stringify(expected)
    && all('[data-testid="walkout-player"]').every((node) => node.getAttribute('data-progress') === '1.000')
    && before === JSON.stringify(g.snapshotForBackup()) && !sessionActive, JSON.stringify(shown));
  await click(q<HTMLButtonElement>('[role="dialog"][aria-modal="true"] [aria-label="Kapat"]'), 'kısa kadro seremonisini kapat');
}

await mount(true, awaySave);
await click(all<HTMLButtonElement>('button').find((el) => (el.textContent ?? '').includes('Simüle Et (hızlı sonuç)')) ?? null, 'hızlı sonuç');
check('Hızlı simülasyon açılış olmadan sonuç verir', body().includes('Hızlı Simülasyon Sonucu') && !q('[data-testid="match-broadcast-intro"]') && !sessionActive);
check('Yeni sunum için kayıt sürümü veya alanı eklenmedi', g.snapshotForBackup().version === SAVE_VERSION && SAVE_VERSION === 5
  && !Object.keys(g.snapshotForBackup()).some((name) => /broadcastIntro|matchIntro|introScene/i.test(name)));
await act(async () => root.unmount());
dom.window.close();
console.log(`\nMAÇ ÖNÜ YAYINI PROVIDER: ${passed}/${passed + failures.length}`);
if (failures.length) { console.error('Başarısız:', failures.join(' | ')); process.exitCode = 1; }
