// Diagnostic only. Uses the real provider, schedules, quick-match engine and
// days, without changing fixtures, results, contracts, cash or club strength.
// Policy: no transfers, renewals, facilities or board requests; choose the
// free option on each culture issue; stop if dismissed. Not a player forecast.
// An early-cup champion is reported as a warning, not silently counted as a
// successful competition; this diagnostic does not repair historical results.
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
import { clubById } from '../src/data/clubs';
import { balanceM, matchdayGate, stadiumStatus } from '../src/data/clubDevelopment';
import { monthlyClubFinance } from '../src/data/clubEconomy';
import type { Career } from '../src/types';

const clubs = (process.env.HM26_CLUBS ?? 'adana_seyhan,denizli_yesilova,mardin_dara').split(',');
const seasons = Number(process.env.HM26_SEASONS ?? 2);
if (!Number.isInteger(seasons) || seasons < 1 || seasons > 5 || clubs.length === 0) throw new Error('1–5 sezon ve en az bir kulüp belirt');
const root = createRoot(document.getElementById('root')!);
let game!: ReturnType<typeof useGame>;
const View = () => { game = useGame(); return null; };
const errors: string[] = [];
let monthChecks = 0, matchChecks = 0, gateChecks = 0, reloadChecks = 0, cupChecks = 0, complete = 0, dismissed = 0, earlyCupWarnings = 0;
try {
  for (let index = 0; index < clubs.length; index++) {
    const clubId = clubs[index], club = clubById(clubId), slot = (index % 3 + 1) as 1 | 2 | 3;
    const career: Career = { slot, manager: { name: `Ekonomi Ornek ${index + 1}`, portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 }, clubId, seed: 12345, day: 1, week: 1, settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true }, pending: { marketShortlist: [], activeProject: null } };
    await act(async () => root.render(<></>));
    await act(async () => { await deleteSave(slot); });
    await act(async () => root.render(<GameProvider key={clubId} career={career}><View /></GameProvider>));
    let steps = 0, played = 0, months = 0, gates = 0, minCash = game.budget.tb, negDays = 0, issueCount = 0;
    let seasonStart = game.budget.tb, seasonLeague = game.myLeague, seasonPlayed = 0, seasonMonths = 0, seasonGates = 0;
    let seasonMin = game.budget.tb, seasonNegDays = 0, notedCup = false;
    console.log(`START ${clubId} league=${game.myLeague} cash=${game.budget.tb} cap=${game.myClub.wageBudget} payroll=${game.mySquad.reduce((sum,p) => sum+p.wage,0)}B`);
    while (game.seasonNo <= seasons && steps++ < seasons * 800) {
      if (game.career.jobSearch) {
        dismissed++;
        console.log(`CENSORED ${clubId} season=${game.seasonNo} day=${game.career.day} cash=${game.budget.tb} min=${minCash} reason=dismissal`);
        break;
      }
      if (game.career.pendingCultureIssue) {
        const issue = game.career.pendingCultureIssue;
        const choice = issue.kind === 'community' ? 'defer' : issue.kind === 'ultras' ? 'firm_statement' : issue.kind === 'ffp' ? 'appeal' : 'stand_by';
        let result!: ReturnType<typeof game.resolveCultureIssue>;
        const before = game.budget.tb;
        await act(async () => { result = game.resolveCultureIssue(issue.id, choice); });
        if (!result.ok || game.budget.tb !== before) throw new Error(`Ücretsiz karar başarısız: ${issue.kind} ${result.reason}`);
        issueCount++;
        continue;
      }
      const fixture = game.nextFixture;
      if (fixture && fixture.day < game.career.day) throw new Error(`${clubId} oynanmamış geçmiş fikstür: ${fixture.comp} ${fixture.day} < ${game.career.day}`);
      if (fixture && fixture.day === game.career.day) {
        const before = game.budget.tb;
        const isHomeGate = fixture.homeId === clubId && !(fixture.comp === 'kupa-ko' && fixture.koRound === 'Final');
        const gate = isHomeGate ? matchdayGate(stadiumStatus(club, game.career.clubDevelopments?.[clubId]).capacity).incomeM : 0;
        await act(async () => { game.playLeagueMatch(fixture); });
        played++; seasonPlayed++; matchChecks++;
        if (isHomeGate) { gates++; seasonGates++; gateChecks++; }
        if (game.budget.tb !== balanceM(before + gate)) errors.push(`${clubId} gate day ${fixture.day}: expected ${balanceM(before + gate)}, actual ${game.budget.tb}`);
        minCash = Math.min(minCash, game.budget.tb); seasonMin = Math.min(seasonMin, game.budget.tb);
        continue;
      }
      const priorSeason = game.seasonNo, nextDay = game.career.day + 1, before = game.budget.tb;
      const priorCup = game.cup;
      const finance = monthlyClubFinance(club, game.myLeague, game.mySquad, game.career.clubFacilities ?? club.facilities);
      let day!: ReturnType<typeof game.advanceDay>;
      await act(async () => { day = game.advanceDay(); });
      if (day.blocked) throw new Error(`${clubId} day ${nextDay - 1}: ${day.reason}`);
      const transitioned = game.seasonNo !== priorSeason;
      if (!transitioned && game.cup.champion && game.cup.rounds.at(-1)?.name !== 'Final' && !notedCup) {
        const round = game.cup.rounds.at(-1);
        console.warn(`⚠ EARLY-CUP ${clubId} season=${priorSeason} observedDay=${game.career.day} champion=${game.cup.champion} lastRound=${round?.name} roundDay=${round?.day} ties=${round?.ties.length}`);
        earlyCupWarnings++; notedCup = true;
      }
      const finale = transitioned ? game.seasonFinale : null;
      const prizes = { zirve: [25, 15, 10, 8, 5, 2], gecit: [9, 6.5, 4.5, 3.5, 2, 0.8], kok: [4.5, 3, 2.2, 1.6, 0.8, 0.3] };
      if (transitioned && !finale) throw new Error(`${clubId} sezon sonunda özet yok`);
      const prize = finale ? prizes[seasonLeague][Math.min(finale.rank - 1, 5)] : 0;
      if (nextDay % 30 === 0) {
        months++; seasonMonths++; monthChecks++;
        const expected = balanceM(balanceM(before + finance.netB / 1000) + prize);
        const report = game.inbox.find((item) => item.id === `fin-${nextDay}`)?.body ?? '';
        if (game.budget.tb !== expected || !report.includes(`Sponsorluk: ₺${(finance.sponsorB / 1000).toFixed(3)}M`)
          || !report.includes(`Maaş: ₺${(finance.payrollB / 1000).toFixed(3)}M`)) errors.push(`${clubId} season ${priorSeason} day ${nextDay}: expected ${expected}, actual ${game.budget.tb}`);
      } else if (transitioned && game.budget.tb !== balanceM(before + prize)) {
        errors.push(`${clubId} season ${priorSeason} prize: expected ${balanceM(before + prize)}, actual ${game.budget.tb}`);
      }
      minCash = Math.min(minCash, game.budget.tb); seasonMin = Math.min(seasonMin, game.budget.tb);
      if (game.budget.tb < 0) { negDays++; seasonNegDays++; }
      if (transitioned) {
        complete++; cupChecks++;
        const roundNames = ['Son 16', 'Çeyrek Final', 'Yarı Final', 'Final'];
        const final = priorCup.rounds.at(-1), tie = final?.ties[0], champion = finale?.cupWinnerId;
        const completeTree = priorCup.rounds.length === 4 && priorCup.rounds.every((round, i) => round.name === roundNames[i]
          && round.ties.length === [8, 4, 2, 1][i] && (i === 3 || round.ties.every((item) => !!item.winner)));
        const recordedFinal = !!tie && !!champion && (tie.winner === champion || (!tie.winner && final?.day === nextDay
          && tie.homeId !== clubId && tie.awayId !== clubId && [tie.homeId, tie.awayId].includes(champion)
          && day.summary.some((line) => line.includes(clubById(champion).name) && line.includes("Miras Kupası'nı kazandı"))));
        if (!completeTree || !recordedFinal) errors.push(`${clubId} season ${priorSeason}: missing genuine final/champion`);
        console.log(`SEASON ${clubId} n=${priorSeason} closingDay=${nextDay} lastCupRound=${final?.name} cupChampion=${champion} league=${seasonLeague}->${game.myLeague} matches=${seasonPlayed} months=${seasonMonths} gates=${seasonGates} start=${seasonStart} end=${game.budget.tb} min=${seasonMin} negativeDays=${seasonNegDays} rank=${finale?.rank} promotion=${finale?.promoted} relegation=${finale?.relegated} cultureTotal=${issueCount}`);
        const expected = { cash: game.budget.tb, extra: game.budget.wbExtra, season: game.seasonNo, league: game.myLeague,
          contracts: game.mySquad.map((player) => [player.id, player.wage, player.contractYears]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))) };
        let saved = false;
        await act(async () => { saved = await game.saveNow(); });
        const whileMounted = await readSave(slot);
        // A fast diagnostic can leave hundreds of automatic save timers pending.
        // Close the old provider before reading the revision for the new one;
        // otherwise a late write legitimately makes that revision stale.
        await act(async () => root.render(<></>));
        const record = await readSave(slot);
        if (!saved || !record || record.blob.budget.tb !== expected.cash || record.blob.seasonNo !== expected.season) {
          throw new Error(`${clubId} season ${priorSeason}: save failed or changed during unmount`);
        }
        if (whileMounted?.meta.updatedAt !== record.meta.updatedAt) console.log(`SAVE-DRAIN ${clubId} season=${priorSeason} previousRevision=${whileMounted?.meta.updatedAt} currentRevision=${record.meta.updatedAt}`);
        await act(async () => root.render(<GameProvider key={`${clubId}-${record.blob.seasonNo}`} career={career} snapshot={record.blob} initialUpdatedAt={record.meta.updatedAt}><View /></GameProvider>));
        reloadChecks++;
        const contracts = game.mySquad.map((player) => [player.id, player.wage, player.contractYears]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
        if (game.budget.tb !== expected.cash || game.budget.wbExtra !== expected.extra || game.seasonNo !== expected.season
          || game.myLeague !== expected.league || JSON.stringify(contracts) !== JSON.stringify(expected.contracts)) errors.push(`${clubId} season ${priorSeason} reload mismatch`);
        await act(async () => { game.clearSeasonFinale(); });
        seasonStart = game.budget.tb; seasonLeague = game.myLeague; seasonPlayed = 0; seasonMonths = 0; seasonGates = 0;
        seasonMin = game.budget.tb; seasonNegDays = 0; notedCup = false;
      }
    }
    if (steps >= seasons * 800) errors.push(`${clubId} exceeded turn limit`);
    console.log(`END ${clubId} season=${game.seasonNo} day=${game.career.day} totalMatches=${played} totalMonths=${months} totalGates=${gates} issues=${issueCount} min=${minCash} negativeDays=${negDays} steps=${steps}`);
  }
} catch (error) { errors.push(`Unexpected: ${error instanceof Error ? error.stack : String(error)}`); }
finally { await act(async () => root.unmount()); }
console.log(`PLAYTHROUGH: completed=${complete}, dismissed=${dismissed}, monthlyChecks=${monthChecks}, matchChecks=${matchChecks}, paidGates=${gateChecks}, cupChecks=${cupChecks}, saveReloadChecks=${reloadChecks}, earlyCupWarnings=${earlyCupWarnings}, accountingErrors=${errors.length}`);
for (const error of errors) console.error('❌', error);
if (errors.length) process.exitCode = 1;
