# ytconsole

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

Yeni kişiler Google ile girdikten sonra kullanıcı adı seçer. Mevcut üyeler önce şifreyle girip **Profili düzenle > Google hesabını bağla** ile hesaplarını bağlar. E-posta adresi istenmez ve saklanmaz; yalnızca Google'ın hesap kimliği (`google_sub`) tutulur.

## Testler

```
npm test
```

Giriş, kayıt, oturum ve Google akışını geçici veritabanı ve sahte Google sunucusuyla dener. Gerçek verilere ve Google'a dokunmaz.

## Özellikler

- Bölüm/kategori yapısı (Genel, Kanal Büyütme, İçerik Üretimi, Para Kazanma, Pazar Yeri)
- Konu açma, cevap yazma, düzenleme, silme, alıntılama
- **Çevrimiçi sayacı**: son 5 dakikada aktif olan üye + ziyaretçi sayısı, üst menüde ve yan panelde canlı güncellenir; `/cevrimici` sayfasında kimin nerede olduğu ve rekor görünür
- "Faydalı" oyu ve en faydalı üyeler listesi
- YouTube linkleri mesajda otomatik video olarak gömülür
- Kullanıcı adı ve şifreyle ya da Google ile giriş
- Üye profilleri (kanal linki, hakkında), üye listesi, arama
- **Üyelere özel konular**: konu ve mesaj içeriklerini yalnızca giriş yapan üyeler görür. Ziyaretçiler kategorileri ve konu başlıklarını görür; bir konuya tıklayınca giriş sayfasına yönlendirilir. Ziyaretçi araması mesaj metinlerine bakmaz
- **Konu onayı** (`/onay`): üyelerin açtığı konular yönetici onayından sonra yayınlanır; yönetici ve moderatörlerin konuları doğrudan yayınlanır
- Yönetici/moderatör: konu sabitleme, kilitleme, silme
- **İçerik stratejisi** (`/strateji`): 5 video türü ve büyüme planı. Yalnızca yöneticiler görür, metinler `strategy.js` dosyasında
- Koyu / açık tema, mobil uyumlu

## Moderatör atama

Supabase > **SQL Editor**:

```sql
UPDATE forum.users SET role = 'mod' WHERE lower(username) = lower('kullaniciadi');
```
