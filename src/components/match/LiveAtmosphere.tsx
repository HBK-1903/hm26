import React from 'react';
import type { Club, ManagerFace, Player } from '../../types';
import type { LiveReaction } from '../../engine/liveReaction';
import type { MatchMoment, stadiumIdentity } from '../../engine/liveMoments';
import { isRedCard, isYellowCard } from '../../engine/matchPresentation';
import { avatarParts, BASE_PALETTES, playerFaceFromSeed, playerFaceSeed, presetFace, type FaceLike, type KitPalettes } from '../assets/kit';
import { Crest } from '../assets/Crest';
import './liveAtmosphere.css';

const Person: React.FC<{ face: FaceLike; palette?: KitPalettes; name: string; roleLabel: string; index: number; manager?: boolean; suspended?: boolean }> = ({ face, palette, name, roleLabel, index, manager, suspended }) => {
  const layers = avatarParts(face, palette ?? BASE_PALETTES);
  const shortName = name.trim().split(/\s+/).slice(-1)[0] || roleLabel;
  return <div className={`live-atmosphere__person${manager ? ' live-atmosphere__person--manager' : ''}${suspended ? ' live-atmosphere__person--stands' : ''}`}
    style={{ '--person-index': index } as React.CSSProperties} role="img" aria-label={`${roleLabel}: ${name}`}>
    <svg viewBox="0 0 128 132" aria-hidden="true" focusable="false">
      <g className="live-atmosphere__arm live-atmosphere__arm--left"><path d="M37 98 Q24 98 18 77" fill="none" stroke={manager ? '#25394a' : 'var(--crowd-club)'} strokeWidth="11" strokeLinecap="round" /><circle cx="18" cy="77" r="5" fill="#d79a73" /></g>
      <g className="live-atmosphere__arm live-atmosphere__arm--right"><path d="M91 98 Q104 98 110 77" fill="none" stroke={manager ? '#25394a' : 'var(--crowd-club)'} strokeWidth="11" strokeLinecap="round" /><circle cx="110" cy="77" r="5" fill="#d79a73" /></g>
      <g dangerouslySetInnerHTML={{ __html: layers.neck + layers.outfit }} />
      <g className="live-atmosphere__head" dangerouslySetInnerHTML={{ __html: layers.hairBack + layers.head + layers.beard + layers.eyes + layers.features + layers.mouth + layers.hair + layers.glasses }} />
    </svg>
    <span aria-hidden="true">{manager ? roleLabel : shortName}</span>
  </div>;
};

export const LiveAtmosphere: React.FC<{
  club: Club;
  manager: { name: string; portrait: number; face?: ManagerFace | null };
  bench: Player[];
  managerSuspended: boolean;
  reaction: LiveReaction | null;
  recentReactions?: readonly LiveReaction[];
  reactionSequence: number;
  paused: boolean;
  done: boolean;
  reducedMotion: boolean;
  stadium?: ReturnType<typeof stadiumIdentity>;
  finalResult?: Extract<MatchMoment, { kind: 'fulltime' }> | null;
}> = ({ club, manager, bench, managerSuspended, reaction, recentReactions = [], reactionSequence, paused, done, reducedMotion, stadium, finalResult }) => {
  const visibleBench = bench.slice(0, 3);
  const style = { '--crowd-club': club.color1, '--crowd-trim': club.color2 } as React.CSSProperties;
  const frozen = paused || done;
  // The final result determines the pose, but the last revealed reaction stays
  // readable: a card or save immediately before the whistle must not vanish.
  const activeReaction = reaction;
  const mood = finalResult ? finalResult.outcome === 'win' ? 'celebrate' : finalResult.outcome === 'loss' ? 'concern' : 'neutral' : activeReaction?.mood ?? 'idle';
  const eventKind = finalResult ? 'fulltime' : activeReaction?.event.kind ?? 'idle';
  const finalLabel = finalResult ? finalResult.outcome === 'win' ? 'GALİBİYET' : finalResult.outcome === 'loss' ? 'MAĞLUBİYET' : 'BERABERLİK' : '';
  const cardTone = activeReaction && isRedCard(activeReaction.event) ? 'red' : activeReaction && isYellowCard(activeReaction.event) ? 'yellow' : 'unknown';
  const teamPalette: KitPalettes = { ...BASE_PALETTES, suit: [club.color1], accent: [club.color2] };
  return <div className="live-atmosphere-wrap" data-testid="live-atmosphere" data-reaction={activeReaction?.event.kind ?? (finalResult ? 'fulltime' : 'idle')} data-reaction-sequence={reactionSequence}
    data-reaction-side={activeReaction?.eventSide ?? 'unknown'} data-mood={mood} data-outcome={finalResult?.outcome}
    data-motion={reducedMotion ? 'reduced' : frozen ? 'paused' : 'full'}>
    <div key={reactionSequence} className={`live-atmosphere live-atmosphere--${mood} live-atmosphere--event-${eventKind}${frozen ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`} style={style}>
      <div className="live-atmosphere__light" aria-hidden="true" />
      {activeReaction && (eventKind === 'goal' || eventKind === 'save' || eventKind === 'card') && <div
        className={`live-atmosphere__mark live-atmosphere__mark--${eventKind}${eventKind === 'card' ? ` live-atmosphere__mark--${cardTone}` : ''}`}
        data-testid="live-reaction-mark" data-kind={eventKind} data-card-tone={eventKind === 'card' ? cardTone : undefined} aria-hidden="true">
        {eventKind === 'goal' ? <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6" fill="currentColor" /></svg>
          : eventKind === 'save' ? <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="currentColor" /></svg>
            : <svg viewBox="0 0 16 16" width="12" height="14" aria-hidden="true" focusable="false"><rect x="2.5" y="1.5" width="11" height="13" rx="1.5" fill="currentColor" /></svg>}
      </div>}
      <div className="live-atmosphere__heading"><div><span>CANLI YAYIN</span><strong>KULÜBE & TRİBÜN</strong></div><Crest club={club} size={29} /></div>
      <div className="live-atmosphere__crowd" aria-hidden="true">{Array.from({ length: 20 }, (_, index) => <i key={index} style={{ '--fan-index': index } as React.CSSProperties}><b /></i>)}</div>
      <div className="live-atmosphere__flags" aria-hidden="true"><i /><i /><i /></div>
      {!finalResult && activeReaction?.event.kind === 'goal' && mood === 'celebrate' && <div className="live-atmosphere__goal-ribbons" data-testid="live-goal-celebration" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index} style={{ '--ribbon-index': index } as React.CSSProperties} />)}</div>}
      {stadium?.derby && <div className="live-atmosphere__derby" data-testid="atmosphere-derby" aria-hidden="true">DERBİ · {club.short}</div>}
      <div className="live-atmosphere__banner" aria-hidden="true"><span>{club.short}</span><i /> TARAFTAR BÖLÜMÜ</div>
      <Person face={manager.face ?? presetFace(manager.portrait)} name={manager.name || 'Menajer'} roleLabel={managerSuspended ? 'MENAJER · TRİBÜNDE' : 'MENAJER'} index={0} manager suspended={managerSuspended} />
      {visibleBench.map((player, index) => <Person key={player.id} face={playerFaceFromSeed(playerFaceSeed(player.id))} palette={teamPalette} name={player.name} roleLabel="YEDEK" index={index + 1} />)}
      {bench.length === 0 && <span className="live-atmosphere__no-bench">Kayıtlı yedek yok</span>}
      <div className="live-atmosphere__bottom"><b>{finalResult ? `SON DÜDÜK · ${finalLabel}` : activeReaction ? activeReaction.title : 'MAÇ TAKİP EDİLİYOR'}</b><span>{finalResult ? `${finalResult.score.home} – ${finalResult.score.away}` : activeReaction ? `${activeReaction.event.minute}′` : 'CANLI'}</span></div>
    </div>
    {stadium && <div className="live-atmosphere__venue" data-testid="atmosphere-venue"><b>{stadium.stadium}</b><span>{stadium.capacity.toLocaleString('tr-TR')} koltuk · Sv {stadium.level} · {stadium.weatherLabel}{stadium.derby ? ` · ${stadium.derbyName}` : ''}</span><small>Tribün çizimi temsildir; seyirci sayısı değildir.</small></div>}
    <div className="live-atmosphere__event" aria-live="polite" aria-atomic="true">
      {finalResult ? <><b>SON DÜDÜK · {finalLabel} · {finalResult.score.home} – {finalResult.score.away}</b>
        <span>{activeReaction ? `${activeReaction.event.minute}′ · ${activeReaction.title}: ${activeReaction.event.text}` : 'Sonuca uygun kulübe ve tribün canlandırması.'}</span></>
        : activeReaction ? <><b>{activeReaction.event.minute}′ · {activeReaction.title}</b><span>{activeReaction.event.text}</span></> : <><b>Kenarda gözler sahada</b><span>Gerçek gol, kurtarış ve kartlarda kulübe ile tribün tepki verir.</span></>}
    </div>
    {visibleBench.length > 0 && <div className="live-atmosphere__bench-list" role="group" aria-label="Sahnede görünen yedekler">
      <b>SAHNEDEKİ YEDEKLER</b><span>{visibleBench.map((player) => player.name).join(' · ')}</span>
    </div>}
    <details className="live-atmosphere__history" data-testid="live-reaction-history">
      <summary><span>Son tepkiler</span><b>{recentReactions.length} olay</b></summary>
      {recentReactions.length ? <ol>{recentReactions.map((cue, index) => <li key={index}>
        <b>{cue.event.minute}′ · {cue.title}</b><span>{cue.event.text}</span>
      </li>)}</ol> : <p>Henüz gol, kurtarış veya kart yok.</p>}
    </details>
    <p className="live-atmosphere__note">{managerSuspended ? 'Cezalı menajer maçı tribünden takip ediyor. ' : ''}{frozen ? 'Maç durduğu için sahne de durur. ' : ''}Tepkiler yalnızca görseldir; skoru etkilemez.</p>
  </div>;
};
