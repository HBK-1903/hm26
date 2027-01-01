// QA-only entry point using the real IndexedDB provider and application shell.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { GameProvider, useGame } from '../src/store/game';
import { readSave, parseImportFile, exportSaveFile } from '../src/store/persist';
import { AppShell } from '../src/screens/Shell';
import type { CareerSettings, Screen } from '../src/types';
import { applyComfortSettings, applyTheme, type ThemePref } from '../src/utils/comfort';
import { MatchSession } from '../src/engine/session';
import { isActiveOnPitch, resolveKeeper } from '../src/engine/profiles';
import { buildEngineInput, matchEventsToDemo } from '../src/engine/adapter';
import { aiDefaultTactic } from '../src/engine/tactics';
import { clubById } from '../src/data/clubs';
import { liveSessionHash, makeLiveCheckpoint, restoreLiveCheckpoint, type LiveMatchViewState } from '../src/engine/liveCheckpoint';
import { toSimulationInput } from '../src/engine/adapters/simulationInput';
import { deterministicReplayHash } from '../src/engine/core/commandLog';
import { audio } from '../src/audio/engine';
import { broadcastScore, halftimeScoreFromFacts, possessionTraceForEvent } from '../src/engine/liveBroadcast';
import { momentForRevealedEvent } from '../src/engine/liveMoments';
import { toStadiumPoint } from '../src/engine/pitch-ai';

const broadcastSounds: { kind: string; sequence: string | null }[] = [];
let audioObserved = false;
let releaseBroadcastFailure: (() => void) | undefined;
let slowBroadcastPitchApplied = false;
function observeBroadcastAudio() {
  broadcastSounds.length = 0;
  if (audioObserved) return;
  audioObserved = true;
  const play = audio.play.bind(audio), pulse = audio.pulseCrowd.bind(audio), reaction = audio.playCrowdReaction.bind(audio);
  const sequence = () => document.querySelector('[aria-label="Son maç gelişmesi"]')?.getAttribute('data-broadcast-sequence') ?? null;
  audio.play = (kind) => { broadcastSounds.push({ kind, sequence: sequence() }); play(kind); };
  audio.pulseCrowd = (amount) => { broadcastSounds.push({ kind: `pulse:${amount}`, sequence: sequence() }); pulse(amount); };
  audio.playCrowdReaction = (kind) => { broadcastSounds.push({ kind: `crowd:${kind}`, sequence: sequence() }); reaction(kind); };
}

const career: any = {
  slot: 1, manager: { name: 'Canlı QA', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 45 },
  clubId: 'denizli_yesilova', seed: 12345, day: 6, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: true, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null },
};
function Shell() {
  const g = useGame();
  const [pendingScreen, setPendingScreen] = React.useState<Screen | null>(null);
  (window as any).__liveStore = {
    snapshot: () => g.snapshotForBackup(),
    observeBroadcastAudio,
    broadcastSounds: () => [...broadcastSounds],
    // Independent engine oracle for the optional pre-match presentation.
    introFacts: (index = 0) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const tactic = g.tactics[index] ?? g.tactics[0];
      const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
        homeSquad: g.squads[home.id] ?? [], awaySquad: g.squads[away.id] ?? [],
        homeTactic: side === 'home' ? tactic : aiDefaultTactic(home, away), awayTactic: side === 'away' ? tactic : undefined,
        seed: 20260803 + fixture.day * 101 + home.id.length * 13, settings: g.career.settings, derby: home.derby === away.id,
        userSide: side, challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] }));
      return { home: { name: home.name, stadium: home.stadium }, away: { name: away.name }, side,
        formation: tactic.formation, planName: tactic.name,
        slots: session.getSlots(side).map((slot) => ({ id: slot.player.id, group: slot.slotGroup, name: slot.player.name, shirt: slot.player.kitNumber ?? null })) };
    },
    setIntroPlan: () => g.updateTactic(1, { ...g.tactics[1], name: 'Yayın QA Planı', formation: '3-5-2',
      customLineup: g.mySquad.slice(0, 11).map((player) => player.id).reverse(), customBench: g.mySquad.slice(11, 15).map((player) => player.id) }),
    introAudio: () => ({ active: !!(audio as any).crowdSource, bed: !!(audio as any).bedSource, prefs: audio.getPrefs(),
      crowdGain: (audio as any).crowdGain?.gain.value ?? null, masterGain: (audio as any).masterGain?.gain.value ?? null, reactions: (audio as any).audienceSources.size, buffers: (audio as any).audienceBuffers.size }),
    setIntroAudio: (prefs: { master?: number; crowd?: number; fx?: number }) => audio.setPrefs(prefs),
    armBroadcastWriteFailure: () => {
      const originalStep = MatchSession.prototype.step;
      const originalTransaction = IDBDatabase.prototype.transaction;
      let fail = false;
      IDBDatabase.prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
        if (fail && args[1] === 'readwrite') throw new DOMException('QA: yayın kaydı başarısız', 'QuotaExceededError');
        return originalTransaction.apply(this, args);
      } as IDBDatabase['transaction'];
      MatchSession.prototype.step = function () {
        const fresh = originalStep.call(this);
        MatchSession.prototype.step = originalStep;
        fail = true;
        return fresh;
      };
      releaseBroadcastFailure = () => { fail = false; MatchSession.prototype.step = originalStep; IDBDatabase.prototype.transaction = originalTransaction; };
    },
    releaseBroadcastFailure: () => { releaseBroadcastFailure?.(); releaseBroadcastFailure = undefined; },
    // Simulate a ready canvas that silently drops a goal cue. The real UI must
    // time out into its fallback instead of trapping the match. QA-only patch.
    armStalledGoalPitch: async () => {
      const { PitchScene } = await import('../src/components/assets/PhaserPitch');
      const prototype = PitchScene.prototype as any;
      const original = prototype.processEvent;
      prototype.processEvent = function (event: { kind?: string }) {
        if (event.kind === 'goal') return;
        return original.call(this, event);
      };
      releaseBroadcastFailure = () => { prototype.processEvent = original; };
    },
    // Slow a real backpass or save tween to reproduce a loaded device whose
    // frames outlast the selected broadcast cadence. QA only.
    armSlowBroadcastPitch: async (target: 'backpass' | 'save' = 'backpass', timeScale = 0.25) => {
      const { PitchScene } = await import('../src/components/assets/PhaserPitch');
      const prototype = PitchScene.prototype as any;
      const original = prototype.processEvent;
      let scene: any;
      slowBroadcastPitchApplied = false;
      prototype.processEvent = function (event: { signal?: string; kind?: string }) {
        if (!slowBroadcastPitchApplied && (target === 'backpass' ? event.signal === 'backpass' : event.kind === 'save')) {
          scene = this;
          scene.tweens.timeScale = timeScale;
          slowBroadcastPitchApplied = true;
        }
        return original.call(this, event);
      };
      releaseBroadcastFailure = () => { prototype.processEvent = original; if (scene?.tweens) scene.tweens.timeScale = 1; };
    },
    slowBroadcastPitchApplied: () => slowBroadcastPitchApplied,
    // A ready scene may also stop resolving a non-goal cue entirely. The
    // broadcast must eventually use its fallback instead of trapping a career.
    // QA-only: bir sonraki saha olayını yutar (saha asla çözülmez → izleyici geri dönüşü tetikler); sonra normale döner.
    armPitchStallOnce: async () => {
      const { PitchScene } = await import('../src/components/assets/PhaserPitch');
      const prototype = PitchScene.prototype as any;
      const original = prototype.processEvent;
      let armed = true;
      prototype.processEvent = function (event: unknown) {
        if (armed) { armed = false; return; }
        return original.call(this, event);
      };
      return true;
    },
    armStalledPossessionPitch: async () => {
      const { PitchScene } = await import('../src/components/assets/PhaserPitch');
      const prototype = PitchScene.prototype as any;
      const original = prototype.processEvent;
      prototype.processEvent = function (event: { signal?: string }) {
        if (event.signal === 'backpass') return;
        return original.call(this, event);
      };
      releaseBroadcastFailure = () => { prototype.processEvent = original; };
    },
    armBroadcastLoopFailure: () => {
      const originalStep = MatchSession.prototype.step;
      MatchSession.prototype.step = function () {
        MatchSession.prototype.step = originalStep;
        throw new Error('QA: yayın adımı hatası');
      };
      releaseBroadcastFailure = () => { MatchSession.prototype.step = originalStep; };
    },
    // Deliberately synthetic: duplicate a returned UI cue, without modifying
    // the engine event log. Used only to test per-occurrence delivery.
    armDuplicateCardCue: () => {
      const originalStep = MatchSession.prototype.step;
      MatchSession.prototype.step = function () {
        MatchSession.prototype.step = originalStep;
        const events = originalStep.call(this);
        const index = events.findIndex((event) => event.kind === 'card');
        if (index < 0) throw new Error('QA: expected a real card to duplicate');
        events.splice(index + 1, 0, structuredClone(events[index]));
        return events;
      };
      releaseBroadcastFailure = () => { MatchSession.prototype.step = originalStep; };
    },
    save: () => g.saveNow(),
    read: () => readSave(g.career.slot),
    restore: (blob: any) => g.restoreBackup(blob),
    setAppearance: (theme: ThemePref, patch: Partial<CareerSettings>) => {
      const settings = { ...g.career.settings, ...patch };
      applyTheme(theme);
      applyComfortSettings(settings);
      g.setCareer((career) => ({ ...career, settings }));
    },
    corruptCheckpointHash: (file: { blob: { liveMatchCheckpoint: Record<string, unknown> } }) => {
      const checkpoint = file.blob.liveMatchCheckpoint;
      checkpoint.stateHash = '00000000';
      const { checksum: _old, ...body } = checkpoint;
      checkpoint.checksum = deterministicReplayHash(body);
      return file;
    },
    // Produce old-style UI combinations with a real replayable session. The
    // production v1 schema is unchanged; only existing view fields vary.
    seedView: async (overrides: Partial<LiveMatchViewState>) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
        homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
        homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
        seed: 90210, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
      for (let i = 0; i < 5; i++) session.step();
      const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x1', paused: true, activeTab: 'pitch', pitchView: 'pitch',
        heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: false,
        crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [],
        phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0, ...overrides };
      const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
      if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save view');
      return checkpoint;
    },
    // Generate real motor events, then use the production checkpoint API and UI
    // to exercise rare decision windows without fabricating a simulation result.
    seedDecision: async (kind: 'injury' | 'var' | 'card' | 'goal' | 'half', overrides: Partial<LiveMatchViewState> = {}) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 61000; seed < 61500; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] }));
        while (!session.done) {
          const fresh = session.step();
          const last = matchEventsToDemo(fresh).at(-1);
          const injured = last?.kind === 'injury' && last.side === side && last.playerId && session.getSlots(side).some((slot) => slot.player.id === last.playerId && slot.injured);
          if (session.done || !last || (kind === 'injury' ? !injured : kind === 'half' ? last.kind !== 'half' || last.minute !== 45 : last.kind !== kind)) continue;
          const events = matchEventsToDemo(session.getEvents());
          const noDecision = kind === 'goal' || kind === 'half';
          const view: LiveMatchViewState = { events, speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [],
            showTouchline: false, showTeamTalk: false, teamTalkPromptShown: kind !== 'half' && events.some((event) => event.kind === 'half' && event.minute === 45), crowdShoutUsed: false,
            decision: noDecision ? null : last, lastDecisionShown: noDecision ? '' : `${last.minute}:${last.kind}:${last.text}`, showSubPicker: false, showTacticPicker: false,
            coachFired: [], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0, ...overrides };
          const cp = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(cp)) throw new Error('Could not save decision');
          const stats = session.getStats();
          return { seed, step: cp.step, decision: last, score: [stats.hg, stats.ag] };
        }
      }
      throw new Error(`No real ${kind} found`);
    },
    // Real-engine seed for the Hızlı Değişiklik band. The match runs deterministically
    // until the user's side has a low-fitness outfield player (kondisyon) or a player
    // on one yellow card (sarı kart riski), with no pending injury decision. The engine
    // state is never mutated; the checkpoint is a normal paused, decision-free view.
    // testFatigue (kondisyon only): copies of the user's outfield squad start at fitness 45,
    // so the starting lineup begins below the 55 band threshold. The copies go into the
    // engine input that the checkpoint stores, so replay stays deterministic. g.squads and
    // the threshold are never changed.
    seedQuickSub: async (reason: 'kondisyon' | 'sarı kart riski', opts: { testFatigue?: boolean } = {}) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const fatigued = opts.testFatigue === true && reason === 'kondisyon';
      const userSquad = fatigued ? g.squads[g.career.clubId].map((p) => (p.group === 'GK' ? p : { ...p, fitness: 45 })) : g.squads[g.career.clubId];
      const matches = (session: MatchSession) => session.getInjuriesAwaitingDecision(side).length === 0
        && session.getSlots(side).some((slot) => !slot.injured && (reason === 'kondisyon' ? slot.slotGroup !== 'GK' && slot.liveFitness < 55 : slot.yellows === 1));
      for (let seed = 61000; seed < 61500; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: side === 'home' ? userSquad : g.squads[home.id], awaySquad: side === 'away' ? userSquad : g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] }));
        while (!session.done) {
          session.step();
          if (session.done || !matches(session)) continue;
          const events = matchEventsToDemo(session.getEvents());
          const view: LiveMatchViewState = { events, speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [],
            showTouchline: false, showTeamTalk: false, teamTalkPromptShown: events.some((event) => event.kind === 'half' && event.minute === 45), crowdShoutUsed: false,
            decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false,
            coachFired: [], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
          const cp = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(cp)) throw new Error('Could not save quick-sub view');
          return { seed, step: cp.step, reason };
        }
      }
      throw new Error(`No ${reason} state found`);
    },
    // Short stage-1 checks: restore a deterministic real match after a selected
    // contradictory shot or at full time, without waiting for real-time play.
    seedPhase1: async (stage: 'off-target' | 'woodwork' | 'batch' | 'finished') => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const { projectShotPresentations } = await import('../src/engine/shotPresentation');
      const { projectNarratedMatchEvents } = await import('../src/engine/matchCommentary');
      const { buildQuickMatchResult } = await import('../src/engine/quickMatchResult');
      let selected: { session: MatchSession; input: ReturnType<typeof buildEngineInput>; raw?: ReturnType<typeof matchEventsToDemo>[number]; display?: ReturnType<typeof matchEventsToDemo>[number]; batch?: ReturnType<typeof matchEventsToDemo> } | undefined;
      // A bounded seed set finds both old narration contradictions on actual
      // engine events; it does not alter outcomes, logs or saved inputs.
      for (let seed = 1001; seed < (stage === 'finished' ? 1002 : 1025) && !selected; seed++) {
        const input = buildEngineInput({ homeClub: home, awayClub: away, homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] });
        const session = new MatchSession(input);
        const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
        while (!session.done) {
          const fresh = matchEventsToDemo(session.step());
          if (stage === 'finished' || session.done) continue;
          const events = matchEventsToDemo(session.getEvents());
          if (stage === 'batch') {
            const earlierImportant = fresh.slice(0, -1).some((event) => ['goal', 'var', 'save', 'card'].includes(event.kind));
            if (fresh.length > 1 && earlierImportant) {
              const batch = projectNarratedMatchEvents(events, { coreEvents: session.getCoreEvents(), playerName: (id) => names.get(id), seed }).slice(-fresh.length);
              selected = { session, input, batch }; break;
            }
            continue;
          }
          const raw = events.at(-1);
          if (raw?.kind !== 'chance' || raw.anim?.outcome !== 'miss') continue;
          const safe = projectShotPresentations(events, { coreEvents: session.getCoreEvents(), playerName: (id) => names.get(id) }).at(-1);
          const mismatch = stage === 'off-target'
            ? safe?.text.includes('kaleyi bulmadı') && (raw.anim.eventType === 'woodwork' || /kornere|vole/i.test(raw.text))
            : safe?.anim?.eventType === 'woodwork' && raw.anim.eventType !== 'woodwork';
          if (mismatch) {
            const display = projectNarratedMatchEvents(events, { coreEvents: session.getCoreEvents(), playerName: (id) => names.get(id), seed }).at(-1);
            selected = { session, input, raw, display }; break;
          }
        }
        if (stage === 'finished') selected = { session, input };
      }
      if (!selected) throw new Error(`No real ${stage} scenario found within the bounded seed set`);
      const { session, input, raw, display, batch } = selected;
      const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch',
        heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: true, crowdShoutUsed: false,
        decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [45, 75, 90],
        phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
      const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
      if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save phase 1 checkpoint');
      const stats = session.getStats();
      const quick = stage === 'finished' ? buildQuickMatchResult(input, home.id, away.id) : undefined;
      return { seed: input.seed, raw, display, batch, minute: session.getMinute(), score: [stats.hg, stats.ag], stateHash: checkpoint.stateHash,
        quickShots: quick?.shotsLog, quickEvents: quick?.events, quickScore: quick ? [quick.hg, quick.ag] : undefined };
    },
    // Seed only actual current-rule facts, never a fabricated pass, recovery or result.
    seedPossessionPhase3: async (kind: 'press' | 'backpass' | 'finished', before = false) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 80000; seed < 80100; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        let selected: { fact?: ReturnType<MatchSession['getCoreEvents']>[number]; event?: ReturnType<MatchSession['getEvents']>[number] } | undefined;
        while (!session.done) {
          const beforeCount = session.getCoreEvents().length;
          const fresh = session.step();
          if (kind === 'finished') continue;
          if (session.done || session.getMinute() >= 40) break;
          const event = fresh.at(-1), facts = session.getCoreEvents().slice(beforeCount);
          // For actual live delivery, choose a one-event step so unrelated
          // decision dialogs cannot interrupt the scenario being observed.
          if (before && fresh.length !== 1) continue;
          const fact = kind === 'press'
            ? facts.find((item) => item.type === 'PRESS_RECOVERY' && item.playerId === event?.playerId && event.text.includes('presle topu kazandı'))
            : facts.find((item) => item.type === 'BACKPASS_COMPLETED' && item.passerId === event?.playerId && event.text.includes('geriye oynadı')
              && event.path?.[0] === item.fromZone && event.path?.[1] === item.toZone && event.anim?.actors?.includes(item.receiverId));
          if (!fact || !event) continue;
          // A quiet next step lets the browser verify the real recovery link
          // without a different decision dialog interrupting this scenario.
          if (kind === 'press') {
            const trial = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
            const next = trial.step();
            if (trial.done || next.some((item) => ['card', 'var', 'injury', 'half'].includes(item.kind))
              || !trial.getCoreEvents().some((item) => item.type === 'POSSESSION_ENDED' && item.recoveryEventId === fact.id)) continue;
          }
          selected = { fact, event }; break;
        }
        if (kind === 'finished') {
          if (!session.done || session.getStats().pressWinsH + session.getStats().pressWinsA === 0) continue;
          selected = {};
        }
        if (!selected) continue;
        // In before mode the UI itself executes the selected deterministic step;
        // the full post-step session above is only the independent expectation.
        const savedSession = before && kind !== 'finished'
          ? MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount() - 1) : session;
        if (!savedSession.done && savedSession.getInjuriesAwaitingDecision(side).length) continue;
        const view: LiveMatchViewState = { events: matchEventsToDemo(savedSession.getEvents()), speed: before ? 'x1' : 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch',
          heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: kind === 'finished',
          crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [45, 75, 90],
          phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
        const checkpoint = makeLiveCheckpoint(savedSession, fixture, g.seasonNo, 0, view);
        if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save current possession checkpoint');
        const input = session.getSimulationInput();
        const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
        const { projectNarratedMatchEvents } = await import('../src/engine/matchCommentary');
        const display = projectNarratedMatchEvents(matchEventsToDemo(session.getEvents()), {
          coreEvents: session.getCoreEvents(), playerName: (id) => names.get(id), seed,
        }).at(-1);
        const participants = selected.fact?.type === 'PRESS_RECOVERY' ? [names.get(selected.fact.playerId), names.get(selected.fact.dispossessedId)]
          : selected.fact?.type === 'BACKPASS_COMPLETED' ? [names.get(selected.fact.passerId), names.get(selected.fact.receiverId)] : [];
        return { seed, side, fact: selected.fact, event: selected.event, display, participants, step: session.getStepCount(), savedStep: savedSession.getStepCount(),
          stateHash: checkpoint.stateHash, afterHash: liveSessionHash(session), ball: session.getBallState(), stats: session.getStats() };
      }
      throw new Error(`No real current ${kind} scenario found`);
    },
    // A real, replayable step with either no commentary, one information event
    // or one goal. The browser itself runs the step; no trace is injected.
    seedPossessionAnimation: async (mode: 'silent' | 'event' | 'goal') => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 82000; seed < 82040; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        while (!session.done && session.getMinute() < 40) {
          const fresh = matchEventsToDemo(session.step());
          const trace = session.getLastPossessionTrace();
          if (session.done || !trace || trace.actions.length < 2 || !trace.actions.some((action) => action.fromId !== action.toId)) continue;
          const selected = mode === 'silent' ? (fresh.length === 0 ? trace : null)
            : fresh.length === 1 && fresh[0].kind === (mode === 'goal' ? 'goal' : 'info')
              ? possessionTraceForEvent(fresh[0], trace, session.getCoreEvents(), session.getElapsedSeconds()) : null;
          if (!selected || selected.actions.length < 2) continue;
          const active = new Set(session.getSlots(selected.side).filter(isActiveOnPitch).map((slot) => slot.player.id));
          if (selected.actions.some((action) => !active.has(action.fromId) || !active.has(action.toId))) continue;
          const before = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount() - 1);
          if (before.getInjuriesAwaitingDecision(side).length) continue;
          const events = matchEventsToDemo(before.getEvents()), last = events[events.length - 1];
          const view: LiveMatchViewState = { events, speed: 'x1', paused: true, activeTab: 'pitch', pitchView: 'pitch',
            heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: false,
            crowdShoutUsed: false, decision: null, lastDecisionShown: last ? `${last.minute}:${last.kind}:${last.text}` : '',
            showSubPicker: false, showTacticPicker: false, coachFired: [45, 75, 90], phase: 'live', interviewChoice: null,
            managerSuspendedAtStart: false, managerCards: 0 };
          const checkpoint = makeLiveCheckpoint(before, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save possession animation checkpoint');
          const beforeStats = before.getStats(), afterStats = session.getStats();
          return { seed, beforeStep: before.getStepCount(), afterStep: session.getStepCount(), beforeHash: checkpoint.stateHash,
            afterHash: liveSessionHash(session), beforeEvents: events, afterEvents: matchEventsToDemo(session.getEvents()),
            beforeScore: [beforeStats.hg, beforeStats.ag], afterScore: [afterStats.hg, afterStats.ag],
            event: fresh[0] ?? null, trace: selected };
        }
      }
      throw new Error(`No real ${mode} possession animation scenario found`);
    },
    inspectPossessionPhase3: () => {
      const cp = g.snapshotForBackup().liveMatchCheckpoint;
      if (!cp) return null;
      const session = restoreLiveCheckpoint(cp, cp.seasonNo, g.career.clubId, cp.fixture.day);
      return { stateHash: liveSessionHash(session), step: session.getStepCount(), second: session.getElapsedSeconds(), stats: session.getStats(), ball: session.getBallState(), facts: session.getCoreEvents() };
    },
    // Independent engine oracle for the substitution desk checks. It returns raw engine data only
    // (no desk view helper), so the browser test re-derives what the desk has to show.
    inspectSubDesk: () => {
      const cp = g.snapshotForBackup().liveMatchCheckpoint;
      if (!cp) return null;
      const session = restoreLiveCheckpoint(cp, cp.seasonNo, g.career.clubId, cp.fixture.day);
      const side = cp.fixture.homeId === g.career.clubId ? 'home' : 'away';
      const rows = session.getStats().playerRows ?? {};
      return {
        suggestion: session.getSubstitutionSuggestion(side),
        slots: session.getSlots(side).map((slot, index) => ({ id: slot.player.id, name: slot.player.name, shirt: slot.player.kitNumber ?? index + 1,
          slotGroup: slot.slotGroup, group: slot.player.group, liveFitness: slot.liveFitness, yellows: slot.yellows, injured: !!slot.injured, sentOff: !!slot.sentOff,
          rating: rows[slot.player.id]?.rating ?? null })),
        bench: session.getBench(side).map((player) => ({ id: player.id, name: player.name, shirt: player.kitNumber ?? null, group: player.group,
          secondary: player.secondary ?? [], gen: player.ratings.gen, fitness: player.fitness })),
      };
    },
    // Find a real short-window shot imbalance so browser checks can exercise
    // both the factual observation and the user's suggestion preference.
    // QA-only: a real engine session stepped to a late minute with the heat
    // volume the live screen would have accumulated (one sample per engine step).
    seedLateMatch: async (minute: number = 81) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
        homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
        homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
        seed: 83000, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
      const heatSamples: { x: number; y: number; side: 'home' | 'away' }[] = [];
      while (!session.done && session.getMinute() < minute) {
        session.step();
        const ball = session.getBallState();
        heatSamples.push({ ...toStadiumPoint(ball.owner, { x: ball.x, y: ball.y }), side: ball.owner });
      }
      const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch',
        heatEnabled: false, heatTeam: 'all', heatSamples: heatSamples.slice(-1200), showTouchline: false, showTeamTalk: false, teamTalkPromptShown: false,
        crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [45, 75, 90],
        phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
      const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
      if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save late-match checkpoint');
      return { minute: session.getMinute(), samples: heatSamples.length, stateHash: checkpoint.stateHash };
    },
    seedLiveAnalysis: async () => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 82000; seed < 82200; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        while (!session.done && session.getMinute() < 40) {
          session.step();
          if (session.done || session.getMinute() >= 40) break;
          const second = session.getElapsedSeconds();
          const shots = session.getCoreEvents().filter((event) => event.type === 'SHOT' && event.second >= Math.max(0, second - 900));
          const own = shots.filter((event) => event.type === 'SHOT' && event.side === side).length, opponent = shots.length - own;
          if (opponent < 3 || opponent < own + 2 || session.getInjuriesAwaitingDecision(side).length) continue;
          const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch',
            heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: false,
            crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [45, 75, 90],
            phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
          const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save real analysis checkpoint');
          return { seed, side, own, opponent, second, stateHash: checkpoint.stateHash };
        }
      }
      throw new Error('No genuine short-window shot imbalance found in the bounded sample');
    },
    // A genuine second-yellow manager note includes the legacy neutral side.
    // Seed replayable v3 and v5 checkpoints without inventing a new-v6 note.
    seedNeutralPhase3: async (historical: boolean) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 1000; seed < 1100; seed++) {
        const input = buildEngineInput({ homeClub: home, awayClub: away, homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] });
        const session = new MatchSession({ ...toSimulationInput(input), ruleset: historical ? 'tactics-ai-v3' : 'match-flow-v5' });
        while (!session.done) {
          const fresh = session.step();
          const neutral = fresh.find((event) => event.side === 'neutral' && event.text === 'Teknik direktör savunmayı sıkılaştırdı.');
          // The headless search bypasses the manager's normal injury choices.
          // Select a clean boundary so the recovered-injury dialog does not
          // interrupt this unrelated historical-note scenario.
          if (!neutral || session.getInjuriesAwaitingDecision(side).length) continue;
          const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch',
            heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false,
            teamTalkPromptShown: session.getMinute() >= 45, crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false,
            showTacticPicker: false, coachFired: [45, 75, 90], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
          const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save real neutral note');
          return { seed, event: neutral, stateHash: checkpoint.stateHash, ruleset: checkpoint.input.ruleset };
        }
      }
      throw new Error('No genuine neutral note found in the bounded sample');
    },
    // Independently run the deterministic input used by the real quick-match
    // button, then compare its core facts to the UI and committed archive.
    expectedQuickPhase3: async () => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const input = buildEngineInput({ homeClub: { ...home, league: g.leagueOf[home.id] ?? home.league },
        awayClub: { ...away, league: g.leagueOf[away.id] ?? away.league }, homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
        homeTactic: home.id === g.career.clubId ? g.tactics[0] : aiDefaultTactic(home, away),
        awayTactic: away.id === g.career.clubId ? g.tactics[0] : undefined,
        seed: g.career.seed + home.id.length * 13 + away.id.length * 17 + g.career.day * 101,
        settings: g.career.settings, derby: home.derby === away.id || away.derby === home.id,
        challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] });
      const session = new MatchSession(input), result = session.finishNow(), facts = session.getCoreEvents();
      const { projectNarratedMatchEvents } = await import('../src/engine/matchCommentary');
      const { compactMatchEvents } = await import('../src/engine/matchEvents');
      const { makeHighlightReel } = await import('../src/engine/highlights');
      const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
      const events = projectNarratedMatchEvents(matchEventsToDemo(result.events), { coreEvents: facts, playerName: (id) => names.get(id), seed: input.seed });
      return { ruleset: session.getSimulationInput().ruleset, stats: result.stats,
        pressFacts: facts.filter((event) => event.type === 'PRESS_RECOVERY').length,
        backpassFacts: facts.filter((event) => event.type === 'BACKPASS_COMPLETED').length,
        compact: compactMatchEvents(events), reel: makeHighlightReel(events, result.stats.hg, result.stats.ag, { homeId: home.id, awayId: away.id }) };
    },
    // Reconstruct a possible old view whose injury prompts were lost. Every
    // injury and optional card/half-time event comes from the real simulation;
    // only the existing view fields model the missing decision state.
    seedMultipleInjuries: async (ruleset: 'match-flow-v7' | 'match-flow-v8', overlay: 'none' | 'card' | 'half' = 'none') => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 84000; seed < 85000; seed++) {
        const input = buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] });
        const session = new MatchSession({ ...toSimulationInput(input), ruleset });
        while (!session.done && session.getMinute() < 85) {
          const fresh = matchEventsToDemo(session.step());
          const awaiting = session.getInjuriesAwaitingDecision(side);
          if (session.done || awaiting.length < 2) continue;
          const card = overlay === 'card' ? fresh.at(-1) : undefined;
          if (overlay === 'card' && card?.kind !== 'card') continue;
          if (overlay === 'half' && (!fresh.some((event) => event.kind === 'half' && event.minute === 45) || session.getMinute() > 46)) continue;
          const events = matchEventsToDemo(session.getEvents());
          const visible = events.filter((event) => event.kind === 'injury' && event.side === side && event.playerId && awaiting.includes(event.playerId));
          if (new Set(visible.map((event) => event.playerId)).size < 2) continue;
          const view: LiveMatchViewState = { events, speed: 'x1', paused: overlay !== 'none', activeTab: 'pitch', pitchView: 'pitch',
            heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: overlay === 'half',
            teamTalkPromptShown: overlay === 'half' || session.getMinute() >= 45, crowdShoutUsed: false,
            decision: overlay === 'card' ? card ?? null : null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false,
            coachFired: [45, 75, 90], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
          const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save multiple-injury checkpoint');
          return { seed, side, step: checkpoint.step, stateHash: checkpoint.stateHash, awaiting, latest: visible.at(-1)?.playerId, card: card?.text };
        }
      }
      throw new Error(`No multiple-injury case found: ${ruleset}/${overlay}`);
    },
    // A natural user-side GK injury followed by a real save from the active
    // outfielder, persisted through the production checkpoint API.
    seedKeeperView: async () => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 85000; seed < 86000; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        const keeper = session.getSlots(side).find((slot) => slot.slotGroup === 'GK');
        if (!keeper) continue;
        while (!session.done) {
          const before = session.getSlots(side), temp = resolveKeeper(before, 'match-flow-v7');
          const absent = before.some((slot) => slot.player.id === keeper.player.id && slot.injured);
          const count = session.getCoreEvents().length;
          session.step();
          if (!absent || !temp || temp.player.group === 'GK' || session.done) continue;
          const facts = session.getCoreEvents().slice(count);
          const shots = facts.filter((event) => event.type === 'SHOT' && event.side !== side && event.goalkeeperId === temp.player.id)
            .map((event) => event.type === 'SHOT' ? event.shotId : '');
          if (!facts.some((event) => event.type === 'SHOT_RESOLVED' && event.outcome === 'save' && shots.includes(event.shotId))
              || resolveKeeper(session.getSlots(side), 'match-flow-v7')?.player.id !== temp.player.id) continue;
          const events = matchEventsToDemo(session.getEvents());
          const last = events[events.length - 1];
          const view: LiveMatchViewState = { events, speed: 'x2', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [],
            showTouchline: false, showTeamTalk: false, teamTalkPromptShown: true, crowdShoutUsed: false, decision: null,
            lastDecisionShown: last ? `${last.minute}:${last.kind}:${last.text}` : '', showSubPicker: false, showTacticPicker: false,
            coachFired: [45, 75, 90], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
          const checkpoint = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
          if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save real keeper case');
          return { seed, side, keeperId: keeper.player.id, temporaryId: temp.player.id, temporaryGroup: temp.slotGroup,
            awaiting: session.getInjuriesAwaitingDecision(side), saves: session.getStats().playerRows[temp.player.id].saves, stateHash: checkpoint.stateHash };
        }
      }
      throw new Error('No real temporary goalkeeper save found in the bounded sample');
    },
    // Place the real application immediately BEFORE a real multi-event step.
    // The test can observe actual dispatch, sound, decisions and checkpointing;
    // no events or simulation results are injected here.
    seedBroadcast: async (kind: 'save' | 'reactions' | 'sub' | 'multi-sub' | 'card' | 'var' | 'var-v4' | 'injury' | 'half-goal' | 'terminal' | 'goal' | 'goal-queued' | 'goal-no-route' | 'late-goal' | 'scene-penalty' | 'scene-corner' | 'scene-free' | 'scene-var-confirm', includeCoach = false, ambiguous = false, historical = false) => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const { projectNarratedMatchEvents } = await import('../src/engine/matchCommentary');
      let selected: { seed: number; before: MatchSession; after: MatchSession; fresh: ReturnType<MatchSession['step']> } | undefined;
      const limit = kind === 'var' ? 6000 : kind === 'card' || kind === 'half-goal' ? 4000 : 1400;
      for (let seed = 1000; seed < limit && !selected; seed++) {
        const input = buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, challengePoints: g.career.manager.challengePoints, riskIds: g.riskPlayIds ?? [] });
        // Preserve the explicitly historical v3 and v4 broadcast scenarios;
        // the other scenarios exercise the current production default.
        const session = new MatchSession(historical ? { ...toSimulationInput(input), ruleset: 'tactics-ai-v3' }
          : kind === 'var-v4' ? { ...toSimulationInput(input), ruleset: 'possession-v4' } : input);
        while (!session.done) {
          if (kind === 'terminal' && session.getMinute() >= 88 && session.canOfferSubstitution(side) && !session.getInjuriesAwaitingDecision(side).length) {
            const candidate = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
            const out = candidate.getSlots(side).find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff && !slot.injured && slot.subMinute === undefined);
            const incoming = candidate.getBench(side)[0];
            if (out && incoming && candidate.queueSub(side, out.player.id, incoming.id)) {
              const trial = MatchSession.restore(candidate.getSimulationInput(), candidate.getCommandLog(), candidate.getStepCount());
              const fresh = trial.step();
              if (trial.done && fresh.length >= 2 && fresh[0].kind === 'sub' && fresh[fresh.length - 1].kind === 'half') {
                selected = { seed, before: candidate, after: trial, fresh }; break;
              }
            }
          }
          const priorStep = session.getStepCount();
          const fresh = session.step();
          const singleAllowed = kind === 'var-v4' || kind === 'goal' || kind === 'late-goal' || kind === 'goal-no-route' || kind === 'sub' || kind === 'scene-var-confirm';
          if (kind === 'terminal' || session.done || (fresh.length < 2 && !singleAllowed)) continue;
          const varIndex = fresh.findIndex((event) => event.kind === 'var');
          const singleRouteGoal = fresh.length === 1 && fresh[0].kind === 'goal' && (fresh[0].path?.length ?? 0) >= 3;
          let endsNextStep = false;
          if (kind === 'late-goal' && singleRouteGoal && session.getMinute() >= 85) {
            const trial = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
            trial.step(); endsNextStep = trial.done;
          }
          const sceneSearch = kind.startsWith('scene-');
          let sceneSelected = false;
          if (sceneSearch && fresh.every((event) => !['card', 'var', 'injury', 'half'].includes(event.kind))) {
            const rows = matchEventsToDemo(fresh), allRows = matchEventsToDemo(session.getEvents()), stats = session.getStats(), input = session.getSimulationInput();
            const projections = rows.map((row, index) => momentForRevealedEvent(row, {
              homeId: home.id, awayId: away.id, players: { home: input.homeSquad, away: input.awaySquad },
              events: allRows, coreEvents: session.getCoreEvents(), visibleScore: broadcastScore({ home: stats.hg, away: stats.ag }, rows.slice(index + 1)),
            }));
            sceneSelected = kind === 'scene-var-confirm' ? projections.some((scene) => scene?.kind === 'var' && scene.decision === 'confirmed')
              : projections.some((scene) => (scene?.kind === 'penalty' || scene?.kind === 'setpiece') && scene.phase === 'awarded'
                && scene.restart === (kind === 'scene-penalty' ? 'penalty' : kind === 'scene-corner' ? 'corner' : 'free_kick'))
                && projections.some((scene) => (scene?.kind === 'penalty' || scene?.kind === 'setpiece') && scene.phase === 'resolved'
                  && scene.restart === (kind === 'scene-penalty' ? 'penalty' : kind === 'scene-corner' ? 'corner' : 'free_kick')
                  && (kind !== 'scene-penalty' || scene.outcome === 'goal'));
          }
          const isSelected = sceneSearch ? sceneSelected : kind === 'save' ? fresh[0].kind === 'save'
            : kind === 'reactions' ? fresh.filter((event) => event.kind === 'save').length >= 2
            : kind === 'sub' ? fresh.some((event) => event.kind === 'sub')
            : kind === 'multi-sub' ? fresh[0]?.kind === 'sub' && fresh[1]?.kind === 'sub'
            : kind === 'var-v4' ? varIndex >= 0 && fresh.slice(0, varIndex).every((event) => !['card', 'injury', 'half'].includes(event.kind))
            : kind === 'card' || kind === 'var' ? fresh.slice(0, -1).some((event) => event.kind === kind)
            : kind === 'half-goal' ? fresh[0].kind === 'half' && fresh[0].minute === 45 && fresh.slice(1).some((event) => event.kind === 'goal')
            : kind === 'goal' ? singleRouteGoal && session.getMinute() < 40
            : kind === 'late-goal' ? singleRouteGoal && endsNextStep
            : kind === 'goal-queued' ? fresh[0].kind === 'save' && fresh.slice(1).some((event) => event.kind === 'goal')
            : kind === 'goal-no-route' ? fresh.some((event) => event.kind === 'goal' && !event.path?.length)
                && fresh.every((event) => !['card', 'var', 'injury', 'half'].includes(event.kind))
            : fresh.some((event) => event.kind === 'injury' && event.side === side && event.playerId
              && session.getSlots(side).some((slot) => slot.player.id === event.playerId && slot.injured));
          if (!isSelected) continue;
          const before = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), priorStep);
          // This headless search skips manager choices. A previously untreated
          // injury is a legitimate recovery dialog, not part of these broadcast
          // scenarios; search for another genuine, unobstructed boundary.
          if (before.getInjuriesAwaitingDecision(side).length) continue;
          selected = { seed, before, after: session, fresh }; break;
        }
      }
      if (!selected) throw new Error(`No real ${kind} batch found in the bounded seed set`);
      const { seed, before, after, fresh } = selected;
      const beforeEvents = matchEventsToDemo(before.getEvents());
      // Model a valid legacy view with a missing first row, not a fabricated
      // engine event. Recovery must report ambiguity rather than guess a cursor.
      const shown = ambiguous ? [...beforeEvents, ...matchEventsToDemo(fresh).slice(1, 2)] : beforeEvents;
      const last = shown[shown.length - 1];
      const view: LiveMatchViewState = { events: shown, speed: 'x1', paused: true, activeTab: 'pitch', pitchView: 'pitch',
        heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false,
        teamTalkPromptShown: beforeEvents.some((event) => event.kind === 'half' && event.minute === 45), crowdShoutUsed: false,
        decision: null, lastDecisionShown: last ? `${last.minute}:${last.kind}:${last.text}` : '', showSubPicker: false, showTacticPicker: false,
        coachFired: includeCoach ? [75, 90] : [45, 75, 90], phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
      const checkpoint = makeLiveCheckpoint(ambiguous ? after : before, fixture, g.seasonNo, 0, view);
      if (!await g.saveLiveCheckpoint(checkpoint)) throw new Error('Could not save broadcast checkpoint');
      const input = after.getSimulationInput();
      const names = new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
      const raw = matchEventsToDemo(fresh);
      const display = projectNarratedMatchEvents(matchEventsToDemo(after.getEvents()), { coreEvents: after.getCoreEvents(), playerName: (id) => names.get(id), seed }).slice(-raw.length);
      const trace = after.getLastPossessionTrace();
      const matchingTraces = raw.map((event) => possessionTraceForEvent(event, trace, after.getCoreEvents(), after.getElapsedSeconds()));
      const stats = after.getStats(), priorStats = before.getStats();
      const table = g.table?.[fixture.league ?? g.myLeague] ?? [];
      return { seed, side, beforeStep: before.getStepCount(), afterStep: after.getStepCount(), beforeHash: liveSessionHash(before),
        afterHash: liveSessionHash(after), raw, display, matchingTraces, score: [stats.hg, stats.ag], beforeScore: [priorStats.hg, priorStats.ag],
        fixture, baseTable: table.filter((row) => row.clubId === fixture.homeId || row.clubId === fixture.awayId),
        weather: after.getWeather(), core: after.getCoreEvents(),
        players: { home: input.homeSquad.map((player) => ({ id: player.id, name: player.name })), away: input.awaySquad.map((player) => ({ id: player.id, name: player.name })) },
        halfScore: halftimeScoreFromFacts(after.getCoreEvents()), done: after.done, priorCount: beforeEvents.length };
    },
    // Use real substitutions and a real replayable session to place the UI at
    // the last opportunity, after it, or at half-time. No private state is set.
    seedSubWindows: async (kind: 'current' | 'closed' | 'halftime') => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      for (let seed = 70200; seed < 70300; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, derby: home.derby === away.id, userSide: side,
          challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        let valid = true;
        for (let window = 0; window < 3; window++) {
          const out = session.getSlots(side).find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff && !slot.injured && slot.subMinute === undefined);
          const incoming = session.getBench(side)[0];
          if (!out || !incoming || !session.queueSub(side, out.player.id, incoming.id)) { valid = false; break; }
          session.step();
          if (session.windowsLeft(side) !== 2 - window) { valid = false; break; }
          if (window < 2) { const target = session.getMinute() + 3; while (!session.done && session.getMinute() < target) session.step(); }
        }
        if (!valid || session.done || session.subsLeft(side) !== 2) continue;
        const lastMinute = session.getMinute();
        if (kind === 'closed') while (!session.done && session.getMinute() === lastMinute) session.step();
        if (kind === 'halftime') while (!session.done && session.getMinute() < 45) session.step();
        const out = session.getSlots(side).find((slot) => slot.slotGroup !== 'GK' && !slot.sentOff && !slot.injured && slot.subMinute === undefined);
        const incoming = session.getBench(side)[0];
        if (!out || !incoming || session.done) continue;
        if (kind === 'current') {
          // Pick a real boundary that crosses a minute when the request is applied.
          const trial = MatchSession.restore(session.getSimulationInput(), session.getCommandLog(), session.getStepCount());
          if (!trial.queueSub(side, out.player.id, incoming.id)) continue;
          trial.step();
          if (trial.getMinute() <= lastMinute || !trial.getSlots(side).some((slot) => slot.player.id === incoming.id)) continue;
        }
        const view: LiveMatchViewState = { events: matchEventsToDemo(session.getEvents()), speed: 'x1', paused: true, activeTab: 'pitch', pitchView: 'pitch',
          heatEnabled: false, heatTeam: 'all', heatSamples: [], showTouchline: false, showTeamTalk: false, teamTalkPromptShown: kind === 'halftime',
          crowdShoutUsed: false, decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false, coachFired: [],
          phase: 'live', interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
        const cp = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
        if (!await g.saveLiveCheckpoint(cp)) throw new Error('Could not save substitution windows');
        return { seed, side, step: cp.step, minute: session.getMinute(), outId: out.player.id, inId: incoming.id };
      }
      throw new Error(`No real substitution-window case found: ${kind}`);
    },
    // Search a completed, genuine match and open its normal report from a
    // production checkpoint; used to test the actual live-result projection.
    seedFinishedHealth: async (kind: 'injury' | 'card', phase: 'live' | 'interview' | 'report' = 'report') => {
      const fixture = g.nextFixture;
      if (!fixture || fixture.day !== g.career.day) throw new Error('No match today');
      const home = clubById(fixture.homeId), away = clubById(fixture.awayId);
      const side = fixture.homeId === g.career.clubId ? 'home' : 'away';
      const own = new Set(g.mySquad.map((player) => player.id));
      for (let seed = 45500; seed < 49500; seed++) {
        const session = new MatchSession(buildEngineInput({ homeClub: home, awayClub: away,
          homeSquad: g.squads[home.id], awaySquad: g.squads[away.id],
          homeTactic: side === 'home' ? g.tactics[0] : aiDefaultTactic(home, away), awayTactic: side === 'away' ? g.tactics[0] : undefined,
          seed, settings: g.career.settings, userSide: side, challengeClubId: g.career.clubId, riskIds: g.riskPlayIds ?? [] }));
        const result = session.finishNow();
        const injuries = result.injuries.filter((row) => own.has(row.playerId));
        const suspensions = result.suspensions.filter((row) => own.has(row.playerId));
        if (kind === 'injury' ? !injuries.length : !suspensions.length) continue;
        const view: LiveMatchViewState = { events: matchEventsToDemo(result.events), speed: 'x4', paused: true, activeTab: 'pitch', pitchView: 'pitch', heatEnabled: false, heatTeam: 'all', heatSamples: [],
          showTouchline: false, showTeamTalk: false, teamTalkPromptShown: true, crowdShoutUsed: false,
          decision: null, lastDecisionShown: '', showSubPicker: false, showTacticPicker: false,
          coachFired: [], phase, interviewChoice: null, managerSuspendedAtStart: false, managerCards: 0 };
        const cp = makeLiveCheckpoint(session, fixture, g.seasonNo, 0, view);
        if (!await g.saveLiveCheckpoint(cp)) throw new Error('Could not save finished match');
        return { seed, injuries, suspensions, matchId: cp.input.matchId };
      }
      throw new Error(`No real ${kind} found`);
    },
    exportRoundTrip: async () => {
      const existing = await readSave(g.career.slot);
      if (!existing) throw new Error('No saved slot');
      return parseImportFile(await exportSaveFile(g.snapshotForBackup(), existing.meta).text()).blob;
    },
  };
  return <AppShell pendingScreen={pendingScreen} setPendingScreen={setPendingScreen} />;
}
if (!location.hash) history.replaceState({ hm26s: 'matchPrep' }, '', '#matchPrep');
const saved = await readSave(1);
const fixtureApp = <GameProvider career={saved?.blob.career ?? career} snapshot={saved?.blob} initialUpdatedAt={saved?.meta.updatedAt}><Shell /></GameProvider>;
// The production entry point uses StrictMode. Opt in for transition tests
// without changing the historical fixtures exercised by other browser suites.
createRoot(document.getElementById('root')!).render(
  new URLSearchParams(location.search).has('strict') ? <React.StrictMode>{fixtureApp}</React.StrictMode> : fixtureApp,
);
