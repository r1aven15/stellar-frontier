/* ============================================================
   Stellar Frontier: Exodus — интерфейс (DOM)
   Экраны, панели, тултипы, тосты. Никакой игровой логики.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS, BUILDINGS, ATMOSPHERES } = SF;

  const $ = (id) => document.getElementById(id);
  const RES_ICON = { energy: '⚡', metal: '⛓', bio: '🌿', sci: '🔬', rare: '💎' };

  let currentScreen = 'galaxy';

  /* ---------- утилиты ---------- */

  function costText(cost) {
    return Object.keys(cost).map((k) => `${RES_ICON[k] || ''}${cost[k]}`).join(' ');
  }

  function bar(value, max, cls) {
    const pct = Math.max(0, Math.min(100, (value / max) * 100));
    return `<div class="bar ${cls || ''}"><i style="width:${pct}%"></i></div>`;
  }

  function showScreen(name) {
    currentScreen = name;
    ['galaxy', 'mission', 'result'].forEach((s) => {
      const el = $('screen-' + s);
      if (el) el.classList.toggle('active', s === name);
    });
  }

  function toast(msg, kind) {
    const box = $('toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); }, 2100);
    setTimeout(() => { el.remove(); }, 2600);
  }

  /* ---------- экран галактики ---------- */

  function renderGalaxy(state) {
    const g = state.galaxy;
    const list = $('planetList');
    if (!list) return;
    const done = Object.keys(g.planets).filter((k) => g.planets[k].colonized).length;

    list.innerHTML = SF.PLANETS.map((p, i) => {
      const st = g.planets[p.id] || { colonized: false };
      const atmoCls = p.atmo >= 3 ? 'ok' : p.atmo >= 2 ? 'mid' : 'bad';
      return `
        <button class="planet-card ${st.colonized ? 'done' : ''}" data-planet="${p.id}" style="--i:${i}">
          <div class="pc-top">
            <span class="pc-icon">${p.icon}</span>
            <span class="pc-name">${p.name}</span>
            ${st.colonized ? '<span class="pc-badge">✔ колония</span>' : ''}
          </div>
          <div class="pc-tag">${p.tag}</div>
          <div class="pc-stats">
            <span class="chip ${atmoCls}">🌫 ${ATMOSPHERES[p.atmo]}</span>
            <span class="chip">🌡 ${p.temp}K</span>
            <span class="chip">⚖ ${p.grav}g</span>
            <span class="chip ${p.rad > 50 ? 'bad' : p.rad > 30 ? 'mid' : 'ok'}">☢ ${p.rad}</span>
          </div>
          <div class="pc-desc">${p.desc}</div>
          <div class="pc-res">
            <span>🌿 ${p.res.bio}</span><span>⛓ ${p.res.metal}</span><span>💎 ${p.res.rare}</span>
          </div>
          <div class="pc-go">${st.colonized ? 'Повторить миссию' : 'Начать миссию'} →</div>
        </button>`;
    }).join('');

    list.querySelectorAll('[data-planet]').forEach((el) => {
      el.addEventListener('click', () => {
        SF.game.audio.click();
        SF.game.startMission(el.getAttribute('data-planet'));
      });
    });

    const prog = $('galaxyProgress');
    if (prog) prog.innerHTML = `<b>${done}</b> / ${SF.PLANETS.length} планет колонизировано`;
  }

  /* ---------- экран миссии ---------- */

  function syncMission(state) {
    const p = state.planet;

    $('hudEnergy').textContent = Math.round(state.ship.energy);
    $('hudMetal').textContent = Math.round(state.res.metal);
    $('hudBio').textContent = Math.round(state.res.bio);
    $('hudSci').textContent = Math.round(state.res.sci);
    $('hudTurn').textContent = state.turn;

    // Параметры планеты
    const atmoPct = (p.atmo / 4) * 100;
    const tempPct = Math.max(0, Math.min(100, ((p.temp - 150) / 350) * 100));
    const targetPct = Math.max(0, Math.min(100, ((CONFIG.TARGET_TEMP - 150) / 350) * 100));
    const check = SF.state.canColonize(state);

    $('planetPanel').innerHTML = `
      <div class="pp-head">
        <span class="pp-icon">${p.icon}</span>
        <div>
          <div class="pp-name">${p.name}</div>
          <div class="pp-tag">${p.tag}</div>
        </div>
      </div>
      <div class="pp-row">
        <span>Атмосфера</span><b class="${check.atmoOk ? 'ok' : ''}">${ATMOSPHERES[Math.floor(p.atmo)]}</b>
      </div>
      <div class="bar-seg">${[0, 1, 2, 3, 4].map((i) => `<i class="${p.atmo >= i + 0.5 ? 'on' : ''}"></i>`).join('')}</div>
      <div class="pp-row"><span>Температура</span><b class="${check.tempOk ? 'ok' : ''}">${Math.round(p.temp)}K</b></div>
      <div class="bar temp"><i style="width:${tempPct}%"></i><s style="left:${targetPct}%"></s></div>
      <div class="pp-row"><span>Радиация</span><b class="${check.radOk ? 'ok' : 'bad'}">${Math.round(p.rad)}</b></div>
      ${bar(p.rad, 100, 'rad')}
      <div class="pp-row"><span>Вода</span><b>${p.water} гекс.</b></div>
      <div class="pp-goal ${check.ok ? 'ready' : ''}">
        ${check.ok ? '✅ Планета готова к колонизации' : '⛔ Нужно: ' + [!check.atmoOk ? 'пригодная атмосфера' : '', !check.tempOk ? 'температура ±30K' : '', !check.radOk ? 'радиация < 45' : ''].filter(Boolean).join(', ')}
      </div>
      <div class="pp-obj">
        <div class="obj-row"><span>Цель</span><b>население ≥ ${CONFIG.COLONY_POP_GOAL}</b></div>
        ${state.colony ? `<div class="obj-row"><span>Колония</span><b>${state.colony.pop} чел.</b></div>
          <div class="obj-row"><span>Еда</span><b>${Math.round(state.colony.food)}</b></div>` : ''}
      </div>`;

    // Лог
    const log = $('log');
    if (log) {
      log.innerHTML = state.log.slice(0, 7).map((l, i) => `<div class="log-line" style="opacity:${1 - i * 0.12}">${l}</div>`).join('');
    }
  }

  function hidePanels() {
    const rp = $('tilePanel');
    if (rp) { rp.classList.remove('on'); rp.innerHTML = ''; }
  }

  function showShipPanel(state) {
    const rp = $('tilePanel');
    const e = Math.round(state.ship.energy);
    rp.innerHTML = `
      <div class="tp-head"><span>🚀</span><div><b>Корабль «Ковчег»</b><small>мобильная база</small></div>
        <button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-row"><span>Энергия</span><b>${e} / ${state.ship.maxEnergy}</b></div>
      ${bar(state.ship.energy, state.ship.maxEnergy, 'energy')}
      <div class="tp-hint">Клик по соседней клетке — перелёт (${CONFIG.SHIP_MOVE_COST} ⚡).<br>Клик по любой клетке рядом — терраформирование.</div>`;
    rp.classList.add('on');
    $('tpClose').onclick = () => { hidePanels(); SF.render.setSelection(null, state); };
  }

  function showTilePanel(state, tile) {
    const rp = $('tilePanel');
    const def = TILES[tile.type];
    const inRange = SF.state.actionRange(state, tile);
    const isShip = tile.gx === state.ship.gx && tile.gy === state.ship.gy;

    let actionsHtml = '';
    Object.keys(ACTIONS).forEach((key) => {
      const A = ACTIONS[key];
      if (A.from !== '*' && A.from.indexOf(tile.type) < 0) return;
      const affordable = Object.keys(A.cost).every((k) => {
        const have = k === 'energy' ? state.ship.energy : (state.res[k] || 0);
        return have >= A.cost[k];
      });
      const disabled = !inRange || !!tile.work || !affordable;
      actionsHtml += `<button class="act ${disabled ? 'off' : ''}" data-act="${key}" title="${A.hint}">
        <span class="act-i">${A.icon}</span>
        <span class="act-n">${A.name}</span>
        <span class="act-c">${costText(A.cost)} · ${A.turns}х</span>
      </button>`;
    });

    const check = SF.state.canColonize(state);
    const canBuild = !state.colony && check.ok && SF.state.dist(state.ship, tile) <= 1 && TILES[tile.type].walk && state.res.metal >= 30 && state.res.bio >= 15;

    let colonyHtml = '';
    if (!state.colony && SF.state.dist(state.ship, tile) <= 1) {
      colonyHtml = `<button class="btn-colony ${canBuild ? '' : 'off'}" id="btnColony">
        🏙 Основать колонию <small>30 ⛓ · 15 🌿${check.ok ? '' : ' · планета не готова'}</small></button>`;
    }

    rp.innerHTML = `
      <div class="tp-head"><span>${def.icon}</span><div><b>${def.name}</b><small>${tile.gx}, ${tile.gy}</small></div>
        <button class="tp-x" id="tpClose">✕</button></div>
      ${tile.work ? `<div class="tp-work">⏳ ${ACTIONS[tile.work.key].name}: осталось ${tile.work.left} х.
        ${bar(tile.work.total - tile.work.left, tile.work.total, 'work')}</div>` : ''}
      <div class="tp-sec">ТЕРРАФОРМИРОВАНИЕ${inRange ? '' : ' · вне зоны'}</div>
      <div class="acts">${actionsHtml}</div>
      ${colonyHtml}
      ${state.colony ? `<div class="tp-sec">КОЛОНИЯ · ${state.colony.pop} чел.</div>
        <div class="builds">${Object.keys(BUILDINGS).map((k) => {
          const B = BUILDINGS[k];
          return `<button class="act" data-build="${k}"><span class="act-i">${B.icon}</span><span class="act-n">${B.name} ×${state.colony.buildings[k]}</span><span class="act-c">${costText(B.cost)}</span></button>`;
        }).join('')}</div>` : ''}
    `;
    rp.classList.add('on');

    $('tpClose').onclick = () => { hidePanels(); SF.render.setSelection(null, state); };
    rp.querySelectorAll('[data-act]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.doAction(el.getAttribute('data-act')); };
    });
    rp.querySelectorAll('[data-build]').forEach((el) => {
      el.onclick = () => SF.game.buildBuilding(el.getAttribute('data-build'));
    });
    if ($('btnColony')) {
      $('btnColony').onclick = () => { if (canBuild) SF.game.buildColony(); };
    }
  }

  function showColonyPanel(state) {
    showTilePanel(state, state.grid[state.colony.gy][state.colony.gx]);
  }

  /* ---------- экран результата ---------- */

  function renderResult(state) {
    const win = state.result && state.result.win;
    const g = state.galaxy || { planets: {} };
    const done = Object.keys(g.planets).filter((k) => g.planets[k].colonized).length;
    const el = $('screen-result');
    el.className = 'screen active ' + (win ? 'win' : 'lose');
    el.innerHTML = `
      <div class="res-card">
        <div class="res-emoji">${win ? '🌍✨' : '💀'}</div>
        <h2>${win ? 'ПЛАНЕТА КОЛОНИЗИРОВАНА' : 'МИССИЯ ПРОВАЛЕНА'}</h2>
        <p class="res-reason">${state.result ? state.result.reason : ''}</p>
        <div class="res-stats">
          <div><b>${state.planet.name}</b><span>планета</span></div>
          <div><b>${state.turn}</b><span>ходов</span></div>
          <div><b>${state.colony ? state.colony.pop : 0}</b><span>население</span></div>
          <div><b>${Math.round(state.planet.atmo)}/4</b><span>атмосфера</span></div>
          <div><b>${Math.round(state.planet.temp)}K</b><span>температура</span></div>
          <div><b>${done}/${SF.PLANETS.length}</b><span>планет всего</span></div>
        </div>
        <button class="btn-primary" id="btnNext">Дальше →</button>
      </div>`;
    $('btnNext').onclick = () => { SF.game.audio.click(); SF.game.backToGalaxy(); };
  }

  /* ---------- инициализация ---------- */

  function init() {
    $('btnTurn').onclick = () => { SF.game.audio.click(); SF.game.endTurn(); };
    $('camL').onclick = () => SF.render.rotate(-1);
    $('camR').onclick = () => SF.render.rotate(1);
    const back = $('btnBack');
    if (back) back.onclick = () => { SF.game.audio.click(); SF.game.backToGalaxy(); };

    root.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        if (SF.game.state && SF.game.state.screen === 'mission') {
          e.preventDefault();
          SF.game.endTurn();
        }
      }
    });
  }

  SF.ui = {
    init, showScreen, renderGalaxy, syncMission,
    showTilePanel, showShipPanel, showColonyPanel, hidePanels,
    renderResult, toast, bar, costText,
    get currentScreen() { return currentScreen; }
  };
})(window);
