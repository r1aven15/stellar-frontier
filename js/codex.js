/* ============================================================
   Stellar Frontier: Exodus — 3D-кодек (атлас экспедиции)
   Карточки с настоящими моделями игры, вращаемый предпросмотр.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const THREE = root.THREE;

  const THUMB = 210;
  const PREVIEW = 340;

  const PLAYER = { color: 0xcfdcea, accent: 0x36b8f0 };

  let modal = null;
  let open = false;
  let tab = 'units';
  let selected = null;

  let thumbRenderer = null;
  let thumbScene = null;
  let thumbCache = new Map();

  let previewRenderer = null;
  let previewScene = null;
  let previewCam = null;
  let previewModel = null;
  let previewYaw = 0.6;
  let previewDrag = null;
  let previewSpin = true;

  /* ---------- каталог ---------- */

  function unitEntries() {
    return Object.keys(SF.UNITS).map((key) => {
      const u = SF.UNITS[key];
      return {
        id: 'u:' + key,
        group: 'units',
        kind: 'unit',
        key,
        name: u.name,
        icon: u.icon,
        desc: u.desc,
        era: u.era,
        build: () => SF.render3d.builders.unit(key, PLAYER.color, PLAYER.accent),
        stats: [
          ['Прочность', u.hp ? u.hp + ' HP' : '—'],
          ['Атака', u.atk ? u.atk : '—'],
          ['Ходы', u.moves || 2],
          ['Обзор', u.vision || 2],
          ['Стоимость', costText(u.cost)]
        ]
      };
    });
  }

  function buildEntries() {
    const list = [];
    const team = SF.render3d.team ? SF.render3d.team() : { player: { color: 0xcfdcea, accent: 0x36b8f0, ring: 0x36b8f0 } };
    const p = team.player || PLAYER;

    list.push({
      id: 'b:ship',
      group: 'builds',
      kind: 'ship',
      name: 'Корабль-матка',
      icon: '🚀',
      desc: 'Орбитальный шаттл экспедиции. Высаживает колонию и держит связь с флотом.',
      era: 0,
      build: () => SF.render3d.builders.ship(p.color, p.accent, true),
      stats: [['Класс', 'Шаттл'], ['Экипаж', '24'], ['Дроны-эскорты', '2'], ['Роль', 'Высадка']]
    });
    list.push({
      id: 'b:colony',
      group: 'builds',
      kind: 'colony',
      name: 'Колония',
      icon: '⛺',
      desc: 'Купол с генератором — сердце поселения. Растит население и открывает эпохи.',
      era: 0,
      build: () => SF.render3d.builders.colony(0xbfe4ff, 0x7fffa0),
      stats: [['Прочность', '20 HP'], ['Роль', 'Столица'], ['Улучшения', '3 типа'], ['Рост', '+1/ход']]
    });

    ['farm', 'mine', 'solar'].forEach((key) => {
      const imp = SF.IMPROVEMENTS[key];
      for (let lvl = 1; lvl <= 3; lvl++) {
        const step = lvl === 1 ? null : imp.up[lvl - 2];
        const name = lvl === 1 ? imp.name : step.name;
        const yieldText = lvl === 1 ? imp.desc : step.desc;
        const cost = lvl === 1 ? imp.cost : step.cost;
        list.push({
          id: 'i:' + key + ':' + lvl,
          group: 'builds',
          kind: 'improvement',
          flat: true,
          name,
          icon: lvl === 1 ? imp.icon : step.icon,
          desc: yieldText,
          era: lvl - 1,
          level: lvl,
          build: () => SF.render3d.builders.improvement(key, lvl),
          stats: [
            ['Уровень', lvl + ' / 3'],
            ['Эффект', yieldText.replace(/ каждый ход/, '/ход')],
            ['Стоимость', costText(cost)],
            ['Стройка', (lvl === 1 ? imp.turns : step.turns) + ' х.']
          ]
        });
      }
    });
    return list;
  }

  function costText(cost) {
    if (!cost) return '—';
    const map = { metal: '⛓', bio: '🌿', sci: '🔬', crystals: '💎' };
    return Object.keys(cost).map((k) => (map[k] || k) + cost[k]).join(' ');
  }

  function entries() {
    return tab === 'units' ? unitEntries() : buildEntries();
  }

  /* ---------- рендер миниатюр ---------- */

  /** Мягкое окружение из градиента: без него металл в кодеке выглядит «пластилином». */
  function envTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 32;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 32);
    g.addColorStop(0, '#5d84a8');
    g.addColorStop(0.45, '#1d2b3a');
    g.addColorStop(1, '#080c12');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    return tex;
  }

  function studioScene(renderer) {
    if ('outputEncoding' in renderer) renderer.outputEncoding = THREE.sRGBEncoding;
    if ('toneMapping' in renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
    }
    const scene = new THREE.Scene();
    scene.environment = envTexture();
    scene.add(new THREE.AmbientLight(0xffffff, 0.3));
    const key = new THREE.DirectionalLight(0xffffff, 1.0);
    key.position.set(3, 5.5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fd6ff, 0.55);
    rim.position.set(-4, 2.2, -3.4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xb8ff5c, 0.22);
    fill.position.set(0.5, 1.5, -5);
    scene.add(fill);
    return scene;
  }

  /** Кадрирование: чуть ниже и ближе — плоские постройки читаются сбоку. */
  function frame(cam, model, tight, low) {
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.5 || 0.5;
    const dist = radius / Math.tan((34 * Math.PI / 180) / 2) * (tight || 1.12);
    const rise = low ? 0.26 : 0.34;
    const depth = low ? 0.78 : 0.62;
    cam.position.set(dist * 0.58, dist * rise + center.y * 1.05, dist * depth);
    cam.lookAt(center);
    return center;
  }

  function setupThumbScene() {
    if (thumbRenderer) return;
    const canvas = document.createElement('canvas');
    canvas.width = THUMB;
    canvas.height = THUMB;
    thumbRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    thumbRenderer.setPixelRatio(1);
    thumbRenderer.setSize(THUMB, THUMB, false);
    thumbScene = studioScene(thumbRenderer);
  }

  function disposeModel(group) {
    group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }

  function thumbFor(entry) {
    if (thumbCache.has(entry.id)) return thumbCache.get(entry.id);
    setupThumbScene();
    const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const model = entry.build();
    frame(cam, model, entry.flat ? 1.05 : 1.2, entry.flat);
    thumbScene.add(model);
    thumbRenderer.render(thumbScene, cam);
    const url = thumbRenderer.domElement.toDataURL('image/png');
    thumbScene.remove(model);
    disposeModel(model);
    thumbCache.set(entry.id, url);
    return url;
  }

  /* ---------- предпросмотр ---------- */

  function setupPreview(canvas) {
    previewRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    previewRenderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    previewRenderer.setSize(PREVIEW, PREVIEW, false);
    previewScene = studioScene(previewRenderer);
    previewCam = new THREE.PerspectiveCamera(34, 1, 0.1, 100);

    let raf = 0;
    let last = performance.now();
    const loop = (t) => {
      if (!open) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      if (previewModel) {
        if (previewSpin && !previewDrag) previewYaw += dt * 0.55;
        previewModel.rotation.y = previewYaw;
        const s = 1 + Math.sin(t * 0.0016) * 0.012;
        previewModel.position.y = Math.sin(t * 0.0011) * 0.02 * s;
      }
      previewRenderer.render(previewScene, previewCam);
      raf = root.requestAnimationFrame(loop);
    };
    raf = root.requestAnimationFrame(loop);
    canvas.__raf = raf;
  }

  function showPreview(entry) {
    if (previewModel) {
      previewScene.remove(previewModel);
      disposeModel(previewModel);
      previewModel = null;
    }
    if (!entry) return;
    previewModel = entry.build();
    previewScene.add(previewModel);

    frame(previewCam, previewModel, entry.flat ? 1.32 : 1.52, entry.flat);
    previewYaw = 0.6;
  }

  /* ---------- разметка ---------- */

  function build() {
    modal = document.createElement('div');
    modal.className = 'modal codex-modal';
    modal.innerHTML = `
      <div class="codex" role="dialog" aria-label="Атлас экспедиции">
        <header class="codex-head">
          <div class="codex-title">
            <span class="codex-eyebrow">База данных экспедиции</span>
            <h2>3D-атлас</h2>
          </div>
          <div class="codex-tabs" role="tablist">
            <button class="codex-tab active" data-tab="units" role="tab">Юниты <span>13</span></button>
            <button class="codex-tab" data-tab="builds" role="tab">Постройки <span>11</span></button>
          </div>
          <button class="codex-close" aria-label="Закрыть">✕</button>
        </header>
        <div class="codex-body">
          <div class="codex-grid" id="codexGrid"></div>
          <aside class="codex-detail">
            <div class="codex-preview">
              <canvas id="codexCanvas" width="340" height="340"></canvas>
              <span class="codex-badge">3D</span>
              <span class="codex-hint">Крути пальцем</span>
            </div>
            <div class="codex-info">
              <div class="codex-cat" id="codexCat">Юнит</div>
              <h3 id="codexName">—</h3>
              <p id="codexDesc"></p>
              <div class="codex-stats" id="codexStats"></div>
            </div>
          </aside>
        </div>
      </div>`;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) close();
    });
    modal.querySelector('.codex-close').addEventListener('click', close);
    modal.querySelectorAll('.codex-tab').forEach((b) => {
      b.addEventListener('click', () => {
        if (tab === b.dataset.tab) return;
        tab = b.dataset.tab;
        modal.querySelectorAll('.codex-tab').forEach((x) => x.classList.toggle('active', x === b));
        renderGrid();
      });
    });

    const canvas = modal.querySelector('#codexCanvas');
    const startDrag = (e) => {
      previewDrag = { x: e.clientX };
      previewSpin = false;
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    };
    const moveDrag = (e) => {
      if (!previewDrag) return;
      previewYaw += (e.clientX - previewDrag.x) * 0.012;
      previewDrag.x = e.clientX;
    };
    const endDrag = () => { previewDrag = null; };
    canvas.addEventListener('pointerdown', startDrag);
    canvas.addEventListener('pointermove', moveDrag);
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', endDrag);

    setupPreview(canvas);
  }

  function renderGrid() {
    const grid = modal.querySelector('#codexGrid');
    const list = entries();
    grid.innerHTML = '';
    const jobs = [];
    list.forEach((entry) => {
      const card = document.createElement('button');
      card.className = 'codex-card';
      card.type = 'button';
      card.dataset.id = entry.id;
      card.innerHTML = `
        <span class="codex-card-art loading"><img alt=""></span>
        <span class="codex-card-name">${entry.icon} ${entry.name}</span>
        <span class="codex-card-sub">${entry.desc || ''}</span>`;
      card.addEventListener('click', () => select(entry));
      grid.appendChild(card);
      const img = card.querySelector('img');
      jobs.push(() => { if (!img.src) { img.src = thumbFor(entry); img.parentNode.classList.remove('loading'); } });
    });
    if (list.length) select(list[0]);
    // миниатюры генерим порциями: модалка открывается мгновенно даже на телефоне
    const step = () => {
      if (!open) return;
      jobs.splice(0, 4).forEach((job) => { try { job(); } catch (e) { /* пропускаем битую модель */ } });
      if (jobs.length) root.requestAnimationFrame(step);
    };
    root.requestAnimationFrame(step);
  }

  function select(entry) {
    selected = entry;
    modal.querySelectorAll('.codex-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.id === entry.id);
    });
    modal.querySelector('#codexCat').textContent = entry.group === 'units'
      ? 'Юнит · эпоха ' + (entry.era + 1)
      : 'Постройка · уровень ' + (entry.level || 1);
    modal.querySelector('#codexName').textContent = entry.name;
    modal.querySelector('#codexDesc').textContent = entry.desc || '';
    modal.querySelector('#codexStats').innerHTML = entry.stats
      .map(([k, v]) => `<div class="codex-stat"><span>${k}</span><b>${v}</b></div>`)
      .join('');
    showPreview(entry);
    previewSpin = true;
  }

  /* ---------- api ---------- */

  function show(which) {
    if (!SF.render3d || !SF.render3d.builders) {
      if (SF.ui && SF.ui.toast) SF.ui.toast('3D-атлас доступен только в бою', 'warn');
      return;
    }
    if (!modal) build();
    open = true;
    modal.classList.add('open');
    if (which && which !== tab) {
      tab = which;
      modal.querySelectorAll('.codex-tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
    }
    renderGrid();
  }

  function close() {
    open = false;
    if (!modal) return;
    modal.classList.remove('open');
    if (previewModel) {
      previewScene.remove(previewModel);
      disposeModel(previewModel);
      previewModel = null;
    }
    if (previewRenderer) {
      previewRenderer.dispose();
      previewRenderer = null;
    }
    if (thumbRenderer) {
      thumbRenderer.dispose();
      if (thumbRenderer.forceContextLoss) thumbRenderer.forceContextLoss();
      thumbRenderer = null;
      thumbScene = null;
      thumbCache.clear();
    }
    const canvas = modal.querySelector('#codexCanvas');
    if (canvas) {
      canvas.width = PREVIEW;
      canvas.height = PREVIEW;
    }
  }

  function isOpen() { return open; }

  SF.codex = { show, close, isOpen };
})(window);
