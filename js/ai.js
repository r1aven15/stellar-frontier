/* ============================================================
   Stellar Frontier: Exodus — ИИ-фракции
   Простой FSM: исследовать → найти цель → терраформировать →
   основать колонию → растить население.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS } = SF;
  const H = SF.hex;

  /** Обход в ширину по гексам до ближайшего подходящего тайла. */
  function bfsToward(state, start, predicate) {
    const seen = new Set([SF.state.idx(start.col, start.row)]);
    const queue = [{ col: start.col, row: start.row, first: null }];
    while (queue.length) {
      const cur = queue.shift();
      const t = SF.state.tileAt(state, cur.col, cur.row);
      if (t && predicate(t) && cur.first) return cur.first;
      const nb = H.neighbors(cur.col, cur.row);
      for (let i = 0; i < nb.length; i++) {
        const k = SF.state.idx(nb[i].col, nb[i].row);
        if (seen.has(k)) continue;
        const nt = SF.state.tileAt(state, nb[i].col, nb[i].row);
        if (!nt || !TILES[nt.type].walk) continue;
        seen.add(k);
        queue.push({ col: nb[i].col, row: nb[i].row, first: cur.first || { col: nb[i].col, row: nb[i].row } });
      }
    }
    return null;
  }

  /** Кандидаты под терраформирование в радиусе 2 от корабля ИИ. */
  function terraformCandidates(state, f) {
    const out = [];
    for (let row = 0; row < CONFIG.ROWS; row++) {
      for (let col = 0; col < CONFIG.COLS; col++) {
        const t = SF.state.tileAt(state, col, row);
        if (!t || t.work) continue;
        if (H.distance(f.ship, t) > 2) continue;
        if (t.type === 'desert' || t.type === 'toxic') out.push(t);
      }
    }
    return out;
  }

  function chooseAction(state, f) {
    const cand = terraformCandidates(state, f);

    if (state.planet.atmo < 3 && cand.length) {
      const toxic = cand.find((t) => t.type === 'toxic');
      const desert = cand.find((t) => t.type === 'desert');
      if (toxic && (state.planet.rad > CONFIG.RAD_MAX_COLONY || !desert)) {
        return { type: 'terraform', col: toxic.col, row: toxic.row, key: 'cleanse' };
      }
      if (desert) return { type: 'terraform', col: desert.col, row: desert.row, key: 'green' };
      if (toxic) return { type: 'terraform', col: toxic.col, row: toxic.row, key: 'green' };
    }

    if (Math.abs(state.planet.temp - CONFIG.TARGET_TEMP) > CONFIG.TEMP_TOLERANCE && cand.length) {
      const t = cand[0];
      return { type: 'terraform', col: t.col, row: t.row, key: state.planet.temp > CONFIG.TARGET_TEMP ? 'cool' : 'heat' };
    }

    if (cand.length === 0) {
      const step = bfsToward(state, f.ship, (t) => (t.type === 'desert' || t.type === 'toxic') && !t.work);
      if (step) return { type: 'move', to: step };
    }
    return null;
  }

  /**
   * Решение ИИ на один ход.
   * @returns {{type:string}|null}
   */
  /** Свободный гекс под аванпост рядом с колонией. */
  function outpostSpot(state, f) {
    const from = f.colony;
    for (let radius = 2; radius <= 4; radius++) {
      for (let row = 0; row < CONFIG.ROWS; row++) {
        for (let col = 0; col < CONFIG.COLS; col++) {
          const t = SF.state.tileAt(state, col, row);
          if (!t || !TILES[t.type].walk) continue;
          if (H.distance({ col, row }, from) !== radius) continue;
          if (state.colony && H.distance({ col, row }, state.colony) < CONFIG.SETTLEMENT_MIN_DIST) continue;
          if ((f.outposts || []).some((o) => H.distance(o, t) < CONFIG.SETTLEMENT_MIN_DIST)) continue;
          if (t.improve || t.work) continue;
          return t;
        }
      }
    }
    return null;
  }

  /** Путь по гексам до цели (массив шагов), с учётом проходимости. */
  function pathToward(state, from, target, limit) {
    const startK = SF.state.idx(from.col, from.row);
    const goalK = SF.state.idx(target.col, target.row);
    const prev = new Map([[startK, null]]);
    const queue = [{ col: from.col, row: from.row }];
    let found = false;
    while (queue.length && !found) {
      const cur = queue.shift();
      const nb = H.neighbors(cur.col, cur.row);
      for (let i = 0; i < nb.length; i++) {
        const k = SF.state.idx(nb[i].col, nb[i].row);
        if (prev.has(k)) continue;
        const t = SF.state.tileAt(state, nb[i].col, nb[i].row);
        if (!t || !TILES[t.type].walk) continue;
        prev.set(k, SF.state.idx(cur.col, cur.row));
        if (k === goalK) { found = true; break; }
        queue.push(nb[i]);
      }
    }
    if (!prev.has(goalK)) return [];
    const path = [];
    let k = goalK;
    while (k !== startK && k !== null && k !== undefined) {
      path.unshift({ col: k % CONFIG.COLS, row: Math.floor(k / CONFIG.COLS) });
      k = prev.get(k);
    }
    return limit ? path.slice(0, limit) : path;
  }

  /** Свободный гекс рядом с точкой для появления юнита. */
  function freeSpot(state, at) {
    const nb = H.neighbors(at.col, at.row);
    for (let i = 0; i < nb.length; i++) {
      const t = SF.state.tileAt(state, nb[i].col, nb[i].row);
      if (!t || !TILES[t.type].walk) continue;
      if (SF.state.unitsAt(state, nb[i].col, nb[i].row).length) continue;
      return { col: nb[i].col, row: nb[i].row };
    }
    return null;
  }

  /** Куда идти рейдеру: ближайшая цель игрока. */
  function raidTarget(state, unit) {
    const targets = [];
    if (state.colony) targets.push({ col: state.colony.col, row: state.colony.row });
    (state.outposts || []).forEach((o) => targets.push({ col: o.col, row: o.row }));
    (state.units || []).forEach((u) => {
      if (u.alive !== false && (!u.owner || u.owner === 'player')) targets.push({ col: u.col, row: u.row });
    });
    let best = null;
    targets.forEach((t) => {
      const d = H.distance(unit, t);
      if (!best || d < best.d) best = { d, t };
    });
    return best ? best.t : null;
  }

  /** Гекс под улучшение рядом с колонией ИИ. */
  function improveSpot(state, f) {
    const centers = [f.colony].concat(f.outposts || []);
    for (let r = 1; r <= 3; r++) {
      for (let row = 0; row < CONFIG.ROWS; row++) {
        for (let col = 0; col < CONFIG.COLS; col++) {
          const t = SF.state.tileAt(state, col, row);
          if (!t || !TILES[t.type].walk) continue;
          if (t.improve || t.work) continue;
          if (SF.state.isSettlementTile(state, t)) continue;
          if (state.colony && H.distance({ col, row }, state.colony) < 2) continue;
          const near = centers.some((c) => H.distance(c, { col, row }) === r);
          if (!near) continue;
          const key = (t.type === 'rock' || t.type === 'vein' || t.type === 'crater') ? 'mine'
            : (t.type === 'desert' || t.type === 'biome' || t.type === 'toxic') ? 'farm' : 'solar';
          return { tile: t, key };
        }
      }
    }
    return null;
  }

  /**
   * План на ход: до 3 действий — армия, развитие, экспансия.
   * @returns {Array<{type:string}>}
   */
  function planActions(state, f) {
    const acts = [];
    if (f.defeated) return acts;
    if (f.ship && f.ship.dead && !f.colony) return acts;
    if (state.turn < CONFIG.AI_START_TURN) return [{ type: 'wait' }];

    const aggro = f.aggro || 0;

    // --- армия: рейдеры идут к игроку ---
    const mine = (state.units || []).filter((u) => u.owner === f.id && u.alive !== false);
    mine.forEach((u) => {
      if (u.moves <= 0) return;
      // рядом цель — бьём
      const nearColony = state.colony && H.distance(u, state.colony) <= 1;
      const nearUnit = (state.units || []).find((p) => p.alive !== false && (!p.owner || p.owner === 'player')
        && H.distance(u, p) === 1);
      if (nearColony) { acts.push({ type: 'raidColony', unit: u }); return; }
      if (nearUnit) { acts.push({ type: 'raidUnit', unit: u, target: nearUnit }); return; }
      const tgt = raidTarget(state, u);
      if (!tgt) return;
      // идём к цели, но не встаём на сам гекс поселения — бьём с соседнего
      const path = pathToward(state, u, tgt, u.moves).filter((p) => !SF.state.isSettlementTile(state, { col: p.col, row: p.row }));
      if (path.length) acts.push({ type: 'raidMove', unit: u, path });
    });

    // --- найм рейдера (только враждебные и с колонией) ---
    const maxRaiders = 1 + Math.min(1, Math.floor(aggro / 3));
    if (f.colony && f.hostile && mine.length < maxRaiders && (f.budget || 0) >= 18 && aggro >= 1) {
      const spot = freeSpot(state, f.colony);
      if (spot) acts.push({ type: 'raider', col: spot.col, row: spot.row });
    }

    // --- удар по колонии с орбиты (по нарастающей) ---
    if (f.hostile && state.colony && (f.budget || 0) > 30 && state.turn % 3 === 0) {
      acts.push({ type: 'strike' });
    }

    // --- развитие ---
    if (f.colony) {
      const farms = f.colony.buildings.farm || 0;
      const labs = f.colony.buildings.lab || 0;
      if (farms < 3 && (f.budget || 0) >= 18) acts.push({ type: 'build', key: 'farm' });
      else if (labs < 1 && (f.budget || 0) >= 26) acts.push({ type: 'build', key: 'lab' });
      else if ((f.budget || 0) >= 30 && (f.colony.buildings.mine || 0) < 2) acts.push({ type: 'build', key: 'mine' });

      if (acts.length < 3 && (f.budget || 0) >= 14 && (f.improves || 0) < 6) {
        const spot = improveSpot(state, f);
        if (spot) acts.push({ type: 'improve', col: spot.tile.col, row: spot.tile.row, key: spot.key });
      }

      if (f.pop >= CONFIG.AI_OUTPOST_POP && (f.budget || 0) >= 30 && (f.outposts || []).length < 2) {
        const spot = outpostSpot(state, f);
        if (spot) acts.push({ type: 'outpost', col: spot.col, row: spot.row });
      }
      acts.push({ type: 'grow' });
      return acts.slice(0, 4);
    }

    // --- колонизация ---
    const check = SF.state.canColonize(state);
    if (check.ok && (f.readyTurns || 0) >= CONFIG.AI_READY_DELAY) {
      const spots = H.neighbors(f.ship.col, f.ship.row).filter((p) => {
        const t = SF.state.tileAt(state, p.col, p.row);
        if (!t || !TILES[t.type].walk) return false;
        if (state.colony && state.colony.col === p.col && state.colony.row === p.row) return false;
        return true;
      });
      if (spots.length) return [{ type: 'colony', col: spots[0].col, row: spots[0].row }];
    }
    if (check.ok) return [{ type: 'wait' }];

    const act = chooseAction(state, f);
    if (act) return [act];
    return [{ type: 'wait' }];
  }

  /** Совместимость: один ход = первое действие плана. */
  function planTurn(state, f) {
    const list = planActions(state, f);
    return list[0] || null;
  }

  /**
   * Применить действие ИИ к состоянию.
   * @returns {{ok:boolean, text:string, tile?:object}}
   */
  function apply(state, f, action) {
    if (!action) return { ok: false, text: '' };

    if (action.type === 'move') {
      f.ship.col = action.to.col;
      f.ship.row = action.to.row;
      return { ok: true, text: `${f.short}: корабль перемещён` };
    }

    if (action.type === 'terraform') {
      const t = SF.state.tileAt(state, action.col, action.row);
      if (!t || t.work) return { ok: false, text: '' };
      const A = ACTIONS[action.key];
      const turns = A.turns + 2;
      t.work = { key: action.key, left: turns, total: turns, owner: f.id };
      return { ok: true, text: `${f.short}: ${A.name.toLowerCase()} (${turns} х.)`, tile: t };
    }

    if (action.type === 'raider') {
      if ((f.budget || 0) < 18) return { ok: false, text: '' };
      const t = SF.state.tileAt(state, action.col, action.row);
      if (!t || !TILES[t.type].walk) return { ok: false, text: '' };
      if (SF.state.unitsAt(state, action.col, action.row).length) return { ok: false, text: '' };
      f.budget -= 18;
      const hp = 10 + Math.round((f.aggro || 0) * 2);
      state.units.push({
        id: state.nextUnitId++, type: 'raider', owner: f.id,
        col: action.col, row: action.row, moves: 2, maxMoves: 2,
        alive: true, hp, maxHp: hp, atk: 4 + Math.round((f.aggro || 0) * 1.2)
      });
      return { ok: true, text: `${f.short}: рейдер вылетел на охоту`, unit: true };
    }

    if (action.type === 'raidMove') {
      const u = action.unit;
      if (!u || u.alive === false) return { ok: false, text: '' };
      const last = action.path[action.path.length - 1];
      if (SF.state.unitsAt(state, last.col, last.row).length) return { ok: false, text: '' };
      u.col = last.col;
      u.row = last.row;
      u.moves = Math.max(0, u.moves - action.path.length);
      return { ok: true, text: '', unit: true, move: true };
    }

    if (action.type === 'raidColony') {
      const u = action.unit;
      if (!u || !state.colony) return { ok: false, text: '' };
      const dmg = Math.max(2, Math.round((u.atk || 5) * 0.8));
      state.colonyHp = Math.max(0, (state.colonyHp || 100) - dmg);
      u.moves = Math.max(0, u.moves - 1);
      // Турели колонии отстреливаются: рейдер получает 4 урона за удар.
      const turrets = (state.colony.buildings.turret || 0) + (state.colony.buildings.radar || 0) * 0.5;
      if (turrets > 0) {
        u.hp = (u.hp || 10) - Math.round(4 + turrets * 2);
        if (u.hp <= 0) {
          SF.state.killUnit(state, u);
          return { ok: true, text: `${f.short}: рейдер сбит турелями! (−${dmg} колонии)`, strike: true, unit: true };
        }
      }
      if (state.colonyHp <= 0) {
        state.colony = null;
        state.colonyHp = 100;
        return { ok: true, text: `${f.short}: рейдер снёс вашу колонию!`, strike: true };
      }
      return { ok: true, text: `${f.short}: рейдер бьёт колонию (−${dmg})`, strike: true };
    }

    if (action.type === 'raidUnit') {
      const u = action.unit;
      const p = action.target;
      if (!u || !p || p.alive === false) return { ok: false, text: '' };
      const dmg = u.atk || 5;
      p.hp = (p.hp || 10) - dmg;
      u.moves = Math.max(0, u.moves - 1);
      if (p.hp <= 0) {
        SF.state.killUnit(state, p);
        return { ok: true, text: `${f.short}: ${SF.UNITS[p.type].name} уничтожен`, strike: true };
      }
      return { ok: true, text: `${f.short}: рейдер ранил ${SF.UNITS[p.type].name} (−${dmg})`, strike: true };
    }

    if (action.type === 'improve') {
      const t = SF.state.tileAt(state, action.col, action.row);
      if (!t || t.improve) return { ok: false, text: '' };
      const I = SF.IMPROVEMENTS[action.key];
      const cost = (I.cost.metal || 0) + 6;
      if ((f.budget || 0) < cost) return { ok: false, text: '' };
      f.budget -= cost;
      f.improves = (f.improves || 0) + 1;
      t.improve = { key: action.key, lvl: 1, left: 2, total: 2, owner: f.id };
      return { ok: true, text: `${f.short}: ${I.name.toLowerCase()} у колонии`, tile: t };
    }

    if (action.type === 'strike') {
      const dmg = 6 + Math.round((f.aggro || 0) * 2);
      state.colonyHp = Math.max(0, (state.colonyHp || 100) - dmg);
      f.budget -= 25;
      if (state.colonyHp <= 0 && state.colony) {
        state.colony = null;
        state.colonyHp = 100;
        return { ok: true, text: `${f.short}: колония игрока разрушена!` };
      }
      return { ok: true, text: `${f.short}: удар по вашей колонии (−${dmg})` };
    }

    if (action.type === 'outpost') {
      f.outposts = f.outposts || [];
      f.outposts.push({ col: action.col, row: action.row, pop: 1, food: 0 });
      f.budget -= 30;
      return { ok: true, text: `${f.short}: основан аванпост!`, colony: { col: action.col, row: action.row } };
    }

    if (action.type === 'colony') {
      f.colony = { col: action.col, row: action.row, buildings: { farm: 0, mine: 0, lab: 0 }, hp: 20 };
      f.pop = 1;
      f.readyTurns = 0;
      return { ok: true, text: `${f.short}: основана колония!`, colony: f.colony };
    }

    if (action.type === 'build') {
      const cost = (SF.BUILDINGS[action.key].cost.metal || 0);
      if ((f.budget || 0) < cost) return { ok: false, text: '' };
      f.budget -= cost;
      f.colony.buildings[action.key] = (f.colony.buildings[action.key] || 0) + 1;
      return { ok: true, text: `${f.short}: построена ${SF.BUILDINGS[action.key].name.toLowerCase()}` };
    }

    if (action.type === 'grow') {
      f.pop = +(f.pop + CONFIG.AI_POP_PER_TURN).toFixed(2);
      return { ok: true, text: '' };
    }

    return { ok: false, text: '' };
  }

  /** Экономика ИИ в конце хода. */
  function economyTick(state, f) {
    // Агрессия нарастает со временем: к 12-му ходу соперники идут воевать.
    f.aggro = Math.min(8, (f.aggro || 0) + (state.turn >= 5 ? 0.34 : 0.12));
    const truce = state.turn - (f.truceTurn === undefined ? -99 : f.truceTurn);
    if (f.aggro >= 1.2 && !f.hostile && (f.relation || 40) < 35 && truce > 5) {
      f.hostile = true;
      SF.state.log(state, `⚔️ «${f.short}» переходит к открытой вражде`);
    }
    const income = 9 + Math.floor((f.aggro || 0) * 2) + ((f.outposts || []).length * 3);
    f.budget = (f.budget || 0) + income;
    (state.units || []).forEach((u) => { if (u.owner === f.id) u.moves = u.maxMoves || 2; });
    (f.outposts || []).forEach((o) => {
      o.food += CONFIG.SETTLEMENT_BASE_FOOD - o.pop;
      if (o.food >= CONFIG.SETTLEMENT_POP_FOOD_COST) { o.food -= CONFIG.SETTLEMENT_POP_FOOD_COST; o.pop++; }
    });
    if (f.colony) {
      const farms = f.colony.buildings.farm || 0;
      f.pop = Math.min(CONFIG.COLONY_POP_GOAL, +(f.pop + CONFIG.AI_POP_PER_TURN * (0.6 + farms * 0.5)).toFixed(2));
    }
    const check = SF.state.canColonize(state);
    f.readyTurns = check.ok ? (f.readyTurns || 0) + 1 : 0;
  }

  SF.ai = { planTurn, planActions, apply, economyTick };
})(window);
