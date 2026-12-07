import React, { useEffect, useRef, useState } from 'react';
import type { Club, DemoFixture, Formation } from '../../types';
import type { LineupSlot } from '../../engine/profiles';
import { audio } from '../../audio/engine';
import { Crest } from '../assets/Crest';
import { SceneBackdrop } from '../cinematic/SceneBackdrop';
import { actionOrigin, CinematicActionGuard, CinematicLayout, resetCinematicScroll, type ActionOrigin } from '../cinematic/Cinematic';
import { Btn } from '../ui/kit';
import { positionLabel } from '../../data/positionLabels';
import { MatchWalkout } from './MatchWalkout';
import './matchBroadcastIntro.css';

type LineupEntry = Pick<LineupSlot, 'player' | 'slotGroup'>;

/** A view of the upcoming fixture, not a match session or another saved state. */
export const MatchBroadcastIntro: React.FC<{
  home: Club;
  away: Club;
  team: Club;
  fixture: DemoFixture;
  date: string;
  competition: string;
  formation: Formation;
  planName: string;
  lineup: readonly LineupEntry[];
  initialAction?: ActionOrigin | null;
  onStart: () => void;
}> = ({ home, away, team, fixture, date, competition, formation, planName, lineup, initialAction = null, onStart }) => {
  const [chapter, setChapter] = useState<'fixture' | 'lineup' | 'walkout'>('fixture');
  const layoutRef = useRef<HTMLDivElement>(null);
  const returnToWalkoutButton = useRef(false);
  const [previousAction, setPreviousAction] = useState<ActionOrigin | null>(initialAction);
  const [soundOn, setSoundOn] = useState(true);
  const prefs = audio.getPrefs();
  const systemMuted = !(prefs.master > 0 && prefs.crowd > 0);
  const derby = home.derby === away.id || home.rivalIds?.includes(away.id) || away.rivalIds?.includes(home.id);

  useEffect(() => {
    resetCinematicScroll(layoutRef.current);
    if (chapter === 'lineup' && returnToWalkoutButton.current) {
      layoutRef.current?.querySelector<HTMLButtonElement>('[data-testid="broadcast-open-walkout"]')?.focus();
      returnToWalkoutButton.current = false;
    }
  }, [chapter]);
  // The opener unlocks AudioContext from a user gesture. The scene owns only
  // its crowd loop, which is stopped on close, skip, background or unmount.
  useEffect(() => {
    if (!soundOn || systemMuted) return;
    audio.startCrowd(derby);
    return () => audio.stopCrowd();
  }, [soundOn, systemMuted, derby]);
  useEffect(() => {
    const onHidden = () => { if (document.hidden) setSoundOn(false); };
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);
  const toggleSound = () => { if (!soundOn) audio.unlock(); setSoundOn((value) => !value); };

  if (chapter === 'walkout') return <MatchWalkout home={home} away={away} team={team} formation={formation} lineup={lineup}
    initialAction={previousAction} soundOn={soundOn} systemMuted={systemMuted} onToggleSound={toggleSound}
    onBack={(event) => { setPreviousAction(actionOrigin(event)); returnToWalkoutButton.current = true; setChapter('lineup'); }} onStart={onStart} />;

  const scene = <div className="match-broadcast__scene" aria-label={`${home.name} – ${away.name}, ${home.stadium}`}>
    <div className="match-broadcast__scenery"><SceneBackdrop atmosphere="stadium" primary={home.color1} trim={home.color2} /></div>
    <div className="match-broadcast__shade" aria-hidden="true" />
    <div className="match-broadcast__topline"><span>HM<b>26</b> <i /> MAÇ ÖNÜ</span><span>{competition}</span></div>
    <div className="match-broadcast__teams">
      <div><Crest club={home} size={76} variant="full" /><strong>{home.name}</strong><small>EV SAHİBİ</small></div>
      <div className="match-broadcast__versus"><span>KARŞILAŞMA</span><b>VS</b></div>
      <div><Crest club={away} size={76} variant="full" /><strong>{away.name}</strong><small>DEPLASMAN</small></div>
    </div>
    <div className="match-broadcast__venue"><span>STADYUM</span><strong>{home.stadium}</strong></div>
  </div>;
  const subtitle = <div className="match-broadcast__note" aria-live="polite">
    <span>YAYIN NOTU · {chapter === 'fixture' ? '01 / 02' : '02 / 02'}</span>
    <p>{chapter === 'fixture'
      ? `${home.name} ile ${away.name} karşılaşıyor. Maçın adresi: ${home.stadium}.`
      : `${team.name} · Seçilen ${formation} düzeni ve ${lineup.length} oyuncu.`}</p>
  </div>;
  const footer = <CinematicActionGuard previousAction={previousAction} className="match-broadcast__actions">
    {chapter === 'fixture' ? <>
      <Btn variant="secondary" testId="broadcast-skip" onClick={onStart}>Açılışı Atla</Btn>
      <Btn variant="amber" testId="broadcast-lineup-open" onClick={(event) => { setPreviousAction(actionOrigin(event)); setChapter('lineup'); }}>İlk 11’i Göster →</Btn>
    </> : <>
      <Btn variant="secondary" testId="broadcast-back" onClick={(event) => { setPreviousAction(actionOrigin(event)); setChapter('fixture'); }}>← Yayına Dön</Btn>
      <Btn variant="amber" testId="broadcast-start" onClick={onStart}>Maça Başla →</Btn>
    </>}
  </CinematicActionGuard>;

  return <CinematicLayout ref={layoutRef} testId="match-broadcast-intro" stage={chapter} className="match-broadcast" scene={scene} subtitle={subtitle} footer={footer}>
    <div className="match-broadcast__panel">
      <div className="match-broadcast__heading"><div>
        <span>HM26 / {chapter === 'fixture' ? 'YAYIN AÇILIŞI' : 'SEÇİLEN KADRO'}</span>
        <h3>{chapter === 'fixture' ? 'Maça doğru' : 'Sahaya çıkacaklar'}</h3>
      </div><button type="button" className="match-broadcast__sound" disabled={systemMuted} aria-pressed={soundOn && !systemMuted}
        onClick={toggleSound}>
        {systemMuted ? 'Ses ayarlardan kapalı' : soundOn ? '🔊 Tribünü sustur' : '🔇 Tribünü aç'}
      </button></div>
      {chapter === 'fixture' ? <>
        <p className="match-broadcast__lead">{home.name} ve {away.name}, {competition.toLocaleLowerCase('tr-TR')} karşılaşması için {home.stadium} sahasında buluşuyor.</p>
        <dl className="match-broadcast__details">
          <div><dt>TARİH</dt><dd>{date}</dd></div>
          <div><dt>KARŞILAŞMA</dt><dd>{competition}</dd></div>
          <div><dt>STAT</dt><dd>{home.stadium}</dd></div>
          <div><dt>SEÇİLEN PLAN</dt><dd>{planName} · {formation}</dd></div>
        </dl>
        <p className="match-broadcast__hint">Sıradaki karede {team.name} için seçili kadroyu görebilirsin. Açılışı atlamak da doğrudan maçı başlatır.</p>
      </> : <>
        <p className="match-broadcast__lead"><strong>{team.name}</strong> · {formation} · {lineup.length}/11 oyuncu</p>
        <div className="match-broadcast__walkout-card">
          <span>2D SEREMONİ / TÜNELDEN SAHAYA</span>
          <p>{lineup.length ? 'Seçili oyuncularını tünelden çıkarken ve sahada dizilirken izle.' : 'Uygun oyuncu olmadığında sahaya çıkış gösterilemez.'}</p>
          <CinematicActionGuard previousAction={previousAction}><Btn variant="secondary" testId="broadcast-open-walkout" disabled={!lineup.length}
            onClick={(event) => { setPreviousAction(actionOrigin(event)); setChapter('walkout'); }}>▶ Sahaya Çıkışı İzle</Btn></CinematicActionGuard>
        </div>
        {lineup.length ? <ol className="match-broadcast__lineup" data-testid="broadcast-lineup" aria-label={`${team.name} seçili ilk 11`}>
          {lineup.map(({ player, slotGroup }) => <li key={player.id} data-testid="broadcast-player" data-player-id={player.id} data-slot-group={slotGroup}>
            <span>{positionLabel(slotGroup)}</span><div className="min-w-0"><strong>{player.kitNumber ? `#${player.kitNumber} · ` : ''}{player.name}</strong><small>Doğal mevki: {positionLabel(player.group)}</small></div>
          </li>)}
        </ol> : <p className="match-broadcast__hint">Kullanılabilir kadroda gösterilecek oyuncu bulunmuyor.</p>}
        {lineup.length > 0 && lineup.length < 11 && <p className="match-broadcast__hint">Kullanılabilir kadrodan {lineup.length} oyuncu seçilebildi.</p>}
        <p className="match-broadcast__hint">Bu açılış yalnızca sunumdur; maçı sen başlatırsın.</p>
      </>}
    </div>
    <span className="sr-only">Fikstür günü {fixture.day}</span>
  </CinematicLayout>;
};
