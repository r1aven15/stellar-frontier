/* ============================================================
   Stellar Frontier: Exodus — контроллер игры
   Связывает состояние, рендер и интерфейс. Здесь же процедурный звук.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES, ACTIONS, PLANETS, BUILDINGS } = SF;

  /* ---------- звук ---------- */

  const audio = (function () {
    let ctx = null;
    function ensure() {
      if (!ctx) {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(freq, dur, type, gain, slideTo) {
      const c = ensure();
      if (!c) return;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, c.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.exponentialRampToValueAtTime(gain || 0.08, c.currentTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
      o.connect(g); g.connect(c.destination);
      o.start(); o.stop(c.currentTime + dur + 0.02);
    }
    return {
      click: () => tone(640, 0.06, 'square', 0.05, 420),
      move: () => tone(320, 0.12, 'triangle', 0.07, 520),
      action: () => { tone(520, 0.09, 'triangle', 0.07); setTimeout(() => tone(780, 0.12, 'triangle', 0.06), 70); },
      turn: () => { tone(440, 0.09, 'sine', 0.06); setTimeout(() => tone(660, 0.12, 'sine', 0.05), 90); },
      error: () => tone(180, 0.16, 'sawtooth', 0.05, 110),
      win: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.07), i * 110)); },
      lose: () => { [392, 330, 262].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'sawtooth', 0.05), i * 140)); }
    };
  })();

  /* ---------- состояние контроллера ---------- */

  const game = {
    state: null,
    selected: null,
    shipSelected: false
  };

  /** Возвращает определение планеты по id. */
  function planetDef(id) {
    return PLANETS.find((p) => p.id === id);
  }

  /* ---------- навигация ---------- */

  function startGalaxy() {
    const saved = SF.state.load();
    game.state = {
      screen: 'galaxy',
      galaxy: (saved && saved.galaxy) || SF.state.createGalaxy()
    };
    if (!game.state.galaxy.reserve) game.state.galaxy.reserve = { metal: 0, bio: 0, sci: 0, techs: [] };
    game.selected = null;
    game.shipSelected = false;
    SF.render.showGalaxy();
    SF.ui.showScreen('galaxy');
    SF.ui.renderGalaxy(game.state);
  }

  function startMission(planetId) {
    const galaxy = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    game.state = SF.state.createMission(planetId, galaxy.reserve);
    game.state.galaxy = galaxy;
    game.selected = null;
    game.shipSelected = false;
    SF.render.buildPlanet(game.state);
    SF.render.showPlanet(game.state);
    SF.ui.showScreen('mission');
    SF.ui.syncMission(game.state);
    SF.state.save(game.state);
    SF.ui.toast('Клик по клетке — терраформирование · по кораблю — перелёт', 'ok');
  }

  function continueMission(missionState) {
    game.state = missionState;
    game.state.screen = 'mission';
    SF.render.buildPlanet(game.state);
    SF.render.showPlanet(game.state);
    SF.ui.showScreen('mission');
    SF.ui.syncMission(game.state);
  }

  /* ---------- клик по клетке ---------- */

  function clickTile(pos) {
    const st = game.state;
    if (!st || st.screen !== 'mission') return;
    const tile = st.grid[pos.gy][pos.gx];
    if (!tile) return;

    // Клик по кораблю — панель корабля.
    if (tile.gx === st.ship.gx && tile.gy === st.ship.gy) {
      game.shipSelected = true;
      game.selected = tile;
      SF.render.setSelection(tile, st);
      SF.ui.showShipPanel(st);
      audio.click();
      return;
    }

    // Перемещение, если корабль уже выбран.
    if (game.shipSelected) {
      const res = SF.state.moveShip(st, tile.gx, tile.gy);
      if (res.ok) {
        SF.render.moveShipTo(st, true);
        game.shipSelected = false;
        game.selected = null;
        SF.render.setSelection(null, st);
        SF.ui.hidePanels();
        SF.ui.syncMission(st);
        SF.state.save(st);
        audio.move();
        return;
      }
      if (SF.state.dist(st.ship, tile) <= 1) {
        SF.ui.toast(res.message, 'warn');
        audio.error();
        return;
      }
    }

    // Обычный выбор клетки.
    game.shipSelected = false;
    game.selected = tile;
    SF.render.setSelection(tile, st);
    SF.ui.showTilePanel(st, tile);
    audio.click();
  }

  /* ---------- действия ---------- */

  function doAction(key) {
    const st = game.state;
    const tile = game.selected;
    if (!st || !tile) return;
    const res = SF.state.startAction(st, tile, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render.burstAt(tile.gx, tile.gy, 0x59e0ff, 10);
    SF.ui.syncMission(st);
    SF.ui.showTilePanel(st, tile);
    SF.state.save(st);
  }

  function buildColony() {
    const st = game.state;
    const tile = game.selected;
    if (!st || !tile) return;
    const res = SF.state.buildColony(st, tile);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    SF.render.buildColonyMesh(st);
    SF.render.burstAt(tile.gx, tile.gy, 0x7fffa0, 34);
    SF.render.shakeCamera(0.6);
    audio.win();
    SF.ui.toast('🏙 Колония основана!', 'ok');
    SF.ui.syncMission(st);
    SF.ui.showTilePanel(st, tile);
    SF.state.save(st);
  }

  function buildBuilding(key) {
    const st = game.state;
    const res = SF.state.buildBuilding(st, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.syncMission(st);
    SF.ui.showColonyPanel(st);
    SF.state.save(st);
  }

  function researchTech(id) {
    const st = game.state;
    const res = SF.state.researchTech(st, id);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.ui.syncMission(st);
    SF.ui.openTech(st);
    SF.state.save(st);
  }

  function strikeNest(tile) {
    const st = game.state;
    const res = SF.state.strikeNest(st, tile);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    SF.render.shakeCamera(1.1);
    SF.render.burstAt(tile.gx, tile.gy, 0xff6a6a, 40);
    SF.render.buildNests(st);
    SF.ui.syncMission(st);
    SF.ui.hidePanels();
    SF.render.setSelection(null, st);
    SF.state.save(st);
  }

  /* ---------- ход ---------- */

  function endTurn() {
    const st = game.state;
    if (!st || st.screen !== 'mission') return;

    const before = st.grid.map((row) => row.map((t) => t.type));
    SF.state.endTurn(st);

    st.grid.forEach((row) => row.forEach((t) => {
      if (t.flash) {
        SF.render.refreshTile(st, t);
        SF.render.burstAt(t.gx, t.gy, 0x9dff7a, 26);
        t.flash = 0;
      } else if (before[t.gy][t.gx] !== t.type) {
        SF.render.refreshTile(st, t);
      }
    }));

    SF.render.rebuildProps(st);
    audio.turn();
    SF.ui.syncMission(st);

    if (st.screen === 'result') {
      finishMission();
    } else {
      if (game.selected) SF.render.setSelection(game.selected, st);
      SF.state.save(st);
    }
  }

  /* ---------- финал миссии ---------- */

  function finishMission() {
    const st = game.state;
    const g = st.galaxy || (st.galaxy = SF.state.createGalaxy());
    const slot = g.planets[st.planetId] || (g.planets[st.planetId] = { colonized: false, bestPop: 0, visited: false });
    slot.visited = true;
    const res = g.reserve || (g.reserve = { metal: 0, bio: 0, sci: 0, techs: [] });
    if (st.result && st.result.win) {
      slot.colonized = true;
      slot.bestPop = Math.max(slot.bestPop, st.colony ? st.colony.pop : 0);
      res.metal = Math.min(300, (res.metal || 0) + 50);
      res.bio = Math.min(200, (res.bio || 0) + 25);
      res.sci = Math.min(80, (res.sci || 0) + Math.round(st.res.sci * 0.5));
      (st.techs || []).forEach((t) => { if (res.techs.indexOf(t) < 0) res.techs.push(t); });
      audio.win();
    } else {
      audio.lose();
    }
    SF.ui.showScreen('result');
    SF.ui.renderResult(st);
    SF.state.save(st);
  }

  /** Возврат на карту галактики после результата. */
  function backToGalaxy() {
    const st = game.state;
    const galaxy = st.galaxy || SF.state.createGalaxy();
    const saved = SF.state.load();
    game.state = { screen: 'galaxy', galaxy: (saved && saved.galaxy) || galaxy };
    SF.ui.showScreen('galaxy');
    SF.render.showGalaxy();
    SF.ui.renderGalaxy(game.state);
    SF.state.save(game.state);
  }

  SF.game = {
    get state() { return game.state; },
    get selected() { return game.selected; },
    get shipSelected() { return game.shipSelected; },
    startGalaxy, startMission, continueMission, clickTile,
    doAction, buildColony, buildBuilding, endTurn, researchTech, strikeNest,
    finishMission, backToGalaxy, planetDef,
    audio
  };
})(window);
