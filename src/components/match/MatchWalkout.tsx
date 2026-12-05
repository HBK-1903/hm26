import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Club, Formation } from '../../types';
import type { LineupSlot } from '../../engine/profiles';
import { avatarParts, extendPalettes, playerFaceFromSeed, playerFaceSeed } from '../assets/kit';
import { pitchTeamColors } from '../assets/pitchPresentation';
import { Crest } from '../assets/Crest';
import { CinematicActionGuard, CinematicLayout, useCinematicCamera, type ActionOrigin } from '../cinematic/Cinematic';
import { Btn } from '../ui/kit';
import { positionLabel } from '../../data/positionLabels';
import { walkoutDuration, walkoutFrame, type WalkoutPlayerFrame } from './walkoutTimeline';
import './matchWalkout.css';

type LineupEntry = Pick<LineupSlot, 'player' | 'slotGroup'>;
type WalkoutKit = { fill: string; outline: string };

/** A small full-body version of the same deterministic face used by the game. */
const WalkoutPlayer: React.FC<{ entry: LineupEntry; kit: WalkoutKit; frame: WalkoutPlayerFrame }> = ({ entry, kit, frame }) => {
  const portrait = useMemo(() => {
    const face = playerFaceFromSeed(playerFaceSeed(entry.player.id));
    const layers = avatarParts(face);
    return {
      skin: extendPalettes().skin[face.skin],
      face: layers.hairBack + layers.head + layers.beard + layers.eyes + layers.features + layers.mouth + layers.hair,
    };
  }, [entry.player.id]);
  const { x, y, scale, opacity, progress, stride, bounce } = frame;
  return <g data-testid="walkout-player" data-player-id={entry.player.id} data-slot-group={entry.slotGroup} data-kit-color={kit.fill} data-kit-trim={kit.outline}
    data-progress={progress.toFixed(3)} opacity={opacity.toFixed(3)} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(3)})`}>
    <title>{entry.player.name} · Doğal mevki: {positionLabel(entry.player.group)} · Maç görevi: {positionLabel(entry.slotGroup)}</title>
    <ellipse rx="17" ry="4" fill="#173a2c" opacity=".23" />
    <g transform={`translate(0 ${(-bounce).toFixed(2)})`}>
      <g data-testid="walkout-left-leg" transform={`rotate(${stride.toFixed(2)} -7 -25)`}>
        <path d="M-7-26l-2 20" stroke="#e5e8d6" strokeWidth="8" strokeLinecap="round" />
        <path d="M-9-10v5" stroke={kit.outline} strokeWidth="7" />
        <path d="M-10-4h-6" stroke="#263d35" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g transform={`rotate(${(-stride).toFixed(2)} 7 -25)`}>
        <path d="M7-26l2 20" stroke="#e5e8d6" strokeWidth="8" strokeLinecap="round" />
        <path d="M9-10v5" stroke={kit.outline} strokeWidth="7" />
        <path d="M9-4h6" stroke="#263d35" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g data-testid="walkout-left-arm" transform={`rotate(${(-stride * .65).toFixed(2)} -15 -58)`}>
        <path d="M-15-58l-6 17" stroke={kit.fill} strokeWidth="9" strokeLinecap="round" />
        <circle cx="-21" cy="-40" r="3.5" fill={portrait.skin} />
      </g>
      <g transform={`rotate(${(stride * .65).toFixed(2)} 15 -58)`}>
        <path d="M15-58l6 17" stroke={kit.fill} strokeWidth="9" strokeLinecap="round" />
        <circle cx="21" cy="-40" r="3.5" fill={portrait.skin} />
      </g>
      <path d="M-14-36H14l3 13H2l-2-4-2 4h-15Z" fill={kit.fill} stroke="#29493d" strokeWidth="1.5" />
      <path d="M-12-66Q0-71 12-66l5 9-3 23h-28l-3-23Z" fill={kit.fill} stroke="#29493d" strokeWidth="1.5" />
      <path d="M-11-53H11M-12-37H12" stroke={kit.outline} strokeWidth="3" opacity=".9" />
      <path d="M-6-66Q0-60 6-66" fill="none" stroke={kit.outline} strokeWidth="3" />
      <path d="M7-61l3 1v3l-3 2-3-2v-3Z" fill={kit.outline} />
      <path d="M-4-69h8v7h-8Z" fill={portrait.skin} />
      <g transform="translate(-25.6 -101) scale(.4)" dangerouslySetInnerHTML={{ __html: portrait.face }} />
    </g>
  </g>;
};

const WalkoutArtwork: React.FC<{ home: Club; away: Club; team: Club; kit: WalkoutKit; lineup: readonly LineupEntry[]; frame: ReturnType<typeof walkoutFrame>; cameraEnabled: boolean }> = ({ home, away, team, kit, lineup, frame, cameraEnabled }) => {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const sky = `walkout-sky-${id}`, tunnel = `walkout-tunnel-${id}`, tunnelClip = `walkout-gate-${id}`;
  const viewBox = cameraEnabled
    ? `${frame.cameraX.toFixed(2)} ${frame.cameraY.toFixed(2)} ${frame.viewWidth.toFixed(2)} ${frame.viewHeight.toFixed(2)}`
    : '0 0 640 420';
  return <div className="match-walkout__stage" data-testid="walkout-scene" data-time={Math.round(frame.time)}>
    <svg viewBox={viewBox} data-testid="walkout-camera" preserveAspectRatio="xMidYMid meet" role="img"
      aria-label={`${team.name} oyuncularının ${home.stadium} tünelinden sahaya çıkışının çizimi`}>
      <defs>
        <linearGradient id={sky} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#a3c8c4" /><stop offset="1" stopColor="#e3e1c7" /></linearGradient>
        <linearGradient id={tunnel} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#1a3c34" /><stop offset="1" stopColor="#0c211e" /></linearGradient>
        <clipPath id={tunnelClip}><path d="M251 260v-69q0-52 69-52t69 52v69Z" /></clipPath>
      </defs>
      <rect width="640" height="420" fill={`url(#${sky})`} />
      <circle cx="515" cy="39" r="20" fill="#f6e8bc" opacity=".7" />
      <path d="M0 74Q320-8 640 74v13Q320 25 0 87Z" fill="#365c52" stroke="#27493f" strokeWidth="4" />
      <path d="M0 90Q320 28 640 90v116H0Z" fill="#678b7d" />
      <path d="M0 94Q320 39 640 94M0 119Q320 67 640 119M0 151Q320 113 640 151M0 181Q320 159 640 181" fill="none" stroke="#bfd1bb" strokeWidth="5" opacity=".72" />
      <path d="M0 93Q320 40 640 93" fill="none" stroke={home.color1} strokeWidth="10" opacity=".8" />
      {[42, 166, 474, 598].map((x, index) => <g key={x} transform={`translate(${x} 58)`}>
        <path d="M0 22V-8M-16-8H16" stroke="#4b6c61" strokeWidth="4" />
        <rect x="-17" y="-14" width="34" height="10" rx="2" fill="#f3ead0" stroke="#557569" strokeWidth="2" />
        <path d={`M-11-4L${index < 2 ? 42 : -42} 132H${index < 2 ? 88 : -88}L11-4Z`} fill="#f5efce" opacity=".07" />
      </g>)}
      {Array.from({ length: 52 }, (_, index) => {
        const x = 12 + (index % 26) * 24.8, y = 107 + Math.floor(index / 26) * 28;
        const wave = Math.sin(frame.time / 480 + index * .72) * 8;
        const shirt = index % 3 === 0 ? home.color2 : index % 3 === 1 ? home.color1 : '#d3d9c1';
        return <g key={index} data-testid="walkout-fan" data-wave={wave.toFixed(1)} transform={`translate(${x.toFixed(1)} ${y})`}>
          <circle cy="-4" r="3.7" fill={index % 3 === 0 ? '#c58c69' : '#e2b08a'} />
          <path d="M-6 0Q0-3 6 0l2 9H-8Z" fill={shirt} />
          {index % 7 === 0 && <g transform={`rotate(${wave.toFixed(1)} 0 0)`}><path d="M-5 1l-5-7M5 1l5-7" stroke={shirt} strokeWidth="3" strokeLinecap="round" /><path d="M-10-7H10" stroke={home.color2} strokeWidth="2.8" /></g>}
        </g>;
      })}
      {[54, 182, 458, 586].map((x, index) => {
        const wave = Math.sin(frame.time / 700 + index) * 4;
        const color = index < 2 ? home.color1 : away.color1;
        const trim = index < 2 ? home.color2 : away.color2;
        return <g key={x} transform={`translate(${x} 84)`}>
          <path d="M0 20V-25" stroke="#e6e8d3" strokeWidth="2" />
          <path d={`M0-25q14 ${(-5 + wave).toFixed(1)} 28 0v15q-14 ${(5 - wave).toFixed(1)} -28 0Z`} fill={color} stroke="#35594d" strokeWidth="1" />
          <path d="M3-17h20" stroke={trim} strokeWidth="3" opacity=".85" />
        </g>;
      })}
      <path d="M0 191Q320 172 640 191v74H0Z" fill="#537b69" stroke="#355b4b" strokeWidth="3" />
      <path d="M0 210Q320 190 640 210M0 229Q320 209 640 229" fill="none" stroke="#a7bea6" strokeWidth="4" />
      <rect y="258" width="640" height="162" fill="#5d9c67" />
      <path d="M0 278H640v28H0ZM0 338H640v34H0Z" fill="#6eab75" opacity=".65" />
      <path d="M0 363H640M320 277V420" fill="none" stroke="#e4eed4" strokeWidth="2" opacity=".85" />
      <ellipse cx="320" cy="360" rx="83" ry="24" fill="none" stroke="#e4eed4" strokeWidth="2" opacity=".75" />
      <path d="M244 265v-76q0-64 76-64t76 64v76Z" fill="#b6ccba" stroke="#36594d" strokeWidth="4" />
      <path d="M251 260v-69q0-52 69-52t69 52v69Z" fill={`url(#${tunnel})`} />
      <g data-testid="walkout-gate" data-open={frame.gate.toFixed(3)} clipPath={`url(#${tunnelClip})`}>
        <g transform={`translate(${(-frame.gate * 70).toFixed(2)} 0)`}><rect x="251" y="140" width="69" height="121" fill="#6c9583" /><path d="M260 153h50v99h-50ZM285 153v99" fill="none" stroke="#b9d0ba" strokeWidth="3" /></g>
        <g transform={`translate(${(frame.gate * 70).toFixed(2)} 0)`}><rect x="320" y="140" width="69" height="121" fill="#6c9583" /><path d="M330 153h50v99h-50ZM355 153v99" fill="none" stroke="#b9d0ba" strokeWidth="3" /></g>
      </g>
      <path d="M245 262v-73q0-63 75-63t75 63v73" fill="none" stroke="#e1e8d5" strokeWidth="5" />
      <rect x="267" y="119" width="106" height="22" rx="5" fill="#274b3e" stroke="#dce7ce" strokeWidth="2" />
      <text x="320" y="133" textAnchor="middle" fill="#fbf1d9" fontSize="8" fontWeight="800" letterSpacing="1.2">OYUNCU TÜNELİ</text>
      <path d="M260 260H380l87 160H173Z" fill="#bcd5b4" opacity=".35" />
      <path d="M268 260L191 420M372 260L449 420" fill="none" stroke="#f3ead2" strokeWidth="2" opacity=".7" />
      <g transform="translate(38 292)" aria-hidden="true">
        <ellipse cx="14" cy="57" rx="22" ry="4" fill="#264b36" opacity=".25" />
        <path d="M5 32l-2 22M22 32l4 22" stroke="#314b43" strokeWidth="6" strokeLinecap="round" />
        <path d="M1 11q12-7 24 0l3 23H-2Z" fill="#d3ab70" stroke="#3b594c" strokeWidth="2" />
        <circle cx="13" cy="3" r="8" fill="#d29c78" /><path d="M5 0q8-10 16 0Z" fill="#4b3b30" />
        <path d="M4 14l-8 9M23 14l-9 9" stroke="#d3ab70" strokeWidth="6" strokeLinecap="round" />
        <rect x="-7" y="17" width="20" height="11" rx="2" fill="#273e38" /><circle cx="13" cy="22" r="4" fill="#93b5a4" stroke="#273e38" strokeWidth="2" />
      </g>
      {frame.players.map((player) => <WalkoutPlayer key={lineup[player.index].player.id} entry={lineup[player.index]} kit={kit} frame={player} />)}
    </svg>
    <div className="match-walkout__stage-label"><span>HM26 · SAHAYA ÇIKIŞ</span><strong>{home.stadium}</strong></div>
    <div className="match-walkout__crest"><Crest club={team} size={38} variant="full" /></div>
    <div className="match-walkout__stage-footer"><span>{team.short} · SEÇİLİ KADRO</span><span>{frame.entered}/{lineup.length}</span></div>
  </div>;
};

export const MatchWalkout: React.FC<{
  home: Club;
  away: Club;
  team: Club;
  formation: Formation;
  lineup: readonly LineupEntry[];
  initialAction: ActionOrigin | null;
  soundOn: boolean;
  systemMuted: boolean;
  onToggleSound: () => void;
  onBack: React.MouseEventHandler<HTMLButtonElement>;
  onStart: () => void;
}> = ({ home, away, team, formation, lineup, initialAction, soundOn, systemMuted, onToggleSound, onBack, onStart }) => {
  const { enabled: cameraEnabled, reduced } = useCinematicCamera();
  const duration = walkoutDuration(lineup.length);
  const initial = reduced ? duration : 0;
  const elapsedRef = useRef(initial);
  const [elapsed, setElapsed] = useState(initial);
  const [playing, setPlaying] = useState(!reduced && lineup.length > 0);
  const [playbackId, setPlaybackId] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const setTime = (value: number) => { elapsedRef.current = value; setElapsed(value); };

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (reduced) { elapsedRef.current = duration; setElapsed(duration); setPlaying(false); }
  }, [reduced, duration]);
  useEffect(() => {
    if (!playing || reduced || typeof window.requestAnimationFrame !== 'function') return;
    const start = window.performance.now() - elapsedRef.current;
    let request = 0, lastRender = 0;
    const tick = (now: number) => {
      const next = Math.min(duration, Math.max(0, now - start));
      if (next === duration || now - lastRender >= 1000 / 30) {
        elapsedRef.current = next;
        setElapsed(next);
        lastRender = now;
      }
      if (next < duration) request = window.requestAnimationFrame(tick);
      else setPlaying(false);
    };
    request = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(request);
  }, [playing, reduced, duration, playbackId]);
  useEffect(() => {
    const onHidden = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);

  const frame = walkoutFrame(elapsed, lineup.length);
  // Use the same contrast/alternate-kit decision as the actual live pitch.
  const colors = pitchTeamColors(home, away);
  const isAway = team.id === away.id;
  const kit = isAway ? colors.away : colors.home;
  const alternateKit = isAway && colors.alternateAway;
  const percentage = Math.round(frame.progress * 100);
  const subtitle = <div className="match-broadcast__note" aria-live="polite">
    <span>SAHAYA ÇIKIŞ · {team.short}</span>
    <p>{frame.phase} · {team.name} · {home.stadium}</p>
  </div>;
  const footer = <CinematicActionGuard previousAction={initialAction} className="match-broadcast__actions">
    <Btn variant="secondary" testId="walkout-back" onClick={onBack}>← Kadroya Dön</Btn>
    <Btn variant="amber" testId="walkout-start" onClick={onStart}>Maça Başla →</Btn>
  </CinematicActionGuard>;
  const scene = <WalkoutArtwork home={home} away={away} team={team} kit={kit} lineup={lineup} frame={frame} cameraEnabled={cameraEnabled && !reduced} />;

  return <CinematicLayout testId="match-broadcast-intro" stage="walkout" className="match-broadcast match-walkout-layout" scene={scene} subtitle={subtitle} footer={footer}>
    <div className="match-walkout" data-testid="match-walkout" data-motion={reduced ? 'reduced' : playing ? 'playing' : 'paused'} data-phase={frame.phase} data-camera={cameraEnabled && !reduced ? 'auto' : 'fixed'} data-kit={alternateKit ? 'alternate' : 'primary'}>
      <div className="match-broadcast__heading"><div>
        <span>MAÇ GÜNÜ / 2D SEREMONİ</span><h3 ref={heading} tabIndex={-1}>Takım sahaya çıkıyor</h3>
      </div><button type="button" className="match-broadcast__sound" disabled={systemMuted} aria-pressed={soundOn && !systemMuted} onClick={onToggleSound}>
        {systemMuted ? 'Ses ayarlardan kapalı' : soundOn ? '🔊 Tribünü sustur' : '🔇 Tribünü aç'}
      </button></div>
      <p className="match-walkout__lead"><strong>{team.name}</strong> · {formation} · {lineup.length} seçili oyuncu{alternateKit ? ' · Alternatif forma' : ''}</p>
      <ol className="match-walkout__chapters" aria-label="Sahaya çıkış aşamaları">
        {['TÜNEL', 'ÇIKIŞ', 'SAHADA'].map((label, index) => <li key={label} className={index === frame.chapter ? 'is-current' : index < frame.chapter ? 'is-complete' : ''} aria-current={index === frame.chapter ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}
      </ol>
      <label className="match-walkout__scrub"><span>Sahne zamanı</span><input type="range" min="0" max="1000" value={Math.round(frame.progress * 1000)}
        data-testid="walkout-time" aria-label="Sahaya çıkış sahnesi zamanı" aria-valuetext={`${percentage}%, ${frame.phase}`}
        onChange={(event) => { setPlaying(false); setTime(Number(event.currentTarget.value) / 1000 * duration); }} /><small>{percentage}%</small></label>
      <div className="match-walkout__controls">
        <button type="button" data-testid="walkout-play" disabled={reduced || elapsed >= duration || !lineup.length} onClick={() => setPlaying((value) => !value)}>{playing ? 'Durdur' : 'Devam Et'}</button>
        <button type="button" data-testid="walkout-replay" disabled={reduced || !lineup.length} onClick={() => { setTime(0); setPlaybackId((value) => value + 1); setPlaying(true); }}>Yeniden Oynat</button>
        <button type="button" data-testid="walkout-end" onClick={() => { setPlaying(false); setTime(duration); }}>Son Kare</button>
      </div>
      <details className="match-walkout__roster" data-testid="walkout-roster"><summary>Çıkıştaki oyuncular · {lineup.length}</summary>
        {lineup.length ? <ol>{lineup.map(({ player, slotGroup }) => <li key={player.id}><span>Maç görevi: {positionLabel(slotGroup)}</span> · {player.kitNumber ? `#${player.kitNumber} · ` : ''}{player.name}<small>Doğal mevki: {positionLabel(player.group)}</small></li>)}</ol> : <p>Gösterilecek uygun oyuncu bulunmuyor.</p>}
      </details>
      <p className="match-walkout__note">{reduced ? 'Azaltılmış hareket açık; sürgüyle sabit kareleri inceleyebilirsin. ' : ''}Bu sahne yalnızca görseldir; maçı istediğin an sen başlatırsın.</p>
    </div>
  </CinematicLayout>;
};
