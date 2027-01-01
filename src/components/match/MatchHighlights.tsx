import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Club } from '../../types';
import type { DemoMatchEvent } from '../../store/game';
import { makeHighlightReel, type HighlightKind } from '../../engine/highlights';
import { Crest } from '../assets/Crest';
import { useReducedMotion } from '../useReducedMotion';
import { pointOnHighlightPath, type HighlightPoint } from './highlightMotion';
import { pitchArrowHead } from '../assets/pitchPresentation';
import './matchHighlights.css';

const LABELS: Record<HighlightKind, string> = {
  goal: 'GOL', chance: 'POZİSYON', save: 'KURTARIŞ', card: 'KART', sub: 'DEĞİŞİKLİK', injury: 'SAKATLIK', var: 'VAR',
};
/** Vector marks replace the earlier Unicode glyphs, which vary by platform font. */
const HighlightIcon: React.FC<{ kind: HighlightKind }> = ({ kind }) => {
  const shared = { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true, focusable: 'false', className: 'highlights__icon' } as const;
  switch (kind) {
    case 'goal': return <svg {...shared}><circle cx="8" cy="8" r="6" fill="currentColor" /></svg>;
    case 'chance': return <svg {...shared}><path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" fill="currentColor" /></svg>;
    case 'save': return <svg {...shared}><path d="M8 1.8 14.2 8 8 14.2 1.8 8Z" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="8" cy="8" r="2.2" fill="currentColor" /></svg>;
    case 'card': return <svg {...shared}><rect x="3.5" y="1.5" width="9" height="13" rx="1.5" fill="currentColor" /></svg>;
    case 'sub': return <svg {...shared}><path d="M2.5 5.5h10.5M10 2.5l3 3-3 3M13.5 10.5H3M6 7.5l-3 3 3 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
    case 'injury': return <svg {...shared}><path d="M8 2.5v11M2.5 8h11" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;
    case 'var': return <svg {...shared}><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5 11.2 11 4.8M3.8 8.6l4.6 4.6M8.2 4.3l3.5 3.5" stroke="currentColor" strokeWidth="1.1" /></svg>;
  }
};
const ControlIcon: React.FC<{ name: 'prev' | 'next' | 'play' | 'pause' }> = ({ name }) => {
  const shared = { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true, focusable: 'false', className: 'highlights__icon' } as const;
  if (name === 'prev') return <svg {...shared}><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (name === 'next') return <svg {...shared}><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (name === 'play') return <svg {...shared}><path d="M4.5 2.8v10.4L13 8Z" fill="currentColor" /></svg>;
  return <svg {...shared}><rect x="3.5" y="2.5" width="3" height="11" rx="0.8" fill="currentColor" /><rect x="9.5" y="2.5" width="3" height="11" rx="0.8" fill="currentColor" /></svg>;
};
const TONES: Record<HighlightKind, string> = {
  goal: '#f5d271', chance: '#ffba82', save: '#82d9ff', card: '#f5d26b', sub: '#c5dcff', injury: '#ffb7a0', var: '#e8bdf5',
};

const ROUTE_DURATION_MS = 1500;

/** A visual trace of saved zones. Pause freezes both the line and the marker. */
const HighlightRoute: React.FC<{ path: HighlightPoint[]; color: string; kind: HighlightKind; playing: boolean; reduced: boolean }> = ({ path, color, kind, playing, reduced }) => {
  const [progress, setProgress] = useState(playing && !reduced && path.length > 1 ? 0 : 1);
  const progressRef = useRef(0);
  const started = useRef(false);
  useEffect(() => {
    if (reduced) { progressRef.current = 1; setProgress(1); return; }
    if (!playing || path.length < 2) return;
    if (!started.current) { started.current = true; progressRef.current = 0; setProgress(0); }
    if (progressRef.current >= 1) return;
    const start = window.performance.now() - progressRef.current * ROUTE_DURATION_MS;
    let frame = 0;
    let lastPaint = 0;
    const tick = (now: number) => {
      const next = Math.min(1, Math.max(0, (now - start) / ROUTE_DURATION_MS));
      progressRef.current = next;
      // Thirty updates a second are enough for this small diagram on a phone.
      if (now - lastPaint >= 32 || next === 1) { setProgress(next); lastPaint = now; }
      if (next < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [playing, reduced, path.length]);
  const shown = reduced ? 1 : progress;
  const marker = pointOnHighlightPath(path, shown);
  const points = path.map((point) => `${point.x},${point.y}`).join(' ');
  const focus = !reduced && path.length > 1 && shown < 1 ? Math.sin(Math.PI * shown) : 0;
  return <g className="highlights__route" data-testid="highlights-route" data-points={points} data-progress={shown.toFixed(3)}>
    {path.length > 1 && <polyline className="highlights__route-shadow" points={points} fill="none" stroke="#0b241b" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" opacity=".55" transform="translate(.35 .6)" />}
    {path.length > 1 && <polyline points={points} fill="none" stroke="#0b241b" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" opacity=".65" />}
    {path.length > 1 && <polyline className="highlights__route-line" points={points} fill="none" stroke={color} strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset={100 * (1 - shown)} />}
    {focus > 0 && marker && <circle data-testid="highlight-focus-ring" cx={marker.x} cy={marker.y} r={2.8 + focus * (kind === 'goal' ? 3 : 2)}
      fill="none" stroke={TONES[kind]} strokeWidth="1.1" opacity={0.55 * focus} />}
    {/* Direction: one small arrow per recorded segment, at its midpoint. The geometry itself is unchanged. */}
    {path.length > 1 && path.slice(1).map((point, i) => {
      const from = path[i];
      const mid = { x: (from.x + point.x) / 2, y: (from.y + point.y) / 2 };
      const arrow = pitchArrowHead({ x: from.x + (mid.x - from.x) * 0.7, y: from.y + (mid.y - from.y) * 0.7 }, mid, 2.1);
      return arrow.length ? <polygon key={`arrow-${i}`} className="highlights__route-arrow" points={arrow.map((q) => `${q.x},${q.y}`).join(' ')} fill={color} stroke="#0b241b" strokeWidth=".35" opacity=".9" /> : null;
    })}
    {path.length > 1 && shown >= 0.999 && <circle className="highlights__route-end" cx={path[path.length - 1].x} cy={path[path.length - 1].y} r="3" fill="none" stroke={TONES[kind]} strokeWidth="1" />}
    {path.length > 1 && <circle className="highlights__route-start" cx={path[0].x} cy={path[0].y} r="3.4" fill="none" stroke={color} strokeWidth=".7" opacity=".65" />}
    {path.map((point, i) => <circle key={i} cx={point.x} cy={point.y} r={i === path.length - 1 ? 2.5 : 1.25} fill={i === path.length - 1 ? '#fff' : color} stroke="#123927" strokeWidth=".65" />)}
    {marker && <g className="highlights__route-ball" data-testid="highlight-ball" data-x={marker.x.toFixed(3)} data-y={marker.y.toFixed(3)} transform={`translate(${marker.x} ${marker.y})`}>
      <ellipse cx=".4" cy="1.3" rx="2" ry=".6" fill="#03100b" opacity=".45" />
      <circle r="2.4" fill="#fff8e8" stroke="#182e23" strokeWidth=".6" /><path d="M-1-1 1-.9 1 .7 0 1.3 -1 .5Z" fill="#294238" />
    </g>}
  </g>;
};

/** User-controlled replay of the engine's recorded facts, not a second simulation. */
export const MatchHighlights: React.FC<{
  home: Club; away: Club; homeGoals: number; awayGoals: number;
  events: readonly DemoMatchEvent[]; archived?: boolean; reduceMotion?: boolean;
}> = ({ home, away, homeGoals, awayGoals, events, archived = false, reduceMotion = false }) => {
  const reduced = useReducedMotion(reduceMotion);
  const reel = useMemo(() => makeHighlightReel(events, homeGoals, awayGoals, { homeId: home.id, awayId: away.id }), [events, homeGoals, awayGoals, home.id, away.id]);
  const [index, setIndex] = useState(0);
  const [playback, setPlayback] = useState<'idle' | 'playing' | 'paused' | 'complete'>('idle');
  const [replayRun, setReplayRun] = useState(0);
  const timerState = useRef({ version: 0, elapsed: 0 });
  const playing = playback === 'playing';
  const selected = reel.moments[Math.min(index, reel.moments.length - 1)];
  const last = reel.moments.length - 1;
  const resetPlaybackClock = () => {
    timerState.current = { version: timerState.current.version + 1, elapsed: 0 };
    setReplayRun((run) => run + 1);
  };

  useEffect(() => { resetPlaybackClock(); setIndex(0); setPlayback('idle'); }, [reel]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setPlayback((state) => state === 'playing' ? 'paused' : state);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    if (!playing) return;
    // Pause freezes both the route and its dwell time, including on the final
    // or only moment. A completed reel stays open until the user chooses.
    const duration = index >= last ? ROUTE_DURATION_MS + 200 : 2600;
    const version = timerState.current.version;
    const start = window.performance.now();
    let fired = false;
    const timer = window.setTimeout(() => {
      fired = true;
      if (timerState.current.version !== version) return;
      timerState.current.elapsed = 0;
      if (index >= last) setPlayback('complete');
      else setIndex((i) => Math.min(i + 1, last));
    }, Math.max(0, duration - timerState.current.elapsed));
    return () => {
      window.clearTimeout(timer);
      if (!fired && timerState.current.version === version) {
        timerState.current.elapsed = Math.min(duration, timerState.current.elapsed + Math.max(0, window.performance.now() - start));
      }
    };
  }, [index, last, playing]);
  const goTo = (next: number) => {
    resetPlaybackClock();
    setPlayback('idle');
    setIndex(Math.max(0, Math.min(last, next)));
  };
  const togglePlay = () => {
    if (playing) { setPlayback('paused'); return; }
    if (playback === 'complete') { resetPlaybackClock(); setIndex(0); }
    setPlayback('playing');
  };
  const score = selected?.score;
  const team = selected?.side === 'home' ? home : selected?.side === 'away' ? away : null;
  const coordinates = selected?.path;

  return <section className="highlights" data-testid="match-highlights" data-playing={playing ? 'true' : 'false'} data-reduce-motion={reduced ? 'true' : 'false'}>
    <div className="highlights__stage" data-testid="highlights-stage">
      <div className="highlights__stage-shade" />
      {selected && <div key={`${replayRun}:${index}`} className="highlights__focus" data-testid="highlight-stage-focus" data-kind={selected.kind}
        style={{ '--highlight-tone': TONES[selected.kind] } as React.CSSProperties} aria-hidden="true" />}
      <div className="highlights__topline"><span>HM26 · MAÇ ÖZETİ</span><span>{selected ? `${selected.minute}′` : 'MAÇ SONU'}</span></div>
      <div className="highlights__scoreboard" data-testid="highlights-score">
        <div className="highlights__team"><Crest club={home} size={26} /><span>{home.short}</span></div>
        <div className="highlights__score"><small>{score ? 'OLAY ANI' : 'MAÇ SONU'}</small><strong>{score ? score.home : homeGoals}–{score ? score.away : awayGoals}</strong></div>
        <div className="highlights__team highlights__team--away"><span>{away.short}</span><Crest club={away} size={26} /></div>
      </div>
      <div className="highlights__pitch">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={coordinates ? 'Bu olayda kaydedilen top yolu' : 'Bu olay için konum kaydı yok'}>
          <defs><linearGradient id="highlight-pitch" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#33724c" /><stop offset="1" stopColor="#174a38" /></linearGradient></defs>
          <rect x="0" y="0" width="100" height="100" fill="url(#highlight-pitch)" />
          {[0, 20, 40, 60, 80].map((y) => <rect key={y} x="0" y={y} width="100" height="10" fill="#ffffff" opacity=".045" />)}
          <g fill="none" stroke="#d9f1df" strokeWidth=".7" opacity=".8">
            <rect x="3" y="3" width="94" height="94" /><line x1="3" y1="50" x2="97" y2="50" /><circle cx="50" cy="50" r="11" />
            <rect x="29" y="3" width="42" height="16" /><rect x="38" y="3" width="24" height="6" />
            <rect x="29" y="81" width="42" height="16" /><rect x="38" y="91" width="24" height="6" />
          </g>
          {coordinates && selected && <HighlightRoute key={`${replayRun}:${index}:${coordinates.map((p) => `${p.x},${p.y}`).join(';')}`} path={coordinates} color={selected.pathSide === 'away' ? '#83d8ff' : '#ffde7e'} kind={selected.kind} playing={playing} reduced={reduced} />}
        </svg>
      </div>
      {selected && <div className="highlights__stage-label"><span>{LABELS[selected.kind]}</span><b>{team?.short ?? 'TAKIM BİLGİSİ YOK'}</b></div>}
    </div>

    <section className="highlights__story" data-testid="match-story" aria-label="Maçın hikâyesi">
      <div className="highlights__story-heading"><div><span>HM26 · YAYIN DOSYASI</span><h3>Maçın hikâyesi</h3></div><b>{reel.moments.length} kayıtlı an</b></div>
      {reel.moments.length > 0 ? <ol className="highlights__story-tape" aria-label="Kaydedilen olay sırası">
        {reel.moments.map((moment, i) => {
          const club = moment.side === 'home' ? home : moment.side === 'away' ? away : null;
          return <li key={i}><button type="button" data-testid="story-event" data-reel-index={i} data-kind={moment.kind} aria-pressed={i === index} onClick={() => goTo(i)}>
            <span className="highlights__story-meta"><b>{moment.minute}′ · {LABELS[moment.kind]}</b><span>{club?.short ?? 'TAKIM BİLİNMİYOR'}</span></span>
            <span className="highlights__story-text">{moment.text}</span>
            {moment.score && <span className="highlights__story-score">OLAY ANI · {moment.score.home}–{moment.score.away}</span>}
          </button></li>;
        })}
      </ol> : <p className="highlights__story-empty">Bu maç için kayıtlı bir an bulunmuyor.</p>}
      <div className="highlights__story-close" data-testid="story-closing"><span>SON DÜDÜK · KAYITLI SONUÇ</span><strong>{home.short} {homeGoals} – {awayGoals} {away.short}</strong></div>
      <p className="highlights__story-note">{archived ? 'Arşiv yalnız saklanan olayları içerir; eksik anlatım veya oyuncu bilgisi tamamlanmaz.' : 'Yalnız kaydedilen gelişmeler, kayıt sırasıyla gösterilir. Bir ana dokunarak özette açabilirsin.'}</p>
    </section>

    {archived && <p className="highlights__note">Arşivde olay türü ve dakika saklanır; özgün anlatım ve konum kaydı saklanmaz.</p>}
    {!reel.scoreIsComplete && <p className="highlights__note" data-testid="highlights-score-note">Gol olayları sonuçla tam eşleşmediği için yalnız maç sonu skoru gösteriliyor.</p>}
    {!selected ? <div className="highlights__empty" data-testid="highlights-empty">Bu maç için gösterilebilecek olay kaydı yok.</div> : <>
      <div className="highlights__event" data-testid="highlight-event" data-acting-side={selected.side ?? 'unknown'} data-path-side={selected.pathSide ?? 'unknown'} aria-live="polite">
        <div className="highlights__event-meta"><span>{selected.minute}′ · {LABELS[selected.kind]}</span><span>{team?.name ?? 'Takım bilgisi yok'}</span></div>
        <p>{selected.text}</p>
        {selected.kind === 'save' && coordinates && selected.pathSide && <div className="highlights__missing" data-testid="highlight-attacking-route">Top yolu: {selected.pathSide === 'home' ? home.name : away.name} hücumu.</div>}
        {!coordinates && <div className="highlights__missing" data-testid="highlight-no-position">Bu anın konum kaydı yok.</div>}
      </div>
      <div className="highlights__controls" role="group" aria-label="Özet oynatma kontrolleri">
        <button type="button" data-testid="highlight-previous" disabled={index === 0} onClick={() => goTo(index - 1)} aria-label="Önceki olay"><ControlIcon name="prev" /><span>Önceki</span></button>
        <button type="button" data-testid="highlight-play" className="highlights__play" disabled={last < 0} onClick={togglePlay} aria-label={playing ? 'Özeti duraklat' : playback === 'complete' ? 'Özeti baştan oynat' : playback === 'paused' ? 'Özete devam et' : 'Özeti oynat'}>{playing ? <><ControlIcon name="pause" />Duraklat</> : playback === 'complete' ? <><ControlIcon name="play" />Baştan</> : playback === 'paused' ? <><ControlIcon name="play" />Devam</> : <><ControlIcon name="play" />Oynat</>}</button>
        <button type="button" data-testid="highlight-next" disabled={index >= last} onClick={() => goTo(index + 1)} aria-label="Sonraki olay"><span>Sonraki</span><ControlIcon name="next" /></button>
      </div>
      <div className="highlights__timeline-label"><span>MAÇIN ANLARI</span><span>{index + 1} / {reel.moments.length}</span></div>
      <div className="highlights__timeline" role="group" aria-label="Öne çıkan olaylar">
        {reel.moments.map((moment, i) => <button type="button" key={i} data-testid="highlight-timeline-item" aria-pressed={i === index}
          aria-label={`${moment.minute}. dakika ${LABELS[moment.kind]}${moment.side ? ` ${moment.side === 'home' ? home.short : away.short}` : ''}`}
          onClick={() => goTo(i)}><b><HighlightIcon kind={moment.kind} /></b><span>{moment.minute}′</span></button>)}
      </div>
      {coordinates && <p className="highlights__note" data-testid="highlights-route-note">Ekrandaki temsili rota, kayıtlı bölge noktalarından çizilir.</p>}
      <p className="highlights__note">Oynatma yalnızca sen başlattığında ilerler.</p>
    </>}
  </section>;
};
