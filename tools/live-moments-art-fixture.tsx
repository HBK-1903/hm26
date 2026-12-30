// Development-only visual fixture. Actual live scenes are separately tested
// against real MatchSession/checkpoint events in e2e-live-moments.mjs.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { GameProvider } from '../src/store/game';
import type { Career } from '../src/types';
import type { Weather } from '../src/engine/core/contracts';
import type { MatchMoment } from '../src/engine/liveMoments';
import { stadiumIdentity } from '../src/engine/liveMoments';
import { clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import { LiveStadium, LiveWeather } from '../src/components/match/LiveStadium';
import { LiveMoment } from '../src/components/match/LiveMoment';
import { SeasonFinale } from '../src/screens/SeasonFinale';
import '../src/components/match/matchDay.css';

const query = new URLSearchParams(location.search);
const home = clubById('denizli_yesilova'), away = clubById(query.get('derby') === '1' ? 'manisa_spil' : 'sakarya_vadi');
const sample = genSquad(home, 20261024);
const reduce = query.get('reduce') === '1';
const career = { slot: 3, manager: { name: 'Görsel Test', portrait: 0, background: 'eskiFutbolcu', era: 'gecis', difficulty: 'dengeli', challengePoints: 0 },
  clubId: home.id, seed: 12345, day: 1, week: 1,
  settings: { goalPace: 'dengeli', randomness: 'normal', marketRefresh: 'dengeli', boardPressure: 'orta', injuryRate: 'normal', textSize: 'normal', highContrast: false, reduceMotion: reduce, matchSpeed: 'normal', suggestions: true },
  pending: { marketShortlist: [], activeProject: null } } as Career;
// Squad rows carry the real shirt number, as in the match (momentPlayers), so the token shows it.
const byId = (index: number) => ({ id: sample[index].id, name: sample[index].name, kitNumber: sample[index].kitNumber });
const kind = query.get('moment') ?? 'goal';
const outcome = query.get('outcome') ?? 'win';
const visual: MatchMoment = kind === 'save' ? { kind: 'save', minute: 32, side: 'home', actor: byId(0), score: { home: 1, away: 0 } }
  : kind === 'sub' ? { kind: 'sub', minute: 66, side: 'home', outgoing: byId(4), incoming: byId(15) }
    : kind === 'card' ? { kind: 'card', minute: 37, side: 'home', color: query.get('color') === 'red' ? 'red' : 'yellow', actor: byId(6) }
    : kind === 'injury' ? { kind: 'injury', minute: 58, side: 'home', actor: byId(3) }
    : kind === 'penalty' ? { kind: 'penalty', minute: 77, side: 'home', restart: 'penalty', phase: 'resolved', taker: byId(9), shooter: null, goalkeeper: byId(1), outcome: query.get('shot') === 'goal' ? 'goal' : query.get('shot') === 'miss' ? 'off_target' : 'save' }
    : kind === 'corner' ? { kind: 'setpiece', minute: 41, side: 'home', restart: 'corner', phase: 'resolved', taker: byId(10), shooter: byId(2), goalkeeper: null, outcome: query.get('shot') === 'goal' ? 'goal' : 'no_shot' }
    : kind === 'freekick' ? { kind: 'setpiece', minute: 52, side: 'home', restart: 'free_kick', phase: 'awarded', taker: byId(7), shooter: null, goalkeeper: null, outcome: null }
    : kind === 'fulltime' ? { kind: 'fulltime', side: 'home', outcome: outcome === 'loss' ? 'loss' : outcome === 'draw' ? 'draw' : 'win', score: outcome === 'loss' ? { home: 0, away: 2 } : outcome === 'draw' ? { home: 1, away: 1 } : { home: 2, away: 1 } }
      : { kind: 'goal', minute: 24, side: 'home', actor: byId(9), score: { home: 1, away: 0 } };
const weather = (['acik', 'yagmur', 'sicak', 'rüzgar', 'kotuZemin'].includes(query.get('weather') ?? '') ? query.get('weather') : 'acik') as Weather;
const identity = stadiumIdentity(home, away, query.get('upgrade') === '1' ? { stadiumUpgrades: 1 } : undefined, false, weather);
document.documentElement.classList.add(query.get('theme') === 'dark' ? 'm26-dark' : 'm26-light');
if (reduce) document.documentElement.classList.add('m26-rm');
function Showcase() {
  const [visible, setVisible] = useState(true);
  const [finished, setFinished] = useState(false);
  if (query.get('mode') === 'finale') {
    const type = query.get('result') ?? 'champion';
    const champion = type === 'champion' || type === 'double' || type === 'invalid';
    const cupWon = type === 'cup' || type === 'double' || type === 'invalid';
    return finished ? <p data-testid="fixture-finale-closed">Kariyere dönüldü.</p> : <div style={{ width: '100%', height: '100dvh' }}>
      <SeasonFinale record={{ season: '2026–27', clubId: home.id, leagueId: home.league, rank: champion ? 1 : 2, pts: 64, cup: cupWon ? 'Şampiyon' : 'Çeyrek final' }}
        myClub={home} championId={champion && type !== 'invalid' ? home.id : away.id} cupWinnerId={cupWon && type !== 'invalid' ? home.id : away.id}
        champion={champion} cupWon={cupWon} promoted={type === 'promotion'} relegated={type === 'loss'} onDone={() => setFinished(true)} />
    </div>;
  }
  return <main style={{ height: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8, background: '#122b22' }}>
    <div className="live-stage" style={{ width: 'min(100%, 480px)', height: 'min(100%, 650px)', padding: 0, alignItems: 'center' }}>
      <div className="live-stadium-shell" style={{ height: '100%' }}>
        <LiveStadium home={home} away={away} identity={identity} paused={false} reducedMotion={reduce} />
        <div className="live-pitch-frame" style={{ background: 'repeating-linear-gradient(#34734c 0 10%,#2b6842 10% 20%)' }}>
          <LiveWeather weather={weather} paused={false} reducedMotion={reduce} />
        </div>
      </div>
      {visible && <div className="live-moment-layer"><LiveMoment moment={visual} sceneKey="fixture" home={home} away={away} paused={false} reducedMotion={reduce} onSkip={() => setVisible(false)} onFocusChange={() => {}} /></div>}
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<GameProvider career={career}><Showcase /></GameProvider>);
