import React from 'react';
import type { Club } from '../../types';
import type { stadiumIdentity } from '../../engine/liveMoments';
import './liveStadium.css';

type Identity = ReturnType<typeof stadiumIdentity>;

/** A symbolic stand, not a crowd count or a representation of actual spectators. */
export const LiveStadium: React.FC<{ home: Club; away: Club; identity: Identity; paused: boolean; reducedMotion: boolean }> = ({ home, away, identity, paused, reducedMotion }) => {
  const style = { '--stand-home': home.color1, '--stand-home-trim': home.color2,
    '--stand-away': away.color1, '--stand-away-trim': away.color2 } as React.CSSProperties;
  const description = `${identity.stadium}, kapasite ${identity.capacity.toLocaleString('tr-TR')} koltuk, stadyum seviyesi ${identity.level}. ${identity.weatherLabel}.${identity.derby ? ` ${identity.derbyName}.` : ''} Tribün çizimi temsildir; seyirci sayısı değildir.`;
  return <div className={`live-stadium${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`} style={style}
    data-testid="live-stadium" data-stadium={identity.stadium} data-capacity={identity.capacity} data-level={identity.level}
    data-upgrades={identity.upgrades} data-derby={identity.derby ? 'true' : 'false'} data-weather={identity.weather}
    data-motion={reducedMotion ? 'reduced' : paused ? 'paused' : 'full'} role="img" aria-label={description}>
    <svg viewBox="0 0 640 88" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="640" height="88" fill="#4c7062" />
      {identity.level >= 3 && <path data-testid="stadium-roof" d="M0 4Q320-8 640 4v8Q320 4 0 12Z" fill="#c8d5c1" stroke="#243f36" strokeWidth="3" />}
      {identity.level >= 3 && <g className="live-stadium__truss" stroke="#9fb4a4" strokeWidth="1.2" opacity=".65">
        {Array.from({ length: 9 }, (_, index) => <path key={index} d={`M${40 + index * 70} ${6 + Math.abs(index - 4) * 0.8}V25`} />)}
      </g>}
      {identity.level >= 4 && <path data-testid="stadium-upper-tier" d="M0 14Q320 3 640 14v21H0Z" fill="#759586" stroke="#bdd0b9" strokeWidth="3" />}
      <path d="M0 25Q320 9 640 25v63H0Z" fill="#294c40" />
      {[34, 49, 64, 79].slice(0, Math.max(1, Math.min(4, identity.level))).map((y) => <path key={y} d={`M0 ${y}Q320 ${y - 12} 640 ${y}`} fill="none" stroke="#91ad98" strokeWidth="3" opacity=".75" />)}
      {/* Three tiers: far rows are smaller and darker; the front row carries scarves in the club trim. */}
      {[{ y: 40, scale: 0.62, opacity: 0.5 }, { y: 55, scale: 0.8, opacity: 0.8 }, { y: 70, scale: 1, opacity: 1 }].flatMap((tier, row) =>
        Array.from({ length: 36 }, (_, index) => {
          const x = 8 + (row % 2) * 9 + index * 17.8;
          const isAway = x > 320;
          const shirt = isAway ? (index % 3 === 0 ? away.color2 : away.color1) : (index % 3 === 0 ? home.color2 : home.color1);
          const trim = isAway ? away.color2 : home.color2;
          const key = `${row}-${index}`;
          return <g key={key} className="live-stadium__fan" style={{ '--fan-index': row * 36 + index } as React.CSSProperties}
            transform={`translate(${x.toFixed(1)} ${tier.y}) scale(${tier.scale})`} opacity={tier.opacity}>
            <circle cy="-6" r="4" fill={index % 4 === 0 ? '#aa7557' : '#e1b28e'} />
            <path d="M-7-1Q0-5 7-1l2 11H-9Z" fill={shirt} stroke="#1a382e" strokeWidth="1" />
            {row === 2 && index % 5 === 0 && <path d="M-6 3Q0 6 6 3" fill="none" stroke={trim} strokeWidth="2" />}
          </g>;
        }))}
      {[45, 156, 488, 592].map((x, index) => <g key={x} transform={`translate(${x} 26)`}>
        <path d="M0 20V-18" stroke="#f0ead9" strokeWidth="2" />
        <g className="live-stadium__flag" style={{ '--flag-index': index } as React.CSSProperties}>
          <path d="M0-18q12-4 25 0v14q-13-4-25 0Z" fill={index < 2 ? home.color1 : away.color1} stroke="#e7e8d4" strokeWidth="1" />
          <path d="M3-11h18" stroke={index < 2 ? home.color2 : away.color2} strokeWidth="3" />
        </g>
      </g>)}
      {identity.derby && <g data-testid="stadium-derby-choreo" className="live-stadium__choreo">
        {Array.from({ length: 18 }, (_, index) => <rect key={index} x={142 + index * 20} y={24 + (index % 2) * 2} width="17" height="15" rx="1"
          fill={index < 9 ? (index % 2 ? home.color2 : home.color1) : (index % 2 ? away.color2 : away.color1)} stroke="#e9e5d1" strokeWidth=".8" />)}
      </g>}
    </svg>
    <div className="live-stadium__ribbon" aria-hidden="true"><b>{identity.stadium}</b><span>{identity.capacity.toLocaleString('tr-TR')} koltuk · Sv {identity.level}</span><strong>{identity.derby ? 'DERBİ · ' : ''}{identity.weatherLabel}</strong></div>
  </div>;
};

/** Weather is read straight from MatchSession; these effects are decorative only. */
export const LiveWeather: React.FC<{ weather: Identity['weather']; paused: boolean; reducedMotion: boolean }> = ({ weather, paused, reducedMotion }) => {
  if (weather === 'acik') return null;
  // Deterministic drop layout (no random values): the same rain on every render.
  const drops = weather === 'yagmur' ? Array.from({ length: 18 }, (_, k) => ({ x: (k * 37) % 100, y: (k * 23) % 90, d: (k * 0.173) % 1.1 })) : [];
  return <div data-testid="live-weather" data-weather={weather} aria-hidden="true"
    className={`live-weather live-weather--${weather === 'rüzgar' ? 'wind' : weather}${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}>
    {drops.map((drop, k) => <i key={k} className="live-weather__drop"
      style={{ '--x': `${drop.x}%`, '--y': `${drop.y}%`, '--delay': `${-drop.d}s` } as React.CSSProperties} />)}
    {weather === 'rüzgar' && <><i /><i /><i /></>}
  </div>;
};
