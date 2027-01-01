import React from 'react';
import type { MatchStats } from '../../engine/engine';
import type { PresentationSpeed } from '../../engine/adapters/liveProjection';
import type { MatchSession, TeamTalkChoice } from '../../engine/session';
import type { halftimeScoreFromFacts } from '../../engine/liveBroadcast';
import { Btn, Sheet } from '../ui/kit';
import { GameIcon } from '../icons';

// Canlı maç sunum parçaları. Yalnızca props alır; oyun durumu ve motor çağrıları LiveMatch içinde kalır.
// DOM yapısı, aria etiketleri ve data-testid değerleri LiveMatch'in önceki hâliyle birebir aynıdır.

export const LiveSpeedControls: React.FC<{
  speed: PresentationSpeed; paused: boolean; onSpeed: (value: PresentationSpeed) => void; onTogglePlayback: () => void;
}> = ({ speed, paused, onSpeed, onTogglePlayback }) => (
  <div className="live-score__speeds" role="group" aria-label="Maç oynatma hızı">
              {(['x1', 'x2', 'x4'] as const).map((v) => <button type="button" key={v} onClick={() => onSpeed(v)} aria-pressed={speed === v} aria-label={`${v.slice(1)} kat hız`} className={speed === v ? 'is-active' : ''}>{v.slice(1)}×</button>)}
              <button type="button" onClick={onTogglePlayback} aria-label={paused ? 'Maça devam et' : 'Maçı duraklat'} className="live-score__pause">{paused ? <GameIcon id="play" className="inline-block w-4 h-4" /> : <GameIcon id="pause" className="inline-block w-4 h-4" />}</button>
            </div>
);

/** Score digit: a short pop when the value changes (the key remounts it); still under reduced motion.
 * The digit is not tinted with the club colour: most club colours fall below 3:1 on the dark header. */
export const ScoreDigit: React.FC<{ value: number; reducedMotion: boolean }> = ({ value, reducedMotion }) => (
  <span className={`live-score__digit${reducedMotion ? '' : ' is-bumped'}`} data-testid="live-score-digit" data-value={value}>{value}</span>
);

/** Live/paused marker: a breathing dot while live, a still one when paused. Text is screen-reader only. */
export const LiveStatusDot: React.FC<{ paused: boolean }> = ({ paused }) => (
  <span className={`live-status-dot ${paused ? 'is-paused' : 'is-live'}`} data-testid="live-status-dot" data-state={paused ? 'paused' : 'live'} aria-hidden="true">
    <span className="sr-only">{paused ? 'Duraklatıldı' : 'Canlı'}</span>
  </span>
);

/** Two-colour share bar: proportional to the two values, 50/50 when both are zero. */
export const metricShares = (home: number, away: number): [number, number] => {
  const h = Math.max(0, home), a = Math.max(0, away), total = h + a;
  if (total <= 0) return [50, 50];
  const share = Math.round((h / total) * 100);
  return [share, 100 - share];
};
const MetricBar: React.FC<{ home: number; away: number; colors?: { home: string; away: string } }> = ({ home, away, colors }) => {
  const [homeShare, awayShare] = metricShares(home, away);
  return <b className="live-match__bar" aria-hidden="true">
    <i style={{ width: `${homeShare}%`, background: colors?.home ?? '#f29b4b' }} />
    <i style={{ width: `${awayShare}%`, background: colors?.away ?? '#65b8da' }} />
  </b>;
};

export const LiveMetricsStrip: React.FC<{ stats: MatchStats; colors?: { home: string; away: string } }> = ({ stats, colors }) => (
        <div className="live-match__metrics" data-visual="sr-only-phone" aria-label="Canlı maç istatistikleri">
          {([['BEKLENEN GOL (xG)', stats.xgH.toFixed(2), stats.xgA.toFixed(2)], ['ŞUT', stats.shotsH, stats.shotsA], ['İSABETLİ ŞUT', stats.onH, stats.onA], ['KORNER', stats.cornersH, stats.cornersA]] as const).map(([label, hVal, aVal]) => <div key={label} title={label === 'BEKLENEN GOL (xG)' ? 'Beklenen gol (xG)' : undefined}><span>{label}</span><strong className="num">{hVal} <i>—</i> {aVal}</strong><MetricBar home={Number(hVal)} away={Number(aVal)} colors={colors} /></div>)}
        </div>

);

export const FullTimeBanner: React.FC<{ onInterview: () => void }> = ({ onInterview }) => (
  <div className="live-finish"><div><b>SON DÜDÜK</b><span>Maç tamamlandı. İncelemeye devam edebilir ya da röportaja geçebilirsin.</span></div><Btn variant="amber" onClick={onInterview}>Maç Sonu Röportajına Geç <GameIcon id="back" className="inline-block w-4 h-4 align-[-3px] rotate-180" /></Btn></div>
);

export const TeamTalkSheet: React.FC<{
  open: boolean; halfScore: ReturnType<typeof halftimeScoreFromFacts> | null; reducedMotion: boolean;
  onChoose: (choice: TeamTalkChoice) => void; onClose: () => void;
}> = ({ open, halfScore, reducedMotion, onChoose, onClose }) => (
        <Sheet open={open} onClose={onClose} title="Devre Arası · Soyunma Odası">
          <div className={reducedMotion ? '' : 'm26-in'}>
            <div className="rounded-xl border border-line bg-surface p-3 mb-3 text-[11px] text-secondary">{halfScore ? `İlk yarı ${halfScore.home}–${halfScore.away} bitti.` : 'İlk yarı sona erdi.'} Seçimini ikinci yarı boyunca bir kez uygularız; sessiz kalmak da geçerli bir seçim.</div>
            <div className="space-y-2">
              <button onClick={() => onChoose('fight')} className="w-full min-h-[56px] rounded-xl border border-accent/60 bg-accent/15 px-3 py-2 text-left text-primary"><b className="block text-[12px]"><GameIcon id="press" className="inline-block w-3.5 h-3.5 align-[-2px] mr-1" />Hırs ver</b><span className="text-[10px] opacity-85">Baskı, geçiş ve son bölge etkinliği artar; daha riskli oyun.</span></button>
              <button onClick={() => onChoose('calm')} className="w-full min-h-[56px] rounded-xl border border-info/60 bg-info/15 px-3 py-2 text-left text-primary"><b className="block text-[12px]"><GameIcon id="cool" className="inline-block w-3.5 h-3.5 align-[-2px] mr-1" />Sakinleştir</b><span className="text-[10px] opacity-85">Oyun kurma ve orta saha pas akışı desteklenir.</span></button>
              <button onClick={() => onChoose('quiet')} className="w-full min-h-[48px] rounded-xl border border-line bg-surface px-3 text-left text-primary text-[11px]">Sessiz kal — ek taktik etkisi yok</button>
            </div>
          </div>
        </Sheet>

);

export const TouchlineControls: React.FC<{
  quickSubReasons: string[]; openQuickSub: () => void; availableSubs: number; canSubstitute: boolean; done: boolean;
  touchline: ReturnType<MatchSession['getTouchlineState']>;
  triggerShout: (command: 'pump' | 'cool') => void; managerSuspendedAtStart: boolean;
  edgeBar: (remaining: number, total: number) => React.ReactNode; triggerProtest: () => void;
  mySide: Parameters<MatchSession['getTouchlineState']>[0]; triggerCrowd: () => void; crowdShoutUsed: boolean;
  activeTacticName: string | undefined;
  quickMentality: (kind: 'protect' | 'balanced' | 'attack' | 'allin') => void;
  projectedDiscipline: { managerYellowCards: number };
  hapticsSupported: boolean; hapticsEnabled: boolean; setHapticsEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  reducedMotion: boolean; setShowSubPicker: (value: boolean) => void; setShowTacticPicker: (value: boolean) => void;
}> = (props) => {
  const { quickSubReasons, openQuickSub, availableSubs, canSubstitute, done, touchline, triggerShout, managerSuspendedAtStart, edgeBar, triggerProtest, mySide, triggerCrowd, crowdShoutUsed, activeTacticName, quickMentality, projectedDiscipline, hapticsSupported, hapticsEnabled, setHapticsEnabled, reducedMotion, setShowSubPicker, setShowTacticPicker } = props;
  return (
    <div className="flex flex-col gap-1.5">
      {quickSubReasons.length > 0 && <button type="button" onClick={openQuickSub} data-testid="quick-sub-band" className="w-full min-h-[44px] bg-warn/15 border border-warn/60 text-warn rounded-xl px-3 text-[11.5px] font-bold text-left flex items-center gap-2" aria-label={`Hızlı değişiklik: ${quickSubReasons.join(', ')}`}><GameIcon id="alert" className="w-4 h-4 shrink-0" /><span>Hızlı Değişiklik · {quickSubReasons.join(' · ')}</span></button>}
      <div className="grid grid-cols-2 gap-1.5">
        <Btn variant="secondary" className="!min-h-[44px] !px-2 !text-[11px]" onClick={() => { setShowSubPicker(true); }} disabled={!canSubstitute} aria-label="Oyuncu değişikliği">Değişiklik · {availableSubs} hak</Btn>
        <Btn variant="secondary" className="!min-h-[44px] !px-2 !text-[11px]" onClick={() => { setShowTacticPicker(true); }} disabled={done}>Plan değiştir</Btn>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => triggerShout('pump')} disabled={done || managerSuspendedAtStart || touchline.pumpCooldown > 0} className="min-h-[44px] rounded-xl border border-warn/60 bg-warn/15 text-warn text-[10px] font-bold disabled:opacity-45 px-2 text-left" aria-label="Yüksek pres talimatı">
          <span className="flex items-center gap-1.5"><GameIcon id="press" className="w-3.5 h-3.5 shrink-0" />{touchline.pumpActive ? `Yüksek pres ${touchline.pumpRemaining}′` : 'Yüklenin'}{touchline.pumpCooldown > 0 ? ` · ${touchline.pumpCooldown}′` : ' · 15′'}</span>
          {touchline.pumpActive && edgeBar(touchline.pumpRemaining, 15)}
        </button>
        <button onClick={() => triggerShout('cool')} disabled={done || managerSuspendedAtStart || touchline.coolCooldown > 0} className="min-h-[44px] rounded-xl border border-info/60 bg-info/15 text-info text-[10px] font-bold disabled:opacity-45 px-2 text-left" aria-label="Tempoyu düşür talimatı">
          <span className="flex items-center gap-1.5"><GameIcon id="cool" className="w-3.5 h-3.5 shrink-0" />{touchline.coolActive ? `Kontrollü oyun ${touchline.coolRemaining}′` : 'Tempoyu düşür'}{touchline.coolCooldown > 0 ? ` · ${touchline.coolCooldown}′` : ' · 15′'}</span>
          {touchline.coolActive && edgeBar(touchline.coolRemaining, 15)}
        </button>
        <button onClick={triggerProtest} disabled={done || managerSuspendedAtStart || !touchline.protestAvailable} className="min-h-[44px] rounded-xl border border-special/60 bg-special/15 text-special text-[10px] font-bold disabled:opacity-45 px-2 text-left" aria-label="Aleyhte hakem kararına itiraz">
          <span className="flex items-center gap-1.5"><GameIcon id="speak" className="w-3.5 h-3.5 shrink-0" />{managerSuspendedAtStart ? 'Menajer cezalı' : touchline.protestCooldown ? `İtiraz · ${touchline.protestCooldown}′` : touchline.protestAvailable ? 'İtiraz et' : 'Karar bekleniyor'}</span>
        </button>
        <button onClick={triggerCrowd} disabled={done || mySide !== 'home' || crowdShoutUsed} className="min-h-[44px] rounded-xl border border-accent/60 bg-accent/15 text-accent text-[10px] font-bold disabled:opacity-45 px-2 text-left" aria-label="Tribünü ateşle">
          <span className="flex items-center gap-1.5"><GameIcon id="crowd" className="w-3.5 h-3.5 shrink-0" />{mySide !== 'home' ? 'Ev sahibi komutu' : crowdShoutUsed ? 'Tribün ateşlendi' : 'Tribünü ateşle'}</span>
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Hızlı zihniyet seçimi">
        {([['protect', 'Skoru koru', 'Skoru Koru'], ['balanced', 'Dengeli', 'Dengeli'], ['attack', 'Hücum', 'Hücum'], ['allin', 'Tam hücum', 'Tam Hücum']] as const).map(([key, label, tacticName]) => {
          const active = activeTacticName === tacticName;
          return <button key={key} onClick={() => quickMentality(key)} disabled={done || managerSuspendedAtStart} aria-pressed={active} className={`min-h-[44px] rounded-lg border text-[10px] font-bold disabled:opacity-45 ${active ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface text-primary'}`}>{label}</button>;
        })}
      </div>
      {projectedDiscipline.managerYellowCards > 0 && <div className="text-[10px] text-warn px-1 flex items-center gap-1.5"><span className="inline-block w-2 h-2.5 rounded-[1px] bg-warn" aria-hidden="true" />Menajer kartı: {projectedDiscipline.managerYellowCards}/2 — ikinci sarı sonraki maç tribünü demek.</div>}
      {managerSuspendedAtStart && <div className="text-[10px] text-warn px-1">Menajer tribünde: kenar komutları devre dışı.</div>}
      {/* İkincil ayar: ana komut ızgarasının dışında, sade bir satır. */}
      <div className="mt-1 border-t border-line/60 pt-1">
        <button type="button" role="switch" aria-checked={hapticsSupported && hapticsEnabled} aria-label="Maç haptikleri" disabled={!hapticsSupported} onClick={() => setHapticsEnabled((enabled) => { const next = !enabled; try { localStorage.setItem('m26_match_haptics', next ? 'on' : 'off'); } catch { /* storage optional */ } return next; })} className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-1.5 text-left text-[11px] text-secondary disabled:opacity-70">
          <GameIcon id="bell" className="w-3.5 h-3.5 shrink-0 text-muted" />
          <span className="flex-1">Haptikler {hapticsSupported ? (hapticsEnabled ? 'Açık' : 'Kapalı') : 'bu tarayıcıda desteklenmiyor'}{hapticsSupported && reducedMotion ? ' · Azaltılmış hareket ayarı titreşimi engelliyor' : ''}</span>
        </button>
      </div>
    </div>
  );
};
