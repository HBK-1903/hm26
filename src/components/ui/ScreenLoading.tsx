// HM26 — Route-seviye tembel ekran yükleme durumu ve kurtarılamayan chunk yedeği.
import React from 'react';

export const ScreenLoading: React.FC = () => (
  <div role="status" aria-live="polite" className="h-full flex items-center justify-center p-6 text-center text-muted text-[12px]">
    Ekran yükleniyor…
  </div>
);

/** lazyWithRecovery tek otomatik yeniden yüklemeden sonra da başarısız olursa bu yedek görünür. */
export const ScreenChunkFallback: React.FC = () => (
  <div role="alert" className="h-full flex flex-col items-center justify-center p-6 text-center">
    <p className="text-primary font-bold text-[14px]">Bu ekran şu anda açılamadı.</p>
    <p className="text-secondary text-[12px] mt-1 leading-snug">Bağlantını kontrol edip sayfayı yenile. Kariyerin kayıtlı kalır.</p>
    <button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-touch px-4 rounded-xl bg-amber text-on-accent font-bold text-[13px]">Sayfayı yenile</button>
  </div>
);
