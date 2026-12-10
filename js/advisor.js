/* ============================================================
   Stellar Frontier: Exodus — советник
   Одна строка «что сделать дальше». Не приказ, а подсказка:
   правило срабатывает только если действие реально полезно сейчас.
   Отключается в настройках (settings.advisor = false).
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const ICON = { colony: '🏠', water: '💧', build: '🔧', scout: '🔭', move: '🛰', turn: '⏭', era: '🕰', retire: '💰' };

  /** Боевые юниты игрока — те, кого можно демобилизовать или переобучить. */
  function soldiers(state) {
    const from = (SF.RETRAIN && SF.RETRAIN.from) || [];
    return (state.units || []).filter((u) => u.alive !== false && from.indexOf(u.type) >= 0);
  }

  function has(state, type) {
    return (state.units || []).some((u) => u.type === type && u.alive !== false);
  }

  function buildings(state) {
    return (state.colony && state.colony.buildings) || {};
  }

  function unseenDeposits(state) {
    return (state.tiles || []).filter((t) => t.dep && !t.seen).length;
  }

  /** Что мешает колонизации — та же логика, что в обучении. */
  function blockerText(state) {
    const c = SF.state.canColonize(state);
    const p = state.planet;
    if (!c.atmoOk) return 'Атмосфера ' + p.atmo.toFixed(1).replace('.', ',') + ' из 3 — озелените гекс';
    if (!c.tempOk) return 'Температура ' + Math.round(p.temp) + 'K — ' +
      (p.temp > SF.CONFIG.TARGET_TEMP ? 'охладите' : 'нагрейте') + ' планету';
    return 'Радиация ' + Math.round(p.rad) + ' — очистите токсичный гекс';
  }

  /** Следующее полезное действие. Возвращает {icon, text, kind} или null. */
  function next(state) {
    if (!state || state.screen !== 'mission') return null;
    const b = buildings(state);
    const need = SF.state.waterNeed(state);
    const cap = SF.state.waterCap(state);
    const water = state.water || 0;

    // Победа: армия больше не нужна — её можно обменять на развитие.
    const army = soldiers(state);
    if (army.length && SF.state.planetCleared && SF.state.planetCleared(state)) {
      return { icon: ICON.retire, text: 'Соперники повержены: демобилизуйте ' + army.length +
        ' боевых или переобучите их в специалистов', kind: 'retire' };
    }

    if (!state.colony) {
      const c = SF.state.canColonize(state);
      if (c.ok) return { icon: ICON.colony, text: 'Планета готова — оснуйте колонию', kind: 'colony' };
      return { icon: ICON.build, text: blockerText(state), kind: 'terraform' };
    }

    if (!b.pump && need > 0 && water < need * 3) {
      return { icon: ICON.water, text: 'Постройте водокачку: воды хватит на ' +
        Math.max(0, Math.floor(water / Math.max(1, need))) + ' ход(а)', kind: 'pump' };
    }
    if (need > 0 && water < need) {
      return { icon: ICON.water, text: 'Воды не хватает — засуха. Растопите лёд или постройте водокачку', kind: 'water' };
    }
    if (!has(state, 'worker') && (state.res.metal || 0) >= 18) {
      return { icon: ICON.build, text: 'Наймите рабочего — он строит фермы, шахты и генераторы', kind: 'worker' };
    }
    if ((b.farm || 0) < 2 && state.colony.pop >= 1 && (state.res.metal || 0) >= 16) {
      return { icon: ICON.build, text: 'Постройте ферму: еда кормит население и открывает эпохи', kind: 'farm' };
    }
    if (!has(state, 'scout') && (state.res.metal || 0) >= 16) {
      return { icon: ICON.scout, text: 'Наймите разведчика — он вскроет залежи и принесёт науку', kind: 'scout' };
    }
    if (unseenDeposits(state) > 0 && has(state, 'scout')) {
      return { icon: ICON.scout, text: 'Разведайте залежи: ' + unseenDeposits(state) + ' ещё не изучено', kind: 'scout' };
    }
    const lvl = SF.state.levelInfo ? SF.state.levelInfo(state) : null;
    if (lvl && lvl.next) {
      const left = Math.max(0, lvl.next.score - lvl.score);
      if (left > 0 && left <= 8) {
        return { icon: ICON.era, text: 'Ещё ' + left + ' очка развития до «' + lvl.next.name + '»', kind: 'era' };
      }
    }
    if ((state.ship.energy || 0) >= 40) {
      return { icon: ICON.move, text: 'Энергии хватает на перелёт — осмотрите соседние гексы', kind: 'move' };
    }
    return { icon: ICON.turn, text: 'Всё в порядке: вода ' + water + '/' + cap + ' 💧 — завершайте ход', kind: 'turn' };
  }

  /** Клик по подсказке: открыть нужную панель или завершить ход. */
  function act(state, sug) {
    if (!sug) return;
    if (sug.kind === 'turn' && SF.game && SF.game.endTurn) { SF.game.endTurn(); return; }
    if (sug.kind === 'retire') {
      const u = soldiers(state)[0];
      if (u && SF.game.selectUnit) SF.game.selectUnit(u);
      return;
    }
    if (sug.kind === 'colony' || sug.kind === 'pump' || sug.kind === 'terraform' ||
        sug.kind === 'worker' || sug.kind === 'farm' || sug.kind === 'scout') {
      const t = state.colony || SF.state.tileAt(state, state.ship.col, state.ship.row);
      if (SF.ui && SF.ui.showTilePanel) SF.ui.showTilePanel(state, t);
    }
  }

  SF.advisor = { next, act };
})(window);
