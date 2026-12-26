// HM26 Match Engine v9 — Faz 2 presentation-only positioning checks.
// Pure geometry: no RNG, no Phaser, no engine state. Verifies terminal-era
// presentation rules (block shift, pressing, spacing, bounds) without touching the engine.
import { calculateRolePosition, leadPassPoint, packBoxTargets, pitchCarryRhythmMs, pitchSetPieceMs, pitchShotPrepMs, spacePresentationTargets, subZoneFor, subZonePoint, supportTrianglePoint, toStadiumPoint, type PitchPoint } from '../src/engine/pitch-ai';
import { ALL_ZONES } from '../src/engine/zones';
import { CRITICAL_STRIKE_RATE, criticalMomentKind, isStrikeMoment } from '../src/engine/liveBroadcast';
import type { DemoMatchEvent } from '../src/store/game';
import type { CoreMatchEvent } from '../src/engine/core/types';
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

// ── Faz 1: 5 yatay şerit × 4 dikey bant alt bölge sunumu (ZoneId değişmez) ──
{
  const groups = ['GK', 'CB', 'FB', 'WB', 'DM', 'CM', 'AM', 'WG', 'ST'] as const;
  const intents = [undefined, 'cross', 'through', 'switch', 'progressive', 'backpass'] as const;
  const seen = new Set<string>();
  let inRange = true, deterministic = true;
  for (const zone of ALL_ZONES) for (const group of groups) for (const intent of intents) for (const role of ['from', 'to'] as const) {
    const a = subZoneFor(zone, group, intent, role), b = subZoneFor(zone, group, intent, role);
    if (a.lane < 0 || a.lane > 4 || a.band < 0 || a.band > 3) inRange = false;
    if (a.lane !== b.lane || a.band !== b.band) deterministic = false;
    seen.add(`${a.lane}.${a.band}`);
  }
  check('Sub-zone grid: every engine zone × role × intent lands in 5 lanes × 4 bands, deterministically', inRange && deterministic,
    `distinct cells used=${seen.size}/20`);
  check('Sub-zone grid spreads actors over at least 12 of the 20 cells', seen.size >= 12, `cells=${seen.size}`);
  const wideL = subZoneFor('L-M', 'WG', undefined, 'to'), centreST = subZoneFor('C-A', 'ST', undefined, 'to'), centreCB = subZoneFor('C-D', 'CB', undefined, 'to');
  const crossFB = subZoneFor('L-A', 'FB', 'cross', 'from');
  check('Roles pick lanes and bands: touchline wide men, forwards high, centre-backs low, cross from the flank reaches the box band',
    wideL.lane === 0 && centreST.band === 3 && centreCB.band === 0 && crossFB.band === 3 && crossFB.lane === 0,
    `WG=${JSON.stringify(wideL)} ST=${JSON.stringify(centreST)} CB=${JSON.stringify(centreCB)} crossFB=${JSON.stringify(crossFB)}`);
  const points = new Set<string>();
  for (let lane = 0; lane < 5; lane++) for (let band = 0; band < 4; band++) {
    const p = subZonePoint({ lane, band });
    points.add(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    if (!inBounds(p)) inRange = false;
  }
  check('All 20 sub-zone centres are distinct and inside the pitch bounds', points.size === 20 && inRange, `points=${points.size}`);
}

// ── Faz 2: tempo ve hareket (lead pass, destek üçgeni, kutu paketleme, ritim, duran top) ──
{
  const home = leadPassPoint({ x: 50, y: 60 }, 'home', 'through'), away = leadPassPoint({ x: 50, y: 40 }, 'away', 'through');
  check('Lead pass: the target sits ahead of the receiver toward the attacked goal for both sides', home.y < 60 && away.y > 40 && inBounds(home) && inBounds(away),
    `home y=${home.y.toFixed(2)} away y=${away.y.toFixed(2)}`);
  const a = { x: 40, y: 60 }, b = { x: 60, y: 60 };
  const apex = supportTrianglePoint(a, b, 'home');
  const sideA = Math.hypot(apex.x - a.x, apex.y - a.y), sideB = Math.hypot(apex.x - b.x, apex.y - b.y);
  check('Third-man support forms an equilateral triangle with the pass line and points forward', Math.abs(sideA - 20) < 0.05 && Math.abs(sideB - 20) < 0.05 && apex.y < 60,
    `sides=${sideA.toFixed(2)},${sideB.toFixed(2)} apex=${apex.x.toFixed(1)},${apex.y.toFixed(1)}`);
  const shallow = [{ x: 30, y: 60 }, { x: 70, y: 60 }];
  const deepPoints = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 50, y: 22 }];
  const packedNotDeep = packBoxTargets(shallow, 'home', false);
  const packedDeep = packBoxTargets(deepPoints, 'home', true);
  const spreadBefore = Math.abs(deepPoints[0].x - deepPoints[1].x), spreadAfter = Math.abs(packedDeep[0].x - packedDeep[1].x);
  const gaps = packedDeep.flatMap((p, i) => packedDeep.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
  check('Box packing compresses attackers only when the ball is in the final band, keeping spacing', packedNotDeep[0].x === 30 && spreadAfter < spreadBefore && Math.min(...gaps) >= 4.5,
    `shallow kept=${packedNotDeep[0].x} spread ${spreadBefore}→${spreadAfter.toFixed(2)} minGap=${Math.min(...gaps).toFixed(2)}`);
  const rhythm = [pitchCarryRhythmMs(200, 0), pitchCarryRhythmMs(200, 1)];
  check('Carry rhythm alternates long and short touches', rhythm[0] !== rhythm[1] && rhythm[0] > 200 && rhythm[1] < 200, `rhythm=${rhythm.join('/')}`);
  const preps = [1, 2, 4].map((speed) => pitchShotPrepMs([640, 260, 90][speed === 1 ? 0 : speed === 2 ? 1 : 2]));
  check('Shot preparation is 100–150 ms at every presentation speed', preps.every((ms) => ms >= 100 && ms <= 150), `preps=${preps.join('/')}`);
  const setPiece = [640, 260, 90].map((ms) => pitchSetPieceMs(ms));
  check('Set-piece arrangement is 250–350 ms at every presentation speed', setPiece.every((ms) => ms >= 250 && ms <= 350), `setPiece=${setPiece.join('/')}`);
}

// ── Faz 3: kritik anlarda yavaşlatma sınıflandırması (yalnız kayıtlı olaylar) ──
{
  const ev = (over: Partial<DemoMatchEvent>) => ({ minute: 10, text: 'x', kind: 'info', side: 'home', ...over }) as unknown as DemoMatchEvent;
  const penaltyFact = { type: 'RESTART_AWARDED', minute: 33, side: 'away', restartType: 'penalty' } as unknown as CoreMatchEvent;
  const cases: [string, DemoMatchEvent, readonly CoreMatchEvent[], string | null][] = [
    ['gol', ev({ kind: 'goal' }), [], 'goal'],
    ['kurtarış', ev({ kind: 'save' }), [], 'save'],
    ['VAR', ev({ kind: 'var' }), [], 'var'],
    ['kırmızı kart', ev({ kind: 'card', anim: { outcome: 'red' } as never }), [], 'red'],
    ['şut', ev({ kind: 'chance', anim: { eventType: 'shot' } as never }), [], 'shot'],
    ['direk', ev({ kind: 'chance', anim: { eventType: 'woodwork' } as never }), [], 'woodwork'],
    ['penaltı (kayıtlı restart)', ev({ kind: 'info', minute: 33, side: 'away' }), [penaltyFact], 'penalty'],
    ['sıradan bilgi', ev({ kind: 'info' }), [], null],
    ['sarı kart', ev({ kind: 'card', anim: { outcome: 'yellow' } as never }), [], null],
  ];
  const mismatches = cases.filter(([, e, core, want]) => criticalMomentKind(e, core) !== want).map(([name]) => name);
  check('Critical moments are classified only from recorded events: goal, save, VAR, red, shot, woodwork, penalty', mismatches.length === 0,
    mismatches.length ? `mismatch: ${mismatches.join(', ')}` : `${cases.length} cases`);
  check('Strikes (shot, woodwork, penalty) slow to 0.7× at impact; goals and saves do not add a strike rate', CRITICAL_STRIKE_RATE === 0.7
    && isStrikeMoment('shot') && isStrikeMoment('woodwork') && isStrikeMoment('penalty') && !isStrikeMoment('goal') && !isStrikeMoment('save') && !isStrikeMoment(null),
    `rate=${CRITICAL_STRIKE_RATE}`);
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? '✅' : '❌'} ${r.name} | ${r.detail}`);
console.log(`\nPITCH-PRESENTATION: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
