// Phaser presentation scene for the live pitch: the drawing and motion model.
// Split out of PhaserPitch.tsx without changing behaviour; the component re-exports it.
import Phaser from 'phaser';
import { ZoneId, ZONE_XY } from '../../engine/zones';
import { leadPassPoint, packBoxTargets, pitchCarryRhythmMs, pitchSetPieceMs, pitchShotPrepMs, spacePresentationTargets, subZoneFor, subZonePoint, supportTrianglePoint, toStadiumPoint, type PitchPoint } from '../../engine/pitch-ai';
import { validPossessionTrace, type PossessionAction, type PossessionTrace } from '../../engine/possessionTrace';
import { drawPitchSurface } from './pitchFieldArt';
import { pitchGroundTone, pitchWeatherStreaks, pitchArrowHead, pitchBadgeMs, pitchCarriedBallPosition, pitchCurveSamples, pitchFitnessBand, pitchFormationSlots, pitchInjuryPresentation, pitchPlayerTarget, pitchRenderScale, pitchPossessionActorPosition, pitchPossessionPhaseMs, pitchPossessionSegmentMs, pitchRepositionMs, pitchRouteSegmentMs, pitchTeamColors, pitchTransitionMs, pitchTerminalCue } from './pitchPresentation';
import type { MatchAnimationType } from '../../engine/engine';
import type { PositionGroup } from '../../types';


export interface PitchEvent {
  path?: ZoneId[];
  color?: string;
  kind?: 'goal' | 'save' | 'card' | 'info' | 'chance' | 'var' | 'injury' | 'sub' | 'half';
  /** Transient classification, only set when the recorded core fact is unambiguous. */
  signal?: 'press' | 'backpass';
  side?: 'home' | 'away';
  actors?: string[];
  /** Successful, ordered engine actions; transient and never saved. */
  possession?: PossessionTrace;
  highBall?: boolean;
  minute?: number;
  actionType?: MatchAnimationType;
  reduceMotion?: boolean;
  brawl?: boolean;
  /** Stable event sequence distinguishes similar actions in the same minute. */
  sequence?: number;
}
export interface PitchPlayer {
  id: string; name: string; kitNumber?: number; group: PositionGroup;
  fitness: number; rating: number; yellow: number; red: number; sentOff?: boolean; injured?: boolean;
}
export interface TeamDots {
  side: 'home' | 'away'; formation: string; color1: string; color2: string;
  width: number; defLine: 'deep' | 'normal' | 'high'; players: PitchPlayer[]; pressing?: boolean;
}
export interface HeatPoint { x: number; y: number; side: 'home' | 'away'; }
export interface PitchRuntime {
  x: number; y: number; z: number; owner: 'home' | 'away'; ownerId: string | null; activeIds: string[];
}

type Point = { x: number; y: number };
type CueLook = { kind: string; label: string; color: number };
type BallCarrier = { key: string; side: 'home' | 'away'; sprite: Phaser.GameObjects.Container };
type PossessionFocus = { side: 'home' | 'away'; action: PossessionAction; index: number; phase: 'align' | 'flight' };

/** Team colour as a Phaser number; invalid or missing colours fall back to the given tone. */
function teamHex(dots: TeamDots | null, fallback: number): number {
  const hex = dots?.color1;
  return hex && /^#[\da-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : fallback;
}

/** A backpass is a calm, low-key route, not an attacking one. */
function trailTone(look: CueLook | null, fallback: number): number {
  return look?.kind === 'backpass' ? 0x9fbab2 : look?.color ?? fallback;
}

/** Symbolic broadcast graphics, not unrecorded actions or shot coordinates. */
function cueLook(event: PitchEvent, signal: PitchEvent['signal']): CueLook | null {
  if (signal === 'press') return { kind: 'press', label: 'PRESLE KAZANIM', color: 0x98eaaa };
  if (signal === 'backpass') return { kind: 'backpass', label: 'GERİ PAS', color: 0x70ded0 };
  if (event.kind === 'goal') return { kind: 'goal', label: 'GOL', color: 0xf6c653 };
  if (event.kind === 'save') return { kind: 'save', label: 'KURTARIŞ', color: 0x80d2ff };
  if (event.kind === 'card') return event.color === '#ef4444'
    ? { kind: 'red-card', label: 'KIRMIZI KART', color: 0xf08079 }
    : { kind: 'card', label: 'KART', color: event.color === '#f3c64e' ? 0xf3c64e : 0xcbd7cf };
  if (event.kind === 'var') return { kind: 'var', label: 'VAR KARARI', color: 0xe7b5f1 };
  if (event.kind === 'injury') return { kind: 'injury', label: 'SAKATLIK', color: 0xf7a997 };
  if (event.kind === 'sub') return { kind: 'sub', label: 'DEĞİŞİKLİK', color: 0xb8d9ff };
  if (event.kind === 'half' && event.minute === 45) return { kind: 'half', label: 'DEVRE ARASI', color: 0xe5d7aa };
  if (event.kind === 'half' && (event.minute ?? 0) >= 90) return { kind: 'fulltime', label: 'SON DÜDÜK', color: 0xe5d7aa };
  if (event.actionType === 'woodwork' && event.kind === 'chance') return { kind: 'woodwork', label: 'DİREK', color: 0xf5cc96 };
  if (event.actionType === 'line_clearance') return { kind: 'clearance', label: 'ÇİZGİDEN ÇIKARILDI', color: 0xe7e0c4 };
  if (event.kind === 'chance') return { kind: 'chance', label: event.actionType === 'shot' ? 'ŞUT' : 'POZİSYON', color: 0xffbd83 };
  if (event.actionType === 'free_kick') return { kind: 'free-kick', label: 'SERBEST VURUŞ', color: 0xf3d18a };
  return null;
}

export interface PitchPresentationState {
  home?: TeamDots; away?: TeamDots; runtime?: PitchRuntime;
  /** Read-only engine weather; tints the turf only (rain/wind overlays live in LiveStadium). */
  weather?: string;
  heatPoints: HeatPoint[]; heatEnabled: boolean; heatTeam: 'all' | 'home' | 'away';
  paused: boolean; completed: boolean; reduceMotion: boolean; stepMs: number;
  /** Undefined means on; the user can turn the critical close-up off in the live screen. */
  criticalFocus?: boolean;
}

/** Phaser is presentation-only; the match session remains the source of truth. */
export class PitchScene extends Phaser.Scene {
  private field!: Phaser.GameObjects.Graphics;
  private heatOverlay!: Phaser.GameObjects.Graphics;
  private heatPoints: HeatPoint[] = [];
  private heatEnabled = false;
  private heatTeam: 'all' | 'home' | 'away' = 'all';
  private trail!: Phaser.GameObjects.Graphics;
  private ball!: Phaser.GameObjects.Arc;
  private ballDetail!: Phaser.GameObjects.Container;
  private ballRotation = 0;
  /** Direction of the last real ball movement; shot streaks trail behind it. */
  private ballHeading = 0;
  private ballPlaced = false;
  private shadow!: Phaser.GameObjects.Ellipse;
  private dotLayer!: Phaser.GameObjects.Container;
  private spriteById = new Map<string, Phaser.GameObjects.Container>();
  private playerMotions = new Map<string, { tween: Phaser.Tweens.Tween; duration: number; possession: boolean }>();
  private homeDots: TeamDots | null = null;
  private awayDots: TeamDots | null = null;
  private runtime: PitchRuntime = { x: 50, y: 50, z: 0, owner: 'home', ownerId: null, activeIds: [] };
  private runtimeKey = '';
  private cueActors: string[] = [];
  private activeBallTween: Phaser.Tweens.Tween | null = null;
  private ballMotionMs = 0;
  private ballCarrierKey: string | null = null;
  private ballGround: Point = { x: 0, y: 0 };
  private ballOpacity = 1;
  private ballLift = 0;
  private ballTargetKey = '';
  private cinematic = false;
  private presentationPaused = false;
  private completed = false;
  private weather: string | undefined;
  private weatherLayer?: Phaser.GameObjects.Graphics;
  private surfaceKey = '';
  private reduceMotion = false;
  private stepMs = 260;
  private cueObjects = new Set<Phaser.GameObjects.GameObject>();
  private cueBadge: Phaser.GameObjects.Container | null = null;
  private badgeTimer: Phaser.Time.TimerEvent | null = null;
  private trailVersion = 0;
  private trailProgress = 0;
  private routeSegmentMs = 0;
  private routePointCount = 0;
  private routeDramatic = false;
  private routeBackpass = false;
  private routeTweenMs = 0;
  private routeRebasing = false;
  private possessionFocus: PossessionFocus | null = null;
  /** Side currently in a presentation set-piece shape; null when none is shown. */
  private setPieceSide: 'home' | 'away' | null = null;
  /** Critical close-up (zoom and spot) enabled by the live screen setting. */
  private criticalFocus = true;
  private closeUp: { cam: Phaser.Cameras.Scene2D.Camera; base: { z: number; sx: number; sy: number }; spot: Phaser.GameObjects.Graphics; tweens: Phaser.Tweens.Tween[]; timer: Phaser.Time.TimerEvent | null } | null = null;
  private possessionBackpass = false;
  private possessionFlightPart = 1;
  private lastPresentedPossessionActions = 0;
  private pendingCueSequence: number | undefined;

  // pixelScale is the device-pixel ratio (capped). Logical units stay CSS px; the camera zooms by this factor.
  private readonly pixelScale: number;
  constructor(
    private readonly onReady?: (scene: PitchScene) => void,
    private readonly onCueResolved?: (sequence: number) => void,
    pixelScale: number = 1,
  ) { super('pitch'); this.pixelScale = pitchRenderScale(pixelScale); }

  // Logical (CSS px) width of the pitch; scale.width is in device pixels.
  private logicalWidth() { return this.scale.width / this.pixelScale; }
  private logicalHeight() { return this.scale.height / this.pixelScale; }

  // Zoom the camera by the device-pixel ratio and keep the logical pitch centred.
  private applyCameraBase() {
    const cam = this.cameras.main;
    cam.setZoom(this.pixelScale);
    cam.setScroll(this.logicalWidth() / 2 - this.scale.width / 2, this.logicalHeight() / 2 - this.scale.height / 2);
  }

  getPresentedPossessionActionCount() { return this.lastPresentedPossessionActions; }

  private resolveCue() {
    const sequence = this.pendingCueSequence;
    this.pendingCueSequence = undefined;
    if (sequence !== undefined) this.onCueResolved?.(sequence);
  }

  create() {
    this.field = this.add.graphics().setDepth(0);
    // Weather strokes sit above the turf and below the heat, trail, players and ball (Tur 152).
    this.weatherLayer = this.add.graphics().setDepth(0.4);
    // Honest micro label: the pitch is an illustrative schematic, not tracked player data.
    this.heatOverlay = this.add.graphics().setDepth(0.6);
    this.trail = this.add.graphics().setDepth(1);
    this.dotLayer = this.add.container(0, 0).setDepth(2);
    this.shadow = this.add.ellipse(0, 0, 8, 4, 0x07130a, 0.36).setDepth(2.5);
    this.ball = this.add.circle(0, 0, 4.1, 0xfffaf0, 1).setDepth(4).setStrokeStyle(1.2, 0x17221a, 0.9);
    // The small panel rotates only as the real ball moves; no additional simulation.
    this.ballDetail = this.add.container(0, 0, [
      this.add.circle(0.8, 0, 1.35, 0x304338, 0.95),
      this.add.circle(-1.7, -1.7, 0.6, 0xffffff, 0.9),
    ]).setDepth(4.1);
    this.drawField();
    const centre = this.groundPoint(50, 50);
    this.setBall(centre.x, centre.y);
    this.game.events.on('posevent', (ev: PitchEvent) => this.processEvent(ev));
    this.game.events.on('pitchstate', (state: PitchPresentationState, initial = false) => this.applyPresentation(state, initial));
    this.applyCameraBase();
    this.scale.on(Phaser.Scale.Events.RESIZE, () => {
      // Old tweens use pixel coordinates from the old size; never drag them across the resized pitch.
      this.applyCameraBase();
      this.clearAnimatedCues();
      this.drawField(); this.drawHeatmap(); this.drawPlayers(true); this.moveBallToRuntime(0);
    });
    this.onReady?.(this);
  }

  update() {
    // In settled possession the ball follows the actual active player's
    // rendered position, including every intermediate tween frame. A recorded
    // route owns the ball independently until that route has finished.
    if (this.cinematic || !this.ballCarrierKey || this.completed) return;
    const carrier = this.currentBallCarrier();
    if (!carrier || carrier.key !== this.ballCarrierKey) { this.ballCarrierKey = null; return; }
    this.followCarrier(carrier);
  }

  private applyPresentation(state: PitchPresentationState, initial: boolean) {
    const motionChanged = this.reduceMotion !== state.reduceMotion;
    const justCompleted = state.completed && !this.completed;
    this.completed = state.completed;
    const previousHeat = this.heatPoints;
    const heatChanged = this.heatEnabled !== state.heatEnabled || this.heatTeam !== state.heatTeam;
    this.reduceMotion = state.reduceMotion;
    this.criticalFocus = state.criticalFocus !== false;
    if (this.stepMs !== state.stepMs) {
      // Rescale remaining motion rather than restarting its current position.
      for (const { tween, duration, possession } of this.playerMotions.values()) {
        const targetDuration = possession && this.possessionFocus
          ? pitchPossessionPhaseMs(state.stepMs, this.possessionFocus.phase, this.possessionBackpass)
          : pitchTransitionMs(state.stepMs);
        tween.setTimeScale(duration / targetDuration);
      }
      if (this.cinematic && this.activeBallTween && this.routeTweenMs > 0) {
        this.routeSegmentMs = this.possessionFocus
          ? pitchPossessionSegmentMs(state.stepMs, this.possessionBackpass)
          : pitchRouteSegmentMs(state.stepMs, this.routePointCount, this.routeDramatic, this.routeBackpass);
        const remainingDuration = this.routeRebasing ? pitchRepositionMs(state.stepMs) : this.possessionFocus
          ? pitchPossessionPhaseMs(state.stepMs, this.possessionFocus.phase, this.possessionBackpass)
            * (this.possessionFocus.phase === 'flight' ? this.possessionFlightPart : 1) : this.routeSegmentMs;
        this.activeBallTween.setTimeScale(this.routeTweenMs / remainingDuration);
      } else if (this.activeBallTween && this.ballMotionMs > 0) {
        this.activeBallTween.setTimeScale(this.ballMotionMs / pitchRepositionMs(state.stepMs));
      }
    }
    this.stepMs = state.stepMs;
    this.homeDots = state.home ?? null;
    this.awayDots = state.away ?? null;
    // Turf tint and team colour accents depend only on presentation inputs; redraw the static surface when they change.
    const surfaceKey = `${state.weather ?? ''}|${state.home?.color1 ?? ''}|${state.away?.color1 ?? ''}`;
    if (surfaceKey !== this.surfaceKey) { this.surfaceKey = surfaceKey; this.weather = state.weather; this.drawField(); }
    const raw = state.runtime;
    const validOwner = raw?.owner === 'home' || raw?.owner === 'away';
    // An omitted or incomplete snapshot must not keep an old player as owner.
    // Invalid coordinates fall back to the field centre, never to a new actor.
    const nextRuntime: PitchRuntime = raw ? {
      x: Number.isFinite(raw.x) ? Phaser.Math.Clamp(raw.x, 0, 100) : 50,
      y: Number.isFinite(raw.y) ? Phaser.Math.Clamp(raw.y, 0, 100) : 50,
      z: Number.isFinite(raw.z) ? Phaser.Math.Clamp(raw.z, 0, 36) : 0,
      owner: validOwner ? raw.owner : this.runtime.owner,
      ownerId: validOwner && typeof raw.ownerId === 'string' && raw.ownerId ? raw.ownerId : null,
      activeIds: Array.isArray(raw.activeIds) ? raw.activeIds.filter((id) => typeof id === 'string') : [],
    } : { ...this.runtime, ownerId: null, activeIds: [], z: 0 };
    const runtimeKey = `${nextRuntime.owner}:${nextRuntime.ownerId}:${nextRuntime.x}:${nextRuntime.y}:${nextRuntime.z}:${nextRuntime.activeIds.join(',')}`;
    if (runtimeKey !== this.runtimeKey) this.cueActors = [];
    this.runtimeKey = runtimeKey;
    this.runtime = nextRuntime;
    this.heatPoints = state.heatPoints;
    this.heatEnabled = state.heatEnabled;
    this.heatTeam = state.heatTeam;
    if (heatChanged || (this.heatEnabled && previousHeat !== this.heatPoints)) this.drawHeatmap();
    const focus = this.possessionFocus;
    const missingActor = !!focus && (!this.possessionActorAvailable(focus.action.fromId, focus.side)
      || !this.possessionActorAvailable(focus.action.toId, focus.side));
    if ((motionChanged && this.reduceMotion) || justCompleted || missingActor) this.clearAnimatedCues();
    this.drawPlayers(initial || justCompleted || (motionChanged && this.reduceMotion));
    if (!this.cinematic) this.moveBallToRuntime(initial || this.reduceMotion || state.completed ? 0 : undefined);
    if (state.paused !== this.presentationPaused) {
      this.presentationPaused = state.paused;
      if (state.paused) this.scene.pause(); else this.scene.resume();
    }
  }

  private trackCue<T extends Phaser.GameObjects.GameObject>(object: T): T {
    // Fast playback can replace an event before its decoration has faded.
    // Bound temporary graphics even for unusually dense or malformed streams.
    while (this.cueObjects.size >= 16) {
      const oldest = this.cueObjects.values().next().value as Phaser.GameObjects.GameObject | undefined;
      if (!oldest) break;
      this.tweens.killTweensOf(oldest);
      oldest.destroy();
    }
    this.cueObjects.add(object);
    object.once(Phaser.GameObjects.Events.DESTROY, () => this.cueObjects.delete(object));
    return object;
  }

  private clearBadge() {
    this.badgeTimer?.remove(false);
    this.badgeTimer = null;
    if (!this.cueBadge) return;
    this.tweens.killTweensOf(this.cueBadge);
    this.cueBadge.destroy();
    this.cueBadge = null;
  }

  private clearPreviousEffects() {
    // Keep an in-flight route running for a text-only line, but do not leave
    // an earlier event's finished marker or net over the next event.
    for (const object of this.cueObjects) {
      const kind = object.getData('cueKind') as string | undefined;
      if (!kind || (!kind.startsWith('arrival-') && kind !== 'clearance-spark' && kind !== 'goal-net' && kind !== 'player-band')) continue;
      this.tweens.killTweensOf(object);
      object.destroy();
    }
  }

  private cancelBallAnimation(restoreOpacity = true) {
    this.activeBallTween?.stop();
    this.activeBallTween = null;
    this.ballMotionMs = 0;
    this.ballCarrierKey = null;
    this.cinematic = false;
    this.routeTweenMs = 0;
    this.routeRebasing = false;
    this.possessionFocus = null;
    this.possessionBackpass = false;
    this.possessionFlightPart = 1;
    this.ballTargetKey = '';
    if (restoreOpacity) this.setBallOpacity(1);
  }

  private clearAnimatedCues() {
    this.cancelCriticalCloseUp();
    this.cancelBallAnimation();
    // A resize or reduced-motion change can cancel a route. Unblock the
    // broadcast rather than waiting forever for a tween that no longer exists.
    this.resolveCue();
    this.clearBadge();
    this.trailVersion++;
    this.trailProgress = 0;
    this.routeSegmentMs = 0;
    this.tweens.killTweensOf([this.trail, this.cameras.main]);
    this.trail.clear().setAlpha(1);
    this.applyCameraBase();
    this.cameras.main.shakeEffect.reset();
    for (const object of this.cueObjects) { this.tweens.killTweensOf(object); object.destroy(); }
    this.cueObjects.clear();
  }

  private dims() { const w = this.logicalWidth(); return { w, h: this.logicalHeight(), m: Math.max(12, w * 0.055) }; }
  private drawField() {
    if (!this.field) return;
    const d = this.dims();
    const { w, h, m } = d;
    if (this.weatherLayer) {
      this.weatherLayer.clear();
      for (const stroke of pitchWeatherStreaks(this.weather, w, h)) this.weatherLayer.lineStyle(1, 0xdfeeff, stroke.alpha).lineBetween(stroke.x1, stroke.y1, stroke.x2, stroke.y2);
    }
    drawPitchSurface(this.field, d, { tone: pitchGroundTone(this.weather), homeColor: this.homeDots ? Phaser.Display.Color.HexStringToColor(this.homeDots.color1).color : undefined, awayColor: this.awayDots ? Phaser.Display.Color.HexStringToColor(this.awayDots.color1).color : undefined });
  }

  private drawHeatmap() {
    // A scene that is shutting down or was never created must not draw; a
    // single malformed sample must not abort the whole frame.
    if (!this.heatOverlay || !this.sys?.isActive()) return;
    this.heatOverlay.clear();
    if (!this.heatEnabled || !this.heatPoints.length) return;
    const bins = new Map<string, { x: number; y: number; count: number }>();
    for (const point of this.heatPoints) {
      if (this.heatTeam !== 'all' && this.heatTeam !== point.side) continue;
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      const cx = Math.max(0, Math.min(9, Math.floor(point.x / 10)));
      const cy = Math.max(0, Math.min(9, Math.floor(point.y / 10)));
      const key = `${cx}:${cy}`;
      const bin = bins.get(key) ?? { x: cx * 10 + 5, y: cy * 10 + 5, count: 0 };
      bin.count++;
      bins.set(key, bin);
    }
    const max = Math.max(1, ...[...bins.values()].map((b) => b.count));
    const color = this.heatTeam === 'home' ? 0xf29b4b : this.heatTeam === 'away' ? 0x65b8da : 0xf07845;
    for (const bin of bins.values()) {
      const intensity = bin.count / max;
      const point = this.groundPoint(bin.x, bin.y);
      this.heatOverlay.fillStyle(color, 0.07 + intensity * 0.19).fillCircle(point.x, point.y, 12 + intensity * 18);
    }
  }

  private drawFitnessRing(ring: Phaser.GameObjects.Graphics, fitness: number) {
    const value = Number.isFinite(fitness) ? Phaser.Math.Clamp(fitness, 0, 100) / 100 : 0;
    const band = pitchFitnessBand(fitness);
    const tone = band === 'healthy' ? 0x9be36b : band === 'watch' ? 0xf7cd4b : 0xf04438;
    ring.clear();
    ring.lineStyle(1.5, 0x0b1a14, 0.5);
    ring.strokeCircle(0, 0, 10.4);
    // Below 55 the ring gets an outer warning halo, so the state is not colour-only.
    if (band === 'tired') { ring.lineStyle(1, 0xf04438, 0.5); ring.strokeCircle(0, 0, 12.6); }
    if (value > 0) {
      ring.lineStyle(1.9, tone, 0.95);
      ring.beginPath();
      ring.arc(0, 0, 10.4, -Math.PI / 2, -Math.PI / 2 + value * Math.PI * 2, false);
      ring.strokePath();
    }
  }

  private makePlayerSprite(p: PitchPlayer, color: number, outline: number, numberColor: string, side: 'home' | 'away') {
    const c = this.add.container(0, 0);
    // Contact shadow: the token sits on the grass, so it reads above the turf.
    const shadow = this.add.ellipse(0, 7.6, 15, 4.4, 0x03100b, 0.34);
    // Pressing arc faces the opponent's goal: home attacks down the pitch, away up.
    const facing = side === 'home' ? Math.PI / 2 : -Math.PI / 2;
    const pressAura = this.add.graphics().setVisible(false);
    pressAura.lineStyle(2.2, 0xffb45e, 0.8).beginPath().arc(0, 0, 14.5, facing - 0.95, facing + 0.95, false).strokePath();
    pressAura.lineStyle(1, 0xffb45e, 0.35).beginPath().arc(0, 0, 16.5, facing - 0.95, facing + 0.95, false).strokePath();
    const halo = this.add.circle(0, 0, 10, 0xf4ce58, 0).setStrokeStyle(1.7, 0xffe98a, 0);
    const keeper = p.group === 'GK';
    // The goalkeeper is a diamond inside a white diamond, so the keeper is identifiable without colour alone.
    const keeperRing = keeper ? this.add.rectangle(0, 0, 14.6, 14.6, 0xffffff, 0).setAngle(45).setStrokeStyle(1.2, 0xffffff, 0.92) : null;
    // Dark rim under the shirt colour: the token keeps its edge on dark turf and in the stadium shadow.
    const rim = keeper
      ? this.add.rectangle(0, 0, 11.4, 11.4, 0x0b1a14, 0.9).setAngle(45)
      : this.add.circle(0, 0, 8.6, 0x0b1a14, 0.9);
    const disc = keeper
      ? this.add.rectangle(0, 0, 10.4, 10.4, color, 0.98).setAngle(45).setStrokeStyle(1.5, outline, 0.98)
      : this.add.circle(0, 0, 7.9, color, 0.98).setStrokeStyle(1.6, outline, 0.98);
    // Inner shirt band: a thin trim in the second club colour keeps the token legible on the turf.
    const band = keeper ? null : this.add.circle(0, 0, 5.4, color, 0).setStrokeStyle(1.1, outline, 0.7);
    // Fitness ring: a track plus an arc whose sweep is the player's fitness (0–100).
    const ring = this.add.graphics();
    this.drawFitnessRing(ring, p.fitness);
    // Tired (<55) warning: a small red triangle, so the state is not colour-only.
    const fatigueMark = this.add.triangle(-6.2, -6.2, 0, -3.6, 3.4, 2.8, -3.4, 2.8, 0xf04438, 0).setStrokeStyle(0.8, 0x0b1a14, 0.95);
    const label = this.add.text(0, 0.1, String(p.kitNumber ?? ''), { fontFamily: 'system-ui, sans-serif', fontSize: '9px', fontStyle: '700', color: numberColor, stroke: numberColor === '#182c24' ? '#fff5df' : '#14231b', strokeThickness: 1.8 }).setOrigin(0.5).setResolution(this.pixelScale);
    const card = this.add.rectangle(5.8, -5.3, 4, 5.5, p.red ? 0xf04438 : p.yellow ? 0xf7cd4b : 0x000000, p.red || p.yellow ? 1 : 0)
      .setOrigin(0.5).setStrokeStyle(0.7, 0x0b1a14, p.red || p.yellow ? 0.95 : 0);
    // Injury mini-badge: red medical cross with a dark rim, bottom-right, shown only for injured players.
    const injuryBadge = this.add.container(6.8, 6.4).setVisible(false);
    injuryBadge.add([
      this.add.circle(0, 0, 5.4, 0xb42318, 1).setStrokeStyle(1.2, 0x0b1a14, 0.95),
      this.add.rectangle(0, 0, 6.2, 2.0, 0xffffff, 1),
      this.add.rectangle(0, 0, 2.0, 6.2, 0xffffff, 1),
    ]);
    c.add([shadow, pressAura, halo, ...(keeperRing ? [keeperRing] : []), rim, disc, ...(band ? [band] : []), ring, label, card, fatigueMark, injuryBadge]);
    c.setData('playerId', p.id);
    c.setData('side', side);
    c.setData('playerName', p.name);
    c.setData('kitNumber', p.kitNumber ?? null);
    c.setData('group', p.group);
    c.setData('disc', disc);
    c.setData('ring', ring);
    c.setData('ringFitness', p.fitness);
    c.setData('halodot', halo);
    c.setData('pressAura', pressAura);
    c.setData('fatigueMark', fatigueMark);
    c.setData('label', label);
    c.setData('card', card);
    c.setData('injuryBadge', injuryBadge);
    c.setData('bodyParts', [shadow, rim, disc, ...(band ? [band] : []), ...(keeperRing ? [keeperRing] : []), ring, label, fatigueMark]);
    return c;
  }

  private drawPlayers(instant = false) {
    if (!this.dotLayer) return;
    if (!this.homeDots || !this.awayDots) {
      // Do not leave stale players or a stale carrier behind if a lineup is absent.
      for (const sprite of this.spriteById.values()) {
        this.tweens.killTweensOf([sprite, sprite.getData('halodot'), sprite.getData('pressAura')]);
        sprite.destroy();
      }
      this.spriteById.clear(); this.playerMotions.clear();
      return;
    }
    const focus = this.possessionFocus;
    const visualOwner = focus?.side ?? this.runtime.owner;
    const ballPoint = focus
      ? toStadiumPoint(focus.side, ZONE_XY[focus.phase === 'flight' ? focus.action.toZone : focus.action.fromZone])
      : toStadiumPoint(this.runtime.owner, { x: this.runtime.x, y: this.runtime.y });
    const holderId = focus ? null : this.knownCarrierId();
    const colors = pitchTeamColors(this.homeDots, this.awayDots);
    const wanted = new Set<string>();
    const drawTeam = (team: TeamDots) => {
      const formation = pitchFormationSlots(team.formation, team.width, team.defLine);
      const swatch = colors[team.side];
      const primary = Phaser.Display.Color.HexStringToColor(swatch.fill).color;
      const secondary = Phaser.Display.Color.HexStringToColor(swatch.outline).color;
      // Presentation-only spacing: the ball carrier and action actors keep their exact
      // targets; the nearest two outfielders of a pressing defence engage; free teammates
      // are gently kept apart. Engine positions and roles are never read or changed here.
      const baseAt = (i: number) => toStadiumPoint(team.side, formation[i] ?? { x: 50, y: 50 });
      const isActor = (p: PitchPlayer) => !p.injured && (focus ? team.side === focus.side && (p.id === focus.action.fromId || p.id === focus.action.toId)
        : this.cueActors.includes(p.id) || (!this.cinematic && this.runtime.activeIds.includes(p.id)));
      const drawable = team.players.slice(0, 11).map((p, i) => ({ p, i, drawn: pitchInjuryPresentation(p).drawn }))
        .filter((entry) => entry.drawn);
      const pressing = !!team.pressing && visualOwner !== team.side;
      const nearestOutfield = drawable.filter((e) => e.p.group !== 'GK' && !e.p.injured)
        .map((e) => ({ id: e.p.id, d: Math.hypot(baseAt(e.i).x - ballPoint.x, baseAt(e.i).y - ballPoint.y) }))
        .sort((a, b) => a.d - b.d);
      const pressers = new Set(pressing ? nearestOutfield.slice(0, 2).map((entry) => entry.id) : []);
      const targets = new Map<string, PitchPoint>();
      const freeIds: string[] = [];
      const freePoints: PitchPoint[] = [];
      for (const entry of drawable) {
        const onBallNow = !entry.p.injured && team.side === this.runtime.owner && entry.p.id === holderId;
        const actorNow = isActor(entry.p);
        const point = pitchPlayerTarget(entry.p.group, team.side, visualOwner === team.side, baseAt(entry.i), ballPoint, onBallNow,
          actorNow && team.side === visualOwner, { pressing, presser: pressers.has(entry.p.id) });
        targets.set(entry.p.id, point);
        if (!onBallNow && !actorNow && entry.p.group !== 'GK') { freeIds.push(entry.p.id); freePoints.push(point); }
      }
      // Box packing: with the ball in the final band, free attackers crowd the box instead of a long line.
      const ballDepth = team.side === 'home' ? 100 - ballPoint.y : ballPoint.y;
      const ballDeep = visualOwner === team.side && ballDepth >= 72;
      (ballDeep || this.setPieceSide === team.side ? packBoxTargets(freePoints, team.side, true) : spacePresentationTargets(freePoints))
        .forEach((point, k) => targets.set(freeIds[k], point));
      // Third-man support: during a recorded pass, the nearest free outfielder forms a triangle with the pass line.
      if (focus && team.side === focus.side && focus.action.fromId !== focus.action.toId) {
        const passer = team.players.find((p) => p.id === focus.action.fromId), receiver = team.players.find((p) => p.id === focus.action.toId);
        if (passer && receiver) {
          const a = toStadiumPoint(team.side, subZonePoint(subZoneFor(focus.action.fromZone, passer.group, focus.action.intent, 'from')));
          const b = toStadiumPoint(team.side, subZonePoint(subZoneFor(focus.action.toZone, receiver.group, focus.action.intent, 'to')));
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const supporter = drawable.filter((e) => e.p.group !== 'GK' && !e.p.injured && e.p.id !== passer.id && e.p.id !== receiver.id)
            .map((e) => ({ id: e.p.id, d: Math.hypot(baseAt(e.i).x - mid.x, baseAt(e.i).y - mid.y) }))
            .sort((x, y) => x.d - y.d)[0];
          if (supporter) targets.set(supporter.id, supportTrianglePoint(a, b, team.side));
        }
      }

      team.players.slice(0, 11).forEach((p, i) => {
        // Injured players who still hold a lineup slot are drawn faded in that slot, never as actors.
        const presentation = pitchInjuryPresentation(p);
        if (!presentation.drawn) return;
        wanted.add(p.id);
        let sprite = this.spriteById.get(p.id);
        const isNew = !sprite;
        if (!sprite) { sprite = this.makePlayerSprite(p, primary, secondary, swatch.number, team.side); this.spriteById.set(p.id, sprite); this.dotLayer.add(sprite); }
        // The match-day field is no longer capped at phone width. Scale the
        // presentation markers (not engine positions) with its actual canvas.
        // Tur 150: tokens start at 1.2 (≈25 px outer ring on a phone field, was ≈21 px) so they read at a glance.
        sprite.setScale(Phaser.Math.Clamp(this.logicalWidth() / 200, 1.2, 1.55));
        const slot = formation[i] ?? { x: 50, y: 50 };
        const base = toStadiumPoint(team.side, slot);
        const onBall = !p.injured && team.side === this.runtime.owner && p.id === holderId;
        const actionActor = !p.injured && (focus ? team.side === focus.side && (p.id === focus.action.fromId || p.id === focus.action.toId)
          : this.cueActors.includes(p.id) || (!this.cinematic && this.runtime.activeIds.includes(p.id)));
        // Fade only the token body; the medical cross stays fully opaque so it reads on the turf.
        for (const part of (sprite.getData('bodyParts') as Phaser.GameObjects.Components.Alpha[] | undefined) ?? []) {
          part.setAlpha(presentation.alpha);
        }
        (sprite.getData('injuryBadge') as Phaser.GameObjects.Container | undefined)?.setVisible(presentation.badge);
        sprite.setData('injured', presentation.badge);
        let position = targets.get(p.id) ?? pitchPlayerTarget(p.group, team.side, visualOwner === team.side, base, ballPoint, onBall, actionActor && team.side === visualOwner);
        if (focus && team.side === focus.side && actionActor) {
          const { action, phase, index } = focus;
          const samePlayer = action.fromId === action.toId;
          const isReceiver = !samePlayer && p.id === action.toId;
          const zone = isReceiver || (samePlayer && phase === 'flight') ? action.toZone : action.fromZone;
          // A carry inside one coarse region has no tracked metres; this small,
          // bounded shift is explicitly illustrative, not a new match action.
          const lateral = action.fromZone === action.toZone
            ? samePlayer ? (phase === 'flight' ? (index % 2 ? -2.4 : 2.4) : 0) : isReceiver ? 3 : -3
            : 0;
          // Finer 5×4 presentation grid: the actor's lane/band follows its role and the recorded intent.
          const anchor = toStadiumPoint(team.side, subZonePoint(subZoneFor(zone, p.group, action.intent, isReceiver ? 'to' : 'from')));
          // A receiver runs onto the pass line: in flight it moves to the lead point ahead of its feet.
          const runTo = isReceiver && phase === 'flight' ? leadPassPoint(anchor, team.side, action.intent) : anchor;
          position = pitchPossessionActorPosition(runTo, team.side, lateral);
        }
        const target = this.groundPoint(position.x, position.y);
        const oldTarget = sprite.getData('target') as Point | undefined;
        if (isNew || instant || this.reduceMotion) {
          this.tweens.killTweensOf(sprite);
          this.playerMotions.delete(p.id);
          sprite.setPosition(target.x, target.y);
          sprite.setData('target', target);
        } else if (!oldTarget || Math.abs(oldTarget.x - target.x) > 0.05 || Math.abs(oldTarget.y - target.y) > 0.05) {
          // Retarget only when the engine's desired position changes. Re-renders
          // and heatmap updates must not keep restarting an identical tween.
          this.tweens.killTweensOf(sprite);
          this.playerMotions.delete(p.id);
          sprite.setData('target', target);
          const duration = focus ? pitchPossessionPhaseMs(this.stepMs, focus.phase, this.possessionBackpass) : pitchTransitionMs(this.stepMs);
          const tween = this.tweens.add({ targets: sprite, x: target.x, y: target.y, duration, ease: 'Sine.inOut',
            onComplete: () => { if (this.playerMotions.get(p.id)?.tween === tween) this.playerMotions.delete(p.id); } });
          this.playerMotions.set(p.id, { tween, duration, possession: !!focus });
        }
        const label = sprite.getData('label') as Phaser.GameObjects.Text;
        const card = sprite.getData('card') as Phaser.GameObjects.Rectangle;
        const paletteKey = `${swatch.fill}:${swatch.outline}:${swatch.number}`;
        if (sprite.getData('paletteKey') !== paletteKey) {
          const disc = sprite.getData('disc') as Phaser.GameObjects.Shape;
          disc.setFillStyle(primary, 0.98).setStrokeStyle(1.35, secondary, 0.96);
          label.setColor(swatch.number).setStroke(swatch.number === '#182c24' ? '#fff5df' : '#14231b', 1.8);
          sprite.setData('paletteKey', paletteKey);
        }
        if (label) label.setText(p.kitNumber ? String(p.kitNumber) : p.name.split(' ').slice(-1)[0]?.slice(0, 1) ?? '•');
        if (card) card.setFillStyle(p.red ? 0xf04438 : 0xf7cd4b, p.red || p.yellow ? 1 : 0);
        if (sprite.getData('ringFitness') !== p.fitness) {
          this.drawFitnessRing(sprite.getData('ring') as Phaser.GameObjects.Graphics, p.fitness);
          sprite.setData('ringFitness', p.fitness);
        }
        const fatigueMark = sprite.getData('fatigueMark') as Phaser.GameObjects.Triangle | undefined;
        fatigueMark?.setAlpha(pitchFitnessBand(p.fitness) === 'tired' ? 1 : 0);

        const pressAura = sprite.getData('pressAura') as Phaser.GameObjects.Graphics;
        const pressActive = !!team.pressing && visualOwner !== team.side && ['ST', 'WG', 'AM'].includes(p.group);
        const pressMode = pressActive ? (this.reduceMotion ? 'static' : 'animated') : 'off';
        if (pressAura && sprite.getData('pressMode') !== pressMode) {
          this.tweens.killTweensOf(pressAura);
          pressAura.setVisible(pressActive).setScale(1).setAlpha(1);
          if (pressMode === 'animated') this.tweens.add({ targets: pressAura, scale: 1.18, alpha: 0.45, duration: 850, yoyo: true, repeat: -1 });
          sprite.setData('pressMode', pressMode);
        }
        const halo = sprite.getData('halodot') as Phaser.GameObjects.Arc;
        if (halo) {
          // The post-step owner can belong to a later restart or interception;
          // do not highlight that ownership over an earlier recorded route.
          const ownerFocus = onBall && !this.cinematic;
          const passer = !!focus && team.side === focus.side && p.id === focus.action.fromId;
          const receiver = !!focus && team.side === focus.side && p.id === focus.action.toId && !passer;
          const mode = passer ? 'passer' : receiver ? 'receiver' : ownerFocus ? 'owner' : actionActor ? 'actor' : 'off';
          const warm = passer || ownerFocus;
          // The breathing halo runs only while the match is live; pause and full time hold it still.
          const live = !this.reduceMotion && !this.presentationPaused && !this.completed;
          const focusMode = `${mode}:${live ? 'animated' : 'static'}`;
          if (sprite.getData('focusMode') !== focusMode) {
            this.tweens.killTweensOf(halo);
            halo.setScale(1).setAlpha(1);
            halo.setStrokeStyle(1.8, warm ? 0xffe98a : 0xbde8ff, warm ? 0.95 : actionActor ? 0.78 : 0);
            halo.setFillStyle(warm ? 0xf7c94b : 0x70c8ef, warm ? 0.12 : actionActor ? 0.09 : 0);
            if (mode !== 'off' && live) this.tweens.add({ targets: halo, scale: warm ? 1.3 : 1.18, alpha: 0.72, duration: 700, yoyo: true, repeat: -1 });
            sprite.setData('focusMode', focusMode);
          }
        }
      });
    };
    drawTeam(this.homeDots); drawTeam(this.awayDots);
    for (const [id, sprite] of this.spriteById) if (!wanted.has(id)) {
      this.tweens.killTweensOf([sprite, sprite.getData('halodot'), sprite.getData('pressAura')]);
      this.playerMotions.delete(id);
      sprite.destroy(); this.spriteById.delete(id);
    }
  }

  private groundPoint(x: number, y: number): Point {
    const { w, h, m } = this.dims();
    return { x: m + (x / 100) * (w - m * 2), y: m + (y / 100) * (h - m * 2) };
  }
  private setBallOpacity(alpha: number) {
    this.ballOpacity = Phaser.Math.Clamp(alpha, 0, 1);
    this.ball?.setAlpha(this.ballOpacity);
    this.ballDetail?.setAlpha(this.ballOpacity);
    this.shadow?.setAlpha(Math.max(0.10, 0.38 - this.ballLift / 105) * this.ballOpacity);
  }

  private setBall(x: number, y: number, z = 0, reposition = false) {
    if (this.ballPlaced && !reposition && !this.reduceMotion && !this.completed) {
      this.ballRotation += Math.hypot(x - this.ballGround.x, y - this.ballGround.y) / 4;
    } else if (this.reduceMotion) this.ballRotation = 0;
    this.ballPlaced = true;
    if (Math.hypot(x - this.ballGround.x, y - this.ballGround.y) > 0.5) this.ballHeading = Math.atan2(y - this.ballGround.y, x - this.ballGround.x);
    this.ballGround = { x, y };
    const lift = Phaser.Math.Clamp(z, 0, 36);
    this.ballLift = lift;
    const scale = (1 + lift / 100) * Phaser.Math.Clamp(this.logicalWidth() / 300, 1, 1.55);
    // Airborne: the ground shadow stays on the turf and shrinks/fades; the ball grows and brightens.
    const shadowScale = Phaser.Math.Clamp(1 - lift / 90, 0.55, 1);
    this.shadow.setPosition(x, y).setScale(shadowScale, shadowScale * 0.9).setAlpha(Math.max(0.08, 0.38 - lift / 110) * this.ballOpacity);
    this.ball.setPosition(x, y - lift).setScale(scale).setAlpha(this.ballOpacity)
      .setStrokeStyle(1.2 + lift / 30, lift > 0 ? 0xffffff : 0x17221a, lift > 0 ? Math.min(0.9, 0.5 + lift / 60) : 0.9);
    this.ballDetail.setPosition(x, y - lift).setScale(scale).setRotation(this.ballRotation).setAlpha(this.ballOpacity);
  }

  /** A chain may highlight only uniquely identifiable, active teammates. */
  private possessionActorAvailable(id: string, side: 'home' | 'away'): boolean {
    const team = side === 'home' ? this.homeDots : this.awayDots;
    const other = side === 'home' ? this.awayDots : this.homeDots;
    if (!team || !other || team.side !== side || other.side === side || !Array.isArray(team.players) || !Array.isArray(other.players)) return false;
    const active = (player: PitchPlayer) => player.id === id && !player.sentOff && !player.injured;
    return team.players.slice(0, 11).filter(active).length === 1 && !other.players.slice(0, 11).some(active);
  }

  private playablePossession(event: PitchEvent): PossessionTrace | null {
    const trace = event.possession;
    if (!validPossessionTrace(trace) || trace.side !== event.side || !Array.isArray(event.path)
        || event.path.length !== trace.path.length || event.path.some((zone, index) => zone !== trace.path[index])) return null;
    if (event.signal === 'backpass' && (trace.actions.length !== 1 || trace.actions[0].intent !== 'backpass'
        || !Array.isArray(event.actors) || event.actors.length !== 2
        || event.actors[0] !== trace.actions[0].fromId || event.actors[1] !== trace.actions[0].toId)) return null;
    const ids = new Set(trace.actions.flatMap((action) => [action.fromId, action.toId]));
    if ([...ids].some((id) => !this.possessionActorAvailable(id, trace.side) || !this.spriteById.get(id)?.active)) return null;
    return trace;
  }

  /** A team in possession is not necessarily a known active individual. */
  private knownCarrierId(): string | null {
    const { owner, ownerId } = this.runtime;
    const team = owner === 'home' ? this.homeDots : this.awayDots;
    const other = owner === 'home' ? this.awayDots : this.homeDots;
    if (!ownerId || !team || team.side !== owner) return null;
    const matches = team.players.slice(0, 11).filter((player) => player.id === ownerId && !player.sentOff && !player.injured);
    // A duplicated ID or an unavailable player cannot identify a safe carrier.
    if (matches.length !== 1 || other?.players.slice(0, 11).some((player) => player.id === ownerId && !player.sentOff && !player.injured)) return null;
    return ownerId;
  }

  private currentBallCarrier(): BallCarrier | null {
    const ownerId = this.knownCarrierId();
    if (!ownerId) return null;
    const sprite = this.spriteById.get(ownerId);
    return sprite?.active ? { key: `${this.runtime.owner}:${ownerId}`, side: this.runtime.owner, sprite } : null;
  }

  private carrierBallPoint(carrier: BallCarrier, atTarget = false): Point {
    const point = atTarget ? (carrier.sprite.getData('target') as Point | undefined) ?? carrier.sprite : carrier.sprite;
    const { w, h, m } = this.dims();
    return pitchCarriedBallPosition({ x: point.x, y: point.y }, carrier.side, w, h, m);
  }

  private followCarrier(carrier: BallCarrier, reposition = false) {
    const point = this.carrierBallPoint(carrier);
    if (Math.abs(this.ballGround.x - point.x) > 0.001 || Math.abs(this.ballGround.y - point.y) > 0.001 || this.ballLift !== 0) {
      this.setBall(point.x, point.y, 0, reposition);
    }
  }

  /** Rebase unrelated snapshots without drawing an unrecorded pass between them. */
  private fadeBallTo(relocate: () => void, complete: () => void, route: boolean) {
    const duration = pitchRepositionMs(this.stepMs);
    if (route) { this.routeRebasing = true; this.routeTweenMs = duration; }
    else this.ballMotionMs = duration;
    const outgoing = { alpha: this.ballOpacity };
    const fadeOut = this.tweens.add({ targets: outgoing, alpha: 0, duration: duration / 2, ease: 'Linear',
      onUpdate: () => this.setBallOpacity(outgoing.alpha),
      onComplete: () => {
        if (this.activeBallTween !== fadeOut) return;
        this.setBallOpacity(0);
        relocate();
        // Phaser may update a tween created from onComplete in the same frame.
        // Add the fade-in after its tween update so at least one rendered frame
        // is fully transparent even at 4× or after a delayed browser frame.
        this.events.once(Phaser.Scenes.Events.POST_UPDATE, () => {
          if (this.activeBallTween !== fadeOut) return;
          const nextDuration = pitchRepositionMs(this.stepMs);
          if (route) this.routeTweenMs = nextDuration;
          else this.ballMotionMs = nextDuration;
          const incoming = { alpha: 0 };
          const fadeIn = this.tweens.add({ targets: incoming, alpha: 1, duration: nextDuration / 2, ease: 'Linear',
            onUpdate: () => this.setBallOpacity(incoming.alpha),
            onComplete: () => {
              if (this.activeBallTween !== fadeIn) return;
              this.activeBallTween = null;
              this.ballMotionMs = 0;
              if (route) { this.routeRebasing = false; this.routeTweenMs = 0; }
              this.setBallOpacity(1);
              complete();
            },
          });
          this.activeBallTween = fadeIn;
        });
      },
    });
    this.activeBallTween = fadeOut;
  }

  private moveBallToRuntime(duration = pitchRepositionMs(this.stepMs)) {
    if (!this.ball || !this.shadow) return;
    const carrier = this.currentBallCarrier();
    const point = toStadiumPoint(this.runtime.owner, { x: this.runtime.x, y: this.runtime.y });
    const dest = carrier ? this.carrierBallPoint(carrier, true) : this.groundPoint(point.x, point.y);
    const targetKey = `${this.runtime.owner}:${this.runtime.ownerId ?? ''}:${dest.x}:${dest.y}:${carrier?.key ?? ''}`;
    if (targetKey === this.ballTargetKey && duration > 0) return;

    // A continuing carrier owns the displayed ball. Follow the same sprite,
    // not a second tween with a potentially different easing or speed.
    if (carrier && this.ballCarrierKey === carrier.key && duration > 0) {
      this.ballTargetKey = targetKey;
      if (!this.activeBallTween) this.followCarrier(carrier);
      return;
    }

    this.activeBallTween?.stop();
    this.activeBallTween = null;
    this.ballMotionMs = 0;
    this.ballCarrierKey = null;
    this.ballTargetKey = targetKey;
    const relocate = () => {
      const current = this.currentBallCarrier();
      if (current && current.key === carrier?.key) {
        this.ballCarrierKey = current.key;
        this.followCarrier(current, true);
      } else {
        this.setBall(dest.x, dest.y, 0, true);
      }
    };
    if (duration <= 0 || this.reduceMotion) {
      this.setBallOpacity(1);
      relocate();
      return;
    }
    const currentTarget = carrier ? this.carrierBallPoint(carrier) : dest;
    if (this.ballOpacity >= 0.999 && this.ballLift === 0
        && Math.hypot(this.ballGround.x - currentTarget.x, this.ballGround.y - currentTarget.y) <= 2) {
      relocate();
      return;
    }

    // Runtime z describes the previous coarse action, not a path from the
    // preceding snapshot. Only a saved event route can justify a visible
    // flight; otherwise use a neutral fade to the current owner or zone.
    this.fadeBallTo(relocate, () => {}, false);
  }

  /** Gol anında golü atana en yakın 3 takım arkadaşı ~300 ms ona doğru koşar, sonra yerine döner (hareket açıkken). */
  private celebrateGoal(side: 'home' | 'away', scorerId: string | undefined) {
    const scorer = scorerId ? this.spriteById.get(scorerId) : undefined;
    if (!scorer?.active) return;
    const dist = (s: Phaser.GameObjects.Container) => Phaser.Math.Distance.Between(s.x, s.y, scorer.x, scorer.y);
    const mates = [...this.spriteById.values()]
      .filter((s) => s !== scorer && s.active && s.getData('side') === side && s.getData('group') !== 'GK' && this.tweens.getTweensOf(s).length === 0)
      .sort((a, b) => dist(a) - dist(b))
      .slice(0, 3);
    for (const mate of mates) {
      this.tweens.add({ targets: mate, x: mate.x + (scorer.x - mate.x) * 0.22, y: mate.y + (scorer.y - mate.y) * 0.22,
        duration: 300, yoyo: true, hold: 120, ease: 'Sine.inOut' });
    }
  }

  /** Gol veya kart anında oyuncunun üstünde sade bir yayın bandı (1,5 sn). Oyun alanını kapatmaz; ad ve forma no gerçek kayıttan gelir. */
  private drawPlayerBand(sprite: Phaser.GameObjects.Container, label: string, color: number, reduced: boolean) {
    const kit = sprite.getData('kitNumber') as number | null;
    const surname = String(sprite.getData('playerName') ?? '').split(' ').slice(-1)[0] ?? '';
    const text = this.add.text(0, 0, `${kit ? `#${kit} ` : ''}${surname} · ${label}`, {
      fontFamily: 'system-ui, sans-serif', fontSize: '9px', fontStyle: '800', color: '#fff9ed',
    }).setOrigin(0.5).setResolution(this.pixelScale);
    const width = Math.min(this.logicalWidth() - 16, text.width + 16);
    const plate = this.add.rectangle(0, 0, width, 15, 0x102820, 0.92).setStrokeStyle(1, color, 0.95);
    const lift = 24 * Phaser.Math.Clamp(this.logicalWidth() / 300, 1, 1.55);
    const band = this.trackCue(this.add.container(sprite.x, sprite.y - lift, [plate, text]).setDepth(8.4).setData('cueKind', 'player-band'));
    const total = 1500;
    if (reduced) { this.time.delayedCall(total, () => { if (band.active) band.destroy(); }); return; }
    band.setAlpha(0);
    this.tweens.add({ targets: band, alpha: 1, duration: 140, ease: 'Sine.out' });
    this.tweens.add({ targets: band, alpha: 0, delay: total - 260, duration: 260, onComplete: () => { if (band.active) band.destroy(); } });
  }

  /** A brief net ripple on the goal actually scored, not a new match event. */
  private drawGoalNet(side: 'home' | 'away') {
    const { w, h, m } = this.dims();
    const top = side === 'home';
    const goalY = top ? m - 5 : h - m;
    const dir = top ? -1 : 1;
    const left = w / 2 - w * 0.12, right = w / 2 + w * 0.12;
    const net = this.trackCue(this.add.graphics().setDepth(3.2).setData('cueKind', 'goal-net').setData('goalSide', side).setData('goalY', goalY));
    // Ripple: the strands swing with a decaying sine wave, then settle back.
    const draw = (t: number) => {
      const amp = 3.2 * (1 - t);
      net.clear().lineStyle(0.8, 0xfff1c7, 0.8);
      for (let x = left + 6; x < right; x += 8) {
        net.beginPath().moveTo(x, goalY);
        for (let k = 1; k <= 5; k++) net.lineTo(x + Math.sin(t * Math.PI * 6 + k * 0.9) * amp * (k / 5), goalY + dir * k);
        net.strokePath();
      }
      net.lineBetween(left, goalY + dir * 2.5 + Math.sin(t * Math.PI * 6) * amp * 0.3, right, goalY + dir * 2.5);
    };
    draw(0);
    const wave = { t: 0 };
    this.tweens.add({ targets: wave, t: 1, duration: Phaser.Math.Clamp(this.stepMs * 3, 600, 1100), ease: 'Sine.out', onUpdate: () => draw(wave.t),
      onComplete: () => this.tweens.add({ targets: net, alpha: 0, duration: 260, onComplete: () => net.destroy() }) });
    // LED strip wave in the scoring side's colour, sweeping along the top margin.
    const color = teamHex(side === 'home' ? this.homeDots : this.awayDots, 0xf6c653);
    const sweep = this.trackCue(this.add.rectangle(m, m * 0.28, 8, 2.2, color, 0.95).setDepth(3.3).setData('cueKind', 'led-wave'));
    this.tweens.add({ targets: sweep, x: w - m, alpha: 0, duration: 720, ease: 'Sine.out', onComplete: () => sweep.destroy() });
    // Brief, restrained camera push-in; reduced motion never reaches this method.
    const cam = this.cameras.main;
    cam.zoomTo(this.pixelScale * 1.035, 220, 'Sine.easeOut');
    this.time.delayedCall(260, () => cam.zoomTo(this.pixelScale, 420, 'Sine.easeInOut'));
  }

  /** One compact on-pitch caption; the accessible event text remains in the feed. */
  private drawCueBadge(look: CueLook | null, reduced: boolean) {
    this.clearBadge();
    if (!look) return;
    const { w, h } = this.dims();
    const text = this.add.text(4, 0, look.label, {
      fontFamily: 'system-ui, sans-serif', fontSize: '10px', fontStyle: '900', color: '#fff9ed',
    }).setOrigin(0.5).setResolution(this.pixelScale);
    const width = Math.min(w - 20, text.width + 32);
    const plate = this.add.rectangle(0, 0, width, 22, 0x102820, 0.94).setStrokeStyle(1.2, look.color, 0.95);
    const dot = this.add.circle(-width / 2 + 9, 0, 2.6, look.color, 1);
    const badge = this.trackCue(this.add.container(w / 2, h - 23, [plate, dot, text]).setDepth(8)
      .setData('cueKind', 'badge').setData('badgeKind', look.kind));
    this.cueBadge = badge;
    const duration = pitchBadgeMs(this.stepMs);
    const finish = () => { if (this.cueBadge === badge) this.cueBadge = null; badge.destroy(); };
    if (reduced) {
      // A static, temporary label conveys the same information without motion.
      const timer = this.time.delayedCall(duration, () => { if (this.badgeTimer === timer) this.badgeTimer = null; finish(); });
      this.badgeTimer = timer;
    } else {
      this.tweens.add({ targets: badge, y: badge.y - 3, alpha: 0, delay: Math.round(duration * 0.58),
        duration: Math.round(duration * 0.42), ease: 'Sine.out', onComplete: finish });
    }
  }

  /** The faint line is the saved route; the brighter line follows the ball. */
  private drawRecordedTrail(points: Point[], color: number, progress: number) {
    this.trailProgress = Phaser.Math.Clamp(progress, 0, 1);
    this.trail.clear().setAlpha(1);
    if (points.length > 1) {
      // Bowed presentation curve through the recorded zone centres only.
      const samples = pitchCurveSamples(points, 8, 0.1);
      const position = this.trailProgress * (samples.length - 1);
      const segment = Math.min(samples.length - 2, Math.floor(position));
      const t = position - segment;
      const head = { x: samples[segment].x + (samples[segment + 1].x - samples[segment].x) * t, y: samples[segment].y + (samples[segment + 1].y - samples[segment].y) * t };
      this.trail.lineStyle(3.4, color, 0.16).beginPath().moveTo(samples[0].x, samples[0].y);
      samples.slice(1).forEach((point) => this.trail.lineTo(point.x, point.y));
      this.trail.strokePath();
      this.trail.lineStyle(2.4, color, 0.88).beginPath().moveTo(samples[0].x, samples[0].y);
      for (let i = 1; i <= segment; i++) this.trail.lineTo(samples[i].x, samples[i].y);
      this.trail.lineTo(head.x, head.y);
      this.trail.strokePath();
      const arrow = pitchArrowHead(samples[Math.max(0, segment - 1)], head, 5.5);
      if (arrow.length) this.trail.fillStyle(color, 0.92).fillPoints(arrow, true);
    }
    this.trail.fillStyle(color, 0.7);
    points.forEach((point) => this.trail.fillCircle(point.x, point.y, 1.7));
  }

  private fadeRecordedTrail(version: number, reduced: boolean) {
    const clear = () => { if (version === this.trailVersion) this.trail.clear().setAlpha(1); };
    if (reduced) this.time.delayedCall(350, clear);
    else this.tweens.add({ targets: this.trail, alpha: 0, delay: Math.min(180, this.stepMs * 0.3),
      duration: Phaser.Math.Clamp(this.stepMs * 0.8, 120, 420), onComplete: clear });
  }

  /** Pulse only at a recorded zone, after the ball reaches it. */
  private drawArrival(point: Point, look: CueLook | null, reduced: boolean) {
    if (!look || !['press', 'backpass', 'goal', 'save', 'card', 'red-card', 'chance', 'woodwork', 'clearance', 'free-kick'].includes(look.kind)) return;
    const inward = look.kind === 'press' || look.kind === 'save';
    const ring = this.trackCue(this.add.circle(point.x, point.y, 7, look.color, 0).setStrokeStyle(2, look.color, 0.95).setDepth(5)
      .setData('cueKind', `arrival-${look.kind}`).setData('origin', { ...point }));
    if (reduced) {
      this.time.delayedCall(350, () => ring.destroy());
      return;
    }
    ring.setScale(inward ? 1.8 : 1);
    const duration = Phaser.Math.Clamp(this.stepMs * 1.25, 220, 650);
    this.tweens.add({ targets: ring, scale: inward ? 0.85 : look.kind === 'goal' ? 2.9 : 2,
      alpha: 0, duration, ease: 'Cubic.out', onComplete: () => ring.destroy() });
    if (look.kind === 'goal') {
      const echo = this.trackCue(this.add.circle(point.x, point.y, 5, look.color, 0).setStrokeStyle(1.2, look.color, 0.65).setDepth(5)
        .setData('cueKind', 'arrival-goal-echo').setData('origin', { ...point }));
      this.tweens.add({ targets: echo, scale: 2.3, alpha: 0, delay: 55, duration: Math.max(180, duration * 0.8), onComplete: () => echo.destroy() });
    }
    if (look.kind === 'clearance') {
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI * i / 2;
        const dust = this.trackCue(this.add.circle(point.x, point.y, 1.5, look.color, 0.9).setDepth(6).setData('cueKind', 'clearance-spark'));
        this.tweens.add({ targets: dust, x: point.x + Math.cos(angle) * 12, y: point.y + Math.sin(angle) * 12,
          alpha: 0, duration: Math.min(400, duration), ease: 'Cubic.out', onComplete: () => dust.destroy() });
      }
    }
    if (look.kind === 'press') {
      const second = this.trackCue(this.add.circle(point.x, point.y, 7, look.color, 0).setStrokeStyle(1.2, look.color, 0.7).setDepth(5).setData('cueKind', 'arrival-press-2'));
      this.tweens.add({ targets: second, scale: 0.9, alpha: 0, delay: 110, duration, ease: 'Cubic.out', onComplete: () => second.destroy() });
    }
    if (look.kind === 'woodwork') {
      // Post ping: a short white flash on the frame, plus the camera nudge below.
      const flash = this.trackCue(this.add.circle(point.x, point.y, 4, 0xffffff, 0.95).setDepth(5.4).setData('cueKind', 'woodwork-flash'));
      this.tweens.add({ targets: flash, scale: 2.4, alpha: 0, duration: 200, ease: 'Quad.out', onComplete: () => flash.destroy() });
      this.cameras.main.shake(120, 0.002);
    }
    if (look.kind === 'chance' || look.kind === 'goal' || look.kind === 'woodwork') this.drawStrikeStreak(point, look.color);
  }

  /** Tapering speed streak behind a shot, along the ball's last movement direction. */
  private drawStrikeStreak(point: Point, color: number) {
    const back = this.ballHeading + Math.PI;
    const streak = this.trackCue(this.add.graphics().setDepth(4.7).setData('cueKind', 'strike-streak'));
    for (const [length, width, alpha] of [[20, 2.8, 0.55], [13, 1.8, 0.4], [7, 1.0, 0.25]]) {
      streak.lineStyle(width, color, alpha).lineBetween(point.x, point.y, point.x + Math.cos(back) * length, point.y + Math.sin(back) * length);
    }
    this.tweens.add({ targets: streak, alpha: 0, duration: 260, ease: 'Sine.out', onComplete: () => streak.destroy() });
  }

  /** Only the active pass is drawn: older and future links do not clutter the pitch. */
  private drawPossessionTrail(from: Point, to: Point, color: number, calm = false) {
    this.trail.clear().setAlpha(1);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 1) return;
    const samples = pitchCurveSamples([from, to], 10, calm ? 0.05 : 0.12);
    this.trail.lineStyle(4, color, calm ? 0.1 : 0.17).beginPath().moveTo(samples[0].x, samples[0].y);
    samples.slice(1).forEach((point) => this.trail.lineTo(point.x, point.y));
    this.trail.strokePath();
    this.trail.lineStyle(1.6, color, calm ? 0.5 : 0.78).beginPath().moveTo(samples[0].x, samples[0].y);
    samples.slice(1).forEach((point) => this.trail.lineTo(point.x, point.y));
    this.trail.strokePath();
    const arrow = pitchArrowHead(samples[samples.length - 3], to, 6);
    if (arrow.length) this.trail.fillStyle(color, calm ? 0.5 : 0.86).fillPoints(arrow, true);
  }

  /** On a recorded save the nearest goalkeeper dips toward the shot's arrival point.
   * Only the disc moves, as presentation; the engine position is unchanged. */
  private keeperReaction(point: Point, reduced: boolean) {
    if (reduced) return;
    let best: { sprite: Phaser.GameObjects.Container; dist: number } | null = null;
    for (const team of [this.homeDots, this.awayDots]) {
      if (!team) continue;
      for (const p of team.players.slice(0, 11)) {
        if (p.group !== 'GK' || p.sentOff || p.injured) continue;
        const sprite = this.spriteById.get(p.id);
        if (!sprite?.active) continue;
        const dist = Math.hypot(sprite.x - point.x, sprite.y - point.y);
        if (!best || dist < best.dist) best = { sprite, dist };
      }
    }
    if (!best) return;
    const { sprite } = best as { sprite: Phaser.GameObjects.Container };
    if (!sprite.getData('disc')) return;
    const shift = Phaser.Math.Clamp((point.x - sprite.x) / Math.max(0.1, sprite.scaleX), -9, 9);
    // The whole token leans toward the ball together; contact shadow and halos stay put.
    const body = sprite.list.filter((child) => child !== sprite.list[0] && child !== sprite.getData('halodot') && child !== sprite.getData('pressAura'));
    const duration = Phaser.Math.Clamp(this.stepMs * 0.7, 140, 320);
    this.tweens.killTweensOf(body);
    this.tweens.add({ targets: body, x: `+=${shift}`, duration, yoyo: true, ease: 'Sine.out' });
    // Impact ring at the save point, then a short exit spit away from the keeper.
    const impact = this.trackCue(this.add.circle(point.x, point.y, 3, 0xfff6dd, 0.9).setStrokeStyle(1.4, 0xfff6dd, 0.9).setDepth(5.2).setData('cueKind', 'keeper-impact'));
    this.tweens.add({ targets: impact, scale: 3.2, alpha: 0, duration: duration + 120, ease: 'Cubic.out', onComplete: () => impact.destroy() });
    const outward = point.x >= sprite.x ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const spit = this.trackCue(this.add.circle(point.x, point.y, 1.5 - i * 0.3, 0xffffff, 0.8 - i * 0.2).setDepth(4.9).setData('cueKind', 'keeper-spit'));
      this.tweens.add({ targets: spit, x: point.x + outward * (10 + i * 4), y: point.y - 3 + i * 2, alpha: 0, delay: i * 40, duration: duration + 80, ease: 'Sine.out', onComplete: () => spit.destroy() });
    }
  }

  /**
   * Close-up on a critical recorded moment: zoom 1.18× toward the event point, with
   * a soft spot (darkened surround). Presentation only; motion is never triggered
   * under reduced motion (the caller checks it), and the camera is restored after.
   */
  private criticalCloseUp(at: Point) {
    this.cancelCriticalCloseUp();
    const cam = this.cameras.main;
    const base = { z: cam.zoom, sx: cam.scrollX, sy: cam.scrollY };
    const zoomTo = this.pixelScale * 1.18;
    // The close-up view centres on the event but stays inside the view that was already visible.
    const baseW = cam.width / base.z, baseH = cam.height / base.z;
    const viewW = cam.width / zoomTo, viewH = cam.height / zoomTo;
    const target = {
      sx: Phaser.Math.Clamp(at.x - viewW / 2, base.sx, base.sx + Math.max(0, baseW - viewW)),
      sy: Phaser.Math.Clamp(at.y - viewH / 2, base.sy, base.sy + Math.max(0, baseH - viewH)),
    };
    const total = Phaser.Math.Clamp(this.stepMs * 0.9, 260, 700);
    const inMs = Math.round(total * 0.35), holdMs = Math.round(total * 0.3), outMs = total - inMs - holdMs;
    const spot = this.trackCue(this.add.graphics().setDepth(3.4).setData('cueKind', 'critical-spot'));
    // Concentric darkening rings outside a soft circle: the event point stays bright.
    const wide = 1400;
    [30, 52, 78].forEach((radius) => { spot.lineStyle(wide, 0x03100c, 0.1).strokeCircle(at.x, at.y, radius + wide / 2); });
    spot.setAlpha(0);
    const session: { cam: Phaser.Cameras.Scene2D.Camera; base: { z: number; sx: number; sy: number }; spot: Phaser.GameObjects.Graphics; tweens: Phaser.Tweens.Tween[]; timer: Phaser.Time.TimerEvent | null } =
      { cam, base, spot, tweens: [], timer: null };
    this.closeUp = session;
    const zoom = { t: 0 };
    session.tweens.push(this.tweens.add({ targets: zoom, t: 1, duration: inMs, ease: 'Sine.out', onUpdate: () => {
      if (this.closeUp !== session) return;
      cam.setZoom(base.z + (zoomTo - base.z) * zoom.t);
      cam.setScroll(base.sx + (target.sx - base.sx) * zoom.t, base.sy + (target.sy - base.sy) * zoom.t);
      spot.setAlpha(zoom.t);
    } }));
    session.timer = this.time.delayedCall(inMs + holdMs, () => {
      if (this.closeUp !== session) return;
      const back = { t: 0 };
      session.tweens.push(this.tweens.add({ targets: back, t: 1, duration: outMs, ease: 'Sine.inOut', onUpdate: () => {
        if (this.closeUp !== session) return;
        cam.setZoom(zoomTo + (base.z - zoomTo) * back.t);
        cam.setScroll(target.sx + (base.sx - target.sx) * back.t, target.sy + (base.sy - target.sy) * back.t);
        spot.setAlpha(1 - back.t);
      }, onComplete: () => { if (this.closeUp === session) this.cancelCriticalCloseUp(); } }));
    });
  }

  /** Ends any close-up at once: a resize, reduced motion or the next recorded event must never leave the camera zoomed. */
  private cancelCriticalCloseUp() {
    const session = this.closeUp;
    if (!session) return;
    this.closeUp = null;
    for (const tween of session.tweens) tween.remove();
    session.timer?.remove(false);
    if (session.spot.active) session.spot.destroy();
    this.applyCameraBase();
  }

  /** How the possession ended, from recorded facts only: the credited defender is ringed
   * after a turnover, a blocker is ringed with a burst at the block point, and a foul is a
   * plain marker at the final zone. Actors on the attacking side are never ringed as defenders. */
  private drawTerminalCue(trace: PossessionTrace, at: Point, reduced: boolean) {
    const cue = pitchTerminalCue(trace.terminal);
    if (cue.kind === 'none') return;
    const ms = Phaser.Math.Clamp(this.stepMs * 0.9, 260, 700);
    const retire = (object: Phaser.GameObjects.Graphics, duration: number) => {
      if (reduced) { this.time.delayedCall(duration, () => object.destroy()); return; }
      this.tweens.add({ targets: object, alpha: 0, duration, ease: 'Sine.out', onComplete: () => object.destroy() });
    };
    if (cue.kind === 'foul') {
      const mark = this.trackCue(this.add.graphics().setDepth(3.05).setData('cueKind', 'foul-mark'));
      mark.lineStyle(2, 0xf7cd4b, 0.95).strokePoints([
        { x: at.x, y: at.y - 6 }, { x: at.x + 6, y: at.y }, { x: at.x, y: at.y + 6 }, { x: at.x - 6, y: at.y }, { x: at.x, y: at.y - 6 },
      ], false);
      retire(mark, ms);
      return;
    }
    const actor = this.spriteById.get(cue.actorId);
    if (!actor?.active || actor.getData('side') === trace.side) return;
    if (cue.kind === 'block') {
      const burst = this.trackCue(this.add.graphics().setDepth(3.05).setData('cueKind', 'block-burst'));
      burst.lineStyle(2.2, 0xf5f4e7, 0.92).strokeCircle(at.x, at.y, reduced ? 9 : 3);
      if (!reduced) this.tweens.add({ targets: burst, scaleX: 3, scaleY: 3, duration: ms, ease: 'Sine.out' });
      retire(burst, ms);
    }
    const ring = this.trackCue(this.add.graphics().setDepth(3.02).setPosition(actor.x, actor.y).setData('cueKind', 'defense-ring'));
    ring.lineStyle(2.2, 0xffd166, 0.92).strokeCircle(0, 0, 15.5);
    retire(ring, ms);
  }

  /** Animate the engine's successful actor-to-actor actions, not a guessed
   * chain from the unordered activeIds or a subsequent runtime snapshot. */
  private playPossession(trace: PossessionTrace, ev: PitchEvent, look: CueLook | null, goalOnArrival: boolean, trailVersion: number) {
    this.cinematic = true;
    this.possessionBackpass = trace.actions.length === 1 && trace.actions[0].intent === 'backpass';
    this.routePointCount = trace.path.length;
    this.routeSegmentMs = pitchPossessionSegmentMs(this.stepMs, this.possessionBackpass);
    const color = trailTone(look, 0xf5f4e7);
    const actorBall = (id: string): Point | null => {
      const sprite = this.spriteById.get(id);
      if (!sprite?.active) return null;
      const { w, h, m } = this.dims();
      return pitchCarriedBallPosition({ x: sprite.x, y: sprite.y }, trace.side, w, h, m);
    };
    const cancel = () => {
      this.clearAnimatedCues();
      this.drawPlayers(true);
      this.moveBallToRuntime(0);
    };
    const finish = () => {
      const last = { ...this.ballGround };
      this.trailProgress = 1;
      this.drawArrival(last, look, false);
      this.drawTerminalCue(trace, last, this.reduceMotion);
      if (ev.kind === 'save') this.keeperReaction(last, this.reduceMotion);
      this.fadeRecordedTrail(trailVersion, false);
      if (ev.kind === 'goal' && !this.reduceMotion && !this.completed) this.drawGoalNet(trace.side);
      if (goalOnArrival) this.drawCueBadge(look, false);
      this.resolveCue();
      this.cinematic = false;
      this.activeBallTween = null;
      this.routeTweenMs = 0;
      this.possessionFocus = null;
      this.possessionBackpass = false;
      this.ballTargetKey = '';
      this.drawPlayers();
      this.moveBallToRuntime();
    };
    const playAction = (index: number) => {
      if (index >= trace.actions.length) {
        // A recorded shot is set up for 100–150 ms with the ball at the shooter's feet before the strike shows.
        const prep = trace.terminal?.kind === 'shot' ? pitchShotPrepMs(this.stepMs) : 0;
        if (prep > 0) this.time.delayedCall(prep, finish); else finish();
        return;
      }
      const action = trace.actions[index];
      if (!this.possessionActorAvailable(action.fromId, trace.side) || !this.possessionActorAvailable(action.toId, trace.side)
          || !actorBall(action.fromId) || !actorBall(action.toId)) { cancel(); return; }
      this.possessionFocus = { side: trace.side, action, index, phase: 'align' };
      this.routeSegmentMs = pitchPossessionSegmentMs(this.stepMs, this.possessionBackpass);
      this.trail.clear().setAlpha(1);
      this.trailProgress = index / trace.actions.length;
      this.drawPlayers(); // both actors move to illustrative points in the recorded regions
      const align = () => {
        const proxy = { t: 0 };
        this.routeTweenMs = pitchPossessionPhaseMs(this.stepMs, 'align', this.possessionBackpass);
        const tween = this.tweens.add({ targets: proxy, t: 1, duration: this.routeTweenMs, ease: 'Linear', onUpdate: () => {
          if (this.activeBallTween !== tween) return;
          const point = actorBall(action.fromId);
          if (point) this.setBall(point.x, point.y);
        }, onComplete: () => {
          if (this.activeBallTween !== tween) return;
          this.activeBallTween = null;
          const start = actorBall(action.fromId), end = actorBall(action.toId);
          if (!start || !end || !this.possessionFocus) { cancel(); return; }
          this.possessionFocus = { ...this.possessionFocus, phase: 'flight' };
          // A recorded carry keeps the ball at the same player's feet; a pass
          // leaves the passer and arrives at the actual recorded receiver.
          const carry = action.fromId === action.toId;
          const carrier = carry ? this.spriteById.get(action.fromId) : undefined;
          const carrierStart = carrier ? { x: carrier.x, y: carrier.y } : undefined;
          this.drawPlayers();
          const carrierTarget = carrier?.getData('target') as Point | undefined;
          if (carrier) {
            // Move carrier and ball from one proxy, so neither can get ahead
            // of the other when speed changes or a frame is delayed.
            this.tweens.killTweensOf(carrier);
            this.playerMotions.delete(action.fromId);
          }
          const flight = { t: 0 };
          const paint = () => {
            const eased = Phaser.Math.Easing.Sine.InOut(flight.t);
            if (carrier && carrierStart && carrierTarget) carrier.setPosition(
              carrierStart.x + (carrierTarget.x - carrierStart.x) * eased,
              carrierStart.y + (carrierTarget.y - carrierStart.y) * eased,
            );
            const point = carry ? actorBall(action.fromId) : {
              x: start.x + (end.x - start.x) * eased, y: start.y + (end.y - start.y) * eased,
            };
            if (!point) return;
            this.setBall(point.x, point.y);
            this.trailProgress = (index + eased) / trace.actions.length;
            if (!carry) this.drawPossessionTrail(start, point, color, this.possessionBackpass);
          };
          const half = (target: 0.5 | 1) => {
            this.possessionFlightPart = 0.5;
            // A carry alternates longer and shorter touches; a pass keeps its single-flight timing.
            const rhythm = carry ? pitchCarryRhythmMs(100, index) / 100 : 1;
            this.routeTweenMs = pitchPossessionPhaseMs(this.stepMs, 'flight', this.possessionBackpass) * 0.5 * rhythm;
            const ballTween = this.tweens.add({ targets: flight, t: target, duration: this.routeTweenMs, ease: 'Linear', onUpdate: () => {
              if (this.activeBallTween === ballTween) paint();
            }, onComplete: () => {
              if (this.activeBallTween !== ballTween) return;
              flight.t = target;
              paint();
              if (target === 0.5) {
                // Even on a delayed device, render the real interpolated
                // midpoint before starting the second half of this pass.
                this.events.once(Phaser.Scenes.Events.POST_UPDATE, () => {
                  if (this.activeBallTween !== ballTween) return;
                  this.activeBallTween = null;
                  half(1);
                });
                return;
              }
              this.activeBallTween = null;
              this.possessionFlightPart = 1;
              const arrival = actorBall(action.toId);
              if (!arrival) { cancel(); return; }
              this.setBall(arrival.x, arrival.y);
              this.trailProgress = (index + 1) / trace.actions.length;
              if (!carry) {
                const ring = this.trackCue(this.add.circle(arrival.x, arrival.y, 5, 0xbde8ff, 0)
                  .setStrokeStyle(1.3, 0xbde8ff, 0.85).setDepth(4.8).setData('cueKind', 'arrival-pass'));
                this.tweens.add({ targets: ring, scale: 1.9, alpha: 0, duration: Math.max(100, this.routeSegmentMs), onComplete: () => ring.destroy() });
              }
              playAction(index + 1);
            } });
            this.activeBallTween = ballTween;
          };
          half(0.5);
        } });
        this.activeBallTween = tween;
      };
      if (index === 0) {
        // The previous snapshot can be unrelated. Move invisibly to the real
        // first actor, rather than drawing an invented link between possessions.
        this.fadeBallTo(() => {
          const point = actorBall(action.fromId);
          if (point) this.setBall(point.x, point.y, 0, true);
        }, align, true);
      } else align();
    };
    playAction(0);
  }

  private processEvent(ev: PitchEvent) {
    if (this.completed) return;
    this.lastPresentedPossessionActions = 0;
    this.cancelCriticalCloseUp();
    this.resolveCue();
    this.pendingCueSequence = ev.sequence;
    this.clearPreviousEffects();
    const reduced = this.reduceMotion || !!ev.reduceMotion;
    // Only bounded, complete saved zone centres form a route. In particular, a
    // goal does not record which point on the goal line the ball crossed.
    const validPath = (ev.side === 'home' || ev.side === 'away') && Array.isArray(ev.path) && ev.path.length > 0 && ev.path.length <= 12
      && ev.path.every((zone) => typeof zone === 'string' && Object.prototype.hasOwnProperty.call(ZONE_XY, zone));
    const actors = Array.isArray(ev.actors) && ev.actors.every((actor) => typeof actor === 'string') ? ev.actors : [];
    const pts: Point[] = validPath ? ev.path!.map((zone) => {
      const stadium = toStadiumPoint(ev.side!, ZONE_XY[zone]);
      return this.groundPoint(stadium.x, stadium.y);
    }) : [];
    const signal = ev.kind === 'info' && validPath && (
      (ev.signal === 'press' && pts.length === 1 && actors.length === 1)
      || (ev.signal === 'backpass' && pts.length === 2 && actors.length === 2 && actors[0] !== actors[1])
    ) ? ev.signal : undefined;
    const look = cueLook(ev, signal);
    // Do not announce a goal while its recorded route is still being drawn.
    const goalOnArrival = ev.kind === 'goal' && pts.length > 1 && !reduced;
    if (goalOnArrival) this.clearBadge(); else this.drawCueBadge(look, reduced);
    this.cueActors = actors;
    this.drawPlayers();
    if (!reduced && ev.kind === 'goal' && (ev.side === 'home' || ev.side === 'away')) this.celebrateGoal(ev.side, actors[0]);
    if (ev.kind === 'goal' || ev.kind === 'card') {
      const bandSprite = actors[0] ? this.spriteById.get(actors[0]) : undefined;
      if (bandSprite?.active) this.drawPlayerBand(bandSprite, ev.kind === 'goal' ? 'GOL' : 'KART', look?.color ?? 0xf6c653, reduced);
    }
    const slowMotionCue = ev.kind === 'goal' || ev.kind === 'save' || ev.actionType === 'shot' || ev.actionType === 'volley' || ev.actionType === 'woodwork';
    if (slowMotionCue && !reduced && this.criticalFocus && pts.length > 0) {
      this.criticalCloseUp(pts[pts.length - 1]);
    } else if (slowMotionCue && !reduced) {
      const cam = this.cameras.main;
      this.tweens.killTweensOf(cam); cam.setZoom(this.pixelScale);
      this.tweens.add({ targets: cam, zoom: this.pixelScale * 1.05, duration: Phaser.Math.Clamp(this.stepMs * 0.55, 90, 280), yoyo: true, ease: 'Sine.inOut' });
    }
    if (!reduced && (ev.actionType === 'brawl' || ev.brawl)) this.cameras.main.shake(140, 0.002);
    if (!reduced && ev.actionType === 'free_kick' && (ev.side === 'home' || ev.side === 'away')) {
      // Duran top: the attacking side's free outfielders settle into the box for 250–350 ms.
      const side = ev.side;
      this.setPieceSide = side;
      this.drawPlayers();
      this.time.delayedCall(pitchSetPieceMs(this.stepMs), () => { if (this.setPieceSide === side) { this.setPieceSide = null; this.drawPlayers(); } });
    }
    // A restart does not record the existence or positions of a defensive wall.
    // A text-only event never invents a route or interrupts a ball in flight.
    if (!pts.length) {
      if (ev.kind === 'goal' && (ev.side === 'home' || ev.side === 'away') && !reduced && !this.completed) this.drawGoalNet(ev.side);
      this.resolveCue();
      return;
    }
    const last = pts[pts.length - 1];
    const possession = !reduced ? this.playablePossession(ev) : null;
    const trailColor = trailTone(look, 0xf4f3e8);
    const trailVersion = ++this.trailVersion;
    this.tweens.killTweensOf(this.trail);
    this.drawRecordedTrail(pts, trailColor, reduced ? 1 : 0);

    this.cancelBallAnimation(false);
    if (possession) {
      this.lastPresentedPossessionActions = possession.actions.length;
      this.trail.clear();
      this.playPossession(possession, ev, look, goalOnArrival, trailVersion);
      return;
    }
    if (reduced) {
      this.setBallOpacity(1);
      this.setBall(last.x, last.y, 0, true);
      this.drawArrival(last, look, true);
      // Reduced motion skips the route but still shows the recorded ending as a static mark.
      const endingTrace = this.playablePossession(ev);
      if (endingTrace) this.drawTerminalCue(endingTrace, last, true);
      this.fadeRecordedTrail(trailVersion, true);
      this.resolveCue();
      return;
    }
    this.cinematic = true;
    this.drawPlayers(); // suppress the later runtime owner's halo during this route
    this.routePointCount = pts.length;
    this.routeDramatic = slowMotionCue;
    this.routeBackpass = signal === 'backpass';
    this.routeSegmentMs = pitchRouteSegmentMs(this.stepMs, pts.length, slowMotionCue, this.routeBackpass);
    const moveSegment = (index: number) => {
      if (index >= pts.length) {
        this.drawRecordedTrail(pts, trailColor, 1);
        this.drawArrival(last, look, false);
        if (ev.kind === 'save') this.keeperReaction(last, this.reduceMotion);
        this.fadeRecordedTrail(trailVersion, false);
        // The net is a symbolic reaction to a recorded goal, not a ball coordinate.
        if (ev.kind === 'goal' && (ev.side === 'home' || ev.side === 'away') && !this.reduceMotion && !this.completed) this.drawGoalNet(ev.side);
        if (goalOnArrival) this.drawCueBadge(look, false);
        this.resolveCue();
        this.cinematic = false;
        this.activeBallTween = null;
        this.routeTweenMs = 0;
        this.ballTargetKey = '';
        this.drawPlayers();
        this.moveBallToRuntime(); // pick up the latest runtime received during the event
        return;
      }
      const from = pts[index - 1];
      const to = pts[index];
      const proxy = { t: 0 };
      this.routeTweenMs = this.routeSegmentMs;
      const tween = this.tweens.add({ targets: proxy, t: 1, duration: this.routeTweenMs, ease: 'Sine.inOut', onUpdate: () => {
        const x = from.x + (to.x - from.x) * proxy.t;
        const y = from.y + (to.y - from.y) * proxy.t;
        this.setBall(x, y, ev.highBall ? 25 * Math.sin(Math.PI * proxy.t) : 0);
        this.drawRecordedTrail(pts, trailColor, (index - 1 + proxy.t) / (pts.length - 1));
      }, onComplete: () => {
        if (this.activeBallTween !== tween) return;
        this.activeBallTween = null;
        this.setBall(to.x, to.y);
        moveSegment(index + 1);
      } });
      this.activeBallTween = tween;
    };
    // A route starts in a recorded zone, not at the unrelated final runtime
    // snapshot. Rebase invisibly; only the saved segments are drawn as a path.
    const first = pts[0];
    if (Math.hypot(this.ballGround.x - first.x, this.ballGround.y - first.y) <= 2 && this.ballOpacity >= 0.999) {
      this.setBall(first.x, first.y);
      moveSegment(1);
    } else {
      this.fadeBallTo(() => this.setBall(first.x, first.y, 0, true), () => moveSegment(1), true);
    }
  }

}
