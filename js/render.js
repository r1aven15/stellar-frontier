/* ============================================================
   Stellar Frontier: Exodus — рендер (Three.js, изометрия)
   Слой отвечает только за картинку и камеру.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const { CONFIG, TILES } = SF;
  const THREE = root.THREE;

  let scene = null;
  let camera = null;
  let renderer = null;
  let raycaster = null;
  let canvasEl = null;

  let tileGroup = null;
  let shipGroup = null;
  let colonyGroup = null;
  let fxGroup = null;
  let galaxyGroup = null;
  let starField = null;

  const tileMeshes = [];        // [gy][gx] -> Mesh
  const matCache = {};          // тип -> [side, side, top, bottom, side, side]
  const oceanMats = [];
  let highlight = null;
  const rangeQuads = [];
  let selection = null;

  const particles = [];
  let shipAnim = null;
  let shake = 0;

  let camTarget = new THREE.Vector3(0, 0, 0);
  let camYaw = Math.PI / 4;
  let camZoom = CONFIG.ZOOM_START;
  let camBase = 12;

  let mode = 'galaxy';

  /* ---------- материалы ---------- */

  const VARIANTS = [0.9, 1.0, 1.1];

  function variantOf(gx, gy) {
    return (gx * 7 + gy * 13) % VARIANTS.length;
  }

  function materialsFor(type, pal, variant) {
    const v = variant || 0;
    const key = type + '_' + v;
    if (matCache[key]) return matCache[key];
    const def = TILES[type];
    const mul = VARIANTS[v];
    const tint = (hex) => {
      const c = new THREE.Color(hex);
      c.multiplyScalar(mul);
      return c;
    };
    let topC = def.top, sideC = def.side;
    if (pal && pal[type]) { topC = pal[type][0]; sideC = pal[type][1]; }
    const side = new THREE.MeshStandardMaterial({ color: tint(sideC), roughness: 0.95, metalness: 0.02, flatShading: true });
    const top = new THREE.MeshStandardMaterial({ color: tint(topC), roughness: 0.9, metalness: 0.02, flatShading: true });
    const bottom = new THREE.MeshStandardMaterial({ color: 0x0a0e18, roughness: 1 });
    if (type === 'ocean') {
      top.emissive = new THREE.Color(0x0a4a6a);
      top.emissiveIntensity = 0.35;
      oceanMats.push(top);
    }
    if (type === 'vein') {
      top.emissive = new THREE.Color(0x6a3a00);
      top.emissiveIntensity = 0.45;
    }
    if (type === 'toxic') {
      top.emissive = new THREE.Color(0x2a4a00);
      top.emissiveIntensity = 0.3;
    }
    matCache[key] = [side, side, top, bottom, side, side];
    return matCache[key];
  }

  function clearMatCache() {
    Object.keys(matCache).forEach((k) => {
      matCache[k].forEach((m) => m.dispose());
      delete matCache[k];
    });
    oceanMats.length = 0;
  }


  /* ---------- инициализация ---------- */

  function init(canvas) {
    canvasEl = canvas;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05070f, 0.012);

    camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);

    scene.add(new THREE.HemisphereLight(0x9ec8ff, 0x1a1230, 0.42));
    const sun = new THREE.DirectionalLight(0xfff0d0, 0.82);
    sun.position.set(14, 22, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    const sc = sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 80;
    sun.shadow.bias = -0.0015;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x4a7aff, 0.38);
    rim.position.set(-12, 8, -14);
    scene.add(rim);

    raycaster = new THREE.Raycaster();

    tileGroup = new THREE.Group(); scene.add(tileGroup);
    fxGroup = new THREE.Group(); scene.add(fxGroup);
    galaxyGroup = new THREE.Group(); scene.add(galaxyGroup);

    buildStars();
    buildGalaxyBackdrop();
    highlight = makeHighlight();
    scene.add(highlight);
    for (let i = 0; i < 24; i++) {
      const q = makeRangeQuad();
      q.visible = false;
      scene.add(q);
      rangeQuads.push(q);
    }

    resize();
    root.addEventListener('resize', resize);
  }

  function buildStars() {
    const g = new THREE.BufferGeometry();
    const N = 1400;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const r = 90 + Math.random() * 130;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) * 0.6;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      c.setHSL(0.55 + Math.random() * 0.12, 0.7, 0.55 + Math.random() * 0.4);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({ size: 1.5, vertexColors: true, transparent: true, opacity: 0.95, sizeAttenuation: true, depthWrite: false });
    starField = new THREE.Points(g, m);
    scene.add(starField);
  }

  function buildGalaxyBackdrop() {
    const colors = [0x2f8fd0, 0xd05a4a, 0x8a5ad0, 0x3ac0a0, 0xd0a03a, 0x4a7ad0];
    for (let i = 0; i < 6; i++) {
      const r = 3.2 + Math.random() * 2.6;
      const geo = new THREE.SphereGeometry(r, 24, 18);
      const mat = new THREE.MeshStandardMaterial({
        color: colors[i], roughness: 0.85, metalness: 0.1,
        emissive: new THREE.Color(colors[i]), emissiveIntensity: 0.22, flatShading: false
      });
      const m = new THREE.Mesh(geo, mat);
      const a = (i / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * (44 + Math.random() * 14), Math.sin(a * 1.7) * 18, Math.sin(a) * (40 + Math.random() * 12) - 26);
      m.userData.spin = 0.05 + Math.random() * 0.12;
      galaxyGroup.add(m);
    }
  }

  function makeHighlight() {
    const geo = new THREE.RingGeometry(0.62, 0.78, 4, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.PI / 4;
    m.visible = false;
    m.renderOrder = 5;
    return m;
  }

  function makeRangeQuad() {
    const geo = new THREE.PlaneGeometry(0.92, 0.92);
    const mat = new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.renderOrder = 4;
    return m;
  }

  /* ---------- камера ---------- */

  function fitCamera() {
    if (!renderer) return;
    const w = root.innerWidth, h = root.innerHeight;
    const aspect = w / h;
    const half = camBase / camZoom;
    let vh = half, vw = half * aspect;
    if (aspect < 1.2) { vw = half * 1.2; vh = vw / aspect; }
    camera.left = -vw; camera.right = vw; camera.top = vh; camera.bottom = -vh;
    camera.updateProjectionMatrix();
  }

  function applyCamera() {
    const d = CONFIG.CAM_DIST;
    const p = CONFIG.CAM_PITCH;
    camera.position.set(
      camTarget.x + Math.cos(camYaw) * d * Math.cos(p),
      camTarget.y + d * Math.sin(p),
      camTarget.z + Math.sin(camYaw) * d * Math.cos(p)
    );
    camera.lookAt(camTarget);
  }

  function resize() {
    if (!renderer) return;
    renderer.setSize(root.innerWidth, root.innerHeight, false);
    fitCamera();
  }

  function rotate(dir) {
    camYaw += dir * Math.PI / 4;
    applyCamera();
  }

  function panBy(dx, dy) {
    camera.updateMatrixWorld();
    const m = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const right = new THREE.Vector3().setFromMatrixColumn(m, 0).setY(0).normalize();
    const fwd = new THREE.Vector3().setFromMatrixColumn(m, 2).setY(0).normalize();
    const ppu = root.innerHeight / (2 * camBase / camZoom);
    const k = 1.25 / ppu;
    camTarget.x = Math.max(-14, Math.min(14, camTarget.x + (-right.x * dx - fwd.x * dy) * k));
    camTarget.z = Math.max(-14, Math.min(14, camTarget.z + (-right.z * dx - fwd.z * dy) * k));
  }

  /* ---------- сцена планеты ---------- */

  function disposeGroup(g) {
    if (!g) return;
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !Array.isArray(o.material) && o.material.__shared !== true) o.material.dispose();
    });
    scene.remove(g);
  }

  function buildPlanet(state) {
    if (tileGroup) disposeGroup(tileGroup);
    if (shipGroup) disposeGroup(shipGroup);
    if (colonyGroup) { disposeGroup(colonyGroup); colonyGroup = null; }
    clearMatCache();
    tileMeshes.length = 0;
    particles.length = 0;

    tileGroup = new THREE.Group();
    scene.add(tileGroup);

    const boxGeo = new THREE.BoxGeometry(0.97, 1, 0.97);
    const pal = state.planet.pal;

    state.grid.forEach((row) => {
      const line = [];
      row.forEach((t) => {
        const def = TILES[t.type];
        const hh = def.h + (t.elev || 0);
        const H = hh + 0.9;
        const mesh = new THREE.Mesh(boxGeo, materialsFor(t.type, pal, variantOf(t.gx, t.gy)));
        const w = SF.iso.world(t.gx, t.gy);
        mesh.position.set(w.x, hh - H / 2, w.z);
        mesh.scale.y = H;
        mesh.receiveShadow = true;
        mesh.userData = { gx: t.gx, gy: t.gy };
        tileGroup.add(mesh);
        line.push(mesh);
      });
      tileMeshes.push(line);
    });

    // «Остров» под картой — чтобы не было пустоты по краям.
    const baseGeo = new THREE.BoxGeometry(CONFIG.GRID + 1.6, 1.2, CONFIG.GRID + 1.6);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x0d1424, roughness: 1 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = -1.05;
    tileGroup.add(base);

    shipGroup = buildShip(state.planet);
    const sw = SF.iso.world(state.ship.gx, state.ship.gy);
    shipGroup.position.set(sw.x, tileHeight(state.grid[state.ship.gy][state.ship.gx]), sw.z);
    scene.add(shipGroup);

    if (state.colony) buildColonyMesh(state);

    camTarget.set(0, 0, 0);
    camZoom = CONFIG.ZOOM_START;
    camYaw = Math.PI / 4;
    applyCamera();
    fitCamera();
  }

  function buildShip(planet) {
    const g = new THREE.Group();
    const hull = new THREE.MeshStandardMaterial({ color: 0xd7dee8, roughness: 0.42, metalness: 0.65, flatShading: true });
    const accent = new THREE.MeshStandardMaterial({ color: 0x2f9ad0, roughness: 0.35, metalness: 0.8, flatShading: true });
    const glow = new THREE.MeshBasicMaterial({ color: 0x7ff0ff });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.5, 8), hull);
    body.position.y = 0.62; body.castShadow = true; g.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.34, 8), hull);
    nose.position.y = 1.0; nose.castShadow = true; g.add(nose);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 12), accent);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.5; g.add(ring);

    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.16, 8), glow);
    engine.position.y = 0.34; g.add(engine);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.055), accent);
      leg.position.set(Math.cos(a) * 0.26, 0.2, Math.sin(a) * 0.26);
      leg.rotation.z = Math.cos(a) * 0.28;
      leg.rotation.x = -Math.sin(a) * 0.28;
      g.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.12), hull);
      foot.position.set(Math.cos(a) * 0.32, 0.03, Math.sin(a) * 0.32);
      g.add(foot);
    }

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.02;
    halo.name = 'halo';
    g.add(halo);

    g.userData.halo = halo;
    g.userData.engine = engine;
    g.scale.setScalar(1.28);
    return g;
  }

  function buildColonyMesh(state) {
    if (colonyGroup) disposeGroup(colonyGroup);
    colonyGroup = new THREE.Group();
    const c = state.colony;
    const w = SF.iso.world(c.gx, c.gy);
    const h = tileHeight(state.grid[c.gy][c.gx]);

    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xbfe4ff, roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.9,
      emissive: new THREE.Color(0x1a5a7a), emissiveIntensity: 0.35
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.44, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
    dome.position.set(w.x, h, w.z);
    dome.castShadow = true;
    colonyGroup.add(dome);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.09, 20), new THREE.MeshStandardMaterial({ color: 0x6a7a8c, roughness: 0.85, metalness: 0.2 }));
    base.position.set(w.x, h + 0.045, w.z);
    colonyGroup.add(base);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.022, 6, 24), new THREE.MeshBasicMaterial({ color: 0x7fffa0 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(w.x, h + 0.1, w.z);
    colonyGroup.add(ring);

    const bMat = new THREE.MeshStandardMaterial({ color: 0xd9e6f2, roughness: 0.5, metalness: 0.4, flatShading: true });
    [[-0.62, 0.28], [0.6, -0.34]].forEach(([ox, oz]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), bMat);
      b.position.set(w.x + ox, h + 0.13, w.z + oz);
      b.castShadow = true;
      colonyGroup.add(b);
    });

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7fffa0 }));
    beacon.position.set(w.x, h + 0.52, w.z);
    colonyGroup.add(beacon);
    const light = new THREE.PointLight(0x7fffa0, 0.8, 3.2);
    light.position.set(w.x, h + 0.6, w.z);
    colonyGroup.add(light);

    scene.add(colonyGroup);
  }

  /* ---------- обновление клетки ---------- */

  function tileHeight(tile) {
    return TILES[tile.type].h + (tile.elev || 0);
  }

  function refreshTile(state, tile) {
    const mesh = tileMeshes[tile.gy] && tileMeshes[tile.gy][tile.gx];
    if (!mesh) return;
    const hh = tileHeight(tile);
    const H = hh + 0.9;
    mesh.material = materialsFor(tile.type, state.planet.pal, variantOf(tile.gx, tile.gy));
    mesh.position.y = hh - H / 2;
    mesh.scale.y = H;
  }

  function refreshAllTiles(state) {
    state.grid.forEach((row) => row.forEach((t) => refreshTile(state, t)));
  }

  /* ---------- выделение ---------- */

  function setSelection(tile, state) {
    selection = tile;
    if (!tile) { highlight.visible = false; clearRange(); return; }
    const w = SF.iso.world(tile.gx, tile.gy);
    const h = tileHeight(tile);
    highlight.position.set(w.x, h + 0.07, w.z);
    highlight.visible = true;

    clearRange();
    if (!state) return;
    const near = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!dx && !dy) continue;
        const nx = tile.gx + dx, ny = tile.gy + dy;
        if (nx < 0 || ny < 0 || nx >= CONFIG.GRID || ny >= CONFIG.GRID) continue;
        near.push({ gx: nx, gy: ny });
      }
    }
    near.forEach((n, i) => {
      const q = rangeQuads[i];
      if (!q) return;
      const nt = state.grid[n.gy][n.gx];
      const nw = SF.iso.world(n.gx, n.gy);
      q.position.set(nw.x, tileHeight(nt) + 0.05, nw.z);
      q.visible = true;
    });
  }

  function clearRange() {
    rangeQuads.forEach((q) => { q.visible = false; });
  }

  /* ---------- корабль ---------- */

  function moveShipTo(state, animate) {
    const w = SF.iso.world(state.ship.gx, state.ship.gy);
    const h = tileHeight(state.grid[state.ship.gy][state.ship.gx]);
    if (!animate || !shipGroup) {
      shipGroup.position.set(w.x, h, w.z);
      return;
    }
    shipAnim = {
      fx: shipGroup.position.x, fz: shipGroup.position.z,
      tx: w.x, tz: w.z, ty: h, t: 0, dur: 0.55
    };
  }

  /* ---------- частицы ---------- */

  function burstAt(gx, gy, color, count) {
    const w = SF.iso.world(gx, gy);
    const h = tileHeight(SF.game.state.grid[gy][gx]);
    const n = count || 22;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.07, 0.07),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      );
      m.position.set(w.x + (Math.random() - 0.5) * 0.7, h + 0.2 + Math.random() * 0.3, w.z + (Math.random() - 0.5) * 0.7);
      m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 1.8, 1.6 + Math.random() * 1.8, (Math.random() - 0.5) * 1.8);
      m.userData.life = 0.8 + Math.random() * 0.5;
      m.userData.age = 0;
      fxGroup.add(m);
      particles.push(m);
    }
  }

  function shakeCamera(amount) { shake = Math.max(shake, amount); }

  /* ---------- экраны ---------- */

  function showGalaxy() {
    mode = 'galaxy';
    if (tileGroup) tileGroup.visible = false;
    if (shipGroup) shipGroup.visible = false;
    if (colonyGroup) colonyGroup.visible = false;
    if (highlight) highlight.visible = false;
    galaxyGroup.visible = true;
    camTarget.set(0, 0, 0);
    camBase = 34;
    camZoom = 1.0;
    applyCamera(); fitCamera();
  }

  function showPlanet(state) {
    mode = 'mission';
    galaxyGroup.visible = false;
    if (tileGroup) tileGroup.visible = true;
    if (shipGroup) shipGroup.visible = true;
    if (colonyGroup) colonyGroup.visible = true;
    camBase = CONFIG.GRID * 0.62;
    camTarget.set(0, 0, 0);
    camZoom = 1.0;
    applyCamera(); fitCamera();
  }

  /* ---------- ввод ---------- */

  function bindInput(onTileClick) {
    let drag = null;
    const pointers = {};
    let pinchD = 0;

    canvasEl.addEventListener('pointerdown', (e) => {
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (Object.keys(pointers).length === 1) drag = { x: e.clientX, y: e.clientY, moved: 0 };
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });

    canvasEl.addEventListener('pointermove', (e) => {
      if (!pointers[e.pointerId]) return;
      const prev = pointers[e.pointerId];
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      const n = Object.keys(pointers).length;
      if (n >= 2) {
        const ids = Object.keys(pointers);
        const a = pointers[ids[0]], b = pointers[ids[1]];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD) { camZoom = Math.max(CONFIG.ZOOM_MIN, Math.min(CONFIG.ZOOM_MAX, camZoom * (d / pinchD))); fitCamera(); }
        pinchD = d;
        return;
      }
      if (!drag) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (mode === 'mission') panBy(dx, dy);
    });

    function up(e) {
      delete pointers[e.pointerId];
      if (Object.keys(pointers).length < 2) pinchD = 0;
      if (drag && drag.moved < 8) {
        const tile = pickTile(e.clientX, e.clientY);
        if (tile) onTileClick(tile);
      }
      if (Object.keys(pointers).length === 0) drag = null;
    }
    canvasEl.addEventListener('pointerup', up);
    canvasEl.addEventListener('pointercancel', up);

    canvasEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      camZoom = Math.max(CONFIG.ZOOM_MIN, Math.min(CONFIG.ZOOM_MAX, camZoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      fitCamera();
    }, { passive: false });

    root.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'q') rotate(-1);
      if (k === 'e') rotate(1);
    });
  }

  function pickTile(clientX, clientY) {
    if (mode !== 'mission' || !tileGroup) return null;
    const ndc = new THREE.Vector2(
      (clientX / root.innerWidth) * 2 - 1,
      -(clientY / root.innerHeight) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(tileGroup.children, false);
    for (let i = 0; i < hits.length; i++) {
      const ud = hits[i].object.userData;
      if (ud && typeof ud.gx === 'number') return ud;
    }
    return null;
  }

  /* ---------- цикл ---------- */

  function tick(dt, state) {
    if (starField) starField.rotation.y += dt * 0.008;
    if (galaxyGroup && galaxyGroup.visible) {
      galaxyGroup.children.forEach((m) => { m.rotation.y += dt * m.userData.spin; });
    }

    if (shipGroup && shipGroup.visible) {
      const bob = Math.sin(performance.now() * 0.0016) * 0.045;
      if (shipAnim) {
        shipAnim.t += dt;
        const k = Math.min(1, shipAnim.t / shipAnim.dur);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const arc = Math.sin(k * Math.PI) * 0.55;
        shipGroup.position.x = shipAnim.fx + (shipAnim.tx - shipAnim.fx) * e;
        shipGroup.position.z = shipAnim.fz + (shipAnim.tz - shipAnim.fz) * e;
        shipGroup.position.y = shipAnim.ty + arc;
        if (k >= 1) shipAnim = null;
      } else if (state) {
        const w = SF.iso.world(state.ship.gx, state.ship.gy);
        const h = tileHeight(state.grid[state.ship.gy][state.ship.gx]);
        shipGroup.position.set(w.x, h + bob * 0.4, w.z);
      }
      const halo = shipGroup.userData.halo;
      if (halo) {
        const s = 1 + Math.sin(performance.now() * 0.003) * 0.12;
        halo.scale.set(s, s, 1);
        halo.material.opacity = 0.25 + Math.sin(performance.now() * 0.003) * 0.12;
      }
    }

    if (highlight && highlight.visible) {
      const s = 1 + Math.sin(performance.now() * 0.005) * 0.07;
      highlight.scale.set(s, s, 1);
      highlight.material.opacity = 0.7 + Math.sin(performance.now() * 0.005) * 0.25;
    }

    for (let i = 0; i < oceanMats.length; i++) {
      oceanMats[i].emissiveIntensity = 0.28 + 0.18 * Math.sin(performance.now() * 0.0012 + i);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.userData.age += dt;
      p.userData.v.y -= 3.2 * dt;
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

    if (shake > 0) {
      shake = Math.max(0, shake - dt * 2.5);
      camera.position.x += (Math.random() - 0.5) * shake * 0.35;
      camera.position.y += (Math.random() - 0.5) * shake * 0.35;
    }

    applyCamera();
    renderer.render(scene, camera);
  }

  SF.render = {
    init, resize, tick,
    buildPlanet, showGalaxy, showPlanet,
    refreshTile, refreshAllTiles,
    setSelection, clearRange,
    moveShipTo, burstAt, shakeCamera, buildColonyMesh,
    bindInput, rotate,
    get ship() { return shipGroup; }
  };
})(window);
