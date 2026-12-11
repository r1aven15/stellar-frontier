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
    master: 1,        // общий уровень
    ui: 0.7,          // щелчки и подсказки интерфейса
    sfx: 0.8,         // игровые эффекты
    music: 0.5,
    track: 'file',      // file | ambient | synth | custom | off
    muted: false,
    tutorialDone: false,
    advisor: true,      // подсказка «что дальше» над кнопкой хода
    motion: 'full',     // full | reduced — меньше тряски, вспышек и вибро
    bigUi: false,       // крупный интерфейс: важно на телефоне и для слабого зрения
    contrastUi: false,  // высокий контраст текста и рамок
    settingsVersion: 2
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
      // Миграция: до 3.4 музыка была только процедурная и слишком тихая.
      if (!data.settingsVersion || data.settingsVersion < 2) {
        cur.track = 'file';
        if (data.music === undefined || data.music <= 0.36) cur.music = 0.5;
        cur.settingsVersion = 2;
      }
    } catch (e) { /* битый JSON — играем на дефолтах */ }
  }

  function save() {
    try { root.localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) {}
  }

  function apply() {
    const body = document.body;
    if (body) {
      body.classList.toggle('big-ui', !!cur.bigUi);
      body.classList.toggle('ui-contrast', !!cur.contrastUi);
    }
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

  const TRACKS = [
    { id: 'file', icon: '🎵', name: 'Space Ambient', hint: 'космический трек' },
    { id: 'ambient', icon: '🌌', name: 'Эмбиент', hint: 'процедурный, без файла' },
    { id: 'synth', icon: '🎹', name: 'Синтвейв', hint: 'медленный пэд' },
    { id: 'off', icon: '🔇', name: 'Тишина', hint: 'без музыки' }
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
          <div class="set-row"><span>Общая громкость</span>
            <input type="range" id="setMaster" min="0" max="1" step="0.05" value="${cur.master}">
            <b id="setMasterVal">${pct(cur.master)}</b></div>
          <div class="set-row"><span>Интерфейс</span>
            <input type="range" id="setUi" min="0" max="1" step="0.05" value="${cur.ui}">
            <b id="setUiVal">${pct(cur.ui)}</b></div>
          <div class="set-row"><span>Эффекты</span>
            <input type="range" id="setSfx" min="0" max="1" step="0.05" value="${cur.sfx}">
            <b id="setSfxVal">${pct(cur.sfx)}</b></div>
          <div class="set-row"><span>Музыка</span>
            <input type="range" id="setMusic" min="0" max="1" step="0.05" value="${cur.music}">
            <b id="setMusicVal">${pct(cur.music)}</b></div>
          <div class="seg music-seg" id="setTrack">
            ${TRACKS.map((t) => `<button data-t="${t.id}" class="${cur.track === t.id ? 'on' : ''}">
              <b>${t.icon} ${t.name}</b><small>${t.hint}</small></button>`).join('')}
          </div>
          <button class="menu-btn" id="setCustomFile"><i>📁</i><b id="setCustomName">Загрузить свой трек</b>
            <small>MP3/OGG, хранится в памяти устройства и играет по кругу</small></button>
          <button class="menu-btn" id="setCustomClear" style="display:none"><i>🗑</i><b>Убрать свой трек</b>
            <small>вернуться к процедурной музыке</small></button>
          <button class="menu-btn" id="setMute"><i>${cur.muted ? '🔇' : '🔊'}</i>
            <b>${cur.muted ? 'Звук выключен' : 'Звук включён'}</b><small>нажми, чтобы переключить</small></button>
        </div>

        <div class="set-group">
          <div class="set-label">Помощь и эффекты</div>
          <button class="menu-btn" id="setAdvisor"><i>💡</i>
            <b>${cur.advisor === false ? 'Советник выключен' : 'Советник включён'}</b>
            <small>подсказка «что сделать дальше» над кнопкой хода</small></button>
          <button class="menu-btn" id="setMotion"><i>${cur.motion === 'reduced' ? '🌿' : '✨'}</i>
            <b>${cur.motion === 'reduced' ? 'Меньше эффектов' : 'Эффекты включены'}</b>
            <small>тряска камеры, вспышки, вибрация и всплывающие числа</small></button>
          <button class="menu-btn" id="setBigUi"><i>🔠</i>
            <b>${cur.bigUi ? 'Крупный интерфейс включён' : 'Крупный интерфейс'}</b>
            <small>крупнее кнопки и текст — удобнее на телефоне</small></button>
          <button class="menu-btn" id="setContrastUi"><i>◐</i>
            <b>${cur.contrastUi ? 'Высокий контраст включён' : 'Высокий контраст'}</b>
            <small>ярче текст и рамки панелей</small></button>
          <button class="menu-btn" id="setTutorial"><i>🎓</i><b>Пройти обучение</b>
            <small>восемь шагов на первой миссии</small></button>
        </div>

        <div class="set-group">
          <div class="set-label">Прогресс</div>
          <button class="menu-btn danger" id="setReset"><i>🧹</i><b>Начать заново</b>
            <small>стереть все планеты, ресурсы и открытия</small></button>
        </div>

        <input type="file" id="setCustomInput" accept="audio/*" style="display:none">
        <div class="modal-foot">Настройки сохраняются автоматически и не сбрасываются вместе с прогрессом.
          <br>Версия ${(SF.ui && SF.ui.version) || ''} · <span id="setEngine">движок…</span></div>
      </div>`;
    modal.classList.add('on');

    const eng = document.getElementById('setEngine');
    if (eng) {
      const gl = SF.render3d && SF.render3d.renderer && SF.render3d.renderer.getContext();
      const kind = gl ? (gl instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL1') : 'без WebGL';
      eng.textContent = kind + ' · dpr ' + (root.devicePixelRatio || 1).toFixed(2)
        + ' · ' + root.innerWidth + '×' + root.innerHeight;
    }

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
    bindRange('setMaster', 'master', 'setMasterVal');
    bindRange('setUi', 'ui', 'setUiVal');
    bindRange('setSfx', 'sfx', 'setSfxVal');
    bindRange('setMusic', 'music', 'setMusicVal');
    document.getElementById('setUi').onchange = () => { if (SF.game.audio) SF.game.audio.click(); };
    document.getElementById('setSfx').onchange = () => { if (SF.game.audio) SF.game.audio.click(); };

    modal.querySelectorAll('#setTrack [data-t]').forEach((btn) => {
      btn.onclick = () => {
        set('track', btn.getAttribute('data-t'));
        modal.querySelectorAll('#setTrack [data-t]').forEach((x) => x.classList.toggle('on', x === btn));
        if (SF.game.audio) SF.game.audio.click();
        syncCustomUi();
      };
    });

    const advBtn = document.getElementById('setAdvisor');
    if (advBtn) advBtn.onclick = () => {
      const v = !(cur.advisor !== false);
      set('advisor', v);
      advBtn.querySelector('b').textContent = v ? 'Советник включён' : 'Советник выключен';
      if (SF.ui && SF.ui.syncMission && SF.game.state && SF.game.state.screen === 'mission') {
        SF.ui.syncMission(SF.game.state);
      }
      if (SF.game.audio) SF.game.audio.click();
    };
    const motBtn = document.getElementById('setMotion');
    if (motBtn) motBtn.onclick = () => {
      const v = cur.motion === 'reduced' ? 'full' : 'reduced';
      set('motion', v);
      motBtn.querySelector('i').textContent = v === 'reduced' ? '🌿' : '✨';
      motBtn.querySelector('b').textContent = v === 'reduced' ? 'Меньше эффектов' : 'Эффекты включены';
      if (SF.game.audio) SF.game.audio.click();
    };
    const bigBtn = document.getElementById('setBigUi');
    if (bigBtn) bigBtn.onclick = () => {
      set('bigUi', !cur.bigUi);
      bigBtn.querySelector('b').textContent = cur.bigUi ? 'Крупный интерфейс включён' : 'Крупный интерфейс';
      if (SF.game.audio) SF.game.audio.click();
    };
    const conBtn = document.getElementById('setContrastUi');
    if (conBtn) conBtn.onclick = () => {
      set('contrastUi', !cur.contrastUi);
      conBtn.querySelector('b').textContent = cur.contrastUi ? 'Высокий контраст включён' : 'Высокий контраст';
      if (SF.game.audio) SF.game.audio.click();
    };
    const tutBtn = document.getElementById('setTutorial');
    if (tutBtn) tutBtn.onclick = () => {
      close();
      if (SF.tutorial && SF.tutorial.restart) SF.tutorial.restart();
    };

    const fileInput = document.getElementById('setCustomInput');
    document.getElementById('setCustomFile').onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f || !SF.music) return;
      const res = await SF.music.setCustomFile(f);
      if (res.ok) {
        set('track', 'custom');
        modal.querySelectorAll('#setTrack [data-t]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-t') === 'custom'));
        syncCustomUi();
        if (SF.ui && SF.ui.toast) SF.ui.toast('Трек «' + res.name + '» сохранён', 'ok');
      } else if (SF.ui && SF.ui.toast) {
        SF.ui.toast(res.message || 'Не получилось', 'bad');
      }
    };
    document.getElementById('setCustomClear').onclick = async () => {
      if (!SF.music) return;
      await SF.music.clearCustom();
      set('track', 'ambient');
      modal.querySelectorAll('#setTrack [data-t]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-t') === 'ambient'));
      syncCustomUi();
    };

    function syncCustomUi() {
      const info = SF.music ? SF.music.customInfo() : { name: '' };
      const has = !!(info && info.name);
      const nameEl = document.getElementById('setCustomName');
      const clr = document.getElementById('setCustomClear');
      if (nameEl) nameEl.textContent = has ? 'Свой трек: ' + info.name : 'Загрузить свой трек';
      if (clr) clr.style.display = has ? '' : 'none';
      const btn = modal.querySelector('#setTrack [data-t="custom"]');
      if (btn) btn.style.display = has ? '' : 'none';
    }
    syncCustomUi();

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
    get: (key) => cur[key],
    set, apply, resetAll, wipeProgress, open, DEFAULTS, KEY
  };

  // Рендер и звук поднимаются позже — применяем ещё раз, когда они готовы.
  if (root.document) {
    root.document.addEventListener('DOMContentLoaded', () => { apply(); });
  }
})(window);
