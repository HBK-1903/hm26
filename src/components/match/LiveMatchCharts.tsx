// HM26 — Canlı maç xG zaman çizelgesi ve şut haritası (LiveMatch.tsx'ten taşındı; davranış değişmedi).
import React from 'react';
import type { EngineShot } from '../../engine/engine';
import { shotLogToDemo } from '../../engine/adapter';
import { buildXgTimeline } from '../../engine/analytics';

export const XgTimeline: React.FC<{ shots: EngineShot[]; homeColor: string; awayColor: string; homeName: string; awayName: string }> = ({ shots, homeColor, awayColor, homeName, awayName }) => {
  const points = buildXgTimeline(shots);
  const last = points[points.length - 1];
  const W = 300;
  const H = 104;
  const PAD_X = 10;
  const PAD_TOP = 12;
  const PAD_BOTTOM = 18;
  const maxMinute = Math.max(90, last.minute);
  const maxXg = Math.max(0.5, last.home, last.away);
  const x = (minute: number) => PAD_X + (minute / maxMinute) * (W - PAD_X * 2);
  const y = (v: number) => H - PAD_BOTTOM - (v / maxXg) * (H - PAD_TOP - PAD_BOTTOM);
  const line = (key: 'home' | 'away') => points.map((p) => `${x(p.minute).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const gridVals = [0, 0.5, 1].filter((v) => v <= maxXg + 0.01);
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center justify-between mb-1.5">
        <h3 className="text-[11px] text-primary font-bold">Kümülatif beklenen gol (xG)</h3>
        <div className="flex min-w-0 items-center gap-2.5 text-[10px] font-bold">
          <span title={homeName} className="inline-flex min-w-0 max-w-[48%] items-center gap-1 truncate text-secondary"><i className="w-2.5 h-2.5 shrink-0 rounded-full border border-line" style={{ background: homeColor }} aria-hidden="true" />{homeName} {last.home.toFixed(2)}</span>
          <span title={awayName} className="inline-flex min-w-0 max-w-[48%] items-center gap-1 truncate text-secondary"><i className="w-2.5 h-2.5 shrink-0 rounded-full border border-line" style={{ background: awayColor }} aria-hidden="true" />{awayName} {last.away.toFixed(2)}</span>
        </div>
      </div>
      {points.length < 2
        ? <div className="h-[104px] flex items-center justify-center text-muted text-[10.5px]">İlk şuttan sonra çizgi belirir</div>
        : (
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Kümülatif beklenen gol (xG): ${homeName} ${last.home.toFixed(2)}, ${awayName} ${last.away.toFixed(2)}`}>
            {gridVals.map((v) => (
              <g key={v}>
                <line x1={PAD_X} x2={W - PAD_X} y1={y(v)} y2={y(v)} stroke="var(--c-line, #33403a)" strokeWidth="0.6" strokeDasharray="3 3" />
                <text x={W - PAD_X} y={y(v) - 2} textAnchor="end" fontSize="7" fill="var(--c-muted, #8a968d)">{v}</text>
              </g>
            ))}
            <polyline points={line('home')} fill="none" stroke={homeColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={line('away')} fill="none" stroke={awayColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {points.slice(1).map((p, i) => (
              <g key={i}>
                <circle cx={x(p.minute)} cy={y(p.home)} r="2.2" fill={homeColor} />
                <circle cx={x(p.minute)} cy={y(p.away)} r="2.2" fill={awayColor} />
              </g>
            ))}
            <text x={PAD_X} y={H - 4} fontSize="7.5" fill="var(--c-muted, #8a968d)">0'</text>
            <text x={W - PAD_X} y={H - 4} textAnchor="end" fontSize="7.5" fill="var(--c-muted, #8a968d)">{maxMinute}'</text>
          </svg>
        )}
    </div>
  );
};

export const LiveShotMap: React.FC<{ shots: EngineShot[] }> = ({ shots }) => {
  const colorFor = (outcome: EngineShot['outcome']) => outcome === 'goal' ? '#f5cf72' : outcome === 'save' ? '#74c8f5' : outcome === 'clearance' ? '#f0e7d0' : outcome === 'woodwork' ? '#fb7185' : '#c3cbc2';
  const points = shotLogToDemo(shots);
  return <div className="rounded-xl border border-line bg-surface p-2.5">
    <div className="flex justify-between text-[9px] text-muted mb-1"><span>ŞUT KONUMU</span><span>{shots.length} şut</span></div>
    <svg viewBox="0 0 100 100" role="img" aria-label={`Canlı şut haritası, ${shots.length} şut; home üst yarıya, away alt yarıya çizilir.`} className="block w-full max-w-[360px] h-[300px] mx-auto rounded-lg bg-[#245438]">
      <rect x="4" y="3" width="92" height="94" rx="2" fill="#2a6842" stroke="#e4eadc" strokeWidth=".7" />
      <line x1="4" y1="50" x2="96" y2="50" stroke="#dce8d9" strokeWidth=".55" />
      <circle cx="50" cy="50" r="8" fill="none" stroke="#dce8d9" strokeWidth=".55" /><circle cx="50" cy="50" r=".7" fill="#e4eadc" />
      <rect x="27" y="3" width="46" height="15" fill="none" stroke="#e4eadc" strokeWidth=".55" /><rect x="37" y="3" width="26" height="6" fill="none" stroke="#e4eadc" strokeWidth=".45" />
      <rect x="27" y="82" width="46" height="15" fill="none" stroke="#e4eadc" strokeWidth=".55" /><rect x="37" y="91" width="26" height="6" fill="none" stroke="#e4eadc" strokeWidth=".45" />
      {points.map((shot, index) => (
        <g key={`${shot.minute}-${shot.side}-${index}`}><circle cx={shot.x} cy={shot.y} r={1.65 + Math.min(1.2, shot.xg)} fill={colorFor(shot.outcome)} stroke="#15241a" strokeWidth=".55"><title>{`${shot.minute}′ · ${shot.side === 'home' ? 'Ev sahibi' : 'Deplasman'} · ${shot.outcome} · xG ${shot.xg.toFixed(2)}`}</title></circle></g>
      ))}
    </svg>
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-2 text-[9px] text-secondary" aria-label="Şut haritası açıklaması">
      {([['#f5cf72', 'Gol'], ['#74c8f5', 'Kurtarış'], ['#f0e7d0', 'Çizgiden çıkarılan'], ['#fb7185', 'Direk'], ['#c3cbc2', 'Dışarı / iptal']] as const).map(([color, label]) => <span key={label} className="inline-flex items-center gap-1"><i className="w-2 h-2 rounded-full" style={{ background: color }} />{label}</span>)}
    </div>
  </div>;
};
