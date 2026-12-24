# ytconsole

### Kanal profili

Kanal panosunda **Kanal Detayı → Kanalım · Analytics ile doğrula** seçeneği, yöneticiye ait YouTube kanalının gelir raporunu açar. Google ile giriş yapılandırması (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, mevcut `/giris/google/donus` dönüş adresi), YouTube Data API v3 ve YouTube Analytics API gerekir. Google izin ekranına `youtube.readonly` ve `yt-analytics-monetary.readonly` kapsamlarını ekleyin. Bu izinler yalnızca rapor istendiğinde sorulur. Yanlış kanal seçilirse rapor gösterilmez. Erişim belirteci saklanmaz. Son rapor 10 dakika boyunca imzalı HttpOnly çerezinde kalır.

[YouTube Analytics](https://developers.google.com/youtube/analytics/channel_reports) verileri son üç gün hariç 28 günü kapsar. RPM, USD cinsinden tahmini gelirin toplam görüntülemeye bölünüp 1.000 ile çarpılmasıyla hesaplanır. Shorts için Studio'nun etkileşimli izlenmeye dayalı RPM değeri farklı olabilir.

Herkese açık kanallarda Katıl düğmesi varsa açık, [500 abone eşiğinin](https://support.google.com/youtube/answer/13429240?hl=tr) altındaysa kapalı tahmini gösterilir. Bu sinyaller reklam gelirini kanıtlamaz. Diğer durumlarda sonuç bilinmiyor olarak kalır. Düzenle ile durum ve RPM bu tarayıcıda değiştirilebilir. Otomatik ve boş RPM ile kaydetmek ayarı sıfırlar.

Örnek senaryo, son videolardaki izlenme paylarını kullanır. Üç dakikayı aşan videolar için 3–6 USD, diğerleri için 0,02–0,20 USD örnek RPM uygulanır. Aralıklar [Digiday görüşmeleri](https://digiday.com/media/how-youtube-shorts-revenue-compares-to-long-form-video-revenue-for-creators/) ve [AIR verilerinden](https://air.io/en/air-data-findings) hareketle seçilmiştir. Süre, Shorts ayrımını kesin olarak vermez. Olası kazanç toplam izlenmeyi, bu bilgi yoksa son videoların izlenmelerini baz alır. Geçmişteki gelir değişimleri hesaba katılmaz.

YouTube içerik üreticileri için basit, hızlı bir forum. Node.js + Express + Postgres (Supabase). Vercel'de çalışır.

## Yerelde çalıştırma

```
npm install
npm start
```

Tarayıcıda http://localhost:3000 adresini aç. `DATABASE_URL` tanımlı değilse yerel, gömülü bir Postgres (`data/pg` klasörü) kullanılır; ek kurulum gerekmez.

**İlk kayıt olan kullanıcı otomatik olarak Yönetici olur.**

## Vercel + Supabase ile yayına alma

1. **Supabase** > projen > **Connect** > **Transaction pooler** bağlantı adresini kopyala (port `6543`). `[YOUR-PASSWORD]` kısmını veritabanı şifrenle değiştir.
2. **Vercel** > proje > **Settings > Environment Variables**: `DATABASE_URL` adında ekle, değer olarak bu adresi yapıştır (Production + Preview).
3. **Deployments** > son deploy > **Redeploy**. İlk istekte tablolar `forum` şemasında otomatik oluşturulur.
4. Siteyi aç ve ilk kaydı sen yap.

Tablolar `forum` şemasında durur ve RLS açıktır; Supabase'in herkese açık API'si bunlara erişemez.

## Google ile giriş

Google bilgileri tanımlı değilse "Google ile devam et" düğmesi görünmez; şifreyle giriş çalışmaya devam eder.

1. [Google Cloud Console](https://console.cloud.google.com/) > **Google Auth Platform**: uygulama adını ve destek e-postasını gir, hedef kitleyi **External** seç. Herkesin girebilmesi için uygulamayı yayınla (**Publish app**).
2. **Clients > Create client > Web application** ile bir istemci oluştur.
3. **Authorized redirect URIs** bölümüne şunları ekle (adres birebir aynı olmalı; www'li ve www'siz adres ayrı sayılır):
   - `https://SITE-ADRESIN/giris/google/donus`
   - `http://localhost:3000/giris/google/donus` (yerelde denemek için)
4. **Vercel > Settings > Environment Variables**: `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` değerlerini ekle, sonra **Redeploy** yap. Gizli anahtarı koda ya da GitHub'a ekleme.

Yeni kişiler Google ile girdikten sonra kullanıcı adı seçer. Mevcut üyeler önce şifreyle girip **Profili düzenle > Google hesabını bağla** ile hesaplarını bağlar. Google'dan e-posta adresi istenmez; yalnızca Google'ın hesap kimliği (`google_sub`) tutulur.

## Şifremi unuttum (e-posta)

Giriş sayfasındaki "Şifremi unuttum" bağlantısı, [Resend](https://resend.com) ile e-posta gönderir. `RESEND_API_KEY` tanımlı değilse sayfa, sıfırlamanın şu an kullanılamadığını yazar; kayıtta ve profilde e-posta istenmez.

1. Resend'de hesap aç, **Domains > Add Domain** ile `ytconsole.com` alan adını ekle.
2. Resend'in gösterdiği DNS kayıtlarını alan adının DNS ayarlarına aynen ekle ve doğrulanmasını bekle.
3. Resend'de bir API anahtarı oluştur. Anahtarı koda ya da GitHub'a ekleme.
4. **Vercel > Settings > Environment Variables** (Production) bölümüne ekle, sonra **Redeploy** yap:
   - `RESEND_API_KEY`: API anahtarı
   - `MAIL_FROM` (isteğe bağlı): varsayılan `ytconsole <noreply@ytconsole.com>`. Resend'de doğrulanan alan adıyla aynı olmalı.
   - `SITE_URL` (isteğe bağlı): e-postalardaki bağlantıların site adresi, varsayılan `https://ytconsole.com`. Yerelde denerken `http://localhost:3000` yap.

Yeni üyeler kayıtta e-posta girer ve gelen bağlantıyla doğrular. Mevcut üyeler **Profili düzenle > E-posta adresini yönet** bölümünden adres ekler. Sıfırlama yalnızca doğrulanmış adreslerde çalışır; adres eklemeden şifresini unutan üyeler kullanamaz. Sıfırlama bağlantısı 30 dakika geçerli ve tek kullanımlıktır; şifre yenilenince diğer oturumlar kapanır.

## Canlı dublaj

`/dublaj` sayfası, başka bir sekmede oynayan İngilizce videoyu Türkçe seslendirir. Deneme aşamasındadır, yalnızca yöneticiler görür. API anahtarı, ek hesap ya da sunucu ayarı gerekmez; kullanım ücreti yoktur.

- Konuşma algılama (Silero VAD), yazıya dökme (Moonshine base) ve çeviri (Mozilla'nın Firefox modeli, Bergamot motoruyla) kullanıcının işlemcisinde çalışır. Videonun sesi sunucuya ya da başka bir servise gönderilmez.
- Çeviri modeli `public/static/models/entr` klasöründedir (15 MB, MPL 2.0; kaynak bilgisi klasördeki README'de). Dosyalar açıldıktan sonra SHA-256 özetiyle doğrulanır. Modeli değiştirirsen `public/static/dub-translate-worker.js` dosyasındaki özetleri de güncelle.
- Yarım cümleleri birleştiren kurallar ve çeviride düzeltilen sözler (ör. Minecraft, thumbnail, "hold on") `public/static/dub-text.mjs` dosyasındadır.
- Silero ve Moonshine Hugging Face'ten, Transformers.js ve Bergamot jsDelivr'den iner. İlk indirme toplam yaklaşık 120 MB'dir. Modeller tarayıcı önbelleğinde tutulur, yalnızca düğmeye basınca yüklenir.
- Türkçe metni tarayıcının sesleri okur. Edge'in "Natural" sesleri çevrim içidir ve Türkçe metni Microsoft'a gönderir; Windows'taki ses (ör. Tolga) bilgisayarda çalışır.
- **Kaliteli çeviri (deneme, isteğe bağlı):** `public/static/dub-opus.mjs`, Helsinki-NLP OPUS-MT modelini (CC BY 4.0, yaklaşık 590 MB daha) ekran kartında çalıştırır. Yalnızca seçilip düğmeye basılınca Hugging Face'ten iner ve tarayıcının özel dosya alanında (OPFS, `public/static/dub-store.mjs`) saklanır. Yüklenemezse ya da hata verirse Hızlı çeviriye dönülür. Paketteki `tokenizer.json` hatalı sıralıdır, yüklenirken `vocab.json` ile düzeltilir; model sürümünü değiştirirsen bunu yeniden kontrol et.
- Bilgisayarda Edge ya da Chrome gerekir. Modeller bellek kullanır; RAM azsa Windows bunun için C: diskini kullanabilir.

## İçecek simülasyonu

`/icecek-simulasyonu` sayfası, gazlı içecek açma ve dökme videosunu 3B olarak hazırlar. Yalnızca yöneticiler görür; diğer herkese sayfa da dosyaları da 404 döner.

- Görüntü (three.js), sesler ve MP4 dosyası yöneticinin tarayıcısında oluşur; sunucuya yük bindirmez, API anahtarı gerekmez.
- Dosyalar `views/icecek` klasöründedir (`public` değil), böylece yönetici olmayanlar indiremez. Yeni dosya eklersen `server.js` içindeki `ICECEK_DOSYA` listesine de yaz.
- Hazır içecek adları uydurmadır. İçecekler, sıra, renkler, kamera, bardak, süre ve video boyutu sayfadan değişir; ayarlar tarayıcıda saklanır.
- Video indirmek için bilgisayarda Chrome ya da Edge gerekir (WebCodecs).

## Gönderi oluşturucu

`/gonderi-olustur` sayfası, YouTube Topluluk sekmesi için gönderi metinleri hazırlar. Yalnızca yöneticiler görür; diğer herkese sayfa ve API'ler 404 döner. Token ya da bakiye sistemi yoktur.

- Kaynak: serbest yazı, bir YouTube videosu ya da bir kanal. Gönderi tipi (metin, anket, test, resimli, resimli anket), ruh hali, amaç ve dil seçilir; her seferde 3 gönderi oluşur.
- Metni Claude yazar. Resimli tiplerde görsel üretilmez, görsel üretim aracına yapıştırılacak İngilizce bir görsel tarifi verilir.
- **Anahtarsız kullanım (varsayılan):** "Komutu Kopyala" seçimlere göre hazırlanan komutu panoya kopyalar. Komut claude.ai'de yeni bir sohbete yapıştırılır; Claude'un cevabı kopyalanıp "Cevabı Yapıştır" düğmesine basılınca gönderiler kartlar hâlinde görünür. Tarayıcı panoyu okumaya izin vermezse cevap açılan kutuya Ctrl+V ile yapıştırılır. Ek ücret yoktur, claude.ai hesabı yeterlidir.

Ortam değişkenleri (**Vercel > Settings > Environment Variables**, sonra **Redeploy**). Anahtarları koda ya da GitHub'a ekleme:

1. `ANTHROPIC_API_KEY` (isteğe bağlı): [Anthropic Console](https://console.anthropic.com/) > **API Keys**. Tanımlıysa sayfada ayrıca "Doğrudan Oluştur" düğmesi çıkar ve gönderiler tek tıkla `claude-opus-5-5` ile oluşur; ücreti Anthropic hesabından düşer.
2. `YOUTUBE_API_KEY` (isteğe bağlı): [Google Cloud Console](https://console.cloud.google.com/) > **YouTube Data API v3**'ü etkinleştir > **Credentials > API key**. Varsa video açıklaması ve etiketleri de kullanılır, **Kanal** sekmesinde arama çalışır. Yoksa video sekmesi yalnızca başlık ve kanal adıyla çalışır, kanal araması kapalıdır.

## Testler

```
npm test
```

Giriş, kayıt, oturum, şifre sıfırlama ve Google akışını geçici veritabanı, sahte Google ve sahte e-posta sunucusuyla dener. Gerçek verilere dokunmaz, gerçek e-posta göndermez.

## Özellikler

- Bölüm/kategori yapısı (Genel, Kanal Büyütme, İçerik Üretimi, Para Kazanma, Pazar Yeri)
- Konu açma, cevap yazma, düzenleme, silme, alıntılama
- **Çevrimiçi sayacı**: son 5 dakikada aktif olan üye + ziyaretçi sayısı, üst menüde ve yan panelde canlı güncellenir; `/cevrimici` sayfasında kimin nerede olduğu ve rekor görünür
- "Faydalı" oyu ve en faydalı üyeler listesi
- YouTube linkleri mesajda otomatik video olarak gömülür
- Kullanıcı adı ve şifreyle ya da Google ile giriş, e-postayla şifre sıfırlama
- Üye profilleri (kanal linki, hakkında), üye listesi, arama
- **Üyelere özel konular**: konu ve mesaj içeriklerini yalnızca giriş yapan üyeler görür. Ziyaretçiler kategorileri ve konu başlıklarını görür; bir konuya tıklayınca giriş sayfasına yönlendirilir. Ziyaretçi araması mesaj metinlerine bakmaz
- **Konu onayı** (`/onay`): üyelerin açtığı konular yönetici onayından sonra yayınlanır; yönetici ve moderatörlerin konuları doğrudan yayınlanır
- Yönetici/moderatör: konu sabitleme, kilitleme, silme
- **İçerik stratejisi** (`/strateji`): 5 video türü ve büyüme planı. Yalnızca yöneticiler görür, metinler `strategy.js` dosyasında
- **Gönderi oluşturucu** (`/gonderi-olustur`): YouTube Topluluk gönderisi metinleri. Yalnızca yöneticiler görür
- **Canlı dublaj** (`/dublaj`): internetteki İngilizce videoları ücretsiz Türkçe dublajla izleme. Yalnızca yöneticiler görür, ses bilgisayarda işlenir
- Koyu / açık tema, mobil uyumlu

## Moderatör atama

Supabase > **SQL Editor**:

```sql
UPDATE forum.users SET role = 'mod' WHERE lower(username) = lower('kullaniciadi');
```
