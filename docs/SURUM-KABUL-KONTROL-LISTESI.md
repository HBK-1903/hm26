# HM26 — Sürüm Kabul Kontrol Listesi

Bu liste, bir sürümün yayına alınmadan önce **otomatik kapıların** ve **cihaz üstünde elle yapılan kabul
kontrollerinin** tek yerde toplanmasını sağlar. Otomatik kapılar tarayıcı ve motor davranışını doğrular; elle
kontroller ise gerçek cihaz, tarayıcı ve erişilebilirlik ortamlarını kapsar. Otomatik testler elle kontrolün yerini
tutmaz.

## 1. Otomatik kapılar (zorunlu)

| Kapı | Komut | Beklenen |
|---|---|---|
| Derleme + tip kontrolü + SW manifesti | `npm run build` | çıkış 0 |
| Paket bütçesi | `node tools/qa-bundle-budget.mjs` | `PAKET-BÜTÇESI: 6/6`; Phaser soğuk açılışta yüklenmiyor |
| Soğuk açılış (tarayıcı) | `node tools/e2e-cold-start.mjs` | 4/4 (ölçümler bilgi amaçlı) |
| Orta sınıf emülasyonu | `npm run qa:cold-start:midrange:browser` | 4/4; splash 20 sn içinde |
| Hızlı smoke (sıralı) | `npm run qa:smoke:browser` | altı tarayıcı testi sırayla geçer |
| Hızlı sonuç → maç raporu (tarayıcı) | `node tools/e2e-quick-report.mjs` | 11/11 |
| Yedek hatırlatıcısı (saf mantık) | `npx tsx tools/qa-backup-reminder.ts` | 10/10 |
| Yedek hatırlatıcısı (tarayıcı) | `node tools/e2e-backup-reminder.mjs` | 9/9 |
| İlk maç özetleri (saf mantık) | `npx tsx tools/qa-first-plan-summary.ts` | 6/6 |
| İlk plan özetleri + sürüm notu kuralı (tarayıcı) | `node tools/e2e-first-plan-summary.mjs` | 11/11 |
| Tam regresyon | `npm run qa:all` | tüm aşamalar PASS (son raporu `QA-AUTOMATION-LATEST.md` içinde) |

Tam regresyon yaklaşık bir saat sürer ve aşamalar sırayla çalışır. Bir aşama FAIL verirse rapordaki çıktı
o aşamanın hata nedenidir; "zaman aşımı" ile "ürün hatası" ayrı sınıflanmalıdır.

### Ölçüm sonuçları (emülasyon, bu ortamda)

| Profil | Splash'a kadar | FCP | LCP | DCL | JS aktarımı |
|---|---|---|---|---|---|
| Masaüstü (yerel önizleme) | 163 ms | 132 ms | 132 ms | 58 ms | 207,8 KB (tek giriş dosyası) |
| Orta sınıf emülasyonu (CPU 4×, 12 Mbps, 150 ms gecikme) | 1016 ms | 688 ms | 908 ms | 528 ms | 207,8 KB |

Bu değerler gerçek telefon ölçümü değildir; yalnızca regresyon yönünü gösterir. Gerçek cihaz değerleri aşağıdaki elle kabul maddelerinde kaydedilir.

## 2. Gerçek cihaz ve tarayıcı kabulü (elle)

Her madde için cihaz, işletim sistemi ve tarayıcı sürümü not edilir.

- [ ] **iOS Safari (iPhone, dar ekran):** ilk açılış, ilk kariyer, Merkez → Maç Merkezi → hızlı sonuç → "Maç raporu" akışı; yatay taşma yok.
- [ ] **iOS Ana Ekran uygulaması:** Safari'de oluşturulan kariyerin ayrı kayıt olduğu uyarısı görünür; yedek dışa aktarma ve içe aktarma çalışır.
- [ ] **Android Chrome (orta sınıf):** ilk açılış süresi gözlemi (splash'a kadar), canlı maç açılışı (saha animasyonunun gecikmesi kabul edilebilir mi).
- [ ] **Düşük bellek:** arka plana alıp geri dönme sonrası kayıtlı canlı maç "son güvenli noktadan" devam ediyor.
- [ ] **Yavaş ağ (3G simülasyonu):** ilk açılış kabul edilebilir sürede splash'a ulaşıyor; hata durumunda yükleme ekranı hata sınırıyla çıkıyor.
- [ ] **Çevrimdışı ilk açılış:** uygulama bir kez açıldıktan sonra ağ kapalıyken açılıyor ve Kadro/Taktik/Piyasa/İstatistik ekranları yükleniyor.
- [ ] **Özel/gizli sekme:** kayıt yazma hatası kullanıcıya anlaşılır bir yedek yolu veriyor (sessiz kayıp yok).
- [ ] **Ekran okuyucu (VoiceOver / TalkBack):** Merkez, Maç Merkezi ve hızlı sonuç ekranında düğme adları ve durum metinleri okunuyor; iletişim kutuları odak tuzağına düşmüyor.
- [ ] **Yedek hatırlatıcısı:** eski yedek işaretinde Merkez'de hatırlatma görünüyor; dışa aktarma sonrası kayboluyor. Tarayıcı indirmenin diskte tamamlandığını doğrulayamaz; dosyanın açılabildiği bir kez elle denenir.
- [ ] **Sürüm ve tanılama:** Ayarlar → Tanılama'daki sürüm, derleme kimliği ve kayıt şeması, yayınlanan build ile aynı.

## 3. Yayın sonrası izleme

- [ ] Canlı adreste Ayarlar → Tanılama'daki derleme kimliği, yayımlanan commit kısa karmasıyla eşleşiyor.
- [ ] Service worker güncellemesi sonrası ilk açılışta eski önbellek temizleniyor (Tanılama'da aktif `sw-cache` adı güncel).
- [ ] Hata raporu ve konsol hatası oranı ilk 48 saat izleniyor.

## 4. Kapsam dışı (bu listede yok)

- Bulut eşitleme ve çapraz cihaz kayıt (ürün kararı: yapılmayacak).
- Derleme tarihi gösterimi (derleme ortamının saati güvenilir değil; kimlik olarak git karması kullanılır).
