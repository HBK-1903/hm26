import React from 'react';

/**
 * Phaser saha paketi (dinamik chunk) yüklenemediğinde gösterilen salla/boş saha.
 * Maç motoru ve akış saha görselinden bağımsızdır; kullanıcı maçı oynayıp bitirebilir.
 * `onRetry` verilirse oyuncu sahayı yeniden başlatabilir (otomatik geri dönüş yoktur).
 */
export function PitchFallback({ onReady, onRetry }: { onReady?: (available: boolean) => void; onRetry?: () => void }) {
  React.useEffect(() => { onReady?.(false); }, [onReady]);
  return (
    <div className="w-full h-full min-w-full flex items-center justify-center bg-[#234d32] text-[#cfe3d4]" data-testid="pitch-fallback">
      <div className="text-center px-4">
        <div className="w-16 h-16 mx-auto mb-2 rounded-full border-2 border-[#55765d] flex items-center justify-center text-2xl" aria-hidden>⚽</div>
        <p className="text-[11px] font-bold tracking-wide">Saha animasyonu yüklenemedi</p>
        <p className="text-[10px] text-[#9db8a4] mt-1">Maç akışı ve istatistikler normal şekilde devam eder</p>
        {onRetry && <button type="button" onClick={onRetry} className="mt-2 min-h-touch rounded-lg border border-[#55765d] px-3 text-[10px] font-bold text-[#fff8e5]">Sahayı yeniden başlat</button>}
      </div>
    </div>
  );
}
