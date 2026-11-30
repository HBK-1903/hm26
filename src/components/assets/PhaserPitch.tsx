// HM26 §12 — Phaser 2D canlı saha: TV yayın estetiği, zonal shifting ve top fiziği.
// Lazy-loaded; saha çizimi ve hareketler cihaz üzerinde üretilir (offline-first).
import React, { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { ZoneId, ZONE_XY } from '../../engine/zones';
import { toStadiumPoint } from '../../engine/pitch-ai';
import { validPossessionTrace, type PossessionAction, type PossessionTrace } from '../../engine/possessionTrace';
import { pitchBadgeMs, pitchCarriedBallPosition, pitchFormationSlots, pitchPlayerTarget, pitchPossessionActorPosition, pitchPossessionPhaseMs, pitchPossessionSegmentMs, pitchRepositionMs, pitchRouteSegmentMs, pitchTeamColors, pitchTransitionMs } from './pitchPresentation';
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
  heatPoints: HeatPoint[]; heatEnabled: boolean; heatTeam: 'all' | 'home' | 'away';
  paused: boolean; completed: boolean; reduceMotion: boolean; stepMs: number;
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
  private possessionBackpass = false;
  private possessionFlightPart = 1;
  private lastPresentedPossessionActions = 0;
  private pendingCueSequence: number | undefined;

  constructor(
    private readonly onReady?: (scene: PitchScene) => void,
    private readonly onCueResolved?: (sequence: number) => void,
  ) { super('pitch'); }

  getPresentedPossessionActionCount() { return this.lastPresentedPossessionActions; }

  private resolveCue() {
    const sequence = this.pendingCueSequence;
    this.pendingCueSequence = undefined;
    if (sequence !== undefined) this.onCueResolved?.(sequence);
  }

  create() {
    this.field = this.add.graphics().setDepth(0);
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
    this.scale.on(Phaser.Scale.Events.RESIZE, () => {
      // Old tweens use pixel coordinates from the old size; never drag them across the resized pitch.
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
      if (!kind || (!kind.startsWith('arrival-') && kind !== 'clearance-spark' && kind !== 'goal-net')) continue;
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
    this.cameras.main.setZoom(1);
    this.cameras.main.shakeEffect.reset();
    for (const object of this.cueObjects) { this.tweens.killTweensOf(object); object.destroy(); }
    this.cueObjects.clear();
  }

  private dims() { return { w: this.scale.width, h: this.scale.height, m: Math.max(12, this.scale.width * 0.055) }; }
  private drawField() {
    if (!this.field) return;
    const { w, h, m } = this.dims();
    this.field.clear().fillStyle(0x204e34, 1).fillRect(0, 0, w, h);
    const bandH = (h - m * 2) / 10;
    for (let i = 0; i < 10; i++) this.field.fillStyle(i % 2 ? 0x2b6842 : 0x2f7047, 0.84).fillRect(m, m + i * bandH, w - m * 2, bandH);
    // Stadium-like soft end lighting and slightly dark touchline vignette.
    this.field.fillStyle(0xcbe8c8, 0.045).fillRect(m, m, w - m * 2, h * 0.13);
    this.field.fillStyle(0x07170d, 0.13).fillRect(0, 0, m, h);
    this.field.fillStyle(0x07170d, 0.13).fillRect(w - m, 0, m, h);
    const chalk = 0xe5f0dc;
    this.field.lineStyle(1.35, chalk, 0.88).strokeRect(m, m, w - m * 2, h - m * 2);
    this.field.lineStyle(1.15, chalk, 0.78).lineBetween(m, h / 2, w - m, h / 2);
    this.field.strokeCircle(w / 2, h / 2, Math.min(w, h) * 0.105);
    this.field.fillStyle(chalk, 0.88).fillCircle(w / 2, h / 2, 1.6);
    const boxW = (w - m * 2) * 0.58, boxH = (h - m * 2) * 0.16;
    const smallW = (w - m * 2) * 0.34, smallH = (h - m * 2) * 0.065;
    this.field.lineStyle(1.1, chalk, 0.8).strokeRect((w - boxW) / 2, m, boxW, boxH);
    this.field.strokeRect((w - boxW) / 2, h - m - boxH, boxW, boxH);
    this.field.strokeRect((w - smallW) / 2, m, smallW, smallH);
    this.field.strokeRect((w - smallW) / 2, h - m - smallH, smallW, smallH);
    this.field.fillStyle(chalk, 0.9).fillCircle(w / 2, m + boxH * 0.68, 1.5);
    this.field.fillStyle(chalk, 0.9).fillCircle(w / 2, h - m - boxH * 0.68, 1.5);
    this.field.lineStyle(1.1, 0xddebd4, 0.9).strokeRect(w / 2 - w * 0.12, m - 5, w * 0.24, 5);
    this.field.strokeRect(w / 2 - w * 0.12, h - m, w * 0.24, 5);
    // Penalty arcs are approximated with a partial circle to avoid an external asset dependency.
    this.field.lineStyle(1.0, chalk, 0.7).beginPath();
    this.field.arc(w / 2, m + boxH * 0.68, boxH * 0.35, 0.18 * Math.PI, 0.82 * Math.PI, false);
    this.field.strokePath();
    this.field.beginPath().arc(w / 2, h - m - boxH * 0.68, boxH * 0.35, 1.18 * Math.PI, 1.82 * Math.PI, false).strokePath();
  }

  private drawHeatmap() {
    if (!this.heatOverlay) return;
    this.heatOverlay.clear();
    if (!this.heatEnabled || !this.heatPoints.length) return;
    const bins = new Map<string, { x: number; y: number; count: number }>();
    for (const point of this.heatPoints) {
      if (this.heatTeam !== 'all' && this.heatTeam !== point.side) continue;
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

  private makePlayerSprite(p: PitchPlayer, color: number, outline: number, numberColor: string) {
    const c = this.add.container(0, 0);
    const pressAura = this.add.circle(0, 0, 14, 0xf08b39, 0.10).setStrokeStyle(1.2, 0xffb45e, 0.65).setVisible(false);
    const halo = this.add.circle(0, 0, 10, 0xf4ce58, 0).setStrokeStyle(1.7, 0xffe98a, 0);
    const disc = this.add.circle(0, 0, 7.2, color, 0.98).setStrokeStyle(1.35, outline, 0.96);
    const fatigueMark = this.add.circle(-5.7, -5.6, 2, 0x85d9ed, 0).setStrokeStyle(0.7, 0xe2fbff, 0.9);
    const label = this.add.text(0, 0.1, String(p.kitNumber ?? ''), { fontFamily: 'system-ui, sans-serif', fontSize: '8px', fontStyle: '700', color: numberColor, stroke: numberColor === '#182c24' ? '#fff5df' : '#14231b', strokeThickness: 1.8 }).setOrigin(0.5);
    const card = this.add.rectangle(5.8, -5.3, 4, 5.5, p.red ? 0xf04438 : p.yellow ? 0xf7cd4b : 0x000000, p.red || p.yellow ? 1 : 0).setOrigin(0.5);
    c.add([pressAura, halo, disc, label, card, fatigueMark]);
    c.setData('playerId', p.id);
    c.setData('disc', disc);
    c.setData('halodot', halo);
    c.setData('pressAura', pressAura);
    c.setData('fatigueMark', fatigueMark);
    c.setData('label', label);
    c.setData('card', card);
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
      team.players.slice(0, 11).forEach((p, i) => {
        if (p.sentOff || p.injured) return;
        wanted.add(p.id);
        let sprite = this.spriteById.get(p.id);
        const isNew = !sprite;
        if (!sprite) { sprite = this.makePlayerSprite(p, primary, secondary, swatch.number); this.spriteById.set(p.id, sprite); this.dotLayer.add(sprite); }
        // The match-day field is no longer capped at phone width. Scale the
        // presentation markers (not engine positions) with its actual canvas.
        sprite.setScale(Phaser.Math.Clamp(this.scale.width / 300, 1, 1.55));
        const slot = formation[i] ?? { x: 50, y: 50 };
        const base = toStadiumPoint(team.side, slot);
        const onBall = team.side === this.runtime.owner && p.id === holderId;
        const actionActor = focus ? team.side === focus.side && (p.id === focus.action.fromId || p.id === focus.action.toId)
          : this.cueActors.includes(p.id) || (!this.cinematic && this.runtime.activeIds.includes(p.id));
        let position = pitchPlayerTarget(p.group, team.side, visualOwner === team.side, base, ballPoint, onBall, actionActor && team.side === visualOwner);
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
          position = pitchPossessionActorPosition(toStadiumPoint(team.side, ZONE_XY[zone]), team.side, lateral);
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
          const disc = sprite.getData('disc') as Phaser.GameObjects.Arc;
          disc.setFillStyle(primary, 0.98).setStrokeStyle(1.35, secondary, 0.96);
          label.setColor(swatch.number).setStroke(swatch.number === '#182c24' ? '#fff5df' : '#14231b', 1.8);
          sprite.setData('paletteKey', paletteKey);
        }
        if (label) label.setText(p.kitNumber ? String(p.kitNumber) : p.name.split(' ').slice(-1)[0]?.slice(0, 1) ?? '•');
        if (card) card.setFillStyle(p.red ? 0xf04438 : 0xf7cd4b, p.red || p.yellow ? 1 : 0);
        const fatigueMark = sprite.getData('fatigueMark') as Phaser.GameObjects.Arc;
        fatigueMark?.setAlpha(p.fitness < 50 ? 0.95 : 0).setFillStyle(p.fitness < 50 ? 0x54c5e5 : 0x85d9ed);

        const pressAura = sprite.getData('pressAura') as Phaser.GameObjects.Arc;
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
          const focusMode = `${mode}:${this.reduceMotion ? 'static' : 'animated'}`;
          if (sprite.getData('focusMode') !== focusMode) {
            this.tweens.killTweensOf(halo);
            halo.setScale(1).setAlpha(1);
            halo.setStrokeStyle(1.8, warm ? 0xffe98a : 0xbde8ff, warm ? 0.95 : actionActor ? 0.78 : 0);
            halo.setFillStyle(warm ? 0xf7c94b : 0x70c8ef, warm ? 0.12 : actionActor ? 0.09 : 0);
            if (mode !== 'off' && !this.reduceMotion) this.tweens.add({ targets: halo, scale: warm ? 1.3 : 1.18, alpha: 0.72, duration: 700, yoyo: true, repeat: -1 });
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
    this.ballGround = { x, y };
    const lift = Phaser.Math.Clamp(z, 0, 36);
    this.ballLift = lift;
    const scale = (1 + lift / 100) * Phaser.Math.Clamp(this.scale.width / 300, 1, 1.55);
    this.shadow.setPosition(x, y).setScale(0.8 + lift / 45, 0.8 + lift / 80).setAlpha(Math.max(0.10, 0.38 - lift / 105) * this.ballOpacity);
    this.ball.setPosition(x, y - lift).setScale(scale).setAlpha(this.ballOpacity);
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

  /** A brief net ripple on the goal actually scored, not a new match event. */
  private drawGoalNet(side: 'home' | 'away') {
    const { w, h, m } = this.dims();
    const top = side === 'home';
    const goalY = top ? m - 5 : h - m;
    const left = w / 2 - w * 0.12, right = w / 2 + w * 0.12;
    const net = this.trackCue(this.add.graphics().setDepth(3.2).setData('cueKind', 'goal-net').setData('goalSide', side).setData('goalY', goalY));
    net.lineStyle(0.8, 0xfff1c7, 0.8);
    for (let x = left + 6; x < right; x += 8) net.lineBetween(x, goalY, x, goalY + 5);
    net.lineBetween(left, goalY + 2.5, right, goalY + 2.5);
    this.tweens.add({ targets: net, y: top ? -2 : 2, alpha: 0, duration: Phaser.Math.Clamp(this.stepMs * 2.5, 500, 1000), ease: 'Sine.out', onComplete: () => net.destroy() });
  }

  /** One compact on-pitch caption; the accessible event text remains in the feed. */
  private drawCueBadge(look: CueLook | null, reduced: boolean) {
    this.clearBadge();
    if (!look) return;
    const { w, h } = this.dims();
    const text = this.add.text(4, 0, look.label, {
      fontFamily: 'system-ui, sans-serif', fontSize: '10px', fontStyle: '900', color: '#fff9ed',
    }).setOrigin(0.5);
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
      this.trail.lineStyle(1.2, color, 0.28).beginPath().moveTo(points[0].x, points[0].y);
      points.slice(1).forEach((point) => this.trail.lineTo(point.x, point.y));
      this.trail.strokePath();
      const position = this.trailProgress * (points.length - 1);
      const segment = Math.min(points.length - 1, Math.floor(position));
      this.trail.lineStyle(2.5, color, 0.88).beginPath().moveTo(points[0].x, points[0].y);
      for (let i = 1; i <= segment; i++) this.trail.lineTo(points[i].x, points[i].y);
      if (segment < points.length - 1) {
        const from = points[segment], to = points[segment + 1], t = position - segment;
        this.trail.lineTo(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
      }
      this.trail.strokePath();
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
    if (look.kind === 'woodwork') this.cameras.main.shake(120, 0.002);
  }

  /** Only the active pass is drawn: older and future links do not clutter the pitch. */
  private drawPossessionTrail(from: Point, to: Point, color: number) {
    this.trail.clear().setAlpha(1);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 1) return;
    this.trail.lineStyle(4, color, 0.17).lineBetween(from.x, from.y, to.x, to.y);
    this.trail.lineStyle(1.6, color, 0.78).lineBetween(from.x, from.y, to.x, to.y);
  }

  /** Animate the engine's successful actor-to-actor actions, not a guessed
   * chain from the unordered activeIds or a subsequent runtime snapshot. */
  private playPossession(trace: PossessionTrace, ev: PitchEvent, look: CueLook | null, goalOnArrival: boolean, trailVersion: number) {
    this.cinematic = true;
    this.possessionBackpass = trace.actions.length === 1 && trace.actions[0].intent === 'backpass';
    this.routePointCount = trace.path.length;
    this.routeSegmentMs = pitchPossessionSegmentMs(this.stepMs, this.possessionBackpass);
    const color = look?.color ?? 0xf5f4e7;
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
      if (index >= trace.actions.length) { finish(); return; }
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
            if (!carry) this.drawPossessionTrail(start, point, color);
          };
          const half = (target: 0.5 | 1) => {
            this.possessionFlightPart = 0.5;
            this.routeTweenMs = pitchPossessionPhaseMs(this.stepMs, 'flight', this.possessionBackpass) * 0.5;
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
    const slowMotionCue = ev.kind === 'goal' || ev.kind === 'save' || ev.actionType === 'shot' || ev.actionType === 'volley' || ev.actionType === 'woodwork';
    if (slowMotionCue && !reduced) {
      const cam = this.cameras.main;
      this.tweens.killTweensOf(cam); cam.setZoom(1);
      this.tweens.add({ targets: cam, zoom: 1.05, duration: Phaser.Math.Clamp(this.stepMs * 0.55, 90, 280), yoyo: true, ease: 'Sine.inOut' });
    }
    if (!reduced && (ev.actionType === 'brawl' || ev.brawl)) this.cameras.main.shake(140, 0.002);
    // A restart does not record the existence or positions of a defensive wall.
    // A text-only event never invents a route or interrupts a ball in flight.
    if (!pts.length) {
      if (ev.kind === 'goal' && (ev.side === 'home' || ev.side === 'away') && !reduced && !this.completed) this.drawGoalNet(ev.side);
      this.resolveCue();
      return;
    }
    const last = pts[pts.length - 1];
    const possession = !reduced ? this.playablePossession(ev) : null;
    const trailColor = look?.color ?? 0xf4f3e8;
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

const EMPTY_HEAT: HeatPoint[] = [];
const eventKey = (event: PitchEvent | null) => event
  ? `${event.sequence ?? ''}:${event.minute ?? ''}:${event.kind}:${event.signal ?? ''}:${event.actionType ?? ''}:${event.side}:${Array.isArray(event.path) ? event.path.join(',') : ''}:${Array.isArray(event.actors) ? event.actors.join(',') : ''}`
  : '';

export const PhaserPitch: React.FC<{
  event: PitchEvent | null; homeDots?: TeamDots; awayDots?: TeamDots; runtime?: PitchRuntime;
  heatPoints?: HeatPoint[]; heatEnabled?: boolean; heatTeam?: 'all' | 'home' | 'away';
  momentum?: number; className?: string; paused?: boolean; completed?: boolean; reduceMotion?: boolean; stepMs?: number;
  onReady?: (available: boolean) => void;
  onEventPresented?: (sequence: number) => void;
  onEventResolved?: (sequence: number) => void;
  playOnReady?: boolean;
}> = ({ event, homeDots, awayDots, runtime, heatPoints = EMPTY_HEAT, heatEnabled = false, heatTeam = 'all', className, paused = false, completed = false, reduceMotion = false, stepMs = 260, onReady, onEventPresented, onEventResolved, playOnReady = false }) => {
  const ref = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const readyRef = useRef(false);
  const lastEventKey = useRef('');
  const latestEvent = useRef(event);
  const latestReady = useRef(onReady);
  const latestPresented = useRef(onEventPresented);
  const latestResolved = useRef(onEventResolved);
  const latestPlayOnReady = useRef(playOnReady);
  const latestState = useRef<PitchPresentationState>({ home: homeDots, away: awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs });
  latestEvent.current = event;
  latestReady.current = onReady;
  latestPresented.current = onEventPresented;
  latestResolved.current = onEventResolved;
  latestPlayOnReady.current = playOnReady;
  latestState.current = { home: homeDots, away: awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs };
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
    const syncSize = (current: Phaser.Game) => {
      if (!alive || !readyRef.current) return;
      const { width, height } = parent.getBoundingClientRect();
      const w = Math.round(width), h = Math.round(height);
      if (w > 0 && h > 0 && (current.scale.width !== w || current.scale.height !== h)) current.scale.setParentSize(w, h);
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
      });
      try {
        game = new Phaser.Game({
          type: Phaser.AUTO,
          width: 320, height: 440, parent, transparent: true,
          scene: [scene], fps: { target: 60, smoothStep: true },
          scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, width: 320, height: 440 },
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
  }, [homeDots, awayDots, runtime, heatPoints, heatEnabled, heatTeam, paused, completed, reduceMotion, stepMs]);
  useEffect(() => {
    if (!event || !readyRef.current || latestState.current.completed) return;
    const game = gameRef.current;
    if (!game || eventKey(event) === lastEventKey.current) return;
    present(game, event);
  }, [event]);
  return <div ref={ref} className={className} data-testid="live-phaser" data-paused={paused} data-reduced-motion={reduceMotion} data-event-action={event?.actionType ?? ''} data-event-signal={event?.signal ?? ''}
    style={{ width: '100%', height: '100%', minHeight: 0, overflow: 'hidden', borderRadius: 16 }} />;
};
