# Depth Theory sonuçlarından çıkarılabilenler

[Ozillo araması](https://studio.ozillo.com/similar-channels?handle=UCskKty8VpO8S7eLX0xU_u3A&sort_by=similarity_desc&type=1) 12 Aralık 2026'da yatay içerik ve azalan benzerlik seçiliyken incelendi. İlk kart aranan kanal. Ardından gelen, dört video başlığı ve süresi eksiksiz okunan 19 kart karşılaştırıldı. Sonraki kartın metni kesildiği için örneğe alınmadı.

## Alev göstergesi

Kaynak dahil 20 kartta görünen toplam izlenme sayısını görünen abone sayısına böldüm. Ekrandaki çarpana göre mutlak göreli hatanın ortancası %1,01 ve en yüksek hata %3,70 oldu. Kısaltılmış izlenme ve abone sayıları yuvarlandığı için farkın kesin sebebi bilinmiyor. Depth Theory için 20,4 milyon / 45,1 bin ≈ 452,3 ve görünen değer 452,0. Squidium 1028,0 ile yedinci öneri olduğu için sıralama bu çarpana göre azalan basit bir sıralama olamaz.

## Hangi tek ölçü gözlenen sıraya uyuyor?

Her ölçüye göre 19 öneriyi ayrı ayrı sıralayıp Ozillo sırasıyla Spearman sıra korelasyonunu hesapladım. +1 tam uyum, 0 monoton ilişkinin yokluğu, −1 ters sıra demek. Yakınlık için iki değerden küçüğünü büyüğüne böldüm. Süre dört videonun ortancasıdır.

| Ölçü | Korelasyon |
| --- | ---: |
| Video sürelerinin yakınlığı | 0,386 |
| Toplam video sayılarının yakınlığı | 0,372 |
| Alev çarpanı, büyükten küçüğe | 0,365 |
| Abone sayısı, büyükten küçüğe | −0,196 |
| Dört başlıktaki kelime kümelerinin Jaccard benzerliği, çevirisiz | −0,380 |

Bu ilişkiler yalnızca gözlenen 19 aday içindir. Bunlardan sıralama ağırlığı veya nedensellik çıkarılamaz.

## Seri hipotezi ve tekrar denemesi

Depth Theory'de dört başlıktan üçü aynı en az dört kelimelik girişle başlıyor. Önerilerde bu eşiği yalnız Teoria Abissal ve Bajo el Abismo geçiyor. İkisinde de dörtte dört ve aynı sorunun farklı dillerdeki karşılıkları kullanılıyor. Squidium ve The Blue Maw ise kaynağın başka bir videosuna çok benzeyen birer başlık içeriyor.

YTConsole denemesinde ortak seri önce geliyor. Seri içinde ortanca süre yakınlığı öncelikli. Üç dildeki bu örnek kalıp elle eşleştirildi. Diğer seriler için ortak başlangıçlar ve YouTube'un sağladığı çevrilmiş başlıklar kullanılıyor. Kanal adı, kimliği ve hedef sıra kurala dahil edilmedi.

19 kart ters sırada rankCandidates işlevine verildi. Her kart için yalnızca dört başlık ve süre kullanıldı. YouTube arama konumları, etiketler ve kategori bilgileri bu denemede yoktu. Canlı uygulama son 12 videoyu kullanabildiği için sonuçlar değişebilir.

| Kanal | Ozillo sırası | YTConsole denemesi |
| --- | ---: | ---: |
| Teoria Abissal | 1 | 1 |
| Bajo el Abismo | 2 | 2 |
| Błękitne Tajemnice | 3 | 11 |
| LetsGoSwimmin' | 4 | 8 |
| DEEP HUNT | 5 | 17 |
| Raubtier | 6 | 10 |
| Squidium | 7 | 4 |
| The Blue Maw | 8 | 3 |
| Bright Side Deep Sea | 9 | 9 |
| Science Revealed | 10 | 13 |
| Abyss Primal Español | 11 | 19 |
| Apex Paleo | 12 | 15 |
| The Blue Wilds | 13 | 5 |
| Temná hlubina | 14 | 14 |
| Wildlife Archive | 15 | 7 |
| Cold Depths | 16 | 6 |
| DeepDiveDiscoveries | 17 | 18 |
| BeyondTheBlue | 18 | 12 |
| Oceanverse | 19 | 16 |

Spearman korelasyonu 0,447. İlk beşte iki ortak kanal var. Bu aynı örnek üzerinde geliştirilmiş bir kuralın tekrar denemesidir. Bağımsız doğrulama için kuralları sabit tutup başka kaynak kanallarda önce YouTube aramasının Ozillo adaylarını bulma oranını, sonra yalnız ortak adayların sıralamasını ayrı ölçmek gerekir.
