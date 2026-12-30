import React, { useId } from 'react';
import type { Club } from '../../types';
import type { MatchMoment } from '../../engine/liveMoments';
import { pitchTeamColors } from '../assets/pitchPresentation';
import { AnonToken, BALL_GOAL_Y, BallArt, FullTimeBench, MedicArt, MomentDefs, MomentPlayer, MomentStadium, RefereeArt, SubBoardArt, VarScreenArt, WallArt } from './momentArt';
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
  // A save belongs to the keeper's side, so the shooter wears the other kit. Other scenes are the attacking side's own kit.
  const attackerKit = moment.kind === 'save' ? opponentKit : kit;
  const numberOf = (ref: { kitNumber?: number } | null | undefined) => ref?.kitNumber ?? null;
  // Positions use the pitch scale in momentArt.tsx: goal line y 12, goal centre x 180, penalty spot (180, 67), 1 m = 5 units.
  // The strip is the attacking half seen from above, so play runs vertically: the goal is at the top and attacks run up.
  // Tokens move horizontally (lunge, slide, sway). The ball moves vertically, from the kick to the net, the keeper's hands, or the spot.
  // Coordinates for each restart: a corner from the left corner flag (the right one sits under the skip button).
  type BallMotion = 'corner' | 'penalty-goal' | 'penalty-save' | 'penalty-miss';
  const restartBall: { x: number; y: number; motion?: BallMotion } = !setPiece ? { x: 180, y: 96 }
    : setPiece.restart === 'corner' ? { x: 176, y: 58, motion: 'corner' }
      : setPiece.restart !== 'penalty' ? { x: 180, y: 96 }
        : setPiece.phase !== 'resolved' ? { x: 180, y: 67 }
          : setPiece.outcome === 'goal' ? { x: 180, y: BALL_GOAL_Y, motion: 'penalty-goal' }
            : setPiece.outcome === 'save' ? { x: 180, y: 30, motion: 'penalty-save' }
              : setPiece.outcome === 'off_target' || setPiece.outcome === 'woodwork' ? { x: 222, y: BALL_GOAL_Y, motion: 'penalty-miss' }
                : { x: 180, y: 67 };
  // The net moves when the ball goes in: open-play and VAR-overturned goals at 0.72 s (ball lands at 0.75 s), penalty goals at 1.2 s (ball lands at 1.23 s).
  const penaltyGoal = setPiece?.restart === 'penalty' && setPiece.phase === 'resolved' && setPiece.outcome === 'goal';
  const netIn = moment.kind === 'goal' || (moment.kind === 'var' && moment.decision === 'overturned') || !!penaltyGoal;
  const netDelay = penaltyGoal ? '1.2s' : '.72s';
  // Shot close-up: the camera opens from the place the shot ends (goal mouth, keeper's hands, spot, or the corner's target) and
  // pulls back to the full strip, so the viewer's eye starts where the ball goes. The origin is in % of the 360 x 200 box
  // (the box is 9:5, so the slice crop is zero). Reduced motion and pause are handled in CSS.
  const shotTarget = moment.kind === 'goal' ? { x: 180, y: 12 } : moment.kind === 'save' ? { x: 180, y: 30 }
    : setPiece ? restartBall : null;
  const shotDuration = moment.kind === 'goal' ? '2s' : moment.kind === 'save' ? '1.8s' : moment.kind === 'penalty' ? '1.3s' : '1.6s';
  const shotCamera = shotTarget ? { style: { '--cam-origin': `${(shotTarget.x / 3.6).toFixed(1)}% ${(shotTarget.y / 2).toFixed(1)}%`, '--cam-dur': shotDuration } as React.CSSProperties } : null;
  // Framing: close scenes (cards, injury, substitution, full-time line-up) crop to their players, so the tokens draw about 1.6x larger
  // on the same 9:5 box. The crop is 9:5 too, so `slice` shows it without distortion. Goal, save and restart scenes keep the full strip
  // because the goal, the keeper and the ball's path are all needed. Each crop keeps every token and the ball inside the view.
  // The row of tokens (y 104) sits in the middle of the part of the frame the caption leaves open (about the top 60-70 % of the crop).
  // Goal: the goal mouth and the scorer stay in the frame above the caption (the scorer's body bottom is about 123, the caption starts about 126).
  const framing = moment.kind === 'card' || moment.kind === 'injury' ? '70 57 220 122'
    : moment.kind === 'sub' ? '50 16 260 144'
      : moment.kind === 'fulltime' ? '90 60 180 100'
        : moment.kind === 'goal' ? '30 0 300 167'
          : '0 0 360 200';
  const takerAt = !setPiece ? { x: 180, y: 110 } : setPiece.restart === 'corner' ? { x: 14, y: 30 }
    : setPiece.restart === 'penalty' ? { x: 180, y: 86 } : { x: 180, y: 110 };
  // The skip control sits above the card, not on the pitch art, and belongs to the same focus region as the scene.
  return <div className={`live-moment-wrap${embedded ? ' live-moment-wrap--embedded' : ''}`}
    onFocusCapture={() => onFocusChange(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onFocusChange(false); }}>
  <button type="button" className="live-moment__skip" data-testid="moment-skip" aria-label="Bu sahneyi atla" onClick={(event) => onSkip(event.detail === 0)}><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
  <div className={`live-moment live-moment--${moment.kind}${embedded ? ' live-moment--embedded' : ''}${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}
    data-testid="live-moment" data-moment-key={sceneKey} data-kind={moment.kind} data-side={side ?? 'unknown'} data-motion={reducedMotion ? 'reduced' : paused ? 'paused' : 'full'}
    {...(moment.kind === 'fulltime' ? { 'data-outcome': moment.outcome } : {})}
    {...(moment.kind === 'var' ? { 'data-decision': moment.decision } : {})}
    {...(moment.kind === 'card' ? { 'data-card-color': moment.color } : {})}
    {...(setPiece ? { 'data-restart': setPiece.restart, 'data-phase': setPiece.phase, 'data-shot-outcome': setPiece.outcome ?? 'unrevealed' } : {})}
    role="region" aria-label={`${heading} canlandırması${moment.kind === 'fulltime' ? `, ${resultLabel}` : `, ${moment.minute}. dakika`}`}>
    <svg key={sceneKey} className={shotCamera ? 'live-moment__shot' : undefined} style={shotCamera?.style} viewBox={framing} data-framing={framing} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <MomentDefs id={gid} />
      <MomentStadium id={gid} home={colors.home} away={colors.away} ballIn={netIn} netDelay={netDelay} />
      {moment.kind === 'goal' && <g>
        {/* Scorer stands inside the box and celebrates with a short sideways sway. The ball goes into the net. */}
        <MomentPlayer id={gid} actor={moment.actor} x={180} y={114} kit={kit} pose="goal" label="Golü atan" number={numberOf(moment.actor)} move={{ kind: 'sway' }} />
        <rect className="live-moment__flash" width="360" height="200" fill="#fff4cf" opacity="0" />
        {Array.from({ length: 12 }, (_, i) => <rect key={i} className="live-moment__confetti" x={14 + i * 28 + (i % 3) * 3} y={-6} width="4" height="8" rx="1"
          fill={i % 2 ? kit.outline : kit.fill} style={{ animationDelay: `${(i % 6) * 0.14}s` }} />)}
        <BallArt id={gid} x={180} y={BALL_GOAL_Y} motion="goal" />
        <circle className="live-moment__goal-ring" cx="180" cy={BALL_GOAL_Y} r="6" fill="none" stroke="#fff4cf" strokeWidth="1.4" />
      </g>}
      {moment.kind === 'save' && <g>
        {/* The shooter is not a named player in this event, so the token is anonymous. The ball stops at the keeper's hands. */}
        <AnonToken id={gid} kit={attackerKit} x={180} y={114} label="Şutu çeken" />
        <MomentPlayer id={gid} actor={moment.actor} x={180} y={28} kit={kit} pose="save" label="Kurtaran" number={numberOf(moment.actor)} keeper move={{ kind: 'lunge', from: -12, peak: 2 }} />
        <BallArt id={gid} x={180} y={30} motion="save" />
        <circle className="live-moment__save-ring" cx="180" cy="30" r="6" fill="none" stroke="#dff5ff" strokeWidth="1.6" />
      </g>}
      {moment.kind === 'sub' && <g>
        <g transform="translate(0 -24)"><SubBoardArt /></g>
        <MomentPlayer id={gid} actor={moment.outgoing} x={100} y={104} kit={kit} pose="slump" label="Çıkan" number={numberOf(moment.outgoing)} move={{ kind: 'slide', from: 40 }} />
        <MomentPlayer id={gid} actor={moment.incoming} x={260} y={104} kit={kit} pose="sub" label="Giren" number={numberOf(moment.incoming)} move={{ kind: 'slide', from: 60, delay: 0.6 }} />
      </g>}
      {moment.kind === 'fulltime' && <FullTimeBench id={gid} outcome={moment.outcome} kit={kit} opponentKit={opponentKit} />}
      {moment.kind === 'var' && moment.decision === 'overturned' && <g className="live-moment__phase live-moment__phase--goal">
        <AnonToken id={gid} kit={attackerKit} x={180} y={114} label="Golü atan" />
        <BallArt id={gid} x={180} y={BALL_GOAL_Y} motion="goal" />
        <circle className="live-moment__goal-ring" cx="180" cy={BALL_GOAL_Y} r="6" fill="none" stroke="#fff4cf" strokeWidth="1.4" />
      </g>}
      {moment.kind === 'var' && <g className={moment.decision === 'overturned' ? 'live-moment__phase live-moment__phase--var' : undefined}>
        <VarScreenArt id={gid} confirmed={moment.decision === 'confirmed'} />
      </g>}
      {moment.kind === 'card' && <g>
        <RefereeArt id={gid} x={150} color={moment.color} move={{ kind: 'slide', from: -28 }} />
        <MomentPlayer id={gid} actor={moment.actor} x={190} y={104} kit={kit} pose="card" label="Kart gören" number={numberOf(moment.actor)} card={moment.color} />
      </g>}
      {moment.kind === 'injury' && <g>
        {/* The player stays on his feet for a beat, then sags sideways towards the medic (a horizontal slide, no rotation). The layout spot is the final resting place. */}
        <MomentPlayer id={gid} actor={moment.actor} x={189} y={104} kit={kit} pose="slump" label="Sakatlanan" number={numberOf(moment.actor)} injured move={{ kind: 'slide', from: 7, delay: 1.0 }} />
        <MedicArt id={gid} x={168} move={{ kind: 'slide', from: -34 }} />
      </g>}
      {setPiece && <g data-testid="moment-restart-art">
        {setPiece.restart === 'free_kick' && <g>
          <path d="M180 90Q206 44 196 8" fill="none" stroke="#f7f4e6" strokeWidth="1.2" strokeDasharray="3 4" opacity=".6" />
          <WallArt id={gid} kit={opponentKit} />
        </g>}
        <MomentPlayer id={gid} actor={setPiece.taker} x={takerAt.x} y={takerAt.y} kit={kit} pose="strike" label="Duran topu kullanan" number={numberOf(setPiece.taker)}
          move={{ kind: 'lunge', from: -10, peak: 2 }} />
        {setPiece.phase === 'resolved' && setPiece.restart === 'penalty' && setPiece.goalkeeper
          && <MomentPlayer id={gid} actor={setPiece.goalkeeper} x={180} y={28} kit={opponentKit} pose={setPiece.outcome === 'save' ? 'dive' : 'sub'} label="Kaleci" number={numberOf(setPiece.goalkeeper)} keeper
            move={setPiece.outcome === 'save' ? { kind: 'lunge', from: -12, peak: 3 } : undefined} />}
        {setPiece.phase === 'resolved' && setPiece.restart !== 'penalty' && setPiece.shooter && setPiece.shooter.id !== setPiece.taker?.id
          && <MomentPlayer id={gid} actor={setPiece.shooter} x={setPiece.restart === 'corner' ? 196 : 168} y={setPiece.restart === 'corner' ? 56 : 108} kit={kit} pose={setPiece.outcome === 'goal' ? 'goal' : 'sub'} label="Vuruşu yapan" number={numberOf(setPiece.shooter)}
            move={setPiece.outcome === 'goal' ? { kind: 'sway' } : undefined} />}
        {/* The ball is drawn last so it sits in front of the keeper's hands (save) or in the net (goal). */}
        <BallArt id={gid} x={restartBall.x} y={restartBall.y} motion={restartBall.motion} />
        {penaltyGoal && <circle className="live-moment__goal-ring" style={{ '--ring-delay': '1.3s' } as React.CSSProperties} cx="180" cy={BALL_GOAL_Y} r="6" fill="none" stroke="#fff4cf" strokeWidth="1.4" />}
      </g>}
    </svg>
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
  </div>
  </div>;
};
