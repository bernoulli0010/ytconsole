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
