// HM26 — Canlı maç olay akışı (LiveMatch.tsx'ten taşındı; davranış değişmedi).
// Sunum bileşeni: gösterilen olayları ve oyuncu tepki satırlarını listeler; role="log" aria-live="polite"
// ile ekran okuyucuya yeni satırları duyurur. Durum (olay listesi, tepkiler, duraklama) çağıran ekrandan gelir.
import React, { forwardRef } from 'react';
import type { DemoMatchEvent } from '../../store/game';
import { isConfirmedGoal } from '../../engine/matchPresentation';

export interface LiveEventFeedProps {
  /** Gösterilen olaylar (en yeni sonda); yalnız son 40 satır çizilir. */
  events: DemoMatchEvent[];
  /** events ile aynı indekste oyuncu tepkisi canlandırma metni (yoksa boş). */
  touchlines: (string | null | undefined)[];
  /** Yayında gösterilen olay sayısı; 0 iken "Yayın bağlanıyor" mesajı çıkar. */
  shownCount: number;
  done: boolean;
  paused: boolean;
}

export const LiveEventFeed = forwardRef<HTMLDivElement, LiveEventFeedProps>(function LiveEventFeed(
  { events, touchlines, shownCount, done, paused },
  feedRef,
) {
  return (
  <div ref={feedRef} className="h-full w-full overflow-y-auto no-scrollbar" role="log" aria-live="polite" aria-label="Maç olay akışı">
    <div className="space-y-1.5">
      {events.slice(-40).map((e, i) => (
        e.kind === 'coach' ? (
          <div key={`${e.minute}-${i}`} data-coach-note className="flex gap-2 text-[12px] leading-snug m26-in bg-info/10 border border-info/40 rounded-lg px-2.5 py-2">
            <span className="num shrink-0 w-8 text-info font-bold">{e.minute}'</span>
            <span className="flex-1">
              <span className="inline-block text-[8.5px] font-black tracking-wider bg-info/25 text-info rounded px-1 py-px mr-1.5 align-middle">TD</span>
              <span className="text-primary/95 align-middle">{e.text}</span>
            </span>
          </div>
        ) : (
        <div key={`${e.minute}-${i}`} className={`flex gap-2 text-[12px] leading-snug m26-in ${isConfirmedGoal(e) ? 'bg-amber/15 border border-amber/50 rounded-lg px-2 py-1.5' : e.kind === 'half' ? 'text-muted' : ''}`}>
          <span className={`num shrink-0 w-8 ${isConfirmedGoal(e) ? 'text-amber font-bold' : 'text-muted'}`}>{e.minute}'</span>
          <span className={`flex-1 ${isConfirmedGoal(e) ? 'text-amber font-bold' : e.kind === 'save' ? 'text-info' : e.kind === 'card' ? 'text-warn' : e.kind === 'var' ? 'text-special' : 'text-primary/90'}`}>
            {e.text}
            {touchlines[Math.max(0, events.length - 40) + i] && <span className="block mt-1 text-secondary font-normal text-[11px]">
              Oyuncu tepkisi · canlandırma: “{touchlines[Math.max(0, events.length - 40) + i]}”
            </span>}
          </span>
        </div>
        )
      ))}
      {shownCount === 0 && <div className="text-muted text-[11.5px] italic px-1 py-2">Yayın bağlanıyor — ilk gelişme bir dakika içinde akışa düşer…</div>}
      {!done && !paused && shownCount > 0 && <div className="text-muted text-[11px] italic px-1">…canlı yayın devam ediyor</div>}
    </div>
  </div>
  );
});
