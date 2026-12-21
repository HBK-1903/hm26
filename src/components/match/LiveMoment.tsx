import React, { useId, useMemo } from 'react';
import type { Club } from '../../types';
import type { MatchMoment } from '../../engine/liveMoments';
import { avatarParts, extendPalettes, playerFaceFromSeed, playerFaceSeed } from '../assets/kit';
import { pitchTeamColors } from '../assets/pitchPresentation';
import './liveMoment.css';

type ActorRef = { id: string; name: string } | null;
type Kit = { fill: string; outline: string };

/** The face is the game's deterministic player avatar; an unknown actor is a
 * neutral silhouette, never a stand-in for an identifiable player. */
const MomentPlayer: React.FC<{ actor: ActorRef; x: number; kit: Kit; pose: 'goal' | 'save' | 'sub'; label: string }> = ({ actor, x, kit, pose, label }) => {
  const portrait = useMemo(() => {
    if (!actor) return null;
    const face = playerFaceFromSeed(playerFaceSeed(actor.id)), layers = avatarParts(face);
    return { skin: extendPalettes().skin[face.skin], face: layers.hairBack + layers.head + layers.beard + layers.eyes + layers.features + layers.mouth + layers.hair };
  }, [actor?.id]);
  const skin = portrait?.skin ?? '#b0b9a8';
  const arms = pose === 'goal' ? 'M-20-62L-38-84M20-62L38-84' : pose === 'save' ? 'M-20-60L-41-75M20-60L42-72' : 'M-20-60L-29-37M20-60L30-38';
  return <g className={`live-moment__player live-moment__player--${pose}`} transform={`translate(${x} 180)`}
    data-testid="moment-player" data-player-id={actor?.id} data-role={label} data-kit-color={kit.fill} data-kit-trim={kit.outline}>
    <title>{actor ? `${label}: ${actor.name}` : `${label}: kimlik gösterilmiyor`}</title>
    <ellipse rx="35" ry="5" fill="#0a2119" opacity=".28" />
    <path d="M-11-28l-5 24M11-28l5 24" stroke="#e5e9d9" strokeWidth="10" strokeLinecap="round" />
    <path d="M-17-5h-8M17-5h8" stroke="#1d3a31" strokeWidth="5" strokeLinecap="round" />
    <path d={arms} fill="none" stroke={kit.fill} strokeWidth="12" strokeLinecap="round" />
    {pose === 'goal' ? <><circle cx="-38" cy="-84" r="5.5" fill={skin} /><circle cx="38" cy="-84" r="5.5" fill={skin} /></>
      : pose === 'save' ? <><circle cx="-41" cy="-75" r="7" fill="#e5eadc" stroke="#6e8b7b" strokeWidth="2" /><circle cx="42" cy="-72" r="7" fill="#e5eadc" stroke="#6e8b7b" strokeWidth="2" /></>
        : <><circle cx="-29" cy="-37" r="5" fill={skin} /><circle cx="30" cy="-38" r="5" fill={skin} /></>}
    <path d="M-18-32H18l2 14H2l-2-4-2 4h-18Z" fill={kit.fill} stroke="#284b3c" strokeWidth="2" />
    <path d="M-17-76Q0-84 17-76l8 15-5 30h-40l-5-30Z" fill={kit.fill} stroke="#284b3c" strokeWidth="2" />
    <path d="M-17-51H17M-18-34H18M-7-76Q0-69 7-76" fill="none" stroke={kit.outline} strokeWidth="4" />
    <path d="M-5-81h10v10H-5Z" fill={skin} />
    {portrait ? <g transform="translate(-32 -119) scale(.5)" dangerouslySetInnerHTML={{ __html: portrait.face }} />
      : <><circle cx="0" cy="-93" r="14" fill="#a5b6aa" /><path d="M-14-96q14-18 28 0" fill="#567266" /></>}
  </g>;
};

const Crowd: React.FC<{ color: string; trim: string }> = ({ color, trim }) => <g aria-hidden="true">
  {Array.from({ length: 24 }, (_, index) => <g key={index} transform={`translate(${10 + index * 15} ${57 + (index % 2) * 11})`}>
    <circle cy="-4" r="3.3" fill={index % 4 ? '#ddb18e' : '#a56f54'} />
    <path d="M-5 0q5-3 10 0l2 9H-7Z" fill={index % 3 ? color : trim} />
  </g>)}
</g>;

const FullTimeFigures: React.FC<{ outcome: 'win' | 'draw' | 'loss'; kit: Kit }> = ({ outcome, kit }) => <g data-testid="moment-bench" data-outcome={outcome}>
  {[0, 1, 2].map((index) => <g key={index} className="live-moment__bench-person" transform={`translate(${105 + index * 75} 179)`}>
    <ellipse rx="23" ry="4" fill="#142e23" opacity=".25" />
    <path d="M-7-29l-4 25M7-29l4 25" stroke="#273f37" strokeWidth="7" strokeLinecap="round" />
    <path d={outcome === 'win' ? 'M-13-53l-18-18M13-53l18-18' : outcome === 'loss' ? 'M-13-52l-5 21M13-52l5 21' : 'M-13-52l-15 6M13-52l15 6'}
      fill="none" stroke={index === 1 ? '#354b58' : kit.fill} strokeWidth="8" strokeLinecap="round" />
    <path d="M-12-61Q0-66 12-61l5 31h-34Z" fill={index === 1 ? '#354b58' : kit.fill} stroke="#29493b" strokeWidth="2" />
    <circle cx="0" cy={outcome === 'loss' ? '-68' : '-72'} r="10" fill="#d9a784" />
    <path d={outcome === 'loss' ? 'M-9-72q9-7 18 1' : 'M-9-75q9-11 18 0'} fill="#493d32" />
  </g>)}
</g>;

const RESULT_LABELS: Record<'goal' | 'save' | 'blocked' | 'off_target' | 'woodwork' | 'no_shot', string> = {
  goal: 'GOL', save: 'KURTARIŞ', blocked: 'SAVUNMADAN DÖNDÜ', off_target: 'KALEYİ BULMADI', woodwork: 'DİREK', no_shot: 'ŞUT ÇIKMADI',
};

export const LiveMoment: React.FC<{
  moment: MatchMoment;
  sceneKey: string;
  home: Club;
  away: Club;
  paused: boolean;
  reducedMotion: boolean;
  /** Critical decisions use the same optional scene inside their sheet. */
  embedded?: boolean;
  onSkip: (keyboard: boolean) => void;
  onFocusChange: (focused: boolean) => void;
}> = ({ moment, sceneKey, home, away, paused, reducedMotion, embedded = false, onSkip, onFocusChange }) => {
  // Gradyan kimlikleri örnek başına benzersiz; iki sahne aynı anda açıksa referanslar karışmaz.
  const gid = useId().replace(/:/g, '');
  const colors = pitchTeamColors(home, away);
  const side = moment.side;
  const club = side === 'home' ? home : side === 'away' ? away : null;
  const kit = side ? colors[side] : { fill: '#758e80', outline: '#e4e9dc' };
  const opponentKit = side === 'home' ? colors.away : colors.home;
  const resultLabel = moment.kind === 'fulltime' ? moment.outcome === 'win' ? 'GALİBİYET' : moment.outcome === 'loss' ? 'MAĞLUBİYET' : 'BERABERLİK' : '';
  const heading = moment.kind === 'goal' ? 'GOL' : moment.kind === 'save' ? 'KURTARIŞ' : moment.kind === 'sub' ? 'OYUNCU DEĞİŞİKLİĞİ'
    : moment.kind === 'var' ? 'VAR İNCELEMESİ' : moment.kind === 'card' ? moment.color === 'red' ? 'KIRMIZI KART' : 'SARI KART'
      : moment.kind === 'injury' ? 'SAĞLIK EKİBİ' : moment.kind === 'penalty' ? 'PENALTI'
        : moment.kind === 'setpiece' ? moment.restart === 'corner' ? 'KORNER' : 'SERBEST VURUŞ' : 'SON DÜDÜK';
  const score = 'score' in moment ? `${home.short} ${moment.score.home} – ${moment.score.away} ${away.short}` : null;
  const setPiece = moment.kind === 'penalty' || moment.kind === 'setpiece' ? moment : null;
  return <div className={`live-moment live-moment--${moment.kind}${embedded ? ' live-moment--embedded' : ''}${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}
    data-testid="live-moment" data-moment-key={sceneKey} data-kind={moment.kind} data-side={side ?? 'unknown'} data-motion={reducedMotion ? 'reduced' : paused ? 'paused' : 'full'}
    {...(moment.kind === 'fulltime' ? { 'data-outcome': moment.outcome } : {})}
    {...(moment.kind === 'var' ? { 'data-decision': moment.decision } : {})}
    {...(moment.kind === 'card' ? { 'data-card-color': moment.color } : {})}
    {...(setPiece ? { 'data-restart': setPiece.restart, 'data-phase': setPiece.phase, 'data-shot-outcome': setPiece.outcome ?? 'unrevealed' } : {})}
    role="region" aria-label={`${heading} canlandırması${moment.kind === 'fulltime' ? `, ${resultLabel}` : `, ${moment.minute}. dakika`}`}
    onFocusCapture={() => onFocusChange(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onFocusChange(false); }}>
    <svg key={sceneKey} viewBox="0 0 360 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${gid}-sky`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9e0d3" /><stop offset="1" stopColor="#86a99a" /></linearGradient>
        <linearGradient id={`${gid}-beam`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff4cf" stopOpacity=".5" /><stop offset="1" stopColor="#fff4cf" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="360" height="200" fill={`url(#${gid}-sky)`} />
      <path d="M-8 0h64L118 112H14Z" fill={`url(#${gid}-beam)`} />
      <path d="M368 0h-64L242 112h104Z" fill={`url(#${gid}-beam)`} />
      <path d="M0 29Q180-3 360 29v70H0Z" fill="#557f6f" />
      <path d="M0 36Q180 7 360 36M0 55Q180 28 360 55M0 76Q180 56 360 76" fill="none" stroke="#bbd0bc" strokeWidth="4" opacity=".65" />
      <Crowd color={club?.color1 ?? home.color1} trim={club?.color2 ?? home.color2} />
      <path d="M0 90Q180 76 360 90v22H0Z" fill="#315a49" stroke="#cbdac4" strokeWidth="2" />
      <rect y="110" width="360" height="90" fill="#6ca87a" />
      <path d="M0 149H360M0 181H360" stroke="#9bca9d" strokeWidth="11" opacity=".45" />
      <path d="M0 165H360" stroke="#e9efdf" strokeWidth="2" opacity=".8" />
      {(moment.kind === 'save' || moment.kind === 'penalty') && <g opacity=".65"><path d="M62 100V61h236v39M62 74h236M62 87h236M98 61v39M134 61v39M170 61v39M206 61v39M242 61v39M278 61v39" fill="none" stroke="#eef2df" strokeWidth="1.5" />
        {moment.kind === 'save' && <><circle cx="252" cy="102" r="11" fill="#faf8e9" stroke="#325247" strokeWidth="2" /><path d="M249 96l6 1 2 5-4 4-6-2Z" fill="#536e60" /></>}</g>}
      {moment.kind === 'sub' && <g><path d="M39 112h282" stroke="#e8efdd" strokeWidth="3" /><rect x="151" y="95" width="58" height="32" rx="4" fill="#1c352f" stroke="#d2dbcb" strokeWidth="2" /><path data-testid="moment-sub-out" d="M168 101v18M162 113l6 6 6-6" fill="none" stroke="#f59683" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><path data-testid="moment-sub-in" d="M190 119v-18M184 107l6-6 6 6" fill="none" stroke="#a6e5a3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></g>}
      {moment.kind === 'goal' && <MomentPlayer actor={moment.actor} x={180} kit={kit} pose="goal" label="Golü atan" />}
      {moment.kind === 'save' && <MomentPlayer actor={moment.actor} x={180} kit={kit} pose="save" label="Kurtaran" />}
      {moment.kind === 'sub' && <><MomentPlayer actor={moment.outgoing} x={105} kit={kit} pose="sub" label="Çıkan" /><MomentPlayer actor={moment.incoming} x={255} kit={kit} pose="sub" label="Giren" /></>}
      {moment.kind === 'fulltime' && <FullTimeFigures outcome={moment.outcome} kit={kit} />}
      {moment.kind === 'var' && <g data-testid="moment-var-monitor">
        <rect x="0" y="0" width="360" height="200" fill="#0b2028" opacity=".72" />
        <path d="M0 141h360v59H0Z" fill="#29423d" /><path d="M105 141h150l25 30H80Z" fill="#536e63" stroke="#a2b6a2" strokeWidth="2" />
        <rect x="75" y="25" width="210" height="108" rx="8" fill="#102d39" stroke="#d9e7dc" strokeWidth="4" />
        <rect x="84" y="34" width="192" height="90" rx="3" fill="#376a61" />
        <path d="M91 82h178M180 38v79M129 38v79M231 38v79" stroke="#c6ded0" strokeWidth="1.5" opacity=".55" />
        <rect x="116" y="44" width="128" height="66" rx="6" fill="#10232bd9" stroke="#e8d79d" strokeWidth="2" />
        <text x="180" y="70" textAnchor="middle" fill="#f4e4b4" fontSize="20" fontWeight="900" letterSpacing="4">VAR</text>
        <text x="180" y="96" textAnchor="middle" fill={moment.decision === 'confirmed' ? '#a9ecc9' : '#ffd3b9'} fontSize="15" fontWeight="900">{moment.decision === 'confirmed' ? 'GOL ONAYLANDI' : 'GOL İPTAL'}</text>
      </g>}
      {moment.kind === 'card' && <g data-testid="moment-referee" data-color={moment.color}>
        <path d="M73 178l5-43 18-26 35-2 18 25 5 46Z" fill="#243c43" stroke="#d7ddcd" strokeWidth="2" />
        <circle cx="113" cy="94" r="17" fill="#d6a17e" /><path d="M96 90q17-20 34 0" fill="#333835" />
        <path d="M95 119L76 86 69 51" fill="none" stroke="#243c43" strokeWidth="12" strokeLinecap="round" />
        <circle cx="69" cy="51" r="6" fill="#d6a17e" />
        <rect x="57" y="17" width="27" height="36" rx="2" fill={moment.color === 'red' ? '#e24c41' : '#f4d258'} stroke="#fff2c9" strokeWidth="2" />
        <path d="M103 121h20" stroke="#e0e8d6" strokeWidth="3" />
        <MomentPlayer actor={moment.actor} x={253} kit={kit} pose="sub" label="Kart gören" />
      </g>}
      {moment.kind === 'injury' && <g data-testid="moment-medical">
        <MomentPlayer actor={moment.actor} x={123} kit={kit} pose="sub" label="Sakatlanan" />
        <path d="M219 179l3-44q2-25 23-25t23 25l3 44Z" fill="#f0e5cf" stroke="#365a50" strokeWidth="3" />
        <circle cx="245" cy="96" r="14" fill="#c99575" /><path d="M231 92q14-17 28 0" fill="#384943" />
        <path d="M223 129l-20 20M267 129l16 18" stroke="#f0e5cf" strokeWidth="10" strokeLinecap="round" />
        <rect x="220" y="144" width="49" height="34" rx="5" fill="#a84340" stroke="#f2e9d7" strokeWidth="2" />
        <path d="M244 151v20M234 161h20" stroke="#fff8ec" strokeWidth="5" />
      </g>}
      {setPiece && <g data-testid="moment-restart-art">
        {setPiece.restart === 'corner' && <><path d="M35 137V70" stroke="#f7eed4" strokeWidth="3" /><path d="M35 70l26 8-26 10Z" fill={club?.color1 ?? '#e2c56d'} stroke="#fff0c8" strokeWidth="1.5" /><path d="M23 140q19-20 37 0" fill="none" stroke="#e7f2e1" strokeWidth="2" /></>}
        {setPiece.restart === 'free_kick' && <path d="M44 152h272M70 151q110-35 220 0" fill="none" stroke="#e5efda" strokeWidth="2" opacity=".75" />}
        <circle cx="180" cy="153" r="9" fill="#fff8e8" stroke="#29483a" strokeWidth="2" /><path d="M177 149l6 1 1 5-4 2-4-3Z" fill="#466657" />
        <MomentPlayer actor={setPiece.taker} x={102} kit={kit} pose="sub" label="Duran topu kullanan" />
        {setPiece.phase === 'resolved' && setPiece.restart === 'penalty' && setPiece.goalkeeper
          && <MomentPlayer actor={setPiece.goalkeeper} x={260} kit={opponentKit} pose={setPiece.outcome === 'save' ? 'save' : 'sub'} label="Kaleci" />}
        {setPiece.phase === 'resolved' && setPiece.restart !== 'penalty' && setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id
          && <MomentPlayer actor={setPiece.shooter} x={253} kit={kit} pose={setPiece.outcome === 'goal' ? 'goal' : 'sub'} label="Vuruşu yapan" />}
      </g>}
    </svg>
    <button type="button" className="live-moment__skip" data-testid="moment-skip" aria-label="Bu sahneyi atla" onClick={(event) => onSkip(event.detail === 0)}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
    <div className="live-moment__caption">
      <div><b>{heading}</b><span>{moment.kind === 'fulltime' ? resultLabel : `${moment.minute}′ · ${club?.short ?? 'TAKIM BİLİNMİYOR'}`}</span></div>
      {moment.kind === 'sub' ? <p><span>ÇIKAN · {moment.outgoing?.name ?? 'Oyuncu bilgisi yok'}</span><span>GİREN · {moment.incoming?.name ?? 'Oyuncu bilgisi yok'}</span></p>
        : moment.kind === 'fulltime' ? <p>{score}</p>
          : moment.kind === 'goal' || moment.kind === 'save' ? <p><span>{moment.actor?.name ?? (moment.kind === 'goal' ? 'Gol kaydedildi' : 'Kurtarış kaydedildi')}</span><span>{score}</span></p>
            : moment.kind === 'var' ? <p><span>{moment.decision === 'confirmed' ? 'Gol onaylandı' : 'Gol iptal edildi'}</span><span>{score}</span></p>
              : moment.kind === 'card' || moment.kind === 'injury' ? <p><span>{moment.actor?.name ?? 'Oyuncu bilgisi yok'}</span><span>{moment.kind === 'injury' ? 'Sağlık müdahalesi' : moment.color === 'red' ? 'Kırmızı kart' : 'Sarı kart'}</span></p>
                : setPiece && <><p><span>KULLANAN · {setPiece.taker?.name ?? 'Oyuncu bilgisi yok'}</span><span>{setPiece.outcome ? RESULT_LABELS[setPiece.outcome] : 'VURUŞ BEKLENİYOR'}</span></p>
                  {setPiece.phase === 'resolved' && <div className="live-moment__details"><span>{setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id ? `VURAN · ${setPiece.shooter.name}` : ''}</span>
                    {setPiece.restart === 'penalty' && <span>KALECİ · {setPiece.goalkeeper?.name ?? 'Bilgi yok'}</span>}</div>}</>}
      <small>Temsili canlandırma · {embedded ? 'Kararını aşağıdan verebilirsin' : moment.kind === 'fulltime' ? 'Maç sona erdi' : 'Maç akışını durdurmaz'}</small>
    </div>
  </div>;
};
