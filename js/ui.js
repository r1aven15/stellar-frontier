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
    if (name !== 'orbit' && SF.orbit && SF.orbit.isOpen()) SF.orbit.close();
    currentScreen = name;
    ['galaxy', 'mission', 'flight', 'orbit', 'result'].forEach((s) => {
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

  /* ---------- разведка планеты ---------- */

  /**
   * Отчёт разведки. compact — для карточки планеты в галактике,
   * полный — для орбитального экрана перед высадкой.
   */
  function surveyHtml(rep, opts) {
    if (!rep || !SF.survey) return '';
    opts = opts || {};
    const L = SF.survey.LEVELS;
    const lvlName = (v) => L[v] || L[0];
    const dots = (v) => {
      let d = '';
      for (let i = 0; i < 4; i++) d += '<i class="' + (i < v ? 'on' : '') + '"></i>';
      return '<span class="sv-dots">' + d + '</span>';
    };
    const resRow = (icon, name, v, note) =>
      '<div class="sv-res"><span class="sv-ic">' + icon + '</span><b>' + name + '</b>' +
      dots(v) + '<em class="l' + v + '">' + lvlName(v) + '</em>' +
      (note ? '<small>' + note + '</small>' : '') + '</div>';

    const scoreCls = rep.score >= 60 ? 'ok' : rep.score >= 35 ? 'mid' : 'bad';
    const head = '<div class="sv-head"><span class="sv-score ' + scoreCls + '">' + rep.score + '</span>' +
      '<div><b>Пригодность ' + rep.score + ' / 100</b><small>' + rep.tag + '</small></div></div>';

    const resBlock =
      resRow('⛓', 'Металл', rep.res.metal, '×' + rep.profile.metal.toFixed(2) + ' к добыче') +
      resRow('🌿', 'Биомасса', rep.res.bio, '×' + rep.profile.bio.toFixed(2) + ' к добыче') +
      resRow('💎', 'Кристаллы', rep.res.crystals,
        rep.res.crystals >= 3 ? 'богатые жилы редких элементов'
          : rep.res.crystals ? 'единичные жилы редких элементов' : 'жил нет') +
      resRow('🔬', 'Наука', rep.res.sci, '×' + rep.profile.sci.toFixed(2) + ' к исследованиям');

    if (opts.compact) {
      return '<div class="sv-rep compact">' + head +
        '<div class="sv-sec">Ресурсы</div>' + resBlock +
        '<div class="sv-verdict">' + rep.verdict.icon + ' ' + rep.verdict.name + ' — ' + rep.verdict.text + '</div></div>';
    }

    const a = rep.atmo;
    const flora = rep.flora.kinds.join(', ');
    const haz = rep.hazards.length
      ? rep.hazards.map((h) => '<div class="sv-line warn">' + h.icon + ' ' + h.text + '</div>').join('')
      : '<div class="sv-line ok">✅ Критических опасностей нет</div>';

    return '<div class="sv-rep">' + head +
      '<div class="sv-sec">🌫 Атмосфера</div>' +
      (a.press
        ? '<div class="sv-line">Давление ' + a.press + ' атм · O₂ ' + a.o2 + '% · CO₂ ' + a.co2 + '% · N₂ ' + a.n2 + '%</div>'
        : '<div class="sv-line">Атмосферы нет — открытый космос у поверхности</div>') +
      '<div class="sv-line ' + (a.breathable ? 'ok' : 'warn') + '">' + (a.breathable ? '✅ ' : '⚠️ ') + a.text + '</div>' +
      '<div class="sv-sec">🌿 Флора и фауна</div>' +
      '<div class="sv-line">Растения: ' + flora + '</div>' +
      '<div class="sv-line ' + (rep.flora.edible ? 'ok' : 'warn') + '">' + rep.flora.note + '</div>' +
      '<div class="sv-line ' + (rep.fauna.danger >= 2 ? 'warn' : '') + '">' +
        (rep.fauna.present ? '🐾 ' : '· ') + rep.fauna.note + '</div>' +
      '<div class="sv-sec">⛏ Ресурсы</div>' + resBlock +
      '<div class="sv-sec">⚠ Опасности</div>' + haz +
      '<div class="sv-verdict">' + rep.verdict.icon + ' Садиться: ' + rep.verdict.name + ' — ' + rep.verdict.text +
        (rep.verdict.spec && SF.COLONY_SPECS && SF.COLONY_SPECS[rep.verdict.spec]
          ? ' · специализация: ' + SF.COLONY_SPECS[rep.verdict.spec].name : '') + '</div>' +
      '</div>';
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
      const rep = SF.survey ? SF.survey.get(g, p.id) : null;
      return `
        <div class="planet-wrap" style="--i:${i}">
        <button class="planet-card ${st.colonized ? 'done' : ''}" data-planet="${p.id}">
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
            <span class="chip" title="Секторов на поверхности">🜨 ${SF.hex && SF.hex.GLOBE ? SF.hex.GLOBE.N : 0}</span>
          </div>
          <div class="pc-desc">${p.desc}</div>
          <div class="pc-res">
            <span>🌿 ${p.res.bio}</span><span>⛓ ${p.res.metal}</span><span>💎 ${p.res.rare}</span>
          </div>
          <div class="pc-go">${st.colonized ? `Вернуться · ${st.score || 0} очков` : '🚀 Лететь на планету'} →</div>
        </button>
        ${rep
          ? '<div class="planet-rep">' + surveyHtml(rep, { compact: true }) + '</div>'
          : '<button class="planet-scan" data-scan="' + p.id + '">🔍 Разведка · ' +
            (SF.survey ? SF.survey.COST.crystals : 2) + ' 💎</button>'}
        </div>`;
    }).join('');

    list.querySelectorAll('[data-scan]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = el.getAttribute('data-scan');
        const res = SF.survey.scan(g, id);
        if (!res.ok) { toast(res.message, 'warn'); if (SF.game.audio) SF.game.audio.error(); return; }
        if (SF.game.audio) SF.game.audio.click();
        toast(res.message, 'ok');
        renderGalaxy(state);
      });
    });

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

    const gC = $('galaxyCouncil');
    if (gC && SF.council) {
      const c = SF.council.ensure(g);
      gC.textContent = '🏛 ' + c.rep + ' · ' + SF.council.rankLabel(c.rep) + (c.sanctions > 0 ? ' ⛔' : '');
      gC.title = 'Совет: ' + (c.task ? 'задание «' + SF.council.taskText(c.task) + '» до хода ' + c.task.deadline : 'заданий нет');
    }
    const gR = $('galaxyRoster');
    if (gR) {
      const roster = g.roster || [];
      gR.style.display = roster.length ? '' : 'none';
      gR.textContent = '🚀 ' + roster.length + '/' + ((SF.ROSTER && SF.ROSTER.cap) || 4) + ' · ' +
        roster.map((r) => (SF.UNITS[r.type] || {}).icon || '?').join(' ');
      gR.title = 'Ветераны высадятся на следующей планете';
    }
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

    const fpill = $('galaxyFaction');
    if (fpill) {
      const fd = SF.PLAYER_FACTIONS.find((f) => f.id === g.faction);
      fpill.innerHTML = fd ? `${fd.icon} ${fd.short}` : '🎭 Выбрать фракцию';
      fpill.style.color = fd ? fd.css : '';
      fpill.style.cursor = 'pointer';
      fpill.onclick = () => { SF.game.audio.click(); showFactionPick(state); };
    }
    const dpill = $('galaxyDiff');
    if (dpill) {
      const d = SF.DIFFICULTY[g.difficulty || 'normal'];
      dpill.innerHTML = `${d.icon} ${d.name}`;
      dpill.style.cursor = 'pointer';
      dpill.onclick = () => { SF.game.audio.click(); showFactionPick(state); };
    }
    if (g.admin) {
      const p = $('galaxyProgress');
      if (p && p.innerHTML.indexOf('ADMIN') < 0) p.innerHTML += ' · 🛠 ADMIN';
    }

    const cont = $('btnContinue');
    if (cont) {
      const has = !!(state.pendingMission);
      cont.style.display = has ? 'inline-flex' : 'none';
      cont.onclick = () => { SF.game.audio.click(); SF.game.continueMission(); };
    }
  }

  /* ---------- миссия ---------- */

  /** Счётчик юнитов, которые ещё не ходили. */
  function syncNextUnit(state) {
    const btn = $('btnNextUnit');
    if (!btn) return;
    const n = (state.units || []).filter((u) => u.alive !== false
      && (!u.owner || u.owner === 'player') && u.moves > 0).length;
    btn.classList.toggle('has-ready', n > 0);
    btn.title = n
      ? `Следующий юнит (${n} готовы) — Tab`
      : 'Все юниты уже действовали — жмите «Следующий ход»';
    const badge = $('nextUnitCount');
    if (badge) {
      badge.hidden = n === 0;
      badge.textContent = n;
    }
  }

  /** Чип целей в HUD: сколько закрыто из трёх. */
  function syncGoals(state) {
    const el = $('hudGoals');
    if (!el || !SF.goals) return;
    const list = SF.goals.ensure(state);
    el.textContent = SF.goals.count(state) + '/' + list.length;
    const btn = $('hudGoalsBtn');
    if (btn) {
      const all = list.every((g) => g.done);
      btn.classList.toggle('done', all);
    }
  }

  /** Строка советника над кнопкой хода. */
  function syncAdvisor(state) {
    const chip = $('advisorChip');
    if (!chip || !SF.advisor) return;
    const cfg = SF.settings && SF.settings.value;
    if (cfg && cfg.advisor === false) { chip.style.display = 'none'; return; }
    const sug = SF.advisor.next(state);
    if (!sug) { chip.style.display = 'none'; return; }
    chip.style.display = 'inline-flex';
    const icon = $('advisorIcon');
    const text = $('advisorText');
    if (icon) icon.textContent = sug.icon;
    if (text) text.textContent = sug.text;
    chip.dataset.kind = sug.kind || '';
    chip.title = 'Подсказка советника — нажмите, чтобы перейти к делу';
  }

  /** Модалка целей партии. */
  function showGoals(state) {
    const modal = $('goalsModal');
    if (!modal || !SF.goals) return;
    const list = SF.goals.ensure(state);
    const rows = list.map((g) => {
      const p = SF.goals.progress(state, g);
      const pct = Math.round(p.pct * 100);
      return `<div class="sgoal-row ${g.done ? 'done' : ''}">
        <i>${p.icon}</i>
        <div class="sgoal-body">
          <div class="sgoal-name">${p.name}<span>${p.have}/${p.need}</span></div>
          <div class="sgoal-desc">${p.desc}</div>
          <div class="sgoal-bar"><b style="width:${pct}%"></b></div>
        </div>
        <small class="sgoal-reward">${g.done ? '✓' : SF.goals.rewardText(p.reward)}</small>
      </div>`;
    }).join('');
    let contractsHtml = '';
    const gal = state && state.galaxy;
    if (SF.contracts && gal) {
      const cl = SF.contracts.list(gal);
      contractsHtml = '<div class="set-label" style="margin-top:14px">Контракты галактики</div>' +
        cl.map((c) => `<div class="sgoal-row ${c.done ? 'done' : ''}">
          <i>${c.icon}</i>
          <div class="sgoal-body">
            <div class="sgoal-name">${c.name}<span>${c.have}/${c.need}</span></div>
            <div class="sgoal-desc">${c.desc}</div>
            <div class="sgoal-bar"><b style="width:${Math.round(c.pct * 100)}%"></b></div>
          </div>
          <small class="sgoal-reward">${c.done ? '✓' : '💎' + c.crystals + ' · +' + Math.round(c.bonus * 100) + '%'}</small>
        </div>`).join('');
    }
    modal.innerHTML = `<div class="modal-card">
      <div class="modal-head"><h3>🎯 ЦЕЛИ ПАРТИИ</h3><button class="modal-x" id="goalsClose">✕</button></div>
      <p class="modal-sub">Три задачи на эту планету. Награда выдаётся один раз — за остальное
        отвечает свободная игра.</p>
      <div id="goalList">${rows}</div>
      ${contractsHtml}
    </div>`;
    modal.classList.add('on');
    $('goalsClose').onclick = () => { modal.classList.remove('on'); if (SF.game.audio) SF.game.audio.click(); };
  }

  function showJournal(galaxy) {
    const modal = $('journalModal');
    if (!modal || !SF.campaign) return;
    const g = galaxy || (SF.game.state && SF.game.state.galaxy);
    const j = SF.campaign.ensure(g);
    const t = SF.campaign.totals(g);
    const ids = Object.keys(j);
    const rows = ids.length ? ids.map((id) => {
      const e = j[id] || {};
      const goals = e.goals || 0;
      return `<div class="sgoal-row ${e.cleared ? 'done' : ''}">
        <i>${e.cleared ? '🌟' : '🪐'}</i>
        <div class="sgoal-body">
          <div class="sgoal-name">${e.name || id}<span>${goals}/3 цели</span></div>
          <div class="sgoal-desc">${e.cleared ? 'Соперники повержены' : 'Бои продолжаются'} · ходов: ${e.turns || 0} · демобилизовано: ${e.retired || 0}</div>
          <div class="sgoal-bar"><b style="width:${Math.round(Math.min(1, goals / 3) * 100)}%"></b></div>
        </div>
        <small class="sgoal-reward">${e.cleared ? '✓' : '…'}</small>
      </div>`;
    }).join('') : '<p class="modal-sub">Журнал пуст: слетайте на планету и закройте хотя бы одну цель.</p>';
    modal.innerHTML = `<div class="modal-card">
      <div class="modal-head"><h3>📓 ЖУРНАЛ ЭКСПЕДИЦИИ</h3><button class="modal-x" id="journalClose">✕</button></div>
      <p class="modal-sub">Каждая закрытая цель добавляет +${Math.round(SF.campaign.PER_GOAL * 100)}% к стартовым ресурсам
        следующей миссии — максимум +${Math.round(SF.campaign.MAX_BONUS * 100)}%.</p>
      <div class="journal-sum">
        <span>🪐 планет: <b>${t.planets}</b></span>
        <span>🎯 целей: <b>${t.goals}</b></span>
        <span>🌟 зачищено: <b>${t.cleared}</b></span>
        <span>💰 демобилизовано: <b>${t.retired}</b></span>
        <span>📈 бонус: <b>+${Math.round((SF.campaign.bonus(g) - 1) * 100)}%</b></span>
      </div>
      ${rows}
    </div>`;
    modal.classList.add('on');
    $('journalClose').onclick = () => { modal.classList.remove('on'); if (SF.game.audio) SF.game.audio.click(); };
  }

  function showCouncil(state) {
    const modal = $('councilModal');
    if (!modal || !SF.council) return;
    const g = state.galaxy || (SF.game.state && SF.game.state.galaxy);
    const c = SF.council.ensure(g);
    const C = SF.COUNCIL;
    const rep = c.rep;
    const task = c.task;
    const prog = task ? SF.council.progress(state, task) : 0;
    const left = task ? Math.max(0, task.deadline - (state.turn || 1)) : 0;
    const hist = (c.history || []).map((h) => `<div class="sgoal-desc">${h.ok ? '✅' : '⚠️'} ход ${h.turn}: ${h.text}</div>`).join('');
    const taskHtml = task ? `<div class="sgoal-row">
        <i>${task.icon}</i>
        <div class="sgoal-body">
          <div class="sgoal-name">${SF.council.taskText(task)}<span>${Math.min(prog, task.need)}/${task.need}</span></div>
          <div class="sgoal-desc">Дедлайн: ход ${task.deadline} · осталось ${left} х.</div>
          <div class="sgoal-bar"><b style="width:${Math.round(Math.min(1, prog / task.need) * 100)}%"></b></div>
        </div>
        <small class="sgoal-reward">+${C.rewardGems[0]}–${C.rewardGems[1]} 💎</small>
      </div>
      ${task.kind === 'deliver' ? `<button class="act ${prog >= task.need ? '' : 'off'}" id="councilDeliver">
        <span class="act-i">📦</span><span class="act-n">Отправить поставку</span>
        <span class="act-c">${task.need} ${task.icon}</span></button>` : ''}`
      : `<p class="modal-sub">Совет пока не дал задания. Новые запросы приходят каждые ${C.taskEvery} ходов.</p>`;
    modal.innerHTML = `<div class="modal-card">
      <div class="modal-head"><h3>🏛 ГАЛАКТИЧЕСКИЙ СОВЕТ</h3><button class="modal-x" id="councilClose">✕</button></div>
      <p class="modal-sub">Совет даёт задания, платит кристаллами и следит за агрессией.
        Провал задания — санкции: обмен дороже на ${Math.round((C.sanctionPrice - 1) * 100)}%.</p>
      <div class="journal-sum">
        <span>🏛 репутация: <b>${rep}</b> / 100</span>
        <span>статус: <b>${SF.council.rankLabel(rep)}</b></span>
        <span>✅ выполнено: <b>${c.done}</b></span>
        <span>⚠️ провалено: <b>${c.failed}</b></span>
        ${c.sanctions > 0 ? `<span style="color:#ff9a9a">⛔ санкции: <b>${c.sanctions}</b> х.</span>` : ''}
      </div>
      ${taskHtml}
      ${hist ? `<div class="tp-sec">ЖУРНАЛ СОВЕТА</div>${hist}` : ''}
    </div>`;
    modal.classList.add('on');
    $('councilClose').onclick = () => { modal.classList.remove('on'); if (SF.game.audio) SF.game.audio.click(); };
    const dl = $('councilDeliver');
    if (dl) dl.onclick = () => {
      const r = SF.council.deliver(state);
      SF.ui.toast(r.message, r.ok ? 'ok' : 'warn');
      if (r.ok) { SF.game.audio.upgrade(); SF.ui.syncMission(state); }
      showCouncil(state);
    };
  }

  function syncMission(state) {
    if (SF.tutorial && SF.tutorial.isActive()) SF.tutorial.tick();
    const p = state.planet;
    $('hudEnergy').textContent = Math.round(state.ship.energy);
    $('hudMetal').textContent = Math.round(state.res.metal);
    $('hudBio').textContent = Math.round(state.res.bio);
    $('hudSci').textContent = Math.round(state.res.sci);
    const cEl = $('hudCouncil');
    if (cEl && SF.council && state.galaxy) {
      const c = SF.council.ensure(state.galaxy);
      cEl.textContent = String(c.rep);
      const cb = $('hudCouncilBtn');
      if (cb) {
        cb.classList.toggle('warn', c.rep < SF.COUNCIL.hostileRep || c.sanctions > 0);
        cb.title = 'Совет: ' + SF.council.rankLabel(c.rep) + ' · репутация ' + c.rep +
          (c.sanctions > 0 ? ' · санкции ' + c.sanctions + ' х.' : '') +
          (c.task ? ' · задание: ' + SF.council.taskText(c.task) : '');
      }
    }
    const wEl = $('hudWater');
    if (wEl) {
      const w = Math.round(state.water || 0);
      const cap = SF.state.waterCap ? SF.state.waterCap(state) : 30;
      wEl.textContent = w;
      const wrap = $('hudWaterWrap');
      if (wrap) {
        wrap.classList.toggle('dry', w < (SF.state.waterNeed ? SF.state.waterNeed(state) : 0));
        wrap.title = 'Вода: ' + w + ' / ' + cap + ' · полив ' +
          (SF.state.waterNeed ? SF.state.waterNeed(state) : 0) + ' 💧/ход';
      }
    }
    $('hudTurn').textContent = state.turn;
    syncNextUnit(state);
    syncGoals(state);
    syncAdvisor(state);

    const ratio = SF.fog.exploredRatio(state);
    $('hudFog').style.display = 'flex';
    $('hudFogVal').textContent = Math.round(ratio * 100) + '%';

    const era = SF.state.eraInfo(state);
    const eraBtn = $('btnEra');
    if (eraBtn) {
      eraBtn.innerHTML = `${era.icon}<span class="lbl"> ${era.name}</span>`;
      eraBtn.classList.toggle('ready', !!era.next && era.progress >= 1);
      eraBtn.title = `Эпоха ${era.name} · ${era.score} очков${era.next ? ' · до «' + era.next.name + '»: ' + Math.max(0, era.next.score - era.score) : ''}`;
    }
    const adminBadge = $('hudAdmin');
    if (adminBadge) adminBadge.style.display = state.admin ? 'flex' : 'none';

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
      ${state.profile ? `<div class="pp-row"><span>Залежи</span><b class="pp-dep">${
        [['⛓', state.profile.metal], ['🌿', state.profile.bio], ['🔬', state.profile.sci]]
          .map(([ic, v]) => `<span class="dep ${v >= 1.15 ? 'ok' : v <= 0.85 ? 'bad' : ''}">${ic}×${v.toFixed(2)}</span>`)
          .join('')}</b></div>` : ''}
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
          ${state.site ? `<div class="pp-site">${state.site.icon} ${state.site.name} · старт ${'★'.repeat(state.site.diff)}${'☆'.repeat(3 - state.site.diff)}</div>` : ''}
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

    let depHtml = '';
    if (tile.dep) {
      const ic = tile.dep.res === 'metal' ? '⛓' : '🌿';
      depHtml = tile.seen
        ? `<div class="tp-work dep-row">${ic} Залежь: <b>${tile.dep.left}</b> / ${tile.dep.max}
             ${tile.dep.left <= 0 ? '· <span class="warn">истощена</span>' : ''}
             ${bar(tile.dep.left, tile.dep.max, 'dep')}</div>`
        : `<div class="tp-work dep-row dim">${ic} Залежь не разведана — нужен разведчик (👁)</div>`;
    }
    if (tile.type === 'ice') depHtml += `<div class="tp-hint">🧊 Лёд можно растопить экскаватором или инженером: +${SF.WATER.meltAmount} 💧</div>`;

    let improveHtml = '';
    if (tile.improve) {
      const sp = SF.state.improveSpec(tile);
      const st = tile.improve.upgrading ? 'улучшается' : (tile.improve.done ? 'готово' : 'осталось ' + tile.improve.left + ' х.');
      improveHtml = `<div class="tp-work">${sp.icon} <b>${sp.name}</b> · ур. ${sp.lvl}/${sp.max} — ${st}</div>`;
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

    const era = SF.state.eraInfo(state);
    const rivalHere = state.factions.find((f) => f.colony && f.colony.col === tile.col && f.colony.row === tile.row);
    const rivalShip = state.factions.find((f) => f.ship.col === tile.col && f.ship.row === tile.row);

    let rivalHtml = '';
    if (rivalHere) rivalHtml = `<div class="tp-sec" style="color:${rivalHere.css}">⚑ КОЛОНИЯ «${rivalHere.short.toUpperCase()}» · ${rivalHere.pop.toFixed(1)} чел.</div>`;
    if (rivalShip && fog === 2) rivalHtml += `<div class="tp-sec" style="color:${rivalShip.css}">🚀 КОРАБЛЬ «${rivalShip.short.toUpperCase()}»</div>`;

    rp.innerHTML = `
      <div class="tp-head"><span>${def.icon}</span><div><b>${def.name}</b><small>сектор ${tile.col + 1}${fog === 0 ? ' · не разведано' : ''}</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">
      ${improveHtml}
      ${depHtml}
      ${workHtml}
      ${rivalHtml}
      ${isColonyTile ? spaceportHtml(state) : ''}
      ${isColonyTile ? armyHtml(state) : ''}
      <div class="tp-sec">ТЕРРАФОРМИРОВАНИЕ${inRange ? '' : ' · вне зоны'}</div>
      <div class="acts">${actionsHtml}</div>
      ${colonyHtml}
      ${isColonyTile ? `<div class="tp-sec">НАЙМ ЮНИТОВ · ${era.icon} ${era.name}</div>
        <div class="acts">${Object.keys(SF.UNITS).map((k) => {
          const U = SF.UNITS[k];
          const avail = SF.state.unitAvailable(state, k);
          const cost = SF.state.unitCost(state, k);
          const can = avail && Object.keys(cost).every((r) => (state.res[r] || 0) >= cost[r]);
          const why = !avail
            ? (U.faction && U.faction !== state.playerFaction ? 'юнит другой фракции' : `эпоха «${SF.ERAS[U.era].name}»`)
            : U.desc;
          return `<button class="act ${can ? '' : 'off'}" data-hire="${k}" title="${why}">
            <span class="act-i">${U.icon}</span><span class="act-n">${U.name}${avail ? '' : ' 🔒'}</span>
            <span class="act-c">${avail ? costText(cost) : '—'}</span></button>`;
        }).join('')}</div>
        <div class="tp-sec">КОЛОНИЯ · ${state.colony.pop} / ${SF.state.popCap(state)} чел.</div>
        ${waterHtml(state)}
        <button class="act trade-btn" id="btnTrade"><span class="act-i">🛒</span>
          <span class="act-n">Биржа</span><span class="act-c">обмен ресурсов</span></button>
        ${specHtml(state)}
        <div class="builds">${Object.keys(BUILDINGS).filter((k) => k !== 'spaceport').map((k) => {
          const B = BUILDINGS[k];
          const locked = (B.era || 0) > era.index;
          return `<button class="act ${locked ? 'off' : ''}" data-build="${k}" title="${locked ? 'Нужна эпоха «' + SF.ERAS[B.era].name + '»' : B.desc}">
            <span class="act-i">${B.icon}</span>
            <span class="act-n">${B.name} ×${state.colony.buildings[k] || 0}${locked ? ' 🔒' : ''}</span>
            <span class="act-c">${locked ? SF.ERAS[B.era].name : costText(SF.state.buildingCost(state, k))}</span></button>`;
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
    if ($('btnTrade')) $('btnTrade').onclick = () => { SF.game.audio.click(); showTrade(state); };
    rp.querySelectorAll('[data-spec]').forEach((el) => {
      el.onclick = () => SF.game.chooseSpec(el.getAttribute('data-spec'));
    });
    rp.querySelectorAll('[data-build]').forEach((el) => {
      el.onclick = () => SF.game.buildBuilding(el.getAttribute('data-build'));
    });
    rp.querySelectorAll('[data-hire]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.hireUnit(el.getAttribute('data-hire')); };
    });
    if ($('btnColony')) $('btnColony').onclick = () => { if (canBuild) SF.game.buildColony(); };
  }

  /** Биржа: обмен ресурсов по курсу планеты. */
  function showTrade(state) {
    const modal = $('tradeModal');
    if (!modal || !SF.trade) return;
    const res = ['metal', 'bio', 'sci', 'water'];
    const groups = res.map((from) => {
      const opts = res.filter((to) => to !== from).map((to) => {
        const got = SF.trade.rate(state, from, to, 10);
        const can = SF.trade.have(state, from) >= 10;
        return `<button class="tr-opt ${can ? '' : 'off'}" data-from="${from}" data-to="${to}">
          <b>${got}</b> ${SF.trade.ICON[to]} <small>${SF.trade.NAME[to]}</small></button>`;
      }).join('');
      return `<div class="tr-group">
        <div class="tr-from"><i>${SF.trade.ICON[from]}</i><b>${SF.trade.NAME[from]}</b>
          <span>${Math.floor(SF.trade.have(state, from))}</span></div>
        <div class="tr-opts"><small class="tr-give">отдать 10 →</small>${opts}</div>
      </div>`;
    }).join('');
    modal.innerHTML = `<div class="modal-card wide">
      <div class="modal-head"><h3>🛒 Биржа</h3><button class="modal-x" id="trClose">✕</button></div>
      <p class="modal-sub">Курс зависит от планеты: чего здесь в избытке — то дёшево.
        Меняйте излишки на то, чего не хватает.</p>
      ${groups}
    </div>`;
    modal.classList.add('on');
    $('trClose').onclick = () => { modal.classList.remove('on'); if (SF.game.audio) SF.game.audio.click(); };
    modal.querySelectorAll('[data-from]').forEach((el) => {
      el.onclick = () => {
        const r = SF.trade.exchange(state, el.getAttribute('data-from'), el.getAttribute('data-to'), 10);
        if (!r.ok) { toast(r.message, 'warn'); if (SF.game.audio) SF.game.audio.error(); return; }
        if (SF.game.audio) SF.game.audio.click();
        toast(r.message, 'ok');
        syncMission(state);
        showTrade(state);
        if (SF.state.save) SF.state.save(state);
      };
    });
  }

  /** Специализация колонии в панели колонии. */
  function specHtml(state) {
    const S = SF.COLONY_SPECS;
    if (!S) return '';
    const cur = state.colony && state.colony.spec;
    if (cur && S[cur]) {
      return `<div class="spec-done">🏛 ${S[cur].icon} <b>${S[cur].name}</b><small>${S[cur].desc}</small></div>`;
    }
    return `<div class="tp-sec">СПЕЦИАЛИЗАЦИЯ КОЛОНИИ · выбор один раз</div>
      <div class="spec-grid">${Object.keys(S).map((k) => `<button class="act" data-spec="${k}" title="${S[k].desc}">
        <span class="act-i">${S[k].icon}</span><span class="act-n">${S[k].name}</span>
        <span class="act-c">${S[k].desc}</span></button>`).join('')}</div>`;
  }

  /** Строка воды в панели колонии. */
  function waterHtml(state) {
    const cap = SF.state.waterCap(state);
    const w = Math.round(state.water || 0);
    const need = SF.state.waterNeed(state);
    const dry = w < need;
    return `<div class="water-row ${dry ? 'dry' : ''}">
      <span>💧 Вода</span><b>${w} / ${cap}</b>
      <small>${need ? 'полив ' + need + ' 💧/ход' : 'полив не нужен'}</small>
      <div class="water-bar"><i style="width:${Math.min(100, Math.round((w / cap) * 100))}%"></i></div>
      ${dry ? '<small class="warn">Полива не хватает — урожай вдвое ниже. Постройте водокачку.</small>' : ''}
    </div>`;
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
        <div><b>Поселение</b><small>сектор ${o.col + 1}${tile ? ' · ' + SF.TILES[tile.type].name : ''}</small></div>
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
    const raBtn = $('btnRetireAll');
    if (raBtn) raBtn.onclick = () => {
      if (raBtn.classList.contains('off')) { SF.ui.toast('Свободных бойцов нет', 'warn'); SF.game.audio.error(); return; }
      const r = SF.game.retireAll();
      if (!r) return;
      SF.game.audio.pickup();
      SF.ui.toast('💰 Армия свёрнута: ' + r.count + ' юнит(ов) · ' + SF.state.resText(r.gain), 'ok');
      showTilePanel(state, tile);
    };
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

  /** Армия колонии: гарнизон, орбитальный ангар, массовая демобилизация. */
  function armyHtml(state) {
    const from = (SF.RETRAIN && SF.RETRAIN.from) || [];
    const soldiers = (state.units || []).filter((u) => u.alive !== false
      && (!u.owner || u.owner === 'player') && from.indexOf(u.type) >= 0);
    const free = soldiers.filter((u) => !u.garrison);
    const garr = soldiers.length - free.length;
    const roster = (state.galaxy && state.galaxy.roster) || [];
    const cap = (SF.ROSTER && SF.ROSTER.cap) || 4;
    const refund = free.reduce((acc, u) => {
      const v = SF.state.retireValue(state, u);
      ['metal', 'bio', 'sci'].forEach((r) => { acc[r] += v[r] || 0; });
      return acc;
    }, { metal: 0, bio: 0, sci: 0 });
    return `<div class="tp-sec">АРМИЯ КОЛОНИИ</div>
      <div class="tp-work">🛡 Гарнизон: <b>${garr}</b> · 🚀 Ангар: <b>${roster.length}/${cap}</b>
        ${roster.length ? '· ' + roster.map((r) => (SF.UNITS[r.type] || {}).icon || '?').join(' ') : ''}</div>
      <div class="acts">
        <button class="act ${free.length ? '' : 'off'}" id="btnRetireAll" title="Демобилизовать всех боевых, кроме гарнизона">
          <span class="act-i">💰</span><span class="act-n">Свернуть армию</span>
          <span class="act-c">${free.length ? free.length + ' шт · ' + SF.state.resText(refund) : 'нет свободных'}</span></button>
      </div>
      <div class="tp-hint">Гарнизон не тратит ходы и добавляет +${(SF.GARRISON && SF.GARRISON.def) || 6} к обороне колонии.
        Ветеранов с космодрома можно поднять на орбиту и высадить на следующей планете.</div>`;
  }

  function showUnitPanel(state, unit) {
    const U = SF.UNITS[unit.type];
    const tile = SF.state.tileAt(state, unit.col, unit.row);
    const rp = $('tilePanel');
    if (!rp || !tile) return;
    tileMini = false;   // действия юнита должны быть видны сразу

    const acts = (SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit.type]) || [];
    const has = (k) => acts.indexOf(k) >= 0;
    let body = '';

    if (has('improve')) {
      const im = tile.improve;
      if (im) {
        const sp = SF.state.improveSpec(tile);
        const next = SF.state.improveNext(tile);
        body += `<div class="tp-sec">ПОСТРОЙКА НА ГЕКСЕ</div>
          <div class="tp-work">${sp.icon} <b>${sp.name}</b> · ур. ${sp.lvl}/${sp.max}<br>
          <small>${sp.desc}</small></div>`;
        if (im.upgrading) {
          body += `<div class="tp-work">⏳ Улучшение: осталось ${im.left} х.</div>`;
        } else if (!im.done) {
          body += `<div class="tp-work">🏗 Строится: осталось ${im.left} х.</div>`;
        } else if (next) {
          const afford = Object.keys(next.cost).every((r) => (state.res[r] || 0) >= next.cost[r]);
          const off = unit.moves <= 0 || !afford;
          const turns = unit.type === 'engineer' ? Math.max(1, next.turns - 1) : next.turns;
          body += `<div class="acts"><button class="act ${off ? 'off' : ''}" data-upgrade="1" title="${next.desc}">
            <span class="act-i">⬆</span><span class="act-n">Улучшить: ${next.name}</span>
            <span class="act-c">${costText(next.cost)} · ${turns}х</span></button></div>
            <div class="tp-hint">${next.desc}</div>`;
        } else {
          body += `<div class="tp-work">🏆 Максимальный уровень</div>`;
        }
      } else {
        const options = Object.keys(SF.IMPROVEMENTS).filter((k) => {
          const I = SF.IMPROVEMENTS[k];
          return I.on === '*' || I.on.indexOf(tile.type) >= 0;
        });
        const R = SF.state.colonyRadius(state);
        const near = SF.state.nearestSettlement(state, tile);
        const outOfRange = !near || near.dist > R;
        body += `<div class="tp-sec">ПОСТРОЙКИ НА ЭТОМ ГЕКСЕ</div>
          <div class="tp-hint">Зона стройки: ${R} гекс(а) от поселения${outOfRange
            ? (unit.type === 'engineer' ? ' · здесь только автономная стройка инженера 🛰' : ' · ⚠ вне зоны колонии')
            : ''}</div>
          <div class="acts">${options.map((k) => {
            const I = SF.IMPROVEMENTS[k];
            const afford = Object.keys(I.cost).every((r) => (state.res[r] || 0) >= I.cost[r]);
            const off = unit.moves <= 0 || !afford;
            const turns = unit.type === 'engineer' ? Math.max(1, I.turns - 1) : I.turns;
            return `<button class="act ${off ? 'off' : ''}" data-improve="${k}" title="${I.desc}">
              <span class="act-i">${I.icon}</span><span class="act-n">${I.name}</span>
              <span class="act-c">${costText(I.cost)} · ${turns}х</span></button>`;
          }).join('')}</div>
          <div class="tp-hint">Строит только на своём гексе. Двигайте юнита по подсвеченным клеткам.</div>`;
      }
    }

    if (has('attack')) {
      const targets = SF.state.attackTargets(state, unit);
      body += `<div class="tp-sec">ЦЕЛИ РЯДОМ</div>
        <div class="acts">${targets.length ? targets.map((t, i) => {
          const hp = t.kind === 'colony' ? (t.faction.colony.hp || 20) : (t.faction.ship.hp || 14);
          const max = t.kind === 'colony' ? 20 : 14;
          return `<button class="act danger" data-atk="${i}">
            <span class="act-i">${t.kind === 'colony' ? '🏙' : '🚀'}</span>
            <span class="act-n">${t.kind === 'colony' ? 'Колония' : 'Корабль'} ${t.faction.short}</span>
            <span class="act-c">${hp}/${max} ❤</span></button>`;
        }).join('') : '<div class="tp-hint">Рядом нет целей. Подведите юнита к кораблю или колонии соперника.</div>'}</div>`;
      if (unit.charged) body += `<div class="tp-work">⚡ Заряд: следующий удар ×1.5</div>`;
    }

    if (has('found')) {
      const near = SF.state.settlements(state).some((s) => SF.hex.distance(s, tile) < CONFIG.SETTLEMENT_MIN_DIST);
      const canFound = SF.TILES[tile.type].walk && !near && !!state.colony;
      const foundWhy = !state.colony ? 'сначала основайте колонию'
        : near ? 'слишком близко к поселению' : !SF.TILES[tile.type].walk ? 'здесь нельзя строить' : '';
      body += `<div class="tp-sec">ОСНОВАНИЕ ПОСЕЛЕНИЯ</div>
        <button class="btn-colony ${canFound ? '' : 'off'}" id="btnFound" data-can="${canFound ? 1 : 0}" data-why="${foundWhy}">
          🏘 Основать здесь <small>${canFound ? 'новое поселение' : foundWhy}</small>
        </button>
        <div class="tp-hint">Поселение даёт +1 к населению сразу и растёт само. Отойдите от столицы минимум на ${CONFIG.SETTLEMENT_MIN_DIST} гекса.</div>`;
    }

    const others = SF.state.unitAbilities(state, unit);
    const fromMil = (SF.RETRAIN && SF.RETRAIN.from) || [];
    if (fromMil.indexOf(unit.type) >= 0) others.push(SF.state.abilityInfo(state, unit, 'contract'));
    if (others.length) {
      body += `<div class="tp-sec">ДЕЙСТВИЯ</div>
        <div class="acts">${others.map((a) => `
          <button class="act ${a.off ? 'off' : ''}" data-ability="${a.key}" title="${a.hint}">
            <span class="act-i">${a.icon}</span><span class="act-n">${a.name}</span>
            <span class="act-c">${a.off ? (a.why || '') : (a.costText || '')}</span></button>`).join('')}</div>`;
    }

    const RT = SF.state.retrainTargets ? SF.state.retrainTargets(state, unit) : [];
    if (RT.length) {
      body += `<div class="tp-sec">ПЕРЕПОДГОТОВКА</div>
        <div class="acts">${RT.map((t) => `
          <button class="act ${t.off ? 'off' : ''}" data-retrain="${t.type}" title="${t.off ? t.why : 'Стать: ' + t.name}">
            <span class="act-i">${t.icon}</span><span class="act-n">${t.name}</span>
            <span class="act-c">${t.off ? (t.why || '') : t.costText}</span></button>`).join('')}</div>
        <div class="tp-hint">Боевой юнит после победы не пропадёт: переобучите его в специалиста за долю цены.</div>`;
    }

    let hpBlock = '';
    if (unit.hp !== undefined && unit.maxHp) {
      const pct = Math.max(0, Math.min(100, Math.round((unit.hp / unit.maxHp) * 100)));
      hpBlock = `<div class="tp-hpbar"><span>${unit.hp}/${unit.maxHp} ❤${unit.atk ? ' · ⚔' + unit.atk : ''}</span>
        <div class="op-bar"><i style="width:${pct}%"></i></div></div>`;
    }
    const RANKS = SF.RANKS || [];
    const rank = SF.state.rankOf ? SF.state.rankOf(unit) : RANKS[0];
    if (rank && rank.xp > 0) {
      const nextRank = RANKS.filter((r) => r.xp > rank.xp)[0];
      const cur = unit.xp || 0;
      const span = nextRank ? nextRank.xp - rank.xp : 1;
      const done = nextRank ? Math.round(((cur - rank.xp) / span) * 100) : 100;
      hpBlock += `<div class="tp-rank">🎖 <b>${rank.name}</b> ${rank.stars}
        <small>${cur} опыта${nextRank ? ' · до «' + nextRank.name + '» ' + (nextRank.xp - cur) : ' · максимум'}</small>
        <div class="op-bar"><i style="width:${done}%"></i></div></div>`;
    }
    if (unit.garrison) hpBlock += `<div class="tp-rank">🛡 <b>Гарнизон</b><small>оборона колонии +${(SF.GARRISON && SF.GARRISON.def) || 6}</small></div>`;

    body += `<div class="tp-hint">${U.desc || ''}</div>`;

    rp.innerHTML = `
      <div class="tp-head"><span>${U.icon}</span>
        <div><b>${U.name}</b><small>ходов: ${unit.moves} / ${unit.maxMoves} · сектор ${unit.col + 1}</small></div>
        ${panelToggleHtml()}<button class="tp-x" id="tpClose">✕</button></div>
      <div class="tp-body">${hpBlock}${body}</div>`;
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
    rp.querySelectorAll('[data-upgrade]').forEach((el) => {
      el.onclick = () => { if (!el.classList.contains('off')) SF.game.upgradeImprove(); };
    });
    rp.querySelectorAll('[data-atk]').forEach((el) => {
      el.onclick = () => {
        const tgs = SF.state.attackTargets(state, unit);
        const tg = tgs[+el.getAttribute('data-atk')];
        if (tg) SF.game.doAttack(tg);
      };
    });
    rp.querySelectorAll('[data-ability]').forEach((el) => {
      el.onclick = () => SF.game.useAbility(el.getAttribute('data-ability'));
    });
    rp.querySelectorAll('[data-retrain]').forEach((el) => {
      el.onclick = () => {
        if (el.classList.contains('off')) { SF.ui.toast(el.getAttribute('title') || 'Нельзя', 'warn'); SF.game.audio.error(); return; }
        SF.game.audio.click();
        SF.game.retrain(el.getAttribute('data-retrain'));
      };
    });
    if ($('btnFound')) {
      $('btnFound').onclick = () => {
        const ok = $('btnFound').getAttribute('data-can') === '1';
        const why = $('btnFound').getAttribute('data-why');
        if (ok) SF.game.foundOutpost();
        else { SF.ui.toast('Нельзя основать: ' + why, 'warn'); SF.game.audio.error(); }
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

  /* ---------- рулетка аномалий ---------- */

  const WHEEL_COLORS = ['#ff9f43', '#4ade80', '#59e0ff', '#c084fc', '#facc15', '#fb7185', '#38bdf8', '#f472b6'];

  /** Крутить рулетку: сначала анимация, потом награда. */
  function showRoulette(state, tile) {
    const modal = $('rouletteModal');
    if (!modal) return;
    const list = SF.ROULETTE;
    const pick = SF.state.roulettePick();
    const idx = list.indexOf(pick);
    const seg = 360 / list.length;
    const mid = idx * seg + seg / 2;
    const target = 360 * 5 - mid;

    const stops = list.map((r, i) => `${WHEEL_COLORS[i % WHEEL_COLORS.length]} ${i * seg}deg ${(i + 1) * seg}deg`).join(', ');
    const labels = list.map((r, i) => {
      const a = i * seg + seg / 2;
      return `<span class="rw-label" style="transform:rotate(${a}deg) translateY(-96px) rotate(${-a}deg)">${r.icon}</span>`;
    }).join('');

    modal.innerHTML = `
      <div class="modal-card roulette-card">
        <div class="modal-head"><h3>🎰 АНОМАЛИЯ</h3>
          <span class="sci-pill">сектор ${tile.col + 1}</span></div>
        <p class="modal-sub">Сканер поймал сигнал. Крутите — что найдёте, то ваше.</p>
        <div class="rw-wrap">
          <div class="rw-pointer">▼</div>
          <div class="rw-wheel" id="rwWheel" style="background: conic-gradient(${stops})">${labels}</div>
          <div class="rw-hub">🎲</div>
        </div>
        <div class="rw-result" id="rwResult">Крутим…</div>
        <button class="btn-primary rw-ok" id="rwOk" style="display:none">Забрать</button>
      </div>`;
    modal.classList.add('on');
    const wheel = $('rwWheel');
    wheel.style.transform = 'rotate(0deg)';
    requestAnimationFrame(() => { wheel.style.transform = `rotate(${target}deg)`; });

    const finish = () => {
      const text = SF.state.applyRoulette(state, pick, tile);
      $('rwResult').innerHTML = text;
      $('rwResult').classList.add('done');
      const ok = $('rwOk');
      ok.style.display = 'inline-flex';
      ok.onclick = () => {
        SF.game.audio.click();
        modal.classList.remove('on');
        modal.innerHTML = '';
        SF.render3d.syncUnits(state);
        SF.render3d.syncRewards && SF.render3d.syncRewards(state);
        SF.ui.syncMission(state);
        SF.state.save(state);
      };
      SF.game.audio.win();
    };
    setTimeout(finish, 2400);
  }

  /* ---------- промокоды ---------- */

  function showPromo(state) {
    const modal = $('promoModal');
    if (!modal) return;
    const g = state.galaxy || {};
    const used = (g.promos || []);
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>🎁 ПРОМОКОД</h3>
          <span class="sci-pill">${used.length} активировано</span>
          <button class="tp-x" id="promoClose">✕</button></div>
        <p class="modal-sub">Введите код — бонус выдаётся один раз на сохранение.</p>
        <div class="promo-row">
          <input id="promoInput" class="promo-input" placeholder="НАПРИМЕР: EXODUS" autocomplete="off" spellcheck="false">
          <button class="btn-primary" id="promoApply">Активировать</button>
        </div>
        <div class="promo-msg" id="promoMsg"></div>
        <div class="promo-list">
          ${Object.keys(SF.PROMO).map((k) => `<span class="promo-chip ${used.indexOf(k) >= 0 ? 'used' : ''}">
            <b>${k}</b> · ${SF.PROMO[k].desc}${used.indexOf(k) >= 0 ? ' ✓' : ''}</span>`).join('')}
        </div>
      </div>`;
    modal.classList.add('on');
    const close = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
    $('promoClose').onclick = close;
    const apply = () => {
      const code = $('promoInput').value;
      const res = SF.game.applyPromo(code);
      const msg = $('promoMsg');
      msg.textContent = res.message;
      msg.className = 'promo-msg ' + (res.ok ? 'ok' : 'bad');
      if (res.ok) { SF.ui.toast(res.message, 'ok'); setTimeout(() => { close(); renderGalaxy(SF.game.state); }, 1200); }
    };
    $('promoApply').onclick = apply;
    $('promoInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); });
    setTimeout(() => { const i = $('promoInput'); if (i) i.focus(); }, 120);
  }

  /* ---------- тревога о набеге ---------- */

  let raidThreats = [];

  /** list — [{unit, dist}] отсортированный, либо пустой. */
  function raidAlert(state, list) {
    const el = $('raidAlert');
    if (!el) return;
    raidThreats = list || [];
    if (!raidThreats.length) { el.style.display = 'none'; return; }
    const nearest = raidThreats[0];
    const base = state && state.colony ? 'колонии' : 'корабля';
    const n = raidThreats.length;
    $('raidAlertText').textContent = n > 1
      ? `${n} рейдера у ${base} (ближайший в ${nearest.dist})`
      : `Рейдер у ${base} — ${nearest.dist} гекс(а)`;
    el.style.display = 'flex';
  }

  function focusThreat() {
    const t = raidThreats[0];
    if (!t) return;
    const u = t.unit;
    if (SF.render3d && SF.render3d.focusTile) SF.render3d.focusTile(u.col, u.row);
    if (SF.game && SF.game.selectUnit && (!u.owner || u.owner === 'player')) SF.game.selectUnit(u);
    const el = $('raidAlert');
    if (el) el.style.display = 'none';
  }

  /* ---------- меню ---------- */

  const VERSION = '3.15';
  // Ссылка ведёт на APK, собранный из этой же версии (см. android/BUILD.md).
  const APK_FILE = 'StellarFrontier-3.14.apk';   // APK обновляется отдельной сборкой
  // Ветка, в которой лежит файл, пока APK не влит в main: Pages отдаёт только main,
  // поэтому при расхождении версий качаем напрямую из GitHub, а не ловим 404.
  const APK_BRANCH = 'v314-big-planet';
  const apkUrl = () => APK_FILE.indexOf(VERSION) === 0
    ? 'https://r1aven15.github.io/stellar-frontier/' + APK_FILE
    : 'https://github.com/r1aven15/stellar-frontier/raw/' + APK_BRANCH + '/' + APK_FILE;
  const apkIsStale = () => APK_FILE.indexOf(VERSION) !== 0;

  /** Модалка сохранений: 3 ручных слота + экспорт/импорт файла. */
  function showSaves(state) {
    const modal = $('saveModal');
    if (!modal || !SF.state) return;
    const total = SF.state.SLOTS || 3;

    const rowsHtml = () => {
      const rows = [];
      for (let n = 1; n <= total; n++) {
        const info = SF.state.slotInfo(n);
        const meta = info.empty ? 'пусто' : info.planet + ' · ход ' + info.turn + ' · ' + info.faction;
        const when = info.savedAt
          ? new Date(info.savedAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          : '';
        rows.push(
          '<div class="save-row">' +
            '<div class="save-meta"><b>Слот ' + n + '</b><small>' + meta + (when ? ' · ' + when : '') + '</small></div>' +
            '<button class="save-btn" data-save="' + n + '" aria-label="Сохранить в слот ' + n + '">Сохранить</button>' +
            '<button class="save-btn" data-load="' + n + '"' + (info.empty ? ' disabled' : '') +
              ' aria-label="Загрузить слот ' + n + '">Загрузить</button>' +
          '</div>'
        );
      }
      return rows.join('');
    };

    modal.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true" aria-label="Сохранения">' +
        '<div class="modal-head"><h3>💾 СОХРАНЕНИЯ</h3><button class="tp-x" id="savClose" aria-label="Закрыть">✕</button></div>' +
        '<div class="save-list">' + rowsHtml() + '</div>' +
        '<div class="save-foot">' +
          '<button class="save-btn wide" id="savExport">⬇ Экспорт в файл</button>' +
          '<button class="save-btn wide" id="savImport">⬆ Импорт из файла</button>' +
          '<input type="file" id="savFile" accept=".json,application/json" hidden>' +
        '</div>' +
        '<div class="modal-foot">Автосейв идёт отдельно и не перетирает слоты. Файл сейва переносит прогресс между сайтом и APK.</div>' +
      '</div>';
    modal.classList.add('on');

    const close = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
    $('savClose').onclick = close;

    modal.querySelectorAll('[data-save]').forEach((b) => {
      b.onclick = () => {
        const n = +b.getAttribute('data-save');
        if (SF.state.saveSlot(n, state)) toast('💾 Сохранено в слот ' + n, 'ok');
        else toast('Не удалось сохранить: хранилище занято', 'warn');
        const list = modal.querySelector('.save-list');
        if (list) list.innerHTML = rowsHtml();
        modal.querySelectorAll('[data-load]').forEach((x) => { if (x.getAttribute('data-load') === String(n)) x.disabled = false; });
        modal.querySelectorAll('[data-save]').forEach((x) => { x.onclick = b.onclick; });
      };
    });

    modal.querySelectorAll('[data-load]').forEach((b) => {
      b.onclick = () => {
        const n = +b.getAttribute('data-load');
        const data = SF.state.loadSlot(n);
        if (!data) { toast('Слот пуст', 'warn'); return; }
        close();
        if (SF.game.loadFromData) SF.game.loadFromData(data);
      };
    });

    $('savExport').onclick = () => {
      try {
        const data = SF.state.snapshot(state);
        const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'stellar-frontier-save-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
        toast('⬇ Файл сейва сохранён', 'ok');
      } catch (e) { toast('Не удалось выгрузить сейв', 'warn'); }
    };

    $('savImport').onclick = () => { const f = $('savFile'); if (f) f.click(); };
    $('savFile').onchange = (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result));
          if (!data || data.v !== 3) { toast('Это не файл сейва Stellar Frontier', 'warn'); return; }
          close();
          if (SF.game.loadFromData) SF.game.loadFromData(data);
        } catch (e) { toast('Файл повреждён', 'warn'); }
      };
      reader.readAsText(file);
    };
  }

  function showMenu(state) {
    const modal = $('menuModal');
    if (!modal) return;
    const g = state.galaxy || {};
    const fd = SF.PLAYER_FACTIONS.find((f) => f.id === g.faction);
    const d = SF.DIFFICULTY[g.difficulty || 'normal'];
    const inApp = !!root.SFAndroid;
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>⚙ МЕНЮ</h3><span class="sci-pill">v${VERSION}</span>
          <button class="tp-x" id="menuClose">✕</button></div>
        <div class="menu-grid">
          <button class="menu-btn" id="menuFaction"><i>🎭</i><b>Фракция</b><small>${fd ? fd.name : 'не выбрана'}</small></button>
          <button class="menu-btn" id="menuDiff"><i>🎚</i><b>Сложность</b><small>${d.icon} ${d.name}</small></button>
          <button class="menu-btn" id="menuPromo"><i>🎁</i><b>Промокод</b><small>${(g.promos || []).length} активировано</small></button>
          <button class="menu-btn" id="menuUpdate"><i>🔄</i><b>Обновить игру</b><small>${inApp ? 'проверить новую версию' : 'перезагрузить страницу'}</small></button>
          ${inApp ? '' : '<button class="menu-btn" id="menuApk"><i>📱</i><b>Скачать APK</b><small>' +
            (apkIsStale() ? 'Android, офлайн · сборка ' + APK_FILE.match(/[\d.]+(?=\.apk)/)[0] : 'Android, офлайн') +
            '</small></button>'}
          <button class="menu-btn" id="menuSaves"><i>💾</i><b>Сохранения</b><small>3 слота, экспорт в файл</small></button>
          <button class="menu-btn" id="menuSettings"><i>🎛</i><b>Настройки</b><small>графика, яркость, звук</small></button>
          <button class="menu-btn" id="menuHelp"><i>❓</i><b>Как играть</b><small>краткая памятка</small></button>
          <button class="menu-btn" id="menuTutorial"><i>🎓</i><b>Обучение</b><small>${SF.tutorial && SF.tutorial.isDone() ? 'пройдено · пройти заново' : 'не пройдено'}</small></button>
          <button class="menu-btn danger" id="menuReset"><i>🧹</i><b>Сбросить прогресс</b><small>начать заново</small></button>
        </div>
        <div class="menu-update" id="menuUpdateMsg"></div>
        <div class="modal-foot">${inApp ? 'APK-версия: обновление подтягивает свежий билд с сервера и перезапускает игру.' : 'Браузерная версия: обновление просто перезагружает страницу.'}</div>
      </div>`;
    modal.classList.add('on');
    const close = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
    $('menuClose').onclick = close;
    $('menuFaction').onclick = () => { close(); showFactionPick(state); };
    $('menuDiff').onclick = () => { close(); showFactionPick(state); };
    $('menuPromo').onclick = () => { close(); showPromo(state); };
    $('menuHelp').onclick = () => { close(); showHelp(); };
    const tutBtn = $('menuTutorial');
    if (tutBtn) tutBtn.onclick = () => {
      close();
      if (SF.tutorial) SF.tutorial.restart();
      if (SF.ui && SF.ui.toast) SF.ui.toast('Обучение: семь шагов от высадки до колонии', 'ok');
    };
    const menuSaves = $('menuSaves');
    if (menuSaves) menuSaves.onclick = () => { close(); showSaves(state); };
    const menuSet = $('menuSettings');
    if (menuSet) menuSet.onclick = () => { close(); if (SF.settings) SF.settings.open(); };
    const apkBtn = $('menuApk');
    if (apkBtn) apkBtn.onclick = () => {
      root.open(apkUrl(), '_blank');
    };
    $('menuUpdate').onclick = () => {
      const msg = $('menuUpdateMsg');
      if (root.SFAndroid && root.SFAndroid.checkUpdate) {
        msg.textContent = 'Проверяю обновления…';
        root.SFAndroid.checkUpdate();
      } else {
        msg.textContent = 'Перезагружаю…';
        setTimeout(() => root.location.reload(), 400);
      }
    };
    $('menuReset').onclick = () => {
      if (!root.confirm('Стереть весь прогресс и начать заново? Настройки останутся.')) return;
      if (SF.settings && SF.settings.wipeProgress) SF.settings.wipeProgress();
      else { try { root.localStorage.removeItem(SF.CONFIG.SAVE_KEY); } catch (e) {} }
      root.location.reload();
    };
  }

  function showHelp() {
    const modal = $('menuModal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>❓ КАК ИГРАТЬ</h3><button class="tp-x" id="helpClose">✕</button></div>
        <div class="help-list">
          <p><b>1. Терраформируй.</b> Корабль летает по гексам, тратит энергию. Очищай, озеленяй, грей — доведи атмосферу до «Пригодной», температуру к 288K, радиацию ниже 45.</p>
          <p><b>2. Колонизируй.</b> Когда планета готова — основать колонию. За это дают ресурсы, кристаллы и первую эпоху.</p>
          <p><b>3. Развивай эпохи.</b> Очки развития (население, постройки, технологии, биомы) открывают эпохи: Заселение → Индустрия → Биоинженерия → Сингулярность. В каждой эпохе новые постройки и юниты.</p>
          <p><b>4. Крути рулетку.</b> На карте 8 аномалий — наступи любым юнитом или кораблём и получи бонус: ресурсы, кристаллы, технологию или юнита.</p>
          <p><b>5. Строй космодром</b> (эпоха Индустрия + технология «Орбитальная верфь») и лети к следующей планете с резервом.</p>
          <p><b>6. Коды:</b> 🎁 в меню — промокоды. <code>ADMIN</code> — админ-режим для тестов: ресурсы, кристаллы, бесплатные покупки.</p>
        </div>
        <div class="help-list">
          <p><b>Постройки качаются.</b> Ферма, шахта и генератор имеют 3 уровня: встань юнитом-строителем на готовую постройку и нажми «⬆ Улучшить». Ферма: Ферма → Гидропоника → Агрокомплекс. Шахта: Шахта → Буровая → Глубинный карьер. Генератор: Генератор → Реактор → Сингулярный реактор. Инженер строит и улучшает на 1 ход быстрее.</p>
        </div>
        <div class="help-list">
          <p><b>Кто что умеет</b> (выбери юнита — кнопки появятся в панели справа/снизу):</p>
          <p>🔧 <b>Рабочий</b> — ферма, шахта, генератор на своём гексе.<br>
             🏕️ <b>Колонист</b> — основывает поселение (не ближе ${CONFIG.SETTLEMENT_MIN_DIST} гексов от столицы).<br>
             🛠️ <b>Инженер</b> — строит улучшения за 1 ход, ставит <b>турель</b> (защита от набегов) и ремонтирует колонию.<br>
             🚜 <b>Экскаватор</b> — разрабатывает жилу: разовый металл/биомасса с гекса (3 раза).<br>
             🔭 <b>Разведчик</b> — открывает туман вокруг (радиус 2).<br>
             🛸 <b>Дрон</b> — летает над водой и горами, открывает туман радиусом 3.<br>
             ⚕️ <b>Медик</b> — лечит соседние юниты и колонию.<br>
             🧠 <b>Савант</b> — +5 🔬 за действие.<br>
             🌳 <b>Садовник</b> — превращает гекс в биом.<br>
             🛡️🤖🗿🏴 <b>Бойцы</b> — атакуют корабли и колонии рядом, умеют «окопаться» (лечение + удар ×1.5).</p>
        </div>
      </div>`;
    modal.classList.add('on');
    $('helpClose').onclick = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
  }

  /* ---------- выбор фракции и сложности ---------- */

  function showFactionPick(state) {
    const modal = $('factionModal');
    if (!modal) return;
    const g = state.galaxy || {};
    const cur = g.faction || 'helios';
    const curD = g.difficulty || 'normal';
    modal.innerHTML = `
      <div class="modal-card wide">
        <div class="modal-head"><h3>🎭 ФРАКЦИЯ И СЛОЖНОСТЬ</h3>
          <button class="tp-x" id="facClose">✕</button></div>
        <p class="modal-sub">Фракция даёт постоянные бонусы и уникального юнита. Сложность меняет экономику и агрессию соседей. Применится со следующей высадки.</p>
        <div class="faction-grid">
          ${SF.PLAYER_FACTIONS.map((f) => {
            const U = SF.UNITS[f.unique];
            return `<button class="faction-card ${f.id === cur ? 'on' : ''}" data-fac="${f.id}" style="--fc:${f.css}">
              <span class="fc-icon">${f.icon}</span>
              <b>${f.name}</b>
              <small>${f.desc}</small>
              <span class="fc-unit">${U.icon} ${U.name}: ${U.desc}</span>
            </button>`;
          }).join('')}
        </div>
        <div class="diff-row">
          ${Object.keys(SF.DIFFICULTY).map((k) => {
            const d = SF.DIFFICULTY[k];
            return `<button class="diff-btn ${k === curD ? 'on' : ''}" data-diff="${k}">
              <b>${d.icon} ${d.name}</b><small>${d.desc}</small></button>`;
          }).join('')}
        </div>
        <button class="btn-primary" id="facOk">Готово</button>
      </div>`;
    modal.classList.add('on');
    modal.querySelectorAll('[data-fac]').forEach((el) => {
      el.onclick = () => {
        SF.game.chooseFaction(el.getAttribute('data-fac'));
        modal.querySelectorAll('[data-fac]').forEach((x) => x.classList.toggle('on', x === el));
      };
    });
    modal.querySelectorAll('[data-diff]').forEach((el) => {
      el.onclick = () => {
        SF.game.chooseDifficulty(el.getAttribute('data-diff'));
        modal.querySelectorAll('[data-diff]').forEach((x) => x.classList.toggle('on', x === el));
      };
    });
    $('facOk').onclick = () => { modal.classList.remove('on'); modal.innerHTML = ''; SF.game.audio.click(); };
    $('facClose').onclick = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
  }

  /* ---------- эпохи ---------- */

  function showEra(state) {
    const modal = $('eraModal');
    if (!modal) return;
    const era = SF.state.eraInfo(state);
    modal.innerHTML = `
      <div class="modal-card">
        <div class="modal-head"><h3>🕰 ЭПОХИ РАЗВИТИЯ</h3>
          <span class="sci-pill">${era.score} очков</span>
          <button class="tp-x" id="eraClose">✕</button></div>
        <div class="era-list">
          ${SF.ERAS.map((e, i) => {
            const done = i < era.index, now = i === era.index;
            return `<div class="era-row ${done ? 'done' : now ? 'now' : 'locked'}">
              <span class="era-ico">${e.icon}</span>
              <div class="era-body"><b>${e.name}</b><small>${e.desc}</small>
                <span class="era-need">${i === 0 ? 'старт' : e.score + ' очков развития'}</span></div>
              <span class="era-state">${done ? '✓' : now ? 'сейчас' : '🔒'}</span>
            </div>`;
          }).join('')}
        </div>
        <div class="modal-foot">Очки развития: население ×3, каждая постройка ×4, поселение 8+, технологии ×6, улучшения ×3, биомы и океаны +1.</div>
      </div>`;
    modal.classList.add('on');
    $('eraClose').onclick = () => { modal.classList.remove('on'); modal.innerHTML = ''; };
  }

  function init() {
    $('btnTurn').onclick = () => { SF.game.audio.click(); SF.game.endTurn(); };
    $('camL').onclick = () => SF.camera.rotate(-1);
    $('camR').onclick = () => SF.camera.rotate(1);
    $('btnTech').onclick = () => { SF.game.audio.click(); openTech(SF.game.state); };
    const nextBtn = $('btnNextUnit');
    if (nextBtn) nextBtn.onclick = () => { SF.game.nextReadyUnit(); };
    const codexBtn = $('btnCodex');
    if (codexBtn) codexBtn.onclick = () => { SF.game.audio.click(); SF.codex.show('units'); };
    const codexBtnM = $('btnCodexM');
    if (codexBtnM) codexBtnM.onclick = () => { SF.game.audio.click(); SF.codex.show('units'); };
    const diploBtn = $('btnDiplo');
    if (diploBtn) diploBtn.onclick = () => { SF.game.audio.click(); showDiplomacy(SF.game.state); };
    $('btnBack').onclick = () => { SF.game.audio.click(); SF.game.backToGalaxy(); };
    const eraBtn = $('btnEra');
    if (eraBtn) eraBtn.onclick = () => { SF.game.audio.click(); showEra(SF.game.state); };
    const menuBtn = $('btnMenu');
    if (menuBtn) menuBtn.onclick = () => { SF.game.audio.click(); showMenu(SF.game.state); };
    const councilBtn = $('hudCouncilBtn');
    if (councilBtn) councilBtn.onclick = () => { SF.game.audio.click(); showCouncil(SF.game.state); };
    const goalsBtn = $('hudGoalsBtn');
    if (goalsBtn) goalsBtn.onclick = () => { SF.game.audio.click(); showGoals(SF.game.state); };
    const advChip = $('advisorChip');
    if (advChip) advChip.onclick = () => {
      const st = SF.game.state;
      if (!st || !SF.advisor) return;
      SF.game.audio.click();
      SF.advisor.act(st, SF.advisor.next(st));
    };
    const journalBtn = $('btnJournal');
    if (journalBtn) journalBtn.onclick = () => { SF.game.audio.click(); showJournal(SF.game.state && SF.game.state.galaxy); };
    const promoBtn = $('btnPromo');
    if (promoBtn) promoBtn.onclick = () => { SF.game.audio.click(); showPromo(SF.game.state); };

    const setBtn = $('btnSettings');
    if (setBtn) setBtn.onclick = () => { SF.game.audio.click(); if (SF.settings) SF.settings.open(); };

    const raShow = $('raidAlertShow');
    if (raShow) raShow.onclick = () => { SF.game.audio.click(); focusThreat(); };
    const raClose = $('raidAlertClose');
    if (raClose) raClose.onclick = () => { const el = $('raidAlert'); if (el) el.style.display = 'none'; };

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

    /* Видимая модалка: для Esc и ловушки фокуса нужна верхняя. */
    function topModal() {
      const list = document.querySelectorAll('.modal.on');
      return list.length ? list[list.length - 1] : null;
    }

    function closeModal(m) {
      const x = m.querySelector('.tp-x');
      if (x) { x.click(); return; }
      m.classList.remove('on');
      m.innerHTML = '';
    }

    /** Tab не должен уводить фокус из модалки — иначе клавиатура «теряется». */
    function trapFocus(e, m) {
      const items = [...m.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((el) => !el.disabled && el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }

    root.addEventListener('keydown', (e) => {
      // кодек перехватывает Esc и не даёт пробелу закончить ход
      if (SF.codex && SF.codex.isOpen()) {
        if (e.key === 'Escape') { SF.codex.close(); e.preventDefault(); }
        if (e.code === 'Space' || e.key === 'Enter') e.preventDefault();
        return;
      }
      if (e.code === 'Space' || e.key === 'Enter') {
        if (SF.game.state && SF.game.state.screen === 'mission') {
          e.preventDefault();
          SF.game.endTurn();
        }
      }
      if (e.key === 'Tab') {
        if (SF.game.state && SF.game.state.screen === 'mission') {
          e.preventDefault();
          SF.game.nextReadyUnit();
        }
      }
      const modal = topModal();
      if (modal) {
        if (e.key === 'Escape') { e.preventDefault(); closeModal(modal); return; }
        if (e.key === 'Tab') { trapFocus(e, modal); return; }
        return;   // остальные горячие клавиши под модалкой не работают
      }
      if (e.key === 'Escape') {
        closeTech();
        if (SF.game && SF.game.state && SF.game.state.screen === 'mission' && SF.game.unit) {
          SF.game.clearSelection();
        } else {
          hidePanels();
        }
        return;
      }

      // Пока открыт полёт или орбита, буквы принадлежат им (WASD, Q/E).
      if ((SF.flight && SF.flight.isOpen && SF.flight.isOpen())
        || (SF.orbit && SF.orbit.isOpen && SF.orbit.isOpen())) return;
      const tag = (e.target && e.target.tagName) || '';
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const st = SF.game && SF.game.state;
      if (!st) return;
      const k = e.key.toLowerCase();
      if (k === 'm') { e.preventDefault(); showMenu(st); }
      else if (k === 'h') { e.preventDefault(); showHelp(); }
      else if (k === 'g') { e.preventDefault(); showGoals(st); }
      else if (k === 'j') { e.preventDefault(); showJournal(st); }
      else if (k === 'k') { e.preventDefault(); showCouncil(st); }
      else if (k === 'b') { e.preventDefault(); showSaves(st); }
      else if (k === 'p') { e.preventDefault(); if (SF.settings) SF.settings.open(); }
    });
  }

  /* ---------- загрузчик ---------- */

  let loaderEl = null;
  let busyDepth = 0;

  /** Показать/спрятать экран загрузки. pct — 0..100 (необязательно). */
  function loader(on, text, pct) {
    if (!loaderEl) loaderEl = $('loader');
    if (!loaderEl) return;
    const fill = $('loaderFill');
    const label = $('loaderText');
    if (text && label) label.textContent = text;
    if (pct !== undefined && fill) fill.style.width = Math.max(4, Math.min(100, pct)) + '%';
    loaderEl.classList.toggle('on', !!on);
  }

  /** Выполнить тяжёлую синхронную работу под загрузчиком.
   *  Два кадра ожидания нужны, чтобы браузер успел нарисовать оверлей:
   *  иначе «Загрузка…» появится уже после того, как всё закончилось. */
  function busy(text, fn) {
    busyDepth++;
    loader(true, text || 'Загрузка…', 30);
    let done = false;
    const finish = (result) => {
      if (done) return result;
      done = true;
      busyDepth = Math.max(0, busyDepth - 1);
      if (!busyDepth) loader(false);
      return result;
    };
    root.requestAnimationFrame(() => root.requestAnimationFrame(() => {
      try {
        const r = fn();
        finish(r);
      } catch (e) {
        finish();
        throw e;
      }
    }));
  }

  SF.ui = {
    loader, busy,
    showOutpostPanel,
    init, showScreen, renderGalaxy, syncMission, renderLog,
    showTilePanel, showShipPanel, showUnitPanel, hidePanels, showResult: renderResult, surveyHtml, showTrade,
    showGoals, showJournal, showCouncil, showSaves,
    showDiplomacy, closeDiplomacy, hideResult, showScreen, showFlight, closeFlight, spaceportHtml,
    renderResult, toast, bar, costText, openTech, closeTech,
    setTurnBusy, setAIBanner,
    showRoulette, showPromo, showMenu, showHelp, showFactionPick, showEra,
    raidAlert, focusThreat,
    get currentScreen() { return currentScreen; },
    get version() { return VERSION; }
  };
})(window);
