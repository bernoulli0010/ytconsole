'use strict';
// "İçerik Stratejisi" sayfasının içeriği (yalnızca yöneticiler görür).
// Metinleri değiştirmek için bu dosyayı düzenlemek yeterli; görünüm views/strategy.ejs içinde.

const nodes = [
  {
    slug: 'temel', name: 'Temel', icon: '🏛️', phase: 1, when: '1. hafta',
    tagline: 'Alanını belirle', motto: 'Bu kanal neyle ilgili?',
    short: 'Kanalın konusunu baştan sona özetleyen ana video.',
    plan: 'Konunu tek bir kapsamlı videoda anlat. Burada izlenme değil netlik ara.',
    outcome: '1 video · Net kimlik',
    body: [
      'Temel video, kanalının tanıtım tabelasıdır. Kanala ilk kez giren biri bu videoyu açtığında ne anlattığını, kime anlattığını ve neden seni izlemesi gerektiğini anlamalı.',
      'Konuyu geniş tut ama dağıtma. Her alt başlığa kısaca değin ve detayını sonraki videolara bırak. Böylece ileride çekeceğin videoların hepsi buraya bağlanabilir.',
      'İlk günlerde az izlenmesi normal. Bu videonun asıl işi, kanal büyüdükçe yeni gelenlere sağlam bir başlangıç noktası sunmak.',
    ],
    facts: [
      ['Kime hitap eder?', 'Kanalı ilk kez gören herkese'],
      ['Nasıl bulunur?', 'Kanal sayfası, oynatma listeleri ve diğer videolardaki bağlantılar'],
      ['Başlık kalıbı', '"[Konu] rehberi: başlamadan önce bilmen gerekenler"'],
      ['Beklenen sonuç', 'Az izlenme, net bir kanal kimliği'],
    ],
    examples: [['Kahveye Giriş: Çekirdekten Fincana Bütün Yolculuk']],
    checks: ['Video kanalın konusunu ilk 30 saniyede söylüyor.', 'Her bölüm ileride ayrı bir videoya dönüşebilir.', 'Video kanal sayfasında öne çıkarılmış.'],
  },
  {
    slug: 'capa', name: 'Çapa', icon: '⚓', phase: 2, when: '2–5. hafta',
    tagline: 'Aramada bulun', motto: 'Aradığım cevap burada',
    short: 'İnsanların zaten arattığı sorulara net cevaplar.',
    plan: 'Alanında düzenli aranan soruları bul, her birine ayrı bir video çek.',
    outcome: '4 video · İlk aboneler',
    body: [
      'Yeni bir kanalı kimse adıyla aramaz, ama çözmek istediği sorunu arar. Çapa videolar bu hazır talebi karşılar ve seni hiç tanımayan insanları kanala getirir.',
      'Konu seçerken YouTube arama önerilerine, YouTube Studio\'daki araştırma verilerine ve forumlarda sık sorulan sorulara bak. Başlıkta izleyicinin kullandığı kelimeleri kullan.',
      'Cevabı geciktirme. Soruyu hızlıca yanıtla, sonra detaya gir. Videonun sonunda izleyiciyi aynı konudaki bir Küme videosuna yönlendir.',
    ],
    facts: [
      ['Kime hitap eder?', 'Seni tanımayan ama bir cevap arayan kişilere'],
      ['Nasıl bulunur?', 'YouTube ve Google araması'],
      ['Arama hacmi', 'Yüksek ve düzenli'],
      ['Beklenen sonuç', 'Uzun süre gelen izlenme ve ilk aboneler'],
    ],
    examples: [['Bol Köpüklü Türk Kahvesi Nasıl Yapılır?'], ['Espresso ile Filtre Kahve Arasındaki Fark Nedir?'], ['Makine Olmadan Evde Latte Nasıl Yapılır?']],
    checks: ['Başlıktaki ifade gerçekten aranıyor.', 'Ana sorunun cevabı videonun başlarında.', 'Bitiş ekranı ilgili bir videoya gidiyor.'],
  },
  {
    slug: 'kume', name: 'Küme', icon: '🧩', phase: 3, when: '6–10. hafta',
    tagline: 'İzleyiciyi tut', motto: 'Bir tane daha izleyeyim',
    short: 'Meraklısı için birbirine bağlı, detaylı videolar.',
    plan: 'Dar konulara in. Videoları seri halinde birbirine bağla.',
    outcome: '8 video · Uzun izleme süresi',
    body: [
      'İlk izleyicilerin geldiğine göre sıra onlara kalmaları için bir sebep vermekte. Küme videolar, az aranan ama konuyu sevenlerin kaçırmak istemeyeceği detayları anlatır.',
      'Tek tek videolar yerine bir seri düşün. Her video yeni bir soru açsın, sonraki video da onu cevaplasın. Oynatma listesi ve bitiş ekranıyla bu geçişi kolaylaştır.',
      'Burada başarıyı arama trafiğiyle ölçme. İzleyicinin ne kadar kaldığına, kaç video izlediğine ve geri dönüp dönmediğine bak.',
    ],
    facts: [
      ['Kime hitap eder?', 'Konuyu seven ve kanala dönen izleyicilere'],
      ['Nasıl bulunur?', 'Önerilen videolar, oynatma listeleri ve abonelikler'],
      ['Arama hacmi', 'Düşük, ama ilgisi yüksek'],
      ['Beklenen sonuç', 'Daha uzun izleme süresi ve sadık bir kitle'],
    ],
    examples: [['Aynı Çekirdeği 5 Farklı Kalınlıkta Öğüttüm: Tat Nasıl Değişti?'], ['Kahvenin Tadını Bozan Şey Suyun Olabilir'], ['Bakır Cezve mi, Çelik Cezve mi? Kör Tadım Testi']],
    checks: ['Video bir serinin ya da listenin parçası.', 'Önceki ve sonraki videoya bağlantı var.', 'Konu, sadık izleyiciye yeni bir şey öğretiyor.'],
  },
  {
    slug: 'carpisma', name: 'Çarpışma', icon: '💥', phase: 4, when: '3. ay ve sonrası',
    tagline: 'Geniş kitleye açıl', motto: 'Bunu görmem lazım',
    short: 'Konuyla ilgilenmeyeni bile durduran güçlü hikâyeler.',
    plan: 'Alanındaki en şaşırtıcı gerçeği, ön bilgi gerektirmeden anlat.',
    outcome: 'Yüksek risk · Yüksek erişim',
    body: [
      'Çarpışma videosu, konunla hiç ilgilenmeyen birinin bile merak edeceği bir hikâye anlatır. Beklenmedik bir gerçek, büyük bir çelişki ya da inanması güç bir olay iyi bir başlangıçtır.',
      'Başlık ve kapak tek bir soru uyandırmalı. İzleyicinin terim bilmesi gerekmemeli. Ama merak uyandırmak yanıltmak demek değildir: kapağın verdiği sözü videoda tutmazsan izleyici hemen çıkar.',
      'Her deneme tutmaz. Bu yüzden takvimin tamamını buna ayırma. Tutan video için de yeni gelenlerin izleyebileceği bir sonraki videoyu önceden hazırla.',
    ],
    facts: [
      ['Kime hitap eder?', 'Konuyla ilgisi olmayanlar dahil geniş kitleye'],
      ['Nasıl bulunur?', 'Ana sayfa ve önerilen videolar'],
      ['Anlatım tarzı', 'Merak, şaşkınlık ve gerilim'],
      ['Beklenen sonuç', 'Belirsiz, ama erişim potansiyeli yüksek'],
    ],
    examples: [['Hayvan Dışkısından Toplanan Bu Kahve Neden Bu Kadar Pahalı?'], ['Osmanlı\'da Kahvehaneler Neden Yasaklandı?']],
    checks: ['Konuyu bilmeyen biri başlığı hemen anlıyor.', 'Kapaktaki iddia videoda kanıtlanıyor.', 'Yeni gelenlerin izleyeceği sonraki video hazır.'],
  },
  {
    slug: 'kopru', name: 'Köprü', icon: '🌉', phase: 5, when: '4. ay ve sonrası',
    tagline: 'Yeni kitlelere bağlan', motto: 'Bu benim konumla da ilgili',
    short: 'Senin konunu başka bir ilgi alanıyla birleştiren videolar.',
    plan: 'Kitlene yakın bir alan seç, iki tarafın da merak ettiği bir soruya cevap ver.',
    outcome: 'Yeni izleyici kaynakları',
    body: [
      'Köprü videosu iki ilgi alanının kesiştiği yerde durur. Kendi izleyicin konuyu zaten sevdiği için gelir, diğer kitle de kendi alanından bir şey gördüğü için tıklar.',
      'Çarpışmadan farkı, hedefinin belli olmasıdır. Herkese değil, seçtiğin kitleye konuşursun. Bu yüzden o kitlenin neleri merak ettiğini önceden araştır.',
      'Bağlantı doğal olmalı. İki konudan biri süs gibi duruyorsa video iki kitleyi de memnun etmez. Uygun bir kanalla ortak video çekmek de iyi bir köprü olabilir.',
    ],
    facts: [
      ['Kime hitap eder?', 'Seçtiğin komşu bir kitleye (bilim, ekonomi, spor gibi)'],
      ['Nasıl bulunur?', 'O alandaki videoların yanında çıkan öneriler'],
      ['Anlatım tarzı', 'Samimi, bilgilendirici, iki tarafa da tanıdık'],
      ['Beklenen sonuç', 'Kanala farklı alanlardan gelen izleyiciler'],
    ],
    examples: [['Kafein Beyni Nasıl Kandırıyor?', 'Bilim'], ['Bir Fincan Kahvenin Parası Kime Gidiyor?', 'Ekonomi'], ['Antrenmandan Önce Kahve İçmek İşe Yarıyor mu?', 'Spor']],
    checks: ['Hedef kitle tek cümleyle tarif edilebiliyor.', 'Video iki kitleye de gerçek bir fayda sağlıyor.', 'Konu, kanalın ana alanından kopmuyor.'],
  },
];

const compares = [
  {
    a: 'kopru', b: 'carpisma', sub: 'Yeni kitleye ulaşmanın iki yolu',
    rows: [
      ['Yöntem', 'İki ilgi alanını birleştirir', 'Tek bir güçlü merak yaratır'],
      ['Hedef', 'Seçilmiş komşu bir kitle', 'Mümkün olan en geniş kitle'],
      ['Vaat', 'Sevdiğin konunun başka bir yönü', 'Daha önce duymadığın bir hikâye'],
      ['Risk', 'Orta, hedef belli', 'Yüksek, sonuç değişken'],
      ['Örnek', 'Kafein Beyni Nasıl Kandırıyor?', 'Osmanlı\'da Kahvehaneler Neden Yasaklandı?'],
    ],
  },
  {
    a: 'capa', b: 'kume', sub: 'Biri izleyici getirir, diğeri tutar',
    rows: [
      ['Kitle', 'Seni tanımayanlar', 'Kanala dönenler'],
      ['Kaynak', 'Arama', 'Öneriler ve oynatma listeleri'],
      ['Talep', 'Geniş ve düzenli', 'Dar ama ilgili'],
      ['Amaç', 'İlk izlenmeyi almak', 'Sonraki videoyu izletmek'],
      ['Örnek', 'Bol Köpüklü Türk Kahvesi Nasıl Yapılır?', 'Bakır Cezve mi, Çelik Cezve mi?'],
    ],
  },
];

const analogy = [
  ['temel', 'Dükkânın tabelası. Ne sattığını herkes anlar.'],
  ['capa', 'Caddedeki yön levhası. Kahve arayan seni bulur.'],
  ['kume', 'Müdavimlere özel menü. Gelen yine gelir.'],
  ['carpisma', 'Kapının önündeki gösteri. Yoldan geçen durup bakar.'],
  ['kopru', 'Yandaki kitapçıyla ortak etkinlik. Onun müşterisi de seni tanır.'],
];

const ratio = [
  { count: 2, nodes: ['capa', 'kume'], title: 'Çapa + Küme', text: 'Biri aramadan yeni izleyici getirir, diğeri gelenleri kanalda tutar.' },
  { count: 1, nodes: ['carpisma'], title: 'Çarpışma', text: 'Geniş kitleye ulaşmak için ayda bir cesur deneme.' },
  { count: 1, nodes: ['kopru', 'temel'], title: 'Köprü ya da Temel', text: 'Bir ay yeni bir kitleye açıl, gerektiğinde ana konunu güçlendir.' },
];

const bySlug = Object.fromEntries(nodes.map((n) => [n.slug, n]));

module.exports = { nodes, bySlug, compares, analogy, ratio };
