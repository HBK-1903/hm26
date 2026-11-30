# HM26 — Maç Motoru ve Maç Ekranı Dönüşüm Planı

**Kaynak şartname:** `MANAGER26_MAC_MOTORU_VE_EKRANI_DONUSUM_REHBERI.md` (v4)
**Hazırlık tarihi:** 2026-10-26
**Durum:** Dalga 1, 2 ve 3 tamamlandı. v0.9.12 çekirdek fizik checkpoint’i korunuyor; güncel yerel kaynak sürümü v0.9.13. Üretim dağıtımı yapılmadı.
**Test defteri:** `TEST-DEFTERI.md` — koşu kanıtları, geçerlilik sınırları ve hedefli tekrar rehberi.

### Tarihsel ilerleme — 2026-10-26
Wave 2/3 için `npm run build` **başarılı** (TypeScript + Vite + 159 SW precache girdisi); Wave 3 odaklı motor/karar testleri **4/4**, güncel canlı maç E2E **21/21**. E2E; altı sekme/skorbug, haptik aç-kapat, sistem azaltılmış-hareket tercihi ve devre arası konuşmasını doğruladı. Bu paragraf o tarihteki koşuyu anlatır; sonraki v4 ve animasyon çalışmaları için 8–9. bölümlere bakın.

### Güncel çalışma — 2026-10-27 (oturum tarihi)
Yeni maçlarda **`match-flow-v7`**, sahadaki kaleci yoksa görevi aktif oyuncudan deterministik türetir; eski maçlar kendi kurallarında kalır. Mevcut tam ekran **2D** saha korunur; top, bilinen etkin sahibine eşlik eder ve yalnız kayıtlı bölge rotaları oynatılır. Kullanıcının reddettiği 2.5D görünüm uygulanmadı. Canlı skor, kayıtlı golün saha sunumu tamamlandığında güncellenir; motor saat ve diğer istatistikler son tamamlanan adımı göstermeye devam eder. Yavaş karelerde diğer saha işaretleri de çözülmeden sıradaki olay veya motor adımı başlamaz; takılan saha süre sınırında metin yedeğine geçer. Bu son sunum işinde yeni kayıt alanı/sürümü eklenmedi. Hedefli kanıt, başarısızlıklar ve tekrarlar `TEST-DEFTERI.md` içindedir; aşağıdaki v6 tam koşusu yeni sürüm için yapılmış sayılmaz. Dağıtım yapılmadı.

### Tarihsel v6 uygulaması — 2026-11-28 (test ortamı UTC saati)
Maç sunumu, sıralı yayın ve pres/geri pas kurallarına ek olarak v5 top akışı ve yeni maçlar için sürümlü **`match-flow-v6`** denge düzeltmeleri uygulandı. Eski v1–v5 maç checkpoint'leri kendi kurallarıyla devam eder. v6, bu dalda önceden eklenmiş `ruleset` alanına bir değer ekler; v5'e göre ayrıca bir checkpoint alanı veya kayıt sürümü eklemez. Ancak dalın HEAD'e göre yeni isteğe bağlı kalıcı alanları vardır: maç girdisinde `ruleset`, kariyerde `clubDevelopments` ve `jobCooldownDays`, kiralık kaydında `parentWage`. Kullanıcı bu dört alanın çalışma dalında kalmasını bu oturumdaki açık onay sorusunda onayladı; bu, üretime dağıtım onayı değildir. Ayrıntılar 10–11. bölümler ve `TEST-DEFTERI.md` içindedir. v6 ürün koduyla tam `qa:all` koşusu **140/140 aşama**, çıkış 0; sonrasında yalnız güçlendirilen rapor geçiş testi iki modda hedefli tekrarlandı. Önceki v4 **137/137**, ara v5 **132/139** tarihsel sonuçları da korunur. Üretime dağıtım yapılmadı. Fiziksel iOS/Safari, ekran okuyucu, gerçek ses ve titreşim donanımı test edilmedi.

## 1. Mevcut başlangıç noktası

Tarihsel başlangıç (bu planın yazıldığı v0.9.11): `npm run qa:all` → 20/20 aşama geçti, 0 başarısız. Sonraki Wave 1 tabanı v0.9.12'de 21/21 aşamaydı; bu tarihsel koşu bugünkü genişletilmiş paketin sonucu değildir. Üretim dağıtımı yapılmadı.

| Alan | Şu anki yapı | Dönüşüm için anlamı |
|---|---|---|
| Motor | `src/engine/session.ts` adım adım possession çözüyor; skor, xG, şut günlüğü, olay, kart, sakatlık ve maç içi komutlar burada | Yeni dramatik olayların gerçek motor sonucu burada seçilmeli; ekran metninden sonuç türetilmemeli |
| Olay sözleşmesi | `src/engine/engine.ts` içindeki `MatchStateEvent` bir `anim` alanı tanımlıyor; mevcut canlı olay üreticileri bunu henüz doldurmuyor | Görsel/ses/haptik için sabit, tipli olay verisi eklemek üzere hazır bir genişleme noktası |
| Canlı saha | `src/components/assets/PhaserPitch.tsx`: 2D çim, saha çizgileri, forma numaralı 22 nokta, blok kayması, top izi/yüksekliği/gölgesi ve olay halkaları | Mevcut 2D Phaser yapısı korunarak kaleci/rol hareketi ve overlay’ler eklenebilir |
| Canlı maç ekranı | `src/screens/LiveMatch.tsx`: canlı skor, xG/şut/isabet/korner, momentum, hız, saha/karma/akış görünümleri, kenar komutları ve değişiklik sheet’i | Rehberdeki konsol için üç mevcut görünüm, altı açık sekmeli yapıya evrilecek; mevcut komutlar kaybolmayacak |
| Kondisyon | Oyuncu kondisyonu ve canlı rating `TeamDots` içine aktarılıyor; Phaser oyuncu çiziminde kondisyon göstergesi henüz yok | Ter/adaleye ilişkin işaret doğrudan mevcut canlı fitness değerinden türetilebilir |
| Haptik | Golde `navigator.vibrate` için basit bir titreşim var; katmanlı aksiyon profili yok | Desteklenmeyen cihazda sessizce düşmeli; azaltılmış hareket tercihi ve etkileşim dışı kullanım korunmalı |
| Görsel yükleme | Phaser yalnızca maç ekranında lazy-load ediliyor ve offline precache mevcut | Kabul edilen Phaser chunk uyarısı artırılmaya çalışılmadan lazy-load/offline davranışı korunacak |

## 2. Önerilen uygulama sırası

Rehberdeki üç dalga korunur. Her dalga ayrı kodlama ve regresyon kapısından geçer; sonraki dalgaya önceki dalganın testleri yeşil olmadan geçilmez.

### Ön hazırlık — olay sözleşmesi ve senaryo test altyapısı

1. `MatchStateEvent.anim` alanını yapılandırılmış, tipli bir aksiyon sözleşmesine dönüştür: sabit olay türü, taraf, dakika/saniye, aktör ID’leri, saha rotası, sonuç ve görsel önem seviyesi.
2. Metinleri görsel davranışın ana anahtarı yapma. `"direğe çarptı"` gibi metinleri parse etmek yerine `woodwork`, `line_clearance`, `injury_decision` gibi semantik olay türleri üret.
3. Olasılığı düşük olayları doğrulamak için deterministik senaryo/seed fixture’ları ekle. Testler yalnız “N maçta ortalama oran” kontrol etmesin; olayın önkoşulunu, tek kez skor/istatistik etkisini ve doğru aktör/path verisini doğrulasın.
4. Ekran animasyonu motorun skorunu ikinci kez uygulamasın. Motor sonucu tek kez belirler; Phaser/React sadece sunar. Animasyon sürerken sonraki motor adımı gerekirse bekletilir.

**Ön hazırlık kabulü:** TypeScript temiz; yeni event sözleşmesi normal olayları değiştirmez; aynı seed aynı sonuçları üretir; güncel 21 aşamalı `qa:all` tabanı geçer.

### DALGA 1 — Saha/oyuncu fiziği ve pozisyon olayları

**Dosyalar:** `src/engine/session.ts`, `src/engine/engine.ts`, gerektiğinde `src/engine/possession.ts`; `src/components/assets/PhaserPitch.tsx`; testler `tools/qa-match-transformation.ts` ve canlı maç E2E.

1. **Kaleci açısı ve tehdit takibi:** Kaleciyi yalnızca sabit kale çizgisi noktasında değil, topun konumu ile olası şut koridoruna göre sınırlı aralıkta hareket ettir. Motorun kaleci xG/şut sonucu ile sahadaki görsel pozisyon aynı aksiyon verisini kullanmalı.
2. **Rol temelli hareket:** Forvet arkasına koşu, kanat koşusu, bek bindirmesi ve savunma çizgisi blok hareketlerini oyuncu/rol/aksiyon durumuyla sınırla. Top sahibi/aktif aktör vurgusu devam etmeli.
3. **Hava topu ve gölge:** Mevcut top yüksekliği/gölge sistemini uçuş rotası boyunca eşleştir; yüksek topun büyüklüğü ve zemin gölgesi birlikte ve tutarlı güncellensin.
4. **İlk dramatik olaylar:** Motor destekliyorsa direk, akrobatik vuruş, tehlikeli frikik/baraj ve çizgi üzeri müdahale için ayrı olay türleri ve Phaser animasyonları. Her aksiyonun motor sonucu önce belli olur; görsel sonuç onu değiştirmez.
5. **Çizgiden çıkarma:** Sadece savunmacının gol çizgisine ulaşabildiği, kalecinin geçildiği ve topun çizgiyi tamamen aşmadığı pozisyonda üret. Kurtarış/korner/şut istatistiklerini gerçek sonuca uygun tek kez işle.

**DALGA 1 kabulü:** Kaleci ve rol hareketi sabit seed senaryolarında beklenen saha tarafında; toplar/responsive ölçekte saha dışına taşmıyor; çizgi kurtarma/şut sonucu/skor istatistikleri tutarlı; mobil 390×844 ve 360×800 görünümünde canvas taşmıyor; offline ve `qa:all` yeşil. **Durum:** tamamlandı; doğrulanmış v0.9.12 tabanı korunuyor.

### DALGA 2 — Scorebug ve maç konsolu sekmeleri + taktiksel röntgen

**Dosyalar:** `src/screens/LiveMatch.tsx`, `src/components/assets/PhaserPitch.tsx`, ihtiyaç halinde `src/engine/session.ts`; yeni UI ve Playwright E2E.

1. **Sabit Scorebug:** Ekranın üstünde sabit kalır; skor, dakika/saniye/uzatma, devre, xG, şut/isabet ve hız/duraklatma kontrolleri birbiriyle çakışmaz.
2. **Altı konsol sekmesi:** Saha; Reytingler & Karne; Değişiklik; Analiz & Şut Haritası; Canlı Puan Durumu; Spiker & Maç Günlüğü. Rehberdeki şekil beş sekme çiziyor ancak açıklama altıncı “Spiker & Maç Günlüğü” sekmesini de tanımlıyor; planda altı içerik de korunur.
3. **Kenar talimatı:** Saha alanındaki dağınık kontroller tek bir yüzen `Kenar Talimatı` sheet’inde toplanır. Mevcut hız, zihniyet, itiraz, pres/tempo ve değişiklik kabiliyetleri kaldırılmaz; uygun sekme/komut grubuna taşınır.
4. **Canlı reyting/karne:** 22 oyuncu, rating, şut, pas/mücadele gibi mevcut istatistikler ve canlı kondisyon; oyun dışı oyuncular uygun biçimde ayrıştırılır.
5. **Şut haritası ve hücum kanalı:** Mevcut `shotsLog`, `wideAtt*` ve `centralAtt*` istatistiklerinden yararlan; sahadaki takım yönünü ve şut koordinatlarını tek bir normalleştirme kuralıyla göster.
6. **Isı haritası:** Motorun gerçek top rotası/possession bölgelerinden iki takım için birikimli veri üret; aç/kapa ve takım filtresi olsun. Görsel “sıcaklık” gerçek motor aksiyonlarını temsil etsin.
7. **Pres aurası ve kondisyon işareti:** Pres komutu ve topun rakipte olma durumu aura’yı etkinleştirir; fitness <%50 olan oyuncuda anlaşılır ter/adaleye işareti gösterilir. Eşik/UI verisi tek kaynaktan gelsin.
8. **Canlı tablo:** Geçici maç içi sıralama, maç bitmeden kayıtlı tabloya kalıcı sonuç yazmamalı.

**DALGA 2 kabulü:** Altı sekme klavye/erişilebilir adlarla kullanılabilir; hızlı geçişte motor durumu kaybolmaz; 390×844 ve 360×800’de scorebug sabit ve alt konsol erişilebilir; 44px dokunma hedefleri; overlay aç/kapa doğru; şut haritası sonuç istatistiğiyle eşleşir; test/offline/lazy-load regresyonu geçer. **Durum:** tamamlandı; wave-specific canlı E2E kontrolleri geçti.

### DALGA 3 — Adrenalin, aksiyon gerilimi ve soyunma odası

**Dosyalar:** `src/engine/session.ts`, `src/engine/engine.ts`, `src/screens/LiveMatch.tsx`, `src/components/assets/PhaserPitch.tsx`, gerekirse `src/audio/engine.ts`, store ve yeni QA/E2E.

1. **Gol/şut sinematiği:** Topun aksiyonu, kamera/ölçek yaklaşması, yayın golcü bandı ve kısa slow-motion. Slow-motion yalnız sunum katmanında olmalı; simülasyon hızını, gerçek maç dakikasını veya skor hesabını değiştirmemeli.
2. **Haptik/ses/titreşim:** Şut, gol, direk ve kritik karar için farklı profiller. `navigator.vibrate` yoksa hata/console gürültüsü olmadan devam et; `prefers-reduced-motion` ve kullanıcının ses/titreşim tercihlerine uy.
3. **Sekiz dramatik olayın tamamlanması:** (a) çizgiden çıkarma, (b) faul sonrası itişme/hakem çevresi, (c) 90+ kornerde kalecinin yükselmesi, (d) tehlikeli frikik/baraj, (e) vole/röveşata, (f) sakatlık ve 10 kişi kalma kararı, (g) direk, (h) VAR/ofsayt incelemesi. Her biri motor önkoşuluna bağlı ve testle zorlanabilir olmalı.
4. **Sakatlık kararı:** Oyuncu sakatlığında maç kısa süre durur ve “bekle/dönüşünü bekle” ya da “değiştir” seçeneği sunulur. Bekleme sırasında takımın kaç kişiyle ve kaç *maç dakikası* oynadığı açıkça gösterilir; değişiklik IFAB 5/3 durağı aşamaz.
5. **Kenardan reaksiyonlar:** Dördüncü hakeme itiraz ve tribünü ateşleme gibi komutlar uygun maç durumu/ev sahibi koşuluyla görünür; etkileri yalnız UI metni değil, motor ve event testleriyle doğrulanır.
6. **Devre arası team talk:** İlk yarı bittiğinde motor durur, skor/performansa uygun konuşma seçenekleri çıkar. Rehberdeki hırs, pas isabeti, sakinlik ve risk etkileri ikinci yarı için tek sefer uygulanır; sessiz kalma da açıkça tanımlanır.
7. **Maç sonu:** Mevcut rapor/sonuç akışına POTM’yi (maçın oyuncusu) bağla; mevcut canlı karne ve istatistikten deterministik seç, eşitlik kuralı sabit olsun.

**DALGA 3 kabulü:** Motor-gated gol/şut, direk/vole, VAR, çizgi müdahalesi ve faul/derbi olayları sunum katmanında çalışır; sunum cue’ları sabit hash kullanır, motor RNG’si/sonucu değiştirmez. Sakatlıkta bekle/dönüş veya değişiklik seçeneği ve iki dakika 10 kişi; devre arası konuşması tek kullanım; azaltılmış hareket/haptik/ses tercihleri; deterministic POTM tamamlandı. **Durum:** tamamlandı; karar/motor odaklı testler 4/4, canlı E2E 21/21, build geçti. Bu turda tam `qa:all` ve çevrimdışı matrisi yeniden çalıştırılmadı.

## 3. Test kapıları

Her dalgada sırasıyla:

1. `npm run build` — TypeScript, üretim chunk’ları ve Service Worker precache.
2. İlgili saf motor testleri — seed tekrarı, skor/şut/istatistik invariants, event önkoşulları, substitution/oyuncu sayısı ve xG tutarlılığı.
3. İlgili Playwright E2E — 390×844 ve 360×800, gerçek canvas/sekme/overlay/karar akışı.
4. PWA offline doğrulaması — ekran ve gerekli yerel paketler çevrimdışı açılır; yeni dış ağ bağımlılığı eklenmez.
5. `npm run qa:all` — o tarihteki 21 aşama ve yeni dalga testleri birlikte.
6. QA raporu güncellemesi. Yerel build/ZIP üretilebilir; ayrıca istenmedikçe **canlı deployment yapılmaz**.

## 4. Uygulamadan önce netleştirilecek ürün kararları

1. **Canlı puan tablosu:** Aynı haftadaki diğer maçlar canlı deterministik olarak simüle edilip geçici sıraya mı yansısın; yoksa yalnız izlenen maçın sonuçlarıyla sınırlı tablo mu gösterilsin? Mevcut canlı oturum tek maçı ilerletiyor.
2. **Team talk süre/etki:** Rehberde etkiler sayısal olarak yazıyor ancak etki süresi ve sakin seçenek için “pas isabeti +10% / sakinlik +15%” değerlerinin motor alanlarına eşlemesi belirli değil. Öneri: yalnız ikinci yarıda, maç sonuna kadar bir kez.
3. **Sakatlık bekleme:** “2 dakika 10 kişi” maç dakikası olarak mı sayılmalı? Plan bunu varsayıyor; kullanıcı seçimini beklerken maç saati durmalı mı? Öneri: karar sheet’i açıkken saat dursun; “bekle” seçilirse iki maç dakikası 10 kişi oynansın.
4. **İtişme ve tribün etkisi:** Bunlar yalnız yayın atmosferi mi, yoksa kart/pas hatası olasılığına mekanik etki de uygulansın mı? Mekanik etki istenirse olasılık sınırı ve maç başına kullanım netleşmeli.
5. **Sinematik yoğunluğu:** Slow-motion, kamera yaklaşması, shake ve haptik için varsayılan açık/kapalı ve kullanıcı ayarı kararı. Öneri: kısa ve seyrek; azaltılmış hareket tercihini kesin olarak izlesin.

## 5. Kapsam ve teknik sınırlar

- Phaser’ın mevcut **2D** yapısı korunur. “3D” top/gölge/çizgi efekti, harici 3D runtime veya ağır varlık eklemeden 2D perspektif yanılsaması olarak uygulanır.
- Saha, scorebug, yeni tab’lar ve animasyonlar mobilde okunabilir/tıklanabilir olmalı; kontrol/animasyon hatası maç motorunun deterministik sonucunu değiştirmemeli.
- Yeni harici CDN/asset zorunluluğu eklenmez; Phaser maç ekranında lazy-load ve offline cache olarak kalır.
- Mevcut canlı skor, momentum, hızlı zihniyet, pres/tempo, itiraz, değişiklik, istatistik, mobil ve çevrimdışı akışları korunur.
- Her tur sonunda `QA-AUTOMATION-LATEST.md` bulgular ve açık işler ile güncellenir. Uygulama öncesi hiçbir ürün dosyası bu plan kapsamında değiştirilmedi.

## 6. Maç sunumu güvenilirliği — Aşama 1

- Tek olaylı özet oynatılabilir; duraklatma kalan süreyi korur, tamamlanan özet tekrar başlatılabilir ve arka sekmede açık kullanıcı isteği olmadan devam etmez. Kaydedilmemiş rota veya konum üretilmez.
- Canlı saha, canlı maç raporu ve hızlı sonuç şut haritasında aynı bölge koordinatlarını kullanır.
- Açık oyun şutlarında eski hash tabanlı direk/vole işaretleri sonuç kanıtı değildir. Sunum katmanı dakika, hücum tarafı, oyuncu ve son bölge ile yalnız eşsiz çekirdek şut/sonuç kaydını eşleştirir; eksik veya çakışan kanıt varsa sonucu tahmin etmez. Gol ve kurtarışta kaydedilmemiş yön, güç ve vuruş tekniği anlatılmaz; kaleci adı yalnız eşsiz kayıtla doğrulandığında kullanılır. Motor olayları, RNG, skor ve canlı kayıt hash'leri değiştirilmez.
- Özet gol, VAR, kurtarış ve kartları kayıt sırasıyla gösterir. Aşama 1'de açık kalan tek adım/çok olaylı canlı yayın kuyruğu, aşağıdaki Aşama 2'de ele alındı.
- Mevcut sıkıştırılmış arşiv konum ve özgün anlatım içermez. Oyuncunun seçtiği maçları profilinde saklama özelliği bu aşamada uygulanmadı; daha sonra isteğe bağlı ve kayıt uyumluluğu tasarlanarak ele alınacak.
- Kısa doğrulamalar: `npm run qa:match-presentation:phase1`, `npm run qa:match-presentation:phase1:browser`, `npm run qa:match-presentation:phase1:live`, `npm run qa:highlight-motion`, `npm run qa:live:checkpoint`, `npm run qa:renewal-highlights:ui` ve `npx tsc --noEmit`. Bunlar kapsamlı test paketinin veya gerçek iOS cihaz testinin yerine geçmez.

## 7. Maç yayını ve kayıtlı olaylarla tekrar — Aşama 2

- Motorun çözdüğü bir adımda birden fazla olay varsa canlı anlatım, saha, ses ve uygun tribün tepkileri **kayıt sırasındaki her olayı** ayrı sunar. Sonraki motor adımı, mevcut partinin gösterimi ve güvenli kayıt sınırı tamamlanmadan çalışmaz. Kart, VAR, kullanıcı tarafındaki uygun sakatlık ve devre kararları kendi sırası geldiğinde açılır; kenar komutları ve antrenör notları etkin sahnenin yerini almaz.
- Aşama 2'nin tarihsel uygulamasında saat, skor ve istatistikler motorun **tamamladığı son adımı** yansıtıyordu; kuyruktaki anlatımdan geçici olarak ileride olabiliyordu. Güncel v7 sunumunda skor, yukarıdaki güncel notta açıklandığı gibi henüz gösterilmemiş golleri bekler; saat ve diğer istatistikler son motor adımını göstermeye devam eder. Devre konuşması ve ilk yarı antrenör notu devre düdüğünden **önceki** teyitli golleri ve kartları kullanır; aynı adımda düdükten sonra kaydedilen bir golü ilk yarıya taşımaz.
- Duraklatma, karar pencereleri, hız değişikliği ve kayıt hatası bekleme süresini korur; süre ilerlemesi yeniden yükleme arasında kalıcı değildir. Arka sekmeye geçiş yayını durdurur; dönüşte kullanıcı açıkça devam eder. Ses ve titreşim mevcut tercihlere, azaltılmış hareket ve cihaz desteğine uyar. Sistem veya kariyer azaltılmış-hareket tercihi CSS geçişlerini de tamamen kapatır. Saha yüklenmesi dört saniyeyi aşarsa kariyer kilitlenmez: anlatım ve ses devam eder, geç açılan saha kaçırılmış eski işaretleri tekrar oynatmaz ve yalnız o anda etkin olan yeni işareti alır. Paket yüklenemezse sade saha yedeğinde maç akışı sürer.
- Canlı checkpoint'in mevcut `view.events` alanı gösterilmiş satırlardır. Yeniden oynatılan **son adım** geçici olarak gözlemlenir; yalnız kesin belirlenebilen eksik son ek kurtarılır. Araya yazılmış teknik direktör/kenar notları dikkate alınır; geçmiş işaretler veya sesler tekrar oynatılmaz. Eksik/çakışan eski veride sıra tahmin edilmez, kullanıcı uyarılır ve tüm gerçek olaylar maç sonu raporunda kalır. Bu sunum aşaması, önceki dal sürümüne yeni kalıcı alan veya kayıt sürümü eklemedi; ham motor olayları, RNG, sonuç ve checkpoint hash hesabı değiştirilmedi. HEAD'e göre dalın kalıcı alan farkları yukarıdaki durum notundadır.
- Saha bir temsilidir: rota yalnız kaydedilmiş geçerli bölge merkezlerini kullanır; savunma duvarı, vuruş yönü veya topun kaleye giriş noktası gibi kayıtta bulunmayan ayrıntılar uydurulmaz. Son düdük partisi boşaltıldıktan sonra röportaj hâlâ yalnız oyuncunun seçimiyle açılır. Açık hızlı kurtarma, geçmiş bir maçın tamamını animasyona dizmeden gerçek sonucu ve olayları korur.
- Kısa kontrol komutları: `npm run qa:match-presentation:phase2` ve `npm run qa:match-presentation:phase2:browser`. O aşamanın sonuçları ve diğer regresyonlar `QA-MATCH-TRANSFORMATION-HISTORY.md` bölüm 104'tedir. 256 maçlık mevcut arşiv rotaları saklamaz; bu nedenle geçmiş için tam saha tekrarı iddia edilmez. İsteğe bağlı, oyuncunun seçtiği maçları profilde saklama özelliği Aşama 4'te ayrı ele alınacak; her maç otomatik kaydedilmeyecek. Motor kurallarını sürümlü onarma Aşama 3'ün ayrı işidir.

## 8. Sürümlü pres ve geri pas — Aşama 3

- Eski zincirde pres için `duel` değeri −8'e sıkıştırılırken tehlikeli kazanım `< -8` koşulunu arıyordu; ileri komşu listesinden geriye pas da seçilemiyordu. Bu aşamada yeni maçlar **`possession-v4`** kullanıyordu; güncel v6 bu davranışı devralır: takım gücü, pres tercihi ve gerçek bölgeye bağlı sınırlı pres kazanımı ile, etkin iki takım arkadaşı arasında komşu alt banda tamamlanan geri pas ayrı çekirdek olgularıdır. Presi kazanan taraf, oyuncu ve bölge sonraki topa sahip olma zincirine taşınır; devre ve son düdük bu bağlantıyı sınırlar. Mevcut IFAB/AI, kullanıcı komutları ve sakat oyuncu kontrolleri korunur.
- v4'e özgü **1,2** şut-niyet/eylem sınırı düzeltmesi, yeni pas kayıpları sonrası mevcut geniş skor kapılarıyla dengelendi. Eski v1, v2 ve v3 girişleri kendi tarihsel kuralları, komut sırası, ham olayları, rastgele sayı akışı ve checksum/hash'leriyle tekrar oynatılır. Bu v4 aşamasında dalın önceki canlı kayıt şemasına veya kariyerine yeni kalıcı alan eklenmedi; HEAD'e göre daha önce eklenmiş alanlar durum notunda ayrıca belirtilir. 256 maçlık arşiv sınırı korunur.
- `qa:match-rules:phase3` **48/48**: üç gerçek tarihsel checkpoint'in golden replay/hash değerleri, taraf/oyuncu/bölge, presin sonraki zincire bağlanması, komutlu yenileme, devre/son düdük ve v1–v4 gerçek nötr bilgi satırları doğrulandı. `qa:match-rules:phase3:browser` **32/32**: gerçek v4 seed'iyle 320/390 px'te canlı saha, IndexedDB, 1×/2×/4× normal hareket ve azaltılmış hareket, hızlı maç, arşiv ve kullanıcının seçimini bekleyen son düdük sınandı.
- `qa:match-rules:phase3:balance` **10/10**: 500 eşlenik maç çiftinde v3→v4 gol **2,29→2,50**, xG **2,36→2,50**, şut **13,26→14,29**, 0–0 **%13,8→%11,8**; v4 maç başına **1,78 pres kazanımı** ve **13,98 tamamlanmış geri pas**. 150 eşlenik üçlü örnekte düşük/orta/yüksek pres kazanımı **0,67 / 1,46 / 3,18**. Geniş ayrı kalibrasyon kapıları 6.480 / 10.000 / 15.000 örnekte geçti; bu örnekler gerçek lig verilerine karşı kalibrasyon değildir.

## 9. Maç ve özet animasyon dengesi

- Phaser sahasında top izi, yalnız kaydedilen bölge merkezleri arasında topla birlikte ilerler; gol, kurtarış, pozisyon, kart ve doğrulanmış çizgi/direk olayları kısa ve farklı sembolik vurgular alır. Golde ağ tepkisi top kaydedilmiş yolun sonuna geldiğinde gösterilir; topun kale çizgisini geçtiği nokta, şut yönü/tekniği veya kaleci hareketi uydurulmaz. Eksik rota için bant gösterilebilir, fakat saha konumu türetilmez. Onaylanmamış gol kutlamaz; kartın rengi bilinmiyorsa sarı/kırmızı seçilmez.
- Pres ve geri pas ancak aynı motor saniyesindeki **eşsiz** çekirdek olgu ile taraf, kaydedilmiş bölge(ler), oyuncu(lar) ve sunum kaydı uyuştuğunda ayrı animasyona dönüşür. Eksik, çelişkili veya mükerrer kanıtta özel işaret verilmez. Yeni kalıcı event/oyuncu alanı eklenmedi. Geçici sahne nesneleri en fazla 16 ile sınırlıdır; yeni olay geldiğinde önceki bitmiş bölge işareti temizlenir. Bozuk 12 bölgeden uzun rota kısmen çizilmez.
- Yayın bekleme süreleri yalnız **sunum zamanlamasıdır**: 1×/2×/4× sırasıyla pres için **700/320/160 ms**, geri pas için **700/320/200 ms**, önemli gol/kurtarış/kart/VAR için en az **950/500/240 ms**. Daha önce 4× geri pasın nominal bölümü 70 ms idi; doğrulanmış iki bölgeli geri pas bölümü **150 ms** yapıldı. Bu nominal değerlerin yayın süresine sığması, kare gecikmesi ve nötr başlangıç hesaba katıldığında tamamlanma garantisi değildir; güncel yayın gerçek saha çözümünü de bekler ve takılmaya karşı süre sınırı uygular. Hareket sırasında hız değiştirilirse aktif yol bulunduğu noktadan yeni hıza uyarlanır. Bunlar maç sonucunu, RNG'yi, simüle edilen zamanı veya kullanıcı kararlarını değiştirmez; gerçek dünyadaki izleme süresini değiştirir.
- Özette olaya göre hafif yayın çerçevesi ve kayıtlı rota üzerinde topu izleyen vurgu vardır; oynatma kullanıcı isteğiyle başlar, duraklamada çizim/çerçeve donar, azaltılmış harekette animasyon kaldırılır. Kulübede kurtarış tepkisi golden kısa ve daha sakin, gerçek kartlar biliniyorsa kendi rengindedir; iptal gol için kutlama veya gol sembolü üretilmez. Arşivde konum yoksa rota veya tam maç tekrarı eklenmez.
- `qa:pitch:motion` **24/24**, gerçek Phaser ile `qa:pitch:motion:browser` **40/40**; üç hız, hareketin ortasında 1×↔4× hız değişimi, sahne kareleri, kayıtlı ev/deplasman bölgeleri, duraklat/devam, yeni olay temizliği, azaltılmış hareket, 60 yoğun işaret, yeniden boyutlandırma, bilinmeyen veri ve bitmiş maç kontrol edildi. `qa:match-presentation:phase2` **35/35**, sıralı gerçek yayın Chromium testi **60/60**, özet Chromium testi **28/28**, animasyon sahneleri Chromium testi **78/78**, atmosfer jsdom **52/52** ve özet/yenileme jsdom **74/74** geçti. Altı gerçek v4 maçında **15 pres ve 59 geri pas** görsel sınıflandırması kaynak satırlarına uydu ve canlı motor hash'i değişmedi.
- Bu tarayıcı kontrolleri Chromium ve masaüstü ortamındaki mobil görünüm/emülasyondur; fiziksel telefon performansı, iOS/Safari, ekran okuyucu, hoparlör veya titreşim donanımı doğrulanmadı. Yeni ağ servisi, harici görsel paket veya otomatik maç sonu geçişi eklenmedi. Phaser'ın yaklaşık **1,48 MB** lazy chunk uyarısı sürüyor.

## 10. Tutarlı maç akışı ve canlı gözlem — v5 tarihsel temeli

- Bu aşamadaki yeni maçlar `match-flow-v5` ile başlıyordu; güncel v6 bu akışı devralır. Top kontrolü santra, gerçek müdahale, korner uzaklaştırması, şutsuz serbest vuruş, aut, kaleci kontrolü veya blok gibi çözümlenmiş olaylardan sonra tarafı ve bölgeyi sonraki zincire taşır. Altı başarılı eylem sonunda kayıp otomatik verilmez: etkin bir savunmacıyla ayrıca mücadele çözülür; savunmacı yoksa aktör uydurulmaz. Devrede süre düdükte ayrılır ve santra oyuncusu onaylanmış değişikliklerden sonra seçilir; son düdük yeni zincir başlatmaz.
- Korneri kullanan ile şutçu ayrı etkin oyunculardır; korner şutsuz uzaklaştırmayla da bitebilir. Normal şut bloğu ve çizgiden çıkarma ayrı ele alınır. Faul ve kart, savunanın gerçek pres/sakinlik durumuna, hakeme ve hava koşuluna bağlıdır; kart duran top şutundan önce gösterilir. Eksik oyuncuların takım etkisi ve ileri beklerin hızlı geçişteki kanat bedeli sınırlıdır. Bunlar HM26 için denge varsayımlarıdır, gerçek ligden ölçülmüş oranlar değildir.
- Analiz masasındaki **Canlı maç gözlemleri**, tamamlanan son motor adımının gerçek kısa dönem şut/pres olaylarını, sahadaki oyuncu sayısını, kondisyon ve kartları kullanır. Öneriler kapatıldığında yalnız olgular kalır. Yeni komut, rastgele sayı veya kalıcı veri oluşturmaz; kısa dönem istatistikler neden-sonuç kanıtı olarak sunulmaz.
- v1–v5 mevcut checkpoint ve komutları kendi sürümlerinde tekrar oynatılır; v6, önceden eklenmiş kural alanına yeni bir değer dışında ayrıca checkpoint alanı eklemez ve 256 maçlık arşiv sınırı korunur. Yeni v6 canlı kaydı, bu kuralı tanımayan **eski uygulama sürümlerinde** açılamaz; geri dönüş yapılacaksa önceki sürümle oluşturulan yedeği saklamak gerekir. Son düdükten sonraki devam hâlâ kullanıcı seçimiyle gerçekleşir. Aktif olmayan kaleci anlatımda oyuncu olarak adlandırılmaz; mevcut kaleci istatistik muhasebesi değiştirilmemiştir.
- v5 aşamasındaki tarihsel hedefli kontroller: `qa:match-flow:v5` **31/31**, v1–v4 golden içeren `qa:match-rules:phase3` **52/52**, gerçek Chromium/IndexedDB `qa:match-rules:phase3:browser` **38/38**. `qa:match-flow:v5:balance` **11/11**, beş senaryoda 500 eşlenik v4/v5 çift ve ayrıca 150 üçlü pres örneği: v5 **2,49 gol, 2,59 xG, 15,11 şut, 10,70 faul, 1,70 sarı, 0,18 kırmızı, 2,45 korner ve 0,40 penaltı/maç**. Aynı örnekte favori ev topa sahipliği **%62,42**, favori deplasmandayken evin **%38,32**. Sentetik örnekler ve mobil Chromium emülasyonu lig kalibrasyonu veya fiziksel cihaz testi değildir; kapsamlı son sonuç `TEST-DEFTERI.md` ve `QA-AUTOMATION-LATEST.md` içinde izlenir.

## 11. Denge düzeltmesi ve tekrar koruması — v6

- v5'teki sentetik tarama, penaltıların artan faullere göre fazla sıklaştığını ve çok büyük güç farkında eski sabit bonusların yeni top devamlılığıyla birleştiğini gösterdi. v6 yalnız hücum bölgesinde, merkez ve kanat için farklı sınırlı penaltı olasılığı kullanır; dokuz bölge kesin faul koordinatı sağlamaz, bu yüzden konum ayrıntısı anlatımda uydurulmaz. Güç farkı yardımı ve favorinin şut sınırı 10–14 puan arasında kademeli değişir. Skor sonradan düzeltilmez, sürpriz olasılığı kaldırılmaz.
- Gerçek oyuncu puanları v6'da 3–10 aralığına bağlıdır. Eski ikinci sarıdan sonraki kayıtsız, ileri dakikalı “teknik direktör” notu yeni maçta üretilmez; v1–v5 kayıtlarında aynı olay ve RNG akışı korunur. Gerçek taktik/oyuncu önerileri yalnız mevcut verilere dayanır.
- `qa:match-rules:phase3` **58/58**, v1–v5 gerçek komutlu golden tekrarlar; `qa:match-flow:v5` **36/36**, yeni v6 olay/kayıt gözlemleri. Üretim v6'da 10.000 maçlık kapı, 15.000 maçlık zorluk kapısı ve 6.480 maçlık gol/rasgelelik taraması geçti. Eşlenik 500 v4/v5/v6 üçlüsünde v5→v6 penaltı **0,404→0,176/maç**; tam sonuçlar ve uyarılar `TEST-DEFTERI.md` içindedir. Bunlar sentetik örneklerdir; saha verisiyle lig gerçekçiliği, özellikle kırmızı kart sıklığı, doğrulanmış değildir.
- Maç sonucu başarıyla kaydedildikten sonraki arayüz geçişi tek kez tüketilir; hızlı tekrar dokunuşun gün ilerletmesini veya kayıtları çoğaltmasını önlemeye yönelik tarayıcı kontrolü genişletildi. Son düdükten sonra röportaj ve sonuç kaydı hâlâ açık kullanıcı seçimini bekler. Son tam entegrasyon ve cihaz kapsamı için test defterinin güncel kaydına bakın.

## 12. Mevcut 2D sahada sahiplik ve yayın eşzamanlaması

- Yerleşim ve 2D görsel dil korunur. Sahada bulunduğu doğrulanabilen gerçek top sahibi varsa top onun çizilen konumunu takip eder; bilinmeyen, eksik, sakat, atılmış veya mükerrer sahibin yerine oyuncu seçilmez. Kaydedilmemiş iki anlık durum arasına pas veya yükseklik rotası eklemek yerine kısa ve nötr bir solma kullanılır.
- Olay yolu yalnız kayıtlı, geçerli ve sınırlı bölge merkezleri arasındadır. Son motor anlık görüntüsü o olaydan daha sonraya ait olabileceğinden rota sırasında sonraki top sahibinin vurgusu kapatılır; rota bitince güncel durum yeniden gösterilir. Şutun tam yönü veya kaleye giriş noktası gibi kaydedilmemiş ayrıntılar eklenmez.
- Nominal yayın beklemesi ve saha animasyonu birlikte işler; yavaş karelerde sıradaki olay veya motor adımı ancak mevcut işaret çözüldükten sonra geçer. Hazır fakat yanıt vermeyen saha için süre sınırlı yedek vardır; duraklatma, karar, kayıt sınırı ve azaltılmış hareket korunur. Röportaj son düdükten sonra yine kullanıcının devamını bekler.
- Bu değişiklik motor kurallarını, RNG'yi, kaydedilmiş olayları veya kalıcı şemayı değiştirmez. Tam `qa:all`, güncel tam Aşama 2 tarayıcı paketi ve tam çevrimdışı maç/röportaj akışı tekrar edilmedi; hangi hedefli kontrollerin hangi girdide çalıştığı, ilk başarısızlıklar ve fiziksel cihaz sınırları `TEST-DEFTERI.md` içindedir. Bu dalda düzeltilmeden önce oluşturulmuş bazı v7 önizleme checkpoint'lerinin yeniden açılması ayrıca sınanmadı.
