/* ============================================================
   Stellar Frontier: Exodus — математика гексагональной сетки
   Pointy-top гексы, odd-r смещение строк.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG } = SF;

  const SQRT3 = Math.sqrt(3);
  const SIZE = CONFIG.HEX;

  /* ---------- соседи (odd-r) ---------- */

  const NEIGHBORS_EVEN = [[+1, 0], [-1, 0], [0, -1], [-1, -1], [0, +1], [-1, +1]];
  const NEIGHBORS_ODD = [[+1, 0], [-1, 0], [+1, -1], [0, -1], [+1, +1], [0, +1]];

  /** @returns {Array<{col:number,row:number}>} соседи в пределах карты */
  function neighbors(col, row) {
    const dirs = (row & 1) ? NEIGHBORS_ODD : NEIGHBORS_EVEN;
    const out = [];
    for (let i = 0; i < dirs.length; i++) {
      const c = col + dirs[i][0], r = row + dirs[i][1];
      if (c < 0 || r < 0 || c >= CONFIG.COLS || r >= CONFIG.ROWS) continue;
      out.push({ col: c, row: r });
    }
    return out;
  }

  /** Все направления (без обрезки по карте). */
  function neighborDirs(row) {
    return (row & 1) ? NEIGHBORS_ODD : NEIGHBORS_EVEN;
  }

  /* ---------- кубические координаты ---------- */

  function offsetToCube(col, row) {
    const x = col - ((row - (row & 1)) >> 1);
    const z = row;
    return { x, y: -x - z, z };
  }

  function cubeDistance(a, b) {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
  }

  /** @returns {number} расстояние в гексах */
  function distance(a, b) {
    if (!a || !b) return 999;
    return cubeDistance(offsetToCube(a.col, a.row), offsetToCube(b.col, b.row));
  }

  /* ---------- мир ---------- */

  /* ---------- изгиб карты: шапка сферы ---------- */

  // Карта — не плоскость, а шапка сферы: горизонт уходит вниз, край виден как
  // обрыв планеты. Радиус подбирается по размеру карты (см. CONFIG.DOME_R).
  const DOME = { radius: (CONFIG && CONFIG.DOME_R) || 30 };

  /** Центр гекса в плоскости карты (без изгиба). */
  function planePos(col, row) {
    const x = SIZE * SQRT3 * (col + 0.5 * (row & 1));
    const z = SIZE * 1.5 * row;
    return { x: x - mapCenter.x, z: z - mapCenter.z };
  }

  /** Точка плоскости → точка на сфере радиуса DOME.radius (центр карты сверху). */
  function project(x, z) {
    const d = Math.sqrt(x * x + z * z);
    if (d < 1e-6) return { x: 0, y: 0, z: 0 };
    const theta = d / DOME.radius;
    const k = (DOME.radius * Math.sin(theta)) / d;
    return { x: x * k, y: DOME.radius * (Math.cos(theta) - 1), z: z * k };
  }

  /** Центр гекса в мировых координатах с учётом изгиба планеты. */
  function worldPos(col, row) {
    const p = planePos(col, row);
    const q = project(p.x, p.z);
    return { x: q.x, y: q.y, z: q.z };
  }

  /** Просадка гекса по вертикали из-за кривизны. */
  function domeY(col, row) {
    const p = planePos(col, row);
    return project(p.x, p.z).y;
  }

  const mapCenter = { x: 0, z: 0 };

  function computeCenter() {
    mapCenter.x = SIZE * SQRT3 * ((CONFIG.COLS - 1) / 2 + 0.25);
    mapCenter.z = SIZE * 1.5 * ((CONFIG.ROWS - 1) / 2);
  }

  /** Углы гекса (pointy-top). */
  function corners(radius) {
    const out = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 30);
      out.push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius });
    }
    return out;
  }

  /** Ключ тайла. */
  function key(col, row) { return col + ',' + row; }

  computeCenter();

  SF.hex = { neighbors, neighborDirs, distance, worldPos, planePos, project, domeY, DOME, corners, key, offsetToCube, computeCenter, SIZE, SQRT3, mapCenter };
})(window);
