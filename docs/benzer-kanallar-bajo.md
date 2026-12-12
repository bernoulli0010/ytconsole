# Bajo el Abismo karşılaştırması

12 Aralık 2026 tarihinde [Ozillo ekranında](https://studio.ozillo.com/similar-channels?handle=UCub4hr8atMl-hWPHmohgfJA&sort_by=similarity_desc&type=1) yatay içerik ve azalan benzerlik seçiliydi. Craft Anything 0.7.0 Clean Room ayrı profilde giriş sayfasına yönlendirildi. Veriler açık Chrome penceresindeki kartlardan okundu.

Kaynak ve 18 tam kart için dörder başlık ve süre kaydedildi. Sonraki kart eksikti. Başlıklar ekrandaki sırada, adaylar ters sırada verildi. Arama ağırlığı, etiket ve çeviri alanları kullanılmadı. İlk sekiz öneri kural geliştirmede kullanıldı. Genişletilmiş liste aynı kanala ait olduğundan bağımsız doğrulama sayılmaz.

| 18 sabit aday | Önce | Sonra |
| --- | ---: | ---: |
| İlk üçte ortak kanal | 1 | 3 |
| İlk beşte ortak kanal | 2 | 3 |
| Spearman | 0,290 | 0,523 |

Ozillo ilk üçte LetsGoSwimmin’, Błękitne Tajemnice ve Teoria Abissal gösterdi. YTConsole, aynı seri girişini kullanan Teoria Abissal kanalını ilk sıraya aldı. Wildlife Archive iki denemede de 12. sırada kaldı. Ozillo’da dördüncüydü.

Sözlük yalnızca bazı deniz canlıları ve tarih öncesi konularını kapsıyor. En az iki farklı ortak kavram arıyor. YouTube aday seçiminde her başarılı sorgunun ilk üç farklı kanalına yer ayrılıyor. Toplam 24 aday sınırı korunuyor.

- `node scripts/benzer-olc.js` bu örneği sıralar ve iki eski raporun kayıtlı sıralarını kontrol eder.
- `node scripts/benzer-olc.js --live` YOUTUBE_API_KEY ile üç kaynak için YouTube kotası harcar. Yatay tahmin edilen sonuçlarda görünen kanal adını birebir karşılaştırır. Ad değişiklikleri eşleşme kaçırabilir. Tekrarlanan adlarda ölçümü durdurur. found ortak kanal sayısıdır. Spearman yalnız ortak kanalların kendi aralarındaki sırasını ölçer.
