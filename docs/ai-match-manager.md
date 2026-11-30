# HM26 maç menajeri: araştırma ve uygulama notu

## İncelenen yaklaşımlar

- [Utility AI örneği](https://github.com/13luck/utility-ai-behavior): birden fazla adayın, mevcut durumdan türetilen ayrı ölçütlerle puanlanması. HM26 kavramı kendi koduyla uygular; bu paketi kurmaz veya kaynak kodunu kopyalamaz.
- [OpenFootManager menajer kararları](https://github.com/openfootmanager/openfootmanager/pull/648): rakibin yalnızca rastgele aralıklarla değil, anlamlı maç anlarında da durumu değerlendirmesi fikri. Depo GPL-3.0'dır; kodu alınmamıştır.
- [Oyun AI forumu: utility scoring](https://www.reddit.com/r/gameai/comments/9dvzbj/weighted_random_in_utility_ai/): farklı ölçekleri karşılaştırma ve birbirine yakın tercihlerin sürekli değişmesi konusunda tartışma. HM26 değişiklikleri geri alınamaz kararlar olarak, ayrı maç duraklarında değerlendirir; sürekli yeniden karar vermez.
- [Yuka](https://github.com/Mugen87/yuka): MIT lisanslı genel oyun AI kütüphanesi; hareket, algılama ve navigasyon gibi özellikler sunar. HM26'nın mevcut olasılıksal maç motorunda bu karar için böyle bir kütüphaneye veya yeni bağımlılığa ihtiyaç yoktur.
- IFAB Kural 3, beş oyuncu kullanılan ilgili müsabakalarda üç oyun içi fırsat ve ek devre arası fırsatını tanımlar; gerçek müsabakalarda izin verilen sayı organizasyona bağlıdır [1](https://www.theifab.com/laws/latest/the-players/). HM26 mevcut sabit beş/üç kuralını korur; müsabaka bazlı yeni kural eklenmemiştir.
- Şut xG'si, kullanılan tarihsel veriye ve bağlamsal değişkenlere bağlı bir olasılık tahminidir; tek maç sonucu veya farklı modeller birebir aynı olmak zorunda değildir [1](https://statsbomb.com/soccer-metrics/expected-goals-xg-explained/). Bu nedenle değişiklik kartındaki takım profili farkı xG ya da galibiyet ihtimali gibi sunulmaz.

## Uygulanan değişiklik

Eski otomatik değişiklik mantığı, 61. dakikadan sonra rastgele bir kontrolde kondisyonu 62'nin altındaki bir oyuncuyu arıyordu. Yeni maçların AI menajeri 60, 70 ve 80 civarında, ayrıca sakatlıkta karar durumunu değerlendirir. Oyun adımları birkaç saniyeden uzun olduğu için değerlendirme tam olarak bu dakikada değil, onu izleyen ilk motor sınırında gerçekleşir.

- Uygun ve müsait çıkış/giriş çiftleri mevcut takım profili ile karşılaştırılır. Kondisyon, oyuncunun o mevkideki **motor puanı**, sarı kart, sakatlık, skor ve hücum/savunma profilindeki tahmini değişim hesaba katılır.
- Kaleci/saha oyuncusu karıştırılmaz; doğal veya kayıtlı yan mevki aranır. Sakat, cezalı veya emekli yedekler; kırmızı kartlılar ve yeni girmiş sağlıklı oyuncular elenir. Sakat bir saha oyuncusu ise değiştirilebilir. Çok büyük kalite kaybı sırf kondisyon veya kart yüzünden seçilmez.
- Hiçbir seçenek yeterince anlamlı değilse değişiklik yapılmaz. Eşit puanlarda oyuncu kimlikleriyle kararlı seçim yapılır. Sakatlık en yüksek önceliğe sahiptir.
- Planlı durakta iki değişiklik birlikte yapılabilir; mevcut beş değişiklik/üç durak sınırı ve devre arası kuralları uygulanır. **Canlı maçta** kullanıcının takımına otomatik müdahale edilmez. Hızlı sonuçta, mevcut davranış gereği başlangıç kadrosundan sonra iki takım da motor tarafından yönetilir. Yeni maçlarda hem otomatik hem onaylanıp uygulanan kullanıcı değişiklikleri çekirdek olay günlüğüne yazılır.
- Aynı hesap kullanıcının değişiklik masasında açıklanabilir öneri sunar. Öneriyi seçmek yalnızca iki oyuncuyu işaretler; işlem ayrıca kullanıcının onayını gerektirir. Mevcut sıraya alınmış oyuncular tekrar önerilmez. Kariyer ayarlarında öneriler kapatıldığında kart gösterilmez; elle seçim kullanılabilir.
- Yeni kurallarda mevcut durakta kabul edilen istek, sonraki motor adımı dakika sınırını aşsa bile aynı durak hakkını kullanır. Sonraki adım son düdüğe ulaşacaksa önceden onaylanmış değişiklik, kalan süre işletilmeden önce uygulanır. Eski tekrar mantığı değiştirilmez; eski maçlarda son durak bitmişse yalnız devre arası gibi güvenli bir fırsat kullanıcıya sunulur.

Puanlar tasarım hipotezidir, gerçek maç verisinden eğitilmiş bir model veya kazanma olasılığı değildir. Gösterilen profil farkı yalnızca mevcut motor formülünün anlık tahminidir. Uygun yedek yoksa algoritma oyuncuyu yanlış mevkiye zorlamak yerine bekler. Daha geniş denge ölçümü ve gerçek kullanıcı deneyimi ayrıca gereklidir.

## Kayıt ve tekrar

Bu çalışma dalında daha önce eklenmiş isteğe bağlı `ruleset` alanındaki `tactics-ai-v3`, menajer davranışını sürümledi. Güncel yeni maçlar **`match-flow-v7`** kullanır ve v3 menajer ile v6 maç akışı kurallarını da devralır; v7 aynı alanın yeni değeridir, ayrıca bir checkpoint alanı veya kayıt sürümü eklemez. İşaretsiz ve v1–v6 ile başlamış maçlar kendi tarihsel davranışlarıyla yeniden oynatılır. Otomatik karar sınırları kaydedilen yeni durum değil, tekrar sırasında mevcut maç akışından yeniden hesaplanan geçici durumdur. AI skoru yeni rastgele sayı tüketmez ve eski rastgele kontrolün sınırdaki çağrısı korunur; farklı oyuncular sahaya girdiğinde sonraki maç akışı doğal olarak değişebilir.

Yeni sürüm eski kayıtları açabilir; `match-flow-v7` kurallarını tanımayan eski bir oyun sürümü v7 canlı maçını açamaz. Canlı maç güncellemesinde sürüm düşürmekten kaçınılmalıdır.

## Ölçümün kapsamı

`npm run qa:ai-manager` mevki ve kart kurallarını, skor bağlamını, hareketsiz kalma seçeneğini, eski iki canlı kayıt parmak izini ve yeni maçın tekrarını kontrol eder. `npm run qa:ai-manager:browser`, gerçek React/IndexedDB akışında önerinin seçilmesi, iptali, açık onayı ve canlı maçta uygulanmasını sınar.

`npm run qa:ai-manager:sample`, üç lig ve iki favori eşleşmesi için üç farklı kadro tohumu kullanarak eski ve yeni kuralları **300 eşlenik maçta** karşılaştırır; kullanıcı tarafı ev/deplasman arasında değişir. Bu koşuda eski kural 43, yeni kural 591 rakip değişikliği yaptı; yeni kural 275 maçta en az bir değişiklik yaptı ve maç başına en çok dört değişiklik görüldü. Ortalama gol 2,54 → 2,43, xG 2,37 → 2,37 oldu. Ayrıca 30 hızlı simülasyonda iki tarafın da otomatik kararları kontrol edildi. Toplam 18 maçın olayları tekrar üretildi; örnekte hak, uygun mevki veya canlı maçın kullanıcı tarafına otomatik müdahale ihlali görülmedi. Bunlar yalnız seçilmiş tarihsel v2/v3 deterministik örneğinin gözlemleridir; karar kalitesi, bütün lig dengesi veya kazanma gücü kanıtı değildir. Sonraki v4–v6 geniş regresyon ve denge koşularının ayrı kapsamı ve sonuçları `TEST-DEFTERI.md` içindedir.
