// HM26 §12 — Phaser 2D canlı saha: TV yayın estetiği, zonal shifting ve top fiziği.
// Lazy-loaded; saha çizimi ve hareketler cihaz üzerinde üretilir (offline-first).
import React, { useEffect, useRef } from 'react';
import Phaser from 'phaser';

import type { PitchEvent, PitchPlayer, TeamDots, HeatPoint, PitchRuntime, PitchPresentationState } from './pitchScene';
import { PitchScene } from './pitchScene';
import { pitchRenderScale } from './pitchPresentation';

export { PitchScene };
export type { PitchEvent, PitchPlayer, TeamDots, HeatPoint, PitchRuntime, PitchPresentationState };

const EMPTY_HEAT: HeatPoint[] = [];
const eventKey = (event: PitchEvent | null) => event
  ? `${event.sequence ?? ''}:${event.minute ?? ''}:${event.kind}:${event.signal ?? ''}:${event.actionType ?? ''}:${event.side}:${Array.isArray(event.path) ? event.path.join(',') : ''}:${Array.isArray(event.actors) ? event.actors.join(',') : ''}`
  : '';

export const PhaserPitch: React.FC<{
  event: PitchEvent | null; homeDots?: TeamDots; awayDots?: TeamDots; runtime?: PitchRuntime;
  heatPoints?: HeatPoint[]; heatEnabled?: boolean; heatTeam?: 'all' | 'home' | 'away';
  momentum?: number; className?: string; paused?: boolean; completed?: boolean; reduceMotion?: boolean; stepMs?: number; weather?: string;
  /** Close-up zoom and spot on critical recorded moments; the reduced-motion setting always wins. */
  criticalFocus?: boolean;
  onReady?: (available: boolean) => void;
  onEventPresented?: (sequence: number) => void;
  onEventResolved?: (sequence: number) => void;
  playOnReady?: boolean;
}> = ({ event, homeDots, awayDots, runtime, heatPoints = EMPTY_HEAT, heatEnabled = false, heatTeam = 'all', className, paused = false, completed = false, reduceMotion = false, stepMs = 260, weather, criticalFocus = true, onReady, onEventPresented, onEventResolved, playOnReady = false }) => {
  const ref = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const readyRef = useRef(false);
  const lastEventKey = useRef('');
  const latestEvent = useRef(event);
  const latestReady = useRef(onReady);
  const latestPresented = useRef(onEventPresented);
  const latestResolved = useRef(onEventResolved);
  const latestPlayOnReady = useRef(playOnReady);
  const latestState = useRef<PitchPresentationState>({ home: homeDots, away: awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs, weather, criticalFocus });
  latestEvent.current = event;
  latestReady.current = onReady;
  latestPresented.current = onEventPresented;
  latestResolved.current = onEventResolved;
  latestPlayOnReady.current = playOnReady;
  latestState.current = { home: homeDots, away: awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs, weather, criticalFocus };
  const present = (game: Phaser.Game, cue: PitchEvent) => {
    lastEventKey.current = eventKey(cue);
    game.events.emit('posevent', cue);
    if (ref.current) {
      ref.current.dataset.presentedSequence = String(cue.sequence ?? '');
      ref.current.dataset.presentedKind = cue.kind ?? '';
      ref.current.dataset.presentedAction = cue.actionType ?? '';
      ref.current.dataset.presentedSignal = cue.signal ?? '';
      const pitch = game.scene.getScene('pitch') as PitchScene;
      ref.current.dataset.presentedPossessionActions = String(pitch.getPresentedPossessionActionCount());
    }
    if (cue.sequence !== undefined) latestPresented.current?.(cue.sequence);
  };
  useEffect(() => {
    const parent = ref.current;
    if (!parent || gameRef.current) return;
    let alive = true;
    let game: Phaser.Game | null = null;
    let observer: ResizeObserver | null = null;
    const pixelScale = pitchRenderScale(typeof window === 'undefined' ? 1 : window.devicePixelRatio);
    const syncSize = (current: Phaser.Game) => {
      if (!alive || !readyRef.current) return;
      const { width, height } = parent.getBoundingClientRect();
      const w = Math.round(width), h = Math.round(height);
      // The backing store is CSS size × pixelScale; the canvas displays at CSS size (zoom = 1 / pixelScale).
      const bw = Math.round(w * pixelScale), bh = Math.round(h * pixelScale);
      if (w > 0 && h > 0 && (current.scale.width !== bw || current.scale.height !== bh)) current.scale.resize(bw, bh);
    };
    // React StrictMode immediately mounts, cleans up and mounts effects again.
    // Phaser's destroy is deferred to a later game frame, so constructing the
    // first game synchronously can leave two canvases/scenes in the same parent.
    // Defer boot one task: the probe cleanup cancels it before anything exists.
    const boot = window.setTimeout(() => {
      if (!alive) return;
      const scene = new PitchScene((created) => {
        if (!alive) return;
        readyRef.current = true;
        syncSize(created.game);
        created.game.canvas?.setAttribute('role', 'img');
        created.game.canvas?.setAttribute('aria-label', 'Canlı futbol sahası şematiktir. Pas sırası motorun gerçekleşen aksiyonlarını gösterir; oyuncu konumları ve hareketleri bölge içinde temsili olarak çizilir.');
        // Phaser boots asynchronously. Restore its latest state first. A genuinely
        // new, not-yet-delivered cue may be presented; a reopened old event is not.
        created.game.events.emit('pitchstate', latestState.current, true);
        const cue = latestEvent.current;
        if (cue && latestPlayOnReady.current && !latestState.current.completed) present(created.game, cue);
        else lastEventKey.current = eventKey(cue);
        latestReady.current?.(true);
      }, (sequence) => {
        if (!alive) return;
        if (ref.current) ref.current.dataset.resolvedSequence = String(sequence);
        latestResolved.current?.(sequence);
      }, pixelScale);
      try {
        game = new Phaser.Game({
          type: Phaser.AUTO,
          width: 320 * pixelScale, height: 440 * pixelScale, parent, transparent: true,
          scene: [scene], fps: { target: 60, smoothStep: true },
          scale: { mode: Phaser.Scale.NONE, autoCenter: Phaser.Scale.CENTER_BOTH, zoom: 1 / pixelScale },
          render: { antialias: true, roundPixels: false },
        });
        gameRef.current = game;
        observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (game) syncSize(game); });
        observer?.observe(parent);
      } catch (error) {
        console.error('[hm26] saha başlatılamadı:', error);
        latestReady.current?.(false);
      }
    }, 0);
    return () => {
      alive = false;
      window.clearTimeout(boot);
      observer?.disconnect();
      readyRef.current = false;
      if (game) {
        // Remove its visible canvas immediately; Phaser tears down its systems
        // at the next game frame. This also prevents a fast remount overlapping.
        if (game.canvas?.parentNode === parent) parent.removeChild(game.canvas);
        game.destroy(true);
        if (gameRef.current === game) gameRef.current = null;
      }
    };
  }, []);
  useEffect(() => {
    if (readyRef.current) gameRef.current?.events.emit('pitchstate', latestState.current, false);
  }, [homeDots, awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs, weather, criticalFocus]);
  useEffect(() => {
    if (!event || !readyRef.current || latestState.current.completed) return;
    const game = gameRef.current;
    if (!game || eventKey(event) === lastEventKey.current) return;
    present(game, event);
  }, [event]);
  return <div ref={ref} className={className} data-testid="live-phaser" data-paused={paused} data-reduced-motion={reduceMotion} data-event-action={event?.actionType ?? ''} data-event-signal={event?.signal ?? ''}
    style={{ width: '100%', height: '100%', minHeight: 0, overflow: 'hidden', borderRadius: 16 }} />;
};
