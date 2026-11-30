// A small isolated fixture for short, real-browser playback checks.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { clubById } from '../src/data/clubs';
import { MatchHighlights } from '../src/components/match/MatchHighlights';
import type { DemoMatchEvent } from '../src/store/game';

const home = clubById('denizli_yesilova');
const away = clubById('sakarya_vadi');
const goal: DemoMatchEvent = { minute: 12, kind: 'goal', side: 'home', text: 'Örnek gol.', path: ['L-D', 'C-M', 'C-A'] };
const card: DemoMatchEvent = { minute: 70, kind: 'card', side: 'away', text: 'Örnek kart.', path: ['R-D', 'R-M', 'C-A'] };
const noPath: DemoMatchEvent = { minute: 33, kind: 'card', side: 'away', text: 'Konum kaydı olmayan kart.' };
// Same-minute records retain their actual input order, including a cancelled
// attempt and a save where the recorded path belongs to the attacking team.
const ordered: DemoMatchEvent[] = [
  { ...goal, minute: 20, text: 'Onaylanan gol.' },
  { minute: 20, kind: 'var', side: 'away', text: 'Gol VAR ile iptal edildi.' },
  { minute: 20, kind: 'save', side: 'home', text: 'Kaleci kurtardı.', path: ['C-M', 'C-A'], anim: { eventType: 'shot', outcome: 'save', attackingTeamId: home.id } },
  { ...card, minute: 20, text: 'Sarı kart.' },
];
const collections = { single: [goal], multiple: [goal, card], ordered, noPath: [noPath], empty: [] };
type Scenario = keyof typeof collections;

function Fixture() {
  const [scenario, setScenario] = useState<Scenario>('single');
  const [visible, setVisible] = useState(true);
  return <main style={{ maxWidth: 600, margin: '0 auto', padding: 8 }}>
    <label>Örnek <select data-testid="phase1-scenario" value={scenario} onChange={(event) => { setScenario(event.target.value as Scenario); setVisible(true); }}>
      <option value="single">Tek olay</option><option value="multiple">İki olay</option><option value="ordered">Aynı dakikadaki olaylar</option><option value="noPath">Konumsuz olay</option><option value="empty">Boş özet</option>
    </select></label>
    <button type="button" data-testid="phase1-close" onClick={() => setVisible(false)}>Özeti kapat</button>
    {visible && <MatchHighlights key={scenario} home={home} away={away} homeGoals={scenario === 'noPath' || scenario === 'empty' ? 0 : 1} awayGoals={0} events={collections[scenario]} />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
