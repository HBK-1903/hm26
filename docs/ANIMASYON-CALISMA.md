# Animasyon çalışma notları ve ödevler (canlı maç sahneleri)

Amaç: canlı maç sahnelerinin hareketini hem okunur hem inandırıcı yapmak. Bu belge, araştırma notlarını, sahnelere uygulanan ilkeleri, açık ödevleri ve kabul ölçütlerini tutar. Kod ve testler `tools/qa-animation-principles.ts` (`npm run qa:animation-principles`) ile izlenir.

## 1. Araştırma özeti

| Kaynak | Çıkarım |
|---|---|
| Wikipedia, "Twelve basic principles of animation" (https://en.wikipedia.org/wiki/Twelve_basic_principles_of_animation) | Anticipation: ana hareketten önce hazırlık. Slow in / slow out. Secondary action ana hareketi desteklemeli, onun yerine geçmemeli. |
| Adobe, "12 Principles of Animation" (https://www.adobe.com/creativecloud/animation/discover/principles-of-animation.html) | Penaltı atan oyuncu topa vurmadan önce ayağını geri alır: hazırlık hareketi somut örnek. Follow through: parçalar durduktan sonra da bir süre hareket eder. |
| Animation I, "The 12 principles" (https://swardson.com/unm/animation1/the12.php) | Hareket başında ve sonunda daha çok kare; ortada daha az. Overlapping action: parçalar farklı hızda. |
| shortfilmcentral, "12 principles... Complete Guide" (https://www.shortfilmcentral.com/what-are-the-12-principles-of-animation/) | Anticipation hareketi yavaşlatmaz, daha güçlü hissettirir. Ana hareket 1 sn ise hazırlık yaklaşık 0,3 sn. Squash: hacim sabit kalmalı. |
| Empire UI, "cubic-bezier in CSS" (https://empire-ui.com/blog/cubic-bezier-guide) | y değeri 1'in üstü overshoot, 0'ın altı anticipation üretir. Kısa sürelerde (200 ms altı) overshoot okunmaz. |
| handoff.design, "Understanding cubic-bezier" (https://handoff.design/css-animation/cubic-bezier-easing/) | Yalnızca `transform` ve `opacity` animasyonu (layout tetiklemez). Reduced motion için süreyi 0,01 ms'ye indirmek yerine hareketi kaldırmak. |
| impeccable motion-design (https://github.com/almeidamarcell/impeccable/blob/main/source/skills/frontend-design/reference/motion-design.md) | Süre tablosu: geçiş 100–300 ms, giriş 300–500 ms, çıkış girişin ~%75'i. `ease` yerine ease-out/ease-in. Bounce ve elastik efektlerden kaçın. |
| Avclub, NBC futbol grafikleri (https://www.avclub.com/everybody-was-excited-about-nbc-s-updated-football-grap-1798275389) | Yayın grafiği: küçük hazırlık hareketi büyük hareketi önceler; yavaş giriş-çıkış ağırlık hissi verir; dikkat tek bir hareketle yönlendirilir (staging). |
| HSM University, "Motion graphics basics" (https://hsmuniversity.org/ca/course/cre-230-graphic-design-for-social/lesson-10-motion-graphics-basics) | Aynı anda tek ana hareket; kalıcı öğeler yumuşak taşınır, yeni öğeler solarak girer. |

## 2. Sahnelere uygulanan ilkeler (Tur 131c)

| İlke | Uygulama | Dosya |
|---|---|---|
| Anticipation | Kol kaldırma: kol 46° geride bekler, sonra süpürür (`moment-arm-raise`). Kurtarış: kol geri çekilir (`moment-reach`, +10°). | `liveMoment.css` |
| Follow through | Kol kaldırmanın sonunda −6°'ye aşar, +2°'ye yerleşir. | `liveMoment.css` |
| Squash & stretch | Gol sevinci: çömelme (1,04 × 0,94), havada uzama (0,97 × 1,05), iniş. Pivot ayaklar. Yalnız gol pozunda (`live-moment__hop`). | `liveMoment.css`, `momentArt.tsx` |
| Staging | Sevinç zıplaması tek ana hareket; başka hareketler gol anında değil. | `LiveMoment.tsx` |
| Dive ve strike | Kaleci dalışı CSS animasyonu (`moment-dive`: −10° windup, 62° atılış, 56° yerleşme; pivot kalça); son poz taban dönüşüm olarak tanımlı, reduced motion'da da dalış kalır. Vuran oyuncu hazırlık duruşu (−6°). | `liveMoment.css`, `momentArt.tsx` |
| Reduced motion | Mevcut `.live-moment * { animation:none }` kuralı yeni animasyonları da kaldırır. | `liveMoment.css` |

Uygulanmadı ve bilerek bırakıldı: ana hareketi bozan ikincil hareket; animasyon sırasında "bounce" veya elastik efekt.

## 3. Ödevler (kabul ölçütleriyle)

| No | Ödev | Durum | Kabul ölçütü |
|---|---|---|---|
| Ö1 | Kaleci dalışını CSS animasyonuyla yap (şu an statik dönüş). | Tamam (Tur 131d) | Dalış 0,9 sn içinde, windup +10°, pivot kalça; `qa:animation-principles` yeni kontrolle geçer. |
| Ö2 | Korner topu görünürlüğü (r=6 küçük). | Tamam (Tur 132G) | Top çapı 12 birim: 320 px genişlikte ~10 px, 4 px eşiğinin üzerinde (hesap, viewBox 360 üzerinden). Readability 58/58 korunur. |
| Ö3 | Değişiklik sahnesinde tek ana hareket (tabelanın kayması, oyuncular dönmesin). | Tamam (Tur 132G) | Ana hareket: tabela geçişi (`moment-sub`). Sahne genelindeki kamera itmesi kaldırıldı. İkincil: tabela ışıkları (`moment-lamp`). Stadyum ambiyansı (`moment-light`, `moment-scarf`) arka plan olarak sayılmadı. Oyuncular dönmez. `qa:animation-principles` 53/53. |
| Ö4 | Gol konfetisi 1,9 sn (istisna listesinde). | Tamam (Tur 132G): 1,5 sn | Süre 1,5 sn'ye indirildi, istisna listesi kaldırıldı. Görsel karşılaştırma (`analysis-tur132/G/confetti-{old,new}-*.png`) sonuç vermedi: parçalar kadrajın dışında ya da tribünle aynı yeşil tonda. Karar süre ve genel kuraldan geliyor, görsel kanıtla değil. |
| Ö5 | Kare testi: belirli zamanlarda ekran görüntüsü alıp hareket fazlarını doğrula (`analysis-tur131/frames/`). | Tamam (Tur 131e, 132D) | Her ana animasyon için en az bir ara kare: anticipation, ana hareket, yerleşme. |

## 4. Öğrenilen kurallar (kendime)

1. Hazırlık hareketini ana hareketin %15–30'u kadar tut; uzun tutarsan gecikme hissi verir.
2. Overshoot'u yalnızca yerleşme aşamasında kullan ve küçük tut (birkaç derece).
3. CSS `transform` niteliği SVG `g` üzerinde sabit `translate`'i ezer; animasyonu iç gruba koy.
4. Her yeni animasyon için `qa:animation-principles` kontrolüne bir satır ekle.
5. Reduced motion davranışını her animasyon için kontrol et (kaldırma, hareket yerine durum değişikliği).

## 5. Kare kare: top uçuşları (Tur 131e)

Top artık sahne sahne hareket ediyor. Her uçuş animasyonla (`liveMoment.css`), ölçümle (`tools/e2e-animation-frames.mjs`) ve ekran görüntüsüyle (`analysis-tur131/filmstrip/`) doğrulanıyor.

| Sahne | Hareket | Gecikme / bekleme | Ölçüm |
|---|---|---|---|
| Gol (`goal`) | Ayak hizasından kaleye; 40 → 0 birim, ölçek 1,15 → 0,8, 520° dönüş, ağa değince 3 birim geri sekme | 150 ms gecikme (vuruş öncesi) | sürekli: en büyük adım 6,1 px (yol 38 px); yerleşme 760 ms |
| Kurtarış (`save`) | Sağ üstten kaleciye; sapma sonrası aşağı ve sola düşüş, 330° dönüş | 200 ms gecikme (kurtarış halkası 350 ms'de) | sürekli: en büyük adım 8,7 px (yol 91 px) |
| Korner (`corner`) | Köşe bayrağından kutuya kavis; 720° dönüş | 200 ms gecikme + 360 ms hazırlık (toplam 560 ms bekleme) | sürekli: en büyük adım 6,8 px (yol 96 px); yerleşme 1180 ms |

**Karşılaştırma (gol şutu):** Uçuşun orta anında top, yolunun %91'ini almış (`ease-out`, `cubic-bezier(.2,.7,.3,1)`). Düz (`linear`) bir hareket aynı noktada %50 olurdu. Seçilen eğri şutu ayaktan hızlı çıkarıp yumuşak indiriyor. Bu, gerçek bir vuruşun ilk hızını taklit ediyor; düz hareket ise makine gibi görünürdü (research: Disney "slow in/out", Empire UI: ease-out girişler).

**Ölçüm yöntemi:** Animasyonlar `document.getAnimations()` ile duraklatılıyor, her 20 ms'de `currentTime` ayarlanıyor ve topun CSS `transform` matrisindeki öteleme (`e`, `f`) okunuyor. Bounding box kullanılmadı: dönen top ve gölge elipsi merkezi kaydırıyor (bunu ilk denemede gördüm ve düzelttim).

**Ters yönde öğrenilenler:**
- `updateTiming({ easing })` anahtar kare başına eğriyi değiştirmiyor. Karşılaştırmayı bu yöntemle yapmak yanıltıcıydı; düz eğri için teorik değer (0,5) kullanıldı.
- Tek süreçli Chromium'da (CI) ikinci bağlam açılınca tarayıcı kapanıyor; tek sayfa kullanılıyor.
- Korner beklemesi 560 ms ölçüldü: 200 ms gecikme ve 360 ms hazırlık toplamı. Kontrol bu toplamı bekliyor; yanlış görünen 1100 ms penceresi ise ölçüm penceresinin sınırıydı, animasyonun değil.

## 6. Ödevlerin güncel durumu

| No | Ödev | Durum |
|---|---|---|
| Ö1 | Kaleci dalışı CSS animasyonu | Tamam (Tur 131d) |
| Ö2 | Korner topu görünürlüğü | Tamam (132G) |
| Ö3 | Değişiklik sahnesinde tek ana hareket | Tamam (132G) |
| Ö4 | Gol konfetisi süresi | Tamam (132G, 1,5 sn) |
| Ö5 | Kare testleri | Tamam (Tur 131e): üç top uçuşu, sürekli hareket ve hazırlık ölçümleri |
| Ö6 | Penaltı topu uçuşu | Tamam (132D) |
| Ö7 | Gol kare fazlarının ekran görüntüsü karşılaştırması (önce/sonra) | Tamam (131) |

## 7. Öğrenilen kurallar (ek)

6. Animasyon ölçümünde konum için bounding box değil, transform matrisi kullan. Dönen nesnelerde bounding box kayar.
7. Yumuşaklığı tek bir "sürekli adım" eşiğiyle değil, uçuş yoluna oranla ölç (`maxStep < 0.45 × yol`).
8. Karşılaştırma yapacaksan iki eğriyi gerçekten ayrı ayrı uygula; ya da teorik değeri açıkça belirt.


## 7. Tur 132G: penaltı kamerası, sonuç sırası, değişiklik sahnesi

- **Kamera (D):** Penaltı sahnesinde kamera yerleşmesi 2,4 sn'den 1,4 sn'ye indi; top 1,23 sn'de yerleşiyor, çerçeve de o sırada duruyor.
- **Sonuç sırası (D):** Penaltı sonucu (`GOL`, `KURTARIŞ`, …) ve VURAN/KALECİ satırı topun yerleşmesinden sonra opacity ile açılıyor (1,3 sn gecikme, 0,3 sn geçiş). Ölçüm: 1,0 ve 1,2 sn'de opacity 0; 1,5 sn'de 0,84; 1,8 sn'de 1. Reduced motion'da son durum hemen görünür.
- **Değişiklik sahnesi (Ö3):** Sahne genelindeki kamera itmesi kaldırıldı; tek ana hareket tabela geçişi, ikincil hareket tabela ışıkları.
- **Konfeti (Ö4):** 1,9 → 1,5 sn; `qa:animation-principles` istisnası kaldırıldı.
- **Kanıt:** `analysis-tur132/G/` (konfeti eski/yeni, penaltı sonuç zamanlaması).

## 8. Tur 134: "AI slop" incelemesi ve figür yapısı

**Ne görüldü (1500 ms kareleri, `analysis-tur133/art/`):**
- Gövde kalın, yuvarlatılmış bir kutuydu: omuz ve bel hattı yoktu, alt kısım yuvarlaktı.
- Gövdenin arkasındaki takım renkli iki elips "ışık havuzu" olarak duruyordu; genel bir parıltı gibi okunuyordu.
- Kontur (5 birim siyah) figürü ağırlaştırıyordu; kollar düz çubuk, eller büyük daireydi.
- Kafa gövdeye bağlı değil gibi üstte yüzüyordu.

**Yapılan:** Gövde yeniden çizildi (omuz eğimi, bel, düz etek, V yaka, göğüs çizgisi). Halo elipsleri kaldırıldı. Gövde konturu 5 → 3 birim. Kol ve el kalınlıkları ~%25 inceltildi. Yaka ve etek çizgisi forma renginde.

**Hâlâ açık (sonraki tur):** Figür hâlâ geometrik bir kukla. Bacak yok (kamera açısında orta planda gizli), kol eklemleri tek parça. Bu kalıntılar tek tek düzeltilmeden bırakıldı; yeni bir "kafa-gövde-kol" modeli ayrı bir tur olarak ele alınacak.

**Animasyon yapısı (gözden geçirme):**
- Her sahne tek ana hareket taşır (kamera, kol, top). Kamera ile kol aynı anda hareket etmez.
- Sürelerin tümü 1,5 s'nin altında; konfeti 1,5 s'ye indirildi.
- Sonuç metni (gol/kurtarış) hareket bittikten sonra görünür; kaydırma değil opaklık geçişi kullanılır.
- Sadece `transform` ve `opacity` animasyonları; azaltılmış hareket modunda son durum gösterilir.
