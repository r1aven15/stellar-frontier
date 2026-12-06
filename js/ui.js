/* ============================================================
   Stellar Frontier: Exodus — интерфейс (DOM)
   Экраны, панели, тултипы, тосты. Без игровой логики.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS, BUILDINGS, ATMOSPHERES, FACTIONS } = SF;

  const $ = (id) => document.getElementById(id);
  const RES_ICON = { energy: '⚡', metal: '⛓', bio: '🌿', sci: '🔬' };

  let currentScreen = 'galaxy';
  let panelMini = false;
  let panelTouched = false;

  /* ---------- утилиты ---------- */

  function costText(cost) {
    return Object.keys(cost).map((k) => (RES_ICON[k] || '') + cost[k]).join(' ');
  }

  function bar(value, max, cls) {
    const pct = Math.max(0, Math.min(100, (value / max) * 100));
    return '<div class="bar ' + (cls || '') + '"><i style="width:' + pct + '%"></i></div>';
  }

  function showScreen(name) {
    // Любой переход с экрана полёта гасит его игровой цикл.
    if (name !== 'flight' && SF.flight && SF.flight.isOpen()) SF.flight.close();
    currentScreen = name;
    ['galaxy', 'mission', 'flight', 'result'].forEach((s) => {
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
    setTimeout(() => el.classList.add('out'), 2200);
    setTimeout(() => el.remove(), 2700);
  }

  function setTurnBusy(busy) {
    const b = $('btnTurn');
    if (!b) return;
    b.disabled = !!busy;
    b.classList.toggle('busy', !!busy);
    b.innerHTML = busy ? 'Ход соперников…' : 'Следующий ход <kbd>␣</kbd>';
  }

  function setAIBanner(on, text) {
    const el = $('aiBanner');
    if (!el) return;
    el.style.display = on ? 'flex' : 'none';
    if (text) $('aiBannerText').textContent = text;
  }

  /* ---------- галактика ---------- */

  function renderGalaxy(state) {
    const g = state.galaxy;
    const list = $('planetList');
    if (!list) return;
    const done = Object.keys(g.planets).filter((k) => g.planets[k].colonized).length;

    list.innerHTML = SF.PLANETS.map((p, i) => {
      const st = g.planets[p.id] || {};
      const atmoCls = p.atmo >= 3 ? 'ok' : p.atmo >= 2 ? 'mid' : 'bad';
      return `
        <button class="planet-card ${st.colonized ? 'done' : ''}" data-planet="${p.id}" style="--i:${i}">
          <div class="pc-top">
            <span class="pc-icon">${p.icon}</span>
            <span class="pc-name">${p.name}</span>
            ${st.colonized ? `<span class="pc-badge">✔ ${st.levelName || 'колония'}</span>` : ''}
            ${st.rival && !st.colonized ? '<span class="pc-badge rival">⚑ ' + st.rival + '</span>' : ''}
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
          <div class="pc-go">${st.colonized ? `Вернуться · ${st.score || 0} очков` : '🚀 Лететь на планету'} →</div>
        </button>`;
    }).join('');

    list.querySelectorAll('[data-planet]').forEach((el) => {
      el.addEventListener('click', () => {
        SF.game.audio.click();
        const id = el.getAttribute('data-planet');
        const pend = SF.game.state && SF.game.state.pendingMission;
        if (pend && pend.planetId === id) { SF.game.continueMission(); return; }
        SF.game.startFlight(id);
      });
    });

    const prog = $('galaxyProgress');
    if (prog) prog.innerHTML = '<b>' + done + '</b> / ' + SF.PLANETS.length + ' планет колонизировано';

    const ship = $('galaxyShip');
    if (ship) {
      const sh = g.ship || { engine: 0, magnet: 0, cargo: 0, shield: 0 };
      const lvls = (sh.engine || 0) + (sh.magnet || 0) + (sh.cargo || 0) + (sh.shield || 0);
      ship.innerHTML = '💎 ' + (g.crystals || 0) + ' · 🚀 ур. ' + lvls + '/24';
    }

    const res = $('galaxyReserve');
    if (res) {
      const r = g.reserve || { metal: 0, bio: 0, sci: 0, techs: [] };
      const has = r.metal || r.bio || r.sci || (r.techs && r.techs.length);
      res.style.display = has ? 'inline-flex' : 'none';
      if (has) {
        res.innerHTML = '🧳 Резерв флота: ⛓' + r.metal + ' 🌿' + r.bio + ' 🔬' + r.sci +
          (r.techs && r.techs.length ? ' · 🧠 ' + r.techs.length + ' тех.' : '');
      }
    }

    const cont = $('btnContinue');
    if (cont) {
      const has = !!(state.pendingMission);
      cont.style.display = has ? 'inline-flex' : 'none';
      cont.onclick = () => { SF.game.audio.click(); SF.game.continueMission(); };
    }
  }

  /* ---------- миссия ---------- */

  function syncMission(state) {
    const p = state.planet;
    $('hudEnergy').textContent = Math.round(state.ship.energy);
    $('hudMetal').textContent = Math.round(state.res.metal);
    $('hudBio').textContent = Math.round(state.res.bio);
    $('hudSci').textContent = Math.round(state.res.sci);
    $('hudTurn').textContent = state.turn;

    const ratio = SF.fog.exploredRatio(state);
    $('hudFog').style.display = 'flex';
    $('hudFogVal').textContent = Math.round(ratio * 100) + '%';

    const check = SF.state.canColonize(state);
    const atmoName = ATMOSPHERES[Math.max(0, Math.min(4, Math.floor(p.atmo)))];
    const tempPct = Math.max(0, Math.min(100, ((p.temp - 150) / 350) * 100));
    const targetPct = Math.max(0, Math.min(100, ((CONFIG.TARGET_TEMP - 150) / 350) * 100));
    const techs = (state.techs || []).length;

    const rivals = state.factions.map((f) => {
      const alive = f.pop > 0;
      const fp = SF.state.factionPop(f);
      if (f.defeated) {
        return `<div class="obj-row rival dead">
          <span><i class="fdot" style="background:${f.css || '#fff'}"></i>${f.short}</span>
          <b>повержена</b></div>`;
      }
      const rel = SF.state.relationLabel(f.relation || 40);
      return `<div class="obj-row rival">
        <span><i class="fdot" style="background:${f.css || '#fff'}"></i>${f.short}</span>
        <b>${f.hostile ? '⚔ ' + rel : rel} · ${fp.toFixed(0)}</b></div>`;
    }).join('');

    const body = `
      <div class="pp-row"><span>Атмосфера</span><b class="${check.atmoOk ? 'ok' : ''}">${atmoName}</b></div>
      <div class="bar-seg">${[0, 1, 2, 3, 4].map((i) => `<i class="${p.atmo >= i + 0.5 ? 'on' : ''}"></i>`).join('')}</div>
      <div class="pp-row"><span>Температура</span><b class="${check.tempOk ? 'ok' : ''}">${Math.round(p.temp)}K</b></div>
      <div class="bar temp"><i style="width:${tempPct}%"></i><s style="left:${targetPct}%"></s></div>
      <div class="pp-row"><span>Радиация</span><b class="${check.radOk ? 'ok' : 'bad'}">${Math.round(p.rad)}</b></div>
      ${bar(p.rad, 100, 'rad')}
      <div class="pp-row"><span>Вода</span><b>${p.water} гекс.</b></div>
      <div class="pp-goal ${check.ok ? 'ready' : ''}">
        ${check.ok ? '✅ Планета готова к колонизации'
          : '⛔ ' + [!check.atmoOk ? 'нужна пригодная атмосфера' : '', !check.tempOk ? 'температура ±30K' : '', !check.radOk ? 'радиация < 45' : ''].filter(Boolean).join(' · ')}
      </div>
      <div class="pp-obj">
        <div class="obj-row"><span>Освоение</span><b class="${SF.state.totalPop(state) >= CONFIG.COLONY_POP_GOAL ? 'ok' : ''}">${SF.state.totalPop(state) >= CONFIG.COLONY_POP_GOAL ? "планета освоена ✓" : SF.state.totalPop(state) + " / " + CONFIG.COLONY_POP_GOAL}</b></div>
        ${state.colony ? `<div class="obj-row"><span>Всего людей</span><b class="ok">${SF.state.totalPop(state)} чел.</b></div>` : ''}
        ${(state.outposts || []).length ? `<div class="obj-row"><span>Поселений</span><b>${1 + state.outposts.length}</b></div>` : ''}
        ${(state.units || []).length ? `<div class="obj-row"><span>Юнитов</span><b>${state.units.length}</b></div>` : ''}
        <div class="obj-row"><span>Развитие</span><b class="ok">${SF.state.levelInfo(state).name}</b></div>
        <div class="lvl-bar"><i style="width:${Math.round(SF.state.levelInfo(state).progress * 100)}%"></i></div>
        <div class="obj-row sub"><span>очки развития</span><b>${SF.state.levelInfo(state).score}${SF.state.levelInfo(state).next ? ' / ' + SF.state.levelInfo(state).next.score : ''}</b></div>
        ${state.colony ? `<div class="obj-row"><span>Прочность</span><b>${state.colonyHp || 100}%</b></div>` : ''}
        ${(() => {
          const sp = SF.state.spaceportInfo(state);
          const st = sp.built ? 'готов' : sp.reasons.length ? 'не готов' : 'можно строить';
          const sub = sp.built ? 'летите к другой планете!'
            : sp.reasons.length ? 'нужно: ' + sp.reasons.join(', ') : 'всё готово — стройте';
          return `<div class="goal-row"><div class="gr-top"><span>🚀 Космодром</span><b class="${sp.built ? 'ok' : ''}">${st}</b></div>
            <div class="gr-sub">${sub}</div></div>`;
        })()}
        <div class="obj-sep">СОПЕРНИКИ</div>
        ${rivals}
        <div class="obj-row"><span>Технологии</span><b>${techs}/${(SF.TECHS || []).length}</b></div>
      </div>`;

    const chips = `
      <span class="chip ${check.atmoOk ? 'ok' : 'mid'}">🌫 ${atmoName}</span>
      <span class="chip ${check.tempOk ? 'ok' : 'mid'}">🌡 ${Math.round(p.temp)}K</span>
      <span class="chip ${check.radOk ? 'ok' : 'bad'}">☢ ${Math.round(p.rad)}</span>`;

    const panel = $('planetPanel');
    panel.classList.toggle('mini', panelMini);
    panel.innerHTML = `
      <div class="pp-head">
        <span class="pp-icon">${p.icon}</span>
        <div class="pp-title">
          <div class="pp-name">${p.name}</div>
          <div class="pp-tag">${p.tag}</div>
        </div>
        <button class="pp-toggle" id="ppToggle">${panelMini ? '▸' : '▾'}</button>
      </div>
      <div class="pp-chips">${chips}</div>
      <div class="pp-body">${body}</div>`;

    $('ppToggle').onclick = () => {
      panelMini = !panelMini;
      panelTouched = true;
      panel.classList.toggle('mini', panelMini);
      $('ppToggle').textContent = panelMini ? '▸' : '▾';
    };

    renderLog(state);
  }

  function renderLog(state) {
    const log = $('log');
    if (!log) return;
    log.innerHTML = state.log.slice(0, 7).map((l, i) => {
      const text = typeof l === 'string' ? l : l.text;
      const cls = FACTIONS.some((f) => text.indexOf(f.short) === 0) ? 'faction' : '';
      return '<div class="log-line ' + cls + '" style="opacity:' + (1 - i * 0.12) + '">' + text + '</div>';
    }).join('');
  }

  /* ---------- панели ---------- */

  function hidePanels() {
    const rp = $('tilePanel');
    if (rp) { rp.classList.remove('on'); rp.innerHTML = ''; }
  }

  /** Панель гекса/юнита: свёрнута или нет (запоминается между выборами). */
  let tileMini = root.innerWidth < 760;

  /** Кнопка «свернуть/развернуть» в шапке панели. */
  function panelToggleHtml() {
    return `<button class="tp-min" id="tpMin" title="Свернуть/развернуть">${tileMini ? '▸' : '▾'}</button>`;
  }

  function bindPanelToggle(rp) {
    rp.classList.toggle('mini', tileMini);
    const btn = $('tpMin');
    if (btn) {
      btn.onclick = () => {
        tileMini = !tileMini;
        rp.classList.toggle('mini', tileMini);
        btn.textContent = tileMini ? '▸' : '▾';
        SF.game.audio.click();
      };
    }
  }

  function showShipPanel(state) {
    const rp = $('tilePanel');
    const e = Math.round(state.ship.energy);
    const aiCol = state.factions.find((f) => f.colony && f.colony.col === state.ship.col && f.colony.row === state.ship.row);
    rp.innerHTML = `
      <div class="tp-head"><span>🚀</span><div><b>Корабль «Ковчег»</b><small>мобильная база</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">
        <div class="tp-row"><span>Энергия</span><b>${e} / ${state.ship.maxEnergy}</b></div>
        ${bar(state.ship.energy, state.ship.maxEnergy, 'energy')}
        <div class="tp-hint">Клик по соседнему гексу — перелёт (${CONFIG.SHIP_MOVE_COST} ⚡).<br>
        Клик по гексу в радиусе 2 — терраформирование.<br>
        Обзор: ${CONFIG.SHIP_VISION} гекса.</div>
      </div>`;
    rp.classList.add('on');
    bindPanelToggle(rp);
    $('tpClose').onclick = () => { hidePanels(); SF.render3d.setSelection(state, null); };
  }

  function showTilePanel(state, tile) {
    const rp = $('tilePanel');
    const def = TILES[tile.type];
    const inRange = SF.state.actionRange(state, tile);
    const fog = state.fog[SF.state.idx(tile.col, tile.row)];

    let workHtml = '';
    if (tile.work) {
      const A = ACTIONS[tile.work.key];
      workHtml = `<div class="tp-work">⏳ ${A.name}: осталось ${tile.work.left} х.
        ${bar(tile.work.total - tile.work.left, tile.work.total, 'work')}</div>`;
    }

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
    const isColonyTile = state.colony && state.colony.col === tile.col && state.colony.row === tile.row;
    const canBuild = !state.colony && check.ok && H(tile) <= 1 && TILES[tile.type].walk &&
      state.res.metal >= 30 && state.res.bio >= 15;

    let colonyHtml = '';
    if (!state.colony && check.ok && H(tile) <= 1 && TILES[tile.type].walk) {
      colonyHtml = `<button class="btn-colony ${canBuild ? '' : 'off'}" id="btnColony">
        🏙 Основать колонию <small>30 ⛓ · 15 🌿</small></button>`;
    }

    const rivalHere = state.factions.find((f) => f.colony && f.colony.col === tile.col && f.colony.row === tile.row);
    const rivalShip = state.factions.find((f) => f.ship.col === tile.col && f.ship.row === tile.row);

    let rivalHtml = '';
    if (rivalHere) rivalHtml = `<div class="tp-sec" style="color:${rivalHere.css}">⚑ КОЛОНИЯ «${rivalHere.short.toUpperCase()}» · ${rivalHere.pop.toFixed(1)} чел.</div>`;
    if (rivalShip && fog === 2) rivalHtml += `<div class="tp-sec" style="color:${rivalShip.css}">🚀 КОРАБЛЬ «${rivalShip.short.toUpperCase()}»</div>`;

    rp.innerHTML = `
      <div class="tp-head"><span>${def.icon}</span><div><b>${def.name}</b><small>${tile.col}, ${tile.row}${fog === 0 ? ' · не разведано' : ''}</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">
      ${workHtml}
      ${rivalHtml}
      ${isColonyTile ? spaceportHtml(state) : ''}
      <div class="tp-sec">ТЕРРАФОРМИРОВАНИЕ${inRange ? '' : ' · вне зоны'}</div>
      <div class="acts">${actionsHtml}</div>
      ${colonyHtml}
      ${isColonyTile ? `<div class="tp-sec">НАЙМ ЮНИТОВ</div>
        <div class="acts">${Object.keys(SF.UNITS).map((k) => {
          const U = SF.UNITS[k];
          const can = Object.keys(U.cost).every((r) => (state.res[r] || 0) >= U.cost[r]);
          return `<button class="act ${can ? '' : 'off'}" data-hire="${k}" title="${U.desc}">
            <span class="act-i">${U.icon}</span><span class="act-n">${U.name}</span>
            <span class="act-c">${costText(U.cost)}</span></button>`;
        }).join('')}</div>
        <div class="tp-sec">КОЛОНИЯ · ${state.colony.pop} / ${SF.state.popCap(state)} чел.</div>
        <div class="builds">${Object.keys(BUILDINGS).filter((k) => k !== 'spaceport').map((k) => {
          const B = BUILDINGS[k];
          return `<button class="act" data-build="${k}" title="${B.desc}"><span class="act-i">${B.icon}</span>
            <span class="act-n">${B.name} ×${state.colony.buildings[k] || 0}</span>
            <span class="act-c">${costText(SF.state.buildingCost(state, k))}</span></button>`;
        }).join('')}</div>` : ''}
      </div>
    `;
    rp.classList.add('on');
    bindPanelToggle(rp);

    if ($('btnLaunch')) $('btnLaunch').onclick = () => { SF.game.audio.click(); showFlight(state); };
    $('tpClose').onclick = () => { hidePanels(); SF.render3d.setSelection(state, null); };
    rp.querySelectorAll('[data-act]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.doAction(el.getAttribute('data-act')); };
    });
    rp.querySelectorAll('[data-build]').forEach((el) => {
      el.onclick = () => SF.game.buildBuilding(el.getAttribute('data-build'));
    });
    rp.querySelectorAll('[data-hire]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.hireUnit(el.getAttribute('data-hire')); };
    });
    if ($('btnColony')) $('btnColony').onclick = () => { if (canBuild) SF.game.buildColony(); };
  }

  /** Блок космодрома в панели колонии. */
  function spaceportHtml(state) {
    const info = SF.state.spaceportInfo(state);
    if (info.built) {
      return `<div class="tp-sec ok">🚀 КОСМОДРОМ ГОТОВ</div>
        <button class="act launch" id="btnLaunch"><span class="act-i">🚀</span>
          <span class="act-n">Лететь к другой планете</span><span class="act-c">резерв 35%</span></button>
        <div class="tp-hint">Возьмите с собой 35% металла и биомассы, 50% науки и все технологии.</div>`;
    }
    const blocked = !info.levelOk || !info.techOk;
    return `<div class="tp-sec">🚀 КОСМОДРОМ · цель игры</div>
      <button class="act ${blocked ? 'off' : ''}" data-build="spaceport" title="${BUILDINGS.spaceport.desc}">
        <span class="act-i">🚀</span><span class="act-n">Космодром</span>
        <span class="act-c">${costText(info.cost)}</span></button>
      <div class="tp-hint">${info.reasons.length ? 'Требуется: ' + info.reasons.join(' · ') : 'Всё готово — стройте и летите!'}</div>`;
  }

  /** Выбор планеты для перелёта. */
  function showFlight(state) {
    const modal = $('flightModal');
    if (!modal) return;
    const g = state.galaxy || { planets: {} };
    const SP = SF.CONFIG.SPACEPORT;
    const res = {
      metal: Math.floor((state.res.metal || 0) * SP.carry.metal),
      bio: Math.floor((state.res.bio || 0) * SP.carry.bio),
      sci: Math.floor((state.res.sci || 0) * SP.carry.sci)
    };
    const cards = SF.PLANETS.map((p) => {
      const rec = g.planets[p.id] || {};
      const here = p.id === state.planetId;
      const done = rec.colonized;
      return `<button class="fly-card ${here ? 'here' : ''} ${done ? 'done' : ''}" data-fly="${p.id}" ${here ? 'disabled' : ''}>
        <div class="fc-top"><span class="fc-icon">${p.icon}</span><b>${p.name}</b>
          ${here ? '<span class="fc-badge">вы здесь</span>' : done ? `<span class="fc-badge ok">✔ ${rec.levelName || 'освоена'}</span>` : '<span class="fc-badge">новая</span>'}</div>
        <div class="fc-tag">${p.tag}</div>
        <div class="pc-stats">
          <span class="chip ${p.atmo >= 3 ? 'ok' : p.atmo >= 2 ? 'mid' : 'bad'}">🌫 ${ATMOSPHERES[p.atmo]}</span>
          <span class="chip">🌡 ${p.temp}K</span>
          <span class="chip ${p.rad > 50 ? 'bad' : p.rad > 30 ? 'mid' : 'ok'}">☢ ${p.rad}</span>
        </div>
        ${done && rec.score ? `<div class="fc-rec">лучший результат: ${rec.levelName} · ${rec.score} очков</div>` : ''}
      </button>`;
    }).join('');

    modal.innerHTML = `<div class="modal-card wide">
      <div class="modal-head"><h3>🚀 Перелёт</h3><button class="modal-x" id="flyClose">✕</button></div>
      <p class="modal-sub">С собой: ⛓ ${res.metal} · 🌿 ${res.bio} · 🔬 ${res.sci} · 🧠 ${(state.techs || []).length} тех.
      Планета останется освоенной — туда можно вернуться.</p>
      <div class="fly-grid">${cards}</div>
    </div>`;
    modal.classList.add('on');
    $('flyClose').onclick = () => { modal.classList.remove('on'); SF.game.audio.click(); };
    modal.querySelectorAll('[data-fly]').forEach((el) => {
      el.onclick = () => SF.game.launchTo(el.getAttribute('data-fly'));
    });
  }

  function closeFlight() {
    const modal = $('flightModal');
    if (modal) modal.classList.remove('on');
  }

  /** Панель выбранного юнита: движение, постройки, основание поселения. */
  /** Панель поселения, основанного колонистом. */
  function showOutpostPanel(state, o) {
    const rp = $('tilePanel');
    if (!rp || !o) return;
    const info = SF.state.outpostInfo(state, o);
    const tile = SF.state.tileAt(state, o.col, o.row);
    const W = SF.UNITS.worker;
    const canHire = Object.keys(W.cost).every((r) => (state.res[r] || 0) >= W.cost[r]);
    const pct = info.maxed ? 100 : Math.min(100, Math.round((info.food / info.need) * 100));
    const resName = info.res === 'metal' ? 'металл' : info.res === 'bio' ? 'биомасса' : 'наука';

    rp.innerHTML = `
      <div class="tp-head"><span>🏘</span>
        <div><b>Поселение</b><small>гекс ${o.col}, ${o.row}${tile ? ' · ' + SF.TILES[tile.type].name : ''}</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">
        <div class="op-stats">
          <div><b>${o.pop || 1}</b><span>жителей</span></div>
          <div><b>${info.focusIcon} +${info.output}</b><span>${resName} / ход</span></div>
        </div>
        <div class="op-grow">
          <div class="op-grow-top">
            <span>${info.maxed ? 'Население на максимуме' : 'Рост: ' + info.food + ' / ' + info.need + ' (+' + info.foodPerTurn + '/ход)'}</span>
            <small>${info.maxed ? info.cap + '/' + info.cap : (o.pop || 1) + '/' + info.cap}</small>
          </div>
          <div class="op-bar"><i style="width:${pct}%"></i></div>
        </div>
        <div class="tp-sec">СПЕЦИАЛИЗАЦИЯ</div>
        <div class="acts op-focus">${Object.keys(SF.state.OUTPOST_FOCUS).map((k) => {
          const F = SF.state.OUTPOST_FOCUS[k];
          return `<button class="act ${k === info.focus ? 'on' : ''}" data-focus="${k}">
            <span class="act-i">${F.icon}</span><span class="act-n">${F.name}</span></button>`;
        }).join('')}</div>
        <div class="tp-sec">НАСЕЛЕНИЕ</div>
        <button class="act ${canHire ? '' : 'off'}" data-op-hire="worker">
          <span class="act-i">${W.icon}</span><span class="act-n">${W.name}</span>
          <span class="act-c">${costText(W.cost)}</span></button>
        <div class="tp-hint">Поселение растит жителей само и даёт ресурсы каждый ход. Рабочий выходит на соседний свободный гекс.</div>
      </div>`;
    rp.classList.add('on');
    tileMini = false;   // панель управления поселением всегда раскрыта
    bindPanelToggle(rp);

    $('tpClose').onclick = () => { hidePanels(); SF.render3d.setSelection(state, null); };
    rp.querySelectorAll('[data-focus]').forEach((el) => {
      el.onclick = () => SF.game.setOutpostFocus(o, el.getAttribute('data-focus'));
    });
    rp.querySelectorAll('[data-op-hire]').forEach((el) => {
      el.onclick = () => {
        if (el.classList.contains('off')) { SF.ui.toast('Не хватает ресурсов', 'warn'); SF.game.audio.error(); return; }
        SF.game.hireUnitAt(o, el.getAttribute('data-op-hire'));
      };
    });
  }

  function showUnitPanel(state, unit) {
    let canFound = false;
    let foundWhy = '';
    const U = SF.UNITS[unit.type];
    const tile = SF.state.tileAt(state, unit.col, unit.row);
    const rp = $('tilePanel');
    if (!rp || !tile) return;

    let body = '';
    if (unit.type === 'worker') {
      const options = Object.keys(SF.IMPROVEMENTS).filter((k) => {
        const I = SF.IMPROVEMENTS[k];
        return I.on === '*' || I.on.indexOf(tile.type) >= 0;
      });
      body = `<div class="tp-sec">ПОСТРОЙКИ НА ЭТОМ ГЕКСЕ</div>
        <div class="acts">${options.map((k) => {
          const I = SF.IMPROVEMENTS[k];
          const afford = Object.keys(I.cost).every((r) => (state.res[r] || 0) >= I.cost[r]);
          const busy = !!tile.improve;
          const off = busy || unit.moves <= 0 || !afford;
          return `<button class="act ${off ? 'off' : ''}" data-improve="${k}" title="${I.desc}">
            <span class="act-i">${I.icon}</span><span class="act-n">${I.name}</span>
            <span class="act-c">${costText(I.cost)} · ${I.turns}х</span></button>`;
        }).join('')}</div>`;
      if (tile.improve) {
        const I = SF.IMPROVEMENTS[tile.improve.key];
        body += `<div class="tp-work">${I.icon} ${I.name}: ${tile.improve.done ? 'готово' : 'осталось ' + tile.improve.left + ' х.'}</div>`;
      } else {
        body += `<div class="tp-hint">Рабочий строит только на своём гексе. Двигайте его по подсвеченным клеткам.</div>`;
      }
    } else if (unit.type === 'trooper') {
      const targets = SF.state.attackTargets(state, unit);
      body = `<div class="tp-sec">ЦЕЛИ РЯДОМ</div>
        <div class="acts">${targets.length ? targets.map((t, i) => {
          const hp = t.kind === 'colony' ? (t.faction.colony.hp || 20) : (t.faction.ship.hp || 14);
          const max = t.kind === 'colony' ? 20 : 14;
          return `<button class="act danger" data-atk="${i}">
            <span class="act-i">${t.kind === 'colony' ? '🏙' : '🚀'}</span>
            <span class="act-n">${t.kind === 'colony' ? 'Колония' : 'Корабль'} ${t.faction.short}</span>
            <span class="act-c">${hp}/${max} ❤</span></button>`;
        }).join('') : '<div class="tp-hint">Рядом нет целей. Подведи штурмовика к кораблю или колонии соперника.</div>'}</div>
        <div class="tp-hint">Урон ${unit.atk}. Атака тратит ход юнита.</div>`;
    } else {
      const near = SF.state.settlements(state).some((s) => SF.hex.distance(s, tile) < CONFIG.SETTLEMENT_MIN_DIST);
      canFound = SF.TILES[tile.type].walk && !near && !!state.colony;
      foundWhy = !state.colony ? 'сначала основайте колонию'
        : near ? 'слишком близко к поселению' : !SF.TILES[tile.type].walk ? 'здесь нельзя строить' : '';
      body = `<div class="tp-sec">ОСНОВАНИЕ ПОСЕЛЕНИЯ</div>
        <button class="btn-colony ${canFound ? '' : 'off'}" id="btnFound">
          🏘 Основать здесь <small>${canFound ? 'новое поселение' : foundWhy}</small>
        </button>
        <div class="tp-hint">Новое поселение даёт +1 к общему населению сразу и растёт само. Отойдите от столицы минимум на ${CONFIG.SETTLEMENT_MIN_DIST} гекса.</div>`;
    }

    rp.innerHTML = `
      <div class="tp-head"><span>${U.icon}</span>
        <div><b>${U.name}</b><small>ходов: ${unit.moves} / ${unit.maxMoves} · гекс ${unit.col}, ${unit.row}</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">${body}</div>`;
    rp.classList.add('on');
    bindPanelToggle(rp);

    $('tpClose').onclick = () => {
      hidePanels();
      SF.render3d.setSelection(state, null);
      SF.render3d.clearRange();
    };
    rp.querySelectorAll('[data-improve]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.buildImprove(el.getAttribute('data-improve')); };
    });
    rp.querySelectorAll('[data-atk]').forEach((el) => {
      el.onclick = () => {
        const tgs = SF.state.attackTargets(state, unit);
        const tg = tgs[+el.getAttribute('data-atk')];
        if (tg) SF.game.doAttack(tg);
      };
    });
    if ($('btnFound')) {
      $('btnFound').onclick = () => {
        if (canFound) SF.game.foundOutpost();
        else { SF.ui.toast('Нельзя основать: ' + foundWhy, 'warn'); SF.game.audio.error(); }
      };
    }
  }

  /** расстояние до корабля (короткая обёртка) */
  function H(tile) { return SF.hex.distance(SF.game.state.ship, tile); }

  /* ---------- технологии ---------- */

  function openTech(state) {
    const modal = $('techModal');
    if (!modal) return;
    const techs = state.techs || [];
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head">
          <h3>🔬 НАУЧНЫЕ РАЗРАБОТКИ</h3>
          <span class="sci-pill">${Math.round(state.res.sci)} 🔬</span>
          <button class="tp-x" id="techClose">✕</button>
        </div>
        <div class="tech-tree">
          ${Object.keys(SF.TECH_BRANCHES).map((br) => {
            const B = SF.TECH_BRANCHES[br];
            const nodes = SF.TECHS.filter((t) => t.branch === br).sort((a, b) => a.tier - b.tier);
            return `<div class="tt-branch">
              <div class="tt-head">${B.icon} ${B.name}</div>
              <div class="tt-nodes">${nodes.map((t) => {
                const owned = techs.indexOf(t.id) >= 0;
                const open = SF.state.techAvailable(state, t.id);
                const can = open && !owned && state.res.sci >= t.cost;
                const reqNames = (t.req || []).filter((r) => techs.indexOf(r) < 0)
                  .map((r) => SF.state.techById(r).name).join(', ');
                return `<div class="tt-node ${owned ? 'owned' : open ? 'open' : 'locked'}" title="${t.desc}">
                  <div class="tt-ico">${t.icon}</div>
                  <div class="tt-name">${t.name}</div>
                  <div class="tt-desc">${t.desc}</div>
                  ${owned ? '<span class="tt-state">✓ изучено</span>'
                    : open ? `<button class="tt-buy ${can ? '' : 'off'}" data-tech="${t.id}">${t.cost} 🔬</button>`
                    : `<span class="tt-state lock">🔒 ${reqNames}</span>`}
                </div>`;
              }).join('')}</div>
            </div>`;
          }).join('')}
        </div>
        <div class="modal-foot">Наука приходит от лабораторий и событий. Дерево из 15 технологий: открывайте узлы слева направо. Изученное сохраняется при перелёте на другую планету.</div>
      </div>`;
    modal.classList.add('on');
    $('techClose').onclick = closeTech;
    modal.querySelectorAll('[data-tech]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.researchTech(el.getAttribute('data-tech')); };
    });
  }

  function closeTech() {
    const modal = $('techModal');
    if (modal) modal.classList.remove('on');
  }

  function hideResult() {
    showScreen('mission');
  }

  /* ---------- дипломатия ---------- */

  function showDiplomacy(state) {
    const modal = $('diploModal');
    if (!modal) return;
    const rows = state.factions.map((f) => {
      const rel = f.relation || 40;
      const dead = f.defeated;
      return `<div class="diplo-row ${dead ? 'dead' : ''}">
        <div class="diplo-head">
          <i class="fdot" style="background:${f.css || '#fff'}"></i>
          <b>${f.name}</b>
          <span class="diplo-rel">${dead ? 'повержена' : SF.state.relationLabel(rel) + ' · ' + Math.round(rel)}</span>
        </div>
        <div class="diplo-bar"><i style="width:${rel}%;background:${rel >= 55 ? '#5ce08a' : rel >= 35 ? '#59e0ff' : '#ff6a6a'}"></i></div>
        ${dead ? '' : `<div class="diplo-acts">
          <button data-dip="pact" data-fid="${f.id}" ${f.pact ? 'disabled' : ''}>🤝 Пакт <small>30 ⛓</small></button>
          <button data-dip="gift" data-fid="${f.id}">🎁 Подарок <small>25 🌿</small></button>
          <button data-dip="tech" data-fid="${f.id}">📡 Обмен <small>45 🔬</small></button>
          <button data-dip="war" data-fid="${f.id}" class="danger">⚔️ Война</button>
        </div>
        <div class="diplo-trade-title">ТОРГОВЛЯ${f.hostile ? ' · недоступна: война' : ''}</div>
        <div class="diplo-trade">
          ${['metal_bio', 'bio_metal', 'sci_gem'].map((k) => {
            const t = SF.state.tradeInfo(state, f, k);
            if (!t) return '';
            const ic = { metal: '⛓', bio: '🌿', sci: '🔬', crystals: '💎' };
            return `<button data-dip="trade_${k}" data-fid="${f.id}" ${t.can ? '' : 'disabled'}>
              ${ic[t.from]}${t.amount} → ${ic[t.to]}<b>${t.gain}</b></button>`;
          }).join('')}
        </div>`}
      </div>`;
    }).join('');

    modal.innerHTML = `<div class="modal-card">
      <div class="modal-head"><h3>📡 Связь с фракциями</h3><button class="modal-x" id="diploClose">✕</button></div>
      <p class="modal-sub">Торговый пакт даёт +2 ⛓ каждый ход. Враждебные фракции совершают набеги.</p>
      ${rows}
    </div>`;
    modal.classList.add('on');
    $('diploClose').onclick = () => { modal.classList.remove('on'); SF.game.audio.click(); };
    modal.querySelectorAll('[data-dip]').forEach((el) => {
      el.onclick = () => SF.game.diplomacy(el.getAttribute('data-fid'), el.getAttribute('data-dip'));
    });
  }

  function closeDiplomacy() {
    const modal = $('diploModal');
    if (modal) modal.classList.remove('on');
  }

  /* ---------- результат ---------- */

  function renderResult(state) {
    const win = state.result && state.result.win;
    const g = state.galaxy || { planets: {} };
    const done = Object.keys(g.planets).filter((k) => g.planets[k].colonized).length;
    const rival = state.factions.find((f) => !f.defeated && f.hostile);
    const endless = !!(state.result && state.result.endless);
    const el = $('screen-result');
    el.className = 'screen active ' + (win ? 'win' : 'lose');
    el.innerHTML = `
      <div class="res-card">
        <div class="res-emoji">${win ? '🌍✨' : '💀'}</div>
        <h2>${win ? 'ПЛАНЕТА ВАША' : 'МИССИЯ ПРОВАЛЕНА'}</h2>
        <p class="res-reason">${state.result ? state.result.reason : ''}</p>
        <div class="res-stats">
          <div><b>${state.planet.name}</b><span>планета</span></div>
          <div><b>${state.turn}</b><span>ходов</span></div>
          <div><b>${state.colony ? state.colony.pop : 0}</b><span>население</span></div>
          <div><b>${Math.round(state.planet.atmo)}/4</b><span>атмосфера</span></div>
          <div><b>${(state.techs || []).length}</b><span>технологий</span></div>
          <div><b>${done}/${SF.PLANETS.length}</b><span>планет всего</span></div>
        </div>
        ${rival ? `<p class="res-reason" style="color:${rival.css}">⚑ Враждебная фракция: ${rival.name}</p>` : ''}
        <div class="res-btns">
          ${endless ? '<button class="btn-primary" id="btnEndless">Продолжить развитие →</button>' : ''}
          <button class="btn-ghost" id="btnNext">${endless ? 'В галактику' : 'Дальше →'}</button>
        </div>
      </div>`;
    if ($('btnEndless')) {
      $('btnEndless').onclick = () => { SF.game.audio.click(); SF.game.continueEndless(); };
    }
    $('btnNext').onclick = () => { SF.game.audio.click(); SF.game.backToGalaxy(); };
  }

  /* ---------- init ---------- */

  function init() {
    $('btnTurn').onclick = () => { SF.game.audio.click(); SF.game.endTurn(); };
    $('camL').onclick = () => SF.camera.rotate(-1);
    $('camR').onclick = () => SF.camera.rotate(1);
    $('btnTech').onclick = () => { SF.game.audio.click(); openTech(SF.game.state); };
    const diploBtn = $('btnDiplo');
    if (diploBtn) diploBtn.onclick = () => { SF.game.audio.click(); showDiplomacy(SF.game.state); };
    $('btnBack').onclick = () => { SF.game.audio.click(); SF.game.backToGalaxy(); };

    const follow = $('btnFollow');
    if (follow) {
      const paint = () => {
        follow.classList.toggle('on', SF.game.followAI);
        follow.title = SF.game.followAI ? 'Камера следит за соперниками (вкл)' : 'Камера следит за соперниками (выкл)';
      };
      paint();
      follow.onclick = () => { SF.game.setFollowAI(!SF.game.followAI); paint(); SF.game.audio.click(); };
    }

    if (root.innerWidth < 760) panelMini = true;

    root.addEventListener('resize', () => {
      if (panelTouched) return;
      panelMini = root.innerWidth < 760;
      if (SF.game.state && SF.game.state.screen === 'mission') syncMission(SF.game.state);
    });

    root.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.key === 'Enter') {
        if (SF.game.state && SF.game.state.screen === 'mission') {
          e.preventDefault();
          SF.game.endTurn();
        }
      }
      if (e.key === 'Escape') { closeTech(); hidePanels(); }
    });
  }

  SF.ui = {
    showOutpostPanel,
    init, showScreen, renderGalaxy, syncMission, renderLog,
    showTilePanel, showShipPanel, showUnitPanel, hidePanels, showResult: renderResult,
    showDiplomacy, closeDiplomacy, hideResult, showScreen, showFlight, closeFlight, spaceportHtml,
    renderResult, toast, bar, costText, openTech, closeTech,
    setTurnBusy, setAIBanner,
    get currentScreen() { return currentScreen; }
  };
})(window);
