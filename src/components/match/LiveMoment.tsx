import React, { useId } from 'react';
import type { Club } from '../../types';
import type { MatchMoment } from '../../engine/liveMoments';
import { pitchTeamColors } from '../assets/pitchPresentation';
import { AnonToken, BallArt, FullTimeBench, MedicArt, MomentDefs, MomentPlayer, MomentStadium, PITCH_WIDTH, RefereeArt, SubBoardArt, TOKEN_ROW, VarScreenArt, WallArt } from './momentArt';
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
  // Attacking scenes draw the goal on the right. An away attack mirrors the strip, so the attackers always go towards it.
  // A save belongs to the keeper's side; the shooter is the other side.
  const attackerSide: 'home' | 'away' | null = moment.kind === 'save' ? (side === 'home' ? 'away' : side === 'away' ? 'home' : null)
    : moment.kind === 'goal' || moment.kind === 'var' || moment.kind === 'penalty' || moment.kind === 'setpiece' ? side : null;
  const attackerKit = attackerSide ? colors[attackerSide] : kit;
  const mirror = attackerSide === 'away';
  const dir: 1 | -1 = mirror ? -1 : 1;
  // Layout x and offsets, in attacking-direction coordinates, mapped to the drawn strip.
  const at = (x: number) => mirror ? PITCH_WIDTH - x : x;
  const off = (v: number) => mirror ? -v : v;
  const numberOf = (ref: { kitNumber?: number } | null | undefined) => ref?.kitNumber ?? null;
  // Where the restart ball rests, and which flight it takes. A penalty is only in flight once it is resolved:
  // goal → into the net, save → off the keeper's glove, otherwise (miss, awarded, no shot) it stays on the spot.
  // The flight starts at 0.73 s, the moment the taker's foot meets the ball (the taker's lunge in `.live-moment__lunge` peaks at about the same time).
  type BallMotion = 'corner' | 'penalty-goal' | 'penalty-save' | 'penalty-miss';
  const restartBall: { x: number; y: number; motion?: BallMotion } = !setPiece ? { x: 262, y: 100 }
    : setPiece.restart === 'corner' ? { x: 300, y: 96, motion: 'corner' }
      : setPiece.restart !== 'penalty' ? { x: 262, y: 100 }
        : setPiece.phase !== 'resolved' ? { x: 306, y: 100 }
          : setPiece.outcome === 'goal' ? { x: 346, y: 100, motion: 'penalty-goal' }
            : setPiece.outcome === 'save' ? { x: 318, y: 78, motion: 'penalty-save' }
              : setPiece.outcome === 'off_target' || setPiece.outcome === 'woodwork' ? { x: 346, y: 66, motion: 'penalty-miss' }
                : { x: 306, y: 100 };
  // The corner taker stands inside the top-right corner, clear of the skip button (top 48 units).
  const takerAt = !setPiece ? { x: 246, y: TOKEN_ROW } : setPiece.restart === 'corner' ? { x: 324, y: 60 }
    : setPiece.restart === 'penalty' ? { x: 292, y: TOKEN_ROW } : { x: 246, y: TOKEN_ROW };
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
      <MomentStadium id={gid} home={colors.home} away={colors.away} mirror={mirror} />
      {moment.kind === 'goal' && <g>
        {/* Scorer runs in place and celebrates with a short sideways sway. Confetti is presentation only; motion is removed by the CSS rules. */}
        <MomentPlayer id={gid} actor={moment.actor} x={at(288)} kit={kit} pose="goal" label="Golü atan" number={numberOf(moment.actor)} move={{ kind: 'sway' }} />
        <rect className="live-moment__flash" width="360" height="200" fill="#fff4cf" opacity="0" />
        {Array.from({ length: 12 }, (_, i) => <rect key={i} className="live-moment__confetti" x={14 + i * 28 + (i % 3) * 3} y={-6} width="4" height="8" rx="1"
          fill={i % 2 ? kit.outline : kit.fill} style={{ animationDelay: `${(i % 6) * 0.14}s` }} />)}
        <BallArt id={gid} x={at(346)} y={100} r={6} dir={dir} motion="goal" />
      </g>}
      {moment.kind === 'save' && <g>
        {/* The shooter is not a named player in this event, so the token is anonymous. */}
        <AnonToken id={gid} kit={attackerKit} x={at(288)} label="Şutu çeken" />
        <BallArt id={gid} x={at(318)} y={84} r={6} dir={dir} motion="save" />
        <circle className="live-moment__save-ring" cx={at(318)} cy="84" r="6" fill="none" stroke="#dff5ff" strokeWidth="1.6" />
        <MomentPlayer id={gid} actor={moment.actor} x={at(322)} kit={kit} pose="save" label="Kurtaran" number={numberOf(moment.actor)} keeper move={{ kind: 'lunge', from: off(-12), peak: off(2) }} />
      </g>}
      {moment.kind === 'sub' && <g>
        <g transform="translate(0 -36)"><SubBoardArt /></g>
        <MomentPlayer id={gid} actor={moment.outgoing} x={108} kit={kit} pose="slump" label="Çıkan" number={numberOf(moment.outgoing)} move={{ kind: 'slide', from: 42 }} />
        <MomentPlayer id={gid} actor={moment.incoming} x={252} kit={kit} pose="sub" label="Giren" number={numberOf(moment.incoming)} move={{ kind: 'slide', from: 66, delay: 0.6 }} />
      </g>}
      {moment.kind === 'fulltime' && <FullTimeBench id={gid} outcome={moment.outcome} kit={kit} />}
      {moment.kind === 'var' && moment.decision === 'overturned' && <g className="live-moment__phase live-moment__phase--goal">
        <AnonToken id={gid} kit={attackerKit} x={at(288)} label="Golü atan" />
        <BallArt id={gid} x={at(346)} y={100} r={6} dir={dir} motion="goal" />
      </g>}
      {moment.kind === 'var' && <g className={moment.decision === 'overturned' ? 'live-moment__phase live-moment__phase--var' : undefined}>
        <VarScreenArt id={gid} confirmed={moment.decision === 'confirmed'} />
      </g>}
      {moment.kind === 'card' && <g>
        <RefereeArt id={gid} x={212} color={moment.color} move={{ kind: 'slide', from: -28 }} />
        <MomentPlayer id={gid} actor={moment.actor} x={240} kit={kit} pose="card" label="Kart gören" number={numberOf(moment.actor)} card={moment.color} />
      </g>}
      {moment.kind === 'injury' && <g>
        <MomentPlayer id={gid} actor={moment.actor} x={248} kit={kit} pose="slump" label="Sakatlanan" number={numberOf(moment.actor)} injured />
        <MedicArt id={gid} x={216} move={{ kind: 'slide', from: -34 }} />
      </g>}
      {setPiece && <g data-testid="moment-restart-art">
        {setPiece.restart === 'corner' && <g>
          {/* Corner flag and the swing of the kick, drawn from above. */}
          <circle cx={at(332)} cy="7.5" r="2.4" fill={kit.fill} stroke="#fff0c8" strokeWidth="1" />
          <path d={`M${at(324)} 56 Q${at(312)} 74 ${at(300)} 92`} fill="none" stroke="#f7f4e6" strokeWidth="1.2" strokeDasharray="3 4" opacity=".75" />
        </g>}
        {setPiece.restart === 'free_kick' && <g>
          <path d={`M${at(266)} 98 Q${at(298)} 60 ${at(332)} 92`} fill="none" stroke="#f7f4e6" strokeWidth="1.2" strokeDasharray="3 4" opacity=".6" />
          <WallArt id={gid} kit={opponentKit} x={at(286)} />
        </g>}
        <BallArt id={gid} x={at(restartBall.x)} y={restartBall.y} r={6} dir={dir} motion={restartBall.motion} />
        <MomentPlayer id={gid} actor={setPiece.taker} x={at(takerAt.x)} y={takerAt.y} kit={kit} pose="strike" label="Duran topu kullanan" number={numberOf(setPiece.taker)}
          move={{ kind: 'lunge', from: off(-10), peak: off(2) }} />
        {setPiece.phase === 'resolved' && setPiece.restart === 'penalty' && setPiece.goalkeeper
          && <MomentPlayer id={gid} actor={setPiece.goalkeeper} x={at(322)} kit={opponentKit} pose={setPiece.outcome === 'save' ? 'dive' : 'sub'} label="Kaleci" number={numberOf(setPiece.goalkeeper)} keeper
            move={setPiece.outcome === 'save' ? { kind: 'lunge', from: off(-10), peak: off(3) } : undefined} />}
        {setPiece.phase === 'resolved' && setPiece.restart !== 'penalty' && setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id
          && <MomentPlayer id={gid} actor={setPiece.shooter} x={at(setPiece.restart === 'corner' ? 282 : 252)} y={setPiece.restart === 'corner' ? 112 : 84} kit={kit} pose={setPiece.outcome === 'goal' ? 'goal' : 'sub'} label="Vuruşu yapan" number={numberOf(setPiece.shooter)}
            move={setPiece.outcome === 'goal' ? { kind: 'sway' } : undefined} />}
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
