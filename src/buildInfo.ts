// HM26 — Derleme kimliği: sürüm numarası + build sırasında alınan kaynak kodu kimliği (git kısa karması).
// Tarih bilerek yok: derleme ortamının saati güvenilir değil.
// Vite `define` ile enjekte edilir (vite.config.ts). Test/araç ortamında tanımsızsa yedek değer kullanılır.
import { APP_VERSION } from './version';

export const BUILD_ID: string = typeof __HM26_BUILD__ === 'string' && __HM26_BUILD__.length > 0 ? __HM26_BUILD__ : 'geliştirme';

/** Tanılama için tek satırlık kimlik; destek mesajlarında ve Ayarlar'da gösterilir. */
export const BUILD_LABEL = `Sürüm ${APP_VERSION} · derleme ${BUILD_ID}`;
