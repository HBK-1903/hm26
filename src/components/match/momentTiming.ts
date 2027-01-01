/**
 * Single source of timing for match moment scenes (Tur 151, wave 1).
 * Values are seconds unless the name says otherwise. Changing a value here changes the
 * scene; the tests in tools/e2e-animation-frames.mjs and tools/qa-animation-principles.ts
 * assert these same beats. Keep the numbers in sync with those tests.
 */
export const MOMENT_TIMING = {
  /** Open-play goal: the net bulges exactly at the ball's landing (MOMENT_BALL.goal lands at 0.15 + 0.6 s). */
  netOpen: 0.75,
  /** Penalty goal: the net bulges at the ball's landing (ball lands at about 1.23 s). */
  netPenalty: 1.2,
  /** Penalty goal: impact ring starts after the net. */
  ringPenalty: 1.3,
  /** Celebration sway starts after the scene has settled. */
  swayDelay: 1.2,
  /** Substitution: the incoming player slides in after the outgoing one. */
  subInDelay: 0.6,
  /** Injury: the player stays upright for one short beat before he sags (Tur 152: 1.0 s to 0.6 s). */
  injuryDelay: 0.6,
  /** Default start of a token move. */
  tokenDelay: 0.1,
  /** Card: the referee and card scene settles after its slide. */
  cardRaiseDelay: 0.25,
  /** Card and injury slides last this long before the scene rests. */
  tokenSlide: 0.8,
  /** Open-play goal: the impact ring opens after the net has bulged. */
  ringOpen: 0.8,
  /** Goal flash, one short beat after the strike. */
  flash: 0.1,
  /** Penalty: the result text opens once the ball has landed. */
  resultPenalty: 1.3,
  /** VAR overturn: the goal scene fades out, then the VAR screen fades in. */
  varPhaseOut: 1.0,
  varPhaseIn: 1.1,
  /** VAR decision stamp lands after the monitor has settled. */
  varStamp: 1.6,
  /** Substitution board: the OUT row lights first, then the IN row. */
  subOutBoard: 0.2,
  subInBoard: 0.8,
} as const;

/** Ball flights: delay (lead-in before the kick) and duration, in seconds. Ball and its trail read the same pair. */
export const MOMENT_BALL = {
  goal: { delay: 0.15, dur: 0.6 },
  save: { delay: 0.2, dur: 0.65 },
  corner: { delay: 0.2, dur: 1.2 },
  penaltyGoal: { delay: 0.73, dur: 0.5 },
  penaltySave: { delay: 0.76, dur: 0.62 },
  penaltyMiss: { delay: 0.73, dur: 0.55 },
} as const;

/** Scene beats that CSS animates directly. liveMoment.css reads each as var(--moment-<kebab>-delay, fallback). */
const CSS_BEATS: Array<[keyof typeof MOMENT_TIMING, string]> = [
  ['ringOpen', 'ring-open'],
  ['flash', 'flash'],
  ['resultPenalty', 'result'],
  ['varPhaseOut', 'phase-out'],
  ['varPhaseIn', 'phase-in'],
  ['varStamp', 'stamp'],
  ['subOutBoard', 'sub-out'],
  ['subInBoard', 'sub-in'],
  ['cardRaiseDelay', 'card'],
  ['tokenDelay', 'token'],
];

/** CSS custom properties on the scene root; liveMoment.css reads them (the fallbacks in CSS equal these values). */
export function momentTimingVars(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, beat] of Object.entries(MOMENT_BALL)) {
    const key = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    out[`--ball-${key}-delay`] = `${beat.delay}s`;
    out[`--ball-${key}-dur`] = `${beat.dur}s`;
  }
  for (const [beat, key] of CSS_BEATS) out[`--moment-${key}-delay`] = `${MOMENT_TIMING[beat]}s`;
  return out;
}

