# Maç motoru v9 — possession terminal ve sunum planı

Bu belge, possession izine eklenen **transient** `terminal` alanının kurallarını ve dört fazlık uygulama durumunu tutar. Motor kararları, deterministik maç çekirdeği, kayıt şeması ve `actions` şekli değişmez.

## Kurallar

- Terminal yalnızca motorun zaten verdiği kararlardan okunur. Motora RNG çağrısı eklenmez.
- Motorda olmayan köşe, yükseklik veya top yörüngesi uydurulmaz.
- Geçersiz terminal yalnızca terminali düşürür; possession zinciri oynamaya devam eder (`validPossessionTrace`).
- Terminal bölgesi trace'in son bölgesi olmalı; `fromId` zincirin son `toId`'siyle eşleşmeli.
- `overturned` yalnızca `goal` şut sonucu için geçerlidir.
- Kapsam dışı: motor müdahale (interception) ile tackle'ı ayırmaz ve out-of-play terminali üretmez; bu türler temsil edilmez.

## Fazlar

| Faz | Kapsam | Durum |
|-----|--------|-------|
| 1 | `possessionTrace.ts` terminal tipi ve doğrulama; `simulation.ts` içinde okunan `shotFacts`; `qa-possession-terminal` (13/13) | Tamamlandı |
| 2 | `pitch-ai.ts` blok kayması (topa yakın kanat ~9–14 birim), baskı (en yakın iki oyuncu), `spacePresentationTargets` ayrıştırma; yalnız sunum | Tamamlandı (`qa-pitch-presentation` 7/7) |
| 3 | `pitchPresentation.ts` `pitchTerminalCue`; `pitchScene.ts` savunma halkası (kazanan rakip), blok patlaması ve halkası (engelleyen), faul işareti; azaltılmış harekette durağan işaret | Tamamlandı (`e2e-possession-terminal` 9/9) |
| 4 | Bu belge | Tamamlandı |

## Doğrulama özeti

- Motor determinizmi: `tools/qa-engine-determinism.ts` 288/288 (temel: `tools/engine-determinism-baseline.json`).
- Terminal iz kuralları: `tools/qa-possession-terminal.ts` 13/13.
- Sunum saf kuralları: `tools/qa-pitch-presentation.ts` 7/7; mevcut `qa-pitch-v0912` 6/6; `qa-pitch-motion` 27/27.
- Tarayıcı (Chromium + Phaser): `e2e-pitch-motion` 66/66, `e2e-possession-animation` 20/20, `e2e-possession-live` 71/71, `e2e-animation-scenes` 78/78, `e2e-possession-terminal` 9/9.

## Açık konular

- Pas izinin kendisi değiştirilmedi; terminal işareti izin sonuna eklendi. Halka ve patlama küçük ekranda ayırt edilmesi zor olabilir; gerçek cihaz kontrolü yapılmadı.
- Savunma halkası, motorun adlandırdığı kazanan oyuncuya (`byId`) bağlıdır; müdahale ile faul ayrımı yoktur.
