/* ============================================================
   Stellar Frontier: Exodus — игровой контроллер
   Поток хода, фаза ИИ, звук, связка UI ↔ состояние ↔ рендер.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG } = SF;
  const H = SF.hex;

  const game = { state: null, selected: null };
  let audioCtx = null;

  /* ================= звук ================= */

  function ac() {
    // Один контекст на всю игру — из SF.audiobus, если он есть.
    if (SF.audiobus) {
      const shared = SF.audiobus.ctx();
      if (shared) return shared;
    }
    if (!audioCtx) {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  const sfx = { vol: 0.8, muted: false };

  // Каждый звук живёт на своей шине: щелчки интерфейса не должны
  // перебивать музыку, а эффекты — тем более.
  const CHANNELS = {
    click: 'ui', pickup: 'ui', upgrade: 'ui',
    action: 'sfx', move: 'sfx', turn: 'sfx', error: 'sfx', alarm: 'sfx',
    hit: 'sfx', crash: 'sfx', launch: 'sfx', arrive: 'sfx', win: 'sfx', lose: 'sfx'
  };
  const LOUD = { hit: 1, crash: 1, win: 1, lose: 1, arrive: 1, alarm: 1 };

  function busFor(channel) {
    if (SF.audiobus) return SF.audiobus.bus(channel);
    return ac();
  }

  function blip(freq, dur, type, gain, channel) {
    const ch = channel || 'sfx';
    const level = SF.audiobus ? SF.audiobus.effective(ch) : (sfx.muted ? 0 : sfx.vol);
    if (level <= 0.001) return;
    const ctx = ac();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'triangle';
    o.frequency.value = freq;
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime((gain || 0.05) * level, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(busFor(ch) || ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur + 0.02);
  }

  /* ---------- музыка живёт в js/music.js (SF.music) ---------- */

  let musicVol = 0.35;

  function ch(name) {
    const c = CHANNELS[name] || 'sfx';
    if (SF.audiobus && LOUD[name]) SF.audiobus.duck(700);
    return c;
  }

  const audio = {
    click() { blip(660, 0.07, 'triangle', 0.035, ch('click')); },
    action() { blip(520, 0.09, 'square', 0.03, ch('action')); setTimeout(() => blip(780, 0.12, 'square', 0.025, ch('action')), 60); },
    move() { blip(300, 0.14, 'sine', 0.04, ch('move')); },
    turn() { blip(220, 0.1, 'sine', 0.035, ch('turn')); setTimeout(() => blip(330, 0.14, 'sine', 0.03, ch('turn')), 90); },
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.05, ch('win')), i * 130)); },
    lose() { [330, 262, 196, 147].forEach((f, i) => setTimeout(() => blip(f, 0.34, 'sawtooth', 0.04, ch('lose')), i * 150)); },
    error() { blip(160, 0.12, 'square', 0.03, ch('error')); },
    hit() {
      blip(120, 0.18, 'sawtooth', 0.05, ch('hit'));
      setTimeout(() => blip(70, 0.22, 'square', 0.04, ch('hit')), 40);
    },
    launch() {
      [180, 240, 320, 440, 600].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'sawtooth', 0.045, ch('launch')), i * 110));
    },
    pickup(gem) { blip(gem ? 1180 : 880, 0.09, 'triangle', 0.03, ch('pickup')); },
    crash() {
      blip(95, 0.24, 'sawtooth', 0.055, ch('crash'));
      setTimeout(() => blip(58, 0.22, 'square', 0.045, ch('crash')), 45);
    },
    arrive() { [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => blip(f, 0.32, 'triangle', 0.05, ch('arrive')), i * 105)); },
    upgrade() { [440, 660, 880].forEach((f, i) => setTimeout(() => blip(f, 0.15, 'square', 0.038, ch('upgrade')), i * 65)); },
    alarm() {
      [0, 220, 440].forEach((d) => setTimeout(() => blip(880, 0.16, 'square', 0.045, ch('alarm')), d));
    },
    /** Шина, на которую уходит звук — нужно тестам и панели настроек. */
    channelOf(name) { return CHANNELS[name] || 'sfx'; },
    /** Применить настройки из SF.settings. */
    applySettings(cfg) {
      if (!cfg) return;
      sfx.vol = cfg.sfx === undefined ? 0.8 : cfg.sfx;
      sfx.muted = !!cfg.muted;
      musicVol = cfg.music === undefined ? 0.35 : cfg.music;
      if (SF.audiobus) SF.audiobus.apply({ master: cfg.master, ui: cfg.ui, sfx: sfx.vol, music: musicVol, muted: sfx.muted });
      if (SF.music) SF.music.apply({ music: musicVol, muted: sfx.muted, track: cfg.track });
    },
    get settings() { return { sfx: sfx.vol, music: musicVol, muted: sfx.muted, track: SF.music ? SF.music.track : 'ambient' }; }
  };

  /* ---------- события на освоенных мирах ---------- */

  const WORLD_EVENTS = [
    { id: 'meteor', icon: '☄️', text: 'Метеоритный дождь: +45 металла',
      apply(st) { st.res.metal += 45; } },
    { id: 'bloom', icon: '🌿', text: 'Вспышка биомассы: +40 биомассы',
      apply(st) { st.res.bio += 40; } },
    { id: 'archive', icon: '📜', text: 'Архив предтеч: +35 науки',
      apply(st) { st.res.sci += 35; } },
    { id: 'spring', icon: '💧', text: 'Открыт подземный источник: +4 воды',
      apply(st) { st.water = (st.water || 0) + 4; } },
    { id: 'revolt', icon: '🔥', text: 'Беспорядки в колонии: −30 металла, −2 воды',
      apply(st) { st.res.metal = Math.max(0, st.res.metal - 30); st.water = Math.max(0, (st.water || 0) - 2); } }
  ];

  /** Раз в несколько ходов на освоенной планете что-то происходит.
   *  Дешёвый способ напомнить, что мир живой, без новой системы. */
  function maybeWorldEvent(st) {
    if (!st || st.screen !== 'mission' || !st.colony) return null;
    if ((st.turn || 1) < 8) return null;                 // первые ходы спокойные
    if (Math.random() > 0.16) return null;
    const ev = WORLD_EVENTS[Math.floor(Math.random() * WORLD_EVENTS.length)];
    ev.apply(st);
    SF.state.log(st, ev.icon + ' ' + ev.text);
    SF.ui.toast(ev.icon + ' ' + ev.text, ev.id === 'revolt' ? 'warn' : 'ok');
    if (SF.ui.syncMission) SF.ui.syncMission(st);
    return ev;
  }

  /** Настроение музыки по обстановке: бой у колонии — ярче и злее. */
  function updateMood(st) {
    if (!SF.music || !SF.music.setMood) return;
    if (!st || st.screen !== 'mission') { SF.music.setMood('calm'); return; }
    const col = st.colony;
    let near = 0, any = 0;
    (st.units || []).forEach((u) => {
      if (u.alive === false || u.owner === 'player') return;
      any++;
      if (col && SF.hex.distance({ col: u.col, row: u.row }, col) <= 4) near++;
    });
    SF.music.setMood(near > 0 ? 'combat' : (any > 0 ? 'tense' : 'calm'));
  }

  /* ================= запуск ================= */

  function init(saved) {
    const gal = (saved && saved.galaxy) || SF.state.createGalaxy();
    if (!gal.reserve) gal.reserve = { metal: 0, bio: 0, sci: 0, techs: [] };
    game.state = { screen: 'galaxy', galaxy: gal };

    if (saved && saved.mission && saved.mission.screen === 'mission') {
      game.state.pendingMission = saved.mission;
      game.state.pendingMission.galaxy = gal;
    }

    SF.ui.init();
    SF.ui.showScreen('galaxy');
    SF.ui.renderGalaxy(game.state);
    SF.render3d.showGalaxy();
  }

  function startMission(planetId, reserve, opts) {
    const galaxy = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    const st = SF.state.createMission(planetId, reserve || galaxy.reserve, {
      faction: galaxy.faction, difficulty: galaxy.difficulty, admin: galaxy.admin,
      startDir: opts && opts.startDir,
      startTrait: opts && opts.startTrait
    });
    st.galaxy = galaxy;
    game.state = st;
    game.selected = null;
    if (SF.goals) st.goals = SF.goals.init(st);
    if (SF.campaign) SF.campaign.applyBonus(st, galaxy);

    SF.render3d.buildScene(st);
    SF.render3d.showMission(st);
    const landed = SF.state.deployRoster ? SF.state.deployRoster(st) : [];
    SF.render3d.syncUnits(st);
    SF.ui.showScreen('mission');
    SF.ui.hidePanels();
    SF.ui.syncMission(st);
    SF.ui.toast(landed.length
      ? '🚀 Орбитальный десант: ' + landed.length + ' ветеран(ов) на поверхности'
      : 'Клик по гексу — выбрать. Клик по соседнему — перелёт.', 'ok');
    if (SF.tutorial && SF.tutorial.maybeStart) SF.tutorial.maybeStart(st);
    updateMood(st);
    SF.state.save(st);
  }

  function continueMission() {
    const st = game.state && game.state.pendingMission;
    if (!st) return;
    game.state = st;
    game.selected = null;
    SF.render3d.buildScene(st);
    SF.render3d.showMission(st);
    const landed = SF.state.deployRoster ? SF.state.deployRoster(st) : [];
    SF.render3d.syncUnits(st);
    SF.ui.showScreen('mission');
    SF.ui.hidePanels();
    SF.ui.syncMission(st);
    SF.ui.toast('Миссия восстановлена', 'ok');
  }

  function backToGalaxy() {
    const cur = game.state;
    if (cur && cur.screen === 'mission' && SF.campaign) SF.campaign.record(cur);
    const g = (cur && cur.galaxy) || SF.state.createGalaxy();
    if (!g.reserve) g.reserve = { metal: 0, bio: 0, sci: 0, techs: [] };
    const next = { screen: 'galaxy', galaxy: g };
    // Миссия не теряется: её можно продолжить с экрана галактики.
    if (cur && cur.screen === 'mission') next.pendingMission = cur;
    game.state = next;
    game.selected = null;
    SF.ui.showScreen('galaxy');
    SF.ui.renderGalaxy(game.state);
    SF.render3d.showGalaxy();
    SF.state.save(game.state);
  }

  /** Наступили на аномалию — крутим рулетку. */
  function checkAnomaly(st, tile) {
    if (!tile || !tile.reward || tile.reward.used) return;
    tile.reward.used = true;
    SF.state.save(st);
    SF.ui.showRoulette(st, tile);
  }

  /** Промокод из меню. */
  function applyPromo(code) {
    const st = game.state;
    if (!st) return { ok: false, message: 'Нет партии' };
    const res = SF.state.applyPromo(st, code);
    if (res.ok) {
      audio.win();
      if (st.galaxy) st.admin = !!st.galaxy.admin;
      if (st.screen === 'mission') SF.ui.syncMission(st);
      if (st.galaxy) SF.ui.renderGalaxy(st);
    } else audio.error();
    SF.state.save(st);
    return res;
  }

  /** Выбор фракции игрока. */
  function chooseFaction(id) {
    const st = game.state;
    if (!st || !st.galaxy) return;
    st.galaxy.faction = id;
    SF.state.save(st);
    SF.ui.renderGalaxy(st);
    audio.action();
  }

  /** Уровень сложности. */
  function chooseDifficulty(id) {
    const st = game.state;
    if (!st || !st.galaxy) return;
    st.galaxy.difficulty = id;
    SF.state.save(st);
    SF.ui.renderGalaxy(st);
    audio.action();
  }

  /* ================= клик по карте ================= */

  function clickTile(tile) {
    const st = game.state;
    if (!st || st.screen !== 'mission' || st.aiBusy) return;
    if (!tile) return;

    const shipTile = tile.col === st.ship.col && tile.row === st.ship.row;
    const myUnits = SF.state.unitsAt(st, tile.col, tile.row, 'player');
    const idx = SF.state.idx(tile.col, tile.row);

    // 0. Атака: клик по цели рядом (рейдер, корабль, колония) — важнее движения.
    if (game.unit && ((SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[game.unit.type]) || []).indexOf('attack') >= 0) {
      const tg = SF.state.attackTargets(st, game.unit)
        .find((t) => t.col === tile.col && t.row === tile.row);
      if (tg) { doAttack(tg); return; }
    }

    // 0.5. Свой юнит под курсором — переключаемся на него. Раньше клик по своему
    // юниту превращался в попытку «поехать» на занятый гекс: тост «занято»,
    // юнит прыгал, а выделение оставалось на старом.
    if (myUnits.length) {
      const pick = myUnits.find((u) => u === game.unit) || myUnits.find((u) => u.moves > 0) || myUnits[0];
      selectUnit(pick);
      audio.click();
      return;
    }

    // 1. Движение выбранного юнита по подсвеченному гексу.
    if (game.unit) {
      const reach = SF.state.reachableTiles(st, game.unit);
      if (reach.has(idx)) {
        const res = SF.state.moveUnit(st, game.unit, tile);
        if (res.ok) {
          audio.move();
          SF.render3d.syncUnits(st);
          SF.fog.update(st);
          SF.ui.syncMission(st);
          selectUnit(game.unit);
          SF.state.save(st);
          checkAnomaly(st, tile);
          return;
        }
        SF.ui.toast(res.message, 'warn');
        audio.error();
      }
    }

    // 2. Перелёт корабля: выбран корабль, клик по соседнему гексу.
    if (!shipTile && game.selected && H.distance(st.ship, tile) === 1 &&
        game.selected.col === st.ship.col && game.selected.row === st.ship.row && !myUnits.length) {
      const res = SF.state.moveShip(st, tile);
      if (res.ok) {
        audio.move();
        SF.render3d.syncUnits(st);
        SF.fog.update(st);
        SF.ui.syncMission(st);
        game.unit = null;
        game.selected = tile;
        SF.render3d.setSelection(st, tile);
        SF.ui.showTilePanel(st, tile);
        SF.state.save(st);
        checkAnomaly(st, tile);
        return;
      }
      SF.ui.toast(res.message, 'warn');
      audio.error();
    }

    // 4. Обычный гекс.
    game.unit = null;
    game.selected = tile;
    SF.render3d.setSelection(st, tile);
    const op = SF.state.outpostAt(st, tile.col, tile.row);
    if (op) SF.ui.showOutpostPanel(st, op);
    else if (shipTile) SF.ui.showShipPanel(st);
    else SF.ui.showTilePanel(st, tile);
    audio.click();
  }

  /** Снять выделение: Esc — посмотреть колонию/гекс, не отменяя выбор силой клика. */
  function clearSelection() {
    const st = game.state;
    game.unit = null;
    game.selected = null;
    if (!st) return;
    SF.render3d.setSelection(st, null);
    SF.render3d.setMoveRange(st, null);
    SF.render3d.setAttackTargets(st, []);
    SF.ui.hidePanels();
  }

  /** Выбрать юнита и показать его панель + зону движения. */
  function selectUnit(unit, focus) {
    const st = game.state;
    game.unit = unit;
    game.selected = SF.state.tileAt(st, unit.col, unit.row);
    SF.render3d.setSelection(st, game.selected);
    const acts = (SF.UNIT_ACTIONS && SF.UNIT_ACTIONS[unit.type]) || [];
    const zone = acts.indexOf('improve') >= 0 ? SF.state.buildableZone(st) : null;
    SF.render3d.setMoveRange(st, unit, zone);
    SF.render3d.setAttackTargets(st, acts.indexOf('attack') >= 0 ? SF.state.attackTargets(st, unit) : []);
    SF.ui.showUnitPanel(st, unit);
    if (focus) {
      SF.render3d.focusTile(unit.col, unit.row);
    }
  }

  /** Юниты, у которых остались ходы. */
  function readyUnits() {
    const st = game.state;
    if (!st || !st.units) return [];
    return st.units
      .filter((u) => u.alive !== false && (!u.owner || u.owner === 'player') && u.moves > 0 && !u.garrison)
      .sort((a, b) => (a.id || 0) - (b.id || 0));
  }

  /** Переключиться на следующего юнита, который ещё не ходил. */
  function nextReadyUnit() {
    const list = readyUnits();
    if (!list.length) {
      SF.ui.toast('Все юниты уже действовали — жмите «Следующий ход»', 'warn');
      return;
    }
    let start = 0;
    if (game.unit) {
      const i = list.findIndex((u) => u.id === game.unit.id);
      if (i >= 0) start = i + 1;
      else start = 0;
    }
    const pick = list[start % list.length];
    audio.click();
    selectUnit(pick, true);
  }

  /** Удар штурмовика по кораблю или колонии соперника. */
  function doAttack(tg) {
    const st = game.state;
    const res = SF.state.attack(st, game.unit, tg);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.hit();
    SF.camera.shake && SF.camera.shake(0.5);
    SF.render3d.burstAt(tg.col, tg.row, 0xff6a4a, 26);
    if (SF.juice) {
      SF.juice.shake(0.55);
      SF.juice.vibrate(45);
      SF.juice.flash('#ff5a3d', 0.12);
      if (res.damage) SF.juice.floatAt(tg, '−' + res.damage, '#ff9a7a');
    }
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    // Панель связи — только после удара по колонии или кораблю.
    if (tg.kind !== 'unit') SF.ui.showDiplomacy(st);
    else SF.ui.toast(res.message === 'Атака' ? 'Рейдер отброшен' : res.message, 'ok');
    if (game.unit && game.unit.moves > 0) selectUnit(game.unit);
    else { game.unit = null; SF.render3d.clearRange(); SF.ui.hidePanels(); }
    SF.state.save(st);
    SF.state.checkEnd(st);
    if (st.screen === 'result') SF.ui.showResult(st);
  }

  /** Дипломатическое действие из панели связи. */
  function diplomacy(factionId, kind) {
    const st = game.state;
    const res = SF.state.diplomacy(st, factionId, kind);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    if (res.message) SF.ui.toast(res.message, 'ok');
    SF.ui.showDiplomacy(st);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Перелёт на другую планету через космодром. */
  function launchTo(planetId) {
    const st = game.state;
    if (!st || st.screen !== 'mission') return;
    if (planetId === st.planetId) { SF.ui.toast('Вы уже на этой планете', 'warn'); audio.error(); return; }
    const info = SF.state.spaceportInfo(st);
    if (!info.built) { SF.ui.toast('Сначала постройте космодром', 'warn'); audio.error(); return; }

    const reserve = SF.state.leavePlanet(st);
    SF.ui.closeFlight();
    audio.launch();
    startFlight(planetId, { reserve });
  }

  /** Полёт к планете: мини-игра, потом высадка. */
  function startFlight(planetId, opts) {
    const g = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    if (!g.ship) g.ship = { engine: 0, magnet: 0, cargo: 0, shield: 0 };
    game.state = { screen: 'flight', galaxy: g, flight: { planetId, opts: opts || {} } };
    game.selected = null;
    game.unit = null;
    SF.render3d.showGalaxy();
    SF.ui.showScreen('flight');
    SF.flight.open(planetId, opts || {});
    SF.state.save(game.state);
  }

  /** Высадка после перелёта: груз идёт в стартовые ресурсы. */
  /** Применить сейв (слот или импортированный файл) без перезагрузки страницы. */
  function loadFromData(data) {
    if (!data) return false;
    if (data.mission) {
      const st = data.mission;
      st.galaxy = data.galaxy;
      game.state = st;
      game.selected = null;
      if (SF.goals && !st.goals) st.goals = SF.goals.init(st);
      SF.render3d.buildScene(st);
      SF.render3d.showMission(st);
      SF.render3d.syncUnits(st);
      SF.ui.showScreen('mission');
      SF.ui.hidePanels();
      SF.ui.syncMission(st);
      if (SF.render3d.prewarm) SF.render3d.prewarm();
      SF.state.save(st);
      SF.ui.toast('💾 Сейв загружен: ' + ((st.planet && st.planet.name) || 'планета'), 'ok');
      return true;
    }
    init(data);
    return true;
  }

  function landFromFlight(planetId, cargo, opts) {
    const g = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    if (!g.ship) g.ship = { engine: 0, magnet: 0, cargo: 0, shield: 0 };
    const base = (opts && opts.reserve) || g.reserve || {};
    const reserve = {
      metal: (base.metal || 0) + (cargo.metal || 0),
      bio: (base.bio || 0) + (cargo.bio || 0),
      sci: (base.sci || 0) + (cargo.sci || 0),
      techs: (base.techs || []).slice()
    };
    g.crystals = (g.crystals || 0) + (cargo.crystals || 0);
    g.reserve = { metal: 0, bio: 0, sci: 0, techs: [] };
    const run = () => {
      game.state = { screen: 'galaxy', galaxy: g };
      startMission(planetId, reserve, opts);
      // Шейдеры компилируем сразу: иначе первый кадр новой планеты замирает на 0.3–0.6 с.
      if (SF.render3d.prewarm) SF.render3d.prewarm();
      SF.ui.toast('🛬 Высадка: +⛓' + cargo.metal + ' +🌿' + cargo.bio + ' +🔬' + cargo.sci, 'ok');
    };
    if (SF.ui && SF.ui.busy) SF.ui.busy('Высадка на планету…', run);
    else run();
  }

  /** Вернуться к игре после «все соперники повержены». */
  function continueEndless() {
    const st = game.state;
    if (!st) return;
    st.result = null;
    st.victoryShown = true;
    st.screen = 'mission';
    SF.ui.hideResult();
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /* ================= действия ================= */

  function doAction(key) {
    const st = game.state;
    const tile = game.selected;
    if (!st || !tile) return;
    const res = SF.state.startAction(st, tile, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render3d.burstAt(tile.col, tile.row, 0x8fe8ff, 16);
    SF.render3d.setSelection(st, tile);
    SF.ui.showTilePanel(st, tile);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  function buildColony() {
    const st = game.state;
    const tile = game.selected;
    if (!st || !tile) return;
    const res = SF.state.buildColony(st, tile);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.win();
    SF.render3d.burstAt(tile.col, tile.row, 0x7fffa0, 30);
    SF.render3d.syncUnits(st);
    SF.fog.update(st);
    SF.ui.showTilePanel(st, tile);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Выбор специализации колонии. */
  function chooseSpec(key) {
    const st = game.state;
    if (!st) return;
    const r = SF.state.setColonySpec(st, key);
    if (!r.ok) { SF.ui.toast(r.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.toast(r.message, 'ok');
    if (game.selected) SF.ui.showTilePanel(st, game.selected);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  function buildBuilding(key) {
    const st = game.state;
    if (!st) return;
    const res = SF.state.buildBuilding(st, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    if (key === 'spaceport') {
      SF.ui.toast('🚀 Космодром готов! Летите к другой планете', 'ok');
      audio.launch();
    }
    if (game.selected) SF.ui.showTilePanel(st, game.selected);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Нанять рабочего или колониста в колонии. */
  function hireUnit(type) {
    const st = game.state;
    const res = SF.state.spawnUnit(st, type);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render3d.syncUnits(st);
    SF.render3d.burstAt(res.unit.col, res.unit.row, 0x9ff0ff, 16);
    if (game.selected) SF.ui.showTilePanel(st, game.selected);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Рабочий строит улучшение на своём гексе. */
  function buildImprove(key) {
    const st = game.state;
    if (!game.unit) return;
    const res = SF.state.buildImprovement(st, game.unit, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render3d.syncImprovements(st);
    SF.render3d.burstAt(game.unit.col, game.unit.row, 0xffc35a, 18);
    selectUnit(game.unit);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Колонист основывает новое поселение. */
  /** Улучшение уже построенной фермы/шахты/генератора. */
  function upgradeImprove() {
    const st = game.state;
    if (!st || !game.unit) return;
    const res = SF.state.upgradeImprovement(st, game.unit);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.toast(res.message, 'ok');
    SF.render3d.syncImprovements(st);
    SF.render3d.burstAt(game.unit.col, game.unit.row, 0xffc35a, 16);
    selectUnit(game.unit);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Ролевое действие юнита (турель, ремонт, добыча, разведка, лечение...). */
  function useAbility(key) {
    const st = game.state;
    const u = game.unit;
    if (!st || !u) return;
    const res = SF.state.doAbility(st, u, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.toast(res.message, 'ok');
    SF.render3d.burstAt(u.col, u.row, 0x8fe8ff, 14);
    if (key === 'green' && SF.render3d.refreshTile) {
      const t = SF.state.tileAt(st, u.col, u.row);
      if (t) SF.render3d.refreshTile(st, t);
    }
    if (key === 'turret' && SF.render3d.syncTurrets) SF.render3d.syncTurrets(st);
    if (key === 'contract') {
      audio.pickup();
      if (SF.juice) SF.juice.flash('#8fe8ff', 0.12);
      game.unit = null;
      SF.render3d.clearRange();
      SF.ui.hidePanels();
      SF.render3d.syncUnits(st);
      SF.ui.syncMission(st);
      SF.state.save(st);
      return;
    }
    if (key === 'retire') {
      audio.pickup();
      if (SF.juice) SF.juice.flash('#ffd479', 0.12);
      game.unit = null;
      SF.render3d.clearRange();
      SF.ui.hidePanels();
      SF.render3d.syncUnits(st);
      SF.ui.syncMission(st);
      SF.state.save(st);
      return;
    }
    SF.fog.update(st);
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    if (key === 'garrison') { SF.ui.showUnitPanel(st, u); SF.state.save(st); return; }
    if (u.alive !== false && u.moves > 0) selectUnit(u);
    else { game.unit = null; SF.render3d.clearRange(); SF.ui.hidePanels(); }
    SF.state.save(st);
  }

  /** Переобучить выбранного бойца в специалиста (рабочий, инженер, разведчик, медик). */
  function retrain(type) {
    const st = game.state;
    const u = game.unit;
    if (!st || !u) return;
    const res = SF.state.retrainUnit(st, u, type);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.upgrade();
    SF.ui.toast(res.message, 'ok');
    SF.render3d.burstAt(u.col, u.row, 0xffd479, 22);
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    SF.ui.showUnitPanel(st, u);
    SF.state.save(st);
  }

  /** Поднять выбранного юнита на орбиту (нужен космодром). */
  function toOrbit() {
    const st = game.state;
    const u = game.unit;
    if (!st || !u) return;
    const res = SF.state.sendToOrbit(st, u);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.pickup();
    SF.ui.toast(res.message, 'ok');
    game.unit = null;
    SF.render3d.clearRange();
    SF.ui.hidePanels();
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Свернуть армию: демобилизовать всех боевых, кроме гарнизона. */
  function retireAll() {
    const st = game.state;
    if (!st) return null;
    const from = (SF.RETRAIN && SF.RETRAIN.from) || [];
    const list = (st.units || []).filter((u) => u.alive !== false
      && (!u.owner || u.owner === 'player') && from.indexOf(u.type) >= 0 && !u.garrison);
    const gain = { metal: 0, bio: 0, sci: 0 };
    list.forEach((u) => {
      const v = SF.state.retireValue(st, u);
      ['metal', 'bio', 'sci'].forEach((r) => { gain[r] += v[r] || 0; });
      SF.state.retireUnit(st, u);
    });
    if (!list.length) return { count: 0, gain };
    game.unit = null;
    SF.render3d.clearRange();
    SF.ui.hidePanels();
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    SF.state.save(st);
    return { count: list.length, gain };
  }

  function foundOutpost() {
    const st = game.state;
    if (!game.unit) return;
    const u = game.unit;
    const res = SF.state.foundOutpost(st, u);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.win();
    SF.render3d.burstAt(u.col, u.row, 0x2fd0a0, 30);
    game.unit = null;
    SF.render3d.syncUnits(st);
    SF.render3d.syncOutposts && SF.render3d.syncOutposts(st);
    SF.ui.syncMission(st);
    const op = SF.state.outpostAt(st, u.col, u.row);
    if (op) {
      game.selected = SF.state.tileAt(st, u.col, u.row);
      SF.render3d.setSelection(st, game.selected);
      SF.ui.showOutpostPanel(st, op);
    } else {
      SF.render3d.setSelection(st, null);
      SF.ui.hidePanels();
    }
    SF.state.save(st);
  }

  /** Нанять юнита у конкретного поселения. */
  function hireUnitAt(outpost, type) {
    const st = game.state;
    if (!outpost) return;
    const res = SF.state.spawnUnit(st, type, outpost);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render3d.syncUnits(st);
    SF.render3d.burstAt(res.unit.col, res.unit.row, 0x9ff0ff, 16);
    SF.ui.showOutpostPanel(st, outpost);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /** Специализация поселения: рудник / ферма / лаборатория. */
  function setOutpostFocus(outpost, focus) {
    const st = game.state;
    if (!outpost) return;
    const res = SF.state.setOutpostFocus(st, outpost, focus);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.showOutpostPanel(st, outpost);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  function researchTech(id) {
    const st = game.state;
    const res = SF.state.researchTech(st, id);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.openTech(st);
    SF.ui.syncMission(st);
    SF.state.save(st);
  }

  /* ================= ход ================= */

  function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }

  let followAI = true;

  /** Временно показать окрестности действия ИИ. */
  function peekAround(st, col, row, radius) {
    const list = [];
    for (let r = -radius; r <= radius; r++) {
      for (let c = -radius; c <= radius; c++) {
        const p = { col: col + c, row: row + r };
        if (H.distance(p, { col, row }) > radius) continue;
        const t = SF.state.tileAt(st, p.col, p.row);
        if (!t) continue;
        list.push(SF.state.idx(p.col, p.row));
      }
    }
    st.peek = list;
    SF.render3d.setFogTargets(st);
    SF.render3d.syncUnits(st);
  }

  function clearPeek(st) {
    st.peek = [];
    SF.render3d.setFogTargets(st);
    SF.render3d.syncUnits(st);
  }

  function setFollowAI(v) { followAI = !!v; }

  async function endTurn() {
    const st = game.state;
    if (!st || st.screen !== 'mission' || st.aiBusy) return;

    audio.turn();
    const before = { metal: st.res.metal, bio: st.res.bio, sci: st.res.sci, water: st.water || 0 };
    st.aiBusy = true;
    SF.ui.setTurnBusy(true);

    // 1. Ход игрока: работы, производство, события.
    const res = SF.state.endTurn(st);
    if (SF.juice) SF.juice.income(st, before);
    if (SF.goals) SF.goals.check(st);
    maybeWorldEvent(st);
    SF.render3d.refreshAll(st);
    SF.fog.update(st);
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    updateMood(st);
    if (game.selected) SF.render3d.setSelection(st, game.selected);

    if (res) { finishMission(); return; }

    // 2. Фаза ИИ — по одному действию с анимацией.
    SF.ui.setAIBanner(true, 'Соперники действуют…');
    await delay(CONFIG.AI_ACTION_DELAY);

    for (let i = 0; i < st.factions.length; i++) {
      const f = st.factions[i];
      if (f.defeated) continue;
      const plan = (SF.ai.planActions ? SF.ai.planActions(st, f) : [SF.ai.planTurn(st, f)]).filter(Boolean);

      for (let a = 0; a < plan.length; a++) {
        const act = plan[a];
        if (!act) continue;
        const focusTile = act.to ? act.to
          : (act.unit ? { col: act.unit.col, row: act.unit.row } : null)
            || (act.col !== undefined ? { col: act.col, row: act.row } : (f.colony || f.ship));

        if (followAI && focusTile) {
          SF.render3d.focusTile(focusTile.col, focusTile.row);
          peekAround(st, focusTile.col, focusTile.row, 3);
          SF.ui.setAIBanner(true, f.name);
          await delay(CONFIG.AI_FOCUS_DELAY);
        }

        const r = SF.ai.apply(st, f, act);
        if (r.ok && r.text) {
          SF.state.log(st, r.text);
          SF.ui.syncMission(st);
          if (followAI) SF.ui.setAIBanner(true, f.name + ' · ' + r.text.replace(f.short + ': ', ''));
        }
        if (r.tile) SF.render3d.burstAt(r.tile.col, r.tile.row, f.color, 20);
        if (r.colony) {
          SF.render3d.burstAt(r.colony.col, r.colony.row, f.color, 34);
          SF.render3d.syncUnits(st);
        }
        if (r.strike) {
          SF.camera.shake && SF.camera.shake(0.6);
          const c = st.colony || { col: st.ship.col, row: st.ship.row };
          SF.render3d.burstAt(c.col, c.row, 0xff4a3d, 30);
          audio.hit();
        }
        if (r.unit || r.move) SF.render3d.syncUnits(st);
        if (act && act.type === 'outpost') SF.render3d.syncUnits(st);
        if (act && act.type === 'improve') SF.render3d.syncImprovements(st);

        await delay(CONFIG.AI_ACTION_DELAY);
        clearPeek(st);
        await delay(90);
      }
      await delay(120);
    }

    // 3. Экономика ИИ.
    st.factions.forEach((f) => SF.ai.economyTick(st, f));
    clearPeek(st);

    // 3b. Тревога: кто из чужих подошёл к колонии или кораблю.
    (st.units || []).forEach((u) => { u.threat = false; });
    const home = st.colony || st.ship;
    const threats = (st.units || [])
      .filter((u) => u.alive !== false && u.owner && u.owner !== 'player')
      .map((u) => ({ unit: u, dist: H.distance(u, home) }))
      .filter((x) => x.dist <= 4)
      .sort((a, b) => a.dist - b.dist);
    threats.forEach((t) => { t.unit.threat = true; });
    if (SF.ui.raidAlert) SF.ui.raidAlert(st, threats);
    if (threats.length) audio.alarm();
    if (followAI) {
      SF.render3d.focusTile(st.ship.col, st.ship.row);
    }
    st.aiBusy = false;
    SF.ui.setAIBanner(false);
    SF.ui.setTurnBusy(false);

    // 4. Проверка конца и сохранение.
    const res2 = SF.state.checkEnd(st);
    SF.fog.update(st);
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    SF.state.save(st);

    if (res2) finishMission();
  }

  function finishMission() {
    const st = game.state;
    if (!st || !st.result) return;
    const g = st.galaxy || SF.state.createGalaxy();
    const slot = g.planets[st.planetId];
    if (slot) {
      slot.visited = true;
      if (st.result.win) {
        slot.colonized = true;
        slot.bestPop = Math.max(slot.bestPop, st.colony ? st.colony.pop : 0);
        const res = g.reserve || (g.reserve = { metal: 0, bio: 0, sci: 0, techs: [] });
        res.metal = Math.min(300, (res.metal || 0) + 50);
        res.bio = Math.min(200, (res.bio || 0) + 25);
        res.sci = Math.min(80, (res.sci || 0) + Math.round(st.res.sci * 0.5));
        (st.techs || []).forEach((t) => { if (res.techs.indexOf(t) < 0) res.techs.push(t); });
      }
      const rival = st.factions.find((f) => f.pop >= CONFIG.COLONY_POP_GOAL);
      if (rival) slot.rival = rival.short;
    }
    st.aiBusy = false;
    SF.ui.setTurnBusy(false);
    SF.ui.setAIBanner(false);
    SF.ui.renderResult(st);
    SF.ui.showScreen('result');
    if (st.result.win) audio.win(); else audio.lose();
    SF.state.save(st);
  }

  function restartMission() {
    const id = game.state.planetId;
    if (id) startMission(id);
  }

  /* ================= экспорт ================= */

  SF.game = {
    init, loadFromData, startMission, continueMission, backToGalaxy, finishMission, restartMission,
    clickTile, doAction, buildColony, buildBuilding, researchTech, endTurn,
    selectUnit, clearSelection, nextReadyUnit, readyUnits, hireUnit, hireUnitAt, setOutpostFocus, buildImprove, upgradeImprove, foundOutpost, useAbility, retrain, toOrbit, retireAll, setFollowAI, doAttack, diplomacy, continueEndless, launchTo, chooseSpec,
    checkAnomaly, applyPromo, chooseFaction, chooseDifficulty,
    startFlight, landFromFlight,
    get followAI() { return followAI; },
    audio,
    get state() { return game.state; },
    set state(v) { game.state = v; },   // нужно тестам и отладке
    get selected() { return game.selected; },
    get unit() { return game.unit; }
  };
})(window);
