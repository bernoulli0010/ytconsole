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
})();
