/* ============================================================
   Stellar Frontier: Exodus — туман войны
   Три состояния: 0 неисследовано · 1 исследовано · 2 видимо.
   Логика в state.js, здесь — связка с рендером и статистика.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  /**
   * Пересчитать видимость и запустить анимацию растворения.
   * @returns {number[]} индексы впервые открытых гексов
   */
  function update(state) {
    const opened = SF.state.updateFog(state);
    SF.render3d.setFogTargets(state);
    return opened;
  }

  function isVisible(state, col, row) {
    return state.fog[SF.state.idx(col, row)] === 2;
  }

  function isExplored(state, col, row) {
    return state.fog[SF.state.idx(col, row)] >= 1;
  }

  /** Доля разведанной карты, 0..1. */
  function exploredRatio(state) {
    let n = 0;
    for (let i = 0; i < state.fog.length; i++) if (state.fog[i] > 0) n++;
    return n / state.fog.length;
  }

  /** Полностью ли скрыт гекс (юниты врага не видны). */
  function isHidden(state, col, row) {
    return state.fog[SF.state.idx(col, row)] !== 2;
  }

  SF.fog = { update, isVisible, isExplored, isHidden, exploredRatio };
})(window);
