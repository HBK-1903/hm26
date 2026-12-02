// HM26 v0.9.11 — TV yayın skorbug, Phaser saha motoru, canlı telemetri ve kenar yönetimi.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DemoFixture, TacticPlan, TableRow } from '../types';
import type { Player } from '../types';
import type { EngineShot, MatchStats } from '../engine/engine';
import { isActiveOnPitch, lineupWithKeeperRole, resolveKeeper, type LineupSlot } from '../engine/profiles';
import type { SubstitutionDecision } from '../engine/substitutionAi';
import type { HeatPoint, PitchEvent, PitchRuntime, TeamDots } from '../components/assets/PhaserPitch';
import type { PossessionTrace } from '../engine/possessionTrace';
import { pitchPossessionSegmentMs, pitchRepositionMs, pitchTeamColors } from '../components/assets/pitchPresentation';
import { toStadiumPoint } from '../engine/pitch-ai';
import { useGame, DemoMatchResult, DemoMatchEvent } from '../store/game';
import { MatchSession, TeamTalkChoice } from '../engine/session';
import { makeLiveCheckpoint, type LiveMatchCheckpoint } from '../engine/liveCheckpoint';
import { hasMatchFlowV8, substitutionEntryFitness, type MatchRuleset } from '../engine/core/simulationInput';
import { registerManagerYellow } from '../engine/discipline';
import { buildEngineInput, matchEventsToDemo, shotLogToDemo } from '../engine/adapter';
import { projectNarratedMatchEvents } from '../engine/matchCommentary';
import { aiDefaultTactic } from '../engine/tactics';
import { PresentationSpeed, presentationDelayMs, projectLiveMatch } from '../engine/adapters/liveProjection';
import { buildXgTimeline } from '../engine/analytics';
import { coachNoteAt, nextCoachCheckpoint } from '../engine/matchDay';
import { tacticalFamiliarity } from '../engine/tacticsStudio';
import { LIVE_CONSOLE_TABS } from './liveMatchConsole';
import type { ConsoleTab } from './liveMatchConsole';
import { clubById as clubByIdLive } from '../data/clubs';
import { Btn, Badge, Sheet } from '../components/ui/kit';
import { Crest } from '../components/assets/Crest';
import { GameIcon, ICONS } from '../components/icons';
import { clubById } from '../data/clubs';
import { MatchReport } from './MatchReport';
import { PostMatchInterview } from './PostMatchInterview';
import { CinematicOverlay, type ActionOrigin } from '../components/cinematic/Cinematic';
import type { InterviewOption } from '../data/interview';
import { Suspense } from 'react';
import { lazyWithRecovery } from '../utils/lazyWithRecovery';
import { PitchFallback } from '../components/assets/PitchFallback';
import { audio } from '../audio/engine';
import { liveReactionForEvent, recentLiveReactions, writtenTouchlineReaction, type LiveReaction } from '../engine/liveReaction';
import { broadcastScore, halftimeScoreFromFacts, liveBroadcastDwellMs, pitchCueForEvent, possessionTraceForEvent, recoverPendingBroadcast, recoverRevealedInjury, type BroadcastRecovery } from '../engine/liveBroadcast';
import { buildLiveObservations } from '../engine/liveAnalysis';
import { isConfirmedGoal } from '../engine/matchPresentation';
import { finalWhistleMoment, momentForRevealedEvent, stadiumIdentity, type MatchMoment } from '../engine/liveMoments';
import { LiveAtmosphere } from '../components/match/LiveAtmosphere';
import { LiveStadium, LiveWeather } from '../components/match/LiveStadium';
import { LiveMoment } from '../components/match/LiveMoment';
import { MatchDrawer } from '../components/match/MatchDayUI';
import { COMP_LABEL } from '../data/newsroom';
// Phaser 1MB+ — yalnızca maçta yüklenir (§1.3 Hafif prensibi: ana pakette tutmaz)
const PhaserPitch = lazyWithRecovery(
  () => import('../components/assets/PhaserPitch').then((m) => ({ default: m.PhaserPitch })),
  'phaser-pitch',
  PitchFallback,
);

export const LiveMatch: React.FC<{ fixture: DemoFixture; tacticIdx?: number; checkpoint?: LiveMatchCheckpoint; restoredSession?: MatchSession; onExit: () => void; onBackup?: () => void; onSaved?: (origin: ActionOrigin | null) => void; onEndDay?: (origin: ActionOrigin | null) => void }> = ({ fixture, tacticIdx = 0, checkpoint, restoredSession, onExit, onBackup, onSaved, onEndDay }) => {
  const g = useGame();
  const savedView = checkpoint?.view;
  const mySide: 'home' | 'away' = fixture.homeId === g.myClub.id ? 'home' : 'away';
  // Aşama 3 MOTOR §6.2: Maç artık önceden simüle edilmiyor — MatchSession gerçek zamanlı ilerliyor
  const sessionRef = useRef<MatchSession | null>(restoredSession ?? null);
  // Earlier versions could lose the prompt when its picker closed. Reconstruct
  // only a revealed, still-injured player who has neither a treatment command
  // nor a pending substitution. The existing checkpoint schema is unchanged.
  const recoveredDecision = useMemo(() => {
    if (!savedView || savedView.decision || savedView.showTeamTalk || savedView.phase !== 'live' || !restoredSession || restoredSession.done) return null;
    return recoverRevealedInjury(savedView.events, matchEventsToDemo(restoredSession.getEvents()), restoredSession.getInjuriesAwaitingDecision(mySide), mySide);
  }, [savedView, restoredSession, mySide]);
  const [eventsShown, setEventsShown] = useState<DemoMatchEvent[]>(() => savedView?.events ?? []);
  const [finResult, setFinResult] = useState<DemoMatchResult | null>(null);
  const [tick, setTick] = useState(0);
  const [speed, setSpeed] = useState<PresentationSpeed>(savedView?.speed ?? 'x2');
  // The new substitution desk pauses while a decision is made. A legacy
  // inline-substitution checkpoint may have been running, so resume that
  // known state on close; for a reopened picker/decision with ambiguous old
  // flags, stop safely and require an explicit resume.
  const restoredPicker = !!(savedView?.showSubPicker || savedView?.showTacticPicker);
  const restoredDecision = !!(savedView?.showTeamTalk || savedView?.decision || recoveredDecision);
  const [paused, setPaused] = useState(!!(savedView?.paused || savedView?.activeTab === 'subs' || restoredPicker || restoredDecision));
  // v1 does not record why a restored decision was paused. Treat the saved
  // pause conservatively, and also retain a later manual/background pause
  // while automatic decision sheets and nested pickers are dismissed.
  const mustExplicitlyResume = useRef(!!savedView?.paused);
  const pausedBeforePanel = useRef(!!(savedView?.paused || restoredPicker || restoredDecision));
  const pausedBeforePicker = useRef(restoredPicker || !!savedView?.paused);
  const [activeTab, setActiveTab] = useState<ConsoleTab>(savedView?.activeTab ?? 'pitch');
  const [pitchView, setPitchView] = useState<'pitch' | 'atmosphere'>(savedView?.pitchView ?? 'pitch');
  const [reaction, setReaction] = useState<{ cue: LiveReaction; sequence: number } | null>(null);
  const reactionSequence = useRef(0);
  const reactionCueSeen = useRef(0);
  // A visual-only preference, not a career or checkpoint field. Disabling it
  // also skips the current scene; match time and audio are independent of it.
  const [momentsEnabled, setMomentsEnabled] = useState(() => { try { return localStorage.getItem('m26_match_moments') !== 'off'; } catch { return true; } });
  const [activeMoment, setActiveMoment] = useState<{ key: string; value: MatchMoment } | null>(null);
  const [momentFocused, setMomentFocused] = useState(false);
  const momentRemaining = useRef({ key: '', ms: 0 });
  const momentCueSeen = useRef(0);
  const momentToggleRef = useRef<HTMLButtonElement>(null);
  const decisionTextRef = useRef<HTMLDivElement>(null);
  const [heatEnabled, setHeatEnabled] = useState(savedView?.heatEnabled ?? false);
  const [heatTeam, setHeatTeam] = useState<'all' | 'home' | 'away'>(savedView?.heatTeam ?? 'all');
  const [heatSamples, setHeatSamples] = useState<HeatPoint[]>(() => savedView?.heatSamples ?? []);
  const [showTouchline, setShowTouchline] = useState(savedView?.showTouchline ?? false);
  const [showTeamTalk, setShowTeamTalk] = useState(savedView?.showTeamTalk ?? false);
  const [hapticsEnabled, setHapticsEnabled] = useState(() => { try { return localStorage.getItem('m26_match_haptics') !== 'off'; } catch { return true; } });
  // iOS Safari does not expose the Vibration API. Preserve the saved preference
  // but do not present a non-functional switch as an enabled feature.
  const hapticsSupported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const [crowdShoutUsed, setCrowdShoutUsed] = useState(savedView?.crowdShoutUsed ?? false);
  const [decision, setDecision] = useState<DemoMatchEvent | null>(savedView?.decision ?? recoveredDecision);
  // Errors are view-only: a rejected treatment must not dismiss the decision.
  const [injuryError, setInjuryError] = useState<{ message: string; canDismiss: boolean } | null>(null);
  const [showSubPicker, setShowSubPicker] = useState(savedView?.showSubPicker ?? false);
  const [showTacticPicker, setShowTacticPicker] = useState(savedView?.showTacticPicker ?? false);
  // Akış: canlı maç → kullanıcı isteğiyle röportaj → maç sonu analizi.
  const [phase, setPhase] = useState<'live' | 'interview' | 'report'>(savedView?.phase ?? 'live');
  const interviewChoiceRef = useRef<InterviewOption | null>(savedView?.interviewChoice ?? null);
  // Transient pointer origin prevents an interview double-tap from saving the
  // newly opened report; it is deliberately not persisted in the checkpoint.
  const reportActionOriginRef = useRef<ActionOrigin | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const managerSuspendedRef = useRef<boolean | null>(savedView?.managerSuspendedAtStart ?? null);
  const [managerCards, setManagerCards] = useState(savedView?.managerCards ?? 0);
  const [checkpointReady, setCheckpointReady] = useState(false);
  const [checkpointError, setCheckpointError] = useState(false);
  const [checkpointRetry, setCheckpointRetry] = useState(0);
  const [commitBusy, setCommitBusy] = useState(false);
  const commitBusyRef = useRef(false);
  const resultCommitted = useRef(false);
  // Once a durable result is handed to the parent, a second gesture must not
  // schedule another transition while React is still unmounting this report.
  const resultHandedOff = useRef(false);
  // Maç döngüsü beklenmedik bir hatayla donarsa kullanıcıyı ekranda kilitlememek için kurtarma durumu
  const [loopError, setLoopError] = useState<unknown>(null);
  const lastDecisionShown = useRef(savedView?.lastDecisionShown ?? '');
  const lastAudioSequence = useRef(0);
  const lastDecisionSequence = useRef<number | null>(null);
  const teamTalkPromptShown = useRef(savedView?.teamTalkPromptShown ?? false);
  // Dalga 5: antrenör notu kontrol noktaları (45/75/90) her maçta bir kez düşer
  const coachFiredRef = useRef<Set<number>>(new Set(savedView?.coachFired ?? []));
  const [systemReducedMotion, setSystemReducedMotion] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemReducedMotion(media.matches);
    update();
    if (media.addEventListener) media.addEventListener('change', update);
    else media.addListener?.(update);
    return () => { if (media.removeEventListener) media.removeEventListener('change', update); else media.removeListener?.(update); };
  }, []);
  const reducedMotion = !!g.career.settings.reduceMotion || systemReducedMotion;
  if (managerSuspendedRef.current === null) managerSuspendedRef.current = (g.career.managerSuspendedMatches ?? 0) > 0;
  const managerSuspendedAtStart = managerSuspendedRef.current;

  if (!sessionRef.current) {
    const homeId = fixture.homeId, awayId = fixture.awayId;
    const seed = 20260803 + fixture.day * 101 + homeId.length * 13;
    const homeClub = clubByIdLive(homeId), awayClub = clubByIdLive(awayId);
    const myTactic = g.tactics[tacticIdx] ?? g.tactics[0] ?? aiDefaultTactic(mySide === 'home' ? homeClub : awayClub, mySide === 'home' ? awayClub : homeClub);
    sessionRef.current = new MatchSession(buildEngineInput({
      homeClub, awayClub,
      homeSquad: g.squads[homeId] ?? [], awaySquad: g.squads[awayId] ?? [],
      // Kullanıcının planı deplasmanda rakibe değil kendi takımına uygulanır.
      homeTactic: mySide === 'home' ? myTactic : aiDefaultTactic(homeClub, awayClub),
      awayTactic: mySide === 'away' ? myTactic : undefined,
      seed,
      settings: g.career.settings,
      derby: clubByIdLive(homeId).derby === awayId,
      userSide: mySide, // Dalga 5: AI otomatik değişiklik kullanıcı tarafına karışmaz
      challengeClubId: g.career.clubId,
      challengePoints: g.career.manager.challengePoints,
      riskIds: g.riskPlayIds ?? [], // v0.9.9: iğneyle oynatma onaylılar kadroya alınır
    }));
  }
  const session = sessionRef.current;

  // A step is already resolved by the engine; only its presentation waits here.
  // The existing view.events is the revealed prefix, not a new save field. On
  // restore we can safely reconstruct only an unambiguous last-step suffix.
  const initialBroadcast = useMemo<BroadcastRecovery>(() => {
    if (!savedView || savedView.phase !== 'live') return { pending: [], status: 'complete' as const };
    const replayed = session.getRestoredStepPresentation();
    return recoverPendingBroadcast(savedView.events, matchEventsToDemo(session.getEvents()), replayed && {
      beforeEventCount: replayed.beforeEventCount, events: matchEventsToDemo(replayed.events),
    });
  }, [session, savedView]);
  const pendingBroadcast = useRef<DemoMatchEvent[]>(initialBroadcast.pending);
  const [pendingCount, setPendingCount] = useState(initialBroadcast.pending.length);
  const broadcastSequence = useRef(0);
  // A trace exists only for this live step. Restored events never replay it.
  const pendingPossession = useRef<PossessionTrace | null>(null);
  const [silentPitchCue, setSilentPitchCue] = useState<PitchEvent | null>(null);
  const [activeCue, setActiveCue] = useState<{ raw: DemoMatchEvent; sequence: number; possession?: PossessionTrace } | null>(() => {
    const last = initialBroadcast.lastPresented ?? savedView?.events[savedView.events.length - 1];
    return last ? { raw: last, sequence: 0 } : null; // restored lines are not replayed
  });
  const [terminalPending, setTerminalPending] = useState(session.done && initialBroadcast.pending.length > 0);
  // A completed restored checkpoint must not replay a historical whistle.
  const finalMomentSeen = useRef(!!checkpoint && session.done && initialBroadcast.pending.length === 0);
  const dwellProgress = useRef(0);
  const pitchDeliveredSequence = useRef(0);
  const [pitchStatus, setPitchStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  // A slow lazy chunk may still arrive after the loading timeout. Only a
  // ready-but-stalled canvas is unmounted permanently for this match.
  const [pitchStalled, setPitchStalled] = useState(false);
  const [resolvedPitchSequence, setResolvedPitchSequence] = useState(0);
  const activePitchSequence = silentPitchCue?.sequence ?? activeCue?.sequence ?? 0;
  const activePitchSequenceRef = useRef(activePitchSequence);
  activePitchSequenceRef.current = activePitchSequence;
  const onPitchReady = useCallback((available: boolean) => {
    setPitchStatus(available ? 'ready' : 'fallback');
    if (!available) setPitchStalled(true);
  }, []);
  const onPitchPresented = useCallback((sequence: number) => { pitchDeliveredSequence.current = Math.max(pitchDeliveredSequence.current, sequence); }, []);
  const onPitchResolved = useCallback((sequence: number) => {
    if (activePitchSequenceRef.current === sequence) setResolvedPitchSequence(sequence);
  }, []);
  // Do not block a career if a chunk, canvas, or device fails to initialise.
  useEffect(() => {
    if (pitchStatus !== 'loading') return;
    const timeout = window.setTimeout(() => setPitchStatus('fallback'), 4000);
    return () => window.clearTimeout(timeout);
  }, [pitchStatus]);
  const legacyHalfPending = useRef(!!savedView && !savedView.teamTalkPromptShown
    && savedView.events.some((event) => event.kind === 'half' && event.minute === 45)
    && !initialBroadcast.pending.some((event) => event.kind === 'half' && event.minute === 45));
  const activateCue = (raw: DemoMatchEvent) => {
    // A goal stays outside the saved revealed prefix until its pitch cue
    // reaches the recorded endpoint (or the no-animation fallback is used).
    if (!isConfirmedGoal(raw)) setEventsShown((events) => [...events, raw]);
    const possession = possessionTraceForEvent(raw, pendingPossession.current, session.getCoreEvents(), session.getElapsedSeconds());
    if (possession) pendingPossession.current = null; // at most one rendering per step
    setSilentPitchCue(null);
    setActiveCue({ raw, sequence: ++broadcastSequence.current, ...(possession ? { possession } : {}) });
  };

  // Persist each rendered boundary (including pending decisions and commands)
  // before allowing the next simulation step. A failed or conflicting write
  // freezes play instead of pretending that the latest point is safe.
  useLayoutEffect(() => {
    let active = true;
    setCheckpointReady(false);
    try {
      const next = makeLiveCheckpoint(session, fixture, g.seasonNo, tacticIdx, {
        events: eventsShown, speed, paused, activeTab, pitchView, heatEnabled, heatTeam, heatSamples,
        showTouchline, showTeamTalk, teamTalkPromptShown: teamTalkPromptShown.current, crowdShoutUsed,
        decision, lastDecisionShown: lastDecisionShown.current, showSubPicker, showTacticPicker,
        coachFired: [...coachFiredRef.current], phase, interviewChoice: interviewChoiceRef.current,
        managerSuspendedAtStart, managerCards,
      });
      void g.saveLiveCheckpoint(next).then((saved) => {
        if (!active) return;
        setCheckpointError(!saved);
        setCheckpointReady(saved);
      }).catch(() => { if (active) { setCheckpointError(true); setCheckpointReady(false); } });
    } catch (error) {
      console.error('[hm26] canlı maç kaydı oluşturulamadı:', error);
      setCheckpointError(true);
    }
    return () => { active = false; };
    // g's action is stable; depending on the provider object would save forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, fixture, tacticIdx, tick, eventsShown, speed, paused, activeTab, pitchView, heatEnabled, heatTeam, heatSamples, showTouchline, showTeamTalk, crowdShoutUsed, decision, showSubPicker, showTacticPicker, phase, managerCards, checkpointRetry]);

  const projection = projectLiveMatch(session);
  const done = projection.status === 'complete';
  const clockMinute = projection.clock.minute;
  const clockSecond = projection.clock.second;
  const goalInFlight = !!activeCue && activeCue.sequence > 0 && isConfirmedGoal(activeCue.raw) && !eventsShown.includes(activeCue.raw);
  const pitchCueWaiting = activePitchSequence > 0 && pitchStatus === 'ready' && resolvedPitchSequence < activePitchSequence;
  const visibleScore = broadcastScore(projection.score, [
    ...(goalInFlight && activeCue ? [activeCue.raw] : []), ...pendingBroadcast.current,
  ]);
  const gh = visibleScore.home, ga = visibleScore.away;

  // Dalga 5: maç içi teknik direktör notları — sunum katmanı, motor sonucuna karışmaz
  useEffect(() => {
    const cp = nextCoachCheckpoint(clockMinute);
    // The clock can jump ahead of the broadcast. Wait for this batch so a
    // score-dependent note cannot spoil a goal. Once the actual half-time
    // whistle is shown, its factual first-half note is safe even if a later
    // second-half goal from the same engine step is still queued.
    if (cp === null || coachFiredRef.current.has(cp)) return;
    const halfAlreadyShown = cp === 45 && eventsShown.some((event) => event.kind === 'half' && event.minute === 45);
    if ((goalInFlight || pendingCount > 0) && !halfAlreadyShown) return;
    coachFiredRef.current.add(cp);
    const slots = session.getSlots(mySide);
    const meanFitness = slots.length ? slots.reduce((x, s) => x + s.liveFitness, 0) / slots.length : 100;
    // At 45′ a completed step may already contain second-half events. A note
    // explicitly describing the first half must not use a later goal or card.
    const facts = cp === 45 ? session.getCoreEvents() : [];
    const halfIndex = facts.findIndex((event) => event.type === 'HALF_TIME');
    const halfFacts = halfIndex >= 0 ? facts.slice(0, halfIndex) : null;
    const reds = halfFacts ? halfFacts.filter((event) => event.type === 'RED_CARD' && event.side === mySide).length : slots.filter((s) => s.sentOff).length;
    const plan = g.tactics[tacticIdx] ?? g.tactics[0];
    const fam = tacticalFamiliarity(plan);
    const noteScore = (halfFacts && halftimeScoreFromFacts(facts)) || visibleScore;
    const myGoals = mySide === 'home' ? noteScore.home : noteScore.away;
    const oppGoals = mySide === 'home' ? noteScore.away : noteScore.home;
    const note = coachNoteAt({
      checkpoint: cp, myGoals, oppGoals,
      familiarityPercent: fam.percent, stamped: !!plan.familiarityFormation,
      meanFitness, reds,
    });
    if (note) {
      setEventsShown((ev) => [...ev, { minute: clockMinute, side: mySide, kind: 'coach', text: note.text }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clockMinute, goalInFlight, pendingCount, eventsShown]);
  const liveStats: MatchStats = projection.stats;
  const halfScore = showTeamTalk ? halftimeScoreFromFacts(session.getCoreEvents()) : null;
  // Son 5 dakikanın topa sahip olma, pres kazanımı, şut ve xG bileşimi.
  const momentum = projection.momentum;
  const home = clubById(fixture.homeId);
  const away = clubById(fixture.awayId);
  const stadium = stadiumIdentity(home, away, g.career.clubDevelopments?.[home.id], !!session.getSimulationInput().derby, session.getWeather());
  const momentPlayers = useMemo(() => {
    const input = session.getSimulationInput();
    return { home: input.homeSquad, away: input.awaySquad };
  }, [session]);
  const playerNames = useMemo(() => {
    const input = session.getSimulationInput();
    return new Map([...input.homeSquad, ...input.awaySquad].map((player) => [player.id, player.name]));
  }, [session]);
  // The checkpoint keeps the original stream. Shot correction and written
  // commentary are display-only projections of the already recorded facts.
  const projectedEvents = useMemo(() => projectNarratedMatchEvents([
    ...eventsShown, ...(goalInFlight && activeCue ? [activeCue.raw] : []), ...pendingBroadcast.current,
  ], { coreEvents: session.getCoreEvents(), playerName: (id) => playerNames.get(id), seed: session.getSimulationInput().seed }),
  [eventsShown, pendingCount, tick, session, playerNames, goalInFlight, activeCue]);
  const displayedEvents = useMemo(() => projectedEvents.slice(0, eventsShown.length), [projectedEvents, eventsShown.length]);
  const cueIndex = activeCue ? eventsShown.indexOf(activeCue.raw) : -1;
  // The pitch receives the real recorded goal while the accessible narration,
  // feed, celebration and scoreboard wait for that route to finish.
  const pitchCurrentEvent = goalInFlight ? projectedEvents[eventsShown.length]
    : cueIndex >= 0 ? displayedEvents[cueIndex] : displayedEvents[displayedEvents.length - 1];
  const currentEvent: DemoMatchEvent | undefined = goalInFlight && activeCue
    ? { minute: activeCue.raw.minute, side: activeCue.raw.side, kind: 'info', text: 'Atak sonuçlanıyor…' }
    : pitchCurrentEvent;
  // Decision identity stays tied to the original checkpoint row, not a
  // rephrased display string. This also honors lastDecisionShown in old saves.
  const rawCurrentEvent = goalInFlight ? undefined
    : cueIndex >= 0 ? eventsShown[cueIndex] : eventsShown[eventsShown.length - 1];
  const matchesDecision = (row: DemoMatchEvent) => !!decision && row.minute === decision.minute
    && row.kind === decision.kind && row.side === decision.side && row.playerId === decision.playerId && row.text === decision.text;
  const decisionIndices = decision ? eventsShown.flatMap((row, index) => matchesDecision(row) ? [index] : []) : [];
  const decisionIndex = cueIndex >= 0 && matchesDecision(eventsShown[cueIndex]) ? cueIndex
    : decisionIndices.length === 1 ? decisionIndices[0] : -1;
  const displayDecision = decisionIndex >= 0 ? displayedEvents[decisionIndex] : decision;
  const touchlineLines = useMemo(() => {
    const displayedGoalScore = { home: 0, away: 0 };
    let scoreFromShownIsKnown = true;
    for (const event of displayedEvents) {
      if (!isConfirmedGoal(event)) continue;
      if (event.side !== 'home' && event.side !== 'away') { scoreFromShownIsKnown = false; break; }
      displayedGoalScore[event.side]++;
    }
    const complete = scoreFromShownIsKnown && displayedGoalScore.home === gh && displayedGoalScore.away === ga;
    const reactionScore = { home: 0, away: 0 };
    const seed = session.getSimulationInput().seed;
    return displayedEvents.map((event) => {
      if (isConfirmedGoal(event) && (event.side === 'home' || event.side === 'away')) reactionScore[event.side]++;
      return writtenTouchlineReaction(event, mySide, fixture.homeId, fixture.awayId, seed, complete ? reactionScore : undefined);
    });
  }, [displayedEvents, gh, ga, mySide, fixture.homeId, fixture.awayId, session]);
  // A goal in flight gets neither its score nor a touchline celebration yet.
  const touchlineLine = goalInFlight ? null : touchlineLines[cueIndex >= 0 ? cueIndex : displayedEvents.length - 1] ?? null;
  const lastGoal = [...displayedEvents].reverse().find(isConfirmedGoal);
  const recentReactions = useMemo(() => recentLiveReactions(displayedEvents, mySide, fixture.homeId, fixture.awayId),
    [displayedEvents, mySide, fixture.homeId, fixture.awayId]);
  // One reaction per newly presented event, including events before a whistle.
  // Old checkpoint history remains available in the list but is not replayed.
  useEffect(() => {
    if (goalInFlight || !activeCue || activeCue.sequence <= reactionCueSeen.current || !currentEvent) return;
    reactionCueSeen.current = activeCue.sequence;
    const cue = liveReactionForEvent(currentEvent, mySide, fixture.homeId, fixture.awayId);
    if (cue) setReaction({ cue, sequence: ++reactionSequence.current });
  }, [activeCue, currentEvent, goalInFlight, mySide, fixture.homeId, fixture.awayId]);
  useEffect(() => {
    if (!reaction || paused || done) return;
    const timeout = window.setTimeout(() => setReaction(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [reaction, paused, done]);

  const showMoment = useCallback((key: string, value: MatchMoment, duration: number) => {
    momentRemaining.current = { key, ms: duration };
    setActiveMoment({ key, value });
  }, []);
  // Only a fresh cue in the revealed prefix may create a close-up. The rest of
  // the batch is consulted solely to detect ambiguous matching identities.
  useEffect(() => {
    if (!activeCue || activeCue.sequence <= momentCueSeen.current || goalInFlight || cueIndex < 0 || phase !== 'live') return;
    momentCueSeen.current = activeCue.sequence;
    if (!momentsEnabled) return;
    const next = momentForRevealedEvent(activeCue.raw, {
      homeId: fixture.homeId, awayId: fixture.awayId, players: momentPlayers,
      events: [...eventsShown, ...pendingBroadcast.current], coreEvents: session.getCoreEvents(), visibleScore: { home: gh, away: ga },
    });
    if (next) showMoment(`cue-${activeCue.sequence}`, next, ['sub', 'penalty', 'setpiece'].includes(next.kind) ? 3200 : 2800);
  }, [activeCue, cueIndex, goalInFlight, phase, momentsEnabled, fixture.homeId, fixture.awayId, momentPlayers, eventsShown, pendingCount, session, gh, ga, showMoment]);

  const finalCandidate = done && !terminalPending && !goalInFlight && finResult && gh === finResult.hg && ga === finResult.ag
    ? finalWhistleMoment({ home: finResult.hg, away: finResult.ag }, mySide) : null;
  const finalMoment = finalCandidate?.kind === 'fulltime' ? finalCandidate : null;
  useEffect(() => {
    if (!finalMoment || finalMomentSeen.current || phase !== 'live') return;
    finalMomentSeen.current = true;
    if (momentsEnabled) showMoment('fulltime', finalMoment, 3600);
  }, [finalMoment, momentsEnabled, phase, showMoment]);

  // The scene does not delay simulation. Its own short timer freezes while the
  // match is paused, a decision/write blocks play, or its skip button is focused.
  useEffect(() => {
    if (!activeMoment || paused || momentFocused || document.hidden || !checkpointReady || checkpointError || loopError !== null
        || !!decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs' || phase !== 'live') return;
    const { key } = activeMoment;
    const start = Date.now();
    const timer = window.setTimeout(() => {
      if (momentRemaining.current.key === key) setActiveMoment(null);
    }, Math.max(0, momentRemaining.current.ms));
    return () => {
      window.clearTimeout(timer);
      if (momentRemaining.current.key === key) momentRemaining.current.ms = Math.max(0, momentRemaining.current.ms - (Date.now() - start));
    };
  }, [activeMoment, paused, momentFocused, checkpointReady, checkpointError, loopError, decision, showTeamTalk, showSubPicker, showTacticPicker, activeTab, phase]);

  const pitchRuntime: PitchRuntime = projection.ball;
  const playerRating = (slot: any) => {
    const row = liveStats.playerRows?.[slot.player.id];
    const raw = (row?.rating ?? 6.2) - (slot.liveFitness < 40 ? 0.45 : slot.liveFitness < 55 ? 0.2 : 0) - (slot.yellows ? 0.15 : 0);
    return Math.max(5, Math.min(10, Math.round(raw * 10) / 10));
  };
  const buildDots = (side: 'home' | 'away'): TeamDots => {
    const teamTactic = session.getTactic(side);
    const c = clubById(side === 'home' ? fixture.homeId : fixture.awayId);
    const shout = session.getTouchlineState(side);
    return {
      side, formation: teamTactic?.formation ?? '4-4-2',
      color1: c.color1, color2: c.color2, width: teamTactic?.width ?? 55,
      defLine: teamTactic?.defLine ?? 'normal',
      pressing: (teamTactic?.press === 'high' || shout.pumpActive) && pitchRuntime.owner !== side,
      players: lineupWithKeeperRole(session.getSlots(side), session.getSimulationInput().ruleset).map((slot: LineupSlot, i: number) => ({
        id: slot.player.id, name: slot.player.name, kitNumber: slot.player.kitNumber ?? i + 1, group: slot.slotGroup,
        fitness: slot.liveFitness, rating: playerRating(slot), yellow: slot.yellows,
        red: liveStats.playerRows?.[slot.player.id]?.red ?? 0, sentOff: slot.sentOff, injured: slot.injured,
      })),
    };
  };
  const homeDots = buildDots('home'), awayDots = buildDots('away');
  const touchline = session.getTouchlineState(mySide);

  // §6.1 Maç hızı yalnızca sunum hızı — motor her adımda tam possession hesaplar
  // §15.1: maç başında tribün başlatılar, bitince durdurulur (derbi ilk önce)
  React.useEffect(() => {
    audio.unlock();
    const isDerby = (clubById(fixture.homeId).derby === fixture.awayId || clubById(fixture.awayId).derby === fixture.homeId);
    if (!session.done) audio.startCrowd(isDerby);
    if (!checkpoint) audio.play('whistle-start');
    return () => { audio.stopCrowd(); };
  }, []);

  // Maç sonucu rapor formatına çevirir — normal bitiş ve kurtarma yolu aynı eşlemi kullanır
  const buildFinResult = (rr: ReturnType<typeof session.toResult>): DemoMatchResult => ({
    homeId: fixture.homeId, awayId: fixture.awayId, hg: rr.stats.hg, ag: rr.stats.ag,
    events: projectNarratedMatchEvents(matchEventsToDemo(rr.events), {
      coreEvents: session.getCoreEvents(), playerName: (id) => playerNames.get(id), seed: session.getSimulationInput().seed,
    }), // son düdük ve kurtarma dahil oturumun gerçek olayları
    xgHome: rr.stats.xgH, xgAway: rr.stats.xgA, posHome: rr.stats.posH,
    shotsH: rr.stats.shotsH, shotsA: rr.stats.shotsA, shotsOnH: rr.stats.onH, shotsOnA: rr.stats.onA,
    insights: rr.insights,
    // Dalga 2 (§5-D): gerçek istatistikler + vuruş haritası + karne
    cornersH: rr.stats.cornersH, cornersA: rr.stats.cornersA, foulsH: rr.stats.foulsH, foulsA: rr.stats.foulsA,
    yellowH: rr.stats.yellowH, yellowA: rr.stats.yellowA, redH: rr.stats.redH, redA: rr.stats.redA,
    savesH: rr.stats.savesH, savesA: rr.stats.savesA,
    wideH: rr.stats.wideAttH, wideA: rr.stats.wideAttA, centralH: rr.stats.centralAttH, centralA: rr.stats.centralAttA,
    pressWinsH: rr.stats.pressWinsH, pressWinsA: rr.stats.pressWinsA,
    shotsLog: shotLogToDemo(rr.shotsLog),
    playerRows: JSON.parse(JSON.stringify(rr.stats.playerRows)),
    injuries: rr.injuries.map((injury) => ({ ...injury })),
    suspensions: rr.suspensions.map((suspension) => ({ ...suspension })),
    ...(rr.referee ? { referee: { label: rr.referee.label, strictness: rr.referee.strictness } } : {}),
  });
  const finalizeFromSession = () => setFinResult(buildFinResult(session.toResult()));

  // Do not let a match silently run while iOS switches apps or locks the
  // screen. Resume remains an explicit user action; the last safe checkpoint
  // still protects the match if the OS suspends the page before the next save.
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      mustExplicitlyResume.current = true;
      pausedBeforePanel.current = true;
      pausedBeforePicker.current = true;
      setPaused(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Reveal a confirmed goal only after the actual pitch cue finishes. The
  // existing view.events remains the sole saved presentation prefix.
  useEffect(() => {
    if (!goalInFlight || !activeCue || paused || document.hidden || !checkpointReady || checkpointError || loopError !== null
        || !!decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs' || phase !== 'live') return;
    if (pitchStatus === 'fallback' || resolvedPitchSequence === activeCue.sequence) {
      // If a slow chunk later loads, do not replay a goal already announced
      // through the text-only fallback.
      if (pitchStatus === 'fallback') pitchDeliveredSequence.current = Math.max(pitchDeliveredSequence.current, activeCue.sequence);
      const raw = activeCue.raw;
      setEventsShown((events) => events.includes(raw) ? events : [...events, raw]);
    }
  }, [goalInFlight, activeCue, paused, checkpointReady, checkpointError, loopError, decision, showTeamTalk,
    showSubPicker, showTacticPicker, activeTab, phase, pitchStatus, resolvedPitchSequence]);

  // Any unresolved cue, not only a goal, must have a safe exit if the ready
  // canvas stalls. Pauses and unsaved boundaries stop the watchdog as well.
  useEffect(() => {
    if (!pitchCueWaiting || paused || document.hidden || !checkpointReady || checkpointError || loopError !== null
        || !!decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs' || phase !== 'live') return;
    const duration = liveBroadcastDwellMs(activeCue?.raw, speed, session.getCoreEvents(), session.getElapsedSeconds());
    const trace = silentPitchCue?.possession ?? activeCue?.possession;
    const actionCount = Math.min(6, trace?.actions.length ?? 0);
    const cadence = presentationDelayMs(speed);
    const backpass = actionCount === 1 && trace?.actions[0].intent === 'backpass';
    // Every action now crosses extra render boundaries, and a loaded scene can
    // run much more slowly than its nominal tween duration. Allow a bounded
    // fourfold slowdown plus per-action frame headroom before falling back;
    // a canvas that truly stops resolving still cannot trap the match.
    const chainBudget = actionCount * pitchPossessionSegmentMs(cadence, backpass) + pitchRepositionMs(cadence);
    const watchdog = window.setTimeout(() => { setPitchStalled(true); setPitchStatus('fallback'); },
      Math.max(2500, duration * 3 + 500, chainBudget * 5 + actionCount * 150 + 750));
    return () => window.clearTimeout(watchdog);
  }, [pitchCueWaiting, activeCue, silentPitchCue, paused, checkpointReady, checkpointError, loopError, decision, showTeamTalk,
    showSubPicker, showTacticPicker, activeTab, phase, speed, session]);

  // Advance exactly one recorded cue at a time. The next engine step cannot
  // run until this batch has finished and the last boundary was saved. The
  // fraction of the current dwell survives pause, modal, write retry and speed
  // changes; it is deliberately transient across reloads.
  useEffect(() => {
    const blocked = paused || document.hidden || !checkpointReady || checkpointError || loopError !== null
      || !!decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs'
      || pitchStatus === 'loading' || phase !== 'live';
    if (blocked || goalInFlight || (done && !terminalPending)) return;
    const duration = liveBroadcastDwellMs(activeCue?.raw, speed, session.getCoreEvents(), session.getElapsedSeconds());
    const start = Date.now();
    let fired = false;
    const t = window.setTimeout(() => {
      if (document.hidden) return;
      fired = true;
      dwellProgress.current = 1;
      // Dwell and route run concurrently. If slow frames outlast the dwell,
      // hold this boundary until Phaser resolves or its watchdog falls back.
      if (pitchCueWaiting) return;
      dwellProgress.current = 0;
      const next = pendingBroadcast.current.shift();
      if (next) {
        setPendingCount(pendingBroadcast.current.length);
        activateCue(next);
        return;
      }
      if (done) { setTerminalPending(false); return; }
      try {
        const fresh = matchEventsToDemo(session.step());
        const possession = session.getLastPossessionTrace();
        const ballSample = session.getBallState();
        const heatPoint = toStadiumPoint(ballSample.owner, { x: ballSample.x, y: ballSample.y });
        setHeatSamples((previous) => [...previous, { ...heatPoint, side: ballSample.owner }].slice(-1200));
        pendingPossession.current = fresh.length ? possession : null;
        if (fresh.length) {
          pendingBroadcast.current = fresh.slice(1);
          setPendingCount(pendingBroadcast.current.length);
          activateCue(fresh[0]);
        } else {
          // Silent engine steps still have actual successful actions. They are
          // pitch-only: no invented feed row, save field, score or sound.
          setActiveCue(null);
          setSilentPitchCue(possession && !reducedMotion && !session.done ? {
            kind: 'info', side: possession.side, path: [...possession.path], possession,
            sequence: ++broadcastSequence.current,
          } : null);
        }
        // The engine clock/stats are complete; the visible score follows the
        // queued goal cue without changing the simulation result.
        setTick((prev) => prev + 1);
        if (session.done) { setTerminalPending(fresh.length > 0); finalizeFromSession(); }
      } catch (err) {
        console.error('[hm26] canlı maç adımı hatası:', err);
        setPaused(true);
        setLoopError(err);
      }
    }, Math.max(0, duration * (1 - dwellProgress.current)));
    return () => {
      window.clearTimeout(t);
      if (!fired) dwellProgress.current = Math.min(1, dwellProgress.current + Math.max(0, Date.now() - start) / duration);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, activeCue, pendingCount, goalInFlight, pitchCueWaiting, paused, done, terminalPending, speed, reducedMotion, checkpointReady, checkpointError,
    loopError, decision, showTeamTalk, showSubPicker, showTacticPicker, activeTab, pitchStatus, phase]);

  // Kurtarma: motoru kalan dakikaları simüle ederek güvenle bitir ve rapora geç
  const recoverMatch = () => {
    try {
      const seenEngineEvents = session.getEvents().length;
      session.finishNow();
      // An explicit fast recovery must not animate a whole historical match.
      // Preserve both this step's unshown suffix and the remaining engine rows.
      const waiting = [...(goalInFlight && activeCue ? [activeCue.raw] : []), ...pendingBroadcast.current.splice(0)];
      const remainingEvents = matchEventsToDemo(session.getEvents().slice(seenEngineEvents));
      if (waiting.length || remainingEvents.length) setEventsShown((shown) => [...shown, ...waiting, ...remainingEvents]);
      pendingPossession.current = null;
      setPendingCount(0); setTerminalPending(false); setActiveCue(null); setSilentPitchCue(null);
      audio.stopCrowd();
      finalizeFromSession();
      setLoopError(null);
    } catch (err) {
      // Motor da bitiremezse kullanıcıyı ekran başında kilitleme: maçtan güvenli çıkış
      console.error('[hm26] maç kurtarma başarısız:', err);
      onExit();
    }
  };

  // Garanti: motor tamam dediği halde sonuç nesnesi herhangi bir nedenle üretilmediyse burada üret
  useEffect(() => {
    if (done && !finResult) {
      try { finalizeFromSession(); } catch (err) { console.error('[hm26] sonuç üretme hatası:', err); setLoopError(err); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  // v0.9.9: akış açılış satırı — 'Maç başladı' kurucuya itilir ama step() onu hiç döndürmezdi (akış bomboş başlıyordu)
  useEffect(() => {
    const start = session.getEvents();
    if (start.length) setEventsShown((ev) => ev.length ? ev : matchEventsToDemo(start));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ses ve haptik profilleri; sistem/oyun azaltılmış hareket ayarı titreşimi ve kamera efektlerini kapatır.
  useEffect(() => {
    const e = currentEvent;
    if (!e || cueIndex < 0 || !activeCue || activeCue.sequence <= lastAudioSequence.current) return;
    lastAudioSequence.current = activeCue.sequence;
    const action = pitchCueForEvent(e, activeCue.sequence, reducedMotion, session.getCoreEvents()).actionType;
    const vibrate = (pattern: number | number[]) => {
      if (!hapticsEnabled || reducedMotion || typeof navigator === 'undefined' || !navigator.vibrate) return;
      try { navigator.vibrate(pattern); } catch { /* platform unsupported: silent fallback */ }
    };
    if (isConfirmedGoal(e)) { audio.play('goal'); vibrate([90, 40, 160, 50, 220]); }
    if (action === 'line_clearance') vibrate([80, 40, 150]);
    if (e.kind === 'card') { audio.play('card'); vibrate(45); }
    if (e.kind === 'var') { audio.play('var'); vibrate([30, 80, 30]); }
    if (e.kind === 'injury') vibrate([35, 75, 35]);
    if (e.kind === 'save') { audio.pulseCrowd(0.6); audio.playCrowdReaction('chance'); vibrate(25); }
    if (action === 'woodwork') { audio.play('woodwork'); vibrate(60); }
    // A real, already-revealed chance (including a corner award) raises the
    // same independently controlled crowd channel as goals and saves. Do not
    // cue it from a future shot already resolved inside the current batch.
    if (e.kind === 'chance') { audio.pulseCrowd(0.45); audio.playCrowdReaction('chance'); }
    else if (action === 'woodwork') audio.playCrowdReaction('chance');
    if (action === 'shot' && e.kind !== 'goal' && e.kind !== 'save') {
      audio.play('nudge');
      if (e.kind !== 'chance' && e.anim?.outcome === 'miss') audio.playCrowdReaction('chance');
      vibrate(25);
    }
    if (e.kind === 'half' && e.minute === 45) audio.play('whistle-half');
    if (e.kind === 'half' && e.minute >= 90) { audio.play('whistle-end'); audio.stopCrowd(); }
  }, [activeCue, cueIndex, currentEvent, hapticsEnabled, reducedMotion]);


  useEffect(() => { feedRef.current?.scrollTo?.({ top: feedRef.current.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' }); }, [eventsShown.length, activeTab, reducedMotion]);

  // Decisions belong to the current cue, not the final line of a step. Each
  // sequence is handled once; identical cards in one step are distinct. An
  // existing checkpoint's lastDecisionShown still prevents a duplicate prompt.
  useEffect(() => {
    if (paused || (done && !terminalPending) || document.hidden || !checkpointReady || checkpointError || loopError !== null
        || decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs') return;
    const sequence = activeCue?.sequence ?? 0;
    if (currentEvent && lastDecisionSequence.current !== sequence) {
      lastDecisionSequence.current = sequence;
      const injuredSlot = currentEvent.kind === 'injury' && currentEvent.side === mySide && currentEvent.playerId
        ? session.getSlots(mySide).find((slot) => slot.player.id === currentEvent.playerId)
        : undefined;
      const needsDecision = currentEvent.kind === 'card' || currentEvent.kind === 'var' || !!injuredSlot?.injured;
      const source = rawCurrentEvent ?? currentEvent;
      const key = `${source.minute}:${source.kind}:${source.text}`;
      if (needsDecision && (sequence > 0 || lastDecisionShown.current !== key)) {
        lastDecisionShown.current = key;
        setInjuryError(null); setPaused(true); setDecision(source); return;
      }
      if (!done && currentEvent.kind === 'half' && currentEvent.minute === 45 && !teamTalkPromptShown.current) {
        teamTalkPromptShown.current = true; legacyHalfPending.current = false;
        setPaused(true); setShowTeamTalk(true); return;
      }
    }
    // Legacy v1 checkpoints could already contain a whole half-time batch.
    // Prompt only while the engine still accepts the actual team-talk command.
    if (!done && clockMinute <= 46 && legacyHalfPending.current && !teamTalkPromptShown.current) {
      legacyHalfPending.current = false; teamTalkPromptShown.current = true;
      setPaused(true); setShowTeamTalk(true);
    }
  }, [activeCue, currentEvent, rawCurrentEvent, paused, done, terminalPending, decision, showTeamTalk, showSubPicker, showTacticPicker,
    activeTab, checkpointReady, checkpointError, loopError, clockMinute, mySide, session]);

  const checkpointNotice = <div data-testid="live-checkpoint-status" role={checkpointError ? 'alert' : 'status'} className={`matchday-checkpoint ${checkpointError ? 'matchday-checkpoint--error' : ''}`}>
    {checkpointError ? <><span>Maçın son durumu kaydedilemedi; akış durduruldu. Yenilersen son güvenli noktaya dönersin.</span> <button type="button" onClick={() => setCheckpointRetry((n) => n + 1)}>Tekrar dene</button>{onBackup && <button type="button" onClick={onBackup}>Yedekleme</button>}</> : <><i aria-hidden="true" />{checkpointReady ? 'Maç ilerlemesi kaydedildi.' : 'Maç ilerlemesi kaydediliyor…'}</>}
  </div>;

  // Not: düdükten sonra otomatik geçiş YOK. Kullanıcı ekranı incelemeye devam eder.
  if (phase === 'interview' && finResult) {
    return <CinematicOverlay open title="Maç Sonu Röportajı" reducedMotion={g.career.settings.reduceMotion}>{checkpointNotice}<PostMatchInterview result={finResult} fixture={fixture} onChoose={(opt, origin) => { interviewChoiceRef.current = opt; reportActionOriginRef.current = origin; setPhase('report'); }} /></CinematicOverlay>;
  }
  if (phase === 'report' && finResult) {
    const finish = async (endDay: boolean, origin: ActionOrigin | null) => {
      if (commitBusyRef.current || resultHandedOff.current || (!resultCommitted.current && (!checkpointReady || checkpointError))) return;
      commitBusyRef.current = true; setCommitBusy(true);
      try {
        if (!resultCommitted.current) {
          // Result, discipline, injury risk and checkpoint removal are one career snapshot.
          g.playLeagueMatch(fixture, finResult, tacticIdx, interviewChoiceRef.current ?? undefined, { managerCards, managerSuspendedAtStart });
          resultCommitted.current = true;
        }
        const saved = await g.saveNow();
        // Only arm the next screen after a successful commit. A retry supplies
        // its own origin, and a failed write leaves the report available.
        if (saved) {
          resultHandedOff.current = true;
          try { if (endDay && onEndDay) onEndDay(origin); else if (onSaved) onSaved(origin); else onExit(); }
          catch (error) { resultHandedOff.current = false; throw error; }
        }
      } finally {
        commitBusyRef.current = false;
        if (!resultHandedOff.current) setCommitBusy(false);
      }
    };
    return <div className="h-full min-h-0 flex flex-col">{checkpointNotice}{commitBusy && <div role="status" className="px-3 text-[11px] text-amber">Sonuç kaydediliyor…</div>}<div className="flex-1 min-h-0"><MatchReport
      result={finResult}
      fixture={fixture}
      saveDisabled={commitBusy || (!resultCommitted.current && (!checkpointReady || checkpointError))}
      previousAction={reportActionOriginRef.current}
      onBackToMatch={commitBusy || resultCommitted.current ? undefined : () => setPhase('live')}
      onDone={(origin) => { void finish(false, origin); }}
      onEndDay={onEndDay ? (origin) => { void finish(true, origin); } : undefined}
    /></div></div>;
  }

  const pitchColors = pitchTeamColors(homeDots, awayDots);
  const scorerName = lastGoal?.scorerId ? g.playerOf(lastGoal.scorerId)?.name : null;
  const assisterName = lastGoal?.assisterId ? g.playerOf(lastGoal.assisterId)?.name : null;

  const narratedPitchEvent = activeCue && pitchCurrentEvent
    ? pitchCueForEvent(pitchCurrentEvent, activeCue.sequence, reducedMotion, session.getCoreEvents(), session.getElapsedSeconds()) : null;
  const pitchEvent: PitchEvent | null = silentPitchCue ?? (narratedPitchEvent && activeCue?.possession
    ? { ...narratedPitchEvent, possession: activeCue.possession } : narratedPitchEvent);
  const visualPaused = paused || !checkpointReady || checkpointError || loopError !== null
    || !!decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs';
  const pitchPaused = visualPaused || (done && !terminalPending);
  const Pitch = (
    <div className="live-stadium-shell">
      <LiveStadium home={home} away={away} identity={stadium} paused={visualPaused} reducedMotion={reducedMotion} />
      <div className="live-pitch-frame" data-testid="matchday-pitch-frame">
        {pitchStalled ? <PitchFallback onReady={onPitchReady} /> :
          <Suspense fallback={<div className={`w-full h-full rounded-2xl bg-[#234d32] ${reducedMotion ? '' : 'animate-pulse'}`} />}>
            <PhaserPitch event={pitchEvent} homeDots={homeDots} awayDots={awayDots} runtime={pitchRuntime} momentum={momentum} heatPoints={heatSamples} heatEnabled={heatEnabled} heatTeam={heatTeam}
              paused={pitchPaused} completed={done && !terminalPending} reduceMotion={reducedMotion} stepMs={presentationDelayMs(speed)}
              onReady={onPitchReady} onEventPresented={onPitchPresented} onEventResolved={onPitchResolved} playOnReady={activePitchSequence > pitchDeliveredSequence.current} />
          </Suspense>}
        <div className="absolute top-1.5 left-2 flex gap-2 rounded-md bg-[#102219]/85 px-1.5 py-1 text-[8px] font-black text-[#fff8e5] pointer-events-none" aria-label={`Sahadaki takım renkleri: ${home.short} ve ${away.short}${pitchColors.alternateAway ? ', deplasman ikinci forması' : ''}`}>
          {([[home.short, pitchColors.home], [away.short, pitchColors.away]] as const).map(([name, color], index) => <span key={`${name}-${index}`} className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full border" style={{ background: color.fill, borderColor: color.outline }} />{name}</span>)}
        </div>
        <div className="absolute bottom-1 right-2 rounded bg-[#102219]/85 px-1.5 py-1 text-[8px] font-bold text-[#fff8e5] pointer-events-none">ŞEMATİK · KONUMLAR TEMSİLİ</div>
        <LiveWeather weather={stadium.weather} paused={visualPaused} reducedMotion={reducedMotion} />
        {paused && (!done || terminalPending) && <div className="live-pitch-paused"><span>Ⅱ &nbsp; DURAKLATILDI</span></div>}
      </div>
    </div>
  );

  // v0.9.9: eski maxHeight:210 buton şeridinin üstüne taşıyordu ve tam-akış modunda ekran bomboş kalıyordu
  // → akış artık kendisine ayrılan dikey alanın tamamını doldurur, mod daraltmasına göre pencere açılır
  const Feed = (
    <div ref={feedRef} className="h-full w-full overflow-y-auto no-scrollbar" role="log" aria-live="polite" aria-label="Maç olay akışı">
      <div className="space-y-1.5">
        {displayedEvents.slice(-40).map((e, i) => (
          e.kind === 'coach' ? (
            <div key={`${e.minute}-${i}`} data-coach-note className="flex gap-2 text-[12px] leading-snug m26-in bg-info/10 border border-info/40 rounded-lg px-2.5 py-2">
              <span className="num shrink-0 w-8 text-info font-bold">{e.minute}'</span>
              <span className="flex-1">
                <span className="inline-block text-[8.5px] font-black tracking-wider bg-info/25 text-info rounded px-1 py-px mr-1.5 align-middle">TD</span>
                <span className="text-primary/95 align-middle">{e.text}</span>
              </span>
            </div>
          ) : (
          <div key={`${e.minute}-${i}`} className={`flex gap-2 text-[12px] leading-snug m26-in ${isConfirmedGoal(e) ? 'bg-amber/15 border border-amber/50 rounded-lg px-2 py-1.5' : e.kind === 'half' ? 'text-muted' : ''}`}>
            <span className={`num shrink-0 w-8 ${isConfirmedGoal(e) ? 'text-amber font-bold' : 'text-muted'}`}>{e.minute}'</span>
            <span className={`flex-1 ${isConfirmedGoal(e) ? 'text-amber font-bold' : e.kind === 'save' ? 'text-info' : e.kind === 'card' ? 'text-warn' : e.kind === 'var' ? 'text-special' : 'text-primary/90'}`}>
              {e.text}
              {touchlineLines[Math.max(0, displayedEvents.length - 40) + i] && <span className="block mt-1 text-secondary font-normal text-[11px]">
                Oyuncu tepkisi · canlandırma: “{touchlineLines[Math.max(0, displayedEvents.length - 40) + i]}”
              </span>}
            </span>
          </div>
          )
        ))}
        {eventsShown.length === 0 && <div className="text-muted text-[11.5px] italic px-1 py-2">Yayın bağlanıyor — ilk gelişme bir dakika içinde akışa düşer…</div>}
        {!done && !paused && eventsShown.length > 0 && <div className="text-muted text-[11px] italic px-1">…canlı yayın devam ediyor</div>}
      </div>
    </div>
  );

  const quickMentality = (kind: 'protect' | 'balanced' | 'attack' | 'allin') => {
    const base = g.tactics[tacticIdx] ?? g.tactics[0] ?? aiDefaultTactic(clubByIdLive(g.myClub.id), clubByIdLive(mySide === 'home' ? fixture.awayId : fixture.homeId));
    const patch: Partial<TacticPlan> = kind === 'protect'
      ? { name: 'Skoru Koru', plan: 'dusukBlok', press: 'low', tempo: 'low', defLine: 'deep', passRisk: 'safe', fbAdvanced: false }
      : kind === 'balanced' ? { name: 'Dengeli', plan: 'dengeli', press: 'mid', tempo: 'mid', defLine: 'normal', passRisk: 'mid' }
      : kind === 'attack' ? { name: 'Hücum', plan: 'kanat', press: 'high', tempo: 'high', defLine: 'high', passRisk: 'direct', fbAdvanced: true }
      : { name: 'Tam Hücum', plan: 'yuksekPres', press: 'high', tempo: 'high', defLine: 'high', passRisk: 'direct', fbAdvanced: true };
    session.queueTactic(mySide, { ...base, ...patch });
    setEventsShown((ev) => [...ev, { minute: session.getMinute(), side: mySide, kind: 'info', text: `Kenar komutu: ${patch.name} zihniyetine geçiş istendi.` }]);
    // Issuing a command must never undo a deliberate pause.
    setTick((v) => v + 1);
  };
  const triggerShout = (command: 'pump' | 'cool') => {
    const r = session.useShout(mySide, command); if (!r.ok) return;
    setEventsShown((ev) => [...ev, { minute: session.getMinute(), side: mySide, kind: 'info', text: command === 'pump' ? 'Kenardan: Yüklenin! Pres ve tempo 15 dakika yükseldi; kondisyon kaybı arttı.' : 'Kenardan: Tempoyu düşürün. Güvenli pas ve kontrollü oyun devrede.' }]);
    setTick((v) => v + 1);
  };
  let projectedDiscipline = { managerYellowCards: g.career.managerYellowCards ?? 0, managerSuspendedMatches: g.career.managerSuspendedMatches ?? 0 };
  for (let i = 0; i < managerCards; i++) projectedDiscipline = registerManagerYellow(projectedDiscipline.managerYellowCards, projectedDiscipline.managerSuspendedMatches);
  const triggerProtest = () => {
    const r = session.protest(mySide); if (!r.ok) return;
    // Keep cards inside the checkpoint until the result is atomically committed;
    // replaying a protest must not apply the career penalty a second time.
    const discipline = r.carded ? registerManagerYellow(projectedDiscipline.managerYellowCards, projectedDiscipline.managerSuspendedMatches) : null;
    if (r.carded) setManagerCards((count) => count + 1);
    const text = r.carded ? discipline?.banned ? 'Menajer ikinci sarısını gördü; sonraki maçta teknik alanda bulunamayacak.' : 'Hakem itiraz nedeniyle menajere sarı kart gösterdi.' : 'İtirazın ardından takımın hırsı ve mücadele gücü yükseldi.';
    setEventsShown((ev) => [...ev, { minute: r.minute, side: mySide, kind: r.carded ? 'card' : 'info', text }]);
    setTick((v) => v + 1);
  };
  const triggerCrowd = () => {
    if (mySide !== 'home' || crowdShoutUsed || done) return;
    setCrowdShoutUsed(true); audio.pulseCrowd(1);
    setEventsShown((ev) => [...ev, { minute: session.getMinute(), side: mySide, kind: 'info', text: 'Tribünü ateşledin — stadyum atmosferi yükseldi.' }]);
  };
  // Closing an automatic decision cannot resume under another modal or undo
  // a pause made by the manager / a background transition.
  const pauseAfterDecision = (anotherDecision: boolean) =>
    activeTab === 'subs' || showSubPicker || showTacticPicker || anotherDecision || mustExplicitlyResume.current;
  const nextRevealedInjury = (excluded?: DemoMatchEvent | null) => done ? null : recoverRevealedInjury(
    eventsShown, matchEventsToDemo(session.getEvents()), session.getInjuriesAwaitingDecision(mySide), mySide, excluded,
  );
  const closeDecision = () => {
    const next = nextRevealedInjury(decision);
    setActiveMoment(null); setMomentFocused(false);
    setInjuryError(null); setDecision(next); setPaused(pauseAfterDecision(showTeamTalk || !!next));
  };
  const togglePlayback = () => {
    if (document.hidden || decision || showTeamTalk || showSubPicker || showTacticPicker || activeTab === 'subs') return;
    mustExplicitlyResume.current = !paused;
    setPaused((value) => !value);
  };
  const resolveTeamTalk = (choice: TeamTalkChoice) => {
    if (!session.applyTeamTalk(mySide, choice)) return;
    const text = choice === 'fight' ? 'Devre arası: hırslı konuşma seçildi; baskı ve son bölge etkinliği yükseldi.' : choice === 'calm' ? 'Devre arası: sakin konuşma seçildi; pas ve oyun kurma desteği yükseldi.' : 'Devre arası: menajer sessiz kaldı.';
    const next = decision ?? nextRevealedInjury();
    setEventsShown((ev) => [...ev, { minute: 45, side: mySide, kind: 'info', text }]);
    setShowTeamTalk(false); setDecision(next); setPaused(pauseAfterDecision(!!next)); setTick((v) => v + 1);
  };
  const waitForInjuryReturn = () => {
    if (!decision?.playerId) return;
    if (!session.waitForInjuredPlayer(decision.playerId)) {
      const awaiting = session.getInjuriesAwaitingDecision(mySide).includes(decision.playerId);
      setInjuryError(awaiting
        ? { message: 'Tedavi kararı alınamadı. Yeniden dene veya oyuncu değişikliği seç.', canDismiss: false }
        : { message: 'Bu oyuncu için bekleyen bir tedavi kararı bulunamadı. Bildirimi komut vermeden kapatabilirsin.', canDismiss: true });
      return;
    }
    const next = nextRevealedInjury();
    setActiveMoment(null); setMomentFocused(false);
    setEventsShown((ev) => [...ev, { minute: session.getMinute(), side: decision.side, kind: 'info', playerId: decision.playerId, text: 'Tedavi kararı: iki maç dakikası 10 kişi beklenecek.' }]);
    setInjuryError(null); setDecision(next); setPaused(pauseAfterDecision(showTeamTalk || !!next)); setTick((v) => v + 1);
  };
  const tiredAny = !done && clockMinute >= 60 && session.getSlots(mySide).some((s) => s.slotGroup !== 'GK' && s.liveFitness < 62);
  const pendingSubs = session.getPendingSubstitutions(mySide);
  const availableSubs = Math.max(0, session.subsLeft(mySide) - pendingSubs.length);
  const riskIds = new Set(session.getSimulationInput().riskIds ?? []);
  const ruleset = session.getSimulationInput().ruleset;
  const canSubstitute = session.canOfferSubstitution(mySide);
  const historicalSubNotice = !done && !canSubstitute && session.canQueueSub(mySide)
    ? 'Eski maç kuralları korunuyor; bu anda değişiklik güvenle uygulanamayacağı için onay kapalı.' : undefined;
  const suggestionsEnabled = g.career.settings.suggestions !== false;
  const subSuggestion = suggestionsEnabled && (activeTab === 'subs' || showSubPicker) && canSubstitute ? session.getSubstitutionSuggestion(mySide) : null;
  const Controls = (
    <div className="flex flex-col gap-1.5">
      {tiredAny && canSubstitute && <button onClick={() => { pausedBeforePicker.current = paused; setPaused(true); setShowSubPicker(true); }} className="w-full min-h-[44px] bg-[#523f1e] border border-[#d3a64b] text-[#f7d782] rounded-xl px-3 text-[11.5px] font-bold text-left">⚠ Kondisyon düşük (dk {clockMinute}) — değişikliği değerlendir</button>}
      <div className="grid grid-cols-2 gap-1.5">
        <Btn variant="secondary" className="!min-h-[44px] !px-2 !text-[11px]" onClick={() => { pausedBeforePicker.current = paused; setPaused(true); setShowSubPicker(true); }} disabled={!canSubstitute} aria-label="Oyuncu değişikliği">⇄ Değişiklik · {availableSubs} hak</Btn>
        <Btn variant="secondary" className="!min-h-[44px] !px-2 !text-[11px]" onClick={() => { pausedBeforePicker.current = paused; setPaused(true); setShowTacticPicker(true); }} disabled={done}>Plan değiştir</Btn>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => triggerShout('pump')} disabled={done || managerSuspendedAtStart || touchline.pumpCooldown > 0} className="min-h-[44px] rounded-xl border border-[#9e6b2b] bg-[#463519] text-[#ffe09b] text-[10px] font-bold disabled:opacity-45" aria-label="Yüksek pres talimatı">⚡ {touchline.pumpActive ? `Yüksek pres ${touchline.pumpRemaining}′` : 'Yüklenin'}{touchline.pumpCooldown > 0 ? ` · ${touchline.pumpCooldown}′` : ' · 15′'}</button>
        <button onClick={() => triggerShout('cool')} disabled={done || managerSuspendedAtStart || touchline.coolCooldown > 0} className="min-h-[44px] rounded-xl border border-[#4a7083] bg-[#203d49] text-[#c5eaff] text-[10px] font-bold disabled:opacity-45" aria-label="Tempoyu düşür talimatı">◌ {touchline.coolActive ? `Kontrollü oyun ${touchline.coolRemaining}′` : 'Tempoyu düşür'}{touchline.coolCooldown > 0 ? ` · ${touchline.coolCooldown}′` : ' · 15′'}</button>
        <button onClick={triggerProtest} disabled={done || managerSuspendedAtStart || !touchline.protestAvailable} className="min-h-[44px] rounded-xl border border-[#815b42] bg-[#392a22] text-[#ffceb0] text-[10px] font-bold disabled:opacity-45" aria-label="Aleyhte hakem kararına itiraz">🗣 {managerSuspendedAtStart ? 'Menajer cezalı' : touchline.protestCooldown ? `İtiraz · ${touchline.protestCooldown}′` : touchline.protestAvailable ? 'İtiraz et' : 'Karar bekleniyor'}</button>
        <button onClick={triggerCrowd} disabled={done || mySide !== 'home' || crowdShoutUsed} className="min-h-[44px] rounded-xl border border-[#586d8a] bg-[#233449] text-[#d5e7ff] text-[10px] font-bold disabled:opacity-45" aria-label="Tribünü ateşle">🔥 {mySide !== 'home' ? 'Ev sahibi komutu' : crowdShoutUsed ? 'Tribün ateşlendi' : 'Tribünü ateşle'}</button>
      </div>
      <div className="grid grid-cols-4 gap-1" aria-label="Hızlı zihniyet seçimi">
        {([['protect', 'Skoru koru'], ['balanced', 'Dengeli'], ['attack', 'Hücum'], ['allin', 'Tam hücum']] as const).map(([key, label]) => <button key={key} onClick={() => quickMentality(key)} disabled={done || managerSuspendedAtStart} className="min-h-[44px] rounded-lg border border-line bg-surface text-primary text-[10px] font-bold disabled:opacity-45">{label}</button>)}
      </div>
      <button type="button" role="switch" aria-checked={hapticsSupported && hapticsEnabled} aria-label="Maç haptikleri" disabled={!hapticsSupported} onClick={() => setHapticsEnabled((enabled) => { const next = !enabled; try { localStorage.setItem('m26_match_haptics', next ? 'on' : 'off'); } catch { /* storage optional */ } return next; })} className="min-h-[44px] rounded-xl border border-line bg-surface px-3 text-left text-[10px] text-primary disabled:opacity-70">📳 Haptikler {hapticsSupported ? (hapticsEnabled ? 'Açık' : 'Kapalı') : 'bu tarayıcıda desteklenmiyor'}{hapticsSupported && reducedMotion ? ' · Azaltılmış hareket ayarı titreşimi engelliyor' : ''}</button>
      {projectedDiscipline.managerYellowCards > 0 && <div className="text-[10px] text-warn px-1">Menajer kartı: 🟨 {projectedDiscipline.managerYellowCards}/2 — ikinci sarı sonraki maç tribünü demek.</div>}
      {managerSuspendedAtStart && <div className="text-[10px] text-warn px-1">Menajer tribünde: kenar komutları devre dışı.</div>}
    </div>
  );

  const shotLog = session.getShotsLog();
  const observations = activeTab === 'analysis' ? buildLiveObservations({
    events: session.getCoreEvents(), side: mySide, second: session.getElapsedSeconds(),
    slots: session.getSlots(mySide), opponentSlots: session.getSlots(mySide === 'home' ? 'away' : 'home'),
    tactic: session.getTactic(mySide), pumpActive: session.getTouchlineState(mySide).pumpActive, suggestionsEnabled,
  }) : [];
  const leagueId = fixture.league ?? g.myLeague;
  const baseTable: TableRow[] = g.table?.[leagueId] ?? [];
  const oldPosition = new Map(baseTable.map((row, index) => [row.clubId, index + 1]));
  const projectedTable = baseTable.map((row) => ({ ...row }));
  if (fixture.comp === 'lig' && !fixture.played) {
    const homeRow = projectedTable.find((row) => row.clubId === fixture.homeId);
    const awayRow = projectedTable.find((row) => row.clubId === fixture.awayId);
    if (homeRow && awayRow) {
      homeRow.p++; homeRow.gf += gh; homeRow.ga += ga;
      awayRow.p++; awayRow.gf += ga; awayRow.ga += gh;
      if (gh > ga) { homeRow.w++; homeRow.pts += 3; awayRow.l++; }
      else if (gh < ga) { awayRow.w++; awayRow.pts += 3; homeRow.l++; }
      else { homeRow.d++; homeRow.pts++; awayRow.d++; awayRow.pts++; }
    }
  }
  projectedTable.sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  const wideH = liveStats.wideAttH, wideA = liveStats.wideAttA;
  const centralH = liveStats.centralAttH, centralA = liveStats.centralAttA;
  const shotChannels = (side: 'home' | 'away') => {
    const own = shotLog.filter((shot) => shot.side === side);
    const count = { left: 0, center: 0, right: 0 };
    for (const shot of own) { if (shot.zone.startsWith('L-')) count.left++; else if (shot.zone.startsWith('R-')) count.right++; else count.center++; }
    const total = own.length || 1;
    return { ...count, leftPct: Math.round(count.left / total * 100), centerPct: Math.round(count.center / total * 100), rightPct: Math.round(count.right / total * 100), total: own.length };
  };
  const blockingMatch = !!decision || showTeamTalk || showSubPicker || showTacticPicker;
  const decisionMoment = decision && activeCue && matchesDecision(activeCue.raw) && activeMoment?.key === `cue-${activeCue.sequence}`
    && (activeMoment.value.kind === 'var' || activeMoment.value.kind === 'card' || activeMoment.value.kind === 'injury') ? activeMoment : null;
  const closeConsole = () => {
    if (activeTab === 'subs' && !blockingMatch) setPaused(pausedBeforePanel.current || mustExplicitlyResume.current);
    setActiveTab('pitch');
  };
  const openConsole = (tab: ConsoleTab) => {
    if (activeTab === 'subs' && tab !== 'subs' && !blockingMatch) setPaused(pausedBeforePanel.current || mustExplicitlyResume.current);
    if (tab === 'subs' && activeTab !== 'subs') { pausedBeforePanel.current = paused; setPaused(true); }
    if (tab === 'pitch') setPitchView('pitch');
    setActiveTab(tab);
  };
  // A restored nested picker may sit above the substitution desk or half-time.
  // Closing it must not let play advance behind another still-open decision.
  const restorePickerPause = () => setPaused(activeTab === 'subs' || showTeamTalk || !!decision || pausedBeforePicker.current || mustExplicitlyResume.current);
  const subRejected = 'Değişiklik alınamadı: hak, durak veya oyuncu uygunluğunu kontrol et.';
  const confirmLiveSub = (outId: string, inId: string): string | null => {
    if (!session.canOfferSubstitution(mySide) || !session.queueSub(mySide, outId, inId)) return subRejected;
    setEventsShown((ev) => [...ev, { minute: session.getMinute(), side: mySide, kind: 'sub', text: 'Değişiklik sıraya alındı; motor uygun ilk durakta uygulayacak.' }]);
    // Closing the desk restores the state from before it was opened.
    closeConsole(); setTick((v) => v + 1);
    return null;
  };
  const confirmPickerSub = (outId: string, inId: string): string | null => {
    if (!session.canOfferSubstitution(mySide) || !session.queueSub(mySide, outId, inId)) return subRejected;
    setShowSubPicker(false);
    setTick((v) => v + 1);
    if (decision?.kind === 'injury') {
      if (outId === decision.playerId) {
        // Only replacing this injured player resolves this particular decision.
        // Older saves can contain another already-revealed, untreated injury.
        const next = nextRevealedInjury();
        setActiveMoment(null); setMomentFocused(false);
        setInjuryError(null); setDecision(next);
        setPaused(!!next || activeTab === 'subs' || showTeamTalk || pausedBeforePicker.current || mustExplicitlyResume.current);
      } else {
        // A different exchange is valid, but does not treat the injury.
        setPaused(true);
      }
    } else restorePickerPause();
    return null;
  };

  const ownSlots = session.getSlots(mySide).filter((slot) => !slot.sentOff && !slot.injured);
  const ownFitness = ownSlots.length ? Math.round(ownSlots.reduce((total, slot) => total + slot.liveFitness, 0) / ownSlots.length) : 0;
  const currentPlan = session.getTactic(mySide);

  return (
    <div className="live-match" data-testid="matchday-live" data-engine-step={session.getStepCount()} data-broadcast-pending={pendingCount} data-broadcast-terminal={terminalPending ? 'true' : 'false'}>
      {/* Broadcast-style score and playback remain visible throughout the match. */}
      <header className="live-score" aria-label="Sabit maç skorbordu">
        <div className="live-score__identity">
          <button type="button" className="live-score__exit" aria-label="Maçtan ayrıl" onClick={() => {
            if (window.confirm('Maçın son güvenli noktasına daha sonra dönebilirsin. Kaydedilemeyen son değişiklikler kaybolabilir. Maç ekranından ayrılmak istiyor musun?')) onExit();
          }}><span aria-hidden="true">←</span><span>Çıkış</span></button>
          <div className="live-score__brand"><strong>HM<span>26</span></strong><small>MAÇ GÜNÜ <i>/</i> CANLI</small></div>
        </div>
        <div className="live-score__fixture">
          <div className="live-score__club live-score__club--home"><Crest club={home} size={32} /><span data-score-club="home"><b>{home.short}</b><small>{home.name}</small></span></div>
          <div className="live-score__numbers num" aria-label={`Skor ${gh} - ${ga}`} aria-describedby="live-score-explanation">{gh}<span>:</span>{ga}</div>
          <span id="live-score-explanation" className="sr-only">Skor, kayıtlı gol sahada sunulduğunda güncellenir. Saat ve diğer istatistikler motorun tamamladığı son adımı gösterir.</span>
          <div className="live-score__club live-score__club--away"><span data-score-club="away"><b>{away.short}</b><small>{away.name}</small></span><Crest club={away} size={32} /></div>
          <div className="live-score__clock" role="timer" aria-label={`Maç dakikası ${clockMinute}, saniye ${clockSecond}`} aria-describedby="live-score-explanation">
            <strong className="num">{done ? 'MS' : `${clockMinute}:${String(clockSecond).padStart(2, '0')}`}</strong>
            <small>{done ? 'MAÇ SONU' : clockMinute < 45 ? '1. YARI' : clockMinute === 45 ? 'DEVRE' : clockMinute < 90 ? '2. YARI' : 'UZATMA'}</small>
          </div>
        </div>
        <div className="live-score__playback">
          <span className="live-score__live"><i />{done ? terminalPending ? 'SON OLAYLAR' : 'SON DÜDÜK' : paused ? 'DURAKLATILDI' : 'CANLI'}</span>
          {(!done || terminalPending) && <div className="live-score__speeds" role="group" aria-label="Maç oynatma hızı">
            {(['x1', 'x2', 'x4'] as const).map((v) => <button type="button" key={v} onClick={() => setSpeed(v)} aria-pressed={speed === v} aria-label={`${v.slice(1)} kat hız`} className={speed === v ? 'is-active' : ''}>{v.slice(1)}×</button>)}
            <button type="button" onClick={togglePlayback} aria-label={paused ? 'Maça devam et' : 'Maçı duraklat'} className="live-score__pause">{paused ? '▶' : 'Ⅱ'}</button>
          </div>}
        </div>
      </header>
      {checkpointNotice}
      {initialBroadcast.status === 'ambiguous' && <div role="status" className="px-3 py-1 text-[10px] text-secondary">Yeniden açılan son adımın yayın sırası kesinleştirilemedi; motorun tüm olayları maç sonu raporunda korunur.</div>}
      <div className="live-match__metrics" aria-label="Canlı maç istatistikleri">
        {([['xG', liveStats.xgH.toFixed(2), liveStats.xgA.toFixed(2)], ['ŞUT', liveStats.shotsH, liveStats.shotsA], ['İSABET', liveStats.onH, liveStats.onA], ['KORNER', liveStats.cornersH, liveStats.cornersA]] as const).map(([label, hVal, aVal]) => <div key={label}><span>{label}</span><strong className="num">{hVal} <i>—</i> {aVal}</strong></div>)}
      </div>
      {loopError !== null && (
        <div role="alert" className="px-3 py-2.5 bg-[#3a1d1d] border-b border-[#ef6b6b]/60 shrink-0">
          <p className="text-[#ffd9d9] text-[11px] font-bold mb-2">Maç akışı beklenmedik bir sorun nedeniyle durdu. Maç kaybolmadan buradan bitirebilirsin.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setLoopError(null); mustExplicitlyResume.current = false; setPaused(false); setTick((p) => p + 1); }} className="min-h-touch rounded-lg bg-[#2c3d33] text-[#e8f0e9] text-[11px] font-bold">Tekrar Dene</button>
            <button type="button" onClick={recoverMatch} className="min-h-touch rounded-lg bg-[#b78b3d] text-[#14100a] text-[11px] font-black">Maçı Güvenli Bitir</button>
          </div>
        </div>
      )}
      {lastGoal && <div role="status" aria-live="polite" className="live-match__goal">
        <b>⚽ GOL · {lastGoal.minute}′</b><span>{scorerName ?? lastGoal.text}{assisterName ? ` · Asist: ${assisterName}` : ''}</span>
      </div>}
      {!done && tiredAny && canSubstitute && <button type="button" className="live-match__fitness-alert" onClick={() => openConsole('subs')}>⚠ Kondisyon düşüyor <span>· Değişikliği değerlendir ↗</span></button>}

      <main className="live-workspace">
        <aside className="live-side live-side--left" aria-label="Maç bilgileri">
          <span className="live-side__eyebrow">MAÇ MERKEZİ <i>/</i> {COMP_LABEL[fixture.comp]}</span>
          <h1>Oyun<br /><em>sahada.</em></h1>
          <p>Saha, skor ve kararların tek bir yerde. Detaylara ihtiyaç duyduğunda maç masasını aç.</p>
          <div className="live-side__divider" />
          <span className="live-side__label">KARŞILAŞMA</span>
          <div className="live-side__team"><i style={{ background: pitchColors.home.fill, borderColor: pitchColors.home.outline }} /><span><b>{home.name}</b><small>EV SAHİBİ</small></span></div>
          <div className="live-side__team"><i style={{ background: pitchColors.away.fill, borderColor: pitchColors.away.outline }} /><span><b>{away.name}</b><small>{pitchColors.alternateAway ? 'DEPLASMAN · ALTERNATİF FORMA' : 'DEPLASMAN'}</small></span></div>
          <div className="live-side__stadium"><span>STADYUM</span><b>{home.stadium}</b></div>
        </aside>
        <section id="match-panel-pitch" role="tabpanel" aria-label="Canlı Saha" className="live-stage">
          <div className="live-stage__bar">
            <div className="live-momentum" aria-label="Son beş dakika momentum">
              <div><span>SON 5 DK <b> / </b> BASKI</span><strong className="num">{home.short} %{momentum} <i>·</i> {away.short} %{100 - momentum}</strong></div>
              <div className="live-momentum__track"><i style={{ width: `${momentum}%`, background: pitchColors.home.fill }} /><i style={{ width: `${100 - momentum}%`, background: pitchColors.away.fill }} /></div>
            </div>
            <div className="live-stage__tools">
              <button type="button" onClick={() => setHeatEnabled((value) => !value)} aria-label={heatEnabled ? 'Isı Haritası Açık' : 'Isı Haritası'} aria-pressed={heatEnabled} className={heatEnabled ? 'is-active' : ''}>◉ <span>Isı</span></button>
              <button type="button" onClick={() => setPitchView('atmosphere')} aria-label="Kulübe & Tribün" aria-pressed={pitchView === 'atmosphere'}>♧ <span>Tribün</span>{reaction && <i aria-label="Yeni tepki">●</i>}</button>
              <button ref={momentToggleRef} type="button" data-testid="moment-toggle" aria-label={momentsEnabled ? 'Maç sahnelerini kapat' : 'Maç sahnelerini aç'} aria-pressed={momentsEnabled}
                title={momentsEnabled ? 'Maç sahnelerini kapat' : 'Maç sahnelerini aç'} className={momentsEnabled ? 'is-active' : ''}
                onClick={() => {
                  const next = !momentsEnabled;
                  setMomentsEnabled(next);
                  try { localStorage.setItem('m26_match_moments', next ? 'on' : 'off'); } catch { /* optional preference */ }
                  if (!next) { setActiveMoment(null); setMomentFocused(false); }
                }}>✦ <span>Sahne</span></button>
            </div>
          </div>
          <div className="live-pitch-space">{Pitch}</div>
          {activeMoment && momentsEnabled && !blockingMatch && <div className="live-moment-layer">
            <LiveMoment moment={activeMoment.value} sceneKey={activeMoment.key} home={home} away={away} paused={visualPaused} reducedMotion={reducedMotion}
              onFocusChange={setMomentFocused} onSkip={(keyboard) => { setActiveMoment(null); setMomentFocused(false); if (keyboard) momentToggleRef.current?.focus(); }} />
          </div>}
          <div className="live-stage__event" aria-label="Son maç gelişmesi" data-broadcast-sequence={activeCue?.sequence ?? 0} data-broadcast-kind={currentEvent?.kind ?? ''}>
            <div><span>CANLI ANLATIM</span><b className="num">{currentEvent ? `${currentEvent.minute}′` : '—'}</b></div>
            <div className="live-stage__copy" role="region" aria-label="Canlı anlatım ve oyuncu tepkisi" aria-live="polite" aria-atomic="true" tabIndex={0}>
              <p>{currentEvent?.text ?? 'İlk maç gelişmesi bekleniyor.'}</p>
              {touchlineLine && <p className="live-stage__reaction" data-testid="live-touchline-line" aria-label={`Oyuncu tepkisi, canlandırma: ${touchlineLine}`}>Oyuncu · canlandırma: “{touchlineLine}”</p>}
            </div>
            <button type="button" onClick={() => openConsole('feed')} aria-label="Maç günlüğünü aç">↗</button>
          </div>
        </section>
        <aside className="live-side live-side--right" aria-label="Teknik alan özeti">
          <span className="live-side__eyebrow">TEKNİK ALAN <i>/</i> CANLI</span>
          <div className="live-side__plan"><span>SAHADAKİ PLAN</span><strong>{currentPlan?.name ?? '—'}</strong><b className="num">{currentPlan?.formation ?? '—'}</b></div>
          <div className="live-side__facts"><div><span>KULLANILABİLİR DEĞİŞİKLİK{pendingSubs.length ? ` · ${pendingSubs.length} SIRADA` : ''}</span><b className="num">{availableSubs} <small>/ 5</small></b></div><div><span>ORT. KONDİSYON</span><b className="num">%{ownFitness}</b></div></div>
          {tiredAny && <p className="live-side__warning">Kondisyon düşüyor. Oyuncu değişikliğini değerlendirebilirsin.</p>}
          <button type="button" className="live-side__action" disabled={!canSubstitute} onClick={() => openConsole('subs')}>Değişiklik yap <span>↗</span></button>
          <button type="button" className="live-side__action live-side__action--quiet" disabled={done} onClick={() => setShowTouchline(true)}>Kenardan talimat ver <span>↗</span></button>
          <p className="live-side__note">Maç ilerlemesi güvenli noktalarda kaydedilir. Son düdükten sonra ne zaman devam edeceğine sen karar verirsin.</p>
        </aside>
      </main>

      <MatchDrawer open={activeTab !== 'pitch'} onClose={closeConsole} title={LIVE_CONSOLE_TABS.find((tab) => tab.id === activeTab)?.label ?? 'Maç masası'} fill>
        <div className="live-drawer-body">
          <div className="live-drawer-tabs" role="group" aria-label="Maç masası bölümleri">
            {LIVE_CONSOLE_TABS.filter((tab) => tab.id !== 'pitch').map((tab) => <button type="button" key={tab.id} aria-pressed={activeTab === tab.id} onClick={() => openConsole(tab.id)}>{tab.short}</button>)}
          </div>
          <section id={`match-panel-${activeTab}`} role="tabpanel" aria-label={LIVE_CONSOLE_TABS.find((tab) => tab.id === activeTab)?.label} className="live-drawer-panel no-scrollbar">

          {activeTab === 'ratings' && <div className="p-3 space-y-3">
            <div className="flex items-end justify-between gap-2"><div><h2 className="text-primary font-black text-sm">Canlı Reytingler & Karne</h2><p className="text-muted text-[10px]">Sahadaki 22 oyuncu · O maç notu · kondisyon canlıdır</p></div><span className="text-[9px] text-muted">Şut · gol · asist · kart</span></div>
            {(['home', 'away'] as const).map((side) => {
              const club = side === 'home' ? home : away;
              const slots = session.getSlots(side);
              const keeper = resolveKeeper(slots, session.getSimulationInput().ruleset);
              const temporaryKeeper = keeper && keeper.slotGroup !== 'GK' && isActiveOnPitch(keeper) ? keeper.player.id : null;
              return <section key={side} data-live-side={side} aria-label={`${club.name} oyuncu karnesi`} className="rounded-xl border border-line bg-surface overflow-hidden">
                <h3 className="px-2.5 py-2 text-[11px] text-primary font-black border-b border-line flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full border border-line shrink-0" style={{ background: club.color1 }} aria-hidden="true" />{club.short} · {club.name}</h3>
                <div className="divide-y divide-line/60">
                  {slots.map((slot: any) => {
                    const row = liveStats.playerRows?.[slot.player.id];
                    const rating = playerRating(slot);
                    return <div key={slot.player.id} data-live-player-id={slot.player.id} className={`grid grid-cols-[minmax(0,1fr)_42px_72px] gap-2 items-center px-2.5 py-2 min-h-[48px] ${slot.sentOff ? 'opacity-50' : ''}`}>
                      <div className="min-w-0"><div className="text-[11px] font-bold text-primary truncate">{slot.player.name} <span className="text-muted font-normal">{slot.slotGroup}{slot.player.id === temporaryKeeper ? ' · Geçici kaleci' : ''}{slot.sentOff ? ' · Kırmızı kart' : slot.injured ? ' · Tedavi kenarında' : ''}</span></div><div className="text-[9px] text-muted">Şut {row?.shots ?? 0} · Gol {row?.g ?? 0} · Asist {row?.a ?? 0}{slot.yellows ? ' · 🟨' : ''}{row?.red ? ' · 🟥' : ''}</div></div>
                      <b className={`num text-center text-[13px] ${rating >= 7 ? 'text-amber' : rating < 5.8 ? 'text-danger' : 'text-primary'}`} aria-label={`Reyting ${rating.toFixed(1)}`}>{rating.toFixed(1)}</b>
                      <div><div className="flex justify-between text-[8px] text-muted"><span>Kond.</span><b className="num text-primary">{Math.round(slot.liveFitness)}%</b></div><div className="h-1.5 rounded-full bg-[#26342b] overflow-hidden"><div className={`h-full ${slot.liveFitness < 50 ? 'bg-[#d87b58]' : 'bg-[#6eab75]'}`} style={{ width: `${Math.max(0, Math.min(100, slot.liveFitness))}%` }} /></div></div>
                    </div>;
                  })}
                </div>
              </section>;
            })}
          </div>}

          {activeTab === 'subs' && <div className="p-3">
            <div className="mb-2"><h2 className="text-primary font-black text-sm">Oyuncu Değişikliği</h2><p className="text-muted text-[10px]">Motor onaylanan değişiklikleri uygun ilk durakta uygular.</p></div>
            <SubPickerFlow slots={session.getSlots(mySide)} bench={session.getBench(mySide)} subsLeft={availableSubs} windowsLeft={session.windowsLeft(mySide)} pending={pendingSubs} riskIds={riskIds} ruleset={ruleset} canSubstitute={canSubstitute} unavailableNotice={historicalSubNotice} suggestionsEnabled={suggestionsEnabled} suggestion={subSuggestion} playerRows={liveStats.playerRows} onConfirm={confirmLiveSub} onCancel={closeConsole} />
          </div>}

          {activeTab === 'analysis' && <div className="p-3 space-y-3">
            <div><h2 className="text-primary font-black text-sm">Analiz & Şut Haritası</h2><p className="text-muted text-[10px]">Her nokta motorun gerçek şut günlüğünden çizilir; yönler saha koordinatında normalize edilir.</p></div>
            <section className="rounded-xl border border-line bg-surface p-3" aria-label="Canlı maç gözlemleri" data-testid="live-match-observations">
              <h3 className="text-[11px] text-primary font-bold mb-1">Canlı maç gözlemleri</h3>
              <ul className="space-y-1 text-[11px] text-secondary">{observations.map((item) => <li key={item.key}>{item.text}</li>)}</ul>
              <p className="mt-2 text-[9px] text-muted">Tamamlanan son motor adımına dayanır; yayın akışından kısa süre önce görünebilir. Kısa dönem verisi neden-sonuç kanıtı değildir.</p>
            </section>
            <div className="live-heat-filter"><div><strong>Isı haritası</strong><small>Top konumunun kayıtlı örnekleri</small></div><button type="button" aria-pressed={heatEnabled} onClick={() => setHeatEnabled((value) => !value)}>{heatEnabled ? 'Açık' : 'Kapalı'}</button><label>Takım<select value={heatTeam} onChange={(event) => setHeatTeam(event.target.value as 'all' | 'home' | 'away')} aria-label="Isı haritası takım filtresi"><option value="all">İkisi</option><option value="home">{home.short}</option><option value="away">{away.short}</option></select></label></div>
            <XgTimeline shots={shotLog} homeColor={home.color1} awayColor={away.color1} homeShort={home.short} awayShort={away.short} />
            <LiveShotMap shots={shotLog} />
            <div className="rounded-xl border border-line bg-surface p-3">
              <h3 className="text-[11px] text-primary font-bold mb-2">Şut kanalı · sol / merkez / sağ</h3>
              {(['home', 'away'] as const).map((side) => {
                const club = side === 'home' ? home : away;
                const c = shotChannels(side);
                return <div key={side} className="mb-2 last:mb-0">
                  <div className="flex justify-between text-[9px] text-secondary"><span>{club.short}</span><span>Sol {c.leftPct}% · Merkez {c.centerPct}% · Sağ {c.rightPct}% <span className="text-muted">({c.total} şut)</span></span></div>
                  <div className="h-2 rounded-full overflow-hidden bg-[#26342b] flex mt-1"><div className="bg-[#6c9f72]" style={{ width: `${c.leftPct}%` }} /><div className="bg-[#d6b463]" style={{ width: `${c.centerPct}%` }} /><div className="bg-[#789fc1]" style={{ width: `${c.rightPct}%` }} /></div>
                </div>;
              })}
            </div>
            <div className="rounded-xl border border-line bg-surface p-3">
              <h3 className="text-[11px] text-primary font-bold mb-2">Kanat / merkez atakları · motor sayacı</h3>
              {(['home', 'away'] as const).map((side) => {
                const club = side === 'home' ? home : away;
                const wide = side === 'home' ? wideH : wideA;
                const center = side === 'home' ? centralH : centralA;
                const total = wide + center;
                const wingPct = total ? Math.round(wide / total * 100) : 0;
                return <div key={side} className="mb-2 last:mb-0">
                  <div className="flex justify-between text-[9px] text-secondary"><span>{club.short}</span><span>Kanat {wingPct}% · Merkez {100 - wingPct}% <span className="text-muted">({total} hücum)</span></span></div>
                  <div className="h-2 rounded-full overflow-hidden bg-[#26342b] flex mt-1"><div style={{ width: `${wingPct}%`, background: club.color1 }} /><div style={{ width: `${100 - wingPct}%`, background: club.color2 }} /></div>
                </div>;
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-surface border border-line p-2"><div className="text-[9px] text-muted">İsabetli şut</div><b className="num text-primary">{liveStats.onH} – {liveStats.onA}</b></div>
              <div className="rounded-lg bg-surface border border-line p-2"><div className="text-[9px] text-muted">Beklenen gol</div><b className="num text-primary">{liveStats.xgH.toFixed(2)} – {liveStats.xgA.toFixed(2)}</b></div>
            </div>
          </div>}

          {activeTab === 'table' && <div className="p-3">
            <div className="flex flex-wrap justify-between items-start gap-2 mb-2"><div className="flex-1 min-w-[180px]"><h2 className="text-primary font-black text-sm">Canlı Puan Durumu</h2><p className="text-muted text-[10px]">{fixture.comp === 'lig' ? 'Mevcut skor tabloya geçici olarak uygulanır.' : 'Bu karşılaşma lig puanlarını değiştirmez; güncel lig tablosu gösterilir.'}</p></div><Badge kind="info" className="shrink-0">KAYDEDİLMEDİ</Badge></div>
            <div className="rounded-xl border border-line overflow-hidden bg-surface">
              {projectedTable.map((row, index) => {
                const old = oldPosition.get(row.clubId) ?? index + 1;
                const movement = old - (index + 1);
                const club = clubById(row.clubId);
                const isMatchClub = row.clubId === fixture.homeId || row.clubId === fixture.awayId;
                return <div key={row.clubId} data-club-id={row.clubId} data-match-club={isMatchClub ? 'true' : undefined} className={`grid grid-cols-[28px_minmax(0,1fr)_30px_30px_30px_32px_38px] gap-1 items-center px-2 py-2 border-b border-line/50 text-[10px] ${isMatchClub ? 'bg-amber/10 font-bold' : ''}`}>
                  <b className="num text-muted">{index + 1}</b><span className="truncate text-primary">{club.short} <span className="text-muted font-normal">{club.name}</span></span><span className="num text-center text-muted">{row.p}</span><span className="num text-center text-muted">{row.gf}:{row.ga}</span><span className="num text-center text-muted">{row.w}-{row.d}-{row.l}</span><b className="num text-center text-primary">{row.pts}</b><span className={`text-right text-[9px] ${movement > 0 ? 'text-ok' : movement < 0 ? 'text-danger' : 'text-muted'}`}>{movement > 0 ? `▲${movement}` : movement < 0 ? `▼${Math.abs(movement)}` : '—'}</span>
                </div>;
              })}
            </div>
            <p className="mt-2 text-[9px] text-muted">Sıra değişimi yalnızca bu ekranda hesaplanır. Maç tamamlanıp sonuç onaylanmadan kariyer tablosuna yazılmaz.</p>
          </div>}

          {activeTab === 'feed' && <div className="h-full min-h-0 p-3"><div className="h-full rounded-xl border border-line bg-surface p-2">{Feed}</div></div>}
        </section>
        </div>
      </MatchDrawer>

      <MatchDrawer open={activeTab === 'pitch' && pitchView === 'atmosphere'} onClose={() => setPitchView('pitch')} title="Kulübe & Tribün">
        <div className="live-atmosphere-desk">
          <p>Kulübe ve tribünün tepkileri maçtaki gerçek gelişmelere dayanır.</p>
          <LiveAtmosphere club={g.myClub} manager={g.career.manager} bench={session.getBench(mySide)} managerSuspended={managerSuspendedAtStart}
            reaction={reaction?.cue ?? null} recentReactions={recentReactions} reactionSequence={reaction?.sequence ?? reactionSequence.current} paused={paused} done={done} reducedMotion={reducedMotion}
            stadium={stadium} finalResult={finalMoment} />
          {!done && <Btn variant="secondary" className="w-full mt-3" onClick={togglePlayback}>{paused ? 'Atmosfer açıkken maça devam et' : 'Atmosfer açıkken maçı duraklat'}</Btn>}
          <Btn variant="secondary" className="w-full mt-2" onClick={() => setPitchView('pitch')}>Sahaya Dön</Btn>
        </div>
      </MatchDrawer>

      {done && !terminalPending && <div className="live-finish"><div><b>SON DÜDÜK</b><span>Maç tamamlandı. İncelemeye devam edebilir ya da röportaja geçebilirsin.</span></div><Btn variant="amber" onClick={() => { if (!finResult) finalizeFromSession(); setPhase('interview'); }}>Maç Sonu Röportajına Geç →</Btn></div>}
      <nav className="match-console live-console" aria-label="Maç günü araçları">
        <div className="live-console__tabs" role="tablist" aria-label="Maç konsolu sekmeleri">
          {LIVE_CONSOLE_TABS.map((tab, index) => <button type="button" key={tab.id} id={`match-tab-${tab.id}`} role="tab" aria-selected={activeTab === tab.id && (tab.id !== 'pitch' || pitchView === 'pitch')} aria-controls={activeTab === tab.id ? `match-panel-${tab.id}` : undefined} aria-haspopup={tab.id === 'pitch' ? undefined : 'dialog'} tabIndex={activeTab === tab.id ? 0 : -1} aria-label={tab.label} title={tab.label} onClick={() => openConsole(tab.id)} onKeyDown={(event) => {
            const next = event.key === 'ArrowRight' ? (index + 1) % LIVE_CONSOLE_TABS.length : event.key === 'ArrowLeft' ? (index - 1 + LIVE_CONSOLE_TABS.length) % LIVE_CONSOLE_TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? LIVE_CONSOLE_TABS.length - 1 : -1;
            if (next >= 0) { event.preventDefault(); document.getElementById(`match-tab-${LIVE_CONSOLE_TABS[next].id}`)?.focus(); }
          }} className={activeTab === tab.id && (tab.id !== 'pitch' || pitchView === 'pitch') ? 'is-active' : ''}><GameIcon id={tab.icon} className="w-5 h-5" /><span>{tab.id === 'subs' ? 'Değişim' : tab.id === 'ratings' ? 'Karne' : tab.id === 'feed' ? 'Günlük' : tab.short}</span></button>)}
        </div>
        <button type="button" onClick={() => setShowTouchline(true)} disabled={done} className="live-console__touchline" aria-label="Kenar Talimatı"><span className="w-5 h-5" aria-hidden="true"><ICONS.tactics /></span><span>Talimat</span></button>
      </nav>

      <MatchDrawer open={showTouchline} onClose={() => setShowTouchline(false)} title="Kenar Talimatı">
        <div><p className="text-secondary text-[12px] leading-relaxed mb-3">Zihniyet ve saha kenarı komutları burada. Oyun açıkken devam eder; duraklattıysan komutlar kararını değiştirmez.</p>{Controls}<Btn variant="secondary" className="w-full mt-3" onClick={() => setShowTouchline(false)}>Kapat</Btn></div>
      </MatchDrawer>
      <Sheet open={showTeamTalk} onClose={() => resolveTeamTalk('quiet')} title="Devre Arası · Soyunma Odası">
        <div className={reducedMotion ? '' : 'm26-in'}>
          <div className="rounded-xl border border-line bg-surface p-3 mb-3 text-[11px] text-secondary">{halfScore ? `İlk yarı ${halfScore.home}–${halfScore.away} bitti.` : 'İlk yarı sona erdi.'} Seçimini ikinci yarı boyunca bir kez uygularız; sessiz kalmak da geçerli bir seçim.</div>
          <div className="space-y-2">
            <button onClick={() => resolveTeamTalk('fight')} className="w-full min-h-[56px] rounded-xl border border-[#9f6b45] bg-[#422e25] px-3 py-2 text-left text-[#ffe2bd]"><b className="block text-[12px]">🔥 Hırs ver</b><span className="text-[10px] opacity-85">Baskı, geçiş ve son bölge etkinliği artar; daha riskli oyun.</span></button>
            <button onClick={() => resolveTeamTalk('calm')} className="w-full min-h-[56px] rounded-xl border border-[#557a81] bg-[#20373b] px-3 py-2 text-left text-[#d6f4f1]"><b className="block text-[12px]">🧠 Sakinleştir</b><span className="text-[10px] opacity-85">Oyun kurma ve orta saha pas akışı desteklenir.</span></button>
            <button onClick={() => resolveTeamTalk('quiet')} className="w-full min-h-[48px] rounded-xl border border-line bg-surface px-3 text-left text-primary text-[11px]">Sessiz kal — ek taktik etkisi yok</button>
          </div>
        </div>
      </Sheet>
      {/* Maç sonu: mevcut rapor ve sonuç akışı */}
      <MatchDrawer open={showTacticPicker} onClose={() => { setShowTacticPicker(false); restorePickerPause(); }} title="Plan Geçişi">
        <div className="m26-in space-y-2">
          {g.tactics.map((t) => <button key={t.id} onClick={() => { session.queueTactic(mySide, t); setShowTacticPicker(false); setShowTouchline(false); restorePickerPause(); setTick((v) => v + 1); }} className="w-full text-left rounded-xl bg-surface border border-line p-3 min-h-[48px] hover:border-amber/50 transition-colors"><div className="text-primary font-bold text-[13px]">{t.name}</div><div className="text-muted text-[11px] mt-0.5">{t.formation} · {t.plan} · Pres {t.press}</div></button>)}
          <Btn variant="secondary" className="w-full" onClick={() => { setShowTacticPicker(false); restorePickerPause(); }}>Devam Et</Btn>
        </div>
      </MatchDrawer>
      <MatchDrawer open={showSubPicker} onClose={() => { setShowSubPicker(false); restorePickerPause(); }} title="Oyuncu Değişikliği">
        <SubPickerFlow slots={session.getSlots(mySide)} bench={session.getBench(mySide)} subsLeft={availableSubs} windowsLeft={session.windowsLeft(mySide)} pending={pendingSubs} riskIds={riskIds} ruleset={ruleset} canSubstitute={canSubstitute} unavailableNotice={historicalSubNotice} suggestionsEnabled={suggestionsEnabled} suggestion={subSuggestion} playerRows={liveStats.playerRows} onConfirm={confirmPickerSub} onCancel={() => { setShowSubPicker(false); restorePickerPause(); }} />
      </MatchDrawer>
      <Sheet open={!!decision && !showSubPicker} dismissible={decision?.kind !== 'injury' || done}
        onClose={closeDecision}
        title={decision?.kind === 'injury' ? 'Sakatlık Kararı' : decision?.kind === 'var' ? 'VAR İncelemesi' : 'Karar Anı'}>
        {decision && <div className={reducedMotion ? '' : 'm26-in'}>
          {momentsEnabled && decisionMoment && <LiveMoment moment={decisionMoment.value} sceneKey={decisionMoment.key} home={home} away={away}
            paused reducedMotion={reducedMotion} embedded onFocusChange={setMomentFocused}
            onSkip={(keyboard) => { setActiveMoment(null); setMomentFocused(false); if (keyboard) decisionTextRef.current?.focus(); }} />}
          <div ref={decisionTextRef} tabIndex={-1} className={`rounded-xl p-3.5 border ${decision.kind === 'card' ? 'bg-warn/10 border-warn/40' : decision.kind === 'injury' ? 'bg-danger/10 border-danger/40' : 'bg-info/10 border-info/40'}`}>
            <div className="text-amber font-bold text-[14px]">{decision.minute}' — {displayDecision?.text ?? decision.text}</div>
            <p className="text-primary/95 text-[12px] leading-snug mt-1.5">{done ? 'Maç motoru tamamlandı; bu kayıtlı gelişmeyi inceleyip yayına devam edebilirsin.' : decision.kind === 'injury' ? 'Maç saati durdu. Devam etmek için tedaviyi beklemeyi veya sakat oyuncuyu değiştirmeyi seç. Beklersen takım iki maç dakikası 10 kişi kalır; oyuncu daha düşük kondisyonla döner.' : decision.kind === 'card' ? 'Kart ve dizilişini gözden geçir. Değişiklik hakkı IFAB sınırları içinde korunur.' : decision.kind === 'var' ? 'Motor kararı önceden vermiştir; bu inceleme sunum katmanıdır ve skoru tekrar hesaplamaz.' : 'Kritik pozisyon: oyuncu/saha düzenini gözden geçir.'}</p>
          </div>
          {decision.kind === 'injury' && !done ? <div className="grid grid-cols-1 gap-2 mt-3">
            <Btn variant="amber" disabled={!decision.playerId} onClick={waitForInjuryReturn}>⏱ Dönüşünü bekle · 2′ 10 kişi</Btn>
            <Btn variant="secondary" disabled={!canSubstitute} onClick={() => { setInjuryError(null); pausedBeforePicker.current = mustExplicitlyResume.current; setShowSubPicker(true); }}>Oyuncuyu hemen değiştir · {availableSubs} hak</Btn>
            {historicalSubNotice && <p role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-2 text-[11px] text-primary">{historicalSubNotice}</p>}
            {(injuryError || !decision.playerId) && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-2 text-[11px] text-primary">{injuryError?.message ?? 'Bu eski bildirimde oyuncu bilgisi yok; tedavi komutu verilemiyor. Bildirimi kapatıp kadroyu kontrol edebilirsin.'}</p>}
            {(injuryError?.canDismiss || !decision.playerId) && <Btn variant="secondary" onClick={closeDecision}>Bildirimi kapat · komut verme</Btn>}
          </div> : <div className={`grid ${done ? 'grid-cols-1' : 'grid-cols-2'} gap-2 mt-4`}>
            {!done && <Btn variant="secondary" onClick={() => { setActiveMoment(null); setMomentFocused(false); setDecision(nextRevealedInjury(decision)); pausedBeforePicker.current = mustExplicitlyResume.current; setShowSubPicker(true); }}>Oyuncu Değişikliği ({availableSubs}/5)</Btn>}
            <Btn variant="amber" onClick={closeDecision}>Devam Et</Btn>
          </div>}
        </div>}
      </Sheet>
    </div>
  );
};


const SubPickerFlow: React.FC<{
  slots: LineupSlot[]; bench: Player[]; subsLeft: number; windowsLeft: number;
  pending: readonly { outId: string; inId: string }[]; riskIds: ReadonlySet<string>; ruleset?: MatchRuleset;
  canSubstitute: boolean; unavailableNotice?: string; suggestionsEnabled: boolean; suggestion: SubstitutionDecision | null; playerRows: MatchStats['playerRows'];
  onConfirm: (outId: string, inId: string) => string | null; onCancel: () => void;
}> = ({ slots, bench, subsLeft, windowsLeft, pending, riskIds, ruleset, canSubstitute, unavailableNotice, suggestionsEnabled, suggestion, playerRows, onConfirm, onCancel }) => {
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reservedOut = new Set(pending.map((request) => request.outId));
  const reservedIn = new Set(pending.map((request) => request.inId));
  const rating = (s: LineupSlot) => Math.max(5, Math.min(10, (playerRows[s.player.id]?.rating ?? 6.2) - (s.liveFitness < 40 ? .45 : s.liveFitness < 55 ? .2 : 0) - (s.yellows ? .15 : 0)));
  const recOut = suggestion && slots.find((slot) => slot.player.id === suggestion.outId && !reservedOut.has(slot.player.id));
  const recIn = suggestion && bench.find((player) => player.id === suggestion.inId && !reservedIn.has(player.id));
  const reasons: Record<SubstitutionDecision['reason'], string> = { injury: 'Sakatlık', fitness: 'Kondisyon', card: 'Sarı kart', attack: 'Skor için hücum profili', defence: 'Skoru korumak için savunma profili', quality: 'Takım profili' };
  const delta = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
  const applySuggestion = () => { if (recOut && recIn) { setOutId(recOut.player.id); setInId(recIn.id); setError(null); } };
  const validSelection = !!outId && !!inId && !reservedOut.has(outId) && !reservedIn.has(inId);
  return (
    <div className="m26-in">
      <div className="text-[11px] text-muted" data-testid="sub-availability">Kullanılabilir değişiklik hakkı: <b className="text-primary">{subsLeft}</b> · Uygulanmayı bekleyen: <b className="text-primary">{pending.length}</b> · Kalan durak: <b className="text-primary">{windowsLeft}</b>{windowsLeft === 0 && canSubstitute ? ' · Bu anda değişiklik yapılabilir.' : ''}</div>
      {unavailableNotice && <p role="status" className="mt-2 rounded-lg border border-warn/40 bg-warn/10 p-2 text-[11px] text-primary">{unavailableNotice}</p>}
      {pending.length > 0 && <div role="status" className="mt-2 rounded-lg border border-info/40 bg-info/10 p-2 text-[11px] text-primary">
        <b>Sıradaki değişiklikler</b> · Henüz sahaya uygulanmadı; aynı durakta işlenecek.
        <ul className="mt-1">{pending.map(({ outId: outgoing, inId: incoming }) => <li key={`${outgoing}-${incoming}`}>{slots.find((slot) => slot.player.id === outgoing)?.player.name ?? outgoing} → {bench.find((player) => player.id === incoming)?.name ?? incoming}</li>)}</ul>
      </div>}
      {suggestionsEnabled && (suggestion && recOut && recIn ? <button type="button" data-testid="sub-ai-suggestion" data-out-player-id={recOut.player.id} data-in-player-id={recIn.id} onClick={applySuggestion} className="w-full min-h-[48px] mt-2 rounded-xl border border-[#6b7748] bg-[#27331e] text-left px-3 py-2 text-[11px] text-[#f4efcf]">
        <b>Akıllı öneriyi seç:</b> {recOut.player.name} → {recIn.name}
        <span className="block mt-1 font-normal">{reasons[suggestion.reason]} · %{Math.round(recOut.liveFitness)} → %{Math.round(substitutionEntryFitness(recIn, riskIds, ruleset))} · {recIn.group === recOut.slotGroup ? 'Doğal mevki' : 'Yan mevki'}. Tahmini takım profili: hücum {delta(suggestion.attackChange)}, savunma {delta(suggestion.defenceChange)}.</span>
        <span className="block mt-1 font-normal">Bu bir karar desteğidir; değişiklik yalnızca onayla uygulanır.</span>
      </button> : canSubstitute && <p className="mt-2 text-[11px] text-muted">Şu an belirgin bir uygun öneri yok; oyuncuları kendin seçebilirsin.</p>)}
      <div className="mt-3">
        <div className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1.5">Sahada</div>
        <div className="grid grid-cols-2 gap-1">
          {slots.filter((s) => !s.sentOff).map((s) => {
            const reserved = reservedOut.has(s.player.id);
            return <button type="button" key={s.player.id} data-sub-out-id={s.player.id} aria-pressed={outId === s.player.id} disabled={reserved}
              aria-label={`${s.player.name}, ${s.slotGroup}, maç notu ${rating(s).toFixed(1)}, kondisyon yüzde ${Math.round(s.liveFitness)}${s.injured ? ', sakat' : ''}${s.yellows ? ', sarı kartlı' : ''}${reserved ? ', değişikliği sırada' : ''}`} onClick={() => { setOutId(s.player.id); setError(null); }}
              className={`text-left rounded-lg px-2.5 py-2 min-h-[48px] text-[11px] border disabled:opacity-50 ${outId === s.player.id ? 'bg-amber/15 border-amber text-primary font-bold' : 'bg-surface border-line text-primary'}`}>
              {s.player.name.split(' ').slice(-1)[0]} <span className="text-muted text-[9.5px]">{s.slotGroup} · O{rating(s).toFixed(1)} · %{Math.round(s.liveFitness)} {s.injured ? '· Sakat' : ''} {s.yellows ? '· Sarı kart' : ''} {reserved ? '· Sırada' : ''}</span>
            </button>;
          })}
        </div>
      </div>
      <div className="mt-3">
        <div className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1.5">Yedek</div>
        <div className="grid grid-cols-2 gap-1">
          {bench.map((p) => {
            const reserved = reservedIn.has(p.id);
            const entryFitness = substitutionEntryFitness(p, riskIds, ruleset);
            const approvedInjury = p.injuredDays > 0 && riskIds.has(p.id);
            const riskLimit = approvedInjury && hasMatchFlowV8(ruleset);
            return <button type="button" key={p.id} data-sub-in-id={p.id} aria-pressed={inId === p.id} disabled={reserved}
              aria-label={`${p.name}, ${p.group}, genel puan ${p.ratings.gen}, oyuna giriş kondisyonu yüzde ${Math.round(entryFitness)}${approvedInjury ? ', sakatlık riski, iğne onaylı' : ''}${riskLimit ? ', giriş kondisyonu en fazla yüzde 50' : ''}${reserved ? ', değişikliği sırada' : ''}`} onClick={() => { setInId(p.id); setError(null); }}
              className={`text-left rounded-lg px-2.5 py-2 min-h-[48px] text-[11px] border disabled:opacity-50 ${inId === p.id ? 'bg-info/15 border-info text-primary font-bold' : 'bg-surface border-line text-primary'}`}>
              {p.name.split(' ').slice(-1)[0]} <span className="text-muted text-[9.5px]">{p.group} · O{p.ratings.gen} · %{Math.round(entryFitness)} {approvedInjury ? '· İğne onaylı' : ''} {reserved ? '· Sırada' : ''}</span>
            </button>;
          })}
        </div>
        {hasMatchFlowV8(ruleset) && bench.some((player) => player.injuredDays > 0 && riskIds.has(player.id)) && <p className="mt-1 text-[10px] text-warn">İğne onaylı sakat yedek, oyuna en fazla %50 kondisyonla girer.</p>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/10 p-2 text-[11px] text-danger">{error}</p>}
      <div className="sub-picker__actions">
        <Btn variant="secondary" onClick={onCancel}>İptal</Btn>
        <Btn variant="amber" disabled={!validSelection || !canSubstitute} onClick={() => { if (outId && inId) setError(onConfirm(outId, inId)); }}>Onayla</Btn>
      </div>
    </div>
  );
};

// Dalga 1: kümülatif xG zaman çizelgesi — saf motor şut günlüğünden, SVG/CSS (ek kütüphane yok)
const XgTimeline: React.FC<{ shots: EngineShot[]; homeColor: string; awayColor: string; homeShort: string; awayShort: string }> = ({ shots, homeColor, awayColor, homeShort, awayShort }) => {
  const points = buildXgTimeline(shots);
  const last = points[points.length - 1];
  const W = 300;
  const H = 104;
  const PAD_X = 10;
  const PAD_TOP = 12;
  const PAD_BOTTOM = 18;
  const maxMinute = Math.max(90, last.minute);
  const maxXg = Math.max(0.5, last.home, last.away);
  const x = (minute: number) => PAD_X + (minute / maxMinute) * (W - PAD_X * 2);
  const y = (v: number) => H - PAD_BOTTOM - (v / maxXg) * (H - PAD_TOP - PAD_BOTTOM);
  const line = (key: 'home' | 'away') => points.map((p) => `${x(p.minute).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const gridVals = [0, 0.5, 1].filter((v) => v <= maxXg + 0.01);
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center justify-between mb-1.5">
        <h3 className="text-[11px] text-primary font-bold">Kümülatif xG akışı</h3>
        <div className="flex items-center gap-2.5 text-[10px] font-bold">
          <span className="inline-flex items-center gap-1 text-secondary"><i className="w-2.5 h-2.5 rounded-full border border-line" style={{ background: homeColor }} aria-hidden="true" />{homeShort} {last.home.toFixed(2)}</span>
          <span className="inline-flex items-center gap-1 text-secondary"><i className="w-2.5 h-2.5 rounded-full border border-line" style={{ background: awayColor }} aria-hidden="true" />{awayShort} {last.away.toFixed(2)}</span>
        </div>
      </div>
      {points.length < 2
        ? <div className="h-[104px] flex items-center justify-center text-muted text-[10.5px]">İlk şuttan sonra çizgi belirir</div>
        : (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Kümülatif xG: ${homeShort} ${last.home.toFixed(2)}, ${awayShort} ${last.away.toFixed(2)}`}>
            {gridVals.map((v) => (
              <g key={v}>
                <line x1={PAD_X} x2={W - PAD_X} y1={y(v)} y2={y(v)} stroke="var(--c-line, #33403a)" strokeWidth="0.6" strokeDasharray="3 3" />
                <text x={W - PAD_X} y={y(v) - 2} textAnchor="end" fontSize="7" fill="var(--c-muted, #8a968d)">{v}</text>
              </g>
            ))}
            <polyline points={line('home')} fill="none" stroke={homeColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={line('away')} fill="none" stroke={awayColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.slice(1).map((p, i) => (
              <g key={i}>
                <circle cx={x(p.minute)} cy={y(p.home)} r="2.2" fill={homeColor} />
                <circle cx={x(p.minute)} cy={y(p.away)} r="2.2" fill={awayColor} />
              </g>
            ))}
            <text x={PAD_X} y={H - 4} fontSize="7.5" fill="var(--c-muted, #8a968d)">0'</text>
            <text x={W - PAD_X} y={H - 4} textAnchor="end" fontSize="7.5" fill="var(--c-muted, #8a968d)">{maxMinute}'</text>
          </svg>
        )}
    </div>
  );
};

const LiveShotMap: React.FC<{ shots: EngineShot[] }> = ({ shots }) => {
  const colorFor = (outcome: EngineShot['outcome']) => outcome === 'goal' ? '#f5cf72' : outcome === 'save' ? '#74c8f5' : outcome === 'clearance' ? '#f0e7d0' : outcome === 'woodwork' ? '#fb7185' : '#c3cbc2';
  const points = shotLogToDemo(shots);
  return <div className="rounded-xl border border-line bg-surface p-2.5">
    <div className="flex justify-between text-[9px] text-muted mb-1"><span>ŞUT KONUMU</span><span>{shots.length} şut</span></div>
    <svg viewBox="0 0 100 100" role="img" aria-label={`Canlı şut haritası, ${shots.length} şut; home üst yarıya, away alt yarıya çizilir.`} className="block w-full max-w-[360px] h-[300px] mx-auto rounded-lg bg-[#245438]">
      <rect x="4" y="3" width="92" height="94" rx="2" fill="#2a6842" stroke="#e4eadc" strokeWidth=".7" />
      <line x1="4" y1="50" x2="96" y2="50" stroke="#dce8d9" strokeWidth=".55" />
      <circle cx="50" cy="50" r="8" fill="none" stroke="#dce8d9" strokeWidth=".55" /><circle cx="50" cy="50" r=".7" fill="#e4eadc" />
      <rect x="27" y="3" width="46" height="15" fill="none" stroke="#e4eadc" strokeWidth=".55" /><rect x="37" y="3" width="26" height="6" fill="none" stroke="#e4eadc" strokeWidth=".45" />
      <rect x="27" y="82" width="46" height="15" fill="none" stroke="#e4eadc" strokeWidth=".55" /><rect x="37" y="91" width="26" height="6" fill="none" stroke="#e4eadc" strokeWidth=".45" />
      {points.map((shot, index) => (
        <g key={`${shot.minute}-${shot.side}-${index}`}><circle cx={shot.x} cy={shot.y} r={1.65 + Math.min(1.2, shot.xg)} fill={colorFor(shot.outcome)} stroke="#15241a" strokeWidth=".55"><title>{`${shot.minute}′ · ${shot.side === 'home' ? 'Ev sahibi' : 'Deplasman'} · ${shot.outcome} · xG ${shot.xg.toFixed(2)}`}</title></circle></g>
      ))}
    </svg>
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-2 text-[9px] text-secondary" aria-label="Şut haritası açıklaması">
      {([['#f5cf72', 'Gol'], ['#74c8f5', 'Kurtarış'], ['#f0e7d0', 'Çizgiden çıkarılan'], ['#fb7185', 'Direk'], ['#c3cbc2', 'Dışarı / iptal']] as const).map(([color, label]) => <span key={label} className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: color }} />{label}</span>)}
    </div>
  </div>;
};

