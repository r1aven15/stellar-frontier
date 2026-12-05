/* ============================================================
   Stellar Frontier: Exodus — модель состояния
   Чистые редьюсеры: меняют state и возвращают {ok, message}.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS, BUILDINGS, PLANETS, FACTIONS, EVENTS, ATMOSPHERES } = SF;
  const H = SF.hex;

  /* ================= утилиты ================= */

  /** Детерминированный ГПСЧ (mulberry32). */
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function idx(col, row) { return row * CONFIG.COLS + col; }

  function tileAt(state, col, row) {
    if (col < 0 || row < 0 || col >= CONFIG.COLS || row >= CONFIG.ROWS) return null;
    return state.tiles[idx(col, row)];
  }

  function pickWeighted(rng, weights) {
    let total = 0;
    for (const k in weights) total += weights[k];
    let r = rng() * total;
    for (const k in weights) {
      r -= weights[k];
      if (r <= 0) return k;
    }
    return 'desert';
  }

  /* ================= галактика ================= */

  function createGalaxy() {
    const planets = {};
    PLANETS.forEach((p) => { planets[p.id] = { colonized: false, bestPop: 0, visited: false, rival: null }; });
    return { planets, reserve: { metal: 0, bio: 0, sci: 0, techs: [] } };
  }

  /* ================= генерация планеты ================= */

  function generateTiles(planet, seed) {
    const rng = makeRng(seed);
    const tiles = [];
    for (let row = 0; row < CONFIG.ROWS; row++) {
      for (let col = 0; col < CONFIG.COLS; col++) {
        const type = pickWeighted(rng, planet.weights);
        // Высоты задаются типом рельефа: соседи одного типа — идеально плоско.
        const elev = 0;
        tiles.push({
          col, row, type,
          elev,
          work: null,
          tint: 0.95 + rng() * 0.1
        });
      }
    }

    // Гарантируем пригодную зону вокруг центра: высадка + 3 цели для терраформа.
    const cc = Math.floor(CONFIG.COLS / 2), cr = Math.floor(CONFIG.ROWS / 2);
    const center = tileAt({ tiles }, cc, cr);
    if (center) { center.type = 'desert'; center.elev = 0; center.work = null; }

    const ring = H.neighbors(cc, cr).concat(
      H.neighbors(cc, cr).reduce((acc, n) => acc.concat(H.neighbors(n.col, n.row)), [])
    );
    let fixed = 0;
    for (let i = 0; i < ring.length && fixed < 5; i++) {
      const t = tileAt({ tiles }, ring[i].col, ring[i].row);
      if (!t) continue;
      if (t.type === 'ocean' || t.type === 'rock') { t.type = fixed % 2 ? 'toxic' : 'desert'; t.elev = 0; }
      fixed++;
    }
    return tiles;
  }

  /**
   * Новая миссия.
   * @param {string} planetId
   * @param {{metal:number,bio:number,sci:number,techs:string[]}} [reserve]
   */
  function createMission(planetId, reserve) {
    const def = PLANETS.find((p) => p.id === planetId) || PLANETS[0];
    const seed = (planetId.length * 7919 + Date.now() % 100000) >>> 0;
    const tiles = generateTiles(def, seed);
    const cc = Math.floor(CONFIG.COLS / 2), cr = Math.floor(CONFIG.ROWS / 2);

    const state = {
      screen: 'mission',
      planetId: def.id,
      planet: {
        id: def.id, name: def.name, icon: def.icon, tag: def.tag, pal: def.pal, desc: def.desc,
        atmo: def.atmo, temp: def.temp, rad: def.rad, grav: def.grav, water: 0
      },
      tiles,
      ship: { col: cc, row: cr, energy: CONFIG.SHIP_ENERGY_MAX, maxEnergy: CONFIG.SHIP_ENERGY_MAX },
      colony: null,
      res: {
        metal: 70 + (reserve ? reserve.metal || 0 : 0),
        bio: 30 + (reserve ? reserve.bio || 0 : 0),
        sci: reserve ? reserve.sci || 0 : 0
      },
      techs: reserve && reserve.techs ? reserve.techs.slice() : [],
      factions: [],
      fog: new Array(tiles.length).fill(0),
      turn: 1,
      log: [],
      result: null,
      aiBusy: false
    };

    state.planet.water = tiles.filter((t) => t.type === 'ocean').length;

    // ИИ-фракции: корабли на дальних краях карты.
    const corners = [
      { col: 1, row: 1 }, { col: CONFIG.COLS - 2, row: CONFIG.ROWS - 2 },
      { col: CONFIG.COLS - 2, row: 1 }, { col: 1, row: CONFIG.ROWS - 2 }
    ];
    for (let i = 0; i < Math.min(CONFIG.AI_COUNT, FACTIONS.length); i++) {
      const f = FACTIONS[i];
      const spot = corners[i % corners.length];
      const t = tileAt(state, spot.col, spot.row);
      if (t && !TILES[t.type].walk) t.type = 'desert';
      state.factions.push({
        id: f.id, name: f.name, short: f.short, color: f.color,
        ship: { col: spot.col, row: spot.row },
        colony: null,
        pop: 0,
        budget: 20,
        readyTurns: 0
      });
    }

    log(state, `${def.icon} Высадка на ${def.name}. Начните терраформирование.`);
    updateFog(state);
    return state;
  }

  /* ================= журнал ================= */

  function log(state, text) {
    state.log.unshift({ text, turn: state.turn });
    if (state.log.length > 60) state.log.pop();
  }

  /* ================= туман войны ================= */

  /** @returns {Set<number>} индексы видимых сейчас тайлов */
  function computeVisible(state) {
    const vis = new Set();
    const sources = [];
    if (state.ship) sources.push({ col: state.ship.col, row: state.ship.row, r: CONFIG.SHIP_VISION });
    if (state.colony) sources.push({ col: state.colony.col, row: state.colony.row, r: CONFIG.COLONY_VISION });
    sources.forEach((s) => {
      for (let row = 0; row < CONFIG.ROWS; row++) {
        for (let col = 0; col < CONFIG.COLS; col++) {
          if (H.distance({ col, row }, s) <= s.r) vis.add(idx(col, row));
        }
      }
    });
    return vis;
  }

  /**
   * Обновляет туман: 0 — неисследовано, 1 — исследовано, 2 — видимо.
   * @returns {number[]} список индексов, которые стали видимыми впервые
   */
  function updateFog(state) {
    const vis = computeVisible(state);
    const opened = [];
    for (let i = 0; i < state.fog.length; i++) {
      if (vis.has(i)) {
        if (state.fog[i] !== 2) opened.push(i);
        state.fog[i] = 2;
      } else if (state.fog[i] === 2) {
        state.fog[i] = 1;
      }
    }
    return opened;
  }

  function isVisible(state, col, row) {
    return state.fog[idx(col, row)] === 2;
  }

  /* ================= ресурсы / производство ================= */

  function hasTech(state, id) { return (state.techs || []).indexOf(id) >= 0; }

  function researchTech(state, id) {
    const T = (SF.TECHS || []).find((t) => t.id === id);
    if (!T) return { ok: false, message: 'Неизвестная технология' };
    if (hasTech(state, id)) return { ok: false, message: 'Уже изучено' };
    if (state.res.sci < T.cost) return { ok: false, message: 'Нужно ' + T.cost + ' 🔬' };
    state.res.sci -= T.cost;
    state.techs.push(id);
    log(state, `${T.icon} Изучено: ${T.name}`);
    return { ok: true };
  }

  /* ================= корабль ================= */

  function moveShip(state, target) {
    const ship = state.ship;
    if (!target) return { ok: false, message: 'Нет цели' };
    if (H.distance(ship, target) !== 1) return { ok: false, message: 'Только на соседний гекс' };
    const t = tileAt(state, target.col, target.row);
    if (!t) return { ok: false, message: 'За пределами карты' };
    if (!TILES[t.type].walk) return { ok: false, message: 'Здесь не пройти: ' + TILES[t.type].name };
    if (ship.energy < CONFIG.SHIP_MOVE_COST) return { ok: false, message: 'Не хватает энергии' };
    ship.energy -= CONFIG.SHIP_MOVE_COST;
    ship.col = target.col;
    ship.row = target.row;
    updateFog(state);
    return { ok: true };
  }

  /* ================= терраформирование ================= */

  function actionRange(state, tile) {
    const dShip = H.distance(state.ship, tile);
    const dCol = state.colony ? H.distance(state.colony, tile) : 99;
    return Math.min(dShip, dCol) <= 2;
  }

  function startAction(state, tile, key) {
    const A = ACTIONS[key];
    if (!A) return { ok: false, message: 'Неизвестное действие' };
    if (tile.work) return { ok: false, message: 'Работы уже идут' };
    if (!actionRange(state, tile)) return { ok: false, message: 'Слишком далеко (радиус 2)' };
    if (A.from !== '*' && A.from.indexOf(tile.type) < 0) return { ok: false, message: 'Не подходит для этого гекса' };
    for (const k in A.cost) {
      const have = k === 'energy' ? state.ship.energy : (state.res[k] || 0);
      if (have < A.cost[k]) return { ok: false, message: 'Не хватает ресурсов' };
    }
    for (const k in A.cost) {
      if (k === 'energy') state.ship.energy -= A.cost[k];
      else state.res[k] -= A.cost[k];
    }
    const turns = hasTech(state, 'drone') ? Math.max(1, A.turns - 1) : A.turns;
    tile.work = { key, left: turns, total: turns };
    log(state, `${A.icon} ${A.name}: работы начаты (${turns} х.)`);
    return { ok: true };
  }

  function applyWorkResult(state, tile) {
    const A = ACTIONS[tile.work.key];
    if (A.to) tile.type = A.to;
    if (A.atmo) state.planet.atmo = Math.min(4, state.planet.atmo + A.atmo);
    if (A.temp) state.planet.temp = Math.max(150, Math.min(500, state.planet.temp + A.temp));
    if (A.rad) state.planet.rad = Math.max(0, state.planet.rad + A.rad);
    state.planet.water = state.tiles.filter((t) => t.type === 'ocean').length;
    log(state, `${A.icon} ${A.name} завершено`);
  }

  /* ================= колония ================= */

  function canColonize(state) {
    const p = state.planet;
    const atmoOk = p.atmo >= 3;
    const tempOk = Math.abs(p.temp - CONFIG.TARGET_TEMP) <= CONFIG.TEMP_TOLERANCE;
    const radOk = p.rad <= CONFIG.RAD_MAX_COLONY;
    return { ok: atmoOk && tempOk && radOk, atmoOk, tempOk, radOk };
  }

  function buildColony(state, tile) {
    if (state.colony) return { ok: false, message: 'Колония уже основана' };
    const check = canColonize(state);
    if (!check.ok) return { ok: false, message: 'Планета не готова к колонизации' };
    if (H.distance(state.ship, tile) > 1) return { ok: false, message: 'Нужен соседний гекс' };
    if (!TILES[tile.type].walk) return { ok: false, message: 'Здесь нельзя строить' };
    if (state.res.metal < 30 || state.res.bio < 15) return { ok: false, message: 'Нужно 30 ⛓ и 15 🌿' };
    state.res.metal -= 30;
    state.res.bio -= 15;
    state.colony = {
      col: tile.col, row: tile.row, pop: CONFIG.COLONY_START_POP, food: 0,
      buildings: { farm: 0, mine: 0, lab: 0, dome: 0 }, owner: 'player'
    };
    updateFog(state);
    log(state, '🏙 Колония основана!');
    return { ok: true };
  }

  function buildBuilding(state, key) {
    const B = BUILDINGS[key];
    if (!B) return { ok: false, message: 'Неизвестная постройка' };
    if (!state.colony) return { ok: false, message: 'Сначала основайте колонию' };
    for (const k in B.cost) {
      if ((state.res[k] || 0) < B.cost[k]) return { ok: false, message: 'Не хватает ' + k };
    }
    for (const k in B.cost) state.res[k] -= B.cost[k];
    state.colony.buildings[key] = (state.colony.buildings[key] || 0) + 1;
    log(state, `${B.icon} Построено: ${B.name}`);
    return { ok: true };
  }

  /* ================= ход ================= */

  /**
   * Один ход игрока: работы, производство, события, проверка победы.
   * Фаза ИИ выполняется отдельно (gameplay.js).
   */
  function endTurn(state) {
    // 1. Работы терраформирования.
    state.tiles.forEach((t) => {
      if (!t.work) return;
      t.work.left--;
      if (t.work.left <= 0) {
        applyWorkResult(state, t);
        t.work = null;
      }
    });

    // 2. Пассивные эффекты технологий.
    if (hasTech(state, 'atmo')) state.planet.atmo = Math.min(4, +(state.planet.atmo + 0.08).toFixed(3));
    if (hasTech(state, 'shield')) state.planet.rad = Math.max(0, state.planet.rad - 3);

    // 3. Колония.
    if (state.colony) {
      const c = state.colony;
      const farmBonus = hasTech(state, 'agro') ? 2 : 0;
      const food = CONFIG.COLONY_BASE_FOOD + c.buildings.farm * (CONFIG.COLONY_FOOD_PER_FARM + farmBonus)
        - c.pop * CONFIG.COLONY_FOOD_PER_POP;
      c.food += food;
      if (c.food >= CONFIG.COLONY_POP_FOOD_COST) {
        c.food -= CONFIG.COLONY_POP_FOOD_COST;
        c.pop++;
        log(state, `👶 Население колонии: ${c.pop}`);
      } else if (c.food < 0) {
        c.food = 0;
        if (c.pop > 0 && food < -2) { c.pop--; log(state, `📉 Население упало до ${c.pop}`); }
      }
      state.res.metal += c.buildings.mine * (hasTech(state, 'deep') ? 3 : 2);
      state.res.bio += Math.max(0, Math.floor(c.buildings.farm * 1.5));
      state.res.sci += c.buildings.lab;
      state.planet.rad = Math.max(0, state.planet.rad - c.buildings.lab);
    }

    // 4. Корабль: регенерация энергии у колонии.
    if (state.colony) state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + 12);

    // 5. Случайное событие.
    if (Math.random() < 0.3) {
      const e = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      e.apply(state);
      log(state, `${e.icon} ${e.text}`);
    }

    // 6. Проверки.
    const res = checkEnd(state);
    if (!res) state.turn++;
    updateFog(state);
    return res;
  }

  function checkEnd(state) {
    if (state.colony && state.colony.pop >= CONFIG.COLONY_POP_GOAL) {
      state.result = { win: true, reason: `Население ${state.colony.pop} — планета колонизирована!` };
      state.screen = 'result';
      return state.result;
    }
    if (state.colony && state.colony.pop <= 0) {
      state.result = { win: false, reason: 'Колония погибла: население 0' };
      state.screen = 'result';
      return state.result;
    }
    if (!state.colony && state.ship.energy <= 0) {
      state.result = { win: false, reason: 'Энергия корабля исчерпана, колонии нет' };
      state.screen = 'result';
      return state.result;
    }
    const rival = state.factions.find((f) => f.pop >= CONFIG.COLONY_POP_GOAL);
    if (rival) {
      state.result = { win: false, reason: `${rival.name} колонизировала планету первой` };
      state.screen = 'result';
      return state.result;
    }
    return null;
  }

  /* ================= сохранение ================= */

  function save(state) {
    try {
      const data = {
        v: 2,
        galaxy: state.galaxy,
        mission: state.screen === 'mission' ? state : null,
        screen: state.screen === 'result' ? 'galaxy' : state.screen
      };
      root.localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify(data));
    } catch (e) { /* приватный режим */ }
  }

  function load() {
    try {
      const raw = root.localStorage.getItem(CONFIG.SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.v !== 2) return null;
      return data;
    } catch (e) { return null; }
  }

  SF.state = {
    makeRng, idx, tileAt, createGalaxy, createMission,
    computeVisible, updateFog, isVisible,
    moveShip, startAction, actionRange, buildColony, buildBuilding,
    canColonize, researchTech, hasTech, endTurn, checkEnd, log,
    save, load
  };
})(window);
