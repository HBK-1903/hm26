// Bounded real-provider playthroughs for liquidity, paid facility projects and
// player loans. No money, scores, offers, fixtures or board confidence are
// injected. "natural" uses the automatic XI; "stress" deliberately selects
// weak/out-of-position eligible players until board confidence falls below 40,
// then uses the automatic XI to try to keep the job. Both use actual quick
// match results at 100 challenge points; a dismissal censors the career.
// The default project policy spends without a reserve, matching earlier runs.
// An optional 'reserve' policy follows the UI's advisory three-month buffer;
// it does not change the provider or inject funding.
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
import { CLUBS, clubById } from '../src/data/clubs';
import { balanceM, facilityProjectQuote, stadiumStatus, type FacilityKind } from '../src/data/clubDevelopment';
import { leagueWageBudgetB } from '../src/data/clubEconomy';
import { inWindow } from '../src/data/calendar';
import { canAddForeign, clubAcceptsLoan, loanWage, onLoan } from '../src/data/market';
import { FORMATION_SLOTS } from '../src/engine/profiles';
import { positionMod, positionOverall } from '../src/engine/ratings';
import type { Career, Facilities, LeagueId, Player } from '../src/types';

const clubs = (process.env.HM26_CLUBS ?? 'adana_seyhan,denizli_yesilova,mardin_dara').split(',').filter(Boolean);
const seasons = Number(process.env.HM26_SEASONS ?? 3), seed = Number(process.env.HM26_SEED ?? 12345);
const mode = process.env.HM26_MODE ?? 'natural';
const projectPolicy = process.env.HM26_PROJECT_POLICY ?? 'unreserved';
if (!clubs.length || clubs.some((id) => !CLUBS.some((club) => club.id === id)) || !Number.isSafeInteger(seed)
  || !Number.isInteger(seasons) || seasons < 1 || seasons > 5 || !['natural', 'stress'].includes(mode)
  || !['unreserved', 'reserve'].includes(projectPolicy)) {
  throw new Error('Geçerli kulüpler, tamsayı seed, 1–5 sezon, natural/stress modu ve unreserved/reserve proje politikası belirt');
}
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>, mountKey = 0;
const View = () => { game = useGame(); return null; };
const errors: string[] = [];
let checks = 0, completed = 0, censored = 0, reloads = 0;
const totals = { projectStarts: 0, projectRejects: 0, reserveSkips: 0, reserveWaits: 0, projectCompletions: 0, carriedProjects: 0, loanIn: 0, loanOut: 0,
  noLoanIn: 0, noLoanOut: 0, returnedLoans: 0, matches: 0, stressMatches: 0, months: 0, gates: 0, promotions: 0, relegations: 0 };
const assert = (ok: unknown, detail: string) => { checks++; if (!ok) errors.push(detail); };
const money = (value: number) => balanceM(value);
const wages = (players: readonly Player[]) => players.reduce((sum, player) => sum + player.wage, 0);
const prizeTable: Record<LeagueId, number[]> = { zirve: [25, 15, 10, 8, 5, 2], gecit: [9, 6.5, 4.5, 3.5, 2, 0.8], kok: [4.5, 3, 2.2, 1.6, 0.8, 0.3] };
// Independent expected rates: do not import the production calculation here.
const sponsorRate: Record<LeagueId, number> = { zirve: 28, gecit: 18, kok: 10 };
const startingContracts = () => game.mySquad.map((player) => [player.id, player.wage, player.contractYears]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const durableView = () => ({ season: game.seasonNo, day: game.career.day, league: game.myLeague, cash: game.budget.tb,
  // Old/fresh careers may omit clubFacilities; readSave fills the documented
  // club defaults. Compare the effective levels, not undefined vs defaults.
  facilities: game.career.clubFacilities ?? clubById(game.career.clubId).facilities, project: game.career.pending.activeProject, development: game.career.clubDevelopments?.[game.career.clubId],
  loans: game.loans ?? [], loanPlayers: (game.loans ?? []).map((loan) => [loan.playerId, game.clubOfPlayer(loan.playerId), game.playerOf(loan.playerId)?.wage, game.playerOf(loan.playerId)?.contractYears]),
  contracts: startingContracts(), extra: game.budget.wbExtra ?? 0 });

type Metrics = { opening: number; league: LeagueId; spendM: number; gateM: number; sponsorM: number; payrollM: number; facilityM: number;
  starts: number; completions: number; inLoans: number; outLoans: number; matches: number; stressMatches: number; months: number; gates: number;
  leagueW: number; leagueD: number; leagueL: number; min: number; negativeDays: number; maxPayroll: number; midReload: boolean; };
const newMetrics = (): Metrics => ({ opening: game.budget.tb, league: game.myLeague, spendM: 0, gateM: 0, sponsorM: 0, payrollM: 0, facilityM: 0,
  starts: 0, completions: 0, inLoans: 0, outLoans: 0, matches: 0, stressMatches: 0, months: 0, gates: 0,
  leagueW: 0, leagueD: 0, leagueL: 0, min: game.budget.tb, negativeDays: 0, maxPayroll: wages(game.mySquad), midReload: false });

try {
  for (let index = 0; index < clubs.length; index++) {
    const clubId = clubs[index], club = clubById(clubId), slot = (index % 3 + 1) as 1 | 2 | 3;
    const career: Career = { slot, manager: { name: `Ekonomi Baskı ${index + 1}`, portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'efsanevi', challengePoints: 100 }, clubId, seed, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
    await act(async () => root.render(<></>)); await deleteSave(slot);
    await act(async () => root.render(<GameProvider key={++mountKey} career={career}><View /></GameProvider>));
    let metrics = newMetrics(), overallMin = game.budget.tb, steps = 0, issues = 0;
    const done = new Set<string>();
    const touch = () => {
      metrics.min = Math.min(metrics.min, game.budget.tb); overallMin = Math.min(overallMin, game.budget.tb);
      metrics.maxPayroll = Math.max(metrics.maxPayroll, wages(game.mySquad));
      assert(Number.isFinite(game.budget.tb) && Number.isSafeInteger(wages(game.mySquad)), `${clubId}: geçersiz kasa/bordro`);
    };
    const log = (action: string, detail: Record<string, unknown>) => console.log(`ACTION ${JSON.stringify({ club: clubId, seed, mode, projectPolicy, season: game.seasonNo, day: game.career.day, action, ...detail })}`);
    const reload = async (label: string) => {
      const expected = JSON.stringify(durableView());
      let saved = false; await act(async () => { saved = await game.saveNow(); });
      await act(async () => root.render(<></>));
      const record = await readSave(slot); if (!saved || !record) throw new Error(`${clubId}: ${label} kaydı yok`);
      await act(async () => root.render(<GameProvider key={++mountKey} career={career} snapshot={record.blob} initialUpdatedAt={record.meta.updatedAt}><View /></GameProvider>));
      const actual = JSON.stringify(durableView());
      reloads++; assert(actual === expected, `${clubId}: ${label} kasa/proje/tesis/kiralık/sözleşme reload farkı`);
      if (actual !== expected) {
        const a = JSON.parse(actual), e = JSON.parse(expected);
        for (const key of new Set([...Object.keys(a), ...Object.keys(e)])) if (JSON.stringify(a[key]) !== JSON.stringify(e[key])) {
          console.error(`RELOAD-DIFF ${clubId} ${label} ${key}: ${JSON.stringify(e[key])} -> ${JSON.stringify(a[key])}`);
        }
      }
    };
    const attemptProject = async () => {
      if (game.career.pending.activeProject) return;
      const facilities = game.career.clubFacilities ?? club.facilities, development = game.career.clubDevelopments?.[clubId];
      const order: FacilityKind[] = game.career.day === 290 ? ['analysis', 'training', 'health', 'academy', 'stadium']
        : ['stadium', 'training', 'health', 'analysis', 'academy'];
      // Exercise an unaffordable real quote without silently skipping it.
      const quotes = order.map((kind) => ({ kind, quote: facilityProjectQuote(club, facilities, development, kind) })).filter((row) => !!row.quote);
      const unaffordable = quotes.find((row) => row.quote!.costM > game.budget.tb);
      if (unaffordable) {
        const before = game.budget.tb; let denied!: ReturnType<typeof game.startFacilityProject>;
        await act(async () => { denied = game.startFacilityProject(unaffordable.kind); });
        totals.projectRejects++;
        assert(!denied.ok && game.budget.tb === before && !game.career.pending.activeProject, `${clubId}: parasız tesis reddi kasa/proje değiştirdi`);
      }
      const affordable = quotes.filter((row) => row.quote!.costM <= game.budget.tb);
      if (!affordable.length) { log('project-unaffordable', { cash: game.budget.tb, quotes: quotes.map((row) => [row.kind, row.quote!.costM]) }); return; }
      // Independent replica of the *advisory* screen calculation. The default
      // policy continues to spend without reservation for paired comparison.
      const financeB = Math.round(club.strength * sponsorRate[game.myLeague]) - wages(game.mySquad)
        - Object.values(facilities).reduce((sum, level) => sum + level * 30, 0);
      const buffer = (kind: FacilityKind) => Math.max(0, -(financeB - (kind === 'stadium' ? 0 : 30))) * 3;
      const selected = affordable.find((row) => {
        if (projectPolicy === 'unreserved') return true;
        const remainingB = Math.round(money(game.budget.tb - row.quote!.costM) * 1000);
        if (remainingB >= buffer(row.kind)) return true;
        totals.reserveSkips++; return false;
      });
      if (!selected) {
        totals.reserveWaits++;
        log('project-reserve-wait', { cash: game.budget.tb, affordable: affordable.map((row) => [row.kind, row.quote!.costM, buffer(row.kind) / 1000]) });
        return;
      }
      const { kind, quote } = selected, q = quote!;
      if (projectPolicy === 'reserve') assert(Math.round(money(game.budget.tb - q.costM) * 1000) >= buffer(kind), `${clubId}: rezerv politikası ihlal edildi`);
      const tierCosts = [1, 2.1, 3.8, 6.2], tierDays = [30, 45, 60, 90];
      const expectedCost = Math.round(tierCosts[q.level - 1] * (kind === 'stadium' ? 1.5 : 1) * 100) / 100;
      const expectedDays = Math.round(tierDays[q.level - 1] * (kind === 'stadium' ? 1.5 : 1));
      assert(q.costM === expectedCost && q.days === expectedDays, `${clubId}: tesis teklif maliyeti/süresi uyuşmazlığı`);
      const before = game.budget.tb; let first!: ReturnType<typeof game.startFacilityProject>, twice!: ReturnType<typeof game.startFacilityProject>;
      await act(async () => { first = game.startFacilityProject(kind); twice = game.startFacilityProject(kind); });
      assert(first.ok && !twice.ok && game.budget.tb === money(before - q.costM)
        && game.career.pending.activeProject?.kind === kind && game.career.pending.activeProject.daysLeft === q.days,
      `${clubId}: tesis başlangıcı/çift işlem/kasa uyuşmazlığı ${kind}`);
      if (first.ok) { totals.projectStarts++; metrics.starts++; metrics.spendM = money(metrics.spendM + q.costM); }
      log('project-start', { kind, cost: q.costM, days: q.days, cash: game.budget.tb, level: q.level, next: q.nextLevel }); touch();
    };
    const attemptLoans = async () => {
      if (!inWindow(game.career.day)) return;
      const oldCash = game.budget.tb;
      if (!(game.loans ?? []).some((loan) => loan.fromClub === clubId && loan.seasonNo === game.seasonNo)) {
        const candidates = game.mySquad.filter((p) => p.group !== 'GK' && !p.important && p.age <= 31 && p.contractYears >= 2 && !onLoan(game.loans ?? [], p.id))
          .sort((a, b) => a.ratings.gen - b.ratings.gen || b.wage - a.wage || a.id.localeCompare(b.id));
        let success = false;
        for (const p of candidates) {
          const payroll = wages(game.mySquad), size = game.mySquad.length;
          let result!: ReturnType<typeof game.loanOut>; await act(async () => { result = game.loanOut(p.id); });
          if (!result.ok) { assert(game.budget.tb === oldCash, `${clubId}: kiralık ret kasayı değiştirdi`); continue; }
          const entry = game.loans?.find((loan) => loan.playerId === p.id);
          assert(game.budget.tb === oldCash && wages(game.mySquad) === payroll - p.wage && game.mySquad.length === size - 1
            && entry?.fromClub === clubId && game.clubOfPlayer(p.id) === entry?.toClub, `${clubId}: dış kiralık kasa/bordro/sahiplik ${p.id}`);
          totals.loanOut++; metrics.outLoans++; success = true;
          log('loan-out', { player: p.id, wage: p.wage, years: p.contractYears, to: entry?.toClub, payroll: wages(game.mySquad) }); break;
        }
        if (!success) totals.noLoanOut++;
      }
      if (!(game.loans ?? []).some((loan) => loan.toClub === clubId && loan.seasonNo === game.seasonNo)) {
        const headroom = Math.max(0, Math.round((game.myClub.wageBudget + (game.budget.wbExtra ?? 0)) * 1000) - wages(game.mySquad));
        const candidates = CLUBS.filter((parent) => parent.id !== clubId).flatMap((parent) => {
          const squad = game.squads[parent.id] ?? [];
          return squad.filter((p) => p.age <= 31 && p.contractYears >= 2 && canAddForeign(game.mySquad, game.myLeague, p).ok
            && !onLoan(game.loans ?? [], p.id) && loanWage(p) <= headroom && clubAcceptsLoan(parent.strength, squad.length, p, false));
        }).sort((a, b) => b.ratings.gen - a.ratings.gen || a.wage - b.wage || a.id.localeCompare(b.id));
        let success = false;
        for (const p of candidates) {
          const payroll = wages(game.mySquad), size = game.mySquad.length, share = loanWage(p);
          let result!: ReturnType<typeof game.loanIn>; await act(async () => { result = game.loanIn(p); });
          if (!result.ok) { assert(game.budget.tb === oldCash, `${clubId}: kiralık alma reddi kasayı değiştirdi`); continue; }
          const entry = game.loans?.find((loan) => loan.playerId === p.id);
          assert(game.budget.tb === oldCash && wages(game.mySquad) === payroll + share && game.mySquad.length === size + 1
            && entry?.fromClub === p.clubId && entry?.parentWage === p.wage && game.playerOf(p.id)?.wage === share,
          `${clubId}: iç kiralık maaş payı/sahiplik ${p.id}`);
          totals.loanIn++; metrics.inLoans++; success = true;
          log('loan-in', { player: p.id, parent: p.clubId, parentWage: p.wage, share, years: p.contractYears, payroll: wages(game.mySquad) }); break;
        }
        if (!success) totals.noLoanIn++;
      }
      touch();
    };
    const chooseLineup = () => {
      const available = game.mySquad.filter((player) => player.injuredDays <= 0 && player.suspendedMatches <= 0);
      const used = new Set<string>();
      return FORMATION_SLOTS['4-3-3'].map((group) => {
        const options = available.filter((player) => !used.has(player.id)).sort((a, b) =>
          positionOverall(group, a.ratings) * positionMod(a, group) - positionOverall(group, b.ratings) * positionMod(b, group) || a.id.localeCompare(b.id));
        const chosen = options[0]; if (chosen) used.add(chosen.id); return chosen?.id ?? null;
      });
    };

    console.log(`START ${JSON.stringify({ club: clubId, seed, mode, projectPolicy, seasons, challenge: 100, league: game.myLeague, cash: game.budget.tb, payroll: wages(game.mySquad), cap: Math.round(game.myClub.wageBudget * 1000) })}`);
    while (game.seasonNo <= seasons && steps++ < seasons * 900) {
      if (game.career.jobSearch) {
        // This is a partial season: no league prize is added and it is not
        // counted as completed, but the observed transactions still reconcile.
        const reconciled = money(metrics.opening - metrics.spendM + metrics.gateM + metrics.sponsorM - metrics.payrollM - metrics.facilityM);
        assert(game.budget.tb === reconciled, `${clubId}: kovulma anı kısmi sezon defteri ${reconciled} != ${game.budget.tb}`);
        censored++; console.log(`CENSORED ${JSON.stringify({ club: clubId, seed, mode, projectPolicy, season: game.seasonNo, day: game.career.day,
          opening: metrics.opening, cash: game.budget.tb, min: metrics.min, negativeDays: metrics.negativeDays,
          spendM: metrics.spendM, gateM: metrics.gateM, sponsorM: metrics.sponsorM, payrollM: metrics.payrollM, facilityM: metrics.facilityM,
          inLoans: metrics.inLoans, outLoans: metrics.outLoans, starts: metrics.starts, matches: metrics.matches, stressMatches: metrics.stressMatches,
          leagueW: metrics.leagueW, leagueD: metrics.leagueD, leagueL: metrics.leagueL, reconciled, reason: game.career.jobSearch.reason })}`); break;
      }
      if (game.career.pendingCultureIssue) {
        const issue = game.career.pendingCultureIssue;
        const choice = issue.kind === 'community' ? 'defer' : issue.kind === 'ultras' ? 'firm_statement' : issue.kind === 'ffp' ? 'appeal' : 'stand_by';
        const before = game.budget.tb; let result!: ReturnType<typeof game.resolveCultureIssue>;
        await act(async () => { result = game.resolveCultureIssue(issue.id, choice); });
        assert(result.ok && game.budget.tb === before, `${clubId}: ücretsiz kültür kararı ${issue.kind}: ${result.reason}`); issues++; continue;
      }
      const dayKey = `${game.seasonNo}:${game.career.day}`;
      if (!done.has(dayKey)) {
        done.add(dayKey);
        if ([2, 168].includes(game.career.day)) await attemptLoans();
        if ([3, 80, 160, 240, 290].includes(game.career.day)) await attemptProject();
        if (game.career.day >= 15 && !metrics.midReload) { metrics.midReload = true; await reload('devam eden sezon'); }
      }
      const fixture = game.nextFixture;
      if (fixture && fixture.day < game.career.day) throw new Error(`${clubId}: geçmiş maç ${fixture.comp} ${fixture.day}`);
      if (fixture && fixture.day === game.career.day) {
        const before = game.budget.tb, isGate = fixture.homeId === clubId && !(fixture.comp === 'kupa-ko' && fixture.koRound === 'Final');
        const upgrades = stadiumStatus(club, game.career.clubDevelopments?.[clubId]).upgrades;
        const capacity = club.capacity + Math.round(club.capacity * 0.25 * upgrades / 100) * 100;
        const gate = isGate ? Math.round((Math.floor(capacity * 0.65) * 50 / 1_000_000 + Number.EPSILON) * 100) / 100 : 0;
        const stress = mode === 'stress' && (game.career.boardConfidence ?? 70) >= 40 && !game.career.ultimatum;
        let result!: ReturnType<typeof game.playLeagueMatch>;
        await act(async () => {
          if (mode === 'stress') game.updateTactic(0, { ...game.tactics[0], formation: '4-3-3', customLineup: stress ? chooseLineup() : undefined });
          result = game.playLeagueMatch(fixture);
        });
        totals.matches++; metrics.matches++;
        if (stress) { totals.stressMatches++; metrics.stressMatches++; }
        if (isGate) { totals.gates++; metrics.gates++; metrics.gateM = money(metrics.gateM + gate); }
        if (fixture.comp === 'lig') {
          const own = fixture.homeId === clubId ? result.hg : result.ag, other = fixture.homeId === clubId ? result.ag : result.hg;
          if (own > other) metrics.leagueW++; else if (own === other) metrics.leagueD++; else metrics.leagueL++;
        }
        assert(game.budget.tb === money(before + gate), `${clubId}: gün ${fixture.day} kapı geliri ${before}+${gate} != ${game.budget.tb}`); touch(); continue;
      }
      const previousSeason = game.seasonNo, nextDay = game.career.day + 1, before = game.budget.tb, priorCup = game.cup;
      const project = game.career.pending.activeProject ? { ...game.career.pending.activeProject } : null;
      const beforeFacilities: Facilities = { ...(game.career.clubFacilities ?? club.facilities) };
      const beforeCapacity = stadiumStatus(club, game.career.clubDevelopments?.[clubId]).capacity;
      const postFacilities = { ...beforeFacilities };
      if (project && project.daysLeft <= 1 && project.kind !== 'stadium') postFacilities[project.kind] = Math.min(5, postFacilities[project.kind] + 1);
      const sponsorB = Math.round(club.strength * sponsorRate[game.myLeague]), payrollB = wages(game.mySquad);
      const facilityB = Object.values(postFacilities).reduce((sum, level) => sum + level * 30, 0);
      const priorLoans = (game.loans ?? []).map((loan) => ({ ...loan, player: game.playerOf(loan.playerId) }));
      let day!: ReturnType<typeof game.advanceDay>; await act(async () => { day = game.advanceDay(); });
      if (day.blocked) throw new Error(`${clubId}: gün ${nextDay - 1} ${day.reason}`);
      const transitioned = game.seasonNo !== previousSeason, finale = transitioned ? game.seasonFinale : null;
      if (transitioned && !finale) throw new Error(`${clubId}: sezon özeti yok`);
      const prize = finale ? prizeTable[metrics.league][Math.min(finale.rank - 1, 5)] : 0;
      const month = nextDay % 30 === 0, monthNet = (sponsorB - payrollB - facilityB) / 1000;
      if (month) {
        totals.months++; metrics.months++; metrics.sponsorM = money(metrics.sponsorM + sponsorB / 1000);
        metrics.payrollM = money(metrics.payrollM + payrollB / 1000); metrics.facilityM = money(metrics.facilityM + facilityB / 1000);
        const report = game.inbox.find((item) => item.id === `fin-${nextDay}`)?.body ?? '';
        assert(report.includes(`Sponsorluk: ₺${(sponsorB / 1000).toFixed(3)}M`) && report.includes(`Maaş: ₺${(payrollB / 1000).toFixed(3)}M`)
          && report.includes(`Tesis: ₺${(facilityB / 1000).toFixed(3)}M`), `${clubId}: ${nextDay} aylık sponsor/bordro/tesis raporu`);
      }
      assert(game.budget.tb === money(money(before + (month ? monthNet : 0)) + prize), `${clubId}: gün ${nextDay} kasa uyumsuz ${before} -> ${game.budget.tb}`);
      if (project) {
        if (project.daysLeft > 1) {
          assert(game.career.pending.activeProject?.kind === project.kind && game.career.pending.activeProject.daysLeft === project.daysLeft - 1,
            `${clubId}: proje gün sayacı ${project.kind}/${project.daysLeft}`);
          if (transitioned) totals.carriedProjects++;
        } else {
          totals.projectCompletions++; metrics.completions++;
          assert(!game.career.pending.activeProject && JSON.stringify(game.career.clubFacilities) === JSON.stringify(postFacilities), `${clubId}: tesis tamamlama/seviye`);
          if (project.kind === 'stadium') assert(stadiumStatus(club, game.career.clubDevelopments?.[clubId]).capacity > beforeCapacity, `${clubId}: stat kapasitesi artmadı`);
          log('project-completed', { kind: project.kind, facilities: game.career.clubFacilities, capacity: stadiumStatus(club, game.career.clubDevelopments?.[clubId]).capacity });
        }
      }
      touch(); if (game.budget.tb < 0) metrics.negativeDays++;
      if (transitioned) {
        completed++;
        const final = priorCup.rounds.at(-1), tie = final?.ties[0], winner = finale!.cupWinnerId;
        const genuine = !!tie && !!winner && (tie.winner === winner || (!tie.winner && final?.day === nextDay
          && tie.homeId !== clubId && tie.awayId !== clubId && [tie.homeId, tie.awayId].includes(winner)
          && day.summary.some((line) => line.includes(clubById(winner).name) && line.includes("Miras Kupası'nı kazandı"))));
        assert(priorCup.rounds.length === 4 && genuine, `${clubId}: gerçek kupa finali yok`);
        for (const loan of priorLoans) {
          if (!loan.player || loan.seasonNo >= game.seasonNo) continue;
          const expectedClub = loan.player.contractYears <= 1 ? 'FA' : loan.fromClub;
          const expectedWage = loan.parentWage ?? loan.player.wage;
          assert(!game.loans?.some((item) => item.playerId === loan.playerId)
            && game.clubOfPlayer(loan.playerId) === expectedClub && game.playerOf(loan.playerId)?.wage === expectedWage
            && game.playerOf(loan.playerId)?.contractYears === Math.max(0, loan.player.contractYears - 1), `${clubId}: kiralık iade/ücret ${loan.playerId}`);
          totals.returnedLoans++;
        }
        assert(Math.round(game.myClub.wageBudget * 1000) === leagueWageBudgetB(club, game.myLeague), `${clubId}: lig değişikliği tavanı`);
        if (finale!.promoted) totals.promotions++; if (finale!.relegated) totals.relegations++;
        const reconciled = money(metrics.opening - metrics.spendM + metrics.gateM + metrics.sponsorM - metrics.payrollM - metrics.facilityM + prize);
        assert(game.budget.tb === reconciled, `${clubId}: sezon defteri ${reconciled} != ${game.budget.tb}`);
        console.log(`SEASON ${JSON.stringify({ club: clubId, seed, mode, projectPolicy, n: previousSeason, closingDay: nextDay, league: `${metrics.league}->${game.myLeague}`,
          opening: metrics.opening, end: game.budget.tb, min: metrics.min, negativeDays: metrics.negativeDays, spendM: metrics.spendM, starts: metrics.starts, completions: metrics.completions,
          projectCarried: game.career.pending.activeProject ?? null, inLoans: metrics.inLoans, outLoans: metrics.outLoans, gateM: metrics.gateM,
          sponsorM: metrics.sponsorM, payrollM: metrics.payrollM, facilityM: metrics.facilityM, prize, rank: finale!.rank, points: finale!.pts,
          wdl: [metrics.leagueW, metrics.leagueD, metrics.leagueL], matches: metrics.matches, stressMatches: metrics.stressMatches,
          gates: metrics.gates, months: metrics.months, maxPayrollB: metrics.maxPayroll, promotion: finale!.promoted, relegation: finale!.relegated, cupWinner: winner, reconciled })}`);
        await reload('sezon sonu'); await act(async () => { game.clearSeasonFinale(); }); metrics = newMetrics();
      }
    }
    if (steps >= seasons * 900) errors.push(`${clubId}: adım sınırına ulaşıldı`);
    console.log(`END ${JSON.stringify({ club: clubId, seed, mode, projectPolicy, season: game.seasonNo, day: game.career.day, cash: game.budget.tb, min: overallMin, issues, steps })}`);
  }
} catch (error) { errors.push(`Beklenmeyen hata: ${error instanceof Error ? error.stack : String(error)}`); }
finally { await act(async () => root.unmount()); }
console.log(`ADVERSITY ${JSON.stringify({ seed, mode, projectPolicy, requestedCareers: clubs.length, requestedSeasonsEach: seasons, completed, censored, reloads, checks, ...totals, errors: errors.length })}`);
for (const error of errors) console.error('❌', error);
if (errors.length) process.exitCode = 1;
