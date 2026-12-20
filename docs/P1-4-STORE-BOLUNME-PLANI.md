# P1.4 · `game.tsx` ve `LiveMatch.tsx` bölünme planı (ONAY BEKLENİYOR)

Durum: **plan**. Kullanıcı P1.4'ü ertelemiş ve P1.5'e geçilmesini istemiştir. Bu belge onay için hazırlanmıştır; kod değişikliği yapılmamıştır.

## Mevcut durum
- `src/store/game.tsx`: ~2435 satır. `GameProvider` içinde ~50 `useCallback`, `PersistedState` ve tüm tipler, sakatlık tabloları, başlangıç kurulumu.
- `src/screens/LiveMatch.tsx`: ~1289 satır.

## Doğrulanmış bağımlılık haritası (salt okunur tarama)
Sezon/simülasyon çekirdeğinin sarmalayıcı dışında kalan saf dönüşümleri (`useCallback` olarak tanımlı):

| Fonksiyon | Satır (yaklaşık) | Dış bağımlılık |
|---|---|---|
| `effectiveStrength` | 405 | `squads`, `eraMods` |
| `digestEngineRows` | 587 | `squads` |
| `simGoals` | 611 | `stateRef` (yalnızca ayarlar: maç hızı, rastgelelik) |
| `applyResultToTable` | 621 | yok (saf) |
| `simulateDayFixtures` | 636 | `worldSeed`, `squads`, `effectiveStrength`, `simGoals`, `applyResultToTable`, `stateRef` |
| `evolvePlayers` | 751 | `worldSeed`, `squads` |
| `maybeSpawnOffer` | 833 | `worldSeed`, `squads` |
| `buildKnockouts` / `advanceKnockouts` | 864 / 902 | `worldSeed` |
| `finishUserFixture` | 958 | `applyResultToTable` |
| `startNewSeason` | 986 | `worldSeed`, `baseSquads` |

Yorum: bu fonksiyonların dış bağımlılıkları yalnızca birkaç değerdir (`worldSeed`, `squads`, `baseSquads`, `eraMods`, ayarlar). Bunlar bir fabrikanın bağlamı olarak verilebilir.

## Denenen yaklaşım (uygulanmadı)
1. Fonksiyon gövdeleri aynen `src/store/seasonSim.ts` içindeki `createSeasonSim(ctx)` fabrikasına taşındı.
2. Tipler `game.tsx`'te kaldı; `seasonSim.ts` onları yalnızca tip olarak (`import type`) alır, çalışma zamanı döngüsü oluşmaz.
3. `initTables`, `initLeagueOf`, `INJURY_TYPES` taşındı ve `game.tsx` bunları import eder.
4. `GameProvider` fabrikayı `useMemo` ile `[worldSeed, squads, baseSquads, eraMods]` bağımlılıklarıyla kurar ve gerekli adları yıkar.

Sonuç: `tsc` 0; `qa:dayflow` 119/119; `qa:career-continuity` 44/44; `qa:club-continuity` 30/30; `qa:player-season-continuity` 17/17; `qa:economy-precision` 14/14; `qa:club-economy:continuity` 34/34; `qa:wage-continuity` 17/17; `qa:loan-continuity` 17/17; `qa:domestic-cup` 54/54; `qa:career-opportunities` 17/17; `qa:squad-planning` 26/26; `qa:match-finish` geçti; `qa:store-fixture` geçti; `qa:board-budget` 23/23; `qa:career:world` 10/10; `qa:live:checkpoint` 13/13. Tarayıcı: `e2e-first-career-flow` 18/18, `e2e-match-suggestion` 8/8, `e2e-club-economy` 61/61, `e2e-wage-balance` 44/44.

Bu deneme kullanıcı onayı olmadan **çalışma ağacına kalıcı olarak bırakılmadı** ve geri alındı.

## Onay istenen adımlar
1. **Dalga 1 (sezon çekirdeği)**: yukarıdaki taşıma. Ek olarak golden regression testi (sabit tohumla gün simülasyonu çıktısının karşılaştırılması) eklenmeli; bu, bölünmenin davranışı değiştirmediğini kanıtlar.
2. **Dalga 2**: `matchCommit`, `transfers`, `clubFinance`, `academy`, `medical` alanları.
3. **Dalga 3**: `LiveMatch.tsx` bölünmesi (P2). Canlı maç checkpoint'i ve tarayıcı testleri (`e2e-live-resume`, `e2e-offline-live`) ayrıca doğrulanmalı.

Her dalga ayrı commit ve ayrı test koşusu olmalı. Commit/push yalnızca kullanıcı isterse yapılır.
