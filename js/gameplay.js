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
    if (!audioCtx) {
      const Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function blip(freq, dur, type, gain) {
    const ctx = ac();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || 'triangle';
    o.frequency.value = freq;
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain || 0.05, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur + 0.02);
  }

  const audio = {
    click() { blip(660, 0.07, 'triangle', 0.035); },
    action() { blip(520, 0.09, 'square', 0.03); setTimeout(() => blip(780, 0.12, 'square', 0.025), 60); },
    move() { blip(300, 0.14, 'sine', 0.04); },
    turn() { blip(220, 0.1, 'sine', 0.035); setTimeout(() => blip(330, 0.14, 'sine', 0.03), 90); },
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.3, 'triangle', 0.05), i * 130)); },
    lose() { [330, 262, 196, 147].forEach((f, i) => setTimeout(() => blip(f, 0.34, 'sawtooth', 0.04), i * 150)); },
    error() { blip(160, 0.12, 'square', 0.03); }
  };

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

  function startMission(planetId) {
    const galaxy = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    const st = SF.state.createMission(planetId, galaxy.reserve);
    st.galaxy = galaxy;
    game.state = st;
    game.selected = null;

    SF.render3d.buildScene(st);
    SF.render3d.showMission(st);
    SF.render3d.syncUnits(st);
    SF.ui.showScreen('mission');
    SF.ui.hidePanels();
    SF.ui.syncMission(st);
    SF.ui.toast('Клик по гексу — выбрать. Клик по соседнему — перелёт.', 'ok');
    SF.state.save(st);
  }

  function continueMission() {
    const st = game.state && game.state.pendingMission;
    if (!st) return;
    game.state = st;
    game.selected = null;
    SF.render3d.buildScene(st);
    SF.render3d.showMission(st);
    SF.render3d.syncUnits(st);
    SF.ui.showScreen('mission');
    SF.ui.hidePanels();
    SF.ui.syncMission(st);
    SF.ui.toast('Миссия восстановлена', 'ok');
  }

  function backToGalaxy() {
    const g = (game.state && game.state.galaxy) || SF.state.createGalaxy();
    if (!g.reserve) g.reserve = { metal: 0, bio: 0, sci: 0, techs: [] };
    game.state = { screen: 'galaxy', galaxy: g };
    game.selected = null;
    SF.ui.showScreen('galaxy');
    SF.ui.renderGalaxy(game.state);
    SF.render3d.showGalaxy();
    SF.state.save(game.state);
  }

  /* ================= клик по карте ================= */

  function clickTile(tile) {
    const st = game.state;
    if (!st || st.screen !== 'mission' || st.aiBusy) return;
    if (!tile) return;

    // Перелёт: выбран корабль, а кликнули по соседнему гексу.
    const isShipTile = tile.col === st.ship.col && tile.row === st.ship.row;
    if (!isShipTile && game.selected && H.distance(st.ship, tile) === 1 &&
        game.selected.col === st.ship.col && game.selected.row === st.ship.row) {
      const res = SF.state.moveShip(st, tile);
      if (res.ok) {
        audio.move();
        SF.render3d.syncUnits(st);
        SF.fog.update(st);
        SF.ui.syncMission(st);
        game.selected = tile;
        SF.render3d.setSelection(st, tile);
        SF.ui.showTilePanel(st, tile);
        SF.state.save(st);
        return;
      }
      SF.ui.toast(res.message, 'warn');
      audio.error();
    }

    game.selected = tile;
    SF.render3d.setSelection(st, tile);
    if (isShipTile) {
      SF.ui.showShipPanel(st);
    } else {
      SF.ui.showTilePanel(st, tile);
    }
    audio.click();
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

  function buildBuilding(key) {
    const st = game.state;
    if (!st) return;
    const res = SF.state.buildBuilding(st, key);
    if (!res.ok) { SF.ui.toast(res.message, 'warn'); audio.error(); return; }
    audio.action();
    if (game.selected) SF.ui.showTilePanel(st, game.selected);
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

  async function endTurn() {
    const st = game.state;
    if (!st || st.screen !== 'mission' || st.aiBusy) return;

    audio.turn();
    st.aiBusy = true;
    SF.ui.setTurnBusy(true);

    // 1. Ход игрока: работы, производство, события.
    const res = SF.state.endTurn(st);
    SF.render3d.refreshAll(st);
    SF.fog.update(st);
    SF.render3d.syncUnits(st);
    SF.ui.syncMission(st);
    if (game.selected) SF.render3d.setSelection(st, game.selected);

    if (res) { finishMission(); return; }

    // 2. Фаза ИИ — по одному действию с анимацией.
    SF.ui.setAIBanner(true, 'Соперники действуют…');
    await delay(CONFIG.AI_ACTION_DELAY);

    for (let i = 0; i < st.factions.length; i++) {
      const f = st.factions[i];
      const act = SF.ai.planTurn(st, f);
      const r = SF.ai.apply(st, f, act);
      if (r.ok && r.text) {
        SF.state.log(st, r.text);
        SF.ui.syncMission(st);
      }
      if (r.tile) SF.render3d.burstAt(r.tile.col, r.tile.row, f.color, 18);
      if (r.colony) {
        SF.render3d.burstAt(r.colony.col, r.colony.row, f.color, 34);
        SF.render3d.syncUnits(st);
      }
      if (act && act.type === 'move') SF.render3d.syncUnits(st);
      await delay(CONFIG.AI_ACTION_DELAY);
    }

    // 3. Экономика ИИ.
    st.factions.forEach((f) => SF.ai.economyTick(st, f));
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
    init, startMission, continueMission, backToGalaxy, finishMission, restartMission,
    clickTile, doAction, buildColony, buildBuilding, researchTech, endTurn,
    audio,
    get state() { return game.state; },
    get selected() { return game.selected; }
  };
})(window);
