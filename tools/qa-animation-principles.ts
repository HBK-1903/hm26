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

// Tur 138: tokens replaced the figures. Motion is horizontal only, so the checks below follow the new keyframes:
// anticipation (a hold before the move), follow-through (the lunge settles without a rotation), ball waits, and one main motion.

// 2. Anticipation: a lunge holds at its start offset before it reaches (windup), then settles at rest.
const lunge = frames.get('moment-lunge') ?? '';
check('moment-lunge has a windup hold before the reach (0% and 30% share the start offset)',
  /0%\s*\{\s*transform:\s*translateX\(var\(--mv-from,0px\)\)\s*;?\s*\}\s*30%\s*\{\s*transform:\s*translateX\(var\(--mv-from,0px\)\)/.test(lunge));
// 3. Follow-through: the lunge reaches the peak and settles at rest, with no overshoot past the layout spot.
check('moment-lunge reaches its peak, then settles at rest (follow-through, no overshoot)',
  /72%\s*\{\s*transform:\s*translateX\(var\(--mv-peak,0px\)\)/.test(lunge) && /100%\s*\{\s*transform:\s*none/.test(lunge));
// 3b. Slide: a single ease-out move from the start offset to rest.
const slide = frames.get('moment-slide') ?? '';
check('moment-slide moves from its start offset to rest in one ease-out step',
  /from\s*\{\s*transform:\s*translateX\(var\(--mv-from,0px\)\)\s*;?\s*\}\s*to\s*\{\s*transform:\s*none/.test(slide));

// 4. Tokens move horizontally only: no rotation, no vertical or scale change on any token keyframe.
for (const name of ['moment-slide', 'moment-lunge', 'moment-sway']) {
  const body = frames.get(name) ?? '';
  check(`@keyframes ${name} is horizontal only (translateX, no rotate, translateY or scale)`,
    /translateX/.test(body) && !/rotate|translateY|scale|translate\(/.test(body));
}
check('token motion classes are wired to their keyframes',
  /\.live-moment__slide\s*\{\s*animation:\s*moment-slide\b/.test(css) && /\.live-moment__lunge\s*\{\s*animation:\s*moment-lunge\b/.test(css)
  && /\.live-moment__sway\s*\{\s*animation:\s*moment-sway\b[^}]*infinite\s+alternate/.test(css));
check('the figure lean and hop classes are gone (no rotate-based body motion left)',
  !/live-moment__(hop|dive|strike|arm-raise|raise|reach|cheer|breathe)\b/.test(css) && !/live-moment__(hop|dive|strike)\b/.test(art + scene));

// 4b. The token is the on-pitch token: no figure body, no hashed shirt number, and each motion comes from the move prop.
check('momentArt draws pitch tokens (PitchToken), not figures', /export const PitchToken/.test(art) && !/FigureBody|FigureHead|useArtPortrait/.test(art));
check('no hashed shirt numbers in the moment scene (numbers come from the squad row)', !/shirtNumber|moment-shirt-number/.test(art + scene));
check('moment token motion is passed as a horizontal move prop', /move=\{\{ kind: 'slide'/.test(scene) && /move=\{\{ kind: 'lunge'/.test(scene) && /move=\{\{ kind: 'sway' \}\}/.test(scene));

// 4c. Ball flights: each has its own keyframe, uses only transform, and the ball is wrapped so the outer translate survives.
// The pitch runs vertically, so the ball flies along Y. The old mirrored X offset (--mv-dir) is gone.
for (const kind of ['goal', 'save', 'corner', 'penalty-goal', 'penalty-save', 'penalty-miss']) {
  const name = `moment-ball-${kind}`;
  check(`ball flight .live-moment__ball--${kind} is wired to ${name}`,
    new RegExp(`\\.live-moment__ball--${kind}\\s*\\{\\s*animation:\\s*${name}\\b`).test(css) && frames.has(name));
}
check('ball flights no longer use the mirrored --mv-dir offset', !/mv-dir/.test(css) && !/mv-dir/.test(art));
check('BallArt keeps its outer translate and puts the motion class on an inner group',
  /<g transform=\{`translate\(\$\{x\} \$\{y\}\)`\} aria-hidden="true" data-testid="moment-ball">\s*<g className=\{motion \? `live-moment__ball live-moment__ball--\$\{motion\}` : undefined\}>/.test(art));
check('corner kick: the ball waits (anticipation) before it moves',
  /moment-ball-corner[\s\S]*?0%\s*\{[^}]*translate\(-162px,-28px\)[^}]*\}\s*30%\s*\{[^}]*translate\(-162px,-28px\)/.test(css));
check('save and penalty flights move on Y (vertical pitch)',
  /moment-ball-save\s*\{[^}]*translateY\(84px\)/.test(css) && /moment-ball-penalty-goal\s*\{[^}]*translateY\(59px\)/.test(css));

// 5. Staging: one main motion at a time. The scorer's sway is the only celebration; the sub board swap stays the main sub motion.
check('the goal scorer celebrates with the sway only (no hop, no raised arms)',
  /kind: 'sway' \}\}/.test(scene) && (scene.match(/kind: 'sway'/g) ?? []).length >= 1);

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

// 8. Scene wiring: the penalty keeper lunges when saving; the taker runs in with a windup (lunge) before the strike.
check('penalty keeper lunges when saving',
  /pose=\{setPiece\.outcome === 'save' \? 'dive' : 'sub'\}[\s\S]{0,400}kind: 'lunge', from: -12, peak: 3/.test(scene));
check('penalty taker runs in with a windup before the strike (lunge)',
  /pose="strike" label="Duran topu kullanan"[\s\S]{0,260}kind: 'lunge', from: -10, peak: 2/.test(scene));

// 9. No camera zoom (Tur 151): match scenes never zoom or pan the camera; the framing is fixed per scene.
check('no zoom: the shot close-up class, its origin and its keyframes are removed from the scene and CSS',
  !/live-moment__shot|--cam-origin|--cam-dur|moment-shot-cam|moment-camera/.test(scene + css));
check('no zoom: the scene never sets a per-shot camera style on the svg',
  !/shotCamera|shotTarget|shotDuration/.test(scene));
check('no zoom: the goal, save and penalty scenes keep their ball and token motion only',
  /BallArt id=\{gid\} x=\{180\} y=\{BALL_GOAL_Y\} motion="goal"/.test(scene) && /motion="save"/.test(scene));
// 9b. Save ring (Tur 151 wave 1): a keeper save is not a goal or a final whistle, so it has no impact ring.
check('save: no impact ring (live-moment__save-ring removed; goal ring stays)', !/save-ring/.test(scene + css) && /live-moment__goal-ring/.test(scene));

const subDesk = readFileSync('src/components/match/subDesk.css', 'utf8');
const picker = readFileSync('src/components/match/LiveSubPicker.tsx', 'utf8');
// 9c. Wave 3 (Tur 152): the award ceremony loops a few times and rests; no endless animation remains.
const awardCss = readFileSync('src/components/match/matchAward.css', 'utf8');
check('award ceremony: no infinite animation (every loop is finite and rests at its start pose)', !/infinite/.test(awardCss));
// 10. Full-time line-up (Tur 140): our player, referee and opponent discs; the referee has no card.
check('full-time: bench shows our kit, the referee and the opponent kit (three discs)',
  /<FullTimeBench id=\{gid\} outcome=\{moment\.outcome\} kit=\{kit\} opponentKit=\{opponentKit\} \/>/.test(scene)
  && /<RefereeArt id=\{id\} x=\{180\} \/>/.test(art) && /data-testid=\"moment-bench\"/.test(art));
check('referee token renders no card when no card colour is given', /\{color && <g transform=\"translate\(-6 -32\)/.test(art) && /color\?: 'red' \| 'yellow' \| null/.test(art));
// 11. Sub-desk focus (Tur 140): no scroll-margin-bottom on cards (it pushed a focused card above the scroller top),
// the dock sits in the drawer's bottom padding, and the scroll padding is measured, not a fixed value.
check('sub-desk focus: no scroll-margin-bottom on cards (large margin pushes focused cards under the top edge)', !/scroll-margin-bottom/.test(subDesk.replace(/\/\*[\s\S]*?\*\//g, '')));
check('sub-desk focus: dock sticks into the drawer bottom padding (bottom:-24px)', /\.sub-desk__dock \{ position:sticky; bottom:-24px;/.test(subDesk));
check('sub-desk focus: scroll-padding-bottom is measured from the dock (height + gap + 4px)', /Math\.ceil\(d\.height \+ gap\) \+ 4/.test(picker));

console.log(`\n${pass}/${pass + fail} animasyon ilkesi kontrolü geçti.`);
if (fail > 0) process.exit(1);
