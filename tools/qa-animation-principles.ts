// Static checks for the live-moment animation principles (see docs/ANIMASYON-CALISMA.md).
// Reads the CSS and the art source; no browser. Exit code 1 on any failure.
import { readFileSync } from 'node:fs';

const css = readFileSync('src/components/match/liveMoment.css', 'utf8');
const art = readFileSync('src/components/match/momentArt.tsx', 'utf8');
const scene = readFileSync('src/components/match/LiveMoment.tsx', 'utf8');

let pass = 0;
let fail = 0;
const check = (label: string, ok: boolean, detail = '') => {
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? '✅' : '❌'} ${label}${!ok && detail ? ` | ${detail}` : ''}`);
};

// Collect every @keyframes block body (one level of nested braces).
function keyframeBlocks(source: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    let depth = 1;
    let i = re.lastIndex;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
    out.set(m[1], source.slice(re.lastIndex, i - 1));
  }
  return out;
}

const frames = keyframeBlocks(css);
const moment = [...frames.keys()].filter((name) => /^moment-/.test(name));

// 1. Only compositor-friendly properties are animated (transform, opacity), except the pre-existing
//    SVG paint/dash effects that the audit has already accepted.
const allowed = new Set(['transform', 'opacity', 'fill', 'stroke', 'stroke-width', 'stroke-dashoffset', 'stroke-opacity', 'r', 'd']);
for (const name of moment) {
  const props = [...frames.get(name)!.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
  const bad = props.filter((p) => !allowed.has(p));
  check(`@keyframes ${name}: animates only allowed properties`, bad.length === 0, bad.join(', '));
}

// 2. Anticipation: the arm-raise and reach keyframes start beyond their resting pose (a windup).
const armStops = [...(frames.get('moment-arm-raise') ?? '').matchAll(/(\d+)%\s*\{\s*transform:\s*rotate\((-?\d+)deg\)/g)];
check('moment-arm-raise has a windup hold before the sweep (>= 3 stops, first angle >= 40deg)',
  armStops.length >= 3 && Number(armStops[0][2]) >= 40, `stops=${armStops.length}`);
const reachFirst = /0%\s*\{\s*transform:\s*rotate\((-?\d+)deg\)/.exec(frames.get('moment-reach') ?? '');
check('moment-reach starts from a windup angle (+10deg, drawn back)', reachFirst !== null && Number(reachFirst[1]) === 10);

// 3. Follow-through: the arm-raise overshoots past rest (negative angle) and settles.
check('moment-arm-raise overshoots past rest and settles (follow-through)',
  /rotate\(-\d+deg\)/.test(frames.get('moment-arm-raise') ?? '') && /rotate\(2deg\)/.test(frames.get('moment-arm-raise') ?? ''));

// 4. Squash and stretch: the hop changes scale in both directions and returns to rest.
const hop = frames.get('moment-hop') ?? '';
check('moment-hop squashes before the jump and stretches in the air',
  /scale\(1\.04,\s*\.94\)/.test(hop) && /scale\(\.97,\s*1\.05\)/.test(hop) && /100%\s*\{\s*transform:none/.test(hop));

// 4b. Keeper dive (Ö1): animated in CSS, windup first, base transform is the final pose (reduced motion keeps it).
const dive = frames.get('moment-dive') ?? '';
const diveBase = /\.live-moment__dive\s*\{[^}]*transform:\s*rotate\(56deg\)[^}]*animation:\s*moment-dive\s+[\d.]+s/.test(css);
check('keeper dive is a CSS animation with a final-pose base transform (rotate 56deg)', diveBase);
const diveFirst = /0%\s*\{\s*transform:\s*rotate\((-?\d+)deg\)/.exec(dive);
check('moment-dive starts with a windup (lean back, negative angle)', diveFirst !== null && Number(diveFirst[1]) < 0);
check('moment-dive ends at the final pose (56deg)', /100%\s*\{\s*transform:\s*rotate\(56deg\)/.test(dive));
check('dive pivot is the hips: the rotated group sits inside translate(0 -22) and translate(0 22)',
  /translate\(0 -22\)[\s\S]*className=\{leanClass\}[\s\S]*translate\(0 22\)/.test(art) && /leanClass = diving \? 'live-moment__dive'/.test(art));
check('lean is a CSS class (dive and strike animated), no static rotate attribute on the body',
  /live-moment__strike/.test(art) && !/rotate\(\$\{lean\}\)/.test(art));

// 4c. Ball flights: each has its own keyframe, uses only transform, and the ball is wrapped so the outer translate survives.
for (const kind of ['goal', 'save', 'corner']) {
  check(`ball flight .live-moment__ball--${kind} is wired to moment-ball-${kind}`,
    new RegExp(`\\.live-moment__ball--${kind}\\s*\\{\\s*animation:\\s*moment-ball-${kind}\\b`).test(css) && frames.has(`moment-ball-${kind}`));
}
check('BallArt keeps its outer translate and puts the motion class on an inner group',
  /<g transform=\{`translate\(\$\{x\} \$\{y\}\)`\} aria-hidden="true"(?: data-testid="moment-ball")?>\s*<g className=\{motion \? `live-moment__ball live-moment__ball--\$\{motion\}` : undefined\}>/.test(art));
check('corner kick: the ball waits (anticipation) before it moves',
  /moment-ball-corner[\s\S]*?0%\s*\{[^}]*translate\(-84px,12px\)[^}]*\}\s*30%\s*\{[^}]*translate\(-84px,12px\)/.test(css));
check('celebration raise: each arm is pulled out to the side before it sweeps up (windup)',
  /moment-raise-l \{\s*0%\s*\{\s*transform:\s*rotate\(-40deg\)[^}]*\}\s*28%[^}]*\}\s*72%\s*\{\s*transform:\s*rotate\(8deg\)/.test(css) && /moment-raise-r \{\s*0%\s*\{\s*transform:\s*rotate\(40deg\)/.test(css));
check('penalty strike: leans back first, then into the ball at contact (lean forward, clockwise)',
  /moment-strike \{\s*0%\s*\{\s*transform:\s*rotate\(-4deg\)[^}]*\}\s*40%[^}]*\}\s*70%\s*\{\s*transform:\s*rotate\(10deg\)/.test(css));

// 5. Staging: the hop is only used for the goal pose (one main motion at a time).
check('live-moment__hop is applied only to the goal pose in momentArt.tsx',
  /pose === 'goal' \? 'live-moment__hop' : undefined/.test(art) && (art.match(/live-moment__hop/g) ?? []).length === 1);

// 5b. Substitution: the board swap is the only main motion; no scene-wide camera move.
check('substitution scene: no scene-wide camera move on top of the board swap',
  !/live-moment--sub > svg/.test(css) && /live-moment__sub-out[\s\S]*?live-moment__sub-in/.test(art) === true);

// 6. Timing: non-looping moment animations finish within 1.5 s (a sports moment must not drag).
const durations = [...css.matchAll(/\.live-moment__[\w-]+\s*\{[^}]*?animation:\s*(moment-[\w-]+)\s+([\d.]+)s([^;}]*)/g)];
// Tur 132G: the goal confetti was the only exception (1.9s). It now falls in 1.5s, so the rule has no exceptions.
const slow = durations.filter((d) => Number(d[2]) > 1.5 && !/infinite/.test(d[3]));
check(`non-looping moment animations are <= 1.5s (${durations.length} checked)`, slow.length === 0,
  slow.map((d) => `${d[1]} ${d[2]}s`).join(', '));

// 7. Reduced motion: every moment animation is removed under the reduced-motion rules.
check('reduced-motion rule removes .live-moment animations',
  /prefers-reduced-motion:reduce\)\s*\{\s*\.live-moment \*\s*\{\s*animation:none/.test(css));

// 8. Scene wiring: the penalty keeper uses the dive pose; the taker is always in the strike stance.
check('penalty keeper uses the dive pose when saving',
  /pose=\{setPiece\.outcome === 'save' \? 'dive' : 'sub'\}/.test(scene));
check('penalty taker stands in the strike stance', /pose="strike" label="Duran topu kullanan"/.test(scene));

console.log(`\n${pass}/${pass + fail} animasyon ilkesi kontrolü geçti.`);
if (fail > 0) process.exit(1);
