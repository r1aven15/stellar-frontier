/* ============================================================
   Stellar Frontier: Exodus — изометрическая математика
   Квадратная сетка проецируется камерой под изометрическим
   углом (2:1), поэтому клетки выглядят ромбами.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG } = SF;

  /**
   * Центр клетки в мировых координатах.
   * @param {number} gx
   * @param {number} gy
   * @returns {{x: number, z: number}}
   */
  function world(gx, gy) {
    const half = (CONFIG.GRID - 1) / 2;
    return { x: (gx - half) * CONFIG.TILE, z: (gy - half) * CONFIG.TILE };
  }

  /** Обратное преобразование (для отладки и подсветки). */
  function grid(x, z) {
    const half = (CONFIG.GRID - 1) / 2;
    return { gx: Math.round(x / CONFIG.TILE + half), gy: Math.round(z / CONFIG.TILE + half) };
  }

  /** 8 соседей клетки, существующих на карте. */
  function neighbors(gx, gy) {
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= CONFIG.GRID || ny >= CONFIG.GRID) continue;
        out.push({ gx: nx, gy: ny });
      }
    }
    return out;
  }

  SF.iso = { world, grid, neighbors };
})(window);
