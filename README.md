<p align="center">
  <img src="docs/images/kapak.webp" alt="HM26: ışıklandırılmış stadyumda Bir kulüp. Bin karar. yazılı oyun kapağı" width="100%">
</p>

<h1 align="center">HM26 · Manager26</h1>

<p align="center">
  <strong>Bir kulüp. Bin karar. Kendi futbol hikâyen.</strong><br>
  Türkçe, tek oyunculu futbol menajerlik oyunu.
</p>

<p align="center"><strong><a href="https://hbkmanage26.pages.dev/">Oyunu oyna →</a></strong></p>

## İçindekiler

- [Oyun hakkında](#oyun-hakkında)
- [Oynanış](#oynanış)
- [Kayıt, çevrimdışı kullanım ve veri](#kayıt-çevrimdışı-kullanım-ve-veri)
- [Geliştirici ortamı](#geliştirici-ortamı)
- [Testler](#testler)
- [Dağıtım](#dağıtım)
- [Dokümanlar](#dokümanlar)
- [Lisans](#lisans)

## Oyun hakkında

HM26, kurgusal bir Türk futbol dünyasında bir kulübün başına geçtiğin, tek oyunculu bir menajerlik oyunudur. Menajerini oluşturur, bir kulüp seçer ve kariyerini sezonlar boyunca şekillendirirsin.

Kulüpler, oyuncular, rakipler ve liglerin tamamı oyun içinde kurgulanmıştır. Maç sonuçları ve olaylar, depoda yer alan deterministik maç motoru tarafından üretilir.

## Oynanış

- **Kulüp:** kulübün genel durumunu, bütçesini ve gündemini takip edersin.
- **Kadro:** oyuncuların form, kondisyon ve sakatlık durumlarını izler; ilk 11'i ve yedekleri belirlersin.
- **Taktik:** diziliş ve oynama tarzını seçersin. Maç öncesi planını Maç Hazırlığı ekranında gözden geçirirsin.
- **Transfer masası:** oyuncu alım-satım görüşmelerini yönetirsin.
- **Maç:** karşılaşmaları **canlı** izleyip müdahale edebilir ya da **hızlı** simüle edebilirsin. Canlı maçta değişiklik, taktik ve motivasyon kararları verebilirsin; önemli anlar sahada ve skor tabelasında takip edilir.
- **Maç sonrası:** maç raporunu, istatistikleri ve röportajları görürsün.
- **Haberler ve gelen kutusu:** kulüple ilgili gelişmeleri takip edersin.
- **Lig ve sezon:** rekabet ekranında lig ve kupa durumunu takip edersin; istatistik merkezi ve sezon sonu ekranı kariyerini özetler.

Amacın, kulübünü hem sahada hem sahanın dışında geliştirerek hedeflerine ulaşmak ve kendi başarı hikâyeni yazmaktır.

## Kayıt, çevrimdışı kullanım ve veri

- Kariyer verisi **tarayıcının kendi depolamasında** (IndexedDB) tutulur. Hesap açılmaz; cihazlar arası eşitleme veya bulut yedekleme yoktur.
- Desteklenen tarayıcılarda, gerekli dosyalar ilk açılışta kaydedildikten sonra oyun çevrimdışı da oynanabilir.
- Oyun içi kulüp, oyuncu ve ligler kurgusaldır. Tanıtım görselleri de kurgusal bir örnek kariyerden alınmıştır.

## Geliştirici ortamı

**Teknolojiler:** React, TypeScript, Vite; canlı maç sahnesi için Phaser; stil için Tailwind CSS; testler için Playwright ve jsdom.

**Gereksinimler**

- Node.js **22.22.3** (`.nvmrc` ile sabitlenir; `package.json` sınırı `>=22.22.2 <23`).
- npm **10.9.8** (`packageManager` alanıyla belirtilir).

**Kurulum ve çalıştırma**

```bash
npm ci               # kilitli bağımlılıklar
npm run dev          # geliştirme sunucusu (Vite)
npm run build        # tip denetimi + üretim derlemesi + service worker manifesti → dist/
npm run preview      # üretim derlemesini yerelde önizle
```

PWA özellikleri (service worker, kurulum, çevrimdışı önbellek) yalnızca üretim derlemesinde etkindir.

## Testler

Depoda birçok QA betiği vardır. Yaygın kullanılanlar:

```bash
npm run qa:pwa       # manifest, kısayollar, splash bağlantıları ve service worker önbelleği
npm run qa:all       # tam regresyon: derleme, simülasyon, arayüz ve tarayıcı testleri
```

- `qa:all` uzun sürer ve Playwright Chromium gerektirir. Tarayıcı testleri için `npx playwright install chromium` kullanılabilir.
- Test koşuları ve kanıtlar `TEST-DEFTERI.md` dosyasında kayıt altında tutulur; son tam QA raporu `QA-AUTOMATION-LATEST.md` içindedir.

## Dağıtım

Üretim derlemesi `dist/` klasörüne çıkar ve Cloudflare Pages üzerinde yayınlanır. Adımlar için [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md) dosyasına bakın.

## Dokümanlar

| Dosya | İçerik |
| --- | --- |
| [DEPLOY-CLOUDFLARE.md](DEPLOY-CLOUDFLARE.md) | Cloudflare Pages dağıtım adımları |
| [MATCH-CORE-ROADMAP.md](MATCH-CORE-ROADMAP.md) | Maç çekirdeği ve genişleme yol haritası |
| [MATCH-TRANSFORMATION-PLAN.md](MATCH-TRANSFORMATION-PLAN.md) | Maç motoru ve maç ekranı dönüşüm planı |
| [QA-MATCH-BALANCE.md](QA-MATCH-BALANCE.md) | Maç dengesi önce/sonra kontrolü |
| [QA-REPORT.md](QA-REPORT.md) | Kapsamlı QA ve eksik raporu |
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

*Görseller, kurgusal bir örnek kariyerden alınmıştır. Çevrimiçi sürüm depodaki son değişiklikleri henüz içermiyor olabilir.*

## Lisans

Depoda henüz bir lisans dosyası yoktur. Kullanım ve yeniden dağıtım koşulları belirlenene kadar tüm hakları saklıdır.
