'use strict';
(function () {
  const root = document.querySelector('[data-of]');
  const dataEl = document.querySelector('[data-of-data]');
  if (!root || !dataEl) return;
  const agents = JSON.parse(dataEl.textContent);
  const byId = Object.fromEntries(agents.map((a) => [a.id, a]));
  const drawer = document.querySelector('[data-of-drawer]');
  const $ = (s) => drawer.querySelector(s);
  let lastFocus = null;

  const search = root.querySelector('[data-search]');
  const filter = root.querySelector('[data-filter]');
  const normalize = (s) => s.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i');
  const desks = [...root.querySelectorAll('.of-agent')];
  for (const desk of desks) {
    const a = byId[desk.dataset.agent];
    a.search = normalize([a.name, a.title, a.job, ...a.does, desk.closest('.of-room').querySelector('h2').textContent].join(' '));
  }
  function applyFilter() {
    const term = normalize(search.value.trim());
    for (const desk of desks) {
      desk.hidden = !byId[desk.dataset.agent].search.includes(term) || !!filter.value && !desk.classList.contains('st-' + filter.value);
    }
    for (const room of root.querySelectorAll('.of-room')) {
      const count = room.querySelectorAll('.of-agent:not([hidden])').length;
      room.hidden = !count;
      room.querySelector('.of-room-n').textContent = count + ' kişi';
    }
    root.querySelector('[data-empty]').hidden = desks.some((desk) => !desk.hidden);
  }
  search.addEventListener('input', applyFilter);
  filter.addEventListener('change', applyFilter);

  function updateDetail() {
    const desk = desks.find((el) => el.dataset.agent === drawer.dataset.id);
    if (desk) $('[data-detail]').textContent = [desk.querySelector('[data-status]').textContent, desk.querySelector('.of-val')?.textContent].filter(Boolean).join(' · ');
  }

  function open(id) {
    const a = byId[id];
    if (!a) return;
    if (drawer.hidden) lastFocus = document.activeElement;
    drawer.dataset.id = id;
    updateDetail();
    const face = document.querySelector(`template[data-face="${id}"]`);
    $('[data-of-face]').replaceChildren(face.content.cloneNode(true));
    $('[data-of-name]').textContent = a.name;
    $('[data-of-title]').textContent = a.title;
    $('[data-of-job]').textContent = a.job;
    $('[data-of-does]').replaceChildren(...a.does.map((d) => Object.assign(document.createElement('li'), { textContent: d })));
    $('[data-of-talks]').replaceChildren(...a.talks.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'of-chip';
      b.dataset.agent = t.id;
      b.textContent = `${t.name} · ${t.title}`;
      return b;
    }));
    const link = $('[data-of-link]');
    link.hidden = !a.link;
    if (a.link) link.href = a.link;
    root.querySelectorAll('.of-agent').forEach((el) => el.classList.toggle('hl', el.dataset.agent === id || a.talks.some((t) => t.id === el.dataset.agent)));
    drawer.hidden = false;
    $('.of-x').focus();
  }
  function close() {
    drawer.hidden = true;
    root.querySelectorAll('.of-agent.hl').forEach((el) => el.classList.remove('hl'));
    if (lastFocus) lastFocus.focus();
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-agent]');
    if (t) return open(t.dataset.agent);
    if (e.target.closest('[data-of-close]')) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) close(); });

  // Canlı pano: sayılar ve durumlar tazelenir; kadro değiştiyse (yeni çalışan) sayfa yeniden kurulur
  const live = root.querySelector('[data-of-live]');
  const time = root.querySelector('[data-of-time]');
  const fmt = (n) => Number(n || 0).toLocaleString('tr-TR');
  const state = root.querySelector('[data-of-state]');
  const refreshButton = root.querySelector('[data-refresh]');
  const clock = () => new Date().toLocaleTimeString('tr-TR');
  time.textContent = clock();
  async function refresh() {
    if (document.hidden || refreshButton.disabled) return;
    refreshButton.disabled = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let snap;
    try {
      const r = await fetch('/api/ofis', { headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal });
      if (!r.ok) throw new Error(r.status);
      snap = await r.json();
    } catch {
      live.classList.add('stale');
      state.textContent = 'Güncellenemedi · Son kontrol';
      return;
    } finally {
      clearTimeout(timeout);
      refreshButton.disabled = false;
    }
    if (snap.rev !== root.dataset.rev) {
      if (drawer.hidden) location.reload();
      return;
    }
    let setup = 0;
    for (const a of snap.agents) {
      const el = root.querySelector(`.of-agent[data-agent="${a.id}"]`);
      if (!el) continue;
      if (a.status.key === 'setup') setup++;
      el.className = el.className.replace(/\bst-\w+/, 'st-' + a.status.key);
      const dot = el.querySelector('[data-dot]');
      dot.className = 'of-dot ' + a.status.key;
      dot.title = a.status.label;
      el.querySelector('[data-status]').textContent = a.status.label;
      const person = byId[a.id];
      el.setAttribute('aria-label', [person.name, person.title, a.status.label].join(', '));
      const v = el.querySelector('[data-val]');
      if (v && a.value !== null && v.textContent !== fmt(a.value)) {
        v.textContent = fmt(a.value);
        v.parentElement.classList.remove('bump');
        void v.offsetWidth;
        v.parentElement.classList.add('bump');
      }
    }
    const kpi = { ...snap.stats, setup };
    root.querySelectorAll('[data-kpi]').forEach((el) => { el.textContent = fmt(kpi[el.dataset.kpi]); });
    root.querySelectorAll('[data-kpi-box]').forEach((el) => el.classList.toggle('warn', kpi[el.dataset.kpiBox] > 0));
    live.classList.remove('stale');
    state.textContent = 'Son kontrol';
    time.textContent = clock();
    applyFilter();
    if (!drawer.hidden) updateDetail();
    document.dispatchEvent(new Event('ofis-refresh'));
  }
  refreshButton.addEventListener('click', refresh);
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();

(function () {
  const form = document.querySelector('[data-report]');
  const request = form.elements.request;
  const agent = form.elements.agent;
  const feedback = document.querySelector('[data-feedback]');
  const result = document.querySelector('[data-result]');
  const output = document.querySelector('[data-output]');
  const history = document.querySelector('[data-history]');
  const endpoint = '/api/ofis/rapor';
  function show(row) {
    output.textContent = new Date(row.created_at).toLocaleString('tr-TR') + ' · ' + row.request + '\n' + row.report;
    result.hidden = false;
  }
  async function loadHistory() {
    try {
      const response = await fetch(endpoint, {cache: 'no-store'});
      if (!response.ok) throw new Error();
      const rows = await response.json();
      history.replaceChildren(...rows.map(row => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = [new Date(row.created_at).toLocaleString('tr-TR'), row.agent, row.request].join(' · ');
        button.onclick = () => show(row);
        return button;
      }));
      if (!rows.length) history.textContent = 'Henüz rapor yok.';
    } catch { history.textContent = 'Geçmiş alınamadı.'; }
  }
  history.closest('details').addEventListener('toggle', e => { if (e.target.open) loadHistory(); });
  document.querySelector('[data-assign]').onclick = () => {
    agent.value = document.querySelector('[data-of-drawer]').dataset.id;
    document.querySelector('.of-x').click();
    request.value = 'Durum özeti';
    request.focus();
    request.select();
  };
  document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    agent.value = '';
    request.value = b.textContent;
    form.requestSubmit();
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const submit = form.querySelector('button');
    if (submit.disabled) return;
    submit.disabled = true;
    result.hidden = true;
    feedback.textContent = 'Rapor hazırlanıyor…';
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({agent:agent.value, request:request.value})
      });
      if (!response.ok) throw new Error();
      show(await response.json());
      feedback.textContent = '';
      if (history.closest('details').open) loadHistory();
    } catch { feedback.textContent = 'Rapor alınamadı. İsteğini ve bağlantını kontrol et.'; }
    finally { submit.disabled = false; }
  };
  document.querySelector('[data-download]').onclick = () => {
    const link = document.createElement('a');
    link.download = 'ofis-raporu.txt';
    link.href = URL.createObjectURL(new Blob([output.textContent], {type:'text/plain;charset=utf-8'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
})();
