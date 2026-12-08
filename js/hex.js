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
    const list = GLOBE.adj[col] || [];
    const out = new Array(list.length);
    for (let i = 0; i < list.length; i++) out[i] = { col: list[i], row: 0 };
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

  /** @returns {number} расстояние в гексах (по графу планеты) */
  function distance(a, b) {
    if (!a || !b) return 999;
    if (a.col === b.col) return 0;
    return GLOBE.dist[a.col * GLOBE.N + b.col];
  }

  /* ---------- мир ---------- */

  /* ---------- полный глобус: геодезическая сетка ---------- */

  // Икосаэдр, 2 уровня сабдивизии → 162 тайла (12 пятиугольников + 150 гексов).
  // Соседство и расстояния считаются по графу, поэтому «плоская» логика игры
  // (col/row, neighbors, distance) работает как раньше — просто на сфере.
  const GLOBE = (function buildGlobe() {
    const sub = CONFIG.GLOBE_SUB === undefined ? 2 : CONFIG.GLOBE_SUB;
    const norm = (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    const T = (1 + Math.sqrt(5)) / 2;
    let verts = [
      [-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0],
      [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T],
      [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1]
    ].map(norm);
    let faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];

    for (let s = 0; s < sub; s++) {
      const cache = new Map();
      const next = [];
      const mid = (a, b) => {
        const k = a < b ? a + ':' + b : b + ':' + a;
        let id = cache.get(k);
        if (id === undefined) {
          verts.push(norm([verts[a][0] + verts[b][0], verts[a][1] + verts[b][1], verts[a][2] + verts[b][2]]));
          id = verts.length - 1;
          cache.set(k, id);
        }
        return id;
      };
      for (let i = 0; i < faces.length; i++) {
        const a = faces[i][0], b = faces[i][1], c = faces[i][2];
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      faces = next;
    }

    const N = verts.length;
    const tri = faces.map((f) => norm([
      verts[f[0]][0] + verts[f[1]][0] + verts[f[2]][0],
      verts[f[0]][1] + verts[f[1]][1] + verts[f[2]][1],
      verts[f[0]][2] + verts[f[1]][2] + verts[f[2]][2]
    ]));

    // Углы тайла — центроиды треугольников вокруг вершины, по часовой стрелке.
    const around = Array.from({ length: N }, () => []);
    faces.forEach((f, fi) => { f.forEach((vi) => around[vi].push(tri[fi])); });
    const corners = around.map((list, i) => {
      const n = verts[i];
      const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm(cross(n, ref));
      const w = cross(n, u);
      return list.slice().sort((p, q) =>
        Math.atan2(dot(p, w), dot(p, u)) - Math.atan2(dot(q, w), dot(q, u)));
    });

    const adj = Array.from({ length: N }, () => []);
    faces.forEach(([a, b, c]) => {
      [[a, b], [b, c], [c, a]].forEach(([x, y]) => {
        if (adj[x].indexOf(y) < 0) adj[x].push(y);
        if (adj[y].indexOf(x) < 0) adj[y].push(x);
      });
    });

    // Матрица расстояний по графу: 162² = 26k ячеек, считается один раз.
    const dist = new Int16Array(N * N);
    for (let s = 0; s < N; s++) {
      const q = [s];
      const base = s * N;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h];
        const d = dist[base + cur];
        const list = adj[cur];
        for (let j = 0; j < list.length; j++) {
          const nb = list[j];
          if (nb !== s && dist[base + nb] === 0) { dist[base + nb] = d + 1; q.push(nb); }
        }
      }
    }

    // Радиус сферы подбираем так, чтобы гекс был размером CONFIG.HEX.
    let sum = 0, cnt = 0;
    corners.forEach((cs, i) => cs.forEach((c) => {
      sum += Math.acos(Math.max(-1, Math.min(1, dot(verts[i], c))));
      cnt++;
    }));
    const R = (CONFIG.HEX || 1) / (sum / cnt);

    return { N, R, centers: verts, corners, adj, dist, sub };
  })();

  if (CONFIG.GLOBE !== false) {
    CONFIG.COLS = GLOBE.N;   // col = номер тайла, row всегда 0
    CONFIG.ROWS = 1;
  }

  /** Единичный вектор из центра планеты к центру гекса. */
  function globeCenter(col) { return GLOBE.centers[col] || GLOBE.centers[0]; }

  /** Единичные векторы углов гекса (5 или 6 штук). */
  function globeCorners(col) { return GLOBE.corners[col] || GLOBE.corners[0]; }

  function isGlobe() { return CONFIG.GLOBE !== false; }

  /** Центр гекса на поверхности планеты. */
  function worldPos(col, row) {
    const c = globeCenter(col);
    return { x: c[0] * GLOBE.R, y: c[1] * GLOBE.R, z: c[2] * GLOBE.R };
  }

  // Центр карты нужен только интерфейсу и старой плоской раскладке.
  const mapCenter = { x: 0, z: 0 };
  function computeCenter() {
    mapCenter.x = 0;
    mapCenter.z = 0;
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

  SF.hex = { neighbors, neighborDirs, distance, worldPos, globeCenter, globeCorners, isGlobe, GLOBE, corners, key, offsetToCube, computeCenter, SIZE, SQRT3, mapCenter };
})(window);
