// HM26 Match Engine v9 — Faz 2 presentation-only positioning checks.
// Pure geometry: no RNG, no Phaser, no engine state. Verifies terminal-era
// presentation rules (block shift, pressing, spacing, bounds) without touching the engine.
import { calculateRolePosition, spacePresentationTargets, toStadiumPoint, type PitchPoint } from '../src/engine/pitch-ai';
import { pitchTerminalCue } from '../src/components/assets/pitchPresentation';

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail: string) => results.push({ name, pass, detail });
const inBounds = (p: PitchPoint) => p.x >= 8 && p.x <= 92 && p.y >= 6 && p.y <= 94;
const dist = (a: PitchPoint, b: PitchPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// 1. Ball-side block shift: 9–14 units on a flank, near nil in the centre; far-side tuck-in is bounded.
{
  const centreCB = calculateRolePosition('CB', 'home', false, { x: 50, y: 80 }, { x: 50, y: 50 });
  const flankCB = calculateRolePosition('CB', 'home', false, { x: 50, y: 80 }, { x: 90, y: 50 });
  const shiftFlank = flankCB.x - 50;
  const pass = Math.abs(centreCB.x - 50) < 0.5 && shiftFlank >= 9 && shiftFlank <= 14.5 && [centreCB, flankCB].every(inBounds);
  check('Defensive block slides toward a flank ball by 9–14 units, not in the centre', pass,
    `centre x=${centreCB.x.toFixed(2)} flank x=${flankCB.x.toFixed(2)} shift=${shiftFlank.toFixed(2)}`);
}

// 2. Pressing defence: front line steps up, presser engages more than a non-presser.
{
  const base = { x: 50, y: 30 }, ball = { x: 50, y: 60 };
  const idle = calculateRolePosition('ST', 'away', false, base, ball);
  const pressing = calculateRolePosition('ST', 'away', false, base, ball, { pressing: true });
  const presser = calculateRolePosition('ST', 'away', false, base, ball, { pressing: true, presser: true });
  const pass = pressing.y > idle.y && presser.y > pressing.y && [idle, pressing, presser].every(inBounds);
  check('Pressing defence steps up; the designated presser engages further', pass,
    `idle y=${idle.y.toFixed(2)} pressing y=${pressing.y.toFixed(2)} presser y=${presser.y.toFixed(2)}`);
}

// 3. Attacking runs keep attack direction (home attacks toward y=0; away mirrored).
{
  const homeST = calculateRolePosition('ST', 'home', true, { x: 50, y: 20 }, { x: 60, y: 50 });
  const awayST = calculateRolePosition('ST', 'away', true, { x: 50, y: 80 }, toStadiumPoint('away', { x: 60, y: 50 }));
  const pass = homeST.y < 20 && awayST.y > 80 && [homeST, awayST].every(inBounds);
  check('Striker runs in behind in the attack direction on both ends', pass,
    `home y=${homeST.y.toFixed(2)} away y=${awayST.y.toFixed(2)}`);
}

// 4. Wide roles: on-ball flank hugs the touchline; underlap on the far side comes inside.
{
  const wgOnBall = calculateRolePosition('WG', 'home', true, { x: 85, y: 30 }, { x: 88, y: 50 });
  const wgFar = calculateRolePosition('WG', 'home', true, { x: 85, y: 30 }, { x: 15, y: 50 });
  const pass = wgOnBall.x > 85 && wgFar.x < 85 && [wgOnBall, wgFar].every(inBounds);
  check('Wide attackers hug the ball-side touchline and underlap on the far side', pass,
    `ball-side x=${wgOnBall.x.toFixed(2)} far x=${wgFar.x.toFixed(2)}`);
}

// 5. Spacing: close free teammates are separated; far points untouched; bounded; deterministic.
{
  const points: PitchPoint[] = [{ x: 50, y: 50 }, { x: 51, y: 50.5 }, { x: 20, y: 70 }, { x: 90, y: 90 }];
  const a = spacePresentationTargets(points);
  const b = spacePresentationTargets(points);
  const gap = dist(a[0], a[1]);
  const deterministic = JSON.stringify(a) === JSON.stringify(b);
  const bounded = a.every(inBounds);
  const farUntouched = Math.abs(a[2].x - 20) < 0.5 && Math.abs(a[2].y - 70) < 0.5;
  check('Spacing separates close teammates, is deterministic, bounded, and leaves distant points', gap > dist(points[0], points[1]) && deterministic && bounded && farUntouched,
    `gap ${dist(points[0], points[1]).toFixed(2)}→${gap.toFixed(2)} deterministic=${deterministic} bounded=${bounded} far=${farUntouched}`);
}

// 6. Coincident points still separate (no NaN from zero-length vector).
{
  const a = spacePresentationTargets([{ x: 40, y: 40 }, { x: 40, y: 40 }]);
  const pass = a.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && inBounds(p)) && dist(a[0], a[1]) > 0;
  check('Coincident targets separate without NaN', pass, `d=${dist(a[0], a[1]).toFixed(2)}`);
}

// 7. Terminal cues map only recorded facts: turnover/block to the credited actor, foul to a plain marker, others none.
{
  const turnover = pitchTerminalCue({ kind: 'press_turnover', zone: 'C-A', fromId: 'a', byId: 'b' });
  const dispossessedNoActor = pitchTerminalCue({ kind: 'dispossessed', zone: 'C-A', fromId: 'a' });
  const block = pitchTerminalCue({ kind: 'shot', zone: 'C-A', shooterId: 'a', outcome: 'blocked', blockerId: 'k' });
  const lineClear = pitchTerminalCue({ kind: 'shot', zone: 'C-A', shooterId: 'a', outcome: 'line_clearance', blockerId: 'k' });
  const saved = pitchTerminalCue({ kind: 'shot', zone: 'C-A', shooterId: 'a', outcome: 'save', keeperId: 'g' });
  const foul = pitchTerminalCue({ kind: 'foul', zone: 'C-A' });
  const recycle = pitchTerminalCue({ kind: 'recycle', zone: 'C-A' });
  const none = pitchTerminalCue(undefined);
  const pass = JSON.stringify(turnover) === JSON.stringify({ kind: 'defensive_ring', actorId: 'b' })
    && dispossessedNoActor.kind === 'none'
    && JSON.stringify(block) === JSON.stringify({ kind: 'block', actorId: 'k' })
    && JSON.stringify(lineClear) === JSON.stringify({ kind: 'block', actorId: 'k' })
    && saved.kind === 'none' && foul.kind === 'foul' && recycle.kind === 'none' && none.kind === 'none';
  check('Terminal cues use only recorded actors; missing actors and non-block shots produce no ring', pass,
    `turnover=${turnover.kind} noActor=${dispossessedNoActor.kind} block=${block.kind} save=${saved.kind} foul=${foul.kind}`);
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? '✅' : '❌'} ${r.name} | ${r.detail}`);
console.log(`\nPITCH-PRESENTATION: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
