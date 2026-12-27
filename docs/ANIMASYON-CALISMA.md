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
| Ö2 | Korner topu görünürlüğü (r=6 küçük). | Açık | Top sahnede 4 px'ten büyük; readability 58/58 korunur. |
| Ö3 | Değişiklik sahnesinde tek ana hareket (tabelanın kayması, oyuncular dönmesin). | Açık | Hareket sayısı sahne başına 1 ana + en fazla 1 ikincil. |
| Ö4 | Gol konfetisi 1,9 sn (istisna listesinde). | Açık | Süre 1,5 sn'ye düşürülebilir mi, görsel olarak karşılaştır. |
| Ö5 | Kare testi: belirli zamanlarda ekran görüntüsü alıp hareket fazlarını doğrula (`analysis-tur131/frames/`). | Kısmen (gol karesi) | Her ana animasyon için en az bir ara kare: anticipation, ana hareket, yerleşme. |

## 4. Öğrenilen kurallar (kendime)

1. Hazırlık hareketini ana hareketin %15–30'u kadar tut; uzun tutarsan gecikme hissi verir.
2. Overshoot'u yalnızca yerleşme aşamasında kullan ve küçük tut (birkaç derece).
3. CSS `transform` niteliği SVG `g` üzerinde sabit `translate`'i ezer; animasyonu iç gruba koy.
4. Her yeni animasyon için `qa:animation-principles` kontrolüne bir satır ekle.
5. Reduced motion davranışını her animasyon için kontrol et (kaldırma, hareket yerine durum değişikliği).
