'use strict';
// Ajan ofisi: forumun her parçası bir ofis çalışanı (ajan) olarak anlatılır.
// Yalnızca yöneticiler görür. Buradaki veriler sabittir; canlı sayılar server.js'ten gelir.

// Katlar (odalar): ajanlar bu odalardaki masalarda oturur.
const ROOMS = [
  { id: 'resepsiyon', name: 'Resepsiyon', note: 'Kapıdan gireni karşılar, kimlik sorar, içeri alır.', color: '#3e8ed0' },
  { id: 'moderasyon', name: 'Moderasyon Odası', note: 'Neyin yayına çıkacağına, kimin ne yapabileceğine karar verir.', color: '#e0706a' },
  { id: 'salon', name: 'Topluluk Salonu', note: 'Konuları, mesajları ve üyeleri düzenli tutar.', color: '#3ecf72' },
  { id: 'studyo', name: 'Yapım Stüdyosu', note: 'Yöneticiye özel içerik araçları. Kanal için iş üretir.', color: '#b07cf0' },
  { id: 'bodrum', name: 'Bodrum · Altyapı', note: 'Görünmeyen ama her şeyi ayakta tutan ekip.', color: '#e8b04a' },
];

// stat: server.js'teki canlı sayılardan hangisi gösterilecek
// needs: hangi ayar açık değilse ajan "kurulum bekliyor" görünür
const AGENTS = [
  // Resepsiyon
  { id: 'kerem', name: 'Kerem', title: 'Kapıcı', room: 'resepsiyon', skin: '#f1c7a1', shirt: '#3e8ed0', hair: '#2b1d14',
    job: 'Üye girişini yapar, oturum çerezini verir, çıkışta oturumu kapatır.',
    does: ['Kullanıcı adı ve şifreyi kontrol eder', 'Oturumu 30 gün açık tutar', 'Çıkışta oturumu siler'],
    talks: ['selin', 'gul', 'veli'], link: '/giris', stat: 'sessions', statLabel: 'açık oturum',
    lines: ['Hoş geldin, şifren?', 'Oturum çerezi hazır.', 'Kapı kayıtlıdır.'] },
  { id: 'selin', name: 'Selin', title: 'Kayıt Memuru', room: 'resepsiyon', skin: '#e9b48a', shirt: '#5aa0dd', hair: '#7a3b1e',
    job: 'Yeni üye kaydını açar. İlk kayıt olan kişiyi yönetici yapar.',
    does: ['Kullanıcı adını ve şifreyi denetler', 'Aynı adla ikinci kaydı engeller', 'Yeni üyeyi Kerem\'e teslim eder'],
    talks: ['kerem', 'ilknur', 'pelin'], link: '/kayit', stat: 'users', statLabel: 'üye',
    lines: ['Formu doldur lütfen.', 'Bu ad alınmış.', 'Aramıza hoş geldin!'] },
  { id: 'gokhan', name: 'Gökhan', title: 'Google Elçisi', room: 'resepsiyon', skin: '#d9a273', shirt: '#4285f4', hair: '#111',
    job: 'Google hesabıyla giriş ve kayıt yaptırır, hesabı mevcut profile bağlar.',
    does: ['Google\'a yönlendirir ve dönüşü doğrular', 'Mühürlü geçici kayıt çerezi tutar', 'Profilde Google bağlantısı kurar'],
    talks: ['kerem', 'selin'], link: '/giris/google', needs: 'google', statLabel: '',
    lines: ['Google\'dan onay geldi.', 'Hesabı bağlıyorum.', 'Anahtar bekliyorum…'] },
  { id: 'pelin', name: 'Pelin', title: 'Postacı', room: 'resepsiyon', skin: '#f3cfae', shirt: '#2fb39a', hair: '#c9862f',
    job: 'E-posta doğrulama ve şifre sıfırlama mektuplarını gönderir.',
    does: ['Tek kullanımlık bağlantı üretir', 'Süresi dolan bağlantıyı geçersiz sayar', 'Resend üzerinden posta yollar'],
    talks: ['selin', 'kerem', 'tamer'], link: '/sifremi-unuttum', needs: 'mail', statLabel: '',
    lines: ['Mektubun yolda.', 'Bağlantı 30 dk geçerli.', 'Posta anahtarı yok…'] },

  // Moderasyon
  { id: 'orhan', name: 'Orhan', title: 'Onay Müdürü', room: 'moderasyon', skin: '#e2ae85', shirt: '#9a2030', hair: '#555',
    job: 'Yeni açılan konuları inceler; onaylananı salona, reddedileni çöpe gönderir.',
    does: ['Onay kuyruğunu tutar', 'Onaylanmayan konuyu yalnızca sahibine gösterir', 'Menüde bekleyen sayısını rozetle gösterir'],
    talks: ['kubra', 'mert', 'hakan'], link: '/onay', stat: 'pending', statLabel: 'bekleyen konu', alert: true,
    lines: ['Bu konu uygun mu?', 'Onaylandı, salona.', 'Kuyrukta iş var!'] },
  { id: 'mert', name: 'Mert', title: 'Moderatör', room: 'moderasyon', skin: '#c98d62', shirt: '#7fb8ff', hair: '#1d1d1d',
    job: 'Konuları sabitler, kilitler, gerekirse siler.',
    does: ['Önemli konuyu üste sabitler', 'Tartışma bitince konuyu kilitler', 'Kural dışı içeriği kaldırır'],
    talks: ['orhan', 'kubra'], link: '/', statLabel: '',
    lines: ['Bunu sabitliyorum.', 'Konu kilitlendi.', 'Salon sakin.'] },
  { id: 'gul', name: 'Gül', title: 'Güvenlik Şefi', room: 'moderasyon', skin: '#f0c19b', shirt: '#2a2c3a', hair: '#3a2418',
    job: 'Sahte istekleri ve şifre denemesi yağmurunu durdurur, gizli sayfaları saklar.',
    does: ['Başka siteden gelen POST\'u reddeder', 'Çok sık giriş denemesini yavaşlatır', 'Yönetici sayfalarını üyelere 404 gösterir'],
    talks: ['kerem', 'selin', 'orhan'], link: null, statLabel: '',
    lines: ['Kaynak doğrulandı.', 'Çok deneme, bekle.', 'Burası yok sayılır.'] },

  // Topluluk Salonu
  { id: 'kubra', name: 'Kübra', title: 'Kütüphaneci', room: 'salon', skin: '#f2c6a0', shirt: '#3ecf72', hair: '#4b2c1a',
    job: 'Bölümleri, kategorileri, konuları ve mesajları rafında tutar.',
    does: ['Konuları kategorilere dizer', 'Mesaj düzenleme ve silmeyi işler', 'Sayfalama yapar'],
    talks: ['hakan', 'arda', 'orhan'], link: '/', stat: 'threads', statLabel: 'konu',
    lines: ['Rafa kaldırdım.', 'Bu kategoriye ait.', 'Sayfa 2\'ye geçtik.'] },
  { id: 'hakan', name: 'Hakan', title: 'Haberci', room: 'salon', skin: '#dca57a', shirt: '#28a860', hair: '#222',
    job: 'En yeni mesajları ve son konuları duyurur.',
    does: ['Yeni Mesajlar sayfasını günceller', 'Yan panele son konuları koyar'],
    talks: ['kubra', 'yasin'], link: '/yeni-mesajlar', stat: 'posts', statLabel: 'mesaj',
    lines: ['Son dakika: yeni cevap!', 'Gündem tazelendi.', 'Kimse yazmıyor mu?'] },
  { id: 'arda', name: 'Arda', title: 'Arşivci', room: 'salon', skin: '#eab78e', shirt: '#1f8a4c', hair: '#6b4a2b',
    job: 'Konu, mesaj ve üye araması yapar.',
    does: ['Başlıklarda ve mesajlarda arar', 'Üye adlarında arar', 'Onaysız konuları sonuçlardan çıkarır'],
    talks: ['kubra', 'ilknur'], link: '/ara', statLabel: '',
    lines: ['Arşivde buldum.', 'Sonuç yok, başka kelime?', 'Dizin hazır.'] },
  { id: 'yasin', name: 'Yasin', title: 'Yoklama Sorumlusu', room: 'salon', skin: '#cf9466', shirt: '#45c07e', hair: '#2a1a10',
    job: 'Kimin çevrimiçi olduğunu ve nerede gezdiğini sayar, rekoru tutar.',
    does: ['Her sayfa açılışında yoklama alır', 'Kalp atışıyla canlı sayıyı günceller', 'Yönetici sayfalarını listede gizler'],
    talks: ['hakan', 'tamer'], link: '/cevrimici', stat: 'online', statLabel: 'çevrimiçi',
    lines: ['Bir, iki, üç…', 'Yeni rekor mu?', 'Misafir geldi.'] },
  { id: 'ilknur', name: 'İlknur', title: 'İnsan Kaynakları', room: 'salon', skin: '#f5d0b0', shirt: '#2fbf8a', hair: '#8c4a20',
    job: 'Üye listesini, profilleri ve profil düzenlemeyi yönetir.',
    does: ['Üyeler sayfasını tutar', 'Profilde konu, mesaj ve beğeni sayar', 'İmza ve bilgileri günceller'],
    talks: ['selin', 'ayla', 'arda'], link: '/uyeler', stat: 'users', statLabel: 'üye',
    lines: ['Profil güncellendi.', 'Yeni üye dosyası açıldı.', 'Kadromuz büyüyor.'] },
  { id: 'ayla', name: 'Ayla', title: 'Alkışçı', room: 'salon', skin: '#e7b088', shirt: '#7ad99c', hair: '#b4415e',
    job: 'Beğenileri sayar, en çok yardım edenleri öne çıkarır.',
    does: ['Mesaj beğenisini kaydeder ya da geri alır', 'Kendini beğenmeyi saymaz', 'En yardımsever 5 üyeyi listeler'],
    talks: ['ilknur', 'hakan'], link: null, statLabel: '',
    lines: ['Alkışlar sana!', '+1 beğeni.', 'Haftanın yıldızı kim?'] },

  // Yapım Stüdyosu
  { id: 'sinan', name: 'Sinan', title: 'Strateji Uzmanı', room: 'studyo', skin: '#d9a47c', shirt: '#8f5ad8', hair: '#151515',
    job: 'Kanal için içerik stratejisi haritasını sunar.',
    does: ['Strateji başlıklarını düğümlere ayırır', 'Her düğüm için ayrıntı sayfası verir'],
    talks: ['tuna', 'melis'], link: '/strateji', statLabel: '',
    lines: ['Plan: önce niş.', 'Bu hafta 2 video.', 'Haritayı güncelledim.'] },
  { id: 'tuna', name: 'Tuna', title: 'Thumbnail Analisti', room: 'studyo', skin: '#f0c4a0', shirt: '#b07cf0', hair: '#3d2a1c',
    job: 'Kapak görsellerini inceler, güçlü ve zayıf yanlarını söyler.',
    does: ['YouTube\'dan video ve kapak getirir', 'Claude için hazır komut yazar', 'Cevabı okunur rapora çevirir'],
    talks: ['sinan', 'deniz', 'melis'], link: '/thumbnail-analiz', needs: 'youtube', statLabel: '',
    lines: ['Yazı çok küçük.', 'Kontrast güzel.', 'Yüz ifadesi iyi.'] },
  { id: 'deniz', name: 'Deniz', title: 'Stil Dedektifi', room: 'studyo', skin: '#c88b60', shirt: '#9a6be0', hair: '#0f0f0f',
    job: 'Bir videonun kurgu ritmini ve renklerini çıkarıp Claude Code skill\'ine çevirir.',
    does: ['Storyboard karelerini toplar', 'Sahne geçişlerini ve renkleri ölçer', 'Skill dosyası üretir'],
    talks: ['tuna', 'defne'], link: '/video-stil', statLabel: '',
    lines: ['Kesim her 2,4 sn.', 'Palet: sıcak tonlar.', 'Skill hazır.'] },
  { id: 'melis', name: 'Melis', title: 'Metin Yazarı', room: 'studyo', skin: '#f4cba8', shirt: '#c18cf5', hair: '#5a2e14',
    job: 'Topluluk sekmesi için gönderi yazar: anket, soru, duyuru.',
    does: ['Videodan ya da kanaldan bilgi çeker', 'Ton, amaç ve dil seçtirir', 'Claude ile kopyala-yapıştır akışı kurar'],
    talks: ['sinan', 'tuna'], link: '/gonderi-olustur', needs: 'youtube', statLabel: '',
    lines: ['Anket mi yapsak?', 'Başlık hazır.', 'Emoji az olsun.'] },
  { id: 'defne', name: 'Defne', title: 'Tercüman', room: 'studyo', skin: '#e3ab80', shirt: '#7d4fc4', hair: '#2e1b0f',
    job: 'Videoyu canlı olarak Türkçeye çevirip seslendirir, tamamen tarayıcıda.',
    does: ['Konuşmayı yazıya döker', 'Yerel modelle İngilizceden Türkçeye çevirir', 'Çeviriyi seslendirir'],
    talks: ['deniz'], link: '/dublaj', statLabel: '',
    lines: ['Dinliyorum…', 'Çeviri: tamam.', 'Seslendiriyorum.'] },

  // Bodrum
  { id: 'veli', name: 'Veli', title: 'Veritabanı Bekçisi', room: 'bodrum', skin: '#d4996b', shirt: '#c99a3c', hair: '#444',
    job: 'Tüm kayıtları Postgres\'te saklar; yerelde PGlite ile çalışır.',
    does: ['Tabloları kurar ve günceller', 'Her sorguyu güvenle çalıştırır', 'Ayarları meta tablosunda tutar'],
    talks: ['kerem', 'kubra', 'tamer'], link: null, statLabel: '',
    lines: ['Kayıt yazıldı.', 'Tablolar sağlam.', 'Yedek kimde?'] },
  { id: 'tamer', name: 'Tamer', title: 'Temizlik Görevlisi', room: 'bodrum', skin: '#c58a5e', shirt: '#e0b050', hair: '#1a1a1a',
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

// Ajanın durumu: kurulum bekliyor, alarm (iş birikmiş) ya da çalışıyor
function status(agent, flags, stats) {
  if (agent.needs && !flags[agent.needs]) return { key: 'setup', label: 'Kurulum bekliyor' };
  if (agent.alert && stats[agent.stat] > 0) return { key: 'busy', label: 'İş birikti' };
  return { key: 'ok', label: 'Çalışıyor' };
}

function roster(flags, stats) {
  return ROOMS.map((r) => ({
    ...r,
    agents: AGENTS.filter((a) => a.room === r.id).map((a) => ({
      ...a,
      status: status(a, flags, stats),
      value: a.stat ? stats[a.stat] : null,
    })),
  }));
}

module.exports = { ROOMS, AGENTS, FLOW, roster, status };
