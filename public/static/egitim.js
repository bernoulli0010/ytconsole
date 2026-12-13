(() => {
  const root = document.querySelector('.edu');
  const find = selector => root.querySelector(selector);
  const { account, video } = root.dataset;
  const prefix = 'egitim:' + account + ':';
  const note = find('#edu-note');
  const button = find('#edu-done');
  const status = find('#edu-status');
  const rows = [...root.querySelectorAll('[data-id]')];
  const search = find('#edu-search');
  function failure() {
    status.textContent = 'Tarayıcı depolamasına erişilemedi. Notlarını kopyalayarak sakla.';
  }
  function refresh() {
    let count = 0;
    for (const row of rows) {
      const done = localStorage.getItem(prefix + row.dataset.id) === '1';
      row.classList.toggle('done', done);
      if (done) count++;
      if (row.dataset.id === video) {
        button.setAttribute('aria-pressed', String(done));
        button.textContent = done ? '✓ Tamamlandı · Geri al' : 'Dersi tamamla';
      }
    }
    find('progress').value = count;
    find('#edu-count').textContent = count + ' / ' + rows.length + ' ders tamamlandı';
  }
  try {
    note.value = localStorage.getItem(prefix + video + ':note') || '';
    refresh();
  } catch { failure(); }
  note.oninput = () => {
    try {
      localStorage.setItem(prefix + video + ':note', note.value);
      status.textContent = 'Not bu tarayıcıya kaydedildi.';
    } catch { failure(); }
  };
  button.onclick = () => {
    try {
      localStorage.setItem(prefix + video, button.getAttribute('aria-pressed') === 'true' ? '0' : '1');
      refresh();
    } catch { failure(); }
  };
  if (matchMedia('(max-width: 760px)').matches) find('#edu-list').open = false;
  const active = find('[aria-current="page"]');
  const scroll = find('.edu-scroll');
  scroll.scrollTop = active.offsetTop - scroll.clientHeight / 2;
  search.oninput = () => {
    const term = search.value.trim().toLocaleLowerCase('tr');
    for (const group of scroll.querySelectorAll('section')) {
      for (const row of group.querySelectorAll('a')) {
        row.hidden = !(group.querySelector('h3').textContent + ' ' + row.textContent + ' ' + row.dataset.source)
          .toLocaleLowerCase('tr').includes(term);
      }
      group.hidden = !group.querySelector('a:not([hidden])');
    }
    find('.edu-scroll p').hidden = rows.some(row => !row.hidden);
    scroll.scrollTop = 0;
  };
})();
