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
  let propGroup = null;
  let shipGroup = null;
  let colonyGroup = null;
  let nestGroup = null;
  let fxGroup = null;
  let galaxyGroup = null;
  let starField = null;
  let dust = null;

  const tileMeshes = [];        // [gy][gx] -> Mesh
  const matCache = {};          // type_variant -> materials
  const texCache = {};          // type -> CanvasTexture
  const oceanMats = [];
  let highlight = null;
  const rangeQuads = [];
  const particles = [];

  let shipAnim = null;
  let shake = 0;

  let camTarget = new THREE.Vector3(0, 0, 0);
  let camYaw = Math.PI / 4;
  let camZoom = CONFIG.ZOOM_START;
  let camBase = 8;

  let mode = 'galaxy';

  /* ================= процедурные текстуры ================= */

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

    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      g.fillStyle = Math.random() > 0.5
        ? 'rgba(255,255,255,' + (Math.random() * 0.16) + ')'
        : 'rgba(0,0,0,' + (Math.random() * 0.16) + ')';
      g.fillRect(x, y, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
    }

    if (type === 'desert' || type === 'crater') {
      for (let i = 0; i < 9; i++) {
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
        g.strokeStyle = 'rgba(0,0,0,' + (0.12 + Math.random() * 0.12) + ')';
        g.lineWidth = 1;
        g.beginPath();
        let x = Math.random() * size, y = Math.random() * size;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (Math.random() - 0.5) * 26; y += (Math.random() - 0.5) * 26; g.lineTo(x, y); }
        g.stroke();
      }
      for (let i = 0; i < 14; i++) blob(Math.random() * size, Math.random() * size, 4 + Math.random() * 10, '255,255,255', 0.16);
    }
    if (type === 'biome') {
      for (let i = 0; i < 60; i++) blob(Math.random() * size, Math.random() * size, 3 + Math.random() * 9, '30,80,20', 0.22);
      for (let i = 0; i < 30; i++) blob(Math.random() * size, Math.random() * size, 2 + Math.random() * 5, '190,255,140', 0.2);
    }
    if (type === 'ice') {
      for (let i = 0; i < 10; i++) {
        g.strokeStyle = 'rgba(255,255,255,' + (0.35 + Math.random() * 0.3) + ')';
        g.lineWidth = 1 + Math.random() * 1.6;
        g.beginPath();
        const x = Math.random() * size, y = Math.random() * size;
        g.moveTo(x, y);
        g.lineTo(x + (Math.random() - 0.5) * 46, y + (Math.random() - 0.5) * 46);
        g.stroke();
      }
    }
    if (type === 'toxic') {
      for (let i = 0; i < 34; i++) blob(Math.random() * size, Math.random() * size, 3 + Math.random() * 8, '20,60,0', 0.25);
      for (let i = 0; i < 18; i++) blob(Math.random() * size, Math.random() * size, 2 + Math.random() * 4, '210,255,80', 0.3);
    }
    if (type === 'ocean') {
      for (let i = 0; i < 12; i++) {
        g.strokeStyle = 'rgba(255,255,255,' + (0.1 + Math.random() * 0.12) + ')';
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

  /* ================= материалы ================= */

  const VARIANTS = [0.88, 0.97, 1.06, 1.14];

  function variantOf(gx, gy) {
    return (gx * 7 + gy * 13) % VARIANTS.length;
  }

  function materialsFor(type, pal, variant) {
    const v = variant || 0;
    const key = type + '_' + v;
    if (matCache[key]) return matCache[key];
    const def = TILES[type];
    let topC = def.top, sideC = def.side;
    if (pal && pal[type]) { topC = pal[type][0]; sideC = pal[type][1]; }

    const adjust = (hex, mul, sat) => {
      const c = new THREE.Color(hex);
      c.multiplyScalar(mul);
      c.offsetHSL(0, sat, 0);
      return c;
    };

    const side = new THREE.MeshStandardMaterial({
      color: adjust(sideC, VARIANTS[v] * 0.92, 0.1), roughness: 0.98, metalness: 0.02, flatShading: true
    });
    const top = new THREE.MeshStandardMaterial({
      color: adjust(topC, VARIANTS[v], 0.12), roughness: 0.92, metalness: 0.02, flatShading: true,
      map: noiseTexture(type)
    });
    const bottom = new THREE.MeshStandardMaterial({ color: 0x0a0e18, roughness: 1 });

    if (type === 'ocean') {
      top.emissive = new THREE.Color(0x0a4a6a);
      top.emissiveIntensity = 0.35;
      top.roughness = 0.35;
      oceanMats.push(top);
    }
    if (type === 'vein') {
      top.emissive = new THREE.Color(0x3a2a00);
      top.emissiveIntensity = 0.25;
    }
    if (type === 'toxic') {
      top.emissive = new THREE.Color(0x1e3a00);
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

  /* ================= инициализация ================= */

  function init(canvas) {
    canvasEl = canvas;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05070f, 0.014);

    camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);

    scene.add(new THREE.HemisphereLight(0x9ec8ff, 0x1a1230, 0.5));
    const sun = new THREE.DirectionalLight(0xfff0d0, 0.9);
    sun.position.set(14, 22, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    const sc = sun.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 80;
    sun.shadow.bias = -0.0015;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x4a7aff, 0.45);
    rim.position.set(-12, 8, -14);
    scene.add(rim);

    raycaster = new THREE.Raycaster();

    tileGroup = new THREE.Group(); scene.add(tileGroup);
    propGroup = new THREE.Group(); scene.add(propGroup);
    fxGroup = new THREE.Group(); scene.add(fxGroup);
    nestGroup = new THREE.Group(); scene.add(nestGroup);
    galaxyGroup = new THREE.Group(); scene.add(galaxyGroup);

    buildStars();
    buildGalaxyBackdrop();
    buildDust();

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

  function buildDust() {
    const N = 240;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = Math.random() * 7;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xbfe6ff, size: 0.055, transparent: true, opacity: 0.55, depthWrite: false });
    dust = new THREE.Points(g, m);
    dust.visible = false;
    scene.add(dust);
  }

  function buildGalaxyBackdrop() {
    const colors = [0x2f8fd0, 0xd05a4a, 0x8a5ad0, 0x3ac0a0, 0xd0a03a, 0x4a7ad0];
    for (let i = 0; i < 6; i++) {
      const r = 3.2 + Math.random() * 2.6;
      const geo = new THREE.SphereGeometry(r, 24, 18);
      const mat = new THREE.MeshStandardMaterial({
        color: colors[i], roughness: 0.85, metalness: 0.1,
        emissive: new THREE.Color(colors[i]), emissiveIntensity: 0.22
      });
      const m = new THREE.Mesh(geo, mat);
      const a = (i / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * (44 + Math.random() * 14), Math.sin(a * 1.7) * 18, Math.sin(a) * (40 + Math.random() * 12) - 26);
      m.userData.spin = 0.05 + Math.random() * 0.12;
      galaxyGroup.add(m);
    }
  }

  function makeHighlight() {
    const geo = new THREE.RingGeometry(0.6, 0.82, 4, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.PI / 4;
    m.visible = false;
    m.renderOrder = 6;
    return m;
  }

  function makeRangeQuad() {
    const geo = new THREE.PlaneGeometry(0.9, 0.9);
    const mat = new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.renderOrder = 4;
    return m;
  }

  /* ================= камера ================= */

  function fitCamera() {
    if (!renderer) return;
    const w = root.innerWidth, h = root.innerHeight;
    const aspect = w / h;
    const half = camBase / camZoom;
    let vh = half, vw = half * aspect;
    if (aspect < 1.0) { vw = half * 0.86; vh = vw / aspect; }
    else if (aspect < 1.35) { vw = half * 1.05; vh = vw / aspect; }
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
    const k = 1.15 / ppu;
    camTarget.x = Math.max(-12, Math.min(12, camTarget.x + (-right.x * dx - fwd.x * dy) * k));
    camTarget.z = Math.max(-12, Math.min(12, camTarget.z + (-right.z * dx - fwd.z * dy) * k));
  }

  /** Центрировать камеру на клетке. */
  function focusOn(gx, gy) {
    const w = SF.iso.world(gx, gy);
    camTarget.set(w.x, 0, w.z);
    applyCamera();
  }

  /* ================= сцена планеты ================= */

  function disposeGroup(g) {
    if (!g) return;
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !Array.isArray(o.material)) o.material.dispose();
    });
    scene.remove(g);
  }

  function tileHeight(tile) {
    return TILES[tile.type].h + (tile.elev || 0);
  }

  function buildPlanet(state) {
    if (tileGroup) disposeGroup(tileGroup);
    if (shipGroup) disposeGroup(shipGroup);
    if (colonyGroup) { disposeGroup(colonyGroup); colonyGroup = null; }
    clearMatCache();
    clearProps();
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

    const span = CONFIG.GRID * 0.78;
    const island = new THREE.Mesh(
      new THREE.ConeGeometry(span, 7.5, 4, 1),
      new THREE.MeshStandardMaterial({ color: 0x2b3550, roughness: 1, flatShading: true })
    );
    island.rotation.x = Math.PI;
    island.rotation.y = Math.PI / 4;
    island.position.y = -4.35;
    tileGroup.add(island);

    const lip = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.GRID + 1.1, 0.5, CONFIG.GRID + 1.1),
      new THREE.MeshStandardMaterial({ color: 0x39445f, roughness: 1 })
    );
    lip.position.y = -0.35;
    tileGroup.add(lip);

    buildProps(state);
    buildNests(state);

    shipGroup = buildShip(state.planet);
    const sw = SF.iso.world(state.ship.gx, state.ship.gy);
    shipGroup.position.set(sw.x, tileHeight(state.grid[state.ship.gy][state.ship.gx]), sw.z);
    scene.add(shipGroup);

    if (state.colony) buildColonyMesh(state);

    focusOn(state.ship.gx, state.ship.gy);
    camZoom = CONFIG.ZOOM_START;
    camYaw = Math.PI / 4;
    applyCamera();
    fitCamera();
    dust.visible = true;
  }

  /* ================= декор на клетках ================= */

  let props = null;

  function clearProps() {
    if (!props) return;
    Object.keys(props).forEach((k) => {
      const inst = props[k];
      if (inst) {
        propGroup.remove(inst);
        inst.geometry.dispose();
        inst.material.dispose();
      }
    });
    props = null;
  }

  function buildProps(state) {
    clearProps();
    const buckets = { tree: [], rock: [], crystal: [], shard: [], bubble: [], cactus: [] };

    state.grid.forEach((row) => {
      row.forEach((t) => {
        const w = SF.iso.world(t.gx, t.gy);
        const h = tileHeight(t);
        const seed = ((t.gx * 73856093) ^ (t.gy * 19349663)) >>> 0;
        const rnd = (n) => (((seed + n * 374761393) * 2654435761) >>> 0) / 4294967296;

        if (t.type === 'biome') {
          const n = 2 + Math.floor(rnd(1) * 3);
          for (let i = 0; i < n; i++) {
            buckets.tree.push({
              x: w.x + (rnd(i * 3 + 1) - 0.5) * 0.62, y: h, z: w.z + (rnd(i * 3 + 2) - 0.5) * 0.62,
              s: 0.7 + rnd(i * 3 + 3) * 0.7, rot: rnd(i * 3 + 4) * 6.28, c: 0.85 + rnd(i * 3 + 5) * 0.35
            });
          }
        } else if (t.type === 'rock') {
          const n = 1 + Math.floor(rnd(2) * 2);
          for (let i = 0; i < n; i++) {
            buckets.rock.push({
              x: w.x + (rnd(i * 2 + 1) - 0.5) * 0.6, y: h, z: w.z + (rnd(i * 2 + 2) - 0.5) * 0.6,
              s: 0.6 + rnd(i * 2 + 3) * 0.7, rot: rnd(i * 2 + 4) * 6.28, c: 0.9 + rnd(i * 2 + 5) * 0.3
            });
          }
        } else if (t.type === 'vein') {
          const n = 2 + Math.floor(rnd(3) * 2);
          for (let i = 0; i < n; i++) {
            buckets.crystal.push({
              x: w.x + (rnd(i * 2 + 1) - 0.5) * 0.5, y: h, z: w.z + (rnd(i * 2 + 2) - 0.5) * 0.5,
              s: 0.55 + rnd(i * 2 + 3) * 0.6, rot: rnd(i * 2 + 4) * 6.28, c: 1
            });
          }
        } else if (t.type === 'ice') {
          const n = 1 + Math.floor(rnd(4) * 3);
          for (let i = 0; i < n; i++) {
            buckets.shard.push({
              x: w.x + (rnd(i * 2 + 1) - 0.5) * 0.6, y: h, z: w.z + (rnd(i * 2 + 2) - 0.5) * 0.6,
              s: 0.6 + rnd(i * 2 + 3) * 0.8, rot: rnd(i * 2 + 4) * 6.28, c: 1
            });
          }
        } else if (t.type === 'toxic') {
          const n = 1 + Math.floor(rnd(5) * 3);
          for (let i = 0; i < n; i++) {
            buckets.bubble.push({
              x: w.x + (rnd(i * 2 + 1) - 0.5) * 0.62, y: h, z: w.z + (rnd(i * 2 + 2) - 0.5) * 0.62,
              s: 0.5 + rnd(i * 2 + 3) * 0.8, rot: 0, c: 1
            });
          }
        } else if (t.type === 'desert' && rnd(9) > 0.74) {
          buckets.cactus.push({
            x: w.x + (rnd(1) - 0.5) * 0.5, y: h, z: w.z + (rnd(2) - 0.5) * 0.5,
            s: 0.7 + rnd(3) * 0.5, rot: rnd(4) * 6.28, c: 1
          });
        }
      });
    });

    const geos = {
      tree: new THREE.ConeGeometry(0.17, 0.52, 6),
      rock: new THREE.IcosahedronGeometry(0.14, 0),
      crystal: new THREE.OctahedronGeometry(0.13, 0),
      shard: new THREE.ConeGeometry(0.075, 0.34, 5),
      bubble: new THREE.SphereGeometry(0.075, 8, 6),
      cactus: new THREE.CylinderGeometry(0.055, 0.075, 0.42, 6)
    };
    const mats = {
      tree: new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85, flatShading: true }),
      rock: new THREE.MeshStandardMaterial({ color: 0x7c8492, roughness: 0.95, flatShading: true }),
      crystal: new THREE.MeshStandardMaterial({ color: 0xffc85a, roughness: 0.25, metalness: 0.7, emissive: 0x5a3800, emissiveIntensity: 0.7, flatShading: true }),
      shard: new THREE.MeshStandardMaterial({ color: 0xd8f4ff, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.92, flatShading: true }),
      bubble: new THREE.MeshStandardMaterial({ color: 0xb9ff4a, roughness: 0.35, emissive: 0x3f6a00, emissiveIntensity: 0.8 }),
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
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      list.forEach((p, i) => {
        const lift = k === 'tree' ? 0.26 * p.s : (k === 'cactus' ? 0.21 * p.s : 0.09 * p.s);
        dummy.position.set(p.x, p.y + lift, p.z);
        dummy.rotation.set(0, p.rot, 0);
        dummy.scale.setScalar(p.s);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        col.setHex(0xffffff).multiplyScalar(p.c);
        if (k === 'tree') col.offsetHSL(0, 0, (p.c - 1) * 0.25);
        inst.setColorAt(i, col);
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      propGroup.add(inst);
      props[k] = inst;
    });
  }

  function rebuildProps(state) {
    buildProps(state);
  }

  /* ================= гнёзда врагов ================= */

  function buildNests(state) {
    while (nestGroup.children.length) {
      const c = nestGroup.children.pop();
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    if (!state.nests) return;
    state.nests.forEach((n) => {
      if (n.dead) return;
      const w = SF.iso.world(n.gx, n.gy);
      const h = tileHeight(state.grid[n.gy][n.gx]);
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.3, 0),
        new THREE.MeshStandardMaterial({ color: 0x8a1f2a, roughness: 0.6, emissive: 0x5a0010, emissiveIntensity: 0.9, flatShading: true })
      );
      core.position.y = 0.3;
      core.castShadow = true;
      g.add(core);
      for (let i = 0; i < 5; i++) {
        const spike = new THREE.Mesh(
          new THREE.ConeGeometry(0.06, 0.36, 4),
          new THREE.MeshStandardMaterial({ color: 0xff6a6a, emissive: 0x7a0010, emissiveIntensity: 1, flatShading: true })
        );
        const a = (i / 5) * Math.PI * 2;
        spike.position.set(Math.cos(a) * 0.22, 0.32, Math.sin(a) * 0.22);
        spike.rotation.z = Math.cos(a) * 0.5;
        spike.rotation.x = -Math.sin(a) * 0.5;
        g.add(spike);
      }
      const light = new THREE.PointLight(0xff3a4a, 1.1, 3.4);
      light.position.y = 0.55;
      g.add(light);
      g.position.set(w.x, h, w.z);
      g.userData.baseY = h;
      nestGroup.add(g);
    });
  }

  /* ================= корабль / колония ================= */

  function buildShip() {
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

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.12, 1.6, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x59e0ff, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false })
    );
    beam.position.y = 1.0;
    g.add(beam);

    g.userData.halo = halo;
    g.userData.engine = engine;
    g.scale.setScalar(1.3);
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

  /* ================= обновление клетки ================= */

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

  /* ================= выделение ================= */

  function setSelection(tile, state) {
    if (!tile) { highlight.visible = false; clearRange(); return; }
    const w = SF.iso.world(tile.gx, tile.gy);
    const h = tileHeight(tile);
    highlight.position.set(w.x, h + 0.08, w.z);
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

  /* ================= корабль ================= */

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

  /* ================= частицы ================= */

  function burstAt(gx, gy, color, count) {
    const st = SF.game.state;
    if (!st) return;
    const w = SF.iso.world(gx, gy);
    const h = tileHeight(st.grid[gy][gx]);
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

  /* ================= экраны ================= */

  function showGalaxy() {
    mode = 'galaxy';
    if (tileGroup) tileGroup.visible = false;
    if (propGroup) propGroup.visible = false;
    if (nestGroup) nestGroup.visible = false;
    if (shipGroup) shipGroup.visible = false;
    if (colonyGroup) colonyGroup.visible = false;
    if (highlight) highlight.visible = false;
    if (dust) dust.visible = false;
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
    if (propGroup) propGroup.visible = true;
    if (nestGroup) nestGroup.visible = true;
    if (shipGroup) shipGroup.visible = true;
    if (colonyGroup) colonyGroup.visible = true;
    if (dust) dust.visible = true;
    camBase = CONFIG.GRID * 0.44;
    camZoom = 1.0;
    focusOn(state.ship.gx, state.ship.gy);
    applyCamera(); fitCamera();
  }

  /* ================= ввод ================= */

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

  /* ================= цикл ================= */

  function tick(dt, state) {
    const now = performance.now();
    if (starField) starField.rotation.y += dt * 0.008;
    if (galaxyGroup && galaxyGroup.visible) {
      galaxyGroup.children.forEach((m) => { m.rotation.y += dt * m.userData.spin; });
    }

    if (dust && dust.visible) {
      const pos = dust.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + dt * 0.35;
        if (y > 7) y = -0.4;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
      dust.rotation.y += dt * 0.02;
    }

    if (shipGroup && shipGroup.visible) {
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
        const bob = Math.sin(now * 0.0016) * 0.05;
        shipGroup.position.set(w.x, h + bob, w.z);
      }
      const halo = shipGroup.userData.halo;
      if (halo) {
        const s = 1 + Math.sin(now * 0.003) * 0.12;
        halo.scale.set(s, s, 1);
        halo.material.opacity = 0.25 + Math.sin(now * 0.003) * 0.12;
      }
      shipGroup.rotation.y = Math.sin(now * 0.0007) * 0.12;
    }

    if (highlight && highlight.visible) {
      const s = 1 + Math.sin(now * 0.005) * 0.07;
      highlight.scale.set(s, s, 1);
      highlight.material.opacity = 0.7 + Math.sin(now * 0.005) * 0.25;
    }

    for (let i = 0; i < oceanMats.length; i++) {
      oceanMats[i].emissiveIntensity = 0.28 + 0.18 * Math.sin(now * 0.0012 + i);
    }

    nestGroup.children.forEach((g, i) => {
      g.rotation.y += dt * 0.6;
      g.position.y = g.userData.baseY + Math.sin(now * 0.002 + i) * 0.05;
    });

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
    refreshTile, refreshAllTiles, rebuildProps, buildNests,
    setSelection, clearRange,
    moveShipTo, burstAt, shakeCamera, buildColonyMesh,
    bindInput, rotate, focusOn,
    get ship() { return shipGroup; }
  };
})(window);
