// Bir işin ayarları ve tamamlanan MP3'leri açık sekmede tutulur.
const encoder = new TextEncoder();
const bytes = (s) => encoder.encode(s).length;

// Parçalara bölünürken açık kalan <etiket> parçanın sonunda kapatılır, sonrakinde yeniden açılır.
const SCOPED = /<(\/?)(whisper|emphasis|soft|fast|slow|stress|forceful)>/g;
function balance(parts) {
  let carry = [];
  return parts.map((part) => {
    const open = [...carry];
    const fixed = open.map((t) => `<${t}>`).join('') + part;
    for (const m of part.matchAll(SCOPED)) {
      if (m[1]) { const i = open.lastIndexOf(m[2]); if (i !== -1) open.splice(i, 1); } else open.push(m[2]);
    }
    carry = open;
    return fixed + [...open].reverse().map((t) => `</${t}>`).join('');
  });
}

// Uzun metni cümle sınırlarından, her biri bayt sınırını aşmayan parçalara böler.
function split(t, limit) {
  const sentences = t.replace(/\r/g, '').match(/[^.!?…\n]+[.!?…]*["'”’)]*\s*|\n+/g) || [t];
  const parts = [];
  let cur = '';
  const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if (bytes(cur + s) <= limit) { cur += s; continue; }
    push();
    if (bytes(s) <= limit) { cur = s; continue; }
    for (const w of s.split(/(\s+)/)) {          // tek cümle çok uzunsa kelimelerden böl
      if (bytes(cur + w) > limit) push();
      cur += w;
    }
  }
  push();
  return balance(parts);
}

export class SpeechJob {
  constructor(text, options, maxBytes) {
    this.text = text;
    this.options = { ...options };
    this.parts = split(text, Math.min(600, maxBytes - 100));
    this.blobs = [];
  }

  matches(text, options) {
    return this.text === text && Object.keys(this.options).every(k => this.options[k] === options[k]);
  }

  get done() { return this.blobs.length === this.parts.length; }
  audio() { return new Blob(this.blobs, { type: 'audio/mpeg' }); }

  async run(progress, request = fetch, wait = () => new Promise(resolve => setTimeout(resolve, 3000))) {
    this.pause = false;
    while (!this.done && !this.pause) {
      const index = this.blobs.length;
      const body = JSON.stringify({ ...this.options, text: this.parts[index] });
      for (let attempt = 0; attempt < 2; attempt++) {
        progress(index + 1, this.parts.length, attempt);
        try {
          const res = await request('/api/ses/seslendir', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            const msg = res.status === 404 ? 'Oturum kapanmış olabilir.' : `Sunucu hatası (${res.status}).`;
            const err = new Error(data?.error || msg);
            err.retryable = data?.retryable ?? [502, 504].includes(res.status);
            throw err;
          }
          const audio = await res.blob();
          if (!audio.size || !audio.type.startsWith('audio/')) throw new Error('Geçerli bir ses dosyası alınamadı.');
          this.blobs.push(audio);
          break;
        } catch (err) {
          const network = err instanceof TypeError;
          // Ücretli istek tamamlanmış olabilir. Kullanıcının onayı olmadan tekrar ücretlendirme.
          if (attempt || this.options.model !== 's3-pro-free' || (!err.retryable && !network)) {
            if (network) throw new Error('Bağlantı kesildi. İnternet bağlantını kontrol et.');
            throw err;
          }
          if (this.pause) return;
          await wait();
          if (this.pause) return;
        }
      }
    }
  }
}
