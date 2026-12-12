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
    return {
      planets,
      reserve: { metal: 0, bio: 0, sci: 0, techs: [] },
      crystals: 40,
      scans: {},
      ship: { engine: 0, magnet: 0, cargo: 0, shield: 0 },
      faction: null,
      difficulty: 'normal',
      promos: [],
      admin: false,
      v: 3
    };
  }

  /* ================= эпохи, фракции, сложность ================= */

  function eraInfo(state) {
    const score = devScore(state);
    const E = SF.ERAS;
    let idx = 0;
    for (let i = 0; i < E.length; i++) if (score >= E[i].score) idx = i;
    const next = E[idx + 1] || null;
    return {
      score, index: idx, name: E[idx].name, icon: E[idx].icon,
      desc: E[idx].desc, next,
      progress: next ? Math.min(1, (score - E[idx].score) / (next.score - E[idx].score)) : 1
    };
  }

  function factionDef(state) {
    const id = (state && state.playerFaction) || 'helios';
    return SF.PLAYER_FACTIONS.find((f) => f.id === id) || SF.PLAYER_FACTIONS[0];
  }

  function factionMods(state) {
    const f = factionDef(state);
    return f.mods || {};
  }

  function diffOf(state) {
    const id = (state && state.difficulty) || 'normal';
    return SF.DIFFICULTY[id] || SF.DIFFICULTY.normal;
  }

  /** Множители добычи: фракция × сложность. */
  /** Предел запаса воды: база + водокачки. */
  function waterCap(state) {
    const W = SF.WATER;
    const pumps = (state.colony && state.colony.buildings && state.colony.buildings.pump) || 0;
    return W.capBase + pumps * W.capPerPump;
  }

  /** Сколько гексов с открытой водой на планете. */
  function waterTiles(state) {
    let n = 0;
    (state.tiles || []).forEach((t) => { if (TILES[t.type] && TILES[t.type].water) n++; });
    return n;
  }

  /** Сколько воды в ход нужно колонии на полив. */
  function waterNeed(state) {
    const W = SF.WATER;
    const b = (state.colony && state.colony.buildings) || {};
    return (b.farm || 0) * W.farmCost + (b.hydro || 0) * W.hydroCost;
  }

  function ecoMul(state) {
    const f = factionMods(state);
    const d = diffOf(state);
    const spec = state.colony && state.colony.spec && SF.COLONY_SPECS[state.colony.spec];
    const sm = (spec && spec.mods) || {};
    return {
      metal: Math.max(0.1, 1 + (f.metal || 0) + (sm.metal || 0)) * d.resMul,
      bio: Math.max(0.1, 1 + (f.bio || 0) + (sm.bio || 0)) * d.resMul,
      sci: Math.max(0.1, 1 + (f.sci || 0) + (sm.sci || 0)) * d.resMul
    };
  }

  /** Выбрать специализацию колонии (один раз за партию). */
  function setColonySpec(state, key) {
    if (!state.colony) return { ok: false, message: 'Сначала основайте колонию' };
    if (state.colony.spec) return { ok: false, message: 'Специализация уже выбрана' };
    const S = SF.COLONY_SPECS[key];
    if (!S) return { ok: false, message: 'Неизвестная специализация' };
    state.colony.spec = key;
    log(state, `🏛 Специализация колонии: ${S.name} — ${S.desc}`);
    return { ok: true, message: `🏛 ${S.name}: ${S.desc}` };
  }

  /** Стоимость юнита с учётом скидки фракции. */
  function unitCost(state, type) {
    const U = SF.UNITS[type];
    if (!U) return {};
    const f = factionMods(state);
    const mul = 1 + (f.unitCost || 0);
    const out = {};
    for (const k in U.cost) out[k] = Math.max(1, Math.ceil(U.cost[k] * mul));
    return out;
  }

  /** Доступен ли юнит игроку (эпоха + фракция). */
  function unitAvailable(state, type) {
    const U = SF.UNITS[type];
    if (!U) return false;
    if ((U.era || 0) > eraInfo(state).index) return false;
    if (U.faction && U.faction !== state.playerFaction) return false;
    return true;
  }

  /* ================= аномалии и рулетка ================= */

  /** Раскидать по карте гексы-аномалии (рулетка при наступании). */
  /** Точки старта ИИ: далеко от игрока и равномерно по планете. */
  function factionSpots(state, cc, cr) {
    const out = [];
    const far = [];
    for (let i = 0; i < state.tiles.length; i++) {
      const d = H.distance({ col: i, row: 0 }, { col: cc, row: cr });
      if (d >= 6) far.push({ col: i, row: 0, d });
    }
    far.sort((a, b) => b.d - a.d);
    for (let i = 0; i < far.length && out.length < 4; i++) {
      const p = far[i];
      if (out.every((q) => H.distance(q, p) >= 4)) out.push({ col: p.col, row: 0 });
    }
    let k = 0;
    while (out.length < 4 && state.tiles.length) {
      const c = (cc + 37 * (++k)) % state.tiles.length;
      if (out.every((q) => q.col !== c)) out.push({ col: c, row: 0 });
    }
    return out;
  }

  function spawnAnomalies(state) {
    const n = 8;
    let placed = 0, guard = 0;
    while (placed < n && guard++ < 600) {
      const col = Math.floor(Math.random() * CONFIG.COLS);
      const row = 0;
      const t = tileAt(state, col, row);
      if (!t || !TILES[t.type].walk || t.reward) continue;
      if (H.distance(t, state.ship) < 2) continue;
      t.reward = { used: false };
      placed++;
    }
    state.anomalies = placed;
    return placed;
  }

  function rewardTiles(state) {
    return state.tiles.filter((t) => t.reward && !t.reward.used);
  }

  /** Взвешенный выбор сектора рулетки. */
  function roulettePick() {
    const list = SF.ROULETTE;
    let total = 0;
    list.forEach((r) => { total += r.weight; });
    let x = Math.random() * total;
    for (let i = 0; i < list.length; i++) {
      x -= list[i].weight;
      if (x <= 0) return list[i];
    }
    return list[0];
  }

  /**
   * Применить выпавший сектор. Возвращает текст результата.
   * @param {object} state
   * @param {object} pick — элемент SF.ROULETTE
   * @param {{col:number,row:number}} at
   */
  function applyRoulette(state, pick, at) {
    const amt = (r) => r.amount ? r.amount[0] + Math.floor(Math.random() * (r.amount[1] - r.amount[0] + 1)) : 0;
    const at2 = at || { col: state.ship.col, row: state.ship.row };
    if (pick.id === 'jackpot') {
      state.res.metal += 150; state.res.bio += 120; state.res.sci += 60;
      if (state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + 40;
      const u = spawnFreeUnit(state, at2);
      return `🌟 ДЖЕКПОТ! +150 ⛓ +120 🌿 +60 🔬 +40 💎${u ? ' и ' + u : ''}`;
    }
    if (pick.id === 'unit') {
      const u = spawnFreeUnit(state, at2);
      return u ? `🚀 Найден юнит: ${u}` : '🚀 Юнит не поместился — вместо него +40 ⛓';
    }
    if (pick.id === 'tech') {
      const pool = SF.TECHS.filter((t) => !hasTech(state, t.id) && techAvailable(state, t.id).ok);
      if (!pool.length) { state.res.sci += 25; return '📘 Данных мало — +25 🔬'; }
      const T = pool[Math.floor(Math.random() * pool.length)];
      state.techs.push(T.id);
      return `📘 Открыта технология: ${T.icon} ${T.name}`;
    }
    if (pick.id === 'energy') {
      const v = amt(pick);
      state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + v);
      return `⚡ +${v} энергии кораблю`;
    }
    if (pick.res === 'crystals') {
      const v = amt(pick);
      if (state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + v;
      return `💎 +${v} кристаллов`;
    }
    const v = Math.round(amt(pick) * (ecoMul(state)[pick.res] || 1));
    state.res[pick.res] = (state.res[pick.res] || 0) + v;
    const icon = pick.res === 'metal' ? '⛓' : pick.res === 'bio' ? '🌿' : '🔬';
    return `${pick.icon} +${v} ${icon}`;
  }

  /** Бесплатный юнит рядом с гексом (для рулетки). */
  function spawnFreeUnit(state, at) {
    const pool = Object.keys(SF.UNITS).filter((k) => unitAvailable(state, k));
    if (!pool.length) { state.res.metal += 40; return ''; }
    const type = pool[Math.floor(Math.random() * pool.length)];
    const spot = freeSpawnTile(state, at.col, at.row) || at;
    const U = SF.UNITS[type];
    state.units.push({
      id: state.nextUnitId++, type, owner: 'player',
      col: spot.col, row: spot.row, moves: U.moves, maxMoves: U.moves, alive: true,
      hp: U.hp || 10, maxHp: U.hp || 10, atk: U.atk || 0
    });
    return `${U.icon} ${U.name}`;
  }

  /* ================= промокоды ================= */

  /**
   * Применить промокод. Работает и в галактике, и в миссии.
   * @returns {{ok:boolean, message:string}}
   */
  function applyPromo(state, code) {
    const key = String(code || '').trim().toUpperCase();
    const P = SF.PROMO[key];
    if (!P) return { ok: false, message: 'Такого промокода нет' };
    const g = state.galaxy || (state.screen === 'galaxy' ? state.galaxy : null);
    if (!g) return { ok: false, message: 'Нет активной галактики' };
    if (!g.promos) g.promos = [];
    if (g.promos.indexOf(key) >= 0) return { ok: false, message: 'Промокод уже использован' };

    if (P.admin) {
      g.admin = true;
      g.crystals = (g.crystals || 0) + 9999;
      if (state.res) { state.res.metal += 5000; state.res.bio += 5000; state.res.sci += 3000; }
      state.admin = true;
      g.promos.push(key);
      log(state, '🛠 Админ-режим включён: всё бесплатно, набегов нет');
      return { ok: true, message: '🛠 АДМИН-РЕЖИМ: ресурсы, кристаллы, бесплатные покупки' };
    }
    if (P.crystals) g.crystals = (g.crystals || 0) + P.crystals;
    if (P.res && state.res) for (const k in P.res) state.res[k] = (state.res[k] || 0) + P.res[k];
    g.promos.push(key);
    const parts = [];
    if (P.crystals) parts.push(`+${P.crystals} 💎`);
    if (P.res) for (const k in P.res) parts.push(`+${P.res[k]} ${k === 'metal' ? '⛓' : k === 'bio' ? '🌿' : '🔬'}`);
    const msg = `Промокод ${key}: ${parts.join(' ')}`;
    log(state, '🎁 ' + msg);
    return { ok: true, message: msg };
  }

  /* ================= генерация планеты ================= */

  /** Запас ресурса в гексе: сколько можно выкачать, прежде чем жила опустеет. */
  const DEPOSIT_BASE = {
    vein: 180, crater: 120, rock: 90, desert: 50,
    biome: 140, toxic: 80, ice: 70
  };

  function makeDeposit(type, planet, rng) {
    const base = DEPOSIT_BASE[type];
    if (!base) return null;
    const res = (type === 'biome' || type === 'toxic' || type === 'ice') ? 'bio' : 'metal';
    const P = (SF.survey && SF.survey.profile) ? SF.survey.profile(planet) : { metal: 1, bio: 1 };
    const mul = res === 'metal' ? P.metal : P.bio;
    const max = Math.max(20, Math.round(base * mul * (0.85 + rng() * 0.3)));
    return { res, left: max, max };
  }

  function generateTiles(planet, seed) {
    const rng = makeRng(seed);
    // Ресурсы планеты правят раскладкой: жилы, биомы и скалы зависят от профиля.
    const weights = (SF.survey && SF.survey.tileWeights) ? SF.survey.tileWeights(planet) : planet.weights;
    const tiles = [];
    for (let row = 0; row < CONFIG.ROWS; row++) {
      for (let col = 0; col < CONFIG.COLS; col++) {
        const type = pickWeighted(rng, weights);
        // Высоты задаются типом рельефа: соседи одного типа — идеально плоско.
        const elev = 0;
        const dep = makeDeposit(type, planet, rng);
        tiles.push({
          col, row, type,
          elev,
          work: null,
          rich: +(0.82 + rng() * 0.36).toFixed(2),   // богатство залежи на гексе
          dep,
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
  /** Ближайший к направлению проходимый гекс шара (старт миссии с орбиты). */
  function startColNear(tiles, dir) {
    const d = [dir[0], dir[1], dir[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    d[0] /= len; d[1] /= len; d[2] /= len;
    let best = null, bestDot = -2, fallback = null, fbDot = -2;
    tiles.forEach((t) => {
      const c = SF.hex.globeCenter(t.col);
      const dot = c[0] * d[0] + c[1] * d[1] + c[2] * d[2];
      if (dot > fbDot) { fbDot = dot; fallback = t.col; }
      if (TILES[t.type].walk && dot > bestDot) { bestDot = dot; best = t.col; }
    });
    return best !== null ? best : fallback;
  }

  function createMission(planetId, reserve, opts) {
    opts = opts || {};
    const def = PLANETS.find((p) => p.id === planetId) || PLANETS[0];
    const seed = (planetId.length * 7919 + Date.now() % 100000) >>> 0;
    const tiles = generateTiles(def, seed);
    let cc = Math.floor(CONFIG.COLS / 2), cr = Math.floor(CONFIG.ROWS / 2);
    // Игрок выбрал площадку на орбите — стартуем на ближайшем к ней гексе.
    if (opts.startDir) {
      const pick = startColNear(tiles, opts.startDir);
      if (pick !== null) { cc = pick; cr = 0; }
    }

    const state = {
      screen: 'mission',
      planetId: def.id,
      planet: {
        id: def.id, name: def.name, icon: def.icon, tag: def.tag, pal: def.pal, desc: def.desc,
        atmo: def.atmo, temp: def.temp, rad: def.rad, grav: def.grav, water: 0
      },
      profile: (SF.survey && SF.survey.profile) ? SF.survey.profile(def) : null,
      tiles,
      ship: { col: cc, row: cr, energy: CONFIG.SHIP_ENERGY_MAX, maxEnergy: CONFIG.SHIP_ENERGY_MAX },
      colony: null,
      colonyHp: 100,
      level: 0,
      victoryShown: false,
      milestone: false,
      outposts: [],
      units: [],
      nextUnitId: 1,
      res: {
        metal: 70 + (reserve ? reserve.metal || 0 : 0),
        bio: 30 + (reserve ? reserve.bio || 0 : 0),
        sci: reserve ? reserve.sci || 0 : 0
      },
      water: def.water ? SF.WATER.startWet : SF.WATER.startDry,
      waterMax: SF.WATER.capBase,
      techs: reserve && reserve.techs ? reserve.techs.slice() : [],
      factions: [],
      fog: new Array(tiles.length).fill(0),
      turn: 1,
      log: [],
      result: null,
      aiBusy: false,
      era: 0,
      anomalies: 0,
      playerFaction: 'helios',
      difficulty: 'normal',
      admin: false,
      site: null,        // площадка высадки: {id, name, icon, diff, desc}
      siteAggro: 1,      // множитель агрессии ИИ от площадки
      scanBonus: 0       // бонус обзора (высота площадки)
    };

    // Стартовая площадка и окрестности уже осмотрены экипажем.
    tiles.forEach((t) => {
      if (H.distance({ col: cc, row: cr }, t) <= 2) t.seen = true;
    });

    // Фракция, сложность и админ-режим берутся из галактики (или из opts).
    const G = (SF.game && SF.game.state && SF.game.state.galaxy) || {};
    state.playerFaction = opts.faction || G.faction || 'helios';
    state.difficulty = opts.difficulty || G.difficulty || 'normal';
    state.admin = !!(opts.admin !== undefined ? opts.admin : G.admin);

    // Стартовые условия: сложность + бонус фракции.
    const D = diffOf(state);
    ['metal', 'bio', 'sci'].forEach((k) => {
      state.res[k] = Math.max(0, state.res[k] + ((D.start && D.start[k]) || 0));
    });
    const FM = factionMods(state);
    if (FM.startSci) state.res.sci += FM.startSci;

    // Площадка высадки: свой набор бонусов и «сложность старта».
    const SIT = SF.SITE_TRAITS || {};
    const site = opts.startTrait && SIT[opts.startTrait] ? SIT[opts.startTrait] : null;
    if (site) {
      state.site = {
        id: opts.startTrait, name: site.name, icon: site.icon,
        diff: site.diff, desc: site.desc
      };
      state.siteAggro = site.aggro || 1;
      state.scanBonus = site.scan || 0;
      ['metal', 'bio', 'sci'].forEach((k) => {
        state.res[k] = Math.max(0, state.res[k] + ((site.res && site.res[k]) || 0));
      });
      if (site.energy) {
        state.ship.energy = Math.max(15, Math.min(state.ship.maxEnergy, state.ship.energy + site.energy));
      }
    }

    spawnAnomalies(state);

    state.planet.water = tiles.filter((t) => t.type === 'ocean').length;

    // ИИ-фракции: корабли подальше от высадки и врозь друг от друга.
    const corners = factionSpots(state, cc, cr);
    for (let i = 0; i < Math.min(CONFIG.AI_COUNT, FACTIONS.length); i++) {
      const f = FACTIONS[i];
      const spot = corners[i % corners.length];
      const t = tileAt(state, spot.col, spot.row);
      if (t && !TILES[t.type].walk) t.type = 'desert';
      state.factions.push({
        id: f.id, name: f.name, short: f.short, color: f.color,
        ship: { col: spot.col, row: spot.row, hp: 14, dead: false },
        colony: null,
        pop: 0,
        budget: 20,
        readyTurns: 0,
        relation: 40,
        hostile: false,
        pact: false,
        defeated: false,
        council: f.id === 'nova'   // «Нова» сидит в галактическом совете
      });
    }

    log(state, `${def.icon} Высадка на ${def.name}. Начните терраформирование.`);
    if (state.site) {
      log(state, `${state.site.icon} ${state.site.name}: ${state.site.desc} · старт ${'★'.repeat(state.site.diff)}${'☆'.repeat(3 - state.site.diff)}`);
    }
    updateFog(state);
    return state;
  }

  /* ================= юниты и поселения ================= */

  /** Все поселения игрока: столица + аванпосты. */
  function settlements(state) {
    const list = [];
    if (state.colony) list.push({ col: state.colony.col, row: state.colony.row, pop: state.colony.pop, kind: 'capital' });
    (state.outposts || []).forEach((o) => list.push({ col: o.col, row: o.row, pop: o.pop, kind: 'outpost' }));
    return list;
  }

  /** Суммарное население ИИ-фракции (столица + аванпосты). */
  function factionPop(f) {
    let n = f.pop || 0;
    (f.outposts || []).forEach((o) => { n += o.pop; });
    return n;
  }

  /** Суммарное население игрока. */
  function totalPop(state) {
    let n = state.colony ? state.colony.pop : 0;
    (state.outposts || []).forEach((o) => { n += o.pop; });
    return Math.floor(n);
  }

  function unitsAt(state, col, row, owner) {
    return state.units.filter((u) => u.alive !== false && u.col === col && u.row === row && (!owner || u.owner === owner));
  }

  function unitById(state, id) {
    return state.units.find((u) => u.id === id);
  }

  /** Найти свободный соседний гекс для появления юнита. */
  function freeSpawnTile(state, col, row) {
    // Только соседние гексы: на гексе колонии юнита не видно под куполом.
    const busy = (t) => unitsAt(state, t.col, t.row, 'player').length ||
      (state.colony && state.colony.col === t.col && state.colony.row === t.row) ||
      (state.outposts || []).some((o) => o.col === t.col && o.row === t.row) ||
      (state.ship.col === t.col && state.ship.row === t.row);
    const ring = (pts) => pts.map((p) => tileAt(state, p.col, p.row))
      .filter((t) => t && TILES[t.type].walk && !busy(t));
    const nb1 = H.neighbors(col, row);
    const first = ring(nb1);
    if (first.length) return first[0];
    // Все соседние гексы заняты — ищем на втором кольце.
    const nb2 = nb1.reduce((acc, n) => acc.concat(H.neighbors(n.col, n.row)), []);
    const second = ring(nb2);
    return second[0] || null;
  }

  /** Гекс занят поселением? */
  /** Радиус, в котором колония разрешает стройку. Растёт с эпохой. */
  function colonyRadius(state) {
    const era = eraInfo(state).index;
    return 2 + (era >= 2 ? 1 : 0) + (era >= 4 ? 1 : 0);
  }

  /** Ближайшее поселение игрока и расстояние до него. */
  function nearestSettlement(state, t) {
    let best = null;
    settlements(state).forEach((s) => {
      const d = H.distance(s, t);
      if (!best || d < best.dist) best = { dist: d, at: s };
    });
    return best;
  }

  /** Гексы в радиусе застройки — для подсветки зоны работ. */
  function buildableZone(state) {
    const R = colonyRadius(state);
    const out = new Set();
    const centers = settlements(state);
    if (!centers.length) return out;
    state.tiles.forEach((t) => {
      for (let i = 0; i < centers.length; i++) {
        if (H.distance(centers[i], t) <= R) { out.add(idx(t.col, t.row)); return; }
      }
    });
    return out;
  }

  function isSettlementTile(state, t) {
    if (!t) return false;
    if (state.colony && state.colony.col === t.col && state.colony.row === t.row) return true;
    return (state.outposts || []).some((o) => o.col === t.col && o.row === t.row);
  }

  /**
   * Нанять юнита в колонии.
   * @param {'worker'|'settler'} type
   */
  function spawnUnit(state, type, at) {
    const U = SF.UNITS[type];
    if (!U) return { ok: false, message: 'Неизвестный юнит' };
    if (!state.colony) return { ok: false, message: 'Нужна колония' };
    const era = eraInfo(state).index;
    if ((U.era || 0) > era) return { ok: false, message: `Нужна эпоха «${SF.ERAS[U.era].name}»` };
    if (U.faction && U.faction !== state.playerFaction) return { ok: false, message: 'Юнит другой фракции' };
    const ucost = unitCost(state, type);
    if (!state.admin) {
      for (const k in ucost) {
        if ((state.res[k] || 0) < ucost[k]) return { ok: false, message: 'Не хватает ресурсов' };
      }
      for (const k in ucost) state.res[k] -= ucost[k];
    }
    const spot = freeSpawnTile(state, at ? at.col : state.colony.col, at ? at.row : state.colony.row);
    if (!spot) return { ok: false, message: 'Нет свободного гекса рядом' };
    const FM = factionMods(state);
    const hpBonus = (type === 'trooper' && hasTech(state, 'armor') ? 6 : 0) + (U.hp ? Math.round(U.hp * 0.15 * era) : 0);
    const atkBonus = (type === 'trooper' && hasTech(state, 'weapons') ? 3 : 0) + Math.round((U.atk || 0) * (FM.atk || 0));
    state.units.push({
      id: state.nextUnitId++, type, owner: 'player',
      col: spot.col, row: spot.row, moves: U.moves, maxMoves: U.moves, alive: true,
      hp: (U.hp || 10) + hpBonus, maxHp: (U.hp || 10) + hpBonus, atk: (U.atk || 0) + atkBonus
    });
    log(state, `${U.icon} ${U.name} готов к работе`);
    return { ok: true, unit: state.units[state.units.length - 1] };
  }

  /** Волна доступных гексов для юнита (BFS по проходимым). */
  function reachableTiles(state, unit) {
    const out = new Map();
    const start = SF.state.idx(unit.col, unit.row);
    out.set(start, 0);
    let frontier = [{ col: unit.col, row: unit.row }];
    for (let step = 1; step <= unit.moves; step++) {
      const next = [];
      frontier.forEach((cur) => {
        H.neighbors(cur.col, cur.row).forEach((p) => {
          const k = SF.state.idx(p.col, p.row);
          if (out.has(k)) return;
          const t = tileAt(state, p.col, p.row);
          if (!t || !TILES[t.type].walk) return;
          if (unitsAt(state, p.col, p.row, 'player').length) return;
          // на гекс с чужим юнитом не встаём — по нему бьём
          if (unitsAt(state, p.col, p.row).some((u) => u.owner && u.owner !== 'player')) return;
          out.set(k, step);
          next.push(p);
        });
      });
      frontier = next;
      if (!frontier.length) break;
    }
    out.delete(start);
    return out;
  }

  /** Движение юнита (только в пределах оставшихся очков). */
  function moveUnit(state, unit, target) {
    if (!unit || !target) return { ok: false, message: 'Нет цели' };
    if (unit.moves <= 0) return { ok: false, message: 'Юнит уже действовал в этом ходу' };
    const reach = reachableTiles(state, unit);
    const k = SF.state.idx(target.col, target.row);
    if (!reach.has(k)) return { ok: false, message: 'Слишком далеко' };
    unit.moves -= reach.get(k);
    unit.col = target.col;
    unit.row = target.row;
    return { ok: true };
  }

  /**
   * Доход с гекса с поправкой на планету (профиль) и залежь (tile.rich).
   * Одна точка правды: и в панели, и в экономике числа одинаковые.
   */
  function scaleYield(y, tile) {
    if (!y) return {};
    const P = (SF.game && SF.game.state && SF.game.state.profile) || null;
    const rich = tile && tile.rich ? tile.rich : 1;
    // Еда в постройках — это биомасса планеты.
    const MAP = { food: 'bio', metal: 'metal', sci: 'sci' };
    const out = {};
    Object.keys(y).forEach((k) => {
      if (k === 'energy') { out[k] = y[k]; return; }
      const pk = MAP[k];
      const pm = (P && pk) ? (P[pk] || 1) : 1;
      out[k] = Math.max(1, Math.round(y[k] * pm * rich));
    });
    return out;
  }

  /** Что сейчас стоит на гексе: имя, уровень, доход. */
  function improveSpec(tile) {
    const im = tile && tile.improve;
    if (!im) return null;
    const I = SF.IMPROVEMENTS[im.key];
    if (!I) return null;
    const lvl = im.lvl || 1;
    const ups = I.up || [];
    if (lvl <= 1) {
      return { key: im.key, lvl, max: 1 + ups.length, name: I.name, icon: I.icon, yield: scaleYield(I.yield, tile), desc: I.desc || '' };
    }
    const u = ups[Math.min(lvl - 2, ups.length - 1)];
    return { key: im.key, lvl, max: 1 + ups.length, name: u.name, icon: u.icon, yield: scaleYield(u.yield, tile), desc: u.desc || '' };
  }

  /** Следующий уровень постройки или null, если максимум. */
  function improveNext(tile) {
    const im = tile && tile.improve;
    if (!im) return null;
    const I = SF.IMPROVEMENTS[im.key];
    const lvl = im.lvl || 1;
    const ups = (I && I.up) || [];
    if (lvl - 1 >= ups.length) return null;
    const u = ups[lvl - 1];
    return { name: u.name, icon: u.icon, cost: u.cost || {}, turns: u.turns || 2, yield: scaleYield(u.yield, tile), desc: u.desc || '' };
  }

  /** Улучшение постройки на гексе юнита. */
  function upgradeImprovement(state, unit) {
    if (!unit) return { ok: false, message: 'Нет юнита' };
    const canBuild = ((SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit.type]) || []).indexOf('improve') >= 0;
    if (!canBuild) return { ok: false, message: 'Нужен рабочий или инженер' };
    if (unit.moves <= 0) return { ok: false, message: 'Юнит уже действовал' };
    const t = tileAt(state, unit.col, unit.row);
    if (!t || !t.improve) return { ok: false, message: 'Здесь нет постройки' };
    if (!t.improve.done) return { ok: false, message: 'Сначала достройте' };
    if (t.improve.upgrading) return { ok: false, message: 'Уже улучшается' };
    const next = improveNext(t);
    if (!next) return { ok: false, message: 'Максимальный уровень' };
    if (!state.admin) {
      for (const k in next.cost) if ((state.res[k] || 0) < next.cost[k]) return { ok: false, message: 'Не хватает ресурсов' };
      for (const k in next.cost) state.res[k] -= next.cost[k];
    }
    const turns = unit.type === 'engineer' ? Math.max(1, next.turns - 1) : next.turns;
    t.improve.upgrading = true;
    t.improve.left = turns;
    t.improve.total = turns;
    unit.moves = 0;
    log(state, `⬆ ${next.name}: улучшение (${turns} х.)`);
    return { ok: true, message: `⬆ ${next.name}: ${turns} х.` };
  }

  /** Строительство улучшения рабочим на его гексе. */
  function buildImprovement(state, unit, key) {
    const I = SF.IMPROVEMENTS[key];
    if (!I) return { ok: false, message: 'Неизвестное улучшение' };
    const canBuild = unit && ((SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit.type]) || []).indexOf('improve') >= 0;
    if (!canBuild) return { ok: false, message: 'Нужен рабочий или инженер' };
    if (unit.moves <= 0) return { ok: false, message: 'Юнит уже действовал' };
    const t = tileAt(state, unit.col, unit.row);
    if (!t) return { ok: false, message: 'Нет гекса' };
    if (t.improve) return { ok: false, message: 'Здесь уже есть постройка' };
    if (isSettlementTile(state, t)) return { ok: false, message: 'На гексе поселения строить нельзя' };
    if (I.on !== '*' && I.on.indexOf(t.type) < 0) return { ok: false, message: 'Нельзя строить здесь' };
    const near = nearestSettlement(state, t);
    const R = colonyRadius(state);
    const remote = !near || near.dist > R;
    if (remote && unit.type !== 'engineer') {
      return { ok: false, message: `Вне зоны колонии (радиус ${R}). Автономно строит только инженер` };
    }
    for (const k in I.cost) {
      if ((state.res[k] || 0) < I.cost[k]) return { ok: false, message: 'Нужно ' + I.cost[k] + ' ⛓' };
    }
    for (const k in I.cost) state.res[k] -= I.cost[k];
    const turns = unit.type === 'engineer' ? Math.max(1, I.turns - 1) : I.turns;
    t.improve = { key, lvl: 1, left: turns, total: turns, owner: 'player' };
    if (remote) {
      t.improve.remote = true;
      t.improve.left = Math.max(1, turns - 1);
    }
    unit.moves = 0;
    log(state, remote
      ? `🛰 ${I.icon} ${I.name}: автономная стройка инженера (${t.improve.left} х.)`
      : `${I.icon} ${I.name}: строительство (${turns} х.)`);
    return { ok: true };
  }

  /** Основать новое поселение колонистом. */
  function foundOutpost(state, unit) {
    if (!unit || unit.type !== 'settler') return { ok: false, message: 'Нужен колонист' };
    const t = tileAt(state, unit.col, unit.row);
    if (!t) return { ok: false, message: 'Нет гекса' };
    if (!TILES[t.type].walk) return { ok: false, message: 'Здесь не построить' };
    if (!state.colony) return { ok: false, message: 'Сначала основайте колонию' };
    const near = settlements(state).some((s) => H.distance(s, t) < CONFIG.SETTLEMENT_MIN_DIST);
    if (near) return { ok: false, message: 'Слишком близко к другому поселению' };
    if (!state.outposts) state.outposts = [];
    state.outposts.push({
      col: t.col, row: t.row, pop: CONFIG.SETTLEMENT_START_POP, food: 0
    });
    killUnit(state, unit);
    const bonus = { metal: 25, bio: 15, sci: 4 };
    for (const k in bonus) state.res[k] += bonus[k];
    log(state, '🏘 Основано новое поселение! (+25 ⛓ +15 🌿 +4 🔬)');
    updateFog(state);
    return { ok: true, reward: bonus };
  }

  function outpostAt(state, col, row) {
    return (state.outposts || []).find((o) => o.col === col && o.row === row) || null;
  }

  const OUTPOST_FOCUS = {
    metal: { icon: '⛏', name: 'Рудник', res: 'metal' },
    bio: { icon: '🌾', name: 'Ферма', res: 'bio' },
    sci: { icon: '🔬', name: 'Лаборатория', res: 'sci' }
  };

  /** Что даёт поселение и сколько еды до следующего жителя. */
  function outpostInfo(state, o) {
    const focus = o.focus || 'metal';
    const F = OUTPOST_FOCUS[focus];
    const base = 1 + Math.floor((o.pop || 1) / 2);
    const out = focus === 'sci' ? Math.max(1, Math.round(base * 0.6)) : base;
    const cap = CONFIG.SETTLEMENT_MAX_POP;
    return {
      focus, focusName: F.name, focusIcon: F.icon, res: F.res,
      output: out,
      cap,
      food: o.food || 0,
      need: CONFIG.SETTLEMENT_POP_FOOD_COST,
      foodPerTurn: outpostFood(o),
      maxed: (o.pop || 1) >= cap
    };
  }

  function outpostFood(o) {
    return Math.max(1, CONFIG.SETTLEMENT_BASE_FOOD + 2 - Math.floor((o.pop || 1) / 2));
  }

  function setOutpostFocus(state, o, focus) {
    if (!o || !OUTPOST_FOCUS[focus]) return { ok: false, message: 'Неизвестная специализация' };
    o.focus = focus;
    log(state, `🏘 Поселение ${o.col},${o.row}: ${OUTPOST_FOCUS[focus].name}`);
    return { ok: true };
  }

  /** Убрать юнита из списка. */
  function killUnit(state, unit) {
    if (unit) unit.alive = false;
    state.units = state.units.filter((u) => u.alive !== false);
  }

  /* ================= развитие ================= */

  /** Очки развития: чем больше построено и освоено — тем выше уровень. */
  function devScore(state) {
    let n = totalPop(state) * 3;
    if (state.colony) {
      Object.keys(state.colony.buildings).forEach((k) => { n += (state.colony.buildings[k] || 0) * 4; });
      n += state.colony.buildings.housing ? 0 : 0;
    }
    (state.outposts || []).forEach((o) => { n += 8 + o.pop * 2; });
    n += (state.techs || []).length * 6;
    n += state.tiles.filter((t) => t.improve && t.improve.done).reduce((a, t) => a + 3 + ((t.improve.lvl || 1) - 1) * 2, 0);
    n += state.tiles.filter((t) => t.type === 'biome' || t.type === 'ocean').length;
    return n;
  }

  /** Текущий уровень по очкам развития. */
  function levelInfo(state) {
    const score = devScore(state);
    const L = SF.COLONY_LEVELS;
    let idx = 0;
    for (let i = 0; i < L.length; i++) if (score >= L[i].score) idx = i;
    const next = L[idx + 1] || null;
    return {
      score, index: idx, name: L[idx].name, next,
      progress: next ? (score - L[idx].score) / (next.score - L[idx].score) : 1
    };
  }

  /* ================= бой ================= */

  /** Цели для атаки рядом с юнитом: корабли и колонии соперников. */
  /* ================= способности юнитов ================= */

  /** Что даёт разработка жилы на этом гексе. */
  function mineYield(tile) {
    if (tile && tile.dep && tile.dep.left <= 0) return null;
    const y = mineYieldBase(tile);
    if (!y) return y;
    const P = (SF.game && SF.game.state && SF.game.state.profile) || null;
    const pm = P ? (P[y.res] || 1) : 1;
    const rich = tile.rich ? tile.rich : 1;
    const amount = Math.max(1, Math.round(y.amount * pm * rich));
    return { res: y.res, amount, text: y.text.replace(/[+-]?\d+/, (y.amount >= 0 ? '+' : '') + amount) };
  }

  function mineYieldBase(tile) {
    const T = TILES[tile.type] || {};
    if (tile.type === 'vein') return { res: 'metal', amount: 18, text: '💎 жила: +18 ⛓' };
    if (tile.type === 'crater') return { res: 'metal', amount: 12, text: '🕳 кратер: +12 ⛓' };
    if (tile.type === 'rock') return { res: 'metal', amount: 10, text: '🪨 скалы: +10 ⛓' };
    if (tile.type === 'biome') return { res: 'bio', amount: 14, text: '🌿 биом: +14 🌿' };
    if (tile.type === 'toxic') return { res: 'bio', amount: 9, text: '☣️ пустошь: +9 🌿' };
    if (tile.type === 'desert') return { res: 'metal', amount: 6, text: '🏜 песок: +6 ⛓' };
    if (tile.type === 'ice') return { res: 'bio', amount: 6, text: '🧊 лёд: +6 🌿' };
    if (T.water) return null;
    return { res: 'metal', amount: 5, text: '+5 ⛓' };
  }

  /** Открыть туман в радиусе r вокруг гекса. */
  function revealAround(state, col, row, r) {
    let n = 0;
    for (let dc = -r; dc <= r; dc++) {
      for (let dr = -r; dr <= r; dr++) {
        const c = col + dc, rr = row + dr;
        if (c < 0 || rr < 0 || c >= state.w || rr >= state.h) continue;
        if (H.distance({ col, row }, { col: c, row: rr }) > r) continue;
        const i = idx(c, rr);
        if (state.fog[i] !== 2) { state.fog[i] = 2; n++; }
      }
    }
    return n;
  }

  /** Ближайшее к юниту своё поселение/колония. */
  function ownBaseNear(state, unit, maxDist) {
    const list = settlements(state).filter((s) => H.distance(s, unit) <= (maxDist || 1));
    return list[0] || null;
  }

  /**
   * Доступные юниту действия (кроме «улучшений» и «атаки» — у них своя панель).
   * @returns {{key:string,icon:string,name:string,hint:string,costText:string,off:boolean,why:string}[]}
   */
  function unitAbilities(state, unit) {
    const acts = (SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit.type]) || [];
    const list = acts.filter((k) => k !== 'improve' && k !== 'attack')
      .map((k) => abilityInfo(state, unit, k));
    list.push(abilityInfo(state, unit, 'retire'));
    return list;
  }

  function abilityInfo(state, unit, key) {
    const A = (SF.ABILITIES && SF.ABILITIES[key]) || { icon: '•', name: key, hint: '' };
    const t = tileAt(state, unit.col, unit.row);
    const out = {
      key, icon: A.icon, name: A.name, hint: A.hint || '',
      costText: A.cost ? Object.keys(A.cost).map((r) => `${A.cost[r]} ${r === 'metal' ? '⛓' : r === 'bio' ? '🌿' : '🔬'}`).join(' ') : '',
      off: false, why: ''
    };
    const off = (why) => { if (!out.off) { out.off = true; out.why = why; } };

    if (!t) off('нет гекса');
    // Демобилизация не требует хода: юнит всё равно уходит из партии.
    if (unit.moves <= 0 && key !== 'retire' && key !== 'garrison') off('юнит уже действовал в этом ходу');
    if (A.cost && !state.admin) {
      for (const r in A.cost) if ((state.res[r] || 0) < A.cost[r]) off('не хватает ресурсов');
    }

    if (key === 'turret') {
      if (t && t.turret) off('на этом гексе уже есть турель');
      if (t && !TILES[t.type].walk) off('на воде турель не поставить');
    }
    if (key === 'repair') {
      const base = ownBaseNear(state, unit, 1);
      if (!base) off('нужно стоять на колонии или рядом');
      else if ((state.colonyHp || 100) >= 100) off('колония не повреждена');
    }
    if (key === 'mine') {
      const y = t && mineYield(t);
      if (!y) off(t && t.dep && t.dep.left <= 0 ? 'залежь истощена' : 'здесь нечего добывать');
    }
    if (key === 'heal') {
      const hurtUnit = (state.units || []).some((u) => u !== unit && u.alive !== false
        && H.distance(u, unit) <= 1 && (u.hp || 0) < (u.maxHp || 0));
      const base = ownBaseNear(state, unit, 1);
      if (!hurtUnit && !(base && (state.colonyHp || 100) < 100)) off('некого лечить');
    }
    if (key === 'green') {
      if (t && t.type === 'biome') off('здесь уже биом');
      if (t && !TILES[t.type].walk) off('океан не озеленить');
      if ((state.water || 0) < SF.WATER.greenCost) off('нужно ' + SF.WATER.greenCost + ' 💧 на полив');
    }
    if (key === 'melt') {
      if (!t || t.type !== 'ice') off('растапливать можно только лёд');
      else if ((state.water || 0) >= waterCap(state)) off('запас воды уже полон');
    }
    if (key === 'fortify') {
      if ((unit.hp || 0) >= (unit.maxHp || 0) && unit.charged) off('юнит и так готов');
    }
    if (key === 'retire') {
      out.gain = retireValue(state, unit);
      out.costText = '→ ' + resText(out.gain);
    }
    if (key === 'garrison') {
      if (unit.garrison) {
        out.icon = '↩';
        out.name = 'Снять с гарнизона';
        out.hint = 'Вернуть юнит в строй';
      } else if (!state.colony) {
        off('нужна колония');
      } else if (state.colony.col !== unit.col || state.colony.row !== unit.row) {
        off('встать в гарнизон можно только в колонии');
      }
      out.costText = unit.garrison ? '' : '+' + ((SF.GARRISON && SF.GARRISON.def) || 6) + ' 🛡 оборона';
    }
    if (key === 'contract') {
      const c = contractInfo(state, unit);
      if (!c) off('нет дружественной фракции');
      else out.costText = '→ ' + c.gems + ' 💎';
    }
    return out;
  }

  /** Выполнить действие юнита. */
  function doAbility(state, unit, key) {
    const info = abilityInfo(state, unit, key);
    if (info.off) return { ok: false, message: info.why || 'Нельзя' };
    const t = tileAt(state, unit.col, unit.row);
    const A = SF.ABILITIES[key] || {};
    const pay = () => {
      if (A.cost && !state.admin) for (const r in A.cost) state.res[r] = Math.max(0, (state.res[r] || 0) - A.cost[r]);
    };

    if (key === 'retire') return retireUnit(state, unit);
    if (key === 'garrison') return toggleGarrison(state, unit);
    if (key === 'contract') return sellContract(state, unit);

    if (key === 'turret') {
      pay();
      t.turret = true;
      unit.moves = 0;
      log(state, '🛡 Инженер построил турель — набеги станут слабее');
      return { ok: true, message: '🛡 Турель построена' };
    }
    if (key === 'repair') {
      const before = state.colonyHp || 100;
      state.colonyHp = Math.min(100, before + 8);
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, `🔧 Ремонт колонии: ${before} → ${state.colonyHp}`);
      return { ok: true, message: `🔧 Колония отремонтирована (+${state.colonyHp - before})` };
    }
    if (key === 'mine') {
      const y = mineYield(t);
      state.res[y.res] = (state.res[y.res] || 0) + y.amount;
      if (t.dep) t.dep.left = Math.max(0, t.dep.left - y.amount);
      else t.mineLeft = (t.mineLeft === undefined ? 3 : t.mineLeft) - 1;
      unit.moves = 0;
      const left = t.dep ? ` (осталось ${t.dep.left})` : '';
      log(state, `⛏ Экскаватор: ${y.text}${left}`);
      return { ok: true, message: `⛏ ${y.text}${left}` };
    }
    if (key === 'scout') {
      const r = unit.type === 'drone' ? 3 : 2;
      const n = revealAround(state, unit.col, unit.row, r);
      // Сканирование: вскрываем точные запасы залежей вокруг (радиус +1).
      let found = 0;
      state.tiles.forEach((t2) => {
        if (t2.seen || H.distance(unit, t2) > r + 1) return;
        t2.seen = true;
        if (t2.dep) found++;
      });
      if (found) state.res.sci = (state.res.sci || 0) + Math.min(3, found);
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, `👁 Разведка: открыто ${n} гексов, залежей изучено ${found}`);
      return { ok: true, message: `👁 Гексов: ${n} · залежей: ${found}${found ? ' · +' + Math.min(3, found) + ' 🔬' : ''}` };
    }
    if (key === 'heal') {
      let healed = 0;
      (state.units || []).forEach((u) => {
        if (u === unit || u.alive === false) return;
        if (H.distance(u, unit) > 1) return;
        const before = u.hp || 0;
        u.hp = Math.min(u.maxHp || before, before + 5);
        healed += (u.hp - before);
      });
      if (ownBaseNear(state, unit, 1) && (state.colonyHp || 100) < 100) {
        state.colonyHp = Math.min(100, (state.colonyHp || 100) + 5);
      }
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, `💚 Медик подлечил отряд (+${healed} HP)`);
      return { ok: true, message: `💚 Вылечено ${healed} HP` };
    }
    if (key === 'study') {
      state.res.sci = (state.res.sci || 0) + 5;
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, '📘 Савант: +5 🔬');
      return { ok: true, message: '📘 +5 🔬' };
    }
    if (key === 'melt') {
      const W = SF.WATER;
      state.waterMax = waterCap(state);
      const add = Math.min(W.meltAmount, state.waterMax - (state.water || 0));
      state.water = (state.water || 0) + add;
      t.type = 'desert';
      t.h = TILES.desert.h;
      t.mineLeft = undefined;
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, `🧊 Лёд растоплен: +${add} 💧, гекс стал проталиной`);
      return { ok: true, message: `🧊 +${add} 💧` };
    }
    if (key === 'green') {
      state.water = Math.max(0, (state.water || 0) - SF.WATER.greenCost);
      const from = TILES[t.type].name;
      t.type = 'biome';
      t.h = TILES.biome.h;
      t.rad = Math.max(0, (t.rad || 0) - 2);
      state.res.bio = (state.res.bio || 0) + 6;
      unit.moves = Math.max(0, unit.moves - 1);
      log(state, `🌱 Садовник: ${from} → Биом (+6 🌿)`);
      return { ok: true, message: '🌱 Гекс озеленён' };
    }
    if (key === 'fortify') {
      const before = unit.hp || 0;
      unit.hp = Math.min(unit.maxHp || before, before + 4);
      unit.charged = true;
      unit.moves = 0;
      log(state, `🛡 ${SF.UNITS[unit.type].name} окопался (+${unit.hp - before} HP, удар ×1.5)`);
      return { ok: true, message: `🛡 Окопался (+${unit.hp - before} HP)` };
    }
    return { ok: false, message: 'Неизвестное действие' };
  }

  function attackTargets(state, unit) {
    const out = [];
    H.neighbors(unit.col, unit.row).forEach((p) => {
      const t = tileAt(state, p.col, p.row);
      if (!t) return;
      // чужие юниты (рейдеры соперников)
      state.units.forEach((u) => {
        if (u.alive === false || !u.owner || u.owner === 'player') return;
        if (u.col !== t.col || u.row !== t.row) return;
        const f = state.factions.find((x) => x.id === u.owner);
        out.push({ kind: 'unit', unit: u, faction: f || { short: '?', relation: 40 }, col: t.col, row: t.row });
      });
      state.factions.forEach((f) => {
        if (f.defeated) return;
        if (f.colony && f.colony.col === t.col && f.colony.row === t.row && (f.colony.hp || 0) > 0) {
          out.push({ kind: 'colony', faction: f, col: t.col, row: t.row });
        }
        if (f.ship && f.ship.hp > 0 && f.ship.col === t.col && f.ship.row === t.row) {
          out.push({ kind: 'ship', faction: f, col: t.col, row: t.row });
        }
      });
    });
    return out;
  }

  /** Атака цели штурмовиком. */
  function attack(state, unit, target) {
    const acts = (SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit && unit.type]) || [];
    if (!unit || acts.indexOf('attack') < 0) return { ok: false, message: 'Этот юнит не умеет атаковать' };
    if (unit.moves <= 0) return { ok: false, message: 'Юнит уже действовал в этом ходу' };
    const f = target.faction;
    let dmg = unit.atk || 6;
    if (unit.charged) { dmg = Math.round(dmg * 1.5); unit.charged = false; }
    // Рейдер бьёт и отходит: тратит только один ход из запаса.
    unit.moves = unit.type === 'raider' ? Math.max(0, unit.moves - 1) : 0;

    if (target.kind === 'unit') {
      const u = target.unit;
      u.hp = (u.hp || 10) - dmg;
      if (u.hp <= 0) {
        killUnit(state, u);
        const tr = grantTrophy(state, 'unit');
        const up = addXp(state, unit, 10);
        log(state, `💀 Рейдер уничтожен (${unit.type}) · трофеи: ${resText(tr)}`);
        if (up) state.lastRankUp = up.name;
      } else {
        log(state, `⚔️ Рейдер ранен: −${dmg} (осталось ${u.hp})`);
      }
    } else if (target.kind === 'colony') {
      f.colony.hp = Math.max(0, (f.colony.hp || 20) - dmg);
      if (f.colony.hp <= 0) {
        const tr = grantTrophy(state, 'colony');
        addXp(state, unit, 25);
        log(state, `💥 Колония «${f.short}» уничтожена! Трофеи: ${resText(tr)}`);
        f.colony = null;
      } else {
        log(state, `⚔️ Удар по колонии «${f.short}»: −${dmg} (осталось ${f.colony.hp})`);
      }
    } else {
      f.ship.hp = Math.max(0, (f.ship.hp || 14) - dmg);
      if (f.ship.hp <= 0) {
        log(state, `💥 Корабль «${f.short}» сбит!`);
        f.ship.dead = true;
      } else {
        log(state, `⚔️ Удар по кораблю «${f.short}»: −${dmg} (осталось ${f.ship.hp})`);
      }
    }

    // Совет следит за агрессией: удар по нейтралу или члену совета бьёт по репутации.
    if (SF.council) SF.council.onAttack(state, f, (f.relation || 40) >= 35);

    // Ответная реакция: отношения падают, фракция может объявить вражду.
    f.relation = Math.max(0, (f.relation || 40) - 35);
    if ((f.relation || 0) < CONFIG.DIPLOMACY.raidRelation) f.hostile = true;
    if (f.colony) f.colony.buildings.turret = f.colony.buildings.turret || 0;
    checkFactionDefeat(state);
    return { ok: true, message: 'Атака', damage: dmg };
  }

  /** Фракция выбывает, если у неё нет ни колонии, ни корабля. */
  function checkFactionDefeat(state) {
    state.factions.forEach((f) => {
      if (f.defeated) return;
      const hasColony = f.colony && (f.colony.hp || 0) > 0;
      const hasShip = f.ship && (f.ship.hp || 0) > 0 && !f.ship.dead;
      if (!hasColony && !hasShip) {
        f.defeated = true;
        f.hostile = false;
        f.truceTurn = state.turn;
        log(state, `🏳️ ${f.name} выведена из игры`);
      }
    });
  }

  /* ================= дипломатия ================= */

  function relationLabel(v) {
    if (v >= 75) return 'Союз';
    if (v >= 55) return 'Дружба';
    if (v >= 35) return 'Нейтралитет';
    if (v >= 20) return 'Напряжённость';
    return 'Вражда';
  }

  /**
   * Дипломатическое действие.
   * @param {'pact'|'gift'|'tech'|'war'} kind
   */
  /** Курс сделки с фракцией: чем лучше отношения, тем выгоднее. */
  function tradeInfo(state, f, key) {
    const T = (CONFIG.DIPLOMACY.trade || {})[key];
    if (!T) return null;
    const rel = Math.min(100, Math.max(0, f.relation || 40));
    const bonus = 0.85 + rel / 200;
    // Санкции совета: обмен идёт по худшему курсу.
    const tariff = SF.council && SF.council.priceMul ? SF.council.priceMul(state) : 1;
    const gain = Math.max(1, Math.round(T.amount * T.rate * bonus / tariff));
    return {
      key, from: T.from, to: T.to, amount: T.amount, gain,
      can: !f.hostile && (state.res[T.from] || 0) >= T.amount && (T.to !== 'crystals' || !!state.galaxy)
    };
  }

  function diplomacy(state, factionId, kind) {
    const D = CONFIG.DIPLOMACY;
    const f = state.factions.find((x) => x.id === factionId);
    if (!f || f.defeated) return { ok: false, message: 'Фракция недоступна' };

    const pay = (cost) => {
      for (const k in cost) if ((state.res[k] || 0) < cost[k]) return false;
      for (const k in cost) state.res[k] -= cost[k];
      return true;
    };

    if (kind === 'pact') {
      if (!pay(D.pactCost)) return { ok: false, message: 'Нужно 30 ⛓' };
      f.relation = Math.min(100, (f.relation || 0) + D.pactGain);
      f.pact = true;
      f.hostile = false;
      f.truceTurn = state.turn;
      log(state, `🤝 Торговый пакт с «${f.short}»: +${D.pactIncome} ⛓/ход`);
      return { ok: true };
    }
    if (kind === 'gift') {
      if (!pay(D.giftCost)) return { ok: false, message: 'Нужно 25 🌿' };
      f.relation = Math.min(100, (f.relation || 0) + D.giftGain);
      f.hostile = false;
      f.truceTurn = state.turn;
      log(state, `🎁 Подарок «${f.short}»: отношения улучшились`);
      return { ok: true };
    }
    if (kind === 'tech') {
      if (!pay(D.techCost)) return { ok: false, message: 'Нужно 45 🔬' };
      // Обмен не выдаёт технологию, к которой ещё не открыт путь.
      const pool = (SF.TECHS || []).filter((t) => (state.techs || []).indexOf(t.id) < 0 && techAvailable(state, t.id));
      if (!pool.length) return { ok: false, message: 'Все технологии уже изучены' };
      const t = pool[Math.floor(Math.random() * pool.length)];
      state.techs.push(t.id);
      f.relation = Math.min(100, (f.relation || 0) + D.techGain);
      f.hostile = false;
      f.truceTurn = state.turn;
      log(state, `📡 Обмен с «${f.short}»: получена «${t.name}»`);
      return { ok: true };
    }
    if (kind === 'war') {
      f.relation = Math.max(0, (f.relation || 0) - D.warPenalty);
      f.hostile = true;
      f.pact = false;
      log(state, `⚔️ Война объявлена «${f.short}»`);
      return { ok: true };
    }
    if (kind.indexOf('trade_') === 0) {
      const info = tradeInfo(state, f, kind.slice(6));
      if (!info) return { ok: false, message: 'Неизвестная сделка' };
      if (f.hostile) return { ok: false, message: 'Фракция враждебна — торговли нет' };
      if ((state.res[info.from] || 0) < info.amount) return { ok: false, message: 'Не хватает ресурсов для сделки' };
      state.res[info.from] -= info.amount;
      if (info.to === 'crystals') {
        if (!state.galaxy) return { ok: false, message: 'Нет связи с флотом' };
        state.galaxy.crystals = (state.galaxy.crystals || 0) + info.gain;
      } else {
        state.res[info.to] = (state.res[info.to] || 0) + info.gain;
      }
      f.relation = Math.min(100, (f.relation || 40) + 2);
      log(state, `💱 Сделка с «${f.short}»: −${info.amount} ${info.from} → +${info.gain} ${info.to}`);
      return { ok: true, message: `Сделка: +${info.gain} ${info.to}` };
    }
    return { ok: false, message: 'Неизвестное действие' };
  }

  /* ================= журнал ================= */

  function log(state, text) {
    if (!state) return;
    if (!state.log) state.log = [];
    state.log.unshift({ text, turn: state.turn || 1 });
    if (state.log.length > 60) state.log.pop();
  }

  /* ================= туман войны ================= */

  /** @returns {Set<number>} индексы видимых сейчас тайлов */
  function computeVisible(state) {
    const vis = new Set();
    const sources = [];
    const bonus = state.scanBonus || 0;   // высокая площадка — видно дальше
    if (state.ship) sources.push({ col: state.ship.col, row: state.ship.row, r: CONFIG.SHIP_VISION + bonus });
    if (state.colony) sources.push({ col: state.colony.col, row: state.colony.row, r: CONFIG.COLONY_VISION + bonus });
    (state.units || []).forEach((u) => {
      if (u.alive !== false) sources.push({ col: u.col, row: u.row, r: CONFIG.UNIT_VISION + bonus });
    });
    (state.outposts || []).forEach((o) => sources.push({ col: o.col, row: o.row, r: CONFIG.UNIT_VISION + bonus }));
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

  function techById(id) { return (SF.TECHS || []).find((t) => t.id === id) || null; }

  /** Открыта ли технология: все предшественники изучены. */
  function techAvailable(state, id) {
    const T = techById(id);
    if (!T) return false;
    return (T.req || []).every((r) => hasTech(state, r));
  }

  function researchTech(state, id) {
    const T = techById(id);
    if (!T) return { ok: false, message: 'Неизвестная технология' };
    if (hasTech(state, id)) return { ok: false, message: 'Уже изучено' };
    const missing = (T.req || []).filter((r) => !hasTech(state, r));
    if (missing.length) {
      return { ok: false, message: 'Сначала: ' + missing.map((m) => techById(m).name).join(', ') };
    }
    if (state.res.sci < T.cost) return { ok: false, message: 'Нужно ' + T.cost + ' 🔬' };
    state.res.sci -= T.cost;
    state.techs.push(id);
    log(state, `${T.icon} Изучено: ${T.name}`);
    return { ok: true };
  }

  /** Лимит населения колонии. */
  function popCap(state) {
    if (!state.colony) return 0;
    return CONFIG.COLONY_POP_GOAL + (state.colony.buildings.housing || 0) * 6 + (hasTech(state, 'genetics') ? 8 : 0);
  }

  /** Стоимость постройки с учётом логистики. */
  function buildingCost(state, key) {
    const B = BUILDINGS[key];
    if (!B) return null;
    const FM = factionMods(state);
    const mul = (hasTech(state, 'logistics') ? 0.85 : 1) * (1 + (FM.buildCost || 0));
    const out = {};
    for (const k in B.cost) out[k] = Math.ceil(B.cost[k] * mul);
    return out;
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
    const R = SF.COLONY_REWARD;
    ['metal', 'bio', 'sci'].forEach((k) => { state.res[k] += R.res[k] || 0; });
    if (state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + R.crystals;
    log(state, `🏙 Колония основана! Награда: +${R.res.metal} ⛓ +${R.res.bio} 🌿 +${R.res.sci} 🔬 +${R.crystals} 💎`);
    return { ok: true, reward: { res: R.res, crystals: R.crystals } };
  }

  function buildBuilding(state, key) {
    const B = BUILDINGS[key];
    if (!B) return { ok: false, message: 'Неизвестная постройка' };
    if (!state.colony) return { ok: false, message: 'Сначала основайте колонию' };
    const era = eraInfo(state).index;
    if ((B.era || 0) > era) {
      return { ok: false, message: `Нужна эпоха «${SF.ERAS[B.era].name}»` };
    }
    if (key === 'spaceport') return buildSpaceport(state);
    const cost = buildingCost(state, key);
    for (const k in cost) {
      if ((state.res[k] || 0) < cost[k]) return { ok: false, message: 'Не хватает ' + k };
    }
    for (const k in cost) state.res[k] -= cost[k];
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

    // 1b. Рабочие: улучшения гексов.
    state.tiles.forEach((t) => {
      const im = t.improve;
      if (!im) return;
      if (im.upgrading) {
        im.left--;
        if (im.left <= 0) {
          im.upgrading = false;
          im.lvl = (im.lvl || 1) + 1;
          const sp = improveSpec(t);
          log(state, `⬆ ${sp.icon} ${sp.name} (ур. ${sp.lvl}) готова`);
        }
        return;
      }
      if (im.done) return;
      im.left--;
      if (im.left <= 0) {
        im.done = true;
        const sp = improveSpec(t);
        log(state, `${sp.icon} ${sp.name} построена`);
      }
    });

    // 1c. Доход с улучшений.
    state.tiles.forEach((t) => {
      if (!t.improve || !t.improve.done) return;
      if (t.improve.owner && t.improve.owner !== 'player') return;
      const y = (improveSpec(t) || {}).yield || {};
      const M = ecoMul(state);
      // Шахта выкачивает залежь: кончилась — кончился доход.
      if (t.improve.key === 'mine' && t.dep) {
        if (t.dep.left <= 0) return;
        t.dep.left = Math.max(0, t.dep.left - Math.max(1, y.metal || 0));
        if (t.dep.left === 0) log(state, '⛏ Залежь на гексе исчерпана');
      }
      if (y.food) state.res.bio += Math.round(y.food * 0.5 * M.bio);
      if (y.metal) state.res.metal += Math.round(y.metal * M.metal);
      if (y.sci) state.res.sci += Math.round(y.sci * M.sci);
      if (y.energy) state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + y.energy);
    });

    // 1c2. Вода: приток (водокачки, берег, лёд под улучшением).
    const W = SF.WATER;
    state.waterMax = waterCap(state);
    let waterIn = 0;
    if (state.colony) {
      waterIn += ((state.colony.buildings && state.colony.buildings.pump) || 0) * W.pumpYield;
      if (waterTiles(state) > 0) waterIn += 1;
    }
    (state.outposts || []).forEach((o) => {
      const near = H.neighbors(o.col, o.row).some((p) => {
        const t = tileAt(state, p.col, p.row);
        return t && TILES[t.type] && TILES[t.type].water;
      });
      if (near) waterIn += 1;
    });
    state.tiles.forEach((t) => {
      if (t.type === 'ice' && t.improve && t.improve.done && (!t.improve.owner || t.improve.owner === 'player')) waterIn += 1;
    });
    state.water = Math.min(state.waterMax, (state.water || 0) + waterIn);

    // 1d. Поселения растут и работают по специализации.
    (state.outposts || []).forEach((o) => {
      if ((o.pop || 1) < CONFIG.SETTLEMENT_MAX_POP) {
        o.food = (o.food || 0) + outpostFood(o);
        if (o.food >= CONFIG.SETTLEMENT_POP_FOOD_COST) {
          o.food -= CONFIG.SETTLEMENT_POP_FOOD_COST;
          o.pop = (o.pop || 1) + 1;
          log(state, `🏘 Поселение выросло: ${o.pop} чел.`);
        }
      } else {
        o.food = 0;
      }
      const info = outpostInfo(state, o);
      const M = ecoMul(state);
      const ot = tileAt(state, o.col, o.row);
      if (ot && ot.dep) {
        if (ot.dep.left <= 0) { o.dry = true; return; }
        ot.dep.left = Math.max(0, ot.dep.left - Math.max(1, info.output));
      }
      state.res[info.res] = (state.res[info.res] || 0) + Math.max(1, Math.round(info.output * (M[info.res] || 1)));
    });

    // Гексы, где стоят свои юниты и поселения, считаются изученными.
    (state.units || []).forEach((u) => {
      if (u.owner && u.owner !== 'player') return;
      const t = tileAt(state, u.col, u.row);
      if (t) t.seen = true;
    });
    (state.outposts || []).forEach((o) => {
      const t = tileAt(state, o.col, o.row);
      if (t) t.seen = true;
    });

    // 1e. Юниты восстанавливают очки движения.
    (state.units || []).forEach((u) => { u.moves = u.garrison ? 0 : u.maxMoves; });

    // 2. Пассивные эффекты технологий.
    if (hasTech(state, 'atmo')) state.planet.atmo = Math.min(4, +(state.planet.atmo + 0.08).toFixed(3));
    if (hasTech(state, 'shield')) state.planet.rad = Math.max(0, state.planet.rad - 3);
    if (hasTech(state, 'hydroponics')) state.res.bio += 2;
    if (hasTech(state, 'refining')) state.res.metal += 2;
    if (hasTech(state, 'fusion')) state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + 3);

    // 3. Колония.
    if (state.colony) {
      const c = state.colony;
      const need = waterNeed(state);
      const wet = (state.water || 0) >= need;
      if (wet) state.water = Math.max(0, state.water - need);
      if (!wet && need > 0 && !state.drought) {
        state.drought = true;
        log(state, '💧 Нет воды на полив: фермы и гидропоника дают половину');
      } else if (wet) {
        state.drought = false;
      }
      const farmBonus = hasTech(state, 'agro') ? 2 : 0;
      const grow = (1 + ((c.buildings.clinic || 0) + (c.buildings.hydro || 0)) * 0.5 + (factionMods(state).pop || 0))
        * (wet && state.water >= 5 ? 1.15 : 1);
      const food = (CONFIG.COLONY_BASE_FOOD + c.buildings.farm * (CONFIG.COLONY_FOOD_PER_FARM + farmBonus)
        - c.pop * CONFIG.COLONY_FOOD_PER_POP) * grow * (wet ? 1 : W.dryMul);
      c.food += food;
      if (c.food >= CONFIG.COLONY_POP_FOOD_COST) {
        c.food -= CONFIG.COLONY_POP_FOOD_COST;
        if (c.pop < popCap(state)) {
          c.pop++;
          log(state, `👶 Население колонии: ${c.pop}`);
        } else if (c.food > CONFIG.COLONY_POP_FOOD_COST * 3) {
          c.food = CONFIG.COLONY_POP_FOOD_COST * 3;
        }
      } else if (c.food < 0) {
        c.food = 0;
        if (c.pop > 0 && food < -2) { c.pop--; log(state, `📉 Население упало до ${c.pop}`); }
      }
      const M = ecoMul(state);
      const b = c.buildings;
      state.res.metal += Math.round((b.mine * (hasTech(state, 'deep') ? 3 : 2) + (b.foundry || 0) * 3 + (b.aicore || 0) * 2) * M.metal);
      state.res.bio += Math.round((b.farm * 1.5 + (b.hydro || 0) * 3 + (b.aicore || 0) * 2) * M.bio);
      state.res.sci += Math.round((b.lab * 2 + (b.genelab || 0) * 3 + (b.aicore || 0) * 3) * M.sci);
      state.planet.rad = Math.max(0, state.planet.rad - b.lab);
      if (b.reactor) state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + b.reactor * 5);
      if (b.shieldgen) state.colonyHp = Math.min(100, (state.colonyHp || 100) + b.shieldgen * 8);
    }

    // 4. Корабль: регенерация энергии у колонии.
    if (state.colony) state.ship.energy = Math.min(state.ship.maxEnergy, state.ship.energy + 12);

    // 4b. Доход с торговых пактов + дипломатия.
    state.factions.forEach((f) => {
      if (f.defeated) return;
      if (f.pact) state.res.metal += CONFIG.DIPLOMACY.pactIncome;
      if (!f.hostile) f.relation = Math.min(60, (f.relation || 40) + 1);
    });

    // 4c. Набеги враждебных фракций.
    state.factions.forEach((f) => {
      if (f.defeated || !f.hostile) return;
      if (!state.colony && !(state.outposts || []).length) return;
      const aggro = diffOf(state).aiAggro * (state.siteAggro || 1);
      if (state.turn % Math.max(2, Math.round(CONFIG.DIPLOMACY.raidEvery / aggro)) !== 0) return;
      const fieldTurrets = (state.tiles || []).filter((t) => t.turret).length;
      const def = (state.colony ? state.colony.buildings.turret || 0 : 0) * 6
        + fieldTurrets * 6 + (hasTech(state, 'turrets') ? 8 : 0)
        + garrisonCount(state) * ((SF.GARRISON && SF.GARRISON.def) || 6);
      if (state.admin) return;
      const defTotal = def + (state.colony ? (state.colony.buildings.radar || 0) * 10 : 0);
      const dmg = Math.max(1, Math.round((CONFIG.DIPLOMACY.raidDamage - Math.floor(defTotal / 4)) * diffOf(state).raidMul));
      state.colonyHp = Math.max(0, (state.colonyHp || 100) - dmg);
      const stolen = Math.min(state.res.metal, 6);
      state.res.metal -= stolen;
      log(state, `🚨 Набег «${f.short}»: −${dmg} прочности колонии, −${stolen} ⛓`);
      if (state.colonyHp <= 0 && state.colony) {
        log(state, `💥 Колония «${f.short}» разрушена!`);
        state.colony = null;
        state.colonyHp = 100;
      }
    });

    // 4d. Уровень развития.
    const lvl = levelInfo(state);
    if (state.level === undefined) state.level = 0;
    if (lvl.index > state.level) {
      state.level = lvl.index;
      state.res.metal += 40;
      state.res.bio += 20;
      state.res.sci += 8;
      log(state, `⭐ Новый уровень: ${lvl.name}! (+40 ⛓ +20 🌿 +8 🔬)`);
    }

    // 4d2. Эпохи: переход даёт разовую награду.
    const era = eraInfo(state);
    if (state.era === undefined) state.era = 0;
    if (era.index > state.era) {
      state.era = era.index;
      const b = SF.ERAS[era.index].bonus || {};
      for (const k in b) state.res[k] = (state.res[k] || 0) + b[k];
      const txt = Object.keys(b).map((k) => `${b[k]} ${k === 'metal' ? '⛓' : k === 'bio' ? '🌿' : '🔬'}`).join(' ');
      log(state, `🕰 Новая эпоха: ${SF.ERAS[era.index].name}! ${txt}`);
    }

    // 4e. Веха освоения (не конец игры — просто бонус).
    if (!state.milestone && totalPop(state) >= CONFIG.COLONY_POP_GOAL) {
      state.milestone = true;
      state.res.metal += 60;
      state.res.sci += 15;
      log(state, '🌍 Планета освоена! Дальше — бесконечное развитие');
    }

    // 4f. Админ-режим: тестовые ресурсы.
    if (state.admin) {
      state.res.metal += 200;
      state.res.bio += 200;
      state.res.sci += 120;
      if (state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + 30;
    }

    // 4g. Галактический совет: дедлайны, задания, флот.
    if (SF.council) {
      const msgs = SF.council.onTurn(state) || [];
      msgs.forEach((m) => log(state, m));
    }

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
    // Свободная игра: проиграть нельзя. Соперники — только вызов, не таймер.
    checkFactionDefeat(state);
    const alive = state.factions.filter((f) => !f.defeated);
    if (state.factions.length && alive.length === 0 && !state.victoryShown) {
      state.victoryShown = true;
      const g = state.galaxy;
      if (g) g.crystals = (g.crystals || 0) + 40;
      log(state, '🌟 Соперники повержены! +40 💎 на корабль');
    }
    return null;
  }

  /* ================= космодром и перелёт ================= */

  /** Состояние космодрома: что уже готово, чего не хватает. */
  function spaceportInfo(state) {
    const SP = CONFIG.SPACEPORT;
    const lvl = levelInfo(state);
    const built = !!(state.colony && state.colony.buildings.spaceport);
    const levelOk = lvl.index >= SP.levelIndex;
    const techOk = hasTech(state, SP.tech);
    const cost = BUILDINGS.spaceport.cost;
    const canPay = ['metal', 'bio', 'sci'].every((k) => (state.res[k] || 0) >= cost[k]);
    const reasons = [];
    if (!state.colony) reasons.push('нужна колония');
    if (!levelOk) reasons.push('уровень «' + SF.COLONY_LEVELS[SP.levelIndex].name + '»');
    if (!techOk) reasons.push('технология «' + techById(SP.tech).name + '»');
    return { built, levelOk, techOk, canPay, cost, ready: !built && levelOk && techOk && canPay, reasons, level: lvl };
  }

  function buildSpaceport(state) {
    const info = spaceportInfo(state);
    if (info.built) return { ok: false, message: 'Космодром уже построен' };
    if (!info.levelOk || !info.techOk) {
      return { ok: false, message: 'Нужно: ' + info.reasons.join(', ') };
    }
    const cost = info.cost;
    for (const k in cost) {
      if ((state.res[k] || 0) < cost[k]) return { ok: false, message: 'Не хватает ' + k };
    }
    for (const k in cost) state.res[k] -= cost[k];
    state.colony.buildings.spaceport = 1;
    const g = state.galaxy;
    if (g && g.planets) g.planets[state.planetId] = planetSummary(state);
    if (g) g.crystals = (g.crystals || 0) + 60;
    log(state, '🚀 Космодром построен! Планета освоена, +60 💎 на корабль');
    return { ok: true };
  }

  /** Итоги планеты для галактической карты. */
  function planetSummary(state) {
    const lvl = levelInfo(state);
    return {
      colonized: true,
      level: lvl.index,
      levelName: lvl.name,
      score: lvl.score,
      pop: totalPop(state),
      turn: state.turn,
      spaceport: !!(state.colony && state.colony.buildings.spaceport)
    };
  }

  /**
   * Собирает резерв для перелёта и записывает итоги планеты в галактику.
   * Возвращает объект резерва для следующей миссии.
   */
  function leavePlanet(state) {
    const SP = CONFIG.SPACEPORT;
    const g = state.galaxy;
    if (g && g.planets) g.planets[state.planetId] = planetSummary(state);
    const reserve = {
      metal: Math.floor((state.res.metal || 0) * SP.carry.metal),
      bio: Math.floor((state.res.bio || 0) * SP.carry.bio),
      sci: Math.floor((state.res.sci || 0) * SP.carry.sci),
      techs: (state.techs || []).slice()
    };
    if (g) g.reserve = reserve;
    return reserve;
  }

  /* ================= сохранение ================= */

  const SLOTS = 3;

  function slotKey(n) { return CONFIG.SAVE_KEY + '_slot' + n; }

  /** Снимок текущего прогресса в формате сейва. */
  function snapshot(state) {
    return {
      v: 3,
      galaxy: state.galaxy,
      mission: state.screen === 'mission' ? state : (state.pendingMission || null),
      screen: (state.screen === 'mission') ? 'mission' : 'galaxy'
    };
  }

  /** Проверка формата: сейв другой раскладки (плоская карта ↔ глобус) несовместим. */
  function valid(data) {
    if (!data || data.v !== 3) return false;
    if (data.mission && Array.isArray(data.mission.tiles) && data.mission.tiles.length !== CONFIG.COLS) return false;
    return true;
  }

  function save(state) {
    try {
      root.localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify(snapshot(state)));
    } catch (e) { /* приватный режим */ }
  }

  function load() {
    try {
      const raw = root.localStorage.getItem(CONFIG.SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      return valid(data) ? data : null;
    } catch (e) { return null; }
  }

  /** Ручной слот 1..3: не перетирается автосейвом. */
  function saveSlot(n, state) {
    try {
      const data = snapshot(state);
      data.savedAt = Date.now();
      root.localStorage.setItem(slotKey(n), JSON.stringify(data));
      return true;
    } catch (e) { return false; }
  }

  function loadSlot(n) {
    try {
      const raw = root.localStorage.getItem(slotKey(n));
      if (!raw) return null;
      const data = JSON.parse(raw);
      return valid(data) ? data : null;
    } catch (e) { return null; }
  }

  /** Краткая сводка слота для списка в меню. */
  function slotInfo(n) {
    const data = loadSlot(n);
    if (!data) return { n, empty: true };
    const g = data.galaxy || {};
    const m = data.mission || {};
    const planet = (m.planet && m.planet.name) || (m.planetId ? m.planetId : 'галактика');
    const f = (SF.PLAYER_FACTIONS || []).find((x) => x.id === g.faction);
    return {
      n, empty: false, planet,
      turn: m.turn || 0,
      faction: f ? f.name : (g.faction || '—'),
      savedAt: data.savedAt || 0
    };
  }

  function clearSlot(n) {
    try { root.localStorage.removeItem(slotKey(n)); } catch (e) { /* ignore */ }
  }

  /* ================= ветераны, гарнизон, трофеи ================= */

  /** Текущее звание юнита по опыту. */
  function rankOf(unit) {
    const R = SF.RANKS || [];
    let r = R[0] || { xp: 0, name: '', stars: '', atk: 0, hp: 0 };
    R.forEach((x) => { if ((unit.xp || 0) >= x.xp) r = x; });
    return r;
  }

  /** Опыт за бой. При смене звания юнит получает прибавку к атаке и прочности. */
  function addXp(state, unit, n) {
    if (!unit || unit.alive === false || !n) return null;
    const before = rankOf(unit);
    unit.xp = (unit.xp || 0) + n;
    const after = rankOf(unit);
    if (after === before) return null;
    unit.atk = (unit.atk || 0) + (after.atk - before.atk);
    unit.maxHp = (unit.maxHp || 10) + (after.hp - before.hp);
    unit.hp = unit.maxHp;
    log(state, `🎖 ${(SF.UNITS[unit.type] || {}).name} — звание «${after.name}» (+${after.atk - before.atk} атаки, +${after.hp - before.hp} HP)`);
    return after;
  }

  /** Трофеи с поверженной цели. */
  function grantTrophy(state, kind) {
    const g = (SF.TROPHY && SF.TROPHY[kind]) || {};
    ['metal', 'bio', 'sci'].forEach((r) => { if (g[r]) state.res[r] = (state.res[r] || 0) + g[r]; });
    return g;
  }

  function garrisonCount(state) {
    return (state.units || []).filter((u) => u.alive !== false && u.garrison).length;
  }

  /** Поставить юнит в гарнизон колонии или снять его оттуда. */
  function toggleGarrison(state, unit) {
    const name = (SF.UNITS[unit.type] || {}).name || 'Юнит';
    if (unit.garrison) {
      unit.garrison = false;
      unit.moves = 0;
      log(state, `↩ ${name} снят с гарнизона`);
      return { ok: true, message: '↩ Гарнизон снят — юнит снова в строю' };
    }
    unit.garrison = true;
    unit.moves = 0;
    const def = (SF.GARRISON && SF.GARRISON.def) || 6;
    log(state, `🛡 ${name} встал в гарнизон: +${def} к обороне колонии`);
    return { ok: true, message: `🛡 Гарнизон: +${def} к обороне колонии` };
  }

  /** Кто купит юнита: невраждебная фракция с нормальными отношениями. */
  function contractInfo(state, unit) {
    const f = (state.factions || []).find((x) => !x.defeated && !x.hostile && (x.relation || 0) >= 30);
    if (!f || !unit) return null;
    const c = unitCost(state, unit.type);
    const gems = Math.max(1, Math.floor(((c.metal || 0) + (c.bio || 0) + (c.sci || 0)) / 12));
    return { faction: f, gems };
  }

  /** Продать юнит по контракту: кристаллы на корабль, отношения растут. */
  function sellContract(state, unit) {
    const info = contractInfo(state, unit);
    if (!info) return { ok: false, message: 'Нет фракции, готовой купить юнита' };
    const name = (SF.UNITS[unit.type] || {}).name || 'Юнит';
    if (state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + info.gems;
    info.faction.relation = Math.min(100, (info.faction.relation || 40) + 6);
    killUnit(state, unit);
    log(state, `🤝 ${name} продан «${info.faction.short}» за ${info.gems} 💎`);
    return { ok: true, message: `🤝 +${info.gems} 💎`, gems: info.gems };
  }

  /* ================= орбитальный десант ================= */

  /** Отправить юнит в орбитальный ангар: он полетит на следующую планету. */
  function sendToOrbit(state, unit) {
    const g = state.galaxy;
    if (!g) return { ok: false, message: 'Орбита доступна только в миссии' };
    if (!(state.colony && state.colony.buildings.spaceport)) {
      return { ok: false, message: 'Нужен космодром в колонии' };
    }
    const cap = (SF.ROSTER && SF.ROSTER.cap) || 4;
    g.roster = g.roster || [];
    if (g.roster.length >= cap) return { ok: false, message: 'Ангар полон: ' + cap + ' мест' };
    const name = (SF.UNITS[unit.type] || {}).name || 'Юнит';
    g.roster.push({ type: unit.type, xp: unit.xp || 0, hp: unit.maxHp || unit.hp || 10 });
    killUnit(state, unit);
    log(state, '🚀 ' + name + ' поднят на орбиту и ждёт перелёта');
    return { ok: true, message: '🚀 ' + name + ' в ангаре (' + g.roster.length + '/' + cap + ')' };
  }

  /** Высадить орбитальный десант у корабля на новой планете. */
  function deployRoster(state) {
    const g = state.galaxy;
    if (!g || !g.roster || !g.roster.length) return [];
    const out = [];
    g.roster.forEach((r) => {
      const U = SF.UNITS[r.type];
      if (!U) return;
      const spot = freeSpawnTile(state, state.ship.col, state.ship.row)
        || { col: state.ship.col, row: state.ship.row };
      state.units.push({
        id: state.nextUnitId++, type: r.type, owner: 'player',
        col: spot.col, row: spot.row, moves: U.moves, maxMoves: U.moves, alive: true,
        hp: U.hp || 10, maxHp: U.hp || 10, atk: U.atk || 0,
        xp: r.xp || 0
      });
      out.push(r.type);
    });
    g.roster = [];
    return out;
  }

  /* ================= демобилизация и переподготовка ================= */

  function resText(r) {
    const p = [];
    if (r.metal) p.push(r.metal + ' ⛓');
    if (r.bio) p.push(r.bio + ' 🌿');
    if (r.sci) p.push(r.sci + ' 🔬');
    if (r.crystals) p.push(r.crystals + ' 💎');
    return p.join(' ');
  }

  /** Все соперники на планете повержены. */
  function planetCleared(state) {
    const fs = state.factions || [];
    return !!(fs.length && fs.every((f) => f.defeated));
  }

  /** Возврат за демобилизацию: половина цены, урезанная по остатку HP. */
  function retireValue(state, unit) {
    const U = SF.UNITS[unit.type] || {};
    const cost = unitCost(state, unit.type) || U.cost || {};
    const maxHp = unit.maxHp || U.hp || 1;
    const hp = Math.max(0, Math.min(1, (unit.hp || 0) / maxHp));
    const k = 0.5 * Math.max(0.35, hp);
    const out = {};
    ['metal', 'bio', 'sci'].forEach((r) => {
      const v = Math.floor((cost[r] || 0) * k);
      if (v > 0) out[r] = v;
    });
    return out;
  }

  /** Распустить юнит: он уходит из партии, ресурсы возвращаются. */
  function retireUnit(state, unit) {
    if (!unit || unit.alive === false) return { ok: false, message: 'Юнита уже нет' };
    const gain = retireValue(state, unit);
    ['metal', 'bio', 'sci'].forEach((r) => { if (gain[r]) state.res[r] = (state.res[r] || 0) + gain[r]; });
    const name = (SF.UNITS[unit.type] || {}).name || 'Юнит';
    killUnit(state, unit);
    log(state, '💰 ' + name + ' демобилизован: ' + resText(gain));
    if (SF.campaign) SF.campaign.noteRetire(state);
    return { ok: true, message: '💰 ' + name + ': ' + resText(gain), gain };
  }

  /** В кого можно переобучить: только из боевых и только открытых эпохой. */
  function retrainTargets(state, unit) {
    const R = SF.RETRAIN;
    if (!R || !unit || R.from.indexOf(unit.type) < 0) return [];
    return R.targets.map((type) => {
      const T = SF.UNITS[type] || {};
      const base = unitCost(state, type);
      const cost = {};
      ['metal', 'bio', 'sci'].forEach((r) => {
        const v = Math.ceil((base[r] || 0) * R.fee);
        if (v > 0) cost[r] = v;
      });
      const out = { type, name: T.name, icon: T.icon, cost, costText: resText(cost), off: false, why: '' };
      const era = T.era || 0;
      if (era > eraInfo(state).index) {
        out.off = true;
        out.why = 'эпоха «' + ((SF.ERAS[era] && SF.ERAS[era].name) || era) + '»';
      } else if (!unitAvailable(state, type)) {
        out.off = true;
        out.why = 'недоступен';
      } else if (!state.admin && !['metal', 'bio', 'sci'].every((r) => (state.res[r] || 0) >= (cost[r] || 0))) {
        out.off = true;
        out.why = 'не хватает ресурсов';
      } else if (unit.moves <= 0) {
        out.off = true;
        out.why = 'юнит уже действовал';
      }
      return out;
    });
  }

  /** Переобучить боевой юнит в специалиста: юнит остаётся на гексе. */
  function retrainUnit(state, unit, type) {
    const t = retrainTargets(state, unit).filter((x) => x.type === type)[0];
    if (!t) return { ok: false, message: 'Этот юнит не переобучается' };
    if (t.off) return { ok: false, message: t.why };
    if (!state.admin) ['metal', 'bio', 'sci'].forEach((r) => { if (t.cost[r]) state.res[r] = Math.max(0, (state.res[r] || 0) - t.cost[r]); });
    const T = SF.UNITS[type];
    const from = (SF.UNITS[unit.type] || {}).name || 'Юнит';
    unit.type = type;
    unit.maxHp = T.hp || 10;
    unit.hp = unit.maxHp;
    unit.atk = T.atk || 0;
    unit.moves = 0;
    unit.charged = false;
    if (T.vision) unit.vision = T.vision; else delete unit.vision;
    log(state, '🔧 ' + from + ' переобучен в «' + T.name + '»');
    return { ok: true, message: '🔧 ' + from + ' → ' + T.name };
  }

  SF.state = {
    makeRng, idx, tileAt, createGalaxy, createMission,
    computeVisible, updateFog, isVisible,
    moveShip, startAction, actionRange, buildColony, buildBuilding,
    canColonize, researchTech, hasTech, endTurn, checkEnd, log,
    settlements, totalPop, factionPop, unitsAt, unitById, spawnUnit, reachableTiles, moveUnit, isSettlementTile,
    devScore, levelInfo, attackTargets, attack, checkFactionDefeat, diplomacy, relationLabel,
    buildImprovement, foundOutpost, killUnit,
    unitAbilities, abilityInfo, doAbility, mineYield, revealAround,
    planetCleared, retireValue, retireUnit, retrainTargets, retrainUnit, resText,
    rankOf, addXp, grantTrophy, garrisonCount, toggleGarrison, contractInfo, sellContract,
    sendToOrbit, deployRoster,
    waterCap, waterTiles, waterNeed, setColonySpec,
    improveSpec, improveNext, upgradeImprovement,
    colonyRadius, nearestSettlement, buildableZone,
    techById, techAvailable, popCap, buildingCost,
    spaceportInfo, buildSpaceport, planetSummary, leavePlanet,
    outpostAt, outpostInfo, setOutpostFocus, outpostFood, OUTPOST_FOCUS, tradeInfo,
    eraInfo, factionDef, factionMods, diffOf, ecoMul, unitCost, unitAvailable,
    spawnAnomalies, rewardTiles, roulettePick, applyRoulette, spawnFreeUnit, applyPromo,
    save, load, snapshot, saveSlot, loadSlot, slotInfo, clearSlot, SLOTS
  };
})(window);
