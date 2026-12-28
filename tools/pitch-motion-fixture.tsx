// Only served by the Vite development server for browser QA; not bundled into the PWA.
import React from 'react';
import { createRoot } from 'react-dom/client';
import Phaser from 'phaser';
import { FORMATION_SLOTS } from '../src/engine/profiles';
import { PhaserPitch, PitchScene, type PitchEvent, type PitchPresentationState, type TeamDots } from '../src/components/assets/PhaserPitch';

function team(side: 'home' | 'away', formation: '4-1-4-1' | '4-4-2'): TeamDots {
  return {
    side, formation, color1: side === 'home' ? '#d33128' : '#305dd4', color2: '#fff0d4', width: 50, defLine: 'normal', pressing: side === 'away',
    players: FORMATION_SLOTS[formation].map((group, index) => ({ id: `${side}-${index}`, name: `${side} ${index}`, kitNumber: index + 1, group, fitness: 85, rating: 6.5, yellow: 0, red: 0 })),
  };
}
const home = team('home', '4-1-4-1');
const away = team('away', '4-4-2');
const initial: PitchPresentationState = {
  home, away, runtime: { x: 20, y: 82, z: 0, owner: 'home', ownerId: 'home-8', activeIds: ['home-8'] },
  heatPoints: [], heatEnabled: false, heatTeam: 'all', paused: true, completed: false, reduceMotion: false, stepMs: 260,
};
let reactSet: React.Dispatch<React.SetStateAction<PitchPresentationState>>;
let reactSetEvent: React.Dispatch<React.SetStateAction<PitchEvent | null>>;
function ReactHarness() {
  const [state, setState] = React.useState(initial);
  const [event, setEvent] = React.useState<PitchEvent | null>(null);
  reactSet = setState; reactSetEvent = setEvent;
  return <PhaserPitch event={event} homeDots={state.home} awayDots={state.away} runtime={state.runtime} paused={state.paused}
    completed={state.completed} reduceMotion={state.reduceMotion} stepMs={state.stepMs} />;
}
const reactRoot = createRoot(document.getElementById('react-pitch')!);
const mountReact = () => reactRoot.render(<ReactHarness />);
mountReact();

type MotionFrame = { time: number; ball: { x: number; y: number }; alpha: number; carrier: string | null;
  lift: number; rotation: number; cinematic: boolean; rebasing: boolean; progress: number;
  possession: { side: 'home' | 'away'; index: number; phase: 'align' | 'flight'; fromId: string; toId: string; intent: string } | null;
  resolved: number[]; goalBadge: boolean; goalNet: boolean;
  sprites: Record<string, { x: number; y: number; focus: string }> };
let motionTrace: MotionFrame[] | null = null;
let state = structuredClone(initial);
const resolvedSequences: number[] = [];
const scene = new PitchScene((created) => {
  created.game.events.emit('pitchstate', state, true);
  created.events.on(Phaser.Scenes.Events.POST_UPDATE, () => {
    if (!motionTrace) return;
    const internal = created as any;
    const sprites: MotionFrame['sprites'] = {};
    for (const [id, sprite] of internal.spriteById) sprites[id] = { x: sprite.x, y: sprite.y, focus: sprite.getData('focusMode') };
    const cues = [...internal.cueObjects] as Phaser.GameObjects.GameObject[];
    const focus = internal.possessionFocus;
    motionTrace.push({ time: performance.now(), ball: { ...internal.ballGround }, alpha: internal.ballOpacity,
      carrier: internal.ballCarrierKey, lift: internal.ballLift, rotation: internal.ballDetail.rotation,
      cinematic: internal.cinematic, rebasing: internal.routeRebasing, progress: internal.trailProgress,
      possession: focus ? { side: focus.side, index: focus.index, phase: focus.phase,
        fromId: focus.action.fromId, toId: focus.action.toId, intent: focus.action.intent } : null,
      resolved: [...resolvedSequences], goalBadge: cues.some((cue) => cue.getData('badgeKind') === 'goal'),
      goalNet: cues.some((cue) => cue.getData('cueKind') === 'goal-net'), sprites });
  });
  (window as any).__pitchReady = true;
}, (sequence) => resolvedSequences.push(sequence));
const game = new Phaser.Game({
  type: Phaser.AUTO, width: 320, height: 440, parent: 'controlled-pitch', transparent: true,
  scene: [scene], fps: { target: 60, smoothStep: true },
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, width: 320, height: 440 },
  render: { antialias: true, roundPixels: false },
});
// Observe each actual Phaser draw, including frames between Playwright polls.
let routeTrace: { progress: number; time: number; ball: { x: number; y: number } }[] | null = null;
const drawRoute = (scene as any).drawRecordedTrail.bind(scene);
(scene as any).drawRecordedTrail = (points: unknown, color: number, progress: number) => {
  if (routeTrace) routeTrace.push({ progress, time: performance.now(), ball: { ...(scene as any).ballGround } });
  return drawRoute(points, color, progress);
};
(window as any).__pitchFixture = {
  startRouteTrace() { routeTrace = []; },
  endRouteTrace() { const result = routeTrace; routeTrace = null; return result; },
  // Attach before emitting the route. Sampling at Phaser's actual post-update
  // boundary avoids missing an intermediate frame between Playwright RAF polls.
  // Do not manufacture one: if rendering jumps straight to the end, return the
  // observed frames and let the test fail its genuine in-flight requirement.
  waitForRouteFrame(timeoutMs = 3500) {
    const fixtureSnapshot = () => (window as any).__pitchFixture.snapshot();
    return new Promise<{ snapshot: ReturnType<typeof fixtureSnapshot>; frames: number[] }>((resolve) => {
      const frames: number[] = [];
      let timer: number;
      const finish = () => {
        scene.events.off(Phaser.Scenes.Events.POST_UPDATE, observe);
        clearTimeout(timer);
        resolve({ snapshot: fixtureSnapshot(), frames });
      };
      const observe = () => {
        const current = fixtureSnapshot();
        frames.push(current.trailProgress);
        if ((current.cinematic && current.trailProgress > 0 && current.trailProgress < 1)
          || (!current.cinematic && current.trailProgress === 1)) finish();
      };
      scene.events.on(Phaser.Scenes.Events.POST_UPDATE, observe);
      timer = window.setTimeout(finish, timeoutMs);
    });
  },
  startMotionTrace() { motionTrace = []; },
  endMotionTrace() { const result = motionTrace; motionTrace = null; return result; },
  // Observe genuine Phaser frames, and optionally pause in the same frame so a
  // short 4× transition cannot finish between two Playwright round trips.
  waitForPossessionFrame(index: number, phase: 'align' | 'flight', minimum: number, pause = false, timeoutMs = 5000) {
    const fixture = () => (window as any).__pitchFixture;
    return new Promise<{ found: boolean; snapshot: ReturnType<ReturnType<typeof fixture>['snapshot']> }>((resolve) => {
      let timer: number;
      const finish = (found: boolean) => {
        scene.events.off(Phaser.Scenes.Events.POST_UPDATE, observe);
        clearTimeout(timer);
        if (found && pause) fixture().update({ paused: true });
        resolve({ found, snapshot: fixture().snapshot() });
      };
      const observe = () => {
        const current = fixture().snapshot();
        if (current.possession?.index === index && current.possession.phase === phase
            && !current.routeRebasing && current.trailProgress >= minimum) finish(true);
      };
      scene.events.on(Phaser.Scenes.Events.POST_UPDATE, observe);
      timer = window.setTimeout(() => finish(false), timeoutMs);
    });
  },
  resolvedSequences() { return [...resolvedSequences]; },
  // Read-only camera zoom for the critical close-up test.
  cameraZoom() { return scene.cameras.main.zoom; },
  getTeam(side: 'home' | 'away') { return structuredClone(state[side]); },
  update(patch: Partial<PitchPresentationState>) {
    state = { ...state, ...patch, runtime: patch.runtime ? { ...state.runtime!, ...patch.runtime } : state.runtime };
    game.events.emit('pitchstate', state, false);
  },
  replaceRuntime(runtime: PitchPresentationState['runtime']) {
    state = { ...state, runtime };
    game.events.emit('pitchstate', state, false);
  },
  event(event: unknown) { game.events.emit('posevent', event); },
  // The application displays one pitch at a time. Unmount the independent
  // React wrapper while the controlled scene's timing is measured, then
  // remount it for wrapper-specific event and resize checks.
  unmountReact() { reactRoot.render(null); },
  mountReact,
  reactEvent(event: unknown) { reactSetEvent(event as PitchEvent | null); },
  reactUpdate(patch: Partial<PitchPresentationState>) { reactSet((current) => ({ ...current, ...patch })); },
  resize(width: number, height: number) {
    const parent = document.getElementById('controlled-pitch')!;
    parent.style.width = `${width}px`; parent.style.height = `${height}px`;
    game.scale.setParentSize(width, height);
  },
  resizeReact(width: number, height: number) {
    const parent = document.getElementById('react-pitch')!;
    parent.style.width = `${width}px`; parent.style.height = `${height}px`;
  },
  snapshot() {
    const internal = scene as any;
    const sprites: Record<string, { x: number; y: number; target: { x: number; y: number }; focus: string }> = {};
    for (const [id, sprite] of internal.spriteById) sprites[id] = { x: sprite.x, y: sprite.y, target: sprite.getData('target'), focus: sprite.getData('focusMode') };
    const playerMotions: Record<string, { duration: number; timeScale: number }> = {};
    for (const [id, motion] of internal.playerMotions) playerMotions[id] = { duration: motion.duration, timeScale: motion.tween.getTimeScale() };
    return {
      sprites, playerMotions, count: Object.keys(sprites).length, ball: { ...internal.ballGround }, ballY: internal.ball.y,
      ballAlpha: internal.ballOpacity, carrierKey: internal.ballCarrierKey, ballLift: internal.ballLift, routeRebasing: internal.routeRebasing,
      ballDetail: { x: internal.ballDetail.x, y: internal.ballDetail.y, rotation: internal.ballDetail.rotation },
      goalNets: [...internal.cueObjects].filter((cue: any) => cue.getData('cueKind') === 'goal-net').map((cue: any) => ({ side: cue.getData('goalSide'), y: cue.getData('goalY') })),
      targetKey: internal.ballTargetKey, cinematic: internal.cinematic, paused: scene.sys.isPaused(),
      possession: internal.possessionFocus ? { side: internal.possessionFocus.side, index: internal.possessionFocus.index,
        phase: internal.possessionFocus.phase, ...internal.possessionFocus.action } : null,
      possessionActions: internal.getPresentedPossessionActionCount(),
      ballTweenDuration: internal.activeBallTween?.data?.[0]?.duration ?? null,
      ballTweenTimeScale: internal.activeBallTween?.getTimeScale() ?? null,
      reduced: internal.reduceMotion, cueCount: internal.cueObjects.size, trailAlpha: internal.trail.alpha,
      trailProgress: internal.trailProgress, routeSegmentMs: internal.routeSegmentMs,
      cues: [...internal.cueObjects].map((cue: any) => ({ kind: cue.getData('cueKind'), badge: cue.getData('badgeKind'), origin: cue.getData('origin'), x: cue.x, y: cue.y, alpha: cue.alpha, scale: cue.scaleX })),
      cameraZoom: scene.cameras.main.zoom, width: scene.scale.width, height: scene.scale.height,
      runtime: structuredClone(state.runtime),
    };
  },
};
