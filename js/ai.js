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
  function planTurn(state, f) {
    if (f.pop >= CONFIG.COLONY_POP_GOAL) return null;
    if (state.turn < CONFIG.AI_START_TURN) return { type: 'wait' };

    if (f.colony) {
      const farms = f.colony.buildings.farm || 0;
      if (farms < 3 && f.budget >= 18) return { type: 'build', key: 'farm' };
      if (farms >= 2 && f.budget >= 26 && (f.colony.buildings.lab || 0) < 1) return { type: 'build', key: 'lab' };
      return { type: 'grow' };
    }

    const check = SF.state.canColonize(state);
    if (check.ok && (f.readyTurns || 0) >= CONFIG.AI_READY_DELAY) {
      const spots = H.neighbors(f.ship.col, f.ship.row).filter((p) => {
        const t = SF.state.tileAt(state, p.col, p.row);
        if (!t || !TILES[t.type].walk) return false;
        if (state.colony && state.colony.col === p.col && state.colony.row === p.row) return false;
        return true;
      });
      if (spots.length) return { type: 'colony', col: spots[0].col, row: spots[0].row };
    }
    if (check.ok) return { type: 'wait' };

    const act = chooseAction(state, f);
    if (act) return act;
    return { type: 'wait' };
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

    if (action.type === 'colony') {
      f.colony = { col: action.col, row: action.row, buildings: { farm: 0, mine: 0, lab: 0 } };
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
      f.pop = Math.min(CONFIG.COLONY_POP_GOAL, +(f.pop + CONFIG.AI_POP_PER_TURN).toFixed(2));
      return { ok: true, text: '' };
    }

    return { ok: false, text: '' };
  }

  /** Экономика ИИ в конце хода. */
  function economyTick(state, f) {
    f.budget = (f.budget || 0) + 9;
    if (f.colony) {
      const farms = f.colony.buildings.farm || 0;
      f.pop = Math.min(CONFIG.COLONY_POP_GOAL, +(f.pop + CONFIG.AI_POP_PER_TURN * (0.6 + farms * 0.5)).toFixed(2));
    }
    const check = SF.state.canColonize(state);
    f.readyTurns = check.ok ? (f.readyTurns || 0) + 1 : 0;
  }

  SF.ai = { planTurn, apply, economyTick };
})(window);
