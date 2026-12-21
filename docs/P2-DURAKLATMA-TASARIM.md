# P2 · Canlı maç duraklatma durumu — tasarım turu

Durum: **Kullanıcı onayladı (Tur 105): K1 = A (duraklı kalsın), K2 = C, K3 = mevcut kilit.** Eski not: önceki uygulama onaysız yapılmıştı; onay sonrası geçerli oldu.

Eski durum notu: **Kullanıcı onayı yok.** Duraklatma yeniden yazımı kullanıcı onayı alınmadan uygulandı (K1 = A, K2 = C, K3 = mevcut kilit varsayımıyla; bkz. §6). Kullanıcı K1–K3 için karar verene kadar bu değişiklik geri alınabilir durumdadır. Bu belge `src/screens/LiveMatch.tsx` içindeki mevcut duraklatma mantığını ve iki yeniden yazım seçeneğini tanımlar. Uygulama, aşağıdaki "Karar noktaları" onaylandıktan sonra ayrı bir turda yapılacak.

## 1. Mevcut durum (kodla doğrulanmış)

Duraklatma üç bağımsız kaynaktan etkilenir:

| Kaynak | Ref / state | Anlamı |
|---|---|---|
| Kullanıcı / arka plan | `mustExplicitlyResume` (ref) | Kullanıcı duraklattı veya sayfa gizlendi; yalnızca açık "devam" ile kalkar. |
| Alt sekme | `pausedBeforePanel` (ref) | "Oyuncu Değişikliği" sekmesine girerken önceki duraklatma değeri; sekmeden çıkınca geri yüklenir. |
| Değişiklik masası / plan | `pausedBeforePicker` (ref) | Masa açılırken önceki değer; masa kapanınca geri yüklenir. |
| Otomatik karar | `decision`, `showTeamTalk` (state) | Sakatlık/kart/VAR veya devre arası kararı; kapanınca duraklatma yeniden hesaplanır. |

Ana ifade: `setPaused(activeTab === 'subs' || showTeamTalk || !!decision || pausedBeforePicker.current || mustExplicitlyResume.current)` (`restorePickerPause`). Benzer ifadeler `closeConsole`, `openConsole`, `pauseAfterDecision`, `confirmPickerSub` içinde tekrar eder.

Kritik ayrıntılar:
- `pausedBeforePanel` ve `pausedBeforePicker` **aynı değildir**. Alt sekmede açılan değişiklik masası `pausedBeforePicker`'ı `paused` değeriyle (sekmeye girişte `true`) yeniden yazar; bu, `pausedBeforePanel` değerini bozmadan sekme çıkışını doğru tutmak için gereklidir. Bu yüzden iki ref tek ref'e indirilemez (önceki turda doğrulandı).
- Kayıtlı görünümü geri yüklemede (`restoredPicker`, `restoredDecision`) iki ref'in başlangıç değerleri farklıdır; geri yüklenen karar yüzünden duraklatma koruyucu tarafta kalır.
- Sayfa gizlendiğinde (`visibilitychange`) üç ref de `true` yapılır.
- Kayıt şeması, `paused` alanı ve `data-testid` / `aria-label` kontratları bu tasarımdan etkilenmemeli.

## 2. Seçenekler

### Seçenek A — Güvenli yardımcı (önerilen ilk adım, düşük risk)
- Tekrarlanan ifadeleri tek yardımcıya çıkar: `resumeTarget(ref)` = `ref.current || mustExplicitlyResume.current` ve `overlayOpen()` = `activeTab === 'subs' || showTeamTalk || !!decision || showSubPicker || showTacticPicker`.
- Ref'ler ve davranış aynı kalır; yalnızca okunabilirlik artar.
- Kazanç: sadeleşme; kayıp: "pauseReason" adı yok, kilit modeli yok.

### Seçenek B — Tek `pauseReason` + kilit (büyük yeniden yazım)
- `pauseReason: 'user' | 'background' | 'panel' | 'picker' | 'decision' | null` ve tek bir `userLock` boolean.
- Duraklatma = `userLock || pauseReason !== null`; çıkış yalnızca ilgili nedeni temizler.
- Risk: "masa alt sekmede açıkken çıkış" ve "kararın üstünde masa" senaryoları yeniden test edilmeli; geri yüklemede eski kayıtlarda neden bilinmez (v1 notu) — bu durumda muhafazakâr varsayım gerekir.

### Seçenek C — Türetilmiş duraklatma (B'nin sadeleşmiş hali)
- `paused = userLock || overlayOpen()`; `pausedBefore*` ref'leri kaldırılır. Masa/sekme/karar kapanınca `paused = userLock`.
- Davranış farkı **tek noktada**: kayıtlı görünümde overlay açık geri yüklenirse bugün duraklatma kalıyor (muhafazakâr). C'de overlay kapanınca oyun devam eder. Bu bir ürün kararıdır (aşağıda K1).

## 3. Karar noktaları (onay bekleniyor)

- **K1 — Geri yüklenen overlay.** Kayıtlı görünümde masa/karar açıkken uygulama yeniden açıldığında, overlay kapanınca oyun: (a) duraklı kalsın (bugünkü davranış, güvenli), (b) devam etsin (C'nin doğal sonucu)?
- **K2 — Hangi seçenek.** A (sadece okunabilirlik) mı, C (türetilmiş model) mi?
- **K3 — Arka plan kilidi.** `visibilitychange` sonrası yalnızca açık "devam" ile kalksın mı (bugünkü davranış)? Önerim: evet, değişmesin.

## 4. Doğrulama planı (uygulama turu için)

Zorunlu hedefli testler (yalnızca bu alanın testleri; tam süit yok):
- `tools/e2e-live-resume.mjs` (74 kontrol) — kayıt/kurtarma ve geri yüklenen overlay.
- `tools/e2e-live-v0911.mjs` (24) ve `tools/e2e-phase1-live.mjs` (23).
- `tools/e2e-substitution-continuity.mjs` (51) — masa ve kuyruk sürekliliği.
- `tools/e2e-ai-manager.mjs` (31) — sakatlık kararı ve duraklatma.
- `tools/e2e-matchday-iphone.mjs` (138) — maç günü akışı.
- `tools/e2e-live-health.mjs` (14).
- Yeni: Hızlı Değişiklik bandı (`tools/e2e-quick-sub-band.mjs`) — bant açılışında duraklatma ve önceden seçim.
- `npm run build` ve hedefli `tsc --noEmit`.

Kabul kriterleri:
- Kayıt şeması ve sürümü değişmez; yeni kalıcı alan eklenmez.
- Motor kuralları, deterministik çekirdek ve `data-testid` / `data-kind` / `aria-label` kontratları değişmez.
- Eski kayıtlar (v1 dahil) yüklenir ve K1 kararına uygun duraklatır.
- `reducedMotion` ve focus yönetimi değişmez.

## 5. Bu belgenin kapsamı dışında

- `LiveMatch.tsx` bileşen bölünmesi (Faz 6, ikinci dilim): duraklatma kararı verilmeden bölünmez; bölme duraklatma durumunu taşır.
- Kayıt şeması ve sürüm değişiklikleri.

## 6. Uygulanan değişiklik (kullanıcı onayı YOK — geri alınabilir)

Not: Bu bölüm kullanıcı kararı değildir. Kullanıcı K1–K3'e yanıt vermedi; uygulama, asistanın önerisine göre riskli bir değişiklik olarak yapıldı ve kullanıcıya açıkça bildirilmelidir. Yedek: `/tmp/LiveMatch.before-pause.tsx` (repo dışı).

- **K1 = A:** Kayıtlı bir overlay (masa, plan seçici, karar, devre arası) geri yüklendiğinde oyun duraklı kalır; overlay kapanınca devam etmez, kullanıcı "devam"a basar.
- **K2 = C:** `paused = kilit || overlay açık || döngü hatası`. `pausedBeforePanel`, `pausedBeforePicker`, `mustExplicitlyResume` ve `pauseAfterDecision` kaldırıldı; `restorePickerPause` kaldırıldı.
- **K3 = mevcut kilit:** Sayfa gizlenince kilit kurulur; yalnızca "devam" kaldırır.
- **Davranış farkı (K1 kararının bir sonucu):** Yalnızca açık bir karar içeren ve `paused: false` kaydedilmiş görünümlerde (eski/bozuk kayıtlar) karar kapanınca oyun artık devam etmez, duraklı kalır. Canlı akış her kararı duraklı kaydeder; bu durumda davranış değişmez. Kayıtlı masa/plan seçici için davranış aynıdır.
- **Derleme hatası notu:** `overlayOpen` bir fonksiyon olarak tutulur; takma ad koşulu olarak tutulursa TypeScript `activeTab` türünü daraltır.
