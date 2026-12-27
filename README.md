<p align="center">
  <img src="docs/images/kapak.webp" alt="HM26: ışıklandırılmış stadyumda bir kulüp. Bin karar. Oyun kapağı" width="100%">
</p>

<h1 align="center">HM26 · Manager26</h1>

<p align="center">
  <strong>Bir kulüp. Bin karar. Kendi futbol hikâyen.</strong>
</p>

<p align="center">
  <a href="https://hbkmanage26.pages.dev/"><strong>▶ Hemen oyna</strong></a><br>
  <sub>Türkçe · tek oyunculu · tarayıcıda · kurulum gerektirmez</sub>
</p>

---

Bir kulübün başına geçmeye hazır mısın?

HM26'da kulübü sen yönetirsin. Bütçe, kadro, taktik ve yönetim kurulunun beklentileri hep masanda; her kararın bir bedeli, her maçın bir hikâyesi var. Ve futbol dünyası sana bakıyor.

## Seni neler bekliyor

- **Sahada kendin karar ver.** Canlı maçta oyuna müdahale et: değişiklik yap, taktiğini değiştir, takımını motive et. Skor tabelasında her an bir sürpriz olabilir.
- **Pazarlığı kazan.** Transfer masasında oyuncu alım-satım görüşmeleri seni bekliyor. Doğru imza, sezonu değiştirebilir.
- **Kadroyu tanı.** Form, kondisyon ve sakatlıkları izle; ilk 11'ini kurarken yedeklerinin de önemini unutma.
- **Kendi hikâyeni yaz.** Sezonlar, ligler ve kupalar; kulübünün kaderi senin kararlarınla çizilir.

<p align="center">
  <img src="docs/images/canli-mac.webp" alt="Canlı maç ekranında 2D saha ve skor tabelası" width="48%">
  &nbsp;
  <img src="docs/images/transfer-masasi.webp" alt="Menajer ve kulüp temsilcisinin transfer görüşmesi" width="48%">
</p>

## Nasıl başlarsın

1. **Menajerini oluştur.** Yeni kariyer sihirbazında kendi karakterini tanımla.
2. **Bir kulüp seç.** Kurgusal ligler ve kulüpler arasından sana uygun olanı bul.
3. **İlk maça çık.** Maçı canlı izle ya da hızlıca simüle et; kararlarını hafta hafta şekillendir.

## Kayıtların cihazında kalır

Hesap açmana gerek yok. Kariyerin tarayıcında saklanır; ilk açılıştan sonra oyun çevrimdışı da oynanabilir. Kulüpler, oyuncular ve ligler tamamen kurgusaldır.

<p align="center"><a href="https://hbkmanage26.pages.dev/"><strong>▶ Kulübünün başına geç</strong></a></p>

---

## Geliştiriciler için

HM26'nın teknik ayrıntıları, test kapıları ve dokümanları aşağıda.

**Teknolojiler:** React 18 ile TypeScript, Vite, Phaser (canlı saha), Tailwind CSS. Testler Playwright ve jsdom ile yazılır. Maç motoru deterministiktir: aynı girdi aynı maçı üretir.

## Teknik yapı

**Dizin özeti**

```
src/
  engine/       Maç motoru, olay üretimi, taktik ve kayıt sözleşmeleri (UI'dan bağımsız)
  components/   Ekran parçaları: maç, kulüp, kadro, transfer, saha (Phaser)
  screens/      Oyun ekranları (canlı maç, taktik, transfer, rapor...)
  store/        Oyun durumu, sezon simülasyonu, IndexedDB kalıcılığı
  audio/        Ses ve geri bildirim
  utils/        Konfor ayarları (azaltılmış hareket vb.), yardımcılar
tools/          QA ve uçtan uca test betikleri
docs/           Tasarım notları ve görseller
```

**Tasarım ilkeleri**

- **Deterministik motor:** maç sonuçları tohumlu rastgelelikle üretilir. Motorun kural seti sürümlüdür (`MatchRuleset`, örn. `match-flow-v8`); yeni kurallar yeni sürüm olarak eklenir, önceki sürümler kodda korunur.
- **Sunum motordan ayrıdır:** saha animasyonu, zoom ve hız yalnızca gösterim katmanındadır; motorun girdisini ve sonucunu değiştirmez.
- **Veri dürüstlüğü:** arayüz yalnızca motorun ürettiği olayları, oyuncuları ve istatistikleri gösterir.

## Yerelde çalıştırma

**Gereksinimler**

- Node.js **22.22.3** (`.nvmrc` ile sabitlenir; `package.json` sınırı `>=22.22.2 <23`).
- npm **10.9.8** (`packageManager` alanında belirtilir).

```bash
npm ci               # kilitli bağımlılıklar
npm run dev          # geliştirme sunucusu (Vite)
npm run build        # tip denetimi + üretim derlemesi + service worker manifesti → dist/
npm run preview      # üretim derlemesini yerelde önizle
```

PWA özellikleri (kurulum, çevrimdışı önbellek, service worker) yalnızca `npm run build` çıktısında çalışır; geliştirme sunucusunda beklemeyin.

## Test ve kalite kapıları

Depoda çok sayıda QA betiği vardır (`package.json` içinde `qa:*` ve `inspect:*` komutları). Sık kullanılanlar:

```bash
npm run qa:pwa              # manifest, kısayollar, splash bağlantıları, service worker önbelleği
npm run qa:bundle-budget    # derleme boyutu bütçesi
npx tsx tools/qa-engine-determinism.ts   # maç motorunun deterministik olduğunu denetler
npm run qa:all              # tam regresyon: derleme, simülasyon, arayüz ve tarayıcı testleri
```

- Tarayıcı testleri Playwright Chromium gerektirir: `npx playwright install chromium`. Betikler varsayılan olarak `HM26_BASE_URL` ortam değişkenini kullanır; `npm run preview` çalışırken bu adresi verin (örn. `http://localhost:4173`).
- `qa:all` uzun sürer (CI'da son koşularda yaklaşık 45–50 dakika) ve bazı zamanlamaya duyarlı testler yavaş makinelerde kırmızı görünebilir. Başarısızlıklar `TEST-DEFTERI.md` içinde ortamıyla birlikte kayıt altına alınır.
- **CI:** `.github/workflows/qa.yml` her pull request ve `main` push'unda derlemeyi (Node 22) ve tam QA'yı çalıştırır.

**Kayıtlar**

- [TEST-DEFTERI.md](TEST-DEFTERI.md): her test turunun komutu, sonucu, ortamı ve bilinen başarısızlıkları.
- [QA-AUTOMATION-LATEST.md](QA-AUTOMATION-LATEST.md): son tam `qa:all` raporu.
- [QA-REPORT.md](QA-REPORT.md): kapsamlı QA ve eksik raporu.

## Dağıtım

Üretim derlemesi `dist/` klasörüne çıkar ve Cloudflare Pages üzerinde yayınlanır. Üç yol (sürükle-bırak, Wrangler CLI, Git bağlantısı) için [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md) dosyasına bakın.

## Dokümanlar

| Dosya | İçerik |
| --- | --- |
| [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md) | Cloudflare Pages dağıtım adımları |
| [MATCH-CORE-ROADMAP.md](MATCH-CORE-ROADMAP.md) | Maç çekirdeği ve genişleme yol haritası |
| [MATCH-TRANSFORMATION-PLAN.md](MATCH-TRANSFORMATION-PLAN.md) | Maç motoru ve maç ekranı dönüşüm planı |
| [docs/MATCH-ENGINE-V9-PLAN.md](docs/MATCH-ENGINE-V9-PLAN.md) | Maç motoru v9 planı |
| [docs/ai-match-manager.md](docs/ai-match-manager.md) | Yapay zekâ destekli maç yöneticisi notları |
| [docs/SURUM-KABUL-KONTROL-LISTESI.md](docs/SURUM-KABUL-KONTROL-LISTESI.md) | Sürüm kabul kontrol listesi |
| [QA-MATCH-BALANCE.md](QA-MATCH-BALANCE.md) | Maç dengesi önce/sonra kontrolü |
| [TEST-DEFTERI.md](TEST-DEFTERI.md) | Test koşuları ve kanıt kayıtları |
| [ASSET-CREDITS.md](ASSET-CREDITS.md) | Ses ve diğer varlıkların kaynakları |
| [AGENTS.md](AGENTS.md) | Geliştirme ve test yönergeleri |
| [docs/](docs/) | Tasarım notları ve görseller |

## Lisans

Depoda henüz bir lisans dosyası yoktur. Kullanım ve yeniden dağıtım koşulları belirlenene kadar tüm hakları saklıdır.
