import React, { useMemo } from 'react';
import { avatarParts, extendPalettes, playerFaceFromSeed, playerFaceSeed } from '../assets/kit';

// Broadcast illustration kit for LiveMoment. Everything is drawn in code (SVG):
// stands, pitch perspective, figures, referee, medic, VAR screen, sub board, ball.
// Every <defs> id is prefixed by the caller's `id` (from useId), so two scenes mounted
// together never reference each other's paint. Illustrative only: no tracked positions.

export type ArtKit = { fill: string; outline: string };
export type ArtActor = { id: string; name: string } | null;
export type FigurePose = 'goal' | 'save' | 'sub' | 'cheer' | 'slump' | 'fold' | 'card' | 'medic' | 'dive' | 'strike';

const DEFAULT_SKIN = '#c58f6c';

/** Deterministic avatar for a known player; `null` for an unknown actor (neutral silhouette). */
export function useArtPortrait(actor: ArtActor): { skin: string; face: string } | null {
  const actorId = actor?.id;
  return useMemo(() => {
    if (!actorId) return null;
    const face = playerFaceFromSeed(playerFaceSeed(actorId)), layers = avatarParts(face);
    return { skin: extendPalettes().skin[face.skin], face: layers.hairBack + layers.head + layers.beard + layers.eyes + layers.features + layers.mouth + layers.hair };
  }, [actorId]);
}

/** Shared paint for one scene: sky, stand tiers, grass, shading, net, ball, contact shadow, screen. */
export const MomentDefs: React.FC<{ id: string }> = ({ id }) => <defs>
  <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stopColor="#10261f" /><stop offset=".55" stopColor="#24503f" /><stop offset="1" stopColor="#4d7d68" />
  </linearGradient>
  <radialGradient id={`${id}-glow`}><stop offset="0" stopColor="#fff4cf" stopOpacity=".9" /><stop offset="1" stopColor="#fff4cf" stopOpacity="0" /></radialGradient>
  <linearGradient id={`${id}-stand`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#081712" /><stop offset="1" stopColor="#1b3a2f" /></linearGradient>
  <linearGradient id={`${id}-grass`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b7a4c" /><stop offset="1" stopColor="#5aa365" /></linearGradient>
  <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ffffff" stopOpacity=".22" /><stop offset=".5" stopColor="#000000" stopOpacity="0" /><stop offset="1" stopColor="#000000" stopOpacity=".34" /></linearGradient>
  <radialGradient id={`${id}-contact`}><stop offset="0" stopColor="#031009" stopOpacity=".62" /><stop offset="1" stopColor="#031009" stopOpacity="0" /></radialGradient>
  <radialGradient id={`${id}-ball`} cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#b9c6bd" /></radialGradient>
  <pattern id={`${id}-seats`} width="7" height="6" patternUnits="userSpaceOnUse"><rect width="5" height="3.4" rx="1" fill="#2b5244" /></pattern>
  <pattern id={`${id}-net`} width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 0H7M0 0V7" stroke="#eef5e6" strokeOpacity=".55" strokeWidth=".6" fill="none" /></pattern>
  <linearGradient id={`${id}-screen`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#24634f" /><stop offset="1" stopColor="#0f3a2e" /></linearGradient>
  <pattern id={`${id}-scan`} width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="2" fill="#000" fillOpacity=".22" /></pattern>
</defs>;

/** Stadium: floodlights, two-tier stand with silhouettes and scarves, ad board, perspective pitch. */
export const MomentStadium: React.FC<{ id: string; home: ArtKit; away: ArtKit }> = ({ id, home, away }) => <g aria-hidden="true">
  <rect width="360" height="200" fill={`url(#${id}-sky)`} />
  {[62, 298].map((x) => <g key={x}>
    <path d={`M${x - 2} 4h4v22h-4Z`} fill="#1b2d28" />
    <rect x={x - 12} y="0" width="24" height="7" rx="1.5" fill="#2e4a41" stroke="#c9d4bd" strokeWidth=".6" />
    <circle className="live-moment__light" cx={x} cy="3.5" r="22" fill={`url(#${id}-glow)`} opacity=".7" />
  </g>)}
  <rect y="22" width="360" height="42" fill={`url(#${id}-stand)`} />
  <rect y="22" width="360" height="42" fill={`url(#${id}-seats)`} opacity=".5" />
  {Array.from({ length: 24 }, (_, i) => {
    const x = 6 + i * 15, body = i % 5 === 0 ? home.fill : i % 7 === 3 ? away.fill : '#10291f';
    return <g key={`back-${i}`} opacity=".6">
      <circle cx={x} cy={37} r="2.8" fill={body === '#10291f' ? '#21463a' : body} />
      <path d={`M${x - 5.5} 46Q${x} 39 ${x + 5.5} 46V52H${x - 5.5}Z`} fill={body} />
    </g>;
  })}
  {Array.from({ length: 22 }, (_, i) => {
    const x = 2 + i * 17, scarf = i % 3 === 0 ? home.outline : i % 4 === 1 ? away.outline : null;
    const body = i % 4 === 0 ? home.fill : i % 6 === 2 ? away.fill : '#0a1d17';
    return <g key={`front-${i}`}>
      <circle cx={x + 6} cy={63} r="3.6" fill={i % 4 ? '#7a5540' : '#a06d52'} />
      <path d={`M${x} 76Q${x + 6} 66 ${x + 12} 76V84H${x}Z`} fill={body} />
      {scarf && <path className="live-moment__scarf" d={`M${x + 2} 68q4 3 8 0`} stroke={scarf} strokeWidth="2" fill="none" strokeLinecap="round" />}
    </g>;
  })}
  <rect y="84" width="360" height="9" fill="#e7ecdb" opacity=".94" />
  {Array.from({ length: 12 }, (_, i) => <rect key={i} x={i * 30} y="84" width="30" height="9" fill={i % 2 ? home.fill : away.fill} opacity=".8" />)}
  <rect y="93" width="360" height="4" fill="#0b1b15" />
  <rect y="97" width="360" height="103" fill={`url(#${id}-grass)`} />
  {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M0 ${97 + i * 18} H360 V${106 + i * 18} H0Z`} fill="#ffffff" opacity={i % 2 ? .05 : 0} />)}
  <path d="M0 97H360" stroke="#eef4e2" strokeWidth="1.6" opacity=".9" />
  <path d="M92 118H268M92 118L40 200M268 118L320 200" stroke="#eef5e4" strokeWidth="1.6" opacity=".8" fill="none" />
  <path d="M150 124h60M130 104h100" stroke="#eef5e4" strokeWidth="1" opacity=".42" fill="none" />
  <rect y="190" width="360" height="10" fill="#2e5d3c" opacity=".7" />
</g>;

/** Goal with a net, drawn in the distance behind a figure. */
export const MomentGoal: React.FC<{ id: string; x: number; y: number; w: number; h: number }> = ({ id, x, y, w, h }) => <g aria-hidden="true">
  <rect x={x} y={y} width={w} height={h} fill={`url(#${id}-net)`} opacity=".92" />
  <path d={`M${x} ${y + h}V${y}H${x + w}V${y + h}`} fill="none" stroke="#f7f4e6" strokeWidth="2.6" strokeLinejoin="round" />
  <path d={`M${x - 3} ${y}H${x + w + 3}`} stroke="#f7f4e6" strokeWidth="1" opacity=".5" />
</g>;

const ARMS: Record<FigurePose, { l: [number, number][]; r: [number, number][] }> = {
  sub: { l: [[-17, -76], [-23, -57], [-21, -39]], r: [[17, -76], [23, -57], [21, -39]] },
  slump: { l: [[-17, -76], [-22, -57], [-24, -41]], r: [[17, -76], [22, -57], [24, -41]] },
  goal: { l: [[-17, -76], [-29, -97], [-34, -112]], r: [[17, -76], [29, -97], [34, -112]] },
  cheer: { l: [[-17, -76], [-27, -95], [-31, -107]], r: [[17, -76], [27, -95], [31, -107]] },
  save: { l: [[-17, -76], [-33, -70], [-45, -69]], r: [[17, -76], [27, -99], [33, -112]] },
  fold: { l: [[-17, -76], [-21, -58], [-3, -61]], r: [[17, -76], [21, -58], [3, -60]] },
  card: { l: [[-17, -76], [-23, -57], [-21, -39]], r: [[17, -76], [27, -99], [31, -117]] },
  medic: { l: [[-17, -76], [-24, -57], [-22, -42]], r: [[17, -76], [22, -57], [24, -41]] },
  // Keeper dive: both arms reach past the head; the whole body is rotated in FigureBody.
  dive: { l: [[-17, -76], [-26, -98], [-30, -116]], r: [[17, -76], [30, -92], [44, -102]] },
  // Taker before the shot: one arm back for balance, the other forward at the ball.
  strike: { l: [[-17, -76], [-30, -70], [-40, -78]], r: [[17, -76], [24, -58], [30, -46]] },
};

const pathThrough = (points: [number, number][]) => `M${points.map((p) => p.join(' ')).join('L')}`;

/** Head: the deterministic avatar when the actor is known; otherwise a neutral head with ears, brows, eyes and a hair cap. */
export const FigureHead: React.FC<{ portrait: { face: string } | null; skin: string }> = ({ portrait, skin }) => portrait
  ? <g transform="translate(-32 -119) scale(.5)" dangerouslySetInnerHTML={{ __html: portrait.face }} />
  : <g>
    <ellipse cx="-12.6" cy="-99" rx="2.9" ry="3.6" fill={skin} />
    <ellipse cx="12.6" cy="-99" rx="2.9" ry="3.6" fill={skin} />
    <ellipse cx="0" cy="-99" rx="12.5" ry="14" fill={skin} />
    <path d="M-13.2-99.5Q-14.6-115.4 0-115.6Q14.6-115.4 13.2-99.5Q10.4-107.4 3.2-108.4Q-3.6-104.2-13.2-99.5Z" fill="#2c2623" />
    <path d="M-6.8-105.6Q-4.4-107.4-2-106M2-106Q4.4-107.4 6.8-105.6" stroke="#2c2623" strokeWidth="1.15" fill="none" strokeLinecap="round" />
    <circle cx="-4.5" cy="-99.5" r="1.35" fill="#1d1613" /><circle cx="4.5" cy="-99.5" r="1.35" fill="#1d1613" />
    <path d="M-3.8-93.4Q0-90.8 3.8-93.4" stroke="#7a4a36" strokeWidth="1.15" fill="none" strokeLinecap="round" />
  </g>;

const OUTLINE_INK = '#0b1713';

/** Shirt number 1–99 from the player id. Pure and stable: no RNG, no clock. */
export const shirtNumber = (id: string): number => {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % 99 + 1;
};

/**
 * Chunky tabletop-style character (Prison Architect school): one rounded body from shoulders to hip, no legs,
 * a thick ink contour around every part, a big head, stubby arms with round hands. Poses reuse the `ARMS` table.
 * The head is the avatar or a neutral head, or the caller's `head` (referee and medic).
 */
export const FigureBody: React.FC<{ id: string; kit: ArtKit; pose: FigurePose; actor?: ArtActor; head?: React.ReactNode; skin?: string }> = ({ id, kit, pose, actor = null, head, skin: skinOverride }) => {
  const portrait = useArtPortrait(actor);
  const skin = skinOverride ?? portrait?.skin ?? DEFAULT_SKIN;
  const arms = ARMS[pose];
  const handFill = pose === 'save' ? '#e7ecdc' : skin;
  const keeper = pose === 'save';
  // Each arm pivots at its shoulder. The motion class is the only difference from a static pose.
  // Two layers for celebrations: `outer` is the one-shot raise (windup, sweep, settle), `inner` is the idle sway after it.
  const armMotion = (side: 'l' | 'r'): { outer?: string; inner?: string } | null => {
    if (pose === 'card') return side === 'r' ? { outer: 'live-moment__arm-raise' } : null;
    if (pose === 'goal' || pose === 'cheer') return { outer: `live-moment__raise live-moment__raise--${side}`, inner: `live-moment__cheer live-moment__cheer--${side}` };
    if (pose === 'save') return { outer: `live-moment__reach live-moment__reach--${side}` };
    return null;
  };
  const armGroup = (side: 'l' | 'r') => {
    const a = arms[side];
    const elbow = a[1], hand = a[2];
    const parts = <g>
      <path d={pathThrough(a.slice(0, 2))} stroke={OUTLINE_INK} strokeWidth="13.4" strokeLinecap="round" fill="none" />
      <path d={pathThrough(a.slice(0, 2))} stroke={kit.fill} strokeWidth="10.6" strokeLinecap="round" fill="none" />
      <path d={`M${elbow.join(' ')}L${hand.join(' ')}`} stroke={OUTLINE_INK} strokeWidth="9.6" strokeLinecap="round" fill="none" />
      <path d={`M${elbow.join(' ')}L${hand.join(' ')}`} stroke={keeper ? '#e7ecdc' : skin} strokeWidth="6.4" strokeLinecap="round" fill="none" />
      <circle cx={hand[0]} cy={hand[1]} r={keeper ? 7.2 : 5.4} fill={handFill} stroke={OUTLINE_INK} strokeWidth="2" />
    </g>;
    const motion = armMotion(side);
    if (!motion) return <g key={side}>{parts}</g>;
    const [px, py] = side === 'l' ? [-17, -76] : [17, -76];
    let node = <g transform={`translate(${-px} ${-py})`}>{parts}</g>;
    if (motion.inner) node = <g className={motion.inner}>{node}</g>;
    if (motion.outer) node = <g className={motion.outer}>{node}</g>;
    return <g key={side} transform={`translate(${px} ${py})`}>{node}</g>;
  };
  // Whole-body lean from the hips. The dive and the strike are animated in CSS; each class's base transform is its final pose,
  // so reduced motion (animation removed) still shows the right stance. The strike leans forward (top towards the shot, clockwise).
  const diving = pose === 'dive';
  const headTilt = pose === 'slump' ? 9 : pose === 'fold' ? 4 : 0;
  const leanClass = diving ? 'live-moment__dive' : pose === 'strike' ? 'live-moment__strike' : undefined;
  // One rounded body from shoulders to hip: no legs. The ink contour is drawn first, then the kit on top.
  const TORSO = 'M-16-82Q0-86 16-82L23-75Q25-58 23-42Q22-27 12-24L-12-24Q-22-27 -23-42Q-25-58 -23-75Z';
  return <g>
    {/* Kit-coloured spotlight pool behind the figure: the team colour reads from across the stadium. */}
    <ellipse cx="0" cy="-58" rx="38" ry="50" fill={kit.outline} opacity=".1" />
    <ellipse cx="0" cy="-58" rx="24" ry="34" fill={kit.outline} opacity=".08" />
    <ellipse cy="-21" rx="26" ry="5" fill={`url(#${id}-contact)`} />
    {/* Pivot at the hips: move the origin up, rotate, move it back. The same pattern as the arms. */}
    <g transform="translate(0 -22)"><g className={leanClass}><g transform="translate(0 22)">
    <rect x="-4.5" y="-96" width="9" height="16" rx="3" fill={skin} stroke={OUTLINE_INK} strokeWidth="1.8" />
    <path d={TORSO} fill={OUTLINE_INK} stroke={OUTLINE_INK} strokeWidth="5" strokeLinejoin="round" />
    <path d={TORSO} fill={kit.fill} />
    <path d={TORSO} fill={`url(#${id}-shade)`} />
    {/* Rim light on the lit (left) shoulder. */}
    <path d="M-16-82Q-22-78 -23-75Q-25-58 -23-42" fill="none" stroke="#fff4cf" strokeOpacity=".5" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M-7-82Q0-74 7-82" fill="none" stroke={kit.outline} strokeWidth="3" strokeLinecap="round" />
    {/* Shirt number: a deterministic number from the player id, so the same player always wears the same number. */}
    {actor && <text x="0" y="-52" textAnchor="middle" fill={kit.outline} fontSize="15" fontWeight="900" stroke={OUTLINE_INK} strokeWidth=".8" paintOrder="stroke" aria-hidden="true" data-testid="moment-shirt-number">{shirtNumber(actor.id)}</text>}
    <path d="M-21-40H21" stroke={OUTLINE_INK} strokeWidth="4.2" strokeLinecap="round" opacity=".6" />
    <path d="M-21-41.5H21" stroke={kit.outline} strokeWidth="2.2" strokeLinecap="round" />
    {armGroup('l')}
    {armGroup('r')}
    {/* The head sits 3 units higher than the body line, which leaves a visible neck between chin and shoulders.
        Tired poses let the head droop forward around the neck base. */}
    <g transform={headTilt ? `rotate(${headTilt} 0 -84)` : undefined}><g transform="translate(0 -3)">{head ?? <FigureHead portrait={portrait} skin={skin} />}</g></g>
    </g></g></g>
  </g>;
};

/** Player on the moment stage. The testid, data attributes and pose class are the test contract. */
/** Stage line: figures stand at this y so the whole body sits above the caption strip (ground line 126, see tools/e2e-moment-framing.mjs). */
export const STAGE_BASE = 126;

export const MomentPlayer: React.FC<{ id: string; actor: ArtActor; x: number; kit: ArtKit; pose: FigurePose; label: string }> = ({ id, actor, x, kit, pose, label }) => <g className={`live-moment__player live-moment__player--${pose}`} transform={`translate(${x} ${STAGE_BASE}) scale(.9)`}
  data-testid="moment-player" data-player-id={actor?.id} data-role={label} data-kit-color={kit.fill} data-kit-trim={kit.outline}>
  <title>{actor ? `${label}: ${actor.name}` : `${label}: kimlik gösterilmiyor`}</title>
  {/* The hop lives on an inner group: a CSS transform on the outer group would replace its translate. */}
  <g className={pose === 'goal' ? 'live-moment__hop' : undefined}><FigureBody id={id} kit={kit} pose={pose} actor={actor} /></g>
</g>;

/**
 * Referee: black kit with yellow collar and cuffs (never a player colour), short hair, a calm face,
 * whistle lanyard and a raised card that sits in the hand. The testid and data attributes are the test contract.
 */
export const RefereeArt: React.FC<{ id: string; x: number; color: 'red' | 'yellow' }> = ({ id, x, color }) => {
  const kit = { fill: '#1e2226', outline: '#f1d24b' };
  const card = color === 'red' ? { fill: '#e8473a', edge: '#7d1a12' } : { fill: '#f7d64f', edge: '#a77a12' };
  const skin = '#8f5f43';
  return <g data-testid="moment-referee" data-color={color} transform={`translate(${x} ${STAGE_BASE}) scale(.9)`}>
    <FigureBody id={id} kit={kit} pose="card" skin={skin} head={<g>
      <path d="M-13-98Q-15-116 0-117Q15-116 13-98Q9-106 0-107Q-9-106-13-98Z" fill="#17120e" />
      <ellipse cx="0" cy="-99" rx="12.5" ry="14" fill={skin} />
      <path d="M-12.5-103Q0-110 12.5-103" fill="none" stroke="#17120e" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="-4.6" cy="-100" r="1.3" fill="#15110e" /><circle cx="4.6" cy="-100" r="1.3" fill="#15110e" />
      <path d="M-4-93Q0-90 4-93" fill="none" stroke="#5a3a28" strokeWidth="1.2" strokeLinecap="round" />
    </g>} />
    {/* Yellow collar and cuffs: the referee reads as an official at a glance. */}
    <path d="M-8-81L0-71L8-81" fill="none" stroke={kit.outline} strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M-21-68L-16-67M16-67L21-68" stroke={kit.outline} strokeWidth="2.4" strokeLinecap="round" />
    {/* Whistle on a lanyard. */}
    <path d="M-5-83Q0-72 5-83" fill="none" stroke="#d6cfae" strokeWidth="1" />
    <circle cx="-3" cy="-77" r="2.3" fill="#e4c354" stroke="#8e7420" strokeWidth=".6" />
    {/* Raised card: a shadow under the card, then the card sits in the raised hand. */}
    <g transform="translate(24 -132) rotate(-9)">
      <rect x="2" y="3" width="18" height="25" rx="2.6" fill="#05090a" opacity=".35" />
      <g className="live-moment__card">
        <rect x="0" y="0" width="18" height="25" rx="2.6" fill={card.fill} stroke={card.edge} strokeWidth="1.3" />
        <path d="M3.5 4.5h4.5" stroke="#ffffff" strokeOpacity=".6" strokeWidth="1.3" strokeLinecap="round" />
        <rect className="live-moment__shine" x="0" y="0" width="3" height="25" fill="#ffffff" opacity="0" />
      </g>
    </g>
  </g>;
};

/** Medic: white kit with a green cross patch, cap and a medical bag at the feet. */
export const MedicArt: React.FC<{ id: string; x: number }> = ({ id, x }) => {
  const kit = { fill: '#ece9dd', outline: '#2d8a76' };
  return <g data-testid="moment-medical" transform={`translate(${x} 124) scale(.9)`}>
    <g className="live-moment__breathe"><FigureBody id={id} kit={kit} pose="medic" skin="#c08c69" head={<g>
      <ellipse cx="0" cy="-99" rx="12" ry="13.5" fill="#c08c69" />
      <path d="M-12-104q12-12 24 0v4H-12Z" fill="#f7f7f0" stroke="#2d8a76" strokeWidth="1" />
      <path d="M-2.5-109h5M0-111.5v5" stroke="#2d8a76" strokeWidth="1.6" />
    </g>} /></g>
    <path d="M-5-70h10M0-75v10" stroke="#2d8a76" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M14-30v-7q0-9 9-9h14q9 0 9 9v7" fill="none" stroke="#17423a" strokeWidth="2.6" strokeLinecap="round" />
    <rect x="12" y="-30" width="34" height="24" rx="4" fill="#24605a" stroke="#0f2a26" strokeWidth="1.3" />
    <path className="live-moment__cross" d="M29-25v12M23-19h12" stroke="#f3f7ee" strokeWidth="3.2" strokeLinecap="round" />
  </g>;
};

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
  <g className="live-moment__stamp">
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
  <g className="live-moment__sub-in"><rect x="146" y="82" width="68" height="23" rx="3" fill="#0b2216" />
  <circle className="live-moment__lamp live-moment__lamp--out" cx="153" cy="65.5" r="3.2" fill="#ff6b5e" />
  <path data-testid="moment-sub-out" d="M174 58v11M169 65l5 5 5-5" fill="none" stroke="#ff8a7a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  <text x="184" y="66" fill="#ffb6aa" fontSize="7.5" fontWeight="900" letterSpacing=".6">ÇIKAN</text></g>
  <circle className="live-moment__lamp live-moment__lamp--in" cx="153" cy="93.5" r="3.2" fill="#7ef0a2" />
  <path data-testid="moment-sub-in" d="M174 102V91M169 95l5-5 5 5" fill="none" stroke="#8ff3b1" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  <text x="184" y="98" fill="#bff5cf" fontSize="7.5" fontWeight="900" letterSpacing=".6">GİREN</text></g>
</g>;

/** Football: white body, dark centre pentagon and seams, with a soft contact shadow. */
/**
 * Ball on the pitch or in the net. `motion` picks a flight keyframe in CSS (`.live-moment__ball--<motion>`); the
 * base position is the final resting spot, so reduced motion (animation removed) still shows the ball where the moment ends.
 */
export const BallArt: React.FC<{ id: string; x: number; y: number; r?: number; motion?: 'goal' | 'save' | 'corner' | 'penalty-goal' | 'penalty-save' | 'penalty-miss' }> = ({ id, x, y, r = 6.5, motion }) => <g transform={`translate(${x} ${y})`} aria-hidden="true" data-testid="moment-ball">
  <g className={motion ? `live-moment__ball live-moment__ball--${motion}` : undefined}>
  <ellipse cx="0" cy={r * 0.95} rx={r * 1.05} ry={r * 0.34} fill={`url(#${id}-contact)`} />
  <circle r={r} fill={`url(#${id}-ball)`} stroke="#2a3a33" strokeWidth=".8" />
  <path d={`M0 ${-r * 0.42}L${r * 0.4} ${-r * 0.13}L${r * 0.25} ${r * 0.34}H${-r * 0.25}L${-r * 0.4} ${-r * 0.13}Z`} fill="#1d2a25" />
  {[0, 72, 144, 216, 288].map((a) => {
    const rad = (a - 90) * Math.PI / 180;
    return <path key={a} d={`M0 ${-r * 0.42}L${(Math.cos(rad) * r * 0.95).toFixed(2)} ${(Math.sin(rad) * r * 0.95).toFixed(2)}`} stroke="#2a3a33" strokeWidth=".6" opacity=".7" />;
  })}
  </g>
</g>;

/** Corner flag: pole plus a flag that waves via CSS (disabled under reduced motion). */
export const CornerFlagArt: React.FC<{ x: number; y: number; color: string }> = ({ x, y, color }) => <g aria-hidden="true">
  <path d={`M${x} ${y}V${y - 64}`} stroke="#f7eed4" strokeWidth="2.6" strokeLinecap="round" />
  <g className="live-moment__flag" style={{ transformOrigin: `${x}px ${y - 64}px` }}>
    <path d={`M${x} ${y - 64}L${x + 24} ${y - 57}L${x} ${y - 50}Z`} fill={color} stroke="#fff0c8" strokeWidth="1.2" strokeLinejoin="round" />
  </g>
  <circle cx={x} cy={y - 64} r="2" fill="#f7eed4" />
</g>;

/** Full-time bench: the pose carries the outcome, never a trophy or a claimed celebration. */
export const FullTimeBench: React.FC<{ id: string; outcome: 'win' | 'draw' | 'loss'; kit: ArtKit }> = ({ id, outcome, kit }) => {
  const pose: FigurePose = outcome === 'win' ? 'cheer' : outcome === 'loss' ? 'slump' : 'fold';
  return <g data-testid="moment-bench" data-outcome={outcome}>
    {[0, 1, 2].map((index) => {
      const personKit = index === 1 ? { fill: '#3a5262', outline: '#dfe7d3' } : kit;
      return <g key={index} className="live-moment__bench-person" transform={`translate(${105 + index * 75} ${STAGE_BASE}) scale(.92)`}>
        <FigureBody id={id} kit={personKit} pose={pose} skin={index === 1 ? '#a8745a' : DEFAULT_SKIN} />
      </g>;
    })}
  </g>;
};

/** Defensive wall for a free kick: three defenders, no test ids (not a tracked player). */
export const WallArt: React.FC<{ id: string; kit: ArtKit }> = ({ id, kit }) => <g aria-hidden="true">
  {[0, 1, 2].map((i) => <g key={i} transform={`translate(${158 + i * 22} 104) scale(.46)`}>
    <FigureBody id={id} kit={kit} pose="sub" />
  </g>)}
</g>;
