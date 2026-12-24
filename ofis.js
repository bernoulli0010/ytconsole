'use strict';
// Ajan ofisi: forumun her parçası bir ofis çalışanı (ajan) olarak anlatılır.
// Yalnızca yöneticiler görür. Buradaki veriler sabittir; canlı sayılar server.js'ten gelir.

// Katlar (odalar): ajanlar bu odalardaki masalarda oturur.
const ROOMS = [
  { id: 'resepsiyon', name: 'Resepsiyon', note: 'Kapıdan gireni karşılar, kimlik sorar, içeri alır.', color: '#3e8ed0' },
  { id: 'moderasyon', name: 'Moderasyon Odası', note: 'Neyin yayına çıkacağına, kimin ne yapabileceğine karar verir.', color: '#e0706a' },
  { id: 'salon', name: 'Topluluk Salonu', note: 'Konuları, mesajları ve üyeleri düzenli tutar.', color: '#3ecf72' },
  { id: 'studyo', name: 'Yapım Stüdyosu', note: 'Yöneticiye özel içerik araçları. Kanal için iş üretir.', color: '#b07cf0' },
  { id: 'uretim', name: 'Video Üretimi', note: 'Başlık seçiminden yayına kadar kartların aşamalarını ve videoHatti isteklerini izler.', color: '#16adab' },
  { id: 'oryantasyon', name: 'Oryantasyon · Yeni Gelenler', note: 'Foruma yeni eklenen özellikler buraya kendiliğinden işe alınır. ofis.js dosyasında kalıcı masası verilince odasına geçer.', color: '#2fb3c9' },
  { id: 'bodrum', name: 'Bodrum · Altyapı', note: 'Görünmeyen ama her şeyi ayakta tutan ekip.', color: '#e8b04a' },
];

// stat: server.js'teki canlı sayılardan hangisi gösterilecek
// needs: hangi ayar açık değilse ajan "kurulum bekliyor" görünür
const AGENTS = [
  // Resepsiyon
  { id: 'kerem', name: 'Kerem', title: 'Kapıcı', room: 'resepsiyon', routes: ['/giris', '/cikis'], skin: '#f1c7a1', shirt: '#3e8ed0', hair: '#2b1d14',
    job: 'Üye girişini yapar, oturum çerezini verir, çıkışta oturumu kapatır.',
    does: ['Kullanıcı adı ve şifreyi kontrol eder', 'Oturumu 30 gün açık tutar', 'Çıkışta oturumu siler'],
    talks: ['selin', 'gul', 'veli'], link: '/giris', stat: 'sessions', statLabel: 'açık oturum',
    lines: ['Hoş geldin, şifren?', 'Oturum çerezi hazır.', 'Kapı kayıtlıdır.'] },
  { id: 'selin', name: 'Selin', title: 'Kayıt Memuru', room: 'resepsiyon', routes: ['/kayit'], skin: '#e9b48a', shirt: '#5aa0dd', hair: '#7a3b1e',
    job: 'Yeni üye kaydını açar. İlk kayıt olan kişiyi yönetici yapar.',
    does: ['Kullanıcı adını ve şifreyi denetler', 'Aynı adla ikinci kaydı engeller', 'Yeni üyeyi Kerem\'e teslim eder'],
    talks: ['kerem', 'ilknur', 'pelin'], link: '/kayit', stat: 'users', statLabel: 'üye',
    lines: ['Formu doldur lütfen.', 'Bu ad alınmış.', 'Aramıza hoş geldin!'] },
  { id: 'gokhan', name: 'Gökhan', title: 'Google Elçisi', room: 'resepsiyon', routes: ['/giris/google', '/kayit/google', '/profil/google'], skin: '#d9a273', shirt: '#4285f4', hair: '#111',
    job: 'Google hesabıyla giriş ve kayıt yaptırır, hesabı mevcut profile bağlar.',
    does: ['Google\'a yönlendirir ve dönüşü doğrular', 'Mühürlü geçici kayıt çerezi tutar', 'Profilde Google bağlantısı kurar'],
    talks: ['kerem', 'selin'], link: '/giris/google', needs: 'google', statLabel: '',
    lines: ['Google\'dan onay geldi.', 'Hesabı bağlıyorum.', 'Anahtar bekliyorum…'] },
  { id: 'pelin', name: 'Pelin', title: 'Postacı', room: 'resepsiyon', routes: ['/sifremi-unuttum', '/sifre-sifirla', '/eposta-dogrula', '/profil/eposta'], skin: '#f3cfae', shirt: '#2fb39a', hair: '#c9862f',
    job: 'E-posta doğrulama ve şifre sıfırlama mektuplarını gönderir.',
    does: ['Tek kullanımlık bağlantı üretir', 'Süresi dolan bağlantıyı geçersiz sayar', 'Resend üzerinden posta yollar'],
    talks: ['selin', 'kerem', 'tamer'], link: '/sifremi-unuttum', needs: 'mail', statLabel: '',
    lines: ['Mektubun yolda.', 'Bağlantı 30 dk geçerli.', 'Posta anahtarı yok…'] },

  // Moderasyon
  { id: 'orhan', name: 'Orhan', title: 'Onay Müdürü', room: 'moderasyon', routes: ['/onay', '/konu/:id/onayla', '/konu/:id/reddet'], skin: '#e2ae85', shirt: '#9a2030', hair: '#555',
    job: 'Yeni açılan konuları inceler; onaylananı salona, reddedileni çöpe gönderir.',
    does: ['Onay kuyruğunu tutar', 'Onaylanmayan konuyu yalnızca sahibine gösterir', 'Menüde bekleyen sayısını rozetle gösterir'],
    talks: ['kubra', 'mert', 'hakan'], link: '/onay', stat: 'pending', statLabel: 'bekleyen konu', alert: true,
    lines: ['Bu konu uygun mu?', 'Onaylandı, salona.', 'Kuyrukta iş var!'] },
  { id: 'mert', name: 'Mert', title: 'Moderatör', room: 'moderasyon', routes: ['/konu/:id/sabitle', '/konu/:id/kilitle', '/konu/:id/sil'], skin: '#c98d62', shirt: '#7fb8ff', hair: '#1d1d1d',
    job: 'Konuları sabitler, kilitler, gerekirse siler.',
    does: ['Önemli konuyu üste sabitler', 'Tartışma bitince konuyu kilitler', 'Kural dışı içeriği kaldırır'],
    talks: ['orhan', 'kubra'], link: '/', statLabel: '',
    lines: ['Bunu sabitliyorum.', 'Konu kilitlendi.', 'Salon sakin.'] },
  { id: 'gul', name: 'Gül', title: 'Güvenlik Şefi', room: 'moderasyon', routes: [], skin: '#f0c19b', shirt: '#2a2c3a', hair: '#3a2418',
    job: 'Sahte istekleri ve şifre denemesi yağmurunu durdurur, gizli sayfaları saklar.',
    does: ['Başka siteden gelen POST\'u reddeder', 'Çok sık giriş denemesini yavaşlatır', 'Yönetici sayfalarını üyelere 404 gösterir'],
    talks: ['kerem', 'selin', 'orhan'], link: null, statLabel: '',
    lines: ['Kaynak doğrulandı.', 'Çok deneme, bekle.', 'Burası yok sayılır.'] },

  { id: 'oya', name: 'Oya', title: 'Ofis Müdürü', room: 'moderasyon', routes: ['/ofis', '/api/ofis'], skin: '#efc29c', shirt: '#c0344a', hair: '#24160e',
    job: 'Bu ofisi yönetir: kadroyu tutar, sayıları canlı günceller, foruma eklenen yeni özellikleri yeni çalışan olarak işe alır.',
    does: ['Sunucunun adres listesini tarar', 'Sahipsiz her yeni özelliğe bir çalışan atar', 'Panoyu birkaç saniyede bir tazeler'],
    talks: ['orhan', 'veli', 'gul'], link: '/ofis', stat: 'agents', statLabel: 'çalışan',
    lines: ['Kadro tam.', 'Yeni biri geldi mi?', 'Pano güncel.'] },

  // Topluluk Salonu
  { id: 'kubra', name: 'Kübra', title: 'Kütüphaneci', room: 'salon', routes: ['/', '/kategori', '/konu', '/mesaj', '/yeni-konu'], skin: '#f2c6a0', shirt: '#3ecf72', hair: '#4b2c1a',
    job: 'Bölümleri, kategorileri, konuları ve mesajları rafında tutar.',
    does: ['Konuları kategorilere dizer', 'Mesaj düzenleme ve silmeyi işler', 'Sayfalama yapar'],
    talks: ['hakan', 'arda', 'orhan'], link: '/', stat: 'threads', statLabel: 'konu',
    lines: ['Rafa kaldırdım.', 'Bu kategoriye ait.', 'Sayfa 2\'ye geçtik.'] },
  { id: 'hakan', name: 'Hakan', title: 'Haberci', room: 'salon', routes: ['/yeni-mesajlar'], skin: '#dca57a', shirt: '#28a860', hair: '#222',
    job: 'En yeni mesajları ve son konuları duyurur.',
    does: ['Yeni Mesajlar sayfasını günceller', 'Yan panele son konuları koyar'],
    talks: ['kubra', 'yasin'], link: '/yeni-mesajlar', stat: 'posts', statLabel: 'mesaj',
    lines: ['Son dakika: yeni cevap!', 'Gündem tazelendi.', 'Kimse yazmıyor mu?'] },
  { id: 'arda', name: 'Arda', title: 'Arşivci', room: 'salon', routes: ['/ara'], skin: '#eab78e', shirt: '#1f8a4c', hair: '#6b4a2b',
    job: 'Konu, mesaj ve üye araması yapar.',
    does: ['Başlıklarda ve mesajlarda arar', 'Üye adlarında arar', 'Onaysız konuları sonuçlardan çıkarır'],
    talks: ['kubra', 'ilknur'], link: '/ara', statLabel: '',
    lines: ['Arşivde buldum.', 'Sonuç yok, başka kelime?', 'Dizin hazır.'] },
  { id: 'yasin', name: 'Yasin', title: 'Yoklama Sorumlusu', room: 'salon', routes: ['/cevrimici', '/api/heartbeat'], skin: '#cf9466', shirt: '#45c07e', hair: '#2a1a10',
    job: 'Kimin çevrimiçi olduğunu ve nerede gezdiğini sayar, rekoru tutar.',
    does: ['Her sayfa açılışında yoklama alır', 'Kalp atışıyla canlı sayıyı günceller', 'Yönetici sayfalarını listede gizler'],
    talks: ['hakan', 'tamer'], link: '/cevrimici', stat: 'online', statLabel: 'çevrimiçi',
    lines: ['Bir, iki, üç…', 'Yeni rekor mu?', 'Misafir geldi.'] },
  { id: 'ilknur', name: 'İlknur', title: 'İnsan Kaynakları', room: 'salon', routes: ['/uyeler', '/uye', '/profil/duzenle'], skin: '#f5d0b0', shirt: '#2fbf8a', hair: '#8c4a20',
    job: 'Üye listesini, profilleri ve profil düzenlemeyi yönetir.',
    does: ['Üyeler sayfasını tutar', 'Profilde konu, mesaj ve beğeni sayar', 'İmza ve bilgileri günceller'],
    talks: ['selin', 'ayla', 'arda'], link: '/uyeler', stat: 'users', statLabel: 'üye',
    lines: ['Profil güncellendi.', 'Yeni üye dosyası açıldı.', 'Kadromuz büyüyor.'] },
  { id: 'ayla', name: 'Ayla', title: 'Alkışçı', room: 'salon', routes: ['/api/mesaj'], skin: '#e7b088', shirt: '#7ad99c', hair: '#b4415e',
    job: 'Beğenileri sayar, en çok yardım edenleri öne çıkarır.',
    does: ['Mesaj beğenisini kaydeder ya da geri alır', 'Kendini beğenmeyi saymaz', 'En yardımsever 5 üyeyi listeler'],
    talks: ['ilknur', 'hakan'], link: null, statLabel: '',
    lines: ['Alkışlar sana!', '+1 beğeni.', 'Haftanın yıldızı kim?'] },

  // Yapım Stüdyosu
  { id: 'sinan', name: 'Sinan', title: 'Strateji Uzmanı', room: 'studyo', routes: ['/strateji', '/egitim'], skin: '#d9a47c', shirt: '#8f5ad8', hair: '#151515',
    job: 'Kanal için içerik stratejisi haritasını ve YouTube eğitimlerini sunar.',
    does: ['Strateji başlıklarını düğümlere ayırır', 'Her düğüm için ayrıntı sayfası verir'],
    talks: ['tuna', 'melis'], link: '/strateji', statLabel: '',
    lines: ['Plan: önce niş.', 'Bu hafta 2 video.', 'Haritayı güncelledim.'] },
  { id: 'tuna', name: 'Tuna', title: 'Thumbnail Analisti', room: 'studyo', routes: ['/thumbnail-analiz', '/api/thumbnail', '/api/kanal/kart/:tid/kapak', '/api/kanal/kart/:tid/kapak-sil', '/api/kanal/kart/:tid/kapak-ana'], skin: '#f0c4a0', shirt: '#b07cf0', hair: '#3d2a1c',
    job: 'Kapak görsellerini inceler, güçlü ve zayıf yanlarını söyler.',
    does: ['YouTube\'dan video ve kapak getirir', 'Claude için hazır komut yazar', 'Cevabı okunur rapora çevirir'],
    talks: ['sinan', 'deniz', 'melis'], link: '/thumbnail-analiz', needs: 'youtube', stat: 'thumbnail', statLabel: 'kapak kartı',
    lines: ['Yazı çok küçük.', 'Kontrast güzel.', 'Yüz ifadesi iyi.'] },
  { id: 'deniz', name: 'Deniz', title: 'Stil Dedektifi', room: 'studyo', routes: ['/video-stil', '/api/stil'], skin: '#c88b60', shirt: '#9a6be0', hair: '#0f0f0f',
    job: 'Bir videonun kurgu ritmini ve renklerini çıkarıp Claude Code skill\'ine çevirir.',
    does: ['Storyboard karelerini toplar', 'Sahne geçişlerini ve renkleri ölçer', 'Skill dosyası üretir'],
    talks: ['tuna', 'defne'], link: '/video-stil', statLabel: '',
    lines: ['Kesim her 2,4 sn.', 'Palet: sıcak tonlar.', 'Skill hazır.'] },
  { id: 'melis', name: 'Melis', title: 'Metin Yazarı', room: 'studyo', routes: ['/gonderi-olustur', '/api/gonderi'], skin: '#f4cba8', shirt: '#c18cf5', hair: '#5a2e14',
    job: 'Topluluk sekmesi için gönderi yazar: anket, soru, duyuru.',
    does: ['Videodan ya da kanaldan bilgi çeker', 'Ton, amaç ve dil seçtirir', 'Claude ile kopyala-yapıştır akışı kurar'],
    talks: ['sinan', 'tuna'], link: '/gonderi-olustur', needs: 'youtube', statLabel: '',
    lines: ['Anket mi yapsak?', 'Başlık hazır.', 'Emoji az olsun.'] },
  { id: 'defne', name: 'Defne', title: 'Tercüman', room: 'studyo', routes: ['/dublaj'], skin: '#e3ab80', shirt: '#7d4fc4', hair: '#2e1b0f',
    job: 'Videoyu canlı olarak Türkçeye çevirip seslendirir, tamamen tarayıcıda.',
    does: ['Konuşmayı yazıya döker', 'Yerel modelle İngilizceden Türkçeye çevirir', 'Çeviriyi seslendirir'],
    talks: ['deniz'], link: '/dublaj', statLabel: '',
    lines: ['Dinliyorum…', 'Çeviri: tamam.', 'Seslendiriyorum.'] },
  { id: 'sevda', name: 'Sevda', title: 'Seslendirme Sanatçısı', room: 'studyo', routes: ['/ses-studyo', '/api/ses'], skin: '#eebd94', shirt: '#a66be8', hair: '#3b2214',
    job: 'Fish Audio ile metni seslendirir, ses klonlar ve tariften yeni ses tasarlar.',
    does: ['Uzun metni parçalara bölüp seslendirir', 'İzinli kayıttan ses klonlar', 'Yazılı tariften aday sesler üretir'],
    talks: ['melis', 'defne'], link: '/ses-studyo', needs: 'fish', stat: 'voice', statLabel: 'ses kartı',
    lines: ['Mikrofon hazır.', 'Bir tekrar alalım.', 'Ses kaydedildi.'] },

  { id: 'kaya', name: 'Kaya', title: 'Kanal Yöneticisi', room: 'studyo', routes: ['/kanallar', '/channels', '/api/kanal'], skin: '#dba67c', shirt: '#6d4bd1', hair: '#1c140e',
    job: 'Kanalları ve her kanalın iş panosunu yönetir: bir video fikrini senaryodan yayına kadar sütun sütun yürütür.',
    does: ['Kanal düğümlerini ve panoları tutar', 'Senaryo ve SEO için Claude komutu hazırlar', 'Sesi Sevda\'ya, kapağı Tuna\'ya yönlendirir', 'Yayın tarihini takvimde tutar'],
    talks: ['melis', 'sevda', 'tuna', 'sinan'], link: '/kanallar', stat: 'ytTasks', statLabel: 'açık kart',
    lines: ['Senaryo hazır, sese geçelim.', 'Kapak eksik!', 'Cuma 18:00\'e zamanladım.'] },

  { id: 'cem', name: 'Cem', title: 'Bağlantı Görevlisi', room: 'resepsiyon', routes: ['/ayarlar', '/mcp'], skin: '#e0aa80', shirt: '#d97757', hair: '#2d1c12',
    job: 'Üyelerin Claude.ai bağlayıcısını kurar: kişisel anahtar verir, gelen MCP isteklerini forum ve kanal araçlarına yönlendirir.',
    does: ['Kişisel MCP anahtarı üretir, yalnızca özetini saklar', 'Claude\'un forumda arama ve okuma isteklerini karşılar', 'Yöneticinin Claude\'uyla Kanallarım kartlarını günceller', 'İptal edilen anahtarı kapıda çevirir'],
    talks: ['gul', 'kubra', 'kaya'], link: '/ayarlar', statLabel: '',
    lines: ['Anahtarın hazır, kopyala!', 'Claude bağlandı.', 'Bu anahtar iptal edilmiş.'] },

  { id: 'ece', name: 'Ece', title: 'Kanal Araştırmacısı', room: 'studyo', routes: ['/api/kanal/ara', '/api/kanal/benzer', '/api/kanal/:id/benzer', '/api/kanal/:id/bilgi'], skin: '#e9b48a', hair: '#532e26', shirt: '#5876cd',
    job: 'Benzer kanalları bulur ve kanal istatistiklerini günceller.',
    does: ['Kanal adına göre arar', 'Benzer kanalları listeler', 'Abone ve izlenme verilerini getirir'],
    talks: ['kaya', 'sinan', 'ada'], link: '/kanallar?sekme=benzer', stat: 'channels', statLabel: 'kayıtlı kanal' },
  { id: 'ada', name: 'Ada', title: 'Trend ve Başlık Editörü', room: 'uretim', routes: ['/kanallar/trendler', '/api/kanal/:id/basliklar', '/api/kanal/:id/baslik-istem'], skin: '#cf9466', hair: '#2e1b0f', shirt: '#119d98',
    job: 'Trend formatlardan başlık fikirleri çıkarır.',
    does: ['Trend örneklerini listeler', 'Başlık üretme komutu hazırlar', 'Seçilen fikirleri panoya ekler'],
    talks: ['ece', 'sinan', 'can'], link: '/kanallar/trendler', stat: 'ideas', statLabel: 'başlık' },
  { id: 'can', name: 'Can', title: 'Senaryo Editörü', room: 'uretim', routes: ['/api/kanal/ceviri'], skin: '#f1c7a1', hair: '#342318', shirt: '#3180bb',
    job: 'Senaryo aşamasındaki kartları ve metin çevirilerini takip eder.',
    does: ['Senaryo komutunu hazırlar', 'Metni hedef dile çevirme adımını yönetir', 'Seslendirmeye geçecek metni kartta tutar'],
    talks: ['ada', 'sevda', 'kaya'], link: '/kanallar', stat: 'script', statLabel: 'senaryo kartı' },
  { id: 'nil', name: 'Nil', title: 'SEO Editörü', room: 'uretim', routes: [], skin: '#dca57a', hair: '#171820', shirt: '#078997',
    job: 'YouTube yayın paketini kart üzerinde düzenler.',
    does: ['SEO komutunu hazırlar', 'Başlık, açıklama ve etiketleri karta işler'],
    talks: ['kaya', 'tuna', 'elif'], link: '/kanallar', stat: 'seo', statLabel: 'SEO kartı' },
  { id: 'eren', name: 'Eren', title: 'Kurgu Sorumlusu', room: 'uretim', routes: ['/hat/ses', '/api/kanal/kart/:tid/ses-parca', '/icecek-simulasyonu'], skin: '#c98d62', hair: '#24160e', shirt: '#296f76',
    job: 'Ses aktarımını ve kurgu aşamasındaki kartları takip eder.',
    does: ['Ses parçalarını karta kaydeder', 'Sesi videoHatti için sunar', 'Taslak ve final adımlarını takip eder'],
    talks: ['sevda', 'baris', 'elif'], link: '/kanallar', stat: 'editing', statLabel: 'kurgu kartı' },
  { id: 'baris', name: 'Barış', title: 'Üretim Hattı Sorumlusu', room: 'uretim', routes: ['/api/kanal/kart/:tid/hat', '/api/kanal/kart/:tid/hat-cevap', '/api/kanal/kart/:tid/hat-iptal'], skin: '#e2ae85', hair: '#343041', shirt: '#4371aa',
    job: 'videoHatti isteklerini, hataları ve yanıt bekleyen soruları izler.',
    does: ['Karttan iş isteği alır', 'Soruları ve cevapları iletir', 'İptal isteklerini işler'],
    talks: ['cem', 'eren', 'elif'], link: '/kanallar', stat: 'pipeline', statLabel: 'açık hat işi' },
  { id: 'elif', name: 'Elif', title: 'Yayın Planlayıcısı', room: 'uretim', routes: [], skin: '#f3cfae', hair: '#823b22', shirt: '#097879',
    job: 'Yayın takvimini ve kademeli yayın sürecini takip eder.',
    does: ['Yayın saatini kartta tutar', 'Gizli, liste dışı ve herkese açık aşamalarını izler'],
    talks: ['baris', 'nil', 'kaya'], link: '/kanallar', stat: 'published', statLabel: 'yayında kart' },

  // Bodrum
  { id: 'veli', name: 'Veli', title: 'Veritabanı Bekçisi', room: 'bodrum', routes: ['/healthz'], skin: '#d4996b', shirt: '#c99a3c', hair: '#444',
    job: 'Tüm kayıtları Postgres\'te saklar; yerelde PGlite ile çalışır.',
    does: ['Tabloları kurar ve günceller', 'Her sorguyu güvenle çalıştırır', 'Ayarları meta tablosunda tutar'],
    talks: ['kerem', 'kubra', 'tamer'], link: null, statLabel: '',
    lines: ['Kayıt yazıldı.', 'Tablolar sağlam.', 'Yedek kimde?'] },
  { id: 'tamer', name: 'Tamer', title: 'Temizlik Görevlisi', room: 'bodrum', routes: [], skin: '#c58a5e', shirt: '#e0b050', hair: '#1a1a1a',
    job: 'Süresi geçmiş oturumları, eski yoklamaları ve bayat bağlantıları siler.',
    does: ['Dakikada bir temizlik turu atar', 'Eski çevrimiçi kayıtlarını atar', 'Kullanılmış e-posta bağlantılarını temizler'],
    talks: ['veli', 'yasin', 'pelin'], link: null, statLabel: '',
    lines: ['Paspas geçtim.', 'Eski oturumlar gitti.', 'Her yer pırıl pırıl.'] },
];

// Bir mesajın ofisteki yolculuğu
const FLOW = [
  { agent: 'kerem', text: 'Üyeyi içeri alır' },
  { agent: 'gul', text: 'İsteğin kaynağını kontrol eder' },
  { agent: 'kubra', text: 'Konuyu doğru kategoriye koyar' },
  { agent: 'orhan', text: 'Konuyu onaylar' },
  { agent: 'hakan', text: 'Yeni Mesajlar\'da duyurur' },
  { agent: 'veli', text: 'Kalıcı olarak saklar' },
];

// Bir videonun Kanallarım panosundaki yolculuğu
const VIDEO_FLOW = [
  { agent: 'ada', text: 'Başlığı seçer' },
  { agent: 'can', text: 'Senaryoyu düzenler' },
  { agent: 'sevda', text: 'Metni seslendirir' },
  { agent: 'tuna', text: 'Kapağı inceler' },
  { agent: 'nil', text: 'SEO paketini hazırlar' },
  { agent: 'eren', text: 'Kurguyu takip eder' },
  { agent: 'elif', text: 'Yayını planlar' },
];

// ---------- Otomatik işe alım ----------
// Sunucudaki adresler taranır; hiçbir çalışanın sahiplenmediği her yeni özellik
// (ilk adres parçasına göre gruplanır) oryantasyon odasına yeni çalışan olarak gelir.
const NAME_POOL = ['Burak', 'Ece', 'Cem', 'Nil', 'Oğuz', 'Zeynep', 'Emre', 'Seda', 'Kaan', 'Irmak', 'Tolga', 'Buse',
  'Umut', 'Elif', 'Barış', 'Derya', 'Onur', 'Aslı', 'Volkan', 'Ceren', 'Serkan', 'Gizem', 'Levent', 'Pınar'];
const SKINS = ['#f1c7a1', '#e9b48a', '#d9a273', '#c98d62', '#f3cfae', '#e2ae85'];
const HAIRS = ['#2b1d14', '#111', '#7a3b1e', '#555', '#c9862f', '#3a2418'];
const GUARDS = new Set(['requireAdmin', 'adminApi', 'thumbApi']);

const hash = (str) => { let x = 2166136261; for (const c of str) x = Math.imul(x ^ c.codePointAt(0), 16777619); return x >>> 0; };
const owns = (prefix, path) => path === prefix || (prefix !== '/' && path.startsWith(prefix + '/'));

// Sunucunun adres listesi: [{ path, method, admin }]
function routesOf(app) {
  const stack = (app && app.router && app.router.stack) || [];
  const out = [];
  for (const l of stack) {
    if (!l.route) continue;
    const paths = Array.isArray(l.route.path) ? l.route.path : [l.route.path];
    const admin = l.route.stack.some((h) => GUARDS.has(h.name));
    for (const path of paths) {
      if (typeof path !== 'string') continue;
      for (const method of Object.keys(l.route.methods)) out.push({ path, method: method.toUpperCase(), admin });
    }
  }
  return out;
}

// Adresin sahibi: en uzun eşleşen öneki olan çalışan
function ownerOf(path, agents) {
  let best = null; let len = -1;
  for (const a of agents) for (const p of a.routes || []) if (owns(p, path) && p.length > len) { best = a; len = p.length; }
  return best;
}

const groupKey = (path) => {
  const seg = path.split('/').filter(Boolean);
  return (seg[0] === 'api' ? seg[1] : seg[0]) || 'ana';
};
const humanize = (key) => key.split(/[-_]/).filter(Boolean).map((w) => w[0].toLocaleUpperCase('tr-TR') + w.slice(1)).join(' ');

function discover(app, agents = AGENTS) {
  const groups = new Map();
  for (const r of routesOf(app)) {
    if (ownerOf(r.path, agents)) continue;
    const key = groupKey(r.path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const used = new Set(agents.map((a) => a.name));
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rs]) => {
    const hx = hash(key);
    let name = NAME_POOL[hx % NAME_POOL.length];
    for (let k = 1; used.has(name) && k <= NAME_POOL.length; k++) name = NAME_POOL[(hx + k) % NAME_POOL.length];
    if (used.has(name)) name = `${name} ${used.size}`;
    used.add(name);
    const page = rs.find((r) => r.method === 'GET' && !r.path.startsWith('/api/') && !r.path.includes(':'));
    const label = humanize(key);
    const admin = rs.some((r) => r.admin);
    return {
      id: 'yeni-' + key.replace(/[^a-z0-9-]/gi, '').toLowerCase(), auto: true, name, title: `${label} Sorumlusu`, room: 'oryantasyon',
      routes: [], skin: SKINS[hx % SKINS.length], hair: HAIRS[(hx >>> 3) % HAIRS.length], shirt: `hsl(${hx % 360} 55% 52%)`,
      job: `Foruma yeni eklenen "${label}" özelliğinden sorumlu. Kendiliğinden işe alındı${admin ? '; yalnızca yöneticilere açık' : ''}.`,
      does: rs.slice(0, 6).map((r) => `${r.method} ${r.path}`),
      talks: ['oya'], link: page ? page.path : null, statLabel: '',
      lines: ['İlk günüm!', 'Masamı arıyorum.', `${label} bende.`],
    };
  });
}

// Ajanın durumu: kurulum bekliyor, alarm (iş birikmiş) ya da çalışıyor
function status(agent, flags, stats) {
  if (agent.needs && !flags[agent.needs]) return { key: 'setup', label: 'Kurulum bekliyor' };
  if (agent.id === 'baris') {
    const issues = [stats.errors && stats.errors + ' hata', stats.questions && stats.questions + ' soru'].filter(Boolean);
    if (issues.length) return { key: 'busy', label: issues.join(' · ') };
    if (stats.pipeline) return { key: 'ok', label: 'İstek var' };
  }
  if (agent.alert && stats[agent.stat] > 0) return { key: 'busy', label: 'Onay bekliyor' };
  if (agent.auto) return { key: 'new', label: 'Yeni işe alındı' };
  return { key: 'ok', label: agent.needs ? 'Yapılandırıldı' : 'Görev atandı' };
}

// Tüm kadro: sabit çalışanlar + otomatik işe alınanlar
const staff = (app) => [...AGENTS, ...discover(app)];

function roster(app, flags, stats) {
  const all = staff(app);
  const s = { ...stats, agents: all.length };
  return ROOMS.map((r) => ({
    ...r,
    agents: all.filter((a) => a.room === r.id).map((a) => ({ ...a, status: status(a, flags, s), value: a.stat ? s[a.stat] : null })),
  })).filter((r) => r.agents.length || r.id !== 'oryantasyon');
}

// Canlı pano için hafif özet; rev değişirse sayfa kadroyu yeniden yükler
function snapshot(app, flags, stats) {
  const rooms = roster(app, flags, stats);
  const agents = rooms.flatMap((r) => r.agents.map((a) => ({ id: a.id, status: a.status, value: a.value })));
  return { rev: hash(agents.map((a) => a.id).join(',')).toString(36), stats: { ...stats, agents: agents.length }, agents };
}

module.exports = { ROOMS, AGENTS, FLOW, VIDEO_FLOW, roster, status, discover, routesOf, ownerOf, staff, snapshot };
