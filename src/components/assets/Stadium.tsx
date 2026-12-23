// HM26 — özgün vektör stadyum/şehir silüeti (kulüp renkleriyle tonlanır).
// Layered skyline, truss roof, club-coloured stands and LED band. Every <defs> id is
// prefixed with useId so several stadiums on one screen never collide.
import React, { useId } from 'react';
import { Club } from '../../types';

// Deterministic skyline: the same heights and windows on every render (no random values).
const SKYLINE_FAR: [number, number, number][] = [[-4, 40, 58], [18, 30, 46], [50, 36, 64], [84, 24, 40], [280, 26, 42], [312, 34, 66], [344, 28, 48]];
const SKYLINE_NEAR: [number, number, number][] = [[6, 26, 70], [28, 20, 52], [48, 18, 60], [298, 20, 58], [318, 22, 74], [340, 26, 56]];

export const StadiumArt: React.FC<{ club: Club; className?: string }> = ({ club, className }) => {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c1 = club.color1; const c2 = club.color2;
  const ids = { sky: `${uid}-sky`, beam: `${uid}-beam`, roof: `${uid}-roof`, haze: `${uid}-haze` };
  // Stand seats: three rows along a shallow arc; colours alternate between the two club colours.
  const seats: React.ReactNode[] = [];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 26; i++) {
      const x = 56 + i * 9.6;
      const arc = ((x - 180) / 130) ** 2;
      const y = 122 - arc * 26 - row * 4.5;
      const fill = (i + row) % 4 === 0 ? c1 : (i + row) % 4 === 2 ? c2 : '#22344b';
      seats.push(<circle key={`${row}-${i}`} cx={x} cy={y} r="1.3" fill={fill} opacity={row === 0 ? 0.9 : 0.6} />);
    }
  }
  const trussX = [58, 92, 126, 160, 194, 228, 262, 296, 320];
  const stars = [[24, 12], [60, 26], [96, 8], [138, 22], [226, 10], [262, 24], [300, 8], [336, 20], [116, 34], [246, 36]];
  return (
    <svg viewBox="0 0 360 150" className={className} role="img" aria-label={`${club.stadium} illüstrasyonu`} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={ids.sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#07172a" /><stop offset="0.7" stopColor="#10233b" /><stop offset="1" stopColor="#1a3050" />
        </linearGradient>
        <linearGradient id={ids.beam} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff3cf" stopOpacity="0.42" /><stop offset="0.6" stopColor={c1} stopOpacity="0.12" /><stop offset="1" stopColor={c1} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.roof} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2c4b70" /><stop offset="1" stopColor="#0c1b2e" />
        </linearGradient>
        <linearGradient id={ids.haze} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c1} stopOpacity="0" /><stop offset="1" stopColor={c1} stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <rect width="360" height="150" fill={`url(#${ids.sky})`} />
      {stars.map(([x, y], i) => <circle key={`s${i}`} cx={x} cy={y} r="0.6" fill="#dfe9f7" opacity={0.35 + (i % 3) * 0.12} />)}
      {/* far skyline, then the near skyline with a few lit windows */}
      <g fill="#14283f">{SKYLINE_FAR.map(([x, w, h]) => <rect key={`f${x}`} x={x} y={150 - h - 32} width={w} height={h} />)}</g>
      <g fill="#0d1c2f">{SKYLINE_NEAR.map(([x, w, h]) => <rect key={`n${x}`} x={x} y={150 - h - 26} width={w} height={h} />)}</g>
      <g fill="#f3d98a" opacity="0.32">{SKYLINE_NEAR.flatMap(([x, w, h], bi) => Array.from({ length: 4 }, (_, k) => (bi + k) % 3 === 0
        ? <rect key={`w${bi}-${k}`} x={x + 3} y={150 - h - 26 + 8 + k * 12} width="2" height="2.5" />
        : null))}</g>
      <rect y="92" width="360" height="30" fill={`url(#${ids.haze})`} />
      {/* projector beams from the two towers */}
      <path d="M60 14 L14 128 H110 Z" fill={`url(#${ids.beam})`} />
      <path d="M300 14 L250 128 H346 Z" fill={`url(#${ids.beam})`} opacity="0.85" />
      {/* roof: fabric canopy and truss ribs */}
      <path d="M26 114 Q180 22 334 114 L334 122 Q180 46 26 122 Z" fill={`url(#${ids.roof})`} opacity="0.92" />
      <g stroke="#38557c" strokeWidth="0.9" opacity="0.8">
        {trussX.map((x) => {
          const top = 114 - (1 - ((x - 180) / 154) ** 2) * 80;
          return <path key={x} d={`M${x} ${top.toFixed(1)} V122`} />;
        })}
      </g>
      <path d="M26 114 Q180 22 334 114" fill="none" stroke="#6f93bd" strokeWidth="1.6" opacity="0.7" />
      {/* stands: back tier, seats, and the front LED band in both club colours */}
      <path d="M40 124 Q180 80 320 124 L320 134 L40 134 Z" fill="#0b1727" />
      {seats}
      <path d="M52 126 Q180 96 308 126" fill="none" stroke={c1} strokeWidth="2.2" strokeDasharray="6 4" opacity="0.95" />
      <path d="M52 126 Q180 96 308 126" fill="none" stroke={c2} strokeWidth="2.2" strokeDasharray="6 4" strokeDashoffset="5" opacity="0.95" />
      {/* pitch glimpse below the stands */}
      <path d="M68 134 L292 134 L320 150 L40 150 Z" fill="#1f5a36" />
      <path d="M68 134 L292 134 M180 134 V150" stroke="#e5f0dc" strokeWidth="0.8" opacity="0.5" />
      {/* floodlight towers: masts, lamp panels, and small glow discs */}
      <g stroke="#26405c" strokeWidth="3"><path d="M60 14 v112" /><path d="M300 14 v112" /></g>
      {[60, 300].map((x) => (
        <g key={x}>
          <rect x={x - 12} y="6" width="24" height="9" rx="2.5" fill="#f3f1ea" />
          {Array.from({ length: 6 }, (_, k) => <circle key={k} cx={x - 9 + k * 3.6} cy="10.5" r="1.3" fill="#fff6d6" />)}
          <circle cx={x} cy="10" r="16" fill="#fff3cf" opacity="0.08" />
        </g>
      ))}
    </svg>
  );
};

export const KitDot: React.FC<{ color1: string; color2: string; size?: number; label?: string }> = ({ color1, color2, size = 34, label }) => (
  <svg viewBox="0 0 34 42" width={size} height={size * 1.235} role="img" aria-label="forma işareti">
    <path d="M10 8 L5 12 L3 20 L8 21 L10 17 V38 H24 V17 L26 21 L31 20 L29 12 L24 8 L20 8 C20 11 14 11 14 8 Z" fill={color1} stroke="rgba(0,0,0,0.35)" strokeWidth="1" />
    <rect x="10" y="24" width="14" height="4" fill={color2} opacity="0.9" />
    {label && <text x="17" y="35.4" textAnchor="middle" fontFamily="ui-monospace, monospace" fontWeight="bold" fontSize="9" fill={color2}>{label}</text>}
  </svg>
);
