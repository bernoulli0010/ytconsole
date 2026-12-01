// Kaliteli çevirinin büyük model dosyalarını tarayıcının özel dosya alanında (OPFS) saklar.
// Kitaplığın ortak önbelleğine ~300 MB'lık dosyalar yazılamadı; sonrasında Moonshine'ın kayıtları da boş göründü.
// Transformers.js'in env.customCache arayüzüne uyar: match ve put.

const DIR = 'dub-opus';
const SHARED_CACHE = 'transformers-cache';

const folder = async (create) => (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create });
const fileName = (url) => encodeURIComponent(url);

export function createStore() {
  const store = {
    failed: false, // bir dosya kaydedilemediyse model bir dahaki sefere yeniden iner

    // Hata vermemeli: kitaplık bazı yerlerde match hatasını yakalamıyor
    async match(url) {
      try {
        const file = await (await (await folder(false)).getFileHandle(fileName(url))).getFile();
        // Yazma tamamlanmadıysa dosya boş kalır
        if (file.size) return new Response(file, { headers: { 'content-length': String(file.size) } });
      } catch { /* kayıt yok ya da bu alan kapalı */ }
      try {
        // Ortak önbelleğe daha önce sorunsuz yazılmış kopya varsa yeniden indirme
        if (await caches.has(SHARED_CACHE)) return await (await caches.open(SHARED_CACHE)).match(url);
      } catch { /* önbellek kapalı */ }
      return undefined;
    },

    async put(url, response) {
      try {
        const handle = await (await folder(true)).getFileHandle(fileName(url), { create: true });
        const writable = await handle.createWritable();
        // pipeTo başarılıysa dosyayı kapatıp kalıcı yapar, hata olursa yazılanı geri alır
        await response.body.pipeTo(writable);
      } catch (e) {
        store.failed = true;
        throw e; // kitaplık uyarı yazar ve devam eder
      }
    },
  };
  return store;
}

// Bozulan ortak önbellek açılıyor ama hiç kayıt göstermiyor. Boş görünüyorsa silinir, kitaplık yenisini açar.
export async function resetEmptySharedCache() {
  try {
    if (!await caches.has(SHARED_CACHE)) return false;
    const keys = await (await caches.open(SHARED_CACHE)).keys();
    return keys.length === 0 && await caches.delete(SHARED_CACHE);
  } catch {
    return false;
  }
}
