/* Перелёт между планетами: 3D-мини-игра на Three.js. */
(function (root) {
  'use strict';
  const SF = root.SF;
  const T = root.THREE;

  const DIST = 7200;              // длина трассы, «км»
  const BASE_SPEED = 235;         // км/с без апгрейдов
  const SPEED_PER_LVL = 26;
  const SPAWN_Z = -105;           // где рождаются объекты
  const Z_PER_KM = 0.16;          // мировых единиц на 1 км трассы
  const CAM_FOV = 58;
  const CAM_DIST = 12;
  const SHIP_BASE_R = 0.62;

  const UPGRADES = [
    { id: 'engine', icon: '🔥', name: 'Двигатель', desc: 'Перелёт быстрее', max: 6 },
    { id: 'magnet', icon: '🧲', name: 'Магнит', desc: 'Шире радиус сбора', max: 6 },
    { id: 'cargo', icon: '📦', name: 'Трюм', desc: '+15% к добыче', max: 6 },
    { id: 'shield', icon: '🛡', name: 'Щит', desc: 'Меньше потерь от камней', max: 6 }
  ];
  const upgradeCost = (lvl) => Math.round(25 * Math.pow(1.6, lvl));

  /* ---------------- состояние ---------------- */

  let canvas = null;
  let screenEl = null;
  let renderer = null;
  let W = 800, H = 600, dpr = 1;
  let raf = 0, lastT = 0, running = false;
  let run = null;
  let paused = false;
  let shopReturn = 'fly';   // откуда открыт магазин: 'fly' | 'brief'
  let planetId = null;
  let opts = {};

  let scene = null, cam = null, shipGroup = null, stars = null, planet = null;
  let camDist = CAM_DIST;
  const field = { x: 6, y: 4 };
  const parts = { list: [], geo: null, mesh: null, max: 240 };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function galaxy() {
    const st = SF.game && SF.game.state;
    return st ? st.galaxy : null;
  }

  function shipState() {
    const g = galaxy();
    if (!g) return { engine: 0, magnet: 0, cargo: 0, shield: 0 };
    if (!g.ship) g.ship = { engine: 0, magnet: 0, cargo: 0, shield: 0 };
    return g.ship;
  }

  function crystals() {
    const g = galaxy();
    return g ? (g.crystals || 0) : 0;
  }

  function addCrystals(n) {
    const g = galaxy();
    if (!g) return;
    g.crystals = Math.max(0, (g.crystals || 0) + n);
  }

  const shipR = () => SHIP_BASE_R * (camDist / CAM_DIST);

  /* ---------------- разметка экрана ---------------- */

  function buildScreen() {
    screenEl = document.getElementById('screen-flight');
    if (!screenEl) return;
    screenEl.innerHTML = `
      <canvas id="flyCanvas"></canvas>
      <div class="fly-hud">
        <div class="fly-top">
          <div class="fly-bar">
            <i id="flyBarFill"></i>
            <span class="fly-ship" id="flyShipMark">🚀</span>
          </div>
          <button class="fly-shop-btn" id="flyShop">⚙</button>
        </div>
        <div class="fly-cargo">
          <span class="fly-chip"><i>⛓</i><b id="flyMetal">0</b></span>
          <span class="fly-chip"><i>🌿</i><b id="flyBio">0</b></span>
          <span class="fly-chip"><i>🔬</i><b id="flySci">0</b></span>
          <span class="fly-chip gem"><i>💎</i><b id="flyCrystals">0</b></span>
          <span class="fly-dist" id="flyDist">0 км</span>
        </div>
      </div>
      <div class="fly-hint" id="flyHint">Веди корабль пальцем или мышью · собирай груз</div>
      <div class="fly-overlay" id="flyOverlay"></div>
    `;
    canvas = document.getElementById('flyCanvas');

    const shop = document.getElementById('flyShop');
    if (shop) shop.onclick = () => { if (SF.game.audio) SF.game.audio.click(); showShop('fly'); };
  }

  /* ---------------- материалы и геометрия ---------------- */

  let glowTex = null;

  function glowTexture() {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.6)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    glowTex = new T.CanvasTexture(c);
    return glowTex;
  }

  const MAT = {};
  function materials() {
    if (MAT.metal) return MAT;
    MAT.metal = new T.MeshStandardMaterial({ color: 0xc3d3e6, metalness: 0.9, roughness: 0.28, emissive: 0x1d2b3d });
    MAT.bio = new T.MeshStandardMaterial({ color: 0x59d97f, emissive: 0x1d8a45, emissiveIntensity: 0.9, roughness: 0.5 });
    MAT.sci = new T.MeshStandardMaterial({ color: 0x6fd8ff, emissive: 0x1d7fb0, emissiveIntensity: 1.1, roughness: 0.35 });
    MAT.gem = new T.MeshStandardMaterial({ color: 0xc9a4ff, emissive: 0x7a45c8, emissiveIntensity: 1.3, metalness: 0.7, roughness: 0.18 });
    MAT.rock = new T.MeshStandardMaterial({ color: 0x717a88, roughness: 0.95, metalness: 0.05, flatShading: true });
    return MAT;
  }

  const GLOW_COLOR = { metal: 0x9fc4ff, bio: 0x6dffa0, sci: 0x7fe2ff, gem: 0xc9a4ff };

  const geoCache = {};
  function cachedGeo(key, make) {
    if (!geoCache[key]) geoCache[key] = make();
    return geoCache[key];
  }

  function makePickup(kind, r) {
    const g = new T.Group();
    const geo = cachedGeo('p_' + kind, () => {
      if (kind === 'metal') return new T.IcosahedronGeometry(0.5, 0);
      if (kind === 'bio') return new T.SphereGeometry(0.46, 12, 8);
      if (kind === 'sci') return new T.OctahedronGeometry(0.52, 0);
      return new T.OctahedronGeometry(0.5, 0);
    });
    const mesh = new T.Mesh(geo, materials()[kind]);
    const k = r / 0.5;
    mesh.scale.set(k, kind === 'gem' ? k * 1.5 : k, k);
    g.add(mesh);
    const spr = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: GLOW_COLOR[kind], transparent: true,
      blending: T.AdditiveBlending, depthWrite: false, opacity: 0.75
    }));
    spr.scale.setScalar(r * 5.4);
    g.add(spr);
    return g;
  }

  function makeRock(r) {
    const geo = cachedGeo('rock' + Math.floor(Math.random() * 3), () => {
      const g = new T.DodecahedronGeometry(1, 0);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const f = 0.76 + Math.random() * 0.46;
        pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
      }
      g.computeVertexNormals();
      return g;
    });
    const mesh = new T.Mesh(geo, materials().rock);
    mesh.scale.setScalar(r);
    mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, 0);
    return mesh;
  }

  function makeShip() {
    const g = new T.Group();
    const hull = new T.MeshStandardMaterial({ color: 0xe6eef8, metalness: 0.65, roughness: 0.28 });
    const accent = new T.MeshStandardMaterial({
      color: 0x59e0ff, emissive: 0x2aa8cc, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.35
    });

    const body = new T.Mesh(new T.CylinderGeometry(0.4, 0.52, 1.5, 14), hull);
    body.rotation.x = Math.PI / 2;
    body.position.z = -0.15;
    g.add(body);

    const nose = new T.Mesh(new T.ConeGeometry(0.4, 1, 14), hull);
    nose.rotation.x = -Math.PI / 2;
    nose.position.z = -1.38;
    g.add(nose);

    const cockpit = new T.Mesh(new T.SphereGeometry(0.3, 14, 10), accent);
    cockpit.position.set(0, 0.24, -0.35);
    cockpit.scale.set(0.9, 0.65, 1.5);
    g.add(cockpit);

    const finGeo = new T.BoxGeometry(0.09, 0.62, 0.85);
    [-1, 1].forEach((sx) => {
      const fin = new T.Mesh(finGeo, accent);
      fin.position.set(sx * 0.52, -0.06, 0.42);
      fin.rotation.z = sx * 0.55;
      g.add(fin);
    });

    const ring = new T.Mesh(new T.TorusGeometry(0.44, 0.032, 8, 20), accent);
    ring.position.z = 0.5;
    g.add(ring);

    const flame = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: 0x9fefff, transparent: true, opacity: 0.6,
      blending: T.AdditiveBlending, depthWrite: false
    }));
    flame.position.set(0, 0, 0.66);
    flame.scale.setScalar(0.5);
    g.add(flame);

    g.userData.flame = flame;
    return g;
  }

  function makeStars() {
    const n = 800;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rnd(-80, 80);
      pos[i * 3 + 1] = rnd(-55, 55);
      pos[i * 3 + 2] = rnd(-230, 12);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    const mat = new T.PointsMaterial({
      color: 0xdfeaff, size: 0.62, sizeAttenuation: true, map: glowTexture(),
      transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending
    });
    return new T.Points(geo, mat);
  }

  function makePlanet() {
    const g = new T.Group();
    g.add(new T.Mesh(
      new T.SphereGeometry(1, 32, 24),
      new T.MeshStandardMaterial({ color: 0x6ba6d8, emissive: 0x1e4f7a, emissiveIntensity: 0.7, roughness: 0.8, metalness: 0.05 })
    ));
    const glow = new T.Mesh(
      new T.SphereGeometry(1.12, 24, 18),
      new T.MeshBasicMaterial({ color: 0x6fc8ff, transparent: true, opacity: 0.18, blending: T.AdditiveBlending, depthWrite: false })
    );
    g.add(glow);
    g.userData.glow = glow;
    return g;
  }

  function makeParticles() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(parts.max * 3), 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(parts.max * 3), 3));
    geo.setDrawRange(0, 0);
    const mat = new T.PointsMaterial({
      size: 0.34, vertexColors: true, transparent: true, opacity: 0.95,
      blending: T.AdditiveBlending, depthWrite: false
    });
    parts.geo = geo;
    parts.mesh = new T.Points(geo, mat);
    parts.mesh.frustumCulled = false;
    return parts.mesh;
  }

  function buildScene() {
    if (scene) return;
    materials();
    scene = new T.Scene();
    scene.fog = new T.FogExp2(0x060a14, 0.006);

    cam = new T.PerspectiveCamera(CAM_FOV, 1, 0.1, 700);
    cam.position.set(2.4, 4.2, CAM_DIST);
    cam.lookAt(0, -0.3, -22);

    scene.add(new T.HemisphereLight(0x9fd8ff, 0x0d1220, 1.0));
    const dir = new T.DirectionalLight(0xffffff, 1.1);
    dir.position.set(7, 12, 9);
    scene.add(dir);
    const rim = new T.DirectionalLight(0x59e0ff, 0.5);
    rim.position.set(-6, -4, -10);
    scene.add(rim);

    shipGroup = makeShip();
    scene.add(shipGroup);

    stars = makeStars();
    scene.add(stars);

    planet = makePlanet();
    scene.add(planet);

    scene.add(makeParticles());

    if (!renderer) {
      renderer = new T.WebGLRenderer({
        canvas, alpha: false, powerPreference: 'high-performance',
        antialias: (root.devicePixelRatio || 1) < 2
      });
    }
    renderer.setClearColor(0x05080f, 1);
  }

  /* ---------------- размеры ---------------- */

  function resize() {
    if (!canvas || !renderer || !screenEl) return;
    dpr = Math.min(1.6, root.devicePixelRatio || 1);
    W = screenEl.clientWidth || root.innerWidth;
    H = screenEl.clientHeight || root.innerHeight;
    if (W < 2 || H < 2) return;   // при повороте WebView успевает отдать нулевой размер
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';

    const aspect = Math.max(0.4, W / H);
    camDist = CAM_DIST * clamp(0.9 / aspect, 1, 1.7);
    cam.aspect = aspect;
    cam.position.z = camDist;
    cam.updateProjectionMatrix();

    const halfH = Math.tan((CAM_FOV * Math.PI / 180) / 2) * camDist;
    const halfW = halfH * aspect;
    field.x = Math.min(7, halfW * 0.82);
    field.y = Math.min(5.4, halfH * 0.64);

    shipGroup.scale.setScalar((camDist / CAM_DIST) * 1.0);
    if (run) {
      run.ship.x = clamp(run.ship.x, -field.x, field.x);
      run.ship.y = clamp(run.ship.y, -field.y, field.y);
      run.ship.tx = clamp(run.ship.tx, -field.x, field.x);
      run.ship.ty = clamp(run.ship.ty, -field.y, field.y);
    }
  }

  /* ---------------- запуск / остановка ---------------- */

  function clearObjects() {
    if (!scene || !run) return;
    run.objs.forEach((o) => { scene.remove(o.mesh); });
    run.objs.length = 0;
    parts.list.length = 0;
    if (parts.geo) {
      parts.geo.setDrawRange(0, 0);
      parts.geo.attributes.position.needsUpdate = true;
    }
  }

  function open(id, o) {
    planetId = id;
    opts = o || {};
    if (!screenEl) buildScreen();
    if (!screenEl) return;
    if (!T) { SF.ui.toast('Three.js не загрузился — нет связи с CDN', 'warn'); return; }
    SF.ui.showScreen('flight');
    if (!scene) buildScene();
    resize();

    if (run) clearObjects();
    run = {
      world: 0,
      ship: { x: 0, y: -0.2, tx: 0, ty: -0.2 },
      objs: [],
      cargo: { metal: 0, bio: 0, sci: 0 },
      gems: 0,
      invuln: 0,
      shake: 0,
      nextSpawn: 30,
      phase: 'fly',
      t: 0
    };
    shipGroup.position.set(0, -0.2, 0);
    shipGroup.rotation.set(-0.32, 0, 0);
    planet.position.set(0, 0, -185);
    planet.scale.setScalar(8);

    paused = true;
    hideOverlay();
    setHint(false);
    paintHud();
    running = true;
    lastT = 0;
    root.cancelAnimationFrame(raf);
    raf = root.requestAnimationFrame(loop);
    bindInput();
    showBrief();
  }

  /** Освободить ресурсы закрытой сцены полёта (геометрии, материалы, текстуры
   *  планеты). Рендерер и его контекст переиспользуются при следующем вылете. */
  function releaseGL() {
    if (scene) {
      scene.traverse((o) => {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach((m) => { if (m && m.dispose) m.dispose(); });
      });
      scene = null;
    }
    cam = null; shipGroup = null; stars = null; planet = null;
  }

  function close() {
    running = false;
    root.cancelAnimationFrame(raf);
    raf = 0;
    unbindInput();
    hideOverlay();
    clearObjects();
    releaseGL();
  }

  function isOpen() { return running; }

  root.addEventListener('resize', () => { if (running) resize(); });

  /* ---------------- ввод ---------------- */

  let bound = false;

  const ray = new T.Raycaster();
  const planeZ = new T.Plane(new T.Vector3(0, 0, 1), 0);
  const ndc = new T.Vector2();
  const hitPoint = new T.Vector3();

  function onPointer(e) {
    if (!run || run.phase !== 'fly' || paused) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    ray.setFromCamera(ndc, cam);
    if (!ray.ray.intersectPlane(planeZ, hitPoint)) return;
    run.ship.tx = clamp(hitPoint.x, -field.x, field.x);
    run.ship.ty = clamp(hitPoint.y, -field.y, field.y);
  }

  function onKey(e) {
    if (!run || run.phase !== 'fly' || paused) return;
    const k = e.key.toLowerCase();
    const step = 1.1;
    if (k === 'w' || k === 'arrowup') run.ship.ty = clamp(run.ship.ty + step, -field.y, field.y);
    else if (k === 's' || k === 'arrowdown') run.ship.ty = clamp(run.ship.ty - step, -field.y, field.y);
    else if (k === 'a' || k === 'arrowleft') run.ship.tx = clamp(run.ship.tx - step, -field.x, field.x);
    else if (k === 'd' || k === 'arrowright') run.ship.tx = clamp(run.ship.tx + step, -field.x, field.x);
    else return;
    e.preventDefault();
  }

  function bindInput() {
    if (bound) return;
    canvas.addEventListener('pointerdown', onPointer);
    canvas.addEventListener('pointermove', onPointer);
    root.addEventListener('keydown', onKey);
    bound = true;
  }

  function unbindInput() {
    if (!bound || !canvas) return;
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('pointermove', onPointer);
    root.removeEventListener('keydown', onKey);
    bound = false;
  }

  /* ---------------- игровой цикл ---------------- */

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    if (run) {
      if (!paused && run.phase === 'fly') update(dt);
      else idle(dt);
    }
    render();
    raf = root.requestAnimationFrame(loop);
  }

  function speed() {
    const s = shipState();
    return BASE_SPEED + (s.engine || 0) * SPEED_PER_LVL;
  }

  function removeObj(i) {
    const o = run.objs[i];
    if (o && o.mesh) scene.remove(o.mesh);
    run.objs.splice(i, 1);
  }

  function update(dt) {
    const s = shipState();
    const sp = speed();
    run.world += sp * dt;
    run.t += dt;
    const dz = sp * Z_PER_KM * dt;

    // Корабль плавно летит за пальцем и кренится в поворот.
    const k = 1 - Math.pow(0.0005, dt);
    const px = run.ship.x, py = run.ship.y;
    run.ship.x += (run.ship.tx - run.ship.x) * k;
    run.ship.y += (run.ship.ty - run.ship.y) * k;
    const vx = run.ship.x - px, vy = run.ship.y - py;

    shipGroup.position.set(run.ship.x, run.ship.y, 0);
    shipGroup.rotation.z = clamp(-vx * 5.5, -0.6, 0.6);
    shipGroup.rotation.x = -0.32 + clamp(vy * 3.2, -0.25, 0.25);
    const flame = shipGroup.userData.flame;
    if (flame) {
      flame.scale.set(1, 1 + Math.sin(run.t * 32) * 0.16, 1);
      flame.material.opacity = 0.62 + Math.sin(run.t * 26) * 0.18;
    }

    if (run.invuln > 0) run.invuln -= dt;
    if (run.shake > 0) run.shake = Math.max(0, run.shake - dt * 2.2);

    while (run.nextSpawn < run.world) {
      spawn();
      run.nextSpawn += rnd(55, 150);
    }

    const magnet = 0.85 + (s.magnet || 0) * 0.3;
    const cargoMul = 1 + (s.cargo || 0) * 0.15;
    const shield = Math.max(0.06, 0.3 - (s.shield || 0) * 0.04);
    const rr = shipR();

    for (let i = run.objs.length - 1; i >= 0; i--) {
      const o = run.objs[i];
      const zPrev = o.z;
      o.z += dz;
      o.rot += o.spin * dt;

      // Груз мягко подтягивается к кораблю — целиться точно не нужно.
      if (o.kind !== 'rock' && o.z > -34 && o.z < 8) {
        const d = Math.hypot(o.x - run.ship.x, o.y - run.ship.y);
        const pull = 1 - Math.min(1, d / (4.5 + magnet * 2.4));
        if (pull > 0) {
          o.x += (run.ship.x - o.x) * pull * 3.4 * dt;
          o.y += (run.ship.y - o.y) * pull * 3.4 * dt;
        }
      }

      o.mesh.position.set(o.x, o.y, o.z);
      o.mesh.rotation.x = o.rot * 0.8;
      o.mesh.rotation.y = o.rot;

      if (zPrev < 0 && o.z >= 0) {
        const d = Math.hypot(o.x - run.ship.x, o.y - run.ship.y);
        if (o.kind === 'rock') {
          if (d < o.r + rr && run.invuln <= 0) {
            run.invuln = 1.2;
            run.shake = 1;
            loseCargo(shield);
            SF.game.audio.crash();
            burst(o.x, o.y, 0, 0xff8a5a, 22);
            removeObj(i);
            continue;
          }
        } else if (d < o.r + rr + magnet) {
          collect(o, cargoMul);
          burst(o.x, o.y, 0, GLOW_COLOR[o.kind] || 0xffffff, 12);
          removeObj(i);
          continue;
        }
      }

      if (o.z > 5) removeObj(i);
    }

    updateParticles(dt);
    updateStars(dz);
    updatePlanet();

    if (run.world >= DIST) arrive();
    paintHud();
  }

  /** Сцена живёт и на паузе (брифинг, магазин) — просто без прогресса. */
  function idle(dt) {
    run.t += dt;
    const flame = shipGroup && shipGroup.userData.flame;
    if (flame) flame.scale.set(1, 1 + Math.sin(run.t * 26) * 0.14, 1);
    updateParticles(dt);
    updateStars(6 * dt);
    updatePlanet();
  }

  function spawn() {
    const r = Math.random();
    let kind = 'metal';
    if (r < 0.3) kind = 'rock';
    else if (r < 0.52) kind = 'metal';
    else if (r < 0.7) kind = 'bio';
    else if (r < 0.86) kind = 'sci';
    else kind = 'gem';

    // Груз чаще появляется в полосе вокруг корабля — так интереснее собирать.
    const near = kind !== 'rock' && Math.random() < 0.72;
    const o = {
      kind,
      x: near ? clamp(run.ship.x + rnd(-3.4, 3.4), -field.x, field.x) : rnd(-field.x, field.x),
      y: near ? clamp(run.ship.y + rnd(-2.6, 2.6), -field.y, field.y) : rnd(-field.y, field.y),
      z: SPAWN_Z + rnd(-25, 25),
      r: kind === 'rock' ? rnd(0.8, 1.45) : rnd(0.62, 0.85),
      rot: Math.random() * 6.28,
      spin: rnd(-1.6, 1.6),
      mesh: null
    };
    o.mesh = kind === 'rock' ? makeRock(o.r) : makePickup(kind, o.r);
    o.mesh.position.set(o.x, o.y, o.z);
    scene.add(o.mesh);
    run.objs.push(o);
  }

  function collect(o, mul) {
    if (o.kind === 'metal') run.cargo.metal += Math.round(rnd(10, 20) * mul);
    else if (o.kind === 'bio') run.cargo.bio += Math.round(rnd(7, 14) * mul);
    else if (o.kind === 'sci') run.cargo.sci += Math.round(rnd(4, 9) * mul);
    else run.gems += Math.round(rnd(2, 5) * mul);
    SF.game.audio.pickup(o.kind === 'gem');
  }

  function loseCargo(share) {
    const c = run.cargo;
    c.metal = Math.floor(c.metal * (1 - share));
    c.bio = Math.floor(c.bio * (1 - share));
    c.sci = Math.floor(c.sci * (1 - share));
    run.gems = Math.floor(run.gems * (1 - share));
  }

  /* ---------------- частицы ---------------- */

  function burst(x, y, z, color, n) {
    const c = new T.Color(color);
    for (let i = 0; i < n && parts.list.length < parts.max; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(rnd(-1, 1));
      const v = rnd(3, 14);
      parts.list.push({
        x, y, z: z || 0,
        vx: Math.sin(b) * Math.cos(a) * v,
        vy: Math.sin(b) * Math.sin(a) * v,
        vz: Math.cos(b) * v * 0.5 + 3,
        life: rnd(0.3, 0.7),
        max: 0.7,
        r: c.r, g: c.g, bl: c.b
      });
    }
  }

  function updateParticles(dt) {
    if (!parts.mesh) return;
    const pos = parts.geo.attributes.position.array;
    const col = parts.geo.attributes.color.array;
    let n = 0;
    for (let i = parts.list.length - 1; i >= 0; i--) {
      const p = parts.list[i];
      p.life -= dt;
      if (p.life <= 0) { parts.list.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      const f = Math.max(0, p.life / p.max);
      pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
      col[n * 3] = p.r * f; col[n * 3 + 1] = p.g * f; col[n * 3 + 2] = p.bl * f;
      n++;
    }
    parts.geo.setDrawRange(0, n);
    parts.geo.attributes.position.needsUpdate = true;
    parts.geo.attributes.color.needsUpdate = true;
  }

  /* ---------------- звёзды и планета ---------------- */

  function updateStars(dz) {
    if (!stars) return;
    const pos = stars.geometry.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i + 2] += dz * 0.55;
      if (pos[i + 2] > 14) {
        pos[i + 2] = -230;
        pos[i] = rnd(-80, 80);
        pos[i + 1] = rnd(-55, 55);
      }
    }
    stars.geometry.attributes.position.needsUpdate = true;
  }

  function updatePlanet() {
    if (!planet || !run) return;
    const p = clamp(run.world / DIST, 0, 1);
    const drift = (1 - p) * 9;
    planet.position.z = -185 + p * 155;
    planet.position.x = Math.sin(p * 2.2) * drift;
    planet.position.y = Math.cos(p * 1.7) * drift * 0.6;
    planet.scale.setScalar(8 + p * p * 20);
    planet.rotation.y += 0.0016;
    const glow = planet.userData.glow;
    if (glow) glow.material.opacity = 0.12 + p * 0.3;
  }

  /* ---------------- отрисовка ---------------- */

  function render() {
    if (!renderer || !scene) return;
    const sh = run ? run.shake : 0;
    cam.position.x = 2.4 + (sh > 0 ? rnd(-0.4, 0.4) * sh : 0);
    cam.position.y = 4.2 + (sh > 0 ? rnd(-0.4, 0.4) * sh : 0);
    cam.position.z = camDist;
    cam.lookAt(0, -0.3, -22);
    renderer.render(scene, cam);
  }

  /* ---------------- HUD ---------------- */

  function paintHud() {
    if (!run) return;
    const bar = document.getElementById('flyBarFill');
    const mark = document.getElementById('flyShipMark');
    const prog = clamp(run.world / DIST, 0, 1);
    if (bar) bar.style.width = (prog * 100).toFixed(1) + '%';
    if (mark) mark.style.left = (prog * 100).toFixed(1) + '%';
    setText('flyMetal', run.cargo.metal);
    setText('flyBio', run.cargo.bio);
    setText('flySci', run.cargo.sci);
    setText('flyCrystals', run.gems);
    setText('flyDist', Math.round(prog * DIST) + ' км');
  }

  function setText(id, v) {
    const el = document.getElementById(id);
    if (el && el.textContent !== String(v)) el.textContent = v;
  }

  function setHint(on) {
    const el = document.getElementById('flyHint');
    if (el) el.classList.toggle('off', !on);
  }

  /* ---------------- оверлеи: брифинг, магазин, прибытие ---------------- */

  function overlay() { return document.getElementById('flyOverlay'); }

  function hideOverlay() {
    const o = overlay();
    if (o) { o.classList.remove('on'); o.innerHTML = ''; }
    paused = false;
  }

  /** Брифинг перед стартом: что за планета и зачем летим. */
  function showBrief() {
    const o = overlay();
    if (!o) return;
    paused = true;
    const p = SF.PLANETS.find((x) => x.id === planetId) || { name: 'планета', icon: '🪐' };
    const ship = shipState();
    const lvls = (ship.engine || 0) + (ship.magnet || 0) + (ship.cargo || 0) + (ship.shield || 0);
    o.innerHTML = `
      <div class="fly-card brief">
        <h3>Курс проложен</h3>
        <p class="fly-planet">${p.icon || '🪐'} <b>${p.name}</b></p>
        <div class="fly-loot">
          <span>🌫 <b>${(SF.ATMOSPHERES && SF.ATMOSPHERES[p.atmo]) || '—'}</b></span>
          <span>🌡 <b>${p.temp}K</b></span>
          <span>☢ <b>${p.rad}</b></span>
        </div>
        <p class="fly-note">Собирай груз по пути — он станет стартовым запасом колонии.<br>
        Корабль: 💎 ${crystals()} · ур. ${lvls}/24</p>
        <button class="btn-primary" id="flyStart">🚀 Старт</button>
        <button class="btn-ghost" id="flyShopFromBrief">⚙ Апгрейды</button>
        <button class="btn-ghost" id="flyBack">← В галактику</button>
      </div>`;
    o.classList.add('on');
    document.getElementById('flyStart').onclick = () => {
      SF.game.audio.click();
      hideOverlay();
      setHint(true);
      lastT = 0;
    };
    document.getElementById('flyShopFromBrief').onclick = () => { SF.game.audio.click(); showShop('brief'); };
    document.getElementById('flyBack').onclick = () => {
      SF.game.audio.click();
      close();
      SF.game.backToGalaxy();
    };
  }

  function showShop(from) {
    const o = overlay();
    if (!o) return;
    if (from) shopReturn = from;
    paused = true;
    const s = shipState();
    const have = crystals();
    o.innerHTML = `
      <div class="fly-card">
        <h3>🛠 Апгрейды корабля</h3>
        <div class="fly-gems">В запасе: <b>💎 ${have}</b></div>
        <div class="fly-ups">
          ${UPGRADES.map((u) => {
            const lvl = s[u.id] || 0;
            const maxed = lvl >= u.max;
            const cost = upgradeCost(lvl);
            const can = !maxed && have >= cost;
            return `<div class="fly-up">
              <span class="fu-icon">${u.icon}</span>
              <span class="fu-body">
                <b>${u.name}</b>
                <small>${u.desc}</small>
                <span class="fu-dots">${Array.from({ length: u.max }, (_, i) =>
                  `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span>
              </span>
              <button class="fu-buy ${maxed ? 'maxed' : can ? '' : 'off'}" data-up="${u.id}">
                ${maxed ? 'MAX' : '💎 ' + cost}
              </button>
            </div>`;
          }).join('')}
        </div>
        <button class="btn-primary fly-close" id="flyCloseShop">${shopReturn === 'brief' ? 'Назад' : 'Продолжить полёт →'}</button>
      </div>`;
    o.classList.add('on');
    o.querySelectorAll('[data-up]').forEach((btn) => {
      btn.onclick = () => buy(btn.getAttribute('data-up'));
    });
    const closeBtn = document.getElementById('flyCloseShop');
    if (closeBtn) closeBtn.onclick = () => {
      SF.game.audio.click();
      if (shopReturn === 'brief') { shopReturn = 'fly'; showBrief(); }
      else hideOverlay();
    };
  }

  function buy(id) {
    const u = UPGRADES.find((x) => x.id === id);
    const s = shipState();
    if (!u) return;
    const lvl = s[id] || 0;
    if (lvl >= u.max) return;
    const cost = upgradeCost(lvl);
    if (crystals() < cost) { SF.game.audio.error(); return; }
    addCrystals(-cost);
    s[id] = lvl + 1;
    SF.state.save({ screen: 'galaxy', galaxy: galaxy() });
    SF.game.audio.upgrade();
    showShop();
  }

  function arrive() {
    if (!run || run.phase !== 'fly') return;
    run.phase = 'arrive';
    setHint(false);
    SF.game.audio.arrive();
    const o = overlay();
    if (!o) return;
    paused = true;
    const p = SF.PLANETS.find((x) => x.id === planetId) || { name: 'планета' };
    o.innerHTML = `
      <div class="fly-card arrive">
        <h3>🛬 Прибытие</h3>
        <p class="fly-planet">${p.icon || '🪐'} <b>${p.name}</b></p>
        <div class="fly-loot">
          <span>⛓ <b>${run.cargo.metal}</b></span>
          <span>🌿 <b>${run.cargo.bio}</b></span>
          <span>🔬 <b>${run.cargo.sci}</b></span>
          <span>💎 <b>${run.gems}</b></span>
        </div>
        <p class="fly-note">Груз пойдёт в стартовые ресурсы колонии.</p>
        <button class="btn-primary" id="flyLand">Высадиться на планету →</button>
        <button class="btn-ghost" id="flyAgain">↺ Ещё заход</button>
      </div>`;
    o.classList.add('on');
    document.getElementById('flyLand').onclick = () => {
      SF.game.audio.click();
      const cargo = { metal: run.cargo.metal, bio: run.cargo.bio, sci: run.cargo.sci, crystals: run.gems };
      close();
      if (SF.orbit) SF.orbit.open(planetId, cargo, opts);
      else SF.game.landFromFlight(planetId, cargo, opts);
    };
    document.getElementById('flyAgain').onclick = () => {
      SF.game.audio.click();
      open(planetId, opts);
    };
  }

  /* ---------------- экспорт ---------------- */

  SF.flight = {
    open, close, isOpen, resize,
    upgradeCost,
    get ship() { return shipState(); },
    get crystals() { return crystals(); }
  };
})(window);
