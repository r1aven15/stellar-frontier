/* ============================================================
   Stellar Frontier: Exodus — 3D-рендер (Three.js)
   Слитный гексагональный ландшафт на вершинных цветах,
   вода, декор, юниты, частицы, пост-обработка.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const THREE = root.THREE;
  const { CONFIG, TILES } = SF;
  const H = SF.hex;

  const VERTS_PER_TILE = 19;   // центр + 6 верх + 6 бок-верх + 6 бок-низ
  const TRIS_PER_TILE = 18;    // 6 верх + 12 боковых
  const BASE_Y = -1.7;
  const WATER_Y = 0.15;
  const FOG_COLOR = new THREE.Color(0x101d33);

  let scene = null;
  let renderer = null;
  let composer = null;
  let bloomPass = null;

  let terrain = null;
  let terrainGeo = null;
  let waterMesh = null;
  let waterGeo = null;
  let propGroup = null;
  let unitGroup = null;
  let colonyGroup = null;
  let fxGroup = null;
  let galaxyGroup = null;
  let stars = null;
  let dust = null;

  let highlight = null;
  const rangePool = [];
  const targetPool = [];
  const particles = [];
  const tweens = [];

  let fogAmt = null;
  let fogTarget = null;
  let tilePositions = null;   // Float32Array, кэш центров

  const matCache = {};
  const texCache = {};

  let playerShip = null;
  let aiShips = {};
  let playerColony = null;
  let aiColonies = {};
  const unitMeshes = {};
  let improveGroup = null;
  let outpostGroup = null;
  let turretGroup = null;

  let mode = 'galaxy';
  let lastFogHash = '';
  let time = 0;
  let quality = 2;          // 2 — максимум, 1 — без bloom, 0 — без теней
  let frameCount = 0;
  let fpsClock = 0;

  /* ================= текстуры ================= */

  function noiseTexture(type) {
    if (texCache[type]) return texCache[type];
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, size, size);

    const blob = (x, y, r, col, a) => {
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(' + col + ',' + a + ')');
      grd.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    };

    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      g.fillStyle = Math.random() > 0.5
        ? 'rgba(255,255,255,' + (Math.random() * 0.14) + ')'
        : 'rgba(0,0,0,' + (Math.random() * 0.14) + ')';
      g.fillRect(x, y, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
    }
    if (type === 'desert' || type === 'crater') {
      for (let i = 0; i < 8; i++) {
        const y = Math.random() * size;
        g.strokeStyle = 'rgba(0,0,0,' + (0.05 + Math.random() * 0.06) + ')';
        g.lineWidth = 1 + Math.random() * 2;
        g.beginPath();
        g.moveTo(0, y);
        for (let x = 0; x <= size; x += 16) g.lineTo(x, y + Math.sin(x * 0.08 + i) * 3);
        g.stroke();
      }
    }
    if (type === 'rock' || type === 'vein') {
      for (let i = 0; i < 7; i++) {
        g.strokeStyle = 'rgba(0,0,0,' + (0.12 + Math.random() * 0.1) + ')';
        g.lineWidth = 1;
        g.beginPath();
        let x = Math.random() * size, y = Math.random() * size;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (Math.random() - 0.5) * 26; y += (Math.random() - 0.5) * 26; g.lineTo(x, y); }
        g.stroke();
      }
    }
    if (type === 'biome') {
      for (let i = 0; i < 70; i++) blob(Math.random() * size, Math.random() * size, 3 + Math.random() * 9, '26,74,18', 0.2);
      for (let i = 0; i < 30; i++) blob(Math.random() * size, Math.random() * size, 2 + Math.random() * 5, '190,255,140', 0.18);
    }
    if (type === 'toxic') {
      for (let i = 0; i < 40; i++) blob(Math.random() * size, Math.random() * size, 3 + Math.random() * 8, '18,56,0', 0.24);
      for (let i = 0; i < 20; i++) blob(Math.random() * size, Math.random() * size, 2 + Math.random() * 4, '214,255,90', 0.28);
    }
    if (type === 'ice') {
      for (let i = 0; i < 10; i++) {
        g.strokeStyle = 'rgba(255,255,255,' + (0.35 + Math.random() * 0.3) + ')';
        g.lineWidth = 1 + Math.random() * 1.6;
        g.beginPath();
        const x = Math.random() * size, y = Math.random() * size;
        g.moveTo(x, y);
        g.lineTo(x + (Math.random() - 0.5) * 44, y + (Math.random() - 0.5) * 44);
        g.stroke();
      }
    }
    if (type === 'ocean') {
      for (let i = 0; i < 12; i++) {
        g.strokeStyle = 'rgba(255,255,255,' + (0.08 + Math.random() * 0.1) + ')';
        g.lineWidth = 1 + Math.random() * 2;
        g.beginPath();
        const y = Math.random() * size;
        g.moveTo(0, y);
        for (let x = 0; x <= size; x += 20) g.lineTo(x, y + Math.sin(x * 0.1 + i) * 4);
        g.stroke();
      }
    }

    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    texCache[type] = t;
    return t;
  }

  /* ================= инициализация ================= */

  function init(canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.setSize(root.innerWidth, root.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputEncoding = THREE.sRGBEncoding;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070f);
    scene.fog = new THREE.FogExp2(0x070b16, 0.011);

    const cam = SF.camera.init(canvas);

    // Свет
    scene.add(new THREE.HemisphereLight(0xa8c8ff, 0x241a33, 0.5));
    const sun = new THREE.DirectionalLight(0xfff2d8, 1.0);
    sun.position.set(16, 26, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    const sc = sun.shadow.camera;
    sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 90;
    sun.shadow.bias = -0.0012;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x4a78ff, 0.5);
    rim.position.set(-14, 9, -16);
    scene.add(rim);

    propGroup = new THREE.Group();
    unitGroup = new THREE.Group();
    colonyGroup = new THREE.Group();
    improveGroup = new THREE.Group();
    outpostGroup = new THREE.Group();
    turretGroup = new THREE.Group();
    rewardGroup = new THREE.Group();
    scene.add(improveGroup, outpostGroup, turretGroup, rewardGroup);
    fxGroup = new THREE.Group();
    galaxyGroup = new THREE.Group();
    scene.add(propGroup, unitGroup, colonyGroup, fxGroup, galaxyGroup);

    buildStars();
    buildGalaxy();
    buildSkybox();
    buildDust();

    highlight = makeHexRing(1.06, 1.24, 0x59e0ff);
    scene.add(highlight);
    for (let i = 0; i < 24; i++) {
      const q = makeHexDisc(0.9, 0x59e0ff, 0.13);
      q.visible = false;
      scene.add(q);
      rangePool.push(q);
    }
    for (let i = 0; i < 8; i++) {
      const q = makeHexDisc(0.94, 0xff4a3d, 0.34);
      q.visible = false;
      scene.add(q);
      targetPool.push(q);
    }

    setupPostProcessing(cam);
    root.addEventListener('resize', resize);
  }

  function resize() {
    if (!renderer) return;
    renderer.setSize(root.innerWidth, root.innerHeight, false);
    SF.camera.resize();
    if (composer) composer.setSize(root.innerWidth, root.innerHeight);
  }

  /* ================= пост-обработка ================= */

  function setupPostProcessing(cam) {
    if (!THREE.EffectComposer || !THREE.RenderPass || !THREE.ShaderPass) return;
    composer = new THREE.EffectComposer(renderer);
    composer.addPass(new THREE.RenderPass(scene, cam));

    if (THREE.UnrealBloomPass) {
      bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(root.innerWidth, root.innerHeight), 0.16, 0.45, 0.95
      );
      composer.addPass(bloomPass);
    }

    const VignetteShader = {
      uniforms: {
        tDiffuse: { value: null },
        offset: { value: 1.15 },
        darkness: { value: 0.62 }
      },
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D tDiffuse;',
        'uniform float offset;',
        'uniform float darkness;',
        'varying vec2 vUv;',
        'void main() {',
        '  vec4 tex = texture2D(tDiffuse, vUv);',
        '  vec2 uv = (vUv - vec2(0.5)) * vec2(offset);',
        '  float vig = smoothstep(0.95, 0.18, length(uv));',
        '  vec3 col = tex.rgb * mix(1.0, vig, darkness);',
        '  col = mix(col, col * vec3(1.02, 1.0, 0.98), 0.5);',
        '  gl_FragColor = vec4(col, tex.a);',
        '}'
      ].join('\n')
    };
    const pass = new THREE.ShaderPass(VignetteShader);
    pass.renderToScreen = true;
    composer.addPass(pass);
  }

  /* ================= фон ================= */

  function buildStars() {
    const g = new THREE.BufferGeometry();
    const N = 1600;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const r = 110 + Math.random() * 150;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) * 0.7;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      c.setHSL(0.55 + Math.random() * 0.14, 0.75, 0.6 + Math.random() * 0.35);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({
      size: 1.6, vertexColors: true, transparent: true, opacity: 0.95,
      sizeAttenuation: true, depthWrite: false
    }));
    scene.add(stars);
  }

  function buildGalaxy() {
    const colors = [0x2f8fd0, 0xd05a4a, 0x8a5ad0, 0x3ac0a0, 0xd0a03a, 0x4a7ad0];
    for (let i = 0; i < 6; i++) {
      const r = 3.4 + Math.random() * 2.4;
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(r, 28, 20),
        new THREE.MeshStandardMaterial({
          color: colors[i], roughness: 0.85, metalness: 0.1,
          emissive: new THREE.Color(colors[i]), emissiveIntensity: 0.2
        })
      );
      const a = (i / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * (46 + Math.random() * 14), Math.sin(a * 1.7) * 20, Math.sin(a) * (42 + Math.random() * 12) - 28);
      m.userData.spin = 0.05 + Math.random() * 0.1;
      galaxyGroup.add(m);
    }
  }

  /** Планета-гигант на горизонте — атмосфера «дорогой» картинки. */
  function buildSkybox() {
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(22, 40, 28),
      new THREE.MeshStandardMaterial({
        color: 0x2f4f8f, roughness: 0.95, metalness: 0.0,
        emissive: new THREE.Color(0x0d1d3d), emissiveIntensity: 0.9
      })
    );
    planet.position.set(-62, 34, -105);
    scene.add(planet);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(29, 40, 72),
      new THREE.MeshBasicMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.copy(planet.position);
    ring.rotation.x = Math.PI / 2.6;
    ring.rotation.z = 0.4;
    scene.add(ring);

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(5, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 1, emissive: new THREE.Color(0x1a1712), emissiveIntensity: 0.6 })
    );
    moon.position.set(46, 30, -95);
    scene.add(moon);
  }

  function buildDust() {
    const N = 260;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 26;
      pos[i * 3 + 1] = Math.random() * 8;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 26;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dust = new THREE.Points(g, new THREE.PointsMaterial({
      color: 0xbfe6ff, size: 0.06, transparent: true, opacity: 0.5, depthWrite: false
    }));
    dust.visible = false;
    scene.add(dust);
  }

  /* ================= геометрия ландшафта ================= */

  function tileTopY(tile) {
    return TILES[tile.type].h + (tile.elev || 0);
  }

  function baseColor(tile, planet) {
    const pal = planet.pal && planet.pal[tile.type];
    const c = new THREE.Color(pal ? pal[0] : TILES[tile.type].top);
    c.multiplyScalar((tile.tint || 1) * 0.8);
    c.offsetHSL(0, 0.24, -0.03);
    return c;
  }

  let baseCache = null;

  /** Пересчитать кэш базовых цветов (дорого, но редко). */
  function rebuildBaseCache(state) {
    baseCache = new Float32Array(state.tiles.length * 3);
    state.tiles.forEach((t, i) => {
      const c = baseColor(t, state.planet);
      baseCache[i * 3] = c.r;
      baseCache[i * 3 + 1] = c.g;
      baseCache[i * 3 + 2] = c.b;
    });
  }

  function baseOf(state, tile) {
    const i = SF.state.idx(tile.col, tile.row);
    if (!baseCache) return baseColor(tile, state.planet);
    return new THREE.Color(baseCache[i * 3], baseCache[i * 3 + 1], baseCache[i * 3 + 2]);
  }

  /** Средний цвет соседей — для мягкого перехода между биомами. */
  function neighborColor(state, tile) {
    const nb = H.neighbors(tile.col, tile.row);
    const c = new THREE.Color(0, 0, 0);
    let n = 0;
    for (let i = 0; i < nb.length; i++) {
      const t = SF.state.tileAt(state, nb[i].col, nb[i].row);
      if (!t) continue;
      const b = baseOf(state, t);
      c.r += b.r; c.g += b.g; c.b += b.b;
      n++;
    }
    if (!n) return baseOf(state, tile);
    return new THREE.Color(c.r / n, c.g / n, c.b / n);
  }

  function buildTerrain(state) {
    disposeTerrain();
    const N = state.tiles.length;
    const positions = new Float32Array(N * VERTS_PER_TILE * 3);
    const colors = new Float32Array(N * VERTS_PER_TILE * 3);
    const indices = [];
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP);
    tilePositions = new Float32Array(N * 2);

    for (let i = 0; i < N; i++) {
      const t = state.tiles[i];
      const w = H.worldPos(t.col, t.row);
      tilePositions[i * 2] = w.x;
      tilePositions[i * 2 + 1] = w.z;
      const topY = tileTopY(t);
      const v = i * VERTS_PER_TILE;

      positions[(v + 0) * 3] = w.x;
      positions[(v + 0) * 3 + 1] = topY;
      positions[(v + 0) * 3 + 2] = w.z;

      for (let k = 0; k < 6; k++) {
        const cx = w.x + corners[k].x, cz = w.z + corners[k].z;
        // верхние и боковые вершины дублируются: у граней разные нормали,
        // иначе на стыке появляется тёмная фаска — «сетка» становится видна.
        positions[(v + 1 + k) * 3] = cx;
        positions[(v + 1 + k) * 3 + 1] = topY;
        positions[(v + 1 + k) * 3 + 2] = cz;
        positions[(v + 7 + k) * 3] = cx;
        positions[(v + 7 + k) * 3 + 1] = topY;
        positions[(v + 7 + k) * 3 + 2] = cz;
        positions[(v + 13 + k) * 3] = cx;
        positions[(v + 13 + k) * 3 + 1] = BASE_Y;
        positions[(v + 13 + k) * 3 + 2] = cz;
      }

      for (let k = 0; k < 6; k++) {
        const nk = (k + 1) % 6;
        indices.push(v, v + 1 + nk, v + 1 + k);          // верх
        indices.push(v + 7 + k, v + 13 + nk, v + 13 + k); // бок 1
        indices.push(v + 7 + k, v + 7 + nk, v + 13 + nk); // бок 2
      }
    }

    terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.setIndex(indices);
    terrainGeo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, metalness: 0.02, flatShading: false
    });
    terrain = new THREE.Mesh(terrainGeo, mat);
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    scene.add(terrain);

    rebuildBaseCache(state);
    fogAmt = new Float32Array(N);
    fogTarget = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      fogAmt[i] = state.fog[i] === 2 ? 0 : (state.fog[i] === 1 ? 0.3 : 0.9);
      fogTarget[i] = fogAmt[i];
      writeTileColor(state, i);
    }
    terrainGeo.attributes.color.needsUpdate = true;

    buildWater(state);
  }

  /** Перезаписать цвета вершин одного тайла (с учётом тумана). */
  function writeTileColor(state, i) {
    const t = state.tiles[i];
    if (!t) return;
    const colAttr = terrainGeo.attributes.color;
    const v = i * VERTS_PER_TILE;
    const base = baseOf(state, t);
    base.offsetHSL(0, 0.13, -0.035);   // больше цвета и чуть глубже — карта не выглядит выцветшей
    const nb = neighborColor(state, t);
    const fog = fogAmt[i];
    const tmp = new THREE.Color();
    const rim = base.clone().lerp(nb, 0.55);

    const put = (vi, color) => {
      tmp.copy(color).lerp(FOG_COLOR, fog);
      colAttr.setXYZ(vi, tmp.r, tmp.g, tmp.b);
    };

    put(v, base);
    for (let k = 0; k < 6; k++) {
      put(v + 1 + k, rim);
      put(v + 7 + k, rim);
      put(v + 13 + k, rim.clone().multiplyScalar(0.74));
    }
  }

  /** Обновить высоту тайла после терраформирования. */
  function refreshTile(state, tile) {
    const i = SF.state.idx(tile.col, tile.row);
    const w = H.worldPos(tile.col, tile.row);
    const topY = tileTopY(tile);
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP);
    const pos = terrainGeo.attributes.position;
    const v = i * VERTS_PER_TILE;
    pos.setY(v, topY);
    for (let k = 0; k < 6; k++) {
      pos.setXYZ(v + 1 + k, w.x + corners[k].x, topY, w.z + corners[k].z);
      pos.setXYZ(v + 7 + k, w.x + corners[k].x, topY, w.z + corners[k].z);
      pos.setXYZ(v + 13 + k, w.x + corners[k].x, BASE_Y, w.z + corners[k].z);
    }
    pos.needsUpdate = true;
    terrainGeo.computeVertexNormals();
    writeTileColor(state, i);
    H.neighbors(tile.col, tile.row).forEach((p) => {
      const n = SF.state.tileAt(state, p.col, p.row);
      if (n) writeTileColor(state, SF.state.idx(p.col, p.row));
    });
    terrainGeo.attributes.color.needsUpdate = true;
  }

  function refreshAllColors(state) {
    rebuildBaseCache(state);
    for (let i = 0; i < state.tiles.length; i++) writeTileColor(state, i);
    terrainGeo.attributes.color.needsUpdate = true;
  }

  /** Полное обновление высот и цветов (после хода). */
  function refreshAll(state) {
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP);
    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < state.tiles.length; i++) {
      const t = state.tiles[i];
      const w = H.worldPos(t.col, t.row);
      const topY = tileTopY(t);
      const v = i * VERTS_PER_TILE;
      pos.setY(v, topY);
      for (let k = 0; k < 6; k++) {
        pos.setXYZ(v + 1 + k, w.x + corners[k].x, topY, w.z + corners[k].z);
        pos.setXYZ(v + 7 + k, w.x + corners[k].x, topY, w.z + corners[k].z);
        pos.setXYZ(v + 13 + k, w.x + corners[k].x, BASE_Y, w.z + corners[k].z);
      }
    }
    pos.needsUpdate = true;
    terrainGeo.computeVertexNormals();
    refreshAllColors(state);
    const waterCount = state.tiles.filter((t) => TILES[t.type].water).length;
    if (!waterMesh || waterMesh.userData.count !== waterCount) {
      if (waterMesh) { scene.remove(waterMesh); waterMesh.geometry.dispose(); waterMesh.material.dispose(); waterMesh = null; }
      buildWater(state);
    }
  }

  function disposeTerrain() {
    if (terrain) {
      scene.remove(terrain);
      terrain.geometry.dispose();
      terrain.material.dispose();
      terrain = null;
      terrainGeo = null;
    }
    if (waterMesh) {
      scene.remove(waterMesh);
      waterMesh.geometry.dispose();
      waterMesh.material.dispose();
      waterMesh = null;
      waterGeo = null;
    }
  }

  /* ================= вода ================= */

  function buildWater(state) {
    const water = state.tiles.filter((t) => TILES[t.type].water);
    if (!water.length) return;
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP * 0.985);
    const pos = new Float32Array(water.length * 7 * 3);
    const idxs = [];
    water.forEach((t, i) => {
      const w = H.worldPos(t.col, t.row);
      const v = i * 7;
      pos[v * 3] = w.x; pos[v * 3 + 1] = WATER_Y; pos[v * 3 + 2] = w.z;
      for (let k = 0; k < 6; k++) {
        pos[(v + 1 + k) * 3] = w.x + corners[k].x;
        pos[(v + 1 + k) * 3 + 1] = WATER_Y;
        pos[(v + 1 + k) * 3 + 2] = w.z + corners[k].z;
      }
      for (let k = 0; k < 6; k++) idxs.push(v, v + 1 + ((k + 1) % 6), v + 1 + k);
    });
    waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    waterGeo.setIndex(idxs);
    waterGeo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0x2f9fd4, transparent: true, opacity: 0.72,
      roughness: 0.08, metalness: 0.45,
      emissive: new THREE.Color(0x0d4a68), emissiveIntensity: 0.5
    });
    waterMesh = new THREE.Mesh(waterGeo, mat);
    waterMesh.userData.count = water.length;
    waterMesh.receiveShadow = false;
    scene.add(waterMesh);
  }

  /* ================= декор ================= */

  let props = null;

  function clearProps() {
    if (!props) return;
    Object.keys(props).forEach((k) => {
      const inst = props[k];
      propGroup.remove(inst);
      inst.geometry.dispose();
      inst.material.dispose();
    });
    props = null;
  }

  function buildProps(state) {
    clearProps();
    const buckets = { tree: [], rock: [], crystal: [], shard: [], bubble: [], cactus: [] };

    state.tiles.forEach((t) => {
      const i = SF.state.idx(t.col, t.row);
      const fog = fogTarget ? fogTarget[i] : 0;
      if (fog > 0.9) return;                       // неисследованное — пусто
      const dim = fog > 0.2 ? 0.55 : 1;            // исследованное — приглушено
      const w = H.worldPos(t.col, t.row);
      const h = tileTopY(t);
      const seed = ((t.col * 73856093) ^ (t.row * 19349663)) >>> 0;
      const rnd = (n) => (((seed + n * 374761393) * 2654435761) >>> 0) / 4294967296;

      const push = (kind, count, spread, smin, smax) => {
        for (let i2 = 0; i2 < count; i2++) {
          buckets[kind].push({
            x: w.x + (rnd(i2 * 3 + 1) - 0.5) * spread,
            y: h,
            z: w.z + (rnd(i2 * 3 + 2) - 0.5) * spread,
            s: smin + rnd(i2 * 3 + 3) * (smax - smin),
            rot: rnd(i2 * 3 + 4) * 6.28,
            c: dim * (0.88 + rnd(i2 * 3 + 5) * 0.26)
          });
        }
      };

      if (t.type === 'biome') push('tree', 2 + Math.floor(rnd(1) * 3), 0.62, 0.7, 1.3);
      else if (t.type === 'rock') push('rock', 1 + Math.floor(rnd(2) * 2), 0.6, 0.6, 1.3);
      else if (t.type === 'vein') push('crystal', 2 + Math.floor(rnd(3) * 2), 0.5, 0.55, 1.15);
      else if (t.type === 'ice') push('shard', 1 + Math.floor(rnd(4) * 3), 0.6, 0.6, 1.4);
      else if (t.type === 'toxic') push('bubble', 1 + Math.floor(rnd(5) * 3), 0.62, 0.5, 1.3);
      else if (t.type === 'desert' && rnd(9) > 0.74) push('cactus', 1, 0.5, 0.7, 1.2);
    });

    const geos = {
      tree: new THREE.ConeGeometry(0.17, 0.54, 6),
      rock: new THREE.IcosahedronGeometry(0.15, 0),
      crystal: new THREE.OctahedronGeometry(0.14, 0),
      shard: new THREE.ConeGeometry(0.08, 0.36, 5),
      bubble: new THREE.SphereGeometry(0.08, 8, 6),
      cactus: new THREE.CylinderGeometry(0.055, 0.08, 0.44, 6)
    };
    const mats = {
      tree: new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85, flatShading: true }),
      rock: new THREE.MeshStandardMaterial({ color: 0x7c8492, roughness: 0.95, flatShading: true }),
      crystal: new THREE.MeshStandardMaterial({ color: 0xffc85a, roughness: 0.2, metalness: 0.75, emissive: 0x5a3800, emissiveIntensity: 0.8, flatShading: true }),
      shard: new THREE.MeshStandardMaterial({ color: 0xd8f4ff, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.9, flatShading: true }),
      bubble: new THREE.MeshStandardMaterial({ color: 0xb9ff4a, roughness: 0.35, emissive: 0x3f6a00, emissiveIntensity: 0.9 }),
      cactus: new THREE.MeshStandardMaterial({ color: 0x4f8a3a, roughness: 0.9, flatShading: true })
    };

    props = {};
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    Object.keys(buckets).forEach((k) => {
      const list = buckets[k];
      if (!list.length) return;
      const inst = new THREE.InstancedMesh(geos[k], mats[k], list.length);
      inst.castShadow = true;
      list.forEach((p, i) => {
        const lift = k === 'tree' ? 0.27 * p.s : (k === 'cactus' ? 0.22 * p.s : 0.09 * p.s);
        dummy.position.set(p.x, p.y + lift, p.z);
        dummy.rotation.set(0, p.rot, 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        col.setHex(0xffffff).multiplyScalar(p.c);
        inst.setColorAt(i, col);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      propGroup.add(inst);
      props[k] = inst;
    });
  }

  /* ================= туман ================= */

  /** Виден ли гекс: разведан + видим или попал в «подсветку» хода ИИ. */
  function visibleAt(state, i) {
    if (state.fog[i] === 2) return true;
    return !!(state.peek && state.peek.length && state.peek.indexOf(i) >= 0);
  }

  function setFogTargets(state) {
    const peek = (state.peek && state.peek.length) ? state.peek : null;
    for (let i = 0; i < state.fog.length; i++) {
      if (peek && peek.indexOf(i) >= 0) { fogTarget[i] = 0; continue; }
      fogTarget[i] = state.fog[i] === 2 ? 0 : (state.fog[i] === 1 ? 0.3 : 0.9);
    }
    const hash = state.fog.join('');
    if (hash !== lastFogHash) {
      lastFogHash = hash;
      buildProps(state);
    }
  }

  /* ================= выделение ================= */

  function makeHexRing(inner, outer, color) {
    const geo = new THREE.RingGeometry(inner, outer, 6, 1);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    m.renderOrder = 8;
    return m;
  }

  function makeHexDisc(radius, color, opacity) {
    const geoR = new THREE.RingGeometry(radius * 0.86, radius, 6, 1);
    geoR.rotateX(-Math.PI / 2);
    geoR.rotateY(Math.PI / 6);
    const matR = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity * 2.2), depthWrite: false, side: THREE.DoubleSide });
    const mR = new THREE.Mesh(geoR, matR);
    mR.visible = false;
    mR.renderOrder = 7;
    mR.userData.outline = true;
    return mR;
  }

  function setSelection(state, tile) {
    if (!tile) { highlight.visible = false; clearRange(); return; }
    const w = H.worldPos(tile.col, tile.row);
    highlight.position.set(w.x, tileTopY(tile) + 0.06, w.z);
    highlight.visible = true;

    clearRange();
    const list = [];
    for (let row = 0; row < CONFIG.ROWS; row++) {
      for (let col = 0; col < CONFIG.COLS; col++) {
        const d = H.distance({ col, row }, tile);
        if (d > 0 && d <= 2) list.push({ col, row });
      }
    }
    list.forEach((p, i) => {
      const q = rangePool[i];
      if (!q) return;
      const t = SF.state.tileAt(state, p.col, p.row);
      const w2 = H.worldPos(p.col, p.row);
      q.position.set(w2.x, tileTopY(t) + 0.04, w2.z);
      q.visible = true;
    });
  }

  function clearRange() {
    rangePool.forEach((q) => { q.visible = false; });
    targetPool.forEach((q) => { q.visible = false; });
  }

  /** Красные метки на целях атаки. */
  function setAttackTargets(state, list) {
    targetPool.forEach((q) => { q.visible = false; });
    (list || []).forEach((tg, i) => {
      const q = targetPool[i];
      if (!q) return;
      const t = SF.state.tileAt(state, tg.col, tg.row);
      if (!t) return;
      const w = H.worldPos(tg.col, tg.row);
      q.position.set(w.x, tileTopY(t) + 0.05, w.z);
      q.visible = true;
    });
  }

  /** Подсветить гексы, куда может дойти юнит. */
  function setMoveRange(state, unit) {
    clearRange();
    if (!unit) return;
    const reach = SF.state.reachableTiles(state, unit);
    let i = 0;
    reach.forEach((steps, idx) => {
      const q = rangePool[i++];
      if (!q) return;
      const t = state.tiles[idx];
      if (!t) return;
      const w = H.worldPos(t.col, t.row);
      q.position.set(w.x, tileTopY(t) + 0.04, w.z);
      q.visible = true;
      q.material.color.set(steps === 1 ? 0x7dff9a : 0x59e0ff);
    });
  }

  /* ================= юниты ================= */

  function makeShip(color, accent) {
    const g = new THREE.Group();
    const hull = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.7, flatShading: true });
    const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.3, metalness: 0.85, flatShading: true, emissive: new THREE.Color(accent).multiplyScalar(0.25) });
    const glow = new THREE.MeshBasicMaterial({ color: accent });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.33, 0.46, 8), hull);
    body.position.y = 0.62; body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.34, 8), hull);
    nose.position.y = 0.99; nose.castShadow = true; g.add(nose);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 6, 14), acc);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.5; g.add(ring);
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.09, 0.14, 8), glow);
    engine.position.y = 0.34; g.add(engine);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.05), acc);
      leg.position.set(Math.cos(a) * 0.25, 0.2, Math.sin(a) * 0.25);
      leg.rotation.z = Math.cos(a) * 0.26;
      leg.rotation.x = -Math.sin(a) * 0.26;
      g.add(leg);
    }

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.6, 24),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.02;
    g.add(halo);
    g.userData.halo = halo;
    g.scale.setScalar(1.15);
    return g;
  }

  function makeColony(color, glowColor) {
    const g = new THREE.Group();

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.62, 0.1, 6),
      new THREE.MeshStandardMaterial({ color: 0x5d6b7a, roughness: 0.9, metalness: 0.35 })
    );
    base.position.y = 0.05;
    base.receiveShadow = true;
    g.add(base);

    // Купол: непрозрачное стекло с каркасом, не «мыльный пузырь».
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color, roughness: 0.35, metalness: 0.2, transparent: true, opacity: 0.62,
        emissive: new THREE.Color(glowColor), emissiveIntensity: 0.22
      })
    );
    dome.position.y = 0.1;
    dome.castShadow = true;
    g.add(dome);

    // Каркасные рёбра купола.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.46, 0.012, 4, 14, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x9aa8b6, roughness: 0.4, metalness: 0.8 })
      );
      rib.position.y = 0.1;
      rib.rotation.y = a;
      g.add(rib);
    }

    // Внутренние модули.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const mod = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.12, 0.16),
        new THREE.MeshStandardMaterial({ color: 0xb9c6d2, roughness: 0.6, metalness: 0.4 })
      );
      mod.position.set(Math.cos(a) * 0.2, 0.16, Math.sin(a) * 0.2);
      g.add(mod);
    }

    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.06, 0.26, 6),
      new THREE.MeshStandardMaterial({ color: 0xcfd8e2, roughness: 0.5, metalness: 0.6 })
    );
    tower.position.y = 0.3;
    tower.castShadow = true;
    g.add(tower);

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: glowColor }));
    beacon.position.y = 0.45;
    g.add(beacon);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.022, 6, 26),
      new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.1;
    g.add(ring);

    const light = new THREE.PointLight(glowColor, 0.9, 3.2);
    light.position.y = 0.5;
    g.add(light);
    return g;
  }

  function buildUnits(state) {
    rewardHash = '';
    // чистим
    while (unitGroup.children.length) unitGroup.remove(unitGroup.children[0]);
    while (colonyGroup.children.length) colonyGroup.remove(colonyGroup.children[0]);
    aiShips = {};
    aiColonies = {};

    playerShip = makeShip(0xd7dee8, 0x59e0ff);
    const sw = H.worldPos(state.ship.col, state.ship.row);
    const st = SF.state.tileAt(state, state.ship.col, state.ship.row);
    playerShip.position.set(sw.x, tileTopY(st), sw.z);
    unitGroup.add(playerShip);

    state.factions.forEach((f) => {
      const ship = makeShip(0xe8e2d8, f.color);
      const w = H.worldPos(f.ship.col, f.ship.row);
      const t = SF.state.tileAt(state, f.ship.col, f.ship.row);
      ship.position.set(w.x, tileTopY(t), w.z);
      ship.visible = false;
      unitGroup.add(ship);
      aiShips[f.id] = ship;
    });

    if (state.colony) {
      playerColony = makeColony(0xbfe4ff, 0x7fffa0);
      const w = H.worldPos(state.colony.col, state.colony.row);
      const t = SF.state.tileAt(state, state.colony.col, state.colony.row);
      playerColony.position.set(w.x, tileTopY(t), w.z);
      colonyGroup.add(playerColony);
    }
  }

  /** Мех-рабочий. */
  function makeWorkerMesh(color) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.7, flatShading: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x9ff0ff });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.3), bodyMat);
    body.position.y = 0.2; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), bodyMat);
    head.position.y = 0.36; g.add(head);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.03), glowMat);
    eye.position.set(0, 0.37, 0.09); g.add(eye);
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.85, metalness: 0.3, flatShading: true });
    const wheels = [];
    for (let i = 0; i < 2; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.26), bodyMat);
      arm.position.set(i ? 0.17 : -0.17, 0.22, 0.06);
      g.add(arm);
      const wg = new THREE.CylinderGeometry(0.075, 0.075, 0.055, 10);
      wg.rotateZ(Math.PI / 2);
      const wheel = new THREE.Mesh(wg, darkMat);
      wheel.position.set(i ? 0.15 : -0.15, 0.08, 0);
      wheel.castShadow = true;
      g.add(wheel);
      wheels.push(wheel);
    }
    g.userData.wheels = wheels;
    return g;
  }

  /** Колонист-ровер с флагом. */
  function makeSettlerMesh(color) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.4, flatShading: true });
    const accent = new THREE.MeshStandardMaterial({ color: 0x2fd0a0, roughness: 0.3, metalness: 0.6, flatShading: true });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.42), bodyMat);
    body.position.y = 0.16; body.castShadow = true; g.add(body);
    const cabin = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), accent);
    cabin.position.y = 0.26; g.add(cabin);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 8), bodyMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(Math.cos(a) * 0.17, 0.07, Math.sin(a) * 0.21);
      g.add(wheel);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 4), accent);
    pole.position.set(0.13, 0.34, -0.12); g.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.09), new THREE.MeshBasicMaterial({ color: 0x2fd0a0, side: THREE.DoubleSide }));
    flag.position.set(0.2, 0.46, -0.12); g.add(flag);
    return g;
  }

  /** Боевой мех: корпус, кабина, две пушки и красный визор. */
  function makeTrooperMesh(color, type) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.6, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x30363f, roughness: 0.7, metalness: 0.5, flatShading: true });

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.16, 6), dark);
    legs.position.y = 0.08; legs.castShadow = true; g.add(legs);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.26), bodyMat);
    body.position.y = 0.24; body.castShadow = true; g.add(body);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.18), dark);
    head.position.y = 0.4; g.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.035, 0.02), new THREE.MeshBasicMaterial({ color: 0xff4a3d }));
    visor.position.set(0, 0.4, 0.095); g.add(visor);

    [-1, 1].forEach((side) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.24), bodyMat);
      arm.position.set(side * 0.19, 0.26, 0.04); g.add(arm);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6), dark);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(side * 0.19, 0.26, 0.2); g.add(barrel);
    });

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 4), dark);
    antenna.position.set(0.08, 0.5, -0.04); g.add(antenna);

    if (type === 'mech' || type === 'excavator') {
      const wheels = [];
      [-1, 1].forEach((side) => {
        const wg = new THREE.CylinderGeometry(0.095, 0.095, 0.07, 12);
        wg.rotateZ(Math.PI / 2);
        const wheel = new THREE.Mesh(wg, dark);
        wheel.position.set(side * 0.19, 0.1, 0);
        wheel.castShadow = true;
        g.add(wheel);
        wheels.push(wheel);
      });
      g.userData.wheels = wheels;
    }
    return g;
  }

  /** Модели юнитов по типам: базовая + мелкие отличия. */
  function makeUnitMesh(type, color) {
    if (type === 'worker') return makeWorkerMesh(color);
    if (type === 'settler') return makeSettlerMesh(color);
    if (type === 'trooper') return makeTrooperMesh(color);
    if (type === 'titan') return makeTitanMesh(color);
    if (type === 'drone') return makeDroneMesh(color);
    if (type === 'mech' || type === 'excavator' || type === 'raider') return makeTrooperMesh(color, type);
    if (type === 'medic') return makeMedicMesh(color);
    if (type === 'scout' || type === 'savant') return makeScoutMesh(color, type);
    if (type === 'gardener') return makeGardenerMesh(color);
    if (type === 'engineer') return makeWorkerMesh(color);
    return makeSettlerMesh(color);
  }

  /** Разведчик: лёгкий скутер с антенной. */
  function makeScoutMesh(color, type) {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6, flatShading: true });
    const accent = new THREE.MeshBasicMaterial({ color: type === 'savant' ? 0x9fe8ff : 0x7fffb0 });
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 6), body);
    hull.rotation.x = Math.PI / 2; hull.position.y = 0.2; hull.castShadow = true; g.add(hull);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.12), body);
    fin.position.set(0, 0.2, 0.08); g.add(fin);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), accent);
    dot.position.set(0, 0.27, -0.12); g.add(dot);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 4), body);
    mast.position.set(0, 0.34, 0.04); g.add(mast);
    return g;
  }

  /** Медик: белый корпус с крестом. */
  function makeMedicMesh(color) {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0xf2f6fa, roughness: 0.5, metalness: 0.2, flatShading: true });
    const red = new THREE.MeshBasicMaterial({ color: 0xff4d5e });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.28), body);
    box.position.y = 0.16; box.castShadow = true; g.add(box);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.02), red);
    c1.position.set(0, 0.2, 0.145); g.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.02), red);
    c2.position.set(0, 0.2, 0.145); g.add(c2);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.6 }));
    dome.position.y = 0.3; g.add(dome);
    return g;
  }

  /** Садовник: ровер с зелёным баком. */
  function makeGardenerMesh(color) {
    const g = makeSettlerMesh(color);
    const tank = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x6dffa0, emissive: 0x1f7a45, emissiveIntensity: 0.7, roughness: 0.4 }));
    tank.position.set(-0.1, 0.3, 0.05); g.add(tank);
    return g;
  }

  /** Дрон: летающий диск с кольцом. */
  function makeDroneMesh(color) {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.8, flatShading: true });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), body);
    core.position.y = 0.42; core.scale.y = 0.6; core.castShadow = true; g.add(core);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0x7fe8ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.42; g.add(ring);
    const rotors = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.01, 0.03), body);
      rotor.position.set(Math.cos(a) * 0.19, 0.42, Math.sin(a) * 0.19);
      rotor.rotation.y = -a; g.add(rotor);
      rotors.push(rotor);
    }
    g.userData.rotors = rotors;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
    beam.position.y = 0.3; beam.rotation.x = Math.PI; g.add(beam);
    return g;
  }

  /** Титан: тяжёлая двуногая платформа. */
  function makeTitanMesh(color) {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.7, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.8, metalness: 0.4, flatShading: true });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.3), body);
    torso.position.y = 0.42; torso.castShadow = true; g.add(torso);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), dark);
    head.position.y = 0.6; g.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.03, 0.02), new THREE.MeshBasicMaterial({ color: 0xffb347 }));
    visor.position.set(0, 0.6, 0.085); g.add(visor);
    [-1, 1].forEach((sx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.12), dark);
      leg.position.set(sx * 0.13, 0.15, 0); leg.castShadow = true; g.add(leg);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.28, 6), dark);
      cannon.rotation.x = Math.PI / 2;
      cannon.position.set(sx * 0.26, 0.44, 0.1); g.add(cannon);
    });
    return g;
  }

  /* ---------- маркеры аномалий ---------- */

  let rewardGroup = null;
  let rewardHash = '';

  function syncRewards(state) {
    if (!rewardGroup) return;
    const list = (state.tiles || []).filter((t) => t.reward && !t.reward.used);
    const hash = list.map((t) => t.col + ':' + t.row).join('|');
    if (hash === rewardHash) return;
    rewardHash = hash;
    while (rewardGroup.children.length) {
      const c = rewardGroup.children.pop();
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && !Array.isArray(o.material)) o.material.dispose();
      });
    }
    list.forEach((t) => {
      const w = H.worldPos(t.col, t.row);
      const y = tileTopY(t);
      const g = new THREE.Group();
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.15, 0),
        new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xff9f1c, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.5 })
      );
      crystal.position.y = 0.5;
      g.add(crystal);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.018, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.65 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.12;
      g.add(halo);
      g.position.set(w.x, y, w.z);
      g.userData.spin = Math.random() * 6;
      rewardGroup.add(g);
    });
  }

  function ensureAIColony(faction) {
    if (aiColonies[faction.id]) return aiColonies[faction.id];
    const g = makeColony(0xffe0c0, faction.color);
    colonyGroup.add(g);
    aiColonies[faction.id] = g;
    return g;
  }

  /** Синхронизация позиций и видимости юнитов. */
  function syncUnits(state) {
    if (playerShip) {
      const w = H.worldPos(state.ship.col, state.ship.row);
      const t = SF.state.tileAt(state, state.ship.col, state.ship.row);
      tweenTo(playerShip, w.x, tileTopY(t), w.z, 0.5);
    }
    state.factions.forEach((f) => {
      const ship = aiShips[f.id];
      if (ship) {
        const w = H.worldPos(f.ship.col, f.ship.row);
        const t = SF.state.tileAt(state, f.ship.col, f.ship.row);
        tweenTo(ship, w.x, tileTopY(t), w.z, 0.45);
        const dead = f.defeated || f.ship.dead;
        ship.visible = !dead && visibleAt(state, SF.state.idx(f.ship.col, f.ship.row));
      }
      if (f.colony) {
        const g = ensureAIColony(f);
        const w = H.worldPos(f.colony.col, f.colony.row);
        const t = SF.state.tileAt(state, f.colony.col, f.colony.row);
        g.position.set(w.x, tileTopY(t), w.z);
        g.visible = state.fog[SF.state.idx(f.colony.col, f.colony.row)] >= 1 || visibleAt(state, SF.state.idx(f.colony.col, f.colony.row));
        // Повреждённая колония краснеет.
        const hp = f.colony.hp === undefined ? 20 : f.colony.hp;
        const dmg = Math.max(0, Math.min(1, 1 - hp / 20));
        g.traverse((o) => {
          if (o.isMesh && o.material && o.material.emissive) {
            o.material.emissive.setRGB(dmg * 0.7, 0, 0);
          }
        });
      } else if (aiColonies[f.id]) {
        aiColonies[f.id].visible = false;
      }
    });
    if (state.colony && !playerColony) {
      playerColony = makeColony(0xbfe4ff, 0x7fffa0);
      colonyGroup.add(playerColony);
    }
    if (playerColony && state.colony) {
      const w = H.worldPos(state.colony.col, state.colony.row);
      const t = SF.state.tileAt(state, state.colony.col, state.colony.row);
      playerColony.position.set(w.x, tileTopY(t), w.z);
    }

    syncPlayerUnits(state);
    syncImprovements(state);
    syncOutposts(state);
    syncTurrets(state);
    syncRewards(state);
  }

  /** Юниты игрока: рабочие и колонисты. */
  function syncPlayerUnits(state) {
    const alive = new Set();
    (state.units || []).forEach((u) => {
      if (u.alive === false) return;
      alive.add(String(u.id));
      let mesh = unitMeshes[u.id];
      if (!mesh) {
        mesh = makeUnitMesh(u.type, 0xd8ecf8);
        mesh.scale.setScalar(CONFIG.UNIT_SCALE || 2.2);
        unitGroup.add(mesh);
        unitMeshes[u.id] = mesh;
        const w0 = H.worldPos(u.col, u.row);
        const t0 = SF.state.tileAt(state, u.col, u.row);
        mesh.position.set(w0.x, tileTopY(t0), w0.z);
      }
      const w = H.worldPos(u.col, u.row);
      const t = SF.state.tileAt(state, u.col, u.row);
      const topY = tileTopY(t);
      if (mesh.userData.lastCol !== undefined && (mesh.userData.lastCol !== u.col || mesh.userData.lastRow !== u.row)) {
        burstAt(mesh.userData.lastCol, mesh.userData.lastRow, 0xd8e2f0, 6);
      }
      mesh.userData.lastCol = u.col;
      mesh.userData.lastRow = u.row;
      mesh.userData.baseY = topY;
      tweenTo(mesh, w.x, topY, w.z, 0.45);
      mesh.visible = true;   // свои юниты не скрываются туманом
      mesh.userData.idle = Math.random() * 6;
    });
    Object.keys(unitMeshes).forEach((id) => {
      if (!alive.has(id)) {
        const m = unitMeshes[id];
        unitGroup.remove(m);
        m.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        delete unitMeshes[id];
      }
    });
  }

  /* ---------- турели инженера ---------- */
  let turretHash = '';

  function syncTurrets(state) {
    if (!turretGroup) return;
    const list = (state.tiles || []).filter((t) => t.turret);
    const hash = list.map((t) => t.col + ':' + t.row).join('|');
    if (hash === turretHash) return;
    turretHash = hash;
    while (turretGroup.children.length) {
      const c = turretGroup.children.pop();
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    list.forEach((t) => {
      const w = H.worldPos(t.col, t.row);
      const tile = SF.state.tileAt(state, t.col, t.row);
      const g = new THREE.Group();
      const baseMat = new THREE.MeshStandardMaterial({ color: 0x8fa4b8, roughness: 0.5, metalness: 0.7, flatShading: true });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.1, 8), baseMat);
      base.position.y = 0.05; base.castShadow = true; g.add(base);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 6), baseMat);
      post.position.y = 0.16; g.add(post);
      const gun = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.22), baseMat);
      gun.position.set(0, 0.24, 0.05); g.add(gun);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x7fe8ff }));
      glow.position.y = 0.26; g.add(glow);
      g.userData.glow = glow;
      g.scale.setScalar(1.4);
      g.position.set(w.x, tileTopY(tile), w.z);
      turretGroup.add(g);
    });
  }

  /** Постройки на гексах (фермы, шахты, генераторы). */
  let improveHash = '';

  function syncImprovements(state) {
    const list = state.tiles.filter((t) => t.improve);
    const hash = list.map((t) => t.col + ':' + t.row + ':' + t.improve.key + ':'
      + (t.improve.done ? 1 : 0) + ':' + (t.improve.lvl || 1) + ':' + (t.improve.upgrading ? 1 : 0)).join('|');
    if (hash === improveHash) return;
    improveHash = hash;

    while (improveGroup.children.length) {
      const c = improveGroup.children.pop();
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && !Array.isArray(o.material)) o.material.dispose();
      });
    }

    list.forEach((t) => {
      const w = H.worldPos(t.col, t.row);
      const y = tileTopY(t);
      const g = new THREE.Group();
      const key = t.improve.key;
      const lvl = t.improve.lvl || 1;

      if (key === 'farm') {
        const pad = new THREE.Mesh(
          new THREE.CircleGeometry(0.62, 6),
          new THREE.MeshStandardMaterial({ color: 0x4f9a34, roughness: 0.9, metalness: 0.05 })
        );
        pad.rotation.x = -Math.PI / 2;
        pad.rotation.z = Math.PI / 6;
        pad.position.y = 0.02;
        pad.receiveShadow = true;
        g.add(pad);
        for (let i = -1; i <= 1; i++) {
          const row = new THREE.Mesh(
            new THREE.BoxGeometry(0.62, 0.05, 0.1),
            new THREE.MeshStandardMaterial({ color: 0x9fd84a, roughness: 0.8, emissive: 0x1a3a08, emissiveIntensity: 0.3 })
          );
          row.position.set(0, 0.05, i * 0.18);
          row.castShadow = true;
          g.add(row);
        }
      } else if (key === 'mine') {
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.42, 0.46, 0.08, 6),
          new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 1 })
        );
        pad.position.y = 0.04;
        g.add(pad);
        const derrick = new THREE.Mesh(
          new THREE.ConeGeometry(0.26, 0.52, 4, 1, true),
          new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.6, metalness: 0.5, flatShading: true, side: THREE.DoubleSide })
        );
        derrick.position.y = 0.3;
        derrick.castShadow = true;
        g.add(derrick);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffc35a }));
        lamp.position.y = 0.58;
        g.add(lamp);
      } else {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.04, 0.4, 5),
          new THREE.MeshStandardMaterial({ color: 0x8a97a8, roughness: 0.5, metalness: 0.7 })
        );
        pole.position.y = 0.2;
        pole.castShadow = true;
        g.add(pole);
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.02, 0.34),
          new THREE.MeshStandardMaterial({ color: 0x2f5a9a, roughness: 0.25, metalness: 0.6, emissive: 0x1a3a6a, emissiveIntensity: 0.7 })
        );
        panel.position.y = 0.42;
        panel.rotation.x = -0.5;
        g.add(panel);
      }

      // Уровень 2: дополнительный модуль, уровень 3: ещё один + свечение.
      if (lvl >= 2) {
        if (key === 'farm') {
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: 0x9ef2c0, transparent: true, opacity: 0.5,
              roughness: 0.15, metalness: 0.1, emissive: 0x2f9a6a, emissiveIntensity: 0.45 })
          );
          dome.scale.y = 0.6;
          dome.position.set(0.02, 0.03, -0.06);
          g.add(dome);
        } else if (key === 'mine') {
          const d2 = new THREE.Mesh(
            new THREE.ConeGeometry(0.18, 0.36, 4, 1, true),
            new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.5, metalness: 0.6,
              flatShading: true, side: THREE.DoubleSide })
          );
          d2.position.set(0.24, 0.2, 0.06);
          d2.castShadow = true;
          g.add(d2);
        } else {
          const panel2 = new THREE.Mesh(
            new THREE.BoxGeometry(0.44, 0.02, 0.3),
            new THREE.MeshStandardMaterial({ color: 0x3f74c4, roughness: 0.2, metalness: 0.65,
              emissive: 0x2557a8, emissiveIntensity: 0.9 })
          );
          panel2.position.set(0.05, 0.34, 0.28);
          panel2.rotation.x = 0.45;
          g.add(panel2);
        }
      }
      if (lvl >= 3) {
        const crown = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.1, 0),
          new THREE.MeshBasicMaterial({ color: key === 'farm' ? 0x9dff6a : key === 'mine' ? 0xffc35a : 0x7fe8ff })
        );
        crown.position.y = key === 'mine' ? 0.66 : 0.52;
        crown.userData.spin = true;
        g.add(crown);
        const glowRing = new THREE.Mesh(
          new THREE.RingGeometry(0.44, 0.5, 6),
          new THREE.MeshBasicMaterial({ color: 0x9dff6a, transparent: true, opacity: 0.45,
            side: THREE.DoubleSide, depthWrite: false })
        );
        glowRing.rotation.x = -Math.PI / 2;
        glowRing.rotation.z = Math.PI / 6;
        glowRing.position.y = 0.05;
        g.add(glowRing);
      }

      // Бейдж уровня: светящиеся точки по краю гекса.
      if (lvl > 1) {
        for (let i = 0; i < lvl; i++) {
          const dot = new THREE.Mesh(
            new THREE.BoxGeometry(0.07, 0.05, 0.07),
            new THREE.MeshBasicMaterial({ color: lvl === 2 ? 0xffd166 : 0x7fe8ff })
          );
          dot.position.set(-0.16 + i * 0.16, 0.05, 0.62);
          g.add(dot);
        }
      }

      if (!t.improve.done || t.improve.upgrading) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.5, 0.6, 6),
          new THREE.MeshBasicMaterial({ color: t.improve.upgrading ? 0x7fe8ff : 0xffc35a,
            transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.rotation.z = Math.PI / 6;
        ring.position.y = 0.06;
        ring.userData.working = true;
        g.add(ring);
      }

      g.position.set(w.x, y, w.z);
      g.visible = state.fog[SF.state.idx(t.col, t.row)] >= 1 || visibleAt(state, SF.state.idx(t.col, t.row));
      improveGroup.add(g);
    });
  }

  /** Аванпосты игрока. */
  let outpostHash = '';

  function syncOutposts(state) {
    const list = state.outposts || [];
    const hash = list.map((o) => o.col + ':' + o.row + ':' + o.pop).join('|');
    if (hash === outpostHash) return;
    outpostHash = hash;

    while (outpostGroup.children.length) {
      const c = outpostGroup.children.pop();
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && !Array.isArray(o.material)) o.material.dispose();
      });
    }
    list.forEach((o) => {
      const g = makeColony(0xd8f0ff, 0x2fd0a0);
      g.scale.setScalar(0.72);
      const w = H.worldPos(o.col, o.row);
      const t = SF.state.tileAt(state, o.col, o.row);
      g.position.set(w.x, tileTopY(t), w.z);
      g.visible = state.fog[SF.state.idx(o.col, o.row)] >= 1 || visibleAt(state, SF.state.idx(o.col, o.row));
      outpostGroup.add(g);
    });
  }

  function tweenTo(obj, x, y, z, dur) {
    if (Math.abs(obj.position.x - x) < 0.001 && Math.abs(obj.position.z - z) < 0.001) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      if (tweens[i].obj === obj) tweens.splice(i, 1);
    }
    tweens.push({ obj, fx: obj.position.x, fy: obj.position.y, fz: obj.position.z, tx: x, ty: y, tz: z, t: 0, dur });
  }

  /* ================= частицы ================= */

  function burstAt(col, row, color, count) {
    const w = H.worldPos(col, row);
    const t = SF.game.state ? SF.state.tileAt(SF.game.state, col, row) : null;
    const y = t ? tileTopY(t) : 0.3;
    for (let i = 0; i < (count || 24); i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.07, 0.07),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      );
      m.position.set(w.x + (Math.random() - 0.5) * 0.8, y + 0.2 + Math.random() * 0.3, w.z + (Math.random() - 0.5) * 0.8);
      m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 2, 1.8 + Math.random() * 2, (Math.random() - 0.5) * 2);
      m.userData.life = 0.9 + Math.random() * 0.6;
      m.userData.age = 0;
      fxGroup.add(m);
      particles.push(m);
    }
  }

  /* ================= экраны ================= */

  function showGalaxy() {
    mode = 'galaxy';
    if (terrain) terrain.visible = false;
    if (waterMesh) waterMesh.visible = false;
    propGroup.visible = false;
    unitGroup.visible = false;
    colonyGroup.visible = false;
    if (turretGroup) turretGroup.visible = false;
    if (highlight) highlight.visible = false;
    if (dust) dust.visible = false;
    galaxyGroup.visible = true;
    SF.camera.focusOn(0, -6, true);
    SF.camera.setView(CONFIG.CAM_PITCH_START, CONFIG.CAM_DIST * 2.1);
  }

  function showMission(state) {
    mode = 'mission';
    galaxyGroup.visible = false;
    if (terrain) terrain.visible = true;
    if (waterMesh) waterMesh.visible = true;
    propGroup.visible = true;
    unitGroup.visible = true;
    colonyGroup.visible = true;
    if (turretGroup) turretGroup.visible = true;
    if (dust) dust.visible = true;
    const w = H.worldPos(state.ship.col, state.ship.row);
    SF.camera.focusOn(w.x, w.z, true);
    SF.camera.setView(CONFIG.CAM_PITCH_START, CONFIG.CAM_DIST);
  }

  function buildScene(state) {
    buildTerrain(state);
    buildProps(state);
    buildUnits(state);
    setFogTargets(state);
    lastFogHash = state.fog.join('');
    buildProps(state);
  }

  /* ================= цикл ================= */

  function tick(dt) {
    time += dt;
    const state = SF.game && SF.game.state && SF.game.state.screen === 'mission' ? SF.game.state : null;

    if (stars) stars.rotation.y += dt * 0.006;
    if (galaxyGroup.visible) galaxyGroup.children.forEach((m) => { m.rotation.y += dt * m.userData.spin; });

    if (dust && dust.visible) {
      const pos = dust.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * 0.3;
        if (y > 8) y = -0.5;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    // Туман: плавное растворение (только когда на экране миссия)
    const fogState = SF.game.state;
    const fogOk = mode === 'mission' && terrainGeo && fogAmt && fogState && fogState.tiles
      && fogState.tiles.length === fogAmt.length;
    if (fogOk) {
      let dirty = false;
      for (let i = 0; i < fogAmt.length; i++) {
        const d = fogTarget[i] - fogAmt[i];
        if (Math.abs(d) > 0.004) {
          fogAmt[i] += d * Math.min(1, dt * 3.4);
          if (Math.abs(fogTarget[i] - fogAmt[i]) < 0.004) fogAmt[i] = fogTarget[i];
          writeTileColor(fogState, i);
          dirty = true;
        }
      }
      if (dirty) terrainGeo.attributes.color.needsUpdate = true;
    }

    // Аномалии: кристалл вращается и парит.
    if (rewardGroup && rewardGroup.visible) {
      rewardGroup.children.forEach((g, i) => {
        const c = g.children[0];
        if (c) {
          c.rotation.y += dt * 1.6;
          c.position.y = 0.5 + Math.sin(time * 1.8 + i) * 0.06;
        }
        const halo = g.children[1];
        if (halo) halo.rotation.z += dt * 0.9;
      });
    }

    // Вода
    if (waterMesh) {
      waterMesh.material.emissiveIntensity = 0.42 + Math.sin(time * 1.3) * 0.16;
      waterMesh.position.y = Math.sin(time * 0.9) * 0.012;
    }

    // Выделение
    if (highlight && highlight.visible) {
      const s = 1 + Math.sin(time * 4) * 0.04;
      highlight.scale.set(s, 1, s);
      highlight.material.opacity = 0.72 + Math.sin(time * 4) * 0.2;
    }

    // Твины
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      tw.obj.position.x = tw.fx + (tw.tx - tw.fx) * e;
      tw.obj.position.z = tw.fz + (tw.tz - tw.fz) * e;
      tw.obj.position.y = tw.fy + (tw.ty - tw.fy) * e + Math.sin(k * Math.PI) * 0.45;
      if (k >= 1) tweens.splice(i, 1);
    }

    // Покачивание кораблей
    if (playerShip) {
      playerShip.rotation.y = Math.sin(time * 0.6) * 0.14;
      const halo = playerShip.userData.halo;
      if (halo) {
        const s = 1 + Math.sin(time * 2.4) * 0.1;
        halo.scale.set(s, s, 1);
        halo.material.opacity = 0.22 + Math.sin(time * 2.4) * 0.1;
      }
    }
    Object.keys(aiShips).forEach((k, i) => {
      const s = aiShips[k];
      if (!s.visible) return;
      s.rotation.y = Math.sin(time * 0.5 + i) * 0.16;
      const halo = s.userData.halo;
      if (halo) halo.material.opacity = 0.2 + Math.sin(time * 2 + i) * 0.1;
    });

    // Турели: пульсирующий огонёк
    if (turretGroup) {
      turretGroup.children.forEach((g, i) => {
        const glow = g.userData.glow;
        if (glow) glow.material.opacity = 1;
        if (glow) glow.scale.setScalar(1 + Math.sin(time * 3 + i) * 0.18);
      });
    }

    // Кольца строящихся объектов + вращение «короны» улучшенных построек
    improveGroup.children.forEach((g, i) => {
      g.children.forEach((c) => {
        if (c.userData && c.userData.working) {
          c.material.opacity = 0.35 + Math.sin(time * 4 + i) * 0.3;
        }
        if (c.userData && c.userData.spin) {
          c.rotation.y += dt * 1.4;
          c.position.y += Math.sin(time * 2 + i) * 0.0007;
        }
      });
    });

    // Юниты: разворот по ходу движения, колёса, винты, покачивание
    Object.keys(unitMeshes).forEach((id, i) => {
      const m = unitMeshes[id];
      if (!m.visible) return;
      const ud = m.userData;
      let tw = null;
      for (let k = 0; k < tweens.length; k++) if (tweens[k].obj === m) { tw = tweens[k]; break; }
      const moving = !!tw;

      if (tw) {
        const ang = Math.atan2(tw.tx - tw.fx, tw.tz - tw.fz);
        if (ud.face === undefined) ud.face = ang;
        let d = ang - ud.face;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        ud.face += d * Math.min(1, dt * 9);
      }
      m.rotation.y = ud.face === undefined ? Math.sin(time * 0.8 + i) * 0.1 : ud.face;

      if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x -= dt * (moving ? 11 : 0); });
      if (ud.rotors) ud.rotors.forEach((r) => { r.rotation.y += dt * 26; });

      const bob = moving ? Math.abs(Math.sin(time * 11 + i)) * 0.03 : Math.sin(time * 2 + i) * 0.006;
      if (tw) m.position.y += bob * 0.5;
      else m.position.y = (ud.baseY === undefined ? m.position.y : ud.baseY) + bob;
    });

    // Частицы
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.userData.age += dt;
      p.userData.v.y -= 3.4 * dt;
      p.position.x += p.userData.v.x * dt;
      p.position.y += p.userData.v.y * dt;
      p.position.z += p.userData.v.z * dt;
      const k = p.userData.age / p.userData.life;
      p.material.opacity = Math.max(0, 1 - k);
      p.scale.setScalar(Math.max(0.1, 1 - k * 0.7));
      if (k >= 1) {
        fxGroup.remove(p);
        p.geometry.dispose();
        p.material.dispose();
        particles.splice(i, 1);
      }
    }

    SF.camera.update(dt);

    if (composer) composer.render();
    else renderer.render(scene, SF.camera.camera);

    adaptQuality(dt);
  }

  /** Понижение качества, если на устройстве не тянет. */
  function adaptQuality(dt) {
    frameCount++;
    fpsClock += dt;
    if (fpsClock < 2.5) return;
    const fps = frameCount / fpsClock;
    frameCount = 0;
    fpsClock = 0;
    if (fps < 38 && quality > 0) {
      quality--;
      if (quality === 1) { composer = null; renderer.setPixelRatio(1); }
      if (quality === 0) {
        renderer.shadowMap.enabled = false;
        scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
      }
    }
  }

  /* ================= пикинг ================= */

  function pickTile(clientX, clientY, state) {
    if (!terrain || mode !== 'mission') return null;
    const rc = SF.camera.raycasterFrom(clientX, clientY);
    const hits = rc.intersectObject(terrain, false);
    if (!hits.length) return null;
    const face = hits[0].faceIndex;
    const i = Math.floor(face / TRIS_PER_TILE);
    return state.tiles[i] || null;
  }

  SF.render3d = {
    init, resize, tick,
    buildScene, buildProps, buildUnits, syncUnits, syncImprovements, syncOutposts, syncRewards, syncTurrets,
    refreshTile, refreshAll, refreshAllColors, setFogTargets,
    setSelection, clearRange, setMoveRange, setAttackTargets, burstAt, pickTile,
    showGalaxy, showMission,
    get scene() { return scene; },
    get renderer() { return renderer; }
  };
})(window);
