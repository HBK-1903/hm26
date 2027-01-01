// Tur 152 (wave 1): one timeline for the position scenes. The numbers in momentTiming.ts must agree with each other
// and with the CSS fallbacks, and every scene must settle quickly. Pure checks, no browser.
import { readFileSync } from 'node:fs';
import { MOMENT_BALL, MOMENT_TIMING, momentTimingVars } from '../src/components/match/momentTiming';

let passed = 0, failed = 0;
const check = (label: string, ok: boolean, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` | ${detail}` : ''}`); };
const css = readFileSync('src/components/match/liveMoment.css', 'utf8');
const near = (a: number, b: number, tol = 0.05) => Math.abs(a - b) <= tol;

// 1. Contact and result: the net and the ring follow the ball's landing.
const goalLand = MOMENT_BALL.goal.delay + MOMENT_BALL.goal.dur;
const penLand = MOMENT_BALL.penaltyGoal.delay + MOMENT_BALL.penaltyGoal.dur;
check('open-play goal: net bulges at the ball landing (±0.05 s)', near(MOMENT_TIMING.netOpen, goalLand), `net=${MOMENT_TIMING.netOpen} land=${goalLand.toFixed(2)}`);
check('penalty goal: net bulges at the ball landing (±0.05 s)', near(MOMENT_TIMING.netPenalty, penLand), `net=${MOMENT_TIMING.netPenalty} land=${penLand.toFixed(2)}`);
check('open-play ring opens after the net, not before it', MOMENT_TIMING.ringOpen >= MOMENT_TIMING.netOpen && MOMENT_TIMING.ringOpen - MOMENT_TIMING.netOpen <= 0.15);
check('penalty ring opens after the penalty net', MOMENT_TIMING.ringPenalty >= MOMENT_TIMING.netPenalty);

// 2. Settling: every scene's last beat ends by 2.2 s. The penalty is the longest scene: its contact is at 1.23 s and its impact ring runs 0.8 s after it opens (1.3 s), so it ends at 2.1 s.
const ends: Array<[string, number]> = [
  ['goal ball', goalLand], ['goal net', MOMENT_TIMING.netOpen + 0.7], ['goal ring', MOMENT_TIMING.ringOpen + 0.8],
  ['penalty ball', penLand], ['penalty ring', MOMENT_TIMING.ringPenalty + 0.8],
  ['save ball', MOMENT_BALL.save.delay + MOMENT_BALL.save.dur], ['corner ball', MOMENT_BALL.corner.delay + MOMENT_BALL.corner.dur],
  ['card raise', MOMENT_TIMING.cardRaiseDelay + 0.6], ['card slide', MOMENT_TIMING.tokenDelay + MOMENT_TIMING.tokenSlide],
  ['injury sag', MOMENT_TIMING.injuryDelay + MOMENT_TIMING.tokenSlide], ['sub token in', MOMENT_TIMING.subInDelay + MOMENT_TIMING.tokenSlide],
  ['sub board in', MOMENT_TIMING.subInBoard + 0.55], ['VAR phase in', MOMENT_TIMING.varPhaseIn + 0.35], ['VAR stamp', MOMENT_TIMING.varStamp + 0.32],
];
for (const [label, end] of ends) check(`${label} settles by 2.2 s`, end <= 2.2, `${end.toFixed(2)} s`);
const slowest = Math.max(...ends.map((e) => e[1]));
check('the whole timeline settles within 2.2 s', slowest <= 2.2, `slowest=${slowest.toFixed(2)} s`);

// 3. Injury: a short beat upright (0.5–0.8 s) before the sag.
check('injury: one short upright beat (0.5–0.8 s)', MOMENT_TIMING.injuryDelay >= 0.5 && MOMENT_TIMING.injuryDelay <= 0.8, `${MOMENT_TIMING.injuryDelay}`);
// 4. Substitution: the board IN row follows the token slide shortly (not a second later).
check('substitution: board IN row follows the token slide within 0.4 s', MOMENT_TIMING.subInBoard - MOMENT_TIMING.subInDelay <= 0.4 && MOMENT_TIMING.subInBoard > MOMENT_TIMING.subInDelay);
// 5. VAR: the goal fades out, then the monitor, then the stamp lands after the monitor is up.
check('VAR: goal fades before the monitor and the stamp lands after it', MOMENT_TIMING.varPhaseOut < MOMENT_TIMING.varPhaseIn && MOMENT_TIMING.varStamp > MOMENT_TIMING.varPhaseIn);

// 6. CSS fallbacks equal the timing values (the variables win at run time; fallbacks must not drift).
const fallback = (name: string) => { const m = css.match(new RegExp(`var\\(--${name},([\\d.]+)s\\)`)); return m ? Number(m[1]) : null; };
const pairs: Array<[string, number]> = [
  ['moment-phase-out-delay', MOMENT_TIMING.varPhaseOut], ['moment-phase-in-delay', MOMENT_TIMING.varPhaseIn],
  ['moment-stamp-delay', MOMENT_TIMING.varStamp], ['moment-sub-in-delay', MOMENT_TIMING.subInBoard],
  ['moment-sub-out-delay', MOMENT_TIMING.subOutBoard], ['moment-ring-open-delay', MOMENT_TIMING.ringOpen],
  ['moment-result-delay', MOMENT_TIMING.resultPenalty], ['moment-flash-delay', MOMENT_TIMING.flash],
  ['moment-card-delay', MOMENT_TIMING.cardRaiseDelay], ['net-delay', MOMENT_TIMING.netOpen],
];
for (const [name, value] of pairs) {
  const fb = fallback(name);
  check(`CSS fallback for --${name} equals the timing value`, fb !== null && Math.abs(fb - value) < 1e-9, `css=${fb} ts=${value}`);
}
// 7. Every CSS beat variable is set on the scene root.
const vars = momentTimingVars();
check('scene root sets every --moment-* beat variable', pairs.every(([name]) => `--${name}` in vars || name === 'net-delay'));

console.log(`\nZAMAN ÇİZELGESİ: ${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);
