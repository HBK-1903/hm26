import React, { useId } from 'react';
import type { Club } from '../../types';
import type { MatchMoment } from '../../engine/liveMoments';
import { pitchTeamColors } from '../assets/pitchPresentation';
import { BallArt, CornerFlagArt, FullTimeBench, MedicArt, MomentDefs, MomentGoal, MomentPlayer, MomentStadium, RefereeArt, STAGE_BASE, SubBoardArt, VarScreenArt, WallArt } from './momentArt';
import './liveMoment.css';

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
    : moment.kind === 'var' ? (moment.decision === 'overturned' ? 'GOL İPTAL' : 'VAR İNCELEMESİ') : moment.kind === 'card' ? moment.color === 'red' ? 'KIRMIZI KART' : 'SARI KART'
      : moment.kind === 'injury' ? 'SAĞLIK EKİBİ' : moment.kind === 'penalty' ? 'PENALTI'
        : moment.kind === 'setpiece' ? moment.restart === 'corner' ? 'KORNER' : 'SERBEST VURUŞ' : 'SON DÜDÜK';
  const score = 'score' in moment ? `${home.short} ${moment.score.home} – ${moment.score.away} ${away.short}` : null;
  const setPiece = moment.kind === 'penalty' || moment.kind === 'setpiece' ? moment : null;
  // Where the restart ball rests, and which flight it takes. A penalty is only in flight once it is resolved:
  // goal → into the net, save → off the keeper's glove, otherwise (miss, awarded, no shot) it stays on the spot.
  // The flight starts at 0.73 s, the moment the taker's foot meets the ball (see `.live-moment__strike`).
  const restartBall: { x: number; y: number; motion?: 'corner' | 'penalty-goal' | 'penalty-save' | 'penalty-miss' } = !setPiece ? { x: 182, y: 116 }
    : setPiece.restart === 'corner' ? { x: 140, y: 100, motion: 'corner' }
      : setPiece.restart !== 'penalty' ? { x: 182, y: 116 }
        : setPiece.phase !== 'resolved' ? { x: 140, y: 116 }
          : setPiece.outcome === 'goal' ? { x: 300, y: 100, motion: 'penalty-goal' }
            : setPiece.outcome === 'save' ? { x: 262, y: 112, motion: 'penalty-save' }
              : setPiece.outcome === 'off_target' || setPiece.outcome === 'woodwork' ? { x: 336, y: 118, motion: 'penalty-miss' }
                : { x: 140, y: 116 };
  return <div className={`live-moment live-moment--${moment.kind}${embedded ? ' live-moment--embedded' : ''}${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}
    data-testid="live-moment" data-moment-key={sceneKey} data-kind={moment.kind} data-side={side ?? 'unknown'} data-motion={reducedMotion ? 'reduced' : paused ? 'paused' : 'full'}
    {...(moment.kind === 'fulltime' ? { 'data-outcome': moment.outcome } : {})}
    {...(moment.kind === 'var' ? { 'data-decision': moment.decision } : {})}
    {...(moment.kind === 'card' ? { 'data-card-color': moment.color } : {})}
    {...(setPiece ? { 'data-restart': setPiece.restart, 'data-phase': setPiece.phase, 'data-shot-outcome': setPiece.outcome ?? 'unrevealed' } : {})}
    role="region" aria-label={`${heading} canlandırması${moment.kind === 'fulltime' ? `, ${resultLabel}` : `, ${moment.minute}. dakika`}`}
    onFocusCapture={() => onFocusChange(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onFocusChange(false); }}>
    <svg key={sceneKey} viewBox="0 0 360 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <MomentDefs id={gid} />
      <MomentStadium id={gid} home={colors.home} away={colors.away} />
      {(moment.kind === 'save' || moment.kind === 'penalty') && <MomentGoal id={gid} x={moment.kind === 'save' ? 118 : 222} y={moment.kind === 'save' ? 86 : 84} w={moment.kind === 'save' ? 124 : 104} h={moment.kind === 'save' ? 30 : 32} />}
      {moment.kind === 'goal' && <g>
        <MomentGoal id={gid} x={128} y={92} w={104} h={26} />
        <path className="live-moment__net-wave" d="M128 110q26 9 52 0t52 0" fill="none" stroke="#fff4cf" strokeWidth="1.2" opacity=".6" />
        {/* Floodlight flash and falling strips in the scorer's club colours. Presentation only; motion is removed by the CSS rules. */}
        <rect className="live-moment__flash" width="360" height="200" fill="#fff4cf" opacity="0" />
        {Array.from({ length: 12 }, (_, i) => <rect key={i} className="live-moment__confetti" x={14 + i * 28 + (i % 3) * 3} y={-6} width="4" height="8" rx="1"
          fill={i % 2 ? kit.outline : kit.fill} style={{ animationDelay: `${(i % 6) * 0.14}s` }} />)}
      </g>}
      {moment.kind === 'goal' && <MomentPlayer id={gid} actor={moment.actor} x={180} kit={kit} pose="goal" label="Golü atan" />}
      {moment.kind === 'goal' && <BallArt id={gid} x={182} y={112} r={5} motion="goal" />}
      {moment.kind === 'save' && <g>
        <path d="M300 90Q272 98 240 110" fill="none" stroke="#f7f4e6" strokeWidth="1.4" strokeDasharray="3 4" opacity=".7" />
        <BallArt id={gid} x={236} y={112} r={6} motion="save" />
        <circle className="live-moment__save-ring" cx="236" cy="112" r="6" fill="none" stroke="#dff5ff" strokeWidth="1.6" />
      </g>}
      {moment.kind === 'save' && <MomentPlayer id={gid} actor={moment.actor} x={180} kit={kit} pose="save" label="Kurtaran" />}
      {moment.kind === 'sub' && <g>
        <SubBoardArt />
        <MomentPlayer id={gid} actor={moment.outgoing} x={105} kit={kit} pose="slump" label="Çıkan" />
        <MomentPlayer id={gid} actor={moment.incoming} x={255} kit={kit} pose="sub" label="Giren" />
      </g>}
      {moment.kind === 'fulltime' && <g>
        <CornerFlagArt x={26} y={STAGE_BASE} color={colors.home.fill} />
        <CornerFlagArt x={334} y={STAGE_BASE} color={colors.away.fill} />
        <FullTimeBench id={gid} outcome={moment.outcome} kit={kit} />
      </g>}
      {moment.kind === 'var' && moment.decision === 'overturned' && <g className="live-moment__phase live-moment__phase--goal">
        <MomentGoal id={gid} x={128} y={92} w={104} h={26} />
        <BallArt id={gid} x={182} y={112} r={5} motion="goal" />
      </g>}
      {moment.kind === 'var' && <g className={moment.decision === 'overturned' ? 'live-moment__phase live-moment__phase--var' : undefined}>
        <VarScreenArt id={gid} confirmed={moment.decision === 'confirmed'} />
        {moment.decision === 'overturned' && <g className="live-moment__stamp" data-testid="moment-cancel-stamp">
          <rect x="104" y="80" width="152" height="36" rx="6" fill="#120b0b" fillOpacity=".55" stroke="#e25b4f" strokeWidth="3" transform="rotate(-7 180 98)" />
          <text x="180" y="104" textAnchor="middle" fontSize="20" fontWeight="900" fill="#ff8a7e" fontFamily="system-ui,sans-serif" transform="rotate(-7 180 98)">GOL İPTAL</text>
        </g>}
      </g>}
      {moment.kind === 'card' && <g>
        <RefereeArt id={gid} x={70} color={moment.color} />
        <MomentPlayer id={gid} actor={moment.actor} x={250} kit={kit} pose="card" label="Kart gören" />
      </g>}
      {moment.kind === 'injury' && <g>
        <MomentPlayer id={gid} actor={moment.actor} x={120} kit={kit} pose="slump" label="Sakatlanan" />
        <MedicArt id={gid} x={240} />
      </g>}
      {setPiece && <g data-testid="moment-restart-art">
        {setPiece.restart === 'corner' && <g>
          <CornerFlagArt x={30} y={124} color={kit.fill} />
          <path d="M56 112Q96 62 140 100" fill="none" stroke="#f7f4e6" strokeWidth="1.4" strokeDasharray="3 4" opacity=".75" />
        </g>}
        {setPiece.restart === 'free_kick' && <g>
          <MomentGoal id={gid} x={140} y={92} w={80} h={22} />
          <path d="M108 118Q140 96 182 116" fill="none" stroke="#f7f4e6" strokeWidth="1.2" strokeDasharray="3 4" opacity=".6" />
          <WallArt id={gid} kit={opponentKit} />
        </g>}
        {setPiece.restart === 'penalty' && <path d="M122 120h104" stroke="#f7f4e6" strokeWidth="1" opacity=".5" />}
        <BallArt id={gid} x={restartBall.x} y={restartBall.y} r={6} motion={restartBall.motion} />
        <MomentPlayer id={gid} actor={setPiece.taker} x={setPiece.restart === 'penalty' ? 118 : setPiece.restart === 'corner' ? 80 : 102} kit={kit} pose="strike" label="Duran topu kullanan" />
        {setPiece.phase === 'resolved' && setPiece.restart === 'penalty' && setPiece.goalkeeper
          && <MomentPlayer id={gid} actor={setPiece.goalkeeper} x={244} kit={opponentKit} pose={setPiece.outcome === 'save' ? 'dive' : 'sub'} label="Kaleci" />}
        {setPiece.phase === 'resolved' && setPiece.restart !== 'penalty' && setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id
          && <MomentPlayer id={gid} actor={setPiece.shooter} x={253} kit={kit} pose={setPiece.outcome === 'goal' ? 'goal' : 'sub'} label="Vuruşu yapan" />}
      </g>}
    </svg>
    <button type="button" className="live-moment__skip" data-testid="moment-skip" aria-label="Bu sahneyi atla" onClick={(event) => onSkip(event.detail === 0)}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
    <div className="live-moment__caption" style={{ '--moment-accent': kit.fill } as React.CSSProperties}>
      {!reducedMotion && (moment.kind === 'goal' || moment.kind === 'card') && <i className="live-moment__strip" aria-hidden="true" />}
      <div><b>{heading}</b><span>{moment.kind === 'fulltime' ? resultLabel : `${moment.minute}′ · ${club?.short ?? 'TAKIM BİLİNMİYOR'}`}</span></div>
      {moment.kind === 'sub' ? <p><span>ÇIKAN · {moment.outgoing?.name ?? 'Oyuncu bilgisi yok'}</span><span>GİREN · {moment.incoming?.name ?? 'Oyuncu bilgisi yok'}</span></p>
        : moment.kind === 'fulltime' ? <p>{score}</p>
          : moment.kind === 'goal' || moment.kind === 'save' ? <p><span>{moment.actor?.name ?? 'Oyuncu bilgisi yok'}</span><span>{score}</span></p>
            : moment.kind === 'var' ? <p><span>{moment.decision === 'confirmed' ? 'Gol onaylandı' : moment.reason === 'offside' ? 'Ofsayt · gol iptal' : 'Gol iptal edildi'}</span><span>{score}</span></p>
              : moment.kind === 'card' || moment.kind === 'injury' ? <p><span>{moment.actor?.name ?? 'Oyuncu bilgisi yok'}</span><span>{moment.kind === 'injury' ? 'Sağlık müdahalesi' : moment.color === 'red' ? 'Kırmızı kart' : 'Sarı kart'}</span></p>
                : setPiece && <><p><span>KULLANAN · {setPiece.taker?.name ?? 'Oyuncu bilgisi yok'}</span><span className={setPiece.outcome && setPiece.restart === 'penalty' ? 'live-moment__result--late' : undefined}>{setPiece.outcome ? RESULT_LABELS[setPiece.outcome] : 'VURUŞ BEKLENİYOR'}</span></p>
                  {setPiece.phase === 'resolved' && <div className={`live-moment__details${setPiece.restart === 'penalty' ? ' live-moment__result--late' : ''}`}><span>{setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id ? `VURAN · ${setPiece.shooter.name}` : ''}</span>
                    {setPiece.restart === 'penalty' && <span>KALECİ · {setPiece.goalkeeper?.name ?? 'Bilgi yok'}</span>}</div>}</>}
      {(embedded || moment.kind === 'fulltime') && <small>{embedded ? 'Kararını aşağıdan verebilirsin' : 'Maç sona erdi'}</small>}
    </div>
  </div>;
};
