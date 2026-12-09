/* ============================================================
   Stellar Frontier: Exodus — «сок» (game feel)
   Всплывающие числа, тряска камеры, вспышки, вибро, пульс кнопок.
   Всё уважает настройку «меньше эффектов» (settings.motion = reduced).
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const MAX_ALIVE = 16;
  let layer = null;
  let flashEl = null;
  let alive = 0;

  function reduced() {
    const v = SF.settings && SF.settings.value;
    return !!(v && v.motion === 'reduced');
  }

  function ensureLayer() {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'juice-layer';
    document.body.appendChild(layer);
  }

  /** Всплывающее число в экранных координатах. */
  function float(text, x, y, color) {
    if (reduced() || alive >= MAX_ALIVE) return;
    ensureLayer();
    const el = document.createElement('div');
    el.className = 'juice-float';
    el.textContent = text;
    if (color) el.style.color = color;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    layer.appendChild(el);
    alive++;
    root.setTimeout(() => { el.remove(); alive--; }, 1200);
  }

  /** Всплывающее число над гексом. */
  function floatAt(tile, text, color) {
    if (!tile || !SF.render3d || !SF.render3d.tileToScreen) return;
    const p = SF.render3d.tileToScreen(tile.col, tile.row);
    if (!p) return;
    float(text, p.x, p.y, color);
  }

  /** Доход за ход: по одному числу на каждый пришедший ресурс. */
  function income(state, before) {
    if (!state || !before || reduced()) return;
    const tile = state.colony || { col: state.ship.col, row: state.ship.row };
    const items = [
      ['metal', '⛓', '#9fe0ff'],
      ['bio', '🌿', '#9df58f'],
      ['sci', '🔬', '#d9b3ff'],
      ['water', '💧', '#7fd0ff']
    ];
    const lines = [];
    items.forEach(([k, icon, color]) => {
      const d = Math.round(((state.res && state.res[k]) || 0) - (before[k] || 0));
      if (d > 0) lines.push({ text: '+' + d + ' ' + icon, color, d });
    });
    const dw = Math.round((state.water || 0) - (before.water || 0));
    if (dw !== 0) lines.push({ text: (dw > 0 ? '+' : '') + dw + ' 💧', color: dw > 0 ? '#7fd0ff' : '#ff9a9a', d: dw });
    lines.slice(0, 4).forEach((l, i) => {
      root.setTimeout(() => floatAt(tile, l.text, l.color), i * 90);
    });
  }

  /** Короткая вспышка экрана. */
  function flash(color, alpha) {
    if (reduced()) return;
    if (!flashEl) {
      flashEl = document.createElement('div');
      flashEl.className = 'juice-flash';
      document.body.appendChild(flashEl);
    }
    flashEl.style.background = color || '#ffffff';
    flashEl.style.setProperty('--a', String(alpha === undefined ? 0.22 : alpha));
    flashEl.classList.remove('on');
    void flashEl.offsetWidth;
    flashEl.classList.add('on');
  }

  function shake(power) {
    if (reduced()) return;
    if (SF.camera && SF.camera.shake) SF.camera.shake(power || 0.4);
  }

  function vibrate(ms) {
    if (reduced()) return;
    try {
      if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(ms);
    } catch (e) { /* вибрация не критична */ }
  }

  /** Пульс элемента интерфейса — отклик на нажатие. */
  function pulse(el) {
    if (!el || reduced()) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
  }

  SF.juice = { float, floatAt, income, flash, shake, vibrate, pulse, reduced };
})(window);
