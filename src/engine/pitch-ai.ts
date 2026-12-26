import type { PositionGroup } from '../types';
import type { PassIntent } from './possession';
import { bandOf, laneOf, type ZoneId } from './zones';
import { isActiveOnPitch, type LineupSlot } from './profiles';

export interface PitchPoint { x: number; y: number }

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Convert an attack-relative zone point into the fixed stadium view used by Phaser. */
export function toStadiumPoint(side: 'home' | 'away', point: PitchPoint): PitchPoint {
  return side === 'home' ? { x: point.x, y: point.y } : { x: 100 - point.x, y: 100 - point.y };
}

/** A compact 2D goalkeeper response: shade the near post/angle and step off the line only in danger. */
export function calculateGoalkeeperPosition(side: 'home' | 'away', ball: PitchPoint): PitchPoint {
  const ownGoalY = side === 'home' ? 92 : 8;
  const attackingGoalDirection = side === 'home' ? -1 : 1;
  const distanceIntoOwnHalf = side === 'home' ? ball.y : 100 - ball.y;
  const threat = clamp((distanceIntoOwnHalf - 57) / 35, 0, 1);
  const targetX = clamp(50 + (ball.x - 50) * (0.12 + threat * 0.20), 43, 57);
  const targetY = clamp(ownGoalY + attackingGoalDirection * threat * 4.2, 5, 95);
  return { x: targetX, y: targetY };
}

export interface RolePositionOptions {
  /** The defending team is pressing: its front line steps up and the two nearest outfielders engage. */
  pressing?: boolean;
  /** This player is one of the two nearest outfield defenders to the ball. */
  presser?: boolean;
}

/**
 * Role-aware presentation targets around the formation base. Output is in stadium
 * coordinates and is never read by the match engine.
 * Defending: the block slides toward the ball by about 9–14 units on a flank and
 * compacts laterally; far-side wide players tuck in to cover the centre.
 * Attacking: wide roles stretch for passing angles; overlaps, underlaps and runs
 * in behind depend on which flank the ball is on.
 */
export function calculateRolePosition(
  group: PositionGroup,
  side: 'home' | 'away',
  attacking: boolean,
  base: PitchPoint,
  ball: PitchPoint,
  options: RolePositionOptions = {},
): PitchPoint {
  if (group === 'GK') return calculateGoalkeeperPosition(side, ball);
  const direction = side === 'home' ? -1 : 1;
  const wideSide = base.x < 50 ? -1 : 1;
  const ballWing = ball.x - 50;
  const ballOnWideSide = Math.abs(ballWing) > 6 && Math.sign(ballWing) === wideSide;
  const ballOnFarSide = Math.abs(ballWing) > 6 && Math.sign(ballWing) !== wideSide;
  const isWide = group === 'FB' || group === 'WB' || group === 'WG';
  let x: number;
  let y = base.y;

  if (!attacking) {
    // Ball-side shift of about 9–14 units on a flank, nearly nil in the centre; the block also compacts.
    const shift = clamp(ballWing * 0.36, -14, 14);
    x = 50 + (base.x - 50) * 0.88 + shift;
    if (isWide && ballOnFarSide) x -= wideSide * 2.5; // tuck in to cover the middle (ters kanat kapatma)
    if (group === 'CB') y -= direction * 1.2;
    else if (group === 'FB' || group === 'WB') y -= direction * 0.7;
    else if (group === 'DM') y -= direction * 1.0;
    else if (group === 'CM' || group === 'AM') y -= direction * 0.35;
    if (options.pressing) {
      // The front line steps up to press; the midfield follows a little.
      if (group === 'ST' || group === 'AM' || group === 'WG') y += direction * 2.0;
      else if (group === 'CM' || group === 'DM') y += direction * 0.8;
    }
    if (options.presser) y += direction * 1.6; // one of the two nearest engages the ball
  } else {
    // Wide roles stretch to open passing angles; the centre stays close to the formation.
    x = base.x + clamp(ballWing * 0.065, -3.25, 3.25);
    if (isWide) x += wideSide * 2.5;
    if (group === 'ST') y += direction * 4.1 + direction * 1.6; // run in behind the last line
    else if (group === 'AM') y += direction * 2.8;
    else if (group === 'WG') {
      if (ballOnWideSide) x += wideSide * 1.5; // hug the touchline with the ball
      else { x -= wideSide * 2.2; y += direction * 0.8; } // underlap: come inside or run the far post
      y += direction * 2.2;
    } else if (group === 'WB') {
      y += direction * (ballOnWideSide ? 3.1 + 2.6 : 3.1 - 1.0); // overlap on the ball side, cover otherwise
    } else if (group === 'FB') {
      y += direction * (ballOnWideSide ? 1.8 + 2.6 : 1.8 - 1.0);
    } else if (group === 'CM') y += direction * 1.2;
    else if (group === 'DM') y += direction * 0.55;
    else if (group === 'CB') y -= direction * 0.8; // rest defence: one centre-back keeps the shape deeper
  }
  return { x: clamp(x, 8, 92), y: clamp(y, 6, 94) };
}

/**
 * Soft minimum spacing between teammates' presentation targets. Deterministic:
 * no RNG, no engine state. Points closer than `minGap` are nudged apart by half
 * the gap each pass, bounded by the pitch.
 */
export function spacePresentationTargets(points: readonly PitchPoint[], minGap = 4.2, passes = 3): PitchPoint[] {
  const out = points.map((point) => ({ x: point.x, y: point.y }));
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        let dx = out[j].x - out[i].x, dy = out[j].y - out[i].y;
        let distance = Math.hypot(dx, dy);
        if (distance === 0) { dx = Math.cos(i + 1); dy = Math.sin(j + 1); distance = Math.hypot(dx, dy); }
        if (distance >= minGap) continue;
        const push = (minGap - distance) * 0.25; // each member moves a quarter of the gap per pass
        const ux = dx / distance, uy = dy / distance;
        out[i] = { x: clamp(out[i].x - ux * push, 8, 92), y: clamp(out[i].y - uy * push, 6, 94) };
        out[j] = { x: clamp(out[j].x + ux * push, 8, 92), y: clamp(out[j].y + uy * push, 6, 94) };
      }
    }
  }
  return out;
}

function clearanceSkill(slot: LineupSlot): number {
  const ratings = slot.player.ratings;
  const skill = (ratings.def * 0.65 + ratings.fiz * 0.20 + ratings.men * 0.15) * (slot.liveFitness / 100);
  return skill;
}

/** Highest-probability eligible defender and the exact chance used by the shot model. */
export function goalLineClearanceCandidate(defenders: readonly LineupSlot[]): { slot: LineupSlot; chance: number } | null {
  const candidates = defenders
    .filter((slot) => isActiveOnPitch(slot) && ['CB', 'FB', 'WB'].includes(slot.slotGroup))
    .slice()
    .sort((a, b) => clearanceSkill(b) - clearanceSkill(a));
  const best = candidates[0];
  if (!best) return null;
  return { slot: best, chance: clamp(0.025 + (clearanceSkill(best) - 50) * 0.0018, 0.01, 0.095) };
}

/**
 * Rare goal-line intervention on a goal-bound shot in the attacking third.
 * The caller gates by the A-band; this helper chooses a fit, non-dismissed back-line player.
 */
export function rollGoalLineClearance(defenders: readonly LineupSlot[], rng: () => number): LineupSlot | null {
  const candidate = goalLineClearanceCandidate(defenders);
  return candidate && rng() < candidate.chance ? candidate.slot : null;
}

/* ───────────── Canlı maç sunumu: 5×4 alt bölge, lead pass, destek üçgeni ─────────────
 * Presentation only. The engine keeps its 9 coarse zones (`ZoneId`). These helpers
 * place the already-recorded actor inside a finer 5-lane × 4-band grid so that
 * wide players, half-space players and strikers do not all stand on one dot. Every
 * input is an existing zone, actor group or pass intent; nothing is drawn from RNG
 * and no fact (player, pass, height) is created. */

export const SUB_LANE_COUNT = 5;
export const SUB_BAND_COUNT = 4;
export interface SubZone { readonly lane: number; readonly band: number }

const LANE_RANGE = { L: [0, 1], C: [2, 2], R: [3, 4] } as const;
const BAND_RANGE = { D: [0, 1], M: [1, 2], A: [2, 3] } as const;
const WIDE_GROUPS: readonly PositionGroup[] = ['FB', 'WB', 'WG'];

/**
 * Chooses the sub-zone of an actor in a recorded coarse zone.
 * - lane: wide roles take the touchline lane (0 or 4), others a half-space (1 or 3),
 *   the centre zone keeps the central lane (2).
 * - band: defenders and keeper sit low in their range, strikers and attacking
 *   midfielders high; the recorded pass intent may move the actor one band.
 */
export function subZoneFor(zone: ZoneId, group: PositionGroup, intent?: PassIntent, role: 'from' | 'to' = 'to'): SubZone {
  const lane = laneOf(zone), band = bandOf(zone);
  const [bandLo, bandHi] = BAND_RANGE[band];
  const wide = WIDE_GROUPS.includes(group);
  // Lane: touchline for wide roles, half-space otherwise; the centre zone keeps lane 2.
  let sub: number;
  if (lane === 'C') sub = 2;
  else if (lane === 'L') sub = wide ? 0 : 1;
  else sub = wide ? 4 : 3;
  // Band by role: the keeper and the back line stay low, forwards and attacking midfielders high.
  let row: number = (group === 'AM' || group === 'ST' || group === 'WG') ? bandHi : bandLo;
  if (group === 'GK') row = bandLo;
  if (intent === 'cross' && wide && role === 'from') row = bandHi;   // delivery from the touchline
  if (intent === 'through' && role === 'to') row = bandHi;           // run in behind
  if (intent === 'progressive' && role === 'to') row = Math.min(bandHi, row + 1);
  if (intent === 'backpass') row = bandLo;                           // reset to a deeper, safer band
  return { lane: clamp(sub, 0, SUB_LANE_COUNT - 1), band: clamp(row, 0, SUB_BAND_COUNT - 1) };
}

/** Attack-relative centre of a sub-zone (same orientation as ZONE_XY; toStadiumPoint flips for away). */
export function subZonePoint(sub: SubZone): PitchPoint {
  return { x: 10 + sub.lane * 20, y: 88 - sub.band * (70 / 3) };
}

/** A run/lead point ahead of the receiver: the pass is aimed where toId is running, not at its feet. */
export function leadPassPoint(receiver: PitchPoint, side: 'home' | 'away', intent?: PassIntent): PitchPoint {
  const direction = side === 'home' ? -1 : 1;
  const lead = intent === 'through' ? 5 : intent === 'progressive' || intent === 'cross' ? 4 : intent === 'backpass' ? -2.5 : intent === 'switch' ? 0 : 2.2;
  return { x: clamp(receiver.x, 8, 92), y: clamp(receiver.y + direction * lead, 6, 94) };
}

/** Third-man support: the apex of an equilateral triangle on the pass line, pointing forward. */
export function supportTrianglePoint(a: PitchPoint, b: PitchPoint, side: 'home' | 'away'): PitchPoint {
  const direction = side === 'home' ? -1 : 1;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const height = len * 0.866;
  const p1 = { x: -dy / len, y: dx / len }, p2 = { x: dy / len, y: -dx / len };
  const forward = p1.y * direction >= p2.y * direction ? p1 : p2;
  return { x: clamp(mx + forward.x * height, 8, 92), y: clamp(my + forward.y * height, 6, 94) };
}

/**
 * Box packing: when the ball is in the final band, attackers inside the box are
 * compressed toward the centre and spaced, so the presentation shows the crowding
 * rather than a long line. Points outside the box are returned unchanged.
 */
export function packBoxTargets(points: readonly PitchPoint[], side: 'home' | 'away', ballDeep: boolean): PitchPoint[] {
  if (!ballDeep) return points.map((point) => ({ ...point }));
  const packed = points.map((point) => {
    const depth = side === 'home' ? 100 - point.y : point.y;
    if (depth < 72) return { ...point };
    return { x: 50 + (point.x - 50) * 0.7, y: point.y };
  });
  return spacePresentationTargets(packed, 5.2, 3);
}

/** Carry rhythm: alternate a longer touch and a shorter one so a carry reads as a dribble, not a slide. */
export function pitchCarryRhythmMs(segmentMs: number, index: number): number {
  return Math.round(clamp(segmentMs, 40, 900) * (index % 2 === 0 ? 1.15 : 0.85));
}

/** Pre-shot preparation: 100–150 ms of set-up before the strike. */
export function pitchShotPrepMs(stepMs: number): number {
  return clamp(Math.round((Number.isFinite(stepMs) ? stepMs : 260) * 0.45), 100, 150);
}

/** Set-piece arrangement (corner, free kick, penalty): 250–350 ms so the shape reads before the restart. */
export function pitchSetPieceMs(stepMs: number): number {
  return clamp(Math.round((Number.isFinite(stepMs) ? stepMs : 260) * 1.2), 250, 350);
}
