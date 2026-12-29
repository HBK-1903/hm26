// HM26 — Sözlük: oyunda geçen kısaltmalar ve teknik terimler. Yalnızca metin; maç motorunu veya kayıtları etkilemez.

export interface GlossaryTerm { term: string; short?: string; meaning: string }
export interface GlossarySection { id: string; title: string; terms: GlossaryTerm[] }

export const GLOSSARY: GlossarySection[] = [
  {
    id: 'match',
    title: 'Canlı maç',
    terms: [
      { term: 'Beklenen gol', short: 'xG', meaning: 'Bir şutun gole dönüşme olasılığı. Takımın toplam xG değeri, ne kadar gol pozisyonu ürettiğini gösterir; gerçek skorla aynı olmak zorunda değildir.' },
      { term: 'Şut', meaning: 'Kaleye veya kale dışına yapılan vuruşların toplam sayısı.' },
      { term: 'İsabetli şut', meaning: 'Kaleye doğru giden ve kalecinin kurtarabileceği ya da golle sonuçlanan şut.' },
      { term: 'Korner', meaning: 'Rakibin kendi kale çizgisinden çıkardığı top sonrası kullanılan köşe vuruşu.' },
      { term: 'Isı haritası', short: 'Isı', meaning: 'Topun en çok bulunduğu bölgeleri renkle gösterir. Açma veya kapatma tercihin saklanır.' },
      { term: 'Tribün', meaning: 'Kulübe ve tribüne bakış. Atmosfer görünümüne geçer; maç akışını değiştirmez.' },
      { term: 'Sahne', meaning: 'Gol, kart, değişiklik gibi önemli olayları kısa bir canlandırmayla gösterir. Gol, VAR iptali ve kırmızı kart sahnesi bitene kadar maç bekler; diğer sahneler maçı durdurmaz. Sahneleri kapatabilirsin.' },
      { term: 'Yavaşlat', meaning: 'Kritik anlarda olay akışını yavaşlatır. Kapatılabilir.' },
      { term: 'Kenardan talimat', meaning: 'Maç sırasında takıma kısa bir talimat verme. Sonuçlarını maç motoru hesaplar.' },
      { term: 'Maç masası', meaning: 'Değişiklik, taktik, kadro ve maç günlüğünün açıldığı panel.' },
      { term: 'Kullanılabilir değişiklik', meaning: 'Maçta kalan oyuncu değişikliği hakkı. En fazla 5 değişiklik yapılabilir.' },
      { term: 'Ortalama kondisyon', short: 'Kondisyon', meaning: 'Sahadaki oyuncuların ortalama fiziksel enerjisi. Düştükçe bir değişiklik düşünülebilir.' },
      { term: 'Güvenli nokta', meaning: 'Maçın kaydedilmiş son durumu. Uygulama kapanırsa maç bu noktadan devam eder.' },
      { term: 'VAR', meaning: 'Video yardımcı hakem. Bir golün geçerliliğini video incelemesiyle yeniden değerlendirir.' },
      { term: 'Dakika', short: '′', meaning: 'Olayın gerçekleştiği dakika. Örneğin 31′ 31. dakikayı gösterir.' },
    ],
  },
  {
    id: 'positions',
    title: 'Mevkiler ve dizilim',
    terms: [
      { term: 'Kaleci', short: 'KL', meaning: 'Kalenin önünde duran oyuncu.' },
      { term: 'Stoper', short: 'STP', meaning: 'Savunmanın merkezinde oynayan oyuncu.' },
      { term: 'Bek', short: 'BK', meaning: 'Savunmanın iç kanadında oynayan oyuncu.' },
      { term: 'Kanat bek', short: 'KB', meaning: 'Kanatta, hem savunma hem hücuma destek veren oyuncu.' },
      { term: 'Ön libero', short: 'DOS', meaning: 'Defansın önünde oynayan, savunmayı koruyan orta saha oyuncusu.' },
      { term: 'Merkez orta saha', short: 'MOS', meaning: 'Sahanın merkezinde oyunu kuran orta saha oyuncusu.' },
      { term: 'Ofansif orta saha', short: 'OOS', meaning: 'Forvetlerin arkasında pas ve gol üretimine katılan oyuncu.' },
      { term: 'Kanat', short: 'KNT', meaning: 'Sahanın kenarında hücum eden oyuncu.' },
      { term: 'Santrafor', short: 'SN', meaning: 'Hücumun merkezinde gol bitirici olarak oynayan oyuncu.' },
      { term: 'Dizilim', meaning: 'Oyuncuların savunma, orta saha ve hücum hatlarındaki sayısı. 4-4-2 dizilimi 4 savunmacı, 4 orta saha, 2 forvet demektir.' },
    ],
  },
  {
    id: 'club',
    title: 'Kulüp ve stadyum',
    terms: [
      { term: 'Ev sahibi', meaning: 'Maçı kendi stadyumunda oynayan takım.' },
      { term: 'Deplasman', meaning: 'Maçı rakibin stadyumunda oynayan takım.' },
      { term: 'Alternatif forma', meaning: 'İki takımın renkleri benzediğinde deplasman takımının kullandığı ikinci forma.' },
      { term: 'Kulüp kısaltması', meaning: 'Her kulübün üç harfli kısa adı. Örneğin YV, Denizli Yeşilova SK\'yı gösterir.' },
      { term: 'Stadyum seviyesi', short: 'Sv', meaning: 'Stadyumun gelişim seviyesi. Seviye arttıkça tribün katları ve çatı gibi bölümler görünür.' },
      { term: 'Koltuk', meaning: 'Stadyumun toplam kapasitesi.' },
    ],
  },
  {
    id: 'staff',
    title: 'Kadro ve yardımcı kadro',
    terms: [
      { term: 'Yardımcı kadro', meaning: 'Asistan, kaleci antrenörü, fizyoterapist ve analistten oluşan teknik ekip. Yalnızca bilgi amaçlı gösterilir; maç sonucunu etkilemez.' },
      { term: 'Fizyoterapist', meaning: 'Sakatlık ve iyileşme süreçlerinden sorumlu sağlık personeli.' },
      { term: 'Analist', meaning: 'Rakip ve kendi takımın maç verilerini inceleyen personel.' },
    ],
  },
];
