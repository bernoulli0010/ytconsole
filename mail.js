'use strict';
// E-posta gönderimi (Resend). RESEND_API_KEY tanımlı değilse özellik kapalıdır.
// Testler bu ayarları değiştirir; ortam değişkeniyle değiştirilemez.
const config = {
  endpoint: 'https://api.resend.com/emails',
  minMs: 2500, // sıfırlama isteğinin en kısa yanıt süresi: süreye bakarak hesabın varlığı anlaşılmasın
};

const apiKey = () => (process.env.RESEND_API_KEY || '').trim();
const from = () => (process.env.MAIL_FROM || '').trim() || 'ytconsole <noreply@ytconsole.com>';
const enabled = () => !!apiKey();
// Bağlantılar istekteki Host başlığından üretilmez; yoksa saldırgan bağlantıyı kendi sitesine çevirebilir.
const siteUrl = () => ((process.env.SITE_URL || '').trim() || 'https://ytconsole.com').replace(/\/+$/, '');

// Geçerliyse küçük harfli adresi, değilse boş metin döner
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
function normalize(v) {
  const s = v.trim().toLowerCase();
  return s.length <= 254 && EMAIL_RE.test(s) ? s : '';
}

async function send(to, subject, text) {
  const res = await fetch(config.endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: from(), to: [to], subject, text }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  // Yanıt gövdesi alıcının adresini içerebilir; kayıtlara yazılmaz
  if (!res.ok) throw new Error(`E-posta hizmeti hatası: ${res.status}`);
}

module.exports = { config, enabled, siteUrl, normalize, send };
