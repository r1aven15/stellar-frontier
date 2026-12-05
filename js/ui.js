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
            ${st.colonized ? '<span class="pc-badge">✔ колония</span>' : ''}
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
    if (prog) prog.innerHTML = '<b>' + done + '</b> / ' + SF.PLANETS.length + ' планет колонизировано';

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
        <div class="obj-row"><span>Освоение</span><b class="${state.milestone ? 'ok' : ''}">${state.milestone ? "планета освоена ✓" : SF.state.totalPop(state) + " / " + CONFIG.COLONY_POP_GOAL}</b></div>
        ${state.colony ? `<div class="obj-row"><span>Всего людей</span><b class="ok">${SF.state.totalPop(state)} чел.</b></div>` : ''}
        ${(state.outposts || []).length ? `<div class="obj-row"><span>Поселений</span><b>${1 + state.outposts.length}</b></div>` : ''}
        ${(state.units || []).length ? `<div class="obj-row"><span>Юнитов</span><b>${state.units.length}</b></div>` : ''}
        <div class="obj-row"><span>Развитие</span><b class="ok">${SF.state.levelInfo(state).name}</b></div>
        <div class="lvl-bar"><i style="width:${Math.round(SF.state.levelInfo(state).progress * 100)}%"></i></div>
        <div class="obj-row sub"><span>очки развития</span><b>${SF.state.levelInfo(state).score}${SF.state.levelInfo(state).next ? ' / ' + SF.state.levelInfo(state).next.score : ''}</b></div>
        ${state.colony ? `<div class="obj-row"><span>Прочность</span><b>${state.colonyHp || 100}%</b></div>` : ''}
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

  function showShipPanel(state) {
    const rp = $('tilePanel');
    const e = Math.round(state.ship.energy);
    const aiCol = state.factions.find((f) => f.colony && f.colony.col === state.ship.col && f.colony.row === state.ship.row);
    rp.innerHTML = `
      <div class="tp-head"><span>🚀</span><div><b>Корабль «Ковчег»</b><small>мобильная база</small></div>
        <button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-row"><span>Энергия</span><b>${e} / ${state.ship.maxEnergy}</b></div>
      ${bar(state.ship.energy, state.ship.maxEnergy, 'energy')}
      <div class="tp-hint">Клик по соседнему гексу — перелёт (${CONFIG.SHIP_MOVE_COST} ⚡).<br>
      Клик по гексу в радиусе 2 — терраформирование.<br>
      Обзор: ${CONFIG.SHIP_VISION} гекса.</div>`;
    rp.classList.add('on');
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
        <button class="tp-x" id="tpClose">✕</button></div>
      ${workHtml}
      ${rivalHtml}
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
        <div class="tp-sec">КОЛОНИЯ · ${state.colony.pop} чел.</div>
        <div class="builds">${Object.keys(BUILDINGS).map((k) => {
          const B = BUILDINGS[k];
          return `<button class="act" data-build="${k}" title="${B.desc}"><span class="act-i">${B.icon}</span>
            <span class="act-n">${B.name} ×${state.colony.buildings[k] || 0}</span>
            <span class="act-c">${costText(B.cost)}</span></button>`;
        }).join('')}</div>` : ''}
    `;
    rp.classList.add('on');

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

  /** Панель выбранного юнита: движение, постройки, основание поселения. */
  function showUnitPanel(state, unit) {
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
      const ok = SF.TILES[tile.type].walk && !near && state.colony;
      body = `<div class="tp-sec">ОСНОВАНИЕ ПОСЕЛЕНИЯ</div>
        <button class="btn-colony ${ok ? '' : 'off'}" id="btnFound">
          🏘 Основать здесь <small>${ok ? 'новое поселение' : (near ? 'слишком близко' : 'нужен проходимый гекс')}</small>
        </button>
        <div class="tp-hint">Новое поселение даёт +1 к общему населению сразу и растёт само.</div>`;
    }

    rp.innerHTML = `
      <div class="tp-head"><span>${U.icon}</span>
        <div><b>${U.name}</b><small>ходов: ${unit.moves} / ${unit.maxMoves} · гекс ${unit.col}, ${unit.row}</small></div>
        <button class="tp-x" id="tpClose">✕</button></div>
      ${body}`;
    rp.classList.add('on');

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
    if ($('btnFound')) $('btnFound').onclick = () => { if (ok) SF.game.foundOutpost(); };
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
        <div class="tech-list">
          ${(SF.TECHS || []).map((t) => {
            const owned = techs.indexOf(t.id) >= 0;
            const can = state.res.sci >= t.cost && !owned;
            return `<div class="tech-card ${owned ? 'owned' : ''} ${can ? 'can' : ''}">
              <div class="tc-icon">${t.icon}</div>
              <div class="tc-main">
                <div class="tc-name">${t.name}</div>
                <div class="tc-desc">${t.desc}</div>
              </div>
              ${owned ? '<span class="tc-badge">изучено</span>'
                : `<button class="tc-buy ${can ? '' : 'off'}" data-tech="${t.id}">${t.cost} 🔬</button>`}
            </div>`;
          }).join('')}
        </div>
        <div class="modal-foot">Наука приходит от лабораторий и событий. Изученные технологии сохраняются между планетами.</div>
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
    init, showScreen, renderGalaxy, syncMission, renderLog,
    showTilePanel, showShipPanel, showUnitPanel, hidePanels, showResult: renderResult,
    showDiplomacy, closeDiplomacy, hideResult, showScreen,
    renderResult, toast, bar, costText, openTech, closeTech,
    setTurnBusy, setAIBanner,
    get currentScreen() { return currentScreen; }
  };
})(window);
