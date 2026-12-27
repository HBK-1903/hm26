<p align="center">
  <img src="docs/images/kapak.webp" alt="HM26: ışıklandırılmış stadyumda bir kulüp. Bin karar. Oyun kapağı" width="100%">
</p>

<h1 align="center">HM26 · Manager26</h1>

<p align="center">
  <strong>Bir kulüp. Bin karar. Kendi futbol hikâyen.</strong><br>
  Türkçe, tek oyunculu futbol menajerlik oyunu. Tarayıcıda çalışır, kurulum gerektirmez.
</p>

<p align="center">
  <a href="https://hbkmanage26.pages.dev/"><strong>Oyunu oyna →</strong></a>
</p>

---

## İçindekiler

- [Oyun nedir](#oyun-nedir)
- [Oyunda neler var](#oyunda-neler-var)
- [Veri, kayıt ve çevrimdışı kullanım](#veri-kayıt-ve-çevrimdışı-kullanım)
- [Teknik yapı](#teknik-yapı)
- [Yerelde çalıştırma](#yerelde-çalıştırma)
- [Test ve kalite kapıları](#test-ve-kalite-kapıları)
- [Dağıtım](#dağıtım)
- [Dokümanlar](#dokümanlar)
- [Lisans](#lisans)

## Oyun nedir

HM26, kurgusal bir Türk futbol dünyasında bir kulübün başına geçtiğin tek oyunculu bir menajerlik oyunudur. Menajerini oluşturur, bir kulüp seçer ve kariyerini sezonlar boyunca kendi kararlarınla şekillendirirsin.

Kulüpler, oyuncular, rakipler ve ligler oyun içinde kurgulanmıştır; gerçek kulüp veya kişilere ait değildir. Maçların sonucu ve olayları, depodaki deterministik maç motoru tarafından üretilir: aynı girdiyle aynı maç çıkar.

## Oyunda neler var

| Alan | Ne yaparsın |
| --- | --- |
| **Kulüp** | Bütçeni, yönetim kurulu beklentilerini ve kulübün gündemini takip edersin. |
| **Kadro** | Form, kondisyon ve sakatlık durumlarını izler; ilk 11'i ve yedekleri belirlersin. |
| **Taktik** | Diziliş ve oynama tarzını seçersin; taktik değişikliklerini geri alabilirsin. |
| **Maç hazırlığı** | Rakibe göre planını gözden geçirir, maç öncesi kararlarını verirsin. |
| **Canlı maç** | Maçı canlı izler; değişiklik, taktik ve motivasyon kararı verirsin. Sahada ve skor tabelasında önemli anlar takip edilir. |
| **Hızlı maç** | Karşılaşmayı tek adımda simüle eder, raporunu okursun. |
| **Maç sonrası** | Maç raporu, istatistikler ve röportajlar seni bekler. |
| **Transfer masası** | Oyuncu alım-satım görüşmelerini yönetirsin. |
| **Haberler ve gelen kutusu** | Kulüpteki gelişmeleri ve kararların sonuçlarını takip edersin. |
| **Lig ve sezon** | Lig ve kupa durumunu, istatistik merkezini ve sezon sonu özetini görürsün. |

Amacın, kulübünü hem sahada hem sahanın dışında geliştirerek hedeflerine ulaşmak ve kendi başarı hikâyeni yazmaktır.

### Canlı maç

- Saha, Phaser ile çizilen 2D bir sahnedir; olaylar (pas, şut, kurtarış, gol, değişiklik, kart) motorun kaydettiği sırayla oynatılır.
- Oynatma hızı **x1, x2, x4** olarak seçilebilir; duraklatılıp devam edilebilir.
- Sahne yalnızca motorun ürettiği olayları ve oyuncuları gösterir; kayıtta olmayan bir olay veya oyuncu uydurulmaz.
- Kritik anlarda (şut, direk, kurtarış, penaltı, VAR, kırmızı kart, gol) hız otomatik olarak yavaşlayabilir. Bu bir tercihtir ve skor üzerinde hiçbir etkisi yoktur.

### Erişilebilirlik ve rahatlık

- **Azaltılmış hareket:** sistem ayarından ya da oyun içinden açılır; animasyon, zoom, ağır çekim ve süs efektleri kapanır.
- Düğmeler ve canlı maç sekmeleri erişilebilir adlarla işaretlenir; odak durumu görünür tutulur.
- Arayüz mobil (320 px'ten başlayarak), tablet ve masaüstü boyutlarında test edilir.

## Veri, kayıt ve çevrimdışı kullanım

- Kariyer verisi **tarayıcının kendi depolamasında** (IndexedDB) tutulur. Hesap açılmaz; cihazlar arası eşitleme veya bulut yedekleme yoktur.
- Kaydını dışa aktarıp içe aktarabilirsin. Tarayıcı verisini temizlersen kayıt da silinir; düzenli yedek almanı öneririz.
- Gerekli dosyalar ilk açılışta önbelleğe alındıktan sonra oyun çevrimdışı da oynanabilir. Çevrimdışı önbellek yalnızca üretim derlemesinde (`npm run build`) etkindir.

## Teknik yapı

**Teknolojiler:** React 18 ile TypeScript, Vite, Phaser (canlı saha), Tailwind CSS. Testler Playwright ve jsdom ile yazılır.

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

## Oyundan görüntüler

<table>
  <tr>
    <td align="center" width="50%"><a href="docs/images/transfer-masasi.webp"><img src="docs/images/transfer-masasi.webp" width="320" alt="Menajer ve kulüp temsilcisinin transfer görüşmesi"></a></td>
    <td align="center" width="50%"><a href="docs/images/canli-mac.webp"><img src="docs/images/canli-mac.webp" width="320" alt="Canlı maç ekranında 2D saha ve skor tabelası"></a></td>
  </tr>
  <tr>
    <td align="center"><strong>Transfer masası</strong></td>
    <td align="center"><strong>Canlı maç</strong></td>
  </tr>
</table>

*Görseller kurgusal bir örnek kariyerden alınmıştır. Çevrimiçi sürüm depodaki son değişiklikleri henüz içermiyor olabilir.*

## Lisans

Depoda henüz bir lisans dosyası yoktur. Kullanım ve yeniden dağıtım koşulları belirlenene kadar tüm hakları saklıdır.
