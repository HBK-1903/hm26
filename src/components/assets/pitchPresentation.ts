import { calculateRolePosition, type PitchPoint, type RolePositionOptions } from '../../engine/pitch-ai';
import type { PossessionTerminal } from '../../engine/possessionTrace';
import type { PositionGroup } from '../../types';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

type PitchSwatch = { fill: string; outline: string; number: string };
const rgb = (hex: string): [number, number, number] => {
  const valid = /^#[\da-f]{6}$/i.test(hex) ? hex : '#233b32';
  return [1, 3, 5].map((i) => parseInt(valid.slice(i, i + 2), 16)) as [number, number, number];
};
const colorDistance = (a: string, b: string) => {
  const x = rgb(a), y = rgb(b);
  return Math.sqrt(((x[0] - y[0]) ** 2 * 2 + (x[1] - y[1]) ** 2 * 4 + (x[2] - y[2]) ** 2 * 3) / 9);
};
const swatch = (fill: string, outline: string): PitchSwatch => {
  const [r, g, b] = rgb(fill);
  const light = (r * 299 + g * 587 + b * 114) / 1000 > 150;
  return { fill, outline: colorDistance(fill, outline) < 35 ? (light ? '#25382e' : '#f8f1db') : outline, number: light ? '#182c24' : '#fffdf2' };
};

/** Similar kits use the away club's actual secondary colour, not two indistinguishable discs. */
export function pitchTeamColors(home: { color1: string; color2: string }, away: { color1: string; color2: string }): { home: PitchSwatch; away: PitchSwatch; alternateAway: boolean } {
  const alternateAway = colorDistance(home.color1, away.color1) < 55;
  let awayFill = alternateAway ? away.color2 : away.color1;
  if (alternateAway && colorDistance(home.color1, awayFill) < 55) {
    // Old palettes may not have a contrasting second colour either.
    awayFill = colorDistance(home.color1, '#f6eedb') >= 55 ? '#f6eedb' : '#25394a';
  }
  return {
    home: swatch(home.color1, home.color2),
    away: swatch(awayFill, alternateAway ? away.color1 : away.color2),
    alternateAway,
  };
}

/**
 * Positions follow FORMATION_SLOTS in the match engine, not simply left-to-right
 * rows: for example a 4-4-2 has two central midfielders before its two wingers.
 * Coordinates are attack-relative and never affect the simulated match.
 */
export function pitchFormationSlots(formation: string, width: number, defLine: 'deep' | 'normal' | 'high'): PitchPoint[] {
  const widthFactor = 0.55 + (clamp(Number.isFinite(width) ? width : 50, 0, 100) / 100) * 0.85;
  const line = defLine === 'deep' ? 82 : defLine === 'high' ? 62 : 74;
  const backFour: PitchPoint[] = [20, 40, 60, 80].map((x) => ({ x, y: line - 3 }));
  const pair = (y: number): PitchPoint[] => [{ x: 39, y }, { x: 61, y }];
  const keeper = { x: 50, y: 92 };
  let slots: PitchPoint[];
  switch (formation) {
    case '4-3-3':
      slots = [keeper, ...backFour, { x: 34, y: line - 22 }, { x: 50, y: line - 18 }, { x: 66, y: line - 22 }, { x: 20, y: line - 46 }, { x: 50, y: line - 52 }, { x: 80, y: line - 46 }];
      break;
    case '4-2-3-1':
      slots = [keeper, ...backFour, ...pair(line - 16), { x: 40, y: line - 32 }, { x: 80, y: line - 33 }, { x: 60, y: line - 32 }, { x: 50, y: line - 56 }];
      break;
    case '4-1-4-1':
      slots = [keeper, ...backFour, { x: 50, y: line - 16 }, ...pair(line - 27), { x: 20, y: line - 27 }, { x: 80, y: line - 27 }, { x: 50, y: line - 54 }];
      break;
    case '3-5-2':
      slots = [keeper, ...[30, 50, 70].map((x) => ({ x, y: line - 6 })), { x: 18, y: line - 27 }, { x: 82, y: line - 27 }, { x: 36, y: line - 27 }, { x: 50, y: line - 21 }, { x: 64, y: line - 27 }, ...pair(line - 52)];
      break;
    case '5-3-2':
      slots = [keeper, ...[33, 50, 67].map((x) => ({ x, y: line - 4 })), { x: 16, y: line - 4 }, { x: 84, y: line - 4 }, { x: 34, y: line - 26 }, { x: 50, y: line - 21 }, { x: 66, y: line - 26 }, ...pair(line - 52)];
      break;
    case '4-4-2':
    default: // An older/unknown formation still gets a safe, complete shape.
      slots = [keeper, ...backFour, ...pair(line - 24), { x: 20, y: line - 24 }, { x: 80, y: line - 24 }, ...pair(line - 52)];
      break;
  }
  return slots.map(({ x, y }) => ({ x: clamp(50 + (x - 50) * widthFactor, 8, 92), y: clamp(y, 6, 94) }));
}

/** A role-aware target based only on the engine's real ball/actor snapshot. */
export function pitchPlayerTarget(
  group: PositionGroup, side: 'home' | 'away', attacking: boolean,
  base: PitchPoint, ball: PitchPoint, onBall: boolean, actionActor: boolean, options: RolePositionOptions = {},
): PitchPoint {
  const position = calculateRolePosition(group, side, attacking, base, ball, options);
  if (onBall) {
    // The actual ball holder moves toward the ball; keep a keeper within their area.
    if (group === 'GK') return {
      x: clamp(ball.x, 34, 66),
      y: side === 'home' ? clamp(ball.y + 2, 80, 94) : clamp(ball.y - 2, 6, 20),
    };
    return { x: clamp(ball.x, 6, 94), y: clamp(ball.y + (side === 'home' ? 2.5 : -2.5), 6, 94) };
  }
  if (!actionActor || group === 'GK') return position;
  // A participant offers a little support rather than every player chasing the ball.
  return {
    x: clamp(position.x + clamp((ball.x - position.x) * 0.12, -5, 5), 8, 92),
    y: clamp(position.y + clamp((ball.y - position.y) * 0.12, -5, 5), 6, 94),
  };
}

/**
 * Place the ball just ahead of the visible carrier, within the actual field.
 * Pixel coordinates are presentation-only; they do not add a pass or alter
 * the engine's coarser recorded zone. Both attack directions are symmetric.
 */
export function pitchCarriedBallPosition(
  carrier: PitchPoint, side: 'home' | 'away', width: number, height: number, margin: number,
): PitchPoint {
  const scale = clamp(width / 300, 1, 1.55);
  const radius = 4.1 * scale;
  const separation = Math.max((height - margin * 2) * 0.025, 12 * scale);
  return {
    x: clamp(carrier.x, margin + radius, width - margin - radius),
    y: clamp(carrier.y + (side === 'home' ? -separation : separation), margin + radius, height - margin - radius),
  };
}

/** Keep animation length tied to the selected presentation cadence. */
export function pitchTransitionMs(stepMs: number): number {
  return clamp(Math.round((Number.isFinite(stepMs) ? stepMs : 260) * 0.86), 70, 550);
}

/** Short, neutral fade between unrelated snapshots; it is not a fabricated pass. */
export function pitchRepositionMs(stepMs: number): number {
  return clamp(Math.round((Number.isFinite(stepMs) ? stepMs : 260) * 0.18), 20, 90);
}

/** Bound every route segment to the current broadcast speed and a small path. */
export function pitchRouteSegmentMs(stepMs: number, pointCount: number, dramatic: boolean, verifiedBackpass = false): number {
  const cadence = Number.isFinite(stepMs) ? stepMs : 260;
  const points = clamp(Number.isFinite(pointCount) ? Math.floor(pointCount) : 1, 1, 12);
  // A genuine two-zone backpass otherwise takes only 70 ms at 4× and can
  // disappear between frames on a phone. The nominal segment fits its dwell;
  // rendering delays and rebasing can still outlast it, so the live broadcast
  // waits for actual cue completion. Unverified routes do not get this timing.
  if (verifiedBackpass && points === 2) return clamp(Math.round(cadence * 0.65), 150, 288);
  const budget = clamp(cadence * (dramatic ? 1.3 : 0.9), 140, 850);
  return clamp(budget / points, 45, 300);
}

/** The actor's position is a representative point within its recorded zone,
 * not a tracking coordinate. A tiny lateral offset separates same-zone actors. */
export function pitchPossessionActorPosition(ball: PitchPoint, side: 'home' | 'away', lateral = 0): PitchPoint {
  return { x: clamp(ball.x + lateral, 6, 94), y: clamp(ball.y + (side === 'home' ? 3.2 : -3.2), 6, 94) };
}

/** Per-action time: fast playback remains recognisable without equating one
 * coarse match step with a real-time tracking interval. */
export function pitchPossessionSegmentMs(stepMs: number, verifiedBackpass = false): number {
  const cadence = clamp(Number.isFinite(stepMs) ? stepMs : 260, 90, 640);
  const duration = cadence <= 260 ? 120 + (cadence - 90) * 70 / 170 : 190 + (cadence - 260) * 110 / 380;
  const bounded = Math.round(duration);
  return verifiedBackpass ? Math.max(bounded, pitchRouteSegmentMs(cadence, 2, false, true)) : bounded;
}

/** Player positioning and ball travel share one speed-adjustable budget. */
export function pitchPossessionPhaseMs(stepMs: number, phase: 'align' | 'flight', verifiedBackpass = false): number {
  const total = pitchPossessionSegmentMs(stepMs, verifiedBackpass);
  const align = Math.max(20, Math.round(total * 0.45));
  return phase === 'align' ? align : Math.max(35, total - align);
}

/** A short, legible badge: never an indefinitely running overlay. */
export function pitchBadgeMs(stepMs: number): number {
  return clamp(Math.round(Number.isFinite(stepMs) ? stepMs : 260), 160, 620);
}

/** Condition band for the on-pitch ring: ≥75 healthy, 55–74 watch, <55 tired.
 * Non-finite input is treated as tired so a missing value never looks healthy. */
export function pitchFitnessBand(fitness: number): 'healthy' | 'watch' | 'tired' {
  if (!Number.isFinite(fitness)) return 'tired';
  if (fitness >= 80) return 'healthy';
  if (fitness >= 60) return 'watch';
  return 'tired';
}

/** Samples a gently bowed path through the recorded points. The bow is a
 * presentation curve between real recorded points; it adds no new positions. */
export function pitchCurveSamples(points: PitchPoint[], perSegment = 8, bow = 0.1): PitchPoint[] {
  if (points.length < 2) return points.slice();
  const out: PitchPoint[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    // Control point offset perpendicular to the segment, always to the same side.
    const cx = (a.x + b.x) / 2 - (dy / (len || 1)) * len * bow;
    const cy = (a.y + b.y) / 2 + (dx / (len || 1)) * len * bow;
    for (let s = 0; s < perSegment; s++) {
      const t = s / perSegment, u = 1 - t;
      out.push({ x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

/** Triangle for a direction marker at `tip`, pointing from `from` to `tip`. */
export function pitchArrowHead(from: PitchPoint, tip: PitchPoint, size: number): PitchPoint[] {
  const len = Math.hypot(tip.x - from.x, tip.y - from.y);
  if (len < 0.5) return [];
  const ux = (tip.x - from.x) / len, uy = (tip.y - from.y) / len;
  const bx = tip.x - ux * size, by = tip.y - uy * size;
  return [
    { x: tip.x, y: tip.y },
    { x: bx - uy * size * 0.55, y: by + ux * size * 0.55 },
    { x: bx + uy * size * 0.55, y: by - ux * size * 0.55 },
  ];
}

/**
 * Presentation of an injured player who still holds a lineup slot (not replaced).
 * The engine keeps them out of play; the pitch only shows them faded in their
 * lineup position with a medical cross, so they are never a ball carrier or actor.
 */
export function pitchInjuryPresentation(player: { injured?: boolean; sentOff?: boolean }): { drawn: boolean; alpha: number; badge: boolean } {
  if (player.sentOff) return { drawn: false, alpha: 0, badge: false };
  if (player.injured) return { drawn: true, alpha: 0.42, badge: true };
  return { drawn: true, alpha: 1, badge: false };
}

/**
 * Backing-store scale for the Phaser pitch. The scene keeps logical CSS units
 * and the camera zooms by this factor, so retina screens get a sharp canvas.
 * Capped at 2 to bound GPU/canvas cost; invalid or sub-1 values fall back to 1.
 */
/**
 * Presentation cue for how a possession ended. Only facts the engine recorded are
 * shown: a defensive ring marks the defender the engine credited with the turnover,
 * a block marks the blocker, and a foul is a plain marker at the final zone. Pass
 * outcomes other than blocks keep their existing arrival pulse; nothing is invented.
 */
export type PitchTerminalCue =
  | { kind: 'defensive_ring'; actorId: string }
  | { kind: 'block'; actorId: string }
  | { kind: 'foul' }
  | { kind: 'none' };

export function pitchTerminalCue(terminal: PossessionTerminal | undefined): PitchTerminalCue {
  if (!terminal) return { kind: 'none' };
  if ((terminal.kind === 'press_turnover' || terminal.kind === 'dispossessed') && terminal.byId) {
    return { kind: 'defensive_ring', actorId: terminal.byId };
  }
  if (terminal.kind === 'shot' && (terminal.outcome === 'blocked' || terminal.outcome === 'line_clearance') && terminal.blockerId) {
    return { kind: 'block', actorId: terminal.blockerId };
  }
  if (terminal.kind === 'foul') return { kind: 'foul' };
  return { kind: 'none' };
}

export function pitchRenderScale(raw: unknown): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
  return Math.min(2, Math.max(1, value));
}

/**
 * Ground tone for the schematic pitch. Weather is a read-only presentation input
 * (the engine's `Weather` value); it only tints the turf and never changes motion
 * or any recorded fact. Rain and wind strokes are drawn by pitchWeatherStreaks, behind the players (Tur 152).
 */
export interface PitchGroundTone { base: number; sheen: number; sheenAlpha: number; wet: boolean; worn: boolean }
export function pitchGroundTone(weather?: string): PitchGroundTone {
  switch (weather) {
    case 'yagmur': return { base: 0x235a46, sheen: 0xbfe3ff, sheenAlpha: 0.07, wet: true, worn: false };
    case 'sicak': return { base: 0x3a7a3f, sheen: 0xffd27a, sheenAlpha: 0.08, wet: false, worn: false };
    case 'kotuZemin': return { base: 0x3d5e33, sheen: 0xc8b070, sheenAlpha: 0.05, wet: false, worn: true };
    case 'rüzgar': return { base: 0x2d6a46, sheen: 0xe2ecd9, sheenAlpha: 0.03, wet: false, worn: false };
    default: return { base: 0x2f7047, sheen: 0xfff1c0, sheenAlpha: 0.06, wet: false, worn: false };
  }
}

/** Deterministic specks so the grain is stable across resizes and tests. */
export function pitchGrainSpecks(seed: number, count: number, w: number, h: number): { x: number; y: number; s: number; a: number; light: boolean }[] {
  let state = seed >>> 0;
  const next = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: count }, () => ({ x: next() * w, y: next() * h, s: 0.6 + next() * 1.4, a: 0.025 + next() * 0.05, light: next() > 0.5 }));
}

/** One faint weather stroke drawn on the pitch, behind the players and the ball. */
export interface WeatherStroke { x1: number; y1: number; x2: number; y2: number; alpha: number }

/**
 * Low-intensity weather for the pitch (Tur 152). Static strokes only: no motion, no engine input.
 * Rain: a few slanted streaks. Wind: short horizontal dashes. Clear, hot, and poor-pitch weather draw nothing extra.
 * Deterministic from the field size, so resizes and tests see the same marks.
 */
export function pitchWeatherStreaks(weather: string | undefined, w: number, h: number): WeatherStroke[] {
  const plan = weather === 'yagmur' ? { count: 16, len: 0.035, slant: 0.22, lo: 0.08, hi: 0.14 }
    : weather === 'rüzgar' ? { count: 6, len: 0.05, slant: 0, lo: 0.06, hi: 0.1 }
      : null;
  if (!plan || w <= 0 || h <= 0) return [];
  let state = 1543 >>> 0;
  const next = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Array.from({ length: plan.count }, () => {
    const x1 = next() * w, y1 = next() * h, len = w * plan.len;
    // Rain falls diagonally (dx = slant * len, dy = len); wind runs flat (dx = len, dy = 0).
    const dx = plan.slant ? len * plan.slant : len, dy = plan.slant ? len : 0;
    return { x1, y1, x2: x1 + dx, y2: y1 + dy, alpha: plan.lo + next() * (plan.hi - plan.lo) };
  });
}
