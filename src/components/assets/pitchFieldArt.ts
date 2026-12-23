// Pitch surface art: turf, chalk, goals, corner flags, surround and light.
// Presentation only. Called once on create/resize; never per frame.
import type Phaser from 'phaser';
import { pitchGrainSpecks, type PitchGroundTone } from './pitchPresentation';

export interface FieldDims { w: number; h: number; m: number }
export interface FieldArtOptions { tone: PitchGroundTone; homeColor?: number; awayColor?: number; chalk?: number }

/** Darken a 0xRRGGBB colour by a factor, used for mown-stripe contrast. */
function shade(color: number, factor: number): number {
  const r = Math.round(((color >> 16) & 255) * factor), g = Math.round(((color >> 8) & 255) * factor), b = Math.round((color & 255) * factor);
  return (r << 16) | (g << 8) | b;
}

export function drawPitchSurface(g: Phaser.GameObjects.Graphics, { w, h, m }: FieldDims, { tone, homeColor = 0xf29b4b, awayColor = 0x65b8da, chalk = 0xe5f0dc }: FieldArtOptions) {
  g.clear();
  // Surround: the technical area beyond the touchlines, slightly darker than the turf.
  g.fillStyle(0x12301f, 1).fillRect(0, 0, w, h);
  // Mown stripes: ten bands in two organic tones (the band colour is the tone's base).
  const bandH = (h - m * 2) / 10;
  for (let i = 0; i < 10; i++) g.fillStyle(i % 2 ? shade(tone.base, 0.94) : tone.base, 1).fillRect(m, m + i * bandH, w - m * 2, bandH);
  // Cached grain: a few hundred fixed specks replace a per-frame noise texture.
  for (const speck of pitchGrainSpecks(7919, Math.round(((w - m * 2) * (h - m * 2)) / 380), w, h)) {
    if (speck.x < m || speck.x > w - m || speck.y < m || speck.y > h - m) continue;
    g.fillStyle(speck.light ? 0xdff3c8 : 0x0a1d12, speck.a).fillRect(speck.x, speck.y, speck.s, speck.s);
  }
  // Sheen from the light source (top-left for sun, uniform otherwise).
  g.fillStyle(tone.sheen, tone.sheenAlpha).fillRect(m, m, w - m * 2, h * 0.14);
  if (tone.wet) {
    // Rain-soaked turf: faint cold reflections in the mowing bands only.
    for (let i = 0; i < 10; i += 3) g.fillStyle(0xbfe3ff, 0.05).fillRect(m, m + i * bandH + bandH * 0.35, w - m * 2, bandH * 0.12);
  }
  // Wear: darker worn patches in front of the boxes (more visible on poor pitches).
  const boxW = (w - m * 2) * 0.58, boxH = (h - m * 2) * 0.16;
  const wearAlpha = tone.worn ? 0.22 : 0.09;
  g.fillStyle(0x163a26, wearAlpha).fillEllipse(w / 2, m + boxH + (h - m * 2) * 0.03, boxW * 0.7, (h - m * 2) * 0.05);
  g.fillStyle(0x163a26, wearAlpha).fillEllipse(w / 2, h - m - boxH - (h - m * 2) * 0.03, boxW * 0.7, (h - m * 2) * 0.05);
  // Soft end lighting and dark touchline vignette.
  g.fillStyle(0xcbe8c8, 0.045).fillRect(m, m, w - m * 2, h * 0.13);
  g.fillStyle(0x07170d, 0.13).fillRect(0, 0, m, h).fillRect(w - m, 0, m, h);

  // Chalk. Strokes are kept soft by low alpha and 1px-ish widths.
  g.lineStyle(1.35, chalk, 0.88).strokeRect(m, m, w - m * 2, h - m * 2);
  g.lineStyle(1.15, chalk, 0.78).lineBetween(m, h / 2, w - m, h / 2);
  g.strokeCircle(w / 2, h / 2, Math.min(w, h) * 0.105);
  g.fillStyle(chalk, 0.88).fillCircle(w / 2, h / 2, 1.6);
  const smallW = (w - m * 2) * 0.34, smallH = (h - m * 2) * 0.065;
  g.lineStyle(1.1, chalk, 0.8).strokeRect((w - boxW) / 2, m, boxW, boxH).strokeRect((w - boxW) / 2, h - m - boxH, boxW, boxH);
  g.strokeRect((w - smallW) / 2, m, smallW, smallH).strokeRect((w - smallW) / 2, h - m - smallH, smallW, smallH);
  g.fillStyle(chalk, 0.9).fillCircle(w / 2, m + boxH * 0.68, 1.5).fillCircle(w / 2, h - m - boxH * 0.68, 1.5);
  // Penalty arcs: symmetric partial circles centred on the spots.
  g.lineStyle(1.0, chalk, 0.7);
  g.beginPath(); g.arc(w / 2, m + boxH * 0.68, boxH * 0.35, 0.18 * Math.PI, 0.82 * Math.PI, false); g.strokePath();
  g.beginPath(); g.arc(w / 2, h - m - boxH * 0.68, boxH * 0.35, 1.18 * Math.PI, 1.82 * Math.PI, false); g.strokePath();
  // Four corner arcs, each inside the pitch corner.
  const cr = Math.min(w, h) * 0.025;
  g.lineStyle(1.0, chalk, 0.75);
  g.beginPath(); g.arc(m, m, cr, 0, Math.PI / 2, false); g.strokePath();
  g.beginPath(); g.arc(w - m, m, cr, Math.PI / 2, Math.PI, false); g.strokePath();
  g.beginPath(); g.arc(m, h - m, cr, -Math.PI / 2, 0, false); g.strokePath();
  g.beginPath(); g.arc(w - m, h - m, cr, Math.PI, Math.PI * 1.5, false); g.strokePath();
  // Corner flags: thin pole and a pennant in the home colour (decorative only).
  for (const [x, y] of [[m, m], [w - m, m], [m, h - m], [w - m, h - m]] as const) {
    const up = y < h / 2 ? -1 : 1;
    g.lineStyle(0.9, 0xf2f2ee, 0.9).lineBetween(x, y, x, y + up * 9);
    g.fillStyle(homeColor, 0.95).fillTriangle(x, y + up * 9, x + 4.5 * (x < w / 2 ? 1 : -1), y + up * 7.2, x, y + up * 5.4);
  }
  // Goals: dark net interior, cross-hatching, white posts with a small depth tip.
  for (const top of [true, false]) {
    const goalW = w * 0.24, left = w / 2 - goalW / 2;
    const gy = top ? m - 5 : h - m, dir = top ? -1 : 1;
    g.fillStyle(0x0b1a14, 0.42).fillRect(left, gy, goalW, 5);
    g.lineStyle(0.6, 0xe8f2e4, 0.28);
    for (let x = left + 3; x < left + goalW; x += 4) g.lineBetween(x, gy, x + 2.5, gy + 5);
    g.lineStyle(1.8, 0xffffff, 0.95).lineBetween(left, gy, left, gy + dir * 5).lineBetween(left + goalW, gy, left + goalW, gy + dir * 5);
    g.lineStyle(1.8, 0xffffff, 0.95).lineBetween(left, gy, left + goalW, gy);
    g.fillStyle(0xd7e4d2, 0.8).fillRect(left - 0.8, gy + (top ? 0 : 0), 0.8, 5);
  }
  // Touchline bench lines and tech-area markings outside the pitch.
  g.lineStyle(1, 0xe5f0dc, 0.45);
  g.lineBetween(m * 0.5, h * 0.22, m * 0.5, h * 0.36).lineBetween(w - m * 0.5, h * 0.64, w - m * 0.5, h * 0.78);
  // LED board strip along the top margin in both club colours, alternating.
  const dots = Math.max(8, Math.floor(w / 14));
  for (let i = 0; i < dots; i++) {
    const x = m + (i + 0.5) * ((w - m * 2) / dots);
    g.fillStyle(i % 2 ? awayColor : homeColor, 0.5).fillRect(x - 1.6, m * 0.28, 3.2, 1.6);
  }
  // Floodlight glow: four soft concentric discs from the outer corners, cached.
  const glow = (x: number, y: number) => { for (let r = 3; r >= 1; r--) g.fillStyle(0xfff3cf, 0.018 * (4 - r)).fillCircle(x, y, Math.min(w, h) * 0.28 * r / 3); };
  glow(0, 0); glow(w, 0); glow(0, h); glow(w, h);
  // Outer vignette.
  g.lineStyle(m * 0.7, 0x07170d, 0.2).strokeRect(m * 0.35, m * 0.35, w - m * 0.7, h - m * 0.7);
}
