// Career opportunities and timeline: only saved facts, with explicit confirmation.
import 'fake-indexeddb/auto';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Element: dom.window.Element, SVGElement: dom.window.SVGElement, localStorage: dom.window.localStorage, Image: dom.window.Image, getComputedStyle: dom.window.getComputedStyle.bind(dom.window), IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.matchMedia = (() => ({ matches: false, media: '', onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } })) as any;
(globalThis as any).matchMedia = dom.window.matchMedia;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { careerOpportunities, jobMoveMessageId, parseJobMoveMessage } from '../src/data/jobs';
import { buildCareerTimeline } from '../src/data/careerTimeline';
import { CLUBS, clubById } from '../src/data/clubs';
import { GameProvider, useGame } from '../src/store/game';
import { readSave, type SaveBlob } from '../src/store/persist';
import { Hub } from '../src/screens/Hub';
import { CareerTimeline } from '../src/components/CareerTimeline';
import type { Career, InboxMsg, MatchArchiveEntry, TableRow } from '../src/types';

const club = clubById('denizli_yesilova');
const career: Career = { slot: 2, manager: { name: 'Kariyer Testi', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId: club.id, seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, key = 0, passed = 0;
const failures: string[] = [];
const check = (label: string, condition: unknown, detail = '') => { if (condition) passed++; else failures.push(label); console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const View: React.FC<{ mode: 'hub' | 'timeline' | 'none' }> = ({ mode }) => { game = useGame(); return mode === 'hub' ? <Hub go={() => {}} /> : mode === 'timeline' ? <CareerTimeline seasonNo={game.seasonNo} day={game.career.day} reports={game.matchReports} transfers={game.transferLog} trophies={game.career.trophyCabinet} inbox={game.inbox} /> : null; };
const mount = async (mode: 'hub' | 'timeline' | 'none', snapshot?: SaveBlob) => { await act(async () => root.render(<GameProvider key={++key} career={career} snapshot={snapshot}><View mode={mode} /></GameProvider>)); };
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === label) ?? null;
const click = async (element: HTMLButtonElement | null, label: string) => { if (!element || element.disabled) throw new Error(`Düğme yok: ${label}`); await act(async () => element.click()); };
const msg = (seasonNo: number, day: number, id: string): InboxMsg => ({ id: jobMoveMessageId(seasonNo, day, id), kind: 'yonetim', title: 'İmzalandı', body: 'Test', day, read: false });

try {
  await mount('none');
  const baseline = clone(game.snapshotForBackup() as SaveBlob & Record<string, any>);
  const leagueOf = baseline.leagueOf;
  const table = clone(baseline.table);
  table.gecit = table.gecit.map((row: TableRow) => ({ ...row, p: 5, pts: row.clubId === club.id ? 15 : 3, gf: row.clubId === club.id ? 9 : 2, ga: row.clubId === club.id ? 1 : 5 })).sort((a: TableRow, b: TableRow) => b.pts - a.pts);
  const opponent = CLUBS.find((item) => item.league === 'gecit' && item.id !== club.id)!;
  const reports = [27, 34, 41, 48, 55].map((day, i) => ({ id: `qa-report-${i}`, seasonNo: 1, day, comp: 'lig', homeId: club.id, awayId: opponent.id, hg: 1, ag: 0, xgHome: 1, xgAway: 0.5, playerRows: {}, playerClubIds: {} } as MatchArchiveEntry));
  const input = { clubs: CLUBS, leagueOf, table, currentClubId: club.id, confidence: 70, seasonNo: 1, day: 80, inbox: [] as InboxMsg[], reports };
  const tooFew = careerOpportunities({ ...input, reports: [...reports.slice(0, 3), reports[0]] });
  check('Tekrarlanan maçlar deneyimi şişirmez; dört gerçek kayıt gereklidir', tooFew.offers.length === 0 && tooFew.reason?.includes('(3/4)'));
  const options = careerOpportunities(input);
  check('Beş maç, ilk dört ve %70 güven bir üst lig adayını açar', options.upperLeagueUnlocked && options.offers.length === 3 && options.offers.some((offer) => offer.league === 'zirve') && options.offers.every((offer) => offer.club.id !== club.id));
  check('Güven %70 altındayken üst lig adayı açılmaz', !careerOpportunities({ ...input, confidence: 69 }).upperLeagueUnlocked && careerOpportunities({ ...input, confidence: 69 }).offers.every((offer) => offer.league !== 'zirve'));
  const arrival = msg(1, 45, club.id);
  check('Önceki görevdeki maçlar yeni görevin deneyimini doldurmaz', careerOpportunities({ ...input, inbox: [arrival] }).reason?.includes('(2/4)'));
  const sameSeasonMove = msg(1, 70, opponent.id);
  check('Aynı sezonda 30 günlük bekleme ve 30. gün sınırı doğrudur', careerOpportunities({ ...input, inbox: [sameSeasonMove] }).reason?.includes('20 gün') && careerOpportunities({ ...input, day: 100, inbox: [sameSeasonMove] }).offers.length === 3);
  check('Sezon sıfırlamasından kalan sayaç yeni sezonda da engeller', careerOpportunities({ ...input, cooldownDays: 7 }).reason?.includes('7 gün'));
  const old = { ...sameSeasonMove, id: 'job-70' }, wrongDay = { ...sameSeasonMove, day: 69 }, badClub = msg(1, 70, 'nonexistent');
  check('Eski, bozuk ve bilinmeyen kulüplü iletiler bekleme süresi uydurmaz', careerOpportunities({ ...input, inbox: [old, wrongDay, badClub] }).offers.length === 3 && parseJobMoveMessage(wrongDay) === null);
  const moments = buildCareerTimeline({ seasonNo: 2, day: 20, reports: [], transfers: [], inbox: [sameSeasonMove, sameSeasonMove, old, wrongDay, badClub, msg(3, 1, opponent.id)] });
  check('Hikâye yalnız doğrulanmış görev iletisini sezon/günle bir kez yerleştirir', moments.total === 1 && moments.chapters[0]?.dated[0]?.kind === 'job' && moments.chapters[0].seasonNo === 1 && moments.chapters[0].dated[0].day === 70);

  const prepared = clone(baseline);
  prepared.career.day = 80; prepared.career.week = 12; prepared.career.boardConfidence = 70; prepared.day = 80;
  prepared.table = table; prepared.matchReports = reports;
  prepared.fixtures = prepared.fixtures.map((f: any) => f.day <= 80 ? { ...f, played: true, hg: 1, ag: 0 } : f);
  prepared.friendlies = prepared.friendlies.map((f: any) => ({ ...f, played: true, hg: 1, ag: 0 }));
  prepared.cup.fixtures = prepared.cup.fixtures.map((f: any) => f.day <= 80 ? { ...f, played: true, hg: 1, ag: 0 } : f);
  await mount('hub', prepared);
  check('Yönetim nabzı kayıtlı formu, hedefi ve gerçek lig sırasını gösterir', !!document.querySelector('[data-testid="career-pulse"]') && document.body.textContent?.includes('1. sıra (5 kulüp maçı)') && document.body.textContent?.includes('G – G – G – G – G'));
  const budget = game.budget.tb, current = game.career.clubId;
  await click(button('Fırsatları incele →'), 'Fırsatları incele');
  check('Fırsat paneli modelin sınırını ve üst lig koşulunu açıklar', !!document.querySelector('[data-testid="career-opportunities"]') && document.body.textContent?.includes('boşlukları veya görüşme sonucu simüle edilmez') && document.body.textContent?.includes('en az 5 kayıtlı lig maçı'));
  const candidate = game.careerOpportunities.offers[0];
  const card = document.querySelector<HTMLElement>(`[data-job-club="${candidate.club.id}"]`)!;
  await click(card.querySelector('button'), 'Görevi değerlendir');
  check('Kulüp değişimi hemen yapılmaz; sonuçları içeren ayrı onay gösterilir', !!document.querySelector('[data-testid="career-job-confirm"]') && game.career.clubId === current && game.budget.tb === budget && document.body.textContent?.includes('devam eden projesi'));
  await click(button('Vazgeç'), 'Vazgeç');
  check('Vazgeçmek bütçeyi ve görevi değiştirmez', game.career.clubId === current && game.budget.tb === budget && !document.querySelector('[data-testid="career-job-confirm"]'));
  await click(document.querySelector<HTMLButtonElement>(`[data-job-club="${candidate.club.id}"] button`), 'Görevi tekrar değerlendir');
  await click(button('Görevi kabul et'), 'Görevi kabul et');
  check('Kullanıcı onayı görevi değiştirir ve son kulüp varlıklarını korur', game.career.clubId === candidate.club.id && game.career.clubDevelopments?.[club.id]?.budget?.tb === budget && game.career.jobCooldownDays === 30 && !game.career.jobSearch);
  let saved = false; await act(async () => { saved = await game.saveNow(); });
  const persisted = (await readSave(career.slot))?.blob;
  check('Yeni görev ve bekleme kaydı IndexedDB’ye yazılır', saved && persisted?.career.clubId === candidate.club.id && persisted.career.jobCooldownDays === 30);
  await mount('timeline', persisted);
  check('Yeniden açılan hikâyede gerçek görev kaydı görünür', document.body.textContent?.includes(candidate.club.name) && document.body.textContent?.includes('Teknik direktörlük görevi başladı'));
  const job = buildCareerTimeline({ seasonNo: game.seasonNo, day: game.career.day, inbox: game.inbox }).chapters.flatMap((chapter) => chapter.dated).find((moment) => moment.kind === 'job');
  check('Hikâyedeki görev tarihi imza kaydındaki gün ve sezonla aynıdır', job?.kind === 'job' && job.seasonNo === 1 && job.day === 80 && job.clubId === candidate.club.id);

  const blocked = clone(prepared); blocked.career.day = 83; blocked.day = 83;
  const fixture = blocked.fixtures.find((f: any) => f.day === 83 && (f.homeId === club.id || f.awayId === club.id));
  fixture.played = false;
  await mount('none', blocked);
  check('Bugünkü maç tamamlanmadan gönüllü görev değişimi sunulmaz ve kabul edilmez', game.careerOpportunities.offers.length === 0 && !!game.careerOpportunities.reason?.includes('bugünkü') && !game.acceptCareerOpportunity(candidate.club.id).ok);
} catch (error) { failures.push('Beklenmeyen test hatası'); console.error(error); }
finally { await act(async () => root.unmount()); }
console.log(`\nCAREER-OPPORTUNITIES: ${passed}/${passed + failures.length} geçti`);
if (failures.length) { console.error('Başarısız:', failures.join(', ')); process.exitCode = 1; }
