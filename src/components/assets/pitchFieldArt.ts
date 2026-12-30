// Pitch surface: turf and chalk only. No surround, stands, boards, flags or light.
// Dimensions follow the real pitch (68 m wide, 105 m long): the box is 40.3 m x 16.5 m, the six-yard box 18.3 m x 5.5 m,
// the penalty spot 11 m from the goal line, the penalty arc and centre circle 9.15 m, the corner arc 1 m,
// and the goal 7.32 m wide, standing on the goal line with a 2 m deep net.
// Presentation only. Called once on create/resize; never per frame.
import type Phaser from 'phaser';
import { pitchGrainSpecks, type PitchGroundTone } from './pitchPresentation';

export interface FieldDims { w: number; h: number; m: number }
/** Colours of the two clubs are no longer drawn on the pitch surface; the options stay for callers. */
export interface FieldArtOptions { tone: PitchGroundTone; homeColor?: number; awayColor?: number; chalk?: number }

const PITCH_W_M = 68, PITCH_L_M = 105;
const GOAL_W_M = 7.32, GOAL_DEPTH_M = 2;
const BOX_W_M = 40.3, BOX_D_M = 16.5, SIX_W_M = 18.3, SIX_D_M = 5.5;
const SPOT_M = 11, ARC_R_M = 9.15, CORNER_R_M = 1;

/** Darken a 0xRRGGBB colour by a factor, used for mown-stripe contrast. */
function shade(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 255) * factor), g = Math.round(((color >> 8) & 255) * factor), b = Math.round((color & 255) * factor);
  return (r << 16) | (g << 8) | b;
}

export function drawPitchSurface(g: Phaser.GameObjects.Graphics, { w, h, m }: FieldDims, { tone, chalk = 0xe5f0dc }: FieldArtOptions) {
  g.clear();
  const iw = w - m * 2, ih = h - m * 2;
  // Scale in pixels per metre, one per axis. The pitch fills the inner area, so the two can differ slightly.
  const sx = iw / PITCH_W_M, sy = ih / PITCH_L_M;
  const top = m, bottom = h - m, left = m, right = w - m;
  const cx = w / 2;

  // Turf: ten mown bands in two tones, plus a sheen and fixed grain. Nothing outside the pitch is painted.
  const bandH = ih / 10;
  for (let i = 0; i < 10; i++) g.fillStyle(i % 2 ? shade(tone.base, 0.94) : tone.base, 1).fillRect(left, top + i * bandH, iw, bandH);
  for (const speck of pitchGrainSpecks(7919, Math.round((iw * ih) / 380), w, h)) {
    if (speck.x < left || speck.x > right || speck.y < top || speck.y > bottom) continue;
    g.fillStyle(speck.light ? 0xdff3c8 : 0x0a1d12, speck.a).fillRect(speck.x, speck.y, speck.s, speck.s);
  }
  g.fillStyle(tone.sheen, tone.sheenAlpha).fillRect(left, top, iw, ih * 0.14);
  if (tone.wet) for (let i = 0; i < 10; i += 3) g.fillStyle(0xbfe3ff, 0.05).fillRect(left, top + i * bandH + bandH * 0.35, iw, bandH * 0.12);

  // Chalk. Each line is placed from its real measurement, not a fraction of the screen.
  const line = (alpha: number) => ({ width: 1.3, color: chalk, alpha });
  const stroke = (s: { width: number; color: number; alpha: number }) => g.lineStyle(s.width, s.color, s.alpha);
  stroke(line(0.9));
  g.strokeRect(left, top, iw, ih);
  g.lineBetween(left, h / 2, right, h / 2);
  const centreR = ARC_R_M * sy;
  g.strokeCircle(cx, h / 2, centreR);
  g.fillStyle(chalk, 0.9).fillCircle(cx, h / 2, 1.8);

  const boxW = BOX_W_M * sx, boxD = BOX_D_M * sy, sixW = SIX_W_M * sx, sixD = SIX_D_M * sy;
  const spotTop = top + SPOT_M * sy, spotBottom = bottom - SPOT_M * sy;
  stroke(line(0.85));
  g.strokeRect(cx - boxW / 2, top, boxW, boxD).strokeRect(cx - boxW / 2, bottom - boxD, boxW, boxD);
  g.strokeRect(cx - sixW / 2, top, sixW, sixD).strokeRect(cx - sixW / 2, bottom - sixD, sixW, sixD);
  g.fillStyle(chalk, 0.92).fillCircle(cx, spotTop, 1.6).fillCircle(cx, spotBottom, 1.6);

  // Penalty arcs: the part of the 9.15 m circle outside the box. The box edge sits at cos(a) = (boxD - spot) / r from the spot.
  const arcR = ARC_R_M * sy;
  const reach = Math.acos(Math.max(-1, Math.min(1, (boxD - SPOT_M * sy) / arcR)));
  stroke(line(0.75));
  g.beginPath(); g.arc(cx, spotTop, arcR, Math.PI / 2 - reach, Math.PI / 2 + reach, false); g.strokePath();
  g.beginPath(); g.arc(cx, spotBottom, arcR, -Math.PI / 2 - reach, -Math.PI / 2 + reach, false); g.strokePath();

  // Corner arcs, 1 m each, inside the pitch corners.
  const cr = CORNER_R_M * Math.min(sx, sy);
  stroke(line(0.7));
  g.beginPath(); g.arc(left, top, cr, 0, Math.PI / 2, false); g.strokePath();
  g.beginPath(); g.arc(right, top, cr, Math.PI / 2, Math.PI, false); g.strokePath();
  g.beginPath(); g.arc(left, bottom, cr, -Math.PI / 2, 0, false); g.strokePath();
  g.beginPath(); g.arc(right, bottom, cr, Math.PI, Math.PI * 1.5, false); g.strokePath();

  // Goals: posts stand on the goal line and rise outward to the crossbar. The net is the 2 m depth between line and bar.
  const goalW = GOAL_W_M * sx, depth = GOAL_DEPTH_M * sy;
  for (const onTop of [true, false]) {
    const lineY = onTop ? top : bottom, dir = onTop ? -1 : 1;
    const barY = lineY + dir * depth;
    const gl = cx - goalW / 2, gr = cx + goalW / 2;
    g.fillStyle(0x0b1a14, 0.4).fillRect(gl, Math.min(lineY, barY), goalW, depth);
    g.lineStyle(0.6, 0xe8f2e4, 0.3);
    for (let x = gl + 3; x < gr; x += 4) g.lineBetween(x, lineY, x + 2.5, barY);
    g.lineStyle(1.8, 0xffffff, 0.95);
    g.lineBetween(gl, lineY, gl, barY).lineBetween(gr, lineY, gr, barY).lineBetween(gl, barY, gr, barY);
  }
}
