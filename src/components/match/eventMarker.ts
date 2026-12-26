// HM26 — Kritik maç olayının türü: metin + ikon + ton (yalnız renk değil).
// Kayıtlı olayı yalnız yorumlar; sıradan anlatım satırları işaretsiz kalır, olay metni değişmez.
import type { DemoMatchEvent } from '../../store/game';
import { isConfirmedGoal, isRedCard, isYellowCard } from '../../engine/matchPresentation';

export type EventMarkerTone = 'goal' | 'yellow' | 'red' | 'card' | 'var' | 'injury' | 'treatment' | 'sub';
export interface EventMarker { label: string; icon: string; tone: EventMarkerTone }

export function eventMarker(event: DemoMatchEvent | null | undefined): EventMarker | null {
  if (!event) return null;
  switch (event.kind) {
    // İptal edilen gol onaylı gol gibi işaretlenmez.
    case 'goal': return isConfirmedGoal(event) ? { label: 'GOL', icon: 'ball', tone: 'goal' } : null;
    case 'card':
      if (isRedCard(event)) return { label: 'KIRMIZI KART', icon: 'cardR', tone: 'red' };
      if (isYellowCard(event)) return { label: 'SARI KART', icon: 'cardY', tone: 'yellow' };
      // Rengi kayıtlı olmayan eski kart olayına renk uydurulmaz.
      return { label: 'KART', icon: 'whistle', tone: 'card' };
    case 'var': return { label: 'VAR', icon: 'eyes', tone: 'var' };
    case 'injury': {
      // Aynı tür, tedavi bekleme ve oyuna dönüş satırlarını da taşır; onlar yeni sakatlık değildir.
      const started = event.anim?.eventType === 'injury' || (event.text ?? '').toLocaleLowerCase('tr-TR').includes('sakatl');
      return started ? { label: 'SAKATLIK', icon: 'medical', tone: 'injury' } : { label: 'TEDAVİ', icon: 'medical', tone: 'treatment' };
    }
    case 'sub': return { label: 'DEĞİŞİKLİK', icon: 'swap', tone: 'sub' };
    default: return null;
  }
}
