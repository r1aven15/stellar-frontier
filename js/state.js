/* ============================================================
   Stellar Frontier: Exodus — модель состояния и редьюсеры
   Все изменения состояния проходят через функции этого модуля.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS, PLANETS, BUILDINGS } = SF;

  /* ---------- утилиты ---------- */

  /** Детерминированный ГПСЧ (mulberry32) — чтобы планета была одинаковой при перезагрузке. */
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Взвешенный выбор ключа из объекта {key: weight}. */
  function weightedPick(rng, weights) {
    const keys = Object.keys(weights);
    let total = 0;
    keys.forEach((k) => { total += weights[k]; });
    let r = rng() * total;
    for (let i = 0; i < keys.length; i++) {
      r -= weights[keys[i]];
      if (r <= 0) return keys[i];
    }
    return keys[keys.length - 1];
  }

  /** Расстояние Чебышёва (8-соседство). */
  function dist(a, b) {
    return Math.max(Math.abs(a.gx - b.gx), Math.abs(a.gy - b.gy));
  }

  /* ---------- генерация ---------- */

  /** Создаёт карту галактики (прогресс колонизации). */
  function createGalaxy() {
    const planets = {};
    PLANETS.forEach((p) => { planets[p.id] = { colonized: false, bestPop: 0, visited: false }; });
    return { planets, reserve: { metal: 0, bio: 0, sci: 0, techs: [] }, screen: 'galaxy' };
  }

  /** Генерирует поле для планеты. */
  function generateGrid(planet, rng) {
    const n = CONFIG.GRID;
    const grid = [];
    for (let y = 0; y < n; y++) {
      const row = [];
      for (let x = 0; x < n; x++) {
        row.push({ gx: x, gy: y, type: weightedPick(rng, planet.weights), work: null, elev: rng() * 0.12 });
      }
      grid.push(row);
    }
    // Центр — гарантированно проходимый «пятачок» под посадку.
    const c = Math.floor(n / 2);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = grid[c + dy] && grid[c + dy][c + dx];
        if (!t) continue;
        if (!TILES[t.type].walk) t.type = 'desert';
        if (t.type === 'biome') t.type = 'desert';
      }
    }
    return grid;
  }

  /** Создаёт состояние миссии на планете. */
  function createMission(planetId, reserve) {
    const planetDef = PLANETS.find((p) => p.id === planetId) || PLANETS[0];
    const rng = makeRng(planetDef.id.split('').reduce((s, ch) => s + ch.charCodeAt(0), 7) * 977);
    const grid = generateGrid(planetDef, rng);
    const c = Math.floor(CONFIG.GRID / 2);
    let water = 0;
    grid.forEach((row) => row.forEach((t) => { if (t.type === 'ocean') water++; }));

    // Гнёзда чужаков подальше от точки высадки.
    const nests = [];
    const spots = grid.reduce((acc, row) => acc.concat(row), [])
      .filter((t) => TILES[t.type].walk && Math.max(Math.abs(t.gx - c), Math.abs(t.gy - c)) >= CONFIG.NEST_MIN_DIST);
    for (let i = 0; i < CONFIG.NEST_COUNT && spots.length; i++) {
      const pick = spots.splice(Math.floor(rng() * spots.length), 1)[0];
      nests.push({ gx: pick.gx, gy: pick.gy, threat: CONFIG.NEST_THREAT_START, t: 0, dead: false });
    }

    return {
      screen: 'mission',
      planetId: planetDef.id,
      planet: {
        name: planetDef.name,
        icon: planetDef.icon,
        tag: planetDef.tag,
        atmo: planetDef.atmo,
        temp: planetDef.temp,
        grav: planetDef.grav,
        rad: planetDef.rad,
        water,
        pal: planetDef.pal,
        desc: planetDef.desc
      },
      grid,
      ship: { gx: c, gy: c, energy: CONFIG.SHIP_ENERGY_MAX, maxEnergy: CONFIG.SHIP_ENERGY_MAX },
      colony: null,
      res: {
        metal: 70 + (reserve ? reserve.metal || 0 : 0),
        bio: 30 + (reserve ? reserve.bio || 0 : 0),
        sci: reserve ? reserve.sci || 0 : 0
      },
      techs: reserve && reserve.techs ? reserve.techs.slice() : [],
      nests,
      turn: 1,
      log: ['🚀 Высадка завершена. Начните терраформирование.'],
      result: null
    };
  }

  /* ---------- проверки ---------- */

  /** Есть ли у колонии технология. */
  function hasTech(state, id) {
    return (state.techs || []).indexOf(id) >= 0;
  }

  /** Покупка технологии за науку. */
  function researchTech(state, id) {
    const T = (SF.TECHS || []).find((t) => t.id === id);
    if (!T) return { ok: false, message: 'Неизвестная технология' };
    if (hasTech(state, id)) return { ok: false, message: 'Уже изучено' };
    if (state.res.sci < T.cost) return { ok: false, message: 'Нужно ' + T.cost + ' 🔬' };
    state.res.sci -= T.cost;
    state.techs = state.techs || [];
    state.techs.push(id);
    state.log.unshift(`${T.icon} Изучено: ${T.name}`);
    return { ok: true };
  }

  /** Штурм гнезда чужаков рядом с кораблём. */
  function strikeNest(state, tile) {
    const nest = (state.nests || []).find((n) => !n.dead && n.gx === tile.gx && n.gy === tile.gy);
    if (!nest) return { ok: false, message: 'Здесь нет гнезда' };
    if (dist(state.ship, tile) > 1) return { ok: false, message: 'Подойди кораблём вплотную' };
    if (state.ship.energy < 28) return { ok: false, message: 'Нужно 28 ⚡' };
    state.ship.energy -= 28;
    nest.dead = true;
    state.res.metal += 18;
    state.res.sci += 3;
    state.log.unshift('💥 Гнездо чужаков уничтожено: +18 ⛓ +3 🔬');
    return { ok: true };
  }

  /** Готова ли планета к колонизации. */
  function canColonize(state) {
    const p = state.planet;
    const atmoOk = p.atmo >= 3;
    const tempOk = Math.abs(p.temp - CONFIG.TARGET_TEMP) <= CONFIG.TEMP_TOLERANCE;
    const radOk = p.rad <= CONFIG.RAD_MAX_COLONY;
    return { ok: atmoOk && tempOk && radOk, atmoOk, tempOk, radOk };
  }

  /** Доступно ли действие для клетки (по соседству с кораблём или колонией). */
  function actionRange(state, tile) {
    const shipNear = dist(state.ship, tile) <= 2;
    const colNear = !!state.colony && dist(state.colony, tile) <= 2;
    return shipNear || colNear;
  }

  /* ---------- редьюсеры ---------- */

  /**
   * Перемещает корабль.
   * @returns {{ok: boolean, message?: string}}
   */
  function moveShip(state, gx, gy) {
    const target = state.grid[gy] && state.grid[gy][gx];
    if (!target) return { ok: false, message: 'Вне карты' };
    if (!TILES[target.type].walk) return { ok: false, message: 'Здесь не приземлиться — нужен твёрдый грунт' };
    if (dist(state.ship, target) > 1) return { ok: false, message: 'Слишком далеко — 1 клетка за ход' };
    if (state.ship.energy < CONFIG.SHIP_MOVE_COST) return { ok: false, message: 'Не хватает энергии на манёвр' };
    state.ship.energy -= CONFIG.SHIP_MOVE_COST;
    state.ship.gx = gx; state.ship.gy = gy;
    return { ok: true };
  }

  /** Запускает действие терраформирования. */
  function startAction(state, tile, key) {
    const A = ACTIONS[key];
    if (!A) return { ok: false, message: 'Неизвестное действие' };
    if (tile.work) return { ok: false, message: 'Клетка уже обрабатывается' };
    if (!actionRange(state, tile)) return { ok: false, message: 'Слишком далеко от корабля' };
    if (A.from !== '*' && A.from.indexOf(tile.type) < 0) {
      return { ok: false, message: 'Действие не применимо к ' + TILES[tile.type].name };
    }
    for (const k in A.cost) {
      if ((state.res[k] || 0) + (k === 'energy' ? state.ship.energy : 0) < A.cost[k]) {
        return { ok: false, message: 'Не хватает ресурсов' };
      }
    }
    for (const k in A.cost) {
      if (k === 'energy') state.ship.energy -= A.cost[k];
      else state.res[k] -= A.cost[k];
    }
    const turns = hasTech(state, 'drone') ? Math.max(1, A.turns - 1) : A.turns;
    tile.work = { key, left: turns, total: turns };
    state.log.unshift(`${A.icon} ${A.name}: работы начаты (${A.turns} х.)`);
    return { ok: true, tile };
  }

  /** Применяет завершённое действие к планете. */
  function applyAction(state, tile) {
    const A = ACTIONS[tile.work.key];
    const p = state.planet;
    if (A.to && tile.type !== A.to) {
      if (A.to === 'ocean') p.water++;
      tile.type = A.to;
    }
    if (A.atmo) p.atmo = Math.min(4, +(p.atmo + A.atmo).toFixed(2));
    if (A.temp) p.temp = Math.max(120, Math.min(500, p.temp + A.temp));
    if (A.rad) p.rad = Math.max(0, p.rad + A.rad);
    if (A.water) p.water = Math.max(0, p.water + A.water);
    tile.work = null;
    return A;
  }

  /** Строит колонию на клетке. */
  function buildColony(state, tile) {
    if (state.colony) return { ok: false, message: 'Колония уже основана' };
    const check = canColonize(state);
    if (!check.ok) return { ok: false, message: 'Планета ещё не готова к колонизации' };
    if (!TILES[tile.type].walk || tile.type === 'ocean') return { ok: false, message: 'Нужна твёрдая почва' };
    if (dist(state.ship, tile) > 1) return { ok: false, message: 'Колонию ставят рядом с кораблём' };
    if (state.res.metal < 30 || state.res.bio < 15) return { ok: false, message: 'Нужно 30 ⛓ и 15 🌿' };
    state.res.metal -= 30; state.res.bio -= 15;
    state.colony = {
      gx: tile.gx, gy: tile.gy, pop: CONFIG.COLONY_START_POP, food: 0, defense: 0,
      buildings: { farm: 0, mine: 0, lab: 0, turret: 0 }
    };
    state.log.unshift('🏙 Колония основана!');
    return { ok: true };
  }

  /** Строит постройку в колонии. */
  function buildBuilding(state, key) {
    const B = BUILDINGS[key];
    if (!B || !state.colony) return { ok: false, message: 'Нет колонии' };
    for (const k in B.cost) {
      if ((state.res[k] || 0) < B.cost[k]) return { ok: false, message: 'Не хватает ресурсов' };
    }
    for (const k in B.cost) state.res[k] -= B.cost[k];
    state.colony.buildings[key]++;
    state.log.unshift(`${B.icon} ${B.name} построена`);
    return { ok: true };
  }

  /** Завершает ход: производство, работы, события, проверка исхода. */
  function endTurn(state) {
    state.turn++;

    // Энергия: регенерация зависит от радиации.
    const regen = Math.max(3, CONFIG.SHIP_ENERGY_REGEN - Math.floor(state.planet.rad / 20));
    state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + regen);

    // Работы на клетках.
    const done = [];
    state.grid.forEach((row) => row.forEach((t) => {
      if (!t.work) return;
      t.work.left--;
      if (t.work.left <= 0) done.push(t);
    }));
    done.forEach((t) => {
      const A = applyAction(state, t);
      state.log.unshift(`${A.icon} ${A.name} завершено`);
      t.flash = 1;
    });

    // Пассивные эффекты технологий.
    if (hasTech(state, 'atmo')) state.planet.atmo = Math.min(4, +(state.planet.atmo + 0.08).toFixed(3));
    if (hasTech(state, 'shield')) state.planet.rad = Math.max(0, state.planet.rad - 3);

    // Чужаки: набеги на колонию.
    (state.nests || []).forEach((n) => {
      if (n.dead) return;
      n.t++;
      if (n.t % CONFIG.NEST_RAID_EVERY !== 0) return;
      if (state.colony) {
        const dmg = Math.max(0, n.threat - (state.colony.defense || 0));
        if (dmg > 0) {
          state.colony.pop = Math.max(0, state.colony.pop - dmg);
          state.log.unshift(`👾 Набег чужаков: −${dmg} населения`);
        } else {
          state.log.unshift('🛡️ Набег отбит турелями');
        }
      }
      if (n.t % (CONFIG.NEST_RAID_EVERY * 2) === 0) n.threat++;
    });

    // Колония.
    if (state.colony) {
      const c = state.colony;
      c.defense = (c.buildings.turret || 0) * CONFIG.TURRET_DEFENSE;
      const farmBonus = hasTech(state, 'agro') ? 2 : 0;
      const food = CONFIG.COLONY_BASE_FOOD + c.buildings.farm * (CONFIG.COLONY_FOOD_PER_FARM + farmBonus) - c.pop * CONFIG.COLONY_FOOD_PER_POP;
      c.food += food;
      if (c.food >= CONFIG.COLONY_POP_FOOD_COST) {
        c.food -= CONFIG.COLONY_POP_FOOD_COST;
        c.pop++;
        state.log.unshift(`👶 Население выросло: ${c.pop}`);
      } else if (c.food < 0) {
        c.pop--;
        c.food = 0;
        state.log.unshift('⚠️ Голод! Население сократилось');
      }
      state.res.metal += c.buildings.mine * (hasTech(state, 'deep') ? 3 : 2);
      state.res.bio += c.buildings.farm * 1;
      state.res.sci += c.buildings.lab * 1;
      if (c.buildings.lab) state.planet.rad = Math.max(0, state.planet.rad - c.buildings.lab);
    }

    // Случайное событие.
    if (Math.random() < 0.28) {
      const ev = SF.EVENTS[Math.floor(Math.random() * SF.EVENTS.length)];
      ev.apply(state);
      state.log.unshift(`${ev.icon} ${ev.text}`);
    }

    // Исход.
    if (state.colony && state.colony.pop >= CONFIG.COLONY_POP_GOAL) {
      state.result = { win: true, reason: `Население ${state.colony.pop} — планета заколонизирована!` };
      state.screen = 'result';
    } else if (state.colony && state.colony.pop <= 0) {
      state.result = { win: false, reason: 'Колония вымерла' };
      state.screen = 'result';
    } else if (!state.colony && state.ship.energy <= 0 && state.turn > 4) {
      state.result = { win: false, reason: 'Энергия корабля исчерпана, колонии нет' };
      state.screen = 'result';
    }

    if (state.log.length > 40) state.log.length = 40;
    return state;
  }

  /* ---------- сохранение ---------- */

  function save(state) {
    try {
      localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify({
        galaxy: state.galaxy, mission: state.screen === 'mission' ? state : null, ts: Date.now()
      }));
    } catch (e) { /* приватный режим — молча игнорируем */ }
  }

  function load() {
    try {
      const raw = localStorage.getItem(CONFIG.SAVE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  function hasSave() {
    try { return !!localStorage.getItem(CONFIG.SAVE_KEY); } catch (e) { return false; }
  }

  function clearSave() {
    try { localStorage.removeItem(CONFIG.SAVE_KEY); } catch (e) { /* noop */ }
  }

  SF.state = {
    createGalaxy, createMission, generateGrid, makeRng,
    canColonize, actionRange, dist, hasTech, researchTech, strikeNest,
    moveShip, startAction, applyAction, buildColony, buildBuilding, endTurn,
    save, load, hasSave, clearSave
  };
})(window);
