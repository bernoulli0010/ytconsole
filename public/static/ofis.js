'use strict';
// Ajan ofisi: konuşma balonlarını döndürür, çalışan kartını açar.
(function () {
  const root = document.querySelector('[data-of]');
  const dataEl = document.querySelector('[data-of-data]');
  if (!root || !dataEl) return;
  const agents = JSON.parse(dataEl.textContent);
  const byId = Object.fromEntries(agents.map((a) => [a.id, a]));
  const drawer = document.querySelector('[data-of-drawer]');
  const $ = (s) => drawer.querySelector(s);
  let lastFocus = null;

  // Konuşma balonları: her birkaç saniyede bir rastgele çalışan yeni bir şey söyler
  const desks = [...root.querySelectorAll('.of-agent:not(.st-setup)')];
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (desks.length && !reduce) {
    setInterval(() => {
      const el = desks[Math.floor(Math.random() * desks.length)];
      const a = byId[el.dataset.agent];
      const b = el.querySelector('[data-bubble]');
      b.textContent = a.lines[Math.floor(Math.random() * a.lines.length)];
      el.classList.remove('talk');
      void el.offsetWidth;
      el.classList.add('talk');
    }, 2200);
  }

  function open(id) {
    const a = byId[id];
    if (!a) return;
    lastFocus = document.activeElement;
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
  const LABELS = { ok: 'Çalışıyor', busy: 'İş birikti', setup: 'Kurulum bekliyor', new: 'Yeni işe alındı' };
  async function refresh() {
    if (document.hidden) return;
    let snap;
    try {
      const r = await fetch('/api/ofis', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      snap = await r.json();
    } catch {
      live.classList.add('stale');
      time.textContent = 'bağlantı yok';
      return;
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
      dot.title = LABELS[a.status.key] || a.status.label;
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
    time.textContent = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  setInterval(refresh, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
