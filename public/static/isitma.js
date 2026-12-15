'use strict';
(() => {
  const status = document.querySelector('.warm [data-end]');
  if (!status) return;
  const day = 86400000;
  const start = performance.now();
  const remaining = Number(status.dataset.end) - Number(status.dataset.now);
  if (remaining <= 0) return;
  function update() {
    const left = remaining - (performance.now() - start);
    if (Math.ceil(left / day) !== Math.ceil(remaining / day)) {
      location.reload();
      return;
    }
    const minutes = Math.ceil(left / 60000);
    status.textContent = (6 - Math.ceil(left / day)) + '. gün · Kalan süre ' +
      Math.floor(minutes / 1440) + ' gün ' + Math.floor(minutes / 60) % 24 + ' saat ' + minutes % 60 + ' dk';
    document.querySelector('.warm progress').value = 100 * (1 - left / (5 * day));
    setTimeout(update, Math.min(60000, left + 1));
  }
  update();
})();

(() => {
  const form = document.querySelector('.warm-start');
  if (!form) return;
  const { niche, region, lang } = form.elements;
  const note = form.querySelector('.warm-terms p');
  const list = form.querySelector('.warm-terms div');
  let manual = !!niche.value, request = 0;
  function highlight() {
    for (const button of list.children) button.setAttribute('aria-pressed', String(button.value === niche.value));
  }
  niche.addEventListener('input', () => { manual = true; highlight(); });
  async function load() {
    const version = ++request;
    list.replaceChildren();
    if (!manual) niche.value = '';
    note.textContent = 'Kanal etiketleri ve izlenmeler alınıyor…';
    try {
      const params = new URLSearchParams({ region: region.value, lang: lang.value });
      const response = await fetch('/api/kanal/' + form.elements.namedItem('id').value + '/nis?' + params);
      if (!response.ok) throw new Error();
      const { rows, note: message } = await response.json();
      if (version !== request) return;
      note.textContent = message;
      if (!manual && rows[0]?.count) niche.value = rows[0].term;
      for (const [index, row] of rows.entries()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.value = row.term;
        button.textContent = (index + 1) + '. ' + row.term;
        const detail = document.createElement('small');
        detail.textContent = row.count ? row.views.toLocaleString('tr-TR') + ' izlenme · ' + row.count + ' video' : 'Veri yok';
        button.append(detail);
        button.addEventListener('click', () => {
          manual = true;
          niche.value = row.term;
          highlight();
        });
        list.append(button);
      }
      highlight();
    } catch {
      if (version === request) note.textContent = 'Öneriler alınamadı. Arama ifadesini elle girebilirsin.';
    }
  }
  region.addEventListener('change', load);
  lang.addEventListener('change', load);
  load();
})();
