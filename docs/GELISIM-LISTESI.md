# Geliştirme listesi

Bu belge, sonraki geliştirme işlerinin sıralı listesini tutar. Her madde için uygulamadan önce kısa bir plan yazılır ve onaylanır. Uygulanan her madde `TEST-DEFTERI.md`'ye kaydedilir.

Durum: **Tur 126 uygulaması yapıldı** (aşağıdaki "Uygulama durumu" bölümüne bakın).

## Uygulama durumu (Tur 126)

**Karar:** Potansiyel yumuşak tavandır. Antrenmanla aşılabilir; aşıldıkça gelişim zorlaşır.

| No | Durum | Not |
|---|---|---|
| P1 | Uygulandı | `src/data/training.ts`: potansiyel üstünde çarpan (1–2 puan 0,5; 3+ puan 0,25), yüksek özelliklerde azalan getiri (70/80/90 eşikleri). Potansiyel aşılınca haftalık metinde not. Haftalık rng çağrı sayısı değişmez. |
| P3 | Uygulandı | `src/data/ageCurve.ts` (yeni): kanat 29, bek ve OO 30, stoper 32; kaleci 32 (kaynaklı orta değer: oynama süresi ~31, etki zirvesi 33), diğerleri 31 (eski davranış). Sezon sonu düşüşü `seasonSim.ts`'te bu fonksiyonla. |
| P4 | Uygulandı | `src/data/gen.ts` `genAcademyDay`: potansiyel 8+2·seviye ±4 aralığında, tohumla belirlenir. Kayıt şeması değişmez. |
| E1 | Uygulandı | `tools/qa-match-calibration.ts` (`qa:match-calibration`): hedef ve toleranslar, bilgi amaçlı; çıkış kodu varsayılan 0. |
| E4 | Kısmen | Aynı araçta Poisson kıyası (varyans/ortalama, 0-0 beklentisi). Dixon-Coles uyumu yapılmadı. |
| P2 | Uygulandı (Tur 127) | `src/data/ageCurve.ts` `playGrowthFactor`/`seasonGrowthAmount`: 24 yaş altı oyuncunun sezon sonu gelişimi, sezondaki başlangıç sayısına göre 0,6 (0 başlangıç) – 1,0 (30+ başlangıç). Dakika verisi yok; yalnızca `playerStats.apps` (AI maçlarında ilk 11) kullanılır, yedek girişler sayılmaz. Potansiyel tavanı ve zar sırası değişmez. |
| P5 | Ertelendi | Profesyonellik özelliği kayıt şemasını değiştirir; geçiş (migration) planı gerekir. |
| E2 | Ertelendi | Korner ve faul için negatif binom ve dışarı giden şuttan korner `MatchRuleset` sürümü gerektirir; motor kararı gerekir. |
| E3 | Ertelendi | Olasılık faktörlerini trace'e yazmak motor çekirdeğinde büyük değişiklik; ayrı tasarım gerekir. |
| E5 | Ertelendi | Maç içinde performans varyansı motor değişikliğidir ve `MatchRuleset` sürümü gerektirir. |

**Etkilenen kayıt:** Sezon altın özeti (`tools/golden/season-sim.json`) P1, P3, P4 (Tur 126) ve P2 (Tur 127) nedeniyle bilinçli olarak yeniden kaydedildi.

## Öncelik ve odak

Seçilen odak: **oyuncu gelişimi ve kadro**. Diğer alanlar sırada bekler.

## 1. Oyuncu gelişimi ve kadro (odak)

- **G1. Antrenman–gelişim bağı.** `src/data/training.ts` ile yaş eğrisi (`ageCurve`, `src/data/gen.ts`) arasındaki ilişkiyi netleştirmek. Hangi antrenmanın hangi özelliği ne kadar geliştirdiğini oyuncuya göstermek.
- **G2. Potansiyel ve gelişim farkı.** Aynı yaştaki iki oyuncunun gelişim hızını etkileyen faktörler: kulüp akademisi, antrenör, oynama süresi. Bunlar açıklanabilir olmalı.
- **G3. Akademi–ana kadro geçişi.** `src/data/academy.ts` üzerinden gelen genç oyuncunun dakika kazanmasının gelişimini hızlandırması.
- **G4. Pozisyon uyumu.** Oyuncunun asıl mevkisi dışında oynatıldığında performans düşüşünün görünür olması.
- **G5. Kadro derinliği uyarıları.** Sakatlık ve kart cezası sonrası boş kalan pozisyonların gösterilmesi.
- **G6. Değerli oyuncu görünürlüğü.** Piyasa değeri yüksek ama gelişmeyen ve düşük değerle başlayıp değer kazanan oyuncuların ayrıca gösterilmesi.
- **G7. Oyuncu memnuniyeti.** İlk 11'de olmamanın ve dakika dağılımının etkisi.

## 2. Maç motoru

- **M1. Müdahale ile faulün ayrılması ve top dışarı çıkış terminali.** `docs/MATCH-ENGINE-V9-PLAN.md`'deki açık konu. Sahadaki animasyon ve olay metinleri bu boşlukta tutarsız kalabiliyor.
- **M2. Oyuncunun canlı müdahalesinin etkisini ölçmek ve güçlendirmek.** Önce Monte Carlo ile ölçüm, sonra oyun durumuna tepki veren seçenekler.
- **M3. Eski motor bağımlılıklarının temizlenmesi.** `src/engine/engine.ts` ve `adapter.ts` hâlâ bileşenler, store ve `LiveMatch.tsx` tarafından kullanılıyor. Oyun davranışı değişmez; determinizm testi (288/288) korur.

## 3. Maç animasyonu tutarlılığı

- Her animasyonun bir motor olayına karşılık geldiğini otomatik test etmek.
- Kritik anların (kırmızı kart, penaltı, gol) tek bir ortak listede toplanması; yavaşlatma ve yakın plan aynı listeyi kullansın.
- `PRESENTATION_DELAY_MS` değerlerinin hız ayarlarıyla uyumunun kontrolü.

## 4. Transfer ve piyasa

- Pazarlık sonuçlarının ve sebeplerinin oyuncuya açıklanması (`src/data/transferNegotiation.ts`).
- Piyasa değeri formülünün (`playerValue`, `src/data/gen.ts`) gerçek transfer fiyatlarıyla tutarlılık testi.
- Kulüp bütçesi, maaş ve transfer kararlarının birbirini daha net etkilemesi.

## 5. Kulüp ve ekonomi

- Yönetim kurulu, bütçe ve taraftar kararlarının sezon sonundaki sonuçlarının daha net ölçülmesi (`src/data/boardBudget.ts`, `src/data/culture.ts`).

## 6. Kalite ve test altyapısı

- Her yeni sistem için sözleşme testi: girdi, çıktı ve kayıt geçişi.
- CI süresinin (yaklaşık 43–48 dakika) ve zamanlamaya duyarlı testlerin kırmızı kalmasının azaltılması.

## Kapsam dışı (şimdilik)

- Gerçek lig verisine uydurma. Oyun kendi tasarımını izler.
- Mevcut kayıtların yeniden simüle edilmesi.
