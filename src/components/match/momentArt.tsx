import React from 'react';
import { MOMENT_TIMING } from './momentTiming';

// Broadcast illustration kit for LiveMoment, drawn in code (SVG). The scene is a top-down strip of the pitch.
// Players are the same round tokens as the on-pitch view: kit disc, dark rim, trim ring, shirt number and a
// keeper diamond. No characters are drawn. Positions are illustrative: the moment data has no tracked coordinates,
// so tokens show the shape of the play, not exact spots. Movement is horizontal only (CSS translateX on an inner
// group); the layout position is the final state, so reduced motion shows the finished play.
// Every <defs> id is prefixed by the caller's `id` (from useId), so two scenes mounted together do not share paint.

export type ArtKit = { fill: string; outline: string };
export type ArtActor = { id: string; name: string } | null;
export type TokenMotion = 'none' | 'slide' | 'lunge' | 'sway';
/** Horizontal motion for one token. `from` and `peak` are offsets from the layout x, in scene units. */
export type TokenMove = { kind: TokenMotion; from?: number; peak?: number; delay?: number };

export const PITCH_WIDTH = 360;
/** Centre line of the players on the strip. The bottom edge (centre + about 11) stays above the 126 safe line. */
export const TOKEN_ROW = 104;

/** Shared paint for one scene: grass, contact shadow, ball, net and VAR screen. */
export const MomentDefs: React.FC<{ id: string }> = ({ id }) => <defs>
  <linearGradient id={`${id}-grass`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b7a4c" /><stop offset="1" stopColor="#5aa365" /></linearGradient>
  <radialGradient id={`${id}-contact`}><stop offset="0" stopColor="#031009" stopOpacity=".62" /><stop offset="1" stopColor="#031009" stopOpacity="0" /></radialGradient>
  <radialGradient id={`${id}-ball`} cx=".38" cy=".34" r=".78"><stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#e6ece7" /><stop offset="1" stopColor="#aebcb3" /></radialGradient>
  <radialGradient id={`${id}-ball-shade`} cx=".42" cy=".38" r=".72"><stop offset=".55" stopColor="#0b1a14" stopOpacity="0" /><stop offset="1" stopColor="#0b1a14" stopOpacity=".42" /></radialGradient>
  {(Object.keys(BALL_TRAIL_SPAN) as BallMotion[]).map((m) => {
    const [x1, y1, x2, y2] = BALL_TRAIL_SPAN[m];
    return <linearGradient key={m} id={`${id}-trail-${m}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}><stop offset="0" stopColor="#fff4cf" stopOpacity="0" /><stop offset="1" stopColor="#fff4cf" stopOpacity=".95" /></linearGradient>;
  })}
  <radialGradient id={`${id}-ball-spec`}><stop offset="0" stopColor="#ffffff" stopOpacity=".95" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></radialGradient>
  <pattern id={`${id}-net`} width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 0H7M0 0V7" stroke="#eef5e6" strokeOpacity=".55" strokeWidth=".6" fill="none" /></pattern>
  <linearGradient id={`${id}-screen`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#24634f" /><stop offset="1" stopColor="#0f3a2e" /></linearGradient>
  <pattern id={`${id}-scan`} width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="#000" fillOpacity=".22" /></pattern>
</defs>;

/**
 * The attacking half of the pitch, seen from above, with the goal at the top of the strip, so play runs vertically.
 * Scale: 1 m = 5 scene units. Goal line at y 12, centre line x 180. Penalty area 40.3 m wide (x 79–281) and 16.5 m deep,
 * six-yard box 18.3 m wide (x 134–226), penalty spot 11 m out (y 67), arc 9.15 m. Goal 7.32 m wide, drawn at the goal line.
 * `home`/`away` colour the touchline ad boards; the run-off behind the goal line is darker so the net reads as outside play.
 */
export const MomentStadium: React.FC<{ id: string; home: ArtKit; away: ArtKit; ballIn?: boolean; netDelay?: string }> = ({ id, home, away, ballIn, netDelay }) => <g aria-hidden="true">
  <rect width={PITCH_WIDTH} height="200" fill={`url(#${id}-grass)`} />
  {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x="0" y={12 + i * 28} width={PITCH_WIDTH} height="14" fill="#ffffff" opacity=".045" />)}
  <rect x="0" y="0" width={PITCH_WIDTH} height="12" fill="#1f4a33" />
  {Array.from({ length: 8 }, (_, i) => <rect key={`l${i}`} x="0" y={i * 25} width="8" height="25" fill={i % 2 ? home.fill : away.fill} opacity=".9" />)}
  {Array.from({ length: 8 }, (_, i) => <rect key={`r${i}`} x="352" y={i * 25} width="8" height="25" fill={i % 2 ? away.fill : home.fill} opacity=".9" />)}
  <g fill="none" stroke="#eef4e2" strokeWidth="1.6" strokeLinecap="square" opacity=".92">
    <path d="M10 12H350" />
    <path d="M10 12V200M350 12V200" />
    <path d="M79 12V94.5H281V12" />
    <path d="M134 12V39.5H226V12" />
    <path d="M143.5 94.5A45.75 45.75 0 0 0 216.5 94.5" />
    <path d="M10 17A5 5 0 0 0 15 12M345 12A5 5 0 0 0 350 17" />
  </g>
  <circle cx="180" cy="67" r="1.9" fill="#eef5e4" opacity=".95" />
  <MomentGoal id={id} x={150} y={0} w={60} h={12} ballIn={ballIn} netDelay={netDelay} />
</g>;

/** Goal on the goal line, 12 m wide (stylised: wider than a real 7.32 m goal so it reads next to the tokens). Thick posts, a crossbar and a net mesh. */
export const MomentGoal: React.FC<{ id: string; x: number; y: number; w: number; h: number; ballIn?: boolean; netDelay?: string }> = ({ id, x, y, w, h, ballIn, netDelay }) => {
  const mesh = [
    ...Array.from({ length: Math.floor(w / 5) - 1 }, (_, i) => `M${x + (i + 1) * 5} ${y}V${y + h}`),
    ...Array.from({ length: Math.floor(h / 4) - 1 }, (_, j) => `M${x} ${y + (j + 1) * 4}H${x + w}`),
  ].join('');
  return <g aria-hidden="true" className={ballIn ? 'live-moment__net' : undefined} style={ballIn && netDelay ? { '--net-delay': netDelay } as React.CSSProperties : undefined}>
    <rect x={x} y={y} width={w} height={h} fill={`url(#${id}-net)`} opacity=".92" />
    <path d={mesh} fill="none" stroke="#eef4e2" strokeWidth=".5" opacity=".38" />
    <path d={`M${x} ${y + h}V${y}H${x + w}V${y + h}`} fill="none" stroke="#f7f4e6" strokeWidth="3.2" strokeLinejoin="round" />
  </g>;
};

/** Pitch-token ink: dark text on light kits, light text on dark kits. Falls back to light text for non-hex colours. */
const numberInk = (hex: string): string => {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return '#fff5df';
  const value = parseInt(match[1], 16);
  const luma = 0.299 * ((value >> 16) & 255) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255);
  return luma > 150 ? '#182c24' : '#fff5df';
};

/**
 * The on-pitch token: contact shadow, dark rim, kit disc, trim ring and shirt number. The keeper is a diamond.
 * Optional marks mirror the pitch: a card, an injury badge, and a medical cross for the medic.
 */
export const PitchToken: React.FC<{ id: string; kit: ArtKit; number?: number | null; keeper?: boolean; card?: 'red' | 'yellow' | null; injured?: boolean; medic?: boolean }> = ({ id, kit, number = null, keeper = false, card = null, injured = false, medic = false }) => {
  const ink = numberInk(kit.fill);
  return <g>
    <ellipse cx="0" cy="8.6" rx="8.4" ry="2.6" fill={`url(#${id}-contact)`} />
    {keeper
      ? <g transform="rotate(45)">
        <rect x="-6.6" y="-6.6" width="13.2" height="13.2" rx="1.2" fill="#ffffff" fillOpacity=".92" />
        <rect x="-5.4" y="-5.4" width="10.8" height="10.8" rx="1" fill="#0b1a14" fillOpacity=".9" />
        <rect x="-4.3" y="-4.3" width="8.6" height="8.6" rx=".8" fill={kit.fill} stroke={kit.outline} strokeWidth="1.2" />
      </g>
      : <g>
        <circle r="9.2" fill="#0b1a14" fillOpacity=".9" />
        <circle r="8" fill={kit.fill} stroke={kit.outline} strokeWidth="1.4" />
        <circle r="5.4" fill="none" stroke={kit.outline} strokeWidth="1" strokeOpacity=".7" />
      </g>}
    {medic && <path className="live-moment__cross" d="M-3 0h6M0-3v6" stroke="#2d8a76" strokeWidth="2.4" strokeLinecap="round" />}
    {number != null && <text y="3.4" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="9" fontWeight="800" fill={ink}
      stroke={ink === '#182c24' ? '#fff5df' : '#14231b'} strokeWidth="1.6" paintOrder="stroke" aria-hidden="true">{number}</text>}
    {card && <rect x="5.8" y="-10.2" width="4" height="5.5" rx=".6" fill={card === 'red' ? '#f04438' : '#f7cd4b'} stroke="#0b1a14" strokeWidth=".7" />}
    {injured && <g transform="translate(6.6 6.4)">
      <circle r="4.6" fill="#b42318" stroke="#0b1a14" strokeWidth="1.1" />
      <path d="M-3 0h6M0-3v6" stroke="#ffffff" strokeWidth="1.6" />
    </g>}
  </g>;
};

const moveClass: Record<TokenMotion, string | undefined> = { none: undefined, slide: 'live-moment__slide', lunge: 'live-moment__lunge', sway: 'live-moment__sway' };
const moveStyle = (move?: TokenMove): React.CSSProperties | undefined => move
  ? { '--mv-from': `${move.from ?? 0}px`, '--mv-peak': `${move.peak ?? 0}px`, '--mv-delay': `${move.delay ?? (move.kind === 'sway' ? MOMENT_TIMING.swayDelay : MOMENT_TIMING.tokenDelay)}s` } as React.CSSProperties
  : undefined;

/**
 * A named player token. The testid, data attributes and pose class are the test contract. `pose` only names the
 * class; the motion is chosen by `move`. The outer group carries the layout transform, the inner group the motion,
 * so the CSS transform never replaces the position.
 */
export const MomentPlayer: React.FC<{ id: string; actor: ArtActor; x: number; y?: number; kit: ArtKit; pose: string; label: string;
  number?: number | null; keeper?: boolean; card?: 'red' | 'yellow' | null; injured?: boolean; move?: TokenMove }> = ({ id, actor, x, y = TOKEN_ROW, kit, pose, label, number, keeper, card, injured, move }) => <g className={`live-moment__player live-moment__player--${pose}`} transform={`translate(${x} ${y})`}
  data-testid="moment-player" data-player-id={actor?.id} data-role={label} data-kit-color={kit.fill} data-kit-trim={kit.outline}>
  <title>{actor ? `${label}: ${actor.name}` : `${label}: kimlik gösterilmiyor`}</title>
  <g className={moveClass[move?.kind ?? 'none']} style={moveStyle(move)}>
    <PitchToken id={id} kit={kit} number={number} keeper={keeper} card={card} injured={injured} />
  </g>
</g>;

/** A token for a player the moment does not name (an attacker, a wall player). No testid: it is not a tracked player. */
export const AnonToken: React.FC<{ id: string; kit: ArtKit; x: number; y?: number; keeper?: boolean; move?: TokenMove; label: string }> = ({ id, kit, x, y = TOKEN_ROW, keeper, move, label }) => <g aria-hidden="true" transform={`translate(${x} ${y})`}>
  <title>{`${label}: kimlik gösterilmiyor`}</title>
  <g className={moveClass[move?.kind ?? 'none']} style={moveStyle(move)}><PitchToken id={id} kit={kit} keeper={keeper} /></g>
</g>;

/**
 * Referee: black kit with yellow trim, so the official never reads as a player. A raised card rises above the
 * token on its own. The testid and data attributes are the test contract.
 */
export const RefereeArt: React.FC<{ id: string; x: number; color?: 'red' | 'yellow' | null; move?: TokenMove }> = ({ id, x, color = null, move }) => {
  const kit = { fill: '#1e2226', outline: '#f1d24b' };
  const card = color === 'red' ? { fill: '#e8473a', edge: '#7d1a12' } : { fill: '#f7d64f', edge: '#a77a12' };
  // The card belongs to the referee: it sits in the moving group, so it arrives with him, and it is raised only after he has arrived
  // (the slide starts at the move delay and lasts .8 s). Without a move the card is raised on the default timing.
  const arrive = move ? (move.delay ?? MOMENT_TIMING.tokenDelay) + MOMENT_TIMING.tokenSlide : MOMENT_TIMING.cardRaiseDelay;
  return <g data-testid="moment-referee" data-color={color ?? 'none'} transform={`translate(${x} ${TOKEN_ROW})`}>
    <g className={moveClass[move?.kind ?? 'none']} style={moveStyle(move)}>
      <PitchToken id={id} kit={kit} />
      {color && <g transform="translate(-6 -32) rotate(-8)">
        <rect x="2" y="3" width="12" height="17" rx="2" fill="#05090a" opacity=".35" />
        <g className="live-moment__card" style={{ animationDelay: `${arrive}s` }}>
          <rect x="0" y="0" width="12" height="17" rx="2" fill={card.fill} stroke={card.edge} strokeWidth="1.1" />
          <rect className="live-moment__shine" x="0" y="0" width="2.4" height="17" fill="#ffffff" opacity="0" />
        </g>
      </g>}
    </g>
  </g>;
};

/** Medic: white kit with a green cross, running in from the touchline. */
export const MedicArt: React.FC<{ id: string; x: number; move?: TokenMove }> = ({ id, x, move }) => <g data-testid="moment-medical" transform={`translate(${x} ${TOKEN_ROW})`}>
  <g className={moveClass[move?.kind ?? 'none']} style={moveStyle(move)}><PitchToken id={id} kit={{ fill: '#ece9dd', outline: '#2d8a76' }} medic /></g>
</g>;

/** VAR broadcast monitor: bezel, scanlines, corner marks and a tilted decision stamp. */
export const VarScreenArt: React.FC<{ id: string; confirmed: boolean }> = ({ id, confirmed }) => <g data-testid="moment-var-monitor">
  <rect x="0" y="0" width="360" height="200" fill="#07161b" opacity=".8" />
  <path d="M150 141h60l22 36H128Z" fill="#2a4540" stroke="#a8b8a8" strokeWidth="1.5" />
  <rect x="66" y="18" width="228" height="128" rx="10" fill="#0d1d22" stroke="#c9b77a" strokeWidth="2.6" />
  <rect x="76" y="28" width="208" height="108" rx="4" fill={`url(#${id}-screen)`} />
  <rect x="76" y="28" width="208" height="108" rx="4" fill={`url(#${id}-scan)`} />
  <rect className="live-moment__sweep" x="76" y="28" width="208" height="2" fill="#bff5e0" opacity=".75" />
  <path d="M90 115H270M90 80H270" stroke="#d8efe2" strokeWidth="1" opacity=".3" />
  <path d="M180 34V130" stroke="#d8efe2" strokeWidth="1" opacity=".3" />
  <path d="M82 34h11M82 34v11M278 34h-11M278 34v11M82 130h11M82 130v-11M278 130h-11M278 130v-11" stroke="#f1d88f" strokeWidth="2" fill="none" />
  <g className="live-moment__stamp" data-testid={confirmed ? undefined : 'moment-cancel-stamp'}>
    <rect x="110" y="58" width="140" height="48" rx="6" fill="#0c1f25d9" stroke="#e8d79d" strokeWidth="1.8" transform="rotate(-3 180 82)" />
    <text x="180" y="80" textAnchor="middle" fill="#f4e4b4" fontSize="17" fontWeight="900" letterSpacing="4" transform="rotate(-3 180 82)">VAR</text>
    <rect x="96" y="110" width="168" height="18" rx="3" fill={confirmed ? '#1f6b49' : '#7a2c22'} stroke={confirmed ? '#a9ecc9' : '#ffd3b9'} strokeWidth="1.2" transform="rotate(-3 180 119)" />
    <text x="180" y="122.5" textAnchor="middle" fill={confirmed ? '#e6fbef' : '#ffe9dc'} fontSize="10.5" fontWeight="900" letterSpacing=".6" transform="rotate(-3 180 119)">{confirmed ? 'GOL ONAYLANDI' : 'GOL İPTAL'}</text>
  </g>
  <circle className="live-moment__lamp" cx="270" cy="36" r="2.6" fill={confirmed ? '#8fe7b4' : '#ff8f7a'} />
</g>;

/** Electronic fourth-official board: red OUT row, green IN row, lamps and arrows. */
export const SubBoardArt: React.FC = () => <g>
  <rect x="140" y="48" width="80" height="66" rx="7" fill="#0a1311" stroke="#3a4a44" strokeWidth="1.6" />
  <g className="live-moment__sub-out"><rect x="146" y="54" width="68" height="23" rx="3" fill="#2a0f0c" />
    <circle className="live-moment__lamp live-moment__lamp--out" cx="153" cy="65.5" r="3.2" fill="#ff6b5e" />
    <path data-testid="moment-sub-out" d="M174 58v11M169 65l5 5 5-5" fill="none" stroke="#ff8a7a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <text x="184" y="66" fill="#ffb6aa" fontSize="7.5" fontWeight="900" letterSpacing=".6">ÇIKAN</text></g>
  <g className="live-moment__sub-in"><rect x="146" y="82" width="68" height="23" rx="3" fill="#0b2216" />
    <circle className="live-moment__lamp live-moment__lamp--in" cx="153" cy="93.5" r="3.2" fill="#7ef0a2" />
    <path data-testid="moment-sub-in" d="M174 102V91M169 95l5-5 5 5" fill="none" stroke="#8ff3b1" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <text x="184" y="98" fill="#bff5cf" fontSize="7.5" fontWeight="900" letterSpacing=".6">GİREN</text></g>
</g>;

/**
 * Ball on the pitch or in the net. `motion` picks a keyframe in CSS (`.live-moment__ball--<motion>`). The keyframes
 * move the ball from its origin to the resting spot (the goal, the keeper's hands, or the spot), so reduced motion
 * still shows where the play ended.
 */
/** Ball rest points for the goal line (y 8 keeps the whole ball, outline included, inside the viewBox at the net). */
export const BALL_GOAL_Y = 8;
/** Ball flight paths, drawn as the trail. Each matches the keyframes in liveMoment.css (start -> rest). */
export const BALL_TRAILS = {
  goal: `M180 98L180 ${BALL_GOAL_Y}`,
  save: 'M180 114L180 30',
  corner: 'M14 30Q90 18 176 58',
  'penalty-goal': `M180 67L180 ${BALL_GOAL_Y}`,
  'penalty-save': 'M180 67L180 30',
  'penalty-miss': `M180 67L222 ${BALL_GOAL_Y}`,
} as const;
export type BallMotion = keyof typeof BALL_TRAILS;
/** Start and end of each trail (x1 y1 x2 y2). The trail fades in from its kick, so it reads as a streak and not as a pitch line. */
export const BALL_TRAIL_SPAN: Record<BallMotion, [number, number, number, number]> = {
  goal: [180, 98, 180, BALL_GOAL_Y], save: [180, 114, 180, 30], corner: [14, 30, 176, 58],
  'penalty-goal': [180, 67, 180, BALL_GOAL_Y], 'penalty-save': [180, 67, 180, 30], 'penalty-miss': [180, 67, 222, BALL_GOAL_Y],
};

/** Regular polygon points (n sides, radius rad, first vertex at angle rot), as an SVG path. */
const polygon = (cx: number, cy: number, rad: number, n: number, rot: number): string =>
  `M${Array.from({ length: n }, (_, k) => {
    const a = rot + (k * 2 * Math.PI) / n;
    return `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
  }).join('L')}Z`;

/**
 * Match ball seen from above: white leather, a black centre pentagon with five seams, and five black pentagons on the rim.
 * The pattern turns with the flight (class on the inner group); the contact shadow, shade and highlight stay put, so the
 * light does not move while the ball spins. Trail: the flight path, drawn by stroke-dashoffset (pathLength 1) with the same
 * timing as the ball, so the tip of the trail is always the ball.
 */
export const BallArt: React.FC<{ id: string; x: number; y: number; r?: number; motion?: BallMotion }> = ({ id, x, y, r = 7, motion }) => {
  const top = -Math.PI / 2;
  const seams = Array.from({ length: 5 }, (_, k) => {
    const a = top + (k * 2 * Math.PI) / 5;
    return `M${(Math.cos(a) * r * 0.34).toFixed(2)} ${(Math.sin(a) * r * 0.34).toFixed(2)}L${(Math.cos(a) * r * 1.05).toFixed(2)} ${(Math.sin(a) * r * 1.05).toFixed(2)}`;
  }).join('');
  const rim = Array.from({ length: 5 }, (_, k) => {
    const a = top + ((k + 0.5) * 2 * Math.PI) / 5;
    return polygon(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98, r * 0.3, 5, a + Math.PI);
  });
  return <>
    {motion && <path className={`live-moment__trail live-moment__trail--${motion}`} d={BALL_TRAILS[motion]} pathLength={1} fill="none" stroke={`url(#${id}-trail-${motion})`} strokeWidth={1.6} />}
    <g transform={`translate(${x} ${y})`} aria-hidden="true" data-testid="moment-ball">
      <g className={motion ? `live-moment__ball live-moment__ball--${motion}` : undefined}>
        <ellipse cx="0" cy={r * 0.95} rx={r * 1.05} ry={r * 0.34} fill={`url(#${id}-contact)`} />
        <circle r={r} fill={`url(#${id}-ball)`} />
        <path d={seams} stroke="#1d2a25" strokeWidth={r * 0.1} strokeLinecap="round" opacity=".8" />
        <path d={polygon(0, 0, r * 0.34, 5, top)} fill="#1d2a25" />
        {rim.map((d, k) => <path key={k} d={d} fill="#1d2a25" />)}
      </g>
      <circle r={r} fill={`url(#${id}-ball-shade)`} />
      <circle r={r} fill="none" stroke="#2a3a33" strokeWidth=".7" />
      <ellipse cx={-r * 0.36} cy={-r * 0.42} rx={r * 0.34} ry={r * 0.2} transform={`rotate(-28 ${(-r * 0.36).toFixed(2)} ${(-r * 0.42).toFixed(2)})`} fill={`url(#${id}-ball-spec)`} />
    </g>
  </>;
};

/**
 * Full-time line-up on the touchline: our player (left), the referee (centre), an opponent (right). The referee is
 * black with yellow trim and never sways. A win makes our player sway; a loss makes the opponent sway and dims ours.
 * A draw keeps all three still. The testid and data-outcome are the test contract.
 */
export const FullTimeBench: React.FC<{ id: string; outcome: 'win' | 'draw' | 'loss'; kit: ArtKit; opponentKit: ArtKit }> = ({ id, outcome, kit, opponentKit }) => {
  const sway = (on: boolean, delay: number) => on ? { className: 'live-moment__sway', style: { '--mv-delay': `${delay}s` } as React.CSSProperties } : { className: undefined, style: undefined };
  const ours = sway(outcome === 'win', 0.2);
  const theirs = sway(outcome === 'loss', 0.2);
  return <g data-testid="moment-bench" data-outcome={outcome}>
    <g className="live-moment__bench-person" transform={`translate(150 ${TOKEN_ROW})`} opacity={outcome === 'loss' ? 0.72 : 1}>
      <g className={ours.className} style={ours.style}><PitchToken id={id} kit={kit} /></g>
    </g>
    <RefereeArt id={id} x={180} />
    <g className="live-moment__bench-person" transform={`translate(210 ${TOKEN_ROW})`} opacity={outcome === 'win' ? 0.72 : 1}>
      <g className={theirs.className} style={theirs.style}><PitchToken id={id} kit={opponentKit} /></g>
    </g>
  </g>;
};


/** Defensive wall for a free kick: three anonymous tokens across the line, about 9 m from the ball. No testids (not tracked players). */
export const WallArt: React.FC<{ id: string; kit: ArtKit }> = ({ id, kit }) => <g aria-hidden="true">
  {[160, 180, 200].map((x) => <g key={x} transform={`translate(${x} 50)`}><PitchToken id={id} kit={kit} /></g>)}
</g>;
