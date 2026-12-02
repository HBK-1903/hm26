// Isolated visual examples only; live/production tests separately use real sessions.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { clubById } from '../src/data/clubs';
import { genSquad } from '../src/data/gen';
import type { MatchMoment } from '../src/engine/liveMoments';
import type { DemoMatchEvent } from '../src/store/game';
import { LiveMoment } from '../src/components/match/LiveMoment';
import { TrophyRoom } from '../src/components/club/TrophyRoom';
import { MatchHighlights } from '../src/components/match/MatchHighlights';
import '../src/components/match/matchDay.css';

const q = new URLSearchParams(location.search), home = clubById('denizli_yesilova'), away = clubById('sakarya_vadi');
const h = genSquad(home, 20261024), a = genSquad(away, 20261024);
const player = (squad: typeof h, index: number) => ({ id: squad[index].id, name: squad[index].name });
const reduced = q.get('reduce') === '1';
document.documentElement.classList.add(q.get('theme') === 'light' ? 'm26-light' : 'm26-dark');
if (reduced) document.documentElement.classList.add('m26-rm');
const kind = q.get('kind'), mode = q.get('mode');
const outcome = q.get('outcome');
const scene: MatchMoment = kind === 'var' ? { kind: 'var', minute: 57, side: 'home', decision: outcome === 'confirmed' ? 'confirmed' : 'overturned', score: { home: 1, away: 1 } }
  : kind === 'card' ? { kind: 'card', minute: 63, side: 'away', color: outcome === 'red' ? 'red' : 'yellow', actor: player(a, 4) }
  : kind === 'injury' ? { kind: 'injury', minute: 34, side: 'home', actor: player(h, 5) }
  : kind === 'penalty' ? { kind: 'penalty', minute: 74, side: 'home', restart: 'penalty', phase: outcome === 'awarded' ? 'awarded' : 'resolved', taker: player(h, 9),
    shooter: outcome === 'awarded' ? null : player(h, 9), goalkeeper: outcome === 'awarded' ? null : player(a, 0), outcome: outcome === 'awarded' ? null : outcome === 'save' ? 'save' : 'goal' }
  : { kind: 'setpiece', minute: 82, side: 'away', restart: outcome === 'free' ? 'free_kick' : 'corner', phase: outcome === 'awarded' ? 'awarded' : 'resolved',
    taker: player(a, 8), shooter: null, goalkeeper: null, outcome: outcome === 'awarded' ? null : 'no_shot' };
const events: DemoMatchEvent[] = [
  { minute: 12, kind: 'goal', side: 'home', scorerId: h[9].id, text: `GOL! ${h[9].name} ağları buldu.` },
  { minute: 45, kind: 'card', side: 'away', playerId: a[4].id, text: `Sarı kart: ${a[4].name}.` },
  { minute: 44, kind: 'var', side: 'home', text: 'VAR kararı: gol iptal (ofsayt).' },
  { minute: 81, kind: 'save', side: 'away', playerId: a[0].id, text: `${a[0].name} kurtardı.` },
];
function Fixture() {
  const [visible, setVisible] = useState(true);
  if (mode === 'room') return <main style={{ maxWidth: 470, margin:'0 auto', padding: 12 }}>
    <TrophyRoom club={home} trophies={q.get('empty') === '1' ? [] : [
      { season: '2026–27', type: 'lig', title: 'Zirve Ligi Şampiyonluğu' },
      { season: '2028–29', type: 'kupa', title: 'Miras Kupası' },
      { season: '2030–31', type: 'yukse', title: 'Üst Lige Yükselme' },
      { season: 'eski kayıt', type: 'kupa', title: 'Kayıtlı Uzun İsimli Kariyer Başarısı' },
    ]} />
  </main>;
  if (mode === 'story') return <main style={{ maxWidth: 430, margin:'0 auto', padding: 12 }}>
    <MatchHighlights home={home} away={away} homeGoals={q.get('incomplete') === '1' ? 2 : 1} awayGoals={0} events={q.get('empty') === '1' ? [] : events} archived={q.get('archive') === '1'} reduceMotion={reduced} />
  </main>;
  return <main style={{ height:'100dvh', display:'flex', alignItems:'center', justifyContent:'center', padding:8, background:'#122b22' }}>
    <div className="live-stage" style={{ width:'100%', height:'min(100%, 650px)' }}>
      {visible && <div className="live-moment-layer"><LiveMoment moment={scene} sceneKey="fixture" home={home} away={away} paused={false} reducedMotion={reduced}
        onSkip={() => setVisible(false)} onFocusChange={() => {}} /></div>}
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
