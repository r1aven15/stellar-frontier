/* ============================================================
   Stellar Frontier: Exodus — настройки
   Графика (качество, яркость, контраст), звук, сброс прогресса.
   Хранится в localStorage отдельно от сейва игры.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const KEY = 'stellar_frontier_settings_v1';
  const DEFAULTS = {
    quality: 'auto',   // auto | high | medium | low
    brightness: 1,     // 0.6 … 1.8 (экспозиция рендера)
    contrast: 1,       // 0.8 … 1.4 (CSS-фильтр канваса)
    sfx: 0.8,
    music: 0.35,
    muted: false
  };

  const cur = Object.assign({}, DEFAULTS);

  function load() {
    try {
      const raw = root.localStorage.getItem(KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      Object.keys(DEFAULTS).forEach((k) => {
        if (data[k] !== undefined && data[k] !== null) cur[k] = data[k];
      });
    } catch (e) { /* битый JSON — играем на дефолтах */ }
  }

  function save() {
    try { root.localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) {}
  }

  function apply() {
    const R = SF.render3d;
    if (R) {
      if (R.setQuality) R.setQuality(cur.quality);
      if (R.setBrightness) R.setBrightness(cur.brightness);
      if (R.setContrast) R.setContrast(cur.contrast);
    }
    if (SF.game && SF.game.audio && SF.game.audio.applySettings) SF.game.audio.applySettings(cur);
  }

  function set(key, value) {
    if (cur[key] === value) return;
    cur[key] = value;
    save();
    apply();
  }

  function resetAll() {
    Object.assign(cur, DEFAULTS);
    save();
    apply();
  }

  /** Стереть весь игровой прогресс, настройки оставить. */
  function wipeProgress() {
    try {
      const kill = [];
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (!k || k === KEY) continue;
        if (k.indexOf('stellar') === 0) kill.push(k);
      }
      kill.forEach((k) => root.localStorage.removeItem(k));
      if (SF.CONFIG && SF.CONFIG.SAVE_KEY) root.localStorage.removeItem(SF.CONFIG.SAVE_KEY);
    } catch (e) {}
  }

  /* ---------- окно настроек ---------- */

  const QUALITY_LABELS = [
    { id: 'low', name: 'Низкое', hint: 'без теней и свечения' },
    { id: 'medium', name: 'Среднее', hint: 'тени 1024, без bloom' },
    { id: 'high', name: 'Высокое', hint: 'тени 2048 + bloom' },
    { id: 'auto', name: 'Авто', hint: 'подстраивается под FPS' }
  ];

  function pct(v) { return Math.round(v * 100) + '%'; }

  function open() {
    const modal = document.getElementById('settingsModal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>🎛 НАСТРОЙКИ</h3>
          <button class="tp-x" id="setClose">✕</button></div>

        <div class="set-group">
          <div class="set-label">Графика</div>
          <div class="seg" id="setQuality">
            ${QUALITY_LABELS.map((q) => `<button data-q="${q.id}" class="${cur.quality === q.id ? 'on' : ''}">
              <b>${q.name}</b><small>${q.hint}</small></button>`).join('')}
          </div>
        </div>

        <div class="set-row"><span>Яркость</span>
          <input type="range" id="setBright" min="0.6" max="1.8" step="0.05" value="${cur.brightness}">
          <b id="setBrightVal">${pct(cur.brightness)}</b></div>
        <div class="set-row"><span>Контраст</span>
          <input type="range" id="setContrast" min="0.8" max="1.4" step="0.02" value="${cur.contrast}">
          <b id="setContrastVal">${pct(cur.contrast)}</b></div>

        <div class="set-group">
          <div class="set-label">Звук</div>
          <div class="set-row"><span>Эффекты</span>
            <input type="range" id="setSfx" min="0" max="1" step="0.05" value="${cur.sfx}">
            <b id="setSfxVal">${pct(cur.sfx)}</b></div>
          <div class="set-row"><span>Музыка</span>
            <input type="range" id="setMusic" min="0" max="1" step="0.05" value="${cur.music}">
            <b id="setMusicVal">${pct(cur.music)}</b></div>
          <button class="menu-btn" id="setMute"><i>${cur.muted ? '🔇' : '🔊'}</i>
            <b>${cur.muted ? 'Звук выключен' : 'Звук включён'}</b><small>нажми, чтобы переключить</small></button>
        </div>

        <div class="set-group">
          <div class="set-label">Прогресс</div>
          <button class="menu-btn danger" id="setReset"><i>🧹</i><b>Начать заново</b>
            <small>стереть все планеты, ресурсы и открытия</small></button>
        </div>

        <div class="modal-foot">Настройки сохраняются автоматически и не сбрасываются вместе с прогрессом.</div>
      </div>`;
    modal.classList.add('on');

    const close = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
    document.getElementById('setClose').onclick = close;

    modal.querySelectorAll('#setQuality [data-q]').forEach((btn) => {
      btn.onclick = () => {
        set('quality', btn.getAttribute('data-q'));
        modal.querySelectorAll('#setQuality [data-q]').forEach((x) => x.classList.toggle('on', x === btn));
        if (SF.game.audio) SF.game.audio.click();
      };
    });

    const bindRange = (id, key, labelId) => {
      const input = document.getElementById(id);
      const label = document.getElementById(labelId);
      input.oninput = () => {
        const v = parseFloat(input.value);
        label.textContent = pct(v);
        set(key, v);
      };
    };
    bindRange('setBright', 'brightness', 'setBrightVal');
    bindRange('setContrast', 'contrast', 'setContrastVal');
    bindRange('setSfx', 'sfx', 'setSfxVal');
    bindRange('setMusic', 'music', 'setMusicVal');
    document.getElementById('setSfx').onchange = () => { if (SF.game.audio) SF.game.audio.click(); };

    document.getElementById('setMute').onclick = (e) => {
      const next = !cur.muted;
      set('muted', next);
      const btn = e.currentTarget;
      btn.querySelector('i').textContent = next ? '🔇' : '🔊';
      btn.querySelector('b').textContent = next ? 'Звук выключен' : 'Звук включён';
    };

    document.getElementById('setReset').onclick = () => {
      if (!root.confirm('Стереть весь прогресс и начать заново? Настройки останутся.')) return;
      wipeProgress();
      root.location.reload();
    };
  }

  load();

  SF.settings = {
    get value() { return cur; },
    set, apply, resetAll, wipeProgress, open, DEFAULTS, KEY
  };

  // Рендер и звук поднимаются позже — применяем ещё раз, когда они готовы.
  if (root.document) {
    root.document.addEventListener('DOMContentLoaded', () => { apply(); });
  }
})(window);
