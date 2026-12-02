import React from 'react';
import type { Club } from '../../types';
import './seasonTrophyScene.css';

/** Symbolic ceremony for trophies confirmed by the season's actual winners. */
export const SeasonTrophyScene: React.FC<{ club: Club; trophies: readonly string[]; reducedMotion: boolean }> = ({ club, trophies, reducedMotion }) => {
  if (!trophies.length) return null;
  return <div className={`season-trophy${reducedMotion ? ' is-reduced' : ''}`} data-testid="season-trophy-scene"
    data-trophy-count={trophies.length} role="img" aria-label={`${club.name} için kazanılan kupalar: ${trophies.join(', ')}. Temsili kupa töreni.`}>
    <svg viewBox="0 0 600 218" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="600" height="218" fill="#afcabb" />
      <path d="M0 43Q300-11 600 43v112H0Z" fill="#527e6c" />
      <path d="M0 51Q300 0 600 51M0 78Q300 32 600 78M0 108Q300 73 600 108" fill="none" stroke="#c4d7bf" strokeWidth="5" opacity=".8" />
      {Array.from({ length: 45 }, (_, index) => <g key={index} transform={`translate(${8 + (index % 23) * 26} ${70 + Math.floor(index / 23) * 24})`}>
        <circle cy="-4" r="4" fill={index % 4 === 0 ? '#ad7757' : '#dfb18c'} />
        <path d="M-7 0Q0-4 7 0l2 12H-9Z" fill={index % 3 === 0 ? club.color2 : club.color1} stroke="#365e4d" strokeWidth="1" />
      </g>)}
      {[56, 144, 456, 544].map((x, index) => <g key={x} transform={`translate(${x} 43)`}>
        <path d="M0 35V-20" stroke="#f4f0da" strokeWidth="3" />
        <path className="season-trophy__flag" d="M0-20q18-5 36 0v18q-18-5-36 0Z" fill={index % 2 ? club.color2 : club.color1} stroke="#e9ecda" strokeWidth="1.5" />
      </g>)}
      <path d="M0 135Q300 115 600 135v83H0Z" fill="#6ca47a" />
      <path d="M0 181H600" stroke="#dbe9d3" strokeWidth="2" />
      <path d="M128 192l18-30h308l18 30Z" fill="#a7bfaa" stroke="#325b49" strokeWidth="3" />
      <rect x="139" y="184" width="322" height="34" rx="4" fill="#254f3c" stroke="#dece9c" strokeWidth="2" />
      <text x="300" y="205" textAnchor="middle" fill="#f9edcc" fontSize="12" fontWeight="900" letterSpacing="2">{club.short} · KUPA TÖRENİ</text>
      {trophies.map((trophy, index) => <g key={trophy} className="season-trophy__cup" transform={`translate(${trophies.length === 1 ? 300 : index === 0 ? 245 : 355} 153)`}>
        <title>{trophy}</title>
        <ellipse cy="10" rx="41" ry="5" fill="#173b2d" opacity=".32" />
        <path d="M-29-58q-22-4-19 15t23 17M29-58q22-4 19 15T25-26" fill="none" stroke="#e4bd68" strokeWidth="6" />
        <path d="M-30-69h60l-5 34q-3 18-25 21-22-3-25-21Z" fill="#e9c775" stroke="#92703d" strokeWidth="3" />
        <path d="M-20-63h40l-2 8h-36Z" fill="#fff0b8" opacity=".75" />
        <path d="M-6-15h12v13h15v8h-42v-8h15Z" fill="#cfaa5e" stroke="#92703d" strokeWidth="2" />
        <path d="M-30-57l-14 5v27l14-5ZM30-57l14 5v27l-14-5Z" fill={club.color1} stroke={club.color2} strokeWidth="2" />
      </g>)}
      {Array.from({ length: 14 }, (_, index) => <rect key={index} className="season-trophy__confetti" x={30 + index * 41} y={14 + index % 4 * 13} width="5" height="9" rx="1"
        fill={index % 3 === 0 ? club.color1 : index % 3 === 1 ? club.color2 : '#f1d17f'} style={{ '--piece-index': index } as React.CSSProperties} />)}
    </svg>
    <div className="season-trophy__caption"><b>KAZANILAN KUPALAR</b><span>{trophies.join(' · ')}</span><small>Temsili tören</small></div>
  </div>;
};
